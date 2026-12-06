import { historyData, inventoryData } from "./data-service.js?v=3.3.1-live";
import {
  getStockStatusFromProjected,
  getStockStatusClass,
  getStockStatusLabel
} from "./stock-status.js";

/**
 * Attach hover tooltips to each size input based on inventory and historical data
 * Priority: Inventory data first, then fall back to historical data
 */
export function attachHistoryTooltips() {
  document.querySelectorAll(".size-input[data-key]").forEach((input) => {
    const key = input.dataset.key;
    if (!key) return;

    const inventory = findInventoryRecord(key);
    const history = findHistoryRecord(key);
    
    // CREATE TOOLTIP EVEN IF NO DATA (changed from: if (!inventory && !history) return;)
    
    const tooltip = document.createElement("div");
    tooltip.className = "enhanced-inventory-tooltip";
    
    // Build content - now handles empty data
    const content = buildTooltipContent(inventory, history);
    tooltip.innerHTML = content;

    const row = input.closest('.colour-row');
    if (!row) return;
    
    setupTooltipStyles(row, tooltip);
    row.appendChild(tooltip);
    setupTooltipEvents(input, tooltip);
  });
}

/**
 * Find inventory record for a given key with case variants
 */
function findInventoryRecord(key) {
  return inventoryData[key] || 
         inventoryData[key.toLowerCase()] || 
         inventoryData[key.toUpperCase()] ||
         null;
}

/**
 * Find history record for a given key with case variants
 */
function findHistoryRecord(key) {
  return historyData[key] || 
         historyData[key.toLowerCase()] || 
         historyData[key.toUpperCase()] ||
         null;
}

/**
 * Build rich tooltip content based on available inventory and history data
 */
function buildTooltipContent(inventory, history) {
  let content = '<div class="tooltip-content">';

  if (!inventory && !history) {
    content += '<div class="tooltip-section no-data">';
    content += '<div class="no-data-message">No inventory data available</div>';
    content += '</div>';
    content += '</div>';
    content += '<div class="tooltip-arrow"></div>';
    return content;
  }

  if (inventory) {
    content += '<div class="tooltip-section primary">';
    content += '<div class="tooltip-header">Current Inventory</div>';

    const sold2024 = Number(inventory.sold2024 || 0);
    const stock    = Number(inventory.stockOnHand || 0);

    // Inventory-page comparator: projected demand = sold2024 * 1.5
    const projected = Math.round(sold2024 * 1.5);

    const status = getStockStatusFromProjected(stock, projected);
    const statusClass = getStockStatusClass(status);
    const statusLabel = getStockStatusLabel(status);

    if (sold2024) {
      content += `<div class="sales-info">Sold 2024: ${sold2024}</div>`;
    }

    // Stock line is what gets colour-coded, matching Inventory logic
    content += `<div class="stock-info ${statusClass}">Stock: ${stock} <span class="stock-status-text">(${statusLabel})</span></div>`;

    // Show projected (since it drives the status)
    if (sold2024) {
      content += `<div class="target-info">Projected (150%): ${projected}</div>`;
    }

    // Keep Make Target info (informational), but it no longer drives colour/status
    if (inventory.makeTarget) {
      content += `<div class="target-info">Make Target: ${Number(inventory.makeTarget || 0)}</div>`;
    }

    if (inventory.lastUpdated) {
      const updateDate = formatDate(inventory.lastUpdated);
      content += `<div class="update-info">Updated: ${updateDate}</div>`;
    }

    content += '</div>';
  }

  if (history) {
    content += '<div class="tooltip-section secondary">';
    content += '<div class="tooltip-header">Historical</div>';

    const date = history.date || history.Date || history.DATE || "";
    const qty = history.quantity || history.Quantity || history.qty || "";

    if (qty && date) {
      content += `<div class="history-info">Last ordered: ${qty} on ${formatDate(date)}</div>`;
    } else {
      content += `<div class="history-info">Historical data available</div>`;
    }

    content += '</div>';
  }

  content += '</div>';
  content += '<div class="tooltip-arrow"></div>';

  return content;
}


/**
 * Setup tooltip positioning and styles
 */
function setupTooltipStyles(row, tooltip) {
  row.style.position = "relative";
  
  Object.assign(tooltip.style, {
    display: "none",
    position: "absolute",
    top: "-10px",
    left: "50%",
    transform: "translateX(-50%) translateY(-100%)",
    background: "#f5f0df", // Light tan background
    colour: "#4a3f35", // Dark brown text
    border: "2px solid #8b7355", // Mount Kiwi accent brown
    borderRadius: "6px",
    zIndex: "200",
    fontSize: "0.75rem",
    whiteSpace: "nowrap",
    boxShadow: "0 4px 12px rgba(0,0,0,0.2)",
    minWidth: "200px",
    maxWidth: "300px"
  });
}

