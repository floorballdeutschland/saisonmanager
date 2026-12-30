import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { refreshContext } from '../_http/silent-refresh';
import { environment } from 'src/environments/environment';
import {
  AdminLicenseEntry,
  Arena,
  Club,
  ContinuationMapping,
  ContinuationTeamRow,
  ContinuationTeams,
  CopyPreroundResult,
  FinalStanding,
  Gameday,
  GamedayInput,
  GamedayWithGames,
  GameOperationWithLeagues,
  GameScheduleEntry,
  League,
  LeagueGroup,
  LeagueQualification,
  LeagueWithTeams,
  Penalty,
  PenaltyCode,
  ScorerEntry,
  TableEntry,
  Team,
  TeamWithPlayers,
  SaveResponseWithWarnings,
} from '@floorball/types';
import { ActivatedRoute, Router } from '@angular/router';
import {
  BehaviorSubject,
  catchError,
  combineLatest,
  distinctUntilChanged,
  Observable,
  of,
  shareReplay,
  switchMap,
  tap,
} from 'rxjs';
import { AssociationService } from '.';
import { GroupedTable } from '../../../_models/table-entry.interface';

@Injectable({
  providedIn: 'root',
})
export class LeagueService {
  selectedLeague$: Observable<League | null>;
  leagues$: Observable<League[] | null>;

  private _route$ = new BehaviorSubject<ActivatedRoute | null>(null);

  constructor(
    private http: HttpClient,
    private _associationService: AssociationService,
    private _router: Router
  ) {
    this.selectedLeague$ = this._route$.pipe(
      switchMap((_route) => {
        if (!_route) {
          return of(null);
        }

        if (!_route.snapshot.params['leagueId']) {
          return of(null);
        }
        return this.getLeague(parseInt(_route.snapshot.params['leagueId']));
      }),
      // Der Saison-Switcher folgt immer der gerade betrachteten Liga – egal ob
      // aktuelle oder vergangene Saison. So bleibt die Anzeige beim Navigieren
      // stabil auf der Saison der Liga und springt nicht auf die aktuelle
      // zurück. selectSeason ignoriert identische Werte (kein Reload-Loop).
      tap((_league) => {
        if (_league?.season_id) {
          this._associationService.selectSeason(Number(_league.season_id));
        }
      }),
      // Dieselbe Liga nur einmal melden. Sie kam sonst mehrfach: beim
      // Nachziehen der Saison (z. B. Deep-Link in eine alte Saison) meldet leagues$
      // erneut, und getLeague liefert dieselbe Liga dann als neues Objekt.
      // Jeder Abnehmer lud dabei Spielplan, Tabelle und Scorer ein zweites Mal.
      // `null` (Liga verlassen) dazwischen lässt die nächste Meldung durch.
      // Hinter dem tap, damit der Saison-Switcher weiter jeder Meldung folgt.
      distinctUntilChanged((a, b) => a?.id === b?.id),
      // Nur die aktuelle Liga nachspielen. `shareReplay()` ohne Puffergröße
      // hielt den ganzen Verlauf der Sitzung, und jede neu aufgebaute Ansicht
      // lud für jede je gewählte Liga Spielplan, Liga und Tabelle nach, alle in
      // derselben Millisekunde (SAISONMANAGER-2D: 429 nach mehrmaligem Wechsel
      // zwischen Liga und Spiel).
      shareReplay(1)
    );

    this.leagues$ = combineLatest([
      this._associationService.selectedAssociation$,
      this._associationService.selectedSeasonId$,
    ]).pipe(
      // Host und Übersicht rufen selectAssociation erneut auf (Routenparameter,
      // Neuaufbau der Übersicht), und selectedAssociation$ meldet dann denselben
      // Verband noch einmal. Ohne Entdopplung lud
      // das die Ligenliste jedes Mal neu und meldete über getLeague die
      // angezeigte Liga ein zweites Mal.
      distinctUntilChanged(
        ([a1, s1], [a2, s2]) => a1?.id === a2?.id && s1 === s2
      ),
      switchMap(([association, selectedSeasonId]) => {
        if (!association || !selectedSeasonId) {
          return of(null);
        }
        return this.getLeagues(association.id, selectedSeasonId);
      }),
      // Wie selectedLeague$: nur die aktuelle Liste, nicht jede bisherige.
      shareReplay(1)
    );
  }

  public getLeagues(gameOperation: number, season: number) {
    const path =
      environment.apiURL +
      'game_operations/' +
      gameOperation +
      '/leagues/' +
      season +
      '.json';
    return this.http.get<League[]>(path);
  }

