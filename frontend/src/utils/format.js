// Display formatting (ARCHITECTURE.md §7.4). Times show in the browser's own timezone.
const LOCALE = 'en-IN';

const dateTimeFormat = new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat(LOCALE, { maximumFractionDigits: 2 });

/** "17 Dec 2026, 9:30 pm" from an ISO timestamp */
export function formatDateTime(iso) {
  return dateTimeFormat.format(new Date(iso));
}

/** "17 Dec 2026" from a YYYY-MM-DD date (read as a calendar day, not shifted by timezone) */
export function formatDate(dateString) {
  const [year, month, day] = dateString.split('-').map(Number);
  return new Intl.DateTimeFormat(LOCALE, { dateStyle: 'medium', timeZone: 'UTC' }).format(
    new Date(Date.UTC(year, month - 1, day)),
  );
}

/**
 * "21 Dec" from a YYYY-MM-DD date, or "21 Dec 2027" when it is not in the current year.
 * Short form for table cells (mockup ETA column).
 */
export function formatShortDate(dateString, today = new Date()) {
  const [year, month, day] = dateString.split('-').map(Number);
  const options = { day: 'numeric', month: 'short', timeZone: 'UTC' };
  if (year !== today.getFullYear()) options.year = 'numeric';
  return new Intl.DateTimeFormat(LOCALE, options).format(new Date(Date.UTC(year, month - 1, day)));
}

export function formatNumber(value) {
  return numberFormat.format(value);
}

/** "1,875.5 kg" */
export function formatWeight(kg) {
  return `${formatNumber(kg)} kg`;
}

const relativeFormat = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
// Largest unit first; a time is shown in the first unit it reaches ("3 hours ago", not "180 minutes ago").
const RELATIVE_UNITS = [
  ['day', 24 * 60 * 60 * 1000],
  ['hour', 60 * 60 * 1000],
  ['minute', 60 * 1000],
];
const MAX_RELATIVE_DAYS = 6;

/**
 * "12 minutes ago", "yesterday", "3 days ago"; after a week the date itself ("9 Dec 2026, 2:24 pm"),
 * because "23 days ago" is harder to place than a date. Under a minute: "just now".
 */
export function formatRelativeTime(iso, now = new Date()) {
  const elapsed = now.getTime() - new Date(iso).getTime();
  if (elapsed < RELATIVE_UNITS[2][1]) return 'just now';
  if (elapsed >= (MAX_RELATIVE_DAYS + 1) * RELATIVE_UNITS[0][1]) return formatDateTime(iso);
  const [unit, size] = RELATIVE_UNITS.find(([, unitSize]) => elapsed >= unitSize);
  return relativeFormat.format(-Math.floor(elapsed / size), unit);
}
