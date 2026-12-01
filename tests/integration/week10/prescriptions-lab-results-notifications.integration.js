const crypto = require('node:crypto');
const request = require('supertest');
const { loadIntegrationConfig } = require('../support/config');
const { requireAdapterMethods } = require('../support/adapter-validation');

const config = loadIntegrationConfig();
const adapter = require(config.adapterPath);
const OK = '1000';

const catalog = {
    PRS: '1000,1000,1000,1000,1002,1002,1002,1002,1002,1003,1004,1004,1004,1004,9992,1009,9994,1010,1010,1003,9998,9998,9998,9998,1009,1009,1009',
    LRQ: '1000,1000,1000,1000,1002,1002,1002,1002,1002,1003,1004,1004,1004,1004,9992,1009,9994,1010,1003,9998,9998,9998,9998,1009,1009,1009',
    LRS: '1000,1000,1000,1000,1000,1000,1009,1003,1004,9992,9992,9998,9998,9998,9998',
    NTR: '1000,1000,1000,1000,1000,1002,1002,1002,1003,1004,1002,1004,1003,9998,9998,9998,9998',
    NTL: '1000,1000,1000,1000,1000,1000,1000,1004,1004,1003,9998,9998,9998,9998',
    NTU: '1000,1000,1000,1000,1009,9992,1003,1004,9998,9998,9998,9998',
    NTD: '1000,1000,9992,1009,9992,1003,1004,9998,9998,9998,9998'
};

const titles = {
    PRS: 'prescription creation',
    LRQ: 'lab-request creation',
    LRS: 'lab-result listing',
    NTR: 'FCM device-token registration',
    NTL: 'notification listing',
    NTU: 'marking notification read',
    NTD: 'notification deletion'
};

const allCases = Object.entries(catalog).flatMap(([prefix, codes]) =>
    codes.split(',').map((expected, index) => ({
        prefix,
        number: index + 1,
        id: `W10-${prefix}-${String(index + 1).padStart(2, '0')}`,
        expected,
        title: `${titles[prefix]} - workbook case ${index + 1}`
    }))
);
if (allCases.length !== 122 || new Set(allCases.map(item => item.id)).size !== 122) {
    throw new Error(`Week 10 workbook coverage must contain exactly 122 unique cases; found ${allCases.length}.`);
}

const phones = new Set();
const fixtureIds = new Set();
const recordIds = new Set();
const requestIds = new Set();
const notificationIds = new Set();
let roles;
let fixture;
let accounts;

function adapterMethod(name) {
    if (typeof adapter[name] !== 'function') throw new Error(`The target adapter must implement ${name}().`);
    return adapter[name].bind(adapter);
}

async function adapterCall(name, values = {}) {
    return adapterMethod(name)({ ...values, expectedDatabaseName: config.databaseName });
}

function uniqueName(prefix) {
    return `${prefix}_${crypto.randomBytes(8).toString('hex')}`;
}

function randomPhone() {
    return `09${crypto.randomInt(10000000, 100000000)}`;
}

function password() {
    return `Mayday-${crypto.randomBytes(12).toString('hex')}`;
}

function expectCode(response, expected) {
    expect(String(response?.body?.code)).toBe(String(expected));
}

function dataOf(response) {
    return response?.body?.data;
}

function itemsOf(response) {
    const data = dataOf(response);
    if (Array.isArray(data)) return data;
    for (const key of ['items', 'notifications', 'requests', 'records', 'results']) {
        if (Array.isArray(data?.[key])) return data[key];
    }
    return [];
}

async function api(method, endpoint, body, options = {}) {
    let call = request(config.baseUrl)[method](endpoint);
    if (options.token) call = call.set('Authorization', `Bearer ${options.token}`);
    if (options.authorization !== undefined) call = call.set('Authorization', options.authorization);
    if (options.query) call = call.query(options.query);
    if (options.rawBody !== undefined) call = call.set('Content-Type', 'application/json').send(options.rawBody);
    else if (body !== undefined) call = call.send(body);
    return call;
}

async function login(account) {
    const response = await api('post', '/api/auth/login', {
        phone: account.phone,
        password: account.password
    });
    expectCode(response, OK);
    account.token = dataOf(response)?.token;
    if (!account.token) throw new Error(`Week 10 ${account.role} login returned no token.`);
}

