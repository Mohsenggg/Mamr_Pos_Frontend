// 1. Imports and dependencies
import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  ViewEncapsulation,
  inject
} from '@angular/core';
import {
  calculateProfitAmount,
  calculateProfitPercentage,
  isSellingBelowBuying
} from '../../../products/pricing.utils';
import { CatalogProduct } from '../../../products/product.models';
import { NotificationService } from '../../service/notification.service';
import { getStockBadgeClass, getStockLabel } from '../../utils/stock.utils';

// 2. Component configuration
@Component({
  selector: 'app-product-list-table',
  standalone: true,
  imports: [DecimalPipe],
  templateUrl: './product-list-table.component.html',
  styleUrl: './product-list-table.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class ProductListTableComponent {
  // 3. State and properties
  private readonly notificationService = inject(NotificationService);

  @Input() products: readonly CatalogProduct[] = [];
  @Input() isAdmin = false;
  @Input() isLoading = false;
  @Input() highlightedProductId: string | null = null;
  @Input() showCheckbox = false;
  @Input() showMoveAction = false;
  @Input() selectedIds: readonly string[] = [];
  @Input() compact = false;

  @Output() editProduct = new EventEmitter<CatalogProduct>();
  @Output() adjustStock = new EventEmitter<CatalogProduct>();
  @Output() moveProduct = new EventEmitter<CatalogProduct>();
  @Output() deleteProduct = new EventEmitter<CatalogProduct>();
  @Output() toggleSelect = new EventEmitter<string>();

  readonly skeletonRows = [1, 2, 3, 4, 5, 6];

  // 4. Initialization

  // 5. Event handlers
  onEdit(product: CatalogProduct, event?: Event): void {
    event?.stopPropagation();
    this.editProduct.emit(product);
  }

  onAdjustStock(product: CatalogProduct, event: Event): void {
    event.stopPropagation();
    this.adjustStock.emit(product);
  }

  onMove(product: CatalogProduct, event: Event): void {
    event.stopPropagation();
    this.moveProduct.emit(product);
  }

  onDelete(product: CatalogProduct, event: Event): void {
    event.stopPropagation();
    this.deleteProduct.emit(product);
  }

  onToggleSelection(productId: string, event: Event): void {
    event.stopPropagation();
    this.toggleSelect.emit(productId);
  }

  onCopyBarcode(barcode: string | null, event: Event): void {
    event.stopPropagation();
    if (!barcode) {
      return;
    }
    this.copyText(barcode, `تم نسخ الباركود: ${barcode}`);
  }

  onCopyAllBarcodes(product: CatalogProduct, event: Event): void {
    event.stopPropagation();
    const list = this.getAllBarcodes(product);
    if (list.length === 0) {
      return;
    }
    this.copyText(list.join(', '), `تم نسخ جميع الباركودات (${list.length})`);
  }

  // 6. Business operations
  private copyText(text: string, successMessage: string): void {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(text)
        .then(() => this.notificationService.info(successMessage, 2200))
        .catch(() => this.fallbackCopyText(text, successMessage));
      return;
    }
    this.fallbackCopyText(text, successMessage);
  }

  private fallbackCopyText(text: string, successMessage: string): void {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand('copy');
      document.body.removeChild(textarea);
      this.notificationService.info(successMessage, 2200);
    } catch {
      this.notificationService.warning('تعذر نسخ الباركود إلى الحافظة');
    }
  }

  // 7. Helper methods
  isSelected(productId: string): boolean {
    return this.selectedIds.includes(productId);
  }

  getAllBarcodes(product: CatalogProduct): string[] {
    if (product.barcodes.length > 0) {
      return product.barcodes;
    }
    return product.primaryBarcode ? [product.primaryBarcode] : [];
  }

  getAliasCount(product: CatalogProduct): number {
    return Math.max(0, this.getAllBarcodes(product).length - 1);
  }

  getBarcodesTooltip(product: CatalogProduct): string {
    const all = this.getAllBarcodes(product);
    if (all.length === 0) {
      return '';
    }
    return `الباركودات النشطة (${all.length}):\n${all.join('\n')}\nاضغط للنسخ`;
  }

  getProfitAmount(product: CatalogProduct): number {
    return calculateProfitAmount(product.applicableBuyingPrice, product.effectiveSellingPrice);
  }

  getProfitPercentage(product: CatalogProduct): number | null {
    return calculateProfitPercentage(product.applicableBuyingPrice, product.effectiveSellingPrice);
  }

  isLoss(product: CatalogProduct): boolean {
    return isSellingBelowBuying(product.applicableBuyingPrice, product.effectiveSellingPrice);
  }

  getStockLabel(quantity: number): string {
    return getStockLabel(quantity);
  }

  getStockBadgeClass(quantity: number): string {
    return getStockBadgeClass(quantity);
  }

  formatQuantity(quantity: number): string {
    if (!Number.isFinite(quantity)) {
      return '0';
    }
    return Number.isInteger(quantity)
      ? String(quantity)
      : Number(quantity.toFixed(3)).toString();
  }
}
