// Input rules for user management (IMPLEMENTATION.md F-02 §4, ARCHITECTURE.md §6.3).
const { z } = require('zod');
const { ROLE_VALUES } = require('./roles');
const { PASSWORD_MIN, PASSWORD_MAX, HAS_LETTER, HAS_DIGIT } = require('./passwordRules');

const NAME_MIN = 2;
const NAME_MAX = 100;
const EMAIL_MAX = 254;

const name = z
  .string({ error: 'Name is required' })
  .trim()
  .min(NAME_MIN, `Name must be ${NAME_MIN}–${NAME_MAX} characters`)
  .max(NAME_MAX, `Name must be ${NAME_MIN}–${NAME_MAX} characters`);

const role = z.enum(ROLE_VALUES, { error: 'Role must be admin, operator or viewer' });

const userIdParams = z.object({
  id: z.coerce
    .number({ error: 'User id must be a number' })
    .int({ error: 'User id must be a whole number' })
    .positive({ error: 'User id must be a positive number' }),
});

// Rules for a new password (F-02 §4), also used by change password (A-11).
// Not trimmed: spaces can be part of a password.
const newPassword = z
  .string({ error: 'Password is required' })
  .min(PASSWORD_MIN, `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters`)
  .max(PASSWORD_MAX, `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters`)
  .regex(HAS_LETTER, 'Password needs at least one letter')
  .regex(HAS_DIGIT, 'Password needs at least one digit');

const createUser = {
  body: z
    .object({
      name,
      // Stored lower-case, so the unique index and login lookups agree.
      email: z
        .string({ error: 'Email is required' })
        .trim()
        .toLowerCase()
        .min(1, 'Email is required')
        .max(EMAIL_MAX, `Email must be at most ${EMAIL_MAX} characters`)
        .pipe(z.email('Enter a valid email address')),
      password: newPassword,
      role,
    })
    .strict(),
};

const updateUser = {
  params: userIdParams,
  body: z
    .object({
      name: name.optional(),
      role: role.optional(),
      isActive: z.boolean({ error: 'isActive must be true or false' }).optional(),
    })
    .strict()
    .refine((body) => Object.keys(body).length > 0, { message: 'Send at least one field to change' }),
};

module.exports = { createUser, updateUser, newPassword };
