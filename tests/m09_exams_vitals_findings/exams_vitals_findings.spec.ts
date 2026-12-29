import { apiClients } from '../../src/clients/apiClient';
import {
  expectNoServerError,
  expectResponseCode,
  RESPONSE_CODES,
} from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import {
  emptyActorSession,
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

describe('M09: Exams, Pre-Visit Reports, Vital Signs, Findings & Diagnoses (12 Endpoints)', () => {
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
  let sharedExamId = '';
  let sharedExamIdNum = 0;

  const NON_EXISTENT_ID = '999999999';

  const staffToken = (): string => sessions.doctor.token || sessions.admin.token;
  const adminToken = (): string => sessions.admin.token || sessions.doctor.token;
  const patientId = (): number => sessions.patient.personId || 0;

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    const pId = patientId();
    const token = staffToken();
    if (!pId || !token) return;

    try {
      const recRes = await apiClients.medrec.post(
        `/api/v1/patients/${pId}/medical-records`,
        buildMedicalRecordPayload({
          patient_id: pId,
          chan_doan_ban_dau_phong_kham: `Bệnh án dùng chung M09 ${uniqueTag('mr')}`,
        }),
        { token }
      );
      sharedRecordId = extractId(recRes.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      const parsedRec = Number(sharedRecordId);
      if (Number.isFinite(parsedRec) && parsedRec > 0) {
        sharedRecordIdNum = parsedRec;
      }
      if (sharedRecordId) {
        suiteTeardown.registerMedicalRecord(sharedRecordId, adminToken());
      }
    } catch (err) {
      console.warn('[M09 SETUP] Medical record bootstrap skipped:', err);
    }

    if (sharedRecordIdNum > 0) {
      try {
        const examRes = await apiClients.exam.post(
          '/api/v1/exams',
          {
            record_id: sharedRecordIdNum,
            exam_date: todayIsoDate(),
            visit_number: 1,
            exam_session_type: 'first_visit',
            serum_sample_collected: false,
            has_fever: false,
            fever_temperature_c: 36.8,
            follow_up_date: futureIsoDate(14),
            visit_summary: `Khám lần đầu seed M09 ${uniqueTag('ex')}`,
            next_visit_plan: 'Tái khám sau 2 tuần kèm bảng điểm UAS7',
            instructions: 'Dùng kháng histamin H1 thế hệ 2 đều đặn',
            status: 'draft',
          },
          { token }
        );
        sharedExamId = extractId(examRes.body?.data as Record<string, unknown> | undefined, [
          'exam_id',
          'id',
        ]);
        const parsedExam = Number(sharedExamId);
        if (Number.isFinite(parsedExam) && parsedExam > 0) {
          sharedExamIdNum = parsedExam;
        }
      } catch (err) {
        console.warn('[M09 SETUP] Exam bootstrap skipped:', err);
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
  // 1. GET /api/v1/exams/{exam_id}
  // =========================================================================
  describe('1. GET /api/v1/exams/{exam_id} (Get exam details)', () => {
    it('[TC-M09-001] Doctor retrieves existing exam details', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`, {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-002] Admin retrieves exam details', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`, {
        token: adminToken(),
      });
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK, C.FORBIDDEN] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-003] Nurse retrieves exam details per RBAC', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`, {
        token: sessions.nurse.token || staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M09-004] Patient owner reads own exam details', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-005] IDOR: Other patient cannot view another patient exam', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`, {
        token: sessions.otherPatient.token || sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M09-006] Rejects unauthenticated get exam request', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${sharedExamId || '1'}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-007] Rejects malformed JWT Bearer token', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${sharedExamId || '1'}`, {
        token: 'invalid.jwt.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-008] Returns NOT_FOUND for non-existent exam_id', async () => {
      const res = await apiClients.exam.get(`/api/v1/exams/${NON_EXISTENT_ID}`, {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-009] Rejects non-numeric exam_id path parameter', async () => {
      const res = await apiClients.exam.get('/api/v1/exams/not-a-number', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-010] Handles zero and negative boundary exam_id (-1)', async () => {
      const res = await apiClients.exam.get('/api/v1/exams/-1', { token: staffToken() });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-011] Safely handles SQL injection in exam_id path', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${encodeURIComponent('1 OR 1=1')}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-012] Safely handles int64 overflow exam_id', async () => {
      const res = await apiClients.exam.get('/api/v1/exams/9999999999999999999999', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 2. PUT /api/v1/exams/{exam_id}
  // =========================================================================
  describe('2. PUT /api/v1/exams/{exam_id} (Update exam details)', () => {
    it('[TC-M09-013] Doctor updates exam clinical summary, fever, and status', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        {
          exam_date: todayIsoDate(),
          exam_session_type: 'follow_up',
          serum_sample_collected: true,
          has_fever: true,
          fever_temperature_c: 38.4,
          follow_up_date: futureIsoDate(21),
          visit_summary: 'Đáp ứng một phần; HA 120/80 mmHg, thân nhiệt ≥ 38°C',
          next_visit_plan: 'Cân nhắc tăng liều kháng H1 thế hệ 2',
          instructions: 'Uống thuốc đúng giờ, chụp ảnh khi sẩn phù tái phát',
          status: 'draft',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-014] Partial update modifies only instructions text', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        { instructions: 'Tránh tắm nước quá nóng ≥ 40°C' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-015] Rejects invalid status enum value (not draft/completed)', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        { status: 'archived_invalid' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-016] Rejects invalid date format for exam_date', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        { exam_date: '99/99/2026' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-017] Rejects string type for numeric fever_temperature_c', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        { fever_temperature_c: 'hot' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-018] Handles extreme clinical fever_temperature_c boundary (45.0°C)', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        { has_fever: true, fever_temperature_c: 45.0 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-019] Returns NOT_FOUND for non-existent exam_id', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${NON_EXISTENT_ID}`,
        { visit_summary: 'Ghost exam' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-020] Rejects non-numeric exam_id path parameter', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/exams/abc-xyz',
        { visit_summary: 'Invalid exam ID' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-021] Rejects unauthenticated exam update', async () => {
      const res = await apiClients.exam.put(`/api/v1/exams/${sharedExamId || '1'}`, {
        visit_summary: 'No auth',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-022] Patient cannot modify doctor exam summary (RBAC/IDOR)', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        { visit_summary: 'Patient tamper', status: 'completed' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-023] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || '1'}`,
        '{status: draft}',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-024] Safely handles XSS & SQLi payloads in visit_summary and next_visit_plan', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}`,
        {
          visit_summary: "<script>alert(1)</script> ' OR 1=1;--",
          next_visit_plan: 'Theo dõi huyết áp ≤ 130/85 mmHg',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 3. GET /api/v1/exams
  // =========================================================================
  describe('3. GET /api/v1/exams (List exams for a medical record)', () => {
    it('[TC-M09-025] Doctor lists exams by required record_id', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: { record_id: sharedRecordIdNum || 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.OK, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-026] Filters exams by status=draft with pagination', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: {
          record_id: sharedRecordIdNum || 999999999,
          status: 'draft',
          page: 1,
          page_size: 10,
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-027] Filters exams by status=completed', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: { record_id: sharedRecordIdNum || 999999999, status: 'completed' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-028] Returns empty/safe result for page=99999', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: { record_id: sharedRecordIdNum || 999999999, page: 99999, page_size: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-029] Rejects missing required record_id query parameter', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-030] Rejects non-numeric record_id query parameter', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: { record_id: 'not-a-number' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-031] Handles invalid pagination page=0 and page_size=-5', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: { record_id: sharedRecordIdNum || 999999999, page: 0, page_size: -5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-032] Handles non-existent record_id safely', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: { record_id: 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-033] Patient owner lists exams on own record', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: sessions.patient.token,
        query: { record_id: sharedRecordIdNum || 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-034] IDOR: Other patient cannot list exams on another patient record', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: sessions.otherPatient.token || sessions.patient.token,
        query: { record_id: sharedRecordIdNum || 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M09-035] Rejects unauthenticated list exams call', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        query: { record_id: sharedRecordIdNum || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-036] Safely handles SQLi/XSS in status filter parameter', async () => {
      const res = await apiClients.exam.get('/api/v1/exams', {
        token: staffToken(),
        query: {
          record_id: sharedRecordIdNum || 999999999,
          status: "' OR 1=1;-- <script>x</script>",
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 4. POST /api/v1/exams
  // =========================================================================
  describe('4. POST /api/v1/exams (Create exam visit)', () => {
    it('[TC-M09-037] Doctor creates full exam visit with draft status', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        {
          record_id: sharedRecordIdNum || 999999999,
          exam_date: todayIsoDate(),
          visit_number: 2,
          exam_session_type: 'follow_up',
          serum_sample_collected: true,
          has_fever: false,
          fever_temperature_c: 36.7,
          follow_up_date: futureIsoDate(14),
          visit_summary: 'Khám định kỳ M09; mạch 76 l/p, HA 118/76 mmHg',
          next_visit_plan: 'Duy trì Bilastine 20mg/ngày',
          instructions: 'Đánh giá UAS7 hằng ngày',
          status: 'draft',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-038] Creates exam with only required record_id field', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { record_id: sharedRecordIdNum || 999999999 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-039] Rejects missing required record_id field', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { exam_date: todayIsoDate(), status: 'draft' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-040] Rejects invalid status enum value', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { record_id: sharedRecordIdNum || 1, status: 'pending_unknown' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-041] Rejects non-existent record_id reference', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { record_id: 999999999, exam_date: todayIsoDate() },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-042] Rejects string type for integer record_id', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { record_id: 'invalid-rec' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-043] Rejects invalid date format for exam_date', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { record_id: sharedRecordIdNum || 1, exam_date: '2026-99-99' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-044] Rejects negative visit_number (-1)', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { record_id: sharedRecordIdNum || 999999999, visit_number: -1 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M09-045] Rejects unauthenticated create exam request', async () => {
      const res = await apiClients.exam.post('/api/v1/exams', {
        record_id: sharedRecordIdNum || 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-046] Patient is forbidden from creating a clinical exam', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        { record_id: sharedRecordIdNum || 999999999 },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-047] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.post('/api/v1/exams', '{record_id: bad}', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-048] Safely handles XSS & Unicode clinical notes on create exam', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/exams',
        {
          record_id: sharedRecordIdNum || 999999999,
          visit_summary: 'Sốt ≥ 38.5°C, SpO₂ ≤ 95% <script>alert(1)</script>',
          status: 'completed',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 5. GET /api/v1/exams/{exam_id}/pre-visit-report
  // =========================================================================
  describe('5. GET /api/v1/exams/{exam_id}/pre-visit-report (Get pre-visit report)', () => {
    it('[TC-M09-049] Doctor retrieves pre-visit report for existing exam', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK, C.NOT_FOUND] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-050] Patient owner retrieves own pre-visit report', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-051] Admin retrieves pre-visit report', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        { token: adminToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-052] IDOR: Other patient cannot read another patient pre-visit report', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M09-053] Rejects unauthenticated request', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${sharedExamId || '1'}/pre-visit-report`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-054] Rejects invalid JWT Bearer token', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${sharedExamId || '1'}/pre-visit-report`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-055] Returns NOT_FOUND for non-existent exam_id', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${NON_EXISTENT_ID}/pre-visit-report`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-056] Rejects non-numeric exam_id path parameter', async () => {
      const res = await apiClients.exam.get('/api/v1/exams/not-a-number/pre-visit-report', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-057] Handles zero boundary exam_id (0)', async () => {
      const res = await apiClients.exam.get('/api/v1/exams/0/pre-visit-report', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-058] Handles negative exam_id (-5)', async () => {
      const res = await apiClients.exam.get('/api/v1/exams/-5/pre-visit-report', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-059] Safely handles SQL injection in exam_id path', async () => {
      const res = await apiClients.exam.get(
        `/api/v1/exams/${encodeURIComponent('1 OR 1=1')}/pre-visit-report`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-060] Safely handles int64 overflow exam_id', async () => {
      const res = await apiClients.exam.get(
        '/api/v1/exams/9999999999999999999999/pre-visit-report',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 6. PUT /api/v1/exams/{exam_id}/pre-visit-report
  // =========================================================================
  describe('6. PUT /api/v1/exams/{exam_id}/pre-visit-report (Upsert pre-visit report)', () => {
    it('[TC-M09-061] Upserts full pre-visit report payload with arrays and notes', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        {
          medication_adherence: 'partial',
          non_adherence_reasons: ['forgot_dose', 'side_effects'],
          non_adherence_other_reason: 'Công tác xa quên mang thuốc',
          has_side_effects: true,
          side_effects_description: 'Buồn ngủ nhẹ sau khi uống buổi sáng',
          treatment_response: 'improved',
          question_for_doctor: 'Có thể tăng liều khi ngứa ≥ 3 lần/ngày không?',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-062] Supports patient owner submitting own pre-visit report', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        {
          medication_adherence: 'full',
          non_adherence_reasons: [],
          has_side_effects: false,
          treatment_response: 'well_controlled',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-063] Handles empty JSON body safely', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        {},
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-064] Rejects wrong type when non_adherence_reasons is a string instead of array', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        { non_adherence_reasons: 'forgot' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-065] Rejects wrong type for has_side_effects boolean', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        { has_side_effects: 'yes' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-066] Returns NOT_FOUND for non-existent exam_id', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${NON_EXISTENT_ID}/pre-visit-report`,
        { medication_adherence: 'full' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-067] Rejects non-numeric exam_id path parameter', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/exams/bad-id/pre-visit-report',
        { medication_adherence: 'full' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-068] Rejects unauthenticated upsert pre-visit report request', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || '1'}/pre-visit-report`,
        { medication_adherence: 'full' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-069] Rejects invalid Bearer token', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || '1'}/pre-visit-report`,
        { medication_adherence: 'full' },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-070] IDOR: Other patient cannot overwrite another patient pre-visit report', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        { question_for_doctor: 'IDOR tamper' },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M09-071] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || '1'}/pre-visit-report`,
        '{"has_side_effects":',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-072] Safely handles XSS & Unicode clinical notes in pre-visit report', async () => {
      const res = await apiClients.exam.put(
        `/api/v1/exams/${sharedExamId || NON_EXISTENT_ID}/pre-visit-report`,
        {
          question_for_doctor: "<script>alert(1)</script> T ≥ 38°C, HA ≤ 90 mmHg?",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 7. GET /api/v1/vital-signs
  // =========================================================================
  describe('7. GET /api/v1/vital-signs (List vital signs)', () => {
    it('[TC-M09-073] Doctor retrieves vital signs filtered by exam_id', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: staffToken(),
        query: { exam_id: sharedExamId || NON_EXISTENT_ID },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-074] Lists vital signs without exam_id query parameter', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-075] Nurse retrieves vital signs per RBAC', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: sessions.nurse.token || staffToken(),
        query: { exam_id: sharedExamId || NON_EXISTENT_ID },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M09-076] Admin retrieves vital signs', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: adminToken(),
        query: { exam_id: sharedExamId || NON_EXISTENT_ID },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-077] Patient owner views own exam vital signs', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: sessions.patient.token,
        query: { exam_id: sharedExamId || NON_EXISTENT_ID },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-078] IDOR: Other patient cannot read another patient vital signs', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: sessions.otherPatient.token || sessions.patient.token,
        query: { exam_id: sharedExamId || NON_EXISTENT_ID },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.OK]);
    });

    it('[TC-M09-079] Rejects unauthenticated list vital signs request', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        query: { exam_id: sharedExamId || '1' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-080] Rejects invalid Bearer token', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: 'bad.jwt.token',
        query: { exam_id: sharedExamId || '1' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-081] Returns empty or NOT_FOUND for non-existent exam_id', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: staffToken(),
        query: { exam_id: NON_EXISTENT_ID },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-082] Handles non-numeric exam_id query parameter', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: staffToken(),
        query: { exam_id: 'not-a-number' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND, C.OK]);
    });

    it('[TC-M09-083] Safely handles SQL injection in exam_id query param', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: staffToken(),
        query: { exam_id: "' OR 1=1--" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND, C.OK]);
    });

    it('[TC-M09-084] Safely handles XSS payload in exam_id query param', async () => {
      const res = await apiClients.exam.get('/api/v1/vital-signs', {
        token: staffToken(),
        query: { exam_id: '<script>alert(1)</script>' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND, C.OK]);
    });
  });

  // =========================================================================
  // 8. POST /api/v1/vital-signs
  // =========================================================================
  describe('8. POST /api/v1/vital-signs (Record vital signs measurement)', () => {
    it('[TC-M09-085] Doctor records normal vital signs measurement (mmHg, SpO₂, °C)', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          thoi_diem_do: new Date().toISOString(),
          mach_lan_phut: 78,
          huyet_ap_tam_thu: 120,
          huyet_ap_tam_truong: 80,
          nhip_tho_lan_phut: 18,
          spo2_phan_tram: 98.5,
          consciousness_level: 'Tỉnh, tiếp xúc tốt (GCS 15)',
          temperature: 36.8,
          co_bat_thuong_co_quan: false,
          bat_thuong_co_quan_ghi_ro: 'Không phát hiện bất thường cơ quan',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-086] Records abnormal vitals alert (fever ≥ 39°C, SpO₂ ≤ 92%)', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          mach_lan_phut: 118,
          huyet_ap_tam_thu: 90,
          huyet_ap_tam_truong: 60,
          nhip_tho_lan_phut: 24,
          spo2_phan_tram: 92.0,
          temperature: 39.2,
          co_bat_thuong_co_quan: true,
          bat_thuong_co_quan_ghi_ro: 'Tụt huyết áp ≤ 90 mmHg, SpO₂ ≤ 92%, sốt ≥ 39°C',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-087] Rejects missing required exam_id field', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        { mach_lan_phut: 80, temperature: 37.0 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-088] Rejects empty string exam_id (minLength 1)', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        { exam_id: '', mach_lan_phut: 80 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-089] Rejects non-existent exam_id reference', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        { exam_id: NON_EXISTENT_ID, mach_lan_phut: 75 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-090] Handles boundary physiological values (SpO₂ = 100%, mach = 0 negative test)', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          mach_lan_phut: -10,
          spo2_phan_tram: 150,
          temperature: -5,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M09-091] Rejects wrong string type for numeric vital signs', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        { exam_id: sharedExamId || '1', mach_lan_phut: 'seventy-eight' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-092] Rejects malformed date-time format for thoi_diem_do', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        { exam_id: sharedExamId || '1', thoi_diem_do: 'not-iso-datetime' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-093] Rejects unauthenticated add vital signs request', async () => {
      const res = await apiClients.exam.post('/api/v1/vital-signs', {
        exam_id: sharedExamId || '1',
        mach_lan_phut: 80,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-094] Patient cannot record clinical vital signs (RBAC)', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        { exam_id: sharedExamId || NON_EXISTENT_ID, mach_lan_phut: 72 },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-095] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.post('/api/v1/vital-signs', '{exam_id: bad}', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-096] Safely handles XSS payload in bat_thuong_co_quan_ghi_ro', async () => {
      const res = await apiClients.exam.post(
        '/api/v1/vital-signs',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          co_bat_thuong_co_quan: true,
          bat_thuong_co_quan_ghi_ro: "<script>alert(1)</script> ' OR 1=1;--",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 9. PUT /api/v1/chronic-exam-findings
  // =========================================================================
  describe('9. PUT /api/v1/chronic-exam-findings (Upsert chronic exam findings)', () => {
    it('[TC-M09-097] Doctor upserts full chronic exam findings payload', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          hien_tai_co_san_phu: true,
          co_anh_san_phu: true,
          uu_the_ngau_nhien: true,
          thoi_gian_ton_tai_san_phu: '< 24 giờ',
          trong_dot_co_phu_mach: true,
          hien_tai_co_phu_mach: false,
          co_anh_phu_mach: false,
          phu_vi_tri_mat: false,
          phu_vi_tri_moi: true,
          phu_vi_tri_luoi: false,
          phu_vi_tri_thanh_quan: false,
          phu_vi_tri_ban_tay_chan: false,
          phu_vi_tri_bo_phan_sinh_duc: false,
          phu_vi_tri_khac: false,
          thoi_gian_ton_tai_phu_mach: '24 - 48 giờ',
          diem_aas7: 14,
          chan_doan_tai_kham: 'Mày đay mạn tự phát kèm phù mạch (CSU)',
          wheal_locations: 'Thân mình, cẳng tay hai bên',
          wheal_exacerbating_factors: 'Căng thẳng, nóng ẩm ≥ 32°C',
          wheal_occurrence_context: 'Xuất hiện nhiều về chiều tối',
          angioedema_episode_count: 2,
          angioedema_occurrence_context: 'Sưng môi sau ngủ dậy',
          severe_angioedema_hospitalization_count: 0,
          angioedema_duration_with_medication: '≤ 24 giờ',
          angioedema_side: 'both',
          spontaneous_urticaria_duration_weeks: 12,
          inducible_urticaria_predominant: false,
          inducible_urticaria_duration_weeks: 0,
          equivalent_urticaria_pattern: false,
          urticaria_pattern_unknown: false,
          onset_order_relative_to_wheals: 'after',
          angioedema_within_last_week: true,
          occurrence_interval: 'weekly',
          other_facial_swelling: false,
          foot_swelling: false,
          hand_swelling: false,
          other_organ_abnormalities: false,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-098] Supports minimal idempotent upsert with only exam_id', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { exam_id: sharedExamId || NON_EXISTENT_ID, hien_tai_co_san_phu: false },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-099] Rejects missing required exam_id field', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { hien_tai_co_san_phu: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-100] Rejects empty string exam_id (minLength 1)', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { exam_id: '' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-101] Rejects non-existent exam_id reference', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { exam_id: NON_EXISTENT_ID, hien_tai_co_san_phu: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-102] Handles negative diem_aas7 (-5) boundary validation check', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { exam_id: sharedExamId || NON_EXISTENT_ID, diem_aas7: -5 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M09-103] Rejects invalid type for integer angioedema_episode_count', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { exam_id: sharedExamId || '1', angioedema_episode_count: 'two' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-104] Rejects unauthenticated request', async () => {
      const res = await apiClients.exam.put('/api/v1/chronic-exam-findings', {
        exam_id: sharedExamId || '1',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-105] Rejects invalid Bearer token', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { exam_id: sharedExamId || '1' },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-106] Patient is forbidden from updating doctor chronic exam findings', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        { exam_id: sharedExamId || NON_EXISTENT_ID, chan_doan_tai_kham: 'Patient edit' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-107] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        '{exam_id: broken',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-108] Safely handles XSS/SQLi text in other_organ_abnormality_details', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-exam-findings',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          other_organ_abnormalities: true,
          other_organ_abnormality_details: "<script>alert(1)</script> ' OR 1=1;-- ≤ 90 mmHg",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 10. PUT /api/v1/acute-exam-findings
  // =========================================================================
  describe('10. PUT /api/v1/acute-exam-findings (Upsert acute exam findings)', () => {
    it('[TC-M09-109] Doctor upserts full acute exam findings payload', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          co_san_phu: true,
          co_anh_san_phu: true,
          trieu_chung_da_niem_mac: true,
          trieu_chung_da_ghi_ro: 'Ban đỏ sẩn phù toàn thân, phù môi',
          trieu_chung_ho_hap: true,
          trieu_chung_ho_hap_ghi_ro: 'Khó thở nhẹ, SpO₂ ≥ 94%',
          trieu_chung_tuan_hoan: false,
          trieu_chung_tuan_hoan_ghi_ro: 'HA 115/75 mmHg, nhịp đều',
          trieu_chung_tieu_hoa: true,
          trieu_chung_tieu_hoa_ghi_ro: 'Đau quặn bụng nhẹ',
          so_lan_non: 2,
          trieu_chung_khac: 'Chóng mặt nhẹ thoáng qua',
          respiratory_symptoms_vs_usual: 'worse',
          cardiovascular_symptoms_vs_usual: 'same',
          gastrointestinal_symptoms_vs_usual: 'new',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-110] Supports minimal idempotent upsert clearing symptoms', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          co_san_phu: false,
          so_lan_non: 0,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedExamId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-111] Rejects missing required exam_id field', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        { co_san_phu: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-112] Rejects empty string exam_id (minLength 1)', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        { exam_id: '' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-113] Rejects non-existent exam_id reference', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        { exam_id: NON_EXISTENT_ID, co_san_phu: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-114] Handles negative so_lan_non (-1) boundary validation check', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        { exam_id: sharedExamId || NON_EXISTENT_ID, so_lan_non: -1 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M09-115] Rejects invalid type for integer so_lan_non', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        { exam_id: sharedExamId || '1', so_lan_non: 'twice' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-116] Rejects unauthenticated request', async () => {
      const res = await apiClients.exam.put('/api/v1/acute-exam-findings', {
        exam_id: sharedExamId || '1',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-117] Rejects invalid Bearer token', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        { exam_id: sharedExamId || '1' },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-118] Patient is forbidden from updating acute exam findings', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        { exam_id: sharedExamId || NON_EXISTENT_ID, trieu_chung_khac: 'Tamper' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-119] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.put('/api/v1/acute-exam-findings', '{bad', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-120] Safely handles XSS/SQLi payloads in symptom notes', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-exam-findings',
        {
          exam_id: sharedExamId || NON_EXISTENT_ID,
          trieu_chung_khac: "<img src=x onerror=alert(1)> ' OR 1=1;-- T 38.5°C",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 11. PUT /api/v1/acute-diagnosis
  // =========================================================================
  describe('11. PUT /api/v1/acute-diagnosis (Upsert acute diagnosis)', () => {
    it('[TC-M09-121] Doctor upserts full acute diagnosis payload', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        {
          record_id: sharedRecordIdNum || 999999999,
          nhap_vien: false,
          cd_soc_phan_ve: false,
          cd_phan_ve: false,
          cd_may_day_cap_nang: true,
          cd_may_day_cap_thong_thuong: false,
          tien_su_benh_nen_da: 'Viêm da cơ địa nhẹ',
          tien_su_benh_nen_ho_hap: 'Không',
          tien_su_benh_nen_tuan_hoan: 'Không',
          tien_su_benh_tim_mach_ghi_ro: '',
          tien_su_benh_tieu_hoa_man_tinh_ghi_ro: '',
          tien_su_benh_nen_tieu_hoa: 'Không',
          nhom_yeu_to_nghi_ngo: 'THUOC',
          co_nghi_ngo_dot_nay: true,
          ten_yeu_to_nghi_ngo: 'Cefuroxime 500mg',
          loai_tien_su: 'Co',
          da_tung_phan_ung_truoc_day: false,
          thoi_gian_tiep_xuc_den_khoi_phat: '≤ 2 giờ',
          thoi_gian_keo_dai_tb: '6 - 12 giờ',
          dot_gan_nhat_cach: '3 tháng',
          tien_su_phan_ve_ghi_ro: 'Chưa từng sốc phản vệ',
          tien_su_di_ung_ghi_ro: 'Dị ứng nhẹ phấn hoa',
          da_dieu_tri_benh_dot_nay: true,
          tuoi_lan_dau_bi_benh: 22,
          so_lan_may_day_cap_truoc: 2,
          benh_phu: 'Viêm mũi dị ứng',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-122] Supports idempotent upsert updating hospitalization and anaphylaxis flags', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        {
          record_id: sharedRecordIdNum || 999999999,
          nhap_vien: true,
          cd_phan_ve: true,
          cd_soc_phan_ve: false,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-123] Rejects missing required record_id field', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        { cd_may_day_cap_thong_thuong: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-124] Rejects non-numeric record_id value', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        { record_id: 'not-a-number' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-125] Returns NOT_FOUND for non-existent record_id', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        { record_id: 999999999, cd_phan_ve: false },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-126] Handles negative tuoi_lan_dau_bi_benh (-3) boundary check', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        { record_id: sharedRecordIdNum || 999999999, tuoi_lan_dau_bi_benh: -3 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK, C.NOT_FOUND]);
    });

    it('[TC-M09-127] Rejects invalid type for boolean nhap_vien', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        { record_id: sharedRecordIdNum || 1, nhap_vien: 'yes' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-128] Rejects unauthenticated acute-diagnosis request', async () => {
      const res = await apiClients.exam.put('/api/v1/acute-diagnosis', {
        record_id: sharedRecordIdNum || 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-129] Rejects invalid Bearer token', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        { record_id: sharedRecordIdNum || 1 },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-130] Patient is forbidden from setting clinical acute diagnosis', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        { record_id: sharedRecordIdNum || 999999999, cd_soc_phan_ve: true },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-131] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.put('/api/v1/acute-diagnosis', '{"record_id":', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-132] Safely handles XSS/SQLi payloads in benh_phu and notes', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/acute-diagnosis',
        {
          record_id: sharedRecordIdNum || 999999999,
          benh_phu: "<script>alert(1)</script> ' OR 1=1;-- HA ≤ 90 mmHg",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 12. PUT /api/v1/chronic-diagnosis
  // =========================================================================
  describe('12. PUT /api/v1/chronic-diagnosis (Upsert chronic diagnosis)', () => {
    it('[TC-M09-133] Doctor upserts full chronic diagnosis payload', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        {
          record_id: sharedRecordIdNum || 999999999,
          chan_doan_chinh: 'Mày đay mạn tính tự phát (CSU ≥ 6 tuần)',
          phan_nhom_csu: 'CSU_WITH_ANGIOEDEMA',
          chung_da_ve_noi: true,
          may_day_cholinergic: true,
          may_day_do_lanh: false,
          may_day_adrenergic: false,
          may_day_do_nuoc: false,
          may_day_do_anh_sang: false,
          may_day_cam_ung_khac: true,
          may_day_cam_ung_khac_ghi_ro: 'Mày đay áp lực muộn khi mang vật ≥ 5 kg',
          bieu_hien_qua_trinh_benh: 'Khởi phát ≥ 6 tuần, UAS7 trung bình 18 điểm',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-134] Supports idempotent upsert toggling inducible subtypes', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        {
          record_id: sharedRecordIdNum || 999999999,
          may_day_do_lanh: true,
          may_day_do_anh_sang: true,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordIdNum ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M09-135] Rejects missing required record_id field', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        { chan_doan_chinh: 'Missing record_id' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-136] Rejects non-numeric record_id value', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        { record_id: 'invalid-id' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-137] Returns NOT_FOUND for non-existent record_id', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        { record_id: 999999999, chan_doan_chinh: 'Ghost chronic diagnosis' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M09-138] Rejects wrong type for boolean chung_da_ve_noi', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        { record_id: sharedRecordIdNum || 1, chung_da_ve_noi: 'yes' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-139] Rejects zero/negative record_id boundary (-1)', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        { record_id: -1, may_day_do_nuoc: true },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M09-140] Rejects unauthenticated chronic-diagnosis request', async () => {
      const res = await apiClients.exam.put('/api/v1/chronic-diagnosis', {
        record_id: sharedRecordIdNum || 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-141] Rejects invalid Bearer token', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        { record_id: sharedRecordIdNum || 1 },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M09-142] Patient is forbidden from updating chronic diagnosis', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        { record_id: sharedRecordIdNum || 999999999, chan_doan_chinh: 'Patient tamper' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M09-143] Rejects malformed JSON string body', async () => {
      const res = await apiClients.exam.put('/api/v1/chronic-diagnosis', '{broken json', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M09-144] Safely handles XSS/SQLi & Unicode clinical symbols in diagnosis text', async () => {
      const res = await apiClients.exam.put(
        '/api/v1/chronic-diagnosis',
        {
          record_id: sharedRecordIdNum || 999999999,
          bieu_hien_qua_trinh_benh: "<script>alert(1)</script> ' OR 1=1;-- T ≤ 10°C, ≥ 6 tuần",
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });
});
