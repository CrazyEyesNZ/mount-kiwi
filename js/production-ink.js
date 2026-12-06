const SVG_NS = 'http://www.w3.org/2000/svg';
const colours = { pink: '#ff3da7', green: '#7ce443', pencil: '#26354b' };

const qtyCircle = Array.from({ length: 33 }, (_, index) => {
  const angle = index * Math.PI / 16;
  return { x: 50 + 22 * Math.cos(angle), y: 50 + 36 * Math.sin(angle) };
});

function distanceToSegment(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((point.x - start.x) * dx + (point.y - start.y) * dy) / length)) : 0;
  return Math.hypot(point.x - start.x - dx * t, point.y - start.y - dy * t);
}

function normalized(point, rect) {
  return {
    x: Math.max(0, Math.min(100, 100 * (point.x - rect.left) / rect.width)),
    y: Math.max(0, Math.min(100, 100 * (point.y - rect.top) / rect.height)),
  };
}

function screenPoint(point, rect) {
  return { x: rect.left + point.x * rect.width / 100, y: rect.top + point.y * rect.height / 100 };
}

export function attachWorksheetInk(workspace, table, saved, onChange, editable) {
  const cells = new Map([...table.querySelectorAll('[data-ink-key]')].map(cell => [cell.dataset.inkKey, cell]));
  const qtyKeys = new Set([...cells.keys()].filter(key => JSON.parse(key)[1] === 'qty'));
  const ink = new Map(saved.filter(entry => cells.has(entry.key)).map(entry => [entry.key, entry.strokes]));
  const layers = new Map();
  const undo = [];
  const undoButton = workspace.querySelector('#undoBtn');
  const tools = [...workspace.querySelectorAll('[data-mode]')];
  let mode = '';
  let gesture;

  function strokePoints(key, stroke) {
    return stroke.colour === 'pencil' && stroke.kind === 'circle' && qtyKeys.has(key) ? qtyCircle : stroke.points;
  }

  function draw(key) {
    const [highlight, pencil] = layers.get(key);
    highlight.replaceChildren();
    pencil.replaceChildren();
    for (const stroke of ink.get(key) || []) {
      if (!stroke.points.length || !Object.hasOwn(colours, stroke.colour)) continue;
      const path = document.createElementNS(SVG_NS, 'path');
      const points = strokePoints(key, stroke).map(({ x, y }) => x + ' ' + y);
      path.setAttribute('d', 'M ' + points.join(' L ') + (points.length === 1 ? ' l 0.03 0' : ''));
      path.setAttribute('stroke', colours[stroke.colour]);
      (stroke.colour === 'pencil' ? pencil : highlight).append(path);
    }
  }

  for (const [key, cell] of cells) {
    const pair = ['', ' pencil-layer'].map(suffix => {
      const svg = document.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'ink-layer' + suffix);
      svg.setAttribute('viewBox', '0 0 100 100');
      svg.setAttribute('preserveAspectRatio', 'none');
      svg.setAttribute('aria-hidden', 'true');
      cell.prepend(svg);
      return svg;
    });
    layers.set(key, pair);
    draw(key);
  }

  function setMode(next) {
    mode = mode === next ? '' : next;
    workspace.dataset.inkMode = mode;
    for (const tool of tools) {
      const active = tool.dataset.mode === mode;
      tool.classList.toggle('active', active);
      tool.setAttribute('aria-pressed', String(active));
    }
    if (mode && workspace.contains(document.activeElement)) document.activeElement.blur();
  }

  function remember(key) {
    if (!gesture.before.has(key)) gesture.before.set(key, structuredClone(ink.get(key) || []));
  }

  function erase(point, cell) {
    const key = cell.dataset.inkKey;
    const rect = cell.getBoundingClientRect();
    let nearest;
    let nearestDistance = Infinity;
    for (const stroke of ink.get(key) || []) {
      const points = strokePoints(key, stroke).map(p => screenPoint(p, rect));
      for (const [index, end] of points.entries()) {
        const distance = distanceToSegment(point, points[index - 1] || end, end);
        const radius = stroke.colour === 'pencil' ? 4 : 9;
        if (distance <= radius && distance < nearestDistance) {
          nearest = stroke;
          nearestDistance = distance;
        }
      }
    }
    if (!nearest) return;
    for (const [inkKey, list] of ink) {
      const remaining = list.filter(stroke => stroke.id !== nearest.id);
      if (remaining.length === list.length) continue;
      remember(inkKey);
      ink.set(inkKey, remaining);
      draw(inkKey);
    }
  }

  function paint(point) {
    const cell = document.elementFromPoint(point.x, point.y)?.closest('[data-ink-key]');
    if (!cell || !table.contains(cell)) {
      gesture.segment = null;
      return;
    }
    const key = cell.dataset.inkKey;
    const rect = cell.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    if (mode === 'erase') {
      erase(point, cell);
      return;
    }
    const mark = normalized(point, rect);
    if (!gesture.segment || gesture.key !== key) {
      remember(key);
      gesture.key = key;
      gesture.segment = { id: gesture.id, colour: mode, kind: 'freehand', points: [mark] };
      ink.set(key, [...(ink.get(key) || []), gesture.segment]);
    } else {
      gesture.segment.points.push(mark);
    }
    draw(key);
  }

  function replacePencilMark() {
    if (gesture.before.size !== 1 || gesture.points.length < 5) return;
    const [key] = gesture.before.keys();
    const cell = cells.get(key);
    const rect = cell.getBoundingClientRect();
    const points = gesture.points;
    const start = points[0], end = points.at(-1);
    const knee = points.reduce((lowest, point) => point.y > lowest.y ? point : lowest);
    const left = Math.min(...points.map(point => point.x));
    const right = Math.max(...points.map(point => point.x));
    const top = Math.min(...points.map(point => point.y));
    const bottom = knee.y;
    const width = right - left, height = bottom - top;
    if (width < 5 || height < 5) return;

    let shape;
    let kind;
    const [first, last] = start.x <= end.x ? [start, end] : [end, start];
    const tick = knee.x > first.x + 1 && knee.x < last.x - 2 &&
      knee.y > first.y + 2 && knee.y > last.y + 4 && last.y < first.y;
    if (tick) {
      const error = points.reduce((sum, point) => sum + Math.min(
        distanceToSegment(point, first, knee), distanceToSegment(point, knee, last)
      ), 0) / points.length;
      if (error <= Math.max(1.8, width * 0.13)) {
        shape = [first, knee, last].map(point => normalized(point, rect));
        kind = 'tick';
      }
    }
    const closed = Math.hypot(start.x - end.x, start.y - end.y) < Math.min(width, height) * (qtyKeys.has(key) ? 0.7 : 0.45);
    if (!shape && closed && width / height > 0.4 && width / height < 7) {
      shape = qtyKeys.has(key) ? qtyCircle : Array.from({ length: 33 }, (_, index) => {
        const angle = 2 * Math.PI * index / 32;
        return normalized({
          x: left + width / 2 * (1 + Math.cos(angle)),
          y: top + height / 2 * (1 + Math.sin(angle)),
        }, rect);
      });
      kind = 'circle';
    }
    if (!shape) return;
    const remaining = (ink.get(key) || []).filter(mark => mark.id !== gesture.id);
    ink.set(key, [...remaining, { id: gesture.id, colour: 'pencil', kind, points: shape }]);
    draw(key);
  }

  function finish(snap = false) {
    if (!gesture) return;
    if (snap && mode === 'pencil') replacePencilMark();
    const { before, pointer } = gesture;
    gesture = null;
    if (table.hasPointerCapture(pointer)) table.releasePointerCapture(pointer);
    if (before.size) {
      undo.push(before);
      if (undo.length > 50) undo.shift();
      undoButton.disabled = false;
      onChange();
    }
  }

  for (const tool of tools) {
    tool.disabled = !editable;
    tool.addEventListener('click', () => setMode(tool.dataset.mode));
  }
  undoButton.addEventListener('click', () => {
    const previous = undo.pop();
    if (!previous) return;
    for (const [key, strokes] of previous) {
      ink.set(key, strokes);
      draw(key);
    }
    undoButton.disabled = undo.length === 0;
    onChange();
  });

  table.addEventListener('pointerdown', event => {
    if (!editable || !mode || gesture || event.button !== 0 || !event.target.closest('[data-ink-key]')) return;
    event.preventDefault();
    const point = { x: event.clientX, y: event.clientY };
    gesture = {
      id: globalThis.crypto?.randomUUID?.() || String(Date.now()) + ':' + Math.random(),
      pointer: event.pointerId, before: new Map(), last: point, points: [point],
    };
    table.setPointerCapture(event.pointerId);
    paint(point);
  });

  table.addEventListener('pointermove', event => {
    if (gesture?.pointer !== event.pointerId || mode === 'erase') return;
    event.preventDefault();
    const next = { x: event.clientX, y: event.clientY };
    const { x, y } = gesture.last;
    const steps = Math.max(1, Math.ceil(Math.hypot(next.x - x, next.y - y) / 4));
    for (let step = 1; step <= steps; step++) {
      const point = { x: x + (next.x - x) * step / steps, y: y + (next.y - y) * step / steps };
      gesture.points.push(point);
      paint(point);
    }
    gesture.last = next;
  });

  table.addEventListener('pointerup', event => {
    if (gesture?.pointer === event.pointerId) finish(true);
  });
  table.addEventListener('pointercancel', () => finish());
  table.addEventListener('lostpointercapture', () => finish());

  return {
    marks: key => ink.get(key) || [],
    export: () => [...ink].filter(([, strokes]) => strokes.length).map(([key, strokes]) => ({ key, strokes })),
  };
}

