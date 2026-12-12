// Zuid-Limburg 3D — kern/lus.js: prestatiemeter, animatietik, iso-zoom (renderlus zelf: kern/toetsen.js).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Prestatiemeter (toets P; Shift+P = continu tekenen voor een eerlijke fps-meting) ----------
// Telt per getekend beeld: draw calls/driehoeken (alle passes incl. schaduw/posts), CPU-tijd (tekenen + rest van de tik), GPU-tijd (timestamps, H.gpuTs).
const M = { af: {}, on: false, stress: false, el: null, raf: 0, full: 0, post: 0, shadow: 0, cpu: 0, cpuMax: 0, tick: 0, gpu: {}, gpuF: new Set(), calls: 0, tris: 0, t0: 0, tick0: 0, last: 0, fr: 0 };
function meterKey(e) {
  if ((e.key !== 'p' && e.key !== 'P') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) return;
  if (e.shiftKey) { M.stress = !M.stress; if (M.stress) M.on = true; } else { M.on = !M.on; if (!M.on) M.stress = false; }
  if (M.on && !M.el) {
    M.el = document.createElement('pre');
    M.el.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:99;margin:0;padding:8px 10px;background:rgba(20,18,16,.82);color:#f3ead8;font:12px/1.35 ui-monospace,monospace;border-radius:6px;pointer-events:none;white-space:pre';
    document.body.appendChild(M.el);
  }
  if (M.el) M.el.style.display = M.on ? '' : 'none';
  if (!M.on) renderer.info.autoReset = true;
  M.last = 0; redraw();
}
function mBegin(full) {
  if (!M.on) return;
  renderer.info.autoReset = false; renderer.info.reset();
  if (full && renderer.shadowMap.needsUpdate) M.shadow++;
  M.fr++;
  M.t0 = performance.now();
}
function mEnd(full) {
  if (!M.on) return;
  const t = performance.now(), d = t - M.t0;
  M.cpu += d; M.cpuMax = Math.max(M.cpuMax, d); M.tick += t - M.tick0;
  if (full) { M.full++; M.calls = renderer.info.render.calls; M.tris = renderer.info.render.triangles; } else M.post++;
}
function meterShow(now) {
  if (!M.last) { M.last = now; return; }
  const sec = (now - M.last) / 1000; if (sec < 0.5) return;
  const n = M.full + M.post, f = v => v.toFixed(1), ri = renderer.info, sz = renderer.getDrawingBufferSize(new THREE.Vector2());
  const gn = M.gpuF.size, ge = Object.entries(M.gpu), gpu = gn ? ge.reduce((a, [, v]) => a + v, 0) / gn : null;
  let dn = 0; for (const o of dyn) if (o.visible) dn++;
  M.el.textContent = [
    `fps scherm ${f(M.raf / sec)} · getekend ${f(M.full / sec)}/s + alleen-post ${f(M.post / sec)}/s${M.stress ? '  [continu]' : ''}`,
    `CPU beeld (incl. labels) ${n ? f(M.cpu / n) : '–'} ms (max ${f(M.cpuMax)}) · hele tik ${n ? f(M.tick / n) : '–'} ms`,
    `GPU ${gpu == null ? '– (timestamps' + (renderer.backend?.isWebGPUBackend ? '' : ', WebGL2-terugval: alleen Chrome') + ')' : f(gpu) + ' ms/beeld: ' + ge.map(([k, v]) => k + ' ' + f(v / gn)).join(' · ')}`,
    `draw calls ${M.calls} · driehoeken ${(M.tris / 1e6).toFixed(2)} M · schaduwkaart ${M.shadow}× ververst`,
    `modus ${camera === ortho ? 'iso (' + (sz.y / (2 * isoHalf())).toFixed(2) + ' px/m)' : 'persp'} · ${sz.x}×${sz.y} px (pr ${renderer.getPixelRatio()}) · posts ${posts.filter(p => p.enabled !== false).length} · bewegend ${dn} · animaties ${anims.size}${Object.keys(M.af).length ? ' (hele beelden/s: ' + Object.entries(M.af).map(([k, v]) => k + ' ' + f(v / sec)).join(', ') + ')' : ''}`,
    `renderer ${renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2-terugval'} · shaders ${ri.programs?.length ?? '?'} · geometrieën ${ri.memory.geometries} · texturen ${ri.memory.textures}`,
    H.benchInfo ? H.benchInfo() : '', // iso/bench.js: Hz · MRT · float_blend · browser
    'P = sluiten · Shift+P = continu tekenen aan/uit',
  ].join('\n');
  Object.assign(M, { af: {}, last: now, raf: 0, full: 0, post: 0, shadow: 0, cpu: 0, cpuMax: 0, tick: 0, gpu: {} }); M.gpuF.clear();
}
addEventListener('keydown', meterKey);
// GPU-tijd via timestamp-queries (trackTimestamp, kern/pand.js). Eén keer per beeld na de laatste
// renderer.render(): H.gpuTs('naam') haalt alle render-tijden sinds de vorige keer op (incl. schaduw, grond-pass, bakken) → meter P (regel GPU, per naam)
// + iso/bench.js (H.onGpuMs). Kost niets als meter en bench uit staan.
const GTS = new Set(); H.onGpuMs = fn => { GTS.add(fn); return () => GTS.delete(fn); };
H.gpuTs = (label = 'beeld') => {
  if (!H.gpuReady || (!M.on && !GTS.size)) return;
  const fr = M.fr;
  renderer.resolveTimestampsAsync(THREE.TimestampQuery.RENDER).then(ms => { ms ??= renderer.info.render.timestamp; if (!(ms > 0)) return;
    if (M.on) { M.gpu[label] = (M.gpu[label] || 0) + ms; M.gpuF.add(fr); } for (const fn of GTS) fn(ms, label); }).catch(() => {});
};

