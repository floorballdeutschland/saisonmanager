import { getTranslocoTestingModule } from '@floorball/core';
import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { RouterTestingModule } from '@angular/router/testing';
import { GameDayEditComponent } from './game-day-edit.component';
import { Club, GamedayInput, GamedayWithGames } from '@floorball/models';

describe('GameDayEditComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        getTranslocoTestingModule(),
        HttpClientTestingModule,
        RouterTestingModule,
      ],
      declarations: [GameDayEditComponent],
    })
      .overrideTemplate(GameDayEditComponent, '')
      .compileComponents();
  });

  it('should create', () => {
    const fixture = TestBed.createComponent(GameDayEditComponent);
    expect(fixture.componentInstance).toBeTruthy();
  });

  // api#1007: Phase je Spieltag. Leer heißt „N. Spieltag“, die Reihenfolge
  // der Auswahl folgt dem Turnierverlauf.
  describe('Phase', () => {
    it('bietet die Phasen in Turnierreihenfolge an', () => {
      const component =
        TestBed.createComponent(GameDayEditComponent).componentInstance;
      expect([...component.stages]).toEqual([
        'round',
        'round_of_16',
        'quarterfinal',
        'semifinal',
        'final',
      ]);
    });

    function withLeague(): GameDayEditComponent {
      const component =
        TestBed.createComponent(GameDayEditComponent).componentInstance;
      component.leagueGameDays = [
        { id: 1, number: 4, stage: 'round_of_16' },
        { id: 2, number: 4, stage: 'round_of_16' },
        { id: 3, number: 5, stage: null },
      ] as GamedayWithGames[];
      component.gameday = { id: 3, number: 5, stage: null } as GamedayInput;
      return component;
    }

    it('nennt die anderen Spieltage derselben Nummer, nicht sich selbst', () => {
      const component = withLeague();
      expect(component.sameNumberGameDays).toEqual([]);

      component.gameday = { id: 1, number: 4 } as GamedayInput;
      expect(component.sameNumberGameDays.map((gd) => gd.id)).toEqual([2]);
    });

    it('übernimmt beim Umnummerieren die Phase der neuen Nummer', () => {
      const component = withLeague();
      component.gameday.number = 4;
      component.onNumberChange();
      expect(component.gameday.stage).toBe('round_of_16');
    });

    it('lässt eine selbst gewählte Phase beim Umnummerieren stehen', () => {
      const component = withLeague();
      component.gameday.stage = 'quarterfinal';
      component.onStageChange();
      component.gameday.number = 4;
      component.onNumberChange();
      expect(component.gameday.stage).toBe('quarterfinal');
    });

    it('legt einen neuen Spieltag ohne Phase an', () => {
      const component =
        TestBed.createComponent(GameDayEditComponent).componentInstance;
      component.newGameday();
      expect(component.gameday.stage).toBeNull();
    });
  });

  // fe#318: Der Ausrichter wird hier zugewiesen, ein deaktivierter Verein
  // gehört also nicht in die Trefferliste. Der bereits eingetragene bleibt
  // stehen, damit ein Bestands-Spieltag seinen Verein behält.
  describe('Ausrichter-Suche', () => {
    function build(clubId: number): GameDayEditComponent {
      const component =
        TestBed.createComponent(GameDayEditComponent).componentInstance;
      component.gameday = { id: 1, club_id: clubId } as GamedayInput;
      component.allClubs = [
        { id: 1, name: 'Aktiv' } as Club,
        { id: 2, name: 'Deaktiviert', deactivated: true } as Club,
      ];
      component['_filterClubs']();
      return component;
    }

    it('bietet keine deaktivierten Vereine an', () => {
      expect(build(0).filteredClubs.map((c) => c.id)).toEqual([1]);
    });

    it('behält den bereits eingetragenen Ausrichter', () => {
      expect(build(2).filteredClubs.map((c) => c.id)).toEqual([1, 2]);
    });
  });
});
