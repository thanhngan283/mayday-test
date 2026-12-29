import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

export type ServiceModule =
  | 'DEFAULT'
  | 'AUTH'
  | 'PROFILE'
  | 'ADMIN'
  | 'RBAC'
  | 'ORG'
  | 'TRIAGE'
  | 'TEMPLATE'
  | 'MEDREC'
  | 'EXAM'
  | 'LESION'
  | 'DIARY'
  | 'CLINICAL'
  | 'PRESCRIPTION_MEDIA'
  | 'CATALOG';

const DEFAULT_BASE_URL = process.env.DEFAULT_API_BASE_URL || 'http://160.191.46.107:8090';

export const ENV = {
  DEFAULT_API_BASE_URL: DEFAULT_BASE_URL,
  BASE_URLS: {
    DEFAULT: DEFAULT_BASE_URL,
    AUTH: process.env.AUTH_BASE_URL || DEFAULT_BASE_URL,
    PROFILE: process.env.PROFILE_BASE_URL || DEFAULT_BASE_URL,
    ADMIN: process.env.ADMIN_BASE_URL || DEFAULT_BASE_URL,
    RBAC: process.env.RBAC_BASE_URL || DEFAULT_BASE_URL,
    ORG: process.env.ORG_BASE_URL || DEFAULT_BASE_URL,
    TRIAGE: process.env.TRIAGE_BASE_URL || DEFAULT_BASE_URL,
    TEMPLATE: process.env.TEMPLATE_BASE_URL || DEFAULT_BASE_URL,
    MEDREC: process.env.MEDREC_BASE_URL || DEFAULT_BASE_URL,
    EXAM: process.env.EXAM_BASE_URL || DEFAULT_BASE_URL,
    LESION: process.env.LESION_BASE_URL || DEFAULT_BASE_URL,
    DIARY: process.env.DIARY_BASE_URL || DEFAULT_BASE_URL,
    CLINICAL: process.env.CLINICAL_BASE_URL || DEFAULT_BASE_URL,
    PRESCRIPTION_MEDIA: process.env.PRESCRIPTION_MEDIA_BASE_URL || DEFAULT_BASE_URL,
    CATALOG: process.env.CATALOG_BASE_URL || DEFAULT_BASE_URL,
  } as Record<ServiceModule, string>,

  CREDENTIALS: {
    ADMIN: {
      identifier: process.env.ADMIN_IDENTIFIER || '0900000001',
      password: process.env.ADMIN_PASSWORD || 'Admin@123',
    },
    DOCTOR: {
      identifier: process.env.DOCTOR_IDENTIFIER || '0912345678',
      password: process.env.DOCTOR_PASSWORD || 'Patient@123',
    },
  },

  ROLE_IDS: {
    ADMIN: 1,
    DOCTOR: 2,
    NURSE: 3,
    PATIENT: 4,
  } as const,

  DEFAULT_BRANCH_ID: Number(process.env.DEFAULT_BRANCH_ID || 1),
  API_TIMEOUT_MS: Number(process.env.API_TIMEOUT_MS || 20000),
  ENABLE_HTTP_TRACE: process.env.ENABLE_HTTP_TRACE !== 'false',
};

export function getBaseUrl(service: ServiceModule = 'DEFAULT'): string {
  return (ENV.BASE_URLS[service] || ENV.DEFAULT_API_BASE_URL).replace(/\/+$/, '');
}
