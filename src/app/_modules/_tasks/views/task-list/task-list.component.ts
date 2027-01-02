import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  ViewEncapsulation,
} from '@angular/core';
import { Title } from '@angular/platform-browser';
import { Params } from '@angular/router';
import { catchError, map, Observable, of, Subject, takeUntil } from 'rxjs';
import {
  RefereeFeedbackService,
  SessionService,
  TasksService,
  TeamService,
  UserTask,
} from '@floorball/core';
import { RefereeFeedbackGame, TeamGameDay } from '@floorball/types';

type TaskGroup = 'consent' | 'decision' | 'followUp';

interface TaskTarget {
  group: TaskGroup;
  link: string[];
  params?: (task: UserTask) => Params;
}

/** Eine Kachel: die Zahl aus der API und die Seite, auf der entschieden wird. */
export interface TaskTile extends UserTask {
  link: string[];
  params: Params;
}

export interface TaskSection {
  group: TaskGroup;
  tiles: TaskTile[];
}

const GROUPS: TaskGroup[] = ['consent', 'decision', 'followUp'];

/**
 * Wohin eine Aufgabe führt. Eine Art, die hier fehlt, kennt diese Oberfläche
 * noch nicht (API neuer als Frontend) und wird nicht gezeigt. Die Reihenfolge
 * innerhalb der Gruppe ist die der API.
 */
const TARGETS: Record<string, TaskTarget> = {
  transfer_club: { group: 'consent', link: ['/verwaltung/transfer-anfragen'] },
  gf_club_consent: {
    group: 'consent',
    link: ['/verwaltung/zweitlizenz-antraege'],
  },
  gf_person_consent: {
    group: 'consent',
    link: ['/verwaltung/zweitlizenz-antraege'],
  },
  gf_correction: {
    group: 'consent',
    link: ['/verwaltung/zweitlizenz-antraege'],
  },
  course_club_confirmation: {
    group: 'consent',
    link: ['/verein/schiri-kurse'],
  },
  transfer_association: {
    group: 'consent',
    link: ['/verwaltung/transfer-anfragen'],
  },
  gf_association_consent: {
    group: 'consent',
    link: ['/verwaltung/zweitlizenz-antraege'],
  },
  license_requests: {
    group: 'decision',
    link: ['/verwaltung/lizenzwesen/verband'],
    params: () => ({ status: 'beantragt' }),
  },
  player_change_requests: {
    group: 'decision',
    link: ['/verwaltung/spieler-korrekturen'],
  },
  proceeding_proposals: {
    group: 'decision',
    link: ['/verwaltung/verfahrensvorschlaege'],
  },
  api_key_applications: {
    group: 'decision',
    link: ['/verwaltung/api-keys/antraege'],
  },
  referee_change_requests: {
    group: 'decision',
    link: ['/verwaltung/schiedsrichter-korrekturen'],
  },
  referee_exclusion_requests: {
    group: 'decision',
    link: ['/verwaltung/schiedsrichter-ausschluesse'],
  },
  course_results_review: {
    group: 'decision',
    link: ['/verwaltung/schiri-kurse-freigabe'],
  },
  course_licensing: {
    group: 'decision',
    link: ['/verwaltung/schiri-kurse-lizenzen'],
  },
  match_reports_open: {
    group: 'followUp',
    link: ['/verwaltung/spielberichte'],
    params: (task) => ({
      status: 'open',
      vermerk: 'offen',
      bis: task.until,
    }),
  },
  game_day_reports: {
    group: 'followUp',
    link: ['/verein/spieltag'],
    params: () => ({ reiter: 'auswaerts' }),
  },
  referee_feedback: {
    group: 'followUp',
    link: ['/verein/spieltag'],
    params: () => ({ reiter: 'schiri-feedback' }),
  },
};

@Component({
  templateUrl: './task-list.component.html',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  standalone: false,
})
export class TaskListComponent implements OnInit, OnDestroy {
  /** Abschnitte mit offenen Aufgaben (oder ohne ermittelbare Zahl). */
  sections: TaskSection[] = [];
  /** Zuständigkeiten, in denen gerade nichts offen ist. */
  done: TaskTile[] = [];
  error = false;

  private _tasks: UserTask[] = [];
  private _pending = 0;
  private _destroy$ = new Subject<void>();

