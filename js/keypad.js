// Eigenes Ziffernfeld für schnelle Zahleneingabe am Handy:
// keine Systemtastatur, ±-Taste, Komma, und „Weiter“ springt ins nächste Feld.

/**
 * @param {HTMLInputElement[]} inputs  Felder in Eingabereihenfolge (werden schreibgeschützt, Wert wird per Ziffernfeld gesetzt)
 * @param {(input: HTMLInputElement) => {label: string, negative: boolean, decimal: boolean}} describe
 */
export function attachKeypad(inputs, describe) {
  const pad = document.createElement('div');
  pad.className = 'keypad';
  pad.hidden = true;
  pad.innerHTML = `
    <div class="kp-head"><span class="kp-label"></span><span class="kp-value"></span></div>
    <div class="kp-grid">
      ${['1', '2', '3', '4', '5', '6', '7', '8', '9'].map(k => `<button type="button" data-k="${k}">${k}</button>`).join('')}
      <button type="button" data-k="sign" class="kp-fn">±</button>
      <button type="button" data-k="0">0</button>
      <button type="button" data-k="," class="kp-fn">,</button>
      <button type="button" data-k="back" class="kp-fn" aria-label="Löschen">⌫</button>
      <button type="button" data-k="clear" class="kp-fn">Leeren</button>
      <button type="button" data-k="done" class="kp-fn">Fertig</button>
      <button type="button" data-k="next" class="kp-next">Weiter →</button>
    </div>`;
  document.body.appendChild(pad);

  let cur = null;
  let fresh = false; // erste Taste nach dem Antippen ersetzt den alten Wert

  for (const inp of inputs) {
    inp.readOnly = true;
    inp.setAttribute('inputmode', 'none');
    inp.addEventListener('click', () => open(inp));
  }

  function open(inp) {
    cur?.classList.remove('kp-active');
    cur = inp;
    fresh = true;
    inp.classList.add('kp-active');
    const d = describe(inp);
    pad.querySelector('.kp-label').textContent = d.label;
    pad.querySelector('[data-k=sign]').disabled = !d.negative;
    pad.querySelector('[data-k=","]').disabled = !d.decimal;
    pad.hidden = false;
    document.body.classList.add('keypad-open');
    show();
    // Aktives Feld sichtbar halten (oberhalb des Ziffernfelds).
    const r = inp.getBoundingClientRect();
    const limit = window.innerHeight - pad.offsetHeight - 16;
    if (r.bottom > limit) window.scrollBy({ top: r.bottom - limit, behavior: 'smooth' });
    else if (r.top < 70) window.scrollBy({ top: r.top - 90, behavior: 'smooth' });
  }

  function close() {
    cur?.classList.remove('kp-active');
    cur = null;
    pad.hidden = true;
    document.body.classList.remove('keypad-open');
  }

  function show() {
    pad.querySelector('.kp-value').textContent = cur.value || '–';
  }

  function press(k) {
    if (!cur) return;
    const d = describe(cur);
    let v = cur.value;
    if (k === 'next') {
      const i = inputs.indexOf(cur);
      if (i < inputs.length - 1) open(inputs[i + 1]); else close();
      return;
    }
    if (k === 'done') { close(); return; }
    if (k === 'sign') {
      if (!d.negative) return;
      v = v.startsWith('-') ? v.slice(1) : '-' + v;
      fresh = false;
    } else if (k === 'back') {
      v = fresh ? '' : v.slice(0, -1);
      fresh = false;
    } else if (k === 'clear') {
      v = '';
      fresh = false;
    } else if (k === ',') {
      if (!d.decimal) return;
      if (fresh) { v = (v.startsWith('-') ? '-' : ''); fresh = false; }
      if (!v.includes(',')) v = (v === '' || v === '-' ? v + '0' : v) + ',';
    } else {
      // Ziffer; das Vorzeichen bleibt beim Überschreiben erhalten, so geht „−“ vorab tippen.
      if (fresh) { v = v.startsWith('-') ? '-' : ''; fresh = false; }
      const digits = v.replace(/[-,]/g, '');
      if (digits.length >= 4) return;
      v = (v === '0' ? '' : v === '-0' ? '-' : v) + k;
    }
    cur.value = v;
    show();
  }

  pad.addEventListener('pointerdown', e => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    e.preventDefault(); // Fokus bleibt, kein Doppeltipp-Zoom
    navigator.vibrate?.(8);
    press(b.dataset.k);
  });

  // Physische Tastatur (Computer).
  const onKey = e => {
    if (!cur) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === '-' || e.key === '+') press('sign');
    else if (e.key === ',' || e.key === '.') press(',');
    else if (e.key === 'Backspace') press('back');
    else if (e.key === 'Enter' || e.key === 'Tab') press('next');
    else if (e.key === 'Escape') press('done');
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  // Tippen außerhalb schließt das Ziffernfeld.
  const onOutside = e => {
    if (!cur || pad.contains(e.target) || inputs.includes(e.target)) return;
    close();
  };
  document.addEventListener('pointerdown', onOutside);

  // Aufräumen, sobald das Formular nicht mehr angezeigt wird (nicht schon beim Adresswechsel,
  // denn die Rückfrage bei ungespeicherten Änderungen kann den Wechsel abbrechen).
  const cleanup = () => {
    pad.remove();
    document.body.classList.remove('keypad-open');
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('pointerdown', onOutside);
    observer.disconnect();
  };
  const observer = new MutationObserver(() => { if (!inputs[0]?.isConnected) cleanup(); });
  observer.observe(document.body, { childList: true, subtree: true });

  return { open, close };
}
