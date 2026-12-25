import { Injectable, computed, inject, signal } from '@angular/core';
import {
  calculateProfitAmount,
  calculateProfitPercentage,
  calculateSellingFromPercentage,
  isSellingBelowBuying,
  roundMoney
} from '../pricing.utils';
import {
  BranchPriceResponseDto,
  ProductManageDetailDto,
  ProductManageSaveRequest,
  ProductStatus,
  ProductType
} from '../product.models';
import { ProductCatalogStore } from './product-catalog.store';
import { ProductHierarchyStore } from './product-hierarchy.store';

export interface ManageBarcodeRow {
  id: string | null;
  barcode: string;
  isPrimary: boolean;
}

export interface ManageConversionRow {
  parentProductId: string;
  parentProductName: string;
  parentQuantity: number;
  childQuantity: number;
  isDefault: boolean;
}

export interface ManageMaterialRow {
  productId: string;
  materialName: string;
  quantity: number;
}

export interface InitialHierarchySelection {
  categoryId?: string | null;
  brandId?: string | null;
  productGroupId?: string | null;
}

export type PricingTypingField = 'buying' | 'selling' | 'profitPct' | 'profitAmount';

const PRICE_EPSILON = 0.004;

/**
 * Component-scoped form state for ProductManagementComponent.
 * Provided via `providers: [ProductManageFormService]` on the component.
 */
@Injectable()
export class ProductManageFormService {
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly hierarchyStore = inject(ProductHierarchyStore);

  // Mode & identity
  readonly productId = signal<string | null>(null);
  readonly isEditMode = computed(() => this.productId() !== null);
  readonly isDirty = signal<boolean>(false);

  // Basic fields
  readonly name = signal<string>('');
  readonly code = signal<string>('');
  readonly type = signal<ProductType>('inventory');
  readonly status = signal<ProductStatus>('active');
  readonly categoryId = signal<string | null>(null);
  readonly brandId = signal<string | null>(null);
  readonly productGroupId = signal<string | null>(null);
  readonly loadedGroupName = signal<string | null>(null);
  readonly loadedGroupPriceUnified = signal<boolean>(false);
  readonly minStockLevel = signal<number | null>(null);
  readonly maxStockLevel = signal<number | null>(null);
  readonly imageUrl = signal<string>('');

  // Pricing fields
  readonly buyingPrice = signal<number>(0);
  readonly sellingPrice = signal<number>(0);
  readonly baseBuyingPrice = signal<number>(0);
  readonly baseSellingPrice = signal<number>(0);
  readonly isCustomPrice = signal<boolean>(false);
  readonly expectedMarkupPercentage = signal<number | null>(null);
  readonly recalculateSellingPriceFromMarkup = signal<boolean>(false);

  // Snapshot for change detection
  readonly initialBuyingPrice = signal<number | null>(null);
  readonly initialSellingPrice = signal<number | null>(null);

  // Read-only stock strip (Edit mode)
  readonly stockQuantity = signal<number>(0);

  // Typing-freeze UX for Pricing Panel
  readonly activeTypingField = signal<PricingTypingField | null>(null);
  readonly frozenTypingText = signal<string>('');

  // Loss Guard
  readonly lossAcknowledged = signal<boolean>(false);

  // Barcodes, Conversions, Composition
  readonly barcodes = signal<ManageBarcodeRow[]>([{ id: null, barcode: '', isPrimary: true }]);
  readonly hasConversion = signal<boolean>(false);
  readonly conversions = signal<ManageConversionRow[]>([]);
  readonly hasMaterials = signal<boolean>(false);
  readonly materials = signal<ManageMaterialRow[]>([]);

  // Derived hierarchy metadata
  readonly resolvedGroupName = computed<string | null>(() => {
    const groupId = this.productGroupId();
    if (!groupId) {
      return null;
    }
    return this.hierarchyStore.groupById().get(groupId)?.name ?? this.loadedGroupName();
  });

