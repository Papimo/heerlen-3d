// iso/spoor.js — ronde 7 B (design/36_ov-mijn.html keuze: bovenleiding D enkele masten · perronkap A platte luifel · station B: bord + klok bij elk station;
// het eigen model van station Valkenburg staat in iso/models.js). Data: data/spoor.js (tools/build-spoor.cjs; m RD t.o.v. area.origin, noord +y, scène z = −y).
// Per km-vak gebouwd op 'chunk' (generator in stukjes ≤1,5 ms, kern/vakken.js chunkPump), weg op 'unchunk'. Eén samengevoegde mesh + één LineSegments (draden) per vak.
// Draden worden op de km-grens geknipt → elk stukje hoort bij precies één vak (geen wachten op buren). Bruggen: hoogte lineair tussen de landhoofden.
// Laag 'spoor' (kern/lagen.js), alleen iso. Vlaggen: ?nobovenleiding (masten + draden) · ?nokap (perrons, kappen, borden/klokken).
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null; if (!H || !H.on) return;
  const QS = new URLSearchParams(location.search), FL = { bov: !QS.has('nobovenleiding'), kap: !QS.has('nokap') };
  if (!FL.bov && !FL.kap) return;
  const C = { beton: '#cbc6ba', betonD: '#a9a397', staal: '#7e8990', staalD: '#5b646b', perron: '#d9d3c7', kapA: '#5e6c79', kapR: '#eef0ee', kolom: '#8a949c',
    nsGeel: '#f5c400', nsBlauw: '#163f8c', klok: '#f7f5ef' };

  // ---------- materiaal (zoals iso/models.js MODEL: vertexkleur + cel, aGlow gloeit 's avonds) ----------
  let MAT = null, WIRE = null;
  function mats() {
    if (MAT) return;
    MAT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    H.celify(MAT, 'spoor', L => { const vG = L.T.varying(L.T.attribute('aGlow', 'float'));
      return { post: F => F.s.assign(L.T.mix(F.s, L.T.vec3(1.0, 0.78, 0.46), vG.mul(L.un(H.U.uNight)).mul(0.85))) }; });
    WIRE = new THREE.LineBasicMaterial({ color: '#2f2a26' });
  }

  // ---------- bouwstenen (design/36 part/rod/merge) ----------
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0);
  function part(g, c, o = {}) {
    if (g.index) g = g.toNonIndexed();
    const q = o.q || new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r || [0, 0, 0])));
    g.applyMatrix4(new THREE.Matrix4().compose(V3(...(o.p || [0, 0, 0])), q, V3(1, 1, 1)));
    return { g, c: new THREE.Color(c), glow: o.glow || 0 };
  }
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  function rod(a, b, r, c, s = 4) {
    const A = V3(...a), B = V3(...b), d = B.clone().sub(A), L = d.length() || 0.01;
    return part(new THREE.CylinderGeometry(r, r, L, s), c, { p: A.add(B).multiplyScalar(0.5).toArray(), q: new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()) });
  }
  function merge(parts) {
    const n = parts.reduce((t, p) => t + p.g.attributes.position.count, 0);
    const P = new Float32Array(n * 3), Cc = new Float32Array(n * 3), G = new Float32Array(n);
    let o = 0;
    for (const p of parts) {
      const a = p.g.attributes.position.array, m = a.length / 3; P.set(a, o * 3);
      for (let k = 0; k < m; k++) { Cc[(o + k) * 3] = p.c.r; Cc[(o + k) * 3 + 1] = p.c.g; Cc[(o + k) * 3 + 2] = p.c.b; G[o + k] = p.glow; }
      o += m; p.g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(Cc, 3)); g.setAttribute('aGlow', new THREE.BufferAttribute(G, 1));
    g.computeBoundingSphere(); return g;
  }
  const qY = a => new THREE.Quaternion().setFromAxisAngle(UP, a);

  // ---------- data → per vak ----------
  let D = null, O = [0, 0], km = 1000;
  const IDX = new Map(); // vaksleutel → { m: masten, w: draadstukjes [ax,ay,bx,by,sa,sb,lijn,…], p: perrons, s: stations }
  const keyOf = (x, y) => Math.floor((x + O[0]) / km) + '_' + Math.floor((y + O[1]) / km); // x, y t.o.v. origin
  const slot = k => IDX.get(k) || IDX.set(k, { m: [], w: [], p: [], s: [] }).get(k);
  const LINES = []; // per lijn: { f, br, len, ends: [hA, hB] | null }
  function rectOf(ring) { // kleinste rechthoek via hoofdas (PCA): midden, hoek, lengte, breedte (design/36)
    const P = []; for (let k = 0; k < ring.length; k += 2) P.push([ring[k], ring[k + 1]]);
    if (P.length > 2 && P[0][0] === P.at(-1)[0] && P[0][1] === P.at(-1)[1]) P.pop();
    const cx = P.reduce((s, q) => s + q[0], 0) / P.length, cy = P.reduce((s, q) => s + q[1], 0) / P.length;
    let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of P) { sxx += (x - cx) ** 2; syy += (y - cy) ** 2; sxy += (x - cx) * (y - cy); }
    const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy), cs = Math.cos(ang), sn = Math.sin(ang);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const [x, y] of P) { const u = (x - cx) * cs + (y - cy) * sn, v = -(x - cx) * sn + (y - cy) * cs; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
    return { cx: cx + uc * cs - vc * sn, cy: cy + uc * sn + vc * cs, ang, L: u1 - u0, Wd: Math.min(v1 - v0, 14) };
  }
  function prep() {
    D = window.H3D_DATA.spoor; O = H.areaInfo.origin; km = H.areaInfo.km;
    D.lines.forEach(([f, br], li) => {
      let s = 0;
      for (let k = 2; k < f.length; k += 2) {
        const ax = f[k - 2], ay = f[k - 1], bx = f[k], by = f[k + 1], L = Math.hypot(bx - ax, by - ay); if (L < 0.01) continue;
        const ts = [0, 1], n = Math.ceil(L / 6);
        for (let i = 1; i < n; i++) ts.push(i / n);
        for (const [a, b, o] of [[ax, bx, O[0]], [ay, by, O[1]]]) { // km-grenzen
          const A = (a + o) / km, B = (b + o) / km; if (A === B) continue;
          for (let g = Math.ceil(Math.min(A, B)); g <= Math.floor(Math.max(A, B)); g++) { const t = (g - A) / (B - A); if (t > 0 && t < 1) ts.push(t); }
        }
        ts.sort((p, q) => p - q);
        for (let i = 1; i < ts.length; i++) {
          const t0 = ts[i - 1], t1 = ts[i]; if (t1 - t0 < 1e-6) continue;
          const x0 = ax + (bx - ax) * t0, y0 = ay + (by - ay) * t0, x1 = ax + (bx - ax) * t1, y1 = ay + (by - ay) * t1;
          slot(keyOf((x0 + x1) / 2, (y0 + y1) / 2)).w.push(x0, y0, x1, y1, s + L * t0, s + L * t1, li);
        }
        s += L;
      }
      LINES[li] = { f, br, len: s, ends: null };
    });
    for (const m of D.masts) slot(keyOf(m[0], m[1])).m.push(m);
    for (const p of D.platforms) { const r = rectOf(p[0]); if (r.L >= 8) slot(keyOf(r.cx, r.cy)).p.push([r, p[1]]); }
    for (const s of D.stations) slot(keyOf(s[1] + 6, s[2] - 12)).s.push(s);
  }

  // ---------- hoogte ----------
  const hasDem = (x, y) => !!H.chunks?.get(keyOf(x, y))?.dem;
  const gH = (x, y) => H.heightAt(x + O[0], y + O[1]);
  function inward(x, y, mx, my) { const d = Math.hypot(mx - x, my - y) || 1, e = Math.min(0.05, d / 2); return [x + (mx - x) / d * e, y + (my - y) / d * e]; } // net binnen het eigen vak
  function brEnds(li) { // brug: landhoofden (begin/eind van de lijn); onbekend vak → andere kant
    const Ln = LINES[li]; if (Ln.ends) return Ln.ends;
    const f = Ln.f, a = [f[0], f[1]], b = [f[f.length - 2], f[f.length - 1]], ka = hasDem(...a), kb = hasDem(...b);
    const ha = ka ? gH(...a) : null, hb = kb ? gH(...b) : null, e = [ha ?? hb, hb ?? ha];
    if (ka && kb) Ln.ends = e; // pas vastleggen als beide bekend
    return e;
  }
  function lineH(li, s, x, y) { // hoogte van het spoor op afstand s langs lijn li
    const Ln = LINES[li]; if (!Ln.br) return gH(x, y);
    const [ha, hb] = brEnds(li); if (ha == null) return gH(x, y) + 6;
    return ha + (hb - ha) * Math.min(1, Math.max(0, s / (Ln.len || 1)));
  }
  function mastBase(x, y) { // mast op een brug: hoogte van de dichtstbijzijnde bruglijn
    let best = null, bd = 30;
    LINES.forEach((Ln, li) => {
      if (!Ln.br) return; const f = Ln.f; let s = 0;
      for (let k = 2; k < f.length; k += 2) {
        const ax = f[k - 2], ay = f[k - 1], dx = f[k] - ax, dy = f[k + 1] - ay, l2 = dx * dx + dy * dy || 1, l = Math.sqrt(l2);
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)), d = Math.hypot(ax + dx * t - x, ay + dy * t - y);
        if (d < bd) { bd = d; best = [li, s + l * t]; }
        s += l;
      }
    });
    return best ? lineH(best[0], best[1], x, y) : null;
  }

  // ---------- 1 · bovenleiding D: middenmast + twee armen (dubbelspoor), mast + arm (enkel), juk bij > 2 sporen ----------
  function mast(p, [x, y, ang, t0, t1, n, br]) {
    const nx = Math.cos(ang * Math.PI / 180), ny = Math.sin(ang * Math.PI / 180), bh = br ? mastBase(x, y) : null;
    const at = (t, up) => { const px = x + nx * t, py = y + ny * t; return [px, (bh ?? gH(px, py)) + up, -py]; };
    const T = n > 1 ? Array.from({ length: n }, (_, k) => t0 + (t1 - t0) * k / (n - 1)) : [0];
    if (n > 2) { // beton + stalen juk
      const L = t0 - 3, R = t1 + 3;
      for (const e of [L, R]) p.push(rod(at(e, 0), at(e, 8.2), 0.24, C.beton), rod(at(e, 8.2), at(e, 8.5), 0.18, C.betonD));
      p.push(rod(at(L, 7.7), at(R, 7.7), 0.2, C.staal), rod(at(L, 7.2), at(R, 7.2), 0.08, C.staalD));
      for (const t of T) p.push(rod(at(t, 7.2), at(t, 6.0), 0.05, C.staalD));
    } else if (n === 2) {
      const mc = (t0 + t1) / 2; p.push(rod(at(mc, 0), at(mc, 7.4), 0.2, C.staal, 6));
      for (const t of T) p.push(rod(at(mc, 6.6), at(t + Math.sign(t - mc) * 0.4, 6.6), 0.06, C.staalD), rod(at(mc, 7.3), at(t, 6.6), 0.04, C.staalD));
    } else p.push(rod(at(3.0, 0), at(3.0, 7.4), 0.2, C.staal, 6), rod(at(3.0, 6.6), at(-0.4, 6.6), 0.06, C.staalD), rod(at(3.0, 7.3), at(0, 6.6), 0.04, C.staalD));
  }
  function wires(w, P) { // rijdraad 5,6 m + draagkabel 6,9 m met doorhang 0,7 (masten om de 60 m, eerste op 30 m)
    for (let k = 0; k < w.length; k += 7) {
      const [ax, ay, bx, by, sa, sb, li] = w.slice(k, k + 7), mx = (ax + bx) / 2, my = (ay + by) / 2;
      const a = inward(ax, ay, mx, my), b = inward(bx, by, mx, my), ha = lineH(li, sa, ...a), hb = lineH(li, sb, ...b);
      const sag = s => 6.9 - 0.7 * Math.sin(Math.PI * ((((s - 30) % 60) + 60) % 60) / 60);
      P.push(ax, ha + 5.6, -ay, bx, hb + 5.6, -by, ax, ha + sag(sa), -ay, bx, hb + sag(sb), -by);
    }
  }

  // ---------- 2 · perron + platte luifel A (kap 1 = 70 %, kap 2 = 45 %, 0 = geen) ----------
  function perron(p, [r, kap]) {
    const y0 = gH(r.cx, r.cy) + 0.1, top = y0 + 0.76, q = qY(r.ang);
    const L2W = (u, v, y) => [r.cx + u * Math.cos(r.ang) - v * Math.sin(r.ang), y, -(r.cy + u * Math.sin(r.ang) + v * Math.cos(r.ang))];
    p.push(part(box(r.L, 0.76, r.Wd), C.perron, { p: [r.cx, y0, -r.cy], q }));
    if (!kap) return;
    const Lc = r.L * (kap === 1 ? 0.7 : 0.45), W = Math.max(3, r.Wd - 0.6);
    p.push(part(box(Lc, 0.32, W), C.kapA, { p: L2W(0, 0, top + 3.5), q }), part(box(Lc + 0.2, 0.12, W + 0.2), C.kapR, { p: L2W(0, 0, top + 3.82), q }));
    for (let u = -Lc / 2 + 4; u <= Lc / 2 - 3; u += 10) p.push(rod(L2W(u, 0, top), L2W(u, 0, top + 3.5), 0.14, C.kolom, 6));
  }
  // ---------- 3 · stationsbord (geel/blauw) + perronklok ----------
  function bord(p, [, sx, sy]) {
    const x = sx + 6, y = sy - 12, W3 = (x, y, up) => [x, gH(x, y) + up, -y];
    p.push(rod(W3(x, y, 0), W3(x, y, 4.2), 0.08, C.staalD), part(box(0.25, 1.0, 2.6), C.nsGeel, { p: W3(x, y, 3.4) }), part(box(0.28, 0.3, 2.62), C.nsBlauw, { p: W3(x, y, 4.15) }),
      rod(W3(x + 5, y, 0), W3(x + 5, y, 3.6), 0.07, C.staalD), part(new THREE.CylinderGeometry(0.45, 0.45, 0.16, 14).rotateZ(Math.PI / 2), C.klok, { p: W3(x + 5, y, 3.9), glow: 0.5 }));
  }

  // ---------- per vak ----------
  const VAK = new Map(); // sleutel → { c, g }
  let ydl = 0; const yDue = () => performance.now() > ydl, yGo = () => { ydl = performance.now() + 1.5; };
  function* build(c) {
    if (!D || !c.dem) return; const k0 = c.i + '_' + c.j, sl = IDX.get(k0); if (!sl || VAK.has(k0) || c._spoor) return; c._spoor = true; yGo();
    const p = [], P = [];
    if (FL.bov) {
      for (const m of sl.m) { mast(p, m); if (yDue()) { yield; yGo(); } }
      wires(sl.w, P); if (yDue()) { yield; yGo(); }
    }
    if (FL.kap) {
      for (const q of sl.p) { perron(p, q); if (yDue()) { yield; yGo(); } }
      for (const s of sl.s) bord(p, s);
    }
    if (H.chunks && H.chunks.get(k0) !== c) { for (const q of p) q.g.dispose(); return; } // intussen ontladen
    mats();
    const g = new THREE.Group(); g.name = 'spoor ' + k0;
    if (p.length) { const m = new THREE.Mesh(merge(p), MAT); m.castShadow = m.receiveShadow = true; g.add(m); }
    if (P.length) { const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); lg.computeBoundingSphere(); const l = new THREE.LineSegments(lg, WIRE); l.userData.noNrm = true; g.add(l); }
    if (!g.children.length) return;
    H.scene.add(H.freeze ? H.freeze(g) : g);
    const v = { c, g }; VAK.set(k0, v); vis(v); H.shadowDirty?.();
  }

  // ---------- zichtbaarheid: iso, laag 'spoor', afstand ----------
  const iso = () => (H.getMode ? H.getMode() === 'iso' : true);
  function vis(v) {
    const d = H.chunkDist ? H.chunkDist(v.c) * (H.lens ? H.lens() : 1) : 0, on = iso() && H.layerOn('spoor') && d < 4500;
    v.g.visible = on;
    for (const o of v.g.children) if (o.isLineSegments) o.visible = d < 2500; else if (o.isMesh) o.castShadow = d < 1100;
  }
  const visAll = () => { for (const v of VAK.values()) vis(v); H.shadowDirty?.(); H.redraw?.(); };
  H.on('detail', visAll); H.on('lodpre', visAll); H.on('mode', visAll);
  H.on('layer', k => { if (k === 'spoor') visAll(); });
  H.on('unchunk', c => {
    const k0 = c.i + '_' + c.j; c._spoor = false; const v = VAK.get(k0); if (!v) return;
    VAK.delete(k0); v.g.parent?.remove(v.g); for (const o of v.g.children) o.geometry.dispose(); H.shadowDirty?.();
  });

  // ---------- start: data/spoor.js (index.html H3Dw; ontbreekt die regel nog → zelf laden) ----------
  let started = false, asked = false;
  function start() {
    if (started) return;
    if (!window.H3D_DATA?.spoor) {
      if (!asked && !window.H3D_WAIT?.has('spoor') && document.readyState !== 'loading') { /* index.html laadt hem al (H3Dw) → wachten op h3d-spoor */ asked = true; const s = document.createElement('script'); s.src = 'data/spoor.js'; s.onload = () => { s.remove(); start(); dispatchEvent(new Event('h3d-spoor')); }; /* iso/models.js (station Valkenburg) luistert mee */ s.onerror = () => s.remove(); document.head.appendChild(s); }
      return;
    }
    if (!H.areaInfo || !H.chunks) { setTimeout(start, 200); return; }
    started = true; prep(); H.on('chunk', build);
    const todo = [...H.chunks.values()].filter(c => c.dem && c.mesh); let g = null, c = null;
    const tick = () => { // vakken die er al waren: ±4 ms per beeld
      const end = performance.now() + 4;
      while (performance.now() < end) {
        if (!g) { c = todo.shift(); if (!c) return; if (H.chunks.get(c.i + '_' + c.j) !== c) continue; g = build(c); }
        if (g.next().done) g = null;
      }
      setTimeout(tick, 16);
    };
    tick();
  }
  H.on('terrain', start); H.on('loaded', start); addEventListener('h3d-spoor', start); start();
})();
