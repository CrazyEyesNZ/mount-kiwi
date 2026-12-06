// js/logs-ui.js
// Logs page UI and functionality

import { subscribeLogs, cleanupOldLogs, LOG_TYPES } from './logging-service.js?v=3.3.1-tooltip';
import { formatDateTime } from './utils.js';
import { subscribeInventory } from './data-service.js?v=3.3.1-live';
import { subscribeAllOrders } from './order-model.js?v=3.3.1-workspaces';
import './colour-utils.js';

let currentPage = 1;
let totalPages = 1;
let currentFilters = {};
let allLogs = [];
let lastDoc = null;
const pageStarts = [];
let stopLogs;

const els = {
  tableBody: document.getElementById('logsTableBody'),
  totalLogs: document.getElementById('totalLogs'),
  todayLogs: document.getElementById('todayLogs'),
  errorLogs: document.getElementById('errorLogs'),
  pageInfo: document.getElementById('pageInfo'),
  prevPage: document.getElementById('prevPage'),
  nextPage: document.getElementById('nextPage'),
  
  // Filters
  logTypeFilter: document.getElementById('logTypeFilter'),
  dateFromFilter: document.getElementById('dateFromFilter'),
  dateToFilter: document.getElementById('dateToFilter'),
  userFilter: document.getElementById('userFilter'),
  sortOrder: document.getElementById('sortOrder'),
  pageSize: document.getElementById('pageSize'),
  
  // Buttons
  refreshLogs: document.getElementById('refreshLogs'),
  clearLogs: document.getElementById('clearLogs'),
  exportLogs: document.getElementById('exportLogs'),
  applyFilters: document.getElementById('applyFilters'),
  resetFilters: document.getElementById('resetFilters')
};

/* ----------------------------- Rendering ----------------------------- */

function renderLogsTable(logs) {
  if (!els.tableBody) return;

  if (logs.length === 0) {
    els.tableBody.innerHTML = `
      <tr>
        <td colspan="6" class="empty-state">No logs found matching your criteria</td>
      </tr>
    `;
    return;
  }

  els.tableBody.innerHTML = logs.map(log => {
    const timestamp = formatDateTime(log.timestamp);
    const typeClass = `log-type-${log.type}`;
    const orderId = log.orderId ? `#${log.orderId.slice(-6)}` : '-';
    const details = formatLogDetails(log.details);
    const userInfo = formatUserInfo(log);

    return `
      <tr class="${typeClass}">
        <td class="timestamp-cell">${timestamp}</td>
        <td class="type-cell">
          <span class="log-type-badge ${typeClass}">${log.type.toUpperCase()}</span>
        </td>
        <td class="action-cell">${escapeHtml(log.action)}</td>
        <td class="details-cell">${details}</td>
        <td class="user-cell">${userInfo}</td>
        <td class="order-cell">${orderId}</td>
      </tr>
    `;
  }).join('');
}

function formatLogDetails(details) {
  if (!details || typeof details !== 'object') return '-';
  
  // Handle common detail patterns
  if (details.productKey) {
    return Object.entries(details)
      .filter(([, value]) => value != null)
      .map(([key, value]) => escapeHtml(key) + ': ' + escapeHtml(Array.isArray(value) ? value.join(' · ') : String(value)))
      .join(' · ');
  }
  if (details.staffMember) {
    return [details.staffMember, details.stage, details.item].filter(Boolean).map(escapeHtml).join(' / ');
  }
  if (details.page) return `Page: ${details.page}`;
  if (details.status) return `Status: ${details.status}`;
  if (details.error) return `Error: ${escapeHtml(details.error)}`;
  if (details.orderName) return `Order: ${escapeHtml(details.orderName)}`;
  
  // Generic object display
  const keyValues = Object.entries(details)
    .filter(([key, value]) => value !== null && value !== undefined)
    .slice(0, 3) // Limit to first 3 properties
    .map(([key, value]) => `${key}: ${String(value).slice(0, 50)}`)
    .join(', ');
  
  return keyValues || '-';
}

