import { TestBed } from '@angular/core/testing';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { environment } from 'src/environments/environment';

import {
  criticalMailSecret,
  formatIsoDate,
  SystemHealthService,
  SystemHealthSummary,
} from './system-health.service';

// Der Kontrakt zur API, den die Komponenten-Spec nicht abdecken kann: Dort
// stehen Spies, hier steht der tatsächlich abgesetzte Request. Ohne diese Tests
// bleibt eine Umbenennung des Wrappers `blocked_ip` auf beiden Seiten grün und
// erzeugt in Produktion einen 400.
describe('SystemHealthService', () => {
  let service: SystemHealthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(SystemHealthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('holt die Sperrliste vom Admin-Endpunkt', () => {
    service.getBlockedIps().subscribe();

    const req = httpMock.expectOne(environment.apiURL + 'admin/blocked_ips');
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  // Der Controller verlangt params.require(:blocked_ip) — der Wrapper ist Teil
  // des Kontrakts, nicht Kosmetik.
  it('schickt Adresse und Grund im blocked_ip-Wrapper', () => {
    service.createBlockedIp('198.51.100.5', 'Dauerhaft 401').subscribe();

    const req = httpMock.expectOne(environment.apiURL + 'admin/blocked_ips');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      blocked_ip: { ip: '198.51.100.5', reason: 'Dauerhaft 401' },
    });
    req.flush({});
  });

  it('löscht über die id in der Adresse', () => {
    service.deleteBlockedIp(7).subscribe();

    const req = httpMock.expectOne(environment.apiURL + 'admin/blocked_ips/7');
    expect(req.request.method).toBe('DELETE');
    req.flush({});
  });
});

describe('criticalMailSecret', () => {
  const withSecret = (
    secret: SystemHealthSummary['mail_secret']
  ): SystemHealthSummary => ({
    status: 'ok',
    used_percent: 10,
    free_bytes: 1024,
    mail_secret: secret,
  });

  it('liefert nur im kritischen Zustand Daten für den Streifen', () => {
    expect(
      criticalMailSecret(
        withSecret({
          status: 'warning',
          expires_on: '2027-01-20',
          days_left: 20,
        })
      )
    ).toBeNull();
    expect(
      criticalMailSecret(
        withSecret({
          status: 'critical',
          expires_on: '2027-01-06',
          days_left: 0,
        })
      )
    ).toEqual({
      expiresOn: '06.01.2027',
      daysLeft: 0,
      expired: false,
      messageKey: 'systemHealth.mailSecretToday',
    });
  });

  it('wählt den Wortlaut nach Resttagen, ohne „1 Tage“', () => {
    const key = (days: number) =>
      criticalMailSecret(
        withSecret({
          status: 'critical',
          expires_on: '2027-01-06',
          days_left: days,
        })
      )?.messageKey;
    expect(key(-1)).toBe('systemHealth.mailSecretExpired');
    expect(key(0)).toBe('systemHealth.mailSecretToday');
    expect(key(1)).toBe('systemHealth.mailSecretOneDay');
    expect(key(5)).toBe('systemHealth.mailSecretCritical');
  });

  it('erkennt ein abgelaufenes Secret', () => {
    expect(
      criticalMailSecret(
        withSecret({
          status: 'critical',
          expires_on: '2027-01-06',
          days_left: -2,
        })
      )?.expired
    ).toBeTrue();
  });

  it('bleibt ohne Angabe oder Ablaufdatum still', () => {
    expect(criticalMailSecret(null)).toBeNull();
    expect(criticalMailSecret(withSecret(undefined))).toBeNull();
    expect(
      criticalMailSecret(
        withSecret({ status: 'critical', expires_on: null, days_left: null })
      )
    ).toBeNull();
  });

  it('formatiert das Datum ohne Zeitzonen-Umweg', () => {
    expect(formatIsoDate('2027-03-01')).toBe('01.03.2027');
  });
});
