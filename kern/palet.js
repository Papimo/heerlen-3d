// Zuid-Limburg 3D — kern/palet.js: basispalet, woningdetails, looks (seizoenen), andere gebouwen dimmen.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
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
const U = { uNight: { value: 0 }, uIso: { value: 1 }, uLvl: { value: 1 }, uDim: { value: 0 }, uEye: { value: new THREE.Vector3() },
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
  s.fragmentShader = s.fragmentShader.replace('#include <alphamap_fragment>', `{ highp mat3 snR = transpose(mat3(viewMatrix)); snWP = cameraPosition - snR * vViewPosition;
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
