// 1. Imports and dependencies
import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../auth/service/auth.service';
import { SidebarComponent } from '../../common/components/sidebar/sidebar.component';
import { NotificationService } from '../../common/service/notification.service';
import { copyTextToClipboard } from '../../common/utils/clipboard.utils';
import { SettingsService } from '../../settings/service/settings.service';
import { SyncStatusService } from '../service/sync-status.service';
import { SyncCursorStatus } from '../sync.models';

// 2. Component configuration
@Component({
  selector: 'app-sync-page',
  standalone: true,
  imports: [DatePipe, RouterLink, SidebarComponent],
  templateUrl: './sync-page.component.html',
  styleUrl: './sync-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class SyncPageComponent implements OnInit {
  // 3. State and properties
  private readonly syncStatusService = inject(SyncStatusService);
  private readonly settingsService = inject(SettingsService);
  private readonly authService = inject(AuthService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  readonly sidebarVisible = signal<boolean>(false);

  readonly isAdmin = this.authService.isAdmin;
  readonly status = this.syncStatusService.status;
  readonly presentation = this.syncStatusService.presentation;
  readonly isLoading = this.syncStatusService.isLoading;
  readonly isSyncing = this.syncStatusService.isSyncing;
  readonly isForbidden = this.syncStatusService.isForbidden;
  readonly connectionError = this.syncStatusService.connectionError;
  readonly lastCheckedAt = this.syncStatusService.lastCheckedAt;
  readonly canTriggerSync = this.syncStatusService.canTriggerSync;
  readonly problemCount = this.syncStatusService.problemCount;
  readonly branchIdentity = this.settingsService.branchIdentity;

  readonly cursorStatusLabel = computed(() =>
    this.mapCursorStatusLabel(this.status()?.lastSyncStatus)
  );

  // 4. Initialization
  ngOnInit(): void {
    if (this.isAdmin()) {
      this.syncStatusService
        .refreshStatus()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe();
      this.settingsService
        .loadBranchIdentity()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe();
    }
  }

  // 5. Event handlers
  onToggleSidebar(): void {
    this.sidebarVisible.update((visible) => !visible);
  }

  async onCopyBranchId(): Promise<void> {
    const branchId = this.status()?.branchId || this.branchIdentity()?.branchId;
    if (!branchId) {
      return;
    }
    const copied = await copyTextToClipboard(branchId);
    if (copied) {
      this.notifications.info('تم نسخ معرف الفرع');
    } else {
      this.notifications.warning('تعذر نسخ المعرف تلقائياً');
    }
  }

  @HostListener('window:keydown.escape')
  onEscapeKey(): void {
    if (this.sidebarVisible()) {
      this.sidebarVisible.set(false);
    }
  }

  // 6. Business operations
  onRefreshStatus(): void {
    if (!this.isAdmin()) {
      return;
    }

    this.syncStatusService
      .refreshStatus()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (result) {
          this.notifications.info('تم تحديث حالة المزامنة');
        }
      });
  }

  onTriggerManualSync(): void {
    if (!this.canTriggerSync()) {
      return;
    }

    this.syncStatusService
      .triggerManualSync()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((result) => {
        if (!result) {
          this.notifications.error('تعذر تنفيذ المزامنة اليدوية');
          return;
        }
        if (!result.syncEnabled) {
          this.notifications.info('المزامنة معطلة حالياً في إعدادات الخادم');
          return;
        }
        if (!result.configured) {
          this.notifications.info(
            'المزامنة غير مفعلة بالإعدادات (النظام يعمل محلياً دون اتصال بمنصة إدارة الفروع)'
          );
          return;
        }
        if (result.lastSyncStatus === 'SUCCESS') {
          this.notifications.success('تمت المزامنة مع الخادم المركزي بنجاح');
        } else if (result.lastSyncStatus === 'OFFLINE') {
          this.notifications.warning('الخادم المركزي غير متاح حالياً');
        } else if (result.lastSyncStatus === 'ERROR') {
          this.notifications.error(result.lastError || 'فشلت محاولة المزامنة');
        }
      });
  }

  // 7. Helper methods
  private mapCursorStatusLabel(status: SyncCursorStatus | undefined): string {
    switch (status) {
      case 'SUCCESS':
        return 'متزامن (SUCCESS)';
      case 'OFFLINE':
        return 'غير متصل (OFFLINE)';
      case 'ERROR':
        return 'خطأ مزامنة (ERROR)';
      case 'NEVER_SYNCED':
        return 'لم تتم المزامنة (NEVER_SYNCED)';
      default:
        return 'غير معروف';
    }
  }
}
