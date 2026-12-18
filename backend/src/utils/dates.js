// Date helpers. Calendar dates ("which day is it?") depend on a timezone,
// so they always take APP_TIMEZONE explicitly (IMPLEMENTATION.md F-03).

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

// 'en-CA' formats dates as YYYY-MM-DD, which is what the API uses.
function toDateString(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}

function todayString(timeZone) {
  return toDateString(new Date(), timeZone);
}

// True for real calendar dates only: rejects 2026-02-30 and 2026-13-01.
function isValidDateString(value) {
  if (!DATE_PATTERN.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

// Adds days to a YYYY-MM-DD string (no timezone involved: pure calendar math).
function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

module.exports = { toDateString, todayString, isValidDateString, addDays };
