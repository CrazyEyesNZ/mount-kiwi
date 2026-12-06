// js/order-model.js — Single-collection model (orders)
// Status: 'draft' | 'pending' | 'accepted' | 'processing' | 'completed' | 'shipped'

import { db } from './firebase-config.js';
import { prepareProductionSheet, productionStages } from './production-sheet.js?v=3.3.1';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  runTransaction,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';


const ORDERS = 'orders';
const ordersCol = collection(db, ORDERS);

/* ----------------------------- helpers ----------------------------- */

function withTSMerge(existingTS = {}) {
  return { ...existingTS };
}

function normalizeNewOrder(meta = {}, payload = {}) {
  return {
    status: 'draft',
    meta: {
      orderDate: meta.orderDate || new Date().toISOString(),
      shipDate: meta.shipDate || null,
      shipMethod: meta.shipMethod || null,
      name: meta.name || '',
    },
    // Can be object map or array; keep what you pass
    items: payload.items || {},
    total: payload.total || 0,
    history: payload.history || [],
    timestamps: { created: serverTimestamp() },
  };
}

/* ----------------------------- validation helpers ----------------------------- */

/**
 * Validate order ID
 */
function validateOrderId(id, functionName) {
  if (!id || typeof id !== 'string') {
    throw new Error(`${functionName}: Valid order ID is required`);
  }
}

/**
 * Validate order has items
 */
function validateHasItems(order, orderId) {
  if (!order.items || (Array.isArray(order.items) && order.items.length === 0) || 
      (typeof order.items === 'object' && Object.keys(order.items).length === 0)) {
    throw new Error(`Order ${orderId} has no items - cannot submit empty order`);
  }
}

/**
 * Validate order metadata
 */
function validateOrderMeta(meta, orderId) {
  if (!meta.name || meta.name.trim() === '') {
    throw new Error(`Order ${orderId} requires a name`);
  }
  if (!meta.shipDate) {
    throw new Error(`Order ${orderId} requires a ship date`);
  }
  // Validate ship date is in the future (optional but recommended)
  const shipDate = new Date(meta.shipDate);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  if (shipDate < today) {
    console.warn(`Warning: Order ${orderId} ship date is in the past`);
  }
}

/**
 * Validate shipment data
 */
function validateShipment(shipment, orderId) {
  if (!shipment.carrier || shipment.carrier.trim() === '') {
    throw new Error(`Order ${orderId}: Carrier is required for shipping`);
  }
  if (!shipment.trackingNumber || shipment.trackingNumber.trim() === '') {
    throw new Error(`Order ${orderId}: Tracking number is required for shipping`);
  }
}

/* -------------------------- create / update ------------------------- */

export async function createDraftOrder(meta = {}, payload = {}) {
  // Validate required fields
  if (!meta.name || meta.name.trim() === '') {
    throw new Error('createDraftOrder: Order name is required');
  }
  if (!meta.shipDate) {
    throw new Error('createDraftOrder: Ship date is required');
  }
  
  const data = normalizeNewOrder(meta, payload);
  const ref = await addDoc(ordersCol, data);
  return { id: ref.id };
}

export async function submitOrder(id) {
  // Validate ID
  validateOrderId(id, 'submitOrder');
  
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error(`Order ${id} not found`);
  
  const data = snap.data() || {};
  
  // Validate order can be submitted
  if (data.status !== 'draft') {
    throw new Error(`Cannot submit order ${id} - current status is ${data.status}, must be draft`);
  }
  
  // Validate has items
  validateHasItems(data, id);
  
  // Validate metadata
  validateOrderMeta(data.meta || {}, id);
  
  await updateDoc(ref, {
    status: 'pending',
    timestamps: { ...withTSMerge(data.timestamps), submitted: serverTimestamp() },
  });
}

// Back-compat alias used in some HTML files
export const submitDraftOrder = submitOrder;

export async function acceptOrder(id) {
  // Validate ID
  validateOrderId(id, 'acceptOrder');
  
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error(`Order ${id} not found`);
  
  const data = snap.data() || {};
  
  // Validate order can be accepted
  if (data.status !== 'pending') {
    throw new Error(`Cannot accept order ${id} - current status is ${data.status}, must be pending`);
  }
  
  const now = new Date();
  
  await updateDoc(ref, {
    status: 'accepted',
    timestamps: { ...withTSMerge(data.timestamps), accepted: serverTimestamp() },
    history: [...(data.history || []), { event: 'accepted', at: now }],
  });
}

export async function startProcessing(id) {
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Order not found');
  const data = snap.data() || {};
  await updateDoc(ref, {
    status: 'processing',
    timestamps: withTSMerge(data.timestamps),
  });
}

export async function completeOrder(id) {
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Order not found');
  const data = snap.data() || {};
  
  const now = new Date();
  
  await updateDoc(ref, {
    status: 'completed',
    timestamps: { ...withTSMerge(data.timestamps), completed: serverTimestamp() },
    history: [...(data.history || []), { event: 'completed', at: now }], // Use regular Date
  });
}

