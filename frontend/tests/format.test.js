import { describe, expect, it } from 'vitest';
import { formatDateTime, formatRelativeTime, formatShortDate } from '../src/utils/format';

describe('formatShortDate', () => {
  const today = new Date(2026, 11, 17);

  it('leaves out the year for dates in the current year', () => {
    expect(formatShortDate('2026-12-21', today)).toBe('21 Dec');
  });

  it('shows the year for other years', () => {
    expect(formatShortDate('2027-01-03', today)).toBe('3 Jan 2027');
  });
});

describe('formatRelativeTime', () => {
  const now = new Date('2026-12-18T12:00:00.000Z');
  const ago = (ms) => new Date(now.getTime() - ms).toISOString();
  const MINUTE = 60 * 1000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  it('says "just now" under a minute', () => {
    expect(formatRelativeTime(ago(30 * 1000), now)).toBe('just now');
  });

  it('uses the largest whole unit reached', () => {
    expect(formatRelativeTime(ago(12 * MINUTE), now)).toBe('12 minutes ago');
    expect(formatRelativeTime(ago(3 * HOUR + 50 * MINUTE), now)).toBe('3 hours ago');
    expect(formatRelativeTime(ago(DAY + HOUR), now)).toBe('yesterday');
    expect(formatRelativeTime(ago(6 * DAY), now)).toBe('6 days ago');
  });

  it('shows the date itself after a week', () => {
    const iso = ago(8 * DAY);
    expect(formatRelativeTime(iso, now)).toBe(formatDateTime(iso));
  });
});
