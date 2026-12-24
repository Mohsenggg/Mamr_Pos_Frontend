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
