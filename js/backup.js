// Datensicherung: manueller Export, automatische Sicherung in eine Datei oder einen Ordner
// (wo der Browser Dateizugriff erlaubt, z. B. Chrome/Edge am Computer) und eine
// Sicherungs-Erinnerung (für iPhone/iPad, wo Web-Apps nicht selbst in Dateien schreiben dürfen).
import { db, lastChangeAt } from './db.js';

const K = {
  mode: 'watchbox.backup.mode',          // 'off' | 'file' | 'dir'
  reminderDays: 'watchbox.backup.remind', // '0' = aus, sonst Tage
  lastAt: 'watchbox.backup.lastAt',      // Zeitpunkt der letzten erfolgreichen Sicherung
  lastError: 'watchbox.backup.lastError',
};
const HANDLE_KEY = 'backupHandle';
const DAY = 86400000;

export const canAutoBackup = () => 'showSaveFilePicker' in window && 'showDirectoryPicker' in window;
export const backupMode = () => localStorage.getItem(K.mode) || 'off';
export const reminderDays = () => Number(localStorage.getItem(K.reminderDays) ?? 7);
export const setReminderDays = d => localStorage.setItem(K.reminderDays, String(d));
export const lastBackupAt = () => Number(localStorage.getItem(K.lastAt) || 0);
export const lastBackupError = () => localStorage.getItem(K.lastError) || '';
export const backupTargetName = () => localStorage.getItem('watchbox.backup.name') || '';

const pad = n => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const markDone = () => { localStorage.setItem(K.lastAt, String(Date.now())); localStorage.removeItem(K.lastError); };

async function backupJson() {
  return JSON.stringify(await db.exportAll());
}

// ---------- Manueller Export (Teilen-Menü bzw. Download) ----------
// Nur die Datei teilen, ohne Titel oder Text: Auf iOS würde ein zusätzlicher Titel als
// zweites Element (Text) mitgeschickt. Dann zeigt das Teilen-Menü nur Apps, die Datei
// und Text zugleich annehmen (z. B. fehlt OneDrive), und manche Aktionen sind ausgegraut.
export async function exportManually() {
  const json = await backupJson();
  const name = `watchbox-${stamp()}.json`;
  const file = new File([json], name, { type: 'application/json' });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      markDone();
      return true;
    } catch (e) {
      if (e.name === 'AbortError') return false;
    }
  }
  return downloadFile(name, json);
}

/** Sicherung als Download speichern (iPhone: landet in der Dateien-App, Ordner „Downloads“). */
export async function downloadBackup() {
  return downloadFile(`watchbox-${stamp()}.json`, await backupJson());
}

function downloadFile(name, json) {
  const file = new File([json], name, { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  markDone();
  return true;
}

// ---------- Automatische Sicherung in Datei/Ordner ----------
/** Ziel wählen (muss durch einen Tipp ausgelöst werden) und gleich eine erste Sicherung schreiben. */
export async function chooseTarget(kind) {
  let handle;
  try {
    handle = kind === 'dir'
      ? await window.showDirectoryPicker({ id: 'watchbox-backup', mode: 'readwrite' })
      : await window.showSaveFilePicker({
          id: 'watchbox-backup', suggestedName: 'watchbox-sicherung.json',
          types: [{ description: 'WatchBox-Sicherung', accept: { 'application/json': ['.json'] } }],
        });
  } catch (e) {
    if (e.name === 'AbortError') return false;
    throw e;
  }
  await setTarget(kind, handle);
  await runBackup();
  return true;
}

/** Ziel speichern (auch für Tests mit einem bereits vorhandenen Handle). */
export async function setTarget(kind, handle) {
  await db.setSetting(HANDLE_KEY, handle);
  localStorage.setItem(K.mode, kind);
  localStorage.setItem('watchbox.backup.name', handle.name);
}

export async function disableAuto() {
  localStorage.setItem(K.mode, 'off');
  localStorage.removeItem('watchbox.backup.name');
  await db.delSetting(HANDLE_KEY);
}

/** 'granted' | 'prompt' | 'denied' | 'none' */
export async function permissionState() {
  if (backupMode() === 'off') return 'none';
  const h = await db.getSetting(HANDLE_KEY);
  if (!h) return 'none';
  if (!h.queryPermission) return 'granted';
  return h.queryPermission({ mode: 'readwrite' });
}

/** Freigabe erneut erteilen lassen (nur durch einen Tipp auslösbar) und dann sichern. */
export async function grantAndBackup() {
  const h = await db.getSetting(HANDLE_KEY);
  if (!h) return false;
  if (h.requestPermission && await h.requestPermission({ mode: 'readwrite' }) !== 'granted') return false;
  return runBackup();
}

/** Schreibt die Sicherung, falls ein Ziel gewählt und freigegeben ist. Gibt true bei Erfolg zurück. */
export async function runBackup() {
  if (backupMode() === 'off') return false;
  const h = await db.getSetting(HANDLE_KEY);
  if (!h) return false;
  if (h.queryPermission && await h.queryPermission({ mode: 'readwrite' }) !== 'granted') return false;
  try {
    const json = await backupJson();
    let fileHandle = h;
    if (backupMode() === 'dir') {
      // Im Ordner eine Datei pro Tag; so bleiben ältere Stände erhalten.
      fileHandle = await h.getFileHandle(`watchbox-${stamp()}.json`, { create: true });
    }
    const w = await fileHandle.createWritable();
    await w.write(json);
    await w.close();
    markDone();
    window.dispatchEvent(new CustomEvent('watchbox:backup'));
    return true;
  } catch (e) {
    localStorage.setItem(K.lastError, e.message || String(e));
    return false;
  }
}

/** Nach Änderungen gesammelt sichern (einige Sekunden Ruhe abwarten). */
let timer = null;
export function startAutoBackup() {
  // Erster Start mit dieser Funktion: vorhandene Daten gelten als noch nicht gesichert.
  if (!localStorage.getItem('watchbox.lastChange') && !lastBackupAt()) {
    localStorage.setItem('watchbox.lastChange', String(Date.now()));
  }
  window.addEventListener('watchbox:changed', () => {
    if (backupMode() === 'off') return;
    clearTimeout(timer);
    timer = setTimeout(() => runBackup(), 3000);
  });
  // Beim Start nachholen, falls seit der letzten Sicherung etwas geändert wurde.
  if (backupMode() !== 'off' && lastChangeAt() > lastBackupAt()) runBackup();
}

// ---------- Hinweis in der Übersicht ----------
/** null | { kind: 'permission' } | { kind: 'due', days } */
export async function backupNotice() {
  const changedSince = lastChangeAt() > lastBackupAt();
  if (backupMode() !== 'off') {
    const st = await permissionState();
    if (st === 'prompt' && changedSince) return { kind: 'permission' };
    return null;
  }
  const days = reminderDays();
  if (!days || !changedSince || !lastChangeAt()) return null;
  // Noch nie gesichert: Frist ab dem ersten Mal zählen, an dem die Erinnerung geprüft wurde.
  let ref = lastBackupAt();
  if (!ref) {
    ref = Number(localStorage.getItem('watchbox.backup.since') || 0);
    if (!ref) { ref = Date.now(); localStorage.setItem('watchbox.backup.since', String(ref)); }
  }
  const since = (Date.now() - ref) / DAY;
  return since >= days ? { kind: 'due', days: lastBackupAt() ? Math.floor(since) : null } : null;
}
