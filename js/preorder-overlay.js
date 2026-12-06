// Order Setup form and order selection.
import { createDraftOrder, subscribeDraftAndPendingOrders, subscribeAcceptedOrders, deletePendingOrder } from './order-model.js?v=3.3.1';
import { updatePendingOrder } from './order-model.js?v=3.3.1';             // ← ensure this line exists
import { formatDateToNZ, formatDateTime, orderColorClass } from './utils.js'; // ← orderColorClass is used below
import { logEvent, LOG_TYPES } from './logging-service.js';

let orderContext = null;

// Prefer colour stored on the order; fall back to deterministic hash if missing
function getColorClassForOrder(order) {
  return order?.meta?.colorClass || (typeof orderColorClass === 'function'
    ? orderColorClass(order?.id)
    : null);
}

export function primeOrderContext(ctx) {
  orderContext = ctx && typeof ctx === 'object' ? ctx : null;

  // If this is for cross-page navigation (has isViewOnly), persist it
  if (orderContext && orderContext.isViewOnly) {
    try {
      sessionStorage.setItem('mk-view-context', JSON.stringify(orderContext));
    } catch (e) {
      console.warn('Could not save view context to sessionStorage:', e);
    }
  }

  return orderContext;
}

/* ------------------------------- helpers -------------------------------- */

/** Normalize any items shape to a canonical array: [{ key, qty }] */
function normalizeItemsToArray(items) {
  if (!items) return [];
  if (Array.isArray(items)) {
    return items.filter(i => i && typeof i.key === 'string' && (i.qty || 0) > 0);
  }
  if (typeof items === 'object') {
    const keys = Object.keys(items);
    // Flat keyed object: { "Product|Variety|Colour|Size": qty }
    if (keys.every(k => k.includes('|') && typeof items[k] === 'number')) {
      return keys
        .filter(k => (items[k] || 0) > 0)
        .map(k => ({ key: k, qty: items[k] }));
    }
    // Legacy nested format: { productId: { size: qty } }
    const out = [];
    for (const [productId, bySize] of Object.entries(items)) {
      if (!bySize || typeof bySize !== 'object') continue;
      for (const [size, qtyRaw] of Object.entries(bySize)) {
        const qty = parseInt(qtyRaw, 10) || 0;
        if (qty > 0) out.push({ key: `${productId}|?|?|${size}`, qty });
      }
    }
    return out;
  }
  return [];
}

/** Return { totalItems, totalLines } with 1 line per unique productId|variety|colour */
function summarizeItems(items) {
  const arr = normalizeItemsToArray(items);
  const lineSet = new Set();
  let total = 0;
  for (const it of arr) {
    total += (it.qty || 0);
    const parts = String(it.key).split('|');
    if (parts.length >= 3) lineSet.add(parts.slice(0, 3).join('|'));
  }
  return { totalItems: total, totalLines: lineSet.size };
}

/* --------------------------------- UI ----------------------------------- */

