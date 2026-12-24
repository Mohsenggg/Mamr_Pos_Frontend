import { Injectable, signal } from '@angular/core';

export type NotificationType = 'success' | 'error' | 'warning' | 'info';

export interface ToastNotification {
  id: number;
  message: string;
  type: NotificationType;
}

const DEFAULT_DURATION_MS = 4000;

@Injectable({
  providedIn: 'root'
})
export class NotificationService {
  private readonly _toasts = signal<ToastNotification[]>([]);
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private idCounter = 0;

  readonly toasts = this._toasts.asReadonly();

  success(message: string, durationMs = DEFAULT_DURATION_MS): void {
    this.show(message, 'success', durationMs);
  }

  error(message: string, durationMs = DEFAULT_DURATION_MS): void {
    this.show(message, 'error', durationMs);
  }

  warning(message: string, durationMs = DEFAULT_DURATION_MS): void {
    this.show(message, 'warning', durationMs);
  }

  info(message: string, durationMs = DEFAULT_DURATION_MS): void {
    this.show(message, 'info', durationMs);
  }

  dismiss(id: number): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this._toasts.update((toasts) => toasts.filter((toast) => toast.id !== id));
  }

  clear(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this._toasts.set([]);
  }

  private show(message: string, type: NotificationType, durationMs: number): void {
    const trimmed = message.trim();
    if (!trimmed) {
      return;
    }

    if (this._toasts().some((t) => t.message === trimmed && t.type === type)) {
      return;
    }

    const id = ++this.idCounter;
    this._toasts.update((toasts) => [...toasts, { id, message: trimmed, type }]);

    if (durationMs > 0) {
      const timer = setTimeout(() => {
        this.timers.delete(id);
        this.dismiss(id);
      }, durationMs);
      this.timers.set(id, timer);
    }
  }
}