function formatUserInfo(log) {
  const parts = [];
  if (log.sessionId) parts.push(`Session: ${log.sessionId.slice(-8)}`);
  if (log.ip && log.ip !== 'unknown') parts.push(`IP: ${log.ip}`);
  return parts.length > 0 ? parts.join('<br>') : 'System';
}

function escapeHtml(text) {
  if (typeof text !== 'string') return String(text);
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/* ----------------------------- Filtering ----------------------------- */

function buildFiltersFromUI() {
  const filters = {};
  
  if (els.logTypeFilter?.value && els.logTypeFilter.value !== 'all') {
    filters.type = els.logTypeFilter.value;
  }
  
  if (els.dateFromFilter?.value) {
    filters.dateFrom = els.dateFromFilter.value;
  }
  
  if (els.dateToFilter?.value) {
    filters.dateTo = els.dateToFilter.value;
  }
  
  if (els.userFilter?.value) {
    filters.userFilter = els.userFilter.value.toLowerCase();
  }
  
  if (els.sortOrder?.value) {
    filters.sortOrder = els.sortOrder.value;
  }
  
  if (els.pageSize?.value) {
    filters.pageSize = parseInt(els.pageSize.value);
  }
  
  return filters;
}

function applyClientSideFilters(logs, filters) {
  let filtered = [...logs];
  
  // User/action filter (client-side search)
  if (filters.userFilter) {
    const search = filters.userFilter.toLowerCase();
    filtered = filtered.filter(log => 
      log.action.toLowerCase().includes(search) ||
      log.sessionId?.toLowerCase().includes(search) ||
      (log.details && JSON.stringify(log.details).toLowerCase().includes(search))
    );
  }
  
  return filtered;
}

/* ----------------------------- Data Loading ----------------------------- */

function loadLogs(resetPagination = true) {
  stopLogs?.();
  if (resetPagination) {
    currentPage = 1;
    pageStarts.length = 0;
  }

  const filters = { ...currentFilters, lastDoc: pageStarts[currentPage - 1] };
  els.prevPage.disabled = true;
  els.nextPage.disabled = true;
  stopLogs = subscribeLogs(filters, result => {
    const logs = applyClientSideFilters(result.logs, filters);
    allLogs = logs;
    lastDoc = result.lastDoc;
    renderLogsTable(logs);
    updateSummaryStats(logs);
    updatePagination(result.hasMore);
  }, error => {
    console.error('Failed to load logs:', error);
    if (els.tableBody) {
      els.tableBody.innerHTML = `
        <tr>
          <td colspan="6" class="error-state">Failed to load logs. Please try again.</td>
        </tr>
      `;
    }
    updatePagination(false);
  });
}

function updateSummaryStats(logs) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const todayCount = logs.filter(log => {
    const logDate = new Date(log.timestamp);
    logDate.setHours(0, 0, 0, 0);
    return logDate.getTime() === today.getTime();
  }).length;

  const errorCount = logs.filter(log => log.type === LOG_TYPES.ERROR).length;

  if (els.totalLogs) els.totalLogs.textContent = logs.length;
  if (els.todayLogs) els.todayLogs.textContent = todayCount;
  if (els.errorLogs) els.errorLogs.textContent = errorCount;
}

function updatePagination(hasMore) {
  if (els.pageInfo) {
    els.pageInfo.textContent = `Page ${currentPage}`;
  }

  if (els.prevPage) {
    els.prevPage.disabled = currentPage <= 1;
  }

  if (els.nextPage) {
    els.nextPage.disabled = !hasMore;
  }
}

/* ----------------------------- Event Handlers ----------------------------- */