export async function markShipped(id, shipment = {}) {
  // Validate ID and shipment data
  validateOrderId(id, 'markShipped');
  validateShipment(shipment, id);
  
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error(`Order ${id} not found`);
  
  const data = snap.data() || {};
  
  // Validate order can be shipped
  if (data.status !== 'completed') {
    throw new Error(`Cannot ship order ${id} - current status is ${data.status}, must be completed`);
  }
  
  const shippedDate = shipment.shippedDate instanceof Date
    ? shipment.shippedDate
    : new Date(shipment.shippedDate || Date.now());
  
  await updateDoc(ref, {
    status: 'shipped',
    'meta.carrier': shipment.carrier,
    'meta.trackingNumber': shipment.trackingNumber, // Store tracking number
    timestamps: { ...withTSMerge(data.timestamps), shipped: shippedDate },
    history: [
      ...(data.history || []),
      { event: 'shipped', at: shippedDate, carrier: shipment.carrier },
    ],
  });
}

/** Delete a draft/pending order (used by overlay “Delete”). */
export async function deletePendingOrder(id) {
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const data = snap.data() || {};
  if (data.status === 'draft' || data.status === 'pending') {
    await deleteDoc(ref);
  } else {
    throw new Error(`Cannot delete order with status ${data.status}`);
  }
}

/* ----------------------------- queries ----------------------------- */

export async function fetchAllOrders() {
  const snap = await getDocs(ordersCol);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export function subscribeAllOrders(callback, onError) {
  return onSnapshot(ordersCol, snapshot => callback(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))), onError);
}

// DRAFT only (used by some UIs)
export function subscribeDraftOrders(callback) {
  const qy = query(ordersCol, where('status', '==', 'draft'), orderBy('meta.shipDate', 'asc'));
  return onSnapshot(qy, s => callback(s.docs.map(d => ({ id: d.id, ...d.data() }))));
}

// PENDING only (packaging.html expects this name)
export function subscribePendingOrders(callback) {
  const qy = query(ordersCol, where('status', '==', 'pending'), orderBy('meta.shipDate', 'asc'));
  return onSnapshot(qy, s => callback(s.docs.map(d => ({ id: d.id, ...d.data() }))));
}

// Replace the three subscribe functions with these "no-index" versions.
// They query without orderBy (no composite index needed) and then sort in JS.

export function subscribeDraftAndPendingOrders(callback) {
  const qy = query(ordersCol, where('status', 'in', ['draft', 'pending']));
  return onSnapshot(qy, s => {
    const list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    list.sort((a,b) => new Date(a?.meta?.shipDate||0) - new Date(b?.meta?.shipDate||0));
    callback(list);
  });
}

export function subscribeAcceptedOrders(callback) {
  const qy = query(ordersCol, where('status', 'in', ['accepted', 'processing']));
  return onSnapshot(qy, s => {
    const list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    list.sort((a,b) => new Date(a?.meta?.shipDate||0) - new Date(b?.meta?.shipDate||0));
    callback(list);
  });
}

export function subscribePackagingOrders(callback) {
  const orders = query(ordersCol, where('status', 'in', ['accepted', 'processing', 'completed']));
  return onSnapshot(orders, snapshot => {
    const list = snapshot.docs.map(record => ({ id: record.id, ...record.data() }));
    callback(list.filter(order => order.status !== 'completed' || order.packagingStatus === 'packed'));
  });
}

export function subscribeProgressOrders(callback, onError) {
  const source = query(ordersCol, where('status', 'in', ['accepted', 'processing', 'completed', 'shipped']));
  return onSnapshot(source, snapshot => {
    const orders = snapshot.docs.map(record => ({ ...record.data(), id: record.id }));
    callback(orders.filter(order => ['accepted', 'processing'].includes(order.status) || order.timestamps?.accepted));
  }, onError);
}

export function subscribeCompletedOrders(callback, onError) {
  const qy = query(ordersCol, where('status', 'in', ['completed', 'shipped']));
  return onSnapshot(qy, s => {
    const list = s.docs.map(d => ({ id: d.id, ...d.data() }));
    // If completed timestamp missing, push to end
    list.sort((a,b) => new Date(b?.timestamps?.completed||0) - new Date(a?.timestamps?.completed||0));
    callback(list);
  }, onError);
}


// Update a draft or pending order's items/total (compat for old API)
export async function updatePendingOrder(orderId, patch = {}) {
  const ref = doc(db, ORDERS, orderId);

  const update = {};

  // top-level fields we allow
  if ('items' in patch) update.items = patch.items;
  if ('total' in patch) update.total = patch.total;
  if ('status' in patch) update.status = patch.status;

  // ✅ merge ANY provided meta key (this is what lets orderColorClass persist)
  if (patch.meta && typeof patch.meta === 'object') {
    for (const [k, v] of Object.entries(patch.meta)) {
      update[`meta.${k}`] = v; // e.g. meta.orderColorClass
    }
  }

  update['timestamps.updated'] = serverTimestamp();

  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Order not found.');
    if (!['draft', 'pending'].includes(snapshot.data().status)) {
      throw new Error('This order is locked because it has been accepted.');
    }
    transaction.update(ref, update);
  });
}

