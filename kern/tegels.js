// Zuid-Limburg 3D — kern/tegels.js: kaarttegels op het terrein, snelheid (LoD/schaduw rond doel), aanklikken.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Kaarttegels op het terrein: detail naar afstand ----------
const TS = 256, lon2px = (lon, z) => (lon + 180) / 360 * TS * 2 ** z;
const lat2py = (lat, z) => { const f = lat * Math.PI / 180; return (1 - Math.log(Math.tan(f) + 1 / Math.cos(f)) / Math.PI) / 2 * TS * 2 ** z; };
const tileQ = []; let tileBusy = 0;
function chunkDist(c, p, vert = 0.8) { // afstand van punt p tot het vak (vlak), hoogte telt voor `vert`
  const x0 = c.x0 - O[0], x1 = x0 + area.km, z1 = -(c.y0 - O[1]), z0 = z1 - area.km;
  const dx = Math.max(x0 - p.x, 0, p.x - x1), dz = Math.max(z0 - p.z, 0, p.z - z1), dy = Math.max(0, p.y - heightAt(c.x0 + 500, c.y0 + 500));
  return Math.hypot(dx, dz, dy * vert);
}
// smallere lens (Plat) = camera verder weg; afstanden omrekenen naar wat je ziet bij de gewone lens
// iso: alles even groot (geen perspectief) → afstand tot de camera × lens ≈ afstand waarop de gewone lens hetzelfde toont
const lens = () => camera === ortho ? isoHalf() / TAN21 / camera.position.distanceTo(controls.target) : Math.tan(persp.fov * Math.PI / 360) / TAN21;
const viewDist = () => camera.position.distanceTo(controls.target) * lens();
// halve breedte van het schaduwkader (en waarbinnen panden schaduw werpen)
const shHalf = () => QS.has('shclose') ? isoHalf() : Math.max(isoHalf(), ISO_LEVELS[1]); // dichtste stand houdt het schaduwkader van de stand ervoor: inzoomen = geen nieuwe schaduwkaart (?shclose = oud, scherper)
const shadowExt = () => camera === ortho ? Math.max(350, Math.min(3000, Math.max(shHalf() * ortho.right / ISO_H0, shHalf() * 2.2) * 1.1))
  : Math.max(350, Math.min(2600, viewDist() * 1.1));
