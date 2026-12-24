export type ProductStatus = 'active' | 'inactive' | 'draft' | 'deleted';

export type ProductType = 'inventory' | 'service' | 'bundle' | 'raw';

export interface RefillOption {
  parentProductId: string;
  parentProductName: string;
  parentQuantity: number;
  childQuantity: number;
  parentStock: number;
  isDefault: boolean;
}

/**
 * Matches V2 backend LightweightProductDto (GET /api/products/all-products).
 */
export interface CatalogProduct {
  id: string;
  code: string | null;
  primaryBarcode: string | null;
  barcodes: string[];
  name: string;
  effectiveSellingPrice: number;
  baseSellingPrice: number;
  isCustomPrice: boolean;
  applicableBuyingPrice: number;
  expectedMarkupPercentage: number | null;
  stockQuantity: number;
  categoryId: string | null;
  manufacturerId: string | null;
  productGroupId: string | null;
  status: ProductStatus;
  type: ProductType;
  refillOptions: RefillOption[];
}

/**
 * Matches V2 backend ProductDto (returned by POST /api/inventory/refill/execute).
 */
export interface RefillProductDto {
  id: string;
  code: string | null;
  primaryBarcode: string | null;
  barcodes: string[];
  name: string;
  effectiveSellingPrice: number;
  baseSellingPrice: number;
  isCustomPrice: boolean;
  applicableBuyingPrice: number;
  expectedMarkupPercentage: number | null;
  stockQuantity: number;
  refillOptions: RefillOption[];
}

/**
 * Matches V2 backend TreeProductItemDto.
 */
export interface TreeProductItemDto {
  id: string;
  sku: string | null;
  name: string;
  productGroupId: string | null;
  sellingPrice: number;
  buyingPrice: number;
  baseSellingPrice: number;
  isCustomPrice: boolean;
  vendorCode: string | null;
  stock: number;
  minStockLevel: number | null;
  maxStockLevel: number | null;
  stockStatus: string | null;
  type: ProductType;
  status: ProductStatus;
}

/**
 * Matches V2 backend ProductGroupTreeNodeDto.
 */
export interface ProductGroupTreeNodeDto {
  id: string;
  code: string | null;
  name: string;
  categoryId: string | null;
  brandId: string | null;
  isVirtual: boolean;
  productCount: number;
  isPriceUnified: boolean;
  products: TreeProductItemDto[];
}

/**
 * Matches V2 backend BrandTreeNodeDto.
 */
export interface BrandTreeNodeDto {
  id: string;
  code: string | null;
  name: string;
  categoryId: string | null;
  groupCount: number;
  productCount: number;
  groups: ProductGroupTreeNodeDto[];
}

/**
 * Matches V2 backend CategoryTreeNodeDto.
 */
export interface CategoryTreeNodeDto {
  id: string;
  code: string | null;
  name: string;
  isVirtual: boolean;
  brandCount: number;
  groupCount: number;
  productCount: number;
  brands: BrandTreeNodeDto[];
  directGroups: ProductGroupTreeNodeDto[];
}

/**
 * Matches V2 backend ProductTreeStatisticsDto.
 */
export interface ProductTreeStatisticsDto {
  totalCategories: number;
  totalBrands: number;
  totalGroups: number;
  totalProducts: number;
  totalStockUnits: number;
  activeProductsCount: number;
  lowStockProductsCount: number;
  outOfStockProductsCount: number;
}

/**
 * Matches V2 backend ProductTreeResponseDto (GET /api/products/tree).
 */
export interface ProductTreeResponseDto {
  tree: CategoryTreeNodeDto[];
  statistics: ProductTreeStatisticsDto | null;
}

/**
 * Matches V2 backend StockAdjustmentRequest (POST /api/inventory/adjustments).
 */
export interface StockAdjustmentRequest {
  productId: string;
  quantityDelta: number;
  unitCost?: number | null;
  notes?: string | null;
}

/**
 * Matches V2 backend StockBalanceResponseDto.
 */
export interface StockBalanceResponseDto {
  id: string;
  branchId: string;
  productId: string;
  productName: string;
  productCode: string | null;
  quantityOnHand: number;
  costBasis: number | null;
  applicableBuyingPrice: number;
  updatedAt: string;
}