  readonly isPriceUnified = computed<boolean>(() => {
    const groupId = this.productGroupId();
    if (!groupId) {
      return false;
    }
    const storeGroup = this.hierarchyStore.groupById().get(groupId);
    if (storeGroup) {
      return Boolean(storeGroup.isPriceUnified);
    }
    return this.loadedGroupPriceUnified();
  });

  // Pricing derived signals
  readonly hasBuyingPriceChanged = computed<boolean>(() => {
    const initial = this.initialBuyingPrice();
    if (initial === null) {
      return false;
    }
    return Math.abs(this.buyingPrice() - initial) > PRICE_EPSILON;
  });

  readonly canPreviewMarkupRecalc = computed<boolean>(() => {
    return (
      this.isEditMode() &&
      this.hasBuyingPriceChanged() &&
      this.expectedMarkupPercentage() !== null &&
      this.buyingPrice() >= 0
    );
  });

  readonly markupPreviewSellingPrice = computed<number | null>(() => {
    const markup = this.expectedMarkupPercentage();
    if (markup === null) {
      return null;
    }
    return calculateSellingFromPercentage(this.buyingPrice(), markup);
  });

  readonly effectivePreviewSellingPrice = computed<number>(() => {
    if (this.recalculateSellingPriceFromMarkup() && this.canPreviewMarkupRecalc()) {
      return this.markupPreviewSellingPrice() ?? this.sellingPrice();
    }
    return this.sellingPrice();
  });

  readonly hasSellingPriceChanged = computed<boolean>(() => {
    const initial = this.initialSellingPrice();
    if (initial === null) {
      return false;
    }
    return Math.abs(this.effectivePreviewSellingPrice() - initial) > PRICE_EPSILON;
  });

  readonly profitAmount = computed<number>(() =>
    calculateProfitAmount(this.buyingPrice(), this.effectivePreviewSellingPrice())
  );

  readonly profitPercentage = computed<number | null>(() =>
    calculateProfitPercentage(this.buyingPrice(), this.effectivePreviewSellingPrice())
  );

  readonly isLossPricing = computed<boolean>(
    () =>
      this.buyingPrice() > 0 &&
      isSellingBelowBuying(this.buyingPrice(), this.effectivePreviewSellingPrice())
  );

  readonly lossAmount = computed<number>(() =>
    this.isLossPricing()
      ? roundMoney(this.buyingPrice() - this.effectivePreviewSellingPrice())
      : 0
  );

  readonly requiresLossAcknowledgment = computed<boolean>(
    () => this.isLossPricing() && !this.lossAcknowledged()
  );

