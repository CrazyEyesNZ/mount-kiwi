import { getOrder, saveProductionSheet } from './order-model.js?v=3.3.1-save';
import { toTitleCase } from './utils.js';
import { Logger } from './logging-service.js?v=3.3.1-save';
import { productionLines, productionStages } from './production-sheet.js?v=3.3.1';
import { attachWorksheetInk } from './production-ink.js?v=3.3.1-circles';
import { renderOrderStatus, showOrderCounts } from './order-status-bar.js?v=3.3.1';

const workspace = document.getElementById('production-workspace');
const table = workspace.querySelector('#sheet');
const message = workspace.querySelector('#worksheet-message');
const orderId = new URLSearchParams(location.search).get('order');
const fields = ['size', 'qty', 'knit1', 'knit2', 'sew1', 'sew2', 'addon', 'notes'];
const editableFields = fields.slice(2);
const stageFields = { knitting: ['knit1', 'knit2'], sewing: ['sew1', 'sew2'], addOn: ['addon'] };
const fieldLabels = {
  size: 'Size', qty: 'Quantity', knit1: 'Knitting, first name', knit2: 'Knitting, second name',
  sew1: 'Sewing, first name', sew2: 'Sewing, second name', addon: 'Add on', notes: 'Notes',
};
const staffStorageKey = 'mountkiwi.production.staff';
const printButton = workspace.querySelector('#printBtn');
const staffButton = workspace.querySelector('#staffBtn');
const staffDialog = workspace.querySelector('#staffDialog');
const staffNames = workspace.querySelector('#staffNames');
const tooltipsOff = workspace.querySelector('#staff-tooltip-off');
const staffTooltip = workspace.querySelector('#staff-name-tooltip');
let tooltipInput;

function hideStaffTooltip(input = tooltipInput) {
  if (!tooltipInput || tooltipInput !== input) return;
  tooltipInput.removeAttribute('aria-describedby');
  tooltipInput = null;
  staffTooltip.hidden = true;
}

function showStaffTooltip(input) {
  hideStaffTooltip();
  if (tooltipsOff.checked || input.value.trim()) return;
  tooltipInput = input;
  staffTooltip.hidden = false;
  input.setAttribute('aria-describedby', staffTooltip.id);
  const rect = input.getBoundingClientRect();
  const { offsetWidth, offsetHeight } = staffTooltip;
  staffTooltip.style.left = Math.max(8, Math.min(rect.left, document.documentElement.clientWidth - offsetWidth - 8)) + 'px';
  staffTooltip.style.top = (rect.bottom + offsetHeight + 8 <= window.innerHeight
    ? rect.bottom + 4 : Math.max(4, rect.top - offsetHeight - 4)) + 'px';
}

tooltipsOff.addEventListener('change', () => hideStaffTooltip());
window.addEventListener('scroll', () => hideStaffTooltip(), true);
window.addEventListener('resize', () => hideStaffTooltip());
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') hideStaffTooltip();
});
let dirty = false;
let leavingWorksheet = false;
let queueAutosave = () => {};

function inkKey(id, field) {
  return JSON.stringify([id, field]);
}

function worksheetGroups(order) {
  const groups = new Map();
  const oldRows = new Map((order.productionSheet?.lines || []).map(row => [row.key, row]));
  const annotations = new Map((order.productionSheet?.annotationGrid?.rows || []).map(row => [row.key, row]));

  for (const line of productionLines(order.items)) {
    const [product, variety, colour] = JSON.parse(line.key);
    const groupKey = JSON.stringify([product, variety, colour]);
    if (!groups.has(groupKey)) {
      groups.set(groupKey, { id: groupKey, type: product, product: variety || product, colour, rows: [] });
    }

    const previous = oldRows.get(line.key) || {};
    const saved = annotations.get(line.key);
    const names = {};
    const legacyPaid = {};
    for (const { key: stage } of productionStages) {
      const jobs = previous.stages?.[stage] || [];
      const slots = stageFields[stage];
      for (const [index, field] of slots.entries()) {
        const assigned = index === slots.length - 1 ? jobs.slice(index) : jobs.slice(index, index + 1);
        names[field] = assigned.map(job => job.person).join('; ');
      }
      legacyPaid[stage] = jobs.filter(job => job.paid).map(job => job.person);
    }
    groups.get(groupKey).rows.push({
      id: line.key,
      size: line.size,
      qty: line.ordered,
      fields: saved?.fields || { ...names, notes: previous.notes || '' },
      legacyPassed: saved?.legacyPassed ?? previous.passed ?? 0,
      legacyPaid: saved?.legacyPaid ?? legacyPaid,
      previous,
    });
  }

  return [...groups.values()];
}

function changed() {
  dirty = true;
  queueAutosave();
}

