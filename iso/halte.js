// iso/halte.js — ronde 7 B (design/36_ov-mijn.html keuze vertrektijden B: haltebord met gele kop + amber regels op een paaltje, 4 vertrekken).
// Klik op een halte (iso/traffic.js H.clickStop → H.halte.show) → bord boven de halte, per beeld meebewegend ('frame'), elke 2 s ververst (H.transit.departures).
// Klik op het bord → het volledige vertrekbord (pick 'halte' → ui.js openBoard). Klik elders / ander kaartje / ✕ → weg. Vlag ?nohalte = oude stand (meteen ui.js-bord).
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null; if (!H || !H.on) return;
  if (new URLSearchParams(location.search).has('nohalte')) return;
  const css = `
  .h3d-hb { position: fixed; z-index: 30; width: 214px; transform: translate(-50%, calc(-100% - 26px)); font-size: 11px; line-height: 1.3; cursor: pointer; filter: drop-shadow(0 4px 10px rgba(0,0,0,.25)); }
  .h3d-hb[hidden] { display: none; }
  .h3d-hb .top { background: #f2c230; color: #1d2026; font: 700 11px system-ui, sans-serif; padding: 3px 8px; border-radius: 6px 6px 0 0; border: 1.5px solid #1d2026; border-bottom: 0; display: flex; gap: 6px; justify-content: space-between; }
  .h3d-hb .top .nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .h3d-hb .top .x { margin-left: 4px; opacity: .7; }
  .h3d-hb .scr { background: #16181c; color: #f3c64a; font: 500 11px/1.35 ui-monospace, Menlo, monospace; padding: 4px 8px; border: 1.5px solid #1d2026; border-radius: 0 0 6px 6px; }
  .h3d-hb .r { display: grid; grid-template-columns: 36px auto 1fr auto; gap: 6px; align-items: center; padding: 2px 0; white-space: nowrap; }
  .h3d-hb .ln { background: var(--c); color: #fff; border-radius: 4px; padding: 0 5px; font-weight: 700; font-size: 10px; text-align: center; min-width: 20px; text-shadow: 0 1px 1px rgba(0,0,0,.35); }
  .h3d-hb .hd { color: #f4efe2; overflow: hidden; text-overflow: ellipsis; max-width: 120px; }
  .h3d-hb .w { color: #9fa6b2; } .h3d-hb .w.nu { color: #f3c64a; font-weight: 700; }
  .h3d-hb .none { color: #9fa6b2; }
  .h3d-hb::after { content: ''; position: absolute; left: 50%; top: 100%; width: 4px; height: 24px; background: #3b3f45; transform: translateX(-50%); }`;
  let el = null, cur = null, timer = 0, own = false;
  const P = new THREE.Vector3();
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const hhmm = s => { s = Math.round(s / 60) % 1440; if (s < 0) s += 1440; return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };
  const clock = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  function mk() {
    if (el) return;
    const st = document.createElement('style'); st.textContent = css; document.head.appendChild(st);
    el = document.createElement('div'); el.className = 'h3d-hb'; el.hidden = true; document.body.appendChild(el);
    el.addEventListener('click', e => {
      if (!cur) return;
      if (e.target.closest('.x')) return hide();
      const hit = cur; own = true; H.clearSelection?.(); H.emit('pick', hit); own = false; // volledig bord (ui.js), haltebord blijft staan
    });
  }
  function draw() {
    if (!cur || !el) return;
    const now = H.now(), L = H.transit ? H.transit.departures(cur.g, now, 4) : [];
    const row = d => `<div class="r"><span>${hhmm(d.at)}</span><span class="ln" style="--c:${esc(d.col)}">${esc(d.ref || (d.k === 'train' ? 'trein' : 'bus'))}</span><span class="hd">${esc(d.head || d.name)}</span><span class="w${d.w < 60 ? ' nu' : ''}">${d.w < 60 ? 'nu' : Math.round(d.w / 60) + ' min'}</span></div>`;
    el.innerHTML = `<div class="top"><span class="nm">${esc(cur.name)}</span><span>${clock(now)}<span class="x" title="Sluiten">✕</span></span></div>`
      + `<div class="scr">${L.length ? L.map(row).join('') : '<div class="none">Geen vertrekken (4 uur)</div>'}</div>`;
  }
  function place() { // 3D-punt → scherm; achter de camera / buiten beeld / niet iso → verbergen
    if (!cur || !el) return;
    const cam = H.camera?.(), cv = document.querySelector('#view canvas');
    if (!cam || !cv || (H.getMode && H.getMode() !== 'iso')) { el.hidden = true; return; }
    P.set(cur.wx, cur.wy, cur.wz).project(cam);
    const r = cv.getBoundingClientRect(), x = r.left + (P.x + 1) / 2 * r.width, y = r.top + (1 - P.y) / 2 * r.height;
    const off = P.z > 1 || x < r.left - 20 || x > r.right + 20 || y < r.top || y > r.bottom + 40;
    el.hidden = off; if (!off) { el.style.left = x + 'px'; el.style.top = y + 'px'; }
  }
  function hide() { cur = null; clearInterval(timer); if (el) el.hidden = true; }
  H.halte = {
    show(hit) { // hit = { type 'halte', g, name, k, x, y, wx, wy, wz } (iso/traffic.js)
      if (!H.transit || hit.wx == null) return false;
      mk(); cur = hit; draw(); place();
      clearInterval(timer); timer = setInterval(draw, 2000);
      return true;
    },
    hide,
  };
  H.on('frame', place);
  H.on('mode', place);
  H.on('pick', hit => { if (!own && cur && hit !== cur) hide(); }); // ander pand/plek/leeg geklikt
})();
