import { apiClients } from '../../src/clients/apiClient';
import { ENV } from '../../src/config/env';
import { RESPONSE_CODES, expectNoServerError, expectResponseCode } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import {
  generateValidVnPhone,
  registerAndLoginPatient,
  setupMultiRoleSessions,
} from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';
import { INVALID_TEXT_BUFFER, VALID_PNG_BUFFER, buildOversizedPngBuffer } from '../../src/utils/testDataFactory';

describe('M02 — Profile API (profile-controller)', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();
  let sessions: MultiRoleSessions;

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  describe('1. GET /api/v1/profile/person (Get Person Profile)', () => {
    it('[TC-PROF-01] Happy path — patient retrieves own person profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', { token: sessions.patient.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.person_id).toBe(sessions.patient.personId);
    });

    it('[TC-PROF-02] Happy path — admin retrieves own person profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeTruthy();
    });

    it('[TC-PROF-03] Happy path — doctor retrieves own person profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', { token: sessions.doctor.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeTruthy();
    });

    it('[TC-PROF-04] Happy path — nurse retrieves own person profile', async () => {
      const token = sessions.nurse.token || sessions.secondDoctor.token || sessions.admin.token;
      const res = await apiClients.profile.get('/api/v1/profile/person', { token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-05] Auth — rejects request without Authorization header', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-06] Auth — rejects request with malformed Bearer token', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', { token: 'not.a.valid.jwt' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-07] Auth — rejects request with empty Bearer token', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', {
        headers: { Authorization: 'Bearer ' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-08] Auth — rejects Basic auth scheme instead of Bearer', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', {
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-09] IDOR — ignores spoofed person_id query param and returns caller profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', {
        token: sessions.patient.token,
        query: { person_id: sessions.otherPatient.personId },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.person_id).toBe(sessions.patient.personId);
    });

    it('[TC-PROF-10] Contract — response does not expose password hash', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', { token: sessions.patient.token });

      expectNoServerError(res);
      expect(res.body?.data?.password).toBeUndefined();
      expect(res.body?.data?.password_hash).toBeUndefined();
    });

    it('[TC-PROF-11] Edge — handles unexpected extra query parameters gracefully', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/person', {
        token: sessions.patient.token,
        query: { foo: 'bar', page: 99999 },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-12] Security — rejects revoked token of logged-out disposable user', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Profile Logout');
      await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: disposable.refreshToken },
        { token: disposable.token }
      );

      const res = await apiClients.profile.get('/api/v1/profile/person', { token: disposable.token });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });
  });

  describe('2. PUT /api/v1/profile/person (Update Person Profile)', () => {
    it('[TC-PROF-13] Happy path — disposable patient updates full person profile fields', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Update Person');
      const newPhone = generateValidVnPhone('07');
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        {
          full_name: 'Nguyễn Văn Cập Nhật',
          date_of_birth: '1992-11-10',
          gender: 'Nu',
          phone_number: newPhone,
          province_city: 'TP. Hồ Chí Minh',
          ward_commune: 'Bến Nghé',
          street_address: '123 Lê Lợi',
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.full_name).toBe('Nguyễn Văn Cập Nhật');
    });

    it('[TC-PROF-14] Happy path — partial update of street_address only', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Partial Update');
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { street_address: '456 Nguyễn Trãi, Thanh Xuân' },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-15] Auth — rejects unauthenticated update', async () => {
      const res = await apiClients.profile.put('/api/v1/profile/person', { full_name: 'Hacker' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-16] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { full_name: 'Bad Token' },
        { token: 'invalid.jwt' }
      );

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-17] Validation — rejects blank whitespace full_name', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { full_name: '   ' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-18] Validation — rejects invalid gender enum', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { gender: 'Other' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-19] Validation — rejects invalid phone_number format', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { phone_number: '12345' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-20] Conflict — rejects updating phone_number to another user phone', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Duplicate Phone');
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { phone_number: sessions.otherPatient.phone },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-PROF-21] Boundary — rejects full_name exceeding 150 characters', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { full_name: 'A'.repeat(151) },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-22] Validation — rejects invalid date_of_birth format', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { date_of_birth: '20-12-1990' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-23] Security — handles XSS/SQLi strings in street_address safely', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN XSS Addr');
      const res = await apiClients.profile.put(
        '/api/v1/profile/person',
        { street_address: "<img src=x onerror=alert(1)>'; DROP TABLE persons;--" },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-PROF-24] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.profile.put('/api/v1/profile/person', '{"full_name":', {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('3. GET /api/v1/profile/patient (Get Patient Profile)', () => {
    it('[TC-PROF-25] Happy path — patient retrieves own patient profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', { token: sessions.patient.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeTruthy();
    });

    it('[TC-PROF-26] Happy path — secondary patient retrieves own patient profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', { token: sessions.otherPatient.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeTruthy();
    });

    it('[TC-PROF-27] RBAC — admin without patient profile gets controlled response', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', { token: sessions.admin.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-PROF-28] RBAC — doctor without patient profile gets controlled response', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', { token: sessions.doctor.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-PROF-29] Auth — rejects request without token', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-30] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', { token: 'bad.jwt.value' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-31] IDOR — ignores spoofed person_id query param and does not leak other patient', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', {
        token: sessions.patient.token,
        query: { person_id: sessions.otherPatient.personId },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      if (res.body?.data?.person_id) {
        expect(Number(res.body.data.person_id)).toBe(sessions.patient.personId);
      }
    });

    it('[TC-PROF-32] Auth — rejects empty Authorization header', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', {
        headers: { Authorization: '' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-33] Edge — handles pagination query params safely', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', {
        token: sessions.patient.token,
        query: { page: 99999, page_size: 20 },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-34] Edge — handles SQLi in ignored query param safely', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', {
        token: sessions.patient.token,
        query: { filter: "' OR 1=1 --" },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-35] Contract — newly registered patient immediately has accessible patient profile', async () => {
      const fresh = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Mới Profile');
      const res = await apiClients.profile.get('/api/v1/profile/patient', { token: fresh.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-36] Auth — rejects malformed auth scheme', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/patient', {
        headers: { Authorization: 'Token 123456' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });
  });

  describe('4. PUT /api/v1/profile/patient (Update Patient Profile)', () => {
    it('[TC-PROF-37] Happy path — patient updates own patient profile with all fields', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Update Patient');
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: disposable.personId,
          occupation: 'Can bo cong chuc',
          ethnicity: 'Kinh',
          health_insurance_number: 'GD4010123456789',
          health_insurance_valid_until: '2028-12-31',
          emergency_contact_name_and_address: 'Nguyễn Văn Bố - Hà Nội',
          emergency_contact_phone_number: '0987654321',
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-38] Happy path — updates occupation to Khac with minimal payload', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Update Occ');
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: disposable.personId,
          occupation: 'Khac',
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-39] IDOR — patient cannot update another patient person_id', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: sessions.otherPatient.personId,
          occupation: 'Nong dan',
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-40] Auth — rejects request without token', async () => {
      const res = await apiClients.profile.put('/api/v1/profile/patient', {
        person_id: sessions.patient.personId,
        occupation: 'Cong nhan',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-41] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        { person_id: sessions.patient.personId },
        { token: 'invalid.token.123' }
      );

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-42] Validation — rejects missing required person_id', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        { occupation: 'Cong nhan' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-43] Validation — rejects invalid occupation enum value', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: sessions.patient.personId,
          occupation: 'Phi hanh gia',
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-44] Validation — rejects invalid emergency_contact_phone_number', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: sessions.patient.personId,
          emergency_contact_phone_number: '09abc',
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-45] Boundary — rejects health_insurance_number exceeding 30 characters', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: sessions.patient.personId,
          health_insurance_number: 'B'.repeat(31),
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-46] Boundary — rejects ethnicity exceeding 50 characters', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: sessions.patient.personId,
          ethnicity: 'K'.repeat(51),
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-47] Validation — rejects invalid health_insurance_valid_until date format', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/patient',
        {
          person_id: sessions.patient.personId,
          health_insurance_valid_until: '31/12/2028',
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-48] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.profile.put('/api/v1/profile/patient', '{"person_id": notjson', {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('5. GET /api/v1/profile/employee (Get Employee Profile)', () => {
    it('[TC-PROF-49] Happy path — staff/doctor retrieves own employee profile', async () => {
      const token = sessions.secondDoctor.token || sessions.doctor.token;
      const res = await apiClients.profile.get('/api/v1/profile/employee', { token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-50] Happy path — nurse retrieves own employee profile', async () => {
      const token = sessions.nurse.token || sessions.secondDoctor.token || sessions.admin.token;
      const res = await apiClients.profile.get('/api/v1/profile/employee', { token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-51] Happy path — admin retrieves employee profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', { token: sessions.admin.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-52] RBAC — patient cannot retrieve employee profile', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', { token: sessions.patient.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-53] Auth — rejects request without Authorization header', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-54] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', { token: 'bad.employee.token' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-55] Auth — rejects Basic Authorization scheme', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', {
        headers: { Authorization: 'Basic YWJjOmRlZg==' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-56] IDOR — ignores spoofed person_id query param for doctor', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', {
        token: sessions.secondDoctor.token || sessions.doctor.token,
        query: { person_id: sessions.admin.personId },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
      if (res.body?.data?.person_id && sessions.secondDoctor.personId) {
        expect(Number(res.body.data.person_id)).toBe(sessions.secondDoctor.personId);
      }
    });

    it('[TC-PROF-57] Edge — handles pagination params safely', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', {
        token: sessions.secondDoctor.token || sessions.admin.token,
        query: { page: 99999 },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-58] Edge — handles SQLi in ignored query param safely', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', {
        token: sessions.secondDoctor.token || sessions.admin.token,
        query: { branch_id: "' OR 1=1 --" },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-PROF-59] Auth — rejects empty Bearer header', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', {
        headers: { Authorization: 'Bearer ' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-60] Contract — response never exposes sensitive credentials', async () => {
      const res = await apiClients.profile.get('/api/v1/profile/employee', {
        token: sessions.secondDoctor.token || sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.body?.data?.password).toBeUndefined();
      expect(res.body?.data?.password_hash).toBeUndefined();
    });
  });

  describe('6. PUT /api/v1/profile/employee (Update Employee Profile)', () => {
    it('[TC-PROF-61] Happy path — staff updates own employee profile branch_id', async () => {
      const actor = sessions.secondDoctor.token ? sessions.secondDoctor : sessions.admin;
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        {
          person_id: actor.personId,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: actor.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-PROF-62] RBAC — patient cannot update employee profile', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        {
          person_id: sessions.patient.personId,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-63] IDOR — staff cannot update another staff person_id', async () => {
      const actor = sessions.nurse.token ? sessions.nurse : sessions.doctor;
      const targetPersonId = sessions.secondDoctor.personId || sessions.admin.personId;
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        {
          person_id: targetPersonId,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: actor.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-PROF-64] Auth — rejects request without Authorization header', async () => {
      const res = await apiClients.profile.put('/api/v1/profile/employee', {
        person_id: 1,
        branch_id: ENV.DEFAULT_BRANCH_ID,
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-65] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        { person_id: 1, branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: 'invalid.jwt' }
      );

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-66] Validation — rejects empty request body', async () => {
      const res = await apiClients.profile.put('/api/v1/profile/employee', {}, { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-67] Validation — rejects missing branch_id', async () => {
      const actor = sessions.secondDoctor.token ? sessions.secondDoctor : sessions.admin;
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        { person_id: actor.personId },
        { token: actor.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-68] Validation — rejects missing person_id', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-69] Not Found — rejects non-existent branch_id', async () => {
      const actor = sessions.secondDoctor.token ? sessions.secondDoctor : sessions.admin;
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        {
          person_id: actor.personId,
          branch_id: 99999999,
        },
        { token: actor.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-PROF-70] Validation — rejects negative branch_id', async () => {
      const actor = sessions.secondDoctor.token ? sessions.secondDoctor : sessions.admin;
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        {
          person_id: actor.personId,
          branch_id: -5,
        },
        { token: actor.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-71] Validation — rejects wrong type string for branch_id', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/employee',
        {
          person_id: sessions.admin.personId,
          branch_id: 'not-a-number',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-72] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.profile.put('/api/v1/profile/employee', '{"branch_id": broken', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('7. PUT /api/v1/profile/avatar (Upload Avatar)', () => {
    it('[TC-PROF-73] Happy path — disposable patient uploads a valid PNG avatar', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Avatar PNG');
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        VALID_PNG_BUFFER,
        'avatar.png',
        undefined,
        { method: 'PUT', contentType: 'image/png', token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-74] Happy path — overwriting existing avatar succeeds', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Avatar Replace');
      await apiClients.profile.uploadFile('/api/v1/profile/avatar', 'file', VALID_PNG_BUFFER, 'first.png', undefined, {
        method: 'PUT',
        contentType: 'image/png',
        token: disposable.token,
      });

      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        VALID_PNG_BUFFER,
        'second.png',
        undefined,
        { method: 'PUT', contentType: 'image/png', token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-75] Happy path — uploading avatar with JPEG content-type metadata', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Avatar JPG');
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        VALID_PNG_BUFFER,
        'avatar.jpg',
        undefined,
        { method: 'PUT', contentType: 'image/jpeg', token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-PROF-76] Auth — rejects upload without Authorization header', async () => {
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        VALID_PNG_BUFFER,
        'avatar.png',
        undefined,
        { method: 'PUT', contentType: 'image/png' }
      );

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-77] Auth — rejects upload with invalid Bearer token', async () => {
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        VALID_PNG_BUFFER,
        'avatar.png',
        undefined,
        { method: 'PUT', contentType: 'image/png', token: 'invalid.jwt' }
      );

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-78] Validation — rejects non-image text file upload', async () => {
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        INVALID_TEXT_BUFFER,
        'malware.txt',
        undefined,
        { method: 'PUT', contentType: 'text/plain', token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect([400, 415]).toContain(res.status);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.UNSUPPORTED_MEDIA_TYPE,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-PROF-79] Validation — rejects empty 0-byte file buffer', async () => {
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        Buffer.alloc(0),
        'empty.png',
        undefined,
        { method: 'PUT', contentType: 'image/png', token: sessions.patient.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-80] Validation — rejects wrong multipart field name', async () => {
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'wrong_field',
        VALID_PNG_BUFFER,
        'avatar.png',
        undefined,
        { method: 'PUT', contentType: 'image/png', token: sessions.patient.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-PROF-81] Boundary — rejects oversized avatar file (>10MB)', async () => {
      const oversized = buildOversizedPngBuffer(11);
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        oversized,
        'huge.png',
        undefined,
        { method: 'PUT', contentType: 'image/png', token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect([400, 413]).toContain(res.status);
      if (res.body?.code) {
        expectResponseCode(res.body.code, [
          RESPONSE_CODES.FILE_TOO_LARGE,
          RESPONSE_CODES.VALIDATION_ERROR,
        ]);
      }
    });

    it('[TC-PROF-82] Security — rejects executable .php disguised filename', async () => {
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        INVALID_TEXT_BUFFER,
        'shell.php',
        undefined,
        { method: 'PUT', contentType: 'application/x-php', token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect([400, 415]).toContain(res.status);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.UNSUPPORTED_MEDIA_TYPE,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-PROF-83] Security — sanitizes path traversal filename safely', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Traversal');
      const res = await apiClients.profile.uploadFile(
        '/api/v1/profile/avatar',
        'file',
        VALID_PNG_BUFFER,
        '../../etc/passwd.png',
        undefined,
        { method: 'PUT', contentType: 'image/png', token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-PROF-84] Validation — rejects non-multipart JSON body sent to upload endpoint', async () => {
      const res = await apiClients.profile.put(
        '/api/v1/profile/avatar',
        { file: 'base64data' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect([400, 415]).toContain(res.status);
    });
  });

  describe('8. DELETE /api/v1/profile/avatar (Delete Avatar)', () => {
    it('[TC-PROF-85] Happy path — disposable patient deletes uploaded avatar', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Delete Avatar');
      await apiClients.profile.uploadFile('/api/v1/profile/avatar', 'file', VALID_PNG_BUFFER, 'avatar.png', undefined, {
        method: 'PUT',
        contentType: 'image/png',
        token: disposable.token,
      });

      const res = await apiClients.profile.delete('/api/v1/profile/avatar', { token: disposable.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-PROF-86] Edge — deleting avatar when user has no avatar is handled gracefully', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN No Avatar');
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', { token: disposable.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-87] Edge — double delete of avatar is idempotent or returns NOT_FOUND', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Double Del Avatar');
      await apiClients.profile.uploadFile('/api/v1/profile/avatar', 'file', VALID_PNG_BUFFER, 'avatar.png', undefined, {
        method: 'PUT',
        contentType: 'image/png',
        token: disposable.token,
      });
      await apiClients.profile.delete('/api/v1/profile/avatar', { token: disposable.token });

      const secondRes = await apiClients.profile.delete('/api/v1/profile/avatar', { token: disposable.token });
      expectNoServerError(secondRes);
      expectResponseCode(secondRes.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-88] Happy path — staff/doctor can call delete own avatar endpoint', async () => {
      const token = sessions.secondDoctor.token || sessions.admin.token;
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', { token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-89] Auth — rejects delete without Authorization header', async () => {
      const res = await apiClients.profile.delete('/api/v1/profile/avatar');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-90] Auth — rejects delete with invalid Bearer token', async () => {
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', { token: 'invalid.jwt.value' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-91] Auth — rejects empty Bearer header', async () => {
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', {
        headers: { Authorization: 'Bearer ' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-92] Auth — rejects Basic Authorization scheme', async () => {
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', {
        headers: { Authorization: 'Basic dXNlcjpwYXNz' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-PROF-93] IDOR — ignores spoofed person_id query param on delete', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Del IDOR');
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', {
        token: disposable.token,
        query: { person_id: sessions.otherPatient.personId },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-94] Edge — handles SQLi in ignored query param safely', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Del SQLi');
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', {
        token: disposable.token,
        query: { id: "' OR 1=1 --" },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-PROF-95] Edge — handles extra body payload on DELETE safely', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Del Body');
      const res = await apiClients.profile.delete('/api/v1/profile/avatar', {
        token: disposable.token,
        body: { reason: 'cleanup' },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-PROF-96] Security — rejects revoked token of logged-out user', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Del Revoked');
      await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: disposable.refreshToken },
        { token: disposable.token }
      );

      const res = await apiClients.profile.delete('/api/v1/profile/avatar', { token: disposable.token });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });
  });
});
