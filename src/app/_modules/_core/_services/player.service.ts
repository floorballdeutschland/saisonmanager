import { GfPersonParams, gfPersonBody } from './gf-license-request.service';
import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';

import {
  Club,
  DocumentType,
  GfRole,
  LicenseDocument,
  Nation,
  Player,
  PlayerImportReport,
  PlayerSearchResult,
  PlayerStatisticsExportResponse,
  PlayerStatisticsQuery,
  PlayerStatisticsResponse,
  PlayerStats,
  PlayerSuspension,
  SuspensionScopeKind,
  CompetitionGroup,
} from '@floorball/types';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root',
})
export class PlayerService {
  constructor(private http: HttpClient) {}

  public getClubPlayers(clubId: number) {
    const path = environment.apiURL + 'admin/clubs/' + clubId + '/players.json';
    return this.http.get<Club>(path);
  }

  public getPlayer(playerId: number, allLicenses = false) {
    const query = allLicenses ? '?all_licenses=true' : '';
    const path =
      environment.apiURL + 'admin/players/' + playerId + '.json' + query;
    return this.http.get<Player>(path);
  }

  public getPlayerStats(playerId: number) {
    const path = environment.apiURL + 'players/' + playerId + '/stats.json';
    return this.http.get<PlayerStats>(path);
  }

  public getNations() {
    const path = environment.apiURL + 'user/players/nations.json';
    return this.http.get<Nation[]>(path);
  }

  public adminCreateOrUpdatePlayer(player: Player) {
    const path = environment.apiURL + 'admin/players.json';
    return this.http.post<Player>(path, player);
  }

