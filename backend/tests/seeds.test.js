const bcrypt = require('bcryptjs');
const { pool, query, closePool } = require('../src/db/pool');
const { seedHubs } = require('../seeds/hubs');
const { seedAdmin } = require('../seeds/admin');
const { HUBS } = require('../src/modules/hubs/hubList');

const BCRYPT_COST = 4;
const adminEmail = `seed.admin.${Date.now()}@test.local`;

afterAll(async () => {
  await query('DELETE FROM users WHERE lower(email) = lower($1)', [adminEmail]);
  await closePool();
});

describe('seedHubs', () => {
  it('inserts all 25 hubs and adds nothing when run again', async () => {
    await seedHubs(pool);
    const secondRun = await seedHubs(pool);

    const { rows } = await query('SELECT name FROM hubs WHERE name = ANY($1)', [HUBS.map((hub) => hub.name)]);
    expect(rows).toHaveLength(25);
    expect(secondRun).toBe(0);
  });
});

describe('seedAdmin', () => {
  const input = { name: 'Seed Admin', email: adminEmail, password: 'FirstPassw0rd' };

  it('creates one admin with a bcrypt hash and does not change it on a second run', async () => {
    const created = await seedAdmin(pool, input, BCRYPT_COST);
    const again = await seedAdmin(
      pool,
      { ...input, email: adminEmail.toUpperCase(), password: 'OtherPassw0rd' },
      BCRYPT_COST,
    );

    const { rows } = await query('SELECT role, password_hash FROM users WHERE lower(email) = lower($1)', [adminEmail]);
    expect(created).toBe(true);
    expect(again).toBe(false);
    expect(rows).toHaveLength(1);
    expect(rows[0].role).toBe('admin');
    expect(await bcrypt.compare('FirstPassw0rd', rows[0].password_hash)).toBe(true);
  });

  it('refuses a weak password without touching the database', async () => {
    const weak = { name: 'Weak', email: `weak.${Date.now()}@test.local`, password: 'short' };

    await expect(seedAdmin(pool, weak, BCRYPT_COST)).rejects.toThrow('SEED_ADMIN_PASSWORD must be 8–72 characters');
  });

  it('refuses when the seed variables are missing', async () => {
    await expect(seedAdmin(pool, {}, BCRYPT_COST)).rejects.toThrow('SEED_ADMIN_NAME is required');
  });
});
