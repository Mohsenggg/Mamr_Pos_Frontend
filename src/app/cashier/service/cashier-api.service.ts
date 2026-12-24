import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { PageResponseDto } from '../../common/models/api.models';
import { RefillProductDto } from '../../products/product.models';
import {
  DeleteReceiptResponseDto,
  NavigationDirection,
  ReceiptFilterParams,
  ReceiptListItemDto,
  ReceiptNavigationResponse,
  ReceiptNavigationWindowResponse,
  ReceiptRequestDto,
  ReceiptResponseDto,
  RefillExecuteRequest,
  RefillValidateRequest,
  RefillValidateResponse,
  ReturnReceiptRequest
} from '../cashier.models';

@Injectable({
  providedIn: 'root'
})
export class CashierApiService {
  private readonly http = inject(HttpClient);
  private readonly receiptUrl = `${environment.apiUrl}/receipt`;
  private readonly inventoryUrl = `${environment.apiUrl}/inventory`;

  // Sales & Reversals

  createReceipt(payload: ReceiptRequestDto): Observable<ReceiptResponseDto> {
    return this.http.post<ReceiptResponseDto>(this.receiptUrl, payload);
  }

  voidReceipt(id: string): Observable<ReceiptResponseDto> {
    return this.http.post<ReceiptResponseDto>(`${this.receiptUrl}/${id}/void`, {});
  }

  returnReceipt(id: string, payload: ReturnReceiptRequest): Observable<ReceiptResponseDto> {
    return this.http.post<ReceiptResponseDto>(`${this.receiptUrl}/${id}/return`, payload);
  }

  // Read, Filter & Navigation

  getReceiptById(id: string): Observable<ReceiptResponseDto> {
    return this.http.get<ReceiptResponseDto>(`${this.receiptUrl}/${id}`);
  }

  filterReceipts(filters: ReceiptFilterParams = {}): Observable<PageResponseDto<ReceiptListItemDto>> {
    let params = new HttpParams();

    if (filters.code?.trim()) {
      params = params.set('code', filters.code.trim());
    }
    if (filters.fromDate) {
      params = params.set('fromDate', this.toStartOfDayIso(filters.fromDate));
    }
    if (filters.toDate) {
      params = params.set('toDate', this.toEndOfDayIso(filters.toDate));
    }
    if (filters.totalMin != null && !Number.isNaN(filters.totalMin)) {
      params = params.set('totalMin', String(filters.totalMin));
    }
    if (filters.totalMax != null && !Number.isNaN(filters.totalMax)) {
      params = params.set('totalMax', String(filters.totalMax));
    }
    if (filters.customerName?.trim()) {
      params = params.set('customerName', filters.customerName.trim());
    }
    if (filters.status) {
      params = params.set('status', filters.status);
    }
    if (filters.receiptType) {
      params = params.set('receiptType', filters.receiptType);
    }
    if (filters.paymentMethod) {
      params = params.set('paymentMethod', filters.paymentMethod);
    }
    if (filters.page != null) {
      params = params.set('page', String(filters.page));
    }
    if (filters.size != null) {
      params = params.set('size', String(filters.size));
    }
    if (filters.sort) {
      params = params.set('sort', filters.sort);
    }

    return this.http.get<PageResponseDto<ReceiptListItemDto>>(`${this.receiptUrl}/filter`, { params });
  }

  navigateReceipts(
    receiptId: string,
    direction: NavigationDirection,
    limit = 10
  ): Observable<ReceiptNavigationResponse> {
    const params = new HttpParams()
      .set('receiptId', receiptId)
      .set('direction', direction)
      .set('limit', String(limit));
    return this.http.get<ReceiptNavigationResponse>(`${this.receiptUrl}/navigation`, { params });
  }

  getNavigationWindow(
    centerReceiptId?: string,
    before = 0,
    after = 10
  ): Observable<ReceiptNavigationWindowResponse> {
    let params = new HttpParams().set('before', String(before)).set('after', String(after));
    if (centerReceiptId) {
      params = params.set('centerReceiptId', centerReceiptId);
    }
    return this.http.get<ReceiptNavigationWindowResponse>(`${this.receiptUrl}/navigation-window`, {
      params
    });
  }

  // Local Temporary Drafts

  createTemporaryReceipt(payload: ReceiptRequestDto): Observable<ReceiptResponseDto> {
    return this.http.post<ReceiptResponseDto>(`${this.receiptUrl}/temporary`, payload);
  }

  updateTemporaryReceipt(id: string, payload: ReceiptRequestDto): Observable<ReceiptResponseDto> {
    return this.http.put<ReceiptResponseDto>(`${this.receiptUrl}/temporary/${id}`, payload);
  }

  completeTemporaryReceipt(id: string, payload: ReceiptRequestDto): Observable<ReceiptResponseDto> {
    return this.http.post<ReceiptResponseDto>(`${this.receiptUrl}/temporary/${id}/complete`, payload);
  }

  deleteTemporaryReceipt(id: string): Observable<DeleteReceiptResponseDto> {
    return this.http.delete<DeleteReceiptResponseDto>(`${this.receiptUrl}/temporary/${id}`);
  }

  getTemporaryReceipts(): Observable<ReceiptListItemDto[]> {
    return this.http.get<ReceiptListItemDto[]>(`${this.receiptUrl}/temporary`);
  }

  getTemporaryReceiptsCount(): Observable<{ count: number }> {
    return this.http.get<{ count: number }>(`${this.receiptUrl}/temporary/count`);
  }

  // Printing & Preview

  printReceipt(id: string): Observable<void> {
    return this.http.post<void>(`${this.receiptUrl}/${id}/print`, {});
  }

  previewReceipt(id: string): Observable<string> {
    return this.http.get(`${this.receiptUrl}/${id}/preview`, { responseType: 'text' });
  }

  // Two-Step Inventory Refill

  validateRefill(payload: RefillValidateRequest): Observable<RefillValidateResponse> {
    return this.http.post<RefillValidateResponse>(`${this.inventoryUrl}/refill/validate`, payload);
  }

  executeRefill(payload: RefillExecuteRequest): Observable<RefillProductDto> {
    return this.http.post<RefillProductDto>(`${this.inventoryUrl}/refill/execute`, payload);
  }

  private toStartOfDayIso(dateValue: string): string {
    if (dateValue.includes('T')) {
      return dateValue;
    }
    return new Date(`${dateValue}T00:00:00`).toISOString();
  }

  private toEndOfDayIso(dateValue: string): string {
    if (dateValue.includes('T')) {
      return dateValue;
    }
    return new Date(`${dateValue}T23:59:59.999`).toISOString();
  }
}
