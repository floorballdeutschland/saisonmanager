import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { of } from 'rxjs';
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
    service.getComments.and.returnValue(
      of([
        comment(1, 'Team B'),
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

  it('setzt beide Filter zurück', () => {
    component.filter.team_name = 'Team A';
    component.filter.license_numbers = '123';

    component.resetFilter();

    const sent = service.getComments.calls.mostRecent().args[0];
    expect(sent?.team_name).toBeNull();
    expect(sent?.license_numbers).toBeNull();
  });
});
