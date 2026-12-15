// Auswertung: Zeitwaage-Zusammenfassung und lineare Regression der Messläufe.
export const POSITIONS = ['CH', 'CB', '12H', '3H', '6H', '9H'];
export const POSITION_LABELS = {
  CH: 'CH – Zifferblatt oben',
  CB: 'CB – Zifferblatt unten',
  '12H': '12H – 12 Uhr oben',
  '3H': '3H – 3 Uhr oben (Krone oben)',
  '6H': '6H – 6 Uhr oben',
  '9H': '9H – 9 Uhr oben (Krone unten)',
};

const DAY = 86400000;

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function mean(a) { return a.length ? a.reduce((s, v) => s + v, 0) / a.length : null; }

/** Zusammenfassung einer Zeitwaagen-Messung über alle eingetragenen Lagen. */
export function summarizeMeasurement(m) {
  const rates = [], beats = [], amps = [];
  for (const p of POSITIONS) {
    const e = m.positions?.[p];
    if (!e) continue;
    if (num(e.rate) !== null) rates.push(e.rate);
    if (num(e.beat) !== null) beats.push(e.beat);
    if (num(e.amp) !== null) amps.push(e.amp);
  }
  return {
    rate: mean(rates),
    delta: rates.length > 1 ? Math.max(...rates) - Math.min(...rates) : null,
    beat: mean(beats),
    amp: mean(amps),
    count: rates.length,
  };
}

/** Messungen mit höchstens diesem Abstand zur vorherigen gehören zu einer Gruppe (Messzeitpunkt). */
export const GROUP_GAP_MS = 10 * 60000;

/**
 * Fasst kurz hintereinander gemachte Messungen zusammen.
 * Jede Gruppe: { t, offset } als Mittelwerte, n Messungen, spread (Standardabweichung in der Gruppe), points.
 */
export function groupPoints(points) {
  const pts = [...(points || [])].sort((a, b) => a.t - b.t);
  const groups = [];
  for (const p of pts) {
    const g = groups[groups.length - 1];
    if (g && p.t - g.points[g.points.length - 1].t <= GROUP_GAP_MS) g.points.push(p);
    else groups.push({ points: [p] });
  }
  for (const g of groups) {
    g.n = g.points.length;
    g.t = mean(g.points.map(p => p.t));
    g.offset = mean(g.points.map(p => p.offset));
    g.spread = g.n > 1 ? Math.sqrt(g.points.reduce((s, p) => s + (p.offset - g.offset) ** 2, 0) / (g.n - 1)) : null;
  }
  return groups;
}

/**
 * Lineare Regression der Offsets eines Messlaufs.
 * Punkte: { t: Zeitpunkt in ms (Referenzzeit), offset: Sekunden (Uhr minus Referenz) }
 * Kurz hintereinander gemachte Messungen werden zuerst gemittelt (siehe groupPoints);
 * die Ausgleichsgerade geht durch die Gruppenmittel, jeder Messzeitpunkt zählt gleich.
 * Ergebnis: Gangabweichung in s/Tag, Streuung (Standardabweichung der Residuen der Gruppenmittel) in s.
 */
export function analyzeRun(run) {
  const pts = [...(run.points || [])].sort((a, b) => a.t - b.t);
  const n = pts.length;
  const groups = groupPoints(pts);
  const k = groups.length;
  const res = {
    n, groups,
    start: n ? pts[0].t : null,
    end: n ? pts[n - 1].t : null,
    durationDays: n ? (pts[n - 1].t - pts[0].t) / DAY : 0,
    rate: null, intercept: null, sd: null, maxResidual: null,
    residualMin: null, residualMax: null, // größte Abweichung unter/über der Ausgleichsgeraden (s)
    lastOffset: k ? groups[k - 1].offset : null,
  };
  if (k < 2) return res;

  const t0 = pts[0].t;
  const xs = groups.map(g => (g.t - t0) / DAY);
  const ys = groups.map(g => g.offset);
  const mx = mean(xs), my = mean(ys);
  let sxx = 0, sxy = 0;
  for (let i = 0; i < k; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (sxx === 0) return res;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  groups.forEach((g, i) => { g.residual = ys[i] - (intercept + slope * xs[i]); });
  const ssr = groups.reduce((s, g) => s + g.residual ** 2, 0);
  res.rate = slope;
  res.intercept = intercept; // Offset (s) zum Zeitpunkt t0
  res.sd = k > 2 ? Math.sqrt(ssr / (k - 2)) : 0;
  res.maxResidual = Math.max(...groups.map(g => Math.abs(g.residual)));
  res.residualMin = Math.min(...groups.map(g => g.residual));
  res.residualMax = Math.max(...groups.map(g => g.residual));
  return res;
}

/** Erwarteter Offset der Uhr zum Zeitpunkt t (ms), aus Fit oder letztem Punkt. */
export function predictOffset(run, t) {
  const a = analyzeRun(run);
  if (a.rate !== null) return a.intercept + a.rate * (t - a.start) / DAY;
  if (a.lastOffset !== null) return a.lastOffset;
  return 0;
}

/** Messläufe der letzten 12 Monate mit Ergebnis, chronologisch. */
export function accuracyTrend(runs, now = Date.now()) {
  const from = now - 365 * DAY;
  return runs
    .map(r => ({ run: r, a: analyzeRun(r) }))
    .filter(x => x.a.rate !== null && x.a.end >= from)
    .sort((x, y) => x.a.end - y.a.end);
}

export function latestRun(runs) {
  const list = runs
    .map(r => ({ run: r, a: analyzeRun(r) }))
    .filter(x => x.a.n > 0)
    .sort((x, y) => (y.a.end ?? 0) - (x.a.end ?? 0));
  return list[0] || null;
}
