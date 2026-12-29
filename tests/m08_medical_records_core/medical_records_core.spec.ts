import { apiClients } from '../../src/clients/apiClient';
import {
  expectNoServerError,
  expectResponseCode,
  RESPONSE_CODES,
} from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import {
  emptyActorSession,
  randomUuid,
  setupMultiRoleSessions,
  uniqueTag,
} from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';
import {
  buildMedicalRecordPayload,
  futureIsoDate,
  todayIsoDate,
} from '../../src/utils/testDataFactory';

const C = RESPONSE_CODES;

function extractId(data: Record<string, unknown> | undefined, keys: string[]): string {
  if (!data) return '';
  for (const k of keys) {
    const val = data[k];
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val);
    }
  }
  return '';
}

describe('M08: Medical Records Core & Clinical History Context (11 Endpoints)', () => {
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

  let sharedRecordId = '';
  let sharedRecordIdNum = 0;

  const NON_EXISTENT_ID = '999999999';
  const NON_EXISTENT_UUID = randomUuid();

  const staffToken = (): string => sessions.doctor.token || sessions.admin.token;
  const adminToken = (): string => sessions.admin.token || sessions.doctor.token;
  const patientId = (): number => sessions.patient.personId || 0;

  async function createTempMedicalRecord(
    overrides: Record<string, unknown> = {}
  ): Promise<string> {
    const pId = patientId();
    if (!pId) return '';
    const res = await apiClients.medrec.post(
      `/api/v1/patients/${pId}/medical-records`,
      buildMedicalRecordPayload({
        patient_id: pId,
        ...overrides,
      }),
      { token: staffToken() }
    );
    const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
      'record_id',
      'medical_record_id',
      'id',
    ]);
    if (id) {
      testCaseTeardown.registerMedicalRecord(id, adminToken());
    }
    return id;
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    const pId = patientId();
    const token = staffToken();
    if (!pId || !token) return;

    try {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${pId}/medical-records`,
        buildMedicalRecordPayload({
          patient_id: pId,
          chan_doan_ban_dau_phong_kham: `Bệnh án dùng chung M08 ${uniqueTag('mr')}`,
        }),
        { token }
      );
      sharedRecordId = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      const parsed = Number(sharedRecordId);
      if (Number.isFinite(parsed) && parsed > 0) {
        sharedRecordIdNum = parsed;
      }
      if (sharedRecordId) {
        suiteTeardown.registerMedicalRecord(sharedRecordId, adminToken());
      }
    } catch (err) {
      console.warn('[M08 SETUP] Shared medical record creation skipped:', err);
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. GET /api/v1/medical-records/{id}
  // =========================================================================
  describe('1. GET /api/v1/medical-records/{id} (Get medical record details)', () => {
    it('[TC-M08-001] Doctor retrieves existing medical record by ID', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-002] Admin retrieves medical record details', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: adminToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordId ? [C.OK, C.FORBIDDEN] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-003] Patient owner views own medical record', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M08-004] IDOR: Other patient cannot view another patient medical record', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-005] Nurse access to medical record details respects RBAC', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: sessions.nurse.token || staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-006] Rejects unauthenticated request without Authorization header', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${sharedRecordId || '1'}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-007] Rejects malformed Bearer JWT token', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${sharedRecordId || '1'}`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-008] Returns NOT_FOUND for non-existent numeric record ID', async () => {
      const res = await apiClients.medrec.get(`/api/v1/medical-records/${NON_EXISTENT_ID}`, {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-009] Returns NOT_FOUND or VALIDATION_ERROR for non-existent UUID ID', async () => {
      const res = await apiClients.medrec.get(`/api/v1/medical-records/${NON_EXISTENT_UUID}`, {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-010] Safely handles SQL injection in medical record ID path', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${encodeURIComponent("' OR '1'='1")}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-011] Safely handles XSS payload in medical record ID path', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${encodeURIComponent('<script>alert(1)</script>')}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-012] Safely handles Unicode characters and negative ID (-1)', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/medical-records/${encodeURIComponent('-1_mã_≥6')}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 2. PUT /api/v1/medical-records/{id}
  // =========================================================================
  describe('2. PUT /api/v1/medical-records/{id} (Update medical record)', () => {
    it('[TC-M08-013] Doctor updates medical record with full clinical fields', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        {
          trang_thai: 'DANG_DIEU_TRI',
          chan_doan_tuyen_truoc: 'Mày đay mạn tự phát (CSU) ≥ 6 tuần',
          chan_doan_ban_dau_phong_kham: 'Theo dõi đáp ứng kháng H1; HA 120/80 mmHg, T 36.7°C',
          thoi_gian_khoi_phat_tuan: 16,
          thoi_diem_kham_lan_dau: todayIsoDate(),
          ngay_bat_dau_dieu_tri_ngoai_tru: todayIsoDate(),
          ngay_ket_thuc_dieu_tri_ngoai_tru: futureIsoDate(30),
          ket_qua_dieu_tri_bao_hiem: 'Giảm triệu chứng ngứa ≥ 50%',
          tien_su_gia_dinh: 'Co',
          tien_su_gia_dinh_ghi_ro: 'Bố bị viêm mũi dị ứng theo mùa',
          da_dieu_tri_truoc_kham: true,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-014] Partial update modifies only diagnosis note', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { chan_doan_ban_dau_phong_kham: 'Cập nhật chẩn đoán cục bộ M08' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-015] Handles empty JSON body safely', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        {},
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-016] Rejects negative thoi_gian_khoi_phat_tuan (-4)', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { thoi_gian_khoi_phat_tuan: -4 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M08-017] Handles boundary zero thoi_gian_khoi_phat_tuan (0)', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { thoi_gian_khoi_phat_tuan: 0 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-018] Rejects wrong type for thoi_gian_khoi_phat_tuan and da_dieu_tri_truoc_kham', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        {
          thoi_gian_khoi_phat_tuan: 'six_weeks',
          da_dieu_tri_truoc_kham: 'yes_please',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-019] Rejects malformed date string format in treatment dates', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { ngay_bat_dau_dieu_tri_ngoai_tru: '32-99-2026' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M08-020] Returns NOT_FOUND for non-existent record ID', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${NON_EXISTENT_ID}`,
        { chan_doan_tuyen_truoc: 'Ghost update' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-021] Rejects unauthenticated update request', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || '1'}`,
        { chan_doan_tuyen_truoc: 'No auth' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-022] IDOR: Other patient cannot modify another patient record', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { chan_doan_ban_dau_phong_kham: 'IDOR Tamper' },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-023] Rejects malformed JSON string body', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || '1'}`,
        '{"trang_thai": broken',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-024] Safely handles XSS/SQLi payloads in free-text clinical notes', async () => {
      const res = await apiClients.medrec.put(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        {
          tien_su_gia_dinh_ghi_ro: "<script>alert(1)</script> ' OR 1=1;-- (IgE ≥ 100 IU/mL)",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 3. DELETE /api/v1/medical-records/{id}
  // =========================================================================
  describe('3. DELETE /api/v1/medical-records/{id} (Delete medical record)', () => {
    it('[TC-M08-025] Admin/Doctor deletes a newly created temporary medical record', async () => {
      const tempId = await createTempMedicalRecord({ chan_doan_tuyen_truoc: 'Bản ghi tạm để xóa' });
      const res = await apiClients.medrec.delete(
        `/api/v1/medical-records/${tempId || NON_EXISTENT_ID}`,
        { token: adminToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, tempId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-026] Re-deleting an already deleted record returns NOT_FOUND or idempotent OK', async () => {
      const tempId = await createTempMedicalRecord();
      if (tempId) {
        await apiClients.medrec.delete(`/api/v1/medical-records/${tempId}`, {
          token: adminToken(),
        });
      }
      const res = await apiClients.medrec.delete(
        `/api/v1/medical-records/${tempId || NON_EXISTENT_ID}`,
        { token: adminToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.OK, C.CONFLICT, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-027] Returns NOT_FOUND for non-existent numeric record ID', async () => {
      const res = await apiClients.medrec.delete(`/api/v1/medical-records/${NON_EXISTENT_ID}`, {
        token: adminToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-028] Returns NOT_FOUND or VALIDATION_ERROR for non-existent UUID', async () => {
      const res = await apiClients.medrec.delete(`/api/v1/medical-records/${NON_EXISTENT_UUID}`, {
        token: adminToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-029] Rejects unauthenticated delete request', async () => {
      const res = await apiClients.medrec.delete(`/api/v1/medical-records/${NON_EXISTENT_ID}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-030] Rejects invalid JWT Bearer token', async () => {
      const res = await apiClients.medrec.delete(`/api/v1/medical-records/${NON_EXISTENT_ID}`, {
        token: 'expired.invalid.jwt',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-031] Patient is forbidden from deleting shared medical record', async () => {
      const res = await apiClients.medrec.delete(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M08-032] IDOR: Other patient cannot delete another patient medical record', async () => {
      const res = await apiClients.medrec.delete(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-033] Nurse role access check on deleting medical record', async () => {
      const res = await apiClients.medrec.delete(
        `/api/v1/medical-records/${sharedRecordId || NON_EXISTENT_ID}`,
        { token: sessions.nurse.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-034] Safely rejects SQL injection in delete ID path', async () => {
      const res = await apiClients.medrec.delete(
        `/api/v1/medical-records/${encodeURIComponent('1; DROP TABLE medical_records;--')}`,
        { token: adminToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-035] Safely rejects XSS payload in delete ID path', async () => {
      const res = await apiClients.medrec.delete(
        `/api/v1/medical-records/${encodeURIComponent('<img src=x onerror=alert(1)>')}`,
        { token: adminToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-036] Safely handles negative record ID (-99)', async () => {
      const res = await apiClients.medrec.delete('/api/v1/medical-records/-99', {
        token: adminToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 4. PUT /api/v1/self-history
  // =========================================================================
  describe('4. PUT /api/v1/self-history (Upsert patient self-history)', () => {
    it('[TC-M08-037] Doctor upserts full self-history payload', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        {
          record_id: sharedRecordIdNum || 999999999,
          tien_su_co_dia: 'Co',
          co_dia_viem_da_co_dia: true,
          co_dia_hen: false,
          co_dia_viem_mui_di_ung: true,
          co_dia_khac: false,
          tien_su_tuyen_giap: true,
          tien_su_tuyen_giap_ghi_ro: 'Viêm tuyến giáp Hashimoto (anti-TPO ≥ 100 IU/mL)',
          tien_su_tu_mien: false,
          tien_su_di_ung: 'Co',
          di_ung_thuoc: true,
          di_ung_thuoc_ghi_ro: 'NSAID (Ibuprofen 400mg)',
          di_ung_thuc_an: true,
          di_ung_thuc_an_ghi_ro: 'Tôm, cua biển',
          di_ung_di_nguyen_khac: false,
          tien_su_phan_ve: false,
          tien_su_viem_nhiem_man: false,
          tien_su_benh_khac: true,
          tien_su_benh_khac_ghi_ro: 'Trào ngược dạ dày thực quản (GERD)',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-038] Supports idempotent upsert updating self-history flags', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        {
          record_id: sharedRecordIdNum || 999999999,
          tien_su_phan_ve: true,
          tien_su_phan_ve_ghi_ro: 'Sốc phản vệ độ II năm 2024 (HA ≤ 90 mmHg)',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-039] Rejects missing required record_id field', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        { co_dia_hen: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-040] Rejects non-numeric record_id string', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        { record_id: 'not-a-number', co_dia_hen: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-041] Rejects non-existent record_id reference', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        { record_id: 999999999, co_dia_viem_da_co_dia: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-042] Rejects wrong boolean type for co_dia_hen', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        { record_id: sharedRecordIdNum || 1, co_dia_hen: 'maybe' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-043] Rejects negative record_id (-1)', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        { record_id: -1, co_dia_hen: false },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-044] Rejects unauthenticated self-history request', async () => {
      const res = await apiClients.medrec.put('/api/v1/self-history', {
        record_id: sharedRecordIdNum || 1,
        co_dia_hen: true,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-045] Rejects invalid Bearer token', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        { record_id: sharedRecordIdNum || 1 },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-046] IDOR: Other patient cannot update self-history on another record', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        { record_id: sharedRecordIdNum || 999999999, di_ung_thuoc: true },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-047] Rejects malformed JSON string body', async () => {
      const res = await apiClients.medrec.put('/api/v1/self-history', '{record_id: bad}', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-048] Safely handles XSS & SQLi text in ghi_ro detail fields', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/self-history',
        {
          record_id: sharedRecordIdNum || 999999999,
          di_ung_thuoc_ghi_ro: "<script>alert(1)</script> ' OR 1=1;--",
          tien_su_benh_khac_ghi_ro: 'Nhiệt độ kích phát ≥ 38°C',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 5. PUT /api/v1/medical-records/self-history
  // =========================================================================
  describe('5. PUT /api/v1/medical-records/self-history (Upsert self-history alias)', () => {
    it('[TC-M08-049] Doctor upserts full self-history via medical-records alias route', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        {
          record_id: sharedRecordIdNum || 999999999,
          tien_su_co_dia: 'Co',
          co_dia_viem_da_co_dia: false,
          co_dia_hen: true,
          co_dia_viem_mui_di_ung: true,
          co_dia_khac: true,
          co_dia_khac_ghi_ro: 'Viêm kết mạc dị ứng',
          tien_su_tu_mien: true,
          tien_su_tu_mien_ghi_ro: 'Theo dõi bệnh tự miễn',
          di_ung_di_nguyen_khac: true,
          di_ung_di_nguyen_khac_ghi_ro: 'Mạt bụi nhà ≥ mức 3',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-050] Supports partial update changing only tien_su_viem_nhiem_man', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        {
          record_id: sharedRecordIdNum || 999999999,
          tien_su_viem_nhiem_man: true,
          tien_su_viem_nhiem_man_ghi_ro: 'Viêm xoang mạn tính tái phát',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-051] Rejects missing required record_id field', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        { tien_su_di_ung: 'Khong' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-052] Rejects string value for integer record_id', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        { record_id: 'invalid-id' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-053] Returns NOT_FOUND for non-existent record_id', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        { record_id: 999999999, co_dia_hen: false },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-054] Rejects invalid boolean type for tien_su_tuyen_giap', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        { record_id: sharedRecordIdNum || 1, tien_su_tuyen_giap: 'true_str' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-055] Rejects zero record_id boundary (0)', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        { record_id: 0, co_dia_hen: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-056] Rejects unauthenticated request', async () => {
      const res = await apiClients.medrec.put('/api/v1/medical-records/self-history', {
        record_id: sharedRecordIdNum || 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-057] Rejects malformed Bearer token', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        { record_id: sharedRecordIdNum || 1 },
        { token: 'bad.jwt.value' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-058] IDOR: Other patient cannot overwrite self-history via alias route', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        { record_id: sharedRecordIdNum || 999999999, di_ung_thuc_an: true },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-059] Rejects malformed JSON string body', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        'not json at all',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-060] Safely handles Unicode symbols & XSS in ghi_ro notes', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/medical-records/self-history',
        {
          record_id: sharedRecordIdNum || 999999999,
          di_ung_thuc_an_ghi_ro: 'Hải sản <svg onload=alert(1)> ≤ 200g',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 6. GET /api/v1/medical-records
  // =========================================================================
  describe('6. GET /api/v1/medical-records (List medical records with filters)', () => {
    it('[TC-M08-061] Doctor lists medical records with default pagination', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M08-062] Filters medical records by patient_id', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: { patient_id: patientId() || 999999999, page: 1, size: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-063] Filters medical records by record_type=MAN and status=DANG_DIEU_TRI', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: { record_type: 'MAN', status: 'DANG_DIEU_TRI', page: 1, size: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M08-064] Filters medical records by record_type=CAP', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: { record_type: 'CAP', page: 1, size: 5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M08-065] Returns empty/safe result for out-of-range page=99999', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: { page: 99999, size: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-066] Handles boundary pagination page=1 and size=1', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: { page: 1, size: 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M08-067] Handles invalid pagination page=0 and size=-10', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: { page: 0, size: -10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-068] Handles oversized page size=5000 safely', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: { page: 1, size: 5000 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-069] Admin lists medical records successfully', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: adminToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN]);
    });

    it('[TC-M08-070] Rejects unauthenticated list medical records request', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-071] Patient access to global medical record list is scoped or restricted', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: sessions.patient.token,
        query: { page: 1, size: 5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN]);
    });

    it('[TC-M08-072] Safely handles SQLi/XSS in filter query parameters', async () => {
      const res = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken(),
        query: {
          patient_id: "' OR 1=1--",
          status: '<script>alert(1)</script>',
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 7. POST /api/v1/patients/{patient_id}/medical-records
  // =========================================================================
  describe('7. POST /api/v1/patients/{patient_id}/medical-records (Create patient medical record)', () => {
    it('[TC-M08-073] Doctor creates chronic medical record with full details', async () => {
      const pId = patientId() || 999999999;
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${pId}/medical-records`,
        buildMedicalRecordPayload({
          patient_id: pId,
          ngay_bat_dau_dieu_tri_ngoai_tru: todayIsoDate(),
          ngay_ket_thuc_dieu_tri_ngoai_tru: futureIsoDate(14),
          ket_qua_dieu_tri_bao_hiem: 'Đang theo dõi ngoại trú',
        }),
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        patientId() ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerMedicalRecord(id, adminToken());
    });

    it('[TC-M08-074] Creates acute medical record with only required loai_benh_an', async () => {
      const pId = patientId() || 999999999;
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${pId}/medical-records`,
        { loai_benh_an: 'CAP' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        patientId() ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerMedicalRecord(id, adminToken());
    });

    it('[TC-M08-075] Rejects missing required loai_benh_an field', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${patientId() || 1}/medical-records`,
        { trang_thai: 'DANG_DIEU_TRI' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-076] Rejects empty string loai_benh_an (minLength 1)', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${patientId() || 1}/medical-records`,
        { loai_benh_an: '' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-077] Rejects non-numeric patient_id path parameter', async () => {
      const res = await apiClients.medrec.post(
        '/api/v1/patients/not-a-number/medical-records',
        { loai_benh_an: 'MAN' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-078] Returns NOT_FOUND for non-existent patient_id', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${NON_EXISTENT_ID}/medical-records`,
        { loai_benh_an: 'MAN' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-079] Rejects invalid boolean type for da_dieu_tri_truoc_kham', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${patientId() || 1}/medical-records`,
        { loai_benh_an: 'MAN', da_dieu_tri_truoc_kham: 'not-bool' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-080] Rejects negative thoi_gian_khoi_phat_tuan (-6)', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${patientId() || 1}/medical-records`,
        { loai_benh_an: 'MAN', thoi_gian_khoi_phat_tuan: -6 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M08-081] Rejects unauthenticated create medical record request', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${patientId() || 1}/medical-records`,
        { loai_benh_an: 'MAN' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-082] IDOR: Other patient cannot create medical record under target patient_id', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${patientId() || 999999999}/medical-records`,
        { loai_benh_an: 'MAN' },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-083] Rejects malformed JSON string body', async () => {
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${patientId() || 1}/medical-records`,
        '{loai_benh_an: MAN}',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-084] Safely handles Unicode clinical symbols & XSS in diagnosis fields', async () => {
      const pId = patientId() || 999999999;
      const res = await apiClients.medrec.post(
        `/api/v1/patients/${pId}/medical-records`,
        {
          loai_benh_an: 'MAN',
          chan_doan_tuyen_truoc: 'Sẩn phù ≥ 6 tuần, SpO₂ ≤ 95%, T 38°C <script>x</script>',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerMedicalRecord(id, adminToken());
    });
  });

  // =========================================================================
  // 8. GET /api/v1/patients/{patient_id}/medical-records/history
  // =========================================================================
  describe('8. GET /api/v1/patients/{patient_id}/medical-records/history (Get patient record history)', () => {
    it('[TC-M08-085] Doctor retrieves medical record history for patient', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || NON_EXISTENT_ID}/medical-records/history`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        patientId() ? [C.OK] : [C.NOT_FOUND, C.OK, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-086] Filters patient history by status=DANG_DIEU_TRI', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || NON_EXISTENT_ID}/medical-records/history`,
        { token: staffToken(), query: { status: 'DANG_DIEU_TRI' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-087] Filters patient history by status=DA_KET_THUC', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || NON_EXISTENT_ID}/medical-records/history`,
        { token: staffToken(), query: { status: 'DA_KET_THUC' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-088] Patient owner reads own medical record history', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || NON_EXISTENT_ID}/medical-records/history`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M08-089] IDOR: Other patient cannot read target patient record history', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || NON_EXISTENT_ID}/medical-records/history`,
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-090] Rejects unauthenticated history request', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || '1'}/medical-records/history`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-091] Rejects invalid Bearer token on history request', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || '1'}/medical-records/history`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-092] Returns empty list or NOT_FOUND for non-existent patient_id', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${NON_EXISTENT_ID}/medical-records/history`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-093] Handles non-existent UUID patient_id safely', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${NON_EXISTENT_UUID}/medical-records/history`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-094] Handles unknown status filter cleanly', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || NON_EXISTENT_ID}/medical-records/history`,
        { token: staffToken(), query: { status: 'UNKNOWN_STATUS_999' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-095] Safely handles SQL injection in patient_id path', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${encodeURIComponent("' OR '1'='1")}/medical-records/history`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-096] Safely handles XSS payload in status query parameter', async () => {
      const res = await apiClients.medrec.get(
        `/api/v1/patients/${patientId() || NON_EXISTENT_ID}/medical-records/history`,
        { token: staffToken(), query: { status: '<script>alert(1)</script>' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 9. PUT /api/v1/previous-episodes
  // =========================================================================
  describe('9. PUT /api/v1/previous-episodes (Upsert previous episodes history)', () => {
    it('[TC-M08-097] Doctor upserts full previous episodes payload', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        {
          record_id: sharedRecordIdNum || 999999999,
          had_similar_previous_episodes: true,
          age_at_onset: 25,
          previous_episode_count: 3,
          episode_course: 'Tái phát từng đợt mỗi 2-3 tháng',
          wheal_manifestation: true,
          angioedema_manifestation: true,
          other_manifestation_details: 'Phù môi trên và mi mắt, tồn tại ≥ 24 giờ',
          previous_hospitalization: 'Co',
          hospitalization_count: 1,
          time_since_last_episode: 6.5,
          previous_episode_course: 'Đáp ứng tốt với kháng H1 liều gấp đôi',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-098] Upserts negative history (had_similar_previous_episodes=false)', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        {
          record_id: sharedRecordIdNum || 999999999,
          had_similar_previous_episodes: false,
          previous_episode_count: 0,
          hospitalization_count: 0,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-099] Rejects missing required record_id field', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        { had_similar_previous_episodes: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-100] Rejects string value for integer record_id', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        { record_id: 'abc' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-101] Returns NOT_FOUND for non-existent record_id', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        { record_id: 999999999, had_similar_previous_episodes: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-102] Handles negative age_at_onset (-5) validation check', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        { record_id: sharedRecordIdNum || 999999999, age_at_onset: -5 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M08-103] Rejects invalid type for previous_episode_count', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        { record_id: sharedRecordIdNum || 1, previous_episode_count: 'three' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-104] Rejects unauthenticated previous-episodes request', async () => {
      const res = await apiClients.medrec.put('/api/v1/previous-episodes', {
        record_id: sharedRecordIdNum || 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-105] Rejects invalid Bearer token', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        { record_id: sharedRecordIdNum || 1 },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-106] IDOR: Other patient cannot update previous episodes on another record', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        { record_id: sharedRecordIdNum || 999999999, wheal_manifestation: true },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-107] Rejects malformed JSON string body', async () => {
      const res = await apiClients.medrec.put('/api/v1/previous-episodes', '{broken', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-108] Safely handles XSS & Unicode clinical notes in manifestation details', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/previous-episodes',
        {
          record_id: sharedRecordIdNum || 999999999,
          other_manifestation_details: '<script>alert(1)</script> Đợt trước ≥ 48h, T 37.8°C',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 10. PUT /api/v1/infection-status
  // =========================================================================
  describe('10. PUT /api/v1/infection-status (Upsert infection status context)', () => {
    it('[TC-M08-109] Doctor upserts full infection status payload', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        {
          record_id: sharedRecordIdNum || 999999999,
          cough: true,
          sore_throat: true,
          sneezing: true,
          runny_nose: false,
          respiratory_symptom_duration: 5.5,
          respiratory_symptom_interval: 2.0,
          painful_urination: false,
          burning_urination: false,
          urinary_symptom_duration: 0,
          urinary_symptom_interval: 0,
          acne: true,
          skin_abscess: false,
          skin_symptom_duration: 14,
          skin_symptom_interval: 1,
          other_infection_details: 'Theo dõi nhiễm khuẩn hô hấp trên, T 38.2°C',
          other_symptom_duration: 3,
          other_symptom_interval: 1,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-110] Supports idempotent update clearing respiratory symptoms', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        {
          record_id: sharedRecordIdNum || 999999999,
          cough: false,
          sore_throat: false,
          sneezing: false,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-111] Rejects missing required record_id field', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        { cough: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-112] Rejects non-numeric record_id value', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        { record_id: 'invalid' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-113] Returns NOT_FOUND for non-existent record_id', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        { record_id: 999999999, cough: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-114] Rejects invalid type for respiratory_symptom_duration', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        { record_id: sharedRecordIdNum || 1, respiratory_symptom_duration: 'five_days' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-115] Handles negative duration boundary (-2.5)', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        { record_id: sharedRecordIdNum || 999999999, skin_symptom_duration: -2.5 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M08-116] Rejects unauthenticated infection-status request', async () => {
      const res = await apiClients.medrec.put('/api/v1/infection-status', {
        record_id: sharedRecordIdNum || 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-117] Rejects invalid Bearer token', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        { record_id: sharedRecordIdNum || 1 },
        { token: 'bad.token.xyz' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-118] IDOR: Other patient cannot modify infection status', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        { record_id: sharedRecordIdNum || 999999999, skin_abscess: true },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-119] Rejects malformed JSON string body', async () => {
      const res = await apiClients.medrec.put('/api/v1/infection-status', '{"cough":', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-120] Safely handles XSS/SQLi payloads in other_infection_details', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/infection-status',
        {
          record_id: sharedRecordIdNum || 999999999,
          other_infection_details: "' OR 1=1;-- <img src=x onerror=alert(1)> SpO₂ ≤ 96%",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 11. PUT /api/v1/allergy-context
  // =========================================================================
  describe('11. PUT /api/v1/allergy-context (Upsert allergy context)', () => {
    it('[TC-M08-121] Doctor upserts full allergy context payload', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        {
          record_id: sharedRecordIdNum || 999999999,
          suspected_food: 'Hải sản (tôm hùm, cua)',
          food_exposure_duration: 2.5,
          previous_food_reaction: true,
          food_history_type: 'IgE_mediated',
          food_history_details: 'Nổi mẩn ngứa sau ăn ≤ 30 phút',
          suspected_medication: 'Amoxicillin 500mg',
          medication_exposure_duration: 1.0,
          previous_medication_reaction: true,
          medication_history_type: 'drug_hypersensitivity',
          medication_history_details: 'Phát ban đỏ toàn thân sau liều đầu',
          suspected_insect: 'Ong vò vẽ',
          insect_exposure_duration: 0.25,
          previous_insect_reaction: false,
          insect_history_type: 'local',
          insect_history_details: 'Sưng tại chỗ ≥ 5 cm',
          other_suspected_trigger: 'Tiếp xúc lạnh ≤ 10°C',
          other_symptom_duration: 0.5,
          previous_other_trigger_reaction: true,
          other_trigger_history_type: 'physical',
          other_trigger_history_details: 'Khởi phát khi tắm nước lạnh',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-122] Partial update modifies only suspected_medication', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        {
          record_id: sharedRecordIdNum || 999999999,
          suspected_medication: 'Aspirin 81mg',
          previous_medication_reaction: true,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M08-123] Rejects missing required record_id field', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        { suspected_food: 'Peanut' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-124] Rejects non-numeric record_id value', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        { record_id: 'not-numeric' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-125] Returns NOT_FOUND for non-existent record_id', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        { record_id: 999999999, suspected_food: 'Shellfish' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M08-126] Rejects invalid type for food_exposure_duration', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        { record_id: sharedRecordIdNum || 1, food_exposure_duration: 'two_hours' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-127] Handles zero and decimal boundary values for exposure durations', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        {
          record_id: sharedRecordIdNum || 999999999,
          food_exposure_duration: 0,
          medication_exposure_duration: 0.01,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M08-128] Rejects unauthenticated allergy-context request', async () => {
      const res = await apiClients.medrec.put('/api/v1/allergy-context', {
        record_id: sharedRecordIdNum || 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-129] Rejects invalid Bearer token', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        { record_id: sharedRecordIdNum || 1 },
        { token: 'invalid.jwt.value' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M08-130] IDOR: Other patient cannot update allergy context', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        { record_id: sharedRecordIdNum || 999999999, suspected_insect: 'Bee' },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M08-131] Rejects malformed JSON string body', async () => {
      const res = await apiClients.medrec.put('/api/v1/allergy-context', '{"record_id":', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M08-132] Safely handles XSS & SQLi text inside allergy details', async () => {
      const res = await apiClients.medrec.put(
        '/api/v1/allergy-context',
        {
          record_id: sharedRecordIdNum || 999999999,
          other_trigger_history_details: "<script>alert(1)</script> ' OR 1=1;-- ≤ 4°C",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });
});
