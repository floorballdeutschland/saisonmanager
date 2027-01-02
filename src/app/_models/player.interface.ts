import { ClubMembership } from './club-membership.interface';
import { League } from './league.interface';
import { Team } from './team.interface';

export const PLAYER_GENDERS = { M: 'männlich', W: 'weiblich', D: 'divers' };

export type GenderKey = 'M' | 'W' | 'D' | null;

export interface Player {
  // Nur in der Antragsmaske (api#760). In `other_players`: Ein Antrag für
  // diese Mannschaft reaktiviert eine durch Transfer ungültig gewordene
  // Lizenz, kostenfrei. In `current_requests`: Der laufende Antrag ist eine
  // solche Reaktivierung, der Rückzug kostet nichts.
  reactivation?: boolean;
  id: number;
  last_name: string;
  first_name: string;
  // Nullable: 292 Profile aus dem Altdaten-Import tragen kein Geburtsdatum.
  birthdate: string | null;
  gender: GenderKey;
  nation_id: number;
  // Klartextname der Nationalitaet (admin/vm/players.json, full_hash). Nur fuer
  // die Anzeige und den CSV-Export; geschrieben wird immer die nation_id.
  nation_string?: string;
  email?: string;
  club_id?: number;
  clubs?: ClubMembership[];
  licenses?: PlayerLicense[];
  security_id?: string;
  deactivated_at?: string;
  current_license_status_id?: number;
  current_license_status?: string;
  current_licenses?: PlayerCurrentLicense[];
  deactivation_reason?: string;
  /**
   * Nur in der Antwort zu einem einzelnen Profil (`admin/players/:id`): Darf
   * der angemeldete Benutzer DIESES Profil deaktivieren und reaktivieren?
   *
   * Je Profil und nicht als Rolle im Browser, weil die Freigabe an
   * Teammanager*innen am einzelnen Verein hängt
   * (`clubs.team_managers_manage_players`). Ein globales Flag zeigte einem
   * Teammanager die Knöpfe entweder in jedem Verein oder in keinem.
   *
   * Fehlt das Feld, ist die API älter als die Freigabe; dann gilt weiter das
   * Rollen-Flag `player_deactivate`.
   */
  can_deactivate?: boolean;
  /**
   * Gesetzt = der NACHname dieses Profils faellt in der oeffentlichen Anzeige
   * weg (Antrag nach Art. 17/21 DSGVO). Scorerlisten, Aufstellungen,
   * Statistikseiten und Livestream-Overlays fuehren dann nur noch den
   * Vornamen; ein Platzhalter oder eine Initiale tritt nicht an seine Stelle.
   *
   * In der Verwaltung, also auch in diesem Profil, steht weiter der volle
   * Name: Ohne ihn liesse sich dieselbe Person ein zweites Mal anlegen, und
   * Sperren wie Lizenzhistorie haengen daran.
   */
  public_last_name_hidden_at?: string | null;
  /**
   * Interner Vermerk zum Antrag, etwa dessen Aktenzeichen. Bleibt auch nach
   * einer Ruecknahme stehen, er ist der Beleg nach Art. 5 Abs. 2 DSGVO.
   */
  public_last_name_hidden_reason?: string | null;
  /**
   * Nur in der Antwort zu einem einzelnen Profil (`admin/players/:id`): Darf
   * der angemeldete Benutzer den Schalter setzen und zuruecknehmen?
   *
   * Anders als `can_deactivate` gibt es dazu kein Rollen-Flag im Browser.
   * Fehlt das Feld, ist die API aelter als die Funktion und die Maske bietet
   * sie nicht an.
   */
  can_hide_public_last_name?: boolean;
}

// Bericht des CSV-Nachtrags in der Vereinssicht (admin/vm/players/import).
//
// Die vier Toepfe ergeben zusammen `total_rows`: Jede Datenzeile landet in genau
// einem. Eine Zeile, in der ein Feld geschrieben und ein zweites uebersprungen
// wurde, zaehlt als geschrieben und traegt die Gruende der uebersprungenen
// Felder unter `skipped` am Eintrag.
export interface PlayerImportReport {
  total_rows: number;
  updated: PlayerImportUpdate[];
  skipped: PlayerImportSkip[];
  // IDs, die nicht zum Bestand dieses Vereins gehoeren.
  not_found: { row: number; id: number }[];
  invalid: PlayerImportInvalidRow[];
}

