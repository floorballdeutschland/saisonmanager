import { Team } from './team.interface';
import { LeagueQualification } from './league-qualification.interface';
import { CompetitionGroup } from './player.interface';

/**
 * Wettbewerbstyp einer Liga, wie ihn die API in `league_type` liefert (für
 * neue Ligen identisch mit `league_modus`, für Altligen aus
 * `league_category_id` abgeleitet).
 *
 * `playoff` ist der jüngste Wert (api#603): Playoffs und Playdowns sind
 * Ausscheidungswettbewerbe wie der Pokal, aber die Fortsetzung einer
 * bestehenden Liga und kein eigener Wettbewerb.
 */
export type LeagueType = 'league' | 'cup' | 'playoff' | 'champ';

export interface League {
  id: number;
  game_operation_id: number;
  game_operation_name: string;
  game_operation_short_name?: string;
  game_operation_slug?: string;
  league_category_id: string;
  league_class_id: string;
  league_system_id: string;
  name: string;
  female: boolean;
  age_group?: string;
  enable_scorer: boolean;
  short_name: string;
  season_id: string;
  order_key: string;
  league_type: LeagueType;

  legacy_league: boolean;
  field_size: string;
  /**
   * Eigene Feldgröße, sonst die der Hauptrunde (`league_id_preround`); null,
   * wenn beides fehlt (api#839).
   */
  effective_field_size?: string | null;
  league_modus: string;
  /**
   * Wettbewerbsgruppe (api#603): `liga` (Liga und Playoffs), `pokal`,
   * `meisterschaft`. Der Geltungsbereich einer Spielersperre steht darauf.
   */
  competition_group?: CompetitionGroup;
  league_id_preseason?: number;
  /** Erste Vorrunden-Liga; führend ist `league_ids_preround` (api, mehrere Vorrunden). */
  league_id_preround?: number | null;
  /** Alle Vorrunden-Ligen, aus denen die Tabelle übernimmt (z. B. Staffel A und B). */
  league_ids_preround?: number[];
  /**
   * Gruppe in der Navigation (api#1012, fe#724), z. B. „1. FBL Herren“ oder
   * „Trophys“. Reine Darstellung, unabhängig vom Modus; null = ungruppiert.
   */
  league_group_id?: number | null;
  league_group_name?: string | null;
  /**
   * Bezeichnung innerhalb der Gruppe, z. B. „Staffel Nord/West“ (fe#724). Nur
   * für die Navigation; leer = aus dem Namen abgeleitet (shortLabelInGroup).
   */
  group_label?: string | null;
  has_preround: boolean;
  preround_point_modus?: string | null;
  /**
   * Was aus den Vorrunden übernommen wird: nur Punkte (Vorgabe, auch bei
   * leer), Punkte und Tore, oder die komplette Bilanz.
   */
  preround_transfer_scope?: PreroundTransferScope | null;
  /** Art der Fortführung (api#1065); null = keine Fortführung. */
  continuation_type?: ContinuationType | null;
  /**
   * Liga-Kennung (api#891): Staffeln derselben Liga tragen dieselbe Kennung
   * (2. FBL Nord/West und Süd/Ost); leer = eigene Liga. Pflegen Admin und SBK FD.
   */
  division_key?: string | null;
  /**
   * Relegation / Meisterschaft nach § 6.8 LZO (api#891): die betroffenen
   * Ligen. Wer dort mit Erstlizenz spielt, ist hier mit Zweitlizenz nicht
   * spielberechtigt. Leer = keine Einschränkung.
   */
  gf_6_8_league_ids?: number[];
  preround_scorer_modus?: string;
  league_id_direct_encounters?: number;

  deadline?: string;
  before_deadline?: boolean;
  /**
   * Mindestalter in Jahren, das am Tag der Lizenzbeantragung gegen das
   * Geburtsdatum gerechnet wird und ab dem Geburtstag greift. Zweite Regel
   * neben dem festen Stichtag (deadline), beide muessen erfuellt sein.
   * null/undefined = keine Untergrenze.
   */
  minimum_age?: number | null;
  /**
   * Overage-Regel: Spielerinnen duerfen so viele Jahre aelter sein, als der
   * Stichtag "geboren ab" erlaubt. Nur zusammen mit before_deadline = false
   * und gesetztem Stichtag. null/undefined = keine Ausnahme.
   */
  female_overage_years?: number | null;
  /**
   * Altersklasse (api#1064): Ab der Startsaison übernimmt die Liga die Grenzen
   * ihrer Altersklasse (`age_limits_from_class`). Abweichen nur als Ausnahme
   * mit Begründung.
   */
  age_limit_override?: boolean;
  age_limit_override_reason?: string | null;
  age_limits_from_class?: boolean;
  age_class_limits?: {
    key: string;
    text: string;
    deadline: string | null;
    before_deadline: boolean;
    female_overage_years: number | null;
  } | null;
  age_limit_deviation?: boolean;
  parental_consent_required: boolean;
  referee_feedback_enabled?: boolean;

