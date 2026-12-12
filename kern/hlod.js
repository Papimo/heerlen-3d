// Zuid-Limburg 3D — kern/hlod.js: 88 HLOD — ver uitgezoomd (iso, onder HL_PPM px/m) per vak vereenvoudigde panden i.p.v. c.mesh.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// Data: tools/build-hlod.cjs → data/hlod/h_<i>_<j>.js = H3D.hlod(kop, gzip+base64) (pb = pandnummer in het hoofdvak, roof/wall, bR/bW, v u16).
// Zelfde pand-textuur als c.mesh (aPand → c.pRow): kleur, oplichten, bouwjaar, groeien werken vanzelf. Optilling per pand = c.pDy (kern/muren.js build).
// Aanklikken/oplichten/bakken blijven op c.mesh (raycaster kijkt niet naar visible; bakken: H.hlodFull via H.allWalls).
// Verborgen panden (eigen modellen) + diorama-rand: pand plat in c.mesh (eerste driehoek ontaard) → ook plat in de HLOD (hlSync op index.version).
// Wisselen (105, zonder ploppen): alleen bij stilstand of tijdens de zoom-animatie (zoom als beeld). ?no88 = uit, ?hlppm=0.4 = drempel.
const HL_ON = PANDTEX && !QS.has('no88'), HL_PPM = +(QS.get('hlppm') || 0.4), HL_IN = HL_PPM * 0.875, HL_OUT = HL_PPM * 1.125, HL_PRE = HL_PPM * 1.5;
const HL = { busy: 0, max: 2, q: [], wait: new Map(), full: false }; // wait: key → c (script onderweg)
function hlWant(c) { // script laden (één keer per vak)
  if (c.hlReq || !c.mesh) return; c.hlReq = true;
  HL.q.push(c); hlPump();
}
function hlPump() {
  while (HL.busy < HL.max && HL.q.length) {
    const c = HL.q.shift(); if (!H.chunks.has(c.i + '_' + c.j) || !c.mesh) continue;
    HL.busy++; const key = c.i + '_' + c.j; HL.wait.set(key, c);
    const s = document.createElement('script'); s.src = `data/hlod/h_${key}.js`;
    s.onerror = () => { s.remove(); HL.wait.delete(key); HL.busy--; c.hlNone = true; hlPump(); }; // geen data = gewoon c.mesh houden
    s.onload = () => s.remove();
    document.head.appendChild(s);
  }
}
H.hlod = async (h, b64) => {
  const key = h.i + '_' + h.j, c = HL.wait.get(key);
  HL.wait.delete(key); HL.busy--; hlPump();
  if (!c || H.chunks.get(key) !== c || !c.mesh || !c.pDy) return; // vak intussen weg
  try {
    const u = typeof b64 === 'string' ? b64bytes(b64) : b64;
    const buf = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    if (H.chunks.get(key) !== c || !c.mesh) return;
    hlBuild(c, h, buf);
  } catch (e) { console.error('hlod', key, e); c.hlNone = true; }
};
function hlBuild(c, h, buf) {
  const A = (T, k) => new T(buf, h.lay[k][0], h.lay[k][1]);
  const V = A(Uint16Array, 'v'), pb = A(Uint32Array, 'pb').slice(), bR = A(Uint32Array, 'bR').slice(), bW = A(Uint32Array, 'bW').slice();
  const nv = h.nv, nr = h.nr, nw = h.nw, ax = h.ox - O[0], az = h.oy - O[1];
  const pos = new Float32Array(nv * 3), idx = new Uint32Array((nr + nw) * 3), pand = new Uint16Array(nv * 2);
  for (let v = 0; v < nv; v++) { pos[v * 3] = ax + V[v * 3] * h.qxy; pos[v * 3 + 1] = V[v * 3 + 2] * h.qz; pos[v * 3 + 2] = -(az + V[v * 3 + 1] * h.qxy); }
  let w = 0; for (const k of ['roof', 'wall']) { const D = A(Int32Array, k); let p = 0; for (let q = 0; q < D.length; q++) idx[w++] = (p += D[q]); }
  const done = new Uint8Array(nv);
  for (let k = 0; k < pb.length; k++) { // pand k (HLOD) = pand b (hoofdvak): optillen + texel
    const b = pb[k], dy = c.pDy[b], px = b % PW, py = (c.pRow + (b / PW | 0)) * 3;
    const r0 = bR[k] * 3, r1 = (k + 1 < pb.length ? bR[k + 1] : nr) * 3, w0 = (nr + bW[k]) * 3, w1 = (nr + (k + 1 < pb.length ? bW[k + 1] : nw)) * 3;
    for (const [a, e] of [[r0, r1], [w0, w1]]) for (let q = a; q < e; q++) { const v = idx[q]; if (!done[v]) { done[v] = 1; pos[v * 3 + 1] += dy; pand[v * 2] = px; pand[v * 2 + 1] = py; } }
  }
  const hc = { bR, bW, nr, nw, pb, mesh: null, wMask: -1 }; // hulpobject voor sortWalls/wallGroups/wallRuns (zelfde velden als een vak)
  sortWalls(hc, pos, idx, nr, nw);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.setAttribute('aPand', new THREE.BufferAttribute(pand, 2));
  g.addGroup(0, nr * 3, 0); g.addGroup(nr * 3, nw * 3, 1);
  g.computeBoundingSphere(); g.computeBoundingBox();
  const m = new THREE.Mesh(g, [MAT.roof, MAT.wall]);
  m.receiveShadow = true; m.castShadow = false; m.visible = false; m.userData.chunk = c; m.userData.hlod = true;
  m.raycast = () => {}; // aanklikken via c.mesh
  hc.mesh = m;
  m.onBeforeShadow = (r, o, cam, sc, geo, dm, gr) => { // zoals c.mesh: schaduwkaart altijd alle muren
    if (!gr || gr.materialIndex !== 1 || hc.wMask === WALL_ALL) return;
    gr._s = gr.start; gr._n = gr.count;
    if (gr === geo.groups[1]) { gr.start = nr * 3; gr.count = nw * 3; } else gr.count = 0;
  };
  m.onAfterShadow = (r, o, cam, sc, geo, dm, gr) => { if (gr && gr._n !== undefined) { gr.start = gr._s; gr.count = gr._n; gr._n = undefined; } };
  wallGroups(hc, isoWallMask());
  c.hl = m; c.hc = hc; c.hlVer = -1;
  hlSync(c);
  H.vakAdd(c, H.freeze(m));
  hlDetail(); // meteen beslissen (niet wachten op de volgende updateDetail)
}
// panden die in c.mesh plat zijn (verborgen, buiten de diorama-rand) ook in de HLOD plat; terug als ze weer zichtbaar zijn
function hlSync(c) {
  const hc = c.hc, mi = c.mesh.geometry.index; if (!hc || c.hlVer === mi.version) return;
  c.hlVer = mi.version;
  const I = mi.array, J = c.hl.geometry.index.array, bak = hc.bak ||= new Map(); let ch = false;
  for (let k = 0; k < hc.pb.length; k++) {
    const b = hc.pb[k], r0 = c.bR[b] * 3, r1 = (b + 1 < c.bR.length ? c.bR[b + 1] : c.nr) * 3;
    let a = r0; if (r1 <= r0) { const w = wallRuns(c, b)[0]; if (!w) continue; a = (c.nr + w[0]) * 3; }
    const flat = I[a] === I[a + 1] && I[a] === I[a + 2];
    if (flat === bak.has(k)) continue;
    const runs = [[hc.bR[k], k + 1 < hc.pb.length ? hc.bR[k + 1] : hc.nr, 0], ...wallRuns(hc, k).map(([f0, f1]) => [f0, f1, hc.nr])];
    if (flat) { const keep = []; for (const [f0, f1, o] of runs) { const s = (o + f0) * 3, v = J[s]; for (let q = s; q < (o + f1) * 3; q++) { keep.push(J[q]); J[q] = v; } } bak.set(k, keep); }
    else { const keep = bak.get(k); let i = 0; for (const [f0, f1, o] of runs) for (let q = (o + f0) * 3; q < (o + f1) * 3; q++) J[q] = keep[i++]; bak.delete(k); }
    ch = true;
  }
  if (ch) c.hl.geometry.index.needsUpdate = true;
}
// per vak: HLOD of volle mesh. Aangeroepen vanuit updateDetail (kern/tegels.js) en na laden. Geeft true als er iets wisselde.
function hlDetail(mv = moveNow, offOnly = false) { // offOnly (R5 B3, zoomstap): alleen grof → fijn wisselen, niets bouwen
  if (!HL_ON) return false;
  renderer.getDrawingBufferSize(dbs);
  const iso = camera === ortho && !driveCam, ppm = iso ? dbs.y / (2 * isoHalf()) : 0, swapOk = !mv;
  let ch = false;
  for (const c of H.chunks.values()) {
    if (!c.mesh) continue;
    if (offOnly) { if (!c.hl || !c.hl.visible) continue; } else { if (iso && ppm < HL_PRE && !c.hlNone) hlWant(c); if (!c.hl) continue; }
    const want = !HL.full && iso && !c.growing && !c.growWait && (c.hl.visible ? ppm < HL_OUT : ppm < HL_IN);
    if (want) { if (offOnly) continue; hlSync(c); }
    if (c.hl.visible !== want && swapOk) { c.hl.visible = want; c.mesh.visible = !want && !(c.lo && c.lo.visible); c.hl.castShadow = want && c.mesh.castShadow; ch = true; }
    else if (c.hl.visible && c.hl.castShadow !== c.mesh.castShadow) { c.hl.castShadow = c.mesh.castShadow; ch = true; } // updateDetail zet castShadow op c.mesh
  }
  if (ch) { shadowDirty = true; redraw(); }
  return ch;
}
H.hlodFull = on => { // bakken (iso/bake.js via H.allWalls): tijdelijk overal de volle mesh
  if (!HL_ON) return; HL.full = !!on;
  for (const c of H.chunks.values()) if (c.hl && c.hl.visible) { c.hl.visible = false; c.mesh.visible = true; c.hlBake = true; }
  if (!on) { for (const c of H.chunks.values()) if (c.hlBake) { c.hlBake = false; c.hl.visible = true; c.mesh.visible = false; } }
};
H.hlodStat = () => { let n = 0, on = 0, tri = 0, triFull = 0; for (const c of H.chunks.values()) if (c.hl) { n++; if (c.hl.visible) { on++; tri += c.hc.nr + c.hc.nw; triFull += c.nr + c.nw; } } return { vakken: n, aan: on, driehoeken: tri, i_p_v: triFull, drempel: HL_PPM }; };
on('turn', () => { for (const c of H.chunks.values()) if (c.hc) wallGroups(c.hc, WALL_ALL); });
on('unchunk', c => {
  if (c.hl) { c.hl.parent?.remove(c.hl); c.hl.geometry.dispose(); }
  c.hl = c.hc = null; c.hlReq = false;
  const k = HL.q.indexOf(c); if (k >= 0) HL.q.splice(k, 1);
});
on('mode', () => hlDetail(false));
// R5 B3: zoomstap (H.lodPre zet de camera even op de eindstand, kern/tegels.js) → HLOD meteen wisselen, verstopt in de zoom + zoomvervaging.
// Proef 1 (volledige hlDetail in de zoomstap): op 220 hl.aan 0 (oud 50), maar zoom uit 24 vs 46 fps (HLOD aanzetten/hlSync tijdens uitzoomen = lange taken).
// Nu: in de zoomstap alleen uitzetten (inzoomen); aanzetten bij uitzoomen blijft bij stilstand. ?oudhlod = oud.
if (!QS.has('oudhlod')) on('lodpre', () => hlDetail(false, true));
