// 1. Imports and dependencies
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  ViewEncapsulation,
  computed,
  inject,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize } from 'rxjs';
import { APP_BRANDING } from '../../common/config/branding.config';
import { extractHttpErrorMessage } from '../../common/utils/http-error.utils';
import { AuthService } from '../service/auth.service';

type AuthLang = 'ar' | 'en';

interface LoginCopy {
  dir: 'rtl' | 'ltr';
  brandHeadline: string;
  brandDescription: string;
  highlights: readonly { icon: string; text: string }[];
  terminalLabel: string;
  formTitle: string;
  formSubtitle: string;
  usernameLabel: string;
  usernamePlaceholder: string;
  usernameRequired: string;
  passwordLabel: string;
  passwordPlaceholder: string;
  passwordRequired: string;
  showPasswordLabel: string;
  hidePasswordLabel: string;
  submitIdle: string;
  submitLoading: string;
  supportNote: string;
  copyright: string;
  errorUnauthorized: string;
  errorForbidden: string;
  errorNetwork: string;
  errorGeneric: string;
}

const AUTH_LANG_STORAGE_KEY = 'mamr_pos_lang';

const LOGIN_COPY: Record<AuthLang, LoginCopy> = {
  ar: {
    dir: 'rtl',
    brandHeadline: 'نقطة البيع وإدارة عمليات الفرع',
    brandDescription:
      'واجهة تشغيل سريعة للكاشير لإنجاز الفواتير بالباركود، وضبط الأسعار، ومتابعة مخزون الفرع بثبات يومي.',
    highlights: [
      { icon: 'qr_code_scanner', text: 'فوترة سريعة بالباركود والاختصارات' },
      { icon: 'inventory_2', text: 'متابعة فورية للرصيد وأسعار الفرع' },
      { icon: 'dns', text: 'تشغيل محلي مستقر على مستوى نقطة البيع' }
    ],
    terminalLabel: APP_BRANDING.primaryNameAr,
    formTitle: 'تسجيل الدخول',
    formSubtitle: 'أدخل بيانات حسابك للوصول إلى شاشة الكاشير',
    usernameLabel: 'اسم المستخدم',
    usernamePlaceholder: 'أدخل اسم المستخدم',
    usernameRequired: 'يرجى إدخال اسم المستخدم',
    passwordLabel: 'كلمة المرور',
    passwordPlaceholder: 'أدخل كلمة المرور',
    passwordRequired: 'يرجى إدخال كلمة المرور',
    showPasswordLabel: 'إظهار كلمة المرور',
    hidePasswordLabel: 'إخفاء كلمة المرور',
    submitIdle: 'تسجيل الدخول',
    submitLoading: 'جارٍ التحقق...',
    supportNote: 'لإنشاء حساب جديد أو إعادة تعيين كلمة المرور، يرجى التواصل مع مدير النظام.',
    copyright: APP_BRANDING.copyrightAr,
    errorUnauthorized: 'اسم المستخدم أو كلمة المرور غير صحيحة',
    errorForbidden: 'الحساب غير مفعّل أو لا يملك صلاحية الدخول',
    errorNetwork: 'تعذر الاتصال بالخادم المحلي',
    errorGeneric: 'حدث خطأ أثناء تسجيل الدخول، يرجى المحاولة مرة أخرى'
  },
  en: {
    dir: 'ltr',
    brandHeadline: 'Point of Sale & Branch Operations',
    brandDescription:
      'Fast local checkout built for barcode billing, branch pricing control, and dependable day-to-day inventory tracking.',
    highlights: [
      { icon: 'qr_code_scanner', text: 'Rapid barcode scanning & keyboard checkout' },
      { icon: 'inventory_2', text: 'Live branch stock & pricing visibility' },
      { icon: 'dns', text: 'Reliable local-first POS terminal operation' }
    ],
    terminalLabel: APP_BRANDING.primaryNameEn,
    formTitle: 'Sign in',
    formSubtitle: 'Enter your credentials to open the POS workstation',
    usernameLabel: 'Username',
    usernamePlaceholder: 'Enter your username',
    usernameRequired: 'Username is required',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Enter your password',
    passwordRequired: 'Password is required',
    showPasswordLabel: 'Show password',
    hidePasswordLabel: 'Hide password',
    submitIdle: 'Sign in',
    submitLoading: 'Signing in...',
    supportNote: 'Contact your branch administrator to provision an account or reset your password.',
    copyright: APP_BRANDING.copyrightEn,
    errorUnauthorized: 'Invalid username or password',
    errorForbidden: 'Account is disabled or does not have access permission',
    errorNetwork: 'Unable to connect to the local POS server',
    errorGeneric: 'Sign-in failed. Please try again.'
  }
};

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

  readonly brand = APP_BRANDING;
  readonly lang = signal<AuthLang>(this.readInitialLang());
  readonly copy = computed(() => LOGIN_COPY[this.lang()]);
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
  onSelectLang(nextLang: AuthLang): void {
    if (this.lang() === nextLang) {
      return;
    }
    this.lang.set(nextLang);
    this.errorMessage.set('');
    this.persistLang(nextLang);
  }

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

  private readInitialLang(): AuthLang {
    try {
      const saved = localStorage.getItem(AUTH_LANG_STORAGE_KEY);
      if (saved === 'ar' || saved === 'en') {
        return saved;
      }
    } catch {
      // Ignore storage access errors
    }
    return 'ar';
  }

  private persistLang(lang: AuthLang): void {
    try {
      localStorage.setItem(AUTH_LANG_STORAGE_KEY, lang);
    } catch {
      // Ignore storage access errors
    }
  }

  private resolveReturnUrl(): string {
    const raw = this.route.snapshot.queryParamMap.get('returnUrl');
    if (raw && raw.startsWith('/') && !raw.startsWith('/pos/login') && !raw.startsWith('/login')) {
      return raw;
    }
    return '/pos/cashier';
  }

  private mapLoginError(error: unknown): string {
    const text = this.copy();
    if (error instanceof HttpErrorResponse) {
      if (error.status === 401) {
        return text.errorUnauthorized;
      }
      if (error.status === 403) {
        return text.errorForbidden;
      }
      if (error.status === 0) {
        return text.errorNetwork;
      }
    }
    if (this.lang() === 'en') {
      return text.errorGeneric;
    }
    return extractHttpErrorMessage(error, text.errorGeneric);
  }
}
