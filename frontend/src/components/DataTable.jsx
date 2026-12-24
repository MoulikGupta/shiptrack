import Skeleton from './Skeleton';

const SKELETON_ROWS = 5;

/**
 * Sortable table (IMPLEMENTATION.md §7.4). Sortable headers are real buttons with aria-sort.
 * @param {{
 *   caption: string,
 *   columns: { key: string, header: string, sortKey?: string, render: (row) => any, className?: string }[],
 *   rows: object[] | null, loading: boolean,
 *   sort: { by: string, dir: 'asc'|'desc' }, onSort: (sortKey) => void,
 *   getRowKey: (row) => any, isRowSelected?: (row) => boolean, onRowClick?: (row) => void,
 * }} props
 */
export default function DataTable({
  caption,
  columns,
  rows,
  loading,
  sort,
  onSort,
  getRowKey,
  isRowSelected,
  onRowClick,
}) {
  return (
    <div className="data-table">
      <table>
        <caption className="visually-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => {
              const active = column.sortKey && column.sortKey === sort.by;
              const ariaSort = active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined;
              return (
                <th key={column.key} scope="col" aria-sort={ariaSort} className={column.className}>
                  {column.sortKey ? (
                    <button type="button" className="data-table__sort" onClick={() => onSort(column.sortKey)}>
                      {column.header}
                      <span aria-hidden="true" className="data-table__arrow">
                        {active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}
                      </span>
                    </button>
                  ) : (
                    column.header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {loading
            ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
                <tr key={index} aria-hidden="true">
                  {columns.map((column) => (
                    <td key={column.key} className={column.className}>
                      <Skeleton width="70%" />
                    </td>
                  ))}
                </tr>
              ))
            : rows.map((row) => (
                <tr
                  key={getRowKey(row)}
                  className={isRowSelected?.(row) ? 'is-selected' : undefined}
                  // Mouse convenience only; keyboard users use the link inside the row (§7.8).
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                >
                  {columns.map((column) => (
                    <td key={column.key} className={column.className}>
                      {column.render(row)}
                    </td>
                  ))}
                </tr>
              ))}
        </tbody>
      </table>
    </div>
  );
}
