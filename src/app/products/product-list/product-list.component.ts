// 1. Imports and dependencies
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  ViewChild,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../auth/service/auth.service';
import { ProductListTableComponent } from '../../common/components/product-list-table/product-list-table.component';
import { SidebarComponent } from '../../common/components/sidebar/sidebar.component';
import { StockAdjustmentDialogComponent } from '../../common/components/stock-adjustment-dialog/stock-adjustment-dialog.component';
import { ConfirmService } from '../../common/service/confirm.service';
import { NotificationService } from '../../common/service/notification.service';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import { StockLevel, getStockLevel } from '../../common/utils/stock.utils';
import { CatalogProduct, StockBalanceResponseDto } from '../product.models';
import { ProductApiService } from '../service/product-api.service';
import { ProductCatalogStore } from '../service/product-catalog.store';
import {
  HierarchyFilterOption,
  ProductHierarchyStore
} from '../service/product-hierarchy.store';
import { ProductSearchService } from '../service/product-search.service';

type DropdownKey = 'category' | 'brand' | 'group';
type StockStatusFilter = 'all' | StockLevel;
type CustomPriceFilter = 'all' | 'custom' | 'inherited';

const PAGE_SIZE = 50;

// 2. Component configuration
@Component({
  selector: 'app-product-list',
  standalone: true,
  imports: [
    RouterLink,
    SidebarComponent,
    ProductListTableComponent,
    StockAdjustmentDialogComponent
  ],
  templateUrl: './product-list.component.html',
  styleUrl: './product-list.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class ProductListComponent implements OnInit {
  // 3. State and properties
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly hierarchyStore = inject(ProductHierarchyStore);
  private readonly searchService = inject(ProductSearchService);
  private readonly productApi = inject(ProductApiService);
  private readonly authService = inject(AuthService);
  private readonly confirmService = inject(ConfirmService);
  private readonly notificationService = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('tableScrollArea') tableScrollArea?: ElementRef<HTMLElement>;

  readonly sidebarExpanded = signal(false);
  readonly activeDropdown = signal<DropdownKey | null>(null);
  readonly showAdvancedFilters = signal(false);

  // Dual search state
  readonly searchName = signal('');
  readonly searchBarcode = signal('');
  readonly barcodeMatchMode = signal<'contains' | 'exact'>('contains');
  readonly barcodeNotFoundQuery = signal('');
  readonly highlightedProductId = signal<string | null>(null);

  // Cascading hierarchy filter selections (UUID strings)
  readonly selectedCategoryIds = signal<string[]>([]);
  readonly selectedBrandIds = signal<string[]>([]);
  readonly selectedGroupIds = signal<string[]>([]);

  // Collapsible advanced filter state
  readonly sellingPriceMin = signal<number | null>(null);
  readonly sellingPriceMax = signal<number | null>(null);
  readonly stockMin = signal<number | null>(null);
  readonly stockMax = signal<number | null>(null);
  readonly stockStatusFilter = signal<StockStatusFilter>('all');
  readonly customPriceFilter = signal<CustomPriceFilter>('all');

  // Pagination & dialogs
  readonly currentPage = signal(1);
  readonly pageSize = PAGE_SIZE;
  readonly stockDialogProduct = signal<CatalogProduct | null>(null);
  readonly isStockDialogOpen = computed(() => this.stockDialogProduct() !== null);
  readonly isDeletingId = signal<string | null>(null);

  // Store & Auth derived signals
  readonly isAdmin = this.authService.isAdmin;
  readonly isLoading = computed(
    () => this.catalogStore.isLoading() || this.hierarchyStore.isLoading()
  );
  readonly totalCatalogCount = this.catalogStore.totalCount;

  // Cascading hierarchy options
  readonly categoryOptions = computed<HierarchyFilterOption[]>(() =>
    this.hierarchyStore.getCategoryOptions()
  );
  readonly brandOptions = computed<HierarchyFilterOption[]>(() =>
    this.hierarchyStore.getBrandsForCategories(this.selectedCategoryIds())
  );
  readonly groupOptions = computed<HierarchyFilterOption[]>(() =>
    this.hierarchyStore.getGroupsForSelection(
      this.selectedCategoryIds(),
      this.selectedBrandIds()
    )
  );

  // Filtered product list
  readonly filteredProducts = computed<CatalogProduct[]>(() => {
    const allProducts = this.catalogStore.products();
    const nameTerm = this.searchName().trim().toLowerCase();
    const barcodeTerm = this.searchBarcode().trim().toLowerCase();
    const matchMode = this.barcodeMatchMode();

    const selectedCats = this.selectedCategoryIds();
    const selectedBrs = this.selectedBrandIds();
    const selectedGrps = this.selectedGroupIds();

    const priceMin = this.sellingPriceMin();
    const priceMax = this.sellingPriceMax();
    const qtyMin = this.stockMin();
    const qtyMax = this.stockMax();
    const stockFilter = this.stockStatusFilter();
    const priceType = this.customPriceFilter();

    return allProducts.filter((product) => {
      if (nameTerm && !product.name.toLowerCase().includes(nameTerm)) {
        return false;
      }

      if (barcodeTerm && !this.matchesBarcodeFilter(product, barcodeTerm, matchMode)) {
        return false;
      }

      if (selectedCats.length > 0) {
        const resolvedCatId =
          product.categoryId ?? this.hierarchyStore.getCategoryIdForGroup(product.productGroupId);
        if (!resolvedCatId || !selectedCats.includes(resolvedCatId)) {
          return false;
        }
      }

      if (selectedBrs.length > 0) {
        const resolvedBrandId = this.hierarchyStore.getBrandIdForGroup(product.productGroupId);
        if (!resolvedBrandId || !selectedBrs.includes(resolvedBrandId)) {
          return false;
        }
      }

      if (selectedGrps.length > 0) {
        if (!product.productGroupId || !selectedGrps.includes(product.productGroupId)) {
          return false;
        }
      }

      if (priceMin !== null && product.effectiveSellingPrice < priceMin) {
        return false;
      }
      if (priceMax !== null && product.effectiveSellingPrice > priceMax) {
        return false;
      }

      if (qtyMin !== null && product.stockQuantity < qtyMin) {
        return false;
      }
      if (qtyMax !== null && product.stockQuantity > qtyMax) {
        return false;
      }

      if (stockFilter !== 'all') {
        if (product.type === 'service') {
          return false;
        }
        if (getStockLevel(product.stockQuantity) !== stockFilter) {
          return false;
        }
      }

      if (priceType === 'custom' && !product.isCustomPrice) {
        return false;
      }
      if (priceType === 'inherited' && product.isCustomPrice) {
        return false;
      }

      return true;
    });
  });

  readonly filteredCount = computed(() => this.filteredProducts().length);
  readonly totalPages = computed(() => Math.max(1, Math.ceil(this.filteredCount() / this.pageSize)));

  readonly pagedProducts = computed<CatalogProduct[]>(() => {
    const safePage = Math.min(this.currentPage(), this.totalPages());
    const start = (safePage - 1) * this.pageSize;
    return this.filteredProducts().slice(start, start + this.pageSize);
  });

  readonly pageRangeStart = computed(() =>
    this.filteredCount() === 0 ? 0 : (Math.min(this.currentPage(), this.totalPages()) - 1) * this.pageSize + 1
  );

  readonly pageRangeEnd = computed(() =>
    Math.min(Math.min(this.currentPage(), this.totalPages()) * this.pageSize, this.filteredCount())
  );

  readonly advancedFilterCount = computed(() => {
    let count = 0;
    if (this.sellingPriceMin() !== null || this.sellingPriceMax() !== null) count++;
    if (this.stockMin() !== null || this.stockMax() !== null) count++;
    if (this.stockStatusFilter() !== 'all') count++;
    if (this.customPriceFilter() !== 'all') count++;
    return count;
  });

  readonly activeFilterCount = computed(() => {
    let count = this.advancedFilterCount();
    if (this.searchName().trim()) count++;
    if (this.searchBarcode().trim()) count++;
    if (this.selectedCategoryIds().length > 0) count++;
    if (this.selectedBrandIds().length > 0) count++;
    if (this.selectedGroupIds().length > 0) count++;
    return count;
  });

  readonly hasActiveFilters = computed(() => this.activeFilterCount() > 0);

  readonly pageNumbers = computed<number[]>(() => {
    const total = this.totalPages();
    const current = Math.min(this.currentPage(), total);
    if (total <= 7) {
      return Array.from({ length: total }, (_, idx) => idx + 1);
    }

    const pages: number[] = [1];
    if (current > 3) {
      pages.push(-1);
    }
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    for (let i = start; i <= end; i++) {
      pages.push(i);
    }
    if (current < total - 2) {
      pages.push(-1);
    }
    pages.push(total);
    return pages;
  });

  // 4. Initialization
  ngOnInit(): void {
    this.loadData(false);
  }

  // 5. Event handlers
  @HostListener('document:click')
  onDocumentClick(): void {
    this.activeDropdown.set(null);
  }

  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.activeDropdown() !== null) {
      this.activeDropdown.set(null);
    }
  }

  onToggleSidebar(): void {
    this.sidebarExpanded.update((open) => !open);
  }

  onRefresh(): void {
    this.loadData(true);
  }

  onSearchNameInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchName.set(value);
    this.highlightedProductId.set(null);
    this.resetPageAndScroll();
  }

  onClearSearchName(): void {
    this.searchName.set('');
    this.highlightedProductId.set(null);
    this.resetPageAndScroll();
  }

  onSearchBarcodeInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.searchBarcode.set(value);
    this.barcodeMatchMode.set('contains');
    this.barcodeNotFoundQuery.set('');
    this.highlightedProductId.set(null);
    this.resetPageAndScroll();
  }

  onClearSearchBarcode(): void {
    this.searchBarcode.set('');
    this.barcodeMatchMode.set('contains');
    this.barcodeNotFoundQuery.set('');
    this.highlightedProductId.set(null);
    this.resetPageAndScroll();
  }

  onBarcodeKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.onExecuteSearch();
    }
  }

  onNameKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.onExecuteSearch();
    }
  }

  onExecuteSearch(): void {
    this.resetPageAndScroll();
    const barcodeTerm = this.searchBarcode().trim();

    if (!barcodeTerm) {
      this.barcodeMatchMode.set('contains');
      this.barcodeNotFoundQuery.set('');
      this.highlightedProductId.set(null);
      return;
    }

    this.barcodeMatchMode.set('exact');
    const exactMatch = this.searchService.findExactByCode(
      this.catalogStore.products(),
      barcodeTerm
    );

    if (exactMatch) {
      this.barcodeNotFoundQuery.set('');
      this.highlightedProductId.set(exactMatch.id);
    } else {
      this.highlightedProductId.set(null);
      this.barcodeNotFoundQuery.set(barcodeTerm);
      this.notificationService.warning(`الباركود غير موجود: ${barcodeTerm}`);
    }
  }

  onDismissNotFoundBanner(): void {
    this.barcodeNotFoundQuery.set('');
    if (this.barcodeMatchMode() === 'exact') {
      this.barcodeMatchMode.set('contains');
    }
  }

  onToggleDropdown(key: DropdownKey, event: Event): void {
    event.stopPropagation();
    this.activeDropdown.update((current) => (current === key ? null : key));
  }

  onToggleCategory(categoryId: string): void {
    this.selectedCategoryIds.update((current) => this.toggleId(current, categoryId));
    this.pruneDependentSelections();
    this.resetPageAndScroll();
  }

  onToggleBrand(brandId: string): void {
    this.selectedBrandIds.update((current) => this.toggleId(current, brandId));
    this.pruneGroupSelection();
    this.resetPageAndScroll();
  }

  onToggleGroup(groupId: string): void {
    this.selectedGroupIds.update((current) => this.toggleId(current, groupId));
    this.resetPageAndScroll();
  }

  onToggleAdvancedFilters(): void {
    this.showAdvancedFilters.update((open) => !open);
  }

  onNumberFilterInput(
    target: 'sellingMin' | 'sellingMax' | 'stockMin' | 'stockMax',
    event: Event
  ): void {
    const raw = (event.target as HTMLInputElement).value.trim();
    const parsed = raw === '' ? null : Number(raw);
    const safeValue = parsed !== null && Number.isFinite(parsed) ? parsed : null;

    switch (target) {
      case 'sellingMin':
        this.sellingPriceMin.set(safeValue);
        break;
      case 'sellingMax':
        this.sellingPriceMax.set(safeValue);
        break;
      case 'stockMin':
        this.stockMin.set(safeValue);
        break;
      case 'stockMax':
        this.stockMax.set(safeValue);
        break;
    }
    this.resetPageAndScroll();
  }

  onStockStatusChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as StockStatusFilter;
    this.stockStatusFilter.set(value);
    this.resetPageAndScroll();
  }

  onCustomPriceFilterChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as CustomPriceFilter;
    this.customPriceFilter.set(value);
    this.resetPageAndScroll();
  }

  onClearAdvancedFilters(): void {
    this.sellingPriceMin.set(null);
    this.sellingPriceMax.set(null);
    this.stockMin.set(null);
    this.stockMax.set(null);
    this.stockStatusFilter.set('all');
    this.customPriceFilter.set('all');
    this.resetPageAndScroll();
  }

  onClearAllFilters(): void {
    this.searchName.set('');
    this.searchBarcode.set('');
    this.barcodeMatchMode.set('contains');
    this.barcodeNotFoundQuery.set('');
    this.highlightedProductId.set(null);
    this.selectedCategoryIds.set([]);
    this.selectedBrandIds.set([]);
    this.selectedGroupIds.set([]);
    this.onClearAdvancedFilters();
  }

  onEditProduct(product: CatalogProduct): void {
    void this.router.navigate(['/pos/product/manage', product.id]);
  }

  onOpenStockDialog(product: CatalogProduct): void {
    if (!this.isAdmin() || product.type === 'service') {
      return;
    }
    this.stockDialogProduct.set(product);
  }

  onCloseStockDialog(): void {
    this.stockDialogProduct.set(null);
  }

  onStockAdjusted(_balance: StockBalanceResponseDto): void {
    this.stockDialogProduct.set(null);
  }

  onDeleteProduct(product: CatalogProduct): void {
    void this.confirmAndDeleteProduct(product);
  }

  onGoToPage(page: number): void {
    if (page < 1 || page > this.totalPages()) {
      return;
    }
    this.currentPage.set(page);
    this.scrollTableToTop();
  }

  // 6. Business operations
  private loadData(forceRefresh: boolean): void {
    this.catalogStore
      .loadCatalog(forceRefresh)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (products) => {
          this.searchService.warmIndex(products);
        },
        error: (err) => {
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر تحميل قائمة المنتجات')
          );
        }
      });

    this.hierarchyStore
      .loadHierarchy(forceRefresh)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (err) => {
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر تحميل هيكل التصنيفات')
          );
        }
      });
  }

  private async confirmAndDeleteProduct(product: CatalogProduct): Promise<void> {
    if (this.isDeletingId() === product.id) {
      return;
    }

    const confirmed = await this.confirmService.confirm({
      title: 'تأكيد حذف المنتج',
      message: `هل أنت متأكد من حذف المنتج "${product.name}"؟ سيتم إزالته من قائمة المنتجات النشطة.`,
      confirmText: 'حذف المنتج',
      cancelText: 'إلغاء',
      variant: 'danger'
    });

    if (!confirmed) {
      return;
    }

    this.isDeletingId.set(product.id);
    this.productApi
      .deleteProduct(product.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isDeletingId.set(null);
          this.catalogStore.removeProduct(product.id);
          this.hierarchyStore.invalidate();
          if (this.highlightedProductId() === product.id) {
            this.highlightedProductId.set(null);
          }
          if (this.currentPage() > this.totalPages()) {
            this.currentPage.set(this.totalPages());
          }
          this.notificationService.success(`تم حذف المنتج "${product.name}" بنجاح`);
        },
        error: (err) => {
          this.isDeletingId.set(null);
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر حذف المنتج')
          );
        }
      });
  }

  // 7. Helper methods
  isCategorySelected(id: string): boolean {
    return this.selectedCategoryIds().includes(id);
  }

  isBrandSelected(id: string): boolean {
    return this.selectedBrandIds().includes(id);
  }

  isGroupSelected(id: string): boolean {
    return this.selectedGroupIds().includes(id);
  }

  getCategoriesLabel(): string {
    const selected = this.selectedCategoryIds();
    if (selected.length === 0) return 'الأقسام (الكل)';
    if (selected.length === 1) {
      return this.categoryOptions().find((c) => c.id === selected[0])?.name ?? 'قسم محدد';
    }
    return `الأقسام (${selected.length})`;
  }

  getBrandsLabel(): string {
    const selected = this.selectedBrandIds();
    if (selected.length === 0) return 'الشركات (الكل)';
    if (selected.length === 1) {
      return this.brandOptions().find((b) => b.id === selected[0])?.name ?? 'شركة محددة';
    }
    return `الشركات (${selected.length})`;
  }

  getGroupsLabel(): string {
    const selected = this.selectedGroupIds();
    if (selected.length === 0) return 'المجموعات (الكل)';
    if (selected.length === 1) {
      return this.groupOptions().find((g) => g.id === selected[0])?.name ?? 'مجموعة محددة';
    }
    return `المجموعات (${selected.length})`;
  }

  private matchesBarcodeFilter(
    product: CatalogProduct,
    termLower: string,
    mode: 'contains' | 'exact'
  ): boolean {
    const candidates: string[] = [];
    if (product.primaryBarcode) {
      candidates.push(product.primaryBarcode.trim().toLowerCase());
    }
    for (const barcode of product.barcodes) {
      const normalized = barcode.trim().toLowerCase();
      if (normalized) {
        candidates.push(normalized);
      }
    }
    if (product.code) {
      candidates.push(product.code.trim().toLowerCase());
    }

    if (mode === 'exact') {
      return candidates.some((candidate) => candidate === termLower);
    }
    return candidates.some((candidate) => candidate.includes(termLower));
  }

  private pruneDependentSelections(): void {
    const validBrandIds = new Set(this.brandOptions().map((b) => b.id));
    this.selectedBrandIds.update((ids) => ids.filter((id) => validBrandIds.has(id)));
    this.pruneGroupSelection();
  }

  private pruneGroupSelection(): void {
    const validGroupIds = new Set(this.groupOptions().map((g) => g.id));
    this.selectedGroupIds.update((ids) => ids.filter((id) => validGroupIds.has(id)));
  }

  private toggleId(list: readonly string[], id: string): string[] {
    return list.includes(id) ? list.filter((item) => item !== id) : [...list, id];
  }

  private resetPageAndScroll(): void {
    this.currentPage.set(1);
    this.scrollTableToTop();
  }

  private scrollTableToTop(): void {
    if (this.tableScrollArea?.nativeElement) {
      this.tableScrollArea.nativeElement.scrollTop = 0;
    }
  }
}
