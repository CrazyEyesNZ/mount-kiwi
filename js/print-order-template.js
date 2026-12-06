// js/print-order-template.js
// Generate print-friendly HTML for orders

import { formatDateTime, formatDateToNZ } from './utils.js';

/**
 * Generate print HTML for an order
 * @param {string} id - Order ID
 * @param {Object} meta - Order metadata (name, dates, shipMethod)
 * @param {Object|Array} items - Order items
 * @param {Object} summary - Pre-calculated summary { lines, totalItems }
 * @returns {string} Complete HTML document for printing
 */
export function generatePrintHTML(id, meta, items, summary) {
  const code = id.toString().slice(-6);
  const orderDate = meta.orderDate ? formatDateTime(toDateSafe(meta.orderDate)) : '—';
  const shipDate = meta.shipDate ? formatDateToNZ(toDateSafe(meta.shipDate)) : '—';
  
  // Generate product sections
  let productSectionsHtml = '';
  
  if (Array.isArray(items)) {
    const variantGroups = groupItemsByVariant(items);
    for (const [variantKey, items] of Object.entries(variantGroups)) {
      productSectionsHtml += generateVariantSection(variantKey, items);
    }
  } else if (typeof items === 'object') {
    const variantGroups = groupObjectItemsByVariant(items);
    for (const [variantKey, items] of Object.entries(variantGroups)) {
      if (items.length > 0) {
        productSectionsHtml += generateVariantSection(variantKey, items);
      }
    }
  }

  if (!productSectionsHtml) {
    productSectionsHtml = '<div class="no-items">No items found in this order</div>';
  }

  return `
    <!DOCTYPE html>
    <html>
    <head>
      <title>Order #${code} - ${meta.name || 'Order'}</title>
      <style>
        ${getPrintStyles()}
      </style>
    </head>
    <body>
      <div class="header">
        <div class="company-name">MOUNT KIWI</div>
        <div class="order-title">${meta.name || 'Order'} - #${code}</div>
      </div>
      
      <div class="order-info">
        <div class="info-section">
          <h3>Order Details</h3>
          <p><strong>Order Date:</strong> ${orderDate}</p>
          <p><strong>Ship Date:</strong> ${shipDate}</p>
          <p><strong>Ship Method:</strong> ${meta.shipMethod || '—'}</p>
          <p><strong>Order ID:</strong> #${code}</p>
        </div>
        <div class="info-section">
          <h3>Summary</h3>
          <p><strong>Total Items:</strong> ${summary.totalItems}</p>
          <p><strong>Product Lines:</strong> ${summary.lines}</p>
          <p><strong>Status:</strong> LOCKED</p>
          <p><strong>Printed:</strong> ${formatDateTime(new Date())}</p>
        </div>
      </div>

      <div class="products-section">
        ${productSectionsHtml}
      </div>

      <div class="summary">
        <h3>Order Summary</h3>
        <div class="summary-grid">
          <div class="summary-item">
            <span class="summary-number">${summary.totalItems}</span>
            <span class="summary-label">Total Items</span>
          </div>
          <div class="summary-item">
            <span class="summary-number">${summary.lines}</span>
            <span class="summary-label">Product Lines</span>
          </div>
          <div class="summary-item">
            <span class="summary-number">${Object.keys(items || {}).length}</span>
            <span class="summary-label">Varieties</span>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
}

/* -------------------- Helper Functions -------------------- */

function toDateSafe(v) {
  if (!v) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'string') {
    const d = new Date(v);
    return isNaN(d) ? null : d;
  }
  if (typeof v === 'object' && typeof v.seconds === 'number') {
    return new Date(v.seconds * 1000);
  }
  return null;
}

function groupItemsByVariant(items) {
  const variantGroups = {};
  items.forEach(item => {
    const key = item.key || 'Unknown';
    const groupKey = extractFullVariantKey(key);
    const size = extractSizeFromKey(key);
    
    if (!variantGroups[groupKey]) {
      variantGroups[groupKey] = [];
    }
    variantGroups[groupKey].push({ 
      fullName: key,
      size: size, 
      qty: item.qty || 0 
    });
  });
  return variantGroups;
}

function groupObjectItemsByVariant(items) {
  const variantGroups = {};
  
  for (const [productKey, sizes] of Object.entries(items)) {
    if (sizes && typeof sizes === 'object') {
      const groupKey = extractFullVariantKey(productKey);
      
      if (!variantGroups[groupKey]) {
        variantGroups[groupKey] = [];
      }
      
      for (const [size, qty] of Object.entries(sizes)) {
        if (qty > 0) {
          variantGroups[groupKey].push({
            fullName: productKey,
            size: size,
            qty: qty || 0
          });
        }
      }
    }
  }
  return variantGroups;
}

function generateVariantSection(variantKey, items) {
  const sizeOrder = ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2XL', '3XL', '4XL', '5XL', 'One Size'];
  
  const sortedItems = items.sort((a, b) => {
    const aIndex = sizeOrder.indexOf(a.size);
    const bIndex = sizeOrder.indexOf(b.size);
    
    if (aIndex === -1 && bIndex === -1) return a.size.localeCompare(b.size);
    if (aIndex === -1) return 1;
    if (bIndex === -1) return -1;
    return aIndex - bIndex;
  });

  const sizeRows = sortedItems
    .filter(item => item.qty > 0)
    .map(item => `
      <tr>
        <td class="size-cell">${item.size}</td>
        <td class="qty-cell">${item.qty}</td>
        <td class="blank-cell">&nbsp;</td>
        <td class="blank-cell">&nbsp;</td>
        <td class="blank-cell">&nbsp;</td>
        <td class="blank-cell">&nbsp;</td>
        <td class="blank-cell">&nbsp;</td>
      </tr>
    `).join('');

  if (!sizeRows) return '';

  const totalQty = sortedItems
    .filter(item => item.qty > 0)
    .reduce((sum, item) => sum + item.qty, 0);

  const icon = getProductTypeIcon(variantKey);
  const headerText = `${icon} ${variantKey} (${totalQty})`;

  return `
    <div class="product-variety">
      <h4 class="variety-header">${headerText}</h4>
      <table class="size-table">
        ${sizeRows}
      </table>
    </div>
  `;
}

function getProductTypeIcon(variantKey) {
  // Product type is the first segment, e.g. "BEANIES - SHERPA BEANIE - NAVY MIX" -> "BEANIES"
  const productTypeRaw = (variantKey || '').split(' - ')[0] || '';
  const productType = productTypeRaw.trim().toUpperCase();

  // Always use GitHub-hosted icons (raw) from the repo's actual icon folder:
  // https://github.com/CrazyEyesNZ/mount-kiwi/tree/main/assets/icons
  const baseIconUrl = 'https://raw.githubusercontent.com/CrazyEyesNZ/mount-kiwi/main/assets/icons/';

  // IMPORTANT: filenames must match the repo EXACTLY (case + spaces).
  const iconMap = {
    'JACKETS': 'Jackets.png',
    'BEANIES': 'Beanies.png',
    'COASTAL': 'Coastal.png',
    'STATION': 'Station.png',
    'VEST': 'Vest.png',
    'SHAWLS': 'Shawls.png',
    'RAIN JACKET': 'Rain Jacket.png',
    'WEEKENDER': 'Weekender.png',
    'KIDS JACKET': 'Kids Jacket.png',
    'SHERPA BEANIE': 'SherpaBeanie.png',
    'KORU BEANIE': 'KoruBeanie.png',
    'WOODVILLE STITCH': 'Woodville Stitch.png',
    'HOUSE SOCKS': 'House Socks.png'
  };

  // Fallback to a safe icon that exists in assets/icons.
  const iconFile = iconMap[productType] || 'progress.png';

  // Encode spaces for raw.githubusercontent URLs.
  const iconUrl = baseIconUrl + iconFile.replace(/ /g, '%20');

  return `<img src="${iconUrl}" alt="${productTypeRaw || productType}" class="product-icon">`;
}

function extractFullVariantKey(productKey) {
  if (!productKey) return 'UNKNOWN';
  
  if (productKey.includes('|')) {
    const parts = productKey.split('|');
    if (parts.length >= 3) {
      const productType = parts[0].trim().toUpperCase();
      const variety = parts[1].trim().toUpperCase();
      const colour = parts[2].trim().toUpperCase();
      return `${productType} - ${variety} - ${colour}`;
    } else if (parts.length >= 2) {
      const productType = parts[0].trim().toUpperCase();
      const variety = parts[1].trim().toUpperCase();
      return `${productType} - ${variety}`;
    }
  }
  
  let baseName = productKey.split(' - ')[0].trim();
  baseName = baseName.split(' (')[0].trim();
  return baseName.toUpperCase();
}

function extractSizeFromKey(productKey) {
  if (!productKey) return 'One Size';
  
  if (productKey.includes('|')) {
    const parts = productKey.split('|');
    if (parts.length >= 4) {
      return parts[parts.length - 1].trim();
    }
  }
  
  return 'One Size';
}

function getPrintStyles() {
  return `
    body {
      font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
      margin: 0;
      padding: 20px;
      color: #333;
      line-height: 1.4;
    }
    
    .header {
      border-bottom: 3px solid #333;
      padding-bottom: 20px;
      margin-bottom: 30px;
      text-align: center;
    }
    
    .company-name {
      font-size: 28px;
      font-weight: bold;
      margin-bottom: 5px;
      color: #2c3e50;
    }
    
    .order-title {
      font-size: 20px;
      color: #34495e;
      margin-bottom: 15px;
    }
    
    .order-info {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 30px;
      margin-bottom: 30px;
      background: #f8f9fa;
      padding: 20px;
      border-radius: 8px;
    }
    
    .info-section h3 {
      margin: 0 0 10px 0;
      color: #2c3e50;
      font-size: 16px;
      border-bottom: 1px solid #ddd;
      padding-bottom: 5px;
    }
    
    .info-section p {
      margin: 5px 0;
      font-size: 14px;
    }
    
    .products-section {
      margin-top: 20px;
    }
    
    .product-variety {
      break-inside: avoid;
      margin: 6px 0 8px 0;
    }

    .variety-header {
      margin: 0;
      padding: 6px 8px 4px 0;
      background: #2c3e50;
      color: #fff;
      font-size: 16px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 1px;
      border-radius: 4px 4px 0 0;
      display: flex;
      align-items: center;
      gap: 8px;
      line-height: 1.2;
    }
    
    .product-icon {
      width: 18px;
      height: 18px;
      flex-shrink: 0;
    }
    
    .size-table {
      width: 100%;
      border-collapse: collapse;
      margin: 2px 0 0 0;
      border-radius: 0 0 4px 4px;
      overflow: hidden;
      box-shadow: 0 2px 4px rgba(0,0,0,0.1);
      table-layout: fixed;
    }
    
    .size-table td {
      border: 1px solid #ddd;
      padding: 3px 4px;
      text-align: center;
      font-size: 14px;
      font-weight: 500;
      height: 12px;
      vertical-align: middle;
    }
    
    .size-cell {
      background: #ecf0f1;
      color: #2c3e50;
      font-weight: bold;
      width: 36px;
    }
    
    .qty-cell {
      background: white;
      color: #27ae60;
      font-weight: bold;
      font-size: 16px;
      width: 36px;
    }
    
    .blank-cell {
      background: white;
      border-left: 1px solid #ddd;
      width: calc((100% - 72px) / 5);
    }
    
    .summary {
      margin-top: 30px;
      padding: 20px;
      background: #e8f5e8;
      border-radius: 8px;
      border-left: 5px solid #27ae60;
    }
    
    .summary h3 {
      margin: 0 0 15px 0;
      color: #27ae60;
    }
    
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 15px;
    }
    
    .summary-item {
      text-align: center;
    }
    
    .summary-number {
      font-size: 24px;
      font-weight: bold;
      color: #27ae60;
      display: block;
    }
    
    .summary-label {
      font-size: 12px;
      color: #666;
      text-transform: uppercase;
      letter-spacing: 0.5px;
    }
    
    .no-items {
      text-align: center;
      padding: 40px;
      color: #666;
      font-style: italic;
      background: #f8f9fa;
      border-radius: 8px;
    }
    
    @media print {
      body { 
        margin: 0; 
        padding: 15px;
      }
      .header {
        margin-bottom: 20px;
        padding-bottom: 15px;
      }
      .product-variety {
        break-inside: avoid;
        margin-bottom: 20px;
      }
    }
  `;
}