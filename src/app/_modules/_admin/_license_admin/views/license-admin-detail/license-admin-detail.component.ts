import {
  Component,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  Club,
  GfRole,
  League,
  PlayerLicense,
  PlayerLicenseHistory,
  PlayerOtherLicense,
  PlayerWithLicense,
  TeamWithPlayers,
} from '@floorball/types';
import {
  NotificationService,
  PlayerService,
  SettingsService,
} from '@floorball/core';
import { TranslocoService } from '@jsverse/transloco';
import { finalize } from 'rxjs/operators';
import { readUploadedAt } from '../../_utils/document-upload-date';
import { latestLicenseHistory } from 'src/app/_helpers/_utils/license-status';
import { todayInBerlin } from 'src/app/_helpers/_utils/weekday-time';

@Component({
  selector: 'fb-license-admin-detail',
  templateUrl: './license-admin-detail.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class LicenseAdminDetailComponent implements OnInit {
  @Input()
  initiallyOpen = false;

  @Input() set forceOpen(val: boolean) {
    this.open = val;
  }

  @Input()
  player!: PlayerWithLicense;

  @Input()
  team!: TeamWithPlayers;

  @Input()
  allClubs!: Club[];

  @Input()
  license!: PlayerLicense;

  @Input()
  league?: League;

  // Darf der Betrachter kostenfrei ablehnen (`player_free_reject_license`)?
  @Input()
  canFreeReject = false;

  @Output() handledPlayer = new EventEmitter<number>();

  reasons: { [key: string]: string } = {};
  validUntilDates: { [key: string]: string } = {};
  // Dritte Ligalizenz (§ 6.3.c): Die API verlangt vom Admin eine Begründung
  // der Ausnahme. Das Feld erscheint, sobald sie danach fragt.
  gfExceptionReasons: { [key: string]: string } = {};
  gfExceptionNeeded: { [key: string]: boolean } = {};
  gfRoles: { [key: string]: GfRole } = {};

  hidePlayer: { [key: number]: boolean } = {};

  // Riegel gegen den zweiten Klick, solange die Genehmigung laeuft. Erst mit
  // zwei benachbarten Erteilen-Knoepfen ist der Fehlklick realistisch, und er
  // waere teuer: Der zweite Aufruf laeuft in das 422 "Diese Lizenz ist bereits
  // erteilt", dessen Meldung sich ohne Selbstschliessung ueber die
  // Erfolgsmeldung legt. Je Lizenz und nicht global, damit der Riegel nicht die
  // Entscheidung eines anderen Spielers in derselben Liste sperrt.
  approvingLicenseId: string | null = null;

  open = false;

  constructor(
    private _playerService: PlayerService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _settingsService: SettingsService
  ) {}

  // Ende der Gültigkeit als "MM-DD", aus den Fristen (api#1062). Bis die Werte
  // da sind, gilt die Vorgabe.
  private _validUntilMonthDay = '07-31';

  ngOnInit(): void {
    this.open = this.initiallyOpen;
    const licenseId = this.player?.team_license?.license?.id;
    if (licenseId) {
      this.validUntilDates[licenseId] = this.defaultValidUntil();
      if (this.gfRoleSelectable()) {
        this.gfRoles[licenseId] = this.defaultGfRole();
      }
      this._settingsService.getDeadlines().subscribe({
        next: ({ deadlines }) => {
          const value = deadlines.find(
            (d) => d.key === 'license_valid_until'
          )?.value;
          if (typeof value !== 'string' || value === this._validUntilMonthDay)
            return;
          const before = this.defaultValidUntil();
          this._validUntilMonthDay = value;
          // Nur ersetzen, solange niemand das Feld geändert hat.
          if (this.validUntilDates[licenseId] === before) {
            this.validUntilDates[licenseId] = this.defaultValidUntil();
          }
        },
        error: () => undefined,
      });
    }
  }

  // Ist die zu genehmigende Lizenz eine GF-Erwachsenen-Lizenz und hat der
  // Spieler bereits eine weitere aktive GF-Lizenz im selben Wettbewerb
  // (männlich/weiblich)? Nur dann gibt es eine Erst-/Zweitlizenz-Wahl.
  public gfRoleSelectable(): boolean {
    // Entscheidet die API (api#891), gilt allein ihre Antwort: Rolle nur bei der
    // zweiten Ligalizenz ohne Kombination oder in einer bestehenden Kombination.
    const gf = this.player?.team_license?.gf;
    if (gf) return gf.gf_role_allowed;
    if (!this.league || this.league.field_size !== 'GF') return false;
    if (/^U\d/.test(this.league.age_group ?? '')) return false;
    return this.gfPartnerLicenses().length > 0;
  }

  // Alle weiteren aktiven GF-Lizenzen des Wettbewerbs. Entscheidungen müssen
  // über alle laufen: apply_gf_role auf der API-Seite bucht bei 'erstlizenz'
  // jede Partner-Lizenz gegen, nicht nur eine.
  public gfPartnerLicenses(): PlayerOtherLicense[] {
    return (this.player?.other_licenses ?? []).filter(
      (o) => o.gf_adult && o.female === this.league?.female
    );
  }

  // Erste Partner-Lizenz, allein für die Anzeige im Hinweistext.
  public otherGfLicense(): PlayerOtherLicense | undefined {
    return this.gfPartnerLicenses()[0];
  }

  // Vorbelegung der Auswahl. Eine Regel schreibt sie nicht vor – die Zuordnung
  // ist die Wahl des Spielers, die SBK/Admin nur dokumentieren – gesucht ist
  // also der plausibelste Vorschlag:
  //
  // 1. Trägt eine Partner-Lizenz schon 'erstlizenz', bleibt für diese hier nur
  //    die Zweitlizenz.
  // 2. Ist eine Partner-Lizenz ausdrücklich 'zweitlizenz', wird diese hier die
  //    Erstlizenz.
  // 3. Ist eine Partner-Lizenz bereits erteilt und noch ohne Zuordnung, ist sie
  //    die naheliegende Erstlizenz – die hier zu genehmigende wird Zweitlizenz.
  // 4. Sind alle Partner-Lizenzen selbst nur beantragt, ist diese hier die
  //    erste, die erteilt wird: Erstlizenz.
  //
  // Fall 4 war der gemeldete Fehler. Die alte Fassung prüfte nur auf
  // 'zweitlizenz' und schlug dort 'zweitlizenz' vor; die Genehmigung hob dann
  // per Gegenbuchung die noch nicht erteilte Partner-Lizenz zur Erstlizenz.
  private defaultGfRole(): GfRole {
    // In einer Kombination die Rolle der Kombination: Wiederherstellen ist kein
    // Tausch, eine andere Wahl schon.
    const pairRole = this.player?.team_license?.gf?.gf_pair_role;
    if (pairRole) return pairRole;
    const partners = this.gfPartnerLicenses();
    if (partners.some((p) => p.gf_role === 'erstlizenz')) return 'zweitlizenz';
    if (partners.some((p) => p.gf_role === 'zweitlizenz')) return 'erstlizenz';
    if (partners.some((p) => !p.gf_role && p.last_status_id === 1)) {
      return 'zweitlizenz';
    }
    return 'erstlizenz';
  }

  // Bucht die Genehmigung als Erstlizenz Partner-Lizenzen zur Zweitlizenz um?
  // Maßgeblich sind alle Partner, nicht nur der angezeigte.
  public gfRoleDemotesPartners(licenseId: string): boolean {
    if (this.player?.team_license?.gf?.gf_pair_role) return false;
    return (
      this.gfRoles[licenseId] === 'erstlizenz' &&
      this.gfPartnerLicenses().some((p) => p.gf_role !== 'zweitlizenz')
    );
  }

  // Eingangsdatum des Tauschformulars je Lizenz (api#1062 Teil B).
  // Vorbelegt mit heute (deutsche Zeit); nur ändern, wenn das Formular früher
  // eingegangen ist.
  public gfSwapFormDates: Record<string, string> = {};

  public gfSwapFormDate(licenseId: string): string {
    return this.gfSwapFormDates[licenseId] ?? todayInBerlin();
  }

  // Andere Rolle als in der Kombination: Das zählt als Tausch (api#891).
  public gfRoleIsSwap(licenseId: string): boolean {
    const pairRole = this.player?.team_license?.gf?.gf_pair_role;
    return !!pairRole && this.gfRoles[licenseId] !== pairRole;
  }

  // Übersetzungsschlüssel für den Status der anderen GF-Lizenz. Ohne diesen
  // Hinweis las sich eine bloß beantragte Lizenz wie eine bereits erteilte
  // ("Bestehende GF-Lizenz …") und die Zuordnung wirkte unbegründet.
  public otherGfLicenseStatusKey(): string {
    const statusId = this.otherGfLicense()?.last_status_id;
    if (statusId === 1) return 'licenseAdmin.detail.gfRoleOtherApproved';
    if (statusId === 2) return 'licenseAdmin.detail.gfRoleOtherRequested';
    return 'licenseAdmin.detail.gfRoleOtherUnknown';
  }

  // Nur die Lizenzen der Saison anzeigen, in der diese Liga läuft. Ältere
  // Saisons – u. a. Legacy-Importe, deren Teams eine hohe ID haben und daher
  // die team_id-Heuristik der API passieren – blenden wir hier aus. Fehlt die
  // season_id der Liga, zeigen wir sicherheitshalber alles.
  public currentSeasonLicenses(): PlayerLicense[] {
    const licenses = this.player?.licenses ?? [];
    const seasonId = this.league?.season_id;
    if (seasonId == null) return licenses;
    return licenses.filter(
      (l) => l.season_id != null && String(l.season_id) === String(seasonId)
    );
  }

  /**
   * Die Statuskennung, die die Lizenzzeile zeigt.
   *
   * Bevorzugt `effective_status_id` aus der Liga-Antwort (api#723): Darin sind
   * die Sperren eingerechnet, die in der History gar nicht stehen -- eine
   * Wettbewerbs- und eine Ligasperre schreibt die API bewusst nicht hinein,
   * weil dieselbe Lizenz zugleich in einem Wettbewerb gilt, in dem der Spieler
   * spielen darf. Ohne das Feld sähe die Karte eine so gesperrte Lizenz als
   * erteilt.
   *
   * Fehlt es, entscheidet wie zuvor der jüngste History-Eintrag. Das ist kein
   * theoretischer Zweig: Die API lässt das Feld weg, wenn die Mannschaft der
   * Lizenz nicht auflösbar ist oder ihre History keinen Basis-Status hergibt.
   *
   * `??` und nicht `||`: Die API setzt das Feld nur mit einem echten Status
   * (`if status_id.to_i.positive?`), eine 0 wäre also ein Vertragsbruch und
   * keine Einladung, ersatzweise die History zu lesen. Sie landet beim
   * Fragezeichen der Zeile, was eine kaputte Angabe sichtbar lässt, statt sie
   * durch eine zweite Quelle zu überdecken.
   */
  public licenseStatusId(license: PlayerLicense): number | undefined {
    return (
      license?.effective_status_id ??
      this.latestHistory(license)?.license_status_id
    );
  }

  /**
   * Der jüngste History-Eintrag einer Lizenz -- die Rückfallquelle von
   * `licenseStatusId`, wenn die API kein `effective_status_id` liefert.
   * Auswahlregel und ihre Grenzen: `latestLicenseHistory`.
   *
   * Eine Grenze greift nur hier, weil nur hier die Lizenzlisten der API
   * danebenstehen: Die nehmen nicht diesen Eintrag, sondern den jüngsten OHNE
   * Sperre und legen die aktiven Sperren getrennt darüber. Eine abgelaufene
   * Sperre, deren `gesperrt`-Eintrag in der History stehen bleibt, zählt dort
   * nicht mehr -- hier schon. Mit `effective_status_id` beantwortet die API das.
   */
  public latestHistory(
    license: PlayerLicense
  ): PlayerLicenseHistory | undefined {
    return latestLicenseHistory(license?.history);
  }

  public toggleDetails(): void {
    this.open = !this.open;
  }

  public getClubNameById(id: number): string {
    return (
      this.allClubs.find((club) => club.id === id)?.name ||
      this._transloco.translate('licenseAdmin.detail.unknown')
    );
  }

  public calculateAge(dateString: string): number {
    const today = new Date();
    const [y, m, d] = dateString.split('-').map(Number);
    const birthDate = new Date(y, m - 1, d);
    let age = today.getFullYear() - birthDate.getFullYear();
    const monthDiff = today.getMonth() - birthDate.getMonth();
    if (
      monthDiff < 0 ||
      (monthDiff === 0 && today.getDate() < birthDate.getDate())
    ) {
      age--;
    }
    return age;
  }

  public defaultValidUntil(): string {
    const now = new Date();
    const year =
      now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
    return `${year}-${this._validUntilMonthDay}`;
  }

  // Ein Expressantrag traegt den Zuschlag aus dem Antrag, nicht aus der
  // Bearbeitung: Wird er wegen fehlender Unterlagen abgelehnt und erst Wochen
  // spaeter erteilt, hat die Eilbearbeitung nie stattgefunden. Deshalb zwei
  // Knoepfe, und der zweite streicht den Zuschlag (express: false). Fuer einen
  // gewoehnlichen Antrag gibt es nichts zu entscheiden, dort bleibt der eine
  // Knopf und schickt das Feld gar nicht erst mit.
  //
  // Gelesen wird `team_license.license.express` und nicht `team_license.express`:
  // In dieser Ansicht ist `team_license` ein Umschlag um den rohen Lizenz-Eintrag
  // (League#build_license_items), das Merkmal steht also eine Ebene tiefer. Im
  // Lizenzwesen des Vereins ist `team_license` der rohe Eintrag selbst, dort
  // stimmt der kurze Pfad -- deshalb stand er faelschlich auch hier.
  public isExpressRequest(player: PlayerWithLicense): boolean {
    if (this.isReactivationRequest(player)) return false;
    return player.team_license.license?.express === true;
  }

  // Reaktivierung nach Transfer (api#760): derselbe Eintrag wie vor dem
  // Transfer, kostenfrei und nie express. Stammt die alte Lizenz aus einem
  // Expressantrag, trägt sie das Flag noch; die zwei Express-Knöpfe hier
  // böten dann eine Erteilung als Express an, und „ohne Zuschlag" wiese die
  // API ab (bereits einmal erteilt). Also ein gewöhnlicher Knopf.
  public isReactivationRequest(player: PlayerWithLicense): boolean {
    return (player.team_license.license?.history ?? []).some(
      (h) => h.reactivation === true
    );
  }

  public approveLicense(player: PlayerWithLicense, express?: boolean) {
    const licenseId = player.team_license.license.id;
    if (this.approvingLicenseId === licenseId) return;
    this.approvingLicenseId = licenseId;
    // Nur ein geändertes Datum mitschicken (Review 23.12.2026): Die Vorgabe
    // rechnet die API nach der Saison der Lizenz, das Formular nur nach dem
    // Kalender.
    const chosen = this.validUntilDates[licenseId];
    const validUntil =
      chosen && chosen !== this.defaultValidUntil() ? chosen : undefined;
    const gfRole = this.gfRoleSelectable()
      ? this.gfRoles[licenseId]
      : undefined;

    this._playerService
      .updateLicenseStatus(
        player.id,
        licenseId,
        1,
        this.reasons[licenseId],
        validUntil,
        gfRole,
        express,
        undefined,
        this.gfRoleIsSwap(licenseId)
          ? this.gfSwapFormDate(licenseId) || null
          : null,
        this.gfExceptionNeeded[licenseId]
          ? this.gfExceptionReasons[licenseId]
          : undefined
      )
      // Der Riegel gehoert in finalize und nicht in die Rueckrufaktionen: Sonst
      // bliebe er nach einem Fehlschlag gesetzt, und der zweite Versuch waere
      // bis zum Neuladen ein stiller Fehlschlag.
      .pipe(finalize(() => (this.approvingLicenseId = null)))
      .subscribe({
        next: (res) => {
          this.handledPlayer.emit(player.id);
          this.hidePlayer[player.id] = true;
          // Kontingent § 6.6 als Warnung (api#891): Die Erteilung ist erfolgt.
          this._notificationService.saveWarnings(
            (res as { warnings?: string[] } | null)?.warnings
          );
          this._notificationService.success(
            this._transloco.translate(
              // Die Streichung des Zuschlags ist eine Geldentscheidung und
              // gehoert in die Bestaetigung: Die Zeile verschwindet danach aus
              // der Liste, eine Nachkontrolle am Bildschirm gibt es nicht.
              express === false
                ? 'licenseAdmin.notifications.licenseGrantedWithoutExpress'
                : 'licenseAdmin.notifications.licenseGranted',
              {
                firstName: player.first_name,
                lastName: player.last_name,
                id: player.id,
              }
            ),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: (err) => {
          const message = String(err?.error?.message ?? '');
          if (message.includes('Begründung der Ausnahme')) {
            this.gfExceptionNeeded[licenseId] = true;
          }
          this.showActionError(err);
        },
      });
  }

  // Einen Zweitlizenz-Antrag lehnt niemand ohne Grund ab: Er steht später am
  // Antrag und in der Mail an den Verein (Staging-Fund 10, API antwortet 422).
  public rejectNeedsReason(player: PlayerWithLicense): boolean {
    return !!player.team_license.gf?.gf_request && !this.hasReason(player);
  }

  // Nach einem abgelehnten Zweitlizenz-Antrag erteilt nur der Admin direkt;
  // der SBK sagt die API ab (api#1063).
  public grantBlockedByRefusal(player: PlayerWithLicense): boolean {
    return (
      !!player.team_license.gf?.gf_request?.awaiting_correction &&
      !this.canFreeReject
    );
  }

  public cancelLicense(player: PlayerWithLicense) {
    const licenseId = player.team_license.license.id;
    if (this.rejectNeedsReason(player)) {
      this._notificationService.error(
        this._transloco.translate('licenseAdmin.detail.rejectReasonRequired'),
        { autoClose: true }
      );
      return;
    }

    this._playerService
      .updateLicenseStatus(player.id, licenseId, 3, this.reasons[licenseId])
      .subscribe({
        next: () => {
          this.handledPlayer.emit(player.id);
          this.hidePlayer[player.id] = true;
          this._notificationService.success(
            this._transloco.translate(
              'licenseAdmin.notifications.requestRejected',
              {
                firstName: player.first_name,
                lastName: player.last_name,
                id: player.id,
              }
            ),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: (err) => this.showActionError(err),
      });
  }

  // Kostenfrei ablehnen (api: License.free_rejectable?) gibt es nur für einen
  // offenen Antrag, der nie erteilt war: Eine einmal erteilte Lizenz ist
  // abgerechnet. Ein gesperrter Antrag zählt nicht als offen. Number(), weil
  // die Status-IDs aus JSONB nicht typgarantiert sind. Die Saisongrenze prüft
  // allein die API, die Liga dieser Ansicht kann eine frühere Saison sein.
  //
  // Beim Zweitlizenz-Antrag (api#1063) darf auch die SBK, aber nur bei vollem
  // Kontingent; das entscheidet die API (`gf_free_rejection_allowed`).
  public freeRejectable(player: PlayerWithLicense): boolean {
    if (
      !this.canFreeReject &&
      !player.team_license.gf?.gf_free_rejection_allowed
    ) {
      return false;
    }
    if (Number(player.team_license.last_status?.license_status_id) !== 2) {
      return false;
    }
    return !(player.team_license.license?.history ?? []).some(
      (h) => Number(h.license_status_id) === 1
    );
  }

  // Die Begründung ist Pflicht: Sie ist später der einzige Beleg in der
  // History, denn die Gebührenrechnung führt die Lizenz nicht mehr.
  public hasReason(player: PlayerWithLicense): boolean {
    return !!this.reasons[player.team_license.license.id]?.trim();
  }

  public rejectFreeOfCharge(player: PlayerWithLicense) {
    const licenseId = player.team_license.license.id;
    if (!this.hasReason(player)) return;

    this._playerService
      .updateLicenseStatus(
        player.id,
        licenseId,
        3,
        this.reasons[licenseId],
        undefined,
        undefined,
        undefined,
        true
      )
      .subscribe({
        next: () => {
          this.handledPlayer.emit(player.id);
          this.hidePlayer[player.id] = true;
          this._notificationService.success(
            this._transloco.translate(
              'licenseAdmin.notifications.requestRejectedFreeOfCharge',
              {
                firstName: player.first_name,
                lastName: player.last_name,
                id: player.id,
              }
            ),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: (err) => this.showActionError(err),
      });
  }

  // Der globale ErrorInterceptor zeigt 422 nicht an (z. B. aktive Sperre oder
  // ungültige Erst-/Zweitlizenz-Zuordnung) – Meldung hier explizit ausgeben.
  private showActionError(err: {
    error?: { message?: string | object };
  }): void {
    const message =
      typeof err?.error?.message === 'string' ? err.error.message : undefined;
    this._notificationService.error(
      message ??
        this._transloco.translate('licenseAdmin.notifications.actionFailed'),
      { autoClose: false, keepAfterRouteChange: false }
    );
  }

  public docTypeLabel(docType: string): string {
    const labels: Record<string, string> = {
      id_copy: this._transloco.translate(
        'licenseAdmin.leagueDetail.docLabelIdCopy'
      ),
    };
    return labels[docType] ?? docType;
  }

  // Uploadzeitpunkt einer Dokumentart, damit vor der Genehmigung erkennbar ist,
  // wie frisch das vorliegende Dokument ist. Die API setzt das Feld nur
  // zusammen mit einer abrufbaren Datei; fehlt es, bleibt es beim reinen Label.
  public docUploadedAt(docType: string): string | null {
    return readUploadedAt(this.player?.team_license?.documents, docType);
  }

  // Für diesen Spieler tatsächlich erforderliche Dokumentarten-Keys
  // (serverseitig aufgelöst); Fallback: Liga-Konfiguration.
  public requiredDocs(): string[] {
    return (
      this.player?.team_license?.required_documents ??
      this.requiredDocsFromLeague(this.player)
    );
  }

  // Elternzustimmung verlangt die Liga, nicht das Geburtsdatum allein: Vorher
  // meldete die Ansicht sie bundesweit bei jeder minderjährigen Person als
  // fehlend, auch in Ligen ohne diese Pflicht.
  public needsParentalConsent(): boolean {
    return this.requiredDocs().includes('parental_consent');
  }

  public isDocumentsComplete(player: PlayerWithLicense): boolean {
    const docs = player.team_license?.documents;
    // Serverseitig aufgelöste Liste (Alter am Tag der Beantragung). Der
    // Fallback greift nur, wenn sie ausnahmsweise fehlt; er darf die
    // Elternzustimmung nicht verlieren, sonst genehmigt die SBK eine Lizenz
    // als „vollständig", der die Zustimmung fehlt.
    const requiredDocs: string[] =
      player.team_license?.required_documents ??
      this.requiredDocsFromLeague(player);
    // Alle geforderten Dokumente außer der Einverständniserklärung müssen als
    // Datei vorliegen; für die gibt es unten den eigenen Nachweis.
    const filesMissing = requiredDocs
      .filter((docType) => docType !== 'parental_consent')
      .some((docType) => !docs?.[docType + '_url']);
    if (filesMissing) return false;
    if (docs?.['id_copy'] === false) return false;
    if (!requiredDocs.includes('parental_consent')) return true;
    return !!docs?.parental_consent;
  }

  // Elternzustimmung kommt aus dem Liga-Flag oder aus den Pflichtdokumenten der
  // Liga; ohne serverseitige Auflösung bleibt nur das Alter von heute.
  private requiredDocsFromLeague(player?: PlayerWithLicense): string[] {
    const keys = [...(this.league?.required_documents ?? [])];
    const isMinor = player?.birthdate
      ? this.calculateAge(player.birthdate) < 18
      : false;
    if (
      this.league?.parental_consent_required &&
      isMinor &&
      !keys.includes('parental_consent')
    ) {
      keys.push('parental_consent');
    }
    return keys;
  }

  public resetLicenseToPending(player: PlayerWithLicense) {
    const licenseId = player.team_license.license.id;

    this._playerService
      .updateLicenseStatus(player.id, licenseId, 2, this.reasons[licenseId])
      .subscribe({
        next: () => {
          this.handledPlayer.emit(player.id);
          this.hidePlayer[player.id] = true;
          this._notificationService.success(
            this._transloco.translate(
              'licenseAdmin.notifications.licenseReset',
              {
                firstName: player.first_name,
                lastName: player.last_name,
                id: player.id,
              }
            ),
            {
              autoClose: true,
              keepAfterRouteChange: false,
            }
          );
        },
        error: (err) => this.showActionError(err),
      });
  }
}
