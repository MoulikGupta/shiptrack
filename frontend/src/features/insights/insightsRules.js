import { toLocalDateString } from '../../utils/dateRange';

// Period choices; the URL keeps the number of days (?days=30), so a shared link stays "last 30 days".
export const PERIODS = Object.freeze([
  { days: 30, label: 'Last 30 days' },
  { days: 90, label: 'Last 90 days' },
  { days: 365, label: 'Last 12 months' },
]);
export const DEFAULT_DAYS = 90;

/** ?days= from the URL, or the default when it is missing or not one of the choices. */
export function readDays(params) {
  const days = Number(params.get('days'));
  return PERIODS.some((period) => period.days === days) ? days : DEFAULT_DAYS;
}

/** @returns {{ from: string, to: string }} the last `days` days, today included */
export function periodFor(days, today = new Date()) {
  const from = new Date(today);
  from.setDate(from.getDate() - (days - 1));
  return { from: toLocalDateString(from), to: toLocalDateString(today) };
}

/** Weekly delay rates as chart points; a week with no activity is drawn as 0. */
export function delayChartData(delayTrend) {
  return delayTrend.map((week) => ({ date: week.weekStart, count: week.percent ?? 0 }));
}
