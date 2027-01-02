import { ChangeDetectorRef, NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { of } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import {
  AssociationService,
  SessionService,
  getTranslocoTestingModule,
} from '@floorball/core';
import {
  RouterModule,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { GfPersonFormComponent } from '../gf-person-form/gf-person-form.component';
import { GfCorrectionFormComponent } from '../gf-correction-form/gf-correction-form.component';
import { GfRequestListComponent } from './gf-request-list.component';

const request = {
  id: 7,
  number: 'ZLA-0007',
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
        RouterModule,
        getTranslocoTestingModule({ de: {} }),
      ],
      declarations: [
        GfRequestListComponent,
        GfPersonFormComponent,
        GfCorrectionFormComponent,
      ],
      providers: [
        provideRouter([]),
        {
          provide: SessionService,
          useValue: { currentUser$: of({ permissions }) },
        },
        {
          provide: AssociationService,
          useValue: {
            seasons$: of([
              { id: 17, name: '2025/2026', current: false },
              { id: 18, name: '2026/2027', current: true },
              { id: 12, name: '2020/2021', current: false },
            ]),
          },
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

  const isEnvelope = (r: {
    url: string;
    params: { get(k: string): unknown };
  }) =>
    r.url.includes('admin/gf_license_requests.json') &&
    r.params.get('envelope') === 'true';

  // Hülle der SBK-/Admin-Liste (Staging-Funde 6/12): immer 200.
  function flushEnvelope(
    requests: unknown[] = [],
    flags: { sbk?: boolean; admin?: boolean } = {}
  ) {
    httpMock.expectOne(isEnvelope).flush({
      sbk: !!flags.sbk,
      admin: !!flags.admin,
      requests,
    });
  }

  function flushClub(requests: unknown[] = []) {
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush(requests);
  }

  it('zeigt ohne SBK-Recht nur die Vereinsliste, ohne 403', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([request]);
    expect(fixture.componentInstance.sbkRequests).toBeNull();
    expect(fixture.componentInstance.clubRequests.length).toBe(1);
  });

  it('richtet die Abschnitte nach der API statt nach veralteten Rechten', () => {
    // localStorage sagt „kein SBK“, die API sagt SBK (Fund 12).
    const fixture = setup({});
    flushEnvelope([request], { sbk: true });
    flushClub([]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.sbkRequests?.length).toBe(1);
    expect(component.showClubSection).toBeFalse();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="gf-sbk-heading"]')).toBeTruthy();
  });

  it('lädt für den Admin nur eine Liste mit den Vereins-Knöpfen', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    flushEnvelope(
      [
        {
          ...request,
          may_withdraw: true,
          consents: [
            {
              ...request.consents[0],
              id: 12,
              party: 'person',
              may_decide: false,
              may_resend: false,
              may_upload: true,
            },
          ],
        },
      ],
      { sbk: false, admin: true }
    );
    httpMock.expectNone((r) => r.url.includes('user/gf_license_requests'));
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.isAdmin).toBeTrue();
    expect(component.showClubSection).toBeFalse();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="gf-club-heading"]')).toBeNull();
    expect(el.querySelector('[data-testid="gf-form-open"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="gf-sbk-withdraw"]')).toBeTruthy();
  });

  it('lässt den Admin Vereins-Zustimmungen über den Vereins-Endpunkt entscheiden', () => {
    const fixture = setup({});
    flushEnvelope(
      [
        {
          ...request,
          consents: [
            {
              ...request.consents[0],
              id: 13,
              party: 'home_club',
              may_decide: false,
              may_resend: false,
              may_decide_club: true,
            },
          ],
        },
      ],
      { admin: true }
    );
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="gf-sbk-approve"]')).toBeNull();
    (
      el.querySelector('[data-testid="gf-admin-club-approve"]') as HTMLElement
    ).click();
    const req = httpMock.expectOne((r) =>
      r.url.includes('user/gf_license_consents/13/decide.json')
    );
    expect(req.request.body.given).toBeTrue();
    req.flush(request);
    flushEnvelope([], { admin: true });
  });

  it('verwirft eine überholte Antwort beim schnellen Saisonwechsel', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([]);
    const component = fixture.componentInstance;
    component.changeSeason(17);
    const stale = httpMock.expectOne(isEnvelope);
    component.changeSeason(18);
    expect(stale.cancelled).toBeTrue();
    const fresh = httpMock.expectOne(isEnvelope);
    expect(fresh.request.params.get('season_id')).toBe('18');
    fresh.flush({ sbk: false, admin: false, requests: [] });
    flushClub([request]);
    expect(component.clubRequests.length).toBe(1);
  });

  it('nimmt bei einer älteren API die blanke Liste und die Rechte', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    httpMock.expectOne(isEnvelope).flush([request]);
    flushClub([]);
    expect(fixture.componentInstance.sbkRequests?.length).toBe(1);
  });

  it('zeigt an beendeten Anträgen keine Entscheidung und „entfällt“', () => {
    const fixture = setup({});
    flushEnvelope(
      [
        {
          ...request,
          open: false,
          consents: [{ ...request.consents[0], effective_status: 'void' }],
        },
      ],
      { sbk: true }
    );
    flushClub([]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="gf-sbk-approve"]')).toBeNull();
    expect(el.textContent).toContain('gfRequest.consentStatus.void');
  });

  it('verlinkt einen entscheidungsreifen Antrag in die Lizenzverwaltung', () => {
    const fixture = setup({});
    flushEnvelope([{ ...request, status: 'ready', league_id: 2621 }], {
      sbk: true,
    });
    flushClub([]);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.showLicenseLink(component.sbkRequests![0])).toBeTrue();
    expect(
      component.showLicenseLink({
        ...component.sbkRequests![0],
        league_id: null,
      })
    ).toBeFalse();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="gf-license-link"]')).toBeTruthy();
  });

  it('fragt beide Listen für die gewählte Saison ab', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([]);
    const component = fixture.componentInstance;
    expect(component.seasons.map((s) => s.id)).toEqual([18]);

    component.changeSeason('17');
    const env = httpMock.expectOne(isEnvelope);
    expect(env.request.params.get('season_id')).toBe('17');
    env.flush({ sbk: false, admin: false, requests: [] });
    const club = httpMock.expectOne((r) =>
      r.url.includes('user/gf_license_requests.json')
    );
    expect(club.request.params.get('season_id')).toBe('17');
    club.flush([]);

    component.changeSeason(null);
    const env2 = httpMock.expectOne(isEnvelope);
    expect(env2.request.params.has('season_id')).toBeFalse();
    env2.flush({ sbk: false, admin: false, requests: [] });
    flushClub([]);
  });

  it('verlangt bei Ablehnung durch die SBK einen Grund', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    flushEnvelope([request], { sbk: true });
    flushClub([]);
    const component = fixture.componentInstance;
    const consent = component.sbkRequests![0].consents[0];

    component.decideSbk(component.sbkRequests![0], consent, false);
    httpMock.expectNone((r) => r.url.includes('decide'));

    component.reasons['c11'] = 'Kontingent';
    spyOn(window, 'confirm').and.returnValue(true);
    component.decideSbk(component.sbkRequests![0], consent, false);
    const req = httpMock.expectOne((r) =>
      r.url.includes('admin/gf_license_consents/11/decide.json')
    );
    expect(req.request.body).toEqual({ given: false, reason: 'Kontingent' });
    req.flush(request);
    flushEnvelope([], { sbk: true });
    flushClub([]);
  });

  function loadSbk(permissions: Record<string, boolean>) {
    const fixture = setup(permissions);
    const admin = !!permissions['admin'];
    flushEnvelope([request], { sbk: true, admin });
    if (!admin) flushClub([]);
    return fixture;
  }

  function flushReload(admin = false) {
    flushEnvelope([], { sbk: true, admin });
    if (!admin) flushClub([]);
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
    flushReload(true);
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
    flushEnvelope([]);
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

    component.resendEmails['p' + consent.id] = 'eltern@example.org';
    component.resendPerson(consent);
    const req = httpMock.expectOne((r) =>
      r.url.includes('user/gf_license_consents/12/resend.json')
    );
    expect(req.request.body).toEqual({ email: 'eltern@example.org' });
    req.flush(personRequest);
    flushEnvelope([]);
    flushClub([]);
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
    flushEnvelope([]);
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
    flushEnvelope([]);
    flushClub([]);
  });

  it('zeigt der SBK Adressänderung und Vereinskonto-Adresse', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    flushEnvelope(
      [
        personRequestWith({
          email_changed_at: '2026-12-23T10:00:00+01:00',
          email_changed_by_name: 'Vera Verein',
          club_account_address: true,
        }),
      ],
      { sbk: true }
    );
    flushClub([]);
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
    flushEnvelope([]);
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
    flushEnvelope([]);
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([personRequestWith({ document: true, may_download: false })]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).not.toContain('gfRequest.document');
  });

  it('blendet den Vereinsbereich für die SBK ohne eigene Anträge aus', () => {
    const fixture = setup({ menu_item_transfer_requests_sbk: true });
    flushEnvelope([request], { sbk: true });
    flushClub([]);
    expect(fixture.componentInstance.showClubSection).toBeFalse();
  });

  it('Verein lehnt nur mit Grund und nach Rückfrage ab', () => {
    const fixture = setup({});
    flushEnvelope([]);
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([request]);
    const component = fixture.componentInstance;
    const r = component.clubRequests[0];
    const consent = r.consents[0];
    const confirmSpy = spyOn(window, 'confirm').and.returnValue(false);
    component.decideClub(r, consent, false);
    expect(confirmSpy).not.toHaveBeenCalled();
    component.reasons['c11'] = 'zu viele Spiele';
    component.decideClub(r, consent, false);
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    httpMock.expectNone((q) => q.url.includes('decide'));

    confirmSpy.and.returnValue(true);
    component.decideClub(r, consent, false);
    const req = httpMock.expectOne((q) =>
      q.url.includes('user/gf_license_consents/11/decide.json')
    );
    expect(req.request.body).toEqual({
      given: false,
      reason: 'zu viele Spiele',
    });
    req.flush(request);
    flushEnvelope([]);
    httpMock
      .expectOne((q) => q.url.includes('user/gf_license_requests.json'))
      .flush([]);
  });

  it('fragt vor dem Rückzug nach', () => {
    const fixture = setup({});
    flushEnvelope([]);
    httpMock
      .expectOne((r) => r.url.includes('user/gf_license_requests.json'))
      .flush([request]);
    const component = fixture.componentInstance;
    expect(component.showClubSection).toBeTrue();
    spyOn(window, 'confirm').and.returnValue(false);
    component.withdraw(component.clubRequests[0]);
    httpMock.expectNone((r) => r.url.includes('withdraw'));
  });

  // Nachtest-Fund 35: Entscheidung mit Zeitpunkt und Stelle, Grund mit Label.
  const decided = {
    ...request,
    status: 'rejected',
    status_label: 'abgelehnt',
    open: false,
    decided_at: '2026-12-29T23:21:31Z',
    decided_by_label: 'SBK FD',
    decision_reason: 'Testbegründung',
  };

  function spyTranslate() {
    return spyOn(TestBed.inject(TranslocoService), 'translate').and.callFake(
      ((key: string) => key) as never
    );
  }

  it('Verein lädt das Formular mit Namen und Sorgerecht hoch', () => {
    const personRequest = personRequestWith({
      may_upload: true,
      may_print_form: true,
      person_minor: true,
    });
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([personRequest]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(
      el.querySelector('[data-testid="gf-form-print"]')!.getAttribute('href')
    ).toBe('/verwaltung/zweitlizenz-antraege/7/formular');
    el.querySelector<HTMLElement>('[data-testid="gf-form-open"]')!.click();
    fixture.detectChanges();
    const form = fixture.debugElement.query(
      (d) => d.componentInstance instanceof GfPersonFormComponent
    ).componentInstance as GfPersonFormComponent;
    const file = new File(['x'], 'z.pdf', { type: 'application/pdf' });
    form.file = file;
    form.signerName = ' Kim Muster ';
    expect(form.complete).toBeFalse();
    form.custody = 'joint_apart';
    expect(form.complete).toBeFalse();
    form.secondName = 'Alex Beispiel';
    form.submit();
    const req = httpMock.expectOne((r) =>
      r.url.includes('user/gf_license_consents/12/upload.json')
    );
    const body = req.request.body as FormData;
    expect(body.get('file')).toEqual(file);
    expect(body.get('signer_name')).toBe('Kim Muster');
    expect(body.get('custody')).toBe('joint_apart');
    expect(body.get('second_name')).toBe('Alex Beispiel');
    req.flush(personRequest);
    flushEnvelope([]);
    flushClub([
      personRequestWith({ document_status: 'pending', may_upload: false }),
    ]);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="gf-form-pending"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="gf-form-upload"]')).toBeNull();
  });

  it('Volljährige: Name genügt, keine Sorgerechts-Auswahl', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([personRequestWith({ may_upload: true, person_minor: false })]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLElement>('[data-testid="gf-form-open"]')!.click();
    fixture.detectChanges();
    expect(el.querySelector('fieldset')).toBeNull();
    expect(el.querySelector('[data-testid="gf-form-signer"]')).toBeTruthy();
  });

  it('SBK bestätigt das Formular oder weist es mit Grund zurück', () => {
    const pending = personRequestWith({
      document_status: 'pending',
      may_review_form: true,
      signer_name: 'Kim Muster',
      document_uploaded_at: 'v1',
    });
    const fixture = setup({});
    flushEnvelope([pending], { sbk: true });
    flushClub([]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = (id: string) =>
      el.querySelector<HTMLButtonElement>(`[data-testid="gf-form-${id}"]`)!;
    expect(
      el.querySelector('[data-testid="gf-form-signers"]')!.textContent
    ).toContain('Kim Muster');
    expect(
      el.querySelector('[data-testid="gf-form-number"]')!.textContent
    ).toContain('ZLA-0007');
    expect(button('reject').disabled).toBeTrue();
    button('accept').click();
    const accept = httpMock.expectOne((r) =>
      r.url.includes('admin/gf_license_consents/12/review_form.json')
    );
    expect(accept.request.body).toEqual({
      accept: true,
      document_uploaded_at: 'v1',
    });
    accept.flush(pending);
    flushEnvelope([pending], { sbk: true });
    flushClub([]);

    fixture.detectChanges();
    const field = el.querySelector<HTMLInputElement>(
      '[data-testid="gf-form-reject-reason"]'
    )!;
    field.value = ' Unterschrift fehlt ';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    button('reject').click();
    const reject = httpMock.expectOne((r) => r.url.includes('review_form'));
    expect(reject.request.body).toEqual({
      accept: false,
      document_uploaded_at: 'v1',
      reason: 'Unterschrift fehlt',
    });
    reject.flush(pending);
    flushEnvelope([], { sbk: true });
    flushClub([]);
  });

  it('Tausch: Formular bestätigen und zugleich zustimmen nur mit Recht dazu', () => {
    const pending = (may: boolean) =>
      personRequestWith({
        document_status: 'pending',
        may_review_form: true,
        may_accept_with_swap: may,
        document_uploaded_at: 'v1',
      });
    const fixture = setup({});
    const el: HTMLElement = fixture.nativeElement;
    const button = () =>
      el.querySelector<HTMLButtonElement>(
        '[data-testid="gf-form-accept-swap"]'
      );
    flushEnvelope([pending(true)], { sbk: true });
    flushClub([]);
    fixture.detectChanges();
    button()!.click();
    const req = httpMock.expectOne((r) => r.url.includes('review_form'));
    expect(req.request.body).toEqual({
      accept: true,
      document_uploaded_at: 'v1',
      with_swap: true,
    });
    req.flush(pending(false));
    flushEnvelope([pending(false)], { sbk: true });
    flushClub([]);
    fixture.detectChanges();
    expect(button()).toBeNull();
  });

  it('verwirft nach Upload und Zurückweisung die alte Datei und alle Eingaben', () => {
    const open = personRequestWith({ may_upload: true, person_minor: false });
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([open]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLElement>('[data-testid="gf-form-open"]')!.click();
    fixture.detectChanges();
    const form = () =>
      fixture.debugElement.query(
        (d) => d.componentInstance instanceof GfPersonFormComponent
      ).componentInstance as GfPersonFormComponent;
    const file = new File(['x'], 'alt.pdf', { type: 'application/pdf' });
    form().onFile({ target: { files: [file] } } as unknown as Event);
    form().signerName = 'Kim Muster';
    form().submit();
    const upload = () =>
      httpMock.expectOne((r) => r.url.includes('/12/upload.json'));
    // Absage: Eingaben bleiben stehen.
    upload().flush({ message: 'x' }, { status: 422, statusText: 'x' });
    fixture.detectChanges();
    expect(form().complete).toBeTrue();

    form().submit();
    upload().flush(open);
    flushEnvelope([]);
    flushClub([
      personRequestWith({
        may_upload: true,
        person_minor: false,
        document_status: 'rejected',
        document_uploaded_at: 'v1',
      }),
    ]);
    fixture.detectChanges();
    expect(form().file).toBeNull();
    expect(form().complete).toBeFalse();
    expect(el.querySelector('[data-testid="gf-form-upload"]')).toBeNull();
    expect(el.querySelector('[data-testid="gf-form-rejected"]')).toBeTruthy();
  });

  it('beteiligter Verein sieht die Namen ab dem Hochladen, nicht vorher', () => {
    setup({});
    flushEnvelope([]);
    flushClub([]);
    const names = { signer_name: 'Kim Muster', second_signer_name: 'Alex M.' };
    const signedBy = (extra: Record<string, unknown>) => {
      const fixture = TestBed.createComponent(GfPersonFormComponent);
      fixture.componentRef.setInput('request', request);
      fixture.componentRef.setInput(
        'consent',
        personRequestWith({ ...names, ...extra }).consents[0]
      );
      fixture.detectChanges();
      return fixture.nativeElement
        .querySelector('[data-testid="gf-signed-by"]')
        ?.textContent.replace(/\s+/g, ' ');
    };
    expect(signedBy({ document_status: 'pending' })).toContain(
      'Kim Muster, Alex M.'
    );
    // Nach der Bestätigung nennt die Liste die Namen, nicht doppelt.
    expect(
      signedBy({ status: 'given', document_status: 'accepted' })
    ).toBeUndefined();
    // Vorbelegter Name der zweiten Person, noch keine Zustimmung.
    expect(signedBy({ document_status: null })).toBeUndefined();
    expect(
      signedBy({ document_status: 'pending', effective_status: 'void' })
    ).toBeUndefined();
  });

  it('wählt den Antrag der Person aus der Adresse einmal vor', () => {
    spyOn(convertToParamMap({}).constructor.prototype, 'get').and.returnValue(
      '1'
    );
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([
      request,
      { ...request, id: 8, number: 'ZLA-0008', player_id: 2 },
    ]);
    const component = fixture.componentInstance;
    expect(component.search).toBe('ZLA-0007');
    expect(component.found(component.clubRequests).length).toBe(1);
    component.search = '';
    component.load();
    flushEnvelope([]);
    flushClub([request]);
    expect(component.search).toBe('');
  });

  it('SBK wartet, solange Person oder Verein fehlt', () => {
    const component = setup({}).componentInstance;
    flushEnvelope([]);
    flushClub([]);
    const go = { ...request.consents[0], party: 'game_operation' as const };
    const key = (status: string) => {
      const person = { ...go, party: 'person' as const, status };
      return component.consentStatusKey(
        { ...request, consents: [person, go] } as never,
        { ...go, status: 'pending' } as never
      );
    };
    expect(key('pending')).toBe('waiting');
    expect(key('given')).toBe('pending');
  });

  it('sucht nach Nummer, laufender Nummer und Name', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([
      { ...request, id: 42, number: 'ZLA-0042', player_name: 'Kim M' },
      { ...request, id: 142, number: 'ZLA-0142', player_name: 'Alex' },
    ]);
    const el: HTMLElement = fixture.nativeElement;
    const ids = (term: string) => {
      fixture.componentInstance.search = term;
      fixture.componentRef.injector.get(ChangeDetectorRef).markForCheck();
      fixture.detectChanges();
      return Array.from(el.querySelectorAll('[data-request-id]')).map((e) =>
        e.getAttribute('data-request-id')
      );
    };
    expect(ids('')).toEqual(['42', '142']);
    expect(ids('42')).toEqual(['42']);
    expect(ids('0042')).toEqual(['42']);
    expect(ids(' zla-0142 ')).toEqual(['142']);
    expect(ids('kim')).toEqual(['42']);
    expect(ids('99')).toEqual([]);
    expect(fixture.componentInstance.noneKey).toBe('gfRequest.noneFoundOpen');
  });

  it('beendeter Antrag: kein Hinweis auf ausstehende Bestätigung', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([
      personRequestWith({
        document_status: 'pending',
        effective_status: 'void',
      }),
    ]);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="gf-form-pending"]')
    ).toBeNull();
  });

  it('Formular gewählt: erneut senden erst mit eingetragener Adresse', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([personRequestWith({ may_resend: true, email_present: false })]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const button = el.querySelector<HTMLButtonElement>(
      '[data-testid="gf-resend-person"]'
    )!;
    expect(button.disabled).toBeTrue();
    const field = el.querySelector<HTMLInputElement>(
      '[data-testid="gf-resend-person-email"]'
    )!;
    field.value = 'neu@example.org';
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(button.disabled).toBeFalse();
  });

  it('stellt nach Rückfrage auf das Formular um', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([personRequestWith({ may_use_form: true })]);
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector(
      '[data-testid="gf-use-form"]'
    ) as HTMLButtonElement;
    const confirmSpy = spyOn(window, 'confirm').and.returnValue(false);
    button.click();
    httpMock.expectNone((r) => r.url.includes('use_form'));
    confirmSpy.and.returnValue(true);
    button.click();
    httpMock
      .expectOne((r) =>
        r.url.includes('user/gf_license_consents/12/use_form.json')
      )
      .flush(personRequestWith({}));
    flushEnvelope([]);
    flushClub([]);
  });

  it('warnt die SBK, wenn die Anfrage an das Kind selbst ging', () => {
    const fixture = setup({});
    flushEnvelope([personRequestWith({ player_address: true })], {
      sbk: true,
    });
    flushClub([]);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="gf-player-address"]')
    ).toBeTruthy();
  });

  it('zeigt den Grund der Person an der Zustimmung', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([personRequestWith({ status: 'refused', reason: 'zu viel' })]);
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('[data-testid="gf-person-reason"]')
    ).toBeTruthy();
  });

  it('nennt, wer wann und auf welchem Weg zugestimmt hat', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([]);
    const component = fixture.componentInstance;
    const translate = spyTranslate();
    const given = {
      ...personRequestWith({}).consents[0],
      status: 'given',
      via: 'upload',
      decided_at: '2027-01-03T14:05:00+01:00',
      signer_name: 'Kim Muster',
      second_signer_name: 'Alex Beispiel',
      signed_by_guardian: true,
    };
    component.signerLine(given as never);
    expect(translate).toHaveBeenCalledWith('gfRequest.signedAt', {
      at: '03.01.2027 14:05',
    });
    expect(translate).toHaveBeenCalledWith('gfRequest.signedByGuardian', {
      names: 'Kim Muster, Alex Beispiel',
    });
    expect(translate).toHaveBeenCalledWith('gfRequest.via.upload');
    expect(
      component.signerLine({ ...given, status: 'pending' } as never)
    ).toBeNull();
    expect(
      component.signerLine({ ...given, party: 'home_club' } as never)
    ).toBeNull();
  });

  it('zeigt dem Verein Zeitpunkt und Stelle der Entscheidung und den Grund', () => {
    const fixture = setup({});
    const translate = spyTranslate();
    flushEnvelope([]);
    flushClub([decided]);
    fixture.detectChanges();
    expect(translate).toHaveBeenCalledWith('gfRequest.decidedAtBy', {
      status: 'Abgelehnt',
      at: '30.12.2026 00:21',
      by: 'SBK FD',
    });
    const el: HTMLElement = fixture.nativeElement;
    expect(
      el.querySelector('[data-testid="gf-request-decision"]')
    ).toBeTruthy();
    expect(el.querySelector('[data-testid="gf-request-reason"]')).toBeTruthy();
  });

  it('nennt SBK und Admin zusätzlich die entscheidende Person', () => {
    const fixture = setup({});
    const translate = spyTranslate();
    flushEnvelope([{ ...decided, decided_by_name: 'Sina Beispiel' }], {
      sbk: true,
    });
    flushClub([]);
    fixture.detectChanges();
    expect(translate).toHaveBeenCalledWith('gfRequest.decidedAtBy', {
      status: 'Abgelehnt',
      at: '30.12.2026 00:21',
      by: 'SBK FD (Sina Beispiel)',
    });
  });

  it('zeigt ohne Stelle nur den Zeitpunkt, bei offenem Antrag nichts', () => {
    const fixture = setup({});
    flushEnvelope([]);
    flushClub([]);
    const component = fixture.componentInstance;
    const translate = spyTranslate();
    component.decisionLine({ ...decided, decided_by_label: null } as never);
    expect(translate).toHaveBeenCalledWith('gfRequest.decidedAt', {
      status: 'Abgelehnt',
      at: '30.12.2026 00:21',
    });
    expect(
      component.decisionLine({ ...request, open: true } as never)
    ).toBeNull();
  });

  it('abgelehnter Zweitlizenz-Antrag: Verein korrigiert mit neuer Rolle und Formular', async () => {
    const fixture = setup({ menu_item_gf_requests: true });
    flushEnvelope();
    flushClub([
      {
        ...request,
        status: 'rejected',
        open: false,
        awaiting_correction: true,
        may_correct: true,
        may_withdraw: true,
      },
    ]);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const q = <T extends HTMLElement>(id: string) =>
      el.querySelector(`[data-testid="${id}"]`) as T;
    expect(q('gf-awaiting-correction').textContent).toContain(
      'awaitingCorrection'
    );
    q('gf-correct-open').click();
    fixture.detectChanges();
    await fixture.whenStable();
    const role = q<HTMLSelectElement>('gf-correct-role');
    expect(role.value).toBe('zweitlizenz');
    role.value = 'erstlizenz';
    role.dispatchEvent(new Event('change'));
    q('gf-correct-paper').click();
    fixture.detectChanges();
    // Absage (422): Formular und Eingaben bleiben stehen.
    q('gf-correct-submit').click();
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('/correct.json'))
      .flush({ message: 'Nein' }, { status: 422, statusText: 'x' });
    fixture.detectChanges();
    await fixture.whenStable();
    expect(q<HTMLSelectElement>('gf-correct-role').value).toBe('erstlizenz');
    expect(q<HTMLInputElement>('gf-correct-paper').checked).toBeTrue();
    fixture.componentInstance.search = 'ZLA-0007';
    q('gf-correct-submit').click();

    const call = httpMock.expectOne((r) =>
      r.url.includes('user/gf_license_requests/7/correct.json')
    );
    expect(call.request.body).toEqual({
      gf_requested_role: 'erstlizenz',
      gf_person_consent_form: true,
    });
    call.flush({ ...request, id: 8, number: 'ZLA-0008' });
    expect(fixture.componentInstance.search).toBe('ZLA-0008');
    flushEnvelope();
    flushClub();
  });

  it('bietet nach der Ablehnung ohne Vereinsrecht keine Korrektur an', () => {
    const fixture = setup({ menu_item_gf_requests: true });
    flushEnvelope(
      [
        {
          ...request,
          status: 'rejected',
          open: false,
          awaiting_correction: true,
        },
      ],
      { sbk: true }
    );
    flushClub();
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    expect(
      el.querySelector('[data-testid="gf-awaiting-correction"]')!.textContent
    ).toContain('awaitingCorrectionOther');
    expect(el.querySelector('[data-testid="gf-correct-open"]')).toBeNull();
  });
});
