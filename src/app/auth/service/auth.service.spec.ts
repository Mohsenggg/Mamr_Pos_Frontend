import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthResponse } from '../auth.models';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  let router: Router;

  const createValidResponse = (
    overrides: Partial<AuthResponse> = {}
  ): AuthResponse => ({
    token: 'header.payload.signature',
    user: {
      id: '01a2a999-7a64-777f-9053-f5d5d7583aa1',
      username: 'admin',
      fullName: 'System Administrator',
      role: 'ADMIN'
    },
    expiresIn: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    ...overrides
  });

  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    httpMock?.verify();
    localStorage.clear();
  });

  function setup(): void {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
  }

  it('should authenticate via POST /api/auth/login and update signals once', () => {
    setup();
    const response = createValidResponse();
    let received: AuthResponse | undefined;

    service.login({ username: 'admin', password: 'admin123' }).subscribe((res) => {
      received = res;
    });

    const req = httpMock.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ username: 'admin', password: 'admin123' });
    req.flush(response);

    expect(received).toEqual(response);
    expect(service.isLoggedIn()).toBeTrue();
    expect(service.isAuthenticated()).toBeTrue();
    expect(service.isAdmin()).toBeTrue();
    expect(service.currentUser()).toEqual(response.user);
    expect(service.getToken()).toBe(response.token);
  });

  it('should reject invalid or NaN ISO expiresIn values as expired', () => {
    setup();
    const invalidResponse = createValidResponse({ expiresIn: 'not-a-valid-date' });

    service.setSession(invalidResponse);

    expect(service.isLoggedIn()).toBeFalse();
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.getToken()).toBeNull();
    expect(localStorage.getItem('access_token')).toBeNull();
  });

  it('should reject past ISO expiresIn values as expired', () => {
    setup();
    const expiredResponse = createValidResponse({
      expiresIn: new Date(Date.now() - 5000).toISOString()
    });

    service.setSession(expiredResponse);

    expect(service.isLoggedIn()).toBeFalse();
    expect(service.currentUser()).toBeNull();
  });

  it('should safely clear corrupt localStorage JSON on hydration without throwing', () => {
    localStorage.setItem('access_token', 'abc.def.ghi');
    localStorage.setItem('user', '{corrupt-json');
    localStorage.setItem('expires_at', new Date(Date.now() + 60_000).toISOString());

    setup();

    expect(service.isLoggedIn()).toBeFalse();
    expect(service.currentUser()).toBeNull();
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(localStorage.getItem('user')).toBeNull();
  });

  it('should hydrate valid ISO session from localStorage on reload', () => {
    const response = createValidResponse();
    localStorage.setItem('access_token', response.token);
    localStorage.setItem('user', JSON.stringify(response.user));
    localStorage.setItem('expires_at', response.expiresIn);

    setup();

    expect(service.isLoggedIn()).toBeTrue();
    expect(service.currentUser()?.id).toBe(response.user.id);
    expect(service.isAdmin()).toBeTrue();
  });

  it('should clear session and navigate to /pos/login on logout', () => {
    setup();
    const navigateSpy = spyOn(router, 'navigate').and.resolveTo(true);
    service.setSession(createValidResponse());

    service.logout();

    expect(service.isLoggedIn()).toBeFalse();
    expect(service.currentUser()).toBeNull();
    expect(localStorage.getItem('access_token')).toBeNull();
    expect(navigateSpy).toHaveBeenCalledWith(['/pos/login']);
  });
});
