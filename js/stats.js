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

/**
 * Lineare Regression der Offsets eines Messlaufs.
 * Punkte: { t: Zeitpunkt in ms (Referenzzeit), offset: Sekunden (Uhr minus Referenz) }
 * Ergebnis: Gangabweichung in s/Tag, Streuung (Standardabweichung der Residuen) in s.
 */
export function analyzeRun(run) {
  const pts = [...(run.points || [])].sort((a, b) => a.t - b.t);
  const n = pts.length;
  const res = {
    n,
    start: n ? pts[0].t : null,
    end: n ? pts[n - 1].t : null,
    durationDays: n ? (pts[n - 1].t - pts[0].t) / DAY : 0,
    rate: null, intercept: null, sd: null, maxResidual: null, residuals: [],
    lastOffset: n ? pts[n - 1].offset : null,
  };
  if (n < 2 || res.durationDays <= 0) return res;

  const t0 = pts[0].t;
  const xs = pts.map(p => (p.t - t0) / DAY);
  const ys = pts.map(p => p.offset);
  const mx = mean(xs), my = mean(ys);
  let sxx = 0, sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); }
  if (sxx === 0) return res;
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const residuals = ys.map((y, i) => y - (intercept + slope * xs[i]));
  const ssr = residuals.reduce((s, r) => s + r * r, 0);
  res.rate = slope;
  res.intercept = intercept; // Offset (s) zum Zeitpunkt t0
  res.sd = n > 2 ? Math.sqrt(ssr / (n - 2)) : 0;
  res.maxResidual = Math.max(...residuals.map(Math.abs));
  res.residuals = residuals;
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
