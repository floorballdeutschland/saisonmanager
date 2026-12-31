import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { Observable, Subject, finalize, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import {
  GameOperationService,
  GameService,
  NotificationService,
} from '@floorball/core';
import {
  ChecklistNegativeItem,
  ChecklistObjection,
  GameDayReportOverview,
  GameDayReportRow,
  GameReportProtest,
  GameOperation,
  GameReportReview,
  GameReportStatus,
} from '@floorball/types';
import { downloadCsv } from 'src/app/_helpers/_utils/csv-export';

type ViewMode = 'gameDays' | 'games';

// Ein Spieltag mit seinen Spielen. Die Gruppierung passiert clientseitig über
// game_day_id, damit beide Sichten dieselbe einmal geladene Datenmenge nutzen.
interface GameDayGroup {
  gameDayId: number;
  gameDayNumber: number | null;
  date: string | null;
  leagueName: string | null;
  arenaName: string | null;
  hostingClubName: string | null;
  // `games` sind die zum Filter passenden Zeilen, die Zähler beziehen sich auf
  // den vollständigen Spieltag.
  games: GameDayReportRow[];
  totalCount: number;
  closedCount: number;
  scanRequired: boolean;
  scanCount: number;
  commentCount: number;
  flaggedCount: number;
  objectionCount: number;
}

const CLOSED_STATUSES: GameReportStatus[] = [
  'match_record_closed',
  'finalized',
];

// Der Server sortiert absteigend, und das bleibt auch so: Beim Deckeln auf
// MAX_ROWS sollen die ältesten Spieltage wegfallen, nicht die aktuellen.
// Gearbeitet wird die Liste aber von vorn ab, der älteste offene Bericht ist
// der dringendste – deshalb wird sie hier gedreht.
//
// Datum und Anwurfzeit sind Textspalten, die Spielnummer ebenfalls und in
// K.-o.-Runden auch mal „HF1" oder „FIN". Leere und nicht deutbare Werte hängen
// sich hinten an, statt die Liste anzuführen.
function byDateAscending(a: GameDayReportRow, b: GameDayReportRow): number {
  return (
    compareText(a.date, b.date) ||
    compareText(a.start_time, b.start_time) ||
    compareNumeric(a.game_number, b.game_number) ||
    a.id - b.id
  );
}

function compareText(a: string | null, b: string | null): number {
  const left = a || '';
  const right = b || '';
  if (!left || !right) return (left ? 0 : 1) - (right ? 0 : 1);
  return left < right ? -1 : left > right ? 1 : 0;
}

function compareNumeric(a: string | null, b: string | null): number {
  const left = /^\d+$/.test(a ?? '') ? Number(a) : null;
  const right = /^\d+$/.test(b ?? '') ? Number(b) : null;
  if (left === null || right === null) {
    return (left === null ? 1 : 0) - (right === null ? 1 : 0);
  }
  return left - right;
}

@Component({
  templateUrl: './match-report-index.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class MatchReportIndexComponent implements OnInit, OnDestroy {
  rows: GameDayReportRow[] = [];
  groups: GameDayGroup[] = [];
  gameOperations: GameOperation[] = [];

  viewMode: ViewMode = 'gameDays';
  loading = false;
  truncated = false;

  filterGameOperationId = '';
  filterLeagueId = '';
  filterDateFrom = '';
  filterDateTo = '';
  filterStatus = '';
  // Erledigt-Vermerk der SBK, neben dem Status ein eigener Filter. Vorgabe ist
  // „alle", damit die Ansicht nach dem Update nichts ausblendet.
  filterReview: '' | 'open' | 'done' = '';

  // Die Ligen der geladenen Antwort, für den Filter. Bewusst aus den Zeilen
  // statt aus einem eigenen Abruf: Die Übersicht hat die Liste ohnehin schon
  // vollständig da, und so kann der Filter gar keine Liga anbieten, zu der es
  // im aktuellen Zeitraum nichts zu sehen gibt.
  leagues: { id: number; name: string }[] = [];

  expandedGameIds = new Set<number>();
  expandedGameDayIds = new Set<number>();

  // Läuft gerade ein Abschluss bzw. ein Scan-Abruf für dieses Spiel?
  finalizingGameId: number | null = null;
  // Erledigt-Vermerk: Spiel mit geöffnetem Formular, laufende Anfrage.
  reviewFormGameId: number | null = null;
  reviewComment = '';
  reviewSavingGameId: number | null = null;
  readonly reviewCommentMaxLength = 2000;
  scanLoadingGameId: number | null = null;
  // Protest, dessen Formular gerade geholt wird (`gameId:party`).
  protestLoadingKey: string | null = null;

  readonly pageSize = 25;
  currentPage = 1;

  // Ungefilterte Serverantwort. Der Statusfilter wirkt clientseitig darauf,
  // damit die Spieltags-Kennzahlen den echten Spieltag abbilden.
  private _allRows: GameDayReportRow[] = [];
  // Serverseitige Filter der zuletzt geholten Antwort – nur wenn sich einer davon
  // ändert, muss neu geladen werden.
  private _loadedKey: string | null = null;
  // Enthält die Antwort nur Spieltage mit offenem Bericht?
  private _loadedOpenOnly = false;
  private _destroy$ = new Subject<void>();

  constructor(
    private _gameService: GameService,
    private _gameOperationService: GameOperationService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef,
    private _route: ActivatedRoute
  ) {}

  ngOnInit(): void {
    this._gameOperationService
      .getAdminGameOperations()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (operations) => {
          this.gameOperations = [...operations].sort((a, b) =>
            (a.name ?? '').localeCompare(b.name ?? '', 'de')
          );
          this._cdr.markForCheck();
        },
        error: () => {
          // Der Spielbetriebs-Filter ist optional; ohne ihn greift der
          // serverseitige Scope weiterhin.
        },
      });

    // Vorauswahl aus „Meine Aufgaben“ (`?status=open&bis=JJJJ-MM-TT`), damit die
    // Liste dieselben Spiele zeigt, die dort gezaehlt sind.
    const params = this._route.snapshot.queryParamMap;
    if (params.get('status') === 'open') {
      this.filterStatus = 'open';
      this.filterDateTo = params.get('bis') ?? '';
      if (params.get('vermerk') === 'offen') this.filterReview = 'open';
    }

    // Die Saison ist serverseitig fest auf die laufende gebunden, es gibt hier
    // also nichts vorzubelegen und nichts abzuwarten.
    this._load();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  applyFilter(): void {
    this.currentPage = 1;
    // Der Status wird clientseitig ausgewertet: Wenn sich nur er geändert hat,
    // genügt ein Neugruppieren der bereits geladenen Daten, solange sie die
    // gesuchten Spiele auch enthalten.
    if (
      this._loadedKey !== null &&
      this._loadedKey === this._serverFilterKey() &&
      this._loadedRowsCoverStatus()
    ) {
      this._applyFilterAndGroup();
      return;
    }
    this._load();
  }

  // Die Liga gehört dazu: Sie wird serverseitig gefiltert, ein Wechsel muss
  // also neu laden. Der Status bleibt draußen, den wertet die Ansicht selbst
  // aus.
  private _serverFilterKey(): string {
    return [
      this.filterGameOperationId,
      this.filterDateFrom,
      this.filterDateTo,
      this.filterLeagueId,
    ].join('|');
  }

  // Unter „Noch nicht abgeschlossen" liefert der Server nur Spieltage mit offenem
  // Bericht; für jeden anderen Status fehlen dann Spiele. Umgekehrt fehlen in
  // einer gekürzten Antwort die ältesten offenen Berichte.
  private _loadedRowsCoverStatus(): boolean {
    return this.filterStatus === 'open'
      ? this._loadedOpenOnly || !this.truncated
      : !this._loadedOpenOnly;
  }

  setViewMode(mode: ViewMode): void {
    this.viewMode = mode;
    this.currentPage = 1;
  }

  // --- Aufklappen -----------------------------------------------------------

  toggleGame(gameId: number): void {
    if (this.expandedGameIds.has(gameId)) {
      this.expandedGameIds.delete(gameId);
    } else {
      this.expandedGameIds.add(gameId);
    }
  }

  toggleGameDay(gameDayId: number): void {
    if (this.expandedGameDayIds.has(gameDayId)) {
      this.expandedGameDayIds.delete(gameDayId);
    } else {
      this.expandedGameDayIds.add(gameDayId);
    }
  }

  // --- Paginierung (nur Spielsicht) ----------------------------------------

  get numberOfPages(): number {
    return Math.max(1, Math.ceil(this.rows.length / this.pageSize));
  }

  get pagedRows(): GameDayReportRow[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.rows.slice(start, start + this.pageSize);
  }

  changePage(page: number): void {
    this.currentPage = page;
  }

  // --- Anzeige-Helfer -------------------------------------------------------

  statusLabel(status: GameReportStatus | null): string {
    return this._transloco.translate(
      `matchReportAdmin.status.${status ?? 'notStarted'}`
    );
  }

  statusClass(status: GameReportStatus | null): string {
    switch (status) {
      case 'finalized':
        return 'bg-green-100 text-green-800';
      case 'match_record_closed':
        return 'bg-yellow-100 text-yellow-800';
      case 'ingame':
      case 'aftergame':
        return 'bg-blue-100 text-blue-800';
      default:
        return 'bg-gray-100 text-gray-500';
    }
  }

  isClosed(row: GameDayReportRow): boolean {
    return (
      row.game_status !== null && CLOSED_STATUSES.includes(row.game_status)
    );
  }

  // Nur ein zur Kontrolle freigegebener Bericht lässt sich final schließen.
  canFinalize(row: GameDayReportRow): boolean {
    return row.game_status === 'match_record_closed';
  }

  hasFlags(row: GameDayReportRow): boolean {
    // Defensiv: Diese Methode läuft beim Gruppieren über jede Zeile. Wirft sie,
    // bricht der Ladevorgang stumm ab und die Seite bleibt auf „lädt" stehen –
    // dieselbe Falle wie beim Spielorte-Suchfeld. Zeilen, die der Server als
    // fehlerhaft markiert, tragen kein `flags`-Objekt.
    const f = row.flags;
    if (!f) return false;
    return (
      f.protest ||
      f.forfait ||
      this.hasSpecialEvent(row) ||
      f.severe_penalty_count > 0 ||
      f.missing_audience ||
      f.missing_signatures ||
      f.missing_referee2
    );
  }

  /**
   * Besonderes Ereignis: der Haken ODER ein Text. Der Haken allein kommt vor,
   * wenn die SBK trotz fehlender Beschreibung abgeschlossen hat; ein Text ohne
   * Haken bei Altbeständen, in denen der Haken später entfernt wurde.
   */
  hasSpecialEvent(row: GameDayReportRow): boolean {
    return !!row.flags?.special_event || !!row.flags?.special_event_string;
  }

  /** Für die CSV: der Text einzeilig, oder ein Vermerk, dass er fehlt. */
  private _specialEventCell(row: GameDayReportRow): string {
    if (!this.hasSpecialEvent(row)) return '';
    const text = row.flags?.special_event_string?.replace(/\s+/g, ' ').trim();
    return (
      text ||
      this._transloco.translate('matchReportAdmin.flags.specialEventNoText')
    );
  }

  /**
   * Ist der Bericht erledigt und seitdem nichts Neues dazugekommen? Nur dann
   * treten Auffälligkeiten und Einsprüche in den Hintergrund. Ein Vermerk mit
   * späterer Änderung zählt als offen, sonst ginge genau der neue Einspruch
   * unter, den die SBK sehen muss.
   */
  isReviewed(row: GameDayReportRow): boolean {
    return !!row.report_reviewed_at && !row.report_changed_since_review;
  }

  openReviewForm(row: GameDayReportRow): void {
    this.reviewFormGameId = row.id;
    this.reviewComment = '';
  }

  cancelReviewForm(): void {
    this.reviewFormGameId = null;
    this.reviewComment = '';
  }

  saveReview(row: GameDayReportRow): void {
    if (this.reviewSavingGameId !== null) return;
    this.reviewSavingGameId = row.id;
    this._gameService
      .setReportReview(
        row.id,
        this.reviewComment.trim() || null,
        row.last_change_at ?? null
      )
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (review) => {
          this._applyReview(row, review);
          this.reviewFormGameId = null;
          this.reviewComment = '';
          this._notificationService.success(
            this._transloco.translate('matchReportAdmin.notifications.reviewed')
          );
        },
        // Die Absage des Servers (Rechte, zu langer Kommentar, veraltete
        // Ansicht) zeigt der ErrorInterceptor, auch die 409. Das Formular
        // bleibt offen, der Text geht nicht verloren.
        //
        // Bei 409 ist seit dem Laden etwas Neues eingegangen. Die Übersicht
        // wird neu geholt, damit die SBK es sieht, bevor sie erneut abhakt;
        // das offene Formular und der Entwurf bleiben dabei stehen.
        error: (err) => {
          this.reviewSavingGameId = null;
          if (err?.status === 409) this._load();
          this._cdr.markForCheck();
        },
      });
  }

  clearReview(row: GameDayReportRow): void {
    if (this.reviewSavingGameId !== null) return;
    this.reviewSavingGameId = row.id;
    this._gameService
      .clearReportReview(row.id)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (review) => {
          this._applyReview(row, review);
          this._notificationService.success(
            this._transloco.translate(
              'matchReportAdmin.notifications.reviewCleared'
            )
          );
        },
        error: () => {
          this.reviewSavingGameId = null;
          this._cdr.markForCheck();
        },
      });
  }

  // Lokal übernehmen statt neu zu laden, wie beim Abschluss: Filter, Seite und
  // aufgeklappte Zeilen bleiben erhalten.
  private _applyReview(row: GameDayReportRow, review: GameReportReview): void {
    row.report_reviewed_at = review.report_reviewed_at;
    row.report_reviewed_by_name = review.report_reviewed_by_name;
    row.report_review_comment = review.report_review_comment;
    row.report_changed_since_review = review.report_changed_since_review;
    if (review.last_change_at !== undefined) {
      row.last_change_at = review.last_change_at;
    }
    this.reviewSavingGameId = null;
    this._applyFilterAndGroup();
    this._cdr.markForCheck();
  }

  hasLinkedRecords(row: GameDayReportRow): boolean {
    return (
      !!row.referee_report ||
      !!row.proceeding_proposal ||
      row.checklist_negative_count > 0 ||
      this.hasObjection(row)
    );
  }

  /**
   * Hat jemand dem Spieltagsbericht widersprochen? Der Ausrichter über den
   * Einspruchslink, eine Gastmannschaft oder ein Schiedsrichter über die
   * Bestätigung des Spieltags. Bisher kamen die beiden letzten nur als Mail bei
   * der SBK an und gingen dort zwischen gleich aussehenden Mails unter.
   */
  hasObjection(row: GameDayReportRow): boolean {
    return (
      !!row.checklist_veto_submitted_at ||
      (row.checklist_objection_count ?? 0) > 0
    );
  }

  objectionLabel(objection: ChecklistObjection): string {
    const name =
      objection.name?.trim() ||
      this._transloco.translate('matchReportAdmin.linked.objectionUnknown');
    return this._transloco.translate(
      objection.kind === 'referee'
        ? 'matchReportAdmin.linked.objectionReferee'
        : 'matchReportAdmin.linked.objectionTeam',
      { name }
    );
  }

  // Für die CSV eine Zelle je Spiel: wer widersprochen hat, ohne die Punkte.
  // Die stehen in der Ansicht, eine Zelle mit allen Fragetexten wäre in der
  // Tabellenkalkulation nicht mehr lesbar. Die Anmerkung kommt mit, weil sie
  // anders als die Punkte sagt, was eigentlich passiert ist; Zeilenumbrüche
  // darin werden zu Leerzeichen, damit die Zelle einzeilig bleibt.
  private _objectionSummary(row: GameDayReportRow): string {
    const parts = (row.checklist_objections ?? []).map((o) => {
      const label = this.objectionLabel(o);
      const comment = o.comment?.replace(/\s+/g, ' ').trim();
      return comment
        ? `${label} (${this._transloco.translate(
            'matchReportAdmin.linked.objectionComment',
            { comment }
          )})`
        : label;
    });
    if (row.checklist_veto_submitted_at) {
      parts.unshift(
        this._transloco.translate('matchReportAdmin.linked.objectionHost')
      );
    }
    return parts.join('; ');
  }

  /**
   * Der Fragetext eines verneinten Punktes. Leer ist er, wenn der
   * Landesverband den Punkt nachträglich gelöscht hat: Die Verneinung steht
   * weiter im Bericht, einen verlässlichen Text gibt es dafür aber nicht mehr.
   */
  checklistQuestion(item: ChecklistNegativeItem): string {
    return (
      item.question?.trim() ||
      this._transloco.translate('matchReportAdmin.linked.checklistItemRemoved')
    );
  }

  gameRouterLink(row: GameDayReportRow): (string | number)[] | null {
    if (!row.game_operation_slug || !row.league_id) return null;
    return ['/', row.game_operation_slug, row.league_id, 'spiel', row.id];
  }

  // --- Aktionen -------------------------------------------------------------

  // „Link erneut senden": offenes Eingabefeld (`gameId:party`), eingegebene
  // Adresse und laufender Versand.
  protestResendKey: string | null = null;
  protestResendEmail = '';
  protestResending = false;

  isReportClosed(row: GameDayReportRow): boolean {
    return (
      row.game_status === 'match_record_closed' ||
      row.game_status === 'finalized'
    );
  }

  // Neu senden geht für jede noch gewählte Partei mit Link, außer „Andere"
  // und nach dem Upload. Ohne Link nur bei abgeschlossenem Bericht: Dann ist
  // der Versand beim Abschluss gescheitert, und der Knopf legt ihn an.
  canResendProtest(row: GameDayReportRow, protest: GameReportProtest): boolean {
    if (protest.manual || protest.submitted_at || !protest.selected) {
      return false;
    }
    return !!protest.invited_at || this.isReportClosed(row);
  }

  openProtestResend(row: GameDayReportRow, protest: GameReportProtest): void {
    this.protestResendKey = `${row.id}:${protest.party}`;
    this.protestResendEmail = '';
    this._cdr.markForCheck();
  }

  cancelProtestResend(): void {
    this.protestResendKey = null;
    this._cdr.markForCheck();
  }

  // Ohne Adresse geht der Link an die hinterlegten Adressen der Partei. Eine
  // Absage (ungültige oder fehlende Adresse) zeigt der Interceptor an, das
  // Eingabefeld bleibt dann offen.
  resendProtestLink(row: GameDayReportRow, protest: GameReportProtest): void {
    if (this.protestResending) return;
    this.protestResending = true;
    this._gameService
      .resendProtestLink(
        row.id,
        protest.party,
        this.protestResendEmail.trim() || undefined
      )
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          row.protests = (row.protests ?? []).map((p) =>
            p.party === updated.party ? updated : p
          );
          this.protestResending = false;
          this.protestResendKey = null;
          this._notificationService.success(
            this._transloco.translate('matchReportAdmin.protests.resent')
          );
          this._cdr.markForCheck();
        },
        error: () => {
          this.protestResending = false;
          this._cdr.markForCheck();
        },
      });
  }

  // Protestformular einer Partei, wie der Papierbogen erst beim Klick geholt.
  openProtest(row: GameDayReportRow, protest: GameReportProtest): void {
    if (this.protestLoadingKey !== null) return;
    this.protestLoadingKey = `${row.id}:${protest.party}`;
    this._openInTab(
      this._gameService.getProtestFile(row.id, protest.party),
      () => (this.protestLoadingKey = null),
      'matchReportAdmin.notifications.protestError'
    );
  }

  // Der Papierbogen-Link wird erst beim Klick geholt: Die Übersicht liefert nur
  // die Metadaten, damit nicht für jede Zeile eine signierte Blob-URL entsteht.
  openScan(row: GameDayReportRow): void {
    if (this.scanLoadingGameId !== null) return;
    this.scanLoadingGameId = row.id;
    this._openInTab(
      this._gameService.getGameScan(row.id),
      () => (this.scanLoadingGameId = null),
      'matchReportAdmin.notifications.scanError',
      'matchReportAdmin.notifications.scanMissing'
    );
  }

  // Öffnet die signierte Adresse eines Dokuments in einer neuen Registerkarte.
  // `done` setzt den Ladezustand zurück, auf jedem Weg.
  private _openInTab(
    request$: Observable<{ url?: string | null } | null>,
    done: () => void,
    errorKey: string,
    missingKey: string = errorKey
  ): void {
    // Das Fenster muss synchron im Klick-Handler geöffnet werden. Erst im
    // HTTP-Callback zu öffnen, kostet die Nutzerinteraktion – der Popup-Blocker
    // schluckt den Aufruf dann kommentarlos, und der Knopf tut scheinbar nichts.
    //
    // Bewusst OHNE das Feature `noopener`: Damit gibt window.open laut
    // Spezifikation `null` zurück – die Registerkarte geht auf, aber es gibt
    // keinen Verweis darauf. Der Code lief deshalb in den Ersatzzweig für den
    // Popup-Blocker, navigierte die aktuelle Seite, und die leere Registerkarte
    // blieb stehen, weil weder die Zuweisung noch close() je einen Empfänger
    // hatten. Der Schutz, den noopener bringt, wird eine Zeile später von Hand
    // hergestellt.
    const tab = window.open('', '_blank');
    if (tab) {
      tab.opener = null;
    }
    // Wer das Fenster aufmacht, muss es auch wieder zumachen – auf JEDEM Weg
    // hier heraus. `takeUntil` beendet das Abo beim Verlassen der Seite ohne
    // `next` und ohne `error`: Ein Wechsel ins Menü, während der Abruf der
    // signierten Adresse noch läuft, ließe die leere Registerkarte sonst genau
    // so stehen, wie es dieser PR eigentlich abstellt. `finalize` deckt
    // zusätzlich den Fall ab, dass jemand später einen weiteren Ausstieg
    // einbaut und den Aufräumschritt vergisst.
    let tabHandedOver = false;
    request$
      .pipe(
        takeUntil(this._destroy$),
        finalize(() => {
          if (!tabHandedOver) tab?.close();
        })
      )
      .subscribe({
        next: (doc) => {
          done();
          if (doc?.url) {
            if (tab) {
              tabHandedOver = true;
              tab.location.href = doc.url;
            } else {
              // Popup-Blocker war schneller: im selben Tab öffnen.
              window.location.href = doc.url;
            }
          } else {
            // Schliessen uebernimmt finalize oben, auf allen Wegen gleich.
            this._notificationService.error(
              this._transloco.translate(missingKey)
            );
          }
          this._cdr.markForCheck();
        },
        error: () => {
          done();
          this._notificationService.error(this._transloco.translate(errorKey));
          this._cdr.markForCheck();
        },
      });
  }

  finalizeGame(row: GameDayReportRow): void {
    if (this.finalizingGameId !== null) return;
    this.finalizingGameId = row.id;
    this._gameService
      .setGameStatus(row.id, 'finalized')
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          this.finalizingGameId = null;
          // Lokal aktualisieren statt neu zu laden, damit Filter, Seite und
          // aufgeklappte Zeilen erhalten bleiben. Neu filtern und gruppieren,
          // damit die Zeile unter „Noch nicht abgeschlossen" verschwindet, statt
          // dem aktiven Filter zu widersprechen.
          row.game_status = 'finalized';
          this._applyFilterAndGroup();
          this._notificationService.success(
            this._transloco.translate(
              'matchReportAdmin.notifications.finalized'
            )
          );
          this._cdr.markForCheck();
        },
        error: () => {
          this.finalizingGameId = null;
          // Die Fehlermeldung des Servers (z. B. fehlender Schiedsrichter)
          // zeigt bereits der ErrorInterceptor.
          this._cdr.markForCheck();
        },
      });
  }

  exportCsv(): void {
    if (this.rows.length === 0) return;
    const t = (key: string) => this._transloco.translate(key);
    const headers = [
      t('matchReportAdmin.index.colDate'),
      t('matchReportAdmin.index.colTime'),
      t('matchReportAdmin.index.colLeague'),
      t('matchReportAdmin.index.colGameNumber'),
      t('matchReportAdmin.index.colTeams'),
      t('matchReportAdmin.index.colHost'),
      t('matchReportAdmin.index.colStatus'),
      t('matchReportAdmin.index.colClosedAt'),
      t('matchReportAdmin.index.colUpdatedAt'),
      t('matchReportAdmin.index.colUpdatedBy'),
      t('matchReportAdmin.index.colComment'),
      t('matchReportAdmin.index.colSpecialEvent'),
      t('matchReportAdmin.index.colScanUploadedAt'),
      t('matchReportAdmin.index.colObjections'),
      t('matchReportAdmin.index.colReviewedAt'),
      t('matchReportAdmin.index.colReviewedBy'),
      t('matchReportAdmin.index.colReviewComment'),
    ];
    const rows = this.rows.map((r) => [
      r.date ?? '',
      r.start_time ?? '',
      r.league_name ?? '',
      r.game_number ?? '',
      `${r.home_team ?? ''} : ${r.guest_team ?? ''}`,
      r.hosting_club_name ?? '',
      this.statusLabel(r.game_status),
      r.match_record_closed_at ?? '',
      r.record_updated_at ?? '',
      r.record_updated_by_name ?? '',
      r.record_comment ?? '',
      this._specialEventCell(r),
      r.scan?.uploaded_at ?? '',
      this._objectionSummary(r),
      r.report_reviewed_at ?? '',
      r.report_reviewed_by_name ?? '',
      r.report_review_comment ?? '',
    ]);
    downloadCsv('spieltage', headers, rows);
  }

  // --- Laden ----------------------------------------------------------------

  private _load(): void {
    this.loading = true;
    const key = this._serverFilterKey();
    const openOnly = this.filterStatus === 'open';
    this._gameService
      .getGameDayReportOverview({
        game_operation_id: this.filterGameOperationId || undefined,
        date_from: this.filterDateFrom || undefined,
        date_to: this.filterDateTo || undefined,
        league_id: this.filterLeagueId || undefined,
        open_reports: openOnly ? 'true' : undefined,
      })
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (result) => {
          this.truncated = result.truncated;
          this._allRows = [...(result.games ?? [])].sort(byDateAscending);
          this._loadedKey = key;
          this._loadedOpenOnly = openOnly;
          this._collectLeagues(result);
          this._applyFilterAndGroup();
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this._notificationService.error(
            this._transloco.translate(
              'matchReportAdmin.notifications.loadError'
            ),
            { autoClose: false }
          );
          this._cdr.markForCheck();
        },
      });
  }

  // Die Ligenliste kommt vom Server (`leagues`), nicht aus den ausgelieferten
  // Zeilen. Zwei Gründe, und beide zählen erst zusammen:
  //
  // Der Server deckelt bei 2000 Zeilen und lässt dabei die ÄLTESTEN Spieltage
  // weg. Aus den Zeilen gebaut fehlte im Auswahlfeld also genau die Liga, die
  // nur im abgeschnittenen Teil vorkommt — sie wäre nicht auszuwählen, und ihr
  // Fehlen nicht zu erklären. Und da die Liga jetzt serverseitig gefiltert
  // wird, enthielte die Antwort nach dem ersten Setzen ohnehin nur noch diese
  // eine Liga.
  //
  // Rückfall auf die Zeilen, solange die API `leagues` nicht liefert: Dann
  // verhält sich die Ansicht wie vorher, statt ein leeres Auswahlfeld zu
  // zeigen.
  private _collectLeagues(result: GameDayReportOverview): void {
    const vomServer = result.leagues;
    if (vomServer?.length) {
      this.leagues = vomServer.map((liga) => ({
        id: liga.id,
        name: liga.name ?? String(liga.id),
      }));

      // Verschwindet die gewählte Liga durch einen neuen Zeitraum, zurück auf
      // „Alle" — und dann neu laden, denn der Server hat die eben geholte
      // Antwort noch nach dieser Liga gefiltert. Ohne das Nachladen bliebe eine
      // leere Liste stehen, deren Grund im Auswahlfeld nicht mehr abzulesen
      // wäre. Eine Schleife entsteht nicht: Der zweite Lauf schickt keine
      // Ligaauswahl mehr.
      if (
        this.filterLeagueId &&
        !this.leagues.some((l) => String(l.id) === this.filterLeagueId)
      ) {
        this.filterLeagueId = '';
        this._load();
      }
      return;
    }

    const byId = new Map<number, string>();
    for (const row of this._allRows) {
      if (row.league_id != null) {
        byId.set(row.league_id, row.league_name ?? String(row.league_id));
      }
    }

    this.leagues = [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name, 'de'));

    // Verschwindet die gewählte Liga durch einen neuen Zeitraum, fällt der
    // Filter zurück auf „Alle". Kein Nachladen: Eine API ohne `leagues` kennt
    // auch den `league_id`-Parameter nicht, die vorliegende Antwort ist also
    // bereits die ungefilterte.
    if (this.filterLeagueId && !byId.has(Number(this.filterLeagueId))) {
      this.filterLeagueId = '';
    }
  }

  // Die Liga filtert der SERVER (`league_id`), nicht diese Methode. Sie bleibt
  // als zweite Schranke stehen, falls die Antwort noch einem älteren Filter
  // entstammt, und für den Fall, dass die API den Parameter nicht kennt.
  //
  // Clientseitig allein ginge es nicht: Der Server deckelt bei 2000 Zeilen und
  // lässt dabei den ältesten Bestand weg. Ein Filter danach zeigte deren Spiele
  // nur aus dem jüngsten Fenster, während gerade die liegen gebliebenen
  // Berichte vom Saisonstart fehlten — genau die, für die es diese Ansicht
  // gibt.
  //
  // Ein Spieltag gehört genau zu einer Liga, fällt also ganz heraus oder ganz
  // hinein; die Kennzahlen des Spieltags bleiben damit richtig.
  private _matchesLeague(row: GameDayReportRow): boolean {
    if (!this.filterLeagueId) return true;
    return String(row.league_id ?? '') === this.filterLeagueId;
  }

  // Der Status wird clientseitig gefiltert: Die Serverantwort ist ohnehin schon
  // auf Saison und Zeitraum eingegrenzt, und beide Sichten teilen sich die Daten.
  // Für „offen" grenzt zusätzlich der Server ein (`open_reports`), sonst fielen
  // die ältesten offenen Berichte der Deckelung zum Opfer.
  private _matchesStatus(row: GameDayReportRow): boolean {
    if (!this.filterStatus) return true;
    if (this.filterStatus === 'open') {
      return (
        row.game_status === null || !CLOSED_STATUSES.includes(row.game_status)
      );
    }
    if (this.filterStatus === 'withComment') return !!row.record_comment;
    if (this.filterStatus === 'withObjection') return this.hasObjection(row);
    if (this.filterStatus === 'withSpecialEvent') {
      return this.hasSpecialEvent(row);
    }
    return row.game_status === this.filterStatus;
  }

  private _matchesReview(row: GameDayReportRow): boolean {
    if (this.filterReview === 'done') return this.isReviewed(row);
    if (this.filterReview === 'open') return !this.isReviewed(row);
    return true;
  }

  private _matchesFilters(row: GameDayReportRow): boolean {
    return this._matchesStatus(row) && this._matchesReview(row);
  }

  // Der Statusfilter wirkt auf die angezeigten Zeilen, NICHT auf die Kennzahlen
  // des Spieltags: „3/4 Berichte abgeschlossen" muss den echten Spieltag zählen.
  // Würde über die gefilterte Menge gruppiert, meldete ein Spieltag unter dem
  // Filter „Noch nicht abgeschlossen" stets „0/n abgeschlossen".
  private _applyFilterAndGroup(): void {
    const inScope = this._allRows.filter((row) => this._matchesLeague(row));
    this.rows = inScope.filter((row) => this._matchesFilters(row));
    // Nach dem Abhaken unter „noch nicht erledigt" kann die letzte Seite leer
    // werden. Dann auf die neue letzte Seite statt auf eine leere Liste.
    this.currentPage = Math.min(this.currentPage, this.numberOfPages);

    const byGameDay = new Map<number, GameDayReportRow[]>();
    for (const row of inScope) {
      const bucket = byGameDay.get(row.game_day_id);
      if (bucket) {
        bucket.push(row);
      } else {
        byGameDay.set(row.game_day_id, [row]);
      }
    }

    this.groups = [...byGameDay.entries()]
      .map(([gameDayId, all]) => {
        const first = all[0];
        return {
          gameDayId,
          gameDayNumber: first.game_day_number,
          date: first.date,
          leagueName: first.league_name,
          arenaName: first.arena_name,
          hostingClubName: first.hosting_club_name,
          // Aufgelistet werden nur die zum Filter passenden Spiele …
          games: all.filter((row) => this._matchesFilters(row)),
          // … gezählt wird über den vollständigen Spieltag.
          totalCount: all.length,
          closedCount: all.filter((g) => this.isClosed(g)).length,
          scanRequired: all.some((g) => g.scan_required),
          scanCount: all.filter((g) => !!g.scan).length,
          commentCount: all.filter((g) => !!g.record_comment).length,
          flaggedCount: all.filter((g) => this.hasFlags(g)).length,
          // Erledigte Einsprüche zählen nicht mehr: Das rote Badge am Spieltag
          // soll nur stehen, solange noch etwas zu tun ist.
          objectionCount: all.filter(
            (g) => this.hasObjection(g) && !this.isReviewed(g)
          ).length,
        };
      })
      .filter((group) => group.games.length > 0);
  }
}
