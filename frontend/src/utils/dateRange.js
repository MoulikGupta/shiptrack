// Date-range presets for the shipment filters (IMPLEMENTATION.md F-03).
// The URL stores the preset name, not dates, so a shared link stays "last 7 days" tomorrow too.
export const DATE_RANGES = Object.freeze([
  { key: 'today', label: 'Today', days: 1 },
  { key: '3d', label: 'Last 3 days', days: 3 },
  { key: '7d', label: 'Last 7 days', days: 7 },
]);

/** YYYY-MM-DD for a Date, in the browser's local timezone. */
export function toLocalDateString(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** @returns {{ from: string, to: string } | null} inclusive dates for a preset key */
export function rangeToDates(key, today = new Date()) {
  const range = DATE_RANGES.find((r) => r.key === key);
  if (!range) {
    return null;
  }
  const from = new Date(today);
  from.setDate(from.getDate() - (range.days - 1));
  return { from: toLocalDateString(from), to: toLocalDateString(today) };
}
