import { displayWeekdayTime, toWeekdayTime } from './weekday-time';

describe('weekday-time', () => {
  it('zeigt "W-HH:MM" als Wochentag und Uhrzeit', () => {
    expect(displayWeekdayTime('3-23:59')).toBe('Mi 23:59');
    expect(displayWeekdayTime(null)).toBe('');
    expect(displayWeekdayTime('kaputt')).toBe('kaputt');
  });

  it('liest Eingaben ein', () => {
    expect(toWeekdayTime('mi 23.59')).toBe('3-23:59');
    expect(toWeekdayTime('Fr 9:00')).toBe('5-09:00');
    expect(toWeekdayTime('5-12:00')).toBe('5-12:00');
    expect(toWeekdayTime('kaputt')).toBe('kaputt');
  });
});
