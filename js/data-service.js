// js/data-service.js
// Unified data layer for Mount Kiwi
// - Product catalog:        /products/{productId}                  (holds iconPath filename)
// - Inventory (new layout): /products/{productId}/inv/{variantId}  (filename override: pictureFile)
//       where variantId = encodeURIComponent(variety)|encodeURIComponent(colour)|encodeURIComponent(size)
// - History (optional):     /product_history
//
// Exports (stable API used by your UI):
//   fetchProducts()                 -> [{ id, name, type, iconPath, iconUrl, sizes, varieties }]
//   loadHistory()                   -> fills historyData (noop if none)
//   loadInventory()                 -> fills inventoryData + pictureIndex; dispatches 'inventory:loaded'
//   initializeData()
//   importInventoryToFirestore(rows)   // writes to products/*/inv
//   setPictureFilename(productId, variety, colour, filename)
//   getPictureFilename(productId, variety, colour) -> filename|undefined
//   resolveAssetUrl(path)            -> absolute GitHub URL (or passthrough if already absolute)
//
// Also exported: inventoryData, historyData, pictureIndex

import { db } from './firebase-config.js';
import {
  collection,
  collectionGroup,
  getDocs,
  onSnapshot,
  writeBatch,
  doc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

/* -------------------------------------------------------------------------- */
/* Canonical GitHub base + URL resolver                                       */
/* -------------------------------------------------------------------------- */

const GITHUB_BASE_URL = 'https://raw.githubusercontent.com/CrazyEyesNZ/mount-kiwi/main';

export function resolveAssetUrl(path = '') {
  const p = String(path || '').trim();
  if (!p) return '';
  if (/^https?:\/\//i.test(p)) return p; // already absolute (allow full URLs in Firestore)
  return `${GITHUB_BASE_URL}/${p.replace(/^\/+/, '')}`;
}

/* -------------------------------------------------------------------------- */
/* Shared state (kept stable by mutating keys, not reassigning objects)       */
/* -------------------------------------------------------------------------- */

export const inventoryData = Object.create(null); // PRODUCT|VARIETY|COLOUR|SIZE -> { stockOnHand, ... }
export const historyData   = Object.create(null); // optional; filled by loadHistory()
export const pictureIndex  = Object.create(null); // PRODUCT|VARIETY|COLOUR -> "filename.png"

/* -------------------------------------------------------------------------- */
/* Small helpers                                                              */
/* -------------------------------------------------------------------------- */

const norm = (s) => (s ?? '').toString().trim();
const enc  = (s) => encodeURIComponent(norm(s));

/** Canonical upper-case key used for filename index lookups. */
const keyPVC = (productId, variety, colour) =>
  [productId, variety, colour].map(s => String(s ?? '').trim().toUpperCase()).join('|');

/** Read a filename for a variety/colour (or undefined if not set). */
export function getPictureFilename(productId, variety, colour) {
  return pictureIndex[keyPVC(productId, variety, colour)];
}

/* -------------------------------------------------------------------------- */
/* Product catalog                                                            */
/* -------------------------------------------------------------------------- */

/**
 * Returns an array of products:
 *   { id, name, type, iconPath, iconUrl, sizes, varieties }
 * - iconPath is the filename stored in Firestore (e.g., "Beanies.png")
 * - iconUrl   is a fully resolved GitHub URL built from iconPath
 */
export async function fetchProducts() {
  try {
    const col = collection(db, 'products');
    const snap = await getDocs(col);

    const list = [];
    snap.forEach((d) => {
      const data = d.data() || {};
      const iconFile = data.iconPath || ''; // filename only, e.g. "House Socks.png"
      const iconUrl  = iconFile ? resolveAssetUrl(`assets/icons/${iconFile}`) : '';

      list.push({
        id: d.id,                                        // e.g. "JACKETS"
        name: data.displayName || d.id,
        type: data.productType || data.type || '',
        iconPath: iconFile,
        iconUrl,
        sizes: Array.isArray(data.sizes) ? data.sizes.slice() : [],
        varieties: Array.isArray(data.varieties) ? data.varieties.slice() : [],
      });
    });

    list.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    return list;
  } catch (err) {
    console.error('fetchProducts() failed:', err);
    return [];
  }
}

/* -------------------------------------------------------------------------- */
/* Inventory                                                                  */
/* -------------------------------------------------------------------------- */

/**
 * Load inventory into memory and build the pictureIndex.
 * Emits: document event 'inventory:loaded'
 */
export async function loadInventory({ reportError = false } = {}) {
  try {
    return applyInventorySnapshot(await getDocs(collectionGroup(db, 'inv')));
  } catch (error) {
    console.error('loadInventory failed', error);
    if (reportError) throw error;
    return inventoryData;
  }
}

export function subscribeInventory(callback, onError) {
  return onSnapshot(collectionGroup(db, 'inv'), snapshot => callback(applyInventorySnapshot(snapshot)), onError);
}

function applyInventorySnapshot(snap) {
  // Keep the cache object identities for existing consumers.
  for (const key of Object.keys(inventoryData)) delete inventoryData[key];
  for (const key of Object.keys(pictureIndex)) delete pictureIndex[key];
  snap.forEach(d => {
    const data = d.data() || {};
    const productType = d.ref.parent?.parent?.id || ''; // products/{productType}/inv/{variantId}
    const variety = String(data.variety || '').toUpperCase();
    const colour  = String((data.colour ?? data.color) || '').toUpperCase();
    const size    = String(data.size || '').toUpperCase();

    if (!productType || !variety || !colour || !size) return;

    // Inventory cache key = PRODUCT|VARIETY|COLOUR|SIZE
    const invKey = [productType, variety, colour, size].join('|');
    inventoryData[invKey] = {
      productType: productType.toUpperCase(),
      variety, colour, size,
      stockOnHand: Number(data.stockOnHand || 0),
      sold2024:    Number(data.sold2024 || 0),
      soldByYear:  { 2024: Number(data.sold2024 || 0), ...data.soldByYear },
      inventoryPath: d.ref.path,
      makeTarget:  Number(data.makeTarget || 0),
      discontinued: !!data.discontinued,
      createdAt: data.createdAt || null,
      lastUpdated: data.lastUpdated || null,
    };

    // Optional filename field on any size doc will register for that variety/colour
    if (data.pictureFile) {
      const idxKey = [productType, variety, colour].join('|');
      if (!pictureIndex[idxKey]) {
        pictureIndex[idxKey] = String(data.pictureFile);
      }
    }
  });

  document.dispatchEvent(new Event('inventory:loaded'));
  return inventoryData;
}

/**
 * Batch set the filename on every size doc under products/{productId}/inv/*
 * matching variety+colour and update the local pictureIndex immediately.
 */
export async function setPictureFilename(productId, variety, colour, pictureFile) {
  const product = String(productId).toUpperCase();
  const v = String(variety).toUpperCase();
  const c = String(colour).toUpperCase();
  const targetName = String(pictureFile);

  // infer sizes currently present in cache
  const sizes = Object.keys(inventoryData)
    .filter(k => k.startsWith(`${product}|${v}|${c}|`))
    .map(k => k.split('|')[3]);

  if (!sizes.length) throw new Error('No matching inventory docs for that product/variety/colour');

  const batch = writeBatch(db);
  sizes.forEach(sz => {
    const variantId = [enc(v), enc(c), enc(sz)].join('|');
    const ref = doc(db, `products/${product}/inv/${variantId}`);
    batch.set(ref, { pictureFile: targetName }, { merge: true });
  });
  await batch.commit();

  // update local index immediately
  const idxKey = [product, v, c].join('|');
  pictureIndex[idxKey] = targetName;
}

/* -------------------------------------------------------------------------- */
/* Importer                                                                   */
/* -------------------------------------------------------------------------- */

/**
 * Write inventory rows to /products/{productType}/inv/{variantId}
 * Accepts rows shaped as either:
 *   { productKey, stockOnHand, sold2024, makeTarget, difference, notes }
 *   { productType, variety, colour, size, ...same fields }
 * Includes validation for allowed characters in productType, variety, and colour.
 */
export async function importInventoryToFirestore(rows) {
  if (!Array.isArray(rows) || !rows.length) return { written: 0, errors: [] };

  const results = { written: 0, errors: [] };
  const CHUNK = 450;

  // allows letters, numbers, spaces, -, /, and '
  const validName = /^[A-Za-z0-9\s\-\/']+$/;

  // normalize helpers to satisfy rules
  const toUpperSafe = (s) => (s ?? '').toString().trim().toUpperCase();
  const normalizeSize = (s) => {
    const t = toUpperSafe(s).replace(/\s+/g, ' ').trim();
    if (['OS','ONESIZE','ONE-SIZE','ONE SIZE'].includes(t)) return 'ONE SIZE';
    if (['S','M','L','XL','XXL','3XL'].includes(t)) return t;
    if (t === 'XS') return 'S';
    if (t === '2XL') return 'XXL';
    return t; // may fail rules if not allowed (bubbled to errors[])
  };

  for (let i = 0; i < rows.length; i += CHUNK) {
    const batch = writeBatch(db);
    const slice = rows.slice(i, i + CHUNK);

    slice.forEach((row, idx) => {
      try {
        const key = norm(row.productKey);
        let productType, variety, colour, size;

        if (key) {
          [productType, variety, colour, size] = key.split('|').map(norm);
        } else {
          productType = norm(row.productType);
          variety     = norm(row.variety);
          colour      = norm(row.colour ?? row.color);
          size        = norm(row.size);
        }

        // Validation
        const p = toUpperSafe(productType);
        const v = toUpperSafe(variety);
        const c = toUpperSafe(colour);
        const s = normalizeSize(size);

        if (!p) throw new Error('Missing productType');
        if (!v) throw new Error('Missing variety');
        if (!c) throw new Error('Missing colour');
        if (!validName.test(p) || !validName.test(v) || !validName.test(c)) {
          throw new Error(`Invalid characters in productType/variety/colour. Only letters, numbers, spaces, -, /, and ' are allowed.`);
        }
        if (!s) throw new Error('Missing size');

        const variantId = [enc(v), enc(c), enc(s)].join('|');
        const ref = doc(db, `products/${p}/inv/${variantId}`);

        const stock = Number(row.stockOnHand ?? row.stockOnhand ?? row.stock ?? row.qty ?? 0) || 0;
        const make  = Number(row.makeTarget ?? row.target ?? 0) || 0;

        const payload = {
          stockOnHand: stock,
          sold2024:    Number(row.sold2024 ?? row.sold ?? 0) || 0,
          makeTarget:  make,
          notes:       row.notes ?? '',
          lastUpdated: serverTimestamp(),
          variety: v, colour: c, size: s,
        };

        batch.set(ref, payload, { merge: true });
      } catch (e) {
        results.errors.push({ index: i + idx, error: e.message, row });
      }
    });

    try {
      await batch.commit();
      results.written += slice.length - results.errors.filter(e => e.index >= i && e.index < i + CHUNK).length;
    } catch (e) {
      slice.forEach((row, off) => results.errors.push({ index: i + off, error: e.message }));
    }
  }

  await loadInventory();
  return results;
}

/* -------------------------------------------------------------------------- */
/* Historical orders by variant */
/* -------------------------------------------------------------------------- */

export async function loadHistory() {
  try {
    const snapshot = await getDocs(collection(db, 'product_history'));
    for (const key of Object.keys(historyData)) delete historyData[key];

    for (const record of snapshot.docs) {
      const data = record.data();
      const parts = [
        data['PRODUCT TYPE'] ?? data.productType,
        data.VARIETY ?? data.variety,
        data.COLOUR ?? data.colour,
        data.SIZE ?? data.size,
      ].map(norm);
      if (parts.every(Boolean)) historyData[parts.join('|').toLowerCase()] = data;
    }
  } catch (error) {
    console.warn('Could not load product history:', error);
  }
  return historyData;
}

/* -------------------------------------------------------------------------- */
/* Minimal init                                                               */
/* -------------------------------------------------------------------------- */

export async function initializeData() {
  await loadInventory();
  return true;
}
