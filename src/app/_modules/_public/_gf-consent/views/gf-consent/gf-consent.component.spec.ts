import { getTranslocoTestingModule } from '@floorball/core';
import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { GfConsentComponent } from './gf-consent.component';

describe('GfConsentComponent', () => {
  let httpMock: HttpTestingController;
  const router = jasmine.createSpyObj('Router', ['navigate']);
  let snapshot: {
    queryParamMap: ReturnType<typeof convertToParamMap>;
    fragment: string | null;
  };

  beforeEach(async () => {
    snapshot = {
      queryParamMap: convertToParamMap({}),
      fragment: 'token=abc',
    };
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        FormsModule,
        getTranslocoTestingModule({ de: {} }),
      ],
      declarations: [GfConsentComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            get snapshot() {
              return snapshot;
            },
          },
        },
        { provide: Router, useValue: router },
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match((r) => r.url.includes('init.json'));
    httpMock.verify();
  });

  it('nimmt das Token aus dem Fragment, lädt die Vorschau per POST und entscheidet erst auf Klick', () => {
    const fixture = TestBed.createComponent(GfConsentComponent);
    fixture.detectChanges();
    expect(router.navigate).toHaveBeenCalled();
    const preview = httpMock.expectOne((r) =>
      r.url.includes('public/gf_consent/view.json')
    );
    expect(preview.request.method).toBe('POST');
    expect(preview.request.body).toEqual({ token: 'abc' });
    preview.flush({
      kind: 'second_license',
      kind_label: 'Zweitlizenz-Antrag',
      player_name: 'A B',
      competition: 'Großfeld Herren',
      team_name: 'Team B',
      league_name: 'VL',
      existing_team_name: 'Team A',
      existing_league_name: 'RL',
      requested_role: 'zweitlizenz',
      open: true,
    });

    fixture.componentInstance.decide('approve');
    const post = httpMock.expectOne(
      (r) => r.method === 'POST' && r.url.includes('public/gf_consent.json')
    );
    expect(post.request.body).toEqual({ token: 'abc', decision: 'approve' });
    post.flush({ success: true });
    expect(fixture.componentInstance.result).toBe('approve');
  });

  it('nimmt ältere Links mit dem Token in der Abfrage', () => {
    snapshot = {
      queryParamMap: convertToParamMap({ token: 'alt' }),
      fragment: null,
    };
    const fixture = TestBed.createComponent(GfConsentComponent);
    fixture.detectChanges();
    const preview = httpMock.expectOne((r) =>
      r.url.includes('public/gf_consent/view.json')
    );
    expect(preview.request.body).toEqual({ token: 'alt' });
    preview.flush({}, { status: 404, statusText: 'Not Found' });
    expect(fixture.componentInstance.invalid).toBeTrue();
  });

  function opened() {
    const fixture = TestBed.createComponent(GfConsentComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('public/gf_consent/view.json'))
      .flush({ kind: 'second_license', player_name: 'A B', open: true });
    fixture.detectChanges();
    return fixture;
  }

  const decision = () =>
    httpMock.expectOne((r) => r.url.includes('public/gf_consent.json'));

  it('fragt vor dem Ablehnen nach und schickt den freiwilligen Grund', () => {
    const fixture = opened();
    const el: HTMLElement = fixture.nativeElement;
    el.querySelector<HTMLElement>('[data-testid="gf-consent-reject"]')!.click();
    fixture.detectChanges();
    httpMock.expectNone((r) => r.url.includes('public/gf_consent.json'));
    fixture.componentInstance.reason = ' zu viel ';
    el.querySelector<HTMLElement>(
      '[data-testid="gf-consent-reject-final"]'
    )!.click();
    const req = decision();
    expect(req.request.body).toEqual({
      token: 'abc',
      decision: 'reject',
      reason: 'zu viel',
    });
    req.flush({ success: true });
    expect(fixture.componentInstance.result).toBe('reject');
  });

  it('nennt bei einer Absage den Grund der API, „erneut versuchen“ nur bei Störungen', () => {
    const c = opened().componentInstance;
    c.decide('approve');
    decision().flush(
      { message: 'Der Antrag ist beendet.' },
      { status: 422, statusText: 'x' }
    );
    expect(c.refusal).toBe('Der Antrag ist beendet.');
    expect(c.failed).toBeFalse();

    c.decide('approve');
    decision().flush(null, { status: 503, statusText: 'x' });
    expect(c.failed).toBeTrue();
    expect(c.refusal).toBe('');

    c.decide('approve');
    decision().flush(null, { status: 404, statusText: 'x' });
    expect(c.invalid).toBeTrue();
  });

  it('Störung beim Laden: kein „ungültiger Link“, erneut ladbar', () => {
    const fixture = TestBed.createComponent(GfConsentComponent);
    fixture.detectChanges();
    const view = () =>
      httpMock.expectOne((r) => r.url.includes('public/gf_consent/view.json'));
    view().error(new ProgressEvent('error'));
    const c = fixture.componentInstance;
    expect(c.invalid).toBeFalse();
    expect(c.loadFailed).toBeTrue();
    c.load();
    view().flush({ open: true });
    expect(c.loadFailed).toBeFalse();
  });

  it('ohne Token: ungültig, keine Anfrage', () => {
    snapshot = { queryParamMap: convertToParamMap({}), fragment: null };
    const fixture = TestBed.createComponent(GfConsentComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.invalid).toBeTrue();
    httpMock.expectNone((r) => r.url.includes('gf_consent'));
  });
});
