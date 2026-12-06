// intake-ui.js
// Mount Kiwi — Intake page UI
// Requires: utils.js, order-model.js?v=3.3.1

import { formatDateTime, formatDateToNZ, orderColorClass } from './utils.js';
import { subscribePendingOrders, subscribeAcceptedOrders, acceptOrder } from './order-model.js?v=3.3.1';
import './colour-utils.js';
import { Logger } from './logging-service.js';
import { generatePrintHTML } from './print-order-template.js';

/* --------------------------- DOM references --------------------------- */
const els = {
  statPending: document.getElementById('stat-pending'),
  statProcessing: document.getElementById('stat-processing'),
  statCompleted: document.getElementById('stat-completed'),
  pendingList: document.getElementById('pending-list'),
  processingList: document.getElementById('processing-list'), // optional on page
};

/* --------------------------- Helpers ---------------------------------- */

// Coerce Firestore Timestamp / ISO string / Date → Date or null
function toDateSafe(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'string') {
    const d = new Date(v);
    return isNaN(d) ? null : d;
  }
  // Firestore Timestamp-like
  if (typeof v === 'object' && typeof v.seconds === 'number') {
    return new Date(v.seconds * 1000);
  }
  return null;
}

// Items can be either an array of { key, qty } OR an object of nested sizes.
function countLinesAndItems(items) {
  if (!items) return { lines: 0, totalItems: 0 };

  let totalItems = 0;
  const lineSet = new Set();

  // Array form: [{ key: "product|variety|colour|size", qty }, ...]
  if (Array.isArray(items)) {
    for (const it of items) {
      const q = Number(it?.qty) || 0;
      if (q <= 0) continue;

      totalItems += q;

      const parts = String(it?.key || '').split('|');
      if (parts.length >= 3) {
        lineSet.add(parts.slice(0, 3).join('|')); // product|variety|colour
      }
    }
    return { lines: lineSet.size, totalItems };
  }

  // Object form: { "product|variety|colour": { "S": 1, "M": 2, ... }, ... }
  if (typeof items === 'object') {
    for (const productKey of Object.keys(items)) {
      const sizes = items[productKey];
      if (!sizes || typeof sizes !== 'object') continue;

      let hasQty = false;
      for (const s of Object.keys(sizes)) {
        const q = Number(sizes[s]) || 0;
        if (q > 0) {
          totalItems += q;
          hasQty = true;
        }
      }

      // ONE line per productKey if any size has qty
      if (hasQty) lineSet.add(productKey);
    }

    return { lines: lineSet.size, totalItems };
  }

  return { lines: 0, totalItems: 0 };
}


// Normalize docs from subscribe* into { id, data }
function normalizeDoc(d) {
  if (d && d.data && typeof d.data === 'object') return { id: d.id, data: d.data };
  const { id, ...rest } = d || {};
  return { id, data: rest };
}

/* --------------------------- Card rendering --------------------------- */

function renderPendingOrderCard(docId, data) {
  const meta = data?.meta ?? {};
  const items = data?.items;

  const created = toDateSafe(data?.timestamps?.created) ?? toDateSafe(meta.orderDate);
  const submitted = toDateSafe(data?.timestamps?.submitted);
  const shipDate  = toDateSafe(meta.shipDate);

  const { lines, totalItems } = countLinesAndItems(items);
  const code = (data?.code || data?.id || docId || '').toString().slice(-6);
  const name = meta.name || 'Order';

  const orderDateText = created ? formatDateTime(created) : '—';
  const shipText = shipDate ? formatDateToNZ(shipDate) : '—';
  const method = meta.shipMethod || '—';
  const submittedText = submitted ? formatDateTime(submitted) : '';

  // ✅ Consistent colour rule across the app
  const colourClass = meta?.colorClass || orderColorClass(docId);

  return `
    <div class="order-entry-card osu-pending-item osu-submitted intake-order ${colourClass}" data-order-id="${docId}">
      <div class="osu-col">
        <div class="osu-title">
          <div class="title-main">
            <strong>${name} - ${totalItems} items, ${lines} lines</strong>
            <span class="status-badge submitted">SUBMITTED</span>
            ${submittedText ? `<span class="status-time">${submittedText}</span>` : ``}
          </div>
        </div>
        <div class="osu-sub">
          Order: ${orderDateText}<br>
          Ship: ${shipText} • ${method}<br>
          ID: #${code}
        </div>
      </div>

      <div class="osu-actions">
        <button class="osu-btn accept" data-accept="${docId}">Accept</button>
      </div>
    </div>
  `;
}