async function registerAccount(label, role, roleId) {
    const account = {
        role,
        fullName: `Mayday Week 10 ${label}`,
        phone: randomPhone(),
        password: password()
    };
    phones.add(account.phone);
    const signup = await api('post', '/api/auth/signup', {
        full_name: account.fullName,
        phone: account.phone,
        password: account.password
    });
    expectCode(signup, OK);
    account.userId = Number(dataOf(signup)?.user_id);
    if (!Number.isInteger(account.userId) || account.userId <= 0) {
        throw new Error(`Week 10 ${label} signup returned no positive user_id.`);
    }
    await adapterCall('promoteUser', { phone: account.phone, roleId });
    await login(account);
    return account;
}

async function recordFixture(status = 'in_progress', patient = accounts.patientA, doctor = accounts.doctor) {
    const result = await adapterCall('prepareWeek10MedicalRecord', {
        uniquePrefix: uniqueName('W10Record'),
        patientId: patient.userId,
        templateId: fixture.templateId,
        status,
        assignedDoctorId: doctor.userId
    });
    if (!Number.isInteger(Number(result?.medicalRecordId)) || Number(result.medicalRecordId) <= 0) {
        throw new Error('prepareWeek10MedicalRecord() returned no positive medicalRecordId.');
    }
    if (typeof result?.fixtureId === 'string') fixtureIds.add(result.fixtureId);
    recordIds.add(String(result.medicalRecordId));
    return String(result.medicalRecordId);
}

async function activeRecord(patient = accounts.patientA, doctor = accounts.doctor) {
    return recordFixture('in_progress', patient, doctor);
}

async function createLabRequest(recordId, items = [{ test_name: 'Complete blood count' }], note) {
    const body = { medical_record_id: Number(recordId), items };
    if (note !== undefined) body.note = note;
    const response = await api('post', '/api/lab-requests', body, { token: accounts.doctor.token });
    if (String(response?.body?.code) === OK) {
        const id = dataOf(response)?.id;
        if (id !== undefined) requestIds.add(String(id));
    }
    return response;
}

async function createPrescription(recordId, items = [{ medicine_name: 'Paracetamol' }], note) {
    const body = { medical_record_id: Number(recordId), items };
    if (note !== undefined) body.note = note;
    const response = await api('post', '/api/prescriptions', body, { token: accounts.doctor.token });
    return response;
}

async function authCase(kind, method, endpoint, body, account) {
    if (kind === 'missing') return api(method, endpoint, body);
    if (kind === 'invalid') return api(method, endpoint, body, { authorization: 'Basic abc' });
    if (kind === 'expired') {
        const result = await adapterCall('getExpiredToken', { phone: account.phone });
        const token = typeof result === 'string' ? result : result?.token;
        return api(method, endpoint, body, { token });
    }
    await login(account);
    await api('post', '/api/auth/logout', {}, { token: account.token });
    const response = await api(method, endpoint, body, { token: account.token });
    await login(account);
    return response;
}

