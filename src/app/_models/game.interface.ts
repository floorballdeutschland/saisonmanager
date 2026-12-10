// Die Fragen des Spieltagsberichts gehören dem Landesverband, der Typ steht
// deshalb bei ihm.
import { ChecklistItem } from './state-association.interface';

export interface GameEventLegacy {
  row: number;
  time: string;
  period: number;
  home_goals: number;
  guest_goals: number;
  home_assist: number;
  home_number: number;
  penalty_id: string;
  penalty_code_id: string;
  guest_number?: number;
  guest_assist?: number;
}

export type AwardDefinitions = 'mvp';

export type StartingPlayerPosition =
  | 'forward1'
  | 'goal'
  | 'forward2'
  | 'center'
  | 'defender1'
  | 'defender2';

export interface GameEvent {
  event_id: number;
  event_type: string;
  event_team: string;
  period: number;
  time: string;
  home_goals?: number;
  guest_goals?: number;
  number?: number;
  assist?: number;
  goal_type?: string;
  goal_type_string?: string;
  // Markiertes technisches Tor, auch wenn goal_type wegen 2000 „not_assigned“
  // lautet (api#857). Fehlt sonst.
  technical_goal?: boolean;
  penalty_type?: string;
  penalty_type_string?: string;
  penalty_reason?: number;
  penalty_reason_string?: string;
  // raw IDs for edit pre-fill
  penalty_id?: number;
  penalty_code_id?: number;
}

export interface GamePlayerEntry {
  player_id: number;
  goalkeeper: boolean;
  position?: string;
  player_name: string;
  trikot_number: number;
  player_firstname: string;
  captain?: boolean;
  gender?: string;
  youth?: boolean;
}

export interface GamePlayers {
  home?: GamePlayerEntry[];
  guest?: GamePlayerEntry[];
}

export interface AddLineupPlayerResponse {
  players: GamePlayerEntry[];
  warning: string | null;
}

export interface CopyLineupSkippedEntry {
  player_id: number | null;
  player_firstname: string | null;
  player_name: string | null;
  trikot_number: number;
  reason: string;
}

/**
 * Antwort von `lineup/:side/copy_from_last_game`. `source_game` ist null, wenn
 * die Mannschaft in dieser Saison noch kein früheres Spiel mit Aufstellung hat;
 * dann ist auch nichts übernommen worden.
 */
export interface CopyLineupResponse {
  players: GamePlayerEntry[];
  added_count: number;
  skipped: CopyLineupSkippedEntry[];
  warnings: string[];
  source_game: {
    id: number;
    game_number: string | null;
    date: string | null;
  } | null;
}

export interface StartingPlayer {
  position: string;
  team: string;
  player_id: number;
  player_firstname: string;
  player_name: string;
  trikot_number: number;
}

export interface AwardPlayer {
  award: AwardDefinitions;
  position: string;
  team: string;
  player_id: number;
  player_firstname: string;
  player_name: string;
  trikot_number: number;
}

// Betreuer, wie sie der öffentliche Spielabruf ausgibt: nur belegte Plätze,
// ohne die Unterschrift. `slot` ist der Betreuerplatz im Spielbericht (1 bis
// 5), keine Trikotnummer; Strafen gegen Betreuer tragen ihn im Ereignis als
// 2000 + slot, weil dort das Feld mit den Trikotnummern geteilt wird.
// Altdaten liefern nur `name`, `first_name` und `last_name` sind dann leer.
export interface GameCoach {
  slot: number;
  first_name: string;
  last_name: string;
  name: string;
}

export interface GameResult {
  home_goals: number;
  guest_goals: number;
  home_goals_period: number[];
  guest_goals_period: number[];
  overtime: boolean;
  postfix: {
    long: string;
    short: string;
  };
  forfait: boolean;
}

export interface Referee {
  license_id: string;
  first_name: string;
  last_name: string;
}

/**
 * Stand einer Playoff-Serie (Best-of-n), von der API beim Lesen berechnet
 * (api#1010). Nur an Spielen einer Serie gesetzt: Playoff-Liga, gleicher
 * Serien-Titel und gleiche Nummer, dieselben zwei Teams, ungerade Zahl ab 3.
 */