export async function saveProductionSheet(orderId, revision, entries, publish, annotationGrid) {
  const ref = doc(db, ORDERS, orderId);
  return runTransaction(db, async transaction => {
    const snapshot = await transaction.get(ref);
    if (!snapshot.exists()) throw new Error('Order not found.');
    const order = snapshot.data();
    if (!['accepted', 'processing'].includes(order.status)) {
      throw new Error('This worksheet is only editable while the order is in production.');
    }
    if ((order.productionSheet?.revision || 0) !== revision) {
      throw new Error('Another worksheet save was made. Copy your unsaved notes before reloading.');
    }

    const nextRevision = revision + 1;
    const { lines, report } = prepareProductionSheet(order.items, entries);
    const update = { productionSheet: { revision: nextRevision, lines, updatedAt: serverTimestamp() } };
    if (annotationGrid) update.productionSheet.annotationGrid = annotationGrid;
    if (publish) update.productionProgress = { ...report, publishedAt: serverTimestamp() };
    transaction.update(ref, update);

    const payments = [];
    const previousLines = new Map((order.productionSheet?.lines || []).map(line => [line.key, line]));
    for (const line of lines) {
      const previous = previousLines.get(line.key);
      const [product, variety, colour, size] = JSON.parse(line.key);
      const item = [variety || product, colour, size].filter(Boolean).join(' / ');
      for (const { key, label } of productionStages) {
        const alreadyPaid = new Set((previous?.stages?.[key] || [])
          .filter(task => task.paid).map(task => task.person.toLowerCase()));
        for (const task of line.stages[key]) {
          const person = task.person.toLowerCase();
          if (!task.paid || alreadyPaid.has(person)) continue;
          alreadyPaid.add(person);
          payments.push({ staffMember: task.person, stage: label, item });
        }
      }
    }
    return { revision: nextRevision, payments };
  });
}


/* --------------------------- generic helpers --------------------------- */

export async function getOrder(id) {
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}

export async function saveOrder(id, partial) {
  const ref = doc(db, ORDERS, id);
  await setDoc(ref, partial, { merge: true });
}

/**
 * Update progress for a product inside an order.
 * Works whether `items` is an array (preferred) or an object map.
 */
export async function updateProgress(orderId, productKeyOrId, updates = {}, note = '') {
  const ref = doc(db, ORDERS, orderId);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Order not found');
  const order = snap.data();

  const applyToItem = (item) => {
    item.completed = { ...(item.completed || {}), ...(updates.completed || {}) };
    item.adjustments = { ...(item.adjustments || {}), ...(updates.adjustments || {}) };
    return item;
  };

  if (Array.isArray(order.items)) {
    const idx =
      order.items.findIndex(i => i.id === productKeyOrId || i.name === productKeyOrId);
    if (idx === -1) throw new Error('Product not found in order');
    order.items[idx] = applyToItem({ ...order.items[idx] });
  } else if (order.items && typeof order.items === 'object') {
    const sizes = order.items[productKeyOrId] || {};
    order.items[productKeyOrId] = {
      ...(order.items[productKeyOrId] || {}),
      ...sizes,
      ...((updates.completed || {})), // simple merge for object form
    };
  }

  order.history = [
    ...(order.history || []),
    { event: 'update', at: new Date(), product: productKeyOrId, updates, note }, // Use regular Date
  ];
  order.timestamps = { ...(order.timestamps || {}), updated: new Date() }; // Use regular Date

  await setDoc(ref, order);
}
/**
 * Update packaging status for an order
 * @param {string} id - Order ID
 * @param {string} status - New packaging status ('pending', 'processing', 'packed', 'hold')
 */
export async function updatePackagingStatus(id, status) {
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Order not found');
  const data = snap.data() || {};
  
  await updateDoc(ref, {
    packagingStatus: status,
    timestamps: {
      ...withTSMerge(data.timestamps),
      packagingUpdated: serverTimestamp()
    },
    history: [
      ...(data.history || []),
      { event: 'packaging_status_change', at: new Date(), status }
    ]
  });
}

/**
 * Mark an order as packed (ready for shipping)
 * @param {string} id - Order ID
 */
export async function markAsPacked(id) {
  const ref = doc(db, ORDERS, id);
  const snap = await getDoc(ref);
  if (!snap.exists()) throw new Error('Order not found');
  const data = snap.data() || {};
  
  await updateDoc(ref, {
    packagingStatus: 'packed',
    status: 'completed', // Move to completed so it appears in shipping
    timestamps: {
      ...withTSMerge(data.timestamps),
      packed: serverTimestamp(),
      completed: serverTimestamp()
    },
    history: [
      ...(data.history || []),
      { event: 'packed', at: new Date() },
      { event: 'completed', at: new Date() }
    ]
  });
}