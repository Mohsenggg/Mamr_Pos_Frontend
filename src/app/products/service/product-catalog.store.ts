import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, map, of, shareReplay, tap, throwError } from 'rxjs';
import { roundQuantity } from '../../common/utils/stock.utils';
import { environment } from '../../../environments/environment';
import { CatalogProduct, ProductStatus, ProductType, RefillOption, RefillProductDto } from '../product.models';

const CACHE_TTL_MS = 5 * 60 * 1000;

@Injectable({
  providedIn: 'root'
})
export class ProductCatalogStore {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = `${environment.apiUrl}/products`;

  private readonly _products = signal<CatalogProduct[]>([]);
  private readonly _isLoading = signal<boolean>(false);
  private readonly _lastLoadedAt = signal<number | null>(null);
  private readonly _error = signal<string | null>(null);

  readonly products = this._products.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly isLoaded = computed(() => this._lastLoadedAt() !== null);
  readonly error = this._error.asReadonly();
  readonly totalCount = computed(() => this._products().length);

  readonly idIndex = computed(() => {
    const map = new Map<string, CatalogProduct>();
    for (const product of this._products()) {
      map.set(product.id, product);
    }
    return map;
  });

  // O(1) lookup across ALL active barcodes[] plus primaryBarcode
  readonly barcodeIndex = computed(() => {
    const map = new Map<string, CatalogProduct>();
    for (const product of this._products()) {
      if (product.primaryBarcode) {
        const key = product.primaryBarcode.trim().toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, product);
        }
      }
      for (const barcode of product.barcodes) {
        const key = barcode.trim().toLowerCase();
        if (key && !map.has(key)) {
          map.set(key, product);
        }
      }
    }
    return map;
  });

  private inFlightLoad$: Observable<CatalogProduct[]> | null = null;

  loadCatalog(forceRefresh = false): Observable<CatalogProduct[]> {
    const lastLoaded = this._lastLoadedAt();
    if (!forceRefresh && lastLoaded !== null && Date.now() - lastLoaded < CACHE_TTL_MS) {
      return of(this._products());
    }

    if (!forceRefresh && this.inFlightLoad$) {
      return this.inFlightLoad$;
    }

    this._isLoading.set(true);
    this._error.set(null);

    const request$ = this.http.get<CatalogProduct[]>(`${this.apiUrl}/all-products`).pipe(
      map((list) => this.syncParentStockInCatalog((list ?? []).map((dto) => this.normalizeProduct(dto)))),
      tap((products) => {
        this._products.set(products);
        this._lastLoadedAt.set(Date.now());
        this._isLoading.set(false);
      }),
      catchError((err) => {
        this._error.set('تعذر تحميل قائمة المنتجات');
        this._isLoading.set(false);
        return throwError(() => err);
      }),
      finalize(() => {
        if (this.inFlightLoad$ === request$) {
          this.inFlightLoad$ = null;
        }
      }),
      shareReplay(1)
    );

    this.inFlightLoad$ = request$;
    return request$;
  }

  findById(id: string | null | undefined): CatalogProduct | undefined {
    if (!id) {
      return undefined;
    }
    return this.idIndex().get(id);
  }

  findByBarcode(barcode: string | null | undefined): CatalogProduct | undefined {
    if (!barcode) {
      return undefined;
    }
    const key = barcode.trim().toLowerCase();
    return key ? this.barcodeIndex().get(key) : undefined;
  }

  adjustStock(productId: string, delta: number): void {
    if (!productId || !Number.isFinite(delta) || delta === 0) {
      return;
    }

    this._products.update((current) => {
      let changed = false;
      const next = current.map((product) => {
        if (product.id !== productId) {
          return product;
        }
        changed = true;
        const updatedQty = this.roundQuantity(Math.max(0, product.stockQuantity + delta));
        return { ...product, stockQuantity: updatedQty };
      });
      return changed ? this.syncParentStockInCatalog(next) : current;
    });
  }

  setStockBalance(
    productId: string,
    stockQuantity: number,
    applicableBuyingPrice?: number | null
  ): void {
    if (!productId || !Number.isFinite(stockQuantity)) {
      return;
    }

    const normalizedQty = this.roundQuantity(Math.max(0, stockQuantity));
    const hasBuyingPrice =
      applicableBuyingPrice != null && Number.isFinite(applicableBuyingPrice);

    this._products.update((current) => {
      let changed = false;
      const next = current.map((product) => {
        if (product.id !== productId) {
          return product;
        }
        changed = true;
        return {
          ...product,
          stockQuantity: normalizedQty,
          applicableBuyingPrice: hasBuyingPrice
            ? Math.round((applicableBuyingPrice + Number.EPSILON) * 100) / 100
            : product.applicableBuyingPrice
        };
      });
      return changed ? this.syncParentStockInCatalog(next) : current;
    });
  }

  removeProduct(productId: string): void {
    if (!productId) {
      return;
    }

    this._products.update((current) => {
      const remaining = current.filter((product) => product.id !== productId);
      if (remaining.length === current.length) {
        return current;
      }

      return remaining.map((product) => {
        if (!product.refillOptions.some((opt) => opt.parentProductId === productId)) {
          return product;
        }
        return {
          ...product,
          refillOptions: product.refillOptions.filter(
            (opt) => opt.parentProductId !== productId
          )
        };
      });
    });
  }

  /**
   * Synchronizes child stock/pricing, parent stock, all barcode aliases, and sibling
   * refillOptions[].parentStock atomically in memory after a refill execution.
   */
  applyRefillUpdate(
    updatedChild: RefillProductDto,
    parentId: string,
    newParentStock: number
  ): CatalogProduct {
    const normalizedParentStock = this.roundQuantity(Math.max(0, newParentStock));
    let resolvedChild: CatalogProduct | null = null;

    this._products.update((current) => {
      let foundChild = false;
      const mapped = current.map((product) => {
        if (product.id === updatedChild.id) {
          foundChild = true;
          resolvedChild = this.mergeRefillChild(product, updatedChild);
          return resolvedChild;
        }
        if (product.id === parentId) {
          return { ...product, stockQuantity: normalizedParentStock };
        }
        return product;
      });

      if (!foundChild) {
        resolvedChild = this.normalizeProduct({
          ...updatedChild,
          categoryId: null,
          manufacturerId: null,
          productGroupId: null,
          status: 'active',
          type: 'inventory'
        });
        mapped.push(resolvedChild);
      }

      return this.syncParentStockInCatalog(mapped, parentId, normalizedParentStock);
    });

    return resolvedChild!;
  }

  invalidate(): void {
    this._lastLoadedAt.set(null);
  }

  private mergeRefillChild(existing: CatalogProduct, updated: RefillProductDto): CatalogProduct {
    const barcodes = this.normalizeBarcodes(updated.primaryBarcode, updated.barcodes);
    return {
      ...existing,
      code: updated.code ?? existing.code,
      primaryBarcode: updated.primaryBarcode ?? barcodes[0] ?? existing.primaryBarcode,
      barcodes: barcodes.length > 0 ? barcodes : existing.barcodes,
      name: updated.name || existing.name,
      effectiveSellingPrice: Number(updated.effectiveSellingPrice) || 0,
      baseSellingPrice: Number(updated.baseSellingPrice) || 0,
      isCustomPrice: Boolean(updated.isCustomPrice),
      applicableBuyingPrice: Number(updated.applicableBuyingPrice) || 0,
      expectedMarkupPercentage:
        updated.expectedMarkupPercentage != null ? Number(updated.expectedMarkupPercentage) : null,
      stockQuantity: this.roundQuantity(Number(updated.stockQuantity) || 0),
      refillOptions: Array.isArray(updated.refillOptions)
        ? updated.refillOptions.map((opt) => this.normalizeRefillOption(opt))
        : existing.refillOptions
    };
  }

  private syncParentStockInCatalog(
    products: CatalogProduct[],
    explicitParentId?: string,
    explicitParentStock?: number
  ): CatalogProduct[] {
    const stockById = new Map<string, number>();
    for (const product of products) {
      stockById.set(product.id, product.stockQuantity);
    }
    if (explicitParentId && explicitParentStock !== undefined) {
      stockById.set(explicitParentId, explicitParentStock);
    }

    let hasChanges = false;
    const next = products.map((product) => {
      if (!product.refillOptions || product.refillOptions.length === 0) {
        return product;
      }

      let optionsChanged = false;
      const updatedOptions = product.refillOptions.map((opt) => {
        const liveParentStock = stockById.get(opt.parentProductId);
        if (liveParentStock !== undefined && opt.parentStock !== liveParentStock) {
          optionsChanged = true;
          return { ...opt, parentStock: liveParentStock };
        }
        return opt;
      });

      if (optionsChanged) {
        hasChanges = true;
        return { ...product, refillOptions: updatedOptions };
      }
      return product;
    });

    return hasChanges ? next : products;
  }

  private normalizeProduct(dto: CatalogProduct): CatalogProduct {
    const primaryBarcode = dto.primaryBarcode ? dto.primaryBarcode.trim() : null;
    const barcodes = this.normalizeBarcodes(primaryBarcode, dto.barcodes);

    return {
      id: String(dto.id),
      code: dto.code ? dto.code.trim() : null,
      primaryBarcode: primaryBarcode || barcodes[0] || null,
      barcodes,
      name: dto.name ?? '',
      effectiveSellingPrice: Number(dto.effectiveSellingPrice) || 0,
      baseSellingPrice: Number(dto.baseSellingPrice) || 0,
      isCustomPrice: Boolean(dto.isCustomPrice),
      applicableBuyingPrice: Number(dto.applicableBuyingPrice) || 0,
      expectedMarkupPercentage:
        dto.expectedMarkupPercentage != null ? Number(dto.expectedMarkupPercentage) : null,
      stockQuantity: this.roundQuantity(Number(dto.stockQuantity) || 0),
      categoryId: dto.categoryId ?? null,
      manufacturerId: dto.manufacturerId ?? null,
      productGroupId: dto.productGroupId ?? null,
      status: (String(dto.status ?? 'active').toLowerCase() as ProductStatus) || 'active',
      type: (String(dto.type ?? 'inventory').toLowerCase() as ProductType) || 'inventory',
      refillOptions: Array.isArray(dto.refillOptions)
        ? dto.refillOptions.map((opt) => this.normalizeRefillOption(opt))
        : []
    };
  }

  private normalizeRefillOption(opt: RefillOption): RefillOption {
    return {
      parentProductId: String(opt.parentProductId),
      parentProductName: opt.parentProductName ?? '',
      parentQuantity: Number(opt.parentQuantity) || 1,
      childQuantity: Number(opt.childQuantity) || 1,
      parentStock: this.roundQuantity(Number(opt.parentStock) || 0),
      isDefault: Boolean(opt.isDefault)
    };
  }

  private normalizeBarcodes(primary: string | null | undefined, rawBarcodes: string[] | null | undefined): string[] {
    const unique: string[] = [];
    const seen = new Set<string>();

    const add = (value: string | null | undefined) => {
      if (!value) {
        return;
      }
      const trimmed = value.trim();
      const key = trimmed.toLowerCase();
      if (trimmed && !seen.has(key)) {
        seen.add(key);
        unique.push(trimmed);
      }
    };

    add(primary);
    if (Array.isArray(rawBarcodes)) {
      for (const barcode of rawBarcodes) {
        add(barcode);
      }
    }
    return unique;
  }

  private roundQuantity(value: number): number {
    return roundQuantity(value);
  }
}
