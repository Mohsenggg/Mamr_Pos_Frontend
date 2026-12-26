// 1. Imports and dependencies
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  EventEmitter,
  HostListener,
  Input,
  OnInit,
  Output,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../../auth/service/auth.service';
import { APP_BRANDING } from '../../config/branding.config';
import { NotificationService } from '../../../common/service/notification.service';
import { SettingsService } from '../../../settings/service/settings.service';
import { SyncStatusService } from '../../../sync/service/sync-status.service';

interface SidebarNavItem {
  label: string;
  icon: string;
  route: string;
}

// 2. Component configuration
@Component({
  selector: 'app-sidebar',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './sidebar.component.html',
  styleUrl: './sidebar.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class SidebarComponent implements OnInit {
  // 3. State and properties
  private readonly authService = inject(AuthService);
  private readonly settingsService = inject(SettingsService);
  private readonly syncStatusService = inject(SyncStatusService);
  private readonly notifications = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  private readonly _cashierNameInput = signal<string | undefined>(undefined);
  private readonly _branchNameInput = signal<string | undefined>(undefined);

  @Input() expanded = false;

  @Input()
  set cashierName(value: string | undefined) {
    this._cashierNameInput.set(value);
  }

  @Input()
  set branchName(value: string | undefined) {
    this._branchNameInput.set(value);
  }

  @Output() toggle = new EventEmitter<void>();

  readonly brand = APP_BRANDING;
  readonly isFullscreen = signal(false);
  readonly isAdmin = this.authService.isAdmin;

  readonly syncPresentation = this.syncStatusService.presentation;
  readonly isSyncing = this.syncStatusService.isSyncing;
  readonly canTriggerSync = this.syncStatusService.canTriggerSync;
  readonly syncAttentionCount = this.syncStatusService.attentionCount;
  readonly syncProblemCount = this.syncStatusService.problemCount;

  readonly fullScreenIcon = computed(() =>
    this.isFullscreen() ? 'fullscreen_exit' : 'fullscreen'
  );
  readonly fullScreenLabel = computed(() =>
    this.isFullscreen() ? 'الخروج من ملء الشاشة' : 'ملء الشاشة'
  );

  readonly resolvedCashierName = computed(() => {
    const override = this._cashierNameInput()?.trim();
    if (override) {
      return override;
    }
    const user = this.authService.currentUser();
    return user?.fullName || user?.username || 'مستخدم النظام';
  });

  readonly resolvedBranchName = computed(() => {
    const override = this._branchNameInput()?.trim();
    if (override) {
      return override;
    }
    return this.settingsService.branchName();
  });

  readonly syncTooltip = computed(() => {
    const pres = this.syncPresentation();
    const attention = this.syncAttentionCount();
    return attention > 0 ? `${pres.label} (${attention})` : pres.label;
  });

  readonly navItems: readonly SidebarNavItem[] = [
    { label: 'الكاشير', icon: 'point_of_sale', route: '/pos/cashier' },
    { label: 'إدارة المخزون', icon: 'inventory_2', route: '/pos/products' },
    { label: 'الإعدادات', icon: 'settings', route: '/pos/settings' }
  ];

  // 4. Initialization
  ngOnInit(): void {
    this.syncFullscreenState();
    this.settingsService
      .loadBranchIdentity()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe();
  }

  // 5. Event handlers
  onToggleSidebar(): void {
    this.toggle.emit();
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.expanded) {
      this.toggle.emit();
    }
  }

  onClose(): void {
    if (this.expanded) {
      this.toggle.emit();
    }
  }

  onSelectNavItem(): void {
    if (window.innerWidth < 1024 && this.expanded) {
      this.toggle.emit();
    }
  }

  onQuickSyncClick(event: MouseEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.triggerQuickSync();
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.syncFullscreenState();
  }

  // 6. Business operations
  enterFullscreen(): void {
    if (this.isFullscreen()) {
      void document.exitFullscreen();
      return;
    }

    document.documentElement.requestFullscreen().catch(() => {
      // Ignore browser fullscreen policy rejections
    });
  }

  triggerQuickSync(): void {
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
        if (!result.syncEnabled || !result.configured) {
          this.notifications.info('المزامنة غير مفعلة — يعمل النظام في الوضع المحلي');
          return;
        }
        if (result.lastSyncStatus === 'SUCCESS') {
          this.notifications.success('تمت المزامنة بنجاح');
        } else if (result.lastSyncStatus === 'OFFLINE') {
          this.notifications.warning('الخادم المركزي غير متاح حالياً');
        } else if (result.lastSyncStatus === 'ERROR') {
          this.notifications.error(result.lastError || 'فشلت محاولة المزامنة');
        }
      });
  }

  logout(): void {
    this.authService.logout();
  }

  // 7. Helper methods
  private syncFullscreenState(): void {
    this.isFullscreen.set(Boolean(document.fullscreenElement));
  }
}