// Zeilennummer wie in der Tabellenkalkulation (Kopfzeile ist 1).
export interface PlayerImportUpdate {
  row: number;
  id: number;
  name: string;
  // Feldname → geschriebener Wert.
  fields: Record<string, string>;
  // Feldname → Grund, warum dieses Feld derselben Zeile NICHT geschrieben wurde.
  skipped: Record<string, string>;
}

export interface PlayerImportSkip {
  row: number;
  id: number;
  name: string;
  // Feldname → Grund ('already_set' | 'identical' | 'no_permission'), oder
  // { row: 'empty' } fuer eine Zeile, die nichts anzubieten hatte.
  reasons: Record<string, string>;
}

export interface PlayerImportInvalidRow {
  row: number;
  id?: number;
  name?: string;
  value: string;
  reason: string;
}

// Lizenz-Badge der VM-Spielerliste: ein Eintrag pro Liga-Lizenz der laufenden
// Saison (admin/vm/players.json), höchste Liga zuerst.
export interface PlayerCurrentLicense {
  license_status_id: number;
  license_status: string;
  league_id: number;
  league_short_name: string;
}

export interface PlayerWithLicense extends Player {
  /**
   * Nur Liga-Lizenzliste (user/leagues/:id/licenses, api#906): der 18.
   * Geburtstag, solange er höchstens ein Jahr zurückliegt, sonst `null`
   * (auch bei unbekanntem Geburtsdatum). Ersetzt dort das Geburtsdatum, das
   * die Liste nicht mehr bekommt.
   */
  adult_on?: string | null;
  /** Tauschantrag zu dieser Lizenz ist offen (api#1063). */
  gf_swap_requested?: boolean;
  /** Zweitlizenz-Antrag abgelehnt, der Lizenzantrag steht noch (api#1063). */
  gf_awaiting_correction?: boolean;
  /** In dieser Saison schon getauscht (einmal möglich, § 6.5.a LZO). */
  gf_swap_used?: boolean;
  team_license: {
    id: string;
    license: PlayerLicense;
    // Erst-/Zweitlizenz-Rolle (GF-Erwachsenenbereich). Im Team-Lizenzwesen
    // (user_team_licenses) liegt sie direkt auf team_license; in der Liga-
    // Lizenzliste zusätzlich verschachtelt unter license.gf_role.
    gf_role?: GfRole | null;
    /** Offener Zweitlizenz-Antrag zu dieser Lizenz (api#1063). */
    gf_request_id?: number | null;

    last_status: {
      created_at: string;
      created_by: number;
      license_status_id: number;
    };
    last_status_id: number;
    last_status_code: string;
    /**
     * Der Status, den die Lizenz OHNE Sperre hätte (api#605). Liegt eine
     * Sperre auf der Zeile, steht in `last_status_id` die 9 und hier der
     * Status, auf den die Lizenz nach dem Ablauf zurückfällt.
     */
    base_status_id?: number;
    /**
     * Die Sperre, die in DIESER Liga auf der Lizenz liegt -- oder leer. Eine
     * Mannschaft hängt auch an ihren Pokalligen, dieselbe Lizenz kann also in
     * der Ligaliste gesperrt und in der Pokalliste erteilt sein.
     */
    suspension?: LicenseRowSuspension | null;

    approved_at?: string;
    requested_at: string;
    // Datum der Vereins-Freigabe (genehmigter Freigabe-Antrag der Saison für
    // den Verein der Mannschaft). Leer bei allen, die keine Freigabe
    // brauchten – eine Zweitvereins-Zugehörigkeit ohne Freigabeverfahren
    // zählt bewusst nicht.
    released_at?: string | null;
    // Nur über die Overage-Regel der Liga spielberechtigt
    // (League#female_overage?, nur in der Liga-Lizenzliste gesetzt).
    female_overage?: boolean;
    // Der Expresszuschlag steht NICHT hier, sondern an der Lizenz selbst
    // (`license.express`). In der Ligaliste ist `team_license` ein Umschlag um
    // den rohen Eintrag (League#build_license_items), im Lizenzwesen des
    // Vereins ist `team_license` der rohe Eintrag selbst
    // (ClubsController#team_licenses_hash) und traegt das Feld deshalb direkt.
    express?: boolean;
    // Je Dokumentart drei Einträge: <key> (liegt vor), <key>_url (Abruf) und
    // <key>_uploaded_at (Zeitpunkt des Uploads, nur gesetzt, wenn auch eine
    // abrufbare Datei hängt).
    documents?: {
      parental_consent: boolean;
      parental_consent_url?: string | null;
      parental_consent_uploaded_at?: string | null;
      [key: string]: boolean | string | null | undefined;
    };
    // Für diesen Spieler tatsächlich erforderliche Dokumentarten-Keys
    // (Altersregeln serverseitig zum Antragsdatum aufgelöst).
    required_documents?: string[];
    /** Erst-/Zweitlizenz beim Erteilen (Ligaliste, offener Antrag, api#891). */
    gf?: GfLicenseFlags;
    /** Spielberechtigung in DIESER Liste (api#892, § 6.8). */
    playability?: LicensePlayability | null;
  };
  /** Spielberechtigung im Spiel des Aufstellungsdialogs (Kader mit game_id). */
  playability?: LicensePlayability | null;
  current_status?: {
    created_at: Date;
    created_by: number;
    license_status_id: number;
    created_by_name: string;
    license_status: string;
  };
  /**
   * Die Sperre auf dieser Lizenz -- ohne Begründung: Der Verein sieht, DASS
   * und wie lange gesperrt ist, das Warum bleibt beim Verband. Nötig, weil
   * eine Sperre auf einen Wettbewerb oder eine Liga den Lizenzstatus gar
   * nicht anfasst (api#605) und `current_status` dann „erteilt" bleibt.
   */
  suspension?: ClubLicenseSuspension | null;
  can_withdraw: boolean;
  grace_period_ends_at?: string;
  other_licenses?: PlayerOtherLicense[];
  // Für diesen Spieler tatsächlich erforderliche Dokumentarten-Keys
  // (Altersregeln serverseitig zum Antragsdatum aufgelöst).
  required_documents?: string[];
}

