const fs = require('node:fs');
const path = require('node:path');

function stripAnsi(value) {
    return String(value || '').replace(/\x1b\[[0-9;]*m/g, '');
}

class MaydayReporter {
    constructor(_globalConfig, options) {
        this.options = options || {};
    }

    onRunComplete(_contexts, results) {
        const targetName = (process.env.MAYDAY_TEST_TARGET_NAME || 'local-target')
            .replace(/[^a-zA-Z0-9._-]/g, '_');
        const outputDir = this.options.outputDir ||
            path.resolve(process.cwd(), 'reports', targetName, 'latest');

        fs.mkdirSync(outputDir, { recursive: true });

        const csvRows = [
            [
                'Target',
                'Suite',
                'Test_Case_ID',
                'Title',
                'Status',
                'Duration_ms',
                'Failure_Message'
            ].join(',')
        ];
        const failedCases = [];

        for (const suite of results.testResults || []) {
            const suiteName = path.basename(suite.testFilePath || 'unknown');

            if (suite.failureMessage && (!suite.testResults || suite.testResults.length === 0)) {
                const cleanSuiteError = stripAnsi(suite.failureMessage)
                    .replace(/\s+/g, ' ')
                    .replace(/"/g, '""')
                    .slice(0, 800);

                csvRows.push([
                    targetName,
                    suiteName,
                    'SUITE_ERROR',
                    '"Suite execution error"',
                    'FAILED',
                    0,
                    `"${cleanSuiteError}"`
                ].join(','));

                failedCases.push({
                    suite: suiteName,
                    id: 'SUITE_ERROR',
                    error: stripAnsi(suite.failureMessage)
                });
                continue;
            }

            for (const testCase of suite.testResults || []) {
                const title = String(testCase.title || '');
                const idMatch = title.match(/^(W\d+-[A-Z0-9]+-\d+)/);
                const testCaseId = idMatch ? idMatch[1] : 'N/A';
                const status = (testCase.status || 'unknown').toUpperCase();
                const cleanTitle = `"${title.replace(/"/g, '""')}"`;
                const rawError = (testCase.failureMessages || []).map(stripAnsi).join(' | ');
                const cleanError = `"${rawError
                    .replace(/\s+/g, ' ')
                    .replace(/"/g, '""')
                    .slice(0, 800)}"`;

                csvRows.push([
                    targetName,
                    suiteName,
                    testCaseId,
                    cleanTitle,
                    status,
                    testCase.duration || 0,
                    cleanError
                ].join(','));

                if (status === 'FAILED') {
                    failedCases.push({
                        suite: suiteName,
                        id: testCaseId,
                        title,
                        error: rawError
                    });
                }
            }
        }

        const csvPath = path.join(outputDir, 'test-summary.csv');
        fs.writeFileSync(csvPath, '\uFEFF' + csvRows.join('\n'), 'utf8');

        const summaryPath = path.join(outputDir, 'raw-result.json');
        const summaryData = {
            target: targetName,
            executedAt: new Date().toISOString(),
            stats: {
                total: results.numTotalTests,
                passed: results.numPassedTests,
                failed: results.numFailedTests,
                skipped: results.numPendingTests
            },
            failedCases
        };
        fs.writeFileSync(summaryPath, JSON.stringify(summaryData, null, 2), 'utf8');

        console.log(`\n[MAYDAY REPORT] Đã xuất kết quả kiểm thử của "${targetName}" tại:`);
        console.log(`  - HTML Report : ${path.join(outputDir, 'report.html')}`);
        console.log(`  - Excel CSV   : ${csvPath}`);
        console.log(`  - JSON Summary: ${summaryPath}\n`);
    }
}

module.exports = MaydayReporter;
