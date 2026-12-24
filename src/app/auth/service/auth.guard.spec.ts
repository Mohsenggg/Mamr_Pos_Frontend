import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, provideRouter } from '@angular/router';
import { authGuard } from './auth.guard';
import { AuthService } from './auth.service';

describe('authGuard', () => {
  let authService: AuthService;
  let router: Router;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient()]
    });
    authService = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('should return true when user is authenticated', () => {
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

    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/pos/cashier' } as RouterStateSnapshot)
    );

    expect(result).toBeTrue();
  });

  it('should clear stale session and return UrlTree with returnUrl when unauthenticated', () => {
    const clearSpy = spyOn(authService, 'clearSession').and.callThrough();
    const navigateSpy = spyOn(router, 'navigate');

    const result = TestBed.runInInjectionContext(() =>
      authGuard({} as ActivatedRouteSnapshot, { url: '/pos/products' } as RouterStateSnapshot)
    );

    expect(clearSpy).toHaveBeenCalledTimes(1);
    expect(navigateSpy).not.toHaveBeenCalled();
    expect(result instanceof UrlTree).toBeTrue();
    expect(router.serializeUrl(result as UrlTree)).toBe('/pos/login?returnUrl=%2Fpos%2Fproducts');
  });
});
