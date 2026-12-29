import crypto from 'crypto';
import { apiClients } from '../clients/apiClient';
import { ENV } from '../config/env';
import type { ActorSession, LoginResponseData, MultiRoleSessions } from '../types/api.types';
import { TeardownRegistry } from './teardownRegistry';

let seqCounter = 0;

export function generateValidVnPhone(prefix: '03' | '05' | '07' | '08' | '09' = '09'): string {
  seqCounter = (seqCounter + 1) % 1000;
  const rand = Math.floor(10000 + Math.random() * 89999);
  const seq = String(seqCounter).padStart(3, '0');
  return `${prefix}${rand}${seq}`;
}

export function uniqueTag(prefix = 'qa'): string {
  seqCounter += 1;
  return `${prefix}_${Date.now()}_${seqCounter}`;
}

export function randomUuid(): string {
  return crypto.randomUUID();
}

export function emptyActorSession(): ActorSession {
  return {
    token: '',
    refreshToken: '',
    userId: 0,
    personId: 0,
    username: '',
    phone: '',
    password: '',
  };
}

export async function loginActor(loginIdentifier: string, password: string): Promise<ActorSession> {
  const res = await apiClients.auth.post('/api/v1/auth/login', {
    login_identifier: loginIdentifier,
    password,
  });
  const data = res.body?.data as LoginResponseData | undefined;
  const user = data?.user;
  return {
    token: data?.access_token || '',
    refreshToken: data?.refresh_token || '',
    userId: Number(user?.user_id || 0),
    personId: Number(user?.person_id || 0),
    username: user?.username || loginIdentifier,
    phone: user?.phone_number || loginIdentifier,
    password,
    roleId: user?.role_id,
    roleName: user?.role_name,
  };
}

export async function registerAndLoginPatient(
  teardown: TeardownRegistry,
  adminToken?: string,
  fullName = 'Bệnh Nhân Kiểm Thử Suite 2'
): Promise<ActorSession> {
  const phone = generateValidVnPhone('09');
  const username = `pt_${uniqueTag('u')}`;
  const password = 'PatientTest@123';

  const regRes = await apiClients.auth.post('/api/v1/auth/register', {
    full_name: fullName,
    phone_number: phone,
    username,
    password,
    confirm_password: password,
    date_of_birth: '1995-05-15',
    gender: 'Nam',
    province_city: 'Hà Nội',
    ward_commune: 'Phương Mai',
    street_address: '78 Giải Phóng',
  });

  const userId = Number(regRes.body?.data?.user_id || 0);
  const personId = Number(regRes.body?.data?.person_id || 0);

  if (userId && adminToken) {
    teardown.registerUserDeactivate(userId, adminToken);
  }

  if (!userId) {
    return {
      ...emptyActorSession(),
      username,
      phone,
      password,
    };
  }

  const session = await loginActor(username, password);
  return {
    ...session,
    userId: session.userId || userId,
    personId: session.personId || personId,
    phone: session.phone || phone,
  };
}

export async function createAndLoginStaff(
  teardown: TeardownRegistry,
  adminToken: string,
  roleId: number,
  fullName = 'Nhân Viên Kiểm Thử Suite 2'
): Promise<ActorSession> {
  if (!adminToken) return emptyActorSession();

  const phone = generateValidVnPhone('08');
  const username = `st_${roleId}_${uniqueTag('u')}`;
  const password = 'StaffTest@123';

  const personRes = await apiClients.admin.post(
    '/api/v1/admin/persons',
    {
      full_name: fullName,
      phone_number: phone,
      date_of_birth: '1990-03-20',
      gender: 'Nu',
      province_city: 'Hà Nội',
      ward_commune: 'Đống Đa',
      street_address: '123 Đường Giải Phóng',
    },
    { token: adminToken }
  );

  const personId = Number(personRes.body?.data?.person_id || 0);
  if (!personId) {
    return { ...emptyActorSession(), username, phone, password, roleId };
  }

  await apiClients.admin.post(
    '/api/v1/admin/staff',
    {
      person_id: personId,
      branch_id: ENV.DEFAULT_BRANCH_ID,
    },
    { token: adminToken }
  );

  const userRes = await apiClients.admin.post(
    '/api/v1/admin/users',
    {
      person_id: personId,
      role_id: roleId,
      username,
      password,
      is_active: true,
    },
    { token: adminToken }
  );

  const userId = Number(userRes.body?.data?.user_id || 0);
  if (userId) {
    teardown.registerUserDeactivate(userId, adminToken);
  } else {
    return { ...emptyActorSession(), personId, username, phone, password, roleId };
  }

  const session = await loginActor(username, password);
  return {
    ...session,
    userId: session.userId || userId,
    personId: session.personId || personId,
    phone: session.phone || phone,
    roleId: session.roleId || roleId,
  };
}

/**
 * Bootstraps live multi-role sessions against http://160.191.46.107:8090.
 * Never throws in beforeAll if an optional dynamic role cannot be created.
 */
export async function setupMultiRoleSessions(teardown: TeardownRegistry): Promise<MultiRoleSessions> {
  let admin = emptyActorSession();
  let doctor = emptyActorSession();
  let secondDoctor = emptyActorSession();
  let nurse = emptyActorSession();
  let patient = emptyActorSession();
  let otherPatient = emptyActorSession();

  try {
    admin = await loginActor(ENV.CREDENTIALS.ADMIN.identifier, ENV.CREDENTIALS.ADMIN.password);
  } catch (err) {
    console.warn('[SETUP WARNING] Admin login failed:', err);
  }

  try {
    doctor = await loginActor(ENV.CREDENTIALS.DOCTOR.identifier, ENV.CREDENTIALS.DOCTOR.password);
  } catch (err) {
    console.warn('[SETUP WARNING] Doctor login failed:', err);
  }

  try {
    secondDoctor = await createAndLoginStaff(teardown, admin.token, ENV.ROLE_IDS.DOCTOR, 'BS. Phụ Kiểm Thử');
  } catch (err) {
    console.warn('[SETUP WARNING] Second doctor setup failed:', err);
  }

  try {
    nurse = await createAndLoginStaff(teardown, admin.token, ENV.ROLE_IDS.NURSE, 'ĐD. Kiểm Thử');
  } catch (err) {
    console.warn('[SETUP WARNING] Nurse setup failed:', err);
  }

  try {
    patient = await registerAndLoginPatient(teardown, admin.token, 'Nguyễn Văn A (BN Chính)');
  } catch (err) {
    console.warn('[SETUP WARNING] Primary patient setup failed:', err);
  }

  try {
    otherPatient = await registerAndLoginPatient(teardown, admin.token, 'Trần Thị B (BN Phụ)');
  } catch (err) {
    console.warn('[SETUP WARNING] Secondary patient setup failed:', err);
  }

  return { admin, doctor, secondDoctor, nurse, patient, otherPatient };
}
