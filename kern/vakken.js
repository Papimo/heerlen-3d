// Zuid-Limburg 3D — kern/vakken.js: hoogte op RD-punt, gebied + vakken laden, per-vak lagen (B1), vakken ontladen (B3).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Hoogte op een RD-punt (bilineair uit het terrein van een geladen vak) ----------
// Terrein overdreven: hoogteverschillen × EXAG rond NAP H0 (alles in de scène gebruikt heightAt/ex; panden schuiven per stuk mee).
const EXAG = 1.5, H0 = 80, ex = h => H0 + (h - H0) * EXAG, unex = h => H0 + (h - H0) / EXAG;
H.EXAG = EXAG; H.unex = unex;
function demAt(c, x, y) { // echte NAP-hoogte in vak c
  const N = c.demN, s = c.demStep, gx = (x - c.x0) / s, gy = (c.y0 + area.km - y) / s;
  const cx = Math.min(N - 2, Math.max(0, Math.floor(gx))), cy = Math.min(N - 2, Math.max(0, Math.floor(gy))), fx = gx - cx, fy = gy - cy;
  const d = c.dem, k = cy * N + cx;
  return ((d[k] * (1 - fx) + d[k + 1] * fx) * (1 - fy) + (d[k + N] * (1 - fx) + d[k + N + 1] * fx) * fy) / 100;
}
function heightAt(x, y) {
  const c = H.chunks.get(Math.floor(x / area.km) + '_' + Math.floor(y / area.km));
  return c?.dem ? ex(demAt(c, x, y)) : H.baseH ?? 100;
}
H.heightAt = heightAt;
const toWorld = (x, y, h) => new THREE.Vector3(x - O[0], h ?? heightAt(x, y), -(y - O[1]));
const toRD = v => [v.x + O[0], O[1] - v.z];
H.toWorld = toWorld; H.toRD = toRD;

