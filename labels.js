// Heerlen 3D — namen op de kaart (DOM, zoals de pins): wijken/buurten ver weg, straatnamen dichtbij gedraaid langs de straat, stations.
// Data uit data/layers.js (H3D.layerData); fase 2: wijken/stations uit data/layers-g.js, straten per vak (H3D.on('vak')). Overlappende labels weglaten; dezelfde straatnaam hooguit één keer in beeld.
(() => {
  const POOL = 70, CELL = 250, FLOAT = 40, PF = 20, TILT = 0.45; // wijknamen liggen plat ±40 m boven de grond; PF = basis-lettergrootte (px) waarop de matrix schaalt
  let streets = null, places = [], stations = [];
  const grid = new Map(); // cel → straatankers
  const MAJOR = new Set(['primary', 'secondary', 'tertiary']);
  const PLACE = { suburb: [17, 30000], town: [17, 30000], village: [16, 30000], quarter: [15, 9000], neighbourhood: [13, 4200], hamlet: [13, 4200] }; // [lettergrootte, max afstand]

  const SEEN = new Set(); // fase 2: straten per vak (layers.streets + streetsN); ankers blijven staan (klein), dubbelen via het globale volgnummer
  function addStreets(list, N) {
    streets ||= [];
    list.forEach(([name, hw, xy], q) => {
      if (N) { if (SEEN.has(N[q])) return; SEEN.add(N[q]); }
      const cum = [0];
      for (let k = 2; k < xy.length; k += 2) cum.push(cum[cum.length - 1] + Math.hypot(xy[k] - xy[k - 2], xy[k + 1] - xy[k - 1]));
      const L = cum[cum.length - 1];
      if (L < 50) return;
      const n = Math.max(1, Math.round(L / 300)); // om de ±300 m een anker
      for (let a = 0; a < n; a++) {
        const at = L * (a + 0.5) / n;
        let s = 1; while (s < cum.length - 1 && cum[s] < at) s++;
        const t = (at - cum[s - 1]) / ((cum[s] - cum[s - 1]) || 1), k = (s - 1) * 2;
        const x = xy[k] + (xy[k + 2] - xy[k]) * t, y = xy[k + 1] + (xy[k + 3] - xy[k + 1]) * t;
        const dx = xy[k + 2] - xy[k], dy = xy[k + 3] - xy[k + 1], l = Math.hypot(dx, dy) || 1;
        const it = { name, major: MAJOR.has(hw), x, y, dx: dx / l, dy: dy / l, w: 10 + name.length * 6.3, h: null };
        streets.push(it);
        const ck = Math.floor(x / CELL) + '_' + Math.floor(y / CELL);
        (grid.get(ck) || grid.set(ck, []).get(ck)).push(it);
      }
    });
  }
  function prepare(d) {
    if (d.streets && !H3D.VAK) { streets = []; grid.clear(); SEEN.clear(); addStreets(d.streets); } // zonder data/v: alle straten uit layers.js
    streets ||= [];
    places = d.places.filter(p => PLACE[p[1]]).map(([name, kind, x, y]) => ({ name, kind, x, y, size: PLACE[kind][0], max: PLACE[kind][1], w: 12 + name.length * PLACE[kind][0] * 0.8, h: null }));
    H3D.wijkPlaces = places;
    stations = d.stations.map(([name, x, y]) => ({ name: 'Station ' + name, x, y, w: 30 + name.length * 7, h: null }));
  }

  // wijknaam aanklikken → H3D.onWijk(wijk) (ui.js). Klik loopt via de canvas (kern/tegels.js setupPicking), zodat slepen over een naam blijft werken
  H3D.clickLabel = (x, y) => { const h = hits.find(([b]) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]); if (!h || !H3D.onWijk) return false; H3D.onWijk(h[1]); return true; };
  const box = document.createElement('div'); box.id = 'labels';
  const els = [];
  let used = 0;
  function el(cls, text) {
    let e = els[used];
    if (!e) { e = document.createElement('span'); box.appendChild(e); els.push(e); }
    used++;
    if (e._t !== text) { e.textContent = text; e._t = text; }
    if (e.className !== cls) { e.className = cls; e.style.fontSize = ''; } // hergebruikt element: lettergrootte van een wijknaam niet meenemen naar een straatnaam
    e.style.display = '';
    return e;
  }

  const v = new THREE.Vector3(), v2 = new THREE.Vector3();
  const hOf = it => it.h ?? (H3D.chunks.has(Math.floor(it.x / H3D.areaInfo.km) + '_' + Math.floor(it.y / H3D.areaInfo.km)) ? (it.h = H3D.heightAt(it.x, it.y)) : null);
  function screen(it, lift, cam, W, Hh) { // → [sx, sy, afstand] of null
    const h = hOf(it); if (h == null) return null;
    v.copy(H3D.toWorld(it.x, it.y, h + lift));
    const d = v.distanceTo(cam.position) * H3D.lens();
    v.project(cam);
    if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return null;
    return [(v.x + 1) / 2 * W, (1 - v.y) / 2 * Hh, d];
  }
  const R = new THREE.Vector3(), F = new THREE.Vector3(), P = new THREE.Vector3();
  function flat(it, cam, W, Hh, s) { // → [a, b, c, d]: schermpixels per meter langs camera-rechts (a,b) en naar-de-camera (c,d) over de grond
    R.setFromMatrixColumn(cam.matrixWorld, 0); R.y = 0; R.normalize();
    F.setFromMatrixColumn(cam.matrixWorld, 2); F.y = 0; F.normalize(); // +z camera = naar achteren = naar de kijker toe
    const base = H3D.toWorld(it.x, it.y, it.h + FLOAT), L = 20, out = [];
    for (const D of [R, F]) { P.copy(base).addScaledVector(D, L).project(cam); out.push(((P.x + 1) / 2 * W - s[0]) / L, ((1 - P.y) / 2 * Hh - s[1]) / L); }
    return out;
  }
  const boxes = [], hits = []; // hits: [vakje, wijk] van geplaatste wijknamen (aanklikbaar via H3D.clickLabel)
  const free = b => !boxes.some(q => b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]);

  function place() {
    used = 0; boxes.length = 0; hits.length = 0;
    if (streets) {
      const cam = H3D.camera(), W = innerWidth, Hh = innerHeight, camD = H3D.cameraDistance() * H3D.lens();
      // pins en hun namen gaan voor: hun plek telt als bezet
      for (const b of H3D.pinBoxes || []) boxes.push(b); // vakjes van pin-namen (ui.js placePins), niet uit de DOM meten: dat dwong elk beeld een layout af
      if (H3D.layerOn('wijken')) {
        const list = [];
        for (const it of [...places, ...stations]) {
          const st = !it.kind;
          const s = screen(it, st ? 15 : FLOAT, cam, W, Hh); if (!s) continue;
          if (st ? s[2] > 7000 : s[2] > it.max || s[2] < (it.size >= 15 ? 450 : 350)) continue;
          if (!st) { // plat liggend: tekst-x = camera-rechts over de grond, tekst-y = naar de camera toe → CSS-matrix uit geprojecteerde grondvectoren
            const m = flat(it, cam, W, Hh, s), want = Math.max(12, Math.min(it.size * 3.4, it.size * 2.2 * 2500 / s[2])); // lettergrootte (px): groter dichtbij, geklemd
            const k = want / PF / (Math.hypot(m[0], m[1]) || 1); // matrix zo schalen dat de breedte-as precies die grootte geeft; plat blijft plat
            const n = Math.hypot(m[0], m[1]); // half liggend: hoogte-as mengen tussen plat (op de grond) en rechtop (TILT 0 = rechtop, 1 = plat)
            it.m = [m[0] * k, m[1] * k, m[2] * TILT * k, (m[3] * TILT + n * (1 - TILT)) * k];
          }
          list.push([it, s, st ? 0 : -it.size]);
        }
        list.sort((a, b) => a[2] - b[2] || a[1][2] - b[1][2]);
        for (const [it, [sx, sy], st] of list) {
          let hw = it.w / 2, hh = 9;
          if (it.size) { const [a, b2, c, d] = it.m, tw = it.w * PF / it.size / 2, th = PF / 2 + 2; hw = Math.abs(a) * tw + Math.abs(c) * th; hh = Math.abs(b2) * tw + Math.abs(d) * th; }
          const b = [sx - hw, sy - hh, sx + hw, sy + hh];
          if (!free(b)) continue;
          boxes.push(b);
          const e = el(st === 0 ? 'lb st' : H3D.wijkOn === it ? 'lb pl on' : 'lb pl', it.name);
          if (it.size) hits.push([b, it]);
          if (it.size) { e.style.fontSize = PF + 'px'; e.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) matrix(${it.m.map(q => q.toFixed(4)).join(',')},0,0) translate(-50%,-50%)`; }
          else e.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%)`;
        }
      }
      if (H3D.layerOn('straten') && H3D.U.uIso.value > 0.5 && camD < 1800) { // buiten iso staan de namen al in de kaarttegels (PDOK/CARTO)
        const [tx, ty] = H3D.target(), R = Math.min(1600, camD * 1.6), c0 = Math.floor((tx - R) / CELL), c1 = Math.floor((tx + R) / CELL), r0 = Math.floor((ty - R) / CELL), r1 = Math.floor((ty + R) / CELL);
        const list = [];
        for (let i = c0; i <= c1; i++) for (let j = r0; j <= r1; j++) for (const it of grid.get(i + '_' + j) || []) {
          const s = screen(it, 1.5, cam, W, Hh); if (!s || s[2] > (it.major ? 1500 : 950)) continue;
          list.push([it, s]);
        }
        list.sort((a, b) => (b[0].major - a[0].major) || a[1][2] - b[1][2]);
        const seen = new Set();
        for (const [it, [sx, sy]] of list) {
          if (seen.has(it.name) || used >= POOL) continue;
          // hoek op het scherm: punt 10 m verder langs de straat projecteren
          v2.copy(H3D.toWorld(it.x + it.dx * 10, it.y + it.dy * 10, it.h + 1.5)).project(cam);
          let ang = Math.atan2(-(v2.y - v.copy(H3D.toWorld(it.x, it.y, it.h + 1.5)).project(cam).y) * Hh, (v2.x - v.x) * W);
          if (ang > Math.PI / 2) ang -= Math.PI; else if (ang < -Math.PI / 2) ang += Math.PI;
          const cs = Math.abs(Math.cos(ang)), sn = Math.abs(Math.sin(ang)), hw = (it.w * cs + 14 * sn) / 2, hh = (it.w * sn + 14 * cs) / 2;
          const b = [sx - hw, sy - hh, sx + hw, sy + hh];
          if (!free(b)) continue;
          boxes.push(b); seen.add(it.name);
          const e = el(it.major ? 'lb sr mj' : 'lb sr', it.name);
          e.style.transform = `translate(${sx.toFixed(1)}px,${sy.toFixed(1)}px) translate(-50%,-50%) rotate(${ang.toFixed(3)}rad)`;
        }
      }
    }
    for (let k = used; k < els.length; k++) if (els[k].style.display !== 'none') els[k].style.display = 'none';
  }

  let need = true;
  H3D.on('frame', () => { need = true; });
  H3D.on('layer', () => { need = true; H3D.redraw(); });
  // los van het tekenen bijwerken (hooguit 1× per beeld, na de pins)
  // iso-pannen: 3 van de 4 beelden alleen de laag verschuiven (H3D.panShift); stilstand = altijd volledig (randen vullen)
  // 2026-12-11: opnieuw plaatsen pas na PAN_RE px verschuiving (was elk 4e beeld = alle namen opnieuw rasteren); ?oudlabels = oud. ?oudhalo = oude vervaagde gloed (style.css)
  const OUDLB = /[?&]oudlabels\b/.test(location.search), PAN_RE = 240;
  if (/[?&]oudhalo\b/.test(location.search)) document.documentElement.classList.add('oudhalo'), addEventListener('DOMContentLoaded', () => document.body.classList.add('oudhalo'));
  let ref = null, skip = 0;
  H3D.on('still', () => { ref = null; need = true; box.classList.remove('zoom'); });
  if (!/[?&]nolbfade\b/.test(location.search)) H3D.on('zoomstap', () => box.classList.add('zoom')); // straatnamen weg tijdens scrollzoom, infaden bij stilstand (style.css #labels.zoom); ?nolbfade = oud
  (function tick() {
    requestAnimationFrame(tick); if (!need) return; need = false;
    const s = H3D.panShift?.(ref);
    if (s && (OUDLB ? ++skip < 4 : Math.hypot(s[0], s[1]) < PAN_RE)) { box.style.transform = `translate(${s[0].toFixed(1)}px,${s[1].toFixed(1)}px)`; return; }
    skip = 0; box.style.transform = ''; place(); ref = H3D.panRef?.();
  })();
  document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('pins').before(box);
    if (H3D.layerData) prepare(H3D.layerData);
  });
  H3D.on('layers', prepare);
  H3D.on('vak', (i, j, v) => { const L = v?.layers; if (H3D.VAK && L?.streets) { addStreets(L.streets, L.streetsN); need = true; } });
  for (const v of H3D.vakData?.values() || []) if (H3D.VAK && v?.layers?.streets) addStreets(v.layers.streets, v.layers.streetsN); // vakken die al binnen waren
})();
