// ---------- Shaderrecepten (WebGPU stap 4, notes/webgpu.md) ----------
// Per materiaalsoort één lijst met stukken in vaste volgorde (RECIPE); shadeMat(m, soort) zet onBeforeCompile + programma-sleutel.
// Elk stuk = losse functie (shader s → s gepatcht) → later per stuk te vervangen door een TSL-versie (node-materiaal) zonder de rest te raken.
// Stuk 'naam:arg' → SHP.naam(s, arg, ctx), ctx = { m, r, own, data }. Volgorde = exact de oude ketens (niets zichtbaars veranderd).
// Waar de stukken wonen: isoPal + GLSL ROOF_MIJN/ANIME_*/GEV_*/CLEAN_ROOF → kern/gevels.js · addLit/addCel/BK_SH/LIT_* → kern/licht.js ·
// addGrow/GROW_GLSL/PAND_GLSL → kern/pand.js · H.seasonize/SEASON_GLSL + addBake/BAKE_GLSL → kern/palet.js · H.mp/H.leafNrm → kern/basis.js ·
// runPatch/PATCH (aanhaakpunten iso/*.js: H.patchRoof/Wall/Terrain) → kern/licht.js · terreinkaart, ramen, bedrijfsband, boomgroei → hieronder.
// Na shadeMat kunnen iso/diorama.js (addCut, sleutel +'|dio') en kern/post.js (diepte-prepass, +'|pre') er nog omheen wikkelen.
const SHP = {
  own: (s, a, c) => c.own && c.own.call(c.m, s, c.r),  // eigen onBeforeCompile van het materiaal (celify)
  isoPal: (s, a) => isoPal(s, a === 'roof'),          // kleur per pand, daken/gevels, oplichten, bedrijfspanden
  ramen: s => addRamen(s),                            // avondramen + etalage (alleen muren)
  terrKaart: s => addTerrKaart(s),                    // kaartfilter op terrein in iso
  bizBand: (s, a, c) => addBizBand(s, c.data),        // band begane grond bedrijfspand (matWall)
  treeGrow: s => addTreeGrow(s),                      // bosbomen groeien/krimpen
  patch: (s, a, c) => runPatch(a, s, c.m),            // aanhaakpunten uit iso/*.js
  season: (s, a) => H.seasonize(s, a),
  leafNrm: s => H.leafNrm(s),
  cel: (s, a) => addCel(s, a),                        // = lit + bake naar sleutel
  lit: (s, a) => addLit(s, BK_SH(a)),
  bake: (s, a) => addBake(s, a),
  grow: s => addGrow(s),                              // panden groeien + bouwjaarfilter + pand-textuur
  mp: s => H.mp(s),                                   // halve precisie in main()
};
const RECIPE = {
  roof:    ['isoPal:roof', 'patch:roof', 'season:roof', 'cel:roof', 'grow', 'mp'],
  wall:    ['isoPal:wall', 'ramen', 'patch:wall', 'cel:wall', 'grow', 'mp'],
  terrain: ['terrKaart', 'patch:terrain', 'lit:bkSun', 'bake:terr', 'mp'],
  bizwall: ['cel:bizwall', 'bizBand'],
  tree:    ['treeGrow', 'season:leaf', 'leafNrm', 'cel:tree', 'mp'], // bosbomen (kern/bossen.js treesFor)
  // overige celify-materialen (iso/*.js, hlroof): ['own', 'cel:<sleutel>'] + 'mp' als de sleutel op MP_KEYS past
};
const MP_KEYS = /^(prop|tree|groen|farm)/; // 90 halve precisie ook op straatmeubilair/bomen/groen/boerderij (main() nagelopen: geen lokale wereld-m)
const celSteps = key => ['own', 'cel:' + key].concat(MP_KEYS.test(key) ? ['mp'] : []);
const shKey = (kind, key) => kind === 'terrain' ? () => 'terr' + pkey('terrain') : key ? () => key + (PATCH[key] ? pkey(key) : '') : null;
function shadeMat(m, kind, opt = {}) {
  if (H.GPU) return gpuMat(m, kind); // ?webgpu: node-materiaal (TSL) i.p.v. onBeforeCompile
  if (H.PROEF) return proefMat(m, kind); // ?proefwebgl: zelfde als gpuMat, in GLSL
  const steps = (opt.steps || RECIPE[kind]).map(x => { const i = x.indexOf(':'); return i < 0 ? [SHP[x], ''] : [SHP[x.slice(0, i)], x.slice(i + 1)]; });
  const ctx = { m, own: opt.own, data: opt.data, r: null };
  m.onBeforeCompile = (s, r) => { ctx.r = r; for (const [f, a] of steps) f(s, a, ctx); };
  const k = shKey(kind, opt.key ?? (RECIPE[kind] ? kind : '')); if (k) m.customProgramCacheKey = k;
  return m;
}
// celify: eigen onBeforeCompile + cel-look (key = unieke naam; zonder key geen eigen programma-sleutel)
const celify = (m, key) => shadeMat(m, 'cel', { own: m.onBeforeCompile, steps: celSteps(key || ''), key: key || '' });
H.celify = celify; // eigen materialen in iso/*.js dezelfde cel-look geven
H.SH_RECIPE = RECIPE;

