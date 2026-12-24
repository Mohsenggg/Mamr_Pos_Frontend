import { Injectable } from '@angular/core';
import { CatalogProduct } from '../product.models';

export type StockFilter = 'all' | 'in_stock' | 'out_of_stock';

export interface ProductSearchFilters {
  query: string;
  name?: string;
  code?: string;
  priceMin?: number | null;
  priceMax?: number | null;
  stockStatus?: StockFilter;
}

interface IndexedProduct {
  product: CatalogProduct;
  nameLower: string;
  codeLower: string;
  allBarcodesLower: string[];
}

interface ProductSearchIndex {
  sourceLength: number;
  activeProducts: CatalogProduct[];
  entries: IndexedProduct[];
  exactCodeMap: Map<string, CatalogProduct>;
}

@Injectable({
  providedIn: 'root'
})
export class ProductSearchService {
  private readonly indexCache = new WeakMap<readonly CatalogProduct[], ProductSearchIndex>();

  warmIndex(products: readonly CatalogProduct[] | null | undefined): void {
    if (!products || products.length === 0) {
      return;
    }
    this.getIndex(products);
  }

  findExactByCode(products: readonly CatalogProduct[], code: string): CatalogProduct | undefined {
    const term = code.trim().toLowerCase();
    if (!term || !products || products.length === 0) {
      return undefined;
    }
    return this.getIndex(products).exactCodeMap.get(term);
  }

  filterProducts(products: readonly CatalogProduct[], filters: ProductSearchFilters): CatalogProduct[] {
    if (!products || products.length === 0) {
      return [];
    }

    const index = this.getIndex(products);
    const query = filters.query.trim().toLowerCase();
    const name = filters.name?.trim().toLowerCase() ?? '';
    const code = filters.code?.trim().toLowerCase() ?? '';
    const hasMinPrice = filters.priceMin != null && !Number.isNaN(filters.priceMin);
    const hasMaxPrice = filters.priceMax != null && !Number.isNaN(filters.priceMax);
    const stockStatus = filters.stockStatus ?? 'all';

    if (!query && !name && !code && !hasMinPrice && !hasMaxPrice && stockStatus === 'all') {
      return index.activeProducts;
    }

    const minPrice = hasMinPrice ? filters.priceMin! : 0;
    const maxPrice = hasMaxPrice ? filters.priceMax! : 0;
    const result: CatalogProduct[] = [];

    for (const entry of index.entries) {
      const product = entry.product;

      if (query && !this.matchesQuery(entry, query)) {
        continue;
      }
      if (name && !entry.nameLower.includes(name)) {
        continue;
      }
      if (code && !this.matchesCode(entry, code)) {
        continue;
      }
      if (hasMinPrice && product.effectiveSellingPrice < minPrice) {
        continue;
      }
      if (hasMaxPrice && product.effectiveSellingPrice > maxPrice) {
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

  hasPartialMatches(products: readonly CatalogProduct[], query: string): boolean {
    const term = query.trim();
    if (!term || !products || products.length === 0) {
      return false;
    }
    if (this.findExactByCode(products, term)) {
      return false;
    }

    const termLower = term.toLowerCase();
    for (const entry of this.getIndex(products).entries) {
      if (this.matchesQuery(entry, termLower)) {
        return true;
      }
    }
    return false;
  }

  private matchesQuery(entry: IndexedProduct, queryLower: string): boolean {
    if (entry.nameLower.includes(queryLower) || entry.codeLower.includes(queryLower)) {
      return true;
    }
    return entry.allBarcodesLower.some((barcode) => barcode.includes(queryLower));
  }

  private matchesCode(entry: IndexedProduct, codeLower: string): boolean {
    if (entry.codeLower.includes(codeLower)) {
      return true;
    }
    return entry.allBarcodesLower.some((barcode) => barcode.includes(codeLower));
  }

  private getIndex(products: readonly CatalogProduct[]): ProductSearchIndex {
    const cached = this.indexCache.get(products);
    if (cached && cached.sourceLength === products.length) {
      return cached;
    }

    const activeProducts: CatalogProduct[] = [];
    const entries: IndexedProduct[] = [];
    const exactCodeMap = new Map<string, CatalogProduct>();

    for (const product of products) {
      const allBarcodesLower: string[] = [];
      const seen = new Set<string>();

      const registerBarcode = (raw: string | null | undefined) => {
        if (!raw) {
          return;
        }
        const normalized = raw.trim().toLowerCase();
        if (!normalized || seen.has(normalized)) {
          return;
        }
        seen.add(normalized);
        allBarcodesLower.push(normalized);
        if (!exactCodeMap.has(normalized)) {
          exactCodeMap.set(normalized, product);
        }
      };

      registerBarcode(product.primaryBarcode);
      for (const barcode of product.barcodes ?? []) {
        registerBarcode(barcode);
      }

      const codeLower = product.code ? product.code.trim().toLowerCase() : '';
      if (codeLower && !exactCodeMap.has(codeLower)) {
        exactCodeMap.set(codeLower, product);
      }

      if (product.status === 'active') {
        activeProducts.push(product);
        entries.push({
          product,
          nameLower: (product.name ?? '').toLowerCase(),
          codeLower,
          allBarcodesLower
        });
      }
    }

    const built: ProductSearchIndex = {
      sourceLength: products.length,
      activeProducts,
      entries,
      exactCodeMap
    };
    this.indexCache.set(products, built);
    return built;
  }
}
