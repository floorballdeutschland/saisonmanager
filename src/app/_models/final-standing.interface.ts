/**
 * Endplatzierung eines Turniers aus den Platzierungsspielen
 * (`GET leagues/:id/final_standing`, api#998).
 */
export interface FinalStanding {
  /** false, solange kein Spiel „entscheidet Platz" trägt. */
  available: boolean;
  /** Alle Plätze stehen endgültig fest, ohne Widerspruch. */
  complete: boolean;
  teams_count: number;
  places: FinalStandingPlace[];
  /** Hinweise für Admin/SBK (Widersprüche, gemeinsam vergebene Plätze). */
  issues: FinalStandingIssue[];
}

export interface FinalStandingPlace {
  place_from: number;
  place_to: number;
  /** „3." oder „5.–6." */
  place_label: string;
  /** null bei einem offenen Platz. */
  team_id: number | null;
  team_name?: string;
  team_logo?: string;
  team_logo_small?: string;
  /** Spiel steht aus, Bereich vorläufig geteilt. */
  provisional: boolean;
  /** Protest gegen das entscheidende Spiel. */
  under_reserve: boolean;
  source: FinalStandingSource | null;
}

export type FinalStandingSource =
  | {
      kind: 'game';
      game_id: number;
      game_number: string;
      title: string;
      result_string: string | null;
    }
  | {
      kind: 'group';
      group_name: string;
      position: number;
    };

export interface FinalStandingIssue {
  level: 'info' | 'error';
  message: string;
}