// ---------- WebGPU-proef (?webgpu, notes/webgpu.md stap 5): daken/muren als node-materiaal + TSL ----------
// Nu: grow (panden groeien + bouwjaar-filter, = GROW_GLSL/addGrow) → positionNode; isoPal alleen basiskleur per pand (palet uPalR/uPalW + uDim) → colorNode.
// Nog niet: gevelstijlen/ramen/oplichten/seizoenen/cel-licht/bake. Overige soorten: materiaal ongewijzigd (three zet Lambert/Basic zelf om; eigen GLSL valt weg).
const GPU_TEX = []; // textureLoad-knopen op de pand-textuur; kern/pand.js pandAlloc geeft een nieuwe textuur door
H.gpuPandTex = t => { for (const n of GPU_TEX) n.value = t; };
let gpuBlank = null;
function gpuMat(m, kind) {
  if (kind !== 'roof' && kind !== 'wall') return m;
  const T = THREE.TSL, roof = kind === 'roof';
  const un = o => T.uniform(o.value).onRenderUpdate(() => o.value); // gedeeld {value}-object (GU/U) elk beeld overnemen
  if (!gpuBlank) { gpuBlank = new THREE.DataTexture(new Float32Array(4 * 3), 1, 3, THREE.RGBAFormat, THREE.FloatType); gpuBlank.needsUpdate = true; }
  const aP = T.ivec2(T.attribute('aPand', 'vec2').add(0.5)); // texel van het pand (PAND_GLSL pandRead)
  const ld = row => { const n = T.textureLoad(GU.uPand.value || gpuBlank, aP.add(T.ivec2(0, row))); GPU_TEX.push(n); return n; };
  const A = ld(0), B = ld(1); // A = (groei-start, voet, seed, bouwjaar), B = (dakopp., hoogte dm, lange as, biz)
  const gt = un(GU.uGT), gon = un(GU.uGOn), gdur = un(GU.uGDur), era = un(GU.uEra);
  const p = T.positionLocal, base = A.y, gone = T.vec3(0, -1e5, 0);
  // growB: uit de grond, klein beetje doorschieten
  const k = gt.sub(A.x).div(gdur).clamp(0, 1), q = k.sub(1);
  const grownY = base.add(p.y.sub(base).mul(q.mul(q).mul(q).mul(2.70158).add(q.mul(q).mul(1.70158)).add(1)));
  const g = T.select(gon.lessThan(0.5), p, T.select(k.lessThanEqual(0), gone, T.vec3(p.x, grownY, p.z)));
  // bouwjaar-filter: rest krimpt de grond in (licht verspringend per pand)
  const yr = A.w, ke = era.z.mul(1.5).sub(A.z.mul(0.5)).clamp(0, 1), f = T.float(1).sub(ke.mul(ke).mul(T.float(3).sub(ke.mul(2))));
  const shrunk = T.select(f.lessThan(0.01), gone, T.vec3(g.x, base.add(g.y.sub(base).mul(f)), g.z));
  const n = new THREE.MeshLambertNodeMaterial({ color: m.color, emissive: m.emissive, flatShading: true, side: m.side, name: kind });
  n.positionNode = T.select(era.z.greaterThan(0).and(yr.lessThan(era.x).or(yr.greaterThan(era.y))), shrunk, g);
  // isoPal (alleen basiskleur): dak = uPalR[fract(seed·7,31)·8], gevel = uPalW[seed·8]; uDim = grijzer
  const seed = T.varying(A.z), pal = T.uniformArray(roof ? U.uPalR.value : U.uPalW.value, 'color');
  const c = pal.element(T.int((roof ? T.fract(seed.mul(7.31)) : seed).mul(7.999)));
  n.colorNode = T.mix(c, T.vec3(c.dot(T.vec3(0.3, 0.59, 0.11)).mul(1.1)), un(U.uDim).mul(0.7));
  void B; // nog niet gebruikt (gevelstijlen/bedrijfspanden)
  return n;
}

