// assets/js/utils.js - Complete file with all functions

/**
 * Formats a Date object or date string to New Zealand standard (DD/MM/YYYY).
 * @param {string|Date} dateInput - ISO string or Date instance
 * @returns {string}
 */
export function formatDateToNZ(dateInput) {
  if (!dateInput) return '';
  const date = dateInput.toDate?.() || new Date(dateInput);
  if (isNaN(date.getTime())) return '';
  
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const year = date.getFullYear();
  return `${day}/${month}/${year}`;
}

/**
 * Formats a timestamp or Date instance into a localized date-time string.
 * @param {string|Date|number|Object} dateInput - Date, timestamp, or Firestore timestamp
 * @returns {string}
 */
export function formatDateTime(dateInput) {
  if (!dateInput) return '';
  
  let date;
  
  // Handle Firestore Timestamp objects
  if (dateInput && typeof dateInput === 'object' && typeof dateInput.toDate === 'function') {
    date = dateInput.toDate();
  } else {
    date = new Date(dateInput);
  }
  
  if (isNaN(date.getTime())) return '';
  
  return date.toLocaleString('en-NZ', {
    year: 'numeric',
    month: '2-digit', 
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  });
}

/**
 * Convert a colour name to a sanitized filename for swatches.
 * E.g. "Dark Blue" -> "darkblue.png"
 * @param {string} colour
 * @returns {string}
 */
export function colourToPictureFileName(colour) {
  return colour
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    + ".png";
}

/**
 * Convert a string into Title Case.
 * E.g. "dark blue" -> "Dark Blue"
 * @param {string} str
 * @returns {string}
 */