function makeCell(id, field, label, value, editable, classes = '') {
  const cell = document.createElement('td');
  cell.className = classes;
  cell.dataset.inkKey = inkKey(id, field);
  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'cell-input';
  input.value = value;
  input.setAttribute('aria-label', label);
  input.readOnly = !editable;
  if (!editable) {
    input.tabIndex = -1;
    input.classList.add('locked-field');
  } else {
    input.classList.add('annotation-field');
    input.maxLength = field === 'notes' ? 600 : 150;
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.dataset.field = field;
    if (field !== 'notes') input.setAttribute('list', 'worksheet-staff-options');
    if (stageFields.knitting.includes(field) || stageFields.sewing.includes(field)) {
      input.addEventListener('pointerenter', () => showStaffTooltip(input));
      input.addEventListener('pointerleave', () => hideStaffTooltip(input));
      input.addEventListener('focus', () => showStaffTooltip(input));
      input.addEventListener('blur', () => hideStaffTooltip(input));
      input.addEventListener('input', () => showStaffTooltip(input));
    }
    input.addEventListener('input', changed);
  }
  cell.append(input);
  return cell;
}

function render(groups, editable) {
  for (const [type, productGroups] of Map.groupBy(groups, group => group.type)) {
    const body = table.createTBody();
    const heading = body.insertRow().appendChild(document.createElement('th'));
    heading.className = 'worksheet-type';
    heading.scope = 'rowgroup';
    heading.colSpan = fields.length + 2;
    heading.textContent = toTitleCase(type.toLowerCase());

    for (const group of productGroups) {
      for (const [index, row] of group.rows.entries()) {
        const tr = document.createElement('tr');
        row.element = tr;
        if (index === 0) tr.classList.add('worksheet-group-start');
        if (index === 0) {
          for (const field of ['product', 'colour']) {
            const td = makeCell(group.id, field, field === 'product' ? 'Product' : 'Colour', group[field], false, 'group-cell');
            td.rowSpan = group.rows.length;
            tr.append(td);
          }
        }
        for (const field of fields) {
          const className = ['knit1', 'sew1'].includes(field) ? 'split-left'
            : ['knit2', 'sew2'].includes(field) ? 'split-right'
            : ['qty', 'addon'].includes(field) ? 'group-end' : '';
          const isText = editableFields.includes(field);
          const label = [group.product, group.colour, row.size, fieldLabels[field]].filter(Boolean).join(' ');
          const td = makeCell(row.id, field, label, isText ? row.fields[field] || '' : row[field], isText && editable, className);
          if (isText && !editable) td.firstElementChild.classList.add('annotation-field');
          if (!isText) td.firstElementChild.classList.add('center-input');
          tr.append(td);
        }
        body.append(tr);
      }
    }
  }

  const rows = groups.flatMap(group => group.rows);
  const units = rows.reduce((sum, row) => sum + row.qty, 0);
  workspace.querySelector('#totals').textContent =
    groups.length + ' product groups · ' + rows.length + ' rows · ' + units + ' units';
}

function readWorksheet(groups, ink) {
  const entries = [];
  const rows = [];
  for (const group of groups) {
    for (const row of group.rows) {
      const values = Object.fromEntries(editableFields.map(field => [
        field, row.element.querySelector('[data-field="' + field + '"]').value,
      ]));
      const stages = {};
      for (const { key: stage } of productionStages) {
        stages[stage] = stageFields[stage].flatMap(field => {
          const marks = ink.marks(inkKey(row.id, field));
          const pickedColour = marks.findLast(mark => mark.colour === 'pink' || mark.colour === 'green')?.colour;
          return values[field].split(';').map(person => person.trim()).filter(Boolean).map(person => {
            const previous = row.previous.stages?.[stage]?.find(task => task.person === person);
            return {
              person,
              qty: previous?.qty ?? null,
              paid: Boolean(pickedColour || row.legacyPaid[stage]?.includes(person)),
              colour: pickedColour || 'none',
            };
          });
        });
      }
      const tick = ink.marks(inkKey(row.id, 'qty')).some(mark => mark.kind === 'tick');
      entries.push({ key: row.id, passed: tick ? row.qty : row.legacyPassed, stages, notes: values.notes });
      rows.push({ key: row.id, fields: values, legacyPassed: row.legacyPassed, legacyPaid: row.legacyPaid });
    }
  }
  return { entries, annotationGrid: { rows, ink: ink.export() } };
}

function setStaff(names) {
  const unique = new Map();
  for (const value of names) {
    const name = String(value).trim();
    if (name && !unique.has(name.toLowerCase())) unique.set(name.toLowerCase(), name);
  }
  const sorted = [...unique.values()].sort((a, b) => a.localeCompare(b, 'en-NZ'));
  const datalist = workspace.querySelector('#worksheet-staff-options');
  datalist.replaceChildren();
  for (const name of sorted) {
    const option = document.createElement('option');
    option.value = name;
    datalist.append(option);
  }
  workspace.querySelector('#staffCount').textContent = '(' + sorted.length + ')';
  return sorted;
}

