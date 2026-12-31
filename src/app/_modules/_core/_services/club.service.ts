import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { environment } from 'src/environments/environment';
import {
  Club,
  ClubManagerList,
  ClubLicenseSummary,
  ClubWithTeams,
  LicenseHash,
  StateAssociationWithClubs,
  Team,
} from '@floorball/types';

/**
 * Antwort auf den Lizenzantrag. Ist dabei ein Zweitlizenz-Antrag entstanden,
 * nennt die API ihn samt Zustimmungen (Staging-Fund 3), damit die Seite die
 * Zustimmung der Person gleich hochladen kann.
 */
export interface LicenseRequestResponse {
  success: boolean;
  gf_license_request?: {
    id: number;
    consents: { id: number; party: string; status: string }[];
  };
}

@Injectable({
  providedIn: 'root',
})
export class ClubService {
  constructor(private http: HttpClient) {}

  //
  // admin routes
  //
  public getAdminClubs(includeDeactivated = false) {
    const path =
      environment.apiURL +
      'admin/clubs.json' +
      (includeDeactivated ? '?include_deactivated=true' : '');
    return this.http.get<StateAssociationWithClubs[]>(path);
  }

  public deactivateClub(clubId: number) {
    const path =
      environment.apiURL + 'admin/clubs/' + clubId + '/deactivate.json';
    return this.http.post<Club>(path, {});
  }

  public reactivateClub(clubId: number) {
    const path =
      environment.apiURL + 'admin/clubs/' + clubId + '/reactivate.json';
    return this.http.post<Club>(path, {});
  }

  public adminDeleteClub(clubId: number) {
    return this.http.delete(
      environment.apiURL + 'admin/clubs/' + clubId + '.json'
    );
  }

  public getAdminClub(clubId: number) {
    const path = environment.apiURL + 'admin/clubs/' + clubId + '.json';
    return this.http.get<Club>(path);
  }

  /**
   * Vereinsmanager des Vereins samt aktueller Auswahl. Eigener Endpunkt, weil
   * der Vereins-Datensatz serverseitig in jeder Spieltags-Antwort mitreist.
   */
  public getClubManagers(clubId: number) {
    const path =
      environment.apiURL + 'admin/clubs/' + clubId + '/managers.json';
    return this.http.get<ClubManagerList>(path);
  }

  /**
   * Schlanke Vereinsliste über alle Landesverbände hinweg – im Gegensatz zu
   * getAdminClubs() nicht auf den eigenen Zuständigkeitsbereich eingegrenzt.
   *
   * activeOnly für Masken, die nichts als zuweisen: Dort darf ein deaktivierter
   * Verein gar nicht erst ankommen. Standard bleibt die vollständige Liste,
   * damit Anzeige-Aufrufer Bestandsdaten (alte Mitgliedschaften, Spieltage)
   * weiter benennen können.
   *
   * Masken, die beides tun — zuweisen und den gespeicherten Verein benennen —
   * nehmen die vollständige Liste und filtern ihre Auswahl über `deactivated`
   * am Verein. Mit activeOnly fiele ihnen der Bestandswert aus der Liste und
   * stünde ohne Namen da. So arbeiten Spielerprofil, Schiedsrichterprofil und
   * Spieltagsmaske.
   */
  public getAdminClubAll(activeOnly = false) {
    const path =
      environment.apiURL +
      'admin/clubs/all.json' +
      (activeOnly ? '?active_only=true' : '');
    return this.http.get<Club[]>(path);
  }

  /**
   * Vereine, für die der angemeldete User vereinsgebundene Rollen (VM/TM)
   * vergeben darf – im Gegensatz zu getAdminClubAll() auf den eigenen
   * Zuständigkeitsbereich eingegrenzt. Die API nutzt für diesen Endpunkt
   * dieselbe Quelle wie die Prüfung beim Anlegen, es werden also nur Vereine
   * geliefert, für die das Speichern auch durchgeht.
   */
  public getRoleAssignableClubs() {
    const path = environment.apiURL + 'admin/clubs/role_assignable.json';
    return this.http.get<Club[]>(path);
  }

  public adminCreateClub(club: Club) {
    const path = environment.apiURL + 'admin/clubs.json';
    return this.http.post<Club>(path, club);
  }

  public uploadClubLogo(clubId: number, file: File) {
    const path =
      environment.apiURL + 'admin/clubs/' + clubId + '/upload_logo.json';
    const formData = new FormData();
    formData.append('logo', file);
    return this.http.post<{ logo_url: string; logo_small_url: string }>(
      path,
      formData
    );
  }