// schaduwkader schuift vooruit in de laatste schuifrichting (zelfde kosten, schaduw ligt al klaar waar je heen gaat); render-lus zet shC
const shC = new THREE.Vector3(), shLast = new THREE.Vector3(), shDir = new THREE.Vector3(), SH_AHEAD = 0.25, shFw = new THREE.Vector3(), DRV_SH = 280; // DRV_SH: zover vooruit moet de schaduw kloppen tijdens rijden (m) // meer = achterkant van het beeld valt buiten het kader
let shKeep = false;
H.lens = lens;
const treeDist = d => camera === ortho && !QS.has('treedist') ? isoHalf() / TAN21 : d; // gelijkwaardige afstand voor bomen/straatmeubilair (?treedist = oud: per vak)
H.treeDist = treeDist;
function wantLevel(c) {
  if (camera === ortho) { // iso: overal dezelfde schaal → tegelniveau uit meters per schermpixel (incl. pixeldichtheid), niet uit afstand
    const h = isoHalf(), mpp = 2 * h / (renderer.domElement.clientHeight * PR); // tegel z: ±98 730 / 2^z m per px op 50,9° NB
    const z = Math.min(18, Math.max(15, Math.ceil(Math.log2(98730 / mpp) - 0.15))); // iso: geen z14 (A1)
    return chunkDist(c, controls.target, 0) < Math.max(h * ortho.right / ISO_H0, h * 2.3) ? z : Math.max(15, z - 2); // buiten beeld grover
  }
  const d = chunkDist(c, camera.position) * lens();
  return d < 650 ? 18 : d < 1700 ? 17 : d < 4500 ? 16 : d < 9000 ? 15 : 14;
}
// ---------- Snelheid: ver weg lichte gebouwen, schaduw alleen rond het doel ----------
const LO_FAR = 2300, SHADOW_OFF = 3600;
// iso: welke muurstukken naar de camera wijzen (bit 0 = altijd, bit 1+q = richting q); tijdens draaien/vliegen alles
function isoWallMask() {
  if (camera !== ortho || fly || intro) return WALL_ALL;
  const a = Math.atan2(camera.position.z - controls.target.z, camera.position.x - controls.target.x), Q = Math.PI / 2;
  const off = (((a - Q / 2) % Q) + Q) % Q;
  if (Math.min(off, Q - off) > 2 * Math.PI / 180) return WALL_ALL;
  let m = 1;
  for (let q = 0; q < 4; q++) if (Math.cos(a - q * Q) > 0) m |= 2 << q;
  return m;
}
function setWallMask(m) { let ch = false; for (const c of H.chunks.values()) { if (wallGroups(c, m)) ch = true; if (c.hc && wallGroups(c.hc, m)) ch = true; } return ch; } // c.hc = HLOD (kern/hlod.js)
on('turn', () => { if (setWallMask(WALL_ALL)) redraw(); }); // meteen alles, updateDetail loopt maar elke 400 ms
// ---------- 105: LoD-wissels zonder ploppen (?no105 = oud) ----------
// Aantal bomen: krimpen/groeien in de vertex shader (kern/bossen.js, aTA > 0 = groeit vanaf die tijd, < 0 = krimpt tot −aTA, 0,3 s) i.p.v. count ineens.
// Vorm (geoHi ↔ geoLo): alleen bij stilstand of verstopt in een zoomstap. H.lodPre (vanuit kern/post.js zoomDraw, vóór het referentiebeeld)
// zet alles meteen op de eindstand van de zoomstap: het geschaalde beeld verbergt de wissel, het scherpe eindbeeld toont al de nieuwe stand.
const NO105 = QS.has('no105'), TREE_SHRINK = 0.3;
const zoomNow = () => typeof zoomOn === 'function' && zoomOn();
const pre105 = () => zoomNow() && !!fly && !!fly.lod105;
const treeF = (c, dT) => driveCam ? (chunkDist(c, camera.position) < DRV_FAR + 100 ? 1 : 0) : dT < 1800 ? 1 : dT < 4000 ? 1 / 3 : dT < 8000 ? 1 / 8 : 0;
function treeCount(im, n, now) { // now = meteen (verborgen achter de zoomstap); true = er wisselde iets
  const A = im.aTA.array, w = im.want ?? im.count, t = nowS();
  if (now) {
    if (n === w && im.count === n) return false;
    for (let k = 0; k < n; k++) A[k] = 0; // volgroeid
    im.aTA.needsUpdate = true; im.count = im.want = n; return true;
  }
  if (n === w) return false;
  TREE_U.uTT.value = t;
  if (n > w) {
    for (let k = w; k < n; k++) {
      if (k < im.count && A[k] < 0) { const s = Math.min(1, Math.max(0, (-A[k] - t) / TREE_SHRINK)); A[k] = t - s * TREE_FADE; } // kromp nog: vanaf de huidige grootte terug groeien
      else A[k] = t + Math.random() * TREE_SPREAD;
    }
    im.count = Math.max(im.count, n); treeFadeEnd = Math.max(treeFadeEnd, t + TREE_SPREAD + TREE_FADE);
  } else {
    for (let k = n; k < w; k++) { const s = Math.min(1, Math.max(0, (t - A[k]) / TREE_FADE)); A[k] = -(t + s * TREE_SHRINK) - 1e-3; } // krimpt vanaf de huidige grootte
    im.shrinkEnd = t + TREE_SHRINK; treeFadeEnd = Math.max(treeFadeEnd, im.shrinkEnd);
  }
  im.want = n; im.aTA.needsUpdate = true; return true;
}
function treeTrim(im) { // krimpen klaar → count echt omlaag (minder werk); updateDetail loopt elke 400 ms
  if (im.want === undefined || im.count <= im.want || nowS() < im.shrinkEnd) return false;
  im.count = im.want; return true;
}
const lpP = new THREE.Vector3(), lpT = new THREE.Vector3();
H.lodPre = f => { // nieuwe zoomstap (zoomfx): bomen/straatmeubilair meteen op de eindstand; kern/post.js roept dit aan vóór zoomRef
  if (NO105 || !f || f.lod105 || camera !== ortho || driveCam || f.hb === undefined) return false;
  f.lod105 = true;
  const z0 = ortho.zoom; lpP.copy(camera.position); lpT.copy(controls.target);
  ortho.zoom = ISO_H0 / f.hb; const D = isoD(f.hb); // zelfde eindstand als zoomRef(f, true)
  controls.target.copy(f.b); camera.position.sub(lpT).setLength(D).add(f.b);
  let ch = false;
  try {
    renderer.getDrawingBufferSize(dbs);
    for (const c of H.chunks.values()) for (const im of c.trees || []) {
      const dT = treeDist(chunkDist(c, camera.position) * lens()), lo = dbs.y / (2 * dT * TAN21) < TREE_LO_PPM;
      const g = lo ? im.geoLo : im.geoHi; if (im.geometry !== g) { im.geometry = g; ch = true; }
      if (treeCount(im, Math.round(im.full * treeF(c, dT)), true)) ch = true;
    }
    emit('lodpre'); // iso/props.js, farm.js, straat.js: eigen detail() met deze camera, zonder overgang
  } finally { ortho.zoom = z0; camera.position.copy(lpP); controls.target.copy(lpT); }
  if (ch) shadowDirty = true;
  return ch;
};
function updateDetail() {
  const mv = moveNow; // tijdens bewegen alleen grover (goedkoper) maken; fijner, schaduw en emit('detail') pas bij stilstand
  let ch = setWallMask(isoWallMask());
  const dist = viewDist();
  const shadows = !QS.has('noshadow') && (U.uBaked.value > 0.5 || sun.castShadow ? dist < SHADOW_OFF + 300 : dist < SHADOW_OFF - 300); // marge: niet steeds wisselen; ?noshadow = test (strepen op mobiel)
  if (shadows !== sun.castShadow && !mv) { sun.castShadow = shadows; ch = true; }
  const S = shadowExt() + 200;
  // iso: één terreinstap voor alle vakken naar pixels per meter (ortho = overal dezelfde schaal): rastercel 10 m ≥ ±6 px, anders grover
  // (fijn terrein ver uitgezoomd = piepkleine driehoeken, kostte ±25 ms GPU op Iris Pro)
  renderer.getDrawingBufferSize(dbs);
  const ppm = camera === ortho ? dbs.y / (2 * isoHalf()) : 0, isoSt = ppm >= 0.6 ? 1 : ppm >= 0.3 ? 2 : 4;
  for (const c of H.chunks.values()) {
    const d = chunkDist(c, camera.position) * lens(), far = !!c.lo && camera !== ortho && (c.lo.visible ? d > LO_FAR - 200 : d > LO_FAR + 200); // iso: altijd LoD 2.2 (A1)
    if (c.mesh && c.lo && c.lo.visible !== far && (far || !mv)) { c.lo.visible = far; c.mesh.visible = !far; ch = true; }
    const cast = shadows && !far && chunkDist(c, shC, 0) < S;
    if (c.mesh && !c.growing && c.mesh.castShadow !== cast && !mv) { c.mesh.castShadow = cast; ch = true; }
    if (c.trees) { // bomen: dichtbij alles, verder weg uitgedund, heel ver weg geen
      const dT = treeDist(d); // iso: voor alle vakken gelijk (alleen de zoomstand telt) → schuiven wisselt geen bomen meer per vak
      const f = treeF(c, dT), lo = dbs.y / (2 * dT * TAN21) < TREE_LO_PPM; // d × lens → px/m zoals in iso
      const skip = !NO105 && pre105(); // 105: zoomstap is al vooraf op de eindstand gezet (H.lodPre)
      for (const im of c.trees) {
        const cs = cast && f === 1 && !driveCam; // rijden: bomen werpen geen schaduw (scheelt schaduwpass)
        if (NO105) {
          const g = lo ? im.geoLo : im.geoHi; if (im.geometry !== g && (lo || !mv)) { im.geometry = g; ch = true; }
          const n = Math.round(im.full * f);
          if (n > im.count) { const t = nowS(); TREE_U.uTT.value = t; const A = im.aTA.array; for (let k = im.count; k < n; k++) A[k] = t + Math.random() * TREE_SPREAD; im.aTA.needsUpdate = true; treeFadeEnd = t + TREE_SPREAD + TREE_FADE; im.count = n; ch = true; }
          else if (n < im.count) { im.count = n; ch = true; }
        } else {
          if (!skip) { const g = lo ? im.geoLo : im.geoHi; if (im.geometry !== g && (!mv || zoomNow())) { im.geometry = g; ch = true; } } // vorm alleen bij stilstand of verstopt in de zoomstap
          if (!skip && treeCount(im, Math.round(im.full * f), false)) ch = true;
          if (treeTrim(im)) ch = true;
        }
        if (im.castShadow !== cs && !mv) { im.castShadow = cs; ch = true; }
      }
    }
    const st = camera === ortho ? isoSt : d < 2500 ? 1 : d < 6000 ? 2 : 4; // terrein grover ver weg (naden vallen weg tegen de ondergrond); iso: overal dezelfde stap (geen naden)
    if (st !== c.tStep && (st > c.tStep || !mv)) { c.tStep = st; c.terrain.geometry.setIndex(terrIndex(c.demN, st)); ch = true; }
  }
  if (typeof hlDetail === 'function' && hlDetail(mv)) ch = true; // 88: ver uitgezoomd vereenvoudigde panden (kern/hlod.js)
  if (ch) { shadowDirty = true; redraw(); }
  if (!mv) emit('detail', dist); // iso/*.js: eigen uitdunning naar afstand (H.chunkDist(c) × H.lens()); bij stilstand
}
H.viewDist = () => viewDist();
H.chunkDist = (c, p = camera.position) => chunkDist(c, p);
function texture(c, z) {
  const tok = c.texTok = (c.texTok || 0) + 1, st = style;
  const corners = [[c.x0, c.y0], [c.x0 + area.km, c.y0], [c.x0, c.y0 + area.km], [c.x0 + area.km, c.y0 + area.km]].map(([x, y]) => rd2wgs(x, y));
  const pxs = corners.map(([la, lo]) => lon2px(lo, z)), pys = corners.map(([la]) => lat2py(la, z));
  const tx0 = Math.floor(Math.min(...pxs) / TS), tx1 = Math.floor(Math.max(...pxs) / TS), ty0 = Math.floor(Math.min(...pys) / TS), ty1 = Math.floor(Math.max(...pys) / TS);
  const cv = document.createElement('canvas'); cv.width = (tx1 - tx0 + 1) * TS; cv.height = (ty1 - ty0 + 1) * TS;
  const ctx = cv.getContext('2d', { willReadFrequently: st === 'kaart' }); ctx.fillStyle = STYLES[st].bg; ctx.fillRect(0, 0, cv.width, cv.height);
  let todo = (tx1 - tx0 + 1) * (ty1 - ty0 + 1), ok = 0;
  const finish = () => {
    if (tok !== c.texTok || st !== style) return;
    if (moveNow) { setTimeout(finish, 150); return; } // omkleuren + uploaden niet midden in een beweging
    if (!ok) { c.level = z; return; } // offline: kale kleur houden
    if (st === 'kaart') recolor(ctx, landCanvas(c, z, tx0, ty0, cv.width, cv.height));
    const N = c.demN, s = c.demStep, uv = c.terrain.geometry.attributes.uv;
    for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
      const [la, lo] = rd2wgs(c.x0 + q * s, c.y0 + area.km - r * s), k = r * N + q;
      uv.setXY(k, (lon2px(lo, z) - tx0 * TS) / cv.width, 1 - (lat2py(la, z) - ty0 * TS) / cv.height);
    }
    uv.needsUpdate = true;
    const tex = H.freeAfterUpload(new THREE.CanvasTexture(cv));
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const m = c.terrain.material;
    m.map?.dispose(); m.map = tex; m.color.set('#ffffff'); m.needsUpdate = true;
    c.level = z; redraw();
  };
  for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) tileQ.push({
    c, tok, pri: () => -c.wantZ, run: done => {
      const img = new Image(); img.crossOrigin = 'anonymous';
      img.onload = () => { if (tok === c.texTok) { ctx.drawImage(img, (tx - tx0) * TS, (ty - ty0) * TS); ok++; } done(); };
      img.onerror = () => done();
      img.src = STYLES[st].url(z, tx, ty);
    }, after: () => { if (--todo === 0) finish(); },
  });
  pumpTiles();
}
// PDOK pastel tekent wegen roze (#ffbfb3) en geel (#fff2b3) → grijs. Herkennen op tint: rood sterkst en (g−b)/(r−min)
// ≈ 0,16 (roze) of ≈ 0,83 (geel); pand-perzik #ffe6cc = 0,51 en groen (g sterkst) blijven. Randpixels (wit + weg) gaan naar wit + grijs.
// Daarna: (bijna) witte kaartgrond → kleur van het landgebruik (lappendeken), lichtblauw water → dieper blauw.
const ROAD_GREY = [206, 203, 199], PINK = [255, 191, 179], YEL = [255, 242, 179], WATER = [126, 174, 211];
function recolor(ctx, land) {
  const W = ctx.canvas.width, Hh = ctx.canvas.height, im = ctx.getImageData(0, 0, W, Hh), d = im.data, ld = land.getContext('2d').getImageData(0, 0, W, Hh).data;
  for (let k = 0; k < d.length; k += 4) {
    let r = d[k], g = d[k + 1], b = d[k + 2];
    const mn = Math.min(r, g, b), mx = Math.max(r, g, b), ch = mx - mn;
    if (r >= g && r >= b && ch >= 6) {
      const q = (g - b) / ch, src = q < 0.3 ? PINK : q > 0.72 ? YEL : null;
      if (src) {
        const a = Math.min(1, ch / 76);
        d[k] = r = Math.max(0, Math.min(255, r + (ROAD_GREY[0] - src[0]) * a)); d[k + 1] = g = Math.max(0, Math.min(255, g + (ROAD_GREY[1] - src[1]) * a)); d[k + 2] = b = Math.max(0, Math.min(255, b + (ROAD_GREY[2] - src[2]) * a));
        continue;
      }
    }
    if (b > r + 12 && b >= g) { const a = Math.min(1, (b - r) / 40) * 0.8; d[k] = r + (WATER[0] - r) * a; d[k + 1] = g + (WATER[1] - g) * a; d[k + 2] = b + (WATER[2] - b) * a; continue; }
    const w = Math.min(1, Math.max(0, (mn - 222) / 22)) * Math.min(1, Math.max(0, (24 - ch) / 14)); // hoe "kaartwit"
    if (w > 0) for (let i = 0; i < 3; i++) d[k + i] += (ld[k + i] - d[k + i]) * w;
  }
  ctx.putImageData(im, 0, 0);
}
// landgebruik (data/layers.js `land` + bossen) op een canvas in tegelpixels; grote vlakken eerst, kleine erbovenop
const LAND_C = { akker: ['#efe0a4', '#e6e7a8', '#f1d59e', '#dfe9a6'], erf: ['#ead9bf'], weide: ['#c9e4a4'], gras: ['#c4e2a0'], park: ['#b3d996'], boomgaard: ['#c2dc98'],
  tuin: ['#d3e6ae'], sport: ['#b9df9c'], kerkhof: ['#bcd3a6'], wonen: ['#f1e2cf'], werk: ['#e9dcef'], winkel: ['#f5d8d0'], industrie: ['#ddd6e8'], bouw: ['#e8dcc0'],
  heide: ['#dcc6dc'], struik: ['#c6dca4'], bos: ['#a3cc88'] };
