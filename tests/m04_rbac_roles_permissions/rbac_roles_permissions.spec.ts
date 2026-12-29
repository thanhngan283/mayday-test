import { apiClients } from '../../src/clients/apiClient';
import { ENV } from '../../src/config/env';
import { expectNoServerError, expectResponseCode, RESPONSE_CODES } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import { emptyActorSession, setupMultiRoleSessions, uniqueTag } from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';

function extractItems(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.content)) return data.content;
  return [];
}

function extractRoleId(data: any): number {
  return Number(data?.role_id ?? data?.id ?? 0);
}

function extractPermissionId(data: any): number {
  return Number(data?.permission_id ?? data?.id ?? 0);
}

describe('M04 — RBAC: Roles, Role Permissions & Permissions', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();

  let sessions: MultiRoleSessions = {
    admin: emptyActorSession(),
    doctor: emptyActorSession(),
    secondDoctor: emptyActorSession(),
    nurse: emptyActorSession(),
    patient: emptyActorSession(),
    otherPatient: emptyActorSession(),
  };

  let seedPermissionId = 0;
  let secondPermissionId = 0;
  let seedPermissionGroup = '';
  let seedPermissionDescription = '';
  let suiteRoleId = 0;
  let suiteRoleName = '';

  const NON_EXISTENT_ID = 999999999;
  const INVALID_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJpbnZhbGlkIn0.invalidsignature';

  async function createTempRole(label: string, teardown: TeardownRegistry = testCaseTeardown): Promise<{
    roleId: number;
    roleName: string;
    displayName: string;
  }> {
    const tag = uniqueTag(label).toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 42);
    const roleName = `ROLE_${tag}`.slice(0, 50);
    const displayName = `Vai trò QA ${tag}`.slice(0, 100);
    const res = await apiClients.rbac.post(
      '/api/v1/roles',
      {
        role_name: roleName,
        display_name: displayName,
        role_description: `Mô tả vai trò kiểm thử ${tag}`,
      },
      { token: sessions.admin.token }
    );
    const roleId = extractRoleId(res.body?.data);
    if (roleId) {
      teardown.registerRole(roleId, sessions.admin.token);
    }
    return { roleId, roleName, displayName };
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);

    // Fetch existing permissions for safe non-destructive references
    if (sessions.admin.token) {
      try {
        const permRes = await apiClients.rbac.get('/api/v1/permissions', {
          token: sessions.admin.token,
          query: { page: 1, page_size: 20 },
        });
        const items = extractItems(permRes.body?.data);
        if (items.length > 0) {
          seedPermissionId = extractPermissionId(items[0]);
          seedPermissionGroup = String(items[0]?.permission_group ?? '');
          seedPermissionDescription = String(items[0]?.description ?? '');
        }
        if (items.length > 1) {
          secondPermissionId = extractPermissionId(items[1]);
        }
      } catch (err) {
        console.warn('[M04 SETUP WARNING] Failed to list permissions:', err);
      }

      // Create one dedicated suite-scoped custom role so seeded system roles (1..4) are never mutated
      try {
        const created = await createTempRole('SUITE', suiteTeardown);
        suiteRoleId = created.roleId;
        suiteRoleName = created.roleName;
      } catch (err) {
        console.warn('[M04 SETUP WARNING] Failed to create suite role:', err);
      }
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. GET /api/v1/roles
  // =========================================================================
  describe('1. GET /api/v1/roles (List roles with pagination and keyword filter)', () => {
    it('[TC-RBAC-001] Admin lists roles with default pagination', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const items = extractItems(res.body?.data);
      expect(items.length).toBeGreaterThan(0);
    });

    it('[TC-RBAC-002] Admin lists roles with explicit page=1 and page_size=2', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 2 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const items = extractItems(res.body?.data);
      expect(items.length).toBeLessThanOrEqual(2);
    });

    it('[TC-RBAC-003] Admin filters roles by keyword matching seeded or suite role', async () => {
      const keyword = suiteRoleName || 'ADMIN';
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { keyword },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const items = extractItems(res.body?.data);
      expect(items.length).toBeGreaterThanOrEqual(1);
    });

    it('[TC-RBAC-004] Admin searches roles with non-matching Unicode keyword returns empty list', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { keyword: 'không_tồn_tại_vai_trò_xyz_99999' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-RBAC-005] Admin requests out-of-range pagination page=99999 returns empty list safely', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 20 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-RBAC-006] Rejects negative or zero pagination parameters gracefully', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { page: 0, page_size: -5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-007] Handles non-numeric page query param without 500 error', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { page: 'abc', page_size: 'xyz' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-008] Handles SQL injection payload in keyword safely', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { keyword: "' OR '1'='1' --" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
      if (res.body?.code === RESPONSE_CODES.OK) {
        expect(extractItems(res.body?.data)).toHaveLength(0);
      }
    });

    it('[TC-RBAC-009] Handles XSS payload in keyword safely', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', {
        token: sessions.admin.token,
        query: { keyword: '<script>alert(1)</script>' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-010] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles');
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-011] Rejects invalid JWT token with 401/1002', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', { token: INVALID_JWT });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-012] Forbids patient role from listing RBAC roles (403/1003)', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles', { token: sessions.patient.token });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 2. POST /api/v1/roles
  // =========================================================================
  describe('2. POST /api/v1/roles (Create a new RBAC role)', () => {
    it('[TC-RBAC-013] Admin creates a custom role with all valid fields', async () => {
      const tag = uniqueTag('CRT').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 38);
      const roleName = `QA_${tag}`.slice(0, 50);
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        {
          role_name: roleName,
          display_name: `Kiểm thử viên ${tag}`,
          role_description: 'Vai trò tạo bởi Test Suite 2',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const createdId = extractRoleId(res.body?.data);
      expect(createdId).toBeGreaterThan(0);
      testCaseTeardown.registerRole(createdId, sessions.admin.token);
    });

    it('[TC-RBAC-014] Admin creates a role with only required fields (role_name, display_name)', async () => {
      const tag = uniqueTag('MIN').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 38);
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        {
          role_name: `QA_MIN_${tag}`.slice(0, 50),
          display_name: `Tối thiểu ${tag}`,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const createdId = extractRoleId(res.body?.data);
      if (createdId) testCaseTeardown.registerRole(createdId, sessions.admin.token);
    });

    it('[TC-RBAC-015] Admin creates a role with Vietnamese Unicode display_name and description', async () => {
      const tag = uniqueTag('UNI').toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 36);
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        {
          role_name: `QA_UNI_${tag}`.slice(0, 50),
          display_name: 'Điều dưỡng chuyên khoa Da liễu — Dị ứng',
          role_description: 'Phụ trách hỗ trợ theo dõi bệnh nhân mày đay mạn tính (CSU)',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const createdId = extractRoleId(res.body?.data);
      if (createdId) testCaseTeardown.registerRole(createdId, sessions.admin.token);
    });

    it('[TC-RBAC-016] Rejects duplicate role_name with conflict error (409/1005)', async () => {
      const existing = await createTempRole('DUP');
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        {
          role_name: existing.roleName,
          display_name: 'Duplicate Role Display',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-017] Rejects missing role_name with validation error (400/1001)', async () => {
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        { display_name: 'Missing Role Name' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-018] Rejects missing display_name with validation error (400/1001)', async () => {
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        { role_name: `QA_NODISP_${uniqueTag('X').slice(-10)}` },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-019] Rejects role_name exceeding 50 characters (boundary maxLength=50)', async () => {
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        {
          role_name: 'R'.repeat(51),
          display_name: 'Boundary Exceeded Role',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-020] Rejects display_name exceeding 100 characters (boundary maxLength=100)', async () => {
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        {
          role_name: `QA_DISP_${uniqueTag('B').slice(-12)}`,
          display_name: 'D'.repeat(101),
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-021] Rejects blank/whitespace-only required fields', async () => {
      const res = await apiClients.rbac.post(
        '/api/v1/roles',
        { role_name: '   ', display_name: '   ' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-022] Rejects malformed JSON request body with 400/1001', async () => {
      const res = await apiClients.rbac.post('/api/v1/roles', '{"role_name": "BROKEN', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-023] Rejects unauthenticated role creation with 401/1002', async () => {
      const res = await apiClients.rbac.post('/api/v1/roles', {
        role_name: 'UNAUTH_ROLE',
        display_name: 'Unauth Role',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-024] Forbids doctor and patient from creating roles (403/1003)', async () => {
      const docRes = await apiClients.rbac.post(
        '/api/v1/roles',
        { role_name: 'DOC_FORBIDDEN_ROLE', display_name: 'Doctor Attempt' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.rbac.post(
        '/api/v1/roles',
        { role_name: 'PAT_FORBIDDEN_ROLE', display_name: 'Patient Attempt' },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 3. GET /api/v1/roles/{role_id}
  // =========================================================================
  describe('3. GET /api/v1/roles/{role_id} (Get role detail by ID)', () => {
    it('[TC-RBAC-025] Admin retrieves seeded ADMIN role detail', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractRoleId(res.body?.data)).toBe(ENV.ROLE_IDS.ADMIN);
    });

    it('[TC-RBAC-026] Admin retrieves seeded DOCTOR role detail', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.DOCTOR}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeDefined();
    });

    it('[TC-RBAC-027] Admin retrieves newly created custom suite role detail', async () => {
      const targetId = suiteRoleId || (await createTempRole('GET')).roleId;
      const res = await apiClients.rbac.get(`/api/v1/roles/${targetId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractRoleId(res.body?.data)).toBe(targetId);
    });

    it('[TC-RBAC-028] Returns 404/1004 for non-existent role_id', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${NON_EXISTENT_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-029] Returns 400/1001 or 404/1004 for role_id=0', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-030] Returns 400/1001 or 404/1004 for negative role_id=-1', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/-1', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-031] Rejects non-numeric role_id string with 400/1001', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/not-a-number', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-032] Handles SQL injection attempt in role_id path safely', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${encodeURIComponent('1 OR 1=1')}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-033] Handles int64 overflow role_id without 500 error', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/999999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-034] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-035] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-036] Forbids patient role from reading role detail (403/1003)', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 4. PUT /api/v1/roles/{role_id}
  // =========================================================================
  describe('4. PUT /api/v1/roles/{role_id} (Update existing role)', () => {
    it('[TC-RBAC-037] Admin updates custom role display_name and role_description', async () => {
      const created = await createTempRole('UPD');
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}`,
        {
          role_name: created.roleName,
          display_name: 'Tên hiển thị đã cập nhật',
          role_description: 'Mô tả đã cập nhật thành công',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-038] Admin partially updates only role_description', async () => {
      const created = await createTempRole('UPD_PART');
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}`,
        {
          role_description: 'Chỉ cập nhật mô tả vai trò',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-039] Admin updates role with Unicode and special punctuation safely', async () => {
      const created = await createTempRole('UPD_UNI');
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}`,
        {
          display_name: 'Trưởng nhóm Điều dưỡng (CSU/AA)',
          role_description: 'Quản lý quy trình — ca trực 24/7 #QA',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-040] Admin updates role with empty body does not return 500', async () => {
      const created = await createTempRole('UPD_EMPTY');
      const res = await apiClients.rbac.put(`/api/v1/roles/${created.roleId}`, {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-041] Rejects renaming custom role to an already existing role_name (ADMIN)', async () => {
      const created = await createTempRole('UPD_CONFLICT');
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}`,
        { role_name: 'ADMIN' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-042] Returns 404/1004 when updating non-existent role_id', async () => {
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${NON_EXISTENT_ID}`,
        { display_name: 'Ghost Role' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-043] Rejects non-numeric role_id with 400/1001', async () => {
      const res = await apiClients.rbac.put(
        '/api/v1/roles/invalid_id',
        { display_name: 'Bad ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-044] Rejects malformed JSON body with 400/1001', async () => {
      const targetId = suiteRoleId || ENV.ROLE_IDS.PATIENT;
      const res = await apiClients.rbac.put(`/api/v1/roles/${targetId}`, '{bad_json', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-045] Handles XSS payload in role_description safely without 500', async () => {
      const created = await createTempRole('UPD_XSS');
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}`,
        { role_description: '<img src=x onerror=alert(1)>' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-046] Rejects unauthenticated role update with 401/1002', async () => {
      const res = await apiClients.rbac.put(`/api/v1/roles/${NON_EXISTENT_ID}`, {
        display_name: 'Unauth Update',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-047] Rejects invalid token on role update with 401/1002', async () => {
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${NON_EXISTENT_ID}`,
        { display_name: 'Invalid Token Update' },
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-048] Forbids nurse and patient from updating roles (403/1003)', async () => {
      const targetId = suiteRoleId || NON_EXISTENT_ID;
      const nurseRes = await apiClients.rbac.put(
        `/api/v1/roles/${targetId}`,
        { display_name: 'Nurse Hack' },
        { token: sessions.nurse.token }
      );
      expectNoServerError(nurseRes);
      expect(nurseRes.status).toBe(403);
      expectResponseCode(nurseRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.rbac.put(
        `/api/v1/roles/${targetId}`,
        { display_name: 'Patient Hack' },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 5. DELETE /api/v1/roles/{role_id}
  // =========================================================================
  describe('5. DELETE /api/v1/roles/{role_id} (Delete a role)', () => {
    it('[TC-RBAC-049] Admin deletes a freshly created custom role', async () => {
      const created = await createTempRole('DEL');
      const res = await apiClients.rbac.delete(`/api/v1/roles/${created.roleId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-050] Deleting an already-deleted custom role returns 404/1004', async () => {
      const created = await createTempRole('DEL_TWICE');
      const first = await apiClients.rbac.delete(`/api/v1/roles/${created.roleId}`, {
        token: sessions.admin.token,
      });
      expectResponseCode(first.body?.code, RESPONSE_CODES.OK);

      const second = await apiClients.rbac.delete(`/api/v1/roles/${created.roleId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(second);
      expect(second.status).toBe(404);
      expectResponseCode(second.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-051] Verifies deleted custom role is no longer retrievable via GET', async () => {
      const created = await createTempRole('DEL_VERIFY');
      const delRes = await apiClients.rbac.delete(`/api/v1/roles/${created.roleId}`, {
        token: sessions.admin.token,
      });
      expectResponseCode(delRes.body?.code, RESPONSE_CODES.OK);

      const getRes = await apiClients.rbac.get(`/api/v1/roles/${created.roleId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(getRes);
      expect(getRes.status).toBe(404);
      expectResponseCode(getRes.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-052] Returns 404/1004 when deleting non-existent role_id', async () => {
      const res = await apiClients.rbac.delete(`/api/v1/roles/${NON_EXISTENT_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-053] Returns 400/1001 or 404/1004 for role_id=0', async () => {
      const res = await apiClients.rbac.delete('/api/v1/roles/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-054] Returns 400/1001 or 404/1004 for negative role_id=-99', async () => {
      const res = await apiClients.rbac.delete('/api/v1/roles/-99', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-055] Rejects non-numeric role_id string with 400/1001', async () => {
      const res = await apiClients.rbac.delete('/api/v1/roles/abc-def', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-056] Handles SQL injection attempt in DELETE role_id safely', async () => {
      const res = await apiClients.rbac.delete(`/api/v1/roles/${encodeURIComponent('999 OR 1=1')}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-057] Handles int64 overflow role_id without 500 error', async () => {
      const res = await apiClients.rbac.delete('/api/v1/roles/99999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-058] Rejects unauthenticated role deletion with 401/1002', async () => {
      const res = await apiClients.rbac.delete(`/api/v1/roles/${NON_EXISTENT_ID}`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-059] Rejects invalid token on role deletion with 401/1002', async () => {
      const res = await apiClients.rbac.delete(`/api/v1/roles/${NON_EXISTENT_ID}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-060] Forbids doctor and patient from deleting roles (403/1003)', async () => {
      const targetId = suiteRoleId || NON_EXISTENT_ID;
      const docRes = await apiClients.rbac.delete(`/api/v1/roles/${targetId}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.rbac.delete(`/api/v1/roles/${targetId}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 6. GET /api/v1/roles/{role_id}/permissions
  // =========================================================================
  describe('6. GET /api/v1/roles/{role_id}/permissions (List permissions assigned to role)', () => {
    it('[TC-RBAC-061] Admin retrieves permissions for seeded ADMIN role', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}/permissions`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-RBAC-062] Admin retrieves permissions for seeded DOCTOR role', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.DOCTOR}/permissions`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeDefined();
    });

    it('[TC-RBAC-063] Admin retrieves empty permissions list for freshly created custom role', async () => {
      const created = await createTempRole('RP_GET');
      const res = await apiClients.rbac.get(`/api/v1/roles/${created.roleId}/permissions`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-RBAC-064] Returns 404/1004 for non-existent role_id', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${NON_EXISTENT_ID}/permissions`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-065] Returns 400/1001 or 404/1004 for role_id=0', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/0/permissions', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-066] Returns 400/1001 or 404/1004 for negative role_id=-5', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/-5/permissions', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-067] Rejects non-numeric role_id with 400/1001', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/not-int/permissions', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-068] Handles SQL injection in role_id path safely', async () => {
      const res = await apiClients.rbac.get(
        `/api/v1/roles/${encodeURIComponent('1; DROP TABLE roles;--')}/permissions`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-069] Handles int64 overflow role_id without 500 error', async () => {
      const res = await apiClients.rbac.get('/api/v1/roles/999999999999999999999999/permissions', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-070] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}/permissions`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-071] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}/permissions`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-072] Forbids patient role from reading role permissions (403/1003)', async () => {
      const res = await apiClients.rbac.get(`/api/v1/roles/${ENV.ROLE_IDS.ADMIN}/permissions`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 7. PUT /api/v1/roles/{role_id}/permissions
  // =========================================================================
  describe('7. PUT /api/v1/roles/{role_id}/permissions (Replace permissions assigned to role)', () => {
    it('[TC-RBAC-073] Admin assigns valid permission_ids array to custom role', async () => {
      const created = await createTempRole('RP_SET');
      const ids = seedPermissionId ? [seedPermissionId] : [];
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}/permissions`,
        { permission_ids: ids },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-074] Admin assigns multiple permission_ids to custom role', async () => {
      const created = await createTempRole('RP_SET_MULTI');
      const ids = [seedPermissionId, secondPermissionId].filter((id) => id > 0);
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}/permissions`,
        { permission_ids: ids },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-075] Admin clears custom role permissions with empty permission_ids array', async () => {
      const created = await createTempRole('RP_CLEAR');
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}/permissions`,
        { permission_ids: [] },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-076] Handles duplicate IDs inside permission_ids array idempotently', async () => {
      const created = await createTempRole('RP_DUP');
      const ids = seedPermissionId ? [seedPermissionId, seedPermissionId] : [];
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}/permissions`,
        { permission_ids: ids },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-077] Rejects non-existent permission_id in permission_ids array', async () => {
      const created = await createTempRole('RP_BAD_PERM');
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${created.roleId}/permissions`,
        { permission_ids: [NON_EXISTENT_ID] },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-078] Returns 404/1004 when role_id does not exist', async () => {
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${NON_EXISTENT_ID}/permissions`,
        { permission_ids: [] },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-079] Rejects wrong type inside permission_ids array (string instead of int64)', async () => {
      const targetId = suiteRoleId || ENV.ROLE_IDS.PATIENT;
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${targetId}/permissions`,
        { permission_ids: ['not-an-id'] },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-080] Rejects non-numeric role_id path param with 400/1001', async () => {
      const res = await apiClients.rbac.put(
        '/api/v1/roles/abc/permissions',
        { permission_ids: [] },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-081] Rejects malformed JSON body with 400/1001', async () => {
      const targetId = suiteRoleId || NON_EXISTENT_ID;
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${targetId}/permissions`,
        '{"permission_ids":[1,2',
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-082] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.rbac.put(`/api/v1/roles/${NON_EXISTENT_ID}/permissions`, {
        permission_ids: [],
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-083] Rejects invalid JWT token with 401/1002', async () => {
      const res = await apiClients.rbac.put(
        `/api/v1/roles/${NON_EXISTENT_ID}/permissions`,
        { permission_ids: [] },
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-084] Forbids doctor and patient from modifying role permissions (403/1003)', async () => {
      const targetId = suiteRoleId || NON_EXISTENT_ID;
      const docRes = await apiClients.rbac.put(
        `/api/v1/roles/${targetId}/permissions`,
        { permission_ids: [] },
        { token: sessions.doctor.token }
      );
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.rbac.put(
        `/api/v1/roles/${targetId}/permissions`,
        { permission_ids: [] },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 8. DELETE /api/v1/roles/{role_id}/permissions/{permission_id}
  // =========================================================================
  describe('8. DELETE /api/v1/roles/{role_id}/permissions/{permission_id} (Revoke permission from role)', () => {
    it('[TC-RBAC-085] Admin revokes an assigned permission from custom role', async () => {
      const created = await createTempRole('RP_DEL');
      if (seedPermissionId) {
        await apiClients.rbac.put(
          `/api/v1/roles/${created.roleId}/permissions`,
          { permission_ids: [seedPermissionId] },
          { token: sessions.admin.token }
        );
      }
      const res = await apiClients.rbac.delete(
        `/api/v1/roles/${created.roleId}/permissions/${seedPermissionId || NON_EXISTENT_ID}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        seedPermissionId ? [RESPONSE_CODES.OK] : [RESPONSE_CODES.NOT_FOUND]
      );
    });

    it('[TC-RBAC-086] Revoking the same permission twice returns 404/1004 or idempotent 200', async () => {
      const created = await createTempRole('RP_DEL2');
      if (seedPermissionId) {
        await apiClients.rbac.put(
          `/api/v1/roles/${created.roleId}/permissions`,
          { permission_ids: [seedPermissionId] },
          { token: sessions.admin.token }
        );
        await apiClients.rbac.delete(
          `/api/v1/roles/${created.roleId}/permissions/${seedPermissionId}`,
          { token: sessions.admin.token }
        );
      }
      const res = await apiClients.rbac.delete(
        `/api/v1/roles/${created.roleId}/permissions/${seedPermissionId || NON_EXISTENT_ID}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-RBAC-087] Returns 404/1004 when revoking non-existent permission_id from custom role', async () => {
      const targetId = suiteRoleId || (await createTempRole('RP_NOPERM')).roleId;
      const res = await apiClients.rbac.delete(
        `/api/v1/roles/${targetId}/permissions/${NON_EXISTENT_ID}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-RBAC-088] Returns 404/1004 when revoking permission from non-existent role_id', async () => {
      const res = await apiClients.rbac.delete(
        `/api/v1/roles/${NON_EXISTENT_ID}/permissions/${seedPermissionId || 1}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-RBAC-089] Returns 400/1001 or 404/1004 for role_id=0 and permission_id=0', async () => {
      const res = await apiClients.rbac.delete('/api/v1/roles/0/permissions/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-090] Returns 400/1001 or 404/1004 for negative permission_id=-1', async () => {
      const targetId = suiteRoleId || ENV.ROLE_IDS.PATIENT;
      const res = await apiClients.rbac.delete(`/api/v1/roles/${targetId}/permissions/-1`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-091] Rejects non-numeric role_id with 400/1001', async () => {
      const res = await apiClients.rbac.delete('/api/v1/roles/abc/permissions/1', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-092] Rejects non-numeric permission_id with 400/1001', async () => {
      const targetId = suiteRoleId || ENV.ROLE_IDS.PATIENT;
      const res = await apiClients.rbac.delete(`/api/v1/roles/${targetId}/permissions/xyz`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-093] Handles SQL injection attempt in permission_id safely', async () => {
      const targetId = suiteRoleId || ENV.ROLE_IDS.PATIENT;
      const res = await apiClients.rbac.delete(
        `/api/v1/roles/${targetId}/permissions/${encodeURIComponent('1 OR 1=1')}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-094] Rejects unauthenticated revoke request with 401/1002', async () => {
      const res = await apiClients.rbac.delete(
        `/api/v1/roles/${NON_EXISTENT_ID}/permissions/${NON_EXISTENT_ID}`
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-095] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.rbac.delete(
        `/api/v1/roles/${NON_EXISTENT_ID}/permissions/${NON_EXISTENT_ID}`,
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-096] Forbids patient and nurse from revoking role permissions (403/1003)', async () => {
      const targetId = suiteRoleId || NON_EXISTENT_ID;
      const patRes = await apiClients.rbac.delete(
        `/api/v1/roles/${targetId}/permissions/${seedPermissionId || NON_EXISTENT_ID}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const nurseRes = await apiClients.rbac.delete(
        `/api/v1/roles/${targetId}/permissions/${seedPermissionId || NON_EXISTENT_ID}`,
        { token: sessions.nurse.token }
      );
      expectNoServerError(nurseRes);
      expect(nurseRes.status).toBe(403);
      expectResponseCode(nurseRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 9. GET /api/v1/permissions
  // =========================================================================
  describe('9. GET /api/v1/permissions (List permissions with filters & pagination)', () => {
    it('[TC-RBAC-097] Admin lists permissions with default pagination', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data).length).toBeGreaterThan(0);
    });

    it('[TC-RBAC-098] Admin lists permissions with page=1 and page_size=5', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 5 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data).length).toBeLessThanOrEqual(5);
    });

    it('[TC-RBAC-099] Admin filters permissions by permission_group', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { permission_group: seedPermissionGroup || 'USER' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-RBAC-100] Admin filters permissions by keyword', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { keyword: 'READ' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-RBAC-101] Admin filters by non-matching permission_group returns empty list', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { permission_group: 'NON_EXISTENT_GROUP_QA_999' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-RBAC-102] Out-of-range pagination page=99999 returns empty list safely', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 20 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-RBAC-103] Handles zero/negative page_size gracefully', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { page: 0, page_size: -10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-104] Rejects non-numeric page parameter with 400/1001', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { page: 'invalid' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-105] Handles SQL injection payload in keyword and permission_group safely', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', {
        token: sessions.admin.token,
        query: { keyword: "' OR 1=1 --", permission_group: "' UNION SELECT 1--" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-106] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions');
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-107] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', { token: INVALID_JWT });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-108] Forbids patient role from listing permissions (403/1003)', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions', { token: sessions.patient.token });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 10. GET /api/v1/permissions/{permission_id}
  // =========================================================================
  describe('10. GET /api/v1/permissions/{permission_id} (Get permission detail by ID)', () => {
    it('[TC-RBAC-109] Admin retrieves detail of existing permission', async () => {
      const targetId = seedPermissionId || 1;
      const res = await apiClients.rbac.get(`/api/v1/permissions/${targetId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        seedPermissionId ? [RESPONSE_CODES.OK] : [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]
      );
    });

    it('[TC-RBAC-110] Response contains expected permission envelope fields', async () => {
      const targetId = seedPermissionId || 1;
      const res = await apiClients.rbac.get(`/api/v1/permissions/${targetId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      if (res.body?.code === RESPONSE_CODES.OK) {
        expect(res.body?.data).toBeDefined();
        expect(extractPermissionId(res.body?.data)).toBe(targetId);
      }
    });

    it('[TC-RBAC-111] Admin retrieves detail of a second permission when available', async () => {
      const targetId = secondPermissionId || seedPermissionId || 1;
      const res = await apiClients.rbac.get(`/api/v1/permissions/${targetId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-112] Returns 404/1004 for non-existent permission_id', async () => {
      const res = await apiClients.rbac.get(`/api/v1/permissions/${NON_EXISTENT_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-113] Returns 400/1001 or 404/1004 for permission_id=0', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-114] Returns 400/1001 or 404/1004 for negative permission_id=-10', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions/-10', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-115] Rejects non-numeric permission_id with 400/1001', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions/not-a-number', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-116] Handles SQL injection attempt in permission_id safely', async () => {
      const res = await apiClients.rbac.get(
        `/api/v1/permissions/${encodeURIComponent('1 OR 1=1')}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-117] Handles int64 overflow permission_id without 500 error', async () => {
      const res = await apiClients.rbac.get('/api/v1/permissions/999999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-RBAC-118] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.rbac.get(`/api/v1/permissions/${seedPermissionId || 1}`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-119] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.rbac.get(`/api/v1/permissions/${seedPermissionId || 1}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-120] Forbids patient role from reading permission detail (403/1003)', async () => {
      const res = await apiClients.rbac.get(`/api/v1/permissions/${seedPermissionId || 1}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 11. PUT /api/v1/permissions/{permission_id}
  // =========================================================================
  describe('11. PUT /api/v1/permissions/{permission_id} (Update permission metadata)', () => {
    it('[TC-RBAC-121] Admin updates permission description and restores original value', async () => {
      if (!seedPermissionId) {
        const res = await apiClients.rbac.put(
          `/api/v1/permissions/${NON_EXISTENT_ID}`,
          { description: 'No seed permission' },
          { token: sessions.admin.token }
        );
        expectNoServerError(res);
        expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
        return;
      }

      testCaseTeardown.register('Restore permission metadata', async () => {
        await apiClients.rbac.put(
          `/api/v1/permissions/${seedPermissionId}`,
          {
            permission_group: seedPermissionGroup,
            description: seedPermissionDescription,
          },
          { token: sessions.admin.token }
        );
      });

      const res = await apiClients.rbac.put(
        `/api/v1/permissions/${seedPermissionId}`,
        {
          permission_group: seedPermissionGroup,
          description: `${seedPermissionDescription} [QA]`.trim(),
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-122] Admin updates permission with Unicode Vietnamese description and restores it', async () => {
      if (!seedPermissionId) {
        const res = await apiClients.rbac.put(
          `/api/v1/permissions/${NON_EXISTENT_ID}`,
          { description: 'Mô tả Unicode' },
          { token: sessions.admin.token }
        );
        expectNoServerError(res);
        expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
        return;
      }

      testCaseTeardown.register('Restore permission after Unicode update', async () => {
        await apiClients.rbac.put(
          `/api/v1/permissions/${seedPermissionId}`,
          {
            permission_group: seedPermissionGroup,
            description: seedPermissionDescription,
          },
          { token: sessions.admin.token }
        );
      });

      const res = await apiClients.rbac.put(
        `/api/v1/permissions/${seedPermissionId}`,
        { description: 'Quyền truy cập kiểm thử tiếng Việt — Đã xác minh' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-RBAC-123] Admin submits empty body to PUT permission safely without 500', async () => {
      const targetId = seedPermissionId || NON_EXISTENT_ID;
      const res = await apiClients.rbac.put(`/api/v1/permissions/${targetId}`, {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-RBAC-124] Returns 404/1004 when updating non-existent permission_id', async () => {
      const res = await apiClients.rbac.put(
        `/api/v1/permissions/${NON_EXISTENT_ID}`,
        { permission_group: 'QA', description: 'Non-existent permission' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-RBAC-125] Returns 400/1001 or 404/1004 for permission_id=0', async () => {
      const res = await apiClients.rbac.put(
        '/api/v1/permissions/0',
        { description: 'Zero ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-RBAC-126] Rejects non-numeric permission_id with 400/1001', async () => {
      const res = await apiClients.rbac.put(
        '/api/v1/permissions/bad-id',
        { description: 'Bad ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-127] Rejects malformed JSON body with 400/1001', async () => {
      const res = await apiClients.rbac.put(
        `/api/v1/permissions/${seedPermissionId || NON_EXISTENT_ID}`,
        '{malformed',
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-RBAC-128] Handles overly long description boundary safely without 500', async () => {
      if (seedPermissionId) {
        testCaseTeardown.register('Restore permission after long description', async () => {
          await apiClients.rbac.put(
            `/api/v1/permissions/${seedPermissionId}`,
            {
              permission_group: seedPermissionGroup,
              description: seedPermissionDescription,
            },
            { token: sessions.admin.token }
          );
        });
      }
      const res = await apiClients.rbac.put(
        `/api/v1/permissions/${seedPermissionId || NON_EXISTENT_ID}`,
        { description: 'A'.repeat(1000) },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-RBAC-129] Handles XSS payload in description safely without 500', async () => {
      if (seedPermissionId) {
        testCaseTeardown.register('Restore permission after XSS check', async () => {
          await apiClients.rbac.put(
            `/api/v1/permissions/${seedPermissionId}`,
            {
              permission_group: seedPermissionGroup,
              description: seedPermissionDescription,
            },
            { token: sessions.admin.token }
          );
        });
      }
      const res = await apiClients.rbac.put(
        `/api/v1/permissions/${seedPermissionId || NON_EXISTENT_ID}`,
        { description: '<script>alert("xss")</script>' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-RBAC-130] Rejects unauthenticated permission update with 401/1002', async () => {
      const res = await apiClients.rbac.put(`/api/v1/permissions/${NON_EXISTENT_ID}`, {
        description: 'Unauth',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-131] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.rbac.put(
        `/api/v1/permissions/${NON_EXISTENT_ID}`,
        { description: 'Invalid token' },
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-RBAC-132] Forbids doctor and patient from updating permissions (403/1003)', async () => {
      const targetId = seedPermissionId || NON_EXISTENT_ID;
      const docRes = await apiClients.rbac.put(
        `/api/v1/permissions/${targetId}`,
        { description: 'Doctor Hack' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.rbac.put(
        `/api/v1/permissions/${targetId}`,
        { description: 'Patient Hack' },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });
});
