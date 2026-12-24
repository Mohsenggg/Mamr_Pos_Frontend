import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { NotificationService } from '../../common/service/notification.service';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let authService: AuthService;
  let notificationService: NotificationService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting()
      ]
    });

    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    authService = TestBed.inject(AuthService);
    notificationService = TestBed.inject(NotificationService);

    authService.setSession({
      token: 'valid.jwt.token',
      user: {
        id: '01a2a999-7a64-777f-9053-f5d5d7583aa1',
        username: 'admin',
        fullName: 'Admin',
        role: 'ADMIN'
      },
      expiresIn: new Date(Date.now() + 60 * 60 * 1000).toISOString()
    });
  });

  afterEach(() => {
    httpMock.verify();
    notificationService.clear();
    localStorage.clear();
  });

  it('should attach Bearer token to normal API requests', () => {
    http.get('/api/pos/settings').subscribe();

    const req = httpMock.expectOne('/api/pos/settings');
    expect(req.request.headers.get('Authorization')).toBe('Bearer valid.jwt.token');
    req.flush({});
  });

  it('should skip Authorization header and NOT logout on 401 for /api/auth/login', () => {
    const logoutSpy = spyOn(authService, 'logout');

    http.post('/api/auth/login', { username: 'admin', password: 'wrong' }).subscribe({
      error: () => {
        // Expected 401
      }
    });

    const req = httpMock.expectOne('/api/auth/login');
    expect(req.request.headers.has('Authorization')).toBeFalse();
    req.flush({ message: 'Invalid credentials' }, { status: 401, statusText: 'Unauthorized' });

    expect(logoutSpy).not.toHaveBeenCalled();
  });

  it('should logout on 401 for authenticated API requests', () => {
    const logoutSpy = spyOn(authService, 'logout');

    http.get('/api/products/all-products').subscribe({
      error: () => {
        // Expected 401
      }
    });

    const req = httpMock.expectOne('/api/products/all-products');
    req.flush({ message: 'Unauthorized' }, { status: 401, statusText: 'Unauthorized' });

    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });

  it('should show Arabic forbidden toast WITHOUT logging out on 403', () => {
    const logoutSpy = spyOn(authService, 'logout');
    const errorToastSpy = spyOn(notificationService, 'error').and.callThrough();

    http.get('/api/sync/status').subscribe({
      error: () => {
        // Expected 403
      }
    });

    const req = httpMock.expectOne('/api/sync/status');
    req.flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });

    expect(logoutSpy).not.toHaveBeenCalled();
    expect(errorToastSpy).toHaveBeenCalledWith('ليس لديك صلاحية لتنفيذ هذا الإجراء');
    expect(authService.isLoggedIn()).toBeTrue();
  });
});