export function toTitleCase(str) {
  return str
    .toLowerCase()
    .split(" ")
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

/**
 * Generate picture filename - ALWAYS 3-part structure
 * Pattern: ProductType-Variety-Colour.png
 * 
 * - If no variety → use "Base" (e.g., Coastal-Base-Black.png)
 * - If no colour → use "Base" (e.g., Jacket-Arrowtown-Base.png)
 * - Both present → normal (e.g., Jacket-Koru-Brown.png)
 * 
 * @param {string} productType - Product type (e.g., "Jackets", "Coastal")
 * @param {string} varietyName - Variety name (e.g., "Koru", "Alpine")
 * @param {string} colourName - Colour name (e.g., "Brown", "Black")
 * @returns {string} Filename (e.g., "Jacket-Koru-Brown.png")
 */
export function varietyToPictureFileName(productType, varietyName, colourName) {
  // Normalize productType to match filenames
  const titleCaseType = toTitleCase(productType || "");
  
  let fileProductType = titleCaseType;
  if (titleCaseType === "Beanies") fileProductType = "Beanie";
  else if (titleCaseType === "Jackets") fileProductType = "Jacket";
  else if (titleCaseType === "Shawls") fileProductType = "Shawl";
  else if (titleCaseType === "Weekenders") fileProductType = "Weekender";
  else if (titleCaseType === "House Socks") fileProductType = "House Socks";
  else if (titleCaseType === "Kids Jackets") fileProductType = "Kids Jacket";
  else if (titleCaseType === "Coastal") fileProductType = "Coastal";
  else if (titleCaseType === "Rain Jackets") fileProductType = "Rain Jacket";
  else if (titleCaseType === "Rain Jacket") fileProductType = "Rain Jacket";
  else if (titleCaseType === "Station") fileProductType = "Station";
  else if (titleCaseType === "Vest") fileProductType = "Vest";
  else if (titleCaseType === "Vests") fileProductType = "Vest";
  else if (titleCaseType === "Woodville Stitch") fileProductType = "Woodville Stitch";

  // Remove common suffixes from varietyName
  const suffixesToRemove = [
    ' Beanie', ' Beanies', ' Jacket', ' Jackets', ' Shawl', ' Shawls',
    ' Weekender', ' Weekenders', ' Coastal', ' House Socks', ' House Sock',
    ' Kids Jacket', ' Kids Jackets', ' Rain Jacket', ' Rain Jackets',
    ' Station', ' Vest', ' Vests'
  ];
  
  let cleanVariety = (varietyName || '').trim();
  suffixesToRemove.forEach(suffix => {
    if (cleanVariety.endsWith(suffix)) {
      cleanVariety = cleanVariety.slice(0, -suffix.length);
    }
  });

  // Clean both variety and colour - replace forward slashes with spaces
  cleanVariety = cleanVariety.replace(/\//g, ' ').trim();
  let cleanColour = (colourName || '').replace(/\//g, ' ').trim();

  // If variety is empty or explicitly "BASE", use "Base"
  if (!cleanVariety || cleanVariety.toUpperCase() === 'BASE') {
    cleanVariety = 'Base';
  }

  // If colour is empty or explicitly "BASE", use "Base"
  if (!cleanColour || cleanColour.toUpperCase() === 'BASE') {
    cleanColour = 'Base';
  }



  // SPECIAL CASE: These products have variety/colour swapped in filenames
  // In Firestore: variety="Black", colour="Base"
  // In GitHub: ProductType-Base-Black.png
  const swappedProducts = ['Coastal', 'Rain Jacket', 'Shawl', 'Station', 'Vest', 'Weekender', 'Woodville Stitch'];
  if (swappedProducts.includes(fileProductType)) {
    const temp = cleanVariety;
    cleanVariety = cleanColour;
    cleanColour = temp;
  }
  // Always return 3-part structure
  return `${fileProductType}-${cleanVariety}-${cleanColour}.png`;
}

// ==== Order colour (shared across pages) ====
const ORDER_COLOR_CLASSES = [
  'mk-left-red',      // #e03131 - Bright red
  'mk-left-blue',     // #1c7ed6 - Medium blue
  'mk-left-green',    // #2b8a3e - Forest green
  'mk-left-yellow',   // #e0a800 - Gold yellow
  'mk-left-orange',   // #f76707 - Bright orange
  'mk-left-purple',   // #7048e8 - Medium purple
  'mk-left-teal',     // #0ca678 - Teal
  'mk-left-pink',     // #d6336c - Hot pink
  'mk-left-brown',    // #795548 - Brown
  'mk-left-cyan',     // #1098ad - Cyan
  'mk-left-lime',     // #82c91e - Lime green
  'mk-left-indigo',   // #4c6ef5 - Indigo
  'mk-left-coral',    // #ff6b6b - Coral
  'mk-left-violet',   // #9775fa - Violet
  'mk-left-mint',     // #20c997 - Mint
  'mk-left-mustard',  // #d4a017 - Mustard/gold (NEW)
  'mk-left-burgundy', // #800020 - Burgundy/wine (NEW)
  'mk-left-navy',     // #000080 - Navy blue (NEW)
  'mk-left-sage',     // #87ae73 - Sage green (NEW)
  'mk-left-slate'     // #708090 - Slate grey (NEW)
];

/**
 * Deterministically assign a CSS class to an order based on its ID
 */
export function orderColorClass(orderId) {
  if (!orderId) return ORDER_COLOR_CLASSES[0];
  let hash = 0;
  for (let i = 0; i < orderId.length; i++) {
    hash = (hash << 5) - hash + orderId.charCodeAt(i);
    hash |= 0; // force 32-bit
  }
  const index = Math.abs(hash) % ORDER_COLOR_CLASSES.length;
  return ORDER_COLOR_CLASSES[index];
}

/**
 * Calculate time elapsed since a date
 * @param {Date|string|number} date - Date to calculate from
 * @returns {string} Human-readable time string
 */
export function timeSince(date) {
  if (!date) return '';
  const dateObj = date.toDate?.() || new Date(date);
  if (!Number.isFinite(dateObj.getTime())) return '';
  const seconds = Math.floor((new Date() - dateObj) / 1000);
  
  const intervals = {
    year: 31536000,
    month: 2592000,
    week: 604800,
    day: 86400,
    hour: 3600,
    minute: 60
  };
  
  for (const [unit, secondsInUnit] of Object.entries(intervals)) {
    const interval = Math.floor(seconds / secondsInUnit);
    if (interval >= 1) {
      return `${interval} ${unit}${interval === 1 ? '' : 's'} ago`;
    }
  }
  
  return 'just now';
}

// === Normalisation helpers ===
export const collapseSpaces = s => (s ?? '').toString().replace(/\s+/g, ' ').trim();
export const toUpperNZ = s => collapseSpaces(s).toUpperCase(); // inventory storage
export const toSentence = s => collapseSpaces(s).toLowerCase()
  .replace(/\b([a-z])/g, (_, c) => c.toUpperCase());           // orders display

// === Allowed character patterns (UPPERCASE storage) ===
const NAME_RE = /^[A-Z0-9][A-Z0-9\s\/\-\(\)&'.,]*$/;

export function validateInventoryName(kind, raw) {
  const value = toUpperNZ(raw);
  const ok = NAME_RE.test(value);
  return { ok, value, error: ok ? '' : `${kind} contains unsupported characters.` };
}

// size sets you already use
export const SIZE_SETS = {
  STD: ['S','M','L','XL','XXL','3XL'],
  ONE: ['ONE SIZE'],
  KIDS: ['S','M','L','XL','XXL','3XL'], // adjust if you keep a kids-specific range
};
export function isValidSize(size) {
  const s = toUpperNZ(size);
  return SIZE_SETS.STD.includes(s) || SIZE_SETS.ONE.includes(s) || SIZE_SETS.KIDS.includes(s);
}

// Order records can contain keyed quantities or size maps from earlier versions.
export function getOrderItemLines(items) {
  const lines = [];
  const add = (key, size, quantity) => {
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) return;
    const [product, variety, colour, keySize] = String(key).split('|');
    lines.push({ product, variety, colour, name: [product, variety, colour].filter(Boolean).join(' · '), size: size || keySize || '', qty });
  };

  if (Array.isArray(items)) {
    for (const item of items) {
      if (!item) continue;
      if (typeof item.key === 'string' && item.qty != null) {
        add(item.key, '', item.qty);
      } else {
        for (const [size, qty] of Object.entries(item.sizes || {})) {
          add(item.key || item.name || item.id || 'Unknown product', size, qty);
        }
      }
    }
  } else if (items && typeof items === 'object') {
    for (const [key, value] of Object.entries(items)) {
      if (value && typeof value === 'object') {
        for (const [size, qty] of Object.entries(value)) add(key, size, qty);
      } else {
        add(key, '', value);
      }
    }
  }
  return lines;
}

export function calculateTotalItems(order) {
  return getOrderItemLines(order.items).reduce((total, line) => total + line.qty, 0);
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}
