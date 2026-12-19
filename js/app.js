import { db, uid } from './db.js';
import { POSITIONS, POSITION_LABELS, summarizeMeasurement, analyzeRun, predictOffset, accuracyTrend, latestRun, GROUP_GAP_MS } from './stats.js';
import { timeChart, sparkline, SERIES } from './charts.js';
import { cropImage } from './cropper.js';
import { attachKeypad } from './keypad.js';
import * as backup from './backup.js';
import { currentWear, setWorn, planSave, dayKey, PERIODS, periodRange, wearStats, costPerDay } from './wear.js';

const $app = document.getElementById('app');
const DAY = 86400000;

// ---------- Hilfsfunktionen ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const sfmt = (v, d = 1) => v === null || v === undefined || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '±') + fmt(Math.abs(v), d);
const money = v => v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
// Beträge ausblenden (z. B. wenn man die App jemandem zeigt). Einstellung bleibt gespeichert.
const PRIVACY_KEY = 'watchbox.hideAmounts';
const amountsHidden = () => localStorage.getItem(PRIVACY_KEY) === '1';
const amount = v => amountsHidden() ? '•••• €' : money(v);
const pct = v => v === null || !Number.isFinite(v) ? '' : (v >= 0 ? '+' : '−') + Math.abs(v).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' %';
const hasNum = v => typeof v === 'number' && Number.isFinite(v);
const privacyButton = () => `<button class="icon-btn" id="privacy" aria-label="${amountsHidden() ? 'Beträge anzeigen' : 'Beträge ausblenden'}" title="${amountsHidden() ? 'Beträge und Seriennummern anzeigen' : 'Beträge und Seriennummern ausblenden'}">${amountsHidden() ? ICON.eyeOff : ICON.eye}</button>`;
function bindPrivacy() {
  document.getElementById('privacy')?.addEventListener('click', () => {
    localStorage.setItem(PRIVACY_KEY, amountsHidden() ? '0' : '1');
    render();
  });
}
/** Chrono24-Suche nach Referenznummer (oder Hersteller + Modell). */
function chrono24Url(w) {
  const q = (w.reference || [w.brand, w.model].filter(Boolean).join(' ')).trim();
  return q ? `https://www.chrono24.de/search/index.htm?dosearch=true&query=${encodeURIComponent(q)}` : null;
}
const date = s => s ? new Date(s).toLocaleDateString('de-DE') : '–';
const dateTime = t => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const parseNum = s => { if (s === null || s === undefined) return null; const t = String(s).trim().replace(/\s/g, '').replace(',', '.').replace('−', '-'); if (t === '') return null; const v = Number(t); return Number.isFinite(v) ? v : null; };
const inputNum = v => v === null || v === undefined ? '' : String(v).replace('.', ',');
const pad = n => String(n).padStart(2, '0');
const localInputValue = t => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };

function duration(days) {
  if (days === null || days === undefined) return '–';
  if (days < 1 / 24) return `${Math.round(days * 1440)} min`;
  if (days < 2) return `${fmt(days * 24, 1)} h`;
  return `${fmt(days, 1)} Tage`;
}

function watchTitle(w) { return w.name || [w.brand, w.model].filter(Boolean).join(' ') || 'Unbenannte Uhr'; }

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = msg;
  document.body.appendChild(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, 2200);
}

const ICON = {
  back: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  eye: '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeOff: '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2"/></svg>',
  external: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  watch: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/><path d="M12 9v3l2 1M9 6l1-4h4l1 4M9 18l1 4h4l1-4"/></svg>',
  sort: '<svg viewBox="0 0 24 24"><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></svg>',
  grip: '<svg viewBox="0 0 24 24"><path d="M5 9h14M5 15h14"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M6 15l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg>',
  stopwatch: '<svg viewBox="0 0 24 24"><circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2M10 2h4M19 6l1.5-1.5"/></svg>',
};

function header(title, { back = null, actions = '' } = {}) {
  return `<header class="bar">
    ${back ? `<a class="icon-btn" href="${back}" aria-label="Zurück">${ICON.back}</a>` : '<span class="logo">' + ICON.watch + '</span>'}
    <h1>${esc(title)}</h1>
    <div class="bar-actions">${actions}</div>
  </header>`;
}