  public getLeague(leagueId: number) {
    // Fallback für Ligen außerhalb der gewählten Saison (z. B. Deep-Links von
    // der Spielerseite): einzeln nachladen. Den Saison-Switcher stellt der
    // selectedLeague$-Stream anhand der geladenen Liga nach.
    const singleLeague$ = this.getSingleLeague(leagueId).pipe(
      catchError(() => of(null)),
      shareReplay(1)
    );

    return this.leagues$.pipe(
      switchMap((_leagues) => {
        if (!_leagues) {
          return of(null);
        }
        const league = _leagues.find((_l) => _l.id === leagueId);
        return league ? of(league) : singleLeague$;
      })
    );
  }

  public getSingleLeague(league: number) {
    const path = environment.apiURL + 'leagues/' + league + '.json';
    return this.http.get<League>(path);
  }

  public getGameSchedule(league: number) {
    const path = environment.apiURL + 'leagues/' + league + '/schedule.json';
    return this.http.get<GameScheduleEntry[]>(path);
  }

  /** `silent`: Hintergrund-Aktualisierung, siehe SILENT_REFRESH. */
  public getGameScheduleForGameDay(
    league: number,
    game_day_number: number,
    silent = false
  ) {
    const path =
      environment.apiURL +
      'leagues/' +
      league +
      '/game_days/' +
      game_day_number +
      '/schedule.json';
    return this.http.get<GameScheduleEntry[]>(path, {
      context: refreshContext(silent),
    });
  }

  public getGameScheduleForCurrentGameDay(league: number, silent = false) {
    const path =
      environment.apiURL +
      'leagues/' +
      league +
      '/game_days/current/schedule.json';
    return this.http.get<GameScheduleEntry[]>(path, {
      context: refreshContext(silent),
    });
  }

  public getTable(league: number) {
    const path = environment.apiURL + 'leagues/' + league + '/table.json';
    return this.http.get<TableEntry[]>(path);
  }

  public getGroupedTable(league: number) {
    const path =
      environment.apiURL + 'leagues/' + league + '/grouped_table.json';
    return this.http.get<GroupedTable>(path);
  }

  // Endplatzierung eines Turniers aus den Platzierungsspielen (api#998).
  public getFinalStanding(league: number) {
    const path =
      environment.apiURL + 'leagues/' + league + '/final_standing.json';
    return this.http.get<FinalStanding>(path);
  }

  public getScorer(league: number) {
    const path = environment.apiURL + 'leagues/' + league + '/scorer.json';
    return this.http.get<ScorerEntry[]>(path);
  }

  selectLeague(route: ActivatedRoute) {
    this._route$.next(route);
  }

  clearLeague() {
    this._route$.next(null);
  }

  // Nutzer-initiierter Saisonwechsel über den Saison-Switcher. Bei geöffneter
  // Liga-Seite muss erst zur Verbands-Übersicht navigiert werden: die Liga
  // existiert in der anderen Saison nicht unter derselben ID, und solange sie
  // geöffnet bleibt, setzt der selectedLeague$-Tap die Saisonwahl sofort
  // wieder auf die Liga-Saison zurück (Nutzerwahl hätte nie Wirkung). Die
  // Navigation zerstört die Liga-Seite, deren ngOnDestroy clearLeague()
  // aufruft – erst dadurch greift das anschließende selectSeason. Kommt die
  // Navigation nicht zustande (abgebrochen oder fehlgeschlagen), bleibt die
  // Saison bewusst unverändert, sonst begänne der Tap-Reset sofort erneut.
  changeSeason(seasonId: number) {
    const leagueRoute = this._route$.getValue();
    if (!leagueRoute) {
      this._associationService.selectSeason(seasonId);
      return;
    }

    // paramsInheritanceStrategy 'always': der :association-Param der
    // Eltern-Route liegt direkt auf der Liga-Route.
    const association = leagueRoute.snapshot.params['association'];
    void this._router.navigate(association ? ['/', association] : ['/']).then(
      (success) => {
        if (success) this._associationService.selectSeason(seasonId);
      },
      () => undefined
    );
  }

  //
  // admin routes
  //
  public getAdminLeagues() {
    const path = environment.apiURL + 'admin/leagues.json';
    return this.http.get<GameOperationWithLeagues[]>(path);
  }

