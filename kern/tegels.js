// Zuid-Limburg 3D — kern/tegels.js: kaarttegels op het terrein, snelheid (LoD/schaduw rond doel), aanklikken.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Kaarttegels op het terrein: detail naar afstand ----------
// PDOK-tegels (oude modi Plat/3D/Rondkijken) weg sinds 0.19: iso tekent eigen grond (iso/ground.js)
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
// ---------- Snelheid: ver weg lichte gebouwen, schaduw alleen rond het doel ----------
const LO_FAR = 2300, SHADOW_OFF = 3600, OLD_SH = QS.has('oudschaduw');
H.shOn = true;
// iso: welke muurstukken naar de camera wijzen (bit 0 = altijd, bit 1+q = richting q); tijdens draaien/vliegen alles
const OUDMASK = !QS.has('nieuwmasker'); // opt-in: bench gaf geen winst
function isoWallMask() {
  // R5 A2: vlucht zonder draaien (zoomstap, flyTo in iso) houdt het masker: kijkrichting blijft gelijk. Vroeger altijd WALL_ALL → groepen van
  // alle vakken 2× per zoom anders → alle vak-bundels 2× opnieuw opnemen. ?nieuwmasker = aan.
  if (camera !== ortho || intro || (fly && (OUDMASK || Math.abs(fly.sa.theta - fly.sb.theta) > 1e-4 || Math.abs(fly.sa.phi - fly.sb.phi) > 1e-4))) return WALL_ALL;
  const a = Math.atan2(camera.position.z - controls.target.z, camera.position.x - controls.target.x), Q = Math.PI / 2;
  const off = (((a - Q / 2) % Q) + Q) % Q;
  if (Math.min(off, Q - off) > 2 * Math.PI / 180) return WALL_ALL;
  let m = 1;
  for (let q = 0; q < 4; q++) if (Math.cos(a - q * Q) > 0) m |= 2 << q;
  return m;
}
function setWallMask(m) { let ch = false; for (const c of H.chunks.values()) { if (wallGroups(c, m)) ch = true; if (c.hc && wallGroups(c.hc, m)) ch = true; } return ch; } // c.hc = HLOD (kern/hlod.js)
on('turn', () => { if (setWallMask(WALL_ALL)) redraw(); }); // meteen alles, updateDetail loopt maar elke 400 ms
// ---------- 105: LoD-wissels zonder ploppen ----------
// Aantal bomen: krimpen/groeien in de vertex shader (kern/bossen.js, aTA > 0 = groeit vanaf die tijd, < 0 = krimpt tot −aTA, 0,3 s) i.p.v. count ineens.
// Vorm (geoHi ↔ geoLo): alleen bij stilstand of verstopt in een zoomstap. H.lodPre (vanuit kern/post.js zoomDraw, vóór het referentiebeeld)
// zet alles meteen op de eindstand van de zoomstap: het geschaalde beeld verbergt de wissel, het scherpe eindbeeld toont al de nieuwe stand.
const TREE_SHRINK = 0.3;
const zoomNow = () => typeof zoomOn === 'function' && zoomOn();
const pre105 = () => !!fly && !!fly.lod105; // zoomOn bestaat niet meer (zoom als beeld vervallen); lodPre loopt nu vanuit H.flyTo
const OUDBOMEN = QS.has('oudbomen'); // R4: iso uitgezoomd alle bomen laten staan (rustiger beeld; zoom uit is CPU-gebonden, exemplaren kosten vooral GPU); ?oudbomen = uitdunnen (1/3, 1/8, 0)
const treeF = (c, dT) => driveCam ? (chunkDist(c, camera.position) < DRV_FAR + 100 ? 1 : 0) : !OUDBOMEN && camera === ortho ? 1 : dT < 1800 ? 1 : dT < 4000 ? 1 / 3 : dT < 8000 ? 1 / 8 : 0;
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
  if (!f || f.lod105 || camera !== ortho || driveCam || f.hb === undefined) return false;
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
// ---------- Omhoog groeien: details schuiven uit de grond i.p.v. hard aan/uit (?nogroei = oud) ----------
// H.riseVis(o, vis, h): verschijnen = o.position.y van −h → 0, verdwijnen = 0 → −h en dan visible = false (±0,35 s). true = er wisselde iets.
// Gewenste stand in userData.rv zolang hij beweegt (verdwijnen houdt visible nog even aan). Objecten zijn bevroren (H.freeze) → zelf matrix bijwerken.
const NOGROEI = QS.has('nogroei'), RISE_MS = 350, rising = new Map(); let riseOn = false;
const riseSet = (o, y) => { o.position.y = y; o.updateMatrix(); o.updateMatrixWorld(true); };
function riseTick(now) {
  for (const [o, r] of rising) {
    const k = Math.min(1, (now - r.t0) / RISE_MS), e = 1 - (1 - k) ** 3;
    riseSet(o, r.y0 + r.from + (r.to - r.from) * e);
    if (k >= 1) { if (!o.userData.rv) { o.visible = false; riseSet(o, r.y0); } rising.delete(o); }
  }
  if (rising.size) return;
  riseOn = false; H.shadowDirty(); return false; // klaar: schaduwkaart één keer bij (tijdens groeien bevroren)
}
H.riseVis = (o, vis, h) => {
  const r = rising.get(o), want = r ? !!o.userData.rv : o.visible;
  if (want === vis) return false;
  o.userData.rv = vis;
  const y0 = r ? r.y0 : o.position.y;
  if (NOGROEI || driveCam || intro || !h) { if (r) { rising.delete(o); riseSet(o, y0); } o.visible = vis; return true; }
  const from = r ? o.position.y - y0 : -h; // halverwege omkeren = vanaf de huidige hoogte
  if (vis && !r) riseSet(o, y0 - h);
  o.visible = true;
  rising.set(o, { y0, from, to: vis ? 0 : -h, t0: performance.now() });
  if (!riseOn) { riseOn = true; H.animate(riseTick, 'groei'); }
  return true;
};
function updateDetail() {
  const mv = moveNow; // tijdens bewegen alleen grover (goedkoper) maken; fijner, schaduw en emit('detail') pas bij stilstand
  let ch = setWallMask(isoWallMask());
  const dist = viewDist();
  const shadows = !QS.has('noshadow') && (U.uBaked.value > 0.5 || H.shOn ? dist < SHADOW_OFF + 300 : dist < SHADOW_OFF - 300); // marge: niet steeds wisselen; ?noshadow = test (strepen op mobiel)
  // R1: sun.castShadow wisselen = lichtsleutel van three verandert → ALLE render-objecten + B3-bundels opnieuw (±1,4 s hapering bij de kwartslag, ~900 shaders bouwen). Daarom blijft castShadow aan; H.shOn (uniform 'on' in kern/pand.js + gpuDraw in kern/post.js) schakelt de schaduw. ?oudschaduw = oud (castShadow wisselen)
  if (shadows !== H.shOn && !mv) { H.shOn = shadows; if (OLD_SH) sun.castShadow = shadows; ch = true; }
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
      const skip = pre105(); // 105: zoomstap is al vooraf op de eindstand gezet (H.lodPre)
      for (const im of c.trees) {
        const cs = cast && dT < 1800 && !driveCam; // was f === 1 (nu ook ver weg f = 1 → schaduw blijft alleen dichtbij) // rijden: bomen werpen geen schaduw (scheelt schaduwpass)
        if (!skip) { const g = lo ? im.geoLo : im.geoHi; if (im.geometry !== g && (!mv || zoomNow())) { im.geometry = g; ch = true; } } // vorm alleen bij stilstand of verstopt in de zoomstap
        if (!skip && treeCount(im, Math.round(im.full * f), false)) ch = true;
        if (treeTrim(im)) ch = true;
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
let lastLod = 0;
function updateTextures(now) {
  if (now - lastLod < 400) return;
  lastLod = now;
  updateDetail();
}
H.setStyle = s => {
  if (!STYLES[s] || s === style) return;
  style = s; try { localStorage.setItem('h3d.style', s); } catch {}
  ground?.material.color.set(STYLES[s].bg);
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
