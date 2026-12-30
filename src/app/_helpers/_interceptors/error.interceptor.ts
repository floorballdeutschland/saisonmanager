import { Inject, Injectable, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import {
  HttpEvent,
  HttpHandler,
  HttpInterceptor,
  HttpRequest,
  HttpResponse,
} from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError, tap } from 'rxjs/operators';
import {
  NotificationService,
  SessionService,
  SILENT_REFRESH,
} from '@floorball/core';
import { Router } from '@angular/router';
import { environment } from 'src/environments/environment';
import { isPublicSessionRequired } from './public-session.interceptor';

// Anzeigen und Zurücknehmen müssen denselben Text benutzen: `dismiss` sucht die
// stehende Meldung über Textgleichheit.
export const CONNECTION_LOST_MESSAGE =
  'Keine Verbindung zum Server. Bitte prüfe deine Internetverbindung.';

@Injectable()
export class ErrorInterceptor implements HttpInterceptor {
  constructor(
    private sessionService: SessionService,
    private _router: Router,
    private _notificationService: NotificationService,
    @Inject(PLATFORM_ID) private platformId: object
  ) {}

  // Ein abgelaufener Spielsekretariats-Link wird nur einmal gemeldet, siehe
  // 401-Zweig. Der Interceptor ist ein Singleton, der Merker hält also für die
  // Lebensdauer der Registerkarte.
  private secretaryLinkRejected = false;

  // Wurde die Verbindungsmeldung gezeigt? Der Merker entscheidet NICHT, ob sie
  // erscheint (das Doppeln verhindert die Meldungsleiste selbst), sondern nur,
  // ob nach einer Antwort ein Zurücknehmen nötig ist. Ein Merker, der die
  // Anzeige gesteuert hätte, wäre stehen geblieben, sobald die Meldung anders
  // verschwindet: über das X am Toast oder beim zweiten Routenwechsel, denn die
  // Meldungsleiste nimmt `keepAfterRouteChange` nach dem ersten Wechsel wieder
  // ab. Danach bliebe die nächste echte Störung stumm, also genau der Fehler,
  // den dieser Zweig beseitigen soll.
  private connectionNoticeShown = false;

  // Fehlerdetails aus dem Response-Body ziehen. Rails-Endpunkte liefern
  // wahlweise { message }, { error } oder { errors: [...] } (z. B. bei 422
  // aus ActiveModel-Validierungen) — alle drei Formen auswerten, damit der
  // Interceptor die spezifische Meldung zeigt statt einer generischen (#84).
  private errorDetail(err: {
    error?: { message?: unknown; error?: unknown; errors?: string[] };
  }): string | undefined {
    // `message` ist so wenig garantiert ein Text wie `error` darunter:
    // handle_license_request rendert bei einer gescheiterten Validierung
    // `{ message: player.errors }`, also den Validierungs-Hash. Ungeprüft
    // weitergereicht stand da „[object Object]" – deshalb durch dieselbe
    // Aufbereitung wie `error` und im Zweifel weiter zu den nächsten Formen.
    if (err.error?.message) {
      const detail = this.readableDetail(err.error.message);
      if (detail) return detail;
    }
    if (err.error?.error) return this.readableDetail(err.error.error);
    if (Array.isArray(err.error?.errors) && err.error.errors.length > 0) {
      return err.error.errors.join(', ');
    }
    return undefined;
  }

  // `error` ist nicht überall ein Text: Endpunkte, die `model.errors` ohne
  // `full_messages` rendern, liefern den Validierungs-Hash `{ feld: [...] }`.
  // Ungeprüft weitergereicht wird der im Meldungs-Template zu
  // "[object Object]" — eine Meldung, die den Kanal belegt, ohne etwas zu
  // sagen. Deshalb hier flach ziehen und im Zweifel lieber nichts liefern,
  // damit der generische Text greift.
  private readableDetail(detail: unknown): string | undefined {
    if (typeof detail === 'string') return detail;

    if (detail && typeof detail === 'object') {
      const meldungen = Object.values(detail as Record<string, unknown>)
        .flat()
        .filter((eintrag): eintrag is string => typeof eintrag === 'string');

      if (meldungen.length > 0) return meldungen.join(', ');
    }

    return undefined;
  }