  public getAdminGameDay(gameDayId: number) {
    const path = environment.apiURL + 'game_days/' + gameDayId + '.json';
    return this.http.get<Gameday>(path);
  }

  public adminCreateGameDay(gameday: GamedayInput) {
    const path = environment.apiURL + 'game_days.json';
    return this.http.post<SaveResponseWithWarnings>(path, gameday);
  }

  public adminUpdateGameDay(gameday: GamedayInput) {
    const path =
      environment.apiURL + 'game_days/' + (gameday.id ?? 0) + '.json';
    return this.http.put<SaveResponseWithWarnings>(path, gameday);
  }

  public adminDestroyGameDay(gamedayId: number) {
    const path = environment.apiURL + 'game_days/' + gamedayId + '.json';
    return this.http.delete<{ success: boolean }>(path, {});
  }

  public adminCreateLeagues(league: League) {
    const path = environment.apiURL + 'admin/leagues.json';
    return this.http.post<League>(path, league);
  }

  public adminUpdateLeague(id: number, data: Partial<League>) {
    const path = environment.apiURL + 'admin/leagues/' + id + '.json';
    return this.http.patch<League>(path, { league: data });
  }

  public adminDeleteLeague(leagueId: number) {
    const path = environment.apiURL + 'admin/leagues/' + leagueId + '.json';
    return this.http.delete<void>(path);
  }

  public adminCopyLeague(sourceLeagueId: number, teamIds: number[]) {
    const path =
      environment.apiURL + 'admin/leagues/' + sourceLeagueId + '/copy.json';
    // `warnings`: Mannschaften, deren Kürzel zu lang war und deshalb nicht
    // übernommen wurde (Altbestand vor der 8-Zeichen-Grenze).
    return this.http.post<League & { warnings?: string[] }>(path, {
      team_ids: teamIds,
    });
  }

  public copyPreroundLicenses(leagueId: number) {
    const path =
      environment.apiURL +
      'admin/leagues/' +
      leagueId +
      '/copy_preround_licenses.json';
    return this.http.post<CopyPreroundResult>(path, {});
  }

  /** Mannschaften einer Fortführung und ihre Vorrundenteams (api#1065). */
  public getContinuationTeams(leagueId: number) {
    const path = `${environment.apiURL}admin/leagues/${leagueId}/continuation_teams.json`;
    return this.http.get<ContinuationTeams>(path);
  }

  /** Zuordnung eigener Mannschaften zu Vorrundenteams speichern (api#1065). */
  public updateContinuationTeams(
    leagueId: number,
    mappings: Record<number, ContinuationMapping>
  ) {
    const path = `${environment.apiURL}admin/leagues/${leagueId}/continuation_teams.json`;
    return this.http.put<{ teams: ContinuationTeamRow[] }>(path, { mappings });
  }

  public createQualification(
    leagueId: number,
    data: Omit<LeagueQualification, 'id' | 'target_league_name'>
  ) {
    const path = `${environment.apiURL}admin/leagues/${leagueId}/qualifications.json`;
    return this.http.post<LeagueQualification>(path, {
      league_qualification: data,
    });
  }

  public updateQualification(
    leagueId: number,
    qualId: number,
    data: Partial<Omit<LeagueQualification, 'id' | 'target_league_name'>>
  ) {
    const path = `${environment.apiURL}admin/leagues/${leagueId}/qualifications/${qualId}.json`;
    return this.http.patch<LeagueQualification>(path, {
      league_qualification: data,
    });
  }

  public deleteQualification(leagueId: number, qualId: number) {
    const path = `${environment.apiURL}admin/leagues/${leagueId}/qualifications/${qualId}.json`;
    return this.http.delete<void>(path);
  }

  public getLeagueWithTeams(league: number) {
    const path = environment.apiURL + 'admin/leagues/' + league + '/teams.json';
    return this.http.get<LeagueWithTeams>(path);
  }

  public getAdminGameSchedule(id: number) {
    const path =
      environment.apiURL + 'admin/leagues/' + id + '/game_schedule.json';
    return this.http.get<GamedayWithGames[]>(path);
  }

  public getAdminLeagueAdditionalReferences(id: number) {
    const path =
      environment.apiURL +
      'admin/leagues/' +
      id +
      '/additional_references.json';
    return this.http.get<{
      arenas: Arena[];
      teams: Team[];
      clubs: Club[];
      // Personenebene aktiv (Weg 2). Heisst weiterhin so, damit ein noch nicht
      // ausgerolltes Frontend weiterarbeitet.
      referee_assignment_enabled: boolean;
      // Ansetzungsmodus der Liga: 'none' nur SBK, 'club' reduzierter RSK-Modus,
      // 'person' personenscharf durch die Rolle Ansetzer*in.
      referee_assignment_mode?: 'none' | 'club' | 'person';
      person_level_assignment_default?: boolean;
    }>(path);
  }

