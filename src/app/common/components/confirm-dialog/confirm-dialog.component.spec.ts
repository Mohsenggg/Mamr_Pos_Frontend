import { TestBed } from '@angular/core/testing';
import { ConfirmService } from '../../service/confirm.service';
import { ConfirmDialogComponent } from './confirm-dialog.component';

describe('ConfirmDialogComponent', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ConfirmDialogComponent]
    }).compileComponents();
  });

  it('should open with Arabic confirm/cancel labels and close with false on Escape', async () => {
    const confirmService = TestBed.inject(ConfirmService);
    const fixture = TestBed.createComponent(ConfirmDialogComponent);

    const promise = confirmService.confirm('هل تريد المتابعة؟');
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('هل تريد المتابعة؟');
    expect(text).toContain('تأكيد');
    expect(text).toContain('إلغاء');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(await promise).toBeFalse();
    expect(confirmService.isOpen()).toBeFalse();
  });
});
