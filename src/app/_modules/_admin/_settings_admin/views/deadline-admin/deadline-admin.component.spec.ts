import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';

import { Deadline } from '@floorball/core';
import { getTranslocoTestingModule } from 'src/app/_modules/_core/_i18n/transloco-testing';
import { DeadlineAdminComponent } from './deadline-admin.component';

const DEADLINES: Deadline[] = [
  {
    key: 'gf_role_swap_end',
    kind: 'date',
    unit: null,
    label: 'Tausch bis',
    source: 'SPO § 2',
    default: '02-28',
    value: '02-28',
    customized: false,
  },
  {
    key: 'transfer_lock_weeks',
    kind: 'duration',
    unit: 'weeks',
    label: 'Sperrfrist',
    source: 'LZO § 7',
    default: 4,
    value: 6,
    customized: true,
  },
];

describe('DeadlineAdminComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        FormsModule,
        getTranslocoTestingModule({ de: {} }),
      ],
      declarations: [DeadlineAdminComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match((r) => r.url.includes('init.json'));
    httpMock.verify();
  });

  function load(): DeadlineAdminComponent {
    const fixture = TestBed.createComponent(DeadlineAdminComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('admin/settings/deadlines.json'))
      .flush({ deadlines: DEADLINES });
    return fixture.componentInstance;
  }

  it('zeigt Termine als TT.MM. und Dauern als Zahl', () => {
    const component = load();
    expect(component.form['gf_role_swap_end']).toBe('28.02.');
    expect(component.form['transfer_lock_weeks']).toBe('6');
    expect(component.dates.length).toBe(1);
    expect(component.durations.length).toBe(1);
  });

  it('Wochentag und Uhrzeit (api#1062 Teil B): Anzeige, Eingabe und Vorgabe', () => {
    const fixture = TestBed.createComponent(DeadlineAdminComponent);
    fixture.detectChanges();
    const cutoff: Deadline = {
      key: 'license_request_cutoff',
      kind: 'weekday_time',
      unit: null,
      label: 'Antragsschluss',
      source: 'LZO § 4.8',
      default: '3-23:59',
      value: '4-18:00',
      customized: true,
    };
    httpMock
      .expectOne((r) => r.url.includes('admin/settings/deadlines.json'))
      .flush({ deadlines: [...DEADLINES, cutoff] });
    const component = fixture.componentInstance;

    expect(component.weekdayTimes.length).toBe(1);
    expect(component.form['license_request_cutoff']).toBe('Do 18:00');
    expect(component.toWeekdayTime('mi 23.59')).toBe('3-23:59');
    expect(component.toWeekdayTime('Fr 9:00')).toBe('5-09:00');
    expect(component.toWeekdayTime('5-12:00')).toBe('5-12:00');
    expect(component.toWeekdayTime('kaputt')).toBe('kaputt');

    component.resetToDefault(cutoff);
    expect(component.form['license_request_cutoff']).toBe('Mi 23:59');
    expect(component.isDefault(cutoff)).toBeTrue();
    component.form['license_request_cutoff'] = 'Fr 12:00';
    component.save();
    const req = httpMock.expectOne(
      (r) => r.method === 'PUT' && r.url.includes('admin/settings/deadlines')
    );
    expect(req.request.body.deadlines['license_request_cutoff']).toBe(
      '5-12:00'
    );
    req.flush({ deadlines: [...DEADLINES, cutoff] });
  });

  it('Express-Schluss „bis Spielbeginn“ (Festlegung 23.12.2026)', () => {
    const fixture = TestBed.createComponent(DeadlineAdminComponent);
    fixture.detectChanges();
    const express: Deadline = {
      key: 'express_request_cutoff',
      kind: 'weekday_time',
      unit: null,
      label: 'Express',
      source: 'LZO § 4.8',
      default: '5-12:00',
      value: 'until_game_start',
      customized: true,
      until_game_start: true,
    };
    httpMock
      .expectOne((r) => r.url.includes('admin/settings/deadlines.json'))
      .flush({ deadlines: [...DEADLINES, express] });
    const component = fixture.componentInstance;

    expect(component.untilGameStart['express_request_cutoff']).toBeTrue();
    expect(component.form['express_request_cutoff']).toBe('Fr 12:00');
    expect(component.isDefault(express)).toBeFalse();
    component.save();
    const req = httpMock.expectOne((r) => r.method === 'PUT');
    expect(req.request.body.deadlines['express_request_cutoff']).toBe(
      'until_game_start'
    );
    req.flush({ deadlines: [...DEADLINES, express] });

    component.resetToDefault(express);
    expect(component.untilGameStart['express_request_cutoff']).toBeFalse();
    expect(component.isDefault(express)).toBeTrue();
  });

  it('wandelt TT.MM. in MM-DD', () => {
    const component = load();
    expect(component.toMonthDay('1.3.')).toBe('03-01');
    expect(component.toMonthDay('15.01')).toBe('01-15');
    expect(component.toMonthDay('kaputt')).toBe('kaputt');
  });

  it('schickt Abweichungen, Vorgabewerte und leere Felder als null', () => {
    const component = load();
    component.form['gf_role_swap_end'] = '15.3.';
    component.form['transfer_lock_weeks'] = '4';
    component.save();
    const req = httpMock.expectOne(
      (r) =>
        r.method === 'PUT' && r.url.includes('admin/settings/deadlines.json')
    );
    expect(req.request.body).toEqual({
      deadlines: { gf_role_swap_end: '03-15', transfer_lock_weeks: null },
    });
    req.flush({ deadlines: DEADLINES });
  });

  it('setzt auf die Vorgabe zurück', () => {
    const component = load();
    expect(component.isDefault(DEADLINES[1])).toBeFalse();
    component.resetToDefault(DEADLINES[1]);
    expect(component.form['transfer_lock_weeks']).toBe('4');
    expect(component.isDefault(DEADLINES[1])).toBeTrue();
  });
});
