import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { ProductSearchPopupComponent } from './product-search-popup.component';
import { ProductSearchService, SharedProduct } from '../../services/product-search.service';
import { ProductCatalogStore } from '../../../core/products/services/product-catalog.store';

function createCatalog(count: number): SharedProduct[] {
  const items: SharedProduct[] = new Array(count);
  for (let i = 0; i < count; i++) {
    items[i] = {
      id: i + 1,
      name: `منتج تجريبي رقم ${i + 1} - فئة ${(i % 25) + 1}`,
      barcode: String(1000000 + i),
      sellingPrice: Number(((i % 500) + 1.5).toFixed(2)),
      stockQuantity: i % 40,
      isActive: true
    };
  }
  return items;
}

describe('ProductSearchPopupComponent performance & behavior', () => {
  let fixture: ComponentFixture<ProductSearchPopupComponent<SharedProduct>>;
  let component: ProductSearchPopupComponent<SharedProduct>;
  let hostEl: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ProductSearchPopupComponent]
    }).compileComponents();

    fixture = TestBed.createComponent(ProductSearchPopupComponent<SharedProduct>);
    component = fixture.componentInstance;
    hostEl = fixture.nativeElement as HTMLElement;
    document.body.appendChild(hostEl);
  });

  afterEach(() => {
    hostEl.remove();
  });

  async function measureOpen(catalogSize: number): Promise<{
    openSyncMs: number;
    fullInteractiveMs: number;
    renderedRows: number;
    domNodes: number;
  }> {
    const catalog = createCatalog(catalogSize);
    fixture.componentRef.setInput('products', catalog);
    fixture.componentRef.setInput('isOpen', false);
    fixture.detectChanges();

    const t0 = performance.now();
    fixture.componentRef.setInput('initialQuery', '');
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();
    const panel = hostEl.querySelector('.psp-panel') as HTMLElement | null;
    if (panel) {
      void panel.getBoundingClientRect();
    }
    const openSyncMs = performance.now() - t0;

    await new Promise<void>(resolve => setTimeout(() => {
      requestAnimationFrame(() => {
        if (panel) {
          void panel.getBoundingClientRect();
        }
        resolve();
      });
    }, 20));
    const fullInteractiveMs = performance.now() - t0 - 20;

    const renderedRows = hostEl.querySelectorAll('tbody tr.psp-row').length;
    const domNodes = panel ? panel.querySelectorAll('*').length : 0;

    return { openSyncMs, fullInteractiveMs, renderedRows, domNodes };
  }

  it('opens rapidly with bounded DOM rows for 3,000 products', async () => {
    const stats = await measureOpen(3000);
    console.info('[BENCH 3000 AFTER]', JSON.stringify(stats));
    expect(component.filteredProducts.length).toBe(3000);
    expect(stats.renderedRows).toBeGreaterThan(0);
    expect(stats.renderedRows).toBeLessThan(40);
    expect(stats.openSyncMs).toBeLessThan(150);
  });

  it('opens rapidly with bounded DOM rows for 10,000 products', async () => {
    const stats = await measureOpen(10000);
    console.info('[BENCH 10000 AFTER]', JSON.stringify(stats));
    expect(component.filteredProducts.length).toBe(10000);
    expect(stats.renderedRows).toBeGreaterThan(0);
    expect(stats.renderedRows).toBeLessThan(40);
    expect(stats.openSyncMs).toBeLessThan(150);
  });

  it('invokes filterProducts only once when opening with an initialQuery', () => {
    const searchService = TestBed.inject(ProductSearchService);
    const filterSpy = spyOn(searchService, 'filterProducts').and.callThrough();

    fixture.componentRef.setInput('products', createCatalog(500));
    fixture.componentRef.setInput('isOpen', false);
    fixture.detectChanges();
    filterSpy.calls.reset();

    fixture.componentRef.setInput('initialQuery', '100005');
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();

    expect(filterSpy).toHaveBeenCalledTimes(1);
    expect(component.filteredProducts.length).toBeGreaterThan(0);
  });

  it('updates visible virtual window when scrolling through a large catalog', () => {
    const catalog = createCatalog(3000);
    fixture.componentRef.setInput('products', catalog);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();

    const scrollContainer = hostEl.querySelector('.psp-table-wrap') as HTMLElement;
    expect(scrollContainer).toBeTruthy();

    scrollContainer.scrollTop = 500 * component.rowHeight;
    scrollContainer.dispatchEvent(new Event('scroll'));

    expect(component.visibleStartIndex).toBeGreaterThan(480);
    expect(component.topSpacerHeight).toBe(component.visibleStartIndex * component.rowHeight);
    expect(component.visibleProducts[0].id).toBe(catalog[component.visibleStartIndex].id);
  });

  it('supports keyboard wrap-around navigation and Enter selection across virtualized rows', () => {
    const catalog = createCatalog(3000);
    const selected: SharedProduct[] = [];
    component.productSelected.subscribe(p => selected.push(p));

    fixture.componentRef.setInput('products', catalog);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();

    // ArrowUp from index 0 wraps to last product (index 2999)
    component.onDocumentKeyDown(new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true }));
    expect(component.highlightedIndex).toBe(2999);
    expect(component.visibleProducts.some(p => p.id === catalog[2999].id)).toBeTrue();

    // Enter selects the wrapped last product
    component.onDocumentKeyDown(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(selected.length).toBe(1);
    expect(selected[0].id).toBe(catalog[2999].id);
  });

  it('filters accurately by query and advanced filters', () => {
    const catalog: SharedProduct[] = [
      { id: 1, name: 'حليب طازج', barcode: '1001', sellingPrice: 15, stockQuantity: 10, isActive: true },
      { id: 2, name: 'عصير برتقال', barcode: '1002', sellingPrice: 25, stockQuantity: 0, isActive: true },
      { id: 3, name: 'حليب شوكولاتة', barcode: '1003', sellingPrice: 30, stockQuantity: 5, isActive: false }
    ];

    fixture.componentRef.setInput('products', catalog);
    fixture.componentRef.setInput('isOpen', true);
    fixture.detectChanges();

    expect(component.filteredProducts.length).toBe(2); // excludes inactive

    component.query = '1002';
    component.onQueryChange();
    expect(component.filteredProducts.map(p => p.id)).toEqual([2]);

    component.clearQuery();
    component.advStockStatus = 'in_stock';
    component.applyFilter();
    expect(component.filteredProducts.map(p => p.id)).toEqual([1]);

    component.clearAdvancedFilters();
    component.advPriceMin = 20;
    component.applyFilter();
    expect(component.filteredProducts.map(p => p.id)).toEqual([2]);
  });
});

describe('ProductCatalogStore in-flight request deduplication', () => {
  let store: ProductCatalogStore;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    store = TestBed.inject(ProductCatalogStore);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('shares a single HTTP request across concurrent loadCatalog calls', () => {
    const resultsA: number[] = [];
    const resultsB: number[] = [];

    store.loadCatalog().subscribe(p => resultsA.push(p.length));
    store.loadCatalog().subscribe(p => resultsB.push(p.length));

    const req = httpMock.expectOne(r => r.url.includes('/products/all-products'));
    req.flush([
      { id: 1, name: 'Prod 1', barcode: '111', sellingPrice: 10, buyingPrice: 8, stock: 5, status: 'ACTIVE' }
    ]);

    expect(resultsA).toEqual([1]);
    expect(resultsB).toEqual([1]);

    // Subsequent call within TTL uses cache without HTTP request
    let cachedCount = 0;
    store.loadCatalog().subscribe(p => (cachedCount = p.length));
    expect(cachedCount).toBe(1);
    httpMock.expectNone(r => r.url.includes('/products/all-products'));
  });
});
