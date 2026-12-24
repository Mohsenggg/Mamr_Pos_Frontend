/**
 * Pure UI pricing preview helpers shared across Products pages (Phases 3–5).
 * Authoritative financial calculations remain on the V2 backend.
 */

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function calculateProfitAmount(buying: number, selling: number): number {
  const safeBuying = Number.isFinite(buying) ? buying : 0;
  const safeSelling = Number.isFinite(selling) ? selling : 0;
  return roundMoney(safeSelling - safeBuying);
}

export function calculateProfitPercentage(buying: number, selling: number): number | null {
  if (!Number.isFinite(buying) || !Number.isFinite(selling) || buying <= 0) {
    return null;
  }
  const profit = selling - buying;
  return roundMoney((profit / buying) * 100);
}

export function calculateSellingFromPercentage(buying: number, pct: number): number {
  if (!Number.isFinite(buying) || !Number.isFinite(pct) || buying < 0) {
    return 0;
  }
  return roundMoney(buying * (1 + pct / 100));
}

export function isSellingBelowBuying(buying: number, selling: number): boolean {
  if (!Number.isFinite(buying) || !Number.isFinite(selling)) {
    return false;
  }
  return roundMoney(selling) < roundMoney(buying);
}
