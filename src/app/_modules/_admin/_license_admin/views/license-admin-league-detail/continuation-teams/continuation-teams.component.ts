import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  Output,
} from '@angular/core';
import { ContinuationTeams } from '@floorball/types';
import { LeagueService, NotificationService } from '@floorball/core';
import { Subject, takeUntil } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';

/**
 * Zuordnung der Mannschaften einer Fortführung zu ihren Vorrundenteams
 * (api#1065). In der Regel spielt dieselbe Mannschaft weiter, dann gibt es
 * nichts zuzuordnen. Nur eigene Mannschaften der Fortführung brauchen ein
 * Vorrundenteam, bevor der Kopier-Knopf ihre Lizenzen überträgt.
 */
@Component({
  selector: 'fb-continuation-teams',
  templateUrl: './continuation-teams.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class ContinuationTeamsComponent implements OnChanges, OnDestroy {
  @Input() leagueId?: number;
  @Output() saved = new EventEmitter<void>();

  data?: ContinuationTeams;
  /** Bearbeitete Zuordnung je eigener Mannschaft. */
  selection: Record<number, number | null> = {};
  loading = false;
  saving = false;

  private _destroy$ = new Subject<void>();

  constructor(
    private _leagueService: LeagueService,
    private _notification: NotificationService,
    private _transloco: TranslocoService,
    private _cdr: ChangeDetectorRef
  ) {}

  ngOnChanges(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  load(): void {
    if (!this.leagueId) return;
    this.loading = true;
    this._leagueService
      .getContinuationTeams(this.leagueId)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: (data) => {
          this.data = data;
          this.selection = {};
          for (const row of data.teams) {
            if (row.form === 'mapped' || row.form === 'unmapped') {
              this.selection[row.team_id] = row.preround_team_id;
            }
          }
          this.loading = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.loading = false;
          this._cdr.markForCheck();
        },
      });
  }

  get ownTeams() {
    return (this.data?.teams ?? []).filter(
      (r) => r.form === 'mapped' || r.form === 'unmapped'
    );
  }

  get sameTeams() {
    return (this.data?.teams ?? []).filter((r) => r.form === 'same_team');
  }

  get hasProposals(): boolean {
    return this.ownTeams.some(
      (r) => !this.selection[r.team_id] && r.proposal_team_id
    );
  }

  get dirty(): boolean {
    return this.ownTeams.some(
      (r) => (this.selection[r.team_id] ?? null) !== r.preround_team_id
    );
  }

  applyProposals(): void {
    for (const row of this.ownTeams) {
      if (!this.selection[row.team_id] && row.proposal_team_id) {
        this.selection[row.team_id] = row.proposal_team_id;
      }
    }
  }

  save(): void {
    if (!this.leagueId) return;
    const mappings: Record<number, number | null> = {};
    for (const row of this.ownTeams) {
      mappings[row.team_id] = this.selection[row.team_id] ?? null;
    }
    this.saving = true;
    this._leagueService
      .updateContinuationTeams(this.leagueId, mappings)
      .pipe(takeUntil(this._destroy$))
      .subscribe({
        next: () => {
          this.saving = false;
          this._notification.success(
            this._transloco.translate('licenseAdmin.continuation.saved')
          );
          this.saved.emit();
          this.load();
        },
        error: (err) => {
          this.saving = false;
          this._notification.error(
            err?.error?.message ??
              this._transloco.translate('licenseAdmin.continuation.saveError')
          );
          this._cdr.markForCheck();
        },
      });
  }
}
