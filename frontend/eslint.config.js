import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  { ignores: ['dist/', 'coverage/'] },
  js.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    files: ['**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: globals.browser,
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      'no-console': 'error',
      // Core ESLint cannot see that a component is used inside JSX, so names
      // starting with a capital letter (components) are not reported as unused.
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', ignoreRestSiblings: true }],
    },
  },
  {
    files: ['tests/**/*.{js,jsx}', 'vite.config.js', 'playwright.config.js', 'e2e/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
  },
];
