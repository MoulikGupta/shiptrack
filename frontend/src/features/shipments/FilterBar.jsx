import { useEffect, useRef, useState } from 'react';
import { STATUSES } from '../../utils/status';
import { DATE_RANGES } from '../../utils/dateRange';

export const SEARCH_DEBOUNCE_MS = 300;

/** Search, status and date-range filters. Search is debounced before it reaches the URL. */
export default function FilterBar({ filters, onChange }) {
  const [searchText, setSearchText] = useState(filters.q);
  const [lastUrlQ, setLastUrlQ] = useState(filters.q);
  const timer = useRef(null);

  // The URL can change from outside (Clear filters, back button): show its value.
  // Adjusting state during render is React's recommended pattern for this.
  if (filters.q !== lastUrlQ) {
    setLastUrlQ(filters.q);
    setSearchText(filters.q);
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  function handleSearch(event) {
    const value = event.target.value;
    setSearchText(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => onChange({ q: value.trim() }), SEARCH_DEBOUNCE_MS);
  }

  return (
    <div className="filter-bar" role="search">
      <label className="filter-bar__field filter-bar__field--search">
        <span className="visually-hidden">Search shipments</span>
        <input
          type="search"
          value={searchText}
          onChange={handleSearch}
          maxLength={100}
          placeholder="Search number, city or consignee"
        />
      </label>
      <label className="filter-bar__field">
        <span className="visually-hidden">Status</span>
        <select value={filters.status} onChange={(event) => onChange({ status: event.target.value })}>
          <option value="">All statuses</option>
          {STATUSES.map((status) => (
            <option key={status.key} value={status.key}>
              {status.label}
            </option>
          ))}
        </select>
      </label>
      <label className="filter-bar__field">
        <span className="visually-hidden">Created</span>
        <select value={filters.range} onChange={(event) => onChange({ range: event.target.value })}>
          <option value="">Any date</option>
          {DATE_RANGES.map((range) => (
            <option key={range.key} value={range.key}>
              {range.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