  // Validation
  readonly validationErrors = computed<string[]>(() => {
    const errors: string[] = [];

    if (!this.name().trim()) {
      errors.push('اسم المنتج مطلوب');
    } else if (this.name().trim().length > 500) {
      errors.push('اسم المنتج يجب ألا يتجاوز 500 حرف');
    }

    if (this.buyingPrice() < 0) {
      errors.push('سعر الشراء يجب أن يكون صفراً أو أكبر');
    }
    if (this.sellingPrice() < 0) {
      errors.push('سعر البيع يجب أن يكون صفراً أو أكبر');
    }

    const minStock = this.minStockLevel();
    const maxStock = this.maxStockLevel();
    if (minStock !== null && minStock < 0) {
      errors.push('الحد الأدنى للمخزون لا يمكن أن يكون سالباً');
    }
    if (maxStock !== null && maxStock < 0) {
      errors.push('الحد الأقصى للمخزون لا يمكن أن يكون سالباً');
    }
    if (minStock !== null && maxStock !== null && maxStock < minStock) {
      errors.push('الحد الأقصى للمخزون يجب أن يكون أكبر من أو يساوي الحد الأدنى');
    }

    const barcodeRows = this.barcodes();
    if (barcodeRows.length === 0) {
      errors.push('يجب إضافة باركود واحد على الأقل');
    } else {
      const seen = new Set<string>();
      let primaryCount = 0;
      for (const row of barcodeRows) {
        const trimmed = row.barcode.trim();
        if (!trimmed) {
          errors.push('جميع صفوف الباركود يجب أن تحتوي على قيمة');
          break;
        }
        const key = trimmed.toLowerCase();
        if (seen.has(key)) {
          errors.push(`الباركود مكرر: ${trimmed}`);
          break;
        }
        seen.add(key);
        if (row.isPrimary) {
          primaryCount++;
        }
      }
      if (primaryCount !== 1) {
        errors.push('يجب تحديد باركود رئيسي واحد بالضبط');
      }
    }

    if (this.hasConversion()) {
      const rows = this.conversions();
      for (const conv of rows) {
        if (!conv.parentProductId) {
          errors.push('يرجى اختيار منتج الجملة لكل صف تحويل');
          break;
        }
        if (this.productId() && conv.parentProductId === this.productId()) {
          errors.push('لا يمكن اختيار نفس المنتج كمنتج جملة في التحويل');
          break;
        }
        if (!Number.isInteger(conv.parentQuantity) || conv.parentQuantity < 1) {
          errors.push('كمية منتج الجملة يجب أن تكون عدداً صحيحاً (1 فأكثر)');
          break;
        }
        if (!Number.isInteger(conv.childQuantity) || conv.childQuantity < 1) {
          errors.push('عدد قطع التجزئة يجب أن يكون عدداً صحيحاً (1 فأكثر)');
          break;
        }
      }
    }

    if (this.hasMaterials()) {
      const rows = this.materials();
      for (const mat of rows) {
        if (!mat.productId) {
          errors.push('يرجى اختيار المادة لكل صف في المكونات');
          break;
        }
        if (this.productId() && mat.productId === this.productId()) {
          errors.push('لا يمكن إضافة المنتج نفسه كمكوّن داخله');
          break;
        }
        if (!Number.isFinite(mat.quantity) || mat.quantity < 0.001) {
          errors.push('كمية المكوّن يجب أن تكون 0.001 على الأقل');
          break;
        }
      }
    }

    return errors;
  });

  readonly isValid = computed(() => this.validationErrors().length === 0);

  // Lifecycle & Hydration
  resetForCreate(initial?: InitialHierarchySelection): void {
    this.productId.set(null);
    this.isDirty.set(false);
    this.name.set('');
    this.code.set('');
    this.type.set('inventory');
    this.status.set('active');

    const groupId = initial?.productGroupId ?? null;
    const resolvedBrand =
      initial?.brandId ?? (groupId ? this.hierarchyStore.getBrandIdForGroup(groupId) : null);
    const resolvedCat =
      initial?.categoryId ??
      (groupId ? this.hierarchyStore.getCategoryIdForGroup(groupId) : null);

    this.categoryId.set(resolvedCat);
    this.brandId.set(resolvedBrand);
    this.productGroupId.set(groupId);
    this.loadedGroupName.set(null);
    this.loadedGroupPriceUnified.set(false);

    this.minStockLevel.set(null);
    this.maxStockLevel.set(null);
    this.imageUrl.set('');

    this.buyingPrice.set(0);
    this.sellingPrice.set(0);
    this.baseBuyingPrice.set(0);
    this.baseSellingPrice.set(0);
    this.isCustomPrice.set(false);
    this.expectedMarkupPercentage.set(null);
    this.recalculateSellingPriceFromMarkup.set(false);
    this.initialBuyingPrice.set(null);
    this.initialSellingPrice.set(null);

    this.stockQuantity.set(0);
    this.activeTypingField.set(null);
    this.frozenTypingText.set('');
    this.lossAcknowledged.set(false);

    this.barcodes.set([{ id: null, barcode: '', isPrimary: true }]);
    this.hasConversion.set(false);
    this.conversions.set([]);
    this.hasMaterials.set(false);
    this.materials.set([]);
  }