function bindEventHandlers() {
  // Filter and refresh buttons
  els.applyFilters?.addEventListener('click', () => {
    currentFilters = buildFiltersFromUI();
    loadLogs(true);
  });

  els.resetFilters?.addEventListener('click', () => {
    // Reset all filter inputs
    if (els.logTypeFilter) els.logTypeFilter.value = 'all';
    if (els.dateFromFilter) els.dateFromFilter.value = '';
    if (els.dateToFilter) els.dateToFilter.value = '';
    if (els.userFilter) els.userFilter.value = '';
    if (els.sortOrder) els.sortOrder.value = 'newest';
    if (els.pageSize) els.pageSize.value = '50';

    currentFilters = {};
    loadLogs(true);
  });

  els.refreshLogs?.addEventListener('click', () => {
    loadLogs(false);
  });

  // Pagination
  els.prevPage?.addEventListener('click', () => {
    if (currentPage > 1) {
      currentPage--;
      loadLogs(false);
    }
  });

  els.nextPage?.addEventListener('click', () => {
    pageStarts[currentPage] = lastDoc;
    currentPage++;
    loadLogs(false);
  });

  els.pageSize?.addEventListener('change', () => {
    currentFilters.pageSize = parseInt(els.pageSize.value);
    loadLogs(true);
  });

  // Clear logs
  els.clearLogs?.addEventListener('click', async () => {
    const confirmed = confirm(
      'This will delete logs older than 90 days. This cannot be undone. Continue?'
    );
    if (!confirmed) return;

    try {
      const deletedCount = await cleanupOldLogs(90);
      alert(`Deleted ${deletedCount} old log entries.`);
      loadLogs(true);
    } catch (error) {
      alert('Failed to clear logs. Please try again.');
    }
  });

  // Export logs
  els.exportLogs?.addEventListener('click', () => {
    exportLogsToCSV(allLogs);
  });

  // Enter key in search filter
  els.userFilter?.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      currentFilters = buildFiltersFromUI();
      loadLogs(true);
    }
  });
}

/* ----------------------------- Export ----------------------------- */

function exportLogsToCSV(logs) {
  const headers = ['Timestamp', 'Type', 'Action', 'Details', 'Session ID', 'Order ID'];
  const csvContent = [
    headers.join(','),
    ...logs.map(log => [
      `"${formatDateTime(log.timestamp)}"`,
      `"${log.type}"`,
      `"${log.action}"`,
      `"${formatLogDetails(log.details).replace(/"/g, '""')}"`,
      `"${log.sessionId || ''}"`,
      `"${log.orderId || ''}"`
    ].join(','))
  ].join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv' });
  const url = window.URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `mount-kiwi-logs-${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.URL.revokeObjectURL(url);
}

/* ----------------------------- Initialization ----------------------------- */

function renderActivityTimeline(orders) {
  const container = document.getElementById('activity-timeline');
  
  // Collect all timestamps from all orders
  const activities = [];
  
  orders.forEach(order => {
    const timestamps = order.timestamps || {};
    const orderId = order.id.slice(-6);
    const orderName = order.meta?.name || 'Unknown Order';
    
    if (timestamps.created) {
      activities.push({
        time: timestamps.created.toDate?.() || new Date(timestamps.created),
        type: 'pending',
        text: `Order #${orderId} (${orderName}) was created`
      });
    }
    
    if (timestamps.accepted) {
      activities.push({
        time: timestamps.accepted.toDate?.() || new Date(timestamps.accepted),
        type: 'accepted',
        text: `Order #${orderId} was accepted for processing`
      });
    }
    
    if (timestamps.completed) {
      activities.push({
        time: timestamps.completed.toDate?.() || new Date(timestamps.completed),
        type: 'completed',
        text: `Order #${orderId} was completed`
      });
    }
    
    if (timestamps.shipped) {
      activities.push({
        time: timestamps.shipped.toDate?.() || new Date(timestamps.shipped),
        type: 'shipped',
        text: `Order #${orderId} was shipped via ${order.meta?.carrier || 'carrier'}`
      });
    }
  });
  
  // Sort by time (newest first)
  activities.sort((a, b) => b.time - a.time);
  
  // Take only the most recent 10 activities
  const recentActivities = activities.slice(0, 10);
  
  if (recentActivities.length === 0) {
    container.innerHTML = '<div class="empty-state"><p>📭 No recent activity</p></div>';
    return;
  }
  
  container.innerHTML = recentActivities.map(activity => `
    <div class="timeline-item">
      <div class="timeline-icon ${activity.type}"></div>
      <div class="timeline-content">${escapeHtml(activity.text)}</div>
      <div class="timeline-time">${formatDateTime(activity.time)}</div>
    </div>
  `).join('');
}

