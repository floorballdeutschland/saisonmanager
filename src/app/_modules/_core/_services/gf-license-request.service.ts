import { Injectable } from '@angular/core';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from 'src/environments/environment';

// Zweitlizenz- und Tauschantrag im SM, Kontingent je Spielbetrieb (api#1063).

export type GfRole = 'erstlizenz' | 'zweitlizenz';

/** Sorgerechts-Angabe bei Minderjährigen (api#1087). */
export type GfCustody = 'sole' | 'joint_together' | 'joint_apart';

/** Angaben der Sorgeberechtigten auf der Link-Seite (api#1087). */
export interface GfConsentSigner {
  signer_name?: string;
  custody?: GfCustody;
  second_name?: string;
  second_email?: string;
}

/** Unterschriebenes Formular (Notweg ohne Mail-Adresse, api#1087). */
export interface GfConsentFormUpload {
  file: File;
  signerName: string;
  custody?: GfCustody;
  secondName?: string;
}

/** Angaben für die Druckansicht des Formulars (api#1087). */
export interface GfConsentFormTeam {
  id?: number;
  name: string | null;
  club_name?: string | null;
  league_id?: number;
  league_name: string | null;
  game_operation_name?: string | null;
}

export interface GfConsentFormData {
  id: number;
  number: string;
  kind: 'second_license' | 'swap';
  female: boolean;
  season_name: string | null;
  player: { id: number; name: string; birthdate: string | null };
  minor: boolean;
  requested_role: GfRole | null;
  team: GfConsentFormTeam;
  existing_team: GfConsentFormTeam;
  open: boolean;
}

/** Zustimmung der Person: Adresse oder ausdrücklich das Formular (api#1087). */
export interface GfPersonParams {
  email?: string;
  consentForm?: boolean;
}

export function gfPersonBody(person?: GfPersonParams): Record<string, unknown> {
  if (person?.consentForm) return { gf_person_consent_form: true };
  return person?.email ? { gf_person_email: person.email } : {};
}

export interface GfLicenseConsent {
  id: number;
  // second_guardian: zweite sorgeberechtigte Person bei getrennt Lebenden.
  party:
    | 'person'
    | 'second_guardian'
    | 'home_club'
    | 'other_club'
    | 'game_operation';
  label: string;
  club_id: number | null;
  game_operation_id: number | null;
  status: 'pending' | 'given' | 'refused';
  /**
   * Status für die Anzeige (Staging-Fund 14): `void` („entfällt“), wenn der
   * Antrag beendet ist und diese Zustimmung noch ausstand; sonst = status.
   */
  effective_status?: 'pending' | 'given' | 'refused' | 'void';
  status_label?: string;
  via: 'link' | 'sm' | 'upload' | null;
  decided_at: string | null;
  reason: string | null;
  email_present: boolean;
  document: boolean;
  last_sent_at?: string | null;
  last_sent_to?: string | null;
  /** Nur Admin/SBK: Adresse der Person geändert (wann, durch wen). */
  email_changed_at?: string | null;
  email_changed_by_name?: string | null;
  /** Nur Admin/SBK: Die Adresse der Person gehört zu einem VM-/TM-Konto eines beteiligten Vereins. */
  club_account_address?: boolean;
  /** Nur Admin/SBK: minderjährig, aber es ist die Adresse der Person selbst. */
  player_address?: boolean;
  /** Antragstellender Verein: von der Mail auf das Formular umstellen. */
  may_use_form?: boolean;
  may_decide?: boolean;
  /** Admin-Liste: Zustimmung eines Vereins, die der Admin für ihn entscheidet. */
  may_decide_club?: boolean;
  may_upload?: boolean;
  // Vereinsliste: neu senden an eine neue Adresse (nur Zustimmung der Person);
  // SBK-Liste: erneut senden (Admin, erteilende SBK).
  may_resend?: boolean;
  may_download?: boolean;
  /** Wer unterschrieben hat; nur in den Antragslisten (api#1087). */
  signer_name?: string | null;
  second_signer_name?: string | null;
  /** Sorgeberechtigte haben unterschrieben, für alle Beteiligten sichtbar. */
  signed_by_guardian?: boolean;
  /** Nur für den Kreis, der das Formular sieht. */
  custody?: GfCustody | null;
  /** Fassung des Formulars, auf die sich Bestätigen/Zurückweisen bezieht. */
  document_uploaded_at?: string | null;
  /** Hochgeladenes Formular: liegt der SBK vor, zurückgewiesen, bestätigt. */
  document_status?: 'pending' | 'rejected' | 'accepted' | null;
  document_reject_reason?: string | null;
  /** Spielbetrieb, dessen SBK das hochgeladene Formular bestätigt. */
  form_reviewer?: string | null;
  may_print_form?: boolean;
  may_review_form?: boolean;
  /** Tausch: Formular bestätigen und zugleich als SBK zustimmen. */
  may_accept_with_swap?: boolean;
  /** Nur mit may_upload: Sorgerechts-Angabe nötig. */
  person_minor?: boolean;
}