async function runPrescription(number) {
    if (number >= 21 && number <= 24) {
        const kind = { 21: 'missing', 22: 'invalid', 23: 'expired', 24: 'logout' }[number];
        return authCase(kind, 'post', '/api/prescriptions', { medical_record_id: Number(await activeRecord()), items: [{ medicine_name: 'A' }] }, accounts.doctor);
    }
    if (number >= 25 && number <= 27) {
        const account = { 25: accounts.patient, 26: accounts.nurse, 27: accounts.admin }[number];
        return api('post', '/api/prescriptions', { medical_record_id: Number(await activeRecord()), items: [{ medicine_name: 'A' }] }, { token: account.token });
    }
    if (number === 1) {
        const response = await createPrescription(await activeRecord());
        expect(dataOf(response)).toEqual(expect.objectContaining({ prescription_id: expect.anything(), medical_record_id: expect.anything(), created_by: accounts.doctor.userId }));
        return response;
    }
    if (number === 2) return createPrescription(await activeRecord(), [{ medicine_name: 'A', dosage: '1', frequency: '2/day', duration: '3 days', instruction: 'After meal' }], 'Note');
    if (number === 3) return createPrescription(await activeRecord(), Array.from({ length: 30 }, (_, i) => ({ medicine_name: `Medicine ${i + 1}` })));
    if (number === 4) {
        const recordId = await activeRecord();
        const response = await createPrescription(recordId);
        expectCode(response, OK);
        const notifications = await api('get', '/api/notifications', undefined, { token: accounts.patient.token });
        expect(itemsOf(notifications).some(item => item.type === 'prescription')).toBe(true);
        return response;
    }
    if (number === 5) return api('post', '/api/prescriptions', { items: [{ medicine_name: 'A' }] }, { token: accounts.doctor.token });
    if (number === 6) return api('post', '/api/prescriptions', { medical_record_id: Number(await activeRecord()) }, { token: accounts.doctor.token });
    if (number === 7) return api('post', '/api/prescriptions', {}, { token: accounts.doctor.token });
    if (number === 8) return api('post', '/api/prescriptions', { medical_record_id: Number(await activeRecord()), items: [] }, { token: accounts.doctor.token });
    if (number === 9) {
        const recordId = await activeRecord();
        let last;
        for (const medicine_name of [undefined, '', null, '   ']) {
            const item = medicine_name === undefined ? {} : { medicine_name };
            last = await api('post', '/api/prescriptions', { medical_record_id: Number(recordId), items: [item] }, { token: accounts.doctor.token });
            expectCode(last, '1002');
        }
        return last;
    }
    if (number === 10) {
        let last;
        for (const body of [
            { medical_record_id: Number(await activeRecord()), items: 'abc' },
            { medical_record_id: Number(await activeRecord()), items: ['a'] },
            { medical_record_id: Number(await activeRecord()), items: [{ medicine_name: 123 }] },
            { medical_record_id: Number(await activeRecord()), items: [{ medicine_name: 'A', dosage: 123 }] },
            { medical_record_id: true, items: [{ medicine_name: 'A' }] }
        ]) { last = await api('post', '/api/prescriptions', body, { token: accounts.doctor.token }); expectCode(last, '1003'); }
        return last;
    }
    if (number === 11) {
        let last;
        for (const id of [0, -1]) { last = await api('post', '/api/prescriptions', { medical_record_id: id, items: [{ medicine_name: 'A' }] }, { token: accounts.doctor.token }); expectCode(last, '1004'); }
        return last;
    }
    if (number === 12) {
        let last;
        for (const medicine_name of ['x'.repeat(101), '<b>']) { last = await createPrescription(await activeRecord(), [{ medicine_name }]); expectCode(last, '1004'); }
        return last;
    }
    if (number === 13) {
        let last;
        for (const fields of [{ dosage: 'x'.repeat(51) }, { frequency: 'x'.repeat(51) }, { duration: 'x'.repeat(51) }, { instruction: 'x'.repeat(501) }]) {
            last = await createPrescription(await activeRecord(), [{ medicine_name: 'A', ...fields }]); expectCode(last, '1004');
        }
        last = await createPrescription(await activeRecord(), [{ medicine_name: 'A' }], 'x'.repeat(1001)); expectCode(last, '1004');
        return last;
    }
    if (number === 14) return createPrescription(await activeRecord(), Array.from({ length: 31 }, (_, i) => ({ medicine_name: `M${i}` })));
    if (number === 15) return api('post', '/api/prescriptions', { medical_record_id: 999999999, items: [{ medicine_name: 'A' }] }, { token: accounts.doctor.token });
    if (number === 16) return api('post', '/api/prescriptions', { medical_record_id: Number(await recordFixture('in_progress', accounts.patientA, accounts.doctorB)), items: [{ medicine_name: 'A' }] }, { token: accounts.doctor.token });
    if (number === 17) return api('post', '/api/prescriptions', { medical_record_id: Number(await recordFixture('pending')), items: [{ medicine_name: 'A' }] }, { token: accounts.doctor.token });
    if (number === 18) {
        let last;
        for (const status of ['completed', 'cancelled']) { last = await api('post', '/api/prescriptions', { medical_record_id: Number(await recordFixture(status)), items: [{ medicine_name: 'A' }] }, { token: accounts.doctor.token }); expectCode(last, '1010'); }
        return last;
    }
    if (number === 19) {
        const recordId = await activeRecord();
        expectCode(await createPrescription(recordId), OK);
        return createPrescription(recordId);
    }
    if (number === 20) return api('post', '/api/prescriptions', undefined, { token: accounts.doctor.token, rawBody: '{"medical_record_id":' });
    throw new Error(`Unhandled Week 10 PRS case ${number}.`);
}