function renderInventoryAdditions(inventory) {
  const container = document.getElementById('inventory-additions');
  const additions = Object.values(inventory).filter(line => line.createdAt).map(line => ({
    line,
    date: line.createdAt.toDate?.() || new Date(line.createdAt),
  })).filter(({ date }) => Number.isFinite(date.getTime()))
    .sort((a, b) => b.date - a.date).slice(0, 30);
  container.replaceChildren();
  for (const { line, date } of additions) {
    const item = document.createElement('div');
    item.className = 'timeline-item';
    const label = document.createElement('span');
    label.className = 'timeline-content';
    label.textContent = [line.productType, line.variety, line.colour, line.size].join(' / ') + ' added';
    const when = document.createElement('time');
    when.className = 'timeline-time';
    when.dateTime = date.toISOString();
    when.textContent = formatDateTime(date);
    item.append(label, when);
    container.append(item);
  }
  if (!additions.length) container.textContent = 'No inventory lines with a recorded creation date.';
}

export function initLogsPage() {
  subscribeInventory(renderInventoryAdditions, error => {
    console.error('Could not load inventory additions:', error);
    document.getElementById('inventory-additions').textContent = 'Could not load inventory additions.';
  });
  subscribeAllOrders(renderActivityTimeline, error => {
    console.error('Could not load recent activity:', error);
    document.getElementById('activity-timeline').textContent = 'Could not load recent activity.';
  });

  // Set default date filters (last 30 days)
  const today = new Date();
  const thirtyDaysAgo = new Date(today.getTime() - (30 * 24 * 60 * 60 * 1000));
  
  if (els.dateFromFilter) {
    els.dateFromFilter.value = thirtyDaysAgo.toLocaleDateString('sv-SE');
  }
  if (els.dateToFilter) {
    els.dateToFilter.value = today.toLocaleDateString('sv-SE');
  }

  bindEventHandlers();
  
  // Load initial data
  currentFilters = buildFiltersFromUI();
  loadLogs(true);
}

