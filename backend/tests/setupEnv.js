// Runs before every test file: force the test environment so the app
// never picks up development settings from a local .env file.
process.env.NODE_ENV = 'test';
// Fast hashing in tests (production uses 12, see ARCHITECTURE.md §8).
process.env.BCRYPT_COST = '4';
// A fixed secret so tests work without a JWT_SECRET in .env (e.g. in CI). Test-only value.
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-secret-not-used-anywhere-else-0123456789';