// Weitere aktive Lizenz eines Spielers (Kontext für die Erst-/Zweitlizenz-
// Zuordnung in der Genehmigungskarte).
export interface PlayerOtherLicense {
  license_id?: string;
  team_name: string;
  league_name?: string;
  last_status_id?: number;
  gf_adult?: boolean;
  female?: boolean;
  gf_role?: GfRole | null;
}

export type GfRole = 'erstlizenz' | 'zweitlizenz';

export interface GfRoleHistoryEntry {
  gf_role: GfRole | null;
  source: string;
  created_by: number | null;
  created_at: string;
}

export interface PlayerLicenseHistory {
  created_at: Date;
  created_by: number;
  reason?: string;
  created_by_name?: string;
  license_status_id: number;
  license_status?: string;
  // Antrag, der eine Lizenz „ungültig wg. Transfer" reaktiviert (api#760).
  reactivation?: boolean;
  /** Kostenfreie Ablehnung (License::FREE_REJECTION_KEY, Staging-Fund 22). */
  free_rejection?: boolean;
  /** Mit diesem Eintrag hat der Verband den Expresszuschlag gestrichen. */
  express_waived?: boolean;
}

export interface PlayerSearchResult {
  id: number;
  last_name: string;
  first_name: string;
  // Nullable: 292 Profile aus dem Altdaten-Import tragen kein Geburtsdatum.
  birthdate: string | null;
  gender: GenderKey;
  club_id: number | null;
  // Gesetzt, wenn der Verein das Profil aus seiner aktiven Liste genommen hat.
  // Die Suche liefert solche Profile bewusst mit: Die Deaktivierung ist eine
  // Kennzeichnung der Vereinsansicht und kein Hindernis fuer eine Aufnahme.
  deactivated_at?: string | null;
  // Darf die angemeldete Rolle dieses Profil oeffnen? Die Suche laeuft ueber den
  // gesamten Bestand, das Profil dahinter ist auf den Heimat-Spielbetrieb
  // begrenzt — ohne diese Angabe boete die Liste Links an, die mit 403 enden.
  // Steht an jedem Treffer, auch am oeffenbaren, damit `false` nicht mit einer
  // Antwort ohne das Feld verwechselt wird.
  manageable?: boolean;
  // Der zustaendige Spielbetrieb, nur an gesperrten Treffern. Fehlt aus zwei
  // Gruenden, die von hier aus nicht zu unterscheiden sind: Das Profil hat keine
  // gueltige Heimat-Zugehoerigkeit, oder sein Heimatverein gehoert zu keinem
  // Spielbetrieb. Der Hinweistext darf deshalb keine Ursache nennen.
  responsible?: string | null;
}

