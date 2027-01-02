import { GermanStateCode } from 'src/app/_helpers/_utils/german-states';

export interface ChecklistItem {
  id: number;
  question: string;
  position: number;
}

export interface StateAssociationRelease {
  id: number;
  recipient_game_operation_id: number;
  recipient_game_operation_name: string;
}

export interface StateAssociation {
  id: number;
  name: string;
  short_name?: string;
  parent_id?: number | null;
  parent_name?: string | null;
  vsk_email?: string | null;
  sbk_email?: string | null;
  // Postfach der Schiedsrichteransetzung; erbt ohne eigenen Eintrag vom
  // uebergeordneten Verband.
  rsk_email?: string | null;
  /** Postfach für Zweitlizenz- und Tauschanträge (api#1063), leer = SBK. */
  second_license_email?: string | null;
  express_license_enabled?: boolean;
  scan_required?: boolean;
  // Bundeslaender im Zustaendigkeitsbereich, als ISO-Kuerzel (z.B. 'de-nw').
  // Nur die Administration pflegt sie: daran soll kuenftig haengen, wer einen
  // Spielort zusammenfuehren, loeschen und abschalten darf.
  states?: GermanStateCode[];
  // Der tatsaechlich greifende Bereich einschliesslich der untergeordneten
  // Verbaende. Die Vererbung laeuft hier nach unten, anders als bei allen
  // effective_*-Feldern darunter: ein uebergeordneter Spielverbund erbt den
  // Bereich seiner Kinder, statt selbst etwas einzutragen.
  effective_states?: GermanStateCode[];
  referee_license_review_enabled?: boolean;
  // Tatsaechlich greifende Werte inklusive Vererbung vom uebergeordneten
  // Verbund. Nur im Detail-Endpunkt enthalten, nicht in der Liste (short_hash),
  // deshalb optional.
  //
  // Einstellungen und Postfaecher erben unterschiedlich: Haengt ein Verbund
  // dran, kommt der ganze Block „Einstellungen" von dort (die Felder unten sind
  // dann nur noch Ueberbleibsel und werden weder angezeigt noch gesendet), die
  // Postfaecher dagegen sind ein Rueckfall und weichen einem eigenen Eintrag.
  effective_express_license_enabled?: boolean;
  effective_referee_license_review_enabled?: boolean;
  effective_scan_required?: boolean;
  effective_referee_assignment_external_enabled?: boolean;
  effective_referee_assignment_enabled?: boolean;
  effective_person_level_assignment_default?: boolean;
  effective_coach_assignment_enabled?: boolean;
  effective_course_club_confirmation_required?: boolean;
  /** Kurse im System sind fuer diesen Verband freigeschaltet (nur lesend). */
  referee_courses_enabled?: boolean;
  effective_report_form_email_enabled?: boolean;
  effective_manual_proceeding_creation?: boolean;
  effective_requested_license_playable?: boolean;
  effective_vsk_email?: string | null;
  effective_sbk_email?: string | null;
  effective_rsk_email?: string | null;
  effective_second_license_email?: string | null;
  manual_proceeding_creation?: boolean;
  // Laesst Personen mit dem Lizenzstatus „beantragt" im Spielbetrieb dieses
  // Verbands aufstellen. Der gespeicherte Schalter dieses Verbands: Die
  // Verbandsmaske liest und schreibt ihn, der geerbte Anzeigewert steht in
  // effective_requested_license_playable. Fuer die Aufstellung wird er nicht
  // hier gelesen, sondern am Spiel (Game#requested_license_playable) --
  // zustaendig ist der Verband der Liga.
  requested_license_playable?: boolean;

  // Fristen für Ligen dieses Verbands (api#1062 Teil B), vererbt im Verbund:
  // Ende der Lizenzierung ("MM-DD", leer = keine Frist).
  license_deadline?: string | null;
  effective_license_deadline?: string | null;
  /** Eigene Frist für Zweitlizenz-Anträge (MM-TT), leer = bundesweite Frist. */
  second_license_deadline?: string | null;
  effective_second_license_deadline?: string | null;
  /** Herrenligen: Zweitlizenz nur bis zu dieser Altersklasse, leer = keine Grenze. */
  second_license_men_max_class?: string | null;
  effective_second_license_men_max_class?: string | null;
  /** Tausch nur zwischen Mannschaften desselben Vereins. */
  gf_swap_within_club_only?: boolean;
  effective_gf_swap_within_club_only?: boolean;
  // Antragsschluss vor dem Spieltag ("W-HH:MM", leer = keiner) und
  // Express-Schluss ("W-HH:MM" oder "24h" Stunden vor Spielbeginn, leer = bis
  // Spielbeginn).
  license_request_cutoff?: string | null;
  effective_license_request_cutoff?: string | null;
  express_request_cutoff?: string | null;
  effective_express_request_cutoff?: string | null;

  // Doppellizenz-Kontingent (api#1063, § 6.6 / § 6.7 LZO bzw. Ordnung des
  // LV), im Verbund geerbt. Leere Grenze = keine Prüfung.
  /**
   * Verband des bundesweiten Spielbetriebs (Floorball Deutschland): Das
   * Kontingent hier gilt für die FD-Ligen, dazu kommt der gemeinsame Schalter
   * für den Zweitlizenz- und Tauschantrag.
   */
  gf_national?: boolean;
  gf_license_requests_enabled?: boolean;
  /** Nur an diesem Verband: was das eigene Konto dort ändern darf. */
  gf_quota_writable?: boolean;
  gf_switch_writable?: boolean;
  gf_quota_limit?: number | null;
  effective_gf_quota_limit?: number | null;
  gf_quota_top_limit?: number | null;
  effective_gf_quota_top_limit?: number | null;
  gf_quota_top_classes?: string[];
  effective_gf_quota_top_classes?: string[];
  gf_quota_u19_not_counted?: boolean | null;
  effective_gf_quota_u19_not_counted?: boolean | null;
  gf_quota_u19_second_allowed?: boolean | null;
  effective_gf_quota_u19_second_allowed?: boolean | null;

  // Duerfen Vereine Name, Kuerzel und Logo ihrer Mannschaften auch nach dem
  // ersten Spieltag aendern? Standard an. Vor dem ersten Spieltag duerfen sie
  // unabhaengig davon; gelesen wird der Wert am Spielbetrieb der Liga.
  team_info_editable_during_season?: boolean;
  effective_team_info_editable_during_season?: boolean;
  // Drei gestaffelte Ansetzungs-Optionen: der Hauptschalter erlaubt die
  // Ansetzung ausserhalb der SBK, referee_assignment_enabled hebt sie auf die
  // Personenebene (Rolle Ansetzer*in), die Voreinstellung markiert neue Spiele
  // gleich dafuer. Jede setzt die darueberliegende voraus.
  referee_assignment_external_enabled?: boolean;
  referee_assignment_enabled?: boolean;
  person_level_assignment_default?: boolean;
  // Unteroption des reduzierten Modus: die RSK setzt auch Coaches an.
  coach_assignment_enabled?: boolean;
  /** Schiri-Kurse: Verein bestätigt Selbstanmeldungen, bei denen er zahlt. */
  course_club_confirmation_required?: boolean;
  report_form_email_enabled?: boolean;
  logo_url?: string | null;
  banner_url?: string | null;
  banner_link_url?: string | null;
  children?: Array<
    Pick<StateAssociation, 'id' | 'name' | 'short_name' | 'logo_url'>
  >;
  checklist_items?: ChecklistItem[];
  releases?: StateAssociationRelease[];
}
