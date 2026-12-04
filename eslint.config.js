// ESLint (npm run lint). The editor's parts in src/prezi/main/ share one scope (vite.config.js joins them into
// src/prezi/main.js), so they are checked joined – see scripts/lint.mjs; this file holds the rules.
import globals from 'globals';

export const rules = {
  // mistakes
  'no-undef': 'error', 'no-const-assign': 'error', 'no-import-assign': 'error', 'no-redeclare': 'error', 'no-dupe-keys': 'error',
  'no-dupe-args': 'error', 'no-func-assign': 'error', 'no-unreachable': 'error', 'no-constant-condition': ['error', { checkLoops: false }],
  'no-self-assign': 'error', 'no-unsafe-finally': 'error', 'use-isnan': 'error', 'valid-typeof': 'error', 'no-sparse-arrays': 'error',
  // dead code (reported, not failing: a few names are kept on purpose for hooks)
  'no-unused-vars': ['warn', { args: 'none', caughtErrors: 'none', varsIgnorePattern: '^_', ignoreRestSiblings: true }]
};
export const languageOptions = { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser, __APP_VERSION__: 'readonly' } };

export default [
  { ignores: ['dist/**', 'node_modules/**', 'public/**', 'src-tauri/**', 'src/prezi/main/**'] },
  { files: ['src/**/*.js'], languageOptions, rules },
  { files: ['scripts/**/*.mjs', '*.js'], languageOptions: { ...languageOptions, globals: { ...globals.node } }, rules },
  // tests: Node, plus the browser names of the code they run in the page (Playwright) or in jsdom
  { files: ['tests/**/*.mjs'], languageOptions: { ...languageOptions, globals: { ...globals.node, ...globals.browser } }, rules }
];
