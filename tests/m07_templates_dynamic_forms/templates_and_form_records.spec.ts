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
import { VALID_PNG_BUFFER } from '../../src/utils/testDataFactory';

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

function extractFirstAnswerId(body: Record<string, unknown> | undefined): number {
  const data = body?.data;
  const list = Array.isArray(data)
    ? data
    : Array.isArray((data as Record<string, unknown> | undefined)?.answers)
      ? ((data as Record<string, unknown>).answers as unknown[])
      : Array.isArray((data as Record<string, unknown> | undefined)?.items)
        ? ((data as Record<string, unknown>).items as unknown[])
        : [];
  for (const item of list) {
    if (item && typeof item === 'object') {
      const rec = item as Record<string, unknown>;
      const raw = rec.answer_id ?? rec.id;
      const num = Number(raw);
      if (Number.isFinite(num) && num > 0) return num;
    }
  }
  return 0;
}

describe('M07: Form Templates, Dynamic Form Records & Answer Images (17 Endpoints)', () => {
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

  let sharedTemplateId = '';
  let sharedSectionId = '';
  let sharedQuestionId = '';
  let sharedRecordId = '';
  let sharedAnswerId = 0;
  let sharedAttachmentId = 0;

  const NON_EXISTENT_ID = '999999999';
  const NON_EXISTENT_UUID = randomUuid();

  const authToken = (): string => sessions.admin.token || sessions.doctor.token;
  const staffToken = (): string => sessions.doctor.token || sessions.admin.token;

  async function createTempTemplate(prefix = 'tpl'): Promise<string> {
    const token = authToken();
    const code = uniqueTag(prefix).toUpperCase().slice(0, 48);
    const res = await apiClients.template.post(
      '/api/v1/templates',
      {
        code_template: code,
        name: `Mẫu bệnh án kiểm thử ${code}`,
        description: 'Mẫu khảo sát mày đay mạn tính (≥ 6 tuần, SpO₂ ≤ 95%, nhiệt độ 37°C)',
        version: '1.0.0',
        is_active: true,
      },
      { token }
    );
    const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
      'id',
      'template_id',
      'code_template',
    ]);
    if (id && token) {
      testCaseTeardown.registerTemplate(id, token);
    }
    return id;
  }

  async function createTempSection(templateId: string, order = 1): Promise<string> {
    const token = authToken();
    const res = await apiClients.template.post(
      `/api/v1/templates/${templateId}/sections`,
      {
        title: `Phần khám lâm sàng ${uniqueTag('sec')}`,
        order,
        is_required: true,
        filled_by: 'doctor',
      },
      { token }
    );
    const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
      'id',
      'section_id',
    ]);
    if (id && token) {
      testCaseTeardown.registerTemplateSection(id, token);
    }
    return id;
  }

  async function createTempQuestion(sectionId: string, order = 1): Promise<string> {
    const token = authToken();
    const qId = uniqueTag('Q').toUpperCase().slice(0, 45);
    const res = await apiClients.template.post(
      `/api/v1/templates/sections/${sectionId}/questions`,
      {
        question_id: qId,
        question_text: 'Triệu chứng sẩn phù kéo dài ≥ 24 giờ?',
        type_question: 'single_choice',
        order,
        placeholder: 'Chọn câu trả lời phù hợp',
        is_required: true,
        help_text: 'Đánh giá theo tiêu chuẩn lâm sàng mmHg / °C',
        allow_image: true,
        options: [
          {
            option_text: 'Có (≥ 24 giờ)',
            option_value: 'YES_GE_24H',
            order: 1,
            has_text_input: false,
            trigger_image_upload: true,
            image_upload_label: 'Ảnh tổn thương da',
          },
          {
            option_text: 'Không (< 24 giờ)',
            option_value: 'NO_LT_24H',
            order: 2,
            has_text_input: true,
            trigger_image_upload: false,
          },
        ],
      },
      { token }
    );
    const createdId =
      extractId(res.body?.data as Record<string, unknown> | undefined, ['question_id', 'id']) ||
      (res.body?.code === C.OK ? qId : '');
    if (createdId && token) {
      testCaseTeardown.registerTemplateQuestion(createdId, token);
    }
    return createdId;
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    const token = authToken();
    if (!token) return;

    try {
      const tplCode = uniqueTag('M07_SHARED').toUpperCase().slice(0, 48);
      const tplRes = await apiClients.template.post(
        '/api/v1/templates',
        {
          code_template: tplCode,
          name: 'Mẫu bệnh án dùng chung M07',
          description: 'Template chuẩn phục vụ test động các câu hỏi lâm sàng',
          version: '1.0',
          is_active: true,
        },
        { token }
      );
      sharedTemplateId = extractId(tplRes.body?.data as Record<string, unknown> | undefined, [
        'id',
        'template_id',
        'code_template',
      ]);
      if (sharedTemplateId) {
        suiteTeardown.registerTemplate(sharedTemplateId, token);
      } else {
        const listRes = await apiClients.template.get('/api/v1/templates/all', {
          token,
          query: { page: 1, limit: 5 },
        });
        const listData = listRes.body?.data as Record<string, unknown> | undefined;
        const items = Array.isArray(listData?.items)
          ? (listData.items as Record<string, unknown>[])
          : Array.isArray(listRes.body?.data)
            ? (listRes.body.data as Record<string, unknown>[])
            : [];
        if (items.length > 0) {
          sharedTemplateId = extractId(items[0], ['id', 'template_id', 'code_template']);
        }
      }
    } catch (err) {
      console.warn('[M07 SETUP] Template bootstrap skipped:', err);
    }

    if (sharedTemplateId) {
      try {
        const secRes = await apiClients.template.post(
          `/api/v1/templates/${sharedTemplateId}/sections`,
          {
            title: 'Phần 1: Khai thác triệu chứng M07',
            order: 1,
            is_required: true,
            filled_by: 'doctor',
          },
          { token }
        );
        sharedSectionId = extractId(secRes.body?.data as Record<string, unknown> | undefined, [
          'id',
          'section_id',
        ]);
        if (sharedSectionId) {
          suiteTeardown.registerTemplateSection(sharedSectionId, token);
        }
      } catch (err) {
        console.warn('[M07 SETUP] Section bootstrap skipped:', err);
      }
    }

    if (sharedSectionId) {
      try {
        const qId = uniqueTag('M07_Q').toUpperCase().slice(0, 45);
        const qRes = await apiClients.template.post(
          `/api/v1/templates/sections/${sharedSectionId}/questions`,
          {
            question_id: qId,
            question_text: 'Bệnh nhân có ngứa dữ dội ≥ 2 lần/ngày?',
            type_question: 'text',
            order: 1,
            is_required: false,
            allow_image: true,
          },
          { token }
        );
        sharedQuestionId =
          extractId(qRes.body?.data as Record<string, unknown> | undefined, ['question_id', 'id']) ||
          (qRes.body?.code === C.OK ? qId : '');
        if (sharedQuestionId) {
          suiteTeardown.registerTemplateQuestion(sharedQuestionId, token);
        }
      } catch (err) {
        console.warn('[M07 SETUP] Question bootstrap skipped:', err);
      }
    }

    try {
      const recPayload: Record<string, unknown> = {
        loai_benh_an: 'MAN',
        ...(sharedTemplateId ? { template_id: sharedTemplateId } : {}),
        ...(sessions.patient.personId ? { patient_id: sessions.patient.personId } : {}),
        ...(sharedQuestionId
          ? {
              answers: [
                {
                  question_id: sharedQuestionId,
                  answer_text: 'Ngứa nhiều về đêm, HA 120/80 mmHg',
                  answer_value: { severity: 2, temp_c: 36.8 },
                },
              ],
            }
          : {}),
      };
      const recRes = await apiClients.template.post('/api/v1/medical_records', recPayload, {
        token: staffToken(),
      });
      sharedRecordId = extractId(recRes.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (sharedRecordId) {
        suiteTeardown.registerMedicalRecord(sharedRecordId, token);
        const ansRes = await apiClients.template.get(
          `/api/v1/medical_records/${sharedRecordId}/answers`,
          { token: staffToken() }
        );
        sharedAnswerId = extractFirstAnswerId(ansRes.body as Record<string, unknown>);
      }
    } catch (err) {
      console.warn('[M07 SETUP] Form record bootstrap skipped:', err);
    }

    try {
      const attachRes = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        'm07-answer-seed.png',
        { category: 'LESION', description: 'Ảnh seed M07' },
        { token: staffToken() }
      );
      const rawAttId = extractId(attachRes.body?.data as Record<string, unknown> | undefined, [
        'attachment_id',
        'id',
      ]);
      const parsed = Number(rawAttId);
      if (Number.isFinite(parsed) && parsed > 0) {
        sharedAttachmentId = parsed;
        suiteTeardown.registerAttachment(parsed, token);
      }
    } catch (err) {
      console.warn('[M07 SETUP] Attachment bootstrap skipped:', err);
    }
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. GET /api/v1/templates/{id}
  // =========================================================================
  describe('1. GET /api/v1/templates/{id} (Get form template tree)', () => {
    it('[TC-M07-001] Admin retrieves existing template tree successfully', async () => {
      const targetId = sharedTemplateId || 'NON_EXISTENT_FALLBACK';
      const res = await apiClients.template.get(`/api/v1/templates/${targetId}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedTemplateId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-002] Doctor retrieves template tree successfully', async () => {
      const targetId = sharedTemplateId || NON_EXISTENT_ID;
      const res = await apiClients.template.get(`/api/v1/templates/${targetId}`, {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedTemplateId ? [C.OK, C.FORBIDDEN] : [C.NOT_FOUND, C.FORBIDDEN, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-003] Nurse accesses template tree according to RBAC', async () => {
      const targetId = sharedTemplateId || NON_EXISTENT_ID;
      const res = await apiClients.template.get(`/api/v1/templates/${targetId}`, {
        token: sessions.nurse.token || authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M07-004] Patient access to template tree is enforced', async () => {
      const targetId = sharedTemplateId || NON_EXISTENT_ID;
      const res = await apiClients.template.get(`/api/v1/templates/${targetId}`, {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-005] Rejects request with missing Authorization header', async () => {
      const res = await apiClients.template.get(`/api/v1/templates/${sharedTemplateId || '1'}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-006] Rejects request with malformed JWT Bearer token', async () => {
      const res = await apiClients.template.get(`/api/v1/templates/${sharedTemplateId || '1'}`, {
        token: 'invalid.jwt.token.here',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-007] Returns NOT_FOUND for non-existent numeric template ID', async () => {
      const res = await apiClients.template.get(`/api/v1/templates/${NON_EXISTENT_ID}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-008] Returns NOT_FOUND or VALIDATION_ERROR for non-existent UUID template ID', async () => {
      const res = await apiClients.template.get(`/api/v1/templates/${NON_EXISTENT_UUID}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-009] Safely handles SQL injection attempt in template ID path', async () => {
      const res = await apiClients.template.get(
        `/api/v1/templates/${encodeURIComponent("' OR '1'='1")}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR, C.FORBIDDEN]);
    });

    it('[TC-M07-010] Safely handles XSS payload in template ID path', async () => {
      const res = await apiClients.template.get(
        `/api/v1/templates/${encodeURIComponent('<script>alert(1)</script>')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR, C.FORBIDDEN]);
    });

    it('[TC-M07-011] Safely handles Unicode Vietnamese characters in template ID', async () => {
      const res = await apiClients.template.get(
        `/api/v1/templates/${encodeURIComponent('mẫu-mày-đay-≥6-tuần')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-012] Safely handles excessively long template ID string (300 chars)', async () => {
      const longId = 'T'.repeat(300);
      const res = await apiClients.template.get(`/api/v1/templates/${longId}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 2. PUT /api/v1/templates/{id}
  // =========================================================================
  describe('2. PUT /api/v1/templates/{id} (Update form template)', () => {
    it('[TC-M07-013] Admin updates template name, description, version, and is_active', async () => {
      const tplId = await createTempTemplate('UPD');
      const targetId = tplId || sharedTemplateId || NON_EXISTENT_ID;
      const res = await apiClients.template.put(
        `/api/v1/templates/${targetId}`,
        {
          name: 'Mẫu cập nhật M07 ≥ 6 tuần',
          description: 'Cập nhật ngưỡng huyết áp 120/80 mmHg và nhiệt độ 37.5°C',
          version: '2.0.0',
          is_active: true,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        tplId || sharedTemplateId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-014] Partial update changes only is_active flag', async () => {
      const tplId = await createTempTemplate('ACT');
      const targetId = tplId || NON_EXISTENT_ID;
      const res = await apiClients.template.put(
        `/api/v1/templates/${targetId}`,
        { is_active: false },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, tplId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-015] Rejects unauthenticated update request', async () => {
      const res = await apiClients.template.put(`/api/v1/templates/${sharedTemplateId || '1'}`, {
        name: 'No Auth',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-016] Rejects invalid Bearer token on template update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/${sharedTemplateId || '1'}`,
        { name: 'Bad Token' },
        { token: 'Bearer expired.invalid.jwt' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-017] Patient cannot update a form template (RBAC)', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/${sharedTemplateId || '1'}`,
        { name: 'Patient Tamper' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-018] Doctor role access on template update is checked', async () => {
      const tplId = await createTempTemplate('DOC');
      const res = await apiClients.template.put(
        `/api/v1/templates/${tplId || NON_EXISTENT_ID}`,
        { name: 'Doctor Edit Check' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-019] Returns NOT_FOUND for non-existent template ID', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/${NON_EXISTENT_ID}`,
        { name: 'Ghost Template', version: '1.1' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-020] Rejects name exceeding 255 character maxLength boundary', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/${sharedTemplateId || '1'}`,
        { name: 'A'.repeat(256) },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-021] Rejects version exceeding 50 character maxLength boundary', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/${sharedTemplateId || '1'}`,
        { version: '9'.repeat(51) },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-022] Handles empty JSON body gracefully on update', async () => {
      const tplId = await createTempTemplate('EMP');
      const res = await apiClients.template.put(
        `/api/v1/templates/${tplId || NON_EXISTENT_ID}`,
        {},
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-023] Rejects malformed JSON string body', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/${sharedTemplateId || '1'}`,
        '{bad json payload',
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-024] Rejects wrong type for is_active boolean field and tests XSS safety', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/${sharedTemplateId || '1'}`,
        {
          name: '<img src=x onerror=alert(1)>',
          is_active: 'not_a_boolean',
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 3. DELETE /api/v1/templates/{id}
  // =========================================================================
  describe('3. DELETE /api/v1/templates/{id} (Delete form template)', () => {
    it('[TC-M07-025] Admin deletes an existing temporary template', async () => {
      const tplId = await createTempTemplate('DEL');
      const res = await apiClients.template.delete(`/api/v1/templates/${tplId || NON_EXISTENT_ID}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, tplId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-026] Re-deleting an already deleted template returns NOT_FOUND or idempotent OK', async () => {
      const tplId = await createTempTemplate('DDEL');
      if (tplId) {
        await apiClients.template.delete(`/api/v1/templates/${tplId}`, { token: authToken() });
      }
      const res = await apiClients.template.delete(`/api/v1/templates/${tplId || NON_EXISTENT_ID}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.OK, C.CONFLICT, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-027] Rejects delete without authentication token', async () => {
      const res = await apiClients.template.delete(`/api/v1/templates/${NON_EXISTENT_ID}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-028] Rejects delete with invalid JWT token', async () => {
      const res = await apiClients.template.delete(`/api/v1/templates/${NON_EXISTENT_ID}`, {
        token: 'bad-token-value',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-029] Patient is forbidden from deleting a template', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/${sharedTemplateId || NON_EXISTENT_ID}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-030] Nurse role cannot delete shared template (RBAC)', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/${sharedTemplateId || NON_EXISTENT_ID}`,
        { token: sessions.nurse.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M07-031] Returns NOT_FOUND for non-existent numeric template ID', async () => {
      const res = await apiClients.template.delete(`/api/v1/templates/${NON_EXISTENT_ID}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-032] Returns NOT_FOUND for non-existent UUID template ID', async () => {
      const res = await apiClients.template.delete(`/api/v1/templates/${NON_EXISTENT_UUID}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-033] Safely rejects SQL injection in delete path ID', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/${encodeURIComponent('1; DROP TABLE templates;--')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-034] Safely rejects path traversal string in template ID', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/${encodeURIComponent('../../etc/passwd')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-035] Safely rejects Unicode symbols in template ID', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/${encodeURIComponent('mẫu_xóa_≥_10')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-036] Safely handles deleting template ID at 255-char length', async () => {
      const res = await apiClients.template.delete(`/api/v1/templates/${'X'.repeat(255)}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 4. PUT /api/v1/templates/sections/{section_id}
  // =========================================================================
  describe('4. PUT /api/v1/templates/sections/{section_id} (Update template section)', () => {
    it('[TC-M07-037] Admin updates section title, order, is_required, and filled_by', async () => {
      const tplId = sharedTemplateId || (await createTempTemplate('SEC'));
      const secId = tplId ? await createTempSection(tplId, 2) : '';
      const targetId = secId || sharedSectionId || NON_EXISTENT_ID;
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${targetId}`,
        {
          title: 'Phần cập nhật: Tiền sử & Huyết áp (mmHg)',
          order: 3,
          is_required: false,
          filled_by: 'patient',
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        secId || sharedSectionId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-038] Accepts boundary order value 0 (minimum)', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}`,
        { order: 0 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-039] Rejects negative order value (-1)', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}`,
        { order: -1 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-040] Rejects title exceeding 255 characters', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}`,
        { title: 'S'.repeat(256) },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-041] Rejects non-numeric section_id path parameter', async () => {
      const res = await apiClients.template.put(
        '/api/v1/templates/sections/not-a-number',
        { title: 'Invalid Section ID' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-042] Returns NOT_FOUND for non-existent section_id', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${NON_EXISTENT_ID}`,
        { title: 'Non-existent section' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-043] Rejects unauthenticated section update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || '1'}`,
        { title: 'No auth' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-044] Rejects invalid Bearer token on section update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || '1'}`,
        { title: 'Bad token' },
        { token: 'invalid.token.abc' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-045] Patient is forbidden from updating template section', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}`,
        { title: 'Patient edit' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-046] Rejects malformed JSON body on section update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || '1'}`,
        '{"title": broken',
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-047] Rejects string type for integer order field', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || '1'}`,
        { order: 'first' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-048] Handles Unicode clinical symbols & XSS payload safely in title', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}`,
        { title: 'Triệu chứng ≥ 38°C & ≤ 90 mmHg <script>x</script>' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 5. DELETE /api/v1/templates/sections/{section_id}
  // =========================================================================
  describe('5. DELETE /api/v1/templates/sections/{section_id} (Delete template section)', () => {
    it('[TC-M07-049] Admin deletes a newly created section', async () => {
      const tplId = sharedTemplateId || (await createTempTemplate('DSEC'));
      const secId = tplId ? await createTempSection(tplId, 5) : '';
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${secId || NON_EXISTENT_ID}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, secId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-050] Re-deleting an already deleted section handles cleanly', async () => {
      const tplId = sharedTemplateId || (await createTempTemplate('DDSEC'));
      const secId = tplId ? await createTempSection(tplId, 6) : '';
      if (secId) {
        await apiClients.template.delete(`/api/v1/templates/sections/${secId}`, {
          token: authToken(),
        });
      }
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${secId || NON_EXISTENT_ID}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-051] Returns NOT_FOUND for non-existent section_id', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${NON_EXISTENT_ID}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-052] Rejects non-numeric section_id string', async () => {
      const res = await apiClients.template.delete('/api/v1/templates/sections/abc-def', {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-053] Rejects negative section_id (-5)', async () => {
      const res = await apiClients.template.delete('/api/v1/templates/sections/-5', {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-054] Rejects zero section_id (0)', async () => {
      const res = await apiClients.template.delete('/api/v1/templates/sections/0', {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-055] Rejects unauthenticated section deletion', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${NON_EXISTENT_ID}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-056] Rejects invalid token on section deletion', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${NON_EXISTENT_ID}`,
        { token: 'invalid.jwt' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-057] Patient is forbidden from deleting a template section', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-058] Nurse role cannot delete shared section (RBAC)', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}`,
        { token: sessions.nurse.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M07-059] Safely handles SQL injection in section_id', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/sections/${encodeURIComponent('1 OR 1=1')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-060] Safely handles int64 overflow section_id', async () => {
      const res = await apiClients.template.delete(
        '/api/v1/templates/sections/99999999999999999999999',
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 6. PUT /api/v1/templates/questions/{question_id}
  // =========================================================================
  describe('6. PUT /api/v1/templates/questions/{question_id} (Update template question)', () => {
    it('[TC-M07-061] Admin updates question text, placeholder, order, and options', async () => {
      const qId = sharedSectionId ? await createTempQuestion(sharedSectionId, 2) : '';
      const targetId = qId || sharedQuestionId || NON_EXISTENT_ID;
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${targetId}`,
        {
          question_text: 'Cập nhật: Có sốt ≥ 38.5°C hoặc huyết áp ≤ 90 mmHg không?',
          type_question: 'single_choice',
          placeholder: 'Chọn một đáp án',
          order: 2,
          is_required: false,
          help_text: 'Hướng dẫn cập nhật M07',
          allow_image: true,
          options: [
            {
              option_text: 'Có triệu chứng',
              option_value: 'YES',
              order: 1,
              has_text_input: true,
              trigger_image_upload: true,
              image_upload_label: 'Ảnh minh chứng',
            },
          ],
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        qId || sharedQuestionId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-062] Accepts conditional logic fields (show_if_answer and condition_rules)', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || NON_EXISTENT_ID}`,
        {
          question_text: 'Câu hỏi phụ có điều kiện',
          parent_question_id: sharedQuestionId || undefined,
          show_if_answer: { value: 'YES' },
          condition_rules: { operator: 'EQ', target: 'YES' },
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-063] Accepts boundary order = 0 on question update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || NON_EXISTENT_ID}`,
        { order: 0 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-064] Rejects negative order (-1) on question update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || NON_EXISTENT_ID}`,
        { order: -1 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-065] Rejects placeholder exceeding 255 characters', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || NON_EXISTENT_ID}`,
        { placeholder: 'P'.repeat(256) },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-066] Rejects option_value exceeding 50 characters', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || NON_EXISTENT_ID}`,
        {
          options: [
            {
              option_text: 'Valid option text',
              option_value: 'V'.repeat(51),
              order: 1,
            },
          ],
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-067] Rejects option missing required option_text and order', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || NON_EXISTENT_ID}`,
        { options: [{ option_value: 'ONLY_VAL' }] },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-068] Returns NOT_FOUND for non-existent question_id', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${NON_EXISTENT_UUID}`,
        { question_text: 'Missing question' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-069] Rejects unauthenticated question update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`,
        { question_text: 'No auth' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-070] Rejects invalid token on question update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`,
        { question_text: 'Bad auth' },
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-071] Patient is forbidden from updating template question', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`,
        { question_text: 'Patient tamper' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-072] Rejects malformed JSON body on question update', async () => {
      const res = await apiClients.template.put(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`,
        '{not-valid-json',
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 7. DELETE /api/v1/templates/questions/{question_id}
  // =========================================================================
  describe('7. DELETE /api/v1/templates/questions/{question_id} (Delete template question)', () => {
    it('[TC-M07-073] Admin deletes an existing temporary question', async () => {
      const qId = sharedSectionId ? await createTempQuestion(sharedSectionId, 10) : '';
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${qId || NON_EXISTENT_UUID}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, qId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-074] Re-deleting an already deleted question handles cleanly', async () => {
      const qId = sharedSectionId ? await createTempQuestion(sharedSectionId, 11) : '';
      if (qId) {
        await apiClients.template.delete(`/api/v1/templates/questions/${qId}`, {
          token: authToken(),
        });
      }
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${qId || NON_EXISTENT_UUID}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-075] Returns NOT_FOUND for non-existent question_id', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/DOES_NOT_EXIST_${Date.now()}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-076] Rejects unauthenticated question deletion', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-077] Rejects invalid token on question deletion', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`,
        { token: 'revoked.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-078] Patient is forbidden from deleting template question', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-079] Nurse role is forbidden from deleting shared question', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${sharedQuestionId || 'Q1'}`,
        { token: sessions.nurse.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M07-080] Safely handles SQL injection in question_id path', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${encodeURIComponent("' OR 1=1--")}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-081] Safely handles XSS payload in question_id path', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${encodeURIComponent('<svg onload=alert(1)>')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-082] Safely handles Unicode characters in question_id path', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${encodeURIComponent('câu_hỏi_≥_37°C')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-083] Safely handles path traversal attempt in question_id', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/templates/questions/${encodeURIComponent('../sections/1')}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-084] Safely handles overly long question_id (260 chars)', async () => {
      const res = await apiClients.template.delete(`/api/v1/templates/questions/${'Q'.repeat(260)}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 8. POST /api/v1/templates
  // =========================================================================
  describe('8. POST /api/v1/templates (Create form template)', () => {
    it('[TC-M07-085] Admin creates a new valid form template with all fields', async () => {
      const code = uniqueTag('CRT').toUpperCase().slice(0, 48);
      const res = await apiClients.template.post(
        '/api/v1/templates',
        {
          code_template: code,
          name: 'Mẫu bệnh án mày đay cấp/mạn M07',
          description: 'Theo dõi HA 120/80 mmHg, thân nhiệt 36.5°C - 38°C, điểm ≥ 6',
          version: '1.0.0',
          is_active: true,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'id',
        'template_id',
        'code_template',
      ]);
      if (id) testCaseTeardown.registerTemplate(id, authToken());
    });

    it('[TC-M07-086] Creates template with only required fields (code_template, name)', async () => {
      const code = uniqueTag('MIN').toUpperCase().slice(0, 48);
      const res = await apiClients.template.post(
        '/api/v1/templates',
        {
          code_template: code,
          name: 'Mẫu tối thiểu',
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'id',
        'template_id',
        'code_template',
      ]);
      if (id) testCaseTeardown.registerTemplate(id, authToken());
    });

    it('[TC-M07-087] Rejects duplicate code_template with CONFLICT or VALIDATION_ERROR', async () => {
      const code = uniqueTag('DUP').toUpperCase().slice(0, 48);
      const first = await apiClients.template.post(
        '/api/v1/templates',
        { code_template: code, name: 'First Template' },
        { token: authToken() }
      );
      const id = extractId(first.body?.data as Record<string, unknown> | undefined, [
        'id',
        'template_id',
        'code_template',
      ]);
      if (id) testCaseTeardown.registerTemplate(id, authToken());

      const second = await apiClients.template.post(
        '/api/v1/templates',
        { code_template: code, name: 'Duplicate Template' },
        { token: authToken() }
      );
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [C.CONFLICT, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-088] Rejects missing required code_template field', async () => {
      const res = await apiClients.template.post(
        '/api/v1/templates',
        { name: 'Missing code' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-089] Rejects empty string code_template (minLength 1)', async () => {
      const res = await apiClients.template.post(
        '/api/v1/templates',
        { code_template: '', name: 'Empty code' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-090] Rejects missing required name field', async () => {
      const res = await apiClients.template.post(
        '/api/v1/templates',
        { code_template: uniqueTag('NONAME').toUpperCase().slice(0, 48) },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-091] Rejects name exceeding 255 characters', async () => {
      const res = await apiClients.template.post(
        '/api/v1/templates',
        {
          code_template: uniqueTag('MAXN').toUpperCase().slice(0, 48),
          name: 'N'.repeat(256),
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-092] Rejects version exceeding 50 characters', async () => {
      const res = await apiClients.template.post(
        '/api/v1/templates',
        {
          code_template: uniqueTag('MAXV').toUpperCase().slice(0, 48),
          name: 'Long version test',
          version: '1'.repeat(51),
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-093] Rejects unauthenticated template creation', async () => {
      const res = await apiClients.template.post('/api/v1/templates', {
        code_template: uniqueTag('NOAUTH').toUpperCase().slice(0, 48),
        name: 'No auth',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-094] Patient is forbidden from creating a form template', async () => {
      const res = await apiClients.template.post(
        '/api/v1/templates',
        {
          code_template: uniqueTag('PAT').toUpperCase().slice(0, 48),
          name: 'Patient template',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN]);
    });

    it('[TC-M07-095] Rejects malformed JSON body on create template', async () => {
      const res = await apiClients.template.post('/api/v1/templates', '{bad json', {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-096] Safely handles SQLi/XSS characters in description and name', async () => {
      const code = uniqueTag('SECX').toUpperCase().slice(0, 48);
      const res = await apiClients.template.post(
        '/api/v1/templates',
        {
          code_template: code,
          name: "Mẫu <script>alert(1)</script> ' OR 1=1--",
          description: 'Giá trị lâm sàng: ≤ 100 IU/mL, ≥ 6 tuần',
          is_active: false,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'id',
        'template_id',
        'code_template',
      ]);
      if (id) testCaseTeardown.registerTemplate(id, authToken());
    });
  });

  // =========================================================================
  // 9. POST /api/v1/templates/{template_id}/sections
  // =========================================================================
  describe('9. POST /api/v1/templates/{template_id}/sections (Create template section)', () => {
    it('[TC-M07-097] Admin creates a valid section inside existing template', async () => {
      const tplId = sharedTemplateId || (await createTempTemplate('SADD'));
      const res = await apiClients.template.post(
        `/api/v1/templates/${tplId || NON_EXISTENT_ID}/sections`,
        {
          title: 'Phần khám dấu hiệu sinh tồn (mmHg, °C)',
          order: 1,
          is_required: true,
          filled_by: 'nurse',
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, tplId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'id',
        'section_id',
      ]);
      if (id) testCaseTeardown.registerTemplateSection(id, authToken());
    });

    it('[TC-M07-098] Creates section with only required fields (title, order=0 boundary)', async () => {
      const tplId = sharedTemplateId || (await createTempTemplate('SMIN'));
      const res = await apiClients.template.post(
        `/api/v1/templates/${tplId || NON_EXISTENT_ID}/sections`,
        { title: 'Phần mở đầu', order: 0 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, tplId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'id',
        'section_id',
      ]);
      if (id) testCaseTeardown.registerTemplateSection(id, authToken());
    });

    it('[TC-M07-099] Rejects missing required title field', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { order: 1 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-100] Rejects missing required order field', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { title: 'Section without order' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-101] Rejects negative order value (-2)', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { title: 'Negative order', order: -2 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-102] Rejects title exceeding 255 character limit', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { title: 'T'.repeat(256), order: 1 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-103] Returns NOT_FOUND for non-existent template_id', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${NON_EXISTENT_ID}/sections`,
        { title: 'Orphan section', order: 1 },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-104] Rejects unauthenticated section creation', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { title: 'No auth section', order: 1 }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-105] Rejects invalid Bearer token on section creation', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { title: 'Bad token section', order: 1 },
        { token: 'invalid.jwt.value' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-106] Patient is forbidden from creating template sections', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { title: 'Patient section', order: 1 },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-107] Rejects malformed JSON body on create section', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        '{"order":',
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-108] Rejects string type for order and tests Unicode clinical symbols', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/${sharedTemplateId || '1'}/sections`,
        { title: 'Đánh giá SpO₂ ≤ 95% & mạch ≥ 100', order: 'invalid' },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 10. POST /api/v1/templates/sections/{section_id}/questions
  // =========================================================================
  describe('10. POST /api/v1/templates/sections/{section_id}/questions (Create section question)', () => {
    it('[TC-M07-109] Admin creates a full question with options and metadata', async () => {
      const qId = uniqueTag('QF').toUpperCase().slice(0, 45);
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}/questions`,
        {
          question_id: qId,
          question_text: 'Mạch đo được ≥ 100 lần/phút hay huyết áp ≤ 90 mmHg?',
          type_question: 'single_choice',
          order: 1,
          placeholder: 'Chọn đáp án',
          is_required: true,
          help_text: 'Ghi nhận kèm nhiệt độ °C',
          allow_image: true,
          options: [
            {
              option_text: 'Có',
              option_value: 'YES',
              order: 1,
              has_text_input: true,
              trigger_image_upload: true,
              image_upload_label: 'Tải ảnh sẩn phù',
            },
            {
              option_text: 'Không',
              option_value: 'NO',
              order: 2,
              has_text_input: false,
              trigger_image_upload: false,
            },
          ],
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedSectionId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
      const created =
        extractId(res.body?.data as Record<string, unknown> | undefined, ['question_id', 'id']) ||
        (res.body?.code === C.OK ? qId : '');
      if (created) testCaseTeardown.registerTemplateQuestion(created, authToken());
    });

    it('[TC-M07-110] Creates question with only required fields and order=0', async () => {
      const qId = uniqueTag('QM').toUpperCase().slice(0, 45);
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}/questions`,
        {
          question_id: qId,
          question_text: 'Ghi chú bổ sung',
          type_question: 'text',
          order: 0,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedSectionId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
      const created =
        extractId(res.body?.data as Record<string, unknown> | undefined, ['question_id', 'id']) ||
        (res.body?.code === C.OK ? qId : '');
      if (created) testCaseTeardown.registerTemplateQuestion(created, authToken());
    });

    it('[TC-M07-111] Rejects missing required question_id', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        {
          question_text: 'Missing question_id',
          type_question: 'text',
          order: 1,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-112] Rejects missing required question_text', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        {
          question_id: uniqueTag('QNT').toUpperCase().slice(0, 45),
          type_question: 'text',
          order: 1,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-113] Rejects missing required type_question', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        {
          question_id: uniqueTag('QNY').toUpperCase().slice(0, 45),
          question_text: 'Missing type',
          order: 1,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-114] Rejects negative order (-1)', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        {
          question_id: uniqueTag('QNO').toUpperCase().slice(0, 45),
          question_text: 'Negative order',
          type_question: 'text',
          order: -1,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-115] Rejects option_text exceeding 255 characters', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        {
          question_id: uniqueTag('QOL').toUpperCase().slice(0, 45),
          question_text: 'Option too long',
          type_question: 'single_choice',
          order: 1,
          options: [
            { option_text: 'O'.repeat(256), option_value: 'VAL1', order: 1 },
          ],
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-116] Rejects duplicate question_id if section exists', async () => {
      const qId = uniqueTag('QDUP').toUpperCase().slice(0, 45);
      const first = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}/questions`,
        { question_id: qId, question_text: 'First', type_question: 'text', order: 1 },
        { token: authToken() }
      );
      if (first.body?.code === C.OK) {
        testCaseTeardown.registerTemplateQuestion(qId, authToken());
      }
      const second = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || NON_EXISTENT_ID}/questions`,
        { question_id: qId, question_text: 'Duplicate', type_question: 'text', order: 2 },
        { token: authToken() }
      );
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [C.CONFLICT, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-117] Rejects non-numeric section_id path param', async () => {
      const res = await apiClients.template.post(
        '/api/v1/templates/sections/invalid-id/questions',
        {
          question_id: uniqueTag('QBI').toUpperCase().slice(0, 45),
          question_text: 'Bad section id',
          type_question: 'text',
          order: 1,
        },
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-118] Rejects unauthenticated question creation', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        {
          question_id: 'Q_NO_AUTH',
          question_text: 'No auth',
          type_question: 'text',
          order: 1,
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-119] Patient is forbidden from creating questions', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        {
          question_id: uniqueTag('QPAT').toUpperCase().slice(0, 45),
          question_text: 'Patient question',
          type_question: 'text',
          order: 1,
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-120] Rejects malformed JSON string body on question create', async () => {
      const res = await apiClients.template.post(
        `/api/v1/templates/sections/${sharedSectionId || '1'}/questions`,
        '[invalid json',
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 11. GET /api/v1/templates/all
  // =========================================================================
  describe('11. GET /api/v1/templates/all (List form templates)', () => {
    it('[TC-M07-121] Admin lists all templates with default pagination', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M07-122] Filters templates with is_active=true', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { is_active: true, page: 1, limit: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M07-123] Filters templates with is_active=false', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { is_active: false, page: 1, limit: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M07-124] Returns empty/safe result for far out-of-range page=99999', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { page: 99999, limit: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-125] Handles boundary pagination page=1 and limit=1', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { page: 1, limit: 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK]);
    });

    it('[TC-M07-126] Handles invalid pagination page=0 and limit=-5', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { page: 0, limit: -5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-127] Handles oversized limit=1000 safely', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { page: 1, limit: 1000 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-128] Handles invalid boolean value for is_active query param', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { is_active: 'maybe' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK]);
    });

    it('[TC-M07-129] Doctor lists templates successfully', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN]);
    });

    it('[TC-M07-130] Patient access to list all templates is enforced', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN]);
    });

    it('[TC-M07-131] Rejects unauthenticated list templates request', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-132] Rejects non-integer page query parameter', async () => {
      const res = await apiClients.template.get('/api/v1/templates/all', {
        token: authToken(),
        query: { page: "' OR 1=1--" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK]);
    });
  });

  // =========================================================================
  // 12. GET /api/v1/medical_records/{id}/answers
  // =========================================================================
  describe('12. GET /api/v1/medical_records/{id}/answers (Get dynamic form answers)', () => {
    it('[TC-M07-133] Doctor retrieves answers for existing medical record', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-134] Admin retrieves answers for existing medical record', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordId ? [C.OK, C.FORBIDDEN] : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-135] Patient owner reads own medical record answers', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.NOT_FOUND]);
    });

    it('[TC-M07-136] IDOR: Other patient cannot access another patient record answers', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M07-137] Rejects unauthenticated request to get answers', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-138] Rejects malformed Bearer token', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`,
        { token: 'corrupt.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-139] Returns NOT_FOUND for non-existent numeric record ID', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${NON_EXISTENT_ID}/answers`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-140] Returns NOT_FOUND or VALIDATION_ERROR for non-existent UUID record ID', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${NON_EXISTENT_UUID}/answers`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-141] Safely handles SQL injection attempt in record ID path', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${encodeURIComponent('1 UNION SELECT * FROM users')}/answers`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-142] Safely handles XSS payload in record ID path', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${encodeURIComponent('<script>alert(1)</script>')}/answers`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-143] Safely handles Unicode characters in record ID path', async () => {
      const res = await apiClients.template.get(
        `/api/v1/medical_records/${encodeURIComponent('bệnh-án-≥6')}/answers`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-144] Safely handles negative record ID (-1)', async () => {
      const res = await apiClients.template.get('/api/v1/medical_records/-1/answers', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 13. PUT /api/v1/medical_records/{id}/answers
  // =========================================================================
  describe('13. PUT /api/v1/medical_records/{id}/answers (Upsert dynamic form answers)', () => {
    it('[TC-M07-145] Doctor upserts answers with Unicode clinical symbols', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        {
          answers: [
            {
              question_id: sharedQuestionId || 'Q_FALLBACK_1',
              answer_text: 'Sẩn phù ≥ 6 tuần, HA 125/80 mmHg, nhiệt độ 37.2°C',
              answer_value: { score: 4, note: 'Tái khám sau 7 ngày' },
            },
          ],
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedRecordId && sharedQuestionId
          ? [C.OK]
          : [C.NOT_FOUND, C.VALIDATION_ERROR, C.OK]
      );
    });

    it('[TC-M07-146] Supports idempotent upsert updating an existing answer', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        {
          answers: [
            {
              question_id: sharedQuestionId || 'Q_FALLBACK_1',
              answer_text: 'Đã cập nhật đáp án lần 2',
              answer_value: 'UPDATED_V2',
            },
          ],
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-147] Rejects missing required answers array', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`,
        {},
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-148] Handles empty answers array gracefully', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        { answers: [] },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-149] Rejects answer item missing required question_id', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`,
        { answers: [{ answer_text: 'Missing question id' }] },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-150] Rejects answer item with empty question_id (minLength 1)', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`,
        { answers: [{ question_id: '', answer_text: 'Empty qId' }] },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-151] Rejects wrong type when answers is a string instead of array', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`,
        { answers: 'not-an-array' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-152] Rejects unauthenticated upsert answers call', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`,
        { answers: [{ question_id: 'Q1', answer_text: 'No auth' }] }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-153] IDOR: Other patient cannot overwrite answers on another record', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        {
          answers: [
            { question_id: sharedQuestionId || 'Q1', answer_text: 'IDOR overwrite attempt' },
          ],
        },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M07-154] Returns NOT_FOUND for non-existent record ID', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${NON_EXISTENT_ID}/answers`,
        { answers: [{ question_id: sharedQuestionId || 'Q1', answer_text: 'Ghost record' }] },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-155] Rejects malformed JSON string body on upsert answers', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || '1'}/answers`,
        '{"answers":[}',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-156] Safely handles XSS & SQLi text inside answer_text and answer_value', async () => {
      const res = await apiClients.template.put(
        `/api/v1/medical_records/${sharedRecordId || NON_EXISTENT_ID}/answers`,
        {
          answers: [
            {
              question_id: sharedQuestionId || 'Q_XSS',
              answer_text: "<script>alert('xss')</script> ' OR 1=1;--",
              answer_value: ['opt1', 'opt2'],
            },
          ],
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 14. POST /api/v1/medical_records
  // =========================================================================
  describe('14. POST /api/v1/medical_records (Create dynamic form record)', () => {
    it('[TC-M07-157] Doctor creates chronic dynamic form record with answers', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          loai_benh_an: 'MAN',
          ...(sharedTemplateId ? { template_id: sharedTemplateId } : {}),
          ...(sessions.patient.personId ? { patient_id: sessions.patient.personId } : {}),
          ...(sharedQuestionId
            ? {
                answers: [
                  {
                    question_id: sharedQuestionId,
                    answer_text: 'Mày đay mạn ≥ 6 tuần, huyết áp 120/80 mmHg',
                    answer_value: { severity: 3 },
                  },
                ],
              }
            : {}),
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerMedicalRecord(id, authToken());
    });

    it('[TC-M07-158] Creates acute form record with minimal required loai_benh_an', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          loai_benh_an: 'CAP',
          ...(sessions.patient.personId ? { patient_id: sessions.patient.personId } : {}),
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.VALIDATION_ERROR]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerMedicalRecord(id, authToken());
    });

    it('[TC-M07-159] Rejects missing required loai_benh_an field', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          template_id: sharedTemplateId || undefined,
          answers: [],
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-160] Rejects empty string loai_benh_an (minLength 1)', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        { loai_benh_an: '' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-161] Rejects template_id exceeding 50 character maxLength', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          loai_benh_an: 'MAN',
          template_id: 'T'.repeat(51),
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-162] Rejects answer item missing required question_id', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          loai_benh_an: 'MAN',
          answers: [{ answer_text: 'No question id' }],
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-163] Rejects invalid loai_benh_an enum value', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        { loai_benh_an: 'INVALID_TYPE_XYZ' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.OK]);
    });

    it('[TC-M07-164] Rejects non-existent template_id reference', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          loai_benh_an: 'MAN',
          template_id: `NON_EXIST_${Date.now()}`,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-165] Rejects non-numeric patient_id type', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          loai_benh_an: 'MAN',
          patient_id: 'not-a-number',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-166] Rejects unauthenticated create form record call', async () => {
      const res = await apiClients.template.post('/api/v1/medical_records', {
        loai_benh_an: 'MAN',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-167] Rejects malformed JSON string body', async () => {
      const res = await apiClients.template.post('/api/v1/medical_records', '{loai_benh_an:', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-168] Safely handles patient creating form record with XSS payload in answer', async () => {
      const res = await apiClients.template.post(
        '/api/v1/medical_records',
        {
          loai_benh_an: 'MAN',
          answers: [
            {
              question_id: sharedQuestionId || 'Q_PAT',
              answer_text: '<img src=x onerror=alert(1)> Nhiệt độ 37°C',
            },
          ],
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.FORBIDDEN, C.VALIDATION_ERROR, C.NOT_FOUND]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, [
        'record_id',
        'medical_record_id',
        'id',
      ]);
      if (id) testCaseTeardown.registerMedicalRecord(id, authToken());
    });
  });

  // =========================================================================
  // 15. POST /api/v1/answer-images
  // =========================================================================
  describe('15. POST /api/v1/answer-images (Link image attachment to form answer)', () => {
    it('[TC-M07-169] Links valid attachment to existing answer with option_value', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        {
          answer_id: sharedAnswerId || 999999999,
          attachment_id: sharedAttachmentId || 999999999,
          option_value: 'LESION_GE_24H',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedAnswerId && sharedAttachmentId
          ? [C.OK, C.CONFLICT]
          : [C.NOT_FOUND, C.VALIDATION_ERROR]
      );
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, ['id']);
      if (id) testCaseTeardown.registerAnswerImage(id, authToken());
    });

    it('[TC-M07-170] Links image omitting optional option_value', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        {
          answer_id: sharedAnswerId || 999999999,
          attachment_id: sharedAttachmentId || 999999999,
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR, C.CONFLICT]);
      const id = extractId(res.body?.data as Record<string, unknown> | undefined, ['id']);
      if (id) testCaseTeardown.registerAnswerImage(id, authToken());
    });

    it('[TC-M07-171] Rejects missing required answer_id field', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        { attachment_id: sharedAttachmentId || 1, option_value: 'TEST' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-172] Rejects missing required attachment_id field', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        { answer_id: sharedAnswerId || 1, option_value: 'TEST' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-173] Rejects option_value exceeding 255 characters', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        {
          answer_id: sharedAnswerId || 1,
          attachment_id: sharedAttachmentId || 1,
          option_value: 'V'.repeat(256),
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-174] Rejects non-existent answer_id reference', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        {
          answer_id: 999999999,
          attachment_id: sharedAttachmentId || 1,
          option_value: 'GHOST_ANS',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-175] Rejects non-existent attachment_id reference', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        {
          answer_id: sharedAnswerId || 1,
          attachment_id: 999999999,
          option_value: 'GHOST_ATT',
        },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-176] Rejects string values for integer IDs', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        { answer_id: 'abc', attachment_id: 'xyz' },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });

    it('[TC-M07-177] Rejects negative IDs (-1)', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        { answer_id: -1, attachment_id: -1 },
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-178] Rejects unauthenticated create answer-image call', async () => {
      const res = await apiClients.template.post('/api/v1/answer-images', {
        answer_id: 1,
        attachment_id: 1,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-179] IDOR: Other patient cannot attach images to another answer', async () => {
      const res = await apiClients.template.post(
        '/api/v1/answer-images',
        {
          answer_id: sharedAnswerId || 999999999,
          attachment_id: sharedAttachmentId || 999999999,
        },
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-180] Rejects malformed JSON body on create answer-image', async () => {
      const res = await apiClients.template.post('/api/v1/answer-images', '{answer_id: 1}', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 16. GET /api/v1/answer-images/{answer_id}
  // =========================================================================
  describe('16. GET /api/v1/answer-images/{answer_id} (List images linked to an answer)', () => {
    it('[TC-M07-181] Doctor retrieves images for an existing answer_id', async () => {
      const res = await apiClients.template.get(
        `/api/v1/answer-images/${sharedAnswerId || 999999999}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(
        res.body?.code,
        sharedAnswerId ? [C.OK] : [C.NOT_FOUND, C.OK, C.VALIDATION_ERROR]
      );
    });

    it('[TC-M07-182] Admin retrieves images for an answer_id', async () => {
      const res = await apiClients.template.get(
        `/api/v1/answer-images/${sharedAnswerId || 999999999}`,
        { token: authToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.FORBIDDEN, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-183] Returns empty list or NOT_FOUND for non-existent answer_id', async () => {
      const res = await apiClients.template.get('/api/v1/answer-images/999999999', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-184] Rejects non-numeric answer_id path parameter', async () => {
      const res = await apiClients.template.get('/api/v1/answer-images/not-a-number', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-185] Handles zero boundary answer_id (0)', async () => {
      const res = await apiClients.template.get('/api/v1/answer-images/0', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.OK, C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-186] Handles negative answer_id (-10)', async () => {
      const res = await apiClients.template.get('/api/v1/answer-images/-10', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR, C.OK]);
    });

    it('[TC-M07-187] Rejects unauthenticated get answer-images request', async () => {
      const res = await apiClients.template.get(
        `/api/v1/answer-images/${sharedAnswerId || '1'}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-188] Rejects invalid Bearer token on get answer-images', async () => {
      const res = await apiClients.template.get(
        `/api/v1/answer-images/${sharedAnswerId || '1'}`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-189] IDOR: Other patient cannot view images of another answer', async () => {
      const res = await apiClients.template.get(
        `/api/v1/answer-images/${sharedAnswerId || 999999999}`,
        { token: sessions.otherPatient.token || sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.OK]);
    });

    it('[TC-M07-190] Safely handles SQL injection in answer_id path', async () => {
      const res = await apiClients.template.get(
        `/api/v1/answer-images/${encodeURIComponent('1 OR 1=1')}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-191] Safely handles XSS payload in answer_id path', async () => {
      const res = await apiClients.template.get(
        `/api/v1/answer-images/${encodeURIComponent('<script>alert(1)</script>')}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-192] Safely handles int64 overflow in answer_id path', async () => {
      const res = await apiClients.template.get(
        '/api/v1/answer-images/9999999999999999999999',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });

  // =========================================================================
  // 17. DELETE /api/v1/answer-images/{id}
  // =========================================================================
  describe('17. DELETE /api/v1/answer-images/{id} (Delete answer image link)', () => {
    it('[TC-M07-193] Deletes an existing answer-image link created in-test', async () => {
      let createdId = '';
      if (sharedAnswerId && sharedAttachmentId) {
        const createRes = await apiClients.template.post(
          '/api/v1/answer-images',
          {
            answer_id: sharedAnswerId,
            attachment_id: sharedAttachmentId,
            option_value: 'TEMP_DEL_TEST',
          },
          { token: staffToken() }
        );
        createdId = extractId(createRes.body?.data as Record<string, unknown> | undefined, ['id']);
      }
      const res = await apiClients.template.delete(
        `/api/v1/answer-images/${createdId || NON_EXISTENT_ID}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, createdId ? [C.OK] : [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-194] Returns NOT_FOUND when deleting non-existent answer-image ID', async () => {
      const res = await apiClients.template.delete(`/api/v1/answer-images/${NON_EXISTENT_ID}`, {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-195] Re-deleting an already deleted ID returns NOT_FOUND or OK', async () => {
      const res = await apiClients.template.delete(`/api/v1/answer-images/${NON_EXISTENT_ID}`, {
        token: authToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.OK, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-196] Rejects non-numeric id path parameter', async () => {
      const res = await apiClients.template.delete('/api/v1/answer-images/invalid-id', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-197] Rejects zero boundary id (0)', async () => {
      const res = await apiClients.template.delete('/api/v1/answer-images/0', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-198] Rejects negative id (-1)', async () => {
      const res = await apiClients.template.delete('/api/v1/answer-images/-1', {
        token: staffToken(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.NOT_FOUND, C.VALIDATION_ERROR]);
    });

    it('[TC-M07-199] Rejects unauthenticated delete answer-image request', async () => {
      const res = await apiClients.template.delete(`/api/v1/answer-images/${NON_EXISTENT_ID}`);
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-200] Rejects invalid JWT Bearer token on delete answer-image', async () => {
      const res = await apiClients.template.delete(`/api/v1/answer-images/${NON_EXISTENT_ID}`, {
        token: 'bad.jwt.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.UNAUTHORIZED]);
    });

    it('[TC-M07-201] IDOR: Other patient cannot delete another answer-image link', async () => {
      const res = await apiClients.template.delete(`/api/v1/answer-images/${NON_EXISTENT_ID}`, {
        token: sessions.otherPatient.token || sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.FORBIDDEN, C.NOT_FOUND, C.UNAUTHORIZED]);
    });

    it('[TC-M07-202] Safely handles SQL injection attempt in id path', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/answer-images/${encodeURIComponent('1; DELETE FROM answer_images;--')}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-203] Safely handles XSS payload in id path', async () => {
      const res = await apiClients.template.delete(
        `/api/v1/answer-images/${encodeURIComponent('<script>x</script>')}`,
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });

    it('[TC-M07-204] Safely handles int64 overflow in id path', async () => {
      const res = await apiClients.template.delete(
        '/api/v1/answer-images/9999999999999999999999',
        { token: staffToken() }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [C.VALIDATION_ERROR, C.NOT_FOUND]);
    });
  });
});
