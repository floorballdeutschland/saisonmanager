import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { BehaviorSubject } from 'rxjs';

import { TournamentFinalStandingComponent } from './tournament-final-standing.component';
import { SessionService } from '@floorball/core';
import { FinalStanding, FinalStandingPlace, User } from '@floorball/types';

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

  it('nennt je Platz das entscheidende Spiel mit Ergebnis', () => {
    component.standing = standing({
      places: [
        place({
          team_name: 'Gast',
          source: {
            kind: 'game',
            game_id: 1,
            game_number: '12',
            title: 'Finale',
            result_string: '3:5',
          },
        }),
      ],
    });
    fixture.detectChanges();

    expect(texts('place-label')).toEqual(['1.']);
    expect(texts('team-name')).toEqual(['Gast']);
    expect(texts('source')).toEqual(['Finale, 3:5']);
  });

  it('schreibt einen geteilten Platz nur einmal', () => {
    const shared = { place_from: 5, place_to: 6, place_label: '5.–6.' };
    component.standing = standing({
      places: [
        place({ ...shared, team_id: 1 }),
        place({ ...shared, team_id: 2 }),
        place({ place_from: 7, place_to: 7, place_label: '7.', team_id: 3 }),
      ],
    });
    fixture.detectChanges();

    expect(texts('place-label')).toEqual(['5.–6.', '', '7.']);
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

  it('kennzeichnet einen Platz unter Vorbehalt und vorläufige Plätze', () => {
    const source = {
      kind: 'game' as const,
      game_id: 1,
      game_number: '12',
      title: 'Spiel um Platz 5',
      result_string: null,
    };
    component.standing = standing({
      complete: false,
      places: [
        place({
          under_reserve: true,
          source: { ...source, result_string: '2:1' },
        }),
        place({ provisional: true, source }),
      ],
    });
    fixture.detectChanges();

    const sources = texts('source');
    expect(sources[0]).toContain('unter Vorbehalt');
    expect(sources[1]).toBe('Spiel um Platz 5 – noch nicht entschieden');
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

    expect(texts('source')).toEqual(['Vorrunde, Platz 4']);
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

    expect(texts('source')).toEqual(['Gruppe A, Platz 3', 'Gruppe B, Platz 3']);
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
