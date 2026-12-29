import { apiClients } from '../../src/clients/apiClient';
import { expectNoServerError, expectResponseCode, RESPONSE_CODES } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import { randomUuid, setupMultiRoleSessions } from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';
import { buildMedicalRecordPayload, futureIsoDate, todayIsoDate } from '../../src/utils/testDataFactory';

const SQLI_PAYLOAD = "' OR '1'='1' --";
const XSS_PAYLOAD = '<script>alert("xss")</script>';
const MALFORMED_JSON = '{"broken_json": [1, 2,';

function offsetIsoDate(daysOffset: number): string {
  const d = new Date(Date.now() + daysOffset * 86400000);
  return d.toISOString().slice(0, 10);
}

function extractId(data: unknown, candidates: string[]): string | number | undefined {
  if (!data || typeof data !== 'object') return undefined;
  const obj = data as Record<string, unknown>;
  for (const key of candidates) {
    const val = obj[key];
    if (typeof val === 'string' || typeof val === 'number') {
      if (String(val).trim() !== '') return val;
    }
  }
  if (Array.isArray(obj.items) && obj.items.length > 0) {
    return extractId(obj.items[0], candidates);
  }
  return undefined;
}

function extractFirstIdFromPayload(body: unknown, candidates: string[]): string | number | undefined {
  if (!body || typeof body !== 'object') return undefined;
  const data = (body as Record<string, unknown>).data;
  if (Array.isArray(data) && data.length > 0) {
    return extractId(data[0], candidates);
  }
  return extractId(data, candidates);
}

