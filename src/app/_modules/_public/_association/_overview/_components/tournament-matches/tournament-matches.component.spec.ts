import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { By } from '@angular/platform-browser';
import { BehaviorSubject, Subject, of } from 'rxjs';

import { TournamentMatchesComponent } from './tournament-matches.component';
import { LeagueService } from '@floorball/core';
import { FinalStanding, GameScheduleEntry, League } from '@floorball/types';

describe('TournamentMatchesComponent', () => {
  let component: TournamentMatchesComponent;
  let fixture: ComponentFixture<TournamentMatchesComponent>;
  let selectedLeague$: BehaviorSubject<League | null>;
  let schedule: Record<number, GameScheduleEntry[]>;
  let getGameSchedule: jasmine.Spy;
  let standings: Record<number, FinalStanding>;
  let getFinalStanding: jasmine.Spy;

  const league = (id: number) => ({ id }) as League;
  const entry = (partial: Partial<GameScheduleEntry>) =>
    partial as GameScheduleEntry;

  const groupGame = (started: boolean) =>
    entry({ group_identifier: 'a', started });
  const finalGame = (started: boolean) =>
    entry({ group_identifier: null, series_title: 'Halbfinale', started });

  beforeEach(async () => {
    selectedLeague$ = new BehaviorSubject<League | null>(null);
    schedule = {};
    getGameSchedule = jasmine
      .createSpy('getGameSchedule')
      .and.callFake((id: number) => of(schedule[id] ?? []));
    standings = {};
    getFinalStanding = jasmine
      .createSpy('getFinalStanding')
      .and.callFake((id: number) => of(standings[id]));

    await TestBed.configureTestingModule({
      // Die beiden Kindkomponenten sind hier nicht deklariert; ohne dieses
      // Schema scheitert das Rendern an ihren Eingaben.
      schemas: [NO_ERRORS_SCHEMA],
      declarations: [TournamentMatchesComponent],
      providers: [
        {
          provide: LeagueService,
          useValue: { selectedLeague$, getGameSchedule, getFinalStanding },
        },
      ],
    }).compileComponents();
  });

  beforeEach(() => {
    fixture = TestBed.createComponent(TournamentMatchesComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    fixture.detectChanges();
    expect(component).toBeTruthy();
  });

  it('öffnet die Gruppenphase, solange kein Platzierungsspiel angepfiffen ist', () => {
    schedule[7] = [groupGame(true), finalGame(false)];
    selectedLeague$.next(league(7));

    fixture.detectChanges();

    expect(component.round).toBe(0);
  });

  it('öffnet die Platzierungsspiele, sobald eines davon läuft', () => {
    schedule[7] = [groupGame(true), finalGame(true)];
    selectedLeague$.next(league(7));

    fixture.detectChanges();

    expect(component.round).toBe(1);
  });

  it('zählt auch ein bereits beendetes Platzierungsspiel', () => {
    schedule[7] = [
      entry({ group_identifier: null, started: true, ended: true }),
    ];
    selectedLeague$.next(league(7));

    fixture.detectChanges();

    expect(component.round).toBe(1);
  });

  // Bewusst über den Klick im Template und nicht über selectRound(): Sonst
  // bliebe die Verdrahtung des Knopfes ungeprüft, und ein Rückbau auf
  // `round = r` fiele nicht auf, obwohl er genau diese Sperre aushebelt.
  it('behält die von Hand gewählte Ansicht, wenn dieselbe Liga erneut lädt', () => {
    schedule[7] = [groupGame(true), finalGame(true)];
    component.selectedLeague = league(7);
    selectedLeague$.next(league(7));
    fixture.detectChanges();
    expect(component.round).toBe(1);

    const groupTab = fixture.debugElement.queryAll(By.css('button'))[0];
    groupTab.nativeElement.click();
    fixture.detectChanges();
    expect(component.round).toBe(0);

    selectedLeague$.next(league(7));
    fixture.detectChanges();

    expect(component.round).toBe(0);
  });

  it('verwirft die verspätete Antwort der zuvor gezeigten Liga', () => {
    const slow = new Subject<GameScheduleEntry[]>();
    getGameSchedule.and.callFake((id: number) =>
      id === 7 ? slow.asObservable() : of(schedule[id] ?? [])
    );
    schedule[8] = [groupGame(true), finalGame(false)];

    // detectChanges zuerst: Erst dadurch laeuft ngOnInit und die Komponente
    // haengt an selectedLeague$. Vorher gesendete Ligen erreichten sie nicht,
    // der BehaviorSubject reichte nur die letzte nach.
    fixture.detectChanges();
    selectedLeague$.next(league(7));
    selectedLeague$.next(league(8));
    fixture.detectChanges();
    expect(component.round).toBe(0);

    // Liga 7 antwortet erst jetzt, angezeigt wird längst Liga 8.
    slow.next([finalGame(true)]);
    fixture.detectChanges();

    expect(component.round).toBe(0);
  });

  it('wählt bei einem Ligawechsel wieder selbst aus', () => {
    schedule[7] = [finalGame(true)];
    schedule[8] = [groupGame(true), finalGame(false)];

    selectedLeague$.next(league(7));
    fixture.detectChanges();
    component.selectRound(1);

    selectedLeague$.next(league(8));
    fixture.detectChanges();

    expect(component.round).toBe(0);
  });

  describe('Aufbau des Turniers (#712)', () => {
    const tabLabels = () =>
      fixture.debugElement
        .queryAll(By.css('button'))
        .map((b) => (b.nativeElement as HTMLElement).textContent?.trim());

    const groupTable = () =>
      fixture.debugElement.query(By.css('fb-tournament-matches-group'));

    it('zeigt bei einer Gruppe ohne Platzierungsspiele keine Reiter und die Überschrift „Tabelle"', () => {
      schedule[7] = [groupGame(true), groupGame(false)];
      component.selectedLeague = league(7);
      selectedLeague$.next(league(7));
      fixture.detectChanges();

      expect(component.showTabs).toBeFalse();
      expect(tabLabels()).toEqual([]);
      expect(component.round).toBe(0);
      expect(groupTable()).not.toBeNull();
      expect(component.singleGroupTitle).toBe('Tabelle');
    });

    it('nennt die einzige Gruppe „Vorrunde", wenn es Platzierungsspiele gibt', () => {
      schedule[7] = [groupGame(true), finalGame(false)];
      component.selectedLeague = league(7);
      selectedLeague$.next(league(7));
      fixture.detectChanges();

      expect(tabLabels()).toEqual(['Vorrunde', 'Platzierungsspiele']);
      expect(component.singleGroupTitle).toBe('Tabelle Vorrunde');
    });

    it('bleibt bei mehreren Gruppen bei „Gruppenphase" und den Gruppennamen', () => {
      schedule[7] = [
        entry({ group_identifier: 'a', started: true }),
        entry({ group_identifier: 'b', started: true }),
        finalGame(false),
      ];
      component.selectedLeague = league(7);
      selectedLeague$.next(league(7));
      fixture.detectChanges();

      expect(tabLabels()).toEqual(['Gruppenphase', 'Platzierungsspiele']);
      expect(component.singleGroupTitle).toBeNull();
    });

    it('zeigt ohne Gruppenspiele direkt die Platzierungsspiele, ohne Reiter', () => {
      schedule[7] = [finalGame(false), finalGame(false)];
      component.selectedLeague = league(7);
      selectedLeague$.next(league(7));
      fixture.detectChanges();

      expect(tabLabels()).toEqual([]);
      expect(component.round).toBe(1);
      expect(
        fixture.debugElement.query(By.css('fb-tournament-matches-final'))
      ).not.toBeNull();
    });
  });

  // Endplatzierung (fe#714, api#998)
  describe('Endplatzierung', () => {
    const placementGame = (started: boolean) =>
      entry({
        group_identifier: null,
        series_title: 'Finale',
        decides_place: 1,
        started,
      });
    const standing = (complete: boolean): FinalStanding => ({
      available: true,
      complete,
      teams_count: 2,
      places: [],
      issues: [],
    });

    it('fragt nicht, solange kein Spiel einen Platz entscheidet', () => {
      schedule[7] = [groupGame(true), finalGame(true)];
      selectedLeague$.next(league(7));

      fixture.detectChanges();

      expect(getFinalStanding).not.toHaveBeenCalled();
      expect(component.tabs.map((t) => t.title)).toEqual([
        'Vorrunde',
        'Platzierungsspiele',
      ]);
    });

    it('zeigt den Reiter erst, wenn ein Platzierungsspiel angepfiffen ist', () => {
      schedule[7] = [groupGame(true), placementGame(false)];
      standings[7] = standing(false);
      selectedLeague$.next(league(7));

      fixture.detectChanges();

      expect(component.showFinalStanding).toBe(false);
      expect(component.tabs.length).toBe(2);
    });

    it('zeigt den Reiter, wählt ihn aber nicht vor, solange nicht alles entschieden ist', () => {
      schedule[7] = [groupGame(true), placementGame(true)];
      standings[7] = standing(false);
      selectedLeague$.next(league(7));

      fixture.detectChanges();

      expect(component.tabs.map((t) => t.title)).toContain('Endplatzierung');
      expect(component.round).toBe(1);
    });

    it('wählt die Endplatzierung vor, wenn alle Plätze feststehen', () => {
      schedule[7] = [groupGame(true), placementGame(true)];
      standings[7] = standing(true);
      // Ohne Liga am Input rendert die Ansicht nichts.
      component.selectedLeague = league(7);
      selectedLeague$.next(league(7));

      fixture.detectChanges();

      expect(component.round).toBe(2);
      expect(
        fixture.debugElement.query(By.css('fb-tournament-final-standing'))
      ).not.toBeNull();
    });

    // Die Endplatzierung kommt in einer eigenen Anfrage nach dem Spielplan.
    // Hat jemand in der Zwischenzeit umgeschaltet, bleibt es dabei.
    it('übergeht eine Auswahl von Hand nicht', () => {
      const late$ = new Subject<FinalStanding>();
      getFinalStanding.and.returnValue(late$);
      schedule[7] = [groupGame(true), placementGame(true)];
      selectedLeague$.next(league(7));
      fixture.detectChanges();

      component.selectRound(0);
      late$.next(standing(true));

      expect(component.round).toBe(0);
      expect(component.showFinalStanding).toBe(true);
    });

    it('zeigt ohne Gruppenspiele Platzierungsspiele und Endplatzierung als Reiter', () => {
      schedule[7] = [placementGame(true)];
      standings[7] = standing(false);
      selectedLeague$.next(league(7));

      fixture.detectChanges();

      expect(component.tabs.map((t) => t.title)).toEqual([
        'Platzierungsspiele',
        'Endplatzierung',
      ]);
      expect(component.showTabs).toBe(true);
    });
  });
});
