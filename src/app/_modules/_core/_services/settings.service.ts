import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, shareReplay, tap } from 'rxjs';
import { environment } from 'src/environments/environment';

export interface SeasonInfo {
  id: number;
  name: string;
  current: boolean;
}

export interface SeasonsResponse {
  current_season_id: number;
  seasons: SeasonInfo[];
}

// Fristen aus SPO/LZO (api#1062). Termine als "MM-DD", Dauern als Zahl in
// der Einheit `unit`.
export interface Deadline {
  key: string;
  kind: 'date' | 'duration';
  unit: 'hours' | 'days' | 'weeks' | null;
  label: string;
  source: string;
  default: string | number;
  value: string | number;
  customized: boolean;
}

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

  updateCurrentSeason(
    seasonId: number
  ): Observable<{ current_season_id: number }> {
    return this.http.patch<{ current_season_id: number }>(
      `${this.base}/current_season.json`,
      { season_id: seasonId }
    );
  }
}