// ---------- Renderlus (alleen tekenen als er iets veranderde) ----------
const ease = t => t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
let slowT = 0, slowN = 0, slowSaid = false;
let lastT = 0, moveT = 0, shadowDirty = true, shadowKey = '', moveNow = false, lastZ = 0;
const lastCP = new THREE.Vector3(), lastCT = new THREE.Vector3();
H.moving = () => moveNow; // slepen/zoomen/vliegen bezig (tot 250 ms erna); bij stilstand emit('still')
const PR = Math.min(devicePixelRatio, 2), PR_MOVE = Math.min(devicePixelRatio, 1);
// H.animate((now, dt) => …): één gedeelde tik voor alles wat beweegt (20/s, Zuinig 10/s; niet als de tab verborgen is); return false = stoppen.
// Modules houden geen eigen klokje bij: alles stapt samen → hooguit één nabewerking per tik. H.animMs() = huidige tik (ms).
// Return 'post' = alleen de nabewerking veranderde (scène niet opnieuw renderen, alleen iso), 'none' = deze tik niets.
// Geeft een stop-functie terug. Bewegende dingen werpen geen schaduw (schaduwkaart staat stil); H.shadowDirty() = schaduw één keer verversen.
// Return 'dyn' (A1) = alleen de bewegende laag veranderde (H.addDynamic): kern/post.js legt die over het bewaarde eindbeeld i.p.v. de hele ketting.
// Elke andere 'post' = ketting opnieuw (H.chainDirty). Naar kern/toetsen.js gaat 'dyn' als 'post'.
const anims = new Set(); let animT = 0, postDirty = false;
// A2 (?oudtik = oud): sierbewegers (AMBIENT) stappen samen op één klok van max 15/s (allemaal in dezelfde tik → één nabewerking);
// tijdens bewegen (scène wordt toch elk beeld getekend) ongeremd. Elke beweger krijgt zijn eigen dt sinds zijn vorige stap.
const OUDTIK = QS.has('oudtik'), AMB_MS = 1000 / 15; let ambT = -1e9, ambAt = -1, ambGo = false;
const ambDue = now => { if (now !== ambAt) { ambAt = now; ambGo = now - ambT >= AMB_MS - 4; if (ambGo) ambT = now; } return ambGo; };
H.animate = (fn, src) => { // src = naam in de meter (wie vraagt hele beelden)
  let last = 0;
  const amb = !OUDTIK && AMBIENT.has(src), w = (now, dt) => {
    if (amb && !moveNow && !ambDue(now)) return 'none';
    const r = fn(now, last ? Math.min(200, now - last) : dt); last = now;
    if (r === 'dyn') return 'post';
    if (r === 'post') H.chainDirty?.(); // kern/post.js
    return r;
  };
  if (src) w.src = src; anims.add(w); redraw(); return () => anims.delete(w); };
