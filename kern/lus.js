// Zuid-Limburg 3D — kern/lus.js: prestatiemeter, renderlus, shaders vooraf compileren, schaduwkaart gespreid.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Prestatiemeter (toets P; Shift+P = continu tekenen voor een eerlijke fps-meting) ----------
// Telt per getekend beeld: draw calls/driehoeken (alle passes incl. schaduw/NRM/posts), CPU-tijd (tekenen + rest van de tik), GPU-tijd (WebGL2 timer-query, Chrome).
const M = { af: {}, on: false, stress: false, el: null, raf: 0, full: 0, post: 0, shadow: 0, cpu: 0, cpuMax: 0, tick: 0, gpu: {}, gpuF: new Set(), calls: 0, tris: 0, t0: 0, tick0: 0, last: 0, q: [], cur: null, fr: 0, ext: null };
// GPU-tijd per pass: mq('naam') sluit de lopende meting en start een nieuwe (timer-queries kunnen niet nesten)
function mq(label) {
  if (!M.on || !M.ext) return;
  const gl = renderer.getContext();
  if (M.cur) { gl.endQuery(M.ext.TIME_ELAPSED_EXT); M.cur = null; }
  if (!label) return;
  const q = gl.createQuery(); gl.beginQuery(M.ext.TIME_ELAPSED_EXT, q); M.q.push([label, q, M.fr]); M.cur = q;
}
function meterKey(e) {
  if ((e.key !== 'p' && e.key !== 'P') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.shiftKey) { M.stress = !M.stress; if (M.stress) M.on = true; } else { M.on = !M.on; if (!M.on) M.stress = false; }
  if (M.on && !M.el) {
    M.el = document.createElement('pre');
    M.el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:8px 10px;background:rgba(20,18,16,.82);color:#f3ead8;font:12px/1.35 ui-monospace,monospace;border-radius:6px;pointer-events:none;white-space:pre';
    document.body.appendChild(M.el);
    M.ext = H.GPU ? null : renderer.getContext().getExtension('EXT_disjoint_timer_query_webgl2'); // WebGPU: kern/post.js gpuDraw
  }
  if (M.el) M.el.style.display = M.on ? '' : 'none';
  if (!M.on) renderer.info.autoReset = true;
  M.last = 0; redraw();
}
function mBegin(full) {
  if (!M.on) return;
  renderer.info.autoReset = false; renderer.info.reset();
  if (full && renderer.shadowMap.needsUpdate) M.shadow++;
  M.fr++; if (full) mq(renderer.shadowMap.needsUpdate ? 'kleur+schaduw' : 'kleur');
  M.t0 = performance.now();
}
function mEnd(full) {
  if (!M.on) return;
  const t = performance.now(), d = t - M.t0;
  mq(null);
  M.cpu += d; M.cpuMax = Math.max(M.cpuMax, d); M.tick += t - M.tick0;
  if (full) { M.full++; M.calls = renderer.info.render.calls; M.tris = renderer.info.render.triangles; } else M.post++;
}
function meterShow(now) {
  if (M.ext) { // klaar zijnde GPU-metingen ophalen (komen 1–3 beelden later binnen)
    const gl = renderer.getContext(), bad = gl.getParameter(M.ext.GPU_DISJOINT_EXT);
    while (M.q.length) {
      const [lb, q, fr] = M.q[0]; if (q === M.cur || !gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break;
      if (!bad) { M.gpu[lb] = (M.gpu[lb] || 0) + gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; M.gpuF.add(fr); }
      gl.deleteQuery(q); M.q.shift();
    }
  }
  if (!M.last) { M.last = now; return; }
  const sec = (now - M.last) / 1000; if (sec < 0.5) return;
  const n = M.full + M.post, f = v => v.toFixed(1), ri = renderer.info, sz = renderer.getDrawingBufferSize(new THREE.Vector2());
  const gn = M.gpuF.size, ge = Object.entries(M.gpu), gpu = gn ? ge.reduce((a, [, v]) => a + v, 0) / gn : null;
  let dn = 0; for (const o of dyn) if (o.visible) dn++;
  M.el.textContent = [
    `fps scherm ${f(M.raf / sec)} · getekend ${f(M.full / sec)}/s + alleen-post ${f(M.post / sec)}/s${M.stress ? '  [continu]' : ''}`,
    `CPU beeld (incl. labels) ${n ? f(M.cpu / n) : '–'} ms (max ${f(M.cpuMax)}) · hele tik ${n ? f(M.tick / n) : '–'} ms`,
    `GPU ${gpu == null ? (M.ext ? '–' : H.GPU ? '– (timestamps' + (renderer.backend?.isWebGPUBackend ? '' : ', WebGL2-terugval: alleen Chrome') + ')' : 'n.v.t. (geen timer-query)') : f(gpu) + ' ms/beeld: ' + ge.map(([k, v]) => k + ' ' + f(v / gn)).join(' · ')}`,
    `draw calls ${M.calls} · driehoeken ${(M.tris / 1e6).toFixed(2)} M · schaduwkaart ${M.shadow}× ververst`,
    `modus ${camera === ortho ? 'iso (' + (sz.y / (2 * isoHalf())).toFixed(2) + ' px/m)' : 'persp'} · ${sz.x}×${sz.y} px (pr ${renderer.getPixelRatio()}) · posts ${posts.filter(p => p.enabled !== false).length} · bewegend ${dn} · animaties ${anims.size}${Object.keys(M.af).length ? ' (hele beelden/s: ' + Object.entries(M.af).map(([k, v]) => k + ' ' + f(v / sec)).join(', ') + ')' : ''}`,
    `${H.GPU ? 'renderer ' + (renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2-terugval') + ' · ' : ''}shaders ${ri.programs?.length ?? '?'} · geometrieën ${ri.memory.geometries} · texturen ${ri.memory.textures}`,
    H.benchInfo ? H.benchInfo() : '', // iso/bench.js: Hz · MRT · float_blend · browser
    'P = sluiten · Shift+P = continu tekenen aan/uit',
  ].join('\n');
  Object.assign(M, { af: {}, last: now, raf: 0, full: 0, post: 0, shadow: 0, cpu: 0, cpuMax: 0, tick: 0, gpu: {} }); M.gpuF.clear();
}
addEventListener('keydown', meterKey);
// ?webgpu (stap 7c): GPU-tijd via timestamp-queries (trackTimestamp, kern/pand.js) i.p.v. EXT_disjoint_timer_query. Eén keer per beeld na de laatste
// renderer.render(): H.gpuTs('naam') haalt alle render-tijden sinds de vorige keer op (incl. schaduw, grond-pass, bakken) → meter P (regel GPU, per naam)
// + iso/bench.js (H.onGpuMs). Kost niets als meter en bench uit staan.
const GTS = new Set(); H.onGpuMs = fn => { GTS.add(fn); return () => GTS.delete(fn); };
H.gpuTs = (label = 'beeld') => {
  if (!H.GPU || !H.gpuReady || (!M.on && !GTS.size)) return;
  const fr = M.fr;
  renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER).then(ms => { ms ??= renderer.info.render.timestamp; if (!(ms > 0)) return;
    if (M.on) { M.gpu[label] = (M.gpu[label] || 0) + ms; M.gpuF.add(fr); } for (const fn of GTS) fn(ms, label); }).catch(() => {});
};

