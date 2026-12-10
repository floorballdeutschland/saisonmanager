import { GameScheduleEntry, GameSeriesInfo } from '@floorball/types';

/**
 * Playoff-Serien im Spielplan (fe#219, api#1010).
 *
 * Ob ein Spiel zu einer Serie gehört, entscheidet die API: Nur dann trägt es
 * `series_length` und die übrigen Serienangaben. Hier wird nur noch gruppiert
 * und beschriftet.
 */

/** Eine Serie als Block: Überschrift mit Stand, darunter ihre Spiele. */
export interface SeriesBlock {
  kind: 'series';
  key: string;
  /** Serien-Titel samt Nummer, etwa „Halbfinale 1“. */
  title: string;
  length: number;
  /** Teamnamen in der Reihenfolge von `series_team_ids`. */
  teams: [string, string];
  wins: [number, number];
  decided: boolean;
  /** Index (0/1) des Siegerteams, sonst null. */
  winnerIndex: 0 | 1 | null;
  games: GameScheduleEntry[];
}

/** Alle Spiele ohne Serie, wie bisher als Liste. */
export interface GamesBlock {
  kind: 'games';
  games: GameScheduleEntry[];
}

export type ScheduleBlock = SeriesBlock | GamesBlock;

type SeriesGame = Pick<GameScheduleEntry, 'series_title' | 'series_number'> &
  GameSeriesInfo;

/** „Halbfinale 1“ aus Titel und Nummer, oder null ohne Titel. */
export function seriesTitle(game: SeriesGame): string | null {
  const title = (game.series_title ?? '').trim();
  if (!title) {
    return null;
  }
  const number = (game.series_number ?? '').trim();
  return number ? `${title} ${number}` : title;
}

/**
 * Kurzbeschriftung eines Serienspiels für Listen ohne Gruppierung, etwa
 * „Halbfinale 1 · Spiel 2 von 3“. Null für Spiele ohne Serie.
 */
export function seriesGameLabel(game: SeriesGame): string | null {
  if (!game.series_length) {
    return null;
  }
  const title = seriesTitle(game);
  const index = game.series_game_index
    ? `Spiel ${game.series_game_index} von ${game.series_length}`
    : `Best of ${game.series_length}`;
  return title ? `${title} · ${index}` : index;
}

/** Stand „2:1“ in der Reihenfolge von `series_team_ids`, sonst null. */
export function seriesScore(game: GameSeriesInfo): string | null {
  const wins = game.series_wins;
  return game.series_length && wins?.length === 2
    ? `${wins[0]}:${wins[1]}`
    : null;
}

/**
 * Stand aus Sicht von Heim und Gast DIESES Spiels, etwa „2:1“. Für Ansichten,
 * die Heim links und Gast rechts zeigen (Spielseite): `series_wins` folgt der
 * festen Teamreihenfolge der Serie, und die kann zum Heimrecht verdreht sein.
 */
export function seriesScoreForGame(
  game: GameSeriesInfo & { home_team_id?: number | null }
): string | null {
  const wins = game.series_wins;
  const ids = game.series_team_ids;
  if (!game.series_length || wins?.length !== 2 || ids?.length !== 2) {
    return null;
  }
  return ids[0] === game.home_team_id
    ? `${wins[0]}:${wins[1]}`
    : `${wins[1]}:${wins[0]}`;
}

function seriesKey(game: GameScheduleEntry): string | null {
  if (!game.series_length || game.series_team_ids?.length !== 2) {
    return null;
  }
  const teams = [...game.series_team_ids].sort((a, b) => a - b).join('-');
  return [
    (game.series_title ?? '').trim().toLowerCase(),
    (game.series_number ?? '').trim().toLowerCase(),
    teams,
  ].join('|');
}

function teamName(games: GameScheduleEntry[], teamId: number): string {
  for (const game of games) {
    if (game.home_team_id === teamId && game.home_team_name) {
      return game.home_team_name;
    }
    if (game.guest_team_id === teamId && game.guest_team_name) {
      return game.guest_team_name;
    }
  }
  return '';
}

/**
 * Teilt einen Spielplan in Serienblöcke und einen Block der übrigen Spiele.
 * Die Serien kommen zuerst, in der Reihenfolge ihres ersten Spiels; die Spiele
 * ohne Serie folgen gesammelt am Ende. Innerhalb eines Blocks bleibt die
 * Reihenfolge des Spielplans.
 */
export function groupBySeries(games: GameScheduleEntry[]): ScheduleBlock[] {
  const blocks: ScheduleBlock[] = [];
  const seriesByKey = new Map<string, SeriesBlock>();
  const others: GameScheduleEntry[] = [];

  for (const game of games) {
    const key = seriesKey(game);
    if (!key) {
      others.push(game);
      continue;
    }

    const existing = seriesByKey.get(key);
    if (existing) {
      existing.games.push(game);
      continue;
    }

    const block: SeriesBlock = {
      kind: 'series',
      key,
      title: seriesTitle(game) ?? '',
      length: game.series_length ?? 0,
      teams: ['', ''],
      wins: [game.series_wins?.[0] ?? 0, game.series_wins?.[1] ?? 0],
      decided: !!game.series_decided,
      winnerIndex: null,
      games: [game],
    };
    seriesByKey.set(key, block);
    blocks.push(block);
  }

  if (others.length) {
    blocks.push({ kind: 'games', games: others });
  }

  for (const block of seriesByKey.values()) {
    const ids = block.games[0].series_team_ids ?? [];
    block.teams = [
      teamName(block.games, ids[0]),
      teamName(block.games, ids[1]),
    ];
    const winner = block.games[0].series_winner_team_id;
    const index = winner == null ? -1 : ids.indexOf(winner);
    block.winnerIndex = index === 0 || index === 1 ? index : null;
  }

  return blocks;
}
