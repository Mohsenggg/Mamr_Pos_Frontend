import { Injectable, computed, signal } from '@angular/core';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'primary' | 'danger';
}

export interface ConfirmState {
  title: string;
  message: string;
  confirmText: string;
  cancelText: string;
  variant: 'primary' | 'danger';
}

@Injectable({
  providedIn: 'root'
})
export class ConfirmService {
  private readonly _state = signal<ConfirmState | null>(null);
  private pendingResolver: ((confirmed: boolean) => void) | null = null;

  readonly state = this._state.asReadonly();
  readonly isOpen = computed(() => this._state() !== null);

  confirm(messageOrOptions: string | ConfirmOptions): Promise<boolean> {
    // Safely close any superseded dialog before opening a new one
    if (this.pendingResolver) {
      const previous = this.pendingResolver;
      this.pendingResolver = null;
      previous(false);
    }

    const opts: ConfirmOptions = typeof messageOrOptions === 'string'
      ? { message: messageOrOptions }
      : messageOrOptions;

    this._state.set({
      title: opts.title ?? 'تأكيد الإجراء',
      message: opts.message,
      confirmText: opts.confirmText ?? 'تأكيد',
      cancelText: opts.cancelText ?? 'إلغاء',
      variant: opts.variant ?? 'primary'
    });

    return new Promise<boolean>((resolve) => {
      this.pendingResolver = resolve;
    });
  }

  respond(confirmed: boolean): void {
    const resolver = this.pendingResolver;
    this.pendingResolver = null;
    this._state.set(null);
    if (resolver) {
      resolver(confirmed);
    }
  }
}
