import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, catchError, finalize, firstValueFrom, tap, throwError } from 'rxjs';
import { NotificationService } from '../../common/service/notification.service';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import { roundQuantity } from '../../common/utils/stock.utils';
import { CatalogProduct } from '../../products/product.models';
import { ProductCatalogStore } from '../../products/service/product-catalog.store';
import {
  CartItem,
  DeleteReceiptResponseDto,
  DraftHeaderInfo,
  ReceiptFilterParams,
  ReceiptListItemDto,
  ReceiptMode,
  ReceiptRequestDto,
  ReceiptResponseDto,
  RefillDialogState,
  RefillExecuteRequest,
  RefillValidateResponse,
  ReturnDialogState,
  ReturnLineDraft,
  ReturnReceiptRequest
} from '../cashier.models';
import { PaymentMethod } from '../payment-methods.config';
import { CashierApiService } from './cashier-api.service';

const INITIAL_DRAFT_HEADER: DraftHeaderInfo = {
  paymentMethod: 'CASH',
  customerName: '',
  customerPhone: '',
  customerId: null
};

const INITIAL_REFILL_STATE: RefillDialogState = {
  step: 'closed',
  product: null,
  scannedBarcode: '',
  originalSaleQuantity: 1,
  selectedParentId: null,
  parentUnits: 1,
  validation: null,
  isSubmitting: false
};

const INITIAL_RETURN_STATE: ReturnDialogState = {
  isOpen: false,
  receipt: null,
  lines: [],
  paymentMethod: 'CASH',
  isSubmitting: false
};

@Injectable({
  providedIn: 'root'
})
export class CashierStateService {
  private readonly api = inject(CashierApiService);
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly notifications = inject(NotificationService);

  // Core workspace signals
  private readonly _cartItems = signal<CartItem[]>([]);
  private readonly _mode = signal<ReceiptMode>('NEW');
  private readonly _currentReceipt = signal<ReceiptResponseDto | null>(null);
  private readonly _draftHeader = signal<DraftHeaderInfo>({ ...INITIAL_DRAFT_HEADER });

  // History & drafts signals
  private readonly _filteredReceipts = signal<ReceiptListItemDto[]>([]);
  private readonly _historyTotalElements = signal<number>(0);
  private readonly _historyLoading = signal<boolean>(false);
  private readonly _lastFilterParams = signal<ReceiptFilterParams>({
    page: 0,
    size: 20,
    sort: 'receiptDate,DESC'
  });
  private readonly _temporaryReceipts = signal<ReceiptListItemDto[]>([]);
  private readonly _draftsCount = signal<number>(0);

  // Operation status signals
  private readonly _isLoading = signal<boolean>(false);
  private readonly _isSaving = signal<boolean>(false);
  private readonly _isPrinting = signal<boolean>(false);

  // Navigation window cache (ordered newest-first: index 0 = newest, last = oldest)
  private readonly _navWindow = signal<ReceiptResponseDto[]>([]);
  private readonly _navIndex = signal<number>(-1);
  private readonly _navHasOlder = signal<boolean>(false);
  private readonly _navHasNewer = signal<boolean>(false);

  // Refill & Return dialog state signals
  private readonly _refillState = signal<RefillDialogState>({ ...INITIAL_REFILL_STATE });
  private readonly _returnState = signal<ReturnDialogState>({ ...INITIAL_RETURN_STATE });

  // Public readonly signals
  readonly products = this.catalogStore.products;
  readonly catalogLoading = this.catalogStore.isLoading;

  readonly cartItems = this._cartItems.asReadonly();
  readonly mode = this._mode.asReadonly();
  readonly currentReceipt = this._currentReceipt.asReadonly();
  readonly draftHeader = this._draftHeader.asReadonly();

  readonly filteredReceipts = this._filteredReceipts.asReadonly();
  readonly historyTotalElements = this._historyTotalElements.asReadonly();
  readonly historyLoading = this._historyLoading.asReadonly();
  readonly lastFilterParams = this._lastFilterParams.asReadonly();
  readonly temporaryReceipts = this._temporaryReceipts.asReadonly();
  readonly draftsCount = this._draftsCount.asReadonly();

  readonly isLoading = this._isLoading.asReadonly();
  readonly isSaving = this._isSaving.asReadonly();
  readonly isPrinting = this._isPrinting.asReadonly();
  readonly refillState = this._refillState.asReadonly();
  readonly returnState = this._returnState.asReadonly();

  // Computed totals & capabilities
  readonly distinctItemsCount = computed(() => this._cartItems().length);

  readonly totalQuantity = computed(() =>
    this.roundQuantity(this._cartItems().reduce((sum, item) => sum + item.quantity, 0))
  );

  readonly subtotal = computed(() =>
    this.roundMoney(this._cartItems().reduce((sum, item) => sum + item.total, 0))
  );

  readonly finalTotal = computed(() => {
    const current = this._currentReceipt();
    if (this._mode() === 'VIEW' && current) {
      return Number(current.totalAmount ?? current.finalTotal ?? this.subtotal());
    }
    return this.subtotal();
  });

  readonly hasStockErrors = computed(
    () => this._mode() !== 'VIEW' && this._cartItems().some((item) => Boolean(item.stockError))
  );

  readonly canVoidOrReturn = computed(() => {
    const current = this._currentReceipt();
    return (
      this._mode() === 'VIEW' &&
      current !== null &&
      current.receiptType === 'SALE' &&
      (current.status === 'SAVED' || current.status === 'PARTIALLY_RETURNED')
    );
  });

  readonly canNavigateNext = computed(() => {
    if (this._mode() !== 'VIEW') {
      return false;
    }
    // In VIEW mode, NEXT moves toward newer receipts and ultimately returns to a blank NEW receipt
    return true;
  });

