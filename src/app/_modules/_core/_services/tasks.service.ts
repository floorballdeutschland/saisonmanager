import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map } from 'rxjs';
import { environment } from 'src/environments/environment';

/** Eine Aufgabenart aus `user/tasks` mit der Zahl der offenen Vorgänge. */
export interface UserTask {
  key: string;
  /** null: Die Zahl konnte nicht ermittelt werden. */
  count: number | null;
  /** Ältester offener Vorgang (ISO), null ohne Zeitpunkt. */
  oldest: string | null;
  /** Aufteilung nach Spielbetrieb, nur für verbandsübergreifende Konten. */
  game_operations: { id: number; name: string | null; count: number }[];
  /** Lizenzanträge: davon Express. */
  express?: number;
  /** Lizenzanträge: davon Zweitlizenzen, denen noch Zustimmungen fehlen. */
  waiting?: number;
  /** Spielberichte: letzter gezählter Spieltag (JJJJ-MM-TT). */
  until?: string;
}

@Injectable({ providedIn: 'root' })
export class TasksService {
  constructor(private http: HttpClient) {}

  /**
   * Alle Aufgabenarten, für die das Konto zuständig ist, auch die ohne offenen
   * Vorgang.
   */
  public getTasks() {
    return this.http
      .get<{ tasks: UserTask[] }>(environment.apiURL + 'user/tasks')
      .pipe(map((response) => response.tasks));
  }
}
