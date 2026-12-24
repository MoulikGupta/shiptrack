import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { STATUSES } from '../../utils/status';
import { DATE_RANGES } from '../../utils/dateRange';

export const PAGE_SIZE = 20;
const SORT_KEYS = ['shipmentNo', 'origin', 'consignee', 'weightKg', 'status', 'expectedDeliveryDate', 'createdAt'];
const DEFAULTS = Object.freeze({
  q: '',
  status: '',
  range: '',
  atRisk: false,
  page: 1,
  sortBy: 'createdAt',
  sortDir: 'desc',
});

// Ignore anything in the URL that is not a known value, so a hand-edited link never breaks the page.
function readFilters(params) {
  const status = params.get('status') ?? '';
  const range = params.get('range') ?? '';
  const sortBy = params.get('sortBy') ?? '';
  const page = Number.parseInt(params.get('page') ?? '', 10);
  return {
    q: (params.get('q') ?? '').slice(0, 100),
    status: STATUSES.some((s) => s.key === status) ? status : DEFAULTS.status,
    range: DATE_RANGES.some((r) => r.key === range) ? range : DEFAULTS.range,
    atRisk: params.get('atRisk') === 'true', // A-16: planned route predicts arrival after the ETA
    page: page >= 1 ? page : DEFAULTS.page,
    sortBy: SORT_KEYS.includes(sortBy) ? sortBy : DEFAULTS.sortBy,
    sortDir: params.get('sortDir') === 'asc' ? 'asc' : DEFAULTS.sortDir,
  };
}

/**
 * List filters, sort and page live in the URL query string (IMPLEMENTATION.md F-03).
 * @returns {{ filters, updateFilters: (changes) => void, clearFilters: () => void, hasFilters: boolean }}
 */
export function useShipmentFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => readFilters(params), [params]);

  // Any change other than the page itself goes back to page 1.
  const updateFilters = useCallback(
    (changes) => {
      setParams(
        (current) => {
          const next = { ...readFilters(current), page: 1, ...changes };
          const query = new URLSearchParams();
          for (const [key, value] of Object.entries(next)) {
            if (value !== '' && value !== DEFAULTS[key]) {
              query.set(key, String(value));
            }
          }
          return query;
        },
        { replace: 'q' in changes }, // typing should not create one history entry per keystroke
      );
    },
    [setParams],
  );

  const clearFilters = useCallback(
    () => updateFilters({ q: '', status: '', range: '', atRisk: false }),
    [updateFilters],
  );
  const hasFilters = Boolean(filters.q || filters.status || filters.range || filters.atRisk);

  return { filters, updateFilters, clearFilters, hasFilters };
}
