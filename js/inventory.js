// js/inventory.js
// Centralized writers for Inventory data stored at:
//   products/{productId}/inv/{variantKey},  variantKey = "VARIETY|COLOUR|SIZE"

import { db } from './firebase-config.js';
import {
  doc, setDoc, updateDoc, deleteDoc, getDocs, collection,
  collectionGroup, writeBatch, serverTimestamp, increment, arrayUnion
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { Logger } from './logging-service.js';

const norm = s => (s ?? '').toString().trim();

export function variantKeyOf(variety, colour, size) {
  return [variety, colour, size].map(norm).join('|');
}
export function productKeyOf(productType, variety, colour, size) {
  return [productType, variety, colour, size].map(norm).join('|');
}
export function parseProductKey(productKey) {
  const [productType, variety, colour, size] = (productKey || '').split('|').map(norm);
  return { productType, variety, colour, size };
}
export function invDocRef(productType, variantKey) {
  return doc(db, `products/${norm(productType)}/inv/${norm(variantKey)}`);
}

// js/inventory.js
export async function setSoldForYear(productKey, year, value, inventoryPath) {
  const { productType, variety, colour, size } = parseProductKey(productKey);
  const ref = inventoryPath ? doc(db, inventoryPath) : invDocRef(productType, variantKeyOf(variety, colour, size));

  const y = String(year);
  const v = Number(value) || 0;

  // Write to the new structure
  const payload = {
    [`soldByYear.${y}`]: v,
    lineHistory: arrayUnion({ at: new Date(), text: `Sold ${y} set to ${v}` }),
    lastUpdated: serverTimestamp()
  };

  // Optional backwards compatibility (keep your existing sold2024 alive)
  if (Number(year) === 2024) {
    payload.sold2024 = v;
  }

  await updateDoc(ref, payload);
  try { Logger.system('inventory_set_sold_year', { productKey, year, value: v }); } catch {}
}

/* ---------------- Upserts ---------------- */
export async function upsertInventoryRecord(record) {
  const { productType, variety, colour, size } = record.productKey
    ? parseProductKey(record.productKey)
    : {
        productType: norm(record.productType),
        variety: norm(record.variety),
        colour: norm(record.colour ?? record.colour),
        size: norm(record.size)
      };
  if (!productType || !variety || !colour || !size) throw new Error('Missing productType/variety/colour/size');

  const variantKey = variantKeyOf(variety, colour, size);
  const ref = invDocRef(productType, variantKey);

  const payload = {
    stockOnHand: Number(record.stockOnHand ?? record.stock ?? record.qty ?? 0) || 0,
    sold2024:    Number(record.sold2024 ?? record.sold ?? 0) || 0,
    makeTarget:  Number(record.makeTarget ?? record.target ?? 0) || 0,
    difference:  Number(
                   record.difference ??
                   ((Number(record.makeTarget || 0) - Number(record.stockOnHand ?? record.stock ?? record.qty ?? 0)))
                 ) || 0,
    notes:       record.notes ?? '',
    lastUpdated: serverTimestamp(),
    variety, colour, size
  };

  await setDoc(ref, payload, { merge: true });
  try { Logger.system('inventory_upsert', { productType, variantKey }); } catch {}
  return { productType, variantKey };
}

export async function upsertInventoryMany(records) {
  if (!Array.isArray(records) || !records.length) return { written: 0, errors: [] };
  const errors = [];
  let written = 0;
  const CHUNK = 450;

  for (let i = 0; i < records.length; i += CHUNK) {
    const batch = writeBatch(db);
    const slice = records.slice(i, i + CHUNK);

    slice.forEach((record, idx) => {
      try {
        const { productType, variety, colour, size } = record.productKey
          ? parseProductKey(record.productKey)
          : {
              productType: norm(record.productType),
              variety: norm(record.variety),
              colour: norm(record.colour ?? record.colour),
              size: norm(record.size)
            };
        if (!productType || !variety || !colour || !size) throw new Error('Missing productType/variety/colour/size');

        const variantKey = variantKeyOf(variety, colour, size);
        const ref = invDocRef(productType, variantKey);
        const payload = {
          stockOnHand: Number(record.stockOnHand ?? record.stock ?? record.qty ?? 0) || 0,
          sold2024:    Number(record.sold2024 ?? record.sold ?? 0) || 0,
          makeTarget:  Number(record.makeTarget ?? record.target ?? 0) || 0,
          difference:  Number(
                         record.difference ??
                         ((Number(record.makeTarget || 0) - Number(record.stockOnHand ?? record.stock ?? record.qty ?? 0)))
                       ) || 0,
          notes:       record.notes ?? '',
          lastUpdated: serverTimestamp(),
          variety, colour, size
        };
        batch.set(ref, payload, { merge: true });
      } catch (e) {
        errors.push({ index: i + idx, error: e.message, row: record });
      }
    });

    await batch.commit();
    written += slice.length - errors.filter(e => e.index >= i && e.index < i + CHUNK).length;
  }

  try { Logger.system('inventory_batch_upsert', { requested: records.length, written, errors: errors.length }); } catch {}
  return { written, errors };
}

/* -------------- Atomic helpers -------------- */
export async function adjustStock(productKey, delta) {
  const { productType, variety, colour, size } = parseProductKey(productKey);
  if (!productType || !variety || !colour || !size) throw new Error('Invalid productKey');
  const ref = invDocRef(productType, variantKeyOf(variety, colour, size));
  await updateDoc(ref, { stockOnHand: increment(Number(delta) || 0), lastUpdated: serverTimestamp(),
    lineHistory: arrayUnion({ at: new Date(), text: 'Stock adjusted by ' + (Number(delta) || 0) }) });
  try { Logger.system('inventory_adjust_stock', { productKey, delta }); } catch {}
}

export async function setStock(productKey, value, inventoryPath) {
  const { productType, variety, colour, size } = parseProductKey(productKey);
  const ref = inventoryPath ? doc(db, inventoryPath) : invDocRef(productType, variantKeyOf(variety, colour, size));
  await updateDoc(ref, { stockOnHand: Number(value) || 0, lastUpdated: serverTimestamp(),
    lineHistory: arrayUnion({ at: new Date(), text: 'Stock set to ' + (Number(value) || 0) }) });
  try { Logger.system('inventory_set_stock', { productKey, value }); } catch {}
}
export async function setMakeTarget(productKey, value, inventoryPath) {
  const { productType, variety, colour, size } = parseProductKey(productKey);
  const ref = inventoryPath ? doc(db, inventoryPath) : invDocRef(productType, variantKeyOf(variety, colour, size));
  await updateDoc(ref, { makeTarget: Number(value) || 0, lastUpdated: serverTimestamp(),
    lineHistory: arrayUnion({ at: new Date(), text: 'Make target set to ' + (Number(value) || 0) }) });
  try { Logger.system('inventory_set_target', { productKey, value }); } catch {}
}
export async function setNotes(productKey, text) {
  const { productType, variety, colour, size } = parseProductKey(productKey);
  const ref = invDocRef(productType, variantKeyOf(variety, colour, size));
  await updateDoc(ref, { notes: text ?? '', lastUpdated: serverTimestamp(),
    lineHistory: arrayUnion({ at: new Date(), text: text ? 'Notes updated' : 'Notes cleared' }) });
  try { Logger.system('inventory_set_notes', { productKey }); } catch {}
}

/* ---------------- Deletes ---------------- */
export async function deleteInventoryRecord(productKey) {
  const { productType, variety, colour, size } = parseProductKey(productKey);
  if (!productType || !variety || !colour || !size) throw new Error('Invalid productKey');
  const ref = invDocRef(productType, variantKeyOf(variety, colour, size));
  await deleteDoc(ref);
  try { Logger.system('inventory_delete', { productKey }); } catch {}
}

/* ---------------- Migration (one-time) ---------------- */
export async function migrateFlatInventoryCollection() {
  const src = await getDocs(collection(db, 'inventory'));
  if (src.empty) {
    console.warn('No docs found in flat "inventory" collection.');
    return { moved: 0 };
  }
  let moved = 0;
  const CHUNK = 450;
  const docs = src.docs;

  for (let i = 0; i < docs.length; i += CHUNK) {
    const batch = writeBatch(db);
    const slice = docs.slice(i, i + CHUNK);

    slice.forEach(docSnap => {
      const d = docSnap.data() || {};
      const productKey = (d.productKey || '').toString();
      const { productType, variety, colour, size } = productKey
        ? parseProductKey(productKey)
        : {
            productType: norm(d.productType),
            variety: norm(d.variety),
            colour: norm(d.colour ?? d.colour),
            size: norm(d.size)
          };
      if (!productType || !variety || !colour || !size) return;

      const variantKey = variantKeyOf(variety, colour, size);
      const ref = invDocRef(productType, variantKey);
      const payload = {
        stockOnHand: Number(d.stockOnHand ?? d.stock ?? 0) || 0,
        sold2024:    Number(d.sold2024 ?? d.sold ?? 0) || 0,
        makeTarget:  Number(d.makeTarget ?? d.target ?? 0) || 0,
        difference:  Number(d.difference ?? ((Number(d.makeTarget || 0) - Number(d.stockOnHand || 0)))) || 0,
        notes:       d.notes ?? '',
        lastUpdated: d.lastUpdated ?? serverTimestamp(),
        variety, colour, size
      };
      batch.set(ref, payload, { merge: true });
    });

    await batch.commit();
    moved += slice.length;
  }
  try { Logger.system('inventory_migrate_flat_to_subcollections', { moved }); } catch {}
  return { moved };
}

/* ---------------- Debug (optional) ---------------- */
export async function fetchAllInventory() {
  const snap = await getDocs(collectionGroup(db, 'inv'));
  return snap.docs.map(d => ({ id: d.id, productId: d.ref.parent.parent.id, ...d.data() }));
}
