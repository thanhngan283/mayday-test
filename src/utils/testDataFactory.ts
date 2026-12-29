import { uniqueTag } from './authHelper';

/** Minimal valid 1x1 transparent PNG image (68 bytes) */
export const VALID_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

/** Fake non-image text buffer for invalid MIME/extension tests */
export const INVALID_TEXT_BUFFER = Buffer.from('this is not an image file', 'utf8');

/** Generates an oversized buffer with PNG magic bytes for file-size limit checks */
export function buildOversizedPngBuffer(sizeMb = 11): Buffer {
  const buf = Buffer.alloc(sizeMb * 1024 * 1024);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  return buf;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function futureIsoDate(daysAhead = 7): string {
  const d = new Date(Date.now() + daysAhead * 86400000);
  return d.toISOString().slice(0, 10);
}

export function buildMedicalRecordPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    loai_benh_an: 'MAN',
    trang_thai: 'DANG_DIEU_TRI',
    chan_doan_tuyen_truoc: 'Mày đay mạn tính tự phát (CSU)',
    chan_doan_ban_dau_phong_kham: 'Theo dõi mày đay mạn tính ≥ 6 tuần',
    thoi_gian_khoi_phat_tuan: 12,
    thoi_diem_kham_lan_dau: todayIsoDate(),
    tien_su_gia_dinh: 'Co',
    tien_su_gia_dinh_ghi_ro: 'Mẹ có tiền sử viêm mũi dị ứng',
    da_dieu_tri_truoc_kham: false,
    ...overrides,
  };
}

export function buildExamPayload(
  medicalRecordId: number | string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    medical_record_id: Number(medicalRecordId),
    ngay_kham: todayIsoDate(),
    loai_lan_kham: 'KHAM_MOI',
    ghi_chu_kham: `Khám kiểm thử ${uniqueTag('exam')}`,
    ...overrides,
  };
}

export function buildRedAlertPayload(
  applicationSessionId: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const now = new Date().toISOString();
  return {
    application_session_id: applicationSessionId,
    questionnaire_version: 'APP_GD1_V1',
    has_breathing_difficulty: false,
    has_dizziness_or_chest_tightness: false,
    has_lip_tongue_or_throat_swelling: false,
    has_abdominal_pain_or_persistent_vomiting: false,
    confirmed_emergency_call: false,
    emergency_call_button_pressed: false,
    emergency_phone_number: '115',
    started_at: now,
    completed_at: now,
    ...overrides,
  };
}

export function buildUas7Payload(
  medicalRecordId: number | string,
  cycleId?: number | string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    medical_record_id: Number(medicalRecordId),
    ...(cycleId ? { uas7_cycle_id: Number(cycleId) } : {}),
    score_date: todayIsoDate(),
    iss7: 2,
    hss7: 1,
    wheal_count_score: 1,
    itch_score: 2,
    ...overrides,
  };
}

export function buildAas7Payload(
  patientId: number | string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    patient_id: Number(patientId),
    ngay_ghi_nhan: todayIsoDate(),
    co_dot_sung_phu: false,
    ...overrides,
  };
}

export function buildMedicinePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const tag = uniqueTag('MED');
  return {
    ten_thuoc: `Bilastine QA ${tag}`,
    hoat_chat: 'Bilastine',
    nhom_thuoc: 'Kháng histamin H1 thế hệ 2',
    ham_luong: '20mg',
    dang_bao_che: 'Viên nén',
    don_vi: 'viên',
    ...overrides,
  };
}

export function buildTestTypePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const tag = uniqueTag('TT');
  return {
    code: tag.toUpperCase(),
    name: `Xét nghiệm IgE toàn phần ${tag}`,
    unit: 'IU/mL',
    reference_range: '0 - 100',
    description: 'Chỉ số xét nghiệm dị ứng cơ bản',
    ...overrides,
  };
}