async function runLabRequest(number) {
    if (number >= 20 && number <= 23) {
        const kind = { 20: 'missing', 21: 'invalid', 22: 'expired', 23: 'logout' }[number];
        return authCase(kind, 'post', '/api/lab-requests', { medical_record_id: Number(await activeRecord()), items: [{ test_name: 'CBC' }] }, accounts.doctor);
    }
    if (number >= 24 && number <= 26) {
        const account = { 24: accounts.patient, 25: accounts.nurse, 26: accounts.admin }[number];
        return api('post', '/api/lab-requests', { medical_record_id: Number(await activeRecord()), items: [{ test_name: 'CBC' }] }, { token: account.token });
    }
    if (number === 1) {
        const response = await createLabRequest(await activeRecord());
        expect(dataOf(response)).toEqual(expect.objectContaining({ id: expect.anything(), medical_record_id: expect.anything(), status: 'pending' }));
        return response;
    }
    if (number === 2) return createLabRequest(await activeRecord(), [{ test_name: 'CBC', description: 'Blood test' }], 'Morning');
    if (number === 3) return createLabRequest(await activeRecord(), Array.from({ length: 20 }, (_, i) => ({ test_name: `Test ${i + 1}` })));
    if (number === 4) {
        const recordId = await activeRecord();
        expectCode(await createLabRequest(recordId), OK);
        return api('get', `/api/lab-results/${recordId}`, undefined, { token: accounts.patient.token });
    }
    if (number === 5) return api('post', '/api/lab-requests', { items: [{ test_name: 'CBC' }] }, { token: accounts.doctor.token });
    if (number === 6) return api('post', '/api/lab-requests', { medical_record_id: Number(await activeRecord()) }, { token: accounts.doctor.token });
    if (number === 7) return api('post', '/api/lab-requests', {}, { token: accounts.doctor.token });
    if (number === 8) return api('post', '/api/lab-requests', { medical_record_id: Number(await activeRecord()), items: [] }, { token: accounts.doctor.token });
    if (number === 9) {
        let last;
        for (const test_name of [undefined, '', null, '   ']) {
            const item = test_name === undefined ? {} : { test_name };
            last = await api('post', '/api/lab-requests', { medical_record_id: Number(await activeRecord()), items: [item] }, { token: accounts.doctor.token });
            expectCode(last, '1002');
        }
        return last;
    }
    if (number === 10) {
        let last;
        for (const body of [
            { medical_record_id: Number(await activeRecord()), items: 'abc' },
            { medical_record_id: Number(await activeRecord()), items: ['a'] },
            { medical_record_id: Number(await activeRecord()), items: [{ test_name: 123 }] },
            { medical_record_id: Number(await activeRecord()), items: [{ test_name: 'CBC', description: 123 }] }
        ]) { last = await api('post', '/api/lab-requests', body, { token: accounts.doctor.token }); expectCode(last, '1003'); }
        return last;
    }
    if (number === 11) {
        let last;
        for (const id of [0, -1]) { last = await api('post', '/api/lab-requests', { medical_record_id: id, items: [{ test_name: 'CBC' }] }, { token: accounts.doctor.token }); expectCode(last, '1004'); }
        return last;
    }
    if (number === 12) {
        let last;
        for (const test_name of ['x'.repeat(101), '<b>']) { last = await api('post', '/api/lab-requests', { medical_record_id: Number(await activeRecord()), items: [{ test_name }] }, { token: accounts.doctor.token }); expectCode(last, '1004'); }
        return last;
    }
    if (number === 13) {
        let last;
        for (const body of [
            { medical_record_id: Number(await activeRecord()), items: [{ test_name: 'CBC', description: 'x'.repeat(501) }] },
            { medical_record_id: Number(await activeRecord()), items: [{ test_name: 'CBC' }], note: 'x'.repeat(1001) }
        ]) { last = await api('post', '/api/lab-requests', body, { token: accounts.doctor.token }); expectCode(last, '1004'); }
        return last;
    }
    if (number === 14) return createLabRequest(await activeRecord(), Array.from({ length: 21 }, (_, i) => ({ test_name: `T${i}` })));
    if (number === 15) return api('post', '/api/lab-requests', { medical_record_id: 999999999, items: [{ test_name: 'CBC' }] }, { token: accounts.doctor.token });
    if (number === 16) return api('post', '/api/lab-requests', { medical_record_id: Number(await recordFixture('in_progress', accounts.patientA, accounts.doctorB)), items: [{ test_name: 'CBC' }] }, { token: accounts.doctor.token });
    if (number === 17) return api('post', '/api/lab-requests', { medical_record_id: Number(await recordFixture('pending')), items: [{ test_name: 'CBC' }] }, { token: accounts.doctor.token });
    if (number === 18) {
        let last;
        for (const status of ['completed', 'cancelled']) { last = await api('post', '/api/lab-requests', { medical_record_id: Number(await recordFixture(status)), items: [{ test_name: 'CBC' }] }, { token: accounts.doctor.token }); expectCode(last, '1010'); }
        return last;
    }
    if (number === 19) return api('post', '/api/lab-requests', undefined, { token: accounts.doctor.token, rawBody: '{"medical_record_id":' });
    throw new Error(`Unhandled Week 10 LRQ case ${number}.`);
}

