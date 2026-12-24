// The ONLY place in the backend that reads process.env (ARCHITECTURE.md §4.2).
// Validating at start-up means a bad config fails fast with a clear message,
// instead of failing later in some random request.
require('dotenv').config({ quiet: true });
const path = require('node:path');
const { URL } = require('node:url');
const { z } = require('zod');

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(4000),
    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
    APP_TIMEZONE: z.string().min(1).default('Asia/Kolkata'),
    DATABASE_URL: z.string().url().optional(),
    // Tests use their own database so they can never touch development data.
    DATABASE_URL_TEST: z.string().url().optional(),
    DATABASE_SSL: z.enum(['true', 'false']).default('false'),
    // Signs login tokens. Anyone who knows it can forge a token, so it must be long and random.
    JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
    JWT_EXPIRES_IN: z.string().min(1).default('15m'), // access token (A-11); the refresh cookie lasts 7 days
    // bcrypt work factor: 12 in real use; tests set 4 so they run fast.
    BCRYPT_COST: z.coerce.number().int().min(4).max(15).default(12),
    // Shipment documents (E-04): where files are kept. Only 'local' (a folder on disk) exists so far;
    // 's3' arrives with hosting. UPLOAD_DIR defaults to backend/uploads (git-ignored).
    STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
    UPLOAD_DIR: z
      .string()
      .min(1)
      .default(path.join(__dirname, '..', '..', 'uploads')),
    // Only needed by `npm run db:seed`; the seed script checks them itself.
    SEED_ADMIN_NAME: z.string().optional(),
    SEED_ADMIN_EMAIL: z.string().optional(),
    SEED_ADMIN_PASSWORD: z.string().optional(),
  })
  .superRefine((values, ctx) => {
    if (values.NODE_ENV !== 'test') {
      if (!values.DATABASE_URL) {
        ctx.addIssue({ code: 'custom', path: ['DATABASE_URL'], message: 'is required' });
      }
      return;
    }
    // Safety net: tests insert and delete rows, so only run against a *_test database.
    if (!values.DATABASE_URL_TEST || !getDatabaseName(values.DATABASE_URL_TEST).endsWith('_test')) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL_TEST'],
        message: 'is required in tests and must point at a database whose name ends in _test',
      });
    }
  });

// 'postgres://user@host:5432/shiptrack_test' -> 'shiptrack_test'
function getDatabaseName(url) {
  return new URL(url).pathname.slice(1);
}

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // The logger depends on this config, so plain stderr is the only option here.
  const problems = parsed.error.issues.map((issue) => `  ${issue.path.join('.')}: ${issue.message}`);
  process.stderr.write(`Invalid environment configuration:\n${problems.join('\n')}\n`);
  process.exit(1);
}

const env = parsed.data;

module.exports = {
  nodeEnv: env.NODE_ENV,
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  // Keep test output quiet unless someone asks for logs explicitly.
  logLevel: env.NODE_ENV === 'test' && !process.env.LOG_LEVEL ? 'silent' : env.LOG_LEVEL,
  appTimezone: env.APP_TIMEZONE,
  databaseUrl: env.NODE_ENV === 'test' ? env.DATABASE_URL_TEST : env.DATABASE_URL,
  databaseSsl: env.DATABASE_SSL === 'true',
  jwtSecret: env.JWT_SECRET,
  jwtExpiresIn: env.JWT_EXPIRES_IN,
  bcryptCost: env.BCRYPT_COST,
  storageDriver: env.STORAGE_DRIVER,
  uploadDir: path.resolve(env.UPLOAD_DIR),
  seedAdmin: {
    name: env.SEED_ADMIN_NAME,
    email: env.SEED_ADMIN_EMAIL,
    password: env.SEED_ADMIN_PASSWORD,
  },
};
