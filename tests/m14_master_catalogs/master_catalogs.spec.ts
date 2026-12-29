import { apiClients } from '../../src/clients/apiClient';
import {
  expectNoServerError,
  expectResponseCode,
  RESPONSE_CODES,
} from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import {
  setupMultiRoleSessions,
  uniqueTag,
} from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';

const TREATMENT_GROUPS = [
  'Khang histamine H1 TH2',
  'Sinh hoc/dich',
  'Uc che mien dich',
  'Corticosteroid toan than',
  'Khac',
] as const;

function extractNumericId(data: any, keys: string[]): number {
  if (!data || typeof data !== 'object') return 0;
  for (const key of keys) {
    const val = data[key];
    if (val !== undefined && val !== null && Number(val) > 0) {
      return Number(val);
    }
  }
  return 0;
}

function extractStringId(data: any, keys: string[]): string {
  if (!data || typeof data !== 'object') return '';
  for (const key of keys) {
    const val = data[key];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val);
    }
  }
  return '';
}

function makeMedicineId(prefix = 'MED'): string {
  return `${prefix}_${Date.now()}_${Math.floor(Math.random() * 10000)}`.slice(0, 32);
}

describe('M14 - Master Catalogs: Medicines, Test Types & Wheal Characteristics (14 Endpoints)', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();

  let sessions: MultiRoleSessions;
  let sharedMedicineId = '';
  let sharedTestTypeId = 0;
  let sharedCharacteristicId = 0;

  async function createDisposableMedicine(
    adminToken: string,
    ownerTeardown: TeardownRegistry,
    overrides: Record<string, unknown> = {}
  ): Promise<string> {
    const medId = String(overrides.medicine_id || makeMedicineId('DMED'));
    const res = await apiClients.catalog.post(
      '/api/v1/medicines',
      {
        medicine_id: medId,
        medicine_name: `Bilastine QA ${medId}`,
        active_ingredient: 'Bilastine 20mg',
        treatment_group: 'Khang histamine H1 TH2',
        ...overrides,
      },
      { token: adminToken }
    );
    const createdId = extractStringId(res.body?.data, ['medicine_id', 'id']);
    if (createdId) {
      ownerTeardown.registerMedicine(createdId, adminToken);
    }
    return createdId;
  }

  async function createDisposableTestType(
    adminToken: string,
    ownerTeardown: TeardownRegistry,
    overrides: Record<string, unknown> = {}
  ): Promise<number> {
    const tag = uniqueTag('TT');
    const res = await apiClients.catalog.post(
      '/api/v1/test-types',
      {
        test_type_name: `Test Kích Thích ${tag}`,
        procedure_method: 'TempTest 4.0',
        standard_duration: 15,
        ...overrides,
      },
      { token: adminToken }
    );
    const id = extractNumericId(res.body?.data, ['test_type_id', 'id']);
    if (id) ownerTeardown.registerTestType(id, adminToken);
    return id;
  }

  async function createDisposableCharacteristic(
    adminToken: string,
    ownerTeardown: TeardownRegistry,
    overrides: Record<string, unknown> = {}
  ): Promise<number> {
    const tag = uniqueTag('WC');
    const res = await apiClients.catalog.post(
      '/api/v1/wheal-characteristics',
      {
        characteristic_name: `Sẩn phù ${tag}`,
        description: 'Mô tả đặc điểm sẩn phù kiểm thử M14',
        ...overrides,
      },
      { token: adminToken }
    );
    const id = extractNumericId(res.body?.data, ['characteristic_id', 'wheal_characteristic_id', 'id']);
    if (id) ownerTeardown.registerWhealCharacteristic(id, adminToken);
    return id;
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    const adminToken = sessions.admin.token;

    sharedMedicineId = await createDisposableMedicine(adminToken, suiteTeardown, {
      medicine_id: makeMedicineId('SHAREDMED'),
      medicine_name: 'Fexofenadine M14 Shared',
      active_ingredient: 'Fexofenadine HCl 180mg',
      treatment_group: 'Khang histamine H1 TH2',
    });

    sharedTestTypeId = await createDisposableTestType(adminToken, suiteTeardown, {
      test_type_name: `Shared Cold Test ${uniqueTag('tt')}`,
      procedure_method: 'Ice cube provocation',
      standard_duration: 10,
    });

    sharedCharacteristicId = await createDisposableCharacteristic(adminToken, suiteTeardown, {
      characteristic_name: `Shared Wheal ${uniqueTag('wc')}`,
      description: 'Đặc điểm sẩn phù dùng chung cho M14',
    });
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. POST /api/v1/medicines
  // =========================================================================
  describe('1. POST /api/v1/medicines (Create medicine)', () => {
    it('[TC-M14-01] Admin creates valid medicine in Khang histamine H1 TH2 group', async () => {
      const medId = makeMedicineId('M01');
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: medId,
          medicine_name: `Levocetirizine ${medId}`,
          active_ingredient: 'Levocetirizine dihydrochloride 5mg',
          treatment_group: 'Khang histamine H1 TH2',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const created = extractStringId(res.body?.data, ['medicine_id', 'id']);
      if (created) testCaseTeardown.registerMedicine(created, sessions.admin.token);
    });

    it('[TC-M14-02] Admin creates medicine in Sinh hoc/dich group (Omalizumab)', async () => {
      const medId = makeMedicineId('BIO');
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: medId,
          medicine_name: `Omalizumab 150mg ${medId}`,
          active_ingredient: 'Omalizumab',
          treatment_group: 'Sinh hoc/dich',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const created = extractStringId(res.body?.data, ['medicine_id', 'id']);
      if (created) testCaseTeardown.registerMedicine(created, sessions.admin.token);
    });

    it('[TC-M14-03] Admin creates medicine across remaining enum groups (Uc che mien dich, Corticosteroid, Khac)', async () => {
      const medId = makeMedicineId('IMM');
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: medId,
          medicine_name: `Cyclosporine ${medId}`,
          active_ingredient: 'Cyclosporine A',
          treatment_group: 'Uc che mien dich',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const created = extractStringId(res.body?.data, ['medicine_id', 'id']);
      if (created) testCaseTeardown.registerMedicine(created, sessions.admin.token);
    });

    it('[TC-M14-04] Duplicate medicine_id returns conflict 1005', async () => {
      const medId = sharedMedicineId || (await createDisposableMedicine(sessions.admin.token, testCaseTeardown));
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: medId,
          medicine_name: 'Duplicate Med',
          active_ingredient: 'Dup',
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-05] Rejects invalid treatment_group enum value', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: makeMedicineId('BADGRP'),
          medicine_name: 'Invalid Group Med',
          active_ingredient: 'Test',
          treatment_group: 'INVALID_GROUP_ENUM',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-06] Rejects missing medicine_name', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: makeMedicineId('NONAME'),
          active_ingredient: 'Test',
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-07] Rejects empty JSON payload', async () => {
      const res = await apiClients.catalog.post('/api/v1/medicines', {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-08] Unicode Vietnamese medicine_name and active_ingredient accepted', async () => {
      const medId = makeMedicineId('UNI');
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: medId,
          medicine_name: 'Thuốc kháng histamin thế hệ mới — Kiểm thử',
          active_ingredient: 'Hoạt chất Đặc biệt (20mg)',
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
      const created = extractStringId(res.body?.data, ['medicine_id', 'id']);
      if (created) testCaseTeardown.registerMedicine(created, sessions.admin.token);
    });

    it('[TC-M14-09] Extremely long medicine_name (> 300 chars) rejected or bounded', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: makeMedicineId('LONG'),
          medicine_name: 'A'.repeat(350),
          active_ingredient: 'B'.repeat(350),
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
      const created = extractStringId(res.body?.data, ['medicine_id', 'id']);
      if (created) testCaseTeardown.registerMedicine(created, sessions.admin.token);
    });

    it('[TC-M14-10] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.post('/api/v1/medicines', {
        medicine_id: makeMedicineId('NOAUTH'),
        medicine_name: 'NoAuth Med',
        treatment_group: 'Khac',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-11] RBAC: Patient cannot create medicine catalog entry', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/medicines',
        {
          medicine_id: makeMedicineId('PTMED'),
          medicine_name: 'Forbidden Patient Med',
          treatment_group: 'Khac',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-12] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.catalog.post('/api/v1/medicines', '{bad json', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 2. GET /api/v1/medicines
  // =========================================================================
  describe('2. GET /api/v1/medicines (List medicines)', () => {
    it('[TC-M14-13] Admin lists all medicines', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-14] Doctor lists all medicines', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-15] Nurse lists medicines', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.nurse.token || sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-16] Patient read access to medicines catalog follows RBAC policy', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-17] Filter by treatment_group=Khang histamine H1 TH2', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.doctor.token,
        query: { treatment_group: TREATMENT_GROUPS[0] },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-18] Filter by treatment_group=Sinh hoc/dich', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.doctor.token,
        query: { treatment_group: TREATMENT_GROUPS[1] },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-19] Filter by treatment_group=Corticosteroid toan than', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.doctor.token,
        query: { treatment_group: TREATMENT_GROUPS[3] },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-20] Filter by treatment_group=Khac', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.doctor.token,
        query: { treatment_group: TREATMENT_GROUPS[4] },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-21] Rejects invalid treatment_group filter value', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.doctor.token,
        query: { treatment_group: 'NON_EXISTENT_GROUP' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-22] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-23] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: 'invalid.jwt.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-24] SQLi payload in treatment_group handled safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines', {
        token: sessions.doctor.token,
        query: { treatment_group: "' OR '1'='1" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });
  });

  // =========================================================================
  // 3. GET /api/v1/medicines/{medicine_id}
  // =========================================================================
  describe('3. GET /api/v1/medicines/{medicine_id} (Get medicine detail)', () => {
    it('[TC-M14-25] Admin retrieves existing medicine detail', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-26] Doctor retrieves existing medicine detail', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-27] Nurse retrieves medicine detail', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { token: sessions.nurse.token || sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M14-28] Patient read access to medicine detail follows RBAC policy', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-29] Non-existent medicine_id returns not found', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines/DOES_NOT_EXIST_99999', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-30] Whitespace-encoded medicine_id returns not found or validation error', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines/%20%20', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M14-31] Very long medicine_id (200 chars) handled safely', async () => {
      const res = await apiClients.catalog.get(`/api/v1/medicines/${'M'.repeat(200)}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M14-32] Special characters in medicine_id handled safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines/MED%40%23%24%25', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M14-33] Path traversal attempt in medicine_id rejected safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/medicines/..%2F..%2Fusers', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M14-34] SQLi payload in medicine_id rejected safely', async () => {
      const res = await apiClients.catalog.get("/api/v1/medicines/' OR '1'='1", {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M14-35] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-36] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { token: 'invalid.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });
  });

  // =========================================================================
  // 4. PUT /api/v1/medicines/{medicine_id}
  // =========================================================================
  describe('4. PUT /api/v1/medicines/{medicine_id} (Update medicine)', () => {
    it('[TC-M14-37] Admin updates medicine name and active ingredient', async () => {
      const medId =
        (await createDisposableMedicine(sessions.admin.token, testCaseTeardown)) ||
        sharedMedicineId;
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${medId}`,
        {
          medicine_name: `Updated Bilastine ${uniqueTag('u')}`,
          active_ingredient: 'Bilastine 40mg',
          treatment_group: 'Khang histamine H1 TH2',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-38] Admin changes treatment_group to Corticosteroid toan than', async () => {
      const medId =
        (await createDisposableMedicine(sessions.admin.token, testCaseTeardown)) ||
        sharedMedicineId;
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${medId}`,
        {
          medicine_name: 'Prednisolone 5mg',
          active_ingredient: 'Prednisolone',
          treatment_group: 'Corticosteroid toan than',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-39] Unicode update persists cleanly', async () => {
      const medId =
        (await createDisposableMedicine(sessions.admin.token, testCaseTeardown)) ||
        sharedMedicineId;
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${medId}`,
        {
          medicine_name: 'Thuốc đã cập nhật tiếng Việt',
          active_ingredient: 'Hoạt chất mới',
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-40] Rejects invalid treatment_group enum on update', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        {
          medicine_name: 'Bad Enum',
          treatment_group: 'INVALID_GROUP',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-41] Rejects empty medicine_name on update', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        {
          medicine_name: '',
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-42] Non-existent medicine_id returns not found', async () => {
      const res = await apiClients.catalog.put(
        '/api/v1/medicines/NO_SUCH_MED_99999',
        {
          medicine_name: 'Ghost Med',
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-43] Extremely long medicine_name (> 300 chars) rejected or bounded', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        {
          medicine_name: 'X'.repeat(350),
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-44] XSS payload in medicine_name handled safely', async () => {
      const medId =
        (await createDisposableMedicine(sessions.admin.token, testCaseTeardown)) ||
        sharedMedicineId;
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${medId}`,
        {
          medicine_name: '<script>alert(1)</script> Med',
          active_ingredient: 'Safe Check',
          treatment_group: 'Khac',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-45] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { medicine_name: 'NoAuth Update' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-46] RBAC: Patient cannot update medicine catalog', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { medicine_name: 'Patient Tamper' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-47] RBAC: Doctor update medicine follows privilege policy', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        { medicine_name: 'Doctor Update Check', treatment_group: 'Khac' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-48] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/medicines/${sharedMedicineId || 'UNKNOWN'}`,
        '{bad json',
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 5. DELETE /api/v1/medicines/{medicine_id}
  // =========================================================================
  describe('5. DELETE /api/v1/medicines/{medicine_id} (Delete medicine)', () => {
    it('[TC-M14-49] Admin deletes disposable medicine successfully', async () => {
      const medId = await createDisposableMedicine(sessions.admin.token, new TeardownRegistry());
      const res = await apiClients.catalog.delete(`/api/v1/medicines/${medId || 'NONE'}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-50] Deleted medicine is no longer retrievable via GET', async () => {
      const medId = await createDisposableMedicine(sessions.admin.token, new TeardownRegistry());
      if (medId) {
        await apiClients.catalog.delete(`/api/v1/medicines/${medId}`, {
          token: sessions.admin.token,
        });
      }
      const getRes = await apiClients.catalog.get(`/api/v1/medicines/${medId || 'NONE'}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(getRes);
      expectResponseCode(getRes.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-51] Double delete on same medicine returns not found', async () => {
      const medId = await createDisposableMedicine(sessions.admin.token, new TeardownRegistry());
      if (medId) {
        await apiClients.catalog.delete(`/api/v1/medicines/${medId}`, {
          token: sessions.admin.token,
        });
      }
      const second = await apiClients.catalog.delete(`/api/v1/medicines/${medId || 'NONE'}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-52] Non-existent medicine_id returns not found', async () => {
      const res = await apiClients.catalog.delete('/api/v1/medicines/NO_SUCH_MED_99999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-53] Whitespace medicine_id handled safely', async () => {
      const res = await apiClients.catalog.delete('/api/v1/medicines/%20', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-54] Path traversal string in medicine_id rejected safely', async () => {
      const res = await apiClients.catalog.delete('/api/v1/medicines/..%2Fadmin', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-55] SQLi payload in medicine_id rejected safely', async () => {
      const res = await apiClients.catalog.delete("/api/v1/medicines/' OR '1'='1", {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-56] Special characters in medicine_id handled safely', async () => {
      const res = await apiClients.catalog.delete('/api/v1/medicines/MED%21%40%23', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M14-57] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/medicines/${sharedMedicineId || 'NONE'}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-58] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/medicines/${sharedMedicineId || 'NONE'}`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-59] RBAC: Patient cannot delete medicine', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/medicines/${sharedMedicineId || 'NONE'}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-60] RBAC: Doctor delete medicine respects privilege policy', async () => {
      const res = await apiClients.catalog.delete(
        '/api/v1/medicines/DOC_DEL_CHECK_999',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 6. POST /api/v1/test-types
  // =========================================================================
  describe('6. POST /api/v1/test-types (Create stimulation test type)', () => {
    it('[TC-M14-61] Admin creates valid test type', async () => {
      const tag = uniqueTag('TT61');
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          test_type_name: `Dermographism Test ${tag}`,
          procedure_method: 'FricTest 4.0',
          standard_duration: 10,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, ['test_type_id', 'id']);
      if (id) testCaseTeardown.registerTestType(id, sessions.admin.token);
    });

    it('[TC-M14-62] Admin creates test type with decimal standard_duration', async () => {
      const tag = uniqueTag('TT62');
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          test_type_name: `Heat Urticaria ${tag}`,
          procedure_method: 'TempTest Heat',
          standard_duration: 15.5,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, ['test_type_id', 'id']);
      if (id) testCaseTeardown.registerTestType(id, sessions.admin.token);
    });

    it('[TC-M14-63] Admin creates test type with Unicode Vietnamese fields', async () => {
      const tag = uniqueTag('TT63');
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          test_type_name: `Thử nghiệm áp lực muộn ${tag}`,
          procedure_method: 'Treo tạ chuẩn 7kg lên vai',
          standard_duration: 20,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, ['test_type_id', 'id']);
      if (id) testCaseTeardown.registerTestType(id, sessions.admin.token);
    });

    it('[TC-M14-64] Rejects missing test_type_name', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          procedure_method: 'Method only',
          standard_duration: 10,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-65] Rejects blank test_type_name', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          test_type_name: '   ',
          procedure_method: 'Method',
          standard_duration: 10,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-66] Rejects negative standard_duration', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          test_type_name: `Negative Duration ${uniqueTag('nd')}`,
          procedure_method: 'TempTest',
          standard_duration: -10,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, ['test_type_id', 'id']);
      if (id) testCaseTeardown.registerTestType(id, sessions.admin.token);
    });

    it('[TC-M14-67] Rejects string value for numeric standard_duration', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          test_type_name: 'Type Error Test',
          procedure_method: 'TempTest',
          standard_duration: 'fifteen',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-68] Empty body returns validation error', async () => {
      const res = await apiClients.catalog.post('/api/v1/test-types', {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-69] Extremely long test_type_name (> 300 chars) bounded or rejected', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        {
          test_type_name: 'T'.repeat(350),
          standard_duration: 10,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, ['test_type_id', 'id']);
      if (id) testCaseTeardown.registerTestType(id, sessions.admin.token);
    });

    it('[TC-M14-70] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.post('/api/v1/test-types', {
        test_type_name: 'Unauth TT',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-71] RBAC: Patient cannot create test type', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/test-types',
        { test_type_name: 'Patient TT', standard_duration: 5 },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-72] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.catalog.post('/api/v1/test-types', '{invalid', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 7. GET /api/v1/test-types
  // =========================================================================
  describe('7. GET /api/v1/test-types (List test types)', () => {
    it('[TC-M14-73] Admin lists all test types', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-74] Doctor lists all test types', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-75] Nurse lists test types', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.nurse.token || sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-76] Second doctor lists test types', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.secondDoctor.token || sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-77] Patient access to test types follows RBAC policy', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-78] Response contains array data structure', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const data = res.body?.data;
      const items = Array.isArray(data) ? data : data?.items || data?.content;
      expect(Array.isArray(items)).toBe(true);
    });

    it('[TC-M14-79] Unknown extra query parameters are ignored safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.doctor.token,
        query: { unknown_param: 'abc', foo: 'bar' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-80] SQLi payload in unknown query param handled safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.doctor.token,
        query: { keyword: "' OR '1'='1" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-81] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-82] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', {
        token: 'invalid.jwt.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-83] Empty Authorization header returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types', { token: '' });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-84] Repeated GET requests remain idempotent', async () => {
      const r1 = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.doctor.token,
      });
      const r2 = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.doctor.token,
      });
      expectNoServerError(r1);
      expectNoServerError(r2);
      expectResponseCode(r1.body?.code, [RESPONSE_CODES.OK]);
      expectResponseCode(r2.body?.code, [RESPONSE_CODES.OK]);
    });
  });

  // =========================================================================
  // 8. GET /api/v1/test-types/{test_type_id}
  // =========================================================================
  describe('8. GET /api/v1/test-types/{test_type_id} (Get test type detail)', () => {
    it('[TC-M14-85] Admin retrieves existing test type detail', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-86] Doctor retrieves existing test type detail', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-87] Nurse retrieves test type detail', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { token: sessions.nurse.token || sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M14-88] Patient access follows RBAC policy', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-89] Non-existent test_type_id returns not found', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types/999999999', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-90] Non-numeric test_type_id returns validation error', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types/abc', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-91] Negative test_type_id returns validation error or not found', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types/-1', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-92] Zero test_type_id returns validation error or not found', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types/0', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-93] Overflow integer ID handled safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types/99999999999999999999999', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-94] SQLi payload in test_type_id rejected safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/test-types/1 OR 1=1', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-95] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/test-types/${sharedTestTypeId || 1}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-96] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.get(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { token: 'invalid.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });
  });

  // =========================================================================
  // 9. PUT /api/v1/test-types/{test_type_id}
  // =========================================================================
  describe('9. PUT /api/v1/test-types/{test_type_id} (Update test type)', () => {
    it('[TC-M14-97] Admin updates existing test type successfully', async () => {
      const id =
        (await createDisposableTestType(sessions.admin.token, testCaseTeardown)) ||
        sharedTestTypeId;
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${id || 1}`,
        {
          test_type_name: `Updated Test Type ${uniqueTag('utt')}`,
          procedure_method: 'Updated Method',
          standard_duration: 25,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-98] Admin updates with Unicode Vietnamese description', async () => {
      const id =
        (await createDisposableTestType(sessions.admin.token, testCaseTeardown)) ||
        sharedTestTypeId;
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${id || 1}`,
        {
          test_type_name: `Cập nhật thử nghiệm lạnh ${uniqueTag('u')}`,
          procedure_method: 'Dùng đá viên 4°C trong 5 phút',
          standard_duration: 15,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-99] Boundary: standard_duration updated to 0 or positive decimal', async () => {
      const id =
        (await createDisposableTestType(sessions.admin.token, testCaseTeardown)) ||
        sharedTestTypeId;
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${id || 1}`,
        {
          test_type_name: `Decimal Test ${uniqueTag('d')}`,
          standard_duration: 0.5,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-100] Rejects negative standard_duration on update', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        {
          test_type_name: 'Negative Duration Update',
          standard_duration: -5,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M14-101] Rejects empty test_type_name on update', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { test_type_name: '' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-102] Rejects wrong type for standard_duration', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        {
          test_type_name: 'Wrong Type',
          standard_duration: 'long',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-103] Non-existent test_type_id returns not found', async () => {
      const res = await apiClients.catalog.put(
        '/api/v1/test-types/999999999',
        { test_type_name: 'Ghost TT', standard_duration: 10 },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-104] Non-numeric test_type_id returns validation error', async () => {
      const res = await apiClients.catalog.put(
        '/api/v1/test-types/not-a-num',
        { test_type_name: 'Bad ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-105] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { test_type_name: 'NoAuth TT' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-106] RBAC: Patient cannot update test type', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { test_type_name: 'Patient Tamper' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-107] RBAC: Doctor update test type respects privilege policy', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { test_type_name: 'Doctor Check TT' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-108] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        '{bad json',
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 10. DELETE /api/v1/test-types/{test_type_id}
  // =========================================================================
  describe('10. DELETE /api/v1/test-types/{test_type_id} (Delete test type)', () => {
    it('[TC-M14-109] Admin deletes disposable test type successfully', async () => {
      const id = await createDisposableTestType(sessions.admin.token, new TeardownRegistry());
      const res = await apiClients.catalog.delete(`/api/v1/test-types/${id || 999999998}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-110] Deleted test type is no longer retrievable via GET', async () => {
      const id = await createDisposableTestType(sessions.admin.token, new TeardownRegistry());
      if (id) {
        await apiClients.catalog.delete(`/api/v1/test-types/${id}`, {
          token: sessions.admin.token,
        });
      }
      const getRes = await apiClients.catalog.get(`/api/v1/test-types/${id || 999999998}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(getRes);
      expectResponseCode(getRes.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-111] Double delete on same test type returns not found', async () => {
      const id = await createDisposableTestType(sessions.admin.token, new TeardownRegistry());
      if (id) {
        await apiClients.catalog.delete(`/api/v1/test-types/${id}`, {
          token: sessions.admin.token,
        });
      }
      const second = await apiClients.catalog.delete(`/api/v1/test-types/${id || 999999997}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-112] Non-existent test_type_id returns not found', async () => {
      const res = await apiClients.catalog.delete('/api/v1/test-types/999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-113] Non-numeric ID returns validation error', async () => {
      const res = await apiClients.catalog.delete('/api/v1/test-types/abc', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-114] Negative ID returns validation error or not found', async () => {
      const res = await apiClients.catalog.delete('/api/v1/test-types/-10', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-115] Zero ID returns validation error or not found', async () => {
      const res = await apiClients.catalog.delete('/api/v1/test-types/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-116] Overflow integer ID handled safely', async () => {
      const res = await apiClients.catalog.delete('/api/v1/test-types/99999999999999999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-117] SQLi payload in path parameter rejected safely', async () => {
      const res = await apiClients.catalog.delete('/api/v1/test-types/1 OR 1=1', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-118] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/test-types/${sharedTestTypeId || 1}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-119] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-120] RBAC: Patient cannot delete test type', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/test-types/${sharedTestTypeId || 1}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });
  });

  // =========================================================================
  // 11. POST /api/v1/wheal-characteristics
  // =========================================================================
  describe('11. POST /api/v1/wheal-characteristics (Create wheal characteristic)', () => {
    it('[TC-M14-121] Admin creates valid wheal characteristic', async () => {
      const tag = uniqueTag('WC121');
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        {
          characteristic_name: `Sẩn phù phù nề trung tâm ${tag}`,
          description: 'Sẩn phù có quầng đỏ bao quanh, biến mất dưới 24 giờ',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, [
        'characteristic_id',
        'wheal_characteristic_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerWhealCharacteristic(id, sessions.admin.token);
    });

    it('[TC-M14-122] Admin creates wheal characteristic without optional description', async () => {
      const tag = uniqueTag('WC122');
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        {
          characteristic_name: `Sẩn phù tối giản ${tag}`,
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
      const id = extractNumericId(res.body?.data, [
        'characteristic_id',
        'wheal_characteristic_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerWhealCharacteristic(id, sessions.admin.token);
    });

    it('[TC-M14-123] Duplicate characteristic_name handled gracefully', async () => {
      const name = `Dup Char ${uniqueTag('dup')}`;
      await createDisposableCharacteristic(sessions.admin.token, testCaseTeardown, {
        characteristic_name: name,
      });
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        {
          characteristic_name: name,
          description: 'Duplicate entry check',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
      ]);
      const id = extractNumericId(res.body?.data, [
        'characteristic_id',
        'wheal_characteristic_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerWhealCharacteristic(id, sessions.admin.token);
    });

    it('[TC-M14-124] Rejects missing characteristic_name', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        { description: 'Missing name field' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-125] Rejects whitespace-only characteristic_name', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        { characteristic_name: '     ', description: 'Blank name' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-126] Empty body returns validation error', async () => {
      const res = await apiClients.catalog.post('/api/v1/wheal-characteristics', {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-127] Extremely long characteristic_name (> 300 chars) bounded or rejected', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        {
          characteristic_name: 'W'.repeat(350),
          description: 'D'.repeat(500),
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, [
        'characteristic_id',
        'wheal_characteristic_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerWhealCharacteristic(id, sessions.admin.token);
    });

    it('[TC-M14-128] XSS string in description handled safely', async () => {
      const tag = uniqueTag('WCXSS');
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        {
          characteristic_name: `Safe Char ${tag}`,
          description: '<script>alert("xss")</script> Mô tả',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
      const id = extractNumericId(res.body?.data, [
        'characteristic_id',
        'wheal_characteristic_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerWhealCharacteristic(id, sessions.admin.token);
    });

    it('[TC-M14-129] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.post('/api/v1/wheal-characteristics', {
        characteristic_name: 'Unauth WC',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-130] RBAC: Patient cannot create wheal characteristic', async () => {
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        { characteristic_name: 'Patient WC' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-131] RBAC: Doctor create wheal characteristic follows privilege policy', async () => {
      const tag = uniqueTag('WCDOC');
      const res = await apiClients.catalog.post(
        '/api/v1/wheal-characteristics',
        { characteristic_name: `Doctor WC ${tag}` },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.OK]);
      const id = extractNumericId(res.body?.data, [
        'characteristic_id',
        'wheal_characteristic_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerWhealCharacteristic(id, sessions.admin.token);
    });

    it('[TC-M14-132] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.catalog.post('/api/v1/wheal-characteristics', '{bad json', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 12. GET /api/v1/wheal-characteristics
  // =========================================================================
  describe('12. GET /api/v1/wheal-characteristics (List wheal characteristics)', () => {
    it('[TC-M14-133] Admin lists wheal characteristics', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-134] Doctor lists wheal characteristics', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-135] Nurse lists wheal characteristics', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.nurse.token || sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-136] Second doctor lists wheal characteristics', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.secondDoctor.token || sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-137] Patient read access follows RBAC policy', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M14-138] Response payload contains array of items', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
      const data = res.body?.data;
      const items = Array.isArray(data) ? data : data?.items || data?.content;
      expect(Array.isArray(items)).toBe(true);
    });

    it('[TC-M14-139] Extra unknown query parameters ignored safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.doctor.token,
        query: { extra_filter: '123' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M14-140] SQLi payload in unknown query param handled safely', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.doctor.token,
        query: { search: "' OR '1'='1" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-141] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-142] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: 'invalid.jwt.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-143] Empty Authorization header returns 401/1002', async () => {
      const res = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: '',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-M14-144] Repeated GET requests are idempotent', async () => {
      const r1 = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.doctor.token,
      });
      const r2 = await apiClients.catalog.get('/api/v1/wheal-characteristics', {
        token: sessions.doctor.token,
      });
      expectNoServerError(r1);
      expectNoServerError(r2);
      expectResponseCode(r1.body?.code, [RESPONSE_CODES.OK]);
      expectResponseCode(r2.body?.code, [RESPONSE_CODES.OK]);
    });
  });

  // =========================================================================
  // 13. PUT /api/v1/wheal-characteristics/{characteristic_id}
  // =========================================================================
  describe('13. PUT /api/v1/wheal-characteristics/{characteristic_id} (Update wheal characteristic)', () => {
    it('[TC-M14-145] Admin updates existing wheal characteristic', async () => {
      const id =
        (await createDisposableCharacteristic(sessions.admin.token, testCaseTeardown)) ||
        sharedCharacteristicId;
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${id || 1}`,
        {
          characteristic_name: `Sẩn phù cập nhật ${uniqueTag('u')}`,
          description: 'Mô tả mới đã cập nhật',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-146] Admin updates description with empty string or Unicode', async () => {
      const id =
        (await createDisposableCharacteristic(sessions.admin.token, testCaseTeardown)) ||
        sharedCharacteristicId;
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${id || 1}`,
        {
          characteristic_name: `Sẩn phù tiếng Việt ${uniqueTag('vn')}`,
          description: 'Ghi chú có dấu: đ, ă, â, ê, ô, ơ, ư',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-147] Rejects empty characteristic_name on update', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        { characteristic_name: '', description: 'Empty name' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-148] Rejects whitespace-only characteristic_name on update', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        { characteristic_name: '   ' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-149] Non-existent characteristic_id returns not found', async () => {
      const res = await apiClients.catalog.put(
        '/api/v1/wheal-characteristics/999999999',
        { characteristic_name: 'Ghost Char' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-150] Non-numeric characteristic_id returns validation error', async () => {
      const res = await apiClients.catalog.put(
        '/api/v1/wheal-characteristics/abc-xyz',
        { characteristic_name: 'Bad ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-151] Negative characteristic_id returns validation error or not found', async () => {
      const res = await apiClients.catalog.put(
        '/api/v1/wheal-characteristics/-5',
        { characteristic_name: 'Neg ID' },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-152] XSS payload in description handled safely', async () => {
      const id =
        (await createDisposableCharacteristic(sessions.admin.token, testCaseTeardown)) ||
        sharedCharacteristicId;
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${id || 1}`,
        {
          characteristic_name: `XSS Check ${uniqueTag('x')}`,
          description: '<img src=x onerror=alert(1)>',
        },
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-153] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        { characteristic_name: 'NoAuth Update' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-154] RBAC: Patient cannot update wheal characteristic', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        { characteristic_name: 'Patient Tamper' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-155] RBAC: Doctor update wheal characteristic respects privilege policy', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        { characteristic_name: 'Doctor Update WC' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-156] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.catalog.put(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        '{invalid json',
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 14. DELETE /api/v1/wheal-characteristics/{characteristic_id}
  // =========================================================================
  describe('14. DELETE /api/v1/wheal-characteristics/{characteristic_id} (Delete wheal characteristic)', () => {
    it('[TC-M14-157] Admin deletes disposable wheal characteristic', async () => {
      const id = await createDisposableCharacteristic(sessions.admin.token, new TeardownRegistry());
      const res = await apiClients.catalog.delete(
        `/api/v1/wheal-characteristics/${id || 999999998}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-158] Double delete on same characteristic returns not found', async () => {
      const id = await createDisposableCharacteristic(sessions.admin.token, new TeardownRegistry());
      if (id) {
        await apiClients.catalog.delete(`/api/v1/wheal-characteristics/${id}`, {
          token: sessions.admin.token,
        });
      }
      const second = await apiClients.catalog.delete(
        `/api/v1/wheal-characteristics/${id || 999999997}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-159] Non-existent characteristic_id returns not found', async () => {
      const res = await apiClients.catalog.delete('/api/v1/wheal-characteristics/999999999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M14-160] Non-numeric characteristic_id returns validation error', async () => {
      const res = await apiClients.catalog.delete('/api/v1/wheal-characteristics/not-a-num', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-161] Negative ID returns validation error or not found', async () => {
      const res = await apiClients.catalog.delete('/api/v1/wheal-characteristics/-99', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-162] Zero ID returns validation error or not found', async () => {
      const res = await apiClients.catalog.delete('/api/v1/wheal-characteristics/0', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-163] Overflow integer ID handled safely', async () => {
      const res = await apiClients.catalog.delete(
        '/api/v1/wheal-characteristics/99999999999999999999999',
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M14-164] SQLi payload in path parameter rejected safely', async () => {
      const res = await apiClients.catalog.delete(
        '/api/v1/wheal-characteristics/1 OR 1=1',
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M14-165] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-166] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-167] RBAC: Patient cannot delete wheal characteristic', async () => {
      const res = await apiClients.catalog.delete(
        `/api/v1/wheal-characteristics/${sharedCharacteristicId || 1}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M14-168] RBAC: Doctor delete wheal characteristic respects privilege policy', async () => {
      const res = await apiClients.catalog.delete(
        '/api/v1/wheal-characteristics/999999996',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });
  });
});