  public intercept(
    request: HttpRequest<unknown>,
    next: HttpHandler
  ): Observable<HttpEvent<unknown>> {
    // Anfragen, die eine Ansicht von sich aus im Takt nachlädt, ohne Zutun des
    // Benutzers. Ein Transport- oder Serverfehler dabei bleibt still, siehe
    // SILENT_REFRESH.
    const silentRefresh = request.context.get(SILENT_REFRESH);

    return next.handle(request).pipe(
      tap((event) => {
        // Eine Antwort ist der Beleg, dass die Verbindung wieder steht. Die
        // Meldung nimmt sich damit selbst zurück, statt bis zum nächsten
        // Routenwechsel stehen zu bleiben: Genau dieses Stehenbleiben war der
        // Grund, warum Leute "keine Verbindung" lasen, während die Seite
        // längst wieder aktuell war.
        if (event instanceof HttpResponse) {
          this.withdrawConnectionNotice();
        }
      }),
      catchError((err) => {
        // Beim Server-Rendering (Prerender) keine Browser-Seiteneffekte
        // (logout, Navigation, Notifications). Zudem ein echtes Error-Objekt
        // werfen, damit ein fehlgeschlagener API-Call den Prerender-Worker
        // nicht an einem String-Reject hängen lässt ("catch clause variable
        // is not an Error instance"). Im Browser wird weiter unten die
        // ursprüngliche HttpErrorResponse weitergereicht (Objekt mit .status,
        // .message und .error), damit Component-Handler auf diese Felder
        // zugreifen können.
        if (!isPlatformBrowser(this.platformId)) {
          const serverError = this.errorDetail(err) || err.statusText;
          return throwError(() => new Error(serverError));
        }

        // Fehlende anonyme Sitzung: Der PublicSessionInterceptor hat sie schon
        // zu holen versucht. Hier landet das 401 nur, wenn das nicht gereicht
        // hat; was dann zu melden ist, entscheidet er (nur er kennt den
        // Grund). Wer hier ankommt, ist nicht angemeldet; Abmelden und
        // Weiterleiten auf /login trüge nur Zuschauer von der Seite.
        if (isPublicSessionRequired(err)) {
          return throwError(() => err);
        }

        // Ein 429 beim Holen der Sitzung wartet PublicSessionService still ab
        // und versucht es erneut. Ein Toast je Versuch zeigte Zuschauern in
        // einer vollen Halle einen Fehler, wo die Seite nur später lädt. Reicht
        // alles Warten nicht, meldet das der PublicSessionInterceptor.
        if (
          err.status === 429 &&
          request.url.startsWith(environment.apiURL + 'public_session')
        ) {
          return throwError(() => err);
        }

        // Die Bestätigungsseite für E-Mail-Änderungen (/email-bestaetigen)
        // rendert Fehler (ungültiger/abgelaufener Link) als eigene Ansicht –
        // keine globalen Toasts oder Redirects für diesen Endpoint.
        if (request.url.includes('user/email/confirm')) {
          return throwError(() => err);
        }

        // „Passwort vergessen" meldet Fehler selbst (SessionService), inklusive
        // der Server-Nachricht. Ohne diese Ausnahme zeigt der generische
        // 4xx-Zweig weiter unten dieselbe Meldung ein zweites Mal (#84).
        if (request.url.includes('lost_password')) {
          return throwError(() => err);
        }

        // Ein ungültiger oder abgelaufener Link zum Setzen des Passworts (404)
        // erklärt die Seite /neues-passwort/:token selbst, mit dem Weg zu einem
        // neuen Link. Der generische Toast „Nicht gefunden: …" sagte nicht,
        // dass nur die neueste Mail gilt; Nutzer schickten denselben toten
        // Link bis zu 19-mal ab (16./17.11.2026).
        if (
          err.status === 404 &&
          /\/v2\/reset_password(\.json)?$/.test(request.url.split('?')[0])
        ) {
          return throwError(() => err);
        }

        // Die Abgabeseite für das Schiri-Feedback per Einmal-Link
        // (/schiri-feedback/abgeben/:token) rendert jeden Fehlerzustand als
        // eigene Ansicht. Ohne diese Ausnahme käme zusätzlich ein Toast, und
        // schlimmer: 401 würde eine Abmeldung samt Weiterleitung auf /login
        // auslösen und 403 auf die Startseite umleiten – für Personen, die hier
        // bewusst ohne Benutzerkonto unterwegs sind, eine Sackgasse.
        if (request.url.includes('referee_feedback_invitations')) {
          return throwError(() => err);
        }

        // Download der Zustimmung zum Zweitlizenz-Antrag: Die Fehlerantwort
        // ist ein Blob, hier stünde nur der Standardtext. Die Liste liest den
        // API-Text selbst (Review 23.12.2026).
        if (/user\/gf_license_consents\/\d+\/document/.test(request.url)) {
          return throwError(() => err);
        }

        // Dasselbe für den Upload des Protestformulars (/protest/:token).
        // Als Präfix, nicht als Teilstring: Der Abruf der Datei in der
        // SBK-Übersicht (admin/games/:id/protests/…) soll weiter melden.
        if (request.url.startsWith(environment.apiURL + 'protests/')) {
          return throwError(() => err);
        }

        // Dasselbe für die Einwilligung der Erziehungsberechtigten zu einer
        // Kursanmeldung (/kurs-einwilligung/:token): ohne Benutzerkonto, die
        // Seite zeigt einen ungültigen Link selbst an.
        if (request.url.includes('public/course_guardian_consents')) {
          return throwError(() => err);
        }

        // Öffentliche Kursseite und die Links aus den Anmeldemails
        // (bestätigen, abmelden): ohne Konto, jede Ansicht zeigt ihre Fehler
        // selbst (ungültiger Link, Kurs nicht gefunden, Anmeldung abgelehnt).
        if (
          request.url.includes('public/course_registrations') ||
          request.url.includes('public/referee_courses')
        ) {
          return throwError(() => err);
        }

        // Der ausdrücklich angestoßene Reset-Mail-Versand meldet einen
        // gescheiterten Versand als 502 samt Klartext-Nachricht. Der generische
        // 5xx-Zweig weiter unten würde die verschlucken und stattdessen
        // „Server-Fehler" zeigen, zusätzlich zum Toast des Component-Handlers.
        if (request.url.includes('trigger_password_reset')) {
          return throwError(() => err);
        }

        // Dasselbe beim erneuten Senden der Bestätigungsmail eines Transfer-
        // oder Freigabeantrags (api#916): Die Detailansicht zeigt die
        // Klartext-Nachricht des gescheiterten Versands. Nur die 502, alles
        // andere bleibt bei den Zweigen unten.
        if (
          err.status === 502 &&
          request.url.includes('/resend_player_confirmation')
        ) {
          return throwError(() => err);
        }

        // Die Bestätigungsseite für Transfer und Freigabe
        // (/transfer-bestaetigung) läuft ohne Konto und zeigt einen
        // unbekannten Link (404) oder einen schon entschiedenen Antrag (409)
        // selbst an. Als Pfadvergleich, damit die übrigen Transfer-Endpunkte
        // der Verwaltung weiter melden.
        if (
          /\/admin\/transfer_requests\/player_confirmation(\.json)?$/.test(
            request.url.split('?')[0]
          )
        ) {
          return throwError(() => err);
        }

        // Die Bestätigungsseite zum Zweitlizenz-/Tauschantrag
        // (/zweitlizenz-bestaetigung, api#1063) läuft ohne Konto und zeigt
        // einen ungültigen Link selbst an.
        if (request.url.split('?')[0].includes('/public/gf_consent')) {
          return throwError(() => err);
        }

        // Das Spielsekretariat per Einmal-Link (/spielsekretariat?token=…)
        // rendert jeden Fehlerzustand als eigene Ansicht, genau wie das
        // Schiri-Feedback oben. Ohne diese Ausnahme käme zum abgelaufenen Link
        // (410) ein zweiter, nicht selbstschließender Toast mit demselben Text,
        // und ein 401 würde jemanden abmelden und auf /login schicken, der hier
        // bewusst ohne Benutzerkonto arbeitet.
        if (request.url.includes('public/secretary')) {
          return throwError(() => err);
        }

        // Die Thumbnail-Seite hinter dem OBS-Bedienfeld
        // (/livestream-thumbnails?token=…) arbeitet allein mit dem
        // Overlay-Token und zeigt einen fehlenden (400), noch nicht gültigen
        // (403) oder abgelaufenen Zugang (410) selbst an. Ohne die Ausnahme
        // schickte der 403-Zweig auf die Startseite, und der 410 bekäme einen
        // zweiten Toast mit demselben Text.
        //
        // Genau dieser eine Endpunkt und als Pfadvergleich, nicht als
        // Teilstring: Die übrigen Overlay-Abrufe stellen nur Bühne und
        // Bedienfeld (Vanilla-JS, ohne diesen Interceptor), und eine
        // Teilstring-Ausnahme fing jeden künftigen Abruf mit
        // „public/overlay/" im Pfad mit ein, auch einen aus dem angemeldeten
        // Frontend, dessen 401 abmelden muss.
        if (
          /\/v2\/public\/overlay\/game_day(\.json)?$/.test(
            request.url.split('?')[0]
          )
        ) {
          return throwError(() => err);
        }

        // Kalibrierung und Highlight-Auswahl (api#838). Über den Mail-Link
        // (/highlights/bearbeiten?token=…) ohne Konto: Die Seite zeigt einen
        // unbekannten (404) oder abgelaufenen Link (410) selbst an, ein 401
        // dürfte hier niemanden abmelden. Als Admin bzw. SBK über die Spiel-ID
        // nur 403/404/422, damit eine abgelaufene Sitzung weiter abmeldet; die
        // Seite meldet einen gescheiterten Speicherversuch selbst.
        const highlightEditorPath = request.url.split('?')[0];
        if (/\/v2\/highlight_editor(\.json)?$/.test(highlightEditorPath)) {
          return throwError(() => err);
        }
        if (
          [403, 404, 422].includes(err.status) &&
          /\/games\/\d+\/highlight_editor(\.json)?$/.test(highlightEditorPath)
        ) {
          return throwError(() => err);
        }

        // Lizenzdokumente sind ein Nachschlag zu einer bereits geöffneten
        // Seite, keine eigene Ansicht. Ein 403 darauf heißt „diese Unterlagen
        // nicht", nicht „diese Seite nicht" – der generische 403-Zweig weiter
        // unten warf die Nutzerin bzw. den Nutzer aber auf die Startseite,
        // mitten aus der Spielerbearbeitung heraus. Beobachtet am 08.08. an
        // drei Spielern in Folge (Sentry SAISONMANAGER-2D): öffnen,
        // rausfliegen, zurücknavigieren, wieder rausfliegen.
        //
        // Die aufrufenden Ansichten melden den Fehlschlag selbst an Ort und
        // Stelle (player-edit über documentsFailed, license-team-detail über
        // uploadError), es geht also nichts still verloren.
        //
        // Die Auswahlliste der Dokumentarten am Spielerprofil gehört dazu: Sie
        // hängt an derselben Rechteprüfung wie die Dokumente selbst, kommt also
        // im selben Fall mit 403 zurück. Ohne diese Ausnahme wäre der Fix von
        // #240 durch die Hintertür wieder aufgehoben. Gemeint ist nur der
        // spielerbezogene Abruf, nicht der Katalog unter admin/document_types,
        // der eine eigene Ansicht hat.
        if (
          request.url.includes('license_documents') ||
          /\/players\/\d+\/document_types/.test(request.url)
        ) {
          return throwError(() => err);
        }

        // Die Kurshistorie am Schiri-Profil ist ebenfalls ein Nachschlag. Die
        // API laesst dafuer den Vereinsmanager-Zweig weg, das Profil selbst
        // aber nicht: Ein Konto mit VM- und LV-RSK-Rolle oeffnet den
        // Vereinsschiri aus einem fremden Verband und bekommt nur hier 403.
        // Die Ansicht meldet das im Abschnitt selbst (coursesFailed).
        if (/\/admin\/referees\/\d+\/courses/.test(request.url)) {
          return throwError(() => err);
        }

        // Name und Kürzel einer Mannschaft sind ein Nachschlag im
        // Vereinsformular, keine eigene Ansicht – wie die Lizenzdokumente
        // darüber. Ein 403 heißt hier „diese Mannschaft gerade nicht", nicht
        // „diese Seite nicht", und ist ohne Fehlbedienung erreichbar: Das Recht
        // endet mit dem ersten Spieltag der Liga, sobald der Landesverband das
        // Ändern während der Saison abgeschaltet hat. Eine Maske, die am
        // Vorabend geöffnet und am Spieltag gespeichert wird, bekommt ihn.
        //
        // Der generische Zweig weiter unten würde mitten aus dem Formular auf
        // die Startseite umleiten und dabei auch die übrigen Eingaben
        // wegwerfen. Die Maske meldet den Fall selbst und lädt die
        // Mannschaftsliste neu, es geht also nichts still verloren.
        if (
          err.status === 403 &&
          /\/admin\/teams\/\d+\/info(\.json)?$/.test(request.url)
        ) {
          return throwError(() => err);
        }

        // Die Spielersuche der Transfermaske meldet ihre eigenen Absagen an Ort
        // und Stelle: Beide Masken, die Direktzuweisung und der reguläre
        // Antrag, schreiben `err.error.error` in `searchError` und zeigen ihn
        // unter dem Suchfeld. Der Endpunkt formuliert genau zwei Status selbst,
        // und beide wurden bisher falsch behandelt:
        //
        // 403 („Nicht berechtigt fuer diesen Verein") leitete auf die
        // Startseite um. Die Feldmeldung war damit gar nicht zu sehen, denn die
        // Umleitung zerstört die Ansicht: Es blieb ein Toast und eine leere
        // Startseite, mitten aus der halb ausgefüllten Maske heraus. Die Suche
        // ist der erste Schritt der Direktzuweisung, der Rauswurf sah deshalb
        // aus, als sei der Vorgang selbst nicht erlaubt.
        //
        // 422 („Spieler ist bereits in diesem Verein", „Für diesen Spieler ist
        // bereits ein Transferantrag aktiv", ungültiges Geburtsdatum) leitet
        // nicht um und stand deshalb doppelt da, einmal im Feld und einmal als
        // Toast.
        //
        // Bewusst NUR diese beiden Status. Alles andere gehört weiter den
        // Zweigen unten, und das ist keine Feinheit: Der frühe return
        // übersprungen sonst auch den 401, und eine abgelaufene Sitzung würde
        // in dieser Maske nicht mehr abmelden, sondern als „Fehler bei der
        // Suche." erscheinen (die 401-Antwort trägt `message`, nicht `error`,
        // die Komponente fällt also auf ihren generischen Text zurück). Ebenso
        // bleiben 5xx, `status === 0` („Keine Verbindung zum Server") und die
        // diagnostischen console.error-Wegmarken für Sentry erhalten. Die
        // Ausnahmen für Endpunkte ohne Benutzerkonto weiter oben
        // (`public/secretary`, `referee_feedback_invitations`) dürfen den 401
        // schlucken, weil es dort nichts abzumelden gibt; hier gibt es das.
        if (
          [403, 422].includes(err.status) &&
          request.url.includes('transfer_requests/search_player')
        ) {
          return throwError(() => err);
        }

        // Das Spielerprofil ist der Ort, an dem eine Absage zu lesen sein muss,
        // nicht die Startseite. Die Spielersuche (/verwaltung/spieler/suche)
        // durchsucht bewusst den gesamten Bestand — eine Landes-SBK muss eine
        // zuziehende Person finden können —, während das Profil dahinter auf den
        // Heimat-Spielbetrieb begrenzt ist. Jeder Treffer aus einem anderen
        // Landesverband war damit ein Link, der über diesen Zweig auf die
        // Startseite führte und dabei Suchbegriff und Trefferliste mitnahm; beide
        // stehen nur im Komponentenzustand. Wer eine Person nicht sicher zuordnen
        // konnte, klickte reihum durch die Namensgleichen und flog jedes Mal
        // erneut heraus.
        //
        // Die Trefferliste verlinkt solche Profile seit api#567 gar nicht mehr
        // (`manageable`), erreichbar bleiben sie über einen kopierten Link oder
        // einen Tab, der offen stand, während sich die Rolle änderte.
        //
        // Es geht nichts still verloren, aber das gilt nur, solange BEIDE
        // Aufrufer dieser Adresse den Fall selbst melden: die Spielermaske über
        // `loadDenied` (player-edit) und die Dublettenmaske über ihren eigenen
        // error-Zweig (player-merge), die dabei auf die Suche zurückspringt. Wer
        // hier einen dritten Aufrufer anschließt, muss dasselbe tun.
        //
        // Bewusst nur der 403 und nur der Profilabruf: Der frühe return
        // überspränge sonst den 401, und eine abgelaufene Sitzung würde beim
        // Öffnen eines Profils nicht mehr abmelden. Die Aktionen unter derselben
        // Adresse (handle_license_request, set_gf_license_role, deactivate) haben
        // ihre eigenen Zweige weiter unten.
        if (
          err.status === 403 &&
          /admin\/players\/\d+\.json(\?|$)/.test(request.url)
        ) {
          return throwError(() => err);
        }

        // Der Spielplanimport meldet seine Fehler selbst, und zwar ausführlich:
        // Die Maske listet jede beanstandete Zeile einzeln auf, dazu die
        // Warnungen. Die Antwort transportiert diese Liste als JSON-String im
        // Feld `message` – genau dort, wo `errorDetail` den Text für die
        // Meldung sucht. Der generische 4xx-Zweig weiter unten zeigte deshalb
        // zusätzlich einen Toast mit rohem JSON: Ein falsches Heimteam in
        // Zeile 12 ergab neben der sauberen Liste ein
        // `{"errors":["Zeile 12: Heimteam nicht erkannt"],"warnings":[]}`.
        //
        // Bewusst NUR 400 und 422, die beiden Status, die diese Action für
        // Eingabefehler verwendet (Parse-Fehler und abgewiesener Re-Import mit
        // 400, fehlende oder unlesbare Datei mit 422, siehe api#568). Ein
        // früher return für alle Status übersprungen sonst auch den 401, und
        // eine mitten im Import abgelaufene Sitzung würde dann nicht mehr
        // abmelden. Ebenso bleiben 5xx und `status === 0` bei den Zweigen
        // unten, denn die meldet die Maske nicht so genau.
        if (
          [400, 422].includes(err.status) &&
          request.url.includes('leagues/import_schedule')
        ) {
          return throwError(() => err);
        }

        // Der CSV-Nachtrag der Vereinsspielerliste meldet seine Fehler ebenso
        // selbst, und zwar an der Stelle, an der hochgeladen wurde: Die Maske
        // zeigt den Text aus `message` im roten Kasten unter dem Dateifeld
        // (fehlende Spalte „ID", kaputtes Encoding, zu große Datei — jeder
        // davon benennt, was an der Datei zu ändern ist). Der generische
        // 4xx-Zweig weiter unten stellte denselben Satz zusätzlich als Toast
        // ohne Selbstschließen daneben.
        //
        // Der 403 wiegt schwerer als die doppelte Meldung: Er warf über den
        // generischen Zweig auf die Startseite und nahm den geöffneten
        // Import-Bereich samt dem Bericht des vorigen Laufs mit. Er ist
        // erreichbar, ohne dass jemand etwas falsch macht — ein Tab, der offen
        // stand, während die Vereinsrolle sich änderte, trifft beim Hochladen
        // auf die Absage von `resolve_vm_club`.
        //
        // Bewusst NUR 403 und 422, die beiden Status dieser Action für Absagen
        // und Dateifehler. Ein früher return für alle Status übersprünge sonst
        // auch den 401, und eine mitten im Import abgelaufene Sitzung würde
        // dann nicht mehr abmelden; 400 (fehlende club_id) und 5xx bleiben
        // ebenfalls bei den Zweigen unten, denn die benennt die Maske nicht.
        if (
          [403, 422].includes(err.status) &&
          request.url.includes('admin/vm/players/import')
        ) {
          return throwError(() => err);
        }

        // Die Spielerdaten-Rangliste hat einen eigenen Fehlerkasten samt
        // Wiederholen-Knopf, und sie benennt darin die Meldung der API (der
        // Endpunkt antwortet bei nicht lesbarem Aggregat bewusst mit 503 und
        // einem eigenen Text). Ohne diese Ausnahme stünde jeder Vorfall
        // zweimal da, einmal generisch als Toast.
        //
        // Schwerer als die Doppelung wäre das Stapeln: Die Toasts kommen mit
        // `autoClose: false` und werden nur bei `NavigationStart` geleert (siehe
        // unten). Diese Ansicht wechselt die Route nie, jeder Filterklick lädt
        // nur neu — bei liegendem Aggregat also ein deckungsgleicher Toast pro
        // Klick, deckungsgleich übereinander, einzeln wegzuklicken. Sechster
        // Fall dieser Bauart.
        //
        // Bewusst NICHT 401 und 403: Die Abmeldung und die Umleitung bei einem
        // fremden Verein sind genau das, was hier passieren soll, und die
        // Ansicht ist danach zerstört. Die Komponente meldet die übrigen
        // Fehlschläge (außer 422, siehe isHandledHttpNoise) selbst an Sentry,
        // weil ihr `catchError` sie aus Angulars ErrorHandler nimmt.
        if (
          ![401, 403].includes(err.status) &&
          request.url.includes('admin/player_statistics')
        ) {
          return throwError(() => err);
        }

        // Anlegen und Aufheben einer Spielersperre sind Aktionen aus einer
        // bereits geöffneten Arbeitsfläche heraus: aus dem Sperrformular im
        // Spielerprofil oder aus der Zeile der Lizenzliste. Beide können
        // planmäßig 403 bekommen, denn die API prüft den Geltungsbereich
        // schärfer, als die Oberfläche ihn kennt: Der Knopf hängt nur am Recht
        // `player_suspend` (Admin oder SBK), während der Endpunkt zusätzlich
        // Heimatverband, Liga und Spielbetrieb der Sperre gegen die eigene
        // Rolle hält. Eine Landes-SBK sieht in der Verbandsliste also durchaus
        // Sperren, die sie nicht aufheben darf.
        //
        // Ohne diese Ausnahme warf jeder solche Klick auf die Startseite: aus
        // der Lizenzliste heraus samt Filterzustand — die laut Projektnotizen
        // schon einmal über zehn Sekunden brauchte — oder aus dem halb
        // ausgefüllten Sperrformular. Die eigene Meldung der Komponente ging
        // dabei unter, weil sie mit `keepAfterRouteChange: false` kommt und
        // dieselbe Navigation sie löscht. Beide Komponenten benennen die
        // Absage selbst, ein Toast von hier wäre zusätzlich die zweite Meldung
        // zum selben Vorfall.
        //
        // Bewusst NUR 403 und 422, die beiden Status dieser Actions für Absagen
        // und Regelverstöße. Der 401 bleibt bei den Zweigen unten, damit eine
        // mitten im Formular abgelaufene Sitzung weiterhin abmeldet; 5xx und
        // `status === 0` ebenfalls, die benennt die Maske nicht. Siebter Fall
        // dieser Bauart nach #240, api#437, Gespann-Historie, Spielersuche,
        // VM-Import und Spielerdaten-Rangliste.
        if (
          [403, 422].includes(err.status) &&
          /admin\/players\/\d+\/suspensions(\/\d+)?(\.json)?$/.test(request.url)
        ) {
          return throwError(() => err);
        }

        // Die Gespann-Historie ist ein Nachschlag zur bereits geöffneten
        // Ansetzung, genau wie die Lizenzdokumente oben: Sie sortiert im
        // Dropdown von Schiri 2 die Gespannpartner nach oben. Ein 403 darauf
        // heißt „diese Historie nicht", nicht „diese Ansetzung nicht".
        //
        // Der 403 ist keine Randlage: Die Ansetzungsliste ist über den
        // Spielbetrieb des Spiels gescopt, `can_access_referee?` dagegen über
        // die Person (Vereine des LV bzw. eigener Spielbetrieb). Trägt eine
        // bestehende Ansetzung jemanden von außerhalb dieses Personen-Scopes
        // (LV-übergreifend durch FD/Admin angesetzt, oder eine ausgelaufene
        // Vereinsfreigabe), fragt schon das Hineinklicken in das Feld für
        // Schiri 2 eine fremde Person ab. Ohne diese Ausnahme wirft ein reiner
        // Fokuswechsel den Ansetzer auf die Startseite, mitsamt Filtern und
        // halb eingetragenen Zeilen. Dritter Fall dieser Bauart nach #240
        // (Lizenzdokumente) und api#437 (Spielbericht).
        //
        // Gilt für alle Status: Ohne Historie bleibt die alphabetische
        // Kandidatenliste stehen und die im Profil hinterlegte Nummer wird
        // weiterhin vorgezogen, es geht also keine Entscheidung verloren. Ein
        // Toast je Zeile wäre bei zwölf Zeilen zwölf gestapelte Meldungen.
        // Gemeint ist nur der personenbezogene Abruf; die Eigensicht unter
        // `referee/history/partners` hat eine eigene Ansicht und bleibt außen.
        if (/\/referees\/\d+\/partners(\.json)?$/.test(request.url)) {
          return throwError(() => err);
        }

        // Anfragen im Spielsekretariats-Modus tragen den Einmal-Token als
        // Kopfzeile (SecretaryTokenInterceptor, der in der Kette vor diesem
        // steht). Für sie gibt es keine Sitzung, die man abmelden könnte, und
        // keine Startseite, auf die man sinnvoll zurückfällt: Wer den
        // Spielbericht an einem solchen Link führt, hat kein Benutzerkonto und
        // findet nach einer Weiterleitung auf /login nicht zurück. Gemeldet wird
        // trotzdem, nur eben ohne Rauswurf.
        //
        // Der fehlende Login gehört zur Bedingung: Der Token wird nirgends
        // gelöscht, eine Registerkarte, in der einmal ein Sekretariats-Link
        // offen war, schickt ihn also dauerhaft mit. Ohne diese zweite Hälfte
        // verlöre eine Person, die sich danach in derselben Registerkarte
        // anmeldet, bei abgelaufener Sitzung die Abmeldung samt Weiterleitung
        // und bekäme stattdessen einen Hinweis auf einen Link, mit dem sie nicht
        // arbeitet.
        const secretaryMode =
          request.headers.has('X-Secretary-Token') &&
          !this.sessionService.currentUserValue;

        // Der Spielbericht ist eine Arbeitsfläche, keine Seite, die man betritt
        // oder nicht. Ein 403 auf eine einzelne Aktion darin heißt „dieses Feld
        // nicht", nicht „dieser Spielbericht nicht": Ob die Bedienelemente
        // überhaupt erscheinen, entscheidet bereits `game.permission`
        // (`edit_game_report`, siehe canEditGame() in match-report.component.ts).
        // Ohne diese Ausnahme sprang die Oberfläche mitten im laufenden Spiel auf
        // die Startseite, und zwar bei jedem weiteren Versuch erneut. Beobachtet
        // am 15.08. bei der DM der Damen: 19 abgewiesene Speicherungen von
        // Spielsekretariat, Zeitnehmer, Livestream-Link, Zuschauerzahl,
        // Anwurfzeit und Auszeiten, jede mit Rauswurf.
        //
        // Alle Endpunkte unter `user/games/` sind Aktionen aus einem bereits
        // geöffneten Bericht heraus, keiner davon ist ein Seiteneinstieg. Die
        // SBK-Übersicht (match-report-index.component.ts) nutzt mit `scan` und
        // `game_status` zwei davon ebenfalls; auch dort ist eine Liste der
        // falsche Ort für einen Rauswurf, die Ausweitung ist also gewollt.
        //
        // Bewusst ohne frühen return wie bei den Lizenzdokumenten weiter oben:
        // Der Bericht braucht den 401-Zweig (Sitzung läuft mitten im Spiel ab)
        // und er braucht die Meldung, sonst sieht niemand, dass die Eingabe
        // nicht angekommen ist.
        //
        // Die Ursache der 403 vom 15.08. lag in der API (der ausrichtende Verein
        // war von den Kopfdaten ausgesperrt), behoben in
        // floorballdeutschland/saisonmanager-api#437. Diese Ausnahme bleibt
        // unabhängig davon richtig: Ein einzelnes abgelehntes Feld darf niemanden
        // aus einem laufenden Spielbericht werfen, gleich aus welchem Grund.
        const matchReportRequest = request.url.includes('user/games/');

        // Schusserfassung im Tabletmodus (fe#344). Diese Endpunkte liegen unter
        // `games/`, nicht unter `user/games/`, fallen also nicht unter die
        // Ausnahme darüber. Nach dem Berichtsabschluss antwortet die API
        // Vereinen planmäßig mit 403; mit der Umleitung auf die Startseite lag
        // der lokale Schusspuffer danach still und verloren. Ein 404 ist beim
        // Löschen erwartet (der Schuss ist schon weg). Für beide schweigt der
        // Interceptor, die Erfassung zeigt den Zustand selbst an. Ebenso für
        // die Rückmeldung zur Beta (fe#560) und die Anfrage nach dem
        // Highlight-Link (api#838), die ihren Fehler jeweils selbst melden.
        //
        // Als Regex auf das Pfadende, kein offener Teilstring: `shots` allein
        // träfe auch fremde Pfade.
        const tabletShotRequest =
          /\/games\/\d+\/(shots(\.json|\/[^/]+(\.json|\/link\.json))|(tablet_(capture|feedback)|highlight_request)\.json)$/.test(
            request.url.split('?')[0]
          );

        // Der Overlay-Zugang hängt am SPIELTAG (`user/game_days/:id/overlay_link`)
        // und fällt deshalb nicht unter `user/games/` darüber. Der Zustandsabruf
        // läuft still im Hintergrund, sobald der Abschnitt „Livestream-Overlays"
        // gerendert wird, und seine Rechteregel ist mit Absicht enger als die am
        // Spielbericht: Der Gastverein darf seine Aufstellung führen
        // (`pregame_edit_guest`), einen Overlay-Zugang aber nicht erzeugen (siehe
        // GameDayLinkAuthorization in der API, die Linie endet am Ausrichter).
        //
        // Ein Gast-Teammanager im geöffneten Spielbericht bekommt auf diesen
        // Abruf also planmäßig 403 -- und flog dafür bisher auf die Startseite,
        // mitten aus dem Bericht heraus, ohne je einen Knopf gedrückt zu haben.
        // Mit dem Abschnitt in der Sekretariats-Übersicht steht die Komponente
        // zusätzlich je Spieltag in einer Liste, dort wäre es dasselbe Bild.
        //
        // Dasselbe gilt für den Lesezugang je Mannschaft
        // (`user/game_days/:id/teams/:team_id/overlay_read_link`, feedback#82):
        // Ein 403 dort heißt „dieser Zugang nicht", nicht „diese Seite nicht".
        const overlayLinkRequest =
          /user\/game_days\/\d+\/(teams\/\d+\/)?overlay(_read)?_link/.test(
            request.url
          );

        // Anlegen, Deaktivieren und Reaktivieren einer Person sind Aktionen aus
        // einer bereits geöffneten Arbeitsfläche heraus: aus der Zeile der
        // Vereinsspielerliste oder aus dem geöffneten Formular. Ein 403 darauf
        // heißt „diese Aktion nicht", nicht „diese Seite nicht" – der
        // generische Zweig weiter unten warf dagegen auf die Startseite, mitten
        // aus der Liste heraus, und nahm dabei die halb eingetragenen
        // Stammdaten des Formulars mit. Vierter Fall dieser Bauart nach #240
        // (Lizenzdokumente), api#437 (Spielbericht) und der Gespann-Historie.
        //
        // Praktisch wird der 403 mit api#530: Die Entscheidung über den
        // Vereinsbestand liegt seither beim Vereinsmanager, ein noch offener
        // Tab einer Teammanager*in trifft also auf eine Absage. Die Meldung
        // nennt die zuständige Rolle und gehört genau dorthin, wo geklickt
        // wurde. Bewusst ohne frühen return: Ohne Meldung sähe niemand, dass
        // die Aktion nicht angekommen ist.
        const playerClubDecision =
          /admin\/players(\.json)?$/.test(request.url) ||
          /admin\/players\/\d+\/(de|re)activate(\.json)?$/.test(request.url);

        // Die Entscheidung über einen Lizenzantrag ist eine Aktion aus einer
        // bereits geöffneten Arbeitsfläche heraus, kein Seiteneinstieg:
        // Erteilen, Ablehnen und der Widerruf einer Ablehnung sitzen in einer
        // Tabellenzeile der Lizenzübersicht, und deren Suchbegriffe, zwölf
        // Filter und Seitenzahl stehen ausschließlich im Komponentenzustand (im
        // Storage liegt nur die Seitengröße). Ein 403 darauf heißt „diese Lizenz
        // nicht", nicht „diese Liste nicht" – der generische Zweig warf dagegen
        // auf die Startseite und nahm die ganze Filterung mit.
        //
        // Der 403 ist keine Randlage: Die Liste zeigt auch Mannschaften, die
        // einer Liga nur über `cup_leagues` angehören, während
        // `sbk_can_access_license?` beim Schreiben ausdrücklich nur die
        // Hauptliga der Mannschaft prüft. Eine auf einen Spielbetrieb begrenzte
        // SBK sieht damit Zeilen, deren Entscheidung die API abweist. Fünfter
        // Fall dieser Bauart nach #240 (Lizenzdokumente), api#437
        // (Spielbericht), der Gespann-Historie und api#530 (Spieleranlage).
        //
        // Bewusst ohne frühen return: Die Meldung soll bleiben, sonst sieht
        // niemand, dass die Entscheidung nicht angekommen ist, und der
        // 401-Zweig muss weiter greifen.
        const licenseDecision =
          /admin\/players\/\d+\/handle_license_request(\.json)?$/.test(
            request.url
          );

        // Die Erst-/Zweitlizenz-Zuordnung ist ein Knopf im geöffneten
        // Spielerprofil, kein Seiteneinstieg. Ein 403 darauf heißt „diese
        // Lizenz nicht", nicht „dieses Profil nicht" – der generische Zweig
        // warf dagegen auf die Startseite und nahm die ganze Maske mit, samt
        // allem, was daneben halb ausgefüllt war. Sechster Fall dieser Bauart
        // nach #240 (Lizenzdokumente), api#437 (Spielbericht), der
        // Gespann-Historie, api#530 (Spieleranlage) und der Lizenzentscheidung.
        //
        // api#555 lässt die Knöpfe außerhalb des eigenen Spielbetriebs
        // verschwinden, die 403 wird damit zur Randlage. Sie bleibt aber
        // erreichbar: Ein Tab, der offen stand, während die Rolle sich änderte,
        // trifft weiter auf eine Absage, und die rechtfertigt keinen Rauswurf
        // aus dem Profil.
        //
        // Es ist der EINZIGE verbleibende 403-Weg dieser Aktion. Die übrigen
        // Absagen von `set_gf_license_role` – Tausch-Limit der Saison,
        // unveränderte Zuordnung, Liga außerhalb des GF-Erwachsenenbereichs –
        // antworten mit 422 und landen im generischen 4xx-Zweig, nicht hier.
        // Ohne diesen Hinweis liest sich die Ausnahme später gewichtiger, als
        // sie ist.
        const gfRoleDecision =
          /admin\/players\/\d+\/set_gf_license_role(\.json)?$/.test(
            request.url
          );

        // Spielberechtigung für FD-Runden (api#1062 Teil B): Erteilen und
        // Zurücknehmen sind Knöpfe in der Liga-Lizenzliste. Ein 403 (Recht
        // inzwischen weg, Liga außerhalb des FD-Spielbetriebs) heißt „diese
        // Aktion nicht“, nicht „diese Seite nicht“. Das Lesen antwortet ohne
        // Recht mit 200 und `may_grant: false`.
        // Zweitlizenz- und Tauschanträge (api#1063): Knöpfe in Liste und
        // Team-Lizenzwesen, ein 403 heißt „diese Aktion nicht“.
        const gfRequestAction =
          /\/(user|admin)\/(gf_license_requests|gf_license_consents)(\/|\.json|$)/.test(
            request.url.split('?')[0]
          );
        const roundGrantDecision =
          /admin\/leagues\/\d+\/eligibility_grants(\/\d+)?(\.json)?$/.test(
            request.url.split('?')[0]
          );

        // Die Fortführungsteams (api#1065) lädt die Lizenzseite einer Liga als
        // eigenen Abschnitt. Die Seite selbst darf jeder Admin lesen, die
        // Zuordnung verlangt aber das Recht an der Liga. Ein 403 darf deshalb
        // nicht die ganze Lizenzseite verlassen (Review 30.12.2026).
        const continuationTeamsRequest =
          /admin\/leagues\/\d+\/continuation_teams(\.json)?$/.test(
            request.url.split('?')[0]
          );

        // Den Nachnamen aus der öffentlichen Anzeige nehmen und zurückholen
        // läuft aus dem geöffneten Spielerprofil heraus, es ist kein
        // Seiteneinstieg. Der 403 ist erreichbar, ohne dass
        // jemand etwas falsch macht: Der Knopf hängt an `can_hide_public_last_name`
        // aus der Profilantwort, und eine Registerkarte, die offen stand,
        // während die Rolle sich änderte, trifft beim Klick auf die Absage. Der
        // generische Zweig warf dafür auf die Startseite und nahm den getippten
        // Vermerk mit.
        //
        // Nur der 403 ist gemeint. Der 401 muss weiter abmelden, und die
        // übrigen Absagen dieser beiden Aktionen (Nachname fehlt schon, ist
        // gar nicht weggelassen, zu langer Vermerk) antworten mit 422 und
        // landen im
        // generischen 4xx-Zweig, der ohnehin auf der Seite bleibt.
        const publicLastNameDecision =
          /admin\/players\/\d+\/(hide|show)_public_last_name(\.json)?$/.test(
            request.url
          );

        if (err.status === 401 && !request.url.includes('login.json')) {
          if (secretaryMode) {
            // Nur einmal je Sitzung: Die Spielansicht fragt die internen Felder
            // alle 30 Sekunden neu ab (match.component.ts). Ohne die Sperre
            // stapelt ein abgelaufener Link zwei Meldungen pro Minute
            // übereinander, die sich nicht von selbst schließen.
            //
            // Die Sperre gilt aber nur für dieses Nachfragen, nicht für eine
            // Aktion. Eine Eingabe, die ins Leere läuft, muss jedes Mal gemeldet
            // werden: Sonst verbraucht das Polling die eine erlaubte Meldung —
            // und weil der Spielstart seine eigene Meldung verloren hat (der
            // generische Toast verdeckte die Serverbegründung), täte der Knopf
            // danach sichtbar gar nichts mehr. Lesen wird gedrosselt, Schreiben
            // nicht.
            const repeatedRead =
              request.method === 'GET' && this.secretaryLinkRejected;

            if (!repeatedRead) {
              this.secretaryLinkRejected = true;
              this._notificationService.error(
                'Der Spielsekretariats-Link gilt nicht mehr. Bitte einen neuen Link anfordern.',
                { autoClose: false, keepAfterRouteChange: true }
              );
            }
          } else {
            const returnUrl = this._router.url;
            this.sessionService.logout(false, true, 'Bitte einloggen.', false);
            this._router.navigate(['/login'], { queryParams: { returnUrl } });
          }
        }

        if (err.status === 403 && !tabletShotRequest) {
          // Im Spielbericht bleibt die Ansicht stehen, es gibt also keinen
          // Routenwechsel mehr. Ausgerechnet die Umleitung war bisher aber das
          // Einzige, was alte Meldungen aufgeräumt hat: Die Notification-
          // Komponente hängt jede Meldung an (`notifications.push`) und leert
          // die Liste nur bei `NavigationStart`. Mit `autoClose: false` blieben
          // bei 19 abgewiesenen Speicherungen 19 deckungsgleiche Hinweise
          // stehen, ohne Versatz übereinander gelegt und einzeln wegzuklicken.
          // Deshalb schließt diese Meldung im Bericht von selbst; die Eingabe
          // bleibt im Feld stehen, ein kurzer Hinweis genügt also. Dasselbe
          // Stapelproblem löst der 401-Zweig oben über `secretaryLinkRejected`.
          const staysOnPage =
            matchReportRequest ||
            overlayLinkRequest ||
            playerClubDecision ||
            licenseDecision ||
            gfRoleDecision ||
            roundGrantDecision ||
            gfRequestAction ||
            continuationTeamsRequest ||
            publicLastNameDecision;
          this._notificationService.error(
            'Berechtigungsfehler: ' + (this.errorDetail(err) || 'Kein Zugriff'),
            {
              autoClose: staysOnPage,
              keepAfterRouteChange: !staysOnPage,
            }
          );
          if (!secretaryMode && !staysOnPage) {
            this._router.navigate(['/']);
          }
        }

        // Die Tablet-Auswertung eines Spiels (fe#344) und ihre Torszenen
        // (fe#555) antworten mit 404, wenn es keine Tablet-Daten gibt. Die
        // Spielseite fragt nur bei `tablet_capture` an, zeigt einen
        // Fehlschlag der Statistik selbst im Reiter an und blendet fehlende
        // Szenen still aus; eine Meldung über die ganze Seite wäre zu laut.
        const tabletEvaluation =
          /\/games\/\d+\/(detailed_stats|highlights)\.json$/.test(request.url);
        if (
          err.status === 404 &&
          !request.url.includes('/user/referees/') &&
          !tabletEvaluation &&
          !tabletShotRequest
        ) {
          // Nur Status und Pfad, nicht das ganze Fehlerobjekt: Sentry legt
          // console-Aufrufe als Wegmarken ab und serialisiert deren Argumente
          // mehrere Ebenen tief. Ein HttpErrorResponse trägt in .error den
          // geparsten Antwortkörper, bei Verwaltungsabrufen also Spieler- und
          // Schiedsrichter-Datensätze (#230).
          console.error(`HTTP 404: ${request.method} ${request.url}`);
          this._notificationService.error(
            'Nicht gefunden: ' +
              (this.errorDetail(err) || 'Ressource nicht gefunden'),
            {
              autoClose: false,
              keepAfterRouteChange: true,
            }
          );
        }

        // Übrige 4xx (z. B. 400, 409, 422) sichtbar machen. Bisher wurden diese
        // stillschweigend verschluckt ("der Button tut nichts"). 401/403/404
        // sind oben bereits gesondert behandelt.
        //
        // Ein 429 beim Nachladen im Takt bleibt still: Die Abrufgrenze der API
        // gilt je Netz, in einem vollen Hallen-WLAN kann sie greifen, ohne dass
        // der Zuschauer etwas falsch gemacht hätte. Der nächste Takt holt die
        // Daten nach, ein stehenbleibender Fehler-Toast hülfe niemandem.
        //
        // Nur lesende Abrufe: SILENT_REFRESH hängt auch an den Schreibwegen der
        // Tablet-Schusserfassung. Die hört bei einem 429 auf, automatisch zu
        // senden; dort muss der Toast den Grund nennen.
        const throttledRefresh =
          err.status === 429 && silentRefresh && request.method === 'GET';
        if (
          err.status >= 400 &&
          err.status < 500 &&
          ![401, 403, 404].includes(err.status) &&
          !throttledRefresh
        ) {
          this._notificationService.error(
            this.errorDetail(err) ||
              'Die Eingabe konnte nicht verarbeitet werden.',
            { autoClose: false, keepAfterRouteChange: false }
          );
        }

        if (err.status >= 500 && !silentRefresh) {
          this._notificationService.error(
            'Server-Fehler. Bitte versuche es später erneut.',
            { autoClose: false, keepAfterRouteChange: false }
          );
        }

        if (err.status === 0 && !silentRefresh) {
          this.connectionNoticeShown = true;
          this._notificationService.error(CONNECTION_LOST_MESSAGE, {
            autoClose: false,
            keepAfterRouteChange: false,
          });
        }

        // Fehler mit einem Erfolgsstatus erreichen keinen der Zweige oben:
        // Angular baut eine HttpErrorResponse mit unverändertem Status, wenn
        // der Body einer 2xx-Antwort kein gültiges JSON ist – etwa eine
        // Captive-Portal- oder Wartungsseite, die mit 200 ausgeliefert wird.
        // Ohne diesen Zweig bleibt so ein Fehlschlag völlig stumm, seit
        // Komponenten sich auf den Interceptor verlassen statt auf einen
        // eigenen Toast (#228).
        if (err.status > 0 && err.status < 400) {
          // Wie oben: kein ganzes Fehlerobjekt in die Konsole, sonst landet der
          // Antwortkörper über die Sentry-Wegmarken im Monitoring (#230).
          //
          // Die Zeile steht bewusst VOR der Ausnahme fürs Nachladen: Still ist
          // nur der Toast. Bliebe auch die Konsole leer, hinterließe eine
          // Wartungsseite, die mit Status 200 ausgeliefert wird, im Hintergrund
          // gar keine Spur mehr.
          console.error(
            `Unlesbare Antwort (${err.status}): ${request.method} ${request.url}`
          );

          if (!silentRefresh) {
            this._notificationService.error(
              'Die Antwort des Servers war unlesbar. Bitte versuche es erneut.',
              { autoClose: false, keepAfterRouteChange: false }
            );
          }
        }

        // Die ursprüngliche HttpErrorResponse weiterreichen (statt eines bloßen
        // Strings): aufrufende error-Handler können so auf .status, .message und
        // den .error-Body (inkl. errors[]) zugreifen.
        return throwError(() => err);
      })
    );
  }

  // Nimmt genau die Verbindungsmeldung zurück, keine anderen: `clear` nähme
  // alles bis auf die Einträge mit `keepAfterRouteChange` und damit auch eine
  // Validierungsmeldung, die die Maske daneben gerade noch braucht.
  //
  // Ist die Meldung inzwischen anders verschwunden, geht der Aufruf ins Leere.
  // Genau deshalb hängt der Merker hier und nicht an der Anzeige: Er darf
  // falsch liegen, ohne etwas zu verbergen.
  private withdrawConnectionNotice(): void {
    if (!this.connectionNoticeShown) return;

    this.connectionNoticeShown = false;
    this._notificationService.dismiss(CONNECTION_LOST_MESSAGE);
  }
}
