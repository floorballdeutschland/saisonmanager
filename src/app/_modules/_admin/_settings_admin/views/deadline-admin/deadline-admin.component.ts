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
  Deadline,
  NotificationService,
  SettingsService,
} from '@floorball/core';

// Fristen aus SPO/LZO (api#1062). Termine werden als Tag und Monat gepflegt
// ("MM-DD", jedes Jahr gleich), Dauern als ganze Zahl in fester Einheit. Ein
// leeres Feld oder der Vorgabewert setzt auf die Vorgabe zurück.
@Component({
  templateUrl: './deadline-admin.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class DeadlineAdminComponent implements OnInit, OnDestroy {
  loading = true;
  saving = false;
  deadlines: Deadline[] = [];
  // Eingabe je Schlüssel: Termine als "TT.MM.", Dauern als Zahl.
  form: Record<string, string> = {};

  private _destroy$ = new Subject<void>();

  constructor(
    private _settingsService: SettingsService,
    private _notificationService: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this._settingsService
      .getDeadlines()
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => this._apply(res.deadlines),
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

  get dates(): Deadline[] {
    return this.deadlines.filter((d) => d.kind === 'date');
  }

  get durations(): Deadline[] {
    return this.deadlines.filter((d) => d.kind === 'duration');
  }

  get weekdayTimes(): Deadline[] {
    return this.deadlines.filter((d) => d.kind === 'weekday_time');
  }

  // Anzeige je Art: Termin "01.05.", Wochentag "Mi 23:59", Dauer als Zahl.
  displayValue(deadline: Deadline, value: string | number): string {
    if (deadline.kind === 'date') return this.displayDate(value);
    if (deadline.kind === 'weekday_time') return this.displayWeekdayTime(value);
    return String(value);
  }

  // "3-23:59" → "Mi 23:59"
  displayWeekdayTime(value: string | number): string {
    const [weekday, time] = String(value).split('-');
    const name = DeadlineAdminComponent.WEEKDAYS[Number(weekday) - 1];
    return name && time ? `${name} ${time}` : String(value);
  }

  // "Mi 23:59" / "mi 23.59" / "3-23:59" → "3-23:59", sonst unverändert (die API prüft).
  toWeekdayTime(input: string): string {
    const raw = input.trim();
    if (/^[1-7]-\d{2}:\d{2}$/.test(raw)) return raw;
    const match = raw.match(/^([A-Za-zÄÖÜäöü]{2})\.?\s+(\d{1,2})[:.](\d{2})$/);
    if (!match) return raw;
    const index = DeadlineAdminComponent.WEEKDAYS.findIndex(
      (w) => w.toLowerCase() === match[1].toLowerCase()
    );
    if (index < 0) return raw;
    return `${index + 1}-${match[2].padStart(2, '0')}:${match[3]}`;
  }

  static readonly WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

  // "05-01" → "01.05."
  displayDate(value: string | number): string {
    const [month, day] = String(value).split('-');
    return day && month ? `${day}.${month}.` : String(value);
  }

  // "1.5." / "01.05." / "01.05" → "05-01", sonst unverändert (die API prüft).
  toMonthDay(input: string): string {
    const match = input.trim().match(/^(\d{1,2})\.(\d{1,2})\.?$/);
    if (!match) return input.trim();
    return `${match[2].padStart(2, '0')}-${match[1].padStart(2, '0')}`;
  }

  unitLabel(deadline: Deadline): string {
    return deadline.unit
      ? this._transloco.translate(`settings.deadlines.units.${deadline.unit}`)
      : '';
  }

  isDefault(deadline: Deadline): boolean {
    return this._payloadValue(deadline) === null;
  }

  resetToDefault(deadline: Deadline): void {
    this.form[deadline.key] = this.displayValue(deadline, deadline.default);
    this._cdr.markForCheck();
  }

  save(): void {
    if (this.saving) return;
    const payload: Record<string, string | number | null> = {};
    for (const d of this.deadlines) {
      payload[d.key] = this._payloadValue(d);
    }
    this.saving = true;
    this._settingsService
      .updateDeadlines(payload)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (res) => {
          this.saving = false;
          this._apply(res.deadlines);
          this._notificationService.success(
            this._transloco.translate('settings.deadlines.saved'),
            { autoClose: true }
          );
        },
        error: (err) => {
          this.saving = false;
          this._notificationService.error(
            err?.error?.error ??
              this._transloco.translate('settings.deadlines.saveError'),
            { autoClose: false }
          );
          this._cdr.markForCheck();
        },
      });
  }

  // null = Vorgabe (leer oder gleich der Vorgabe).
  private _payloadValue(deadline: Deadline): string | number | null {
    const raw = (this.form[deadline.key] ?? '').trim();
    if (!raw) return null;
    if (deadline.kind === 'date') {
      const md = this.toMonthDay(raw);
      return md === deadline.default ? null : md;
    }
    if (deadline.kind === 'weekday_time') {
      const wt = this.toWeekdayTime(raw);
      return wt === deadline.default ? null : wt;
    }
    const num = Number(raw);
    if (Number.isInteger(num) && num === deadline.default) return null;
    return Number.isInteger(num) ? num : raw;
  }

  private _apply(deadlines: Deadline[]): void {
    this.deadlines = deadlines;
    this.form = {};
    for (const d of deadlines) {
      this.form[d.key] = this.displayValue(d, d.value);
    }
    this.loading = false;
    this._cdr.markForCheck();
  }
}