// R5 C2 (?nieuwbudget = aan; standaard UIT: bench zonder vsync 124/115 vs oud 127/136 fps, p95 slechter — zonder vsync geen vrije tijd na het beeld): laadwerk (vakken in stukjes, woningdetails, groen) in de vrije tijd NÁ het beeld, met één gedeeld budget
// i.p.v. elk zijn eigen stukje vóór het tekenen (was 4 ms vakken + 6 ms woning + 8 vakken groen per 0,7 s, los opgeteld).
// H.idleWork(fn): fn(end) werkt tot performance.now() >= end, true = nog meer werk. Volgorde = aanmeldvolgorde (vakken eerst).
// Na de rAF (alle rAF-callbacks incl. tekenen) een bericht → taak ná het beeld; budget = rest van het beeld (16,7 ms − beeldtijd), min IW_MIN, max IW_MAX.
const OUDBUDGET = !QS.has('nieuwbudget'), IW = new Set(), IW_MIN = 3, IW_MAX = 10, IW_FRAME = 1000 / 60, iwCh = new MessageChannel(); let iwOn = false, iwRaf = 0;
const iwFrame = t => { iwRaf = t; iwCh.port2.postMessage(0); };
iwCh.port1.onmessage = () => {
  const now = performance.now(), end = now + Math.max(IW_MIN, Math.min(IW_MAX, IW_FRAME - (now - iwRaf) - 1));
  for (const fn of IW) { if (performance.now() >= end) break; let more = false; try { more = fn(end); } catch (e) { console.error('idleWork', e); } if (!more) IW.delete(fn); }
  if (IW.size) requestAnimationFrame(iwFrame); else iwOn = false;
};
H.idleWork = OUDBUDGET ? null : fn => { IW.add(fn); if (!iwOn) { iwOn = true; requestAnimationFrame(iwFrame); } };
// B2 (?precompile = aan): object met een nieuwe materiaalsoort → eerst compileAsync in de context van de scène-pass (doel + MRT van GP.sp, kern/post.js),
// zolang buiten alle lagen (layers.mask = 0; zichtbaarheid niet, die is van kern/hlod.js/tegels.js); three tekent het pas als de pipeline klaar is
// → geen hapering bij het eerste vak met nieuwe materialen. Daarna laag terug + redraw. Schaduw- en bewegende-laag-pipelines compileren nog bij eerste gebruik.
// v0.24.1: standaard UIT (?precompile = aan). three r187 bouwt de shaders in compileAsync pas na een await (getForRenderAsync), en MRTNode.setup leest dan
// renderer.getRenderTarget() — dat is dan al teruggezet → shader met 1 uitgang voor het 2-kleurendoel van GP.sp → 'Color target has no corresponding fragment output', kaart leeg.
const PRECOMP = QS.has('precompile'), seenMat = new WeakSet();
H.precompile = (...objs) => {
  if (!PRECOMP || !H.gpuReady || !GP.sp || !renderer.compileAsync) return;
  const hid = [];
  for (const obj of objs) obj?.traverse(o => { if (!o.isMesh || !o.material || o.userData._pcM !== undefined) return;
    let nw = false; for (const m of Array.isArray(o.material) ? o.material : [o.material]) if (!seenMat.has(m)) { seenMat.add(m); nw = true; }
    if (nw && o.layers.mask) { o.userData._pcM = o.layers.mask; hid.push(o); } });
  if (!hid.length) return;
  const show = () => { for (const o of hid) { if (!o.layers.mask) o.layers.mask = o.userData._pcM; delete o.userData._pcM; } shadowDirty = true; redraw(); };
  const g = new THREE.Group(), rt = renderer.getRenderTarget(), mrt = renderer.getMRT(), sp = GP.sp, vis = hid.map(o => o.visible);
  let p;
  try { // compileAsync legt de lijst synchroon vast (vóór de eerste await): even zichtbaar op laag 0, eigen groepje (wereldmatrices staan al)
    sp.setSize(...renderer.getDrawingBufferSize(new THREE.Vector2()).toArray());
    renderer.setRenderTarget(sp.renderTarget); renderer.setMRT(sp._mrt ?? null);
    for (const o of hid) { o.visible = true; o.layers.mask = 1; }
    g.children = hid; g.matrixWorldAutoUpdate = false; g.matrixAutoUpdate = false;
    p = renderer.compileAsync(g, camera, scene);
  } catch (e) { p = Promise.reject(e); }
  finally { g.children = []; hid.forEach((o, i) => { o.visible = vis[i]; o.layers.mask = 0; }); renderer.setRenderTarget(rt); renderer.setMRT(mrt); }
  p.then(show, show);
};
on('terrain', c => H.precompile(c.terrain)); on('chunk', c => H.precompile(c.mesh)); // vakken (kern/muren.js); andere modules mogen H.precompile(obj) zelf aanroepen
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
