import { Injectable, signal } from '@angular/core';
import type { CategoryNode } from '../components/new/productTreeView/models/product-tree.models';

export type TreeExpansionNodeType = 'category' | 'brand' | 'group';

export interface ProductHierarchyTarget {
      categoryId?: number | string | null;
      brandId?: number | string | null;
      productGroupId?: number | string | null;
}

/**
 * Persistent state store for the Product Tree view.
 *
 * Keeps the cached hierarchy skeleton, expanded node keys, search/filter state,
 * edit-mode flag, and viewport scroll position across Angular Router navigations
 * (mirroring how `ProductStateService` serves the flat table view).
 */
@Injectable({
      providedIn: 'root'
})
export class ProductTreeStateService {
      // ─── Cached Hierarchy Skeleton ─────────────────────────────────────────
      private readonly skeletonSignal = signal<CategoryNode[]>([]);
      private readonly hasSkeletonSignal = signal<boolean>(false);

      readonly skeleton = this.skeletonSignal.asReadonly();
      readonly hasSkeleton = this.hasSkeletonSignal.asReadonly();

      // ─── Persistent Expansion State ────────────────────────────────────────
      private readonly expandedKeysSignal = signal<Set<string>>(new Set());
      readonly expandedKeys = this.expandedKeysSignal.asReadonly();

      private hasInitializedExpansion = false;
      private pendingRevealGroupId: string | null = null;

      // ─── Persistent View / Filter / Scroll State ───────────────────────────
      readonly isEditMode = signal<boolean>(false);
      readonly searchQuery = signal<string>('');
      readonly localSearchName = signal<string>('');
      readonly searchNameQuery = signal<string>('');
      readonly localSearchBarcode = signal<string>('');
      readonly searchBarcodeQuery = signal<string>('');
      readonly barcodeMatchMode = signal<'contains' | 'exact'>('contains');
      readonly selectedCategoryId = signal<string>('');
      readonly selectedStockFilter = signal<string>('');
      readonly scrollTop = signal<number>(0);

      /**
       * Stores a freshly loaded hierarchy skeleton.
       * On the very first load (before any explicit user interaction or branch reveal),
       * seeds the expanded key set from any nodes that arrived pre-expanded.
       */
      setSkeleton(tree: CategoryNode[]): void {
            this.skeletonSignal.set(tree);
            this.hasSkeletonSignal.set(true);

            if (!this.hasInitializedExpansion) {
                  this.expandedKeysSignal.set(this.collectExpandedKeys(tree));
                  this.hasInitializedExpansion = true;
            }

            if (this.pendingRevealGroupId) {
                  const groupId = this.pendingRevealGroupId;
                  this.pendingRevealGroupId = null;
                  const resolved = this.resolveHierarchyForGroup(groupId, tree);
                  this.addExpandedKeys(resolved.categoryId, resolved.brandId, groupId);
            }
      }

      /** Updates the cached skeleton in place after local structural edits (create/rename/delete/unify). */
      updateSkeleton(updater: (tree: CategoryNode[]) => CategoryNode[]): void {
            if (!this.hasSkeletonSignal()) return;
            this.skeletonSignal.update(updater);
      }

      /**
       * Marks the cached skeleton stale so the next Product Tree activation refreshes it,
       * while preserving all expansion, filter, edit-mode, and scroll state.
       */
      invalidateSkeleton(): void {
            this.hasSkeletonSignal.set(false);
      }

      /** Explicitly sets whether a single category, brand, or group node is expanded. */
      setNodeExpanded(type: TreeExpansionNodeType, id: number | string, expanded: boolean): void {
            this.hasInitializedExpansion = true;
            const key = this.keyOf(type, id);
            this.expandedKeysSignal.update(current => {
                  const next = new Set(current);
                  if (expanded) {
                        next.add(key);
                  } else {
                        next.delete(key);
                  }
                  return next;
            });
      }

      /** Marks every category, brand, and group currently in `tree` as expanded. */
      expandAll(tree: CategoryNode[]): void {
            this.hasInitializedExpansion = true;
            const keys = new Set<string>();

            for (const category of tree) {
                  keys.add(this.keyOf('category', category.id));
                  for (const brand of category.brands || []) {
                        keys.add(this.keyOf('brand', brand.id));
                        for (const group of brand.groups || []) {
                              keys.add(this.keyOf('group', group.id));
                        }
                  }
                  for (const group of category.directGroups || []) {
                        keys.add(this.keyOf('group', group.id));
                  }
            }

            this.expandedKeysSignal.set(keys);
      }

      /** Collapses every node in the tree. */
      collapseAll(): void {
            this.hasInitializedExpansion = true;
            this.expandedKeysSignal.set(new Set());
      }