  hydrateFromDetail(detail: ProductManageDetailDto): void {
    this.productId.set(detail.id);
    this.isDirty.set(false);
    this.name.set(detail.name ?? '');
    this.code.set(detail.code ?? '');
    this.type.set(detail.type ?? 'inventory');
    this.status.set(detail.status === 'deleted' ? 'inactive' : (detail.status ?? 'active'));

    const groupId = detail.productGroupId ?? null;
    const resolvedBrand = this.hierarchyStore.getBrandIdForGroup(groupId);
    const resolvedCategory =
      detail.categoryId ?? this.hierarchyStore.getCategoryIdForGroup(groupId);

    this.categoryId.set(resolvedCategory);
    this.brandId.set(resolvedBrand);
    this.productGroupId.set(groupId);
    this.loadedGroupName.set(detail.productGroupName ?? null);
    this.loadedGroupPriceUnified.set(Boolean(detail.isPriceUnified));

    this.minStockLevel.set(detail.minStockLevel != null ? Number(detail.minStockLevel) : null);
    this.maxStockLevel.set(detail.maxStockLevel != null ? Number(detail.maxStockLevel) : null);
    this.imageUrl.set(detail.imageUrl ?? '');

    const applicableBuying = roundMoney(Number(detail.applicableBuyingPrice) || 0);
    const effectiveSelling = roundMoney(Number(detail.effectiveSellingPrice) || 0);
    const baseBuying = roundMoney(Number(detail.baseBuyingPrice) || 0);
    const baseSelling = roundMoney(Number(detail.baseSellingPrice) || 0);

    this.buyingPrice.set(applicableBuying);
    this.sellingPrice.set(effectiveSelling);
    this.baseBuyingPrice.set(baseBuying);
    this.baseSellingPrice.set(baseSelling);
    this.isCustomPrice.set(Boolean(detail.isCustomPrice));
    this.expectedMarkupPercentage.set(
      detail.expectedMarkupPercentage != null ? roundMoney(Number(detail.expectedMarkupPercentage)) : null
    );
    this.recalculateSellingPriceFromMarkup.set(false);
    this.initialBuyingPrice.set(applicableBuying);
    this.initialSellingPrice.set(effectiveSelling);

    this.stockQuantity.set(Number(detail.stockQuantity) || 0);
    this.activeTypingField.set(null);
    this.frozenTypingText.set('');
    this.lossAcknowledged.set(false);

    // Barcodes preserving UUID ids
    const mappedBarcodes: ManageBarcodeRow[] = (detail.barcodes ?? []).map((b) => ({
      id: b.id ?? null,
      barcode: b.barcode ?? '',
      isPrimary: Boolean(b.isPrimary)
    }));
    if (mappedBarcodes.length === 0) {
      mappedBarcodes.push({ id: null, barcode: '', isPrimary: true });
    } else if (!mappedBarcodes.some((b) => b.isPrimary)) {
      mappedBarcodes[0].isPrimary = true;
    }
    this.barcodes.set(mappedBarcodes);

    // Conversions
    const mappedConversions: ManageConversionRow[] = (detail.conversions ?? []).map((c) => ({
      parentProductId: c.parentProductId,
      parentProductName:
        c.parentProductName ||
        this.catalogStore.findById(c.parentProductId)?.name ||
        '',
      parentQuantity: Math.max(1, Math.round(Number(c.parentQuantity) || 1)),
      childQuantity: Math.max(1, Math.round(Number(c.childQuantity) || 1)),
      isDefault: Boolean(c.isDefault)
    }));
    this.conversions.set(mappedConversions);
    this.hasConversion.set(Boolean(detail.hasConversion) && mappedConversions.length > 0);

    // Materials — resolve materialName from ProductCatalogStore (fixes V1 blank-name bug)
    const mappedMaterials: ManageMaterialRow[] = (detail.materials ?? []).map((m) => ({
      productId: m.productId,
      materialName: this.catalogStore.findById(m.productId)?.name || 'منتج غير معروف',
      quantity: Number(m.quantity) || 1
    }));
    this.materials.set(mappedMaterials);
    this.hasMaterials.set(Boolean(detail.hasMaterials) && mappedMaterials.length > 0);
  }

