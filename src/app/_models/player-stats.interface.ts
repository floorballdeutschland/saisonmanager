export interface PlayerStatsLeague {
  league_id: number;
  league_name: string;
  league_slug: string;
  game_operation: string;
  team_id: number;
  team_name: string;
  games: number;
  /**
   * `null` in Ligen ohne öffentliche Scorerliste (League#enable_scorer, im
   * Jugendbereich U13 und jünger per Vorgabe). Die API lässt Tore und
   * Vorlagen dort weg, Spiele und Strafminuten bleiben.
   */
  goals: number | null;
  assists: number | null;
  penalty_minutes: number;
}

export interface PlayerStatsSeason {
  season_id: number;
  season_name: string;
  leagues: PlayerStatsLeague[];
}

export interface PlayerStatsTotals {
  games: number;
  goals: number;
  assists: number;
  scorer_points: number;
  scorer_per_game: number;
  last_season: string | null;
}

export interface PlayerStats {
  // Geburtsdatum und Geschlecht liefert die öffentliche Statistik bewusst
  // nicht mehr: Der Endpunkt ist ohne Anmeldung allein mit einem X-Api-Key
  // abrufbar.
  player: {
    id: number;
    first_name: string;
    last_name: string;
    deactivated_at?: string;
  };
  seasons: PlayerStatsSeason[];
  totals: PlayerStatsTotals;
}