  public adminAddAdditionalClub(playerId: number, clubId: string) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/add_additional_club.json';
    return this.http.post<Player>(path, {
      player_id: playerId,
      club_id: parseInt(clubId, 10),
    });
  }

  public adminRemoveAdditionalClub(
    playerId: number,
    clubId: string,
    valid_until: string
  ) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/remove_additional_club.json';
    return this.http.post<Player>(path, {
      player_id: playerId,
      club_id: parseInt(clubId, 10),
      valid_until: valid_until,
    });
  }

  // express nur mitschicken, wenn es gesetzt ist: Ohne das Feld laesst die API
  // den Expresszuschlag unangetastet, und genau das ist der Regelfall. Ein
  // mitgeschicktes `true` waere fuer eine gewoehnliche Lizenz sogar ein Fehler
  // (die API weist das Hochstufen ab), deshalb kein Vorbelegen auf false.
  public updateLicenseStatus(
    playerId: number,
    licenseId: string,
    licenseStatusId: number,
    reason: string,
    validUntil?: string,
    gfRole?: GfRole,
    express?: boolean,
    freeOfCharge?: boolean,
    swapFormReceivedOn?: string | null,
    gfExceptionReason?: string
  ) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/handle_license_request.json';
    return this.http.post<Player>(path, {
      player_id: playerId,
      license_id: licenseId,
      license_status_id: licenseStatusId,
      reason: reason,
      ...(validUntil ? { valid_until: validUntil } : {}),
      ...(gfRole ? { gf_role: gfRole } : {}),
      ...(express === undefined ? {} : { express: express }),
      ...(freeOfCharge ? { free_of_charge: true } : {}),
      ...(swapFormReceivedOn
        ? { swap_form_received_on: swapFormReceivedOn }
        : {}),
      // Ausnahme für eine weitere Ligalizenz, nur der Admin (Review 23.12.2026).
      ...(gfExceptionReason?.trim()
        ? { gf_exception_reason: gfExceptionReason.trim() }
        : {}),
    });
  }

  // Setzt/tauscht die Erst-/Zweitlizenz-Zuordnung einer GF-Erwachsenen-Lizenz.
  // gfRole null entfernt die Zuordnung.
  public setGfLicenseRole(
    playerId: number,
    licenseId: string,
    gfRole: GfRole | null,
    swapFormReceivedOn?: string | null
  ) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/set_gf_license_role.json';
    return this.http.post<{ success: boolean; warnings?: string[] }>(path, {
      license_id: licenseId,
      gf_role: gfRole ?? '',
      // Eingangsdatum des Tauschformulars (api#1062 Teil B), Pflicht für die
      // SBK beim Tausch.
      ...(swapFormReceivedOn
        ? { swap_form_received_on: swapFormReceivedOn }
        : {}),
    });
  }

  // Korrektur einer falschen Zuordnung (api#1061): Begründung Pflicht, zählt
  // nicht als Tausch.
  public correctGfLicenseRole(
    playerId: number,
    licenseId: string,
    gfRole: GfRole,
    reason: string
  ) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/set_gf_license_role.json';
    return this.http.post<{ success: boolean }>(path, {
      license_id: licenseId,
      gf_role: gfRole,
      correction: true,
      reason,
    });
  }

  // Tausch nachträglich als Korrektur kennzeichnen (nur Admin, api#1061).
  public reclassifyGfEvent(playerId: number, entryId: string, reason: string) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/gf_events/' +
      encodeURIComponent(entryId) +
      '/reclassify.json';
    return this.http.patch<{ success: boolean }>(path, { reason });
  }

  public getSuspensions(playerId: number) {
    const path =
      environment.apiURL + 'admin/players/' + playerId + '/suspensions.json';
    return this.http.get<PlayerSuspension[]>(path);
  }

  /**
   * Sperre anlegen (api#604).
   *
   * `valid_until` ODER `games_total` ist Pflicht, beides zusammen ist erlaubt
   * (das Datum wirkt dann als Obergrenze). `competition_groups` gehoert zum
   * Geltungsbereich `competition`; eine LEERE Liste ist ein Fehler und keine
   * Vorbelegung -- sonst wuerde gesperrt, was gerade abgewaehlt wurde.
   */
  public createSuspension(
    playerId: number,
    payload: {
      team_id?: number | null;
      scope_kind?: SuspensionScopeKind;
      league_id?: number | null;
      competition_groups?: CompetitionGroup[];
      valid_from?: string | null;
      valid_until?: string | null;
      games_total?: number | null;
      reason?: string | null;
    }
  ) {
    const path =
      environment.apiURL + 'admin/players/' + playerId + '/suspensions.json';
    return this.http.post<PlayerSuspension>(path, payload);
  }

  /** Sperre aufheben; die Begruendung landet in der Lizenzhistorie. */
  public liftSuspension(
    playerId: number,
    suspensionId: number,
    reason?: string | null
  ) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/suspensions/' +
      suspensionId +
      '.json';
    return this.http.delete<PlayerSuspension>(path, {
      body: reason ? { reason } : undefined,
    });
  }

  public globalSearch(query: string) {
    const path =
      environment.apiURL +
      'admin/players/search.json?q=' +
      encodeURIComponent(query);
    return this.http.get<PlayerSearchResult[]>(path);
  }

  /**
   * Stellt einen abgelehnten oder zurückgezogenen Antrag wieder ein. Mit
   * `express` wird er dabei zur Expresslizenz (api: nur wenn die Mannschaft
   * gerade eine anbietet und die Lizenz nie erteilt war).
   */
  public reenableLicenseRequest(
    playerId: number,
    licenseId: string,
    express = false,
    gfRole?: string,
    gfPerson?: GfPersonParams
  ) {
    const path =
      environment.apiURL +
      'user/players/' +
      playerId +
      '/reenable_license_request.json';
    return this.http.post<Player>(path, {
      license_id: licenseId,
      ...(express ? { express: true } : {}),
      ...(gfRole ? { gf_requested_role: gfRole } : {}),
      ...gfPersonBody(gfPerson),
    });
  }

  public deactivatePlayer(playerId: number, reason?: string) {
    const path =
      environment.apiURL + 'admin/players/' + playerId + '/deactivate.json';
    return this.http.post<Player>(path, { reason: reason ?? null });
  }

  public updatePlayerEmail(playerId: number, email: string | null) {
    const path = environment.apiURL + 'admin/vm/players/' + playerId + '/email';
    return this.http.patch<{ id: number; email: string | null }>(path, {
      email,
    });
  }

  public reactivatePlayer(playerId: number) {
    const path =
      environment.apiURL + 'admin/players/' + playerId + '/reactivate.json';
    return this.http.post<Player>(path, {});
  }

  /**
   * Nimmt den Nachnamen des Profils aus der oeffentlichen Anzeige (Antrag nach
   * Art. 17/21 DSGVO). Der Datensatz behaelt ihn, weggelassen wird er in der
   * Ausgabe von Spiel- und Statistikdaten; der Vorname bleibt stehen.
   */
  public hidePublicLastName(playerId: number, reason?: string) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/hide_public_last_name.json';
    return this.http.post<Player>(path, { reason: reason ?? null });
  }

  public showPublicLastName(playerId: number) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/show_public_last_name.json';
    return this.http.post<Player>(path, {});
  }

  public mergePlayer(masterId: number, secondaryId: number) {
    const path =
      environment.apiURL + 'admin/players/' + masterId + '/merge.json';
    return this.http.post<{ message: string; master_id: number }>(path, {
      secondary_id: secondaryId,
    });
  }

  public vmGetPlayers(clubId: number) {
    const path = environment.apiURL + 'admin/vm/players.json?club_id=' + clubId;
    return this.http.get<Player[]>(path);
  }

  // Traegt fehlende Stammdaten aus einer CSV im Format des Listen-Exports nach.
  // Geschrieben wird nur, wo im Profil noch nichts steht; welches Feld dieses
  // Konto ueberhaupt schreiben darf, entscheidet die API und benennt es je Feld
  // im Bericht.
  public vmImportPlayers(clubId: number, file: File) {
    const form = new FormData();
    form.append('club_id', String(clubId));
    form.append('file', file, file.name);
    return this.http.post<PlayerImportReport>(
      environment.apiURL + 'admin/vm/players/import',
      form
    );
  }

  // Lizenz-Dokumente gelten pro Spieler (saisonübergreifend), nicht mehr pro
  // Lizenz.
  public getLicenseDocuments(playerId: number) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/license_documents.json';
    return this.http.get<LicenseDocument[]>(path);
  }

  // Dokumentarten, die für DIESEN Spieler hochgeladen werden können: global
  // gültige plus die des Heimat-Spielbetriebs seiner aktuellen Vereine, ohne
  // die, denen er altersmäßig entwachsen ist. Der Katalog-Abruf
  // (DocumentTypeService) ist Admin und SBK vorbehalten und gibt einem
  // Vereinsmanager 403.
  public getAvailableDocumentTypes(playerId: number) {
    const path =
      environment.apiURL + 'admin/players/' + playerId + '/document_types.json';
    return this.http.get<DocumentType[]>(path);
  }

  public uploadLicenseDocument(
    playerId: number,
    documentType: string,
    file: File
  ) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/license_documents.json';
    const formData = new FormData();
    formData.append('document_type', documentType);
    formData.append('file', file);
    return this.http.post<LicenseDocument>(path, formData);
  }

  /**
   * Spielerdaten-Rangliste (Verein und Landesverband, api#465).
   *
   * Ein Endpunkt fuer beide Modi: Mit `club_id` zaehlt er, was fuer diesen
   * Verein gespielt wurde, ohne ihn den eigenen Spielbetrieb.
   *
   * Leere Werte werden nicht gesendet, damit ein Aufruf ohne Argumente die
   * Vorbelegungen der API bekommt statt leerer Parameter. `false` und `0` sind
   * bewusst keine leeren Werte und gehen mit.
   */
  public getPlayerStatistics(query: PlayerStatisticsQuery = {}) {
    const path = environment.apiURL + 'admin/player_statistics.json';
    return this.http.get<PlayerStatisticsResponse>(path, {
      params: this._playerStatisticsParams(query),
    });
  }

  /**
   * Die ganze Filterauswahl fuer den CSV-Export, ungeblaettert. `page` und
   * `per_page` gehoeren nicht in die Abfrage -- der Endpunkt kennt sie nicht.
   */
  public exportPlayerStatistics(query: PlayerStatisticsQuery = {}) {
    const path = environment.apiURL + 'admin/player_statistics/export.json';
    return this.http.get<PlayerStatisticsExportResponse>(path, {
      params: this._playerStatisticsParams(query),
    });
  }

  private _playerStatisticsParams(query: PlayerStatisticsQuery): HttpParams {
    let params = new HttpParams();
    Object.entries(query).forEach(([key, value]) => {
      if (value === null || value === undefined || value === '') return;
      if (Array.isArray(value)) {
        // Mehrfachauswahl der Saisons als EIN kommaseparierter Parameter statt
        // als wiederholtes `season_id[]`, damit die Abfrage-URL lesbar bleibt;
        // die API nimmt beide Formen.
        if (value.length) params = params.set(key, value.join(','));
        return;
      }
      params = params.set(key, String(value));
    });
    return params;
  }

  public deleteLicenseDocument(playerId: number, documentId: number) {
    const path =
      environment.apiURL +
      'admin/players/' +
      playerId +
      '/license_documents/' +
      documentId +
      '.json';
    return this.http.delete<{ success: boolean }>(path);
  }
}