/* --------------------------- List rendering --------------------------- */

function bindAcceptHandlers(container) {
  container.querySelectorAll('[data-accept]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      const id = e.currentTarget.getAttribute('data-accept');
      const orderCard = e.currentTarget.closest('.osu-pending-item');

      // Log the accept action
      Logger.order('order_accepted', {
        orderName: orderCard.querySelector('.osu-title strong')?.textContent || 'Order'
      }, id);

      const statusBadge = orderCard.querySelector('.status-badge');
      const originalText = statusBadge.textContent;
      statusBadge.textContent = 'ACCEPTING';
      statusBadge.className = 'status-badge accepting';

      // FIX: Change from .status-info to .status-badges
      const statusBadges = orderCard.querySelector('.status-badges');
      const acceptStamp = document.createElement('span');
      acceptStamp.className = 'status-timestamp accepting';
      acceptStamp.textContent = 'Processing...';
      if (statusBadges) {
        statusBadges.appendChild(acceptStamp);
      }

      btn.disabled = true;
      btn.textContent = 'Accepting...';
      btn.style.opacity = '0.6';

      try {
        await acceptOrder(id);

        // Log successful acceptance
        Logger.order('order_accept_success', {
          orderId: id,
          newStatus: 'accepted'
        }, id);

        statusBadge.textContent = 'ACCEPTED';
        statusBadge.className = 'status-badge locked';

        if (acceptStamp) {
          acceptStamp.textContent = `Accepted ${formatDateTime(new Date())}`;
          acceptStamp.className = 'status-timestamp';
        }

        orderCard.classList.remove('osu-submitted');
        orderCard.classList.add('osu-locked');

        btn.textContent = 'Accepted';
        btn.className = 'osu-btn view';
        btn.style.background = '#28a745';
        btn.style.opacity = '1';

        setTimeout(() => {
          orderCard.style.transition = 'all 0.5s ease';
          orderCard.style.opacity = '0';
          orderCard.style.transform = 'translateX(100%)';
          orderCard.style.height = '0';
          orderCard.style.marginBottom = '0';
          orderCard.style.paddingTop = '0';
          orderCard.style.paddingBottom = '0';

          setTimeout(() => {
            if (orderCard.parentNode) {
              orderCard.parentNode.removeChild(orderCard);
              const remaining = container.querySelectorAll('.osu-pending-item').length;
              if (remaining === 0) renderPendingOrdersList([]);
            }
          }, 500);
        }, 2000);
      } catch (err) {
        console.error('Accept failed', err);
        
        // Log failed acceptance
        Logger.error('order_accept_failed', {
          orderId: id,
          error: err.message
        }, id);
        
        statusBadge.textContent = originalText;
        statusBadge.className = 'status-badge submitted';
        if (acceptStamp && acceptStamp.parentNode) {
          acceptStamp.parentNode.removeChild(acceptStamp);
        }
        btn.disabled = false;
        btn.textContent = 'Accept';
        btn.style.opacity = '1';
        alert('Failed to accept this order. Please try again.');
      }
    });
  });
}

function renderPendingOrdersList(rawList) {
  const container = els.pendingList;
  if (!container) return;

  const list = (rawList || []).map(normalizeDoc);

  if (list.length === 0) {
    // Just clear the container - no empty state message
    container.innerHTML = '';
    container.className = 'osu-pending intake-pending-list';
    if (els.statPending) els.statPending.textContent = '0';
    return;
  }

  // Add the intake-pending-list class to match the CSS above
  container.className = 'osu-pending intake-pending-list';
  container.innerHTML = list.map(({ id, data }) => renderPendingOrderCard(id, data)).join('');
  bindAcceptHandlers(container);

  if (els.statPending) els.statPending.textContent = String(list.length);
}