  table_modus: string;
  direct_comparison: boolean;
  /**
   * Endplatzierung im Modus „Meisterschaft" (api#998): Wertung von Teams ohne
   * Platzierungsspiel bei gleichem Gruppenplatz. `shared` = geteilter Platz,
   * `compare` = Vergleich über die Gruppentabellen. Optional, weil Frontend
   * und API getrennt ausgerollt werden.
   */
  final_standing_tiebreak?: 'shared' | 'compare';
  periods: number;
  period_length: number;
  overtime_length: number;
  /**
   * Angenommene Spieldauer inkl. Puffer in Minuten für die Hallenkonflikt-
   * Warnung und die Länge der Kalendertermine. null = Vorgabe: die allgemeine
   * Einstellung, sonst 120 Minuten bei mehr als 2 Abschnitten und 60 bei 2
   * (League#effective_game_duration_minutes in der API).
   */
  game_duration_minutes?: number | null;
  /**
   * Lizenzen dieser Liga kostenfrei (api#1005), etwa bei Auswahlturnieren.
   * Kommt nur für bundesweite Admins aus der Verwaltungsliste
   * (admin/leagues.json); die öffentliche Liga-Antwort enthält es nicht.
   */
  license_fee_exempt?: boolean;

  game_day_numbers: number[];
  game_day_titles: Array<{ game_day_number: number; title: string }>;
  similar_leagues?: League[];
  required_documents?: string[];
  qualifications?: LeagueQualification[];
  banner_url?: string | null;
  banner_link_url?: string | null;
  // Erkennungszeichen der Liga. `logo_source` sagt, woher es stammt: Bei
  // `state_association` hat die Liga kein eigenes und es steht das Logo des
  // Landesverbands da.
  logo_url?: string | null;
  logo_source?: 'league' | 'state_association' | null;
}

export interface LeagueWithTeams extends League {
  teams: Team[];
}

export type PreroundTransferScope = 'points' | 'goals' | 'full';

/** Ligagruppe eines Spielbetriebs (api#1012), wie die Verwaltung sie pflegt. */
export interface LeagueGroup {
  id: number;
  game_operation_id: number;
  name: string;
  /** Ligen aller Saisons in dieser Gruppe. */
  league_count: number;
}

/** Art der Fortführung einer Liga (api#1065). */
export type ContinuationType =
  | 'playoff'
  | 'placement'
  | 'relegation'
  | 'league_championship'
  | 'dm'
  | 'trophy';

export const CONTINUATION_TYPES: ContinuationType[] = [
  'playoff',
  'placement',
  'relegation',
  'league_championship',
  'dm',
  'trophy',
];

/** Arten, die Quellligen verlangen (wie League::CONTINUATION_TYPES_WITH_SOURCES). */
export const CONTINUATION_TYPES_WITH_SOURCES: ContinuationType[] = [
  'playoff',
  'placement',
  'relegation',
  'league_championship',
];

/** Eine Mannschaft der Fortführung (GET admin/leagues/:id/continuation_teams). */
export interface ContinuationTeamRow {
  team_id: number;
  name: string;
  club_id: number;
  form: 'same_team' | 'mapped' | 'unmapped' | 'no_preround' | 'new_team';
  preround_team_id: number | null;
  preround_team_name: string | null;
  preround_league_id: number | null;
  proposal_team_id: number | null;
  proposal_team_name: string | null;
  /**
   * Die zugeordnete Vorrundenmannschaft spielt selbst in einer Fortführung
   * ohne gespeicherte Zuordnung: Die Kette endet dort (api#1079).
   */
  chain_gap?: boolean;
}

/**
 * Zuordnung je eigener Mannschaft: Vorrundenteam, `null` (keine) oder
 * `'new'` (ausdrücklich neu, ohne Vorrunde; api#1079).
 */
export type ContinuationMapping = number | 'new' | null;

export interface ContinuationTeams {
  continuation_type: ContinuationType | null;
  preround_league_ids: number[];
  teams: ContinuationTeamRow[];
  choices: {
    team_id: number;
    name: string;
    club_id: number;
    league_id: number;
  }[];
}

/** Antwort des Kopier-Knopfs (api#1065): kopiert wird nur an zugeordnete Mannschaften. */
export interface CopyPreroundResult {
  copied: number;
  unmapped?: { team_id: number; name: string }[];
  same_team?: number;
}
