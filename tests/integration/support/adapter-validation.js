function requireAdapterMethods(adapter, methods) {
    const missing = methods.filter(methodName => typeof adapter[methodName] !== 'function');
    if (missing.length > 0) {
        throw new Error(
            `Adapter is missing required methods for this suite: ${missing.join(', ')}. ` +
            'Compare with tests/integration/adapters/adapter.example.js.'
        );
    }
}

module.exports = { requireAdapterMethods };