  readonly canNavigatePrevious = computed(() => {
    if (this._mode() !== 'VIEW') {
      return this._filteredReceipts().length > 0 || this._navWindow().length > 0;
    }
    const idx = this._navIndex();
    const len = this._navWindow().length;
    if (len === 0) {
      return true;
    }
    return idx < len - 1 || this._navHasOlder();
  });

  readonly selectedRefillOption = computed(() => {
    const state = this._refillState();
    if (!state.product || !state.selectedParentId) {
      return null;
    }
    return (
      state.product.refillOptions.find((opt) => opt.parentProductId === state.selectedParentId) ?? null
    );
  });

  readonly refillParentMaxUnits = computed(() => {
    const state = this._refillState();
    if (!state.selectedParentId) {
      return 0;
    }
    return this.getLiveParentStock(state.selectedParentId, state.product);
  });

  readonly refillChildUnitsAdded = computed(() => {
    const opt = this.selectedRefillOption();
    const units = Number(this._refillState().parentUnits);
    if (!opt || opt.parentQuantity <= 0 || !Number.isFinite(units) || units <= 0) {
      return 0;
    }
    return Math.floor(units * (opt.childQuantity / opt.parentQuantity));
  });

  readonly refillParentRemainingAfter = computed(() => {
    const max = this.refillParentMaxUnits();
    const units = Number(this._refillState().parentUnits);
    const validUnits = Number.isFinite(units) && units > 0 ? units : 0;
    return this.roundQuantity(max - validUnits);
  });

  readonly returnTotalPreview = computed(() =>
    this.roundMoney(
      this._returnState().lines.reduce(
        (sum, line) => sum + this.roundMoney(line.returnQuantity * line.sellingPrice),
        0
      )
    )
  );

  readonly hasValidReturnSelection = computed(() => {
    const lines = this._returnState().lines;
    const hasPositive = lines.some((line) => line.returnQuantity > 0);
    const hasInvalid = lines.some(
      (line) => line.returnQuantity < 0 || line.returnQuantity > line.returnableQuantity
    );
    return hasPositive && !hasInvalid;
  });

  // =========================================================================
  // Catalog, History & Drafts Loading
  // =========================================================================

