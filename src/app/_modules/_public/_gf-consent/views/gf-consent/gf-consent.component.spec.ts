import { getTranslocoTestingModule } from '@floorball/core';
import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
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
      imports: [HttpClientTestingModule, getTranslocoTestingModule({ de: {} })],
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

  it('ohne Token: ungültig, keine Anfrage', () => {
    snapshot = { queryParamMap: convertToParamMap({}), fragment: null };
    const fixture = TestBed.createComponent(GfConsentComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.invalid).toBeTrue();
    httpMock.expectNone((r) => r.url.includes('gf_consent'));
  });
});
