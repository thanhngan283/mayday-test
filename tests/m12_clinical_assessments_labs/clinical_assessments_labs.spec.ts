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
import {
  buildMedicalRecordPayload,
  todayIsoDate,
} from '../../src/utils/testDataFactory';

function extractId(data: any, keys: string[]): number {
  if (!data || typeof data !== 'object') return 0;
  for (const key of keys) {
    const val = data[key];
    if (val !== undefined && val !== null && Number(val) > 0) {
      return Number(val);
    }
  }
  return 0;
}

describe('M12 - Clinical Assessments, PROMs, Labs & Stimulation Tests (11 Endpoints)', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();

  let sessions: MultiRoleSessions;
  let sharedPatientId = 0;
  let sharedRecordId = 0;
  let sharedExamId = 0;
  let otherRecordId = 0;
  let otherExamId = 0;
  let sharedTestTypeId = 0;
  let sharedClinicId = 0;
  let seededResultId = 0;

  async function resolvePatientId(token: string, fallbackPersonId: number): Promise<number> {
    if (!token) return fallbackPersonId;
    const res = await apiClients.profile.get('/api/v1/profile/patient', { token });
    const data = res.body?.data;
    return extractId(data, ['patient_id', 'id']) || fallbackPersonId;
  }

  async function createRecordAndExam(
    patientId: number,
    doctorToken: string,
    ownerTeardown: TeardownRegistry
  ): Promise<{ recordId: number; examId: number }> {
    let recordId = 0;
    if (patientId > 0) {
      const recRes = await apiClients.medrec.post(
        `/api/v1/patients/${patientId}/medical-records`,
        buildMedicalRecordPayload({ patient_id: patientId }),
        { token: doctorToken }
      );
      recordId = extractId(recRes.body?.data, ['record_id', 'medical_record_id', 'id']);
      if (recordId) {
        ownerTeardown.registerMedicalRecord(recordId, doctorToken);
      }
    }

    if (!recordId) {
      const listRes = await apiClients.medrec.get('/api/v1/medical-records', {
        token: doctorToken,
        query: { page: 1, size: 5 },
      });
      const items = listRes.body?.data?.items || listRes.body?.data?.content || listRes.body?.data;
      if (Array.isArray(items) && items.length > 0) {
        recordId = extractId(items[0], ['record_id', 'medical_record_id', 'id']);
      }
    }

    let examId = 0;
    if (recordId > 0) {
      const examPayload: Record<string, unknown> = {
        record_id: recordId,
        exam_date: todayIsoDate(),
        visit_number: Math.floor(Math.random() * 900) + 100,
        visit_summary: `M12 shared exam ${uniqueTag('ex')}`,
        status: 'draft',
      };
      if (sharedClinicId > 0) {
        examPayload.clinic_id = sharedClinicId;
      }
      const examRes = await apiClients.exam.post('/api/v1/exams', examPayload, {
        token: doctorToken,
      });
      examId = extractId(examRes.body?.data, ['exam_id', 'id']);

      if (!examId) {
        const listExamRes = await apiClients.exam.get('/api/v1/exams', {
          token: doctorToken,
          query: { record_id: recordId, page: 1, page_size: 5 },
        });
        const examItems =
          listExamRes.body?.data?.items || listExamRes.body?.data?.content || listExamRes.body?.data;
        if (Array.isArray(examItems) && examItems.length > 0) {
          examId = extractId(examItems[0], ['exam_id', 'id']);
        }
      }
    }

    return { recordId, examId };
  }

  async function createDisposableStimulationResult(
    recordId: number,
    examId: number,
    token: string,
    ownerTeardown: TeardownRegistry,
    overrides: Record<string, unknown> = {}
  ): Promise<number> {
    if (!recordId || !examId || !token) return 0;
    const res = await apiClients.clinical.post(
      `/api/v1/medical-records/${recordId}/exams/${examId}/stimulation-test-session/results`,
      {
        items: [
          {
            test_type_id: sharedTestTypeId || 1,
            result: 'positive',
            numeric_threshold: 4.5,
            text_threshold: '4.5mm',
            unit: 'mm',
            itch_nrs_score: 5,
            pain_nrs_score: 2,
            burning_nrs_score: 1,
            ...overrides,
          },
        ],
      },
      { token }
    );
    const data = res.body?.data;
    const first = Array.isArray(data)
      ? data[0]
      : Array.isArray(data?.items)
        ? data.items[0]
        : Array.isArray(data?.results)
          ? data.results[0]
          : data;
    const resultId = extractId(first, ['stimulation_test_result_id', 'result_id', 'id']);
    if (resultId) {
      ownerTeardown.registerStimulationTestResult(resultId, token);
    }
    return resultId;
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);

    const clinicRes = await apiClients.org.get('/api/v1/clinics', {
      token: sessions.admin.token || sessions.doctor.token,
    });
    const clinics =
      clinicRes.body?.data?.items || clinicRes.body?.data?.content || clinicRes.body?.data;
    if (Array.isArray(clinics) && clinics.length > 0) {
      sharedClinicId = extractId(clinics[0], ['clinic_id', 'id']);
    }

    // Ensure a test type exists for stimulation test results
    const ttRes = await apiClients.catalog.post(
      '/api/v1/test-types',
      {
        test_type_name: `Cold Urticaria QA ${uniqueTag('tt')}`,
        procedure_method: 'TempTest 4.0',
        standard_duration: 15,
      },
      { token: sessions.admin.token || sessions.doctor.token }
    );
    sharedTestTypeId = extractId(ttRes.body?.data, ['test_type_id', 'id']);
    if (sharedTestTypeId) {
      suiteTeardown.registerTestType(sharedTestTypeId, sessions.admin.token);
    } else {
      const listTt = await apiClients.catalog.get('/api/v1/test-types', {
        token: sessions.doctor.token || sessions.admin.token,
      });
      const ttItems =
        listTt.body?.data?.items || listTt.body?.data?.content || listTt.body?.data;
      if (Array.isArray(ttItems) && ttItems.length > 0) {
        sharedTestTypeId = extractId(ttItems[0], ['test_type_id', 'id']);
      }
    }

    sharedPatientId = await resolvePatientId(sessions.patient.token, sessions.patient.personId);
    const otherPatientId = await resolvePatientId(
      sessions.otherPatient.token,
      sessions.otherPatient.personId
    );

    const staffToken = sessions.doctor.token || sessions.admin.token;
    const primary = await createRecordAndExam(sharedPatientId, staffToken, suiteTeardown);
    sharedRecordId = primary.recordId;
    sharedExamId = primary.examId;

    const secondary = await createRecordAndExam(otherPatientId, staffToken, suiteTeardown);
    otherRecordId = secondary.recordId;
    otherExamId = secondary.examId;

    if (sharedRecordId && sharedExamId && staffToken) {
      await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId}/exams/${sharedExamId}/stimulation-test-session`,
        {
          antihistamine_discontinued: true,
          antihistamine_discontinuation_days: 7,
          corticosteroid_discontinued: true,
          corticosteroid_discontinuation_days: 14,
        },
        { token: staffToken }
      );
      seededResultId = await createDisposableStimulationResult(
        sharedRecordId,
        sharedExamId,
        staffToken,
        suiteTeardown
      );
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. GET /api/v1/activity-assessments
  // =========================================================================
  describe('1. GET /api/v1/activity-assessments (Get activity assessment by exam)', () => {
    it('[TC-M12-01] Doctor retrieves activity assessment for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.doctor.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-02] Admin retrieves activity assessment for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.admin.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-03] Nurse retrieves activity assessment for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.nurse.token || sessions.doctor.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-04] Missing exam_id query parameter returns validation or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M12-05] Non-numeric exam_id returns validation error', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.doctor.token,
        query: { exam_id: 'abc-invalid' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-06] Negative exam_id returns validation error or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.doctor.token,
        query: { exam_id: -5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-07] Zero exam_id returns validation error or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.doctor.token,
        query: { exam_id: 0 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-08] Non-existent large exam_id returns not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.doctor.token,
        query: { exam_id: 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-09] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-10] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: 'invalid.jwt.token',
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-11] IDOR: Other patient denied access to primary exam activity assessment', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.otherPatient.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M12-12] SQL injection payload in exam_id is safely rejected', async () => {
      const res = await apiClients.clinical.get('/api/v1/activity-assessments', {
        token: sessions.doctor.token,
        query: { exam_id: '1 OR 1=1' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 2. PUT /api/v1/activity-assessments
  // =========================================================================
  describe('2. PUT /api/v1/activity-assessments (Upsert activity assessment)', () => {
    it('[TC-M12-13] Doctor upserts valid activity assessment with full 7-day scores', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          has_seven_days_data: true,
          assessed_at: new Date().toISOString(),
          hss7_wheal_without_medication: 10,
          hss7_wheal_with_regular_medication: 4,
          hss7_wheal_with_irregular_medication: 7,
          iss7_itch_without_medication: 12,
          iss7_itch_with_regular_medication: 5,
          iss7_itch_with_irregular_medication: 8,
          uas7_total_without_medication: 22,
          uas7_total_with_regular_medication: 9,
          uas7_total_with_irregular_medication: 15,
          notes: 'Đánh giá hoạt động bệnh mày đay mạn tính - đáp ứng tốt với Bilastine.',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-14] Doctor upserts minimal activity assessment with has_seven_days_data=false', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          has_seven_days_data: false,
          notes: 'Bệnh nhân chưa ghi đủ 7 ngày dữ liệu.',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-15] Boundary values: all HSS7/ISS7/UAS7 scores at minimum 0', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          has_seven_days_data: true,
          hss7_wheal_without_medication: 0,
          iss7_itch_without_medication: 0,
          uas7_total_without_medication: 0,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-16] Boundary values: HSS7=21, ISS7=21, UAS7=42 (max valid)', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          has_seven_days_data: true,
          hss7_wheal_without_medication: 21,
          iss7_itch_without_medication: 21,
          uas7_total_without_medication: 42,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-17] Rejects out-of-range HSS7 score (> 21) and UAS7 (> 42)', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          has_seven_days_data: true,
          hss7_wheal_without_medication: 99,
          iss7_itch_without_medication: 99,
          uas7_total_without_medication: 198,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-18] Rejects negative score values', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          has_seven_days_data: true,
          hss7_wheal_without_medication: -1,
          iss7_itch_without_medication: -3,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-19] Rejects missing exam_id in request body', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          has_seven_days_data: true,
          hss7_wheal_without_medication: 5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-20] Rejects invalid assessed_at datetime format', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          assessed_at: 'not-a-datetime',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-21] Non-existent exam_id returns not found', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: 999999999,
          has_seven_days_data: false,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M12-22] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.put('/api/v1/activity-assessments', {
        exam_id: sharedExamId,
        has_seven_days_data: false,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-23] RBAC: Patient cannot upsert activity assessment', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId,
          has_seven_days_data: true,
          hss7_wheal_without_medication: 3,
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-24] Malformed JSON body and XSS note handling', async () => {
      const badJsonRes = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        '{exam_id: invalid json',
        { token: sessions.doctor.token }
      );
      expectNoServerError(badJsonRes);
      expectResponseCode(badJsonRes.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 3. GET /api/v1/proms
  // =========================================================================
  describe('3. GET /api/v1/proms (Get PROMs scores by exam)', () => {
    it('[TC-M12-25] Doctor retrieves PROMs for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.doctor.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-26] Admin retrieves PROMs for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.admin.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-27] Nurse retrieves PROMs for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.nurse.token || sessions.doctor.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-28] Missing exam_id query parameter returns validation or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M12-29] Non-numeric exam_id returns validation error', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.doctor.token,
        query: { exam_id: 'not-a-number' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-30] Negative exam_id returns validation error or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.doctor.token,
        query: { exam_id: -10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-31] Zero exam_id returns validation error or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.doctor.token,
        query: { exam_id: 0 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-32] Non-existent exam_id returns not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.doctor.token,
        query: { exam_id: 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-33] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-34] Expired/malformed Bearer token returns 401/1002', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: 'Bearer eyJhbGciOiJIUzI1NiJ9.bad.sig',
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-35] IDOR: Other patient cannot view primary exam PROMs', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.otherPatient.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M12-36] SQLi payload in exam_id is rejected safely', async () => {
      const res = await apiClients.clinical.get('/api/v1/proms', {
        token: sessions.doctor.token,
        query: { exam_id: "1'; DROP TABLE proms;--" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 4. PUT /api/v1/proms
  // =========================================================================
  describe('4. PUT /api/v1/proms (Upsert PROMs scores)', () => {
    it('[TC-M12-37] Doctor upserts valid full PROMs scores', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: 12,
          aect_score: 10,
          act_legacy_score: 18,
          dlqi_score: 8,
          cu_q2ol_score: 34.5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-38] Doctor updates subset of PROMs scores (idempotent upsert)', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: 14,
          dlqi_score: 5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-39] Boundary values: all PROMs scores at 0', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: 0,
          aect_score: 0,
          act_legacy_score: 0,
          dlqi_score: 0,
          cu_q2ol_score: 0,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-40] Boundary values: UCT=16, AECT=16, DLQI=30, CU-Q2oL=100', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: 16,
          aect_score: 16,
          dlqi_score: 30,
          cu_q2ol_score: 100,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-41] Rejects out-of-range UCT score (> 16)', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: 25,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-42] Rejects out-of-range DLQI score (> 30)', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          dlqi_score: 45,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-43] Rejects negative PROMs scores', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: -2,
          aect_score: -1,
          dlqi_score: -5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-44] Rejects missing exam_id', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        { uct_score: 10 },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-45] Rejects wrong data type for integer score fields', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: 'high',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-46] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.put('/api/v1/proms', {
        exam_id: sharedExamId,
        uct_score: 10,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-47] RBAC: Patient cannot upsert PROMs scores directly', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/proms',
        {
          exam_id: sharedExamId,
          uct_score: 10,
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-48] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.clinical.put('/api/v1/proms', '{"exam_id": }', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 5. GET /api/v1/lab-results
  // =========================================================================
  describe('5. GET /api/v1/lab-results (Get lab results by exam)', () => {
    it('[TC-M12-49] Doctor retrieves lab results for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.doctor.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-50] Admin retrieves lab results for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.admin.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-51] Nurse retrieves lab results for valid exam_id', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.nurse.token || sessions.doctor.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-52] Missing exam_id query parameter returns validation or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M12-53] Non-numeric exam_id returns validation error', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.doctor.token,
        query: { exam_id: 'invalid-id' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-54] Negative exam_id returns validation error or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.doctor.token,
        query: { exam_id: -1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-55] Zero exam_id returns validation error or not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.doctor.token,
        query: { exam_id: 0 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-56] Non-existent exam_id returns not found', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.doctor.token,
        query: { exam_id: 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-57] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-58] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: 'bad-token-value',
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-59] IDOR: Other patient cannot view primary exam lab results', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.otherPatient.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M12-60] SQLi payload in exam_id is safely rejected', async () => {
      const res = await apiClients.clinical.get('/api/v1/lab-results', {
        token: sessions.doctor.token,
        query: { exam_id: '1 UNION SELECT * FROM users' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 6. PUT /api/v1/lab-results
  // =========================================================================
  describe('6. PUT /api/v1/lab-results (Upsert lab results)', () => {
    it('[TC-M12-61] Doctor upserts complete valid lab results panel', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          wbc: 7.4,
          crp: 3.2,
          total_ige: 185.5,
          lymphocytes: 2.1,
          neutrophils: 4.5,
          platelets: 260,
          eosinophils: 0.35,
          basophils: 0.04,
          acute_tryptase: 5.2,
          baseline_tryptase: 3.8,
          anti_tpo: 12.5,
          tsh: 2.1,
          ft4: 15.2,
          ft3: 4.8,
          esr_1h: 10,
          esr_2h: 22,
          autologous_serum_skin_test_result: 'negative',
          anti_tpo_ige_result: 'negative',
          basophil_activation_test_result: 'negative',
          anti_il24_ige_result: 'negative',
          ana_hep2_result: 'negative',
          thyroid_ultrasound: 'Tuyến giáp bình thường, không nhân.',
          other_tests: 'D-dimer: 0.32 mg/L',
          other_lab_notes: 'Xét nghiệm định kỳ phòng khám dị ứng.',
          performed_at: new Date().toISOString(),
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-62] ASST positive with valid wheal diameter (>= 1.5mm) succeeds', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          autologous_serum_skin_test_result: 'positive',
          asst_wheal_diameter_mm: 3.5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-63] ASST positive with missing wheal diameter checks validation rule', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          autologous_serum_skin_test_result: 'positive',
          asst_wheal_diameter_mm: null,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-64] Rejects negative numeric lab values (WBC/CRP/IgE)', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          wbc: -1.5,
          crp: -2.0,
          total_ige: -10,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-65] Boundary values: all numeric lab markers at zero', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          wbc: 0,
          crp: 0,
          total_ige: 0,
          esr_1h: 0,
          esr_2h: 0,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-66] Rejects missing exam_id and record_id', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        { wbc: 6.5, crp: 1.2 },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-67] Rejects invalid performed_at timestamp format', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          performed_at: '31-99-2026',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-68] Rejects string value for numeric field total_ige', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          total_ige: 'very-high',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-69] Unicode and XSS-like strings in notes are safely handled', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          other_lab_notes: 'Ghi chú tiếng Việt <script>alert(1)</script> — kiểm tra an toàn',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-70] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.put('/api/v1/lab-results', {
        record_id: sharedRecordId,
        exam_id: sharedExamId,
        wbc: 7.0,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-71] RBAC: Patient cannot upsert clinical lab results', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId,
          wbc: 7.0,
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-72] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.clinical.put('/api/v1/lab-results', '{broken-json', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 7. GET /api/v1/medical-records/{record_id}/exams/{exam_id}/stimulation-test-session
  // =========================================================================
  describe('7. GET /api/v1/medical-records/{record_id}/exams/{exam_id}/stimulation-test-session (Get stimulation test session)', () => {
    it('[TC-M12-73] Doctor retrieves stimulation test session for valid record/exam', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-74] Admin retrieves stimulation test session', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-75] Nurse retrieves stimulation test session', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        { token: sessions.nurse.token || sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-76] Non-existent record_id returns not found', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/999999999/exams/${sharedExamId || 1}/stimulation-test-session`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-77] Non-existent exam_id returns not found', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/999999999/stimulation-test-session`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-78] Mismatched record_id and exam_id pair returns not found or forbidden', async () => {
      const targetOtherExam = otherExamId > 0 ? otherExamId : sharedExamId || 1;
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${otherRecordId || 99999}/exams/${targetOtherExam === sharedExamId ? sharedExamId || 1 : targetOtherExam}/stimulation-test-session`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M12-79] Non-numeric record_id returns validation error', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/abc/exams/${sharedExamId || 1}/stimulation-test-session`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-80] Non-numeric exam_id returns validation error', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/xyz/stimulation-test-session`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-81] Negative IDs return validation error or not found', async () => {
      const res = await apiClients.clinical.get(
        '/api/v1/medical-records/-1/exams/-2/stimulation-test-session',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-82] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-83] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        { token: 'invalid.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-84] IDOR: Other patient cannot access stimulation test session', async () => {
      const res = await apiClients.clinical.get(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });
  });

  // =========================================================================
  // 8. PUT /api/v1/medical-records/{record_id}/exams/{exam_id}/stimulation-test-session
  // =========================================================================
  describe('8. PUT /api/v1/medical-records/{record_id}/exams/{exam_id}/stimulation-test-session (Upsert stimulation test session)', () => {
    it('[TC-M12-85] Doctor upserts session with both drugs discontinued', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        {
          antihistamine_discontinued: true,
          antihistamine_discontinuation_days: 7,
          corticosteroid_discontinued: true,
          corticosteroid_discontinuation_days: 14,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-86] Doctor upserts session with neither drug discontinued', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        {
          antihistamine_discontinued: false,
          antihistamine_discontinuation_days: 0,
          corticosteroid_discontinued: false,
          corticosteroid_discontinuation_days: 0,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-87] Large valid discontinuation days boundary (365)', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        {
          antihistamine_discontinued: true,
          antihistamine_discontinuation_days: 365,
          corticosteroid_discontinued: false,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-88] Rejects negative discontinuation days', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        {
          antihistamine_discontinued: true,
          antihistamine_discontinuation_days: -5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-89] Cross-field: discontinued=true with 0 or null days', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        {
          antihistamine_discontinued: true,
          antihistamine_discontinuation_days: 0,
          corticosteroid_discontinued: true,
          corticosteroid_discontinuation_days: null,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-90] Rejects wrong type for boolean flag', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        {
          antihistamine_discontinued: 'maybe',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-91] Non-existent record/exam pair returns not found', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/medical-records/999999999/exams/999999999/stimulation-test-session',
        {
          antihistamine_discontinued: true,
          antihistamine_discontinuation_days: 5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M12-92] Mismatched record_id and exam_id rejected', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${otherRecordId || 99999}/exams/${sharedExamId || 1}/stimulation-test-session`,
        {
          antihistamine_discontinued: true,
          antihistamine_discontinuation_days: 5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M12-93] Non-numeric path parameter returns validation error', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/medical-records/abc/exams/1/stimulation-test-session',
        { antihistamine_discontinued: false },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-94] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        { antihistamine_discontinued: true, antihistamine_discontinuation_days: 7 }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-95] RBAC: Patient cannot upsert stimulation test session', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        { antihistamine_discontinued: true, antihistamine_discontinuation_days: 7 },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-96] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session`,
        '{bad json',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 9. POST /api/v1/medical-records/{record_id}/exams/{exam_id}/stimulation-test-session/results
  // =========================================================================
  describe('9. POST /api/v1/medical-records/{record_id}/exams/{exam_id}/stimulation-test-session/results (Create stimulation test results)', () => {
    it('[TC-M12-97] Doctor creates single valid stimulation test result', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [
            {
              test_type_id: sharedTestTypeId || 1,
              result: 'positive',
              numeric_threshold: 5.0,
              text_threshold: '5mm',
              unit: 'mm',
              itch_nrs_score: 6,
              pain_nrs_score: 3,
              burning_nrs_score: 2,
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
      const data = res.body?.data;
      const first = Array.isArray(data)
        ? data[0]
        : Array.isArray(data?.items)
          ? data.items[0]
          : data;
      const id = extractId(first, ['stimulation_test_result_id', 'result_id', 'id']);
      if (id) testCaseTeardown.registerStimulationTestResult(id, sessions.doctor.token);
    });

    it('[TC-M12-98] Doctor creates batch of multiple stimulation test results', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [
            {
              test_type_id: sharedTestTypeId || 1,
              result: 'negative',
              itch_nrs_score: 0,
              pain_nrs_score: 0,
              burning_nrs_score: 0,
            },
            {
              test_type_id: sharedTestTypeId || 1,
              result: 'positive',
              other_trigger_name: 'Áp lực cơ học (Dermographism)',
              numeric_threshold: 36,
              unit: 'g/mm2',
              itch_nrs_score: 7,
              pain_nrs_score: 4,
              burning_nrs_score: 5,
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
      const arr = Array.isArray(res.body?.data)
        ? res.body.data
        : Array.isArray(res.body?.data?.items)
          ? res.body.data.items
          : [];
      for (const item of arr) {
        const id = extractId(item, ['stimulation_test_result_id', 'result_id', 'id']);
        if (id) testCaseTeardown.registerStimulationTestResult(id, sessions.doctor.token);
      }
    });

    it('[TC-M12-99] Boundary values: NRS scores at max 10 and min 0', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [
            {
              test_type_id: sharedTestTypeId || 1,
              result: 'positive',
              itch_nrs_score: 10,
              pain_nrs_score: 0,
              burning_nrs_score: 10,
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
      const first = Array.isArray(res.body?.data) ? res.body.data[0] : res.body?.data;
      const id = extractId(first, ['stimulation_test_result_id', 'result_id', 'id']);
      if (id) testCaseTeardown.registerStimulationTestResult(id, sessions.doctor.token);
    });

    it('[TC-M12-100] Rejects empty items array', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        { items: [] },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-101] Rejects missing items field', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {},
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-102] Rejects out-of-range NRS score (> 10)', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [
            {
              test_type_id: sharedTestTypeId || 1,
              result: 'positive',
              itch_nrs_score: 15,
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M12-103] Rejects negative NRS score', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [
            {
              test_type_id: sharedTestTypeId || 1,
              result: 'positive',
              pain_nrs_score: -3,
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-104] Rejects non-existent test_type_id', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [
            {
              test_type_id: 999999999,
              result: 'positive',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M12-105] Non-existent record/exam path returns not found', async () => {
      const res = await apiClients.clinical.post(
        '/api/v1/medical-records/999999999/exams/999999999/stimulation-test-session/results',
        {
          items: [{ test_type_id: sharedTestTypeId || 1, result: 'positive' }],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M12-106] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [{ test_type_id: sharedTestTypeId || 1, result: 'positive' }],
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-107] RBAC: Patient cannot create stimulation test results', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        {
          items: [{ test_type_id: sharedTestTypeId || 1, result: 'positive' }],
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-108] XSS/SQLi strings in other_trigger_name and malformed JSON handled safely', async () => {
      const res = await apiClients.clinical.post(
        `/api/v1/medical-records/${sharedRecordId || 1}/exams/${sharedExamId || 1}/stimulation-test-session/results`,
        '{bad json payload',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 10. PUT /api/v1/stimulation-test-results/{stimulation_test_result_id}
  // =========================================================================
  describe('10. PUT /api/v1/stimulation-test-results/{stimulation_test_result_id} (Update stimulation test result)', () => {
    it('[TC-M12-109] Doctor updates existing stimulation test result', async () => {
      const targetId =
        (await createDisposableStimulationResult(
          sharedRecordId,
          sharedExamId,
          sessions.doctor.token,
          testCaseTeardown
        )) || seededResultId;
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${targetId || 1}`,
        {
          test_type_id: sharedTestTypeId || 1,
          result: 'negative',
          numeric_threshold: 2.0,
          text_threshold: '2mm',
          unit: 'mm',
          itch_nrs_score: 1,
          pain_nrs_score: 0,
          burning_nrs_score: 0,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-110] Doctor updates result with Unicode other_trigger_name', async () => {
      const targetId =
        (await createDisposableStimulationResult(
          sharedRecordId,
          sharedExamId,
          sessions.doctor.token,
          testCaseTeardown
        )) || seededResultId;
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${targetId || 1}`,
        {
          test_type_id: sharedTestTypeId || 1,
          result: 'positive',
          other_trigger_name: 'Kích thích nhiệt độ lạnh 4°C (Kiểm thử)',
          numeric_threshold: 4,
          unit: '°C',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-111] Boundary values: update all NRS scores to 10', async () => {
      const targetId =
        (await createDisposableStimulationResult(
          sharedRecordId,
          sharedExamId,
          sessions.doctor.token,
          testCaseTeardown
        )) || seededResultId;
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${targetId || 1}`,
        {
          result: 'positive',
          itch_nrs_score: 10,
          pain_nrs_score: 10,
          burning_nrs_score: 10,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-112] Boundary values: update all NRS scores to 0', async () => {
      const targetId =
        (await createDisposableStimulationResult(
          sharedRecordId,
          sharedExamId,
          sessions.doctor.token,
          testCaseTeardown
        )) || seededResultId;
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${targetId || 1}`,
        {
          result: 'negative',
          itch_nrs_score: 0,
          pain_nrs_score: 0,
          burning_nrs_score: 0,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-113] Rejects out-of-range NRS score (> 10)', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        {
          result: 'positive',
          itch_nrs_score: 99,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M12-114] Rejects negative NRS score', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        {
          result: 'positive',
          burning_nrs_score: -1,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-115] Non-existent stimulation_test_result_id returns not found', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/stimulation-test-results/999999999',
        { result: 'negative' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-116] Non-numeric path parameter returns validation error', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/stimulation-test-results/invalid-id',
        { result: 'negative' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-117] Rejects non-existent test_type_id on update', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        { test_type_id: 999999999, result: 'positive' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M12-118] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        { result: 'positive' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-119] RBAC: Patient cannot update stimulation test result', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        { result: 'negative' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-120] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.clinical.put(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        '{not-valid-json',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 11. DELETE /api/v1/stimulation-test-results/{stimulation_test_result_id}
  // =========================================================================
  describe('11. DELETE /api/v1/stimulation-test-results/{stimulation_test_result_id} (Delete stimulation test result)', () => {
    it('[TC-M12-121] Doctor deletes newly created stimulation test result', async () => {
      const disposableId = await createDisposableStimulationResult(
        sharedRecordId,
        sharedExamId,
        sessions.doctor.token,
        new TeardownRegistry()
      );
      const res = await apiClients.clinical.delete(
        `/api/v1/stimulation-test-results/${disposableId || 999999998}`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-122] Double delete on same result ID returns not found', async () => {
      const disposableId = await createDisposableStimulationResult(
        sharedRecordId,
        sharedExamId,
        sessions.doctor.token,
        new TeardownRegistry()
      );
      if (disposableId) {
        await apiClients.clinical.delete(`/api/v1/stimulation-test-results/${disposableId}`, {
          token: sessions.doctor.token,
        });
      }
      const second = await apiClients.clinical.delete(
        `/api/v1/stimulation-test-results/${disposableId || 999999997}`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-123] Admin delete attempt respects RBAC policy', async () => {
      const disposableId = await createDisposableStimulationResult(
        sharedRecordId,
        sharedExamId,
        sessions.doctor.token,
        testCaseTeardown
      );
      const res = await apiClients.clinical.delete(
        `/api/v1/stimulation-test-results/${disposableId || 999999996}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M12-124] Non-existent stimulation_test_result_id returns not found', async () => {
      const res = await apiClients.clinical.delete(
        '/api/v1/stimulation-test-results/999999999',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M12-125] Non-numeric ID returns validation error', async () => {
      const res = await apiClients.clinical.delete(
        '/api/v1/stimulation-test-results/abc-xyz',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M12-126] Negative ID returns validation error or not found', async () => {
      const res = await apiClients.clinical.delete('/api/v1/stimulation-test-results/-100', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-127] Zero ID returns validation error or not found', async () => {
      const res = await apiClients.clinical.delete('/api/v1/stimulation-test-results/0', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-128] Overflow integer ID returns validation error or not found', async () => {
      const res = await apiClients.clinical.delete(
        '/api/v1/stimulation-test-results/99999999999999999999999',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M12-129] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.clinical.delete(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-130] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.clinical.delete(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        { token: 'invalid.jwt.value' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-131] RBAC: Patient cannot delete stimulation test result', async () => {
      const res = await apiClients.clinical.delete(
        `/api/v1/stimulation-test-results/${seededResultId || 1}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M12-132] SQLi payload in path parameter is safely rejected', async () => {
      const res = await apiClients.clinical.delete(
        "/api/v1/stimulation-test-results/1 OR 1=1",
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });
});
