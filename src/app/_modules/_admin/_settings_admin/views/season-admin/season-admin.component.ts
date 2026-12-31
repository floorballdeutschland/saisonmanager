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
import {
  NotificationService,
  SettingsService,
  SeasonInfo,
  SeasonSwitchPreview,
  SeasonSwitchResponse,
} from '@floorball/core';

@Component({
  templateUrl: './season-admin.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class SeasonAdminComponent implements OnInit, OnDestroy {
  loading = true;
  saving = false;
  currentSeasonId: number | null = null;
  seasons: SeasonInfo[] = [];
  selectedSeasonId: number | null = null;
  confirmed = false;
  success = false;
  /** Vorschau für den gewählten Wechsel, null solange sie lädt (api#1062). */
  preview: SeasonSwitchPreview | null = null;
  previewFailed = false;
  closedReleases: number | null = null;
  /** Was der letzte Wechsel sonst beendet hat (Anträge, Lizenzen). */
  switchResult: SeasonSwitchResponse | null = null;

  newSeasonName = '';
  creatingSeason = false;

  private _destroy$ = new Subject<void>();

  constructor(
    private _settingsService: SettingsService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._settingsService
      .getSeasons()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (data) => {
          this.currentSeasonId = data.current_season_id;
          this.seasons = data.seasons;
          this.selectedSeasonId = data.current_season_id;
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this._cdr.markForCheck();
        },
      });
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  get currentSeasonName(): string {
    return this.seasons.find((s) => s.id === this.currentSeasonId)?.name ?? '–';
  }

  get selectedSeasonName(): string {
    return (
      this.seasons.find((s) => s.id === this.selectedSeasonId)?.name ?? '–'
    );
  }

  // Wechseln erst mit geladener Vorschau: Sie nennt, was der Wechsel beendet
  // (Freigaben, GF-Anträge). Ohne sie bestätigte man blind (Review 30.12.2026).
  get canSwitch(): boolean {
    return this.isChanging && this.confirmed && !this.saving && !!this.preview;
  }

  get isChanging(): boolean {
    return (
      this.selectedSeasonId !== null &&
      this.selectedSeasonId !== this.currentSeasonId
    );
  }

  onSeasonChange(): void {
    this.confirmed = false;
    this.success = false;
    this.preview = null;
    this.previewFailed = false;
    this._cdr.markForCheck();
    if (!this.isChanging || this.selectedSeasonId === null) return;

    const seasonId = this.selectedSeasonId;
    this._settingsService
      .getSeasonSwitchPreview(seasonId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (preview) => {
          // Inzwischen eine andere Saison gewählt: Antwort verwerfen.
          if (this.selectedSeasonId !== seasonId) return;
          this.preview = preview;
          this._cdr.markForCheck();
        },
        error: () => {
          if (this.selectedSeasonId !== seasonId) return;
          this.previewFailed = true;
          this._cdr.markForCheck();
        },
      });
  }

  createSeason(): void {
    const name = this.newSeasonName.trim();
    if (!name || this.creatingSeason) return;

    this.creatingSeason = true;
    this._settingsService
      .createSeason(name)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (season) => {
          this.seasons = [season, ...this.seasons];
          this.newSeasonName = '';
          this.creatingSeason = false;
          this._notificationService.success(
            this._transloco.translate('settings.notifications.seasonCreated', {
              name: season.name,
            }),
            { autoClose: true }
          );
          this._cdr.markForCheck();
        },
        error: (err) => {
          this.creatingSeason = false;
          const msg =
            err?.error?.error ??
            this._transloco.translate('settings.notifications.createError');
          this._notificationService.error(msg, { autoClose: false });
          this._cdr.markForCheck();
        },
      });
  }

  submit(): void {
    if (!this.canSwitch || this.selectedSeasonId === null) return;

    this.saving = true;
    this._settingsService
      .updateCurrentSeason(this.selectedSeasonId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.currentSeasonId = res.current_season_id;
          this.closedReleases = res.closed_releases ?? null;
          this.switchResult = res;
          this.preview = null;
          this.saving = false;
          this.confirmed = false;
          this.success = true;
          this._cdr.markForCheck();
        },
        error: (err) => {
          this.saving = false;
          const msg =
            err?.error?.error ??
            this._transloco.translate('settings.notifications.switchError');
          this._notificationService.error(msg, { autoClose: false });
          this._cdr.markForCheck();
        },
      });
  }
}