  constructor(
    private _tasksService: TasksService,
    private _teamService: TeamService,
    private _feedbackService: RefereeFeedbackService,
    private _session: SessionService,
    private _cdr: ChangeDetectorRef,
    title: Title
  ) {
    title.setTitle('Floorball Saisonmanager Meine Aufgaben');
  }

  get loading(): boolean {
    return this._pending > 0;
  }

  /** Alles geladen und nirgends etwas offen. */
  get nothingOpen(): boolean {
    return !this.loading && !this.error && this.sections.length === 0;
  }

  ngOnInit(): void {
    this.load();
  }

  ngOnDestroy(): void {
    this._destroy$.next();
    this._destroy$.complete();
  }

  load(): void {
    const permissions = this._session.currentUserValue?.permissions ?? {};
    this._tasks = [];
    this.error = false;
    this._pending = 0;

    this._add(
      this._tasksService.getTasks().pipe(
        catchError(() => {
          this.error = true;
          return of([]);
        })
      )
    );
    // Die beiden Spieltagsaufgaben zählt die Oberfläche aus denselben Listen,
    // die auch der jeweilige Reiter unter „Spieltagsaufgaben“ zeigt.
    if (permissions['menu_item_team_game_days']) {
      this._add(
        this._counted(
          'game_day_reports',
          this._teamService.getTeamGameDays(),
          openGameDayReports
        )
      );
    }
    if (permissions['menu_item_referee_feedback']) {
      this._add(
        this._counted(
          'referee_feedback',
          this._feedbackService.getMyFeedbacks(),
          openFeedbacks
        )
      );
    }
  }

  /** Volle Tage seit dem ältesten Vorgang, null ohne Zeitpunkt. */
  ageInDays(task: UserTask): number | null {
    if (!task.oldest) return null;
    const since = new Date(task.oldest).getTime();
    if (isNaN(since)) return null;
    return Math.max(0, Math.floor((Date.now() - since) / 86_400_000));
  }

  private _add(source: Observable<UserTask[]>): void {
    this._pending++;
    source.pipe(takeUntil(this._destroy$)).subscribe((tasks) => {
      this._pending--;
      this._tasks = [...this._tasks, ...tasks];
      this._arrange();
      this._cdr.markForCheck();
    });
  }

  private _counted<T>(
    key: string,
    source: Observable<T[]>,
    open: (rows: T[]) => string[]
  ): Observable<UserTask[]> {
    const task = (count: number | null, oldest: string | null) => [
      { key, count, oldest, game_operations: [] },
    ];
    return source.pipe(
      map((rows) => {
        const dates = open(rows);
        return task(dates.length, [...dates].sort()[0] ?? null);
      }),
      catchError(() => of(task(null, null)))
    );
  }

  private _arrange(): void {
    const tiles = this._tasks
      .filter((task) => !!TARGETS[task.key])
      .map((task) => {
        const target = TARGETS[task.key];
        return {
          ...task,
          link: target.link,
          params: target.params?.(task) ?? {},
        };
      });
    this.done = tiles.filter((tile) => tile.count === 0);
    this.sections = GROUPS.map((group) => ({
      group,
      tiles: tiles.filter(
        (tile) => tile.count !== 0 && TARGETS[tile.key].group === group
      ),
    })).filter((section) => section.tiles.length > 0);
  }
}

/**
 * Spieltage je Mannschaft, zu denen jetzt eine Rückmeldung möglich ist. Gleiche
 * Regel wie `TeamGameDaysComponent.canConfirm`.
 */
function openGameDayReports(days: TeamGameDay[]): string[] {
  return days
    .filter(
      (day) =>
        day.checklist_required &&
        !day.auto_confirmed &&
        !isFuture(day.confirmable_from)
    )
    .flatMap((day) =>
      day.my_teams.filter((team) => !team.confirmed_at).map(() => day.date)
    );
}

/** Gleiche Regel wie `RefereeFeedbackComponent.notYetFillable`. */
function openFeedbacks(games: RefereeFeedbackGame[]): string[] {
  return games
    .filter(
      (game) =>
        !game.done && !game.dismissed_at && !isFuture(game.fillable_from)
    )
    .map((game) => game.date);
}

function isFuture(iso: string | null | undefined): boolean {
  return !!iso && new Date(iso).getTime() > Date.now();
}
