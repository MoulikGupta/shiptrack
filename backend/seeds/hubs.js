// Inserts the 25 hub cities (ARCHITECTURE.md §5.4). Safe to run again:
// a hub that already exists is skipped, nothing is overwritten.
const { HUBS } = require('../src/modules/hubs/hubList');

/** @param {{ query: Function }} db the pool or a transaction client */
async function seedHubs(db) {
  let inserted = 0;
  for (const hub of HUBS) {
    const result = await db.query(
      'INSERT INTO hubs (name, lat, lng) VALUES ($1, $2, $3) ON CONFLICT (name) DO NOTHING',
      [hub.name, hub.lat, hub.lng],
    );
    inserted += result.rowCount;
  }
  return inserted;
}

module.exports = { seedHubs };
