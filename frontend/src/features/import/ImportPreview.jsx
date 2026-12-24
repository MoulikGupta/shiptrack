import { useState } from 'react';
import { IMPORT_COLUMNS, errorsByRow } from './importRules';

/**
 * The rows as the server read them (A-06), with problems marked: the row is highlighted, the cell
 * with the problem is outlined, and the messages are listed in the last column.
 * @param {{ rows: {row: number, values: object}[], errors: {row, field, message}[] }} props
 */
export default function ImportPreview({ rows, errors }) {
  const [onlyErrors, setOnlyErrors] = useState(errors.length > 0);
  const problems = errorsByRow(errors);
  const shown = onlyErrors ? rows.filter((row) => problems.has(row.row)) : rows;

  return (
    <div className="import-preview">
      {errors.length > 0 && (
        <label className="import-preview__filter">
          <input type="checkbox" checked={onlyErrors} onChange={(event) => setOnlyErrors(event.target.checked)} />
          Show only rows with problems
        </label>
      )}
      <div className="data-table import-preview__table">
        <table>
          <caption className="visually-hidden">Rows in the file</caption>
          <thead>
            <tr>
              <th scope="col">Row</th>
              {IMPORT_COLUMNS.map((column) => (
                <th key={column.key} scope="col">
                  {column.label}
                </th>
              ))}
              <th scope="col">Problems</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ row, values }) => {
              const rowProblems = problems.get(row) ?? [];
              const badFields = new Set(rowProblems.map((problem) => problem.field));
              return (
                <tr key={row} className={rowProblems.length > 0 ? 'import-preview__row--error' : undefined}>
                  <th scope="row">{row}</th>
                  {IMPORT_COLUMNS.map((column) => (
                    <td
                      key={column.key}
                      className={badFields.has(column.key) ? 'import-preview__cell--error' : undefined}
                    >
                      {values[column.key]}
                    </td>
                  ))}
                  <td>
                    {rowProblems.length === 0 ? (
                      <span className="muted">Ready</span>
                    ) : (
                      <ul className="import-preview__problems">
                        {rowProblems.map((problem) => (
                          <li key={`${problem.field}:${problem.message}`}>{problem.message}</li>
                        ))}
                      </ul>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