export interface GfLicenseRequest {
  id: number;
  /** Antragsnummer, z. B. „ZLA-0042“. */
  number?: string;
  kind: 'second_license' | 'swap';
  status: string;
  status_label: string;
  player_id: number;
  player_name: string;
  season_id: string;
  female: boolean;
  license_id: string | null;
  team_id: number | null;
  team_name: string | null;
  league_name: string | null;
  existing_license_id: string | null;
  existing_team_id: number | null;
  existing_team_name: string | null;
  existing_league_name: string | null;
  requested_role: GfRole | null;
  created_at: string | null;
  decided_at: string | null;
  decision_reason: string | null;
  /**
   * Wer entschieden hat, als Stelle (Nachtest-Fund 35): „FD-Administration“,
   * „SBK <Spielbetrieb>“ oder beim Rückzug der Verein; null ohne Person.
   */
  decided_by_label?: string | null;
  /** Name der entscheidenden Person, nur in der Liste für SBK und Admin. */
  decided_by_name?: string | null;
  consents: GfLicenseConsent[];
  may_withdraw?: boolean;
  may_close?: boolean;
  /** Kostenfrei ablehnen: Admin immer, SBK nur bei vollem Kontingent. */
  free_rejection_allowed?: boolean;
  /** Antrag noch offen (Staging-Fund 14); fehlt bei älterer API. */
  open?: boolean;
  /** Liga der neuen Lizenz, Weg in die Lizenzverwaltung (Staging-Fund 15). */
  league_id?: number | null;
}

/**
 * `admin/gf_license_requests?envelope=true` (Staging-Funde 6/12): immer 200,
 * die Abschnitte richten sich nach `sbk`/`admin` statt nach den
 * zwischengespeicherten Rechten. Für den Admin tragen die Einträge zusätzlich
 * die Vereins-Flags (may_withdraw, may_upload, may_download).
 */
export interface GfLicenseRequestEnvelope {
  sbk: boolean;
  admin: boolean;
  requests: GfLicenseRequest[];
}

/** Eine bestimmte Saison der Antragslisten (Staging-Fund 31); leer = wie bisher. */
export type GfRequestSeasonFilter = number | string | null | undefined;

export interface GfSecondLicenseCheck {
  second_license: boolean;
  existing?: {
    license_id: string;
    team_id: number | null;
    team_name: string | null;
    league_name: string | null;
    status_id: number;
    status: string;
  };
  blocked?: string[];
  consents?: string[];
  deadline?: string | null;
  /** Admin darf die Sperren mit Begründung übergehen (gf_override_reason). */
  override_allowed?: boolean;
  /** Erneut beantragen: An der Lizenz hängt schon ein Antrag, es entsteht kein neuer. */
  request_exists?: boolean;
  /** Erneut beantragen ohne früheren Antrag: Rolle der Lizenz nötig (api#1077). */
  role_required?: boolean;
  /** Für die Person ist eine Adresse hinterlegt (Staging-Fund 3). */
  person_email_on_file?: boolean;
  /** Dritte GF-Lizenz: gesperrt, keine Übersteuerung (Staging-Fund 27). */
  third_license?: boolean;
  /** Offene Anträge je Team mit Kontingent (Hinweis, keine Sperre). */
  open_requests?: {
    team_name: string;
    open: number;
    used: number;
    limit: number;
  }[];
}

export interface GfQuotaSummary {
  team_id: number | null;
  /** false: kein Recht am Team oder kein GF-Ligateam, Box ausblenden. */
  may_view?: boolean;
  team_name?: string;
  rules: {
    limit: number | null;
    top_limit: number | null;
    top_classes: string[];
    u19_not_counted: boolean;
    u19_second_allowed: boolean;
    source: 'fd' | 'lv';
  } | null;
  limit?: number | null;
  used?: number;
  free?: number | null;
  top_limit?: number | null;
  top_used?: number;
  top_label?: string;
  /** Offene Zweitlizenz-Anträge; zählen erst mit der Erteilung. */
  open_requests?: number;
  persons?: GfQuotaPerson[];
  /** Nicht gezählte Doppellizenzen, z. B. U19-Spielberechtigte (Staging-Fund 19). */
  not_counted?: GfQuotaNotCounted[];
}