let staff = [];
try {
  const savedStaff = JSON.parse(localStorage.getItem(staffStorageKey) || '[]');
  if (Array.isArray(savedStaff)) staff = savedStaff;
} catch {}
staff = setStaff(staff);
staffButton.addEventListener('click', () => {
  staffNames.value = staff.join('\n');
  staffDialog.showModal();
});
workspace.querySelector('#staffForm').addEventListener('submit', event => {
  event.preventDefault();
  const previous = new Set(staff.map(name => name.toLowerCase()));
  staff = setStaff(staffNames.value.split(/\r?\n/));
  for (const name of staff) {
    if (!previous.has(name.toLowerCase())) Logger.system('staff_member_added', { staffMember: name });
  }
  try {
    localStorage.setItem(staffStorageKey, JSON.stringify(staff));
  } catch {
    message.textContent = 'Staff suggestions are available for this visit.';
  }
  staffDialog.close();
});
workspace.querySelector('[data-close="staffDialog"]').addEventListener('click', () => staffDialog.close());

printButton.addEventListener('click', () => window.print());

window.addEventListener('beforeunload', event => {
  if (dirty && !leavingWorksheet) {
    event.preventDefault();
    event.returnValue = '';
  }
});

try {
  if (!orderId) throw new Error('Open an accepted order from Progress.');
  const order = await getOrder(orderId);
  if (!order || !['accepted', 'processing', 'completed', 'shipped'].includes(order.status)) {
    throw new Error('A worksheet is available after the order is accepted.');
  }
  const groups = worksheetGroups(order);
  if (!groups.length) throw new Error('This order has no quantities to put on the worksheet.');
  const editable = ['accepted', 'processing'].includes(order.status);
  let revision = order.productionSheet?.revision || 0;
  const statusBar = workspace.querySelector('#worksheet-order');
  renderOrderStatus(statusBar, order);
  showOrderCounts(statusBar, {
    total: groups.flatMap(group => group.rows).reduce((total, row) => total + row.qty, 0),
    lines: groups.length,
  });
  statusBar.hidden = false;
  render(groups, editable);
  const ink = attachWorksheetInk(workspace, table, order.productionSheet?.annotationGrid?.ink || [], changed, editable);
  printButton.disabled = false;
  document.body.classList.add('production-ready');
  if (editable) {
    let timer;
    let inFlight;
    let changeNumber = 0;
    let savedNumber = 0;
    let pendingPaymentLogs = [];
    let loggingPayments;

    function flushPaymentLogs() {
      if (loggingPayments) return loggingPayments;
      if (!pendingPaymentLogs.length) return Promise.resolve();
      loggingPayments = (async () => {
        while (pendingPaymentLogs.length) {
          const payments = pendingPaymentLogs;
          pendingPaymentLogs = [];
          const results = await Promise.all(payments.map(payment => Logger.order('staff_member_paid', payment, orderId)));
          const failed = payments.filter((_, index) => !results[index]);
          if (failed.length) {
            pendingPaymentLogs.unshift(...failed);
            if (!dirty) message.textContent = 'Worksheet saved, but payment activity is still waiting to be recorded in Logs.';
            break;
          }
        }
        if (!dirty && !pendingPaymentLogs.length) message.textContent = '';
      })().finally(() => { loggingPayments = null; });
      return loggingPayments;
    }

    function autosave() {
      clearTimeout(timer);
      if (inFlight) return inFlight;
      if (!dirty) return Promise.resolve();

      inFlight = (async () => {
        while (savedNumber < changeNumber) {
          const target = changeNumber;
          const { entries, annotationGrid } = structuredClone(readWorksheet(groups, ink));
          try {
            const saved = await saveProductionSheet(orderId, revision, entries, true, annotationGrid);
            revision = saved.revision;
            pendingPaymentLogs.push(...saved.payments);
            savedNumber = target;
            dirty = savedNumber !== changeNumber;
            message.textContent = '';
          } catch (error) {
            message.textContent = error.code === 'permission-denied'
              ? 'Firestore denied the worksheet save. Your changes are still on this page.'
              : error.message || 'Could not save the worksheet. Your changes are still open.';
            break;
          }
        }
        flushPaymentLogs();
      })().finally(() => { inFlight = null; });

      return inFlight;
    }

    queueAutosave = () => {
      changeNumber++;
      clearTimeout(timer);
      timer = setTimeout(autosave, 500);
    };
    window.addEventListener('online', () => { if (dirty) autosave(); else flushPaymentLogs(); });
    let navigating = false;
    document.querySelector('.site-nav').addEventListener('click', async event => {
      const link = event.target.closest('a');
      if (!link || (!dirty && !inFlight && !pendingPaymentLogs.length) ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      if (navigating) return;
      navigating = true;
      let deadline;
      try {
        await Promise.race([
          autosave().then(flushPaymentLogs),
          new Promise(resolve => { deadline = setTimeout(resolve, 4000); }),
        ]);
        const warning = dirty
          ? 'The worksheet has unsaved changes. Leave this page anyway?'
          : 'Some payment activity may not be recorded in Logs yet. Leave this page anyway?';
        if ((!dirty && !loggingPayments && !pendingPaymentLogs.length) || window.confirm(warning)) {
          leavingWorksheet = true;
          location.assign(link.href);
        }
      } finally {
        clearTimeout(deadline);
        navigating = false;
      }
    });
  }
} catch (error) {
  message.textContent = error.message || 'Could not load the order.';
}

