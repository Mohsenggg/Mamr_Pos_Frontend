import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { NotificationService } from '../../common/service/notification.service';
import { AuthService } from './auth.service';

const FORBIDDEN_MESSAGE = 'ليس لديك صلاحية لتنفيذ هذا الإجراء';

function isLoginRequest(url: string): boolean {
  return /\/auth\/login(?:$|\?)/.test(url);
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const authService = inject(AuthService);
  const notificationService = inject(NotificationService);
  const skipAuth = isLoginRequest(req.url);

  let outgoingReq = req;
  if (!skipAuth) {
    const token = authService.getToken();
    if (token) {
      outgoingReq = req.clone({
        setHeaders: {
          Authorization: `Bearer ${token}`
        }
      });
    }
  }

  return next(outgoingReq).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse) {
        if (error.status === 401 && !skipAuth) {
          authService.logout();
        } else if (error.status === 403) {
          notificationService.error(FORBIDDEN_MESSAGE);
        }
      }
      return throwError(() => error);
    })
  );
};