export interface GfQuotaPerson {
  player_id: number;
  name: string;
  other_team_name: string | null;
  top: boolean;
  /** Rolle der Lizenz in diesem Team (Staging-Fund 18). */
  role_here?: GfRole | null;
  other_role?: GfRole | null;
  other_team_id?: number | null;
  other_league_name?: string | null;
  /** Kurzname des Spielbetriebs der anderen Lizenz. */
  other_game_operation?: string | null;
}

export interface GfQuotaNotCounted {
  player_id: number;
  name: string;
  other_team_name: string | null;
  other_league_name?: string | null;
  other_game_operation?: string | null;
  reason: 'u19' | string;
}

export interface GfRequestSettings {
  gf_license_requests_enabled: boolean;
  gf_quota_limit: number | null;
  gf_quota_top_limit: number | null;
  gf_quota_top_classes: string[];
  gf_quota_u19_not_counted: boolean;
  gf_quota_u19_second_allowed: boolean;
}

export interface GfConsentPreview {
  kind: 'second_license' | 'swap';
  kind_label: string;
  player_name: string;
  competition: string;
  team_name: string | null;
  league_name: string | null;
  existing_team_name: string | null;
  existing_league_name: string | null;
  requested_role: GfRole | null;
  open: boolean;
  /** Minderjährig: Name und Sorgerecht sind Pflicht (api#1087). */
  minor?: boolean;
  second_guardian?: boolean;
  signer_name?: string | null;
}

@Injectable({ providedIn: 'root' })
export class GfLicenseRequestService {
  private readonly api = environment.apiURL;

  constructor(private http: HttpClient) {}

  secondLicenseCheck(
    playerId: number,
    teamId: number,
    licenseId?: string
  ): Observable<GfSecondLicenseCheck> {
    const params: Record<string, string> = { team_id: String(teamId) };
    if (licenseId) params['license_id'] = licenseId;
    return this.http.get<GfSecondLicenseCheck>(
      `${this.api}user/players/${playerId}/gf_second_license_check.json`,
      { params }
    );
  }

  userRequests(
    all = false,
    seasonId?: GfRequestSeasonFilter
  ): Observable<GfLicenseRequest[]> {
    return this.http.get<GfLicenseRequest[]>(
      `${this.api}user/gf_license_requests.json`,
      { params: this._listParams(all, seasonId) }
    );
  }

  adminRequests(
    all = false,
    seasonId?: GfRequestSeasonFilter
  ): Observable<GfLicenseRequest[]> {
    return this.http.get<GfLicenseRequest[]>(
      `${this.api}admin/gf_license_requests.json`,
      { params: this._listParams(all, seasonId) }
    );
  }

  /**
   * SBK-/Admin-Liste samt Rollen (Staging-Funde 6/12). Eine ältere API kennt
   * `envelope` nicht und liefert die blanke Liste; das löst der Aufrufer auf.
   */
  adminRequestsEnvelope(
    all = false,
    seasonId?: GfRequestSeasonFilter
  ): Observable<GfLicenseRequestEnvelope | GfLicenseRequest[]> {
    return this.http.get<GfLicenseRequestEnvelope | GfLicenseRequest[]>(
      `${this.api}admin/gf_license_requests.json`,
      { params: { ...this._listParams(all, seasonId), envelope: 'true' } }
    );
  }

  private _listParams(
    all: boolean,
    seasonId?: GfRequestSeasonFilter
  ): Record<string, string> {
    const params: Record<string, string> = {};
    if (all) params['all'] = 'true';
    if (seasonId != null && seasonId !== '')
      params['season_id'] = String(seasonId);
    return params;
  }

  /** Ist für den Tauschantrag eine Adresse der Person hinterlegt? */
  swapCheck(
    playerId: number,
    licenseId: string,
    teamId: number
  ): Observable<{ person_email_on_file?: boolean }> {
    return this.http.get<{ person_email_on_file?: boolean }>(
      `${this.api}user/players/${playerId}/gf_swap_check.json`,
      { params: { license_id: licenseId, team_id: String(teamId) } }
    );
  }

