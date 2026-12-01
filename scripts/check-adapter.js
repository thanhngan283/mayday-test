const adapterValidation = require('../tests/integration/support/adapter-validation');
const { loadIntegrationConfig } = require('../tests/integration/support/config');

async function main() {
    const config = loadIntegrationConfig();
    const adapter = require(config.adapterPath);
    adapterValidation.requireAdapterMethods(adapter, ['assertTestDatabase', 'getRoleIds']);

    console.log('1. Verifying the connected isolated test database...');
    const database = await adapter.assertTestDatabase({
        expectedDatabaseName: config.databaseName
    });
    if (database?.isTestDatabase !== true || database.databaseName !== config.databaseName) {
        throw new Error(`Adapter did not confirm isolated test database "${config.databaseName}".`);
    }
    console.log('   -> OK');

    console.log('2. Checking required role IDs...');
    const roles = await adapter.getRoleIds({ expectedDatabaseName: config.databaseName });
    for (const role of ['admin', 'patient', 'doctor', 'nurse']) {
        if (!Number.isInteger(roles?.[role]) || roles[role] <= 0) {
            throw new Error(`getRoleIds() must return a positive integer "${role}" role ID.`);
        }
    }
    console.log('   -> OK');
    console.log('\nAdapter passed the base checks.');
}

main().catch(error => {
    console.error('\n[ADAPTER CHECK FAILED]', error.message);
    process.exitCode = 1;
});
