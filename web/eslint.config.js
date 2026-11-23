import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';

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
    // R4b: only the gateway may create model instances.
    files: ['src/**/*.{ts,tsx}'],
    // src/lab/labModels.ts is a temporary exception for prompt 2; it moves into the gateway in prompt 3.
    ignores: ['src/core/gateway.ts', 'src/lab/labModels.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'firebase/ai',
              importNames: ['getGenerativeModel'],
              message: 'Only web/src/core/gateway.ts may call getGenerativeModel (AGENTS.md R4b).',
            },
          ],
        },
      ],
    },
  },
  {
    // Core stays framework-free so it can be unit tested (AGENTS.md R6).
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['react', 'react-*', 'react/*'],
              message: 'web/src/core must not import React (AGENTS.md R6).',
            },
          ],
          paths: [
            {
              name: 'firebase/ai',
              importNames: ['getGenerativeModel'],
              message: 'Only web/src/core/gateway.ts may call getGenerativeModel (AGENTS.md R4b).',
            },
          ],
        },
      ],
    },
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
    files: ['vite.config.ts', 'eslint.config.js', 'tests/**/*.ts'],
    languageOptions: { globals: globals.node },
  },
);
