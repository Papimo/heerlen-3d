// Zuid-Limburg 3D — kern/post.js: iso-nabewerking (omlijning, kleurfilters, H.addPost-stappen) als WebGPU-RenderPipeline (TSL).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// Fase 3 (v0.23): één codepad. WebGL-nabewerking (rtC/rtN-doelen, postScene, GLSL post/NRM, scroll-hergebruik, zoom als beeld, diepte-prepass, ¼-res gloed,
// MSAA-blit, koepel-lucht bij rijden) is weg; ?webgl = WebGPURenderer met forceWebGL (zelfde TSL).
H.meterEl = () => M.el; // iso/bench.js
// H.addDynamic(obj): bewegend object (voertuigen, ballon …) op laag 1. Eigen pass (GP.dp), op diepte over de scène gelegd
// → animatie kan 'post' teruggeven (geen hele scène-render). Alleen iso; werpt geen schaduw, niet aanklikbaar.
const dyn = new Set();
H.addDynamic = o => {
  if (!dyn.size) scene.traverse(x => { if (x.isLight) x.layers.enable(1); }); // lichten ook in de laag-1-pass (dp)
  o.traverse(x => x.layers.set(1)); scene.add(o); dyn.add(o); redraw(); return o; };
// H.addPost({ gpu, order, enabled, drive, before, gkey }): gpu(c, G) → vec4-node (TSL); c = vorig beeld (lineair), G = hulp (zie gpuInit:
// n/d/at/uv/uvGL/tex/res/time/half/moving/h1/vn/fl). gkey() = vorm van de stap (wissel → ketting opnieuw). before() = vlak vóór de stap
// (camera-uniforms e.d.). drive = ook bij rijden. enabled = false → overgeslagen.
const posts = [];
H.addPost = p => { posts.push(p); posts.sort((a, b) => (a.order || 0) - (b.order || 0)); redraw(); return p; };
// H.addPreScene(fn(camera)): vlak vóór elke iso-scène-render (iso/ground.js tekent daar de grond-mesh in zijn eigen doel)
const preScene = [];
H.addPreScene = fn => { preScene.push(fn); redraw(); };
const dbs = new THREE.Vector2(), clr = new THREE.Color();
const canPost = () => !QS.has('nopost'); H.postOk = canPost; // ?nopost = iso zonder nabewerking (test)
// ---------- Nabewerking als RenderPipeline (TSL) ----------
// Scène 1× als pass met mrt() (kleur + kijknormaal), diepte uit de dieptetextuur (meters = -viewZ, 0 = leeg). Daarna de omlijning/kleurfilters (gpuBase)
// en de stappen uit H.addPost({ gpu: (c, G) => vec4-node, order, enabled, drive, before }) als één TSL-ketting. Stappen die buren van het vorige beeld
// nodig hebben: G.tex(c) (convertToTexture). Ketting opnieuw gebouwd als stappen/vlaggen wisselen (GP.key) → geen select() op dure takken.
// Bewegende laag (H.addDynamic, laag 1) = eigen pass dp (zonder lucht, eigen diepte), op diepte over de scène gelegd → tik met 'post' tekent alleen dp + ketting.
const GP = { pipe: null, sp: null, dp: null, key: '', skip: false, warp: false, dynOn: false, drawn: false, u: null, G: null, Gs: null, still: null, chain: true };
// A1 (?dynpost = oud): ketting (zonder bewegende laag, GP.Gs) → bewaard eindbeeld GP.still (rtt, alleen bijgewerkt bij hele beelden en H.chainDirty);
// daarna één goedkope pass (gpuComp): eindbeeld + bewegende laag met eigen kleurbewerking (gpuGrade), omlijning en stappen met `dyn` (wolkschaduw, vignet).
// Stap zonder dyn/dynOk aan (bv. stijl, pen, weer) → hele ketting zoals vroeger. Tik die alleen 'dyn' teruggeeft (kern/lus.js) = dp + gpuComp; geen omlijning/gloed/wolken/randen op vol scherm.
const DYNPOST = !QS.has('dynpost');
H.chainDirty = () => { GP.chain = true; };
// uniform-node gekoppeld aan een { value }-object (U.uFilm e.d.): getal → per render overgenomen; Vector/Color = zelfde object (gedeeld)
H.tslU = o => { const T = THREE.TSL; return typeof o.value === 'number' ? T.uniform(o.value).onRenderUpdate(() => o.value) : T.uniform(o.value); };
function gpuInit() {
  const T = THREE.TSL, sp = T.pass(scene, camera), dp = T.pass(scene, camera), L0 = new THREE.Layers(), L1 = new THREE.Layers(); L1.set(1);
  sp.setLayers(L0); dp.setLayers(L1);
  sp.setMRT(T.mrt({ output: T.output, normal: T.packNormalToRGB(T.normalView) }));
  dp.setMRT(T.mrt({ output: T.output, normal: T.vec4(T.packNormalToRGB(T.normalView), 1) }));
  for (const t of [sp.getTexture('normal'), dp.getTexture('normal')]) t.minFilter = t.magFilter = THREE.NearestFilter;
  const ub = sp.updateBefore.bind(sp); sp.updateBefore = f => GP.skip ? undefined : ub(f); // alleen-nabewerking-tik: scène niet opnieuw (doel houdt vorige beeld)
  const db = dp.updateBefore.bind(dp); dp.updateBefore = f => { if (!GP.dynOn || GP.warp) return; // bewegende laag: zonder lucht, leeg = alfa 0
    const bg = scene.background; renderer.getClearColor(clr); const ca = renderer.getClearAlpha(); scene.background = null; renderer.setClearColor(0x000000, 0);
    try { db(f); } finally { scene.background = bg; renderer.setClearColor(clr, ca); } };
  const v2 = () => T.uniform(new THREE.Vector2()), f = (x = 0) => T.uniform(x);
  const u = GP.u = { res: v2(), time: f(), half: f(), move: f(), w: f(1), dk: f(), k: f(0.85), pd: f(), post: f(), fog: v2(), near: f(1), far: f(1000), ortho: f(1), dyn: f(), camW: T.uniform(new THREE.Matrix4()),
    ink: T.uniform(H.isoColors.ink), dbg: T.uniform(DBG_U.value), sat: H.tslU(U.uSat), con: H.tslU(U.uCon), bri: H.tslU(U.uBri), warm: H.tslU(U.uWarm), vib: H.tslU(U.uVib), pN: H.tslU(U.uPostN || { value: 5 }), fexp: H.tslU(U.uFExp), fglow: H.tslU(U.uFGlow), wS: f(1), wO: v2() }; // pN: posterstappen (verzoek K, kern/palet.js U.uPostN; 5 = oud)
  const oT = sp.getTextureNode('output'), nT = sp.getTextureNode('normal'), dT = sp.getTextureNode('depth'), dcT = dp.getTextureNode('output'), dnT = dp.getTextureNode('normal'), ddT = dp.getTextureNode('depth');
  const uvOf = (ox, oy) => ox === 0 && oy === 0 ? T.screenUV : T.screenUV.add(T.vec2(ox, T.float(oy).negate()).div(u.res)); // ox/oy in px, +y = omhoog (zoals WebGL)
  const zOf = (t, q) => { const d = t.sample(q), vz = T.select(u.ortho.greaterThan(0.5), T.orthographicDepthToViewZ(d, u.near, u.far), T.perspectiveDepthToViewZ(d, u.near, u.far));
    return T.select(d.lessThan(0.99999), vz.negate(), T.float(0)); };
  GP.tx = { oT, nT, dT, dcT, dnT, ddT, zOf };
  const dynAt = q => { const s = zOf(dT, q), d = zOf(ddT, q); return u.dyn.greaterThan(0.5).and(d.greaterThan(0)).and(s.lessThanEqual(0).or(d.lessThan(s.add(0.5)))); }; // bewegend object vóór de scène (0,5 m speling: padlinten liggen 0,45 m boven de grond)
  const depAt = q => T.select(dynAt(q), zOf(ddT, q), zOf(dT, q)), nAt = q => T.unpackRGBToNormal(T.select(dynAt(q), dnT.sample(q).rgb, nT.sample(q).rgb));
  GP.G = { u, sp, uv: T.screenUV, uvGL: T.vec2(T.screenUV.x, T.screenUV.y.oneMinus()), at: uvOf,
    n: (ox = 0, oy = 0) => nAt(uvOf(ox, oy)), d: (ox = 0, oy = 0) => depAt(uvOf(ox, oy)), nAt, dAt: depAt, scene: q => oT.sample(q),
    dynOver: (c, q) => { const dc = dcT.sample(q); return T.select(dynAt(q), c.mul(dc.a.oneMinus()).add(dc.rgb), c); }, // kleur dp is voorvermenigvuldigd (geblend op alfa 0)
    sky: q => T.texture(skyTex, T.vec2(q.x, q.y.oneMinus())).rgb,
    tex: c => T.convertToTexture(c), res: u.res, time: u.time, half: u.half, moving: u.move, fl: {},
    h1: p => { let q = T.fract(p.xyx.mul(0.1031)); q = q.add(T.dot(q, q.yzx.add(33.33))); return T.fract(q.x.add(q.y).mul(q.z)); }, // hash (zelfde als GLSL h1/sH)
    vn: p => { const i = T.floor(p), f0 = T.fract(p), f = f0.mul(f0).mul(f0.mul(-2).add(3)), h = GP.G.h1; // waardenruis (GLSL vn/sN)
      return T.mix(T.mix(h(i), h(i.add(T.vec2(1, 0))), f.x), T.mix(h(i.add(T.vec2(0, 1))), h(i.add(T.vec2(1, 1))), f.x), f.y); },
    nW: n => u.camW.mul(T.vec4(n, 0)).xyz, // kijknormaal → wereld (cameraWorldMatrix is in de ketting de camera van het schermvlak!)
    toS: c => T.pow(T.max(c, 0), T.vec3(1 / 2.2)), toL: c => T.pow(T.max(c, 0), T.vec3(2.2)) };
  // A1: zelfde hulp zonder bewegende laag (alleen scène-diepte/-normaal) voor de ketting naar het bewaarde eindbeeld
  const sAt = q => zOf(dT, q), snAt = q => T.unpackRGBToNormal(nT.sample(q).rgb);
  GP.Gs = { ...GP.G, n: (ox = 0, oy = 0) => snAt(uvOf(ox, oy)), d: (ox = 0, oy = 0) => sAt(uvOf(ox, oy)), nAt: snAt, dAt: sAt, dynOver: c => c, dynAt: () => T.bool(false) };
  GP.G.dynAt = dynAt;
  GP.sp = sp; GP.dp = dp; GP.pipe = new THREE.RenderPipeline(renderer); GP.cache = new Map();
}
function gpuBase(G, fl) { // = post-fragmentshader (omlijning, Filmisch + gloed, kleurfilters, posterkleuren, inkt, rijmist)
  const T = THREE.TSL, u = G.u, { vec2, vec3, float, mix, max, smoothstep, dot, abs, clamp, pow, select } = T, LUM = vec3(0.2126, 0.7152, 0.0722);
  let c = G.dynOver(G.scene(G.uv).rgb, G.uv);
  const w = u.w, n0 = G.n(), d0 = G.d(), nb = [[w, 0], [w.negate(), 0], [0, w], [0, w.negate()]].map(o => [G.n(...o), G.d(...o)]);
  const nd = nb.reduce((s, [n]) => s.sub(dot(n0, n)), float(4));
  let dd = abs(nb[0][1].add(nb[1][1]).sub(d0.mul(2))).add(abs(nb[2][1].add(nb[3][1]).sub(d0.mul(2))));
  if (fl.drive) { const zf = float(20).div(max(d0, 20)); dd = dd.mul(zf).mul(zf); } // rijcamera: grond loopt niet-lineair weg
  const k = max(smoothstep(0.42, 0.52, nd).mul(u.dbg.x), smoothstep(1.7, 2.1, dd).mul(u.dbg.y));
  if (fl.film) { // Filmisch: gloed op linsters (12 monsters, drempel 0,9), ACES-curve
    const rot = T.fract(T.sin(dot(G.uvGL, vec2(12.9898, 78.233))).mul(43758.5453)).mul(6.2831); let bl = vec3(0);
    for (let i = 0; i < 12; i++) { const an = rot.add(i * 2.39996), r = Math.sqrt((i + 0.5) / 12) * 22;
      bl = bl.add(max(G.scene(G.at(T.cos(an).mul(r), T.sin(an).mul(r))).rgb.sub(0.95), 0)); }
    c = c.add(bl.mul(u.fglow.div(12))); // 2026-12-09: drempel 0,9 → 0,95, sterkte 4 → 2,5 (minder waas)
  }
  c = gpuGrade(c, d0, fl, u);
  const ik = mix(u.ink, vec3(0.03), u.dk);
  if (fl.line === 1) c = mix(c, ik, smoothstep(1.7, 2.1, dd).mul(u.dbg.y).mul(mix(0.45, 0.9, u.dk))); // dun: alleen silhouet
  else if (fl.line === 0) c = mix(c, ik, k.mul(max(u.k, u.dk.mul(0.95)))); // inkt
  if (fl.drive) c = select(d0.greaterThan(0), mix(c, G.sky(G.uv), smoothstep(u.fog.x, u.fog.y, d0)), c); // rijden: mist naar de lucht
  return T.vec4(c, 1);
}
// kleurbewerking per pixel (zonder buren): ACES (Filmisch), verzadiging, kleurkracht, contrast, helderheid/warmte, posterkleuren. Ook voor de bewegende laag (gpuComp).
function gpuGrade(c, d0, fl, u) {
  const T = THREE.TSL, { vec3, mix, max, smoothstep, dot, clamp, pow, select } = T, LUM = vec3(0.2126, 0.7152, 0.0722);
  if (fl.film) {
    const x = c.mul(u.fexp), t = clamp(x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)), 0, 1);
    c = mix(vec3(dot(t, LUM)), t, 1.05); // was 1.15 (samen met look-verzadiging te fel)
  }
  c = max(mix(vec3(dot(c, LUM)), c, u.sat), 0); // verzadiging
  { const lc = max(c, 0), mx = max(lc.r, max(lc.g, lc.b)).add(1e-4), mn = T.min(lc.r, T.min(lc.g, lc.b)), sv = mx.sub(mn).div(mx); // kleurkracht
    const gr = smoothstep(0, 0.2, lc.g.sub(max(lc.r, lc.b)).div(mx)), og = smoothstep(0.02, 0.2, lc.r.sub(lc.g).div(mx)).mul(smoothstep(0.02, 0.25, lc.g.sub(lc.b).div(mx)));
    c = select(u.vib.greaterThan(0), max(mix(vec3(dot(lc, LUM)), lc, u.vib.mul(sv.oneMinus().mul(0.7).add(max(gr, og).mul(0.8))).add(1)), 0), c); }
  c = pow(max(c, 0).div(0.18), vec3(u.con)).mul(0.18); // contrast rond middengrijs
  c = c.mul(u.bri).mul(vec3(u.warm.mul(0.12).add(1), u.warm.mul(0.02).add(1), u.warm.mul(-0.14).add(1))); // helderheid + warmte
  if (fl.poster) { const ps = pow(clamp(c, 0, 1), vec3(1 / 2.2)), pl = dot(ps, vec3(0.299, 0.587, 0.114)), pq = T.floor(pl.mul(u.pN).add(0.5)).div(u.pN);
    c = select(d0.greaterThan(0), pow(clamp(ps.mul(pq.add(0.04)).div(pl.add(0.04)), 0, 1), vec3(2.2)), c); }
  return c;
}
// A1: bewaard eindbeeld + bewegende laag. Alleen pixels met (een buur met) bewegend spul worden bewerkt; rest = eindbeeld.
// 5 punten × (2 diepte + 2 normaal) monsters, omlijning zoals gpuBase over scène+laag samen. Stappen met p.dyn(c, G) (per pixel) gaan over de laag.
function gpuComp(still, G, fl, on) {
  const T = THREE.TSL, u = G.u, { vec3, float, mix, max, smoothstep, dot, abs, select } = T, X = GP.tx, w = u.w;
  // v0.28 zoomwarp: alle monsters via uv·wS + wO (buiten een zoomwarp-beeld 1 / 0 = gewoon); ook de dyn-stappen (wolkschaduw, tilt) krijgen deze G
  const wuv = T.screenUV.mul(u.wS).add(u.wO);
  G = Object.assign({}, G, { uv: wuv, at: (ox, oy) => ox === 0 && oy === 0 ? wuv : wuv.add(T.vec2(ox, T.float(oy).negate()).div(u.res)) });
  const pt = [[0, 0], [w, 0], [w.negate(), 0], [0, w], [0, w.negate()]].map(([ox, oy]) => {
    const q = G.at(ox, oy), s = X.zOf(X.dT, q), d = X.zOf(X.ddT, q), hit = u.dyn.greaterThan(0.5).and(d.greaterThan(0)).and(s.lessThanEqual(0).or(d.lessThan(s.add(0.5))));
    return { q, on: hit, d: select(hit, d, s), n: T.unpackRGBToNormal(select(hit, X.dnT.sample(q).rgb, X.nT.sample(q).rgb)) };
  });
  const [p0, ...nb] = pt, near = nb.reduce((a, p) => a.or(p.on), p0.on), sc = still.sample(G.uv).rgb;
  const dc = X.dcT.sample(G.uv), a = dc.a;
  let c = gpuGrade(dc.rgb.div(max(a, 1e-3)), p0.d, fl, u);
  for (const p of on) if (p.dyn) c = p.dyn(T.vec4(c, 1), G, p).rgb;
  c = select(p0.on, mix(sc, c, T.clamp(a, 0, 1)), sc);
  const nd = nb.reduce((s, p) => s.sub(dot(p0.n, p.n)), float(4));
  let dd = abs(nb[0].d.add(nb[1].d).sub(p0.d.mul(2))).add(abs(nb[2].d.add(nb[3].d).sub(p0.d.mul(2))));
  if (fl.drive) { const zf = float(20).div(max(p0.d, 20)); dd = dd.mul(zf).mul(zf); }
  const k = max(smoothstep(0.42, 0.52, nd).mul(u.dbg.x), smoothstep(1.7, 2.1, dd).mul(u.dbg.y)), ik = mix(u.ink, vec3(0.03), u.dk);
  if (fl.line === 1) c = mix(c, ik, smoothstep(1.7, 2.1, dd).mul(u.dbg.y).mul(mix(0.45, 0.9, u.dk)));
  else if (fl.line === 0) c = mix(c, ik, k.mul(max(u.k, u.dk.mul(0.95))));
  if (fl.drive) c = select(p0.d.greaterThan(0), mix(c, G.sky(G.uv), smoothstep(u.fog.x, u.fog.y, p0.d)), c);
  return T.vec4(select(near, c, sc), 1);
}
// ?oudpijp = oud: één RenderPipeline, bij elke sleutelwissel de hele eindshader opnieuw bouwen. Nu: per sleutel bewaard (max PIJP_MAX, oudste weg).
const OUDPIJP = QS.has('oudpijp'), PIJP_MAX = 4, WO = !QS.has('oudwarpstill') && (!QS.has('nozoomwarp') || !QS.has('nopanwarp')); // ?oudwarpstill: zonder A1 geen bewaard beeld (= geen warp, zoals vóór R5)
function gpuPipe(full) {
  if (!GP.sp) gpuInit();
  const u = GP.u; renderer.getDrawingBufferSize(dbs);
  GP.sp.camera = GP.dp.camera = camera; camera.updateMatrixWorld();
  GP.dynOn = false; for (const o of dyn) if (o.visible) { GP.dynOn = true; break; } u.dyn.value = GP.dynOn ? 1 : 0;
  const ppm = dbs.y / (2 * isoHalf()), dk = inkW > 1 && (driveCam || ppm >= 4) ? 1 : 0;
  u.res.value.copy(dbs); u.w.value = dk ? 2 : 1; u.dk.value = dk; u.k.value = driveCam ? 0.75 : 0.85 * Math.min(1, 0.4 + ppm * 0.3);
  u.pd.value = driveCam ? 1 : 0; u.post.value = iso ? 1 : 0; u.fog.value.set(driveCam ? DRV_FAR * 0.45 : 0, driveCam ? DRV_FAR * 0.95 : 0);
  u.near.value = camera.near; u.far.value = camera.far; u.ortho.value = camera.isOrthographicCamera ? 1 : 0; u.camW.value.copy(camera.matrixWorld);
  u.time.value = performance.now() / 1000; u.half.value = isoHalf(); u.move.value = moveNow ? 1 : 0; u.ink.value = H.isoColors.ink;
  const on = posts.filter(p => p.gpu && p.enabled !== false && (!driveCam || p.drive)); for (const p of on) p.before?.();
  const fl = { film: U.uFilm.value > 0.5, line: U.uLine.value < 0.5 ? 0 : U.uLine.value < 1.5 ? 1 : 2, poster: iso, drive: !!driveCam };
  const key = on.map(p => posts.indexOf(p) + ':' + (p.gkey?.() ?? '')).join() + JSON.stringify(fl); // gkey = stap-eigen vorm (bv. stijl-id)
  if (key !== GP.key) {
    GP.warp = false; // nieuwe ketting = scène toch opnieuw
    const a1 = DYNPOST && on.every(p => p.dyn || p.dynOk), G = a1 ? GP.Gs : GP.G; // A1 alleen als elke stap iets voor de bewegende laag heeft (dyn) of hem mag overslaan (dynOk); anders (stijl, pen, weer …) oude weg
    GP.G.fl = GP.Gs.fl = fl; let c = gpuBase(G, fl); for (const p of on) c = p.gpu(c, G, p);
    const hit = OUDPIJP ? null : GP.cache.get(key);
    if (hit) { GP.cache.delete(key); GP.cache.set(key, hit); GP.pipe = hit.pipe; GP.still = hit.still; GP.wo = hit.wo; } // v0.27 G: al gebouwd → wisselen, niet opnieuw bouwen (iso/laden.js zet zijn stap steeds aan/uit: 12× ±26 ms per bench)
    else {
      if (OUDPIJP && GP.still) { GP.still.dispose(); GP.still = null; }
      if (!OUDPIJP) { GP.pipe = new THREE.RenderPipeline(renderer); GP.still = null; }
      GP.wo = false;
      if (a1) { GP.still = THREE.TSL.rtt(c, null, null, { autoUpdate: false }); GP.still.name = 'eindbeeld'; c = gpuComp(GP.still, GP.G, fl, on); }
      else if (WO) { GP.still = THREE.TSL.rtt(c, null, null, { autoUpdate: false }); GP.still.name = 'eindbeeld-w'; GP.wo = true; // R5 B1: zonder A1 (stap zonder dyn/dynOk, bv. iso/stijl.js = standaard-look Strakke lijn) toch een bewaard eindbeeld voor de warp
        c = THREE.TSL.vec4(GP.still.sample(THREE.TSL.screenUV.mul(GP.u.wS).add(GP.u.wO)).rgb, 1); }
      GP.pipe.outputNode = c; GP.pipe.needsUpdate = true;
      if (!OUDPIJP) { GP.cache.set(key, { pipe: GP.pipe, still: GP.still, wo: GP.wo }); if (GP.cache.size > PIJP_MAX) { const [k0, e] = GP.cache.entries().next().value; GP.cache.delete(k0); e.still?.dispose(); e.pipe.dispose?.(); } }
    }
    GP.key = key; GP.skip = false; GP.chain = true;
  } else GP.skip = !full && GP.drawn;
  if (GP.still && (full || GP.chain || !GP.drawn || (GP.wo && !GP.warp))) GP.still.textureNeedsUpdate = true; // wo: alleen-post-tik (bewegende laag) zit ín de ketting → ook bijwerken // A1: ketting opnieuw; anders alleen dp + gpuComp
  const scn = !GP.skip; if (scn) { u.wS.value = 1; u.wO.value.set(0, 0); } // scène vers getekend: geen warp
  GP.pipe.render(); GP.drawn = true; GP.skip = false; GP.chain = false;
  if (scn) { zwSnap(); ZW.N++; }
}
// ---------- v0.28 zoomwarp (?nozoomwarp = uit): zoomstap in iso (fly.zfx: ortho, zelfde draaiing) = beeld alleen geschaald + verschoven →
// om het andere beeld geen scène/grond/bewegende laag tekenen maar het bewaarde eindbeeld (GP.still) via uv·wS + wO in gpuComp (zoomvervaging maskeert de randen).
// CPU (three renderObject/bundels) was de rem bij uitzoomen (±16,5 ms/beeld), GPU maar ±10 ms.
// R5 B1 pan-warp (?nopanwarp = uit): schuiven in iso (geen fly, zelfde zoom + draaiing) = zuivere 2D-verschuiving (ortho) → zelfde truc, verschuiving
// afgerond op hele pixels (anders is elk tussenbeeld half-pixel wazig = flikkerende lijnen). Nieuw blootgekomen rand = 1 beeld uitgesmeerd (klem); bij een
// verschuiving > PW_MAX px (snel uitglijden) toch echt tekenen. HTML-pins/labels volgen de echte camera = zelfde stand als het verschoven beeld.
const ZW = { on: !QS.has('nozoomwarp'), pan: !QS.has('nopanwarp'), test: QS.has('zwtest'), n: 0, cam: null, zoom: 1, q: new THREE.Quaternion(), a: new THREE.Vector3(), b: new THREE.Vector3(), p: new THREE.Vector3(), N: 0, W: 0 };
const PW_MAX = +(QS.get('pwmax') || 48);
const ZWY = {}; // meting: waarom geen warp
H.warpStat = () => ({ echt: ZW.N, warp: ZW.W, still: !!GP.still, zwaar: posts.filter(p => p.gpu && p.enabled !== false && !p.dyn && !p.dynOk).map(p => p.order), nee: ZWY }); // meting: beelden echt / verschoven, stappen die A1 (en dus warp) blokkeren
function zwSnap() { if (camera !== ortho) { ZW.cam = null; return; } (ZW.cam ||= ortho.clone()).copy(ortho); ZW.cam.updateMatrixWorld(); ZW.zoom = ortho.zoom; ZW.q.copy(ortho.quaternion); ZW.p.copy(ortho.position); }
function zwPick(full) {
  const zoom = ZW.on && !!fly?.zfx, pan = ZW.pan && !fly && !intro && moveNow && ZW.cam && ortho.zoom === ZW.zoom && ortho.position.distanceToSquared(ZW.p) > 1e-6;
  if (!full || !(zoom || pan) || camera !== ortho || driveCam || !GP.still || !GP.drawn || !ZW.cam) { if (moveNow) { const k = !full ? 'full' : !(zoom || pan) ? (fly ? 'fly' : intro ? 'intro' : !ZW.cam ? 'nocam' : ortho.zoom !== ZW.zoom ? 'zoomwissel' : ortho.position.distanceToSquared(ZW.p) <= 1e-6 ? 'stilpos' : 'stil') : !GP.still ? 'still' : 'cam'; ZWY[k] = (ZWY[k] || 0) + 1; } ZW.n = 0; return false; }
  if (++ZW.n % 2 && !ZW.test) return false; // 1e, 3e, … beeld van de zoom/pan echt tekenen (?zwtest: alleen het 1e → controle: pins moeten op hun plek blijven)
  const s = ZW.zoom / ortho.zoom; if (s > 1.25 || s < 0.8 || Math.abs(ortho.quaternion.dot(ZW.q)) < 0.999999) return false;
  camera.updateMatrixWorld(); ZW.a.copy(controls.target).project(camera); ZW.b.copy(controls.target).project(ZW.cam); // zelfde wereldpunt nu / in het bewaarde beeld
  const u = GP.u; let ox = 0.5 + 0.5 * ZW.b.x - (0.5 + 0.5 * ZW.a.x) * s, oy = 0.5 - 0.5 * ZW.b.y - (0.5 - 0.5 * ZW.a.y) * s; // screenUV: y omlaag
  if (!zoom) { const rx = u.res.value.x, ry = u.res.value.y; ox = Math.round(ox * rx); oy = Math.round(oy * ry); // pan: hele pixels (scherp)
    if (!ZW.test && Math.hypot(ox, oy) > PW_MAX * (rx / innerWidth || 1)) return false; // te ver geschoven: rand te breed → echt tekenen
    ox /= rx; oy /= ry; }
  u.wS.value = s; u.wO.value.set(ox, oy); ZW.W++;
  return true;
}
// Scène + nabewerking via RenderPipeline (gpuPipe); GPU-tijd via timestamp-queries (meter P). full = false: alleen nabewerking (scène hergebruikt)
function gpuDraw(full = true) {
  if (!H.gpuReady) return; // renderer.init() loopt nog (kern/pand.js); daarna redraw()
  if (renderer.shadowMap.needsUpdate) { if (H.shOn !== false) sun.shadow.needsUpdate = true; renderer.shadowMap.needsUpdate = false; }
  const pp = isoCam() && !QS.has('nopost');
  if (pp && zwPick(full)) { full = false; GP.warp = true; } // v0.28: tussenbeeld zoomstap = vorig beeld geschaald (geen grond-pass, scène, bewegende laag)
  if (isoCam() && preScene.length && (full || !pp || !GP.drawn)) for (const fn of preScene) fn(camera); // grond-pass (iso/ground.js gPass) e.d.; niet bij alleen-nabewerking (scène hergebruikt)
  camera.layers.enable(1); // bewegende laag tekent gewoon mee (geen los doel)
  if (pp) gpuPipe(full); else renderer.render(scene, camera);
  GP.warp = false;
  camera.layers.set(0);
  H.gpuTs?.('beeld'); // meter P + iso/bench.js: alle render-tijden van dit beeld (kern/lus.js)
}
function draw() { gpuDraw(true); } // kern/toetsen.js; alleen-nabewerking loopt via runPosts (kern/scroll.js)
const bakedFor = h => iso && !driveCam && H.bakeReady === true && h > 400 && !QS.has('nobaked') ? 1 : 0; // A2: stand 700/2200 = gebakken zonschaduw (kern/toetsen.js)

