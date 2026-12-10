import {
  Component,
  ChangeDetectorRef,
  OnInit,
  ViewEncapsulation,
  ChangeDetectionStrategy,
} from '@angular/core';
import {
  AssociationService,
  LeagueService,
  NotificationService,
} from '@floorball/core';
import {
  GameOperation,
  GameOperationWithLeagues,
  League,
  LeagueGroup,
  Season,
  Team,
} from '@floorball/types';
import { Observable, forkJoin } from 'rxjs';
import { Title } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { CdkDragDrop, moveItemInArray } from '@angular/cdk/drag-drop';
import { TranslocoService } from '@jsverse/transloco';

@Component({
  templateUrl: './league-index.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class LeagueIndexComponent implements OnInit {
  associations$: Observable<GameOperation[]>;
  goLeagueItems: GameOperationWithLeagues[] = [];
  loading = true;
  savingOrder = false;

  previousSeason: Season | null = null;

  copyPanelGoId: number | null = null;
  copySourceLeagues: League[] = [];
  copySourceLeagueId: number | null = null;
  copySourceTeams: Team[] = [];
  copySelectedTeamIds = new Set<number>();
  copyLeaguesLoading = false;
  copyTeamsLoading = false;
  copying = false;

  deletingLeagueId: number | null = null;

  // Ligagruppen der Navigation (fe#724, api#1012)
  groupPanelGoId: number | null = null;
  groupNames: Record<number, string> = {};
  newGroupName = '';
  groupBusy = false;

  constructor(
    private _associationService: AssociationService,
    private _leagueService: LeagueService,
    private _notificationService: NotificationService,
    private _cdr: ChangeDetectorRef,
    private _metaTitle: Title,
    private _transloco: TranslocoService,
    private _router: Router
  ) {
    this.associations$ = this._associationService.associations$;
    this._metaTitle.setTitle('Floorball Saisonmanager');
  }

  public ngOnInit(): void {
    this._leagueService.getAdminLeagues().subscribe({
      next: (items) => {
        this.goLeagueItems = items;
        this.loading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        this.loading = false;
        this._cdr.markForCheck();
      },
    });

    this._associationService.seasons$.subscribe((seasons) => {
      const current = (seasons ?? []).find((s) => s.current);
      this.previousSeason = current
        ? ((seasons ?? [])
            .filter((s) => s.id < current.id)
            .sort((a, b) => b.id - a.id)[0] ?? null)
        : null;
      this._cdr.markForCheck();
    });
  }

  onLeagueDrop(event: CdkDragDrop<League[]>, goId: number): void {
    const go = this.goLeagueItems.find((g) => g.id === goId);
    if (!go) return;

    const snapshot = [...go.leagues];
    moveItemInArray(go.leagues, event.previousIndex, event.currentIndex);
    this.savingOrder = true;

    const updates = go.leagues.map((league, index) =>
      this._leagueService.adminUpdateLeague(league.id, {
        order_key: String((index + 1) * 10),
      })
    );

    forkJoin(updates).subscribe({
      next: () => {
        this.savingOrder = false;
        this._cdr.markForCheck();
        this._notificationService.success(
          this._transloco.translate('leagueAdmin.notifications.orderSaved')
        );
      },
      error: () => {
        go.leagues = snapshot;
        this.savingOrder = false;
        this._cdr.markForCheck();
        this._notificationService.error(
          this._transloco.translate('leagueAdmin.notifications.orderSaveError')
        );
      },
    });
  }

  // Löschen entfernt die Liga nur aus der lokalen Liste, statt die komplette
  // Übersicht neu zu laden – die Reihenfolge der übrigen Ligen (Drag & Drop)
  // bleibt damit unangetastet.
  deleteLeague(go: GameOperationWithLeagues, league: League): void {
    if (this.deletingLeagueId !== null) return;

    this.deletingLeagueId = league.id;
    this._cdr.markForCheck();

    this._leagueService.adminDeleteLeague(league.id).subscribe({
      next: () => {
        this.deletingLeagueId = null;
        go.leagues = go.leagues.filter((l) => l.id !== league.id);
        this._cdr.markForCheck();
        this._notificationService.success(
          this._transloco.translate('leagueAdmin.notifications.leagueDeleted', {
            name: league.name,
          }),
          { autoClose: true, keepAfterRouteChange: false }
        );
      },
      // Bewusst ohne eigenen Toast: Der ErrorInterceptor zeigt für 4xx (mit der
      // Begründung des Servers), 5xx und Verbindungsfehler jeweils schon eine
      // Meldung an – ein zweiter Toast wäre doppelt. Hier wird nur der Zustand
      // zurückgesetzt, damit der Knopf wieder bedienbar ist.
      error: () => {
        this.deletingLeagueId = null;
        this._cdr.markForCheck();
      },
    });
  }

  toggleCopyPanel(goId: number): void {
    if (this.copyPanelGoId === goId) {
      this.closeCopyPanel();
      return;
    }

    this.copyPanelGoId = goId;
    this.copySourceLeagues = [];
    this.copySourceLeagueId = null;
    this.copySourceTeams = [];
    this.copySelectedTeamIds = new Set<number>();
    this.copyTeamsLoading = false;

    if (!this.previousSeason) return;

    this.copyLeaguesLoading = true;
    this._leagueService.getLeagues(goId, this.previousSeason.id).subscribe({
      next: (leagues) => {
        if (this.copyPanelGoId !== goId) return;
        this.copySourceLeagues = leagues;
        this.copyLeaguesLoading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        if (this.copyPanelGoId !== goId) return;
        this.copyLeaguesLoading = false;
        this._cdr.markForCheck();
        this._notificationService.error(
          this._transloco.translate('leagueAdmin.notifications.copyLoadError')
        );
      },
    });
  }

  closeCopyPanel(): void {
    this.copyPanelGoId = null;
  }

  onCopySourceLeagueChange(): void {
    this.copySourceTeams = [];
    this.copySelectedTeamIds = new Set<number>();

    const leagueId = this.copySourceLeagueId;
    if (!leagueId) return;

    this.copyTeamsLoading = true;
    this._leagueService.getLeagueWithTeams(leagueId).subscribe({
      next: (data) => {
        if (this.copySourceLeagueId !== leagueId) return;
        this.copySourceTeams = data.teams ?? [];
        // Standard: alle Teams vorausgewählt.
        this.copySelectedTeamIds = new Set(
          this.copySourceTeams.map((t) => t.id)
        );
        this.copyTeamsLoading = false;
        this._cdr.markForCheck();
      },
      error: () => {
        if (this.copySourceLeagueId !== leagueId) return;
        this.copyTeamsLoading = false;
        this._cdr.markForCheck();
        this._notificationService.error(
          this._transloco.translate(
            'leagueAdmin.notifications.copyTeamsLoadError'
          )
        );
      },
    });
  }

  isCopyTeamSelected(teamId: number): boolean {
    return this.copySelectedTeamIds.has(teamId);
  }

  toggleCopyTeam(teamId: number): void {
    if (this.copySelectedTeamIds.has(teamId)) {
      this.copySelectedTeamIds.delete(teamId);
    } else {
      this.copySelectedTeamIds.add(teamId);
    }
  }

  get allCopyTeamsSelected(): boolean {
    return (
      this.copySourceTeams.length > 0 &&
      this.copySelectedTeamIds.size === this.copySourceTeams.length
    );
  }

  toggleAllCopyTeams(): void {
    this.copySelectedTeamIds = this.allCopyTeamsSelected
      ? new Set<number>()
      : new Set(this.copySourceTeams.map((t) => t.id));
  }

  submitCopy(): void {
    if (!this.copySourceLeagueId || this.copying) return;

    this.copying = true;
    this._leagueService
      .adminCopyLeague(
        this.copySourceLeagueId,
        Array.from(this.copySelectedTeamIds)
      )
      .subscribe({
        next: (league) => {
          this.copying = false;
          this._cdr.markForCheck();
          this._notificationService.success(
            this._transloco.translate('leagueAdmin.notifications.copySuccess')
          );
          this._notificationService.saveWarnings(league.warnings);
          this._router.navigate([
            '/',
            'verwaltung',
            'ligen',
            league.id,
            'bearbeiten',
          ]);
        },
        error: () => {
          this.copying = false;
          this._cdr.markForCheck();
          this._notificationService.error(
            this._transloco.translate('leagueAdmin.notifications.copyError')
          );
        },
      });
  }

  toggleGroupPanel(goId: number): void {
    if (this.groupPanelGoId === goId) {
      this.groupPanelGoId = null;
      return;
    }
    this.groupPanelGoId = goId;
    this.newGroupName = '';
    const go = this.goLeagueItems.find((g) => g.id === goId);
    this.groupNames = {};
    (go?.league_groups ?? []).forEach(
      (group) => (this.groupNames[group.id] = group.name)
    );
  }

  groupNameChanged(group: LeagueGroup): boolean {
    const name = (this.groupNames[group.id] ?? '').trim();
    return name !== '' && name !== group.name;
  }

  createGroup(go: GameOperationWithLeagues): void {
    const name = this.newGroupName.trim();
    if (!name || this.groupBusy) return;

    this.groupBusy = true;
    this._leagueService.adminCreateLeagueGroup(go.id, name).subscribe({
      next: (group) => {
        go.league_groups = this._sortGroups([
          ...(go.league_groups ?? []),
          group,
        ]);
        this.groupNames[group.id] = group.name;
        this.newGroupName = '';
        this.groupBusy = false;
        this._cdr.markForCheck();
      },
      // Die Begründung (z. B. Name schon vergeben) zeigt der ErrorInterceptor.
      error: () => {
        this.groupBusy = false;
        this._cdr.markForCheck();
      },
    });
  }

  renameGroup(go: GameOperationWithLeagues, group: LeagueGroup): void {
    if (!this.groupNameChanged(group) || this.groupBusy) return;

    this.groupBusy = true;
    const name = this.groupNames[group.id].trim();
    this._leagueService
      .adminRenameLeagueGroup(go.id, group.id, name)
      .subscribe({
        next: (updated) => {
          go.league_groups = this._sortGroups(
            (go.league_groups ?? []).map((g) =>
              g.id === updated.id ? updated : g
            )
          );
          this.groupNames[updated.id] = updated.name;
          go.leagues.forEach((league) => {
            if (league.league_group_id === updated.id) {
              league.league_group_name = updated.name;
            }
          });
          this.groupBusy = false;
          this._cdr.markForCheck();
        },
        error: () => {
          this.groupBusy = false;
          this._cdr.markForCheck();
        },
      });
  }

  deleteGroup(go: GameOperationWithLeagues, group: LeagueGroup): void {
    if (this.groupBusy) return;

    this.groupBusy = true;
    this._leagueService.adminDeleteLeagueGroup(go.id, group.id).subscribe({
      next: () => {
        go.league_groups = (go.league_groups ?? []).filter(
          (g) => g.id !== group.id
        );
        delete this.groupNames[group.id];
        // Die API leert die Zuordnung; die Ligen bleiben, nur ungruppiert.
        go.leagues.forEach((league) => {
          if (league.league_group_id === group.id) {
            league.league_group_id = null;
            league.league_group_name = null;
          }
        });
        this.groupBusy = false;
        this._cdr.markForCheck();
      },
      error: () => {
        this.groupBusy = false;
        this._cdr.markForCheck();
      },
    });
  }

  private _sortGroups(groups: LeagueGroup[]): LeagueGroup[] {
    return [...groups].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }
}
