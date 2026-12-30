import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import {
  getTranslocoTestingModule,
  NotificationService,
} from '@floorball/core';
import { ContinuationTeams } from '@floorball/types';
import { ContinuationTeamsComponent } from './continuation-teams.component';

// Zuordnung der Mannschaften einer Fortführung (api#1065).
describe('ContinuationTeamsComponent', () => {
  let fixture: ComponentFixture<ContinuationTeamsComponent>;
  let http: HttpTestingController;

  const url = (id: number) => `admin/leagues/${id}/continuation_teams.json`;

  const data: ContinuationTeams = {
    continuation_type: 'playoff',
    preround_league_ids: [1],
    teams: [
      {
        team_id: 10,
        name: 'Dieselbe',
        club_id: 1,
        form: 'same_team',
        preround_team_id: 10,
        preround_team_name: 'Dieselbe',
        preround_league_id: 1,
        proposal_team_id: null,
        proposal_team_name: null,
      },
      {
        team_id: 20,
        name: 'Eigene',
        club_id: 2,
        form: 'unmapped',
        preround_team_id: null,
        preround_team_name: null,
        preround_league_id: null,
        proposal_team_id: 21,
        proposal_team_name: 'Vorrunde',
      },
    ],
    choices: [{ team_id: 21, name: 'Vorrunde', club_id: 2, league_id: 1 }],
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        FormsModule,
        getTranslocoTestingModule(),
      ],
      declarations: [ContinuationTeamsComponent],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ContinuationTeamsComponent);
    fixture.componentInstance.leagueId = 5;
    fixture.componentInstance.ngOnChanges();
    http
      .expectOne((r) => r.method === 'GET' && r.url.endsWith(url(5)))
      .flush(data);
    fixture.detectChanges();
  });

  afterEach(() => {
    // Der Sitzungsdienst lädt beim Start init.json; für diese Specs ohne Belang.
    http.match((r) => r.url.endsWith('init.json'));
    http.verify();
  });

  it('zeigt dieselbe Mannschaft nur als Zahl und eigene Mannschaften mit Auswahl', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="same-team-count"]')).toBeTruthy();
    expect(el.querySelectorAll('[data-testid="own-team"]').length).toBe(1);
    expect(fixture.componentInstance.dirty).toBeFalse();
  });

  it('übernimmt Vorschläge und speichert die Zuordnung', () => {
    const c = fixture.componentInstance;
    expect(c.hasProposals).toBeTrue();
    c.applyProposals();
    expect(c.selection[20]).toBe(21);
    expect(c.dirty).toBeTrue();

    c.save();
    const req = http.expectOne(
      (r) => r.method === 'PUT' && r.url.endsWith(url(5))
    );
    expect(req.request.body).toEqual({ mappings: { 20: 21 } });
    req.flush({ teams: [] });
    http
      .expectOne((r) => r.method === 'GET' && r.url.endsWith(url(5)))
      .flush(data);
  });
  // api#1079: Neu dazugekommene Mannschaften ausdrücklich ohne Vorrunde.
  it('kennzeichnet eine Mannschaft als neu, ohne Vorrunde', () => {
    const c = fixture.componentInstance;
    c.selection[20] = 'new';
    expect(c.dirty).toBeTrue();

    c.save();
    const req = http.expectOne(
      (r) => r.method === 'PUT' && r.url.endsWith(url(5))
    );
    expect(req.request.body).toEqual({ mappings: { 20: 'new' } });
    req.flush({ teams: [] });
    http
      .expectOne((r) => r.method === 'GET' && r.url.endsWith(url(5)))
      .flush({
        ...data,
        teams: [
          data.teams[0],
          { ...data.teams[1], form: 'new_team', proposal_team_id: null },
        ],
      });
    fixture.detectChanges();

    expect(c.selection[20]).toBe('new');
    expect(c.dirty).toBeFalse();
    expect(c.hasProposals).toBeFalse();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('[data-testid="own-team"]').length).toBe(1);
    expect(el.textContent).not.toContain('licenseAdmin.continuation.unmapped');
  });

  // api#1079: Kette endet an einer Zwischenstufe ohne Zuordnung.
  it('zeigt den Hinweis, wenn die Kette an einer Stufe ohne Zuordnung endet', () => {
    const c = fixture.componentInstance;
    c.ngOnChanges();
    http
      .expectOne((r) => r.method === 'GET' && r.url.endsWith(url(5)))
      .flush({
        ...data,
        teams: [
          data.teams[0],
          {
            ...data.teams[1],
            form: 'mapped',
            preround_team_id: 21,
            preround_team_name: 'Vorrunde',
            proposal_team_id: null,
            chain_gap: true,
          },
        ],
      });
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(c.hasChainGap).toBeTrue();
    expect(el.querySelector('[data-testid="chain-gap-hint"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="chain-gap"]')).toBeTruthy();
  });

  // Review 30.12.2026: Die Absage meldet der ErrorInterceptor, die
  // Komponente nicht noch einmal.
  it('meldet einen Fehler beim Speichern nicht doppelt', () => {
    const c = fixture.componentInstance;
    const notification = TestBed.inject(NotificationService);
    const errorSpy = spyOn(notification, 'error');
    c.applyProposals();
    c.save();
    http
      .expectOne((r) => r.method === 'PUT' && r.url.endsWith(url(5)))
      .flush({ message: 'nein' }, { status: 422, statusText: 'Unprocessable' });
    expect(c.saving).toBeFalse();
    expect(errorSpy).not.toHaveBeenCalled();
  });
});
