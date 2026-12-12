// iso/farm.js — aankleding van landbouwpercelen (BRP-gewassen uit data/ground.js → G.crop): boomgaard, wijngaard, kerstbomen,
// houtwallen, koeien/schapen op grasland, ronde balen op graan (herfst) + gestapelde ingepakte balen (herfst/winter).
// Stijl en techniek als iso/props.js (merge-helpers, vertexkleur + aTint, InstancedMesh per soort per km-vak, LoD via H3D.on('detail'),
// seizoen via H3D.on('season')). Ontbreekt G.crop (oude ground.js) → doet niets.
(() => {
  const GD = window.H3D_DATA?.ground;
  if (typeof H3D === 'undefined' || !H3D.on || (!GD?.crop && !H3D.VAK)) return; // H3D = const in kern/basis.js (geen window-eigenschap)
  const H = H3D;
  const CROPS = ['grasland', 'graan', 'mais', 'bieten', 'aardappel', 'akker', 'fruit', 'wijn', 'kerst', 'natuur', 'heg', 'houtwal', 'graft', 'water'];
  const CI = Object.fromEntries(CROPS.map((n, i) => [n, i]));
  const MAXN = 3000;   // max instanties per soort per km-vak
  const MAXHERD = 60;  // max kuddes per vak
  // ronde 7 C (design/37 keuze C5 A · C5b B): afrastering om grasland (palen om de 4 m + 2 draden, vijfbalkshek bij de weg/OSM-hek), trekker + maaispoor,
  // hoogstam (OSM orchard=meadow_orchard uit data/land.js) groot/scheef/begraasd, overige fruit los raster. ?nohek / ?nogaard = uit; laag 'land' = hekken/trekker.
  const NOHEK = /[?&]nohek\b/.test(location.search), NOGAARD = /[?&]nogaard\b/.test(location.search);
  const LD = () => window.H3D_DATA?.land;
  let HS = null, GIDX = null; // hoogstam-ringen als nep-percelen · OSM-hekken per vak
  function hsAll() {
    if (HS || !LD()) return HS || [];
    HS = []; (LD().gaard || []).forEach(([hoog, xy], i) => { if (!hoog || xy.length < 6) return;
      const r = Float64Array.from(xy); let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12, A = 0, best = 0, ang = 0; const n = r.length / 2;
      for (let k = 0; k < n; k++) { const x = r[k * 2], y = r[k * 2 + 1], j = (k + 1) % n, dx = r[j * 2] - x, dy = r[j * 2 + 1] - y; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); A += x * r[j * 2 + 1] - r[j * 2] * y; if (dx * dx + dy * dy > best) { best = dx * dx + dy * dy; ang = Math.atan2(dy, dx); } }
      HS.push({ idx: 900000 + i, cls: -1, R: [r], ang, x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, area: Math.abs(A) / 2 }); });
    return HS;
  }
  function gatesNear(x0, y0, x1, y1) {
    if (!GIDX) { if (!LD()) return []; GIDX = new Map(); const G = LD().gates || []; for (let i = 0; i + 2 < G.length; i += 3) { const k = Math.floor(G[i] / 250) + '_' + Math.floor(G[i + 1] / 250); (GIDX.get(k) || (GIDX.set(k, []), GIDX.get(k))).push([G[i], G[i + 1]]); } }
    const out = []; for (let i = Math.floor(x0 / 250); i <= Math.floor(x1 / 250); i++) for (let j = Math.floor(y0 / 250); j <= Math.floor(y1 / 250); j++) out.push(...(GIDX.get(i + '_' + j) || []));
    return out;
  }

  // ---------- bouwstenen (zoals props.js) ----------
  const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
  const flat = g => g.index ? g.toNonIndexed() : g;
  function part(g, c, o = {}) {
    g = flat(g);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(o.r || [0, 0, 0])));
    g.applyMatrix4(new THREE.Matrix4().compose(V3(...(o.p || [0, 0, 0])), q, V3(...(o.s || [1, 1, 1]))));
    return { g, c: new THREE.Color(c), tint: o.leaf ? 2 : o.tint === true ? 1 : (o.tint || 0) }; // 2 = boomkroon (kleur per exemplaar + alleen silhouet)
  }
  const bx0 = (w, h, d) => { const g = new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0), I = Array.from(g.index.array); I.splice(18, 6); g.setIndex(I); return g; }; // voet op 0, zonder onderkant
  const cyl = (r0, r1, h, s = 6) => new THREE.CylinderGeometry(r1, r0, h, s).translate(0, h / 2, 0);
  const cone = (r, h, s = 5) => new THREE.ConeGeometry(r, h, s).translate(0, h / 2, 0);
  const ico = (r, d = 0) => new THREE.IcosahedronGeometry(r, d);
  function merge(parts) {
    const n = parts.reduce((t, p) => t + p.g.attributes.position.count, 0);
    const Pp = new Float32Array(n * 3), C = new Float32Array(n * 3), T = new Float32Array(n);
    let o = 0;
    for (const p of parts) {
      const a = p.g.attributes.position.array, m = a.length / 3; Pp.set(a, o * 3);
      for (let k = 0; k < m; k++) { C[(o + k) * 3] = p.c.r; C[(o + k) * 3 + 1] = p.c.g; C[(o + k) * 3 + 2] = p.c.b; T[o + k] = p.tint; }
      o += m;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(Pp, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    g.setAttribute('aTint', new THREE.BufferAttribute(T, 1));
    g.computeVertexNormals(); g.computeBoundingSphere();
    return g;
  }

  // ---------- modellen (eenheidsgrootte; schaal per exemplaar) ----------
  let GEO = null;
  function geos() {
    if (GEO) return GEO;
    const W = '#fff', T = { tint: true };
    const treeHi = (cr, tr, ty) => merge([part(cyl(0.05, 0.04, tr, 5), '#5b4330'), part(ico(cr, 0), W, { p: [0, ty, 0], s: [1, 0.9, 1], leaf: true })]); // hoogte ±1
    const treeLo = (cr, ty) => merge([part(cone(cr * 1.1, ty + cr, 5), W, { leaf: true })]);
    // dieren: lengte ±1,5 m langs +x, voorkant +x
    const cow = (body, spot, head) => {
      const P = [part(bx0(1.5, 0.7, 0.62), body, { p: [0, 0.55, 0] }), part(bx0(0.5, 0.42, 0.42), head, { p: [0.95, 0.9, 0] }), part(bx0(0.14, 0.1, 0.5), '#e8c9b8', { p: [1.18, 0.9, 0] })];
      for (const [x, z] of [[-0.6, -0.22], [-0.6, 0.22], [0.55, -0.22], [0.55, 0.22]]) P.push(part(bx0(0.14, 0.58, 0.14), '#3a3330', { p: [x, 0, z] }));
      if (spot) P.push(part(bx0(0.5, 0.05, 0.5), spot, { p: [-0.25, 1.24, 0.08] }), part(bx0(0.4, 0.05, 0.45), spot, { p: [0.35, 1.24, -0.1] }), part(bx0(0.3, 0.3, 0.64), spot, { p: [-0.7, 0.8, 0] }));
      return merge(P);
    };
    const sheep = merge([part(ico(0.4, 0), '#efeae0', { p: [0, 0.62, 0], s: [1.25, 0.95, 0.9] }), part(bx0(0.22, 0.24, 0.2), '#3d352f', { p: [0.55, 0.55, 0] }),
      ...[[-0.25, -0.15], [-0.25, 0.15], [0.25, -0.15], [0.25, 0.15]].map(([x, z]) => part(bx0(0.08, 0.3, 0.08), '#3d352f', { p: [x, 0, z] }))]);
    const bale = merge([part(cyl(0.75, 0.75, 1.2, 8).rotateZ(Math.PI / 2).translate(0.6, 0.75, 0), W, { tint: true })]); // Ø1,5 op zijn kant, as langs x
    const wrapG = cyl(0.75, 0.75, 1.2, 8).rotateZ(Math.PI / 2).translate(0.6, 0, 0);
    const stack = []; // 3 + 2 ingepakte balen (witte folie), één mesh
    for (const [z, y] of [[-1.6, 0.75], [0, 0.75], [1.6, 0.75], [-0.8, 2.0], [0.8, 2.0]]) stack.push(part(wrapG.clone(), '#e4edf2', { p: [0, y, z] }));
    const vine = merge([part(bx0(1, 1, 1), W, { tint: true })]); // schaal (lengte, 1,4, 0,5)
    const gc = '#c9c2b4', gate = [part(new THREE.BoxGeometry(1.35, 0.08, 0.08), gc, { p: [0.5, 0.72, 0], r: [0, 0, 0.73] })]; // vijfbalkshek, lengte 0..1 langs x (schaal = paalafstand)
    for (const y of [0.3, 0.55, 0.8, 1.05, 1.3]) gate.push(part(bx0(1, 0.09, 0.07), gc, { p: [0.5, y - 0.045, 0] }));
    for (const x of [0.03, 0.97]) gate.push(part(bx0(0.035, 1.38, 0.1), gc, { p: [x, 0, 0] }));
    const trek = [part(bx0(3, 1.6, 1.8), '#3f7a3a', { p: [0, 0.5, 0] }), part(bx0(1.4, 1.4, 1.6), '#3f7a3a', { p: [-0.6, 2.1, 0] }), part(bx0(1.2, 0.9, 1.5), '#cfe6ef', { p: [-0.6, 2.3, 0], s: [1.02, 1, 1.02] })];
    for (const [x, rr] of [[-1, 0.9], [1.2, 0.55]]) for (const sd of [-1, 1]) trek.push(part(new THREE.CylinderGeometry(rr, rr, 0.5, 10), '#2b2620', { p: [x, rr, sd], r: [Math.PI / 2, 0, 0] }));
    GEO = {
      post: merge([part(bx0(0.16, 1.3, 0.16), '#7a5a3c')]), gate: merge(gate), trek: merge(trek), maai: merge([part(bx0(1, 0.06, 1), '#c8d48e')]),
      fruitHi: treeHi(0.45, 0.3, 0.62), fruitLo: treeLo(0.45, 0.4),
      wood: merge([part(cyl(0.05, 0.04, 0.4, 5), '#5b4330'), part(ico(0.34, 0), W, { p: [0, 0.68, 0], s: [1, 1.15, 1], leaf: true })]), woodLo: treeLo(0.34, 0.5),
      xmas: merge([part(cone(0.3, 1, 5), W, { leaf: true })]),
      vine, cowZ: cow('#f2efe8', '#1f1d1d', '#1f1d1d'), cowR: cow('#8c3d22', '#f2efe8', '#f2efe8'), sheep, bale, stack: merge(stack)
    };
    return GEO;
  }

  // ---------- materiaal (kleur per exemplaar alleen waar aTint = 1) ----------
  let FMAT = null;
  function mats() {
    if (FMAT) return;
    FMAT = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    H.celify(FMAT, 'farm', L => { const T = L.T, tint = T.varying(T.attribute('aTint', 'float')); // instancekleur waar aTint ≥ 1
      L.leaf(FMAT, tint.greaterThan(1.5)); // kroon → alleen silhouet
      return [{ color(F) { F.col.assign(T.mix(T.vertexColor().xyz.mul(T.materialColor), F.col, T.min(tint, 1))); } }, L.seasonLeaf]; });
  }

  // ---------- percelen: eenmalig uit G.crop decoderen ----------
  let PERC = null;
  function percelen() { if (!PERC) PERC = decode(GD?.crop || [], null, GD?.q || 0.5); return PERC; }
  function decode(list, N, q) { // fase 2: ook per vak (c.vak.ground.crop + cropN = globale nummers → zelfde idx/zaad als globaal)
    const O = H.areaInfo.origin, PERC = [];
    list.forEach((e, nr) => {
      const idx = N ? N[nr] : nr;
      const [cls, rings, ang] = e; if (!rings?.length) return;
      const R = rings.map(a => { const r = new Float64Array(a.length); let x = 0, y = 0; for (let k = 0; k + 1 < a.length; k += 2) { x += a[k]; y += a[k + 1]; r[k] = O[0] + x * q; r[k + 1] = O[1] + y * q; } return r; });
      const o = R[0]; let x0 = 1e12, y0 = 1e12, x1 = -1e12, y1 = -1e12, A = 0, n = o.length / 2;
      for (let k = 0; k < n; k++) { const x = o[k * 2], y = o[k * 2 + 1]; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); const j = (k + 1) % n; A += x * o[j * 2 + 1] - o[j * 2] * y; }
      PERC.push({ idx, cls, R, ang: (ang || 0) / 1000, x0, y0, x1, y1, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, area: Math.abs(A) / 2 });
    });
    return PERC;
  }
  const percOf = c => { if (!H.VAK || !c.vak) return percelen(); const g = c.vak.ground || {}; return decode(g.crop || [], g.cropN, g.q || 0.5); };
  function inside(p, x, y) { // even-odd over alle ringen
    let c = false;
    for (const r of p.R) for (let a = 0, b = r.length / 2 - 1, n = r.length / 2; a < n; b = a++) {
      const xa = r[a * 2], ya = r[a * 2 + 1], xb = r[b * 2], yb = r[b * 2 + 1];
      if ((ya > y) !== (yb > y) && x < (xb - xa) * (y - ya) / (yb - ya) + xa) c = !c;
    }
    return c;
  }
  const inset = (p, x, y, m) => inside(p, x, y) && inside(p, x + m, y) && inside(p, x - m, y) && inside(p, x, y + m) && inside(p, x, y - m);

  // ---------- seizoen ----------
  const sOK = (kind, s) => kind === 'trek' ? s !== 'winter' : kind === 'maai' ? s === 'zomer' : kind === 'dier' ? s !== 'winter' : kind === 'bal' ? s === 'herfst' : kind === 'wrap' ? (s === 'herfst' || s === 'winter') : true;

  // ---------- per vak ----------
  const VAK = []; // { c, group, trees: [im], small: [im] }
  H.farmVak = VAK;
  const m4 = new THREE.Matrix4(), qq = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), col = new THREE.Color(), UP = V3(0, 1, 0), AXX = V3(1, 0, 0), qt = new THREE.Quaternion();
  let FW = null; // draad afrastering

  // v0.28.2 (?oudfarm = in één keer, tot 72 ms per vak op het platteland): generator in stukjes van ±1,5 ms (kern/vakken.js chunkPump); build = in één keer
  const OUDFARM = /[?&]oudfarm\b/.test(location.search); let ydl = 0;
  const yDue = () => !OUDFARM && performance.now() > ydl, yGo = () => { ydl = performance.now() + 1.5; };
  function build(c) { const g = buildG(c); while (!g.next().done); }
  function* buildG(c) {
    if (c.farm) return; c.farm = true; yGo();
    const km = H.areaInfo.km, O = H.areaInfo.origin;
    const all = percOf(c), inV = (x, y) => x >= c.x0 && x < c.x0 + km && y >= c.y0 && y < c.y0 + km;
    const mine = all.filter(p => inV(p.cx, p.cy));
    const over = NOHEK ? [] : all.filter(p => p.cls === CI.grasland && p.area > 1500 && p.x1 >= c.x0 && p.x0 < c.x0 + km && p.y1 >= c.y0 && p.y0 < c.y0 + km); // hek: elk vak zijn eigen palen
    const hsIn = NOGAARD ? [] : hsAll(), hsMine = hsIn.filter(h => inV(h.cx, h.cy));
    if (!mine.length && !over.length && !hsMine.length) return;
    if (yDue()) { yield; yGo(); }
    mats(); const G = geos(), season = H.getSeason?.() || 'zomer';
    if (yDue()) { yield; yGo(); }
    const hAt = (x, y) => H.heightAt(Math.min(c.x0 + km - 0.01, Math.max(c.x0, x)), Math.min(c.y0 + km - 0.01, Math.max(c.y0, y)));
    const L = { fruit: [], wood: [], xmas: [], vine: [], cowZ: [], cowR: [], sheep: [], bale: [], stack: [], post: [], gate: [], trek: [], maai: [] }; // item = [x, y, hoek, schaalx, schaaly, schaalz, kleurHSL|null, scheef]
    const WP = []; // draden (wereld, paren)
    const cnt = k => L[k].length;
    const greenFruit = r => [0.24 + r() * 0.07, 0.4 + r() * 0.15, 0.3 + r() * 0.1];
    const greenWood = r => [0.22 + r() * 0.09, 0.42 + r() * 0.14, 0.27 + r() * 0.1];
    const greenXmas = r => [0.36 + r() * 0.04, 0.45, 0.17 + r() * 0.05];
    let herds = 0;
    const hoogstam = (p, r) => { // C5b B: ±10 m los raster, gaten, grote scheve bomen, kudde eronder
      const cu = Math.cos(p.ang), su = Math.sin(p.ang), o = p.R[0]; let u0 = 1e12, u1 = -1e12, v0 = 1e12, v1 = -1e12;
      for (let k = 0; k < o.length; k += 2) { const u = o[k] * cu + o[k + 1] * su, v = -o[k] * su + o[k + 1] * cu; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      for (let v = v0 + 3 + r() * 5; v < v1 - 2; v += 10) for (let u = u0 + 3 + r() * 5; u < u1 - 2; u += 10) {
        if (r() < 0.14 || cnt('fruit') >= MAXN) continue;
        const uu = u + (r() - 0.5) * 4, vv = v + (r() - 0.5) * 4, x = uu * cu - vv * su, y = uu * su + vv * cu; if (!inset(p, x, y, 1.5)) continue;
        const h = (2.9 + r() * 0.9) * (0.7 + r() * 0.6) * 1.15 * 1.5;
        L.fruit.push([x, y, r() * 6.28, h * (0.9 + r() * 0.25), h, h * (0.9 + r() * 0.25), r() < 0.3 ? [0.27 + r() * 0.03, 0.36, 0.44] : greenFruit(r), (r() - 0.5) * 0.25]);
      }
      if (p.area > 2500 && herds < MAXHERD) { herds++; const kind = r() < 0.5 ? 'sheep' : r() < 0.6 ? 'cowZ' : 'cowR', n = 3 + Math.floor(r() * 5);
        for (let k = 0; k < n; k++) { const x = p.x0 + r() * (p.x1 - p.x0), y = p.y0 + r() * (p.y1 - p.y0); if (inset(p, x, y, 1.5) && cnt(kind) < MAXN) { const z = 0.9 + r() * 0.2; L[kind].push([x, y, r() * 6.28, z, z, z, null]); } } }
    };

    for (const p of mine) {
      if (yDue()) { yield; yGo(); }
      let s = ((p.idx + 1) * 2654435761 ^ Math.floor(p.cx * 7)) >>> 0 || 1; // deterministisch per perceel
      const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
      const cu = Math.cos(p.ang), su = Math.sin(p.ang);
      // frame (u langs lange as, v dwars) over de bbox van de buitenring
      let u0 = 1e12, u1 = -1e12, v0 = 1e12, v1 = -1e12; const o = p.R[0];
      for (let k = 0; k < o.length; k += 2) { const u = o[k] * cu + o[k + 1] * su, v = -o[k] * su + o[k + 1] * cu; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const xy = (u, v) => [u * cu - v * su, u * su + v * cu];
      const grid = (du, dv, m, fn) => { // punten in rijen langs u (rij om de dv, in de rij om de du)
        for (let v = v0 + m + r() * dv; v < v1 - m; v += dv) for (let u = u0 + m + r() * du; u < u1 - m; u += du) { const [x, y] = xy(u, v); if (inset(p, x, y, m)) fn(x, y, u, v); }
      };
      const cls = p.cls;
      if (cls === CI.fruit && cnt('fruit') < MAXN) {
        if (!NOGAARD && hsIn.some(h => p.cx >= h.x0 && p.cx <= h.x1 && p.cy >= h.y0 && p.cy <= h.y1 && inside(h, p.cx, p.cy))) hoogstam(p, r);
        else if (NOGAARD) grid(4, 6, 1, (x, y) => { if (cnt('fruit') >= MAXN) return; const h = 2.9 + r() * 0.9; L.fruit.push([x, y, r() * 6.28, h * (0.9 + r() * 0.2), h, h * (0.9 + r() * 0.2), greenFruit(r)]); });
        else grid(4, 6, 1, (x, y) => { if (cnt('fruit') >= MAXN || r() < 0.08) return; x += (r() - 0.5) * 1.2; y += (r() - 0.5) * 1.2; if (!inset(p, x, y, 0.6)) return; const h = (2.9 + r() * 0.9) * (0.85 + r() * 0.3); L.fruit.push([x, y, r() * 6.28, h * (0.9 + r() * 0.2), h, h * (0.9 + r() * 0.2), greenFruit(r)]); }); // C5b: los raster
      } else if (cls === CI.kerst && cnt('xmas') < MAXN) {
        grid(2.6, 2.6, 0.8, (x, y) => { if (cnt('xmas') >= MAXN || r() < 0.12) return; const h = 1 + r() * 1.5; L.xmas.push([x, y, r() * 6.28, h, h, h, greenXmas(r)]); });
      } else if (cls === CI.wijn && cnt('vine') < MAXN) {
        for (let v = v0 + 1 + r() * 1.2; v < v1 - 1; v += 2.5) { // rij ranken: aaneengesloten stukken binnen het perceel, max 6 m per blok
          let run = null;
          const flush = () => { if (run && run[1] - run[0] > 0.8 && cnt('vine') < MAXN) { const um = (run[0] + run[1]) / 2, [x, y] = xy(um, v); L.vine.push([x, y, -p.ang, run[1] - run[0], 1.4, 0.5, [0.25 + r() * 0.05, 0.42 + r() * 0.1, 0.3 + r() * 0.06]]); } run = null; };
          for (let u = u0; u <= u1; u += 1) {
            const [x, y] = xy(u, v);
            if (inset(p, x, y, 0.8)) { if (!run) run = [u, u]; run[1] = u; if (run[1] - run[0] >= 6) flush(); } else flush();
          }
          flush();
        }
      } else if (cls === CI.houtwal && cnt('wood') < MAXN) {
        // langs de rand van de buitenring, ±1,5 m naar binnen, om de ±7 m
        const n = o.length / 2; let carry = r() * 7;
        for (let k = 0; k < n && cnt('wood') < MAXN; k++) {
          const j = (k + 1) % n, ax = o[k * 2], ay = o[k * 2 + 1], bx = o[j * 2], by = o[j * 2 + 1], len = Math.hypot(bx - ax, by - ay); if (len < 0.5) continue;
          const dx = (bx - ax) / len, dy = (by - ay) / len;
          for (let t = carry; t < len; t += 7 + r() * 1.5) {
            const px = ax + dx * t, py = ay + dy * t; let ok = null;
            for (const sd of [1.5, -1.5]) { const x = px - dy * sd, y = py + dx * sd; if (inside(p, x, y)) { ok = [x, y]; break; } }
            if (!ok || r() < 0.08) continue;
            const h = 8 + r() * 4;
            L.wood.push([ok[0] + (r() - 0.5), ok[1] + (r() - 0.5), r() * 6.28, h * (0.85 + r() * 0.3), h, h * (0.85 + r() * 0.3), greenWood(r)]);
            carry = t + 7 - len;
          }
          carry = Math.max(0, carry);
        }
      } else if (cls === CI.grasland && p.area > 5000 && herds < MAXHERD && r() < 0.4) {
        let tries = 0, cx = 0, cy = 0, ok = false;
        while (tries++ < 20 && !ok) { cx = p.x0 + r() * (p.x1 - p.x0); cy = p.y0 + r() * (p.y1 - p.y0); ok = inset(p, cx, cy, 6); }
        if (ok) {
          herds++;
          const kind = r() < 0.7 ? (r() < 0.6 ? 'cowZ' : 'cowR') : 'sheep', mix = kind !== 'sheep' && r() < 0.25, n = 4 + Math.floor(r() * 9), rad = kind === 'sheep' ? 6 : 9;
          for (let k = 0; k < n; k++) {
            const a = r() * 6.28, d = Math.sqrt(r()) * rad, x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d;
            if (!inset(p, x, y, 1.5)) continue;
            const kk = mix && k % 3 === 0 ? (kind === 'cowZ' ? 'cowR' : 'cowZ') : kind, z = 0.9 + r() * 0.2;
            if (cnt(kk) < MAXN) L[kk].push([x, y, r() * 6.28, z, z, z, null]);
          }
        }
        // een paar stapels ingepakte balen aan de rand (herfst/winter)
        if (p.area > 8000 && r() < 0.25 && cnt('stack') < MAXN) { const [x, y] = xy(u0 + 6, v0 + (v1 - v0) * (0.2 + r() * 0.6)); if (inset(p, x, y, 4)) L.stack.push([x, y, -p.ang + (r() - 0.5) * 0.3, 1, 1, 1, null]); }
      } else if (cls === CI.graan && p.area > 4000) {
        // ronde balen: rijen langs u, om de ±14 m, niet overal
        let n = 0;
        for (let v = v0 + 6 + r() * 6; v < v1 - 6 && n < 60; v += 20 + r() * 8) for (let u = u0 + 8 + r() * 8; u < u1 - 8 && n < 60; u += 12 + r() * 6) {
          if (r() < 0.4) continue; const [x, y] = xy(u, v);
          if (inset(p, x, y, 2) && cnt('bale') < MAXN) { n++; L.bale.push([x, y, -p.ang + (r() - 0.5) * 0.15, 1, 1, 1, null]); }
        }
        if (p.area > 8000 && r() < 0.2 && cnt('stack') < MAXN) { const [x, y] = xy(u0 + 6, v0 + (v1 - v0) * (0.2 + r() * 0.6)); if (inset(p, x, y, 4)) L.stack.push([x, y, -p.ang, 1, 1, 1, null]); }
      }
    }

    for (const h of hsMine) { // hoogstamweide zonder BRP-fruitperceel (vaak als grasland geregistreerd)
      if (mine.some(p => p.cls === CI.fruit && inside(h, p.cx, p.cy))) continue;
      let s = ((h.idx + 1) * 2654435761) >>> 0 || 1; hoogstam(h, () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296));
      if (yDue()) { yield; yGo(); }
    }
    // C5 A: afrastering om grasland (alleen palen in dit vak; volgorde per perceel vast → buurvakken sluiten aan)
    const hW = (x, y) => H.chunks?.get(Math.floor(x / km) + '_' + Math.floor(y / km))?.dem ? H.heightAt(x, y) : hAt(x, y);
    for (const p of over) {
      if (yDue()) { yield; yGo(); }
      const o = p.R[0], n = o.length / 2, P = []; let rest = 0; // rest = afstand tot de volgende paal
      for (let k = 0; k < n; k++) { const j = (k + 1) % n, ax = o[k * 2], ay = o[k * 2 + 1], bx = o[j * 2], by = o[j * 2 + 1], len = Math.hypot(bx - ax, by - ay); if (len < 0.01) continue;
        let t = rest; for (; t < len; t += 4) P.push([ax + (bx - ax) * t / len, ay + (by - ay) * t / len]); rest = t - len; }
      if (P.length < 3) continue;
      const ok = P.map(([x, y]) => !(H.roadNear && H.roadNear(x, y, 0.3, true))); // geen paal op de weg
      let gi = -1, bd = 36; // hek: OSM-hek binnen 6 m, anders eerste paal naast een weg
      for (const [gx, gy] of gatesNear(p.x0 - 6, p.y0 - 6, p.x1 + 6, p.y1 + 6)) P.forEach(([x, y], i) => { const d = (x - gx) ** 2 + (y - gy) ** 2; if (d < bd && ok[i] && ok[(i + 1) % P.length]) { bd = d; gi = i; } });
      if (gi < 0 && H.roadNear) gi = P.findIndex(([x, y], i) => ok[i] && ok[(i + 1) % P.length] && H.roadNear(x, y, 3));
      P.forEach(([x, y], i) => {
        if (!ok[i] || !inV(x, y) || cnt('post') >= MAXN * 3) return;
        L.post.push([x, y, 0, 1, 1, 1, null]);
        const j = (i + 1) % P.length; if (!ok[j]) return; const [x2, y2] = P[j];
        if (i === gi) { L.gate.push([x, y, Math.atan2(y2 - y, x2 - x), Math.hypot(x2 - x, y2 - y), 1, 1, null]); return; }
        const h1 = hW(x, y) - 0.05, h2 = hW(x2, y2) - 0.05;
        for (const dy of [0.55, 1.05]) WP.push(x - O[0], h1 + dy, -(y - O[1]), x2 - O[0], h2 + dy, -(y2 - O[1]));
      });
    }
    // trekker + maaispoor (zomer) op een paar grote weides
    if (!NOHEK) { let nt = 0;
      for (const p of mine) {
        if (p.cls !== CI.grasland || p.area < 15000 || nt >= 3) continue;
        let s = ((p.idx + 7) * 2246822519) >>> 0 || 1; const r = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); if (r() > 0.12) continue;
        const cu = Math.cos(p.ang), su = Math.sin(p.ang), o = p.R[0]; let u0 = 1e12, u1 = -1e12, v0 = 1e12, v1 = -1e12;
        for (let k = 0; k < o.length; k += 2) { const u = o[k] * cu + o[k + 1] * su, v = -o[k] * su + o[k + 1] * cu; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
        const ue = Math.min(u1 - 3, u0 + 3 + 30 + r() * 30); let last = null;
        for (let v = v0 + 2; v < v1 - 2; v += 3.2) for (let u = u0 + 3; u < ue; u += 4) { const x = (u + 2) * cu - v * su, y = (u + 2) * su + v * cu; if (inset(p, x, y, 2) && inV(x, y)) { L.maai.push([x, y, p.ang, 4.05, 1, 1.4, null]); last = [x, y]; } }
        if (last) { nt++; L.trek.push([last[0], last[1], p.ang + (r() < 0.5 ? 0 : Math.PI), 1, 1, 1, null]); }
      }
    }

    if (H.roadNear) for (const k of ['fruit', 'wood', 'xmas']) L[k] = L[k].filter(t => !H.roadNear(t[0], t[1], 0.5, true)); // niet midden op een weg (perceelrand over een weg heen)
    // bomen/ranken: willekeurige volgorde → count verlagen = gelijkmatig uitdunnen
    let seed = (c.i * 73856093 ^ c.j * 19349663) & 0x7fffffff || 1;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (const k of ['fruit', 'wood', 'xmas', 'vine']) { const a = L[k]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } }

    if (yDue()) { yield; yGo(); }
    const group = new THREE.Group(), v = { c, group, trees: [], small: [], fence: [], wire: null };
    const inst = (geo, list, y0) => {
      if (!list.length) return null;
      const im = new THREE.InstancedMesh(geo, FMAT, list.length);
      list.forEach((it, i) => {
        ps.set(it[0] - O[0], hAt(it[0], it[1]) + y0, -(it[1] - O[1])); qq.setFromAxisAngle(UP, it[2]); if (it[7]) qq.multiply(qt.setFromAxisAngle(AXX, it[7])); sc.set(it[3], it[4], it[5]);
        im.setMatrixAt(i, m4.compose(ps, qq, sc));
        if (it[6]) col.setHSL(...it[6]); else col.set('#ffffff'); im.setColorAt(i, col);
      });
      im.full = list.length; im.computeBoundingSphere(); group.add(im); H.cullAdd?.(im); // B4: compute-uitdunnen + indirect (kern/bossen.js)
      return im;
    };
    // hoek: model-x langs RD-hoek a → om y draaien = −a (z = −noord)
    const tree = (geoHi, geoLo, list) => { const im = inst(geoHi, list, -0.15); if (im) { im.geoHi = geoHi; im.geoLo = geoLo; v.trees.push(im); H.treesDry?.(im); } }; // geen bomen in water (iso/ground.js)
    tree(G.fruitHi, G.fruitLo, L.fruit); if (yDue()) { yield; yGo(); } tree(G.wood, G.woodLo, L.wood); if (yDue()) { yield; yGo(); }
    const xm = inst(G.xmas, L.xmas, -0.05); if (xm) { xm.geoHi = xm.geoLo = G.xmas; v.trees.push(xm); H.treesDry?.(xm); }
    const vi = inst(G.vine, L.vine, -0.05); if (vi) { vi.geoHi = vi.geoLo = G.vine; v.trees.push(vi); }
    for (const [k, kind, y0] of [['cowZ', 'dier', 0], ['cowR', 'dier', 0], ['sheep', 'dier', 0], ['bale', 'bal', 0], ['stack', 'wrap', 0]]) {
      const im = inst(G[k], L[k], y0 - 0.05); if (im) { im.userData.kind = kind; im.userData.sOK = sOK(kind, season); v.small.push(im); }
      if (yDue()) { yield; yGo(); }
    }
    for (const [k, kind] of [['post', 'hek'], ['gate', 'hek'], ['trek', 'trek'], ['maai', 'maai']]) {
      const im = inst(G[k], L[k], -0.05); if (im) { im.userData.kind = kind; im.userData.sOK = sOK(kind, season); v.fence.push(im); }
    }
    if (WP.length) { FW ||= new THREE.LineBasicMaterial({ color: '#4a4440' }); const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(WP, 3)); g.computeBoundingSphere(); v.wire = new THREE.LineSegments(g, FW); group.add(v.wire); }
    if (H.chunks && H.chunks.get(c.i + '_' + c.j) !== c) return; // intussen ontladen
    if (!v.trees.length && !v.small.length && !v.fence.length) return;
    H.scene.add(H.freeze ? H.freeze(group) : group); VAK.push(v);
    detail(v); H.shadowDirty();
  }

  // ---------- uitdunnen naar afstand (zoals props.js) ----------
  function detail(v) {
    const d = !H.treeDist ? H.chunkDist(v.c) * H.lens() : H.treeDist(H.chunkDist(v.c) * H.lens()); // 105: iso = zoomstand voor alle vakken (zoals props.js) → schuiven wisselt niets
    const f = d < 1800 ? 1 : d < 4000 ? 1 / 3 : 0, cast = d < 1100, lo = !!H.treeLo?.(d); let ch = false;
    for (const im of v.trees) {
      const g = lo ? im.geoLo : im.geoHi; if (im.geometry !== g) { im.geometry = g; ch = true; }
      const n = Math.round(im.full * f); if (im.count !== n) { im.count = n; ch = true; }
      if (im.castShadow !== cast) { im.castShadow = cast; ch = true; }
    }
    const near = d < 2200 && !lo; // dieren en balen: klein → ver weg (laag-model-zoom) verborgen
    for (const im of v.small) {
      const vis = near && im.userData.sOK !== false; if (H.riseVis(im, vis, 2.5)) ch = true;
      if (im.castShadow) { im.castShadow = false; ch = true; } // dieren/balen: te klein voor schaduw (scheelt schaduwpass)
    }
    const fen = near && H.layerOn?.('land') !== false; // C5: hekken/trekker (laag 'land')
    for (const im of v.fence) { if (H.riseVis(im, fen && im.userData.sOK !== false, 1.5)) ch = true; if (im.castShadow) { im.castShadow = false; ch = true; } }
    if (v.wire && v.wire.visible !== fen) { v.wire.visible = fen; ch = true; }
    v.group.visible = d < 6000 && (H.fxOn?.('props') ?? true);
    return ch;
  }
  H.on('detail', () => { let ch = false; for (const v of VAK) ch = detail(v) || ch; if (ch) H.shadowDirty(); });
  H.on('fx', k => { if (k !== 'props') return; for (const v of VAK) detail(v); H.shadowDirty(); });
  H.on('lodpre', () => { let ch = false; for (const v of VAK) ch = detail(v) || ch; if (ch) H.shadowDirty(); }); // 105: zoomstap op de eindstand (kern/tegels.js H.lodPre)
  H.on('season', k => {
    for (const v of VAK) for (const im of [...v.small, ...v.fence]) im.userData.sOK = sOK(im.userData.kind, k);
    for (const v of VAK) detail(v);
    H.shadowDirty();
  });

  function drop(c) {
    const i = VAK.findIndex(v => v.c === c); if (i < 0) return; const v = VAK[i]; VAK.splice(i, 1); // zelfde array (H.farmVak)
    for (const im of [...v.trees, ...v.small, ...v.fence]) { H.treesUndry?.(im); im.dispose(); } // geometrieën (G) zijn gedeeld: niet vrijgeven
    v.wire?.geometry.dispose();
    v.group.parent?.remove(v.group); v.trees.length = v.small.length = v.fence.length = 0; H.shadowDirty?.();
  }
  H.on('unchunk', drop); // B3: vak ontladen
  H.on('layer', k => { if (k !== 'land') return; let ch = false; for (const v of VAK) ch = detail(v) || ch; if (ch) H.shadowDirty(); });
  // data/land.js (hekken, hoogstam) komt ná het eerste beeld: vakken die al gebouwd zijn opnieuw, in stukjes
  if (!LD() && !(NOHEK && NOGAARD)) addEventListener('h3d-land', () => {
    HS = GIDX = null; const todo = H.chunks ? [...H.chunks.values()].filter(c => c.dem) : []; let g = null;
    const tick = () => { const end = performance.now() + 4;
      while (performance.now() < end) { if (!g) { const c = todo.shift(); if (!c) return; if (H.chunks?.get(c.i + '_' + c.j) !== c) continue; drop(c); c.farm = false; g = buildG(c); } if (g.next().done) g = null; }
      setTimeout(tick, 16); };
    tick();
  }, { once: true });
  H.on('chunk', buildG);
  if (H.chunks) for (const c of H.chunks.values()) if (c.dem) build(c); // vakken die er al waren
})();
