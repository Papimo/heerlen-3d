// Zuid-Limburg 3D — kern/basis.js: H3D-object, gebeurtenissen, MRT-uitvoer, RD↔WGS84, kaartstijlen, scène, groeien op bouwjaar.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// Coördinaten: RD (EPSG:28992) → three: x = RDx − O.x, y = NAP-hoogte, z = −(RDy − O.y)  (noord = −z).
// Data komt uit data/*.js (gebouwd met tools/build-data.cjs) en roept H3D.area/chunk/pois aan.
const H = { chunks: new Map(), listeners: {} };
const H3D = H; // ui.js, labels.js, iso/*.js en data/*.js lezen H3D
// three r187 (vendor/three.js) ↔ r160 (?three160, vendor/three-r160.js): MRT-doel met n texturen, altijd via .textures[i]
H.GPU = !!window.H3D_GPU; // ?webgpu = proef WebGPURenderer (notes/webgpu.md stap 5)
H.PROEF = !!window.H3D_PROEF; H.LITE = H.GPU || H.PROEF; // ?proefwebgl = WebGL met dezelfde lagen uit (eerlijke meting); LITE = een van beide
H.threeSrc = H.GPU ? 'vendor/three.js' : window.H3D_THREE; // iso/ground.js worker laadt dezelfde three (WebGPU-bouw: worker rekent alleen, gewone three)
H.mrt = (w, h, n, o) => THREE.WebGLMultipleRenderTargets ? new THREE.WebGLMultipleRenderTargets(w, h, n, o) : new THREE.WebGLRenderTarget(w, h, Object.assign({}, o, { count: n }));
if (THREE.WebGLMultipleRenderTargets && !('textures' in THREE.WebGLMultipleRenderTargets.prototype)) Object.defineProperty(THREE.WebGLMultipleRenderTargets.prototype, 'textures', { get() { return this.texture; } });
const on = (ev, fn) => (H.listeners[ev] ||= []).push(fn);
const TL = {}; H.timeline = () => TL; // B0 (iso/bench.js): ms sinds paginastart van de 1e keer per gebeurtenis; 'inview' = alle vakken in het eerste beeld klaar
const emit = (ev, ...a) => { if (!(ev in TL)) TL[ev] = performance.now(); if (ev === 'progress' && a[1] && a[0] >= a[1] && !TL.inview) TL.inview = performance.now(); (H.listeners[ev] || []).forEach(fn => fn(...a)); };
H.on = on; H.emit = emit; // iso/*.js: eigen gebeurtenissen (bv. 'ground' = grond van een vak geschilderd)