  // Adresse des Spielplan-Exports. Bewusst nur die URL statt eines Abrufs: Der
  // Knopf ist ein gewöhnlicher Link, den der Browser selbst herunterlädt. Ein
  // Abruf über HttpClient müsste die Datei als Blob durch den Speicher reichen
  // und den Download von Hand auslösen, ohne dafür etwas zu gewinnen –
  // angemeldet ist die Sitzung über das Cookie, das der Browser auch beim
  // Navigieren mitschickt.
  public adminScheduleExportUrl(leagueId: number, format: 'xlsx' | 'csv') {
    return (
      environment.apiURL +
      'admin/leagues/' +
      leagueId +
      '/schedule_export.' +
      format
    );
  }

  public adminImportGameSchedule(data: FormData) {
    const path = environment.apiURL + 'admin/leagues/import_schedule.json';
    return this.http.post<{ errors: [string]; warnings: [string] }>(path, data);
  }

  public adminImportTeams(
    leagueId: number,
    sourceLeagueId: number,
    topN: number
  ) {
    const path =
      environment.apiURL + 'admin/leagues/' + leagueId + '/import_teams.json';
    return this.http.post<{
      imported: number;
      skipped: number;
      failed: number;
    }>(path, { source_league_id: sourceLeagueId, top_n: topN });
  }

  // Bestandsmannschaften einem Pokal-/Endrundenwettbewerb hinzufügen, ohne sie zu
  // kopieren: Die Liga landet in `cup_leagues` der Mannschaft, ihre Hauptliga
  // bleibt. Damit gelten Kader und Lizenzen in beiden Wettbewerben.
  public adminAddExistingTeams(leagueId: number, teamIds: number[]) {
    const path =
      environment.apiURL +
      'admin/leagues/' +
      leagueId +
      '/add_existing_teams.json';
    return this.http.post<{
      added: number;
      skipped: number;
      failed: number;
    }>(path, { team_ids: teamIds });
  }

  // Nimmt nur den cup_leagues-Eintrag zurück. Die Mannschaft selbst gehört ihrer
  // Hauptliga und wird hier nicht gelöscht.
  public adminRemoveExistingTeam(leagueId: number, teamId: number) {
    const path =
      environment.apiURL +
      'admin/leagues/' +
      leagueId +
      '/existing_teams/' +
      teamId +
      '.json';
    return this.http.delete<{ removed: boolean }>(path);
  }

  public adminCreateTeam(team: Team) {
    const path = environment.apiURL + 'admin/teams.json';
    return this.http.post<Team>(path, team);
  }

  public adminGetTeam(teamId: number) {
    const path = environment.apiURL + 'admin/teams/' + teamId + '.json';
    return this.http.get<Team>(path);
  }

  public adminDeleteTeam(teamId: number) {
    const path = environment.apiURL + 'admin/teams/' + teamId + '.json';
    return this.http.delete<void>(path);
  }

  public getLeagueClubs(id: number, type: string) {
    const path =
      environment.apiURL + 'admin/league/clubs/' + type + '/' + id + '.json';
    return this.http.get<Club[]>(path);
  }

  // Spielberechtigungen für FD-Runden nach der Frist (api#1062 Teil B). Nur
  // SBK FD und Admin; sonst antwortet die API mit 403.
  // 200 auch ohne Recht, dann may_grant false (kein 403 → keine Umleitung).
  public getRoundEligibilityGrants(leagueId: number) {
    return this.http.get<RoundEligibilityGrants>(
      `${environment.apiURL}/admin/leagues/${leagueId}/eligibility_grants`
    );
  }

  public createRoundEligibilityGrant(
    leagueId: number,
    playerId: number,
    reason: string
  ) {
    return this.http.post<RoundEligibilityGrant>(
      `${environment.apiURL}/admin/leagues/${leagueId}/eligibility_grants`,
      { player_id: playerId, reason }
    );
  }

  public deleteRoundEligibilityGrant(leagueId: number, grantId: number) {
    return this.http.delete<{ success: boolean }>(
      `${environment.apiURL}/admin/leagues/${leagueId}/eligibility_grants/${grantId}`
    );
  }