export interface GameSeriesInfo {
  series_length?: number;
  /** Das wievielte Spiel der Serie, ab 1. */
  series_game_index?: number;
  /** Die beiden Teams in fester Reihenfolge (wie im ersten Serienspiel). */
  series_team_ids?: number[];
  /** Siege je Team, in der Reihenfolge von `series_team_ids`. */
  series_wins?: number[];
  series_decided?: boolean;
  series_winner_team_id?: number | null;
  /** Die Serie ist entschieden, dieses Spiel findet nicht mehr statt. */
  series_game_obsolete?: boolean;
}

export interface Game extends GameSeriesInfo {
  id: number;
  game_number: string;
  game_status: string;
  ingame_status: string;
  start_time: string;
  date: Date;
  // Für Vorgänge, die am Spieltag hängen und nicht am einzelnen Spiel, etwa
  // den Zugang zu den Livestream-Overlays.
  //
  // Optional, weil Frontend und API getrennt ausgerollt werden: Zwischen einem
  // Frontend-Deploy und dem passenden API-Deploy liefert der Spielabruf das
  // Feld noch nicht. Die Oberfläche blendet den Overlay-Abschnitt dann aus,
  // statt mit einem toten Knopf dazustehen.
  game_day_id?: number;
  audience: number;
  home_team_id: number;
  home_team_name: string;
  guest_team_name: string;
  // Kürzel der Mannschaft, sonst das des Vereins, sonst der Mannschaftsname —
  // in jedem der drei Fälle auf acht Zeichen gekappt (Team::SHORT_NAME_MAX).
  //
  // Optional, weil Frontend und API getrennt ausgerollt werden, und dauerhaft
  // leer, solange die Mannschaft noch nicht feststeht: home_team und
  // guest_team sind nullable, etwa in einer noch unausgelosten Pokalpaarung.
  home_team_short_name?: string;
  guest_team_short_name?: string;
  home_team_logo: string;
  home_team_small_logo: string;
  guest_team_id: number;
  guest_team_logo: string;
  guest_team_small_logo: string;
  events_legacy: GameEventLegacy[];
  events: GameEvent[];
  players: GamePlayers;
  starting_players: {
    home: StartingPlayer[];
    guest: StartingPlayer[];
  };
  awards: {
    home: AwardPlayer[];
    guest: AwardPlayer[];
  };
  // Optional, weil Frontend und API getrennt ausgerollt werden, und leer für
  // Spiele vergangener Saisons (dort bleiben die Betreuer intern).
  home_coaches?: GameCoach[];
  guest_coaches?: GameCoach[];
  started: boolean;
  ended: boolean;
  result_string: string;
  result: GameResult;
  league_id: number;
  league_name: string;
  league_short_name: string;
  game_operation_id: number;
  game_operation_name: string;
  game_operation_short_name: string;
  game_operation_slug?: string;
  scan_required: boolean;
  // Laesst der Landesverband der Liga Personen mit dem Lizenzstatus
  // „beantragt" aufstellen? Entscheidet, wen der Kader-Dialog anbietet.
  //
  // Optional, weil Frontend und API getrennt ausgerollt werden: Zwischen einem
  // Frontend-Deploy und dem passenden API-Deploy fehlt das Feld, und der
  // Kader-Dialog filtert dann wie bisher allein auf „erteilt".
  requested_license_playable?: boolean;
  // Hoechstzahl Spieler je Mannschaft (Grossfeld 20, Kleinfeld 14), api#784.
  // Fehlt oder ist null bei Ligen ohne Feldgroesse und vor dem API-Deploy:
  // dann zeigt die Kadermaske keinen Zaehler und sperrt nichts.
  max_lineup_players?: number | null;
  arena: number;
  arena_name: string;
  arena_address: string;
  arena_short: string;
  hosting_club?: string;
  referees: Referee[];
  // Ist Platz 1 des Gespanns belegt? Der Spielstart verlangt ihn (die API weist
  // sonst mit 422 ab), Platz 2 bleibt optional.
  //
  // Nicht aus `referees` ableitbar, obwohl es danach aussieht: Ein geleertes Feld
  // speichert den Platzhalter "0 , ", auf den die Regex in Game#referees passt --
  // er erscheint dort als vollwertiger Eintrag mit Lizenz "0" und leerem Namen.
  // `referees.length` und `referees[0]` melden dann einen Schiedsrichter, den es
  // nicht gibt.
  //
  // Optional, weil Frontend und API getrennt ausgerollt werden: Zwischen einem
  // Frontend-Deploy und dem passenden API-Deploy fehlt das Feld. Das Gate in
  // Schritt 2 lässt dann wie früher durch und die API entscheidet allein.
  referee1_present?: boolean;
  nominated_referees: string;
  // Markierung „wird personenscharf angesetzt". Nur in der Verwaltungsansicht
  // (meta_hash) enthalten; die oeffentliche Ausgabe leitet daraus einen Hinweis
  // in nominated_referees ab, statt das Flag mitzuliefern.
  person_level_assignment?: boolean;
  period_titles: PeriodTitles[];
  current_period_title: PeriodTitles;
  live_stream_link?: string | null;
  vod_link?: string | null;
  // Tabletmodus (fe#344, api#816): `tablet_capture` ist wahr, sobald für das
  // Spiel ein Schuss am Tablet erfasst wurde. Nur dann zeigt die Spielseite den
  // Reiter „Ausführliche Statistik“. `tablet_shots_complete` bestätigt das
  // Sekretariat beim Abschluss, `null` heißt: nicht beantwortet.
  //
  // Optional, weil Frontend und API getrennt ausgerollt werden.
  tablet_capture?: boolean;
  tablet_shots_complete?: boolean | null;
  permission?: string[];
  forfait?: number;
  // Von der SBK festgesetztes Ergebnis einer kampflosen Wertung, und daneben
  // die Liga-Vorgabe, die ohne Festsetzung greift. Nur in der
  // Verwaltungsansicht (meta_hash) enthalten.
  //
  // Optional, weil Frontend und API getrennt ausgerollt werden: Zwischen einem
  // Frontend-Deploy und dem passenden API-Deploy fehlen die Felder noch.
  forfait_home_goals?: number | null;
  forfait_guest_goals?: number | null;
  forfait_default_goals?: number | null;
  notice_type?: string;
  notice_string?: string;
  special_event_string?: string;

