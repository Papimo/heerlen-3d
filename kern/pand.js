// Zuid-Limburg 3D — kern/pand.js: pand-textuur (86): per pand texels i.p.v. attributen.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Pand-textuur (roadmap 86, ?nopandtex = oude attributen per hoekpunt) ----------
// Per hoekpunt alleen aPand (2× u16) = texel van het pand; één RGBA32F-textuur voor alle vakken, PW breed, 3 textuurrijen per pand-rij:
// rij +0 = (groei-start, voet, seed, bouwjaar), +1 = (dakoppervlak m², hoogte dm, lange as, biz hoek×256 + plat), +2 = vrij voor 87 (kleur/oplichten/verbergen).
// Pand-rij 0 is gereserveerd: texel 0 = neutraal (geometrie zonder aPand leest die = staat al), texel 1 = ver-weg-variant (seed 0,37).
const PANDTEX = true; // altijd: de node-materialen lezen alleen de pand-textuur (?nopandtex vervallen, fase 3)
const PW = 256, PAND = { tex: null, data: null, buf: null, rows: 0, next: 1, fresh: false };
H.pand = PAND; H.PANDTEX = PANDTEX;
// B5: pand-data als storage buffer (array<vec4>, index = texelrij × PW + kolom; zelfde indeling als de textuur) → pandPush schrijft alleen de
// gewijzigde pand-rijen naar de GPU i.p.v. de hele textuur. Alleen WebGPU-backend (forceWebGL kent geen storage in de vertex shader → textuur).
// ?pandtex = oude textuur. H.CMP = compute/storage mogelijk (WebGPU-backend); vóór renderer.init een gok, daarna echt (init hieronder).
const _QS0 = new URLSearchParams(location.search);
H.CMP = !(H.FWGL ?? (_QS0.has('webgl') || !navigator.gpu));
let PSTORE = H.CMP && !_QS0.has('pandtex');
const pandFree = []; // B3: [r0, n] van ontladen vakken, eerst daaruit (anders groeit de textuur bij elk rondkijken)
function pandFreeRows(r0, n) { if (n > 0) pandFree.push([r0, n]); }
function pandMake(rows) { // opslag (opnieuw) maken met rows pand-rijen; oude inhoud mee
  const d = new Float32Array(PW * rows * 3 * 4);
  if (PAND.data) d.set(PAND.data.subarray(0, Math.min(PAND.data.length, d.length))); else d[4 + 2] = 0.37;
  if (PSTORE) {
    const grow = !!PAND.buf;
    PAND.buf = new THREE.StorageBufferAttribute(d, 4); PAND.data = d; PAND.rows = rows; PAND.fresh = true;
    if (grow) H.gpuReAll?.(); // groter (zeldzaam): materialen opnieuw binden (opslag-binding wisselt anders pas bij een volle verversing)
  } else {
    const t = new THREE.DataTexture(d, PW, rows * 3, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    if (PAND.tex) PAND.tex.dispose();
    PAND.tex = t; PAND.data = d; PAND.rows = rows; PAND.fresh = true; GU.uPand.value = t; // TSL leest via onRenderUpdate (kern/shaders.js pand())
  }
}
H.pandBuf = () => { if (!PSTORE) return null; if (!PAND.buf) pandMake(Math.max(1024, PAND.next + 256)); return PAND.buf; }; // kern/shaders.js pand(); null = textuur
function pandAlloc(n) { // n pand-rijen reserveren → eerste pand-rij; te klein = grotere opslag (alles opnieuw naar de GPU, zeldzaam)
  for (let k = 0; k < pandFree.length; k++) { const f = pandFree[k]; if (f[1] >= n) { const r = f[0]; f[0] += n; f[1] -= n; if (!f[1]) pandFree.splice(k, 1); return r; } }
  const r0 = PAND.next; PAND.next += n;
  if (PAND.next > PAND.rows) pandMake(PSTORE ? Math.max(1024, PAND.next + 512) : PAND.next + 96);
  return r0;
}
function pandPush(r0, n) { // pand-rijen r0…r0+n gewijzigd → naar de GPU (nieuwe opslag gaat vanzelf)
  if (PAND.fresh || !renderer) { PAND.fresh = false; return; }
  if (PSTORE) { // alleen deze rijen; GPU-buffer bestaat pas na het eerste tekenen (dan gaat de hele inhoud mee)
    const b = PAND.buf, bk = renderer.backend, gb = b && bk.get(b).buffer; if (!gb) return;
    b.addUpdateRange(r0 * 3 * PW * 4, n * 3 * PW * 4); bk.updateAttribute(b); b.clearUpdateRanges?.(); return;
  }
  PAND.tex.needsUpdate = true; // hele textuur opnieuw (copyTextureToTexture vóór init/zonder upload faalt onder WebGPU)
}
H.pandStore = () => PSTORE; // ?bench/console: storage buffer (true) of textuur
// groeien + bouwjaar-filter per pand: kern/shaders.js grow() (TSL)
let growFloor = 0; const growing = new Set(); // growFloor: intro houdt groeien tegen tot de wolken openbreken
let dirty = true;
const QS = new URLSearchParams(location.search); // testschakelaars: ?nopost ?noshadow
let full = true; // dirty zonder full = alleen de camera schoof
const WHY = QS.has('drawwhy') ? {} : null; H.drawWhy = () => WHY; // B1: ?drawwhy = tel wie hele beelden vraagt (redraw-aanroeper / animate-naam)
const why = k => { if (WHY) WHY[k] = (WHY[k] || 0) + 1; };
const redraw = () => { dirty = true; full = true; if (WHY) why('redraw ' + ((new Error().stack || '').split('\n')[2] || '?').trim().replace(/^at /, '').replace(/\(?file:.*\/(?=[^/]+:\d+:\d+\)?$)/, '').replace(/:\d+\)?$/, '')); };
const DBG_U = { value: new THREE.Vector2(1, 1) }; // schakelaars omlijning (x = vlaklijnen, y = dieptelijnen), kern/post.js
H.redraw = redraw;
let inkW = 1; // dikte omlijning (1 = ±2 px, 2 = ±4 px, schakelaar Sfeer › Dikke lijnen = fxOn.dik)
H.VERSION = '0.28.2'; // getoond onderaan (ui.js #attr); bij release ophogen
// na de upload naar de GPU de kopie in het werkgeheugen weggooien (canvas → 1×1, DataTexture-data → null). Opnieuw tekenen = nieuw canvas/nieuwe textuur
H.freeAfterUpload = tex => { tex.onUpdate = () => { tex.onUpdate = null; const im = tex.image; if (im && im.getContext) im.width = im.height = 1; else if (im && im.data) im.data = null; }; return tex; };

