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

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, getTranslocoTestingModule({ de: {} })],
      declarations: [GfConsentComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: {
            snapshot: { queryParamMap: convertToParamMap({ token: 'abc' }) },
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

  it('nimmt das Token aus der Adresse, lädt die Vorschau und entscheidet erst auf Klick', () => {
    const fixture = TestBed.createComponent(GfConsentComponent);
    fixture.detectChanges();
    expect(router.navigate).toHaveBeenCalled();
    const preview = httpMock.expectOne((r) =>
      r.url.includes('public/gf_consent.json')
    );
    expect(preview.request.method).toBe('GET');
    expect(preview.request.params.get('token')).toBe('abc');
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
      expires_at: null,
    });

    fixture.componentInstance.decide('approve');
    const post = httpMock.expectOne(
      (r) => r.method === 'POST' && r.url.includes('public/gf_consent.json')
    );
    expect(post.request.body).toEqual({ token: 'abc', decision: 'approve' });
    post.flush({ success: true });
    expect(fixture.componentInstance.result).toBe('approve');
  });
});
