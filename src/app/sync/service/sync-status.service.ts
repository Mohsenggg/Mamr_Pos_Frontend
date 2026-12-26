import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, of, shareReplay, tap } from 'rxjs';
import { AuthService } from '../../auth/service/auth.service';
import { NotificationService } from '../../common/service/notification.service';
import { ProductCatalogStore } from '../../products/service/product-catalog.store';
import { ProductHierarchyStore } from '../../products/service/product-hierarchy.store';
import { environment } from '../../../environments/environment';
import {
  SyncCursorStatus,
  SyncStatusPresentation,
  SyncStatusResponseDto
} from '../sync.models';

const POLL_INTERVAL_MS = 20_000;

@Injectable({
  providedIn: 'root'
})
export class SyncStatusService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly hierarchyStore = inject(ProductHierarchyStore);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly apiUrl = `${environment.apiUrl}/sync`;

  private readonly _status = signal<SyncStatusResponseDto | null>(null);
  private readonly _isLoading = signal<boolean>(false);
  private readonly _isSyncing = signal<boolean>(false);
  private readonly _isForbidden = signal<boolean>(false);
  private readonly _connectionError = signal<boolean>(false);
  private readonly _lastCheckedAt = signal<string | null>(null);

  private lastObservedPulledVersion: number | null = null;
  private pollTimerId: number | null = null;
  private inFlightStatus$: Observable<SyncStatusResponseDto | null> | null = null;
  private readonly visibilityHandler = () => this.onVisibilityChange();

  readonly status = this._status.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly isSyncing = this._isSyncing.asReadonly();
  readonly isForbidden = this._isForbidden.asReadonly();
  readonly connectionError = this._connectionError.asReadonly();
  readonly lastCheckedAt = this._lastCheckedAt.asReadonly();

  readonly pendingOutboxCount = computed(() => this._status()?.pendingOutboxCount ?? 0);
  readonly quarantinedCount = computed(() => this._status()?.quarantinedCount ?? 0);
  readonly failedPermanentCount = computed(() => this._status()?.failedPermanentCount ?? 0);
  readonly problemCount = computed(() => this.quarantinedCount() + this.failedPermanentCount());
  readonly attentionCount = computed(() => this.pendingOutboxCount() + this.problemCount());

  readonly canTriggerSync = computed(
    () =>
      this.authService.isAuthenticated() &&
      this.authService.isAdmin() &&
      !this._isForbidden() &&
      !this._isSyncing()
  );

  readonly presentation = computed<SyncStatusPresentation>(() => {
    if (this._isForbidden()) {
      return {
        state: 'UNAVAILABLE',
        label: 'صلاحية محدودة',
        icon: 'lock',
        tone: 'neutral',
        badgeClass: 'pos-badge-neutral',
        description: 'عرض حالة المزامنة متاح لحسابات المدير فقط.'
      };
    }

    const current = this._status();
    if (!current) {
      if (this._connectionError()) {
        return {
          state: 'OFFLINE',
          label: 'غير متصل',
          icon: 'cloud_off',
          tone: 'warning',
          badgeClass: 'pos-badge-warning',
          description: 'تعذر الوصول إلى خادم نقطة البيع للتحقق من حالة المزامنة.'
        };
      }
      return {
        state: 'LOADING',
        label: 'جاري الفحص...',
        icon: 'sync',
        tone: 'info',
        badgeClass: 'pos-badge-primary',
        description: 'جاري التحقق من حالة المزامنة...'
      };
    }

    if (!current.syncEnabled) {
      return {
        state: 'DISABLED',
        label: 'المزامنة غير مفعلة',
        icon: 'sync_disabled',
        tone: 'neutral',
        badgeClass: 'pos-badge-neutral',
        description: 'تم تعطيل المزامنة التلقائية في إعدادات الخادم المحلي.'
      };
    }

    if (!current.configured) {
      return {
        state: 'UNCONFIGURED',
        label: 'المزامنة غير مفعلة',
        icon: 'cloud_off',
        tone: 'neutral',
        badgeClass: 'pos-badge-neutral',
        description: 'يعمل النظام في الوضع المحلي دون ربط بمنصة إدارة الفروع.'
      };
    }

    switch (current.lastSyncStatus) {
      case 'SUCCESS':
        return {
          state: 'SYNCED',
          label: 'متزامن',
          icon: 'cloud_done',
          tone: 'success',
          badgeClass: 'pos-badge-success',
          description: 'نقطة البيع متزامنة بنجاح مع الخادم المركزي.'
        };
      case 'OFFLINE':
        return {
          state: 'OFFLINE',
          label: 'غير متصل',
          icon: 'cloud_off',
          tone: 'warning',
          badgeClass: 'pos-badge-warning',
          description: 'الخادم المركزي غير متاح حالياً؛ ستستأنف المزامنة تلقائياً عند عودة الاتصال.'
        };
      case 'ERROR':
        return {
          state: 'ERROR',
          label: 'خطأ مزامنة',
          icon: 'sync_problem',
          tone: 'danger',
          badgeClass: 'pos-badge-danger',
          description: 'حدث خطأ أثناء آخر محاولة مزامنة، يرجى مراجعة التفاصيل أدناه.'
        };
      case 'NEVER_SYNCED':
      default:
        return {
          state: 'NEVER_SYNCED',
          label: 'لم تتم المزامنة',
          icon: 'cloud_queue',
          tone: 'info',
          badgeClass: 'pos-badge-primary',
          description: 'المزامنة مهيأة ولم تكتمل أول دورة مزامنة بعد.'
        };
    }
  });

  constructor() {
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.visibilityHandler);
    }

    this.destroyRef.onDestroy(() => {
      this.clearPollTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', this.visibilityHandler);
      }
    });

    effect(
      () => {
        const isAuthenticated = this.authService.isAuthenticated();
        const isAdmin = this.authService.isAdmin();

        if (!isAuthenticated) {
          this.resetState();
          return;
        }

        if (!isAdmin) {
          this.clearPollTimer();
          this._isForbidden.set(true);
          return;
        }

        this._isForbidden.set(false);
        if (this.isTabVisible()) {
          this.refreshStatus().subscribe();
        }
      },
      { allowSignalWrites: true }
    );
  }

  refreshStatus(): Observable<SyncStatusResponseDto | null> {
    if (!this.canPoll()) {
      return of(this._status());
    }

    if (this.inFlightStatus$) {
      return this.inFlightStatus$;
    }

    this._isLoading.set(true);

    const request$ = this.http.get<SyncStatusResponseDto>(`${this.apiUrl}/status`).pipe(
      tap((response) => {
        this.applyStatusResponse(response);
      }),
      catchError((error: unknown) => {
        this.handleStatusError(error);
        return of(null);
      }),
      finalize(() => {
        this._isLoading.set(false);
        if (this.inFlightStatus$ === request$) {
          this.inFlightStatus$ = null;
        }
        this.scheduleNextPoll();
      }),
      shareReplay(1)
    );

    this.inFlightStatus$ = request$;
    return request$;
  }

  triggerManualSync(): Observable<SyncStatusResponseDto | null> {
    if (!this.authService.isAuthenticated() || !this.authService.isAdmin() || this._isForbidden()) {
      return of(null);
    }

    if (this._isSyncing()) {
      return of(this._status());
    }

    this._isSyncing.set(true);
    this.clearPollTimer();

    return this.http.post<SyncStatusResponseDto>(`${this.apiUrl}/trigger`, {}).pipe(
      tap((response) => {
        this.applyStatusResponse(response);
      }),
      catchError((error: unknown) => {
        this.handleStatusError(error);
        return of(null);
      }),
      finalize(() => {
        this._isSyncing.set(false);
        this.scheduleNextPoll();
      })
    );
  }

  // Private helpers

  private applyStatusResponse(raw: SyncStatusResponseDto | null | undefined): void {
    if (!raw) {
      return;
    }

    const normalized: SyncStatusResponseDto = {
      branchId: raw.branchId ? String(raw.branchId) : null,
      syncEnabled: Boolean(raw.syncEnabled),
      configured: Boolean(raw.configured),
      lastPulledVersion: Number(raw.lastPulledVersion) || 0,
      lastSyncAt: raw.lastSyncAt ?? null,
      lastSyncStatus: this.normalizeCursorStatus(raw.lastSyncStatus),
      lastError: raw.lastError ?? null,
      pendingOutboxCount: Number(raw.pendingOutboxCount) || 0,
      quarantinedCount: Number(raw.quarantinedCount) || 0,
      failedPermanentCount: Number(raw.failedPermanentCount) || 0
    };

    const previousVersion = this.lastObservedPulledVersion;
    this.lastObservedPulledVersion = normalized.lastPulledVersion;

    this._status.set(normalized);
    this._connectionError.set(false);
    this._isForbidden.set(false);
    this._lastCheckedAt.set(new Date().toISOString());

    if (previousVersion !== null && normalized.lastPulledVersion > previousVersion) {
      this.refreshCatalogAndHierarchyAfterSync();
    }
  }

  private refreshCatalogAndHierarchyAfterSync(): void {
    this.catalogStore.loadCatalog(true).pipe(catchError(() => of([]))).subscribe();
    this.hierarchyStore.loadHierarchy(true).pipe(catchError(() => of([]))).subscribe();
    this.notifications.info('تم تحديث بيانات المنتجات والتصنيفات تلقائياً بعد المزامنة');
  }

  private handleStatusError(error: unknown): void {
    this._lastCheckedAt.set(new Date().toISOString());
    if (error instanceof HttpErrorResponse && error.status === 403) {
      this._isForbidden.set(true);
      this.clearPollTimer();
      return;
    }
    this._connectionError.set(true);
  }

  private onVisibilityChange(): void {
    if (this.isTabVisible()) {
      if (this.canPoll()) {
        this.refreshStatus().subscribe();
      }
    } else {
      this.clearPollTimer();
    }
  }

  private scheduleNextPoll(): void {
    this.clearPollTimer();
    if (!this.canPoll() || !this.isTabVisible()) {
      return;
    }

    this.pollTimerId = window.setTimeout(() => {
      this.pollTimerId = null;
      if (this.canPoll() && this.isTabVisible()) {
        this.refreshStatus().subscribe();
      }
    }, POLL_INTERVAL_MS);
  }

  private clearPollTimer(): void {
    if (this.pollTimerId !== null) {
      window.clearTimeout(this.pollTimerId);
      this.pollTimerId = null;
    }
  }

  private canPoll(): boolean {
    return (
      this.authService.isAuthenticated() &&
      this.authService.isAdmin() &&
      !this._isForbidden()
    );
  }

  private isTabVisible(): boolean {
    return typeof document === 'undefined' || document.visibilityState === 'visible';
  }

  private resetState(): void {
    this.clearPollTimer();
    this.inFlightStatus$ = null;
    this.lastObservedPulledVersion = null;
    this._status.set(null);
    this._isLoading.set(false);
    this._isSyncing.set(false);
    this._isForbidden.set(false);
    this._connectionError.set(false);
    this._lastCheckedAt.set(null);
  }

  private normalizeCursorStatus(raw: string | null | undefined): SyncCursorStatus {
    switch (String(raw ?? '').toUpperCase()) {
      case 'SUCCESS':
        return 'SUCCESS';
      case 'ERROR':
        return 'ERROR';
      case 'OFFLINE':
        return 'OFFLINE';
      case 'NEVER_SYNCED':
      default:
        return 'NEVER_SYNCED';
    }
  }
}
