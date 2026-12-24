// 1. Imports and dependencies
import { ChangeDetectionStrategy, Component, HostListener, ViewEncapsulation, inject } from '@angular/core';
import { ConfirmService } from '../../service/confirm.service';

// 2. Component configuration
@Component({
  selector: 'app-confirm-dialog',
  standalone: true,
  imports: [],
  templateUrl: './confirm-dialog.component.html',
  styleUrl: './confirm-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class ConfirmDialogComponent {
  // 3. State and properties
  private readonly confirmService = inject(ConfirmService);

  readonly state = this.confirmService.state;
  readonly isOpen = this.confirmService.isOpen;

  // 4. Initialization

  // 5. Event handlers
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.isOpen()) {
      this.onCancel();
    }
  }

  onBackdropClick(): void {
    this.onCancel();
  }

  onConfirm(): void {
    this.confirmService.respond(true);
  }

  onCancel(): void {
    this.confirmService.respond(false);
  }

  // 6. Business operations

  // 7. Helper methods
}
