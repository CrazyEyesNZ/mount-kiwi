import { formatDateToNZ, orderColorClass } from './utils.js';

export function renderOrderStatus(bar, order) {
  const meta = order.meta || {};
  const metadata = bar.querySelector('.status-meta');
  metadata.replaceChildren();
  for (const [label, value] of [
    ['Order Date', formatDateToNZ(meta.orderDate || order.timestamps?.created)],
    ['Shipment Type', meta.shipMethod],
    ['Shipment Date', formatDateToNZ(meta.shipDate)],
    ['Order Name', meta.name],
  ]) {
    const pill = document.createElement('span');
    pill.className = 'meta-pill';
    const title = document.createElement('strong');
    title.textContent = label + ':';
    pill.append(title, ' ' + (value || '—'));
    metadata.append(pill);
  }

  for (const entry of [...bar.classList]) {
    if (entry.startsWith('mk-left-')) bar.classList.remove(entry);
  }
  const saved = String(meta.colorClass || '');
  bar.classList.add(/^mk-left-[a-z]+$/.test(saved) ? saved : orderColorClass(order.id));
}

export function showOrderCounts(bar, { total = 0, lines = 0 } = {}) {
  bar.querySelector('[data-order-items]').textContent = total + (total === 1 ? ' item' : ' items');
  bar.querySelector('[data-order-lines]').textContent = lines + (lines === 1 ? ' line' : ' lines');
}
