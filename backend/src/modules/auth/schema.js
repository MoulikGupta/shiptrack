// Input rules for login (IMPLEMENTATION.md F-01 §4).
const { z } = require('zod');

const EMAIL_MAX = 254;
const PASSWORD_MAX = 128;

const login = {
  body: z.object({
    email: z.string({ error: 'Email is required' })
      .trim()
      .toLowerCase()
      .min(1, 'Email is required')
      .max(EMAIL_MAX, `Email must be at most ${EMAIL_MAX} characters`)
      .pipe(z.email('Enter a valid email address')),
    // Not trimmed: spaces can be part of a password.
    password: z.string({ error: 'Password is required' })
      .min(1, 'Password is required')
      .max(PASSWORD_MAX, `Password must be at most ${PASSWORD_MAX} characters`),
  }).strict(),
};

module.exports = { login };
