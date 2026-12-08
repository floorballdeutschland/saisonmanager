import {
  Component,
  Input,
  OnDestroy,
  OnInit,
  ChangeDetectionStrategy,
} from '@angular/core';
import { LeagueService } from '@floorball/core';
import { FinalStanding, GameScheduleEntry, League } from '@floorball/types';
import {
  catchError,
  Observable,
  of,
  shareReplay,
  Subject,
  take,
  takeUntil,
  tap,
} from 'rxjs';

// Reiter der Turnieransicht. 2 = Endplatzierung (fe#714).
export const ROUND_GROUPS = 0;
export const ROUND_FINALS = 1;
export const ROUND_STANDING = 2;

export interface TournamentTab {
  round: number;
  title: string;
}

@Component({
  selector: 'fb-tournament-matches',
  templateUrl: './tournament-matches.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class TournamentMatchesComponent implements OnInit, OnDestroy {
  private _destroy$ = new Subject<boolean>();

  // Sobald jemand die Reiter selbst umgeschaltet hat, hält die Vorauswahl
  // still. Jede Meldung von selectedLeague$ lädt den Spielplan neu; käme
  // dieselbe Liga noch einmal, spränge die Ansicht ohne diese Sperre zurück.
  // Seit fe#675 meldet selectedLeague$ dieselbe Liga nur einmal, die Sperre
  // bleibt als Absicherung.
  private _roundPicked = false;
  private _loadedLeagueId?: number;

  round = 0;

  // Aufbau des Turniers, abgeleitet aus dem Spielplan (#712). Gruppenspiele
  // tragen einen group_identifier, Platzierungsspiele nicht -- dieselbe
  // Abgrenzung wie in der finalRounds-Pipe.
  groupCount = 0;
  hasFinalGames = false;
  hasStartedFinalGame = false;
  // Zuletzt geladener Spielplan; die Endplatzierung liest daraus Gegner und
  // Ergebnis der entscheidenden Spiele.
  matches: GameScheduleEntry[] = [];

  // Endplatzierung aus der API (api#998); null, solange kein Spiel einen Platz
  // entscheidet oder die Antwort aussteht.
  finalStanding: FinalStanding | null = null;

  constructor(private _leagueService: LeagueService) {}

  @Input()
  selectedLeague?: League;

  matches$?: Observable<GameScheduleEntry[]>;

  // Reiterwechsel von Hand.
  selectRound(round: number) {
    this._roundPicked = true;
    this.round = round;
  }

  getMatches(leagueNumber: number) {
    // Andere Liga, andere Vorauswahl: Die Sperre gilt nur für die Liga, in der
    // umgeschaltet wurde.
    if (this._loadedLeagueId !== leagueNumber) {
      this._loadedLeagueId = leagueNumber;
      this._roundPicked = false;
      this.round = 0;
      this.groupCount = 0;
      this.hasFinalGames = false;
      this.hasStartedFinalGame = false;
      this.finalStanding = null;
      this.matches = [];
    }

    this.matches$ = this._leagueService.getGameSchedule(leagueNumber).pipe(
      tap((matches) => {
        this._readStructure(leagueNumber, matches);
        this._preselectRound(leagueNumber, matches);
        this._loadFinalStanding(leagueNumber, matches);
      }),
      shareReplay()
    );

    this.matches$.pipe(take(1), takeUntil(this._destroy$)).subscribe();
  }

  // Die Reiter, die es in diesem Turnier gibt. Eine Trophy, in der jede gegen
  // jede spielt, hat nur die Tabelle und zeigt gar keine Reiter (#712). Die
  // Endplatzierung erscheint, sobald ein Spiel einen Platz entscheidet und das
  // erste Platzierungsspiel angepfiffen ist (fe#714).
  get tabs(): TournamentTab[] {
    const tabs: TournamentTab[] = [];
    if (this.groupCount > 0) {
      tabs.push({ round: ROUND_GROUPS, title: this.groupRoundTitle });
    }
    if (this.hasFinalGames) {
      tabs.push({ round: ROUND_FINALS, title: 'Platzierungsspiele' });
    }
    if (this.showFinalStanding) {
      tabs.push({ round: ROUND_STANDING, title: 'Endplatzierung' });
    }
    return tabs;
  }

  get showTabs(): boolean {
    return this.tabs.length > 1;
  }

  get showFinalStanding(): boolean {
    return !!this.finalStanding?.available && this.hasStartedFinalGame;
  }

  // Eine einzelne Gruppe ist keine Gruppenphase, sondern eine Vorrunde.
  get groupRoundTitle(): string {
    return this.groupCount === 1 ? 'Vorrunde' : 'Gruppenphase';
  }

  // Überschrift der Tabelle, wenn es nur eine Gruppe gibt. Ohne
  // Platzierungsspiele ist sie der Endstand, also schlicht „Tabelle"; mit ihnen
  // die Grundlage der Platzierungsspiele. Bei mehreren Gruppen null: Dort
  // bleibt es bei „Gruppe A", „Gruppe B" …
  get singleGroupTitle(): string | null {
    if (this.groupCount !== 1) return null;
    return this.hasFinalGames ? 'Tabelle Vorrunde' : 'Tabelle';
  }

  private _readStructure(leagueNumber: number, matches: GameScheduleEntry[]) {
    if (this._loadedLeagueId !== leagueNumber) return;

    this.groupCount = new Set(
      matches.map((m) => m.group_identifier).filter((g) => !!g)
    ).size;
    this.hasFinalGames = matches.some((m) => !m.group_identifier);
    this.matches = matches;
    this.hasStartedFinalGame = matches.some(
      (m) => !m.group_identifier && m.started
    );
  }

  // Die Endplatzierung wird nur geholt, wenn ein Spiel einen Platz entscheidet.
  // Das hält Ligen ohne Platzierungsspiele frei von der Anfrage, und solange
  // die API das Feld noch nicht liefert, fragt das Frontend gar nicht erst
  // (getrennte Deploys; ein 404 erschiene sonst als Fehlermeldung).
  private _loadFinalStanding(
    leagueNumber: number,
    matches: GameScheduleEntry[]
  ) {
    if (!matches.some((m) => !m.group_identifier && !!m.decides_place)) {
      return;
    }

    this._leagueService
      .getFinalStanding(leagueNumber)
      .pipe(
        catchError(() => of(null)),
        take(1),
        takeUntil(this._destroy$)
      )
      .subscribe((standing) => {
        if (this._loadedLeagueId !== leagueNumber) return;
        this.finalStanding = standing;
        // Nach dem Turnier ist der Endstand der Grund für den Besuch. Während
        // es läuft, bleibt die Ansicht bei den laufenden Spielen.
        if (
          !this._roundPicked &&
          standing?.complete &&
          this.showFinalStanding
        ) {
          this.round = ROUND_STANDING;
        }
      });
  }

  // Läuft die Platzierungsrunde bereits, ist sie und nicht mehr die
  // Gruppenphase der Grund, weshalb jemand den Spieltag öffnet. Maßgeblich ist
  // der Anpfiff: Ein bereits beendetes Platzierungsspiel zählt mit, ein bloß
  // angesetztes nicht. Platzierungsspiele sind die Spiele ohne Gruppe
  // (group_identifier), dieselbe Abgrenzung wie in der finalRounds-Pipe.
  //
  // Die Antwort der zuvor angezeigten Liga wird verworfen: Ein Ligawechsel
  // bricht die laufende Anfrage nicht ab, und trifft die alte Antwort später
  // ein, stellte sie sonst den Reiter nach fremden Spielen ein.
  private _preselectRound(leagueNumber: number, matches: GameScheduleEntry[]) {
    if (this._roundPicked || this._loadedLeagueId !== leagueNumber) {
      return;
    }

    // Kam die vollständige Endplatzierung schon vor dem Spielplan zurück
    // (Cache), bleibt sie stehen.
    if (this.finalStanding?.complete && this.showFinalStanding) {
      this.round = ROUND_STANDING;
      return;
    }

    // Ohne Gruppenspiele gibt es nur die Platzierungsspiele, und ohne Reiter
    // käme man sonst nie dorthin.
    if (this.groupCount === 0 && this.hasFinalGames) {
      this.round = 1;
      return;
    }

    this.round = matches.some((m) => !m.group_identifier && m.started) ? 1 : 0;
  }

  ngOnDestroy(): void {
    this._destroy$.next(true);
    this._destroy$.complete();
  }

  ngOnInit(): void {
    this._leagueService.selectedLeague$
      .pipe(
        tap((league) => {
          if (league?.id) {
            this.getMatches(league.id);
          }
        }),
        takeUntil(this._destroy$)
      )
      .subscribe();
  }
}
