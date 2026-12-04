import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  TransferRequest,
  TransferRequestType,
  PlayerSearchResult,
  PlayerConfirmationDecision,
  PlayerConfirmationPreview,
  PlayerConfirmationResult,
} from '@floorball/types';
import { environment } from 'src/environments/environment';

@Injectable({ providedIn: 'root' })
export class TransferRequestService {
  private base = environment.apiURL + 'admin/transfer_requests';

  constructor(private http: HttpClient) {}

  /**
   * Bestätigungslink der Person, ohne Anmeldung. Die Vorschau entscheidet
   * nichts: Mail-Scanner rufen Links vorab ab, wirksam ist erst der POST aus
   * #confirmByPlayer nach dem Klick.
   */
  getPlayerConfirmation(token: string) {
    return this.http.get<PlayerConfirmationPreview>(
      `${this.base}/player_confirmation.json`,
      { params: { token } }
    );
  }

  confirmByPlayer(token: string, decision: PlayerConfirmationDecision) {
    return this.http.post<PlayerConfirmationResult>(
      `${this.base}/player_confirmation.json`,
      { token, decision }
    );
  }

  /**
   * Standardmäßig nur die laufende Saison. Beide Listen kannten vorher keinen
   * Saisonbezug, und der Saisonwechsel fasst die Vorgänge nicht an — nach dem
   * ersten Wechsel wäre die Vorsaison einfach stehen geblieben und die neue
   * Saison obendrauf.
   *
   * Gefiltert wird serverseitig: Ohne den Parameter liefert die API die
   * laufende Saison, nicht alles. Ein vergessenes Flag im Browser zeigt damit
   * zu wenig statt zu viel.
   */
  getAll(allSeasons = false) {
    return this.http.get<TransferRequest[]>(`${this.base}.json`, {
      params: allSeasons ? { all_seasons: 'true' } : {},
    });
  }

  // Eingehende Transfers und Freigaben: abgeschlossene Vorgaenge in Vereine des
  // eigenen Landesverbands, deren abgebender Verein ausserhalb liegt. Eigener
  // Endpunkt und nicht ein Parameter an `getAll`, weil er einer anderen Regel
  // folgt: Die Hauptliste haengt am abgebenden Verein, diese am aufnehmenden.
  getIncoming(allSeasons = false) {
    return this.http.get<TransferRequest[]>(`${this.base}/incoming.json`, {
      params: allSeasons ? { all_seasons: 'true' } : {},
    });
  }

  get(id: number) {
    return this.http.get<TransferRequest>(`${this.base}/${id}.json`);
  }

  // `blocked_request_types` nennt die Antragsarten, die fuer diesen Spieler
  // gerade gesperrt sind (laufender Transfer, Transfersperrfrist, oder laufende
  // Freigabe auf genau diesen Verein), `blocked_request_reasons` je Art den
  // Grund im Klartext. Die Maske waehlt die Art erst am gefundenen Spieler, die
  // Suche kann sie deshalb nicht mitschicken und liefert stattdessen beides.
  //
  // Der Grund kommt vom Server, weil nur er ihn kennt: „bereits ein Antrag
  // aktiv" und „Sperrfrist bis zum TT.MM.JJJJ" sind verschiedene Sachverhalte
  // mit verschiedenen Folgen (annullieren lassen gegen abwarten).
  searchPlayer(
    firstName: string,
    lastName: string,
    birthdate: string,
    requestingClubId: number
  ) {
    return this.http.get<{
      player: PlayerSearchResult | null;
      blocked_request_types?: TransferRequestType[];
      blocked_request_reasons?: Partial<Record<TransferRequestType, string>>;
    }>(`${this.base}/search_player.json`, {
      params: {
        first_name: firstName,
        last_name: lastName,
        birthdate,
        requesting_club_id: requestingClubId.toString(),
      },
    });
  }

  create(
    playerId: number,
    requestingClubId: number,
    requestType: TransferRequestType = 'transfer',
    effectiveDate?: string | null
  ) {
    return this.http.post<TransferRequest>(`${this.base}.json`, {
      player_id: playerId,
      requesting_club_id: requestingClubId,
      request_type: requestType,
      ...(requestType === 'transfer' && effectiveDate
        ? { effective_date: effectiveDate }
        : {}),
    });
  }

  execute(id: number) {
    return this.http.patch<TransferRequest>(
      `${this.base}/${id}/execute.json`,
      {}
    );
  }

  approveClub(id: number) {
    return this.http.patch<TransferRequest>(
      `${this.base}/${id}/approve_club.json`,
      {}
    );
  }

  // Bestätigungsmail an die Person erneut senden (api#916). Der Link bleibt
  // derselbe; ein gescheiterter Versand kommt als 502 mit Klartext zurück.
  resendPlayerConfirmation(id: number) {
    return this.http.post<TransferRequest>(
      `${this.base}/${id}/resend_player_confirmation.json`,
      {}
    );
  }

  rejectClub(id: number, rejectionReason: string) {
    return this.http.patch<TransferRequest>(
      `${this.base}/${id}/reject_club.json`,
      {
        rejection_reason: rejectionReason,
      }
    );
  }

  approveLv(id: number) {
    return this.http.patch<TransferRequest>(
      `${this.base}/${id}/approve_lv.json`,
      {}
    );
  }

  rejectLv(id: number, rejectionReason: string) {
    return this.http.patch<TransferRequest>(
      `${this.base}/${id}/reject_lv.json`,
      {
        rejection_reason: rejectionReason,
      }
    );
  }

  revokeRelease(id: number, revocationReason: string) {
    return this.http.patch<TransferRequest>(`${this.base}/${id}/revoke.json`, {
      revocation_reason: revocationReason,
    });
  }

  withdraw(id: number) {
    return this.http.patch<TransferRequest>(
      `${this.base}/${id}/withdraw.json`,
      {}
    );
  }

  // SBK/Admin: laufenden Transfer annullieren.
  cancel(id: number) {
    return this.http.patch<TransferRequest>(
      `${this.base}/${id}/cancel.json`,
      {}
    );
  }

  // SBK/Admin: Spieler direkt einem anderen Verein zuweisen (ohne Genehmigungsflow).
  // effectiveDate (JJJJ-MM-TT) in der Zukunft plant den Transfer, leer oder
  // heute vollzieht sofort.
  directAssign(
    playerId: number,
    requestingClubId: number,
    effectiveDate: string | null = null
  ) {
    return this.http.post<TransferRequest>(`${this.base}/direct_assign.json`, {
      player_id: playerId,
      requesting_club_id: requestingClubId,
      ...(effectiveDate ? { effective_date: effectiveDate } : {}),
    });
  }
}
