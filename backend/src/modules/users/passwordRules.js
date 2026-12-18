// Password rules from IMPLEMENTATION.md F-02 §4, shared by the users API and the admin seed.
// 72 is bcrypt's limit: anything longer would be silently cut off.
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 72;
const HAS_LETTER = /[a-z]/i;
const HAS_DIGIT = /\d/;

module.exports = { PASSWORD_MIN, PASSWORD_MAX, HAS_LETTER, HAS_DIGIT };
