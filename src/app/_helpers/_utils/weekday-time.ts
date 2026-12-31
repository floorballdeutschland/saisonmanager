// Fristen „Wochentag und Uhrzeit vor dem Spieltag“ (api#1062 Teil B). In der
// API als "W-HH:MM" gespeichert, W = ISO-Wochentag (1 = Montag).

export const WEEKDAYS = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];

// "3-23:59" → "Mi 23:59"; Unbekanntes bleibt stehen.
export function displayWeekdayTime(
  value: string | number | null | undefined
): string {
  if (value === null || value === undefined || value === '') return '';
  const [weekday, time] = String(value).split('-');
  const name = WEEKDAYS[Number(weekday) - 1];
  return name && time ? `${name} ${time}` : String(value);
}

// "Mi 23:59" / "mi 23.59" / "Fr 9:00" / "3-23:59" → "W-HH:MM"; sonst
// unverändert (die API prüft und meldet den Fehler).
export function toWeekdayTime(input: string): string {
  const raw = (input ?? '').trim();
  if (/^[1-7]-\d{2}:\d{2}$/.test(raw)) return raw;
  const match = raw.match(/^([A-Za-zÄÖÜäöü]{2})\.?\s+(\d{1,2})[:.](\d{2})$/);
  if (!match) return raw;
  const index = WEEKDAYS.findIndex(
    (w) => w.toLowerCase() === match[1].toLowerCase()
  );
  if (index < 0) return raw;
  return `${index + 1}-${match[2].padStart(2, '0')}:${match[3]}`;
}

// Heutiges Datum in deutscher Zeit als "YYYY-MM-DD" (für Datumsfelder).
export function todayInBerlin(now: Date = new Date()): string {
  return now.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });
}
