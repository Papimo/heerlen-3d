// iso/land.js — ronde 7 C (design/37_land.html keuze C1 A · C2 A · C3 B · C4 B): hoogspanning (vakwerkmasten als lijnen + draden met doorhang),
// zonneweides (blauwe schuine rijen) + losse panelen op daken (OSM generator:method=photovoltaic), kassen (melkglas, BAG-pand verborgen),
// wegkruisen (steen op sokkel) + veldkapellen/nisjes (mergel + leien). Data: data/land.js (tools/build-land.cjs, RD-meters absoluut; laadt ná het eerste beeld).
// Per km-vak gebouwd op 'chunk' (generator in stukjes, kern/vakken.js chunkPump), weg op 'unchunk'. Draden per vak van het beginpunt, pas als beide vakken er zijn.
// Lagen: 'energie' (masten, draden, zon) · 'land' (kassen, kruisen, kapellen). Vlaggen: ?nomast ?nozon ?nokas ?nokruis. Alleen iso.
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null; if (!H || !H.on) return;
  const QS = new URLSearchParams(location.search), F = { mast: !QS.has('nomast'), zon: !QS.has('nozon'), kas: !QS.has('nokas'), kruis: !QS.has('nokruis') };
  if (!F.mast && !F.zon && !F.kas && !F.kruis) return;

  // ---------- bouwstenen: eenheidsvormen + samenvoegen met vertexkleur en aGlow ('s avonds gloeien, zoals iso/props.js) ----------
  const V = new THREE.Vector3(), V2 = new THREE.Vector3(), CO = new THREE.Color(), UP = new THREE.Vector3(0, 1, 0), AX = new THREE.Vector3(1, 0, 0);
  const Q = new THREE.Quaternion(), QT = new THREE.Quaternion(), S = new THREE.Vector3(), M = new THREE.Matrix4(), MP = new THREE.Matrix4(), MO = new THREE.Matrix4();
  const flat = g => g.index ? g.toNonIndexed() : g;
  const BOX = flat(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)); // voet op 0
  const CYL = flat(new THREE.CylinderGeometry(1, 1, 1, 8).translate(0, 0.5, 0));
  const PRISM = (() => { // lengte langs x (−0,5..0,5), driehoek in (z, y): basis z −0,5..0,5 op y 0, nok y 1
    const p = [], A = [-0.5, 0, -0.5], B = [-0.5, 0, 0.5], C = [-0.5, 1, 0], a = [0.5, 0, -0.5], b = [0.5, 0, 0.5], c = [0.5, 1, 0];
    for (const t of [[A, C, B], [a, b, c], [A, a, c], [A, c, C], [B, C, c], [B, c, b]]) for (const v of t) p.push(...v);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); return fixWind(g, [0, 0.33, 0]);
  })();
  function fixWind(g, ctr) { // driehoeken met de normaal van het midden af (convexe vorm)
    const a = g.attributes.position.array;
    for (let k = 0; k < a.length; k += 9) {
      const ux = a[k + 3] - a[k], uy = a[k + 4] - a[k + 1], uz = a[k + 5] - a[k + 2], wx = a[k + 6] - a[k], wy = a[k + 7] - a[k + 1], wz = a[k + 8] - a[k + 2];
      const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const mx = (a[k] + a[k + 3] + a[k + 6]) / 3 - ctr[0], my = (a[k + 1] + a[k + 4] + a[k + 7]) / 3 - ctr[1], mz = (a[k + 2] + a[k + 5] + a[k + 8]) / 3 - ctr[2];
      if (nx * mx + ny * my + nz * mz < 0) for (let i = 0; i < 3; i++) { const t = a[k + 3 + i]; a[k + 3 + i] = a[k + 6 + i]; a[k + 6 + i] = t; }
    }
    return g;
  }
  const acc = () => ({ p: [], c: [], g: [] });
  function put(A, geo, col, m, glow = 0) {
    const a = geo.attributes.position.array; CO.set(col);
    for (let k = 0; k < a.length; k += 3) { V.set(a[k], a[k + 1], a[k + 2]).applyMatrix4(m); A.p.push(V.x, V.y, V.z); A.c.push(CO.r, CO.g, CO.b); A.g.push(glow); }
  }
  function tri(A, a, b, c, hint, col, glow = 0) { // losse driehoek (wereld), normaal richting hint
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
    if ((uy * wz - uz * wy) * hint[0] + (uz * wx - ux * wz) * hint[1] + (ux * wy - uy * wx) * hint[2] < 0) [b, c] = [c, b];
    CO.set(col); for (const v of [a, b, c]) { A.p.push(...v); A.c.push(CO.r, CO.g, CO.b); A.g.push(glow); }
  }
  function geoOf(A) {
    const n = A.p.length / 3, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(A.p, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(A.c, 3));
    g.setAttribute('aTint', new THREE.BufferAttribute(new Float32Array(n), 1)); g.setAttribute('aGlow', new THREE.Float32BufferAttribute(A.g, 1));
    g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
  const meshOf = (A, cast = true) => { if (!A.p.length) return null; const m = new THREE.Mesh(geoOf(A), mat()); m.castShadow = cast; m.receiveShadow = true; return m; };
  const linesOf = (P, lm) => { if (!P.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeBoundingSphere(); return new THREE.LineSegments(g, lm); };
  // matrix: plek (wereld) + draaiing om y (θ: model-x → RD-hoek θ) + kanteling om model-x + schaal
  const mtx = (x, y, z, th = 0, sx = 1, sy = 1, sz = 1, tilt = 0) => { Q.setFromAxisAngle(UP, th); if (tilt) Q.multiply(QT.setFromAxisAngle(AX, tilt)); return M.compose(V.set(x, y, z), Q, S.set(sx, sy, sz)); };
  const sub = (O, x, y, z, sx, sy, sz, th = 0) => MP.multiplyMatrices(O, MO.compose(V2.set(x, y, z), QT.setFromAxisAngle(UP, th), S.set(sx, sy, sz))); // deel binnen een model

  let LMAT = null, LW = null, LL = null, LK = null;
  function mat() {
    if (LMAT) return LMAT;
    LMAT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    H.celify(LMAT, 'land', L => { const T = L.T, glow = T.varying(T.attribute('aGlow', 'float'));
      return [{ color(F) { F.col.assign(T.vertexColor().xyz.mul(T.materialColor)); F.em.assign(F.em.add(F.col.mul(glow).mul(L.un(H.U.uNight)).mul(1.8))); } }]; });
    LW = new THREE.LineBasicMaterial({ color: '#3a3d40' }); LL = new THREE.LineBasicMaterial({ color: '#6b7076' }); LK = new THREE.LineBasicMaterial({ color: '#c3cac7' });
    return LMAT;
  }

  // ---------- data: per vak indexeren (ringen in elk vak dat hun kader raakt) ----------
  let D = null, km = 1000, O = [0, 0];
  const IDX = new Map(), key = (x, y) => Math.floor(x / km) + '_' + Math.floor(y / km);
  const slot = k => IDX.get(k) || (IDX.set(k, { tw: [], sol: [], pv: [], kas: [], kr: [], seg: [] }), IDX.get(k));
  const bbox = r => { let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12; for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]); } return [x0, y0, x1, y1]; };
  function addRing(list, item, r) { const [x0, y0, x1, y1] = bbox(r); item.bb = [x0, y0, x1, y1]; for (let i = Math.floor(x0 / km); i <= Math.floor(x1 / km); i++) for (let j = Math.floor(y0 / km); j <= Math.floor(y1 / km); j++) slot(i + '_' + j)[list].push(item); }
  function pip(r, x, y) { let c = false; for (let a = 0, n = r.length / 2, b = n - 1; a < n; b = a++) { const xa = r[a * 2], ya = r[a * 2 + 1], xb = r[b * 2], yb = r[b * 2 + 1]; if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) c = !c; } return c; }
  const pipIn = (r, x, y, m) => pip(r, x, y) && pip(r, x + m, y) && pip(r, x - m, y) && pip(r, x, y + m) && pip(r, x, y - m);

  // masthoogte en draadpunten [zijwaarts, hoogte] (Donau-mast: onderste arm 2 draden per kant, bovenste 1, bliksemdraad op de top)
  const ARMS = [[0.62, 9], [0.8, 6.5]];
  const hOf = (kv, kind) => kind === 1 ? 11 : kv >= 110 ? 40 : kv >= 60 ? 32 : kv > 0 ? 25 : 20;
  function tipsOf(kv, cab, low) {
    if (low) return [[-1.1, 10.4], [0, 10.4], [1.1, 10.4]];
    const h = hOf(kv), s = h / 40, lo = h * ARMS[0][0], hi = h * ARMS[1][0], L0 = ARMS[0][1] * s, L1 = ARMS[1][1] * s;
    const T = cab >= 6 ? [[-L0, lo], [L0, lo], [-L0 * 0.55, lo], [L0 * 0.55, lo], [-L1, hi], [L1, hi]] : [[-L0, lo], [L0, lo], [L1, hi]];
    T.push([0, h + 3]); return T;
  }
  function prep() {
    D = window.H3D_DATA.land; km = H.areaInfo.km; O = H.areaInfo.origin;
    const tw = new Map(), T = D.towers || [];
    for (let i = 0; i + 4 < T.length; i += 5) tw.set(Math.round(T[i]) + ',' + Math.round(T[i + 1]), { x: T[i], y: T[i + 1], kind: T[i + 2], kv: T[i + 3], dir: T[i + 4] * Math.PI / 180 });
    for (const [kv, cab, low, xy] of D.lines || []) {
      const n = xy.length / 2; if (n < 2) continue;
      const tips = tipsOf(kv, cab, low), PP = [];
      for (let k = 0; k < n; k++) { // loodrecht op de lijn (buren) + mast op elk hoekpunt (ook waar OSM geen mastknoop heeft)
        const a = Math.max(0, k - 1), b = Math.min(n - 1, k + 1), dx = xy[b * 2] - xy[a * 2], dy = xy[b * 2 + 1] - xy[a * 2 + 1], l = Math.hypot(dx, dy) || 1;
        PP.push([-dy / l, dx / l]);
        const id = Math.round(xy[k * 2]) + ',' + Math.round(xy[k * 2 + 1]), t = tw.get(id), dir = Math.atan2(dy, dx);
        if (!t) tw.set(id, { x: xy[k * 2], y: xy[k * 2 + 1], kind: low ? 1 : kv >= 60 ? 0 : 2, kv, dir });
        else { if (!t.kv) t.kv = kv; if (low && t.kind === 0 && !t.kv) t.kind = 1; }
      }
      const sagF = low ? 0.012 : 0.02;
      for (let k = 0; k + 1 < n; k++) {
        const ax = xy[k * 2], ay = xy[k * 2 + 1], bx = xy[k * 2 + 2], by = xy[k * 2 + 3], span = Math.hypot(bx - ax, by - ay); if (span < 1) continue;
        slot(key(ax, ay)).seg.push({ ax, ay, bx, by, kb: key(bx, by), pa: PP[k], pb: PP[k + 1], tips, sag: Math.min(8, Math.max(0.6, span * sagF)) });
      }
    }
    if (F.mast) for (const t of tw.values()) slot(key(t.x, t.y)).tw.push(t);
    if (F.zon) { for (const [ax, r] of D.solar || []) addRing('sol', { a: ax * Math.PI / 180, r }, r); for (const [k, xy] of D.pv || []) addRing('pv', { k, r: xy }, xy); }
    if (F.kas) for (const [k, ax, r] of D.kas || []) if (k === 0) addRing('kas', { a: ax * Math.PI / 180, r }, r); // tuinbouwvlak (1) niet: daarin staan de BAG-kassen al, plus paden/erf
    if (F.kruis) { const K = D.kruis || []; for (let i = 0; i + 4 < K.length; i += 5) slot(key(K[i], K[i + 1])).kr.push({ x: K[i], y: K[i + 1], k: K[i + 2], a: K[i + 3] * Math.PI / 180, m2: K[i + 4] }); }
  }

  // ---------- daken in een vak: driehoeken (c.mesh, dakdeel [0, c.nr)) + welk pand ----------
  function roofTris(c, bb, m = 1) {
    const g = c.mesh?.geometry; if (!g || !c.nr) return null;
    const P = g.attributes.position.array, I = g.index.array, out = [];
    const x0 = bb[0] - m - O[0], x1 = bb[2] + m - O[0], z0 = -(bb[3] + m - O[1]), z1 = -(bb[1] - m - O[1]);
    for (let k = 0, e = c.nr * 3; k < e; k += 3) {
      const a = I[k] * 3, b = I[k + 1] * 3, d = I[k + 2] * 3; if (a === b) continue; // verborgen pand (plat op één punt)
      if (Math.max(P[a], P[b], P[d]) < x0 || Math.min(P[a], P[b], P[d]) > x1 || Math.max(P[a + 2], P[b + 2], P[d + 2]) < z0 || Math.min(P[a + 2], P[b + 2], P[d + 2]) > z1) continue;
      out.push(k);
    }
    return { P, I, T: out };
  }
  function hitRoof(R, x, y) { // RD-punt → hoogste dakdriehoek eronder { y, n: [nx,ny,nz], k }
    if (!R) return null; const wx = x - O[0], wz = -(y - O[1]); let best = null;
    for (const k of R.T) {
      const P = R.P, a = R.I[k] * 3, b = R.I[k + 1] * 3, d = R.I[k + 2] * 3;
      const v0x = P[d] - P[a], v0z = P[d + 2] - P[a + 2], v1x = P[b] - P[a], v1z = P[b + 2] - P[a + 2], v2x = wx - P[a], v2z = wz - P[a + 2];
      const den = v0x * v1z - v1x * v0z; if (Math.abs(den) < 1e-9) continue;
      const u = (v2x * v1z - v1x * v2z) / den, v = (v0x * v2z - v2x * v0z) / den; if (u < 0 || v < 0 || u + v > 1) continue;
      const yy = P[a + 1] + u * (P[d + 1] - P[a + 1]) + v * (P[b + 1] - P[a + 1]); if (best && yy <= best.y) continue;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], wx2 = P[d] - P[a], wy2 = P[d + 1] - P[a + 1], wz2 = P[d + 2] - P[a + 2];
      let nx = uy * wz2 - uz * wy2, ny = uz * wx2 - ux * wz2, nz = ux * wy2 - uy * wx2; const l = Math.hypot(nx, ny, nz) || 1; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
      best = { y: yy, n: [nx / l, ny / l, nz / l], k };
    }
    return best;
  }
  function pandOf(c, k) { const t = k / 3, B = c.bR; let lo = 0, hi = B.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (B[m] <= t) lo = m; else hi = m - 1; } return lo; }
  const HID = new Map(); // BAG-id → vaksleutel (eigen model in de plaats)
  function hide(c, k) { const id = c.ids?.[pandOf(c, k)]; if (id == null) return; HID.set(String(id), c.i + '_' + c.j); if (H.layerOn('land')) H.hideBuilding(id); }

  // ---------- modellen ----------
  function lattice(P, h, th, x, y, z) { // vakwerkmast als lijnen (design/37 lattice), getransformeerd naar de wereld
    const s = h / 40, b = 6 * s, t = 1.6 * s, lv = 9, wAt = yy => b + (t - b) * (yy / h), c = Math.cos(th), sn = Math.sin(th), L = [];
    for (let i = 0; i < lv; i++) {
      const y0 = h * i / lv, y1 = h * (i + 1) / lv, a = wAt(y0) / 2, e = wAt(y1) / 2, C0 = [[-a, -a], [a, -a], [a, a], [-a, a]], C1 = [[-e, -e], [e, -e], [e, e], [-e, e]];
      for (let k = 0; k < 4; k++) { const n = (k + 1) % 4; L.push(C0[k][0], y0, C0[k][1], C1[k][0], y1, C1[k][1], C1[k][0], y1, C1[k][1], C1[n][0], y1, C1[n][1], C0[k][0], y0, C0[k][1], C1[n][0], y1, C1[n][1], C0[n][0], y0, C0[n][1], C1[k][0], y1, C1[k][1]); }
    }
    for (const [f, Lr] of ARMS) { const yy = h * f, a = wAt(yy) / 2, l = Lr * s; for (const sd of [-1, 1]) L.push(sd * a, yy, -a, sd * l, yy, 0, sd * a, yy, a, sd * l, yy, 0, sd * a, yy + 2.2 * s, 0, sd * l, yy, 0, sd * a, yy, -a, sd * a, yy, a); }
    L.push(-t / 2, h, 0, 0, h + 3, 0, t / 2, h, 0, 0, h + 3, 0);
    for (let k = 0; k < L.length; k += 3) P.push(x + L[k] * c + L[k + 2] * sn, y + L[k + 1], z - L[k] * sn + L[k + 2] * c);
  }
  function tower(A, P, t) {
    const h = hOf(t.kv, t.kind), y = H.heightAt(t.x, t.y) - 0.2, x = t.x - O[0], z = -(t.y - O[1]), th = t.dir + Math.PI / 2; // armen dwars op de lijn
    const Om = mtx(x, y, z, th).clone(), s = h / 40;
    if (t.kind === 1) { put(A, CYL, '#8a7a66', sub(Om, 0, 0, 0, 0.16, h, 0.16)); put(A, BOX, '#6b5a48', sub(Om, 0, h - 0.7, 0, 2.6, 0.12, 0.12)); return; }
    if (t.kind === 2) { // buisportaal (ook 50 kV)
      for (const sd of [-1, 1]) put(A, CYL, '#a0a6ab', sub(Om, sd * ARMS[0][1] * s * 0.55, 0, 0, 0.55, h * 0.85, 0.55));
      for (const [f, L] of ARMS) put(A, BOX, '#a0a6ab', sub(Om, 0, h * f - 0.4, 0, 2 * L * s, 0.8, 0.8));
      return;
    }
    lattice(P, h, th, x, y, z); put(A, BOX, '#b9b4ab', sub(Om, 0, 0, 0, 6.6 * s, 0.8, 6.6 * s)); // voeten
  }
  function solarField(A, c, f, yld) { // C2 A: schuine blauwe rijen langs de lange as, laagste rand op het zuiden
    const cu = Math.cos(f.a), su = Math.sin(f.a), r = f.r; let u0 = 1e12, u1 = -1e12, v0 = 1e12, v1 = -1e12;
    for (let k = 0; k < r.length; k += 2) { const u = r[k] * cu + r[k + 1] * su, v = -r[k] * su + r[k + 1] * cu; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const th = cu > 0 ? f.a : f.a + Math.PI; // model +z (lage rand) naar het zuiden
    const inV = (x, y) => x >= c.x0 && x < c.x0 + km && y >= c.y0 && y < c.y0 + km;
    for (let v = v0 + 3; v < v1 - 2; v += 5.5) {
      yld();
      let run = null;
      const flush = () => {
        if (!run || run[1] - run[0] < 2) { run = null; return; }
        const um = (run[0] + run[1]) / 2, len = run[1] - run[0], x = um * cu - v * su, y = um * su + v * cu; run = null; if (!inV(x, y)) return;
        const gy = H.heightAt(x, y), wx = x - O[0], wz = -(y - O[1]);
        put(A, BOX, '#2f4b78', mtx(wx, gy + 1.45, wz, th, len, 0.15, 3.4, 0.42).clone().multiply(MO.makeTranslation(0, -0.5, 0)));
        put(A, BOX, '#9aa0a6', mtx(wx, gy - 0.3, wz, th, len * 0.96, 1.5, 0.18));
      };
      for (let u = u0; u <= u1; u += 1) { const x = u * cu - v * su, y = u * su + v * cu; if (pipIn(r, x, y, 1.5)) { if (!run) run = [u, u]; run[1] = u; if (run[1] - run[0] >= 14) { const e = run[1]; flush(); run = [e + 0.6, e + 0.6]; } } else flush(); }
      flush();
    }
  }
  function pvRoof(A, c, p) { // C2 A: losse panelen (1 × 1,65 m) op het dak, niet op noordvlakken
    const r = p.r, R = roofTris(c, p.bb, p.k === 2 ? 5 : 0.5); if (!R?.T.length) return;
    let pts = [];
    const edgeAng = () => { let best = 0, a = 0; for (let k = 0; k + 3 < r.length; k += 2) { const dx = r[k + 2] - r[k], dy = r[k + 3] - r[k + 1], l = dx * dx + dy * dy; if (l > best) { best = l; a = Math.atan2(dy, dx); } } return a; };
    if (p.k === 2) { const h0 = hitRoof(R, r[0], r[1]); if (!h0) return; const a = Math.atan2(-h0.n[2], h0.n[0]) + Math.PI / 2; // RD: afwaarts + 90° = langs de goot
      for (let i = -2; i <= 2; i++) for (let j = 0; j < 2; j++) pts.push([r[0] + Math.cos(a) * i * 1.05 + Math.sin(a) * (j - 0.5) * 1.7, r[1] + Math.sin(a) * i * 1.05 - Math.cos(a) * (j - 0.5) * 1.7, a]);
    } else {
      const a = edgeAng(), cu = Math.cos(a), su = Math.sin(a), m = p.k === 1 ? 0.8 : 0.3; let u0 = 1e12, u1 = -1e12, v0 = 1e12, v1 = -1e12;
      for (let k = 0; k < r.length; k += 2) { const u = r[k] * cu + r[k + 1] * su, v = -r[k] * su + r[k + 1] * cu; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      for (let v = v0 + m + 0.85; v < v1 - m; v += 1.72) for (let u = u0 + m + 0.5; u < u1 - m; u += 1.05) { const x = u * cu - v * su, y = u * su + v * cu; if (pipIn(r, x, y, m)) pts.push([x, y, a]); }
      if (pts.length > 400) pts = pts.filter((_, i) => i % Math.ceil(pts.length / 400) === 0);
    }
    for (const [x, y, a] of pts) {
      if (x < c.x0 || x >= c.x0 + km || y < c.y0 || y >= c.y0 + km) continue;
      const h = hitRoof(R, x, y); if (!h) continue; const [nx, ny, nz] = h.n, hz = Math.hypot(nx, nz);
      if (hz > 0.17 && nz < -0.3 * hz) continue; // noordvlak (wereld −z = noord)
      Q.setFromUnitVectors(UP, V.set(nx, ny, nz)).multiply(QT.setFromAxisAngle(UP, a));
      put(A, BOX, '#2f4b78', M.compose(V.set(x - O[0] + nx * 0.06, h.y + 0.04, -(y - O[1]) + nz * 0.06), Q, S.set(1, 0.07, 1.65)));
    }
  }
  function kas(A, Lk, c, f) { // C3 B: melkglas Venlo-kas op de OSM-vorm, BAG-pand eronder verborgen
    const r = f.r, n = r.length / 2; if (n < 3) return;
    let cx = 0, cy = 0; for (let k = 0; k < n; k++) { cx += r[k * 2]; cy += r[k * 2 + 1]; } cx /= n; cy /= n;
    if (cx < c.x0 || cx >= c.x0 + km || cy < c.y0 || cy >= c.y0 + km) return; // één vak bouwt de hele kas
    const gy = H.heightAt(cx, cy), R = roofTris(c, f.bb, 0), h0 = hitRoof(R, cx, cy);
    const hh = h0 ? Math.min(7, Math.max(2.6, h0.y - gy - 1.2)) : 3.6, rH = 1.1;
    if (h0) { const seen = new Set(); for (const [x, y] of [[cx, cy], ...Array.from({ length: n }, (_, k) => [cx + (r[k * 2] - cx) * 0.7, cy + (r[k * 2 + 1] - cy) * 0.7])]) { const h = hitRoof(R, x, y); if (!h) continue; const b = pandOf(c, h.k); if (!seen.has(b)) { seen.add(b); hide(c, h.k); } } }
    let base = 1e9; for (let k = 0; k < n; k++) base = Math.min(base, H.heightAt(r[k * 2], r[k * 2 + 1])); base -= 0.4;
    const top = gy + hh, W = '#eef3f1', G = 0.35, w = (x, y, yy) => [x - O[0], yy, -(y - O[1])];
    let s2 = 0; for (let k = 0; k < n; k++) { const j = (k + 1) % n; s2 += r[k * 2] * r[j * 2 + 1] - r[j * 2] * r[k * 2 + 1]; }
    for (let k = 0; k < n; k++) { // wanden (normaal naar buiten) + spanten om de 3,2 m
      const j = (k + 1) % n, ax = r[k * 2], ay = r[k * 2 + 1], bx = r[j * 2], by = r[j * 2 + 1], len = Math.hypot(bx - ax, by - ay); if (len < 0.05) continue;
      const ox = (by - ay) / len * Math.sign(s2), oy = -(bx - ax) / len * Math.sign(s2), hint = [ox, 0, -oy];
      tri(A, w(ax, ay, base), w(bx, by, base), w(bx, by, top), hint, W, G); tri(A, w(ax, ay, base), w(bx, by, top), w(ax, ay, top), hint, W, G);
      for (let t = 0; t <= len; t += 3.2) { const x = ax + (bx - ax) * t / len + ox * 0.03, y = ay + (by - ay) * t / len + oy * 0.03; Lk.push(...w(x, y, H.heightAt(x, y)), ...w(x, y, top)); }
    }
    const pts = []; for (let k = 0; k < n; k++) pts.push(new THREE.Vector2(r[k * 2], r[k * 2 + 1]));
    for (const [a, b, d] of THREE.ShapeUtils.triangulateShape(pts, [])) tri(A, w(r[a * 2], r[a * 2 + 1], top), w(r[b * 2], r[b * 2 + 1], top), w(r[d * 2], r[d * 2 + 1], top), [0, 1, 0], W, G);
    const cu = Math.cos(f.a), su = Math.sin(f.a); let v0 = 1e12, v1 = -1e12, u0 = 1e12, u1 = -1e12; // zaagtand-nokken langs de lange as
    for (let k = 0; k < n; k++) { const u = r[k * 2] * cu + r[k * 2 + 1] * su, v = -r[k * 2] * su + r[k * 2 + 1] * cu; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    for (let v = v0 + 1.6; v < v1 - 1; v += 3.2) {
      let run = null; const flush = () => { if (run && run[1] - run[0] > 1) { const um = (run[0] + run[1]) / 2, x = um * cu - v * su, y = um * su + v * cu; put(A, PRISM, W, mtx(x - O[0], top, -(y - O[1]), f.a, run[1] - run[0], rH, 3.2), G); } run = null; };
      for (let u = u0; u <= u1; u += 0.5) { const x = u * cu - v * su, y = u * su + v * cu; if (pipIn(r, x, y, 1.5)) { if (!run) run = [u, u]; run[1] = u; } else flush(); }
      flush();
    }
  }
  function kruis(A, c, k) { // C4 B: stenen kruis op sokkel · mergel nis · mergel kapel met leien dak (BAG-pand eronder verborgen)
    const gy = H.heightAt(k.x, k.y) - 0.1, x = k.x - O[0], z = -(k.y - O[1]), st = '#b9b2a6', mg = '#e8d9a8', lei = '#4b5058';
    let s = (Math.floor(k.x * 13) ^ Math.floor(k.y * 7)) >>> 0; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    const th = k.a || rnd() * 6.28;
    if (k.k === 0) { const Om = mtx(x, gy, z, th).clone();
      put(A, BOX, '#a39c90', sub(Om, 0, 0, 0, 1.2, 0.6, 1.2)); put(A, BOX, st, sub(Om, 0, 0.6, 0, 0.45, 3.6, 0.45)); put(A, BOX, st, sub(Om, 0, 3.0, 0, 0.45, 0.45, 1.8)); return; }
    if (k.k === 1) { const Om = mtx(x, gy, z, th).clone();
      put(A, BOX, mg, sub(Om, 0, 0, 0, 0.9, 1.9, 0.9)); put(A, PRISM, lei, sub(Om, 0, 1.9, 0, 1.15, 0.55, 1.15)); put(A, BOX, '#3a3430', sub(Om, 0.44, 1.05, 0, 0.04, 0.6, 0.45)); return; }
    const sc = k.m2 > 0 ? Math.min(2.4, Math.max(1, Math.sqrt(k.m2 / 12))) : 1;
    if (k.m2 > 0) { const R = roofTris(c, [k.x, k.y, k.x, k.y], 1), h = hitRoof(R, k.x, k.y); if (h) hide(c, h.k); }
    const Om = mtx(x, gy, z, th, sc, sc, sc).clone(); // lange as = model-x
    put(A, BOX, mg, sub(Om, 0, 0, 0, 4, 2.6, 3)); put(A, PRISM, lei, sub(Om, 0, 2.6, 0, 4.6, 2.2, 3.6));
    put(A, BOX, '#5a4632', sub(Om, 2.0, 0, 0, 0.08, 1.7, 1)); put(A, BOX, '#2b2620', sub(Om, 1.7, 4.6, 0, 0.12, 0.9, 0.12)); put(A, BOX, '#2b2620', sub(Om, 1.7, 5.15, 0, 0.12, 0.12, 0.55));
  }

  // ---------- per vak ----------
  const VAK = new Map(); // sleutel → { c, gE (masten/zon), gS (zon op dak), gL (kassen), gK (kruisen) }
  H.landVak = VAK;
  let ydl = 0; const yDue = () => performance.now() > ydl, yGo = () => { ydl = performance.now() + 1.5; };
  function* buildG(c) {
    if (!D) return; const k0 = c.i + '_' + c.j, sl = IDX.get(k0); if (!sl || VAK.has(k0) || c._land) return; c._land = true; yGo();
    const AE = acc(), PE = [], AS = acc(), AL = acc(), PL = [], AK = acc();
    for (const t of sl.tw) { tower(AE, PE, t); if (yDue()) { yield; yGo(); } }
    let pend = false; const yld = () => { if (yDue()) pend = true; };
    for (const f of sl.sol) { solarField(AE, c, f, yld); if (pend || yDue()) { yield; yGo(); pend = false; } }
    for (const p of sl.pv) { pvRoof(AS, c, p); if (yDue()) { yield; yGo(); } }
    for (const f of sl.kas) { kas(AL, PL, c, f); if (yDue()) { yield; yGo(); } }
    for (const k of sl.kr) { kruis(AK, c, k); if (yDue()) { yield; yGo(); } }
    if (H.chunks && H.chunks.get(k0) !== c) return; // intussen ontladen
    mat();
    const v = { c, gE: new THREE.Group(), gS: new THREE.Group(), gL: new THREE.Group(), gK: new THREE.Group(), w: null };
    const add = (g, o) => { if (o) g.add(o); };
    add(v.gE, meshOf(AE)); add(v.gE, linesOf(PE, LL)); add(v.gS, meshOf(AS, false)); add(v.gL, meshOf(AL)); add(v.gL, linesOf(PL, LK)); add(v.gK, meshOf(AK));
    for (const g of [v.gE, v.gS, v.gL, v.gK]) if (g.children.length) H.scene.add(H.freeze ? H.freeze(g) : g);
    VAK.set(k0, v); vis(v); H.shadowDirty?.();
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) wires((c.i + di) + '_' + (c.j + dj));
  }

  // draden van vak k (segmenten met beginpunt hier), alleen als ook het eindvak er is (hoogte); bij laden/ontladen ook de buren opnieuw
  const WIRE = new Map();
  function wires(k) {
    const old = WIRE.get(k); if (old) { old.parent?.remove(old); old.geometry.dispose(); WIRE.delete(k); }
    const sl = IDX.get(k), c = H.chunks?.get(k); if (!F.mast || !sl?.seg.length || !c?.dem || !VAK.has(k)) return;
    const P = [], N = 14;
    for (const s of sl.seg) {
      if (!H.chunks.get(s.kb)?.dem) continue;
      const ha = H.heightAt(s.ax, s.ay) - 0.2, hb = H.heightAt(s.bx, s.by) - 0.2;
      for (const [L, y] of s.tips) {
        const sag = y > 30 && L === 0 ? s.sag * 0.6 : s.sag, ax = s.ax + s.pa[0] * L, ay = s.ay + s.pa[1] * L, bx = s.bx + s.pb[0] * L, by = s.by + s.pb[1] * L, hang = L === 0 ? 0 : 2;
        let px = ax - O[0], py = ha + y - hang, pz = -(ay - O[1]);
        for (let i = 1; i <= N; i++) { const t = i / N, x = ax + (bx - ax) * t - O[0], z = -(ay + (by - ay) * t - O[1]), yy = ha + (hb - ha) * t + y - hang - sag * 4 * t * (1 - t); P.push(px, py, pz, x, yy, z); px = x; py = yy; pz = z; }
      }
    }
    const m = linesOf(P, LW); if (!m) return; mat();
    H.scene.add(H.freeze ? H.freeze(m) : m); WIRE.set(k, m); m.visible = VAK.get(k).gE.visible;
  }

  // ---------- zichtbaarheid: iso, laag, afstand ----------
  const iso = () => (H.getMode ? H.getMode() === 'iso' : true);
  function vis(v) {
    const d = !H.treeDist ? H.chunkDist(v.c) * H.lens() : H.treeDist(H.chunkDist(v.c) * H.lens()), on = iso(), E = on && H.layerOn('energie'), Lo = on && H.layerOn('land');
    v.gE.visible = E && d < 6000; v.gS.visible = E && d < 2200; v.gL.visible = Lo && d < 6000; v.gK.visible = Lo && d < 2200;
    const w = WIRE.get(v.c.i + '_' + v.c.j); if (w) w.visible = v.gE.visible;
    const cast = d < 1100; for (const g of [v.gE, v.gL, v.gK]) for (const o of g.children) if (o.isMesh && o.castShadow !== cast) o.castShadow = cast;
  }
  const visAll = () => { for (const v of VAK.values()) vis(v); H.shadowDirty?.(); H.redraw?.(); };
  H.on('detail', visAll); H.on('lodpre', visAll); H.on('mode', visAll);
  H.on('layer', k => {
    if (k === 'land') for (const id of HID.keys()) H.hideBuilding(id, H.layerOn('land')); // kas/kapel uit → BAG-pand terug
    if (k === 'energie' || k === 'land') visAll();
  });
  H.on('unchunk', c => {
    const k0 = c.i + '_' + c.j; c._land = false; const v = VAK.get(k0);
    if (v) { VAK.delete(k0); for (const g of [v.gE, v.gS, v.gL, v.gK]) { g.parent?.remove(g); for (const o of g.children) o.geometry.dispose(); } }
    for (const [id, kk] of HID) if (kk === k0) HID.delete(id); // verbergen blijft in kern/oplichten.js (vak komt terug = zelfde model)
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) wires((c.i + di) + '_' + (c.j + dj));
    H.shadowDirty?.();
  });

  // ---------- start: data/land.js komt ná het eerste beeld (index.html H3Dw … 'land') ----------
  function start() {
    if (D || !window.H3D_DATA?.land) return; if (!H.areaInfo) { setTimeout(start, 200); return; }
    prep(); H.on('chunk', buildG);
    const todo = H.chunks ? [...H.chunks.values()].filter(c => c.dem && c.mesh) : []; let g = null, c = null;
    const tick = () => { // vakken die er al waren: in stukjes van ±4 ms per taak (niet alles in één beeld)
      const end = performance.now() + 4;
      while (performance.now() < end) {
        if (!g) { c = todo.shift(); if (!c) return; if (H.chunks.get(c.i + '_' + c.j) !== c) continue; g = buildG(c); }
        if (g.next().done) g = null;
      }
      setTimeout(tick, 16);
    };
    tick();
  }
  if (window.H3D_DATA?.land) start(); else addEventListener('h3d-land', start, { once: true });
})();
