// Mutation testing, run by `npm run test:mutation`, and on GitHub Actions monthly and on demand: Stryker changes the
// code of src/ in small ways, one mutant at a time, runs the tests that cover the change, and reports the mutants that
// no test catches. It only reports, and it is not part of `npm run verify`.
export default {
  testRunner: 'jest',
  jest: { configFile: 'jest.config.js' },
  // Each process runs the tests again and again, and by default lets its heap grow by gigabytes before it cleans it: a
  // process for each core would then fill the memory, and slow tests would count as mutants caught. The first run, of all
  // the tests in one process, takes more than 1000 MB.
  testRunnerNodeArgs: ['--max-old-space-size=1500'],
  // A mutant that does not compile is left out, instead of counting as caught by the tests that fail to compile it.
  checkers: ['typescript'],
  tsconfigFile: 'tsconfig.json',
  // Stryker turns off the type checks of the files that the tests load, so that every mutant reaches the tests.
  // test/types is left out: Jest never runs it, and Stryker cannot parse `accessor` fields next to the
  // `@ts-expect-error` comments that it would have to remove.
  disableTypeChecks: '{src/**/*,test/*,test/!(types)/**/*}.ts',
  // The files that leave code in the JavaScript, as for the coverage in jest.config.js.
  mutate: ['src/**/*.ts', '!src/**/index.ts', '!src/**/*.interface.ts', '!src/**/*.type.ts'],
  coverageAnalysis: 'perTest',
  reporters: ['clear-text', 'progress', 'html'],
  htmlReporter: { fileName: 'reports/mutation/index.html' },
  // A low score never fails the run: the report is read, not enforced.
  thresholds: { high: 80, low: 60, break: null },
  tempDirName: '.stryker-tmp',
  // Stryker copies the project into a sandbox for each test runner: the output of other tools stays out of it.
  ignorePatterns: ['/coverage', '/dist', '/api-docs'],
};
