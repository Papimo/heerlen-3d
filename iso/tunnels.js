// iso/tunnels.js — ronde 7 A (design/35_wegen.html, keuze 1b · 2c · 3a · 4b · 5a · 6a): tunnelmonden (mergel boog), ecoduct (zandloper),
// wegdek-details NL (pijlen, haaientanden/stopstreep, plateaus/drempels, fiets- en parkeerstroken), overwegen (wegdek + knipperpalen, geen bomen),
// graften (struikjes) + holle wegen (bomenrand op de kruin), volkstuinen (lappendeken van bedjes).
// Data: data/wegen.js (tools/build-ground.cjs --wegen); holle wegen uit c.vak.ground.line + terrein. Per km-vak, alleen dichtbij, één vak per keer.
// Vlaggen: ?notunnel ?noeco ?nowegdek ?nooverweg ?nograft ?novolkstuin · laag 'tunnels' = tunnelmonden + ecoducten.
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null; if (!H || !H.on) return;
  const no = n => new RegExp('[?&]no' + n + '\\b').test(location.search);
  const ON = { tun: !no('tunnel'), eco: !no('eco'), weg: !no('wegdek'), over: !no('overweg'), graft: !no('graft'), tuin: !no('volkstuin') };
  if (!Object.values(ON).some(Boolean)) return;
  const NEAR = 1400, R = Math.PI / 180;
  const C = { // design/35 palet
    asp: '#56595f', paint: '#fbfaf5', fiets: '#c06a5a', steen: '#9a9690', klinker: '#c9a08a', rail: '#2c2d30',
    mergel: '#e6d9b0', mergelD: '#cdbd8c', gat: '#2a2620', beton: '#cfcac0', betonD: '#a9a397', ecoTop: '#93c96a', zandpad: '#d8c39a', scherm: '#9a7b55',
    bos: '#4f9e4c', struik: '#5fa64f', struik2: '#6aa955', boom2: '#5c9a48', stam: '#6e5a48', red: '#c8352b', white: '#f4f1ea', zwart: '#222222', lamp: '#ff3a2a',
    soil: ['#8d6a4a', '#7a5b40', '#9a7652'], green: ['#5fa64f', '#7fbd58', '#4f9e4c', '#a3cf6c'], flower: ['#e8c23a', '#d8655a', '#c58ad8', '#f0f0e0'], graspad: '#b5d69a', tuinpad: '#d8c39a', haag: '#8fbf5e',
  };

  // ---------- materialen (vertexkleur + aSG = eigen licht, zoals iso/straat.js) ----------
  let MAT = null, FLAT = null, G = null;
  function mats() {
    if (MAT) return;
    const glow = L => { const vSG = L.T.varying(L.T.attribute('aSG', 'float')); return { color: F => F.em.assign(F.em.add(F.col.mul(vSG).mul(L.un(H.U.uNight).mul(2.2).add(0.5)))) }; };
    MAT = H.celify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'prop-wegen', glow);
    const f = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    FLAT = H.celify(f, 'prop-wegen-vlak', glow);
    const ni = g => { g = g.index ? g.toNonIndexed() : g; return g.attributes.position.array; };
    G = { box: ni(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0)), ico: ni(new THREE.IcosahedronGeometry(1, 0)) };
  }

  // ---------- verzamelaar: driehoeken met kleur + gloed → één mesh ----------
  const V = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), E = new THREE.Euler(), M = new THREE.Matrix4(), K = new THREE.Color();
  const acc = () => ({ p: [], c: [], g: [] });
  const mk = (X, Y, Z, th, sx = 1, sy = 1, sz = 1, rz = 0, rx = 0) => M.compose(V.set(X, Y, Z), Q.setFromEuler(E.set(rx, th, rz, 'YZX')), S.set(sx, sy, sz)); // th = rad (RD-hoek), lokaal +x = rijrichting, +z = rechts
  function put(A, arr, m, hex, glow = 0) { K.set(hex); for (let i = 0; i < arr.length; i += 3) { V.set(arr[i], arr[i + 1], arr[i + 2]).applyMatrix4(m); A.p.push(V.x, V.y, V.z); A.c.push(K.r, K.g, K.b); A.g.push(glow); } }
  function tri(A, a, b, c, hex, glow = 0) {
    if ((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]) < 0) [b, c] = [c, b]; // naar boven gericht
    K.set(hex); for (const p of [a, b, c]) { A.p.push(p[0], p[1], p[2]); A.c.push(K.r, K.g, K.b); A.g.push(glow); }
  }
  function toMesh(A, mat, cast) {
    if (!A.p.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(A.p), 3)); g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(A.c), 3)); g.setAttribute('aSG', new THREE.BufferAttribute(new Float32Array(A.g), 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    const m = new THREE.Mesh(g, mat); m.castShadow = cast; m.receiveShadow = true; return m;
  }

  // ---------- data per vak ----------
  let BY = null;
  const data = () => window.H3D_DATA?.wegen;
  function bucket(D) {
    const BY = new Map(), O = H.areaInfo.origin, km = H.areaInfo.km || 1000;
    const id = (x, y) => Math.floor((O[0] + x) / km) + '_' + Math.floor((O[1] + y) / km);
    const get = k => BY.get(k) || BY.set(k, { tun: [], eco: [], arw: [], tand: [], drem: [], over: [], stru: [], fiets: [], park: [], tuin: [] }).get(k);
    for (const [n, st] of [['tun', 5], ['eco', 5], ['arw', 4], ['tand', 5], ['drem', 5], ['over', 7], ['stru', 3]]) { const a = D[n] || []; for (let k = 0; k + st - 1 < a.length; k += st) get(id(a[k], a[k + 1]))[n].push(a.slice(k, k + st)); }
    for (const n of ['fiets', 'park']) for (const rec of D[n] || []) { // lijn in stukken per vak (segment → vak van het midden)
      const a = rec.at(-1), meta = rec.slice(0, -1); let cur = null, ck = null;
      for (let k = 0; k + 3 < a.length; k += 2) { const kk = id((a[k] + a[k + 2]) / 2, (a[k + 1] + a[k + 3]) / 2); if (kk !== ck) { cur = [a[k], a[k + 1]]; ck = kk; get(kk)[n].push({ meta, a: cur }); } cur.push(a[k + 2], a[k + 3]); }
    }
    for (const t of D.tuin || []) { const a = t[1]; let x = 0, y = 0; for (let k = 0; k < a.length; k += 2) { x += a[k]; y += a[k + 1]; } get(id(x / (a.length / 2), y / (a.length / 2))).tuin.push(t); }
    return BY;
  }

  // ---------- één vak ----------
  const done = new Map(), queue = [];
  function scan(c) {
    mats();
    const D = data(); BY ||= D ? bucket(D) : null;
    const b = BY?.get(c.i + '_' + c.j), O = H.areaInfo.origin, km = H.areaInfo.km || 1000;
    // hoogte op relatief RD-punt; buurvak niet geladen → binnen dit vak blijven
    const hAt = (x, y) => { const X = O[0] + x, Y = O[1] + y; if (H.chunks.get(Math.floor(X / km) + '_' + Math.floor(Y / km))?.dem) return H.heightAt(X, Y); return H.heightAt(Math.min(c.x0 + km - 0.01, Math.max(c.x0, X)), Math.min(c.y0 + km - 0.01, Math.max(c.y0, Y))); };
    const KW = acc(), D3 = acc(), FL = acc();
    // plat vlak in lokaal (u = langs th, v = rechts) op het terrein + lift
    const flat = (A, x, y, th, pts, hex, lift = 0.08, glow = 0) => {
      const co = Math.cos(th), si = Math.sin(th);
      const W = pts.map(([u, v]) => { const rx = x + u * co + v * si, ry = y + u * si - v * co; return [rx, hAt(rx, ry) + lift, -ry]; });
      const idx = pts.length === 3 ? [[0, 1, 2]] : pts.length === 4 ? [[0, 1, 2], [0, 2, 3]] : THREE.ShapeUtils.triangulateShape(pts.map(p => new THREE.Vector2(p[0], p[1])), []);
      for (const [i, j, k] of idx) tri(A, W[i], W[j], W[k], hex, glow);
    };
    const rect = (A, x, y, th, u0, u1, v0, v1, hex, lift) => flat(A, x, y, th, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], hex, lift);
    // band langs een lijn (v0..v1 rechts van de rijrichting), stukken ≤ 4 m die het terrein volgen; dash = [aan, uit]
    const band = (A, a, v0, v1, hex, lift, dash) => {
      for (let k = 0; k + 3 < a.length; k += 2) {
        const dx = a[k + 2] - a[k], dy = a[k + 3] - a[k + 1], L = Math.hypot(dx, dy); if (L < 0.3) continue;
        const th = Math.atan2(dy, dx), P = dash ? dash[0] + dash[1] : 0;
        for (let u = 0; u < L; u += dash ? P : 4) { const u1 = Math.min(L, u + (dash ? dash[0] : 4)); if (u1 - u > 0.1) rect(A, a[k], a[k + 1], th, u, u1, v0, v1, hex, lift); }
      }
    };
    const across = (A, a, step, v0, v1, w, hex, lift) => { // dwarsstreepjes om de step m (parkeervakken)
      let s = step / 2;
      for (let k = 0; k + 3 < a.length; k += 2) { const dx = a[k + 2] - a[k], dy = a[k + 3] - a[k + 1], L = Math.hypot(dx, dy), th = Math.atan2(dy, dx); for (; s < L; s += step) rect(A, a[k], a[k + 1], th, s - w / 2, s + w / 2, v0, v1, hex, lift); s -= L; }
    };
    const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)((c.i * 7919 + c.j * 104729) % 2147483646 + 1);
    const box = (A, x, y, th, u, v, ub, l, h, w, hex, glow = 0, rz = 0) => { const co = Math.cos(th), si = Math.sin(th), rx = x + u * co + v * si, ry = y + u * si - v * co; put(A, G.box, mk(rx, ub, -ry, th, l, h, w, rz), hex, glow); };
    const shrub = (A, x, y, s, hex) => put(A, G.ico, mk(x, hAt(x, y) + 0.5 * s - 0.2, -y, rnd() * 6, 0.8 * s, 0.6 * s, 0.8 * s, rnd() * 0.5), hex);
    const tree = (A, x, y, s, hex) => { const h = hAt(x, y); put(A, G.box, mk(x, h - 0.3, -y, rnd() * 3, 0.35 * s, 2.6 * s, 0.35 * s), C.stam); put(A, G.ico, mk(x, h + 3.4 * s, -y, rnd() * 6, 2.1 * s, 2.4 * s, 2.1 * s), hex); };

    if (b && ON.tun) for (const [x, y, d, wid, kind] of b.tun) { // 1b · mergel boog: voorkant met rondboog, kap, getrapte keerwanden langs de inrit
      const th = d * R, h0 = hAt(x, y), W = wid + (kind === 2 ? 1.5 : 3), r = W / 2 - 0.3, spring = kind === 2 ? 1.6 : 2.4, Ht = spring + r + 1.2;
      const sh = new THREE.Shape([new THREE.Vector2(-W / 2 - 1.6, 0), new THREE.Vector2(W / 2 + 1.6, 0), new THREE.Vector2(W / 2 + 1.6, Ht), new THREE.Vector2(-W / 2 - 1.6, Ht)]);
      const hole = new THREE.Path(); hole.moveTo(-r, 0); hole.lineTo(-r, spring); hole.absarc(0, spring, r, Math.PI, 0, true); hole.lineTo(r, 0); hole.lineTo(-r, 0); sh.holes.push(hole);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 1.6, bevelEnabled: false, curveSegments: 12 }).translate(0, 0, -1.6).rotateY(Math.PI / 2); // extrusie → lokaal −x (de berg in)
      put(KW, (geo.index ? geo.toNonIndexed() : geo).attributes.position.array, mk(x, h0 - 0.3, -y, th), C.mergel); geo.dispose();
      box(KW, x, y, th, -1.5, 0, h0 - 0.3, 0.2, spring + r + 0.3, 2 * r + 0.2, C.gat, 0.45); // donker gat (achter de boog)
      box(KW, x, y, th, -0.8, 0, h0 - 0.3 + Ht, 2, 0.5, W + 3.6, C.mergelD);
      for (const sd of [-1, 1]) for (let u = 1.25; u < 14; u += 2.5) {
        const hr = hAt(x + Math.cos(th) * u, y + Math.sin(th) * u), ho = hAt(x + Math.cos(th) * u + Math.sin(th) * sd * (W / 2 + 2.5), y + Math.sin(th) * u - Math.cos(th) * sd * (W / 2 + 2.5));
        const hh = Math.max(0.5, Math.round((ho - hr + 0.6) / 1.2) * 1.2); if (hh <= 0.6 && u > 5) break;
        box(KW, x, y, th, u, sd * (W / 2 + 0.5), hr - 0.3, 2.5, hh + 0.3, 1.1, C.mergel);
      }
    }
    if (b && ON.eco) for (const [x, y, d, len, span] of b.eco) { // 2c · zandloper: groen dek, breder aan de randen, wildschermen, struiken, zandpad
      const th = d * R, eW = Math.min(60, Math.max(20, len)), half = span / 2 - 9 + 2.5, co = Math.cos(th), si = Math.sin(th);
      const at = (u, v) => [x + u * co + v * si, y + u * si - v * co];
      const top = Math.max(hAt(...at(0, -span / 2)), hAt(...at(0, span / 2))), road = Math.min(hAt(x, y), hAt(...at(-eW / 2 - 12, 0)), hAt(...at(eW / 2 + 12, 0)), top - 4);
      const pts = [], N = 16; for (let k = 0; k <= N; k++) { const v = -span / 2 + span * k / N, t = Math.abs(v) / (span / 2); pts.push(new THREE.Vector2(-(eW / 2 + 9 * t * t), v)); }
      for (let k = N; k >= 0; k--) { const v = -span / 2 + span * k / N, t = Math.abs(v) / (span / 2); pts.push(new THREE.Vector2(eW / 2 + 9 * t * t, v)); }
      const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 1.4, bevelEnabled: false }).rotateX(-Math.PI / 2); // vorm-y → −z: symmetrisch
      put(KW, (geo.index ? geo.toNonIndexed() : geo).attributes.position.array, mk(x, top - 1.35, -y, th), C.ecoTop); geo.dispose();
      for (const s of [-1, 1]) { box(KW, x, y, th, 0, s * (half - 0.2), top - 2.6, eW + 2, 1.2, 0.5, C.beton); box(KW, x, y, th, 0, s * (half + 0.6), road, eW, top - 2.6 - road, 1.2, C.betonD); }
      box(KW, x, y, th, 0, 0, road, eW, top - 2.6 - road, 1.0, C.betonD);
      for (const s of [-1, 1]) {
        box(KW, x, y, th, s * (eW / 2 - 0.4), 0, top + 0.05, 0.15, 2.4, span - 6, C.scherm);
        for (let v = -span / 2 + 3; v < span / 2 - 3; v += 1.8) { const [px, py] = at(s * (eW / 2 - 2 - rnd() * 2), v), sc = 1 + rnd() * 0.6; put(KW, G.ico, mk(px, top + 0.05 + 0.5 * sc, -py, rnd() * 6, 0.8 * sc, 0.6 * sc, 0.8 * sc), rnd() > 0.5 ? C.bos : C.struik); }
      }
      box(KW, x, y, th, 0, 0, top + 0.05, 2, 0.06, span, C.zandpad);
      for (const s of [-1, 1]) for (let u = -45; u < 45; u += 2.6) if (Math.abs(u) > eW / 2 + 10) { const [px, py] = at(u, s * (half + 6 * 1.6 + 1.5)); shrub(KW, px, py, 0.9 + rnd() * 0.5, rnd() > 0.6 ? C.bos : C.struik2); }
    }
    if (b && ON.weg) {
      const ARROW = (L, w, hw, hl) => [[-L / 2, -w / 2], [L / 2 - hl, -w / 2], [L / 2 - hl, -hw / 2], [L / 2, 0], [L / 2 - hl, hw / 2], [L / 2 - hl, w / 2], [-L / 2, w / 2]];
      const rot = (pts, a, du) => pts.map(([u, v]) => [u * Math.cos(a) - v * Math.sin(a) + du, u * Math.sin(a) + v * Math.cos(a)]);
      const HEAD = ARROW(5, 0.3, 1.3, 1.7), SIDE = ARROW(2.6, 0.3, 1.3, 1.5).map(([u, v]) => [u + 1.3, v]);
      for (const [x, y, d, bits] of b.arw) { // 3a · pijlen per strook (5 m), rechtdoor = hele pijl, af = kop onder 45° op de steel
        const th = d * R;
        if (bits === 2) { flat(FL, x, y, th, HEAD, C.paint, 0.09); continue; }
        rect(FL, x, y, th, -2.5, 0.3, -0.15, 0.15, C.paint, 0.09);
        if (bits & 2) flat(FL, x, y, th, HEAD, C.paint, 0.09);
        if (bits & 4) flat(FL, x, y, th, rot(SIDE, Math.PI / 4, 0.3), C.paint, 0.09);
        if (bits & 1) flat(FL, x, y, th, rot(SIDE, -Math.PI / 4, 0.3), C.paint, 0.09);
      }
      for (const [x, y, d, w, kind] of b.tand) { // haaientanden: punt naar de naderende bestuurder (−u) · stopstreep
        const th = d * R;
        if (kind === 1) { rect(FL, x, y, th, -0.3, 0, -w / 2, w / 2, C.paint, 0.09); continue; }
        const n = Math.max(2, Math.round(w / 0.7)), hs = w / n;
        for (let k = 0; k < n; k++) { const v = -w / 2 + (k + 0.5) * hs; flat(FL, x, y, th, [[0, v - hs * 0.4], [0, v + hs * 0.4], [-0.9, v]], C.paint, 0.09); }
      }
      for (const [x, y, d, w, kind] of b.drem) { // plateau (klinkers, hellingen 1,5 m) · drempel (asfalt, 3 m) — kantelt mee met de straat
        const th = d * R, Lh = kind === 0 ? 5.5 : 1.5, co = Math.cos(th), si = Math.sin(th);
        const ha = hAt(x - co * Lh, y - si * Lh), hb = hAt(x + co * Lh, y + si * Lh), pitch = Math.atan2(hb - ha, 2 * Lh);
        const sh = new THREE.Shape(); if (kind === 0) { sh.moveTo(-5.5, 0); sh.lineTo(-4, 0.14); sh.lineTo(4, 0.14); sh.lineTo(5.5, 0); } else { sh.moveTo(-1.5, 0); for (let k = 1; k <= 10; k++) sh.lineTo(-1.5 + k * 0.3, Math.sin(k / 10 * Math.PI) * 0.1); }
        sh.lineTo(sh.currentPoint.x, 0);
        const geo = new THREE.ExtrudeGeometry(sh, { depth: w, bevelEnabled: false, curveSegments: 4 }).translate(0, 0, -w / 2);
        put(D3, (geo.index ? geo.toNonIndexed() : geo).attributes.position.array, mk(x, (ha + hb) / 2 + 0.03, -y, th, 1, 1, 1, pitch), kind === 0 ? C.klinker : C.asp); geo.dispose();
        const n = Math.max(3, Math.round(w / 1.7));
        for (const s of kind === 0 ? [-1, 1] : [-1]) for (let k = 0; k < n; k++) { const v = -w / 2 + (k + 0.5) * w / n, u0 = s * (kind === 0 ? 5.4 : 1.6), u1 = s * (kind === 0 ? 4.2 : 0.8); flat(FL, x, y, th, [[u0, v - 0.4], [u0, v + 0.4], [u1, v]], C.paint, kind === 0 ? 0.2 : 0.15); }
      }
      for (const { meta: [kind, sides, half], a } of b.fiets) for (const s of [-1, 1]) { // fietsstrook (rood + onderbroken streep) / suggestiestrook (rood)
        if (!(sides & (s < 0 ? 1 : 2))) continue; const bw = half > 4 ? 1.5 : 1.2;
        band(FL, a, s * (half - bw), s * half, C.fiets, 0.07);
        if (kind === 0) band(FL, a, s * (half - bw) - 0.06, s * (half - bw) + 0.06, C.paint, 0.085, [1, 1]);
      }
      for (const { meta: [sides, half, perp], a } of b.park) for (const s of [-1, 1]) { // parkeerstrook (steen) + vakstreepjes
        if (!(sides & (s < 0 ? 1 : 2))) continue; const bw = perp ? 5 : 2.2;
        band(FL, a, s * half, s * (half + bw), C.steen, 0.07); across(FL, a, perp ? 2.5 : 5.5, s * half, s * (half + bw), 0.12, C.paint, 0.085);
      }
    }
    if (b && ON.over) for (const [x0, y0, x1, y1, half, rd, light] of b.over) { // 4b · wegdek tussen de rails + knipperpaal met andreaskruis aan elke kant (geen bomen)
      const L = Math.hypot(x1 - x0, y1 - y0), th = L > 0.5 ? Math.atan2(y1 - y0, x1 - x0) : (rd + 90) * R;
      rect(FL, x0, y0, th, -2.4, L + 2.4, -half, half, C.asp, 0.1);
      const ang = Math.abs(Math.sin(rd * R - th)) || 1, len = Math.min(3 * half, half / Math.max(0.35, ang));
      for (const u of L > 0.5 ? [0, L] : [0]) { const px = x0 + Math.cos(th) * u, py = y0 + Math.sin(th) * u; for (const o of [-0.72, 0.72]) rect(FL, px, py, rd * R, -len, len, o - 0.05, o + 0.05, C.rail, 0.12); }
      rect(FL, x0, y0, th, -4.9, -4.6, 0, half, C.paint, 0.09); rect(FL, x0, y0, th, L + 4.6, L + 4.9, -half, 0, C.paint, 0.09);
      if (!light) continue;
      for (const [u, v, f] of [[-4.2, half + 0.9, th + Math.PI], [L + 4.2, -half - 0.9, th]]) {
        const co = Math.cos(th), si = Math.sin(th), px = x0 + u * co + v * si, py = y0 + u * si - v * co, h = hAt(px, py);
        for (let k = 0; k < 6; k++) put(D3, G.box, mk(px, h + k * 0.5, -py, f, 0.16, 0.5, 0.16), k % 2 ? C.red : C.white);
        const fx = Math.cos(f) * 0.12, fy = Math.sin(f) * 0.12; // voorkant (lokaal +x van de paal = naar de weggebruiker)
        for (const s of [-1, 1]) { put(D3, G.box, mk(px + fx, h + 3.39, -(py + fy), f, 0.05, 0.22, 1.5, 0, s * Math.PI / 5), C.white); put(D3, G.box, mk(px + fx * 1.1, h + 3.45, -(py + fy * 1.1), f, 0.06, 0.09, 1.42, 0, s * Math.PI / 5), C.red); }
        put(D3, G.box, mk(px + fx, h + 2.37, -(py + fy), f, 0.08, 0.36, 0.9), C.zwart);
        for (const s of [-1, 1]) { const lx = px + fx * 1.6 - Math.sin(f) * s * 0.25, ly = py + fy * 1.6 + Math.cos(f) * s * 0.25; put(D3, G.box, mk(lx, h + 2.45, -ly, f, 0.1, 0.24, 0.24), C.lamp, s > 0 ? 0.9 : 0.25); }
      }
    }
    if (ON.graft) {
      if (b) for (const [x, y, s] of b.stru) shrub(D3, x, y, s / 10, rnd() > 0.5 ? C.struik : C.bos); // 5a · struikjes op de graft (grasband = BRP-klasse graft in iso/ground.js)
      // holle wegen: zandweg/pad ≥ 1,5 m (echt, dus /EXAG) onder beide kanten op 7 m, ≥ 20 m lang → bomen op de kruin
      const g = c.vak?.ground, q = g?.q || 0.5, ex = H.EXAG || 1; let nT = 0;
      for (const l of g?.line || []) {
        if (!/^(zand|pad)$/.test(l[0]) || l[2]) continue;
        const d = l[3], a = []; let px = 0, py = 0; for (let k = 0; k < d.length; k += 2) { px += d[k]; py += d[k + 1]; a.push(px * q, py * q); }
        let run = [];
        const flush = () => { if (run.length >= 4) for (const [rx, ry, th] of run) if (rnd() < 0.62) for (const s of [-1, 1]) { const o = 6.5 + rnd(); if (nT++ < 700) tree(D3, rx + Math.sin(th) * s * o, ry - Math.cos(th) * s * o, 0.85 + rnd() * 0.2, rnd() > 0.5 ? C.bos : C.boom2); } run = []; };
        for (let k = 0; k + 3 < a.length; k += 2) {
          const dx = a[k + 2] - a[k], dy = a[k + 3] - a[k + 1], L = Math.hypot(dx, dy), th = Math.atan2(dy, dx), nx = Math.sin(th), ny = -Math.cos(th);
          for (let u = 0; u < L; u += 5) {
            const x = a[k] + dx * u / L, y = a[k + 1] + dy * u / L, X = O[0] + x, Y = O[1] + y;
            if (X < c.x0 || X >= c.x0 + km || Y < c.y0 || Y >= c.y0 + km) { flush(); continue; }
            const h = hAt(x, y), deep = (hAt(x + nx * 7, y + ny * 7) - h) / ex >= 1.5 && (hAt(x - nx * 7, y - ny * 7) - h) / ex >= 1.5;
            if (deep) run.push([x, y, th]); else flush();
          }
        }
        flush();
      }
    }
    if (b && ON.tuin) for (const [ang, ring] of b.tuin) { // 6a · lappendeken: percelen 10 × 21 m langs hoofdpaden, bedjes 1,2–3,4 m
      const th = ang * R, co = Math.cos(th), si = Math.sin(th), n = ring.length / 2; let cx = 0, cy = 0; for (let k = 0; k < ring.length; k += 2) { cx += ring[k]; cy += ring[k + 1]; } cx /= n; cy /= n;
      const U = [], VV = []; for (let k = 0; k < ring.length; k += 2) { const dx = ring[k] - cx, dy = ring[k + 1] - cy; U.push(dx * co + dy * si); VV.push(dx * si - dy * co); } // v = rechts
      const inP = (u, v) => { let ins = false; for (let i = 0, j = n - 1; i < n; j = i++) if ((VV[i] > v) !== (VV[j] > v) && u < (U[j] - U[i]) * (v - VV[i]) / (VV[j] - VV[i]) + U[i]) ins = !ins; return ins; };
      const inR = (u0, u1, v0, v1) => inP(u0, v0) && inP(u1, v0) && inP(u1, v1) && inP(u0, v1);
      const u0 = Math.min(...U), u1 = Math.max(...U), v0 = Math.min(...VV), v1 = Math.max(...VV);
      for (let vp = v0 + 22.2; vp - 22.2 < v1; vp += 44.4) {
        for (let u = u0; u < u1; u += 10.5) {
          const pathIn = inR(u, u + 10.5, vp - 1.2, vp + 1.2); let any = false;
          for (const zs of [-1, 1]) {
            const z0 = zs < 0 ? vp - 22.2 : vp + 1.2, z1 = z0 + 21; if (!inR(u, u + 10.5, z0, z1)) continue; any = true;
            rect(FL, cx, cy, th, u + 9.9, u + 10.5, z0, z1, C.graspad, 0.06);
            for (let p = z0 + 0.4; p < z1 - 1;) {
              const q2 = Math.min(z1 - 0.4, p + 1.2 + rnd() * 2.2), kd = rnd();
              const col = kd < 0.35 ? C.soil[Math.floor(rnd() * 3)] : kd < 0.85 ? C.green[Math.floor(rnd() * 4)] : C.flower[Math.floor(rnd() * 4)];
              rect(FL, cx, cy, th, u + 0.5, u + 9.4, p, q2, col, 0.07); p = q2 + 0.45;
            }
            if (rnd() > 0.4) { const uu = u + 2 + rnd() * 6, vv = zs < 0 ? z0 + 1 : z1 - 1; shrub(D3, cx + uu * co + vv * si, cy + uu * si - vv * co, 0.6, C.haag); }
          }
          if (any && pathIn) rect(FL, cx, cy, th, u, u + 10.5, vp - 1.2, vp + 1.2, C.tuinpad, 0.06);
        }
      }
    }
    const grp = new THREE.Group(); grp.name = 'wegen ' + c.i + '_' + c.j;
    const kw = toMesh(KW, MAT, true), d3 = toMesh(D3, MAT, true), fl = toMesh(FL, FLAT, false);
    if (kw) { kw.name = 'wegen-kunstwerk'; kw.visible = H.layerOn ? H.layerOn('tunnels') : true; grp.add(kw); }
    if (d3) { d3.name = 'wegen-3d'; grp.add(d3); }
    if (fl) { fl.name = 'wegen-wegdek'; grp.add(fl); }
    if (!grp.children.length) { done.set(c, null); return; }
    H.scene.add(H.freeze ? H.freeze(grp) : grp); done.set(c, grp); vis(c);
  }
  const near = c => H.treeDist ? H.treeDist(H.chunkDist(c) * H.lens()) < NEAR : true;
  const vis = c => { const g = done.get(c); if (g) H.riseVis(g, H.getMode?.() === 'iso' && near(c), 1); };
  const gone = new WeakSet(), dispose = g => g.traverse(o => o.isMesh && o.geometry.dispose()); // materialen gedeeld
  let busy = false;
  function pump() {
    if (busy || !data()) return; const i = queue.findIndex(near); if (i < 0) return;
    busy = true; const c = queue.splice(i, 1)[0];
    setTimeout(() => { try { if (!gone.has(c) && !done.has(c)) scan(c); } catch (e) { console.warn('wegen', e); done.set(c, null); } busy = false; H.shadowDirty?.(); pump(); }, 30);
  }
  H.on('chunk', c => { gone.delete(c); if (!done.has(c) && !queue.includes(c)) queue.push(c); pump(); });
  H.on('unchunk', c => { gone.add(c); const qi = queue.indexOf(c); if (qi >= 0) queue.splice(qi, 1); const g = done.get(c); done.delete(c); if (g) { g.parent?.remove(g); dispose(g); } H.shadowDirty?.(); });
  H.on('detail', () => { for (const c of done.keys()) vis(c); pump(); });
  H.on('lodpre', () => { for (const c of done.keys()) vis(c); });
  H.on('layer', (k, on) => { if (k !== 'tunnels') return; for (const g of done.values()) g?.children.forEach(m => { if (m.name === 'wegen-kunstwerk') m.visible = on; }); H.shadowDirty?.(); H.redraw?.(); });
  window.addEventListener('h3d-wegen', () => { BY = null; pump(); }); // data/wegen.js komt na het eerste beeld (H3Dw)
  let tries = 0; const wait = () => { if (data()) pump(); else if (tries++ < 90) setTimeout(wait, 2000); }; wait(); // zonder wacht-sleutel geen event
  for (const c of H.chunks?.values?.() || []) if (c.dem) queue.push(c);
  pump();
})();
