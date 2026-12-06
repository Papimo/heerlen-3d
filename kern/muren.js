// Zuid-Limburg 3D — kern/muren.js: iso: muren per richting (A1).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Iso: muren per richting (A1) ----------
// Muurdriehoeken per vak gesorteerd in 5 stukken: 0 = altijd (schuin/op de grens), 1–4 = normaal naar +x (O), +z (Z), −x (W), −z (N).
// Binnen elk stuk blijft de pandvolgorde → per pand per stuk één aaneengesloten reeks: c.wS (6 begin-offsets, t.o.v. muurbegin),
// c.wB[s * nPand + b] = eerste driehoek van pand b in stuk s. Iso tekent alleen de stukken die naar de camera wijzen (wallGroups).
const SIN_E = Math.cos(ISO_POLAR), COS_E = Math.sin(ISO_POLAR), WALL_MARG = 133 * Math.PI / 180, WALL_ALL = 31;
function sortWalls(c, pos, idx, nr, nw) {
  const nB = c.bW.length, slot = new Uint8Array(nw), cnt = new Uint32Array(5), Q = Math.PI / 2;
  for (let f = 0; f < nw; f++) {
    const k = (nr + f) * 3, a = idx[k] * 3, b = idx[k + 1] * 3, d = idx[k + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[d] - pos[a], vy = pos[d + 1] - pos[a + 1], vz = pos[d + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
    let sl = 0;
    if (L > 1e-9) { // veilig in een richting als hij vanaf de iso-camera (ook 2° naast de diagonaal) onzichtbaar is bij de afgewende kant
      const ang = Math.atan2(nz, nx), q = Math.round(ang / Q), th = Math.abs(ang - q * Q);
      if ((ny / L) * SIN_E + (Math.hypot(nx, nz) / L) * COS_E * Math.cos(WALL_MARG - th) < -1e-3) sl = 1 + (q & 3);
    }
    slot[f] = sl; cnt[sl]++;
  }
  const wS = new Uint32Array(6); for (let k = 0; k < 5; k++) wS[k + 1] = wS[k] + cnt[k];
  const wB = new Uint32Array(5 * nB), fill = wS.slice(0, 5), src = idx.slice(nr * 3, (nr + nw) * 3);
  for (let b = 0; b < nB; b++) {
    const f0 = b ? c.bW[b] : 0, f1 = b + 1 < nB ? c.bW[b + 1] : nw;
    for (let k = 0; k < 5; k++) wB[k * nB + b] = fill[k];
    for (let f = f0; f < f1; f++) { const o = (nr + fill[slot[f]]++) * 3; idx[o] = src[f * 3]; idx[o + 1] = src[f * 3 + 1]; idx[o + 2] = src[f * 3 + 2]; }
  }
  c.wS = wS; c.wB = wB;
}
function wallRuns(c, b) { // muurdriehoeken van pand b als [f0, f1) t.o.v. muurbegin (één reeks per richting)
  const nB = c.bW.length, out = [];
  if (!c.wB) { out.push([c.bW[b], b + 1 < nB ? c.bW[b + 1] : c.nw]); return out; }
  for (let k = 0; k < 5; k++) { const i = k * nB + b, f0 = c.wB[i], f1 = b + 1 < nB ? c.wB[i + 1] : c.wS[k + 1]; if (f1 > f0) out.push([f0, f1]); }
  return out;
}
function wallGroups(c, mask) { // groepen: dak + aaneengesloten zichtbare muurstukken (lege stukken tellen als doorlopend)
  if (!c.wS || c.wMask === mask) return false;
  const g = c.mesh.geometry, nr = c.nr; c.wMask = mask;
  g.clearGroups(); g.addGroup(0, nr * 3, 0);
  let a = -1;
  for (let k = 0; k <= 5; k++) {
    const vis = k < 5 && ((mask >> k & 1) || c.wS[k + 1] === c.wS[k]);
    if (vis && a < 0) a = k;
    if (!vis && a >= 0) { const f0 = c.wS[a], f1 = c.wS[k]; if (f1 > f0) g.addGroup((nr + f0) * 3, (f1 - f0) * 3, 1); a = -1; }
  }
  return true;
}
function b64bytes(s) { const bin = atob(s), n = bin.length, u = new Uint8Array(n); for (let k = 0; k < n; k++) u[k] = bin.charCodeAt(k); return u; }
// vak uitpakken in een worker (base64 → gzip → hoekpunten/indices); Blob-worker werkt ook via file://. Lukt dat niet → zelfde werk op de hoofddraad.
const DECW = (() => {
  const src = `function geo(h, buf, vk, rk, wk, nv, nr, nw, ax, az) {
      const V = new Uint16Array(buf, h.lay[vk][0], h.lay[vk][1]), pos = new Float32Array(nv * 3);
      for (let k = 0; k < nv; k++) { pos[k * 3] = ax + V[k * 3] * h.qxy; pos[k * 3 + 1] = V[k * 3 + 2] * h.qz; pos[k * 3 + 2] = -(az + V[k * 3 + 1] * h.qxy); }
      const idx = new Uint32Array((nr + nw) * 3); let w = 0;
      for (const key of [rk, wk]) { const D = new Int32Array(buf, h.lay[key][0], h.lay[key][1]); let p = 0; for (let k = 0; k < D.length; k++) idx[w++] = (p += D[k]); }
      return { pos, idx };
    }
    onmessage = async e => {
      const { id, h, b64, ax, az, lo } = e.data;
      try {
        let u = b64; // online: al ruwe gzip-bytes (data/tiles/*.bin); file://: base64-tekst
        if (typeof b64 === 'string') { const bin = atob(b64); u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); }
        const buf = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        const g = { v: geo(h, buf, 'v', 'roof', 'wall', h.nv, h.nr, h.nw, ax, az) };
        if (lo && h.nv1) g.v1 = geo(h, buf, 'v1', 'roof1', 'wall1', h.nv1, h.nr1, h.nw1, ax, az);
        const tr = [buf]; for (const k in g) tr.push(g[k].pos.buffer, g[k].idx.buffer);
        postMessage({ id, buf, g }, tr);
      } catch (err) { postMessage({ id, err: String(err && err.message || err) }); }
    };`;
  let w = null, n = 0; const wait = new Map();
  const fail = () => { w = false; for (const r of wait.values()) r[1](new Error('worker')); wait.clear(); };
  return (h, b64, ax, az, lo) => {
    if (w === null) try {
      w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      w.onmessage = e => { const r = wait.get(e.data.id); if (!r) return; wait.delete(e.data.id); e.data.err ? r[1](new Error(e.data.err)) : r[0](e.data); };
      w.onerror = fail;
    } catch { w = false; }
    if (!w) return null;
    return new Promise((res, rej) => { wait.set(++n, [res, rej]); w.postMessage({ id: n, h, b64, ax, az, lo }); });
  };
})();
H.chunk = async (h, b64) => {
  if (!LS.has(h.i + '_' + h.j)) return; // A2: gemeente intussen uitgezet
  try {
    const ax = h.ox - O[0], az = h.oy - O[1];
    let buf, G = null;
    try { const r = await DECW(h, b64, ax, az, mode !== 'iso'); if (r) { buf = r.buf; G = r.g; } } catch {}
    if (!buf) buf = await new Response(new Blob([typeof b64 === 'string' ? b64bytes(b64) : b64]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const A = (T, k) => new T(buf, h.lay[k][0], h.lay[k][1]), S = (T, k) => A(T, k).slice(); // S = eigen kopie: anders houdt een view de hele uitgepakte buffer (±1 MB/vak) vast
    const c = {
      i: h.i, j: h.j, x0: h.i * area.km, y0: h.j * area.km, nr: h.nr, nw: h.nw, demN: h.demN, demStep: h.demStep,
      ids: S(Float64Array, 'ids'), bR: S(Uint32Array, 'bR'), bW: S(Uint32Array, 'bW'), year: S(Int16Array, 'year'), hgt: S(Uint16Array, 'hgt'), fl: S(Uint8Array, 'fl'), dem: S(Uint16Array, 'dem'),
    };
    // gebouwen: detail (LoD 2.2) + lichte variant voor ver weg (LoD 1.2, oudere data: geen)
    const build = (vk, rk, wk, nv, nr, nw, perBuilding) => {
      let pos, idx;
      if (G && G[vk]) ({ pos, idx } = G[vk]); // al uitgepakt in de worker
      else {
        const V = A(Uint16Array, vk); pos = new Float32Array(nv * 3);
        for (let k = 0; k < nv; k++) {
          pos[k * 3] = ax + V[k * 3] * h.qxy;
          pos[k * 3 + 1] = V[k * 3 + 2] * h.qz;
          pos[k * 3 + 2] = -(az + V[k * 3 + 1] * h.qxy);
        }
        idx = new Uint32Array((nr + nw) * 3);
        let w = 0;
        for (const key of [rk, wk]) { const D = A(Int32Array, key); let p = 0; for (let k = 0; k < D.length; k++) idx[w++] = (p += D[k]); }
      }
      if (G) G[vk] = null; // niet twee keer gebruiken / niet vasthouden
      const TX = PANDTEX, seed = TX ? null : new Float32Array(nv).fill(0.37); // vast willekeurig getal per pand (iso: kleur per pand); ver-weg-variant één tint
      const lift = y => (EXAG - 1) * (y - H0), done = new Uint8Array(nv);
      const grow = perBuilding && !TX ? new Float32Array(nv) : null, gbase = grow ? new Float32Array(nv) : null;
      const gate = perBuilding && growGate(), gt0 = gate ? 0 : Math.max(nowS(), growFloor); // gate: groeitijden relatief, H.startGrow zet ze als het vak onthuld wordt
      if (gate) { c.gRel = TX ? new Float32Array(c.bR.length) : grow; c.gO = TX ? new Uint32Array(c.bR.length) : null; }
      const info = perBuilding && !TX ? new Uint16Array(nv * 4) : null; // anime-look: bouwjaar, dakoppervlak m², hoogte dm, lange as (1 = x)
      // bedrijfspanden (design/16): lange as van het dak (PCA, 0–255 = -90°…+90°) + deel plat dak (0–255); per pand ook in c.biz voor iso/daken.js
      const biz = perBuilding && !TX ? new Uint8Array(nv * 2) : null; if (perBuilding) c.biz = new Uint8Array(c.bR.length * 2);
      // pand-textuur: aPand per hoekpunt (ver-weg-variant: overal texel 1,0); per pand ook c.pA/c.pH/c.pS (oppervlak, hoogte dm, seed) voor iso/daken.js
      const pand = TX ? new Uint16Array(nv * 2) : null, pRows = Math.ceil(c.bR.length / PW), pR0 = TX && perBuilding ? pandAlloc(pRows) : 0, PD = PAND.data;
      if (TX && !perBuilding) for (let v = 0; v < nv; v++) pand[v * 2] = 1;
      if (perBuilding) { c.pA = new Uint16Array(c.bR.length); c.pH = new Uint16Array(c.bR.length); c.pS = new Float32Array(c.bR.length); c.pDy = new Float32Array(c.bR.length); c.pRow = pR0; c.pRows = TX ? pRows : 0; }
      if (perBuilding) for (let b = 0; b < c.bR.length; b++) {
        const r0 = c.bR[b] * 3, r1 = (b + 1 < c.bR.length ? c.bR[b + 1] : nr) * 3, w0 = (nr + c.bW[b]) * 3, w1 = (nr + (b + 1 < c.bW.length ? c.bW[b + 1] : nw)) * 3;
        let lo = Infinity;
        for (let k = w0; k < w1; k++) lo = Math.min(lo, pos[idx[k] * 3 + 1] + 1); // voet = laagste muurpunt + 1 m
        if (lo === Infinity) { const v = idx[r0] * 3; lo = demAt(c, pos[v] + O[0], O[1] - pos[v + 2]); }
        const dy = EXAG !== 1 ? lift(lo) : 0, sd = Math.abs((Math.sin(b * 12.9898 + c.i * 78.233 + c.j * 3.71) * 43758.5453) % 1);
        // groeien op bouwjaar: oud eerst (1880 → 2020 = 0 → 1 × spreiding), onbekend = midden; klein beetje toeval tegen gelijk opploppen
        const yr = c.year[b], dY = yr > 1000 ? Math.min(1, Math.max(0, (yr - 1880) / 140)) : 0.6, gT = gt0 + dY * GROW.spread + (sd * 7.13 % 1) * GROW.jitter;
        let top = -Infinity, ar = 0, fa = 0, xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity, sx = 0, sz = 0;
        for (let k = r0; k + 2 < r1; k += 3) { // vóór het optillen: dakoppervlak (plat vlak), top, omvang
          const p0 = idx[k] * 3, p1 = idx[k + 1] * 3, p2 = idx[k + 2] * 3;
          const ux = pos[p1] - pos[p0], uy = pos[p1 + 1] - pos[p0 + 1], uz = pos[p1 + 2] - pos[p0 + 2], wx = pos[p2] - pos[p0], wy = pos[p2 + 1] - pos[p0 + 1], wz = pos[p2 + 2] - pos[p0 + 2];
          const ny = Math.abs(ux * wz - uz * wx), a2 = ny / 2; ar += a2;
          if (ny > 0.97 * Math.hypot(uy * wz - uz * wy, ny, ux * wy - uy * wx)) fa += a2;
          for (const q of [p0, p1, p2]) { top = Math.max(top, pos[q + 1]); xa = Math.min(xa, pos[q]); xb = Math.max(xb, pos[q]); za = Math.min(za, pos[q + 2]); zb = Math.max(zb, pos[q + 2]); sx += pos[q]; sz += pos[q + 2]; }
        }
        const rn = r1 - r0, mx = rn ? sx / rn : 0, mz = rn ? sz / rn : 0; let cxx = 0, czz = 0, cxz = 0;
        for (let k = r0; k < r1; k++) { const q = idx[k] * 3, dx = pos[q] - mx, dz = pos[q + 2] - mz; cxx += dx * dx; czz += dz * dz; cxz += dx * dz; }
        const bTh = Math.round((0.5 * Math.atan2(2 * cxz, cxx - czz) / Math.PI + 0.5) * 255), bFl = ar ? Math.round(fa / ar * 255) : 0;
        c.biz[b * 2] = bTh; c.biz[b * 2 + 1] = bFl;
        const iY = yr > 1000 ? yr : 0, iA = Math.min(65535, Math.round(ar)), iH = top > lo ? Math.min(65535, Math.round((top - lo) * 10)) : 0, iX = (xb - xa) > (zb - za) ? 1 : 0;
        c.pA[b] = iA; c.pH[b] = iH; c.pS[b] = sd; c.pDy[b] = dy; // pDy: kern/hlod.js tilt de vereenvoudigde panden net zo op
        const px = b % PW, py = (pR0 + (b / PW | 0)) * 3;
        if (gate && TX) { c.gRel[b] = gT; c.gO[b] = (py * PW + px) * 4; }
        if (TX) { const o = (py * PW + px) * 4, o2 = o + PW * 4; PD[o] = gate ? 1e6 : gT; PD[o + 1] = lo + dy; PD[o + 2] = sd; PD[o + 3] = iY; PD[o2] = iA; PD[o2 + 1] = iH; PD[o2 + 2] = iX; PD[o2 + 3] = bTh * 256 + bFl; }
        for (const [a, e] of [[r0, r1], [w0, w1]]) for (let k = a; k < e; k++) {
          const v = idx[k];
          if (TX) { pand[v * 2] = px; pand[v * 2 + 1] = py; } else { seed[v] = sd; info[v * 4] = iY; info[v * 4 + 1] = iA; info[v * 4 + 2] = iH; info[v * 4 + 3] = iX; biz[v * 2] = bTh; biz[v * 2 + 1] = bFl; }
          if (!done[v]) { done[v] = 1; pos[v * 3 + 1] += dy; if (grow) { grow[v] = gT; gbase[v] = lo + dy; } }
        }
      }
      if (EXAG !== 1) for (let v = 0; v < nv; v++) if (!done[v]) pos[v * 3 + 1] += lift(demAt(c, pos[v * 3] + O[0], O[1] - pos[v * 3 + 2]));
      if (gbase) for (let v = 0; v < nv; v++) if (!done[v]) gbase[v] = pos[v * 3 + 1];
      if (TX && perBuilding) pandPush(pR0, pRows);
      if (perBuilding) sortWalls(c, pos, idx, nr, nw); // iso: muren per richting (A1)
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setIndex(new THREE.BufferAttribute(idx, 1));
      if (TX) g.setAttribute('aPand', new THREE.BufferAttribute(pand, 2));
      else {
        g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
        if (perBuilding) { g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4)); g.setAttribute('aBiz', new THREE.BufferAttribute(biz, 2, true)); }
        if (perBuilding) { g.setAttribute('aGrow', new THREE.BufferAttribute(grow, 1)); g.setAttribute('aGBase', new THREE.BufferAttribute(gbase, 1)); }
      }
      if (perBuilding) c.growEnd = gt0 + GROW.end + (GU.uBiz.value.y ? BIZ_FADE : 0);
      if (gate) { c.growWait = true; growWaitN++; GU.uGOn.value = 1; if (!TX) { c.gAttr = new THREE.BufferAttribute(new Float32Array(nv).fill(1e6), 1); g.setAttribute('aGrow', c.gAttr); } } // nog niet aan de beurt = weg
      g.addGroup(0, nr * 3, 0); g.addGroup(nr * 3, nw * 3, 1);
      g.computeBoundingSphere(); g.computeBoundingBox();
      const m = new THREE.Mesh(g, [MAT.roof, MAT.wall]);
      m.castShadow = m.receiveShadow = true; m.userData.chunk = c;
      scene.add(H.freeze(m));
      return m;
    };
    // terrein
    const N = h.demN, s = h.demStep, tp = new Float32Array(N * N * 3);
    let minH = Infinity;
    for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
      const k = r * N + q, hh = ex(c.dem[k] / 100); minH = Math.min(minH, hh);
      tp[k * 3] = c.x0 + q * s - O[0]; tp[k * 3 + 1] = hh; tp[k * 3 + 2] = -(c.y0 + area.km - r * s - O[1]);
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tp, 3));
    tg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * N * 2), 2));
    tg.setIndex(terrIndex(N, 1)); tg.computeVertexNormals(); tg.computeBoundingSphere(); c.tStep = 1;
    c.terrain = new THREE.Mesh(tg, terrMat(new THREE.MeshLambertMaterial({ color: STYLES[style].bg })));
    c.terrain.receiveShadow = true; c.terrain.renderOrder = 1; // terrein als laatste (dure shader): wat panden/linten/bomen bedekken valt weg in de dieptetest
    c.terrain.userData.chunk = c;
    c.vak = H.VAK ? await vakWait(h.i, h.j) : null; // B1 (fase 2): lagen van dit vak (null = globale data)
    scene.add(H.freeze(c.terrain));
    if (H.baseH === undefined || minH - 3 < H.baseH) { H.baseH = minH - 3; if (ground) ground.position.y = H.baseH; }
    H.chunks.set(h.i + '_' + h.j, c); // vanaf hier telt het vak mee (hoogte, grond); c.mesh komt pas in stap 2 → overal `if (c.mesh)`
    c.level = 0;
    treesFor(c);
    emit('terrain', c); // iso/*.js: terrein is er (grond schilderen, lijntekening kleurt in)
    shadowDirty = true; redraw();
    // stap 2 (loadTick kiest wanneer): panden, groeien op bouwjaar
    c._bld = () => {
      c.mesh = build('v', 'roof', 'wall', h.nv, h.nr, h.nw, true);
      wallGroups(c, isoWallMask());
      // schaduwkaart: altijd alle muren (zon staat los van de camera); eerste muurgroep tijdelijk over alle muren, de rest leeg
      c.mesh.onBeforeShadow = (r, o, cam, sc, geo, dm, gr) => {
        if (!gr || gr.materialIndex !== 1 || c.wMask === WALL_ALL) return;
        gr._s = gr.start; gr._n = gr.count;
        if (gr === geo.groups[1]) { gr.start = c.nr * 3; gr.count = c.nw * 3; } else gr.count = 0;
      };
      c.mesh.onAfterShadow = (r, o, cam, sc, geo, dm, gr) => { if (gr && gr._n !== undefined) { gr.start = gr._s; gr.count = gr._n; gr._n = undefined; } };
      // LoD 1.2 alleen buiten iso (iso toont hem nooit, ±32 MB); vak in iso geladen en later naar een oude modus = daar overal LoD 2.2
      if (h.nv1 && mode !== 'iso') { c.lo = build('v1', 'roof1', 'wall1', h.nv1, h.nr1, h.nw1); c.lo.visible = false; c.lo.castShadow = false; }
      c.growing = true; c.mesh.castShadow = false; if (!c.growWait) growing.add(c);
      if (c.lo) c.lo.visible = false;
      applyHidden(c);
      emit('chunk', c); // iso/*.js: eigen spul per vak (c.i, c.j, c.x0, c.y0 in RD, c.mesh, c.terrain)
      redraw();
    };
    lsTerrain(h.i, h.j, c);
  } catch (e) { console.error('vak', h.i, h.j, e); lsTerrain(h.i, h.j, null); }
};
// groeien pas als het vak onthuld wordt (iso/laden.js), schaduw is dan al gebakken (iso/bake.js) en komt met het groeien mee op ('growstart')
// ?noshwait = oud: groeien meteen na bouwen, schaduw erna
let growWaitN = 0; // vakken die onder de wolken wachten: uGOn blijft dan aan (groeitijd 1e6 = weg)
function growGate() { return mode === 'iso' && !QS.has('noshwait') && !!H.bakeCan?.(); }
H.startGrow = c => {
  if (!c.growWait) return;
  if (intro && !intro.go) { c.growDefer = true; return; } // intro: pas als de wolken opengaan
  c.growWait = c.growDefer = false; growWaitN--;
  const t0 = Math.max(nowS(), growFloor), r = c.gRel;
  if (c.gO) { const PD = PAND.data; for (let b = 0; b < r.length; b++) PD[c.gO[b]] = t0 + r[b]; pandPush(c.pRow, Math.ceil(r.length / PW)); }
  else if (c.gAttr) { const a = c.gAttr.array; for (let v = 0; v < a.length; v++) a[v] = t0 + r[v]; c.gAttr.needsUpdate = true; }
  c.gRel = c.gO = c.gAttr = null;
  c.growEnd = t0 + GROW.end + (GU.uBiz.value.y ? BIZ_FADE : 0);
  c.mesh.castShadow = true; shadowDirty = true; // schaduwkaart: volle hoogte, infaden gelijk met het groeien (bkFade)
  growing.add(c); emit('growstart', c); redraw();
};
H.GROW_S = GROW.end;
// groeien klaar → schaduw aan, opgelichte plekken (kopieën zonder groei-animatie), gebakken licht (iso/bake.js luistert naar 'grown')
function growDone(c) {
  c.growing = false; growing.delete(c); lastLod = 0; shadowDirty = true;
  // aGrow weg (4 B/hoekpunt): shader leest dan 0 = staat al. aGBase (voet) blijft: daglicht-ramen in ANIME_WALL rekenen ermee (weg = ramen weg na groeien)
  const g = c.mesh && c.mesh.geometry;
  if (g && g.attributes.aGrow) { g.deleteAttribute('aGrow'); g.dispose(); }
  if (NOA3) { chunkMarks(c); emit('grown', c); return; }
  // A3: werk na het groeien (plekken koppelen, woning/daken/dakdetail/bake via 'grown') niet in één beeld maar per taak, ±6 ms per beeld (?noA3 = oud)
  if (!('grown' in TL)) TL.grown = performance.now();
  grownQ.push([c, chunkMarks]); for (const fn of H.listeners.grown || []) grownQ.push([c, fn]);
}
const NOA3 = QS.has('noA3'), grownQ = [];
function runGrownQ() {
  const t0 = performance.now();
  do { const [c, fn] = grownQ.shift(); if (H.chunks.get(c.i + '_' + c.j) === c) fn(c); } // intussen ontladen → overslaan
  while (grownQ.length && performance.now() - t0 < 6);
  redraw();
}
