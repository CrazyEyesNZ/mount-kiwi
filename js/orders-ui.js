// js/orders-ui.js
// Orders editor: order selection, product render, product nav,
// Current Order panel (rendered by order-service), live saving,
// status/meta, Submit button, shipment selector, populate/reset.

import { fetchProducts, initializeData, inventoryData, loadHistory, subscribeInventory } from './data-service.js?v=3.3.1-live';
import { updatePendingOrder, submitDraftOrder } from './order-model.js?v=3.3.1';
import { fillEmptyCatalogSections, renderProducts } from './render-products.js?v=3.3.1-line-history';
import { ensureOrderContext } from './preorder-overlay.js?v=3.3.1';
import { initOrderService, setOrderStorageSuffix, setViewOnlyMode } from './order-service.js';
import { initEnhancedTooltips } from './tooltips.js?v=3.3.1-live';
import { renderOrderStatus, showOrderCounts } from './order-status-bar.js?v=3.3.1';
import { getOrderItemLines } from './utils.js';
import { buildNavigation, initScrollTracking } from './navigation.js?v=3.3.1-fast-tooltips';

/* ====================== State ====================== */
let currentPendingId = null;
let currentMeta = {};
let isReviewMode = false;
let isViewOnlyMode = false;
let autosaveTimer;
let pendingWrites = Promise.resolve();
let flushAutosave = () => pendingWrites;
let submitting = false;

export function updateCounts(counts) {
  showOrderCounts(document.getElementById('statusArea'), counts);
}

/* ====================== Items normalization / collect ====================== */
function normalizeItemsToArray(items) {
  if (!items) return [];
  if (Array.isArray(items)) return items.filter(i => i && typeof i.key === 'string' && (i.qty || 0) > 0);
  const arr = [];
  const walk = (prefix, obj) => {
    Object.entries(obj || {}).forEach(([k, v]) => {
      if (v && typeof v === 'object') walk(`${prefix}${prefix ? '|' : ''}${k}`, v);
      else {
        const qty = Number(v) || 0;
        if (qty > 0) arr.push({ key: `${prefix}|${k}`, qty });
      }
    });
  };
  if (typeof items === 'object') walk('', items);
  return arr;
}

export function collectOrderData() {
  const items = [];
  const seenLines = new Set();
  let total = 0;

  document.querySelectorAll('.colour-row').forEach(row => {
    const section = row.closest('[data-product-id]');
    if (!section) return;

    const productId = section.dataset.productId || '';

    const vNode =
      row.querySelector('[data-variety-name], .variety-name, .item-name') ||
      section.querySelector('[data-variety-name], .variety-name, .product-name, .name');
    const variety = (vNode?.textContent || '').trim();

    const cNode =
      row.querySelector('[data-colour-name], [data-color-name], .colour-text, .color-text, .colour-name, .color-name, .colour, .color, td.colour, td.color');
    const colour = (cNode?.textContent || '').trim();

    row.querySelectorAll('input.size-input, input[type="number"], input.qty, .qty input').forEach(inp => {
      const key = inp.getAttribute('data-key');
      let size = '';

      if (!key) {
        size =
          inp.dataset?.size ||
          inp.getAttribute('data-size') ||
          (inp.closest('td, .size-cell, .qty-cell')?.querySelector('.size-name')?.textContent || '').trim() ||
          inp.name || inp.getAttribute('aria-label') || inp.title || '';
      }

      const qty = parseInt(inp.value, 10) || 0;
      if (qty <= 0) return;

      const finalKey = key || [productId, variety, colour, size].join('|');
      items.push({ key: finalKey, qty });
      total += qty;
      seenLines.add(`${productId}|${variety}|${colour}`);
    });
  });

  return { items, total, lines: seenLines.size };
}

