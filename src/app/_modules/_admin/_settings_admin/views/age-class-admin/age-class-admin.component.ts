import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { Subject, finalize, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import {
  AgeClass,
  AgeClassDeviation,
  AgeClassesResponse,
  NotificationService,
  SettingsService,
} from '@floorball/core';

// Altersgrenzen je Altersklasse (api#1064). Die Ligen übernehmen die daraus
// berechneten Grenzen ab der Startsaison; vorher zeigt der Prüflauf, welche
// Ligen einer Saison abweichen. Ändern darf nur der Admin.
@Component({
  templateUrl: './age-class-admin.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class AgeClassAdminComponent implements OnInit, OnDestroy {
  loading = true;
  saving = false;
  checking = false;
  ageClasses: AgeClass[] = [];
  seasons: { id: string; name: string | null }[] = [];
  fromSeason: string | null = null;
  checkSeason = '';
  deviations: AgeClassDeviation[] | null = null;

  private _destroy$ = new Subject<void>();

  constructor(
    private _settingsService: SettingsService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._settingsService
      .getAgeClasses()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => this._apply(res),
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

  // "01-01" ↔ "01.01."
  displayDay(value: string): string {
    const [month, day] = (value ?? '').split('-');
    return day && month ? `${day}.${month}.` : value;
  }

  // Übernahme erst beim Verlassen des Felds (updateOn: 'blur' im Template):
  // Sonst formatierte displayDay schon beim Tippen um (Review 30.12.2026).
  setDay(ageClass: AgeClass, input: string): void {
    const match = (input ?? '').trim().match(/^(\d{1,2})\.(\d{1,2})\.?$/);
    ageClass.reference_day = match
      ? `${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`
      : (input ?? '').trim();
  }

  save(): void {
    if (this.saving) return;
    this.saving = true;
    this._settingsService
      .updateAgeClasses(this.ageClasses, this.fromSeason || null)
      .pipe(
        finalize(() => {
          this.saving = false;
          this._cdr.markForCheck();
        }),
        takeUntil(this._destroy$)
      )
      .subscribe({
        next: (res) => {
          this._apply(res);
          this._notificationService.success(
            this._transloco.translate('settings.ageClasses.saved', {
              count: res.updated_leagues ?? 0,
            }),
            { autoClose: true }
          );
        },
        error: (err) =>
          this._notificationService.error(
            err?.error?.error ??
              this._transloco.translate('settings.ageClasses.saveError'),
            { autoClose: false }
          ),
      });
  }

  check(): void {
    if (!this.checkSeason || this.checking) return;
    this.checking = true;
    this._settingsService
      .checkAgeClasses(this.checkSeason)
      .pipe(
        finalize(() => {
          this.checking = false;
          this._cdr.markForCheck();
        }),
        takeUntil(this._destroy$)
      )
      .subscribe({
        next: (res) => (this.deviations = res.leagues),
      });
  }

  private _apply(res: AgeClassesResponse): void {
    this.ageClasses = res.age_classes.map((a) => ({ ...a }));
    this.seasons = res.seasons;
    this.fromSeason = res.from_season;
    this.checkSeason ||= res.seasons[res.seasons.length - 1]?.id ?? '';
    this.loading = false;
    this._cdr.markForCheck();
  }
}
