// Every test runs in the time zone of St. John's, Newfoundland: 3 hours 30 minutes behind UTC, with daylight saving
// time, so that a mistake in the handling of time zones shows on any machine. CI runs the tests once more with TZ=UTC.
// Jest reads this file before it starts the processes of the tests, which inherit the variable (time-zone.spec.ts).
process.env.TZ ||= 'America/St_Johns';

// One project: routing-controllers supports only the decorators of experimentalDecorators, whose parameter
// decorators and decorator metadata it relies on.
/** @type {import('jest').Config} */
export default {
  testEnvironment: 'node',
  testMatch: ['<rootDir>/test/**/*.spec.ts'],
  // The sources import each other with the .js extension that Node ESM needs; Jest resolves the .ts file.
  moduleNameMapper: { '^(\\.{1,2}/.*)\\.js$': '$1' },
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/test/tsconfig.json' }],
    // The OpenAPI validator that the tests of the openapi entry use is published only as ES modules, and the tests run
    // as CommonJS: ts-jest converts its files.
    '/node_modules/@seriousme/openapi-schema-validator/.+\\.js$': [
      'ts-jest',
      { tsconfig: { allowJs: true, module: 'commonjs', isolatedModules: true, sourceMap: false } },
    ],
  },
  transformIgnorePatterns: ['/node_modules/(?!@seriousme/openapi-schema-validator/)'],
  // First the guard that keeps the connections of the tests within the machine (test/setup/network-guard.ts), then
  // reflect-metadata, through which the library reads the parameter types with Reflect.getMetadata.
  setupFiles: ['<rootDir>/test/setup/no-network.ts', 'reflect-metadata'],
  // Fails the tests that tried to connect outside the machine.
  setupFilesAfterEnv: ['<rootDir>/test/setup/network-check.ts'],
  testTimeout: 30000,
  // The tests of a file run in a random order, so that a test that needs another to run first shows. Jest prints the
  // seed of the run, and `--seed=<seed>` repeats its order.
  randomize: true,
  collectCoverageFrom: [
    'src/**/*.ts',
    // An index file only re-exports, and a file of types leaves no code in the JavaScript (naming.spec.ts).
    '!src/**/index.ts',
    '!src/**/*.interface.ts',
    '!src/**/*.type.ts',
  ],
  // Every statement, branch, function and line of src/ runs in the tests, as measured on 16 December 2026, but for the
  // code that an `istanbul ignore` comment leaves out in place, with its reason: a change that leaves code untested
  // fails the check. Never lower these floors.
  coverageThreshold: {
    global: { statements: 100, branches: 100, functions: 100, lines: 100 },
  },
};