  public getAdminLeagueLicenses(leagueId: number) {
    const path =
      environment.apiURL + '/admin/leagues/' + leagueId + '/licenses.json';
    return this.http.get<TeamWithPlayers[]>(path);
  }

  public getAdminLicenses(
    seasonId?: string,
    gameOperationId?: number
  ): Observable<AdminLicenseEntry[]> {
    const params: Record<string, string> = {};
    if (seasonId) params['season_id'] = seasonId;
    if (gameOperationId) params['game_operation_id'] = String(gameOperationId);
    return this.http.get<AdminLicenseEntry[]>(
      environment.apiURL + 'admin/licenses.json',
      { params }
    );
  }

  public getUserLeagueLicenses(leagueId: number) {
    const path =
      environment.apiURL + '/user/leagues/' + leagueId + '/licenses.json';
    return this.http.get<TeamWithPlayers[]>(path);
  }

  public getUserLeaguesLicenseIndex() {
    const path = environment.apiURL + 'user/leagues/licenses/index.json';
    return this.http.get<GameOperationWithLeagues[]>(path);
  }

  public getPenalties() {
    const path = environment.apiURL + 'user/leagues/penalties.json';
    return this.http.get<Penalty[]>(path);
  }

  public getPenaltyCodes() {
    const path = environment.apiURL + 'user/leagues/penalty_codes.json';
    return this.http.get<PenaltyCode[]>(path);
  }

  public adminUploadBanner(leagueId: number, file: File) {
    const formData = new FormData();
    formData.append('banner', file);
    return this.http.post<{ banner_url: string }>(
      `${environment.apiURL}admin/leagues/${leagueId}/upload_banner.json`,
      formData
    );
  }

  public adminDeleteBanner(leagueId: number) {
    return this.http.delete(
      `${environment.apiURL}admin/leagues/${leagueId}/banner.json`
    );
  }

  // Logo der Liga, nicht zu verwechseln mit dem Banner darüber: Das ist eine
  // Werbefläche im Format 6:1 mit Ziellink, dies hier das Erkennungszeichen
  // des Wettbewerbs.
  public adminUploadLogo(leagueId: number, file: File) {
    const formData = new FormData();
    formData.append('logo', file);
    // Gleiche Form wie beim Löschen: Adresse und Herkunft, damit die Ansicht
    // die Herkunft nicht selbst erschließen muss.
    return this.http.post<{ logo_url: string; logo_source: string | null }>(
      `${environment.apiURL}admin/leagues/${leagueId}/upload_logo.json`,
      formData
    );
  }

  // Antwortet mit der aufgelösten Herkunft: Nach dem Löschen greift der
  // Rückfall auf das Verbandslogo, die Liga steht also nicht ohne Zeichen da.
  public adminDeleteLogo(leagueId: number) {
    return this.http.delete<{
      logo_url: string | null;
      logo_source: string | null;
    }>(`${environment.apiURL}admin/leagues/${leagueId}/logo.json`);
  }

  // Ligagruppen der Navigation je Spielbetrieb (api#1012, fe#724).
  public adminGetLeagueGroups(gameOperationId: number) {
    return this.http.get<LeagueGroup[]>(
      `${environment.apiURL}admin/game_operations/${gameOperationId}/league_groups.json`
    );
  }

  public adminCreateLeagueGroup(gameOperationId: number, name: string) {
    return this.http.post<LeagueGroup>(
      `${environment.apiURL}admin/game_operations/${gameOperationId}/league_groups.json`,
      { league_group: { name } }
    );
  }

  public adminRenameLeagueGroup(
    gameOperationId: number,
    groupId: number,
    name: string
  ) {
    return this.http.patch<LeagueGroup>(
      `${environment.apiURL}admin/game_operations/${gameOperationId}/league_groups/${groupId}.json`,
      { league_group: { name } }
    );
  }

  public adminDeleteLeagueGroup(gameOperationId: number, groupId: number) {
    return this.http.delete(
      `${environment.apiURL}admin/game_operations/${gameOperationId}/league_groups/${groupId}.json`
    );
  }
}

// Spielberechtigung je Person für eine FD-Runde (SPO § 23.16, api#1062 Teil B).
export interface RoundEligibilityGrants {
  may_grant: boolean;
  grants: RoundEligibilityGrant[];
}

export interface RoundEligibilityGrant {
  id: number;
  league_id: number;
  player_id: number;
  reason: string;
  created_at: string;
  created_by: string | null;
}