let landPolys = null; const landPer = new WeakMap(); // fase 2: per c.vak (land/woods die het vak raken; kleur via globaal volgnummer landN)
function landList(land, woods, N) {
  return [...(land || []).map(([k, a], q) => [k, a, N ? N[q] : q]), ...(woods || []).map(([, a]) => ['bos', a, 0])].map(([k, a, n]) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, A = 0;
    for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]); const j = (i + 2) % a.length; A += a[i] * a[j + 1] - a[j] * a[i + 1]; }
    const pal = LAND_C[k] || LAND_C.gras;
    return { a, x0, y0, x1, y1, A: Math.abs(A), col: pal[(n * 7919) % pal.length] };
  }).sort((p, q) => q.A - p.A);
}
function landCanvas(c, z, tx0, ty0, W, Hh) {
  const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
  const x = cv.getContext('2d'); x.fillStyle = STYLES.kaart.bg; x.fillRect(0, 0, W, Hh);
  let polys;
  if (H.VAK) { const L = c.vak?.layers; if (!L) return cv; polys = landPer.get(L); if (!polys) landPer.set(L, polys = landList(L.land, L.woods, L.landN)); }
  else { const d = H.layerData; if (!d) return cv; polys = landPolys ||= landList(d.land, d.woods); }
  const ox = tx0 * TS, oy = ty0 * TS, X0 = c.x0 - 50, Y0 = c.y0 - 50, X1 = c.x0 + area.km + 50, Y1 = c.y0 + area.km + 50;
  for (const p of polys) {
    if (p.x1 < X0 || p.x0 > X1 || p.y1 < Y0 || p.y0 > Y1) continue;
    x.beginPath();
    for (let i = 0; i < p.a.length; i += 2) { const [la, lo] = rd2wgs(p.a[i], p.a[i + 1]); const px = lon2px(lo, z) - ox, py = lat2py(la, z) - oy; i ? x.lineTo(px, py) : x.moveTo(px, py); }
    x.fillStyle = p.col; x.fill();
  }
  return cv;
}
function pumpTiles() {
  tileQ.sort((a, b) => a.pri() - b.pri());
  while (tileBusy < 12 && tileQ.length) {
    const t = tileQ.shift();
    if (t.tok !== t.c.texTok) { t.after(); continue; }
    tileBusy++;
    t.run(() => { tileBusy--; t.after(); pumpTiles(); });
  }
}
let lastLod = 0;
function updateTextures(now) {
  if (now - lastLod < 400) return;
  lastLod = now;
  updateDetail();
  if (camera === ortho || driveCam || moveNow) return; // iso: eigen grond (iso/ground.js) i.p.v. PDOK-tegels → niets laden; terug naar Oud laadt vanzelf bij. Bewegen: pas bij stilstand
  for (const c of H.chunks.values()) {
    const z = wantLevel(c); c.wantZ = z;
    if (z !== c.level && z !== c.pendingZ) { c.pendingZ = z; texture(c, z); }
  }
}
H.setStyle = s => {
  if (!STYLES[s] || s === style) return;
  style = s; try { localStorage.setItem('h3d.style', s); } catch {}
  ground?.material.color.set(STYLES[s].bg);
  for (const c of H.chunks.values()) { c.level = 0; c.pendingZ = 0; }
  lastLod = 0; emit('style', s); redraw();
};
H.getStyle = () => style;

