// All SQL for the hubs table. NUMERIC columns are cast to float8 so JSON gets numbers.
const { query } = require('../../db/pool');

async function listActiveHubs() {
  const { rows } = await query(
    `SELECT id::int AS id, name, state, lat::float8 AS lat, lng::float8 AS lng
       FROM hubs WHERE is_active ORDER BY name`,
  );
  return rows;
}

// Which of these names are active hubs? Exact, case-sensitive match (E-01).
async function findActiveHubNames(names) {
  const { rows } = await query('SELECT name FROM hubs WHERE is_active AND name = ANY($1::text[])', [names]);
  return rows.map((row) => row.name);
}

module.exports = { listActiveHubs, findActiveHubNames };
