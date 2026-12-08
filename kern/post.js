// Zuid-Limburg 3D — kern/post.js: iso-nabewerking (omlijning, gloed), zoomen als beeld-schaal.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Iso-nabewerking: omlijning uit normaal + diepte (2e render met NRM), dan op het scherm ----------
let useMRT = false, rtC, rtN, RTS = {}, rtS = new THREE.Vector2(4, 4), NRM, post, postScene, postCam, pq, rtA, rtB, rtD, rtDN;
H.useMRT = () => useMRT; H.meterEl = () => M.el; // iso/bench.js
// H.addDynamic(obj): bewegend object (voertuigen, ballon …) op laag 1. Wordt los getekend (kleur + NRM) en in de omlijning op diepte over het
// bewaarde scènebeeld gelegd → animatie kan 'post' teruggeven (geen hele scène-render). Alleen iso; werpt geen schaduw, niet aanklikbaar.
const dyn = new Set(), dynLights = [];
H.addDynamic = o => {
  if (!dyn.size) scene.traverse(x => { if (x.isLight) { x.layers.enable(1); dynLights.push(x); } }); // 97: dezelfde lichten tekenen in dynScene mee
  o.traverse(x => x.layers.set(1)); scene.add(o); dyn.add(o); redraw(); return o;
};
// H.addPost({ material, order, enabled, still, timed }): (still = hangt niet van tijd/animatie af → mag gecachet worden; timed = tijdsafhankelijk, mag achter still-stappen; geen van beide = onbekend, nooit gecachet na zichzelf) extra beeldstap na de omlijning (alleen iso). material = THREE.ShaderMaterial met uniform tIn (vorig beeld, lineair);
// vult indien aanwezig ook tN (G-buffer: lezen met gFetch(tN, p) uit H.NRM_GLSL → x = normaalcode (nrmUnpack), y = diepte; 0 = leeg), uRes (Vector2, px), uTime (s), uHalf (zichtbare halve hoogte, m).
// before() (optioneel) = vlak vóór de stap aanroepen (bv. camera-uniforms bijwerken, ook bij beelden zonder animate-tik).
// De laatste stap tekent op het scherm → fragment shader altijd eindigen met #include <colorspace_fragment>. enabled = false → overgeslagen.
// WebGPU (H.GPU): i.p.v. material een functie gpu(c, G) → vec4-node (TSL); c = vorig beeld (lineair), G = hulp (zie gpuInit: n/d/at/uv/uvGL/tex/res/time/half/moving/h1/vn/fl). gkey() = vorm van de stap (wissel → ketting opnieuw). Zonder gpu → overgeslagen.
const posts = [];
H.addPost = p => { posts.push(p); posts.sort((a, b) => (a.order || 0) - (b.order || 0)); redraw(); return p; };
// H.addPreScene(fn(camera)): vlak vóór elke iso-scène-render (iso/ground.js tekent daar de grond-mesh in zijn eigen doel)
const preScene = [];
H.addPreScene = fn => { preScene.push(fn); redraw(); };
const dbs = new THREE.Vector2(), clr = new THREE.Color();
// kleur (sRGB8: 4 B/px i.p.v. 8 bij half-float; hardware codeert/decodeert, dus geen banden in donker; >1 wordt wel afgekapt)
// + normaal/diepte (84: RGBA8, ?no84 = RG32F; zie NRM_GLSL); NearestFilter: gepakte normaal mag niet geïnterpoleerd worden
const COL = { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace };
function makeTargets() {
  const nOpt = { type: G84 ? THREE.UnsignedByteType : THREE.FloatType, format: G84 ? THREE.RGBAFormat : THREE.RGFormat, colorSpace: THREE.NoColorSpace, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
  if (useMRT) { const c = H.mrt(4, 4, 2, COL), t = c.textures[1]; Object.assign(t, nOpt); delete t.depthBuffer; return { c, n: { texture: t, setSize() {} } }; }
  return { c: new THREE.WebGLRenderTarget(4, 4, COL), n: new THREE.WebGLRenderTarget(4, 4, nOpt) };
}
// iso-omlijning vraagt float32-doelen + highp in de fragmentshader (normaal zit exact in 24 bits gepakt, diepte in meters).
// Veel telefoons kunnen dat niet → ruis → strepen. Dan iso zonder nabewerking (cel-look blijft, geen inktlijnen/wolken/tilt). ?nopost = forceren (test)
let postOk = null;
function canPost() {
  if (postOk !== null) return postOk;
  if (H.GPU) return postOk = !QS.has('nopost'); // WebGPU: nabewerking via gpuPipe (TSL), geen float/highp-toets nodig
  if (H.PROEF) return postOk = false; // ?proefwebgl: geen nabewerking
  const gl = renderer.getContext(), hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  // 84: G-buffer is RGBA8 (geheel getal, exact) → alleen nog half-float voor gloed/MSAA nodig
  postOk = !QS.has('nopost') && renderer.capabilities.isWebGL2 && (G84 ? !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float')) : !!gl.getExtension('EXT_color_buffer_float')) && !!hp && hp.precision >= 23;
  if (!postOk) console.info('heerlen-3d: iso zonder nabewerking (float32/highp ontbreekt of ?nopost)');
  return postOk;
}
H.postOk = () => canPost();
// ?noaa = oude weg (canvas met eigen MSAA). Canvas heeft geen MSAA meer (perf 91): niet-iso (plat/3D/rondkijken/rijden) en iso-zonder-nabewerking tekenen
// naar een MSAA-doel (4 samples, WebGL2; half-float lineair) en daarna één schermvullende kopie met sRGB-codering (geen tone mapping in de app).
let rtM = null, blitQ = null, blitScene, blitCam; const dbsM = new THREE.Vector2();
function renderMsaa() {
  if (QS.has('noaa')) { renderer.render(scene, camera); return; }
  renderer.getDrawingBufferSize(dbsM);
  if (!rtM) {
    const gl = renderer.getContext(), f16 = renderer.capabilities.isWebGL2 && !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
    rtM = new THREE.WebGLRenderTarget(4, 4, { samples: renderer.capabilities.isWebGL2 ? 4 : 0, type: f16 ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: true, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    blitCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); blitScene = new THREE.Scene();
    blitQ = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ uniforms: { tC: { value: rtM.texture } }, depthTest: false, depthWrite: false, toneMapped: false,
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: 'uniform sampler2D tC; varying vec2 vUv;\nvoid main(){\n gl_FragColor = vec4(texture2D(tC, vUv).rgb, 1.);\n#include <colorspace_fragment>\n}' }));
    blitQ.frustumCulled = false; blitScene.add(blitQ);
  }
  if (rtM.width !== dbsM.x || rtM.height !== dbsM.y) rtM.setSize(dbsM.x, dbsM.y);
  renderer.setRenderTarget(rtM); renderer.render(scene, camera);
  renderer.setRenderTarget(null); renderer.render(blitScene, blitCam);
}
// 92: gloed (E Filmisch) op ¼ resolutie: drempel + 4 bilineaire taps (4×4 px gemiddeld) → 2× 9-tap blur (σ ≈ 11 px op volle res, ≈ oude straal 22 px). Eén keer per scène-render
// (draw → postFresh), niet per wolkentik. Half-float lineair (waarden 0…0,1). ?noglow4 = oude lus van 12 tikken op volle resolutie in de post-shader.
const GLOW4 = !QS.has('noglow4'), SPLIT = !QS.has('nopostsplit'); let rtK = null, kKey = ''; // SPLIT = 82: cache van niet-tijdsafhankelijke post-stappen (zie runPosts)
const GLOWK = QS.has('glow') ? +QS.get('glow') : 1.6;
let rtG1 = null, rtG2 = null, glowDown, glowBlur, glowHave = false, postFresh = true;
function makeGlow() {
  const w = Math.max(1, Math.round(rtS.x / 4)), h = Math.max(1, Math.round(rtS.y / 4));
  if (!rtG1) {
    const o = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, colorSpace: THREE.NoColorSpace, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false };
    rtG1 = new THREE.WebGLRenderTarget(w, h, o); rtG2 = rtG1.clone();
    const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }', K = [0, 1, 2, 3, 4].map(i => Math.exp(-i * i / (2 * 1.83 * 1.83)));
    const ks = K[0] + 2 * (K[1] + K[2] + K[3] + K[4]), wt = K.map(v => (v / ks).toFixed(5));
    glowDown = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uPx: { value: new THREE.Vector2() } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: H.mp(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx;
          void main() { vec3 s = vec3(0.0); for (int i = 0; i < 4; i++) s += max(texture2D(tSrc, vUv + vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0) * uPx).rgb - 0.9, 0.0);
            gl_FragColor = vec4(s * 0.25, 1.0); }`) });
    glowBlur = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } }, vertexShader: VS, depthTest: false, depthWrite: false,
      fragmentShader: H.mp(`varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uStep;
          void main() { vec3 s = texture2D(tSrc, vUv).rgb * ${wt[0]};
            ${[1, 2, 3, 4].map(i => `s += (texture2D(tSrc, vUv + uStep * ${i}.0).rgb + texture2D(tSrc, vUv - uStep * ${i}.0).rgb) * ${wt[i]};`).join(' ')}
            gl_FragColor = vec4(s, 1.0); }`) });
  }
  if (rtG1.width !== w || rtG1.height !== h) { rtG1.setSize(w, h); rtG2.setSize(w, h); }
  const src = post.uniforms.tC.value; mq('gloed');
  glowDown.uniforms.tSrc.value = src; glowDown.uniforms.uPx.value.set(1 / rtS.x, 1 / rtS.y);
  pq.material = glowDown; renderer.setRenderTarget(rtG1); renderer.render(postScene, postCam);
  glowBlur.uniforms.tSrc.value = rtG1.texture; glowBlur.uniforms.uStep.value.set(1.5 / w, 0); // stap 1,5 ¼-px: lineair filter vult de gaten
  pq.material = glowBlur; renderer.setRenderTarget(rtG2); renderer.render(postScene, postCam);
  glowBlur.uniforms.tSrc.value = rtG2.texture; glowBlur.uniforms.uStep.value.set(0, 1.5 / h);
  renderer.setRenderTarget(rtG1); renderer.render(postScene, postCam);
  pq.material = post; post.uniforms.tGlow.value = rtG1.texture; glowHave = true;
  post.uniforms.uGlowK.value = GLOWK * (1 - 0.6 * U.uNight.value) * (driveCam ? 0.5 : 1); // gloed: was vast 4,0 (gebruiker: te veel, vooral op ramen); avond/nacht en rijden minder. ?glow=4 = oud
}
// ---------- WebGPU (H.GPU, stappenplan 7b): nabewerking als RenderPipeline (TSL) ----------
// Scène 1× als pass met mrt() (kleur + kijknormaal), diepte uit de dieptetextuur (meters = -viewZ, 0 = leeg). Daarna de omlijning/kleurfilters (gpuBase)
// en de stappen uit H.addPost({ gpu: (c, G) => vec4-node, order, enabled, drive, before }) als één TSL-ketting. Stappen die buren van het vorige beeld
// nodig hebben: G.tex(c) (convertToTexture). Ketting opnieuw gebouwd als stappen/vlaggen wisselen (GP.key) → geen select() op dure takken.
// Bewegende laag (H.addDynamic, laag 1) = eigen pass dp (zonder lucht, eigen diepte), op diepte over de scène gelegd (zoals rtD/rtDN) → tik met 'post' tekent alleen dp + ketting.
// Vervallen t.o.v. WebGL: scroll-hergebruik, zoom als beeld, diepte-prepass, ¼-res gloed (12 monsters vol), koepel-lucht bij rijden.
const GP = { pipe: null, sp: null, dp: null, key: '', skip: false, dynOn: false, drawn: false, u: null, G: null };
// uniform-node gekoppeld aan een { value }-object (U.uFilm e.d.): getal → per render overgenomen; Vector/Color = zelfde object (gedeeld)
H.tslU = o => { const T = THREE.TSL; return typeof o.value === 'number' ? T.uniform(o.value).onRenderUpdate(() => o.value) : T.uniform(o.value); };
function gpuInit() {
  const T = THREE.TSL, sp = T.pass(scene, camera), dp = T.pass(scene, camera), L0 = new THREE.Layers(), L1 = new THREE.Layers(); L1.set(1);
  sp.setLayers(L0); dp.setLayers(L1);
  sp.setMRT(T.mrt({ output: T.output, normal: T.packNormalToRGB(T.normalView) }));
  dp.setMRT(T.mrt({ output: T.output, normal: T.vec4(T.packNormalToRGB(T.normalView), 1) }));
  for (const t of [sp.getTexture('normal'), dp.getTexture('normal')]) t.minFilter = t.magFilter = THREE.NearestFilter;
  const ub = sp.updateBefore.bind(sp); sp.updateBefore = f => GP.skip ? undefined : ub(f); // alleen-nabewerking-tik: scène niet opnieuw (doel houdt vorige beeld)
  const db = dp.updateBefore.bind(dp); dp.updateBefore = f => { if (!GP.dynOn) return; // bewegende laag: zonder lucht, leeg = alfa 0
    const bg = scene.background; renderer.getClearColor(clr); const ca = renderer.getClearAlpha(); scene.background = null; renderer.setClearColor(0x000000, 0);
    try { db(f); } finally { scene.background = bg; renderer.setClearColor(clr, ca); } };
  const v2 = () => T.uniform(new THREE.Vector2()), f = (x = 0) => T.uniform(x);
  const u = GP.u = { res: v2(), time: f(), half: f(), move: f(), w: f(1), dk: f(), k: f(0.85), pd: f(), post: f(), fog: v2(), near: f(1), far: f(1000), ortho: f(1), dyn: f(), camW: T.uniform(new THREE.Matrix4()),
    ink: T.uniform(H.isoColors.ink), dbg: T.uniform(DBG_U.value), sat: H.tslU(U.uSat), con: H.tslU(U.uCon), bri: H.tslU(U.uBri), warm: H.tslU(U.uWarm), vib: H.tslU(U.uVib) };
  const oT = sp.getTextureNode('output'), nT = sp.getTextureNode('normal'), dT = sp.getTextureNode('depth'), dcT = dp.getTextureNode('output'), dnT = dp.getTextureNode('normal'), ddT = dp.getTextureNode('depth');
  const uvOf = (ox, oy) => ox === 0 && oy === 0 ? T.screenUV : T.screenUV.add(T.vec2(ox, T.float(oy).negate()).div(u.res)); // ox/oy in px, +y = omhoog (zoals WebGL)
  const zOf = (t, q) => { const d = t.sample(q), vz = T.select(u.ortho.greaterThan(0.5), T.orthographicDepthToViewZ(d, u.near, u.far), T.perspectiveDepthToViewZ(d, u.near, u.far));
    return T.select(d.lessThan(0.99999), vz.negate(), T.float(0)); };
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
  GP.sp = sp; GP.dp = dp; GP.pipe = new THREE.RenderPipeline(renderer);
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
      bl = bl.add(max(G.scene(G.at(T.cos(an).mul(r), T.sin(an).mul(r))).rgb.sub(0.9), 0)); }
    c = c.add(bl.mul(4 / 12));
    const x = c.mul(1.2), t = clamp(x.mul(x.mul(2.51).add(0.03)).div(x.mul(x.mul(2.43).add(0.59)).add(0.14)), 0, 1);
    c = mix(vec3(dot(t, LUM)), t, 1.15);
  }
  c = max(mix(vec3(dot(c, LUM)), c, u.sat), 0); // verzadiging
  { const lc = max(c, 0), mx = max(lc.r, max(lc.g, lc.b)).add(1e-4), mn = T.min(lc.r, T.min(lc.g, lc.b)), sv = mx.sub(mn).div(mx); // kleurkracht
    const gr = smoothstep(0, 0.2, lc.g.sub(max(lc.r, lc.b)).div(mx)), og = smoothstep(0.02, 0.2, lc.r.sub(lc.g).div(mx)).mul(smoothstep(0.02, 0.25, lc.g.sub(lc.b).div(mx)));
    c = select(u.vib.greaterThan(0), max(mix(vec3(dot(lc, LUM)), lc, u.vib.mul(sv.oneMinus().mul(0.7).add(max(gr, og).mul(0.8))).add(1)), 0), c); }
  c = pow(max(c, 0).div(0.18), vec3(u.con)).mul(0.18); // contrast rond middengrijs
  c = c.mul(u.bri).mul(vec3(u.warm.mul(0.12).add(1), u.warm.mul(0.02).add(1), u.warm.mul(-0.14).add(1))); // helderheid + warmte
  if (fl.poster) { const ps = pow(clamp(c, 0, 1), vec3(1 / 2.2)), pl = dot(ps, vec3(0.299, 0.587, 0.114)), pq = T.floor(pl.mul(5).add(0.5)).div(5);
    c = select(d0.greaterThan(0), pow(clamp(ps.mul(pq.add(0.04)).div(pl.add(0.04)), 0, 1), vec3(2.2)), c); }
  const ik = mix(u.ink, vec3(0.03), u.dk);
  if (fl.line === 1) c = mix(c, ik, smoothstep(1.7, 2.1, dd).mul(u.dbg.y).mul(mix(0.45, 0.9, u.dk))); // dun: alleen silhouet
  else if (fl.line === 0) c = mix(c, ik, k.mul(max(u.k, u.dk.mul(0.95)))); // inkt
  if (fl.drive) c = select(d0.greaterThan(0), mix(c, G.sky(G.uv), smoothstep(u.fog.x, u.fog.y, d0)), c); // rijden: mist naar de lucht
  return T.vec4(c, 1);
}
function gpuPipe(full) {
  if (!GP.sp) gpuInit();
  const u = GP.u; renderer.getDrawingBufferSize(dbs);
  GP.sp.camera = GP.dp.camera = camera; camera.updateMatrixWorld();
  GP.dynOn = false; for (const o of dyn) if (o.visible) { GP.dynOn = true; break; } u.dyn.value = GP.dynOn ? 1 : 0;
  // zelfde uniforms als runPosts (kern/scroll.js)
  const ppm = dbs.y / (2 * isoHalf()), dk = inkW > 1 && (driveCam || ppm >= 4) ? 1 : 0;
  u.res.value.copy(dbs); u.w.value = dk ? 2 : 1; u.dk.value = dk; u.k.value = driveCam ? 0.75 : 0.85 * Math.min(1, 0.4 + ppm * 0.3);
  u.pd.value = driveCam ? 1 : 0; u.post.value = iso ? 1 : 0; u.fog.value.set(driveCam ? DRV_FAR * 0.45 : 0, driveCam ? DRV_FAR * 0.95 : 0);
  u.near.value = camera.near; u.far.value = camera.far; u.ortho.value = camera.isOrthographicCamera ? 1 : 0; u.camW.value.copy(camera.matrixWorld);
  u.time.value = performance.now() / 1000; u.half.value = isoHalf(); u.move.value = moveNow ? 1 : 0; u.ink.value = H.isoColors.ink;
  const on = posts.filter(p => p.gpu && p.enabled !== false && (!driveCam || p.drive)); for (const p of on) p.before?.();
  const fl = { film: U.uFilm.value > 0.5, line: U.uLine.value < 0.5 ? 0 : U.uLine.value < 1.5 ? 1 : 2, poster: iso, drive: !!driveCam };
  const key = on.map(p => posts.indexOf(p) + ':' + (p.gkey?.() ?? '')).join() + JSON.stringify(fl); // gkey = stap-eigen vorm (bv. stijl-id)
  if (key !== GP.key) { GP.G.fl = fl; let c = gpuBase(GP.G, fl); for (const p of on) c = p.gpu(c, GP.G, p); GP.pipe.outputNode = c; GP.pipe.needsUpdate = true; GP.key = key; GP.skip = false; }
  else GP.skip = !full && GP.drawn;
  GP.pipe.render(); GP.drawn = true; GP.skip = false;
}
// WebGPU (?webgpu): scène + nabewerking via RenderPipeline (gpuPipe); GPU-tijd via timestamp-queries (meter P). full = false: alleen nabewerking (scène hergebruikt)
function gpuDraw(full = true) {
  if (!H.gpuReady) return; // renderer.init() loopt nog (kern/pand.js); daarna redraw()
  if (renderer.shadowMap.needsUpdate) { sun.shadow.needsUpdate = true; renderer.shadowMap.needsUpdate = false; }
  const pp = isoCam() && !QS.has('nopost');
  if (isoCam() && preScene.length && (full || !pp || !GP.drawn)) for (const fn of preScene) fn(camera); // grond-pass (iso/ground.js gPass) e.d.; niet bij alleen-nabewerking (scène hergebruikt)
  camera.layers.enable(1); // bewegende laag tekent gewoon mee (geen los doel)
  if (pp) gpuPipe(full); else renderer.render(scene, camera);
  camera.layers.set(0);
  H.gpuTs?.('beeld'); // meter P + iso/bench.js: alle render-tijden van dit beeld (kern/lus.js)
}
function draw(fullDraw = true) {
  if (H.GPU) { gpuDraw(true); return; } // fullDraw = false betekent hier 'alleen camera geschoven' (WebGL: scrollDraw) → onder WebGPU scène wél opnieuw; alleen-nabewerking loopt via runPosts
  if (H.PROEF) { camera.layers.enable(1); renderer.render(scene, camera); camera.layers.set(0); return; } // = gpuDraw in WebGL: direct naar canvas (MSAA), geen MRT/blit; GPU-ms via mq in mBegin
  if (isoCam() && preScene.length && !zoomOn()) { mq('voor-scène'); for (const fn of preScene) fn(camera); mq(renderer.shadowMap.needsUpdate ? 'kleur+schaduw' : 'kleur'); } // meter: grond-pass e.d. apart
  if (!isoCam() || !canPost() || !useMRT) SC.ok = false;
  if (isoCam() && !canPost()) { camera.layers.enable(1); renderMsaa(); camera.layers.set(0); return; } // bewegende laag (verkeer) direct mee
  if (!isoCam()) { renderMsaa(); return; }
  if (!rtC) {
    // geen MSAA: omlijning dekt de randen (stap 9). Diepte heeft float32 nodig (half-float gaf streepruis); blenden op float32 vraagt EXT_float_blend
    // 84: G-buffer RGBA8 → blenden kan altijd, EXT_float_blend niet meer nodig
    useMRT = !QS.has('nomrt') && renderer.capabilities.isWebGL2 && (G84 || !!renderer.getContext().getExtension('EXT_float_blend'));
    RTS.f = makeTargets(); ({ c: rtC, n: rtN } = RTS.f);
    NRM =new THREE.ShaderMaterial({ // normaal (uit de afgeleiden) + diepte; bomen via instanceMatrix; groeiende panden (aPand/aGrow ontbreekt = 0 = staat al)
      uniforms: GU,
      vertexShader: `${GROW_GLSL} varying vec3 vMrtV; ${MRT_OFF} void main() { vec4 p = vec4(growB(position), 1.0);
          #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          #endif
          vec4 mv = modelViewMatrix * p, mvPosition = mv; ${MRT_V} gl_Position = projectionMatrix * mv; }`,
      fragmentShader: 'varying vec3 vMrtV;' + MRT_OFF + NRM_GLSL + 'void main() { gl_FragColor = gOut(normalize(cross(dFdx(vMrtV), dFdy(vMrtV))), mrtOff() - vMrtV.z); }',
    });
    // tN/tDN highp: three r160 zet geen sampler-precisie → standaard lowp → telefoon (Mali e.d.) las de diepte als 16 bit → streeplijnen
    post = new THREE.ShaderMaterial({
      uniforms: { tC: { value: useMRT ? rtC.textures[0] : rtC.texture }, tN: { value: rtN.texture }, tSky: { value: skyTex }, tGlow: { value: null }, uGlowK: { value: 1.6 }, uMrt: { value: useMRT ? 1 : 0 }, uPd: { value: 0 }, uFog: { value: new THREE.Vector2() }, tD: { value: null }, tDN: { value: null }, uDyn: { value: 0 }, uRes: { value: new THREE.Vector2() }, uW: { value: 2 }, uDk: { value: 0 }, uK: { value: 0.85 }, uInk: { value: H.isoColors.ink }, uLine: U.uLine, uFilm: U.uFilm, uSat: U.uSat, uCon: U.uCon, uBri: U.uBri, uWarm: U.uWarm, uVib: U.uVib, uPost: { value: 0 }, uDbg: DBG_U,
        uSkyS: U.uSkyS, uSkyT: { value: 0 }, uCamR: { value: new THREE.Matrix3() }, uTanF: { value: new THREE.Vector2(1, 1) }, uSkL: U.uL, uSkH: U.uHor, uSkZ: U.uZen, uSkSun: U.uSunC, uSkN: U.uNight },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: H.mp(`varying vec2 vUv; uniform sampler2D tC, tD, tSky${GLOW4 ? ', tGlow' : ''}; uniform highp sampler2D tN, tDN; uniform vec2 uRes; uniform float uW, uDk, uK, uDyn, uMrt, uLine, uFilm, uPd, uGlowK, uSat, uCon, uBri, uWarm, uVib, uPost; uniform vec2 uFog; uniform vec3 uInk; uniform vec2 uDbg;
          ${NRM_GLSL}
          ${SKY_DOME}
          ivec2 tq(highp sampler2D t, vec2 o) { return clamp(ivec2(gl_FragCoord.xy + o), ivec2(0), textureSize(t, 0) - 1); } // exacte pixel (vUv+o/uRes rondde op telefoons af → strepen)
          vec4 N(vec2 o) { ivec2 u = tq(tN, o); vec2 s = gFetch(tN, u).xy; // xyz = normaal, w = diepte
            if (uDyn > 0.5) { vec2 d = gFetch(tDN, u).xy; if (d.y > 0.0 && (s.y <= 0.0 || d.y < s.y)) s = d; }
            return vec4(nrmUnpack(s.x), s.y); }
          void main() {
            vec4 c = texture2D(tC, vUv);
            if (uMrt > 0.5 && c.a < 1.0) { c.rgb += skyC(vUv) * (1.0 - c.a); c.a = 1.0; } // MRT: lucht pas hier (achtergrond zou uitvoer 1 vullen)
            if (uDyn > 0.5) { highp vec2 s = gFetch(tN, tq(tN, vec2(0.0))).xy, d = gFetch(tDN, tq(tDN, vec2(0.0))).xy; if (d.y > 0.0 && (s.y <= 0.0 || d.y < s.y)) { vec4 dc = texture2D(tD, vUv); c.rgb = mix(c.rgb, dc.rgb, dc.a); } }
            highp vec4 n0 = N(vec2(0.0)), a = N(vec2(uW, 0.0)), b = N(vec2(-uW, 0.0)), d = N(vec2(0.0, uW)), e = N(vec2(0.0, -uW));
            float nd = 4.0 - dot(n0.xyz, a.xyz) - dot(n0.xyz, b.xyz) - dot(n0.xyz, d.xyz) - dot(n0.xyz, e.xyz);
            float dd = abs(a.w + b.w - 2.0 * n0.w) + abs(d.w + e.w - 2.0 * n0.w);
            if (uPd > 0.5) { float zf = 20.0 / max(n0.w, 20.0); dd *= zf * zf; } // rijcamera (perspectief): grond loopt niet-lineair weg
            float k = max(smoothstep(0.42, 0.52, nd) * uDbg.x, smoothstep(1.7, 2.1, dd) * uDbg.y); // smalle overgang = strakke lijn i.p.v. vlekkerige rand
            if (uFilm > 0.5) { // E Filmisch: gloed op linsters (24 tikken), waas bovenin (= ver weg in iso), ACES-curve
              ${GLOW4 ? 'c.rgb += texture2D(tGlow, vUv).rgb * uGlowK; // 92: gloed uit ¼-res textuur (drempel + blur, zie makeGlow)' : `vec3 bl = vec3(0.0); float rot = fract(sin(dot(vUv, vec2(12.9898, 78.233))) * 43758.5453) * 6.2831;
              for (int i = 0; i < 12; i++) { float an = float(i) * 2.39996 + rot, r = sqrt((float(i) + 0.5) / 12.0) * 22.0;
                bl += max(texture2D(tC, vUv + vec2(cos(an), sin(an)) * r / uRes).rgb - 0.9, 0.0); }
              c.rgb += bl / 12.0 * 4.0;`} // drempel 0,72 → 0,9: lichte pastelgrond gaf een witte waas over alles (gebruiker); waas bovenin weg
              vec3 x = c.rgb * 1.2, t = clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
              c.rgb = mix(vec3(dot(t, vec3(0.2126, 0.7152, 0.0722))), t, 1.15); }
            if (uSat != 1.0) c.rgb = max(mix(vec3(dot(c.rgb, vec3(0.2126, 0.7152, 0.0722))), c.rgb, uSat), 0.0); // verzadiging (Sfeer › Stijl, H.setSat)
            if (uVib > 0.0) { vec3 lc = max(c.rgb, 0.0); float mx = max(lc.r, max(lc.g, lc.b)) + 1e-4, mn = min(lc.r, min(lc.g, lc.b)), sv = (mx - mn) / mx;
              float gr = smoothstep(0.0, 0.2, (lc.g - max(lc.r, lc.b)) / mx), og = smoothstep(0.02, 0.2, (lc.r - lc.g) / mx) * smoothstep(0.02, 0.25, (lc.g - lc.b) / mx); // groen, oranje/terracotta
              c.rgb = max(mix(vec3(dot(lc, vec3(0.2126, 0.7152, 0.0722))), lc, 1.0 + uVib * (0.7 * (1.0 - sv) + 0.8 * max(gr, og))), 0.0); } // kleurkracht: flauwe kleuren meer, groen + oranje extra
            if (uCon != 1.0) c.rgb = 0.18 * pow(max(c.rgb, 0.0) / 0.18, vec3(uCon)); // contrast rond middengrijs (lineair 0,18)
            c.rgb *= uBri * vec3(1.0 + 0.12 * uWarm, 1.0 + 0.02 * uWarm, 1.0 - 0.14 * uWarm); // helderheid + warmte
            if (uPost > 0.5 && n0.w > 0.0) { vec3 ps = pow(clamp(c.rgb, 0.0, 1.0), vec3(1.0 / 2.2)); float pl = dot(ps, vec3(0.299, 0.587, 0.114)), pq = floor(pl * 5.0 + 0.5) / 5.0; c.rgb = pow(clamp(ps * (pq + 0.04) / (pl + 0.04), 0.0, 1.0), vec3(2.2)); } // posterkleuren (design/27 § 2 d, iso): helderheid in 6 stappen, tint blijft; lucht niet
            float ed = smoothstep(1.7, 2.1, dd) * uDbg.y;
            vec3 ik = mix(uInk, vec3(0.03), uDk); if (uLine < 1.5) c.rgb = uLine > 0.5 ? mix(c.rgb, ik, ed * mix(0.45, 0.9, uDk)) : mix(c.rgb, ik, k * max(uK, uDk * 0.95)); // dun (alleen silhouet) of inkt; uDk = dik + zwart
            if (uFog.y > 0.0 && n0.w > 0.0) c.rgb = mix(c.rgb, skyC(vUv), smoothstep(uFog.x, uFog.y, n0.w)); // rijden: mist naar de lucht erachter (verbergt de kijkgrens)
            gl_FragColor = c;
            #include <colorspace_fragment>
          }`), // 90: main() mediump; diepte (n0…e, s/d) highp
      depthTest: false, depthWrite: false,
    });
    postScene = new THREE.Scene(); postCam = new THREE.Camera();
    pq = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), post); pq.frustumCulled = false; postScene.add(pq);
  }
  postFresh = true; // 82/92: nieuwe scène-render (of scroll) → gecachte post-stappen en gloed opnieuw maken
  renderer.getDrawingBufferSize(dbs);
  // tijdens bewegen de scène kleiner tekenen in eigen, bewaarde doelen (canvas blijft gelijk → geen herallocatie); omlijning schaalt op
  const low = false, sc = 1; // kleiner tekenen tijdens bewegen gaf strepen (omlijning/diepte opgeschaald met factor 1,5) → uit; mechaniek blijft voor later
  ({ c: rtC, n: rtN } = RTS[low ? 'l' : 'f'] || (RTS[low ? 'l' : 'f'] = makeTargets()));
  rtS.set(Math.round(dbs.x * sc), Math.round(dbs.y * sc));
  if (rtC.width !== rtS.x || rtC.height !== rtS.y) { rtC.setSize(rtS.x, rtS.y); rtN.setSize(rtS.x, rtS.y); }
  post.uniforms.tC.value = useMRT ? rtC.textures[0] : rtC.texture; post.uniforms.tN.value = rtN.texture;
  if (useMRT) { // één render: kleur (uitvoer 0, zonder lucht, leeg = alfa 0) + normaal/diepte (uitvoer 1)
    if (zoomDraw(fullDraw)) return;
    if (!fullDraw && scrollDraw()) { H.tk?.harvest(); runPosts(); return; }
    if (H.tk?.draw(fullDraw, drawSoft)) { runPosts(); return; } // 81 (standaard aan, ?notk = uit): samengesteld uit tegels (iso/tegelkaart.js)
    renderMRT(); H.tk?.harvest();
    runPosts(); return;
  }
  renderer.setRenderTarget(rtC); renderer.render(scene, camera);
  // normaal/diepte: zonder lucht, lijnen en de (doorzichtige) selectie
  const bg = scene.background, hid = [outline, selMesh].filter(o => o && o.visible);
  for (const o of hid) o.visible = false;
  scene.background = null; scene.overrideMaterial = NRM;
  renderer.getClearColor(clr); const ca = renderer.getClearAlpha(); renderer.setClearColor(0x000000, 0);
  mq('normaal'); renderer.setRenderTarget(rtN); renderer.render(scene, camera);
  renderer.setClearColor(clr, ca); scene.background = bg; scene.overrideMaterial = null;
  for (const o of hid) o.visible = true;
  renderer.setRenderTarget(null);
  runPosts();
}
// ---------- diepte-prepass (?nopre = uit) ----------
// Iso-scène (renderMRT + scroll-stroken): eerst alleen diepte voor panden (c.mesh, HLOD c.hl) + terrein, dan de gewone kleurpass. Wat erachter ligt
// (terrein onder panden, achtergevels, bomen/linten erachter) valt dan vóór de dure kleur-shader af (vroege dieptetest) i.p.v. eerst berekend en overschreven.
// Dieptevariant = kloon van het echte materiaal met dezelfde onBeforeCompile → exact dezelfde vertex-code (groeien, bouwjaarfilter, pand-textuur, muurmasker
// via groepen); de fragment shader stopt direct na de uitsnede (clipping + diorama-discard), de rest is dode code. Prepass-diepte iets naar achteren
// (polygonOffset) en kleurpass gewoon LessEqual + depthWrite (geen Equal): afrondingsverschil tussen de twee programma's geeft dan geen gaten (geen invariant nodig).
// Apple-GPU's (TBDR/HSR) verwerpen bedekte ondoorzichtige fragmenten zelf al → daar vooral extra vertexwerk; meten met ?bench (regel 'prepass', meter P 'diepte').
const PRE = !QS.has('nopre'), PRE_L = 5, preOf = new WeakMap(), preList = [], PS = { on: PRE, n: 0, tris: 0, lit: false };
H.preStat = () => PS; // iso/bench.js
function preFS(s) { // fragment: na de uitsnede-regels (clipping, diorama-discard direct erna) meteen klaar
  const fs = s.fragmentShader, k = fs.indexOf('#include <clipping_planes_fragment>');
  if (k < 0) return; // onbekende opbouw: volledige shader (alleen colorWrite uit)
  let e = fs.indexOf('\n', k); if (e < 0) e = fs.length;
  for (;;) { const n = fs.indexOf('\n', e + 1); if (n < 0 || !/discard/.test(fs.slice(e + 1, n))) break; e = n; }
  s.fragmentShader = fs.slice(0, e) + '\n#ifdef gl_FragColor\ngNrm = vec4(0.0);\n#endif\ngl_FragColor = vec4(0.0); return;' + fs.slice(e);
}
function preMat(m) { // dieptevariant van m (of null = object niet in de prepass)
  if (!m || !m.visible || m.transparent || !m.depthWrite || !m.depthTest || m.isShaderMaterial || m.blending !== THREE.NormalBlending && m.blending !== THREE.NoBlending) return null;
  let d = preOf.get(m);
  if (d === undefined) {
    try {
      d = m.clone(); d.colorWrite = false; d.polygonOffset = true; d.polygonOffsetFactor = 1; d.polygonOffsetUnits = 2;
      d.onBeforeCompile = (s, r) => { m.onBeforeCompile.call(m, s, r); preFS(s); };
      d.customProgramCacheKey = () => m.customProgramCacheKey() + '|pre'; d._v = m.version;
    } catch (e) { d = null; } // bv. userData niet te klonen
    preOf.set(m, d);
  }
  if (d && (d._v !== m.version || d.side !== m.side)) { d._v = m.version; d.side = m.side; d.needsUpdate = true; } // origineel opnieuw gecompileerd (patch, palet …) → mee
  return d;
}
function prePass(cam, label) { // true = diepte staat in het huidige doel (kleurpass daarna zonder wissen)
  PS.n = 0; PS.tris = 0;
  if (!PRE || H.hideAll) return false;
  if (!PS.lit) { scene.traverse(x => { if (x.isLight) x.layers.enable(PRE_L); }); PS.lit = true; } // zelfde lichten → zelfde shader-variant als de kleurpass
  for (const o of scene.children) {
    if (o.isLight) { o.layers.enable(PRE_L); continue; }
    const c = o.userData.chunk;
    if (!c || !o.isMesh || !o.visible || !(o === c.mesh || o === c.hl || o === c.terrain) || !o.layers.test(cam.layers)) continue;
    const ms = o.material, ds = Array.isArray(ms) ? ms.map(preMat) : preMat(ms);
    if (!ds || (Array.isArray(ds) && ds.some(d => !d))) continue;
    o.userData.preM = ms; o.material = ds; o.layers.enable(PRE_L); preList.push(o);
    const g = o.geometry; PS.tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
  }
  if (!preList.length) return false;
  const su = renderer.shadowMap.needsUpdate, cl = cam.layers.mask, st = renderer.state.buffers;
  renderer.shadowMap.needsUpdate = false; // schaduwkaart pas in de kleurpass
  st.color.setMask(true); st.depth.setMask(true); // three wist met het masker van de vorige draw (prepass laat colorWrite uit staan)
  mq('diepte');
  try { cam.layers.set(PRE_L); renderer.render(scene, cam); }
  finally {
    cam.layers.mask = cl; renderer.shadowMap.needsUpdate = su;
    for (const o of preList) { o.material = o.userData.preM; o.userData.preM = null; o.layers.disable(PRE_L); }
    PS.n = preList.length; preList.length = 0;
  }
  mq(label || (su ? 'kleur+schaduw' : 'kleur'));
  return true;
}
function preRender(cam, label) { // scène → huidig doel, met diepte-prepass als die aan staat
  if (!prePass(cam, label)) { renderer.render(scene, cam); return; }
  const ac = renderer.autoClear; renderer.autoClear = false;
  try { renderer.render(scene, cam); } finally { renderer.autoClear = ac; }
}
function renderMRT() { // scène → rtC (kleur + normaal/diepte); daarna is rtC het anker voor scrollDraw
  const bg = scene.background; scene.background = null;
  renderer.getClearColor(clr); const ca = renderer.getClearAlpha(); renderer.setClearColor(0x000000, 0);
  H.tk?.snap(); // 81: schermhoek op hele vlak-pixel (tegelraster)
  renderer.setRenderTarget(rtC); if (H.hideAll) camera.layers.set(7); preRender(camera); if (H.hideAll) camera.layers.set(0); // H.hideAll = meten 'alles verborgen' (detail zet visible elke 400 ms terug)
  renderer.setClearColor(clr, ca); scene.background = bg; renderer.setRenderTarget(null);
  scAnchor(); H.tk?.unsnap();
}
// ---------- perf fase 2, 1a: zoomen als beeld-schaal (?nozoomfx = uit) ----------
// Iso-zoomstap (H.isoZoom, zelfde draaiing) = het beeld schaalt + schuift. Eén referentiebeeld (ná nabewerking, Z.rt) per stap, elk beeld alleen
// een geschaalde kopie naar het scherm (1 pass i.p.v. scène + posts). Inzoomen: referentie = laatste beeld (rtC opnieuw door de posts), aan het eind
// één scherpe render. Uitzoomen: eerst het eindbeeld tekenen (camera tijdelijk op de eindstand), vergroot tonen → eindigt scherp zonder extra render.
// Verzoeken om een hele render tijdens de stap (laden, groeien …) blijven staan tot het eind. Verkeer/wolken staan die 0,4 s stil.
const ZOOMFX = !QS.has('nozoomfx');
const Z = { fly: null, rt: null, mat: null, pos: new THREE.Vector3(), h: 0, rt2: null, pos2: new THREE.Vector3(), h2: 0, has2: false }; // rt2 = scherp eindbeeld bij inzoomen (?nozoomsharp = uit)
const ZOOMSHARP = !QS.has('nozoomsharp');
const zP = new THREE.Vector3(), zE = new THREE.Vector3(), zT = new THREE.Vector3(), zR = new THREE.Vector3(), zU = new THREE.Vector3();
const zoomOn = () => ZOOMFX && !!fly && fly.zfx && camera === ortho && !driveCam && useMRT && !!rtC;
const bakedFor = h => iso && !driveCam && H.bakeReady === true && h > 400 && !QS.has('nobaked') ? 1 : 0; // A2: stand 700/2200 = gebakken zonschaduw
function zoomRef(f, atEnd, two = false) { // referentiebeeld vers tekenen: op de eindstand van de vlucht (uitzoomen; two = scherp eindbeeld bij inzoomen → Z.rt2) of op de huidige stand
  const z0 = ortho.zoom, n0 = camera.near, f0 = camera.far, bk0 = U.uBaked.value; zP.copy(camera.position); zE.copy(U.uEye.value);
  if (atEnd) { // zelfde formules als de vlucht bij t = 1 en de lus → het laatste beeld van de vlucht valt exact op dit anker (scrollDraw, geen render)
    zT.lerpVectors(f.a, f.b, 1);
    ortho.zoom = ISO_H0 / (f.ha + (f.hb - f.ha)); const h = isoHalf(), D = isoD(h);
    camera.position.sub(controls.target).setLength(D).add(zT);
    camera.near = Math.max(1, D - 2.5 * h - 800); camera.far = D + 6 * h + 8000; camera.updateProjectionMatrix();
    U.uEye.value.copy(camera.position).sub(zT).setLength(h / TAN21).add(zT); U.uBaked.value = bakedFor(h);
  }
  if (preScene.length) { mq('voor-scène'); for (const fn of preScene) fn(camera); mq('kleur'); }
  renderMRT(); runPosts(two ? Z.rt2 : Z.rt);
  if (two) { Z.pos2.copy(camera.position); Z.h2 = isoHalf(); } else { Z.pos.copy(camera.position); Z.h = isoHalf(); }
  if (atEnd) {
    camera.position.copy(zP); ortho.zoom = z0; camera.near = n0; camera.far = f0; camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    U.uEye.value.copy(zE); U.uBaked.value = bk0;
  }
}
function zoomDraw(fullDraw) { // true = dit beeld is een geschaalde kopie van het referentiebeeld
  const f = fly;
  if (!zoomOn()) { Z.fly = null; return false; }
  const W = rtC.width, Hh = rtC.height; let fresh = false;
  if (!Z.rt) {
    Z.rt = new THREE.WebGLRenderTarget(W, Hh, Object.assign({ depthBuffer: false }, COL));
    Z.rt2 = new THREE.WebGLRenderTarget(W, Hh, Object.assign({ depthBuffer: false }, COL));
    Z.mat = new THREE.ShaderMaterial({ uniforms: { tZ: { value: Z.rt.texture }, uS: { value: 1 }, uOff: { value: new THREE.Vector2() },
        tZ2: { value: Z.rt2.texture }, uS2: { value: 1 }, uOff2: { value: new THREE.Vector2() }, uHas2: { value: 0 }, uK: { value: 0 } }, depthTest: false, depthWrite: false,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      // inzoomen: scherp eindbeeld (tZ2) waar het in beeld valt, zachte rand 3%; uK → 1 vlak voor aankomst (rand ook scherp)
      fragmentShader: H.mp('varying vec2 vUv; uniform sampler2D tZ, tZ2; uniform float uS, uS2, uHas2, uK; uniform vec2 uOff, uOff2;\nvoid main() {\n vec3 c = texture2D(tZ, 0.5 + (vUv - 0.5) * uS + uOff).rgb;\n if (uHas2 > 0.5) {\n  highp vec2 v = 0.5 + (vUv - 0.5) * uS2 + uOff2, e = min(v, 1.0 - v); highp float d = min(e.x, e.y);\n  c = mix(c, texture2D(tZ2, v).rgb, step(0.0, d) * max(uK, smoothstep(0.0, 0.03, d)));\n }\n gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}') });
  }
  if (Z.rt.width !== W || Z.rt.height !== Hh) { Z.rt.setSize(W, Hh); Z.rt2.setSize(W, Hh); Z.fly = null; }
  if (Z.fly !== f) { // nieuwe zoomstap: referentie kiezen
    H.lodPre?.(f); // 105 (B): bomen/straatmeubilair op de eindstand vóór zoomRef
    const hEnd = f.ha + (f.hb - f.ha), out = hEnd > isoHalf();
    if (out) { zoomRef(f, true); fresh = true; }
    else if (Z.fly && Z.h / hEnd <= 3.6) { /* stap achter stap: zelfde referentie (bevat het nieuwe beeld), tot ±3,6× vergroot */ }
    else if (!Z.fly && SC.ok && SC.w === W && SC.h === Hh && camera.quaternion.angleTo(SC.q) < 1e-7) { // laatste beeld staat nog in rtC (anker SC): alleen de posts opnieuw
      runPosts(Z.rt); Z.pos.copy(SC.pos); Z.h = ISO_H0 / SC.zoom;
    } else { zoomRef(f, false); fresh = true; }
    Z.has2 = !out && ZOOMSHARP; if (Z.has2) { zoomRef(f, true, true); fresh = true; } // ná de oude referentie (die kan rtC nog lezen)
    Z.fly = f;
  }
  if (fullDraw && !fresh) full = true; // hele render uitgesteld tot na de stap
  camera.updateMatrixWorld(); zR.setFromMatrixColumn(camera.matrixWorld, 0).normalize(); zU.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
  zT.subVectors(camera.position, Z.pos);
  const u = Z.mat.uniforms, asp = W / Hh;
  u.uS.value = isoHalf() / Z.h; u.uOff.value.set(0.5 * zT.dot(zR) / (Z.h * asp), 0.5 * zT.dot(zU) / Z.h);
  u.uHas2.value = Z.has2 ? 1 : 0;
  if (Z.has2) { zT.subVectors(camera.position, Z.pos2); u.uS2.value = isoHalf() / Z.h2; u.uOff2.value.set(0.5 * zT.dot(zR) / (Z.h2 * asp), 0.5 * zT.dot(zU) / Z.h2); u.uK.value = Math.min(1, Math.max(0, 1 - (u.uS2.value - 1) * 20)); }
  mq('zoom'); pq.material = Z.mat; renderer.setRenderTarget(null); renderer.render(postScene, postCam); pq.material = post;
  return true;
}
