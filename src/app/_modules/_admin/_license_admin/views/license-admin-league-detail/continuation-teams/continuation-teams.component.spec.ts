import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { getTranslocoTestingModule } from '@floorball/core';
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
});
