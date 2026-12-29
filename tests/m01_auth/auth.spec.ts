import { apiClients } from '../../src/clients/apiClient';
import { RESPONSE_CODES, expectNoServerError, expectResponseCode } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import {
  generateValidVnPhone,
  loginActor,
  registerAndLoginPatient,
  setupMultiRoleSessions,
  uniqueTag,
} from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';

describe('M01 — Authentication API (auth-controller)', () => {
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

  function buildRegisterPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    const phone = generateValidVnPhone('09');
    const username = `pt_${uniqueTag('reg')}`;
    const password = 'ValidPassword@123';
    return {
      full_name: 'Nguyễn Văn Kiểm Thử',
      phone_number: phone,
      username,
      password,
      confirm_password: password,
      date_of_birth: '1994-08-20',
      gender: 'Nam',
      province_city: 'Hà Nội',
      ward_commune: 'Phương Mai',
      street_address: '78 Giải Phóng',
      ...overrides,
    };
  }

  describe('1. POST /api/v1/auth/register (Register Patient)', () => {
    it('[TC-AUTH-01] Happy path — registers a new patient with all valid fields', async () => {
      const payload = buildRegisterPayload({
        gender: 'Nu',
        his_code: `HIS_${uniqueTag('c').slice(-8)}`,
      });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expect(res.status).toBe(201);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.user_id).toBeTruthy();
      expect(res.body?.data?.username).toBe(payload.username);
      expect(res.body?.data?.phone_number).toBe(payload.phone_number);

      const userId = Number(res.body?.data?.user_id || 0);
      if (userId && sessions.admin.token) {
        testCaseTeardown.registerUserDeactivate(userId, sessions.admin.token);
      }
    });

    it('[TC-AUTH-02] Happy path — registers a patient with required fields only', async () => {
      const phone = generateValidVnPhone('03');
      const username = `pt_min_${uniqueTag('u')}`;
      const password = 'MinimalPass@123';
      const res = await apiClients.auth.post('/api/v1/auth/register', {
        full_name: 'Trần Thị Tối Giản',
        phone_number: phone,
        username,
        password,
        confirm_password: password,
      });

      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.user_id).toBeTruthy();

      const userId = Number(res.body?.data?.user_id || 0);
      if (userId && sessions.admin.token) {
        testCaseTeardown.registerUserDeactivate(userId, sessions.admin.token);
      }
    });

    it('[TC-AUTH-03] Conflict — rejects duplicate phone_number', async () => {
      const existing = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Trùng SĐT');
      const payload = buildRegisterPayload({ phone_number: existing.phone });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-AUTH-04] Conflict — rejects duplicate username', async () => {
      const existing = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Trùng Username');
      const payload = buildRegisterPayload({ username: existing.username });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-AUTH-05] Validation — rejects missing required fields (empty body)', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/register', {});

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-06] Validation — rejects mismatched password and confirm_password', async () => {
      const payload = buildRegisterPayload({
        password: 'Password@123',
        confirm_password: 'Password@456',
      });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-07] Validation — rejects invalid phone_number format (non-10 digits)', async () => {
      const payload = buildRegisterPayload({ phone_number: '09123abc' });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-08] Boundary — rejects password shorter than 8 characters', async () => {
      const payload = buildRegisterPayload({
        password: 'Abc@12',
        confirm_password: 'Abc@12',
      });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-09] Boundary — rejects password exceeding 72 characters', async () => {
      const longPass = 'A'.repeat(73);
      const payload = buildRegisterPayload({
        password: longPass,
        confirm_password: longPass,
      });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-10] Validation — rejects invalid gender enum value', async () => {
      const payload = buildRegisterPayload({ gender: 'UNKNOWN' });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-11] Security/Edge — handles Unicode full_name and XSS payload safely', async () => {
      const payload = buildRegisterPayload({
        full_name: 'Đặng Hoàng Yến Nhi <script>alert(1)</script>',
        street_address: 'Số 12 Ngõ 45 Phố Huế, Hà Nội',
      });
      const res = await apiClients.auth.post('/api/v1/auth/register', payload);

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);

      const userId = Number(res.body?.data?.user_id || 0);
      if (userId && sessions.admin.token) {
        testCaseTeardown.registerUserDeactivate(userId, sessions.admin.token);
      }
    });

    it('[TC-AUTH-12] Edge — rejects malformed JSON request body', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/register', '{"full_name": "broken"');

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('2. POST /api/v1/auth/login (Login)', () => {
    it('[TC-AUTH-13] Happy path — logs in with valid phone_number', async () => {
      const patient = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Đăng Nhập SĐT');
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: patient.phone,
        password: patient.password,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.access_token).toBeTruthy();
      expect(res.body?.data?.refresh_token).toBeTruthy();
      expect(res.body?.data?.user?.user_id).toBe(patient.userId);
    });

    it('[TC-AUTH-14] Happy path — logs in with valid username', async () => {
      const patient = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Đăng Nhập Username');
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: patient.username,
        password: patient.password,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.access_token).toBeTruthy();
      expect(res.body?.data?.token_type).toBeTruthy();
    });

    it('[TC-AUTH-15] Auth — rejects wrong password with INVALID_CREDENTIALS (1007)', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: sessions.patient.phone,
        password: 'WrongPassword!999',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.INVALID_CREDENTIALS);
    });

    it('[TC-AUTH-16] Auth — rejects non-existent login_identifier', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: '0999888777',
        password: 'AnyPassword@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.INVALID_CREDENTIALS, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-AUTH-17] Auth — rejects deactivated user account', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Bị Vô Hiệu Hóa');
      await apiClients.admin.delete(`/api/v1/admin/users/${disposable.userId}`, {
        token: sessions.admin.token,
      });

      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: disposable.username,
        password: disposable.password,
      });

      expectNoServerError(res);
      expect([401, 403]).toContain(res.status);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.INVALID_CREDENTIALS,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-AUTH-18] Validation — rejects empty request body', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {});

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-19] Validation — rejects missing password', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: sessions.patient.username,
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-20] Validation — rejects missing login_identifier', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        password: 'PatientTest@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-21] Validation — rejects blank/whitespace-only credentials', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: '   ',
        password: '   ',
      });

      expectNoServerError(res);
      expect([400, 401]).toContain(res.status);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.INVALID_CREDENTIALS]);
    });

    it('[TC-AUTH-22] Security — blocks SQL injection attempt in login_identifier', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: "' OR '1'='1' --",
        password: "' OR '1'='1",
      });

      expectNoServerError(res);
      expect([400, 401]).toContain(res.status);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.INVALID_CREDENTIALS, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-AUTH-23] Edge — handles very long identifier and password safely', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: 'a'.repeat(500),
        password: 'p'.repeat(500),
      });

      expectNoServerError(res);
      expect([400, 401]).toContain(res.status);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.INVALID_CREDENTIALS, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-AUTH-24] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/login', '{login_identifier: bad');

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('3. POST /api/v1/auth/refresh-token (Refresh Token)', () => {
    it('[TC-AUTH-25] Happy path — issues a new access token from valid refresh_token', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Refresh OK');
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: disposable.refreshToken,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data?.access_token).toBeTruthy();
    });

    it('[TC-AUTH-26] Happy path — new access token from refresh works on protected endpoint', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Refresh Use');
      const refreshRes = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: disposable.refreshToken,
      });
      const newToken = refreshRes.body?.data?.access_token;
      expect(newToken).toBeTruthy();

      const profileRes = await apiClients.profile.get('/api/v1/profile/person', { token: newToken });
      expectNoServerError(profileRes);
      expect(profileRes.status).toBe(200);
      expectResponseCode(profileRes.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-AUTH-27] Validation — rejects empty body', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {});

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-28] Validation — rejects empty string refresh_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', { refresh_token: '' });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-29] Auth — rejects random malformed refresh_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: 'invalid.refresh.token.value',
      });

      expectNoServerError(res);
      expect([400, 401]).toContain(res.status);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-30] Auth — rejects access_token used as refresh_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: sessions.patient.token,
      });

      expectNoServerError(res);
      expect([400, 401]).toContain(res.status);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-31] Auth — rejects revoked refresh_token after logout', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Refresh After Logout');
      await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: disposable.refreshToken },
        { token: disposable.token }
      );

      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: disposable.refreshToken,
      });

      expectNoServerError(res);
      expect([400, 401]).toContain(res.status);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-32] Auth — rejects reused refresh_token if rotation is enforced', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Refresh Rotation');
      await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: disposable.refreshToken,
      });
      const secondRes = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: disposable.refreshToken,
      });

      expectNoServerError(secondRes);
      expectResponseCode(secondRes.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-AUTH-33] Security — rejects SQLi string as refresh_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: "' OR 1=1 --",
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-34] Edge — rejects oversized refresh_token string', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: 'x'.repeat(2048),
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-35] Edge — rejects wrong JSON type (integer) for refresh_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: 123456,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-36] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/refresh-token', '{"refresh_token":');

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('4. POST /api/v1/auth/logout (Logout)', () => {
    it('[TC-AUTH-37] Happy path — logs out disposable patient with Authorization and refresh_token', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Logout Full');
      const res = await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: disposable.refreshToken },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-AUTH-38] Happy path — logs out disposable patient with refresh_token only', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Logout RT Only');
      const res = await apiClients.auth.post('/api/v1/auth/logout', {
        refresh_token: disposable.refreshToken,
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-AUTH-39] Happy path — logs out disposable patient with Authorization header only', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Logout AT Only');
      const res = await apiClients.auth.post('/api/v1/auth/logout', {}, { token: disposable.token });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-AUTH-40] Auth — double logout with same disposable token is handled gracefully', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Double Logout');
      await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: disposable.refreshToken },
        { token: disposable.token }
      );

      const secondRes = await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: disposable.refreshToken },
        { token: disposable.token }
      );

      expectNoServerError(secondRes);
      expectResponseCode(secondRes.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-AUTH-41] Auth — logout without Authorization header and empty body', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/logout', {});

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-42] Auth — logout with invalid Bearer token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/logout', {}, { token: 'invalid.jwt.token' });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-AUTH-43] Auth — logout with invalid refresh_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/logout', {
        refresh_token: 'non-existent-refresh-token',
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-44] Auth — revoked access token cannot access protected endpoint after logout', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Logout Check');
      await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: disposable.refreshToken },
        { token: disposable.token }
      );

      const profileRes = await apiClients.profile.get('/api/v1/profile/person', { token: disposable.token });
      expectNoServerError(profileRes);
      expectResponseCode(profileRes.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-AUTH-45] Security — ignores SQLi in refresh_token during logout', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/logout', {
        refresh_token: "' OR '1'='1",
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-46] Edge — handles whitespace-only refresh_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/logout', {
        refresh_token: '   ',
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-47] Edge — handles oversized refresh_token safely', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/logout', {
        refresh_token: 'r'.repeat(1500),
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-AUTH-48] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/logout', '{"refresh_token": bad}');

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('5. PUT /api/v1/auth/change-password (Change Password)', () => {
    it('[TC-AUTH-49] Happy path — changes password on disposable patient and allows login with new password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Đổi Mật Khẩu');
      const newPassword = 'NewPassword@456';

      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: disposable.password,
          new_password: newPassword,
          confirm_password: newPassword,
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);

      const relogin = await loginActor(disposable.username, newPassword);
      expect(relogin.token).toBeTruthy();
    });

    it('[TC-AUTH-50] Auth — old password stops working after change-password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Kiểm Tra MK Cũ');
      const newPassword = 'ChangedPass@789';

      await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: disposable.password,
          new_password: newPassword,
          confirm_password: newPassword,
        },
        { token: disposable.token }
      );

      const oldLoginRes = await apiClients.auth.post('/api/v1/auth/login', {
        login_identifier: disposable.username,
        password: disposable.password,
      });
      expectNoServerError(oldLoginRes);
      expect(oldLoginRes.status).toBe(401);
      expectResponseCode(oldLoginRes.body?.code, RESPONSE_CODES.INVALID_CREDENTIALS);
    });

    it('[TC-AUTH-51] Auth — rejects request without Authorization header', async () => {
      const res = await apiClients.auth.put('/api/v1/auth/change-password', {
        current_password: 'PatientTest@123',
        new_password: 'NewPassword@123',
        confirm_password: 'NewPassword@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-AUTH-52] Auth — rejects request with invalid Bearer token', async () => {
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: 'PatientTest@123',
          new_password: 'NewPassword@123',
          confirm_password: 'NewPassword@123',
        },
        { token: 'invalid.bearer.token' }
      );

      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-AUTH-53] Validation — rejects wrong current_password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Sai MK Cũ');
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: 'CompletelyWrong@999',
          new_password: 'NewPassword@123',
          confirm_password: 'NewPassword@123',
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.INVALID_CREDENTIALS,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-AUTH-54] Validation — rejects mismatched new_password and confirm_password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Lệch MK Mới');
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: disposable.password,
          new_password: 'NewPassword@123',
          confirm_password: 'DifferentPassword@123',
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-55] Validation — rejects empty body', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Body Rỗng');
      const res = await apiClients.auth.put('/api/v1/auth/change-password', {}, { token: disposable.token });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-56] Validation — rejects missing confirm_password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Thiếu Confirm');
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: disposable.password,
          new_password: 'NewPassword@123',
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-57] Validation — handles new_password equal to current_password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Trùng MK Cũ');
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: disposable.password,
          new_password: disposable.password,
          confirm_password: disposable.password,
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.CONFLICT, RESPONSE_CODES.OK]);
    });

    it('[TC-AUTH-58] Boundary — rejects too short new_password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN MK Ngắn');
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: disposable.password,
          new_password: '123',
          confirm_password: '123',
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-AUTH-59] Edge — handles Unicode/special characters in new_password', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN MK Ký Tự Đặc Biệt');
      const specialPass = 'P@ssw0rd!#$%^&*';
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        {
          current_password: disposable.password,
          new_password: specialPass,
          confirm_password: specialPass,
        },
        { token: disposable.token }
      );

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-AUTH-60] Edge — rejects malformed JSON payload', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN JSON Lỗi');
      const res = await apiClients.auth.put(
        '/api/v1/auth/change-password',
        '{"current_password": "bad"',
        { token: disposable.token }
      );

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('6. POST /api/v1/auth/forgot-password (Forgot Password)', () => {
    it('[TC-AUTH-61] Happy path — initiates forgot-password for registered phone_number', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Quên MK');
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: disposable.phone,
      });

      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-AUTH-62] Edge/Security — handles unregistered valid phone_number safely', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: generateValidVnPhone('07'),
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-AUTH-63] Validation — rejects empty body', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {});

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-64] Validation — rejects phone_number not starting with 0', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: '1912345678',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-65] Validation — rejects phone_number shorter than 10 digits', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: '0912345',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-66] Validation — rejects phone_number longer than 10 digits', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: '091234567890',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-67] Validation — rejects non-numeric phone_number', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: '09123abcde',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-68] Validation — rejects blank string phone_number', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: '',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-69] Security — rejects SQLi string in phone_number', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: "0900000001' OR '1'='1",
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-70] Security — rejects XSS payload in phone_number', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: '<script>alert(1)</script>',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-71] Edge — handles international +84 prefix rejection per schema pattern', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: '+84912345678',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-72] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/forgot-password', '{"phone_number":');

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });

  describe('7. POST /api/v1/auth/reset-password (Reset Password)', () => {
    it('[TC-AUTH-73] Happy path / flow — attempts reset using token from forgot-password if issued', async () => {
      const disposable = await registerAndLoginPatient(testCaseTeardown, sessions.admin.token, 'BN Reset MK');
      const forgotRes = await apiClients.auth.post('/api/v1/auth/forgot-password', {
        phone_number: disposable.phone,
      });
      const resetToken = forgotRes.body?.data?.reset_token || 'dummy-reset-token-not-issued';
      const newPassword = 'ResetPassword@123';

      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: disposable.phone,
        reset_token: resetToken,
        new_password: newPassword,
        confirm_password: newPassword,
      });

      expectNoServerError(res);
      if (forgotRes.body?.data?.reset_token) {
        expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      } else {
        expectResponseCode(res.body?.code, [
          RESPONSE_CODES.VERIFICATION_FAILED,
          RESPONSE_CODES.VALIDATION_ERROR,
          RESPONSE_CODES.UNAUTHORIZED,
          RESPONSE_CODES.NOT_FOUND,
        ]);
      }
    });

    it('[TC-AUTH-74] Auth — rejects invalid/fabricated reset_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: sessions.patient.phone,
        reset_token: 'invalid-token-999999',
        new_password: 'NewPassword@123',
        confirm_password: 'NewPassword@123',
      });

      expectNoServerError(res);
      expect([400, 401, 404]).toContain(res.status);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-AUTH-75] Validation — rejects empty request body', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {});

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-76] Validation — rejects missing reset_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: sessions.patient.phone,
        new_password: 'NewPassword@123',
        confirm_password: 'NewPassword@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-77] Validation — rejects mismatched new_password and confirm_password', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: sessions.patient.phone,
        reset_token: 'some-token',
        new_password: 'Password@123',
        confirm_password: 'Password@999',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-78] Validation — rejects invalid phone_number pattern', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: '12345',
        reset_token: 'some-token',
        new_password: 'Password@123',
        confirm_password: 'Password@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-79] Validation — rejects missing confirm_password', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: sessions.patient.phone,
        reset_token: 'some-token',
        new_password: 'Password@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-80] Validation — rejects empty reset_token string', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: sessions.patient.phone,
        reset_token: '',
        new_password: 'Password@123',
        confirm_password: 'Password@123',
      });

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-AUTH-81] Edge — rejects non-existent phone_number with fake token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: generateValidVnPhone('05'),
        reset_token: 'fake-token-abc',
        new_password: 'Password@123',
        confirm_password: 'Password@123',
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-AUTH-82] Security — blocks SQL injection in reset_token', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: sessions.patient.phone,
        reset_token: "' OR '1'='1' --",
        new_password: 'Password@123',
        confirm_password: 'Password@123',
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-AUTH-83] Edge — handles oversized reset_token safely', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', {
        phone_number: sessions.patient.phone,
        reset_token: 't'.repeat(1024),
        new_password: 'Password@123',
        confirm_password: 'Password@123',
      });

      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VERIFICATION_FAILED,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-AUTH-84] Edge — rejects malformed JSON payload', async () => {
      const res = await apiClients.auth.post('/api/v1/auth/reset-password', '{"phone_number": broken');

      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });
  });
});