// P2.3 (v0.25 proef, R5 A2 standaard aan: zonder 60 Hz-plafond +12% TOTAAL samen met P2.1; ?oudrefresh = oud): three ververst per object per beeld ALLE bindings (_update/_updateBindings/updateNode = ±12% CPU) zodra een materiaal nodes heeft (NodeMaterialObserver.hasNode).
// Nu: scène-meshes zonder object-uniforms (updateType 'object') → alleen delen/wijzigingen (equals: matrix, geometrie, lichten); `onRenderUpdate`-uniforms landen in renderGroup (één keer per render).
if (!QS.has('oudrefresh') && THREE.NodeMaterialObserver && THREE.UniformNode && THREE.TSL.renderGroup) {
  const OBS = THREE.NodeMaterialObserver.prototype, UN = THREE.UniformNode.prototype, RG = THREE.TSL.renderGroup, OG = THREE.TSL.objectGroup, nr = OBS.needsRefresh, ug = UN.generate;
  UN.generate = function (b, o) { if (this.groupNode === OG && this.updateType === 'render' && this.constructor === THREE.UniformNode) this.groupNode = RG; return ug.call(this, b, o); }; // alleen gewone uniforms (geen textuur/buffer: getSharedBindGroup wil nodeUniform)
  OBS.needsRefresh = function (ro, nf) {
    if (this.fastRef === undefined) {
      const st = ro.getNodeBuilderState(), ob = ro.object;
      this.fastRef = !!(ob.isMesh && !ob.isQuadMesh && st && st.updateNodes && !st.updateNodes.some(n => n.updateType === 'object'));
      if (this.fastRef) this.hasNode = false;
    }
    return nr.call(this, ro, nf);
  };
}
// v0.28.2 (?oudstatisch = oud): bovenstaande fastRef slaat in de praktijk nooit aan: elk mesh heeft object-uniforms (ModelNode wereldmatrix, normaalmatrix,
// MaterialReferenceNode kleur e.d.) → hasNode → three doet per object per pass elk beeld een volle verversing (FULL: alle bindings vergelijken/schrijven),
// ook in stilstaande vak-bundels (2200 schuiven: _renderBundle ±27% CPU, echt beeld 15-20 ms). Nu: tijdens bewegen (H.moving) voor een object in een
// statische bundel, bevroren matrix (H.freeze) en ongewijzigd materiaal (version) three's eigen statisch-pad (hasNode even uit → SHARED: alleen
// gedeelde render-uniforms). Object-uniforms (matrix, materiaalkleur, kale uniform(vec)) worden pas bij stilstand weer bijgewerkt (≤250 ms na loslaten).
if (!QS.has('oudstatisch') && THREE.NodeMaterialObserver) {
  const OBS = THREE.NodeMaterialObserver.prototype, nr2 = OBS.needsRefresh;
  OBS.needsRefresh = function (ro, nf) {
    const o = ro.object, m = ro.material;
    if (this.hasNode && this._stV === m.version && ro.bundle?.static === true && !o.matrixAutoUpdate && !o.matrixWorldNeedsUpdate && H.moving?.()) {
      this.hasNode = false; try { return nr2.call(this, ro, nf); } finally { this.hasNode = true; }
    }
    this._stV = m.version; return nr2.call(this, ro, nf);
  };
}
// G (v0.27, ?oudupload = uit): WebGPURenderer roept attribute.onUploadCallback nooit aan (WebGLRenderer wel) → `attr.onUpload(function () { this.array = null; })`
// in iso/ground.js e.d. deed niets en de JS-kopie bleef staan. Nu na het aanmaken van de GPU-buffer (synchroon: WebGPU mappedAtCreation / gl.bufferData).
// three leest daarna nog array.constructor / BYTES_PER_ELEMENT (vertex-indeling, index-type) → null wordt een lege array van hetzelfde type; count blijft.
// H.dropOnUpload(geo): alle attributen + index van een geometrie zo loslaten (alleen voor geometrie die de CPU daarna niet meer leest!).
const dropArr = function () { this.array = new this.array.constructor(0); };
H.dropOnUpload = g => { if (!g || QS.has('oudupload')) return g; for (const k in g.attributes) g.attributes[k].onUploadCallback = dropArr; if (g.index) g.index.onUploadCallback = dropArr; return g; };
function uploadHook(be) {
  const base = THREE.BufferAttribute.prototype.onUploadCallback;
  for (const k of ['createAttribute', 'createIndexAttribute']) { const f = be[k]; if (!f) continue;
    be[k] = function (a, ...r) { const out = f.call(this, a, ...r), C = a.array?.constructor; // na de aanroep: three kan het type omzetten (Uint16 → Uint32)
      if (a.onUploadCallback && a.onUploadCallback !== base) { a.onUploadCallback(); if (!a.array && C) a.array = new C(0); }
      return out; }; }
}
function init() {
  const el = document.getElementById('view');
  try {
    // één codepad (fase 3): altijd WebGPURenderer; ?webgl of geen navigator.gpu = forceWebGL (zelfde TSL → GLSL). H.FWGL zet index.html (chat C)
    const fwgl = H.FWGL ?? (QS.has('webgl') || !navigator.gpu);
    renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance', forceWebGL: !!fwgl, trackTimestamp: true });
    renderer.init().then(() => { H.gpuReady = true;
      if (!QS.has('oudupload')) uploadHook(renderer.backend);
      H.CMP = !!renderer.backend.isWebGPUBackend; // B4/B5: compute + storage alleen op de WebGPU-backend
      if (PSTORE && !H.CMP) { PSTORE = false; const d = PAND.data; PAND.buf = null; if (d) { PAND.data = d; pandMake(PAND.rows); } H.gpuReAll?.(); } // toch WebGL2: terug naar textuur
      console.info('heerlen-3d: backend ' + (renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2 (forceWebGL)')); redraw(); })
      .catch(e => { console.error(e); document.body.classList.add('no-webgl'); });
  } catch (e) { document.body.classList.add('no-webgl'); return; }
  H.renderer = renderer; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(el.clientWidth, el.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // three-PCF (sun.shadow.radius)
  renderer.shadowMap.autoUpdate = false; // zie renderlus: alleen bij stilstand + verandering
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);

  scene = H.scene = new THREE.Scene();
  // stilstaand spul: matrix één keer uitrekenen i.p.v. elk beeld (updateMatrixWorld kostte ±4 ms CPU/beeld). Later toegevoegde kinderen rekenen gewoon mee
  H.freeze = o => { o.traverse(x => { x.updateMatrix(); x.matrixAutoUpdate = false; }); return o; };
  // B3: geometrie die buffers deelt met andere (bv. bomen own()) weggooien zonder de gedeelde buffers: die eerst loskoppelen
  // (geometry.dispose() verwijdert anders ook gedeelde attribuut-/indexbuffers → andere vakken tekenen niet meer). aTA = eigen per mesh → wél weg.
  H.disposeShared = (...gs) => { for (const g of gs) { if (!g) continue; g.index = null; for (const k of Object.keys(g.attributes)) if (k !== 'aTA') g.deleteAttribute(k); g.dispose(); } };
  // P2.1 (R5 A2 standaard aan, ?oudmatrix = oud): renderer.render() roept scene.updateMatrixWorld() per pass (scène, schaduw, bewegende laag, …) aan; binnen één taak (= één beeld) volstaat één keer. Oud: elke pass opnieuw.
  if (!QS.has('oudmatrix')) { const um = scene.updateMatrixWorld; let klaar = false; scene.updateMatrixWorld = function (f) { if (klaar && !f) return; klaar = true; queueMicrotask(() => { klaar = false; }); um.call(this, f); }; }
  scene.onBeforeRender = (r, s, cam) => { if (!H.bunSkip) H.bundlePre?.(cam); // R5 A2: iso/bake.js zet bunSkip tijdens bake-renders (bundels dan los getekend)
  H.cullPre?.(cam); }; // B3: vak-bundels per camera (kern/vakken.js) · B4: bomen/props uitdunnen (kern/bossen.js)
  scene.background = SKY;
  scene.fog = new THREE.Fog(SKY, 7000, 18000);
  camera = persp = new THREE.PerspectiveCamera(42, el.clientWidth / el.clientHeight, 2, 40000);
  ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, 20000);
  const setOrtho = () => { const a = el.clientWidth / el.clientHeight; Object.assign(ortho, { left: -ISO_H0 * a, right: ISO_H0 * a, top: ISO_H0, bottom: -ISO_H0 }); ortho.updateProjectionMatrix(); };
  setOrtho();

  hemi = new THREE.HemisphereLight('#ffffff', '#8d8577', 1.6);
  scene.add(hemi);
  sun = new THREE.DirectionalLight('#fff4e2', 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.6;
  sun.shadow.camera.layers.enable(3); // B4: bronnen van compute-uitgedunde bomen/props (laag H.CULL_L, kern/bossen.js) werpen alleen nog schaduw
  sun.shadow.autoUpdate = false; sun.shadow.radius = 2; // alleen bij stilstand: gpuDraw zet needsUpdate. three-PCF (radius 2 ≈ zachte rand)
  scene.add(sun, sun.target);
  // live zonschaduw als TSL-knoop voor A's eigen cel-licht (kern/shaders.js lit()) → H.gpuSunSh(F) = float 0–1 (1 = zon).
  // Eén ShadowNode (three: T.shadow(light)) gedeeld via sun.shadow.shadowNode → three's eigen lichtketen (Lambert/Phong-node) gebruikt dezelfde kaart,
  // dus geen tweede schaduwkaart. Kaart tekenen = updateBefore van die knoop (sun.shadow.needsUpdate, gpuDraw). Gebakken stand: intensity = 0 (kern/toetsen.js) → 1.
  // Let op: sun.shadow niet verwisselen; de knoop houdt het schaduw-object van nu vast.
  {
    const T = THREE.TSL, SN = T.shadow(sun); sun.shadow.shadowNode = SN;
    const on = T.uniform(1).onRenderUpdate(() => H.shOn !== false && sun.castShadow && sun.visible ? 1 : 0), rcv = T.uniform(1).onObjectUpdate(({ object }) => object.receiveShadow ? 1 : 0);
    H.gpuSunSh = () => T.mix(T.float(1), T.float(SN), on.mul(rcv)); // F (wereldpositie) niet nodig: ShadowNode leest positionWorld/normalWorld zelf
  }

  controls = new THREE.OrbitControls(camera, renderer.domElement);
  H.controls = controls;
  controls.screenSpacePanning = false;          // slepen = over de grond schuiven (kaartgevoel)
  controls.zoomToCursor = true;
  controls.enableDamping = true; controls.dampingFactor = 0.12;
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.minDistance = 25; controls.maxDistance = 15000;
  controls.maxPolarAngle = 1.45;
  // geen controls 'change' → redraw: bij ortho (iso) vuurt die élke update (zoomChanged) → hele scène 15–30×/s bij stilstand. De lus vergelijkt zelf camera/doel/zoom (moved).
  // slepen: demping (OrbitControls) werkt per beeld → bij weinig beelden/s liep de kaart na loslaten nog seconden achter de muis aan
  // ("muis blijft vastzitten"). Schuiven dus zonder demping, alleen draaien gedempt. Muis los zonder pointerup → zelf loslaten.
  let dragId = 1; dragOn = false;
  const cdom = renderer.domElement;
  cdom.addEventListener('pointerdown', e => {
    dragId = e.pointerId;
    const act = e.pointerType === 'touch' ? controls.touches.ONE : controls.mouseButtons[['LEFT', 'MIDDLE', 'RIGHT'][e.button]];
    controls.enableDamping = act === THREE.MOUSE.ROTATE || act === THREE.TOUCH.ROTATE;
  });
  const release = e => { if (dragOn) cdom.dispatchEvent(new PointerEvent('pointerup', { pointerId: e.pointerId ?? dragId, pointerType: e.pointerType || 'mouse', clientX: e.clientX, clientY: e.clientY })); };
  // buiten het venster loslaten: browser (Linux) mist de pointerup en denkt zelf ook dat de knop nog vast is (e.buttons blijft 1)
  // → slepen stopt zodra de muis het venster verlaat (zoals een kaart in de browser die je over de rand sleept)
  const outside = e => e.clientX < 0 || e.clientY < 0 || e.clientX >= innerWidth || e.clientY >= innerHeight;
  cdom.addEventListener('pointermove', e => { if (e.pointerType === 'mouse' && (!e.buttons || outside(e))) release(e); });
  document.addEventListener('mouseout', e => { if (!e.relatedTarget) release({ clientX: e.clientX, clientY: e.clientY }); });
  document.documentElement.addEventListener('pointerleave', e => release(e));
  cdom.addEventListener('lostpointercapture', e => release(e));
  addEventListener('pointerup', e => { if (e.target !== cdom) release(e); });
  addEventListener('blur', () => release({}));
  document.addEventListener('visibilitychange', () => release({}));
  controls.addEventListener('start', () => { dragOn = true; controls.autoRotate = false; clearTimeout(idleT); emit('interact'); });
  controls.addEventListener('end', () => { const pan = !controls.enableDamping; dragOn = false; if (pan) glideStart(performance.now()); });
  cdom.addEventListener('pointerdown', () => { glide = null; panS.length = 0; });
  cdom.addEventListener('wheel', () => { glide = null; }, { passive: true });
  controls.addEventListener('end', () => {
    if (camera === ortho && !fly) { const h = isoHalf(), s = snapHalf(h); if (Math.abs(s - h) / h > 0.01) { const [x, y] = toRD(controls.target); H.flyTo(x, y, { half: s, ms: 300, arc: false }); } } // knijpen: naar dichtstbijzijnde zoomstand
  });
  renderer.domElement.addEventListener('wheel', isoWheel, { capture: true, passive: false }); // vóór OrbitControls

  addEventListener('resize', () => {
    persp.aspect = el.clientWidth / el.clientHeight; persp.updateProjectionMatrix(); setOrtho();
    renderer.setSize(el.clientWidth, el.clientHeight); redraw();
  });
  setupPicking(renderer.domElement);
  applyNight();
  requestAnimationFrame(loop);
  if (area) start();
}
