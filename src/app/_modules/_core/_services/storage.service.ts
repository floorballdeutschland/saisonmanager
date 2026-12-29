import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root',
})
export class StorageService {
  // Der Zugriff wirft auch dort, wo es localStorage gibt: privates Fenster,
  // per Browsereinstellung blockierte Website-Daten, volles Kontingent. Bisher
  // deckte der Dienst nur den SSR-Fall ab, eine Ausnahme aus dem Zugriff selbst
  // schlug bis in die aufrufende Komponente durch. Alles, was hier abgelegt
  // wird, ist eine Bequemlichkeit (zuletzt gewählte Ansicht, Favoriten) --
  // fällt der Speicher aus, muss die Seite trotzdem laufen.
  private guard<T>(fallback: T, operation: () => T): T {
    try {
      // Beim Server-Rendering (SSR/Prerender) existiert kein localStorage. Auch
      // die Abfrage selbst wirft bei blockierten Website-Daten, daher im try.
      if (typeof localStorage === 'undefined') return fallback;
      return operation();
    } catch {
      return fallback;
    }
  }

  setItem(key: string, value: string): void {
    this.guard(undefined, () => localStorage.setItem(key, value));
  }

  getItem(key: string): string {
    return this.guard('', () => localStorage.getItem(key) || '');
  }

  removeItem(key: string) {
    this.guard(undefined, () => localStorage.removeItem(key));
  }
}
