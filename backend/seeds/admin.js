// Creates the first admin from SEED_ADMIN_* (IMPLEMENTATION.md E-09).
// Safe to run again: if the email already exists nothing changes
// (the password of an existing admin is never reset by the seed).
const bcrypt = require('bcryptjs');
const { z } = require('zod');
const { ROLES } = require('../src/modules/users/roles');
const { PASSWORD_MIN, PASSWORD_MAX, HAS_LETTER, HAS_DIGIT } = require('../src/modules/users/passwordRules');

// Same rules as creating a user (IMPLEMENTATION.md F-02 §4).
const adminSchema = z.object({
  name: z.string({ error: 'SEED_ADMIN_NAME is required' }).trim().min(2).max(100),
  email: z
    .string({ error: 'SEED_ADMIN_EMAIL is required' })
    .trim()
    .toLowerCase()
    .max(254)
    .pipe(z.email('SEED_ADMIN_EMAIL must be a valid email')),
  password: z
    .string({ error: 'SEED_ADMIN_PASSWORD is required' })
    .min(PASSWORD_MIN, `SEED_ADMIN_PASSWORD must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters`)
    .max(PASSWORD_MAX, `SEED_ADMIN_PASSWORD must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters`)
    .regex(HAS_LETTER, 'SEED_ADMIN_PASSWORD needs at least one letter')
    .regex(HAS_DIGIT, 'SEED_ADMIN_PASSWORD needs at least one digit'),
});

/**
 * @returns {Promise<boolean>} true if a new admin was created
 */
async function seedAdmin(db, input, bcryptCost) {
  const parsed = adminSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(parsed.error.issues.map((issue) => issue.message).join('; '));
  }
  const { name, email, password } = parsed.data;

  const existing = await db.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [email]);
  if (existing.rowCount > 0) {
    return false;
  }
  const passwordHash = await bcrypt.hash(password, bcryptCost);
  // ON CONFLICT covers the rare case of two seed runs at the same time.
  const result = await db.query(
    `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)
     ON CONFLICT ((lower(email))) DO NOTHING`,
    [name, email, passwordHash, ROLES.ADMIN],
  );
  return result.rowCount === 1;
}

module.exports = { seedAdmin };
