import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  StreamingBroadcastInput,
  StreamingBroadcastResult,
  StreamingFilter,
  StreamingGame,
  StreamingHost,
  StreamingTeam,
  StreamingTemplates,
  StreamingYoutubeStatus,
} from '@floorball/types';
import { environment } from 'src/environments/environment';

/**
 * Die Datenbasis des Streaming-Bereichs.
 *
 * Nur für Admin und den Bundesverband: Die Antwort trägt den Streamschlüssel im
 * Klartext, und wer ihn hat, sendet auf den Verbandskanal. Der Server prüft das,
 * nicht diese Stelle.
 */
@Injectable({
  providedIn: 'root',
})
export class StreamingService {
  constructor(private http: HttpClient) {}

  /**
   * Die Spiele eines Zeitraums oder eines Spieltags.
   *
   * Zwei Zuschnitte, weil so gearbeitet wird: Ein Wochenende wird quer über die
   * Ligen eingerichtet (so ist auch die alte Excel-Vorlage sortiert), ein
   * einzelner Spieltag dagegen über alle seine Hallen -- im Datenmodell ist ein
   * Spieltag ein Spieltags*ort*, und mehrere teilen sich dieselbe Nummer.
   */
  public getGames(filter: StreamingFilter): Observable<StreamingGame[]> {
    const params =
      'from' in filter
        ? new HttpParams().set('from', filter.from).set('to', filter.to)
        : new HttpParams()
            .set('league_id', filter.leagueId)
            .set('game_day_number', filter.gameDayNumber);

    return this.http.get<StreamingGame[]>(
      `${environment.apiURL}admin/streaming/games`,
      { params }
    );
  }

  /**
   * Die Vereine, denen zugesagt wurde, dass ihre Heimspieltage bei uns nicht
   * gelistet laufen -- plus alle, die in dieser Saison ausrichten.
   */
  public getHosts(): Observable<StreamingHost[]> {
    return this.http.get<StreamingHost[]>(
      `${environment.apiURL}admin/streaming/hosts`
    );
  }

  public updateHost(
    clubId: number,
    unlisted: boolean
  ): Observable<StreamingHost> {
    return this.http.put<StreamingHost>(
      `${environment.apiURL}admin/streaming/hosts/${clubId}`,
      { stream_default_unlisted: unlisted }
    );
  }

  /**
   * Die Pflegeliste der Streamschlüssel.
   *
   * Enthalten sind die Mannschaften der laufenden Saison aus jeder Liga, in der
   * schon ein Schlüssel hängt. `leagueId` blendet eine weitere Liga ein -- ohne
   * das wäre die Liste einer neu gestreamten Liga leer, bevor der erste
   * Schlüssel drin ist.
   *
   * Der gespeicherte Schlüssel kommt nicht mit zurück, nur seine letzten vier
   * Zeichen.
   */
  public getTeams(leagueId?: number | null): Observable<StreamingTeam[]> {
    const params = leagueId
      ? new HttpParams().set('league_id', leagueId)
      : new HttpParams();

    return this.http.get<StreamingTeam[]>(
      `${environment.apiURL}admin/streaming/teams`,
      { params }
    );
  }

  /**
   * Setzt den Streamschlüssel einer Mannschaft; ein leerer Wert löscht ihn.
   *
   * Die Riegel sitzen im Server: keine Leerzeichen, und derselbe Schlüssel nicht
   * zweimal in derselben Saison -- der Wächter ordnet eine Übertragung sonst
   * keinem Spiel mehr zu.
   */
  public updateTeamKey(
    teamId: number,
    streamKey: string
  ): Observable<StreamingTeam> {
    return this.http.put<StreamingTeam>(
      `${environment.apiURL}admin/streaming/teams/${teamId}`,
      { stream_key: streamKey }
    );
  }

  /**
   * Woran der Livestream-Wächter hängt.
   *
   * Der Wächter läuft als Cronjob; ein abgelaufener Zugang fällt sonst erst
   * auf, wenn eine Übertragung nach dem Spiel weiterläuft.
   */
  public getYoutubeStatus(): Observable<StreamingYoutubeStatus> {
    return this.http.get<StreamingYoutubeStatus>(
      `${environment.apiURL}admin/streaming/youtube`
    );
  }

  /**
   * Löst den Anmeldecode aus dem Browser beim Server ein.
   *
   * Nur der Server kann das -- nur dabei entsteht der dauerhafte Zugang, und
   * nur er kennt das Client-Geheimnis.
   */
  public connectYoutube(
    code: string,
    redirectUri: string
  ): Observable<StreamingYoutubeStatus> {
    return this.http.post<StreamingYoutubeStatus>(
      `${environment.apiURL}admin/streaming/youtube`,
      { code, redirect_uri: redirectUri }
    );
  }

  public disconnectYoutube(): Observable<StreamingYoutubeStatus> {
    return this.http.delete<StreamingYoutubeStatus>(
      `${environment.apiURL}admin/streaming/youtube`
    );
  }

  /**
   * Die Vorlagen für Titel und Beschreibung.
   *
   * Sie liegen in den Einstellungen und nicht im Browser-Speicher: Die Titel
   * sind öffentlich und sollen einheitlich sein, unabhängig davon, wer sie
   * anlegt.
   */
  public getTemplates(): Observable<StreamingTemplates> {
    return this.http.get<StreamingTemplates>(
      `${environment.apiURL}admin/streaming/settings`
    );
  }

  public saveTemplates(
    templates: Pick<StreamingTemplates, 'title' | 'description'>
  ): Observable<StreamingTemplates> {
    return this.http.put<StreamingTemplates>(
      `${environment.apiURL}admin/streaming/settings`,
      templates
    );
  }

  /**
   * Wählt, über welchen Schlüssel ein Spiel läuft, wenn der Verein des
   * Ausrichters mehrere hat (api#877). `null` nimmt die Wahl zurück.
   */
  public setStreamKeyTeam(
    gameId: number,
    teamId: number | null
  ): Observable<StreamingGame> {
    return this.http.patch<StreamingGame>(
      `${environment.apiURL}admin/streaming/games/${gameId}/stream_key_team`,
      { team_id: teamId }
    );
  }

  /**
   * Meldet eine bei YouTube angelegte Übertragung zurück.
   *
   * Der Server hält sie fest (damit der Wächter sie kennt) und schreibt den Link
   * ins Spiel -- aber nur bei öffentlicher Übertragung und nie über einen
   * vorhandenen. Vereine senden parallel auf ihren eigenen Kanal; steht dort
   * schon ihr Link, ist er der richtige.
   */
  public recordBroadcast(
    gameId: number,
    input: StreamingBroadcastInput
  ): Observable<StreamingBroadcastResult> {
    return this.http.post<StreamingBroadcastResult>(
      `${environment.apiURL}admin/streaming/games/${gameId}/broadcast`,
      input
    );
  }
}