// ---------- Aanklikken: pand of grond ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
let selMesh = null;
function setupPicking(dom) {
  let down = null;
  dom.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY, performance.now()]; });
  dom.addEventListener('pointerup', e => {
    if (!e.isTrusted || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || performance.now() - down[2] > 600) return;
    if (H.clickStop?.(e.clientX, e.clientY)) return; // halte/station aangeklikt (iso/traffic.js → ui.js vertrekbord)
    if (H.clickLabel?.(e.clientX, e.clientY)) return; // wijknaam aangeklikt (labels.js → ui.js wijk-filter)
    const r = dom.getBoundingClientRect();
    ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const objs = [];
    for (const c of H.chunks.values()) { if (c.mesh) objs.push(c.mesh); objs.push(c.terrain); }
    const hit = ray.intersectObjects(objs, false)[0];
    selKey = null;
    if (!hit) { select(null); emit('pick', null); return; }
    const c = hit.object.userData.chunk, [x, y] = toRD(hit.point);
    if (hit.object === c.mesh) {
      selKey = null;
      const b = buildingOf(c, hit.faceIndex), here = byBuilding.get(c.i + '_' + c.j + ':' + b) || [];
      select(c, b, !!here.length);
      emit('pick', { type: 'pand', x, y, h: demAt(c, x, y), info: buildingInfo(c, b), marks: here });
    } else { select(null); emit('pick', { type: 'grond', x, y, h: demAt(c, x, y) }); }
  });
}
function upper(arr, v) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m + 1; else hi = m; } return lo - 1; }
const wallOf = (c, f) => { if (!c.wB) return upper(c.bW, f); const k = upper(c.wS, f), nB = c.bW.length; return upper(c.wB.subarray(k * nB, (k + 1) * nB), f); };
const buildingOf = (c, f) => f < c.nr ? upper(c.bR, f) : wallOf(c, f - c.nr);
function buildingInfo(c, b) {
  // ci/cj/b + h: sleutel in data/bag/b_<i>_<j>.js (h = controlegetal over ids, zelfde formule als tools/build-bag.cjs → verouderd? niet tonen)
  if (c._bh == null) c._bh = Array.from(c.ids).reduce((s, x, k) => (s + Number(String(x).padStart(16, '0').slice(-9)) * (k + 1)) % 1e9, 0);
  return { id: String(c.ids[b]).padStart(16, '0'), year: c.year[b] || null, height: c.hgt[b] / 10, floors: c.fl[b] || null, ci: c.i, cj: c.j, b, h: c._bh };
}
function facesOf(c, b, out, wallOut = out) { // driehoeken van pand b: dak → out, muur → wallOut (standaard ook out)
  const I = c.mesh.geometry.index.array;
  const r0 = c.bR[b], r1 = b + 1 < c.bR.length ? c.bR[b + 1] : c.nr;
  for (let f = r0; f < r1; f++) out.push(I[f * 3], I[f * 3 + 1], I[f * 3 + 2]);
  for (const [w0, w1] of wallRuns(c, b)) for (let f = w0; f < w1; f++) { const k = (c.nr + f) * 3; wallOut.push(I[k], I[k + 1], I[k + 2]); }
  return out;
}
let pulseT0 = 0, selKey = null;
function select(c, b, isPlace = false) { // isPlace: wit knipperen op de categoriekleur, anders rood
  if (selMesh) { scene.remove(selMesh); selMesh.geometry.dispose(); selMesh = null; }
  selC = c || null; // B3: vak met de selectie niet ontladen (selMesh deelt zijn posities)
  if (c) {
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', c.mesh.geometry.attributes.position); sg.setIndex(facesOf(c, b, []));
    MAT.sel.color.set(isPlace ? '#ffffff' : '#ff3355');
    selMesh = new THREE.Mesh(sg, MAT.sel); scene.add(selMesh);
    pulseT0 = performance.now();
  }
  redraw();
}
H.clearSelection = () => { selKey = null; select(null); };

// gedeelde shader-uniforms (licht, iso-look)
const pal = a => a.map(c => new THREE.Color(c));
