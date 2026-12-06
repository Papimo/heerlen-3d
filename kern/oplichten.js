// Zuid-Limburg 3D — kern/oplichten.js: eigen modellen: pand verbergen; plekken ↔ panden oplichten.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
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
H.allWalls = on => { H.hlodFull?.(on); return on ? setWallMask(WALL_ALL) : setWallMask(isoWallMask()); }; // A2 bakken: alle muren tekenen, daarna terug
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
