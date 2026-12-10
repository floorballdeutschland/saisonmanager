import { GameScheduleEntry } from '@floorball/types';
import {
  groupBySeries,
  seriesGameLabel,
  seriesScoreForGame,
  seriesTitle,
} from './game-series';

function game(
  id: number,
  extra: Partial<GameScheduleEntry> = {}
): GameScheduleEntry {
  return {
    game_id: id,
    home_team_id: 1,
    home_team_name: 'A',
    guest_team_id: 2,
    guest_team_name: 'B',
    ...extra,
  } as GameScheduleEntry;
}

function seriesGame(
  id: number,
  extra: Partial<GameScheduleEntry> = {}
): GameScheduleEntry {
  return game(id, {
    series_title: 'Halbfinale',
    series_number: '1',
    series_length: 3,
    series_team_ids: [1, 2],
    series_wins: [2, 0],
    series_decided: true,
    series_winner_team_id: 1,
    ...extra,
  });
}

describe('game-series', () => {
  it('stellt die Serien voran und sammelt die übrigen Spiele in einem Block', () => {
    const blocks = groupBySeries([
      game(10, { home_team_id: 7, guest_team_id: 8 }),
      seriesGame(1, { series_game_index: 1 }),
      seriesGame(2, {
        series_game_index: 2,
        home_team_id: 2,
        home_team_name: 'B',
        guest_team_id: 1,
        guest_team_name: 'A',
      }),
      game(11, { home_team_id: 7, guest_team_id: 9 }),
      seriesGame(3, { series_game_index: 3, series_game_obsolete: true }),
    ]);

    expect(blocks.map((b) => b.kind)).toEqual(['series', 'games']);
    expect(blocks[1].games.map((g) => g.game_id)).toEqual([10, 11]);
    const series = blocks[0];
    if (series.kind !== 'series') {
      throw new Error('Serienblock erwartet');
    }
    expect(series.games.map((g) => g.game_id)).toEqual([1, 2, 3]);
    expect(series.title).toBe('Halbfinale 1');
    expect(series.teams).toEqual(['A', 'B']);
    expect(series.wins).toEqual([2, 0]);
    expect(series.winnerIndex).toBe(0);
    expect(series.decided).toBeTrue();
  });

  it('trennt parallele Serien nach Nummer', () => {
    const blocks = groupBySeries([
      seriesGame(1),
      seriesGame(2, {
        series_number: '2',
        home_team_id: 3,
        guest_team_id: 4,
        series_team_ids: [3, 4],
      }),
      seriesGame(3),
    ]);

    expect(blocks.length).toBe(2);
    expect(blocks.every((b) => b.kind === 'series')).toBeTrue();
    expect(blocks[0].games.length).toBe(2);
  });

  it('lässt Spiele ohne Serienangaben der API ungruppiert', () => {
    const blocks = groupBySeries([
      game(1, { series_title: 'Finale' }),
      game(2, { series_title: 'Finale' }),
    ]);

    expect(blocks).toEqual([
      { kind: 'games', games: [jasmine.anything(), jasmine.anything()] },
    ] as never);
  });

  it('beschriftet Titel und Spiel', () => {
    expect(seriesTitle(seriesGame(1))).toBe('Halbfinale 1');
    expect(seriesTitle(game(1))).toBeNull();
    expect(seriesGameLabel(seriesGame(1, { series_game_index: 2 }))).toBe(
      'Halbfinale 1 · Spiel 2 von 3'
    );
    expect(seriesGameLabel(game(1))).toBeNull();
  });

  it('dreht den Stand für die Spielseite nach Heimrecht', () => {
    expect(seriesScoreForGame(seriesGame(1, { series_wins: [2, 1] }))).toBe(
      '2:1'
    );
    expect(
      seriesScoreForGame(
        seriesGame(2, {
          series_wins: [2, 1],
          home_team_id: 2,
          guest_team_id: 1,
        })
      )
    ).toBe('1:2');
  });
});
