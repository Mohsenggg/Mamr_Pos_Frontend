import { CatalogProduct } from '../products/product.models';
import { PaymentMethod } from './payment-methods.config';

export type ReceiptStatus = 'DRAFT' | 'SAVED' | 'PARTIALLY_RETURNED' | 'RETURNED' | 'VOIDED';

export type ReceiptType = 'SALE' | 'VOID' | 'RETURN';

export type NavigationDirection = 'PREVIOUS' | 'NEXT';

export type ReceiptMode = 'NEW' | 'VIEW' | 'DRAFT_EDIT';

export interface ReceiptItemRequest {
  id?: string;
  productId: string;
  scannedBarcode: string;
  productName?: string;
  quantity: number;
  sellingPrice: number;
  buyingPrice?: number;
  total: number;
}

export interface ReceiptRequestDto {
  customerName?: string | null;
  customerPhone?: string | null;
  customerId?: string | null;
  items: ReceiptItemRequest[];
  paymentMethod: PaymentMethod;
  receiptType?: 'SALE';
  tax?: number;
  discount?: number;
}

export interface ReceiptItemResponse {
  id: string;
  productId: string;
  scannedBarcode: string;
  productCode: string;
  productName: string;
  quantity: number;
  sellingPrice: number;
  buyingPrice: number | null;
  totalPrice: number;
  remainingStock: number | null;
  currentRemainingStock: number;
  alreadyReturnedQuantity: number;
}

export interface ReceiptResponseDto {
  id: string;
  branchId: string;
  receiptNumber: string;
  receiptDate: string;
  paymentMethod: PaymentMethod;
  receiptType: ReceiptType;
  status: ReceiptStatus;
  originalReceiptId: string | null;
  customerName: string | null;
  customerPhone: string | null;
  customerId: string | null;
  cashierId: string | null;
  cashierName: string;
  subtotal: number;
  tax: number;
  discount: number;
  totalAmount: number;
  finalTotal: number;
  totalQuantity: number;
  totalItems: number;
  createdAt: string;
  updatedAt: string;
  items: ReceiptItemResponse[];
}

export interface ReceiptListItemDto {
  id: string;
  receiptCode: string;
  receiptDate: string;
  totalAmount: number;
  totalItems: number;
  customerName: string | null;
  customerPhone: string | null;
  receiptType: ReceiptType;
  status: ReceiptStatus;
  paymentMethod: PaymentMethod;
  cashierName: string | null;
}

export interface ReceiptFilterParams {
  code?: string;
  fromDate?: string;
  toDate?: string;
  totalMin?: number | null;
  totalMax?: number | null;
  customerName?: string;
  status?: ReceiptStatus | '';
  receiptType?: ReceiptType | '';
  paymentMethod?: PaymentMethod | '';
  page?: number;
  size?: number;
  sort?: string;
}

export interface ReceiptNavigationResponse {
  currentReceiptId: string;
  currentIndex: number;
  hasPrevious: boolean;
  hasNext: boolean;
  receipts: ReceiptResponseDto[];
}

export interface ReceiptNavigationWindowResponse {
  currentReceiptId: string | null;
  currentIndex: number;
  hasOlder: boolean;
  hasNewer: boolean;
  receipts: ReceiptResponseDto[];
}

export interface ReturnItemInput {
  originalReceiptItemId?: string;
  productId?: string;
  scannedBarcode?: string;
  quantity: number;
}

export interface ReturnReceiptRequest {
  items: ReturnItemInput[];
  paymentMethod?: PaymentMethod;
}

export interface DeleteReceiptResponseDto {
  id: string;
  isDeleted: boolean;
}

export interface RefillValidateRequest {
  childBarcode: string;
  parentProductId: string;
  requestedChildQuantity: number;
}

export interface RefillValidateResponse {
  isValid: boolean;
  pricingChangeRequired: boolean;
  requiredParentQuantity: number;
  currentBuyingPrice: number;
  newBuyingPrice: number;
  currentSellingPrice: number;
  proposedSellingPrice: number;
  currentMarkupPercentage: number;
}

export interface RefillExecuteRequest {
  childBarcode: string;
  parentProductId: string;
  requestedChildQuantity: number;
  acceptPricingChange: boolean;
  expectedNewBuyingPrice?: number;
  expectedProposedSellingPrice?: number;
  expectedMarkupPercentage?: number;
}

export interface DraftHeaderInfo {
  paymentMethod: PaymentMethod;
  customerName: string;
  customerPhone: string;
  customerId: string | null;
}

export interface CartItem {
  /** Unique per cart row; enables separate scan lines for distinct barcodes of the same product. */
  lineKey: string;
  receiptItemId?: string;
  productId: string;
  scannedBarcode: string;
  productName: string;
  quantity: number;
  sellingPrice: number;
  buyingPrice: number;
  total: number;
  remainingStock: number;
  currentRemainingStock?: number;
  alreadyReturnedQuantity?: number;
  product: CatalogProduct;
  stockError?: string;
}

export interface RefillDialogState {
  step: 'closed' | 'select' | 'pricing';
  product: CatalogProduct | null;
  scannedBarcode: string;
  originalSaleQuantity: number;
  selectedParentId: string | null;
  parentUnits: number;
  validation: RefillValidateResponse | null;
  isSubmitting: boolean;
}

export interface ReturnLineDraft {
  receiptItemId: string;
  productId: string;
  scannedBarcode: string;
  productName: string;
  soldQuantity: number;
  alreadyReturnedQuantity: number;
  returnableQuantity: number;
  sellingPrice: number;
  returnQuantity: number;
}

export interface ReturnDialogState {
  isOpen: boolean;
  receipt: ReceiptResponseDto | null;
  lines: ReturnLineDraft[];
  paymentMethod: PaymentMethod;
  isSubmitting: boolean;
}