// ---------- Router ----------
const routes = [
  [/^#?\/?$/, home],
  [/^#\/settings$/, settings],
  [/^#\/order$/, orderView],
  [/^#\/wear$/, wearView],
  [/^#\/wear\/new$/, () => wearForm(null)],
  [/^#\/wear\/([^/]+)$/, id => wearForm(id)],
  [/^#\/watch\/new$/, () => watchForm(null)],
  [/^#\/watch\/([^/]+)$/, watchDetail],
  [/^#\/watch\/([^/]+)\/edit$/, id => watchForm(id)],
  [/^#\/watch\/([^/]+)\/tg\/new$/, id => tgForm(id, null)],
  [/^#\/watch\/([^/]+)\/tg\/([^/]+)$/, (id, mid) => tgForm(id, mid)],
  [/^#\/watch\/([^/]+)\/tg$/, tgList],
  [/^#\/run\/([^/]+)$/, runDetail],
];

// ---------- Ungespeicherte Änderungen ----------
// Ein Formular meldet hier, wie es prüft, ob etwas geändert wurde, und wie es speichert.
let leaveGuard = null; // { isDirty: () => boolean, save: () => void }
let currentHash = location.hash || '#/';

function setLeaveGuard(g) { leaveGuard = g; }
/** Navigation nach Speichern/Löschen: ohne Rückfrage. */
function leaveTo(hash) { leaveGuard = null; location.hash = hash; }

function askLeave() {
  return new Promise(resolve => {
    const d = document.createElement('div');
    d.className = 'modal-back';
    d.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-labelledby="mTitle">
      <h2 id="mTitle">Änderungen speichern?</h2>
      <p class="muted small">Du hast Änderungen gemacht, die noch nicht gespeichert sind.</p>
      <div class="btnrow col">
        <button class="btn primary" data-a="save">Speichern</button>
        <button class="btn danger" data-a="discard">Verwerfen</button>
        <button class="btn ghost" data-a="stay">Weiter bearbeiten</button>
      </div></div>`;
    d.addEventListener('click', e => {
      const b = e.target.closest('button');
      const a = b ? b.dataset.a : (e.target === d ? 'stay' : null);
      if (!a) return;
      d.remove();
      resolve(a);
    });
    document.body.appendChild(d);
  });
}

async function onHashChange() {
  const target = location.hash || '#/';
  if (target === currentHash) return;
  if (leaveGuard && leaveGuard.isDirty()) {
    // Seite bleibt stehen; Adresse zurücksetzen (löst kein hashchange aus) und nachfragen.
    history.pushState(null, '', currentHash);
    const a = await askLeave();
    if (a === 'save') { leaveGuard.save(); return; }
    if (a === 'stay') return;
    leaveGuard = null;
    location.replace(target); // ersetzt den eben eingefügten Verlaufseintrag
    return;
  }
  render();
}
window.addEventListener('hashchange', onHashChange);
window.addEventListener('beforeunload', e => {
  if (leaveGuard && leaveGuard.isDirty()) { e.preventDefault(); e.returnValue = ''; }
});

async function render() {
  const h = location.hash || '#/';
  currentHash = h;
  leaveGuard = null;
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) {
      try { await fn(...m.slice(1)); } catch (e) { console.error(e); $app.innerHTML = header('Fehler', { back: '#/' }) + `<main><p class="card">${esc(e.message)}</p></main>`; }
      window.scrollTo(0, 0);
      return;
    }
  }
  location.hash = '#/';
}

// ---------- Übersicht ----------
/** Eigene Reihenfolge (Feld order); neue Uhren ohne order kommen ans Ende, nach Anlagedatum. */
function sortWatches(watches) {
  const o = w => (hasNum(w.order) ? w.order : Infinity);
  return watches.sort((a, b) => o(a) - o(b) || (a.createdAt || 0) - (b.createdAt || 0));
}

async function home() {
  const [watches, runs, wears] = await Promise.all([db.all('watches'), db.all('runs'), db.all('wears')]);
  sortWatches(watches);
  const worn = currentWear(wears);
  const wornWatch = worn && watches.find(w => w.id === worn.watchId);
  const total = watches.reduce((s, w) => s + (w.purchasePrice || 0), 0);
  const valued = watches.filter(w => hasNum(w.marketValue));
  const marketTotal = valued.reduce((s, w) => s + w.marketValue, 0);
  // Wertentwicklung nur über Uhren, für die Kaufpreis und Marktwert bekannt sind.
  const both = valued.filter(w => hasNum(w.purchasePrice) && w.purchasePrice > 0);
  const buyBoth = both.reduce((s, w) => s + w.purchasePrice, 0);
  const change = buyBoth ? (both.reduce((s, w) => s + w.marketValue, 0) / buyBoth - 1) * 100 : null;

  const cards = watches.map(w => {
    const wr = runs.filter(r => r.watchId === w.id);
    const last = latestRun(wr);
    const trend = accuracyTrend(wr);
    let runHtml = '<div class="muted small">Noch kein Messlauf</div>';
    if (last) {
      const a = last.a;
      runHtml = `<div class="run-sum">
        <div class="big ${rateClass(a.rate)}">${a.rate !== null ? sfmt(a.rate, 1) + '<small> s/Tag</small>' : '<small>läuft…</small>'}</div>
        <div class="muted small">${duration(a.durationDays)} · ${a.groups.length} Messzeitpunkte${a.sd !== null ? ` · σ ${fmt(a.sd, 2)} s` : ''}${!last.run.closed ? ' · <span class="live">aktiv</span>' : ''}</div>
      </div>`;
    }
    let trendHtml = '';
    if (trend.length >= 2) {
      const pts = trend.map(x => ({ x: x.a.end, y: x.a.rate }));
      const first = trend[0].a.rate, lastR = trend[trend.length - 1].a.rate;
      const better = Math.abs(lastR) < Math.abs(first);
      trendHtml = `<div class="trend">
        ${sparkline(pts)}
        <div class="small"><span class="muted">12 Monate:</span> ${sfmt(first)} → ${sfmt(lastR)} s/T
          <span class="badge ${better ? 'good' : 'warn'}">${better ? '▲ genauer' : '▼ ungenauer'}</span></div>
      </div>`;
    } else if (trend.length === 1) {
      trendHtml = '<div class="trend muted small">12-Monats-Verlauf ab dem zweiten Messlauf</div>';
    }
    const on = wornWatch === w;
    return `<div class="card-wrap"><a class="watch-card ${on ? 'worn' : ''}" href="#/watch/${w.id}">
      <div class="thumb">${w.image ? `<img src="${w.image}" alt="">` : ICON.watch}</div>
      <div class="wc-body">
        <div class="wc-brand">${esc(w.brand || '')}</div>
        <div class="wc-name">${esc(watchTitle(w))}</div>
        ${w.reference ? `<div class="muted small">Ref. ${esc(w.reference)}</div>` : ''}
        ${on ? `<div class="small"><span class="live">Am Arm</span> seit ${sinceText(worn.start)}</div>` : ''}
        ${valueHtml(w)}
        ${runHtml}
        ${trendHtml}
      </div>
    </a>
    <button class="btn small wear-btn" data-wear="${on ? '' : w.id}" aria-label="${esc(watchTitle(w))} ${on ? 'ablegen' : 'anlegen'}">${on ? 'Ablegen' : 'Anlegen'}</button></div>`;
  }).join('');

  const notice = watches.length ? await backup.backupNotice() : null;
  const noticeHtml = !notice || sessionStorage.getItem('watchbox.noticeLater') ? '' : notice.kind === 'permission'
    ? `<div class="notice"><div><b>Automatische Sicherung pausiert</b><span>Der Browser braucht deine Freigabe.</span></div>
        <button class="btn small primary" id="nGo">Freigeben</button><button class="icon-btn sm" id="nLater" aria-label="Später">✕</button></div>`
    : `<div class="notice"><div><b>Sicherung fällig</b><span>${notice.days ? `Letzte Sicherung vor ${notice.days} Tagen.` : 'Noch keine Sicherung vorhanden.'}</span></div>
        <button class="btn small primary" id="nGo">Jetzt sichern</button><button class="icon-btn sm" id="nLater" aria-label="Später">✕</button></div>`;
  $app.innerHTML = header('WatchBox', { actions: `${watches.length > 1 ? `<a class="icon-btn" href="#/order" aria-label="Reihenfolge ändern">${ICON.sort}</a>` : ''}${watches.length ? privacyButton() : ''}<a class="icon-btn" href="#/settings" aria-label="Einstellungen">${ICON.gear}</a>` }) + `
    <main>
      ${noticeHtml}
      ${watches.length ? `<div class="summary">
          <div><b>${watches.length}</b><span>${watches.length === 1 ? 'Uhr' : 'Uhren'}</span></div>
          <div><b>${amount(total)}</b><span>Kaufpreis gesamt</span></div>
          <div><b>${valued.length ? amount(marketTotal) : '–'}</b><span>Marktwert${valued.length && valued.length < watches.length ? ` (${valued.length} von ${watches.length})` : ''}${change !== null && !amountsHidden() ? ` <span class="chg ${change > 0.05 ? 'up' : change < -0.05 ? 'down' : 'flat'}">${change > 0.05 ? '▲' : change < -0.05 ? '▼' : ''} ${pct(change)}</span>` : ''}</span></div>
        </div>
        <a class="wear-row" href="#/wear">
          <div><b>${wornWatch ? esc(watchTitle(wornWatch)) : 'Keine Uhr am Arm'}</b>
            <span>${wornWatch ? `Am Arm seit ${sinceText(worn.start)}` : 'Auf der Kachel „Anlegen“ tippen'}</span></div>
          <span class="wear-go">Trageverhalten ›</span>
        </a>
        <div class="watch-list">${cards}</div>`
      : `<div class="empty">${ICON.watch}<h2>Deine Sammlung ist leer</h2><p class="muted">Lege deine erste Uhr an.</p></div>`}
    </main>
    <a class="fab" href="#/watch/new">${ICON.plus}<span>Uhr</span></a>`;
  bindPrivacy();
  document.querySelectorAll('[data-wear]').forEach(b => b.addEventListener('click', async () => {
    document.querySelectorAll('[data-wear]').forEach(x => { x.disabled = true; });
    const w = watches.find(x => x.id === b.dataset.wear);
    await setWorn(w ? w.id : null);
    toast(w ? `Am Arm: ${watchTitle(w)}` : 'Uhr abgelegt');
    const y = window.scrollY;
    await render();
    window.scrollTo(0, y);
  }));
  document.getElementById('nGo')?.addEventListener('click', async () => {
    const ok = notice.kind === 'permission' ? await backup.grantAndBackup() : await backup.exportManually();
    if (ok) toast('Gesichert');
    render();
  });
  document.getElementById('nLater')?.addEventListener('click', () => { sessionStorage.setItem('watchbox.noticeLater', '1'); render(); });
}

/** Marktwert mit kleinem Gewinn/Verlust gegenüber dem Kaufpreis (für die Kacheln der Übersicht). */
function valueHtml(w) {
  if (!hasNum(w.marketValue)) return '';
  if (amountsHidden()) return `<div class="wc-value">•••• €</div>`;
  let chg = '';
  if (hasNum(w.purchasePrice) && w.purchasePrice > 0) {
    const p = (w.marketValue / w.purchasePrice - 1) * 100;
    const cls = p > 0.05 ? 'up' : p < -0.05 ? 'down' : 'flat';
    const arrow = cls === 'up' ? '▲' : cls === 'down' ? '▼' : '';
    chg = ` <span class="chg ${cls}" aria-label="${p >= 0 ? 'Gewinn' : 'Verlust'} ${pct(p)}">${arrow} ${pct(p)}</span>`;
  }
  return `<div class="wc-value">${money(w.marketValue)}${chg}</div>`;
}

function rateClass(r) {
  if (r === null || r === undefined) return '';
  const a = Math.abs(r);
  return a <= 2 ? 'ok' : a <= 6 ? 'mid' : 'bad';
}

// ---------- Uhr anlegen / bearbeiten ----------
async function watchForm(id) {
  const w = id ? await db.get('watches', id) : { id: uid(), createdAt: Date.now() };
  if (!w) { location.hash = '#/'; return; }
  let image = w.image || null;
  let imageSource = w.imageSource || null; // unbeschnittenes Original, damit der Ausschnitt später änderbar bleibt
  let imageCrop = w.imageCrop || null;

  $app.innerHTML = header(id ? 'Uhr bearbeiten' : 'Neue Uhr', { back: id ? `#/watch/${id}` : '#/' }) + `
    <main>
      <form id="f" class="form">
        <label class="photo" id="photo">
          <div class="photo-inner"></div>
          <input type="file" accept="image/*" id="img" hidden>
        </label>
        <div class="photo-actions" id="photoActions"></div>
        <div class="field"><label>Bezeichnung</label><input name="name" value="${esc(w.name)}" placeholder="z. B. Meine Speedy"></div>
        <div class="row2">
          <div class="field"><label>Hersteller</label><input name="brand" value="${esc(w.brand)}" placeholder="z. B. Omega"></div>
          <div class="field"><label>Modellname</label><input name="model" value="${esc(w.model)}" placeholder="z. B. Speedmaster"></div>
        </div>
        <div class="row2">
          <div class="field"><label>Referenznummer</label><input name="reference" value="${esc(w.reference)}"></div>
          <div class="field"><label>Seriennummer</label><input name="serialNumber" value="${esc(w.serialNumber)}" autocomplete="off"></div>
        </div>
        <div class="row2">
          <div class="field"><label>Kaufpreis (€)</label><input name="purchasePrice" inputmode="decimal" value="${inputNum(w.purchasePrice)}"></div>
          <div class="field"><label>Kaufdatum</label><input type="date" name="purchaseDate" value="${esc(w.purchaseDate)}"></div>
        </div>
        <div class="row2">
          <div class="field"><label>Aktueller Marktwert (€)</label><input name="marketValue" inputmode="decimal" value="${inputNum(w.marketValue)}"></div>
          <div class="field"><label>Stand</label><input type="date" name="marketValueDate" value="${esc(w.marketValueDate)}"></div>
        </div>
        <a class="link c24" id="c24" target="_blank" rel="noopener" hidden>${ICON.external} Marktpreise auf Chrono24 ansehen</a>
        <div class="field"><label>Herstellungsdatum</label><input type="text" name="manufactureDate" value="${esc(w.manufactureDate)}" placeholder="z. B. 2019 oder 03/2019"></div>
        <div class="field"><label>Kaliber / Notizen</label><textarea name="notes" rows="3">${esc(w.notes)}</textarea></div>
        <button class="btn primary" type="submit">Speichern</button>
      </form>
    </main>`;

  const inp = document.getElementById('img');
  const showPhoto = () => {
    document.querySelector('#photo .photo-inner').innerHTML = image
      ? `<img src="${image}" alt="">` : `${ICON.watch}<span>Foto hinzufügen</span>`;
    const acts = document.getElementById('photoActions');
    acts.innerHTML = image ? `
      ${imageSource ? '<button type="button" class="btn small" data-p="crop">Ausschnitt ändern</button>' : ''}
      <button type="button" class="btn small" data-p="new">Anderes Foto</button>
      <button type="button" class="btn small danger ghost" data-p="rm">Entfernen</button>` : '';
  };
  const editCrop = async () => {
    const r = await cropImage(imageSource, imageCrop);
    if (!r) return false;
    image = r.image; imageCrop = r.crop;
    showPhoto();
    return true;
  };
  document.getElementById('photoActions').addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.p === 'crop') editCrop();
    if (b.dataset.p === 'new') inp.click();
    if (b.dataset.p === 'rm') { image = imageSource = imageCrop = null; showPhoto(); }
  });
  inp.addEventListener('change', async () => {
    const file = inp.files[0];
    inp.value = '';
    if (!file) return;
    const prev = { imageSource, imageCrop };
    imageSource = await resizeImage(file, 2000);
    imageCrop = null;
    // Abgebrochen: vorheriges Foto bleibt unverändert.
    if (!await editCrop()) ({ imageSource, imageCrop } = prev);
  });
  showPhoto();
  // Chrono24-Link folgt der eingegebenen Referenz; Stand-Datum setzt sich bei neuem Marktwert auf heute.
  const form = document.getElementById('f');
  const c24 = document.getElementById('c24');
  const updC24 = () => {
    const url = chrono24Url({ reference: form.reference.value, brand: form.brand.value, model: form.model.value });
    c24.hidden = !url;
    if (url) c24.href = url;
  };
  ['reference', 'brand', 'model'].forEach(n => form[n].addEventListener('input', updC24));
  updC24();
  form.marketValue.addEventListener('change', () => {
    const d = new Date();
    form.marketValueDate.value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  });
  const snapshot = () => JSON.stringify([[...new FormData(form)], image, imageCrop]);
  const initial = snapshot();
  setLeaveGuard({ isDirty: () => snapshot() !== initial, save: () => form.requestSubmit() });
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    Object.assign(w, {
      name: f.get('name').trim(), brand: f.get('brand').trim(), model: f.get('model').trim(),
      reference: f.get('reference').trim(), serialNumber: f.get('serialNumber').trim(), purchasePrice: parseNum(f.get('purchasePrice')),
      marketValue: parseNum(f.get('marketValue')), marketValueDate: f.get('marketValueDate'),
      purchaseDate: f.get('purchaseDate'), manufactureDate: f.get('manufactureDate').trim(),
      notes: f.get('notes').trim(), image, imageSource, imageCrop,
    });
    await db.put('watches', w);
    leaveTo(`#/watch/${w.id}`);
  });
}

function resizeImage(file, max) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = reject;
    img.src = url;
  });
}

// ---------- Uhr-Detail ----------
async function watchDetail(id) {
  const w = await db.get('watches', id);
  if (!w) { location.hash = '#/'; return; }
  const [ms, runs] = await Promise.all([db.byWatch('measurements', id), db.byWatch('runs', id)]);
  ms.sort((a, b) => b.date - a.date);
  const runInfos = runs.map(r => ({ run: r, a: analyzeRun(r) }))
    .sort((x, y) => (y.a.end ?? y.run.createdAt) - (x.a.end ?? x.run.createdAt));
  const trend = accuracyTrend(runs);

  const info = [
    ['Hersteller', w.brand], ['Modell', w.model], ['Referenz', w.reference],
    // Seriennummer ist vertraulich (Diebstahl, Fälschungen) und wird wie die Beträge ausgeblendet.
    ['Seriennummer', w.serialNumber ? (amountsHidden() ? '••••••' : w.serialNumber) : ''],
    ['Kaufpreis', hasNum(w.purchasePrice) ? amount(w.purchasePrice) : ''],
    ['Kaufdatum', w.purchaseDate ? date(w.purchaseDate) : ''],
    ['Marktwert', hasNum(w.marketValue) ? amount(w.marketValue) + (w.marketValueDate ? ` (Stand ${date(w.marketValueDate)})` : '') : ''],
    ['Entwicklung', hasNum(w.marketValue) && hasNum(w.purchasePrice) && w.purchasePrice > 0 && !amountsHidden() ? pct((w.marketValue / w.purchasePrice - 1) * 100) : ''],
    ['Herstellung', w.manufactureDate],
  ].filter(([, v]) => v);
  const c24url = chrono24Url(w);

  $app.innerHTML = header(watchTitle(w), {
    back: '#/',
    actions: `${privacyButton()}<a class="icon-btn" href="#/watch/${id}/edit" aria-label="Bearbeiten">${ICON.edit}</a>`,
  }) + `
    <main>
      ${w.image ? `<div class="hero"><img src="${w.image}" alt=""></div>` : ''}
      <section class="card">
        <dl class="info">${info.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${w.notes ? `<p class="notes">${esc(w.notes)}</p>` : ''}
        ${c24url ? `<a class="link c24" href="${c24url}" target="_blank" rel="noopener">${ICON.external} Marktpreise auf Chrono24 ansehen</a>` : ''}
      </section>

      <section class="card">
        <div class="sec-h"><h2>Messläufe</h2><button class="btn small" id="newrun">${ICON.plus} Neuer Lauf</button></div>
        ${trend.length >= 2 ? '<div id="trendchart" class="chartbox"></div>' : ''}
        ${runInfos.length ? `<div class="list">${runInfos.map(({ run, a }) => `
          <a class="list-item" href="#/run/${run.id}">
            <div><div class="li-t">${esc(run.name || 'Messlauf')} ${!run.closed ? '<span class="live">aktiv</span>' : ''}</div>
              <div class="muted small">${a.start ? date(a.start) : date(run.createdAt)} · ${duration(a.durationDays)} · ${a.groups.length} Messzeitpunkte</div></div>
            <div class="li-v"><b class="${rateClass(a.rate)}">${a.rate !== null ? sfmt(a.rate) : '–'}</b><span class="muted small">s/Tag${a.sd !== null ? ` · σ ${fmt(a.sd, 2)}` : ''}</span></div>
          </a>`).join('')}</div>`
        : '<p class="muted small">Ein Messlauf vergleicht die Anzeige der Uhr über Tage hinweg mit der Referenzzeit und berechnet daraus die Gangabweichung.</p>'}
      </section>

      <section class="card">
        <div class="sec-h"><h2>Zeitwaage</h2><a class="btn small" href="#/watch/${id}/tg/new">${ICON.plus} Messung</a></div>
        ${ms.length ? `<div class="seg" id="tgmetric">
            <button data-m="rate" class="on">Gang</button><button data-m="amp">Amplitude</button><button data-m="beat">Beat Error</button>
          </div>
          <label class="check small"><input type="checkbox" id="allpos"> alle Lagen einzeln</label>
          <div id="tgchart" class="chartbox"></div>
          <div class="list">${ms.slice(0, 5).map(m => tgItem(id, m)).join('')}</div>
          ${ms.length > 5 ? `<a class="link" href="#/watch/${id}/tg">Alle ${ms.length} Messungen</a>` : ''}`
        : '<p class="muted small">Trage hier die Werte deiner Zeitwaage je Lage ein (Gang, Beat Error, Amplitude).</p>'}
      </section>

      <button class="btn danger ghost" id="delwatch">${ICON.trash} Uhr löschen</button>
    </main>`;

  document.getElementById('newrun').addEventListener('click', async () => {
    const n = runs.length + 1;
    const run = { id: uid(), watchId: id, name: `Messlauf ${n}`, createdAt: Date.now(), closed: false, points: [] };
    // Vorherige aktive Läufe dieser Uhr abschließen: der neue ist der aktuellste.
    for (const r of runs) if (!r.closed) { r.closed = true; await db.put('runs', r); }
    await db.put('runs', run);
    location.hash = `#/run/${run.id}`;
  });
  bindPrivacy();
  document.getElementById('delwatch').addEventListener('click', async () => {
    if (!confirm(`„${watchTitle(w)}“ mit allen Messungen und Messläufen löschen?`)) return;
    await db.deleteWatch(id);
    location.hash = '#/';
  });

  if (trend.length >= 2) {
    timeChart(document.getElementById('trendchart'), {
      series: [{ name: 'Gangabweichung je Lauf', color: SERIES[0], points: trend.map(x => ({ x: x.a.end, y: x.a.rate })) }],
      yUnit: 's/Tag', yUnitShort: 's/T', zeroLine: true, height: 160,
      tooltip: (x, rows) => { const t = trend.find(t => t.a.end === x); return `<div class="tt-h">${esc(t.run.name)} · ${date(x)}</div><div class="tt-r">Gang<b>${sfmt(t.a.rate)} s/T</b></div><div class="tt-r">Streuung<b>${fmt(t.a.sd, 2)} s</b></div><div class="tt-r">Dauer<b>${duration(t.a.durationDays)}</b></div>`; },
    });
  }
  if (ms.length) setupTgChart(ms);
}

function tgItem(watchId, m) {
  const s = summarizeMeasurement(m);
  return `<a class="list-item" href="#/watch/${watchId}/tg/${m.id}">
    <div><div class="li-t">${dateTime(m.date)}</div>
      <div class="muted small">${s.count} Lagen${s.delta !== null ? ` · Δ ${fmt(s.delta, 0)} s/T` : ''}${s.amp !== null ? ` · ${fmt(s.amp, 0)}°` : ''}${s.beat !== null ? ` · ${fmt(s.beat, 1)} ms` : ''}</div></div>
    <div class="li-v"><b class="${rateClass(s.rate)}">${sfmt(s.rate)}</b><span class="muted small">s/Tag Ø</span></div>
  </a>`;
}

function setupTgChart(ms) {
  const box = document.getElementById('tgchart');
  const seg = document.getElementById('tgmetric');
  const all = document.getElementById('allpos');
  let metric = 'rate';
  const META = {
    rate: { unit: 's/Tag', short: 's/T', key: 'rate', digits: 1, zero: true },
    amp: { unit: 'Grad', short: '°', key: 'amp', digits: 0 },
    beat: { unit: 'ms', short: 'ms', key: 'beat', digits: 1 },
  };
  const draw = () => {
    const meta = META[metric];
    let series;
    if (all.checked) {
      series = POSITIONS.map((p, i) => ({
        name: p, color: SERIES[i],
        points: ms.filter(m => Number.isFinite(m.positions?.[p]?.[meta.key])).map(m => ({ x: m.date, y: m.positions[p][meta.key] })),
      })).filter(s => s.points.length);
    } else {
      series = [{ name: 'Mittel über alle Lagen', color: SERIES[0], points: ms.map(m => ({ x: m.date, y: summarizeMeasurement(m)[meta.key] })).filter(p => p.y !== null) }];
      if (metric === 'rate') {
        const d = ms.map(m => ({ x: m.date, y: summarizeMeasurement(m).delta })).filter(p => p.y !== null);
        if (d.length) series.push({ name: 'Δ max. Lagendifferenz', color: SERIES[1], points: d });
      }
    }
    timeChart(box, { series, yUnit: meta.unit, yUnitShort: meta.short, yDigits: meta.digits, zeroLine: meta.zero, height: 200 });
  };
  seg.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    metric = b.dataset.m;
    seg.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
    draw();
  });
  all.addEventListener('change', draw);
  draw();
}

async function tgList(id) {
  const w = await db.get('watches', id);
  const ms = (await db.byWatch('measurements', id)).sort((a, b) => b.date - a.date);
  $app.innerHTML = header('Zeitwaage – ' + watchTitle(w), { back: `#/watch/${id}` }) +
    `<main><section class="card"><div class="list">${ms.map(m => tgItem(id, m)).join('')}</div></section></main>`;
}

// ---------- Zeitwaagen-Messung ----------
async function tgForm(watchId, mid) {
  const w = await db.get('watches', watchId);
  const m = mid ? await db.get('measurements', mid) : { id: uid(), watchId, date: Date.now(), positions: {} };
  if (!w || !m) { location.hash = `#/watch/${watchId}`; return; }

  $app.innerHTML = header(mid ? 'Messung bearbeiten' : 'Neue Zeitwaagen-Messung', { back: `#/watch/${watchId}` }) + `
    <main>
      <form id="f" class="form">
        <div class="field"><label>Datum & Uhrzeit</label><input type="datetime-local" name="date" value="${localInputValue(m.date)}" required></div>
        <div class="tg-table">
          <div class="tg-h"><span>Lage</span><span>Gang<br><small>s/Tag</small></span><span>Beat Err.<br><small>ms</small></span><span>Ampl.<br><small>Grad</small></span></div>
          ${POSITIONS.map(p => {
            const e = m.positions[p] || {};
            return `<div class="tg-r" title="${esc(POSITION_LABELS[p])}">
              <span class="pos">${p}</span>
              <input name="${p}-rate" class="kp" value="${inputNum(e.rate)}" placeholder="–" autocomplete="off">
              <input name="${p}-beat" class="kp" value="${inputNum(e.beat)}" placeholder="–" autocomplete="off">
              <input name="${p}-amp" class="kp" value="${inputNum(e.amp)}" placeholder="–" autocomplete="off">
            </div>`;
          }).join('')}
        </div>
        <p class="muted small">CH = Zifferblatt oben, CB = Zifferblatt unten, 12H/3H/6H/9H = die jeweilige Ziffer zeigt nach oben. Leere Lagen werden ignoriert. Feld antippen, Wert eingeben, „Weiter“ springt zum nächsten Feld; ± macht den Gang negativ.</p>
        <div class="field"><label>Notiz</label><input name="notes" value="${esc(m.notes)}" placeholder="z. B. Vollaufzug, nach 24 h"></div>
        <button class="btn primary" type="submit">Speichern</button>
        ${mid ? `<button class="btn danger ghost" type="button" id="del">${ICON.trash} Messung löschen</button>` : ''}
      </form>
    </main>`;

  const UNITS = { rate: ['Gang', 's/Tag'], beat: ['Beat Error', 'ms'], amp: ['Amplitude', 'Grad'] };
  const kpInputs = [...document.querySelectorAll('input.kp')];
  const keypad = attachKeypad(kpInputs, inp => {
    const [pos, kind] = inp.name.split('-');
    return { label: `${pos} · ${UNITS[kind][0]} (${UNITS[kind][1]})`, negative: kind === 'rate', decimal: kind !== 'amp' };
  });
  // Neue Messung: gleich mit dem ersten Feld beginnen.
  if (!mid) keypad.open(kpInputs[0]);
  const tgFormEl = document.getElementById('f');
  const snapshot = () => JSON.stringify([...new FormData(tgFormEl)]);
  const initial = snapshot();
  setLeaveGuard({ isDirty: () => snapshot() !== initial, save: () => tgFormEl.requestSubmit() });

  document.getElementById('f').addEventListener('submit', async e => {
    e.preventDefault();
    keypad.close();
    const f = new FormData(e.target);
    const positions = {};
    for (const p of POSITIONS) {
      const entry = { rate: parseNum(f.get(`${p}-rate`)), beat: parseNum(f.get(`${p}-beat`)), amp: parseNum(f.get(`${p}-amp`)) };
      if (entry.rate !== null || entry.beat !== null || entry.amp !== null) positions[p] = entry;
    }
    if (!Object.keys(positions).length) { toast('Bitte mindestens eine Lage ausfüllen.'); return; }
    Object.assign(m, { date: new Date(f.get('date')).getTime(), positions, notes: f.get('notes').trim() });
    await db.put('measurements', m);
    leaveTo(`#/watch/${watchId}`);
  });
  document.getElementById('del')?.addEventListener('click', async () => {
    if (!confirm('Diese Messung löschen?')) return;
    await db.del('measurements', m.id);
    leaveTo(`#/watch/${watchId}`);
  });
}

// ---------- Messlauf ----------
async function runDetail(id) {
  const run = await db.get('runs', id);
  if (!run) { location.hash = '#/'; return; }
  const w = await db.get('watches', run.watchId);
  const a = analyzeRun(run);
  const pts = [...run.points].sort((x, y) => x.t - y.t);

  $app.innerHTML = header(run.name || 'Messlauf', { back: `#/watch/${run.watchId}` }) + `
    <main>
      <div class="muted small center">${esc(watchTitle(w))}${run.closed ? ' · abgeschlossen' : ' · <span class="live">aktiv</span>'}</div>
      <div class="tiles">
        <div class="tile"><span>Gangabweichung</span><b class="${rateClass(a.rate)}">${a.rate !== null ? sfmt(a.rate, 2) : '–'}</b><small>s/Tag</small></div>
        <div class="tile"><span>Streuung (σ)</span><b>${a.sd !== null ? fmt(a.sd, 2) : '–'}</b><small>s um die Ausgleichsgerade</small>
          ${a.residualMax !== null && a.groups.length > 2 ? `<div class="minmax" title="Größte Abweichung über und unter der Ausgleichsgeraden">Max/Min <span class="nw"><b>${sfmt(a.residualMax, 2)} / ${sfmt(a.residualMin, 2)}</b> s</span></div>` : ''}</div>
        <div class="tile"><span>Dauer</span><b>${duration(a.durationDays).split(' ')[0]}</b><small>${duration(a.durationDays).split(' ')[1] || ''}</small></div>
        <div class="tile"><span>Messzeitpunkte</span><b>${a.groups.length}</b><small>${a.n} Messungen${a.lastOffset !== null ? ' · zuletzt ' + sfmt(a.lastOffset, 1) + ' s' : ''}</small></div>
      </div>

      ${!run.closed ? `<button class="btn primary huge" id="measure">${ICON.stopwatch} Zeit messen</button>` : ''}

      ${a.n ? `<section class="card">
        <h2>Abweichung über die Zeit</h2>
        <div id="runchart" class="chartbox"></div>
        <p class="muted small">Abweichung der Uhr zur Referenzzeit. Mehrere Messungen innerhalb von 10 Minuten werden zu einem Messzeitpunkt gemittelt; die Ausgleichsgerade geht durch diese Mittelwerte. Ihre Steigung ist die Gangabweichung pro Tag.</p>
      </section>` : `<section class="card"><p>So funktioniert es:</p><ol class="small steps">
          <li>Tippe auf <b>Zeit messen</b>. Die App zeigt eine Uhrzeit etwa 10 Sekunden in der Zukunft.</li>
          <li>Beobachte deine Uhr und tippe genau dann, wenn sie diese Zeit anzeigt.</li>
          <li>Tippe am besten 3–5 Mal hintereinander. Messungen innerhalb von 10 Minuten werden gemittelt, das gleicht die Reaktionszeit aus.</li>
          <li>Wiederhole das über Stunden oder Tage, so oft du willst. Ab zwei Messzeitpunkten berechnet die App den Gang.</li>
          <li>Stelle die Uhr während eines Laufs nicht. Nach dem Stellen einen neuen Lauf beginnen.</li>
        </ol></section>`}

      ${a.n ? `<section class="card">
        <h2>Messzeitpunkte</h2>
        <div class="list">${a.groups.map(g => `
          <div class="group">
            <div class="list-item">
              <div><div class="li-t">${dateTime(g.t)}</div>
                <div class="muted small">${g.n > 1 ? `Mittel aus ${g.n} Messungen · ±${fmt(g.spread, 2)} s` : '1 Messung'}${g.residual !== undefined ? ` · Residuum ${sfmt(g.residual, 2)} s` : ''}</div></div>
              <div class="li-v row"><b>${sfmt(g.offset, 2)} s</b>${g.n === 1 ? `<button class="icon-btn sm" data-del="${g.points[0].t}" aria-label="Messung löschen">${ICON.trash}</button>` : ''}</div>
            </div>
            ${g.n > 1 ? `<div class="sub">${g.points.map(p => `
              <div class="sub-item"><span class="muted small">${new Date(p.t).toLocaleTimeString('de-DE')}</span>
                <span class="row"><span class="small">${sfmt(p.offset, 2)} s</span><button class="icon-btn sm" data-del="${p.t}" aria-label="Messung löschen">${ICON.trash}</button></span></div>`).join('')}
            </div>` : ''}
          </div>`).reverse().join('')}</div>
      </section>` : ''}

      <section class="card">
        <div class="field"><label>Name</label><input id="rname" value="${esc(run.name)}"></div>
        <div class="field"><label>Notiz</label><input id="rnotes" value="${esc(run.notes)}" placeholder="z. B. nachts Krone oben"></div>
        <div class="btnrow">
          <button class="btn" id="toggle">${run.closed ? 'Lauf wieder öffnen' : 'Lauf abschließen'}</button>
          <button class="btn danger ghost" id="delrun">${ICON.trash} Löschen</button>
        </div>
      </section>
    </main>`;

  if (a.n) {
    const series = [{ name: 'Messzeitpunkt (Mittel)', color: SERIES[0], points: a.groups.map(g => ({ x: g.t, y: g.offset })) }];
    if (a.groups.some(g => g.n > 1)) {
      series.push({ name: 'Einzelmessung', color: 'var(--text-2)', noLine: true, small: true, noTooltip: true, points: pts.map(p => ({ x: p.t, y: p.offset })) });
    }
    if (a.rate !== null) {
      series.push({
        name: 'Ausgleichsgerade', color: 'var(--text-2)', dashed: true, noMarkers: true, noTooltip: true,
        points: [{ x: a.start, y: a.intercept }, { x: a.end, y: a.intercept + a.rate * a.durationDays }],
      });
    }
    timeChart(document.getElementById('runchart'), { series, yUnit: 'Sekunden', yUnitShort: 's', yDigits: 2, height: 220, zeroLine: true, night: { from: 0, to: 8 } });
  }

  const save = async () => {
    run.name = document.getElementById('rname').value.trim() || run.name;
    run.notes = document.getElementById('rnotes').value.trim();
    await db.put('runs', run);
  };
  document.getElementById('rname').addEventListener('change', save);
  document.getElementById('rnotes').addEventListener('change', save);
  document.getElementById('measure')?.addEventListener('click', () => timingSession(run));
  document.getElementById('toggle').addEventListener('click', async () => {
    run.closed = !run.closed;
    if (!run.closed) {
      // Nur ein aktiver Lauf je Uhr.
      for (const r of await db.byWatch('runs', run.watchId)) if (r.id !== run.id && !r.closed) { r.closed = true; await db.put('runs', r); }
    }
    await db.put('runs', run); render();
  });
  document.getElementById('delrun').addEventListener('click', async () => {
    if (!confirm('Diesen Messlauf mit allen Messpunkten löschen?')) return;
    await db.del('runs', run.id);
    location.hash = `#/watch/${run.watchId}`;
  });
  $app.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    if (!confirm('Diesen Messpunkt löschen?')) return;
    const t = Number(b.dataset.del);
    run.points = run.points.filter(p => p.t !== t);
    await db.put('runs', run); render();
  }));
}

/**
 * Zeitmessung: Die App nennt eine Zielzeit (Uhrzeit der Uhr) ca. 10 s in der Zukunft.
 * Der Nutzer tippt, wenn die Uhr diese Zeit anzeigt. Offset = Zielzeit − Referenzzeit beim Tippen.
 * Positiver Offset: die Uhr geht vor.
 */
function timingSession(run) {
  const ov = document.createElement('div');
  ov.className = 'overlay';
  document.body.appendChild(ov);
  let target = null;
  let armed = false;
  let lastAdded = null;
  let missTimer = null;
  let expectedOffset = 0; // geschätzte aktuelle Abweichung der Uhr in s
  const MIN_LEAD = 3000;  // Zielzeit muss mindestens so weit in der Zukunft liegen (ms)
  const watchNow = () => Date.now() + expectedOffset * 1000;

  const newTarget = (extraSec = 0) => {
    expectedOffset = predictOffset(run, Date.now());
    // Ziel: volle 5 Sekunden, mindestens 7 s Vorlauf (7–12 s).
    target = Math.ceil((watchNow() + 7000 + extraSec * 1000) / 5000) * 5000;
    armed = true;
    show();
  };

  const show = () => {
    const d = new Date(target);
    clearTimeout(missTimer);
    ov.innerHTML = `
      <button class="ov-close" aria-label="Schließen">✕</button>
      <div class="ov-label">Tippe, wenn deine Uhr anzeigt:</div>
      <div class="ov-shift">
        <button class="btn" id="minus" aria-label="Zielzeit 5 Sekunden früher">−5 s</button>
        <div class="ov-time">${pad(d.getHours())}:${pad(d.getMinutes())}<span>:${pad(d.getSeconds())}</span></div>
        <button class="btn" id="plus" aria-label="Zielzeit 5 Sekunden später">+5 s</button>
      </div>
      <button class="tap" id="tap">JETZT</button>
      <button class="link" id="later">Zu knapp – neue Zielzeit</button>`;
    ov.querySelector('.ov-close').onclick = () => close();
    ov.querySelector('#later').onclick = () => newTarget(10);
    const minus = ov.querySelector('#minus');
    const canEarlier = () => target - 5000 - watchNow() >= MIN_LEAD;
    minus.disabled = !canEarlier();
    // Der Knopf wird gesperrt, sobald 5 s früher nicht mehr erreichbar wäre.
    const lock = setInterval(() => { if (!minus.isConnected) clearInterval(lock); else minus.disabled = !canEarlier(); }, 250);
    minus.onclick = () => { if (canEarlier()) { target -= 5000; show(); } };
    ov.querySelector('#plus').onclick = () => { target += 5000; show(); };
    const tap = ov.querySelector('#tap');
    tap.addEventListener('pointerdown', press, { once: true });
    // Hinweis, falls offensichtlich verpasst.
    missTimer = setTimeout(() => {
      const l = ov.querySelector('#later');
      if (l) l.textContent = 'Verpasst? Neue Zielzeit';
    }, 45000);
  };

  const press = async ev => {
    if (!armed) return;
    const t = Date.now();
    ev?.preventDefault?.();
    armed = false;
    clearTimeout(missTimer);
    navigator.vibrate?.(30);
    const offset = (target - t) / 1000;
    const expected = run.points.length >= 2 ? predictOffset(run, t) : null;
    // Innerhalb einer Messserie (letzte Messung < 10 min her) strenger prüfen als über Tage.
    const lastT = run.points.length ? Math.max(...run.points.map(p => p.t)) : 0;
    const inBurst = t - lastT <= GROUP_GAP_MS;
    const outlier = expected !== null && Math.abs(offset - expected) > (inBurst ? 3 : 5);
    const point = { t, offset: Math.round(offset * 1000) / 1000 };
    run.points.push(point);
    await db.put('runs', run);
    lastAdded = point;
    const a = analyzeRun(run);
    const g = a.groups[a.groups.length - 1];
    ov.innerHTML = `
      <div class="ov-label">Gespeichert</div>
      <div class="ov-result ${outlier ? 'bad' : ''}">${sfmt(offset, 2)} s</div>
      <div class="muted">${offset >= 0 ? 'Die Uhr geht vor.' : 'Die Uhr geht nach.'}
        ${g.n > 1 ? `<br>Mittel dieser Serie: <b>${sfmt(g.offset, 2)} s</b> aus ${g.n} Messungen (±${fmt(g.spread, 2)} s)` : '<br>Für ein genaueres Ergebnis gleich noch 2–4 Mal messen.'}
        ${a.rate !== null ? `<br>Lauf bisher: <b>${sfmt(a.rate, 2)} s/Tag</b> aus ${a.groups.length} Messzeitpunkten` : ''}</div>
      ${outlier ? `<div class="warnbox">Erwartet waren etwa ${sfmt(expected, 1)} s. Zu früh oder zu spät getippt? Dann „Rückgängig“.</div>` : ''}
      <div class="btnrow col">
        <button class="btn primary" id="again">Noch eine Messung</button>
        <button class="btn" id="done">Fertig</button>
        <button class="link danger" id="undo">Rückgängig</button>
      </div>`;
    ov.querySelector('#again').onclick = () => newTarget();
    ov.querySelector('#done').onclick = () => close();
    ov.querySelector('#undo').onclick = async () => {
      run.points = run.points.filter(p => p !== lastAdded);
      await db.put('runs', run);
      toast('Messung verworfen');
      newTarget();
    };
  };

  const key = e => { if ((e.code === 'Space' || e.code === 'Enter') && armed) { e.preventDefault(); press(e); } if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  const onNav = () => close(false);
  window.addEventListener('hashchange', onNav);

  function close(rerender = true) {
    clearTimeout(missTimer);
    document.removeEventListener('keydown', key);
    window.removeEventListener('hashchange', onNav);
    ov.remove();
    if (rerender) render();
  }

  newTarget();
}

// ---------- Trageverhalten ----------
const hm = t => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
/** „heute, 08:15“, „gestern, 08:15“ oder „12.05.2026, 08:15“ */
function sinceText(t) {
  const y = new Date(); y.setDate(y.getDate() - 1);
  const k = dayKey(t);
  return `${k === dayKey(Date.now()) ? 'heute' : k === dayKey(y) ? 'gestern' : date(t)}, ${hm(t)}`;
}
const dayText = k => k.split('-').reverse().join('.');
const daysText = n => `${n} ${n === 1 ? 'Tag' : 'Tage'}`;
const WEAR_PERIOD = 'watchbox.wear.period';
const WEAR_RANGE = 'watchbox.wear.range';

function costHtml(r) {
  const c = costPerDay(r.watch, r.total);
  if (c === null) return '';
  if (amountsHidden()) return '<div class="small muted">•••• € pro Tragetag</div>';
  const eur = Math.abs(c).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  if (Math.abs(c) < 0.005) return '<div class="small muted">Wert unverändert</div>';
  return `<div class="small muted">${c > 0 ? 'Wertverlust' : 'Wertgewinn'} <b class="${c > 0 ? 'bad' : 'ok'}">${eur}</b> pro Tragetag</div>`;
}

async function wearView() {
  const [watches, wears] = await Promise.all([db.all('watches'), db.all('wears')]);
  sortWatches(watches);
  const key = localStorage.getItem(WEAR_PERIOD) || 'ytd';
  let range = periodRange(key);
  if (key === 'custom') {
    try { range = { ...periodRange('1m'), ...JSON.parse(localStorage.getItem(WEAR_RANGE) || '{}') }; } catch { range = periodRange('1m'); }
  }
  const st = wearStats(watches, wears, range);
  const max = Math.max(1, ...st.rows.map(r => r.days));
  const byId = Object.fromEntries(watches.map(w => [w.id, w]));
  const entries = wears.filter(e => byId[e.watchId]
    && (!range.from || dayKey(e.end ?? Date.now()) >= range.from) && dayKey(e.start) <= range.to)
    .sort((a, b) => b.start - a.start);
  const entryHtml = e => `<a class="list-item" href="#/wear/${e.id}">
      <div><div class="li-t">${esc(watchTitle(byId[e.watchId]))}</div>
        <div class="muted small">${dateTime(e.start)} – ${e.end === null ? '<span class="live">am Arm</span>' : dayKey(e.start) === dayKey(e.end) ? hm(e.end) : dateTime(e.end)}</div></div>
      <div class="li-v"><b>${duration(((e.end ?? Date.now()) - e.start) / DAY)}</b></div></a>`;
  const anyCost = st.rows.some(r => costPerDay(r.watch, r.total) !== null);

  $app.innerHTML = header('Trageverhalten', { back: '#/', actions: privacyButton() }) + `
    <main>
      <div class="seg" id="wp">${PERIODS.map(([k, t]) => `<button data-p="${k}" class="${k === key ? 'on' : ''}" aria-pressed="${k === key}">${t}</button>`).join('')}</div>
      ${key === 'custom' ? `<div class="row2">
        <div class="field"><label for="wfrom">Von</label><input type="date" id="wfrom" value="${range.from}" max="${dayKey(Date.now())}"></div>
        <div class="field"><label for="wto">Bis</label><input type="date" id="wto" value="${range.to}" max="${dayKey(Date.now())}"></div>
      </div>` : ''}
      <section class="card wear-card">
        <h2>Tragetage</h2>
        ${!st.first ? '<p class="muted small">Noch nichts erfasst. Tippe in der Übersicht auf „Anlegen“ oder trage unten etwas nach.</p>' : `
        <p class="muted small">${st.calendarDays ? `An ${st.wornDays} von ${daysText(st.calendarDays).replace('Tage', 'Tagen')} eine Uhr getragen` : 'In diesem Zeitraum ist nichts erfasst'}. Aufzeichnung seit ${dayText(st.first)}.</p>
        <div class="wear-stats">${st.rows.map(r => `<a class="ws ${r.days ? '' : 'none'}" href="#/watch/${r.watch.id}">
          <div class="ws-h"><span class="ws-n">${esc(watchTitle(r.watch))}</span><span class="ws-v">${r.days ? `<b>${daysText(r.days)}</b> · ${fmt(r.share, 0)} %` : 'nicht getragen'}</span></div>
          ${r.days ? `<div class="ws-bar"><i style="width:${(r.days / max * 100).toFixed(1)}%"></i></div>`
            : `<div class="small muted">${r.last ? `zuletzt am ${dayText(r.last)}` : 'noch nie erfasst'}</div>`}
          ${costHtml(r)}
        </a>`).join('')}</div>`}
        <p class="muted small">Beim Wechsel zählt der Tag für die neue Uhr, sobald du sie 1 Stunde trägst. Für die vorherige zählt er nur, wenn du nach 12 Uhr wechselst.${anyCost ? ' Pro Tragetag: Kaufpreis minus Marktwert, geteilt durch alle erfassten Tragetage, unabhängig vom gewählten Zeitraum.' : ''}</p>
      </section>
      <section class="card wear-card">
        <div class="sec-h"><h2>Einträge</h2>${watches.length ? `<a class="btn small" href="#/wear/new">${ICON.plus} Nachtragen</a>` : ''}</div>
        <div class="list" id="wlist">${entries.slice(0, 30).map(entryHtml).join('') || '<p class="muted small">Keine Einträge in diesem Zeitraum.</p>'}</div>
        ${entries.length > 30 ? `<button class="btn" id="wmore">Alle ${entries.length} anzeigen</button>` : ''}
      </section>
    </main>`;
  bindPrivacy();
  document.getElementById('wp').addEventListener('click', e => {
    const b = e.target.closest('[data-p]'); if (!b) return;
    localStorage.setItem(WEAR_PERIOD, b.dataset.p);
    render();
  });
  for (const id of ['wfrom', 'wto']) {
    document.getElementById(id)?.addEventListener('change', () => {
      let from = document.getElementById('wfrom').value, to = document.getElementById('wto').value;
      if (!from || !to) return;
      if (from > to) [from, to] = [to, from];
      localStorage.setItem(WEAR_RANGE, JSON.stringify({ from, to }));
      render();
    });
  }
  document.getElementById('wmore')?.addEventListener('click', e => {
    document.getElementById('wlist').innerHTML = entries.map(entryHtml).join('');
    e.target.remove();
  });
}

async function wearForm(id) {
  const [watches, wears] = await Promise.all([db.all('watches'), db.all('wears')]);
  sortWatches(watches);
  const old = id ? wears.find(e => e.id === id) : null;
  if ((id && !old) || !watches.length) { location.hash = '#/wear'; return; }
  const at = h => { const d = new Date(); d.setDate(d.getDate() - 1); d.setHours(h, 0, 0, 0); return d.getTime(); };
  const w = old || { id: uid(), watchId: watches[0].id, start: at(8), end: at(22) };
  const startVal = localInputValue(w.start), endVal = localInputValue(w.end ?? Date.now());

  $app.innerHTML = header(id ? 'Eintrag bearbeiten' : 'Tragezeit nachtragen', { back: '#/wear' }) + `
    <main>
      <form id="f" class="form">
        <div class="field"><label for="wwatch">Uhr</label><select name="watchId" id="wwatch">${watches.map(x => `<option value="${x.id}" ${x.id === w.watchId ? 'selected' : ''}>${esc(watchTitle(x))}</option>`).join('')}</select></div>
        <div class="field"><label for="wstart">Angelegt</label><input type="datetime-local" name="start" id="wstart" value="${startVal}" required></div>
        <label class="check"><input type="checkbox" name="open" id="wopen" ${w.end === null ? 'checked' : ''}> Trage ich gerade noch</label>
        <div class="field" id="wendf" ${w.end === null ? 'hidden' : ''}><label for="wend">Abgelegt</label><input type="datetime-local" name="end" id="wend" value="${endVal}"></div>
        <button class="btn primary" type="submit">Speichern</button>
        ${id ? `<button class="btn danger ghost" type="button" id="del">${ICON.trash} Eintrag löschen</button>` : ''}
      </form>
    </main>`;
  const form = document.getElementById('f');
  const open = document.getElementById('wopen');
  open.addEventListener('change', () => { document.getElementById('wendf').hidden = open.checked; });
  const snapshot = () => JSON.stringify([...new FormData(form)]);
  const initial = snapshot();
  setLeaveGuard({ isDirty: () => snapshot() !== initial, save: () => form.requestSubmit() });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(form);
    // Unveränderte Zeiten behalten ihre Sekunden (das Eingabefeld kennt nur Minuten).
    const start = f.get('start') === startVal ? w.start : new Date(f.get('start')).getTime();
    const end = open.checked ? null : f.get('end') === endVal && w.end !== null ? w.end : new Date(f.get('end')).getTime();
    if (!Number.isFinite(start) || (end !== null && !Number.isFinite(end))) { toast('Bitte Datum und Uhrzeit angeben.'); return; }
    if (start > Date.now() || (end !== null && end > Date.now())) { toast('Die Zeit liegt in der Zukunft.'); return; }
    if (end !== null && end <= start) { toast('„Abgelegt“ muss nach „Angelegt“ liegen.'); return; }
    const plan = planSave(wears, { id: w.id, watchId: f.get('watchId'), start, end });
    if (plan.affected.length) {
      const names = plan.affected.slice(0, 5).map(o => `• ${watchTitle(watches.find(x => x.id === o.watchId) || {})}: ${dateTime(o.start)} – ${o.end === null ? 'jetzt' : dateTime(o.end)}`);
      if (plan.affected.length > 5) names.push(`• und ${plan.affected.length - 5} weitere`);
      if (!confirm(`Überschneidet sich mit:\n${names.join('\n')}\n\nDiese Einträge im überschneidenden Zeitraum ersetzen?`)) return;
    }
    await db.batch('wears', plan.puts, plan.dels);
    leaveTo('#/wear');
  });
  document.getElementById('del')?.addEventListener('click', async () => {
    if (!confirm('Diesen Eintrag löschen?')) return;
    await db.del('wears', w.id);
    leaveTo('#/wear');
  });
}

// ---------- Einstellungen / Sicherung ----------
async function orderView() {
  const watches = sortWatches(await db.all('watches'));
  $app.innerHTML = header('Reihenfolge', { back: '#/', actions: '<a class="btn small primary" href="#/">Fertig</a>' }) + `
    <main>
      <p class="muted small">Zum Verschieben am Griff <span class="grip-inline">${ICON.grip}</span> ziehen oder die Pfeile tippen. Die Reihenfolge wird sofort gespeichert.</p>
      <ul class="order-list" id="ol">
        ${watches.map(w => `<li class="order-item" data-id="${w.id}">
          <div class="thumb sm">${w.image ? `<img src="${w.image}" alt="">` : ICON.watch}</div>
          <div class="oi-text"><div class="wc-brand">${esc(w.brand || '')}</div><div class="wc-name">${esc(watchTitle(w))}</div></div>
          <button class="icon-btn sm" data-move="-1" aria-label="Nach oben">${ICON.up}</button>
          <button class="icon-btn sm" data-move="1" aria-label="Nach unten">${ICON.down}</button>
          <span class="grip" aria-hidden="true">${ICON.grip}</span>
        </li>`).join('')}
      </ul>
    </main>`;

  const list = document.getElementById('ol');
  const byId = Object.fromEntries(watches.map(w => [w.id, w]));
  const updateArrows = () => {
    const items = [...list.children];
    items.forEach((li, i) => {
      li.querySelector('[data-move="-1"]').disabled = i === 0;
      li.querySelector('[data-move="1"]').disabled = i === items.length - 1;
    });
  };
  const save = async () => {
    updateArrows();
    const ids = [...list.children].map(li => li.dataset.id);
    for (let i = 0; i < ids.length; i++) {
      const w = byId[ids[i]];
      if (w.order !== i) { w.order = i; await db.put('watches', w); }
    }
  };
  updateArrows();

  list.addEventListener('click', e => {
    const b = e.target.closest('[data-move]'); if (!b) return;
    const li = b.closest('li');
    if (b.dataset.move === '-1' && li.previousElementSibling) list.insertBefore(li, li.previousElementSibling);
    else if (b.dataset.move === '1' && li.nextElementSibling) list.insertBefore(li.nextElementSibling, li);
    li.classList.add('moved'); setTimeout(() => li.classList.remove('moved'), 300);
    save();
  });

  // Ziehen am Griff (Maus und Finger). Das gezogene Element folgt dem Finger;
  // beim Überschreiten der Mitte eines Nachbarn tauschen beide die Plätze.
  list.addEventListener('pointerdown', e => {
    const grip = e.target.closest('.grip'); if (!grip) return;
    e.preventDefault();
    const li = grip.closest('li');
    let lastY = e.clientY, offset = 0;
    li.classList.add('dragging');
    try { grip.setPointerCapture(e.pointerId); } catch { /* ohne Capture weiter */ }
    const move = ev => {
      offset += ev.clientY - lastY; lastY = ev.clientY;
      const prev = li.previousElementSibling, next = li.nextElementSibling;
      if (next && offset > next.offsetHeight / 2) {
        const h = next.offsetHeight + 8; list.insertBefore(next, li); offset -= h;
      } else if (prev && offset < -prev.offsetHeight / 2) {
        const h = prev.offsetHeight + 8; list.insertBefore(li, prev); offset += h;
      }
      li.style.transform = `translateY(${offset}px)`;
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      grip.removeEventListener('pointercancel', up);
      li.classList.remove('dragging'); li.style.transform = '';
      save();
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
    grip.addEventListener('pointercancel', up);
  });
}

const canShareFiles = () => !!navigator.canShare?.({ files: [new File(['{}'], 'x.json', { type: 'application/json' })] });

async function settings() {
  const persisted = await navigator.storage?.persisted?.();
  const est = await navigator.storage?.estimate?.();
  const last = backup.lastBackupAt();
  const mode = backup.backupMode();
  const perm = await backup.permissionState();
  const err = backup.lastBackupError();
  const days = backup.reminderDays();
  const lastText = last ? dateTime(last) : 'noch nie';

  let autoHtml;
  if (!backup.canAutoBackup()) {
    autoHtml = `
      <p class="muted small">Auf iPhone und iPad dürfen Web-Apps nicht selbstständig in Dateien oder Ordner schreiben – das erlaubt Apple nicht.
        Stattdessen erinnert dich WatchBox, wenn eine Sicherung fällig ist. Ein Tipp öffnet dann das Teilen-Menü;
        dort „In Dateien sichern“ wählen und z. B. einen Ordner in iCloud Drive nehmen.</p>`;
  } else if (mode === 'off') {
    autoHtml = `
      <p class="muted small">WatchBox speichert nach jeder Änderung automatisch in die gewählte Datei oder den gewählten Ordner.</p>
      <div class="btnrow col">
        <button class="btn" id="pickFile">In eine Datei sichern …</button>
        <button class="btn" id="pickDir">In einen Ordner sichern … <small class="muted">(eine Datei pro Tag)</small></button>
      </div>`;
  } else {
    autoHtml = `
      <p class="small"><span class="live">aktiv</span> · ${mode === 'dir' ? 'Ordner' : 'Datei'} <b>${esc(backup.backupTargetName())}</b>${mode === 'dir' ? '<br><span class="muted">Je Tag eine Datei „watchbox-JJJJ-MM-TT.json“</span>' : ''}</p>
      ${perm !== 'granted' ? `<p class="warnbox small">Der Browser braucht deine Freigabe, bevor er wieder in ${mode === 'dir' ? 'den Ordner' : 'die Datei'} schreiben darf.</p>
        <button class="btn primary" id="grant">Zugriff erlauben und sichern</button>` : ''}
      ${err ? `<p class="warnbox small">Letzte automatische Sicherung fehlgeschlagen: ${esc(err)}</p>` : ''}
      <div class="btnrow">
        <button class="btn" id="autoNow">Jetzt sichern</button>
        <button class="btn" id="pickAgain">Ziel ändern</button>
      </div>
      <button class="btn danger ghost" id="autoOff">Automatische Sicherung ausschalten</button>`;
  }
  const reminderHtml = mode !== 'off' ? '' : `
      <div class="field"><label>Erinnerung an die Sicherung</label>
        <select id="remind">
          ${[[0, 'aus'], [1, 'täglich'], [7, 'wöchentlich'], [14, 'alle 2 Wochen'], [30, 'monatlich']]
            .map(([v, t]) => `<option value="${v}" ${v === days ? 'selected' : ''}>${t}</option>`).join('')}
        </select></div>
      <p class="muted small">Die Erinnerung erscheint in der Übersicht, wenn seit der letzten Sicherung etwas geändert wurde.</p>`;

  $app.innerHTML = header('Einstellungen', { back: '#/' }) + `
    <main>
      <section class="card">
        <h2>Datensicherung</h2>
        <p class="muted small">Alle Daten liegen nur auf diesem Gerät. Mit einer Sicherung kannst du sie wiederherstellen oder auf ein anderes Gerät übertragen.</p>
        <p class="small">Letzte Sicherung: <b>${lastText}</b></p>
        <div class="btnrow col">
          <button class="btn primary" id="exp">Sicherung exportieren</button>
          ${canShareFiles() ? '<button class="btn" id="dl">Als Datei herunterladen</button>' : ''}
          <label class="btn">Sicherung importieren<input type="file" accept=".json,application/json" id="imp" hidden></label>
        </div>
      </section>
      <section class="card">
        <h2>Automatische Sicherung</h2>
        ${autoHtml}
        ${reminderHtml}
      </section>
      <section class="card">
        <h2>Speicher</h2>
        <p class="small">Dauerhafter Speicher: <b>${persisted ? 'aktiv' : 'nicht bestätigt'}</b>${est ? ` · belegt ca. ${fmt(est.usage / 1048576, 1)} MB` : ''}</p>
        ${!persisted ? '<button class="btn" id="persist">Dauerhaften Speicher anfordern</button>' : ''}
      </section>
      <section class="card">
        <h2>Über WatchBox</h2>
        <p class="small muted">Version 1.0 · Die Zeitmessung nutzt die Uhr dieses Geräts als Referenz. Smartphones synchronisieren ihre Uhrzeit automatisch über das Netz und sind damit auf Bruchteile einer Sekunde genau.</p>
      </section>
    </main>`;

  const on = (id, fn) => document.getElementById(id)?.addEventListener('click', async () => {
    try { await fn(); } catch (e) { alert('Fehler: ' + e.message); }
    render();
  });
  on('exp', () => backup.exportManually());
  on('dl', async () => { await backup.downloadBackup(); toast('Gespeichert unter Downloads'); });
  on('pickFile', async () => { if (await backup.chooseTarget('file')) toast('Automatische Sicherung aktiv'); });
  on('pickDir', async () => { if (await backup.chooseTarget('dir')) toast('Automatische Sicherung aktiv'); });
  on('pickAgain', async () => { if (await backup.chooseTarget(mode)) toast('Ziel geändert'); });
  on('grant', async () => toast(await backup.grantAndBackup() ? 'Gesichert' : 'Zugriff nicht erlaubt'));
  on('autoNow', async () => toast(await backup.runBackup() ? 'Gesichert' : 'Sicherung nicht möglich')); 
  on('autoOff', () => backup.disableAuto());
  document.getElementById('remind')?.addEventListener('change', e => backup.setReminderDays(Number(e.target.value)));
  document.getElementById('imp').addEventListener('change', async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      const replace = confirm('Vorhandene Daten vor dem Import löschen?\n\nOK = ersetzen, Abbrechen = zusammenführen');
      const n = await db.importAll(data, { replace });
      toast(`${n} Einträge importiert`);
      location.hash = '#/';
    } catch (err) { alert('Import fehlgeschlagen: ' + err.message); }
  });
  document.getElementById('persist')?.addEventListener('click', async () => {
    const ok = await navigator.storage?.persist?.();
    toast(ok ? 'Dauerhafter Speicher aktiv' : 'Vom Browser abgelehnt – App zum Home-Bildschirm hinzufügen');
    render();
  });
}

// ---------- Start ----------
navigator.storage?.persist?.().catch(() => {});
backup.startAutoBackup();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  // Bei jedem Start und beim Zurückkehren in die App nach einer neuen Version suchen.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(reg => {
    reg.update().catch(() => {});
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
  // Neue Version aktiv: neu laden, aber nie mitten in einer Zeitmessung oder einem Formular.
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;
    if (document.querySelector('.overlay') || document.querySelector('form')) return;
    reloaded = true;
    location.reload();
  });
}
render();