export function ensureOrderContext() {
  return new Promise((resolve) => {
    // First check if we have a primed context
    if (orderContext?.id) return resolve(orderContext);

    // Check for persisted view-only context from navigation
    try {
      const saved = sessionStorage.getItem('mk-view-context');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.id && parsed?.isViewOnly) {
          sessionStorage.removeItem('mk-view-context'); // Clean up
          orderContext = parsed;
          return resolve(orderContext);
        }
      }
    } catch (e) {
      console.warn('Could not load view context from sessionStorage:', e);
    }

    const setup = document.getElementById('order-setup');

    // Prefill form
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, '0');
    const dd = String(today.getDate()).padStart(2, '0');

    const orderDateEl = setup.querySelector('#osu-order-date');
    const shipDateEl  = setup.querySelector('#osu-ship-date');
    const nameEl      = setup.querySelector('#osu-name');
    const form        = setup.querySelector('#osu-form');

    orderDateEl.value = formatDateToNZ(today);
    shipDateEl.min    = `${yyyy}-${mm}-${dd}`;
    shipDateEl.value  = shipDateEl.min;

    // Handle AIR/SEA button selection
    let selectedMethod = null;
    const methodButtons = setup.querySelectorAll('.ship-method-btn');
    const submitBtn = setup.querySelector('#osu-start');

    methodButtons.forEach(btn => {
      btn.addEventListener('click', () => {
        methodButtons.forEach(b => {
          b.classList.toggle('active', b === btn);
          b.setAttribute('aria-pressed', String(b === btn));
        });
        selectedMethod = btn.dataset.method;
        submitBtn.disabled = false;
      });
    });

    // Initially disable submit button
    submitBtn.disabled = true;

    form.addEventListener('submit', async (e) => {
  e.preventDefault();

  if (!selectedMethod || !shipDateEl.value) {
    alert('Please select shipment type and date.');
    return;
  }

  const meta = {
    orderDate: new Date().toISOString(),
    shipDate: shipDateEl.value,
    shipMethod: selectedMethod,
    name: nameEl.value || `Order ${new Date().toLocaleDateString()}`,
  };

  // UI: temporary feedback on the button
  submitBtn.disabled = true;
  const prevLabel = submitBtn.textContent;
  submitBtn.textContent = 'Creating…';

  try {
    // 1) create draft
    const { id } = await createDraftOrder(meta, { items: {}, total: 0 });

    // 2) compute and persist a stable, unique colour class
let colourClass = typeof orderColorClass === 'function' ? orderColorClass(id) : 'mk-left-red';

// Avoid duplicates currently in the Live Orders list
const usedColours = Array.from(document.querySelectorAll('.osu-pending-item'))
  .map(el => [...el.classList].find(cls => cls.startsWith('mk-left-')))
  .filter(Boolean);

if (usedColours.includes(colourClass)) {
  // Rotate to next available colour in the shared palette
  const palette = [
    'mk-left-red','mk-left-blue','mk-left-green','mk-left-yellow','mk-left-orange',
    'mk-left-purple','mk-left-teal','mk-left-pink','mk-left-brown','mk-left-cyan',
    'mk-left-lime','mk-left-indigo','mk-left-coral','mk-left-violet','mk-left-mint',
    'mk-left-mustard','mk-left-burgundy','mk-left-navy','mk-left-sage','mk-left-slate'
  ];
  const start = palette.indexOf(colourClass);
  for (let i = 1; i < palette.length; i++) {
    const next = palette[(start + i) % palette.length];
    if (!usedColours.includes(next)) {
      colourClass = next;
      break;
      }
      }
    }

    const metaToSave = { ...meta, colorClass: colourClass };
    await updatePendingOrder(id, { meta: metaToSave });


    // 3) optional: log to system_logs (keeps your Logs page in sync)
    try {
      await logEvent(LOG_TYPES.ORDER, 'order_created', {
        orderName: meta.name,
        shipDate: meta.shipDate,
        shipMethod: meta.shipMethod,
        colorClass: colourClass || undefined
      }, id);
    } catch {}

          // Keep Order Setup open so another draft can be created.
          // Clear the name for the next quick create, keep date/method as-is
          nameEl.value = '';

          // Hint: the subscriptions you already have (subscribeDraftAndPendingOrders)
          // will re-render the Live Orders list and show this new draft automatically.

        } catch (err) {
          console.error('Failed to create draft order:', err);
          try {
            await logEvent(LOG_TYPES.ERROR, 'order_create_failed', { error: String(err?.message || err) });
          } catch {}
          alert('Could not create order: ' + (err?.message || err));
        } finally {
          submitBtn.textContent = prevLabel || 'New Order';
          submitBtn.disabled = false; // re-enable so you can create more
        }
      });


    // Live orders list (drafts + pending + accepted/processing for read-only)
    const list = setup.querySelector('#osu-pending-list');
    list.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;

      const action = btn.getAttribute('data-action');
      const id     = btn.getAttribute('data-id');

      // Look up the order by id from either bucket
      const ord = [...draftAndPending, ...acceptedOrders].find(o => o.id === id);
      if (!ord) return;

      if (action === 'delete') {
          // Re-check emptiness from the live object we just looked up
          const { totalItems } = summarizeItems(ord.items || {});
          const total = Number(ord.total || 0);
          const isEmpty = (totalItems === 0) && (total === 0);

          if (!isEmpty) {
            alert('You can only delete an order if it is empty.\n\nTo delete this order, please remove all items first.');
            return;
          }

          const ok = confirm(`Delete the empty order "${ord.meta?.name || ord.id}"? This cannot be undone.`);
          if (!ok) return;

          try {
            await deletePendingOrder(id);
            await logEvent(LOG_TYPES.ORDER, 'order_deleted', { reason: 'empty' }, id);
          } catch (err) {
            console.error('Delete failed:', err);
            await logEvent(LOG_TYPES.ERROR, 'order_delete_failed', { error: String(err?.message || err) }, id);
            alert('Could not delete the order.');
          }
          return;
        }


      // Edit / Resume / View all resolve with context (view sets read-only flag)
      const ctx = {
        id: ord.id,
        meta: ord.meta,
        items: ord.items || {},
        isNew: false,
        isViewOnly: action === 'view',
      };

      // hand off to orders page
      orderContext = ctx;
      unsubA();
      unsubB();
      resolve(orderContext);
    });

    let draftAndPending = [];
    let acceptedOrders = [];

    // Subscribe to drafts & pending
    const unsubA = subscribeDraftAndPendingOrders(orders => {
      draftAndPending = Array.isArray(orders) ? orders : [];
      renderAllOrders();
    });

    // Subscribe to accepted/processing
    const unsubB = subscribeAcceptedOrders(orders => {
      acceptedOrders = Array.isArray(orders) ? orders : [];
      renderAllOrders();
    });

    /* ---------------------------- render helpers ---------------------------- */

    function renderCompactResumeRow(order, container, { canDelete = false } = {}) {
  const { totalItems, totalLines } = summarizeItems(order.items || {});
  const name         = order.meta?.name || '(Untitled)';
  const itemsSummary = `${totalItems} items, ${totalLines} lines`;
  const createdText  = order.meta?.orderDate ? formatDateTime(order.meta.orderDate) : '—';
  const shipText     = `${formatDateToNZ(order.meta?.shipDate)} • ${order.meta?.shipMethod || '—'}`;

  const leftCls = getColorClassForOrder(order);    // << apply colour

  const el = document.createElement('div');
  el.className = `order-entry-card osu-pending-item ${leftCls}`;
  el.innerHTML = `
      <div class="osu-col">
        <div class="osu-title">
          <strong>${name} - ${itemsSummary}</strong>
          <span class="mk-badge-wrap"><span class="mk-badge mk-badge-draft">DRAFT</span></span>
        </div>
        <div class="osu-sub">Order: ${createdText}</div>
        <div class="osu-sub">Ship: ${shipText}</div>
      </div>
      <div class="osu-actions">
        ${canDelete ? `<button class="osu-btn danger" data-action="delete" data-id="${order.id}">Delete</button>` : ''}
        <button class="osu-btn osu-cta" data-action="resume" data-id="${order.id}">Resume</button>
      </div>
    `;
  // …(handlers unchanged)…
  container.appendChild(el);
}