// ---------- Renderlus (alleen tekenen als er iets veranderde) ----------
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
let slowT = 0, slowN = 0, slowSaid = false;
let shFadeOld = null, shFadeGo = false, shHad = false, shFadeT = 0, shXfT = 0; const shInv = new THREE.Matrix4();
const SH_XF = !QS.has('noshxf'), SH_XF_MS = 500;
// perf (?noshskip = uit): lag het hele beeld (4 hoeken op de grond) al in het vorige schaduwkader? Dan valt er niets in te faden
// → geen 0,7 s lang elk beeld de hele scène opnieuw tekenen na elke stop (kader = ±1,1× beeld + 25% vooruit, dus bij korte stukjes pannen/inzoomen)
const shCv = new THREE.Vector3(), shCd = new THREE.Vector3(), SH_SKIP = !QS.has('noshskip');
// ---------- perf fase 2, 1c: shaders vooraf compileren (?noprecomp = uit) ----------
// Een materiaal dat voor het eerst in beeld komt (straatmeubilair bij inzoomen, verkeer, een nabewerking die aangaat) compileert anders midden in dat
// beeld (hapering). Bij stilstand/klaar met laden: per nog niet gezien materiaal (× instanced/kleur-attribuut) één voorbeeld-object aan
// renderer.compileAsync geven (ook verborgen objecten; KHR_parallel_shader_compile → op de achtergrond). Nabewerkingen: variant 'naar doel' + 'naar scherm'.
// Filmisch/nacht/dagdeel zijn uniforms (geen nieuwe shader). Niet gedekt: zon-schaduw aan/uit (andere lichten-sleutel).
// A3 (v0.16, ?noa3 = oud): ook de schaduw-dieptevariant van elk schaduwwerpend object (zoals WebGLShadowMap.getDepthMaterial hem kiest:
// customDepthMaterial, anders MeshDepthMaterial met side/map/alphaTest van het materiaal; doel = de schaduwkaart, zelfde kleurruimte) en per
// nieuw vak meteen zijn eigen objecten (ook tijdens pannen: het vak staat er nog niet/groeit pas), niet pas bij stilstand.
const PRECOMP = !QS.has('noprecomp') && !H.LITE, A3 = !QS.has('noa3'), pcSeen = new Set(), pcHold = new THREE.Object3D(); let pcBusy = false;
const pcFlip = { [THREE.FrontSide]: THREE.BackSide, [THREE.BackSide]: THREE.FrontSide, [THREE.DoubleSide]: THREE.DoubleSide }, pcDM = new Map();
function pcDepth(o, m, out) { // proxy met de dieptevariant van o (één per programma-soort)
  const c = o.customDepthMaterial, side = m.shadowSide ?? pcFlip[m.side];
  const k = 'd' + (o.isInstancedMesh ? 'i' : '') + (o.isSkinnedMesh ? 'k' : '') + (o.geometry.morphAttributes?.position ? 'm' : '') + (c ? 'c' + c.id : side + (m.map ? 'M' : '') + (m.alphaMap ? 'A' : '') + (m.alphaTest > 0 ? 't' : '') + (m.displacementMap && m.displacementScale ? 'D' : ''));
  if (pcSeen.has(k)) return; pcSeen.add(k);
  let dm = c;
  if (!dm) { dm = pcDM.get(k); if (!dm) { dm = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }); pcDM.set(k, dm); } Object.assign(dm, { side, map: m.map, alphaMap: m.alphaMap, alphaTest: m.alphaTest, displacementMap: m.displacementMap, displacementScale: m.displacementScale }); }
  out.push(o.isInstancedMesh ? new THREE.InstancedMesh(o.geometry, dm, 1) : new THREE.Mesh(o.geometry, dm));
}
function precompile(roots) {
  if (!PRECOMP || pcBusy || (moveNow && !roots) || !rtC || !isoCam() || typeof renderer.compileAsync !== 'function') return;
  const pick = [], pp = [], pd = [], shOn = A3 && renderer.shadowMap.enabled && sun?.castShadow && sun.shadow.map;
  const look = o => {
    const m = o.material; if (!m || !(o.isMesh || o.isLine || o.isPoints) || !o.geometry) return;
    const k = (Array.isArray(m) ? m.map(x => x.id).join('.') : m.id) + (o.isInstancedMesh ? 'i' : '') + (o.instanceColor ? 'c' : '') + (o.geometry.attributes.color ? 'v' : '') + (o.receiveShadow ? 's' : '');
    if (!pcSeen.has(k)) { pcSeen.add(k); pick.push(o); }
    if (shOn && o.castShadow && o.isMesh && !Array.isArray(m)) pcDepth(o, m, pd);
  };
  if (roots) { for (const r of roots) r?.traverse(look); } else scene.traverse(look);
  if (!roots) for (const q of posts) { const m = q.material; if (m && !pcSeen.has('p' + m.id)) { pcSeen.add('p' + m.id); pp.push(new THREE.Mesh(pq.geometry, m)); } }
  if (!pick.length && !pp.length && !pd.length) return;
  const rt = renderer.getRenderTarget(), jobs = []; pcBusy = true;
  try {
    if (pick.length) { pcHold.children = pick; renderer.setRenderTarget(rtC); jobs.push(renderer.compileAsync(pcHold, camera, scene)); }
    if (pd.length) { pcHold.children = pd; renderer.setRenderTarget(sun.shadow.map); jobs.push(renderer.compileAsync(pcHold, sun.shadow.camera, scene)); for (const d of pcDM.values()) d.map = d.alphaMap = d.displacementMap = null; } // programma staat er al; geen texturen vasthouden
    if (pp.length) { pcHold.children = pp; if (rtA) { renderer.setRenderTarget(rtA); jobs.push(renderer.compileAsync(pcHold, postCam, postScene)); }
      renderer.setRenderTarget(null); jobs.push(renderer.compileAsync(pcHold, postCam, postScene)); }
  } catch (e) { console.warn('precompile', e); }
  pcHold.children = []; renderer.setRenderTarget(rt);
  Promise.all(jobs).catch(() => {}).then(() => { pcBusy = false; });
}
on('still', () => setTimeout(precompile, 300)); on('inview', () => setTimeout(precompile, 300)); on('grown', () => setTimeout(precompile, 300));
if (A3) on('chunk', c => setTimeout(() => precompile([c.mesh, c.lo, c.terrain, ...(c.trees || [])]), 0)); // A3: nieuw vak meteen (panden groeien pas later)
// ---------- perf fase 2, 1b: schaduwkaart gespreid opbouwen (?noshspread = uit) ----------
// Na stilstand tekende three alle werpers in het kader (tot ±16 km² panden + bomen) in één beeld, samen met de scène → de piek bij stoppen.
// Nu: werpers in ≤ 8 groepen (±0,5 mln driehoeken), één groep per beeld in een tweede schaduw-object (three's eigen schaduwpass via een hulpscène
// waarvan `children` de groep is; kaart niet wissen tussen de stappen). Klaar → wisselen + bestaande infade. Eerste kaart, rijden, 3D ver weg: oude pad.
const SHSPREAD = !QS.has('noshspread') && !H.LITE; let SP = null, shSpare = null, shScene = null, shCam = null, shRT = null;
function shStep() { // één groep tekenen; true = kaart compleet
  const sp = SP, live = sun.shadow;
  if (!shScene) {
    shScene = new THREE.Scene(); shCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1); shCam.position.set(0, 1e7, 0); shCam.updateMatrixWorld(); // ziet niets: alleen de schaduwpass telt
    shRT = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  }
  sun.updateMatrixWorld(); sun.target.updateMatrixWorld();
  if (!sp.groups) { // werpers binnen het nieuwe kader verzamelen en op gewicht (indices × instanties) verdelen
    sp.sh.updateMatrices(sun); const fr = sp.sh.getFrustum(), L = [], Wt = []; let tot = 0; sp.lights = [];
    scene.traverseVisible(o => {
      if (o.isLight) { sp.lights.push(o); return; }
      if (!o.castShadow || !(o.isMesh || o.isLine || o.isPoints) || !o.layers.test(camera.layers)) return;
      if (o.frustumCulled && !fr.intersectsObject(o)) return;
      const g = o.geometry, n = g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0, w = Math.max(1, n * (o.isInstancedMesh ? o.count : 1));
      L.push(o); Wt.push(w); tot += w;
    });
    const n = Math.min(8, Math.max(1, Math.ceil(tot / 1.5e6))), per = tot / n; sp.groups = [[]]; let acc = 0;
    for (let k = 0; k < L.length; k++) { if (acc >= per && sp.groups.length < n) { sp.groups.push([]); acc = 0; } sp.groups[sp.groups.length - 1].push(L[k]); acc += Wt[k]; }
  }
  shScene.children = sp.lights.concat(sp.groups[sp.i]); shScene.fog = scene.fog; shScene.environment = scene.environment; // zelfde lichten/mist → zelfde shaders
  const rt = renderer.getRenderTarget(), cl = renderer.clear;
  if (sp.i) renderer.clear = () => {}; // vanaf deel 2 de kaart (kleur + diepte) laten staan
  sun.shadow = sp.sh; renderer.shadowMap.needsUpdate = true; renderer.setRenderTarget(shRT);
  try { renderer.render(shScene, shCam); } finally { renderer.clear = cl; sun.shadow = live; renderer.shadowMap.needsUpdate = false; renderer.setRenderTarget(rt); shScene.children = []; }
  return ++sp.i >= sp.groups.length;
}
function shCovers(m) {
  if (!SH_SKIP || camera !== ortho) return false;
  camera.updateMatrixWorld(); camera.getWorldDirection(shCd); if (Math.abs(shCd.y) < 1e-3) return false;
  for (let i = 0; i < 4; i++) {
    shCv.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, -1).unproject(camera); shCv.addScaledVector(shCd, (controls.target.y - shCv.y) / shCd.y).applyMatrix4(m);
    if (shCv.x < 0.01 || shCv.x > 0.99 || shCv.y < 0.01 || shCv.y > 0.99) return false;
  }
  return true;
}
let lastT = 0, moveT = 0, shadowDirty = true, shadowKey = '', moveNow = false, lastZ = 0;
const lastCP = new THREE.Vector3(), lastCT = new THREE.Vector3();
H.moving = () => moveNow; // slepen/zoomen/vliegen bezig (tot 250 ms erna); bij stilstand emit('still')
const PR = Math.min(devicePixelRatio, 2), PR_MOVE = Math.min(devicePixelRatio, 1);
// H.animate((now, dt) => …): één gedeelde tik voor alles wat beweegt (20/s, Zuinig 10/s; niet als de tab verborgen is); return false = stoppen.
// Modules houden geen eigen klokje bij: alles stapt samen → hooguit één nabewerking per tik. H.animMs() = huidige tik (ms).
// Return 'post' = alleen de nabewerking veranderde (scène niet opnieuw renderen, alleen iso), 'none' = deze tik niets.
// Geeft een stop-functie terug. Bewegende dingen werpen geen schaduw (schaduwkaart staat stil); H.shadowDirty() = schaduw één keer verversen.
const anims = new Set(); let animT = 0, postDirty = false;
H.animate = (fn, src) => { if (src) fn.src = src; anims.add(fn); redraw(); return () => anims.delete(fn); }; // src = naam in de meter (wie vraagt hele beelden)
// perf 95 (?noidle = uit): 10 s zonder invoer → tik 10/s; venster zonder focus/verborgen → tik gepauzeerd; op accu → automatisch Zuinig (autoZ, niet opgeslagen)
const IDLE = !QS.has('noidle'); let autoZ = false, awake = true;
const zuinigNow = () => !!fxOn.zuinig || autoZ;
// B1 (?nostil = uit): sierbeweging (wolken/lucht, looks, verkeer, wielen) bevriest 3 s na de laatste invoer → stilstand = 0 beelden; zonder bewegen hooguit 10/s.
// Laden, groeien, schaduw infaden e.d. (functioneel) lopen door. Elke invoer (muis/toets/wiel/aanraken) wekt ze weer.
const STIL = !QS.has('nostil'), STIL_MS = 3000, AMBIENT = new Set(['lucht', 'looks', 'verkeer', 'wielen']);
const ambientOff = now => STIL && now - inputT > STIL_MS;
const animMs = () => zuinigNow() || (IDLE && performance.now() - inputT > 10000) || (STIL && !moveNow) ? 100 : 50; H.animMs = animMs;
if (IDLE) {
  const inFrame = window !== window.top; // in een iframe (ontwerppagina's) heeft de app nooit focus → anders blijven wolken/onthullen stilstaan
  const wake = () => { const a = !document.hidden && (inFrame || document.hasFocus()); if (a && !awake) { animT = 0; redraw(); } awake = a; };
  addEventListener('blur', wake); addEventListener('focus', wake); document.addEventListener('visibilitychange', wake); wake();
  H.isAwake = () => awake; // B1: achtergrond-laden (LOAD.fill) alleen met vensterfocus
}
H.shadowDirty = () => { shadowDirty = true; redraw(); };
const IDLE_MS = 120000; let inputT = performance.now();
for (const ev of ['pointerdown', 'pointermove', 'wheel', 'keydown', 'touchstart']) addEventListener(ev, () => { const was = performance.now() - inputT > (STIL ? STIL_MS : IDLE_MS); inputT = performance.now(); if (was) redraw(); }, { passive: true });
// iso: scrollen = één zoomstand verder (vloeiend, punt onder de muis blijft staan); trackpad: kleine stapjes optellen
let wAcc = 0, wT = 0, wLock = 0;
function isoWheel(e) {
  if (camera !== ortho || !controls.enabled) return;
  e.preventDefault(); e.stopImmediatePropagation();
  const now = performance.now(); inputT = now;
  if (now - wT > 250) wAcc = 0;
  wT = now; wAcc += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1);
  if (Math.abs(wAcc) < 40 || now < wLock) return;
  const dir = Math.sign(wAcc); wAcc = 0;
  H.isoZoom(dir, e.clientX, e.clientY);
}
H.zoomStep = dir => { // knoppen − / +: iso = vaste zoomstand, anders afstand × 1,8
  if (camera === ortho) return H.isoZoom(dir);
  const [x, y] = toRD(controls.target), d = camera.position.distanceTo(controls.target) * Math.pow(1.8, dir);
  H.flyTo(x, y, { dist: Math.max(controls.minDistance, Math.min(controls.maxDistance, d)), ms: 380, arc: false }); emit('interact');
};
H.isoZoom = (dir, cx, cy) => { // dir +1 = verder uit, −1 = dichterbij; cx/cy = schermpunt dat blijft staan (anders midden)
  if (camera !== ortho) return;
  const h0 = isoHalf(), k = Math.max(0, Math.min(ISO_LEVELS.length - 1, levelOf(fly?.hb ?? h0) + dir)), h1 = ISO_LEVELS[k];
  if (Math.abs(h1 - (fly?.hb ?? h0)) / h1 < 0.01) return;
  wLock = performance.now() + 260;
  let T = controls.target.clone();
  if (cx !== undefined) { // ortho = affien: doel schaalt t.o.v. het punt onder de muis
    const r = renderer.domElement.getBoundingClientRect(), P = new THREE.Vector3();
    ndc.set((cx - r.left) / r.width * 2 - 1, -(cy - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera);
    if (ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -T.y), P)) T = P.add(T.sub(P).multiplyScalar(h1 / h0));
  }
  const [x, y] = toRD(T); H.flyTo(x, y, { half: h1, ms: 900, arc: false, zfx: true }); emit('interact');
};
