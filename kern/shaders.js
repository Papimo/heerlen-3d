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
  if (H.GPU) return gpuMat(m, kind, opt); // ?webgpu: node-graaf (TSL) op hetzelfde materiaal i.p.v. onBeforeCompile
  if (H.PROEF) return proefMat(m, kind); // ?proefwebgl: zelfde als gpuMat, in GLSL
  const steps = (opt.steps || RECIPE[kind]).map(x => { const i = x.indexOf(':'); return i < 0 ? [SHP[x], ''] : [SHP[x.slice(0, i)], x.slice(i + 1)]; });
  const ctx = { m, own: opt.own, data: opt.data, r: null };
  m.onBeforeCompile = (s, r) => { ctx.r = r; for (const [f, a] of steps) f(s, a, ctx); };
  const k = shKey(kind, opt.key ?? (RECIPE[kind] ? kind : '')); if (k) m.customProgramCacheKey = k;
  return m;
}
// celify: eigen onBeforeCompile + cel-look (key = unieke naam; zonder key geen eigen programma-sleutel).
// gpu = TSL-tegenhanger van de eigen patch onder ?webgpu: stap { pre, color, post }, lijst stappen of (lib) => stap (zie gpuSet hieronder); eigen GLSL telt daar niet.
const celify = (m, key, gpu) => shadeMat(m, 'cel', { own: m.onBeforeCompile, steps: celSteps(key || ''), key: key || '', gpu });
H.celify = celify; // eigen materialen in iso/*.js dezelfde cel-look geven
H.SH_RECIPE = RECIPE;

