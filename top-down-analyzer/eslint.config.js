import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'

// ESLint covers the .js/.jsx components (where the React-hooks rules matter most).
// The .ts/.tsx files are type- and syntax-checked by `npm run typecheck` (tsc),
// so they're intentionally excluded here to avoid pulling in a second TS parser.
export default [
  { ignores: ['dist', 'node_modules', 'api', '**/*.ts', '**/*.tsx'] },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...js.configs.recommended.rules,
      // The two classic hooks rules, pinned explicitly. eslint-plugin-react-hooks v7's
      // `recommended` preset also enables the React Compiler rule set as errors; adopt those
      // deliberately (they flag patterns the compiler can't optimize) rather than via a spread.
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      // Loosened for an established codebase: surface problems as warnings, not hard errors.
      'no-unused-vars': ['warn', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_' }],
      // New in ESLint 10's recommended set. Current hits are dead initializers (`let x = 0`
      // overwritten on every path) — style, not bugs — so warn alongside no-unused-vars.
      'no-useless-assignment': 'warn',
      // Empty catch blocks are intentional here — non-fatal fetches degrade gracefully.
      'no-empty': ['error', { allowEmptyCatch: true }],
    },
  },
]
