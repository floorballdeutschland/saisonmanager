import { LeagueType } from './league.interface';
import { LicenseRowSuspension } from './player.interface';

export interface AdminLicenseEntry {
  player_id: number;
  player_last_name: string;
  player_first_name: string;
  player_birthdate: string;
  player_gender: 'M' | 'W' | 'D' | null;
  club_id: number | null;
  club_name: string | null;
  team_id: number;
  team_name: string;
  league_id: number;
  league_name: string;
  field_size: string;
  female: boolean;
  age_group: string | null;
  league_category_id: string | null;
  league_category_name: string | null;
  league_class_id: string | null;
  league_class_name: string | null;
  league_type: LeagueType | null;
  league_modus: string | null;
  game_operation_id: number | null;
  game_operation_name: string | null;
  season_id: number | string | null;
  license_id: string;
  // Lizenzen dieses Spielers in der angezeigten Saison, ueber alle Verbaende
  // hinweg gezaehlt (api#713): erteilte und noch offen beantragte. Eine
  // erteilte oder offen beantragte Lizenz steht in genau einer der beiden
  // Zahlen; ein abgelehnter oder zurueckgezogener Antrag in keiner. Fehlen die
  // Felder, ist die API aelter als das Frontend -- dann zeigt die Spalte einen
  // Strich und nicht 0.
  licenses_approved_season?: number;
  licenses_requested_season?: number;
  // Haupt-/Zusatzlizenz (automatisch bestimmt, reine Anzeige). null bei einer
  // Lizenz, die keine Spielberechtigung ist (abgelehnt, zurueckgezogen): Dort
  // waere jedes der beiden Etiketten eine Aussage, die nicht zutrifft.
  // 'copy': Kopie in einer Fortführung (api#891), zählt weder als Haupt- noch
  // als Zusatzlizenz und wird nicht abgerechnet.
  license_type: 'primary' | 'secondary' | 'copy' | null;
  /** Kopie: ID der ursprünglichen Lizenz der Hauptrunde (api#891). */
  copied_from_license_id?: string | null;
  // Manuelle Erst-/Zweitlizenz-Zuordnung im GF-Erwachsenenbereich
  // (Spielberechtigung, z. B. FD-Pokal). null = nicht zugeordnet.
  gf_role: 'erstlizenz' | 'zweitlizenz' | null;
  license_status_id: number;
  license_status: string;
  // Der Status ohne Sperre und die Sperre selbst (api#605). Bis dahin
  // verschwand eine gesperrte Lizenz ganz aus der Übersicht.
  base_status_id?: number;
  base_status?: string | null;
  suspension?: LicenseRowSuspension | null;
  express: boolean;
  // Antrag nach Transfer und Freigabe zurück auf dieselbe Mannschaft: derselbe
  // Lizenzeintrag wie vor dem Transfer, keine neue Gebühr (api#760).
  reactivation?: boolean;
  // Von einem Admin kostenfrei abgelehnt: keine Lizenzgebühr, kein
  // Expresszuschlag (dann ist `express` schon false).
  free_rejection?: boolean;
  /** Grund der Ausnahme der FD-Administration (Staging-Fund 28). */
  gf_exception_reason?: string | null;
  requested_at: string | null;
  approved_at: string | null;
  // Letzte Statusänderung der Zeile: wann, wer, warum (api#787). Für eine
  // gelöschte oder transferungültige Lizenz die einzige Auskunft, warum sie
  // nicht mehr gilt. Ältere API-Stände liefern die Felder nicht.
  status_changed_at?: string | null;
  status_changed_by_id?: number | null;
  status_changed_by_name?: string | null;
  status_reason?: string | null;
  valid_until: string | null;
  required_documents: string[];
  // Je Dokumentart drei Einträge: <key> (liegt vor), <key>_url (Abruf) und
  // <key>_uploaded_at (Zeitpunkt des Uploads, nur gesetzt, wenn auch eine
  // abrufbare Datei hängt).
  documents: {
    parental_consent: boolean;
    parental_consent_url?: string | null;
    parental_consent_uploaded_at?: string | null;
    [key: string]: boolean | string | null | undefined;
  } | null;
}
