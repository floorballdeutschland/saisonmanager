import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { RouterModule } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import {
  getTranslocoTestingModule,
  SessionService,
  UserTask,
} from '@floorball/core';
import { environment } from 'src/environments/environment';
import { TaskListComponent } from './task-list.component';

function task(overrides: Partial<UserTask>): UserTask {
  return {
    key: 'transfer_club',
    count: 1,
    oldest: null,
    game_operations: [],
    ...overrides,
  };
}

describe('TaskListComponent', () => {
  let fixture: ComponentFixture<TaskListComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  async function render(permissions: Record<string, boolean> = {}) {
    await TestBed.configureTestingModule({
      imports: [
        RouterModule,
        RouterTestingModule,
        HttpClientTestingModule,
        getTranslocoTestingModule(),
      ],
      declarations: [TaskListComponent],
      providers: [
        {
          provide: SessionService,
          useValue: { currentUserValue: { permissions } },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TaskListComponent);
    http = TestBed.inject(HttpTestingController);
    el = fixture.nativeElement;
    fixture.detectChanges();
  }

  const answer = (path: string, body: unknown) => {
    http.expectOne(environment.apiURL + path).flush(body as object);
    fixture.detectChanges();
  };
  const find = (testId: string) =>
    el.querySelector<HTMLElement>(`[data-testid="${testId}"]`);

  afterEach(() => http.verify());

  it('gliedert offene Aufgaben und nennt Zuständigkeiten ohne offenen Vorgang getrennt', async () => {
    await render();
    expect(find('tasks-loading')).not.toBeNull();
    answer('user/tasks', {
      tasks: [
        task({ key: 'license_requests', count: 7, express: 2, waiting: 3 }),
        task({ key: 'transfer_association', count: 1 }),
        task({ key: 'player_change_requests', count: 0 }),
      ],
    });

    expect(find('tasks-loading')).toBeNull();
    expect(
      find('section-consent')?.querySelector(
        '[data-testid="task-transfer_association"]'
      )
    ).not.toBeNull();
    const licenses = find('task-license_requests');
    expect(licenses?.textContent).toContain('7');
    expect(licenses?.textContent).toContain('tasks.express');
    expect(licenses?.textContent).toContain('tasks.waiting');
    expect(licenses?.getAttribute('href')).toBe(
      '/verwaltung/lizenzwesen/verband?status=beantragt'
    );
    expect(find('task-player_change_requests')).toBeNull();
    expect(find('tasks-done')?.textContent).toContain('player_change_requests');
  });

  it('führt zu den Spielberichten mit demselben Zeitraum, der gezählt wurde', async () => {
    await render();
    answer('user/tasks', {
      tasks: [
        task({ key: 'match_reports_open', count: 2, until: '2026-12-30' }),
      ],
    });

    expect(find('task-match_reports_open')?.getAttribute('href')).toBe(
      '/verwaltung/spielberichte?status=open&vermerk=offen&bis=2026-12-30'
    );
  });

  it('sagt, wenn nichts offen ist', async () => {
    await render();
    answer('user/tasks', { tasks: [task({ count: 0 })] });

    expect(find('tasks-nothing-open')).not.toBeNull();
    expect(find('tasks-done')).not.toBeNull();
  });

  it('zeigt eine nicht ermittelbare Zahl als „?“ statt als erledigt', async () => {
    await render();
    answer('user/tasks', { tasks: [task({ count: null })] });

    expect(find('task-transfer_club')?.textContent).toContain('?');
    expect(find('task-transfer_club')?.textContent).toContain(
      'tasks.countUnknown'
    );
    expect(find('tasks-nothing-open')).toBeNull();
  });

  it('meldet einen Ladefehler und lädt auf Wunsch neu', async () => {
    await render();
    http
      .expectOne(environment.apiURL + 'user/tasks')
      .flush('x', { status: 500, statusText: 'Fehler' });
    fixture.detectChanges();
    expect(find('tasks-nothing-open')).toBeNull();

    find('tasks-error')?.querySelector('button')?.click();
    answer('user/tasks', { tasks: [] });
    expect(find('tasks-error')).toBeNull();
    expect(find('tasks-nothing-open')).not.toBeNull();
  });

  it('übergeht Aufgabenarten, die diese Oberfläche nicht kennt', async () => {
    await render();
    answer('user/tasks', { tasks: [task({ key: 'kuenftig', count: 4 })] });
    expect(find('tasks-nothing-open')).not.toBeNull();
  });

  it('zählt Spieltagsberichte und Schiri-Feedback wie die Reiter der Spieltagsaufgaben', async () => {
    await render({
      menu_item_team_game_days: true,
      menu_item_referee_feedback: true,
    });
    const past = '2020-01-01T10:00:00Z';
    const future = '2999-01-01T10:00:00Z';
    const day = (o: object) => ({
      id: 1,
      date: '2020-01-01',
      checklist_required: true,
      auto_confirmed: false,
      confirmable_from: past,
      my_teams: [{ team_id: 1, confirmed_at: null }],
      ...o,
    });
    answer('user/tasks', { tasks: [] });
    // Solange etwas laedt, keine Entwarnung.
    expect(find('tasks-nothing-open')).toBeNull();
    answer('user/team_game_days', [
      day({}),
      day({ confirmable_from: future }),
      day({ auto_confirmed: true }),
      day({ checklist_required: false }),
      day({ my_teams: [{ team_id: 1, confirmed_at: past }] }),
    ]);
    answer('user/referee_feedbacks', [
      { date: '2020-01-01', done: false, fillable_from: past },
      { date: '2020-01-01', done: false, fillable_from: null },
      { date: '2020-01-01', done: false, fillable_from: future },
      { date: '2020-01-01', done: true, fillable_from: past },
    ]);

    expect(find('task-game_day_reports')?.textContent).toContain('1');
    expect(find('task-game_day_reports')?.getAttribute('href')).toBe(
      '/verein/spieltag?reiter=auswaerts'
    );
    expect(find('task-referee_feedback')?.textContent).toContain('2');
  });

  it('rechnet das Alter in vollen Tagen', async () => {
    await render();
    answer('user/tasks', { tasks: [] });
    const ago = (hours: number) =>
      task({ oldest: new Date(Date.now() - hours * 3_600_000).toISOString() });
    const component = fixture.componentInstance;
    expect(component.ageInDays(ago(5))).toBe(0);
    expect(component.ageInDays(ago(49))).toBe(2);
    expect(component.ageInDays(task({}))).toBeNull();
  });
});
