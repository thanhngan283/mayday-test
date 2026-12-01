const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '.env.test'), quiet: true });

const targetName = (process.env.MAYDAY_TEST_TARGET_NAME || 'local-target')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const reportDir = path.resolve(__dirname, 'reports', targetName, timestamp);

module.exports = {
    testEnvironment: 'node',
    testMatch: ['<rootDir>/tests/integration/**/*.integration.js'],
    testTimeout: 120000,
    maxWorkers: 1,
    reporters: [
        'default',
        [
            'jest-html-reporters',
            {
                publicPath: reportDir,
                filename: 'report.html',
                pageTitle: `MAYDAY API Test - ${targetName}`,
                expand: false
            }
        ],
        [
            '<rootDir>/reporters/mayday-reporter.js',
            { outputDir: reportDir }
        ]
    ]
};
