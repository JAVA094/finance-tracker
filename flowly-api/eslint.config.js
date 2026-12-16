const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/**', 'coverage/**', '.pgdata/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: { ecmaVersion: 2023, sourceType: 'commonjs', globals: { ...globals.node } },
    rules: { 'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }] },
  },
  { files: ['scripts/*.mjs'], languageOptions: { sourceType: 'module', globals: { ...globals.node } } },
  { files: ['tests/**/*.js'], languageOptions: { globals: { ...globals.jest } } },
];
