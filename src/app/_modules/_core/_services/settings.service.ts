import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, shareReplay, tap } from 'rxjs';
import { environment } from 'src/environments/environment';

export interface SeasonInfo {
  id: number;
  name: string;
  current: boolean;
}

export interface SeasonSwitchResponse {
  current_season_id: number;
  /** Freigaben der alten Saison, die der Wechsel beendet hat (api#1062). */
  closed_releases?: number;
}

export interface SeasonSwitchPreview {
  forward: boolean;
  closing_releases: number;
  // Offene Freigabeanträge der alten Saison, die der Wechsel schließt.
  expiring_release_requests?: number;
}

export interface SeasonsResponse {
  current_season_id: number;
  seasons: SeasonInfo[];
}

// Fristen aus SPO/LZO (api#1062). Termine als "MM-DD", Dauern als Zahl in
// der Einheit `unit`.
export interface Deadline {
  key: string;
  /** weekday_time: "W-HH:MM", W = ISO-Wochentag (1 = Montag), api#1062 Teil B. */
  kind: 'date' | 'duration' | 'weekday_time';
  unit: 'hours' | 'days' | 'weeks' | null;
  label: string;
  source: string;
  default: string | number;
  value: string | number;
  customized: boolean;
  /** Frist lässt sich auf „bis Spielbeginn“ stellen (Wert `until_game_start`). */
  until_game_start?: boolean;
}

/** Wert einer Frist „bis Spielbeginn“ (api#1062 Teil B, Festlegung 23.12.2026). */
export const UNTIL_GAME_START = 'until_game_start';

export interface DeadlinesResponse {
  deadlines: Deadline[];
}

@Injectable({
  providedIn: 'root',
})
export class SettingsService {
  private readonly base = `${environment.apiURL}admin/settings`;

  private _deadlines$?: Observable<DeadlinesResponse>;

  constructor(private http: HttpClient) {}

  // Einmal je Sitzung geladen: Die Werte ändern sich selten, und mehrere
  // Masken lesen sie. Nach dem Speichern wird der Zwischenspeicher verworfen.
  getDeadlines(): Observable<DeadlinesResponse> {
    this._deadlines$ ??= this.http
      .get<DeadlinesResponse>(`${this.base}/deadlines.json`)
      .pipe(
        // Ein Fehler soll nicht für die ganze Sitzung zwischengespeichert bleiben.
        tap({ error: () => (this._deadlines$ = undefined) }),
        shareReplay({ bufferSize: 1, refCount: false })
      );
    return this._deadlines$;
  }

  updateDeadlines(
    deadlines: Record<string, string | number | null>
  ): Observable<DeadlinesResponse> {
    this._deadlines$ = undefined;
    return this.http.put<DeadlinesResponse>(`${this.base}/deadlines.json`, {
      deadlines,
    });
  }

  getSeasons(): Observable<SeasonsResponse> {
    return this.http.get<SeasonsResponse>(`${this.base}/seasons.json`);
  }

  createSeason(name: string): Observable<SeasonInfo> {
    return this.http.post<SeasonInfo>(`${this.base}/seasons.json`, { name });
  }

  updateCurrentSeason(seasonId: number): Observable<SeasonSwitchResponse> {
    return this.http.patch<SeasonSwitchResponse>(
      `${this.base}/current_season.json`,
      { season_id: seasonId }
    );
  }

  /**
   * Was ein Wechsel auf seasonId auslösen würde (api#1062): ob er nach vorn
   * geht und wie viele laufende Freigaben er beendet.
   */
  getSeasonSwitchPreview(seasonId: number): Observable<SeasonSwitchPreview> {
    return this.http.get<SeasonSwitchPreview>(
      `${this.base}/season_switch_preview.json`,
      { params: { season_id: seasonId } }
    );
  }
}