// ---------- WebGPU (?webgpu, stap 7a): dezelfde stukken als TSL-node-graaf ----------
// Werkt op het bestaande materiaal: WebGPURenderer zet een gewoon materiaal bij het bouwen om naar de node-variant en neemt daarbij álle
// eigen velden over (renderer.library.fromMaterial) → hier zetten we outputNode (eigen cel-licht = LIT_MAIN) en setupPosition (vóór de
// instance-matrix, = GLSL 'transformed') neer. Modules die de terugkeerwaarde van celify negeren werken dus ook.
// Stap = { pre(p) → p (vertex, lokale positie vóór instancing) · color(F) (albedo/emissie/glas, vóór het licht) · post(F) (na het licht in
// sRGB = de oude gl_FragColor-patches na dithering_fragment) · foot (knoop: voet voor contactschaduw op muren) }.
// F (fragment, alleen binnen color/post): col/em/glass/gloss/winR/win (vars, = diffuseColor/totalEmissiveRadiance/gGlass/gGloss/gWinR/gWin),
// W = wereldpositie, V = naar de camera, Nf = vlaknormaal (naar de camera), N = normaal voor het licht, s = sRGB-kleur (alleen in post), L = lib.
// Vervallen onder WebGPU (stappenplan.md): gevelstijl A/D (→ B), H.mp. leafNrm → GL.leaf (m.mrtNode, vaste kijknormaal).
let GPU_KEY = 0; // gpuSet: teller voor unieke programmasleutels
const GPU_MATS = new Set(); // materialen met gpuSet (opnieuw opbouwen bij H.gpuPatch)
const GPATCH = { terrain: [], wall: [], roof: [] }; // TSL-tegenhanger van PATCH (H.patchTerrain/Wall/Roof), via H.gpuPatch
H.gpuPatch = (kind, name, stage) => {
  const L = GPATCH[kind], i = L.findIndex(p => p.name === name); if (i >= 0) L.splice(i, 1);
  if (stage) L.push({ name, ...stage });
  for (const m of GPU_MATS) if (m.userData.gpuKind === kind) m.userData.gpuRe();
  redraw();
};
H.gpuPandTex = () => {}; // kern/pand.js roept dit nog aan; pand-textuur wordt nu per beeld gelezen (onRenderUpdate)
let GL = null; const gpuLib = () => GL ||= mkGpuLib(); H.gpuLib = gpuLib; // ook voor chat B/C (seizoen op de grond, hashes, licht)
function mkGpuLib() {
  const T = THREE.TSL, f = T.float, v2 = T.vec2, v3 = T.vec3, v4 = T.vec4;
  const UN = new Map(), un = o => { let n = UN.get(o); if (!n) UN.set(o, n = T.uniform(o.value).onRenderUpdate(() => o.value)); return n; }; // gedeeld {value}-object → uniform, elk beeld overnemen
  const BL = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); BL.needsUpdate = true;
  const PB = new THREE.DataTexture(new Float32Array(4 * 3), 1, 3, THREE.RGBAFormat, THREE.FloatType); PB.needsUpdate = true;
  const tsrc = (o, b = BL) => () => o.value || b;
  // nm: niet samenvoegen. three r187 geeft textuur-knopen met dezelfde textuur bij het bouwen één binding (hash = uuid) → uBk/uBkI/tLmp/tLmpH
  // (allemaal nog BL) lazen daarna samen één textuur. Met mergeable = false eigen binding per knoop, ook na de wissel via onRenderUpdate.
  const nm = n => { n.mergeable = false; return n; };
  const tex = (o, uv) => nm(T.texture(o.value || BL, uv, f(0))).onRenderUpdate(tsrc(o)); // level 0: mag binnen If (WGSL: geen afgeleiden nodig)
  const tld = (o, c, b = BL) => nm(T.textureLoad(o.value || b, c)).onRenderUpdate(tsrc(o, b));
  const lin = h => { const c = new THREE.Color(h); return v3(c.r, c.g, c.b); };
  const pick = (list, x) => { let r = lin(list.at(-1)); for (let k = list.length - 2; k >= 0; k--) r = T.select(x.lessThan((k + 1) / list.length), lin(list[k]), r); return r; };
  const gBox = (q, a, b, c, d) => T.step(a, q.x).mul(T.step(q.x, b)).mul(T.step(c, q.y)).mul(T.step(q.y, d));
  // gBoxA: zelfde met zachte rand van ±1 pixel (w = pixelmaat in q-eenheden); v0.21.11: kozijnen/roedes (8 cm) korrelden tijdens rijden
  const gBoxA = (q, a, b, c, d, w) => T.smoothstep(T.float(a).sub(w.x), T.float(a).add(w.x), q.x).mul(T.smoothstep(T.float(b).add(w.x), T.float(b).sub(w.x), q.x)).mul(T.smoothstep(T.float(c).sub(w.y), T.float(c).add(w.y), q.y)).mul(T.smoothstep(T.float(d).add(w.y), T.float(d).sub(w.y), q.y));
  const bzH = q => T.fract(T.sin(T.dot(q, v2(127.1, 311.7))).mul(43758.5453));
  const sm3 = x => x.mul(x).mul(f(3).sub(x.mul(2)));
  const bzN = q => { const i = q.floor(), w = sm3(q.fract());
    return T.mix(T.mix(bzH(i), bzH(i.add(v2(1, 0))), w.x), T.mix(bzH(i.add(v2(0, 1))), bzH(i.add(v2(1, 1))), w.x), w.y); };
  const h21 = p => { const q0 = T.fract(v3(p.x, p.y, p.x).mul(0.1031)), q = q0.add(T.dot(q0, q0.yzx.add(33.33))); return T.fract(q.x.add(q.y).mul(q.z)); };
  const snHash = c => { const q0 = T.fract(c.mul(0.1031)), q = q0.add(T.dot(q0, q0.zyx.add(31.32))); return T.fract(q.x.add(q.y).mul(q.z)); };
  const snN = p => { const i = p.floor(), w = sm3(p.fract()), h = o => snHash(v3(i.add(o), 1.7));
    return T.select(un(U.uCl).greaterThan(0.5), f(0.5), T.mix(T.mix(h(v2(0, 0)), h(v2(1, 0)), w.x), T.mix(h(v2(0, 1)), h(v2(1, 1)), w.x), w.y)); };
  const gray = c => v3(T.dot(c, v3(0.3, 0.59, 0.11)));
  const SN = v3(0.80, 0.84, 0.90);

  // ---- pand-textuur (= PAND_GLSL): A = (groei-start, voet, seed, bouwjaar), B = (dakopp., hoogte dm, lange as, biz), C = oplichten ----
  function pand() {
    const aP = T.ivec2(T.attribute('aPand', 'vec2').add(0.5)), ld = row => tld(GU.uPand, aP.add(T.ivec2(0, row)), PB);
    const A = ld(0), B = ld(1), C = ld(2), era = un(GU.uEra), eraC = un(GU.uEraC), gon = un(GU.uGOn), gt = un(GU.uGT), gdur = un(GU.uGDur);
    const biz = v2(B.w.div(256).floor(), B.w.mod(256)).div(255);
    return { A, B, era, gon, gt, gdur,
      vS: T.varying(A.z), vI: T.varying(v4(A.w, B.x, A.y, B.z)), vHt: T.varying(B.y.mul(0.1)), vBz: T.varying(v2(biz.x.sub(0.5).mul(Math.PI), biz.y)),
      vHl: T.varying(T.select(eraC.w.greaterThan(0.5).and(C.w.lessThan(0.5)).and(A.w.greaterThanEqual(era.x)).and(A.w.lessThanEqual(era.y)), v4(eraC.xyz, 2), C)),
      vHk: T.varying(T.select(un(GU.uBiz).y.lessThan(0.5).or(gon.lessThan(0.5)), f(1), gt.sub(A.x).sub(gdur).div(BIZ_FADE).clamp(0, 1))) };
  }
  // panden groeien uit de grond + bouwjaar-filter (= GROW_GLSL/addGrow)
  const grow = d => ({ pre: p => {
    const { A, era, gon, gt, gdur } = d, base = A.y, gone = v3(0, -1e5, 0);
    const k = gt.sub(A.x).div(gdur).clamp(0, 1), q = k.sub(1);
    const gy = base.add(p.y.sub(base).mul(q.mul(q).mul(q).mul(2.70158).add(q.mul(q).mul(1.70158)).add(1)));
    const g = T.select(gon.lessThan(0.5), p, T.select(k.lessThanEqual(0), gone, v3(p.x, gy, p.z)));
    const ke = era.z.mul(1.5).sub(A.z.mul(0.5)).clamp(0, 1), fk = f(1).sub(sm3(ke));
    const shrunk = T.select(fk.lessThan(0.01), gone, v3(g.x, base.add(g.y.sub(base).mul(fk)), g.z));
    return T.select(era.z.greaterThan(0).and(A.w.lessThan(era.x).or(A.w.greaterThan(era.y))), shrunk, g);
  } });
  const bzLoc = (w, vBz) => { const dd = v2(T.cos(vBz.x), T.sin(vBz.x)); return v2(T.dot(w.xz, dd), T.dot(w.xz, v2(dd.y.negate(), dd.x))); };
  const isHal = d => d.vBz.y.greaterThan(0.6).and(d.vI.y.greaterThan(2500)).and(d.vHt.lessThan(16));
  const dimmen = (F, p) => { const dm = un(U.uDim); F.col.assign(T.mix(p, gray(p).mul(1.1), dm.mul(0.7))); F.glass.assign(F.glass.mul(f(1).sub(dm))); F.gloss.assign(F.gloss.mul(f(1).sub(dm))); };
  const hlGlow = d => d.vHl.xyz.mul(0.18).mul(un(U.uNight).mul(1.6).add(1));
  // ?pdbg=1|2|3 (WebGPU-zoektocht effen panden): 1 = pand-data via vertex-varyings (seed, bouwjaar, hoogte), 2 = pand-textuur direct in fragment, 3 = alleen aPand-texel
  const PDBG = +(new URLSearchParams(location.search).get('pdbg') || 0);
  const pdbg = (F, d, kind, pc) => { if (!PDBG) return; // 4 = dak rood/muur blauw (welk materiaal tekent wat), 5 = kleur p vóór dimmen/oplichten/ramen
    if (PDBG === 4) { F.col.assign(kind === 'roof' ? v3(1, 0, 0) : v3(0, 0, 1)); F.glass.assign(0); F.gloss.assign(0); return; }
    if (PDBG === 5) { F.col.assign(pc); F.glass.assign(0); F.gloss.assign(0); return; }
    const aP = T.ivec2(T.attribute('aPand', 'vec2').add(0.5)), fx = T.fract(T.float(aP.x).div(16)), fy = T.fract(T.float(aP.y).div(48));
    if (PDBG === 1) F.col.assign(v3(T.fract(d.vS.mul(7)), T.fract(d.vI.x.div(10)), T.fract(d.vHt.div(12))));
    else if (PDBG === 2) { const A = tld(GU.uPand, aP, PB); F.col.assign(v3(T.fract(A.z.mul(7)), T.fract(A.w.div(10)), fx)); }
    else F.col.assign(v3(fx, fy, 0.5));
    F.glass.assign(0); F.gloss.assign(0); };

  // ---- isoPal daken (ROOF_MIJN + ANIME_ROOF + GEV_ROOF B + CLEAN_ROOF + oplichten) ----
  const palRoof = d => ({ color(F) {
    const { vS, vI, vBz, vHl, vHk } = d, W = F.W, uAn = un(U.uAnime), uCl = un(U.uCl), wonA = un(U.uWonA);
    const p = T.uniformArray(U.uPalR.value, 'color').element(T.int(T.fract(vS.mul(7.31)).mul(7.999))).toVar();
    const dn = T.select(F.Nf.y.lessThan(0), F.Nf.negate(), F.Nf), plat = dn.y.greaterThan(0.97), hal = isHal(d);
    const h1 = T.fract(vS.mul(13.7)), rw = W.y.div(0.42), fw = T.fwidth(rw).toVar(), fwX = T.fwidth(W.x).toVar(); // afgeleiden vóór elke If (WGSL)
    const Lc = bzLoc(W, vBz).toVar(), fwL = T.fwidth(Lc.y).toVar();
    const rows = T.select(uCl.greaterThan(0.5), f(0), T.mix(f(1).sub(T.smoothstep(0, fw.mul(1.5).add(0.04), rw.fract())), f(0.08), T.smoothstep(0.3, 0.8, fw))).toVar();
    const ti = h1.mul(3.999), tp = T.select(ti.lessThan(1), v3(0.25, 0.26, 0.28), T.select(ti.lessThan(2), v3(0.62, 0.25, 0.17), T.select(ti.lessThan(3), v3(0.74, 0.39, 0.22), v3(0.36, 0.23, 0.18))));
    p.assign(T.select(plat, T.select(h1.lessThan(0.6), v3(0.30, 0.30, 0.31), v3(0.55, 0.53, 0.49)), tp.mul(f(1).sub(rows.mul(0.25)))));
    const grind = (a, b, k) => p.assign(T.mix(lin(a), lin(b), T.mix(bzH(W.xz.mul(k).floor()), f(0.5), T.smoothstep(0.35, 1, fwX.mul(k)))).mul(bzN(W.xz.mul(0.15)).mul(0.12).add(0.9)));
    T.If(uAn.greaterThan(0.5), () => {
      const yr = T.select(vI.x.greaterThan(1000), vI.x, vS.mul(70).add(1930));
      T.If(plat, () => {
        T.If(hal, () => { // HAL_A
          p.assign(lin('#cfccc4').mul(T.mix(T.step(0.5, Lc.y.fract()).mul(0.05).add(0.95), f(0.975), T.smoothstep(0.25, 0.6, fwL)))); F.gloss.assign(0.35);
        }).Else(() => { // PLAT_D
          const mk = T.fract(vS.mul(3.1)), lf = T.smoothstep(0.25, 0.6, fwL);
          T.If(mk.lessThan(0.34), () => {
            p.assign(lin('#4c4b49').mul(bzH(v2(Lc.y.floor(), vS.mul(9))).mul(0.14).add(0.9)));
            p.assign(p.mul(f(1).sub(T.mix(T.step(Lc.y.fract(), 0.06), f(0.06), lf).mul(0.3)))); F.gloss.assign(0.2);
          }).ElseIf(mk.lessThan(0.67), () => { grind('#aaa498', '#c6c0b3', 5); })
            .Else(() => { grind('#a6a196', '#c2bcaf', 3); const pl = T.smoothstep(0.7, 0.74, bzN(W.xz.mul(0.12).add(vS.mul(40)))); p.assign(T.mix(p, lin('#8ea3b3'), pl)); F.gloss.assign(pl.mul(1.5)); });
        });
      }).Else(() => {
        T.If(yr.lessThan(1940), () => { p.assign(pick(R_OLD, h1)); }).ElseIf(yr.lessThan(1975), () => { p.assign(pick(R_MID, h1)); })
          .Else(() => { p.assign(pick(R_NEW, h1)); F.gloss.assign(0.6); });
        p.assign(p.mul(f(1).sub(rows.mul(0.12))));
      });
      T.If(un(U.uGev).greaterThan(0.5).and(wonA.w.greaterThan(0.5)).and(plat).and(vBz.y.greaterThan(0.6)).and(vI.y.lessThan(400)), () => { // GEV_ROOF B: grind op platte woningdaken (A/D vervallen → B)
        const gf = T.smoothstep(0.08, 0.3, fwX), gr = bzH(W.xz.mul(7).floor()), gb = bzN(W.xz.mul(0.7).add(vS.mul(20)));
        p.assign(T.mix(p, lin('#a9a295').mul(T.mix(gr.mul(0.4).add(0.78), f(0.98), gf)).mul(gb.mul(0.16).add(0.9)), 0.85)); F.gloss.assign(0);
      });
    });
    T.If(uCl.greaterThan(0.5), () => { // CLEAN_ROOF
      const ck = T.fract(vS.mul(3.1));
      T.If(plat, () => { p.assign(T.select(hal, lin('#d2cfc7'), T.select(ck.lessThan(0.34), lin('#8d8a86'), T.select(ck.lessThan(0.67), lin('#bab4a8'), lin('#a8a298'))))); F.gloss.assign(0); })
        .Else(() => { F.gloss.assign(F.gloss.mul(0.4)); });
    });
    dimmen(F, p); pdbg(F, d, 'roof', p);
    T.If(vHl.w.greaterThan(0.5), () => {
      const hlIn = T.select(vHl.w.greaterThan(1.5), f(1), T.select(un(GU.uBiz).x.greaterThan(0.5), f(0.3), f(1)).mul(vHk));
      F.col.assign(T.mix(F.col, vHl.xyz, hlIn)); F.glass.assign(F.glass.mul(f(1).sub(hlIn))); F.gloss.assign(F.gloss.mul(f(1).sub(hlIn)));
      F.em.assign(F.em.add(hlGlow(d).mul(hlIn)));
    });
  } });

  // ---- isoPal gevels (ANIME_WALL + GEV_WALL B + dakrand C + oplichten) ----
  const palWall = d => ({ foot: d.vI.z, color(F) {
    const { vS, vI, vHt, vBz, vHl, vHk } = d, W = F.W, wn = F.Nf, uAn = un(U.uAnime), uGev = un(U.uGev), uCl = un(U.uCl), uMat = un(U.uMat), wonA = un(U.uWonA);
    const p = T.uniformArray(U.uPalW.value, 'color').element(T.int(vS.mul(7.999))).toVar();
    const u = T.select(wn.x.abs().greaterThan(wn.z.abs()), W.z, W.x).toVar(), fwU = T.fwidth(u).toVar(), fwY = T.fwidth(W.y).toVar(); // afgeleiden vóór elke If
    const yr = T.select(vI.x.greaterThan(1000), vI.x, vS.mul(70).add(1930)).toVar();
    const hb = W.y.sub(vI.z).toVar(), ht = vI.z.add(vHt).sub(W.y).toVar(), fy = W.y.sub(1).div(3.1).toVar(), hal = isHal(d);
    T.If(uAn.greaterThan(0.5), () => {
      T.If(yr.lessThan(1965), () => {
        p.assign(pick(W_BRICK, vS));
        T.If(uMat.greaterThan(0.5).and(uCl.lessThan(0.5)), () => { // baksteen: korrel per steen + voeg, alleen dichtbij
          const bf = f(1).sub(T.smoothstep(0.25, 0.6, fwY.div(0.3))), ry = W.y.div(0.3);
          p.assign(p.mul(T.mix(f(1), bzH(v2(u.div(0.9).add(ry.floor().mul(0.5)), ry).floor()).mul(0.16).add(0.9), bf)).mul(bzN(v2(u, W.y).mul(0.5)).mul(0.1).add(0.94)));
          p.assign(T.mix(p, lin('#cbbfae'), T.step(ry.fract(), 0.15).mul(0.6).mul(bf)));
        });
      }).ElseIf(T.fract(vS.mul(5.3)).lessThan(0.35), () => { p.assign(pick(W_MOD, T.fract(vS.mul(3.7)))); })
        .Else(() => { p.assign(pick(W_PALE, vS)); });
      T.If(hal, () => { // PANEL: sandwichpanelen
        const rf = T.smoothstep(0.25, 0.6, fwU);
        p.assign(pick(['#3e4247', '#d9dad6', '#4f6f8f', '#5f7a5a', '#b9bcbd'], T.fract(vS.mul(4.3))).mul(T.mix(T.step(0.5, u.fract()).mul(0.12).add(0.88), f(0.94), rf)));
        p.assign(p.mul(f(1).sub(T.mix(T.step(hb.div(1.2).fract(), 0.04), f(0.04), rf).mul(0.07))));
        p.assign(T.mix(p, pick(MIJN, T.fract(vS.mul(5.7))), T.step(ht, 0.7))); F.gloss.assign(0.25);
      }).ElseIf(uGev.lessThan(0.5), () => { // gevelstijl 0: raamrijen overdag
        const q = v2(u.div(3.2).fract(), fy.fract()), inW = T.step(0.8, hb).mul(T.step(1.1, ht)).mul(T.step(4, vHt));
        const gl = gBox(q, 0.25, 0.75, 0.3, 0.8), far = T.smoothstep(0.25, 0.6, fwU.div(3.2)), g = inW.mul(T.mix(gl, f(0.25), far));
        p.assign(T.mix(p, lin('#6f8299'), g.mul(0.85)));
        F.glass.assign(g.mul(f(1).sub(far.mul(0.5)))); F.winR.assign(bzH(v2(u.div(3.2).floor(), fy.floor()).add(W.xz.div(40).floor())));
        T.If(uMat.greaterThan(0.5), () => { p.assign(p.mul(f(1).sub(inW.mul(gBox(q, 0.22, 0.78, 0.8, 0.86)).mul(0.18)))); });
        p.assign(p.mul(f(1).sub(T.step(ht, 0.35).mul(T.step(4, vHt)).mul(0.16))));
        T.If(vBz.y.greaterThan(0.6).and(T.fract(vS.mul(3.1)).lessThan(0.34)), () => { p.assign(T.mix(p, lin('#cdd1d4'), T.step(ht, 0.35))); });
      });
      T.If(uGev.greaterThan(0.5).and(hal.not()), () => { gevB(F, d, p, u, fwU, yr, hb, ht, fwY); // GEV_WALL B (A/D vervallen → B)
        T.If(un(U.uDak).greaterThan(0.5).and(vBz.y.greaterThan(0.6)).and(vHt.greaterThan(3)), () => { // C: dakrand op platte daken
          p.assign(T.mix(p, lin('#d9d6cf'), T.step(ht, 0.22))); p.assign(p.mul(f(1).sub(T.step(0.22, ht).mul(T.step(ht, 0.34)).mul(0.35))));
        });
      });
    });
    dimmen(F, p);
    F.hlIn = f(0).toVar(); F.hlLip = f(0).toVar(); F.hlHb = f(0).toVar(); F.u = u;
    T.If(vHl.w.greaterThan(1.5), () => { F.hlIn.assign(1); F.col.assign(vHl.xyz); F.em.assign(F.em.add(hlGlow(d))); })
      .ElseIf(vHl.w.greaterThan(0.5), () => { // band begane grond (pui + luifelrand); z: zelfde band, zachter
        F.hlHb.assign(W.y.sub(vI.z).sub(1)); const ba = T.select(un(GU.uBiz).x.greaterThan(0.5), f(0.55), f(1)).mul(vHk);
        const i0 = T.step(F.hlHb, 4), l0 = i0.mul(T.step(3.65, F.hlHb));
        F.col.assign(T.mix(F.col, vHl.xyz.mul(f(1).sub(l0.mul(0.45))), i0.mul(ba))); F.hlIn.assign(i0.mul(ba)); F.hlLip.assign(l0.mul(ba));
        F.em.assign(T.mix(F.em, vHl.xyz.mul(f(1).sub(F.hlLip)).mul(0.32).mul(un(U.uNight).mul(1.6).add(1)), F.hlIn));
      });
    F.glass.assign(F.glass.mul(f(1).sub(F.hlIn))); F.gloss.assign(F.gloss.mul(f(1).sub(F.hlIn))); pdbg(F, d, 'wall', p);
  } });
  function gevB(F, d, p, u, fwU, yr, hb, ht, fwY) { // B echte gevels: raam/kozijn/deur per bouwjaar
    const { vS, vI, vHt, vBz } = d, W = F.W, wonA = un(U.uWonA);
    const old = yr.lessThan(1940), mid = yr.greaterThanEqual(1940).and(yr.lessThan(1975)), strip = mid.and(vHt.greaterThan(9));
    const inW = T.step(4, vHt).mul(T.step(1, ht)).mul(T.step(0.3, hb));
    const cw = T.select(old, f(2.6), T.select(strip, f(1.5), T.select(mid, f(2.4), f(3)))), fh = T.select(old, f(3), f(2.8));
    const cu = u.div(cw), fy = hb.div(fh), q = v2(cu.fract(), fy.fract()).toVar(), id = v2(cu.floor(), fy.floor());
    const far = T.smoothstep(0.25, 0.6, fwU.div(cw)).toVar(), rnd = bzH(id.add(W.xz.div(40).floor()).add(vS.mul(17))).toVar();
    const ground = id.y.lessThan(0.5);
    const R = T.select(old, v4(0.31, 0.69, 0.2, 0.84), T.select(strip, v4(0, 1, 0.36, 0.86), T.select(mid, v4(0.16, 0.84, 0.3, 0.82), v4(0.1, 0.9, 0.16, 0.86)))).toVar();
    T.If(ground.and(old.not()).and(mid.not()).and(vHt.greaterThan(8)), () => { R.assign(v4(0.05, 0.95, 0.05, 0.9)); }); // nieuwbouw: glazen plint
    const kx = f(0.08).div(cw), ky = f(0.08).div(fh);
    const frame = T.select(old, lin('#f4f1ea'), T.select(mid, lin('#c9ccd0'), lin('#3b3f45'))), glass = lin('#3f5f80').mul(q.y.mul(0.5).add(0.8));
    const aw = v2(fwU.div(cw), fwY.div(fh)).mul(0.6).toVar(); // ±0,6 pixel
    const outer = gBoxA(q, R.x, R.y, R.z, R.w, aw).mul(inW).toVar(), inner = gBoxA(q, R.x.add(kx), R.y.sub(kx), R.z.add(ky), R.w.sub(ky), aw).mul(inW).toVar();
    T.If(old, () => { inner.assign(inner.mul(f(1).sub(gBoxA(q, f(0.5).sub(kx.mul(0.5)), f(0.5).add(kx.mul(0.5)), -1, 2, aw))).mul(f(1).sub(gBoxA(q, -1, 2, 0.66, ky.add(0.66), aw)))); }); // roedes
    const dOpt = wonA.x.greaterThan(0.5);
    const hasD = ground.and(rnd.lessThan(T.select(dOpt, f(0.3), f(0.45)))).and(old.or(mid).or(dOpt.and(vHt.lessThanEqual(8)))).and(vHt.greaterThanEqual(4));
    const door = T.select(hasD, gBox(q, 0.3, 0.7, 0, 0.78), f(0)).toVar();
    T.If(door.greaterThan(0.5), () => { outer.assign(0); inner.assign(0); });
    const Q = p.toVar();
    T.If(strip, () => { Q.assign(T.mix(Q, lin('#d8d4cb'), T.step(q.y, 0.16).mul(T.step(0.5, fy)))); }) // betonbanden galerijflat
      .ElseIf(old.not(), () => { Q.assign(Q.mul(f(1).sub(T.step(q.y, 0.03).mul(T.step(0.5, fy)).mul(0.12)))); });
    Q.assign(T.mix(Q, Q.mul(0.72), T.step(hb, 0.5).mul(T.select(old.or(mid), f(1), f(0))))); // plint
    T.If(old, () => { Q.assign(T.mix(Q, lin('#f2efe8'), gBox(q, R.x.sub(0.03), R.y.add(0.03), R.z.sub(ky.mul(1.6)), R.z).mul(inW))); }); // vensterbank
    Q.assign(T.mix(Q, frame, outer));
    const g = T.select(old.and(rnd.greaterThan(0.6)), T.mix(glass, lin('#d8d2c4'), T.step(0.72, q.y)), glass); // vitrage
    Q.assign(T.mix(Q, g, inner.mul(0.8)));
    Q.assign(T.mix(Q, frame, door)); Q.assign(T.mix(Q, pick(['#2f4a3a', '#5a2a26', '#27384f', '#3b3631', '#e4dfd4'], rnd.mul(2.2).fract()), door.mul(gBox(q, kx.add(0.3), f(0.7).sub(kx), 0, f(0.78).sub(ky)))));
    T.If(dOpt.and(hasD), () => { // 2a: deur per pand
      const dp = pick(['#2f4a3a', '#6a2a26', '#24395a', '#3b3631', '#e9e4d8', '#b8862b', '#1f1f22'], T.fract(vS.mul(5.7)));
      const dq = v2(q.x.sub(0.3).div(0.4), q.y.div(0.78)), leaf = gBox(dq, 0.1, 0.9, 0.05, 0.8).mul(door);
      Q.assign(T.mix(Q, dp, leaf)); Q.assign(T.mix(Q, dp.mul(0.74), leaf.mul(gBox(dq, 0.22, 0.78, 0.1, 0.4))));
      Q.assign(T.mix(Q, glass.mul(0.9), leaf.mul(gBox(dq, 0.27, 0.73, 0.5, 0.75)))); Q.assign(T.mix(Q, glass.mul(1.25), door.mul(gBox(dq, 0.1, 0.9, 0.85, 0.96))));
      Q.assign(T.mix(Q, lin('#c9b06a'), leaf.mul(gBox(dq, 0.8, 0.87, 0.4, 0.46)))); Q.assign(T.mix(Q, lin('#bdb8ae'), gBox(q, 0.24, 0.76, 0, 0.045)));
      T.If(old.not(), () => { Q.assign(T.mix(Q, lin('#e8e5de'), gBox(q, 0.2, 0.8, 0.8, 0.85))); Q.assign(Q.mul(f(1).sub(gBox(q, 0.2, 0.8, 0.72, 0.8).mul(0.3)))); });
    });
    T.If(wonA.z.greaterThan(0.5).and(vHt.greaterThan(9)).and(vI.y.greaterThanEqual(250)).and(vBz.y.greaterThan(0.5).or(vHt.greaterThan(12))).and(old.not()).and(fy.greaterThan(1)).and(ht.greaterThan(0.6)), () => { // 5a balkons
      const ax = v2(T.cos(vBz.x), T.sin(vBz.x)), pr0 = v2(ax.y.negate(), ax.x), pr = T.select(pr0.y.lessThan(0), pr0.negate(), pr0);
      const sdw = T.dot(T.normalize(F.Nf.xz.add(1e-5)), pr);
      T.If(sdw.greaterThan(0.7), () => {
        Q.assign(Q.mul(f(1).sub(T.step(0.84, q.y).mul(0.34)))); Q.assign(T.mix(Q, lin('#d5d1c8'), T.step(0.955, q.y)));
        Q.assign(T.mix(Q, pick(['#e9e6df', '#9fb4c2', '#d9a441', '#c8674a', '#6f8fa8'], T.fract(vS.mul(4.3))), T.step(q.y, 0.36).mul(0.93))); Q.assign(T.mix(Q, lin('#f3f1ec'), T.step(0.33, q.y).mul(T.step(q.y, 0.36))));
        Q.assign(Q.mul(f(1).sub(T.step(q.x, 0.035).mul(T.step(q.y, 0.955)).mul(0.45)))); inner.assign(inner.mul(T.step(0.36, q.y)));
      }).ElseIf(sdw.lessThan(-0.7), () => {
        Q.assign(Q.mul(f(1).sub(T.step(0.84, q.y).mul(0.3)))); Q.assign(T.mix(Q, lin('#d5d1c8'), T.step(0.955, q.y)));
        const sp = T.step(0.55, u.mul(5).fract()); Q.assign(T.mix(Q, lin('#5b6166'), T.step(q.y, 0.36).mul(T.max(sp.mul(0.9), T.step(0.33, q.y)))));
      });
    });
    T.If(old, () => { const h4 = T.step(4, vHt); Q.assign(T.mix(Q, lin('#ebe4d6'), T.step(ht, 0.32).mul(h4))); Q.assign(Q.mul(f(1).sub(T.step(0.32, ht).mul(T.step(ht, 0.45)).mul(h4).mul(0.3)))); }); // kroonlijst
    p.assign(T.mix(Q, T.mix(p, glass, inW.mul(0.3)), far));
    F.win.assign(inner); F.winR.assign(rnd); F.glass.assign(inner.mul(f(1).sub(far)).add(far.mul(inW).mul(0.2))); F.gloss.assign(0);
  }

  // ---- avondramen + etalage (= addRamen; na isoPal wall: F.hlIn/hlLip/hlHb/u) ----
  const ramen = d => ({ post(F) {
    const nt = un(U.uNight), W = F.W, vHl = d.vHl;
    T.If(nt.greaterThan(0), () => {
      const u = F.u, fy = W.y.sub(1).div(3.1), q = v2(u.div(3.2).fract(), fy.fract()), cell = v2(u.div(3.2).floor(), fy.floor()).add(W.xz.div(40).floor());
      const st = F.win.greaterThanEqual(0), side = T.step(F.Nf.y.abs(), 0.5), fade = T.smoothstep(700, 2200, T.length(W.sub(un(U.uEye))));
      const win = T.select(st, F.win, gBox(q, 0.25, 0.75, 0.3, 0.8)), wr = T.select(st, T.fract(F.winR.mul(13.7)), h21(cell.add(17.3)));
      const wc0 = T.select(wr.lessThan(0.55), v3(1, 0.66, 0.3), T.select(wr.lessThan(0.78), v3(1, 0.9, 0.72), T.select(wr.lessThan(0.9), v3(0.45, 0.62, 1), T.select(wr.lessThan(0.95), v3(1, 0.45, 0.3), v3(0.7, 0.95, 0.55)))));
      const wc = wc0.mul(T.fract(wr.mul(7.7)).mul(0.8).add(0.6)).mul(T.mix(f(1.15), f(0.8), T.select(st, f(0.5), q.y)));
      const lit = T.select(st, T.step(0.74, F.winR), T.step(0.74, h21(cell)));
      T.If(vHl.w.lessThan(0.5), () => { F.s.assign(F.s.add(wc.mul(T.mix(win.mul(lit), f(0.05), fade)).mul(side).mul(nt).mul(0.6))); })
        .ElseIf(vHl.w.lessThan(1.5), () => { // pand van een plek: etalage in de band + avondramen in categoriekleur
          const hb = F.hlHb, hlIn = F.hlIn, fx = u.div(4).fract(), fy2 = hb.sub(4).div(3.1), g2 = v2(u.div(3.2).fract(), fy2.fract());
          const shop = hlIn.mul(f(1).sub(F.hlLip)).mul(T.step(0.06, fx)).mul(T.step(fx, 0.94)).mul(T.step(0.35, hb)).mul(T.step(hb, 3.45));
          const win2 = f(1).sub(hlIn).mul(gBox(g2, 0.22, 0.78, 0.28, 0.82)), lit2 = T.step(0.25, h21(v2(u.div(3.2).floor(), fy2.floor()).add(W.xz.div(40).floor())));
          const glowC = T.mix(T.pow(T.max(vHl.xyz, 0), v3(1 / 2.2)).mul(1.9), v3(1, 0.86, 0.62), 0.3);
          F.s.assign(F.s.add(side.mul(nt).mul(glowC).mul(T.mix(shop, hlIn.mul(0.15), fade).mul(0.9).add(T.mix(win2.mul(lit2), f(1).sub(hlIn).mul(0.12), fade).mul(0.85)))));
        });
    });
  } });
  // ---- gevel bedrijfspand (= addBizBand), u = { uCol, uColS, uBand, uGlow } ----
  const bizBand = u => { const vB = T.varying(T.attribute('aBase', 'float')); let hb, inB, lip;
    return { foot: vB,
      color(F) { const band = un(u.uBand); hb = F.W.y.sub(vB).toVar(); inB = T.step(hb, band).toVar(); lip = inB.mul(T.step(band.sub(0.35), hb)).toVar();
        F.col.assign(T.mix(F.col, un(u.uCol).mul(f(1).sub(lip.mul(0.45))), inB));
        F.em.assign(T.mix(F.em, un(u.uCol).mul(f(1).sub(lip)).mul(un(u.uGlow)).mul(un(U.uNight).mul(1.6).add(1)), inB)); },
      post(F) { const nt = un(U.uNight), W = F.W, band = un(u.uBand);
        T.If(nt.greaterThan(0), () => {
          const n = F.Nf, side = T.step(n.y.abs(), 0.5), uu = T.select(n.x.abs().greaterThan(n.z.abs()), W.z, W.x), fade = T.smoothstep(700, 2200, T.length(W.sub(un(U.uEye))));
          const fx = uu.div(4).fract(), shop = inB.mul(f(1).sub(lip)).mul(T.step(0.06, fx)).mul(T.step(fx, 0.94)).mul(T.step(0.35, hb)).mul(T.step(hb, band.sub(0.55)));
          const fy = hb.sub(band).div(3.1), g = v2(uu.div(3.2).fract(), fy.fract()), win = f(1).sub(inB).mul(gBox(g, 0.22, 0.78, 0.28, 0.82));
          const lit = T.step(0.25, h21(v2(uu.div(3.2).floor(), fy.floor()).add(W.xz.div(40).floor()))), glowC = T.mix(un(u.uColS).mul(1.9), v3(1, 0.86, 0.62), 0.3);
          F.s.assign(F.s.add(side.mul(nt).mul(glowC).mul(T.mix(shop, inB.mul(0.15), fade).mul(0.9).add(T.mix(win.mul(lit), f(1).sub(inB).mul(0.12), fade).mul(0.85)))));
        }); } };
  };
  // ---- terreinkaart (= addTerrKaart): kaartfilter op terrein in iso, niet als de eigen grond er overheen ligt ----
  const terrKaart = { color(F) { if (GPATCH.terrain.some(p => p.name === 'ground')) return;
    const c0 = T.pow(T.max(F.col, 0), v3(1 / 2.2)), c1 = T.mix(v3(T.dot(c0, v3(0.2126, 0.7152, 0.0722))), c0, 1.25), c2 = c1.sub(0.5).mul(0.85).add(0.5).mul(1.06);
    F.col.assign(T.pow(T.clamp(c2, 0, 1), v3(2.2))); } };
  // ---- bosbomen groeien/krimpen (= addTreeGrow; aTA < 0 = krimpt tot −aTA) ----
  const treeGrow = { pre: p => { const a = T.attribute('aTA', 'float'), tt = un(TREE_U.uTT);
    return p.mul(sm3(T.select(a.lessThan(0), a.negate().sub(tt).div(0.3), tt.sub(a).div(TREE_FADE)).clamp(0, 1))); } };
  // ---- seizoenen (= SEASON_GLSL seasonLeaf/seasonRoof; seasonGround/2 voor de grond, chat C) ----
  const seasonLeaf = { color(F) { const S = un(U.uSeason);
    T.If(S.greaterThan(0.5), () => {
      const c = F.col.toVar(), up = F.Nf.y.abs(), leaf = T.smoothstep(0, 0.015, c.y.sub(T.max(c.x, c.z))), r = snHash(c), lum = T.dot(c, v3(0.2126, 0.7152, 0.0722));
      const con = c.z.greaterThan(c.x.mul(1.05)), o = v3(0).toVar(); // naaldbomen (blauwgroen)
      T.If(S.lessThan(1.5), () => { // herfst: plukken van ±80 m per soort
        const n = snN(F.W.xz.div(85)).mul(0.75).add(r.mul(0.25));
        const hp = T.select(n.lessThan(0.3), v3(0.42, 0.11, 0.025), T.select(n.lessThan(0.48), v3(0.58, 0.25, 0.03), T.select(n.lessThan(0.64), v3(0.80, 0.55, 0.05), T.select(n.lessThan(0.74), v3(0.55, 0.05, 0.02), T.select(n.lessThan(0.84), v3(0.62, 0.42, 0.05), c.mul(v3(1.05, 0.95, 0.6)))))));
        o.assign(hp.mul(lum.mul(2.2).add(0.6)).mul(snHash(c.add(3.1)).mul(0.2).add(0.9)));
        F.col.assign(T.select(con, c.mul(v3(0.92, 0.95, 0.9)), T.mix(c, o, leaf)));
      }).ElseIf(S.lessThan(2.5), () => { // winter: naald donkergroen met sneeuw, loof kaal en wit bestoven
        o.assign(T.select(con, T.mix(c.mul(v3(0.55, 0.7, 0.65)), SN.mul(1.04), T.smoothstep(0.35, 0.7, up).mul(0.9)), T.mix(v3(0.075, 0.064, 0.056).mul(r.mul(0.4).add(0.8)), SN.mul(1.04), T.smoothstep(0.15, 0.5, up).mul(0.95))));
        F.col.assign(T.mix(c, o, leaf));
      }).Else(() => { F.col.assign(T.mix(c, T.select(r.lessThan(0.14), v3(0.92, 0.55, 0.66), c.mul(v3(1.15, 1.35, 0.75))), leaf)); });
    }); } };
  const seasonRoof = { color(F) { const S = un(U.uSeason);
    T.If(S.greaterThan(1.5).and(S.lessThan(2.5)), () => { const n = snN(F.W.xz.div(7));
      F.col.assign(T.mix(F.col, SN.mul(n.mul(0.04).add(1.02)), T.smoothstep(0.12, 0.4, F.Nf.y.abs()).mul(n.mul(0.1).add(0.9)))); }); } };
  const seasonGround = (c, wat) => { const S = un(U.uSeason), g = T.smoothstep(0, 0.02, c.y.sub(T.max(c.x, c.z)));
    return T.select(S.lessThan(0.5), c, T.select(S.lessThan(1.5), T.mix(c, c.mul(v3(1.3, 1, 0.55)), g.mul(0.75)), T.select(S.lessThan(2.5), T.mix(c, SN, g.mul(0.7).add(0.22).mul(f(1).sub(wat))), T.mix(c, c.mul(v3(1.05, 1.15, 0.85)), g)))); };
  const seasonGround2 = (c, wat, s, p) => { // binnen Fn; c lineair, s = sRGB-kleur grondlaag, p = wereld-xz
    const S = un(U.uSeason), Wn = S.greaterThan(1.5).and(S.lessThan(2.5)), Fa = S.greaterThan(0.5).and(S.lessThan(1.5)), o = seasonGround(c, wat).toVar();
    const sat = T.max(s.x, T.max(s.y, s.z)).sub(T.min(s.x, T.min(s.y, s.z))), g = T.smoothstep(0, 0.03, s.y.sub(T.max(s.x, s.z))), n = snN(p.div(9)).mul(0.6).add(snN(p.div(2.3)).mul(0.4));
    T.If(Wn, () => {
      const paved = f(1).sub(T.smoothstep(0.05, 0.12, sat)), sn = SN.mul(n.mul(0.08).add(0.97));
      o.assign(T.select(wat.greaterThan(0.5), T.mix(v3(0.62, 0.72, 0.80), v3(0.85, 0.9, 0.95), T.smoothstep(0.55, 0.75, snN(p.div(4)))).mul(n.mul(0.08).add(0.92)),
        T.mix(T.mix(c, sn, 0.93), T.mix(c.mul(0.8), sn, T.smoothstep(0.62, 0.8, n).mul(0.6)), paved)));
    }).ElseIf(Fa.and(wat.lessThanEqual(0.5)), () => {
      const bos = g.mul(f(1).sub(T.smoothstep(0.62, 0.72, s.y))), lt = T.mix(v3(0.36, 0.13, 0.03), v3(0.62, 0.33, 0.05), n);
      const c1 = T.mix(T.mix(c, c.mul(v3(1.25, 1, 0.5)), g.mul(0.6)), lt, bos.mul(0.8)), cl = p.div(0.9).floor();
      const sp = T.step(0.82, snHash(v3(cl, 4.2))).mul(g).mul(f(1).sub(bos));
      o.assign(T.mix(c1, T.mix(v3(0.7, 0.3, 0.04), v3(0.75, 0.55, 0.08), snHash(v3(cl, 8.1))), sp.mul(0.7)));
    });
    return o; };

  // ---- gebakken licht (= BAKE_GLSL) ----
  const bkV2 = new THREE.Vector2(1, 1), bkSize = T.uniform(bkV2).onRenderUpdate(() => { const t = U.uBk.value, im = (t && t.image) || {}; return bkV2.set(im.width || 1, im.height || 1); });
  const bkIdx = c => { const N = un(U.uBkN), ok = c.x.greaterThanEqual(0).and(c.y.greaterThanEqual(0)).and(c.x.lessThan(T.int(N.x))).and(c.y.lessThan(T.int(N.y)));
    return { ok, t: tld(U.uBkI, T.ivec2(T.max(c.x, 0), T.max(c.y, 0))) }; };
  const bkFade = p => { const R = un(U.uBkR), b = bkIdx(T.ivec2(v2(p.x.sub(R.x), p.z.negate().sub(R.y)).div(1000).floor()));
    return T.select(un(U.uBkN).x.lessThan(0.5), f(1), T.select(b.ok, b.t.w, f(1))); };
  const bake = (p, hi) => { const R = un(U.uBkR), P = R.z, g = v2(p.x.sub(R.x), p.z.negate().sub(R.y)).mul(P.div(1000)), c = T.ivec2(g.div(P).floor()), b = bkIdx(c);
    const l = T.clamp(g.sub(v2(c).mul(P)), f(0.5), P.sub(0.5)), t = tex(U.uBk, b.t.xy.mul(255).add(0.5).floor().mul(P).add(l).div(bkSize));
    const v = T.mix(v2(1), hi ? t.wy : t.zx, b.t.w);
    return T.select(b.ok.and(b.t.z.greaterThanEqual(0.5)), v, v2(1)); };
  // ---- avondlicht van lantaarns (= lampL) ----
  const lampL = (w, N) => { const R = un(U.uLmpR), K = un(U.uLmpK), o = v3(0).toVar(), uv = w.xz.sub(R.xy).mul(R.z);
    T.If(K.greaterThan(0).and(uv.x.greaterThan(0)).and(uv.y.greaterThan(0)).and(uv.x.lessThan(1)).and(uv.y.lessThan(1)), () => {
      const Lc = tex(U.tLmp, uv).xyz;
      T.If(Lc.x.add(Lc.y).add(Lc.z).greaterThan(0.002), () => {
        const top = tex(U.tLmpH, uv).x.mul(127.5).add(R.w), hv = T.smoothstep(top.add(1.5), top.sub(2.5), w.y), e = R.z.mul(2.5), lw = v3(0.3, 0.5, 0.2);
        const sx = o2 => tex(U.tLmp, uv.add(o2)).xyz;
        const gr = v2(T.dot(sx(v2(e, 0)).sub(sx(v2(e.negate(), 0))), lw), T.dot(sx(v2(0, e)).sub(sx(v2(0, e.negate()))), lw));
        const up = T.smoothstep(0.35, 0.8, N.y), face = T.clamp(T.dot(N.xz, gr.div(T.length(gr).add(0.004))).mul(0.9).add(0.25), 0, 1);
        o.assign(Lc.mul(hv).mul(T.mix(face.mul(0.85), f(1), up)).mul(K));
      });
    });
    return o.mul(un(U.uNight)); };
  const skyR = r => T.select(r.y.greaterThanEqual(0), T.mix(un(U.uHor), un(U.uZen), T.smoothstep(0, 0.7, r.y)), T.mix(un(U.uHor).mul(0.8), un(U.uGndC).mul(1.4), T.smoothstep(0, -0.35, r.y)));

  // ---- cel-licht (= LIT_MAIN + BK_SH + addBake-AO); o.bake: 'surf' | 'low' | 'terr' | 'wall' | null (sky), o.foot = voet (muren) ----
  // Live zonschaduw: H.gpuSunSh(F) → float 0–1 (chat C, three-schaduw of eigen TSL-filter); zonder = 1 (alleen gebakken schaduw).
  function lit(F, o) {
    const N = F.N, V = F.V, alb = F.col, baked = un(U.uBaked), bkAO = un(U.uBkAO), sky = !o.bake;
    const bk = v2(1).toVar();
    if (o.bake && o.bake !== 'wall') T.If(baked.greaterThan(0.5).or(bkAO.greaterThan(0.5)), () => { bk.assign(bake(F.W, o.bake === 'surf')); });
    const live = H.gpuSunSh ? H.gpuSunSh(F) : f(1);
    let sh;
    if (sky) sh = live;
    else { const bkLF = T.select(baked.lessThan(0.5), bkFade(F.W), f(1)), s0 = T.select(baked.greaterThan(0.5), o.bake === 'wall' ? f(1) : bk.x, T.mix(f(1), live, bkLF));
      sh = T.select(un(U.uCl).greaterThan(0.5), T.smoothstep(0.42, 0.58, s0), s0).toVar(); }
    const L = un(U.uL), sunC = un(U.uSunC), D = T.pow(T.max(T.dot(N, L), 0), 0.85).mul(sh);
    const amb = T.mix(un(U.uGndC), un(U.uSkyC), N.y.mul(0.5).add(0.5)), col = alb.mul(amb.add(sunC.mul(D))).toVar();
    const fr = f(0.04).add(T.pow(f(1).sub(T.clamp(T.dot(N, V), 0, 1)), 5).mul(0.96)), gl = T.clamp(F.glass.mul(un(U.uGlass)), 0, 1);
    T.If(gl.greaterThan(0), () => { // glas: lucht spiegelen (omhoog geklapt) + zonglinster, per ruit iets scheef
      const Nj = T.normalize(N.add(v3(F.winR, 0, T.fract(F.winR.mul(7.31))).sub(0.5).mul(0.35))), R0 = T.reflect(V.negate(), Nj), Rj = T.normalize(v3(R0.x, R0.y.abs().mul(0.8).add(0.1), R0.z));
      col.assign(T.mix(col, alb.mul(0.3).mul(amb.add(sunC.mul(D))).add(skyR(Rj).mul(fr.mul(0.6).add(0.3))).add(sunC.mul(T.pow(T.max(T.dot(Rj, L), 0), 48)).mul(sh).mul(4)), gl));
    });
    const gs = F.gloss.mul(un(U.uGloss));
    T.If(gs.greaterThan(0), () => { const Hh = T.normalize(L.add(V));
      col.assign(col.add(sunC.mul(T.pow(T.max(T.dot(N, Hh), 0), 24)).mul(sh).mul(0.35).mul(gs)));
      col.assign(T.mix(col, skyR(T.reflect(V.negate(), N)), T.clamp(fr.mul(0.7).mul(gs), 0, 0.6))); });
    if (!sky) T.If(un(U.uNight).greaterThan(0), () => { col.assign(col.add(alb.mul(lampL(F.W, N)))); });
    let ao = null;
    if (o.bake === 'wall') ao = o.foot ? T.mix(f(0.86), f(1), T.smoothstep(0, 1.4, F.W.y.sub(o.foot))) : null;
    else if (o.bake) ao = bk.y;
    const out = col.add(F.em);
    return ao ? T.select(bkAO.greaterThan(0.5), out.mul(ao), out) : out;
  }

  // ---- bladnormaal (= oude leafNrm): boomkronen schrijven een vaste kijknormaal in de MRT-normaal (kern/post.js gpuInit, naam 'normal')
  // → geen facetlijnen binnen de kroon, alleen het silhouet (diepte). cond = TSL-bool (alleen daar), zonder = heel het materiaal.
  const leaf = (m, cond) => { const fix = v4(T.packNormalToRGB(v3(0, 0, 1)), 1);
    m.mrtNode = T.mrt({ normal: cond ? T.select(cond, fix, v4(T.packNormalToRGB(T.normalView), 1)) : fix }); };
  // ---- materiaal samenstellen ----
  function gpuSet(m, o) { // o = { stages, bake, kind }
    const build = () => {
      const st = o.stages.flat().filter(Boolean), foot = st.find(s => s.foot)?.foot;
      m.outputNode = T.Fn(() => {
        const W = T.positionWorld, V = T.normalize(T.cameraWorldMatrix.mul(v4(0, 0, 1, 0)).xyz).toVar();
        const n0 = T.normalize(T.cross(T.dFdx(W), T.dFdy(W))), Nf = T.select(T.dot(n0, V).lessThan(0), n0.negate(), n0).toVar();
        const F = { W, V, Nf, N: m.flatShading ? Nf : T.normalize(T.normalWorld).toVar(), L: GL,
          col: T.diffuseColor.xyz.toVar(), em: (m.emissiveNode ? v3(m.emissiveNode) : m.emissive ? T.materialEmissive : v3(0)).toVar(), glass: f(0).toVar(), gloss: f(0).toVar(), winR: f(0.5).toVar(), win: f(-1).toVar() };
        for (const s of st) if (s.color) s.color(F);
        let out = lit(F, { bake: o.bake, foot });
        const post = st.filter(s => s.post);
        if (post.length) { F.s = T.pow(T.max(out, 0), v3(1 / 2.2)).toVar(); for (const s of post) s.post(F); out = T.pow(T.max(F.s, 0), v3(2.2)); }
        return v4(out, T.diffuseColor.w);
      })();
      const pre = st.filter(s => s.pre);
      if (pre.length) m.setupPosition = function (b) { let p = T.positionLocal; for (const s of pre) p = s.pre(p); T.positionLocal.assign(p); return Object.getPrototypeOf(this).setupPosition.call(this, b); };
      else delete m.setupPosition;
      // eigen programmasleutel per materiaal + per opbouw: three r187 neemt outputNode niet op in de cachesleutel (object → '{}') en een
      // gewoon Lambert-materiaal geeft onBeforeCompile.toString() → dak, muur en alle cel-materialen deelden één shader (muren in dakrood)
      const key = 'h3d-' + o.kind + '-' + (++GPU_KEY); m.customProgramCacheKey = () => key;
      m.needsUpdate = true;
    };
    m.userData.gpuKind = o.kind; m.userData.gpuRe = () => build(); GPU_MATS.add(m);
    build(); return m;
  }
  const bakeKind = key => key.startsWith('sky-') ? null : /wall/.test(key) ? 'wall' : /^(prop|traffic|farm)/.test(key) ? 'low' : 'surf';
  // = RECIPE per soort (volgorde gelijk aan de GLSL-ketens; 'mp' vervalt)
  function mat(m, kind, opt = {}) {
    if (kind === 'roof') { const d = pand(); return gpuSet(m, { kind, bake: 'surf', stages: [palRoof(d), GPATCH.roof, seasonRoof, grow(d)] }); }
    if (kind === 'wall') { const d = pand(); return gpuSet(m, { kind, bake: 'wall', stages: [palWall(d), ramen(d), GPATCH.wall, grow(d)] }); }
    if (kind === 'terrain') { // diorama knipt het terrein (verzoek B): maskNode AND H.dioCut(0); iso/diorama.js laadt later → pas bij bouwen opvragen
      const k = T.Fn(() => H.dioCut?.(0) ?? T.bool(true))(); m.maskNode = m.maskNode ? m.maskNode.and(k) : k;
      return gpuSet(m, { kind, bake: 'terr', stages: [terrKaart, GPATCH.terrain] }); }
    if (kind === 'bizwall') return gpuSet(m, { kind, bake: 'wall', stages: [bizBand(opt.data)] });
    if (kind === 'tree') { leaf(m); return gpuSet(m, { kind, bake: 'surf', stages: [treeGrow, seasonLeaf] }); }
    if (opt.key === 'groenkroon') leaf(m);
    let g = opt.gpu || m.userData.gpu; if (typeof g === 'function') g = g(GL); // celify: eigen TSL-stap van de module, ook als (lib) => stap
    return gpuSet(m, { kind: 'cel', bake: bakeKind(opt.key || ''), stages: [g] });
  }
  // gewoon (niet-cel) materiaal met alleen een nabewerking in sRGB (= oude gl_FragColor-patch): post(s) met s = vec4-var
  function plain(m, post) { const key = 'h3d-plain-' + (++GPU_KEY); m.customProgramCacheKey = () => key; m.outputNode = T.Fn(() => { const c = T.output, s = v4(T.pow(T.max(c.xyz, 0), v3(1 / 2.2)), c.w).toVar(); post(s); return v4(T.pow(T.max(s.xyz, 0), v3(2.2)), s.w); })(); m.needsUpdate = true; return m; }
  GL = { T, un, plain, tex, tld, lin, pick, gBox, bzH, bzN, h21, snHash, snN, sm3, seasonLeaf, seasonRoof, seasonGround, seasonGround2, bake, bkFade, lampL, skyR, lit, gpuSet, mat, leaf };
  return GL;
}
function gpuMat(m, kind, opt) { return gpuLib().mat(m, kind, opt); }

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
