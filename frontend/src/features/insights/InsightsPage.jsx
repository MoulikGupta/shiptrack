import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { getInsights } from '../../api/insights';
import AreaChart from '../../components/AreaChart';
import ErrorState from '../../components/ErrorState';
import HorizontalBars from '../../components/HorizontalBars';
import Panel from '../../components/Panel';
import Skeleton from '../../components/Skeleton';
import { useApi } from '../../hooks/useApi';
import { usePageTitle } from '../../hooks/usePageTitle';
import { formatHours, formatNumber } from '../../utils/format';
import { PERIODS, delayChartData, periodFor, readDays } from './insightsRules';

function OnTime({ onTime }) {
  return (
    <Panel title="On-time delivery">
      {onTime.percent === null ? (
        <p className="muted">No delivered shipments with an expected date in this period.</p>
      ) : (
        <>
          <p className="insights__big">{formatNumber(onTime.percent)}%</p>
          <p className="muted">
            {formatNumber(onTime.onTime)} of {formatNumber(onTime.withEta)} delivered shipments with an expected date
            arrived on or before it. {formatNumber(onTime.delivered)} delivered in total.
          </p>
        </>
      )}
    </Panel>
  );
}

function DelayTrend({ weeks }) {
  const hasActivity = weeks.some((week) => week.active > 0);
  return (
    <Panel title="Delay rate per week">
      {hasActivity ? (
        <>
          <AreaChart
            data={delayChartData(weeks)}
            title="Delay rate per week"
            unit="% of moving shipments delayed"
            colorVar="--status-delayed"
          />
          <p className="muted insights__note">
            Each point: of the shipments with any tracking event that week, the share that reported a delay.
          </p>
        </>
      ) : (
        <p className="muted">No tracking events in this period.</p>
      )}
    </Panel>
  );
}

function Lanes({ lanes }) {
  return (
    <Panel title="Transit time by lane">
      {lanes.length === 0 ? (
        <p className="muted">No deliveries with a transit time in this period.</p>
      ) : (
        <div className="data-table">
          <table>
            <caption className="visually-hidden">
              Busiest lanes: time from first in transit to delivered, median and 90th percentile
            </caption>
            <thead>
              <tr>
                <th scope="col">Lane</th>
                <th scope="col">Shipments</th>
                <th scope="col">Median</th>
                <th scope="col">9 in 10 within</th>
              </tr>
            </thead>
            <tbody>
              {lanes.map((lane) => (
                <tr key={`${lane.origin}→${lane.destination}`}>
                  <th scope="row">
                    {lane.origin} → {lane.destination}
                  </th>
                  <td>{formatNumber(lane.shipments)}</td>
                  <td>{formatHours(lane.medianHours)}</td>
                  <td>{formatHours(lane.p90Hours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function HubDwell({ hubs }) {
  return (
    <Panel title="Time spent at hubs (median hours)">
      {hubs.length === 0 ? (
        <p className="muted">No two events in a row at the same hub in this period.</p>
      ) : (
        <>
          <HorizontalBars
            rows={hubs.map((hub) => ({ label: hub.hub, value: hub.medianHours }))}
            colorVar="--status-in-transit"
            unit="hours (median)"
          />
          <p className="muted insights__note">
            Time between two events in a row at the same hub, e.g. created → left the origin.
          </p>
        </>
      )}
    </Panel>
  );
}

function InsightsSkeleton() {
  return (
    <div aria-busy="true" className="dashboard-grid">
      <span className="visually-hidden">Loading insights…</span>
      {[1, 2, 3, 4].map((key) => (
        <Skeleton key={key} height={220} />
      ))}
    </div>
  );
}

/**
 * Insights (ADVANCED_TRACK A-09), for every role: how reliable the network was over a period.
 */
export default function InsightsPage() {
  usePageTitle('Insights');
  const [params, setParams] = useSearchParams();
  const days = readDays(params);
  const fetchInsights = useCallback(() => getInsights(periodFor(days)), [days]);
  const { data, loading, error, reload } = useApi(fetchInsights);
  const insights = data?.data;

  let body;
  if (error) {
    body = <ErrorState message={`Could not load the insights. ${error.message}`} onRetry={reload} />;
  } else if (loading || !insights) {
    body = <InsightsSkeleton />;
  } else {
    body = (
      <div className="dashboard-grid">
        <OnTime onTime={insights.onTime} />
        <DelayTrend weeks={insights.delayTrend} />
        <Lanes lanes={insights.lanes} />
        <HubDwell hubs={insights.hubDwell} />
      </div>
    );
  }

  return (
    <section>
      <div className="page__header">
        <div>
          <h1 className="page__title">Insights</h1>
          <p className="page__subtitle">Delivery performance across the network</p>
        </div>
        <div className="page__actions">
          <label className="filter-bar__field">
            <span className="visually-hidden">Period</span>
            <select value={days} onChange={(event) => setParams({ days: event.target.value })}>
              {PERIODS.map((period) => (
                <option key={period.days} value={period.days}>
                  {period.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {body}
    </section>
  );
}
