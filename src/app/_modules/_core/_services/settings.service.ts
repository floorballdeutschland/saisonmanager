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
  /** Beendete Zweitlizenz-/Tauschanträge (api#1063). */
  closed_gf_requests?: number;
  /** Geschlossene Freigabeanträge der alten Saison. */
  expired_release_requests?: number;
  /** Entwertete Lizenzen aus beendeten Freigaben (Review 23.12.2026). */
  withdrawn_release_licenses?: number;
}

export interface SeasonSwitchPreview {
  forward: boolean;
  closing_releases: number;
  /** Offene Zweitlizenz-/Tauschanträge, die der Wechsel beendet (api#1063). */
  closing_gf_requests?: number;
  // Offene Freigabeanträge der alten Saison, die der Wechsel schließt.
  expiring_release_requests?: number;
  /** Lizenzen aus Freigaben, die der Wechsel entwertet. */
  withdrawing_release_licenses?: number;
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

// Altersgrenzen je Altersklasse (api#1064). `kind`: born_from = Höchstalter
// („geboren ab“), born_until = Mindestalter („geboren bis“), none = keine.
export interface AgeClass {
  id?: number;
  key: string;
  kind: 'born_from' | 'born_until' | 'none';
  years: number | null;
  reference_day: string;
  female_overage_years: number | null;
  seasons?: {
    season_id: string;
    season_name: string | null;
    text: string;
    deadline: string | null;
  }[];
}

export interface AgeClassesResponse {
  from_season: string | null;
  seasons: { id: string; name: string | null }[];
  age_classes: AgeClass[];
  updated_leagues?: number;
}

export interface AgeClassDeviation {
  league_id: number;
  league_name: string;
  season_id: string;
  age_group: string;
  before: string;
  after: string;
  override: boolean;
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

  getAgeClasses(): Observable<AgeClassesResponse> {
    return this.http.get<AgeClassesResponse>(
      `${environment.apiURL}admin/age_classes.json`
    );
  }

  updateAgeClasses(
    ageClasses: AgeClass[],
    fromSeason: string | null
  ): Observable<AgeClassesResponse> {
    return this.http.put<AgeClassesResponse>(
      `${environment.apiURL}admin/age_classes.json`,
      {
        age_classes: ageClasses.map((a) => ({
          key: a.key,
          kind: a.kind,
          years: a.kind === 'none' ? null : a.years,
          reference_day: a.reference_day,
          female_overage_years:
            a.kind === 'born_from' ? a.female_overage_years : null,
        })),
        from_season: fromSeason,
      }
    );
  }

  checkAgeClasses(
    seasonId: string
  ): Observable<{ season_id: string; leagues: AgeClassDeviation[] }> {
    return this.http.get<{ season_id: string; leagues: AgeClassDeviation[] }>(
      `${environment.apiURL}admin/age_classes/check.json`,
      { params: { season_id: seasonId } }
    );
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
