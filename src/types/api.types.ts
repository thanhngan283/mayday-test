export interface FieldError {
  field: string;
  reason: string;
  [key: string]: unknown;
}

export interface BaseResponse<T = unknown> {
  code: string;
  message: string;
  data?: T;
}

export interface PageData<T = unknown> {
  items: T[];
  page?: number;
  limit?: number;
  total?: number;
  total_items?: number;
  total_pages?: number;
}

export interface UserInfo {
  user_id: number;
  person_id: number;
  username: string;
  full_name?: string;
  phone_number?: string;
  role_id?: number;
  role_name?: string;
  is_active?: boolean;
  branch_id?: number | null;
}

export interface LoginResponseData {
  access_token: string;
  token_type: string;
  expires_in: number;
  refresh_token: string;
  refresh_expires_in: number;
  user: UserInfo;
}

export interface RegisterPatientData {
  user_id: number;
  person_id: number;
  username: string;
  full_name: string;
  phone_number: string;
  role_name: string;
  is_active: boolean;
  created_at: string;
}

export interface ActorSession {
  token: string;
  refreshToken: string;
  userId: number;
  personId: number;
  username: string;
  phone: string;
  password: string;
  roleId?: number;
  roleName?: string;
}

export interface MultiRoleSessions {
  admin: ActorSession;
  doctor: ActorSession;
  secondDoctor: ActorSession;
  nurse: ActorSession;
  patient: ActorSession;
  otherPatient: ActorSession;
}