async function runLabResults(number) {
    if (number >= 12 && number <= 15) {
        const kind = { 12: 'missing', 13: 'invalid', 14: 'expired', 15: 'logout' }[number];
        return authCase(kind, 'get', `/api/lab-results/${await activeRecord()}`, undefined, accounts.patient);
    }
    if (number === 1) {
        const recordId = await activeRecord();
        expectCode(await createLabRequest(recordId), OK);
        return api('get', `/api/lab-results/${recordId}`, undefined, { token: accounts.patient.token });
    }
    if (number === 2) return api('get', `/api/lab-results/${await activeRecord()}`, undefined, { token: accounts.patient.token });
    if (number === 3) {
        const recordId = await activeRecord();
        const created = await createLabRequest(recordId);
        const itemId = dataOf(created)?.items?.[0]?.id;
        if (itemId) await adapterCall('prepareWeek10LabResult', { labRequestItemId: itemId, resultValue: '12', concludedBy: accounts.doctor.userId, resultNote: 'Normal' });
        return api('get', `/api/lab-results/${recordId}`, undefined, { token: accounts.patient.token });
    }
    if (number === 4) return api('get', `/api/lab-results/${await activeRecord()}`, undefined, { token: accounts.patient.token });
    if (number === 5) {
        const recordId = await activeRecord();
        await createLabRequest(recordId);
        await createLabRequest(recordId);
        return api('get', `/api/lab-results/${recordId}`, undefined, { token: accounts.patient.token });
    }
    if (number === 6) {
        const recordId = await activeRecord();
        let last;
        for (const account of [accounts.doctor, accounts.nurse, accounts.admin]) {
            last = await api('get', `/api/lab-results/${recordId}`, undefined, { token: account.token });
            expectCode(last, OK);
        }
        return last;
    }
    if (number === 7) return api('get', `/api/lab-results/${await activeRecord()}`, undefined, { token: accounts.patientB.token });
    if (number === 8) {
        let last;
        for (const id of ['abc', '1.5', 'true', '[]']) {
            last = await api('get', `/api/lab-results/${id}`, undefined, { token: accounts.patient.token });
            expectCode(last, '1003');
        }
        return last;
    }
    if (number === 9) {
        let last;
        for (const id of ['0', '-1', '99999999999999999999']) {
            last = await api('get', `/api/lab-results/${id}`, undefined, { token: accounts.patient.token });
            expectCode(last, '1004');
        }
        return last;
    }
    if (number === 10) return api('get', '/api/lab-results/999999999', undefined, { token: accounts.patient.token });
    if (number === 11) {
        const recordId = await recordFixture();
        await api('delete', `/api/medical_records/${recordId}`, undefined, { token: accounts.admin.token });
        recordIds.delete(recordId);
        return api('get', `/api/lab-results/${recordId}`, undefined, { token: accounts.patient.token });
    }
    throw new Error(`Unhandled Week 10 LRS case ${number}.`);
}

