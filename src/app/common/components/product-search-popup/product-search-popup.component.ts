// 1. Imports and dependencies
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  NgZone,
  OnChanges,
  OnDestroy,
  Output,
  SimpleChanges,
  ViewChild,
  ViewEncapsulation,
  inject
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CatalogProduct } from '../../../products/product.models';
import {
  ProductSearchFilters,
  ProductSearchService,
  StockFilter
} from '../../../products/service/product-search.service';
import { getStockLevel } from '../../utils/stock.utils';

const PRICE_FORMATTER = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2
});

// 2. Component configuration
@Component({
  selector: 'app-product-search-popup',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './product-search-popup.component.html',
  styleUrl: './product-search-popup.component.css',
  encapsulation: ViewEncapsulation.Emulated,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class ProductSearchPopupComponent implements OnChanges, OnDestroy {
  // 3. State and properties
  private readonly searchService = inject(ProductSearchService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);

  readonly rowHeight = 38;
  private readonly headerHeight = 34;
  private readonly viewportFallbackHeight = 320;
  private readonly overscanRows = 6;

  @Input() isOpen = false;
  @Input() loading = false;
  @Input() initialQuery = '';
  @Input() title = 'بحث عن منتج';
  @Input() showAdvancedFilters = true;

  private _products: CatalogProduct[] = [];
  @Input()
  set products(value: CatalogProduct[]) {
    this._products = value ?? [];
    if (this._products.length > 0) {
      this.searchService.warmIndex(this._products);
    }
  }
  get products(): CatalogProduct[] {
    return this._products;
  }

  @Output() productSelected = new EventEmitter<CatalogProduct>();
  @Output() closed = new EventEmitter<void>();

  @ViewChild('popupSearchInput') popupSearchInput?: ElementRef<HTMLInputElement>;

  private resultsBodyEl: HTMLElement | null = null;
  private focusTimerId: ReturnType<typeof setTimeout> | null = null;

  @ViewChild('resultsBody')
  set resultsBody(ref: ElementRef<HTMLElement> | undefined) {
    const nextEl = ref?.nativeElement ?? null;
    if (this.resultsBodyEl === nextEl) {
      return;
    }

    this.detachScrollListener();
    this.resultsBodyEl = nextEl;

    if (nextEl) {
      this.ngZone.runOutsideAngular(() => {
        nextEl.addEventListener('scroll', this.onResultsScroll, { passive: true });
      });
    }
  }

  query = '';
  advancedOpen = false;
  advName = '';
  advCode = '';
  advPriceMin: number | null = null;
  advPriceMax: number | null = null;
  advStockStatus: StockFilter = 'all';

  filteredProducts: CatalogProduct[] = [];
  visibleProducts: CatalogProduct[] = [];
  visibleStartIndex = 0;
  visibleEndIndex = 0;
  topSpacerHeight = 0;
  bottomSpacerHeight = 0;
  highlightedIndex = 0;

  // 4. Initialization
  ngOnChanges(changes: SimpleChanges): void {
    if (changes['isOpen'] && !this.isOpen) {
      this.clearPendingFocus();
      this.detachScrollListener();
      return;
    }

    if (!this.isOpen) {
      return;
    }

    let shouldFilter = false;
    let resetScroll = false;

    if (changes['isOpen'] && this.isOpen) {
      this.query = this.initialQuery;
      this.highlightedIndex = 0;
      shouldFilter = true;
      resetScroll = true;
      this.scheduleInputFocus();
    } else {
      if (changes['initialQuery']) {
        this.query = this.initialQuery;
        shouldFilter = true;
        resetScroll = true;
      }
      if (changes['products']) {
        shouldFilter = true;
      }
    }

    if (shouldFilter) {
      this.applyFilter(resetScroll);
    }
  }

  ngOnDestroy(): void {
    this.clearPendingFocus();
    this.detachScrollListener();
  }

  // 5. Event handlers
  onQueryChange(): void {
    this.applyFilter(true);
  }

  clearQuery(): void {
    this.query = '';
    this.applyFilter(true);
    this.popupSearchInput?.nativeElement?.focus();
  }

  clearAdvancedFilters(): void {
    this.advName = '';
    this.advCode = '';
    this.advPriceMin = null;
    this.advPriceMax = null;
    this.advStockStatus = 'all';
    this.applyFilter(true);
  }

  toggleAdvanced(): void {
    this.advancedOpen = !this.advancedOpen;
  }

  onRowDoubleClick(product: CatalogProduct, event: MouseEvent): void {
    event.preventDefault();
    this.selectProduct(product);
  }

  @HostListener('document:keydown', ['$event'])
  onDocumentKeyDown(event: KeyboardEvent): void {
    if (!this.isOpen) {
      return;
    }

    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        this.close();
        break;
      case 'ArrowDown':
        event.preventDefault();
        this.moveHighlight(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.moveHighlight(-1);
        break;
      case 'Enter':
        if (this.highlightedIndex >= 0 && this.filteredProducts[this.highlightedIndex]) {
          event.preventDefault();
          event.stopPropagation();
          this.selectProduct(this.filteredProducts[this.highlightedIndex]);
        }
        break;
    }
  }

  // 6. Business operations
  applyFilter(resetScroll = true): void {
    const filters: ProductSearchFilters = {
      query: this.query,
      name: this.advName,
      code: this.advCode,
      priceMin: this.advPriceMin,
      priceMax: this.advPriceMax,
      stockStatus: this.advStockStatus
    };

    this.filteredProducts = this.searchService.filterProducts(this.products, filters);
    this.highlightedIndex = this.filteredProducts.length > 0 ? 0 : -1;

    if (resetScroll && this.resultsBodyEl) {
      this.resultsBodyEl.scrollTop = 0;
    }

    const scrollTop = resetScroll ? 0 : (this.resultsBodyEl?.scrollTop ?? 0);
    const viewportHeight = this.resultsBodyEl?.clientHeight || this.viewportFallbackHeight;
    this.computeVisibleWindow(scrollTop, viewportHeight, true);
    this.cdr.markForCheck();
  }

  selectProduct(product: CatalogProduct): void {
    this.productSelected.emit(product);
    this.close();
  }

  close(): void {
    this.closed.emit();
  }

  // 7. Helper methods
  isHighlighted(index: number): boolean {
    return index === this.highlightedIndex;
  }

  formatPrice(price: number | null | undefined): string {
    return PRICE_FORMATTER.format(Number(price) || 0);
  }

  getDisplayBarcode(product: CatalogProduct): string {
    return product.primaryBarcode || product.barcodes[0] || product.code || '-';
  }

  getAliasCount(product: CatalogProduct): number {
    return Math.max(0, (product.barcodes?.length ?? 0) - 1);
  }

  getBarcodesTooltip(product: CatalogProduct): string {
    if (!product.barcodes || product.barcodes.length === 0) {
      return this.getDisplayBarcode(product);
    }
    return product.barcodes.join(' | ');
  }

  getStockClass(quantity: number): string {
    const level = getStockLevel(quantity);
    if (level === 'outofstock') {
      return 'out-stock';
    }
    if (level === 'critical' || level === 'low') {
      return 'low-stock';
    }
    return '';
  }

  private moveHighlight(delta: number): void {
    if (this.filteredProducts.length === 0) {
      return;
    }
    this.highlightedIndex =
      (this.highlightedIndex + delta + this.filteredProducts.length) % this.filteredProducts.length;
    this.scrollHighlightedIntoView();
    this.cdr.markForCheck();
  }

  private scrollHighlightedIntoView(): void {
    const container = this.resultsBodyEl;
    if (!container || this.highlightedIndex < 0) {
      return;
    }

    const viewportHeight = container.clientHeight || this.viewportFallbackHeight;
    const bodyViewportHeight = Math.max(this.rowHeight, viewportHeight - this.headerHeight);
    const rowTop = this.highlightedIndex * this.rowHeight;
    const rowBottom = rowTop + this.rowHeight;
    const visibleTop = container.scrollTop;
    const visibleBottom = visibleTop + bodyViewportHeight;

    let nextScrollTop = container.scrollTop;
    if (rowTop < visibleTop) {
      nextScrollTop = rowTop;
      container.scrollTop = nextScrollTop;
    } else if (rowBottom > visibleBottom) {
      nextScrollTop = rowBottom - bodyViewportHeight;
      container.scrollTop = nextScrollTop;
    }

    this.computeVisibleWindow(nextScrollTop, viewportHeight);
  }

  private readonly onResultsScroll = (): void => {
    const container = this.resultsBodyEl;
    if (!container) {
      return;
    }

    const changed = this.computeVisibleWindow(
      container.scrollTop,
      container.clientHeight || this.viewportFallbackHeight
    );
    if (changed) {
      this.cdr.detectChanges();
    }
  };

  private computeVisibleWindow(scrollTop: number, viewportHeight: number, force = false): boolean {
    const total = this.filteredProducts.length;
    if (total === 0) {
      const hadItems =
        this.visibleProducts.length > 0 || this.topSpacerHeight !== 0 || this.bottomSpacerHeight !== 0;
      this.visibleStartIndex = 0;
      this.visibleEndIndex = 0;
      this.visibleProducts = [];
      this.topSpacerHeight = 0;
      this.bottomSpacerHeight = 0;
      return force || hadItems;
    }

    const bodyViewportHeight = Math.max(this.rowHeight, viewportHeight - this.headerHeight);
    const rawStart = Math.floor(Math.max(0, scrollTop) / this.rowHeight);
    const visibleRowCount = Math.ceil(bodyViewportHeight / this.rowHeight);

    const start = Math.max(0, rawStart - this.overscanRows);
    const end = Math.min(total, rawStart + visibleRowCount + this.overscanRows);

    if (!force && start === this.visibleStartIndex && end === this.visibleEndIndex) {
      return false;
    }

    this.visibleStartIndex = start;
    this.visibleEndIndex = end;
    this.visibleProducts = this.filteredProducts.slice(start, end);
    this.topSpacerHeight = start * this.rowHeight;
    this.bottomSpacerHeight = (total - end) * this.rowHeight;
    return true;
  }

  private scheduleInputFocus(): void {
    this.clearPendingFocus();
    this.ngZone.runOutsideAngular(() => {
      this.focusTimerId = setTimeout(() => {
        this.focusTimerId = null;
        const input = this.popupSearchInput?.nativeElement;
        if (input) {
          input.focus();
          input.select();
        }
      }, 0);
    });
  }

  private clearPendingFocus(): void {
    if (this.focusTimerId !== null) {
      clearTimeout(this.focusTimerId);
      this.focusTimerId = null;
    }
  }

  private detachScrollListener(): void {
    if (this.resultsBodyEl) {
      this.resultsBodyEl.removeEventListener('scroll', this.onResultsScroll);
      this.resultsBodyEl = null;
    }
  }
}