  /**
   * Re-resolves brandId/categoryId and composition materialNames once catalog/hierarchy finish loading.
   */
  syncResolvedNamesFromStores(): void {
    const groupId = this.productGroupId();
    if (groupId && !this.brandId()) {
      const resolvedBrand = this.hierarchyStore.getBrandIdForGroup(groupId);
      if (resolvedBrand) {
        this.brandId.set(resolvedBrand);
      }
    }
    if (groupId && !this.categoryId()) {
      const resolvedCat = this.hierarchyStore.getCategoryIdForGroup(groupId);
      if (resolvedCat) {
        this.categoryId.set(resolvedCat);
      }
    }

    this.materials.update((rows) => {
      let changed = false;
      const next = rows.map((row) => {
        const resolved = this.catalogStore.findById(row.productId)?.name;
        if (resolved && row.materialName !== resolved) {
          changed = true;
          return { ...row, materialName: resolved };
        }
        return row;
      });
      return changed ? next : rows;
    });

    this.conversions.update((rows) => {
      let changed = false;
      const next = rows.map((row) => {
        if (!row.parentProductName) {
          const resolved = this.catalogStore.findById(row.parentProductId)?.name;
          if (resolved) {
            changed = true;
            return { ...row, parentProductName: resolved };
          }
        }
        return row;
      });
      return changed ? next : rows;
    });
  }

  applyResetPriceResult(result: BranchPriceResponseDto): void {
    const nextSelling = roundMoney(Number(result.effectiveSellingPrice) || 0);
    const nextBase = roundMoney(Number(result.baseSellingPrice) || 0);
    this.sellingPrice.set(nextSelling);
    this.baseSellingPrice.set(nextBase);
    this.initialSellingPrice.set(nextSelling);
    this.isCustomPrice.set(Boolean(result.isCustomPrice));
    this.expectedMarkupPercentage.set(
      result.expectedMarkupPercentage != null
        ? roundMoney(Number(result.expectedMarkupPercentage))
        : null
    );
    this.recalculateSellingPriceFromMarkup.set(false);
    this.lossAcknowledged.set(false);
  }

  // Hierarchy setters (cascading)
  selectCategory(categoryId: string | null): void {
    if (this.categoryId() === categoryId) {
      return;
    }
    this.categoryId.set(categoryId);
    this.brandId.set(null);
    this.productGroupId.set(null);
    this.loadedGroupName.set(null);
    this.loadedGroupPriceUnified.set(false);
    this.isDirty.set(true);
  }

  selectBrand(brandId: string | null): void {
    if (this.brandId() === brandId) {
      return;
    }
    this.brandId.set(brandId);
    this.productGroupId.set(null);
    this.loadedGroupName.set(null);
    this.loadedGroupPriceUnified.set(false);
    this.isDirty.set(true);
  }

  selectProductGroup(groupId: string | null): void {
    this.productGroupId.set(groupId);
    if (groupId) {
      const catId = this.hierarchyStore.getCategoryIdForGroup(groupId);
      const bId = this.hierarchyStore.getBrandIdForGroup(groupId);
      if (catId) {
        this.categoryId.set(catId);
      }
      if (bId) {
        this.brandId.set(bId);
      }
    }
    this.isDirty.set(true);
  }

  // Pricing Typing-Freeze UX
  getPricingDisplayValue(field: PricingTypingField): string {
    if (this.activeTypingField() === field) {
      return this.frozenTypingText();
    }
    switch (field) {
      case 'buying':
        return this.formatNumberInput(this.buyingPrice());
      case 'selling':
        return this.formatNumberInput(this.effectivePreviewSellingPrice());
      case 'profitPct': {
        const pct = this.profitPercentage();
        return pct !== null ? this.formatNumberInput(pct) : '';
      }
      case 'profitAmount':
        return this.formatNumberInput(this.profitAmount());
    }
  }

  beginTyping(field: PricingTypingField): void {
    this.activeTypingField.set(field);
    this.frozenTypingText.set(this.getUnfrozenText(field));
  }

  handlePricingInput(field: PricingTypingField, rawValue: string): void {
    this.activeTypingField.set(field);
    this.frozenTypingText.set(rawValue);
    this.isDirty.set(true);

    const trimmed = rawValue.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.') {
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      return;
    }

