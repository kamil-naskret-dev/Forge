const base = require('./jest.config.base');

/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  ...base,
  rootDir: 'src',
  testRegex: '.*\\.spec\\.ts$',
  collectCoverageFrom: ['**/*.(t|j)s', '!**/generated/**'],
  coverageDirectory: '../coverage',
};
