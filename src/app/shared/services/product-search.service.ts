import { Injectable } from '@angular/core';

export type StockFilter = 'all' | 'in_stock' | 'out_of_stock';

export interface SharedProduct {
  id: number;
  name: string;
  barcode: string;
  sellingPrice: number;
  stockQuantity: number;
  isActive?: boolean;
}

export interface ProductSearchFilters {
  query: string;
  name?: string;
  code?: string;
  priceMin?: number | null;
  priceMax?: number | null;
  stockStatus?: StockFilter;
}

interface IndexedProduct<T extends SharedProduct> {
  product: T;
  nameLower: string;
  barcodeLower: string;
}

interface ProductSearchIndex<T extends SharedProduct> {
  sourceLength: number;
  activeProducts: T[];
  entries: IndexedProduct<T>[];
  barcodeMap: Map<string, T>;
}

@Injectable({ providedIn: 'root' })
export class ProductSearchService {
  private readonly indexCache = new WeakMap<readonly SharedProduct[], ProductSearchIndex<SharedProduct>>();

  /**
   * Pre-builds the in-memory search index for a product list so subsequent
   * lookups and popup opens execute with zero scanning overhead.
   */
  warmIndex<T extends SharedProduct>(products: T[] | null | undefined): void {
    if (!products || products.length === 0) return;
    this.getIndex(products);
  }

  findExactByCode<T extends SharedProduct>(products: T[], code: string): T | undefined {
    const term = code.trim().toLowerCase();
    if (!term || !products || products.length === 0) return undefined;
    return this.getIndex(products).barcodeMap.get(term);
  }

  filterProducts<T extends SharedProduct>(products: T[], filters: ProductSearchFilters): T[] {
    if (!products || products.length === 0) return [];

    const index = this.getIndex(products);
    const query = filters.query.trim().toLowerCase();
    const name = filters.name?.trim().toLowerCase() ?? '';
    const code = filters.code?.trim().toLowerCase() ?? '';
    const hasMinPrice = filters.priceMin != null && !isNaN(filters.priceMin);
    const hasMaxPrice = filters.priceMax != null && !isNaN(filters.priceMax);
    const stockStatus = filters.stockStatus ?? 'all';

    // Fast path: no active filter criteria -> return pre-filtered active list in O(1)
    if (!query && !name && !code && !hasMinPrice && !hasMaxPrice && stockStatus === 'all') {
      return index.activeProducts;
    }

    const minPrice = hasMinPrice ? filters.priceMin! : 0;
    const maxPrice = hasMaxPrice ? filters.priceMax! : 0;
    const result: T[] = [];
    const entries = index.entries;

    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const product = entry.product;

      if (query && !entry.nameLower.includes(query) && !entry.barcodeLower.includes(query)) {
        continue;
      }
      if (name && !entry.nameLower.includes(name)) {
        continue;
      }
      if (code && !entry.barcodeLower.includes(code)) {
        continue;
      }
      if (hasMinPrice && product.sellingPrice < minPrice) {
        continue;
      }
      if (hasMaxPrice && product.sellingPrice > maxPrice) {
        continue;
      }
      if (stockStatus === 'in_stock' && product.stockQuantity <= 0) {
        continue;
      }
      if (stockStatus === 'out_of_stock' && product.stockQuantity > 0) {
        continue;
      }

      result.push(product);
    }

    return result;
  }

  hasPartialMatches<T extends SharedProduct>(products: T[], query: string): boolean {
    const term = query.trim();
    if (!term || !products || products.length === 0) return false;
    if (this.findExactByCode(products, term)) return false;

    const termLower = term.toLowerCase();
    const entries = this.getIndex(products).entries;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].nameLower.includes(termLower) || entries[i].barcodeLower.includes(termLower)) {
        return true;
      }
    }
    return false;
  }

  private getIndex<T extends SharedProduct>(products: T[]): ProductSearchIndex<T> {
    const cached = this.indexCache.get(products) as ProductSearchIndex<T> | undefined;
    if (cached && cached.sourceLength === products.length) {
      return cached;
    }

    const activeProducts: T[] = [];
    const entries: IndexedProduct<T>[] = [];
    const barcodeMap = new Map<string, T>();

    for (let i = 0; i < products.length; i++) {
      const product = products[i];
      const barcodeLower = product.barcode ? product.barcode.toLowerCase() : '';
      if (barcodeLower && !barcodeMap.has(barcodeLower)) {
        barcodeMap.set(barcodeLower, product);
      }

      if (product.isActive !== false) {
        activeProducts.push(product);
        entries.push({
          product,
          nameLower: product.name ? product.name.toLowerCase() : '',
          barcodeLower
        });
      }
    }

    const built: ProductSearchIndex<T> = {
      sourceLength: products.length,
      activeProducts,
      entries,
      barcodeMap
    };
    this.indexCache.set(products, built);
    return built;
  }
}
