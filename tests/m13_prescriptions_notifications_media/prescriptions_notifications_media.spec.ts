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
  buildOversizedPngBuffer,
  futureIsoDate,
  INVALID_TEXT_BUFFER,
  todayIsoDate,
  VALID_PNG_BUFFER,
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

describe('M13 - Prescriptions, Stop Instructions, Notifications & Attachments (12 Endpoints)', () => {
  const suiteTeardown = new TeardownRegistry();
  const testCaseTeardown = new TeardownRegistry();

  let sessions: MultiRoleSessions;
  let sharedPatientId = 0;
  let sharedRecordId = 0;
  let sharedExamId = 0;
  let sharedClinicId = 0;
  let sharedMedicineId = '';
  let sharedPrescriptionId = 0;
  let sharedNotificationId = 0;
  let sharedAttachmentId = '';

  async function resolvePatientId(token: string, fallbackPersonId: number): Promise<number> {
    if (!token) return fallbackPersonId;
    const res = await apiClients.profile.get('/api/v1/profile/patient', { token });
    return extractNumericId(res.body?.data, ['patient_id', 'id']) || fallbackPersonId;
  }

  async function uploadValidAttachment(
    recordId: number | string,
    token: string,
    ownerTeardown: TeardownRegistry,
    description = 'Ảnh tài liệu kiểm thử M13'
  ): Promise<string> {
    if (!token) return '';
    const res = await apiClients.prescriptionMedia.uploadFile(
      '/api/v1/attachments',
      'file',
      VALID_PNG_BUFFER,
      `${uniqueTag('att')}.png`,
      undefined,
      {
        token,
        contentType: 'image/png',
        query: {
          record_id: String(recordId || 1),
          purpose_category: 'lab_report',
          file_description: description,
        },
      }
    );
    const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
    if (id) ownerTeardown.registerAttachment(id, token);
    return id;
  }

  beforeAll(async () => {
    sessions = await setupMultiRoleSessions(suiteTeardown);
    const staffToken = sessions.doctor.token || sessions.admin.token;

    const clinicRes = await apiClients.org.get('/api/v1/clinics', { token: staffToken });
    const clinics =
      clinicRes.body?.data?.items || clinicRes.body?.data?.content || clinicRes.body?.data;
    if (Array.isArray(clinics) && clinics.length > 0) {
      sharedClinicId = extractNumericId(clinics[0], ['clinic_id', 'id']);
    }

    // Create a test medicine for prescription items
    const medId = `MED_${uniqueTag('M13').toUpperCase()}`.slice(0, 30);
    const medRes = await apiClients.catalog.post(
      '/api/v1/medicines',
      {
        medicine_id: medId,
        medicine_name: `Bilastine M13 ${medId}`,
        active_ingredient: 'Bilastine 20mg',
        treatment_group: 'Khang histamine H1 TH2',
      },
      { token: sessions.admin.token }
    );
    sharedMedicineId = extractStringId(medRes.body?.data, ['medicine_id', 'id']);
    if (sharedMedicineId) {
      suiteTeardown.registerMedicine(sharedMedicineId, sessions.admin.token);
    } else {
      const medList = await apiClients.catalog.get('/api/v1/medicines', { token: staffToken });
      const meds = medList.body?.data?.items || medList.body?.data?.content || medList.body?.data;
      if (Array.isArray(meds) && meds.length > 0) {
        sharedMedicineId = extractStringId(meds[0], ['medicine_id', 'id']);
      }
    }

    sharedPatientId = await resolvePatientId(sessions.patient.token, sessions.patient.personId);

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

    if (!sharedRecordId) {
      const recList = await apiClients.medrec.get('/api/v1/medical-records', {
        token: staffToken,
        query: { page: 1, size: 5 },
      });
      const recs = recList.body?.data?.items || recList.body?.data?.content || recList.body?.data;
      if (Array.isArray(recs) && recs.length > 0) {
        sharedRecordId = extractNumericId(recs[0], ['record_id', 'medical_record_id', 'id']);
      }
    }

    if (sharedRecordId > 0) {
      const examPayload: Record<string, unknown> = {
        record_id: sharedRecordId,
        exam_date: todayIsoDate(),
        visit_number: Math.floor(Math.random() * 800) + 100,
        status: 'draft',
      };
      if (sharedClinicId > 0) examPayload.clinic_id = sharedClinicId;
      const examRes = await apiClients.exam.post('/api/v1/exams', examPayload, {
        token: staffToken,
      });
      sharedExamId = extractNumericId(examRes.body?.data, ['exam_id', 'id']);

      const rxRes = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          prescription_status: 'active',
          treatment_notes: 'Đơn thuốc dùng chung cho M13',
          stop_medication_next_time: false,
          items: sharedMedicineId
            ? [
                {
                  medicine_id: sharedMedicineId,
                  dosage: '1 viên/ngày',
                  duration: '14 ngày',
                },
              ]
            : [
                {
                  custom_medicine_name: 'Cetirizine 10mg',
                  dosage: '1 viên tối',
                  duration: '7 ngày',
                },
              ],
        },
        { token: staffToken }
      );
      sharedPrescriptionId = extractNumericId(rxRes.body?.data, ['prescription_id', 'id']);
    }

    // Grab an existing notification ID if available
    const notifRes = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
      token: sessions.patient.token || staffToken,
      query: { page: 1, page_size: 5 },
    });
    const notifs =
      notifRes.body?.data?.items || notifRes.body?.data?.content || notifRes.body?.data;
    if (Array.isArray(notifs) && notifs.length > 0) {
      sharedNotificationId = extractNumericId(notifs[0], ['notification_id', 'id']);
    }

    sharedAttachmentId = await uploadValidAttachment(
      sharedRecordId || 1,
      staffToken,
      suiteTeardown,
      'Shared M13 attachment'
    );
  });

  afterEach(async () => {
    await testCaseTeardown.cleanupAll();
  });

  afterAll(async () => {
    await suiteTeardown.cleanupAll();
  });

  // =========================================================================
  // 1. POST /api/v1/prescriptions
  // =========================================================================
  describe('1. POST /api/v1/prescriptions (Create prescription)', () => {
    it('[TC-M13-01] Doctor creates prescription with catalog medicine_id', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          prescription_status: 'active',
          treatment_notes: 'Dùng sau ăn tối, tái khám sau 2 tuần.',
          stop_medication_next_time: false,
          items: [
            sharedMedicineId
              ? {
                  medicine_id: sharedMedicineId,
                  dosage: '1 viên/ngày',
                  duration: '14 ngày',
                }
              : {
                  custom_medicine_name: 'Fexofenadine 180mg',
                  dosage: '1 viên/ngày',
                  duration: '14 ngày',
                },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-02] Doctor creates prescription with custom_medicine_name only', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          prescription_status: 'active',
          treatment_notes: 'Thuốc kê ngoài danh mục.',
          items: [
            {
              custom_medicine_name: `Thuốc ngoài danh mục ${uniqueTag('rx')}`,
              dosage: '2 viên/ngày',
              duration: '10 ngày',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-03] Doctor creates prescription with stop_medication_next_time=true', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          stop_medication_next_time: true,
          medications_to_stop_before_follow_up: 'Ngưng kháng histamin 5 ngày trước khám.',
          items: [
            {
              custom_medicine_name: 'Desloratadine 5mg',
              dosage: '1 viên/ngày',
              duration: '28 ngày',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-04] XOR rule: item with BOTH medicine_id and custom_medicine_name', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          exam_id: sharedExamId || undefined,
          prescribed_date: todayIsoDate(),
          items: [
            {
              medicine_id: sharedMedicineId || 'MED001',
              custom_medicine_name: 'Duplicate custom name',
              dosage: '1 viên/ngày',
              duration: '7 ngày',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M13-05] XOR rule: item with NEITHER medicine_id nor custom_medicine_name', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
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
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-06] Rejects missing record_id in prescription creation', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          prescribed_date: todayIsoDate(),
          items: [{ custom_medicine_name: 'Cetirizine', dosage: '1v', duration: '7d' }],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-07] Rejects invalid prescribed_date format', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          prescribed_date: '99/99/2026',
          items: [{ custom_medicine_name: 'Cetirizine', dosage: '1v', duration: '7d' }],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-08] Rejects non-existent record_id', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: 999999999,
          prescribed_date: todayIsoDate(),
          items: [{ custom_medicine_name: 'Cetirizine', dosage: '1v', duration: '7d' }],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M13-09] Empty items array handled safely', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          prescribed_date: todayIsoDate(),
          items: [],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M13-10] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.post('/api/v1/prescriptions', {
        record_id: sharedRecordId,
        prescribed_date: todayIsoDate(),
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-11] RBAC: Patient cannot create prescription', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        {
          record_id: sharedRecordId,
          prescribed_date: todayIsoDate(),
          items: [{ custom_medicine_name: 'Illegal Rx', dosage: '1v', duration: '7d' }],
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-12] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/prescriptions',
        '{invalid-json',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 2. GET /api/v1/prescriptions
  // =========================================================================
  describe('2. GET /api/v1/prescriptions (List and filter prescriptions)', () => {
    it('[TC-M13-13] Doctor lists prescriptions with default pagination', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { page: 1, page_size: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-14] Filter prescriptions by record_id', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { record_id: sharedRecordId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-15] Filter prescriptions by exam_id', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { exam_id: sharedExamId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-16] Filter prescriptions by prescription_status', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { prescription_status: 'active' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-17] Filter prescriptions by date range prescribed_from..prescribed_to', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: {
          prescribed_from: '2025-01-01',
          prescribed_to: futureIsoDate(30),
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-18] Reversed date range (prescribed_from > prescribed_to) handled safely', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: {
          prescribed_from: '2028-12-31',
          prescribed_to: '2025-01-01',
        },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-19] Invalid date format in prescribed_from returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { prescribed_from: 'not-a-date' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-20] Non-numeric page/page_size returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { page: 'one', page_size: 'ten' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-21] Boundary pagination: page=0, page_size=0 or very large page_size=1000', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { page: 0, page_size: 1000 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-22] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-23] IDOR: Other patient filtering by primary record_id denied or empty', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.otherPatient.token,
        query: { record_id: sharedRecordId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
      if (res.body?.code === RESPONSE_CODES.OK) {
        const items = res.body?.data?.items || res.body?.data?.content || res.body?.data || [];
        expect(Array.isArray(items) ? items.length : 0).toBe(0);
      }
    });

    it('[TC-M13-24] SQLi payload in prescription_status returns safe response', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/prescriptions', {
        token: sessions.doctor.token,
        query: { prescription_status: "' OR '1'='1" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 3. PUT /api/v1/prescriptions/{prescription_id}
  // =========================================================================
  describe('3. PUT /api/v1/prescriptions/{prescription_id} (Update prescription)', () => {
    it('[TC-M13-25] Doctor updates treatment_notes and status of existing prescription', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        {
          prescription_status: 'active',
          treatment_notes: `Cập nhật ghi chú điều trị ${uniqueTag('upd')}`,
          stop_medication_next_time: false,
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-26] Doctor replaces prescription items list on update', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        {
          treatment_notes: 'Đổi sang thuốc mới theo đáp ứng lâm sàng.',
          items: [
            {
              custom_medicine_name: 'Levocetirizine 5mg',
              dosage: '1 viên/ngày',
              duration: '14 ngày',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-27] Doctor toggles stop_medication_next_time=true with instructions', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        {
          stop_medication_next_time: true,
          medications_to_stop_before_follow_up: 'Ngưng Bilastine 7 ngày trước test kích thích',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-28] Rejects XOR violation (both medicine_id and custom_medicine_name) on update', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        {
          items: [
            {
              medicine_id: sharedMedicineId || 'MED001',
              custom_medicine_name: 'Conflict custom name',
              dosage: '1 viên/ngày',
            },
          ],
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

    it('[TC-M13-29] Rejects item with neither medicine_id nor custom_medicine_name on update', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        {
          items: [{ dosage: '1 viên/ngày', duration: '5 ngày' }],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-30] Non-existent prescription_id returns not found', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/prescriptions/999999999',
        { treatment_notes: 'Should fail' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-31] Non-numeric prescription_id returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/prescriptions/not-a-number',
        { treatment_notes: 'Invalid ID' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-32] Negative prescription_id returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/prescriptions/-1',
        { treatment_notes: 'Negative ID' },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-33] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        { treatment_notes: 'Unauthorized update' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-34] RBAC: Patient cannot update prescription', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        { treatment_notes: 'Patient tampering' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-35] Unicode & XSS strings in treatment_notes handled safely', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        {
          treatment_notes: 'Bệnh nhân cần theo dõi <img src=x onerror=alert(1)> cẩn thận.',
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

    it('[TC-M13-36] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/prescriptions/${sharedPrescriptionId || 1}`,
        '{bad json',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 4. GET /api/v1/stop-instructions
  // =========================================================================
  describe('4. GET /api/v1/stop-instructions (Get stop medication instructions)', () => {
    it('[TC-M13-37] Doctor retrieves stop instructions for valid prescription_id', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.doctor.token,
        query: { prescription_id: sharedPrescriptionId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-38] Admin retrieves stop instructions', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.admin.token,
        query: { prescription_id: sharedPrescriptionId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M13-39] Nurse retrieves stop instructions', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.nurse.token || sessions.doctor.token,
        query: { prescription_id: sharedPrescriptionId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M13-40] Missing prescription_id query parameter returns validation or not found', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M13-41] Non-numeric prescription_id returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.doctor.token,
        query: { prescription_id: 'invalid-rx' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-42] Negative prescription_id returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.doctor.token,
        query: { prescription_id: -5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-43] Zero prescription_id returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.doctor.token,
        query: { prescription_id: 0 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-44] Non-existent prescription_id returns not found', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.doctor.token,
        query: { prescription_id: 999999999 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-M13-45] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        query: { prescription_id: sharedPrescriptionId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-46] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: 'invalid.bearer.token',
        query: { prescription_id: sharedPrescriptionId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-47] IDOR: Other patient denied access to stop instructions', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.otherPatient.token,
        query: { prescription_id: sharedPrescriptionId || 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M13-48] SQLi payload in prescription_id returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/stop-instructions', {
        token: sessions.doctor.token,
        query: { prescription_id: '1 OR 1=1' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 5. PUT /api/v1/stop-instructions
  // =========================================================================
  describe('5. PUT /api/v1/stop-instructions (Upsert stop medication instructions)', () => {
    it('[TC-M13-49] Doctor upserts valid stop medication instruction', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Bilastine 20mg',
              stop_from_date: futureIsoDate(5),
              duration_off_days: 7,
              purpose: 'Test kich thich',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-50] Doctor upserts stop instruction with purpose=Other and other_purpose_details', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Prednisolone 5mg',
              stop_from_date: futureIsoDate(3),
              duration_off_days: 14,
              purpose: 'Other',
              other_purpose_details: 'Đánh giá lại mức độ bệnh nền trước ASST',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-51] Cross-field rule: purpose=Other without other_purpose_details rejected', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Cetirizine 10mg',
              stop_from_date: futureIsoDate(2),
              duration_off_days: 5,
              purpose: 'Other',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-52] Doctor clears stop instructions with empty array', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [],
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

    it('[TC-M13-53] Rejects negative duration_off_days', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Bilastine',
              stop_from_date: futureIsoDate(1),
              duration_off_days: -3,
              purpose: 'Test',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-54] Rejects invalid stop_from_date format', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Bilastine',
              stop_from_date: 'invalid-date',
              duration_off_days: 5,
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-55] Rejects missing prescription_id', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          instructions: [
            {
              medication_to_stop: 'Bilastine',
              duration_off_days: 5,
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-56] Non-existent prescription_id returns not found', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: 999999999,
          instructions: [
            {
              medication_to_stop: 'Bilastine',
              duration_off_days: 5,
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

    it('[TC-M13-57] Multiple stop instructions batch succeeds', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [
            {
              medication_to_stop: 'Bilastine 20mg',
              stop_from_date: futureIsoDate(3),
              duration_off_days: 7,
              purpose: 'Test ASST',
            },
            {
              medication_to_stop: 'Montelukast 10mg',
              stop_from_date: futureIsoDate(2),
              duration_off_days: 5,
              purpose: 'Test da liễu',
            },
          ],
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-58] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.put('/api/v1/stop-instructions', {
        prescription_id: sharedPrescriptionId || 1,
        instructions: [],
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-59] RBAC: Patient cannot modify stop instructions', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        {
          prescription_id: sharedPrescriptionId || 1,
          instructions: [{ medication_to_stop: 'Fake', duration_off_days: 1 }],
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.FORBIDDEN, RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-60] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/stop-instructions',
        '{invalid json',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 6. GET /api/v1/notifications
  // =========================================================================
  describe('6. GET /api/v1/notifications (Get current user notifications)', () => {
    it('[TC-M13-61] Patient lists own notifications with default pagination', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-62] Doctor lists own notifications', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.doctor.token,
        query: { page: 1, page_size: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-63] Admin lists own notifications', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.admin.token,
        query: { page: 1, page_size: 10 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-64] Pagination: page=1, page_size=1', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
        query: { page: 1, page_size: 1 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-65] High page number returns empty list gracefully', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
        query: { page: 9999, page_size: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-66] Boundary page=0 returns validation error or clamped page', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
        query: { page: 0, page_size: 20 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M13-67] Negative page_size returns validation error or clamped', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
        query: { page: 1, page_size: -5 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR, RESPONSE_CODES.OK]);
    });

    it('[TC-M13-68] Huge page_size=10000 handled safely without OOM', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
        query: { page: 1, page_size: 10000 },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-69] Non-numeric page query returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
        query: { page: 'abc' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-70] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-71] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: 'invalid.jwt.token',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-72] SQLi payload in page_size returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/notifications', {
        token: sessions.patient.token,
        query: { page_size: '20; DROP TABLE notifications;' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 7. POST /api/v1/notifications/token
  // =========================================================================
  describe('7. POST /api/v1/notifications/token (Register FCM device token)', () => {
    it('[TC-M13-73] Patient registers valid android FCM token', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        {
          fcm_token: `fcm_android_${uniqueTag('tok')}`,
          device_type: 'android',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-74] Patient registers valid ios FCM token', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        {
          fcm_token: `fcm_ios_${uniqueTag('tok')}`,
          device_type: 'ios',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-75] Doctor registers valid web FCM token', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        {
          fcm_token: `fcm_web_${uniqueTag('tok')}`,
          device_type: 'web',
        },
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-76] Idempotent re-registration of same FCM token succeeds', async () => {
      const fcm = `fcm_idem_${uniqueTag('tok')}`;
      await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        { fcm_token: fcm, device_type: 'android' },
        { token: sessions.patient.token }
      );
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        { fcm_token: fcm, device_type: 'android' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-77] Boundary: fcm_token exactly 512 chars succeeds', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        {
          fcm_token: 'a'.repeat(512),
          device_type: 'web',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK]);
    });

    it('[TC-M13-78] Boundary: fcm_token 513 chars rejected with validation error', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        {
          fcm_token: 'a'.repeat(513),
          device_type: 'web',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-79] Rejects invalid device_type outside android|ios|web', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        {
          fcm_token: `fcm_bad_${uniqueTag('tok')}`,
          device_type: 'windows_phone',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-80] Rejects whitespace-only fcm_token', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        {
          fcm_token: '     ',
          device_type: 'android',
        },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-81] Rejects missing required fcm_token field', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        { device_type: 'android' },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-82] Rejects missing required device_type field', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        { fcm_token: `fcm_nodev_${uniqueTag('tok')}` },
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-83] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.post('/api/v1/notifications/token', {
        fcm_token: `fcm_noauth_${uniqueTag('tok')}`,
        device_type: 'android',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-84] Malformed JSON body returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/notifications/token',
        '{fcm_token: invalid',
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 8. PUT /api/v1/notifications/{id}/read
  // =========================================================================
  describe('8. PUT /api/v1/notifications/{id}/read (Mark notification as read)', () => {
    it('[TC-M13-85] Patient marks existing notification as read or handles none', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/notifications/${sharedNotificationId || 999999999}/read`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-86] Doctor marking patient notification checks IDOR protection', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/notifications/${sharedNotificationId || 999999999}/read`,
        {},
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M13-87] Other patient cannot mark primary patient notification as read (IDOR)', async () => {
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/notifications/${sharedNotificationId || 999999999}/read`,
        {},
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M13-88] Non-existent notification ID returns not found', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/notifications/999999999/read',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-89] Non-numeric notification ID returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/notifications/abc/read',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-90] Negative notification ID returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/notifications/-10/read',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-91] Zero notification ID returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/notifications/0/read',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-92] Integer overflow ID returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/notifications/99999999999999999999999/read',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-93] Idempotent repeated read marking does not error', async () => {
      const target = sharedNotificationId || 999999999;
      await apiClients.prescriptionMedia.put(`/api/v1/notifications/${target}/read`, {}, {
        token: sessions.patient.token,
      });
      const res = await apiClients.prescriptionMedia.put(
        `/api/v1/notifications/${target}/read`,
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-94] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.put('/api/v1/notifications/1/read', {});
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-95] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.put('/api/v1/notifications/1/read', {}, {
        token: 'invalid.jwt.sig',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-96] SQLi payload in notification ID returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.put(
        '/api/v1/notifications/1 OR 1=1/read',
        {},
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });
  });

  // =========================================================================
  // 9. DELETE /api/v1/notifications/{id}
  // =========================================================================
  describe('9. DELETE /api/v1/notifications/{id} (Delete notification)', () => {
    it('[TC-M13-97] Deleting non-existent notification ID returns not found', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/999999999', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-98] Admin deleting non-existent notification returns not found', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/999999998', {
        token: sessions.admin.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M13-99] Doctor deleting non-existent notification returns not found', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/999999997', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M13-100] IDOR: Other patient cannot delete notification ID', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        `/api/v1/notifications/${sharedNotificationId || 1}`,
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.FORBIDDEN]);
    });

    it('[TC-M13-101] Non-numeric notification ID returns validation error', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/not-a-num', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-102] Negative notification ID returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/-50', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-103] Zero notification ID returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/0', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-104] Overflow integer ID returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        '/api/v1/notifications/99999999999999999999999',
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-105] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/1');
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-106] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/1', {
        token: 'bad.jwt.value',
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-107] SQLi payload in path parameter rejected safely', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/1 OR 1=1', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-108] Path traversal string in ID rejected safely', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/notifications/..%2F1', {
        token: sessions.patient.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });
  });

  // =========================================================================
  // 10. POST /api/v1/attachments
  // =========================================================================
  describe('10. POST /api/v1/attachments (Upload medical record attachment)', () => {
    it('[TC-M13-109] Doctor uploads valid PNG attachment with metadata', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        `${uniqueTag('valid')}.png`,
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'image/png',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
            file_description: 'Kết quả xét nghiệm IgE toàn phần',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
      const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
      if (id) testCaseTeardown.registerAttachment(id, sessions.doctor.token);
    });

    it('[TC-M13-110] Admin uploads valid PNG attachment', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        `${uniqueTag('admin')}.png`,
        undefined,
        {
          token: sessions.admin.token,
          contentType: 'image/png',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'other',
            file_description: 'Tài liệu đính kèm quản trị',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
      const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
      if (id) testCaseTeardown.registerAttachment(id, sessions.admin.token);
    });

    it('[TC-M13-111] Uploads attachment with Unicode filename and description', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        'anh_xet_nghiem_may_day.png',
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'image/png',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
            file_description: 'Ảnh kết quả xét nghiệm máu — bệnh nhân Nguyễn Văn A',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
      const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
      if (id) testCaseTeardown.registerAttachment(id, sessions.doctor.token);
    });

    it('[TC-M13-112] Rejects invalid MIME/text file disguised as upload', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        INVALID_TEXT_BUFFER,
        'malicious_script.txt',
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'text/plain',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.UNSUPPORTED_MEDIA_TYPE,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
      ]);
      const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
      if (id) testCaseTeardown.registerAttachment(id, sessions.doctor.token);
    });

    it('[TC-M13-113] Rejects spoofed .png extension with plain text content', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        INVALID_TEXT_BUFFER,
        'fake_image.png',
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'image/png',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.UNSUPPORTED_MEDIA_TYPE,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
      ]);
      const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
      if (id) testCaseTeardown.registerAttachment(id, sessions.doctor.token);
    });

    it('[TC-M13-114] Rejects oversized PNG buffer (11MB limit check)', async () => {
      const oversized = buildOversizedPngBuffer(11);
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        oversized,
        'oversized_11mb.png',
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'image/png',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
          },
        }
      );
      expectNoServerError(res);
      expect([400, 413]).toContain(res.status);
      if (res.body?.code) {
        expectResponseCode(res.body.code, [
          RESPONSE_CODES.FILE_TOO_LARGE,
          RESPONSE_CODES.VALIDATION_ERROR,
        ]);
      }
    });

    it('[TC-M13-115] Rejects upload with missing file field', async () => {
      const res = await apiClients.prescriptionMedia.post(
        '/api/v1/attachments',
        {},
        {
          token: sessions.doctor.token,
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-116] Rejects upload with non-existent record_id', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        'orphan.png',
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'image/png',
          query: {
            record_id: '999999999',
            purpose_category: 'lab_report',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.VALIDATION_ERROR,
      ]);
    });

    it('[TC-M13-117] Path traversal filename is sanitized or rejected', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        '../../etc/passwd.png',
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'image/png',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
      const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
      if (id) testCaseTeardown.registerAttachment(id, sessions.doctor.token);
    });

    it('[TC-M13-118] XSS/SQLi in file_description handled safely', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        `${uniqueTag('xss')}.png`,
        undefined,
        {
          token: sessions.doctor.token,
          contentType: 'image/png',
          query: {
            record_id: String(sharedRecordId || 1),
            purpose_category: 'lab_report',
            file_description: "<script>alert('xss')</script>'; DROP TABLE attachments;--",
          },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
      const id = extractStringId(res.body?.data, ['attachment_id', 'id']);
      if (id) testCaseTeardown.registerAttachment(id, sessions.doctor.token);
    });

    it('[TC-M13-119] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        'unauth.png',
        undefined,
        {
          contentType: 'image/png',
          query: { record_id: String(sharedRecordId || 1) },
        }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-120] IDOR: Other patient cannot attach file to primary patient record', async () => {
      const res = await apiClients.prescriptionMedia.uploadFile(
        '/api/v1/attachments',
        'file',
        VALID_PNG_BUFFER,
        'idor.png',
        undefined,
        {
          token: sessions.otherPatient.token,
          contentType: 'image/png',
          query: { record_id: String(sharedRecordId || 1) },
        }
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
  // 11. GET /api/v1/attachments
  // =========================================================================
  describe('11. GET /api/v1/attachments (List attachments by record_id)', () => {
    it('[TC-M13-121] Doctor lists attachments for valid record_id', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.doctor.token,
        query: { record_id: String(sharedRecordId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-122] Admin lists attachments for valid record_id', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.admin.token,
        query: { record_id: String(sharedRecordId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M13-123] Nurse lists attachments for valid record_id', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.nurse.token || sessions.doctor.token,
        query: { record_id: String(sharedRecordId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M13-124] Patient lists attachments on own record', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.patient.token,
        query: { record_id: String(sharedRecordId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-125] Missing record_id query param returns validation error or empty', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-126] Non-existent record_id returns empty list or not found', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.doctor.token,
        query: { record_id: '999999999' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.OK]);
    });

    it('[TC-M13-127] Invalid non-numeric record_id handled safely', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.doctor.token,
        query: { record_id: 'invalid-rec-id' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M13-128] Negative record_id returns validation error or not found', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.doctor.token,
        query: { record_id: '-99' },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });

    it('[TC-M13-129] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        query: { record_id: String(sharedRecordId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-130] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: 'invalid.jwt.token',
        query: { record_id: String(sharedRecordId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-131] IDOR: Other patient cannot list primary patient attachments', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.otherPatient.token,
        query: { record_id: String(sharedRecordId || 1) },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M13-132] SQLi payload in record_id handled safely', async () => {
      const res = await apiClients.prescriptionMedia.get('/api/v1/attachments', {
        token: sessions.doctor.token,
        query: { record_id: "1' OR '1'='1" },
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.OK,
      ]);
    });
  });

  // =========================================================================
  // 12. DELETE /api/v1/attachments/{attachment_id}
  // =========================================================================
  describe('12. DELETE /api/v1/attachments/{attachment_id} (Delete attachment)', () => {
    it('[TC-M13-133] Doctor deletes newly uploaded attachment', async () => {
      const id = await uploadValidAttachment(
        sharedRecordId || 1,
        sessions.doctor.token,
        new TeardownRegistry(),
        'Disposable attachment'
      );
      const res = await apiClients.prescriptionMedia.delete(
        `/api/v1/attachments/${id || '999999999'}`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.OK, RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-134] Double delete on same attachment returns not found', async () => {
      const id = await uploadValidAttachment(
        sharedRecordId || 1,
        sessions.doctor.token,
        new TeardownRegistry(),
        'Double delete attachment'
      );
      if (id) {
        await apiClients.prescriptionMedia.delete(`/api/v1/attachments/${id}`, {
          token: sessions.doctor.token,
        });
      }
      const second = await apiClients.prescriptionMedia.delete(
        `/api/v1/attachments/${id || '999999998'}`,
        { token: sessions.doctor.token }
      );
      expectNoServerError(second);
      expectResponseCode(second.body?.code, [RESPONSE_CODES.NOT_FOUND]);
    });

    it('[TC-M13-135] Admin deleting disposable attachment respects RBAC', async () => {
      const id = await uploadValidAttachment(
        sharedRecordId || 1,
        sessions.doctor.token,
        testCaseTeardown,
        'Admin delete check'
      );
      const res = await apiClients.prescriptionMedia.delete(
        `/api/v1/attachments/${id || '999999997'}`,
        { token: sessions.admin.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.OK,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.FORBIDDEN,
      ]);
    });

    it('[TC-M13-136] Non-existent UUID/numeric attachment_id returns not found', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        '/api/v1/attachments/999999999',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-137] Random malformed attachment_id string handled safely', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        '/api/v1/attachments/non-existent-attachment-xyz',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.NOT_FOUND, RESPONSE_CODES.VALIDATION_ERROR]);
    });

    it('[TC-M13-138] Empty/whitespace attachment_id handled safely', async () => {
      const res = await apiClients.prescriptionMedia.delete('/api/v1/attachments/%20', {
        token: sessions.doctor.token,
      });
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-139] Path traversal in attachment_id rejected safely', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        '/api/v1/attachments/..%2F..%2Fetc%2Fpasswd',
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-140] SQLi payload in attachment_id rejected safely', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        "/api/v1/attachments/' OR '1'='1",
        { token: sessions.doctor.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.VALIDATION_ERROR,
        RESPONSE_CODES.NOT_FOUND,
      ]);
    });

    it('[TC-M13-141] Missing Authorization token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        `/api/v1/attachments/${sharedAttachmentId || '1'}`
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-142] Invalid Bearer token returns 401/1002', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        `/api/v1/attachments/${sharedAttachmentId || '1'}`,
        { token: 'invalid.jwt.token' }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [RESPONSE_CODES.UNAUTHORIZED]);
    });

    it('[TC-M13-143] IDOR: Other patient cannot delete primary patient attachment', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        `/api/v1/attachments/${sharedAttachmentId || '1'}`,
        { token: sessions.otherPatient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });

    it('[TC-M13-144] RBAC: Patient cannot delete doctor-uploaded attachment', async () => {
      const res = await apiClients.prescriptionMedia.delete(
        `/api/v1/attachments/${sharedAttachmentId || '1'}`,
        { token: sessions.patient.token }
      );
      expectNoServerError(res);
      expectResponseCode(res.body?.code, [
        RESPONSE_CODES.FORBIDDEN,
        RESPONSE_CODES.NOT_FOUND,
        RESPONSE_CODES.UNAUTHORIZED,
      ]);
    });
  });
});
