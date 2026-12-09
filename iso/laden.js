// Mooi laden (iso), nabewerking: niet-geladen vakken als lijntekening die inkleurt + wolkendek van de intro. Ontwerp design/11_laden.html
// (optie "Niet geladen" 3 = papier + potloodraster 100 m → inktlijnen → aquarel-invulling, ±1,3 s per vak; "Eerste beeld" 1+2 = wolkendek uAll).
// Voortgang per km-vak in een kleine textuur (1 texel per vak, lineair gefilterd = zachte rand); vakken buiten de gemeente = altijd onthuld.
// Wereldpositie per pixel uit de diepte (G.d) en de ortho-camera. Stap staat alleen aan zolang er in beeld iets onthult of de intro loopt.
// Haakt in via H3D: addPost, animate, on('terrain'), loadState, introCover, camera, controls, areaInfo.
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null;
  if (!H) return;
  const REV_S = 1.3; // s van lijntekening naar volle kleur (wolken trekken in de eerste ±0,6 s weg)
  const G_WAIT = 8; // s: grond/panden na zoveel tijd nog niet klaar (geen iso/ground.js, fout) → toch onthullen

  let grid = null, tex, data, post, cover = 0;
  const pend = new Map(); // texel → starttijd (s) onthullen (= grond geschilderd)
  const terr = new Map(); // texel → tijd (s) terrein binnen, grond nog niet
  const cells = []; // { k, box } van vakken in de gemeente die nog niet helemaal onthuld zijn
  const now = () => performance.now() / 1000;
  const fr = new THREE.Frustum(), M4 = new THREE.Matrix4(), camW = new THREE.Matrix4(), hv = new THREE.Vector2(1, 1), pg = new THREE.Vector4();

  function init() {
    const a = H.areaInfo; if (!a || !a.chunks?.length) return false;
    const all = a.full?.chunks || a.chunks; // A2: raster over het hele gebied (ook uitgezette gemeenten), zodat aanzetten zonder herladen past
    const is = all.map(c => c[0]), js = all.map(c => c[1]), km = a.km, O = a.origin;
    const i0 = Math.min(...is) - 1, j0 = Math.min(...js) - 1, W = Math.max(...is) - i0 + 2, Hh = Math.max(...js) - j0 + 2;
    grid = { i0, j0, W, H: Hh, km, O };
    data = new Uint8Array(W * Hh * 4).fill(255);
    for (const [i, j] of a.chunks) addCell(i, j);
    tex = new THREE.DataTexture(data, W, Hh); tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.needsUpdate = true;
    // texel-middens = vakmiddens: uv = (RD/km − i0 − 0,5 + 0,5) / W → (wereld-x/km + O/km − i0) / W
    pg.set(O[0] / km - i0, O[1] / km - j0, 1 / (W * km), 1 / (Hh * km)); pg.x *= km; pg.y *= km;
    LU.uInk.value = H.isoColors?.ink || new THREE.Color('#2a2420');
    post = H.addPost({ gpu: ladenG, dynOk: true, order: 5, before, enabled: true }); // dynOk: bewegende laag mag over papier (kern/post.js A1)
    H.animate(tick, 'laden');
    return true;
  }

  const known = new Set(); // vakken die ooit een cel kregen
  function addCell(i, j) {
    known.add(i + '_' + j);
    const { i0, j0, W, km, O } = grid, k = (j - j0) * W + (i - i0), x0 = i * km - O[0], z1 = -(j * km - O[1]);
    data[k * 4] = 0;
    cells.push({ k, key: i + '_' + j, box: new THREE.Box3(new THREE.Vector3(x0, 40, z1 - km), new THREE.Vector3(x0 + km, 700, z1)) /* t/m wolkenhoogte */ });
  }
  // A2: gemeente aan/uit zonder herladen → nieuwe vakken als papier erbij; vakken die eraf gaan niet meer meetellen (texel blijft zoals hij was)
  H.on('gem', a => {
    if (!grid) return;
    const on = new Set(a.chunks.map(([i, j]) => i + '_' + j));
    for (const key of [...known]) if (!on.has(key)) { // eraf: geen papier meer (zoals bij uitgezet starten), weer aan = opnieuw onthullen
      known.delete(key); const n = cells.findIndex(c => c.key === key), [i, j] = key.split('_').map(Number), k = (j - grid.j0) * grid.W + (i - grid.i0);
      if (n >= 0) cells.splice(n, 1);
      data.fill(255, k * 4, k * 4 + 4); pend.delete(k); terr.delete(k);
    }
    for (const [i, j] of a.chunks) if (!known.has(i + '_' + j)) addCell(i, j);
    tex.needsUpdate = true; H.redraw?.();
  });

  const LU = { uAll: { value: 0 }, uGY: { value: 120 }, uCY: { value: 440 }, uInk: { value: null } }; // uAll = wolkendek intro, uGY/uCY = grond-/wolkenhoogte

  // TSL-stap (kern/post.js gpuPipe); fw = kijkrichting (in before)
  const fw = new THREE.Vector3();
  function ladenG(c, G) {
    const T = THREE.TSL, { vec2, vec3, vec4, float, mix, max, min, smoothstep, dot, abs, clamp, select, fract, floor } = T, u = LU, n = o => H.tslU(o);
    const camWU = T.uniform(camW), hvU = T.uniform(hv), pgU = T.uniform(pg), all = n(u.uAll), gy = n(u.uGY), cy = n(u.uCY), ink = T.uniform(u.uInk.value), F = T.uniform(fw), tP = T.texture(tex);
    const fbm = p => { let s = float(0), a = 0.5; for (let i = 0; i < 5; i++) { s = s.add(G.vn(p).mul(a)); p = p.mul(2.03).add(vec2(1.7, 9.2)); a *= 0.5; } return s.div(0.97); };
    const uv = G.uvGL, dep = G.d(), P0 = camWU.mul(vec4(uv.mul(2).sub(1).mul(hvU), 0, 1)).xyz;
    const W = select(dep.greaterThan(0), P0.add(F.mul(dep)), P0.add(F.mul(gy.sub(P0.y).div(F.y))));
    const p = tP.sample(vec2(W.x.add(pgU.x).mul(pgU.z), pgU.y.sub(W.z).mul(pgU.w))).r; // 0 = niet geladen … 1 = onthuld
    let o = c.rgb;
    { // papier → inktlijnen → aquarel
      const nn = fbm(W.xz.div(160)), fill = smoothstep(nn.mul(0.55).add(0.2), nn.mul(0.55).add(0.3), p);
      const gq = W.xz.div(100), g = abs(fract(gq.add(0.5)).sub(0.5)).div(T.fwidth(gq));
      let paper = vec3(0.965, 0.94, 0.88).mul(G.h1(floor(T.screenCoordinate.xy.div(2))).mul(0.04).add(0.97));
      paper = mix(paper, vec3(0.62, 0.66, 0.72), clamp(min(g.x, g.y), 0, 1).oneMinus().mul(0.35).mul(p.oneMinus()));
      const lum = dot(o, vec3(0.3, 0.59, 0.11)), has = dep.greaterThan(0).and(p.greaterThan(0.01));
      let sk = select(has, paper.mul(smoothstep(0.35, 0.8, lum).mul(0.14).add(0.86)), paper);
      const n0 = G.n(), nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(q => [G.n(...q), G.d(...q)]);
      const nd = nb.reduce((s, [m]) => s.sub(dot(n0, m)), float(4)), dd = abs(nb[0][1].add(nb[1][1]).sub(dep.mul(2))).add(abs(nb[2][1].add(nb[3][1]).sub(dep.mul(2))));
      sk = select(has, mix(sk, ink, max(smoothstep(0.42, 0.52, nd), smoothstep(1.7, 2.1, dd)).mul(0.8).mul(smoothstep(0.01, 0.15, p))), sk);
      o = select(p.lessThan(0.999), mix(sk, o, fill), o);
    }
    { // wolkendek: intro (uAll) of boven nog niet onthulde vakken
      const C = P0.add(F.mul(cy.sub(P0.y).div(F.y))), pc = tP.sample(vec2(C.x.add(pgU.x).mul(pgU.z), pgU.y.sub(C.z).mul(pgU.w))).r;
      const cov = max(all, smoothstep(0, 0.45, pc).oneMinus());
      const q = C.xz.div(340).add(vec2(G.time.mul(0.018), G.time.mul(0.007)));
      const nn = fbm(q), th = cov.mul(-1.18).add(1.02), aC = smoothstep(th, th.add(0.06), nn), n2 = fbm(q.add(vec2(-0.05, 0.05)));
      let cc = mix(vec3(0.72, 0.77, 0.85), vec3(1.0, 0.993, 0.975), clamp(nn.sub(n2).mul(7).add(0.55), 0, 1));
      cc = mix(cc, vec3(1), smoothstep(th.add(0.06), th.add(0.35), nn).mul(0.35));
      const sh = smoothstep(th.sub(0.1), th.add(0.02), fbm(q.add(vec2(0.12, -0.1)))).mul(0.28).mul(aC.oneMinus());
      o = select(cov.greaterThan(0), mix(o.mul(sh.oneMinus()), cc, aC), o);
    }
    return vec4(o, 1);
  }
  function before() {
    const cam = H.camera(), u = LU;
    if (!cam?.isOrthographicCamera) return;
    cam.updateMatrixWorld(); camW.copy(cam.matrixWorld); fw.setFromMatrixColumn(camW, 2).normalize().negate();
    hv.set((cam.right - cam.left) / (2 * cam.zoom), (cam.top - cam.bottom) / (2 * cam.zoom));
    const t = H.controls?.target; if (t) { u.uGY.value = t.y; u.uCY.value = t.y + 320; }
    u.uAll.value = cover = H.introCover?.() || 0;
  }

  function tick() {
    if (!grid) return 'none';
    let ch = false;
    const t = now();
    for (const [k, t0] of terr) if (t - t0 > G_WAIT) start(k);
    for (const [k, t0] of pend) {
      const p = Math.min(1, (t - t0) / REV_S), v = Math.round(p * 255);
      if (data[k * 4] !== v) { data[k * 4] = v; ch = true; }
      if (p >= 1) pend.delete(k);
    }
    if (ch) tex.needsUpdate = true;
    // aan zolang er in beeld iets niet onthuld is of de wolken nog (deels) dicht zijn
    const cam = H.camera();
    let need = (H.introCover?.() || 0) > 0 || cover > 0;
    if (!need && cam?.isOrthographicCamera) {
      cam.updateMatrixWorld(); M4.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(M4);
      for (const e of cells) if (data[e.k * 4] < 255 && fr.intersectsBox(e.box)) { need = true; break; }
    }
    const was = post.enabled !== false;
    post.enabled = need;
    if (was !== need) { H.redraw(); return 'post'; }
    return need ? 'post' : 'none'; // ook stil wachten: wolken drijven door
  }

  // onthullen pas als de grond geschilderd is (iso/ground.js 'ground') én de panden er staan ('chunk'); terrein alleen = papier + wolken blijven
  const kOf = c => (c.j - grid.j0) * grid.W + (c.i - grid.i0);
  const gOk = new Set(), bOk = new Set();
  const sOk = new Set(), keyOf = new Map(); // sOk: schaduw gebakken (iso/bake.js 'baked'); zonder bakken (H.bakeCan false) niet wachten
  function start(k) {
    terr.delete(k); if (data[k * 4] === 0 && !pend.has(k)) pend.set(k, now());
    const c = H.chunks.get(keyOf.get(k)); if (c) H.startGrow?.(c); // panden groeien pas nu (wachtten onder de wolken)
  }
  function check(k) { if (gOk.has(k) && bOk.has(k) && (sOk.has(k) || !H.chunks.get(keyOf.get(k))?.growWait)) start(k); }
  H.on('terrain', c => {
    if (!grid && !init()) return;
    const k = kOf(c);
    if (H.groundReady?.(c)) gOk.add(k);
    if (data[k * 4] === 0 && !pend.has(k) && !terr.has(k)) terr.set(k, now());
    check(k);
  });
  H.on('ground', c => { if (grid || init()) { const k = kOf(c); gOk.add(k); check(k); } });
  H.on('chunk', c => { if (grid || init()) { const k = kOf(c); keyOf.set(k, c.i + '_' + c.j); bOk.add(k); check(k); if (pend.has(k) || data[k * 4] > 0) H.startGrow?.(c); } }); // al onthuld (G_WAIT): meteen groeien
  H.on('unchunk', c => { // B3: vak ontladen (onthuld-stand data[] blijft: herladen groeit meteen, geen wolkenreveal opnieuw)
    if (!grid) return; const k = kOf(c); gOk.delete(k); bOk.delete(k); sOk.delete(k); terr.delete(k); // wachtvlaggen weg: bij herladen weer wachten op grond/panden/schaduw van het NIEUWE vak
  });
  H.on('baked', c => { if (grid || init()) { const k = kOf(c); sOk.add(k); check(k); } });
})();
