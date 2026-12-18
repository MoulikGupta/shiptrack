// Needs the migrated test database (DATABASE_URL_TEST, see docs/ARCHITECTURE.md §8).
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { pool, query, closePool } = require('../src/db/pool');
const { withTransaction } = require('../src/db/transaction');

// The hubs table is small and has a UNIQUE name, so it is a simple place to test writes.
function uniqueHubName() {
  return `Test hub ${Date.now()}-${Math.random()}`;
}

async function insertHub(client, name) {
  await client.query('INSERT INTO hubs (name, lat, lng) VALUES ($1, 0, 0)', [name]);
}

async function countHubs(name) {
  const { rows } = await query('SELECT count(*)::int AS n FROM hubs WHERE name = $1', [name]);
  return rows[0].n;
}

afterAll(() => closePool());

describe('database pool', () => {
  test('runs a parameterised query', async () => {
    const { rows } = await query('SELECT $1::int + 1 AS answer', [41]);
    expect(rows[0].answer).toBe(42);
  });

  test('is connected to the test database', async () => {
    const { rows } = await query('SELECT current_database() AS name');
    expect(rows[0].name).toMatch(/_test$/);
  });
});

describe('withTransaction', () => {
  test('commits all statements and returns the result', async () => {
    const name = uniqueHubName();
    const result = await withTransaction(async (client) => {
      await insertHub(client, name);
      return 'saved';
    });
    expect(result).toBe('saved');
    expect(await countHubs(name)).toBe(1);
    await query('DELETE FROM hubs WHERE name = $1', [name]);
  });

  test('rolls back every statement when one fails and rethrows the error', async () => {
    const name = uniqueHubName();
    const attempt = withTransaction(async (client) => {
      await insertHub(client, name);
      await insertHub(client, name); // duplicate name -> unique violation
    });
    await expect(attempt).rejects.toMatchObject({ code: '23505' });
    expect(await countHubs(name)).toBe(0);
  });

  test('rolls back when the work throws a non-database error', async () => {
    const name = uniqueHubName();
    const attempt = withTransaction(async (client) => {
      await insertHub(client, name);
      throw new Error('business rule failed');
    });
    await expect(attempt).rejects.toThrow('business rule failed');
    expect(await countHubs(name)).toBe(0);
  });

  test('always gives the client back to the pool', async () => {
    await withTransaction(async () => {}).catch(() => {});
    await withTransaction(async () => {
      throw new Error('fail');
    }).catch(() => {});
    expect(pool.idleCount).toBe(pool.totalCount);
    expect(pool.waitingCount).toBe(0);
  });
});

describe('test database guard', () => {
  function loadConfigWith(env) {
    return spawnSync(process.execPath, ['-e', "require('./src/config/env')"], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, ...env, NODE_ENV: 'test' },
      encoding: 'utf8',
    });
  }

  test('refuses to start tests against a database not named *_test', () => {
    const result = loadConfigWith({ DATABASE_URL_TEST: 'postgres://user@localhost:5432/shiptrack' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('DATABASE_URL_TEST');
  });

  test('accepts a database named *_test', () => {
    const result = loadConfigWith({ DATABASE_URL_TEST: 'postgres://user@localhost:5432/shiptrack_test' });
    expect(result.status).toBe(0);
  });
});
