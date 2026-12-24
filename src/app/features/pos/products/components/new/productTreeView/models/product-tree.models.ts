import { ProductStatus, ProductType } from '../../../../models/product.models';

export interface TreeProductItem {
      id: number | string;
      sku: string;
      name: string;
      productGroupId: number | string;
      sellingPrice: number;
      buyingPrice?: number;
      price0?: number; // Cost price
      price1?: number; // Retail price
      price2?: number; // Wholesale 1
      price3?: number; // Wholesale 2
      price4?: number; // Special price
      vendorCode?: string;
      stock: number;
      minStock?: number;
      maxStock?: number;
      type: ProductType;
      status: ProductStatus;
}

export interface ProductGroupNode {
      id: number | string;
      code: string;
      name: string;
      categoryId: number | string;
      brandId?: number | string | null;
      isPriceUnified?: boolean;
      products: TreeProductItem[];
      expanded?: boolean;
}

export interface BrandNode {
      id: number | string;
      code: string;
      name: string;
      categoryId: number | string;
      groups: ProductGroupNode[];
      expanded?: boolean;
}

export interface CategoryNode {
      id: number | string;
      code: string;
      name: string;
      brands: BrandNode[];
      directGroups: ProductGroupNode[];
      expanded?: boolean;
}

export interface TreeStatistics {
      totalCategories: number;
      totalBrands: number;
      totalGroups: number;
      totalProducts: number;
      totalStockUnits: number;
      activeProductsCount: number;
}

/* ============================= */
/* EDIT MODE (RENAME / DELETE)   */
/* ============================= */

/** Hierarchy tiers that can be renamed or deleted while Edit Mode is active. */
export type TreeNodeType = 'category' | 'brand' | 'group';

/** Arabic labels for each editable hierarchy tier. */
export const TREE_NODE_TYPE_LABELS: Record<TreeNodeType, string> = {
      category: 'القسم',
      brand: 'الشركة / العلامة التجارية',
      group: 'مجموعة المنتجات'
};

export const NODE_NAME_MIN_LENGTH = 2;
export const NODE_NAME_MAX_LENGTH = 255;

/** Identifies the tree node an Edit Mode action (rename / delete) targets. */
export interface TreeNodeActionTarget {
      type: TreeNodeType;
      id: number | string;
      name: string;
      /** Parent scope used by the backend uniqueness rules (category id for brands, brand/category id for groups). */
      parentId?: number | string | null;
}

/** Rename specific payload: adds the sibling scope used by the uniqueness rules. */
export interface RenameNodeTarget extends TreeNodeActionTarget {
      /** Names of the siblings inside the same parent scope (the target itself is excluded). */
      siblingNames: string[];
      /** Contextual description shown inside dialogs, e.g. `داخل قسم: مساحيق التنظيف`. */
      contextLabel: string;
}

/** Create specific payload: defines the hierarchy level and parent scope for creating a new item. */
export interface CreateNodeTarget {
      type: TreeNodeType;
      /** Parent scope id (categoryId for brand; brandId or categoryId for group; null for category). */
      parentId?: number | string | null;
      category?: CategoryNode | null;
      brand?: BrandNode | null;
      siblingNames: string[];
      contextLabel: string;
}

export interface NodeNameValidationResult {
      valid: boolean;
      error: string | null;
}

/**
 * Client side validation of a node name. It mirrors the backend rules (Task 2 of the CR)
 * so users get immediate feedback; the backend stays the source of truth.
 */
export function validateNodeName(name: string, siblingNames: string[]): NodeNameValidationResult {
      const trimmed = (name || '').trim();

      if (!trimmed) {
            return { valid: false, error: 'اسم العنصر مطلوب' };
      }
      if (trimmed.length < NODE_NAME_MIN_LENGTH) {
            return { valid: false, error: `يجب أن يكون الاسم ${NODE_NAME_MIN_LENGTH} أحرف على الأقل` };
      }
      if (trimmed.length > NODE_NAME_MAX_LENGTH) {
            return { valid: false, error: `يجب ألا يتجاوز الاسم ${NODE_NAME_MAX_LENGTH} حرفاً` };
      }

      const normalized = trimmed.toLowerCase();
      const duplicated = (siblingNames || []).some(sibling => sibling.trim().toLowerCase() === normalized);
      if (duplicated) {
            return { valid: false, error: 'يوجد عنصر آخر بنفس الاسم داخل نفس النطاق' };
      }

      return { valid: true, error: null };
}

/* ============================= */
/* EDIT MODE (MOVE)              */
/* ============================= */

/** Destination flows supported by the Move dialog. */
export type MoveNodeMode = 'brand' | 'group' | 'single-product' | 'bulk-products';

/**
 * Sentinel value used by the destination picker for the product groups that belong
 * directly to a category (no brand in between).
 */
export const MOVE_DIRECT_BRAND_VALUE = '__direct__';

/** Describes what the Move dialog is about to relocate. */
export interface MoveNodeTarget {
      mode: MoveNodeMode;
      /** Tier of the node being moved; `null` for product moves. */
      nodeType: 'brand' | 'group' | null;
      /** Id of the node being moved (brand / group / single product); `null` for bulk moves. */
      nodeId: number | string | null;
      /** Product ids moved together (bulk mode only). */
      productIds: Array<number | string>;
      /** Name / label of the moved item(s), used by titles, summaries and toasts. */
      label: string;
      /**
       * Current parent, which must never be offered as destination
       * (category id for brands, brand id for groups, group id for products).
       */
      currentParentId: number | string | null;
}

export function computeTreeStats(categories: CategoryNode[]): TreeStatistics {
      let totalBrands = 0;
      let totalGroups = 0;
      let totalProducts = 0;
      let totalStockUnits = 0;
      let activeProductsCount = 0;

      for (const cat of categories) {
            totalBrands += cat.brands ? cat.brands.length : 0;

            // Direct groups
            if (cat.directGroups) {
                  totalGroups += cat.directGroups.length;
                  for (const group of cat.directGroups) {
                        if (group.products) {
                              totalProducts += group.products.length;
                              for (const p of group.products) {
                                    totalStockUnits += p.stock || 0;
                                    if (p.status === 'active') activeProductsCount++;
                              }
                        }
                  }
            }

            // Groups under brands
            if (cat.brands) {
                  for (const brand of cat.brands) {
                        if (brand.groups) {
                              totalGroups += brand.groups.length;
                              for (const group of brand.groups) {
                                    if (group.products) {
                                          totalProducts += group.products.length;
                                          for (const p of group.products) {
                                                totalStockUnits += p.stock || 0;
                                                if (p.status === 'active') activeProductsCount++;
                                          }
                                    }
                              }
                        }
                  }
            }
      }

      return {
            totalCategories: categories.length,
            totalBrands,
            totalGroups,
            totalProducts,
            totalStockUnits,
            activeProductsCount
      };
}
