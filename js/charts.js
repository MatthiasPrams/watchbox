// Kleine SVG-Diagramme ohne Fremdbibliotheken (offline-fähig).
const NS = 'http://www.w3.org/2000/svg';

// Kategorische Reihenfolge (validierte Dunkelmodus-Stufen), fest – nie zyklisch.
export const SERIES = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];

function el(name, attrs = {}, parent) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

function niceTicks(min, max, count = 5) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = 10 ** Math.floor(Math.log10(step0));
  const norm = step0 / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const lo = Math.floor(min / step) * step;
  const hi = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = lo; v <= hi + step / 2; v += step) ticks.push(+v.toFixed(10));
  return { lo, hi, ticks, step };
}

const fmtNum = (v, d = 1) => v.toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: 0 });

// Runde Zeitmarken in Ortszeit: kleinste Schrittweite, bei der höchstens maxTicks Marken entstehen.
const MIN = 60000;
const STEPS = [
  ...[10, 15, 30, 60, 120, 180, 360, 720].map(n => ({ unit: 'min', n, ms: n * MIN })),
  ...[1, 2, 7, 14].map(n => ({ unit: 'day', n, ms: n * 1440 * MIN })),
  ...[1, 2, 3, 6, 12].map(n => ({ unit: 'month', n, ms: n * 30 * 1440 * MIN })),
];

function timeTicks(min, max, maxTicks) {
  const step = STEPS.find(s => (max - min) / s.ms <= maxTicks) || STEPS[STEPS.length - 1];
  const d = new Date(min);
  if (step.unit === 'month') { d.setDate(1); d.setHours(0, 0, 0, 0); d.setMonth(d.getMonth() - d.getMonth() % step.n); }
  else d.setHours(0, 0, 0, 0); // ab Mitternacht zählen, damit z. B. 6-Stunden-Marken auf 0/6/12/18 Uhr liegen
  const ticks = [];
  for (let guard = 0; d.getTime() <= max && guard < 2000; guard++) {
    if (d.getTime() >= min) ticks.push(d.getTime());
    if (step.unit === 'min') d.setMinutes(d.getMinutes() + step.n);
    else if (step.unit === 'day') d.setDate(d.getDate() + step.n);
    else d.setMonth(d.getMonth() + step.n);
  }
  return { ticks, step };
}

/** Achsenbeschriftung: bei Schritten unter einem Tag zweizeilig (Datum oben, Uhrzeit unten). */
function fmtTick(t, step) {
  const d = new Date(t);
  const date = d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
  if (step.unit === 'min') return [date, d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })];
  if (step.unit === 'day') return [date];
  return [d.toLocaleDateString('de-DE', { month: '2-digit', year: '2-digit' })];
}

/**
 * Zeitreihen-Diagramm.
 * opts: { series: [{ name, color, points: [{x, y, label?}], dashed?, noMarkers? }],
 *         yUnit, yDigits, height, zeroLine, tooltip: (x, rows) => html,
 *         night: { from: 0, to: 8 } – Stunden, die als Nacht hinterlegt werden (nur bis ~45 Tage Spanne) }
 */
