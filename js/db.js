// Lokale Datenhaltung in IndexedDB. Alles bleibt auf dem Gerät.
const DB_NAME = 'watchbox';
const DB_VERSION = 3; // 2: Einstellungen (z. B. Sicherungsziel), 3: Trageverhalten
const STORES = ['watches', 'measurements', 'runs', 'wears'];

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('watches')) {
        db.createObjectStore('watches', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('measurements')) {
        const s = db.createObjectStore('measurements', { keyPath: 'id' });
        s.createIndex('watchId', 'watchId');
      }
      if (!db.objectStoreNames.contains('runs')) {
        const s = db.createObjectStore('runs', { keyPath: 'id' });
        s.createIndex('watchId', 'watchId');
      }
      if (!db.objectStoreNames.contains('wears')) {
        const s = db.createObjectStore('wears', { keyPath: 'id' });
        s.createIndex('watchId', 'watchId');
      }
      // Einstellungen, die nicht in localStorage passen (Datei-/Ordner-Zugriff). Nicht Teil der Sicherung.
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
    };
    req.onsuccess = () => {
      // Ein neueres Fenster will die Datenbank erweitern: Verbindung freigeben statt blockieren.
      req.result.onversionchange = () => { req.result.close(); dbPromise = null; };
      resolve(req.result);
    };
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function tx(store, mode, fn) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let result;
    const r = fn(s);
    if (r) r.onsuccess = () => { result = r.result; };
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

/** Meldet Änderungen an den Sammlungsdaten (für die automatische Sicherung). */
const LAST_CHANGE_KEY = 'watchbox.lastChange';
function notifyChange(store) {
  if (!STORES.includes(store)) return;
  localStorage.setItem(LAST_CHANGE_KEY, String(Date.now()));
  window.dispatchEvent(new CustomEvent('watchbox:changed'));
}
export const lastChangeAt = () => Number(localStorage.getItem(LAST_CHANGE_KEY) || 0);

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export const db = {
  all: store => tx(store, 'readonly', s => s.getAll()),
  get: (store, id) => tx(store, 'readonly', s => s.get(id)),
  put: (store, obj) => tx(store, 'readwrite', s => s.put(obj)).then(() => { notifyChange(store); return obj; }),
  del: (store, id) => tx(store, 'readwrite', s => s.delete(id)).then(() => notifyChange(store)),
  byWatch: (store, watchId) => tx(store, 'readonly', s => s.index('watchId').getAll(watchId)),

  /** Mehrere Änderungen in einer Transaktion: entweder alle oder keine. */
  batch: (store, puts = [], dels = []) => tx(store, 'readwrite', s => {
    for (const id of dels) s.delete(id);
    for (const o of puts) s.put(o);
  }).then(() => notifyChange(store)),

  async deleteWatch(id) {
    const ms = await this.byWatch('measurements', id);
    const rs = await this.byWatch('runs', id);
    for (const m of ms) await this.del('measurements', m.id);
    for (const r of rs) await this.del('runs', r.id);
    await this.batch('wears', [], (await this.byWatch('wears', id)).map(w => w.id));
    await this.del('watches', id);
  },

  getSetting: key => tx('settings', 'readonly', s => s.get(key)).then(r => r?.value),
  setSetting: (key, value) => tx('settings', 'readwrite', s => s.put({ key, value })),
  delSetting: key => tx('settings', 'readwrite', s => s.delete(key)),

  async exportAll() {
    const out = { app: 'WatchBox', version: 1, exportedAt: new Date().toISOString() };
    for (const s of STORES) out[s] = await this.all(s);
    return out;
  },

  async importAll(data, { replace = false } = {}) {
    if (!data || data.app !== 'WatchBox') throw new Error('Keine WatchBox-Sicherung.');
    if (replace) {
      for (const s of STORES) {
        await tx(s, 'readwrite', st => st.clear());
        notifyChange(s);
      }
    }
    let n = 0;
    for (const s of STORES) {
      for (const obj of data[s] || []) { await this.put(s, obj); n++; }
    }
    // Nach dem Zusammenführen darf nur eine Uhr als „am Arm“ gelten: ältere offene Einträge beenden.
    const open = (await this.all('wears')).filter(w => w.end === null).sort((a, b) => a.start - b.start);
    if (open.length > 1) await this.batch('wears', open.slice(0, -1).map((w, i) => ({ ...w, end: open[i + 1].start })));
    return n;
  },
};
