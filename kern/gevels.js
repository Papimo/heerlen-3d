// Zuid-Limburg 3D — kern/gevels.js: gevelstijlen (design/20).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- gevelstijlen (design/20_stijl.html): uGev 1 A maquette · 2 B echte gevels · 3 D schilderij; uDak = C dakrand ----------
// gWin = glasmasker van de dagramen (≥ 0 = stijl actief) → avondramen in MAT.wall gebruiken hetzelfde raster (gWinR = toeval per raam).
const GEV_COMMON = `uniform float uGev, uDak; uniform vec4 uWonA; float gWin = -1.0;
float gBox(vec2 f, vec4 r) { return step(r.x, f.x) * step(f.x, r.y) * step(r.z, f.y) * step(f.y, r.w); }
vec3 gSat(vec3 c, float k) { return max(mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, k), 0.0); }`;
const GEV_WALL = `if (uAnime > 0.5 && !bzHal(vI, vHt)) {
          vec3 wn = normalize(cross(dFdx(vRW), dFdy(vRW)));
          highp float u = abs(wn.x) > abs(wn.z) ? vRW.z : vRW.x, hb = vRW.y - vI.z, ht = vI.z + vHt - vRW.y, yr = vI.x > 1000.0 ? vI.x : 1930.0 + vS * 70.0; // 90: wereld-m → highp
          float inW = step(4.0, vHt) * step(1.0, ht) * step(0.3, hb);
          if (uGev > 0.5 && uGev < 1.5) { // A maquette: gebroken wit, ramen als ondiepe inkeping met lichte vensterbank
            p = mix(${lin('#efebe4')}, ${lin('#e6e4df')}, fract(vS * 9.17)) * (0.98 + 0.03 * fract(vS * 3.3));
            highp float cu = u / 2.8, fy = hb / 3.0; vec2 f = vec2(fract(cu), fract(fy)); float far = smoothstep(0.25, 0.6, fwidth(cu));
            float w = gBox(f, vec4(0.3, 0.7, 0.3, 0.8)) * inW, sill = gBox(f, vec4(0.27, 0.73, 0.25, 0.3)) * inW;
            p *= mix(1.0 - 0.13 * w + 0.05 * sill, 1.0 - 0.04 * inW, far);
            p *= 1.0 - 0.1 * step(ht, 0.3) * step(4.0, vHt);
            gWin = w; gWinR = bzH(vec2(floor(cu), floor(fy)) + floor(vRW.xz / 40.0)); gGlass = 0.0; gGloss = 0.0;
          } else if (uGev > 1.5 && uGev < 2.5) { // B echte gevels: raam/kozijn/deur per bouwjaar
            bool old = yr < 1940.0, mid = yr >= 1940.0 && yr < 1975.0, strip = mid && vHt > 9.0;
            float cw = old ? 2.6 : strip ? 1.5 : mid ? 2.4 : 3.0, fh = old ? 3.0 : 2.8;
            highp float cu = u / cw, fy = hb / fh; highp vec2 f = vec2(fract(cu), fract(fy)), id = vec2(floor(cu), floor(fy));
            float far = smoothstep(0.25, 0.6, fwidth(cu)), rnd = bzH(id + floor(vRW.xz / 40.0) + vS * 17.0);
            vec4 R = old ? vec4(0.31, 0.69, 0.2, 0.84) : strip ? vec4(0.0, 1.0, 0.36, 0.86) : mid ? vec4(0.16, 0.84, 0.3, 0.82) : vec4(0.1, 0.9, 0.16, 0.86);
            float kx = 0.08 / cw, ky = 0.08 / fh;
            vec3 frame = old ? ${lin('#f4f1ea')} : mid ? ${lin('#c9ccd0')} : ${lin('#3b3f45')}, glass = ${lin(/[?&]no30\b/.test(location.search) ? '#3f5262' : '#3f5f80')} * (0.8 + 0.5 * f.y);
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
            q = mix(q, g, inner * ${/[?&]no30\b/.test(location.search) ? '1.0' : '0.8'}); // ontwerp 30 A: ramen zachter in de gevel (?no30 = oud)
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
            highp float cu = u / 2.8, fy = hb / 3.0; highp vec2 f = vec2(fract(cu), fract(fy)), id = vec2(floor(cu), floor(fy));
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
    H.mp(s); // 90 halve precisie (kern/basis.js)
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
  runPatch('wall', s, MAT.wall);
};
celify(MAT.wall, 'wall');
for (const m of [MAT.roof, MAT.wall]) { const prev = m.onBeforeCompile; m.onBeforeCompile = (s, r) => { prev.call(m, s, r); addGrow(s); H.mp(s); }; } // 90 halve precisie (kern/basis.js)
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
