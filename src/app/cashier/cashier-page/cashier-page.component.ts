// 1. Imports and dependencies
import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  HostListener,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { Observable, debounceTime } from 'rxjs';
import { AuthService } from '../../auth/service/auth.service';
import { ProductSearchPopupComponent } from '../../common/components/product-search-popup/product-search-popup.component';
import { SidebarComponent } from '../../common/components/sidebar/sidebar.component';
import { ConfirmService } from '../../common/service/confirm.service';
import { NotificationService } from '../../common/service/notification.service';
import { copyTextToClipboard } from '../../common/utils/clipboard.utils';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import { CatalogProduct } from '../../products/product.models';
import { ProductCatalogStore } from '../../products/service/product-catalog.store';
import { ProductSearchService } from '../../products/service/product-search.service';
import { SettingsService } from '../../settings/service/settings.service';
import {
  CartItem,
  ReceiptFilterParams,
  ReceiptResponseDto,
  ReceiptStatus,
  ReceiptType
} from '../cashier.models';
import {
  ACTIVE_PAYMENT_METHODS,
  PaymentMethod,
  getPaymentMethodLabel
} from '../payment-methods.config';
import { CashierStateService } from '../service/cashier-state.service';

export type ReceiptTableNavCol = 'name' | 'sellingPrice' | 'quantity' | 'total';
const RECEIPT_TABLE_NAV_COLS: readonly ReceiptTableNavCol[] = [
  'name',
  'sellingPrice',
  'quantity',
  'total'
];