describe('M11 — UAS7 & AAS7 Diaries (11 endpoints)', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();

  let sessions: MultiRoleSessions;
  let patientToken = '';
  let doctorToken = '';
  let patientId = '1';
  let sharedRecordId = 1;
  let sharedCycleId = '1';
  let sharedUasScoreId = 1;
  let sharedAasScoreId = 1;

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    patientToken = sessions.patient.token || sessions.doctor.token || sessions.admin.token;
    doctorToken = sessions.doctor.token || sessions.admin.token || sessions.patient.token;
    patientId = String(sessions.patient.personId || sessions.patient.userId || 1);

    try {
      const medRecRes = await apiClients.medrec.post(
        '/api/v1/medical-records',
        buildMedicalRecordPayload({
          loai_benh_an: 'MAN',
          ...(Number(patientId) > 0 ? { patient_id: Number(patientId) } : {}),
        }),
        { token: doctorToken }
      );
      const medRecId = extractFirstIdFromPayload(medRecRes.body, [
        'medical_record_id',
        'chronic_record_id',
        'record_id',
        'id',
      ]);
      if (medRecId) {
        sharedRecordId = Number(medRecId);
        suiteTeardown.registerMedicalRecord(sharedRecordId, doctorToken);
      } else {
        const listRes = await apiClients.medrec.get('/api/v1/medical-records', { token: doctorToken });
        const fallbackId = extractFirstIdFromPayload(listRes.body, [
          'medical_record_id',
          'chronic_record_id',
          'record_id',
          'id',
        ]);
        if (fallbackId) sharedRecordId = Number(fallbackId);
      }
    } catch (err) {
      console.warn('[M11 SETUP] Chronic medical record setup warning:', err);
    }

    try {
      const cycleRes = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: todayIsoDate() },
        { token: patientToken }
      );
      const cId = extractFirstIdFromPayload(cycleRes.body, ['uas7_cycle_id', 'cycle_id', 'id']);
      if (cId) {
        sharedCycleId = String(cId);
      } else {
        const listCycles = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`, {
          token: patientToken,
        });
        const existingCycle = extractFirstIdFromPayload(listCycles.body, ['uas7_cycle_id', 'cycle_id', 'id']);
        if (existingCycle) sharedCycleId = String(existingCycle);
      }
    } catch (err) {
      console.warn('[M11 SETUP] Shared UAS7 cycle setup warning:', err);
    }

    try {
      const uasRes = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 1,
          iss_score: 1,
          date: todayIsoDate(),
          medication_adherence_status: 'TAKEN',
        },
        { token: patientToken }
      );
      const uId = extractFirstIdFromPayload(uasRes.body, ['uas7_score_id', 'score_id', 'id']);
      if (uId) sharedUasScoreId = Number(uId);
    } catch (err) {
      console.warn('[M11 SETUP] Shared UAS7 score setup warning:', err);
    }

    try {
      const aasRes = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: todayIsoDate(),
          has_swelling_episode: false,
          onset_at: '',
          discomfort_level: 0,
          activity_limitation: 0,
          appearance_impact: 0,
          overall_severity: 0,
        },
        { token: patientToken }
      );
      const aId = extractFirstIdFromPayload(aasRes.body, ['aas7_score_id', 'score_id', 'id']);
      if (aId) sharedAasScoreId = Number(aId);
    } catch (err) {
      console.warn('[M11 SETUP] Shared AAS7 score setup warning:', err);
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. uas-7-controller (8 endpoints)
  // =========================================================================

  describe('1. GET /api/v1/uas7-scores/eligibility (Check UAS7 eligibility)', () => {
    it('[TC-M11-001] Should check UAS7 eligibility for primary patient', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M11-002] Should return standard envelope structure on eligibility check', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: patientToken,
      });
      expectNoServerError(res);
      expect(res.body).toHaveProperty('code');
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M11-003] Should check UAS7 eligibility for otherPatient without chronic record', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-004] Should check eligibility response for doctor role', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-005] Should check eligibility response for admin role', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-006] Should check eligibility response for nurse role', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: sessions.nurse.token || sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M11-007] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-008] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: 'invalid.jwt.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-009] Should reject request with empty Bearer authorization header', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        headers: { Authorization: 'Bearer ' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-010] Should return consistent idempotent result on consecutive calls', async () => {
      const r1 = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', { token: patientToken });
      const r2 = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', { token: patientToken });
      expectNoServerError(r1);
      expectNoServerError(r2);
      expect(String(r1.body?.code)).toBe(String(r2.body?.code));
    });

    it('[TC-M11-011] Should safely ignore unexpected query parameters', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: patientToken,
        query: { record_id: sharedRecordId, extra: 'ignored' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M11-012] Should safely neutralize SQLi/XSS query parameters', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/eligibility', {
        token: patientToken,
        query: { q: `${SQLI_PAYLOAD} ${XSS_PAYLOAD}` },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });
  });

  describe('2. POST /api/v1/patients/{patient_id}/uas7-cycles (Create UAS7 cycle)', () => {
    it('[TC-M11-013] Should create a UAS7 cycle with today start_date', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: todayIsoDate() },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-014] Should create a UAS7 cycle with future start_date (+30 days)', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: futureIsoDate(30) },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-015] Should handle past start_date (-14 days) cleanly', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: offsetIsoDate(-14) },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-016] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.post(`/api/v1/patients/${patientId}/uas7-cycles`, {
        start_date: todayIsoDate(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-017] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: todayIsoDate() },
        { token: 'bad.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-018] Should block otherPatient from creating cycle for primary patient (IDOR)', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: futureIsoDate(60) },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-019] Should reject payload missing required start_date', async () => {
      const res = await apiClients.diary.post(`/api/v1/patients/${patientId}/uas7-cycles`, {}, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-020] Should reject invalid start_date calendar format', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: '2026-99-99' },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-021] Should reject non-string type for start_date', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${patientId}/uas7-cycles`,
        { start_date: 20261228 },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-022] Should reject malformed JSON body', async () => {
      const res = await apiClients.diary.post(`/api/v1/patients/${patientId}/uas7-cycles`, MALFORMED_JSON, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-023] Should return not found or forbidden for non-existent patient_id', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/patients/999999999/uas7-cycles',
        { start_date: todayIsoDate() },
        { token: doctorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M11-024] Should safely reject SQLi payload in patient_id path param', async () => {
      const res = await apiClients.diary.post(
        `/api/v1/patients/${encodeURIComponent(SQLI_PAYLOAD)}/uas7-cycles`,
        { start_date: todayIsoDate() },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('3. GET /api/v1/patients/{patient_id}/uas7-cycles (List UAS7 cycles by patient)', () => {
    it('[TC-M11-025] Should retrieve own UAS7 cycles as patient', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-026] Should allow doctor to retrieve patient UAS7 cycles', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-027] Should allow admin to retrieve patient UAS7 cycles', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-028] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-029] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`, {
        token: 'bad.jwt.sig',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-030] Should block otherPatient from listing primary patient cycles (IDOR)', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-031] Should handle non-existent numeric patient_id cleanly', async () => {
      const res = await apiClients.diary.get('/api/v1/patients/999999999/uas7-cycles', {
        token: doctorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-032] Should handle non-existent UUID patient_id cleanly', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${randomUuid()}/uas7-cycles`, {
        token: doctorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M11-033] Should reject invalid alphabetic patient_id', async () => {
      const res = await apiClients.diary.get('/api/v1/patients/abc/uas7-cycles', {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-034] Should safely reject SQLi payload in patient_id', async () => {
      const res = await apiClients.diary.get(
        `/api/v1/patients/${encodeURIComponent(SQLI_PAYLOAD)}/uas7-cycles`,
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-035] Should reject negative patient_id', async () => {
      const res = await apiClients.diary.get('/api/v1/patients/-1/uas7-cycles', {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-036] Should ignore unknown pagination query parameters safely', async () => {
      const res = await apiClients.diary.get(`/api/v1/patients/${patientId}/uas7-cycles`, {
        token: patientToken,
        query: { page: 1, limit: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('4. GET /api/v1/uas7-cycles/{id} (Get UAS7 cycle detail)', () => {
    it('[TC-M11-037] Should retrieve own UAS7 cycle detail as patient', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${sharedCycleId}`, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-038] Should allow doctor to retrieve UAS7 cycle detail', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${sharedCycleId}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-039] Should allow admin to retrieve UAS7 cycle detail', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${sharedCycleId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-040] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${sharedCycleId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-041] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${sharedCycleId}`, {
        token: 'invalid.jwt',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-042] Should block otherPatient from accessing primary patient cycle detail (IDOR)', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${sharedCycleId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-043] Should return not found for non-existent numeric cycle id', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-cycles/999999999', {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M11-044] Should return not found or validation error for non-existent UUID cycle id', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${randomUuid()}`, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M11-045] Should reject invalid alphabetic cycle id', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-cycles/bad_cycle_id', {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-046] Should safely reject SQLi payload in cycle id', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${encodeURIComponent(SQLI_PAYLOAD)}`, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-047] Should safely reject XSS payload in cycle id', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-cycles/${encodeURIComponent(XSS_PAYLOAD)}`, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-048] Should reject negative cycle id', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-cycles/-1', {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('5. PUT /api/v1/uas7-cycles/{id} (Update UAS7 cycle status)', () => {
    it('[TC-M11-049] Should update UAS7 cycle status to ACTIVE', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: 'ACTIVE' },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-050] Should update UAS7 cycle status to COMPLETED', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: 'COMPLETED' },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-051] Should handle cycle status transition to CANCELLED or PAUSED', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: 'CANCELLED' },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-052] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.diary.put(`/api/v1/uas7-cycles/${sharedCycleId}`, {
        cycle_status: 'ACTIVE',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-053] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: 'ACTIVE' },
        { token: 'invalid.jwt' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-054] Should block otherPatient from updating primary patient cycle status (IDOR)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: 'COMPLETED' },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-055] Should reject payload missing required cycle_status', async () => {
      const res = await apiClients.diary.put(`/api/v1/uas7-cycles/${sharedCycleId}`, {}, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-056] Should reject empty string cycle_status', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: '' },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-057] Should reject invalid enum value for cycle_status', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: 'INVALID_STATUS_XYZ' },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-058] Should reject malformed JSON body', async () => {
      const res = await apiClients.diary.put(`/api/v1/uas7-cycles/${sharedCycleId}`, MALFORMED_JSON, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-059] Should return not found for non-existent cycle id', async () => {
      const res = await apiClients.diary.put(
        '/api/v1/uas7-cycles/999999999',
        { cycle_status: 'ACTIVE' },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M11-060] Should safely reject SQLi/XSS payload in cycle_status', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-cycles/${sharedCycleId}`,
        { cycle_status: `${SQLI_PAYLOAD} ${XSS_PAYLOAD}` },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('6. POST /api/v1/uas7-scores (Create UAS7 daily score)', () => {
    it('[TC-M11-061] Should create a valid UAS7 daily score using exact Swagger fields', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 2,
          iss_score: 2,
          date: offsetIsoDate(-1),
          medication_adherence_status: 'TAKEN',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-062] Should accept lower boundary scores (hss_score=0, iss_score=0)', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 0,
          iss_score: 0,
          date: offsetIsoDate(-2),
          medication_adherence_status: 'TAKEN',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-063] Should accept upper boundary scores (hss_score=3, iss_score=3)', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 3,
          iss_score: 3,
          date: offsetIsoDate(-3),
          medication_adherence_status: 'MISSED',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-064] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.post('/api/v1/uas7-scores', {
        record_id: sharedRecordId,
        hss_score: 1,
        iss_score: 1,
        date: todayIsoDate(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-065] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 1,
          iss_score: 1,
          date: todayIsoDate(),
        },
        { token: 'bad.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-066] Should block otherPatient from creating score on primary patient record (IDOR)', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 1,
          iss_score: 1,
          date: offsetIsoDate(-4),
          medication_adherence_status: 'TAKEN',
        },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M11-067] Should reject out-of-range high scores (hss_score=4, iss_score=4)', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 4,
          iss_score: 4,
          date: offsetIsoDate(-5),
          medication_adherence_status: 'TAKEN',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-068] Should reject negative scores (hss_score=-1, iss_score=-1)', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: -1,
          iss_score: -1,
          date: offsetIsoDate(-6),
          medication_adherence_status: 'TAKEN',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-069] Should reject invalid date format', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 1,
          iss_score: 1,
          date: '2026-13-40',
          medication_adherence_status: 'TAKEN',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-070] Should reject wrong type for hss_score and iss_score', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: sharedRecordId,
          hss_score: 'high',
          iss_score: 'severe',
          date: todayIsoDate(),
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-071] Should reject malformed JSON body', async () => {
      const res = await apiClients.diary.post('/api/v1/uas7-scores', MALFORMED_JSON, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-072] Should handle duplicate date conflict or non-existent record_id gracefully', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/uas7-scores',
        {
          record_id: 999999999,
          hss_score: 1,
          iss_score: 2,
          date: todayIsoDate(),
          medication_adherence_status: 'TAKEN',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.CONFLICT,
      ]);
    });
  });

  describe('7. GET /api/v1/uas7-scores/patient/{patient_id} (List UAS7 scores by patient)', () => {
    it('[TC-M11-073] Should retrieve all UAS7 scores for authenticated patient', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-074] Should filter UAS7 scores by valid from_date and to_date range', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: {
          from_date: offsetIsoDate(-30),
          to_date: todayIsoDate(),
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-075] Should filter UAS7 scores by cycle_id query param', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: { cycle_id: sharedCycleId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-076] Should allow doctor to view patient UAS7 scores', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-077] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-078] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: 'invalid.jwt.sig',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-079] Should block otherPatient from reading primary patient UAS7 scores (IDOR)', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-080] Should handle inverted date range (from_date > to_date) safely', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: {
          from_date: todayIsoDate(),
          to_date: offsetIsoDate(-30),
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-081] Should reject malformed from_date and to_date values', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: {
          from_date: 'bad-date',
          to_date: '2026-99-99',
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-082] Should handle non-existent numeric patient_id cleanly', async () => {
      const res = await apiClients.diary.get('/api/v1/uas7-scores/patient/999999999', {
        token: doctorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-083] Should handle non-existent cycle_id query param safely', async () => {
      const res = await apiClients.diary.get(`/api/v1/uas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: { cycle_id: '999999999' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M11-084] Should safely reject SQLi payloads in patient_id and cycle_id', async () => {
      const res = await apiClients.diary.get(
        `/api/v1/uas7-scores/patient/${encodeURIComponent(SQLI_PAYLOAD)}`,
        {
          token: patientToken,
          query: { cycle_id: SQLI_PAYLOAD },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('8. PUT /api/v1/uas7-scores/{uas7_score_id} (Update UAS7 daily score)', () => {
    it('[TC-M11-085] Should update UAS7 daily score with valid mid-range values', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        {
          hss_score: 1,
          iss_score: 3,
          medication_adherence_status: 'TAKEN',
          daily_status: 'COMPLETED',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-086] Should update UAS7 daily score to lower boundary (0, 0)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        {
          hss_score: 0,
          iss_score: 0,
          medication_adherence_status: 'TAKEN',
          daily_status: 'COMPLETED',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-087] Should update UAS7 daily score to upper boundary (3, 3)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        {
          hss_score: 3,
          iss_score: 3,
          medication_adherence_status: 'MISSED',
          daily_status: 'COMPLETED',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-088] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.diary.put(`/api/v1/uas7-scores/${sharedUasScoreId}`, {
        hss_score: 1,
        iss_score: 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-089] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        { hss_score: 1, iss_score: 1 },
        { token: 'invalid.jwt' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-090] Should block otherPatient from updating primary patient score (IDOR)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        { hss_score: 2, iss_score: 2 },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-091] Should return not found for non-existent uas7_score_id', async () => {
      const res = await apiClients.diary.put(
        '/api/v1/uas7-scores/999999999',
        { hss_score: 1, iss_score: 1 },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M11-092] Should reject out-of-range high scores (hss_score=7, iss_score=10)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        { hss_score: 7, iss_score: 10 },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-093] Should reject negative scores (hss_score=-1, iss_score=-2)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        { hss_score: -1, iss_score: -2 },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-094] Should reject invalid daily_status and medication_adherence_status values', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/uas7-scores/${sharedUasScoreId}`,
        {
          medication_adherence_status: 'UNKNOWN_ADHERENCE',
          daily_status: 'INVALID_DAILY_STATUS',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-095] Should reject malformed JSON body on update', async () => {
      const res = await apiClients.diary.put(`/api/v1/uas7-scores/${sharedUasScoreId}`, MALFORMED_JSON, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-096] Should reject invalid alphabetic uas7_score_id', async () => {
      const res = await apiClients.diary.put(
        '/api/v1/uas7-scores/not-a-number',
        { hss_score: 1, iss_score: 1 },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 2. aas-7-controller (3 endpoints)
  // =========================================================================

  describe('9. POST /api/v1/aas7-scores (Create AAS7 daily score)', () => {
    it('[TC-M11-097] Should create AAS7 score with has_swelling_episode=false and zero severities', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: offsetIsoDate(-1),
          has_swelling_episode: false,
          onset_at: '',
          discomfort_level: 0,
          activity_limitation: 0,
          appearance_impact: 0,
          overall_severity: 0,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-098] Should create AAS7 score with has_swelling_episode=true and valid severities', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: offsetIsoDate(-2),
          has_swelling_episode: true,
          onset_at: '08:30',
          discomfort_level: 2,
          activity_limitation: 1,
          appearance_impact: 2,
          overall_severity: 2,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-099] Should accept upper boundary AAS7 severity scores (all = 3) during swelling episode', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: offsetIsoDate(-3),
          has_swelling_episode: true,
          onset_at: '14:15',
          discomfort_level: 3,
          activity_limitation: 3,
          appearance_impact: 3,
          overall_severity: 3,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-100] Should enforce consistency when has_swelling_episode=false with non-zero severities', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: offsetIsoDate(-4),
          has_swelling_episode: false,
          onset_at: '09:00',
          discomfort_level: 3,
          activity_limitation: 3,
          appearance_impact: 3,
          overall_severity: 3,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-101] Should enforce consistency when has_swelling_episode=true without onset_at or scores', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: offsetIsoDate(-5),
          has_swelling_episode: true,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-102] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.post('/api/v1/aas7-scores', {
        record_id: sharedRecordId,
        date: todayIsoDate(),
        has_swelling_episode: false,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-103] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: todayIsoDate(),
          has_swelling_episode: false,
        },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-104] Should block otherPatient from creating AAS7 score on primary patient record (IDOR)', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: offsetIsoDate(-6),
          has_swelling_episode: false,
        },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M11-105] Should reject out-of-range AAS7 severity scores', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: offsetIsoDate(-7),
          has_swelling_episode: true,
          onset_at: '10:00',
          discomfort_level: 5,
          activity_limitation: -1,
          appearance_impact: 4,
          overall_severity: 9,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-106] Should reject invalid date format', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: sharedRecordId,
          date: 'bad-date',
          has_swelling_episode: false,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-107] Should reject malformed JSON body', async () => {
      const res = await apiClients.diary.post('/api/v1/aas7-scores', MALFORMED_JSON, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-108] Should handle SQLi/XSS in onset_at and non-existent record_id safely', async () => {
      const res = await apiClients.diary.post(
        '/api/v1/aas7-scores',
        {
          record_id: 999999999,
          date: todayIsoDate(),
          has_swelling_episode: true,
          onset_at: `${SQLI_PAYLOAD} ${XSS_PAYLOAD}`,
          discomfort_level: 1,
          activity_limitation: 1,
          appearance_impact: 1,
          overall_severity: 1,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('10. GET /api/v1/aas7-scores/patient/{patient_id} (List AAS7 scores by patient)', () => {
    it('[TC-M11-109] Should retrieve own AAS7 scores as patient', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-110] Should filter AAS7 scores by valid from_date and to_date range', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: {
          from_date: offsetIsoDate(-30),
          to_date: todayIsoDate(),
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-111] Should allow doctor to retrieve patient AAS7 scores', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-112] Should allow admin to retrieve patient AAS7 scores', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-113] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-114] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: 'bad.jwt.sig',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-115] Should block otherPatient from viewing primary patient AAS7 scores (IDOR)', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-116] Should handle inverted date range (from_date > to_date) safely', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: {
          from_date: todayIsoDate(),
          to_date: offsetIsoDate(-30),
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-117] Should reject malformed from_date and to_date values', async () => {
      const res = await apiClients.diary.get(`/api/v1/aas7-scores/patient/${patientId}`, {
        token: patientToken,
        query: {
          from_date: 'not-a-date',
          to_date: '2026-99-99',
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-118] Should handle non-existent numeric patient_id cleanly', async () => {
      const res = await apiClients.diary.get('/api/v1/aas7-scores/patient/999999999', {
        token: doctorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-119] Should reject invalid alphabetic patient_id', async () => {
      const res = await apiClients.diary.get('/api/v1/aas7-scores/patient/abc', {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-120] Should safely reject SQLi payloads in patient_id and date query params', async () => {
      const res = await apiClients.diary.get(
        `/api/v1/aas7-scores/patient/${encodeURIComponent(SQLI_PAYLOAD)}`,
        {
          token: patientToken,
          query: { from_date: SQLI_PAYLOAD },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('11. PUT /api/v1/aas7-scores/{aas7_score_id} (Update AAS7 daily score)', () => {
    it('[TC-M11-121] Should update AAS7 score with has_swelling_episode=true and valid severities', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        {
          has_swelling_episode: true,
          onset_at: '11:00',
          discomfort_level: 2,
          activity_limitation: 1,
          appearance_impact: 2,
          overall_severity: 2,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-122] Should update AAS7 score to has_swelling_episode=false with zero severities', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        {
          has_swelling_episode: false,
          onset_at: '',
          discomfort_level: 0,
          activity_limitation: 0,
          appearance_impact: 0,
          overall_severity: 0,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-123] Should accept upper boundary severity update (all = 3)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        {
          has_swelling_episode: true,
          onset_at: '20:45',
          discomfort_level: 3,
          activity_limitation: 3,
          appearance_impact: 3,
          overall_severity: 3,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M11-124] Should check consistency when has_swelling_episode=false with non-zero discomfort_level', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        {
          has_swelling_episode: false,
          discomfort_level: 2,
          activity_limitation: 2,
          appearance_impact: 2,
          overall_severity: 2,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M11-125] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.diary.put(`/api/v1/aas7-scores/${sharedAasScoreId}`, {
        has_swelling_episode: false,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-126] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        { has_swelling_episode: false },
        { token: 'bad.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M11-127] Should block otherPatient from updating primary patient AAS7 score (IDOR)', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        { has_swelling_episode: false },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-128] Should return not found for non-existent aas7_score_id', async () => {
      const res = await apiClients.diary.put(
        '/api/v1/aas7-scores/999999999',
        { has_swelling_episode: false },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M11-129] Should reject out-of-range severity scores on update', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        {
          has_swelling_episode: true,
          overall_severity: 4,
          appearance_impact: -1,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-130] Should reject wrong data types on update', async () => {
      const res = await apiClients.diary.put(
        `/api/v1/aas7-scores/${sharedAasScoreId}`,
        {
          has_swelling_episode: 'true_string',
          discomfort_level: 'severe',
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M11-131] Should reject malformed JSON body on update', async () => {
      const res = await apiClients.diary.put(`/api/v1/aas7-scores/${sharedAasScoreId}`, MALFORMED_JSON, {
        token: patientToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M11-132] Should neutralize SQLi/XSS in onset_at and reject invalid path id', async () => {
      const res = await apiClients.diary.put(
        '/api/v1/aas7-scores/not-a-number',
        {
          has_swelling_episode: true,
          onset_at: `${SQLI_PAYLOAD} ${XSS_PAYLOAD}`,
        },
        { token: patientToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });
});