// Add CSS for log styling
const styleId = 'logs-ui-styles';
if (!document.getElementById(styleId)) {
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `
    .logs-container { padding: 20px; max-width: 1400px; margin: 0 auto; }
    .logs-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
    .logs-controls { display: flex; gap: 10px; }
    .logs-recent-activity { margin-bottom: 20px; }
    .logs-recent-activity h2 { margin-bottom: 8px; }

    .timeline-container {
      background: white;
      border-radius: 8px;
      padding: 24px;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
    }

    .timeline-item {
      display: flex;
      align-items: center;
      gap: 16px;
      padding: 12px 0;
      border-bottom: 1px dashed #dee2e6;
    }

    .timeline-item:last-child {
      border-bottom: none;
    }

    .timeline-icon {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      flex-shrink: 0;
    }

    .timeline-icon.pending { background: #ffc107; }
    .timeline-icon.accepted { background: #007bff; }
    .timeline-icon.completed { background: #28a745; }
    .timeline-icon.shipped { background: #6f42c1; }

    .timeline-content {
      flex: 1;
    }

    .timeline-time {
      font-size: 0.8rem;
      color: #666;
      min-width: 120px;
    }
    @media (max-width: 600px) {
      .logs-recent-activity .timeline-item { flex-wrap: wrap; gap: 6px; }
      .logs-recent-activity .timeline-content { flex-basis: 85%; }
    }
    
    .logs-filters { 
      display: grid; 
      grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); 
      gap: 15px; 
      padding: 15px; 
      background: #f8f9fa; 
      border-radius: 8px; 
      margin-bottom: 20px; 
    }
    .filter-group { display: flex; flex-direction: column; gap: 5px; }
    .filter-group label { font-size: 0.9rem; font-weight: 600; }
    .filter-group input, .filter-group select { 
      padding: 6px; 
      border: 1px solid #ddd; 
      border-radius: 4px; 
      font-size: 0.9rem; 
    }

    .logs-summary { 
      display: flex; 
      gap: 20px; 
      margin-bottom: 20px; 
      justify-content: center;
    }
    .summary-stat { 
      text-align: center; 
      padding: 15px; 
      background: white; 
      border-radius: 8px; 
      border: 1px solid #e2e2e2; 
      min-width: 120px;
    }
    .stat-number { 
      display: block; 
      font-size: 2rem; 
      font-weight: bold; 
      colour: var(--accent, #8b7355); 
    }
    .stat-label { 
      font-size: 0.85rem; 
      colour: #666; 
      text-transform: uppercase; 
      letter-spacing: 0.5px; 
    }

    .logs-table-container { 
      background: white; 
      border-radius: 8px; 
      overflow: hidden; 
      border: 1px solid #e2e2e2; 
      margin-bottom: 20px;
    }
    .logs-table { 
      width: 100%; 
      border-collapse: collapse; 
    }
    .logs-table th, .logs-table td { 
      padding: 10px; 
      text-align: left; 
      border-bottom: 1px solid #e2e2e2; 
      font-size: 0.9rem;
    }
    .logs-table th { 
      background: #f8f9fa; 
      font-weight: 600; 
      position: sticky; 
      top: 0; 
      z-index: 10;
    }

    .timestamp-cell { width: 180px; font-family: monospace; }
    .type-cell { width: 100px; }
    .action-cell { width: 200px; }
    .user-cell { width: 150px; font-size: 0.8rem; }
    .order-cell { width: 100px; text-align: center; }

    .log-type-badge { 
      padding: 2px 6px; 
      border-radius: 4px; 
      font-size: 0.75rem; 
      font-weight: bold; 
      text-transform: uppercase;
    }
    .log-type-access .log-type-badge { background: #e3f2fd; colour: #1976d2; }
    .log-type-order .log-type-badge { background: #f3e5f5; colour: #7b1fa2; }
    .log-type-system .log-type-badge { background: #e8f5e8; colour: #388e3c; }
    .log-type-error .log-type-badge { background: #ffebee; colour: #d32f2f; }

    .logs-pagination { 
      display: flex; 
      justify-content: center; 
      align-items: center; 
      gap: 15px; 
      padding: 15px;
    }

    .btn-primary, .btn-secondary, .btn-danger { 
      padding: 8px 16px; 
      border: none; 
      border-radius: 4px; 
      cursor: pointer; 
      font-size: 0.9rem;
      transition: all 0.2s;
    }
    .btn-primary { background: var(--accent, #8b7355); colour: white; }
    .btn-primary:hover { background: #4e4035; }
    .btn-secondary { background: #6c757d; colour: white; }
    .btn-secondary:hover { background: #545b62; }
    .btn-danger { background: #dc3545; colour: white; }
    .btn-danger:hover { background: #c82333; }
    .btn-primary:disabled, .btn-secondary:disabled { 
      opacity: 0.6; 
      cursor: not-allowed; 
    }

    .empty-state, .error-state, .loading-state { 
      text-align: center; 
      padding: 40px; 
      colour: #666; 
      font-style: italic;
    }
    .error-state { colour: #dc3545; }

    @media (max-width: 600px) {
      .logs-container { width: 100%; }
      .logs-header, .logs-controls, .logs-pagination { flex-wrap: wrap; gap: 8px; }
      .logs-summary { gap: 8px; }
      .logs-summary .summary-stat { flex: 1; min-width: 0; padding: 10px 4px; }
      .logs-table-container { overflow-x: auto; }
    }
  `;
  document.head.appendChild(style);
}