export interface PlayerLicense {
  id: string;
  history: PlayerLicenseHistory[];
  team_id: number;
  season_id?: number | string;
  team?: Team;
  league?: League;
  league_class_id: string;
  requested_at: string;
  // Als Expresslizenz beantragt, also mit Zuschlag nach Gebührenordnung. Gesetzt
  // beim Antrag; die Genehmigung kann den Zuschlag streichen, dann steht hier
  // `false`.
  express?: boolean;
  // Darf DIESE Lizenz gelöscht werden? Die Regel dahinter steht in der API an
  // einer Stelle (License.deletable?): laufende Saison, Status erteilt oder
  // beantragt. Sie hier nachzubauen hieße, einen Knopf anzubieten, der in ein
  // 422 läuft. Fehlt das Feld, ist die API älter, dann erscheint kein Knopf.
  delete_allowed?: boolean;
  reset_allowed?: boolean;
  // Manuelle Erst-/Zweitlizenz-Zuordnung im GF-Erwachsenenbereich.
  gf_role?: GfRole | null;
  gf_role_history?: GfRoleHistoryEntry[];
  // Darf dieses Konto die Zuordnung DIESER Lizenz setzen? Zuständig ist der
  // Verband der Liga, an der die Lizenz hängt – eine Angabe, die der flache
  // permissions-Hash nicht tragen kann, weil er keine Spielbetriebe kennt.
  // Nur von `admin/players/:id` geliefert; fehlt das Feld, entscheidet
  // gfRoleEditable() wie vor api#555 allein über die Fähigkeit.
  gf_role_editable?: boolean;
  // Mannschaft und Liga dieser Lizenz, benannt von den Lizenzlisten einer Liga
  // (League#build_license_items). Die Genehmigungskarte rendert daraus, statt je
  // Zeile `admin/teams/:id` nachzuholen – ein Abruf, der bei einer Lizenz aus
  // einem fremden Spielbetrieb mit 403 endete. Fehlt der Name, ist die
  // Mannschaft gelöscht oder die API älter als api#555.
  team_name?: string | null;
  league_name?: string | null;
  /**
   * Der Status dieser Lizenz einschließlich der Sperren, die auf ihr liegen
   * (api#723). Eine Wettbewerbs- und eine Ligasperre stehen NICHT in der
   * History: Der gespeicherte Status ist einer je Lizenz, während diese
   * Sperren nur einen Teil der Wettbewerbe treffen, in denen dieselbe Lizenz
   * gilt. Wer den Status aus der History liest, hält eine so gesperrte Lizenz
   * für spielberechtigt.
   *
   * Fehlt das Feld, ist die API älter als api#723, die Mannschaft der Lizenz
   * nicht auflösbar oder ihre History ohne Basis-Status; dann entscheidet der
   * jüngste History-Eintrag wie zuvor.
   */
  effective_status_id?: number;
  /**
   * Kopie in einer Fortführung (api#891 Abschnitt 7): ID der ursprünglichen
   * Lizenz der Hauptrunde. Kopien werden nicht abgerechnet und tragen die Rolle
   * der Quelle.
   */
  copied_from_license_id?: string | null;
  /** Erst-/Zweitlizenz-Kennzeichen der API (api#891), nur `admin/players/:id`. */
  gf?: GfLicenseFlags;
  /**
   * Ausnahme der FD-Administration (zählt nicht als Erst-/Zweitlizenz),
   * roh aus der Lizenz (Staging-Fund 28).
   */
  gf_exception?: GfLicenseException | null;
  /** Liga kostenfrei (z. B. Trophy): nichts im Verlauf ist kostenpflichtig. */
  licenses_free?: boolean;
}

