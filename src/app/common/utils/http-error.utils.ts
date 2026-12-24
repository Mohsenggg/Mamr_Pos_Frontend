import { HttpErrorResponse } from '@angular/common/http';
import { ApiError } from '../models/api.models';

const DEFAULT_FALLBACK_MESSAGE = 'حدث خطأ غير متوقع، يرجى المحاولة مرة أخرى';

const ERROR_CODE_FALLBACKS: Record<string, string> = {
  UNAUTHORIZED: 'انتهت الجلسة أو بيانات الدخول غير صحيحة',
  FORBIDDEN: 'ليس لديك صلاحية لتنفيذ هذا الإجراء',
  NOT_FOUND: 'العنصر المطلوب غير موجود',
  CONFLICT: 'تعارض في البيانات، يرجى تحديث الصفحة والمحاولة مرة أخرى',
  VALIDATION_ERROR: 'يرجى التحقق من البيانات المدخلة'
};

export function extractHttpErrorMessage(
  error: unknown,
  fallback: string = DEFAULT_FALLBACK_MESSAGE
): string {
  if (!(error instanceof HttpErrorResponse)) {
    if (error instanceof Error && error.message.trim()) {
      return error.message.trim();
    }
    return fallback;
  }

  if (error.status === 0) {
    return 'تعذر الاتصال بالخادم، يرجى التأكد من تشغيل الخادم';
  }

  const payload = error.error;
  if (typeof payload === 'string' && payload.trim()) {
    return payload.trim();
  }

  if (payload && typeof payload === 'object') {
    const apiError = payload as Partial<ApiError>;

    if (apiError.fieldErrors && typeof apiError.fieldErrors === 'object') {
      const firstFieldError = Object.values(apiError.fieldErrors).find(
        (value): value is string => typeof value === 'string' && value.trim().length > 0
      );
      if (firstFieldError) {
        return firstFieldError.trim();
      }
    }

    if (typeof apiError.message === 'string' && apiError.message.trim()) {
      return apiError.message.trim();
    }

    if (typeof apiError.code === 'string' && ERROR_CODE_FALLBACKS[apiError.code]) {
      return ERROR_CODE_FALLBACKS[apiError.code];
    }
  }

  if (error.status === 401) {
    return ERROR_CODE_FALLBACKS['UNAUTHORIZED'];
  }
  if (error.status === 403) {
    return ERROR_CODE_FALLBACKS['FORBIDDEN'];
  }
  if (error.status === 404) {
    return ERROR_CODE_FALLBACKS['NOT_FOUND'];
  }

  return fallback;
}
