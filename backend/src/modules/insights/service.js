// Insights (ADVANCED_TRACK A-09): on-time delivery, lane transit times, hub dwell time, weekly delays.
const config = require('../../config/env');
const { addDays, todayString } = require('../../utils/dates');
const repository = require('./repository');

const DEFAULT_DAYS = 90;

/** a ÷ b as a percentage with one decimal, or null when there is nothing to divide by. */
function percent(part, whole) {
  return whole === 0 ? null : Math.round((part / whole) * 1000) / 10;
}

/**
 * @param {{ from?: string, to?: string }} period inclusive dates; default the last 90 days
 */
async function getInsights({ from, to } = {}) {
  const timeZone = config.appTimezone;
  const periodTo = to ?? todayString(timeZone);
  const periodFrom = from ?? addDays(periodTo, -(DEFAULT_DAYS - 1));
  const [onTime, lanes, hubDwell, weeks] = await Promise.all([
    repository.onTimeCounts(timeZone, periodFrom, periodTo),
    repository.laneTransitTimes(timeZone, periodFrom, periodTo),
    repository.hubDwellTimes(timeZone, periodFrom, periodTo),
    repository.weeklyDelays(timeZone, periodFrom, periodTo),
  ]);
  return {
    from: periodFrom,
    to: periodTo,
    onTime: { ...onTime, percent: percent(onTime.onTime, onTime.withEta) },
    lanes,
    hubDwell,
    delayTrend: weeks.map((week) => ({ ...week, percent: percent(week.delayed, week.active) })),
  };
}

module.exports = { getInsights, DEFAULT_DAYS };
