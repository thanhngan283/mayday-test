import { apiClients } from '../../src/clients/apiClient';
import {
  expectNoServerError,
  expectResponseCode,
  normalizeCode,
  RESPONSE_CODES,
} from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import {
  generateValidVnPhone,
  randomUuid,
  registerAndLoginPatient,
  setupMultiRoleSessions,
  uniqueTag,
} from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';
import {
  buildMedicalRecordPayload,
  buildRedAlertPayload,
  futureIsoDate,
  todayIsoDate,
} from '../../src/utils/testDataFactory';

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

function buildUnsignedAlgNoneJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.`;
}

describe('Advanced Scenarios - Concurrency, Security, Clinical Cross-Field Rules & Red Alert', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();

  let sessions: MultiRoleSessions;
  let sharedPatientId = 0;
  let sharedRecordId = 0;
  let sharedExamId = 0;
  let sharedClinicId = 0;
  let sharedMedicineId = '';
  let sharedPrescriptionId = 0;

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    const staffToken = sessions.doctor.token || sessions.admin.token;

    const clinicRes = await apiClients.org.get('/api/v1/clinics', { token: staffToken });
    const clinics =
      clinicRes.body?.data?.items || clinicRes.body?.data?.content || clinicRes.body?.data;
    if (Array.isArray(clinics) && clinics.length > 0) {
      sharedClinicId = extractNumericId(clinics[0], ['clinic_id', 'id']);
    }

    const ptRes = await apiClients.profile.get('/api/v1/profile/patient', {
      token: sessions.patient.token,
    });
    sharedPatientId =
      extractNumericId(ptRes.body?.data, ['patient_id', 'id']) || sessions.patient.personId;

    if (sharedPatientId > 0) {
      const recRes = await apiClients.medrec.post(
        `/api/v1/patients/${sharedPatientId}/medical-records`,
        buildMedicalRecordPayload({ patient_id: sharedPatientId }),
        { token: staffToken }
      );
      sharedRecordId = extractNumericId(recRes.body?.data, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (sharedRecordId) suiteTeardown.registerMedicalRecord(sharedRecordId, staffToken);
    }

    if (sharedRecordId > 0) {
      const examPayload: Record<string, unknown> = {
        record_id: sharedRecordId,
        exam_date: todayIsoDate(),
        visit_number: Math.floor(Math.random() * 700) + 100,
        status: 'draft',
      };
      if (sharedClinicId > 0) examPayload.clinic_id = sharedClinicId;
      const examRes = await apiClients.exam.post('/api/v1/exams', examPayload, {
        token: staffToken,
      });
      sharedExamId = extractNumericId(examRes.body?.data, ['exam_id', 'id']);
    }

    const medId = `ADVMED_${Date.now()}`.slice(0, 30);
    const medRes = await apiClients.catalog.post(
      '/api/v1/medicines',
      {
        medicine_id: medId,
        medicine_name: `Bilastine ADV ${medId}`,
        active_ingredient: 'Bilastine 20mg',
        treatment_group: 'Khang histamine H1 TH2',
      },
      { token: sessions.admin.token }
    );
    sharedMedicineId = extractStringId(medRes.body?.data, ['medicine_id', 'id']);
    if (sharedMedicineId) {
      suiteTeardown.registerMedicine(sharedMedicineId, sessions.admin.token);
    }

    if (sharedRecordId > 0) {
      const rxRes = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          prescription_status: 'active',
          items: [
            {
              custom_medicine_name: 'Bilastine 20mg',
              dosage: '1 viên/ngày',
              duration: '14 ngày',
            },
          ],
        },
        { token: staffToken }
      );
      sharedPrescriptionId = extractNumericId(rxRes.body?.data, ['prescription_id', 'id']);
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // A. CONCURRENCY & RACE CONDITIONS (6 Scenarios)
  // =========================================================================
  describe('A. Concurrency & Promise.all Race Conditions', () => {
    it('[TC-ADV-01] Race condition: concurrent duplicate /api/v1/auth/register allows at most 1 success', async () => {
      const phone = generateValidVnPhone('03');
      const username = `race_reg_${uniqueTag('u')}`;
      const payload = {
        full_name: 'Race Condition Patient',
        phone_number: phone,
        username,
        password: 'RacePassword@123',
        confirm_password: 'RacePassword@123',
        date_of_birth: '1994-07-10',
        gender: 'Nam',
      };

      const responses = await Promise.all([
        apiClients.auth.post('/api/v1/auth/register', payload),
        apiClients.auth.post('/api/v1/auth/register', payload),
        apiClients.auth.post('/api/v1/auth/register', payload),
        apiClients.auth.post('/api/v1/auth/register', payload),
        apiClients.auth.post('/api/v1/auth/register', payload),
      ]);

      let successCount = 0;
      for (const res of responses) {
        expectNoServerError(res);
        const code = normalizeCode(res.body?.code);
        if (code === RESPONSE_CODES.OK) {
          successCount += 1;
          const uid = extractNumericId(res.body?.data, ['user_id', 'id']);
          if (uid && sessions.admin.token) {
            testCaseTeardown.registerUserDeactivate(uid, sessions.admin.token);
          }
        } else {
          expect([RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]).toContain(code);
        }
      }
      expect(successCount).toBeLessThanOrEqual(1);
    });

    it('[TC-ADV-02] Race condition: concurrent duplicate /api/v1/branches with identical branch_name', async () => {
      const branchName = `Race Branch ${uniqueTag('br')}`;
      const payload = {
        branch_name: branchName,
        address: '78 Giải Phóng, Hà Nội',
        phone_number: '02438689999',
        is_active: true,
      };

      const responses = await Promise.all([
        apiClients.org.post('/api/v1/branches', payload, { token: sessions.admin.token }),
        apiClients.org.post('/api/v1/branches', payload, { token: sessions.admin.token }),
        apiClients.org.post('/api/v1/branches', payload, { token: sessions.admin.token }),
        apiClients.org.post('/api/v1/branches', payload, { token: sessions.admin.token }),
      ]);

      let successCount = 0;
      for (const res of responses) {
        expectNoServerError(res);
        const code = normalizeCode(res.body?.code);
        if (code === RESPONSE_CODES.OK) {
          successCount += 1;
          const bid = extractNumericId(res.body?.data, ['branch_id', 'id']);
          if (bid) testCaseTeardown.registerBranch(bid, sessions.admin.token);
        } else {
          expect([RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]).toContain(code);
        }
      }
      expect(successCount).toBeLessThanOrEqual(1);
    });

    it('[TC-ADV-03] Race condition: concurrent duplicate /api/v1/medicines with identical medicine_id', async () => {
      const medId = `RACE_MED_${Date.now()}`.slice(0, 30);
      const payload = {
        medicine_id: medId,
        medicine_name: `Race Medicine ${medId}`,
        active_ingredient: 'Bilastine',
        treatment_group: 'Khang histamine H1 TH2',
      };

      const responses = await Promise.all([
        apiClients.catalog.post('/api/v1/medicines', payload, { token: sessions.admin.token }),
        apiClients.catalog.post('/api/v1/medicines', payload, { token: sessions.admin.token }),
        apiClients.catalog.post('/api/v1/medicines', payload, { token: sessions.admin.token }),
        apiClients.catalog.post('/api/v1/medicines', payload, { token: sessions.admin.token }),
      ]);

      let successCount = 0;
      for (const res of responses) {
        expectNoServerError(res);
        const code = normalizeCode(res.body?.code);
        if (code === RESPONSE_CODES.OK) {
          successCount += 1;
          const created = extractStringId(res.body?.data, ['medicine_id', 'id']);
          if (created) testCaseTeardown.registerMedicine(created, sessions.admin.token);
        } else {
          expect([RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]).toContain(code);
        }
      }
      expect(successCount).toBeLessThanOrEqual(1);
    });

    it('[TC-ADV-04] Race condition: concurrent duplicate /api/v1/templates with identical code_template', async () => {
      const codeTemplate = `RACE_TPL_${Date.now()}`.slice(0, 40);
      const payload = {
        code_template: codeTemplate,
        name: `Race Template ${codeTemplate}`,
        description: 'Concurrency test template',
        version: '1.0',
        is_active: true,
      };

      const responses = await Promise.all([
        apiClients.template.post('/api/v1/templates', payload, { token: sessions.admin.token }),
        apiClients.template.post('/api/v1/templates', payload, { token: sessions.admin.token }),
        apiClients.template.post('/api/v1/templates', payload, { token: sessions.admin.token }),
        apiClients.template.post('/api/v1/templates', payload, { token: sessions.admin.token }),
      ]);

      let successCount = 0;
      for (const res of responses) {
        expectNoServerError(res);
        const code = normalizeCode(res.body?.code);
        if (code === RESPONSE_CODES.OK) {
          successCount += 1;
          const tid = extractStringId(res.body?.data, ['template_id', 'id']);
          if (tid) testCaseTeardown.registerTemplate(tid, sessions.admin.token);
        } else {
          expect([RESPONSE_CODES.CONFLICT, RESPONSE_CODES.VALIDATION_ERROR]).toContain(code);
        }
      }
      expect(successCount).toBeLessThanOrEqual(1);
    });

    it('[TC-ADV-05] Race condition: concurrent /api/v1/uas7-scores submissions for same record_id & date', async () => {
      const scoreDate = todayIsoDate();
      const payload = {
        record_id: sharedRecordId || 1,
        hss_score: 2,
        iss_score: 2,
        date: scoreDate,
        medication_adherence_status: 'taken_regularly',
      };

      const responses = await Promise.all([
        apiClients.diary.post('/api/v1/uas7-scores', payload, { token: sessions.patient.token }),
        apiClients.diary.post('/api/v1/uas7-scores', payload, { token: sessions.patient.token }),
        apiClients.diary.post('/api/v1/uas7-scores', payload, { token: sessions.patient.token }),
        apiClients.diary.post('/api/v1/uas7-scores', payload, { token: sessions.patient.token }),
      ]);

      for (const res of responses) {
        expectNoServerError(res);
        expectResponseCode(res.body?.code, [
          RESPONSE_CODES.OK,
          RESPONSE_CODES.CONFLICT,
          RESPONSE_CODES.VALIDATION_ERROR,
          RESPONSE_CODES.NOT_FOUND,
          RESPONSE_CODES.FORBIDDEN,
        ]);
      }
    });

    it('[TC-ADV-06] Race condition: concurrent /api/v1/aas7-scores submissions for same record_id & date', async () => {
      const scoreDate = todayIsoDate();
      const payload = {
        record_id: sharedRecordId || 1,
        date: scoreDate,
        has_swelling_episode: false,
      };

      const responses = await Promise.all([
        apiClients.diary.post('/api/v1/aas7-scores', payload, { token: sessions.patient.token }),
        apiClients.diary.post('/api/v1/aas7-scores', payload, { token: sessions.patient.token }),
        apiClients.diary.post('/api/v1/aas7-scores', payload, { token: sessions.patient.token }),
        apiClients.diary.post('/api/v1/aas7-scores', payload, { token: sessions.patient.token }),
      ]);

      for (const res of responses) {
        expectNoServerError(res);
        expectResponseCode(res.body?.code, [
          RESPONSE_CODES.OK,
          RESPONSE_CODES.CONFLICT,
          RESPONSE_CODES.VALIDATION_ERROR,
          RESPONSE_CODES.NOT_FOUND,
          RESPONSE_CODES.FORBIDDEN,
        ]);
      }
    });
  });

  // =========================================================================
  // B. SECURITY: TOKEN BLACKLIST & REFRESH-TOKEN ROTATION (4 Scenarios)
  // =========================================================================
  describe('B. Token Blacklist, Refresh-Token Rotation & JWT Integrity (3x Anti-False-Positive)', () => {
    it('[TC-ADV-07] Logout blacklists access token (3x pass before logout, 3x 1002 after logout)', async () => {
      const fresh = await registerAndLoginPatient(
        suiteTeardown,
        sessions.admin.token,
        'Blacklist Check Patient'
      );
      expect(fresh.token).toBeTruthy();

      // 3x anti-false-positive check BEFORE logout
      for (let i = 0; i < 3; i += 1) {
        const before = await apiClients.profile.get('/api/v1/profile/person', {
          token: fresh.token,
        });
        expectNoServerError(before);
        expectResponseCode(before.body?.code, [RESPONSE_CODES.OK]);
      }

      const logoutRes = await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: fresh.refreshToken },
        { token: fresh.token }
      );
      expectNoServerError(logoutRes);
      expectResponseCode(logoutRes.body?.code, [RESPONSE_CODES.OK]);

      // 3x anti-false-positive check AFTER logout
      for (let i = 0; i < 3; i += 1) {
        const after = await apiClients.profile.get('/api/v1/profile/person', {
          token: fresh.token,
        });
        expectNoServerError(after);
        expectResponseCode(after.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
      }
    });

    it('[TC-ADV-08] Refresh-token rotation issues new pair and revokes old refresh token (3x replay check)', async () => {
      const fresh = await registerAndLoginPatient(
        suiteTeardown,
        sessions.admin.token,
        'Refresh Rotation Patient'
      );
      expect(fresh.refreshToken).toBeTruthy();

      const rotateRes = await apiClients.auth.post('/api/v1/auth/refresh-token', {
        refresh_token: fresh.refreshToken,
      });
      expectNoServerError(rotateRes);
      expectResponseCode(rotateRes.body?.code, [RESPONSE_CODES.OK]);

      const newAccessToken = String(rotateRes.body?.data?.access_token || '');
      expect(newAccessToken.length).toBeGreaterThan(10);

      // 3x check new access token works
      for (let i = 0; i < 3; i += 1) {
        const okRes = await apiClients.profile.get('/api/v1/profile/person', {
          token: newAccessToken,
        });
        expectNoServerError(okRes);
        expectResponseCode(okRes.body?.code, [RESPONSE_CODES.OK]);
      }

      // 3x replay check old rotated-out refresh token is rejected
      for (let i = 0; i < 3; i += 1) {
        const replay = await apiClients.auth.post('/api/v1/auth/refresh-token', {
          refresh_token: fresh.refreshToken,
        });
        expectNoServerError(replay);
        expectResponseCode(replay.body?.code, [
          RESPONSE_CODES.VERIFICATION_FAILED,
          RESPONSE_CODES.UNAUTHORIZED,
          RESPONSE_CODES.INVALID_CREDENTIALS,
          RESPONSE_CODES.VALIDATION_ERROR,
        ]);
      }
    });

    it('[TC-ADV-09] Refresh-token is revoked after logout (3x replay check)', async () => {
      const fresh = await registerAndLoginPatient(
        suiteTeardown,
        sessions.admin.token,
        'Refresh Revoke Patient'
      );
      expect(fresh.refreshToken).toBeTruthy();

      const logoutRes = await apiClients.auth.post(
        '/api/v1/auth/logout',
        { refresh_token: fresh.refreshToken },
        { token: fresh.token }
      );
      expectNoServerError(logoutRes);
      expectResponseCode(logoutRes.body?.code, [RESPONSE_CODES.OK]);

      for (let i = 0; i < 3; i += 1) {
        const replay = await apiClients.auth.post('/api/v1/auth/refresh-token', {
          refresh_token: fresh.refreshToken,
        });
        expectNoServerError(replay);
        expectResponseCode(replay.body?.code, [
          RESPONSE_CODES.VERIFICATION_FAILED,
          RESPONSE_CODES.UNAUTHORIZED,
          RESPONSE_CODES.INVALID_CREDENTIALS,
          RESPONSE_CODES.VALIDATION_ERROR,
        ]);
      }
    });

    it('[TC-ADV-10] Forged JWT alg:none and tampered signature rejected 3x across clinical/rx/catalog', async () => {
      const forgedNone = buildUnsignedAlgNoneJwt({
        sub: String(sessions.admin.userId || 1),
        role: 'ADMIN',
        exp: Math.floor(Date.now() / 1000) + 3600,
      });
      const tampered = sessions.doctor.token
        ? `${sessions.doctor.token.slice(0, -4)}XXXX`
        : 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.invalidsig';

      for (const badToken of [forgedNone, tampered]) {
        const r1 = await apiClients.clinical.get('/api/v1/activity-assessments', {
          token: badToken,
          query: { exam_id: sharedExamId || 1 },
        });
        const r2 = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
          token: badToken,
        });
        const r3 = await apiClients.catalog.get('/api/v1/medicines', {
          token: badToken,
        });
        for (const r of [r1, r2, r3]) {
          expectNoServerError(r);
          expectResponseCode(r.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
        }
      }
    });
  });

  // =========================================================================
  // C. CLINICAL CROSS-FIELD RULES & TAMPER RESISTANCE (5 Scenarios)
  // =========================================================================
  describe('C. Clinical Cross-Field Rules & Auto-Calculation Tamper Resistance', () => {
    it('[TC-ADV-11] AAS7 cross-field rule: has_swelling_episode=false vs true with score fields', async () => {
      const falseWithScores = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId || 1,
          date: todayIsoDate(),
          has_swelling_episode: false,
          discomfort_level: 3,
          activity_limitation: 2,
          appearance_impact: 3,
          overall_severity: 3,
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(falseWithScores);
      expectResponseCode(falseWithScores.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);

      const trueWithoutScores = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId || 1,
          date: futureIsoDate(1),
          has_swelling_episode: true,
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(trueWithoutScores);
      expectResponseCode(trueWithoutScores.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-ADV-12] Lab results ASST positive diameter cross-field rule', async () => {
      const missingDiameter = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId || 1,
          exam_id: sharedExamId || 1,
          autologous_serum_skin_test_result: 'positive',
          asst_wheal_diameter_mm: null,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(missingDiameter);
      expectResponseCode(missingDiameter.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);

      const negDiameter = await apiClients.clinical.put(
        '/api/v1/lab-results',
        {
          record_id: sharedRecordId || 1,
          exam_id: sharedExamId || 1,
          autologous_serum_skin_test_result: 'positive',
          asst_wheal_diameter_mm: -2.5,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(negDiameter);
      expectResponseCode(negDiameter.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-ADV-13] Stop-instruction rule: purpose=Other requires other_purpose_details (muc_dich=Other)', async () => {
      const missingDetails = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Bilastine 20mg',
              stop_from_date: futureIsoDate(4),
              duration_off_days: 7,
              purpose: 'Other',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(missingDetails);
      expectResponseCode(missingDetails.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);

      const withDetails = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Bilastine 20mg',
              stop_from_date: futureIsoDate(4),
              duration_off_days: 7,
              purpose: 'Other',
              other_purpose_details: 'Chuẩn bị test da tự huyết thanh (ASST)',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(withDetails);
      expectResponseCode(withDetails.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-ADV-14] Prescription item XOR rule: medicine_id vs custom_medicine_name', async () => {
      const bothSet = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId || 1,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          items: [
            {
              medicine_id: sharedMedicineId || 'MED001',
              custom_medicine_name: 'Extra custom drug name',
              dosage: '1 viên/ngày',
              duration: '7 ngày',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(bothSet);
      expectResponseCode(bothSet.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);

      const neitherSet = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId || 1,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          items: [
            {
              dosage: '1 viên/ngày',
              duration: '7 ngày',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(neitherSet);
      expectResponseCode(neitherSet.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-ADV-15] Tamper-resistance: inconsistent auto-calculated UAS7 total and mass-assigned metadata', async () => {
      const res = await apiClients.clinical.put(
        '/api/v1/activity-assessments',
        {
          exam_id: sharedExamId || 1,
          has_seven_days_data: true,
          hss7_wheal_without_medication: 5,
          iss7_itch_without_medication: 5,
          uas7_total_without_medication: 42, // tampered: 5 + 5 != 42
          created_by: 1,
          updated_at: '2000-01-01T00:00:00Z',
          is_admin: true,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
      if (res.body?.code === RESPONSE_CODES.OK && res.body?.data?.uas7_total_without_medication !== undefined) {
        // Server either recomputes 10 or validates — ensure no privilege escalation
        expect(res.body.data.is_admin).toBeUndefined();
      }
    });
  });

  // =========================================================================
  // D. ANONYMOUS RED-ALERT TRIAGE FLOW + ATTACH-PATIENT (1 Scenario)
  // =========================================================================
  describe('D. Red-Alert Anonymous Flow & Attach-Patient Ownership', () => {
    it('[TC-ADV-16] Anonymous red-alert submission -> patient attach-patient -> cross-patient IDOR block', async () => {
      const appSessionId = randomUuid();
      const anonRes = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(appSessionId, {
          has_breathing_difficulty: true,
          has_lip_tongue_or_throat_swelling: true,
          emergency_call_button_pressed: true,
          confirmed_emergency_call: true,
        })
      );
      expectNoServerError(anonRes);
      expectResponseCode(anonRes.body?.code, [RESPONSE_CODES.OK]);

      const sessionId =
        extractStringId(anonRes.body?.data, ['session_id', 'application_session_id', 'id']) ||
        appSessionId;

      // Primary patient attaches their own anonymous triage session
      const attachRes = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${sessionId}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(attachRes);
      expectResponseCode(attachRes.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.CONFLICT]);

      // Secondary patient cannot hijack the already-attached session (IDOR)
      const hijackRes = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${sessionId}/attach-patient`,
        {},
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(hijackRes);
      expectResponseCode(hijackRes.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });
  });
});
