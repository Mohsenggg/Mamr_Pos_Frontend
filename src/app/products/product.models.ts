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

/* =========================================================
   Phase 4: Product Tree Mutation & Pricing Summary DTOs
   ========================================================= */

export interface CategoryHierarchyRequest {
  name: string;
  code?: string | null;
}

export interface BrandHierarchyRequest {
  name: string;
  code?: string | null;
  categoryId: string;
}

export interface ProductGroupHierarchyRequest {
  name: string;
  code?: string | null;
  categoryId?: string | null;
  brandId?: string | null;
  isPriceUnified?: boolean;
}

export interface RenameNodeRequest {
  name: string;
}

export interface MoveBrandRequest {
  targetCategoryId: string;
}

export interface MoveGroupRequest {
  targetBrandId: string;
}

export interface MoveProductRequest {
  targetGroupId: string;
}

export interface BulkMoveProductsRequest {
  productIds: string[];
  targetGroupId: string;
}

export interface BulkMoveProductsResponse {
  movedCount: number;
  targetGroupId: string;
  message: string;
}

export interface SetPriceUnificationRequest {
  isPriceUnified: boolean;
}

export interface SetPriceUnificationResponse {
  groupId: string;
  isPriceUnified: boolean;
  message: string;
}

export interface GroupPriceSummaryDto {
  groupId: string;
  groupName: string;
  isPriceUnified: boolean;
  productCount: number;
  distinctSellingPrices: number[];
  hasPriceDiscrepancy: boolean;
  distinctBuyingPrices: number[];
  hasBuyingPriceDiscrepancy: boolean;
}

export interface BulkGroupPriceUpdateRequest {
  sellingPrice: number;
}

export interface MessageResponse {
  message: string;
}

/* =========================================================
   Phase 5: Product Management & Branch Pricing DTOs
   ========================================================= */

export interface ProductBarcodeFormDto {
  id: string | null;
  barcode: string;
  isPrimary: boolean;
}

export interface ProductConversionDetailDto {
  parentProductId: string;
  parentProductName: string | null;
  parentQuantity: number;
  childQuantity: number;
  isDefault: boolean;
}

export interface ProductMaterialDetailDto {
  productId: string;
  quantity: number;
}

/**
 * Matches V2 backend ProductManageDetailDto (GET /api/products/{id}).
 */
export interface ProductManageDetailDto {
  id: string;
  code: string | null;
  name: string;
  type: ProductType;
  status: ProductStatus;
  baseBuyingPrice: number;
  applicableBuyingPrice: number;
  baseSellingPrice: number;
  effectiveSellingPrice: number;
  isCustomPrice: boolean;
  expectedMarkupPercentage: number | null;
  stockQuantity: number;
  minStockLevel: number | null;
  maxStockLevel: number | null;
  imageUrl: string | null;
  barcodes: ProductBarcodeFormDto[];
  categoryId: string | null;
  manufacturerId: string | null;
  supplierIds: string[];
  productGroupId: string | null;
  productGroupName: string | null;
  isPriceUnified: boolean | null;
  hasConversion: boolean | null;
  conversions: ProductConversionDetailDto[];
  hasMaterials: boolean | null;
  materials: ProductMaterialDetailDto[];
}

export interface ProductBarcodeSaveInput {
  id?: string | null;
  barcode: string;
  isPrimary: boolean;
}

export interface ProductConversionSaveInput {
  parentProductId: string;
  parentQuantity: number;
  childQuantity: number;
  isDefault: boolean;
}

export interface ProductMaterialSaveInput {
  productId: string;
  quantity: number;
}

/**
 * Matches V2 backend ProductManageSaveRequest (POST /api/products, PUT /api/products/{id}).
 */
export interface ProductManageSaveRequest {
  code?: string | null;
  name: string;
  type?: ProductType;
  status?: ProductStatus;
  buyingPrice?: number | null;
  sellingPrice?: number | null;
  minStockLevel?: number | null;
  maxStockLevel?: number | null;
  imageUrl?: string | null;
  barcodes: ProductBarcodeSaveInput[];
  categoryId?: string | null;
  productGroupId?: string | null;
  hasConversion?: boolean;
  conversions?: ProductConversionSaveInput[];
  hasMaterials?: boolean;
  materials?: ProductMaterialSaveInput[];
  propagateGroupSellingPrice?: boolean;
  recalculateSellingPriceFromMarkup?: boolean;
}

export interface ProductIdResponse {
  id: string;
}

/**
 * Matches V2 backend BranchPriceResponseDto (DELETE /api/pricing/products/{productId}).
 */
export interface BranchPriceResponseDto {
  id: string | null;
  branchId: string;
  productId: string;
  baseSellingPrice: number;
  effectiveSellingPrice: number;
  expectedMarkupPercentage: number | null;
  isCustomPrice: boolean;
  priceVersion: number | null;
  updatedAt: string | null;
}
