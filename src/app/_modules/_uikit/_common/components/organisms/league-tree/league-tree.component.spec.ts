import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
import { RouterTestingModule } from '@angular/router/testing';
import { League } from '@floorball/types';
import { getTranslocoTestingModule } from '@floorball/core';
import { NormalizeLeagueRoutePipe } from '../../../pipes/normalize-league-route.pipe';
import { LeagueTreeComponent } from './league-tree.component';

function league(id: number, name: string, extra: Partial<League> = {}): League {
  return { id, name, league_ids_preround: [], ...extra } as League;
}

describe('LeagueTreeComponent (fe#724)', () => {
  let fixture: ComponentFixture<LeagueTreeComponent>;
  let component: LeagueTreeComponent;

  const herren = { league_group_id: 1, league_group_name: '1. FBL Herren' };
  const dm = { league_group_id: 2, league_group_name: 'Meisterschaften' };
  const leagues = [
    league(11, '1. FBL Herren', herren),
    league(12, 'FD-Pokal'),
    league(13, 'DM U17', dm),
    league(14, 'DM U15', dm),
    league(15, '1. FBL Herren Playoffs', {
      ...herren,
      league_ids_preround: [11],
    }),
  ];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RouterTestingModule, getTranslocoTestingModule()],
      declarations: [LeagueTreeComponent, NormalizeLeagueRoutePipe],
    }).compileComponents();
    fixture = TestBed.createComponent(LeagueTreeComponent);
    component = fixture.componentInstance;
  });

  function render(selectedLeagueId: number | null) {
    fixture.componentRef.setInput('leagues', leagues);
    fixture.componentRef.setInput('associationPath', 'fd');
    fixture.componentRef.setInput('selectedLeagueId', selectedLeagueId);
    fixture.detectChanges();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const has = (testId: string) =>
    el().querySelector(`[data-testid="${testId}"]`) !== null;

  it('öffnet nur die Gruppe der gewählten Liga', () => {
    render(15);
    expect(has('league-nav-group-1')).toBeTrue();
    expect(has('league-nav-group-2')).toBeTrue();
    expect(has('league-nav-league-15')).toBeTrue();
    expect(has('league-nav-league-13')).toBeFalse();
    expect(has('league-nav-league-12')).toBeTrue();
  });

  it('Klick auf den Gruppenkopf klappt auf und zu', () => {
    render(null);
    const button = el().querySelector(
      '[data-testid="league-nav-group-2"] button'
    ) as HTMLButtonElement;
    expect(button.getAttribute('aria-expanded')).toBe('false');

    button.click();
    fixture.detectChanges();
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(has('league-nav-league-13')).toBeTrue();

    button.click();
    fixture.detectChanges();
    expect(has('league-nav-league-13')).toBeFalse();
  });

  it('rückt die Playoffs unter der Hauptrunde ein und verlinkt mit Slug', () => {
    render(11);
    const playoffs = el().querySelector(
      '[data-testid="league-nav-league-15"]'
    ) as HTMLElement;
    expect(playoffs.classList).toContain('pl-4');
    expect(playoffs.querySelector('a')?.getAttribute('href')).toBe(
      '/fd/15-1-fbl-herren-playoffs'
    );
  });

  it('meldet den Klick auf eine Liga (mobiles Menü schließt)', () => {
    render(null);
    const clicked: League[] = [];
    component.leagueClick.subscribe((l) => clicked.push(l));
    (
      el().querySelector(
        '[data-testid="league-nav-league-12"] a'
      ) as HTMLElement
    ).click();
    expect(clicked.map((l) => l.id)).toEqual([12]);
  });

  it('lässt selbst geöffnete Gruppen beim Ligawechsel offen', () => {
    render(null);
    component.toggle(2);
    component.selectedLeagueId = 11;
    component.ngOnChanges({
      selectedLeagueId: new SimpleChange(null, 11, false),
    });
    expect(component.isOpen(1)).toBeTrue();
    expect(component.isOpen(2)).toBeTrue();
  });

  it('zeigt in der Gruppe die Kurzbezeichnung klein, den vollen Namen als Titel', () => {
    render(15);
    const link = el().querySelector(
      '[data-testid="league-nav-league-15"] a'
    ) as HTMLElement;
    expect(link.textContent?.trim()).toBe('Playoffs');
    expect(link.getAttribute('title')).toBe('1. FBL Herren Playoffs');
    expect(link.classList).toContain('text-sm');

    const main = el().querySelector(
      '[data-testid="league-nav-league-11"] a'
    ) as HTMLElement;
    expect(main.classList).toContain('text-sm');
    expect(main.textContent?.trim()).not.toBe('1. FBL Herren');

    const flat = el().querySelector(
      '[data-testid="league-nav-league-12"] a'
    ) as HTMLElement;
    expect(flat.classList).toContain('text-base');
    expect(flat.textContent?.trim()).toBe('FD-Pokal');
  });
});
