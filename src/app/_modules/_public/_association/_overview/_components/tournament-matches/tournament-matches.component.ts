import {
  Component,
  Input,
  OnDestroy,
  OnInit,
  ChangeDetectionStrategy,
} from '@angular/core';
import { LeagueService } from '@floorball/core';
import { GameScheduleEntry, League } from '@floorball/types';
import { Observable, shareReplay, Subject, take, takeUntil, tap } from 'rxjs';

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
    }

    this.matches$ = this._leagueService.getGameSchedule(leagueNumber).pipe(
      tap((matches) => {
        this._readStructure(leagueNumber, matches);
        this._preselectRound(leagueNumber, matches);
      }),
      shareReplay()
    );

    this.matches$.pipe(take(1), takeUntil(this._destroy$)).subscribe();
  }

  // Reiter braucht es nur, wenn es beides gibt: Gruppen- und
  // Platzierungsspiele. Eine Trophy, in der jede gegen jede spielt, zeigt
  // sonst einen leeren Reiter „Platzierungsspiele" (#712).
  get showTabs(): boolean {
    return this.groupCount > 0 && this.hasFinalGames;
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
