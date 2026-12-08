// Zuid-Limburg 3D — kern/pand.js: pand-textuur (86): per pand texels i.p.v. attributen.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Pand-textuur (roadmap 86, ?nopandtex = oude attributen per hoekpunt) ----------
// Per hoekpunt alleen aPand (2× u16) = texel van het pand; één RGBA32F-textuur voor alle vakken, PW breed, 3 textuurrijen per pand-rij:
// rij +0 = (groei-start, voet, seed, bouwjaar), +1 = (dakoppervlak m², hoogte dm, lange as, biz hoek×256 + plat), +2 = vrij voor 87 (kleur/oplichten/verbergen).
// Pand-rij 0 is gereserveerd: texel 0 = neutraal (geometrie zonder aPand leest die = staat al), texel 1 = ver-weg-variant (seed 0,37).
const PANDTEX = typeof WebGL2RenderingContext !== 'undefined' && !new URLSearchParams(location.search).has('nopandtex');
const PW = 256, PAND = { tex: null, data: null, rows: 0, next: 1, fresh: false };
H.pand = PAND; H.PANDTEX = PANDTEX;
const pandFree = []; // B3: [r0, n] van ontladen vakken, eerst daaruit (anders groeit de textuur bij elk rondkijken)
function pandFreeRows(r0, n) { if (n > 0) pandFree.push([r0, n]); }
function pandAlloc(n) { // n pand-rijen reserveren → eerste pand-rij; te klein = grotere textuur (alles opnieuw naar de GPU, zeldzaam)
  for (let k = 0; k < pandFree.length; k++) { const f = pandFree[k]; if (f[1] >= n) { const r = f[0]; f[0] += n; f[1] -= n; if (!f[1]) pandFree.splice(k, 1); return r; } }
  const r0 = PAND.next; PAND.next += n;
  if (PAND.next > PAND.rows) {
    const rows = PAND.next + 96, d = new Float32Array(PW * rows * 3 * 4);
    if (PAND.data) d.set(PAND.data); else d[4 + 2] = 0.37;
    const t = new THREE.DataTexture(d, PW, rows * 3, THREE.RGBAFormat, THREE.FloatType);
    t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
    if (PAND.tex) PAND.tex.dispose();
    PAND.tex = t; PAND.data = d; PAND.rows = rows; PAND.fresh = true; GU.uPand.value = t; H.gpuPandTex?.(t); // ?webgpu: TSL-knopen (kern/shaders.js gpuMat)
  }
  return r0;
}
function pandPush(r0, n) { // pand-rijen r0…r0+n naar de GPU (alleen dat stuk; een nieuwe textuur gaat vanzelf in zijn geheel)
  if (PAND.fresh || !renderer) { PAND.fresh = false; return; }
  if (H.GPU) { PAND.tex.needsUpdate = true; return; } // proef: hele textuur opnieuw (copyTextureToTexture vóór init/zonder upload faalt)
  const src = new THREE.DataTexture(PAND.data.subarray(r0 * 3 * PW * 4, (r0 + n) * 3 * PW * 4), PW, n * 3, THREE.RGBAFormat, THREE.FloatType);
  if (+THREE.REVISION > 160) renderer.copyTextureToTexture(src, PAND.tex, null, new THREE.Vector2(0, r0 * 3)); else renderer.copyTextureToTexture(new THREE.Vector2(0, r0 * 3), src, PAND.tex); src.dispose();
}
const PAND_GLSL = PANDTEX ? `
uniform highp sampler2D uPand; attribute vec2 aPand; vec4 pdA, pdB;
void pandRead() { ivec2 t = ivec2(aPand + 0.5); pdA = texelFetch(uPand, t, 0); pdB = texelFetch(uPand, t + ivec2(0, 1), 0); }
#define pGrow pdA.x
#define pGBase pdA.y
#define pSeed pdA.z
#define pInfo vec4(pdA.w, pdB.xyz)
#define pBiz (vec2(floor(pdB.w / 256.0), mod(pdB.w, 256.0)) / 255.0)
#define pHl texelFetch(uPand, ivec2(aPand + 0.5) + ivec2(0, 2), 0)
` : `
#define pHl vec4(0.0)
attribute float aGrow, aGBase, aSeed; attribute vec4 aInfo; attribute vec2 aBiz;
void pandRead() {}
#define pGrow aGrow
#define pGBase aGBase
#define pSeed aSeed
#define pInfo aInfo
#define pBiz aBiz
`;
const GROW_GLSL = `
uniform float uGT, uGOn, uGDur; uniform vec3 uEra;${PAND_GLSL}
vec3 growB(vec3 p) {
  if (uGOn < 0.5) return p;
  pandRead();
  float k = clamp((uGT - pGrow) / uGDur, 0.0, 1.0);
  if (k <= 0.0) return vec3(0.0, -1e5, 0.0); // nog niet aan de beurt: weg
  float q = k - 1.0; p.y = pGBase + (p.y - pGBase) * (1.0 + 2.70158 * q * q * q + 1.70158 * q * q); // uit de grond, klein beetje doorschieten
  return p; }
`;
function addGrow(s) {
  Object.assign(s.uniforms, GU);
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>' + GROW_GLSL)
    .replace('#include <begin_vertex>', `#include <begin_vertex>
pandRead(); transformed = growB(transformed);
if (uEra.z > 0.0 && (pInfo.x < uEra.x || pInfo.x > uEra.y)) { // bouwjaar-filter: rest krimpt de grond in (licht verspringend per pand), aInfo uit isoPal
  float k = clamp(uEra.z * 1.5 - pSeed * 0.5, 0.0, 1.0), f = 1.0 - k * k * (3.0 - 2.0 * k);
  transformed = f < 0.01 ? vec3(0.0, -1e5, 0.0) : vec3(transformed.x, pGBase + (transformed.y - pGBase) * f, transformed.z); }`);
}
let growFloor = 0; const growing = new Set(); // growFloor: intro houdt groeien tegen tot de wolken openbreken
let dirty = true;
const QS = new URLSearchParams(location.search); // testschakelaars: ?nopost ?noshadow
let full = true; // perf-08: dirty zonder full = alleen de camera schoof (iso: scrollend tekenen, zie scrollDraw)
const WHY = QS.has('drawwhy') ? {} : null; H.drawWhy = () => WHY; // B1: ?drawwhy = tel wie hele beelden vraagt (redraw-aanroeper / animate-naam)
const why = k => { if (WHY) WHY[k] = (WHY[k] || 0) + 1; };
const redraw = () => { dirty = true; full = true; if (WHY) why('redraw ' + ((new Error().stack || '').split('\n')[2] || '?').trim().replace(/^at /, '').replace(/\(?file:.*\/(?=[^/]+:\d+:\d+\)?$)/, '').replace(/:\d+\)?$/, '')); };
const BUILD = 'anime-1 licht randje, daken op bouwjaar, middag zacht, bolle bomen (2026-11-09)', DBG_U = { value: new THREE.Vector2(1, 1) }; // ?gpu: versie zichtbaar + schakelaars omlijning (x = vlaklijnen, y = dieptelijnen)
H.redraw = redraw;
let inkW = 1; // dikte omlijning (1 = ±2 px, 2 = ±4 px, schakelaar Sfeer › Dikke lijnen = fxOn.dik)
H.VERSION = '0.21.11'; // getoond onderaan (ui.js #attr); bij release ophogen
// na de upload naar de GPU de kopie in het werkgeheugen weggooien (canvas → 1×1, DataTexture-data → null). Opnieuw tekenen = nieuw canvas/nieuwe textuur
H.freeAfterUpload = tex => { tex.onUpdate = () => { tex.onUpdate = null; const im = tex.image; if (im && im.getContext) im.width = im.height = 1; else if (im && im.data) im.data = null; }; return tex; };

