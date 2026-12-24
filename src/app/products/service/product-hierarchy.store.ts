import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, map, of, shareReplay, tap, throwError } from 'rxjs';
import {
  BrandTreeNodeDto,
  CategoryTreeNodeDto,
  ProductGroupTreeNodeDto,
  ProductTreeResponseDto,
  ProductTreeStatisticsDto
} from '../product.models';
import { ProductApiService } from './product-api.service';

const CACHE_TTL_MS = 5 * 60 * 1000;

export interface HierarchyFilterOption {
  id: string;
  name: string;
  code: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  isVirtual?: boolean;
  isPriceUnified?: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class ProductHierarchyStore {
  private readonly api = inject(ProductApiService);

  private readonly _categories = signal<CategoryTreeNodeDto[]>([]);
  private readonly _statistics = signal<ProductTreeStatisticsDto | null>(null);
  private readonly _isLoading = signal<boolean>(false);
  private readonly _lastLoadedAt = signal<number | null>(null);
  private readonly _error = signal<string | null>(null);

  readonly categories = this._categories.asReadonly();
  readonly statistics = this._statistics.asReadonly();
  readonly isLoading = this._isLoading.asReadonly();
  readonly isLoaded = computed(() => this._lastLoadedAt() !== null);
  readonly error = this._error.asReadonly();

  readonly realCategories = computed<CategoryTreeNodeDto[]>(() =>
    this._categories().filter((cat) => !cat.isVirtual)
  );

  readonly categoryById = computed(() => {
    const map = new Map<string, CategoryTreeNodeDto>();
    for (const cat of this._categories()) {
      map.set(cat.id, cat);
    }
    return map;
  });

  readonly brandById = computed(() => {
    const map = new Map<string, BrandTreeNodeDto>();
    for (const cat of this._categories()) {
      for (const brand of cat.brands) {
        map.set(brand.id, brand);
      }
    }
    return map;
  });

  readonly groupById = computed(() => {
    const map = new Map<string, ProductGroupTreeNodeDto>();
    for (const cat of this._categories()) {
      for (const group of cat.directGroups) {
        map.set(group.id, group);
      }
      for (const brand of cat.brands) {
        for (const group of brand.groups) {
          map.set(group.id, group);
        }
      }
    }
    return map;
  });

  readonly groupToBrandMap = computed(() => {
    const map = new Map<string, string>();
    for (const cat of this._categories()) {
      for (const brand of cat.brands) {
        for (const group of brand.groups) {
          map.set(group.id, brand.id);
        }
      }
    }
    return map;
  });

  readonly groupToCategoryMap = computed(() => {
    const map = new Map<string, string>();
    for (const cat of this._categories()) {
      for (const group of cat.directGroups) {
        map.set(group.id, cat.id);
      }
      for (const brand of cat.brands) {
        for (const group of brand.groups) {
          map.set(group.id, cat.id);
        }
      }
    }
    return map;
  });

  private inFlightLoad$: Observable<CategoryTreeNodeDto[]> | null = null;

  loadHierarchy(forceRefresh = false): Observable<CategoryTreeNodeDto[]> {
    const lastLoaded = this._lastLoadedAt();
    if (!forceRefresh && lastLoaded !== null && Date.now() - lastLoaded < CACHE_TTL_MS) {
      return of(this._categories());
    }

    if (!forceRefresh && this.inFlightLoad$) {
      return this.inFlightLoad$;
    }

    this._isLoading.set(true);
    this._error.set(null);

    const request$ = this.api.getTreeSkeleton().pipe(
      map((response) => this.normalizeResponse(response)),
      tap(({ tree, statistics }) => {
        this._categories.set(tree);
        this._statistics.set(statistics);
        this._lastLoadedAt.set(Date.now());
        this._isLoading.set(false);
      }),
      map(({ tree }) => tree),
      catchError((err) => {
        this._error.set('تعذر تحميل هيكل التصنيفات');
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

  invalidate(): void {
    this._lastLoadedAt.set(null);
  }

  getCategoryOptions(): HierarchyFilterOption[] {
    return this.realCategories().map((cat) => ({
      id: cat.id,
      name: cat.name,
      code: cat.code,
      isVirtual: cat.isVirtual
    }));
  }

  getBrandsForCategories(selectedCategoryIds: readonly string[]): HierarchyFilterOption[] {
    const selectedSet = new Set(selectedCategoryIds);
    const hasFilter = selectedSet.size > 0;
    const result = new Map<string, HierarchyFilterOption>();

    for (const cat of this.realCategories()) {
      if (hasFilter && !selectedSet.has(cat.id)) {
        continue;
      }
      for (const brand of cat.brands) {
        if (!result.has(brand.id)) {
          result.set(brand.id, {
            id: brand.id,
            name: brand.name,
            code: brand.code,
            categoryId: brand.categoryId ?? cat.id
          });
        }
      }
    }

    return Array.from(result.values());
  }

  getGroupsForSelection(
    selectedCategoryIds: readonly string[],
    selectedBrandIds: readonly string[]
  ): HierarchyFilterOption[] {
    const categorySet = new Set(selectedCategoryIds);
    const brandSet = new Set(selectedBrandIds);
    const hasCategoryFilter = categorySet.size > 0;
    const hasBrandFilter = brandSet.size > 0;
    const result = new Map<string, HierarchyFilterOption>();

    for (const cat of this.realCategories()) {
      if (hasCategoryFilter && !categorySet.has(cat.id)) {
        continue;
      }

      if (!hasBrandFilter) {
        for (const group of cat.directGroups) {
          if (group.isVirtual || result.has(group.id)) {
            continue;
          }
          result.set(group.id, {
            id: group.id,
            name: group.name,
            code: group.code,
            categoryId: group.categoryId ?? cat.id,
            brandId: null,
            isVirtual: group.isVirtual,
            isPriceUnified: group.isPriceUnified
          });
        }
      }

      for (const brand of cat.brands) {
        if (hasBrandFilter && !brandSet.has(brand.id)) {
          continue;
        }
        for (const group of brand.groups) {
          if (group.isVirtual || result.has(group.id)) {
            continue;
          }
          result.set(group.id, {
            id: group.id,
            name: group.name,
            code: group.code,
            categoryId: group.categoryId ?? cat.id,
            brandId: group.brandId ?? brand.id,
            isVirtual: group.isVirtual,
            isPriceUnified: group.isPriceUnified
          });
        }
      }
    }

    return Array.from(result.values());
  }

  getBrandIdForGroup(groupId: string | null | undefined): string | null {
    if (!groupId) {
      return null;
    }
    return this.groupToBrandMap().get(groupId) ?? null;
  }

  getCategoryIdForGroup(groupId: string | null | undefined): string | null {
    if (!groupId) {
      return null;
    }
    return this.groupToCategoryMap().get(groupId) ?? null;
  }

  private normalizeResponse(response: ProductTreeResponseDto | null | undefined): ProductTreeResponseDto {
    const tree = Array.isArray(response?.tree)
      ? response.tree.map((cat) => this.normalizeCategory(cat))
      : [];
    return {
      tree,
      statistics: response?.statistics ?? null
    };
  }

  private normalizeCategory(cat: CategoryTreeNodeDto): CategoryTreeNodeDto {
    return {
      id: String(cat.id),
      code: cat.code ?? null,
      name: cat.name ?? '',
      isVirtual: Boolean(cat.isVirtual),
      brandCount: Number(cat.brandCount) || 0,
      groupCount: Number(cat.groupCount) || 0,
      productCount: Number(cat.productCount) || 0,
      brands: Array.isArray(cat.brands) ? cat.brands.map((b) => this.normalizeBrand(b)) : [],
      directGroups: Array.isArray(cat.directGroups)
        ? cat.directGroups.map((g) => this.normalizeGroup(g))
        : []
    };
  }

  private normalizeBrand(brand: BrandTreeNodeDto): BrandTreeNodeDto {
    return {
      id: String(brand.id),
      code: brand.code ?? null,
      name: brand.name ?? '',
      categoryId: brand.categoryId ? String(brand.categoryId) : null,
      groupCount: Number(brand.groupCount) || 0,
      productCount: Number(brand.productCount) || 0,
      groups: Array.isArray(brand.groups) ? brand.groups.map((g) => this.normalizeGroup(g)) : []
    };
  }

  private normalizeGroup(group: ProductGroupTreeNodeDto): ProductGroupTreeNodeDto {
    return {
      id: String(group.id),
      code: group.code ?? null,
      name: group.name ?? '',
      categoryId: group.categoryId ? String(group.categoryId) : null,
      brandId: group.brandId ? String(group.brandId) : null,
      isVirtual: Boolean(group.isVirtual),
      productCount: Number(group.productCount) || 0,
      isPriceUnified: Boolean(group.isPriceUnified),
      products: Array.isArray(group.products) ? group.products : []
    };
  }
}
