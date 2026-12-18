// @ts-check
import { join } from 'node:path';
import js from '@eslint/js';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import jest from 'eslint-plugin-jest';
import tseslint from 'typescript-eslint';

export default defineConfig(
  // The base, the same in class-transformer, class-validator and routing-controllers, down to the blocks of this
  // repository.
  // The files git ignores, such as the builds and the coverage, as Prettier does.
  includeIgnoreFile(join(import.meta.dirname, '.gitignore')),
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['src/**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
  },
  {
    files: ['test/**/*.ts'],
    extends: [tseslint.configs.recommendedTypeChecked, jest.configs['flat/recommended']],
    rules: {
      // The tests give the library loosely typed values, as its users do.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
    },
  },
  {
    // The scripts, the benchmark and the configuration files, in JavaScript. scripts/tsconfig.json type-checks them,
    // and the compiler reports the names that are not defined, as it does in the TypeScript files.
    files: ['*.{js,mjs,cjs}', 'scripts/**/*.{js,mjs,cjs}', 'bench/**/*.{js,mjs,cjs}'],
    rules: {
      'no-undef': 'off',
    },
  },
  {
    // A longer file or function is split into parts that each do one thing. Blank lines and comments do not count. The
    // tests are left out: a spec gathers the cases of one subject, and a test reads best in one piece.
    ignores: ['test/**'],
    rules: {
      'max-lines': ['error', { max: 400, skipBlankLines: true, skipComments: true }],
      'max-lines-per-function': ['error', { max: 50, skipBlankLines: true, skipComments: true }],
    },
  },

  // The blocks of routing-controllers.
);
