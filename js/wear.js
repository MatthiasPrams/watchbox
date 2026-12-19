// Trageverhalten: Einträge { id, watchId, start, end } (ms; end = null: wird gerade getragen).
// Es ist höchstens ein Eintrag offen. Ausgewertet wird nach Tragetagen (Ortszeit).
import { db, uid } from './db.js';

const HOUR = 3600000;
const MISTAP = 5 * 60000; // kürzere Einträge gelten als vertippt

const pad = n => String(n).padStart(2, '0');
export const dayKey = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const dayStart = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d; };

export const currentWear = wears => wears.filter(w => w.end === null).sort((a, b) => b.start - a.start)[0] || null;

/** Uhr anlegen (watchId) oder nur ablegen (null). Die bisher getragene Uhr wird abgelegt. */
export async function setWorn(watchId, now = Date.now()) {
  const wears = await db.all('wears');
  const puts = [], dels = [];
  for (const w of wears.filter(x => x.end === null)) {
    if (w.watchId === watchId) return;
    if (now - w.start < MISTAP) dels.push(w.id);
    else { w.end = now; puts.push(w); }
  }
  if (watchId) {
    // Gleich wieder angelegt (z. B. nach einem Fehltipp): alten Eintrag fortsetzen.
    const recent = wears.find(w => w.watchId === watchId && w.end !== null && now - w.end < MISTAP && now >= w.end);
    if (recent) { recent.end = null; puts.push(recent); }
    else puts.push({ id: uid(), watchId, start: now, end: null });
  }
  await db.batch('wears', puts, dels);
}

/**
 * Eintrag speichern; andere Einträge werden dort gekürzt, geteilt oder entfernt, wo sie sich überschneiden.
 * Gibt nur den Plan zurück, damit vor dem Speichern nachgefragt werden kann.
 */
export function planSave(wears, entry) {
  const s = entry.start, e = entry.end ?? Infinity;
  const puts = [entry], dels = [], affected = [];
  for (const o of wears) {
    if (o.id === entry.id) continue;
    const oe = o.end ?? Infinity;
    const from = Math.max(o.start, s), to = Math.min(oe, e);
    if (to <= from) continue;
    if (to - from >= 60000) affected.push(o); // Sekundenreste durch Minuteneingabe nicht melden
    const left = o.start < s, right = oe > e;
    if (left) puts.push({ ...o, end: s });
    if (right) puts.push({ ...o, id: left ? uid() : o.id, start: e });
    if (!left && !right) dels.push(o.id);
  }
  return { puts, dels, affected };
}

/**
 * Tragetage je Uhr: Map watchId -> Set von Tagen (JJJJ-MM-TT).
 * Ein Tag zählt, wenn die Uhr an diesem Tag angelegt und mindestens 1 Stunde getragen wurde, oder wenn
 * sie vom Vortag weiterlief und erst nach 12 Uhr gewechselt wurde. So zählt beim Wechsel am Morgen
 * nicht auch noch die Uhr vom Vortag. Die gerade getragene Uhr zählt heute sofort.
 */
export function wearDays(wears, now = Date.now()) {
  const res = new Map();
  const short = new Map(); // Summe der am selben Tag angelegten Zeiten
  const add = (id, k) => { if (!res.has(id)) res.set(id, new Set()); res.get(id).add(k); };
  for (const w of wears) {
    const end = Math.min(w.end ?? now, now);
    for (const d = dayStart(w.start); d.getTime() <= end; d.setDate(d.getDate() + 1)) {
      const t0 = d.getTime(), k = dayKey(t0);
      const next = new Date(t0); next.setDate(next.getDate() + 1);
      if (w.end === null && now >= t0 && now < next.getTime()) { add(w.watchId, k); continue; }
      if (w.start > t0) {
        const id = `${w.watchId}|${k}`;
        const sum = (short.get(id) || 0) + Math.min(end, next.getTime()) - w.start;
        short.set(id, sum);
        if (sum >= HOUR) add(w.watchId, k);
      } else {
        const noon = new Date(t0); noon.setHours(12);
        if (end > noon.getTime()) add(w.watchId, k);
      }
    }
  }
  return res;
}

export const PERIODS = [['1m', '1M'], ['3m', '3M'], ['ytd', 'YTD'], ['1y', '1 Jahr'], ['all', 'Alles'], ['custom', 'Von/bis']];

/** Erster und letzter Tag (beide einschließlich) eines üblichen Zeitraums; from = null: ab Beginn. */
export function periodRange(key, now = Date.now()) {
  const d = dayStart(now);
  const to = dayKey(d);
  if (key === 'all') return { from: null, to };
  if (key === 'ytd') return { from: `${d.getFullYear()}-01-01`, to };
  const months = { '1m': 1, '3m': 3, '1y': 12 }[key] || 1;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(d.getMonth() - months);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); // 31. -> Monatsende
  d.setDate(d.getDate() + 1);
  return { from: dayKey(d), to };
}

/** Auswertung je Uhr, meistgetragene zuerst. Anteil bezogen auf die Summe aller Tragetage im Zeitraum. */
export function wearStats(watches, wears, range, now = Date.now()) {
  const days = wearDays(wears, now);
  const inRange = k => (!range.from || k >= range.from) && (!range.to || k <= range.to);
  const known = new Set(watches.map(w => w.id));
  const any = new Set();
  let first = null;
  for (const [id, set] of days) {
    if (!known.has(id)) continue;
    for (const k of set) { if (!first || k < first) first = k; if (inRange(k)) any.add(k); }
  }
  const rows = watches.map(watch => {
    const all = [...(days.get(watch.id) || [])].sort();
    return { watch, days: all.filter(inRange).length, total: all.length, last: all[all.length - 1] || null };
  });
  const sum = rows.reduce((s, r) => s + r.days, 0);
  for (const r of rows) r.share = sum ? r.days / sum * 100 : 0;
  rows.sort((a, b) => b.days - a.days || String(b.last || '').localeCompare(String(a.last || '')));
  // Kalendertage im Zeitraum, aber erst ab Beginn der Aufzeichnung und höchstens bis heute.
  const today = dayKey(now);
  const a = first && (!range.from || first > range.from) ? first : range.from;
  const b = !range.to || range.to > today ? today : range.to;
  const calendarDays = first && a <= b ? Math.round((Date.parse(b) - Date.parse(a)) / 86400000) + 1 : 0;
  return { rows, wornDays: any.size, calendarDays, first };
}

/** Wertverlust je Tragetag: (Kaufpreis − Marktwert) / alle erfassten Tragetage. Negativ = Wertgewinn. */
export function costPerDay(watch, totalDays) {
  const ok = v => typeof v === 'number' && Number.isFinite(v);
  if (!ok(watch.purchasePrice) || !ok(watch.marketValue) || !totalDays) return null;
  return (watch.purchasePrice - watch.marketValue) / totalDays;
}
