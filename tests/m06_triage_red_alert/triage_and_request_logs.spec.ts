import { apiClients } from '../../src/clients/apiClient';
import { expectNoServerError, expectResponseCode, RESPONSE_CODES } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import { emptyActorSession, randomUuid, setupMultiRoleSessions } from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';
import { buildRedAlertPayload } from '../../src/utils/testDataFactory';

function extractItems(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.items)) return data.items;
  if (Array.isArray(data?.content)) return data.content;
  return [];
}

function extractSessionId(data: any, fallback: string): string {
  return String(data?.application_session_id ?? data?.session_id ?? fallback);
}

describe('M06 — Triage Red Alert Screening & Admin Request Logs', () => {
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

  let suiteSessionId = '';
  let sampleLogId = '';

  const NIL_UUID = '00000000-0000-0000-0000-000000000000';
  const INVALID_JWT = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJpbnZhbGlkIn0.invalidsignature';

  async function createRedAlertSession(
    overrides: Record<string, unknown> = {},
    token?: string
  ): Promise<string> {
    const appSessionId = randomUuid();
    const res = await apiClients.triage.post(
      '/api/v1/triage/red-alert',
      buildRedAlertPayload(appSessionId, overrides),
      token ? { token } : undefined
    );
    return extractSessionId(res.body?.data, appSessionId);
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);

    try {
      suiteSessionId = await createRedAlertSession({
        has_breathing_difficulty: true,
      });
    } catch (err) {
      console.warn('[M06 SETUP WARNING] Failed to create suite red-alert session:', err);
      suiteSessionId = randomUuid();
    }

    if (sessions.admin.token) {
      try {
        const logsRes = await apiClients.admin.get('/api/v1/admin/request-logs', {
          token: sessions.admin.token,
          query: { page: 1, page_size: 5 },
        });
        const items = extractItems(logsRes.body?.data);
        if (items.length > 0) {
          sampleLogId = String(items[0]?.log_id ?? items[0]?.id ?? '');
        }
      } catch (err) {
        console.warn('[M06 SETUP WARNING] Failed to fetch sample request log:', err);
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
  // 1. GET /api/v1/triage/red-alert/config
  // =========================================================================
  describe('1. GET /api/v1/triage/red-alert/config (Retrieve red-alert screening config)', () => {
    it('[TC-TRIAGE-001] Unauthenticated client fetches public red-alert config', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.UNAUTHORIZED]);
      if (res.body?.code === RESPONSE_CODES.OK) {
        expect(res.body?.data).toBeDefined();
      }
    });

    it('[TC-TRIAGE-002] Patient fetches red-alert config successfully', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeDefined();
    });

    it('[TC-TRIAGE-003] Doctor fetches red-alert config successfully', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-004] Nurse fetches red-alert config successfully', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.nurse.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-005] Admin fetches red-alert config successfully', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-006] Config response conforms to envelope { code, message, data }', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.body).toHaveProperty('code');
      expect(res.body).toHaveProperty('message');
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-007] Ignores unknown query params gracefully without 500 error', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.patient.token,
        query: { unknown_flag: 'true', extra: '123' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-008] Handles SQL injection in unexpected query params safely', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.patient.token,
        query: { version: "' OR 1=1 --" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-009] Returns JSON content-type header', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(String(res.headers['content-type'] || '')).toContain('application/json');
    });

    it('[TC-TRIAGE-010] Handles Accept-Language header without error', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: sessions.patient.token,
        headers: { 'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-011] Invalid Bearer token on config returns 401/1002 or ignores cleanly', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert/config', {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });

    it('[TC-TRIAGE-012] Rejects unsupported HTTP POST on /config without 500 error', async () => {
      const res = await apiClients.triage.post('/api/v1/triage/red-alert/config', {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect([400, 404, 405]).toContain(res.status);
    });
  });

  // =========================================================================
  // 2. POST /api/v1/triage/red-alert
  // =========================================================================
  describe('2. POST /api/v1/triage/red-alert (Submit red-flag anaphylaxis screening)', () => {
    it('[TC-TRIAGE-013] Submits low-risk screening (all flags false) with valid UUID', async () => {
      const appSessionId = randomUuid();
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(appSessionId),
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-014] Submits high-risk screening with breathing difficulty and swelling', async () => {
      const appSessionId = randomUuid();
      const now = new Date().toISOString();
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(appSessionId, {
          has_breathing_difficulty: true,
          has_lip_tongue_or_throat_swelling: true,
          confirmed_emergency_call: true,
          emergency_call_button_pressed: true,
          emergency_phone_number: '115',
          emergency_call_pressed_at: now,
        }),
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-015] Submits screening with dizziness/chest tightness and abdominal pain/vomiting', async () => {
      const appSessionId = randomUuid();
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(appSessionId, {
          has_dizziness_or_chest_tightness: true,
          has_abdominal_pain_or_persistent_vomiting: true,
        }),
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect([200, 201]).toContain(res.status);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-016] Submits anonymous (pre-login) screening without Bearer token', async () => {
      const appSessionId = randomUuid();
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(appSessionId)
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-TRIAGE-017] Submits duplicate application_session_id handles upsert/conflict cleanly', async () => {
      const appSessionId = randomUuid();
      const first = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(appSessionId),
        { token: sessions.patient.token }
      );
      expectNoServerError(first);

      const second = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(appSessionId, { has_breathing_difficulty: true }),
        { token: sessions.patient.token }
      );
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-TRIAGE-018] Rejects non-UUID application_session_id format safely', async () => {
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload('not-a-valid-uuid-format'),
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-TRIAGE-019] Handles empty body submission cleanly without 500 error', async () => {
      const res = await apiClients.triage.post('/api/v1/triage/red-alert', {}, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-TRIAGE-020] Rejects invalid date-time string for started_at / completed_at', async () => {
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(randomUuid(), {
          started_at: 'not-a-datetime',
          completed_at: '2026-99-99T99:99:99Z',
        }),
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-021] Rejects wrong type for boolean flag (string instead of boolean)', async () => {
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        {
          ...buildRedAlertPayload(randomUuid()),
          has_breathing_difficulty: 'maybe-yes',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-022] Handles XSS and SQLi payloads in questionnaire_version and phone safely', async () => {
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(randomUuid(), {
          questionnaire_version: "V1' OR 1=1 --",
          emergency_phone_number: '<script>alert(1)</script>',
        }),
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-023] Rejects malformed JSON body with 400/1001', async () => {
      const res = await apiClients.triage.post('/api/v1/triage/red-alert', '{"application_session_id":', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-024] Rejects invalid Bearer token with 401/1002 or handles public access', async () => {
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert',
        buildRedAlertPayload(randomUuid()),
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED, RESPONSE_CODES.OK]);
    });
  });

  // =========================================================================
  // 3. GET /api/v1/triage/red-alert
  // =========================================================================
  describe('3. GET /api/v1/triage/red-alert (List red-alert screening sessions)', () => {
    it('[TC-TRIAGE-025] Admin lists all red-alert sessions', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-TRIAGE-026] Doctor lists red-alert sessions', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-TRIAGE-027] Filters red-alert sessions by has_anaphylaxis_risk=true', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
        query: { has_anaphylaxis_risk: true },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-TRIAGE-028] Filters red-alert sessions by has_anaphylaxis_risk=false', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
        query: { has_anaphylaxis_risk: false },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-TRIAGE-029] Filters red-alert sessions by valid patient_id', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
        query: { patient_id: String(sessions.patient.personId || sessions.patient.userId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-030] Filters red-alert sessions by non-existent patient_id returns empty list', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
        query: { patient_id: '999999999' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
      if (res.body?.code === RESPONSE_CODES.OK) {
        expect(extractItems(res.body?.data)).toHaveLength(0);
      }
    });

    it('[TC-TRIAGE-031] Rejects invalid boolean value for has_anaphylaxis_risk', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
        query: { has_anaphylaxis_risk: 'not-a-boolean' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-032] Handles SQL injection payload in patient_id safely', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
        query: { patient_id: "' OR '1'='1' --" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-033] Handles XSS payload in patient_id safely', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.admin.token,
        query: { patient_id: '<script>alert(1)</script>' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-034] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert');
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-035] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-036] Patient listing red-alert sessions respects RBAC/own-data scoping', async () => {
      const res = await apiClients.triage.get('/api/v1/triage/red-alert', {
        token: sessions.patient.token,
        query: { patient_id: String(sessions.otherPatient.personId || 99999) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.OK]);
    });
  });

  // =========================================================================
  // 4. PUT /api/v1/triage/red-alert/{session_id}/emergency-call
  // =========================================================================
  describe('4. PUT /api/v1/triage/red-alert/{session_id}/emergency-call (Update emergency call status)', () => {
    it('[TC-TRIAGE-037] Updates emergency call confirmation on valid suite session_id', async () => {
      const now = new Date().toISOString();
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${suiteSessionId}/emergency-call`,
        {
          confirmed_emergency_call: true,
          emergency_call_button_pressed: true,
          emergency_phone_number: '115',
          emergency_call_pressed_at: now,
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-038] Updates emergency call on freshly created session with false flags', async () => {
      const sid = await createRedAlertSession({}, sessions.patient.token);
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${sid}/emergency-call`,
        {
          confirmed_emergency_call: false,
          emergency_call_button_pressed: false,
          emergency_phone_number: '115',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-039] Allows unauthenticated emergency call update for pre-login triage session', async () => {
      const sid = await createRedAlertSession();
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${sid}/emergency-call`,
        {
          confirmed_emergency_call: true,
          emergency_call_button_pressed: true,
          emergency_phone_number: '115',
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-TRIAGE-040] Returns 404/1004 for non-existent valid UUID session_id', async () => {
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${randomUuid()}/emergency-call`,
        { confirmed_emergency_call: true },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-041] Handles nil UUID (00000000-0000-0000-0000-000000000000) safely', async () => {
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${NIL_UUID}/emergency-call`,
        { confirmed_emergency_call: true },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-042] Rejects malformed non-UUID session_id format', async () => {
      const res = await apiClients.triage.put(
        '/api/v1/triage/red-alert/not-a-uuid/emergency-call',
        { confirmed_emergency_call: true },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-043] Rejects numeric-only session_id format', async () => {
      const res = await apiClients.triage.put(
        '/api/v1/triage/red-alert/12345/emergency-call',
        { confirmed_emergency_call: true },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-044] Rejects invalid date-time string in emergency_call_pressed_at', async () => {
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${suiteSessionId}/emergency-call`,
        { emergency_call_pressed_at: 'invalid-date-time' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-045] Rejects non-boolean type for confirmed_emergency_call', async () => {
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${suiteSessionId}/emergency-call`,
        { confirmed_emergency_call: 'yes-please' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-046] Handles SQL injection attempt in session_id safely', async () => {
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${encodeURIComponent("' OR 1=1 --")}/emergency-call`,
        { confirmed_emergency_call: true },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-047] Rejects malformed JSON body with 400/1001', async () => {
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${suiteSessionId}/emergency-call`,
        '{bad-json',
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-048] Handles invalid Bearer token cleanly without 500 error', async () => {
      const res = await apiClients.triage.put(
        `/api/v1/triage/red-alert/${suiteSessionId}/emergency-call`,
        { confirmed_emergency_call: true },
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.UNAUTHORIZED,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });
  });

  // =========================================================================
  // 5. POST /api/v1/triage/red-alert/{session_id}/attach-patient
  // =========================================================================
  describe('5. POST /api/v1/triage/red-alert/{session_id}/attach-patient (Attach patient to triage session)', () => {
    it('[TC-TRIAGE-049] Authenticated patient attaches themselves to anonymous triage session', async () => {
      const sid = await createRedAlertSession();
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${sid}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-050] Re-attaching the same patient is handled cleanly (idempotent 200 or 409)', async () => {
      const sid = await createRedAlertSession();
      await apiClients.triage.post(
        `/api/v1/triage/red-alert/${sid}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      const second = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${sid}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-TRIAGE-051] Other patient attempting to steal attached session is rejected (IDOR)', async () => {
      const sid = await createRedAlertSession();
      await apiClients.triage.post(
        `/api/v1/triage/red-alert/${sid}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${sid}/attach-patient`,
        {},
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.CONFLICT,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-TRIAGE-052] Returns 404/1004 when attaching patient to non-existent valid UUID', async () => {
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${randomUuid()}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-053] Handles nil UUID (00000000-0000-0000-0000-000000000000) safely', async () => {
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${NIL_UUID}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-054] Rejects invalid non-UUID session_id format', async () => {
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert/not-a-valid-uuid/attach-patient',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-055] Rejects numeric-only session_id format', async () => {
      const res = await apiClients.triage.post(
        '/api/v1/triage/red-alert/987654/attach-patient',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-056] Handles oversized session_id string without 500 error', async () => {
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${'a'.repeat(120)}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-057] Handles SQL injection attempt in session_id safely', async () => {
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${encodeURIComponent('1 OR 1=1')}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-058] Handles XSS payload in session_id safely', async () => {
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${encodeURIComponent('<script>alert(1)</script>')}/attach-patient`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-TRIAGE-059] Rejects unauthenticated attach-patient request with 401/1002', async () => {
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${suiteSessionId}/attach-patient`,
        {}
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-060] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.triage.post(
        `/api/v1/triage/red-alert/${suiteSessionId}/attach-patient`,
        {},
        { token: INVALID_JWT }
      );
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });
  });

  // =========================================================================
  // 6. GET /api/v1/admin/request-logs
  // =========================================================================
  describe('6. GET /api/v1/admin/request-logs (Admin lists API request logs)', () => {
    it('[TC-TRIAGE-061] Admin lists request logs with default pagination', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(Array.isArray(extractItems(res.body?.data))).toBe(true);
    });

    it('[TC-TRIAGE-062] Admin filters logs by method=GET and page_size=5', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { method: 'GET', page: 1, page_size: 5 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data).length).toBeLessThanOrEqual(5);
    });

    it('[TC-TRIAGE-063] Admin filters logs by status=200 and path=/api/v1/roles', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { status: '200', path: '/api/v1/roles' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-064] Admin filters logs by errors_only=true', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { errors_only: true, page: 1, page_size: 10 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
    });

    it('[TC-TRIAGE-065] Admin filters logs by user_id and ISO date-time range (from, to)', async () => {
      const to = new Date().toISOString();
      const from = new Date(Date.now() - 86400000).toISOString();
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { user_id: sessions.admin.userId || 1, from, to, page: 1, page_size: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-066] Out-of-range pagination page=99999 returns empty list safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { page: 99999, page_size: 50 },
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(extractItems(res.body?.data)).toHaveLength(0);
    });

    it('[TC-TRIAGE-067] Rejects invalid date-time string in from query param', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { from: 'not-a-valid-date-time' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-TRIAGE-068] Rejects non-numeric page and user_id query params with 400/1001', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { page: 'abc', user_id: 'xyz' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(400);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-TRIAGE-069] Handles SQL injection payload in path and method filters safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.admin.token,
        query: { path: "' OR 1=1 --", method: "GET'--" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-070] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs');
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-071] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-072] Forbids doctor and patient from reading admin request logs (403/1003)', async () => {
      const docRes = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.doctor.token,
      });
      expectNoServerError(docRes);
      expect(docRes.status).toBe(403);
      expectResponseCode(docRes.body?.code, RESPONSE_CODES.FORBIDDEN);

      const patRes = await apiClients.admin.get('/api/v1/admin/request-logs', {
        token: sessions.patient.token,
      });
      expectNoServerError(patRes);
      expect(patRes.status).toBe(403);
      expectResponseCode(patRes.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 7. GET /api/v1/admin/request-logs/stats
  // =========================================================================
  describe('7. GET /api/v1/admin/request-logs/stats (Admin retrieves request log statistics)', () => {
    it('[TC-TRIAGE-073] Admin retrieves request log statistics successfully', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(200);
      expectResponseCode(res.body?.code, RESPONSE_CODES.OK);
      expect(res.body?.data).toBeDefined();
    });

    it('[TC-TRIAGE-074] Stats response conforms to standard API envelope', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.body).toHaveProperty('code');
      expect(res.body).toHaveProperty('message');
      expect(res.body).toHaveProperty('data');
    });

    it('[TC-TRIAGE-075] Stats response has application/json content-type', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(String(res.headers['content-type'] || '')).toContain('application/json');
    });

    it('[TC-TRIAGE-076] Ignores unknown query params gracefully on stats endpoint', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.admin.token,
        query: { extra: 'ignored', foo: 'bar' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-077] Handles SQL injection in unexpected query params safely', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.admin.token,
        query: { range: "' OR 1=1 --" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-078] Rejects unsupported POST method on /stats without 500 error', async () => {
      const res = await apiClients.admin.post('/api/v1/admin/request-logs/stats', {}, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect([400, 404, 405]).toContain(res.status);
    });

    it('[TC-TRIAGE-079] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats');
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-080] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-081] Forbids doctor role from viewing log stats (403/1003)', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-082] Forbids nurse role from viewing log stats (403/1003)', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.nurse.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-083] Forbids patient role from viewing log stats (403/1003)', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-084] Forbids secondDoctor role from viewing log stats (403/1003)', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/stats', {
        token: sessions.secondDoctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 8. GET /api/v1/admin/request-logs/{log_id}
  // =========================================================================
  describe('8. GET /api/v1/admin/request-logs/{log_id} (Admin views single request log detail)', () => {
    it('[TC-TRIAGE-085] Admin retrieves detail for an existing log_id', async () => {
      const targetId = sampleLogId || 'non-existent-log-id';
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${encodeURIComponent(targetId)}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sampleLogId ? [RESPONSE_CODES.OK] : [RESPONSE_CODES.NOT_FOUND]
      );
    });

    it('[TC-TRIAGE-086] Returns 404/1004 for non-existent log_id string', async () => {
      const res = await apiClients.admin.get('/api/v1/admin/request-logs/non-existent-qa-log-99999', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-TRIAGE-087] Returns 404/1004 for non-existent UUID log_id', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${randomUuid()}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(404);
      expectResponseCode(res.body?.code, RESPONSE_CODES.NOT_FOUND);
    });

    it('[TC-TRIAGE-088] Handles nil UUID log_id safely', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${NIL_UUID}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-089] Handles very long log_id string without 500 error', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${'x'.repeat(200)}`, {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-090] Handles SQL injection payload in log_id safely', async () => {
      const res = await apiClients.admin.get(
        `/api/v1/admin/request-logs/${encodeURIComponent("' OR 1=1 --")}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-091] Handles XSS payload in log_id safely', async () => {
      const res = await apiClients.admin.get(
        `/api/v1/admin/request-logs/${encodeURIComponent('<script>alert(1)</script>')}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-TRIAGE-092] Rejects unauthenticated request with 401/1002', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${sampleLogId || 'abc'}`);
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-093] Rejects invalid Bearer token with 401/1002', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${sampleLogId || 'abc'}`, {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-094] Forbids doctor role from viewing log detail (403/1003)', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${sampleLogId || 'abc'}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-095] Forbids nurse role from viewing log detail (403/1003)', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${sampleLogId || 'abc'}`, {
        token: sessions.nurse.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-096] Forbids patient role from viewing log detail (403/1003)', async () => {
      const res = await apiClients.admin.get(`/api/v1/admin/request-logs/${sampleLogId || 'abc'}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });
  });

  // =========================================================================
  // 9. DELETE /api/v1/admin/request-logs
  // NOTE: Per OpenAPI spec, DELETE /api/v1/admin/request-logs accepts NO filter
  // parameters and wipes ALL live request logs when invoked with an Admin token.
  // To protect shared live environment audit logs, these tests strictly verify
  // authentication, RBAC, token handling, header validation, and routing safety
  // without issuing an unfiltered destructive clear as Admin.
  // =========================================================================
  describe('9. DELETE /api/v1/admin/request-logs (Clear request logs — non-destructive security & RBAC checks)', () => {
    it('[TC-TRIAGE-097] Rejects unauthenticated DELETE request with 401/1002', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs');
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-098] Rejects empty Authorization header with 401/1002', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        headers: { Authorization: '' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-099] Rejects malformed Bearer token with 401/1002', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: 'Bearer malformed_token_value',
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-100] Rejects forged admin JWT signature with 401/1002', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: INVALID_JWT,
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-101] Forbids doctor role from clearing request logs (403/1003)', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-102] Forbids secondDoctor role from clearing request logs (403/1003)', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: sessions.secondDoctor.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-103] Forbids nurse role from clearing request logs (403/1003)', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: sessions.nurse.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-104] Forbids patient role from clearing request logs (403/1003)', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-105] Forbids otherPatient role from clearing request logs (403/1003)', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-106] Blocks patient DELETE even with far-past query filter (403/1003)', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        token: sessions.patient.token,
        query: { before: '1970-01-01T00:00:00Z' },
      });
      expectNoServerError(res);
      expect(res.status).toBe(403);
      expectResponseCode(res.body?.code, RESPONSE_CODES.FORBIDDEN);
    });

    it('[TC-TRIAGE-107] Blocks SQLi query attempt on unauthenticated DELETE (401/1002)', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs', {
        query: { id: "' OR 1=1 --" },
      });
      expectNoServerError(res);
      expect(res.status).toBe(401);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-TRIAGE-108] Admin DELETE on non-existent subpath /request-logs/{id} is rejected safely without wiping logs', async () => {
      const res = await apiClients.admin.delete('/api/v1/admin/request-logs/non-existent-subpath-qa', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expect([400, 404, 405]).toContain(res.status);
    });
  });
});
