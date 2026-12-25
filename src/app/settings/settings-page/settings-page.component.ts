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
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { AuthService } from '../../auth/service/auth.service';
import { SidebarComponent } from '../../common/components/sidebar/sidebar.component';
import { ConfirmService } from '../../common/service/confirm.service';
import { NotificationService } from '../../common/service/notification.service';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import { SyncStatusService } from '../../sync/service/sync-status.service';
import { BranchIdentityResponseDto, POS_CONFIG_KEYS } from '../settings.models';
import { SettingsService } from '../service/settings.service';

export type SettingsTab = 'PAYMENT' | 'BRANCH' | 'SYNC';

// 2. Component configuration
@Component({
  selector: 'app-settings-page',
  standalone: true,
  imports: [DatePipe, FormsModule, RouterLink, SidebarComponent],
  templateUrl: './settings-page.component.html',
  styleUrl: './settings-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class SettingsPageComponent implements OnInit {
  // 3. State and properties
  private readonly settingsService = inject(SettingsService);
  private readonly syncStatusService = inject(SyncStatusService);
  private readonly authService = inject(AuthService);
  private readonly confirmService = inject(ConfirmService);
  private readonly notifications = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly activeTab = signal<SettingsTab>('PAYMENT');
  readonly sidebarVisible = signal<boolean>(false);

  // Payment settings form signals
  readonly thresholdInput = signal<number>(50);
  readonly enableThreshold = signal<boolean>(true);
  readonly presets: readonly number[] = [0, 20, 50, 100, 200];

  // Branch identity form signals
  readonly branchId = signal<string>('');
  readonly branchCode = signal<string>('');
  readonly branchName = signal<string>('');
  readonly branchAddress = signal<string>('');
  readonly branchPhone = signal<string>('');
  readonly branchUpdatedAt = signal<string | null>(null);

  // Service bindings
  readonly isAdmin = this.authService.isAdmin;
  readonly isSettingsLoading = this.settingsService.isLoading;
  readonly isSettingsSaving = this.settingsService.isSaving;
  readonly isBranchLoading = this.settingsService.isBranchLoading;
  readonly isBranchSaving = this.settingsService.isBranchSaving;
  readonly branchIdentity = this.settingsService.branchIdentity;

  readonly syncStatus = this.syncStatusService.status;
  readonly syncPresentation = this.syncStatusService.presentation;
  readonly isSyncLoading = this.syncStatusService.isLoading;
  readonly isSyncing = this.syncStatusService.isSyncing;
  readonly canTriggerSync = this.syncStatusService.canTriggerSync;
  readonly syncAttentionCount = this.syncStatusService.attentionCount;
  readonly syncProblemCount = this.syncStatusService.problemCount;

  readonly hasPaymentChanges = computed(() => {
    const savedThreshold = this.settingsService.remainingAmountThreshold();
    const savedEnabled = this.settingsService.enableRemainingAmountThreshold();
    const currentThreshold = Number(this.thresholdInput());
    return (
      savedEnabled !== this.enableThreshold() ||
      !Number.isFinite(currentThreshold) ||
      Math.abs(currentThreshold - savedThreshold) > 0.001
    );
  });

  readonly hasBranchChanges = computed(() => {
    const saved = this.branchIdentity();
    if (!saved) {
      return Boolean(
        this.branchCode().trim() ||
          this.branchName().trim() ||
          this.branchAddress().trim() ||
          this.branchPhone().trim()
      );
    }
    return (
      this.branchCode().trim() !== (saved.branchCode ?? '').trim() ||
      this.branchName().trim() !== (saved.name ?? '').trim() ||
      this.branchAddress().trim() !== (saved.address ?? '').trim() ||
      this.branchPhone().trim() !== (saved.phone ?? '').trim()
    );
  });

  readonly isActiveTabBusy = computed(() => {
    const tab = this.activeTab();
    if (tab === 'PAYMENT') {
      return this.isSettingsSaving() || this.isSettingsLoading();
    }
    if (tab === 'BRANCH') {
      return this.isBranchSaving() || this.isBranchLoading();
    }
    return this.isSyncing() || this.isSyncLoading();
  });

  // 4. Initialization
  ngOnInit(): void {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((params) => {
      const requestedTab = params.get('tab')?.toUpperCase();
      if (requestedTab === 'BRANCH' || requestedTab === 'SYNC' || requestedTab === 'PAYMENT') {
        this.activeTab.set(requestedTab);
      }
    });

    this.loadPosSettings();
    if (this.isAdmin()) {
      this.loadBranchIdentity(true);
    }
  }

  // 5. Event handlers
  onSelectTab(tab: SettingsTab): void {
    this.activeTab.set(tab);
    if (tab === 'BRANCH' && this.isAdmin() && !this.branchIdentity()) {
      this.loadBranchIdentity(true);
    } else if (tab === 'SYNC' && this.isAdmin()) {
      this.syncStatusService.refreshStatus().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    }
  }

  onToggleSidebar(): void {
    this.sidebarVisible.update((visible) => !visible);
  }

  onToggleThreshold(enabled: boolean): void {
    this.enableThreshold.set(Boolean(enabled));
  }

  onThresholdInputChange(raw: number | string | null): void {
    const parsed = typeof raw === 'number' ? raw : Number.parseFloat(String(raw ?? ''));
    this.thresholdInput.set(Number.isFinite(parsed) ? parsed : 0);
  }

  onSelectPreset(value: number): void {
    this.thresholdInput.set(value);
  }

  onIncrementThreshold(step = 5): void {
    const current = Number(this.thresholdInput());
    const safeCurrent = Number.isFinite(current) && current >= 0 ? current : 0;
    this.thresholdInput.set(Math.round((safeCurrent + step) * 100) / 100);
  }

  onDecrementThreshold(step = 5): void {
    const current = Number(this.thresholdInput());
    const safeCurrent = Number.isFinite(current) ? current : 0;
    this.thresholdInput.set(Math.max(0, Math.round((safeCurrent - step) * 100) / 100));
  }

  onDiscardBranchChanges(): void {
    this.syncBranchFormWithService(this.branchIdentity());
  }

  async onCopyBranchId(): Promise<void> {
    const id = this.branchId().trim();
    if (!id) {
      return;
    }
    try {
      await navigator.clipboard.writeText(id);
      this.notifications.info('تم نسخ معرف الفرع');
    } catch {
      this.notifications.warning('تعذر نسخ المعرف تلقائياً');
    }
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    if (event.key === 'F11') {
      event.preventDefault();
      if (this.activeTab() === 'PAYMENT') {
        this.onSavePaymentSettings();
      } else if (this.activeTab() === 'BRANCH' && this.isAdmin()) {
        this.onSaveBranchIdentity();
      }
      return;
    }

    if (event.key === 'Escape' && this.sidebarVisible()) {
      this.sidebarVisible.set(false);
    }
  }

  // 6. Business operations
  onSavePaymentSettings(): void {
    if (this.isSettingsSaving()) {
      return;
    }

    const val = Number(this.thresholdInput());
    if (!Number.isFinite(val) || val < 0) {
      this.notifications.warning('يرجى إدخال قيمة صحيحة للحد المالي (صفر أو قيمة موجبة)');
      return;
    }

    const updates: Record<string, string> = {
      [POS_CONFIG_KEYS.REMAINING_AMOUNT_THRESHOLD]: val.toFixed(2),
      [POS_CONFIG_KEYS.ENABLE_REMAINING_AMOUNT_THRESHOLD]: String(this.enableThreshold())
    };

    this.settingsService
      .updateSettings(updates)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.syncPaymentFormWithService();
          this.notifications.success('تم حفظ إعدادات الكاشير بنجاح');
        },
        error: (err) => {
          this.notifications.error(extractHttpErrorMessage(err, 'فشل حفظ إعدادات الكاشير'));
        }
      });
  }

  async onResetPaymentSettings(): Promise<void> {
    if (this.isSettingsSaving()) {
      return;
    }

    const confirmed = await this.confirmService.confirm({
      title: 'استعادة الإعدادات الافتراضية',
      message: 'هل تريد بالتأكيد استعادة الإعدادات الافتراضية للحد المالي (50.00 ج.م مع التفعيل)؟',
      confirmText: 'استعادة الافتراضي',
      cancelText: 'إلغاء',
      variant: 'danger'
    });

    if (!confirmed) {
      return;
    }

    const targetKeys = [
      POS_CONFIG_KEYS.REMAINING_AMOUNT_THRESHOLD,
      POS_CONFIG_KEYS.ENABLE_REMAINING_AMOUNT_THRESHOLD
    ];

    this.settingsService
      .resetSettings(targetKeys)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.syncPaymentFormWithService();
          this.notifications.info('تمت استعادة الإعدادات الافتراضية بنجاح (50.00 ج.م)');
        },
        error: (err) => {
          this.notifications.error(
            extractHttpErrorMessage(err, 'فشل استعادة الإعدادات الافتراضية')
          );
        }
      });
  }

  onSaveBranchIdentity(): void {
    if (!this.isAdmin() || this.isBranchSaving()) {
      return;
    }

    const code = this.branchCode().trim();
    const name = this.branchName().trim();
    const address = this.branchAddress().trim();
    const phone = this.branchPhone().trim();

    if (!code) {
      this.notifications.warning('كود الفرع مطلوب');
      return;
    }
    if (code.length > 30) {
      this.notifications.warning('كود الفرع يجب ألا يتجاوز 30 حرفاً');
      return;
    }
    if (!name) {
      this.notifications.warning('اسم الفرع مطلوب');
      return;
    }
    if (name.length > 255) {
      this.notifications.warning('اسم الفرع يجب ألا يتجاوز 255 حرفاً');
      return;
    }
    if (address.length > 500) {
      this.notifications.warning('عنوان الفرع يجب ألا يتجاوز 500 حرف');
      return;
    }
    if (phone.length > 50) {
      this.notifications.warning('رقم الهاتف يجب ألا يتجاوز 50 حرفاً');
      return;
    }

    this.settingsService
      .updateBranchIdentity({
        branchCode: code,
        name,
        address: address || null,
        phone: phone || null
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          this.syncBranchFormWithService(updated);
          this.notifications.success('تم تحديث هوية الفرع بنجاح');
        },
        error: (err) => {
          this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحديث هوية الفرع'));
        }
      });
  }

  onRefreshSyncStatus(): void {
    this.syncStatusService
      .refreshStatus()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  onTriggerManualSync(): void {
    if (!this.canTriggerSync()) {
      return;
    }

    this.syncStatusService
      .triggerManualSync()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((status) => {
        if (!status) {
          this.notifications.error('تعذر تنفيذ المزامنة اليدوية');
          return;
        }
        if (!status.syncEnabled || !status.configured) {
          this.notifications.info(
            'المزامنة غير مهيأة للاتصال بالخادم المركزي — يعمل النظام في الوضع المحلي'
          );
          return;
        }
        if (status.lastSyncStatus === 'SUCCESS') {
          this.notifications.success('اكتملت المزامنة بنجاح');
        } else if (status.lastSyncStatus === 'OFFLINE') {
          this.notifications.warning('الخادم المركزي غير متاح حالياً');
        } else if (status.lastSyncStatus === 'ERROR') {
          this.notifications.error(status.lastError || 'حدث خطأ أثناء المزامنة');
        }
      });
  }

  // 7. Helper methods
  private loadPosSettings(): void {
    this.syncPaymentFormWithService();
    this.settingsService
      .loadSettings()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.syncPaymentFormWithService();
      });
  }

  private loadBranchIdentity(forceRefresh = false): void {
    this.syncBranchFormWithService(this.branchIdentity());
    this.settingsService
      .loadBranchIdentity(forceRefresh)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((identity) => {
        this.syncBranchFormWithService(identity);
      });
  }

  private syncPaymentFormWithService(): void {
    this.thresholdInput.set(this.settingsService.remainingAmountThreshold());
    this.enableThreshold.set(this.settingsService.enableRemainingAmountThreshold());
  }

  private syncBranchFormWithService(identity: BranchIdentityResponseDto | null): void {
    if (!identity) {
      return;
    }
    this.branchId.set(identity.branchId ?? '');
    this.branchCode.set(identity.branchCode ?? '');
    this.branchName.set(identity.name ?? '');
    this.branchAddress.set(identity.address ?? '');
    this.branchPhone.set(identity.phone ?? '');
    this.branchUpdatedAt.set(identity.updatedAt ?? null);
  }
}
