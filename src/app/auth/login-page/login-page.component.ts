// 1. Imports and dependencies
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  ViewEncapsulation,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import { AuthService } from '../service/auth.service';

// 2. Component configuration
@Component({
  selector: 'app-login-page',
  standalone: true,
  imports: [ReactiveFormsModule],
  templateUrl: './login-page.component.html',
  styleUrl: './login-page.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.Emulated
})
export class LoginPageComponent implements OnInit {
  // 3. State and properties
  private readonly fb = inject(FormBuilder);
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly isLoading = signal(false);
  readonly errorMessage = signal('');
  readonly showPassword = signal(false);
  readonly currentYear = new Date().getFullYear();

  readonly loginForm = this.fb.nonNullable.group({
    username: ['', [Validators.required]],
    password: ['', [Validators.required]]
  });

  // 4. Initialization
  ngOnInit(): void {
    if (this.authService.isLoggedIn()) {
      void this.router.navigateByUrl(this.resolveReturnUrl());
    }
  }

  // 5. Event handlers
  onSubmit(): void {
    if (this.loginForm.invalid) {
      this.loginForm.markAllAsTouched();
      return;
    }

    this.performLogin();
  }

  onTogglePassword(): void {
    this.showPassword.update((visible) => !visible);
  }

  // 6. Business operations
  private performLogin(): void {
    this.isLoading.set(true);
    this.errorMessage.set('');

    const { username, password } = this.loginForm.getRawValue();

    this.authService
      .login({ username, password })
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.isLoading.set(false))
      )
      .subscribe({
        next: () => {
          void this.router.navigateByUrl(this.resolveReturnUrl());
        },
        error: (error: unknown) => {
          this.errorMessage.set(this.mapLoginError(error));
        }
      });
  }

  // 7. Helper methods
  get usernameControl() {
    return this.loginForm.controls.username;
  }

  get passwordControl() {
    return this.loginForm.controls.password;
  }

  private resolveReturnUrl(): string {
    const raw = this.route.snapshot.queryParamMap.get('returnUrl');
    if (raw && raw.startsWith('/') && !raw.startsWith('/pos/login') && !raw.startsWith('/login')) {
      return raw;
    }
    return '/pos/cashier';
  }

  private mapLoginError(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if (error.status === 401) {
        return 'اسم المستخدم أو كلمة المرور غير صحيحة';
      }
      if (error.status === 403) {
        return 'الحساب معطل أو ليس لديك صلاحية للدخول';
      }
      if (error.status === 0) {
        return 'تعذر الاتصال بالخادم';
      }
    }
    return extractHttpErrorMessage(error, 'حدث خطأ أثناء تسجيل الدخول، يرجى المحاولة مرة أخرى');
  }
}
