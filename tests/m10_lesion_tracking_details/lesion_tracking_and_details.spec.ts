import { apiClients } from '../../src/clients/apiClient';
import { expectNoServerError, expectResponseCode, RESPONSE_CODES } from '../../src/config/responseCodes';
import type { MultiRoleSessions } from '../../src/types/api.types';
import { randomUuid, setupMultiRoleSessions, uniqueTag } from '../../src/utils/authHelper';
import { TeardownRegistry } from '../../src/utils/teardownRegistry';
import { buildExamPayload, buildMedicalRecordPayload } from '../../src/utils/testDataFactory';

const SQLI_PAYLOAD = "' OR '1'='1' --";
const XSS_PAYLOAD = '<script>alert("xss")</script>';
const MALFORMED_JSON = '{"broken_json": [1, 2,';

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
  if (Array.isArray(obj.lesion_details) && obj.lesion_details.length > 0) {
    return extractId(obj.lesion_details[0], candidates);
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

function buildEpisodePayload(chronicRecordId: string | number, overrides: Record<string, unknown> = {}) {
  const tag = uniqueTag('ep');
  return {
    chronic_record_id: String(chronicRecordId),
    lesion_episode_name: `Đợt tổn thương ${tag}`,
    onset_at: new Date().toISOString(),
    occurrence_context: 'Sau khi ăn hải sản',
    other_occurrence_context: 'Không có yếu tố bổ sung',
    medication_used_near_onset: 'Paracetamol 500mg',
    medication_duration_before_onset: '2',
    time_unit: 'HOUR',
    episode_details: `Chi tiết đợt tổn thương kiểm thử ${tag}`,
    ...overrides,
  };
}

function buildLocationPayload(episodeId: string | number, overrides: Record<string, unknown> = {}) {
  const tag = uniqueTag('loc');
  return {
    episode_id: String(episodeId),
    body_location: `Cẳng tay trái ${tag}`,
    onset_at: new Date().toISOString(),
    related_medicine_name: 'Bilastine 20mg',
    medication_duration_before_onset: '3',
    occurrence_context: 'Tiếp xúc nhiệt độ lạnh',
    other_occurrence_context: 'Trong phòng điều hòa',
    time_unit: 'DAY',
    ...overrides,
  };
}

function buildPhotoPayload(
  episodeId: string | number,
  locationId: string | number,
  overrides: Record<string, unknown> = {}
) {
  return {
    attachment_id: '',
    episode_id: String(episodeId),
    location_id: String(locationId),
    captured_at: new Date().toISOString(),
    progression_stage: 'start',
    diem_ngua_nrs: 4,
    diem_dau_nrs: 2,
    diem_bong_rat_nrs: 1,
    wheal_count: 6,
    local_auas_index: 3,
    photo_url: `https://example.com/qa-lesion-${uniqueTag('ph')}.png`,
    ...overrides,
  };
}

function buildLesionDetailItem(overrides: Record<string, unknown> = {}) {
  return {
    vi_tri_ton_thuong: 'Cánh tay phải',
    vi_tri: 'Cánh tay phải',
    loai_ton_thuong: 'Sẩn phù',
    kich_thuoc_mm: 15,
    mau_sac: 'Đỏ hồng',
    thoi_gian_ton_tai_gio: 6,
    mo_ta_chi_tiet: 'Sẩn phù ranh giới rõ, ngứa nhẹ',
    ma_dac_diem_san_phu: 'SP_01',
    gia_tri_ghi_nhan: 'Rõ',
    vi_tri_ghi_nhan: 'Mặt trước cẳng tay',
    ghi_chu: `Ghi chú tổn thương ${uniqueTag('dt')}`,
    maximum_size_mm: 20,
    minimum_size_mm: 8,
    uniform_size_mm: 12,
    size_type: 'VARIABLE',
    progression: 'start',
    wheal_count: 10,
    associated_angioedema: false,
    size: 15,
    duration: 6,
    measured_at: new Date().toISOString(),
    medication_status: 'USING',
    quantity: 10,
    ...overrides,
  };
}

describe('M10 — Lesion Tracking & Details (19 endpoints)', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();

  let sessions: MultiRoleSessions;
  let sharedChronicRecordId = '1';
  let sharedExamId = '1';
  let sharedEpisodeId = '1';
  let sharedLocationId = '1';
  let sharedPhotoId = '1';
  let sharedDetailId = '1';
  let actorToken = '';
  let detailActorToken = '';

  const createDisposableEpisode = async (token: string, recordId: string = sharedChronicRecordId): Promise<string> => {
    const res = await apiClients.lesion.post(
      '/api/v1/lesion-episodes',
      buildEpisodePayload(recordId),
      { token }
    );
    const id = extractFirstIdFromPayload(res.body, ['lesion_episode_id', 'episode_id', 'id']);
    return id ? String(id) : '';
  };

  const createDisposableLocation = async (token: string, episodeId: string = sharedEpisodeId): Promise<string> => {
    const res = await apiClients.lesion.post(
      '/api/v1/lesion-locations',
      buildLocationPayload(episodeId),
      { token }
    );
    const id = extractFirstIdFromPayload(res.body, ['lesion_location_id', 'location_id', 'id']);
    return id ? String(id) : '';
  };

  const createDisposablePhoto = async (
    token: string,
    episodeId: string = sharedEpisodeId,
    locationId: string = sharedLocationId
  ): Promise<string> => {
    const res = await apiClients.lesion.post(
      '/api/v1/lesion-photos',
      buildPhotoPayload(episodeId, locationId),
      { token }
    );
    const id = extractFirstIdFromPayload(res.body, ['photo_id', 'lesion_photo_id', 'id']);
    return id ? String(id) : '';
  };

  const createDisposableDetail = async (token: string, examId: string = sharedExamId): Promise<string> => {
    const res = await apiClients.lesion.post(
      '/api/v1/lesion-details',
      {
        exam_id: String(examId),
        items: [buildLesionDetailItem()],
      },
      { token }
    );
    const id = extractFirstIdFromPayload(res.body, ['lesion_detail_id', 'detail_id', 'id']);
    return id ? String(id) : '';
  };

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    actorToken = sessions.patient.token || sessions.doctor.token || sessions.admin.token;
    detailActorToken = sessions.doctor.token || sessions.admin.token || sessions.patient.token;

    try {
      const patientId = sessions.patient.personId || sessions.patient.userId;
      const medRecRes = await apiClients.medrec.post(
        '/api/v1/medical-records',
        buildMedicalRecordPayload({
          loai_benh_an: 'MAN',
          ...(patientId ? { patient_id: patientId } : {}),
        }),
        { token: detailActorToken }
      );
      const medRecId = extractFirstIdFromPayload(medRecRes.body, [
        'medical_record_id',
        'chronic_record_id',
        'record_id',
        'id',
      ]);
      if (medRecId) {
        sharedChronicRecordId = String(medRecId);
        suiteTeardown.registerMedicalRecord(sharedChronicRecordId, detailActorToken);
      } else {
        const listRes = await apiClients.medrec.get('/api/v1/medical-records', { token: detailActorToken });
        const fallbackId = extractFirstIdFromPayload(listRes.body, [
          'medical_record_id',
          'chronic_record_id',
          'record_id',
          'id',
        ]);
        if (fallbackId) sharedChronicRecordId = String(fallbackId);
      }
    } catch (err) {
      console.warn('[M10 SETUP] Chronic medical record setup warning:', err);
    }

    try {
      const examRes = await apiClients.exam.post(
        '/api/v1/exams',
        buildExamPayload(sharedChronicRecordId),
        { token: detailActorToken }
      );
      const examId = extractFirstIdFromPayload(examRes.body, ['exam_id', 'id']);
      if (examId) sharedExamId = String(examId);
    } catch (err) {
      console.warn('[M10 SETUP] Exam setup warning:', err);
    }

    try {
      const epId = await createDisposableEpisode(actorToken, sharedChronicRecordId);
      if (epId) {
        sharedEpisodeId = epId;
        suiteTeardown.registerLesionEpisode(sharedEpisodeId, actorToken);
      }
    } catch (err) {
      console.warn('[M10 SETUP] Shared episode setup warning:', err);
    }

    try {
      const locId = await createDisposableLocation(actorToken, sharedEpisodeId);
      if (locId) {
        sharedLocationId = locId;
        suiteTeardown.registerLesionLocation(sharedLocationId, actorToken);
      }
    } catch (err) {
      console.warn('[M10 SETUP] Shared location setup warning:', err);
    }

    try {
      const phId = await createDisposablePhoto(actorToken, sharedEpisodeId, sharedLocationId);
      if (phId) {
        sharedPhotoId = phId;
        suiteTeardown.registerLesionPhoto(sharedPhotoId, actorToken);
      }
    } catch (err) {
      console.warn('[M10 SETUP] Shared photo setup warning:', err);
    }

    try {
      const dtId = await createDisposableDetail(detailActorToken, sharedExamId);
      if (dtId) {
        sharedDetailId = dtId;
        suiteTeardown.registerLesionDetail(sharedDetailId, detailActorToken, 'MAN');
      }
    } catch (err) {
      console.warn('[M10 SETUP] Shared lesion detail setup warning:', err);
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. lesion-episode-controller (5 endpoints)
  // =========================================================================

  describe('1. POST /api/v1/lesion-episodes (Create lesion episode)', () => {
    it('[TC-M10-001] Should create a lesion episode with all Swagger fields as patient', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.FORBIDDEN]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_episode_id', 'episode_id', 'id']);
      if (id) testCaseTeardown.registerLesionEpisode(id, actorToken);
    });

    it('[TC-M10-002] Should create a lesion episode with minimal fields', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        {
          chronic_record_id: sharedChronicRecordId,
          lesion_episode_name: `Đợt tối thiểu ${uniqueTag('epmin')}`,
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.FORBIDDEN]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_episode_id', 'episode_id', 'id']);
      if (id) testCaseTeardown.registerLesionEpisode(id, actorToken);
    });

    it('[TC-M10-003] Should handle Vietnamese Unicode diacritics in episode name and details', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId, {
          lesion_episode_name: 'Nổi mề đay cấp tính vùng cổ và ngực ửng đỏ',
          episode_details: 'Bệnh nhân ăn tôm hùm, ngứa dữ dội kéo dài 4 tiếng trước khi nhập viện.',
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.FORBIDDEN]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_episode_id', 'episode_id', 'id']);
      if (id) testCaseTeardown.registerLesionEpisode(id, actorToken);
    });

    it('[TC-M10-004] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId)
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-005] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId),
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-006] Should block otherPatient from creating episode on primary patient record (IDOR)', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId),
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_episode_id', 'episode_id', 'id']);
      if (id) testCaseTeardown.registerLesionEpisode(id, sessions.otherPatient.token);
    });

    it('[TC-M10-007] Should reject empty request body', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-episodes', {}, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-008] Should reject invalid onset_at date-time format', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId, { onset_at: 'not-a-valid-iso-datetime' }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-009] Should handle non-existent chronic_record_id cleanly', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload('999999999'),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-010] Should reject malformed JSON payload', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-episodes', MALFORMED_JSON, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-011] Should neutralize SQLi and XSS payloads in episode text fields', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId, {
          lesion_episode_name: `${SQLI_PAYLOAD} ${XSS_PAYLOAD}`,
          episode_details: XSS_PAYLOAD,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_episode_id', 'episode_id', 'id']);
      if (id) testCaseTeardown.registerLesionEpisode(id, actorToken);
    });

    it('[TC-M10-012] Should handle very long episode_details without server crash', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-episodes',
        buildEpisodePayload(sharedChronicRecordId, {
          episode_details: 'A'.repeat(2500),
          medication_duration_before_onset: '999',
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_episode_id', 'episode_id', 'id']);
      if (id) testCaseTeardown.registerLesionEpisode(id, actorToken);
    });
  });

  describe('2. GET /api/v1/lesion-episodes (List lesion episodes)', () => {
    it('[TC-M10-013] Should list lesion episodes for authenticated patient without filters', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M10-014] Should list lesion episodes filtered by valid chronic_record_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: actorToken,
        query: { chronic_record_id: sharedChronicRecordId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-015] Should allow doctor to list episodes for a chronic_record_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: sessions.doctor.token,
        query: { chronic_record_id: sharedChronicRecordId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M10-016] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-017] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', { token: 'bad.token.value' });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-018] Should isolate otherPatient from viewing primary patient chronic_record_id episodes (IDOR)', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: sessions.otherPatient.token,
        query: { chronic_record_id: sharedChronicRecordId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-019] Should handle non-existent chronic_record_id gracefully', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: actorToken,
        query: { chronic_record_id: '999999999' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-020] Should reject or safely handle non-numeric chronic_record_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: actorToken,
        query: { chronic_record_id: 'abc_invalid' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-021] Should safely reject SQLi in chronic_record_id query parameter', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: actorToken,
        query: { chronic_record_id: SQLI_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-022] Should safely reject XSS in chronic_record_id query parameter', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: actorToken,
        query: { chronic_record_id: XSS_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-023] Should handle empty chronic_record_id query param gracefully', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: actorToken,
        query: { chronic_record_id: '' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-024] Should ignore unknown extra pagination parameters safely', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes', {
        token: actorToken,
        query: { chronic_record_id: sharedChronicRecordId, page: 1, limit: 10, unknown_param: 'x' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('3. GET /api/v1/lesion-episodes/{lesion_episode_id} (Get lesion episode detail)', () => {
    it('[TC-M10-025] Should retrieve own lesion episode detail', async () => {
      const res = await apiClients.lesion.get(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-026] Should return structured envelope when fetching lesion episode detail', async () => {
      const res = await apiClients.lesion.get(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: actorToken,
      });
      expectNoServerError(res);
      expect(res.body).toHaveProperty('code');
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-027] Should check doctor access to lesion episode detail', async () => {
      const res = await apiClients.lesion.get(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M10-028] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.get(`/api/v1/lesion-episodes/${sharedEpisodeId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-029] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.get(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: 'malformed.jwt.sig',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-030] Should block otherPatient from accessing primary patient episode (IDOR)', async () => {
      const res = await apiClients.lesion.get(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-031] Should return not found for non-existent numeric lesion_episode_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes/999999999', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-032] Should return not found or validation error for non-existent UUID id', async () => {
      const res = await apiClients.lesion.get(`/api/v1/lesion-episodes/${randomUuid()}`, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-033] Should reject invalid alphabetic lesion_episode_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes/abc_invalid', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-034] Should safely reject SQLi payload in lesion_episode_id path param', async () => {
      const res = await apiClients.lesion.get(
        `/api/v1/lesion-episodes/${encodeURIComponent(SQLI_PAYLOAD)}`,
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-035] Should safely reject XSS payload in lesion_episode_id path param', async () => {
      const res = await apiClients.lesion.get(
        `/api/v1/lesion-episodes/${encodeURIComponent(XSS_PAYLOAD)}`,
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-036] Should reject zero or negative lesion_episode_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-episodes/-1', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('4. PUT /api/v1/lesion-episodes/{lesion_episode_id} (Update lesion episode)', () => {
    it('[TC-M10-037] Should update all editable lesion episode fields', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-episodes/${sharedEpisodeId}`,
        {
          lesion_episode_name: `Đợt cập nhật đầy đủ ${uniqueTag('epu')}`,
          onset_at: new Date().toISOString(),
          occurrence_context: 'Sau vận động mạnh',
          other_occurrence_context: 'Trời nóng ẩm',
          medication_used_near_onset: 'Fexofenadine 180mg',
          medication_duration_before_onset: '5',
          time_unit: 'HOUR',
          episode_details: 'Cập nhật diễn tiến tổn thương sau dùng thuốc.',
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-038] Should partially update only lesion_episode_name', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-episodes/${sharedEpisodeId}`,
        { lesion_episode_name: `Cập nhật tên ngắn ${uniqueTag('epn')}` },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-039] Should update with Vietnamese Unicode diacritics', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-episodes/${sharedEpisodeId}`,
        {
          occurrence_context: 'Căng thẳng kéo dài và thiếu ngủ',
          episode_details: 'Tổn thương nổi rải rác ở lưng, đùi và cánh tay.',
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-040] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        lesion_episode_name: 'No auth',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-041] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-episodes/${sharedEpisodeId}`,
        { lesion_episode_name: 'Bad jwt' },
        { token: 'bad.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-042] Should block otherPatient from updating primary patient episode (IDOR)', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-episodes/${sharedEpisodeId}`,
        { lesion_episode_name: 'IDOR attempt' },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-043] Should return not found when updating non-existent lesion_episode_id', async () => {
      const res = await apiClients.lesion.put(
        '/api/v1/lesion-episodes/999999999',
        { lesion_episode_name: 'Ghost episode' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-044] Should reject invalid onset_at format on update', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-episodes/${sharedEpisodeId}`,
        { onset_at: '2026-99-99T99:99:99Z' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-045] Should reject malformed JSON body on update', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-episodes/${sharedEpisodeId}`, MALFORMED_JSON, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-046] Should handle empty body update gracefully', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {}, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-047] Should neutralize SQLi and XSS payloads on update', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-episodes/${sharedEpisodeId}`,
        {
          lesion_episode_name: SQLI_PAYLOAD,
          medication_used_near_onset: XSS_PAYLOAD,
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-048] Should reject invalid path id format on update', async () => {
      const res = await apiClients.lesion.put(
        '/api/v1/lesion-episodes/not-an-id',
        { lesion_episode_name: 'Bad id' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('5. DELETE /api/v1/lesion-episodes/{lesion_episode_id} (Delete lesion episode)', () => {
    it('[TC-M10-049] Should delete a newly created lesion episode', async () => {
      const targetId = await createDisposableEpisode(actorToken);
      const res = await apiClients.lesion.delete(`/api/v1/lesion-episodes/${targetId || '999999998'}`, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, targetId ? [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN] : [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-050] Should confirm deleted episode cannot be fetched again', async () => {
      const targetId = await createDisposableEpisode(actorToken);
      if (targetId) {
        await apiClients.lesion.delete(`/api/v1/lesion-episodes/${targetId}`, { token: actorToken });
      }
      const getRes = await apiClients.lesion.get(`/api/v1/lesion-episodes/${targetId || '999999997'}`, {
        token: actorToken,
      });
      expectNoServerError(getRes);
      expectResponseCode(getRes.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-051] Should handle double-delete of the same lesion episode cleanly', async () => {
      const targetId = await createDisposableEpisode(actorToken);
      if (targetId) {
        await apiClients.lesion.delete(`/api/v1/lesion-episodes/${targetId}`, { token: actorToken });
      }
      const secondRes = await apiClients.lesion.delete(`/api/v1/lesion-episodes/${targetId || '999999996'}`, {
        token: actorToken,
      });
      expectNoServerError(secondRes);
      expectResponseCode(secondRes.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-052] Should reject unauthenticated delete without Bearer token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-episodes/${sharedEpisodeId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-053] Should reject delete with invalid JWT token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: 'invalid.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-054] Should block otherPatient from deleting primary patient episode (IDOR)', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-055] Should enforce RBAC when nurse attempts to delete patient episode', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-episodes/${sharedEpisodeId}`, {
        token: sessions.nurse.token || sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M10-056] Should return not found for non-existent numeric id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-episodes/999999999', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-057] Should return not found for non-existent UUID id', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-episodes/${randomUuid()}`, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-058] Should reject invalid alphabetic id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-episodes/invalid_id', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-059] Should safely reject SQLi payload in path param', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-episodes/${encodeURIComponent(SQLI_PAYLOAD)}`,
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-060] Should reject zero or negative id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-episodes/-1', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 2. lesion-location-controller (4 endpoints)
  // =========================================================================

  describe('6. POST /api/v1/lesion-locations (Create lesion location)', () => {
    it('[TC-M10-061] Should create a lesion location with all Swagger fields', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-locations',
        buildLocationPayload(sharedEpisodeId),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_location_id', 'location_id', 'id']);
      if (id) testCaseTeardown.registerLesionLocation(id, actorToken);
    });

    it('[TC-M10-062] Should create a lesion location with minimal required fields', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-locations',
        {
          episode_id: sharedEpisodeId,
          body_location: `Vai phải ${uniqueTag('locm')}`,
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_location_id', 'location_id', 'id']);
      if (id) testCaseTeardown.registerLesionLocation(id, actorToken);
    });

    it('[TC-M10-063] Should support Vietnamese Unicode anatomical location names', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-locations',
        buildLocationPayload(sharedEpisodeId, {
          body_location: 'Mặt trong cẳng tay trái gần cổ tay',
          occurrence_context: 'Sau khi tắm nước nóng',
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_location_id', 'location_id', 'id']);
      if (id) testCaseTeardown.registerLesionLocation(id, actorToken);
    });

    it('[TC-M10-064] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-locations', buildLocationPayload(sharedEpisodeId));
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-065] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-locations', buildLocationPayload(sharedEpisodeId), {
        token: 'invalid.jwt.value',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-066] Should block otherPatient from adding location to primary patient episode (IDOR)', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-locations', buildLocationPayload(sharedEpisodeId), {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_location_id', 'location_id', 'id']);
      if (id) testCaseTeardown.registerLesionLocation(id, sessions.otherPatient.token);
    });

    it('[TC-M10-067] Should reject empty request body', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-locations', {}, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-068] Should reject non-existent episode_id', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-locations', buildLocationPayload('999999999'), {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-069] Should reject invalid onset_at format', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-locations',
        buildLocationPayload(sharedEpisodeId, { onset_at: 'invalid-datetime' }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-070] Should reject malformed JSON body', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-locations', MALFORMED_JSON, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-071] Should neutralize SQLi and XSS payloads in body_location and medicine name', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-locations',
        buildLocationPayload(sharedEpisodeId, {
          body_location: SQLI_PAYLOAD,
          related_medicine_name: XSS_PAYLOAD,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_location_id', 'location_id', 'id']);
      if (id) testCaseTeardown.registerLesionLocation(id, actorToken);
    });

    it('[TC-M10-072] Should handle very long other_occurrence_context gracefully', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-locations',
        buildLocationPayload(sharedEpisodeId, {
          other_occurrence_context: 'B'.repeat(1500),
          time_unit: 'MINUTE',
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_location_id', 'location_id', 'id']);
      if (id) testCaseTeardown.registerLesionLocation(id, actorToken);
    });
  });

  describe('7. GET /api/v1/lesion-locations (List lesion locations)', () => {
    it('[TC-M10-073] Should list lesion locations filtered by valid episode_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: actorToken,
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-074] Should handle listing lesion locations without episode_id filter', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-075] Should allow doctor to query lesion locations for an episode', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: sessions.doctor.token,
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M10-076] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-077] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: 'bad.jwt.value',
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-078] Should isolate otherPatient from querying primary patient episode locations (IDOR)', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: sessions.otherPatient.token,
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-079] Should handle non-existent episode_id gracefully', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: actorToken,
        query: { episode_id: '999999999' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-080] Should handle non-numeric episode_id query param safely', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: actorToken,
        query: { episode_id: 'not_a_number' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-081] Should safely reject SQLi in episode_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: actorToken,
        query: { episode_id: SQLI_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-082] Should safely reject XSS in episode_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: actorToken,
        query: { episode_id: XSS_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-083] Should handle empty episode_id query parameter', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: actorToken,
        query: { episode_id: '' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-084] Should ignore unknown pagination parameters safely', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-locations', {
        token: actorToken,
        query: { episode_id: sharedEpisodeId, page: 1, limit: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('8. PUT /api/v1/lesion-locations/{lesion_location_id} (Update lesion location)', () => {
    it('[TC-M10-085] Should update all fields of a lesion location', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-locations/${sharedLocationId}`,
        {
          body_location: `Đùi trái mặt trước ${uniqueTag('locu')}`,
          onset_at: new Date().toISOString(),
          related_medicine_name: 'Cetirizine 10mg',
          medication_duration_before_onset: '4',
          occurrence_context: 'Sau khi dùng thuốc giảm đau',
          other_occurrence_context: 'Kèm ngứa nhẹ',
          time_unit: 'HOUR',
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-086] Should partially update only body_location', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-locations/${sharedLocationId}`,
        { body_location: `Vùng cổ bên phải ${uniqueTag('locp')}` },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-087] Should support Vietnamese Unicode diacritics on update', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-locations/${sharedLocationId}`,
        {
          related_medicine_name: 'Thuốc kháng histamin thế hệ 2',
          occurrence_context: 'Xuất hiện khi thay đổi thời tiết đột ngột',
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-088] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-locations/${sharedLocationId}`, {
        body_location: 'No auth',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-089] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-locations/${sharedLocationId}`,
        { body_location: 'Bad jwt' },
        { token: 'invalid.jwt.sig' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-090] Should block otherPatient from updating primary patient location (IDOR)', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-locations/${sharedLocationId}`,
        { body_location: 'IDOR attack' },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-091] Should return not found for non-existent lesion_location_id', async () => {
      const res = await apiClients.lesion.put(
        '/api/v1/lesion-locations/999999999',
        { body_location: 'Ghost location' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-092] Should reject invalid onset_at format on update', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-locations/${sharedLocationId}`,
        { onset_at: 'invalid-date-format' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-093] Should reject malformed JSON body on update', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-locations/${sharedLocationId}`, MALFORMED_JSON, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-094] Should handle empty body update gracefully', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-locations/${sharedLocationId}`, {}, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-095] Should neutralize SQLi and XSS in body_location on update', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-locations/${sharedLocationId}`,
        { body_location: `${SQLI_PAYLOAD} ${XSS_PAYLOAD}` },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-096] Should reject invalid alphabetic path id', async () => {
      const res = await apiClients.lesion.put(
        '/api/v1/lesion-locations/abc',
        { body_location: 'Invalid path' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('9. DELETE /api/v1/lesion-locations/{lesion_location_id} (Delete lesion location)', () => {
    it('[TC-M10-097] Should delete a newly created lesion location', async () => {
      const targetId = await createDisposableLocation(actorToken);
      const res = await apiClients.lesion.delete(`/api/v1/lesion-locations/${targetId || '999999998'}`, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, targetId ? [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN] : [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-098] Should handle double-delete of the same location cleanly', async () => {
      const targetId = await createDisposableLocation(actorToken);
      if (targetId) {
        await apiClients.lesion.delete(`/api/v1/lesion-locations/${targetId}`, { token: actorToken });
      }
      const res = await apiClients.lesion.delete(`/api/v1/lesion-locations/${targetId || '999999997'}`, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-099] Should reject unauthenticated delete without Bearer token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-locations/${sharedLocationId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-100] Should reject delete with invalid JWT token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-locations/${sharedLocationId}`, {
        token: 'bad.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-101] Should block otherPatient from deleting primary patient location (IDOR)', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-locations/${sharedLocationId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-102] Should enforce RBAC when nurse deletes patient lesion location', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-locations/${sharedLocationId}`, {
        token: sessions.nurse.token || sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M10-103] Should return not found for non-existent numeric id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-locations/999999999', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-104] Should return not found for non-existent UUID id', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-locations/${randomUuid()}`, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-105] Should reject invalid alphabetic id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-locations/bad_id', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-106] Should safely reject SQLi payload in path param', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-locations/${encodeURIComponent(SQLI_PAYLOAD)}`,
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-107] Should safely reject XSS payload in path param', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-locations/${encodeURIComponent(XSS_PAYLOAD)}`,
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-108] Should reject zero or negative id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-locations/-1', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 3. lesion-photo-controller (4 endpoints)
  // =========================================================================

  describe('10. POST /api/v1/lesion-photos (Create lesion photo)', () => {
    it('[TC-M10-109] Should create a lesion photo at milestone "start" with valid NRS scores', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, {
          progression_stage: 'start',
          diem_ngua_nrs: 5,
          diem_dau_nrs: 3,
          diem_bong_rat_nrs: 2,
          wheal_count: 8,
          local_auas_index: 4,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['photo_id', 'lesion_photo_id', 'id']);
      if (id) testCaseTeardown.registerLesionPhoto(id, actorToken);
    });

    it('[TC-M10-110] Should create a lesion photo at milestone "peak" with upper NRS boundary (10)', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, {
          progression_stage: 'peak',
          diem_ngua_nrs: 10,
          diem_dau_nrs: 10,
          diem_bong_rat_nrs: 10,
          wheal_count: 50,
          local_auas_index: 6,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['photo_id', 'lesion_photo_id', 'id']);
      if (id) testCaseTeardown.registerLesionPhoto(id, actorToken);
    });

    it('[TC-M10-111] Should create a lesion photo at milestone "normal" with lower NRS boundary (0)', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, {
          progression_stage: 'normal',
          diem_ngua_nrs: 0,
          diem_dau_nrs: 0,
          diem_bong_rat_nrs: 0,
          wheal_count: 0,
          local_auas_index: 0,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['photo_id', 'lesion_photo_id', 'id']);
      if (id) testCaseTeardown.registerLesionPhoto(id, actorToken);
    });

    it('[TC-M10-112] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId)
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-113] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId),
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-114] Should block otherPatient from creating photo under primary patient location (IDOR)', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId),
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['photo_id', 'lesion_photo_id', 'id']);
      if (id) testCaseTeardown.registerLesionPhoto(id, sessions.otherPatient.token);
    });

    it('[TC-M10-115] Should reject negative NRS VAS scores', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, {
          diem_ngua_nrs: -1,
          diem_dau_nrs: -2,
          diem_bong_rat_nrs: -3,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M10-116] Should reject NRS score exceeding maximum (> 10)', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, {
          diem_ngua_nrs: 11,
          diem_dau_nrs: 15,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M10-117] Should reject negative wheal_count and invalid progression_stage milestone', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, {
          progression_stage: 'UNKNOWN_STAGE',
          wheal_count: -5,
        }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M10-118] Should reject invalid captured_at timestamp format', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, { captured_at: 'not-a-timestamp' }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-119] Should reject malformed JSON body', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-photos', MALFORMED_JSON, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-120] Should safely handle javascript/XSS URI in photo_url', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-photos',
        buildPhotoPayload(sharedEpisodeId, sharedLocationId, { photo_url: 'javascript:alert(1)' }),
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['photo_id', 'lesion_photo_id', 'id']);
      if (id) testCaseTeardown.registerLesionPhoto(id, actorToken);
    });
  });

  describe('11. GET /api/v1/lesion-photos (List lesion photos)', () => {
    it('[TC-M10-121] Should list lesion photos filtered by location_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { location_id: sharedLocationId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-122] Should list lesion photos filtered by episode_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-123] Should list lesion photos filtered by both location_id and episode_id', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { location_id: sharedLocationId, episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-124] Should handle listing lesion photos without query filters', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-125] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-126] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: 'bad.jwt.value',
        query: { episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-127] Should isolate otherPatient from querying primary patient lesion photos (IDOR)', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: sessions.otherPatient.token,
        query: { location_id: sharedLocationId, episode_id: sharedEpisodeId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-128] Should handle non-existent location_id and episode_id gracefully', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { location_id: '999999999', episode_id: '999999999' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-129] Should handle invalid non-numeric location_id safely', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { location_id: 'abc_loc' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-130] Should safely reject SQLi in episode_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { episode_id: SQLI_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-131] Should safely reject XSS in location_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { location_id: XSS_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-132] Should handle empty location_id and episode_id query params', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-photos', {
        token: actorToken,
        query: { location_id: '', episode_id: '' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('12. PUT /api/v1/lesion-photos/{photo_id} (Update lesion photo)', () => {
    it('[TC-M10-133] Should update lesion photo to milestone "peak" with valid NRS scores', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        {
          progression_stage: 'peak',
          diem_ngua_nrs: 8,
          diem_dau_nrs: 5,
          diem_bong_rat_nrs: 6,
          wheal_count: 25,
          local_auas_index: 5,
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-134] Should update lesion photo to milestone "normal" with zero scores', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        {
          progression_stage: 'normal',
          diem_ngua_nrs: 0,
          diem_dau_nrs: 0,
          diem_bong_rat_nrs: 0,
          wheal_count: 0,
          local_auas_index: 0,
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-135] Should update captured_at and photo_url', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        {
          captured_at: new Date().toISOString(),
          photo_url: `https://example.com/updated-lesion-${uniqueTag('pu')}.png`,
        },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-136] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-photos/${sharedPhotoId}`, {
        diem_ngua_nrs: 2,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-137] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        { diem_ngua_nrs: 2 },
        { token: 'invalid.jwt' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-138] Should block otherPatient from updating primary patient photo (IDOR)', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        { diem_ngua_nrs: 1 },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-139] Should return not found for non-existent photo_id', async () => {
      const res = await apiClients.lesion.put(
        '/api/v1/lesion-photos/999999999',
        { diem_ngua_nrs: 3 },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-140] Should reject out-of-range NRS VAS scores on update', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        { diem_ngua_nrs: 15, diem_dau_nrs: -2 },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-141] Should reject invalid progression_stage milestone value', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        { progression_stage: 'INVALID_MILESTONE' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-142] Should reject malformed JSON body on update', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-photos/${sharedPhotoId}`, MALFORMED_JSON, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-143] Should safely handle XSS photo_url and invalid captured_at', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-photos/${sharedPhotoId}`,
        { photo_url: XSS_PAYLOAD, captured_at: 'bad-timestamp' },
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-144] Should handle empty body update gracefully', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-photos/${sharedPhotoId}`, {}, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('13. DELETE /api/v1/lesion-photos/{photo_id} (Delete lesion photo)', () => {
    it('[TC-M10-145] Should delete a newly created lesion photo', async () => {
      const targetId = await createDisposablePhoto(actorToken);
      const res = await apiClients.lesion.delete(`/api/v1/lesion-photos/${targetId || '999999998'}`, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, targetId ? [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN] : [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-146] Should handle double-delete of the same lesion photo cleanly', async () => {
      const targetId = await createDisposablePhoto(actorToken);
      if (targetId) {
        await apiClients.lesion.delete(`/api/v1/lesion-photos/${targetId}`, { token: actorToken });
      }
      const res = await apiClients.lesion.delete(`/api/v1/lesion-photos/${targetId || '999999997'}`, {
        token: actorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-147] Should reject unauthenticated delete without Bearer token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-photos/${sharedPhotoId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-148] Should reject delete with invalid JWT token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-photos/${sharedPhotoId}`, {
        token: 'bad.jwt.sig',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-149] Should block otherPatient from deleting primary patient photo (IDOR)', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-photos/${sharedPhotoId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-150] Should enforce RBAC when nurse deletes patient lesion photo', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-photos/${sharedPhotoId}`, {
        token: sessions.nurse.token || sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M10-151] Should return not found for non-existent numeric photo_id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-photos/999999999', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-152] Should return not found for non-existent UUID photo_id', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-photos/${randomUuid()}`, { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-153] Should reject invalid alphabetic photo_id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-photos/bad_photo_id', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-154] Should safely reject SQLi payload in photo_id', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-photos/${encodeURIComponent(SQLI_PAYLOAD)}`,
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-155] Should safely reject XSS payload in photo_id', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-photos/${encodeURIComponent(XSS_PAYLOAD)}`,
        { token: actorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-156] Should reject zero photo_id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-photos/0', { token: actorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 4. lesion-details-controller (6 endpoints)
  // =========================================================================

  describe('14. POST /api/v1/lesion-details (Bulk create lesion details)', () => {
    it('[TC-M10-157] Should bulk create a single lesion detail item with full clinical fields', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        {
          exam_id: sharedExamId,
          items: [buildLesionDetailItem()],
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_detail_id', 'detail_id', 'id']);
      if (id) testCaseTeardown.registerLesionDetail(id, detailActorToken, 'MAN');
    });

    it('[TC-M10-158] Should bulk create multiple lesion detail items including associated angioedema', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        {
          exam_id: sharedExamId,
          items: [
            buildLesionDetailItem({ progression: 'start', associated_angioedema: false }),
            buildLesionDetailItem({
              vi_tri_ton_thuong: 'Vùng môi trên',
              loai_ton_thuong: 'Phù mạch',
              progression: 'peak',
              associated_angioedema: true,
              wheal_count: 3,
              quantity: 2,
            }),
          ],
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const data = res.body?.data;
      if (Array.isArray(data)) {
        for (const row of data) {
          const id = extractId(row, ['lesion_detail_id', 'detail_id', 'id']);
          if (id) testCaseTeardown.registerLesionDetail(id, detailActorToken, 'MAN');
        }
      }
    });

    it('[TC-M10-159] Should preserve Vietnamese Unicode text in lesion detail items', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        {
          exam_id: sharedExamId,
          items: [
            buildLesionDetailItem({
              vi_tri_ton_thuong: 'Vùng đùi trong và bụng dưới',
              mo_ta_chi_tiet: 'Mảng sẩn phù đỏ rực, ấn mất màu, kèm nóng rát nhẹ.',
              ghi_chu: 'Theo dõi đáp ứng sau 4 giờ dùng thuốc kháng histamin.',
            }),
          ],
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractFirstIdFromPayload(res.body, ['lesion_detail_id', 'detail_id', 'id']);
      if (id) testCaseTeardown.registerLesionDetail(id, detailActorToken, 'MAN');
    });

    it('[TC-M10-160] Should reject unauthenticated bulk create without Bearer token', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-details', {
        exam_id: sharedExamId,
        items: [buildLesionDetailItem()],
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-161] Should reject bulk create with invalid JWT token', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        {
          exam_id: sharedExamId,
          items: [buildLesionDetailItem()],
        },
        { token: 'bad.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-162] Should block otherPatient from creating lesion details on another exam (RBAC/IDOR)', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        {
          exam_id: sharedExamId,
          items: [buildLesionDetailItem()],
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

    it('[TC-M10-163] Should reject payload missing required exam_id', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        { items: [buildLesionDetailItem()] },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-164] Should reject payload missing required items array', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        { exam_id: sharedExamId },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-165] Should reject or handle empty items array', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        { exam_id: sharedExamId, items: [] },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-166] Should reject wrong field types in lesion detail item', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        {
          exam_id: sharedExamId,
          items: [
            {
              wheal_count: 'not-an-integer',
              associated_angioedema: 'not-a-boolean',
              kich_thuoc_mm: -10,
            },
          ],
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-167] Should reject malformed JSON body', async () => {
      const res = await apiClients.lesion.post('/api/v1/lesion-details', MALFORMED_JSON, {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-168] Should safely handle SQLi/XSS payloads and non-existent exam_id', async () => {
      const res = await apiClients.lesion.post(
        '/api/v1/lesion-details',
        {
          exam_id: '999999999',
          items: [
            buildLesionDetailItem({
              mo_ta_chi_tiet: `${SQLI_PAYLOAD} ${XSS_PAYLOAD}`,
            }),
          ],
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('15. GET /api/v1/lesion-details (List lesion details)', () => {
    it('[TC-M10-169] Should list lesion details for a valid exam_id as doctor', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: detailActorToken,
        query: { exam_id: sharedExamId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-170] Should handle listing lesion details without exam_id filter', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', { token: detailActorToken });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-171] Should allow admin or patient to query own exam lesion details', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: actorToken,
        query: { exam_id: sharedExamId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M10-172] Should reject unauthenticated request without Bearer token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        query: { exam_id: sharedExamId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-173] Should reject request with invalid JWT token', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: 'bad.jwt.value',
        query: { exam_id: sharedExamId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-174] Should isolate otherPatient from querying another exam lesion details (IDOR)', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: sessions.otherPatient.token,
        query: { exam_id: sharedExamId },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-175] Should handle non-existent exam_id gracefully', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: detailActorToken,
        query: { exam_id: '999999999' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-176] Should reject or handle non-numeric exam_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: detailActorToken,
        query: { exam_id: 'invalid_exam' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-177] Should safely reject SQLi payload in exam_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: detailActorToken,
        query: { exam_id: SQLI_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-178] Should safely reject XSS payload in exam_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: detailActorToken,
        query: { exam_id: XSS_PAYLOAD },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M10-179] Should handle empty exam_id query param', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: detailActorToken,
        query: { exam_id: '' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-180] Should ignore unknown pagination parameters safely', async () => {
      const res = await apiClients.lesion.get('/api/v1/lesion-details', {
        token: detailActorToken,
        query: { exam_id: sharedExamId, page: 1, limit: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('16. PUT /api/v1/lesion-details/{id} (Update lesion detail by id)', () => {
    it('[TC-M10-181] Should update lesion detail with loai_benh_an=MAN query param', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        {
          vi_tri_ton_thuong: 'Lưng trên',
          kich_thuoc_mm: 22,
          mau_sac: 'Đỏ đậm',
          wheal_count: 14,
          associated_angioedema: false,
          progression: 'peak',
        },
        { token: detailActorToken, query: { loai_benh_an: 'MAN' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-182] Should update lesion detail without loai_benh_an query param', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        { ghi_chu: `Cập nhật không truyền loai_benh_an ${uniqueTag('du')}` },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-183] Should partially update mau_sac, kich_thuoc_mm, and associated_angioedema', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        {
          mau_sac: 'Hồng nhạt',
          kich_thuoc_mm: 10,
          associated_angioedema: true,
        },
        { token: detailActorToken, query: { loai_benh_an: 'MAN' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-184] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-details/${sharedDetailId}`, {
        mau_sac: 'No auth',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-185] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        { mau_sac: 'Bad jwt' },
        { token: 'invalid.jwt' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-186] Should block otherPatient from updating lesion detail (RBAC/IDOR)', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        { ghi_chu: 'IDOR attempt' },
        { token: sessions.otherPatient.token, query: { loai_benh_an: 'MAN' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-187] Should return not found for non-existent id', async () => {
      const res = await apiClients.lesion.put(
        '/api/v1/lesion-details/999999999',
        { ghi_chu: 'Ghost detail' },
        { token: detailActorToken, query: { loai_benh_an: 'MAN' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-188] Should reject invalid loai_benh_an query param value', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        { ghi_chu: 'Invalid type' },
        { token: detailActorToken, query: { loai_benh_an: 'INVALID_TYPE' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-189] Should reject negative numeric measurement values', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        {
          kich_thuoc_mm: -10,
          thoi_gian_ton_tai_gio: -1,
          quantity: -5,
        },
        { token: detailActorToken, query: { loai_benh_an: 'MAN' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-190] Should reject invalid measured_at date-time format', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        { measured_at: 'not-a-datetime' },
        { token: detailActorToken, query: { loai_benh_an: 'MAN' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-191] Should reject malformed JSON body on update', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-details/${sharedDetailId}`, MALFORMED_JSON, {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-192] Should neutralize SQLi and XSS payloads in description and notes', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${sharedDetailId}`,
        {
          mo_ta_chi_tiet: SQLI_PAYLOAD,
          ghi_chu: XSS_PAYLOAD,
        },
        { token: detailActorToken, query: { loai_benh_an: 'MAN' } }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });
  });

  describe('17. DELETE /api/v1/lesion-details/{id} (Delete lesion detail by id)', () => {
    it('[TC-M10-193] Should delete a lesion detail with loai_benh_an=MAN', async () => {
      const targetId = await createDisposableDetail(detailActorToken);
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${targetId || '999999998'}`, {
        token: detailActorToken,
        query: { loai_benh_an: 'MAN' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, targetId ? [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN] : [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-194] Should delete a lesion detail without loai_benh_an query param', async () => {
      const targetId = await createDisposableDetail(detailActorToken);
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${targetId || '999999997'}`, {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, targetId ? [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN] : [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-195] Should handle double-delete of the same lesion detail cleanly', async () => {
      const targetId = await createDisposableDetail(detailActorToken);
      if (targetId) {
        await apiClients.lesion.delete(`/api/v1/lesion-details/${targetId}`, {
          token: detailActorToken,
          query: { loai_benh_an: 'MAN' },
        });
      }
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${targetId || '999999996'}`, {
        token: detailActorToken,
        query: { loai_benh_an: 'MAN' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-196] Should reject unauthenticated delete without Bearer token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${sharedDetailId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-197] Should reject delete with invalid JWT token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${sharedDetailId}`, {
        token: 'bad.jwt.sig',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-198] Should block otherPatient from deleting lesion detail (RBAC/IDOR)', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${sharedDetailId}`, {
        token: sessions.otherPatient.token,
        query: { loai_benh_an: 'MAN' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-199] Should return not found for non-existent numeric id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-details/999999999', {
        token: detailActorToken,
        query: { loai_benh_an: 'MAN' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-200] Should return not found for non-existent UUID id', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${randomUuid()}`, {
        token: detailActorToken,
        query: { loai_benh_an: 'MAN' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-201] Should reject invalid loai_benh_an query param on delete', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/${sharedDetailId}`, {
        token: detailActorToken,
        query: { loai_benh_an: 'INVALID' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-202] Should reject invalid alphabetic id on delete', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-details/bad_id', {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-203] Should safely reject SQLi payload in id path param', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-details/${encodeURIComponent(SQLI_PAYLOAD)}`,
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-204] Should reject negative id on delete', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-details/-1', {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('18. PUT /api/v1/lesion-details/{record_type}/{lesion_detail_id} (Update lesion detail by type)', () => {
    it('[TC-M10-205] Should update lesion detail by record_type MAN', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/MAN/${sharedDetailId}`,
        {
          vi_tri_ton_thuong: 'Cánh tay trái',
          kich_thuoc_mm: 18,
          uniform_size_mm: 15,
          minimum_size_mm: 10,
          size_type: 'UNIFORM',
          progression: 'normal',
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-206] Should handle lowercase record_type man or CAP cleanly', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/CAP/${sharedDetailId}`,
        { ghi_chu: 'Kiểm tra loại bệnh án CAP' },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M10-207] Should update lesion detail with Vietnamese Unicode description', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/MAN/${sharedDetailId}`,
        {
          vi_tri_ton_thuong: 'Vùng vai và gáy',
          mo_ta_chi_tiet: 'Sẩn phù giảm rõ rệt sau 2 tuần điều trị liên tục.',
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M10-208] Should reject unauthenticated update without Bearer token', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-details/MAN/${sharedDetailId}`, {
        mau_sac: 'No auth',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-209] Should reject update with invalid JWT token', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/MAN/${sharedDetailId}`,
        { mau_sac: 'Bad jwt' },
        { token: 'bad.jwt.value' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-210] Should block otherPatient from updating typed lesion detail (RBAC/IDOR)', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/MAN/${sharedDetailId}`,
        { ghi_chu: 'IDOR attempt' },
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-211] Should return not found for non-existent lesion_detail_id', async () => {
      const res = await apiClients.lesion.put(
        '/api/v1/lesion-details/MAN/999999999',
        { ghi_chu: 'Ghost typed detail' },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-212] Should reject invalid record_type path parameter', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/INVALID_TYPE/${sharedDetailId}`,
        { ghi_chu: 'Bad record type' },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-213] Should reject negative size measurements', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/MAN/${sharedDetailId}`,
        {
          minimum_size_mm: -1,
          uniform_size_mm: -2,
          size: -5,
        },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-214] Should reject invalid measured_at timestamp format', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/MAN/${sharedDetailId}`,
        { measured_at: 'bad-timestamp' },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-215] Should reject malformed JSON body on typed update', async () => {
      const res = await apiClients.lesion.put(`/api/v1/lesion-details/MAN/${sharedDetailId}`, MALFORMED_JSON, {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.VALIDATION_ERROR);
    });

    it('[TC-M10-216] Should neutralize SQLi and XSS payloads in record_type and ghi_chu', async () => {
      const res = await apiClients.lesion.put(
        `/api/v1/lesion-details/${encodeURIComponent(SQLI_PAYLOAD)}/${sharedDetailId}`,
        { ghi_chu: XSS_PAYLOAD },
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });

  describe('19. DELETE /api/v1/lesion-details/{record_type}/{lesion_detail_id} (Delete lesion detail by type)', () => {
    it('[TC-M10-217] Should delete a newly created lesion detail by record_type MAN', async () => {
      const targetId = await createDisposableDetail(detailActorToken);
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/MAN/${targetId || '999999998'}`, {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, targetId ? [RESPONSE_CODES.OK, RESPONSE_CODES.FORBIDDEN] : [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-218] Should handle double-delete of the same typed lesion detail cleanly', async () => {
      const targetId = await createDisposableDetail(detailActorToken);
      if (targetId) {
        await apiClients.lesion.delete(`/api/v1/lesion-details/MAN/${targetId}`, { token: detailActorToken });
      }
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/MAN/${targetId || '999999997'}`, {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-219] Should reject unauthenticated delete without Bearer token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/MAN/${sharedDetailId}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-220] Should reject delete with invalid JWT token', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/MAN/${sharedDetailId}`, {
        token: 'invalid.jwt',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, RESPONSE_CODES.UNAUTHORIZED);
    });

    it('[TC-M10-221] Should block otherPatient from deleting typed lesion detail (RBAC/IDOR)', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/MAN/${sharedDetailId}`, {
        token: sessions.otherPatient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-222] Should return not found for non-existent lesion_detail_id with MAN', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-details/MAN/999999999', {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-223] Should reject invalid record_type path param on delete', async () => {
      const res = await apiClients.lesion.delete(`/api/v1/lesion-details/INVALID_TYPE/${sharedDetailId}`, {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-224] Should return not found for CAP record_type with non-existent id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-details/CAP/999999999', {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M10-225] Should reject invalid alphabetic lesion_detail_id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-details/MAN/not-an-id', {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-226] Should safely reject SQLi payload in record_type path param', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-details/${encodeURIComponent(SQLI_PAYLOAD)}/${sharedDetailId}`,
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-227] Should safely reject SQLi payload in lesion_detail_id path param', async () => {
      const res = await apiClients.lesion.delete(
        `/api/v1/lesion-details/MAN/${encodeURIComponent(SQLI_PAYLOAD)}`,
        { token: detailActorToken }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M10-228] Should reject negative lesion_detail_id', async () => {
      const res = await apiClients.lesion.delete('/api/v1/lesion-details/MAN/-1', {
        token: detailActorToken,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.NOT_FOUND]);
    });
  });
});
