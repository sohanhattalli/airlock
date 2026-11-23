import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

const MODEL_MESSAGE = 'Only web/src/core/gateway.ts may create models (AGENTS.md R4b).';
const MODEL_IMPORTS = ['firebase/ai', '@firebase/ai'].map((name) => ({
  name,
  importNames: ['getGenerativeModel', 'GenerativeModel'],
  message: MODEL_MESSAGE,
}));
const NO_REACT = [
  {
    group: ['react', 'react-*', 'react/*'],
    message: 'web/src/core must not import React (AGENTS.md R6).',
  },
];

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules'] },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [js.configs.recommended, ...tseslint.configs.strict, prettier],
    languageOptions: { ecmaVersion: 2023, globals: globals.browser },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs['recommended-latest'].rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // R4b: only the gateway may create or construct models. R6: core has no React.
    // These share one rule, so they are configured per file group (a later block replaces an earlier one).
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/core/**'],
    rules: { 'no-restricted-imports': ['error', { paths: MODEL_IMPORTS }] },
  },
  {
    files: ['src/core/**/*.ts'],
    ignores: ['src/core/gateway.ts'],
    rules: { 'no-restricted-imports': ['error', { paths: MODEL_IMPORTS, patterns: NO_REACT }] },
  },
  {
    files: ['src/core/gateway.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: NO_REACT }] },
  },
  {
    // R1: only core/deviceStatus.ts (and its test) may touch Chrome's LanguageModel API.
    // Matches any identifier or string named LanguageModel, so casts and local declarations are caught too.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/core/deviceStatus.ts', 'src/core/deviceStatus.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "Identifier[name='LanguageModel']",
          message: 'Only web/src/core/deviceStatus.ts may read LanguageModel (AGENTS.md R1).',
        },
        {
          selector: "Literal[value='LanguageModel']",
          message: 'Only web/src/core/deviceStatus.ts may read LanguageModel (AGENTS.md R1).',
        },
      ],
    },
  },
  {
    // R1: deviceStatus.ts is read-only. It may call availability() and nothing else.
    files: ['src/core/deviceStatus.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'MemberExpression[property.name=/^(create|prompt|promptStreaming|append|measureInputUsage|measureContextUsage|clone|destroy|params)$/]',
          message: 'deviceStatus.ts may only call LanguageModel.availability() (AGENTS.md R1).',
        },
      ],
    },
  },
  {
    // Tests may assert that an element exists with `!`.
    files: ['**/*.test.{ts,tsx}'],
    rules: { '@typescript-eslint/no-non-null-assertion': 'off' },
  },
  {
    files: ['vite.config.ts', 'eslint.config.js', 'tests/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
);
