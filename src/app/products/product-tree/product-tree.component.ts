// 1. Imports and dependencies
import { DecimalPipe } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  ViewChild,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../auth/service/auth.service';
import { ProductListTableComponent } from '../../common/components/product-list-table/product-list-table.component';
import { SidebarComponent } from '../../common/components/sidebar/sidebar.component';
import { StockAdjustmentDialogComponent } from '../../common/components/stock-adjustment-dialog/stock-adjustment-dialog.component';
import {
  UnifiedPriceDecision,
  UnifiedPriceModalComponent
} from '../../common/components/unified-price-modal/unified-price-modal.component';
import { ConfirmService } from '../../common/service/confirm.service';
import { NotificationService } from '../../common/service/notification.service';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import {
  CatalogProduct,
  GroupPriceSummaryDto,
  StockBalanceResponseDto
} from '../product.models';
import { ProductApiService } from '../service/product-api.service';
import { ProductCatalogStore } from '../service/product-catalog.store';
import { ProductHierarchyStore } from '../service/product-hierarchy.store';
import { ProductSearchService } from '../service/product-search.service';
import {
  ProductTreeUiStateService,
  TreeNodeKind
} from '../service/product-tree-ui-state.service';

interface TreeGroupView {
  id: string;
  code: string | null;
  name: string;
  categoryId: string | null;
  brandId: string | null;
  isVirtual: boolean;
  isPriceUnified: boolean;
  products: CatalogProduct[];
}

interface TreeBrandView {
  id: string;
  code: string | null;
  name: string;
  categoryId: string | null;
  groups: TreeGroupView[];
  productCount: number;
}

interface TreeCategoryView {
  id: string;
  code: string | null;
  name: string;
  isVirtual: boolean;
  brands: TreeBrandView[];
  directGroups: TreeGroupView[];
  groupCount: number;
  productCount: number;
}

interface TreeStatsSummary {
  categories: number;
  brands: number;
  groups: number;
  products: number;
  stockUnits: number;
}

type CreateModalState =
  | { kind: 'category' }
  | { kind: 'brand'; categoryId: string; categoryName: string }
  | {
      kind: 'group';
      categoryId: string;
      categoryName: string;
      brandId: string | null;
      brandName: string | null;
    };

interface RenameModalState {
  kind: TreeNodeKind;
  id: string;
  currentName: string;
}

type MoveModalState =
  | {
      kind: 'brand';
      brandId: string;
      brandName: string;
      currentCategoryId: string | null;
    }
  | {
      kind: 'group';
      groupId: string;
      groupName: string;
      currentBrandId: string | null;
    }
  | {
      kind: 'product';
      productIds: string[];
      productLabel: string;
      currentGroupId: string | null;
    };

interface GroupPriceInputModalState {
  groupId: string;
  groupName: string;
  summary: GroupPriceSummaryDto;
}

interface GroupPriceConfirmState {
  groupId: string;
  groupName: string;
  summary: GroupPriceSummaryDto;
  proposedSellingPrice: number;
}

const VIRTUAL_DIRECT_PREFIX = 'virtual-direct-';
const VIRTUAL_UNASSIGNED_CAT_ID = 'virtual-unassigned-cat';
const VIRTUAL_UNASSIGNED_GROUP_ID = 'virtual-unassigned-group';
const DIRECT_BRAND_SENTINEL = '__DIRECT__';

