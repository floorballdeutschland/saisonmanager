import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import {
  OverlayReadLinkCreated,
  OverlayReadLinkState,
  TeamGameDay,
  TeamGameDayConfirmResponse,
  TeamStats,
} from '@floorball/types';
import { environment } from 'src/environments/environment';

@Injectable({
  providedIn: 'root',
})
export class TeamService {
  constructor(private http: HttpClient) {}

  public getTeamStats(teamId: number) {
    const path = environment.apiURL + 'teams/' + teamId + '/stats.json';
    return this.http.get<TeamStats>(path);
  }

  // Spieltag-Bestätigung für Gastmannschaften (TM/VM-Self-Service)

  public getTeamGameDays() {
    return this.http.get<TeamGameDay[]>(
      environment.apiURL + 'user/team_game_days'
    );
  }

  public confirmTeamGameDay(
    gameDayId: number,
    teamId: number,
    body: {
      properly_conducted: boolean;
      answers?: { item_id: number; answer: boolean }[];
      comment?: string | null;
    } = { properly_conducted: true }
  ) {
    return this.http.post<TeamGameDayConfirmResponse>(
      environment.apiURL +
        'user/team_game_days/' +
        gameDayId +
        '/teams/' +
        teamId +
        '/confirm',
      body
    );
  }

  // Lesetoken des Vereins für eigene Overlays an diesem Spieltag
  // (feedback#82). Je Mannschaft aufgerufen, gespeichert je Verein.
  private _overlayReadLinkUrl(gameDayId: number, teamId: number): string {
    return (
      environment.apiURL +
      'user/game_days/' +
      gameDayId +
      '/teams/' +
      teamId +
      '/overlay_read_link'
    );
  }

  public getOverlayReadLink(gameDayId: number, teamId: number) {
    return this.http.get<OverlayReadLinkState>(
      this._overlayReadLinkUrl(gameDayId, teamId)
    );
  }

  public createOverlayReadLink(gameDayId: number, teamId: number) {
    return this.http.post<OverlayReadLinkCreated>(
      this._overlayReadLinkUrl(gameDayId, teamId),
      {}
    );
  }

  public deleteOverlayReadLink(gameDayId: number, teamId: number) {
    return this.http.delete<OverlayReadLinkState>(
      this._overlayReadLinkUrl(gameDayId, teamId)
    );
  }
}
