// Same rules as the API (IMPLEMENTATION.md F-02 §4), checked before sending so errors show at once.
export const NAME_MIN = 2;
export const NAME_MAX = 100;
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 72;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** @returns {string|null} what is wrong with a new password, or null (also used by change password, A-11) */
export function passwordProblem(password) {
  if (password.length < PASSWORD_MIN || password.length > PASSWORD_MAX)
    return `Password must be ${PASSWORD_MIN}–${PASSWORD_MAX} characters`;
  if (!/[a-z]/i.test(password)) return 'Password needs at least one letter';
  if (!/\d/.test(password)) return 'Password needs at least one digit';
  return null;
}

/** @returns {Record<string, string>} { field: message } for every problem */
export function validateNewUser({ name, email, password, role }) {
  const errors = {};
  const trimmedName = name.trim();
  if (trimmedName.length < NAME_MIN || trimmedName.length > NAME_MAX)
    errors.name = `Name must be ${NAME_MIN}–${NAME_MAX} characters`;
  if (!email.trim()) errors.email = 'Email is required';
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = 'Enter a valid email address';
  const problem = passwordProblem(password);
  if (problem) errors.password = problem;
  if (!role) errors.role = 'Choose a role';
  return errors;
}
