// SPDX-FileCopyrightText: 2026 the Kitchen Suite contributors
// SPDX-License-Identifier: MIT
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', 'dist-release/**', '**/recipe.mjs'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-explicit-any': 'error', eqeqeq: 'error', 'prefer-const': 'error' } },
  { files: ['packages/node-view/**/*.js'], languageOptions: { globals: Object.fromEntries(['document', 'window', 'customElements', 'HTMLElement', 'CustomEvent', 'addEventListener', 'removeEventListener', 'getComputedStyle', 'innerWidth', 'innerHeight', 'setTimeout', 'clearTimeout', 'DOMMatrix', 'CSS', 'localStorage', 'Option'].map((g) => [g, 'readonly'])) } },
  { files: ['tools/**/*.mjs'], languageOptions: { globals: { console: 'readonly', process: 'readonly', URL: 'readonly' } } },
  {
    // packages/core must run in a browser, VS Code and Electron: nothing from Node.
    files: ['packages/core/src/**', 'packages/interpreter/src/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['node:*', 'fs', 'path', 'crypto', 'os'] }],
      'no-restricted-globals': ['error', 'process', 'Buffer', '__dirname', 'require', 'global'],
    },
  },
);
