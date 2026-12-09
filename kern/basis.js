// Zuid-Limburg 3D — kern/basis.js: H3D-object, gebeurtenissen, MRT-uitvoer, RD↔WGS84, kaartstijlen, scène, groeien op bouwjaar.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// Coördinaten: RD (EPSG:28992) → three: x = RDx − O.x, y = NAP-hoogte, z = −(RDy − O.y)  (noord = −z).
// Data komt uit data/*.js (gebouwd met tools/build-data.cjs) en roept H3D.area/chunk/pois aan.
const H = { chunks: new Map(), listeners: {} };
const H3D = H; // ui.js, labels.js, iso/*.js en data/*.js lezen H3D
// Eén codepad (v0.23.0): three r187 WebGPU-bouw (vendor/three.webgpu.js, incl. THREE.TSL + OrbitControls), alles node-materialen/TSL.
// ?webgl of geen navigator.gpu = dezelfde code via WebGPURenderer({ forceWebGL: true }) (TSL → GLSL); compute bestaat daar niet (fase 2: H.CMP).
H.GPU = true; // oude vlag, altijd waar (GLSL-pad weg)
H.FWGL = !!window.H3D_FWGL; // index.html: ?webgl / geen WebGPU → kern/pand.js init: forceWebGL
H.threeSrc = window.H3D_THREE; // iso/ground.js worker laadt dezelfde three (WebGPU-bouw laadt ook zonder window)
// grootste textuurmaat van de GPU (WebGPU: limits, WebGL-terugval: MAX_TEXTURE_SIZE); 8192 = WebGPU-standaard zolang de renderer nog niet klaar is
H.maxTex = () => { const b = renderer?.backend; return b?.device?.limits?.maxTextureDimension2D || (b?.gl ? b.gl.getParameter(b.gl.MAX_TEXTURE_SIZE) : 0) || 8192; };
const on = (ev, fn) => (H.listeners[ev] ||= []).push(fn);
const TL = {}; H.timeline = () => TL; // B0 (iso/bench.js): ms sinds paginastart van de 1e keer per gebeurtenis; 'inview' = alle vakken in het eerste beeld klaar
const emit = (ev, ...a) => { if (!(ev in TL)) TL[ev] = performance.now(); if (ev === 'progress' && a[1] && a[0] >= a[1] && !TL.inview) TL.inview = performance.now(); (H.listeners[ev] || []).forEach(fn => fn(...a)); };
H.on = on; H.emit = emit; // iso/*.js: eigen gebeurtenissen (bv. 'ground' = grond van een vak geschilderd)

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

// ---------- gebakken licht (iso/bake.js) lezen in node-materialen ----------
// Gebruik (chat A): H.gpuBake(p, hi) → vec4(zon zichtbaar, contactschaduw (1 = open), 0, 1 als gebakken); p = wereldpositie (bv. THREE.TSL.positionWorld),
// hi = JS-bool (true = bovenste oppervlak: daken/kronen = oude 'surf'). H.gpuBkFade(p) → infaden live schaduw 0…1 (1 = geen atlas/buiten).
// Mengen zoals addBake: zon = uBaked ? x : 1; AO alleen bij uBkAO; live schaduw alleen als uBaked = 0 (zie kern/toetsen.js: sun.castShadow volgt dat).
// Atlas: iso/bake.js gpuMats (bake.js spiegelt de plek). Lezen met .level(0) (mag overal). A heeft eigen bake() in kern/shaders.js → dit is reserve.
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
