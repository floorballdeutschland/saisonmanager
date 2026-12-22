import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of, Subject, throwError } from 'rxjs';
import { FeedbackCommentsService, NotificationService } from '@floorball/core';
import { FeedbackComment } from '@floorball/types';
import { getTranslocoTestingModule } from 'src/app/_modules/_core/_i18n/transloco-testing';

import { FeedbackCommentsIndexComponent } from './feedback-comments-index.component';

describe('FeedbackCommentsIndexComponent (Filter)', () => {
  let fixture: ComponentFixture<FeedbackCommentsIndexComponent>;
  let component: FeedbackCommentsIndexComponent;
  let service: jasmine.SpyObj<FeedbackCommentsService>;

  const comment = (id: number, team_name: string | null): FeedbackComment => ({
    id,
    game_id: id,
    team_name,
    themes: [],
  });

  beforeEach(() => {
    service = jasmine.createSpyObj('FeedbackCommentsService', [
      'getComments',
      'getThemes',
      'getRefereeTags',
      'getStats',
    ]);
    service.getThemes.and.returnValue(of([]));
    service.getRefereeTags.and.returnValue(of([]));
    service.getStats.and.returnValue(
      of({ filters: {}, themes: [], time_series: [] })
    );
    service.getComments.and.returnValue(
      of([
        { ...comment(1, 'Team B'), league_id: 10, league: 'Bundesliga' },
        comment(2, 'Team A'),
        comment(3, 'Team B'),
        comment(4, null),
      ])
    );

    TestBed.configureTestingModule({
      imports: [FormsModule, getTranslocoTestingModule()],
      declarations: [FeedbackCommentsIndexComponent],
      providers: [
        { provide: FeedbackCommentsService, useValue: service },
        { provide: NotificationService, useValue: {} },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(FeedbackCommentsIndexComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('bietet jede Mannschaft mit Abgabe einmal und sortiert an', () => {
    const options = fixture.nativeElement.querySelectorAll(
      '#feedback-filter-team option'
    );
    expect(component.teamNames).toEqual(['Team A', 'Team B']);
    expect(options.length).toBe(3);
  });

  it('ergänzt die Saison nur bei gleichnamigen Ligen', () => {
    const inLeague = (
      id: number,
      league_id: number,
      league: string,
      season_name: string
    ): FeedbackComment => ({
      ...comment(id, 'Team A'),
      league_id,
      league,
      season_name,
    });
    service.getComments.and.returnValue(
      of([
        inLeague(1, 20, 'Pokal', '2026/2027'),
        inLeague(2, 10, 'Bundesliga', '2026/2027'),
        inLeague(3, 11, 'Bundesliga', '2025/2026'),
        inLeague(4, 20, 'Pokal', '2026/2027'),
      ])
    );

    component.resetFilter();

    expect(component.leagues).toEqual([
      { id: 11, label: 'Bundesliga (2025/2026)' },
      { id: 10, label: 'Bundesliga (2026/2027)' },
      { id: 20, label: 'Pokal' },
    ]);

    service.getComments.and.returnValue(
      of([inLeague(2, 10, 'Bundesliga', '2026/2027')])
    );
    component.filter.league_id = 10;
    component.apply();

    expect(service.getComments.calls.mostRecent().args[0]?.league_id).toBe(10);
    expect(component.leagues.length).toBe(3);
  });

  it('schickt Team und Schiedsrichternummern mit und behält die Teamauswahl', () => {
    service.getComments.and.returnValue(of([comment(2, 'Team A')]));
    component.filter.team_name = 'Team A';
    component.filter.license_numbers = ' 123, 456 ';

    component.apply();

    expect(service.getComments.calls.mostRecent().args[0]).toEqual(
      jasmine.objectContaining({
        team_name: 'Team A',
        license_numbers: '123, 456',
      })
    );
    expect(component.teamNames).toEqual(['Team A', 'Team B']);
  });

  it('setzt die Filter zurück', () => {
    component.filter.league_id = 10;
    component.filter.team_name = 'Team A';
    component.filter.license_numbers = '123';

    component.resetFilter();

    const sent = service.getComments.calls.mostRecent().args[0];
    expect(sent?.team_name).toBeNull();
    expect(sent?.license_numbers).toBeNull();
    expect(sent?.league_id).toBeNull();
  });

  it('verbindet die Felder der Oberfläche mit dem Filter', async () => {
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    for (const id of ['league', 'team']) {
      const select = el.querySelector<HTMLSelectElement>(
        `#feedback-filter-${id}`
      )!;
      select.selectedIndex = 1;
      select.dispatchEvent(new Event('change'));
    }
    const input = el.querySelector<HTMLInputElement>(
      '#feedback-filter-license-numbers'
    )!;
    input.value = '123, 45o';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(component.invalidLicenseNumbers).toBe('45o');
    expect(
      el.querySelector('#feedback-filter-license-numbers-hint')
    ).not.toBeNull();

    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }));

    expect(service.getComments).toHaveBeenCalledTimes(2);
    expect(service.getComments.calls.mostRecent().args[0]).toEqual(
      jasmine.objectContaining({
        league_id: 10,
        team_name: 'Team A',
        license_numbers: '123, 45o',
      })
    );
  });

  it('lädt die ausgeblendete Auswertung nach einem Filterwechsel neu', () => {
    component.toggleStats();
    component.toggleStats();
    component.filter.team_name = 'Team A';
    component.filter.license_numbers = '123';
    component.filter.league_id = 10;
    component.apply();
    expect(service.getStats).toHaveBeenCalledTimes(1);

    component.toggleStats();

    expect(service.getStats).toHaveBeenCalledTimes(2);
    expect(service.getStats.calls.mostRecent().args[0]).toEqual(
      jasmine.objectContaining({
        league_id: 10,
        team_name: 'Team A',
        license_numbers: '123',
      })
    );
  });

  it('zeigt nach gescheiterter Auswertung keine alten Zahlen', () => {
    component.toggleStats();
    service.getStats.and.returnValue(throwError(() => new Error('500')));

    component.apply();

    expect(component.stats).toBeNull();
    expect(component.statsError).toBeTrue();
    expect(component.statsLoading).toBeFalse();
  });

  it('verwirft eine überholte Antwort, nutzt sie aber für die Auswahl', () => {
    const slow = new Subject<FeedbackComment[]>();
    service.getComments.and.returnValue(slow);
    component.resetFilter();
    service.getComments.and.returnValue(of([comment(2, 'Team A')]));
    component.filter.team_name = 'Team A';
    component.apply();

    slow.next([comment(2, 'Team A'), comment(5, 'Team C')]);

    expect(component.comments.map((c) => c.id)).toEqual([2]);
    expect(component.teamNames).toEqual(['Team A', 'Team C']);
  });

  it('holt die Auswahl nach, wenn der ungefilterte Abruf scheiterte', () => {
    component.teamNames = [];
    service.getComments.and.returnValue(throwError(() => new Error('500')));
    component.resetFilter();
    expect(component.loadError).toBeTrue();

    service.getComments.and.returnValue(of([comment(2, 'Team A')]));
    component.filter.license_numbers = '123';
    component.apply();

    expect(component.loadError).toBeFalse();
    expect(component.teamNames).toEqual(['Team A']);
  });
});
