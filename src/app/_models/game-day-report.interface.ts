// Zeile der SBK-Übersicht „Spieltage" (GET admin/game_days/report_overview).
// Ein Eintrag je Spiel; die Spieltagssicht gruppiert clientseitig über
// game_day_id.

export type GameReportStatus =
  | 'pregame'
  | 'ingame'
  | 'aftergame'
  | 'match_record_closed'
  | 'finalized';

export interface GameReportScan {
  uploaded_at: string;
  uploaded_by_name: string | null;
  // Nur in der SBK-Übersicht; null, wenn der Uploader keine Adresse hat.
  uploaded_by_email: string | null;
  // Abstand zum Spieltag in Tagen. null, wenn das Spieltagsdatum nicht
  // parsebar ist (Altbestand). Bewusst ohne Bewertung: eine Frist gibt es nicht.
  days_after_game_day: number | null;
  expired: boolean;
}

// Stand je Protestpartei (Admin::GameDaysController#protests_hash).
export interface GameReportProtest {
  party: string;
  label: string;
  // Noch gewählt? Ein abgewählter Protest mit Formular bleibt sichtbar.
  selected: boolean;
  // „Andere": kein Link, der Vorgang läuft manuell.
  manual: boolean;
  invited_at: string | null;
  // 0 = keine Adresse gefunden, der Link wurde nicht zugestellt.
  recipient_count: number | null;
  submitted_at: string | null;
  filename: string | null;
}

export interface GameReportFlags {
  protest: boolean;
  forfait: boolean;
  // Der Haken; kann ohne Text gesetzt sein (SBK schloss trotzdem ab). Fehlt
  // bei einer API vor api#896, dann zählt allein der Text.
  special_event?: boolean;
  special_event_string: string | null;
  // Nur Matchstrafen; Zeitstrafen (auch 5 und 10 Minuten) zählen nicht.
  severe_penalty_count: number;
  missing_audience: boolean;
  missing_signatures: boolean;
  missing_referee2: boolean;
}

export interface GameDayReportRow {
  id: number;
  game_number: string | null;
  start_time: string | null;
  game_day_id: number;
  game_day_number: number | null;
  date: string | null;
  league_id: number | null;
  league_name: string | null;
  game_operation_slug: string | null;
  arena_name: string | null;
  hosting_club_name: string | null;
  home_team: string | null;
  guest_team: string | null;
  result_string: string | null;

  game_status: GameReportStatus | null;
  record_created_at: string | null;
  record_updated_at: string | null;
  record_updated_by_name: string | null;
  match_record_closed_at: string | null;

  // Das an die SBK gerichtete Hinweisfeld aus Schritt 3 des Spielberichts.
  record_comment: string | null;

  scan_required: boolean;
  scan: GameReportScan | null;
  referee_report: {
    uploaded_at: string;
    uploaded_by_name: string | null;
    uploaded_by_email: string | null;
  } | null;
  proceeding_proposal: { id: number; status: string } | null;
  // Fehlt bei einer API vor der Protestparteien-Auswahl.
  protests?: GameReportProtest[];
  checklist_negative_count: number;
  /**
   * Die verneinten Punkte des Spieltagsberichts, jeder mit seinem Fragetext.
   * Optional, damit die Ansicht auch gegen eine ältere API läuft, die nur die
   * Anzahl kennt.
   */
  checklist_negative_items?: ChecklistNegativeItem[];
  checklist_veto_submitted_at: string | null;
  checklist_veto_negative_count: number;
  checklist_veto_negative_items?: ChecklistNegativeItem[];
  /**
   * Widersprüche von Gastmannschaften und Schiedsrichtern gegen den
   * Spieltagsbericht. Sie gelten für den ganzen Spieltag und stehen deshalb an
   * jedem seiner Spiele. Optional, damit die Ansicht auch gegen eine ältere API
   * läuft.
   */
  checklist_objection_count?: number;
  checklist_objections?: ChecklistObjection[];
  /**
   * Erledigt-Vermerk der SBK. Alles optional, damit die Ansicht auch gegen
   * eine ältere API läuft: Ohne `can_review` erscheint kein Knopf.
   * `report_changed_since_review` meldet, dass nach dem Vermerk der Bericht
   * geändert wurde oder ein neuer Einspruch einging.
   */
  can_review?: boolean;
  report_reviewed_at?: string | null;
  report_reviewed_by_name?: string | null;
  report_review_comment?: string | null;
  report_changed_since_review?: boolean;
  /**
   * Jüngster Zeitpunkt, an dem sich für die SBK etwas ergeben hat. Geht beim
   * Abhaken als `seen_until` zurück, damit die API einen Vermerk auf einer
   * veralteten Ansicht mit 409 abweisen kann.
   */
  last_change_at?: string | null;

  flags: GameReportFlags;
}

/**
 * Ein Spieltag, den eine Gastmannschaft oder ein Schiedsrichter als nicht
 * ordnungsgemäß durchgeführt gemeldet hat. `negative_items` kann leer sein:
 * Die Meldung selbst ist der Widerspruch, auch wenn kein Punkt verneint wurde.
 */
export interface ChecklistObjection {
  kind: 'team' | 'referee';
  name: string | null;
  confirmed_at: string | null;
  negative_items: ChecklistNegativeItem[];
  /** Freiwillige Anmerkung der meldenden Seite. Fehlt bei älterer API. */
  comment?: string | null;
}

/**
 * Ein verneinter Punkt des Spieltagsberichts. `question` ist leer, wenn der
 * Landesverband den Punkt nachträglich gelöscht hat -- dann gibt es keinen
 * verlässlichen Text mehr, die Verneinung selbst bleibt aber bestehen.
 */
export interface ChecklistNegativeItem {
  item_id: number;
  question: string | null;
}

export interface GameDayReportOverview {
  // true, wenn die Serverobergrenze griff und die Liste gekürzt wurde.
  truncated: boolean;
  /**
   * Alle Ligen des Zeitraums, unabhängig von der Ligaauswahl UND von der
   * Zeilendeckelung. Aus `games` ließe sich die Liste nicht ehrlich bauen: Beim
   * Deckeln fällt der älteste Bestand weg, und eine Liga, die nur dort
   * vorkommt, stünde sonst nicht einmal zur Auswahl.
   *
   * Optional, damit die Ansicht auch gegen eine ältere API läuft.
   */
  leagues?: { id: number; name?: string }[];
  games: GameDayReportRow[];
}

// Die Saison ist serverseitig fest auf die laufende gebunden und bewusst kein
// Filter: Spieltage abgeschlossener Saisons erscheinen in dieser Ansicht nicht.
export interface GameDayReportFilter {
  game_operation_id?: string;
  league_id?: string;
  date_from?: string;
  date_to?: string;
  // 'true': nur Spieltage mit mindestens einem offenen Bericht
  open_reports?: string;
}

/** Antwort von `POST`/`DELETE admin/games/:id/report_review`. */
export interface GameReportReview {
  id: number;
  report_reviewed_at: string | null;
  report_reviewed_by_name: string | null;
  report_review_comment: string | null;
  report_changed_since_review: boolean;
  last_change_at?: string | null;
}