/* ---- NEW: render processing (accepted/processing) if container exists ---- */
function renderProcessingList(rawList) {
  if (els.statProcessing) els.statProcessing.textContent = String((rawList || []).length);

  const container = els.processingList;
  if (!container) return;

  const list = (rawList || [])
    .map(normalizeDoc)
    .sort((a, b) => new Date(a.data?.meta?.shipDate || 0) - new Date(b.data?.meta?.shipDate || 0));

  if (list.length === 0) {
    container.className = 'osu-pending intake-processing-list';
    container.innerHTML = `
      <div class="empty-state" style="padding:24px;colour:#666;text-align:center;">
        No accepted/processing orders.
      </div>
    `;
    return;
  }

  container.className = 'osu-pending intake-processing-list';
  container.innerHTML = list.map(({ id, data }) => {
    const meta = data?.meta ?? {};
    const m = meta || {};

    const name = meta.name || 'Order';
    const shipDate = toDateSafe(meta.shipDate);
    const ship = shipDate ? formatDateToNZ(shipDate) : '—';
    const method = meta.shipMethod || '—';

    const { lines, totalItems } = countLinesAndItems(data?.items);

    // ✅ Consistent colour rule across the app
    const colourClass = meta?.colorClass || orderColorClass(id);

    return `
      <div class="order-entry-card osu-pending-item osu-locked intake-order ${colourClass}" data-order-id="${id}">
        <div class="osu-col">
          <div class="osu-title">
            <strong>${name} - ${totalItems} items, ${lines} lines</strong>
            <div class="status-info">
              <span class="status-badge locked">LOCKED</span>
            </div>
          </div>
          <div class="osu-sub">Ship: ${ship} • ${method}</div>
        </div>
        <div class="osu-actions">
          <div class="osu-cta-col stacked-buttons">
            <button
              class="osu-btn view"
              data-view="${id}"
              data-meta='${JSON.stringify(m).replace(/'/g, "&apos;")}'
              data-items='${JSON.stringify(data?.items || {}).replace(/'/g, "&apos;")}'
            >View</button>
            <button
              class="osu-btn print"
              data-print="${id}"
              data-meta='${JSON.stringify(m).replace(/'/g, "&apos;")}'
              data-items='${JSON.stringify(data?.items || {}).replace(/'/g, "&apos;")}'
            >Print</button>
          </div>
        </div>
      </div>
    `;
  }).join('');

  bindViewHandlers(container);
  bindPrintHandlers(container);
}

// Print handlers - add this function right after renderProcessingList
function bindPrintHandlers(container) {
  container.querySelectorAll('[data-print]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-print');
      const meta = JSON.parse(btn.getAttribute('data-meta') || '{}');
      const items = JSON.parse(btn.getAttribute('data-items') || '{}');
      
      // Simple print for now - you can enhance this later
      printOrderSimple(id, meta, items);
    });
  });
}

function printOrderSimple(id, meta, items) {
  Logger.order('order_printed', {
    orderName: meta.name || 'Order',
    itemCount: countLinesAndItems(items).totalItems,
    lineCount: countLinesAndItems(items).lines
  }, id);
  
  const summary = countLinesAndItems(items);
  
  // Generate HTML using the template
  const printContent = generatePrintHTML(id, meta, items, summary);
  
  // Open print window
  const printWindow = window.open('', '_blank');
  printWindow.document.write(printContent);
  printWindow.document.close();
  
  // Wait for content to load, then print
  printWindow.onload = function() {
    printWindow.focus();
    printWindow.print();
    
    printWindow.addEventListener('afterprint', () => {
      printWindow.close();
    });
    
    setTimeout(() => {
      if (!printWindow.closed) {
        printWindow.close();
      }
    }, 1000);
    
    window.addEventListener('focus', function closeOnFocus() {
      setTimeout(() => {
        if (!printWindow.closed) {
          printWindow.close();
        }
        window.removeEventListener('focus', closeOnFocus);
      }, 500);
    });
  };
}

/* --------------------------- Live subscriptions --------------------------- */

function initSubscriptions() {
  subscribePendingOrders((list) => {
    try {
      renderPendingOrdersList(list || []);
    } catch (e) {
      console.error('Render pending failed', e);
    }
  });

  if (typeof subscribeAcceptedOrders === 'function') {
    subscribeAcceptedOrders((list) => {
      try {
        renderProcessingList(list || []);
      } catch (e) {
        console.error('Render processing failed', e);
      }
    });
  }
}

/* --------------------------- Boot ------------------------------------- */

export function initIntakePage() {
  if (!els.pendingList) {
    console.warn('intake-ui: #pending-list not found in DOM.');
  }
  initSubscriptions();
}

function bindViewHandlers(container) {
  container.querySelectorAll('[data-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.view;
      window.location.href = 'orders.html?v=3.3.1-workspaces&intake-order=' + encodeURIComponent(id);
    });
  });
}

