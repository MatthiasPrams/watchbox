// Bildausschnitt wählen: Bild verschieben (ziehen) und zoomen (Zwei-Finger-Geste, Regler oder Mausrad).
// Ergebnis ist ein quadratischer Ausschnitt; er passt zur Übersichtskachel und zur Detailansicht.

const OUT = 1000; // Kantenlänge des gespeicherten Ausschnitts in Pixeln

/**
 * Öffnet den Editor.
 * @param {string} src  Quellbild (Data-URL)
 * @param {{sx:number, sy:number, size:number}|null} crop  zuletzt gewählter Ausschnitt in Quellpixeln
 * @returns {Promise<{image:string, crop:{sx:number, sy:number, size:number}}|null>}  null bei Abbruch
 */
export function cropImage(src, crop = null) {
  return new Promise(resolve => {
    const ov = document.createElement('div');
    ov.className = 'overlay cropper';
    ov.innerHTML = `
      <div class="ov-label">Ausschnitt wählen</div>
      <div class="crop-frame"><img alt="" draggable="false"></div>
      <div class="crop-hint muted small">Bild mit dem Finger verschieben, mit zwei Fingern zoomen</div>
      <div class="crop-zoom">
        <span>−</span><input type="range" min="0" max="1000" value="0" aria-label="Zoom"><span>+</span>
      </div>
      <div class="btnrow">
        <button class="btn" data-act="cancel">Abbrechen</button>
        <button class="btn primary" data-act="ok">Übernehmen</button>
      </div>`;
    document.body.appendChild(ov);

    const frame = ov.querySelector('.crop-frame');
    const img = ov.querySelector('img');
    const range = ov.querySelector('input[type=range]');
    const MAX_ZOOM = 6;
    let W = 0, H = 0, F = 0, minS = 1, s = 1, x = 0, y = 0;

    const clamp = () => {
      s = Math.min(Math.max(s, minS), minS * MAX_ZOOM);
      x = Math.min(0, Math.max(F - W * s, x));
      y = Math.min(0, Math.max(F - H * s, y));
    };
    const draw = () => {
      clamp();
      img.style.transform = `translate(${x}px, ${y}px) scale(${s})`;
      range.value = Math.round(Math.log(s / minS) / Math.log(MAX_ZOOM) * 1000);
    };
    // Zoom um einen Punkt (px, py) im Rahmen, damit dieser Punkt an Ort und Stelle bleibt.
    const zoomAt = (s2, px, py) => {
      s2 = Math.min(Math.max(s2, minS), minS * MAX_ZOOM);
      x = px - (px - x) * (s2 / s);
      y = py - (py - y) * (s2 / s);
      s = s2;
      draw();
    };

    const layout = () => {
      F = frame.clientWidth;
      minS = Math.max(F / W, F / H);
      draw();
    };

    img.onload = () => {
      W = img.naturalWidth; H = img.naturalHeight;
      img.style.width = W + 'px';
      img.style.height = H + 'px';
      F = frame.clientWidth;
      minS = Math.max(F / W, F / H);
      if (crop && crop.size > 0) {
        s = F / crop.size; x = -crop.sx * s; y = -crop.sy * s;
      } else {
        s = minS; x = (F - W * s) / 2; y = (F - H * s) / 2; // zentriert, bildfüllend
      }
      draw();
    };
    img.src = src;
    window.addEventListener('resize', layout);

    // Zeiger: ein Finger verschiebt, zwei Finger zoomen und verschieben.
    const pointers = new Map();
    let last = null;
    const local = e => { const r = frame.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const gesture = () => {
      const p = [...pointers.values()];
      if (p.length === 1) return { cx: p[0].x, cy: p[0].y, d: 0 };
      return { cx: (p[0].x + p[1].x) / 2, cy: (p[0].y + p[1].y) / 2, d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) };
    };
    frame.addEventListener('pointerdown', e => {
      frame.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      last = gesture();
    });
    frame.addEventListener('pointermove', e => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, local(e));
      const g = gesture();
      if (last) {
        x += g.cx - last.cx;
        y += g.cy - last.cy;
        if (g.d && last.d) zoomAt(s * g.d / last.d, g.cx, g.cy);
        else draw();
      }
      last = g;
    });
    const up = e => { pointers.delete(e.pointerId); last = pointers.size ? gesture() : null; };
    frame.addEventListener('pointerup', up);
    frame.addEventListener('pointercancel', up);
    frame.addEventListener('wheel', e => {
      e.preventDefault();
      const p = local(e);
      zoomAt(s * Math.exp(-e.deltaY * 0.0015), p.x, p.y);
    }, { passive: false });
    range.addEventListener('input', () => {
      zoomAt(minS * Math.pow(MAX_ZOOM, range.value / 1000), F / 2, F / 2);
    });

    const finish = result => {
      window.removeEventListener('resize', layout);
      ov.remove();
      resolve(result);
    };
    ov.querySelector('[data-act=cancel]').onclick = () => finish(null);
    ov.querySelector('[data-act=ok]').onclick = () => {
      const c = { sx: -x / s, sy: -y / s, size: F / s };
      const size = Math.min(OUT, Math.round(c.size)); // nicht hochskalieren
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, c.sx, c.sy, c.size, c.size, 0, 0, size, size);
      finish({ image: canvas.toDataURL('image/jpeg', 0.88), crop: c });
    };
  });
}
