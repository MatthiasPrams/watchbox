import { db, uid } from './db.js';
import { POSITIONS, POSITION_LABELS, summarizeMeasurement, analyzeRun, predictOffset, accuracyTrend, latestRun } from './stats.js';
import { timeChart, sparkline, SERIES } from './charts.js';
import { cropImage } from './cropper.js';
import { attachKeypad } from './keypad.js';

const $app = document.getElementById('app');
const DAY = 86400000;

// ---------- Hilfsfunktionen ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (v, d = 1) => v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const sfmt = (v, d = 1) => v === null || v === undefined || !Number.isFinite(v) ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '±') + fmt(Math.abs(v), d);
const money = v => v === null || v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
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
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  watch: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="6"/><path d="M12 9v3l2 1M9 6l1-4h4l1 4M9 18l1 4h4l1-4"/></svg>',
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
  [/^#\/watch\/new$/, () => watchForm(null)],
  [/^#\/watch\/([^/]+)$/, watchDetail],
  [/^#\/watch\/([^/]+)\/edit$/, id => watchForm(id)],
  [/^#\/watch\/([^/]+)\/tg\/new$/, id => tgForm(id, null)],
  [/^#\/watch\/([^/]+)\/tg\/([^/]+)$/, (id, mid) => tgForm(id, mid)],
  [/^#\/watch\/([^/]+)\/tg$/, tgList],
  [/^#\/run\/([^/]+)$/, runDetail],
];

async function render() {
  const h = location.hash || '#/';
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
window.addEventListener('hashchange', render);

// ---------- Übersicht ----------
async function home() {
  const [watches, runs] = await Promise.all([db.all('watches'), db.all('runs')]);
  watches.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const total = watches.reduce((s, w) => s + (w.purchasePrice || 0), 0);

  const cards = watches.map(w => {
    const wr = runs.filter(r => r.watchId === w.id);
    const last = latestRun(wr);
    const trend = accuracyTrend(wr);
    let runHtml = '<div class="muted small">Noch kein Messlauf</div>';
    if (last) {
      const a = last.a;
      runHtml = `<div class="run-sum">
        <div class="big ${rateClass(a.rate)}">${a.rate !== null ? sfmt(a.rate, 1) + '<small> s/Tag</small>' : '<small>läuft…</small>'}</div>
        <div class="muted small">${duration(a.durationDays)} · ${a.n} Messungen${a.sd !== null ? ` · σ ${fmt(a.sd, 2)} s` : ''}${!last.run.closed ? ' · <span class="live">aktiv</span>' : ''}</div>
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
    return `<a class="watch-card" href="#/watch/${w.id}">
      <div class="thumb">${w.image ? `<img src="${w.image}" alt="">` : ICON.watch}</div>
      <div class="wc-body">
        <div class="wc-brand">${esc(w.brand || '')}</div>
        <div class="wc-name">${esc(watchTitle(w))}</div>
        ${w.reference ? `<div class="muted small">Ref. ${esc(w.reference)}</div>` : ''}
        ${runHtml}
        ${trendHtml}
      </div>
    </a>`;
  }).join('');

  $app.innerHTML = header('WatchBox', { actions: `<a class="icon-btn" href="#/settings" aria-label="Einstellungen">${ICON.gear}</a>` }) + `
    <main>
      ${watches.length ? `<div class="summary">
          <div><b>${watches.length}</b><span>${watches.length === 1 ? 'Uhr' : 'Uhren'}</span></div>
          <div><b>${money(total)}</b><span>Kaufpreis gesamt</span></div>
        </div>
        <div class="watch-list">${cards}</div>`
      : `<div class="empty">${ICON.watch}<h2>Deine Sammlung ist leer</h2><p class="muted">Lege deine erste Uhr an.</p></div>`}
    </main>
    <a class="fab" href="#/watch/new">${ICON.plus}<span>Uhr</span></a>`;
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
        <div class="field"><label>Referenznummer</label><input name="reference" value="${esc(w.reference)}"></div>
        <div class="row2">
          <div class="field"><label>Kaufpreis (€)</label><input name="purchasePrice" inputmode="decimal" value="${inputNum(w.purchasePrice)}"></div>
          <div class="field"><label>Kaufdatum</label><input type="date" name="purchaseDate" value="${esc(w.purchaseDate)}"></div>
        </div>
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
  document.getElementById('f').addEventListener('submit', async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    Object.assign(w, {
      name: f.get('name').trim(), brand: f.get('brand').trim(), model: f.get('model').trim(),
      reference: f.get('reference').trim(), purchasePrice: parseNum(f.get('purchasePrice')),
      purchaseDate: f.get('purchaseDate'), manufactureDate: f.get('manufactureDate').trim(),
      notes: f.get('notes').trim(), image, imageSource, imageCrop,
    });
    await db.put('watches', w);
    location.hash = `#/watch/${w.id}`;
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
    ['Kaufpreis', w.purchasePrice !== null && w.purchasePrice !== undefined ? money(w.purchasePrice) : ''],
    ['Kaufdatum', w.purchaseDate ? date(w.purchaseDate) : ''], ['Herstellung', w.manufactureDate],
  ].filter(([, v]) => v);

  $app.innerHTML = header(watchTitle(w), {
    back: '#/',
    actions: `<a class="icon-btn" href="#/watch/${id}/edit" aria-label="Bearbeiten">${ICON.edit}</a>`,
  }) + `
    <main>
      ${w.image ? `<div class="hero"><img src="${w.image}" alt=""></div>` : ''}
      <section class="card">
        <dl class="info">${info.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
        ${w.notes ? `<p class="notes">${esc(w.notes)}</p>` : ''}
      </section>

      <section class="card">
        <div class="sec-h"><h2>Messläufe</h2><button class="btn small" id="newrun">${ICON.plus} Neuer Lauf</button></div>
        ${trend.length >= 2 ? '<div id="trendchart" class="chartbox"></div>' : ''}
        ${runInfos.length ? `<div class="list">${runInfos.map(({ run, a }) => `
          <a class="list-item" href="#/run/${run.id}">
            <div><div class="li-t">${esc(run.name || 'Messlauf')} ${!run.closed ? '<span class="live">aktiv</span>' : ''}</div>
              <div class="muted small">${a.start ? date(a.start) : date(run.createdAt)} · ${duration(a.durationDays)} · ${a.n} Messungen</div></div>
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
    location.hash = `#/watch/${watchId}`;
  });
  document.getElementById('del')?.addEventListener('click', async () => {
    if (!confirm('Diese Messung löschen?')) return;
    await db.del('measurements', m.id);
    location.hash = `#/watch/${watchId}`;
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
        <div class="tile"><span>Streuung (σ)</span><b>${a.sd !== null ? fmt(a.sd, 2) : '–'}</b><small>s um die Ausgleichsgerade</small></div>
        <div class="tile"><span>Dauer</span><b>${duration(a.durationDays).split(' ')[0]}</b><small>${duration(a.durationDays).split(' ')[1] || ''}</small></div>
        <div class="tile"><span>Messungen</span><b>${a.n}</b><small>${a.lastOffset !== null ? 'zuletzt ' + sfmt(a.lastOffset, 1) + ' s' : ''}</small></div>
      </div>

      ${!run.closed ? `<button class="btn primary huge" id="measure">${ICON.stopwatch} Zeit messen</button>` : ''}

      ${a.n ? `<section class="card">
        <h2>Abweichung über die Zeit</h2>
        <div id="runchart" class="chartbox"></div>
        <p class="muted small">Punkte: gemessene Abweichung der Uhr zur Referenzzeit. Die Steigung der Ausgleichsgeraden ist die Gangabweichung pro Tag.</p>
      </section>` : `<section class="card"><p>So funktioniert es:</p><ol class="small steps">
          <li>Tippe auf <b>Zeit messen</b>. Die App zeigt eine Uhrzeit etwa 15 Sekunden in der Zukunft.</li>
          <li>Beobachte deine Uhr und tippe genau dann, wenn sie diese Zeit anzeigt.</li>
          <li>Wiederhole das über Stunden oder Tage, so oft du willst. Ab zwei Messungen berechnet die App den Gang.</li>
          <li>Stelle die Uhr während eines Laufs nicht. Nach dem Stellen einen neuen Lauf beginnen.</li>
        </ol></section>`}

      ${a.n ? `<section class="card">
        <h2>Messpunkte</h2>
        <div class="list">${pts.map((p, i) => `
          <div class="list-item">
            <div><div class="li-t">${dateTime(p.t)}</div><div class="muted small">${a.residuals.length ? `Residuum ${sfmt(a.residuals[i], 2)} s` : ''}</div></div>
            <div class="li-v row"><b>${sfmt(p.offset, 2)} s</b><button class="icon-btn sm" data-del="${p.t}" aria-label="Punkt löschen">${ICON.trash}</button></div>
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
    const series = [{ name: 'Gemessen', color: SERIES[0], points: pts.map(p => ({ x: p.t, y: p.offset })) }];
    if (a.rate !== null) {
      series.push({
        name: 'Ausgleichsgerade', color: 'var(--text-2)', dashed: true, noMarkers: true, noTooltip: true,
        points: [{ x: a.start, y: a.intercept }, { x: a.end, y: a.intercept + a.rate * a.durationDays }],
      });
    }
    timeChart(document.getElementById('runchart'), { series, yUnit: 'Sekunden', yUnitShort: 's', yDigits: 2, height: 220, zeroLine: true });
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
 * Zeitmessung: Die App nennt eine Zielzeit (Uhrzeit der Uhr) ca. 15 s in der Zukunft.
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

  const newTarget = (extraSec = 0) => {
    const now = Date.now();
    const expectedOffset = predictOffset(run, now); // geschätzte aktuelle Abweichung der Uhr in s
    const watchNow = now + expectedOffset * 1000;
    // Ziel: volle 5 Sekunden, mindestens 12 s Vorlauf.
    target = Math.ceil((watchNow + 12000 + extraSec * 1000) / 5000) * 5000;
    armed = true;
    show();
  };

  const show = () => {
    const d = new Date(target);
    clearTimeout(missTimer);
    ov.innerHTML = `
      <button class="ov-close" aria-label="Schließen">✕</button>
      <div class="ov-label">Tippe, wenn deine Uhr anzeigt:</div>
      <div class="ov-time">${pad(d.getHours())}:${pad(d.getMinutes())}<span>:${pad(d.getSeconds())}</span></div>
      <button class="tap" id="tap">JETZT</button>
      <button class="link" id="later">Zu knapp – neue Zielzeit</button>`;
    ov.querySelector('.ov-close').onclick = () => close();
    ov.querySelector('#later').onclick = () => newTarget(15);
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
    const outlier = expected !== null && Math.abs(offset - expected) > 5;
    const point = { t, offset: Math.round(offset * 1000) / 1000 };
    run.points.push(point);
    await db.put('runs', run);
    lastAdded = point;
    const a = analyzeRun(run);
    ov.innerHTML = `
      <div class="ov-label">Gespeichert</div>
      <div class="ov-result ${outlier ? 'bad' : ''}">${sfmt(offset, 2)} s</div>
      <div class="muted">${offset >= 0 ? 'Die Uhr geht vor.' : 'Die Uhr geht nach.'}${a.rate !== null ? `<br>Lauf bisher: <b>${sfmt(a.rate, 2)} s/Tag</b> aus ${a.n} Messungen` : ''}</div>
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

// ---------- Einstellungen / Sicherung ----------
async function settings() {
  const persisted = await navigator.storage?.persisted?.();
  const est = await navigator.storage?.estimate?.();
  $app.innerHTML = header('Einstellungen', { back: '#/' }) + `
    <main>
      <section class="card">
        <h2>Datensicherung</h2>
        <p class="muted small">Alle Daten liegen nur auf diesem Gerät. Exportiere regelmäßig eine Sicherung (z. B. in iCloud Drive oder OneDrive) – damit kannst du die Daten auch auf ein anderes Gerät übertragen.</p>
        <div class="btnrow col">
          <button class="btn primary" id="exp">Sicherung exportieren</button>
          <label class="btn">Sicherung importieren<input type="file" accept=".json,application/json" id="imp" hidden></label>
        </div>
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

  document.getElementById('exp').addEventListener('click', async () => {
    const data = await db.exportAll();
    const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const d = new Date();
    const name = `watchbox-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`;
    const file = new File([blob], name, { type: 'application/json' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: 'WatchBox-Sicherung' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  });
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
