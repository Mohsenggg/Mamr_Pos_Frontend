import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { AuthResponse, LoginRequest, UserData } from '../auth.models';

const STORAGE_KEYS = {
  TOKEN: 'access_token',
  USER: 'user',
  EXPIRES_AT: 'expires_at',
  LEGACY_REFRESH_TOKEN: 'refresh_token',
  LEGACY_POS_TOKEN: 'pos_token'
} as const;

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly authBaseUrl = `${environment.apiUrl}/auth`;

  private readonly _token = signal<string | null>(null);
  private readonly _currentUser = signal<UserData | null>(null);
  private readonly _expiresAt = signal<number | null>(null);

  readonly currentUser = this._currentUser.asReadonly();
  readonly isAuthenticated = computed(() => {
    const token = this._token();
    const user = this._currentUser();
    const expiresAt = this._expiresAt();
    return Boolean(token && user && expiresAt !== null && Date.now() < expiresAt);
  });
  readonly isAdmin = computed(() => this._currentUser()?.role === 'ADMIN');

  constructor() {
    this.hydrateFromStorage();
  }

  login(credentials: LoginRequest): Observable<AuthResponse> {
    return this.http
      .post<AuthResponse>(`${this.authBaseUrl}/login`, {
        username: credentials.username.trim(),
        password: credentials.password
      })
      .pipe(
        tap((response) => {
          this.setSession(response);
        })
      );
  }

  setSession(authResult: AuthResponse): void {
    const expiresAt = this.parseExpiryTimestamp(authResult?.expiresIn);
    if (!authResult?.token || !authResult?.user || expiresAt === null || Date.now() >= expiresAt) {
      this.clearSession();
      return;
    }

    this._token.set(authResult.token);
    this._currentUser.set(authResult.user);
    this._expiresAt.set(expiresAt);

    try {
      localStorage.setItem(STORAGE_KEYS.TOKEN, authResult.token);
      localStorage.setItem(STORAGE_KEYS.USER, JSON.stringify(authResult.user));
      localStorage.setItem(STORAGE_KEYS.EXPIRES_AT, authResult.expiresIn);
    } catch {
      // Ignore storage quota/availability errors; in-memory signals stay active
    }
  }

  clearSession(): void {
    this._token.set(null);
    this._currentUser.set(null);
    this._expiresAt.set(null);

    try {
      localStorage.removeItem(STORAGE_KEYS.TOKEN);
      localStorage.removeItem(STORAGE_KEYS.USER);
      localStorage.removeItem(STORAGE_KEYS.EXPIRES_AT);
      localStorage.removeItem(STORAGE_KEYS.LEGACY_REFRESH_TOKEN);
      localStorage.removeItem(STORAGE_KEYS.LEGACY_POS_TOKEN);
    } catch {
      // Ignore storage errors
    }
  }

  logout(): void {
    this.clearSession();
    void this.router.navigate(['/pos/login']);
  }

  isLoggedIn(): boolean {
    const token = this._token();
    const user = this._currentUser();
    const expiresAt = this._expiresAt();

    if (!token || !user || expiresAt === null) {
      return false;
    }

    if (Date.now() >= expiresAt) {
      this.clearSession();
      return false;
    }

    return true;
  }

  getToken(): string | null {
    return this.isLoggedIn() ? this._token() : null;
  }

  private hydrateFromStorage(): void {
    try {
      const token = localStorage.getItem(STORAGE_KEYS.TOKEN);
      const userRaw = localStorage.getItem(STORAGE_KEYS.USER);
      const expiresRaw = localStorage.getItem(STORAGE_KEYS.EXPIRES_AT);

      if (!token || !userRaw || !expiresRaw) {
        this.clearSession();
        return;
      }

      const parsedUser = JSON.parse(userRaw) as Partial<UserData>;
      const expiresAt = this.parseExpiryTimestamp(expiresRaw);

      if (
        !parsedUser ||
        typeof parsedUser.id !== 'string' ||
        typeof parsedUser.username !== 'string' ||
        typeof parsedUser.role !== 'string' ||
        expiresAt === null ||
        Date.now() >= expiresAt
      ) {
        this.clearSession();
        return;
      }

      this._token.set(token);
      this._currentUser.set({
        id: parsedUser.id,
        username: parsedUser.username,
        fullName: typeof parsedUser.fullName === 'string' ? parsedUser.fullName : parsedUser.username,
        role: parsedUser.role as UserData['role']
      });
      this._expiresAt.set(expiresAt);
    } catch {
      this.clearSession();
    }
  }

  private parseExpiryTimestamp(raw: string | null | undefined): number | null {
    if (!raw || typeof raw !== 'string') {
      return null;
    }

    const trimmed = raw.trim();
    if (!trimmed) {
      return null;
    }

    // Support ISO-8601 Instant from V2 backend (and numeric epoch ms if already persisted)
    const timestamp = /^\d+$/.test(trimmed) ? Number(trimmed) : Date.parse(trimmed);
    return Number.isFinite(timestamp) ? timestamp : null;
  }
}
