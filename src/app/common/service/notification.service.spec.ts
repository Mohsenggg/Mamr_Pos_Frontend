import { TestBed, fakeAsync, tick } from '@angular/core/testing';
import { NotificationService } from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;

  beforeEach(() => {
    TestBed.configureTestingModule({});
    service = TestBed.inject(NotificationService);
  });

  afterEach(() => {
    service.clear();
  });

  it('should deduplicate active identical notifications and auto-dismiss after duration', fakeAsync(() => {
    service.success('تم الحفظ', 1000);
    service.success('تم الحفظ', 1000);
    expect(service.toasts().length).toBe(1);

    tick(1000);
    expect(service.toasts().length).toBe(0);
  }));

  it('should clear pending timer when dismissed manually', fakeAsync(() => {
    service.error('خطأ مؤقت', 2000);
    const id = service.toasts()[0].id;

    service.dismiss(id);
    expect(service.toasts().length).toBe(0);

    tick(2000);
    expect(service.toasts().length).toBe(0);
  }));
});
