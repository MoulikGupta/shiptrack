// The one place role names are defined, so no role string is repeated elsewhere.
// Must match the CHECK constraint in migrations/001_users.sql.
const ROLES = Object.freeze({
  ADMIN: 'admin',
  OPERATOR: 'operator',
  VIEWER: 'viewer',
});

const ROLE_VALUES = Object.freeze(Object.values(ROLES));

module.exports = { ROLES, ROLE_VALUES };
