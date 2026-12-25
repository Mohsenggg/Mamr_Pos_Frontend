import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  BranchPriceResponseDto,
  BrandHierarchyRequest,
  BrandTreeNodeDto,
  BulkGroupPriceUpdateRequest,
  BulkMoveProductsRequest,
  BulkMoveProductsResponse,
  CategoryHierarchyRequest,
  CategoryTreeNodeDto,
  GroupPriceSummaryDto,
  MessageResponse,
  MoveBrandRequest,
  MoveGroupRequest,
  MoveProductRequest,
  ProductGroupHierarchyRequest,
  ProductGroupTreeNodeDto,
  ProductIdResponse,
  ProductManageDetailDto,
  ProductManageSaveRequest,
  ProductTreeResponseDto,
  RenameNodeRequest,
  SetPriceUnificationRequest,
  SetPriceUnificationResponse,
  StockAdjustmentRequest,
  StockBalanceResponseDto
} from '../product.models';

@Injectable({
  providedIn: 'root'
})
export class ProductApiService {
  private readonly http = inject(HttpClient);
  private readonly productsUrl = `${environment.apiUrl}/products`;
  private readonly treeUrl = `${environment.apiUrl}/products/tree`;
  private readonly pricingUrl = `${environment.apiUrl}/pricing`;
  private readonly inventoryUrl = `${environment.apiUrl}/inventory`;

  // Tree Read
  getTreeSkeleton(): Observable<ProductTreeResponseDto> {
    const params = new HttpParams().set('includeProducts', 'false');
    return this.http.get<ProductTreeResponseDto>(this.treeUrl, { params });
  }

  // Tree Create
  createCategory(request: CategoryHierarchyRequest): Observable<CategoryTreeNodeDto> {
    return this.http.post<CategoryTreeNodeDto>(`${this.treeUrl}/categories`, request);
  }

  createBrand(request: BrandHierarchyRequest): Observable<BrandTreeNodeDto> {
    return this.http.post<BrandTreeNodeDto>(`${this.treeUrl}/brands`, request);
  }

  createProductGroup(request: ProductGroupHierarchyRequest): Observable<ProductGroupTreeNodeDto> {
    return this.http.post<ProductGroupTreeNodeDto>(`${this.treeUrl}/groups`, request);
  }

  // Tree Rename
  renameCategory(id: string, name: string): Observable<MessageResponse> {
    const payload: RenameNodeRequest = { name };
    return this.http.patch<MessageResponse>(`${this.treeUrl}/categories/${id}/rename`, payload);
  }

  renameBrand(id: string, name: string): Observable<MessageResponse> {
    const payload: RenameNodeRequest = { name };
    return this.http.patch<MessageResponse>(`${this.treeUrl}/brands/${id}/rename`, payload);
  }

  renameProductGroup(id: string, name: string): Observable<MessageResponse> {
    const payload: RenameNodeRequest = { name };
    return this.http.patch<MessageResponse>(`${this.treeUrl}/groups/${id}/rename`, payload);
  }

  // Tree Delete
  deleteCategory(id: string): Observable<void> {
    return this.http.delete<void>(`${this.treeUrl}/categories/${id}`);
  }

  deleteBrand(id: string): Observable<void> {
    return this.http.delete<void>(`${this.treeUrl}/brands/${id}`);
  }

  deleteProductGroup(id: string): Observable<void> {
    return this.http.delete<void>(`${this.treeUrl}/groups/${id}`);
  }

  // Tree Move
  moveBrand(id: string, targetCategoryId: string): Observable<MessageResponse> {
    const payload: MoveBrandRequest = { targetCategoryId };
    return this.http.post<MessageResponse>(`${this.treeUrl}/brands/${id}/move`, payload);
  }

  moveProductGroup(id: string, targetBrandId: string): Observable<MessageResponse> {
    const payload: MoveGroupRequest = { targetBrandId };
    return this.http.post<MessageResponse>(`${this.treeUrl}/groups/${id}/move`, payload);
  }

  moveProduct(id: string, targetGroupId: string): Observable<MessageResponse> {
    const payload: MoveProductRequest = { targetGroupId };
    return this.http.post<MessageResponse>(`${this.treeUrl}/products/${id}/move`, payload);
  }

  bulkMoveProducts(
    productIds: string[],
    targetGroupId: string
  ): Observable<BulkMoveProductsResponse> {
    const payload: BulkMoveProductsRequest = { productIds, targetGroupId };
    return this.http.post<BulkMoveProductsResponse>(`${this.treeUrl}/products/bulk-move`, payload);
  }

  // Group Unified Pricing
  setGroupPriceUnification(
    id: string,
    isPriceUnified: boolean
  ): Observable<SetPriceUnificationResponse> {
    const payload: SetPriceUnificationRequest = { isPriceUnified };
    return this.http.patch<SetPriceUnificationResponse>(
      `${this.treeUrl}/groups/${id}/price-unification`,
      payload
    );
  }

  getGroupPriceSummary(id: string): Observable<GroupPriceSummaryDto> {
    return this.http.get<GroupPriceSummaryDto>(`${this.treeUrl}/groups/${id}/price-summary`);
  }

  updateGroupSellingPrice(id: string, sellingPrice: number): Observable<MessageResponse> {
    const payload: BulkGroupPriceUpdateRequest = { sellingPrice };
    return this.http.patch<MessageResponse>(`${this.treeUrl}/groups/${id}/selling-price`, payload);
  }

  // Product Management
  getProductById(id: string): Observable<ProductManageDetailDto> {
    return this.http.get<ProductManageDetailDto>(`${this.productsUrl}/${id}`);
  }

  createProduct(request: ProductManageSaveRequest): Observable<ProductIdResponse> {
    return this.http.post<ProductIdResponse>(this.productsUrl, request);
  }

  updateProduct(
    id: string,
    request: ProductManageSaveRequest,
    propagateGroupSellingPrice = false
  ): Observable<ProductIdResponse> {
    const params = new HttpParams().set(
      'propagateGroupSellingPrice',
      String(propagateGroupSellingPrice)
    );
    return this.http.put<ProductIdResponse>(`${this.productsUrl}/${id}`, request, { params });
  }

  deleteProduct(id: string): Observable<void> {
    return this.http.delete<void>(`${this.productsUrl}/${id}`);
  }

  // Branch Pricing
  resetBranchCustomPrice(
    productId: string,
    propagateGroupSellingPrice = false
  ): Observable<BranchPriceResponseDto> {
    const params = new HttpParams().set(
      'propagateGroupSellingPrice',
      String(propagateGroupSellingPrice)
    );
    return this.http.delete<BranchPriceResponseDto>(`${this.pricingUrl}/products/${productId}`, {
      params
    });
  }

  // Inventory
  adjustStock(request: StockAdjustmentRequest): Observable<StockBalanceResponseDto> {
    return this.http.post<StockBalanceResponseDto>(`${this.inventoryUrl}/adjustments`, request);
  }
}