/* ====================== Populate values into grid ====================== */
function populateFromItems(items) {
  for (const { key, qty } of normalizeItemsToArray(items)) {
    const esc = CSS.escape(key);
    const input = document.querySelector(`input[data-key="${esc}"]`)
      || document.querySelector(`[data-key="${esc}"] input[type="number"]`);
    if (!input) continue;

    input.value = String(qty ?? 0);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/* ====================== Strict, scoped locking ====================== */
function enforceViewReadOnly() {
  if (!isViewOnlyMode && !isReviewMode) return;

  const panel = document.getElementById('productPanel');
  if (panel) {
    panel.querySelectorAll(
      '.product-row .qty input, .colour-row .qty input, .product-row input[type="number"], .colour-row input[type="number"]'
    ).forEach(inp => {
      inp.readOnly = true;
      inp.disabled = true;
      inp.classList.remove('ok','valid','is-valid','mk-green','mk-ok');
      const n = Number(inp.value || 0);
      if (n > 0) {
        inp.classList.add('mk-readonly-red');
        const wrap = inp.closest('.qty, .size-cell, td');
        if (wrap) wrap.classList.add('mk-readonly-red');
      }
    });
  }

  const submitBtn = document.getElementById('submitOrderBtn');
  if (submitBtn) submitBtn.style.display = 'none';
}

/* ====================== Key stamping after render ====================== */
// Ensures each size input has a canonical data-key: product|variety|colour|size
function stampDataKeysAfterRender() {
  const txt = el => (el?.textContent || '').trim();
  const attr = (el, ...names) => {
    if (!el) return '';
    for (const n of names) {
      const v = el.getAttribute(n);
      if (v) return String(v).trim();
    }
    return '';
  };

  document.querySelectorAll('[data-product-id]').forEach(section => {
    const productId = (section.dataset.productId || '').trim();

    const getVariety = (row) =>
      txt(row.querySelector('[data-variety-name], .variety-name, .item-name')) ||
      txt(section.querySelector('[data-variety-name], .variety-name, .product-name, .name'));

    const getColour = (row) => {
      const fromRowAttr =
        row.dataset?.colourName || row.dataset?.colorName ||
        row.dataset?.colour     || row.dataset?.color     ||
        attr(row, 'data-colour-name','data-color-name','data-colour','data-color');
      if (fromRowAttr) return fromRowAttr;

      const fromNode = row.querySelector('[data-colour-name],[data-color-name],.colour-name,.color-name,.colour-text,.color-text,.colour,.color,td.colour,td.color');
      if (fromNode && txt(fromNode)) return txt(fromNode);

      const aria = row.querySelector('[aria-label*="colour" i],[aria-label*="color" i]');
      if (aria) return aria.getAttribute('aria-label').trim();

      const imgAlt = row.querySelector('img[alt]');
      if (imgAlt && imgAlt.getAttribute('alt')) return imgAlt.getAttribute('alt').trim();

      const swatch = row.querySelector('.swatch, .colour-swatch, .color-swatch');
      if (swatch && swatch.parentElement?.nextElementSibling) {
        const sibTxt = txt(swatch.parentElement.nextElementSibling);
        if (sibTxt) return sibTxt;
      }

      return '';
    };

    const getSizeForInput = (row, input) =>
      input.dataset?.size ||
      attr(input, 'data-size') ||
      txt(input.closest('td, .size-cell, .qty-cell')?.querySelector('.size-name')) ||
      txt(row.querySelector('.size-name')) ||
      input.name || input.getAttribute('aria-label') || input.title || '';

    section.querySelectorAll('.colour-row').forEach(row => {
      const varietyText = getVariety(row);
      const colourText  = getColour(row);

      row.querySelectorAll('input[type="number"], input.qty, .qty input').forEach(input => {
        const sizeText = getSizeForInput(row, input);
        const key = [productId, varietyText, colourText, sizeText].join('|');
        input.setAttribute('data-key', key);
        input.classList.add('size-input');
      });
    });
  });
}

/* ====================== Submit ====================== */
async function onSubmitClick() {
  if (submitting) return;
  if (!currentPendingId) {
    alert('No order context found.');
    return;
  }

  const payload = collectOrderData();
  if (payload.total === 0) {
    alert('Cannot submit an empty order. Please add some items first.');
    return;
  }

  const picked = currentMeta?.shipMethod;
  if (!picked) {
    alert('Please choose AIR or SEA in Order Setup first.');
    return;
  }

  const ok = confirm(
    `Submit this order to Intake?\n\nShipment: ${picked}\nItems: ${payload.total}\nLines: ${payload.lines}`
  );
  if (!ok) return;

  submitting = true;
  clearTimeout(autosaveTimer);
  try {
    await pendingWrites;
    await updatePendingOrder(currentPendingId, {
      meta:  { ...(currentMeta || {}), shipMethod: picked },
      items: payload.items,
      total: payload.total,
    });

    await submitDraftOrder(currentPendingId);
    window.location.assign(document.querySelector('.orders-nav').href);
  } catch (err) {
    const msg = String(err?.message || err);
    if (/current status is pending/i.test(msg)) {
      console.warn('[Submit] Order already pending; saved updates and returning to Order Setup.');
      window.location.assign(document.querySelector('.orders-nav').href);
      return;
    }
    console.error('Submit error:', err);
    alert('Could not submit the order: ' + msg);
  } finally {
    submitting = false;
  }
}

// An open editor owns its inputs. Autosave sends changes without replaying snapshots into the grid.
function setupDraftAutosave() {
  const initial = collectOrderData();
  let lastSaved = JSON.stringify({ items: initial.items, total: initial.total });
  let queueSave = null;
  const saveQueuedChange = () => {
    queueSave?.();
    queueSave = null;
  };
  flushAutosave = () => {
    clearTimeout(autosaveTimer);
    saveQueuedChange();
    return pendingWrites;
  };

  document.addEventListener('input', event => {
    if (submitting || !event.target.matches('.size-input')) return;

    const { items, total, lines } = collectOrderData();
    updateCounts({ total, lines });
    clearTimeout(autosaveTimer);
    queueSave = () => {
      const orderId = currentPendingId;
      const state = JSON.stringify({ items, total });
      pendingWrites = pendingWrites.then(async () => {
        if (state === lastSaved) return;
        try {
          await updatePendingOrder(orderId, { items, total });
          lastSaved = state;
        } catch (error) {
          console.error('Error updating pending order:', error);
        }
      });
    };
    autosaveTimer = setTimeout(saveQueuedChange, 400);
  });
}

/* ====================== Page init ====================== */
export async function initOrdersPage(viewOrder) {
  try {
    const ctx = viewOrder || await ensureOrderContext();
    document.getElementById('order-setup').hidden = true;
    document.body.dataset.orderEditor = '';
    const statusBar = document.getElementById('statusArea');
    statusBar.focus({ preventScroll: true });
    const ordersLink = document.querySelector('.orders-nav');
    ordersLink?.addEventListener('click', async event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      if (submitting) return;
      submitting = true;
      await flushAutosave();
      window.location.assign(ordersLink.href);
    });

    currentPendingId = ctx.id;
    isReviewMode    = Boolean(ctx.mergedItems);
    isViewOnlyMode  = Boolean(ctx.isViewOnly);
    currentMeta     = { ...(ctx?.meta || {}) };

    if (!isReviewMode && !isViewOnlyMode) {
      setOrderStorageSuffix(currentPendingId);
    }
    setViewOnlyMode(isViewOnlyMode);

    // reflect meta immediately
    renderOrderStatus(statusBar, { ...ctx, meta: currentMeta });

    // 2) Data & base grid
    const [catalog] = await Promise.all([fetchProducts(), viewOrder ? null : initializeData(), viewOrder ? null : loadHistory()]);
    const variants = viewOrder
      ? getOrderItemLines(viewOrder.items).map(item => ({
          productType: item.product, variety: item.variety, colour: item.colour, size: item.size,
        }))
      : inventoryData;
    const products = fillEmptyCatalogSections(catalog, variants);
    renderProducts(products, Object.fromEntries(Object.entries(inventoryData).map(([key, row]) => [key.toUpperCase(), row])));

    // build product navigation & scroll spy
    try { buildNavigation?.(products); } catch {}
    try { initScrollTracking?.(); } catch {}

    // keys for inputs so populateFromItems can target them
    stampDataKeysAfterRender();

    // ⬇️ important: initialise order-service listeners BEFORE populating,
    // so its input handlers build currentOrder and render the right panel.
    initOrderService();

    // 3) Populate from context
    if (ctx.mergedItems) {
      populateFromItems(ctx.mergedItems);
      enforceViewReadOnly();

      if (ctx.familySummary) {
        updateCounts({
          total: ctx.familySummary.totalItems || 0,
          lines: ctx.familySummary.totalLines || 0
        });
      } else {
        const { total, lines } = collectOrderData();
        updateCounts({ total, lines });
      }
    } else if (ctx.items) {
      populateFromItems(ctx.items);
      enforceViewReadOnly();
      const { total, lines } = collectOrderData();
      updateCounts({ total, lines });
    }

    // Order Setup supplied the selected order's snapshot.
    // Subscribing again here would let save echoes overwrite newer input.

    if (!viewOrder) {
      try { initEnhancedTooltips(); } catch {}
      subscribeInventory(inventory => {
        if (isViewOnlyMode || isReviewMode) return;
        const byKey = new Map(Object.entries(inventory).map(([key, row]) => [key.toUpperCase(), row]));
        for (const input of document.querySelectorAll('#productPanel input.size-input[data-key]')) {
          const discontinued = !!byKey.get(input.dataset.key.toUpperCase())?.discontinued;
          input.disabled = discontinued;
          input.title = discontinued ? 'Discontinued' : '';
        }
      }, error => console.warn('Order stock updates unavailable:', error));
    }

    // Setup submit button (unless view-only)
    if (!isViewOnlyMode && !isReviewMode) {
      setupDraftAutosave();
      setupSubmitButton();
    }

    if (isViewOnlyMode) {
      const submitBtn = document.querySelector('#submitOrderBtn');
      if (submitBtn) submitBtn.style.display = 'none';
    }

  } catch (err) {
    console.error('Orders page init failed:', err);
  }
}

/* ====================== Submit Button Management ====================== */
function setupSubmitButton() {
  const submitBtn = document.getElementById('submitOrderBtn');
  if (!submitBtn) return;

  // Attach click handler
  submitBtn.addEventListener('click', onSubmitClick);

  // Function to update button state based on order contents
  const updateSubmitButtonState = () => {
    const { total } = collectOrderData();
    if (total > 0) {
      submitBtn.disabled = false;
      submitBtn.style.opacity = '1';
      submitBtn.style.cursor = 'pointer';
    } else {
      submitBtn.disabled = true;
      submitBtn.style.opacity = '0.5';
      submitBtn.style.cursor = 'not-allowed';
    }
  };

  // Update button state on any order change
  document.addEventListener('orderUpdated', updateSubmitButtonState);
  
  // Also update on input changes (backup)
  document.addEventListener('input', (e) => {
    if (e.target.matches('.size-input')) {
      updateSubmitButtonState();
    }
  });

  // Initial state update
  updateSubmitButtonState();
}
