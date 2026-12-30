import { NO_ERRORS_SCHEMA } from '@angular/core';
import {
  getTranslocoTestingModule,
  NotificationService,
} from '@floorball/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';
import { GfRequestSettingsComponent } from './gf-request-settings.component';

describe('GfRequestSettingsComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        FormsModule,
        getTranslocoTestingModule({ de: {} }),
      ],
      declarations: [GfRequestSettingsComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match((r) => r.url.includes('init.json'));
    httpMock.verify();
  });

  it('schaltet Ligaklassen der Teilgrenze und speichert Schalter und Kontingent', () => {
    const fixture = TestBed.createComponent(GfRequestSettingsComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('admin/settings/gf_requests.json'))
      .flush({
        gf_license_requests_enabled: false,
        gf_quota_limit: 6,
        gf_quota_top_limit: 2,
        gf_quota_top_classes: ['1fbl', '2fbl'],
        gf_quota_u19_not_counted: true,
        gf_quota_u19_second_allowed: true,
      });
    const component = fixture.componentInstance;
    component.toggleClass('2fbl');
    component.toggleClass('rl');
    component.settings!.gf_license_requests_enabled = true;
    component.save();

    const req = httpMock.expectOne(
      (r) => r.method === 'PUT' && r.url.includes('admin/settings/gf_requests')
    );
    expect(req.request.body.gf_quota_top_classes).toEqual(['1fbl', 'rl']);
    expect(req.request.body.gf_license_requests_enabled).toBeTrue();
    req.flush(req.request.body);
  });
  // Review 30.12.2026: Die Absage meldet der ErrorInterceptor, die
  // Komponente nicht noch einmal.
  it('meldet einen Speicherfehler nicht doppelt', () => {
    const fixture = TestBed.createComponent(GfRequestSettingsComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('admin/settings/gf_requests.json'))
      .flush({
        gf_license_requests_enabled: false,
        gf_quota_limit: 6,
        gf_quota_top_limit: 2,
        gf_quota_top_classes: [],
        gf_quota_u19_not_counted: true,
        gf_quota_u19_second_allowed: true,
      });
    const errorSpy = spyOn(TestBed.inject(NotificationService), 'error');
    const component = fixture.componentInstance;
    component.save();
    httpMock
      .expectOne((r) => r.method === 'PUT')
      .flush({ message: 'nein' }, { status: 422, statusText: 'Unprocessable' });

    expect(errorSpy).not.toHaveBeenCalled();
    expect(component.saving).toBeFalse();
  });
});
