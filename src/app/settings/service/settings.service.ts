import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, of, shareReplay, tap, throwError } from 'rxjs';
import { AuthService } from '../../auth/service/auth.service';
import { environment } from '../../../environments/environment';
import {
  BranchIdentityResponseDto,
  DEFAULT_POS_SETTINGS,
  POS_CONFIG_KEYS,
  PosSettingItemDto,
  PosSettingsResponseDto,
  UpdateBranchIdentityRequest,
  UpdatePosSettingsBatchRequestDto
} from '../settings.models';

const SETTINGS_CACHE_KEY = 'pos_settings_cache_v2';
const BRANCH_IDENTITY_CACHE_KEY = 'pos_branch_identity_cache_v2';

@Injectable({
  providedIn: 'root'
})
export class SettingsService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly settingsApiUrl = `${environment.apiUrl}/pos/settings`;
  private readonly branchIdentityApiUrl = `${environment.apiUrl}/branch/identity`;

  private readonly _settingsMap = signal<Record<string, string>>(this.readSettingsCache());
  private readonly _settingsDetails = signal<Record<string, PosSettingItemDto>>({});
  private readonly _isLoading = signal<boolean>(false);
  private readonly _isSaving = signal<boolean>(false);

  private readonly _branchIdentity = signal<BranchIdentityResponseDto | null>(this.readBranchCache());
  private readonly _isBranchLoading = signal<boolean>(false);
  private readonly _isBranchSaving = signal<boolean>(false);
  private readonly _branchLoaded = signal<boolean>(false);
  private readonly _branchForbidden = signal<boolean>(false);

  private inFlightSettingsLoad$: Observable<PosSettingsResponseDto | null> | null = null;
  private inFlightBranchLoad$: Observable<BranchIdentityResponseDto | null> | null = null;

  readonly settingsMap = this._settingsMap.asReadonly();
  readonly settingsDetails = this._settingsDetails.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly isSaving = this._isSaving.asReadonly();

  readonly branchIdentity = this._branchIdentity.asReadonly();
  readonly isBranchLoading = this._isBranchLoading.asReadonly();
  readonly isBranchSaving = this._isBranchSaving.asReadonly();
  readonly branchForbidden = this._branchForbidden.asReadonly();

  readonly branchName = computed(() => {
    const name = this._branchIdentity()?.name?.trim();
    return name || 'الفرع الرئيسي';
  });

  readonly enableRemainingAmountThreshold = computed(() => {
    const raw = this._settingsMap()[POS_CONFIG_KEYS.ENABLE_REMAINING_AMOUNT_THRESHOLD];
    return raw !== undefined ? raw.trim().toLowerCase() === 'true' : true;
  });

  readonly remainingAmountThreshold = computed(() => {
    const raw = this._settingsMap()[POS_CONFIG_KEYS.REMAINING_AMOUNT_THRESHOLD];
    const parsed = Number.parseFloat(raw ?? '');
    return Number.isFinite(parsed) && parsed >= 0 ? parsed : 50;
  });

  constructor() {
    effect(
      () => {
        if (!this.authService.isAuthenticated()) {
          this._branchLoaded.set(false);
          this._branchForbidden.set(false);
          this.inFlightBranchLoad$ = null;
        }
      },
      { allowSignalWrites: true }
    );
  }

  // POS Settings operations

  loadSettings(scopeType = 'GLOBAL', scopeId = 'DEFAULT'): Observable<PosSettingsResponseDto | null> {
    if (scopeType === 'GLOBAL' && scopeId === 'DEFAULT' && this.inFlightSettingsLoad$) {
      return this.inFlightSettingsLoad$;
    }

    this._isLoading.set(true);
    const params = this.buildScopeParams(scopeType, scopeId);

    const request$ = this.http.get<PosSettingsResponseDto>(this.settingsApiUrl, { params }).pipe(
      tap((response) => {
        this.applySettingsResponse(response);
      }),
      catchError(() => of(null)),
      finalize(() => {
        this._isLoading.set(false);
        if (this.inFlightSettingsLoad$ === request$) {
          this.inFlightSettingsLoad$ = null;
        }
      }),
      shareReplay(1)
    );

    if (scopeType === 'GLOBAL' && scopeId === 'DEFAULT') {
      this.inFlightSettingsLoad$ = request$;
    }
    return request$;
  }

  updateSettings(
    settings: Record<string, string>,
    scopeType = 'GLOBAL',
    scopeId = 'DEFAULT'
  ): Observable<PosSettingsResponseDto> {
    this._isSaving.set(true);
    const payload: UpdatePosSettingsBatchRequestDto = {
      scopeType,
      scopeId,
      settings
    };

    return this.http.put<PosSettingsResponseDto>(this.settingsApiUrl, payload).pipe(
      tap((response) => {
        this.applySettingsResponse(response);
      }),
      finalize(() => {
        this._isSaving.set(false);
      })
    );
  }

  resetSettings(
    keys?: string[],
    scopeType = 'GLOBAL',
    scopeId = 'DEFAULT'
  ): Observable<PosSettingsResponseDto> {
    this._isSaving.set(true);
    const params = this.buildScopeParams(scopeType, scopeId);
    const body = keys && keys.length > 0 ? keys : null;

    return this.http.post<PosSettingsResponseDto>(`${this.settingsApiUrl}/reset`, body, { params }).pipe(
      tap((response) => {
        this.applySettingsResponse(response);
      }),
      finalize(() => {
        this._isSaving.set(false);
      })
    );
  }

  getValue(key: string, fallback = ''): string {
    return this._settingsMap()[key] ?? fallback;
  }

  // Branch Identity operations

  loadBranchIdentity(forceRefresh = false): Observable<BranchIdentityResponseDto | null> {
    if (!this.authService.isAuthenticated() || !this.authService.isAdmin()) {
      return of(this._branchIdentity());
    }

    if (!forceRefresh && this._branchForbidden()) {
      return of(this._branchIdentity());
    }

    if (!forceRefresh && this._branchLoaded()) {
      return of(this._branchIdentity());
    }

    if (this.inFlightBranchLoad$) {
      return this.inFlightBranchLoad$;
    }

    this._isBranchLoading.set(true);
    this._branchForbidden.set(false);

    const request$ = this.http.get<BranchIdentityResponseDto>(this.branchIdentityApiUrl).pipe(
      tap((identity) => {
        this.applyBranchIdentity(identity);
      }),
      catchError((error: unknown) => {
        if (error instanceof HttpErrorResponse && error.status === 403) {
          this._branchForbidden.set(true);
        }
        return of(this._branchIdentity());
      }),
      finalize(() => {
        this._isBranchLoading.set(false);
        if (this.inFlightBranchLoad$ === request$) {
          this.inFlightBranchLoad$ = null;
        }
      }),
      shareReplay(1)
    );

    this.inFlightBranchLoad$ = request$;
    return request$;
  }

  updateBranchIdentity(request: UpdateBranchIdentityRequest): Observable<BranchIdentityResponseDto> {
    this._isBranchSaving.set(true);
    const payload: UpdateBranchIdentityRequest = {
      branchCode: request.branchCode.trim(),
      name: request.name.trim(),
      address: this.normalizeOptional(request.address),
      phone: this.normalizeOptional(request.phone)
    };

    if (request.branchId) {
      payload.branchId = request.branchId;
    }

    return this.http.put<BranchIdentityResponseDto>(this.branchIdentityApiUrl, payload).pipe(
      tap((identity) => {
        this.applyBranchIdentity(identity);
      }),
      catchError((error) => throwError(() => error)),
      finalize(() => {
        this._isBranchSaving.set(false);
      })
    );
  }

  // Private helpers

  private applySettingsResponse(response: PosSettingsResponseDto | null | undefined): void {
    const incoming = response?.settings ?? {};
    const nextMap = { ...DEFAULT_POS_SETTINGS, ...incoming };

    this._settingsMap.set(nextMap);
    this.writeSettingsCache(nextMap);

    if (response?.details) {
      this._settingsDetails.set({ ...response.details });
    }
  }

  private applyBranchIdentity(identity: BranchIdentityResponseDto | null | undefined): void {
    if (!identity) {
      return;
    }
    const normalized: BranchIdentityResponseDto = {
      branchId: String(identity.branchId),
      branchCode: identity.branchCode ?? '',
      name: identity.name ?? '',
      address: identity.address ?? null,
      phone: identity.phone ?? null,
      updatedAt: identity.updatedAt ?? null
    };
    this._branchIdentity.set(normalized);
    this._branchLoaded.set(true);
    this._branchForbidden.set(false);
    this.writeBranchCache(normalized);
  }

  private buildScopeParams(scopeType: string, scopeId: string): HttpParams {
    return new HttpParams().set('scopeType', scopeType).set('scopeId', scopeId);
  }

  private normalizeOptional(value: string | null | undefined): string | null {
    if (value == null) {
      return null;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private readSettingsCache(): Record<string, string> {
    try {
      const raw = localStorage.getItem(SETTINGS_CACHE_KEY);
      if (raw) {
        return { ...DEFAULT_POS_SETTINGS, ...(JSON.parse(raw) as Record<string, string>) };
      }
    } catch {
      // Ignore storage/parse errors and use defaults
    }
    return { ...DEFAULT_POS_SETTINGS };
  }

  private writeSettingsCache(map: Record<string, string>): void {
    try {
      localStorage.setItem(SETTINGS_CACHE_KEY, JSON.stringify(map));
    } catch {
      // Ignore storage quota errors
    }
  }

  private readBranchCache(): BranchIdentityResponseDto | null {
    try {
      const raw = localStorage.getItem(BRANCH_IDENTITY_CACHE_KEY);
      if (!raw) {
        return null;
      }
      const parsed = JSON.parse(raw) as Partial<BranchIdentityResponseDto>;
      if (parsed && typeof parsed.branchId === 'string' && typeof parsed.name === 'string') {
        return {
          branchId: parsed.branchId,
          branchCode: typeof parsed.branchCode === 'string' ? parsed.branchCode : '',
          name: parsed.name,
          address: typeof parsed.address === 'string' ? parsed.address : null,
          phone: typeof parsed.phone === 'string' ? parsed.phone : null,
          updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null
        };
      }
    } catch {
      // Ignore storage/parse errors
    }
    return null;
  }

  private writeBranchCache(identity: BranchIdentityResponseDto): void {
    try {
      localStorage.setItem(BRANCH_IDENTITY_CACHE_KEY, JSON.stringify(identity));
    } catch {
      // Ignore storage quota errors
    }
  }
}
