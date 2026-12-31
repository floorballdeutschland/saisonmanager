import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import {
  HttpClientTestingModule,
  HttpTestingController,
} from '@angular/common/http/testing';

import { getTranslocoTestingModule } from 'src/app/_modules/_core/_i18n/transloco-testing';
import { SeasonAdminComponent } from './season-admin.component';

// Saisonwechsel (api#1062): Freigaben gelten bis zum Wechsel. Die Maske nennt
// vorher, wie viele der Wechsel beendet, und danach, wie viele er beendet hat.
describe('SeasonAdminComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [
        HttpClientTestingModule,
        FormsModule,
        getTranslocoTestingModule({ de: {} }),
      ],
      declarations: [SeasonAdminComponent],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.match((r) => r.url.includes('init.json'));
    httpMock.verify();
  });

  function load() {
    const fixture = TestBed.createComponent(SeasonAdminComponent);
    fixture.detectChanges();
    httpMock
      .expectOne((r) => r.url.includes('admin/settings/seasons.json'))
      .flush({
        current_season_id: 18,
        seasons: [
          { id: 19, name: 'Saison 2026/27', current: false },
          { id: 18, name: 'Saison 2025/26', current: true },
          { id: 17, name: 'Saison 2024/25', current: false },
        ],
      });
    return { fixture, component: fixture.componentInstance };
  }

  it('holt beim Wechsel nach vorn die Zahl der endenden Freigaben', () => {
    const { fixture, component } = load();
    component.selectedSeasonId = 19;
    component.onSeasonChange();
    const req = httpMock.expectOne((r) =>
      r.url.includes('admin/settings/season_switch_preview.json')
    );
    expect(req.request.params.get('season_id')).toBe('19');
    req.flush({ forward: true, closing_releases: 7 });
    fixture.detectChanges();

    expect(component.preview).toEqual({ forward: true, closing_releases: 7 });
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-test="warning-releases"]')).toBeTruthy();
    expect(el.querySelector('[data-test="warning-backward"]')).toBeNull();
  });

  it('nennt offene Freigabeanträge, die der Wechsel schließt', () => {
    const { fixture, component } = load();
    component.selectedSeasonId = 19;
    component.onSeasonChange();
    httpMock
      .expectOne((r) =>
        r.url.includes('admin/settings/season_switch_preview.json')
      )
      .flush({
        forward: true,
        closing_releases: 0,
        expiring_release_requests: 2,
      });
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(
      el.querySelector('[data-test="warning-release-requests"]')
    ).toBeTruthy();
  });

  it('weist beim Rückwärtswechsel darauf hin, dass nichts wiederhergestellt wird', () => {
    const { fixture, component } = load();
    component.selectedSeasonId = 17;
    component.onSeasonChange();
    httpMock
      .expectOne((r) => r.url.includes('season_switch_preview.json'))
      .flush({ forward: false, closing_releases: 0 });
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-test="warning-backward"]')).toBeTruthy();
    expect(el.querySelector('[data-test="warning-releases"]')).toBeNull();
  });

  it('verwirft eine Vorschau, wenn inzwischen eine andere Saison gewählt ist', () => {
    const { component } = load();
    component.selectedSeasonId = 19;
    component.onSeasonChange();
    const req = httpMock.expectOne((r) =>
      r.url.includes('season_switch_preview.json')
    );
    component.selectedSeasonId = 18;
    component.onSeasonChange();
    req.flush({ forward: true, closing_releases: 7 });
    expect(component.preview).toBeNull();
  });

  it('meldet nach dem Wechsel die beendeten Freigaben', () => {
    const { fixture, component } = load();
    component.selectedSeasonId = 19;
    component.onSeasonChange();
    httpMock
      .expectOne((r) => r.url.includes('season_switch_preview.json'))
      .flush({ forward: true, closing_releases: 7 });
    component.confirmed = true;
    component.submit();
    httpMock
      .expectOne((r) => r.url.includes('admin/settings/current_season.json'))
      .flush({ current_season_id: 19, closed_releases: 7 });
    fixture.detectChanges();

    expect(component.currentSeasonId).toBe(19);
    expect(component.closedReleases).toBe(7);
    expect(
      fixture.nativeElement.querySelector('[data-test="closed-releases"]')
    ).toBeTruthy();
  });
  // Review 30.12.2026: Ohne geladene Vorschau lässt sich nicht wechseln.
  it('wechselt erst, wenn die Vorschau geladen ist', () => {
    const { fixture, component } = load();
    component.selectedSeasonId = 19;
    component.onSeasonChange();
    const req = httpMock.expectOne((r) =>
      r.url.includes('season_switch_preview.json')
    );
    component.confirmed = true;
    fixture.detectChanges();
    expect(component.canSwitch).toBeFalse();
    expect(
      fixture.nativeElement.querySelector('[data-test="preview-loading"]')
    ).toBeTruthy();
    component.submit();
    httpMock.expectNone((r) => r.url.includes('current_season.json'));

    req.flush({ forward: true, closing_releases: 0 });
    expect(component.canSwitch).toBeTrue();
  });

  it('bietet nach einer fehlgeschlagenen Vorschau erneutes Laden an', () => {
    const { fixture, component } = load();
    component.selectedSeasonId = 19;
    component.onSeasonChange();
    httpMock
      .expectOne((r) => r.url.includes('season_switch_preview.json'))
      .flush({}, { status: 500, statusText: 'Server Error' });
    component.confirmed = true;
    fixture.detectChanges();

    expect(component.previewFailed).toBeTrue();
    expect(component.canSwitch).toBeFalse();
    const el: HTMLElement = fixture.nativeElement;
    (el.querySelector('[data-test="preview-failed"] a') as HTMLElement).click();
    httpMock
      .expectOne((r) => r.url.includes('season_switch_preview.json'))
      .flush({ forward: true, closing_releases: 0 });
    expect(component.previewFailed).toBeFalse();
    expect(component.preview).toBeTruthy();
  });
});
