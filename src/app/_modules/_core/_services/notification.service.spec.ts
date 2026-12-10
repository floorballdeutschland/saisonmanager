import { TestBed } from '@angular/core/testing';
import { NotificationType, UserNotification } from '@floorball/types';

import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;
  let received: UserNotification[];

  beforeEach(() => {
    service = TestBed.inject(NotificationService);
    received = [];
    service.onNotification().subscribe((n) => received.push(n));
  });

  // #921: Hinweise aus der Speicher-Antwort bleiben stehen und überstehen den
  // Rücksprung zum Spielplan.
  it('zeigt jeden Hinweis einer Speicher-Antwort als bleibende Warnung', () => {
    service.saveWarnings(['Erster Hinweis', 'Zweiter Hinweis']);

    expect(received.map((n) => n.message)).toEqual([
      'Erster Hinweis',
      'Zweiter Hinweis',
    ]);
    received.forEach((n) => {
      expect(n.type).toBe(NotificationType.Warning);
      expect(n.autoClose).toBe(false);
      expect(n.keepAfterRouteChange).toBe(true);
    });
  });

  it('zeigt nichts ohne Hinweise', () => {
    service.saveWarnings(undefined);
    service.saveWarnings([]);

    expect(received).toEqual([]);
  });
});
