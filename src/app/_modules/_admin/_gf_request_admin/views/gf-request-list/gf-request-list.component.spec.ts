import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { of } from 'rxjs';
import { SessionService, getTranslocoTestingModule } from '@floorball/core';
import { GfRequestListComponent } from './gf-request-list.component';

const request = {
  id: 7,
  kind: 'second_license',
  status: 'pending_consents',
  status_label: 'wartet auf Zustimmungen',
  player_id: 1,
  player_name: 'A B',
  season_id: '18',
  female: false,
  license_id: 'x',
  team_id: 2,
  team_name: 'Team B',
  league_name: 'VL',
  existing_license_id: 'y',
  existing_team_id: 3,
  existing_team_name: 'Team A',
  existing_league_name: 'RL',
  requested_role: 'zweitlizenz',
  created_at: null,
  decided_at: null,
  decision_reason: null,
  consents: [
    {
      id: 11,
      party: 'game_operation',
      label: 'SBK',
      club_id: null,
      game_operation_id: 1,
      status: 'pending',
      via: null,
      decided_at: null,
      reason: null,
      email_present: false,
      document: false,
      may_decide: true,
      may_resend: true,
    },
  ],
};

describe('GfRequestListComponent', () => {
  let httpMock: HttpTestingController;

  function setup(permissions: Record<string, boolean>) {
    TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        FormsModule,
        getTranslocoTestingModule({ de: {} }),
      ],
      declarations: [GfRequestListComponent],
      providers: [
        {
          provide: SessionService,
          useValue: { currentUser$: of({ permissions }) },
        },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(GfRequestListComponent);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    httpMock.match((r) => r.url.includes('init.json'));
    httpMock.verify();
  });

  it('fragt ohne SBK-Recht nur die Vereinsliste ab', () => {
    const fixture = setup({});
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([request]);
    httpMock.expectNone((r) => r.url.includes('admin/gf_license_requests'));
    expect(fixture.componentInstance.sbkRequests).toBeNull();
    expect(fixture.componentInstance.clubRequests.length).toBe(1);
  });

  it('verlangt bei Ablehnung durch die SBK einen Grund', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([request]);
    const component = fixture.componentInstance;
    const consent = component.sbkRequests![0].consents[0];

    component.decideSbk(consent, false);
    httpMock.expectNone((r) => r.url.includes('decide'));

    component.reasons['c11'] = 'Kontingent';
    component.decideSbk(consent, false);
    const req = httpMock.expectOne((r) =>
      r.url.includes('admin/gf_license_consents/11/decide.json')
    );
    expect(req.request.body).toEqual({ given: false, reason: 'Kontingent' });
    req.flush(request);
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([]);
  });

  it('sendet eine Anfrage erneut an eine geänderte Adresse', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([request]);
    const component = fixture.componentInstance;
    const consent = component.sbkRequests![0].consents[0];
    component.resendEmails[consent.id] = ' neu@example.org ';

    component.resend(consent);
    const req = httpMock.expectOne((r) =>
      r.url.includes('admin/gf_license_consents/11/resend.json')
    );
    expect(req.request.body).toEqual({ email: 'neu@example.org' });
    req.flush(request);
    expect(component.resendEmails[consent.id]).toBe('');
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([]);
  });

  it('blendet den Vereinsbereich für die SBK ohne eigene Anträge aus', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([request]);
    expect(fixture.componentInstance.showClubSection).toBeFalse();
  });

  it('fragt vor dem Rückzug nach', () => {
    const fixture = setup({});
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([request]);
    const component = fixture.componentInstance;
    expect(component.showClubSection).toBeTrue();
    spyOn(window, 'confirm').and.returnValue(false);
    component.withdraw(component.clubRequests[0]);
    httpMock.expectNone((r) => r.url.includes('withdraw'));
  });
});