function renderFullOrderCard(order, container, { canDelete = false } = {}) {
  const { totalItems, totalLines } = summarizeItems(order.items || {});
  const itemsSummary = `${totalItems} items, ${totalLines} lines`;

  const orderDateText = order.meta?.orderDate
    ? formatDateTime(new Date(order.meta.orderDate))
    : (order.timestamps?.created
        ? formatDateTime(order.timestamps.created.toDate?.() || order.timestamps.created)
        : '—');

  const shipDateText = order.meta?.shipDate ? formatDateToNZ(order.meta.shipDate) : '—';
  const shipMethod = order.meta?.shipMethod || '—';

  const isDraft     = order.status === 'draft';
  const isSubmitted = order.status === 'pending';
  const isAccepted  = order.status === 'accepted' || order.status === 'processing';
  const isCompleted = order.status === 'completed' || order.status === 'shipped';

  let buttonText = 'Resume', buttonClass = 'osu-btn osu-cta', buttonAction = 'resume';
  if (isSubmitted)               { buttonText = 'Edit'; buttonClass = 'osu-btn edit';  buttonAction = 'edit'; }
  if (isAccepted || isCompleted) { buttonText = 'View'; buttonClass = 'osu-btn view';  buttonAction = 'view'; }

  let statusBadgeHtml = '';
  if (isDraft) {
    statusBadgeHtml = `<span class="status-badge draft">DRAFT</span>`;
  } else if (isSubmitted) {
    const t = order.timestamps?.submitted ? formatDateTime(order.timestamps.submitted) : '';
    statusBadgeHtml = `<span class="status-badge submitted">SUBMITTED</span>${t ? `<span class="status-timestamp">${t}</span>` : ''}`;
  } else if (isAccepted) {
    const t = order.timestamps?.accepted ? formatDateTime(order.timestamps.accepted) : '';
    statusBadgeHtml = `<span class="status-badge locked">LOCKED</span>${t ? `<span class="status-timestamp">${t}</span>` : ''}`;
  } else if (isCompleted) {
    const completedTime = order.timestamps?.completed || order.timestamps?.shipped;
    const t = completedTime ? formatDateTime(completedTime) : '';
    statusBadgeHtml = `<span class="status-badge completed">${order.status.toUpperCase()}</span>${t ? `<span class="status-timestamp">${t}</span>` : ''}`;
  }

  const leftCls = getColorClassForOrder(order);   // << apply colour

  const div = document.createElement('div');
  div.className = `order-entry-card osu-pending-item ${leftCls}`;
  if (isDraft)     div.classList.add('osu-draft');
  if (isSubmitted) div.classList.add('osu-submitted');
  if (isAccepted)  div.classList.add('osu-locked');

    div.innerHTML = `
      <div class="osu-col">
        <div class="osu-title">
          <div class="title-main">
            <strong>${order.meta?.name || '(Untitled)'} - ${itemsSummary}</strong>
            <div class="status-badges">${statusBadgeHtml}</div>
          </div>
        </div>
        <div class="osu-sub">Order: ${orderDateText}</div>
        <div class="osu-sub">Ship: ${shipDateText} • ${shipMethod}</div>
      </div>
      <div class="osu-actions">
        <div class="osu-cta-col">
          <button class="${buttonClass}" data-action="${buttonAction}" data-id="${order.id}">${buttonText}</button>
        </div>
      </div>
    `;

  // …(handlers unchanged)…
  container.appendChild(div);
}


    function renderAllOrders() {
      const all = [...draftAndPending, ...acceptedOrders];

      if (!all.length) {
        list.textContent = 'No orders found.';
        return;
      }
      list.innerHTML = '';

      // Sort by status group then ship date
      const statusRank = { draft: 0, pending: 1, accepted: 2, processing: 2, completed: 3, shipped: 3 };
      all.sort((a, b) => {
        const sa = statusRank[a.status] ?? 9;
        const sb = statusRank[b.status] ?? 9;
        if (sa !== sb) return sa - sb;
        const da = new Date(a.meta?.shipDate || 0).getTime();
        const db = new Date(b.meta?.shipDate || 0).getTime();
        return da - db;
      });

      for (const ord of all) {
        if (ord.status === 'draft') {
          renderCompactResumeRow(ord, list, { canDelete: true });
        } else {
          renderFullOrderCard(ord, list, { canDelete: false });
        }
      }
    }
  });
}