export interface GfLicenseException {
  /** Fehlt in der VM-Lizenzliste für fremde Vereine. */
  reason?: string | null;
  created_at?: string | null;
  created_by?: number | null;
  until_season_id?: number | string | null;
}

/**
 * Was die API zur Erst-/Zweitlizenz einer Lizenz entscheidet (api#891). Die
 * Oberfläche rät nicht selbst, sondern folgt diesen Werten.
 */
export interface GfLicenseFlags {
  gf_league_competition: boolean;
  /** Beim Erteilen ist eine Rolle Pflicht (zweite Ligalizenz ohne Kombination). */
  gf_role_required: boolean;
  /** Eine Rolle darf gewählt werden (Pflicht oder Lizenz in einer Kombination). */
  gf_role_allowed: boolean;
  /** Rolle in der bestehenden Kombination; eine andere Wahl ist ein Tausch. */
  gf_pair_role?: GfRole | null;
  gf_pair_id?: number | null;
  gf_swap_count?: number;
  gf_swap_limit?: number;
  gf_swap_end?: string | null;
  /** Zuständiger Spielbetrieb der Kombination (§ 6.4). */
  gf_authority?: string | null;
  gf_authority_reason?: string | null;
  gf_authority_permitted?: boolean | null;
  gf_may_swap?: boolean;
  /** Warum nicht getauscht werden darf; null, wenn gf_may_swap (Staging-Fund 1). */
  gf_swap_blocked_reason?: string | null;
  /** Tausch durch die SBK nur mit Eingangsdatum des Formulars (api#1062 Teil B). */
  gf_swap_form_required?: boolean;
  /** Zweitlizenz- und Tauschantrag im SM eingeschaltet (api#1063). */
  gf_requests_enabled?: boolean;
  /** Kostenfrei ablehnen: Admin immer, SBK nur bei vollem Kontingent (api#1063). */
  gf_free_rejection_allowed?: boolean;
  /** Rolle aus dem offenen Zweitlizenz-Antrag (api#1063). */
  gf_requested_role?: GfRole | null;
  /** Offener Zweitlizenz-Antrag zu dieser Lizenz (api#1063). */
  gf_request?: {
    id: number;
    number?: string;
    /** Abgelehnt, der Lizenzantrag steht noch (api#1063). */
    awaiting_correction?: boolean;
    kind: 'second_license' | 'swap';
    status: string;
    status_label: string;
    requested_role: GfRole | null;
    consents: {
      id: number;
      label: string;
      status: string;
      effective_status?: string;
    }[];
  } | null;
  /** Korrektur (api#1061), nur für SBK und Admin. */
  gf_correction?: GfCorrectionStatus | null;
  /** Verlauf der Kombinationen im Wettbewerb, jüngster zuerst (api#1061). */
  gf_events?: GfPairEvent[];
}

/** Ob und bis wann die Zuordnung korrigiert werden kann (api#1061). */
export interface GfCorrectionStatus {
  allowed: boolean;
  deadline?: string | null;
  next_game?: { date: string | null; team_name: string | null } | null;
  blocked_reason?: 'authority' | 'game' | 'deadline' | 'used' | null;
  blocked_at?: string | null;
  game?: {
    id: number;
    game_number?: string | null;
    date?: string | null;
    home?: string | null;
    guest?: string | null;
  } | null;
  authority?: string | null;
  /** Fertiger Hinweistext der API. */
  message: string;
}

