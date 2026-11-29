const base = require('../jest.config.base');

/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  ...base,
  rootDir: '.',
  testRegex: '.e2e-spec.ts$',
  globalSetup: './setup.ts',
};
