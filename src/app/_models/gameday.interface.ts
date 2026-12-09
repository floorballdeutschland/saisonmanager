import { Game } from './game.interface';
import { Arena } from './arena.interface';

/**
 * Phase eines Spieltags (api#1007). Gespeichert wird der Schlüssel, die API
 * beschriftet daraus die Reiter (`round` = „Runde N“ mit der Spieltagsnummer).
 * Gilt je Spieltagsnummer einer Liga: Wer sie an einem Spieltag setzt, setzt
 * sie für alle mit derselben Nummer.
 */
export const GAME_DAY_STAGES = [
  'round',
  'round_of_16',
  'quarterfinal',
  'semifinal',
  'final',
] as const;
export type GameDayStage = (typeof GAME_DAY_STAGES)[number];

export interface Gameday {
  id: number;
  number: number;
  date: string;
  arena_id: number;
  club_id: number;
  league_id: number;
  deletable: boolean;
  stage?: GameDayStage | null;
}

export interface GamedayInput {
  id?: number;
  number: number;
  date: string;
  arena_id: number;
  club_id: number;
  league_id: number;
  deletable?: boolean;
  stage?: GameDayStage | null;
}

export interface GamedayWithGames {
  id: number;
  number: number;
  date: string;
  arena_id: number;
  arena: Arena;
  club_id: number;
  league_id: number;
  stage?: GameDayStage | null;
  games: Game[];
}
