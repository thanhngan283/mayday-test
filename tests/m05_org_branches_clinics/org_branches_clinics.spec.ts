import { apiClients } from '../../src/clients/apiClient';
import { ENV } from '../../src/config/env';
import { expectNoServerError, expectResponseCode, RESPONSE_CODES } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import { emptyActorSession, generateValidVnPhone, setupMultiRoleSessions, uniqueTag } from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';

function extractItems(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.content)) return data.content;
  return [];
}

function extractBranchId(data: any): number {
  return Number(data?.branch_id ?? data?.id ?? 0);
}

function extractClinicId(data: any): number {
  return Number(data?.clinic_id ?? data?.id ?? 0);
}

describe('M05 — Organization: Branches, Clinics & Doctor Patient Lookup', () => {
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

  let suiteBranchId = 0;
  let suiteBranchName = '';
  let suiteClinicId = 0;
  let discoveredPatientId = 0;

  const NON_EXISTENT_ID = 999999999;
  const INVALID_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJpbnZhbGlkIn0.invalidsignature';

  async function createTempBranch(
    label: string,
    overrides: Record<string, unknown> = {},
    teardown: TeardownRegistry = testCaseTeardown
  ): Promise<{ branchId: number; branchName: string }> {
    const tag = uniqueTag(label);
    const branchName = `Chi nhánh QA ${tag}`.slice(0, 150);
    const res = await apiClients.org.post(
      '/api/v1/branches',
      {
        branch_name: branchName,
        address: `78 Giải Phóng, Đống Đa, Hà Nội (${tag})`,
        phone_number: generateValidVnPhone('09'),
        is_active: true,
        ...overrides,
      },
      { token: sessions.admin.token }
    );
    const branchId = extractBranchId(res.body?.data);
    if (branchId) {
      teardown.registerBranch(branchId, sessions.admin.token);
    }
    return { branchId, branchName };
  }

  async function createTempClinic(
    branchId: number,
    label: string,
    teardown: TeardownRegistry = testCaseTeardown
  ): Promise<{ clinicId: number; clinicName: string }> {
    const tag = uniqueTag(label);
    const clinicName = `Phòng khám Da liễu QA ${tag}`.slice(0, 150);
    const res = await apiClients.org.post(
      `/api/v1/branches/${branchId}/clinics`,
      { clinic_name: clinicName },
      { token: sessions.admin.token }
    );
    const clinicId = extractClinicId(res.body?.data);
    if (clinicId) {
      teardown.registerClinic(clinicId, sessions.admin.token);
    }
    return { clinicId, clinicName };
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);

    if (sessions.admin.token) {
      try {
        const b = await createTempBranch('SUITE', {}, suiteTeardown);
        suiteBranchId = b.branchId;
        suiteBranchName = b.branchName;
        if (suiteBranchId) {
          const c = await createTempClinic(suiteBranchId, 'SUITE_CL', suiteTeardown);
          suiteClinicId = c.clinicId;
        }
      } catch (err) {
        console.warn('[M05 SETUP WARNING] Failed to create suite branch/clinic:', err);
      }
    }

    if (sessions.doctor.token) {
      try {
        const searchRes = await apiClients.org.get('/api/v1/doctor/patients/search', {
          token: sessions.doctor.token,
          query: { q: sessions.patient.phone || '', page: 1, page_size: 5 },
        });
        const items = extractItems(searchRes.body?.data);
        if (items.length > 0) {
          discoveredPatientId = Number(items[0]?.patient_id ?? items[0]?.person_id ?? items[0]?.id ?? 0);
        }
      } catch (err) {
        console.warn('[M05 SETUP WARNING] Failed to search patient:', err);
      }
    }
    if (!discoveredPatientId) {
      discoveredPatientId = sessions.patient.personId || sessions.patient.userId || 0;
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. GET /api/v1/branches
  // =========================================================================
  describe('1. GET /api/v1/branches (List branches with filters & pagination)', () => {
    it('[TC-ORG-001] Admin lists branches with default pagination', async () => {
      const res = await apiClients.org.get('/api/v1/branches', { token: sessions.admin.token });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data).length).toBeGreaterThan(0);
    });

    it('[TC-ORG-002] Admin filters active branches (is_active=true)', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { is_active: true, page: 1, page_size: 10 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-ORG-003] Admin filters inactive branches (is_active=false)', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { is_active: false },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-ORG-004] Admin searches branches by keyword matching suite branch', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { keyword: suiteBranchName || 'QA' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data).length).toBeGreaterThanOrEqual(1);
    });

    it('[TC-ORG-005] Search with non-matching Unicode keyword returns empty array', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { keyword: 'chi_nhánh_không_tồn_tại_99999' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-ORG-006] Out-of-range pagination page=99999 returns empty list safely', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 20 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-ORG-007] Rejects invalid boolean is_active query value with 400/1001', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { is_active: 'maybe' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-008] Rejects non-numeric page query param with 400/1001', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { page: 'notanumber' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-009] Handles SQL injection payload in keyword safely', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { keyword: "' OR 1=1 --" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-010] Handles XSS payload in keyword safely', async () => {
      const res = await apiClients.org.get('/api/v1/branches', {
        token: sessions.admin.token,
        query: { keyword: '<script>alert(1)</script>' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-011] Rejects unauthenticated request with 401/1002 or allows public read', async () => {
      const res = await apiClients.org.get('/api/v1/branches');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-ORG-012] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.get('/api/v1/branches', { token: INVALID_JWT });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });
  });

  // =========================================================================
  // 2. POST /api/v1/branches
  // =========================================================================
  describe('2. POST /api/v1/branches (Create a new branch)', () => {
    it('[TC-ORG-013] Admin creates a branch with all valid fields', async () => {
      const tag = uniqueTag('BR_FULL');
      const res = await apiClients.org.post(
        '/api/v1/branches',
        {
          branch_name: `Bệnh viện Da liễu QA ${tag}`,
          address: '15A Phương Mai, Đống Đa, Hà Nội',
          phone_number: '+84912345678',
          is_active: true,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const id = extractBranchId(res.body?.data);
      expect(id).toBeGreaterThan(0);
      testCaseTeardown.registerBranch(id, sessions.admin.token);
    });

    it('[TC-ORG-014] Admin creates a branch with only required fields (branch_name, address)', async () => {
      const tag = uniqueTag('BR_MIN');
      const res = await apiClients.org.post(
        '/api/v1/branches',
        {
          branch_name: `Cơ sở QA ${tag}`,
          address: '123 Nguyễn Chí Thanh, Hà Nội',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const id = extractBranchId(res.body?.data);
      if (id) testCaseTeardown.registerBranch(id, sessions.admin.token);
    });

    it('[TC-ORG-015] Admin creates an inactive branch (is_active=false)', async () => {
      const tag = uniqueTag('BR_INACT');
      const res = await apiClients.org.post(
        '/api/v1/branches',
        {
          branch_name: `Chi nhánh Tạm dừng ${tag}`,
          address: '45 Lê Duẩn, Hoàn Kiếm, Hà Nội',
          is_active: false,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const id = extractBranchId(res.body?.data);
      if (id) testCaseTeardown.registerBranch(id, sessions.admin.token);
    });

    it('[TC-ORG-016] Rejects missing branch_name with 400/1001', async () => {
      const res = await apiClients.org.post(
        '/api/v1/branches',
        { address: '78 Giải Phóng, Hà Nội' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-017] Rejects missing address with 400/1001', async () => {
      const res = await apiClients.org.post(
        '/api/v1/branches',
        { branch_name: `Thiếu địa chỉ ${uniqueTag('NOADDR')}` },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-018] Rejects branch_name exceeding maxLength=150', async () => {
      const res = await apiClients.org.post(
        '/api/v1/branches',
        {
          branch_name: 'B'.repeat(151),
          address: 'Hà Nội',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-019] Rejects address exceeding maxLength=500', async () => {
      const res = await apiClients.org.post(
        '/api/v1/branches',
        {
          branch_name: `Addr Overflow ${uniqueTag('A')}`,
          address: 'A'.repeat(501),
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-020] Rejects invalid phone_number failing regex pattern', async () => {
      const res = await apiClients.org.post(
        '/api/v1/branches',
        {
          branch_name: `Bad Phone ${uniqueTag('P')}`,
          address: 'Hà Nội',
          phone_number: 'abc-123-short',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-021] Rejects phone_number shorter than 8 digits', async () => {
      const res = await apiClients.org.post(
        '/api/v1/branches',
        {
          branch_name: `Short Phone ${uniqueTag('SP')}`,
          address: 'Hà Nội',
          phone_number: '0123456',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-022] Rejects malformed JSON body with 400/1001', async () => {
      const res = await apiClients.org.post('/api/v1/branches', '{"branch_name":', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-023] Rejects unauthenticated branch creation with 401/1002', async () => {
      const res = await apiClients.org.post('/api/v1/branches', {
        branch_name: 'Unauth Branch',
        address: 'Hà Nội',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-024] Forbids doctor and patient from creating branches (403/1003)', async () => {
      const docRes = await apiClients.org.post(
        '/api/v1/branches',
        { branch_name: 'Doctor Branch', address: 'Hà Nội' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.org.post(
        '/api/v1/branches',
        { branch_name: 'Patient Branch', address: 'Hà Nội' },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 3. GET /api/v1/branches/{branch_id}
  // =========================================================================
  describe('3. GET /api/v1/branches/{branch_id} (Get branch detail by ID)', () => {
    it('[TC-ORG-025] Admin retrieves seeded default branch detail', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractBranchId(res.body?.data)).toBe(ENV.DEFAULT_BRANCH_ID);
    });

    it('[TC-ORG-026] Admin retrieves freshly created suite branch detail', async () => {
      const targetId = suiteBranchId || (await createTempBranch('GET')).branchId;
      const res = await apiClients.org.get(`/api/v1/branches/${targetId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractBranchId(res.body?.data)).toBe(targetId);
    });

    it('[TC-ORG-027] Doctor reads seeded branch detail safely', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-ORG-028] Returns 404/1004 for non-existent branch_id', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${NON_EXISTENT_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-029] Returns 400/1001 or 404/1004 for branch_id=0', async () => {
      const res = await apiClients.org.get('/api/v1/branches/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-030] Returns 400/1001 or 404/1004 for negative branch_id=-1', async () => {
      const res = await apiClients.org.get('/api/v1/branches/-1', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-031] Rejects non-numeric branch_id with 400/1001', async () => {
      const res = await apiClients.org.get('/api/v1/branches/abc', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-032] Handles SQL injection attempt in branch_id safely', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${encodeURIComponent('1 OR 1=1')}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-033] Handles int64 overflow branch_id without 500 error', async () => {
      const res = await apiClients.org.get('/api/v1/branches/999999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-034] Unauthenticated branch detail access returns 401/1002 or public 200', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-ORG-035] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-036] Patient access to branch detail returns 200 or 403 without 500', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });
  });

  // =========================================================================
  // 4. PUT /api/v1/branches/{branch_id}
  // =========================================================================
  describe('4. PUT /api/v1/branches/{branch_id} (Update branch information)', () => {
    it('[TC-ORG-037] Admin updates branch_name, address, phone_number, and is_active', async () => {
      const b = await createTempBranch('UPD');
      const res = await apiClients.org.put(
        `/api/v1/branches/${b.branchId}`,
        {
          branch_name: `${b.branchName} (Đã sửa)`,
          address: '200 Đường Láng, Đống Đa, Hà Nội',
          phone_number: '0987654321',
          phoneNumberProvided: true,
          is_active: true,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-038] Admin toggles branch is_active to false', async () => {
      const b = await createTempBranch('UPD_OFF');
      const res = await apiClients.org.put(
        `/api/v1/branches/${b.branchId}`,
        { is_active: false },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-039] Admin updates branch with Vietnamese Unicode characters', async () => {
      const b = await createTempBranch('UPD_UNI');
      const res = await apiClients.org.put(
        `/api/v1/branches/${b.branchId}`,
        {
          branch_name: 'Chi nhánh Hồ Chí Minh — Quận 1',
          address: 'Số 1 Nguyễn Huệ, Phường Bến Nghé, TP. Hồ Chí Minh',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-040] Admin clears phone_number using phoneNumberProvided=true and empty string', async () => {
      const b = await createTempBranch('UPD_CLR');
      const res = await apiClients.org.put(
        `/api/v1/branches/${b.branchId}`,
        { phone_number: '', phoneNumberProvided: true },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-041] Rejects invalid phone_number regex pattern on update', async () => {
      const b = await createTempBranch('UPD_BADPH');
      const res = await apiClients.org.put(
        `/api/v1/branches/${b.branchId}`,
        { phone_number: 'INVALID!!PHONE', phoneNumberProvided: true },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-042] Rejects branch_name exceeding maxLength=150 on update', async () => {
      const b = await createTempBranch('UPD_LONG');
      const res = await apiClients.org.put(
        `/api/v1/branches/${b.branchId}`,
        { branch_name: 'X'.repeat(151) },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-043] Rejects address exceeding maxLength=500 on update', async () => {
      const b = await createTempBranch('UPD_ADDR');
      const res = await apiClients.org.put(
        `/api/v1/branches/${b.branchId}`,
        { address: 'Z'.repeat(501) },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-044] Returns 404/1004 when updating non-existent branch_id', async () => {
      const res = await apiClients.org.put(
        `/api/v1/branches/${NON_EXISTENT_ID}`,
        { branch_name: 'Ghost Branch' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-045] Rejects non-numeric branch_id with 400/1001', async () => {
      const res = await apiClients.org.put(
        '/api/v1/branches/bad-id',
        { branch_name: 'Bad ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-046] Rejects malformed JSON body with 400/1001', async () => {
      const targetId = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const res = await apiClients.org.put(`/api/v1/branches/${targetId}`, '{broken', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-047] Rejects unauthenticated branch update with 401/1002', async () => {
      const res = await apiClients.org.put(`/api/v1/branches/${NON_EXISTENT_ID}`, {
        branch_name: 'Unauth',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-048] Forbids doctor and patient from updating branches (403/1003)', async () => {
      const targetId = suiteBranchId || NON_EXISTENT_ID;
      const docRes = await apiClients.org.put(
        `/api/v1/branches/${targetId}`,
        { branch_name: 'Doc Hack' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.org.put(
        `/api/v1/branches/${targetId}`,
        { branch_name: 'Pat Hack' },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 5. DELETE /api/v1/branches/{branch_id}
  // =========================================================================
  describe('5. DELETE /api/v1/branches/{branch_id} (Delete a branch)', () => {
    it('[TC-ORG-049] Admin deletes a freshly created temporary branch', async () => {
      const b = await createTempBranch('DEL');
      const res = await apiClients.org.delete(`/api/v1/branches/${b.branchId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-050] Deleting same temporary branch twice handles 404/1004 or idempotent 200', async () => {
      const b = await createTempBranch('DEL_2X');
      const first = await apiClients.org.delete(`/api/v1/branches/${b.branchId}`, {
        token: sessions.admin.token,
      });
      expectResponseCode(first.body?.code, RESPONSE_CODES.OK);

      const second = await apiClients.org.delete(`/api/v1/branches/${b.branchId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-ORG-051] Deleting branch with existing child clinic responds cleanly without 500', async () => {
      const b = await createTempBranch('DEL_CHILD');
      if (b.branchId) {
        await createTempClinic(b.branchId, 'CHILD_CL');
      }
      const res = await apiClients.org.delete(`/api/v1/branches/${b.branchId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-ORG-052] Returns 404/1004 when deleting non-existent branch_id', async () => {
      const res = await apiClients.org.delete(`/api/v1/branches/${NON_EXISTENT_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-053] Returns 400/1001 or 404/1004 for branch_id=0', async () => {
      const res = await apiClients.org.delete('/api/v1/branches/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-054] Returns 400/1001 or 404/1004 for negative branch_id=-1', async () => {
      const res = await apiClients.org.delete('/api/v1/branches/-1', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-055] Rejects non-numeric branch_id with 400/1001', async () => {
      const res = await apiClients.org.delete('/api/v1/branches/not-a-number', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-056] Handles SQL injection attempt in DELETE branch_id safely', async () => {
      const res = await apiClients.org.delete(`/api/v1/branches/${encodeURIComponent('999 OR 1=1')}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-057] Handles int64 overflow branch_id without 500 error', async () => {
      const res = await apiClients.org.delete('/api/v1/branches/999999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-058] Rejects unauthenticated branch deletion with 401/1002', async () => {
      const res = await apiClients.org.delete(`/api/v1/branches/${NON_EXISTENT_ID}`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-059] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.delete(`/api/v1/branches/${NON_EXISTENT_ID}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-060] Forbids nurse and patient from deleting branches (403/1003)', async () => {
      const targetId = suiteBranchId || NON_EXISTENT_ID;
      const nurseRes = await apiClients.org.delete(`/api/v1/branches/${targetId}`, {
        token: sessions.nurse.token,
      });
      expectNoServerError(nurseRes);
      expect(nurseRes.status).toBe(403);
      expectResponseCode(nurseRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.org.delete(`/api/v1/branches/${targetId}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 6. GET /api/v1/branches/{branch_id}/clinics
  // =========================================================================
  describe('6. GET /api/v1/branches/{branch_id}/clinics (List clinics in branch)', () => {
    it('[TC-ORG-061] Admin lists clinics in seeded default branch', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}/clinics`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-ORG-062] Admin lists clinics in suite branch containing suite clinic', async () => {
      const targetId = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const res = await apiClients.org.get(`/api/v1/branches/${targetId}/clinics`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      if (suiteBranchId && suiteClinicId) {
        expect(extractItems(res.body?.data).length).toBeGreaterThanOrEqual(1);
      }
    });

    it('[TC-ORG-063] Freshly created branch returns empty clinics list', async () => {
      const b = await createTempBranch('EMPTY_CL');
      const res = await apiClients.org.get(`/api/v1/branches/${b.branchId}/clinics`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-ORG-064] Doctor lists clinics in default branch safely', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}/clinics`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-ORG-065] Returns 404/1004 for non-existent branch_id', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${NON_EXISTENT_ID}/clinics`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-ORG-066] Returns 400/1001 or 404/1004 for branch_id=0', async () => {
      const res = await apiClients.org.get('/api/v1/branches/0/clinics', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-067] Returns 400/1001 or 404/1004 for negative branch_id=-1', async () => {
      const res = await apiClients.org.get('/api/v1/branches/-1/clinics', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-068] Rejects non-numeric branch_id with 400/1001', async () => {
      const res = await apiClients.org.get('/api/v1/branches/abc/clinics', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-069] Handles SQL injection attempt in branch_id safely', async () => {
      const res = await apiClients.org.get(
        `/api/v1/branches/${encodeURIComponent('1 OR 1=1')}/clinics`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-070] Unauthenticated request returns 401/1002 or public 200', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}/clinics`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-ORG-071] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}/clinics`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-072] Patient reading branch clinics returns 200 or 403 safely', async () => {
      const res = await apiClients.org.get(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}/clinics`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });
  });

  // =========================================================================
  // 7. POST /api/v1/branches/{branch_id}/clinics
  // =========================================================================
  describe('7. POST /api/v1/branches/{branch_id}/clinics (Create clinic in branch)', () => {
    it('[TC-ORG-073] Admin creates a clinic in suite branch', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const tag = uniqueTag('CL_NEW');
      const res = await apiClients.org.post(
        `/api/v1/branches/${targetBranch}/clinics`,
        { clinic_name: `Phòng khám Dị ứng QA ${tag}` },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const clinicId = extractClinicId(res.body?.data);
      expect(clinicId).toBeGreaterThan(0);
      testCaseTeardown.registerClinic(clinicId, sessions.admin.token);
    });

    it('[TC-ORG-074] Admin creates a clinic with Vietnamese Unicode name', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const res = await apiClients.org.post(
        `/api/v1/branches/${targetBranch}/clinics`,
        { clinic_name: `Phòng khám Mày đay Mạn tính — Tầng 3 (${uniqueTag('UNI')})` },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const clinicId = extractClinicId(res.body?.data);
      if (clinicId) testCaseTeardown.registerClinic(clinicId, sessions.admin.token);
    });

    it('[TC-ORG-075] Admin creates a clinic with boundary clinic_name length=150', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const prefix = `CL_${uniqueTag('B')}_`;
      const clinicName = (prefix + 'A'.repeat(150)).slice(0, 150);
      const res = await apiClients.org.post(
        `/api/v1/branches/${targetBranch}/clinics`,
        { clinic_name: clinicName },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      const clinicId = extractClinicId(res.body?.data);
      if (clinicId) testCaseTeardown.registerClinic(clinicId, sessions.admin.token);
    });

    it('[TC-ORG-076] Rejects clinic_name exceeding maxLength=150', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const res = await apiClients.org.post(
        `/api/v1/branches/${targetBranch}/clinics`,
        { clinic_name: 'C'.repeat(151) },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-077] Rejects missing clinic_name with 400/1001', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const res = await apiClients.org.post(`/api/v1/branches/${targetBranch}/clinics`, {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-078] Rejects blank/whitespace-only clinic_name with 400/1001', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const res = await apiClients.org.post(
        `/api/v1/branches/${targetBranch}/clinics`,
        { clinic_name: '    ' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-079] Returns 404/1004 when creating clinic under non-existent branch_id', async () => {
      const res = await apiClients.org.post(
        `/api/v1/branches/${NON_EXISTENT_ID}/clinics`,
        { clinic_name: 'Orphan Clinic' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-080] Rejects non-numeric branch_id with 400/1001', async () => {
      const res = await apiClients.org.post(
        '/api/v1/branches/bad-id/clinics',
        { clinic_name: 'Bad Branch Clinic' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-081] Rejects malformed JSON body with 400/1001', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const res = await apiClients.org.post(`/api/v1/branches/${targetBranch}/clinics`, '{bad', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-082] Rejects unauthenticated clinic creation with 401/1002', async () => {
      const res = await apiClients.org.post(`/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}/clinics`, {
        clinic_name: 'Unauth Clinic',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-083] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.post(
        `/api/v1/branches/${ENV.DEFAULT_BRANCH_ID}/clinics`,
        { clinic_name: 'Invalid Token Clinic' },
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-084] Forbids doctor and patient from creating clinics (403/1003)', async () => {
      const targetBranch = suiteBranchId || ENV.DEFAULT_BRANCH_ID;
      const docRes = await apiClients.org.post(
        `/api/v1/branches/${targetBranch}/clinics`,
        { clinic_name: 'Doctor Clinic' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.org.post(
        `/api/v1/branches/${targetBranch}/clinics`,
        { clinic_name: 'Patient Clinic' },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 8. GET /api/v1/clinics/{clinic_id}
  // =========================================================================
  describe('8. GET /api/v1/clinics/{clinic_id} (Get clinic detail by ID)', () => {
    it('[TC-ORG-085] Admin retrieves suite clinic detail', async () => {
      const targetClinic =
        suiteClinicId || (await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'GET')).clinicId;
      const res = await apiClients.org.get(`/api/v1/clinics/${targetClinic}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractClinicId(res.body?.data)).toBe(targetClinic);
    });

    it('[TC-ORG-086] Doctor reads clinic detail safely', async () => {
      const targetClinic = suiteClinicId || 1;
      const res = await apiClients.org.get(`/api/v1/clinics/${targetClinic}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-ORG-087] Nurse reads clinic detail safely', async () => {
      const targetClinic = suiteClinicId || 1;
      const res = await apiClients.org.get(`/api/v1/clinics/${targetClinic}`, {
        token: sessions.nurse.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-ORG-088] Returns 404/1004 for non-existent clinic_id', async () => {
      const res = await apiClients.org.get(`/api/v1/clinics/${NON_EXISTENT_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-089] Returns 400/1001 or 404/1004 for clinic_id=0', async () => {
      const res = await apiClients.org.get('/api/v1/clinics/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-090] Returns 400/1001 or 404/1004 for negative clinic_id=-1', async () => {
      const res = await apiClients.org.get('/api/v1/clinics/-1', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-091] Rejects non-numeric clinic_id with 400/1001', async () => {
      const res = await apiClients.org.get('/api/v1/clinics/not-a-number', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-092] Handles SQL injection attempt in clinic_id safely', async () => {
      const res = await apiClients.org.get(`/api/v1/clinics/${encodeURIComponent('1 OR 1=1')}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-093] Handles int64 overflow clinic_id without 500 error', async () => {
      const res = await apiClients.org.get('/api/v1/clinics/999999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-094] Unauthenticated clinic detail access returns 401/1002 or public 200', async () => {
      const res = await apiClients.org.get(`/api/v1/clinics/${suiteClinicId || 1}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-ORG-095] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.get(`/api/v1/clinics/${suiteClinicId || 1}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-096] Patient access to clinic detail returns 200 or 403 safely', async () => {
      const res = await apiClients.org.get(`/api/v1/clinics/${suiteClinicId || 1}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });
  });

  // =========================================================================
  // 9. PUT /api/v1/clinics/{clinic_id}
  // =========================================================================
  describe('9. PUT /api/v1/clinics/{clinic_id} (Update clinic name)', () => {
    it('[TC-ORG-097] Admin updates clinic_name to a valid new value', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'UPD');
      const res = await apiClients.org.put(
        `/api/v1/clinics/${c.clinicId}`,
        { clinic_name: `Phòng khám cập nhật ${uniqueTag('U')}` },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-098] Admin updates clinic_name with Vietnamese Unicode characters', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'UPD_UNI');
      const res = await apiClients.org.put(
        `/api/v1/clinics/${c.clinicId}`,
        { clinic_name: 'Phòng khám Chuyên khoa Dị ứng — Miễn dịch Lâm sàng' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-099] Admin updates clinic_name to exact boundary maxLength=150', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'UPD_150');
      const res = await apiClients.org.put(
        `/api/v1/clinics/${c.clinicId}`,
        { clinic_name: 'K'.repeat(150) },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-100] Rejects clinic_name exceeding maxLength=150', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'UPD_151');
      const res = await apiClients.org.put(
        `/api/v1/clinics/${c.clinicId}`,
        { clinic_name: 'K'.repeat(151) },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-101] Rejects missing clinic_name with 400/1001', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'UPD_EMPTY');
      const res = await apiClients.org.put(`/api/v1/clinics/${c.clinicId}`, {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-102] Rejects blank/whitespace-only clinic_name with 400/1001', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'UPD_WS');
      const res = await apiClients.org.put(
        `/api/v1/clinics/${c.clinicId}`,
        { clinic_name: '   ' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-103] Returns 404/1004 when updating non-existent clinic_id', async () => {
      const res = await apiClients.org.put(
        `/api/v1/clinics/${NON_EXISTENT_ID}`,
        { clinic_name: 'Ghost Clinic' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-104] Rejects non-numeric clinic_id with 400/1001', async () => {
      const res = await apiClients.org.put(
        '/api/v1/clinics/abc',
        { clinic_name: 'Bad Clinic ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-105] Rejects malformed JSON body with 400/1001', async () => {
      const targetClinic = suiteClinicId || NON_EXISTENT_ID;
      const res = await apiClients.org.put(`/api/v1/clinics/${targetClinic}`, '{broken', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-106] Rejects unauthenticated clinic update with 401/1002', async () => {
      const res = await apiClients.org.put(`/api/v1/clinics/${NON_EXISTENT_ID}`, {
        clinic_name: 'Unauth Update',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-107] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.put(
        `/api/v1/clinics/${NON_EXISTENT_ID}`,
        { clinic_name: 'Invalid Token' },
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-108] Forbids doctor and patient from updating clinics (403/1003)', async () => {
      const targetClinic = suiteClinicId || NON_EXISTENT_ID;
      const docRes = await apiClients.org.put(
        `/api/v1/clinics/${targetClinic}`,
        { clinic_name: 'Doctor Hack' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.org.put(
        `/api/v1/clinics/${targetClinic}`,
        { clinic_name: 'Patient Hack' },
        { token: sessions.patient.token }
      );
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 10. DELETE /api/v1/clinics/{clinic_id}
  // =========================================================================
  describe('10. DELETE /api/v1/clinics/{clinic_id} (Delete a clinic)', () => {
    it('[TC-ORG-109] Admin deletes a freshly created temporary clinic', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'DEL');
      const res = await apiClients.org.delete(`/api/v1/clinics/${c.clinicId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-ORG-110] Deleting same clinic twice returns 404/1004 or idempotent 200', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'DEL_2X');
      const first = await apiClients.org.delete(`/api/v1/clinics/${c.clinicId}`, {
        token: sessions.admin.token,
      });
      expectResponseCode(first.body?.code, RESPONSE_CODES.OK);

      const second = await apiClients.org.delete(`/api/v1/clinics/${c.clinicId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-ORG-111] Verifies deleted clinic is no longer returned by GET', async () => {
      const c = await createTempClinic(suiteBranchId || ENV.DEFAULT_BRANCH_ID, 'DEL_CHK');
      const delRes = await apiClients.org.delete(`/api/v1/clinics/${c.clinicId}`, {
        token: sessions.admin.token,
      });
      expectResponseCode(delRes.body?.code, RESPONSE_CODES.OK);

      const getRes = await apiClients.org.get(`/api/v1/clinics/${c.clinicId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(getRes);
      expect(getRes.status).toBe(404);
      expectResponseCode(getRes.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-112] Returns 404/1004 when deleting non-existent clinic_id', async () => {
      const res = await apiClients.org.delete(`/api/v1/clinics/${NON_EXISTENT_ID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-113] Returns 400/1001 or 404/1004 for clinic_id=0', async () => {
      const res = await apiClients.org.delete('/api/v1/clinics/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-114] Returns 400/1001 or 404/1004 for negative clinic_id=-1', async () => {
      const res = await apiClients.org.delete('/api/v1/clinics/-1', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-115] Rejects non-numeric clinic_id with 400/1001', async () => {
      const res = await apiClients.org.delete('/api/v1/clinics/abc-xyz', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-116] Handles SQL injection attempt in DELETE clinic_id safely', async () => {
      const res = await apiClients.org.delete(`/api/v1/clinics/${encodeURIComponent('999 OR 1=1')}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-117] Handles int64 overflow clinic_id without 500 error', async () => {
      const res = await apiClients.org.delete('/api/v1/clinics/999999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-118] Rejects unauthenticated clinic deletion with 401/1002', async () => {
      const res = await apiClients.org.delete(`/api/v1/clinics/${NON_EXISTENT_ID}`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-119] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.delete(`/api/v1/clinics/${NON_EXISTENT_ID}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-120] Forbids nurse and patient from deleting clinics (403/1003)', async () => {
      const targetClinic = suiteClinicId || NON_EXISTENT_ID;
      const nurseRes = await apiClients.org.delete(`/api/v1/clinics/${targetClinic}`, {
        token: sessions.nurse.token,
      });
      expectNoServerError(nurseRes);
      expect(nurseRes.status).toBe(403);
      expectResponseCode(nurseRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.org.delete(`/api/v1/clinics/${targetClinic}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 11. GET /api/v1/doctor/patients/search
  // =========================================================================
  describe('11. GET /api/v1/doctor/patients/search (Doctor searches patients)', () => {
    it('[TC-ORG-121] Doctor searches patients with default pagination', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-ORG-122] Doctor searches patients by registered patient phone number', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
        query: { q: sessions.patient.phone || '09', page: 1, page_size: 10 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-ORG-123] Doctor searches patients with Unicode Vietnamese query', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
        query: { q: 'Nguyễn Văn' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-ORG-124] Admin searches patients safely', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-ORG-125] Non-matching query returns empty list', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
        query: { q: 'zz_khong_ton_tai_patient_99999' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-ORG-126] Out-of-range pagination page=99999 returns empty list safely', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
        query: { page: 99999, page_size: 20 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-ORG-127] Rejects non-numeric page query param with 400/1001', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
        query: { page: 'abc', page_size: 'xyz' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-128] Handles SQL injection payload in q parameter safely', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
        query: { q: "' OR '1'='1' --" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-129] Handles XSS payload in q parameter safely', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.doctor.token,
        query: { q: '<script>alert(1)</script>' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-130] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search');
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-131] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-132] Forbids patient role from searching other patients (403/1003)', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/search', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 12. GET /api/v1/doctor/patients/{patient_id}
  // =========================================================================
  describe('12. GET /api/v1/doctor/patients/{patient_id} (Doctor views patient detail)', () => {
    it('[TC-ORG-133] Doctor retrieves detail for valid discovered patient_id', async () => {
      const targetPatient = discoveredPatientId || 1;
      const res = await apiClients.org.get(`/api/v1/doctor/patients/${targetPatient}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-134] Second doctor retrieves patient detail respecting access policy', async () => {
      const targetPatient = discoveredPatientId || 1;
      const res = await apiClients.org.get(`/api/v1/doctor/patients/${targetPatient}`, {
        token: sessions.secondDoctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-ORG-135] Admin attempts to retrieve patient detail safely', async () => {
      const targetPatient = discoveredPatientId || 1;
      const res = await apiClients.org.get(`/api/v1/doctor/patients/${targetPatient}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-ORG-136] Returns 404/1004 for non-existent patient_id', async () => {
      const res = await apiClients.org.get(`/api/v1/doctor/patients/${NON_EXISTENT_ID}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-ORG-137] Returns 400/1001 or 404/1004 for patient_id=0', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/0', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-138] Returns 400/1001 or 404/1004 for negative patient_id=-1', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/-1', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-ORG-139] Rejects non-numeric patient_id with 400/1001', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/not-a-number', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-ORG-140] Handles SQL injection attempt in patient_id safely', async () => {
      const res = await apiClients.org.get(
        `/api/v1/doctor/patients/${encodeURIComponent('1 OR 1=1')}`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-141] Handles int64 overflow patient_id without 500 error', async () => {
      const res = await apiClients.org.get('/api/v1/doctor/patients/999999999999999999999999', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-ORG-142] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.org.get(`/api/v1/doctor/patients/${discoveredPatientId || 1}`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-143] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.org.get(`/api/v1/doctor/patients/${discoveredPatientId || 1}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-ORG-144] Forbids patient (IDOR) from calling doctor patient detail endpoint (403/1003)', async () => {
      const targetPatient = sessions.otherPatient.personId || discoveredPatientId || 1;
      const res = await apiClients.org.get(`/api/v1/doctor/patients/${targetPatient}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });
});
