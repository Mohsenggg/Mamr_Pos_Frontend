// 1. Imports and dependencies
import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewChild,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  CatalogProduct,
  StockAdjustmentRequest,
  StockBalanceResponseDto
} from '../../../products/product.models';
import { ProductApiService } from '../../../products/service/product-api.service';
import { ProductCatalogStore } from '../../../products/service/product-catalog.store';
import { NotificationService } from '../../service/notification.service';
import { extractHttpErrorMessage } from '../../utils/http-error.utils';
import {
  formatQuantity,
  getStockBadgeClass,
  getStockLabel,
  roundQuantity
} from '../../utils/stock.utils';

export type AdjustmentMode = 'add' | 'deduct';

// 2. Component configuration
@Component({
  selector: 'app-stock-adjustment-dialog',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './stock-adjustment-dialog.component.html',
  styleUrl: './stock-adjustment-dialog.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class StockAdjustmentDialogComponent {
  // 3. State and properties
  private readonly productApi = inject(ProductApiService);
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly notificationService = inject(NotificationService);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('quantityInput') quantityInput?: ElementRef<HTMLInputElement>;

  private readonly _isOpen = signal(false);
  private readonly _product = signal<CatalogProduct | null>(null);
  private focusTimerId: ReturnType<typeof setTimeout> | null = null;

  @Input()
  set isOpen(value: boolean) {
    const wasOpen = this._isOpen();
    this._isOpen.set(value);
    if (value && !wasOpen) {
      this.resetForm();
      this.focusQuantityInput();
    }
  }

  @Input()
  set product(value: CatalogProduct | null) {
    const prevId = this._product()?.id ?? null;
    this._product.set(value);
    if (this._isOpen() && value && value.id !== prevId) {
      this.resetForm();
      this.focusQuantityInput();
    }
  }

  @Output() closed = new EventEmitter<void>();
  @Output() adjusted = new EventEmitter<StockBalanceResponseDto>();

  readonly dialogOpen = this._isOpen.asReadonly();
  readonly targetProduct = this._product.asReadonly();

  readonly mode = signal<AdjustmentMode>('add');
  readonly quantityText = signal<string>('');
  readonly unitCostText = signal<string>('');
  readonly notes = signal<string>('');
  readonly isSubmitting = signal<boolean>(false);
  readonly errorMessage = signal<string | null>(null);

  readonly parsedQuantity = computed<number | null>(() => {
    const raw = this.quantityText().trim();
    if (!raw) {
      return null;
    }
    const num = Number(raw);
    return Number.isFinite(num) ? num : null;
  });

  readonly parsedUnitCost = computed<number | null>(() => {
    if (this.mode() !== 'add') {
      return null;
    }
    const raw = this.unitCostText().trim();
    if (!raw) {
      return null;
    }
    const num = Number(raw);
    return Number.isFinite(num) ? num : Number.NaN;
  });

  readonly currentStock = computed<number>(() => this._product()?.stockQuantity ?? 0);

  readonly quantityDelta = computed<number | null>(() => {
    const qty = this.parsedQuantity();
    if (qty === null || qty <= 0) {
      return null;
    }
    return this.mode() === 'add' ? roundQuantity(qty) : roundQuantity(-qty);
  });

  readonly previewNewStock = computed<number>(() => {
    const delta = this.quantityDelta();
    if (delta === null) {
      return this.currentStock();
    }
    return roundQuantity(this.currentStock() + delta);
  });

  readonly isNegativePreview = computed<boolean>(() => this.previewNewStock() < 0);

  readonly isInvalidUnitCost = computed<boolean>(() => {
    const cost = this.parsedUnitCost();
    return cost !== null && (Number.isNaN(cost) || cost < 0);
  });

  readonly canSubmit = computed<boolean>(() => {
    const prod = this._product();
    if (!prod || prod.type === 'service' || this.isSubmitting()) {
      return false;
    }
    const delta = this.quantityDelta();
    if (delta === null || delta === 0) {
      return false;
    }
    if (this.isNegativePreview() || this.isInvalidUnitCost()) {
      return false;
    }
    return true;
  });

  // 4. Initialization
  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clearFocusTimer();
    });
  }

  // 5. Event handlers
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this._isOpen() && !this.isSubmitting()) {
      this.onClose();
    }
  }

  onBackdropClick(): void {
    if (!this.isSubmitting()) {
      this.onClose();
    }
  }

  onClose(): void {
    this.errorMessage.set(null);
    this.closed.emit();
  }

  onModeChange(nextMode: AdjustmentMode): void {
    this.mode.set(nextMode);
    this.errorMessage.set(null);
    if (nextMode === 'deduct') {
      this.unitCostText.set('');
    }
    this.focusQuantityInput();
  }

  onQuantityInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.quantityText.set(input.value);
    this.errorMessage.set(null);
  }

  onUnitCostInput(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.unitCostText.set(input.value);
    this.errorMessage.set(null);
  }

  onNotesInput(event: Event): void {
    const input = event.target as HTMLTextAreaElement;
    this.notes.set(input.value);
  }

  onSubmit(event: Event): void {
    event.preventDefault();
    if (!this.canSubmit()) {
      return;
    }
    this.submitAdjustment();
  }

  // 6. Business operations
  private submitAdjustment(): void {
    const prod = this._product();
    const delta = this.quantityDelta();
    if (!prod || delta === null) {
      return;
    }

    const unitCost = this.parsedUnitCost();
    const trimmedNotes = this.notes().trim();

    const payload: StockAdjustmentRequest = {
      productId: prod.id,
      quantityDelta: delta,
      unitCost: unitCost !== null && !Number.isNaN(unitCost) ? unitCost : null,
      notes: trimmedNotes ? trimmedNotes : null
    };

    this.isSubmitting.set(true);
    this.errorMessage.set(null);

    this.productApi
      .adjustStock(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.isSubmitting.set(false);
          const updatedQty = Number(response.quantityOnHand);
          const updatedBuying =
            response.applicableBuyingPrice != null
              ? Number(response.applicableBuyingPrice)
              : null;

          this.catalogStore.setStockBalance(response.productId, updatedQty, updatedBuying);
          this.notificationService.success(
            `تم تحديث رصيد "${prod.name}" بنجاح (الرصيد الجديد: ${this.formatQuantity(updatedQty)})`
          );
          this.adjusted.emit(response);
          this.closed.emit();
        },
        error: (err) => {
          this.isSubmitting.set(false);
          const message = extractHttpErrorMessage(err, 'تعذر تعديل رصيد المخزون');
          this.errorMessage.set(message);
          this.notificationService.error(message);
        }
      });
  }

  // 7. Helper methods
  private resetForm(): void {
    this.mode.set('add');
    this.quantityText.set('');
    this.unitCostText.set('');
    this.notes.set('');
    this.errorMessage.set(null);
    this.isSubmitting.set(false);
  }

  private focusQuantityInput(): void {
    this.clearFocusTimer();
    this.focusTimerId = setTimeout(() => {
      this.focusTimerId = null;
      this.quantityInput?.nativeElement.focus();
    }, 20);
  }

  private clearFocusTimer(): void {
    if (this.focusTimerId !== null) {
      clearTimeout(this.focusTimerId);
      this.focusTimerId = null;
    }
  }

  getStockLabel(quantity: number): string {
    return getStockLabel(quantity);
  }

  getStockBadgeClass(quantity: number): string {
    return getStockBadgeClass(quantity);
  }

  formatQuantity(quantity: number): string {
    return formatQuantity(quantity);
  }
}
