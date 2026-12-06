// Zuid-Limburg 3D — kern: scène, km-vakken (gebouwen + terrein), kaarttegels als textuur, aanklikken, camera.
// Coördinaten: RD (EPSG:28992) → three: x = RDx − O.x, y = NAP-hoogte, z = −(RDy − O.y)  (noord = −z).
// Data komt uit data/*.js (gebouwd met tools/build-data.cjs) en roept H3D.area/chunk/pois aan.
const H3D = (() => {
  const H = { chunks: new Map(), listeners: {} };
  const on = (ev, fn) => (H.listeners[ev] ||= []).push(fn);
  const TL = {}; H.timeline = () => TL; // B0 (iso/bench.js): ms sinds paginastart van de 1e keer per gebeurtenis; 'inview' = alle vakken in het eerste beeld klaar
  const emit = (ev, ...a) => { if (!(ev in TL)) TL[ev] = performance.now(); if (ev === 'progress' && a[1] && a[0] >= a[1] && !TL.inview) TL.inview = performance.now(); (H.listeners[ev] || []).forEach(fn => fn(...a)); };
  H.on = on; H.emit = emit; // iso/*.js: eigen gebeurtenissen (bv. 'ground' = grond van een vak geschilderd)

  // ---------- MRT (iso, stap 2): elk ingebouwd materiaal schrijft naast kleur ook normaal (view) + diepte naar uitvoer 1 ----------
  // Zo is de omlijning-invoer er in dezelfde render (geen 2e scène-render met NRM). Bij gewone targets/scherm wordt uitvoer 1 genegeerd.
  // Doorzichtig → vec4(0): met blending blijft staan wat er lag (selectie, stippellijn, schaduwvlak). Eigen ShaderMaterials in de scène: zelf gNrm schrijven (zie POOL).
  // #ifdef gl_FragColor = alleen fragment shader in WebGL2 (daar is het een macro).
  // Normaal/diepte-doel = RG32F (half zoveel geheugenverkeer als RGBA32F in de omlijning): R = normaal octaëdrisch 2×12 bit als geheel getal, G = diepte (> 0, leeg = 0).
  const NRM_GLSL = `
const highp float LEAF = 8390656.0;
vec2 nrmPack(vec3 n, float d) { n /= abs(n.x) + abs(n.y) + abs(n.z); vec2 e = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  e = floor(clamp(e * 0.5 + 0.5, 0.0, 1.0) * 4095.0 + 0.5); return vec2(e.x * 4096.0 + e.y, d); }
vec3 nrmUnpack(float p) { float x = floor(p / 4096.0); vec2 e = vec2(x, p - x * 4096.0) / 4095.0 * 2.0 - 1.0;
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.0); n.xy += vec2(n.x >= 0.0 ? -t : t, n.y >= 0.0 ? -t : t); return normalize(n); }
`;
  H.NRM_GLSL = NRM_GLSL;
  // boomkronen (look Strakke lijn): één vaste 'normaal' LEAF → geen vouwlijnen tussen facetten, alleen silhouet (iso/stijl.js edgeJ). cond = GLSL-voorwaarde voor gemengde materialen
  H.leafNrm = (s, cond = 'true') => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n#ifdef gl_FragColor\nif (uCl > 0.5 && gNrm.y > 0.0 && (${cond})) gNrm.x = LEAF;\n#endif`); };
  // mrtOff = afstand camera ↔ grondpunt midden in beeld (iso); varying blijft klein, echte diepte = mrtOff() - vMrtV.z, in de fragmentshader (highp) gerekend
  const MRT_OFF = `float mrtOff() { vec3 fw = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]); return isOrthographic && fw.y < -0.05 ? (cameraPosition.y - 120.0) / -fw.y : 0.0; }\n`;
  THREE.ShaderChunk.common += '\nvarying vec3 vMrtV;\n' + MRT_OFF + '#ifdef gl_FragColor\nuniform float uCl;\nlayout(location = 1) out highp vec4 gNrm;\n' + NRM_GLSL + '#endif\n';
  // xyz = kijkpositie voor de normaal, klein gehouden (z t.o.v. grondpunt midden in beeld; iso-camera staat 2–11 km weg → telefoon-GPU's rondden af → strepen); w = echte diepte
  const MRT_V = 'vMrtV = mvPosition.xyz; vMrtV.z += mrtOff();';
  H.MRT_V = MRT_V;
  THREE.ShaderChunk.project_vertex += '\n' + MRT_V;
  THREE.ShaderChunk.opaque_fragment += '\n#ifdef gl_FragColor\n#ifdef OPAQUE\ngNrm = vec4(nrmPack(normalize(cross(dFdx(vMrtV), dFdy(vMrtV))), mrtOff() - vMrtV.z), 0.0, 1.0);\n#else\ngNrm = vec4(0.0);\n#endif\n#endif';
  // ShadowMaterial (schaduwvlak diorama) heeft geen opaque_fragment → zonder gNrm faalt de draw ("missing fragment shader outputs")
  THREE.ShaderLib.shadow.fragmentShader = THREE.ShaderLib.shadow.fragmentShader.replace('#include <fog_fragment>', '#include <fog_fragment>\n#ifdef gl_FragColor\ngNrm = vec4(0.0);\n#endif');

  // ---------- RD ↔ WGS84 (~1 m) ----------
  function rd2wgs(x, y) {
    const dX = (x - 155000) * 1e-5, dY = (y - 463000) * 1e-5;
    const N = 3235.65389 * dY - 32.58297 * dX ** 2 - 0.2475 * dY ** 2 - 0.84978 * dX ** 2 * dY - 0.0655 * dY ** 3
      - 0.01709 * dX ** 2 * dY ** 2 - 0.00738 * dX + 0.0053 * dX ** 4 - 0.00039 * dX ** 2 * dY ** 3 + 0.00033 * dX ** 4 * dY - 0.00012 * dX * dY;
    const E = 5260.52916 * dX + 105.94684 * dX * dY + 2.45656 * dX * dY ** 2 - 0.81885 * dX ** 3 + 0.05594 * dX * dY ** 3
      - 0.05607 * dX ** 3 * dY + 0.01199 * dY - 0.00256 * dX ** 3 * dY ** 2 + 0.00128 * dX * dY ** 4 + 0.00022 * dY ** 2 - 0.00022 * dX ** 2 + 0.00026 * dX ** 5;
    return [52.1551744 + N / 3600, 5.38720621 + E / 3600];
  }
  H.rd2wgs = rd2wgs;

  // ---------- Kaartstijlen (alle met CORS *, werken als WebGL-textuur vanaf file://) ----------
  const STYLES = {
    kaart: { label: 'Kaart', url: (z, x, y) => `https://service.pdok.nl/brt/achtergrondkaart/wmts/v2_0/pastel/EPSG:3857/${z}/${x}/${y}.png`, attr: 'Kaart © PDOK/Kadaster', bg: '#d6e8bc' },
    straten: { label: 'Straten', url: (z, x, y) => `https://${'abcd'[(x + y) % 4]}.basemaps.cartocdn.com/rastertiles/voyager/${z}/${x}/${y}.png`, attr: 'Kaart © OpenStreetMap, © CARTO', bg: '#f2efe9' },
  };
  H.STYLES = STYLES;
  let style = 'kaart';
  try { style = STYLES[localStorage.getItem('h3d.style')] ? localStorage.getItem('h3d.style') : style; } catch {}

  // ---------- Scène ----------
  const SKY = new THREE.Color('#cfd9e2');
  let renderer, scene, camera, persp, ortho, controls, sun, hemi, O, area, ground, outline;
  // Iso (modus 'iso'): orthografische camera, kijkhoek 26,57° (2:1), draaien per kwartslag; cel-shaded look + omlijning (design/2_iso.html optie 6)
  const ISO_POLAR = Math.PI / 2 - Math.atan(0.5), ISO_H0 = 500, TAN21 = Math.tan(21 * Math.PI / 180);
  let glide = null, dragOn = false; const panS = [], GLIDE_TAU = 320; // uitglijden na schuiven (glideStep)
  const isoHalf = () => ISO_H0 / ortho.zoom; // zichtbare halve hoogte (m)
  const isoD = (h = isoHalf()) => 6 * h + 2000; // afstand ortho-camera ↔ doel (beeld gelijk, alleen diepte/near/far)
  // iso: 4 vaste zoomstanden (zichtbare halve hoogte, m); scrollen springt vloeiend naar de volgende. Grond/detail rekenen alleen
  // op deze standen (bij stilstand), tussendoor niets → geen herschilderen of uploads midden in een zoom
  const ISO_LEVELS = [70, 220, 700, 2200];
  const levelOf = h => { let k = 0; for (let i = 1; i < ISO_LEVELS.length; i++) if (Math.abs(Math.log(h / ISO_LEVELS[i])) < Math.abs(Math.log(h / ISO_LEVELS[k]))) k = i; return k; };
  const snapHalf = h => ISO_LEVELS[levelOf(h)];
  const snapAz = t => Math.PI / 4 + Math.round((t - Math.PI / 4) / (Math.PI / 2)) * Math.PI / 2;
  let iso = false;
  const MAT = {
    // gewone panden bewust neutraal (licht warmgrijs), zodat opgelichte plekken eruit springen
    wall: new THREE.MeshLambertMaterial({ color: '#eeeae4', flatShading: true }),
    roof: new THREE.MeshLambertMaterial({ color: '#bdb5ab', flatShading: true }),
    sel: new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.45, depthTest: true, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }),
  };
  // ---------- Mooi laden (design/11_laden.html, keuze 3·3·3·1+2): panden groeien op bouwjaar uit de grond ----------
  // Per hoekpunt aGrow = starttijd (s sinds T0) van dat pand (vak klaar + bouwjaar × spreiding), aGBase = voet. Geen uniform per vak nodig.
  // uGOn = 0 zodra niets meer groeit (dan geen enkele rekenstap extra). Schaduw pas als het staat (castShadow uit tijdens groeien).
  const BIZ_FADE = 0.8; // s: kleur bedrijfspand vloeit in na het groeien (uBiz.y)
  const GROW = { dur: 0.5, spread: 1.8, jitter: 0.15 }; GROW.end = GROW.dur + GROW.spread + GROW.jitter;
  const T0 = performance.now(), nowS = () => (performance.now() - T0) / 1000;
  const GU = { uGT: { value: 0 }, uGOn: { value: 0 }, uGDur: { value: GROW.dur }, uEra: { value: new THREE.Vector3(0, 0, 0) }, uPand: { value: null }, uEraC: { value: new THREE.Vector4(0, 0, 0, 0) }, uBiz: { value: new THREE.Vector2(0, 0) } }; // uBiz = (stijl bedrijfspand, kleur pas na groeien) — design/19_ontwerpronde.html // uEraC = kleur bouwjaar-filter + aan (87) // uEra = bouwjaar y0, y1, krimp 0…1 (H.setEra)
  const ERA_T = 0.9; let eraGoal = 0, eraT = 0; // s heen/terug
  const TREE_U = { uTT: { value: 1e4 } }; let treeFadeEnd = 0; // bomen groeien (treesFor/updateDetail)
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
      PAND.tex = t; PAND.data = d; PAND.rows = rows; PAND.fresh = true; GU.uPand.value = t;
    }
    return r0;
  }
  function pandPush(r0, n) { // pand-rijen r0…r0+n naar de GPU (alleen dat stuk; een nieuwe textuur gaat vanzelf in zijn geheel)
    if (PAND.fresh || !renderer) { PAND.fresh = false; return; }
    const src = new THREE.DataTexture(PAND.data.subarray(r0 * 3 * PW * 4, (r0 + n) * 3 * PW * 4), PW, n * 3, THREE.RGBAFormat, THREE.FloatType);
    renderer.copyTextureToTexture(new THREE.Vector2(0, r0 * 3), src, PAND.tex); src.dispose();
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
  H.VERSION = '0.14.0'; // getoond onderaan (ui.js #attr); bij release ophogen
  // na de upload naar de GPU de kopie in het werkgeheugen weggooien (canvas → 1×1, DataTexture-data → null). Opnieuw tekenen = nieuw canvas/nieuwe textuur
  H.freeAfterUpload = tex => { tex.onUpdate = () => { tex.onUpdate = null; const im = tex.image; if (im && im.getContext) im.width = im.height = 1; else if (im && im.data) im.data = null; }; return tex; };

  function init() {
    const el = document.getElementById('view');
    try {
      renderer = new THREE.WebGLRenderer({ antialias: QS.has('noaa'), powerPreference: 'high-performance' });
    } catch (e) { document.body.classList.add('no-webgl'); return; }
    H.renderer = renderer; renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false; // zie renderlus: alleen bij stilstand + verandering
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    if (QS.has('gpu')) setTimeout(() => { // diagnose (telefoonstrepen): GPU + precisie + schakelaars; na init (zon bestaat dan)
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
    scene.add(sun, sun.target);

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
      if (mode === 'rond') idleT = setTimeout(() => { controls.autoRotate = true; }, 4000);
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

  // ---------- Hoogte op een RD-punt (bilineair uit het terrein van een geladen vak) ----------
  // Terrein overdreven: hoogteverschillen × EXAG rond NAP H0 (alles in de scène gebruikt heightAt/ex; panden schuiven per stuk mee).
  const EXAG = 1.5, H0 = 80, ex = h => H0 + (h - H0) * EXAG, unex = h => H0 + (h - H0) / EXAG;
  H.EXAG = EXAG; H.unex = unex;
  function demAt(c, x, y) { // echte NAP-hoogte in vak c
    const N = c.demN, s = c.demStep, gx = (x - c.x0) / s, gy = (c.y0 + area.km - y) / s;
    const cx = Math.min(N - 2, Math.max(0, Math.floor(gx))), cy = Math.min(N - 2, Math.max(0, Math.floor(gy))), fx = gx - cx, fy = gy - cy;
    const d = c.dem, k = cy * N + cx;
    return ((d[k] * (1 - fx) + d[k + 1] * fx) * (1 - fy) + (d[k + N] * (1 - fx) + d[k + N + 1] * fx) * fy) / 100;
  }
  function heightAt(x, y) {
    const c = H.chunks.get(Math.floor(x / area.km) + '_' + Math.floor(y / area.km));
    return c?.dem ? ex(demAt(c, x, y)) : H.baseH ?? 100;
  }
  H.heightAt = heightAt;
  const toWorld = (x, y, h) => new THREE.Vector3(x - O[0], h ?? heightAt(x, y), -(y - O[1]));
  const toRD = v => [v.x + O[0], O[1] - v.z];
  H.toWorld = toWorld; H.toRD = toRD;

  // ---------- Gebied + vakken laden ----------
  // gemeenten aan/uit (area.parts; opt = uitzetbaar, `only` = vakken buiten de hoofdgemeente). Standaard alleen de hoofdgemeente:
  // de rest ligt onder de wolken met een vraag "X tonen?" (ui.js `gemAsk`); aan = vakken laden (herlaadt). Uit = die vakken niet laden.
  // Buitengrens per combinatie uit build-data (`outlines`, sleutel namen met '+'); niet-aangrenzend (Valkenburg zonder Voerendaal) = los eiland → area.rings.
  let gemOn = []; try { gemOn = JSON.parse(localStorage.getItem('h3d.gemOn') || '[]'); } catch {} // nieuwe sleutel (oude h3d.gemOff telt niet meer: iedereen start met alleen Heerlen)
  if (QS.has('gem')) gemOn = QS.get('gem').split(',').filter(Boolean); // ?gem=Voerendaal,… = testschakelaar, niet bewaard
  H.gemParts = () => (H.areaInfo?.allParts || []).filter(p => p.opt).map(p => p.name);
  H.gemOn = name => gemOn.includes(name);
  // gemeente op een RD-punt (alle delen, ook uitgezette; null = buiten de grenzen) en of er op dat punt een vak geladen mag worden (A5)
  const inRing = (r, x, y) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; };
  H.gemAt = (x, y) => (H.areaInfo?.allParts || []).find(p => p.ring && inRing(p.ring, x, y))?.name || null;
  let haveVak = null;
  H.hasVak = (x, y) => { if (!area) return true; haveVak ||= new Set(area.chunks.map(([i, j]) => i + '_' + j)); return haveVak.has(Math.floor(x / area.km) + '_' + Math.floor(y / area.km)); };
  // A2 (v0.16): omzetten zonder herladen (gemLive): vakken erbij/eraf, grenslijn opnieuw, plekken opnieuw filteren, dan emit('gem', area)
  // → iso/diorama.js (masker + wand), iso/laden.js (raster), ui.js (vragen/menu/zoeken); B: iso/props.js + iso/ground.js maskers. ?nogemlive = herladen zoals voorheen.
  const GEMLIVE = !QS.has('nogemlive');
  H.setGem = (name, on) => { gemOn = gemOn.filter(n => n !== name).concat(on ? [name] : []); try { localStorage.setItem('h3d.gemOn', JSON.stringify(gemOn)); } catch {} if (GEMLIVE && area && renderer) gemLive(); else location.reload(); };
  function gemApply(a) { // a.full = volledige gebied uit build-data; hieruit de aan-staande combinatie (chunks/parts/rings/outline/off/offParts)
    const F = a.full ||= { chunks: a.chunks, outline: a.outline, parts: a.parts || [] }, parts = a.allParts = F.parts;
    const offP = parts.filter(p => p.opt && (!gemOn.includes(p.name) || QS.has('nogem'))); // ?nogem = alleen hoofdgemeente (meten)
    const onP = parts.filter(p => !offP.includes(p));
    a.chunks = F.chunks; a.parts = F.parts; a.outline = F.outline; a.rings = [F.outline]; a.off = false;
    if (offP.length) {
      const keep = new Set(onP.flatMap(p => p.only || [])), drop = new Set(offP.flatMap(p => p.only || []).filter(c => !keep.has(c)));
      a.chunks = F.chunks.filter(([i, j]) => !drop.has(i + '_' + j));
      a.parts = onP;
      a.rings = a.outlines?.[onP.map(p => p.name).join('+')] || [onP[0].ring];
      a.outline = a.rings[0];
      a.off = true;
    }
    a.offParts = offP; haveVak = null;
  }
  H.area = a => {
    gemApply(a);
    area = a; O = a.origin; H.areaInfo = a; if (renderer) start();
  };
  function lsEntry(i, j) {
    const km = area.km, x0 = i * km - O[0], z1 = -(j * km - O[1]);
    LS.set(i + '_' + j, { i, j, s: 0, c: null, cx: x0 + km / 2, cz: z1 - km / 2, box: new THREE.Box3(new THREE.Vector3(x0, 40, z1 - km), new THREE.Vector3(x0 + km, 340, z1)) });
  }
  function gemLive() {
    const was = new Set(area.chunks.map(([i, j]) => i + '_' + j));
    gemApply(area);
    const now = new Set(area.chunks.map(([i, j]) => i + '_' + j));
    for (const key of was) if (!now.has(key)) { // eraf: geladen → ontladen (zoals B3), onderweg → telt niet meer mee (H.chunk negeert het)
      const e = LS.get(key); if (!e) continue;
      if (e.c && e.s >= 2) dropChunk(e); else if (e.s === 1) lsBusy--;
      if (e.s === 3) lsDone--;
      vakDrop(key); LS.delete(key);
    }
    for (const [i, j] of area.chunks) if (!was.has(i + '_' + j)) lsEntry(i, j); // erbij: wacht (s 0), loadTick pakt ze op
    if (outline) { for (const l of [...outline.children]) { outline.remove(l); l.geometry.dispose(); } OL = outlineLines(); for (const k of [...vakDone]) if (k[0] === 'o') vakDone.delete(k); for (const c of H.chunks.values()) if (c.terrain) buildVak(c.i + '_' + c.j); }
    if (poisRaw) H.pois(poisRaw);
    try { emit('gem', area); } catch (err) { console.error('gem', err); }
    if (LS.size && lsDone === LS.size) allLoaded();
    shadowDirty = true; redraw();
  }
  function start() {
    // ondergrond rondom (buiten de gemeente) zodat de wereld niet in het niets eindigt
    ground = new THREE.Mesh(new THREE.PlaneGeometry(80000, 80000).rotateX(-Math.PI / 2), terrMat(new THREE.MeshLambertMaterial({ color: STYLES[style].bg })));
    ground.position.y = 60; ground.renderOrder = 2; // na het terrein tekenen: bedekt deel valt weg in de dieptetest (zelfde dure shader). Geen schaduw: ligt ver onder het terrein, schaduwen zouden verschoven vallen
    scene.add(ground);
    restoreView();
    if (mode !== '3d') applyMode(mode, false);
    for (const [i, j] of area.chunks) lsEntry(i, j);
    emit('progress', 0, 1);
    startIntro();
  }
  // ---------- Laden (design/11_laden.html optie 3 · grond eerst, panden daarna) ----------
  // Alleen vakken in beeld + vooruit in de panrichting (±1,5 s), dichtbij eerst; per vak eerst het terrein (script + uitpakken), de panden
  // pas als alle zichtbare vakken terrein hebben (of uiterlijk na 0,4 s). Stil + alles in beeld klaar → de rest rustig op de achtergrond
  // (LOAD.fill), B2: alleen binnen LOAD.fillR m van het midden van het beeld (?noload2 = heel het gebied). Niets wacht nog op 'loaded':
  // grenslijn/lagen/bruggen/diorama/modellen/verkeer bouwen per vak. Toestand per vak s: 0 wacht · 1 script · 2 terrein · 3 klaar.
  const LOAD = { scripts: 2, ahead: 1.5, bGap: 120, bForce: 400, gWait: 4000, fill: true, fillIdle: 1200, fillR: QS.has('noload2') ? Infinity : 3000, dropR: QS.has('nodrop') || QS.has('noload2') ? Infinity : 4500, dropGap: 700 };
  const LS = new Map(), lsFr = new THREE.Frustum(), lsM = new THREE.Matrix4(), lsVel = new THREE.Vector3(), lsPrev = new THREE.Vector3();
  let lsBusy = 0, lsDone = 0, lsB = 0, lsDrop = 0, lsTick = 0, lsStill = 0, lsFirst = true, lsProg = '', aheadO, aheadP;
  H.loadState = () => LS; // iso/laden.js: welke vakken er zijn (voortgangsraster)
  function lsRequest(e) {
    e.s = 1; lsBusy++; vakLoad(e);
    if (TILEBIN) { // online: ruwe binary (tools/pack-site.cjs) i.p.v. base64-script; bij elke fout val terug op het script
      fetch(`data/tiles/c_${e.i}_${e.j}.bin`).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(ab => {
        const n = new DataView(ab).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(ab, 4, n)));
        H.chunk(h, new Uint8Array(ab, 4 + n));
      }).catch(() => lsScript(e));
      return;
    }
    lsScript(e);
  }
  const TILEBIN = /^https?:$/.test(location.protocol) && !/[?&]nobin\b/.test(location.search);
  function lsScript(e) {
    const s = document.createElement('script');
    s.src = `data/tiles/c_${e.i}_${e.j}.js`;
    s.onerror = () => { s.remove(); if (LS.get(e.i + '_' + e.j) !== e) return; lsBusy--; e.s = 3; if (++lsDone === LS.size) allLoaded(); }; // A2: vak intussen weg (gemeente uit) → niet meetellen
    s.onload = () => s.remove();
    document.head.appendChild(s);
  }
  // ---------- Fase 2 · B1: per-vak lagen (data/v/v_<i>_<j>.js = H3D.vak(i, j, {ground, bgt, layers, props, street, paden}), notes/streamen.md § B5) ----------
  // Script gaat samen met het tile-script de wachtrij in; H.chunk wacht erop vóór 'terrain' → c.vak = secties van dit vak (of null = globale data).
  // v0.16 (A1): de oude globale bestanden (layers/ground/bgt/props/street/paden) zijn weg → geen ?novak/terugval meer; ontbrekend vak-script = leeg vak.
  // Dubbelen (vlak/lijn in meer vakken): <sectie>N-lijsten = globale volgnummers; H.vakRef telt per volgnummer in hoeveel geladen vakken het zit.
  H.VAK = true; H.vakData = new Map();
  const vakW = new Map(), vakRefs = new Map(); // key → {p, res} · 'sec.veld' → Map(N → aantal vakken)
  const vakSlot = key => { let w = vakW.get(key); if (!w) { w = {}; w.p = new Promise(r => w.res = r); vakW.set(key, w); } return w; };
  const vakCount = (d, k) => { for (const sec in d) { const o = d[sec]; if (!o || typeof o !== 'object' || Array.isArray(o)) continue; for (const f in o) if (f.endsWith('N') && Array.isArray(o[f])) { const id = sec + '.' + f.slice(0, -1); let m = vakRefs.get(id); if (!m) vakRefs.set(id, m = new Map()); for (const n of o[f]) { const v = (m.get(n) || 0) + k; v > 0 ? m.set(n, v) : m.delete(n); } } } };
  H.vak = (i, j, d) => { const key = i + '_' + j; if (!H.VAK || !LS.has(key) || H.vakData.has(key)) return; d ||= {}; H.vakData.set(key, d); vakCount(d, 1); vakSlot(key).res(d); emit('vak', i, j, d); };
  H.vakRef = (sec, field, n) => vakRefs.get(sec + '.' + field)?.get(n) || 0; // B3/B4: brug/vijver/label maar één keer (bv. alleen als dit het eerste vak is)
  H.vakOf = (i, j) => H.vakData.get(i + '_' + j) || null;
  function vakLoad(e) {
    const key = e.i + '_' + e.j; if (!H.VAK || H.vakData.has(key)) return;
    const w = vakSlot(key); if (w.s) return; w.s = 1;
    const s = document.createElement('script');
    s.src = `data/v/v_${e.i}_${e.j}.js`;
    s.onload = () => { s.remove(); w.s = 0; if (!H.vakData.has(key)) w.res(null); }; // script zonder H3D.vak-aanroep: lege
    s.onerror = () => { s.remove(); w.s = 0; console.warn('vak-script ontbreekt', s.src); w.res(null); };
    document.head.appendChild(s);
  }
  const vakWait = (i, j) => H.VAK ? vakSlot(i + '_' + j).p : null;
  function vakDrop(key) { const d = H.vakData.get(key); if (d) { vakCount(d, -1); H.vakData.delete(key); } vakW.delete(key); }
  function lsTerrain(i, j, c) { const e = LS.get(i + '_' + j); if (!e) return; lsBusy--; if (c) { e.s = 2; e.c = c; e.t2 = performance.now(); } else { e.s = 3; if (++lsDone === LS.size) allLoaded(); } }
  function lsBuild(e) { e.s = 3; lsDone++; lsB = performance.now(); try { e.c._bld(); } catch (err) { console.error('vak', e.i, e.j, err); } e.c._bld = null; if (lsDone === LS.size) allLoaded(); }
  function lsVisFn(cam) { cam.updateMatrixWorld(); lsM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); lsFr.setFromProjectionMatrix(lsM); const f = lsFr.clone(); return e => f.intersectsBox(e.box); }
  function loadTick(now) {
    if (LS.size && LOAD.dropR < Infinity && now - lsDrop > LOAD.dropGap && !moveNow && !intro && !fly) dropFar(now);
    if (!LS.size || lsDone === LS.size) return;
    const dt = (now - (lsTick || now)) / 1000; lsTick = now;
    if (dt > 0) { const a = Math.min(1, dt * 3); lsVel.x += ((controls.target.x - lsPrev.x) / dt - lsVel.x) * a; lsVel.z += ((controls.target.z - lsPrev.z) / dt - lsVel.z) * a; }
    lsPrev.copy(controls.target);
    // zichtbaar: tijdens de intro het beeld ná de landing; vooruit = zelfde camera 1,5 s verder in de panrichting
    const ac = camera === ortho ? (aheadO ||= ortho.clone()) : (aheadP ||= persp.clone());
    ac.copy(camera); if (intro) introPose(1, ac); ac.updateProjectionMatrix();
    const inV = lsVisFn(ac);
    ac.position.addScaledVector(lsVel, LOAD.ahead); const inA = intro ? inV : lsVisFn(ac);
    const cx = controls.target.x + lsVel.x * LOAD.ahead / 2, cz = controls.target.z + lsVel.z * LOAD.ahead / 2;
    const near = list => { let b = null, bd = Infinity; for (const e of list) { const d = (e.cx - cx) ** 2 + (e.cz - cz) ** 2; if (d < bd) { bd = d; b = e; } } return b; };
    const vis = [], all = [...LS.values()];
    for (const e of all) if (e.s < 3 && (inV(e) || inA(e))) vis.push(e);
    while (lsBusy < LOAD.scripts) { const e = near(vis.filter(e => e.s === 0)); if (!e) break; lsRequest(e); }
    // grond gaat voor: panden pas als de grond van het vak geschilderd is (iso/ground.js zet H.groundReady; uiterlijk na LOAD.gWait ms)
    const gOk = e => !H.groundReady || H.groundReady(e.c) || now - e.t2 > LOAD.gWait;
    const waitT = vis.some(e => e.s < 2 || (e.s === 2 && !gOk(e)));
    const hold = intro && !intro.go; // intro wacht nog: eerst alleen terrein, panden pas als de wolken opengaan (groeien dan in beeld)
    if (!hold && now - lsB > LOAD.bGap && (!waitT || now - lsB > LOAD.bForce)) { const e = near(vis.filter(e => e.s === 2 && gOk(e))); if (e) lsBuild(e); }
    // voortgangsbalk alleen bij het eerste beeld (daarna laat de lijntekening zien wat er nog komt)
    if (lsFirst) {
      const inNow = all.filter(e => inV(e)), n = inNow.filter(e => e.s === 3).length, k = n + '/' + inNow.length;
      if (k !== lsProg) { lsProg = k; emit('progress', n, inNow.length); }
      if (n >= inNow.length && !intro) { lsFirst = false; emit('inview'); } // B2: bench=auto, accu-vraag, precompile
    }
    if (moveNow || intro) lsStill = now;
    if (LOAD.fill && !vis.length && now - lsStill > LOAD.fillIdle && (!H.isAwake || H.isAwake() || QS.has('nostil'))) { // achtergrond: één ding tegelijk, dichtbij eerst
      const tx = controls.target.x, tz = controls.target.z, R2 = LOAD.fillR ** 2, inR = e => (e.cx - tx) ** 2 + (e.cz - tz) ** 2 < R2;
      const e2 = near(all.filter(e => e.s === 2 && gOk(e) && inR(e)));
      if (e2 && now - lsB > LOAD.bForce) lsBuild(e2);
      else if (!lsBusy) { const e0 = near(all.filter(e => e.s === 0 && inR(e))); if (e0) lsRequest(e0); }
    }
  }
  // ---------- B3: vakken ontladen ----------
  // Vak verder dan LOAD.dropR van het midden van het beeld en niet in beeld → 'unchunk' (iso/*.js ruimen hun spul per vak op), dan hier
  // panden/terrein/bomen/lagen weg en terug naar 'wacht' (s 0). Terugkomen = script opnieuw (browsercache) en opnieuw opbouwen. ?nodrop = nooit.
  let selC = null; H.dropped = 0;
  function dropFar(now) {
    lsDrop = now;
    const tx = controls.target.x, tz = controls.target.z, R2 = LOAD.dropR ** 2;
    const ac = camera === ortho ? (aheadO ||= ortho.clone()) : (aheadP ||= persp.clone()); ac.copy(camera); ac.updateProjectionMatrix();
    const inV = lsVisFn(ac); let far = null, fd = R2;
    for (const e of LS.values()) { if (e.s < 2 || !e.c || e.c === selC) continue; const d = (e.cx - tx) ** 2 + (e.cz - tz) ** 2; if (d > fd && !inV(e)) { fd = d; far = e; } }
    if (far) dropChunk(far);
  }
  function dropChunk(e) {
    const c = e.c, key = c.i + '_' + c.j;
    try { emit('unchunk', c); } catch (err) { console.error('unchunk', key, err); }
    const gone = o => { if (!o) return; o.parent?.remove(o); };
    if (c.mesh) { gone(c.mesh); c.mesh.geometry.dispose(); }
    if (c.lo) { gone(c.lo); c.lo.geometry.dispose(); }
    if (c.terrain) { gone(c.terrain); const g = c.terrain.geometry; g.index = null; g.dispose(); c.terrain.material.map?.dispose(); c.terrain.material.dispose(); } // index = gedeelde terrIndex: niet mee weggooien
    for (const im of c.trees || []) { gone(im); H.treesUndry?.(im); im.dispose(); H.disposeShared(im.geoHi, im.geoLo); const L = layerObjs.bomen, k = L ? L.indexOf(im) : -1; if (k >= 0) L.splice(k, 1); } // own(): gedeelde treeGeo-buffers blijven, eigen aTA + omhulsel weg
    dropVakLayers(key);
    if (c.pRows) pandFreeRows(c.pRow, c.pRows);
    if (growing.delete(c)) {} if (c.growWait) { c.growWait = false; growWaitN--; }
    c.texTok = (c.texTok || 0) + 1; for (let k = tileQ.length - 1; k >= 0; k--) if (tileQ[k].c === c) tileQ.splice(k, 1);
    let mk = false; for (const m of marks.values()) if (m.best.c === c) { m.best = { d: Infinity }; mk = true; }
    if (mk) rebuildHighlights();
    vakDrop(key); c.vak = null;
    H.chunks.delete(key); c._bld = null; c.mesh = c.lo = c.terrain = null; c.trees = null;
    if (e.s === 3) lsDone--;
    e.s = 0; e.c = null; H.dropped++;
    shadowDirty = true; redraw();
  }
  function allLoaded() { // alle vakken binnen (alleen nog met ?noload2 of na rondkijken); niets hangt hier meer van af
    emit('loaded');
    redraw();
  }

  const terrIdx = new Map(); // 'N:stap' → gedeelde index (alle vakken hebben hetzelfde raster)
  function terrIndex(N, st) {
    const k = N + ':' + st; let a = terrIdx.get(k); if (a) return a;
    const ti = [];
    for (let r = 0; r < N - 1; r += st) for (let q = 0; q < N - 1; q += st) {
      const r2 = Math.min(N - 1, r + st), q2 = Math.min(N - 1, q + st), a0 = r * N + q, b0 = r2 * N + q, a1 = r * N + q2, b1 = r2 * N + q2;
      ti.push(a0, b0, a1, a1, b0, b1);
    }
    terrIdx.set(k, a = new THREE.BufferAttribute(N * N > 65535 ? new Uint32Array(ti) : new Uint16Array(ti), 1));
    return a;
  }
  // ---------- Iso: muren per richting (A1) ----------
  // Muurdriehoeken per vak gesorteerd in 5 stukken: 0 = altijd (schuin/op de grens), 1–4 = normaal naar +x (O), +z (Z), −x (W), −z (N).
  // Binnen elk stuk blijft de pandvolgorde → per pand per stuk één aaneengesloten reeks: c.wS (6 begin-offsets, t.o.v. muurbegin),
  // c.wB[s * nPand + b] = eerste driehoek van pand b in stuk s. Iso tekent alleen de stukken die naar de camera wijzen (wallGroups).
  const SIN_E = Math.cos(ISO_POLAR), COS_E = Math.sin(ISO_POLAR), WALL_MARG = 133 * Math.PI / 180, WALL_ALL = 31;
  function sortWalls(c, pos, idx, nr, nw) {
    const nB = c.bW.length, slot = new Uint8Array(nw), cnt = new Uint32Array(5), Q = Math.PI / 2;
    for (let f = 0; f < nw; f++) {
      const k = (nr + f) * 3, a = idx[k] * 3, b = idx[k + 1] * 3, d = idx[k + 2] * 3;
      const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
      const vx = pos[d] - pos[a], vy = pos[d + 1] - pos[a + 1], vz = pos[d + 2] - pos[a + 2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, L = Math.hypot(nx, ny, nz);
      let sl = 0;
      if (L > 1e-9) { // veilig in een richting als hij vanaf de iso-camera (ook 2° naast de diagonaal) onzichtbaar is bij de afgewende kant
        const ang = Math.atan2(nz, nx), q = Math.round(ang / Q), th = Math.abs(ang - q * Q);
        if ((ny / L) * SIN_E + (Math.hypot(nx, nz) / L) * COS_E * Math.cos(WALL_MARG - th) < -1e-3) sl = 1 + (q & 3);
      }
      slot[f] = sl; cnt[sl]++;
    }
    const wS = new Uint32Array(6); for (let k = 0; k < 5; k++) wS[k + 1] = wS[k] + cnt[k];
    const wB = new Uint32Array(5 * nB), fill = wS.slice(0, 5), src = idx.slice(nr * 3, (nr + nw) * 3);
    for (let b = 0; b < nB; b++) {
      const f0 = b ? c.bW[b] : 0, f1 = b + 1 < nB ? c.bW[b + 1] : nw;
      for (let k = 0; k < 5; k++) wB[k * nB + b] = fill[k];
      for (let f = f0; f < f1; f++) { const o = (nr + fill[slot[f]]++) * 3; idx[o] = src[f * 3]; idx[o + 1] = src[f * 3 + 1]; idx[o + 2] = src[f * 3 + 2]; }
    }
    c.wS = wS; c.wB = wB;
  }
  function wallRuns(c, b) { // muurdriehoeken van pand b als [f0, f1) t.o.v. muurbegin (één reeks per richting)
    const nB = c.bW.length, out = [];
    if (!c.wB) { out.push([c.bW[b], b + 1 < nB ? c.bW[b + 1] : c.nw]); return out; }
    for (let k = 0; k < 5; k++) { const i = k * nB + b, f0 = c.wB[i], f1 = b + 1 < nB ? c.wB[i + 1] : c.wS[k + 1]; if (f1 > f0) out.push([f0, f1]); }
    return out;
  }
  function wallGroups(c, mask) { // groepen: dak + aaneengesloten zichtbare muurstukken (lege stukken tellen als doorlopend)
    if (!c.wS || c.wMask === mask) return false;
    const g = c.mesh.geometry, nr = c.nr; c.wMask = mask;
    g.clearGroups(); g.addGroup(0, nr * 3, 0);
    let a = -1;
    for (let k = 0; k <= 5; k++) {
      const vis = k < 5 && ((mask >> k & 1) || c.wS[k + 1] === c.wS[k]);
      if (vis && a < 0) a = k;
      if (!vis && a >= 0) { const f0 = c.wS[a], f1 = c.wS[k]; if (f1 > f0) g.addGroup((nr + f0) * 3, (f1 - f0) * 3, 1); a = -1; }
    }
    return true;
  }
  function b64bytes(s) { const bin = atob(s), n = bin.length, u = new Uint8Array(n); for (let k = 0; k < n; k++) u[k] = bin.charCodeAt(k); return u; }
  // vak uitpakken in een worker (base64 → gzip → hoekpunten/indices); Blob-worker werkt ook via file://. Lukt dat niet → zelfde werk op de hoofddraad.
  const DECW = (() => {
    const src = `function geo(h, buf, vk, rk, wk, nv, nr, nw, ax, az) {
      const V = new Uint16Array(buf, h.lay[vk][0], h.lay[vk][1]), pos = new Float32Array(nv * 3);
      for (let k = 0; k < nv; k++) { pos[k * 3] = ax + V[k * 3] * h.qxy; pos[k * 3 + 1] = V[k * 3 + 2] * h.qz; pos[k * 3 + 2] = -(az + V[k * 3 + 1] * h.qxy); }
      const idx = new Uint32Array((nr + nw) * 3); let w = 0;
      for (const key of [rk, wk]) { const D = new Int32Array(buf, h.lay[key][0], h.lay[key][1]); let p = 0; for (let k = 0; k < D.length; k++) idx[w++] = (p += D[k]); }
      return { pos, idx };
    }
    onmessage = async e => {
      const { id, h, b64, ax, az, lo } = e.data;
      try {
        let u = b64; // online: al ruwe gzip-bytes (data/tiles/*.bin); file://: base64-tekst
        if (typeof b64 === 'string') { const bin = atob(b64); u = new Uint8Array(bin.length); for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k); }
        const buf = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
        const g = { v: geo(h, buf, 'v', 'roof', 'wall', h.nv, h.nr, h.nw, ax, az) };
        if (lo && h.nv1) g.v1 = geo(h, buf, 'v1', 'roof1', 'wall1', h.nv1, h.nr1, h.nw1, ax, az);
        const tr = [buf]; for (const k in g) tr.push(g[k].pos.buffer, g[k].idx.buffer);
        postMessage({ id, buf, g }, tr);
      } catch (err) { postMessage({ id, err: String(err && err.message || err) }); }
    };`;
    let w = null, n = 0; const wait = new Map();
    const fail = () => { w = false; for (const r of wait.values()) r[1](new Error('worker')); wait.clear(); };
    return (h, b64, ax, az, lo) => {
      if (w === null) try {
        w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
        w.onmessage = e => { const r = wait.get(e.data.id); if (!r) return; wait.delete(e.data.id); e.data.err ? r[1](new Error(e.data.err)) : r[0](e.data); };
        w.onerror = fail;
      } catch { w = false; }
      if (!w) return null;
      return new Promise((res, rej) => { wait.set(++n, [res, rej]); w.postMessage({ id: n, h, b64, ax, az, lo }); });
    };
  })();
  H.chunk = async (h, b64) => {
    if (!LS.has(h.i + '_' + h.j)) return; // A2: gemeente intussen uitgezet
    try {
      const ax = h.ox - O[0], az = h.oy - O[1];
      let buf, G = null;
      try { const r = await DECW(h, b64, ax, az, mode !== 'iso'); if (r) { buf = r.buf; G = r.g; } } catch {}
      if (!buf) buf = await new Response(new Blob([typeof b64 === 'string' ? b64bytes(b64) : b64]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      const A = (T, k) => new T(buf, h.lay[k][0], h.lay[k][1]), S = (T, k) => A(T, k).slice(); // S = eigen kopie: anders houdt een view de hele uitgepakte buffer (±1 MB/vak) vast
      const c = {
        i: h.i, j: h.j, x0: h.i * area.km, y0: h.j * area.km, nr: h.nr, nw: h.nw, demN: h.demN, demStep: h.demStep,
        ids: S(Float64Array, 'ids'), bR: S(Uint32Array, 'bR'), bW: S(Uint32Array, 'bW'), year: S(Int16Array, 'year'), hgt: S(Uint16Array, 'hgt'), fl: S(Uint8Array, 'fl'), dem: S(Uint16Array, 'dem'),
      };
      // gebouwen: detail (LoD 2.2) + lichte variant voor ver weg (LoD 1.2, oudere data: geen)
      const build = (vk, rk, wk, nv, nr, nw, perBuilding) => {
        let pos, idx;
        if (G && G[vk]) ({ pos, idx } = G[vk]); // al uitgepakt in de worker
        else {
          const V = A(Uint16Array, vk); pos = new Float32Array(nv * 3);
          for (let k = 0; k < nv; k++) {
            pos[k * 3] = ax + V[k * 3] * h.qxy;
            pos[k * 3 + 1] = V[k * 3 + 2] * h.qz;
            pos[k * 3 + 2] = -(az + V[k * 3 + 1] * h.qxy);
          }
          idx = new Uint32Array((nr + nw) * 3);
          let w = 0;
          for (const key of [rk, wk]) { const D = A(Int32Array, key); let p = 0; for (let k = 0; k < D.length; k++) idx[w++] = (p += D[k]); }
        }
        if (G) G[vk] = null; // niet twee keer gebruiken / niet vasthouden
        const TX = PANDTEX, seed = TX ? null : new Float32Array(nv).fill(0.37); // vast willekeurig getal per pand (iso: kleur per pand); ver-weg-variant één tint
        const lift = y => (EXAG - 1) * (y - H0), done = new Uint8Array(nv);
        const grow = perBuilding && !TX ? new Float32Array(nv) : null, gbase = grow ? new Float32Array(nv) : null;
        const gate = perBuilding && growGate(), gt0 = gate ? 0 : Math.max(nowS(), growFloor); // gate: groeitijden relatief, H.startGrow zet ze als het vak onthuld wordt
        if (gate) { c.gRel = TX ? new Float32Array(c.bR.length) : grow; c.gO = TX ? new Uint32Array(c.bR.length) : null; }
        const info = perBuilding && !TX ? new Uint16Array(nv * 4) : null; // anime-look: bouwjaar, dakoppervlak m², hoogte dm, lange as (1 = x)
        // bedrijfspanden (design/16): lange as van het dak (PCA, 0–255 = -90°…+90°) + deel plat dak (0–255); per pand ook in c.biz voor iso/daken.js
        const biz = perBuilding && !TX ? new Uint8Array(nv * 2) : null; if (perBuilding) c.biz = new Uint8Array(c.bR.length * 2);
        // pand-textuur: aPand per hoekpunt (ver-weg-variant: overal texel 1,0); per pand ook c.pA/c.pH/c.pS (oppervlak, hoogte dm, seed) voor iso/daken.js
        const pand = TX ? new Uint16Array(nv * 2) : null, pRows = Math.ceil(c.bR.length / PW), pR0 = TX && perBuilding ? pandAlloc(pRows) : 0, PD = PAND.data;
        if (TX && !perBuilding) for (let v = 0; v < nv; v++) pand[v * 2] = 1;
        if (perBuilding) { c.pA = new Uint16Array(c.bR.length); c.pH = new Uint16Array(c.bR.length); c.pS = new Float32Array(c.bR.length); c.pRow = pR0; c.pRows = TX ? pRows : 0; }
        if (perBuilding) for (let b = 0; b < c.bR.length; b++) {
          const r0 = c.bR[b] * 3, r1 = (b + 1 < c.bR.length ? c.bR[b + 1] : nr) * 3, w0 = (nr + c.bW[b]) * 3, w1 = (nr + (b + 1 < c.bW.length ? c.bW[b + 1] : nw)) * 3;
          let lo = Infinity;
          for (let k = w0; k < w1; k++) lo = Math.min(lo, pos[idx[k] * 3 + 1] + 1); // voet = laagste muurpunt + 1 m
          if (lo === Infinity) { const v = idx[r0] * 3; lo = demAt(c, pos[v] + O[0], O[1] - pos[v + 2]); }
          const dy = EXAG !== 1 ? lift(lo) : 0, sd = Math.abs((Math.sin(b * 12.9898 + c.i * 78.233 + c.j * 3.71) * 43758.5453) % 1);
          // groeien op bouwjaar: oud eerst (1880 → 2020 = 0 → 1 × spreiding), onbekend = midden; klein beetje toeval tegen gelijk opploppen
          const yr = c.year[b], dY = yr > 1000 ? Math.min(1, Math.max(0, (yr - 1880) / 140)) : 0.6, gT = gt0 + dY * GROW.spread + (sd * 7.13 % 1) * GROW.jitter;
          let top = -Infinity, ar = 0, fa = 0, xa = Infinity, xb = -Infinity, za = Infinity, zb = -Infinity, sx = 0, sz = 0;
          for (let k = r0; k + 2 < r1; k += 3) { // vóór het optillen: dakoppervlak (plat vlak), top, omvang
            const p0 = idx[k] * 3, p1 = idx[k + 1] * 3, p2 = idx[k + 2] * 3;
            const ux = pos[p1] - pos[p0], uy = pos[p1 + 1] - pos[p0 + 1], uz = pos[p1 + 2] - pos[p0 + 2], wx = pos[p2] - pos[p0], wy = pos[p2 + 1] - pos[p0 + 1], wz = pos[p2 + 2] - pos[p0 + 2];
            const ny = Math.abs(ux * wz - uz * wx), a2 = ny / 2; ar += a2;
            if (ny > 0.97 * Math.hypot(uy * wz - uz * wy, ny, ux * wy - uy * wx)) fa += a2;
            for (const q of [p0, p1, p2]) { top = Math.max(top, pos[q + 1]); xa = Math.min(xa, pos[q]); xb = Math.max(xb, pos[q]); za = Math.min(za, pos[q + 2]); zb = Math.max(zb, pos[q + 2]); sx += pos[q]; sz += pos[q + 2]; }
          }
          const rn = r1 - r0, mx = rn ? sx / rn : 0, mz = rn ? sz / rn : 0; let cxx = 0, czz = 0, cxz = 0;
          for (let k = r0; k < r1; k++) { const q = idx[k] * 3, dx = pos[q] - mx, dz = pos[q + 2] - mz; cxx += dx * dx; czz += dz * dz; cxz += dx * dz; }
          const bTh = Math.round((0.5 * Math.atan2(2 * cxz, cxx - czz) / Math.PI + 0.5) * 255), bFl = ar ? Math.round(fa / ar * 255) : 0;
          c.biz[b * 2] = bTh; c.biz[b * 2 + 1] = bFl;
          const iY = yr > 1000 ? yr : 0, iA = Math.min(65535, Math.round(ar)), iH = top > lo ? Math.min(65535, Math.round((top - lo) * 10)) : 0, iX = (xb - xa) > (zb - za) ? 1 : 0;
          c.pA[b] = iA; c.pH[b] = iH; c.pS[b] = sd;
          const px = b % PW, py = (pR0 + (b / PW | 0)) * 3;
          if (gate && TX) { c.gRel[b] = gT; c.gO[b] = (py * PW + px) * 4; }
          if (TX) { const o = (py * PW + px) * 4, o2 = o + PW * 4; PD[o] = gate ? 1e6 : gT; PD[o + 1] = lo + dy; PD[o + 2] = sd; PD[o + 3] = iY; PD[o2] = iA; PD[o2 + 1] = iH; PD[o2 + 2] = iX; PD[o2 + 3] = bTh * 256 + bFl; }
          for (const [a, e] of [[r0, r1], [w0, w1]]) for (let k = a; k < e; k++) {
            const v = idx[k];
            if (TX) { pand[v * 2] = px; pand[v * 2 + 1] = py; } else { seed[v] = sd; info[v * 4] = iY; info[v * 4 + 1] = iA; info[v * 4 + 2] = iH; info[v * 4 + 3] = iX; biz[v * 2] = bTh; biz[v * 2 + 1] = bFl; }
            if (!done[v]) { done[v] = 1; pos[v * 3 + 1] += dy; if (grow) { grow[v] = gT; gbase[v] = lo + dy; } }
          }
        }
        if (EXAG !== 1) for (let v = 0; v < nv; v++) if (!done[v]) pos[v * 3 + 1] += lift(demAt(c, pos[v * 3] + O[0], O[1] - pos[v * 3 + 2]));
        if (gbase) for (let v = 0; v < nv; v++) if (!done[v]) gbase[v] = pos[v * 3 + 1];
        if (TX && perBuilding) pandPush(pR0, pRows);
        if (perBuilding) sortWalls(c, pos, idx, nr, nw); // iso: muren per richting (A1)
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        g.setIndex(new THREE.BufferAttribute(idx, 1));
        if (TX) g.setAttribute('aPand', new THREE.BufferAttribute(pand, 2));
        else {
          g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
          if (perBuilding) { g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4)); g.setAttribute('aBiz', new THREE.BufferAttribute(biz, 2, true)); }
          if (perBuilding) { g.setAttribute('aGrow', new THREE.BufferAttribute(grow, 1)); g.setAttribute('aGBase', new THREE.BufferAttribute(gbase, 1)); }
        }
        if (perBuilding) c.growEnd = gt0 + GROW.end + (GU.uBiz.value.y ? BIZ_FADE : 0);
        if (gate) { c.growWait = true; growWaitN++; GU.uGOn.value = 1; if (!TX) { c.gAttr = new THREE.BufferAttribute(new Float32Array(nv).fill(1e6), 1); g.setAttribute('aGrow', c.gAttr); } } // nog niet aan de beurt = weg
        g.addGroup(0, nr * 3, 0); g.addGroup(nr * 3, nw * 3, 1);
        g.computeBoundingSphere(); g.computeBoundingBox();
        const m = new THREE.Mesh(g, [MAT.roof, MAT.wall]);
        m.castShadow = m.receiveShadow = true; m.userData.chunk = c;
        scene.add(H.freeze(m));
        return m;
      };
      // terrein
      const N = h.demN, s = h.demStep, tp = new Float32Array(N * N * 3);
      let minH = Infinity;
      for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
        const k = r * N + q, hh = ex(c.dem[k] / 100); minH = Math.min(minH, hh);
        tp[k * 3] = c.x0 + q * s - O[0]; tp[k * 3 + 1] = hh; tp[k * 3 + 2] = -(c.y0 + area.km - r * s - O[1]);
      }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.BufferAttribute(tp, 3));
      tg.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(N * N * 2), 2));
      tg.setIndex(terrIndex(N, 1)); tg.computeVertexNormals(); tg.computeBoundingSphere(); c.tStep = 1;
      c.terrain = new THREE.Mesh(tg, terrMat(new THREE.MeshLambertMaterial({ color: STYLES[style].bg })));
      c.terrain.receiveShadow = true; c.terrain.renderOrder = 1; // terrein als laatste (dure shader): wat panden/linten/bomen bedekken valt weg in de dieptetest
      c.terrain.userData.chunk = c;
      c.vak = H.VAK ? await vakWait(h.i, h.j) : null; // B1 (fase 2): lagen van dit vak (null = globale data)
      scene.add(H.freeze(c.terrain));
      if (H.baseH === undefined || minH - 3 < H.baseH) { H.baseH = minH - 3; if (ground) ground.position.y = H.baseH; }
      H.chunks.set(h.i + '_' + h.j, c); // vanaf hier telt het vak mee (hoogte, grond); c.mesh komt pas in stap 2 → overal `if (c.mesh)`
      c.level = 0;
      treesFor(c);
      emit('terrain', c); // iso/*.js: terrein is er (grond schilderen, lijntekening kleurt in)
      shadowDirty = true; redraw();
      // stap 2 (loadTick kiest wanneer): panden, groeien op bouwjaar
      c._bld = () => {
        c.mesh = build('v', 'roof', 'wall', h.nv, h.nr, h.nw, true);
        wallGroups(c, isoWallMask());
        // schaduwkaart: altijd alle muren (zon staat los van de camera); eerste muurgroep tijdelijk over alle muren, de rest leeg
        c.mesh.onBeforeShadow = (r, o, cam, sc, geo, dm, gr) => {
          if (!gr || gr.materialIndex !== 1 || c.wMask === WALL_ALL) return;
          gr._s = gr.start; gr._n = gr.count;
          if (gr === geo.groups[1]) { gr.start = c.nr * 3; gr.count = c.nw * 3; } else gr.count = 0;
        };
        c.mesh.onAfterShadow = (r, o, cam, sc, geo, dm, gr) => { if (gr && gr._n !== undefined) { gr.start = gr._s; gr.count = gr._n; gr._n = undefined; } };
        // LoD 1.2 alleen buiten iso (iso toont hem nooit, ±32 MB); vak in iso geladen en later naar een oude modus = daar overal LoD 2.2
        if (h.nv1 && mode !== 'iso') { c.lo = build('v1', 'roof1', 'wall1', h.nv1, h.nr1, h.nw1); c.lo.visible = false; c.lo.castShadow = false; }
        c.growing = true; c.mesh.castShadow = false; if (!c.growWait) growing.add(c);
        if (c.lo) c.lo.visible = false;
        applyHidden(c);
        emit('chunk', c); // iso/*.js: eigen spul per vak (c.i, c.j, c.x0, c.y0 in RD, c.mesh, c.terrain)
        redraw();
      };
      lsTerrain(h.i, h.j, c);
    } catch (e) { console.error('vak', h.i, h.j, e); lsTerrain(h.i, h.j, null); }
  };
  // groeien pas als het vak onthuld wordt (iso/laden.js), schaduw is dan al gebakken (iso/bake.js) en komt met het groeien mee op ('growstart')
  // ?noshwait = oud: groeien meteen na bouwen, schaduw erna
  let growWaitN = 0; // vakken die onder de wolken wachten: uGOn blijft dan aan (groeitijd 1e6 = weg)
  function growGate() { return mode === 'iso' && !QS.has('noshwait') && !!H.bakeCan?.(); }
  H.startGrow = c => {
    if (!c.growWait) return;
    if (intro && !intro.go) { c.growDefer = true; return; } // intro: pas als de wolken opengaan
    c.growWait = c.growDefer = false; growWaitN--;
    const t0 = Math.max(nowS(), growFloor), r = c.gRel;
    if (c.gO) { const PD = PAND.data; for (let b = 0; b < r.length; b++) PD[c.gO[b]] = t0 + r[b]; pandPush(c.pRow, Math.ceil(r.length / PW)); }
    else if (c.gAttr) { const a = c.gAttr.array; for (let v = 0; v < a.length; v++) a[v] = t0 + r[v]; c.gAttr.needsUpdate = true; }
    c.gRel = c.gO = c.gAttr = null;
    c.growEnd = t0 + GROW.end + (GU.uBiz.value.y ? BIZ_FADE : 0);
    c.mesh.castShadow = true; shadowDirty = true; // schaduwkaart: volle hoogte, infaden gelijk met het groeien (bkFade)
    growing.add(c); emit('growstart', c); redraw();
  };
  H.GROW_S = GROW.end;
  // groeien klaar → schaduw aan, opgelichte plekken (kopieën zonder groei-animatie), gebakken licht (iso/bake.js luistert naar 'grown')
  function growDone(c) {
    c.growing = false; growing.delete(c); lastLod = 0; shadowDirty = true;
    // aGrow weg (4 B/hoekpunt): shader leest dan 0 = staat al. aGBase (voet) blijft: daglicht-ramen in ANIME_WALL rekenen ermee (weg = ramen weg na groeien)
    const g = c.mesh && c.mesh.geometry;
    if (g && g.attributes.aGrow) { g.deleteAttribute('aGrow'); g.dispose(); }
    if (NOA3) { chunkMarks(c); emit('grown', c); return; }
    // A3: werk na het groeien (plekken koppelen, woning/daken/dakdetail/bake via 'grown') niet in één beeld maar per taak, ±6 ms per beeld (?noA3 = oud)
    if (!('grown' in TL)) TL.grown = performance.now();
    grownQ.push([c, chunkMarks]); for (const fn of H.listeners.grown || []) grownQ.push([c, fn]);
  }
  const NOA3 = QS.has('noA3'), grownQ = [];
  function runGrownQ() {
    const t0 = performance.now();
    do { const [c, fn] = grownQ.shift(); if (H.chunks.get(c.i + '_' + c.j) === c) fn(c); } // intussen ontladen → overslaan
    while (grownQ.length && performance.now() - t0 < 6);
    redraw();
  }

  // ---------- Kaarttegels op het terrein: detail naar afstand ----------
  const TS = 256, lon2px = (lon, z) => (lon + 180) / 360 * TS * 2 ** z;
  const lat2py = (lat, z) => { const f = lat * Math.PI / 180; return (1 - Math.log(Math.tan(f) + 1 / Math.cos(f)) / Math.PI) / 2 * TS * 2 ** z; };
  const tileQ = []; let tileBusy = 0;
  function chunkDist(c, p, vert = 0.8) { // afstand van punt p tot het vak (vlak), hoogte telt voor `vert`
    const x0 = c.x0 - O[0], x1 = x0 + area.km, z1 = -(c.y0 - O[1]), z0 = z1 - area.km;
    const dx = Math.max(x0 - p.x, 0, p.x - x1), dz = Math.max(z0 - p.z, 0, p.z - z1), dy = Math.max(0, p.y - heightAt(c.x0 + 500, c.y0 + 500));
    return Math.hypot(dx, dz, dy * vert);
  }
  // smallere lens (Plat) = camera verder weg; afstanden omrekenen naar wat je ziet bij de gewone lens
  // iso: alles even groot (geen perspectief) → afstand tot de camera × lens ≈ afstand waarop de gewone lens hetzelfde toont
  const lens = () => camera === ortho ? isoHalf() / TAN21 / camera.position.distanceTo(controls.target) : Math.tan(persp.fov * Math.PI / 360) / TAN21;
  const viewDist = () => camera.position.distanceTo(controls.target) * lens();
  // halve breedte van het schaduwkader (en waarbinnen panden schaduw werpen)
  const shHalf = () => QS.has('shclose') ? isoHalf() : Math.max(isoHalf(), ISO_LEVELS[1]); // dichtste stand houdt het schaduwkader van de stand ervoor: inzoomen = geen nieuwe schaduwkaart (?shclose = oud, scherper)
  const shadowExt = () => camera === ortho ? Math.max(350, Math.min(3000, Math.max(shHalf() * ortho.right / ISO_H0, shHalf() * 2.2) * 1.1))
    : Math.max(350, Math.min(2600, viewDist() * 1.1));
  // schaduwkader schuift vooruit in de laatste schuifrichting (zelfde kosten, schaduw ligt al klaar waar je heen gaat); render-lus zet shC
  const shC = new THREE.Vector3(), shLast = new THREE.Vector3(), shDir = new THREE.Vector3(), SH_AHEAD = 0.25, shFw = new THREE.Vector3(), DRV_SH = 280; // DRV_SH: zover vooruit moet de schaduw kloppen tijdens rijden (m) // meer = achterkant van het beeld valt buiten het kader
  let shKeep = false;
  H.lens = lens;
  const treeDist = d => camera === ortho && !QS.has('treedist') ? isoHalf() / TAN21 : d; // gelijkwaardige afstand voor bomen/straatmeubilair (?treedist = oud: per vak)
  H.treeDist = treeDist;
  function wantLevel(c) {
    if (camera === ortho) { // iso: overal dezelfde schaal → tegelniveau uit meters per schermpixel (incl. pixeldichtheid), niet uit afstand
      const h = isoHalf(), mpp = 2 * h / (renderer.domElement.clientHeight * PR); // tegel z: ±98 730 / 2^z m per px op 50,9° NB
      const z = Math.min(18, Math.max(15, Math.ceil(Math.log2(98730 / mpp) - 0.15))); // iso: geen z14 (A1)
      return chunkDist(c, controls.target, 0) < Math.max(h * ortho.right / ISO_H0, h * 2.3) ? z : Math.max(15, z - 2); // buiten beeld grover
    }
    const d = chunkDist(c, camera.position) * lens();
    return d < 650 ? 18 : d < 1700 ? 17 : d < 4500 ? 16 : d < 9000 ? 15 : 14;
  }
  // ---------- Snelheid: ver weg lichte gebouwen, schaduw alleen rond het doel ----------
  const LO_FAR = 2300, SHADOW_OFF = 3600;
  // iso: welke muurstukken naar de camera wijzen (bit 0 = altijd, bit 1+q = richting q); tijdens draaien/vliegen alles
  function isoWallMask() {
    if (camera !== ortho || fly || intro) return WALL_ALL;
    const a = Math.atan2(camera.position.z - controls.target.z, camera.position.x - controls.target.x), Q = Math.PI / 2;
    const off = (((a - Q / 2) % Q) + Q) % Q;
    if (Math.min(off, Q - off) > 2 * Math.PI / 180) return WALL_ALL;
    let m = 1;
    for (let q = 0; q < 4; q++) if (Math.cos(a - q * Q) > 0) m |= 2 << q;
    return m;
  }
  function setWallMask(m) { let ch = false; for (const c of H.chunks.values()) if (wallGroups(c, m)) ch = true; return ch; }
  on('turn', () => { if (setWallMask(WALL_ALL)) redraw(); }); // meteen alles, updateDetail loopt maar elke 400 ms
  function updateDetail() {
    const mv = moveNow; // tijdens bewegen alleen grover (goedkoper) maken; fijner, schaduw en emit('detail') pas bij stilstand
    let ch = setWallMask(isoWallMask());
    const dist = viewDist();
    const shadows = !QS.has('noshadow') && (U.uBaked.value > 0.5 || sun.castShadow ? dist < SHADOW_OFF + 300 : dist < SHADOW_OFF - 300); // marge: niet steeds wisselen; ?noshadow = test (strepen op mobiel)
    if (shadows !== sun.castShadow && !mv) { sun.castShadow = shadows; ch = true; }
    const S = shadowExt() + 200;
    // iso: één terreinstap voor alle vakken naar pixels per meter (ortho = overal dezelfde schaal): rastercel 10 m ≥ ±6 px, anders grover
    // (fijn terrein ver uitgezoomd = piepkleine driehoeken, kostte ±25 ms GPU op Iris Pro)
    renderer.getDrawingBufferSize(dbs);
    const ppm = camera === ortho ? dbs.y / (2 * isoHalf()) : 0, isoSt = ppm >= 0.6 ? 1 : ppm >= 0.3 ? 2 : 4;
    for (const c of H.chunks.values()) {
      const d = chunkDist(c, camera.position) * lens(), far = !!c.lo && camera !== ortho && (c.lo.visible ? d > LO_FAR - 200 : d > LO_FAR + 200); // iso: altijd LoD 2.2 (A1)
      if (c.mesh && c.lo && c.lo.visible !== far && (far || !mv)) { c.lo.visible = far; c.mesh.visible = !far; ch = true; }
      const cast = shadows && !far && chunkDist(c, shC, 0) < S;
      if (c.mesh && !c.growing && c.mesh.castShadow !== cast && !mv) { c.mesh.castShadow = cast; ch = true; }
      if (c.trees) { // bomen: dichtbij alles, verder weg uitgedund, heel ver weg geen
        const dT = treeDist(d); // iso: voor alle vakken gelijk (alleen de zoomstand telt) → schuiven wisselt geen bomen meer per vak
        const f = driveCam ? (chunkDist(c, camera.position) < DRV_FAR + 100 ? 1 : 0) : dT < 1800 ? 1 : dT < 4000 ? 1 / 3 : dT < 8000 ? 1 / 8 : 0, lo = dbs.y / (2 * dT * TAN21) < TREE_LO_PPM; // d × lens → px/m zoals in iso
        for (const im of c.trees) {
          const g = lo ? im.geoLo : im.geoHi; if (im.geometry !== g && (lo || !mv)) { im.geometry = g; ch = true; }
          const n = Math.round(im.full * f), cs = cast && f === 1 && !driveCam; // rijden: bomen werpen geen schaduw (scheelt schaduwpass)
          if (n > im.count) { const t = nowS(); TREE_U.uTT.value = t; const A = im.aTA.array; for (let k = im.count; k < n; k++) A[k] = t + Math.random() * TREE_SPREAD; im.aTA.needsUpdate = true; treeFadeEnd = t + TREE_SPREAD + TREE_FADE; im.count = n; ch = true; }
          else if (n < im.count) { im.count = n; ch = true; }
          if (im.castShadow !== cs && !mv) { im.castShadow = cs; ch = true; }
        }
      }
      const st = camera === ortho ? isoSt : d < 2500 ? 1 : d < 6000 ? 2 : 4; // terrein grover ver weg (naden vallen weg tegen de ondergrond); iso: overal dezelfde stap (geen naden)
      if (st !== c.tStep && (st > c.tStep || !mv)) { c.tStep = st; c.terrain.geometry.setIndex(terrIndex(c.demN, st)); ch = true; }
    }
    if (ch) { shadowDirty = true; redraw(); }
    if (!mv) emit('detail', dist); // iso/*.js: eigen uitdunning naar afstand (H.chunkDist(c) × H.lens()); bij stilstand
  }
  H.viewDist = () => viewDist();
  H.chunkDist = (c, p = camera.position) => chunkDist(c, p);
  function texture(c, z) {
    const tok = c.texTok = (c.texTok || 0) + 1, st = style;
    const corners = [[c.x0, c.y0], [c.x0 + area.km, c.y0], [c.x0, c.y0 + area.km], [c.x0 + area.km, c.y0 + area.km]].map(([x, y]) => rd2wgs(x, y));
    const pxs = corners.map(([la, lo]) => lon2px(lo, z)), pys = corners.map(([la]) => lat2py(la, z));
    const tx0 = Math.floor(Math.min(...pxs) / TS), tx1 = Math.floor(Math.max(...pxs) / TS), ty0 = Math.floor(Math.min(...pys) / TS), ty1 = Math.floor(Math.max(...pys) / TS);
    const cv = document.createElement('canvas'); cv.width = (tx1 - tx0 + 1) * TS; cv.height = (ty1 - ty0 + 1) * TS;
    const ctx = cv.getContext('2d', { willReadFrequently: st === 'kaart' }); ctx.fillStyle = STYLES[st].bg; ctx.fillRect(0, 0, cv.width, cv.height);
    let todo = (tx1 - tx0 + 1) * (ty1 - ty0 + 1), ok = 0;
    const finish = () => {
      if (tok !== c.texTok || st !== style) return;
      if (moveNow) { setTimeout(finish, 150); return; } // omkleuren + uploaden niet midden in een beweging
      if (!ok) { c.level = z; return; } // offline: kale kleur houden
      if (st === 'kaart') recolor(ctx, landCanvas(c, z, tx0, ty0, cv.width, cv.height));
      const N = c.demN, s = c.demStep, uv = c.terrain.geometry.attributes.uv;
      for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
        const [la, lo] = rd2wgs(c.x0 + q * s, c.y0 + area.km - r * s), k = r * N + q;
        uv.setXY(k, (lon2px(lo, z) - tx0 * TS) / cv.width, 1 - (lat2py(la, z) - ty0 * TS) / cv.height);
      }
      uv.needsUpdate = true;
      const tex = H.freeAfterUpload(new THREE.CanvasTexture(cv));
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
      const m = c.terrain.material;
      m.map?.dispose(); m.map = tex; m.color.set('#ffffff'); m.needsUpdate = true;
      c.level = z; redraw();
    };
    for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) tileQ.push({
      c, tok, pri: () => -c.wantZ, run: done => {
        const img = new Image(); img.crossOrigin = 'anonymous';
        img.onload = () => { if (tok === c.texTok) { ctx.drawImage(img, (tx - tx0) * TS, (ty - ty0) * TS); ok++; } done(); };
        img.onerror = () => done();
        img.src = STYLES[st].url(z, tx, ty);
      }, after: () => { if (--todo === 0) finish(); },
    });
    pumpTiles();
  }
  // PDOK pastel tekent wegen roze (#ffbfb3) en geel (#fff2b3) → grijs. Herkennen op tint: rood sterkst en (g−b)/(r−min)
  // ≈ 0,16 (roze) of ≈ 0,83 (geel); pand-perzik #ffe6cc = 0,51 en groen (g sterkst) blijven. Randpixels (wit + weg) gaan naar wit + grijs.
  // Daarna: (bijna) witte kaartgrond → kleur van het landgebruik (lappendeken), lichtblauw water → dieper blauw.
  const ROAD_GREY = [206, 203, 199], PINK = [255, 191, 179], YEL = [255, 242, 179], WATER = [126, 174, 211];
  function recolor(ctx, land) {
    const W = ctx.canvas.width, Hh = ctx.canvas.height, im = ctx.getImageData(0, 0, W, Hh), d = im.data, ld = land.getContext('2d').getImageData(0, 0, W, Hh).data;
    for (let k = 0; k < d.length; k += 4) {
      let r = d[k], g = d[k + 1], b = d[k + 2];
      const mn = Math.min(r, g, b), mx = Math.max(r, g, b), ch = mx - mn;
      if (r >= g && r >= b && ch >= 6) {
        const q = (g - b) / ch, src = q < 0.3 ? PINK : q > 0.72 ? YEL : null;
        if (src) {
          const a = Math.min(1, ch / 76);
          d[k] = r = Math.max(0, Math.min(255, r + (ROAD_GREY[0] - src[0]) * a)); d[k + 1] = g = Math.max(0, Math.min(255, g + (ROAD_GREY[1] - src[1]) * a)); d[k + 2] = b = Math.max(0, Math.min(255, b + (ROAD_GREY[2] - src[2]) * a));
          continue;
        }
      }
      if (b > r + 12 && b >= g) { const a = Math.min(1, (b - r) / 40) * 0.8; d[k] = r + (WATER[0] - r) * a; d[k + 1] = g + (WATER[1] - g) * a; d[k + 2] = b + (WATER[2] - b) * a; continue; }
      const w = Math.min(1, Math.max(0, (mn - 222) / 22)) * Math.min(1, Math.max(0, (24 - ch) / 14)); // hoe "kaartwit"
      if (w > 0) for (let i = 0; i < 3; i++) d[k + i] += (ld[k + i] - d[k + i]) * w;
    }
    ctx.putImageData(im, 0, 0);
  }
  // landgebruik (data/layers.js `land` + bossen) op een canvas in tegelpixels; grote vlakken eerst, kleine erbovenop
  const LAND_C = { akker: ['#efe0a4', '#e6e7a8', '#f1d59e', '#dfe9a6'], erf: ['#ead9bf'], weide: ['#c9e4a4'], gras: ['#c4e2a0'], park: ['#b3d996'], boomgaard: ['#c2dc98'],
    tuin: ['#d3e6ae'], sport: ['#b9df9c'], kerkhof: ['#bcd3a6'], wonen: ['#f1e2cf'], werk: ['#e9dcef'], winkel: ['#f5d8d0'], industrie: ['#ddd6e8'], bouw: ['#e8dcc0'],
    heide: ['#dcc6dc'], struik: ['#c6dca4'], bos: ['#a3cc88'] };
  let landPolys = null; const landPer = new WeakMap(); // fase 2: per c.vak (land/woods die het vak raken; kleur via globaal volgnummer landN)
  function landList(land, woods, N) {
    return [...(land || []).map(([k, a], q) => [k, a, N ? N[q] : q]), ...(woods || []).map(([, a]) => ['bos', a, 0])].map(([k, a, n]) => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity, A = 0;
      for (let i = 0; i < a.length; i += 2) { x0 = Math.min(x0, a[i]); x1 = Math.max(x1, a[i]); y0 = Math.min(y0, a[i + 1]); y1 = Math.max(y1, a[i + 1]); const j = (i + 2) % a.length; A += a[i] * a[j + 1] - a[j] * a[i + 1]; }
      const pal = LAND_C[k] || LAND_C.gras;
      return { a, x0, y0, x1, y1, A: Math.abs(A), col: pal[(n * 7919) % pal.length] };
    }).sort((p, q) => q.A - p.A);
  }
  function landCanvas(c, z, tx0, ty0, W, Hh) {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = Hh;
    const x = cv.getContext('2d'); x.fillStyle = STYLES.kaart.bg; x.fillRect(0, 0, W, Hh);
    let polys;
    if (H.VAK) { const L = c.vak?.layers; if (!L) return cv; polys = landPer.get(L); if (!polys) landPer.set(L, polys = landList(L.land, L.woods, L.landN)); }
    else { const d = H.layerData; if (!d) return cv; polys = landPolys ||= landList(d.land, d.woods); }
    const ox = tx0 * TS, oy = ty0 * TS, X0 = c.x0 - 50, Y0 = c.y0 - 50, X1 = c.x0 + area.km + 50, Y1 = c.y0 + area.km + 50;
    for (const p of polys) {
      if (p.x1 < X0 || p.x0 > X1 || p.y1 < Y0 || p.y0 > Y1) continue;
      x.beginPath();
      for (let i = 0; i < p.a.length; i += 2) { const [la, lo] = rd2wgs(p.a[i], p.a[i + 1]); const px = lon2px(lo, z) - ox, py = lat2py(la, z) - oy; i ? x.lineTo(px, py) : x.moveTo(px, py); }
      x.fillStyle = p.col; x.fill();
    }
    return cv;
  }
  function pumpTiles() {
    tileQ.sort((a, b) => a.pri() - b.pri());
    while (tileBusy < 12 && tileQ.length) {
      const t = tileQ.shift();
      if (t.tok !== t.c.texTok) { t.after(); continue; }
      tileBusy++;
      t.run(() => { tileBusy--; t.after(); pumpTiles(); });
    }
  }
  let lastLod = 0;
  function updateTextures(now) {
    if (now - lastLod < 400) return;
    lastLod = now;
    updateDetail();
    if (camera === ortho || driveCam || moveNow) return; // iso: eigen grond (iso/ground.js) i.p.v. PDOK-tegels → niets laden; terug naar Oud laadt vanzelf bij. Bewegen: pas bij stilstand
    for (const c of H.chunks.values()) {
      const z = wantLevel(c); c.wantZ = z;
      if (z !== c.level && z !== c.pendingZ) { c.pendingZ = z; texture(c, z); }
    }
  }
  H.setStyle = s => {
    if (!STYLES[s] || s === style) return;
    style = s; try { localStorage.setItem('h3d.style', s); } catch {}
    ground?.material.color.set(STYLES[s].bg);
    for (const c of H.chunks.values()) { c.level = 0; c.pendingZ = 0; }
    lastLod = 0; emit('style', s); redraw();
  };
  H.getStyle = () => style;

  // ---------- Aanklikken: pand of grond ----------
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let selMesh = null;
  function setupPicking(dom) {
    let down = null;
    dom.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY, performance.now()]; });
    dom.addEventListener('pointerup', e => {
      if (!e.isTrusted || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5 || performance.now() - down[2] > 600) return;
      if (H.clickStop?.(e.clientX, e.clientY)) return; // halte/station aangeklikt (iso/traffic.js → ui.js vertrekbord)
      if (H.clickLabel?.(e.clientX, e.clientY)) return; // wijknaam aangeklikt (labels.js → ui.js wijk-filter)
      const r = dom.getBoundingClientRect();
      ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const objs = [];
      for (const c of H.chunks.values()) { if (c.mesh) objs.push(c.mesh); objs.push(c.terrain); }
      const hit = ray.intersectObjects(objs, false)[0];
      selKey = null;
      if (!hit) { select(null); emit('pick', null); return; }
      const c = hit.object.userData.chunk, [x, y] = toRD(hit.point);
      if (hit.object === c.mesh) {
        selKey = null;
        const b = buildingOf(c, hit.faceIndex), here = byBuilding.get(c.i + '_' + c.j + ':' + b) || [];
        select(c, b, !!here.length);
        emit('pick', { type: 'pand', x, y, h: demAt(c, x, y), info: buildingInfo(c, b), marks: here });
      } else { select(null); emit('pick', { type: 'grond', x, y, h: demAt(c, x, y) }); }
    });
  }
  function upper(arr, v) { let lo = 0, hi = arr.length; while (lo < hi) { const m = (lo + hi) >> 1; if (arr[m] <= v) lo = m + 1; else hi = m; } return lo - 1; }
  const wallOf = (c, f) => { if (!c.wB) return upper(c.bW, f); const k = upper(c.wS, f), nB = c.bW.length; return upper(c.wB.subarray(k * nB, (k + 1) * nB), f); };
  const buildingOf = (c, f) => f < c.nr ? upper(c.bR, f) : wallOf(c, f - c.nr);
  function buildingInfo(c, b) {
    // ci/cj/b + h: sleutel in data/bag/b_<i>_<j>.js (h = controlegetal over ids, zelfde formule als tools/build-bag.cjs → verouderd? niet tonen)
    if (c._bh == null) c._bh = Array.from(c.ids).reduce((s, x, k) => (s + Number(String(x).padStart(16, '0').slice(-9)) * (k + 1)) % 1e9, 0);
    return { id: String(c.ids[b]).padStart(16, '0'), year: c.year[b] || null, height: c.hgt[b] / 10, floors: c.fl[b] || null, ci: c.i, cj: c.j, b, h: c._bh };
  }
  function facesOf(c, b, out, wallOut = out) { // driehoeken van pand b: dak → out, muur → wallOut (standaard ook out)
    const I = c.mesh.geometry.index.array;
    const r0 = c.bR[b], r1 = b + 1 < c.bR.length ? c.bR[b + 1] : c.nr;
    for (let f = r0; f < r1; f++) out.push(I[f * 3], I[f * 3 + 1], I[f * 3 + 2]);
    for (const [w0, w1] of wallRuns(c, b)) for (let f = w0; f < w1; f++) { const k = (c.nr + f) * 3; wallOut.push(I[k], I[k + 1], I[k + 2]); }
    return out;
  }
  let pulseT0 = 0, selKey = null;
  function select(c, b, isPlace = false) { // isPlace: wit knipperen op de categoriekleur, anders rood
    if (selMesh) { scene.remove(selMesh); selMesh.geometry.dispose(); selMesh = null; }
    selC = c || null; // B3: vak met de selectie niet ontladen (selMesh deelt zijn posities)
    if (c) {
      const sg = new THREE.BufferGeometry(); sg.setAttribute('position', c.mesh.geometry.attributes.position); sg.setIndex(facesOf(c, b, []));
      MAT.sel.color.set(isPlace ? '#ffffff' : '#ff3355');
      selMesh = new THREE.Mesh(sg, MAT.sel); scene.add(selMesh);
      pulseT0 = performance.now();
    }
    redraw();
  }
  H.clearSelection = () => { selKey = null; select(null); };

  // gedeelde shader-uniforms (licht, iso-look)
  const pal = a => a.map(c => new THREE.Color(c));
  // ---------- Basispalet (suggestie 8): 12 kleuren; daken, gevels, grond, wegen en water zijn ervan afgeleid (iso/ground.js ST via H.pal) ----------
  // design/27 f Schematisch beperkt (2026-12-03); vorige paletten + proefpaletten a–g afgewezen. Oud bewaard 'h3d.palet' telt niet meer.
  const PALETS = {
    '0': { dakR: '#d0705a', dakB: '#7c8a99', dakO: '#d0705a', gevel: '#f6f2ea', grond: '#efebe2', gras: '#b5d69a', bos: '#8fbf7e', akker: '#e8dca6', water: '#7fb8dc', weg: '#c4c6c9', pad: '#e8e2d6', inkt: '#4a5260' },
  };
  const PAL = { k: '0', P: PALETS['0'] };
  { const hx = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), to = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
    const mx = (a, b, t) => { const A = hx(a), B = hx(b); return to(A.map((v, i) => v + (B[i] - v) * t)); }; // mengen
    const sh = (c, k) => k >= 0 ? mx(c, '#ffffff', k) : mx(c, '#000000', -k); // lichter (k > 0) / donkerder (k < 0)
    H.pal = { k: PAL.k, P: PAL.P, mx, sh, all: PALETS }; }
  const { P: PP, mx: pmx, sh: psh } = H.pal;
  const U = { uNight: { value: 0 }, uIso: { value: 0 }, uLvl: { value: 1 }, uDim: { value: 0 }, uEye: { value: new THREE.Vector3() },
    uPalR: { value: pal([PP.dakR, psh(PP.dakR, -0.08), PP.dakB, PP.dakO, psh(PP.dakR, -0.16), pmx(PP.bos, PP.dakB, 0.35), pmx(PP.dakR, PP.dakO, 0.25), psh(PP.dakB, 0.08)]) }, // iso-daken (uit het basispalet)
    uPalW: { value: pal([PP.gevel, psh(PP.gevel, 0.35), pmx(psh(PP.gevel, 0.5), PP.gras, 0.15), pmx(psh(PP.gevel, 0.55), PP.water, 0.15), pmx(psh(PP.gevel, 0.3), PP.dakR, 0.12), psh(PP.gevel, 0.55), pmx(psh(PP.gevel, 0.35), PP.dakR, 0.1), pmx(psh(PP.gevel, 0.4), PP.akker, 0.15)]) }, // iso-gevels
    // anime-look (design/15_anime.html): uAnime 1 = daken/gevels op bouwjaar (schakelaar Sfeer › Daken op bouwjaar), uLine 0 inkt / 1 licht randje,
    // uShC = kleur van de cel-schaduw (iso; middag zacht = blauwgrijs, 's avonds neutraal)
    uAnime: { value: 1 }, uLine: { value: 1 }, uShC: { value: new THREE.Color(1, 1, 1) },
    // gevelstijl (design/20_stijl.html, ronde 2026-11-14): uGev 0 huidig · 1 A maquette · 2 B echte gevels · 3 D schilderij; uDak 1 = C dakrand (+ iso/dakdetail.js)
    uGev: { value: 0 }, uDak: { value: 0 },
    uCl: { value: 0 }, // look Strakke lijn (design/26 c): 1 = vlakke kleuren zonder korrel/vlekken (H.setLookP)
    // avondlicht (design/21): lichtkaart rond de camera (iso/nacht.js: tLmp = licht rgb, tLmpH = bovenkant lamp), uLmpR = (x0, z0, 1/maat, basis-y), uLmpK = sterkte (0 = uit),
    tLmp: { value: (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; })() }, tLmpH: { value: null },
    uLmpR: { value: new THREE.Vector4(0, 0, 1, 0) }, uLmpK: { value: 0 }, uSkyS: { value: 0 } };
  U.tLmpH.value = U.tLmp.value;
  // licht iso (design/17_licht.html B Materiaal-middag / E Filmisch): zon uL (wereld), kleuren lineair, glans/glas/baksteen; applyNight + isoSun vullen ze
  Object.assign(U, { uL: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uSkyC: { value: new THREE.Color() }, uGndC: { value: new THREE.Color() },
    uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uSoft: { value: 0.02 }, uGloss: { value: 1.5 }, uGlass: { value: 1.3 }, uMat: { value: 1 },
    uPerM: { value: 1 / 1400 }, uDR: { value: 3000 }, uFilm: { value: 0 }, uSat: { value: 1.5 }, uCon: { value: 1 }, uBri: { value: 1 }, uWarm: { value: 0 }, uVib: { value: 0 }, uAq: { value: new THREE.Vector3(0.7, 1, 1.25) }, // uVib = kleurkracht (groen/oranje extra), uAq = aquarel (papier, donkere randen, verzadiging) → iso/stijl.js
    // nieuwe schaduw zacht laten opkomen (geen flits na pannen): uShX = nieuwe → vorige schaduwkaart-coördinaten, uShT = 0→1; binnen het vorige kader meteen vol
    uShX: { value: new THREE.Matrix4().makeTranslation(9, 9, 0) }, uShT: { value: 1 },
    // kruisvervagen (gebruiker 0.9.2: schaduw verscheen te opvallend): binnen het vorige kader oude kaart tShOld → nieuwe in SH_XF ms (uShO 0→1, 1 = alleen nieuw); ?noshxf = oud
    tShOld: { value: (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; })() }, uShO: { value: 1 }, uShOP: { value: 1 / 1400 }, uShOD: { value: 4000 } });
  // A2 gebakken licht (iso/bake.js vult de atlas): uBk = atlas (R zon zichtbaar · G contactschaduw · BA hoogte), uBkI = vak → atlasplek
  Object.assign(U, { uBk: { value: null }, uBkI: { value: null }, uBkR: { value: new THREE.Vector4(0, 0, 512, 0) }, uBkN: { value: new THREE.Vector2(0, 0) }, uBaked: { value: 0 }, uBkAO: { value: 0 } });
  // seizoenen (knop in Sfeer): één uniform, geen animatie; 0 zomer · 1 herfst · 2 winter · 3 lente. H.seasonize(shader, 'leaf'|'roof'|'') in elk materiaal dat meedoet.
  const SEASONS = ['zomer', 'herfst', 'winter', 'lente'];
  U.uSeason = { value: 0 };
  try { U.uSeason.value = Math.max(0, SEASONS.indexOf(localStorage.getItem('h3d.season'))); } catch {}
  H.getSeason = () => SEASONS[U.uSeason.value];
  H.setSeason = (k, keep) => { U.uSeason.value = Math.max(0, SEASONS.indexOf(k)); if (!keep) try { localStorage.setItem('h3d.season', k); } catch {} shadowDirty = true; redraw(); emit('season', k); }; // keep: ontwerppagina (niet bewaren)
  // ---------- woningdetails (keuze design/22_woningen.html, 2026-11-15): per onderdeel '0' huidig of de gekozen optie. Shader-deel in GEV_WALL/GEV_ROOF (alleen gevelstijl B), 3D-stukjes in iso/woning.js ----------
  // uWonA = (deur, goot, balkon, plat) als index in WON_O. deur a = geschilderd per pand · goot b = 3D goot/regenpijp/boeiboord · balkon a = geschilderd · plat a = grind + 3D lichtkoepel/ontluchting. Vlaggen ?deur= ?goot= ?balkon= ?plat=
  const WON_K = ['deur', 'goot', 'balkon', 'plat'], WON_O = ['0', 'a', 'b'], WON_D = { deur: 'a', goot: 'b', balkon: 'a', plat: 'a' }, won = {};
  const wonOk = (k, v) => v === '0' || v === WON_D[k];
  U.uWonA = { value: new THREE.Vector4() };
  const wonApply = () => U.uWonA.value.set(...WON_K.map(k => WON_O.indexOf(won[k])));
  for (const k of WON_K) { let v = WON_D[k]; try { const q = QS.get(k), st = localStorage.getItem('h3d.w.' + k); v = wonOk(k, q) ? q : wonOk(k, st) ? st : v; } catch {} won[k] = v; }
  wonApply();
  H.won = () => ({ ...won });
  H.setWon = (o, keep) => {
    for (const k of WON_K) if (o && wonOk(k, o[k])) { won[k] = o[k]; if (!keep) try { localStorage.setItem('h3d.w.' + k, o[k]); } catch {} }
    wonApply(); shadowDirty = true; redraw(); emit('won', { ...won });
  };
  // ---------- looks (design/23_looks.html, gekozen 2026-11-15; vast): winter a + herfst b hier in SEASON_GLSL, water c/helling a/fietsasfalt in iso/ground.js,
  // mijnlaag, abri's, wolkenzee en wandelpaden (laag 'paden') in iso/looks.js. uLkT = klok voor wolkenzee en padlichtjes
  Object.assign(U, { uLkT: { value: 0 } });
  const SEASON_GLSL = `uniform float uSeason;
    const vec3 SN_COL = vec3(0.80, 0.84, 0.90);
    vec3 snWP = vec3(0.0); // wereldpositie (seasonize zet hem bij 'leaf'/'roof'); herfst: bospalet in plukken
    float snHash(vec3 c) { vec3 q = fract(c * 0.1031); q += dot(q, q.zyx + 31.32); return fract((q.x + q.y) * q.z); }
    float snN(vec2 p) { if (uCl > 0.5) return 0.5; vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(snHash(vec3(i, 1.7)), snHash(vec3(i + vec2(1, 0), 1.7)), f.x), mix(snHash(vec3(i + vec2(0, 1), 1.7)), snHash(vec3(i + vec2(1, 1), 1.7)), f.x), f.y); }
    bool snConifer(vec3 c) { return c.b > c.r * 1.05; } // naaldbomen (blauwgroen) houden hun kleur
    vec3 seasonLeaf(vec3 c, float up) { // c lineair; alleen groen (blad) verandert, stam/rest blijft
      if (uSeason < 0.5) return c;
      float leaf = smoothstep(0.0, 0.015, c.g - max(c.r, c.b)), r = snHash(c), lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      vec3 o;
      if (uSeason < 1.5) { // herfst: plukken van ±80 m per soort (beuk koper, eik oranjebruin, berk/esdoorn geel, esdoorn rood, nog groen)
        if (snConifer(c)) return c * vec3(0.92, 0.95, 0.9);
        float n = snN(snWP.xz / 85.0) * 0.75 + r * 0.25;
        o = n < 0.3 ? vec3(0.42, 0.11, 0.025) : n < 0.48 ? vec3(0.58, 0.25, 0.03) : n < 0.64 ? vec3(0.80, 0.55, 0.05) : n < 0.74 ? vec3(0.55, 0.05, 0.02) : n < 0.84 ? vec3(0.62, 0.42, 0.05) : c * vec3(1.05, 0.95, 0.6);
        o *= 0.6 + lum * 2.2; o *= 0.9 + 0.2 * snHash(c + 3.1);
      }
      else if (uSeason < 2.5) { // winter: naaldbomen donkergroen met sneeuw erop, loofbomen kaal en wit bestoven
        if (snConifer(c)) o = mix(c * vec3(0.55, 0.7, 0.65), SN_COL * 1.04, smoothstep(0.35, 0.7, up) * 0.9);
        else o = mix(vec3(0.075, 0.064, 0.056) * (0.8 + r * 0.4), SN_COL * 1.04, smoothstep(0.15, 0.5, up) * 0.95);
      }
      else o = r < 0.14 ? vec3(0.92, 0.55, 0.66) : c * vec3(1.15, 1.35, 0.75);
      return mix(c, o, leaf);
    }
    vec3 seasonRoof(vec3 c, float up) {
      if (uSeason < 1.5 || uSeason > 2.5) return c;
      float n = snN(snWP.xz / 7.0); return mix(c, SN_COL * (1.02 + 0.04 * n), smoothstep(0.12, 0.4, up) * (0.9 + 0.1 * n)); // dik pak, ook op steilere daken
    }
    vec3 seasonGround(vec3 c, float wat) { // c lineair; wat = 1 op water (geen sneeuw)
      if (uSeason < 0.5) return c;
      float g = smoothstep(0.0, 0.02, c.g - max(c.r, c.b));
      if (uSeason < 1.5) return mix(c, c * vec3(1.3, 1.0, 0.55), g * 0.75);
      if (uSeason < 2.5) return mix(c, SN_COL, (g * 0.7 + 0.22) * (1.0 - wat));
      return mix(c, c * vec3(1.05, 1.15, 0.85), g);
    }
    // grond (iso/ground.js): s = sRGB-kleur uit de grondlaag (soort herkennen), p = wereld xz
    vec3 seasonGround2(vec3 c, float wat, vec3 s, vec2 p) {
      bool W = uSeason > 1.5 && uSeason < 2.5, F = uSeason > 0.5 && uSeason < 1.5;
      if (!W && !F) return seasonGround(c, wat);
      float sat = max(s.r, max(s.g, s.b)) - min(s.r, min(s.g, s.b)), g = smoothstep(0.0, 0.03, s.g - max(s.r, s.b));
      float n = snN(p / 9.0) * 0.6 + snN(p / 2.3) * 0.4;
      if (W) { // winter: alles wat niet verhard is wit (velden, tuinen, bermen), verhard = natte weg met smeltrand, water = ijs
        if (wat > 0.5) return mix(vec3(0.62, 0.72, 0.80), vec3(0.85, 0.9, 0.95), smoothstep(0.55, 0.75, snN(p / 4.0))) * (0.92 + 0.08 * n);
        float paved = 1.0 - smoothstep(0.05, 0.12, sat);
        vec3 sn = SN_COL * (0.97 + 0.08 * n);
        return mix(mix(c, sn, 0.93), mix(c * 0.8, sn, smoothstep(0.62, 0.8, n) * 0.6), paved);
      }
      // herfst: bosgrond bladerdek (oranjebruin, vlekkerig), gras geler met verwaaide blaadjes
      if (wat > 0.5) return c;
      float bos = g * (1.0 - smoothstep(0.62, 0.72, s.g)); // donkergroen = bos/struik
      vec3 lit = mix(vec3(0.36, 0.13, 0.03), vec3(0.62, 0.33, 0.05), n);
      c = mix(c, c * vec3(1.25, 1.0, 0.5), g * 0.6);
      c = mix(c, lit, bos * 0.8);
      float sp = step(0.82, snHash(vec3(floor(p / 0.9), 4.2))) * g * (1.0 - bos);
      return mix(c, mix(vec3(0.7, 0.3, 0.04), vec3(0.75, 0.55, 0.08), snHash(vec3(floor(p / 0.9), 8.1))), sp * 0.7);
    }`;
  H.seasonize = (s, kind) => {
    s.uniforms.uSeason = U.uSeason;
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + SEASON_GLSL);
    if (!kind) return;
    // vlaknormaal uit vViewPosition (panden hebben geen normal-attribuut) → wereld-omhoog, ook ortho; snWP = wereldpositie
    s.fragmentShader = s.fragmentShader.replace('#include <alphamap_fragment>', `{ mat3 snR = transpose(mat3(viewMatrix)); snWP = cameraPosition - snR * vViewPosition;
      float snUp = abs((snR * normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)))).y);
      diffuseColor.rgb = ${kind === 'roof' ? 'seasonRoof' : 'seasonLeaf'}(diffuseColor.rgb, snUp); }\n#include <alphamap_fragment>`);
  };
  const SUN_DIR = new THREE.Vector3(-0.55, 0.62, 0.35); H.SUN_DIR = SUN_DIR; // ±44° (schaduwen weer leesbaar; anime-1 had -0.5, 0.86, 0.32 = ±55°, daarvoor -0.55, 0.75, 0.35) — vaste zonrichting (× 3000 = zonpositie t.o.v. het doel)
  const BAKE_GLSL = `
  uniform sampler2D uBk, uBkI; uniform vec4 uBkR; uniform vec2 uBkN; uniform float uBaked, uBkAO; varying vec3 vBkW;
  vec4 bkIdx(ivec2 c) { // index-texel van vak c (rg = plek in de atlas, b = gebakken, a = infaden)
    if (c.x < 0 || c.y < 0 || c.x >= int(uBkN.x) || c.y >= int(uBkN.y)) return vec4(0.0);
    return texelFetch(uBkI, c, 0);
  }
  // infaden live schaduwkaart voor het vak onder p (zelfde a); geen atlas (geen WebGL2 / niet iso) = 1
  float bkFade(vec3 p) {
    if (uBkN.x < 0.5) return 1.0;
    ivec2 c = ivec2(floor(vec2(p.x - uBkR.x, -p.z - uBkR.y) / 1000.0));
    if (c.x < 0 || c.y < 0 || c.x >= int(uBkN.x) || c.y >= int(uBkN.y)) return 1.0;
    return texelFetch(uBkI, c, 0).a;
  }
  // gebakken licht op p → x = zon zichtbaar, y = contactschaduw (1 = open), w = 1 als het vak gebakken is.
  // Atlas (iso/bake.js) per texel: r = AO onder · g = AO boven · b = zon onder · a = zon boven, al opgelost voor 'bovenste' oppervlak
  // (daken, kronen, bruggen: hi) en 'onderste' (grond, straatmeubilair; ook naast een muur). Eén lineair gefilterde lezing, binnen de
  // vakplek geklemd (geen bloeden naar het buurvak in de atlas). Vroeger 4 texels + hoogtes vergelijken + ring = ±8 ms GPU per beeld.
  vec4 bake(vec3 p, bool hi) {
    float P = uBkR.z;
    vec2 g = vec2(p.x - uBkR.x, -p.z - uBkR.y) * (P / 1000.0);
    ivec2 c = ivec2(floor(g / P));
    vec4 s = bkIdx(c);
    if (s.b < 0.5) return vec4(1.0, 1.0, 0.0, 0.0);
    vec2 l = clamp(g - vec2(c) * P, 0.5, P - 0.5);
    vec4 t = texture2D(uBk, (floor(s.rg * 255.0 + 0.5) * P + l) / vec2(textureSize(uBk, 0)));
    vec2 v = mix(vec2(1.0), hi ? t.ag : t.br, s.a); // s.a = infaden (vers gebakken vak komt zacht op)
    return vec4(v, 0.0, 1.0);
  }`;
  // kind: 'wall' (alleen contactschaduw onderaan, uit de eigen voet BK_FOOT; zonder voet niets), 'surf' (zon + contactschaduw, bovenste oppervlak),
  // 'low' (idem, onderste: straatmeubilair, verkeer, boerderij), 'terr' (idem, terrein)
  function addBake(s, kind) {
    Object.assign(s.uniforms, { uBk: U.uBk, uBkI: U.uBkI, uBkR: U.uBkR, uBkN: U.uBkN, uBaked: U.uBaked, uBkAO: U.uBkAO, uIso: U.uIso });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vBkW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 bw = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
      bw = instanceMatrix * bw;
      #endif
      vBkW = (modelMatrix * bw).xyz; }`);
    let L = THREE.ShaderChunk.lights_fragment_begin;
    const a = L.indexOf('getShadow( directionalShadowMap[ i ]'), b = L.indexOf('RE_Direct( directLight', a);
    // live schaduw mengen met ongeschaduwd naar bkLF (infaden per vak); variabelen buiten de lus (unroll zet geen accolades per keer)
    // bkC0 vóór het #if USE_SHADOWMAP-blok (anders ongezet zonder schaduwkaart)
    const gi = 'getDirectionalLightInfo( directionalLight, directLight );', ls = L.indexOf(gi) + gi.length;
    if (a > 0 && b > a && ls > gi.length && ls < a) L = L.slice(0, ls) + '\n\t\tbkC0 = directLight.color;' + L.slice(ls, b) + 'directLight.color = mix(bkC0, directLight.color, bkLF) * bkSun;\n\t\t' + L.slice(b);
    L = L.replace('directLight.color *= ( directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]', 'directLight.color *= ( uBaked < 0.5 && uIso < 0.5 && directLight.visible && receiveShadow ) ? getShadow( directionalShadowMap[ i ]');
    const wall = kind === 'wall';
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n#define HAS_BKW' + BAKE_GLSL) // uIso declareren addCel/terrMat zelf; HAS_BKW = wereldpositie vBkW (lampL)
      .replace('#include <lights_fragment_begin>', `vec4 bkV = (uIso > 0.5 && (uBaked > 0.5 || uBkAO > 0.5) && ${wall ? 'false' : 'true'}) ? bake(vBkW, ${kind === 'surf' ? 'true' : 'false'}) : vec4(1.0, 1.0, 0.0, 0.0);
      float bkSun = uBaked > 0.5 ? bkV.x : 1.0;
      float bkLF = uIso > 0.5 && uBaked < 0.5 ? bkFade(vBkW) : 1.0; vec3 bkC0;
      ` + L)
      .replace('#include <opaque_fragment>', `if (uBkAO > 0.5 && uIso > 0.5) outgoingLight *= ${wall ? `
      #ifdef BK_FOOT
      mix(0.86, 1.0, smoothstep(0.0, 1.4, vBkW.y - BK_FOOT))
      #else
      1.0
      #endif
      ` : 'bkV.y'};
      #include <opaque_fragment>`);
  }
  // ---------- Andere gebouwen dimmen (vager, platter) ----------
  let dim = false;
  try { dim = localStorage.getItem('h3d.dim') === '1'; } catch {}
  function applyDim() {
    MAT.wall.color.set(dim ? '#f7f6f3' : '#eeeae4'); MAT.roof.color.set(dim ? '#e6e3de' : '#bdb5ab');
    const k = dim ? 1 - night : 0; // 's avonds geen eigen licht op gewone panden
    MAT.wall.emissive.setScalar(0.0703 * k); MAT.roof.emissive.setScalar(0.0437 * k); // = #4a4a4a / #3a3a3a (lineair)
    U.uDim.value = dim ? 1 : 0;
    redraw();
  }
  let night = 0, nightGoal = 0; // 0 = dag, 1 = nacht (zie "Licht")
  applyDim();
  H.setDim = on => { dim = !!on; try { localStorage.setItem('h3d.dim', dim ? '1' : '0'); } catch {} applyDim(); };
  H.getDim = () => dim;

  // ---------- Licht: dag / avond / nu (volgt de klok), met verlichte ramen en gloeiende plekken ----------
  // iso-licht (design/17_licht.html): vloeiend zonlicht + hemel/grond-omgevingslicht, eigen zachte schaduw (PCSS: scherp aan de voet, zacht verder weg),
  // glans (gGloss: zink, hallen, bitumen, plassen) en glas (gGlass: ramen/zonnepanelen spiegelen de lucht). Materialen zetten de g-tags in hun kleurcode.
  // ---------- lucht bij rijden (design/21 § 1): koepel op kijkrichting in de nabewerking, i.p.v. verloop over het scherm ----------
  // uSkyS 0 huidig · 1 A helder (zon + gloed + nevel; 's nachts sterren, maan op uL, stadsgloed) · 2 B + zachte wolken · 3 C anime-wolken (harde rand, 2 tinten)
  // Alleen tijdens rijden (uPd) en met MRT (lucht komt dan pas in de nabewerking); mist mengt naar dezelfde koepel.
  const SKY_DOME = `uniform float uSkyS, uSkyT, uSkN; uniform mat3 uCamR; uniform vec2 uTanF; uniform vec3 uSkL, uSkH, uSkZ, uSkSun;
  float sH(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float sN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(sH(i), sH(i + vec2(1.0, 0.0)), f.x), mix(sH(i + vec2(0.0, 1.0)), sH(i + vec2(1.0, 1.0)), f.x), f.y); }
  float sF(vec2 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * sN(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p; a *= 0.5; } return s; }
  const vec3 SKB_H = vec3(0.60, 0.76, 0.95), SKB_Z = vec3(0.16, 0.40, 0.84); // blauwe hemel bij rijden: horizon / zenit
  vec3 dome(vec3 d) {
    float y = d.y, day = 1.0 - smoothstep(0.55, 0.85, uSkN), ns = smoothstep(0.6, 0.95, uSkN), an = step(2.5, uSkyS);
    vec3 L = normalize(uSkL), hor = mix(uSkH, SKB_H, 0.55 * day), zen = mix(uSkZ, SKB_Z, 0.75 * day); // overdag veel blauwer (iso-tinten zijn grijs/beige)
    float t = clamp(y / 0.75, 0.0, 1.0), sd = dot(d, L);
    vec3 col = y >= 0.0 ? mix(hor, zen, pow(t, mix(0.6, 0.42, an))) : hor * mix(1.0, 0.72, smoothstep(0.0, -0.3, y));
    // zon: brede gloed + schijf; nevel langs de horizon (aan de zonkant warmer)
    col += uSkSun * (0.16 * pow(max(sd, 0.0), 6.0) + 0.45 * pow(max(sd, 0.0), 90.0)) * day;
    col = mix(col, mix(hor, uSkSun, 0.3 * max(sd, 0.0)) * 1.04, exp(-max(y, 0.0) * 14.0) * 0.45 * day);
    col = mix(col, uSkSun * 2.0 + 0.35, smoothstep(0.99955, 0.99975 - an * 0.0001, sd) * day);
    col += uSkSun * smoothstep(0.003, 0.0, abs(sd - 0.9968)) * 0.18 * an * day; // anime: ring om de zon
    if (ns > 0.0) {
      vec3 q = d * 260.0, ci = floor(q); float h = fract(sin(dot(ci, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
      col += vec3(0.85, 0.9, 1.0) * step(0.9965, h) * (0.35 + 0.9 * fract(h * 91.7)) * smoothstep(0.38, 0.05, length(fract(q) - 0.5)) * smoothstep(0.03, 0.3, y) * ns;
      col += vec3(0.5, 0.6, 0.85) * (pow(max(sd, 0.0), 400.0) * 0.4 + pow(max(sd, 0.0), 14.0) * 0.05) * ns;          // maanhalo (uL = maan 's nachts)
      col = mix(col, vec3(0.93, 0.93, 0.86) * (0.8 + 0.2 * sN(d.xz * 1400.0)), smoothstep(0.99935, 0.99955, sd) * ns);
      col += vec3(0.55, 0.3, 0.14) * exp(-max(y, -0.05) * 7.0) * 0.3 * ns;                                            // stadsgloed
    }
    if (uSkyS > 1.5 && y > 0.0) { // wolken op een vlak boven de camera, drijven langzaam
      vec2 p = d.xz / (y + 0.12) * mix(1.4, 0.9, an) + vec2(uSkyT * 0.012, uSkyT * 0.004);
      float c = sF(p), c2 = sF(p + L.xz * 0.12);
      vec3 lit = mix(vec3(1.0), uSkSun, 0.35) * (day + ns * 0.12) + vec3(0.6, 0.35, 0.2) * ns * 0.22, shd = mix(zen, hor, 0.5) * mix(0.78, 0.4, ns);
      float den, lt;
      if (an > 0.5) { den = smoothstep(0.55, 0.565, c); lt = step(0.5, 0.55 + (c - c2) * 5.0); shd = mix(shd, vec3(0.7, 0.68, 0.92) * (day + 0.15), 0.45); }
      else { den = smoothstep(0.48, 0.78, c) * 0.92; lt = clamp(0.55 + (c - c2) * 4.0, 0.0, 1.0); }
      col = mix(col, mix(shd, lit, lt), den * smoothstep(0.0, 0.12, y));
    }
    return col;
  }
  vec3 skyC(vec2 uv) {
    if (uPd < 0.5) return texture2D(tSky, uv).rgb;
    if (uSkyS < 0.5) { float dy = 1.0 - smoothstep(0.55, 0.85, uSkN); return mix(texture2D(tSky, uv).rgb, mix(SKB_H, SKB_Z, smoothstep(0.35, 1.0, uv.y)), 0.6 * dy); } // huidig, ook blauwer
    vec2 v = uv * 2.0 - 1.0; return dome(normalize(uCamR * vec3(v.x * uTanF.x, v.y * uTanF.y, -1.0)));
  }`;
  const SKY_STYLES = ['0', 'a', 'b', 'c'];
  try { const q = QS.get('sky'), st = localStorage.getItem('h3d.sky'), v = SKY_STYLES.includes(q) ? q : SKY_STYLES.includes(st) ? st : '0'; U.uSkyS.value = SKY_STYLES.indexOf(v); } catch {}
  H.skyStyle = () => SKY_STYLES[U.uSkyS.value];
  H.setSky = (v, keep) => { if (SKY_STYLES.includes(v)) U.uSkyS.value = SKY_STYLES.indexOf(v); if (!keep) try { localStorage.setItem('h3d.sky', v); } catch {} redraw(); emit('skystyle', v); };
  const LIT_PARS = `
  uniform float uIso, uLvl, uSoft, uGloss, uGlass, uMat, uPerM, uDR, uShT, uShO, uShOP, uShOD; uniform mat4 uShX; uniform sampler2D tShOld; uniform vec3 uShC, uL, uSunC, uSkyC, uGndC, uHor, uZen;
  float gGlass = 0.0, gGloss = 0.0, gWinR = 0.5;
  vec3 skyR(vec3 r) { return r.y >= 0.0 ? mix(uHor, uZen, smoothstep(0.0, 0.7, r.y)) : mix(uHor * 0.8, uGndC * 1.4, smoothstep(0.0, -0.35, r.y)); }
  // avondlicht (design/21, iso/nacht.js): lichtkaart in wereld-xz rond de camera. Grond krijgt de poel, gevels alleen de kant die naar de lamp kijkt
  // (richting = helling van de kaart), boven de lamp (tLmpH) niets.
  uniform sampler2D tLmp, tLmpH; uniform vec4 uLmpR; uniform float uLmpK, uLmN;
  vec3 lampL(vec3 w, vec3 N) {
    vec3 o = vec3(0.0);
    vec2 uv = (w.xz - uLmpR.xy) * uLmpR.z;
    if (uLmpK > 0.0 && uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) {
      vec3 L = texture2D(tLmp, uv).rgb;
      if (L.r + L.g + L.b > 0.002) {
        float top = texture2D(tLmpH, uv).r * 127.5 + uLmpR.w, hv = smoothstep(top + 1.5, top - 2.5, w.y);
        float e = uLmpR.z * 2.5; vec3 lw = vec3(0.3, 0.5, 0.2);
        vec2 g = vec2(dot(texture2D(tLmp, uv + vec2(e, 0.0)).rgb - texture2D(tLmp, uv - vec2(e, 0.0)).rgb, lw), dot(texture2D(tLmp, uv + vec2(0.0, e)).rgb - texture2D(tLmp, uv - vec2(0.0, e)).rgb, lw));
        float up = smoothstep(0.35, 0.8, N.y), face = clamp(dot(N.xz, g / (length(g) + 0.004)) * 0.9 + 0.25, 0.0, 1.0);
        o = L * hv * mix(face * 0.85, 1.0, up) * uLmpK;
      }
    }
    return o * uLmN;
  }
  // SH-PARS (vanaf hier na shadowmap_pars_fragment)
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
  float shPC(sampler2D sm, vec3 c, float pm, float dr) { // zacht filter; zelfde voor nieuwe én vorige kaart (anders sprong de schaduw bij het wisselen naar hoekig, 0.9.2-test3)
    if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z >= 1.0) return 1.0;
    float rot = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sr = 4.0 * pm, bs = 0.0, bn = 0.0;
${QS.has('noshfast') ? `
    for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996 + rot, r = sqrt((float(i) + 0.5) / 8.0);
      float d = unpackRGBAToDepth(texture2D(sm, c.xy + vec2(cos(a), sin(a)) * r * sr));
      if (d < c.z) { bs += d; bn += 1.0; } }
    if (bn < 0.5) return 1.0;
    float pr = clamp((c.z - bs / bn) * dr * uSoft, 0.3, 6.0) * pm, s = 0.0;
    for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996 + rot, r = sqrt((float(i) + 0.5) / 12.0);
      s += step(c.z, unpackRGBAToDepth(texture2D(sm, c.xy + vec2(cos(a), sin(a)) * r * pr))); }
    s /= 12.0;` : `
    // perf (?noshfast = oud): zelfde gouden-hoek-spiraal, maar richting per lezing doordraaien met een vaste matrix (2 i.p.v. 40 sin/cos per pixel);
    // alle 8 zoeklezingen in de schaduw én halfschaduw-straal ≤ zoekstraal → vol in de schaduw, de 12 PCF-lezingen overslaan
    const mat2 GA = mat2(-0.73736888, 0.67549029, -0.67549029, -0.73736888); vec2 d0 = vec2(cos(rot), sin(rot)), dv = d0;
    for (int i = 0; i < 8; i++) { float r = sqrt((float(i) + 0.5) / 8.0);
      float d = unpackRGBAToDepth(texture2D(sm, c.xy + dv * (r * sr))); dv = GA * dv;
      if (d < c.z) { bs += d; bn += 1.0; } }
    if (bn < 0.5) return 1.0;
    float pr = clamp((c.z - bs / bn) * dr * uSoft, 0.3, 6.0) * pm, s = 0.0;
    if (bn < 7.5 || pr > sr) { dv = d0;
      for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + 0.5) / 12.0);
        s += step(c.z, unpackRGBAToDepth(texture2D(sm, c.xy + dv * (r * pr)))); dv = GA * dv; }
      s /= 12.0; }`}
    return s;
  }
  float shOld(vec3 o) { return shPC(tShOld, o, uShOP, uShOD); } // vorige schaduwkaart (alleen tijdens het kruisvervagen)
  float shNew(vec3 c) { return shPC(directionalShadowMap[0], c, uPerM, uDR); }
  #endif
  float softSh() {
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    if (!receiveShadow) return 1.0;
    vec4 sc = vDirectionalShadowCoord[0]; vec3 c = sc.xyz / sc.w; c.z += directionalLightShadows[0].shadowBias;
    float s = shNew(c);
    vec4 o = uShX * vec4(sc.xyz / sc.w, 1.0); // lag dit punt al in het vorige schaduwkader? dan vol, anders infaden
    float was = step(0.0, o.x) * step(o.x, 1.0) * step(0.0, o.y) * step(o.y, 1.0);
    if (uShO < 1.0 && was > 0.5) s = mix(shOld(vec3(o.xy, o.z + directionalLightShadows[0].shadowBias)), s, uShO); // vorige → nieuwe kaart
    return mix(1.0, s, max(was, uShT));
  #else
    return 1.0;
  #endif
  }`;
  // sh = GLSL-uitdrukking voor zon zichtbaar (0–1)
  const LIT_MAIN = sh => `if (uIso > 0.5) {
        vec3 N = normalize((vec4(normal, 0.0) * viewMatrix).xyz), V = normalize((vec4(0.0, 0.0, 1.0, 0.0) * viewMatrix).xyz);
        vec3 alb = diffuseColor.rgb; ${sh.startsWith('float sh') ? sh : 'float sh = ' + sh + ';'}
        float D = pow(max(dot(N, uL), 0.0), 0.85) * sh;
        vec3 amb = mix(uGndC, uSkyC, N.y * 0.5 + 0.5), col = alb * (amb + uSunC * D);
        float fr = 0.04 + 0.96 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0), gl = clamp(gGlass * uGlass, 0.0, 1.0);
        if (gl > 0.0) { // glas: lucht spiegelen (omhoog geklapt, in iso anders de straat) + zonglinster, per ruit iets scheef
          vec3 Nj = normalize(N + (vec3(gWinR, 0.0, fract(gWinR * 7.31)) - 0.5) * 0.35), Rj = reflect(-V, Nj); Rj.y = abs(Rj.y) * 0.8 + 0.1; Rj = normalize(Rj);
          col = mix(col, alb * 0.3 * (amb + uSunC * D) + skyR(Rj) * (0.3 + 0.6 * fr) + uSunC * pow(max(dot(Rj, uL), 0.0), 48.0) * sh * 4.0, gl); }
        float gs = gGloss * uGloss;
        if (gs > 0.0) { vec3 Hh = normalize(uL + V);
          col += uSunC * pow(max(dot(N, Hh), 0.0), 24.0) * sh * 0.35 * gs;
          col = mix(col, skyR(reflect(-V, N)), clamp(fr * 0.7 * gs, 0.0, 0.6)); }
        #ifdef HAS_BKW
        if (uLmN > 0.0) col += alb * lampL(vBkW, N);
        #endif
        outgoingLight = col + totalEmissiveRadiance;
      }
      #include <opaque_fragment>`;
  // gebakken ↔ live als echte tak (?: kan door de driver platgeslagen worden → softSh' 20 lezingen ook bij gebakken zon)
  // B3 (v0.16, verzoek B; ?no16b3 = oud): Strakke lijn = één harde schaduwrand (gebakken zon wordt lineair over 2 m-texels gelezen, softSh is zacht)
  const B3SH = !QS.has('no16b3') ? ' if (uCl > 0.5) sh = smoothstep(0.42, 0.58, sh);' : '';
  const BK_SH = b => `float sh; if (uBaked > 0.5) sh = ${b}; else sh = mix(1.0, softSh(), bkLF);${B3SH}`;
  function addLit(s, sh) {
    for (const k of ['uIso', 'uLvl', 'uShC', 'uL', 'uSunC', 'uSkyC', 'uGndC', 'uHor', 'uZen', 'uSoft', 'uGloss', 'uGlass', 'uMat', 'uPerM', 'uDR', 'uShX', 'uShT', 'tShOld', 'uShO', 'uShOP', 'uShOD', 'tLmp', 'tLmpH', 'uLmpR', 'uLmpK']) s.uniforms[k] = U[k];
    s.uniforms.uCl = U.uCl; s.uniforms.uLmN = U.uNight; // eigen naam: veel materialen declareren uNight zelf
    const i = LIT_PARS.indexOf('// SH-PARS');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + LIT_PARS.slice(0, i))
      .replace('#include <shadowmap_pars_fragment>', '#include <shadowmap_pars_fragment>\n' + LIT_PARS.slice(i))
      .replace('#include <opaque_fragment>', LIT_MAIN(sh));
  }
  function addCel(s, key = '') {
    const sky = key.startsWith('sky-'), wall = /wall/.test(key);
    // live schaduw infaden per vak (bkLF); ver uitgezoomd gebakken zon (bkSun, niet op muren); ballon/vogels: geen grondschaduw/bake
    addLit(s, sky ? 'softSh()' : BK_SH(wall ? '1.0' : 'bkSun'));
    if (!sky) addBake(s, wall ? 'wall' : /^(prop|traffic|farm)/.test(key) ? 'low' : 'surf');
  }
  const celify = (m, key) => { const prev = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { prev.call(m, s, r); addCel(s, key || ''); }; if (key) m.customProgramCacheKey = () => key + (PATCH[key] ? pkey(key) : ''); return m; };
  H.celify = celify; // eigen materialen in iso/*.js dezelfde cel-look geven (key = unieke naam)
  // ---------- Aanhaakpunten voor iso/*.js: shader-stukjes aanrijgen ----------
  // H.patchTerrain/patchWall/patchRoof(naam, (shader, materiaal) => …): draait na de eigen aanpassingen en vóór de cel-shading.
  // Laat de #include-regels die je vervangt staan (andere stukjes haken er ook op in). Zelfde naam opnieuw = vervangen.
  // Wall/roof = alleen de gewone panden (niet de opgelichte plekken).
  const PATCH = { terrain: [], wall: [], roof: [] };
  const pkey = k => PATCH[k].map(p => p.name).join(',');
  const runPatch = (k, s, m) => { for (const p of PATCH[k]) p.fn(s, m); };
  function addPatch(k, name, fn) {
    PATCH[k] = PATCH[k].filter(p => p.name !== name).concat({ name, fn });
    const mats = k === 'terrain' ? [ground?.material, ...[...H.chunks.values()].map(c => c.terrain.material)] : [MAT[k]];
    for (const m of mats) if (m) m.needsUpdate = true;
    redraw();
  }
  H.patchTerrain = (name, fn) => addPatch('terrain', name, fn);
  H.patchWall = (name, fn) => addPatch('wall', name, fn);
  H.patchRoof = (name, fn) => addPatch('roof', name, fn);
  // kleur per pand (aSeed) i.p.v. neutraal grijs, in alle modussen; dimmen = grotendeels ontkleuren
  // daken = "Mijnstreek" (design/10_wegen.html optie 4·2): schuin = antraciet / rode / oranje / bruine pannen met pannenrijen (0,42 m),
  // plat = donker bitumen of licht grind. Kleur per pand uit aSeed; rijen vervagen ver weg tot hun gemiddelde (geen moiré). Stad-onafhankelijk.
  const ROOF_MIJN = `
        vec3 dn = normalize(cross(dFdx(vRW), dFdy(vRW))); if (dn.y < 0.0) dn = -dn;
        float h1 = fract(vS * 13.7), rw = vRW.y / 0.42, fw = fwidth(rw);
        float rows = mix(1.0 - smoothstep(0.0, fw * 1.5 + 0.04, fract(rw)), 0.08, smoothstep(0.3, 0.8, fw)); if (uCl > 0.5) rows = 0.0;
        vec3 T[4]; T[0] = vec3(0.25, 0.26, 0.28); T[1] = vec3(0.62, 0.25, 0.17); T[2] = vec3(0.74, 0.39, 0.22); T[3] = vec3(0.36, 0.23, 0.18);
        p = dn.y > 0.97 ? (h1 < 0.6 ? vec3(0.30, 0.30, 0.31) : vec3(0.55, 0.53, 0.49)) : T[int(h1 * 3.999)] * (1.0 - 0.25 * rows);`;
  // anime (uAnime 1, design/15_anime.html kleur C "Mix op bouwjaar"): schuin dak = oud rood (<1940) / oranje (<1975) / antraciet (nieuwer),
  // plat = donker grind/bitumen (nooit gelijk aan de gevel), hal (> 2500 m²) middengrijs geribbeld; gevel baksteen (< 1965) of na 1965 35% moderne baksteen, rest zacht gekleurd pleister (geen wit), met raamrijen overdag
  // (zelfde raster als de avondramen in MAT.wall). Zonder bouwjaar: 1930 + zaad × 70.
  const lin = h => { const c = new THREE.Color(h); return `vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)})`; };
  const glPick = (list, x) => list.map((h, k) => `${k ? 'else ' : ''}${k < list.length - 1 ? `if (${x} < ${((k + 1) / list.length).toFixed(3)}) ` : ''}p = ${lin(h)};`).join(' ');
  const W_BRICK = ['#c4836a', '#b5745c', '#d59c7e', '#ead8c2', '#e4cfae', '#c99a7c'], W_PALE = ['#e9d9b8', '#dcc79a', '#e3b99a', '#c9d1b4', '#bfcbd3', '#e6dccb', '#d8bfa0'];
  const W_MOD = ['#c9a86e', '#a7826a', '#8f6f6a', '#b99a7a']; // jaren 70/80-baksteen: geelbruin, paarsbruin
  const R_OLD = ['#a8463a', '#b5503d', '#93412f'], R_MID = ['#d06a3e', '#de7c48', '#c75f38'], R_NEW = ['#454952', '#5a616c', '#6f7378'];
  const ANIME_YR = 'float yr = vI.x > 1000.0 ? vI.x : 1930.0 + vS * 70.0;';
  // bedrijfspanden (design/16_bedrijfspanden.html keuze A·A·D): hal = plat (> 60% dak plat) + > 2500 m² + < 16 m.
  // Dak hal: licht geribbeld + lichtstraten/zonnepanelen (iso/daken.js), Mijnstreek-dakrand; gevel hal: sandwichpanelen; overige platte daken: per pand bitumen-banen / grind + installaties / grind met plassen (sedum weg: gebruiker wil geen gras op daken).
  const MIJN = ['#6b4a36', '#a8432e', '#c8963a', '#5f6b3a', '#4a5f72', '#7a4e5e', '#2f5f6b', '#b5713a'];
  const pickV = (v, list, x) => glPick(list, x).replace(/p = /g, v + ' = ');
  const BIZ_COMMON = `varying vec2 vBz;
float bzH(vec2 q) { return fract(sin(dot(q, vec2(127.1, 311.7))) * 43758.5453); }
float bzN(vec2 q) { vec2 i = floor(q), f = fract(q); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(bzH(i), bzH(i + vec2(1, 0)), f.x), mix(bzH(i + vec2(0, 1)), bzH(i + vec2(1, 1)), f.x), f.y); }
vec2 bzLoc(vec3 w) { vec2 d = vec2(cos(vBz.x), sin(vBz.x)); return vec2(dot(w.xz, d), dot(w.xz, vec2(-d.y, d.x))); }
bool bzHal(vec4 i, float ht) { return vBz.y > 0.6 && i.y > 2500.0 && ht < 16.0; }
vec3 bzAcc(float s) { vec3 ac; ${pickV('ac', MIJN, 'fract(s * 5.7)')} return ac; }`;
  const GRIND = (a, b, k) => `{ float gf = smoothstep(0.35, 1.0, fwidth(vRW.x * ${k}));
            p = mix(${lin(a)}, ${lin(b)}, mix(bzH(floor(vRW.xz * ${k})), 0.5, gf)) * (0.9 + 0.12 * bzN(vRW.xz * 0.15)); }`;
  const PLAT_D = `{ vec2 L = bzLoc(vRW); float mk = fract(vS * 3.1), lf = smoothstep(0.25, 0.6, fwidth(L.y));
            if (mk < 0.34) { p = ${lin('#4c4b49')} * (0.9 + 0.14 * bzH(vec2(floor(L.y), vS * 9.0))); p *= 1.0 - 0.3 * mix(step(fract(L.y), 0.06), 0.06, lf); gGloss = 0.2; }
            else if (mk < 0.67) { ${GRIND('#aaa498', '#c6c0b3', '5.0')} }
            else { ${GRIND('#a6a196', '#c2bcaf', '3.0')} float pl = smoothstep(0.7, 0.74, bzN(vRW.xz * 0.12 + vS * 40.0)); p = mix(p, ${lin('#8ea3b3')}, pl); gGloss = 1.5 * pl; } }`;
  const HAL_A = `{ vec2 L = bzLoc(vRW); p = ${lin('#cfccc4')} * mix(0.95 + 0.05 * step(0.5, fract(L.y)), 0.975, smoothstep(0.25, 0.6, fwidth(L.y))); gGloss = 0.35; }`;
  const PANEL = `{ vec3 gc; ${pickV('gc', ['#3e4247', '#d9dad6', '#4f6f8f', '#5f7a5a', '#b9bcbd'], 'fract(vS * 4.3)')}
            float rf = smoothstep(0.25, 0.6, fwidth(u));
            p = gc * mix(0.88 + 0.12 * step(0.5, fract(u)), 0.94, rf); p *= 1.0 - 0.07 * mix(step(fract(hb / 1.2), 0.04), 0.04, rf);
            p = mix(p, bzAcc(vS), step(ht, 0.7)); gGloss = 0.25; }`;
  const ANIME_ROOF = `if (uAnime > 0.5) { ${ANIME_YR}
          if (dn.y > 0.97) {
            if (bzHal(vI, vHt)) ${HAL_A}
            else ${PLAT_D}
          } else {
            if (yr < 1940.0) { ${glPick(R_OLD, 'h1')} } else if (yr < 1975.0) { ${glPick(R_MID, 'h1')} } else { ${glPick(R_NEW, 'h1')} gGloss = 0.6; }
            p *= 1.0 - 0.12 * rows;
          } }`;
  const ANIME_WALL = `if (uAnime > 0.5) { ${ANIME_YR}
          vec3 wn = normalize(cross(dFdx(vRW), dFdy(vRW)));
          float u = abs(wn.x) > abs(wn.z) ? vRW.z : vRW.x, fy = (vRW.y - 1.0) / 3.1, hb = vRW.y - vI.z, ht = vI.z + vHt - vRW.y;
          if (yr < 1965.0) { ${glPick(W_BRICK, 'vS')}
            if (uMat > 0.5 && uCl < 0.5) { float bf = 1.0 - smoothstep(0.25, 0.6, fwidth(vRW.y / 0.3)); // baksteen: korrel per steen + voeg, alleen dichtbij (B)
              p *= mix(1.0, 0.9 + 0.16 * bzH(floor(vec2(u / 0.9 + floor(vRW.y / 0.3) * 0.5, vRW.y / 0.3))), bf) * (0.94 + 0.1 * bzN(vec2(u, vRW.y) * 0.5));
              p = mix(p, ${lin('#cbbfae')}, step(fract(vRW.y / 0.3), 0.15) * 0.6 * bf); } }
          else if (fract(vS * 5.3) < 0.35) { ${glPick(W_MOD, 'fract(vS * 3.7)')} } else { ${glPick(W_PALE, 'vS')} }
          if (bzHal(vI, vHt)) ${PANEL} else if (uGev < 0.5) {
          vec2 f = vec2(fract(u / 3.2), fract(fy));
          float inW = step(0.8, hb) * step(1.1, ht) * step(4.0, vHt);
          float gl = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.8);
          float far = smoothstep(0.25, 0.6, fwidth(u / 3.2));
          p = mix(p, ${lin('#6f8299')}, inW * mix(gl, 0.25, far) * 0.85);
          gGlass = inW * mix(gl, 0.25, far) * (1.0 - 0.5 * far); gWinR = bzH(vec2(floor(u / 3.2), floor(fy)) + floor(vRW.xz / 40.0));
          if (uMat > 0.5) p *= 1.0 - 0.18 * inW * step(0.8, f.y) * step(f.y, 0.86) * step(0.22, f.x) * step(f.x, 0.78); // latei boven het raam
          p *= 1.0 - 0.16 * step(ht, 0.35) * step(4.0, vHt); // schaduwrand onder de dakgoot
          if (vBz.y > 0.6 && fract(vS * 3.1) < 0.34) p = mix(p, ${lin('#cdd1d4')}, step(ht, 0.35)); // bitumen-dak: aluminium dakrand
        } }`;
  // ---------- gevelstijlen (design/20_stijl.html): uGev 1 A maquette · 2 B echte gevels · 3 D schilderij; uDak = C dakrand ----------
  // gWin = glasmasker van de dagramen (≥ 0 = stijl actief) → avondramen in MAT.wall gebruiken hetzelfde raster (gWinR = toeval per raam).
  const GEV_COMMON = `uniform float uGev, uDak; uniform vec4 uWonA; float gWin = -1.0;
float gBox(vec2 f, vec4 r) { return step(r.x, f.x) * step(f.x, r.y) * step(r.z, f.y) * step(f.y, r.w); }
vec3 gSat(vec3 c, float k) { return max(mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, k), 0.0); }`;
  const GEV_WALL = `if (uAnime > 0.5 && !bzHal(vI, vHt)) {
          vec3 wn = normalize(cross(dFdx(vRW), dFdy(vRW)));
          float u = abs(wn.x) > abs(wn.z) ? vRW.z : vRW.x, hb = vRW.y - vI.z, ht = vI.z + vHt - vRW.y, yr = vI.x > 1000.0 ? vI.x : 1930.0 + vS * 70.0;
          float inW = step(4.0, vHt) * step(1.0, ht) * step(0.3, hb);
          if (uGev > 0.5 && uGev < 1.5) { // A maquette: gebroken wit, ramen als ondiepe inkeping met lichte vensterbank
            p = mix(${lin('#efebe4')}, ${lin('#e6e4df')}, fract(vS * 9.17)) * (0.98 + 0.03 * fract(vS * 3.3));
            float cu = u / 2.8, fy = hb / 3.0; vec2 f = vec2(fract(cu), fract(fy)); float far = smoothstep(0.25, 0.6, fwidth(cu));
            float w = gBox(f, vec4(0.3, 0.7, 0.3, 0.8)) * inW, sill = gBox(f, vec4(0.27, 0.73, 0.25, 0.3)) * inW;
            p *= mix(1.0 - 0.13 * w + 0.05 * sill, 1.0 - 0.04 * inW, far);
            p *= 1.0 - 0.1 * step(ht, 0.3) * step(4.0, vHt);
            gWin = w; gWinR = bzH(vec2(floor(cu), floor(fy)) + floor(vRW.xz / 40.0)); gGlass = 0.0; gGloss = 0.0;
          } else if (uGev > 1.5 && uGev < 2.5) { // B echte gevels: raam/kozijn/deur per bouwjaar
            bool old = yr < 1940.0, mid = yr >= 1940.0 && yr < 1975.0, strip = mid && vHt > 9.0;
            float cw = old ? 2.6 : strip ? 1.5 : mid ? 2.4 : 3.0, fh = old ? 3.0 : 2.8;
            float cu = u / cw, fy = hb / fh; vec2 f = vec2(fract(cu), fract(fy)), id = vec2(floor(cu), floor(fy));
            float far = smoothstep(0.25, 0.6, fwidth(cu)), rnd = bzH(id + floor(vRW.xz / 40.0) + vS * 17.0);
            vec4 R = old ? vec4(0.31, 0.69, 0.2, 0.84) : strip ? vec4(0.0, 1.0, 0.36, 0.86) : mid ? vec4(0.16, 0.84, 0.3, 0.82) : vec4(0.1, 0.9, 0.16, 0.86);
            float kx = 0.08 / cw, ky = 0.08 / fh;
            vec3 frame = old ? ${lin('#f4f1ea')} : mid ? ${lin('#c9ccd0')} : ${lin('#3b3f45')}, glass = ${lin('#3f5262')} * (0.8 + 0.5 * f.y);
            bool ground = id.y < 0.5;
            if (ground && !old && !mid && vHt > 8.0) R = vec4(0.05, 0.95, 0.05, 0.9); // nieuwbouw: glazen plint
            float outer = gBox(f, R) * inW, inner = gBox(f, vec4(R.x + kx, R.y - kx, R.z + ky, R.w - ky)) * inW;
            if (old) inner *= (1.0 - gBox(f, vec4(0.5 - kx * 0.5, 0.5 + kx * 0.5, 0.0, 1.0))) * (1.0 - gBox(f, vec4(0.0, 1.0, 0.66, 0.66 + ky))); // roedes
            float dOpt = uWonA.x; // deur: 0 huidig · 1 (a) deur per pand (kleur, bovenlicht, dorpel, luifel)
            bool hasD = ground && rnd < (dOpt > 0.5 ? 0.3 : 0.45) && (old || mid || (dOpt > 0.5 && vHt <= 8.0)) && vHt >= 4.0;
            float door = hasD ? gBox(f, vec4(0.3, 0.7, 0.0, 0.78)) : 0.0;
            if (door > 0.5) { outer = 0.0; inner = 0.0; }
            vec3 q = p;
            if (strip) q = mix(q, ${lin('#d8d4cb')}, step(f.y, 0.16) * step(0.5, fy)); // betonnen verdiepingsbanden (galerijflat)
            if (!old && !strip) q *= 1.0 - 0.12 * step(f.y, 0.03) * step(0.5, fy);
            q = mix(q, q * 0.72, step(hb, 0.5) * (old || mid ? 1.0 : 0.0)); // plint
            q = mix(q, ${lin('#f2efe8')}, gBox(f, vec4(R.x - 0.03, R.y + 0.03, R.z - ky * 1.6, R.z)) * inW * (old ? 1.0 : 0.0)); // vensterbank
            q = mix(q, frame, outer);
            vec3 g = glass; if (old && rnd > 0.6) g = mix(g, ${lin('#d8d2c4')}, step(0.72, f.y)); // vitrage
            q = mix(q, g, inner);
            vec3 dc; ${pickV('dc', ['#2f4a3a', '#5a2a26', '#27384f', '#3b3631', '#e4dfd4'], 'rnd * 2.2 - floor(rnd * 2.2)')}
            q = mix(q, frame, door); q = mix(q, dc, door * gBox(f, vec4(0.3 + kx, 0.7 - kx, 0.0, 0.78 - ky)));
            if (dOpt > 0.5 && hasD) { // 2a: één deurkleur per pand, paneel + ruitje, bovenlicht, klink, hardstenen dorpel, luifel (na 1940)
              vec3 dp; ${pickV('dp', ['#2f4a3a', '#6a2a26', '#24395a', '#3b3631', '#e9e4d8', '#b8862b', '#1f1f22'], 'fract(vS * 5.7)')}
              vec2 d = vec2((f.x - 0.3) / 0.4, f.y / 0.78); float leaf = gBox(d, vec4(0.1, 0.9, 0.05, 0.8)) * door;
              q = mix(q, dp, leaf); q = mix(q, dp * 0.74, leaf * gBox(d, vec4(0.22, 0.78, 0.1, 0.4)));
              q = mix(q, glass * 0.9, leaf * gBox(d, vec4(0.27, 0.73, 0.5, 0.75)));
              q = mix(q, glass * 1.25, door * gBox(d, vec4(0.1, 0.9, 0.85, 0.96)));
              q = mix(q, ${lin('#c9b06a')}, leaf * gBox(d, vec4(0.8, 0.87, 0.4, 0.46)));
              q = mix(q, ${lin('#bdb8ae')}, gBox(f, vec4(0.24, 0.76, 0.0, 0.045)));
              if (!old) { q = mix(q, ${lin('#e8e5de')}, gBox(f, vec4(0.2, 0.8, 0.8, 0.85))); q *= 1.0 - 0.3 * gBox(f, vec4(0.2, 0.8, 0.72, 0.8)); }
            }
            if (uWonA.z > 0.5 && vHt > 9.0 && vI.y >= 250.0 && (vBz.y > 0.5 || vHt > 12.0) && !old && fy > 1.0 && ht > 0.6) { // 5a balkons geschilderd: zuidkant balkons, andere lange kant galerij
              vec2 ax = vec2(cos(vBz.x), sin(vBz.x)), pr = vec2(-ax.y, ax.x); if (pr.y < 0.0) pr = -pr;
              float sdw = dot(normalize(wn.xz + vec2(1e-5)), pr);
              vec3 bc; ${pickV('bc', ['#e9e6df', '#9fb4c2', '#d9a441', '#c8674a', '#6f8fa8'], 'fract(vS * 4.3)')}
              if (sdw > 0.7) {
                q *= 1.0 - 0.34 * step(0.84, f.y); q = mix(q, ${lin('#d5d1c8')}, step(0.955, f.y)); // schaduw onder de plaat erboven + plaatrand
                q = mix(q, bc, 0.93 * step(f.y, 0.36)); q = mix(q, ${lin('#f3f1ec')}, step(0.33, f.y) * step(f.y, 0.36)); // borstwering + handregel
                q *= 1.0 - 0.45 * step(f.x, 0.035) * step(f.y, 0.955); inner *= step(0.36, f.y); // schot tussen de woningen
              } else if (sdw < -0.7) {
                q *= 1.0 - 0.3 * step(0.84, f.y); q = mix(q, ${lin('#d5d1c8')}, step(0.955, f.y));
                float sp = step(0.55, fract(u * 5.0)); q = mix(q, ${lin('#5b6166')}, step(f.y, 0.36) * max(sp * 0.9, step(0.33, f.y))); // spijlenhek van de galerij
              }
            }
            if (old) { q = mix(q, ${lin('#ebe4d6')}, step(ht, 0.32) * step(4.0, vHt)); q *= 1.0 - 0.3 * step(0.32, ht) * step(ht, 0.45) * step(4.0, vHt); } // kroonlijst
            p = mix(q, mix(p, glass, 0.3 * inW), far);
            gWin = inner; gWinR = rnd; gGlass = inner * (1.0 - far) + 0.2 * far * inW; gGloss = 0.0;
          } else if (uGev > 2.5) { // D schilderij: verloop, penseelstreek, ramen met luchtglans en luiken
            p = gSat(p, 1.12) * mix(vec3(0.84, 0.88, 0.97), vec3(1.08, 1.03, 0.94), smoothstep(0.0, max(vHt, 3.0), hb));
            p *= 0.93 + 0.12 * bzN(vec2(u * 0.18 + vS * 50.0, vRW.y * 0.9));
            float cu = u / 2.8, fy = hb / 3.0; vec2 f = vec2(fract(cu), fract(fy)), id = vec2(floor(cu), floor(fy));
            float far = smoothstep(0.25, 0.6, fwidth(cu)), rnd = bzH(id + floor(vRW.xz / 40.0) + vS * 17.0);
            float outer = gBox(f, vec4(0.28, 0.72, 0.24, 0.82)) * inW, inner = gBox(f, vec4(0.31, 0.69, 0.27, 0.79)) * inW;
            vec3 g = mix(${lin('#3f5f80')}, ${lin('#bcd7e6')}, smoothstep(0.27, 0.79, f.y));
            g = mix(g, vec3(1.0), 0.45 * step(0.12, fract((f.x * 2.8 + f.y * 3.0) * 0.8)) * step(fract((f.x * 2.8 + f.y * 3.0) * 0.8), 0.24));
            vec3 q = mix(p, ${lin('#f3ead8')}, outer); q = mix(q, g, inner);
            if (yr < 1960.0 && fract(vS * 6.1) > 0.4) { vec3 sc; ${pickV('sc', ['#4f7a5a', '#3f6487', '#8a4a3c'], 'fract(vS * 2.9)')}
              q = mix(q, sc * (0.9 + 0.1 * step(0.5, fract(f.y * 9.0))), (gBox(f, vec4(0.15, 0.27, 0.25, 0.81)) + gBox(f, vec4(0.73, 0.85, 0.25, 0.81))) * inW); }
            q *= 1.0 - 0.35 * step(ht, 0.4) * step(4.0, vHt); // dakgoot-schaduw
            if (uWonA.y > 1.5 && vBz.y < 0.6) q = mix(q, yr < 1945.0 ? ${lin('#f1eee6')} : yr < 1980.0 ? ${lin('#e2ded4')} : ${lin('#4a4e53')}, step(ht, 0.14) * step(4.0, vHt)); // geschilderd boeiboord (ver weg; dichtbij ligt de 3D-goot eroverheen)
            p = mix(q, mix(p, ${lin('#7f9db5')}, 0.25 * inW), far);
            gWin = inner; gWinR = rnd; gGlass = inner * 0.5 * (1.0 - far); gGloss = 0.0;
          }
          if (uDak > 0.5 && vBz.y > 0.6 && vHt > 3.0) { // C: dakrand/afdekker op platte daken
            p = mix(p, ${lin('#d9d6cf')}, step(ht, 0.22)); p *= 1.0 - 0.35 * step(0.22, ht) * step(ht, 0.34);
          }
        }`;
  const GEV_ROOF = `if (uAnime > 0.5 && uGev > 0.5) {
          if (uGev < 1.5) { p = dn.y > 0.97 ? ${lin('#dcd9d3')} : ${lin('#cdc7bf')} * (1.0 - 0.05 * rows); gGloss = 0.0; }
          else if (uGev > 2.5) { p = gSat(p, 1.08) * (0.92 + 0.14 * bzN(vRW.xz * 0.25 + vS * 30.0)) * (0.88 + 0.18 * smoothstep(vI.z, vI.z + vHt, vRW.y)); }
          else if (uWonA.w > 0.5 && dn.y > 0.97 && vBz.y > 0.6 && vI.y < 400.0) { // 9 platte woningdaken: grind (dichtbij korrel, ver weg egaal) met een donkere baan langs de afvoer
            float gf = smoothstep(0.08, 0.3, fwidth(vRW.x)), gr = bzH(floor(vRW.xz * 7.0)), gb = bzN(vRW.xz * 0.7 + vS * 20.0);
            p = mix(p, ${lin('#a9a295')} * mix(0.78 + 0.4 * gr, 0.98, gf) * (0.9 + 0.16 * gb), 0.85); gGloss = 0.0;
          }
        }`;
  // look Strakke lijn: platte daken één vlakke tint per pand, geen grind/banen/plassen
  const CLEAN_ROOF = `if (uCl > 0.5) {
          bool plat = dn.y > 0.97, hal = bzHal(vI, vHt); float ck = fract(vS * 3.1);
          if (plat) { p = hal ? ${lin('#d2cfc7')} : ck < 0.34 ? ${lin('#8d8a86')} : ck < 0.67 ? ${lin('#bab4a8')} : ${lin('#a8a298')}; gGloss = 0.0; }
          else gGloss *= 0.4;
        }`;
  const isoPal = (s, roof) => {
    Object.assign(s.uniforms, { uPalR: U.uPalR, uPalW: U.uPalW, uDim: U.uDim, uAnime: U.uAnime, uHlN: U.uNight, uGev: U.uGev, uDak: U.uDak, uWonA: U.uWonA });
    // oplichten (87): vHl = (kleur, stijl) uit de pand-textuur; stijl 1 = plek (dak in kleur, gevel band begane grond), 2 = heel pand (bouwjaar-filter, uitgelicht)
    const hlGlow = 'vHl.rgb * 0.18 * (1.0 + 1.6 * uHlN)';
    // vI = (bouwjaar, dakoppervlak, voet, lange as), vHt = hoogte in m; pSeed/pInfo/pBiz/pGBase komen uit PAND_GLSL (via addGrow, ook op deze materialen)
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nvarying float vS, vHt; varying vec3 vRW; varying vec4 vI; varying vec2 vBz; varying vec4 vHl; uniform vec4 uEraC;`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvS = pSeed; vRW = (modelMatrix * vec4(transformed, 1.0)).xyz; vec4 pI = pInfo; vec2 pB = pBiz; vI = vec4(pI.x, pI.y, pGBase, pI.w); vHt = pI.z * 0.1; vBz = vec2((pB.x - 0.5) * 3.14159265, pB.y);
vHl = pHl; if (uEraC.a > 0.5 && vHl.a < 0.5 && pI.x >= uEra.x && pI.x <= uEra.y) vHl = vec4(uEraC.rgb, 2.0);
vHk = (uBiz.y < 0.5 || uGOn < 0.5) ? 1.0 : clamp((uGT - pGrow - uGDur) / ${BIZ_FADE.toFixed(2)}, 0.0, 1.0);`);
    s.vertexShader = s.vertexShader.replace('varying vec4 vHl;', 'varying vec4 vHl; varying float vHk; uniform vec2 uBiz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying float vS, vHt; varying vec3 vRW; varying vec4 vI; varying vec4 vHl; varying float vHk; uniform vec2 uBiz; uniform vec3 uPalR[8]; uniform vec3 uPalW[8]; uniform float uDim, uAnime, uHlN;\n#define BK_FOOT vI.z\n${BIZ_COMMON}\n${GEV_COMMON}`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${roof ? `if (vHl.a > 0.5) totalEmissiveRadiance += ${hlGlow} * hlIn;`
        : `if (vHl.a > 1.5) totalEmissiveRadiance += ${hlGlow}; else if (vHl.a > 0.5) totalEmissiveRadiance = mix(totalEmissiveRadiance, vHl.rgb * (1.0 - hlLip) * 0.32 * (1.0 + 1.6 * uHlN), hlIn);`}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 p = ${roof ? 'uPalR[int(fract(vS * 7.31) * 7.999)]' : 'uPalW[int(vS * 7.999)]'};${roof ? ROOF_MIJN + ANIME_ROOF + GEV_ROOF + CLEAN_ROOF : ANIME_WALL + GEV_WALL}
        diffuseColor.rgb = mix(p, vec3(dot(p, vec3(0.3, 0.59, 0.11)) * 1.1), 0.7 * uDim); gGlass *= 1.0 - uDim; gGloss *= 1.0 - uDim;
      }
      float hlIn = 0.0, hlLip = 0.0, hlHb = 0.0; // gevel: binnen de band, luifelrand, hoogte boven de voet
      if (vHl.a > 0.5) {
        ${roof ? `hlIn = vHl.a > 1.5 ? 1.0 : (uBiz.x > 0.5 ? 0.3 : 1.0) * vHk; diffuseColor.rgb = mix(diffuseColor.rgb, vHl.rgb, hlIn);`
        : `if (vHl.a > 1.5) { hlIn = 1.0; diffuseColor.rgb = vHl.rgb; }
        else { // band begane grond (pui + luifelrand); z: zelfde band, zachter
          hlHb = vRW.y - vI.z - 1.0; float ba = (uBiz.x > 0.5 ? 0.55 : 1.0) * vHk;
          hlIn = step(hlHb, 4.0); hlLip = hlIn * step(3.65, hlHb); diffuseColor.rgb = mix(diffuseColor.rgb, vHl.rgb * (1.0 - 0.45 * hlLip), hlIn * ba); hlIn *= ba; hlLip *= ba; }`}
        gGlass *= 1.0 - hlIn; gGloss *= 1.0 - hlIn;
      }`);
  };
  // kaart op het terrein (+ ondergrond): in iso iets voller/zachter (= canvasfilter saturate 1.25 · contrast 0.85 · brightness 1.06 uit het ontwerp)
  function terrMat(m) {
    m.customProgramCacheKey = () => 'terr' + pkey('terrain');
    m.onBeforeCompile = s => {
      s.uniforms.uIso = U.uIso; // uIso declareert addLit
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        if (uIso > 0.5 && ${PATCH.terrain.some(p => p.name === 'ground') ? 'false' : 'true'}) { // eigen grond (iso/ground.js) overschrijft de kleur toch → filter overslaan
          vec3 c = pow(max(diffuseColor.rgb, 0.0), vec3(1.0 / 2.2));
          c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.25);
          c = ((c - 0.5) * 0.85 + 0.5) * 1.06;
          diffuseColor.rgb = pow(clamp(c, 0.0, 1.0), vec3(2.2));
        }`);
      runPatch('terrain', s, m);
      addLit(s, BK_SH('bkSun'));
      addBake(s, 'terr');
    };
    return m;
  }
  MAT.roof.onBeforeCompile = s => { isoPal(s, true); runPatch('roof', s, MAT.roof); H.seasonize(s, 'roof'); };
  celify(MAT.roof, 'roof');
  MAT.wall.onBeforeCompile = s => { // ramen: raster per verdieping (3,1 m) op de muur, ±20% brandt; ver weg vervaagd tot gemiddelde gloed
    s.uniforms.uNight = U.uNight; s.uniforms.uEye = U.uEye;
    isoPal(s, false);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uNight; uniform vec3 uEye;\nfloat h21(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      if (uNight > 0.0) {
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        float u = abs(n.x) > abs(n.z) ? vW.z : vW.x, fy = (vW.y - 1.0) / 3.1;
        vec2 f = vec2(fract(u / 3.2), fract(fy));
        float win = step(0.25, f.x) * step(f.x, 0.75) * step(0.3, f.y) * step(f.y, 0.8);
        float lit = step(0.8, h21(vec2(floor(u / 3.2), floor(fy)) + floor(vW.xz / 40.0)));
        float wr = h21(vec2(floor(u / 3.2), floor(fy)) + floor(vW.xz / 40.0) + 17.3);
        if (gWin >= 0.0) { win = gWin; lit = step(0.8, gWinR); wr = fract(gWinR * 13.7); } // gevelstijl (design/20): avondramen op het dagraster
        float fade = smoothstep(700.0, 2200.0, length(vW - uEye));
        // design/21: gemengd = warm gloeilamp, gebroken wit (LED), tv-blauw, enkele rode/groene gordijnen; helderheid per raam, onderin iets lichter (gordijn)
        vec3 wc = wr < 0.55 ? vec3(1.0, 0.66, 0.3) : wr < 0.78 ? vec3(1.0, 0.9, 0.72) : wr < 0.9 ? vec3(0.45, 0.62, 1.0) : wr < 0.95 ? vec3(1.0, 0.45, 0.3) : vec3(0.7, 0.95, 0.55);
        wc *= (0.6 + 0.8 * fract(wr * 7.7)) * mix(1.15, 0.8, gWin >= 0.0 ? 0.5 : f.y); lit = gWin >= 0.0 ? step(0.74, gWinR) : step(0.74, h21(vec2(floor(u / 3.2), floor(fy)) + floor(vW.xz / 40.0)));
        if (vHl.a < 0.5) gl_FragColor.rgb += wc * mix(win * lit, 0.05, fade) * step(abs(n.y), 0.5) * uNight * 0.6;
        else if (vHl.a < 1.5) { // pand van een plek (87, was matWall): etalage in de band + avondramen in categoriekleur
          float fx = fract(u / 4.0), fy2 = (hlHb - 4.0) / 3.1; vec2 g2 = vec2(fract(u / 3.2), fract(fy2));
          float shop = hlIn * (1.0 - hlLip) * step(0.06, fx) * step(fx, 0.94) * step(0.35, hlHb) * step(hlHb, 3.45);
          float win2 = (1.0 - hlIn) * step(0.22, g2.x) * step(g2.x, 0.78) * step(0.28, g2.y) * step(g2.y, 0.82);
          float lit2 = step(0.25, h21(vec2(floor(u / 3.2), floor(fy2)) + floor(vW.xz / 40.0)));
          vec3 glowC = mix(pow(max(vHl.rgb, 0.0), vec3(1.0 / 2.2)) * 1.9, vec3(1.0, 0.86, 0.62), 0.3);
          gl_FragColor.rgb += step(abs(n.y), 0.5) * uNight * glowC * (mix(shop, 0.15 * hlIn, fade) * 0.9 + mix(win2 * lit2, 0.12 * (1.0 - hlIn), fade) * 0.85);
        }
      }`);
    runPatch('wall', s, MAT.wall);
  };
  celify(MAT.wall, 'wall');
  for (const m of [MAT.roof, MAT.wall]) { const prev = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { prev.call(m, s, r); addGrow(s); }; }
  const C = (...a) => a.map(h => new THREE.Color(h));
  const SKYC = C('#d3e6f2', '#e2b79a', '#1c2640'), SUNC = C('#ffecc8', '#ffb27a', '#aebfff');
  const ZEN = C('#5b9ee6', '#6a6aa8', '#070d22'), ZEN_ISO = C('#78b4ea', '#6a6aa8', '#070d22'); // lucht bovenin (verloop naar de horizon = mistkleur)
  const skyCv = document.createElement('canvas'); skyCv.width = 2; skyCv.height = 128;
  const skyTex = new THREE.CanvasTexture(skyCv); skyTex.colorSpace = THREE.SRGBColorSpace;
  const skyH = new THREE.Color(), skyZ = new THREE.Color();
  function paintSky() {
    const x = skyCv.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, '#' + skyZ.getHexString()); g.addColorStop(0.55, '#' + skyH.getHexString()); g.addColorStop(1, '#' + skyH.getHexString());
    x.fillStyle = g; x.fillRect(0, 0, 2, 128); skyTex.needsUpdate = true;
  }
  const HEMI = C('#ffffff', '#7f8fb8'), HEMIG = C('#8d8577', '#2a2630');
  // iso = licht A Middag zacht (design/15_anime.html): wittere zon, blauwe hemel → blauwgrijze schaduw (uShC), meer omgevingslicht
  const SKYC_ISO = C('#e2f0f4', '#e2b79a', '#1c2640'), SUNC_ISO = C('#fff4e0', '#ffb27a', '#aebfff'), HEMIG_ISO = C('#c2b79f', '#2a2630');
  const HEMI_ISO = C('#a9c8ef', '#7f8fb8'), SHC_DAY = new THREE.Color(0.84, 0.91, 1.1), SHC_NONE = new THREE.Color(1, 1, 1);
  const lerp3 = (a, n, out) => n < 0.5 ? out.lerpColors(a[0], a[1], n * 2) : out.lerpColors(a[1], a[2], n * 2 - 2 + 1);
  let lightMode = 'dag';
  try { lightMode = ['dag', 'schemer', 'avond', 'nu'].includes(localStorage.getItem('h3d.light')) ? localStorage.getItem('h3d.light') : 'dag'; } catch {}
  // ---------- Klok: echte tijd, versnelbaar (×10/×60); dienstregeling (iso/traffic.js) en licht 'nu' lopen hierop ----------
  const CLOCK = { base: Date.now(), t0: performance.now(), speed: 1 };
  H.now = () => new Date(CLOCK.base + (performance.now() - CLOCK.t0) * CLOCK.speed);
  H.speed = () => CLOCK.speed;
  H.setSpeed = (s, reset) => { // reset = terug naar de echte tijd
    CLOCK.base = reset ? Date.now() : H.now().getTime(); CLOCK.t0 = performance.now(); CLOCK.speed = s;
    // licht volgt de versnelde klok níet (gebruiker): alleen verkeer/dienstregeling lopen sneller
    emit('clock', s);
  };
  function sunElev(d = new Date()) { // zonshoogte in graden boven Heerlen (benadering, ±1°)
    const doy = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, rad = Math.PI / 180;
    const decl = -23.44 * rad * Math.cos(2 * Math.PI * (doy + 10) / 365), lat = 50.89 * rad;
    const ha = ((d.getUTCHours() + d.getUTCMinutes() / 60 + 5.98 / 15) - 12) * 15 * rad;
    return Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha)) / rad;
  }
  // dag 0 · schemer 0,5 · nacht 1 ('avond' = nacht, oude sleutel); nu = naar de zon: 4° boven → 6° onder de horizon
  const goalFor = m => m === 'dag' ? 0 : m === 'schemer' ? 0.5 : m === 'avond' ? 1 : Math.round(10 * Math.min(1, Math.max(0, (4 - sunElev(new Date())) / 10))) / 10; // 'nu': stappen van 0,1 (elke stap = zon opnieuw bakken)
  // iso-licht (design/17_licht.html): B Materiaal-middag standaard, E Filmisch = schakelaar Sfeer › Filmisch licht (fxOn.film). sun = zonshoogte°
  // tegenlicht (design/27 § 4 c): zon 262° naast de kijkrichting van de standaard-kwartslag (= van achteren), dag 30° hoog (B.sun), vast in de wereld (draait niet mee, isoSun); B = Studio-licht (design/27 § 3 f)
  const ISO_L = {
    B: { sun: 30, sunC: '#ffffff', sunI: 0.8, sky: '#e6e6e6', gnd: '#d4d0c8', ambI: 0.62, hor: '#e3edf3', zen: '#7fb0e6', soft: 0.06, gloss: 1.5, glass: 1.3, mat: 1 },
    E: { sun: 19, sunC: '#ffd3a0', sunI: 1.2, sky: '#86a7d6', gnd: '#9c8a72', ambI: 0.4, hor: '#f2dcc0', zen: '#7aa5dc', soft: 0.075, gloss: 1.0, glass: 1.1, mat: 1 }, // mat 1 sinds test12: baksteen + lateien ook in Filmisch (anders verdwenen details),
    eve: { sun: 6, sunC: '#ff8f52', sunI: 0.95, sky: '#4d5c94', gnd: '#3b3242', ambI: 0.34, hor: '#f2a070', zen: '#2c3a72' },
    night: { sun: 35, sunC: '#aebfff', sunI: 0.22, sky: '#3c4a78', gnd: '#24222c', ambI: 0.32, hor: '#1c2640', zen: '#070d22' } };
  let isoFilm = 0; // = fxOn.film (applyLook)
  const SUN_OLD = SUN_DIR.clone(), lc1 = new THREE.Color(), lc2 = new THREE.Color();
  const isoStops = n => { const d = ISO_L[isoFilm ? 'E' : 'B']; return n < 0.5 ? [d, ISO_L.eve, n * 2] : [ISO_L.eve, ISO_L.night, n * 2 - 1]; };
  const isoNum = (n, k) => { const [a, b, t] = isoStops(n), d = ISO_L[isoFilm ? 'E' : 'B']; return THREE.MathUtils.lerp(a[k] ?? d[k], b[k] ?? d[k], t); };
  const isoCol = (n, k, out, i) => { const [a, b, t] = isoStops(n); out.copy(lc1.set(a[k])).multiplyScalar(i ? a[i] : 1).lerp(lc2.set(b[k]).multiplyScalar(i ? b[i] : 1), t); };
  let sunKey = '', sunLockN = null; // sunLockN: H.setNightGoal (iso/weer.js dag in 60 s)
  function isoSun() { // zonrichting (schaduw, bake, licht) uit doel-dagdeel (niet de overgang: anders steeds opnieuw bakken) + kwartslag
    let k;
    if (iso) {
      // zon vast in de wereld (gebruiker: schaduw blijft liggen bij draaien); richting = zoals in de standaard-kwartslag (th π/4)
      const th = Math.PI / 4, az = Math.PI / 2 - th + 262 * Math.PI / 180, el = isoNum(sunLockN ?? nightGoal, 'sun') * Math.PI / 180;
      k = el.toFixed(3) + az.toFixed(3);
      if (k !== sunKey) SUN_DIR.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
    } else { k = 'oud'; if (k !== sunKey) SUN_DIR.copy(SUN_OLD); }
    if (k === sunKey) return;
    // herbakken = alle vakken × 2 scène-renders + een vol beeld per vak (±20 s hakkelen) → 1,5 s wachten (snel achter elkaar wisselen = één keer)
    const first = !sunKey; sunKey = k; U.uL.value.copy(SUN_DIR).normalize(); shadowDirty = true; redraw();
    clearTimeout(rebakeT); if (first) H.rebake?.(); else rebakeT = setTimeout(() => H.rebake?.(), 1500);
  }
  let rebakeT = 0;
  function applyNight() {
    if (!scene) return;
    const n = night, w = THREE.MathUtils.smoothstep(n, 0.35, 0.9);
    const hg = iso ? HEMIG_ISO : HEMIG, h0 = iso ? 1.55 : 1.6, s0 = iso ? 3.2 : 2.2; // iso: middag zacht (was 1,3 / 2,6)
    lerp3(iso ? SKYC_ISO : SKYC, n, skyH); lerp3(iso ? ZEN_ISO : ZEN, n, skyZ); scene.fog.color.copy(skyH);
    paintSky(); scene.background = skyTex;
    hemi.color.lerpColors((iso ? HEMI_ISO : HEMI)[0], HEMI[1], n); U.uShC.value.lerpColors(SHC_DAY, SHC_NONE, Math.min(1, n * 2)); hemi.groundColor.lerpColors(hg[0], hg[1], n); hemi.intensity = h0 - (h0 - 0.45) * n;
    lerp3(iso ? SUNC_ISO : SUNC, n, sun.color); sun.intensity = s0 - (s0 - 0.35) * n;
    U.uLvl.value = (hemi.intensity + sun.intensity) / (iso ? 4.3 : 3.9); // iso: ±10% lichter dan vóór middag zacht (4,75 = even licht)
    U.uNight.value = w;
    isoCol(n, 'sunC', U.uSunC.value, 'sunI'); isoCol(n, 'sky', U.uSkyC.value, 'ambI'); isoCol(n, 'gnd', U.uGndC.value, 'ambI');
    isoCol(n, 'hor', U.uHor.value); isoCol(n, 'zen', U.uZen.value);
    for (const [k, u] of [['soft', 'uSoft'], ['gloss', 'uGloss'], ['glass', 'uGlass'], ['mat', 'uMat']]) U[u].value = ISO_L[isoFilm ? 'E' : 'B'][k];
    for (const m of hlMat.values()) m.emissiveIntensity = HL_GLOW * (1 + 1.6 * w);
    document.body.classList.toggle('night', n > 0.6);
    applyDim();
  }
  H.setLight = (m, keep) => { lightMode = m; nightGoal = goalFor(m); if (!keep) try { localStorage.setItem('h3d.light', m); } catch {} redraw(); emit('light', m); }; // keep: ontwerppagina (niet bewaren)
  H.getLight = () => lightMode;
  // verzadiging (schuif Sfeer › Stijl): 0–2, 1 = ongewijzigd, standaard 1,5 (gebruiker test12: aquarel 150%); bewaard in h3d.sat
  try { const v = parseFloat(localStorage.getItem('h3d.sat')); if (v >= 0 && v <= 2) U.uSat.value = v; } catch {}
  H.setSat = v => { U.uSat.value = Math.max(0, Math.min(2, +v || 0)); try { localStorage.setItem('h3d.sat', U.uSat.value); } catch {} redraw(); };
  H.getSat = () => U.uSat.value;
  // contrast / helderheid (0,5–1,5, 1 = gewoon) en warmte (−1 koel … 1 warm); schuiven Stijl en foto; bewaard in h3d.tone
  const TONE = { con: ['uCon', 0.5, 1.5], bri: ['uBri', 0.5, 1.5], warm: ['uWarm', -1, 1], vib: ['uVib', 0, 1.5] };
  try { const t = JSON.parse(localStorage.getItem('h3d.tone') || '{}'); for (const k in TONE) if (typeof t[k] === 'number') U[TONE[k][0]].value = t[k]; } catch {}
  H.setTone = (k, v) => { const T = TONE[k]; if (!T) return; U[T[0]].value = Math.max(T[1], Math.min(T[2], +v || 0));
    try { localStorage.setItem('h3d.tone', JSON.stringify(Object.fromEntries(Object.entries(TONE).map(([q, d]) => [q, U[d[0]].value])))); } catch {} redraw(); };
  H.getTone = k => U[TONE[k]?.[0]]?.value;
  // iso/weer.js (dag in 60 s): dagdeel direct zetten; lock = zonrichting vast op het huidige doel (geen herbakken), null = los
  H.setNightGoal = (n, lock) => { if (lock) sunLockN ??= nightGoal; else sunLockN = null; nightGoal = Math.max(0, Math.min(1, n)); redraw(); };
  // nachtsfeer (design/21 § 5): andere nacht-stop voor het iso-licht; '0' = huidig. Zonshoogte = maan (schaduwrichting) → herbakken via isoSun
  const NIGHT_LOOKS = { '0': { ...ISO_L.night },
    b: { sun: 32, sunC: '#a9bfff', sunI: 0.3, sky: '#5068b0', gnd: '#2a2c44', ambI: 0.36, hor: '#3a4f86', zen: '#0c1838' },   // blauw uur: helderder, diep blauw
    m: { sun: 42, sunC: '#d6e0fa', sunI: 0.46, sky: '#2c3658', gnd: '#18181f', ambI: 0.2, hor: '#1a2238', zen: '#04081a' },    // maannacht: zilver maanlicht, scherpe schaduw, donker
    s: { sun: 30, sunC: '#b4b0dc', sunI: 0.2, sky: '#4c4468', gnd: '#3c2c2a', ambI: 0.3, hor: '#6a4436', zen: '#0e1028' } };  // stadsgloed: oranje-paarse nevel
  let nightLook = '0';
  H.setNightLook = k => { nightLook = NIGHT_LOOKS[k] ? k : '0'; Object.assign(ISO_L.night, NIGHT_LOOKS[nightLook]); applyNight(); redraw(); emit('nightlook', nightLook); };
  H.nightLook = () => nightLook;
  nightGoal = night = goalFor(lightMode);
  // gedeeld met iso/*.js: uniforms (uIso, uLvl, uNight, uEye …), nachtwaarde 0–1, iso-palet (kleurtrio's = [dag, avond, nacht])
  H.U = U;
  H.night = () => night;
  H.isoColors = { sky: SKYC_ISO, zenith: ZEN_ISO, sun: SUNC_ISO, hemiGround: HEMIG_ISO, ink: new THREE.Color('#2a2420'), roofs: U.uPalR.value, walls: U.uPalW.value };

  // ---------- Eigen modellen: pand verbergen (driehoeken plat maken), ook als het vak nog moet laden ----------
  const hidden = new Set(), bagId = (c, b) => String(c.ids[b]).padStart(16, '0');
  const normId = id => String(id).replace(/^NL\.IMBAG\.Pand\./, '').padStart(16, '0');
  function setHidden(c, b, on) {
    const I = c.mesh.geometry.index.array, bak = c.hideBak ||= new Map();
    const runs = [[c.bR[b], b + 1 < c.bR.length ? c.bR[b + 1] : c.nr, 0], ...wallRuns(c, b).map(([f0, f1]) => [f0, f1, c.nr])];
    if (on && !bak.has(b)) { // alle driehoeken naar één hoekpunt → onzichtbaar en niet aanklikbaar
      const keep = [];
      for (const [f0, f1, o] of runs) { const a = (o + f0) * 3, v = I[a]; for (let k = a; k < (o + f1) * 3; k++) { keep.push(I[k]); I[k] = v; } }
      bak.set(b, keep);
    } else if (!on && bak.has(b)) {
      const keep = bak.get(b); let i = 0;
      for (const [f0, f1, o] of runs) for (let k = (o + f0) * 3; k < (o + f1) * 3; k++) I[k] = keep[i++];
      bak.delete(b);
    } else return;
    c.mesh.geometry.index.needsUpdate = true; shadowDirty = true; rebuildHighlights(); redraw(); // opgelichte kopie (plekken) ook weg
  }
  function applyHidden(c) { if (hidden.size) for (let b = 0; b < c.ids.length; b++) if (hidden.has(bagId(c, b))) setHidden(c, b, true); }
  H.hideBuilding = (id, on = true) => { // BAG-pand-id (16 cijfers of 'NL.IMBAG.Pand.…'); geldt ook voor vakken die nog laden
    const k = normId(id); on ? hidden.add(k) : hidden.delete(k);
    for (const c of H.chunks.values()) if (c.mesh) for (let b = 0; b < c.ids.length; b++) if (bagId(c, b) === k) setHidden(c, b, on); // zonder mesh: applyHidden in stap 2
  };
  H.showBuilding = id => H.hideBuilding(id, false);
  H.findBuilding = id => { const k = normId(id); for (const c of H.chunks.values()) if (c.mesh) for (let b = 0; b < c.ids.length; b++) if (bagId(c, b) === k) return { c, b, info: buildingInfo(c, b) }; return null; };
  H.allWalls = on => on ? setWallMask(WALL_ALL) : setWallMask(isoWallMask()); // A2 bakken: alle muren tekenen, daarna terug
  H.overlayObjs = () => [outline, selMesh].filter(Boolean); // lijntjes/selectie: niet meebakken
  H.wallRuns = (c, b) => wallRuns(c, b); // muurreeksen van pand b [f0, f1) t.o.v. muurbegin (na A1 per richting gesorteerd)
  H.facesOf = (c, b) => facesOf(c, b, []); // hoekpunt-indices in c.mesh.geometry (dak + muur)
  setInterval(() => { if (lightMode === 'nu') { const g = goalFor('nu'); if (g !== nightGoal) { nightGoal = g; redraw(); } } }, 60000); // 'nu' = echte tijd (niet de versnelde klok)

  // ---------- Plekken ↔ panden: het pand licht op in de kleur van de categorie ----------
  // Koppelen gebeurt hier (niet bij het bouwen): punt in dakvlak, anders dichtstbijzijnde pand ≤ LINK_MAX m.
  const NOA1 = QS.has('noA1');
  const LINK_MAX = 15, LINK_MARGIN = 150; // marge: pand hoort bij het vak van zijn midden, kan over de rand steken
  const marks = new Map();      // sleutel → { key, x, y, color, best: { d, c, b } }
  const byBuilding = new Map(); // 'i_j:b' → [sleutels], volgorde = voorrang
  const hlMat = new Map(), hlMeshes = [], HL_GLOW = 0.18; // gloed van opgelichte panden (palet Mijnstreek)
  const matFor = col => {
    let m = hlMat.get(col);
    if (!m) hlMat.set(col, m = celify(new THREE.MeshLambertMaterial({ color: col, emissive: col, emissiveIntensity: HL_GLOW * (1 + 1.6 * U.uNight.value), flatShading: true, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 }), 'hlroof'));
    return m;
  };
  // gevel van een bedrijfspand (keuze 1+2+4): band begane grond (pui + luifelrand, 's avonds etalage) + avondramen in categoriekleur.
  // Dak = matFor. aBase = voet van het pand (laagste muurpunt + 1 m). Bovengevel deelt de kleur van MAT.wall (volgt dimmen).
  const BAND = 4.0, BAND_GLOW = 0.32, wallMats = new Map();
  const matWall = col => {
    let m = wallMats.get(col); if (m) return m;
    const lin = new THREE.Color(col), s = lin.getRGB({ r: 0, g: 0, b: 0 }, THREE.SRGBColorSpace);
    const u = { uCol: { value: lin }, uColS: { value: new THREE.Vector3(s.r, s.g, s.b) }, uBand: { value: BAND }, uGlow: { value: BAND_GLOW } };
    m = new THREE.MeshLambertMaterial({ flatShading: true, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -1.5 });
    m.color = MAT.wall.color;
    m.customProgramCacheKey = () => 'bizwall';
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u, { uNight: U.uNight, uEye: U.uEye });
      addCel(sh, 'bizwall');
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aBase; varying float vB; varying vec3 vW2;')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvB = aBase; vW2 = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
        #define BK_FOOT vB
        varying float vB; varying vec3 vW2; uniform vec3 uCol; uniform vec3 uColS; uniform float uBand, uGlow, uNight; uniform vec3 uEye;
        float h22(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
        float hb = vW2.y - vB, inB = step(hb, uBand), lip = inB * step(uBand - 0.35, hb); // band + luifelrand
        diffuseColor.rgb = mix(diffuseColor.rgb, uCol * (1.0 - 0.45 * lip), inB);`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance = mix(totalEmissiveRadiance, uCol * (1.0 - lip) * uGlow * (1.0 + 1.6 * uNight), inB);`)
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        if (uNight > 0.0) {
          vec3 n = normalize(cross(dFdx(vW2), dFdy(vW2)));
          float side = step(abs(n.y), 0.5), u = abs(n.x) > abs(n.z) ? vW2.z : vW2.x;
          float fade = smoothstep(700.0, 2200.0, length(vW2 - uEye));
          float fx = fract(u / 4.0);
          float shop = inB * (1.0 - lip) * step(0.06, fx) * step(fx, 0.94) * step(0.35, hb) * step(hb, uBand - 0.55); // etalage
          float fy = (hb - uBand) / 3.1; vec2 g = vec2(fract(u / 3.2), fract(fy));
          float win = (1.0 - inB) * step(0.22, g.x) * step(g.x, 0.78) * step(0.28, g.y) * step(g.y, 0.82);
          float lit = step(0.25, h22(vec2(floor(u / 3.2), floor(fy)) + floor(vW2.xz / 40.0))); // ±75% brandt
          vec3 glowC = mix(uColS * 1.9, vec3(1.0, 0.86, 0.62), 0.3);
          gl_FragColor.rgb += side * uNight * glowC * (mix(shop, 0.15 * inB, fade) * 0.9 + mix(win * lit, 0.12 * (1.0 - inB), fade) * 0.85);
        }`);
    };
    wallMats.set(col, m); return m;
  };
  function copyFaces(c, b, a) { // driehoeken van pand b los kopiëren naar a.roof / a.wall (+ a.base = voet per muurhoekpunt)
    const P = c.mesh.geometry.attributes.position.array, I = c.mesh.geometry.index.array;
    const r0 = c.bR[b], r1 = b + 1 < c.bR.length ? c.bR[b + 1] : c.nr, runs = wallRuns(c, b).map(([f0, f1]) => [(c.nr + f0) * 3, (c.nr + f1) * 3]);
    for (let k = r0 * 3; k < r1 * 3; k++) { const v = I[k] * 3; a.roof.push(P[v], P[v + 1], P[v + 2]); }
    let lo = Infinity;
    for (const [w0, w1] of runs) for (let k = w0; k < w1; k++) lo = Math.min(lo, P[I[k] * 3 + 1]);
    for (const [w0, w1] of runs) for (let k = w0; k < w1; k++) { const v = I[k] * 3; a.wall.push(P[v], P[v + 1], P[v + 2]); a.base.push(lo + 1); }
  }
  function prep(c) { // per pand: omhullende in wereld-xz + hoogste dakpunt
    if (c.bb) return;
    const n = c.ids.length, P = c.mesh.geometry.attributes.position.array, I = c.mesh.geometry.index.array, bb = c.bb = new Float32Array(n * 5);
    for (let b = 0; b < n; b++) {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, t = -Infinity;
      const e = (b + 1 < n ? c.bR[b + 1] : c.nr) * 3;
      for (let k = c.bR[b] * 3; k < e; k++) {
        const v = I[k] * 3, x = P[v], y = P[v + 1], z = P[v + 2];
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; if (y > t) t = y;
      }
      bb[b * 5] = x0; bb[b * 5 + 1] = z0; bb[b * 5 + 2] = x1; bb[b * 5 + 3] = z1; bb[b * 5 + 4] = t;
    }
  }
  function inRoof(c, b, px, pz) {
    const P = c.mesh.geometry.attributes.position.array, I = c.mesh.geometry.index.array, e = (b + 1 < c.bR.length ? c.bR[b + 1] : c.nr) * 3;
    for (let k = c.bR[b] * 3; k < e; k += 3) {
      const a = I[k] * 3, q = I[k + 1] * 3, r = I[k + 2] * 3;
      const d1 = (px - P[q]) * (P[a + 2] - P[q + 2]) - (P[a] - P[q]) * (pz - P[q + 2]);
      const d2 = (px - P[r]) * (P[q + 2] - P[r + 2]) - (P[q] - P[r]) * (pz - P[r + 2]);
      const d3 = (px - P[a]) * (P[r + 2] - P[a + 2]) - (P[r] - P[a]) * (pz - P[a + 2]);
      if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) return true;
    }
    return false;
  }
  function linkIn(c, m) { // beste pand voor plek m in vak c; d = −1 binnen het dak, anders afstand tot de omhullende
    if (m.best.d < 0) return;
    prep(c);
    const px = m.x - O[0], pz = -(m.y - O[1]), bb = c.bb, n = c.ids.length;
    for (let b = 0; b < n; b++) {
      const o = b * 5, dx = Math.max(bb[o] - px, 0, px - bb[o + 2]), dz = Math.max(bb[o + 1] - pz, 0, pz - bb[o + 3]);
      if (dx > LINK_MAX || dz > LINK_MAX) continue;
      let d = Math.hypot(dx, dz);
      if (d === 0) d = inRoof(c, b, px, pz) ? -1 : 0.5;
      if (d < m.best.d) { m.best = { d, c, b }; if (d < 0) return; }
    }
  }
  const near = (c, m) => m.x > c.x0 - LINK_MARGIN && m.x < c.x0 + area.km + LINK_MARGIN && m.y > c.y0 - LINK_MARGIN && m.y < c.y0 + area.km + LINK_MARGIN;
  function chunkMarks(c) { c.marked = true; let hit = false; for (const m of marks.values()) if (near(c, m)) { linkIn(c, m); hit = true; } if (hit) rebuildHighlights(); }
  // lijst [{ key, x, y, color }] — eerste in de lijst wint als meerdere plekken in één pand zitten
  H.setMarks = list => {
    const old = marks, next = new Map();
    for (const it of list) {
      const p = old.get(it.key);
      const m = p && p.x === it.x && p.y === it.y ? Object.assign(p, { color: it.color }) : { key: it.key, x: it.x, y: it.y, color: it.color, best: { d: Infinity } };
      if (m !== p) for (const c of H.chunks.values()) if (c.mesh && !c.growing && near(c, m)) linkIn(c, m); // groeiend vak: chunkMarks in growDone
      next.set(it.key, m);
    }
    marks.clear(); for (const [k, m] of next) marks.set(k, m);
    rebuildHighlights();
  };
  // bouwjaar-filter (zoeken "jaren 30"): alle panden met bouwjaar y0…y1 oplichten in één kleur (dak + gevel zonder bedrijfsband)
  let era = null;
  H.countEra = (y0, y1) => { let n = 0; for (const c of H.chunks.values()) { if (!c.year) continue; for (let b = 0; b < c.year.length; b++) { const y = c.year[b]; if (y >= y0 && y <= y1) n++; } } return n; };
  H.setEra = (y0, y1, col = '#d9822b') => { era = y0 ? { y0, y1, col } : null; if (era) GU.uEra.value.set(y0, y1, GU.uEra.value.z); eraGoal = era ? 1 : 0; shadowDirty = true; redraw(); rebuildHighlights(); return era ? H.countEra(y0, y1) : 0; };
  H.getEra = () => era;
  // bekende gebouwen (plek-sleutel 'l…'): niet meer goud verven. design/18_bekende-gebouwen.html — ?lm= of h3d.lm:
  // 0 = goud (oud) · w3 = banier (DOM, ui.js/style.css; pand ongemoeid). Varianten w1/w2/r/g/u weg in 0.9.1.
  const LM_STYLES = ['0', 'w3'];
  let lmStyle = 'w3'; // keuze 2026-11-12 (design/19): 1c banier try { const q = new URLSearchParams(location.search).get('lm'), st = localStorage.getItem('h3d.lm'); lmStyle = LM_STYLES.includes(q) ? q : LM_STYLES.includes(st) ? st : lmStyle; } catch {}
  H.lmStyle = () => lmStyle;
  H.setLmStyle = (v, keep) => { if (!LM_STYLES.includes(v)) return; lmStyle = v; if (!keep) try { localStorage.setItem('h3d.lm', v); } catch {} document.body.dataset.lm = v; rebuildHighlights(); emit('lmstyle', v); };
  // bedrijfspanden (panden van een plek), design/19_ontwerpronde.html — ?biz= of h3d.biz (+ ?bizfade / h3d.bizfade = kleur pas na groeien):
  // 0 = dak in kleur + pui (oud) · z = zacht (dak 30%, pui 55%); uBiz.x = index. Alleen iso met pand-textuur (HLTEX). Varianten p/l/n weg in 0.9.1.
  const BIZ_STYLES = ['0', 'z'];
  let bizStyle = 'z', bizFade = true; // keuze 2026-11-12 (design/19): D zacht + kleur pas na groeien; ?biz=0 = oud, ?bizfade=0 = direct kleur
  try { const q = QS.get('biz'), st = localStorage.getItem('h3d.biz'); bizStyle = BIZ_STYLES.includes(q) ? q : BIZ_STYLES.includes(st) ? st : bizStyle; const fq = QS.get('bizfade'), fs = localStorage.getItem('h3d.bizfade'); bizFade = fq != null ? fq !== '0' : fs != null ? fs === '1' : bizFade; } catch {}
  GU.uBiz.value.set(BIZ_STYLES.indexOf(bizStyle), bizFade ? 1 : 0);
  H.bizStyle = () => bizStyle;
  H.setBiz = (v, fade, keep) => {
    if (!BIZ_STYLES.includes(v)) return; bizStyle = v; bizFade = !!fade;
    if (!keep) try { localStorage.setItem('h3d.biz', v); localStorage.setItem('h3d.bizfade', bizFade ? '1' : '0'); } catch {}
    GU.uBiz.value.set(BIZ_STYLES.indexOf(v), bizFade ? 1 : 0); redraw(); emit('bizstyle', v);
  };
  // gevelstijl + dakdetail (design/20_stijl.html, keuze 2026-11-14: B echte gevels + C dakdetail): ?gev=0|a|b|d / h3d.gev, ?dak=0|1 / h3d.dak. Alleen met "Daken op bouwjaar" (uAnime).
  const GEV_STYLES = ['0', 'a', 'b', 'd'];
  try { const q = QS.get('gev'), st = localStorage.getItem('h3d.gev'), v = GEV_STYLES.includes(q) ? q : GEV_STYLES.includes(st) ? st : 'b'; U.uGev.value = GEV_STYLES.indexOf(v);
    const dq = QS.get('dak'), ds = localStorage.getItem('h3d.dak'); U.uDak.value = (dq != null ? dq !== '0' : ds !== '0') ? 1 : 0; } catch {}
  H.gevStyle = () => GEV_STYLES[U.uGev.value];
  H.setGev = (v, dak, keep) => {
    if (GEV_STYLES.includes(v)) U.uGev.value = GEV_STYLES.indexOf(v);
    if (dak != null) U.uDak.value = dak ? 1 : 0;
    if (!keep) try { localStorage.setItem('h3d.gev', GEV_STYLES[U.uGev.value]); localStorage.setItem('h3d.dak', String(U.uDak.value)); } catch {}
    redraw(); emit('gevstyle', GEV_STYLES[U.uGev.value]);
  };
  // 87: oplichten = texel (kleur + stijl) in de pand-textuur i.p.v. losse kopieën van de driehoeken; ?nohltex = oude kopieën.
  const HLTEX = PANDTEX && !QS.has('nohltex'), hlCol = new THREE.Color(); let hlPrev = new Set();
  H.HLTEX = HLTEX;
  function hlApply(want) { // want: vak → [b, kleur, stijl, …]
    const e = GU.uEraC.value; if (era) { hlCol.set(era.col); e.set(hlCol.r, hlCol.g, hlCol.b, 1); } else e.w = 0;
    const D = PAND.data; if (!D) return;
    for (const c of new Set([...hlPrev, ...want.keys()])) {
      if (c.pRow == null) continue;
      const rows = Math.ceil(c.bR.length / PW), a = want.get(c);
      for (let r = 0; r < rows; r++) { const o = ((c.pRow + r) * 3 + 2) * PW * 4; D.fill(0, o, o + PW * 4); }
      if (a) for (let k = 0; k < a.length; k += 3) {
        const b = a[k], o = (((c.pRow + (b / PW | 0)) * 3 + 2) * PW + b % PW) * 4;
        hlCol.set(a[k + 1]); D[o] = hlCol.r; D[o + 1] = hlCol.g; D[o + 2] = hlCol.b; D[o + 3] = a[k + 2];
      }
      pandPush(c.pRow, rows);
    }
    hlPrev = new Set(want.keys());
  }
  let hlT = 0;
  function rebuildHighlights() { // gebundeld: hooguit één keer per beeld
    if (hlT) return;
    hlT = requestAnimationFrame(() => {
      hlT = 0;
      if (!scene) return;
      for (const me of hlMeshes) { scene.remove(me); me.geometry.dispose(); }
      hlMeshes.length = 0; byBuilding.clear();
      for (const m of marks.values()) {
        if (!(m.best.d <= LINK_MAX)) continue;
        const k = m.best.c.i + '_' + m.best.c.j + ':' + m.best.b;
        (byBuilding.get(k) || byBuilding.set(k, []).get(k)).push(m.key);
      }
      // één dak- en één muurmesh per kleur over alle vakken (was per vak × kleur: honderden draw calls)
      const groups = new Map(); // kleur → { roof, wall, base }
      const want = new Map(), wantAdd = (c, b, col, st) => { let a = want.get(c); if (!a) want.set(c, a = []); a.push(b, col, st); };
      for (const keys of byBuilding.values()) {
        const m = marks.get(keys[0]);
        if (era) { const y = m.best.c.year?.[m.best.b]; if (!(y >= era.y0 && y <= era.y1)) continue; } // bouwjaar-filter: plek-kopie krimpt mee (= weg)
        if (keys[0][0] === 'l' && lmStyle !== '0') continue; // bekend gebouw, banier: alleen DOM
        if (HLTEX) { wantAdd(m.best.c, m.best.b, m.color, 1); continue; }
        let a = groups.get(m.color); if (!a) groups.set(m.color, a = { roof: [], wall: [], base: [] });
        copyFaces(m.best.c, m.best.b, a);
      }
      if (HLTEX) hlApply(want); // bouwjaar-filter: kleur via uEraC in de shader (geen kopieën)
      else if (era) { // panden van een plek houden hun categoriekleur; verborgen panden (eigen modellen) overslaan
        const a = { roof: [], wall: [], base: [], era: true }; groups.set('era', a);
        for (const c of H.chunks.values()) {
          if (!c.mesh || !c.year) continue;
          for (let b = 0; b < c.year.length; b++) {
            const y = c.year[b]; if (!(y >= era.y0 && y <= era.y1)) continue;
            if (c.hideBak?.has(b) || byBuilding.has(c.i + '_' + c.j + ':' + b)) continue;
            copyFaces(c, b, a);
          }
        }
      }
      for (const [key, a] of groups) for (const part of ['roof', 'wall']) {
        const col = a.era ? era.col : key;
        if (!a[part].length) continue;
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(a[part], 3));
        if (part === 'wall') geo.setAttribute('aBase', new THREE.Float32BufferAttribute(a.base, 1));
        geo.computeBoundingSphere();
        const me = new THREE.Mesh(geo, part === 'roof' || a.era ? matFor(col) : matWall(col)); me.receiveShadow = true;
        scene.add(H.freeze(me)); hlMeshes.push(me);
      }
      if (selKey && !selMesh) H.selectMark(selKey); // vak van de gekozen plek kwam later binnen
      shadowDirty = true; emit('marks'); redraw();
    });
  }
  // waar staat plek `key`? { w: wereldpunt (dakmidden of grond), linked } — null als het vak nog niet geladen is
  H.markAt = key => {
    const m = marks.get(key); if (!m) return null;
    if (m.best.d <= LINK_MAX) {
      const bb = m.best.c.bb, o = m.best.b * 5;
      return { linked: true, w: new THREE.Vector3((bb[o] + bb[o + 2]) / 2, bb[o + 4], (bb[o + 1] + bb[o + 3]) / 2) };
    }
    if (!H.chunks.has(Math.floor(m.x / area.km) + '_' + Math.floor(m.y / area.km))) return null;
    // A1: niet eerst op de grond zetten en daarna naar een dak laten springen: wachten tot elk geladen vak in de buurt zijn panden heeft (?noA1 = oud)
    if (!NOA1) for (const c of H.chunks.values()) if (!c.marked && near(c, m)) return null;
    return { linked: false, w: toWorld(m.x, m.y) };
  };
  // pand van plek `key` selecteren (knippert)
  H.selectMark = key => { selKey = key; const m = marks.get(key); if (m && m.best.d <= LINK_MAX) select(m.best.c, m.best.b, true); else select(null); };

  // ---------- Camera ----------
  let fly = null;
  // uitglijden na schuiven: snelheid van het doel over de laatste ±120 ms, daarna op tijd (niet per beeld) uitdempen → gelijk bij weinig beelden/s
  function glideStep(now) {
    if (dragOn && !controls.enableDamping) { panS.push([now, controls.target.x, controls.target.z]); while (panS.length > 2 && now - panS[0][0] > 150) panS.shift(); }
    if (!glide) return;
    if (fly || intro || dragOn) { glide = null; return; }
    const dt = Math.min(64, now - glide.t); glide.t = now;
    const dx = glide.vx * dt, dz = glide.vz * dt;
    controls.target.x += dx; controls.target.z += dz; camera.position.x += dx; camera.position.z += dz;
    const k = Math.exp(-dt / GLIDE_TAU); glide.vx *= k; glide.vz *= k;
    if (Math.hypot(glide.vx, glide.vz) * 1000 < glide.stop) glide = null;
  }
  function glideStart(now) {
    const a = panS[0], b = panS[panS.length - 1]; panS.length = 0;
    if (!a || b === a || now - b[0] > 80 || b[0] - a[0] < 16) return; // stilgehouden vóór loslaten = geen uitglijden
    const span = b[0] - a[0], px = (camera === ortho ? 2 * isoHalf() : camera.position.distanceTo(controls.target)) / innerHeight; // m per pixel (ongeveer)
    let vx = (b[1] - a[1]) / span, vz = (b[2] - a[2]) / span; const v = Math.hypot(vx, vz), max = px * 4; // max ±4 px/ms
    if (v * 1000 < px * 60) return; // te traag (< 60 px/s)
    if (v > max) { vx *= max / v; vz *= max / v; }
    glide = { vx, vz, t: now, stop: px * 8 };
  }
  // iso: dist = afstand bij de gewone lens (→ zichtbare halve hoogte), of `half` direct; kijkhoek vast, richting op een kwartslag
  H.flyTo = (x, y, { dist = 320, polar, azim, ms = 1100, half, arc = true, zfx = false } = {}) => { // arc false = zonder boog (zoomstap)
    const t1 = toWorld(x, y), off = camera.position.clone().sub(controls.target);
    const sph = new THREE.Spherical().setFromVector3(off);
    sph.radius = dist; if (polar !== undefined) sph.phi = polar; if (azim !== undefined) sph.theta = azim;
    sph.phi = Math.min(sph.phi, controls.maxPolarAngle);
    if (camera === ortho) { sph.phi = ISO_POLAR; sph.theta = snapAz(sph.theta); }
    fly = { t0: performance.now(), ms, a: controls.target.clone(), b: t1, sa: new THREE.Spherical().setFromVector3(off), sb: sph };
    if (camera === ortho) { fly.ha = isoHalf(); fly.hb = snapHalf(half ?? dist * TAN21); }
    fly.arc = arc; fly.zfxWant = zfx && !arc && camera === ortho;
    // kortste draairichting
    let d = fly.sb.theta - fly.sa.theta; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; fly.sb.theta = fly.sa.theta + d;
    fly.zfx = fly.zfxWant && Math.abs(d) < 1e-6 && Math.abs(fly.sb.phi - fly.sa.phi) < 1e-6; // 1a: zoomstap zonder draaien = beeld schalen (zoomDraw)
    redraw();
  };
  // ---------- Eerste beeld (design/11_laden.html "Eerste beeld" 1+2): hoog boven een wolkendek, recht van boven; daalt (halve hoogte ×7 → 1)
  // én kantelt naar iso terwijl de wolken openbreken. Wacht (wolken dicht) tot de vakken van het landingsbeeld terrein én panden hebben (max INTRO.hold).
  // Klikken/scrollen/toets = meteen landen. Alleen iso; ?nointro = overslaan. Wolkendek zelf: iso/laden.js (H.introCover()).
  const INTRO = { dur: 3000, k: 7, polar0: 0.03, hold: 12000 };
  let intro = null;
  const easeOut3 = t => 1 - (1 - t) ** 3;
  function introPose(t, cam = camera) { // t 0 = boven de wolken … 1 = geland
    const h = intro.h * INTRO.k ** (1 - easeOut3(t)), phi = INTRO.polar0 + (ISO_POLAR - INTRO.polar0) * ease(t);
    cam.zoom = ISO_H0 / h; cam.updateProjectionMatrix();
    cam.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(isoD(h), phi, intro.az)));
    cam.up.set(0, 1, 0); cam.lookAt(controls.target); cam.updateMatrixWorld();
  }
  function startIntro() {
    if (camera !== ortho || QS.has('nointro') || intro) return;
    const h = fly?.hb ?? snapHalf(isoHalf()), az = snapAz(fly?.sb.theta ?? controls.getAzimuthalAngle());
    if (fly) controls.target.copy(fly.b); // bewaarde plek (applyMode zette een vlucht van 1 ms klaar)
    fly = null;
    intro = { t0: performance.now(), go: 0, h, az };
    controls.enabled = false; controls.minPolarAngle = 0; controls.minZoom = ISO_H0 / (intro.h * INTRO.k * 1.05);
    document.body.classList.add('intro'); if (SETTLE) document.body.classList.add('settle');
    introPose(0);
    const skip = () => { if (intro) { intro.go = performance.now() - INTRO.dur; growFloor = 0; } };
    for (const ev of ['pointerdown', 'wheel', 'keydown', 'touchstart']) addEventListener(ev, skip, { once: true, passive: true });
    redraw();
  }
  function introStep(now) {
    if (!intro.go) { // wachten tot het landingsbeeld terrein én panden heeft (s 3 = gebouwd)
      let ready = true;
      const ac = aheadO ||= ortho.clone(); ac.copy(ortho); introPose(1, ac); const inV = lsVisFn(ac);
      for (const e of LS.values()) if ((e.s < 3 || (e.c?.growWait && !e.c.growDefer && !H.isBaked?.(e.c))) && inV(e)) { ready = false; break; } // ook: schaduw gebakken
      if (SETTLE && window.H3D_WAIT && window.H3D_WAIT.size) ready = false; // grote data (bgt → grond) nog onderweg: inlezen hapert → onder de wolken laten gebeuren
      if (!ready && now - intro.t0 < INTRO.hold) { introPose(0); return; }
      intro.go = now; growFloor = nowS() + INTRO.dur / 1000 * 0.1; // panden groeien terwijl de wolken opengaan (klaar ±2,5 s, wolken weg 2,85 s)
      for (const c of H.chunks.values()) if (c.growDefer) H.startGrow(c);
    }
    const t = Math.min(1, (now - intro.go) / INTRO.dur);
    introPose(t);
    if (t >= 1) {
      intro = null; growFloor = 0;
      controls.minPolarAngle = controls.maxPolarAngle = ISO_POLAR; controls.minZoom = ISO_H0 / ISO_LEVELS[ISO_LEVELS.length - 1];
      controls.enabled = true; document.body.classList.remove('intro');
      emit('intro-end');
      if (SETTLE) { // namen/pins pas tonen als de panden in beeld staan (anders verschijnen ze, verspringen en vallen er weer weg); uiterlijk na 6 s
        const t0 = performance.now(); let calm = 0;
        const iv = setInterval(() => { calm = growing.size ? 0 : calm + 1; if (calm >= 3 || performance.now() - t0 > 6000) { clearInterval(iv); document.body.classList.remove('settle'); redraw(); } }, 250);
      }
    }
  }
  const SETTLE = !QS.has('nosettle'); // start rustiger: wolken wachten op de grote data, namen/pins wachten op de panden
  H.intro = () => !!intro;
  // wolkendek-dekking 0–1 voor iso/laden.js: dicht tijdens het wachten, breekt open tijdens de daling
  H.introCover = () => !intro ? 0 : !intro.go ? 1 : 1 - THREE.MathUtils.smoothstep((performance.now() - intro.go) / INTRO.dur, 0.3, 0.95);
  H.view = name => {
    const [x, y] = toRD(controls.target), sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    if (name === 'boven') H.flyTo(x, y, { dist: sph.radius, polar: 0.05 });
    else if (name === 'schuin') H.flyTo(x, y, { dist: sph.radius, polar: 0.95 });
    else if (name === 'noord') H.flyTo(x, y, { dist: sph.radius, azim: 0, ms: 600 });
    else if (name === 'thuis') H.flyTo(O[0], O[1], { dist: 1400, polar: 0.9, azim: 0.35 });
  };
  // ---------- Modussen: plat (kaart van boven), 3d (vrij), rond (rustig rond een punt draaien) ----------
  let mode = 'iso', idleT = 0; // iso = hoofdmodus en start altijd zo; plat/3d/rond bevroren (menu "Oud", geen nieuwe functies)
  const FOV = { plat: 12, '3d': 42, rond: 42, iso: 42 };
  let driveCam = null;
  const DRV_FAR = 450; H.DRV_FAR = DRV_FAR; // rijden: kijkafstand (m); daarachter niets tekenen, mist vanaf 45%
  const isoCam = () => camera === ortho || (!!driveCam && camera === driveCam); // iso-pijplijn (grond, omlijning, bewegende laag)
  const visHalf = () => camera === ortho ? isoHalf() : camera.position.distanceTo(controls.target) * Math.tan(persp.fov * Math.PI / 360);
  function useCam(cam) { // wisselen tussen perspectief en ortho met dezelfde zichtbare halve hoogte en kijkrichting
    if (camera === cam) return;
    const dir = camera.position.clone().sub(controls.target).normalize(), h = visHalf();
    if (cam === ortho) { ortho.zoom = ISO_H0 / h; ortho.updateProjectionMatrix(); cam.position.copy(controls.target).addScaledVector(dir, isoD()); }
    else cam.position.copy(controls.target).addScaledVector(dir, h / Math.tan(persp.fov * Math.PI / 360));
    camera = cam; controls.object = cam; cam.lookAt(controls.target);
  }
  function setLook(on) { // iso-look aan/uit (cel-shading, kleur per pand, kaartfilter, licht, omlijning in draw)
    iso = on; U.uIso.value = on ? 1 : 0; document.body.classList.toggle('iso', on); applyNight(); shadowDirty = true;
  }
  function applyMode(m, animate = true) {
    useCam(m === 'iso' ? ortho : persp); setLook(m === 'iso'); ribbonsForMode();
    const [x, y] = toRD(controls.target), r = camera.position.distanceTo(controls.target);
    const vis = visHalf(); // zichtbare halve hoogte gelijk houden bij andere lens
    const fov = FOV[m], far = animate ? vis / Math.tan(fov * Math.PI / 360) : r; // bij opstarten is de afstand al goed bewaard
    controls.autoRotate = false; clearTimeout(idleT);
    if (m === 'iso') {
      // slepen = schuiven (links én rechts), scrollen = zoomen; draaien alleen per kwartslag (Q/E, H.isoTurn)
      controls.enableRotate = false; controls.zoomToCursor = true; controls.dampingFactor = 0.12;
      controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
      controls.minPolarAngle = controls.maxPolarAngle = ISO_POLAR;
      controls.minDistance = 0; controls.maxDistance = Infinity;
      controls.minZoom = ISO_H0 / ISO_LEVELS[ISO_LEVELS.length - 1]; controls.maxZoom = ISO_H0 / ISO_LEVELS[0];
      const h = !animate ? ISO_LEVELS[1] : isoHalf(); // openen: altijd de één-na-dichtste stand (wens gebruiker; helemaal ingezoomd leek niet te laden)
      H.flyTo(x, y, { half: Math.min(ISO_H0 / controls.minZoom, Math.max(ISO_H0 / controls.maxZoom, h)), ms: animate ? 700 : 1 });
      redraw(); return;
    }
    camera.fov = fov; camera.far = m === 'plat' ? 150000 : 40000; camera.updateProjectionMatrix();
    controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
    controls.enableRotate = true; controls.zoomToCursor = true; controls.rotateSpeed = 1; controls.dampingFactor = 0.12;
    controls.minPolarAngle = 0; controls.maxPolarAngle = 1.45;
    controls.minDistance = m === 'plat' ? 120 : 25; controls.maxDistance = m === 'plat' ? 60000 : 15000;
    if (m === 'plat') {
      controls.enableRotate = false; controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
      controls.maxPolarAngle = 0.002;
      H.flyTo(x, y, { dist: far, polar: 0.001, azim: 0, ms: animate ? 700 : 1 });
    } else if (m === 'rond') {
      // links slepen = draaien (traag), rechts = schuiven; zoomen naar het midden, kijkhoek binnen rustige grenzen
      controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
      controls.zoomToCursor = false; controls.rotateSpeed = 0.35; controls.dampingFactor = 0.05;
      controls.minPolarAngle = 0.5; controls.maxPolarAngle = 1.25; controls.autoRotateSpeed = 0.5;
      H.flyTo(x, y, { dist: Math.min(far, 900), polar: 0.95, ms: animate ? 900 : 1 });
      idleT = setTimeout(() => { if (mode === 'rond') controls.autoRotate = true; }, animate ? 1000 : 10);
    } else H.flyTo(x, y, { dist: far, polar: animate ? 0.9 : undefined, ms: animate ? 700 : 1 });
    redraw();
  }
  H.setMode = m => { if (!FOV[m]) return; mode = m; if (m !== 'iso') for (const c of H.chunks.values()) { c.growDefer = false; H.startGrow(c); } try { localStorage.setItem('h3d.mode', m); } catch {} applyMode(m); emit('mode', m); };
  H.getMode = () => mode;
  H.spin = on => { clearTimeout(idleT); controls.autoRotate = !!on; redraw(); }; // rondleiding
  H.target = () => toRD(controls.target);
  H.azimuth = () => controls.getAzimuthalAngle();
  H.camera = () => camera; H.isoHalf = isoHalf;
  // pannen in iso = zuivere verschuiving op het scherm → labels/pins schuiven als laag mee i.p.v. elk beeld opnieuw plaatsen (labels.js, ui.js)
  // panRef() na volledig plaatsen; panShift(ref) → [dx, dy] px, of null als zoom/draaiing/venster veranderde (dan opnieuw plaatsen)
  const PSV = new THREE.Vector3();
  H.panRef = () => { if (!camera || camera !== ortho) return null; PSV.set(0, 0, 0).project(camera); return { x: PSV.x, y: PSV.y, z: camera.zoom, q: camera.quaternion.clone(), w: innerWidth, h: innerHeight }; };
  H.panShift = r => {
    if (!r || !camera || camera !== ortho || camera.zoom !== r.z || innerWidth !== r.w || innerHeight !== r.h || camera.quaternion.angleTo(r.q) > 1e-6) return null;
    PSV.set(0, 0, 0).project(camera); const d = [(PSV.x - r.x) / 2 * r.w, (r.y - PSV.y) / 2 * r.h];
    return Math.abs(d[0]) + Math.abs(d[1]) > 0.05 ? d : null; // niet bewogen (nieuwe pin, laag aan/uit) → gewoon opnieuw plaatsen
  };
  // ---------- Rijden (iso/drive.js): eigen perspectief-camera binnen de iso-look ----------
  const frameFns = new Set();
  H.addFrame = f => { frameFns.add(f); return () => frameFns.delete(f); }; // f(now, dt) → true = opnieuw tekenen
  H.poke = () => { inputT = performance.now(); }; // rijtoetsen tellen als invoer (verkeer niet pauzeren)
  H.driving = () => !!driveCam;
  H.setDriveCam = cam => {
    if (cam) {
      if (driveCam) return;
      fly = null; driveCam = cam; camera = cam; controls.enabled = false; KEYS.clear();
      setWallMask(WALL_ALL); ribbonsForMode(); document.body.classList.add('drive');
    } else {
      if (!driveCam) return;
      driveCam = null; camera = ortho; controls.enabled = true;
      setWallMask(isoWallMask()); ribbonsForMode(); document.body.classList.remove('drive');
    }
    shadowDirty = true; lastLod = 0; emit('drive', !!cam); redraw();
  };
  H.isoTurn = dir => { // iso: kwartslag draaien (dir −1 / +1)
    if (camera !== ortho) return;
    const [x, y] = toRD(fly ? fly.b : controls.target), th = fly ? fly.sb.theta : controls.getAzimuthalAngle();
    H.flyTo(x, y, { half: fly?.hb ?? isoHalf(), azim: snapAz(th) + dir * Math.PI / 2, ms: 450 });
    emit('turn', H.isoQuarter());
  };
  // kwartslag 0–3 (doel van een lopende draai telt al); 0 = camera zuidoost, kijkt naar noordwest
  H.isoQuarter = () => { const th = fly ? fly.sb.theta : controls.getAzimuthalAngle(); return ((Math.round((snapAz(th) - Math.PI / 4) / (Math.PI / 2)) % 4) + 4) % 4; };
  H.cameraDistance = () => camera.position.distanceTo(controls.target);

  const START = [196723, 322163]; // RD Pancratiuskerk (data/layers.js landmarks 'pancratius')
  function restoreView() {
    let v = null;
    try { v = JSON.parse(localStorage.getItem('h3d.view') || 'null'); } catch {}
    const [x, y] = START; // altijd bij de Pancratiuskerk (wens gebruiker); zoom/kijkhoek wel bewaard
    controls.target.copy(toWorld(x, y, 120));
    const sph = new THREE.Spherical(v?.d || 1400, v?.p ?? 0.9, v?.a ?? 0.35);
    savedZoom = v?.z;
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sph));
    controls.update();
  }
  let saveT = 0, savedZoom;
  function saveView() {
    clearTimeout(saveT);
    saveT = setTimeout(() => {
      const [x, y] = toRD(controls.target), s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      const o = camera === ortho, v = { x: Math.round(x), y: Math.round(y), d: Math.round(o ? isoHalf() / TAN21 : s.radius), p: +s.phi.toFixed(3), a: +s.theta.toFixed(3) };
      if (o) v.z = +ortho.zoom.toFixed(4); // iso: zoom; d = afstand bij de gewone lens
      try { localStorage.setItem('h3d.view', JSON.stringify(v)); } catch {}
    }, 500);
  }

  // ---------- Iso-nabewerking: omlijning uit normaal + diepte (2e render met NRM), dan op het scherm ----------
  let useMRT = false, rtC, rtN, RTS = {}, rtS = new THREE.Vector2(4, 4), NRM, post, postScene, postCam, pq, rtA, rtB, rtD, rtDN;
  H.useMRT = () => useMRT; H.meterEl = () => M.el; // iso/bench.js
  // H.addDynamic(obj): bewegend object (voertuigen, ballon …) op laag 1. Wordt los getekend (kleur + NRM) en in de omlijning op diepte over het
  // bewaarde scènebeeld gelegd → animatie kan 'post' teruggeven (geen hele scène-render). Alleen iso; werpt geen schaduw, niet aanklikbaar.
  const dyn = new Set();
  H.addDynamic = o => {
    if (!dyn.size) scene.traverse(x => { if (x.isLight) x.layers.enable(1); });
    o.traverse(x => x.layers.set(1)); scene.add(o); dyn.add(o); redraw(); return o;
  };
  // H.addPost({ material, order, enabled, still, timed }): (still = hangt niet van tijd/animatie af → mag gecachet worden; timed = tijdsafhankelijk, mag achter still-stappen; geen van beide = onbekend, nooit gecachet na zichzelf) extra beeldstap na de omlijning (alleen iso). material = THREE.ShaderMaterial met uniform tIn (vorig beeld, lineair);
  // vult indien aanwezig ook tN (RG32F: r = gepakte normaal → nrmUnpack uit H.NRM_GLSL, g = diepte; 0 = leeg), uRes (Vector2, px), uTime (s), uHalf (zichtbare halve hoogte, m).
  // before() (optioneel) = vlak vóór de stap aanroepen (bv. camera-uniforms bijwerken, ook bij beelden zonder animate-tik).
  // De laatste stap tekent op het scherm → fragment shader altijd eindigen met #include <colorspace_fragment>. enabled = false → overgeslagen.
  const posts = [];
  H.addPost = p => { posts.push(p); posts.sort((a, b) => (a.order || 0) - (b.order || 0)); redraw(); return p; };
  // H.addPreScene(fn(camera)): vlak vóór elke iso-scène-render (iso/ground.js tekent daar de grond-mesh in zijn eigen doel)
  const preScene = [];
  H.addPreScene = fn => { preScene.push(fn); redraw(); };
  const dbs = new THREE.Vector2(), clr = new THREE.Color();
  // kleur (sRGB8: 4 B/px i.p.v. 8 bij half-float; hardware codeert/decodeert, dus geen banden in donker; >1 wordt wel afgekapt)
  // + normaal/diepte (RG32F, zie NRM_GLSL); NearestFilter: gepakte normaal mag niet geïnterpoleerd worden
  const COL = { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace };
  function makeTargets() {
    const nOpt = { type: THREE.FloatType, format: THREE.RGFormat, colorSpace: THREE.NoColorSpace, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false };
    if (useMRT) { const c = new THREE.WebGLMultipleRenderTargets(4, 4, 2, COL), t = c.texture[1]; Object.assign(t, nOpt); delete t.depthBuffer; return { c, n: { texture: t, setSize() {} } }; }
    return { c: new THREE.WebGLRenderTarget(4, 4, COL), n: new THREE.WebGLRenderTarget(4, 4, nOpt) };
  }
  // iso-omlijning vraagt float32-doelen + highp in de fragmentshader (normaal zit exact in 24 bits gepakt, diepte in meters).
  // Veel telefoons kunnen dat niet → ruis → strepen. Dan iso zonder nabewerking (cel-look blijft, geen inktlijnen/wolken/tilt). ?nopost = forceren (test)
  let postOk = null;
  function canPost() {
    if (postOk !== null) return postOk;
    const gl = renderer.getContext(), hp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    postOk = !QS.has('nopost') && renderer.capabilities.isWebGL2 && !!gl.getExtension('EXT_color_buffer_float') && !!hp && hp.precision >= 23;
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
        fragmentShader: `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx;
          void main() { vec3 s = vec3(0.0); for (int i = 0; i < 4; i++) s += max(texture2D(tSrc, vUv + vec2(i < 2 ? -1.0 : 1.0, (i & 1) == 0 ? -1.0 : 1.0) * uPx).rgb - 0.9, 0.0);
            gl_FragColor = vec4(s * 0.25, 1.0); }` });
      glowBlur = new THREE.ShaderMaterial({ uniforms: { tSrc: { value: null }, uStep: { value: new THREE.Vector2() } }, vertexShader: VS, depthTest: false, depthWrite: false,
        fragmentShader: `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uStep;
          void main() { vec3 s = texture2D(tSrc, vUv).rgb * ${wt[0]};
            ${[1, 2, 3, 4].map(i => `s += (texture2D(tSrc, vUv + uStep * ${i}.0).rgb + texture2D(tSrc, vUv - uStep * ${i}.0).rgb) * ${wt[i]};`).join(' ')}
            gl_FragColor = vec4(s, 1.0); }` });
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
  function draw(fullDraw = true) {
    if (isoCam() && preScene.length && !zoomOn()) { mq('voor-scène'); for (const fn of preScene) fn(camera); mq(renderer.shadowMap.needsUpdate ? 'kleur+schaduw' : 'kleur'); } // meter: grond-pass e.d. apart
    if (!isoCam() || !canPost() || !useMRT) SC.ok = false;
    if (isoCam() && !canPost()) { camera.layers.enable(1); renderMsaa(); camera.layers.set(0); return; } // bewegende laag (verkeer) direct mee
    if (!isoCam()) { renderMsaa(); return; }
    if (!rtC) {
      // geen MSAA: omlijning dekt de randen (stap 9). Diepte heeft float32 nodig (half-float gaf streepruis); blenden op float32 vraagt EXT_float_blend
      useMRT = !QS.has('nomrt') && renderer.capabilities.isWebGL2 && !!renderer.getContext().getExtension('EXT_float_blend');
      RTS.f = makeTargets(); ({ c: rtC, n: rtN } = RTS.f);
      NRM =new THREE.ShaderMaterial({ // normaal (uit de afgeleiden) + diepte; bomen via instanceMatrix; groeiende panden (aPand/aGrow ontbreekt = 0 = staat al)
        uniforms: GU,
        vertexShader: `${GROW_GLSL} varying vec3 vMrtV; ${MRT_OFF} void main() { vec4 p = vec4(growB(position), 1.0);
          #ifdef USE_INSTANCING
          p = instanceMatrix * p;
          #endif
          vec4 mv = modelViewMatrix * p, mvPosition = mv; ${MRT_V} gl_Position = projectionMatrix * mv; }`,
        fragmentShader: 'varying vec3 vMrtV;' + MRT_OFF + NRM_GLSL + 'void main() { gl_FragColor = vec4(nrmPack(normalize(cross(dFdx(vMrtV), dFdy(vMrtV))), mrtOff() - vMrtV.z), 0.0, 1.0); }',
      });
      // tN/tDN highp: three r160 zet geen sampler-precisie → standaard lowp → telefoon (Mali e.d.) las de diepte als 16 bit → streeplijnen
      post = new THREE.ShaderMaterial({
        uniforms: { tC: { value: useMRT ? rtC.texture[0] : rtC.texture }, tN: { value: rtN.texture }, tSky: { value: skyTex }, tGlow: { value: null }, uGlowK: { value: 1.6 }, uMrt: { value: useMRT ? 1 : 0 }, uPd: { value: 0 }, uFog: { value: new THREE.Vector2() }, tD: { value: null }, tDN: { value: null }, uDyn: { value: 0 }, uRes: { value: new THREE.Vector2() }, uW: { value: 2 }, uDk: { value: 0 }, uK: { value: 0.85 }, uInk: { value: H.isoColors.ink }, uLine: U.uLine, uFilm: U.uFilm, uSat: U.uSat, uCon: U.uCon, uBri: U.uBri, uWarm: U.uWarm, uVib: U.uVib, uPost: { value: 0 }, uDbg: DBG_U,
          uSkyS: U.uSkyS, uSkyT: { value: 0 }, uCamR: { value: new THREE.Matrix3() }, uTanF: { value: new THREE.Vector2(1, 1) }, uSkL: U.uL, uSkH: U.uHor, uSkZ: U.uZen, uSkSun: U.uSunC, uSkN: U.uNight },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: `varying vec2 vUv; uniform sampler2D tC, tD, tSky${GLOW4 ? ', tGlow' : ''}; uniform highp sampler2D tN, tDN; uniform vec2 uRes; uniform float uW, uDk, uK, uDyn, uMrt, uLine, uFilm, uPd, uGlowK, uSat, uCon, uBri, uWarm, uVib, uPost; uniform vec2 uFog; uniform vec3 uInk; uniform vec2 uDbg;
          ${NRM_GLSL}
          ${SKY_DOME}
          ivec2 tq(highp sampler2D t, vec2 o) { return clamp(ivec2(gl_FragCoord.xy + o), ivec2(0), textureSize(t, 0) - 1); } // exacte pixel (vUv+o/uRes rondde op telefoons af → strepen)
          vec4 N(vec2 o) { ivec2 u = tq(tN, o); vec2 s = texelFetch(tN, u, 0).xy; // xyz = normaal, w = diepte
            if (uDyn > 0.5) { vec2 d = texelFetch(tDN, u, 0).xy; if (d.y > 0.0 && (s.y <= 0.0 || d.y < s.y)) s = d; }
            return vec4(nrmUnpack(s.x), s.y); }
          void main() {
            vec4 c = texture2D(tC, vUv);
            if (uMrt > 0.5 && c.a < 1.0) { c.rgb += skyC(vUv) * (1.0 - c.a); c.a = 1.0; } // MRT: lucht pas hier (achtergrond zou uitvoer 1 vullen)
            if (uDyn > 0.5) { vec2 s = texelFetch(tN, tq(tN, vec2(0.0)), 0).xy, d = texelFetch(tDN, tq(tDN, vec2(0.0)), 0).xy; if (d.y > 0.0 && (s.y <= 0.0 || d.y < s.y)) { vec4 dc = texture2D(tD, vUv); c.rgb = mix(c.rgb, dc.rgb, dc.a); } }
            vec4 n0 = N(vec2(0.0)), a = N(vec2(uW, 0.0)), b = N(vec2(-uW, 0.0)), d = N(vec2(0.0, uW)), e = N(vec2(0.0, -uW));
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
          }`,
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
    post.uniforms.tC.value = useMRT ? rtC.texture[0] : rtC.texture; post.uniforms.tN.value = rtN.texture;
    if (useMRT) { // één render: kleur (uitvoer 0, zonder lucht, leeg = alfa 0) + normaal/diepte (uitvoer 1)
      if (zoomDraw(fullDraw)) return;
      if (!fullDraw && scrollDraw()) { runPosts(); return; }
      renderMRT();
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
  function renderMRT() { // scène → rtC (kleur + normaal/diepte); daarna is rtC het anker voor scrollDraw
    const bg = scene.background; scene.background = null;
    renderer.getClearColor(clr); const ca = renderer.getClearAlpha(); renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(rtC); if (H.hideAll) camera.layers.set(7); renderer.render(scene, camera); if (H.hideAll) camera.layers.set(0); // H.hideAll = meten 'alles verborgen' (detail zet visible elke 400 ms terug)
    renderer.setClearColor(clr, ca); scene.background = bg; renderer.setRenderTarget(null);
    scAnchor();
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
        fragmentShader: 'varying vec2 vUv; uniform sampler2D tZ, tZ2; uniform float uS, uS2, uHas2, uK; uniform vec2 uOff, uOff2;\nvoid main() {\n vec3 c = texture2D(tZ, 0.5 + (vUv - 0.5) * uS + uOff).rgb;\n if (uHas2 > 0.5) {\n  vec2 v = 0.5 + (vUv - 0.5) * uS2 + uOff2, e = min(v, 1.0 - v); float d = min(e.x, e.y);\n  c = mix(c, texture2D(tZ2, v).rgb, step(0.0, d) * max(uK, smoothstep(0.0, 0.03, d)));\n }\n gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}' });
    }
    if (Z.rt.width !== W || Z.rt.height !== Hh) { Z.rt.setSize(W, Hh); Z.rt2.setSize(W, Hh); Z.fly = null; }
    if (Z.fly !== f) { // nieuwe zoomstap: referentie kiezen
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
  // ---------- perf-08 stap 1: scrollend tekenen bij iso-pannen ----------
  // Ortho + zelfde draaiing/zoom: pannen = het beeld schuift. Vorig beeld (MRT: kleur + normaal/diepte) op hele pixels verschoven kopiëren
  // en alleen de nieuw onthulde strook/stroken tekenen; setViewOffset → culling werkt ook op de strook (minder hoekpunten).
  // Diepte (G) = afstand tot de camera → bij kopiëren corrigeren met de verschuiving langs de kijkrichting.
  // Volledig tekenen bij alles wat via redraw() loopt (laden, groeien, licht, schaduwkaart vers …) en bij stilstand. ?noscroll = uit.
  const SC = { ok: false, pos: new THREE.Vector3(), q: new THREE.Quaternion(), m: new THREE.Matrix4(), zoom: 0, w: 0, h: 0, near: 0, far: 0 };
  let rtC2 = null, scMat = null, scam = null;
  const scR = new THREE.Vector3(), scU = new THREE.Vector3(), scF = new THREE.Vector3(), scD = new THREE.Vector3(), scP = new THREE.Vector3();
  function scAnchor() {
    SC.ok = camera === ortho && !QS.has('noscroll'); if (!SC.ok) return;
    camera.updateMatrixWorld();
    SC.pos.copy(camera.position); SC.q.copy(camera.quaternion); SC.m.copy(camera.matrixWorld);
    SC.zoom = camera.zoom; SC.w = rtC.width; SC.h = rtC.height; SC.near = camera.near; SC.far = camera.far;
  }
  function scrollDraw() { // true = rtC bijgewerkt door schuiven + stroken; false = volledig tekenen
    if (!SC.ok || camera !== ortho || renderer.shadowMap.needsUpdate) return false;
    if (camera.zoom !== SC.zoom || rtC.width !== SC.w || rtC.height !== SC.h || camera.near !== SC.near || camera.far !== SC.far || camera.quaternion.angleTo(SC.q) > 1e-7) return false;
    const W = SC.w, Hh = SC.h, ppx = Hh / ((ortho.top - ortho.bottom) / ortho.zoom);
    scR.setFromMatrixColumn(SC.m, 0).normalize(); scU.setFromMatrixColumn(SC.m, 1).normalize(); scF.setFromMatrixColumn(SC.m, 2).normalize().negate();
    scD.subVectors(camera.position, SC.pos);
    const px = scD.dot(scR) * ppx, py = scD.dot(scU) * ppx, sx = Math.round(px), sy = Math.round(py);
    if (Math.abs(sx) > W / 3 || Math.abs(sy) > Hh / 3) return false; // grote sprong: volledig is even duur
    // nieuw anker = echte camera min de restverschuiving (< ½ px) → stroken vallen exact op het pixelraster van de kopie
    scP.copy(camera.position).addScaledVector(scR, -(px - sx) / ppx).addScaledVector(scU, -(py - sy) / ppx);
    const dz = scD.subVectors(scP, SC.pos).dot(scF);
    mq('scroll');
    if (!scMat) scMat = new THREE.ShaderMaterial({
      uniforms: { tA: { value: null }, tB: { value: null }, uOff: { value: new THREE.Vector2() }, uDz: { value: 0 } },
      vertexShader: '#include <common>\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `#include <common>
        uniform sampler2D tA; uniform highp sampler2D tB; uniform vec2 uOff; uniform float uDz;
        void main() {
          ivec2 p = ivec2(gl_FragCoord.xy) + ivec2(uOff), sz = textureSize(tA, 0);
          if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, sz))) { gl_FragColor = vec4(0.0); gNrm = vec4(0.0); return; }
          gl_FragColor = texelFetch(tA, p, 0);
          vec2 n = texelFetch(tB, p, 0).xy; if (n.y > 0.0) n.y = max(n.y - uDz, 1e-3);
          gNrm = vec4(n, 0.0, 1.0);
        }`,
      depthTest: false, depthWrite: false,
    });
    if (!rtC2) rtC2 = makeTargets().c;
    if (rtC2.width !== W || rtC2.height !== Hh) rtC2.setSize(W, Hh);
    const u = scMat.uniforms; u.tA.value = rtC.texture[0]; u.tB.value = rtC.texture[1]; u.uOff.value.set(sx, sy); u.uDz.value = dz;
    pq.material = scMat; renderer.setRenderTarget(rtC2); renderer.render(postScene, postCam); pq.material = post;
    // onthulde stroken (GL-coördinaten, y omhoog): camera naar rechts (sx > 0) → rechts nieuw; omhoog (sy > 0) → boven nieuw
    const strips = [];
    if (sx) strips.push(sx > 0 ? [W - sx, 0, sx, Hh] : [0, 0, -sx, Hh]);
    if (sy) strips.push(sy > 0 ? [0, Hh - sy, W, sy] : [0, 0, W, -sy]);
    if (strips.length) {
      if (!scam) scam = ortho.clone();
      scam.copy(camera); scam.position.copy(scP); scam.updateMatrixWorld();
      const bg = scene.background; scene.background = null;
      renderer.getClearColor(clr); const ca = renderer.getClearAlpha(); renderer.setClearColor(0x000000, 0);
      for (const [x, y, w, h] of strips) {
        scam.setViewOffset(W, Hh, x, Hh - y - h, w, h);
        rtC2.viewport.set(x, y, w, h); rtC2.scissor.set(x, y, w, h); rtC2.scissorTest = true;
        renderer.setRenderTarget(rtC2); renderer.render(scene, scam);
      }
      scam.clearViewOffset();
      rtC2.viewport.set(0, 0, W, Hh); rtC2.scissor.set(0, 0, W, Hh); rtC2.scissorTest = false;
      renderer.setClearColor(clr, ca); scene.background = bg;
    }
    renderer.setRenderTarget(null);
    const t = rtC; rtC = rtC2; rtC2 = t;
    RTS.f = { c: rtC, n: rtN = { texture: rtC.texture[1], setSize() {} } };
    post.uniforms.tC.value = rtC.texture[0]; post.uniforms.tN.value = rtN.texture;
    SC.pos.copy(scP);
    return true;
  }
  // nabewerking los: ook zonder nieuwe scène-render (rtC/rtN hergebruiken) als alleen een post-animatie (wolken) verandert
  function runPosts(out = null) { // out = eindresultaat in een doel i.p.v. op het scherm (zoomDraw)
    const fresh = postFresh; postFresh = false; // true = net een scène-render/scroll (draw); false = losse tik (wolken e.d.) → gecachte stappen + gloed hergebruiken
    // bewegende laag (laag 1): klein, dus goedkoop; alleen als er iets zichtbaar is
    let dynOn = false; for (const o of dyn) if (o.visible) { dynOn = true; break; }
    if (dynOn) {
      mq('bewegend');
      if (!rtD) {
        ({ c: rtD, n: rtDN } = makeTargets());
      }
      if (rtD.width !== dbs.x || rtD.height !== dbs.y) { rtD.setSize(dbs.x, dbs.y); rtDN.setSize(dbs.x, dbs.y); }
      const bg = scene.background, sm = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false;
      renderer.getClearColor(clr); const ca = renderer.getClearAlpha();
      scene.background = null; renderer.setClearColor(0x000000, 0); camera.layers.set(1);
      renderer.setRenderTarget(rtD); renderer.render(scene, camera);
      if (!useMRT) { scene.overrideMaterial = NRM; renderer.setRenderTarget(rtDN); renderer.render(scene, camera); scene.overrideMaterial = null; }
      camera.layers.set(0); renderer.setClearColor(clr, ca); scene.background = bg; renderer.shadowMap.needsUpdate = sm;
      renderer.setRenderTarget(null);
      post.uniforms.tD.value = useMRT ? rtD.texture[0] : rtD.texture; post.uniforms.tDN.value = rtDN.texture;
    }
    post.uniforms.uDyn.value = dynOn ? 1 : 0;
    // lijndikte/-sterkte naar zoom (pixels per meter): ver uit dun en zachter (kleine panden verdrinken anders in inkt), middenin 2 px, dichtbij weer fijn
    const ppm = dbs.y / (2 * isoHalf());
    // uW altijd 1: symmetrisch bemonsterd → lijn ±2 px; uW 2 gaf ±4 px (te dik bij startzoom)
    post.uniforms.uRes.value.copy(rtS); const dk = inkW > 1 && (driveCam || ppm >= 4) ? 1 : 0; post.uniforms.uW.value = dk ? 2 : 1; post.uniforms.uDk.value = dk; // Dikke lijnen alleen dichtbij (dichtste stand / rijden), dan zwart en vol (gebruiker 0.9.2-test5: ver weg te zwaar) // uRes = maat van rtN (kleiner tijdens bewegen)
    post.uniforms.uK.value = driveCam ? 0.75 : 0.85 * Math.min(1, 0.4 + ppm * 0.3); post.uniforms.uPd.value = driveCam ? 1 : 0; post.uniforms.uPost.value = iso ? 1 : 0; post.uniforms.uFog.value.set(driveCam ? DRV_FAR * 0.45 : 0, driveCam ? DRV_FAR * 0.95 : 0);
    if (driveCam) { const pu = post.uniforms, tf = Math.tan(camera.fov * Math.PI / 360); pu.uCamR.value.setFromMatrix4(camera.matrixWorld); pu.uTanF.value.set(tf * camera.aspect, tf); pu.uSkyT.value = performance.now() / 1000; } // lucht bij rijden (SKY_DOME)
    let on = posts.filter(p => p.enabled !== false && (!driveCam || p.drive)); for (const p of on) p.before?.(); // rijden: wolken/tilt/papier gaan uit van de iso-camera
    if (GLOW4) { if (U.uFilm.value > 0.5) { if (fresh || !glowHave) makeGlow(); } else glowHave = false; } // 92
    // 82: stappen die niet van de tijd afhangen ({ still: true } bij H.addPost) → resultaat gecachet (rtK); bij een tik met alleen postDirty alleen de rest opnieuw.
    // { timed: true } = tijdsafhankelijk (wolken), mag achter de still-stappen (tilt) komen: wolkschaduw is zacht + vermenigvuldigend, dus gelijkwaardig vóór/ná tilt.
    // Stap zonder vlag (bv. iso/laden.js) = onbekend → volgorde blijft, alleen de omlijning (en still-stappen direct erachter) wordt gecachet. Bewegende laag (dynOn) → geen cache.
    if (SPLIT && !on.some(p => !p.still && !p.timed)) on = [...on.filter(p => p.still), ...on.filter(p => p.timed)];
    const steps = [post, ...on.map(p => p.material)];
    let k = 0; if (SPLIT && !dynOn) { k = 1; for (const p of on) { if (!p.still) break; k++; } if (k >= steps.length) k = steps.length - 1; }
    if (steps.length > 1) {
      if (!rtA) { rtA = new THREE.WebGLRenderTarget(4, 4, Object.assign({ depthBuffer: false }, COL)); rtB = rtA.clone(); }
      if (rtA.width !== dbs.x || rtA.height !== dbs.y) { rtA.setSize(dbs.x, dbs.y); rtB.setSize(dbs.x, dbs.y); }
      if (k) { if (!rtK) rtK = rtA.clone(); if (rtK.width !== dbs.x || rtK.height !== dbs.y) rtK.setSize(dbs.x, dbs.y); }
    }
    const run = (i, to, from) => {
      const m = steps[i]; mq(i ? 'post ' + (m.name || i) : 'omlijning');
      if (i) { const u = m.uniforms; if (u.tIn) u.tIn.value = from.texture; if (u.tN) u.tN.value = rtN.texture; if (u.tDN) { u.tDN.value = dynOn ? rtDN.texture : null; u.uDyn.value = dynOn ? 1 : 0; } if (u.uFog) u.uFog.value.copy(post.uniforms.uFog.value); if (u.uRes) u.uRes.value.copy(dbs); if (u.uTime) u.uTime.value = performance.now() / 1000; if (u.uHalf) u.uHalf.value = isoHalf(); if (u.uMove) u.uMove.value = moveNow ? 1 : 0; }
      pq.material = m; renderer.setRenderTarget(to); renderer.render(postScene, postCam);
    };
    let src = null, dst = rtA;
    if (k) {
      const key = on.map(p => p.material.id).join() + [k, dbs.x, dbs.y, moveNow, driveCam, isoHalf()].join('|');
      if (fresh || key !== kKey) { let s = null, d = rtA; for (let i = 0; i < k; i++) { const to = i === k - 1 ? rtK : d; run(i, to, s); s = to; d = d === rtA ? rtB : rtA; } kKey = key; }
      src = rtK;
    }
    for (let i = k; i < steps.length; i++) { run(i, i === steps.length - 1 ? out : dst, src); src = dst; dst = dst === rtA ? rtB : rtA; }
    pq.material = post; renderer.setRenderTarget(null);
  }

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
      const gl = renderer.getContext(); M.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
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
      `GPU ${gpu == null ? (M.ext ? '–' : 'n.v.t. (geen timer-query)') : f(gpu) + ' ms/beeld: ' + ge.map(([k, v]) => k + ' ' + f(v / gn)).join(' · ')}`,
      `draw calls ${M.calls} · driehoeken ${(M.tris / 1e6).toFixed(2)} M · schaduwkaart ${M.shadow}× ververst`,
      `modus ${camera === ortho ? 'iso (' + (sz.y / (2 * isoHalf())).toFixed(2) + ' px/m)' : 'persp'} · ${sz.x}×${sz.y} px (pr ${renderer.getPixelRatio()}) · posts ${posts.filter(p => p.enabled !== false).length} · bewegend ${dn} · animaties ${anims.size}${Object.keys(M.af).length ? ' (hele beelden/s: ' + Object.entries(M.af).map(([k, v]) => k + ' ' + f(v / sec)).join(', ') + ')' : ''}`,
      `shaders ${ri.programs.length} · geometrieën ${ri.memory.geometries} · texturen ${ri.memory.textures}`,
      H.benchInfo ? H.benchInfo() : '', // iso/bench.js: Hz · MRT · float_blend · browser
      'P = sluiten · Shift+P = continu tekenen aan/uit',
    ].join('\n');
    Object.assign(M, { af: {}, last: now, raf: 0, full: 0, post: 0, shadow: 0, cpu: 0, cpuMax: 0, tick: 0, gpu: {} }); M.gpuF.clear();
  }
  addEventListener('keydown', meterKey);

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
  const PRECOMP = !QS.has('noprecomp'), A3 = !QS.has('noa3'), pcSeen = new Set(), pcHold = new THREE.Object3D(); let pcBusy = false;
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
  const SHSPREAD = !QS.has('noshspread'); let SP = null, shSpare = null, shScene = null, shCam = null, shRT = null;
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
  // ---------- Toetsen: pijltjes / WASD = schuiven over de grond (t.o.v. de kijkrichting), Shift = 3× sneller ----------
  // Snelheid naar zoom: ±0,9 beeldhoogte per seconde. Q/E/+/− zitten in ui.js.
  const KEYS = new Set(), KMAP = { ArrowUp: 'f', w: 'f', ArrowDown: 'b', s: 'b', ArrowLeft: 'l', a: 'l', ArrowRight: 'r', d: 'r' };
  let keyT = 0;
  addEventListener('keydown', e => {
    if (e.target.closest?.('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = KMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (!k) return;
    e.preventDefault(); KEYS.add(k); redraw();
  });
  addEventListener('keyup', e => { const k = KMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (k) KEYS.delete(k); });
  addEventListener('blur', () => KEYS.clear());
  const kF = new THREE.Vector3(), kR = new THREE.Vector3(), kUp = new THREE.Vector3(0, 1, 0);
  let kFast = false;
  addEventListener('keydown', e => { kFast = e.shiftKey; }); addEventListener('keyup', e => { kFast = e.shiftKey; });
  function keyPan(now) {
    const dt = Math.min(0.1, (now - (keyT || now)) / 1000); keyT = now;
    if (!KEYS.size || fly || intro || !controls.enabled) return;
    const fx = (KEYS.has('f') ? 1 : 0) - (KEYS.has('b') ? 1 : 0), rx = (KEYS.has('r') ? 1 : 0) - (KEYS.has('l') ? 1 : 0);
    if (!fx && !rx) return;
    camera.getWorldDirection(kF); kF.y = 0;
    if (kF.lengthSq() < 1e-6) kF.set(-Math.sin(controls.getAzimuthalAngle()), 0, -Math.cos(controls.getAzimuthalAngle())); // recht van boven (plat)
    kF.normalize(); kR.crossVectors(kF, kUp);
    const half = camera === ortho ? isoHalf() : camera.position.distanceTo(controls.target) * Math.tan(camera.fov * Math.PI / 360);
    const sp = 1.8 * half * (kFast ? 3 : 1) * dt / Math.hypot(fx, rx);
    const d = kF.multiplyScalar(fx * sp).addScaledVector(kR, rx * sp);
    controls.target.add(d); camera.position.add(d);
    controls.autoRotate = false;
  }
  // perf 85 (?nocap = uit): 120 Hz-scherm (gemeten uit rAF-afstand ≥ ±95 Hz) tijdens bewegen/groeien/intro max ±60 beelden/s; Retina iso PR 1,25 i.p.v. 1,5
  const CAP = !QS.has('nocap'); let rafDt = 16.7, rafLast = 0, capLast = 0;
  const DRAWS = { full: 0, part: 0, post: 0 }; H.draws = () => DRAWS; // B0: tellers (scène-render heel/deel, alleen posts) → beelden/s bij stilstand
  function loop(now) {
    requestAnimationFrame(loop);
    if (CAP) {
      const d = now - rafLast; rafLast = now; if (d > 2 && d < 40) rafDt += (d - rafDt) * 0.05;
      if (rafDt < 10.5 && (moveNow || growing.size || intro) && now - capLast < 15) return;
      capLast = now;
    }
    if (M.on) { M.raf++; M.tick0 = performance.now(); meterShow(now); if (M.stress) dirty = full = true; }
    const dt = Math.min(100, now - (lastT || now)); lastT = now;
    if (night !== nightGoal) { // licht rustig laten overgaan (±2 s)
      night += Math.sign(nightGoal - night) * Math.min(Math.abs(nightGoal - night), dt / 2000);
      applyNight(); dirty = full = true;
    }
    if (fly) {
      const t = Math.min(1, (now - fly.t0) / fly.ms), e = ease(t);
      controls.target.lerpVectors(fly.a, fly.b, e);
      const s = new THREE.Spherical(fly.sa.radius + (fly.sb.radius - fly.sa.radius) * e, fly.sa.phi + (fly.sb.phi - fly.sa.phi) * e, fly.sa.theta + (fly.sb.theta - fly.sa.theta) * e);
      // boog: halverwege iets hoger als het ver is
      const far = fly.arc ? fly.a.distanceTo(fly.b) : 0; s.radius += Math.sin(Math.PI * e) * Math.min(far * 0.5, 2500);
      if (camera === ortho) { // iso: zoom i.p.v. afstand (zelfde boog: halverwege verder uit)
        const h = fly.ha + (fly.hb - fly.ha) * e + Math.sin(Math.PI * e) * Math.min(far * 0.5, 2500) * TAN21;
        ortho.zoom = ISO_H0 / h; ortho.updateProjectionMatrix(); s.radius = isoD(h);
      }
      camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(s));
      camera.lookAt(controls.target);
      if (t >= 1) fly = null;
      dirty = true;
    }
    if (intro && area) { introStep(now); dirty = full = true; }
    for (const f of frameFns) if (f(now, dt)) { dirty = full = true; why('addFrame'); } // iso/drive.js e.d.: elk scherm-beeld
    keyPan(now); glideStep(now);
    const ctl = controls.update();
    // OrbitControls meldt bij ortho (iso) élke update als veranderd (zoomChanged) → zelf vergelijken, anders tekent iso eindeloos en is nooit 'stil'
    const moved = ctl && (camera.position.distanceToSquared(lastCP) > 1e-8 || controls.target.distanceToSquared(lastCT) > 1e-8 || camera.zoom !== lastZ);
    lastCP.copy(camera.position); lastCT.copy(controls.target); lastZ = camera.zoom;
    if (moved) dirty = true;
    if ((moved && !controls.autoRotate && !driveCam) || fly || intro) moveT = now; // rijden telt niet als 'bewegen' (anders bevriest de schaduw onderweg) // slepen/zoomen/vliegen (rustig ronddraaien telt niet)
    const moving = now - moveT < 250;
    if (moving !== moveNow) { moveNow = moving; dirty = full = true; if (!moving) { lastLod = 0; emit('still'); } } // stilstand: scherp + detail/tegels/grond bijwerken
    // iso: canvas blijft op max 1,5 (omlijning + nabewerking zijn per pixel); kleiner tekenen tijdens bewegen gebeurt in draw() → geen canvas-herallocatie
    const prW = zuinigNow() ? 1 : isoCam() ? Math.min(PR, CAP && devicePixelRatio >= 2 ? 1.25 : 1.5) : moving ? PR_MOVE : PR; // Zuinig: altijd 1 (scherp scherm = tot 4× minder pixels)
    // traag? tijdens slepen/zoomen (niet de intro) beelden per seconde tellen; 4 s gemiddeld < 20/s → één keer 'slow' (ui.js stelt Zuinig voor)
    if (moving && moveNow && !intro && !zuinigNow() && !slowSaid && !document.hidden) { slowT += dt; slowN++; if (slowT > 4000) { if (slowN * 1000 / slowT < 20) { slowSaid = true; emit('slow', Math.round(slowN * 1000 / slowT)); } slowT = slowN = 0; } }
    if (renderer.getPixelRatio() !== prW) { renderer.setPixelRatio(prW); dirty = full = true; }
    if (!area) return;
    // doel volgt het terrein (anders draai je om een punt in de lucht of onder de grond)
    if (!fly && !driveCam) {
      const [x, y] = toRD(controls.target), gh = heightAt(x, y), d = gh - controls.target.y;
      if (Math.abs(d) > 0.3) { controls.target.y += d * 0.25; camera.position.y += d * 0.25; dirty = true; }
    }
    updateTextures(now);
    loadTick(now);
    if (growing.size) { // panden groeien: elk scherm-beeld tekenen (vloeiender dan de 20/s-tik); klaar → schaduw aan
      const t = nowS(); GU.uGT.value = t; GU.uGOn.value = 1; dirty = full = true;
      for (const c of growing) if (t >= c.growEnd) growDone(c);
    } else if (GU.uGOn.value && !growWaitN) { GU.uGOn.value = 0; dirty = full = true; }
    if (grownQ.length) runGrownQ();
    { const e = GU.uEra.value; if (e.z !== eraGoal) { const st = Math.min(0.05, (now - (eraT || now)) / 1000) / ERA_T; e.z = eraGoal ? Math.min(1, e.z + st) : Math.max(0, e.z - st); dirty = full = true; if (e.z === eraGoal) shadowDirty = true; } eraT = now; }
    if (treeFadeEnd) { const t = nowS(); TREE_U.uTT.value = Math.min(t, treeFadeEnd); dirty = full = true; if (t >= treeFadeEnd) treeFadeEnd = 0; }
    if (selMesh) { // knipperen: 3 s, daarna rustig
      const t = (now - pulseT0) / 1000;
      const o = t < 3 ? 0.15 + 0.4 * (0.5 + 0.5 * Math.sin(t * 7)) : 0.3;
      if (Math.abs(o - MAT.sel.opacity) > 0.005) { MAT.sel.opacity = o; dirty = full = true; }
    }
    if (anims.size && !document.hidden && awake && now - inputT < IDLE_MS && now - animT >= animMs() - 4) { // −4: rAF-jitter, anders valt 50 ms soms op 67 // na 2 min zonder invoer: wolken/ballon/verkeer pauzeren
      const adt = Math.min(200, now - (animT || now)); animT = now;
      const amb = ambientOff(now);
      for (const f of anims) {
        if (amb && AMBIENT.has(f.src)) continue;
        const r = f(now, adt);
        if (r === false) anims.delete(f); else if (r === 'post') postDirty = true; else if (r !== 'none') { dirty = full = true; why('anim ' + (f.src || f.name || '?')); if (M.on) M.af[f.src || f.name || '?'] = (M.af[f.src || f.name || '?'] || 0) + 1; }
      }
    }
    if (SP) { // 1b: schaduwkaart in delen; bewegen = afbreken (bij de volgende stilstand opnieuw)
      if (moving || !sun.castShadow || driveCam) { SP = null; shadowDirty = true; }
      else if (shStep()) {
        const old = sun.shadow; sun.shadow = SP.sh; shSpare = old;
        if (SH_XF && old.map) { U.tShOld.value = old.map.texture; U.uShOP.value = U.uPerM.value; U.uShOD.value = U.uDR.value; U.uShO.value = 0; shXfT = now; } // kruisvervagen: oude kaart blijft tot de volgende ronde in shSpare staan
        U.uPerM.value = SP.perM; U.uDR.value = SP.dr; SP = null;
        // omrekening nieuw → oud kader + infaden nieuw gebied meteen (vóór dit beeld), niet pas in het shFadeGo-blok ná draw: anders las het eerste beeld
        // de oude kaart met de omrekening van de vorige ronde (= verschoven schaduw op volle sterkte → flits na elke stop, 0.9.2-test2)
        U.uShX.value.copy(old.matrix).multiply(shInv.copy(sun.shadow.matrix).invert()); U.uShT.value = shCovers(old.matrix) ? 1 : 0;
        shFadeOld = old.matrix.clone(); shFadeGo = true; dirty = full = true;
      }
    }
    if (!dirty) {
      if (postDirty && isoCam() && rtC) { postDirty = false; DRAWS.post++; mBegin(false); runPosts(); mEnd(false); } // ±1 schermvullende pass per stap i.p.v. 2 scène-renders
      return;
    }
    const fullDraw = full; dirty = false; postDirty = false; full = false; DRAWS[fullDraw ? 'full' : 'part']++;
    const dist = camera.position.distanceTo(controls.target);
    if (camera === ortho) { // camera ver genoeg achter het doel dat de onderrand + panden binnen near vallen
      const h = isoHalf(), D = isoD(h);
      if (Math.abs(dist - D) > 1) camera.position.sub(controls.target).setLength(D).add(controls.target);
      camera.near = Math.max(1, D - 2.5 * h - 800); camera.far = D + 6 * h + 8000; camera.updateProjectionMatrix();
      U.uEye.value.copy(camera.position).sub(controls.target).setLength(h / TAN21).add(controls.target);
    } else if (camera === driveCam) {
      U.uEye.value.copy(camera.position);
    } else {
      camera.near = Math.max(1, Math.min(40, dist / 150)); camera.updateProjectionMatrix();
      U.uEye.value.copy(camera.position);
    }
    // zon + schaduwkader rond het doel, grootte naar zoom
    isoSun();
    const S = shadowExt();
    // A2: iso op stand 700/2200 = gebakken zonschaduw (schaduwkaart niet bijwerken); dichterbij scherpe live schaduw. Contactschaduw in iso altijd (zodra gebakken)
    const bk = bakedFor(isoHalf()); // ?nobaked = A/B live schaduw; // rijden: altijd scherpe live schaduw
    if (bk !== U.uBaked.value) { U.uBaked.value = bk; if (!bk) shadowDirty = true; }
    U.uBkAO.value = iso && U.uBk.value && fxOn.ao && !zuinigNow() ? 1 : 0; // Zuinig: geen contactschaduw (±6,5 ms GPU per beeld)
    // rijden: kader ligt vóór de auto; schaduwkaart (= hele stad nog eens tekenen) pas opnieuw als het zichtbare stuk (auto + DRV_SH m vooruit) er bijna uit valt
    // → rechtdoor rijden ±1× per 250–300 m, bocht van ±90° = 1×. Iso: per 20 m van het doel (zoals altijd)
    let key = Math.round(controls.target.x / 20) + ',' + Math.round(controls.target.z / 20) + ',' + Math.round(S / 50);
    if (!driveCam && camera === ortho && shadowKey && !QS.has('shclose') && isoHalf() < ISO_LEVELS[1] - 1) { // dichtste stand: kaart van de stand ervoor houden zolang het beeld binnen dat kader valt
      const fr = sun.shadow.camera.right, vr = Math.max(isoHalf() * ortho.right / ISO_H0, isoHalf() * 2.2);
      if (fr <= S * 1.05 && Math.hypot(controls.target.x - shC.x, controls.target.z - shC.z) + vr < fr - 20) key = shadowKey;
    }
    if (driveCam) {
      camera.getWorldDirection(shFw); shFw.y = 0; if (shFw.lengthSq() < 1e-6) shFw.set(0, 0, -1); shFw.normalize();
      const p = camera.position, r = S - 20, ax = p.x + shFw.x * DRV_SH - shC.x, az = p.z + shFw.z * DRV_SH - shC.z, bx = p.x - shC.x, bz = p.z - shC.z;
      const ok = ax * ax + az * az < r * r && bx * bx + bz * bz < (r - 30) * (r - 30);
      key = 'drv' + Math.round(S / 50); // zelfde sleutel = niet bijwerken; net ingestapt of kader te klein → andere sleutel
      if (!ok) shadowDirty = true;
    }
    if (!moving && !bk && (shadowDirty || key !== shadowKey)) { // tijdens bewegen blijft de schaduwkaart staan
      shadowDirty = false; shadowKey = key;
      // 1b: gespreid (zie shStep): de nieuwe kaart komt in delen in een tweede schaduw-object; de vorige blijft zichtbaar tot hij klaar is
      const spread = SHSPREAD && shHad && sun.castShadow && sun.visible && !driveCam && !!sun.shadow.map, live = sun.shadow;
      U.uShO.value = 1; // shSpare (= kaart van het kruisvervagen) wordt zo overschreven
      if (spread) { if (!shSpare) { shSpare = live.clone(); shSpare.blurSamples = live.blurSamples; } sun.shadow = shSpare; }
      else { SP = null; renderer.shadowMap.needsUpdate = true;
        shFadeOld = shHad ? sun.shadow.matrix.clone() : null; shFadeGo = true; } // matrix van de vorige kaart (verse kaart overschrijft hem in draw)
      const dx = controls.target.x - shLast.x, dz = controls.target.z - shLast.z; // schuifrichting sinds vorige stilstand (klein = vorige houden)
      if (shKeep && dx * dx + dz * dz > 400) shDir.set(dx, 0, dz).normalize();
      shKeep = true; shLast.copy(controls.target);
      if (driveCam) { shC.copy(camera.position).addScaledVector(shFw, S - 100); shC.y = controls.target.y; } // auto ±100 m van de achterrand, rest vooruit
      else shC.copy(controls.target).addScaledVector(shDir, S * SH_AHEAD);
      sun.target.position.copy(shC);
      // dieptebereik krap om het kader: bias in meters i.p.v. vast 0,0004 × 5900 m (= 2,4 m → schaduw 'zweefde' los naast het pand)
      const R = S * 1.5 + 600, tx = 2 * S / sun.shadow.mapSize.x;
      sun.position.copy(shC).add(SUN_DIR.clone().normalize().multiplyScalar(R + 100));
      { const sc = sun.shadow.camera; sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.near = 100; sc.far = 2 * R + 100; sc.updateProjectionMatrix(); }
      sun.shadow.bias = -(0.12 + tx * 0.5) / (2 * R); sun.shadow.normalBias = Math.min(1.5, 0.15 + tx * 0.4);
      if (spread) { // werpers meteen rond het nieuwe kader (anders 400 ms later nóg een kaart), daarna stap voor stap tekenen
        SP = { sh: shSpare, perM: 1 / (2 * S), dr: 2 * R, groups: null, lights: null, i: 0 }; sun.shadow = live;
        updateDetail(); lastLod = now; shadowDirty = false;
      } else { U.uPerM.value = 1 / (2 * S); U.uDR.value = 2 * R; }
    } else if (moving) dirty = true; // blijven tekenen tot stilstand, dan één keer met verse schaduw
    if (iso) { scene.fog.near = 1e7; scene.fog.far = 2e7; }
    else { scene.fog.near = Math.max(4000, dist * 2.5); scene.fog.far = scene.fog.near + 12000; }
    mBegin(true);
    draw(fullDraw);
    if (shFadeGo) { // schaduwkaart is net ververst: nieuw gebied (buiten vorig kader) ±0,7 s laten opkomen, zoals de panden groeien
      shFadeGo = false; shHad = true;
      if (shFadeOld) U.uShX.value.copy(shFadeOld).multiply(shInv.copy(sun.shadow.matrix).invert()); else U.uShX.value.makeTranslation(9, 9, 0);
      U.uShT.value = shFadeOld && shCovers(shFadeOld) ? 1 : 0; shFadeT = now;
    }
    if (U.uShT.value < 1) { U.uShT.value = Math.min(1, (now - shFadeT) / 700); full = dirty = true; }
    if (U.uShO.value < 1) { const t = Math.min(1, (now - shXfT) / SH_XF_MS); U.uShO.value = t < 1 ? t * t * (3 - 2 * t) : 1; full = dirty = true; }
    saveView();
    emit('frame');
    mEnd(true);
  }

  // ---------- Lagen (data/layers.js): water, spoor, snelwegen als linten op het terrein; labels/bekende gebouwen in labels.js/ui.js ----------
  const layerOn = { straten: 1, wijken: 1, water: 1, spoor: 1, wegen: 1, bomen: 1, gebouwen: 1, paden: 1, mijn: 0 }; // paden/mijn: iso/looks.js
  try { Object.assign(layerOn, JSON.parse(localStorage.getItem('h3d.layers') || '{}')); } catch {}
  layerOn.mijn = 0; // mijnlaag start altijd uit (aanzetten geldt alleen voor deze sessie)
  // effecten aan/uit (menu's Sfeer/Stad in ui.js); elk iso-bestand leest H.fxOn(k) en luistert naar 'fx'
  // zuinig = geen effect maar een stand: gedeelde animatietik 10/s i.p.v. 20/s, water stil, geen contactschaduw (standaard uit)
  // inkt (zwarte omlijning i.p.v. licht randje) standaard uit, bouwjaar (daken/gevels op bouwjaar i.p.v. Mijnstreek-palet) standaard aan
  const FXK = ['wolken', 'lucht', 'verkeer', 'props', 'randen', 'ao', 'diorama', 'zuinig', 'inkt', 'bouwjaar', 'film', 'dik', 'weer', 'aquarel', 'kaart', 'foto', 'poster', 'mini']; // weer = echt weer (iso/weer.js), standaard aan; aquarel/kaart = iso/stijl.js, foto/poster/mini = iso/foto.js (standaard uit)
  // wolken (wolkschaduw) standaard uit (buggy): alleen aan als de gebruiker hem zelf aanzet (eigen sleutel h3d.wolken, oude h3d.fx-waarde telt niet)
  const fxOn = Object.fromEntries(FXK.map(k => [k, ['zuinig', 'wolken', 'randen', 'inkt', 'dik', 'film', 'kaart', 'foto', 'poster', 'mini'].includes(k) ? 0 : 1])); // sinds test13: Filmisch uit, aquarel aan // film (Filmisch licht) standaard aan sinds 0.9-test5
  try { const t = localStorage.getItem('h3d.tilt'); if (t != null) fxOn.randen = t === '0' ? 0 : 1; Object.assign(fxOn, JSON.parse(localStorage.getItem('h3d.fx') || '{}')); fxOn.wolken = localStorage.getItem('h3d.wolken') === '1' ? 1 : 0;
    if (!localStorage.getItem('h3d.look2')) { fxOn.film = 0; fxOn.aquarel = 1; fxOn.kaart = 0; localStorage.setItem('h3d.look2', '1'); localStorage.removeItem('h3d.sat'); } } catch { fxOn.wolken = 0; } fxOn.foto = fxOn.poster = 0; // foto/poster (UI weg) nooit bewaard aan; eenmalig: bewaarde 'uit' van vóór de nieuwe standaard telt niet; daarna geldt de eigen keuze
  // uLine 0 = inkt (silhouet + vouwen) · 1 = dun (alleen dieptesprongen, 45%); film = licht E + nabewerking (gloed, ACES, waas)
  let lookP = 'eigen';
  const applyLook = () => { U.uCl.value = LOOKS[lookP]?.line ? 1 : 0;
    U.uLine.value = U.uCl.value && !fxOn.aquarel && !fxOn.kaart ? 2 : fxOn.inkt ? 0 : 1; // 2 = geen lijn hier: iso/stijl.js tekent hem (anders dubbel)
    inkW = fxOn.dik ? 2 : 1; U.uAnime.value = fxOn.bouwjaar ? 1 : 0;
    if (isoFilm !== fxOn.film) { isoFilm = U.uFilm.value = fxOn.film; sunKey = ''; applyNight(); } };
  // Look-voorkeuzes (test16, keuze uit 5 voorstellen: 1 Zomermiddag + 3 Prentenboek, met meer kleur); zet stijl-schakelaars + schuiven in één keer
  const LOOKS = {
    zomer: { fx: { film: 0, aquarel: 0, kaart: 0 }, sat: 1.2, con: 1.1, bri: 1.05, warm: 0, vib: 0.8, aq: [0.7, 1, 1.25] },
    prent: { fx: { film: 0, aquarel: 1, kaart: 0 }, sat: 1.3, con: 0.95, bri: 1.08, warm: 0.15, vib: 0.9, aq: [0.3, 0.5, 1.4] }, // aq: minder papierwas + zachtere randen dan gewone aquarel
    // Strakke lijn (design/26 c, standaard): vlakke kleuren (uCl) + één lijn uit iso/stijl.js; line = [verzadiging, schaduw oplichten, lijnsterkte, witwas], ink = lijnkleur
    lijn: { fx: { film: 0, aquarel: 0, kaart: 0 }, sat: 1.25, con: 1.02, bri: 1.1, warm: 0.05, vib: 1, aq: [0.7, 1, 1.25], line: [1.2, 0.14, 0.85, 0], ink: PP.inkt } }; // aq: papier, randen, verzadiging; prent: minder papierwas + zachtere randen dan gewone aquarel
  try { lookP = localStorage.getItem('h3d.lookp') || 'eigen'; } catch {}
  applyLook();
  if (LOOKS[lookP]) U.uAq.value.set(...LOOKS[lookP].aq);
  H.setLookP = k => { const L = LOOKS[k]; if (!L) return; const was = LOOKS[lookP]; lookP = k; let fx = L.fx;
    // randen (miniatuur-waas) en weer: uit bij kiezen van Strakke lijn, zelf weer aan te zetten; andere look → terug zoals het was
    try { if (L.line && !was?.line) { localStorage.setItem('h3d.lookbk', JSON.stringify({ randen: fxOn.randen, weer: fxOn.weer })); fx = { ...fx, randen: 0, weer: 0 }; }
      else if (!L.line && was?.line) fx = { ...fx, ...JSON.parse(localStorage.getItem('h3d.lookbk') || '{}') }; } catch {}
    applyLook();
    for (const f in fx) if (!!fxOn[f] !== !!fx[f]) H.setFx(f, fx[f]);
    H.setSat(L.sat); for (const t of ['con', 'bri', 'warm', 'vib']) H.setTone(t, L[t]); U.uAq.value.set(...L.aq);
    try { localStorage.setItem('h3d.lookp', k); } catch {} shadowDirty = true; emit('lookp', k); redraw(); };
  H.getLook = () => LOOKS[lookP];
  H.getLookP = () => lookP; H.aqU = U.uAq;
  H.FXK = FXK;
  H.fxOn = k => k === 'zuinig' ? zuinigNow() : !!fxOn[k];
  if (IDLE && navigator.getBattery) navigator.getBattery().then(b => { // op accu → Zuinig automatisch (zonder fxOn/localStorage aan te raken); gebruikerskeuze blijft staan
    const upd = () => { const a = !b.charging; if (a !== autoZ) { autoZ = a; shadowDirty = true; if (!fxOn.zuinig) emit('fx', 'zuinig', a); redraw(); } };
    b.addEventListener('chargingchange', upd); upd();
  }).catch(() => {});
  H.setFx = (k, on) => { fxOn[k] = on ? 1 : 0; try { localStorage.setItem('h3d.fx', JSON.stringify(fxOn)); if (k === 'wolken') localStorage.setItem('h3d.wolken', on ? '1' : '0'); } catch {} applyLook(); shadowDirty = true; emit('fx', k, !!on); redraw(); };
  try { if (!localStorage.getItem('h3d.look6')) { localStorage.setItem('h3d.look6', '1'); for (const f of ['wolken', 'randen']) if (fxOn[f]) H.setFx(f, 0); } } catch {} // eenmalig: zware effecten uit (design/27 § 6 f); daarna eigen keuze
  try { if (!localStorage.getItem('h3d.look5')) { localStorage.setItem('h3d.look5', '1'); localStorage.setItem('h3d.look4', '1'); H.setLookP('lijn'); } } catch {} // eenmalig: iedereen naar de standaard Strakke lijn (design/26 c; look2–4 = oudere omzettingen); ná H.setFx
  const layerObjs = {}; // laag → [meshes]
  H.layerOn = k => !!layerOn[k];
  H.setLayer = (k, on) => {
    layerOn[k] = on ? 1 : 0; try { localStorage.setItem('h3d.layers', JSON.stringify(layerOn)); } catch {}
    for (const o of layerObjs[k] || []) o.visible = layerVis(k, o);
    shadowDirty = true; emit('layer', k, !!on); redraw();
  };
  // linten (wegen/spoor/water als 3D-strook) niet in iso: daar schildert iso/ground.js ze in dezelfde stijl op de grond (±6,5 ms GPU)
  function layerVis(k, o) { return !!layerOn[k] && !(o.userData.ribbon && isoCam()); }
  function ribbonsForMode() { for (const k in layerObjs) for (const o of layerObjs[k]) if (o.userData.ribbon) o.visible = layerVis(k, o); }
  H.layers = d => { H.layerData = d; emit('layers', d); for (const c of H.chunks.values()) { treesFor(c); vakQueue(c); } };
  // hoogte alleen waar een vak geladen is (anders null → lint daar onderbreken)
  const hAt = (x, y) => H.chunks.get(Math.floor(x / area.km) + '_' + Math.floor(y / area.km))?.dem ? heightAt(x, y) : null;
  // lijnen [{ xy, w, bridge }] → één geometrie. uv: u dwars (0..1), v langs in meters. Brug: hoogte lineair tussen de eindpunten.
  // skirt > 0: zijkanten tot `skirt` m onder het wegdek (verhoogde weg met rand; normaal naar buiten → schaduwkant)
  // → één geometrie per km-vak (stukken op het midden van elk segment ingedeeld), zodat frustum culling werkt; was één mesh voor heel Heerlen (±6 ms GPU in iso)
  // B2: only = alleen stukken met het midden in dat vak ('i_j'); hf = hoogte (standaard hAt; per vak: buurvak nog niet geladen → rand van het eigen vak)
  function ribbonGeo(lines, lift, skirt = 0, only = null, hf = hAt) {
    const per = skirt ? 4 : 2, B = new Map(), km = area.km;
    const bucket = (x, y) => { const k = Math.floor(x / km) + '_' + Math.floor(y / km); if (only && k !== only) return null; let b = B.get(k); if (!b) B.set(k, b = { P: [], N: [], UV: [], I: [], q: -2, at: 0 }); return b; };
    for (const { xy, w, bridge } of lines) {
      const pts = [];
      for (let k = 0; k + 3 < xy.length; k += 2) {
        const x0 = xy[k], y0 = xy[k + 1], x1 = xy[k + 2], y1 = xy[k + 3], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8));
        for (let s = 0; s < n; s++) pts.push(x0 + (x1 - x0) * s / n, y0 + (y1 - y0) * s / n);
      }
      pts.push(xy[xy.length - 2], xy[xy.length - 1]);
      const m = pts.length / 2, cum = [0];
      for (let q = 1; q < m; q++) cum[q] = cum[q - 1] + Math.hypot(pts[2 * q] - pts[2 * q - 2], pts[2 * q + 1] - pts[2 * q - 1]);
      let hA = 0, hB = 0;
      if (bridge) { hA = hf(pts[0], pts[1]); hB = hf(pts[2 * m - 2], pts[2 * m - 1]); if (hA == null || hB == null) continue; }
      let pv = null; // vorig punt: { q, v: [P, N, UV] }
      const put = (b, V, q) => { b.at = b.P.length / 3; b.P.push(...V[0]); b.N.push(...V[1]); b.UV.push(...V[2]); b.q = q; };
      for (let q = 0; q < m; q++) {
        const x = pts[2 * q], y = pts[2 * q + 1];
        const h = bridge ? hA + (hB - hA) * cum[q] / (cum[m - 1] || 1) : hf(x, y);
        if (h == null) { pv = null; continue; }
        const a = Math.max(0, q - 1), b = Math.min(m - 1, q + 1);
        let dx = pts[2 * b] - pts[2 * a], dy = pts[2 * b + 1] - pts[2 * a + 1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
        const nx = -dy * w / 2, ny = dx * w / 2, top = h + lift;
        const V = skirt ? [[x + nx - O[0], top - skirt, -(y + ny - O[1]), x + nx - O[0], top, -(y + ny - O[1]), x - nx - O[0], top, -(y - ny - O[1]), x - nx - O[0], top - skirt, -(y - ny - O[1])],
          [-dy, 0.4, -dx, 0, 1, 0, 0, 1, 0, dy, 0.4, dx], [0, cum[q], 0, cum[q], 1, cum[q], 1, cum[q]]]
          : [[x + nx - O[0], top, -(y + ny - O[1]), x - nx - O[0], top, -(y - ny - O[1])], [0, 1, 0, 0, 1, 0], [0, cum[q], 1, cum[q]]];
        if (pv) {
          const bk = bucket((x + pts[2 * pv.q]) / 2, (y + pts[2 * pv.q + 1]) / 2);
          if (!bk) { pv = { q, v: V }; continue; }
          if (bk.q !== pv.q || bk.line !== xy) put(bk, pv.v, pv.q); // vorig punt staat nog niet in dit vak → kopiëren
          const prev = bk.at; put(bk, V, q); bk.line = xy; const base = bk.at;
          if (skirt) for (let e = 0; e < 3; e++) bk.I.push(prev + e, prev + e + 1, base + e, prev + e + 1, base + e + 1, base + e);
          else bk.I.push(prev, prev + 1, base, prev + 1, base + 1, base);
        }
        pv = { q, v: V };
      }
    }
    return [...B.values()].map(b => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.UV, 2));
      g.setIndex(b.I); g.computeBoundingSphere();
      return g;
    });
  }
  // patroon langs het lint: canvas (dwars × langs), herhaald elke `period` meter
  function stripTex(wpx, hpx, period, draw) {
    const cv = document.createElement('canvas'); cv.width = wpx; cv.height = hpx;
    draw(cv.getContext('2d'), wpx, hpx);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1 / period);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return t;
  }
  const ribbonMat = (opt, off) => new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off, ...opt });
  const railTex = () => stripTex(64, 32, 0.65, (x, w, h) => { // ballast, dwarsliggers, twee spoorstaven
    x.fillStyle = '#a49c90'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#6e5a48'; x.fillRect(w * 0.27, 0, w * 0.46, h * 0.42);
    x.fillStyle = '#4d4f55'; x.fillRect(w * 0.37, 0, 2, h); x.fillRect(w * 0.62, 0, 2, h);
  });
  const laneTex = n => stripTex(32 * n + 24, 64, 12, (x, w, h) => { // donker asfalt, lichte berm, brede doorgetrokken randen, streep 3 m / gat 9 m
    x.fillStyle = '#c9c4ba'; x.fillRect(0, 0, w, h);
    x.fillStyle = '#3d3f45'; x.fillRect(4, 0, w - 8, h);
    x.fillStyle = '#fbfaf5'; x.fillRect(7, 0, 3, h); x.fillRect(w - 10, 0, 3, h);
    for (let k = 1; k < n; k++) x.fillRect(12 + 32 * k - 1, 0, 2, h * 0.25);
  });
  const streetTex = (fill, edge) => stripTex(32, 8, 50, (x, w, h) => { // gewone straat: grijs wegdek, lichtere stoeprand
    x.fillStyle = edge; x.fillRect(0, 0, w, h);
    x.fillStyle = fill; x.fillRect(3, 0, w - 6, h);
  });
  // gewone straten (OSM highway) → breedte in m; voetgangersgebied/woonerf lichter
  const STREET_W = { primary: 10, secondary: 8.5, tertiary: 7, unclassified: 5.5, residential: 5.5, living_street: 4.5, pedestrian: 4.5 };
  // ---------- B2: grenslijn + lagen per vak (was: pas na 'loaded' = alle vakken) ----------
  // Per vak K: stukken met het midden in K; hoogte buiten K (buurvak nog niet geladen) = rand van K. Bruggen (hoogte tussen de eindpunten)
  // en vijvers (laagste oever) pas als alle benodigde vakken er zijn, dan in één keer. Rotondes bij het vak van hun middelpunt.
  const vakDone = new Set(), vakQ = []; let vakT = 0, LI = null, LM = null, OL = null;
  const vakKey = (x, y) => Math.floor(x / area.km) + '_' + Math.floor(y / area.km);
  function vakQueue(c) { const k = c.i + '_' + c.j; if (!vakQ.includes(k)) vakQ.push(k); if (!vakT) vakT = setTimeout(vakRun, 40); }
  function vakRun() { // één vak per 40 ms (geen piek als er veel tegelijk binnenkomen)
    vakT = 0; const k = vakQ.shift(); if (!k || !scene) return;
    try { buildVak(k); } catch (e) { console.warn('lagen vak', k, e); }
    if (vakQ.length) vakT = setTimeout(vakRun, 40);
  }
  on('terrain', vakQueue);
  function hInK(key) { // hoogte; buiten de geladen vakken: dichtstbijzijnde punt van vak key
    const [i, j] = key.split('_').map(Number), x0 = i * area.km, y0 = j * area.km, x1 = x0 + area.km - 0.01, y1 = y0 + area.km - 0.01;
    return (x, y) => hAt(x, y) ?? hAt(Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y)));
  }
  function keysOf(xy) { // vakken waar een lijn doorheen gaat (stappen van 100 m, ook lange rechte stukken)
    const ks = new Set();
    for (let k = 0; k + 1 < xy.length; k += 2) {
      ks.add(vakKey(xy[k], xy[k + 1])); if (k + 3 >= xy.length) break;
      const dx = xy[k + 2] - xy[k], dy = xy[k + 3] - xy[k + 1], n = Math.floor(Math.hypot(dx, dy) / 100);
      for (let s = 1; s <= n; s++) ks.add(vakKey(xy[k] + dx * s / (n + 1), xy[k + 1] + dy * s / (n + 1)));
    }
    return ks;
  }
  function layerIndex(d, seen) { // vak → { water, rail, streets, lanes1, lanes2, rounds }; bruggen/vijvers apart (wachten op hun vakken)
    // fase 2: ook voor één vak (d = c.vak.layers); seen = globale volgnummers (railN/pondsN) van bruggen/vijvers die al in LI zitten
    const V = new Map(), put = (k, cat, it) => { let e = V.get(k); if (!e) V.set(k, e = {}); (e[cat] ||= []).push(it); };
    const bridges = [], ponds = [], nw = (id, N, n) => { if (!seen || !N) return true; const k = id + N[n]; if (seen.has(k)) return false; seen.add(k); return true; };
    const line = (cat, it, bridge) => { if (bridge) { const xy = it.xy; bridges.push({ cat, it, ks: [vakKey(xy[0], xy[1]), vakKey(xy.at(-2), xy.at(-1))] }); return; } for (const k of keysOf(it.xy)) put(k, cat, it); };
    for (const [, ww, xy] of d.water || []) line('water', { xy, w: ww === 'river' ? 12 : ww === 'canal' ? 10 : 5 });
    (d.rail || []).forEach(([bridge, xy], n) => { if (!bridge || nw('r', d.railN, n)) line('rail', { xy, w: 6, bridge }, bridge); });
    for (const [, type, xy] of d.streets || []) { const w = STREET_W[type]; if (w) line('st' + w, { xy, w }); }
    for (const [type, , bridge, xy] of d.roads || []) { const one = type.endsWith('+'); line(one ? 'lanes1' : 'lanes2', { xy, w: one ? 6 : 10.5, bridge }, bridge); }
    for (const r of d.rounds || []) put(vakKey(r[1], r[2]), 'rounds', r);
    (d.ponds || []).forEach(([, xy], n) => { if (!nw('p', d.pondsN, n)) return; const ks = new Set(); for (let k = 0; k + 1 < xy.length; k += 2) ks.add(vakKey(xy[k], xy[k + 1])); ponds.push({ xy, ks: [...ks] }); });
    return { V, bridges, ponds };
  }
  const LSEEN = new Set(); // fase 2: bruggen/vijvers uit vak-data die al in LI staan
  function vakV(key) { // linten van vak key: globaal deel (layers-g: roads/rounds) + c.vak.layers (water/rail/streets) van dit vak
    const g = LI.V.get(key) || {}, L = H.VAK && H.chunks.get(key)?.vak?.layers; if (!L) return g;
    const X = layerIndex(L, LSEEN); LI.bridges.push(...X.bridges); LI.ponds.push(...X.ponds);
    const v = X.V.get(key) || {}, o = { ...g }; for (const k in v) o[k] = (o[k] || []).concat(v[k]); return o;
  }
  function layerMats() {
    return { water: ribbonMat({ color: '#7eaed3' }, -2), rail: ribbonMat({ map: railTex() }, -3),
      st: ribbonMat({ map: streetTex('#8f9196', '#c4c1bb') }, -3), stSoft: ribbonMat({ map: streetTex('#b3aea6', '#d6d2ca') }, -3),
      round: ribbonMat({ map: streetTex('#8a8c91', '#e2dfd8') }, -4), isle: new THREE.MeshLambertMaterial({ color: '#8cc46c' }),
      lanes2: ribbonMat({ map: laneTex(2) }, -4), lanes1: ribbonMat({ map: laneTex(1) }, -4) };
  }
  // ribbon-instellingen per soort: [laag, lift, skirt, materiaal]
  const LCAT = { water: ['water', 0.4, 0, 'water'], rail: ['spoor', 0.9, 0, 'rail'], lanes2: ['wegen', 1.4, 2, 'lanes2'], lanes1: ['wegen', 1.3, 2, 'lanes1'] };
  const lcat = cat => LCAT[cat] || ['wegen', 0.7, 1.2, +cat.slice(2) < 5 ? 'stSoft' : 'st'];
  function outlineLines() { // [{ r: [[x, y]…], loop, mat }]: buitengrens gestreept; grens tussen de gemeenten fijner (gedeelde grens één keer)
    const outMat = new THREE.LineDashedMaterial({ color: '#7b3f8c', dashSize: 18, gapSize: 12, transparent: true, opacity: 0.8 }), L = [];
    for (const r of area.rings || [area.outline]) L.push({ r, loop: true, mat: outMat }); // los eiland = eigen buitengrens
    if ((area.parts || []).length > 1) {
      const onOut = new Set((area.rings || [area.outline]).flat().map(p => p[0] + ',' + p[1])), inner = new THREE.LineDashedMaterial({ color: '#7b3f8c', dashSize: 8, gapSize: 10, transparent: true, opacity: 0.55 });
      for (const p of area.parts.slice(1)) {
        const r = p.ring, n = r.length; let run = [];
        for (let k = 0; k <= n; k++) {
          const q = r[k % n], out = onOut.has(q[0] + ',' + q[1]);
          if (!out) { if (!run.length && k) run.push(r[k - 1]); run.push(q); }
          else if (run.length) { run.push(q); L.push({ r: run, loop: false, mat: inner }); run = []; }
        }
        if (run.length) L.push({ r: run, loop: false, mat: inner });
      }
    }
    return L;
  }
  function dropVakLayers(key) { // B3: grenslijn + linten/rotondes van vak key weg (bruggen/vijvers over meerdere vakken blijven)
    const kill = o => { o.parent?.remove(o); o.geometry?.dispose(); };
    if (outline) for (const l of [...outline.children]) if (l.userData.vak === key) kill(l);
    for (const k in layerObjs) { const L = layerObjs[k]; for (let n = L.length - 1; n >= 0; n--) if (L[n].userData.vak === key) { kill(L[n]); L.splice(n, 1); } }
    vakDone.delete('o' + key); vakDone.delete('l' + key);
    const q = vakQ.indexOf(key); if (q >= 0) vakQ.splice(q, 1);
  }
  function buildVak(key) {
    const hf = hInK(key);
    if (!outline) { outline = new THREE.Group(); scene.add(outline); OL = outlineLines(); }
    if (!vakDone.has('o' + key)) { // grenslijn: stukken (opeenvolgende segmenten) met het midden in dit vak
      vakDone.add('o' + key);
      for (const { r, loop, mat } of OL) {
        const n = r.length, segs = loop ? n : n - 1; let run = [];
        const flush = () => { if (run.length >= 2) { const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(run.map(([x, y]) => toWorld(x, y, hf(x, y) + 1.5))), mat); l.computeLineDistances(); l.userData.vak = key; outline.add(l); } run = []; };
        for (let k = 0; k < segs; k++) {
          const p = r[k], q = r[(k + 1) % n];
          if (vakKey((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) === key) { if (!run.length) run.push(p); run.push(q); } else flush();
        }
        flush();
      }
    }
    const d = H.layerData; if (!d || vakDone.has('l' + key)) { redraw(); return; }
    vakDone.add('l' + key);
    LI ||= layerIndex(H.VAK ? { roads: d.roads, rounds: d.rounds } : d); // fase 2: globaal alleen layers-g (roads/rounds), de rest per vak (vakV) LM ||= layerMats();
    const add = (k, mesh, ribbon, own = true) => { mesh.receiveShadow = true; mesh.userData.ribbon = !!ribbon; if (own) mesh.userData.vak = key; mesh.visible = layerVis(k, mesh); scene.add(H.freeze(mesh)); (layerObjs[k] ||= []).push(mesh); };
    const addR = (k, geos, mat, own = true) => { for (const g of geos) add(k, new THREE.Mesh(g, mat), true, own); };
    const V = vakV(key);
    for (const cat in V) {
      if (cat === 'rounds') continue;
      const [k, lift, skirt, mat] = lcat(cat); addR(k, ribbonGeo(V[cat], lift, skirt, key, hf), LM[mat]);
    }
    // bruggen: hele lijn zodra beide eindvakken er zijn
    LI.bridges = LI.bridges.filter(b => {
      if (!b.ks.every(k => H.chunks.get(k)?.dem)) return true;
      const [k, lift, skirt, mat] = lcat(b.cat); addR(k, ribbonGeo([b.it], lift, skirt), LM[mat], false); return false; // over meerdere vakken: blijft (B3)
    });
    // vijvers plat op de laagste oeverhoogte, als alle vakken van de oever er zijn
    const PP = [], PI = [];
    LI.ponds = LI.ponds.filter(({ xy, ks }) => {
      if (!ks.every(k => H.chunks.get(k)?.dem)) return true;
      let lo = Infinity; const ring = [];
      for (let k = 0; k + 1 < xy.length; k += 2) { lo = Math.min(lo, hAt(xy[k], xy[k + 1])); ring.push(new THREE.Vector2(xy[k], xy[k + 1])); }
      ring.pop(); // laatste = eerste
      if (ring.length < 3) return false;
      const base = PP.length / 3;
      for (const v of ring) PP.push(v.x - O[0], lo + 0.3, -(v.y - O[1]));
      for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) PI.push(base + t[0], base + t[1], base + t[2]);
      return false;
    });
    if (PI.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(PP, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(PP.length).map((_, k) => k % 3 === 1 ? 1 : 0), 3));
      g.setIndex(PI); g.computeBoundingSphere();
      add('water', new THREE.Mesh(g, LM.water), true, false); // vijvers: blijven (B3)
    }
    // rotondes: standaardvorm i.p.v. de OSM-lijn: ronde rijbaan (iets boven de straten, dekt de aansluitingen) + groen middeneiland
    if (V.rounds) {
      const ring = [], isle = [], RS = 40;
      for (const [type, cx, cy, r0] of V.rounds) {
        const big = /^(motorway|trunk|primary|secondary)/.test(type), w = big ? 8 : 6.5, R = Math.min(34, Math.max(w / 2 + 6, Math.round(r0 / 2) * 2));
        const xy = [];
        for (let k = 0; k <= RS + 1; k++) { const a = k / RS * Math.PI * 2; xy.push(cx + Math.cos(a) * R, cy + Math.sin(a) * R); }
        ring.push({ xy, w });
        isle.push([cx, cy, R - w / 2 - 0.3, hf(cx, cy)]);
      }
      addR('wegen', ribbonGeo(ring, 0.8, 1.3, null, hf), LM.round);
      const ig = new THREE.CylinderGeometry(1, 1, 1, 32).translate(0, -0.5, 0), im = new THREE.InstancedMesh(ig, LM.isle, isle.length);
      const m4 = new THREE.Matrix4();
      isle.forEach(([x, y, r, h], i) => im.setMatrixAt(i, m4.makeScale(r, 3, r).setPosition(x - O[0], h + 1.1, -(y - O[1]))));
      im.computeBoundingSphere(); add('wegen', im, true); // als lint: niet in iso (daar schildert iso/ground.js de echte rotondevorm)
    }
    emit('layervak', key); // iso/diorama.js: nieuwe linten afknippen
    shadowDirty = true; redraw();
  }

  // ---------- Bossen: bomen per vak als InstancedMesh; ver weg minder bomen (willekeurige volgorde → eerste n = gelijkmatige uitdunning) ----------
  const TREE_SP = 10; // m tussen bomen (raster met verspringing)
  const TREE_BLK = 3; // bomen per vak in 3×3 blokken (eigen InstancedMesh → culling per blok)
  // lo = ver weg / klein in beeld (< TREE_LO_PPM px per m): alleen kroon, octaëder/5-kant (8 of 5 driehoeken i.p.v. 30/17). Onderkanten open (nooit zichtbaar).
  const TREE_LO_PPM = 1.5;
  H.treeLo = d => dbs.y / (2 * d * TAN21) < TREE_LO_PPM; // iso/props.js: zelfde grens voor straatbomen
  H.ppm = d => dbs.y / (2 * d * TAN21); // px per m op gelijkwaardige afstand d (iso/woning.js, iso/dakdetail.js: details per grootte)
  H.treePpm = d => dbs.y / (2 * d * TAN21); // px per m bij gelijkwaardige afstand d (iso/props.js: tussen-LoD)
  // bolle klont (design/15_anime.html bomen A): 4 bollen samengevoegd, voor een boom van 1 m hoog (kroon ±0,36–0,93 m, Ø ±0,85 m).
  // Vertexkleur = helderheid over de hoogte (donker koel onder → licht warm boven), × kleur per boom. detail 0 = 80 driehoeken, 1 = 320.
  function blobCrown(detail = 0, seed = 7) {
    const P = [], rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(seed);
    for (let b = 0; b < 4; b++) {
      const a = b / 4 * Math.PI * 2 + rnd(), r = b ? 0.55 : 0, sc = b ? 0.62 + rnd() * 0.15 : 0.78, oy = b ? -0.05 + rnd() * 0.3 : 0.25;
      const g = new THREE.IcosahedronGeometry(sc, detail).attributes.position.array;
      for (let k = 0; k < g.length; k += 3) P.push((g[k] + Math.cos(a) * r) * 0.33, (g[k + 1] + oy) * 0.33 + 0.6, (g[k + 2] + Math.sin(a) * r) * 0.33);
    }
    const C = new Float32Array(P.length), lo = [0.55, 0.62, 0.62], mid = [1, 1, 1], hi = [1.5, 1.42, 1.12];
    for (let k = 0; k < P.length; k += 3) {
      const t = Math.min(1, Math.max(0, ((P[k + 1] - 0.6) / 0.33 + 0.6) / 1.5)), u = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5, A = t < 0.5 ? lo : mid, B = t < 0.5 ? mid : hi;
      for (let q = 0; q < 3; q++) C[k + q] = A[q] + (B[q] - A[q]) * u * u * (3 - 2 * u);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.computeVertexNormals();
    return geo;
  }
  H.blobCrown = blobCrown; // iso/props.js: straatbomen dezelfde kroon
  // Doos 1×1×1 (midden 0) met 8 gedeelde hoekpunten i.p.v. 24 (BoxGeometry) / 36 (toNonIndexed): voor flatShading-materialen hetzelfde beeld
  // (normaal per pixel uit dFdx/dFdy), 3–4,5× minder hoekpunten. normal = hoekdiagonaal (alleen nog voor shadow.normalBias). ?nobox8 = BoxGeometry.
  const BOX8 = !QS.has('nobox8');
  H.box8 = () => {
    if (!BOX8) return new THREE.BoxGeometry(1, 1, 1);
    const P = [], N = [];
    for (let i = 0; i < 8; i++) { const x = i & 1, y = i >> 1 & 1, z = i >> 2 & 1; P.push(x - 0.5, y - 0.5, z - 0.5); const l = Math.sqrt(3); N.push((2 * x - 1) / l, (2 * y - 1) / l, (2 * z - 1) / l); }
    const g = new THREE.BufferGeometry(); // tegen de klok in van buiten: +x, −x, +y, −y, +z, −z
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
    g.setIndex([1, 3, 7, 1, 7, 5, 0, 6, 2, 0, 4, 6, 2, 6, 7, 2, 7, 3, 0, 1, 5, 0, 5, 4, 4, 5, 7, 4, 7, 6, 0, 2, 3, 0, 3, 1]);
    g.computeBoundingSphere(); return g;
  };
  function treeGeo(conifer, lo) { // boom van 1 m hoog: stam (donker) + kroon (wit, gekleurd per boom via instanceColor)
    const crown = conifer ? new THREE.ConeGeometry(0.22, 0.85, lo ? 5 : 7, 1, true).translate(0, 0.55, 0)
      : lo ? new THREE.OctahedronGeometry(1, 0).scale(0.4, 0.4, 0.4).translate(0, 0.62, 0) : blobCrown(0); // bos: grove bollen (±130k bomen)
    const th = conifer ? 0.3 : 0.5; // bolle kroon begint pas op ±0,42 → stam tot 0,5 (anders zweeft de kroon, zichtbaar bij rijden)
    const trunk = new THREE.CylinderGeometry(0.035, 0.05, th, 5, 1, true).translate(0, th / 2, 0);
    const flat = g => g.index ? g.toNonIndexed() : g, parts = [...(lo ? [] : [[flat(trunk), [0.42, 0.36, 0.3]]]), [flat(crown), [1, 1, 1]]];
    const n = parts.reduce((t, [g]) => t + g.attributes.position.count, 0), P = new Float32Array(n * 3), C = new Float32Array(n * 3);
    let o = 0;
    for (const [g, col] of parts) { const a = g.attributes.position.array, gc = g.attributes.color?.array; P.set(a, o * 3); for (let k = 0; k < a.length / 3; k++) C.set(gc ? [gc[k * 3] * col[0], gc[k * 3 + 1] * col[1], gc[k * 3 + 2] * col[2]] : col, (o + k) * 3); o += a.length / 3; }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
    return g;
  }
  // bomen per vak (zodra het terrein er is): punten één keer voor heel Heerlen (scanlijn, vaste volgorde), hoogte + meshes per vak
  let treePts = null, treeRes = null;
  const TREE_FADE = 0.9, TREE_SPREAD = 0.8; // s: groeien per boom, willekeurige wachttijd ervoor (bos komt geleidelijk op)
  function treePoints(woods) {
    let seed = 1234567;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const per = new Map(); // 'i_j' → [x, y, naald]
    for (const [needle, a] of woods) {
      let y0 = Infinity, y1 = -Infinity;
      for (let k = 1; k < a.length; k += 2) { y0 = Math.min(y0, a[k]); y1 = Math.max(y1, a[k]); }
      for (let y = Math.ceil(y0 / TREE_SP) * TREE_SP; y < y1; y += TREE_SP) { // scanlijn: snijpunten van de rij met de rand → binnenstukken
        const xs = [];
        for (let k = 0; k + 3 < a.length; k += 2) { const ya = a[k + 1], yb = a[k + 3]; if ((ya <= y) !== (yb <= y)) xs.push(a[k] + (y - ya) / (yb - ya) * (a[k + 2] - a[k])); }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] / TREE_SP) * TREE_SP + ((y / TREE_SP) & 1) * TREE_SP / 2; x < xs[k + 1]; x += TREE_SP) {
          const px = x + (rnd() - 0.5) * TREE_SP * 0.8, py = y + (rnd() - 0.5) * TREE_SP * 0.8, key = Math.floor(px / area.km) + '_' + Math.floor(py / area.km);
          if (H.roadNear?.(px, py)) continue; // niet op wegen/paden/spoor door het bos (marge per soort in iso/ground.js)
          let L = per.get(key); if (!L) per.set(key, L = []);
          L.push(px, py, needle || rnd() < 0.15 ? 1 : 0);
        }
      }
    }
    return per;
  }
  function treesFor(c) {
    const vw = H.VAK && c.vak ? c.vak.layers?.woods || [] : null; // fase 2: bossen van dit vak (hele vlakken die het vak raken)
    const woods = vw || H.layerData?.woods; if (!woods || c.trees || !scene) return;
    const P = vw ? treePoints(vw).get(c.i + '_' + c.j) : (treePts ||= treePoints(woods)).get(c.i + '_' + c.j); c.trees = []; if (!P) return;
    let seed = 7654321 + c.i * 1013 + c.j * 7919;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const L = []; for (let k = 0; k < P.length; k += 3) L.push(P[k], P[k + 1], heightAt(P[k], P[k + 1]), P[k + 2]);
    if (!treeRes) {
      const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
      m.onBeforeCompile = sh => { // bijkomende bomen groeien zacht uit de grond (aTA = starttijd per boom) i.p.v. ineens te verschijnen
        sh.uniforms.uTT = TREE_U.uTT;
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTT; attribute float aTA;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
          { float k = clamp((uTT - aTA) / ${TREE_FADE.toFixed(2)}, 0.0, 1.0); k = k * k * (3.0 - 2.0 * k); transformed *= k; }`);
        H.seasonize(sh, 'leaf'); H.leafNrm(sh);
      };
      treeRes = { geo: [treeGeo(false), treeGeo(true)], geoLo: [treeGeo(false, true), treeGeo(true, true)], mat: celify(m, 'tree') };
    }
    const { geo, geoLo, mat } = treeRes;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    {
      const n = L.length / 4, ord = Array.from({ length: n }, (_, k) => k);
      for (let k = n - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [ord[k], ord[j]] = [ord[j], ord[k]]; }
      for (const kind of [0, 1]) {
        const idx = ord.filter(k => L[k * 4 + 3] === kind); if (!idx.length) continue;
        // per boom (vaste volgorde → zelfde bos als voorheen) matrix + kleur, dan verdeeld over 3×3 blokken van ±333 m:
        // één InstancedMesh per blok → buiten beeld valt het hele blok weg (per vak kostte ±9 ms GPU aan bomen die niet in beeld stonden)
        const ms = [], cs = [], blk = [];
        for (const k of idx) {
          const h = (kind ? 13 : 11) + rnd() * 9, w = 0.85 + rnd() * 0.35;
          ps.set(L[k * 4] - O[0], L[k * 4 + 2] - 0.4, -(L[k * 4 + 1] - O[1])); q.setFromAxisAngle(up, rnd() * 6.28); sc.set(h * w, h, h * w);
          ms.push(m4.compose(ps, q, sc).clone());
          const t = rnd(); cs.push((kind ? col.setHSL(0.36 + rnd() * 0.04, 0.38, 0.22 + rnd() * 0.06) : t < 0.12 ? col.setHSL(0.06 + rnd() * 0.07, 0.6, 0.42 + rnd() * 0.08) : col.setHSL(0.22 + rnd() * 0.08, 0.46 + rnd() * 0.14, 0.3 + rnd() * 0.1)).clone()); // ±12% herfst
          const bi = Math.min(TREE_BLK - 1, Math.max(0, Math.floor((L[k * 4] - c.x0) / area.km * TREE_BLK))), bj = Math.min(TREE_BLK - 1, Math.max(0, Math.floor((L[k * 4 + 1] - c.y0) / area.km * TREE_BLK)));
          blk.push(bj * TREE_BLK + bi);
        }
        for (let b = 0; b < TREE_BLK * TREE_BLK; b++) {
          const sel = []; blk.forEach((v, i) => { if (v === b) sel.push(i); }); if (!sel.length) continue;
          const aTA = new THREE.InstancedBufferAttribute(new Float32Array(sel.length), 1);
          const own = g => { const n = new THREE.BufferGeometry(); for (const k in g.attributes) n.setAttribute(k, g.attributes[k]); n.setAttribute('aTA', aTA); n.boundingSphere = g.boundingSphere; return n; }; // zelfde buffers, eigen aTA
          const gHi = own(geo[kind]), gLo = own(geoLo[kind]);
          const im = new THREE.InstancedMesh(gHi, mat, sel.length);
          sel.forEach((i, n) => { im.setMatrixAt(n, ms[i]); im.setColorAt(n, cs[i]); });
          im.name = 'bos'; im.computeBoundingSphere(); im.receiveShadow = true; im.full = sel.length; im.geoHi = gHi; im.geoLo = gLo; im.aTA = aTA; im.count = 0; // updateDetail zet de dichtheid (en laat ze groeien)
          im.visible = !!layerOn.bomen; scene.add(H.freeze(im)); (layerObjs.bomen ||= []).push(im); c.trees.push(im);
          H.treesDry?.(im); // geen bomen in water (iso/ground.js watermasker)
        }
      }
    }
    lastLod = 0; // dichtheid meteen naar afstand zetten
  }

  // ---------- Plekken (OSM) ----------
  H.places = []; let poisRaw = null;
  H.pois = d => {
    poisRaw = d;
    H.places = d.rows.map((r, k) => { const o = { k }; d.fields.forEach((f, i) => { o[f] = r[i]; }); return o; });
    if (area?.off) H.places = H.places.filter(p => H.hasVak(p.x, p.y)); // uitgezette gemeente: geen plekken zonder terrein
    emit('pois', H.places);
  };

  document.addEventListener('DOMContentLoaded', init);
  return H;
})();
