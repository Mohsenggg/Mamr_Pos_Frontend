export type StockLevel = 'outofstock' | 'critical' | 'low' | 'healthy';

export const STOCK_THRESHOLDS = {
  OUT_OF_STOCK: 0,
  CRITICAL: 5,
  LOW: 15
} as const;

export const STOCK_LABELS: Record<StockLevel, string> = {
  outofstock: 'نفد المخزون',
  critical: 'مخزون حرج',
  low: 'مخزون منخفض',
  healthy: 'متوفر'
};

export function getStockLevel(quantity: number | null | undefined): StockLevel {
  const qty = Number(quantity ?? 0);
  if (!Number.isFinite(qty) || qty <= STOCK_THRESHOLDS.OUT_OF_STOCK) {
    return 'outofstock';
  }
  if (qty <= STOCK_THRESHOLDS.CRITICAL) {
    return 'critical';
  }
  if (qty <= STOCK_THRESHOLDS.LOW) {
    return 'low';
  }
  return 'healthy';
}

export function getStockLabel(quantityOrLevel: number | StockLevel): string {
  const level = typeof quantityOrLevel === 'number'
    ? getStockLevel(quantityOrLevel)
    : quantityOrLevel;
  return STOCK_LABELS[level];
}

export function getStockBadgeClass(quantityOrLevel: number | StockLevel): string {
  const level = typeof quantityOrLevel === 'number'
    ? getStockLevel(quantityOrLevel)
    : quantityOrLevel;

  switch (level) {
    case 'outofstock':
    case 'critical':
      return 'pos-badge-danger';
    case 'low':
      return 'pos-badge-warning';
    case 'healthy':
      return 'pos-badge-success';
  }
}
