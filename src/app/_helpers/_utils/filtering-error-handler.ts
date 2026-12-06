import { ErrorHandler } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import * as Sentry from '@sentry/angular';
import {
  ChunkRecoveryEnv,
  isChunkLoadError,
  recoverFromChunkLoadError,
  safeSessionStorage,
} from './chunk-load-recovery';

/**
 * HTTP-Antwortstatus, die nicht an Sentry gehen, weil der Nutzer sie schon
 * sieht oder sie nichts über den Code aussagen.
 *
 * `0` heißt: Die Anfrage kam nie an oder wurde abgebrochen – Funkloch, Wechsel
 * des Netzes, oder die Seite wurde während des Ladens verlassen. `401` ist der
 * erwartbare Zustand „nicht angemeldet", den vor allem Suchmaschinen auslösen.
 *
 * Bei `401` meldet der ErrorInterceptor ab, bei `0` zeigt er einen Hinweis. Was
 * hier ankommt, ist die Dublette dazu: Komponenten ohne eigenen `error`-Zweig
 * lassen den Fehler zusätzlich in Angulars ErrorHandler laufen.
 *
 * Eine Ausnahme kennt der Hinweis seit fe#489: Anfragen, die eine Ansicht im
 * Takt nachlädt (SILENT_REFRESH), zeigen bei `0` nichts mehr an. Diese Fälle
 * sind damit nirgends sichtbar, und das ist Absicht. Status 0 entsteht bei
 * jedem gesperrten Bildschirm und jedem Netzwechsel, eine Meldung je Vorfall
 * ergäbe im Monitoring eine Flut ohne Aussage. Ein echter Ausfall fällt
 * anders auf: Die Anfragen der Oberfläche selbst schlagen dann ebenfalls fehl,
 * und die melden weiter.
 *
 * `422` ist eine Absage der API mit Begründung, beim Kader etwa „Spieler
 * bereits vorhanden", „Kein Lizenzantrag für … im aufstellenden Team" oder
 * „Kader voll: …". Der ErrorInterceptor zeigt den Text im generischen
 * 4xx-Zweig an. Wo er für einen Endpunkt eine Ausnahme macht (Highlight-Editor,
 * Transfersuche, Spielplanimport, Sperren u. a.), zeigt ihn die Komponente
 * selbst; jede dieser Komponenten hat dafür einen eigenen `error`-Zweig
 * (geprüft für fe#706). Gemeldet wurde die 422 trotzdem, sobald die Komponente
 * keinen `error`-Zweig hatte: Allein das Hinzufügen zum Kader
 * (`lineup/<seite>/add_player`) machte im Dezember 2026, nach 2.10.0, vier
 * von fünf Meldungen in SAISONMANAGER-2D aus. Weil Sentry alle
 * „Http failure response"-Fehler mangels Stacktrace in dieses eine Issue
 * gruppiert, verdeckten sie dort die übrigen Status.
 *
 * In Kauf genommen: Eine 422 kann auch ein Frontendfehler sein (unbekannte
 * Seite, ungültige Parameter). Den Text sieht der Nutzer dann trotzdem, und
 * die API protokolliert die Anfrage.
 *
 * Bewusst NICHT gefiltert: 403, 404 und die übrigen 4xx sowie 5xx. Ein 403 oder
 * 404 kann eine falsche Annahme im Frontend sein (ein Menüpunkt, den die Rolle
 * nicht nutzen darf, eine veraltete ID), und ein 502 sieht nur der Browser –
 * die API meldet ihn nicht selbst, weil sie ihn gar nicht erzeugt hat.
 */
const IGNORED_HTTP_STATUS = [0, 401, 422];

/**
 * Packt die Ausnahme aus, die Angular über zone.js eingewickelt hat.
 *
 * Ohne das Auspacken greift die Statusprüfung unten nur zufällig: Was in
 * `handleError` ankommt, ist je nach Aufrufweg der Fehler selbst oder ein
 * Wrapper mit `ngOriginalError`. Sentrys eigener Handler macht dasselbe
 * (`tryToUnwrapZonejsError`).
 */
function unwrap(error: unknown): unknown {
  const wrapped = error as { ngOriginalError?: unknown } | null;
  return wrapped?.ngOriginalError ?? error;
}