// 2. Component configuration
@Component({
  selector: 'app-product-tree',
  standalone: true,
  imports: [
    DecimalPipe,
    RouterLink,
    SidebarComponent,
    ProductListTableComponent,
    StockAdjustmentDialogComponent,
    UnifiedPriceModalComponent
  ],
  templateUrl: './product-tree.component.html',
  styleUrl: './product-tree.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class ProductTreeComponent implements OnInit, AfterViewInit, OnDestroy {
  // 3. State and properties
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly hierarchyStore = inject(ProductHierarchyStore);
  private readonly searchService = inject(ProductSearchService);
  private readonly productApi = inject(ProductApiService);
  private readonly uiState = inject(ProductTreeUiStateService);
  private readonly authService = inject(AuthService);
  private readonly confirmService = inject(ConfirmService);
  private readonly notificationService = inject(NotificationService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('treeViewport') treeViewport?: ElementRef<HTMLDivElement>;

  readonly sidebarExpanded = signal(false);
  readonly isAdmin = this.authService.isAdmin;
  readonly isEditMode = this.uiState.isEditMode;
  readonly searchName = this.uiState.searchName;
  readonly searchBarcode = this.uiState.searchBarcode;
  readonly barcodeMatchMode = this.uiState.barcodeMatchMode;
  readonly barcodeNotFoundQuery = signal<string>('');
  readonly highlightedProductId = signal<string | null>(null);

  readonly isLoading = computed(
    () => this.catalogStore.isLoading() || this.hierarchyStore.isLoading()
  );
  readonly loadError = signal<string | null>(null);

  // Edit mode bulk selection
  readonly selectedProductIds = signal<Set<string>>(new Set());
  readonly selectedProductIdsArray = computed(() => Array.from(this.selectedProductIds()));
  readonly selectedProductsCount = computed(() => this.selectedProductIds().size);

  // In-flight node mutation tracker
  readonly busyNodeKey = signal<string | null>(null);

  // Inline Create Modal state
  readonly createModal = signal<CreateModalState | null>(null);
  readonly createNameInput = signal<string>('');
  readonly createIsPriceUnified = signal<boolean>(false);
  readonly createError = signal<string | null>(null);
  readonly isCreateSubmitting = signal<boolean>(false);

  // Inline Rename Modal state
  readonly renameModal = signal<RenameModalState | null>(null);
  readonly renameInput = signal<string>('');
  readonly renameError = signal<string | null>(null);
  readonly isRenameSubmitting = signal<boolean>(false);

  // Inline Move Modal state
  readonly moveModal = signal<MoveModalState | null>(null);
  readonly moveCategoryId = signal<string>('');
  readonly moveBrandId = signal<string>('');
  readonly moveGroupId = signal<string>('');
  readonly moveError = signal<string | null>(null);
  readonly isMoveSubmitting = signal<boolean>(false);
  readonly directBrandSentinel = DIRECT_BRAND_SENTINEL;

  // Direct Group Unified Selling Price Edit (Step 1 input + Step 2 shared confirmation modal)
  readonly groupPriceInputModal = signal<GroupPriceInputModalState | null>(null);
  readonly groupPriceInputValue = signal<string>('');
  readonly groupPriceInputError = signal<string | null>(null);
  readonly groupPriceConfirm = signal<GroupPriceConfirmState | null>(null);
  readonly isGroupPriceSubmitting = signal<boolean>(false);

  // Shared Stock Adjustment dialog
  readonly stockDialogProduct = signal<CatalogProduct | null>(null);
  readonly isStockDialogOpen = computed(() => this.stockDialogProduct() !== null);

  // Full combined 4-level tree (Hierarchy skeleton + Live catalog products)
  readonly fullTree = computed<TreeCategoryView[]>(() => {
    const skeleton = this.hierarchyStore.categories();
    const products = this.catalogStore.products();

    const validGroupIds = new Set<string>();
    const validCategoryIds = new Set<string>();

    for (const cat of skeleton) {
      if (!cat.isVirtual) {
        validCategoryIds.add(cat.id);
      }
      for (const brand of cat.brands) {
        for (const group of brand.groups) {
          if (!group.isVirtual) {
            validGroupIds.add(group.id);
          }
        }
      }
      for (const group of cat.directGroups) {
        if (!group.isVirtual) {
          validGroupIds.add(group.id);
        }
      }
    }

    const productsByGroup = new Map<string, CatalogProduct[]>();
    const directProductsByCategory = new Map<string, CatalogProduct[]>();
    const unassignedProducts: CatalogProduct[] = [];

    for (const product of products) {
      if (product.productGroupId && validGroupIds.has(product.productGroupId)) {
        const list = productsByGroup.get(product.productGroupId) ?? [];
        list.push(product);
        productsByGroup.set(product.productGroupId, list);
      } else if (product.categoryId && validCategoryIds.has(product.categoryId)) {
        const list = directProductsByCategory.get(product.categoryId) ?? [];
        list.push(product);
        directProductsByCategory.set(product.categoryId, list);
      } else {
        unassignedProducts.push(product);
      }
    }

    const result: TreeCategoryView[] = [];

    for (const cat of skeleton) {
      if (cat.isVirtual) {
        continue;
      }

      const brands: TreeBrandView[] = cat.brands.map((brand) => {
        const groups: TreeGroupView[] = brand.groups
          .filter((g) => !g.isVirtual)
          .map((group) => ({
            id: group.id,
            code: group.code,
            name: group.name,
            categoryId: group.categoryId ?? cat.id,
            brandId: group.brandId ?? brand.id,
            isVirtual: false,
            isPriceUnified: group.isPriceUnified,
            products: productsByGroup.get(group.id) ?? []
          }));

        const productCount = groups.reduce((acc, g) => acc + g.products.length, 0);
        return {
          id: brand.id,
          code: brand.code,
          name: brand.name,
          categoryId: brand.categoryId ?? cat.id,
          groups,
          productCount
        };
      });

      const directGroups: TreeGroupView[] = cat.directGroups
        .filter((g) => !g.isVirtual)
        .map((group) => ({
          id: group.id,
          code: group.code,
          name: group.name,
          categoryId: group.categoryId ?? cat.id,
          brandId: null,
          isVirtual: false,
          isPriceUnified: group.isPriceUnified,
          products: productsByGroup.get(group.id) ?? []
        }));

      const directProducts = directProductsByCategory.get(cat.id) ?? [];
      if (directProducts.length > 0) {
        directGroups.push({
          id: `${VIRTUAL_DIRECT_PREFIX}${cat.id}`,
          code: cat.code ? `${cat.code}-DIRECT` : 'DIRECT',
          name: 'منتجات عامة / بدون مجموعة',
          categoryId: cat.id,
          brandId: null,
          isVirtual: true,
          isPriceUnified: false,
          products: directProducts
        });
      }

      const groupCount =
        brands.reduce((acc, b) => acc + b.groups.length, 0) + directGroups.length;
      const productCount =
        brands.reduce((acc, b) => acc + b.productCount, 0) +
        directGroups.reduce((acc, g) => acc + g.products.length, 0);

      result.push({
        id: cat.id,
        code: cat.code,
        name: cat.name,
        isVirtual: false,
        brands,
        directGroups,
        groupCount,
        productCount
      });
    }

    if (unassignedProducts.length > 0) {
      result.push({
        id: VIRTUAL_UNASSIGNED_CAT_ID,
        code: '00',
        name: 'غير مصنف / أخرى',
        isVirtual: true,
        brands: [],
        directGroups: [
          {
            id: VIRTUAL_UNASSIGNED_GROUP_ID,
            code: 'OTHER-DIRECT',
            name: 'منتجات غير مصنفة',
            categoryId: VIRTUAL_UNASSIGNED_CAT_ID,
            brandId: null,
            isVirtual: true,
            isPriceUnified: false,
            products: unassignedProducts
          }
        ],
        groupCount: 1,
        productCount: unassignedProducts.length
      });
    }

    return result;
  });

  readonly isSearchActive = computed(
    () => Boolean(this.searchName().trim() || this.searchBarcode().trim())
  );

  // Filtered 4-level tree matching Name + ALL active barcodes[]
  readonly filteredTree = computed<TreeCategoryView[]>(() => {
    const rawTree = this.fullTree();
    const nameTerm = this.searchName().trim().toLowerCase();
    const barcodeTerm = this.searchBarcode().trim().toLowerCase();
    const matchMode = this.barcodeMatchMode();

    if (!nameTerm && !barcodeTerm) {
      return rawTree;
    }

    const filtered: TreeCategoryView[] = [];

    for (const cat of rawTree) {
      const catNameMatches =
        !nameTerm ||
        cat.name.toLowerCase().includes(nameTerm) ||
        Boolean(cat.code && cat.code.toLowerCase().includes(nameTerm));

      const filteredBrands: TreeBrandView[] = [];
      for (const brand of cat.brands) {
        const brandNameMatches =
          catNameMatches ||
          brand.name.toLowerCase().includes(nameTerm) ||
          Boolean(brand.code && brand.code.toLowerCase().includes(nameTerm));

        const filteredGroups: TreeGroupView[] = [];
        for (const group of brand.groups) {
          const groupNameMatches =
            brandNameMatches ||
            group.name.toLowerCase().includes(nameTerm) ||
            Boolean(group.code && group.code.toLowerCase().includes(nameTerm));

          const matchingProducts = group.products.filter((product) => {
            const matchesName =
              !nameTerm || groupNameMatches || product.name.toLowerCase().includes(nameTerm);
            const matchesBarcode =
              !barcodeTerm || this.matchesProductBarcode(product, barcodeTerm, matchMode);
            return matchesName && matchesBarcode;
          });

          if (matchingProducts.length > 0 || (!barcodeTerm && groupNameMatches)) {
            filteredGroups.push({ ...group, products: matchingProducts });
          }
        }

        if (filteredGroups.length > 0 || (!barcodeTerm && brandNameMatches)) {
          filteredBrands.push({
            ...brand,
            groups: filteredGroups,
            productCount: filteredGroups.reduce((acc, g) => acc + g.products.length, 0)
          });
        }
      }

      const filteredDirectGroups: TreeGroupView[] = [];
      for (const group of cat.directGroups) {
        const groupNameMatches =
          catNameMatches ||
          group.name.toLowerCase().includes(nameTerm) ||
          Boolean(group.code && group.code.toLowerCase().includes(nameTerm));

        const matchingProducts = group.products.filter((product) => {
          const matchesName =
            !nameTerm || groupNameMatches || product.name.toLowerCase().includes(nameTerm);
          const matchesBarcode =
            !barcodeTerm || this.matchesProductBarcode(product, barcodeTerm, matchMode);
          return matchesName && matchesBarcode;
        });

        if (matchingProducts.length > 0 || (!barcodeTerm && groupNameMatches)) {
          filteredDirectGroups.push({ ...group, products: matchingProducts });
        }
      }

      if (
        filteredBrands.length > 0 ||
        filteredDirectGroups.length > 0 ||
        (!barcodeTerm && catNameMatches)
      ) {
        const groupCount =
          filteredBrands.reduce((acc, b) => acc + b.groups.length, 0) +
          filteredDirectGroups.length;
        const productCount =
          filteredBrands.reduce((acc, b) => acc + b.productCount, 0) +
          filteredDirectGroups.reduce((acc, g) => acc + g.products.length, 0);

        filtered.push({
          ...cat,
          brands: filteredBrands,
          directGroups: filteredDirectGroups,
          groupCount,
          productCount
        });
      }
    }

    return filtered;
  });

  readonly stats = computed<TreeStatsSummary>(() => {
    const tree = this.filteredTree();
    let brands = 0;
    let groups = 0;
    let products = 0;
    let stockUnits = 0;

    for (const cat of tree) {
      brands += cat.brands.length;
      for (const brand of cat.brands) {
        groups += brand.groups.length;
        for (const group of brand.groups) {
          products += group.products.length;
          for (const p of group.products) {
            stockUnits += p.stockQuantity;
          }
        }
      }
      groups += cat.directGroups.length;
      for (const group of cat.directGroups) {
        products += group.products.length;
        for (const p of group.products) {
          stockUnits += p.stockQuantity;
        }
      }
    }

    return {
      categories: tree.length,
      brands,
      groups,
      products,
      stockUnits: Math.round(stockUnits * 1000) / 1000
    };
  });

  // Move Modal cascading real options (always excluding virtual nodes)
  readonly realCategories = computed(() =>
    this.fullTree().filter((cat) => !cat.isVirtual)
  );

  readonly moveCategoryOptions = computed(() => {
    const modal = this.moveModal();
    const cats = this.realCategories();
    if (modal?.kind === 'brand') {
      return cats.filter((c) => c.id !== modal.currentCategoryId);
    }
    return cats;
  });

  readonly moveBrandOptions = computed(() => {
    const catId = this.moveCategoryId();
    if (!catId) {
      return [];
    }
    const cat = this.realCategories().find((c) => c.id === catId);
    if (!cat) {
      return [];
    }
    const modal = this.moveModal();
    if (modal?.kind === 'group') {
      return cat.brands.filter((b) => b.id !== modal.currentBrandId);
    }
    return cat.brands;
  });

  readonly moveHasDirectGroups = computed(() => {
    const catId = this.moveCategoryId();
    if (!catId) {
      return false;
    }
    const cat = this.realCategories().find((c) => c.id === catId);
    return Boolean(cat?.directGroups.some((g) => !g.isVirtual));
  });

  readonly moveGroupOptions = computed(() => {
    const catId = this.moveCategoryId();
    const brandId = this.moveBrandId();
    if (!catId || !brandId) {
      return [];
    }
    const cat = this.realCategories().find((c) => c.id === catId);
    if (!cat) {
      return [];
    }

    const modal = this.moveModal();
    const excludeGroupId = modal?.kind === 'product' ? modal.currentGroupId : null;

    const groups =
      brandId === DIRECT_BRAND_SENTINEL
        ? cat.directGroups.filter((g) => !g.isVirtual)
        : (cat.brands.find((b) => b.id === brandId)?.groups.filter((g) => !g.isVirtual) ?? []);

    return excludeGroupId ? groups.filter((g) => g.id !== excludeGroupId) : groups;
  });

  readonly canSubmitMove = computed(() => {
    if (this.isMoveSubmitting()) {
      return false;
    }
    const modal = this.moveModal();
    if (!modal) {
      return false;
    }
    if (modal.kind === 'brand') {
      return Boolean(this.moveCategoryId());
    }
    if (modal.kind === 'group') {
      return Boolean(this.moveBrandId());
    }
    return Boolean(this.moveGroupId());
  });

  // 4. Initialization
  ngOnInit(): void {
    this.loadData(false);
  }

  ngAfterViewInit(): void {
    this.restoreScrollPosition();
  }

  ngOnDestroy(): void {
    this.saveScrollPosition();
  }

  // 5. Event handlers
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.groupPriceConfirm() && !this.isGroupPriceSubmitting()) {
      this.groupPriceConfirm.set(null);
      return;
    }
    if (this.groupPriceInputModal() && !this.isGroupPriceSubmitting()) {
      this.closeGroupPriceInputModal();
      return;
    }
    if (this.moveModal() && !this.isMoveSubmitting()) {
      this.closeMoveModal();
      return;
    }
    if (this.renameModal() && !this.isRenameSubmitting()) {
      this.closeRenameModal();
      return;
    }
    if (this.createModal() && !this.isCreateSubmitting()) {
      this.closeCreateModal();
    }
  }

  onToggleSidebar(): void {
    this.sidebarExpanded.update((open) => !open);
  }

  onViewportScroll(): void {
    this.saveScrollPosition();
  }

  onRefresh(): void {
    this.loadData(true);
  }

  onToggleEditMode(): void {
    this.uiState.toggleEditMode();
    if (!this.isEditMode()) {
      this.selectedProductIds.set(new Set());
    }
  }

  onExpandAll(): void {
    this.uiState.expandAll(this.fullTree());
  }

  onCollapseAll(): void {
    this.uiState.collapseAll();
  }

  onToggleNode(kind: TreeNodeKind, id: string, event?: Event): void {
    event?.stopPropagation();
    this.uiState.toggleNode(kind, id);
  }

  // Search events
  onSearchNameInput(event: Event): void {
    this.searchName.set((event.target as HTMLInputElement).value);
    this.highlightedProductId.set(null);
  }

  onClearSearchName(): void {
    this.searchName.set('');
    this.highlightedProductId.set(null);
  }

  onSearchBarcodeInput(event: Event): void {
    this.searchBarcode.set((event.target as HTMLInputElement).value);
    this.barcodeMatchMode.set('contains');
    this.barcodeNotFoundQuery.set('');
    this.highlightedProductId.set(null);
  }

  onClearSearchBarcode(): void {
    this.searchBarcode.set('');
    this.barcodeMatchMode.set('contains');
    this.barcodeNotFoundQuery.set('');
    this.highlightedProductId.set(null);
  }

  onSearchKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.onExecuteSearch();
    }
  }

  onExecuteSearch(): void {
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

  onClearAllSearch(): void {
    this.uiState.clearSearch();
    this.barcodeNotFoundQuery.set('');
    this.highlightedProductId.set(null);
  }

  // Navigation to Product Management
  onCreateProduct(
    category?: TreeCategoryView,
    brand?: TreeBrandView | null,
    group?: TreeGroupView | null,
    event?: Event
  ): void {
    event?.stopPropagation();
    const queryParams: Record<string, string> = { returnTo: 'tree' };
    if (category && !category.isVirtual) {
      queryParams['categoryId'] = category.id;
    }
    if (brand) {
      queryParams['brandId'] = brand.id;
    }
    if (group && !group.isVirtual) {
      queryParams['productGroupId'] = group.id;
    }
    void this.router.navigate(['/pos/product/manage'], { queryParams });
  }

  onEditProduct(product: CatalogProduct): void {
    void this.router.navigate(['/pos/product/manage', product.id], {
      queryParams: { returnTo: 'tree' }
    });
  }

  // Stock dialog & Product Delete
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

  // Bulk selection handlers
  onToggleProductSelect(productId: string): void {
    this.selectedProductIds.update((current) => {
      const next = new Set(current);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
  }

  onClearSelection(): void {
    this.selectedProductIds.set(new Set());
  }

  // Create Modal Triggers
  onOpenCreateCategory(event?: Event): void {
    event?.stopPropagation();
    this.createNameInput.set('');
    this.createIsPriceUnified.set(false);
    this.createError.set(null);
    this.createModal.set({ kind: 'category' });
  }

  onOpenCreateBrand(category: TreeCategoryView, event: Event): void {
    event.stopPropagation();
    if (category.isVirtual) {
      return;
    }
    this.createNameInput.set('');
    this.createIsPriceUnified.set(false);
    this.createError.set(null);
    this.createModal.set({
      kind: 'brand',
      categoryId: category.id,
      categoryName: category.name
    });
  }

  onOpenCreateGroup(
    category: TreeCategoryView,
    brand: TreeBrandView | null,
    event: Event
  ): void {
    event.stopPropagation();
    if (category.isVirtual) {
      return;
    }
    this.createNameInput.set('');
    this.createIsPriceUnified.set(false);
    this.createError.set(null);
    this.createModal.set({
      kind: 'group',
      categoryId: category.id,
      categoryName: category.name,
      brandId: brand?.id ?? null,
      brandName: brand?.name ?? null
    });
  }

  closeCreateModal(): void {
    this.createModal.set(null);
    this.createError.set(null);
    this.isCreateSubmitting.set(false);
  }

  onCreateNameInput(event: Event): void {
    this.createNameInput.set((event.target as HTMLInputElement).value);
    this.createError.set(null);
  }

  onCreateUnifiedToggle(event: Event): void {
    this.createIsPriceUnified.set((event.target as HTMLInputElement).checked);
  }

  onSubmitCreate(event: Event): void {
    event.preventDefault();
    this.submitCreateNode();
  }

  // Rename Modal Triggers
  onOpenRenameNode(
    kind: TreeNodeKind,
    id: string,
    currentName: string,
    isVirtual: boolean,
    event: Event
  ): void {
    event.stopPropagation();
    if (isVirtual) {
      return;
    }
    this.renameInput.set(currentName);
    this.renameError.set(null);
    this.renameModal.set({ kind, id, currentName });
  }

  closeRenameModal(): void {
    this.renameModal.set(null);
    this.renameError.set(null);
    this.isRenameSubmitting.set(false);
  }

  onRenameInput(event: Event): void {
    this.renameInput.set((event.target as HTMLInputElement).value);
    this.renameError.set(null);
  }

  onSubmitRename(event: Event): void {
    event.preventDefault();
    this.submitRenameNode();
  }

  // Delete Node Triggers
  onDeleteCategory(category: TreeCategoryView, event: Event): void {
    event.stopPropagation();
    if (!this.isCategoryDeletable(category)) {
      return;
    }
    void this.confirmAndDeleteNode('category', category.id, category.name);
  }

  onDeleteBrand(brand: TreeBrandView, event: Event): void {
    event.stopPropagation();
    if (!this.isBrandDeletable(brand)) {
      return;
    }
    void this.confirmAndDeleteNode('brand', brand.id, brand.name);
  }

  onDeleteGroup(group: TreeGroupView, event: Event): void {
    event.stopPropagation();
    if (!this.isGroupDeletable(group)) {
      return;
    }
    void this.confirmAndDeleteNode('group', group.id, group.name);
  }

  // Move Modal Triggers
  onOpenMoveBrand(category: TreeCategoryView, brand: TreeBrandView, event: Event): void {
    event.stopPropagation();
    if (category.isVirtual) {
      return;
    }
    this.resetMoveSelections();
    this.moveModal.set({
      kind: 'brand',
      brandId: brand.id,
      brandName: brand.name,
      currentCategoryId: category.id
    });
  }

  onOpenMoveGroup(
    _category: TreeCategoryView,
    brand: TreeBrandView | null,
    group: TreeGroupView,
    event: Event
  ): void {
    event.stopPropagation();
    if (group.isVirtual) {
      return;
    }
    this.resetMoveSelections();
    this.moveModal.set({
      kind: 'group',
      groupId: group.id,
      groupName: group.name,
      currentBrandId: brand?.id ?? null
    });
  }

  onOpenMoveSingleProduct(product: CatalogProduct): void {
    this.resetMoveSelections();
    this.moveModal.set({
      kind: 'product',
      productIds: [product.id],
      productLabel: product.name,
      currentGroupId: product.productGroupId
    });
  }

  onOpenBulkMoveProducts(): void {
    const ids = this.selectedProductIdsArray();
    if (ids.length === 0) {
      return;
    }
    this.resetMoveSelections();
    this.moveModal.set({
      kind: 'product',
      productIds: ids,
      productLabel: `${ids.length} منتج محدد`,
      currentGroupId: null
    });
  }

  closeMoveModal(): void {
    this.moveModal.set(null);
    this.resetMoveSelections();
    this.isMoveSubmitting.set(false);
  }

  onMoveCategoryChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.moveCategoryId.set(value);
    this.moveBrandId.set('');
    this.moveGroupId.set('');
    this.moveError.set(null);
  }

  onMoveBrandChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.moveBrandId.set(value);
    this.moveGroupId.set('');
    this.moveError.set(null);
  }

  onMoveGroupChange(event: Event): void {
    this.moveGroupId.set((event.target as HTMLSelectElement).value);
    this.moveError.set(null);
  }

  onSubmitMove(event: Event): void {
    event.preventDefault();
    this.submitMove();
  }

  // Price Unification Toggle & Direct Group Unified Selling Price Edit
  onToggleGroupPriceUnification(group: TreeGroupView, event: Event): void {
    event.stopPropagation();
    if (group.isVirtual) {
      return;
    }
    void this.confirmAndTogglePriceUnification(group);
  }

  onOpenGroupSellingPriceEdit(group: TreeGroupView, event: Event): void {
    event.stopPropagation();
    if (group.isVirtual || !group.isPriceUnified) {
      return;
    }
    this.loadGroupSummaryForBulkPrice(group);
  }

  closeGroupPriceInputModal(): void {
    this.groupPriceInputModal.set(null);
    this.groupPriceInputValue.set('');
    this.groupPriceInputError.set(null);
  }

  onGroupPriceInputChange(event: Event): void {
    this.groupPriceInputValue.set((event.target as HTMLInputElement).value);
    this.groupPriceInputError.set(null);
  }

  onProceedGroupPriceConfirm(event: Event): void {
    event.preventDefault();
    const state = this.groupPriceInputModal();
    if (!state) {
      return;
    }
    const raw = this.groupPriceInputValue().trim();
    const parsed = Number(raw);
    if (!raw || !Number.isFinite(parsed) || parsed < 0) {
      this.groupPriceInputError.set('يرجى إدخال سعر بيع صحيح (صفر أو أكبر)');
      return;
    }
    const rounded = Math.round((parsed + Number.EPSILON) * 100) / 100;
    this.groupPriceInputModal.set(null);
    this.groupPriceConfirm.set({
      groupId: state.groupId,
      groupName: state.groupName,
      summary: state.summary,
      proposedSellingPrice: rounded
    });
  }

  onGroupPriceDecision(choice: UnifiedPriceDecision): void {
    const state = this.groupPriceConfirm();
    if (!state || this.isGroupPriceSubmitting()) {
      return;
    }
    if (choice !== 'all') {
      this.groupPriceConfirm.set(null);
      return;
    }
    this.executeGroupSellingPriceUpdate(state);
  }

  // 6. Business operations
  private loadData(forceRefresh: boolean): void {
    this.loadError.set(null);
    forkJoin({
      hierarchy: this.hierarchyStore.loadHierarchy(forceRefresh),
      catalog: this.catalogStore.loadCatalog(forceRefresh)
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ catalog }) => {
          this.searchService.warmIndex(catalog);
          this.restoreScrollPosition();
        },
        error: (err) => {
          const message = extractHttpErrorMessage(err, 'تعذر تحميل شجرة المنتجات');
          this.loadError.set(message);
          this.notificationService.error(message);
        }
      });
  }

  private refreshHierarchyOnly(): void {
    this.hierarchyStore
      .loadHierarchy(true)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        error: (err) => {
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر تحديث هيكل الشجرة')
          );
        }
      });
  }

  private refreshHierarchyAndCatalog(): void {
    forkJoin({
      hierarchy: this.hierarchyStore.loadHierarchy(true),
      catalog: this.catalogStore.loadCatalog(true)
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ catalog }) => {
          this.searchService.warmIndex(catalog);
        },
        error: (err) => {
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر تحديث البيانات بعد الحفظ')
          );
        }
      });
  }

  private submitCreateNode(): void {
    const modal = this.createModal();
    if (!modal || this.isCreateSubmitting()) {
      return;
    }

    const name = this.createNameInput().trim();
    if (name.length < 2) {
      this.createError.set('يجب أن يتكون الاسم من حرفين على الأقل');
      return;
    }

    this.isCreateSubmitting.set(true);
    this.createError.set(null);

    if (modal.kind === 'category') {
      this.productApi
        .createCategory({ name })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (created) => {
            this.isCreateSubmitting.set(false);
            this.closeCreateModal();
            this.uiState.setExpanded('category', created.id, true);
            this.notificationService.success(`تم إنشاء القسم "${created.name}" بنجاح`);
            this.refreshHierarchyOnly();
          },
          error: (err) => {
            this.isCreateSubmitting.set(false);
            this.createError.set(extractHttpErrorMessage(err, 'تعذر إنشاء القسم'));
          }
        });
      return;
    }

    if (modal.kind === 'brand') {
      this.productApi
        .createBrand({ name, categoryId: modal.categoryId })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (created) => {
            this.isCreateSubmitting.set(false);
            this.closeCreateModal();
            this.uiState.setExpanded('category', modal.categoryId, true);
            this.uiState.setExpanded('brand', created.id, true);
            this.notificationService.success(`تم إنشاء الشركة "${created.name}" بنجاح`);
            this.refreshHierarchyOnly();
          },
          error: (err) => {
            this.isCreateSubmitting.set(false);
            this.createError.set(extractHttpErrorMessage(err, 'تعذر إنشاء الشركة'));
          }
        });
      return;
    }

    this.productApi
      .createProductGroup({
        name,
        categoryId: modal.categoryId,
        brandId: modal.brandId,
        isPriceUnified: this.createIsPriceUnified()
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.isCreateSubmitting.set(false);
          this.closeCreateModal();
          this.uiState.setExpanded('category', modal.categoryId, true);
          if (modal.brandId) {
            this.uiState.setExpanded('brand', modal.brandId, true);
          }
          this.uiState.setExpanded('group', created.id, true);
          this.notificationService.success(`تم إنشاء المجموعة "${created.name}" بنجاح`);
          this.refreshHierarchyOnly();
        },
        error: (err) => {
          this.isCreateSubmitting.set(false);
          this.createError.set(extractHttpErrorMessage(err, 'تعذر إنشاء المجموعة'));
        }
      });
  }

  private submitRenameNode(): void {
    const modal = this.renameModal();
    if (!modal || this.isRenameSubmitting()) {
      return;
    }

    const trimmed = this.renameInput().trim();
    if (trimmed.length < 2) {
      this.renameError.set('يجب أن يتكون الاسم من حرفين على الأقل');
      return;
    }
    if (trimmed === modal.currentName.trim()) {
      this.closeRenameModal();
      return;
    }

    this.isRenameSubmitting.set(true);
    this.renameError.set(null);

    const request$ =
      modal.kind === 'category'
        ? this.productApi.renameCategory(modal.id, trimmed)
        : modal.kind === 'brand'
          ? this.productApi.renameBrand(modal.id, trimmed)
          : this.productApi.renameProductGroup(modal.id, trimmed);

    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.isRenameSubmitting.set(false);
        this.closeRenameModal();
        this.notificationService.success('تم تحديث الاسم بنجاح');
        this.refreshHierarchyOnly();
      },
      error: (err) => {
        this.isRenameSubmitting.set(false);
        this.renameError.set(extractHttpErrorMessage(err, 'تعذر إعادة التسمية'));
      }
    });
  }

  private async confirmAndDeleteNode(
    kind: TreeNodeKind,
    id: string,
    name: string
  ): Promise<void> {
    const label = this.getNodeKindLabel(kind);
    const confirmed = await this.confirmService.confirm({
      title: `تأكيد حذف ${label}`,
      message: `هل أنت متأكد من حذف ${label} "${name}"؟ لا يمكن التراجع عن هذا الإجراء.`,
      confirmText: `حذف ${label}`,
      cancelText: 'إلغاء',
      variant: 'danger'
    });

    if (!confirmed) {
      return;
    }

    const actionKey = `${kind}:${id}`;
    this.busyNodeKey.set(actionKey);

    const request$ =
      kind === 'category'
        ? this.productApi.deleteCategory(id)
        : kind === 'brand'
          ? this.productApi.deleteBrand(id)
          : this.productApi.deleteProductGroup(id);

    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busyNodeKey.set(null);
        this.notificationService.success(`تم حذف ${label} "${name}" بنجاح`);
        this.refreshHierarchyOnly();
      },
      error: (err) => {
        this.busyNodeKey.set(null);
        this.notificationService.error(
          extractHttpErrorMessage(err, `تعذر حذف ${label}`)
        );
      }
    });
  }

  private submitMove(): void {
    const modal = this.moveModal();
    if (!modal || !this.canSubmitMove()) {
      return;
    }

    this.isMoveSubmitting.set(true);
    this.moveError.set(null);

    if (modal.kind === 'brand') {
      const targetCategoryId = this.moveCategoryId();
      this.productApi
        .moveBrand(modal.brandId, targetCategoryId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isMoveSubmitting.set(false);
            this.closeMoveModal();
            this.uiState.setExpanded('category', targetCategoryId, true);
            this.notificationService.success(`تم نقل الشركة "${modal.brandName}" بنجاح`);
            this.refreshHierarchyAndCatalog();
          },
          error: (err) => {
            this.isMoveSubmitting.set(false);
            this.moveError.set(extractHttpErrorMessage(err, 'تعذر نقل الشركة'));
          }
        });
      return;
    }

    if (modal.kind === 'group') {
      const targetBrandId = this.moveBrandId();
      const targetCategoryId = this.moveCategoryId();
      this.productApi
        .moveProductGroup(modal.groupId, targetBrandId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isMoveSubmitting.set(false);
            this.closeMoveModal();
            if (targetCategoryId) {
              this.uiState.setExpanded('category', targetCategoryId, true);
            }
            this.uiState.setExpanded('brand', targetBrandId, true);
            this.notificationService.success(`تم نقل المجموعة "${modal.groupName}" بنجاح`);
            this.refreshHierarchyAndCatalog();
          },
          error: (err) => {
            this.isMoveSubmitting.set(false);
            this.moveError.set(extractHttpErrorMessage(err, 'تعذر نقل المجموعة'));
          }
        });
      return;
    }

    const targetGroupId = this.moveGroupId();
    const targetCategoryId = this.moveCategoryId();
    const targetBrandId = this.moveBrandId();

    if (modal.productIds.length === 1) {
      this.productApi
        .moveProduct(modal.productIds[0], targetGroupId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isMoveSubmitting.set(false);
            this.closeMoveModal();
            this.expandMoveDestination(targetCategoryId, targetBrandId, targetGroupId);
            this.notificationService.success(`تم نقل المنتج "${modal.productLabel}" بنجاح`);
            this.refreshHierarchyAndCatalog();
          },
          error: (err) => {
            this.isMoveSubmitting.set(false);
            this.moveError.set(extractHttpErrorMessage(err, 'تعذر نقل المنتج'));
          }
        });
      return;
    }

    this.productApi
      .bulkMoveProducts(modal.productIds, targetGroupId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.isMoveSubmitting.set(false);
          this.closeMoveModal();
          this.selectedProductIds.set(new Set());
          this.expandMoveDestination(targetCategoryId, targetBrandId, targetGroupId);
          this.notificationService.success(
            `تم نقل ${response.movedCount} منتج إلى المجموعة بنجاح`
          );
          this.refreshHierarchyAndCatalog();
        },
        error: (err) => {
          this.isMoveSubmitting.set(false);
          this.moveError.set(extractHttpErrorMessage(err, 'تعذر نقل المنتجات المحددة'));
        }
      });
  }

  private async confirmAndTogglePriceUnification(group: TreeGroupView): Promise<void> {
    const nextValue = !group.isPriceUnified;
    const confirmed = await this.confirmService.confirm({
      title: nextValue ? 'تفعيل السعر الموحّد للمجموعة' : 'إلغاء السعر الموحّد للمجموعة',
      message: nextValue
        ? `هل تريد تفعيل خيار السعر الموحّد لمجموعة "${group.name}"؟ ملاحظة: لن تتغير الأسعار الحالية للمنتجات تلقائياً عند التفعيل.`
        : `هل تريد إلغاء خيار السعر الموحّد لمجموعة "${group.name}"؟ ملاحظة: ستبقى الأسعار الحالية كما هي دون تغيير.`,
      confirmText: nextValue ? 'تفعيل التوحيد' : 'إلغاء التوحيد',
      cancelText: 'تراجع',
      variant: 'primary'
    });

    if (!confirmed) {
      return;
    }

    const actionKey = `group:${group.id}`;
    this.busyNodeKey.set(actionKey);

    this.productApi
      .setGroupPriceUnification(group.id, nextValue)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.busyNodeKey.set(null);
          this.notificationService.success(
            nextValue
              ? `تم تفعيل السعر الموحّد لمجموعة "${group.name}" (الأسعار الحالية لم تتغير)`
              : `تم إلغاء السعر الموحّد لمجموعة "${group.name}"`
          );
          this.refreshHierarchyOnly();
        },
        error: (err) => {
          this.busyNodeKey.set(null);
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر تحديث إعداد توحيد السعر')
          );
        }
      });
  }

  private loadGroupSummaryForBulkPrice(group: TreeGroupView): void {
    const actionKey = `group:${group.id}`;
    this.busyNodeKey.set(actionKey);

    this.productApi
      .getGroupPriceSummary(group.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => {
          this.busyNodeKey.set(null);
          if (summary.productCount === 0) {
            this.notificationService.info('لا توجد منتجات داخل هذه المجموعة لتعديل سعرها');
            return;
          }
          const defaultPrice =
            summary.distinctSellingPrices.length === 1
              ? String(summary.distinctSellingPrices[0])
              : '';
          this.groupPriceInputValue.set(defaultPrice);
          this.groupPriceInputError.set(null);
          this.groupPriceInputModal.set({
            groupId: group.id,
            groupName: group.name,
            summary
          });
        },
        error: (err) => {
          this.busyNodeKey.set(null);
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر تحميل ملخص أسعار المجموعة')
          );
        }
      });
  }

  private executeGroupSellingPriceUpdate(state: GroupPriceConfirmState): void {
    this.isGroupPriceSubmitting.set(true);
    this.productApi
      .updateGroupSellingPrice(state.groupId, state.proposedSellingPrice)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isGroupPriceSubmitting.set(false);
          this.groupPriceConfirm.set(null);
          this.notificationService.success(
            `تم توحيد سعر البيع لمجموعة "${state.groupName}" إلى ${state.proposedSellingPrice.toFixed(2)} ج.م`
          );
          this.refreshHierarchyAndCatalog();
        },
        error: (err) => {
          this.isGroupPriceSubmitting.set(false);
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر تحديث السعر الموحّد للمجموعة')
          );
        }
      });
  }

  private async confirmAndDeleteProduct(product: CatalogProduct): Promise<void> {
    const confirmed = await this.confirmService.confirm({
      title: 'تأكيد حذف المنتج',
      message: `هل أنت متأكد من حذف المنتج "${product.name}"؟ سيتم إزالته من الكتالوج والشجرة.`,
      confirmText: 'حذف المنتج',
      cancelText: 'إلغاء',
      variant: 'danger'
    });

    if (!confirmed) {
      return;
    }

    this.productApi
      .deleteProduct(product.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.catalogStore.removeProduct(product.id);
          this.hierarchyStore.invalidate();
          this.selectedProductIds.update((current) => {
            if (!current.has(product.id)) {
              return current;
            }
            const next = new Set(current);
            next.delete(product.id);
            return next;
          });
          if (this.highlightedProductId() === product.id) {
            this.highlightedProductId.set(null);
          }
          this.notificationService.success(`تم حذف المنتج "${product.name}" بنجاح`);
        },
        error: (err) => {
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر حذف المنتج')
          );
        }
      });
  }

  // 7. Helper methods
  isNodeExpanded(kind: TreeNodeKind, id: string): boolean {
    if (this.isSearchActive()) {
      return true;
    }
    return this.uiState.isExpanded(kind, id);
  }

  isNodeBusy(kind: TreeNodeKind, id: string): boolean {
    return this.busyNodeKey() === `${kind}:${id}`;
  }

  isCategoryDeletable(category: TreeCategoryView): boolean {
    return (
      !category.isVirtual &&
      category.brands.length === 0 &&
      category.directGroups.length === 0
    );
  }

  isBrandDeletable(brand: TreeBrandView): boolean {
    return brand.groups.length === 0;
  }

  isGroupDeletable(group: TreeGroupView): boolean {
    return !group.isVirtual && group.products.length === 0;
  }

  getNodeKindLabel(kind: TreeNodeKind): string {
    switch (kind) {
      case 'category':
        return 'القسم';
      case 'brand':
        return 'الشركة';
      case 'group':
        return 'المجموعة';
    }
  }

  getCreateModalTitle(): string {
    const modal = this.createModal();
    if (!modal) {
      return '';
    }
    if (modal.kind === 'category') {
      return 'إضافة قسم رئيسي جديد';
    }
    if (modal.kind === 'brand') {
      return `إضافة شركة داخل "${modal.categoryName}"`;
    }
    return modal.brandName
      ? `إضافة مجموعة منتجات داخل "${modal.brandName}"`
      : `إضافة مجموعة مباشرة داخل "${modal.categoryName}"`;
  }

  getMoveModalTitle(): string {
    const modal = this.moveModal();
    if (!modal) {
      return '';
    }
    if (modal.kind === 'brand') {
      return `نقل الشركة "${modal.brandName}"`;
    }
    if (modal.kind === 'group') {
      return `نقل المجموعة "${modal.groupName}"`;
    }
    return `نقل ${modal.productLabel}`;
  }

  private matchesProductBarcode(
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
    return mode === 'exact'
      ? candidates.some((c) => c === termLower)
      : candidates.some((c) => c.includes(termLower));
  }

  private resetMoveSelections(): void {
    this.moveCategoryId.set('');
    this.moveBrandId.set('');
    this.moveGroupId.set('');
    this.moveError.set(null);
  }

  private expandMoveDestination(
    categoryId: string,
    brandId: string,
    groupId: string
  ): void {
    if (categoryId) {
      this.uiState.setExpanded('category', categoryId, true);
    }
    if (brandId && brandId !== DIRECT_BRAND_SENTINEL) {
      this.uiState.setExpanded('brand', brandId, true);
    }
    if (groupId) {
      this.uiState.setExpanded('group', groupId, true);
    }
  }

  private saveScrollPosition(): void {
    if (this.treeViewport?.nativeElement) {
      this.uiState.scrollTop.set(this.treeViewport.nativeElement.scrollTop);
    }
  }

  private restoreScrollPosition(): void {
    const savedTop = this.uiState.scrollTop();
    if (savedTop <= 0) {
      return;
    }
    const apply = () => {
      if (this.treeViewport?.nativeElement) {
        this.treeViewport.nativeElement.scrollTop = savedTop;
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => requestAnimationFrame(apply));
    } else {
      setTimeout(apply, 0);
    }
  }
}