/**
 * Setup tooltip show/hide events
 */
function setupTooltipEvents(input, tooltip) {
  let hideTimeout;
  
  const showTooltip = () => {
    clearTimeout(hideTimeout);
    tooltip.style.display = "block";
  };
  
  const hideTooltip = () => {
    hideTimeout = setTimeout(() => {
      tooltip.style.display = "none";
    }, 10); // Small delay to prevent flicker
  };
  
  // Mouse events
  input.addEventListener("mouseenter", showTooltip);
  input.addEventListener("mouseleave", hideTooltip);
  
  // Focus events for accessibility
  input.addEventListener("focus", showTooltip);
  input.addEventListener("blur", hideTooltip);
  
  // Keep tooltip visible when hovering over it
  tooltip.addEventListener("mouseenter", () => {
    clearTimeout(hideTimeout);
  });
  tooltip.addEventListener("mouseleave", hideTooltip);
}

/**
 * Format various date formats to local date string
 */
function formatDate(dateInput) {
  if (!dateInput) return '';
  
  let date;
  
  // Handle Firestore Timestamp
  if (dateInput && typeof dateInput.toDate === 'function') {
    date = dateInput.toDate();
  } 
  // Handle string dates
  else if (typeof dateInput === 'string') {
    date = new Date(dateInput);
  }
  // Handle Date objects
  else if (dateInput instanceof Date) {
    date = dateInput;
  }
  // Handle seconds/milliseconds timestamps
  else if (typeof dateInput === 'number') {
    date = new Date(dateInput > 1000000000000 ? dateInput : dateInput * 1000);
  }
  else {
    return String(dateInput);
  }
  
  if (isNaN(date.getTime())) return String(dateInput);
  
  // Format as dd/mm/yyyy
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  
  return `${day}/${month}/${year}`;
}

/**
 * Add enhanced CSS styles for the new tooltips
 */
function addTooltipStyles() {
  if (document.getElementById("enhanced-tooltip-styles")) return;

  const style = document.createElement("style");
  style.id = "enhanced-tooltip-styles";
  style.textContent = `
    .enhanced-inventory-tooltip {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }

    .tooltip-content {
      padding: 8px 10px;
    }

    .tooltip-section {
      margin-bottom: 8px;
    }

    .tooltip-section:last-child {
      margin-bottom: 0;
    }

    .tooltip-header {
      font-weight: 600;
      font-size: 0.8rem;
      margin-bottom: 4px;
      padding-bottom: 2px;
      border-bottom: 1px solid #d4c4a8;
      color: #6b5943;
    }

    .stock-info {
      font-weight: 700;
      margin-bottom: 4px;
      padding: 6px 8px;
      border-radius: 6px;
      border: 1px solid rgba(0,0,0,0.08);
      color: #4a3f35;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
    }

    .stock-status-text {
      font-weight: 600;
      opacity: 0.9;
      white-space: nowrap;
    }

    /* Shared status classes + your Mount Kiwi palette */
    .stock-info.stock-out    { background-color: #f7d8d8; }
    .stock-info.stock-low    { background-color: #ffd095; }
    .stock-info.stock-medium { background-color: #fffd9c; }
    .stock-info.stock-good   { background-color: #e6ffe8; }

    .sales-info, .target-info, .history-info {
      margin-bottom: 2px;
      font-size: 0.7rem;
      color: #4a3f35;
    }

    .update-info {
      font-size: 0.65rem;
      color: #6b5943;
      font-style: italic;
      margin-top: 4px;
    }

    .tooltip-arrow {
      position: absolute;
      top: 100%;
      left: 50%;
      transform: translateX(-50%);
      width: 0;
      height: 0;
      border-left: 6px solid transparent;
      border-right: 6px solid transparent;
      border-top: 6px solid #8b7355;
    }

    .no-data-message {
      color: #6b5943;
      font-style: italic;
      font-size: 0.7rem;
    }
  `;

  document.head.appendChild(style);
}


/**
 * Initialize enhanced tooltips
 * Call this after data is loaded and DOM is ready
 */
export function initEnhancedTooltips() {
  addTooltipStyles();
  attachHistoryTooltips();
}
