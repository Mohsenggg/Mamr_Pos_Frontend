export type PaymentMethod = 'CASH' | 'TRANSFER' | 'VISA' | 'WALLET' | 'INSTAPAY';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'نقدي',
  TRANSFER: 'تحويل',
  VISA: 'فيزا',
  WALLET: 'محفظة إلكترونية',
  INSTAPAY: 'إنستا باي'
};

/**
 * Locked Phase 0 decision: only CASH and TRANSFER are active in POS payment selectors,
 * while all 5 backend enum values remain typed and display-formatted for history/sync.
 */
export const ACTIVE_PAYMENT_METHODS: readonly PaymentMethod[] = ['CASH', 'TRANSFER'] as const;

export function getPaymentMethodLabel(method: PaymentMethod | string | null | undefined): string {
  if (!method) {
    return PAYMENT_METHOD_LABELS.CASH;
  }
  const normalized = method.toUpperCase() as PaymentMethod;
  return PAYMENT_METHOD_LABELS[normalized] ?? method;
}