  createSwap(
    playerId: number,
    licenseId: string,
    teamId: number,
    person?: GfPersonParams
  ): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_requests/swap.json`,
      {
        player_id: playerId,
        license_id: licenseId,
        team_id: teamId,
        ...gfPersonBody(person),
      }
    );
  }

  withdraw(requestId: number): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_requests/${requestId}/withdraw.json`,
      {}
    );
  }

  decideClubConsent(
    consentId: number,
    given: boolean,
    reason?: string
  ): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_consents/${consentId}/decide.json`,
      { given, reason }
    );
  }

  /** Hochgeladene Zustimmung der Person (Verein, SBK, Admin). */
  consentDocument(consentId: number): Observable<HttpResponse<Blob>> {
    return this.http.get(
      `${this.api}user/gf_license_consents/${consentId}/document`,
      { responseType: 'blob', observe: 'response' }
    );
  }

  /** Antragstellender Verein: Anfrage an die Person an eine neue Adresse. */
  /** Ohne Adresse an die hinterlegte, sonst an die neue. */
  resendPersonConsent(
    consentId: number,
    email?: string
  ): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_consents/${consentId}/resend.json`,
      email ? { email } : {}
    );
  }

  /** Von der Mail auf das Formular umstellen; der alte Link gilt nicht mehr. */
  useConsentForm(consentId: number): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_consents/${consentId}/use_form.json`,
      {}
    );
  }

  uploadPersonConsent(
    consentId: number,
    upload: GfConsentFormUpload
  ): Observable<GfLicenseRequest> {
    const form = new FormData();
    form.append('file', upload.file);
    form.append('signer_name', upload.signerName);
    if (upload.custody) form.append('custody', upload.custody);
    if (upload.secondName) form.append('second_name', upload.secondName);
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_consents/${consentId}/upload.json`,
      form
    );
  }

  /** Angaben für die Druckansicht des Formulars (api#1087). */
  consentForm(requestId: number): Observable<GfConsentFormData> {
    return this.http.get<GfConsentFormData>(
      `${this.api}user/gf_license_requests/${requestId}/form.json`
    );
  }

  /** Hochgeladenes Formular bestätigen oder mit Grund zurückweisen (api#1087). */
  reviewForm(
    consentId: number,
    accept: boolean,
    documentUploadedAt: string | null | undefined,
    reason?: string,
    withSwap = false
  ): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}admin/gf_license_consents/${consentId}/review_form.json`,
      {
        accept,
        document_uploaded_at: documentUploadedAt ?? null,
        ...(reason ? { reason } : {}),
        ...(withSwap ? { with_swap: true } : {}),
      }
    );
  }

  decideSbkConsent(
    consentId: number,
    given: boolean,
    reason?: string,
    freeOfCharge = false
  ): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}admin/gf_license_consents/${consentId}/decide.json`,
      { given, reason, ...(freeOfCharge ? { free_of_charge: true } : {}) }
    );
  }

  close(
    requestId: number,
    reason: string,
    freeOfCharge = false
  ): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}admin/gf_license_requests/${requestId}/close.json`,
      { reason, ...(freeOfCharge ? { free_of_charge: true } : {}) }
    );
  }

  /** Anfrage erneut senden, wahlweise an eine andere Adresse (Admin, erteilende SBK). */
  resend(consentId: number, email?: string): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}admin/gf_license_consents/${consentId}/resend.json`,
      email ? { email } : {}
    );
  }

  teamQuota(teamId: number): Observable<GfQuotaSummary> {
    return this.http.get<GfQuotaSummary>(
      `${this.api}user/teams/${teamId}/gf_quota.json`
    );
  }

  getSettings(): Observable<GfRequestSettings> {
    return this.http.get<GfRequestSettings>(
      `${this.api}admin/settings/gf_requests.json`
    );
  }

  updateSettings(
    settings: Partial<GfRequestSettings>
  ): Observable<GfRequestSettings> {
    return this.http.put<GfRequestSettings>(
      `${this.api}admin/settings/gf_requests.json`,
      settings
    );
  }

  /**
   * Vorschau per POST (Review 23.12.2026): Das Token steht nicht in der
   * Adresse und damit nicht in Server-Logs.
   */
  consentPreview(token: string): Observable<GfConsentPreview> {
    return this.http.post<GfConsentPreview>(
      `${this.api}public/gf_consent/view.json`,
      { token }
    );
  }

  consentDecide(
    token: string,
    decision: 'approve' | 'reject',
    details: GfConsentSigner & { reason?: string } = {}
  ): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>(
      `${this.api}public/gf_consent.json`,
      { token, decision, ...details }
    );
  }
}
