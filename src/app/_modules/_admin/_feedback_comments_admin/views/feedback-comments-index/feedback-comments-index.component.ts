import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { Subject, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { FeedbackCommentsService, NotificationService } from '@floorball/core';
import {
  FeedbackComment,
  FeedbackCommentsFilter,
  FeedbackTheme,
  FeedbackThemeStatEntry,
  FeedbackThemeStats,
  RefereeTag,
} from '@floorball/types';

interface LeagueOption {
  id: number;
  label: string;
}

interface TimeSeriesBar {
  period: string;
  total: number;
}

@Component({
  templateUrl: './feedback-comments-index.component.html',
  styleUrls: ['./feedback-comments-index.component.scss'],
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class FeedbackCommentsIndexComponent implements OnInit, OnDestroy {
  loading = false;
  loadError = false;
  comments: FeedbackComment[] = [];
  themes: FeedbackTheme[] = [];
  tags: RefereeTag[] = [];
  /** Ligen mit mindestens einer Abgabe, für den Liga-Filter. */
  leagues: LeagueOption[] = [];
  /** Mannschaften mit mindestens einer Abgabe, für den Team-Filter. */
  teamNames: string[] = [];

  // Filter (an die Filterleiste via ngModel gebunden)
  filter: FeedbackCommentsFilter = {
    tag_id: null,
    theme_id: null,
    league_id: null,
    team_name: null,
    license_numbers: null,
    max_rating: null,
    from: null,
    to: null,
    with_comment: false,
  };

  // Pagination (clientseitig)
  currentPage = 1;
  readonly pageSize = 20;

  // Themen-Auswertung
  showStats = false;
  statsLoading = false;
  statsError = false;
  stats: FeedbackThemeStats | null = null;

  // Verschlagwortung: welche Karte hat den Themen-Editor offen
  editingCommentId: number | null = null;
  savingThemesId: number | null = null;

  // Laufende Nummern der Abrufe: Eine überholte Antwort darf die neuere nicht
  // überschreiben (z. B. der große Erstabruf eine schon gefilterte Liste).
  private _loadRun = 0;
  private _statsRun = 0;
  private _optionsFailed = false;

  private _destroy$ = new Subject<void>();

  constructor(
    private _service: FeedbackCommentsService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._service
      .getRefereeTags()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (tags) => {
          this.tags = tags;
          this._cdr.markForCheck();
        },
      });

    this._service
      .getThemes()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (themes) => {
          this.themes = themes;
          this._cdr.markForCheck();
        },
      });

    this.load();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  private _cleanFilter(): FeedbackCommentsFilter {
    // Leere Werte werden im Service ohnehin entfernt; max_rating als Zahl casten.
    //
    // `with_comment` nur im gesetzten Fall mitschicken: Der Service haengt jeden
    // Wert ausser null/undefined/'' an die Anfrage, ein abgewaehltes Kaestchen
    // wuerde also als `with_comment=false` in der URL stehen. Das liest der
    // Server zwar richtig, steht aber als Filter da, wo keiner gesetzt ist.
    return {
      ...this.filter,
      max_rating:
        this.filter.max_rating != null && `${this.filter.max_rating}` !== ''
          ? Number(this.filter.max_rating)
          : null,
      license_numbers: this.filter.license_numbers?.trim() || null,
      with_comment: this.filter.with_comment ? true : null,
    };
  }

  /**
   * Eine Rueckmeldung ohne jeden Freitext, also reine Notenvergabe.
   *
   * Getrimmt geprueft: Ein Kommentar aus reinem Leerraum kommt durch die
   * Serverbedingung (`<> ''`) und laesst das Template eine Ueberschrift ohne
   * Rumpf rendern. Dann gehoert der Hinweis dazu, nicht die leere Stelle.
   */
  public hasNoComment(comment: FeedbackComment): boolean {
    return !(
      comment.line_comment?.trim() ||
      comment.communication_comment?.trim() ||
      comment.general_comment?.trim()
    );
  }

  load(): void {
    this.loading = true;
    this.loadError = false;
    const filter = this._cleanFilter();
    const unfiltered = Object.values(filter).every(
      (value) => value === null || value === ''
    );
    const run = ++this._loadRun;
    this._refreshStats();
    this._service
      .getComments(filter)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (comments) => {
          // Nur aus dem ungefilterten Feed: Sonst schrumpfte die Auswahl auf
          // das gerade Gefilterte und ein Wechsel ginge nicht mehr.
          if (unfiltered) {
            this._setOptions(comments ?? []);
          } else if (this._optionsFailed) {
            this._loadOptions();
          }
          if (run !== this._loadRun) return;
          this.comments = comments ?? [];
          this.currentPage = 1;
          this.editingCommentId = null;
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          if (unfiltered) this._optionsFailed = true;
          if (run !== this._loadRun) return;
          this.loadError = true;
          this.loading = false;
          this._cdr.markForCheck();
        },
      });
  }

  private _setOptions(comments: FeedbackComment[]): void {
    this._optionsFailed = false;
    this.leagues = this._leaguesOf(comments);
    this.teamNames = this._teamNamesOf(comments);
    this._cdr.markForCheck();
  }

  /** Holt die Auswahllisten nach, wenn der ungefilterte Abruf scheiterte. */
  private _loadOptions(): void {
    this._optionsFailed = false;
    this._service
      .getComments()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (comments) => this._setOptions(comments ?? []),
        error: () => (this._optionsFailed = true),
      });
  }

  /** Eingaben im Nummernfeld, die der Server nicht als Nummer auswertet. */
  get invalidLicenseNumbers(): string {
    return (this.filter.license_numbers ?? '')
      .split(/[\s,;]+/)
      .filter((part) => part && !/^\d+$/.test(part))
      .join(', ');
  }

  /** Gleichnamige Ligen (etwa je Saison eine) bekommen die Saison dazu. */
  private _leaguesOf(comments: FeedbackComment[]): LeagueOption[] {
    const byId = new Map<number, FeedbackComment>();
    for (const comment of comments) {
      if (comment.league_id && comment.league) {
        byId.set(comment.league_id, comment);
      }
    }
    const entries = [...byId.entries()];
    return entries
      .map(([id, { league, season_name }]) => {
        const ambiguous = entries.some(
          ([otherId, other]) => otherId !== id && other.league === league
        );
        return {
          id,
          label:
            ambiguous && season_name ? `${league} (${season_name})` : league!,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label, 'de'));
  }

  private _teamNamesOf(comments: FeedbackComment[]): string[] {
    const names = comments
      .map((comment) => comment.team_name)
      .filter((name): name is string => !!name);
    return [...new Set(names)].sort((a, b) => a.localeCompare(b, 'de'));
  }

  apply(): void {
    this.load();
  }

  resetFilter(): void {
    this.filter = {
      tag_id: null,
      theme_id: null,
      league_id: null,
      team_name: null,
      license_numbers: null,
      max_rating: null,
      from: null,
      to: null,
      with_comment: false,
    };
    this.load();
  }

  // ---- Pagination ----------------------------------------------------------

  get numberOfPages(): number {
    return Math.max(1, Math.ceil(this.comments.length / this.pageSize));
  }

  get pagedComments(): FeedbackComment[] {
    const start = (this.currentPage - 1) * this.pageSize;
    return this.comments.slice(start, start + this.pageSize);
  }

  changePage(page: number): void {
    this.currentPage = page;
    this.editingCommentId = null;
    this._cdr.markForCheck();
  }

  // ---- Verschlagwortung ----------------------------------------------------

  toggleThemeEditor(comment: FeedbackComment): void {
    this.editingCommentId =
      this.editingCommentId === comment.id ? null : comment.id;
    this._cdr.markForCheck();
  }

  isThemeSelected(comment: FeedbackComment, themeId: number): boolean {
    return comment.themes.some((t) => t.id === themeId);
  }

  toggleTheme(comment: FeedbackComment, theme: FeedbackTheme): void {
    const current = comment.themes.map((t) => t.id);
    const next = current.includes(theme.id)
      ? current.filter((id) => id !== theme.id)
      : [...current, theme.id];
    this._saveThemes(comment, next);
  }

  private _saveThemes(comment: FeedbackComment, themeIds: number[]): void {
    this.savingThemesId = comment.id;
    this._cdr.markForCheck();
    this._service
      .setThemes(comment.id, themeIds)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (updated) => {
          this.comments = this.comments.map((c) =>
            c.id === updated.id ? updated : c
          );
          this.savingThemesId = null;
          this._cdr.markForCheck();
          this._refreshStats();
        },
        error: () => {
          this.savingThemesId = null;
          this._notificationService.error(
            this._transloco.translate(
              'feedbackComments.notifications.themeError'
            ),
            { autoClose: false }
          );
          this._cdr.markForCheck();
        },
      });
  }

  // ---- Themen-Auswertung ---------------------------------------------------

  toggleStats(): void {
    this.showStats = !this.showStats;
    if (this.showStats && !this.stats) this.loadStats();
    this._cdr.markForCheck();
  }

  /** Verwirft die Auswertung, damit nie Zahlen zum alten Stand stehen bleiben. */
  private _refreshStats(): void {
    this._statsRun++;
    this.stats = null;
    this.statsLoading = false;
    if (this.showStats) this.loadStats();
  }

  loadStats(): void {
    const run = ++this._statsRun;
    this.statsLoading = true;
    this.statsError = false;
    this._service
      .getStats(this._cleanFilter())
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (stats) => {
          if (run !== this._statsRun) return;
          this.stats = stats;
          this.statsLoading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          if (run !== this._statsRun) return;
          this.stats = null;
          this.statsError = true;
          this.statsLoading = false;
          this._cdr.markForCheck();
        },
      });
  }

  get hasGroupFilter(): boolean {
    return this.filter.tag_id != null;
  }

  get statThemes(): FeedbackThemeStatEntry[] {
    return this.stats?.themes ?? [];
  }

  get maxThemeCount(): number {
    return Math.max(1, ...this.statThemes.map((t) => t.count));
  }

  themeBarWidth(count: number): number {
    return (count / this.maxThemeCount) * 100;
  }

  get timeSeriesBars(): TimeSeriesBar[] {
    return (this.stats?.time_series ?? []).map((entry) => ({
      period: entry.period,
      total: Object.values(entry.counts ?? {}).reduce(
        (sum, n) => sum + (n ?? 0),
        0
      ),
    }));
  }

  get maxTimeSeries(): number {
    return Math.max(1, ...this.timeSeriesBars.map((b) => b.total));
  }

  timeSeriesHeight(total: number): number {
    return (total / this.maxTimeSeries) * 100;
  }

  formatPeriod(period: string): string {
    const [year, month] = (period ?? '').split('-');
    if (!year || !month) return period;
    const name = this._transloco.translate(
      `feedbackComments.months.${parseInt(month, 10)}`
    );
    return `${name} ${year.slice(2)}`;
  }
}
