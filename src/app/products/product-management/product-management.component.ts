// 1. Imports and dependencies
import { DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  HostListener,
  OnInit,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { combineLatest, forkJoin } from 'rxjs';
import { AuthService } from '../../auth/service/auth.service';
import { FloatingDropdownComponent } from '../../common/components/floating-dropdown/floating-dropdown.component';
import { ProductSearchPopupComponent } from '../../common/components/product-search-popup/product-search-popup.component';
import { SidebarComponent } from '../../common/components/sidebar/sidebar.component';
import { StockAdjustmentDialogComponent } from '../../common/components/stock-adjustment-dialog/stock-adjustment-dialog.component';
import {
  UnifiedPriceDecision,
  UnifiedPriceModalComponent,
  UnifiedPriceModalMode
} from '../../common/components/unified-price-modal/unified-price-modal.component';
import { ConfirmService } from '../../common/service/confirm.service';
import { NotificationService } from '../../common/service/notification.service';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import { getStockBadgeClass, getStockLabel } from '../../common/utils/stock.utils';
import {
  CatalogProduct,
  GroupPriceSummaryDto,
  ProductStatus,
  ProductType,
  StockBalanceResponseDto
} from '../product.models';
import { ProductApiService } from '../service/product-api.service';
import { ProductCatalogStore } from '../service/product-catalog.store';
import {
  HierarchyFilterOption,
  ProductHierarchyStore
} from '../service/product-hierarchy.store';
import {
  PricingTypingField,
  ProductManageFormService
} from '../service/product-manage-form.service';

type ManageTab = 'basic' | 'composition';
type ActiveDropdown = 'category' | 'brand' | 'group' | null;
type QuickAddKind = 'category' | 'brand' | 'group' | null;
type SearchPopupContext = { target: 'conversion' | 'material'; index: number };

interface UnifiedModalState {
  mode: UnifiedPriceModalMode;
  groupName: string;
  summary: GroupPriceSummaryDto;
  proposedSellingPrice: number;
  proposedBuyingPrice: number | null;
}

// 2. Component configuration
@Component({
  selector: 'app-product-management',
  standalone: true,
  imports: [
    DecimalPipe,
    SidebarComponent,
    FloatingDropdownComponent,
    ProductSearchPopupComponent,
    UnifiedPriceModalComponent,
    StockAdjustmentDialogComponent
  ],
  providers: [ProductManageFormService],
  templateUrl: './product-management.component.html',
  styleUrl: './product-management.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class ProductManagementComponent implements OnInit {
  // 3. State and properties
  readonly form = inject(ProductManageFormService);
  private readonly productApi = inject(ProductApiService);
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly hierarchyStore = inject(ProductHierarchyStore);
  private readonly authService = inject(AuthService);
  private readonly confirmService = inject(ConfirmService);
  private readonly notificationService = inject(NotificationService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly sidebarExpanded = signal(false);
  readonly activeTab = signal<ManageTab>('basic');
  readonly returnTarget = signal<'list' | 'tree'>('list');

  readonly isPageLoading = signal(false);
  readonly isSaving = signal(false);
  readonly isResettingPrice = signal(false);
  readonly isCheckingGroup = signal(false);
  readonly pageError = signal<string | null>(null);
  readonly formSubmitError = signal<string | null>(null);

  // Dropdown & Quick-Add Hierarchy Modal
  readonly activeDropdown = signal<ActiveDropdown>(null);
  readonly quickAddKind = signal<QuickAddKind>(null);
  readonly quickAddName = signal<string>('');
  readonly quickAddUnified = signal<boolean>(false);
  readonly quickAddError = signal<string | null>(null);
  readonly isQuickAddSubmitting = signal<boolean>(false);

  // Product Search Popup (Conversions & Composition)
  readonly searchPopupContext = signal<SearchPopupContext | null>(null);
  readonly isSearchPopupOpen = computed(() => this.searchPopupContext() !== null);

  // Unified Price Modal (Product Save & Price Reset)
  readonly unifiedModal = signal<UnifiedModalState | null>(null);

  // Stock Adjustment Dialog (Edit mode, Admin, non-service)
  readonly isStockDialogOpen = signal<boolean>(false);

  readonly isAdmin = this.authService.isAdmin;
  readonly isBusy = computed(
    () => this.isSaving() || this.isResettingPrice() || this.isCheckingGroup()
  );

  readonly pageTitle = computed(() =>
    this.form.isEditMode() ? 'تعديل المنتج' : 'إضافة منتج جديد'
  );

  readonly stockDialogProduct = computed<CatalogProduct | null>(() => {
    const id = this.form.productId();
    if (!id) {
      return null;
    }
    const fromStore = this.catalogStore.findById(id);
    if (fromStore) {
      return fromStore;
    }
    return {
      id,
      code: this.form.code() || null,
      primaryBarcode: this.form.barcodes().find((b) => b.isPrimary)?.barcode ?? null,
      barcodes: this.form.barcodes().map((b) => b.barcode).filter(Boolean),
      name: this.form.name(),
      effectiveSellingPrice: this.form.effectivePreviewSellingPrice(),
      baseSellingPrice: this.form.baseSellingPrice(),
      isCustomPrice: this.form.isCustomPrice(),
      applicableBuyingPrice: this.form.buyingPrice(),
      expectedMarkupPercentage: this.form.expectedMarkupPercentage(),
      stockQuantity: this.form.stockQuantity(),
      categoryId: this.form.categoryId(),
      manufacturerId: null,
      productGroupId: this.form.productGroupId(),
      status: this.form.status(),
      type: this.form.type(),
      refillOptions: []
    };
  });

  // Cascading Hierarchy Options
  readonly categoryOptions = computed<HierarchyFilterOption[]>(() =>
    this.hierarchyStore.getCategoryOptions()
  );

  readonly brandOptions = computed<HierarchyFilterOption[]>(() => {
    const catId = this.form.categoryId();
    if (!catId) {
      return [];
    }
    return this.hierarchyStore.getBrandsForCategories([catId]);
  });

  readonly hasBrandsForSelectedCategory = computed(() => this.brandOptions().length > 0);

  readonly groupOptions = computed<HierarchyFilterOption[]>(() => {
    const catId = this.form.categoryId();
    if (!catId) {
      return [];
    }
    const brandId = this.form.brandId();
    if (brandId) {
      return this.hierarchyStore.getGroupsForSelection([catId], [brandId]);
    }
    const category = this.hierarchyStore.categoryById().get(catId);
    if (!category) {
      return [];
    }
    return category.directGroups
      .filter((g) => !g.isVirtual)
      .map((g) => ({
        id: g.id,
        name: g.name,
        code: g.code,
        categoryId: g.categoryId ?? catId,
        brandId: null,
        isVirtual: false,
        isPriceUnified: g.isPriceUnified
      }));
  });

  readonly selectedCategoryLabel = computed(() => {
    const id = this.form.categoryId();
    if (!id) {
      return 'اختر القسم (اختياري)';
    }
    return this.hierarchyStore.categoryById().get(id)?.name ?? 'قسم محدد';
  });

  readonly selectedBrandLabel = computed(() => {
    const id = this.form.brandId();
    if (!id) {
      return this.hasBrandsForSelectedCategory()
        ? 'اختر الشركة / العلامة (أو بدون شركة)'
        : 'تصنيف مباشر (بدون شركة)';
    }
    return this.hierarchyStore.brandById().get(id)?.name ?? 'شركة محددة';
  });

  readonly selectedGroupLabel = computed(() => {
    const id = this.form.productGroupId();
    if (!id) {
      return 'اختر مجموعة المنتجات (اختياري)';
    }
    return this.form.resolvedGroupName() ?? 'مجموعة محددة';
  });

  // Search popup products excluding self
  readonly selectableCatalogProducts = computed<CatalogProduct[]>(() => {
    const currentId = this.form.productId();
    const all = this.catalogStore.products();
    return currentId ? all.filter((p) => p.id !== currentId) : all;
  });

  // 4. Initialization
  ngOnInit(): void {
    this.ensureReferenceStoresLoaded();

    combineLatest([this.route.paramMap, this.route.queryParamMap])
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(([paramMap, queryParamMap]) => {
        this.returnTarget.set(queryParamMap.get('returnTo') === 'tree' ? 'tree' : 'list');
        const idParam = paramMap.get('id');

        this.activeTab.set('basic');
        this.pageError.set(null);
        this.formSubmitError.set(null);
        this.unifiedModal.set(null);

        if (idParam) {
          this.loadProductDetail(idParam);
        } else {
          this.form.resetForCreate({
            categoryId: queryParamMap.get('categoryId'),
            brandId: queryParamMap.get('brandId'),
            productGroupId: queryParamMap.get('productGroupId')
          });
        }
      });
  }

  // 5. Event handlers
  @HostListener('document:keydown.escape')
  onEscapeKey(): void {
    if (this.quickAddKind() && !this.isQuickAddSubmitting()) {
      this.closeQuickAddModal();
      return;
    }
    if (this.activeDropdown()) {
      this.activeDropdown.set(null);
    }
  }

  onToggleSidebar(): void {
    this.sidebarExpanded.update((open) => !open);
  }

  onSelectTab(tab: ManageTab): void {
    this.activeTab.set(tab);
  }

  onCloseDropdowns(): void {
    this.activeDropdown.set(null);
  }

  onToggleDropdown(key: Exclude<ActiveDropdown, null>, event: Event): void {
    event.stopPropagation();
    this.activeDropdown.update((current) => (current === key ? null : key));
  }

  // Basic Info inputs
  onNameInput(event: Event): void {
    this.form.name.set((event.target as HTMLInputElement).value);
    this.form.isDirty.set(true);
    this.formSubmitError.set(null);
  }

  onCodeInput(event: Event): void {
    this.form.code.set((event.target as HTMLInputElement).value);
    this.form.isDirty.set(true);
  }

  onTypeChange(event: Event): void {
    this.form.type.set((event.target as HTMLSelectElement).value as ProductType);
    this.form.isDirty.set(true);
  }

  onStatusChange(event: Event): void {
    this.form.status.set((event.target as HTMLSelectElement).value as ProductStatus);
    this.form.isDirty.set(true);
  }

  onStockLimitInput(field: 'min' | 'max', event: Event): void {
    const raw = (event.target as HTMLInputElement).value.trim();
    const parsed = raw === '' ? null : Number(raw);
    const value = parsed !== null && Number.isFinite(parsed) ? parsed : null;
    if (field === 'min') {
      this.form.minStockLevel.set(value);
    } else {
      this.form.maxStockLevel.set(value);
    }
    this.form.isDirty.set(true);
  }

  // Hierarchy selection
  onSelectCategory(option: HierarchyFilterOption): void {
    this.form.selectCategory(option.id);
    this.activeDropdown.set(null);
  }

  onClearCategory(event: Event): void {
    event.stopPropagation();
    this.form.selectCategory(null);
    this.activeDropdown.set(null);
  }

  onSelectBrand(option: HierarchyFilterOption): void {
    this.form.selectBrand(option.id);
    this.activeDropdown.set(null);
  }

  onClearBrand(event: Event): void {
    event.stopPropagation();
    this.form.selectBrand(null);
    this.activeDropdown.set(null);
  }

  onSelectGroup(option: HierarchyFilterOption): void {
    this.form.selectProductGroup(option.id);
    this.activeDropdown.set(null);
  }

  onClearGroup(event: Event): void {
    event.stopPropagation();
    this.form.selectProductGroup(null);
    this.activeDropdown.set(null);
  }

  // Quick-add hierarchy modal
  onOpenQuickAdd(kind: Exclude<QuickAddKind, null>): void {
    if ((kind === 'brand' || kind === 'group') && !this.form.categoryId()) {
      this.notificationService.warning('يرجى اختيار القسم أولاً');
      return;
    }
    this.activeDropdown.set(null);
    this.quickAddName.set('');
    this.quickAddUnified.set(false);
    this.quickAddError.set(null);
    this.quickAddKind.set(kind);
  }

  closeQuickAddModal(): void {
    this.quickAddKind.set(null);
    this.quickAddError.set(null);
    this.isQuickAddSubmitting.set(false);
  }

  onQuickAddNameInput(event: Event): void {
    this.quickAddName.set((event.target as HTMLInputElement).value);
    this.quickAddError.set(null);
  }

  onQuickAddUnifiedChange(event: Event): void {
    this.quickAddUnified.set((event.target as HTMLInputElement).checked);
  }

  onSubmitQuickAdd(event: Event): void {
    event.preventDefault();
    this.submitQuickAdd();
  }

  // Pricing events (typing-freeze UX)
  onPricingFocus(field: PricingTypingField): void {
    this.form.beginTyping(field);
  }

  onPricingInput(field: PricingTypingField, event: Event): void {
    const raw = (event.target as HTMLInputElement).value;
    this.form.handlePricingInput(field, raw);
    this.formSubmitError.set(null);
  }

  onPricingBlur(field: PricingTypingField, event: FocusEvent): void {
    this.form.endTyping(field);
    (event.target as HTMLInputElement).value = this.form.getPricingDisplayValue(field);
  }

  onToggleRecalcFromMarkup(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.form.toggleRecalculateFromMarkup(checked);
  }

  onAcknowledgeLoss(): void {
    this.form.acknowledgeLoss();
    this.formSubmitError.set(null);
  }

  // Reset branch custom price
  onResetCustomPrice(): void {
    if (!this.form.isEditMode() || !this.form.isCustomPrice() || this.isBusy()) {
      return;
    }
    void this.initiateResetCustomPrice();
  }

  // Stock adjustment
  onOpenStockDialog(): void {
    if (!this.isAdmin() || !this.form.isEditMode() || this.form.type() === 'service') {
      return;
    }
    this.isStockDialogOpen.set(true);
  }

  onCloseStockDialog(): void {
    this.isStockDialogOpen.set(false);
  }

  onStockAdjusted(balance: StockBalanceResponseDto): void {
    this.isStockDialogOpen.set(false);
    this.form.stockQuantity.set(Number(balance.quantityOnHand) || 0);
    if (balance.applicableBuyingPrice != null) {
      const updatedBuying = Number(balance.applicableBuyingPrice);
      if (Number.isFinite(updatedBuying)) {
        this.form.buyingPrice.set(updatedBuying);
        this.form.initialBuyingPrice.set(updatedBuying);
      }
    }
  }

  // Barcodes table
  onAddBarcode(): void {
    this.form.addBarcodeRow();
  }

  onBarcodeInput(index: number, event: Event): void {
    this.form.updateBarcodeValue(index, (event.target as HTMLInputElement).value);
    this.formSubmitError.set(null);
  }

  onSetPrimaryBarcode(index: number): void {
    this.form.setPrimaryBarcode(index);
  }

  onRemoveBarcode(index: number): void {
    this.form.removeBarcodeRow(index);
  }

  // Conversions
  onAddConversion(): void {
    this.form.addConversionRow();
  }

  onConversionQtyInput(
    index: number,
    field: 'parentQuantity' | 'childQuantity',
    event: Event
  ): void {
    this.form.updateConversionQuantity(index, field, (event.target as HTMLInputElement).value);
    this.formSubmitError.set(null);
  }

  onSetDefaultConversion(index: number): void {
    this.form.setDefaultConversion(index);
  }

  onRemoveConversion(index: number): void {
    this.form.removeConversionRow(index);
  }

  // Composition
  onToggleMaterials(event: Event): void {
    this.form.toggleMaterialsEnabled((event.target as HTMLInputElement).checked);
  }

  onAddMaterial(): void {
    this.form.addMaterialRow();
  }

  onMaterialQtyInput(index: number, event: Event): void {
    this.form.updateMaterialQuantity(index, (event.target as HTMLInputElement).value);
    this.formSubmitError.set(null);
  }

  onRemoveMaterial(index: number): void {
    this.form.removeMaterialRow(index);
  }

  // Product Search Popup
  onOpenProductSearch(target: 'conversion' | 'material', index: number): void {
    this.searchPopupContext.set({ target, index });
  }

  onCloseProductSearch(): void {
    this.searchPopupContext.set(null);
  }

  onProductPicked(product: CatalogProduct): void {
    const ctx = this.searchPopupContext();
    if (!ctx) {
      return;
    }
    if (ctx.target === 'conversion') {
      this.form.setConversionParent(ctx.index, product.id, product.name);
    } else {
      this.form.setMaterialProduct(ctx.index, product.id, product.name);
    }
    this.searchPopupContext.set(null);
  }

  // Unified Price Modal Decision
  onUnifiedModalDecision(choice: UnifiedPriceDecision): void {
    const modal = this.unifiedModal();
    if (!modal || this.isSaving() || this.isResettingPrice()) {
      return;
    }
    if (choice === 'cancel') {
      this.unifiedModal.set(null);
      return;
    }

    const propagate = choice === 'all';
    if (modal.mode === 'price-reset') {
      this.executeResetCustomPrice(propagate);
    } else {
      this.unifiedModal.set(null);
      this.executeSave(propagate);
    }
  }

  // Save & Cancel
  onSave(event?: Event): void {
    event?.preventDefault();
    if (this.isBusy()) {
      return;
    }

    const errors = this.form.validationErrors();
    if (errors.length > 0) {
      this.formSubmitError.set(errors[0]);
      this.notificationService.warning(errors[0]);
      return;
    }

    if (this.form.requiresLossAcknowledgment()) {
      const msg = 'يرجى الإقرار بأن سعر البيع أقل من سعر الشراء قبل حفظ المنتج';
      this.formSubmitError.set(msg);
      this.activeTab.set('basic');
      this.notificationService.warning(msg);
      return;
    }

    this.formSubmitError.set(null);

    if (this.shouldPromptUnifiedGroupOnSave()) {
      this.fetchGroupSummaryAndOpenModal('product-save');
      return;
    }

    this.executeSave(false);
  }

  onBack(): void {
    void this.navigateBack();
  }

  // 6. Business operations
  private ensureReferenceStoresLoaded(): void {
    forkJoin({
      hierarchy: this.hierarchyStore.loadHierarchy(false),
      catalog: this.catalogStore.loadCatalog(false)
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.form.syncResolvedNamesFromStores();
        },
        error: () => {
          // Handled non-fatally; page detail still loads
        }
      });
  }

  private loadProductDetail(id: string): void {
    this.isPageLoading.set(true);
    this.pageError.set(null);

    this.productApi
      .getProductById(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (detail) => {
          this.form.hydrateFromDetail(detail);
          this.form.syncResolvedNamesFromStores();
          this.isPageLoading.set(false);
        },
        error: (err) => {
          this.isPageLoading.set(false);
          const msg = extractHttpErrorMessage(err, 'تعذر تحميل بيانات المنتج');
          this.pageError.set(msg);
          this.notificationService.error(msg);
        }
      });
  }

  private shouldPromptUnifiedGroupOnSave(): boolean {
    if (!this.form.isEditMode()) {
      return false;
    }
    if (!this.form.isPriceUnified() || !this.form.productGroupId()) {
      return false;
    }
    return this.form.hasSellingPriceChanged() || this.form.hasBuyingPriceChanged();
  }

  private fetchGroupSummaryAndOpenModal(mode: 'product-save' | 'price-reset'): void {
    const groupId = this.form.productGroupId();
    if (!groupId) {
      if (mode === 'price-reset') {
        this.executeResetCustomPrice(false);
      } else {
        this.executeSave(false);
      }
      return;
    }

    this.isCheckingGroup.set(true);
    this.productApi
      .getGroupPriceSummary(groupId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (summary) => {
          this.isCheckingGroup.set(false);

          if (summary.productCount <= 1) {
            if (mode === 'price-reset') {
              this.executeResetCustomPrice(false);
            } else {
              this.executeSave(false);
            }
            return;
          }

          this.unifiedModal.set({
            mode,
            groupName: summary.groupName || this.form.resolvedGroupName() || 'مجموعة المنتجات',
            summary,
            proposedSellingPrice:
              mode === 'price-reset'
                ? this.form.baseSellingPrice()
                : this.form.effectivePreviewSellingPrice(),
            proposedBuyingPrice: mode === 'product-save' ? this.form.buyingPrice() : null
          });
        },
        error: (err) => {
          this.isCheckingGroup.set(false);
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر التحقق من أسعار المجموعة')
          );
        }
      });
  }

  private executeSave(propagateGroupSellingPrice: boolean): void {
    const payload = this.form.buildSaveRequest(propagateGroupSellingPrice);
    const editId = this.form.productId();
    const isEdit = editId !== null;

    this.isSaving.set(true);
    this.formSubmitError.set(null);

    const request$ = isEdit
      ? this.productApi.updateProduct(editId, payload, propagateGroupSellingPrice)
      : this.productApi.createProduct(payload);

    request$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.hierarchyStore.invalidate();
        this.catalogStore
          .loadCatalog(true)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.isSaving.set(false);
              this.form.isDirty.set(false);
              this.notificationService.success(
                isEdit ? 'تم تحديث المنتج بنجاح' : 'تم إنشاء المنتج بنجاح'
              );
              void this.router.navigate(this.getReturnRoute());
            },
            error: () => {
              this.isSaving.set(false);
              this.form.isDirty.set(false);
              this.notificationService.success(
                isEdit ? 'تم تحديث المنتج بنجاح' : 'تم إنشاء المنتج بنجاح'
              );
              void this.router.navigate(this.getReturnRoute());
            }
          });
      },
      error: (err) => {
        this.isSaving.set(false);
        const msg = extractHttpErrorMessage(err, 'تعذر حفظ بيانات المنتج');
        this.formSubmitError.set(msg);
        this.notificationService.error(msg);
      }
    });
  }

  private async initiateResetCustomPrice(): Promise<void> {
    if (this.form.isPriceUnified() && this.form.productGroupId()) {
      this.fetchGroupSummaryAndOpenModal('price-reset');
      return;
    }

    const confirmed = await this.confirmService.confirm({
      title: 'استعادة السعر العام الموروث',
      message: `هل تريد إلغاء السعر المخصص للفرع واستعادة السعر العام (${this.form.baseSellingPrice().toFixed(2)} ج.م)؟`,
      confirmText: 'استعادة السعر العام',
      cancelText: 'إلغاء',
      variant: 'primary'
    });

    if (!confirmed) {
      return;
    }

    this.executeResetCustomPrice(false);
  }

  private executeResetCustomPrice(propagateGroupSellingPrice: boolean): void {
    const productId = this.form.productId();
    if (!productId) {
      return;
    }

    this.isResettingPrice.set(true);
    this.productApi
      .resetBranchCustomPrice(productId, propagateGroupSellingPrice)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.isResettingPrice.set(false);
          this.unifiedModal.set(null);
          this.form.applyResetPriceResult(response);
          this.hierarchyStore.invalidate();
          this.catalogStore.loadCatalog(true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
          this.notificationService.success(
            propagateGroupSellingPrice
              ? 'تم استعادة السعر العام لجميع منتجات المجموعة بنجاح'
              : 'تم استعادة السعر العام للمنتج بنجاح'
          );
        },
        error: (err) => {
          this.isResettingPrice.set(false);
          this.unifiedModal.set(null);
          this.notificationService.error(
            extractHttpErrorMessage(err, 'تعذر استعادة السعر العام')
          );
        }
      });
  }

  private submitQuickAdd(): void {
    const kind = this.quickAddKind();
    if (!kind || this.isQuickAddSubmitting()) {
      return;
    }

    const trimmed = this.quickAddName().trim();
    if (trimmed.length < 2) {
      this.quickAddError.set('يجب أن يتكون الاسم من حرفين على الأقل');
      return;
    }

    this.isQuickAddSubmitting.set(true);
    this.quickAddError.set(null);

    if (kind === 'category') {
      this.productApi
        .createCategory({ name: trimmed })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (created) => {
            this.hierarchyStore
              .loadHierarchy(true)
              .pipe(takeUntilDestroyed(this.destroyRef))
              .subscribe({
                next: () => {
                  this.isQuickAddSubmitting.set(false);
                  this.form.selectCategory(created.id);
                  this.closeQuickAddModal();
                  this.notificationService.success(`تمت إضافة القسم "${created.name}"`);
                },
                error: () => {
                  this.isQuickAddSubmitting.set(false);
                  this.closeQuickAddModal();
                }
              });
          },
          error: (err) => {
            this.isQuickAddSubmitting.set(false);
            this.quickAddError.set(extractHttpErrorMessage(err, 'تعذر إضافة القسم'));
          }
        });
      return;
    }

    if (kind === 'brand') {
      const catId = this.form.categoryId();
      if (!catId) {
        this.isQuickAddSubmitting.set(false);
        this.quickAddError.set('يرجى اختيار القسم أولاً');
        return;
      }
      this.productApi
        .createBrand({ name: trimmed, categoryId: catId })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (created) => {
            this.hierarchyStore
              .loadHierarchy(true)
              .pipe(takeUntilDestroyed(this.destroyRef))
              .subscribe({
                next: () => {
                  this.isQuickAddSubmitting.set(false);
                  this.form.selectBrand(created.id);
                  this.closeQuickAddModal();
                  this.notificationService.success(`تمت إضافة الشركة "${created.name}"`);
                },
                error: () => {
                  this.isQuickAddSubmitting.set(false);
                  this.closeQuickAddModal();
                }
              });
          },
          error: (err) => {
            this.isQuickAddSubmitting.set(false);
            this.quickAddError.set(extractHttpErrorMessage(err, 'تعذر إضافة الشركة'));
          }
        });
      return;
    }

    const catId = this.form.categoryId();
    const brandId = this.form.brandId();
    this.productApi
      .createProductGroup({
        name: trimmed,
        categoryId: catId,
        brandId,
        isPriceUnified: this.quickAddUnified()
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (created) => {
          this.hierarchyStore
            .loadHierarchy(true)
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: () => {
                this.isQuickAddSubmitting.set(false);
                this.form.selectProductGroup(created.id);
                this.closeQuickAddModal();
                this.notificationService.success(`تمت إضافة المجموعة "${created.name}"`);
              },
              error: () => {
                this.isQuickAddSubmitting.set(false);
                this.closeQuickAddModal();
              }
            });
        },
        error: (err) => {
          this.isQuickAddSubmitting.set(false);
          this.quickAddError.set(extractHttpErrorMessage(err, 'تعذر إضافة المجموعة'));
        }
      });
  }

  private async navigateBack(): Promise<void> {
    if (this.form.isDirty()) {
      const confirmed = await this.confirmService.confirm({
        title: 'تجاهل التعديلات غير المحفوظة',
        message: 'توجد تعديلات لم يتم حفظها بعد. هل تريد المغادرة دون حفظ؟',
        confirmText: 'مغادرة دون حفظ',
        cancelText: 'البقاء في الصفحة',
        variant: 'danger'
      });
      if (!confirmed) {
        return;
      }
    }
    void this.router.navigate(this.getReturnRoute());
  }

  // 7. Helper methods
  getReturnRoute(): string[] {
    return this.returnTarget() === 'tree' ? ['/pos/products/tree'] : ['/pos/products'];
  }

  getStockLabel(qty: number): string {
    return getStockLabel(qty);
  }

  getStockBadgeClass(qty: number): string {
    return getStockBadgeClass(qty);
  }

  getQuickAddTitle(): string {
    switch (this.quickAddKind()) {
      case 'category':
        return 'إضافة قسم جديد';
      case 'brand':
        return 'إضافة شركة / علامة تجارية جديدة';
      case 'group':
        return 'إضافة مجموعة منتجات جديدة';
      default:
        return '';
    }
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