// 2. Component configuration
@Component({
  selector: 'app-cashier-page',
  standalone: true,
  imports: [
    DatePipe,
    DecimalPipe,
    FormsModule,
    ReactiveFormsModule,
    SidebarComponent,
    ProductSearchPopupComponent
  ],
  templateUrl: './cashier-page.component.html',
  styleUrl: './cashier-page.component.css',
  encapsulation: ViewEncapsulation.Emulated,
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class CashierPageComponent implements OnInit {
  // 3. State and properties
  readonly state = inject(CashierStateService);
  private readonly catalogStore = inject(ProductCatalogStore);
  private readonly productSearch = inject(ProductSearchService);
  private readonly settingsService = inject(SettingsService);
  private readonly authService = inject(AuthService);
  private readonly confirmService = inject(ConfirmService);
  private readonly notifications = inject(NotificationService);
  private readonly fb = inject(FormBuilder);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly elementRef = inject(ElementRef<HTMLElement>);
  private readonly destroyRef = inject(DestroyRef);
  private readonly sanitizer = inject(DomSanitizer);

  @ViewChild('searchInput') searchInput?: ElementRef<HTMLInputElement>;
  @ViewChild('paidInput') paidInput?: ElementRef<HTMLInputElement>;
  @ViewChildren('rowQtyInput') rowQtyInputs?: QueryList<ElementRef<HTMLInputElement>>;

  // Exposed state signals
  readonly products = this.state.products;
  readonly catalogLoading = this.state.catalogLoading;
  readonly cartItems = this.state.cartItems;
  readonly mode = this.state.mode;
  readonly currentReceipt = this.state.currentReceipt;
  readonly draftHeader = this.state.draftHeader;
  readonly distinctItemsCount = this.state.distinctItemsCount;
  readonly totalQuantity = this.state.totalQuantity;
  readonly finalTotal = this.state.finalTotal;
  readonly hasStockErrors = this.state.hasStockErrors;
  readonly canVoidOrReturn = this.state.canVoidOrReturn;
  readonly canNavigatePrevious = this.state.canNavigatePrevious;
  readonly canNavigateNext = this.state.canNavigateNext;

  readonly filteredReceipts = this.state.filteredReceipts;
  readonly historyLoading = this.state.historyLoading;
  readonly temporaryReceipts = this.state.temporaryReceipts;
  readonly draftsCount = this.state.draftsCount;

  readonly isLoading = this.state.isLoading;
  readonly isSaving = this.state.isSaving;
  readonly isPrinting = this.state.isPrinting;
  readonly isBusy = computed(() => this.isLoading() || this.isSaving() || this.isPrinting());
  readonly isAdmin = this.authService.isAdmin;

  readonly refillState = this.state.refillState;
  readonly selectedRefillOption = this.state.selectedRefillOption;
  readonly refillParentMaxUnits = this.state.refillParentMaxUnits;
  readonly refillChildUnitsAdded = this.state.refillChildUnitsAdded;
  readonly refillParentRemainingAfter = this.state.refillParentRemainingAfter;

  readonly returnState = this.state.returnState;
  readonly returnTotalPreview = this.state.returnTotalPreview;
  readonly hasValidReturnSelection = this.state.hasValidReturnSelection;

  readonly activePaymentMethods = ACTIVE_PAYMENT_METHODS;
  readonly isEditableMode = computed(() => this.mode() !== 'VIEW');

  readonly cashierDisplayName = computed(() => {
    const receipt = this.currentReceipt();
    if (this.mode() === 'VIEW' && receipt?.cashierName) {
      return receipt.cashierName;
    }
    const user = this.authService.currentUser();
    return user?.fullName || user?.username || '';
  });

  readonly formattedTotalParts = computed(() => {
    const val = Number(this.finalTotal()) || 0;
    const [integerPart, decimalPart] = val.toFixed(2).split('.');
    return { integerPart, decimalPart: `.${decimalPart}` };
  });

  // UI & layout signals
  readonly leftSidebarExpanded = signal(false);
  readonly rightSidebarVisible = signal(false);
  readonly sidebarActiveTab = signal<'PERMANENT' | 'TEMPORARY'>('PERMANENT');
  readonly showAdvancedFilters = signal(false);

  // Barcode input & popup signals
  readonly popupOpen = signal(false);
  readonly popupInitialQuery = signal('');
  readonly searchTerm = signal('');
  readonly barcodeNotFound = signal<string | null>(null);

  // Payment overlay signals
  readonly showPaymentScreen = signal(false);
  readonly paidAmount = signal<number>(0);
  readonly changeAmount = computed(() => Math.max(0, this.paidAmount() - this.finalTotal()));

  // Confirmation & preview modal signals
  readonly showNewReceiptConfirmDialog = signal(false);
  readonly showDraftConflictDialog = signal(false);
  readonly pendingDraftToLoad = signal<string | null>(null);
  readonly pendingReceiptAction = signal<'NEW' | 'PREVIOUS' | null>(null);
  readonly previewHtml = signal<SafeHtml | null>(null);
  readonly previewReceiptNumber = signal<string>('');

  readonly today = new Date();

  // Forms
  readonly barcodeForm: FormGroup = this.fb.group({
    barcode: ['']
  });

  readonly filterForm: FormGroup = this.fb.group({
    code: [''],
    fromDate: [''],
    toDate: [''],
    totalMin: [null],
    totalMax: [null],
    customerName: [''],
    paymentMethod: [''],
    receiptType: [''],
    status: [''],
    sort: ['receiptDate,DESC']
  });

  private pendingPrintIntent = false;
  private quantityInputModified = false;
  private isSelectingFromPopup = false;

  // 4. Initialization
  ngOnInit(): void {
    this.state.loadCatalog().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.settingsService.loadSettings().pipe(takeUntilDestroyed(this.destroyRef)).subscribe();
    this.state.filterReceipts({ page: 0, size: 20, sort: 'receiptDate,DESC' });
    this.state.loadTemporaryReceiptsCount();
    this.state.loadTemporaryReceipts();

    this.barcodeForm
      .get('barcode')
      ?.valueChanges.pipe(debounceTime(80), takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        const trimmed = typeof value === 'string' ? value.trim() : '';
        this.searchTerm.set(trimmed);
        if (this.barcodeNotFound() && trimmed !== this.barcodeNotFound()) {
          this.barcodeNotFound.set(null);
        }
        if (!trimmed) {
          this.popupOpen.set(false);
        }
      });

    this.focusBarcodeScanner();
  }

  // 5. Event handlers
  @HostListener('window:keydown', ['$event'])
  onWindowKeyDown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      if (this.popupOpen()) {
        return; // ProductSearchPopup handles its own Escape
      }
      if (this.closeTopModal()) {
        event.preventDefault();
        event.stopPropagation();
      }
      return;
    }

    if (this.hasAnyBlockingModalOpen()) {
      return;
    }

    switch (event.key) {
      case 'F1':
        event.preventDefault();
        this.onNew();
        break;
      case 'F11':
        event.preventDefault();
        if (this.isEditableMode()) {
          this.onSave();
        }
        break;
      case 'F12':
        event.preventDefault();
        if (this.mode() === 'VIEW') {
          this.onPrint();
        } else {
          this.onSaveAndPrint();
        }
        break;
    }
  }

  onToggleLeftSidebar(): void {
    this.leftSidebarExpanded.update((v) => !v);
  }

  onToggleRightSidebar(): void {
    if (!this.rightSidebarVisible()) {
      this.sidebarActiveTab.set('PERMANENT');
    }
    this.rightSidebarVisible.update((v) => !v);
  }

  onOpenDraftsSidebar(): void {
    this.sidebarActiveTab.set('TEMPORARY');
    this.rightSidebarVisible.set(true);
    this.state.loadTemporaryReceipts();
  }

  onSidebarTabChange(tab: 'PERMANENT' | 'TEMPORARY'): void {
    this.sidebarActiveTab.set(tab);
    if (tab === 'TEMPORARY') {
      this.state.loadTemporaryReceipts();
    }
  }

  onToggleAdvancedFilters(): void {
    this.showAdvancedFilters.update((v) => !v);
  }

  onApplyFilters(): void {
    const raw = this.filterForm.value as ReceiptFilterParams;
    this.state.filterReceipts({ ...raw, page: 0, size: 20 });
    this.showAdvancedFilters.set(false);
  }

  onClearFilters(): void {
    this.filterForm.reset({
      code: '',
      fromDate: '',
      toDate: '',
      totalMin: null,
      totalMax: null,
      customerName: '',
      paymentMethod: '',
      receiptType: '',
      status: '',
      sort: 'receiptDate,DESC'
    });
    this.state.filterReceipts({
      code: '',
      fromDate: '',
      toDate: '',
      totalMin: null,
      totalMax: null,
      customerName: '',
      paymentMethod: '',
      receiptType: '',
      status: '',
      sort: 'receiptDate,DESC',
      page: 0,
      size: 20
    });
  }

  onSelectHistoryReceipt(id: string): void {
    this.showPaymentScreen.set(false);
    this.state.openReceiptInView(id);
  }

  onJumpToOriginalReceipt(originalId: string | null): void {
    if (!originalId) {
      return;
    }
    this.state.openReceiptInView(originalId);
  }

  onSelectTemporaryReceipt(id: string): void {
    if (this.isEditableMode() && this.cartItems().length > 0) {
      this.pendingDraftToLoad.set(id);
      this.showDraftConflictDialog.set(true);
    } else {
      this.loadDraftDirectly(id);
    }
  }

  async onDeleteTemporaryReceipt(event: Event, id: string): Promise<void> {
    event.stopPropagation();
    const confirmed = await this.confirmService.confirm({
      title: 'حذف الفاتورة المؤقتة',
      message: 'هل أنت متأكد من حذف هذه الفاتورة المؤقتة؟ لا يمكن التراجع عن الحذف.',
      confirmText: 'حذف',
      cancelText: 'إلغاء',
      variant: 'danger'
    });
    if (!confirmed) {
      return;
    }

    this.state
      .deleteTemporaryReceipt(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.notifications.success('تم حذف الفاتورة المؤقتة بنجاح');
        }
      });
  }

  onPaymentMethodChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as PaymentMethod;
    this.state.updateDraftHeader({ paymentMethod: value });
    if (value !== 'CASH' && this.showPaymentScreen()) {
      this.showPaymentScreen.set(false);
    }
  }

  onCustomerNameChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.state.updateDraftHeader({ customerName: value });
  }

  onCustomerPhoneChange(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.state.updateDraftHeader({ customerPhone: value });
  }

  onOpenPaymentScreenManual(): void {
    if (!this.isEditableMode() || this.draftHeader().paymentMethod !== 'CASH') {
      return;
    }
    this.openPaymentOverlay();
  }

  onClosePaymentScreen(): void {
    this.showPaymentScreen.set(false);
    this.pendingReceiptAction.set(null);
    this.pendingPrintIntent = false;
  }

  onPaidAmountChange(event: Event): void {
    const val = Number.parseFloat((event.target as HTMLInputElement).value);
    this.paidAmount.set(Number.isFinite(val) ? val : 0);
  }

  onPaymentInputEnter(event: Event): void {
    event.preventDefault();
    this.onPaidAmountChange(event);
    this.onConfirmPayment();
  }

  onConfirmPayment(): void {
    this.executeSaveFlow();
  }

  onSearchKeyDown(event: KeyboardEvent): void {
    if (this.popupOpen()) {
      return;
    }

    if (event.key === 'ArrowUp' && this.cartItems().length > 0) {
      event.preventDefault();
      this.focusTableCell(this.cartItems().length - 1, 'quantity');
      return;
    }

    if (event.key === 'Escape' && this.barcodeNotFound()) {
      event.preventDefault();
      this.barcodeNotFound.set(null);
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      this.submitBarcodeRow();
    }
  }

  onSearchDoubleClick(event: MouseEvent): void {
    event.preventDefault();
    const term = String(this.barcodeForm.get('barcode')?.value ?? '').trim();
    this.openProductPopup(term);
  }

  onSearchClicked(): void {
    const term = String(this.barcodeForm.get('barcode')?.value ?? '').trim();
    if (term) {
      this.processBarcode(term);
    } else {
      this.openProductPopup('');
    }
  }

  onPopupProductSelected(product: CatalogProduct): void {
    this.barcodeNotFound.set(null);
    this.isSelectingFromPopup = true;
    const preferredBarcode = product.primaryBarcode || product.barcodes[0] || product.code || '';
    this.handleProductSelection(product, preferredBarcode, 1);
  }

  onPopupClosed(): void {
    this.popupOpen.set(false);
    if (this.isSelectingFromPopup) {
      this.isSelectingFromPopup = false;
      return;
    }
    this.focusBarcodeScanner();
  }

  onFieldFocus(event: FocusEvent): void {
    const input = event.target as HTMLInputElement;
    if (input && typeof input.select === 'function') {
      input.select();
    }
  }

  onQuantityFocus(event: FocusEvent): void {
    this.quantityInputModified = false;
    const input = event.target as HTMLInputElement;
    input.select();
  }

  onQuantityInput(): void {
    this.quantityInputModified = true;
  }

  onQuantityKeyDown(item: CartItem, event: KeyboardEvent, rowIndex: number): void {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      this.onTableKeyDown(event, rowIndex, 'quantity');
      return;
    }

    if (event.key === 'Enter') {
      event.preventDefault();
      event.stopPropagation();
      const input = event.target as HTMLInputElement;
      const rawVal = input.value.trim();

      if (!this.quantityInputModified || rawVal === String(item.quantity)) {
        const qty = Number.parseFloat(rawVal);
        if (Number.isFinite(qty) && qty > 0 && qty !== item.quantity) {
          this.applyQuantityChange(item, qty);
        }
        this.focusBarcodeScanner();
        return;
      }

      if (this.isBarcodeValue(rawVal, item)) {
        input.value = String(item.quantity);
        this.quantityInputModified = false;
        this.processBarcode(rawVal);
      } else {
        const qty = Number.parseFloat(rawVal);
        if (Number.isFinite(qty) && qty > 0) {
          this.applyQuantityChange(item, qty);
        } else {
          input.value = String(item.quantity);
        }
        this.focusBarcodeScanner();
      }
      return;
    }

    if (event.key === 'Tab') {
      const input = event.target as HTMLInputElement;
      const rawVal = input.value.trim();
      if (
        this.quantityInputModified &&
        rawVal !== String(item.quantity) &&
        this.isBarcodeValue(rawVal, item)
      ) {
        event.preventDefault();
        input.value = String(item.quantity);
        this.quantityInputModified = false;
        this.processBarcode(rawVal);
      }
    }
  }

  onQuantityBlur(item: CartItem, event: FocusEvent): void {
    const input = event.target as HTMLInputElement;
    const rawVal = input.value.trim();

    if (!this.quantityInputModified || rawVal === String(item.quantity)) {
      const qty = Number.parseFloat(rawVal);
      if (Number.isFinite(qty) && qty > 0 && qty !== item.quantity) {
        this.applyQuantityChange(item, qty);
      } else if (!Number.isFinite(qty) || qty <= 0) {
        input.value = String(item.quantity);
      }
      return;
    }

    if (this.isBarcodeValue(rawVal, item)) {
      input.value = String(item.quantity);
      this.quantityInputModified = false;
      this.processBarcode(rawVal);
    } else {
      const qty = Number.parseFloat(rawVal);
      if (Number.isFinite(qty) && qty > 0) {
        if (qty !== item.quantity) {
          this.applyQuantityChange(item, qty);
        }
      } else {
        input.value = String(item.quantity);
      }
    }
  }

  onInlineFieldChange(
    item: CartItem,
    field: 'sellingPrice' | 'total',
    event: Event,
    commitOnInvalid = false
  ): void {
    if (field === 'sellingPrice' && !this.isAdmin()) {
      return;
    }

    const input = event.target as HTMLInputElement;
    const raw = input.value.trim();

    // Allow intermediate decimal typing like "12." or "" until blur/Enter
    if (!commitOnInvalid && (raw === '' || raw.endsWith('.'))) {
      return;
    }

    const newValue = Number.parseFloat(raw);
    if (!Number.isFinite(newValue) || newValue < 0) {
      if (commitOnInvalid) {
        input.value = String(item[field]);
      }
      return;
    }

    if (field === 'total') {
      if (!item.sellingPrice || item.sellingPrice <= 0) {
        input.value = String(item.total);
        return;
      }
      const nextQty = Math.round((newValue / item.sellingPrice) * 1000) / 1000;
      if (nextQty <= 0) {
        if (commitOnInvalid) {
          input.value = String(item.total);
        }
        return;
      }
      const delta = nextQty - item.quantity;
      if (delta > 0 && this.checkShortageAndMaybeOpenRefill(item.product, item.scannedBarcode, delta)) {
        input.value = String(item.total);
        return;
      }
    }

    this.state.updateCartItemField(item.lineKey, field, newValue);
  }

  onInlineFieldEnter(
    item: CartItem,
    field: 'sellingPrice' | 'total',
    event: Event
  ): void {
    this.onInlineFieldChange(item, field, event, true);
    this.focusBarcodeScanner();
  }

  onStepQuantity(item: CartItem, delta: number): void {
    if (delta > 0) {
      this.handleProductSelection(item.product, item.scannedBarcode, delta);
    } else {
      this.state.updateItemQuantityByDelta(item.lineKey, delta);
    }
  }

  onRemoveCartItem(lineKey: string): void {
    this.state.removeCartItem(lineKey);
  }

  onTableKeyDown(event: KeyboardEvent, rowIndex: number, col: ReceiptTableNavCol): void {
    if (this.popupOpen() || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const items = this.cartItems();
    const target = event.target as HTMLElement;
    const isInput = target instanceof HTMLInputElement;

    switch (event.key) {
      case 'ArrowUp':
        event.preventDefault();
        if (rowIndex > 0) {
          this.focusTableCell(rowIndex - 1, col);
        }
        break;

      case 'ArrowDown':
        event.preventDefault();
        if (rowIndex < items.length - 1) {
          this.focusTableCell(rowIndex + 1, col);
        } else {
          this.focusBarcodeScanner();
        }
        break;

      case 'ArrowLeft': {
        // RTL: ArrowLeft moves visually left (name -> sellingPrice -> quantity -> total)
        if (isInput && !this.shouldNavigateHorizontal(target)) {
          return;
        }
        const colIdx = RECEIPT_TABLE_NAV_COLS.indexOf(col);
        if (colIdx >= 0 && colIdx < RECEIPT_TABLE_NAV_COLS.length - 1) {
          event.preventDefault();
          this.focusTableCell(rowIndex, RECEIPT_TABLE_NAV_COLS[colIdx + 1]);
        } else if (colIdx === RECEIPT_TABLE_NAV_COLS.length - 1) {
          event.preventDefault();
          if (rowIndex < items.length - 1) {
            this.focusTableCell(rowIndex + 1, RECEIPT_TABLE_NAV_COLS[0]);
          } else {
            this.focusBarcodeScanner();
          }
        }
        break;
      }

      case 'ArrowRight': {
        // RTL: ArrowRight moves visually right (total -> quantity -> sellingPrice -> name)
        if (isInput && !this.shouldNavigateHorizontal(target)) {
          return;
        }
        const colIdx = RECEIPT_TABLE_NAV_COLS.indexOf(col);
        if (colIdx > 0) {
          event.preventDefault();
          this.focusTableCell(rowIndex, RECEIPT_TABLE_NAV_COLS[colIdx - 1]);
        } else if (colIdx === 0 && rowIndex > 0) {
          event.preventDefault();
          this.focusTableCell(rowIndex - 1, RECEIPT_TABLE_NAV_COLS[RECEIPT_TABLE_NAV_COLS.length - 1]);
        }
        break;
      }
    }
  }

  // 6. Business operations
  onSave(): void {
    this.pendingPrintIntent = false;
    this.executeSaveFlow();
  }

  onSaveAndPrint(): void {
    this.pendingPrintIntent = true;
    this.executeSaveFlow();
  }

  onTemporarySave(onSuccess?: () => void): void {
    if (this.cartItems().length === 0) {
      this.notifications.warning('لا توجد أصناف لحفظها مؤقتاً');
      return;
    }

    this.state
      .saveTemporaryReceipt()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.notifications.success('تم حفظ الفاتورة مؤقتاً بنجاح');
          this.focusBarcodeScanner();
          onSuccess?.();
        }
      });
  }

  onPrint(): void {
    const current = this.currentReceipt();
    if (!current?.id) {
      this.notifications.warning('لا توجد فاتورة محددة للطباعة');
      return;
    }
    this.executePrint(current.id, false);
  }

  onPreviewReceipt(): void {
    const current = this.currentReceipt();
    if (!current?.id) {
      return;
    }
    this.state
      .previewReceipt(current.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (html) => {
          this.previewReceiptNumber.set(current.receiptNumber);
          this.previewHtml.set(this.sanitizer.bypassSecurityTrustHtml(html));
        }
      });
  }

  onClosePreview(): void {
    this.previewHtml.set(null);
    this.previewReceiptNumber.set('');
  }

  onNew(): void {
    if (this.hasEnteredData()) {
      this.pendingReceiptAction.set('NEW');
      this.showNewReceiptConfirmDialog.set(true);
    } else {
      this.showPaymentScreen.set(false);
      this.state.clearCart();
      this.focusBarcodeScanner();
    }
  }

  onPreviousReceipt(): void {
    if (this.hasEnteredData()) {
      this.pendingReceiptAction.set('PREVIOUS');
      this.showNewReceiptConfirmDialog.set(true);
    } else {
      this.showPaymentScreen.set(false);
      this.state.navigateReceipt('PREVIOUS');
    }
  }

  onNextReceipt(): void {
    this.showPaymentScreen.set(false);
    this.state.navigateReceipt('NEXT');
  }

  onConfirmNewWithTempSave(): void {
    const action = this.pendingReceiptAction();
    this.showNewReceiptConfirmDialog.set(false);
    this.pendingReceiptAction.set(null);

    this.onTemporarySave(() => {
      if (action === 'PREVIOUS') {
        this.state.navigateReceipt('PREVIOUS');
      }
    });
  }

  onConfirmNewWithPermanentSave(): void {
    this.showNewReceiptConfirmDialog.set(false);
    this.onSave();
  }

  onConfirmNewWithDiscard(): void {
    const action = this.pendingReceiptAction();
    this.showNewReceiptConfirmDialog.set(false);
    this.pendingReceiptAction.set(null);

    const current = this.currentReceipt();
    if (this.mode() === 'DRAFT_EDIT' && current?.id && current.status === 'DRAFT') {
      this.state
        .deleteTemporaryReceipt(current.id)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.notifications.info(
              action === 'PREVIOUS' ? 'تم حذف الفاتورة المؤقتة والانتقال' : 'تم بدء فاتورة جديدة'
            );
            if (action === 'PREVIOUS') {
              this.state.navigateReceipt('PREVIOUS');
            } else {
              this.focusBarcodeScanner();
            }
          }
        });
      return;
    }

    this.state.clearCart();
    this.notifications.info(
      action === 'PREVIOUS' ? 'تم تجاهل الفاتورة والانتقال' : 'تم بدء فاتورة جديدة'
    );
    if (action === 'PREVIOUS') {
      this.state.navigateReceipt('PREVIOUS');
    } else {
      this.focusBarcodeScanner();
    }
  }

  onCancelNewReceiptDialog(): void {
    this.showNewReceiptConfirmDialog.set(false);
    this.pendingReceiptAction.set(null);
  }

  onConflictSaveCurrentTemp(): void {
    const draftId = this.pendingDraftToLoad();
    this.showDraftConflictDialog.set(false);
    this.pendingDraftToLoad.set(null);

    this.state
      .saveTemporaryReceipt()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          if (draftId) {
            this.loadDraftDirectly(draftId);
          }
        }
      });
  }

  onConflictDiscardCurrent(): void {
    const draftId = this.pendingDraftToLoad();
    this.showDraftConflictDialog.set(false);
    this.pendingDraftToLoad.set(null);
    if (draftId) {
      this.loadDraftDirectly(draftId);
    }
  }

  onCancelDraftConflict(): void {
    this.showDraftConflictDialog.set(false);
    this.pendingDraftToLoad.set(null);
  }

  async onVoidReceipt(): Promise<void> {
    const receipt = this.currentReceipt();
    if (!receipt?.id || !this.canVoidOrReturn()) {
      return;
    }

    const confirmed = await this.confirmService.confirm({
      title: 'إلغاء الفاتورة بالكامل (VOID)',
      message: `هل أنت متأكد من إلغاء الفاتورة رقم (${receipt.receiptNumber})؟ سيتم إصدار قيد عكسي وإعادة كامل الكميات المتبقية إلى المخزون.`,
      confirmText: 'تأكيد الإلغاء',
      cancelText: 'تراجع',
      variant: 'danger'
    });
    if (!confirmed) {
      return;
    }

    this.state
      .voidCurrentReceipt(receipt.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.notifications.success('تم إلغاء الفاتورة وإعادة المخزون بنجاح');
        }
      });
  }

  onOpenReturnModal(): void {
    const receipt = this.currentReceipt();
    if (!receipt?.id || !this.canVoidOrReturn()) {
      return;
    }
    this.state.openReturnDialog(receipt);
  }

  onSubmitReturn(): void {
    if (!this.hasValidReturnSelection()) {
      this.notifications.warning('يرجى إدخال كميات مرتجعة صالحة');
      return;
    }

    this.state
      .submitReturnDialog()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.notifications.success('تم تسجيل المرتجع واستعادة المخزون بنجاح');
        }
      });
  }

  async onConfirmRefill(): Promise<void> {
    const addedLine = await this.state.validateAndProceedRefill();
    if (addedLine) {
      this.focusLineQuantity(addedLine.lineKey);
    }
  }

  async onExecuteRefillWithPricing(): Promise<void> {
    const addedLine = await this.state.executeRefill(true);
    if (addedLine) {
      this.focusLineQuantity(addedLine.lineKey);
    }
  }

  private executeSaveFlow(): void {
    const save$ = this.prepareSaveObservable();
    if (!save$) {
      return;
    }

    save$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (savedReceipt) => {
        this.showPaymentScreen.set(false);
        this.notifications.success(`تم حفظ الفاتورة رقم ${savedReceipt.receiptNumber}`);

        if (this.pendingPrintIntent && savedReceipt.id) {
          this.executePrint(savedReceipt.id, true);
        }
        this.pendingPrintIntent = false;

        const nextAction = this.pendingReceiptAction();
        this.pendingReceiptAction.set(null);
        if (nextAction === 'PREVIOUS') {
          this.state.navigateReceipt('PREVIOUS');
        } else {
          this.focusBarcodeScanner();
        }
      },
      error: () => {
        this.pendingReceiptAction.set(null);
      }
    });
  }

  private prepareSaveObservable(): Observable<ReceiptResponseDto> | null {
    if (this.cartItems().length === 0) {
      this.notifications.warning('لا توجد أصناف في الفاتورة');
      return null;
    }
    if (this.hasStockErrors()) {
      this.notifications.warning('يرجى معالجة أخطاء المخزون قبل حفظ الفاتورة');
      return null;
    }

    const paymentMethod = this.draftHeader().paymentMethod || 'CASH';
    const total = this.finalTotal();
    const threshold = this.settingsService.remainingAmountThreshold();
    const isThresholdEnabled = this.settingsService.enableRemainingAmountThreshold();

    // Bypass payment overlay for TRANSFER; show for CASH when threshold disabled or total > threshold
    const requiresPaymentOverlay =
      paymentMethod === 'CASH' && (!isThresholdEnabled || total > threshold);

    if (requiresPaymentOverlay && !this.showPaymentScreen()) {
      this.openPaymentOverlay();
      return null;
    }

    const current = this.currentReceipt();
    if (this.mode() === 'DRAFT_EDIT' && current?.id && current.status === 'DRAFT') {
      return this.state.completeTemporaryReceipt(current.id);
    }

    return this.state.createReceipt();
  }

  private executePrint(id: string, isFromSaveAndPrint: boolean): void {
    this.state
      .printReceipt(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.notifications.success('تم إرسال الفاتورة للطباعة بنجاح');
        },
        error: (err) => {
          const detail = extractHttpErrorMessage(err, 'فشلت عملية الطباعة');
          if (isFromSaveAndPrint) {
            this.notifications.warning(`تم حفظ الفاتورة ولكن تعذرت الطباعة: ${detail}`);
          } else {
            this.notifications.error(detail);
          }
        }
      });
  }

  private loadDraftDirectly(id: string): void {
    this.showPaymentScreen.set(false);
    this.state
      .loadDraftReceipt(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.notifications.success('تم فتح الفاتورة المؤقتة للمتابعة');
          this.focusBarcodeScanner();
        }
      });
  }

  private submitBarcodeRow(): void {
    const term = String(this.barcodeForm.get('barcode')?.value ?? '').trim();
    if (!term) {
      this.barcodeNotFound.set(null);
      this.openProductPopup('');
      return;
    }
    this.processBarcode(term);
  }

  private processBarcode(rawCode: string): void {
    const term = rawCode.trim();
    if (!term) {
      return;
    }

    const catalogProducts = this.products();
    const exactByBarcode = this.catalogStore.findByBarcode(term);
    if (exactByBarcode) {
      this.barcodeNotFound.set(null);
      this.handleProductSelection(exactByBarcode, term, 1);
      return;
    }

    const exactByCode = this.productSearch.findExactByCode(catalogProducts, term);
    if (exactByCode) {
      this.barcodeNotFound.set(null);
      const barcode = exactByCode.primaryBarcode || exactByCode.barcodes[0] || term;
      this.handleProductSelection(exactByCode, barcode, 1);
      return;
    }

    const matches = this.productSearch.filterProducts(catalogProducts, { query: term });
    if (matches.length === 1) {
      this.barcodeNotFound.set(null);
      const match = matches[0];
      const barcode = match.primaryBarcode || match.barcodes[0] || match.code || term;
      this.handleProductSelection(match, barcode, 1);
      return;
    }

    if (matches.length > 1) {
      this.barcodeNotFound.set(null);
      this.openProductPopup(term);
      return;
    }

    this.barcodeNotFound.set(term);
    this.barcodeForm.patchValue({ barcode: term }, { emitEvent: false });
    this.searchTerm.set(term);
    this.focusBarcodeScanner();
  }

  private handleProductSelection(
    product: CatalogProduct,
    scannedBarcode: string,
    quantity: number
  ): void {
    const canonical = this.catalogStore.findById(product.id) ?? product;

    this.barcodeForm.patchValue({ barcode: '' }, { emitEvent: false });
    this.searchTerm.set('');
    this.popupOpen.set(false);

    if (this.checkShortageAndMaybeOpenRefill(canonical, scannedBarcode, quantity)) {
      return;
    }

    const addedLine = this.state.addCartItem(canonical, scannedBarcode, quantity);
    this.focusLineQuantity(addedLine.lineKey);
  }

  private applyQuantityChange(item: CartItem, nextQty: number): void {
    const delta = nextQty - item.quantity;
    if (delta > 0 && this.checkShortageAndMaybeOpenRefill(item.product, item.scannedBarcode, delta)) {
      return;
    }
    this.state.updateCartItemField(item.lineKey, 'quantity', nextQty);
  }

  private checkShortageAndMaybeOpenRefill(
    product: CatalogProduct,
    scannedBarcode: string,
    addedQty: number
  ): boolean {
    if (product.type === 'service') {
      return false;
    }

    const currentTotalInCart = this.state.getAggregatedCartQuantity(product.id);
    const totalRequested = Math.round((currentTotalInCart + addedQty) * 1000) / 1000;
    const liveStock = product.stockQuantity;

    if (liveStock >= totalRequested) {
      return false;
    }

    const missingQty = Math.round((totalRequested - liveStock) * 1000) / 1000;
    if (product.refillOptions && product.refillOptions.length > 0) {
      this.state.openRefillDialog(product, scannedBarcode, addedQty, missingQty);
      return true;
    }

    this.notifications.warning(
      `الكمية المطلوبة (${totalRequested}) تتجاوز الرصيد المتاح (${liveStock})`
    );
    return false;
  }

  // 7. Helper methods
  hasEnteredData(): boolean {
    return this.isEditableMode() && this.cartItems().length > 0;
  }

  getPaymentLabel(method: PaymentMethod | string | null | undefined): string {
    return getPaymentMethodLabel(method);
  }

  getReceiptTypeBadge(type: ReceiptType | undefined): { label: string; cssClass: string } | null {
    if (!type || type === 'SALE') {
      return null;
    }
    if (type === 'VOID') {
      return { label: 'إلغاء (VOID)', cssClass: 'pos-badge-danger' };
    }
    return { label: 'مرتجع (RETURN)', cssClass: 'pos-badge-warning' };
  }

  getReceiptStatusBadge(
    status: ReceiptStatus | undefined,
    type?: ReceiptType
  ): { label: string; cssClass: string } | null {
    if (!status) {
      return null;
    }
    switch (status) {
      case 'DRAFT':
        return { label: 'مسودة', cssClass: 'pos-badge-warning' };
      case 'VOIDED':
        return { label: 'ملغاة', cssClass: 'pos-badge-danger' };
      case 'PARTIALLY_RETURNED':
        return { label: 'مرتجع جزئي', cssClass: 'pos-badge-warning' };
      case 'RETURNED':
        return { label: 'مرتجع كلي', cssClass: 'pos-badge-neutral' };
      case 'SAVED':
        return type && type !== 'SALE'
          ? null
          : { label: 'محفوظة', cssClass: 'pos-badge-success' };
    }
  }

  formatSidebarDate(dateStr: string): string {
    if (!dateStr) {
      return '';
    }
    const date = new Date(dateStr);
    const today = new Date();
    if (date.toDateString() === today.toDateString()) {
      return date.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });
    }
    return date.toLocaleDateString('ar-EG', { month: 'short', day: 'numeric' });
  }

  async copyProductBarcode(barcode: string | null | undefined): Promise<void> {
    if (!barcode) {
      this.notifications.warning('لا يوجد باركود لهذا الصنف');
      return;
    }

    const copied = await copyTextToClipboard(barcode);
    if (copied) {
      this.notifications.success('تم نسخ باركود الصنف');
    } else {
      this.notifications.error('تعذر نسخ باركود الصنف');
    }
  }

  private openPaymentOverlay(): void {
    this.paidAmount.set(0);
    this.showPaymentScreen.set(true);
    setTimeout(() => {
      const input = this.paidInput?.nativeElement;
      if (input) {
        input.focus();
        input.select();
      }
    }, 30);
  }

  private openProductPopup(query: string): void {
    this.popupInitialQuery.set(query);
    this.popupOpen.set(true);
  }

  private hasAnyBlockingModalOpen(): boolean {
    return (
      this.popupOpen() ||
      this.refillState().step !== 'closed' ||
      this.returnState().isOpen ||
      this.showNewReceiptConfirmDialog() ||
      this.showDraftConflictDialog() ||
      this.previewHtml() !== null
    );
  }

  private closeTopModal(): boolean {
    if (this.previewHtml() !== null) {
      this.onClosePreview();
      return true;
    }
    if (this.returnState().isOpen) {
      this.state.closeReturnDialog();
      return true;
    }
    if (this.refillState().step !== 'closed') {
      this.state.cancelRefill();
      return true;
    }
    if (this.showNewReceiptConfirmDialog()) {
      this.onCancelNewReceiptDialog();
      return true;
    }
    if (this.showDraftConflictDialog()) {
      this.onCancelDraftConflict();
      return true;
    }
    if (this.showPaymentScreen()) {
      this.onClosePaymentScreen();
      return true;
    }
    return false;
  }

  /**
   * Detects whether input typed inside a quantity cell is actually a barcode scan
   * across primary or any active secondary alias barcode.
   */
  private isBarcodeValue(value: string, currentItem: CartItem): boolean {
    const trimmed = value.trim();
    if (!trimmed || trimmed === String(currentItem.quantity)) {
      return false;
    }

    const lower = trimmed.toLowerCase();
    if (currentItem.scannedBarcode && lower === currentItem.scannedBarcode.toLowerCase()) {
      return true;
    }
    if (currentItem.product.barcodes?.some((b) => b.toLowerCase() === lower)) {
      return true;
    }
    if (!/^\d+(\.\d+)?$/.test(trimmed)) {
      return true;
    }

    const num = Number.parseFloat(trimmed);
    const integerPart = trimmed.split('.')[0];
    if (integerPart.length > 4 || (Number.isFinite(num) && num > 9999)) {
      return true;
    }

    if (trimmed.length >= 3) {
      if (this.catalogStore.findByBarcode(trimmed)) {
        return true;
      }
      if (this.productSearch.findExactByCode(this.products(), trimmed)) {
        return true;
      }
    }

    return false;
  }

  private focusBarcodeScanner(): void {
    setTimeout(() => this.searchInput?.nativeElement?.focus());
  }

  private focusLineQuantity(lineKey: string, attempt = 0): void {
    this.cdr.detectChanges();

    const inputs = this.rowQtyInputs?.toArray() ?? [];
    const target = inputs.find((ref) => ref.nativeElement.getAttribute('data-line-key') === lineKey);
    if (target) {
      target.nativeElement.focus();
      target.nativeElement.select();
      return;
    }

    if (attempt < 5) {
      setTimeout(() => this.focusLineQuantity(lineKey, attempt + 1), 25 * (attempt + 1));
    }
  }

  private focusTableCell(rowIndex: number, col: ReceiptTableNavCol): boolean {
    const items = this.cartItems();
    if (rowIndex < 0 || rowIndex >= items.length) {
      return false;
    }

    const selector = `[data-row="${rowIndex}"][data-col="${col}"]`;
    const el = this.elementRef.nativeElement.querySelector(selector) as HTMLElement | null;
    if (!el) {
      return false;
    }

    el.focus();
    if (el instanceof HTMLInputElement) {
      el.select();
    }
    el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    return true;
  }

  private shouldNavigateHorizontal(input: HTMLInputElement): boolean {
    try {
      const { selectionStart, selectionEnd, value } = input;
      if (selectionStart === null || selectionEnd === null) {
        return true;
      }
      if (selectionStart === 0 && selectionEnd === value.length) {
        return true;
      }
      if (selectionStart !== selectionEnd) {
        return false;
      }
      return selectionStart === 0 || selectionStart === value.length;
    } catch {
      return true;
    }
  }
}
