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

  function loadSbk(permissions: Record<string, boolean>) {
    const fixture = setup(permissions);
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([request]);
    return fixture;
  }

  function flushReload() {
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([]);
  }

  it('Admin sendet eine Anfrage erneut an eine geänderte Adresse', () => {
    const component = loadSbk({
      menu_item_transfer_requests_sbk: true,
      admin: true,
    }).componentInstance;
    const consent = component.sbkRequests![0].consents[0];
    component.resendEmails['s' + consent.id] = ' neu@example.org ';

    component.resend(consent);
    const req = httpMock.expectOne((r) =>
      r.url.includes('admin/gf_license_consents/11/resend.json')
    );
    expect(req.request.body).toEqual({ email: 'neu@example.org' });
    req.flush(request);
    expect(component.resendEmails['s' + consent.id]).toBe('');
    flushReload();
  });

  it('SBK sendet nur an die hinterlegte Adresse', () => {
    const fixture = loadSbk({ menu_item_transfer_requests_sbk: true });
    fixture.detectChanges();
    const component = fixture.componentInstance;
    const consent = component.sbkRequests![0].consents[0];
    component.resendEmails['s' + consent.id] = 'sbk@example.org';
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="gf-resend-email"]')).toBeNull();

    component.resend(consent);
    const req = httpMock.expectOne((r) =>
      r.url.includes('admin/gf_license_consents/11/resend.json')
    );
    expect(req.request.body.email).toBeUndefined();
    req.flush(request);
    flushReload();
  });

  it('Verein sendet die Anfrage an die Person an eine neue Adresse', () => {
    const personRequest = {
      ...request,
      consents: [
        {
          ...request.consents[0],
          id: 12,
          party: 'person' as const,
          may_decide: false,
          may_resend: true,
        },
      ],
    };
    const fixture = setup({});
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([personRequest]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(
      el.querySelector('[data-testid="gf-resend-person-email"]')
    ).toBeTruthy();
    const component = fixture.componentInstance;
    const consent = component.clubRequests[0].consents[0];

    component.resendPerson(consent);
    httpMock.expectNone((r) => r.url.includes('resend'));

    component.resendEmails['p' + consent.id] = 'eltern@example.org';
    component.resendPerson(consent);
    const req = httpMock.expectOne((r) =>
      r.url.includes('user/gf_license_consents/12/resend.json')
    );
    expect(req.request.body).toEqual({ email: 'eltern@example.org' });
    req.flush(personRequest);
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
  });

  function personRequestWith(extra: Record<string, unknown>) {
    return {
      ...request,
      consents: [
        {
          ...request.consents[0],
          id: 12,
          party: 'person' as const,
          may_decide: false,
          ...extra,
        },
      ],
    };
  }

  it('Verein sendet ohne neue Adresse an die hinterlegte', () => {
    const personRequest = personRequestWith({
      may_resend: true,
      email_present: true,
    });
    const fixture = setup({});
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([personRequest]);
    const component = fixture.componentInstance;
    component.resendPerson(component.clubRequests[0].consents[0]);
    const req = httpMock.expectOne((r) =>
      r.url.includes('user/gf_license_consents/12/resend.json')
    );
    expect(req.request.body).toEqual({});
    req.flush(personRequest);
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
  });

  it('zeigt der SBK Adressänderung und Vereinskonto-Adresse', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([]);
    httpMock
      .expectOne((r) => r.url.includes('admin/gf_license_requests.json'))
      .flush([
        personRequestWith({
          email_changed_at: '2026-12-23T10:00:00+01:00',
          email_changed_by_name: 'Vera Verein',
          club_account_address: true,
        }),
      ]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="gf-email-changed"]')).toBeTruthy();
    expect(
      el.querySelector('[data-testid="gf-club-account-address"]')
    ).toBeTruthy();
  });

  it('lädt das Dokument mit Dateinamen herunter', () => {
    const personRequest = personRequestWith({
      document: true,
      may_download: true,
    });
    const fixture = setup({});
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([personRequest]);
    const component = fixture.componentInstance;
    spyOn(URL, 'createObjectURL').and.returnValue('blob:x');
    let downloaded = '';
    let inDom = false;
    spyOn(HTMLAnchorElement.prototype, 'click').and.callFake(function (
      this: HTMLAnchorElement
    ) {
      downloaded = this.download;
      inDom = document.body.contains(this);
    });

    component.openDocument(component.clubRequests[0].consents[0]);
    httpMock
      .expectOne((r) => r.url.includes('gf_license_consents/12/document'))
      .flush(new Blob(['x'], { type: 'application/pdf' }), {
        headers: {
          'Content-Disposition':
            'attachment; filename="z.pdf"; filename*=UTF-8\'\'Zustimmung%20M%C3%BCller.pdf',
        },
      });
    expect(downloaded).toBe('Zustimmung Müller.pdf');
    expect(inDom).toBeTrue();

    component.openDocument(component.clubRequests[0].consents[0]);
    httpMock
      .expectOne((r) => r.url.includes('gf_license_consents/12/document'))
      .flush(new Blob(['x'], { type: 'image/png' }));
    expect(downloaded).toBe(
      'zustimmung.png',
      'ohne Header: Endung aus dem Typ'
    );
  });

  it('zeigt das Dokument in der Vereinsliste nur mit may_download', () => {
    const fixture = setup({});
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([personRequestWith({ document: true, may_download: false })]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).not.toContain('gfRequest.document');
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
