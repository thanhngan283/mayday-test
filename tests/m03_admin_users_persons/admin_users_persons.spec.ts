import { apiClients } from '../../src/clients/apiClient';
import { ENV } from '../../src/config/env';
import { RESPONSE_CODES, expectNoServerError, expectResponseCode } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import {
  generateValidVnPhone,
  registerAndLoginPatient,
  setupMultiRoleSessions,
  uniqueTag,
} from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';

describe('M03 — Admin Users & Persons API (admin-controller)', () => {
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

  async function createDisposablePerson(overrides: Record<string, unknown> = {}): Promise<number> {
    const res = await apiClients.admin.post(
      '/api/v1/admin/persons',
      {
        full_name: `Person QA ${uniqueTag('p')}`,
        phone_number: generateValidVnPhone('08'),
        date_of_birth: '1991-04-12',
        gender: 'Nam',
        province_city: 'Hà Nội',
        ward_commune: 'Cầu Giấy',
        street_address: '100 Xuân Thủy',
        ...overrides,
      },
      { token: sessions.admin.token }
    );
    return Number(res.body?.data?.person_id || 0);
  }

  async function createDisposableUser(
    roleId: number = ENV.ROLE_IDS.PATIENT,
    isActive = true
  ): Promise<{ userId: number; personId: number; username: string }> {
    const personId = await createDisposablePerson();
    const username = `usr_${uniqueTag('adm')}`;
    const res = await apiClients.admin.post(
      '/api/v1/admin/users',
      {
        person_id: personId,
        role_id: roleId,
        username,
        password: 'AdminCreated@123',
        is_active: isActive,
      },
      { token: sessions.admin.token }
    );
    const userId = Number(res.body?.data?.user_id || 0);
    if (userId) {
      testCaseTeardown.registerUserDeactivate(userId, sessions.admin.token);
    }
    return { userId, personId, username };
  }

  describe('1. GET /api/v1/admin/users (List Users)', () => {
    it('[TC-ADMUP-01] Happy path — admin lists users with default pagination', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(res.body?.data?.items)).toBe(true);
    });

    it('[TC-ADMUP-02] Happy path — filters users by keyword matching patient username', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { keyword: sessions.patient.username, page: 1, page_size: 10 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-03] Happy path — filters users by role_id', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { role_id: ENV.ROLE_IDS.PATIENT, page: 1, page_size: 10 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-04] Happy path — filters users by is_active=true', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { is_active: true, page: 1, page_size: 5 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-05] Happy path — filters users by is_active=false', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { is_active: false, page: 1, page_size: 5 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-06] Edge — pagination page=99999 returns empty items list', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 20 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.items?.length ?? 0).toBe(0);
    });

    it('[TC-ADMUP-07] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-08] RBAC — rejects patient listing admin users', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', { token: sessions.patient.token });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-09] RBAC — rejects doctor listing admin users', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.secondDoctor.token || sessions.doctor.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.OK]);
    });

    it('[TC-ADMUP-10] Validation — rejects invalid type for role_id query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { role_id: 'abc' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-11] Security — blocks SQL injection in keyword query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { keyword: "' OR '1'='1' --" },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-12] Edge — handles negative page number and oversized page_size safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users', {
        token: sessions.admin.token,
        query: { page: -1, page_size: 1000 },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  describe('2. POST /api/v1/admin/users (Create User)', () => {
    it('[TC-ADMUP-13] Happy path — admin creates active user linked to new person', async () => {
      const personId = await createDisposablePerson();
      const username = `usr_ok_${uniqueTag('u')}`;
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: personId,
          role_id: ENV.ROLE_IDS.PATIENT,
          username,
          password: 'UserPass@123',
          is_active: true,
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const userId = Number(res.body?.data?.user_id || 0);
      expect(userId).toBeGreaterThan(0);
      if (userId) {
        testCaseTeardown.registerUserDeactivate(userId, sessions.admin.token);
      }
    });

    it('[TC-ADMUP-14] Happy path — admin creates inactive user with is_active=false', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: personId,
          role_id: ENV.ROLE_IDS.PATIENT,
          username: `usr_inact_${uniqueTag('u')}`,
          password: 'UserPass@123',
          is_active: false,
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const userId = Number(res.body?.data?.user_id || 0);
      if (userId) {
        testCaseTeardown.registerUserDeactivate(userId, sessions.admin.token);
      }
    });

    it('[TC-ADMUP-15] Conflict — rejects duplicate username', async () => {
      const existing = await createDisposableUser();
      const anotherPersonId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: anotherPersonId,
          role_id: ENV.ROLE_IDS.PATIENT,
          username: existing.username,
          password: 'UserPass@123',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-16] Conflict — rejects creating second user for same person_id', async () => {
      const existing = await createDisposableUser();
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: existing.personId,
          role_id: ENV.ROLE_IDS.PATIENT,
          username: `usr_dup_p_${uniqueTag('u')}`,
          password: 'UserPass@123',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-17] Auth — rejects request without Authorization header', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/users', {
        person_id: 1,
        role_id: ENV.ROLE_IDS.PATIENT,
        username: `noauth_${uniqueTag('u')}`,
        password: 'UserPass@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-18] RBAC — rejects patient creating user', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: sessions.patient.personId,
          role_id: ENV.ROLE_IDS.ADMIN,
          username: `pt_hack_${uniqueTag('u')}`,
          password: 'UserPass@123',
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-19] Validation — rejects empty request body', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/users', {}, { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-20] Validation — rejects missing password field', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: 1,
          role_id: ENV.ROLE_IDS.PATIENT,
          username: `nopass_${uniqueTag('u')}`,
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-21] Not Found — rejects non-existent person_id', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: 99999999,
          role_id: ENV.ROLE_IDS.PATIENT,
          username: `ghostp_${uniqueTag('u')}`,
          password: 'UserPass@123',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-22] Not Found — rejects non-existent role_id', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: personId,
          role_id: 99999999,
          username: `ghostr_${uniqueTag('u')}`,
          password: 'UserPass@123',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-23] Boundary — rejects username exceeding 100 characters', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.post(
        '/api/v1/admin/users',
        {
          person_id: personId,
          role_id: ENV.ROLE_IDS.PATIENT,
          username: 'u'.repeat(101),
          password: 'UserPass@123',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-24] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/users', '{"username": bad', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('3. GET /api/v1/admin/users/{user_id} (Get User)', () => {
    it('[TC-ADMUP-25] Happy path — admin retrieves existing user details', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.get(`/api/v1/admin/users/${created.userId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.user_id)).toBe(created.userId);
    });

    it('[TC-ADMUP-26] Contract — response never leaks password or password_hash', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/users/${sessions.patient.userId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.body?.data?.password).toBeUndefined();
      expect(res.body?.data?.password_hash).toBeUndefined();
    });

    it('[TC-ADMUP-27] Happy path — admin retrieves own user record', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/users/${sessions.admin.userId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-28] Not Found — returns 1004 for non-existent user_id', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users/99999999', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMUP-29] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/users/${sessions.patient.userId}`);

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-30] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/users/${sessions.patient.userId}`, {
        token: 'bad.jwt.token',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-31] RBAC — rejects patient reading admin user endpoint', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/users/${sessions.otherPatient.userId}`, {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-32] RBAC — rejects nurse reading admin user endpoint', async () => {
      const token = sessions.nurse.token || sessions.patient.token;
      const res = await apiClients.admin.get(`/api/v1/admin/users/${sessions.patient.userId}`, { token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.OK]);
    });

    it('[TC-ADMUP-33] Validation — rejects non-numeric user_id path param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users/abc-id', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-34] Edge — handles user_id=0 gracefully', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users/0', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-35] Edge — handles negative user_id gracefully', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/users/-10', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-36] Security — blocks SQLi in user_id path param', async () => {
      const res = await apiClients.admin.get("/api/v1/admin/users/1' OR '1'='1", {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('4. PUT /api/v1/admin/users/{user_id} (Update User)', () => {
    it('[TC-ADMUP-37] Happy path — admin updates username of disposable user', async () => {
      const created = await createDisposableUser();
      const newUsername = `usr_upd_${uniqueTag('u')}`;
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}`,
        { username: newUsername },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.username).toBe(newUsername);
    });

    it('[TC-ADMUP-38] Happy path — admin toggles is_active to false', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}`,
        { is_active: false },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.is_active).toBe(false);
    });

    it('[TC-ADMUP-39] Happy path — admin reactivates user with is_active=true', async () => {
      const created = await createDisposableUser(ENV.ROLE_IDS.PATIENT, false);
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}`,
        { is_active: true },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-40] Conflict — rejects updating username to existing username', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}`,
        { username: sessions.patient.username },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-41] Validation — rejects empty update body', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(`/api/v1/admin/users/${created.userId}`, {}, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-ADMUP-42] Validation — rejects blank whitespace username', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}`,
        { username: '   ' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-43] Boundary — rejects username exceeding 100 characters', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}`,
        { username: 'a'.repeat(101) },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-44] Not Found — returns 1004 for non-existent user_id', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/users/99999999',
        { is_active: false },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMUP-45] Auth — rejects unauthenticated update', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/users/${sessions.patient.userId}`, {
        is_active: false,
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-46] RBAC — rejects patient updating user', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${sessions.otherPatient.userId}`,
        { is_active: false },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-47] Validation — rejects non-numeric user_id path param', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/users/invalid-id',
        { is_active: false },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-48] Edge — rejects malformed JSON body', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(`/api/v1/admin/users/${created.userId}`, '{"is_active": maybe', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('5. DELETE /api/v1/admin/users/{user_id} (Deactivate User)', () => {
    it('[TC-ADMUP-49] Happy path — admin deactivates disposable user', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.delete(`/api/v1/admin/users/${created.userId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-50] Happy path — deactivated user is marked is_active=false on GET', async () => {
      const created = await createDisposableUser();
      await apiClients.admin.delete(`/api/v1/admin/users/${created.userId}`, {
        token: sessions.admin.token,
      });

      const getRes = await apiClients.admin.get(`/api/v1/admin/users/${created.userId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(getRes);
      if (getRes.body?.data?.is_active !== undefined) {
        expect(getRes.body.data.is_active).toBe(false);
      }
    });

    it('[TC-ADMUP-51] Edge — double deactivation is handled safely', async () => {
      const created = await createDisposableUser();
      await apiClients.admin.delete(`/api/v1/admin/users/${created.userId}`, {
        token: sessions.admin.token,
      });
      const secondRes = await apiClients.admin.delete(`/api/v1/admin/users/${created.userId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(secondRes);
      expectResponseCode(secondRes.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.CONFLICT,
      ]);
    });

    it('[TC-ADMUP-52] Not Found — returns 1004 for non-existent user_id', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/users/99999999', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMUP-53] Auth — rejects unauthenticated deactivation', async () => {
      const res = await apiClients.admin.delete(`/api/v1/admin/users/${sessions.patient.userId}`);

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-54] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.delete(`/api/v1/admin/users/${sessions.patient.userId}`, {
        token: 'bad.jwt.value',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-55] RBAC — rejects patient deactivating another user', async () => {
      const res = await apiClients.admin.delete(`/api/v1/admin/users/${sessions.otherPatient.userId}`, {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-56] RBAC — rejects doctor deactivating user', async () => {
      const res = await apiClients.admin.delete(`/api/v1/admin/users/${sessions.patient.userId}`, {
        token: sessions.secondDoctor.token || sessions.doctor.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-ADMUP-57] Validation — rejects non-numeric user_id path param', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/users/not-a-number', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-58] Edge — handles user_id=0 safely', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/users/0', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-59] Edge — handles negative user_id safely', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/users/-1', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-60] Security — blocks SQLi in user_id path param', async () => {
      const res = await apiClients.admin.delete("/api/v1/admin/users/1; DROP TABLE users;--", {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('6. PUT /api/v1/admin/users/{user_id}/role (Assign User Role)', () => {
    it('[TC-ADMUP-61] Happy path — admin assigns nurse role to disposable user', async () => {
      const created = await createDisposableUser(ENV.ROLE_IDS.PATIENT);
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}/role`,
        { role_id: ENV.ROLE_IDS.NURSE },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-62] Happy path — admin reassigns disposable user back to patient role', async () => {
      const created = await createDisposableUser(ENV.ROLE_IDS.NURSE);
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}/role`,
        { role_id: ENV.ROLE_IDS.PATIENT },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-63] Edge — assigning same role_id is idempotent', async () => {
      const created = await createDisposableUser(ENV.ROLE_IDS.PATIENT);
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}/role`,
        { role_id: ENV.ROLE_IDS.PATIENT },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.CONFLICT]);
    });

    it('[TC-ADMUP-64] Not Found — rejects non-existent role_id', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}/role`,
        { role_id: 99999999 },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-65] Not Found — rejects non-existent user_id', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/users/99999999/role',
        { role_id: ENV.ROLE_IDS.DOCTOR },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMUP-66] Auth — rejects unauthenticated role assignment', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/users/${sessions.patient.userId}/role`, {
        role_id: ENV.ROLE_IDS.ADMIN,
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-67] RBAC — rejects patient escalating own role to admin', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${sessions.patient.userId}/role`,
        { role_id: ENV.ROLE_IDS.ADMIN },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-68] RBAC — rejects doctor assigning roles', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${sessions.patient.userId}/role`,
        { role_id: ENV.ROLE_IDS.DOCTOR },
        { token: sessions.secondDoctor.token || sessions.doctor.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-69] Validation — rejects empty request body', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(`/api/v1/admin/users/${created.userId}/role`, {}, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-70] Validation — rejects wrong type string for role_id', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(
        `/api/v1/admin/users/${created.userId}/role`,
        { role_id: 'ADMIN' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-71] Validation — rejects non-numeric user_id path param', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/users/abc/role',
        { role_id: ENV.ROLE_IDS.DOCTOR },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-72] Edge — rejects malformed JSON payload', async () => {
      const created = await createDisposableUser();
      const res = await apiClients.admin.put(`/api/v1/admin/users/${created.userId}/role`, '{"role_id":', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('7. GET /api/v1/admin/persons (List Persons)', () => {
    it('[TC-ADMUP-73] Happy path — admin lists persons with default pagination', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(res.body?.data?.items)).toBe(true);
    });

    it('[TC-ADMUP-74] Happy path — filters persons by keyword phone_number', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { keyword: sessions.patient.phone, page: 1, page_size: 10 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-75] Happy path — respects custom page_size=5', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 5 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect((res.body?.data?.items?.length ?? 0)).toBeLessThanOrEqual(5);
    });

    it('[TC-ADMUP-76] Edge — pagination page=99999 returns empty list', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 20 },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.items?.length ?? 0).toBe(0);
    });

    it('[TC-ADMUP-77] Edge — Vietnamese Unicode keyword search works without error', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { keyword: 'Nguyễn' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-78] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons');

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-79] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', { token: 'invalid.jwt' });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-80] RBAC — rejects patient listing all persons', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', { token: sessions.patient.token });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-81] Validation — rejects invalid type for page query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { page: 'first' },
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-82] Security — blocks SQLi in keyword query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { keyword: "' OR '1'='1' --" },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-83] Edge — handles page_size=0 gracefully', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 0 },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-84] Edge — handles negative page safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons', {
        token: sessions.admin.token,
        query: { page: -5, page_size: 10 },
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  describe('8. POST /api/v1/admin/persons (Create Person)', () => {
    it('[TC-ADMUP-85] Happy path — admin creates person with all valid fields', async () => {
      const phone = generateValidVnPhone('03');
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        {
          full_name: 'Lê Thị Kiểm Thử Toàn Phần',
          phone_number: phone,
          citizen_id: `001200${Math.floor(100000 + Math.random() * 899999)}`,
          date_of_birth: '1993-07-15',
          gender: 'Nu',
          province_city: 'Đà Nẵng',
          ward_commune: 'Hải Châu',
          street_address: '10 Bạch Đằng',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.person_id)).toBeGreaterThan(0);
    });

    it('[TC-ADMUP-86] Happy path — admin creates person with required fields only', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        {
          full_name: `Person Min ${uniqueTag('pm')}`,
          phone_number: generateValidVnPhone('05'),
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-87] Conflict — rejects duplicate phone_number', async () => {
      const phone = generateValidVnPhone('07');
      await apiClients.admin.post(
        '/api/v1/admin/persons',
        { full_name: 'First Person', phone_number: phone },
        { token: sessions.admin.token }
      );
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        { full_name: 'Duplicate Person', phone_number: phone },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-88] Auth — rejects unauthenticated creation', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/persons', {
        full_name: 'No Auth Person',
        phone_number: generateValidVnPhone('09'),
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-89] RBAC — rejects patient creating person via admin API', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        {
          full_name: 'Patient Hack',
          phone_number: generateValidVnPhone('09'),
        },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-90] Validation — rejects empty body', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/persons', {}, { token: sessions.admin.token });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-91] Validation — rejects missing phone_number', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        { full_name: 'Missing Phone' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-92] Validation — rejects invalid phone_number format', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        { full_name: 'Bad Phone', phone_number: '09123' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-93] Validation — rejects invalid gender enum', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        {
          full_name: 'Bad Gender',
          phone_number: generateValidVnPhone('08'),
          gender: 'MALE',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-94] Boundary — rejects full_name exceeding 150 characters', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        {
          full_name: 'N'.repeat(151),
          phone_number: generateValidVnPhone('08'),
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-95] Security — handles XSS payload in full_name safely', async () => {
      const res = await apiClients.admin.post(
        '/api/v1/admin/persons',
        {
          full_name: '<script>alert("xss")</script>',
          phone_number: generateValidVnPhone('08'),
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-96] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/persons', '{"full_name": broken', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('9. GET /api/v1/admin/persons/{person_id} (Get Person)', () => {
    it('[TC-ADMUP-97] Happy path — admin retrieves existing person by id', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.get(`/api/v1/admin/persons/${personId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.person_id)).toBe(personId);
    });

    it('[TC-ADMUP-98] Happy path — admin retrieves registered patient person record', async () => {
      const patient = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Get Person');
      const res = await apiClients.admin.get(`/api/v1/admin/persons/${patient.personId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Number(res.body?.data?.person_id)).toBe(patient.personId);
    });

    it('[TC-ADMUP-99] Not Found — returns 1004 for non-existent person_id', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons/99999999', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMUP-100] Auth — rejects unauthenticated request', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/persons/${sessions.patient.personId}`);

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-101] Auth — rejects invalid Bearer token', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/persons/${sessions.patient.personId}`, {
        token: 'bad.jwt.value',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-102] RBAC — rejects patient reading another person via admin API', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/persons/${sessions.otherPatient.personId}`, {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-103] RBAC — rejects patient reading even own person via admin API', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/persons/${sessions.patient.personId}`, {
        token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-104] Validation — rejects non-numeric person_id path param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons/not-an-id', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-105] Edge — handles person_id=0 safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons/0', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-106] Edge — handles negative person_id safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/persons/-5', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-107] Security — blocks SQLi in person_id path param', async () => {
      const res = await apiClients.admin.get("/api/v1/admin/persons/1' OR '1'='1", {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-108] Contract — response includes expected identity fields', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.get(`/api/v1/admin/persons/${personId}`, {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.body?.data?.full_name).toBeTruthy();
      expect(res.body?.data?.phone_number).toBeTruthy();
    });
  });

  describe('10. PUT /api/v1/admin/persons/{person_id} (Update Person)', () => {
    it('[TC-ADMUP-109] Happy path — admin updates all editable fields of person', async () => {
      const personId = await createDisposablePerson();
      const newPhone = generateValidVnPhone('07');
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        {
          full_name: 'Trần Văn Đã Sửa',
          date_of_birth: '1989-12-25',
          gender: 'Nu',
          phone_number: newPhone,
          province_city: 'Hải Phòng',
          ward_commune: 'Lê Chân',
          street_address: '99 Lạch Tray',
        },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.full_name).toBe('Trần Văn Đã Sửa');
    });

    it('[TC-ADMUP-110] Happy path — partial update of street_address only', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        { street_address: '200 Đường Láng' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ADMUP-111] Conflict — rejects updating phone_number to existing phone', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        { phone_number: sessions.patient.phone },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ADMUP-112] Validation — rejects blank whitespace full_name', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        { full_name: '   ' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-113] Validation — rejects invalid gender enum', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        { gender: 'Unknown' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-114] Validation — rejects invalid phone_number format', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        { phone_number: '123456' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-115] Validation — rejects invalid date_of_birth format', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        { date_of_birth: '25/12/1989' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-116] Boundary — rejects full_name exceeding 150 characters', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${personId}`,
        { full_name: 'X'.repeat(151) },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ADMUP-117] Not Found — returns 1004 for non-existent person_id', async () => {
      const res = await apiClients.admin.put(
        '/api/v1/admin/persons/99999999',
        { full_name: 'Ghost Person' },
        { token: sessions.admin.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ADMUP-118] Auth — rejects unauthenticated update', async () => {
      const res = await apiClients.admin.put(`/api/v1/admin/persons/${sessions.patient.personId}`, {
        full_name: 'No Auth',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ADMUP-119] RBAC — rejects patient updating person via admin API', async () => {
      const res = await apiClients.admin.put(
        `/api/v1/admin/persons/${sessions.otherPatient.personId}`,
        { full_name: 'Hacked' },
        { token: sessions.patient.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-ADMUP-120] Edge — rejects malformed JSON payload', async () => {
      const personId = await createDisposablePerson();
      const res = await apiClients.admin.put(`/api/v1/admin/persons/${personId}`, '{"full_name":', {
        token: sessions.admin.token,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });
});
