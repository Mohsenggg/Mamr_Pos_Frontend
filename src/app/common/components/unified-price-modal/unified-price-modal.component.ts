// 1. Imports and dependencies
import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Input,
  Output,
  ViewEncapsulation
} from '@angular/core';
import { GroupPriceSummaryDto } from '../../../products/product.models';

export type UnifiedPriceModalMode = 'product-save' | 'group-bulk' | 'price-reset';
export type UnifiedPriceDecision = 'all' | 'single' | 'cancel';

// 2. Component configuration
@Component({
  selector: 'app-unified-price-modal',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './unified-price-modal.component.html',
  styleUrl: './unified-price-modal.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class UnifiedPriceModalComponent {
  // 3. State and properties
  @Input() isOpen = false;
  @Input() groupName = '';
  @Input() summary: GroupPriceSummaryDto | null = null;
  @Input() proposedSellingPrice = 0;
  @Input() proposedBuyingPrice: number | null = null;
  @Input() mode: UnifiedPriceModalMode = 'product-save';
  @Input() isSubmitting = false;

  @Output() decision = new EventEmitter<UnifiedPriceDecision>();

  // 4. Initialization

  // 5. Event handlers
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.isOpen && !this.isSubmitting) {
      this.emitDecision('cancel');
    }
  }

  onBackdropClick(): void {
    if (!this.isSubmitting) {
      this.emitDecision('cancel');
    }
  }

  onChoose(choice: UnifiedPriceDecision): void {
    if (this.isSubmitting) {
      return;
    }
    this.emitDecision(choice);
  }

  // 6. Business operations
  private emitDecision(choice: UnifiedPriceDecision): void {
    this.decision.emit(choice);
  }

  // 7. Helper methods
  get resolvedGroupName(): string {
    return this.summary?.groupName || this.groupName || 'مجموعة المنتجات';
  }

  get productCount(): number {
    return this.summary?.productCount ?? 0;
  }

  get distinctSellingPrices(): number[] {
    return this.summary?.distinctSellingPrices ?? [];
  }

  get distinctBuyingPrices(): number[] {
    return this.summary?.distinctBuyingPrices ?? [];
  }

  get hasSellingDiscrepancy(): boolean {
    return (
      Boolean(this.summary?.hasPriceDiscrepancy) || this.distinctSellingPrices.length > 1
    );
  }

  get hasBuyingDiscrepancy(): boolean {
    return (
      Boolean(this.summary?.hasBuyingPriceDiscrepancy) || this.distinctBuyingPrices.length > 1
    );
  }

  get hasAnyDiscrepancy(): boolean {
    return this.hasSellingDiscrepancy || this.hasBuyingDiscrepancy;
  }

  get modalTitle(): string {
    if (this.mode === 'group-bulk') {
      return this.hasAnyDiscrepancy
        ? 'تأكيد توحيد سعر البيع للمجموعة'
        : 'تعديل سعر البيع الموحّد للمجموعة';
    }
    if (this.mode === 'price-reset') {
      return 'استعادة السعر العام لمجموعة موحّدة السعر';
    }
    return this.hasAnyDiscrepancy
      ? 'تنبيه اختلاف أسعار مجموعة موحّدة'
      : 'توحيد سعر البيع لمجموعة المنتجات';
  }

  get primaryButtonLabel(): string {
    if (this.isSubmitting) {
      return 'جاري التنفيذ...';
    }
    if (this.mode === 'group-bulk') {
      return 'تأكيد وتطبيق السعر على جميع منتجات المجموعة';
    }
    if (this.mode === 'price-reset') {
      return 'استعادة السعر العام لجميع منتجات المجموعة';
    }
    return this.hasSellingDiscrepancy
      ? 'تأكيد وتوحيد سعر البيع لجميع منتجات المجموعة'
      : 'نعم، تحديث جميع منتجات المجموعة';
  }

  get singleButtonLabel(): string {
    if (this.mode === 'price-reset') {
      return 'استعادة السعر العام لهذا المنتج فقط';
    }
    return 'لا، تحديث هذا المنتج فقط';
  }

  get showSingleOption(): boolean {
    return this.mode !== 'group-bulk';
  }
}
