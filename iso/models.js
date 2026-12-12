// iso/models.js — G eigen modellen (keuze design/8_modellen.html: Maquette · 1,3× hoger · bok + machinegebouw · glazen kap).
// Glaspaleis, Pancratiuskerk en thermen-overkapping vervangen hun BAG-pand (op de BAG-plattegrond geplaatst); schachtbok op Oranje-Nassau I (ronde 7 B; ?noschacht = oude verzonnen plek). Ronde 7 B onderaan: mijnmonumenten, terrils, Snowworld, station Valkenburg.
// Modellen staan gewoon in de scène (schaduw, omlijning, A2-bakken); de schachtwielen draaien op de bewegende laag (H.addDynamic, 'post').
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null; if (!H || !H.on) return;
  const BAG = { glas: '917100000047751', kerk: '917100000050176', therm: '917100000047163' };
  const SPOT_S = [196591, 321880], SHAFT_ANG = 30 * Math.PI / 180, POP = 1.3; // schoor wijst naar het noordoosten; alles 1,3× hoger
  const P = { stone: '#e2cd98', stoneD: '#cdb47e', roof: '#6c7782', spire: '#56616b', win: '#3b3f4a', glass: '#8fb9c2', slab: '#f3efe6', frame: '#e6e2da', steel: '#a34a35', steelD: '#7c382a', brick: '#a8573b', brickR: '#5d6873', ruin: '#cfa47c', ruinTop: '#e8d8b8', floor: '#ddd0b2', pool: '#9eb3ae', sand: '#e9dfc6', clock: '#f4efe2' };
  const WHEEL_SPEED = 0.9, WHEEL_HALF = 600; // rad/s; wielen alleen draaien als ingezoomd (zichtbare halve hoogte < 600 m)

  // ---------- materialen: vertexkleur + cel; aGlow gloeit 's avonds (ramen/glas) ----------
  let MODEL, GLASS;
  function mats() {
    MODEL = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    H.celify(MODEL, 'model', L => { const vG = L.T.varying(L.T.attribute('aGlow', 'float')); // 's avonds opgloeien
      return { post: F => F.s.assign(L.T.mix(F.s, L.T.vec3(1.0, 0.78, 0.46), vG.mul(L.un(H.U.uNight)).mul(0.85))) }; });
    GLASS = new THREE.MeshLambertMaterial({ color: '#cfe6ea', transparent: true, opacity: 0.3, depthWrite: false, side: THREE.DoubleSide });
    { const L = H.gpuLib(); L.plain(GLASS, s => s.assign(L.T.mix(s, L.T.vec4(1.0, 0.8, 0.5, 0.35), L.un(H.U.uNight).mul(0.7)))); } // 's avonds oplichten
  }

  // ---------- bouwstenen (lokaal: x = oost, z = −noord; veelhoeken in (e, n)) ----------
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z), UP = V3(0, 1, 0);
  function part(g, c, o = {}) {
    if (g.index) g = g.toNonIndexed();
    const q = o.q || new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r || [0, 0, 0])));
    g.applyMatrix4(new THREE.Matrix4().compose(V3(...(o.p || [0, 0, 0])), q, V3(1, 1, 1)));
    return { g, c: new THREE.Color(c), glow: o.glow || 0 };
  }
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0);
  const cyl = (r0, r1, h, s = 8) => new THREE.CylinderGeometry(r1, r0, h, s).translate(0, h / 2, 0);
  function rod(a, b, r, c, s = 4) {
    const A = V3(...a), B = V3(...b), d = B.clone().sub(A), L = d.length();
    return part(new THREE.CylinderGeometry(r, r, L, s), c, { p: A.add(B).multiplyScalar(0.5).toArray(), q: new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()) });
  }
  function merge(parts) {
    const n = parts.reduce((t, p) => t + p.g.attributes.position.count, 0);
    const Pp = new Float32Array(n * 3), C = new Float32Array(n * 3), G = new Float32Array(n);
    let o = 0;
    for (const p of parts) {
      const a = p.g.attributes.position.array, m = a.length / 3; Pp.set(a, o * 3);
      for (let k = 0; k < m; k++) { C[(o + k) * 3] = p.c.r; C[(o + k) * 3 + 1] = p.c.g; C[(o + k) * 3 + 2] = p.c.b; G[o + k] = p.glow; }
      o += m; p.g.dispose();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Pp, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); g.setAttribute('aGlow', new THREE.BufferAttribute(G, 1));
    g.computeBoundingSphere();
    return g;
  }
  const mesh = parts => { const m = new THREE.Mesh(merge(parts), MODEL); m.castShadow = m.receiveShadow = true; return m; };
  const area2 = p => p.reduce((s, a, k) => { const b = p[(k + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) / 2;
  const ccw = p => area2(p) < 0 ? p.slice().reverse() : p;
  const norm2 = v => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };
  function offset(p, d) { // convexe veelhoek (ccw) naar buiten (d > 0) of binnen
    p = ccw(p); const n = p.length;
    return p.map((b, k) => {
      const a = p[(k + n - 1) % n], c = p[(k + 1) % n];
      const n1 = norm2([b[1] - a[1], a[0] - b[0]]), n2 = norm2([c[1] - b[1], b[0] - c[0]]), m = norm2([n1[0] + n2[0], n1[1] + n2[1]]);
      const s = d / Math.max(0.3, m[0] * n1[0] + m[1] * n1[1]);
      return [b[0] + m[0] * s, b[1] + m[1] * s];
    });
  }
  function prism(p, y0, h, c, o = {}) { // veelhoek extruderen, voet op y0
    const sh = new THREE.Shape(ccw(p).map(([e, n]) => new THREE.Vector2(e, n)));
    return part(new THREE.ExtrudeGeometry(sh, { depth: h, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, y0, 0), c, o);
  }
  const rect = (x0, z0, x1, z1) => [[x0, -z0], [x1, -z0], [x1, -z1], [x0, -z1]];
  function gable(len, wid, h, c, o = {}) { // zadeldak langs x, voet op y 0
    const sh = new THREE.Shape([new THREE.Vector2(-wid / 2, 0), new THREE.Vector2(wid / 2, 0), new THREE.Vector2(0, h)]);
    return part(new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2).rotateY(Math.PI / 2), c, o);
  }
  function leanTo(len, wid, h, c, o = {}) { // lessenaarsdak langs x, hoog aan -z
    const sh = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(wid, 0), new THREE.Vector2(wid, h)]);
    return part(new THREE.ExtrudeGeometry(sh, { depth: len, bevelEnabled: false }).translate(0, 0, -len / 2).rotateY(Math.PI / 2), c, o);
  }
  function rng(seed) { return () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff); }

  // ---------- modellen ----------
  // Glaspaleis: glazen banden + witte vloeren op de echte plattegrond (omhullende), stijlen, terugliggende dakopbouw
  function glaspaleis(hull, H) {
    const p = [], nF = Math.max(5, Math.round((H - 3) / 4.4)), fh = (H - 3) / nF;
    p.push(prism(offset(hull, -0.3), -8, 8.2, P.slab));
    for (let f = 0; f < nF; f++) {
      const y = f * fh;
      p.push(prism(offset(hull, f === 0 ? -0.8 : -0.35), y, fh, P.glass, { glow: f === 0 ? 0.9 : 0.75 }));
      p.push(prism(offset(hull, 0.25), y + fh - 0.55, 0.55, P.slab));
    }
    const hp = offset(hull, -0.05);
    for (let k = 0; k < hp.length; k++) {
      const a = hp[k], b = hp[(k + 1) % hp.length], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4.8));
      for (let t = 0; t <= n; t++) p.push(part(box(0.3, nF * fh, 0.3), P.frame, { p: [a[0] + (b[0] - a[0]) * t / n, 0, -(a[1] + (b[1] - a[1]) * t / n)] }));
    }
    const top = nF * fh, inner = offset(hull, -4.5);
    p.push(prism(inner, top, 3, P.slab), prism(offset(inner, 0.4), top + 3, 0.4, P.slab));
    const c = inner.reduce((s, q) => [s[0] + q[0] / inner.length, s[1] + q[1] / inner.length], [0, 0]);
    p.push(part(box(5, 2.4, 4), P.slab, { p: [c[0], top + 3.4, -c[1]] }));
    return mesh(p);
  }
  // Pancratiuskerk (kruiskerk zoals de BAG): westtoren met laag tentdak, schip + zijbeuken, transept met vieringtoren (hoogste punt), koor met apsis.
  // Lokaal x = lengte, toren aan +x (west), viering in het midden.
  function kerk(w, l, H) {
    const p = [], L = w * 0.96, W = l * 0.9, x0 = -L / 2, x1 = L / 2;
    const T = 9, tx = x1 - T / 2, shaftH = H * 0.84, capH = H * 0.12;
    const nave = 11, aisle = Math.min(5.5, (W * 0.6 - nave) / 2), nH = 13.5, aH = 6, ridge = 7.5;
    const tw = 11, tW = Math.min(W, nave + 2 * aisle + 14);
    const nx0 = tw / 2 - 0.5, nx1 = x1 - T + 0.5, nl = nx1 - nx0, ncx = (nx0 + nx1) / 2;
    const cw = nave - 1, ar = cw / 2, cx0 = x0 + ar, cx1 = -tw / 2 + 0.5, cl = cx1 - cx0, ccx = (cx0 + cx1) / 2;
    p.push(part(box(L + 1, 4.2, nave + 2 * aisle + 1), P.stoneD, { p: [0, -4, 0] }), part(box(tw + 1, 4.2, tW + 1), P.stoneD, { p: [0, -4, 0] }));
    p.push(part(box(nl, nH, nave), P.stone, { p: [ncx, 0, 0] }), gable(nl, nave + 1, ridge, P.roof, { p: [ncx, nH, 0] }));
    if (aisle > 0) for (const s of [1, -1]) {
      p.push(part(box(nl, aH, aisle), P.stone, { p: [ncx, 0, s * (nave + aisle) / 2] }));
      p.push(leanTo(nl, aisle + 0.4, 3, P.roof, { p: [ncx, aH, s * (nave / 2 + aisle + 0.4)], r: [0, s > 0 ? 0 : Math.PI, 0] }));
    }
    p.push(part(box(tw, nH, tW), P.stone), gable(tW + 1, tw + 0.8, ridge, P.roof, { p: [0, nH, 0], r: [0, Math.PI / 2, 0] }));
    const fy = nH + ridge - 1;
    p.push(part(cyl(1.9, 1.9, 3, 8), P.spire, { p: [0, fy, 0] }), part(cyl(2.1, 2.1, 0.4, 8), P.stoneD, { p: [0, fy + 3, 0] }));
    p.push(part(new THREE.ConeGeometry(2, H - fy - 3.4, 8).translate(0, (H - fy - 3.4) / 2, 0), P.spire, { p: [0, fy + 3.4, 0] }));
    for (let k = 0; k < 8; k++) { const a = k / 8 * 6.283; p.push(part(box(0.5, 1.6, 0.5), P.win, { p: [Math.cos(a) * 1.85, fy + 0.8, Math.sin(a) * 1.85], glow: 0.5 })); }
    p.push(part(box(cl, nH - 1, cw), P.stone, { p: [ccx, 0, 0] }), gable(cl, cw + 0.8, ridge - 1, P.roof, { p: [ccx, nH - 1, 0] }));
    p.push(part(new THREE.CylinderGeometry(ar, ar, nH - 1, 7, 1, false, Math.PI, Math.PI).translate(0, (nH - 1) / 2, 0), P.stone, { p: [cx0, 0, 0] }));
    p.push(part(new THREE.ConeGeometry(ar + 0.4, ridge - 1, 7, 1, false, Math.PI, Math.PI).translate(0, (ridge - 1) / 2, 0), P.roof, { p: [cx0, nH - 1, 0] }));
    p.push(part(box(T, shaftH, T), P.stone, { p: [tx, 0, 0] }), part(box(T + 0.6, 0.6, T + 0.6), P.stoneD, { p: [tx, shaftH - 0.6, 0] }));
    p.push(part(new THREE.ConeGeometry(T * 0.74, capH, 4).translate(0, capH / 2, 0), P.spire, { p: [tx, shaftH, 0], r: [0, Math.PI / 4, 0] }));
    const gy = shaftH - 4.4; // galmgaten + uurwerk
    for (const [ux, uz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const o = T / 2 + 0.05, along = ux ? [0, 0, 1] : [1, 0, 0];
      for (let k = 0; k < 2; k++) { const off = (k - 0.5) * 2.6; p.push(part(box(ux ? 0.3 : 1.2, 2.8, ux ? 1.2 : 0.3), P.win, { p: [tx + ux * o + along[0] * off, gy, uz * o + along[2] * off] })); }
      p.push(part(new THREE.CylinderGeometry(1.3, 1.3, 0.2, 14).rotateX(Math.PI / 2).rotateY(ux ? Math.PI / 2 : 0), P.clock, { p: [tx + ux * (o + 0.05), gy - 3.6, uz * (o + 0.05)] }));
    }
    for (const [a0, a1, h0] of [[nx0, nx1 - 1, nH], [cx0 + 1, cx1, nH - 1]]) for (let x = a0 + 2; x < a1; x += 4) for (const s of [1, -1]) { // ramen, roosvensters
      p.push(part(box(1.1, 2.8, 0.3), P.win, { p: [x, h0 - 3.8, s * ((h0 === nH ? nave : cw) / 2 + 0.05)], glow: 0.7 }));
      if (aisle > 0 && h0 === nH) p.push(part(box(1.1, 2.6, 0.3), P.win, { p: [x, 1.6, s * (nave / 2 + aisle + 0.05)], glow: 0.7 }));
    }
    for (const s of [1, -1]) p.push(part(box(2.2, 5, 0.3), P.win, { p: [0, 2.5, s * (tW / 2 + 0.05)], glow: 0.7 }), part(new THREE.CylinderGeometry(1.5, 1.5, 0.3, 12).rotateX(Math.PI / 2), P.win, { p: [0, nH + 2.2, s * (tW / 2 + 0.1)], glow: 0.8 }));
    p.push(part(box(0.3, 3.6, 2), P.win, { p: [x1 + 0.05, 0, 0] }));
    return mesh(p);
  }
  // Thermen: ruïne van het badhuis (binnenplaats + natatio, frigidarium, tepidarium, caldarium met apsis) onder een glazen kap met dun frame
  function thermen(w, l) {
    const p = [], rnd = rng(11), hw = w * 0.42, hl = l * 0.42, S = Math.min(hw / 31, hl / 21) * 0.92, X = v => v * S; // plattegrond 62 × 42 m, geschaald
    p.push(prism(rect(-hw, -hl, hw, hl), -3, 3.1, P.floor), prism(rect(X(-31), X(-21), X(31), X(21)), 0.1, 0.12, P.ruinTop), prism(rect(X(-29), X(-19), X(-1), X(19)), 0.15, 0.1, P.sand));
    const walls = [], room = (x0, z0, x1, z1) => walls.push([x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]);
    room(-30, -20, 0, 20); room(0, -20, 14, 4); room(14, -20, 24, 4); room(24, -20, 30, 4); room(0, 4, 30, 20);
    walls.push([10, 4, 10, 20], [20, 4, 20, 20]);
    for (let k = 0; k < 9; k++) { const a0 = -Math.PI / 2 + k / 9 * Math.PI, a1 = a0 + Math.PI / 9; walls.push([30 + Math.cos(a0) * 5, -8 + Math.sin(a0) * 5, 30 + Math.cos(a1) * 5, -8 + Math.sin(a1) * 5]); }
    const th = X(0.9);
    for (const [ax, az, bx, bz] of walls) {
      const L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / 4.5)), ang = Math.atan2(-(bz - az), bx - ax);
      for (let t = 0; t < n; t++) {
        if (rnd() < 0.12) continue; // doorgang / ingestort
        const f = (t + 0.5) / n, h = 0.6 + Math.floor(rnd() * rnd() * 5) * 0.5;
        p.push(part(box(X(L / n) + th * 0.6, h, th), P.ruin, { p: [X(ax + (bx - ax) * f), 0.15, X(az + (bz - az) * f)], r: [0, ang, 0] }));
      }
    }
    for (const [x0, z0, x1, z1] of [[3, -16, 11, -6], [-24, -9, -8, 9]]) { // baden: donkere bodem + lage rand
      p.push(prism(rect(X(x0), X(z0), X(x1), X(z1)), 0.24, 0.06, P.pool));
      for (const [ax, az, bx, bz] of [[x0, z0, x1, z0], [x1, z0, x1, z1], [x1, z1, x0, z1], [x0, z1, x0, z0]])
        p.push(part(box(X(Math.hypot(bx - ax, bz - az)) + X(0.6), 0.55, X(0.6)), P.ruinTop, { p: [X((ax + bx) / 2), 0.15, X((az + bz) / 2)], r: [0, Math.atan2(-(bz - az), bx - ax), 0] }));
    }
    const wH = 9, rH = 3.6, cs = 12, colW = 0.6; // kap: kolommen, ring, spanten, nok + glas
    for (const s of [1, -1]) {
      for (let x = -hw; x <= hw + 0.1; x += (2 * hw) / Math.round(2 * hw / cs)) p.push(part(box(colW, wH, colW), P.frame, { p: [x, 0, s * hl] }));
      for (let z = -hl; z <= hl + 0.1; z += (2 * hl) / Math.round(2 * hl / cs)) p.push(part(box(colW, wH, colW), P.frame, { p: [s * hw, 0, z] }));
      p.push(part(box(2 * hw + colW, 0.5, colW), P.frame, { p: [0, wH - 0.5, s * hl] }), part(box(colW, 0.5, 2 * hl + colW), P.frame, { p: [s * hw, wH - 0.5, 0] }));
    }
    const rg = Math.round(2 * hw / 12); for (let k = 0; k <= rg; k++) { const x = -hw + 2 * hw * k / rg; for (const s of [1, -1]) p.push(rod([x, wH, s * hl], [x, wH + rH, 0], 0.18, P.frame)); }
    p.push(rod([-hw, wH + rH, 0], [hw, wH + rH, 0], 0.25, P.frame));
    const gp = [], quad = (a, b, c, e) => gp.push(...a, ...b, ...c, ...a, ...c, ...e);
    for (const s of [1, -1]) {
      quad([-hw, wH, s * hl], [hw, wH, s * hl], [hw, wH + rH, 0], [-hw, wH + rH, 0]); quad([-hw, 0, s * hl], [hw, 0, s * hl], [hw, wH, s * hl], [-hw, wH, s * hl]);
      quad([s * hw, 0, -hl], [s * hw, 0, hl], [s * hw, wH, hl], [s * hw, wH, -hl]); gp.push(s * hw, wH, -hl, s * hw, wH, hl, s * hw, wH + rH, 0);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); g.computeVertexNormals();
    const gm = new THREE.Mesh(g, GLASS); gm.renderOrder = 3;
    // alleen in de gewone kleurpass: niet in NRM-pass (omlijning), schaduw of bakken (overrideMaterial ≠ GLASS)
    gm.onBeforeRender = (r, sc, cam, geo, mat) => geo.setDrawRange(0, mat === GLASS ? Infinity : 0);
    return [mesh(p), gm];
  }
  // Schachtbok: vakwerktoren + schoor + twee wielen (los, draaien) boven een schachtgebouw, met ophaalmachinegebouw + kabels. Lokaal +x = schoor/machine.
  function wheel(R) {
    const p = [part(new THREE.TorusGeometry(R, 0.24, 5, 16), P.steel)];
    for (let k = 0; k < 4; k++) p.push(part(new THREE.BoxGeometry(2 * R, 0.18, 0.12), P.steelD, { r: [0, 0, k / 4 * Math.PI] }));
    p.push(part(new THREE.CylinderGeometry(0.45, 0.45, 0.8, 8).rotateX(Math.PI / 2), P.steelD));
    const m = mesh(p); m.castShadow = false; return m;
  }
  function schacht(o = {}) {
    const p = [], H = 36, b0 = 4.2, b1 = 2.6, r = 0.3, bays = 6, cx = -6;
    const cor = y => { const s = b0 + (b1 - b0) * y / H; return [[cx + s, y, s], [cx - s, y, s], [cx - s, y, -s], [cx + s, y, -s]]; };
    for (let k = 0; k < 4; k++) p.push(rod(cor(0)[k], cor(H)[k], r * 1.3, P.steel));
    for (let b = 1; b <= bays; b++) {
      const A = cor((b - 1) / bays * H), B = cor(b / bays * H);
      for (let k = 0; k < 4; k++) p.push(rod(B[k], B[(k + 1) % 4], r, P.steel), rod(b % 2 ? A[k] : A[(k + 1) % 4], b % 2 ? B[(k + 1) % 4] : B[k], r * 0.7, P.steelD));
    }
    const R = 3.2, wy = H + R * 0.6;
    p.push(part(box(2 * b1 + 2, 0.5, 2 * b1 + 2), P.steelD, { p: [cx, H, 0] }));
    for (const s of [1, -1]) p.push(rod([cx - b1, H, s * (b1 + 0.6)], [cx, wy, s * (b1 + 0.6)], r, P.steel), rod([cx + b1, H, s * (b1 + 0.6)], [cx, wy, s * (b1 + 0.6)], r, P.steel));
    p.push(rod([cx, wy, -b1 - 1], [cx, wy, b1 + 1], 0.3, P.steelD));
    const fx = cx + 21; // schoor
    for (const s of [1, -1]) {
      p.push(rod([cx + b1, H - 1, s * b1], [fx, 0, s * (b1 + 1.5)], r * 1.4, P.steel));
      for (let t = 1; t < 4; t++) { const f = t / 4; p.push(rod([cx + b0 + (b1 - b0) * (1 - f), (H - 1) * (1 - f), s * b1], [cx + b1 + (fx - cx - b1) * f, (H - 1) * (1 - f), s * (b1 + 1.5 * f)], r * 0.7, P.steelD)); }
    }
    for (let t = 1; t < 4; t++) { const f = t / 4, x = cx + b1 + (fx - cx - b1) * f, y = (H - 1) * (1 - f); p.push(rod([x, y, -(b1 + 1.5 * f)], [x, y, b1 + 1.5 * f], r * 0.8, P.steelD)); }
    if (o.toren) return { p, R, wy, cx, b1 }; // ronde 7 B: alleen toren + schoor + as (monument / spookbok)
    p.push(part(box(15, 9, 13), P.brick, { p: [cx, -3, 0] }), gable(15.6, 13.6, 3.2, P.brickR, { p: [cx, 6, 0] })); // schachtgebouw
    for (const s of [1, -1]) for (let k = -1; k <= 1; k++) p.push(part(box(1.6, 3, 0.3), P.win, { p: [cx + k * 4.5, 1.8, s * 6.55], glow: 0.6 }));
    const mx = cx + 26; // ophaalmachinegebouw + schoorsteen + kabels
    p.push(part(box(11, 11, 10), P.brick, { p: [mx, -3, 0] }), gable(11.6, 10.6, 3.6, P.brickR, { p: [mx, 8, 0], r: [0, Math.PI / 2, 0] }));
    for (const z of [-2.2, 2.2]) p.push(part(box(1.6, 4, 0.3), P.win, { p: [mx - 5.45, 3, z], r: [0, Math.PI / 2, 0], glow: 0.6 }));
    p.push(part(cyl(1.1, 0.8, 22, 8), P.brick, { p: [mx + 3.5, 0, -6] }));
    for (const s of [1, -1]) p.push(rod([cx + R, wy, s * (b1 + 0.6)], [mx - 5.5, 6.5, s * 1.5], 0.08, '#2a2420', 3));
    const wheels = [1, -1].map(s => { const w = wheel(R); w.position.set(cx, wy, s * (b1 + 0.6)); return w; });
    return { body: mesh(p), wheels };
  }

  // ---------- plattegrond van een BAG-pand uit de app-geometrie: omhullende + kleinste rechthoek (RD-m), hoogte boven het maaiveld ----------
  function hull(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = []; for (const p of pts) { while (lo.length > 1 && cr(lo.at(-2), lo.at(-1), p) <= 0) lo.pop(); lo.push(p); }
    for (const p of pts.reverse()) { while (up.length > 1 && cr(up.at(-2), up.at(-1), p) <= 0) up.pop(); up.push(p); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  function footprint(id) {
    const f = H.findBuilding(id); if (!f) return null;
    const O = H.areaInfo.origin, pos = f.c.mesh.geometry.attributes.position.array, pts = []; let top = -1e9;
    for (const v of H.facesOf(f.c, f.b)) { pts.push([pos[v * 3] + O[0], O[1] - pos[v * 3 + 2]]); top = Math.max(top, pos[v * 3 + 1]); }
    if (pts.length < 3) return null;
    const Hl = hull(pts); let best = null;
    for (let k = 0; k < Hl.length; k++) {
      const a = Hl[k], q = Hl[(k + 1) % Hl.length], ang = Math.atan2(q[1] - a[1], q[0] - a[0]), cs = Math.cos(ang), sn = Math.sin(ang);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (const [x, y] of Hl) { const u = x * cs + y * sn, v = -x * sn + y * cs; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const A = (u1 - u0) * (v1 - v0);
      if (!best || A < best.A) { const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2; best = { A, ang, w: u1 - u0, l: v1 - v0, cx: uc * cs - vc * sn, cy: uc * sn + vc * cs }; }
    }
    if (best.l > best.w) { [best.w, best.l] = [best.l, best.w]; best.ang += Math.PI / 2; } // w = lange zijde
    const ground = H.heightAt(best.cx, best.cy);
    let hs = Hl; for (let pass = 0; pass < 3; pass++) hs = hs.filter((p, k) => { const a = hs[(k + hs.length - 1) % hs.length], q = hs[(k + 1) % hs.length]; const L = Math.hypot(q[0] - a[0], q[1] - a[1]) || 1; return Math.abs((q[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (q[1] - a[1])) / L > 1.5; });
    return { ...best, ground, H: top - ground, hullRD: hs };
  }

  // ---------- Maankwartier (keuze design/33_maankwartier.html: Maquette · Zandsteen A · detail C · Maantoren A) ----------
  // Getrapte schijven uit 3D BAG LoD2.2 (data/maankwartier.js ← tools/build-maankwartier.cjs, H3D.mkData): lokaal (e, n) t.o.v. origin, z = NAP.
  // Scène-y = NAP + optilling zoals kern/muren.js build: (EXAG − 1)·(maaiveld − H0), per pand.
  const MKPAL = { lo: ['#ebe1cc', '#e3d6bc', '#efe7d6', '#ddcfb3', '#e8dcc3'], roof: '#c6bdac', band: '#f8f3e8', win: '#3e3b42', arch: '#55483d', steel: '#8c949c', deck: '#d8ccb6' };
  const MK_H0 = 80; // = H0 in kern/vakken.js
  const flatG = g => g.index ? g.toNonIndexed() : g;
  function shapeOf(poly) { // [buiten, gat…] in (e, n)
    const sh = new THREE.Shape(poly[0].map(([e, n]) => new THREE.Vector2(e, n)));
    for (const h of poly.slice(1)) sh.holes.push(new THREE.Path(h.map(([e, n]) => new THREE.Vector2(e, n))));
    return sh;
  }
  const slabG = (poly, y0, y1) => new THREE.ExtrudeGeometry(shapeOf(poly), { depth: y1 - y0, bevelEnabled: false, curveSegments: 1 }).rotateX(-Math.PI / 2).translate(0, y0, 0);
  const capG = (poly, y) => new THREE.ShapeGeometry(shapeOf(poly)).rotateX(-Math.PI / 2).translate(0, y, 0);
  function onWall(g, a, d, u0, y0, c, glow = 0) { // 2D-vorm (u langs de rand, v omhoog) op een gevel; a = beginpunt (e, n), d = richting
    const X = V3(d[0], 0, -d[1]), Y = V3(0, 1, 0), Z = V3(d[1], 0, d[0]);
    const m = new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(a[0] + d[0] * u0 + d[1] * 0.06, y0, -(a[1] + d[1] * u0) + d[0] * 0.06);
    return { g: flatG(g).applyMatrix4(m), c: new THREE.Color(c), glow };
  }
  function archShape(w, h) { // rechthoek met halve cirkel erop, voet op 0, midden op u = 0
    const s = new THREE.Shape(); s.moveTo(-w / 2, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h); s.absarc(0, h, w / 2, 0, Math.PI, false); s.lineTo(-w / 2, 0);
    return new THREE.ShapeGeometry(s, 6);
  }
  function maankwartier(D) {
    const P = MKPAL, parts = [], R = rng(7), lift = g => (H.EXAG - 1) * (g - MK_H0);
    for (const pd of Object.values(D.panden)) {
      const dy = lift(pd.ground), gr = pd.ground + dy; let prev = gr - 3;
      pd.levels.forEach((lv, k) => {
        const y0 = prev, y1 = lv.z + dy;
        for (const poly of lv.polys) {
          parts.push({ g: flatG(slabG(poly, y0, y1)), c: new THREE.Color(P.lo[Math.floor(R() * P.lo.length)]), glow: 0 });
          parts.push({ g: flatG(capG(poly, y1 + 0.03)), c: new THREE.Color(P.roof), glow: 0 });
          for (const ring of poly) for (let i = 0; i < ring.length; i++) {
            const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1.5) continue;
            const d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
            if (y1 - y0 > 2.5) parts.push(onWall(new THREE.PlaneGeometry(L, 0.55).translate(L / 2, 0, 0), a, d, 0, y1 - 0.3, P.band)); // rand bovenop elke trede
            let yWin = Math.max(y0, gr) + 1.0;
            if (k === 0 && y1 - gr > 6 && L > 5) { // bogen in de onderbouw
              const ah = Math.min(5.5, y1 - gr - 2.2), aw = Math.min(3.4, ah * 0.6), step = aw + 1.4, n = Math.floor((L - 1) / step);
              for (let q = 0; q < n; q++) parts.push(onWall(archShape(aw, ah - aw / 2), a, d, (L - n * step) / 2 + step * (q + 0.5), gr + 0.2, P.arch, 0.35));
              yWin = gr + ah + 1.6;
            }
            if (L > 2.6) for (let y = yWin; y < y1 - 2.2; y += 3.2) { // onregelmatige ramen
              const n = Math.floor(L / 2.8);
              for (let q = 0; q < n; q++) {
                if (R() < 0.38) continue;
                const w = 0.9 + R() * 0.8, h = 1.4 + R() * 0.7, u = (q + 0.5) * L / n + (R() - 0.5) * 0.5;
                parts.push(onWall(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), a, d, u, y + R() * 0.3, P.win, 1));
              }
            }
          }
        }
        prev = y1;
      });
    }
    { // Plaat: plein over het spoor tussen station en kantoren, op vloerhoogte station
      const s = D.panden.station, ka = D.panden.kantoor;
      if (s && ka) { const z = s.levels[0].z + lift(s.ground), hl = hull([s, ka].flatMap(p => p.levels[0].polys.flatMap(q => q[0])));
        parts.push({ g: flatG(slabG([hl], z - 1.6, z - 0.05)), c: new THREE.Color(P.deck), glow: 0 }); }
    }
    const t = D.tower, nd = D.panden.noord;
    if (t && nd) { // Maantoren A: stalen vakwerk + spiegelbol (heliostaat)
      const dy = lift(nd.ground), x = t.e, z = -t.n, y0 = nd.ground + 12 + dy, top = t.top + dy - 2.6, r = 1.6, legs = [[-r, -r], [r, -r], [r, r], [-r, r]];
      for (const [a, b] of legs) parts.push(rod([x + a, y0, z + b], [x + a * 0.55, top, z + b * 0.55], 0.18, P.steel));
      const lvl = Math.max(2, Math.round((top - y0) / 4));
      for (let k = 0; k <= lvl; k++) { const f = k / lvl, y = y0 + (top - y0) * f, s = 1 - 0.45 * f;
        for (let q = 0; q < 4; q++) { const [a, b] = legs[q], [c, d] = legs[(q + 1) % 4];
          parts.push(rod([x + a * s, y, z + b * s], [x + c * s, y, z + d * s], 0.1, P.steel));
          if (k < lvl) { const s2 = 1 - 0.45 * (k + 1) / lvl, y2 = y0 + (top - y0) * (k + 1) / lvl; parts.push(rod([x + a * s, y, z + b * s], [x + c * s2, y2, z + d * s2], 0.07, P.steel)); } } }
      parts.push(part(new THREE.SphereGeometry(2.3, 16, 12), '#eef3f6', { p: [x, top + 2.3, z], glow: 0.25 }));
    }
    return mesh(parts);
  }

  // ---------- plaatsen ----------
  const root = new THREE.Group(); root.name = 'models';
  function group(X, Y, ang, base) {
    const O = H.areaInfo.origin, g = new THREE.Group();
    g.position.set(X - O[0], base, -(Y - O[1])); g.rotation.y = ang; g.scale.y = POP;
    return g;
  }
  let wheels = [], wAng = 0, last = 0, built = false; const OUDTIK = new URLSearchParams(location.search).has('oudtik');
  // B2: elk model zodra zijn vak er is (was: pas na 'loaded' = alle vakken). Panden: bij 'chunk' (panden van dat vak gebouwd); schacht: bij 'terrain'.
  const pad = id => String(id).padStart(16, '0'); // zoals kern/oplichten.js bagId (BAG-id zonder voorloopnul)
  const PANDEN = {
    [pad(BAG.glas)]: f => { const g = group(f.cx, f.cy, 0, f.ground); g.add(glaspaleis(f.hullRD.map(([x, y]) => [x - f.cx, y - f.cy]), f.H)); return g; },
    [pad(BAG.kerk)]: f => { let a = f.ang; if (Math.cos(a) > 0) a += Math.PI; const g = group(f.cx, f.cy, a, f.ground); g.add(kerk(f.w, f.l, f.H)); return g; }, // toren (+x) naar het westen
    [pad(BAG.therm)]: f => { const g = group(f.cx, f.cy, f.ang, f.ground); g.add(...thermen(f.w, f.l)); return g; },
  };
  const todo = new Set(Object.keys(PANDEN)), MOD = new Map(); // MOD: BAG-id → gebouwd model
  let shaftDone = false;
  function start() { if (!built) { built = true; mats(); H.scene.add(root); } }
  function done() { H.shadowDirty?.(); H.rebake?.(); H.redraw?.(); }
  function onChunk(c) {
    if (!todo.size || !c.mesh || !H.findBuilding) return;
    for (let b = 0; b < c.ids.length; b++) {
      const id = pad(c.ids[b]); if (!todo.has(id)) continue;
      todo.delete(id); start();
      const f = footprint(id); if (!f) continue; // eerst meten, dan pas verbergen (verbergen maakt de driehoeken plat)
      const g = PANDEN[id](f); MOD.set(id, g); root.add(g); H.hideBuilding(id); done();
    }
  }
  let mkDone = false; // Maankwartier: één model voor 4 BAG-panden, gebouwd zodra het eerste vak ervan er is; blijft staan (verbergen geldt ook voor later geladen vakken)
  function mkTry() { // data/maankwartier.js laadt uitgesteld (H3Dw, na deze module) → bij elk vak/einde laden alle geladen vakken nakijken
    const D = H.mkData; if (mkDone || !D || !H.areaInfo || !H.chunks) return;
    const ids = new Set(Object.values(D.panden).map(p => pad(p.id)));
    if (![...H.chunks.values()].some(c => c.mesh && c.ids?.some(id => ids.has(pad(id))))) return;
    mkDone = true; start();
    const O = H.areaInfo.origin, g = new THREE.Group(); g.name = 'maankwartier';
    g.position.set(D.origin[0] - O[0], 0, -(D.origin[1] - O[1])); g.add(maankwartier(D)); root.add(g);
    for (const id of ids) H.hideBuilding(id);
    done();
  }
  function onTerrain() {
    const SP = bokSpot(); // ronde 7 B: echte plek Oranje-Nassau I (data/mijn.js); ?noschacht = oude verzonnen plek
    if (shaftDone || !SP || !H.areaInfo || !H.chunks.get(Math.floor(SP[0] / H.areaInfo.km) + '_' + Math.floor(SP[1] / H.areaInfo.km))?.dem) return;
    shaftDone = true; start();
    const sb = schacht(), base = H.heightAt(...SP) - 0.2, g = group(SP[0], SP[1], SHAFT_ANG, base); g.add(sb.body); root.add(g);
    const gw = group(SP[0], SP[1], SHAFT_ANG, base); gw.add(...sb.wheels); wheels = sb.wheels; BOK.push(g, gw); r7vis();
    if (H.addDynamic) { H.addDynamic(gw); H.animate(tick, 'wielen'); } else g.add(...sb.wheels);
    done();
  }
  const half = () => { const c = H.camera(); return c && c.isOrthographicCamera ? (c.top - c.bottom) / (2 * c.zoom) : H.driving?.() ? 50 : Infinity; }; // rijden: als dichtbij ingezoomd
  const FR = new THREE.Frustum(), FM = new THREE.Matrix4(), WS = new THREE.Sphere(), WP = new THREE.Vector3(); let wTk = 0;
  function inView() { // schachtwielen (straal ±60 m rond de bok) in het camerabeeld?
    const c = H.camera(); if (!c || !wheels.length) return false;
    c.updateMatrixWorld(); FR.setFromProjectionMatrix(FM.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse));
    return FR.intersectsSphere(WS.set(wheels[0].getWorldPosition(WP), 60));
  }
  function tick(now) { // ±15/s draaien, alleen ingezoomd in iso
    if (H.U.uIso.value < 0.5 || half() > WHEEL_HALF || !inView()) { last = 0; return 'none'; } // niet in beeld: geen nabewerking (was 15–20/s bij stilstand)
    if (OUDTIK && ++wTk & 1) return 'none'; // ?oudtik: langzaam wiel om de tik (nu: gedeelde sierklok kern/lus.js A2, 'dyn' = goedkoop)
    const dt = last ? Math.min(0.2, (now - last) / 1000) : 0; last = now;
    wAng += dt * WHEEL_SPEED;
    wheels.forEach((w, k) => { w.rotation.z = (k % 2 ? -1 : 1) * wAng; });
    return 'dyn'; // alleen bewegende laag (kern/post.js A1)
  }
  H.on('chunk', onChunk); H.on('terrain', onTerrain); H.on('chunk', mkTry); H.on('loaded', mkTry); H.on('grown', mkTry);
  H.on('unchunk', c => { // B3: vak ontladen (schachtbok blijft staan: klein, één keer gebouwd met eigen wielen-animatie)
    let ch = false;
    for (const id0 of c.ids || []) { const id = pad(id0), g = MOD.get(id); if (!g) continue; root.remove(g); MOD.delete(id); todo.add(id); ch = true; } // terug op de lijst: bij herladen opnieuw bouwen + pand verbergen
    if (ch) done();
  });
  // ================= ronde 7 B (design/36_ov-mijn.html): mijnmonumenten C · terrils B · station Valkenburg B =================
  // Mijnmonumenten per soort op de plekken uit data/mijn.js shafts (bok op Oranje-Nassau I = de schachtbok hierboven, wiel, mijnlamp, gedenksteen + spookbok),
  // terrils begroeid (overlay-raster 5 m binnen de OSM-ring, leisteen op steile plekken, bomen; per vak), Snowworld wit (grootste pand bij de Wilhelminaberg),
  // station Valkenburg eigen model (mergel + toren) op het BAG-pand bij het stationspunt (data/spoor.js). Vlaggen ?noschacht ?noterril ?nokap.
  // Lagen: 'mijnerfgoed' (bok, monumenten, terrils, Snowworld), 'spoor' (station). Werk in stukjes ≤4 ms (eigen werkrij R7Q).
  const QS7 = new URLSearchParams(location.search), F7 = { schacht: !QS7.has('noschacht'), terril: !QS7.has('noterril'), kap: !QS7.has('nokap') };
  const MJD = () => window.H3D_DATA?.mijn, SPD = () => window.H3D_DATA?.spoor;
  const ONI = s => /^Schacht I{1,2}$/.test(s[2]);
  function bokSpot() {
    if (!F7.schacht) return SPOT_S;
    const M = MJD(); if (!M || !H.areaInfo) return null;
    const on = M.shafts.filter(ONI), O = H.areaInfo.origin; if (!on.length) return SPOT_S;
    return [O[0] + on.reduce((s, q) => s + q[0], 0) / on.length, O[1] + on.reduce((s, q) => s + q[1], 0) / on.length];
  }
  const BOK = [], MJG = new THREE.Group(); MJG.name = 'mijnerfgoed'; root.add(MJG);
  const isoOn = () => (H.getMode ? H.getMode() === 'iso' : true);
  function r7vis() {
    const m = H.layerOn ? H.layerOn('mijnerfgoed') : true;
    for (const g of BOK) g.visible = m; MJG.visible = m && isoOn();
    for (const t of TER.values()) t.g.visible = m && isoOn() && (!H.chunkDist || H.chunkDist(t.c) * (H.lens ? H.lens() : 1) < 5000);
    if (SNOW?.id) H.hideBuilding(SNOW.id, m && isoOn());
    if (VKS?.id) { const g = MOD.get(pad(VKS.id)), s = H.layerOn ? H.layerOn('spoor') : true; if (g) { g.visible = s && isoOn(); H.hideBuilding(VKS.id, s && isoOn()); } }
  }
  // werkrij: generators in stukjes van ±4 ms per beeld
  const R7Q = []; let r7g = null, r7t = 0, ydl = 0;
  const yDue = () => performance.now() > ydl, yGo = () => { ydl = performance.now() + 1.5; };
  function r7run() {
    r7t = 0; const end = performance.now() + 4;
    while (performance.now() < end) { if (!r7g) { r7g = R7Q.shift(); if (!r7g) return; } yGo(); if (r7g.next().done) r7g = null; }
    r7t = setTimeout(r7run, 16);
  }
  const r7push = g => { R7Q.push(g); if (!r7t) r7t = setTimeout(r7run, 0); };

  // ---------- mijnmonumenten (soort per plek) ----------
  let GHOST = null;
  function ghostMat() {
    if (GHOST) return GHOST;
    GHOST = new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.38, depthWrite: false });
    { const L = H.gpuLib(); L.plain(GHOST, () => {}); }
    return GHOST;
  }
  const MC = { beton: '#cbc6ba', lamp: '#3f4347', licht: '#f3d58a', steen: '#8e8a84', plaat: '#a8793c', voet: '#bdb6a8' };
  function wielParts(R, y) {
    const p = [part(new THREE.TorusGeometry(R, 0.24, 5, 16), P.steel, { p: [0, y, 0] })];
    for (let k = 0; k < 4; k++) p.push(part(new THREE.BoxGeometry(2 * R, 0.18, 0.12), P.steelD, { p: [0, y, 0], r: [0, 0, k / 4 * Math.PI] }));
    p.push(part(new THREE.CylinderGeometry(0.45, 0.45, 0.8, 8).rotateX(Math.PI / 2), P.steelD, { p: [0, y, 0] }));
    return p;
  }
  const wielMonument = () => { const p = [part(box(4, 1.4, 3), P.brick), part(box(4.4, 0.25, 3.4), MC.beton, { p: [0, 1.4, 0] })]; for (const s of [-1, 1]) p.push(rod([s * 0.9, 1.6, 0], [0, 4.6, 0], 0.16, P.steelD)); return p.concat(wielParts(3, 4.6)); };
  const lampMonument = () => [part(box(3, 1.2, 3), MC.beton), part(cyl(1.0, 1.2, 1.6, 10), MC.lamp, { p: [0, 1.2, 0] }), part(cyl(1.0, 1.0, 3.0, 10), MC.licht, { p: [0, 2.8, 0], glow: 1 }),
    ...[0, 1, 2, 3].map(k => rod([Math.cos(k * 1.57) * 1.05, 2.8, Math.sin(k * 1.57) * 1.05], [Math.cos(k * 1.57) * 1.05, 5.8, Math.sin(k * 1.57) * 1.05], 0.12, MC.lamp)),
    part(cyl(1.3, 0.5, 1.4, 10), MC.lamp, { p: [0, 5.8, 0] }), rod([0, 7.2, 0], [0, 8.2, 0], 0.12, MC.lamp)];
  const steen = () => [part(box(1.4, 1.7, 0.6), MC.steen), part(box(0.9, 0.6, 0.05), MC.plaat, { p: [0, 0.8, 0.32] }), part(new THREE.CylinderGeometry(2.2, 2.2, 0.2, 16).translate(0, 0.1, 0), MC.voet)];
  function soortB(s) { const [, , nm, k] = s; if (k === 2 || ONI(s)) return 'bok'; if (/lamp/i.test(nm)) return 'lamp'; if (k === 1) return 'wiel'; return 'steen'; }
  const MONU = new Set(); // shafts-index al gebouwd
  function monTry() {
    const M = MJD(); if (!F7.schacht || !M || !H.areaInfo || !H.chunks) return;
    const O = H.areaInfo.origin, km = H.areaInfo.km;
    M.shafts.forEach((s, n) => {
      if (MONU.has(n) || ONI(s)) return; // ON I = de draaiende schachtbok (onTerrain)
      const X = O[0] + s[0], Y = O[1] + s[1]; if (!H.chunks.get(Math.floor(X / km) + '_' + Math.floor(Y / km))?.dem) return;
      MONU.add(n); start();
      const k = soortB(s), g = new THREE.Group(); g.position.set(s[0], H.heightAt(X, Y) - 0.2, -s[1]); g.rotation.y = 0.5 + n * 0.7;
      if (k === 'bok') { const t = schacht({ toren: true }); g.add(mesh(t.p.concat(...[1, -1].map(z => wielParts(t.R, t.wy).map(q => { q.g.translate(t.cx, 0, z * (t.b1 + 0.6)); return q; }))))); g.scale.y = POP; }
      else if (k === 'wiel') { const m = mesh(wielMonument()); m.scale.setScalar(1.6); g.add(m); }
      else if (k === 'lamp') { const m = mesh(lampMonument()); m.scale.setScalar(1.6); g.add(m); }
      else { const m = mesh(steen()); m.scale.setScalar(1.8); g.add(m); const gh = new THREE.Mesh(merge(schacht({ toren: true }).p), ghostMat()); gh.userData.noNrm = true; gh.scale.y = POP; g.add(gh); }
      g.name = 'monument ' + s[2]; MJG.add(H.freeze ? H.freeze(g) : g); done();
    });
  }

  // ---------- terrils B: begroeid + leisteen, bomen; overlay per vak (raster 5 m op RD-veelvouden → geen naden op de vakgrens) ----------
  const TER = new Map(); let TMAT = null, TREES = null;
  const hsh = (a, b) => { const s = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return s - Math.floor(s); };
  const inRing = (x, y, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  let HEAPS = null;
  function heaps() { // RD absoluut: { nm, P, bb, top }
    if (HEAPS) return HEAPS; const M = MJD(); if (!M || !H.areaInfo) return null; const O = H.areaInfo.origin;
    return HEAPS = M.heaps.map(([nm, f, tx, ty]) => { const P = []; for (let k = 0; k < f.length; k += 2) P.push([O[0] + f[k], O[1] + f[k + 1]]);
      return { nm, P, bb: [Math.min(...P.map(q => q[0])), Math.min(...P.map(q => q[1])), Math.max(...P.map(q => q[0])), Math.max(...P.map(q => q[1]))], top: [O[0] + tx, O[1] + ty] }; });
  }
  function terMats() {
    start(); if (TMAT) return; // start() = mats(): MODEL nodig voor de bomen
    TMAT = H.celify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 }), 'terril');
    const tree = (cone) => merge([part(cyl(0.18, 0.14, 1.6, 5), '#6b5440'), part(new THREE.ConeGeometry(1.5, 3.4, 6).translate(0, 3.1, 0), cone), part(new THREE.ConeGeometry(1.1, 2.4, 6).translate(0, 4.6, 0), cone)]);
    TREES = [tree('#3f6a3a'), tree('#5a7f40'), tree('#6d8f45')];
  }
  function* terril(c) {
    const HP = heaps(); if (!F7.terril || !HP || !c.dem) return;
    const k0 = c.i + '_' + c.j; if (TER.has(k0) || c._terril) return;
    const km = H.areaInfo.km, O = H.areaInfo.origin, X0 = c.i * km, Y0 = c.j * km, S = 5;
    const hs = HP.filter(h => h.bb[2] > X0 && h.bb[0] < X0 + km && h.bb[3] > Y0 && h.bb[1] < Y0 + km); if (!hs.length) return;
    c._terril = true; terMats();
    const pos = [], col = [], trees = [[], [], []], CO = new THREE.Color(), CA = new THREE.Color(), CB = new THREE.Color();
    for (const h of hs) {
      const i0 = Math.floor(Math.max(X0, h.bb[0]) / S), i1 = Math.ceil(Math.min(X0 + km, h.bb[2]) / S), j0 = Math.floor(Math.max(Y0, h.bb[1]) / S), j1 = Math.ceil(Math.min(Y0 + km, h.bb[3]) / S);
      for (let j = j0; j < j1; j++) {
        for (let i = i0; i < i1; i++) {
          const x = (i + 0.5) * S, y = (j + 0.5) * S; if (x < X0 || x >= X0 + km || y < Y0 || y >= Y0 + km || !inRing(x, y, h.P)) continue;
          const xa = i * S, xb = xa + S, ya = j * S, yb = ya + S, e = 0.01; // hoeken net binnen het vak
          const h00 = H.heightAt(Math.max(xa, X0 + e), Math.max(ya, Y0 + e)), h10 = H.heightAt(Math.min(xb, X0 + km - e), Math.max(ya, Y0 + e)), h01 = H.heightAt(Math.max(xa, X0 + e), Math.min(yb, Y0 + km - e)), h11 = H.heightAt(Math.min(xb, X0 + km - e), Math.min(yb, Y0 + km - e));
          const sl = Math.hypot((h10 + h11 - h00 - h01) / 2, (h01 + h11 - h00 - h10) / 2) / S, nz = hsh(i % 4096 * 1.7, j % 4096 * 2.3), lei = sl > 0.75 && nz > 0.4;
          if (lei) CO.copy(CA.set('#4d4d53')).lerp(CB.set('#5e5d63'), nz); else CO.copy(CA.set('#5f7d4e')).lerp(CB.set('#6e8c58'), nz);
          const v = [[xa, h00, ya], [xb, h10, ya], [xa, h01, yb], [xb, h11, yb]];
          for (const k of [0, 2, 1, 1, 2, 3]) { pos.push(v[k][0] - O[0], v[k][1] + 0.35, -(v[k][2] - O[1])); col.push(CO.r, CO.g, CO.b); }
          if (!lei && nz > 0.35 && !((i + j) & 1)) { const tx = x + (hsh(i, j + 9) - 0.5) * 4, ty = y + (hsh(i + 5, j) - 0.5) * 4; trees[Math.floor(hsh(tx, ty) * 2.999)].push([tx, ty, 0.9 + hsh(j, i) * 0.9]); }
        }
        if (yDue()) { yield; yGo(); }
      }
    }
    if (H.chunks.get(k0) !== c) { c._terril = false; return; } // intussen ontladen
    const g = new THREE.Group(); g.name = 'terril ' + k0;
    if (pos.length) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, TMAT); m.receiveShadow = true; g.add(m);
    }
    const M4 = new THREE.Matrix4(), q = new THREE.Quaternion(), V = new THREE.Vector3(), Sc = new THREE.Vector3();
    trees.forEach((L, t) => {
      if (!L.length) return; const im = new THREE.InstancedMesh(TREES[t], MODEL, L.length);
      L.forEach(([x, y, s], k) => { q.setFromAxisAngle(UP, hsh(x, y) * 6.28); im.setMatrixAt(k, M4.compose(V.set(x - O[0], H.heightAt(x, y) - 0.2, -(y - O[1])), q, Sc.set(s, s, s))); });
      im.computeBoundingSphere?.(); im.castShadow = im.receiveShadow = true; g.add(im);
    });
    if (!g.children.length) return;
    start(); MJG.add(H.freeze ? H.freeze(g) : g); TER.set(k0, { c, g }); r7vis(); done();
  }
  H.on('unchunk', c => { const k0 = c.i + '_' + c.j; c._terril = false; const t = TER.get(k0); if (!t) return; TER.delete(k0); MJG.remove(t.g); for (const o of t.g.children) if (o.geometry !== TREES?.[0] && !TREES?.includes(o.geometry)) o.geometry.dispose(); done(); });

  // ---------- Snowworld: grootste pand ≤ 900 m van de top van de Wilhelminaberg → wit (eigen kopie, BAG-pand verborgen) ----------
  let SNOW = null; // { id, m }
  function roofBB(c, b) { // omvang van pand b uit de dakdriehoeken (snel, zonder muren)
    const I = c.mesh.geometry.index.array, Pp = c.mesh.geometry.attributes.position.array, r0 = c.bR[b], r1 = b + 1 < c.bR.length ? c.bR[b + 1] : c.nr;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let f = r0 * 3; f < r1 * 3; f++) { const v = I[f] * 3; x0 = Math.min(x0, Pp[v]); x1 = Math.max(x1, Pp[v]); z0 = Math.min(z0, Pp[v + 2]); z1 = Math.max(z1, Pp[v + 2]); }
    return r1 > r0 ? [x0, x1, z0, z1] : null; // scène-coördinaten (x = oost, z = −noord, t.o.v. origin)
  }
  function* snowScan(c) {
    if (SNOW || !c.mesh || !c.ids || !c.bR) return;
    const wb = heaps()?.find(h => h.nm === 'Wilhelminaberg'); if (!wb) return;
    const O = H.areaInfo.origin, tx = wb.top[0] - O[0], tz = -(wb.top[1] - O[1]);
    let best = null;
    for (let b = 0; b < c.ids.length; b++) {
      const bb = roofBB(c, b); if (bb && Math.hypot((bb[0] + bb[1]) / 2 - tx, (bb[2] + bb[3]) / 2 - tz) < 900) { const e = Math.hypot(bb[1] - bb[0], bb[3] - bb[2]); if (e > 250 && (!best || e > best.e)) best = { b, e }; }
      if (!(b & 63) && yDue()) { yield; yGo(); if (H.chunks.get(c.i + '_' + c.j) !== c) return; }
    }
    if (!best || SNOW) return;
    const id = c.ids[best.b], Pp = c.mesh.geometry.attributes.position.array, pos = [];
    for (const v of H.facesOf(c, best.b)) pos.push(Pp[v * 3], Pp[v * 3 + 1], Pp[v * 3 + 2]);
    const n = pos.length / 3, geo = new THREE.BufferGeometry(), cl = new Float32Array(n * 3), w = new THREE.Color('#eef3f6');
    for (let k = 0; k < n; k++) { cl[k * 3] = w.r; cl[k * 3 + 1] = w.g; cl[k * 3 + 2] = w.b; }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(cl, 3)); geo.setAttribute('aGlow', new THREE.BufferAttribute(new Float32Array(n), 1)); geo.computeBoundingSphere();
    start(); const m = new THREE.Mesh(geo, MODEL); m.castShadow = m.receiveShadow = true; m.name = 'snowworld';
    SNOW = { id, m }; MJG.add(m); r7vis(); done(); // blijft staan (verbergen geldt ook als het vak later opnieuw laadt)
  }

  // ---------- station Valkenburg B: mergel + leien zadeldak + toren met kantelen, op het BAG-pand bij het stationspunt ----------
  const VC = { mergel: '#ead9a6', mergelL: '#f6ecce', lei: '#6a7682', win: '#3c3833' };
  function valkModel(f) {
    const w = f.w, l = f.l, p = [], Hh = 6.5;
    p.push(part(box(w, Hh, l), VC.mergel), part(box(w + 0.15, 0.45, l + 0.15), VC.mergelL, { p: [0, 3.2, 0] }), gable(w + 0.6, l + 0.8, 3.6, VC.lei, { p: [0, Hh, 0] }));
    for (const s of [1, -1]) for (let u = -w / 2 + 2.2; u <= w / 2 - 6; u += 3) {
      p.push(part(box(1.1, 2.0, 0.2), VC.win, { p: [u, 0.9, s * (l / 2 + 0.02)], glow: 0.6 }), part(new THREE.ConeGeometry(0.62, 0.7, 4).rotateY(Math.PI / 4).scale(1, 1, 0.25), VC.win, { p: [u, 3.25, s * (l / 2 + 0.02)], glow: 0.6 }));
      p.push(part(box(1.0, 1.4, 0.2), VC.win, { p: [u, 4.3, s * (l / 2 + 0.02)], glow: 0.6 }));
    }
    const tx = w / 2 - 2.6, tw = Math.min(5.2, l + 0.6);
    p.push(part(box(tw, 12.5, tw), VC.mergel, { p: [tx, 0, 0] }), part(box(tw + 0.4, 0.5, tw + 0.4), VC.mergelL, { p: [tx, 12.0, 0] }));
    for (let k = 0; k < 4; k++) for (const s of [-1, 0, 1]) { const a = k * Math.PI / 2, dx = Math.cos(a) * (tw / 2), dz = Math.sin(a) * (tw / 2), ex = -Math.sin(a) * s * tw / 3, ez = Math.cos(a) * s * tw / 3; p.push(part(box(0.7, 0.9, 0.7), VC.mergel, { p: [tx + dx + ex, 12.5, dz + ez] })); }
    for (const s of [1, -1]) p.push(part(box(1.0, 2.4, 0.2), VC.win, { p: [tx, 8, s * (tw / 2 + 0.02)], glow: 0.6 }));
    const g = group(f.cx, f.cy, f.ang, f.ground - 0.2); g.add(mesh(p)); return g;
  }
  let VKS = null; // { id } gevonden pand
  function* vkScan(c) {
    const S = SPD(); if (VKS || !F7.kap || !S || !c.mesh || !c.ids || !c.bR || !H.areaInfo) return;
    const st = S.stations.find(s => s[0] === 'Valkenburg'); if (!st) return;
    const km = H.areaInfo.km, O = H.areaInfo.origin, X = O[0] + st[1], Y = O[1] + st[2];
    if (Math.floor(X / km) !== c.i || Math.floor(Y / km) !== c.j) return;
    let best = null;
    for (let b = 0; b < c.ids.length; b++) {
      const bb = roofBB(c, b);
      if (bb && (bb[1] - bb[0]) * (bb[3] - bb[2]) >= 80) { const d = Math.hypot((bb[0] + bb[1]) / 2 - st[1], (bb[2] + bb[3]) / 2 + st[2]); if (d < 40 && (!best || d < best.d)) best = { d, id: c.ids[b] }; }
      if (!(b & 63) && yDue()) { yield; yGo(); if (H.chunks.get(c.i + '_' + c.j) !== c) return; }
    }
    if (!best || VKS) return;
    VKS = { id: best.id }; const id = pad(best.id);
    PANDEN[id] = f => valkModel(f); todo.add(id); onChunk(c); r7vis();
  }

  // ---------- aanhaken ----------
  function nearTop(c) { const wb = heaps()?.find(h => h.nm === 'Wilhelminaberg'), km = H.areaInfo.km; return wb && Math.hypot((c.i + 0.5) * km - wb.top[0], (c.j + 0.5) * km - wb.top[1]) < 900 + km * 0.71; }
  function r7chunk(c) { if (F7.terril) { r7push(terril(c)); if (!SNOW && nearTop(c)) r7push(snowScan(c)); } if (F7.kap && !VKS) r7push(vkScan(c)); }
  function r7all() { // data/mijn.js en data/spoor.js laden ná deze module: alle vakken die er al zijn nakijken
    onTerrain(); monTry();
    if (H.chunks) for (const c of H.chunks.values()) if (c.mesh) r7chunk(c);
  }
  H.on('chunk', r7chunk); H.on('terrain', monTry); H.on('loaded', r7all); H.on('grown', () => { if (!shaftDone || (F7.schacht && !MONU.size)) r7all(); });
  H.on('layer', k => { if (k === 'mijnerfgoed' || k === 'spoor') { r7vis(); done(); } });
  H.on('mode', r7vis); H.on('detail', r7vis); H.on('lodpre', r7vis);
  addEventListener('h3d-spoor', r7all);
  if (H.chunks) { for (const c of H.chunks.values()) onChunk(c); onTerrain(); mkTry(); } // module later geladen dan de eerste vakken
})();