async function runDeviceToken(number) {
    if (number >= 14 && number <= 17) {
        const kind = { 14: 'missing', 15: 'invalid', 16: 'expired', 17: 'logout' }[number];
        return authCase(kind, 'post', '/api/notifications/register_token', { fcm_token: uniqueName('fcm'), device_type: 'android' }, accounts.patient);
    }
    if (number === 1) {
        return api('post', '/api/notifications/register_token', { fcm_token: uniqueName('fcm'), device_type: 'android' }, { token: accounts.patient.token });
    }
    if (number === 2) {
        let last;
        for (const device_type of ['android', 'ios', 'web']) {
            last = await api('post', '/api/notifications/register_token', { fcm_token: uniqueName(device_type), device_type }, { token: accounts.patient.token });
            expectCode(last, OK);
        }
        return last;
    }
    if (number === 3) {
        const body = { fcm_token: uniqueName('same'), device_type: 'android' };
        expectCode(await api('post', '/api/notifications/register_token', body, { token: accounts.patient.token }), OK);
        return api('post', '/api/notifications/register_token', body, { token: accounts.patient.token });
    }
    if (number === 4) {
        const tokenValue = uniqueName('shared');
        expectCode(await api('post', '/api/notifications/register_token', { fcm_token: tokenValue, device_type: 'android' }, { token: accounts.patient.token }), OK);
        return api('post', '/api/notifications/register_token', { fcm_token: tokenValue, device_type: 'android' }, { token: accounts.patientB.token });
    }
    if (number === 5) {
        let last;
        for (let i = 0; i < 11; i++) {
            last = await api('post', '/api/notifications/register_token', { fcm_token: uniqueName(`dev${i}`), device_type: 'android' }, { token: accounts.patient.token });
            expectCode(last, OK);
        }
        return last;
    }
    if (number === 6) return api('post', '/api/notifications/register_token', { device_type: 'android' }, { token: accounts.patient.token });
    if (number === 7) return api('post', '/api/notifications/register_token', { fcm_token: uniqueName('fcm') }, { token: accounts.patient.token });
    if (number === 8) return api('post', '/api/notifications/register_token', {}, { token: accounts.patient.token });
    if (number === 9) {
        let last;
        for (const body of [
            { fcm_token: 123, device_type: 'android' },
            { fcm_token: ['a'], device_type: 'android' },
            { fcm_token: 'abc', device_type: 1 }
        ]) { last = await api('post', '/api/notifications/register_token', body, { token: accounts.patient.token }); expectCode(last, '1003'); }
        return last;
    }
    if (number === 10) {
        let last;
        for (const device_type of ['windows', 'ANDROID', '']) {
            last = await api('post', '/api/notifications/register_token', { fcm_token: uniqueName('fcm'), device_type }, { token: accounts.patient.token });
            expectCode(last, '1004');
        }
        return last;
    }
    if (number === 11) {
        let last;
        for (const fcm_token of ['', '   ']) { last = await api('post', '/api/notifications/register_token', { fcm_token, device_type: 'android' }, { token: accounts.patient.token }); expectCode(last, '1002'); }
        return last;
    }
    if (number === 12) return api('post', '/api/notifications/register_token', { fcm_token: 'x'.repeat(513), device_type: 'android' }, { token: accounts.patient.token });
    if (number === 13) return api('post', '/api/notifications/register_token', undefined, { token: accounts.patient.token, rawBody: '{"fcm_token":' });
    throw new Error(`Unhandled Week 10 NTR case ${number}.`);
}

async function createNotification(owner = accounts.patient) {
    const recordId = await activeRecord(owner, accounts.doctor);
    const created = await createPrescription(recordId);
    expectCode(created, OK);
    const listed = await api('get', '/api/notifications', undefined, { token: owner.token });
    const item = itemsOf(listed).find(value => value.type === 'prescription');
    if (!item?.id) throw new Error('Prescription did not create a readable notification.');
    notificationIds.add(String(item.id));
    return item;
}

async function runNotificationList(number) {
    if (number >= 11 && number <= 14) {
        const kind = { 11: 'missing', 12: 'invalid', 13: 'expired', 14: 'logout' }[number];
        return authCase(kind, 'get', '/api/notifications', undefined, accounts.patient);
    }
    if (number === 1) return api('get', '/api/notifications', undefined, { token: accounts.patient.token });
    if (number === 2) {
        await createNotification(accounts.patient);
        const response = await api('get', '/api/notifications', undefined, { token: accounts.patient.token });
        const item = itemsOf(response).find(value => value.type === 'prescription');
        expect(item).toEqual(expect.objectContaining({ type: 'prescription', is_read: '0' }));
        return response;
    }
    if (number === 3) {
        await createNotification(accounts.patient);
        const response = await api('get', '/api/notifications', undefined, { token: accounts.patient.token });
        expect(itemsOf(response).every(item => String(item.user_id) === String(accounts.patient.userId))).toBe(true);
        return response;
    }
    if (number === 4) return api('get', '/api/notifications', undefined, { token: accounts.patientB.token });
    if (number === 5) return api('get', '/api/notifications', undefined, { token: accounts.patient.token });
    if (number === 6) {
        await createNotification(accounts.patient);
        await createNotification(accounts.patient);
        const first = await api('get', '/api/notifications', undefined, { token: accounts.patient.token, query: { page: 1, limit: 1 } });
        const second = await api('get', '/api/notifications', undefined, { token: accounts.patient.token, query: { page: 2, limit: 1 } });
        const firstId = itemsOf(first)[0]?.id;
        const secondId = itemsOf(second)[0]?.id;
        expect(firstId).toBeDefined();
        expect(secondId).toBeDefined();
        expect(String(firstId)).not.toBe(String(secondId));
        return second;
    }
    if (number === 7) return api('get', '/api/notifications', undefined, { token: accounts.patient.token, query: { page: 9999, limit: 20 } });
    if (number === 8) return api('get', '/api/notifications', undefined, { token: accounts.patient.token, query: { page: 1, limit: 101 } });
    if (number === 9) {
        let last;
        for (const query of [{ page: 0, limit: 20 }, { page: -1, limit: 20 }, { page: 1, limit: 0 }, { page: 1, limit: -1 }]) {
            last = await api('get', '/api/notifications', undefined, { token: accounts.patient.token, query });
            expectCode(last, '1004');
        }
        return last;
    }
    if (number === 10) {
        let last;
        for (const query of [{ page: 'abc', limit: 20 }, { page: '1.5', limit: 20 }]) {
            last = await api('get', '/api/notifications', undefined, { token: accounts.patient.token, query });
            expectCode(last, '1003');
        }
        return last;
    }
    throw new Error(`Unhandled Week 10 NTL case ${number}.`);
}

