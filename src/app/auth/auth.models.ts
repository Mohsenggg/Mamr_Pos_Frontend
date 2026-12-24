export type UserRole = 'ADMIN' | 'CASHIER';

export interface LoginRequest {
  username: string;
  password: string;
}

export interface UserData {
  id: string;
  username: string;
  fullName: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: UserData;
  expiresIn: string;
}