// ?proefwebgl: GLSL-tegenhanger van gpuMat (eerlijke meting): daken/muren nieuw Lambert-materiaal met alleen grow + basiskleur per pand;
// overige soorten zonder eigen shaderpatches (zoals WebGPU die negeert)
function proefMat(m, kind) {
  if (kind !== 'roof' && kind !== 'wall') { m.onBeforeCompile = () => {}; m.customProgramCacheKey = () => 'proef'; return m; }
  const roof = kind === 'roof', n = new THREE.MeshLambertMaterial({ color: m.color, emissive: m.emissive, flatShading: true, side: m.side, name: kind });
  n.onBeforeCompile = s => {
    addGrow(s); Object.assign(s.uniforms, { uPalR: U.uPalR, uPalW: U.uPalW, uDim: U.uDim });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying float vPS;').replace('#include <project_vertex>', '#include <project_vertex>\nvPS = pSeed;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPS; uniform vec3 uPalR[8]; uniform vec3 uPalW[8]; uniform float uDim;')
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec3 pc = ${roof ? 'uPalR[int(fract(vPS * 7.31) * 7.999)]' : 'uPalW[int(vPS * 7.999)]'};
      diffuseColor.rgb = mix(pc, vec3(dot(pc, vec3(0.3, 0.59, 0.11)) * 1.1), uDim * 0.7);`);
  };
  n.customProgramCacheKey = () => 'proef' + kind;
  return n;
}

// ---------- stukken (ongewijzigd verhuisd uit gevels/oplichten/bossen) ----------
// kaart op het terrein (+ ondergrond): in iso iets voller/zachter (= canvasfilter saturate 1.25 · contrast 0.85 · brightness 1.06 uit het ontwerp)
function addTerrKaart(s) {
  s.uniforms.uIso = U.uIso; // uIso declareert addLit
  s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      if (uIso > 0.5 && ${PATCH.terrain.some(p => p.name === 'ground') ? 'false' : 'true'}) { // eigen grond (iso/ground.js) overschrijft de kleur toch → filter overslaan
        vec3 c = pow(max(diffuseColor.rgb, 0.0), vec3(1.0 / 2.2));
        c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 1.25);
        c = ((c - 0.5) * 0.85 + 0.5) * 1.06;
        diffuseColor.rgb = pow(clamp(c, 0.0, 1.0), vec3(2.2));
      }`);
}
// ramen: raster per verdieping (3,1 m) op de muur, ±20% brandt; ver weg vervaagd tot gemiddelde gloed. Na isoPal (gebruikt vHl, hlIn, hlLip, hlHb, gWin)
function addRamen(s) {
  s.uniforms.uNight = U.uNight; s.uniforms.uEye = U.uEye;
  s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;')
    .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; uniform float uNight; uniform vec3 uEye;\nfloat h21(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }')
    .replace('#include <dithering_fragment>', `#include <dithering_fragment>
      if (uNight > 0.0) {
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
        highp float u = abs(n.x) > abs(n.z) ? vW.z : vW.x, fy = (vW.y - 1.0) / 3.1; // 90: wereld-m → highp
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
}
// gevel van een bedrijfspand (kern/oplichten.js matWall): band begane grond (pui + luifelrand, 's avonds etalage) + avondramen in categoriekleur; u = uniforms per kleur
function addBizBand(sh, u) {
  Object.assign(sh.uniforms, u, { uNight: U.uNight, uEye: U.uEye });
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
}
// bijkomende bomen groeien zacht uit de grond (aTA = starttijd per boom) i.p.v. ineens te verschijnen
function addTreeGrow(sh) {
  sh.uniforms.uTT = TREE_U.uTT;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTT; attribute float aTA;')
    .replace('#include <begin_vertex>', `#include <begin_vertex>
      { float k = aTA < 0.0 ? clamp((-aTA - uTT) / 0.30, 0.0, 1.0) : clamp((uTT - aTA) / ${TREE_FADE.toFixed(2)}, 0.0, 1.0); k = k * k * (3.0 - 2.0 * k); transformed *= k; }`); // 105: aTA < 0 = krimpt tot −aTA (kern/tegels.js treeCount, TREE_SHRINK)
}