  group_identifier?: string | null;
  series_title?: string | null;
  series_number?: string | null;
  // Platzierungsspiel: Platz des Siegers, der Verlierer erhält den nächsten
  // (api#998). Optional, weil Frontend und API getrennt ausgerollt werden.
  decides_place?: number | null;

  home_team_filling_rule?: string | null;
  home_team_filling_title?: string | null;
  home_team_filling_parameter?: number | null;
  guest_team_filling_rule?: string | null;
  guest_team_filling_title?: string | null;
  guest_team_filling_parameter?: number | null;

  checklist_active?: boolean;
  checklist_items?: ChecklistItem[];
  checklist_answers?: ChecklistAnswer[];

  post_submission_edited?: boolean;
  record_updated_at?: string;
  record_updated_by_name?: string;
}

export interface PeriodTitles {
  period: number;
  short_title: string;
  title: string;
  status_id: string;
  running: boolean;
  can_end_game: boolean;
  optional: boolean;
}

export interface GameInput {
  id?: number;
  forfait?: number;
  game_day_id: number;
  game_number: string;
  start_time: string;
  nominated_referee_string: string;
  person_level_assignment: boolean;
  notice_type?: string | null;
  notice_string?: string | null;
  home_team_id: number;
  guest_team_id: number;

  group_identifier?: string | null;
  series_title?: string | null;
  series_number?: string | null;
  decides_place?: number | null;

  home_team_filling_rule?: string | null;
  home_team_filling_parameter?: number | null;
  guest_team_filling_rule?: string | null;
  guest_team_filling_parameter?: number | null;
}

export interface GameStatusOption {
  key: string;
  title: string;
  description: string;
  confirm?: boolean;
  confirmationTitle?: string;
  confirmationContent?: string;
  confirmationButton?: string;
}

export interface GameScan {
  filename: string;
  content_type: string;
  byte_size: number;
  uploaded_at: string;
  uploaded_by_name: string | null;
  expires_at: string;
  url: string;
}

/**
 * Die Antwort der Spielleitung auf eine Frage des Spieltagsberichts. `question` steht
 * bewusst mit in der Antwort: Der Landesverband darf seine Fragen jederzeit
 * umformulieren oder löschen, und ein gespeicherter Spielbericht soll später
 * noch zeigen, was tatsächlich gefragt wurde.
 */
export interface ChecklistAnswer {
  item_id: number;
  question: string;
  answer: boolean;
}