// ---------- MRT (iso, stap 2): elk ingebouwd materiaal schrijft naast kleur ook normaal (view) + diepte naar uitvoer 1 ----------
// Zo is de omlijning-invoer er in dezelfde render (geen 2e scène-render met NRM). Bij gewone targets/scherm wordt uitvoer 1 genegeerd.
// Doorzichtig → vec4(0): met blending blijft staan wat er lag (selectie, stippellijn, schaduwvlak). Eigen ShaderMaterials in de scène: zelf gNrm schrijven (zie POOL).
// #ifdef gl_FragColor = alleen fragment shader in WebGL2 (daar is het een macro).
// 84: normaal/diepte-doel = RGBA8 (geen float → blenden mag overal → MRT ook in Safari; 4 B/px i.p.v. 8): 32 bit als geheel getal,
// bovenste 12 = normaal octaëdrisch 2×6 bit (code ex·64+ey), onderste 20 = diepte in 1/32 m (tot 32 km; leeg = 0).
// API: nrmCode(n) → code · gPack(code, d) / gOut(n, d) → waarde voor gNrm · gFetch(t, p) → vec4(code, diepte, 0, 0) · nrmUnpack(code) · gHas/gLeaf op ruwe gNrm.
const G84 = true; H.G84 = G84; // ?no84 (RG32F) weg sinds 0.19
const NRM_OCT = `vec2 nrmOct(vec3 n) { n /= abs(n.x) + abs(n.y) + abs(n.z); vec2 e = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
  return clamp(e * 0.5 + 0.5, 0.0, 1.0); }
vec3 nrmDec(vec2 e) { vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y)); float t = max(-n.z, 0.0); n.xy += vec2(n.x >= 0.0 ? -t : t, n.y >= 0.0 ? -t : t); return normalize(n); }
`;
const NRM_GLSL = NRM_OCT + `
const highp float LEAF = 2080.0; // code (32, 32); echte normalen die daarop vallen schuiven naar (32, 33)
float nrmCode(vec3 n) { vec2 e = floor(nrmOct(n) * 63.0 + 0.5); if (e.x == 32.0 && e.y == 32.0) e.y = 33.0; return e.x * 64.0 + e.y; }
vec3 nrmUnpack(float p) { float x = floor(p / 64.0); return nrmDec(vec2(x, p - x * 64.0) / 63.0 * 2.0 - 1.0); }
vec4 gPack(highp float code, highp float d) { highp uint u = (uint(code) << 20u) | uint(clamp(floor(d * 32.0 + 0.5), 1.0, 1048575.0));
  return vec4(float(u >> 24u), float((u >> 16u) & 255u), float((u >> 8u) & 255u), float(u & 255u)) / 255.0; }
highp uint gU(vec4 g) { highp uvec4 b = uvec4(g * 255.0 + 0.5); return (b.r << 24u) | (b.g << 16u) | (b.b << 8u) | b.a; }
vec4 gFetch(highp sampler2D t, ivec2 p) { highp uint u = gU(texelFetch(t, p, 0)); return vec4(float(u >> 20u), float(u & 1048575u) / 32.0, 0.0, 0.0); }
bool gHas(vec4 g) { return g != vec4(0.0); }
vec4 gLeaf(vec4 g) { return gPack(LEAF, float(gU(g) & 1048575u) / 32.0); }
vec4 gOut(vec3 n, float d) { return gPack(nrmCode(n), d); }
`;
H.NRM_GLSL = NRM_GLSL;
// boomkronen (look Strakke lijn): één vaste 'normaal' LEAF → geen vouwlijnen tussen facetten, alleen silhouet (iso/stijl.js edgeJ). cond = GLSL-voorwaarde voor gemengde materialen
H.leafNrm = (s, cond = 'true') => { s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', `#include <dithering_fragment>\n#ifdef gl_FragColor\nif (uCl > 0.5 && gHas(gNrm) && (${cond})) gNrm = gLeaf(gNrm);\n#endif`); };
// mrtOff = afstand camera ↔ grondpunt midden in beeld (iso); varying blijft klein, echte diepte = mrtOff() - vMrtV.z, in de fragmentshader (highp) gerekend
const MRT_OFF = `float mrtOff() { vec3 fw = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]); return isOrthographic && fw.y < -0.05 ? (cameraPosition.y - 120.0) / -fw.y : 0.0; }\n`;
THREE.ShaderChunk.common += '\nvarying vec3 vMrtV;\n' + MRT_OFF + '#ifdef gl_FragColor\nuniform float uCl;\nlayout(location = 1) out highp vec4 gNrm;\n' + NRM_GLSL + '#endif\n';
// xyz = kijkpositie voor de normaal, klein gehouden (z t.o.v. grondpunt midden in beeld; iso-camera staat 2–11 km weg → telefoon-GPU's rondden af → strepen); w = echte diepte
const MRT_V = 'vMrtV = mvPosition.xyz; vMrtV.z += mrtOff();';
H.MRT_V = MRT_V;
THREE.ShaderChunk.project_vertex += '\n' + MRT_V;
THREE.ShaderChunk.opaque_fragment += '\n#ifdef gl_FragColor\n#ifdef OPAQUE\ngNrm = gOut(normalize(cross(dFdx(vMrtV), dFdy(vMrtV))), mrtOff() - vMrtV.z);\n#else\ngNrm = vec4(0.0);\n#endif\n#endif';
// ShadowMaterial (schaduwvlak diorama) heeft geen opaque_fragment → zonder gNrm faalt de draw ("missing fragment shader outputs")
THREE.ShaderLib.shadow.fragmentShader = THREE.ShaderLib.shadow.fragmentShader.replace('#include <fog_fragment>', '#include <fog_fragment>\n#ifdef gl_FragColor\ngNrm = vec4(0.0);\n#endif');

// ---------- 90 halve precisie (?no90 = alles highp) ----------
// H.mp(shader | glsl): zet in de fragmentshader vlak vóór main() 'precision mediump float' → lokale variabelen in main() zijn mediump
// (Apple/telefoon-GPU's: FP16 ±2× rekensnelheid, minder registers; desktop negeert het). Wat vóór main staat (uniforms, varyings, hulpfuncties
// van alle patches) blijft highp: uniforms moeten in vertex en fragment dezelfde precisie hebben. Een uitdrukking met een highp operand rekent
// highp; pas opslaan in een gewone lokale variabele rondt af (half: ±3 cijfers, gehele getallen exact tot 2048, max 65504).
// Regel voor shadercode in main() van een H.mp-materiaal: lokale wereldpositie/-coördinaat (ook u/cu/id van ramenrasters), uv in een grote
// textuur, diepte (gFetch(tN…)) en tijd → 'highp' ervoor. Kleur, licht, normalen, maskers 0–1 mogen mediump.
// Nu op: panden (MAT.roof/wall, kern/gevels.js), terrein (terrMat), iso-passes stijl/wolken/weer, celify-sleutels prop*/tree/groen*/farm (kern/licht.js MP_KEYS), gloed + zoombeeld (kern/post.js). Niet op: instanced/eigen materialen van
// andere bestanden (eerst hun main() nalopen), bake (offline), grond schilderen (GMAT: wereld-m in hulpfuncties, weinig winst).
const P90 = !/[?&]no90\b/.test(location.search); H.P90 = P90;
const MP_MAIN = /\bvoid\s+main\s*\(\s*(void)?\s*\)\s*\{/;
H.mp = s => {
  if (typeof s === 'string') return !P90 || s.includes('// mp90') ? s : s.replace(MP_MAIN, m => 'precision mediump float; // mp90\n' + m);
  if (P90) s.fragmentShader = H.mp(s.fragmentShader);
  return s;
};
// three-chunks in main() die posities in lokale variabelen zetten: altijd highp (zonder mediump verandert er niets)
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace('vec3 geometryPosition = ', 'highp vec3 geometryPosition = ');
THREE.ShaderChunk.clipping_planes_fragment = THREE.ShaderChunk.clipping_planes_fragment.replace('\tvec4 plane;', '\thighp vec4 plane;');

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

// ---------- ?webgpu (stap 7c): gebakken licht lezen in node-materialen = TSL-tegenhanger van BAKE_GLSL bake()/bkFade() (kern/palet.js) ----------
// Gebruik (chat A): H.gpuBake(p, hi) → vec4(zon zichtbaar, contactschaduw (1 = open), 0, 1 als gebakken); p = wereldpositie (bv. THREE.TSL.positionWorld),
// hi = JS-bool (true = bovenste oppervlak: daken/kronen = oude 'surf'). H.gpuBkFade(p) → infaden live schaduw 0…1 (1 = geen atlas/buiten).
// Mengen zoals addBake: zon = uBaked ? x : 1; AO alleen bij uBkAO; live schaduw alleen als uBaked = 0 (zie kern/toetsen.js: sun.castShadow volgt dat onder ?webgpu).
// Atlas onder TSL (iso/bake.js gpuMats): zelfde uv-formule als BAKE_GLSL (bake.js spiegelt de plek). Lezen met .level(0) (mag overal). A heeft eigen bake() in kern/shaders.js → dit is reserve.
const GPU_BK = { at: [], ix: [] }; let gpuBkPh = null;
H.gpuBakeTex = (atlas, idx) => { for (const n of GPU_BK.at) n.value = atlas; for (const n of GPU_BK.ix) n.value = idx; }; // iso/bake.js init
function gpuBkNodes() {
  const T = THREE.TSL, un = o => T.uniform(o.value).onRenderUpdate(() => o.value);
  if (!gpuBkPh) { // zelfde soort textuur als de echte (filter/type bepalen de binding): atlas RGBA8 lineair, index RGBA8 nearest
    const mk = filt => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 0, 0]), 1, 1); t.minFilter = t.magFilter = filt; t.needsUpdate = true; return t; };
    gpuBkPh = { at: mk(THREE.LinearFilter), ix: mk(THREE.NearestFilter) };
  }
  const at = T.texture(U.uBk.value || gpuBkPh.at), ix = T.texture(U.uBkI.value || gpuBkPh.ix); GPU_BK.at.push(at); GPU_BK.ix.push(ix);
  return { T, at, ix, R: un(U.uBkR), N: un(U.uBkN) };
}
function gpuBkCell(T, ix, N, v) { // index-texel van vak (rg = plek, b = gebakken, a = infaden); buiten het raster vec4(0)
  const c = T.ivec2(T.floor(v)), n = T.ivec2(N), ok = c.x.greaterThanEqual(0).and(c.y.greaterThanEqual(0)).and(c.x.lessThan(n.x)).and(c.y.lessThan(n.y));
  return T.select(ok, ix.load(T.clamp(c, T.ivec2(0), T.max(n.sub(1), T.ivec2(0)))), T.vec4(0));
}
H.gpuBake = (p, hi) => {
  const { T, at, ix, R, N } = gpuBkNodes(), P = R.z;
  const g = T.vec2(p.x.sub(R.x), p.z.negate().sub(R.y)).mul(P.div(1000)).toVar(), c = T.floor(g.div(P));
  const s = gpuBkCell(T, ix, N, c).toVar(), l = T.clamp(g.sub(c.mul(P)), T.vec2(0.5), T.vec2(P.sub(0.5)));
  const uv = T.floor(s.rg.mul(255).add(0.5)).mul(P).add(l).div(T.vec2(T.textureSize(at, T.int(0))));
  const t = at.sample(uv).level(0), v = T.mix(T.vec2(1), hi ? t.ag : t.br, s.a); // s.a = infaden
  return T.select(s.b.lessThan(0.5), T.vec4(1, 1, 0, 0), T.vec4(v, 0, 1));
};
H.gpuBkFade = p => {
  const { T, ix, R, N } = gpuBkNodes(), v = T.vec2(p.x.sub(R.x), p.z.negate().sub(R.y)).div(1000), c = T.floor(v);
  const out = N.x.lessThan(0.5).or(c.x.lessThan(0)).or(c.y.lessThan(0)).or(c.x.greaterThanEqual(N.x)).or(c.y.greaterThanEqual(N.y));
  return T.select(out, T.float(1), gpuBkCell(T, ix, N, c).a);
};