    switch (field) {
      case 'buying': {
        const safeBuying = Math.max(0, roundMoney(parsed));
        this.buyingPrice.set(safeBuying);
        this.lossAcknowledged.set(false);
        break;
      }
      case 'selling': {
        const safeSelling = Math.max(0, roundMoney(parsed));
        this.recalculateSellingPriceFromMarkup.set(false);
        this.sellingPrice.set(safeSelling);
        this.lossAcknowledged.set(false);
        break;
      }
      case 'profitPct': {
        if (this.buyingPrice() > 0) {
          this.recalculateSellingPriceFromMarkup.set(false);
          const nextSelling = Math.max(0, calculateSellingFromPercentage(this.buyingPrice(), parsed));
          this.sellingPrice.set(nextSelling);
          this.lossAcknowledged.set(false);
        }
        break;
      }
      case 'profitAmount': {
        this.recalculateSellingPriceFromMarkup.set(false);
        const nextSelling = Math.max(0, roundMoney(this.buyingPrice() + parsed));
        this.sellingPrice.set(nextSelling);
        this.lossAcknowledged.set(false);
        break;
      }
    }
  }

  endTyping(field: PricingTypingField): void {
    if (this.activeTypingField() === field) {
      this.activeTypingField.set(null);
      this.frozenTypingText.set('');
    }
  }

  toggleRecalculateFromMarkup(enabled: boolean): void {
    this.recalculateSellingPriceFromMarkup.set(enabled);
    if (enabled && this.markupPreviewSellingPrice() !== null) {
      this.sellingPrice.set(this.markupPreviewSellingPrice()!);
    }
    this.lossAcknowledged.set(false);
    this.isDirty.set(true);
  }

  acknowledgeLoss(): void {
    this.lossAcknowledged.set(true);
  }

  // Barcodes mutations
  addBarcodeRow(): void {
    this.barcodes.update((rows) => [...rows, { id: null, barcode: '', isPrimary: rows.length === 0 }]);
    this.isDirty.set(true);
  }

  updateBarcodeValue(index: number, value: string): void {
    this.barcodes.update((rows) =>
      rows.map((row, idx) => (idx === index ? { ...row, barcode: value } : row))
    );
    this.isDirty.set(true);
  }

  setPrimaryBarcode(index: number): void {
    this.barcodes.update((rows) =>
      rows.map((row, idx) => ({ ...row, isPrimary: idx === index }))
    );
    this.isDirty.set(true);
  }

  removeBarcodeRow(index: number): void {
    this.barcodes.update((rows) => {
      if (rows.length <= 1) {
        return rows;
      }
      const next = rows.filter((_, idx) => idx !== index);
      if (!next.some((r) => r.isPrimary) && next.length > 0) {
        next[0] = { ...next[0], isPrimary: true };
      }
      return next;
    });
    this.isDirty.set(true);
  }

  // Conversions mutations
  addConversionRow(): void {
    this.hasConversion.set(true);
    this.conversions.update((rows) => [
      ...rows,
      {
        parentProductId: '',
        parentProductName: '',
        parentQuantity: 1,
        childQuantity: 1,
        isDefault: rows.length === 0
      }
    ]);
    this.isDirty.set(true);
  }

  setConversionParent(index: number, parentId: string, parentName: string): void {
    this.conversions.update((rows) =>
      rows.map((row, idx) =>
        idx === index ? { ...row, parentProductId: parentId, parentProductName: parentName } : row
      )
    );
    this.isDirty.set(true);
  }

  updateConversionQuantity(
    index: number,
    field: 'parentQuantity' | 'childQuantity',
    rawValue: string
  ): void {
    const parsed = Number(rawValue);
    const safeInt = Number.isFinite(parsed) ? Math.floor(parsed) : 0;
    this.conversions.update((rows) =>
      rows.map((row, idx) => (idx === index ? { ...row, [field]: safeInt } : row))
    );
    this.isDirty.set(true);
  }

  setDefaultConversion(index: number): void {
    this.conversions.update((rows) =>
      rows.map((row, idx) => ({ ...row, isDefault: idx === index }))
    );
    this.isDirty.set(true);
  }

  removeConversionRow(index: number): void {
    this.conversions.update((rows) => {
      const next = rows.filter((_, idx) => idx !== index);
      if (next.length === 0) {
        this.hasConversion.set(false);
        return next;
      }
      if (!next.some((r) => r.isDefault)) {
        next[0] = { ...next[0], isDefault: true };
      }
      return next;
    });
    this.isDirty.set(true);
  }

  // Composition / Materials mutations
  toggleMaterialsEnabled(enabled: boolean): void {
    this.hasMaterials.set(enabled);
    if (!enabled) {
      this.materials.set([]);
    }
    this.isDirty.set(true);
  }

  addMaterialRow(): void {
    this.hasMaterials.set(true);
    this.materials.update((rows) => [
      ...rows,
      { productId: '', materialName: '', quantity: 1 }
    ]);
    this.isDirty.set(true);
  }

  setMaterialProduct(index: number, productId: string, materialName: string): void {
    this.materials.update((rows) =>
      rows.map((row, idx) =>
        idx === index ? { ...row, productId, materialName } : row
      )
    );
    this.isDirty.set(true);
  }

  updateMaterialQuantity(index: number, rawValue: string): void {
    const parsed = Number(rawValue);
    this.materials.update((rows) =>
      rows.map((row, idx) =>
        idx === index ? { ...row, quantity: Number.isFinite(parsed) ? parsed : 0 } : row
      )
    );
    this.isDirty.set(true);
  }

  removeMaterialRow(index: number): void {
    this.materials.update((rows) => rows.filter((_, idx) => idx !== index));
    this.isDirty.set(true);
  }

  // Save payload builder
  buildSaveRequest(propagateGroupSellingPrice = false): ProductManageSaveRequest {
    const shouldRecalc =
      this.isEditMode() &&
      this.recalculateSellingPriceFromMarkup() &&
      this.canPreviewMarkupRecalc();

    const activeConversions = this.hasConversion() ? this.conversions() : [];
    const activeMaterials = this.hasMaterials() ? this.materials() : [];

    return {
      code: this.code().trim() || null,
      name: this.name().trim(),
      type: this.type(),
      status: this.status(),
      buyingPrice: roundMoney(this.buyingPrice()),
      sellingPrice: shouldRecalc ? null : roundMoney(this.sellingPrice()),
      minStockLevel: this.minStockLevel(),
      maxStockLevel: this.maxStockLevel(),
      imageUrl: this.imageUrl().trim() || null,
      categoryId: this.categoryId(),
      productGroupId: this.productGroupId(),
      barcodes: this.barcodes().map((row) => ({
        id: row.id,
        barcode: row.barcode.trim(),
        isPrimary: row.isPrimary
      })),
      hasConversion: activeConversions.length > 0,
      conversions: activeConversions.map((c) => ({
        parentProductId: c.parentProductId,
        parentQuantity: Math.max(1, Math.floor(c.parentQuantity)),
        childQuantity: Math.max(1, Math.floor(c.childQuantity)),
        isDefault: c.isDefault
      })),
      hasMaterials: activeMaterials.length > 0,
      materials: activeMaterials.map((m) => ({
        productId: m.productId,
        quantity: m.quantity
      })),
      propagateGroupSellingPrice,
      recalculateSellingPriceFromMarkup: shouldRecalc
    };
  }

  private getUnfrozenText(field: PricingTypingField): string {
    switch (field) {
      case 'buying':
        return this.formatNumberInput(this.buyingPrice());
      case 'selling':
        return this.formatNumberInput(this.effectivePreviewSellingPrice());
      case 'profitPct': {
        const pct = this.profitPercentage();
        return pct !== null ? this.formatNumberInput(pct) : '';
      }
      case 'profitAmount':
        return this.formatNumberInput(this.profitAmount());
    }
  }

  private formatNumberInput(value: number): string {
    if (!Number.isFinite(value)) {
      return '0';
    }
    return String(roundMoney(value));
  }
}
