// 1. Imports and dependencies
import {
  ChangeDetectionStrategy,
  Component,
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
import { RouterLink, RouterLinkActive } from '@angular/router';
import { AuthService } from '../../../auth/service/auth.service';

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

  readonly isFullscreen = signal(false);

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
    return override || 'الفرع الرئيسي';
  });

  readonly navItems: readonly SidebarNavItem[] = [
    { label: 'الكاشير', icon: 'point_of_sale', route: '/pos/cashier' },
    { label: 'إدارة المخزون', icon: 'inventory_2', route: '/pos/products' },
    { label: 'الإعدادات', icon: 'settings', route: '/pos/settings' }
  ];

  // 4. Initialization
  ngOnInit(): void {
    this.syncFullscreenState();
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

  logout(): void {
    this.authService.logout();
  }

  // 7. Helper methods
  private syncFullscreenState(): void {
    this.isFullscreen.set(Boolean(document.fullscreenElement));
  }
}