export function timeChart(container, opts) {
  container.innerHTML = '';
  const W = Math.max(280, container.clientWidth || 340);
  const H = opts.height || 220;
  const all = opts.series.flatMap(s => s.points);
  if (!all.length) { container.innerHTML = '<p class="muted small">Keine Daten.</p>'; return; }

  let xmin = Math.min(...all.map(p => p.x)), xmax = Math.max(...all.map(p => p.x));
  if (xmin === xmax) { xmin -= 43200000; xmax += 43200000; }
  const tt = timeTicks(xmin, xmax, W < 400 ? 4 : 6);
  const twoLine = tt.step.unit === 'min';
  const m = { l: 44, r: 12, t: opts.yUnit ? 26 : 12, b: twoLine ? 40 : 28 };
  let ymin = Math.min(...all.map(p => p.y)), ymax = Math.max(...all.map(p => p.y));
  if (opts.zeroLine) { ymin = Math.min(ymin, 0); ymax = Math.max(ymax, 0); }
  const yt = niceTicks(ymin, ymax, 4);
  const X = x => m.l + (x - xmin) / (xmax - xmin) * (W - m.l - m.r);
  const Y = y => m.t + (1 - (y - yt.lo) / (yt.hi - yt.lo)) * (H - m.t - m.b);

  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: 'chart', role: 'img' });

  // Nachtstreifen (Ortszeit) unter allem anderen, damit Raster und Punkte darüber liegen.
  const night = opts.night && xmax - xmin <= 45 * 86400000 ? opts.night : null;
  if (night) {
    const bands = el('g', { class: 'night' }, svg);
    const d = new Date(xmin); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 1);
    while (d.getTime() < xmax) {
      const a = new Date(d); a.setHours(night.from, 0, 0, 0);
      const b = new Date(d); b.setHours(night.to, 0, 0, 0);
      const x1 = Math.max(a.getTime(), xmin), x2 = Math.min(b.getTime(), xmax);
      if (x2 > x1) el('rect', { x: X(x1), y: m.t, width: Math.max(1, X(x2) - X(x1)), height: H - m.t - m.b }, bands);
      d.setDate(d.getDate() + 1);
    }
  }
  const isNight = t => { if (!night) return false; const h = new Date(t).getHours(); return h >= night.from && h < night.to; };

  const grid = el('g', { class: 'grid' }, svg);
  for (const v of yt.ticks) {
    el('line', { x1: m.l, x2: W - m.r, y1: Y(v), y2: Y(v), class: v === 0 && opts.zeroLine ? 'zero' : '' }, grid);
    const t = el('text', { x: m.l - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'axis' }, svg);
    t.textContent = fmtNum(v, 2);
  }
  for (const v of tt.ticks) {
    const x = X(v);
    // Am Rand bündig ausrichten, damit nichts abgeschnitten wird.
    const anchor = x < m.l + 18 ? 'start' : x > W - m.r - 18 ? 'end' : 'middle';
    el('line', { x1: x, x2: x, y1: H - m.b, y2: H - m.b + 4, class: 'tick' }, grid);
    const lines = fmtTick(v, tt.step);
    const t = el('text', { x: X(v), y: H - 8 - (lines.length - 1) * 13, 'text-anchor': anchor, class: 'axis' }, svg);
    lines.forEach((line, k) => {
      const ts = el('tspan', { x: X(v), dy: k ? 13 : 0 }, t);
      ts.textContent = line;
    });
  }
  if (opts.yUnit) {
    const t = el('text', { x: 4, y: 11, class: 'axis unit' }, svg);
    t.textContent = opts.yUnit;
  }

  // Reihen ohne Linie (z. B. Einzelmessungen) zuerst zeichnen, damit sie unter den Hauptpunkten liegen.
  const drawOrder = [...opts.series].sort((a, b) => (b.noLine ? 1 : 0) - (a.noLine ? 1 : 0));
  for (const s of drawOrder) {
    const pts = [...s.points].sort((a, b) => a.x - b.x);
    if (pts.length > 1 && !s.noLine) {
      el('path', {
        d: pts.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(''),
        fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round',
        'stroke-dasharray': s.dashed ? '5 4' : 'none',
      }, svg);
    }
    if (!s.noMarkers) {
      for (const p of pts) {
        el('circle', s.small
          ? { cx: X(p.x), cy: Y(p.y), r: 2.5, fill: s.color, opacity: 0.8 }
          : { cx: X(p.x), cy: Y(p.y), r: 4, fill: s.color, stroke: 'var(--card)', 'stroke-width': 2 }, svg);
      }
    }
  }

  // Hover-Ebene: Fadenkreuz + Tooltip am nächstgelegenen x.
  const xs = [...new Set(opts.series.filter(s => !s.noTooltip).flatMap(s => s.points.map(p => p.x)))].sort((a, b) => a - b);
  const cross = el('line', { y1: m.t, y2: H - m.b, class: 'crosshair', visibility: 'hidden' }, svg);
  const hit = el('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: 'transparent' }, svg);
  const tip = document.createElement('div');
  tip.className = 'tooltip';
  tip.hidden = true;
  container.style.position = 'relative';
  container.append(svg, tip);

  const move = ev => {
    const r = svg.getBoundingClientRect();
    const px = (ev.clientX - r.left) * (W / r.width);
    let best = xs[0];
    for (const x of xs) if (Math.abs(X(x) - px) < Math.abs(X(best) - px)) best = x;
    const rows = opts.series.filter(s => !s.noTooltip)
      .map(s => ({ s, p: s.points.find(p => p.x === best) })).filter(r => r.p);
    cross.setAttribute('x1', X(best)); cross.setAttribute('x2', X(best));
    cross.setAttribute('visibility', 'visible');
    tip.innerHTML = opts.tooltip ? opts.tooltip(best, rows) :
      `<div class="tt-h">${new Date(best).toLocaleString('de-DE')}${isNight(best) ? ' · Nacht' : ''}</div>` +
      rows.map(({ s, p }) => `<div class="tt-r"><i style="background:${s.color}"></i>${s.name}<b>${fmtNum(p.y, opts.yDigits ?? 1)} ${opts.yUnitShort || ''}</b></div>`).join('');
    tip.hidden = false;
    const cx = X(best) / W * r.width;
    const tw = tip.offsetWidth;
    tip.style.left = Math.min(Math.max(cx - tw / 2, 0), r.width - tw) + 'px';
    tip.style.top = '-6px';
    tip.style.transform = 'translateY(-100%)';
  };
  const leave = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', leave);

  if ((opts.series.length > 1 || night) && opts.legend !== false) {
    const lg = document.createElement('div');
    lg.className = 'legend';
    lg.innerHTML = opts.series.map(s => `<span><i class="${s.dashed ? 'dash' : ''}" style="background:${s.color}"></i>${s.name}</span>`).join('')
      + (night ? `<span><i class="band"></i>Nacht (${night.from}–${night.to} Uhr)</span>` : '');
    container.appendChild(lg);
  }
}

/** Mini-Verlaufslinie für die Übersicht. */
export function sparkline(points, { width = 120, height = 32 } = {}) {
  if (points.length < 2) return '';
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const xmin = Math.min(...xs), xmax = Math.max(...xs);
  let ymin = Math.min(...ys, 0), ymax = Math.max(...ys, 0);
  if (ymin === ymax) { ymin -= 1; ymax += 1; }
  const X = x => 4 + (x - xmin) / (xmax - xmin || 1) * (width - 8);
  const Y = y => 4 + (1 - (y - ymin) / (ymax - ymin)) * (height - 8);
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const last = points[points.length - 1];
  return `<svg class="spark" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" aria-hidden="true">
    <line x1="4" x2="${width - 4}" y1="${Y(0)}" y2="${Y(0)}" class="spark-zero"/>
    <path d="${d}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${X(last.x)}" cy="${Y(last.y)}" r="3.5" fill="var(--s1)"/>
  </svg>`;
}
