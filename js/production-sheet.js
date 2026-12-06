export const productionStages = [
  { key: 'knitting', label: 'Knitting' },
  { key: 'sewing', label: 'Sewing' },
  { key: 'addOn', label: 'Add-on' },
];

export const productionColours = [
  ['none', 'No highlight'], ['pink', 'Pink'], ['green', 'Green'],
  ['yellow', 'Yellow'], ['blue', 'Blue'], ['orange', 'Orange'],
];

import { getOrderItemLines } from './utils.js';

export function productionLines(items) {
  const lines = new Map();
  for (const item of getOrderItemLines(items)) {
    const key = JSON.stringify([item.product, item.variety || '', item.colour || '', item.size]);
    const existing = lines.get(key);
    if (existing) existing.ordered += item.qty;
    else lines.set(key, { key, name: item.name, size: item.size, ordered: item.qty });
  }
  return [...lines.values()];
}

function quantity(value, max, label) {
  if (!Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error(label + ' must be a whole number from 0 to ' + max + '.');
  }
  return value;
}

function highlight(value) {
  return productionColours.some(([colour]) => colour === value) ? value : 'none';
}

export function prepareProductionSheet(items, entries) {
  const byKey = new Map(entries.map(entry => [entry.key, entry]));
  const publishedLines = [];
  const lines = productionLines(items).map(({ key, name, size, ordered }) => {
    const source = byKey.get(key) || {};
    const label = [name, size].filter(Boolean).join(' / ');
    const passed = quantity(source.passed ?? 0, ordered, label + ' QC passed');
    const stages = {};
    for (const { key: stage, label: stageLabel } of productionStages) {
      stages[stage] = [];
      for (const task of source.stages?.[stage] || []) {
        const person = String(task.person || '').trim();
        if (!person && !task.qty && !task.paid && (!task.colour || task.colour === 'none')) continue;
        if (!person) throw new Error(label + ' ' + stageLabel + ' needs a staff name for each entry.');
        // A blank quantity records a whole-line or shared assignment exactly as written.
        const qty = task.qty == null ? null : quantity(task.qty, ordered, label + ' ' + stageLabel);
        stages[stage].push({ person, qty, paid: !!task.paid, colour: highlight(task.colour) });
      }
    }
    const notes = String(source.notes || '').trim();
    const assignments = {};
    for (const { key: stage } of productionStages) {
      assignments[stage] = stages[stage].map(({ person, qty, paid }) => ({ person, qty, paid }));
    }
    publishedLines.push({ key, name, size, ordered, passed, assignments, notes });
    return { key, passed, qcColour: highlight(source.qcColour), stages, notes };
  });
  return {
    lines,
    report: {
      lines: publishedLines,
      ordered: publishedLines.reduce((total, line) => total + line.ordered, 0),
      passed: publishedLines.reduce((total, line) => total + line.passed, 0),
    },
  };
}