export interface GfPairEvent {
  entry_id: string;
  kind:
    | 'assign'
    | 'swap'
    | 'restore'
    | 'correction'
    | 'reclassify'
    | 'dissolve';
  at?: string;
  reason?: string;
  by?: string;
  game_operation?: string;
  erst_license_id?: string;
  zweit_license_id?: string;
  reclassified_as?: string;
  reclassified_reason?: string;
  reclassified_at?: string;
  reclassified_by?: string;
  reclassified_entry_id?: string;
  /** Tausch per Antrag; game_operation ist dann null (Staging-Fund 24). */
  via_request?: boolean;
  /** Kurznamen der SBKs, die dem Tausch zugestimmt haben. */
  request_game_operations?: string[];
}

/**
 * Spielberechtigung je Liga bzw. Spiel (api#892, § 6.8). Der Lizenzstatus
 * bleibt; dieser Hinweis sagt, dass die Person hier nicht eingesetzt werden
 * darf.
 */
export interface LicensePlayability {
  code:
    | 'cup_second_license'
    | 'cup_license_elsewhere'
    | 'same_league'
    | 'section_6_8'
    | string;
  message: string;
  team_id?: number | null;
  /** Nur im Spielsekretariat: Liga der Überschrift. */
  league_id?: number;
}

/**
 * Geltungsbereich einer Sperre (api#604).
 *
 * `all` sperrt den Spieler und blockiert jeden Lizenzantrag, `competition`
 * eine Altersklasse samt Feldgröße in den gewählten Wettbewerbsgruppen,
 * `league` genau eine Liga, `team` eine einzelne Team-Lizenz.
 */
export type SuspensionScopeKind = 'all' | 'competition' | 'league' | 'team';

/** Wettbewerbsgruppen, auf die sich eine Wettbewerbssperre bezieht. */
export type CompetitionGroup = 'liga' | 'pokal' | 'meisterschaft';

export interface PlayerSuspension {
  id: number;
  player_id: number;
  team_id: number | null;
  team_name?: string | null;
  kind: 'application_block' | 'license_suspension';
  scope_kind: SuspensionScopeKind;
  /** Geltungsbereich im Klartext, von der API formuliert. */
  scope_summary: string;
  league_id?: number | null;
  league_name?: string | null;
  season_id?: string | null;
  age_group?: string | null;
  field_size?: string | null;
  competition_groups: CompetitionGroup[];
  /**
   * Spielbetriebs-Grenze der Sperre. `null` heißt „alle Spielbetriebe" und darf
   * nur die Bundesadministration setzen (PlayerSuspension#competition_covers?).
   */
  game_operation_id?: number | null;
  /** Dauer in Spielen; leer bei einer Datumssperre. */
  games_total?: number | null;
  games_served: number;
  remaining_games?: number | null;
  valid_from: string;
  /** Leer bei einer Sperre über Spiele ohne zusätzliche Obergrenze. */
  valid_until?: string | null;
  reason?: string | null;
  active: boolean;
  lifted_at?: string | null;
  affected_licenses_count: number;
  created_at: string;
}

/**
 * Die Sperre, die auf einer Lizenzzeile liegt (api#605).
 *
 * Knapper als PlayerSuspension: Die Lizenzliste zeigt damit den Grund und den
 * Geltungsbereich und kann die Sperre aufheben, ohne das Spielerprofil zu
 * öffnen.
 */
/** Sperre auf einer Lizenzzeile der Vereinsansicht (ohne Begründung). */
export interface ClubLicenseSuspension {
  scope_summary: string;
  valid_until?: string | null;
  games_total?: number | null;
  remaining_games?: number | null;
}

export interface LicenseRowSuspension {
  id: number;
  scope_kind: SuspensionScopeKind;
  scope_summary: string;
  valid_from: string;
  valid_until?: string | null;
  games_total?: number | null;
  games_served: number;
  remaining_games?: number | null;
  reason?: string | null;
}
