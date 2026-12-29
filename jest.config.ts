import type { Config } from 'jest';

const config: Config = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.spec.ts', '**/*.test.ts'],
  setupFilesAfterEnv: ['<rootDir>/tests/setup.ts'],
  testTimeout: 30000,
  verbose: true,
  // Run sequentially to preserve live backend/DB integrity during real API testing
  maxWorkers: 1,
  reporters: [
    'default',
    [
      'jest-html-reporters',
      {
        publicPath: './reports',
        filename: 'test-report.html',
        pageTitle: 'Dr.Mayday Backend v1 (Swagger 172 APIs) — Test Suite 2 Report',
        expand: true,
        openReport: false,
        hideIcon: false,
        includeFailureMsg: true,
        includeConsoleLog: true
      }
    ]
  ]
};

export default config;