// ---------- Gebied + vakken laden ----------
// gemeenten aan/uit (area.parts; opt = uitzetbaar, `only` = vakken buiten de hoofdgemeente). Standaard alleen de hoofdgemeente:
// de rest ligt onder de wolken met een vraag "X tonen?" (ui.js `gemAsk`); aan = vakken laden (herlaadt). Uit = die vakken niet laden.
// Buitengrens per combinatie uit build-data (`outlines`, sleutel namen met '+'); niet-aangrenzend (Valkenburg zonder Voerendaal) = los eiland → area.rings.
let gemOn = []; try { gemOn = JSON.parse(localStorage.getItem('h3d.gemOn') || '[]'); } catch {} // nieuwe sleutel (oude h3d.gemOff telt niet meer: iedereen start met alleen Heerlen)
if (QS.has('gem')) gemOn = QS.get('gem').split(',').filter(Boolean); // ?gem=Voerendaal,… = testschakelaar, niet bewaard
H.gemParts = () => (H.areaInfo?.allParts || []).filter(p => p.opt).map(p => p.name);
H.gemOn = name => gemOn.includes(name);
// gemeente op een RD-punt (alle delen, ook uitgezette; null = buiten de grenzen) en of er op dat punt een vak geladen mag worden (A5)
const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
H.gemAt = (x, y) => (H.areaInfo?.allParts || []).find(p => p.ring && inRing(p.ring, x, y))?.name || null;
let haveVak = null;
H.hasVak = (x, y) => { if (!area) return true; haveVak ||= new Set(area.chunks.map(([i, j]) => i + '_' + j)); return haveVak.has(Math.floor(x / area.km) + '_' + Math.floor(y / area.km)); };
// A2 (v0.16): omzetten zonder herladen (gemLive): vakken erbij/eraf, grenslijn opnieuw, plekken opnieuw filteren, dan emit('gem', area)
// → iso/diorama.js (masker + wand), iso/laden.js (raster), ui.js (vragen/menu/zoeken); B: iso/props.js + iso/ground.js maskers. ?nogemlive = herladen zoals voorheen.
const GEMLIVE = !QS.has('nogemlive');
H.setGem = (name, on) => { gemOn = gemOn.filter(n => n !== name).concat(on ? [name] : []); try { localStorage.setItem('h3d.gemOn', JSON.stringify(gemOn)); } catch {} if (GEMLIVE && area && renderer) gemLive(); else location.reload(); };
function gemApply(a) { // a.full = volledige gebied uit build-data; hieruit de aan-staande combinatie (chunks/parts/rings/outline/off/offParts)
  const F = a.full ||= { chunks: a.chunks, outline: a.outline, parts: a.parts || [] }, parts = a.allParts = F.parts;
  const offP = parts.filter(p => p.opt && (!gemOn.includes(p.name) || QS.has('nogem'))); // ?nogem = alleen hoofdgemeente (meten)
  const onP = parts.filter(p => !offP.includes(p));
  a.chunks = F.chunks; a.parts = F.parts; a.outline = F.outline; a.rings = [F.outline]; a.off = false;
  if (offP.length) {
    const keep = new Set(onP.flatMap(p => p.only || [])), drop = new Set(offP.flatMap(p => p.only || []).filter(c => !keep.has(c)));
    a.chunks = F.chunks.filter(([i, j]) => !drop.has(i + '_' + j));
    a.parts = onP;
    a.rings = a.outlines?.[onP.map(p => p.name).join('+')] || [onP[0].ring];
    a.outline = a.rings[0];
    a.off = true;
  }
  a.offParts = offP; haveVak = null;
}
H.area = a => {
  gemApply(a);
  area = a; O = a.origin; H.areaInfo = a; if (renderer) start();
};
function lsEntry(i, j) {
  const km = area.km, x0 = i * km - O[0], z1 = -(j * km - O[1]);
  LS.set(i + '_' + j, { i, j, s: 0, c: null, cx: x0 + km / 2, cz: z1 - km / 2, box: new THREE.Box3(new THREE.Vector3(x0, 40, z1 - km), new THREE.Vector3(x0 + km, 340, z1)) });
}
function gemLive() {
  const was = new Set(area.chunks.map(([i, j]) => i + '_' + j));
  gemApply(area);
  const now = new Set(area.chunks.map(([i, j]) => i + '_' + j));
  for (const key of was) if (!now.has(key)) { // eraf: geladen → ontladen (zoals B3), onderweg → telt niet meer mee (H.chunk negeert het)
    const e = LS.get(key); if (!e) continue;
    if (e.c && e.s >= 2) dropChunk(e); else if (e.s === 1) lsBusy--;
    if (e.s === 3) lsDone--;
    vakDrop(key); LS.delete(key);
  }
  for (const [i, j] of area.chunks) if (!was.has(i + '_' + j)) lsEntry(i, j); // erbij: wacht (s 0), loadTick pakt ze op
  if (outline) { for (const l of [...outline.children]) { outline.remove(l); l.geometry.dispose(); } OLV.clear(); OL = outlineLines(); for (const k of [...vakDone]) if (k[0] === 'o') vakDone.delete(k); for (const c of H.chunks.values()) if (c.terrain) buildVak(c.i + '_' + c.j); }
  if (poisRaw) H.pois(poisRaw);
  try { emit('gem', area); } catch (err) { console.error('gem', err); }
  if (LS.size && lsDone === LS.size) allLoaded();
  shadowDirty = true; redraw();
}
function start() {
  // ondergrond rondom (buiten de gemeente) zodat de wereld niet in het niets eindigt
  ground = new THREE.Mesh(new THREE.PlaneGeometry(80000, 80000).rotateX(-Math.PI / 2), terrMat(new THREE.MeshLambertMaterial({ color: STYLES[style].bg })));
  ground.position.y = 60; ground.renderOrder = 2; // na het terrein tekenen: bedekt deel valt weg in de dieptetest (zelfde dure shader). Geen schaduw: ligt ver onder het terrein, schaduwen zouden verschoven vallen
  scene.add(ground);
  restoreView();
  applyMode(mode, false);
  for (const [i, j] of area.chunks) lsEntry(i, j);
  emit('progress', 0, 1);
  startIntro();
}
// ---------- Laden (design/11_laden.html optie 3 · grond eerst, panden daarna) ----------
// Alleen vakken in beeld + vooruit in de panrichting (±1,5 s), dichtbij eerst; per vak eerst het terrein (script + uitpakken), de panden
// pas als alle zichtbare vakken terrein hebben (of uiterlijk na 0,4 s). Stil + alles in beeld klaar → de rest rustig op de achtergrond
// (LOAD.fill), B2: alleen binnen LOAD.fillR m van het midden van het beeld (?noload2 = heel het gebied). Niets wacht nog op 'loaded':
// grenslijn/lagen/bruggen/diorama/modellen/verkeer bouwen per vak. Toestand per vak s: 0 wacht · 1 script · 2 terrein · 3 klaar.
const LOAD = { scripts: 2, ahead: 1.5, bGap: 120, bForce: 400, gWait: 4000, fill: true, fillIdle: 1200, fillR: QS.has('noload2') ? Infinity : 3000, dropR: QS.has('nodrop') || QS.has('noload2') ? Infinity : 4500, dropGap: 700 };
const LS = new Map(), lsFr = new THREE.Frustum(), lsM = new THREE.Matrix4(), lsVel = new THREE.Vector3(), lsPrev = new THREE.Vector3();
let lsBusy = 0, lsDone = 0, lsB = 0, lsDrop = 0, lsTick = 0, lsStill = 0, lsFirst = true, lsProg = '', aheadO, aheadP;
H.loadState = () => LS; // iso/laden.js: welke vakken er zijn (voortgangsraster)
function lsRequest(e) {
  e.s = 1; lsBusy++; vakLoad(e);
  if (TILEBIN) { // online: ruwe binary (tools/pack-site.cjs) i.p.v. base64-script; bij elke fout val terug op het script
    fetch(`data/tiles/c_${e.i}_${e.j}.bin`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(ab => {
      const n = new DataView(ab).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, n)));
      H.chunk(h, new Uint8Array(ab, 4 + n));
    }).catch(() => lsScript(e));
    return;
  }
  lsScript(e);
}
const TILEBIN = /^https?:$/.test(location.protocol) && !/[?&]nobin\b/.test(location.search);
function lsScript(e) {
  const s = document.createElement('script');
  s.src = `data/tiles/c_${e.i}_${e.j}.js`;
  s.onerror = () => { s.remove(); if (LS.get(e.i + '_' + e.j) !== e) return; lsBusy--; e.s = 3; if (++lsDone === LS.size) allLoaded(); }; // A2: vak intussen weg (gemeente uit) → niet meetellen
  s.onload = () => s.remove();
  document.head.appendChild(s);
}
// ---------- Fase 2 · B1: per-vak lagen (data/v/v_<i>_<j>.js = H3D.vak(i, j, {ground, bgt, layers, props, street}), notes/streamen.md § B5) ----------
// Script gaat samen met het tile-script de wachtrij in; H.chunk wacht erop vóór 'terrain' → c.vak = secties van dit vak (of null = globale data).
// v0.16 (A1): de oude globale bestanden (layers/ground/bgt/props/street/paden) zijn weg → geen ?novak/terugval meer; ontbrekend vak-script = leeg vak.
// Dubbelen (vlak/lijn in meer vakken): <sectie>N-lijsten = globale volgnummers; H.vakRef telt per volgnummer in hoeveel geladen vakken het zit.
H.VAK = true; H.vakData = new Map();
const vakW = new Map(), vakRefs = new Map(); // key → {p, res} · 'sec.veld' → Map(N → aantal vakken)
const vakSlot = key => { let w = vakW.get(key); if (!w) { w = {}; w.p = new Promise(r => w.res = r); vakW.set(key, w); } return w; };
const vakCount = (d, k) => { for (const sec in d) { const o = d[sec]; if (!o || typeof o !== 'object' || Array.isArray(o)) continue; for (const f in o) if (f.endsWith('N') && Array.isArray(o[f])) { const id = sec + '.' + f.slice(0, -1); let m = vakRefs.get(id); if (!m) vakRefs.set(id, m = new Map()); for (const n of o[f]) { const v = (m.get(n) || 0) + k; v > 0 ? m.set(n, v) : m.delete(n); } } } };
H.vak = (i, j, d) => { const key = i + '_' + j; if (!H.VAK || !LS.has(key) || H.vakData.has(key)) return; d ||= {}; H.vakData.set(key, d); vakCount(d, 1); vakSlot(key).res(d); emit('vak', i, j, d); };
H.vakRef = (sec, field, n) => vakRefs.get(sec + '.' + field)?.get(n) || 0; // B3/B4: brug/vijver/label maar één keer (bv. alleen als dit het eerste vak is)
H.vakOf = (i, j) => H.vakData.get(i + '_' + j) || null;
function vakLoad(e) {
  const key = e.i + '_' + e.j; if (!H.VAK || H.vakData.has(key)) return;
  const w = vakSlot(key); if (w.s) return; w.s = 1;
  const s = document.createElement('script');
  s.src = `data/v/v_${e.i}_${e.j}.js`;
  s.onload = () => { s.remove(); w.s = 0; if (!H.vakData.has(key)) w.res(null); }; // script zonder H3D.vak-aanroep: lege
  s.onerror = () => { s.remove(); w.s = 0; console.warn('vak-script ontbreekt', s.src); w.res(null); };
  document.head.appendChild(s);
}
const vakWait = (i, j) => H.VAK ? vakSlot(i + '_' + j).p : null;
function vakDrop(key) { const d = H.vakData.get(key); if (d) { vakCount(d, -1); H.vakData.delete(key); } vakW.delete(key); }
function lsTerrain(i, j, c) { const e = LS.get(i + '_' + j); if (!e) return; lsBusy--; if (c) { e.s = 2; e.c = c; e.t2 = performance.now(); } else { e.s = 3; if (++lsDone === LS.size) allLoaded(); } }
// v0.28: c._bld = generator (kern/muren.js) → in stukjes via de wachtrij (chunkPump, CHQ_MS per beeld) i.p.v. 20-70 ms in één beeld; ?oudspreid = in één keer
function lsBuild(e) { e.s = 3; lsDone++; lsB = performance.now(); try { const g = e.c._bld(); if (g?.next) OUDSPREID ? drain(g) : CHQ.unshift(g, e.c); } catch (err) { console.error('vak', e.i, e.j, err); } e.c._bld = null; if (lsDone === LS.size) allLoaded(); }
const drain = g => { if (g?.next) while (!g.next().done); };
// R5 C3: zonder afval (loadTick draait elk beeld): frustum in een vaste doel-Frustum, geen clone/closure
const lsFrV = new THREE.Frustum(), lsFrA = new THREE.Frustum(), lsVis = [];
function lsFrOf(cam, f) { cam.updateMatrixWorld(); lsM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); return f.setFromProjectionMatrix(lsM); }
function lsNear(list, s, cx, cz, pred) { let b = null, bd = Infinity; for (const e of list) { if (e.s !== s || (pred && !pred(e))) continue; const d = (e.cx - cx) ** 2 + (e.cz - cz) ** 2; if (d < bd) { bd = d; b = e; } } return b; }
function lsVisFn(cam) { cam.updateMatrixWorld(); lsM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); lsFr.setFromProjectionMatrix(lsM); const f = lsFr.clone(); return e => f.intersectsBox(e.box); }
// v0.27 G: 'chunk'-luisteraars (iso/*.js: props, models, diorama, …) niet allemaal in het beeld van lsBuild, maar per beeld
// met tijdsbudget (CHQ_MS) uit een wachtrij; volgende lsBuild pas als de rij leeg is. ?oudspreid = oud (alles in één taak).
const OUDSPREID = QS.has('oudspreid'), CHQ = [], CHQ_MS = 4;
function chunkEmit(c) {
  if (OUDSPREID) { for (const fn of H.listeners.chunk || []) try { drain(fn(c)); } catch (err) { console.error('vak', c.i, c.j, err); } return; }
  if (!('chunk' in TL)) TL.chunk = performance.now();
  for (const fn of H.listeners.chunk || []) CHQ.push(fn, c);
}
function chunkPump(end) { // end = budget tot (R5 C2: H.idleWork, ná het beeld); zonder = oud (CHQ_MS vóór het tekenen)
  if (!CHQ.length) return false;
  const t0 = performance.now(); end ??= t0 + CHQ_MS;
  // item = luisteraar (fn(c)) of lopende generator (v0.28: luisteraar mag een generator teruggeven → stapjes tot het budget op is, volgend beeld verder)
  do {
    let it = CHQ[0]; const c = CHQ[1];
    if (H.chunks.get(c.i + '_' + c.j) !== c) { CHQ.splice(0, 2); continue; } // vak intussen ontladen: rest vervalt
    try {
      if (typeof it === 'function') { const r = it(c); if (!r?.next) { CHQ.splice(0, 2); continue; } CHQ[0] = it = r; }
      let done = false; while (!(done = it.next().done) && performance.now() < end);
      if (done) CHQ.splice(0, 2);
    } catch (err) { CHQ.splice(0, 2); console.error('vak', c.i, c.j, err); }
  } while (CHQ.length && performance.now() < end);
  redraw(); return CHQ.length > 0;
}
const chunkPumpIW = end => chunkPump(end);
function loadTick(now) {
  if (!H.idleWork) chunkPump(); else if (CHQ.length) H.idleWork(chunkPumpIW); // R5 C2 ?nieuwbudget: ná het beeld (kern/lus.js); standaard hier
  if (LS.size && LOAD.dropR < Infinity && now - lsDrop > LOAD.dropGap && !moveNow && !intro && !fly) dropFar(now);
  if (!LS.size || lsDone === LS.size) return;
  const dt = (now - (lsTick || now)) / 1000; lsTick = now;
  if (dt > 0) { const a = Math.min(1, dt * 3); lsVel.x += ((controls.target.x - lsPrev.x) / dt - lsVel.x) * a; lsVel.z += ((controls.target.z - lsPrev.z) / dt - lsVel.z) * a; }
  lsPrev.copy(controls.target);
  // zichtbaar: tijdens de intro het beeld ná de landing; vooruit = zelfde camera 1,5 s verder in de panrichting
  const ac = camera === ortho ? (aheadO ||= ortho.clone()) : (aheadP ||= persp.clone());
  ac.copy(camera); if (intro) introPose(1, ac); ac.updateProjectionMatrix();
  const fV = lsFrOf(ac, lsFrV);
  ac.position.addScaledVector(lsVel, LOAD.ahead); const fA = intro ? fV : lsFrOf(ac, lsFrA);
  const cx = controls.target.x + lsVel.x * LOAD.ahead / 2, cz = controls.target.z + lsVel.z * LOAD.ahead / 2;
  const vis = lsVis; vis.length = 0; let waitT = false, nIn = 0, nDone = 0;
  // grond gaat voor: panden pas als de grond van het vak geschilderd is (iso/ground.js zet H.groundReady; uiterlijk na LOAD.gWait ms)
  const gOk = e => !H.groundReady || H.groundReady(e.c) || now - e.t2 > LOAD.gWait;
  for (const e of LS.values()) {
    const v = fV.intersectsBox(e.box);
    if (lsFirst && v) { nIn++; if (e.s === 3) nDone++; }
    if (e.s < 3 && (v || fA.intersectsBox(e.box))) { vis.push(e); if (!waitT && (e.s < 2 || (e.s === 2 && !gOk(e)))) waitT = true; }
  }
  while (lsBusy < LOAD.scripts) { const e = lsNear(vis, 0, cx, cz); if (!e) break; lsRequest(e); }
  const hold = intro && !intro.go; // intro wacht nog: eerst alleen terrein, panden pas als de wolken opengaan (groeien dan in beeld)
  if (!hold && !CHQ.length && now - lsB > LOAD.bGap && (!waitT || now - lsB > LOAD.bForce)) { const e = lsNear(vis, 2, cx, cz, gOk); if (e) lsBuild(e); }
  // voortgangsbalk alleen bij het eerste beeld (daarna laat de lijntekening zien wat er nog komt)
  if (lsFirst) {
    const k = nDone + '/' + nIn;
    if (k !== lsProg) { lsProg = k; emit('progress', nDone, nIn); }
    if (nDone >= nIn && !intro) { lsFirst = false; emit('inview'); } // B2: bench=auto, accu-vraag, precompile
  }
  if (moveNow || intro) lsStill = now;
  if (LOAD.fill && !vis.length && now - lsStill > LOAD.fillIdle && (!H.isAwake || H.isAwake() || QS.has('nostil'))) { // achtergrond: één ding tegelijk, dichtbij eerst
    const tx = controls.target.x, tz = controls.target.z, R2 = LOAD.fillR ** 2, inR = e => (e.cx - tx) ** 2 + (e.cz - tz) ** 2 < R2;
    const e2 = lsNear(LS.values(), 2, cx, cz, e => gOk(e) && inR(e));
    if (e2 && !CHQ.length && now - lsB > LOAD.bForce) lsBuild(e2);
    else if (!lsBusy) { const e0 = lsNear(LS.values(), 0, cx, cz, inR); if (e0) lsRequest(e0); }
  }
}
// ---------- B3: vakken ontladen ----------
// Vak verder dan LOAD.dropR van het midden van het beeld en niet in beeld → 'unchunk' (iso/*.js ruimen hun spul per vak op), dan hier
// panden/terrein/bomen/lagen weg en terug naar 'wacht' (s 0). Terugkomen = script opnieuw (browsercache) en opnieuw opbouwen. ?nodrop = nooit.
let selC = null; H.dropped = 0;
function dropFar(now) {
  lsDrop = now;
  const tx = controls.target.x, tz = controls.target.z, R2 = LOAD.dropR ** 2;
  const ac = camera === ortho ? (aheadO ||= ortho.clone()) : (aheadP ||= persp.clone()); ac.copy(camera); ac.updateProjectionMatrix();
  const inV = lsVisFn(ac); let far = null, fd = R2;
  for (const e of LS.values()) { if (e.s < 2 || !e.c || e.c === selC) continue; const d = (e.cx - tx) ** 2 + (e.cz - tz) ** 2; if (d > fd && !inV(e)) { fd = d; far = e; } }
  if (far) dropChunk(far);
}
// ---------- B3: stilstaande lagen per vak in een THREE.BundleGroup (WebGPU render bundles) ----------
// Panden (c.mesh), terrein, HLOD (c.hl) en bosbomen van één vak hangen in c.bundle (H.vakAdd): three neemt de tekenopdrachten één keer op en
// speelt ze daarna af (geen CPU-werk per object per beeld). Een opname klopt alleen zolang niets verandert → bij elke render (ook schaduw, bake,
// na-laag: scene.onBeforeRender → H.bundlePre) een goedkope vingerafdruk per vak (zichtbaar, schaduw, aantal, geometrie + groepen, attribuut-/
// materiaalversies, textuur); anders → opnieuw opnemen. Opnemen doet geen culling per kind (wat toen buiten beeld viel zou later ontbreken) →
// kinderen frustumCulled = false; het hele vak valt weg via een eigen box-test per camera. Alleen WebGPU-backend (H.CMP); ?nobundle = los in de scène.
const BUNDLE = !QS.has('nobundle'), BUNS = new Set();
const bunFr = new THREE.Frustum(), bunM = new THREE.Matrix4(), bunS = new THREE.Sphere();
H.vakAdd = (c, o) => {
  if (!BUNDLE || !H.gpuReady || !H.CMP || !THREE.BundleGroup) { scene.add(o); return o; }
  let b = c.bundle;
  if (!b) { b = c.bundle = new THREE.BundleGroup(); b.name = 'vak ' + c.i + '_' + c.j; b.userData.chunk = c; b.userData.sig = 0; scene.add(H.freeze(b)); BUNS.add(b); }
  if (R4OUD) o.frustumCulled = false; else o.traverse(x => { x.frustumCulled = false; }); b.add(o); b.userData.box = null; return o;
};
// Ronde 4 (zoom uit): ook hele groepen per vak (props/straatbomen iso/props.js, groen iso/groen.js) in de vak-bundel → vingerafdruk + omvang
// lopen nu door de hele boom (niet alleen directe kinderen). Objecten met onBeforeRender/onAfterRender horen er NIET in (lopen bij afspelen niet).
// ?oudbundel = oud (modules hangen hun groepen weer los in de scène; H.vakGroep = false).
const R4OUD = QS.has('oudbundel');
H.vakGroep = !R4OUD;
const bunH = (h, v) => (Math.imul(h, 31) + (v | 0)) | 0;
function bunSig(b) {
  return bunSigL(b.children, b.children.length);
}
function bunSigL(list, h) {
  for (const o of list) {
    h = bunH(h, o.id); h = bunH(h, (o.visible ? 1 : 0) | (o.castShadow ? 2 : 0) | (o.receiveShadow ? 4 : 0)); h = bunH(h, o.layers.mask); h = bunH(h, o.renderOrder);
    if (!o.visible) continue;
    if (o.children.length) h = bunSigL(o.children, bunH(h, o.children.length)); // groepen (ronde 4) + B4-proxies
    if (o.isInstancedMesh) { h = bunH(h, o.count); h = bunH(h, o.instanceMatrix.version); if (o.instanceColor) h = bunH(h, o.instanceColor.version); }
    const g = o.geometry;
    if (g) {
      h = bunH(h, g.id); h = bunH(h, g.drawRange.start); h = bunH(h, g.drawRange.count === Infinity ? -1 : g.drawRange.count); if (g.index) h = bunH(h, g.index.id);
      for (const k in g.attributes) h = bunH(h, g.attributes[k].version);
      for (const gr of g.groups) { h = bunH(h, gr.start); h = bunH(h, gr.count); h = bunH(h, gr.materialIndex); }
    }
    const M = o.material;
    for (const m of Array.isArray(M) ? M : [M]) if (m) { h = bunH(h, m.id); h = bunH(h, m.version); h = bunH(h, m.visible ? 1 : 0); if (m.map) h = bunH(h, m.map.id); }
  }
  return h;
}
function bunBox(b) { // vak-omvang (wereld) uit de bolomhulsels van de kinderen
  const B = new THREE.Box3();
  const one = o => {
    if (o.userData.cullProxy) return; // B4-proxy: omvang = die van de bron
    if (o.isInstancedMesh && !o.boundingSphere && o.count) o.computeBoundingSphere();
    else if (o.isMesh && !o.isInstancedMesh && o.geometry && !o.geometry.boundingSphere) o.geometry.computeBoundingSphere();
    const s0 = o.isInstancedMesh ? o.boundingSphere : o.geometry?.boundingSphere;
    if (s0) { o.updateWorldMatrix(true, false); bunS.copy(s0).applyMatrix4(o.matrixWorld); const { center: p, radius: r } = bunS; B.expandByPoint(p.clone().subScalar(r)); B.expandByPoint(p.clone().addScalar(r)); }
    if (!R4OUD) for (const k of o.children) one(k);
  };
  for (const o of b.children) one(o);
  return B.isEmpty() ? null : B;
}
let bunG = 0, bunLN = -1, bunLC = 0;
// Ronde 4 (haperingen): de eerste opname van een vak-bundel = alle shaders/attributen/opname van dat vak in één beeld (50-150 ms als er
// meerdere tegelijk binnenkomen). Nieuwe bundels daarom max BUN_NEW per beeld toelaten; de rest blijft nog een paar beelden onzichtbaar
// (valt weg onder groeien/papier). Eenmaal toegelaten = in alle passes (schaduw, bake) zichtbaar. Na BUN_WAIT ms toch toelaten. ?oudvakin = oud.
const BUN_SPREAD = !QS.has('oudvakin'), BUN_NEW = 1, BUN_WAIT = 400; let bunAdm = 0, bunAdmT = false;
const bunNext = () => { if (!bunAdmT) { bunAdmT = true; queueMicrotask(() => { bunAdm = 0; bunAdmT = false; }); } }; // teller per taak (= beeld)
H.bundlePre = cam => {
  if (!BUNS.size) return;
  if (scene.children.length !== bunLN) { bunLN = scene.children.length; bunLC = 0; for (const o of scene.children) if (o.isLight) bunLC++; } // lichten erbij/weg → pijplijnen anders
  const g = bunH(bunH(bunLC, (sun.castShadow ? 1 : 0) | (sun.visible ? 2 : 0) | (renderer.shadowMap.enabled ? 4 : 0) | (scene.fog ? 8 : 0)), hemi?.visible ? 1 : 0), all = g !== bunG; bunG = g;
  bunM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); bunFr.setFromProjectionMatrix(bunM, cam.coordinateSystem, cam.reversedDepth);
  for (const b of BUNS) {
    if (!b.parent) { BUNS.delete(b); continue; }
    const box = b.userData.box ||= bunBox(b);
    b.visible = !box || bunFr.intersectsBox(box); if (!b.visible) continue;
    if (BUN_SPREAD && !b.userData.adm) {
      const t = performance.now(), w = b.userData.wait ||= t;
      if (bunAdm >= BUN_NEW && t - w < BUN_WAIT) { b.visible = false; redraw(); continue; }
      b.userData.adm = true; bunAdm++; bunNext();
    }
    const s1 = bunSig(b); if (all || s1 !== b.userData.sig) { b.userData.sig = s1; b.needsUpdate = true; b.userData.box = bunBox(b); }
  }
};
H.bundles = () => BUNS; // console/?bench: aantal vak-bundels
function dropChunk(e) {
  const c = e.c, key = c.i + '_' + c.j;
  try { emit('unchunk', c); } catch (err) { console.error('unchunk', key, err); }
  const gone = o => { if (!o) return; o.parent?.remove(o); };
  if (c.mesh) { gone(c.mesh); c.mesh.geometry.dispose(); }
  if (c.lo) { gone(c.lo); c.lo.geometry.dispose(); }
  if (c.terrain) { gone(c.terrain); const g = c.terrain.geometry; g.index = null; g.dispose(); if (!c.terrain.material.userData.shared) { c.terrain.material.map?.dispose(); c.terrain.material.dispose(); } } // G: gedeeld terreinmateriaal (kern/muren.js terrMatFor) niet weggooien // index = gedeelde terrIndex: niet mee weggooien
  for (const im of c.trees || []) { gone(im); H.treesUndry?.(im); im.dispose(); H.disposeShared(im.geoHi, im.geoLo); const L = layerObjs.bomen, k = L ? L.indexOf(im) : -1; if (k >= 0) L.splice(k, 1); } // own(): gedeelde treeGeo-buffers blijven, eigen aTA + omhulsel weg
  if (c.bundle) { gone(c.bundle); BUNS.delete(c.bundle); c.bundle = null; } // B3: lege bundel weg (kinderen zijn hierboven al los)
  dropVakLayers(key);
  if (c.pRows) pandFreeRows(c.pRow, c.pRows);
  if (growing.delete(c)) {} if (c.growWait) { c.growWait = false; growWaitN--; }
  c.texTok = (c.texTok || 0) + 1;
  let mk = false; for (const m of marks.values()) if (m.best.c === c) { m.best = { d: Infinity }; mk = true; }
  if (mk) rebuildHighlights();
  vakDrop(key); c.vak = null;
  H.chunks.delete(key); c._bld = null; c.mesh = c.lo = c.terrain = null; c.trees = null;
  if (e.s === 3) lsDone--;
  e.s = 0; e.c = null; H.dropped++;
  shadowDirty = true; redraw();
}
function allLoaded() { // alle vakken binnen (alleen nog met ?noload2 of na rondkijken); niets hangt hier meer van af
  emit('loaded');
  redraw();
}

const terrIdx = new Map(); // 'N:stap' → gedeelde index (alle vakken hebben hetzelfde raster)
function terrIndex(N, st) {
  const k = N + ':' + st; let a = terrIdx.get(k); if (a) return a;
  const ti = [];
  for (let r = 0; r < N - 1; r += st) for (let q = 0; q < N - 1; q += st) {
    const r2 = Math.min(N - 1, r + st), q2 = Math.min(N - 1, q + st), a0 = r * N + q, b0 = r2 * N + q, a1 = r * N + q2, b1 = r2 * N + q2;
    ti.push(a0, b0, a1, a1, b0, b1);
  }
  terrIdx.set(k, a = new THREE.BufferAttribute(N * N > 65535 ? new Uint32Array(ti) : new Uint16Array(ti), 1));
  return a;
}
