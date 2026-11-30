import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing';
import { provideRouter, Router } from '@angular/router';
import { Component } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

import { User } from '@floorball/types';
import { getTranslocoTestingModule } from '../_i18n/transloco-testing';
import { NotificationService } from './notification.service';
import { SessionService } from './session.service';

@Component({ template: '', standalone: true })
class EmptyComponent {}

const NOTICE_KEY = 'session_account_switched_in_other_tab';

const user = (id: number, extra: Partial<User> = {}): User =>
  ({
    id,
    username: `konto${id}`,
    permissions: {},
    ...extra,
  }) as User;

// Ein StorageEvent erreicht im Browser nur die ANDEREN Tabs. Im Test wird es
// von Hand ausgelöst und steht damit für die Änderung in einem anderen Tab.
const storageEvent = (key: string | null, newValue: string | null) =>
  window.dispatchEvent(new StorageEvent('storage', { key, newValue }));

describe('SessionService: Kontowechsel in einem anderen Tab (#865)', () => {
  let reload: jasmine.Spy;

  const createService = (): SessionService => {
    const service = TestBed.inject(SessionService);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    reload = spyOn<any>(service, '_reloadPage');
    return service;
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, getTranslocoTestingModule()],
      providers: [provideRouter([{ path: '', component: EmptyComponent }])],
    });
  });

  afterEach(() => {
    localStorage.removeItem('user');
    sessionStorage.removeItem(NOTICE_KEY);
  });

  describe('angemeldet als Konto 1', () => {
    let service: SessionService;

    beforeEach(() => {
      localStorage.setItem('user', JSON.stringify(user(1)));
      service = createService();
    });

    it('lädt neu, wenn sich im anderen Tab ein anderes Konto anmeldet', () => {
      storageEvent('user', JSON.stringify(user(2)));

      expect(reload).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem(NOTICE_KEY)).toBe('1');
    });

    it('lädt neu, wenn im anderen Tab abgemeldet wird', () => {
      storageEvent('user', null);

      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('lädt neu, wenn der andere Tab den localStorage leert', () => {
      storageEvent(null, null);

      expect(reload).toHaveBeenCalledTimes(1);
    });

    it('übernimmt Änderungen am selben Konto still', () => {
      let latest: User | null = null;
      service.currentUser$.subscribe((u) => (latest = u));

      storageEvent('user', JSON.stringify(user(1, { language: 'en' })));

      expect(reload).not.toHaveBeenCalled();
      expect(service.currentUser?.language).toBe('en');
      expect(TestBed.inject(TranslocoService).getActiveLang()).toBe('en');
      expect(latest!.language).toBe('en');
    });

    it('ignoriert andere Schlüssel', () => {
      storageEvent('license_admin_page_size', '50');

      expect(reload).not.toHaveBeenCalled();
    });

    it('hört nach dem Zerstören nicht mehr zu', () => {
      service.ngOnDestroy();

      storageEvent('user', JSON.stringify(user(2)));

      expect(reload).not.toHaveBeenCalled();
    });
  });

  it('ignoriert eine Abmeldung, wenn dieser Tab gar nicht angemeldet ist', () => {
    createService();

    storageEvent('user', null);

    expect(reload).not.toHaveBeenCalled();
  });

  // Ein unangemeldeter Tab (z. B. Spielsekretariat per Link) hat nie als
  // jemand anderes geschrieben; ein Neuladen kostete ihn nur seine Eingaben.
  it('übernimmt eine Anmeldung in einem anderen Tab ohne Neuladen, wenn dieser Tab nicht angemeldet war', () => {
    const service = createService();

    storageEvent('user', JSON.stringify(user(2)));

    expect(reload).not.toHaveBeenCalled();
    expect(service.currentUser?.id).toBe(2);
  });

  it('lädt einen unangemeldet gestarteten Tab auch bei späterer Abmeldung oder Kontowechsel nicht neu', () => {
    const service = createService();

    storageEvent('user', JSON.stringify(user(2)));
    storageEvent('user', JSON.stringify(user(3)));
    expect(service.currentUser?.id).toBe(3);
    storageEvent('user', null);

    expect(reload).not.toHaveBeenCalled();
    expect(service.currentUser).toBeUndefined();
  });

  it('zeigt nach dem Neuladen einmal den Hinweis', async () => {
    sessionStorage.setItem(NOTICE_KEY, '1');
    const warning = spyOn(TestBed.inject(NotificationService), 'warning');

    createService();
    expect(sessionStorage.getItem(NOTICE_KEY)).toBeNull();
    expect(warning).not.toHaveBeenCalled();

    const router = TestBed.inject(Router);
    await router.navigateByUrl('/');
    await new Promise((resolve) => setTimeout(resolve, 300));
    // Die Meldungsleiste steht noch nicht: nichts senden, sonst ginge es verloren.
    expect(warning).not.toHaveBeenCalled();

    const leiste =
      TestBed.inject(NotificationService).notification$.subscribe();
    await new Promise((resolve) => setTimeout(resolve, 300));
    leiste.unsubscribe();

    expect(warning).toHaveBeenCalledTimes(1);
    expect(warning.calls.mostRecent().args[1]).toEqual({ autoClose: false });
  });

  it('zeigt ohne Merker keinen Hinweis', async () => {
    const warning = spyOn(TestBed.inject(NotificationService), 'warning');

    createService();
    await TestBed.inject(Router).navigateByUrl('/');

    expect(warning).not.toHaveBeenCalled();
  });
});
