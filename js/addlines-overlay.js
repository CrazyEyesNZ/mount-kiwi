// js/addlines-overlay.js
// Overlay logic for adding/editing/deleting inventory lines with
// autocase, validation and duplicate protection.
// Includes: size picker + Level-1 colour picker (colours.json)

import { db } from './firebase-config.js';
import { Logger } from './logging-service.js';
import {
  doc, setDoc, getDoc, deleteDoc, runTransaction, updateDoc, serverTimestamp, writeBatch, arrayUnion
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

/* ------------------------------ helpers ---------------------------------- */
const norm = s => (s ?? '').toString().trim();
const up   = s => norm(s).toUpperCase();
const enc  = s => encodeURIComponent(norm(s));

const mkKey = (productType, variety, colour, size) =>
  [productType, variety, colour, size].map(norm).join('|');

const mkVariantId = (variety, colour, size) =>
  [enc(variety), enc(colour), enc(size)].join('|');

function formatSizeLabel(size) {
  if (!size) return '';
  const s = String(size).trim().toUpperCase();
  if (s === 'ONE SIZE') return 'One Size';
  return s;
}

function getSizesAttr(inputEl) {
  if (!inputEl) return '';
  return inputEl.getAttribute('data-sizes') || '';
}

function setSizesAttr(inputEl, jsonString) {
  if (!inputEl) return;
  inputEl.setAttribute('data-sizes', jsonString);
}

function clearSizesAttr(inputEl) {
  if (!inputEl) return;
  inputEl.removeAttribute('data-sizes');
}

function parseSizeListFromField() {
  const e = els();

  // Prefer canonical list saved by the picker
  try {
    const raw = getSizesAttr(e.size);
    if (raw) {
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        return arr.map(up).filter(Boolean);
      }
    }
  } catch {
    // If data-sizes is present but corrupted, treat it as absent and continue
  }

  // Fallback: split the visible string "S, M, L"
  const rawText = up(e.size?.value || '');
  if (!rawText) return [];
  return rawText
    .split(',')
    .map(s => up(s))
    .map(s => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function writeSingleSizeToField(size) {
  const e = els();
  const s = up(size);
  e.size.value = formatSizeLabel(s);
  setSizesAttr(e.size, JSON.stringify([s]));
}

/* ------------------------------ elements --------------------------------- */
function els() {
  return {
    overlay:      document.getElementById('addLinesOverlay'),
    title:        document.getElementById('overlayTitle'),
    saveBtn:      document.getElementById('overlaySaveBtn'),
    deleteBtn:    document.getElementById('overlayDeleteBtn'),
    discBtn:      document.getElementById('overlayDiscontinueBtn'),
    discColourBtn: document.getElementById('overlayDiscontinueColourBtn'),
    cancelBtn:    document.getElementById('overlayCancelBtn'),

    productType:  document.getElementById('overlayProductType'),
    variety:      document.getElementById('overlayVariety'),
    colour:       document.getElementById('overlayColour'),
    size:         document.getElementById('overlaySize'),
    stock:        document.getElementById('overlayStock'),
    make:         document.getElementById('overlayMake'),

    // Size picker
    sizePickerOverlay: document.getElementById('sizePickerOverlay'),
    sizePickerSubmit:  document.getElementById('sizePickerSubmit'),
    sizePickerCancel:  document.getElementById('sizePickerCancel'),

    // Colour picker
    colourPickerOverlay:  document.getElementById('colourPickerOverlay'),
    colourGrid:           document.getElementById('colourGrid'),
    colourPickerSubmit:   document.getElementById('colourPickerSubmit'),
    colourPickerCancel:   document.getElementById('colourPickerCancel'),
    colourPickerCloseBtn: document.getElementById('colourPickerCloseBtn'),
  };
}

/* ------------------------------ validation UI ---------------------------- */
function setInvalid(input, msg) {
  if (!input) return;
  input.dataset.error = msg || '';
  input.style.borderColor = msg ? '#e03131' : '';
  input.title = msg || '';
}
function clearErrors() {
  const e = els();
  [e.productType, e.variety, e.colour, e.size].forEach(i => i && setInvalid(i, ''));
}
function busy(on) {
  const e = els();
  [e.saveBtn, e.deleteBtn, e.discBtn, e.discColourBtn, e.cancelBtn].forEach(b => b && (b.disabled = !!on));
  if (e.saveBtn) {
    e.saveBtn.textContent = on ? 'Saving…' : (e.overlay?.dataset?.mode === 'edit' ? 'Save Changes' : 'Add Line');
  }
}

/* ------------------------------ read/normalise --------------------------- */
function readFormUpper() {
  const e = els();
  return {
    productType: up(e.productType.value),
    variety:     up(e.variety.value),
    colour:      up(e.colour.value),
    // NOTE: size can be multi in ADD mode; validateForm handles that.
    size:        up(e.size.value),
    stockOnHand: Number(e.stock.value || 0) || 0,
    makeTarget:  Number(e.make.value || 0) || 0,
  };
}

/* ------------------------------ validators --------------------------------*/
function validateForm(form, mode, oldKey) {
  clearErrors();
  const e = els();
  let ok = true;

  if (!form.productType) { setInvalid(e.productType, 'Required'); ok = false; }
  if (!form.variety)     { setInvalid(e.variety, 'Required'); ok = false; }
  if (!form.colour)      { setInvalid(e.colour, 'Required'); ok = false; }

  // Size validation differs by mode:
  // - add: allow multiple sizes (from data-sizes / comma list)
  // - edit: require one size
  const sizes = parseSizeListFromField();

  if (!sizes.length) {
    setInvalid(e.size, 'Required');
    ok = false;
  } else if (mode === 'edit' && sizes.length !== 1) {
    setInvalid(e.size, 'Edit requires a single size');
    ok = false;
  } else if (sizes.some(size => /[|\r\n]/.test(size))) {
    setInvalid(e.size, 'Size cannot contain a vertical bar or line break');
    ok = false;
  }
  if (/[\/|]/.test(form.productType)) {
    setInvalid(e.productType, 'Product type cannot contain a slash or vertical bar');
    ok = false;
  }
  for (const [field, value] of [[e.variety, form.variety], [e.colour, form.colour]]) {
    if (value.includes('|')) {
      setInvalid(field, 'Cannot contain a vertical bar');
      ok = false;
    }
  }

  // Key logic only applies to edit mode (single size)
  const newKey = (mode === 'edit' && sizes.length === 1)
    ? mkKey(form.productType, form.variety, form.colour, sizes[0])
    : null;

  const keyChanged = mode === 'edit' && oldKey && newKey && oldKey !== newKey;

  return { ok, sizes: [...new Set(sizes)], newKey, keyChanged };
}

/* ------------------------------ wire autocase ---------------------------- */
function attachAutocase() {
  const e = els();
  [e.productType, e.variety, e.colour].forEach(inp => {
    if (!inp) return;

    inp.addEventListener('input', () => {
      const s = inp.selectionStart;
      const v = inp.value;
      const upv = v.toUpperCase();
      if (v !== upv) {
        inp.value = upv;
        try { inp.setSelectionRange(s, s); } catch {}
      }
      setInvalid(inp, '');
    });

    inp.addEventListener('blur', () => {
      inp.value = up(inp.value);
    });
  });
}

/* ------------------------------ open overlay APIs ------------------------ */
let suggestions = [];
let productIds = new Map();

function updateSuggestions(e) {
  const product = up(e.productType.value);
  const variety = up(e.variety.value);
  const colour = up(e.colour.value);
  const byProduct = suggestions.filter(row => up(row.productType) === product);
  const byVariety = (byProduct.length ? byProduct : suggestions).filter(row => up(row.variety) === variety);
  const byColour = (byVariety.length ? byVariety : byProduct).filter(row => up(row.colour) === colour);
  const values = {
    ProductType: [...productIds.keys(), ...suggestions.map(row => row.productType)],
    Variety: (byProduct.length ? byProduct : suggestions).map(row => row.variety),
    Colour: (byVariety.length ? byVariety : byProduct.length ? byProduct : suggestions).map(row => row.colour),
    Size: (byColour.length ? byColour : byVariety.length ? byVariety : byProduct.length ? byProduct : suggestions).map(row => row.size),
  };
  for (const [field, entries] of Object.entries(values)) {
    const options = [...new Set(entries.map(up).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    document.getElementById('suggest' + field).replaceChildren(...options.map(value => new Option(value, value)));
  }
}

function setAddControls(e, adding) {
  document.getElementById('overlayPickSize').hidden = !adding;
  document.getElementById('overlayPickColour').hidden = !adding;
  e.colour.readOnly = !adding;
  e.size.readOnly = !adding;
  for (const [field, name] of [[e.productType, 'ProductType'], [e.variety, 'Variety'],
    [e.colour, 'Colour'], [e.size, 'Size']]) {
    if (adding) field.setAttribute('list', 'suggest' + name);
    else field.removeAttribute('list');
  }
}

window.openAddVariantModal = function openAddVariantModal(rows = [], catalog = []) {
  const e = els();

  e.title.textContent = 'Add Inventory Line';
  e.saveBtn.textContent = 'Add Line';

  e.productType.value = '';
  e.variety.value = '';
  e.colour.value = '';
  e.size.value = '';
  clearSizesAttr(e.size); // IMPORTANT: ensure data-sizes is truly absent

  suggestions = rows;
  productIds = new Map();
  for (const row of rows) {
    const [, id] = (row.inventoryPath || '').split('/');
    if (id && !productIds.has(up(row.productType))) productIds.set(up(row.productType), id);
  }
  for (const product of catalog) {
    if (!productIds.has(up(product.id))) productIds.set(up(product.id), product.id);
  }
  setAddControls(e, true);
  updateSuggestions(e);
  e.stock.value = '';
  e.make.value = '';
  clearErrors();

  e.overlay.dataset.mode = 'add';
  delete e.overlay.dataset.productKey;
  delete e.overlay.dataset.inventoryPath;

  e.deleteBtn.style.display = 'none';
  e.discBtn.style.display = 'none';
  e.discColourBtn.hidden = true;
  document.getElementById('overlayHistory').hidden = true;

  e.overlay.classList.add('show');
};

let editedLine;
let colourLines = [];

window.editInventoryItem = function(row, rows = [row]) {
  editedLine = row;
  colourLines = rows.filter(candidate => ['productType', 'variety', 'colour']
    .every(field => up(candidate[field]) === up(row[field])));
  const { productType, variety, colour, size, stockOnHand, makeTarget, inventoryPath } = row;
  const e = els();
  if (!e.overlay) return;

  e.productType.value = productType || '';
  e.variety.value     = variety || '';
  e.colour.value      = colour || '';
  // ensure edit mode always has a single size in field + data-sizes
  writeSingleSizeToField(size || '');

  setAddControls(e, false);
  e.stock.value       = stockOnHand || 0;
  e.make.value        = makeTarget || 0;

  e.overlay.dataset.mode = 'edit';
  e.overlay.dataset.inventoryPath = inventoryPath || '';
  e.overlay.dataset.productKey = mkKey(productType, variety, colour, size);

  e.title.textContent = 'Edit Inventory Line';
  e.saveBtn.textContent = 'Save Changes';
  e.deleteBtn.style.display = 'inline-block';
  e.discBtn.style.display = row.discontinued ? 'none' : 'inline-block';
  e.discColourBtn.hidden = !colourLines.some(line => !line.discontinued && line !== row);
  const history = document.getElementById('overlayHistory');
  history.open = false;
  history.hidden = false;
  document.getElementById('overlayHistoryEntries').replaceChildren();
  document.getElementById('overlayHistoryStatus').textContent = '';

  clearErrors();
  e.overlay.classList.add('show');
};

function currentInventoryRef(overlay) {
  if (overlay.dataset.inventoryPath) return doc(db, overlay.dataset.inventoryPath);
  const [productType, variety, colour, size] = overlay.dataset.productKey.split('|').map(norm);
  return doc(db, 'products/' + productType + '/inv/' + mkVariantId(variety, colour, size));
}

/* ------------------------------ save (add/edit) --------------------------- */
async function upsertLine() {
  const e = els();
  const mode = e.overlay.dataset.mode || 'add';
  const oldKey = e.overlay.dataset.productKey || null;

  const form = readFormUpper();
  const { ok, sizes, newKey, keyChanged } = validateForm(form, mode, oldKey);
  if (!ok) return;

  busy(true);
  try {
    // ADD MODE: create one inventory doc per selected size
    if (mode === 'add') {
      const productId = productIds.get(form.productType) || form.productType;
      // Duplicate guard: check all targets first
      const dupes = [];
      for (const sz of sizes) {
        const vid = mkVariantId(form.variety, form.colour, sz);
        const ref = doc(db, `products/${productId}/inv/${vid}`);
        const snap = await getDoc(ref);
        if (snap.exists()) dupes.push(sz);
      }
      if (dupes.length) {
        setInvalid(e.size, `Already exists: ${dupes.join(', ')}`);
        alert(`Some selected sizes already exist for this Product/Variety/Colour: ${dupes.join(', ')}`);
        return;
      }

      // Write all
      for (const sz of sizes) {
        const vid = mkVariantId(form.variety, form.colour, sz);
        const ref = doc(db, `products/${productId}/inv/${vid}`);

        const payload = {
          variety: form.variety,
          colour:  form.colour,
          size:    sz,
          stockOnHand: form.stockOnHand,
          makeTarget:  form.makeTarget,
          createdAt: serverTimestamp(),
          lineHistory: [{ at: new Date(), text: 'Line created · Stock ' + form.stockOnHand + ' · Make target ' + form.makeTarget }],
          lastUpdated: serverTimestamp(),
        };

        await setDoc(ref, payload, { merge: true });

        const createdKey = mkKey(form.productType, form.variety, form.colour, sz);
        Logger.system('inventory_line_created', {
          productKey: createdKey, stock: form.stockOnHand, makeTarget: form.makeTarget,
        });
        document.dispatchEvent(new CustomEvent('inventory:upserted', {
          detail: {
            oldKey: null,
            newKey: createdKey,
            record: {
              productType: form.productType,
              variety: form.variety,
              colour: form.colour,
              size: sz,
              stockOnHand: form.stockOnHand,
              inventoryPath: ref.path,
              makeTarget: form.makeTarget,
            }
          }
        }));
      }

      e.overlay.classList.remove('show');
      return;
    }

    const singleSize = sizes[0];
    const oldRef = currentInventoryRef(e.overlay);
    const newRef = keyChanged
      ? doc(db, 'products/' + form.productType + '/inv/' + mkVariantId(form.variety, form.colour, singleSize))
      : oldRef;
    const payload = {
      variety: form.variety,
      colour: form.colour,
      size: singleSize,
      stockOnHand: form.stockOnHand,
      makeTarget: form.makeTarget,
      lastUpdated: serverTimestamp(),
    };

    const changes = [];
    for (const [label, oldValue, newValue] of [
      ['Product', editedLine?.productType, form.productType], ['Variety', editedLine?.variety, form.variety],
      ['Colour', editedLine?.colour, form.colour], ['Size', editedLine?.size, singleSize],
      ['Stock', editedLine?.stockOnHand, form.stockOnHand], ['Make target', editedLine?.makeTarget, form.makeTarget],
    ]) {
      if (oldValue !== newValue) changes.push(label + ': ' + oldValue + ' → ' + newValue);
    }
    const activity = { at: new Date(), text: changes.join('; ') };

    if (oldRef.path !== newRef.path) {
      const renamed = await runTransaction(db, async transaction => {
        const oldRecord = await transaction.get(oldRef);
        const target = await transaction.get(newRef);
        if (target.exists()) return false;
        if (!oldRecord.exists()) throw new Error('The original inventory line no longer exists.');

        const existing = oldRecord.data();
        const moved = { ...existing, ...payload };
        if (changes.length) moved.lineHistory = [...(existing.lineHistory || []), activity];
        transaction.set(newRef, moved);
        transaction.delete(oldRef);
        return true;
      });
      if (!renamed) {
        setInvalid(e.variety, 'Variant exists');
        alert('This Product/Variety/Colour/Size already exists.');
        return;
      }
    } else {
      if (changes.length) payload.lineHistory = arrayUnion(activity);
      await updateDoc(oldRef, payload);
    }

    if (changes.length) {
      Logger.system('inventory_line_edited', { productKey: newKey, previousKey: keyChanged ? oldKey : null, changes });
    }
    document.dispatchEvent(new CustomEvent('inventory:upserted', {
      detail: {
        oldKey,
        newKey,
        record: {
          productType: form.productType,
          variety: form.variety,
          colour: form.colour,
          size: singleSize,
          stockOnHand: form.stockOnHand,
          makeTarget: form.makeTarget,
          inventoryPath: newRef.path,
        },
      },
    }));
    e.overlay.classList.remove('show');
  } catch (err) {
    console.error('Save failed:', err);
    alert('Save failed. See console for details.');
  } finally {
    busy(false);
  }
}

/* ------------------------------ delete ------------------------------------ */
async function deleteLine() {
  const e = els();
  const key = e.overlay.dataset.productKey;
  if (!key) { alert('Nothing to delete.'); return; }
  if (!confirm('Delete this inventory line? This cannot be undone.')) return;

  busy(true);
  try {
    await deleteDoc(currentInventoryRef(e.overlay));
    Logger.system('inventory_line_deleted', {
      productKey: key, stock: editedLine.stockOnHand, makeTarget: editedLine.makeTarget, discontinued: !!editedLine.discontinued,
    });

    document.dispatchEvent(new CustomEvent('inventory:deleted', { detail: { productKey: key } }));
    e.overlay.classList.remove('show');
  } catch (err) {
    console.error('Delete failed:', err);
    alert('Delete failed. See console for details.');
  } finally {
    busy(false);
  }
}

/* ------------------------------ discontinue ------------------------------- */
async function discontinueLines(wholeColour) {
  const e = els();
  const lines = (wholeColour ? colourLines : [editedLine]).filter(line => line && !line.discontinued);
  if (!lines.length || !confirm(wholeColour
    ? 'Discontinue ' + editedLine.colour + ' for all ' + lines.length + ' active size lines? Stock will stay in Inventory.'
    : 'Discontinue this size line? Stock will stay in Inventory.')) return;

  busy(true);
  try {
    const batch = writeBatch(db);
    for (const line of lines) {
      const ref = line.inventoryPath ? doc(db, line.inventoryPath)
        : doc(db, 'products/' + line.productType + '/inv/' + mkVariantId(line.variety, line.colour, line.size));
      batch.update(ref, { discontinued: true, discontinuedAt: serverTimestamp(), lastUpdated: serverTimestamp(),
        lineHistory: arrayUnion({ at: new Date(), text: wholeColour ? 'Colour discontinued' : 'Line discontinued' }) });
    }
    await batch.commit();
    for (const line of lines) {
      const key = mkKey(line.productType, line.variety, line.colour, line.size);
      Logger.system(wholeColour ? 'inventory_colour_discontinued' : 'inventory_line_discontinued', {
        productKey: key, stock: line.stockOnHand,
      });
      document.dispatchEvent(new CustomEvent('inventory:upserted', {
        detail: { oldKey: key, newKey: key, record: { discontinued: true } },
      }));
    }
    e.overlay.classList.remove('show');
  } catch (err) {
    console.error('Discontinue failed:', err);
    alert('Discontinue failed. See console for details.');
  } finally {
    busy(false);
  }
}

async function loadLineHistory() {
  const e = els();
  const line = editedLine;
  const entries = document.getElementById('overlayHistoryEntries');
  const status = document.getElementById('overlayHistoryStatus');
  entries.replaceChildren();
  status.textContent = 'Loading history…';
  try {
    const snapshot = await getDoc(currentInventoryRef(e.overlay));
    if (line !== editedLine || e.overlay.dataset.mode !== 'edit') return;
    if (!snapshot.exists()) throw new Error('Inventory line is unavailable.');
    const record = snapshot.data();
    const date = value => {
      if (!value) return 'Date not recorded';
      return (value.toDate?.() || new Date(value)).toLocaleString('en-NZ', { timeZone: 'Pacific/Auckland' });
    };
    status.textContent = 'Created: ' + date(record.createdAt) +
      (record.discontinued ? ' · Discontinued: ' + date(record.discontinuedAt) : '') +
      ' · Last updated: ' + date(record.lastUpdated);
    for (const entry of [...(record.lineHistory || [])].reverse()) {
      const item = document.createElement('li');
      item.textContent = date(entry.at) + ' · ' + entry.text;
      entries.append(item);
    }
    if (!entries.childElementCount) {
      const item = document.createElement('li');
      item.textContent = 'No changes recorded yet.';
      entries.append(item);
    }
  } catch (error) {
    if (line === editedLine) status.textContent = error.message || 'Could not load line history.';
  }
}

/* ------------------------------ colour picker ----------------------------- */

let colourManifest = null; // [{ value, label, swatchUrl }]
let colourDraft = null;
let colourBackup = null;

async function loadColourManifest() {
  if (colourManifest) return colourManifest;

  const res = await fetch('assets/colours/colours.json', { cache: 'no-store' });
  if (!res.ok) throw new Error('Failed to load assets/colours/colours.json');

  const json = await res.json();
  const basePath = json.basePath || 'assets/colours/';
  const list = Array.isArray(json.colours) ? json.colours : [];

  colourManifest = list.map(c => ({
    value: up(c.value),
    label: c.label || c.value,
    swatchUrl: basePath + c.swatch
  }));

  return colourManifest;
}

function renderColourGrid(selectedValue) {
  const e = els();
  if (!e.colourGrid || !colourManifest) return;

  const selected = up(selectedValue || '');

  e.colourGrid.innerHTML = colourManifest.map(c => {
    const isSel = (c.value === selected) ? ' is-selected' : '';
    return `
      <div class="colour-tile${isSel}" data-colour="${c.value}">
        <div class="colour-swatch" style="background-image:url('${c.swatchUrl}')"></div>
        <div class="colour-label">${c.label}</div>
      </div>
    `;
  }).join('');
}

function openColourPicker() {
  const e = els();
  if (!e.colourPickerOverlay) return;

  colourBackup = e.colour.value || '';
  colourDraft = up(colourBackup);

  loadColourManifest()
    .then(() => {
      renderColourGrid(colourDraft);
      e.colourPickerOverlay.classList.add('show');
    })
    .catch(err => {
      console.error(err);
      alert('Could not load colours list. See console.');
    });
}

function closeColourPicker() {
  const e = els();
  e.colourPickerOverlay?.classList.remove('show');
  colourDraft = null;
  colourBackup = null;
}

/* ------------------------------ size picker -------------------------------- */

const SIZE_SCHEMAS = {
  one:  ['ONE SIZE'],
  sm_l: ['S/M', 'L'],
  std:  ['S', 'M', 'L', 'XL', 'XXL', '2XL']
};

function parseSelectedSizes() {
  const e = els();
  try {
    const raw = getSizesAttr(e.size);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.map(up) : [];
  } catch {
    return [];
  }
}

let sizePickerBackup = null;   // { value: string, sizesJson: string }
let sizePickerDraft = [];      // array of canonical sizes (uppercase)

function setDraftSizes(sizes, schemaHint) {
  const schema = schemaHint || getActiveSchema();
  const allowedOrder = SIZE_SCHEMAS[schema] || [];
  const cleaned = [...new Set((sizes || []).map(up))].filter(Boolean);

  cleaned.sort((a, b) => {
    const ia = allowedOrder.indexOf(a);
    const ib = allowedOrder.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  sizePickerDraft = cleaned;
}

function getDraftSet() {
  return new Set(sizePickerDraft.map(up));
}

function writeSelectedSizes(sizes, schemaHint) {
  const e = els();
  const schema = schemaHint || getActiveSchema();

  const allowedOrder = SIZE_SCHEMAS[schema] || [];
  const cleaned = [...new Set((sizes || []).map(up))].filter(Boolean);

  cleaned.sort((a, b) => {
    const ia = allowedOrder.indexOf(a);
    const ib = allowedOrder.indexOf(b);
    if (ia === -1 && ib === -1) return a.localeCompare(b);
    if (ia === -1) return 1;
    if (ib === -1) return -1;
    return ia - ib;
  });

  e.size.value = cleaned.map(formatSizeLabel).join(', ');
  if (cleaned.length) setSizesAttr(e.size, JSON.stringify(cleaned));
  else clearSizesAttr(e.size);
}

function openSizePicker() {
  const e = els();
  if (!e.sizePickerOverlay) return;

  sizePickerBackup = {
    value: e.size.value || '',
    sizesJson: getSizesAttr(e.size) || ''
  };

  const saved = parseSelectedSizes();

  const schemaValue =
    Object.entries(SIZE_SCHEMAS).find(([, list]) => saved.every(s => list.includes(s)))?.[0]
    || 'std';

  const radio = e.sizePickerOverlay.querySelector(
    `input[name="sizeSchema"][value="${schemaValue}"]`
  );
  if (radio) radio.checked = true;

  const allowed = new Set(SIZE_SCHEMAS[schemaValue] || []);
  const initial = saved.length ? saved.filter(s => allowed.has(s)) : [...allowed];

  setDraftSizes(initial, schemaValue);
  setActiveSchema(schemaValue);

  e.sizePickerOverlay.classList.add('show');
}

function closeSizePicker() {
  els().sizePickerOverlay?.classList.remove('show');
  sizePickerBackup = null;
  sizePickerDraft = [];
}

function getActiveSchema() {
  const checked = els().sizePickerOverlay?.querySelector(
    'input[name="sizeSchema"]:checked'
  );
  return checked ? checked.value : 'std';
}

function setActiveSchema(schema) {
  const e = els();

  e.sizePickerOverlay.querySelectorAll('.schema-row').forEach(r => r.classList.remove('is-active'));
  const row = e.sizePickerOverlay.querySelector(`.schema-row[data-schema="${schema}"]`);
  if (row) row.classList.add('is-active');

  e.sizePickerOverlay.querySelectorAll('.size-btn').forEach(btn => {
    btn.classList.remove('is-selected');
  });

  const current = getDraftSet();
  row?.querySelectorAll('.size-btn').forEach(btn => {
    const sz = up(btn.dataset.size);
    if (current.has(sz)) btn.classList.add('is-selected');
  });
}

/* ------------------------------ wire buttons & pickers ------------------- */
(() => {
  const e = els();
  if (!e.overlay) return;

  attachAutocase();
  clearErrors();

  e.saveBtn.addEventListener('click', upsertLine);
  e.deleteBtn.addEventListener('click', deleteLine);
  e.discBtn.addEventListener('click', () => discontinueLines(false));
  e.discColourBtn.addEventListener('click', () => discontinueLines(true));
  document.getElementById('overlayHistory').addEventListener('toggle', event => {
    if (event.currentTarget.open) loadLineHistory();
  });
  e.cancelBtn.addEventListener('click', () => e.overlay.classList.remove('show'));

  /* ---- SIZE PICKER ---- */
  document.getElementById('overlayPickSize').addEventListener('click', openSizePicker);
  document.getElementById('overlayPickColour').addEventListener('click', openColourPicker);
  e.size.addEventListener('input', () => {
    clearSizesAttr(e.size);
    setInvalid(e.size, '');
  });
  for (const field of [e.productType, e.variety, e.colour]) {
    field.addEventListener('input', () => {
      if (e.overlay.dataset.mode === 'add') updateSuggestions(e);
    });
  }

  e.sizePickerOverlay?.addEventListener('change', evt => {
    const input = evt.target;
    if (!(input instanceof HTMLInputElement)) return;
    if (input.name !== 'sizeSchema') return;

    const schema = input.value;
    setDraftSizes(SIZE_SCHEMAS[schema] || [], schema);
    setActiveSchema(schema);
  });

  e.sizePickerOverlay?.addEventListener('click', evt => {
    const target = evt.target;
    if (!(target instanceof Element)) return;

    const btn = target.closest('.size-btn');
    if (!btn) return;

    const schema = getActiveSchema();
    const row = btn.closest('.schema-row');
    if (!row || row.dataset.schema !== schema) return;

    const allowed = new Set(SIZE_SCHEMAS[schema] || []);
    const sz = up(btn.dataset.size);
    if (!allowed.has(sz)) return;

    const current = new Set(sizePickerDraft);
    current.has(sz) ? current.delete(sz) : current.add(sz);

    setDraftSizes([...current], schema);
    setActiveSchema(schema);
  });

  e.sizePickerSubmit?.addEventListener('click', () => {
    writeSelectedSizes(sizePickerDraft, getActiveSchema());
    setInvalid(e.size, ''); // clear any "Required" tooltip once sizes are committed
    closeSizePicker();
  });

  e.sizePickerCancel?.addEventListener('click', () => {
    if (sizePickerBackup) {
      e.size.value = sizePickerBackup.value || '';
      if (sizePickerBackup.sizesJson) setSizesAttr(e.size, sizePickerBackup.sizesJson);
      else clearSizesAttr(e.size);
    }
    closeSizePicker();
  });

  /* ---- COLOUR PICKER ---- */
  if (e.colour) {
    e.colour.setAttribute('readonly', 'readonly');
    e.colour.removeAttribute('title'); // prevents leftover tooltip text
    e.colour.addEventListener('click', () => {
      if (e.overlay.dataset.mode === 'edit') openColourPicker();
    });
  }

  e.colourGrid?.addEventListener('click', evt => {
    const target = evt.target;
    if (!(target instanceof Element)) return;

    const tile = target.closest('.colour-tile');
    if (!tile) return;

    const v = up(tile.dataset.colour);
    colourDraft = v;

    e.colourGrid.querySelectorAll('.colour-tile').forEach(t => t.classList.remove('is-selected'));
    tile.classList.add('is-selected');
  });

  e.colourPickerSubmit?.addEventListener('click', () => {
    if (colourDraft) e.colour.value = colourDraft;
    closeColourPicker();
  });

  const cancelColourPicker = () => {
    if (colourBackup !== null) e.colour.value = colourBackup;
    closeColourPicker();
  };

  e.colourPickerCancel?.addEventListener('click', cancelColourPicker);
  e.colourPickerCloseBtn?.addEventListener('click', cancelColourPicker);
})();