  // Mannschaften des Vereins in der laufenden Saison – Grundlage fuer die
  // abweichenden Mannschaftslogos in der Vereinsmaske. Eigener Endpunkt und
  // nicht Teil des Vereins-Datensatzes: Der reist serverseitig durch jede
  // Spieltags-Antwort, dort haben die Mannschaften nichts zu suchen.
  public getAdminClubTeams(clubId: number) {
    const path = environment.apiURL + 'admin/clubs/' + clubId + '/teams.json';
    return this.http.get<Team[]>(path);
  }

  // Abweichendes Mannschaftslogo zuruecknehmen. Die Antwort nennt, was danach
  // gilt – in aller Regel das Vereinslogo (Team#logo_url_fallback).
  public deleteTeamLogo(teamId: number) {
    const path = environment.apiURL + 'admin/teams/' + teamId + '/logo.json';
    return this.http.delete<{ logo_url: string; logo_small_url: string }>(path);
  }

  // Name und Kuerzel der Mannschaft. Eigener, enger Endpunkt und nicht
  // `admin/teams` – dort haengen Liga, Pokal-Ligen und Verein mit im Formular,
  // und die bleiben beim Verband.
  public updateTeamInfo(
    teamId: number,
    info: { name: string; short_name: string }
  ) {
    const path = environment.apiURL + 'admin/teams/' + teamId + '/info.json';
    return this.http.patch<Team>(path, { team: info });
  }

  public uploadTeamLogo(teamId: number, file: File) {
    const path =
      environment.apiURL + 'admin/teams/' + teamId + '/upload_logo.json';
    const formData = new FormData();
    formData.append('logo', file);
    return this.http.post<{ logo_url: string; logo_small_url: string }>(
      path,
      formData
    );
  }

  public adminGetClubAndTeams() {
    const path = environment.apiURL + 'user/clubs_and_teams.json';
    return this.http.get<ClubWithTeams[]>(path);
  }

  // Nur die Vereine, für die man VM oder TM ist – ohne die Vereine, die eine
  // zusätzliche Admin-/SBK-Rolle beisteuern würde. Für die Vereinssicht
  // („Meine Spieler*innen"), die genau diesen Bestand meint.
  public vmGetClubAndTeams() {
    const path = environment.apiURL + 'vm/clubs_and_teams.json';
    return this.http.get<ClubWithTeams[]>(path);
  }

  // Lizenzen je Mannschaft und Status fuer eine Saison; ohne Angabe die
  // laufende. Nur fuer den VM des Vereins, alle anderen bekommen 403.
  public vmGetLicenseSummary(clubId: number, seasonId?: number | null) {
    const path = `${environment.apiURL}vm/clubs/${clubId}/license_summary.json`;
    return this.http.get<ClubLicenseSummary>(path, {
      params: seasonId ? { season_id: String(seasonId) } : {},
    });
  }

  // Mit `gameId` sagt der Kader je Person, ob sie in DIESEM Spiel für die
  // Mannschaft spielberechtigt ist (`playability`, api#892, § 6.8).
  public userGetTeamLicenses(teamId: number, gameId?: number) {
    const path = environment.apiURL + 'user/team/' + teamId + '/licenses.json';
    return this.http.get<LicenseHash>(path, {
      params: gameId ? { game_id: String(gameId) } : {},
    });
  }

  public userCreateLicenseRequest(
    playerId: number,
    teamId: number,
    express = false,
    guardianEmail?: string,
    minorConsentAt?: string,
    gfRequestedRole?: 'erstlizenz' | 'zweitlizenz',
    gfOverrideReason?: string,
    gfPerson?: { email?: string; consentUpload?: boolean }
  ) {
    const path =
      environment.apiURL + 'user/players/' + playerId + '/request_license.json';
    const body: Record<string, unknown> = { team_id: teamId, express };
    if (guardianEmail) body['guardian_email'] = guardianEmail;
    if (minorConsentAt) body['minor_consent_at'] = minorConsentAt;
    // Zweitlizenz-Antrag (api#1063): Rolle der neuen Lizenz.
    if (gfRequestedRole) body['gf_requested_role'] = gfRequestedRole;
    // Admin übergeht die Sperren des Zweitlizenz-Antrags mit Begründung.
    if (gfOverrideReason) body['gf_override_reason'] = gfOverrideReason;
    // Zustimmung der Person (Staging-Fund 3): Adresse angeben oder ankündigen,
    // dass die unterschriebene Zustimmung gleich hochgeladen wird.
    if (gfPerson?.email) body['gf_person_email'] = gfPerson.email;
    if (gfPerson?.consentUpload) body['gf_person_consent_upload'] = true;
    return this.http.post<LicenseRequestResponse>(path, body);
  }

  public userWithdrawLicenseRequest(playerId: number, licenseId: string) {
    const path =
      environment.apiURL +
      'user/players/' +
      playerId +
      '/withdraw_license.json';
    return this.http.post<{ success: boolean }>(path, {
      license_id: licenseId,
    });
  }
}
