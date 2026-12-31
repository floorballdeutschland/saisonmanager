import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';

import { AgeClassesResponse } from '@floorball/core';
import { getTranslocoTestingModule } from 'src/app/_modules/_core/_i18n/transloco-testing';
import { AgeClassAdminComponent } from './age-class-admin.component';

const RESPONSE: AgeClassesResponse = {
  from_season: null,
  seasons: [
    { id: '18', name: 'Saison 2025/26' },
    { id: '19', name: 'Saison 2026/27' },
  ],
  age_classes: [
    {
      key: 'U19',
      kind: 'born_from',
      years: 18,
      reference_day: '01-01',
      female_overage_years: null,
    },
    {
      key: 'Herren',
      kind: 'none',
      years: null,
      reference_day: '01-01',
      female_overage_years: null,
    },
  ],
};

describe('AgeClassAdminComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        FormsModule,
        getTranslocoTestingModule({ de: {} }),
      ],
      declarations: [AgeClassAdminComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match((r) => r.url.includes('init.json'));
    httpMock.verify();
  });

  function load(): AgeClassAdminComponent {
    const fixture = TestBed.createComponent(AgeClassAdminComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('admin/age_classes.json'))
      .flush(RESPONSE);
    return fixture.componentInstance;
  }

  it('zeigt den Bezugstag als TT.MM. und speichert MM-TT mit Startsaison', () => {
    const component = load();
    expect(component.displayDay('01-01')).toBe('01.01.');
    expect(component.checkSeason).toBe('19');

    const u19 = component.ageClasses[0];
    component.setDay(u19, '1.8.');
    expect(u19.reference_day).toBe('08-01');
    component.fromSeason = '19';
    component.save();

    const req = httpMock.expectOne(
      (r) => r.method === 'PUT' && r.url.includes('admin/age_classes.json')
    );
    expect(req.request.body.from_season).toBe('19');
    expect(req.request.body.age_classes[0]).toEqual({
      key: 'U19',
      kind: 'born_from',
      years: 18,
      reference_day: '08-01',
      female_overage_years: null,
    });
    expect(req.request.body.age_classes[1].years).toBeNull();
    req.flush({ ...RESPONSE, from_season: '19', updated_leagues: 3 });
    expect(component.fromSeason).toBe('19');
  });

  it('Prüflauf listet abweichende Ligen der gewählten Saison', () => {
    const component = load();
    component.checkSeason = '18';
    component.check();
    const req = httpMock.expectOne((r) =>
      r.url.includes('admin/age_classes/check.json')
    );
    expect(req.request.params.get('season_id')).toBe('18');
    req.flush({
      season_id: '18',
      leagues: [
        {
          league_id: 1,
          league_name: 'U19 Liga',
          season_id: '18',
          age_group: 'U19 Junioren',
          before: 'geboren ab 01.09.2006',
          after: 'geboren ab 01.01.2007',
          override: false,
        },
      ],
    });
    expect(component.deviations?.length).toBe(1);
  });
});