      /**
       * Ensures a product's hierarchy path (category -> brand -> group) is expanded.
       * Automatically resolves missing `brandId` / `categoryId` from the cached skeleton
       * (or defers resolution until the skeleton loads) when `productGroupId` is known.
       */
      expandBranch(target: ProductHierarchyTarget): void {
            this.hasInitializedExpansion = true;

            let catId = this.toPositiveNumber(target.categoryId);
            let brandId = this.toPositiveNumber(target.brandId);
            const groupId = this.toPositiveNumber(target.productGroupId);

            if (groupId && (!brandId || !catId)) {
                  const skeleton = this.skeletonSignal();
                  if (skeleton.length > 0) {
                        const resolved = this.resolveHierarchyForGroup(String(groupId), skeleton);
                        if (!catId && resolved.categoryId != null) {
                              catId = this.toPositiveNumber(resolved.categoryId);
                        }
                        if (!brandId && resolved.brandId != null) {
                              brandId = this.toPositiveNumber(resolved.brandId);
                        }
                  } else {
                        this.pendingRevealGroupId = String(groupId);
                  }
            }

            this.addExpandedKeys(catId, brandId, groupId);
      }

      /** Applies the persistent expanded keys onto a populated tree without mutating inputs. */
      applyExpansionState(tree: CategoryNode[]): CategoryNode[] {
            if (!this.hasInitializedExpansion) {
                  return tree;
            }

            const keys = this.expandedKeysSignal();
            return tree.map(category => ({
                  ...category,
                  expanded: keys.has(this.keyOf('category', category.id)),
                  brands: (category.brands || []).map(brand => ({
                        ...brand,
                        expanded: keys.has(this.keyOf('brand', brand.id)),
                        groups: (brand.groups || []).map(group => ({
                              ...group,
                              expanded: keys.has(this.keyOf('group', group.id))
                        }))
                  })),
                  directGroups: (category.directGroups || []).map(group => ({
                        ...group,
                        expanded: keys.has(this.keyOf('group', group.id))
                  }))
            }));
      }

      /** Checks whether a node is currently marked expanded in persistent state. */
      isExpanded(type: TreeExpansionNodeType, id: number | string): boolean {
            return this.expandedKeysSignal().has(this.keyOf(type, id));
      }

      /** Resolves the owning category and brand IDs for a product group from the cached skeleton. */
      resolveHierarchyForGroup(
            productGroupId: number | string | null | undefined,
            sourceTree: CategoryNode[] = this.skeletonSignal()
      ): { categoryId: number | string | null; brandId: number | string | null } {
            if (productGroupId == null) {
                  return { categoryId: null, brandId: null };
            }
            const targetKey = String(productGroupId);

            for (const category of sourceTree) {
                  for (const brand of category.brands || []) {
                        if ((brand.groups || []).some(g => String(g.id) === targetKey)) {
                              return { categoryId: category.id, brandId: brand.id };
                        }
                  }
                  if ((category.directGroups || []).some(g => String(g.id) === targetKey)) {
                        return { categoryId: category.id, brandId: null };
                  }
            }

            return { categoryId: null, brandId: null };
      }

      /** Resets all cached tree and UI state (primarily useful in tests or logout). */
      reset(): void {
            this.skeletonSignal.set([]);
            this.hasSkeletonSignal.set(false);
            this.expandedKeysSignal.set(new Set());
            this.hasInitializedExpansion = false;
            this.pendingRevealGroupId = null;
            this.isEditMode.set(false);
            this.searchQuery.set('');
            this.localSearchName.set('');
            this.searchNameQuery.set('');
            this.localSearchBarcode.set('');
            this.searchBarcodeQuery.set('');
            this.barcodeMatchMode.set('contains');
            this.selectedCategoryId.set('');
            this.selectedStockFilter.set('');
            this.scrollTop.set(0);
      }

      private addExpandedKeys(
            catId: number | string | null,
            brandId: number | string | null,
            groupId: number | string | null
      ): void {
            const catNum = this.toPositiveNumber(catId);
            const brandNum = this.toPositiveNumber(brandId);
            const groupNum = this.toPositiveNumber(groupId);

            this.expandedKeysSignal.update(current => {
                  const next = new Set(current);
                  if (catNum) {
                        next.add(this.keyOf('category', catNum));
                  }
                  if (brandNum) {
                        next.add(this.keyOf('brand', brandNum));
                  }
                  if (groupNum) {
                        next.add(this.keyOf('group', groupNum));
                  } else if (catNum && !groupNum) {
                        // Direct-to-category products live under synthetic group id `-categoryId`.
                        next.add(this.keyOf('group', -catNum));
                  }
                  return next;
            });
      }

      private collectExpandedKeys(tree: CategoryNode[]): Set<string> {
            const keys = new Set<string>();

            for (const category of tree) {
                  if (category.expanded) {
                        keys.add(this.keyOf('category', category.id));
                  }
                  for (const brand of category.brands || []) {
                        if (brand.expanded) {
                              keys.add(this.keyOf('brand', brand.id));
                        }
                        for (const group of brand.groups || []) {
                              if (group.expanded) {
                                    keys.add(this.keyOf('group', group.id));
                              }
                        }
                  }
                  for (const group of category.directGroups || []) {
                        if (group.expanded) {
                              keys.add(this.keyOf('group', group.id));
                        }
                  }
            }

            return keys;
      }

      private toPositiveNumber(value: number | string | null | undefined): number | null {
            if (value == null || value === '') return null;
            const parsed = Number(value);
            return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
      }

      private keyOf(type: TreeExpansionNodeType, id: number | string): string {
            return `${type}:${String(id)}`;
      }
}
