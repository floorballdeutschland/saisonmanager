import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
  RouterModule,
} from '@angular/router';
import { AssociationService, PlayerService } from '@floorball/core';
import { GameOperation, PlayerStats } from '@floorball/types';
import { UikitCommonModule } from '@floorball/uikit/common';
import { BehaviorSubject, of } from 'rxjs';
import { PlayerStatsComponent } from './player-stats.component';

describe('PlayerStatsComponent', () => {
  let fixture: ComponentFixture<PlayerStatsComponent>;
  let associations$: BehaviorSubject<GameOperation[]>;

  // Wie auf Prod: Der Pfad folgt nicht aus dem Kurznamen.
  const prodLike = [
    { id: 1, short_name: 'FD', path: 'fd' },
    { id: 2, short_name: 'SBK Ost', path: 'ost' },
    { id: 3, short_name: 'FLV-SH', path: 'flvsh' },
  ] as GameOperation[];

  beforeEach(() => {
    associations$ = new BehaviorSubject(prodLike);
    TestBed.configureTestingModule({
      declarations: [PlayerStatsComponent],
      providers: [
        provideRouter([]),
        { provide: AssociationService, useValue: { associations$ } },
        { provide: PlayerService, useValue: { getPlayerStats: () => of() } },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({})) },
        },
      ],
    });
    fixture = TestBed.createComponent(PlayerStatsComponent);
    fixture.detectChanges();
  });

  it('löst den Verbandspfad über den Kurznamen aus init.json auf', () => {
    const component = fixture.componentInstance;

    expect(component.associationPath('SBK Ost')).toBe('ost');
    expect(component.associationPath('FLV-SH')).toBe('flvsh');
    expect(component.associationPath('FD')).toBe('fd');
  });

  it('fällt bei unbekanntem Kurznamen auf die Kleinschreibung zurück', () => {
    expect(fixture.componentInstance.associationPath('Neu')).toBe('neu');
  });

  // Der Kurzname ist in der API nicht eindeutig validiert.
  it('rät bei mehrdeutigem Kurznamen nicht', () => {
    associations$.next([
      ...prodLike,
      { id: 4, short_name: 'SBK Ost', path: 'ost2' } as GameOperation,
    ]);

    expect(fixture.componentInstance.associationPath('SBK Ost')).toBe(
      'sbk ost'
    );
  });
});

// Ligen ohne öffentliche Scorerliste (U13 und jünger) liefert die API ohne
// Tore und Vorlagen (`null`). Ohne eigene Darstellung stünde dort eine leere
// Zelle und als Punkte `null + null`, also 0.
describe('PlayerStatsComponent ohne öffentliche Scorerliste', () => {
  const league = (
    id: number,
    goals: number | null,
    assists: number | null
  ) => ({
    league_id: id,
    league_name: `Liga ${id}`,
    league_slug: `${id}-liga`,
    game_operation: 'FD',
    team_id: id,
    team_name: `Team ${id}`,
    games: 3,
    goals,
    assists,
    penalty_minutes: 2,
  });

  function render(stats: PlayerStats): HTMLElement {
    TestBed.configureTestingModule({
      declarations: [PlayerStatsComponent],
      imports: [UikitCommonModule, RouterModule],
      providers: [
        provideRouter([]),
        {
          provide: AssociationService,
          useValue: { associations$: new BehaviorSubject([]) },
        },
        {
          provide: PlayerService,
          useValue: { getPlayerStats: () => of(stats) },
        },
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ playerId: '7' })) },
        },
      ],
    });
    const fixture = TestBed.createComponent(PlayerStatsComponent);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  function stats(leagues: ReturnType<typeof league>[]): PlayerStats {
    return {
      player: { id: 7, first_name: 'Max', last_name: 'Muster' },
      seasons: [{ season_id: 18, season_name: '2026/2027', leagues }],
      totals: {
        games: 6,
        goals: 4,
        assists: 1,
        scorer_points: 5,
        scorer_per_game: 1.67,
        last_season: '2026/2027',
      },
    } as PlayerStats;
  }

  const rowTexts = (el: HTMLElement, selector: string) =>
    Array.from(el.querySelectorAll(selector)).map((row) =>
      Array.from(row.querySelectorAll('td')).map((td) =>
        (td.textContent ?? '').trim()
      )
    );

  it('zeigt in der Ligazeile einen Strich statt Toren, Vorlagen und Punkten', () => {
    const el = render(stats([league(1, 4, 1), league(2, null, null)]));

    const [withScorer, withoutScorer] = rowTexts(el, 'tbody tr');
    expect(withScorer.slice(2)).toEqual(['3', '4', '1', '5', "2'"]);
    expect(withoutScorer.slice(2)).toEqual(['3', '–', "2'"]);

    // Die Saisonsumme zählt nur die Liga mit Scorerliste.
    const [total] = rowTexts(el, 'tfoot tr');
    expect(total.slice(1)).toEqual(['6', '4', '1', '5', "4'"]);
  });

  const tiles = (el: HTMLElement) =>
    Array.from(el.querySelectorAll('.text-2xl.font-bold')).map((tile) =>
      (tile.textContent ?? '').trim()
    );

  it('zeigt in der Saisonsumme und den Kacheln einen Strich, wenn keine Liga Scorer hat', () => {
    // So liefert die API diesen Fall: Summen 0, Schnitt 0.
    const data = stats([league(1, null, null), league(2, null, null)]);
    data.totals = {
      ...data.totals,
      goals: 0,
      assists: 0,
      scorer_points: 0,
      scorer_per_game: 0,
    };
    const el = render(data);

    const [total] = rowTexts(el, 'tfoot tr');
    expect(total.slice(1)).toEqual(['6', '–', "4'"]);
    expect(tiles(el)).toEqual(['6', '–', '–', '–']);
  });

  it('zeigt in den Kacheln die Summen, sobald eine Liga Scorer hat', () => {
    const el = render(stats([league(1, 4, 1), league(2, null, null)]));

    expect(tiles(el)).toEqual(['6', '4', '1', '1.67']);
  });
});
