import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import {
  ProductTreeResponseDto,
  StockAdjustmentRequest,
  StockBalanceResponseDto
} from '../product.models';

@Injectable({
  providedIn: 'root'
})
export class ProductApiService {
  private readonly http = inject(HttpClient);
  private readonly productsUrl = `${environment.apiUrl}/products`;
  private readonly inventoryUrl = `${environment.apiUrl}/inventory`;

  getTreeSkeleton(): Observable<ProductTreeResponseDto> {
    const params = new HttpParams().set('includeProducts', 'false');
    return this.http.get<ProductTreeResponseDto>(`${this.productsUrl}/tree`, { params });
  }

  deleteProduct(id: string): Observable<void> {
    return this.http.delete<void>(`${this.productsUrl}/${id}`);
  }

  adjustStock(request: StockAdjustmentRequest): Observable<StockBalanceResponseDto> {
    return this.http.post<StockBalanceResponseDto>(`${this.inventoryUrl}/adjustments`, request);
  }
}
