import { Injectable } from '@angular/core';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from 'src/environments/environment';

// Zweitlizenz- und Tauschantrag im SM, Kontingent je Spielbetrieb (api#1063).

export type GfRole = 'erstlizenz' | 'zweitlizenz';

export interface GfLicenseConsent {
  id: number;
  party: 'person' | 'home_club' | 'other_club' | 'game_operation';
  label: string;
  club_id: number | null;
  game_operation_id: number | null;
  status: 'pending' | 'given' | 'refused';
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
  may_decide?: boolean;
  may_upload?: boolean;
  // Vereinsliste: neu senden an eine neue Adresse (nur Zustimmung der Person);
  // SBK-Liste: erneut senden (Admin, erteilende SBK).
  may_resend?: boolean;
  may_download?: boolean;
}

export interface GfLicenseRequest {
  id: number;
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
  consents: GfLicenseConsent[];
  may_withdraw?: boolean;
  may_close?: boolean;
  /** Kostenfrei ablehnen: Admin immer, SBK nur bei vollem Kontingent. */
  free_rejection_allowed?: boolean;
}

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
  persons?: {
    player_id: number;
    name: string;
    other_team_name: string | null;
    top: boolean;
  }[];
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

  userRequests(all = false): Observable<GfLicenseRequest[]> {
    return this.http.get<GfLicenseRequest[]>(
      `${this.api}user/gf_license_requests.json`,
      { params: all ? { all: 'true' } : {} }
    );
  }

  adminRequests(all = false): Observable<GfLicenseRequest[]> {
    return this.http.get<GfLicenseRequest[]>(
      `${this.api}admin/gf_license_requests.json`,
      { params: all ? { all: 'true' } : {} }
    );
  }

  createSwap(
    playerId: number,
    licenseId: string,
    teamId: number
  ): Observable<GfLicenseRequest> {
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_requests/swap.json`,
      { player_id: playerId, license_id: licenseId, team_id: teamId }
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

  uploadPersonConsent(
    consentId: number,
    file: File
  ): Observable<GfLicenseRequest> {
    const form = new FormData();
    form.append('file', file);
    return this.http.post<GfLicenseRequest>(
      `${this.api}user/gf_license_consents/${consentId}/upload.json`,
      form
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
    decision: 'approve' | 'reject'
  ): Observable<{ success: boolean }> {
    return this.http.post<{ success: boolean }>(
      `${this.api}public/gf_consent.json`,
      { token, decision }
    );
  }
}
