// 1. Imports and dependencies
import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject } from '@angular/core';
import { NotificationService, NotificationType } from '../../service/notification.service';

// 2. Component configuration
@Component({
  selector: 'app-toast',
  standalone: true,
  imports: [],
  templateUrl: './toast.component.html',
  styleUrl: './toast.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class ToastComponent {
  // 3. State and properties
  private readonly notificationService = inject(NotificationService);

  readonly toasts = this.notificationService.toasts;

  // 4. Initialization

  // 5. Event handlers
  onDismiss(id: number): void {
    this.notificationService.dismiss(id);
  }

  // 6. Business operations

  // 7. Helper methods
  getIconName(type: NotificationType): string {
    switch (type) {
      case 'success':
        return 'check_circle';
      case 'error':
        return 'error_outline';
      case 'warning':
        return 'warning_amber';
      case 'info':
        return 'info';
    }
  }
}
