// Zuid-Limburg 3D — kern/licht.js: licht dag/avond/nu, lucht bij rijden, aanhaakpunten shader-stukjes voor iso/*.js.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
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
  #define SHD(t) ${+THREE.REVISION > 160 ? '(t).r' : 'unpackRGBAToDepth(t)'} // schaduwdiepte: r187 = dieptetextuur (BasicShadowMap), r160 = RGBA-gepakt
  #define uIso 1.0 // 89: oude modi weg (0.19) → iso altijd aan, takken vallen bij het compileren weg (U.uIso blijft voor JS)
  uniform float uLvl, uSoft, uGloss, uGlass, uMat, uPerM, uDR, uShT, uShO, uShOP, uShOD; uniform mat4 uShX; uniform sampler2D tShOld; uniform vec3 uShC, uL, uSunC, uSkyC, uGndC, uHor, uZen;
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
  // B6 (v0.16.1; ?no16b6 = oud): dieptevlak van de ontvanger (receiver plane). Elke PCF-/zoeklezing vergelijkt met de diepte die de grond zélf op die
  // plek heeft (helling uit dFdx/dFdy) + halve texel × helling. Zonder dit zag een terreindriehoek die >±5° van de zon af helt zichzelf als 'blokker'
  // (acne): vroeger een vage halve tint, met B3's harde drempel donkere trapvlakken per DEM-driehoek op akkers/weiden.
  vec2 shG(vec3 c) { ${QS.has('no16b6') ? 'return vec2(0.0);' : `vec3 cx = dFdx(c), cy = dFdy(c); float dt = cx.x * cy.y - cx.y * cy.x;
    return abs(dt) > 1e-16 ? vec2(cx.z * cy.y - cy.z * cx.y, cx.x * cy.z - cy.x * cx.z) / dt : vec2(0.0);`} }
  float shZ(vec3 c, vec2 g, vec2 o, float lim) { return c.z + clamp(dot(g, o), -lim, lim); }
  float shPC(sampler2D sm, vec3 c, vec2 g, float pm, float dr) { // zacht filter; zelfde voor nieuwe én vorige kaart (anders sprong de schaduw bij het wisselen naar hoekig, 0.9.2-test3)
    if (c.x < 0.0 || c.x > 1.0 || c.y < 0.0 || c.y > 1.0 || c.z >= 1.0) return 1.0;
    float rot = 6.2831 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float sr = 4.0 * pm, bs = 0.0, bn = 0.0, lim = 4.0 / dr; // lim: vlak hooguit ±4 m doortrekken (randen van panden: onzinnige afgeleiden)
    c.z -= min(0.5 * (abs(g.x) + abs(g.y)) / float(textureSize(sm, 0).x), 2.0 / dr); // texel-afronding × helling
${QS.has('noshfast') ? `
    for (int i = 0; i < 8; i++) { float a = float(i) * 2.39996 + rot, r = sqrt((float(i) + 0.5) / 8.0);
      vec2 o = vec2(cos(a), sin(a)) * r * sr; float d = SHD(texture2D(sm, c.xy + o));
      if (d < shZ(c, g, o, lim)) { bs += d; bn += 1.0; } }
    if (bn < 0.5) return 1.0;
    float pr = clamp((c.z - bs / bn) * dr * uSoft, 0.3, 6.0) * pm, s = 0.0;
    for (int i = 0; i < 12; i++) { float a = float(i) * 2.39996 + rot, r = sqrt((float(i) + 0.5) / 12.0);
      vec2 o = vec2(cos(a), sin(a)) * r * pr; s += step(shZ(c, g, o, lim), SHD(texture2D(sm, c.xy + o))); }
    s /= 12.0;` : `
    // perf (?noshfast = oud): zelfde gouden-hoek-spiraal, maar richting per lezing doordraaien met een vaste matrix (2 i.p.v. 40 sin/cos per pixel);
    // alle 8 zoeklezingen in de schaduw én halfschaduw-straal ≤ zoekstraal → vol in de schaduw, de 12 PCF-lezingen overslaan
    const mat2 GA = mat2(-0.73736888, 0.67549029, -0.67549029, -0.73736888); vec2 d0 = vec2(cos(rot), sin(rot)), dv = d0;
    for (int i = 0; i < 8; i++) { float r = sqrt((float(i) + 0.5) / 8.0);
      vec2 o = dv * (r * sr); float d = SHD(texture2D(sm, c.xy + o)); dv = GA * dv;
      if (d < shZ(c, g, o, lim)) { bs += d; bn += 1.0; } }
    if (bn < 0.5) return 1.0;
    float pr = clamp((c.z - bs / bn) * dr * uSoft, 0.3, 6.0) * pm, s = 0.0;
    if (bn < 7.5 || pr > sr) { dv = d0;
      for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + 0.5) / 12.0);
        vec2 o = dv * (r * pr); s += step(shZ(c, g, o, lim), SHD(texture2D(sm, c.xy + o))); dv = GA * dv; }
      s /= 12.0; }`}
    return s;
  }
  float shOld(vec3 o, vec2 g) { return shPC(tShOld, o, g, uShOP, uShOD); } // vorige schaduwkaart (alleen tijdens het kruisvervagen)
  float shNew(vec3 c, vec2 g) { return shPC(directionalShadowMap[0], c, g, uPerM, uDR); }
  #endif
  float softSh() {
  #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
    if (!receiveShadow) return 1.0;
    vec4 sc = vDirectionalShadowCoord[0]; vec3 c = sc.xyz / sc.w; c.z += directionalLightShadows[0].shadowBias;
    vec4 o = uShX * vec4(sc.xyz / sc.w, 1.0); // lag dit punt al in het vorige schaduwkader? dan vol, anders infaden
    vec2 gN = shG(c), gO = shG(o.xyz); // afgeleiden vóór de vertakkingen
    float s = shNew(c, gN);
    float was = step(0.0, o.x) * step(o.x, 1.0) * step(0.0, o.y) * step(o.y, 1.0);
    if (uShO < 1.0 && was > 0.5) s = mix(shOld(vec3(o.xy, o.z + directionalLightShadows[0].shadowBias), gO), s, uShO); // vorige → nieuwe kaart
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
const MP_KEYS = /^(prop|tree|groen|farm)/; // 90 halve precisie ook op straatmeubilair/bomen/groen/boerderij (main() nagelopen: geen lokale wereld-m)
const celify = (m, key) => { const prev = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { prev.call(m, s, r); addCel(s, key || ''); if (MP_KEYS.test(key || '')) H.mp(s); }; if (key) m.customProgramCacheKey = () => key + (PATCH[key] ? pkey(key) : ''); return m; };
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
        highp float h1 = fract(vS * 13.7), rw = vRW.y / 0.42, fw = fwidth(rw); // 90: hoogte/0,42 m → highp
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
const PLAT_D = `{ highp vec2 L = bzLoc(vRW); float mk = fract(vS * 3.1), lf = smoothstep(0.25, 0.6, fwidth(L.y));
            if (mk < 0.34) { p = ${lin('#4c4b49')} * (0.9 + 0.14 * bzH(vec2(floor(L.y), vS * 9.0))); p *= 1.0 - 0.3 * mix(step(fract(L.y), 0.06), 0.06, lf); gGloss = 0.2; }
            else if (mk < 0.67) { ${GRIND('#aaa498', '#c6c0b3', '5.0')} }
            else { ${GRIND('#a6a196', '#c2bcaf', '3.0')} float pl = smoothstep(0.7, 0.74, bzN(vRW.xz * 0.12 + vS * 40.0)); p = mix(p, ${lin('#8ea3b3')}, pl); gGloss = 1.5 * pl; } }`;
const HAL_A = `{ highp vec2 L = bzLoc(vRW); p = ${lin('#cfccc4')} * mix(0.95 + 0.05 * step(0.5, fract(L.y)), 0.975, smoothstep(0.25, 0.6, fwidth(L.y))); gGloss = 0.35; }`;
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
          highp float u = abs(wn.x) > abs(wn.z) ? vRW.z : vRW.x, fy = (vRW.y - 1.0) / 3.1, hb = vRW.y - vI.z, ht = vI.z + vHt - vRW.y; // 90: wereld-m → highp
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