function init() {
  const el = document.getElementById('view');
  try {
    if (H.GPU) { // proef: WebGPURenderer (valt zelf terug op WebGL2; ?webgpu&webgl2 = die terugval forceren). Tekenen pas na init (kern/post.js gpuDraw)
      renderer = new THREE.WebGPURenderer({ antialias: true, powerPreference: 'high-performance', forceWebGL: QS.has('webgl2'), trackTimestamp: true });
      renderer.capabilities = { isWebGL2: true, getMaxAnisotropy: () => renderer.getMaxAnisotropy() }; // kern/lagen.js e.d.
      renderer.init().then(() => { H.gpuReady = true; console.info('heerlen-3d: WebGPU-proef, backend ' + (renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL2 (terugval)')); redraw(); })
        .catch(e => { console.error(e); document.body.classList.add('no-webgl'); });
    } else renderer = new THREE.WebGLRenderer({ antialias: QS.has('noaa') || H.PROEF, powerPreference: 'high-performance' }); // ?proefwebgl: canvas-MSAA zoals WebGPURenderer (antialias)
    if (H.PROEF) console.info('heerlen-3d: proef WebGL (?proefwebgl) = zelfde lagen als ?webgpu');
  } catch (e) { document.body.classList.add('no-webgl'); return; }
  H.renderer = renderer; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(el.clientWidth, el.clientHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = H.LITE ? THREE.PCFShadowMap : +THREE.REVISION > 160 ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap; // r187: Basic = ruwe dieptetextuur die softSh (kern/licht.js SHD) zelf filtert; PCF zou een vergelijk-sampler geven
  if (renderer.capabilities.isWebGL2 === undefined) renderer.capabilities.isWebGL2 = true; // r187: alleen nog WebGL2, vlag bestaat niet meer
  renderer.shadowMap.autoUpdate = false; // zie renderlus: alleen bij stilstand + verandering
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  el.appendChild(renderer.domElement);
  if (QS.has('gpu') && !H.GPU) setTimeout(() => { // diagnose (telefoonstrepen): GPU + precisie + schakelaars; na init (zon bestaat dan)
    const gl = renderer.getContext(), di = gl.getExtension('WEBGL_debug_renderer_info'), pf = (s, t) => { const p = gl.getShaderPrecisionFormat(s, t); return p ? p.precision + '/' + p.rangeMax : '-'; };
    const d = document.createElement('div'); d.style.cssText = 'position:fixed;left:4px;top:35vh;z-index:999;background:#fffe;font:12px monospace;padding:6px;max-width:94vw;border:1px solid #888';
    const pre = document.createElement('pre'); pre.style.cssText = 'margin:0 0 6px;white-space:pre-wrap';
    pre.textContent = ['versie ' + BUILD, di ? gl.getParameter(di.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      'frag high ' + pf(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT) + ' · cbf ' + !!gl.getExtension('EXT_color_buffer_float') + ' · fblend ' + !!gl.getExtension('EXT_float_blend'),
      'dpr ' + devicePixelRatio + ' · nopost ' + QS.has('nopost') + ' · nomrt ' + QS.has('nomrt')].join('\n');
    d.appendChild(pre);
    const btn = (label, get, set) => { const b = document.createElement('button'); b.style.cssText = 'display:block;margin:3px 0;font:13px sans-serif;padding:6px 8px;width:100%;text-align:left';
      const upd = () => { b.textContent = (get() ? '✅ ' : '⬜ ') + label; }; b.onclick = () => { set(!get()); upd(); redraw(); shadowDirty = true; }; upd(); d.appendChild(b); };
    btn('1 · lijnen: knik (normaal)', () => DBG_U.value.x > 0, v => { DBG_U.value.x = v ? 1 : 0; });
    btn('2 · lijnen: diepte', () => DBG_U.value.y > 0, v => { DBG_U.value.y = v ? 1 : 0; });
    for (const [n, label] of [['laden', '3 · laadscherm'], ['wolken', '4 · wolkschaduw'], ['randen', '5 · zachte randen']])
      btn(label, () => { const p = posts.find(p => p.material.name === n); return !!p && p.enabled !== false; }, v => { const p = posts.find(p => p.material.name === n); if (p) p.enabled = v; });
    btn('6 · zonschaduw', () => sun.castShadow, v => { sun.castShadow = v; });
    const lk = (q, label) => { const a = document.createElement('a'); a.href = '?gpu' + q; a.textContent = label; a.style.cssText = 'display:inline-block;margin:4px 8px 0 0'; d.appendChild(a); };
    lk('', 'normaal'); lk('&nomrt', '7 · zonder MRT'); lk('&nopost', '8 · zonder post');
    document.body.appendChild(d);
  }, 0);

  scene = H.scene = new THREE.Scene();
  // stilstaand spul: matrix één keer uitrekenen i.p.v. elk beeld (updateMatrixWorld kostte ±4 ms CPU/beeld). Later toegevoegde kinderen rekenen gewoon mee
  H.freeze = o => { o.traverse(x => { x.updateMatrix(); x.matrixAutoUpdate = false; }); return o; };
  // B3: geometrie die buffers deelt met andere (bv. bomen own()) weggooien zonder de gedeelde buffers: die eerst loskoppelen
  // (geometry.dispose() verwijdert anders ook gedeelde attribuut-/indexbuffers → andere vakken tekenen niet meer). aTA = eigen per mesh → wél weg.
  H.disposeShared = (...gs) => { for (const g of gs) { if (!g) continue; g.index = null; for (const k of Object.keys(g.attributes)) if (k !== 'aTA') g.deleteAttribute(k); g.dispose(); } };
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
  if (H.GPU) { sun.shadow.autoUpdate = false; sun.shadow.radius = 2; } // zelfde als WebGL (alleen bij stilstand): gpuDraw zet needsUpdate. Stap 7c: three-PCF (radius 2 ≈ zachte rand) vervangt softSh/SHD
  scene.add(sun, sun.target);
  // ?webgpu (stap 7c, verzoek A): live zonschaduw als TSL-knoop voor A's eigen cel-licht (kern/shaders.js lit()) → H.gpuSunSh(F) = float 0–1 (1 = zon).
  // Eén ShadowNode (three: T.shadow(light)) gedeeld via sun.shadow.shadowNode → three's eigen lichtketen (Lambert/Phong-node) gebruikt dezelfde kaart,
  // dus geen tweede schaduwkaart. Kaart tekenen = updateBefore van die knoop (sun.shadow.needsUpdate, gpuDraw). Gebakken stand: intensity = 0 (kern/toetsen.js) → 1.
  // Let op: sun.shadow niet meer verwisselen (SHSPREAD staat onder H.LITE uit); de knoop houdt het schaduw-object van nu vast.
  if (H.GPU) {
    const T = THREE.TSL, SN = T.shadow(sun); sun.shadow.shadowNode = SN;
    const on = T.uniform(1).onRenderUpdate(() => sun.castShadow && sun.visible ? 1 : 0), rcv = T.uniform(1).onObjectUpdate(({ object }) => object.receiveShadow ? 1 : 0);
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
