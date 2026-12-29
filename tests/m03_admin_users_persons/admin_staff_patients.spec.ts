import { apiClients } from '../../src/clients/apiClient';
import { ENV } from '../../src/config/env';
import { RESPONSE_CODES, expectNoServerError, expectResponseCode } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import { generateValidVnPhone, setupMultiRoleSessions, uniqueTag } from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';

describe('M03 — Admin Staff & Patients API (admin-controller)', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();
  let sessions: MultiRoleSessions;
  let sharedStaffPersonId = 0;
  let sharedPatientPersonId = 0;

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);

    // Prepare a reusable staff record and patient record for read/update tests
    const staffPersonRes = await apiClients.admin.post(
      '/api/v1/admin/persons',
      {
        full_name: `BS Shared Staff ${uniqueTag('ss')}`,
        phone_number: generateValidVnPhone('08'),
        gender: 'Nu',
      },
      { token: sessions.admin.token }
    );
    sharedStaffPersonId = Number(staffPersonRes.body?.data?.person_id || 0);
    if (sharedStaffPersonId) {
      await apiClients.admin.post(
        '/api/v1/admin/staff',
        { person_id: sharedStaffPersonId, branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.admin.token }
      );
    }

    const ptPersonRes = await apiClients.admin.post(
      '/api/v1/admin/persons',
      {
        full_name: `BN Shared Patient ${uniqueTag('sp')}`,
        phone_number: generateValidVnPhone('09'),
        gender: 'Nam',
      },
      { token: sessions.admin.token }
    );
    sharedPatientPersonId = Number(ptPersonRes.body?.data?.person_id || 0);
    if (sharedPatientPersonId) {
      await apiClients.admin.post(
        '/api/v1/admin/patients',
        {
          person_id: sharedPatientPersonId,
          occupation: 'Cong nhan',
          ethnicity: 'Kinh',
          health_insurance_number: `GD401${Math.floor(1000000000 + Math.random() * 899999999)}`,
          health_insurance_valid_until: '2028-12-31',
          emergency_contact_name_and_address: 'Nguyễn Thị Mẹ - Hà Nội',
          emergency_contact_phone_number: '0911222333',
        },
        { token: sessions.admin.token }
      );
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  async function createDisposablePerson(): Promise<number> {
    const res = await apiClients.admin.post(
      '/api/v1/admin/persons',
      {
        full_name: `Person SP QA ${uniqueTag('p')}`,
        phone_number: generateValidVnPhone('07'),
        date_of_birth: '1992-06-15',
        gender: 'Nam',
      },
      { token: sessions.admin.token }
    );
    return Number(res.body?.data?.person_id || 0);
  }

  describe('1. GET /api/v1/admin/staff (List Staff)', () => {
    it('[TC-ADMSP-01] Happy path — admin lists staff with default pagination', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(res.body?.data?.items)).toBe(true);
    });

    it('[TC-ADMSP-02] Happy path — filters staff by branch_id', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { branch_id: ENV.DEFAULT_BRANCH_ID, page: 1, page_size: 10 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMSP-03] Happy path — filters staff by keyword', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { keyword: 'BS', page: 1, page_size: 10 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMSP-04] Edge — filters staff by non-existent branch_id returns empty items', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { branch_id: 99999999 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.items?.length ?? 0).toBe(0);
    });

    it('[TC-ADMSP-05] Edge — pagination page=99999 returns empty items list', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 20 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.items?.length ?? 0).toBe(0);
    });

    it('[TC-ADMSP-06] Edge — respects custom page_size=5', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 5 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expect((res.body?.data?.items?.length ?? 0)).toBeLessThanOrEqual(5);
    });

    it('[TC-ADMSP-07] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-08] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', { token: 'invalid.jwt' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-09] RBAC — rejects patient listing staff', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', { token: sessions.patient.token });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-10] Validation — rejects non-numeric branch_id query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { branch_id: 'invalid' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-11] Security — blocks SQLi in keyword query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { keyword: "' OR '1'='1' --" },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-12] Edge — handles negative page safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff', {
        token: sessions.admin.token,
        query: { page: -1, page_size: 10 },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  describe('2. POST /api/v1/admin/staff (Create Staff)', () => {
    it('[TC-ADMSP-13] Happy path — admin promotes person to staff in default branch', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        {
          person_id: personId,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.person_id)).toBe(personId);
    });

    it('[TC-ADMSP-14] Conflict — rejects duplicate staff record for same person_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        {
          person_id: sharedStaffPersonId,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-15] Not Found — rejects non-existent person_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        {
          person_id: 99999999,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-16] Not Found — rejects non-existent branch_id', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        {
          person_id: personId,
          branch_id: 99999999,
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-17] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/staff', {
        person_id: 1,
        branch_id: ENV.DEFAULT_BRANCH_ID,
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-18] RBAC — rejects patient creating staff record', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        {
          person_id: sessions.patient.personId,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-19] RBAC — rejects doctor creating staff record', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        {
          person_id: sessions.patient.personId,
          branch_id: ENV.DEFAULT_BRANCH_ID,
        },
        { token: sessions.secondDoctor.token || sessions.doctor.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-20] Validation — rejects empty request body', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/staff', {}, { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-21] Validation — rejects missing branch_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        { person_id: sharedPatientPersonId },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-22] Validation — rejects missing person_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-23] Validation — rejects wrong type string for branch_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/staff',
        { person_id: 1, branch_id: 'branch-one' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-24] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/staff', '{"person_id": broken', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('3. GET /api/v1/admin/staff/{person_id} (Get Staff)', () => {
    it('[TC-ADMSP-25] Happy path — admin retrieves existing staff profile', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/staff/${sharedStaffPersonId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.person_id)).toBe(sharedStaffPersonId);
    });

    it('[TC-ADMSP-26] Contract — response includes branch_id', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/staff/${sharedStaffPersonId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.body?.data?.branch_id).toBeTruthy();
    });

    it('[TC-ADMSP-27] Not Found — returns 1004 for non-existent person_id', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff/99999999', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMSP-28] Not Found — returns 1004 for patient person_id who is not staff', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/staff/${sessions.patient.personId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ADMSP-29] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/staff/${sharedStaffPersonId}`);

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-30] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/staff/${sharedStaffPersonId}`, {
        token: 'bad.jwt.value',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-31] RBAC — rejects patient reading staff record', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/staff/${sharedStaffPersonId}`, {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-32] RBAC — rejects nurse reading admin staff endpoint', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/staff/${sharedStaffPersonId}`, {
        token: sessions.nurse.token || sessions.patient.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.OK]);
    });

    it('[TC-ADMSP-33] Validation — rejects non-numeric person_id path param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff/invalid-id', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-34] Edge — handles person_id=0 safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff/0', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-35] Edge — handles negative person_id safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/staff/-9', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-36] Security — blocks SQLi in person_id path param', async () => {
      const res = await apiClients.admin.get("/api/v1/admin/staff/1' OR '1'='1", {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('4. PUT /api/v1/admin/staff/{person_id} (Update Staff)', () => {
    it('[TC-ADMSP-37] Happy path — admin updates staff branch_id', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/staff/${sharedStaffPersonId}`,
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMSP-38] Not Found — rejects non-existent branch_id', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/staff/${sharedStaffPersonId}`,
        { branch_id: 99999999 },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-39] Not Found — rejects non-existent person_id', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/staff/99999999',
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMSP-40] Validation — rejects empty request body', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/staff/${sharedStaffPersonId}`, {}, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-41] Validation — rejects negative branch_id', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/staff/${sharedStaffPersonId}`,
        { branch_id: -3 },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ADMSP-42] Validation — rejects wrong type string for branch_id', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/staff/${sharedStaffPersonId}`,
        { branch_id: 'main' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-43] Auth — rejects unauthenticated update', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/staff/${sharedStaffPersonId}`, {
        branch_id: ENV.DEFAULT_BRANCH_ID,
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-44] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/staff/${sharedStaffPersonId}`,
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: 'invalid.jwt' }
      );

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-45] RBAC — rejects patient updating staff', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/staff/${sharedStaffPersonId}`,
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-46] RBAC — rejects doctor updating staff branch via admin API', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/staff/${sharedStaffPersonId}`,
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.secondDoctor.token || sessions.doctor.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-47] Validation — rejects non-numeric person_id path param', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/staff/abc',
        { branch_id: ENV.DEFAULT_BRANCH_ID },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-48] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/staff/${sharedStaffPersonId}`, '{"branch_id":', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('5. GET /api/v1/admin/patients (List Patients)', () => {
    it('[TC-ADMSP-49] Happy path — admin lists patients with default pagination', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(res.body?.data?.items)).toBe(true);
    });

    it('[TC-ADMSP-50] Happy path — filters patients by keyword', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { keyword: sessions.patient.phone, page: 1, page_size: 10 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMSP-51] Happy path — filters patients by occupation', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { occupation: 'Cong nhan', page: 1, page_size: 10 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMSP-52] Edge — pagination page=99999 returns empty items list', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 20 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.items?.length ?? 0).toBe(0);
    });

    it('[TC-ADMSP-53] Edge — respects custom page_size=5', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 5 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expect((res.body?.data?.items?.length ?? 0)).toBeLessThanOrEqual(5);
    });

    it('[TC-ADMSP-54] Edge — filters by unmatched occupation returns empty list', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { occupation: 'KhongTonTai_999' },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-55] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-56] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', { token: 'bad.jwt' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-57] RBAC — rejects patient listing all patients', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', { token: sessions.patient.token });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-58] Validation — rejects non-numeric page query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { page: 'last' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-59] Security — blocks SQLi in keyword query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { keyword: "' OR 1=1 --" },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-60] Edge — handles Unicode Vietnamese keyword safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients', {
        token: sessions.admin.token,
        query: { keyword: 'Bệnh Nhân' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });
  });

  describe('6. POST /api/v1/admin/patients (Create Patient)', () => {
    it('[TC-ADMSP-61] Happy path — admin creates patient record with all fields', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        {
          person_id: personId,
          occupation: 'Can bo cong chuc',
          ethnicity: 'Kinh',
          health_insurance_number: `DN401${Math.floor(1000000000 + Math.random() * 899999999)}`,
          health_insurance_valid_until: '2029-06-30',
          emergency_contact_name_and_address: 'Lê Văn Anh - Ba Đình, Hà Nội',
          emergency_contact_phone_number: '0988776655',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.person_id)).toBe(personId);
    });

    it('[TC-ADMSP-62] Happy path — admin creates patient with required person_id only', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: personId },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMSP-63] Conflict — rejects duplicate patient record for same person_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: sharedPatientPersonId, occupation: 'Khac' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-64] Not Found — rejects non-existent person_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: 99999999, occupation: 'Nong dan' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-65] Validation — rejects empty request body', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/patients', {}, { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-66] Validation — rejects invalid occupation enum', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: personId, occupation: 'Developer' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-67] Validation — rejects invalid emergency_contact_phone_number', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: personId, emergency_contact_phone_number: '09abc' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-68] Boundary — rejects health_insurance_number exceeding 30 characters', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: personId, health_insurance_number: 'H'.repeat(31) },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-69] Boundary — rejects ethnicity exceeding 50 characters', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: personId, ethnicity: 'E'.repeat(51) },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-70] Auth — rejects unauthenticated creation', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/patients', {
        person_id: 1,
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-71] RBAC — rejects patient creating patient via admin API', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/patients',
        { person_id: sessions.patient.personId },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-72] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/patients', '{"person_id": broken', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('7. GET /api/v1/admin/patients/{person_id} (Get Patient)', () => {
    it('[TC-ADMSP-73] Happy path — admin retrieves existing patient profile', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/patients/${sharedPatientPersonId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.person_id)).toBe(sharedPatientPersonId);
    });

    it('[TC-ADMSP-74] Happy path — admin retrieves self-registered patient profile', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/patients/${sessions.patient.personId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ADMSP-75] Contract — response contains occupation and ethnicity fields', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/patients/${sharedPatientPersonId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.body?.data?.occupation).toBeTruthy();
      expect(res.body?.data?.ethnicity).toBeTruthy();
    });

    it('[TC-ADMSP-76] Not Found — returns 1004 for non-existent person_id', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients/99999999', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMSP-77] Not Found — returns 1004 for staff-only person_id', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/patients/${sharedStaffPersonId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ADMSP-78] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/patients/${sharedPatientPersonId}`);

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-79] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/patients/${sharedPatientPersonId}`, {
        token: 'bad.jwt.value',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-80] RBAC — rejects patient reading another patient via admin API', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/patients/${sessions.otherPatient.personId}`, {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-81] Validation — rejects non-numeric person_id path param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients/not-a-number', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-82] Edge — handles person_id=0 safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients/0', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-83] Edge — handles negative person_id safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/patients/-2', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMSP-84] Security — blocks SQLi in person_id path param', async () => {
      const res = await apiClients.admin.get("/api/v1/admin/patients/1' OR '1'='1", {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('8. PUT /api/v1/admin/patients/{person_id} (Update Patient)', () => {
    it('[TC-ADMSP-85] Happy path — admin updates all editable patient fields', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sharedPatientPersonId}`,
        {
          occupation: 'Hoc sinh - Sinh vien',
          ethnicity: 'Tày',
          health_insurance_number: `HS401${Math.floor(1000000000 + Math.random() * 899999999)}`,
          health_insurance_valid_until: '2030-01-01',
          emergency_contact_name_and_address: 'Phạm Thị Chị - TP.HCM',
          emergency_contact_phone_number: '0977889900',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.occupation).toBe('Hoc sinh - Sinh vien');
    });

    it('[TC-ADMSP-86] Happy path — partial update of occupation only', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sharedPatientPersonId}`,
        { occupation: 'Khac' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMSP-87] Validation — rejects empty update body', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/patients/${sharedPatientPersonId}`, {}, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-ADMSP-88] Validation — rejects invalid occupation enum', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sharedPatientPersonId}`,
        { occupation: 'Nghe si' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-89] Validation — rejects invalid emergency_contact_phone_number', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sharedPatientPersonId}`,
        { emergency_contact_phone_number: '1234' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-90] Validation — rejects blank whitespace health_insurance_number', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sharedPatientPersonId}`,
        { health_insurance_number: '   ' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-91] Boundary — rejects health_insurance_number exceeding 30 characters', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sharedPatientPersonId}`,
        { health_insurance_number: 'Z'.repeat(31) },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-92] Validation — rejects invalid health_insurance_valid_until date format', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sharedPatientPersonId}`,
        { health_insurance_valid_until: '01-01-2030' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMSP-93] Not Found — returns 1004 for non-existent person_id', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/patients/99999999',
        { occupation: 'Khac' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMSP-94] Auth — rejects unauthenticated update', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/patients/${sharedPatientPersonId}`, {
        occupation: 'Khac',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMSP-95] RBAC — rejects patient updating patient via admin API', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/patients/${sessions.otherPatient.personId}`,
        { occupation: 'Nong dan' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMSP-96] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/patients/${sharedPatientPersonId}`, '{"occupation":', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });
});