/**
 * Bereits behandelter Netz- oder Anmeldezustand oder Absage mit Begründung
 * (422), also keine Meldung wert.
 */
export function isHandledHttpNoise(error: unknown): boolean {
  const original = unwrap(error);
  return (
    original instanceof HttpErrorResponse &&
    IGNORED_HTTP_STATUS.includes(original.status)
  );
}

/**
 * Sentrys ErrorHandler mit einem Filter davor.
 *
 * Der Filter MUSS hier sitzen und nicht in `beforeSend`: Sentrys Handler ruft
 * `captureException` nicht mit der Ausnahme auf, sondern mit dem Ergebnis
 * seines Extractors. Bei einer `HttpErrorResponse` ist das eine
 * Zeichenkette (`Http failure response for <url>: 0 Unknown Error`), das
 * ursprüngliche Objekt ist in `beforeSend` also gar nicht mehr vorhanden – ein
 * `instanceof`-Test dort ist toter Code. Genau so war fe#239 gebaut, und die
 * Meldungen liefen unverändert weiter.
 *
 * Ein Test, der `beforeSend` eine selbst gebaute `HttpErrorResponse` reicht,
 * bestätigt dabei nur die eigene Annahme über das SDK. Deshalb prüft der Test
 * zu dieser Klasse, ob der echte Sentry-Handler aufgerufen wird oder nicht.
 *
 * Zusätzlich die Stelle, an der ein fehlgeschlagenes Nachladen eines
 * Programmteils die Seite neu lädt (siehe chunk-load-recovery.ts). Das gehört
 * hierher und nicht in den Router: Ein solcher Fehler entsteht nicht nur beim
 * Wechsel in einen noch nicht geladenen Bereich, sondern auch bei jedem
 * `import()` innerhalb einer Komponente, und beide Wege enden hier.
 */
export class FilteringErrorHandler implements ErrorHandler {
  private readonly delegate: ErrorHandler;
  private readonly recovery: ChunkRecoveryEnv;

  constructor(
    delegate: ErrorHandler = Sentry.createErrorHandler({ showDialog: false }),
    recovery: ChunkRecoveryEnv = {
      now: () => Date.now(),
      storage: safeSessionStorage(),
      // `navigator.onLine` ist in jedem unterstuetzten Browser vorhanden; der
      // Rueckfall auf true haelt das Verhalten dort unveraendert, wo es fehlt.
      online: () => navigator.onLine ?? true,
      reload: () => window.location.reload(),
    }
  ) {
    this.delegate = delegate;
    this.recovery = recovery;
  }

  handleError(error: unknown): void {
    if (isHandledHttpNoise(error)) return;

    // Ein Chunk-Ladefehler wird beim ERSTEN Neuladen eines Tabs nicht gemeldet.
    //
    // Früher wurde jeder gemeldet, als Hinweis auf ein schiefgegangenes Deploy.
    // In der Praxis lagen die Dateien aber fast immer auf dem Server (`scp`
    // löscht nichts): Es waren Ladeabbrüche in iOS-WebViews, Apple Mail und
    // Safari nach dem Aufwachen, über 1000 Meldungen in vier Tagen
    // (SAISONMANAGER-2B), die das Sentry-Kontingent aufbrauchten. Einmal neu
    // laden behebt sie.
    //
    // Gemeldet wird, was das nicht behebt:
    // - Ein Tab lädt deswegen zum zweiten Mal neu, gleich wann. Das trifft
    //   auch den Klick ins Menü auf ein wirklich fehlendes Modul: Der Router
    //   setzt die Adresse erst nach dem Laden, das Neuladen landet auf der
    //   Ausgangsseite, und erst der nächste Klick scheitert wieder.
    // - Der Fehler kommt innerhalb des Zeitfensters erneut (z. B. ein
    //   Direktaufruf einer Adresse, deren Modul fehlt), dann wird nicht neu
    //   geladen.
    // - Es wird gar nicht neu geladen (offline, kein Speicher).
    if (isChunkLoadError(error)) {
      const reloaded = recoverFromChunkLoadError(
        this.recovery,
        (reloadsInTab) => {
          if (reloadsInTab > 1) this.delegate.handleError(error);
        }
      );
      if (reloaded) return;
    }

    this.delegate.handleError(error);
  }
}
