// js/stock-status.js
// Single source-of-truth for stock status tiers + Mount Kiwi palette mapping.

export const STOCK_STATUS = Object.freeze({
  OUT: 'out',
  LOW: 'low',
  MEDIUM: 'medium',
  GOOD: 'good'
});

export const STOCK_STATUS_LABEL = Object.freeze({
  out: 'Out of stock',
  low: 'Low',
  medium: 'Medium',
  good: 'Good'
});

// Mount Kiwi soft status colours (your chosen palette)
export const STOCK_STATUS_COLOURS = Object.freeze({
  out:    '#f7d8d8', // red
  low:    '#ffd095', // orange
  medium: '#fffd9c', // yellow
  good:   '#e6ffe8'  // green
});

/**
 * Primary status logic used by the Inventory page today:
 * - Uses "projected" (typically sold2024 * 1.5) as the comparator.
 * - Keeps your existing behaviour: out/low/medium/good.
 *
 * Rules:
 * - stock <= 0        => out
 * - stock < projected => low
 * - stock < 1.2*proj  => medium
 * - else              => good
 *
 * Fallback when projected <= 0:
 * - stock == 0 => out
 * - 1..4       => low
 * - 5..10      => medium
 * - >10        => good
 */
export function getStockStatusFromProjected(stockOnHand, projected) {
  const stock = Number(stockOnHand || 0);
  const proj  = Number(projected || 0);

  if (stock <= 0) return STOCK_STATUS.OUT;

  // If no projected demand exists, use simple absolute thresholds.
  if (!(proj > 0)) {
    if (stock < 5) return STOCK_STATUS.LOW;
    if (stock <= 10) return STOCK_STATUS.MEDIUM;
    return STOCK_STATUS.GOOD;
  }

  if (stock < proj) return STOCK_STATUS.LOW;
  if (stock < proj * 1.2) return STOCK_STATUS.MEDIUM;
  return STOCK_STATUS.GOOD;
}

export function getStockStatusLabel(status) {
  return STOCK_STATUS_LABEL[status] || String(status || '');
}

export function getStockStatusClass(status) {
  // Standardise the class names used everywhere.
  // Example: stock-out, stock-low, stock-medium, stock-good
  return `stock-${status}`;
}
