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
  GfLicenseRequestService,
  GfRequestSettings,
  NotificationService,
} from '@floorball/core';

// Erst-/Zweitlizenz (api#1063): Schalter für Zweitlizenz- und Tauschantrag im
// SM und das Kontingent des FD-Spielbetriebs. Die Werte der Landesverbände
// stehen in der Verbandsmaske.
export const LEAGUE_CLASS_OPTIONS = ['1fbl', '2fbl', 'rl', 'vl', 'll'];

@Component({
  templateUrl: './gf-request-settings.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class GfRequestSettingsComponent implements OnInit, OnDestroy {
  loading = true;
  saving = false;
  settings: GfRequestSettings | null = null;
  readonly classOptions = LEAGUE_CLASS_OPTIONS;

  private _destroy$ = new Subject<void>();

  constructor(
    private _service: GfLicenseRequestService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._service
      .getSettings()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (settings) => {
          this.settings = {
            ...settings,
            gf_quota_top_classes: [...(settings.gf_quota_top_classes ?? [])],
          };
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

  hasClass(key: string): boolean {
    return !!this.settings?.gf_quota_top_classes.includes(key);
  }

  toggleClass(key: string): void {
    if (!this.settings) return;
    const list = this.settings.gf_quota_top_classes;
    this.settings.gf_quota_top_classes = list.includes(key)
      ? list.filter((c) => c !== key)
      : [...list, key];
  }

  save(): void {
    if (!this.settings || this.saving) return;
    this.saving = true;
    this._service
      .updateSettings(this.settings)
      .pipe(
        finalize(() => {
          this.saving = false;
          this._cdr.markForCheck();
        }),
        takeUntil(this._destroy$)
      )
      .subscribe({
        next: (settings) => {
          this.settings = {
            ...settings,
            gf_quota_top_classes: [...(settings.gf_quota_top_classes ?? [])],
          };
          this._notificationService.success(
            this._transloco.translate('settings.gfRequests.saved'),
            { autoClose: true }
          );
        },
        error: (err) =>
          this._notificationService.error(
            typeof err === 'string' && err
              ? err
              : this._transloco.translate('settings.gfRequests.saveError'),
            { autoClose: false }
          ),
      });
  }
}
