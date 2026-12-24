import { FIELD_LABELS, formatValue } from './activityRules';

/**
 * Before/after table of one audit entry (A-02). Fields that changed are marked in words, not only by colour.
 * @param {{ before: object|null, after: object|null }} props
 */
export default function ChangeDetails({ before, after }) {
  const fields = [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])];
  if (fields.length === 0) {
    return <p className="muted">No details recorded.</p>;
  }
  return (
    <table className="change-table">
      <thead>
        <tr>
          <th scope="col">Field</th>
          {before && <th scope="col">Before</th>}
          {after && <th scope="col">After</th>}
        </tr>
      </thead>
      <tbody>
        {fields.map((field) => {
          const changed = before && after && JSON.stringify(before[field]) !== JSON.stringify(after[field]);
          return (
            <tr key={field} className={changed ? 'change-table__row--changed' : undefined}>
              <th scope="row">
                {FIELD_LABELS[field] ?? field}
                {changed && <span className="visually-hidden"> (changed)</span>}
              </th>
              {before && <td>{formatValue(before[field])}</td>}
              {after && <td>{formatValue(after[field])}</td>}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
