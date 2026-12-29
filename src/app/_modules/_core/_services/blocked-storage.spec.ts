import { HttpClientTestingModule } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { DEFAULT_LANG, readInitialLang } from '../_i18n/lang';
import { getTranslocoTestingModule } from '../_i18n/transloco-testing';
import { SessionService } from './session.service';
import { StorageService } from './storage.service';

// Safari mit blockierten Website-Daten: Nicht erst getItem wirft, sondern schon
// der Zugriff auf `localStorage`, also auch `typeof localStorage`.
describe('Blockierter Browserspeicher (SAISONMANAGER-3D)', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule, getTranslocoTestingModule()],
      providers: [provideRouter([])],
    });
    spyOnProperty(window, 'localStorage', 'get').and.callFake(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });
  });

  it('stellt den Fall nach: schon typeof wirft', () => {
    expect(() => typeof localStorage).toThrowError(
      'The operation is insecure.'
    );
  });

  it('startet in der Standardsprache', () => {
    expect(readInitialLang()).toBe(DEFAULT_LANG);
  });

  it('SessionService startet unangemeldet', () => {
    const service = TestBed.inject(SessionService);

    expect(service.currentUser).toBeUndefined();
    expect(service.currentUserValue).toBeNull();
    expect(service.canLoadPage('menu_item_league_admin')).toBeFalse();
  });

  it('SessionService meldet ohne Fehler ab', () => {
    const service = TestBed.inject(SessionService);

    expect(() => service.logout(false)).not.toThrow();
  });

  it('StorageService liefert Rückfallwerte', () => {
    const service = TestBed.inject(StorageService);

    expect(service.getItem('x')).toBe('');
    expect(() => service.setItem('x', '1')).not.toThrow();
    expect(() => service.removeItem('x')).not.toThrow();
  });
});