  loadCatalog(forceRefresh = false): Observable<CatalogProduct[]> {
    return this.catalogStore.loadCatalog(forceRefresh).pipe(
      tap(() => {
        if (this._mode() !== 'VIEW' && this._cartItems().length > 0) {
          this.revalidateCartWithLiveCatalog();
        }
      }),
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل قائمة المنتجات'));
        return throwError(() => err);
      })
    );
  }

  filterReceipts(params?: ReceiptFilterParams): void {
    const merged: ReceiptFilterParams = {
      ...this._lastFilterParams(),
      ...(params ?? {})
    };
    this._lastFilterParams.set(merged);
    this._historyLoading.set(true);

    this.api
      .filterReceipts(merged)
      .pipe(finalize(() => this._historyLoading.set(false)))
      .subscribe({
        next: (page) => {
          this._filteredReceipts.set(page.content ?? []);
          this._historyTotalElements.set(page.totalElements ?? 0);
        },
        error: (err) => {
          this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل سجل الفواتير'));
        }
      });
  }

  loadTemporaryReceiptsCount(): void {
    this.api.getTemporaryReceiptsCount().subscribe({
      next: (res) => this._draftsCount.set(res?.count ?? 0),
      error: (err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل عدد الفواتير المؤقتة'));
      }
    });
  }

  loadTemporaryReceipts(): void {
    this._historyLoading.set(true);
    this.api
      .getTemporaryReceipts()
      .pipe(finalize(() => this._historyLoading.set(false)))
      .subscribe({
        next: (list) => {
          const items = list ?? [];
          this._temporaryReceipts.set(items);
          this._draftsCount.set(items.length);
        },
        error: (err) => {
          this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل الفواتير المؤقتة'));
        }
      });
  }

  // =========================================================================
  // Receipt Viewing & Navigation
  // =========================================================================

  openReceiptInView(id: string): void {
    this._isLoading.set(true);
    this.api
      .getNavigationWindow(id, 5, 5)
      .pipe(finalize(() => this._isLoading.set(false)))
      .subscribe({
        next: (windowRes) => {
          this.applyNavigationWindow(windowRes);
        },
        error: () => {
          // Fallback to single receipt fetch (e.g., if receipt is outside finalized window)
          this.loadReceiptDirectly(id);
        }
      });
  }

  loadReceiptDirectly(id: string): void {
    this._isLoading.set(true);
    this.api
      .getReceiptById(id)
      .pipe(finalize(() => this._isLoading.set(false)))
      .subscribe({
        next: (receipt) => {
          this.resetNavigationWindow();
          this.setReceiptAsView(receipt);
        },
        error: (err) => {
          this.notifications.error(extractHttpErrorMessage(err, 'تعذر فتح الفاتورة المطلوبة'));
        }
      });
  }

  navigateReceipt(direction: 'PREVIOUS' | 'NEXT'): void {
    // From NEW or DRAFT_EDIT mode: PREVIOUS opens latest finalized receipt; NEXT does nothing
    if (this._mode() !== 'VIEW') {
      if (direction === 'PREVIOUS') {
        this.loadLatestFinalizedWindow();
      }
      return;
    }

    const windowList = this._navWindow();
    const idx = this._navIndex();

    if (windowList.length === 0 || idx < 0) {
      const current = this._currentReceipt();
      if (current?.id) {
        this.openReceiptInView(current.id);
      } else if (direction === 'PREVIOUS') {
        this.loadLatestFinalizedWindow();
      }
      return;
    }

    // Window is ordered newest-first: PREVIOUS (older) = idx + 1, NEXT (newer) = idx - 1
    if (direction === 'PREVIOUS') {
      if (idx + 1 < windowList.length) {
        const nextIdx = idx + 1;
        this._navIndex.set(nextIdx);
        this.setReceiptAsView(windowList[nextIdx]);
        return;
      }

      if (this._navHasOlder()) {
        const edgeReceipt = windowList[windowList.length - 1];
        this._isLoading.set(true);
        this.api
          .getNavigationWindow(edgeReceipt.id, 0, 10)
          .pipe(finalize(() => this._isLoading.set(false)))
          .subscribe({
            next: (res) => {
              const receipts = res.receipts ?? [];
              const targetIdx = Math.min(res.currentIndex + 1, receipts.length - 1);
              this._navWindow.set(receipts);
              this._navHasOlder.set(res.hasOlder);
              this._navHasNewer.set(res.hasNewer);
              if (receipts[targetIdx]) {
                this._navIndex.set(targetIdx);
                this.setReceiptAsView(receipts[targetIdx]);
              }
            },
            error: (err) => {
              this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل الفواتير السابقة'));
            }
          });
      } else {
        this.notifications.info('لا توجد فواتير أقدم');
      }
      return;
    }

    // direction === 'NEXT' (move toward newer receipts; past newest opens a blank NEW receipt)
    if (idx - 1 >= 0) {
      const nextIdx = idx - 1;
      this._navIndex.set(nextIdx);
      this.setReceiptAsView(windowList[nextIdx]);
      return;
    }

    if (this._navHasNewer()) {
      const edgeReceipt = windowList[0];
      this._isLoading.set(true);
      this.api
        .getNavigationWindow(edgeReceipt.id, 10, 0)
        .pipe(finalize(() => this._isLoading.set(false)))
        .subscribe({
          next: (res) => {
            const receipts = res.receipts ?? [];
            const targetIdx = Math.max(res.currentIndex - 1, 0);
            this._navWindow.set(receipts);
            this._navHasOlder.set(res.hasOlder);
            this._navHasNewer.set(res.hasNewer);
            if (receipts[targetIdx]) {
              this._navIndex.set(targetIdx);
              this.setReceiptAsView(receipts[targetIdx]);
            }
          },
          error: (err) => {
            this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل الفواتير الأحدث'));
          }
        });
    } else {
      this.clearCart();
    }
  }

  private loadLatestFinalizedWindow(): void {
    this._isLoading.set(true);
    this.api
      .getNavigationWindow(undefined, 0, 10)
      .pipe(finalize(() => this._isLoading.set(false)))
      .subscribe({
        next: (windowRes) => {
          if (!windowRes.receipts || windowRes.receipts.length === 0) {
            this.notifications.info('لا توجد فواتير محفوظة بعد');
            return;
          }
          this.applyNavigationWindow(windowRes);
        },
        error: (err) => {
          this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل آخر فاتورة'));
        }
      });
  }

  private applyNavigationWindow(res: {
    currentIndex: number;
    hasOlder: boolean;
    hasNewer: boolean;
    receipts: ReceiptResponseDto[];
  }): void {
    const receipts = res.receipts ?? [];
    this._navWindow.set(receipts);
    this._navHasOlder.set(res.hasOlder);
    this._navHasNewer.set(res.hasNewer);

    if (receipts.length > 0 && res.currentIndex >= 0 && res.currentIndex < receipts.length) {
      this._navIndex.set(res.currentIndex);
      this.setReceiptAsView(receipts[res.currentIndex]);
    } else {
      this._navIndex.set(-1);
    }
  }

  private resetNavigationWindow(): void {
    this._navWindow.set([]);
    this._navIndex.set(-1);
    this._navHasOlder.set(false);
    this._navHasNewer.set(false);
  }

  // =========================================================================
  // Sales, Drafts, VOID, RETURN & Print Operations
  // =========================================================================

  buildReceiptPayload(): ReceiptRequestDto {
    const header = this._draftHeader();
    const items = this._cartItems();

    return {
      customerName: header.customerName.trim() || null,
      customerPhone: header.customerPhone.trim() || null,
      customerId: header.customerId,
      paymentMethod: header.paymentMethod || 'CASH',
      receiptType: 'SALE',
      tax: 0,
      discount: 0,
      items: items.map((item) => ({
        ...(item.receiptItemId ? { id: item.receiptItemId } : {}),
        productId: item.productId,
        scannedBarcode: item.scannedBarcode,
        productName: item.productName,
        quantity: item.quantity,
        sellingPrice: item.sellingPrice,
        buyingPrice: item.buyingPrice,
        total: item.total
      }))
    };
  }

  createReceipt(): Observable<ReceiptResponseDto> {
    const payload = this.buildReceiptPayload();
    this._isSaving.set(true);

    return this.api.createReceipt(payload).pipe(
      tap((savedReceipt) => {
        this.syncCatalogFromReceiptResponse(savedReceipt);
        this.clearCart();
        this.filterReceipts({ page: 0 });
      }),
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'فشل حفظ الفاتورة'));
        return throwError(() => err);
      }),
      finalize(() => this._isSaving.set(false))
    );
  }

  saveTemporaryReceipt(): Observable<ReceiptResponseDto> {
    const payload = this.buildReceiptPayload();
    const current = this._currentReceipt();
    const isExistingDraft = this._mode() === 'DRAFT_EDIT' && Boolean(current?.id) && current?.status === 'DRAFT';

    this._isSaving.set(true);
    const request$ = isExistingDraft
      ? this.api.updateTemporaryReceipt(current!.id, payload)
      : this.api.createTemporaryReceipt(payload);

    return request$.pipe(
      tap(() => {
        this.clearCart();
        this.loadTemporaryReceiptsCount();
        this.loadTemporaryReceipts();
      }),
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'فشل حفظ الفاتورة مؤقتاً'));
        return throwError(() => err);
      }),
      finalize(() => this._isSaving.set(false))
    );
  }

  completeTemporaryReceipt(id: string): Observable<ReceiptResponseDto> {
    const payload = this.buildReceiptPayload();
    this._isSaving.set(true);

    return this.api.completeTemporaryReceipt(id, payload).pipe(
      tap((savedReceipt) => {
        this.syncCatalogFromReceiptResponse(savedReceipt);
        this.clearCart();
        this.loadTemporaryReceiptsCount();
        this.loadTemporaryReceipts();
        this.filterReceipts({ page: 0 });
      }),
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'فشل إتمام الفاتورة المؤقتة'));
        return throwError(() => err);
      }),
      finalize(() => this._isSaving.set(false))
    );
  }

  loadDraftReceipt(id: string): Observable<ReceiptResponseDto> {
    this._isLoading.set(true);
    return this.api.getReceiptById(id).pipe(
      tap((receipt) => {
        this.setDraftReceiptForEditing(receipt);
      }),
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'تعذر فتح الفاتورة المؤقتة'));
        return throwError(() => err);
      }),
      finalize(() => this._isLoading.set(false))
    );
  }

  deleteTemporaryReceipt(id: string): Observable<DeleteReceiptResponseDto> {
    this._isSaving.set(true);
    return this.api.deleteTemporaryReceipt(id).pipe(
      tap((res) => {
        if (res.isDeleted) {
          this._temporaryReceipts.update((list) => list.filter((item) => item.id !== id));
          this._draftsCount.set(this._temporaryReceipts().length);
          if (this._currentReceipt()?.id === id) {
            this.clearCart();
          }
        }
      }),
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'فشل حذف الفاتورة المؤقتة'));
        return throwError(() => err);
      }),
      finalize(() => this._isSaving.set(false))
    );
  }

  voidCurrentReceipt(receiptId: string): Observable<ReceiptResponseDto> {
    this._isSaving.set(true);
    return this.api.voidReceipt(receiptId).pipe(
      tap((voidReceipt) => {
        this.syncCatalogFromReceiptResponse(voidReceipt);
        this.filterReceipts({ page: 0 });
        this.openReceiptInView(voidReceipt.id);
      }),
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'فشل إلغاء الفاتورة'));
        return throwError(() => err);
      }),
      finalize(() => this._isSaving.set(false))
    );
  }

  openReturnDialog(receipt: ReceiptResponseDto): void {
    const lines: ReturnLineDraft[] = receipt.items.map((item) => {
      const alreadyReturned = this.roundQuantity(Number(item.alreadyReturnedQuantity) || 0);
      const returnable = this.roundQuantity(Math.max(0, Number(item.quantity) - alreadyReturned));
      return {
        receiptItemId: item.id,
        productId: item.productId,
        scannedBarcode: item.scannedBarcode || item.productCode,
        productName: item.productName,
        soldQuantity: Number(item.quantity),
        alreadyReturnedQuantity: alreadyReturned,
        returnableQuantity: returnable,
        sellingPrice: Number(item.sellingPrice),
        returnQuantity: 0
      };
    });

    const preferredMethod: PaymentMethod =
      receipt.paymentMethod === 'TRANSFER' ? 'TRANSFER' : 'CASH';

    this._returnState.set({
      isOpen: true,
      receipt,
      lines,
      paymentMethod: preferredMethod,
      isSubmitting: false
    });
  }

  closeReturnDialog(): void {
    this._returnState.set({ ...INITIAL_RETURN_STATE });
  }

  updateReturnLineQuantity(receiptItemId: string, rawQuantity: number): void {
    const parsed = Number(rawQuantity);
    this._returnState.update((state) => ({
      ...state,
      lines: state.lines.map((line) => {
        if (line.receiptItemId !== receiptItemId) {
          return line;
        }
        const safeQty = Number.isFinite(parsed) ? this.roundQuantity(Math.max(0, parsed)) : 0;
        return {
          ...line,
          returnQuantity: Math.min(safeQty, line.returnableQuantity)
        };
      })
    }));
  }

  setReturnAllRemaining(): void {
    this._returnState.update((state) => ({
      ...state,
      lines: state.lines.map((line) => ({
        ...line,
        returnQuantity: line.returnableQuantity
      }))
    }));
  }

  updateReturnPaymentMethod(paymentMethod: PaymentMethod): void {
    this._returnState.update((state) => ({
      ...state,
      paymentMethod
    }));
  }

  submitReturnDialog(): Observable<ReceiptResponseDto> {
    const state = this._returnState();
    if (!state.receipt) {
      return throwError(() => new Error('لا توجد فاتورة محددة للمرتجع'));
    }

    const selectedItems = state.lines
      .filter((line) => line.returnQuantity > 0)
      .map((line) => ({
        originalReceiptItemId: line.receiptItemId,
        productId: line.productId,
        scannedBarcode: line.scannedBarcode,
        quantity: line.returnQuantity
      }));

    if (selectedItems.length === 0) {
      return throwError(() => new Error('يرجى تحديد كمية مرتجعة لصنف واحد على الأقل'));
    }

    const request: ReturnReceiptRequest = {
      items: selectedItems,
      paymentMethod: state.paymentMethod
    };

    this._returnState.update((s) => ({ ...s, isSubmitting: true }));
    return this.api.returnReceipt(state.receipt.id, request).pipe(
      tap((returnReceipt) => {
        this.syncCatalogFromReceiptResponse(returnReceipt);
        this.closeReturnDialog();
        this.filterReceipts({ page: 0 });
        this.openReceiptInView(returnReceipt.id);
      }),
      catchError((err) => {
        this._returnState.update((s) => ({ ...s, isSubmitting: false }));
        this.notifications.error(extractHttpErrorMessage(err, 'فشل تسجيل المرتجع'));
        return throwError(() => err);
      })
    );
  }

  printReceipt(id: string): Observable<void> {
    this._isPrinting.set(true);
    return this.api.printReceipt(id).pipe(
      catchError((err) => {
        return throwError(() => err);
      }),
      finalize(() => this._isPrinting.set(false))
    );
  }

  previewReceipt(id: string): Observable<string> {
    return this.api.previewReceipt(id).pipe(
      catchError((err) => {
        this.notifications.error(extractHttpErrorMessage(err, 'تعذر تحميل معاينة الفاتورة'));
        return throwError(() => err);
      })
    );
  }

  // =========================================================================
  // Cart & Header Mutations
  // =========================================================================

  updateDraftHeader(patch: Partial<DraftHeaderInfo>): void {
    this._draftHeader.update((header) => ({ ...header, ...patch }));
  }

  getAggregatedCartQuantity(productId: string, excludeLineKey?: string): number {
    return this.roundQuantity(
      this._cartItems()
        .filter((item) => item.productId === productId && item.lineKey !== excludeLineKey)
        .reduce((sum, item) => sum + item.quantity, 0)
    );
  }

  addCartItem(product: CatalogProduct, scannedBarcode: string, quantity = 1): CartItem {
    const canonicalProduct = this.catalogStore.findById(product.id) ?? product;
    const barcode =
      scannedBarcode?.trim() || canonicalProduct.primaryBarcode || canonicalProduct.barcodes[0] || canonicalProduct.code || '';
    const lineKey = this.buildLineKey(canonicalProduct.id, barcode);
    const items = [...this._cartItems()];
    const existingIdx = items.findIndex((i) => i.lineKey === lineKey);

    let targetItem: CartItem;
    if (existingIdx >= 0) {
      const existing = items[existingIdx];
      const nextQty = this.roundQuantity(existing.quantity + quantity);
      targetItem = {
        ...existing,
        product: canonicalProduct,
        productName: canonicalProduct.name,
        sellingPrice: canonicalProduct.effectiveSellingPrice,
        buyingPrice: canonicalProduct.applicableBuyingPrice,
        quantity: nextQty,
        total: this.roundMoney(nextQty * canonicalProduct.effectiveSellingPrice)
      };
      items[existingIdx] = targetItem;
    } else {
      const normalizedQty = this.roundQuantity(quantity);
      targetItem = {
        lineKey,
        productId: canonicalProduct.id,
        scannedBarcode: barcode,
        productName: canonicalProduct.name,
        quantity: normalizedQty,
        sellingPrice: canonicalProduct.effectiveSellingPrice,
        buyingPrice: canonicalProduct.applicableBuyingPrice,
        total: this.roundMoney(normalizedQty * canonicalProduct.effectiveSellingPrice),
        remainingStock: canonicalProduct.stockQuantity,
        product: canonicalProduct
      };
      items.push(targetItem);
    }

    this._cartItems.set(this.recalculateCartStock(items, this._mode()));
    return this._cartItems().find((i) => i.lineKey === lineKey) ?? targetItem;
  }

  removeCartItem(lineKey: string): void {
    const next = this._cartItems().filter((item) => item.lineKey !== lineKey);
    this._cartItems.set(this.recalculateCartStock(next, this._mode()));
  }

  updateItemQuantityByDelta(lineKey: string, delta: number): void {
    const items = [...this._cartItems()];
    const idx = items.findIndex((i) => i.lineKey === lineKey);
    if (idx < 0) {
      return;
    }

    const nextQty = this.roundQuantity(items[idx].quantity + delta);
    if (nextQty <= 0) {
      items.splice(idx, 1);
    } else {
      items[idx] = {
        ...items[idx],
        quantity: nextQty,
        total: this.roundMoney(nextQty * items[idx].sellingPrice)
      };
    }

    this._cartItems.set(this.recalculateCartStock(items, this._mode()));
  }

  updateCartItemField(
    lineKey: string,
    field: 'sellingPrice' | 'quantity' | 'total',
    newValue: number
  ): void {
    const items = [...this._cartItems()];
    const idx = items.findIndex((i) => i.lineKey === lineKey);
    if (idx < 0) {
      return;
    }

    const item = { ...items[idx] };
    if (field === 'sellingPrice') {
      item.sellingPrice = this.roundMoney(newValue);
      item.total = this.roundMoney(item.quantity * item.sellingPrice);
    } else if (field === 'quantity') {
      item.quantity = this.roundQuantity(newValue);
      item.total = this.roundMoney(item.quantity * item.sellingPrice);
    } else if (field === 'total') {
      item.total = this.roundMoney(newValue);
      if (item.sellingPrice > 0) {
        item.quantity = this.roundQuantity(item.total / item.sellingPrice);
      }
    }

    if (item.quantity <= 0) {
      items.splice(idx, 1);
    } else {
      items[idx] = item;
    }

    this._cartItems.set(this.recalculateCartStock(items, this._mode()));
  }

  clearCart(): void {
    this._mode.set('NEW');
    this._cartItems.set([]);
    this._currentReceipt.set(null);
    this._draftHeader.set({ ...INITIAL_DRAFT_HEADER });
    this.resetNavigationWindow();
  }

  // =========================================================================
  // Two-Step Refill State & Orchestration
  // =========================================================================

  openRefillDialog(
    product: CatalogProduct,
    scannedBarcode: string,
    originalSaleQuantity: number,
    missingChildQty: number
  ): void {
    const options = product.refillOptions ?? [];
    if (options.length === 0) {
      return;
    }

    const preferredParent = options.find((opt) => opt.isDefault) ?? options[0];
    const capableParent = options
      .map((opt) => ({
        opt,
        liveStock: this.getLiveParentStock(opt.parentProductId, product)
      }))
      .filter((entry) => entry.liveStock > 0)
      .sort((a, b) => b.liveStock - a.liveStock)
      .find((entry) => {
        const maxChild = entry.liveStock * (entry.opt.childQuantity / entry.opt.parentQuantity);
        return maxChild >= missingChildQty;
      })?.opt;

    const chosenParent = capableParent ?? preferredParent;
    const minParentUnits =
      chosenParent.childQuantity > 0
        ? Math.max(1, Math.ceil((missingChildQty * chosenParent.parentQuantity) / chosenParent.childQuantity))
        : 1;
    const maxParentUnits = this.getLiveParentStock(chosenParent.parentProductId, product);
    const initialUnits = maxParentUnits > 0 ? Math.min(minParentUnits, Math.floor(maxParentUnits) || 1) : 1;

    this._refillState.set({
      step: 'select',
      product,
      scannedBarcode: scannedBarcode || product.primaryBarcode || product.barcodes[0] || '',
      originalSaleQuantity,
      selectedParentId: chosenParent.parentProductId,
      parentUnits: Math.max(1, initialUnits),
      validation: null,
      isSubmitting: false
    });
  }

  selectRefillParent(parentProductId: string): void {
    this._refillState.update((state) => ({
      ...state,
      selectedParentId: parentProductId,
      parentUnits: 1
    }));
  }

  setRefillParentUnits(units: number): void {
    this._refillState.update((state) => ({
      ...state,
      parentUnits: units
    }));
  }

  normalizeRefillParentUnits(): void {
    this._refillState.update((state) => {
      const parsed = Math.floor(Number(state.parentUnits));
      return {
        ...state,
        parentUnits: !Number.isFinite(parsed) || parsed < 1 ? 1 : parsed
      };
    });
  }

  incrementRefillParentUnits(): void {
    const max = Math.floor(this.refillParentMaxUnits());
    if (max <= 0) {
      return;
    }
    this._refillState.update((state) => ({
      ...state,
      parentUnits: Math.min(max, Math.max(1, Math.floor(Number(state.parentUnits) || 0) + 1))
    }));
  }

  decrementRefillParentUnits(): void {
    this._refillState.update((state) => ({
      ...state,
      parentUnits: Math.max(1, Math.floor(Number(state.parentUnits) || 1) - 1)
    }));
  }

  cancelRefill(): void {
    this._refillState.set({ ...INITIAL_REFILL_STATE });
  }

  async validateAndProceedRefill(): Promise<CartItem | null> {
    this.normalizeRefillParentUnits();
    const state = this._refillState();
    const childQty = this.refillChildUnitsAdded();

    if (
      !state.product ||
      !state.selectedParentId ||
      childQty < 1 ||
      this.refillParentMaxUnits() <= 0 ||
      this.refillParentRemainingAfter() < 0
    ) {
      return null;
    }

    this._refillState.update((s) => ({ ...s, isSubmitting: true }));
    try {
      const validation = await firstValueFrom(
        this.api.validateRefill({
          childBarcode: state.scannedBarcode || state.product.primaryBarcode || state.product.barcodes[0] || '',
          parentProductId: state.selectedParentId,
          requestedChildQuantity: childQty
        })
      );

      this._refillState.update((s) => ({ ...s, validation, isSubmitting: false }));

      if (validation.pricingChangeRequired) {
        this._refillState.update((s) => ({ ...s, step: 'pricing' }));
        return null;
      }

      return await this.executeRefill(false);
    } catch (err) {
      this._refillState.update((s) => ({ ...s, isSubmitting: false }));
      this.notifications.error(extractHttpErrorMessage(err, 'فشل التحقق من إعادة التعبئة'));
      return null;
    }
  }

  async executeRefill(acceptPricingChange: boolean): Promise<CartItem | null> {
    const state = this._refillState();
    const validation = state.validation;
    const childQty = this.refillChildUnitsAdded();

    if (!state.product || !state.selectedParentId || !validation || childQty < 1) {
      return null;
    }

    const request: RefillExecuteRequest = {
      childBarcode: state.scannedBarcode || state.product.primaryBarcode || state.product.barcodes[0] || '',
      parentProductId: state.selectedParentId,
      requestedChildQuantity: childQty,
      acceptPricingChange,
      ...(validation.pricingChangeRequired
        ? {
            expectedNewBuyingPrice: validation.newBuyingPrice,
            expectedProposedSellingPrice: validation.proposedSellingPrice,
            expectedMarkupPercentage: validation.currentMarkupPercentage
          }
        : {})
    };

    const currentParentStock = this.getLiveParentStock(state.selectedParentId, state.product);
    const requiredParentQty = Number(validation.requiredParentQuantity ?? state.parentUnits);
    const nextParentStock = this.roundQuantity(Math.max(0, currentParentStock - requiredParentQty));

    this._refillState.update((s) => ({ ...s, isSubmitting: true }));
    try {
      const updatedDto = await firstValueFrom(this.api.executeRefill(request));
      const updatedProduct = this.catalogStore.applyRefillUpdate(
        updatedDto,
        state.selectedParentId,
        nextParentStock
      );

      this.syncProductInCartLines(updatedProduct);
      const addedLine = this.addCartItem(updatedProduct, state.scannedBarcode, state.originalSaleQuantity);

      this.cancelRefill();
      this.notifications.success('تمت إعادة التعبئة وتحديث الرصيد بنجاح');
      return addedLine;
    } catch (err) {
      this._refillState.update((s) => ({ ...s, isSubmitting: false }));

      // Handle 409 CONFLICT freshness expiry by re-validating and refreshing the pricing proposal
      if (err instanceof HttpErrorResponse && err.status === 409) {
        this.notifications.warning('تغيرت أسعار التعبئة أثناء التأكيد، جاري تحديث العرض...');
        await this.refreshRefillProposalAfterConflict();
        return null;
      }

      this.notifications.error(extractHttpErrorMessage(err, 'فشل تنفيذ إعادة التعبئة'));
      return null;
    }
  }

  getLiveParentStock(parentProductId: string, childProduct?: CatalogProduct | null): number {
    const parent = this.catalogStore.findById(parentProductId);
    if (parent) {
      return parent.stockQuantity;
    }
    const opt = childProduct?.refillOptions?.find((o) => o.parentProductId === parentProductId);
    return opt?.parentStock ?? 0;
  }

  // =========================================================================
  // Internal State Mapping & Stock Validation Helpers
  // =========================================================================

  private async refreshRefillProposalAfterConflict(): Promise<void> {
    const state = this._refillState();
    const childQty = this.refillChildUnitsAdded();
    if (!state.product || !state.selectedParentId || childQty < 1) {
      return;
    }

    this._refillState.update((s) => ({ ...s, isSubmitting: true }));
    try {
      const freshValidation: RefillValidateResponse = await firstValueFrom(
        this.api.validateRefill({
          childBarcode: state.scannedBarcode || state.product.primaryBarcode || state.product.barcodes[0] || '',
          parentProductId: state.selectedParentId,
          requestedChildQuantity: childQty
        })
      );
      this._refillState.update((s) => ({
        ...s,
        validation: freshValidation,
        step: freshValidation.pricingChangeRequired ? 'pricing' : 'select',
        isSubmitting: false
      }));
    } catch (err) {
      this._refillState.update((s) => ({ ...s, isSubmitting: false }));
      this.notifications.error(extractHttpErrorMessage(err, 'تعذر إعادة التحقق من أسعار التعبئة'));
    }
  }

  private setReceiptAsView(receipt: ReceiptResponseDto): void {
    this._mode.set('VIEW');
    this._currentReceipt.set(receipt);
    this._draftHeader.set({
      paymentMethod: receipt.paymentMethod || 'CASH',
      customerName: receipt.customerName ?? '',
      customerPhone: receipt.customerPhone ?? '',
      customerId: receipt.customerId ?? null
    });

    const mappedItems: CartItem[] = (receipt.items ?? []).map((item) => {
      const catalogProduct =
        this.catalogStore.findById(item.productId) ??
        this.catalogStore.findByBarcode(item.scannedBarcode || item.productCode) ??
        this.createFallbackProduct(item);

      return {
        lineKey: item.id,
        receiptItemId: item.id,
        productId: item.productId,
        scannedBarcode: item.scannedBarcode || item.productCode,
        productName: item.productName,
        quantity: Number(item.quantity),
        sellingPrice: Number(item.sellingPrice),
        buyingPrice: Number(item.buyingPrice ?? catalogProduct.applicableBuyingPrice),
        total: Number(item.totalPrice),
        remainingStock: Number(item.currentRemainingStock ?? item.remainingStock ?? catalogProduct.stockQuantity),
        currentRemainingStock: Number(item.currentRemainingStock ?? catalogProduct.stockQuantity),
        alreadyReturnedQuantity: Number(item.alreadyReturnedQuantity ?? 0),
        product: catalogProduct
      };
    });

    this._cartItems.set(mappedItems);
  }

  private setDraftReceiptForEditing(receipt: ReceiptResponseDto): void {
    this._mode.set('DRAFT_EDIT');
    this._currentReceipt.set(receipt);
    this._draftHeader.set({
      paymentMethod: receipt.paymentMethod === 'TRANSFER' ? 'TRANSFER' : 'CASH',
      customerName: receipt.customerName ?? '',
      customerPhone: receipt.customerPhone ?? '',
      customerId: receipt.customerId ?? null
    });
    this.resetNavigationWindow();

    let updatedPriceCount = 0;
    const rawItems: CartItem[] = (receipt.items ?? []).map((item, idx) => {
      const catalogProduct =
        this.catalogStore.findById(item.productId) ??
        this.catalogStore.findByBarcode(item.scannedBarcode || item.productCode);

      const resolvedProduct = catalogProduct ?? this.createFallbackProduct(item);
      const barcode = item.scannedBarcode || item.productCode || resolvedProduct.primaryBarcode || '';
      const savedPrice = this.roundMoney(Number(item.sellingPrice));
      const livePrice = catalogProduct
        ? this.roundMoney(catalogProduct.effectiveSellingPrice)
        : savedPrice;

      if (catalogProduct && livePrice !== savedPrice) {
        updatedPriceCount++;
      }

      const quantity = this.roundQuantity(Number(item.quantity));
      return {
        // Keep distinct draft lines even if the same barcode appeared twice in a saved draft
        lineKey: `${this.buildLineKey(resolvedProduct.id, barcode)}::draft-${idx}`,
        receiptItemId: item.id,
        productId: resolvedProduct.id,
        scannedBarcode: barcode,
        productName: catalogProduct?.name || item.productName,
        quantity,
        sellingPrice: livePrice,
        buyingPrice: catalogProduct?.applicableBuyingPrice ?? Number(item.buyingPrice ?? 0),
        total: this.roundMoney(quantity * livePrice),
        remainingStock: resolvedProduct.stockQuantity,
        currentRemainingStock: resolvedProduct.stockQuantity,
        product: resolvedProduct
      };
    });

    // Drafts do NOT reserve stock in DB -> validate strictly against live stock (no originalQuantity addition)
    this._cartItems.set(this.recalculateCartStock(rawItems, 'DRAFT_EDIT'));

    if (updatedPriceCount > 0) {
      this.notifications.info(
        `تم تحديث سعر ${updatedPriceCount} ${updatedPriceCount === 1 ? 'صنف' : 'أصناف'} وفق أحدث تسعير للفرع`
      );
    }
  }

  private syncCatalogFromReceiptResponse(receipt: ReceiptResponseDto): void {
    if (!receipt?.items || receipt.items.length === 0) {
      return;
    }

    for (const item of receipt.items) {
      if (item.remainingStock != null) {
        this.catalogStore.setStockBalance(item.productId, Number(item.remainingStock));
      } else {
        const delta = receipt.receiptType === 'SALE' ? -Number(item.quantity) : Number(item.quantity);
        this.catalogStore.adjustStock(item.productId, delta);
      }
    }
  }

  private syncProductInCartLines(updatedProduct: CatalogProduct): void {
    const items = this._cartItems();
    if (items.length === 0) {
      return;
    }

    let changed = false;
    const next = items.map((item) => {
      if (item.productId !== updatedProduct.id) {
        return item;
      }
      changed = true;
      return {
        ...item,
        product: updatedProduct,
        productName: updatedProduct.name,
        sellingPrice: updatedProduct.effectiveSellingPrice,
        buyingPrice: updatedProduct.applicableBuyingPrice,
        total: this.roundMoney(item.quantity * updatedProduct.effectiveSellingPrice)
      };
    });

    if (changed) {
      this._cartItems.set(this.recalculateCartStock(next, this._mode()));
    }
  }

  private revalidateCartWithLiveCatalog(): void {
    const current = this._cartItems();
    const synced = current.map((item) => {
      const liveProduct = this.catalogStore.findById(item.productId);
      return liveProduct ? { ...item, product: liveProduct } : item;
    });
    this._cartItems.set(this.recalculateCartStock(synced, this._mode()));
  }

  /**
   * Aggregates requested quantity across all cart lines sharing the same productId
   * so scanning multiple active barcodes of one product cannot oversell stock.
   */
  private recalculateCartStock(items: CartItem[], mode: ReceiptMode): CartItem[] {
    if (mode === 'VIEW') {
      return items.map((item) => ({ ...item, stockError: undefined }));
    }

    const totalByProductId = new Map<string, number>();
    const lineCountByProductId = new Map<string, number>();

    for (const item of items) {
      totalByProductId.set(
        item.productId,
        this.roundQuantity((totalByProductId.get(item.productId) ?? 0) + item.quantity)
      );
      lineCountByProductId.set(item.productId, (lineCountByProductId.get(item.productId) ?? 0) + 1);
    }

    return items.map((item) => {
      const liveProduct = this.catalogStore.findById(item.productId) ?? item.product;
      const totalRequested = totalByProductId.get(item.productId) ?? item.quantity;

      if (liveProduct.type === 'service') {
        return {
          ...item,
          product: liveProduct,
          remainingStock: liveProduct.stockQuantity,
          stockError: undefined
        };
      }

      const liveStock = liveProduct.stockQuantity;
      const remaining = this.roundQuantity(liveStock - totalRequested);
      const isSplitAcrossLines = (lineCountByProductId.get(item.productId) ?? 1) > 1;

      const stockError =
        totalRequested > liveStock
          ? isSplitAcrossLines
            ? `إجمالي الكمية للصنف (${totalRequested}) عبر الباركودات يتجاوز الرصيد المتاح (${liveStock})`
            : `الكمية المطلوبة (${totalRequested}) تتجاوز الرصيد المتاح (${liveStock})`
          : undefined;

      return {
        ...item,
        product: liveProduct,
        remainingStock: remaining,
        stockError
      };
    });
  }

  private createFallbackProduct(item: {
    productId: string;
    scannedBarcode: string;
    productCode: string;
    productName: string;
    sellingPrice: number;
    buyingPrice: number | null;
    currentRemainingStock?: number;
    remainingStock?: number | null;
  }): CatalogProduct {
    const barcode = item.scannedBarcode || item.productCode || '';
    return {
      id: item.productId,
      code: barcode || null,
      primaryBarcode: barcode || null,
      barcodes: barcode ? [barcode] : [],
      name: item.productName,
      effectiveSellingPrice: Number(item.sellingPrice) || 0,
      baseSellingPrice: Number(item.sellingPrice) || 0,
      isCustomPrice: false,
      applicableBuyingPrice: Number(item.buyingPrice) || 0,
      expectedMarkupPercentage: null,
      stockQuantity: Number(item.currentRemainingStock ?? item.remainingStock ?? 0),
      categoryId: null,
      manufacturerId: null,
      productGroupId: null,
      status: 'active',
      type: 'inventory',
      refillOptions: []
    };
  }

  private buildLineKey(productId: string, scannedBarcode: string): string {
    return `${productId}::${scannedBarcode.trim().toLowerCase()}`;
  }

  private roundMoney(value: number): number {
    return Math.round(value * 100) / 100;
  }

  private roundQuantity(value: number): number {
    return roundQuantity(value);
  }
}