async function runNotificationUpdate(number) {
    if (number >= 9 && number <= 12) {
        const kind = { 9: 'missing', 10: 'invalid', 11: 'expired', 12: 'logout' }[number];
        const item = await createNotification(accounts.patient);
        return authCase(kind, 'put', `/api/notifications/${item.id}`, undefined, accounts.patient);
    }
    if (number === 1) {
        const item = await createNotification(accounts.patient);
        const response = await api('put', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
        expect(dataOf(response)?.is_read).toBe('1');
        return response;
    }
    if (number === 2) {
        const item = await createNotification(accounts.patient);
        expectCode(await api('put', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token }), OK);
        return api('put', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
    }
    if (number === 3) {
        const item = await createNotification(accounts.patient);
        await api('put', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
        return api('get', '/api/notifications', undefined, { token: accounts.patient.token });
    }
    if (number === 4) {
        const item = await createNotification(accounts.patient);
        const before = item.updated_at;
        const response = await api('put', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
        expect(dataOf(response)?.created_at).toBe(item.created_at);
        if (before && dataOf(response)?.updated_at) expect(dataOf(response).updated_at).not.toBe(before);
        return response;
    }
    if (number === 5) {
        const item = await createNotification(accounts.patientB);
        return api('put', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
    }
    if (number === 6) return api('put', '/api/notifications/999999999', undefined, { token: accounts.patient.token });
    if (number === 7) {
        let last;
        for (const id of ['abc', '1.5', 'true', '[]']) { last = await api('put', `/api/notifications/${id}`, undefined, { token: accounts.patient.token }); expectCode(last, '1003'); }
        return last;
    }
    if (number === 8) {
        let last;
        for (const id of ['0', '-1', '99999999999999999999']) { last = await api('put', `/api/notifications/${id}`, undefined, { token: accounts.patient.token }); expectCode(last, '1004'); }
        return last;
    }
    throw new Error(`Unhandled Week 10 NTU case ${number}.`);
}

async function runNotificationDelete(number) {
    if (number >= 8 && number <= 11) {
        const kind = { 8: 'missing', 9: 'invalid', 10: 'expired', 11: 'logout' }[number];
        const item = await createNotification(accounts.patient);
        return authCase(kind, 'delete', `/api/notifications/${item.id}`, undefined, accounts.patient);
    }
    if (number === 1) {
        const item = await createNotification(accounts.patient);
        const response = await api('delete', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
        notificationIds.delete(String(item.id));
        expect(dataOf(response)).toEqual({});
        return response;
    }
    if (number === 2) {
        const item = await createNotification(accounts.patient);
        expectCode(await api('delete', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token }), OK);
        notificationIds.delete(String(item.id));
        return api('get', '/api/notifications', undefined, { token: accounts.patient.token });
    }
    if (number === 3) {
        const item = await createNotification(accounts.patient);
        await api('delete', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
        notificationIds.delete(String(item.id));
        return api('delete', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
    }
    if (number === 4) {
        const item = await createNotification(accounts.patientB);
        return api('delete', `/api/notifications/${item.id}`, undefined, { token: accounts.patient.token });
    }
    if (number === 5) return api('delete', '/api/notifications/999999999', undefined, { token: accounts.patient.token });
    if (number === 6) {
        let last;
        for (const id of ['abc', '1.5', 'true', '[]']) { last = await api('delete', `/api/notifications/${id}`, undefined, { token: accounts.patient.token }); expectCode(last, '1003'); }
        return last;
    }
    if (number === 7) {
        let last;
        for (const id of ['0', '-1', '99999999999999999999']) { last = await api('delete', `/api/notifications/${id}`, undefined, { token: accounts.patient.token }); expectCode(last, '1004'); }
        return last;
    }
    throw new Error(`Unhandled Week 10 NTD case ${number}.`);
}

async function runCase(testCase) {
    switch (testCase.prefix) {
        case 'PRS': return runPrescription(testCase.number);
        case 'LRQ': return runLabRequest(testCase.number);
        case 'LRS': return runLabResults(testCase.number);
        case 'NTR': return runDeviceToken(testCase.number);
        case 'NTL': return runNotificationList(testCase.number);
        case 'NTU': return runNotificationUpdate(testCase.number);
        case 'NTD': return runNotificationDelete(testCase.number);
        default: throw new Error(`Unknown Week 10 case group "${testCase.prefix}".`);
    }
}

async function cleanupRecords() {
    if (!accounts?.admin?.token) {
        recordIds.clear();
        return;
    }
    const errors = [];
    for (const id of [...recordIds]) {
        try {
            const response = await api('delete', `/api/medical_records/${id}`, undefined, { token: accounts.admin.token });
            const code = String(response?.body?.code);
            if (code !== OK && code !== '9992') throw new Error(`cleanup returned code ${code}`);
            recordIds.delete(id);
        } catch (error) {
            errors.push(`${id}: ${error.message}`);
        }
    }
    if (errors.length) throw new Error(`Week 10 record cleanup failed: ${errors.join('; ')}`);
}

async function cleanupFixtures() {
    if (!fixtureIds.size) return;
    const result = await adapterCall('cleanupWeek10Fixtures', { fixtureIds: [...fixtureIds] });
    if (result?.cleaned !== true) throw new Error('cleanupWeek10Fixtures() must return { cleaned: true }.');
    fixtureIds.clear();
}

async function cleanupAccounts() {
    const errors = [];
    for (const phoneNumber of [...phones]) {
        try {
            await adapterCall('deleteUser', { phone: phoneNumber });
            phones.delete(phoneNumber);
        } catch (error) {
            errors.push(`${phoneNumber}: ${error.message}`);
        }
    }
    if (errors.length) throw new Error(`Week 10 account cleanup failed: ${errors.join('; ')}`);
}

beforeAll(async () => {
    requireAdapterMethods(adapter, [
        'assertTestDatabase', 'getRoleIds', 'resetTestHooks', 'promoteUser',
        'prepareWeek10MedicalRecord', 'getExpiredToken', 'prepareWeek10LabResult',
        'cleanupWeek10Fixtures', 'deleteUser', 'prepareWeek10Fixtures'
    ]);
    const db = await adapterCall('assertTestDatabase');
    if (db?.isTestDatabase !== true || db.databaseName !== config.databaseName) {
        throw new Error(`Adapter did not confirm isolated test database "${config.databaseName}".`);
    }
    await adapterCall('resetTestHooks');
    roles = await adapterCall('getRoleIds');
    for (const role of ['admin', 'patient', 'doctor', 'nurse']) {
        if (!Number.isInteger(roles?.[role]) || roles[role] <= 0) {
            throw new Error(`Adapter getRoleIds() must return a positive integer "${role}" role ID.`);
        }
    }

    fixture = await adapterCall('prepareWeek10Fixtures', { uniquePrefix: uniqueName('W10Suite') });
    if (!Array.isArray(fixture?.fixtureIds) || !fixture.templateId) {
        throw new Error('prepareWeek10Fixtures() must return fixtureIds and templateId.');
    }
    fixture.fixtureIds.forEach(id => fixtureIds.add(id));

    accounts = {};
    for (const [label, role] of [
        ['patient', 'patient'],
        ['patientB', 'patient'],
        ['doctor', 'doctor'],
        ['doctorB', 'doctor'],
        ['nurse', 'nurse'],
        ['admin', 'admin']
    ]) {
        accounts[label] = await registerAccount(label, role, roles[role]);
    }
});

afterEach(async () => {
    await cleanupRecords();
});

afterAll(async () => {
    const errors = [];
    for (const [label, operation] of [
        ['records', cleanupRecords],
        ['case fixtures', cleanupFixtures],
        ['users', cleanupAccounts],
        ['test hooks', () => adapterCall('resetTestHooks')]
    ]) {
        try {
            await operation();
        } catch (error) {
            errors.push(`${label}: ${error.message}`);
        }
    }
    if (errors.length) throw new Error(errors.join('; '));
});

describe('Week 10 prescriptions, lab results, and notifications', () => {
    for (const testCase of allCases) {
        test(`${testCase.id} [${testCase.expected}] ${testCase.title}`, async () => {
            const response = await runCase(testCase);
            expectCode(response, testCase.expected);
        });
    }
});