// ---------- Zoomvervaging (scrollzoom, fly.zfx): radiaal vervagen rond het vaste punt van de zoom, sterkst halverwege; laatste beeld scherp (fly = null vóór draw) ----------
// ?nozoomblur = uit. Sterkte s = sin(π t) · min(0,12, 0,08·|ln(hb/ha)|): grotere zoomstap = meer vervaging.
const ZB = { s: { value: 0 }, c: { value: new THREE.Vector2(0.5, 0.5) } }, zbW = new THREE.Vector3(), zbV = new THREE.Vector3();
function zbG(c, G) {
  const T = THREE.TSL, { vec4, float, select } = T, s = H.tslU(ZB.s), ce = T.uniform(ZB.c.value), tx = G.tex(c), N = 5; // 2N+1 monsters
  // symmetrisch (schaal 1 ± s/2): zwaartepunt blijft op zijn plek → labels/pins (HTML) lopen gelijk; eenzijdig (naar het midden) leek het beeld tot ±6% verschoven
  let a = c.rgb; for (let i = 1; i <= N; i++) for (const sg of [1, -1]) a = a.add(tx.sample(ce.add(G.uv.sub(ce).mul(float(1).add(s.mul(sg * 0.5 * i / N))))).rgb);
  return vec4(select(s.greaterThan(0.002), a.div(2 * N + 1), c.rgb), 1);
}
let zbOn = QS.has('nozoomblur'); on('terrain', () => { if (zbOn) return; zbOn = true; H.addPost({ gpu: zbG, dynOk: true, order: 22, before() { // altijd aan (sterkte 0 buiten zoomen): aan/uit = nieuwe sleutel = hele ketting opnieuw compileren → ±1 s geen beelden bij de eerste zoom
  if (!fly?.zfx || fly.hb === undefined) { ZB.s.value = 0; return; }
  const t = Math.min(1, (performance.now() - fly.t0) / fly.ms);
  ZB.s.value = Math.sin(Math.PI * t) * Math.min(0.12, 0.08 * Math.abs(Math.log(fly.hb / fly.ha)));
  if (!fly.zc) { // vast punt: a + p·ha = b + p·hb (zoom naar de muis schuift het doel mee)
    const dh = fly.ha - fly.hb; fly.zc = Math.abs(dh) < 1e-3 ? fly.b.clone() : zbW.copy(fly.b).sub(fly.a).multiplyScalar(fly.ha / dh).add(fly.a).clone();
  }
  zbV.copy(fly.zc).project(camera);
  ZB.c.value.set(Math.min(1, Math.max(0, zbV.x * 0.5 + 0.5)), Math.min(1, Math.max(0, 0.5 - zbV.y * 0.5)));
} }); });
