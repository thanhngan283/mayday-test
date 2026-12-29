import type { Response } from 'supertest';

/**
 * Official StandardResponseCode contract for Dr.Mayday Backend v1
 * Source: D:\doAn\API IT4788\MÃ LỖI TỔNG HỢP.html (Section A: 13 StandardResponseCodes, Section B: 118 ErrorCodes)
 *
 * Envelope: { code: string, message: string, data?: any }
 */
export const RESPONSE_CODES = {
  /** 1000: OK / CREATED (HTTP 200 / 201) */
  OK: '1000',

  /** 1001: INVALID_REQUEST — missing/invalid fields, wrong type, malformed JSON, method not allowed (HTTP 400 / 405) */
  INVALID_REQUEST: '1001',
  VALIDATION_ERROR: '1001',

  /** 1002: AUTHENTICATION_REQUIRED — missing, invalid, expired, or revoked JWT Bearer token (HTTP 401) */
  AUTHENTICATION_REQUIRED: '1002',
  UNAUTHORIZED: '1002',

  /** 1003: ACCESS_DENIED — RBAC / IDOR / invalid signed file URL (HTTP 403) */
  ACCESS_DENIED: '1003',
  FORBIDDEN: '1003',

  /** 1004: RESOURCE_NOT_FOUND — resource not found (HTTP 404) */
  RESOURCE_NOT_FOUND: '1004',
  NOT_FOUND: '1004',

  /** 1005: CONFLICT — duplicate / conflicts with current resource state (HTTP 409) */
  CONFLICT: '1005',

  /** 1006: RATE_LIMITED — too many requests, e.g. PASSWORD_RESET_RATE_LIMIT_EXCEEDED (HTTP 429) */
  RATE_LIMITED: '1006',

  /** 1007: INVALID_CREDENTIALS — invalid username/phone number or password (HTTP 401) */
  INVALID_CREDENTIALS: '1007',

  /** 1008: VERIFICATION_FAILED — CODE_VERIFY_INCORRECT, PASSWORD_RESET_TOKEN_INVALID, REFRESH_TOKEN_INVALID (HTTP 400 / 401) */
  VERIFICATION_FAILED: '1008',

  /** 1009: FILE_TOO_LARGE — file exceeds allowed size (HTTP 413) */
  FILE_TOO_LARGE: '1009',

  /** 1010: UNSUPPORTED_MEDIA_TYPE — media type is not supported (HTTP 415) */
  UNSUPPORTED_MEDIA_TYPE: '1010',

  /** 1011: SERVICE_UNAVAILABLE — e.g. CANNOT_CONNECT_TO_DB (HTTP 503) */
  SERVICE_UNAVAILABLE: '1011',

  /** 1012: INTERNAL_ERROR — INTERNAL_SERVER_ERROR, UNKNOWN_ERROR, UPLOAD_FILE_FAILED, PATIENT_ROLE_NOT_CONFIGURED (HTTP 500) */
  INTERNAL_ERROR: '1012',
} as const;

export type ResponseCodeValue = (typeof RESPONSE_CODES)[keyof typeof RESPONSE_CODES];

export function normalizeCode(code: unknown): string {
  return code !== undefined && code !== null ? String(code) : '';
}

export function expectResponseCode(
  actualCode: unknown,
  expectedCode: ResponseCodeValue | readonly ResponseCodeValue[]
): void {
  const normalized = normalizeCode(actualCode);
  if (Array.isArray(expectedCode)) {
    expect(expectedCode).toContain(normalized);
  } else {
    expect(normalized).toBe(expectedCode);
  }
}

export function expectNoServerError(res: Response): void {
  expect(res.status).toBeLessThan(500);
}
