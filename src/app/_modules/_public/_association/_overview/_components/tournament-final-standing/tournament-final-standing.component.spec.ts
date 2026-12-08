import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';

import { TournamentFinalStandingComponent } from './tournament-final-standing.component';
import { SessionService } from '@floorball/core';
import {
  FinalStanding,
  FinalStandingPlace,
  GameScheduleEntry,
  User,
} from '@floorball/types';

describe('TournamentFinalStandingComponent', () => {
  let fixture: ComponentFixture<TournamentFinalStandingComponent>;
  let component: TournamentFinalStandingComponent;
  let currentUser$: BehaviorSubject<User | null>;

  const place = (partial: Partial<FinalStandingPlace>): FinalStandingPlace => ({
    place_from: 1,
    place_to: 1,
    place_label: '1.',
    team_id: 1,
    team_name: 'Team',
    provisional: false,
    under_reserve: false,
    source: null,
    ...partial,
  });

  const standing = (partial: Partial<FinalStanding>): FinalStanding => ({
    available: true,
    complete: true,
    teams_count: 0,
    places: [],
    issues: [],
    ...partial,
  });

  // Spiel um Platz 3: MFBC (Heim, 11) 7:8 n.V. Griedel (Gast, 12).
  const match = (partial: Partial<GameScheduleEntry> = {}) =>
    ({
      game_id: 1,
      home_team_id: 11,
      home_team_name: 'MFBC',
      guest_team_id: 12,
      guest_team_name: 'Griedel',
      ended: true,
      result: {
        home_goals: 7,
        guest_goals: 8,
        postfix: { short: 'n.V.', long: 'nach Verlängerung' },
      },
      ...partial,
    }) as unknown as GameScheduleEntry;

  const gameSource = {
    kind: 'game' as const,
    game_id: 1,
    game_number: '17',
    title: 'Spiel um Platz 3',
    result_string: '7:8 n.V.',
  };

  const texts = (selector: string) =>
    fixture.debugElement
      .queryAll(By.css(`[data-test="${selector}"]`))
      .map((el) => (el.nativeElement as HTMLElement).textContent?.trim());

  beforeEach(async () => {
    currentUser$ = new BehaviorSubject<User | null>(null);
    await TestBed.configureTestingModule({
      declarations: [TournamentFinalStandingComponent],
      providers: [{ provide: SessionService, useValue: { currentUser$ } }],
    }).compileComponents();

    fixture = TestBed.createComponent(TournamentFinalStandingComponent);
    component = fixture.componentInstance;
  });

  it('zeigt das Ergebnis aus Sicht des Teams mit Gegner', () => {
    component.matches = [match()];
    component.standing = standing({
      places: [
        place({ team_id: 12, team_name: 'Griedel', source: gameSource }),
        place({
          place_from: 4,
          place_to: 4,
          place_label: '4.',
          team_id: 11,
          team_name: 'MFBC',
          source: gameSource,
        }),
      ],
    });
    fixture.detectChanges();

    expect(texts('team-name')).toEqual(['Griedel', 'MFBC']);
    expect(texts('source')).toEqual([
      'Spiel um Platz 3 · 8:7 n.V. gegen MFBC',
      'Spiel um Platz 3 · 7:8 n.V. gegen Griedel',
    ]);
  });

  it('nennt bei einem offenen Spiel den Gegner und „noch offen"', () => {
    component.matches = [match({ ended: false, result: undefined })];
    component.standing = standing({
      complete: false,
      places: [place({ team_id: 11, provisional: true, source: gameSource })],
    });
    fixture.detectChanges();

    expect(texts('source')).toEqual([
      'Spiel um Platz 3 gegen Griedel · noch offen',
    ]);
  });

  it('fällt ohne Spielplan-Eintrag auf die Angabe der API zurück', () => {
    component.matches = [];
    component.standing = standing({
      places: [place({ team_id: 12, source: gameSource })],
    });
    fixture.detectChanges();

    expect(texts('source')).toEqual(['Spiel um Platz 3 · 7:8 n.V.']);
  });

  it('schreibt einen geteilten Platz in jede Zeile', () => {
    const shared = { place_from: 5, place_to: 6, place_label: '5.–6.' };
    component.standing = standing({
      places: [
        place({ ...shared, team_id: 1 }),
        place({ ...shared, team_id: 2 }),
        place({ place_from: 7, place_to: 7, place_label: '7.', team_id: 3 }),
      ],
    });
    fixture.detectChanges();

    expect(texts('place-label')).toEqual(['5.–6.', '5.–6.', '7.']);
  });

  it('zeigt offene Plätze als Strich und den Hinweis auf fehlende Entscheidungen', () => {
    component.standing = standing({
      complete: false,
      places: [place({ team_id: null, team_name: undefined })],
    });
    fixture.detectChanges();

    expect(texts('team-name')).toEqual(['–']);
    expect(texts('not-complete').length).toBe(1);
  });

  it('kennzeichnet einen Platz unter Vorbehalt', () => {
    component.matches = [match()];
    component.standing = standing({
      places: [place({ team_id: 12, under_reserve: true, source: gameSource })],
    });
    fixture.detectChanges();

    expect(texts('source')[0]).toContain('unter Vorbehalt');
  });

  it('nennt den Gruppenplatz, bei einer Gruppe als Vorrunde', () => {
    component.standing = standing({
      places: [
        place({
          source: { kind: 'group', group_name: 'Gruppe A', position: 4 },
        }),
      ],
    });
    fixture.detectChanges();

    expect(texts('source')).toEqual(['Vorrunde, 4. Platz']);
  });

  it('nennt bei mehreren Gruppen die Gruppe', () => {
    component.standing = standing({
      places: [
        place({
          source: { kind: 'group', group_name: 'Gruppe A', position: 3 },
        }),
        place({
          source: { kind: 'group', group_name: 'Gruppe B', position: 3 },
        }),
      ],
    });
    fixture.detectChanges();

    expect(texts('source')).toEqual([
      'Gruppe A, 3. Platz',
      'Gruppe B, 3. Platz',
    ]);
  });

  describe('Hinweise für die Spielleitung', () => {
    beforeEach(() => {
      component.standing = standing({
        issues: [{ level: 'error', message: 'Plätze überschneiden sich' }],
      });
    });

    it('bleiben der Öffentlichkeit verborgen', () => {
      fixture.detectChanges();
      expect(texts('issues').length).toBe(0);
    });

    it('sieht, wer Ligen verwaltet', () => {
      currentUser$.next({
        permissions: { menu_item_league_admin: true },
      } as unknown as User);
      fixture.detectChanges();

      expect(texts('issues')[0]).toContain('Plätze überschneiden sich');
    });
  });
});
