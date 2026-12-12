// ---------- Shaderrecepten (WebGPU fase 3: één codepad, notes/webgpu.md) ----------
// Elk materiaal krijgt een TSL-node-graaf (gpuMat/mkGpuLib hieronder); ook ?webgl (WebGPURenderer forceWebGL) gebruikt die, three zet TSL om naar GLSL.
// Soorten: roof · wall · terrain · bizwall · tree · cel (celify: eigen materialen in iso/*.js). Geen GLSL-patches meer.
// Na shadeMat kunnen iso/diorama.js (H.dioCut) en kern/post.js er nog knopen bij zetten.
function shadeMat(m, kind, opt = {}) { return gpuMat(m, kind, opt); }
// celify: cel-look (key = unieke naam). gpu = eigen TSL-stap van de module: { pre, color, post }, lijst stappen of (lib) => stap (zie gpuSet hieronder).
const celify = (m, key, gpu) => shadeMat(m, 'cel', { key: key || '', gpu });
H.celify = celify; // eigen materialen in iso/*.js dezelfde cel-look geven

// ---------- TSL-node-graaf per materiaal ----------
// Werkt op het bestaande materiaal: WebGPURenderer zet een gewoon materiaal bij het bouwen om naar de node-variant en neemt daarbij álle
// eigen velden over (renderer.library.fromMaterial) → hier zetten we outputNode (eigen cel-licht, lit()) en setupPosition (vóór de
// instance-matrix) neer. Modules die de terugkeerwaarde van celify negeren werken dus ook.
// Stap = { pre(p) → p (vertex, lokale positie vóór instancing) · color(F) (albedo/emissie/glas, vóór het licht) · post(F) (na het licht in
// sRGB, vlak vóór de uitvoer) · foot (knoop: voet voor contactschaduw op muren) }.
// F (fragment, alleen binnen color/post): col/em/glass/gloss/winR/win (vars, = diffuseColor/totalEmissiveRadiance/gGlass/gGloss/gWinR/gWin),
// W = wereldpositie, V = naar de camera, Nf = vlaknormaal (naar de camera), N = normaal voor het licht, s = sRGB-kleur (alleen in post), L = lib.
// Vervallen (stap 7): gevelstijl A/D (→ B), halve precisie (H.mp). Bladnormaal = GL.leaf (m.mrtNode, vaste kijknormaal).
let GPU_KEY = 0; // gpuSet: teller voor unieke programmasleutels
const GPU_MATS = new Set(); // materialen met gpuSet (opnieuw opbouwen bij H.gpuPatch)
const GPATCH = { terrain: [], wall: [], roof: [] }; // aanhaakpunten uit iso/*.js per soort, via H.gpuPatch
H.gpuReAll = () => { for (const m of GPU_MATS) m.userData.gpuRe(); redraw(); }; // kern/pand.js: pand-opslag gewisseld (B5)
H.gpuPatch = (kind, name, stage) => {
  const L = GPATCH[kind], i = L.findIndex(p => p.name === name); if (i >= 0) L.splice(i, 1);
  if (stage) L.push({ name, ...stage });
  for (const m of GPU_MATS) if (m.userData.gpuKind === kind) m.userData.gpuRe();
  redraw();
};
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

  // B5: pand-data lezen uit de storage buffer (H.pandBuf, WebGPU) of de textuur (forceWebGL / ?pandtex). Rij = texelrij erbij (0–2).
  const pandLd = aP => { const sb = H.pandBuf?.();
    if (!sb) return row => tld(GU.uPand, aP.add(T.ivec2(0, row)), PB);
    const S = T.storage(sb, 'vec4', sb.count).toReadOnly().onRenderUpdate(() => H.pand.buf || undefined);
    return row => S.element(T.int(aP.y.add(row)).mul(PW).add(T.int(aP.x))); };
  // ---- pand-textuur (kern/pand.js): A = (groei-start, voet, seed, bouwjaar), B = (dakopp., hoogte dm, lange as, biz), C = oplichten ----
  function pand() {
    const aP = T.ivec2(T.attribute('aPand', 'vec2').add(0.5)), ld = pandLd(aP);
    const A = ld(0), B = ld(1), C = ld(2), era = un(GU.uEra), eraC = un(GU.uEraC), gon = un(GU.uGOn), gt = un(GU.uGT), gdur = un(GU.uGDur);
    const biz = v2(B.w.div(256).floor(), B.w.mod(256)).div(255);
    return { A, B, era, gon, gt, gdur,
      vS: T.varying(A.z), vI: T.varying(v4(A.w, B.x, A.y, B.z)), vHt: T.varying(B.y.mul(0.1)), vBz: T.varying(v2(biz.x.sub(0.5).mul(Math.PI), biz.y)),
      vHl: T.varying(T.select(eraC.w.greaterThan(0.5).and(C.w.lessThan(0.5)).and(A.w.greaterThanEqual(era.x)).and(A.w.lessThanEqual(era.y)), v4(eraC.xyz, 2), C)),
      vHk: T.varying(T.select(un(GU.uBiz).y.lessThan(0.5).or(gon.lessThan(0.5)), f(1), gt.sub(A.x).sub(gdur).div(BIZ_FADE).clamp(0, 1))) };
  }
  // panden groeien uit de grond + bouwjaar-filter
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
    else if (PDBG === 2) { const A = pandLd(aP)(0); F.col.assign(v3(T.fract(A.z.mul(7)), T.fract(A.w.div(10)), fx)); }
    else F.col.assign(v3(fx, fy, 0.5));
    F.glass.assign(0); F.gloss.assign(0); };

  // ---- kleur daken (mijnstreek + anime + gevelstijl B + Strakke lijn + oplichten) ----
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

  // ---- kleur gevels (anime + gevelstijl B + dakrand C + oplichten) ----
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

  // ---- avondramen + etalage (na palWall: F.hlIn/hlLip/hlHb/u) ----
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
  // ---- gevel bedrijfspand (kern/oplichten.js matWall), u = { uCol, uColS, uBand, uGlow } ----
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
  // ---- terreinkaart kaartfilter op terrein in iso, niet als de eigen grond er overheen ligt ----
  const terrKaart = { color(F) { if (GPATCH.terrain.some(p => p.name === 'ground')) return;
    const c0 = T.pow(T.max(F.col, 0), v3(1 / 2.2)), c1 = T.mix(v3(T.dot(c0, v3(0.2126, 0.7152, 0.0722))), c0, 1.25), c2 = c1.sub(0.5).mul(0.85).add(0.5).mul(1.06);
    F.col.assign(T.pow(T.clamp(c2, 0, 1), v3(2.2))); } };
  // ---- bosbomen groeien/krimpen (aTA < 0 = krimpt tot −aTA) ----
  const treeGrow = { pre: p => { const a = T.attribute('aTA', 'float'), tt = un(TREE_U.uTT);
    return p.mul(sm3(T.select(a.lessThan(0), a.negate().sub(tt).div(0.3), tt.sub(a).div(TREE_FADE)).clamp(0, 1))); } };
  // ---- seizoenen (seasonLeaf/seasonRoof; seasonGround/2 voor de grond, chat C) ----
  // R5 seizoenvarianten (?seiz=0|a|b, kern/palet.js H.seizV; design/r5_seizoenen.html). '0' = v0.26. Vaste getallen per variant → geen extra werk per pixel.
  const SZT = { '0': { hp: [[0.3, [0.42, 0.11, 0.025]], [0.48, [0.58, 0.25, 0.03]], [0.64, [0.80, 0.55, 0.05]], [0.74, [0.55, 0.05, 0.02]], [0.84, [0.62, 0.42, 0.05]]], hpE: [1.05, 0.95, 0.6], hpS: 1, hpK: 1,
      gH: [1.3, 1, 0.55], gHk: 0.75, fG: [1.25, 1, 0.5], fL: [[0.36, 0.13, 0.03], [0.62, 0.33, 0.05]], fSt: 0.82, fS: [[0.7, 0.3, 0.04], [0.75, 0.55, 0.08]], fSk: 0.7,
      wTc: 0.9, wTl: 0.95, wR: 1, wRp: 0, wG: 1, wU: 0.93, wPd: 0.8, wPs: 0.6, wPp: 0, wW: 1, wSn: [0.80, 0.84, 0.90],
      lB: 0.14, lW: 0, lP: [0.92, 0.55, 0.66], lL: [1.15, 1.35, 0.75], gL: [1.05, 1.15, 0.85], lD: 0 },
    a: { // rustig/realistisch: herfst bruin-oker met nog wat groen, winter = rijp (dun wit, wegen schoon), lente zacht + bloesem
      hp: [[0.22, [0.30, 0.12, 0.035]], [0.42, [0.40, 0.22, 0.05]], [0.5, [0.50, 0.33, 0.07]], [0.58, [0.46, 0.10, 0.03]], [0.76, [0.27, 0.22, 0.06]]], hpE: [0.95, 0.95, 0.7], hpS: 0.85, hpK: 0.85,
      gH: [1.06, 0.97, 0.78], gHk: 0.7, fG: [1.06, 0.97, 0.78], fL: [[0.30, 0.15, 0.06], [0.50, 0.32, 0.10]], fSt: 0.9, fS: [[0.50, 0.24, 0.06], [0.60, 0.42, 0.12]], fSk: 0.5,
      wTc: 0.3, wTl: 0.4, wR: 0.45, wRp: 0, wG: 0.7, wU: 0.62, wPd: 0.9, wPs: 0, wPp: 0, wW: 0.35, wSn: [0.80, 0.84, 0.88],
      lB: 0.17, lW: 0.08, lP: [0.9, 0.62, 0.70], lL: [1.02, 1.1, 0.88], gL: [1.0, 1.04, 0.95], lD: 0.985 },
    b: { // uitgesproken: herfst rood-koper-oranje (weinig geel), winter = dooi (sneeuw in plekken), lente vol bloesem + bloemen
      hp: [[0.25, [0.50, 0.07, 0.025]], [0.45, [0.62, 0.20, 0.03]], [0.62, [0.72, 0.34, 0.04]], [0.72, [0.66, 0.46, 0.06]], [0.86, [0.32, 0.13, 0.04]]], hpE: [1, 0.9, 0.6], hpS: 1, hpK: 0.78,
      gH: [1.14, 0.96, 0.64], gHk: 0.75, fG: [1.14, 0.96, 0.64], fL: [[0.42, 0.12, 0.03], [0.62, 0.28, 0.05]], fSt: 0.8, fS: [[0.70, 0.22, 0.04], [0.72, 0.42, 0.06]], fSk: 0.7,
      wTc: 0.6, wTl: 0.6, wR: 1, wRp: 38, wG: 0.85, wU: 0.93, wPd: 0.85, wPs: 0.5, wPp: 22, wW: 0.6, wSn: [0.82, 0.85, 0.90],
      lB: 0.3, lW: 0.13, lP: [0.92, 0.58, 0.68], lL: [1.05, 1.15, 0.84], gL: [1.02, 1.07, 0.92], lD: 0.96 } };
  // standaard (gebruiker 2026-12-12, design/r5): herfst B, winter B, lente 0 (schemer A in kern/palet.js); ?seiz=0 = v0.26, ?seiz=a|b = hele variant
  const SZ = H.seizV ? { ...SZT[H.seizV] } : { ...SZT['0'] };
  if (!H.seizV) for (const k of ['hp', 'hpE', 'hpS', 'hpK', 'gH', 'gHk', 'fG', 'fL', 'fSt', 'fS', 'fSk', 'wTc', 'wTl', 'wR', 'wRp', 'wG', 'wU', 'wPd', 'wPs', 'wPp', 'wW', 'wSn']) SZ[k] = SZT.b[k];
  SZ.wSn = v3(...SZ.wSn);
  const seasonLeaf = { color(F) { const S = un(U.uSeason);
    T.If(S.greaterThan(0.5), () => {
      const c = F.col.toVar(), up = F.Nf.y.abs(), leaf = T.smoothstep(0, 0.015, c.y.sub(T.max(c.x, c.z))), r = snHash(c), lum = T.dot(c, v3(0.2126, 0.7152, 0.0722));
      const con = c.z.greaterThan(c.x.mul(1.05)), o = v3(0).toVar(); // naaldbomen (blauwgroen)
      T.If(S.lessThan(1.5), () => { // herfst: plukken van ±80 m per soort
        const n = snN(F.W.xz.div(85)).mul(0.75).add(r.mul(0.25));
        const hp = SZ.hp.reduceRight((e, [t, k]) => T.select(n.lessThan(t), v3(...k), e), c.mul(v3(...SZ.hpE)));
        o.assign(hp.mul(lum.mul(2.2).add(0.6)).mul(snHash(c.add(3.1)).mul(0.2).add(0.9)).mul(SZ.hpK));
        if (SZ.hpS < 1) o.assign(T.mix(v3(T.dot(o, v3(0.2126, 0.7152, 0.0722))), o, SZ.hpS));
        F.col.assign(T.select(con, c.mul(v3(0.92, 0.95, 0.9)), T.mix(c, o, leaf)));
      }).ElseIf(S.lessThan(2.5), () => { // winter: naald donkergroen met sneeuw, loof kaal en wit bestoven
        o.assign(T.select(con, T.mix(c.mul(v3(0.55, 0.7, 0.65)), SN.mul(1.04), T.smoothstep(0.35, 0.7, up).mul(SZ.wTc)), T.mix(v3(0.075, 0.064, 0.056).mul(r.mul(0.4).add(0.8)), SN.mul(1.04), T.smoothstep(0.15, 0.5, up).mul(SZ.wTl))));
        F.col.assign(T.mix(c, o, leaf));
      }).Else(() => { F.col.assign(T.mix(c, T.select(r.lessThan(SZ.lB), T.select(r.lessThan(SZ.lW), v3(0.9, 0.87, 0.84), v3(...SZ.lP)), c.mul(v3(...SZ.lL))), leaf)); });
    }); } };
  const seasonRoof = { color(F) { const S = un(U.uSeason);
    T.If(S.greaterThan(1.5).and(S.lessThan(2.5)), () => { const n = snN(F.W.xz.div(7));
      const k = SZ.wRp ? T.smoothstep(0.3, 0.46, snN(F.W.xz.div(SZ.wRp))).mul(0.95) : f(SZ.wR); // B: dooi = sneeuw op een deel van de daken
      F.col.assign(T.mix(F.col, SN.mul(n.mul(0.04).add(1.02)), T.smoothstep(0.12, 0.4, F.Nf.y.abs()).mul(n.mul(0.1).add(0.9)).mul(k))); }); } };
  const seasonGround = (c, wat) => { const S = un(U.uSeason), g = T.smoothstep(0, 0.02, c.y.sub(T.max(c.x, c.z)));
    return T.select(S.lessThan(0.5), c, T.select(S.lessThan(1.5), T.mix(c, c.mul(v3(...SZ.gH)), g.mul(SZ.gHk)), T.select(S.lessThan(2.5), T.mix(c, SZ.wSn, g.mul(0.7).add(0.22).mul(f(1).sub(wat)).mul(SZ.wG)), T.mix(c, c.mul(v3(...SZ.gL)), g)))); };
  const seasonGround2 = (c, wat, s, p) => { // binnen Fn; c lineair, s = sRGB-kleur grondlaag, p = wereld-xz
    const S = un(U.uSeason), Wn = S.greaterThan(1.5).and(S.lessThan(2.5)), Fa = S.greaterThan(0.5).and(S.lessThan(1.5)), o = seasonGround(c, wat).toVar();
    const sat = T.max(s.x, T.max(s.y, s.z)).sub(T.min(s.x, T.min(s.y, s.z))), g = T.smoothstep(0, 0.03, s.y.sub(T.max(s.x, s.z))), n = snN(p.div(9)).mul(0.6).add(snN(p.div(2.3)).mul(0.4));
    T.If(Wn, () => {
      const paved = f(1).sub(T.smoothstep(0.05, 0.12, sat)), sn = SZ.wSn.mul(n.mul(0.08).add(0.97));
      const ice = T.mix(v3(0.62, 0.72, 0.80), v3(0.85, 0.9, 0.95), T.smoothstep(0.55, 0.75, snN(p.div(4)))).mul(n.mul(0.08).add(0.92));
      const pk = SZ.wPp ? T.smoothstep(0.28, 0.5, snN(p.div(SZ.wPp)).mul(0.75).add(n.mul(0.25))) : f(1); // B: dooi = sneeuw in plekken
      o.assign(T.select(wat.greaterThan(0.5), T.mix(c, ice, SZ.wW),
        T.mix(T.mix(c, sn, pk.mul(SZ.wU)), T.mix(c.mul(SZ.wPd), sn, T.smoothstep(0.62, 0.8, n).mul(SZ.wPs).mul(pk)), paved)));
    }).ElseIf(Fa.and(wat.lessThanEqual(0.5)), () => {
      const bos = g.mul(f(1).sub(T.smoothstep(0.62, 0.72, s.y))), lt = T.mix(v3(...SZ.fL[0]), v3(...SZ.fL[1]), n);
      const c1 = T.mix(T.mix(c, c.mul(v3(...SZ.fG)), g.mul(0.6)), lt, bos.mul(0.8)), cl = p.div(0.9).floor();
      const sp = T.step(SZ.fSt, snHash(v3(cl, 4.2))).mul(g).mul(f(1).sub(bos));
      o.assign(T.mix(c1, T.mix(v3(...SZ.fS[0]), v3(...SZ.fS[1]), snHash(v3(cl, 8.1))), sp.mul(SZ.fSk)));
    });
    if (SZ.lD) T.If(S.greaterThan(2.5).and(wat.lessThanEqual(0.5)), () => { // lente: paardenbloemen/madeliefjes in het gras
      const cl = p.div(0.7).floor(), sp = T.step(SZ.lD, snHash(v3(cl, 5.3))).mul(g);
      o.assign(T.mix(o, T.select(snHash(v3(cl, 9.7)).lessThan(0.7), v3(0.80, 0.66, 0.08), v3(0.9, 0.9, 0.86)), sp.mul(0.8))); });
    return o; };

  // ---- gebakken licht (iso/bake.js atlas) ----
  const bkV2 = new THREE.Vector2(1, 1), bkSize = T.uniform(bkV2).onRenderUpdate(() => { const t = U.uBk.value, im = (t && t.image) || {}; return bkV2.set(im.width || 1, im.height || 1); });
  const bkIdx = c => { const N = un(U.uBkN), ok = c.x.greaterThanEqual(0).and(c.y.greaterThanEqual(0)).and(c.x.lessThan(T.int(N.x))).and(c.y.lessThan(T.int(N.y)));
    return { ok, t: tld(U.uBkI, T.ivec2(T.max(c.x, 0), T.max(c.y, 0))) }; };
  const bkFade = p => { const R = un(U.uBkR), b = bkIdx(T.ivec2(v2(p.x.sub(R.x), p.z.negate().sub(R.y)).div(1000).floor()));
    return T.select(un(U.uBkN).x.lessThan(0.5), f(1), T.select(b.ok, b.t.w, f(1))); };
  const bake = (p, hi) => { const R = un(U.uBkR), P = R.z, g = v2(p.x.sub(R.x), p.z.negate().sub(R.y)).mul(P.div(1000)), c = T.ivec2(g.div(P).floor()), b = bkIdx(c);
    const l = T.clamp(g.sub(v2(c).mul(P)), f(0.5), P.sub(0.5)), t = tex(U.uBk, b.t.xy.mul(255).add(0.5).floor().mul(P).add(l).div(bkSize));
    const v = T.mix(v2(1), hi ? t.wy : t.zx, b.t.w);
    return T.select(b.ok.and(b.t.z.greaterThanEqual(0.5)), v, v2(1)); };
  // ---- avondlicht van lantaarns (iso/nacht.js) ----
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

  // ---- cel-licht (+ gebakken zon/AO); o.bake: 'surf' | 'low' | 'terr' | 'wall' | null (sky), o.foot = voet (muren) ----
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

  // ---- bladnormaal: boomkronen schrijven een vaste kijknormaal in de MRT-normaal (kern/post.js gpuInit, naam 'normal')
  // → geen facetlijnen binnen de kroon, alleen het silhouet (diepte). cond = TSL-bool (alleen daar), zonder = heel het materiaal.
  const leaf = (m, cond) => { const fix = v4(T.packNormalToRGB(v3(0, 0, 1)), 1);
    m.mrtNode = T.mrt({ normal: cond ? T.select(cond, fix, v4(T.packNormalToRGB(T.normalView), 1)) : fix }); };
  // ---- materiaal samenstellen ----
  function gpuSet(m, o) { // o = { stages, bake, kind }
    const build = () => {
      const st = (typeof o.stages === 'function' ? o.stages() : o.stages).flat().filter(Boolean), foot = st.find(s => s.foot)?.foot;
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
      // gewoon Lambert-materiaal geeft de standaardsleutel → dak, muur en alle cel-materialen deelden één shader (muren in dakrood)
      const key = 'h3d-' + o.kind + '-' + (++GPU_KEY); m.customProgramCacheKey = () => key;
      m.needsUpdate = true;
    };
    m.userData.gpuKind = o.kind; m.userData.gpuRe = () => build(); GPU_MATS.add(m);
    build(); return m;
  }
  const bakeKind = key => key.startsWith('sky-') ? null : /wall/.test(key) ? 'wall' : /^(prop|traffic|farm)/.test(key) ? 'low' : 'surf';
  // stappen per soort (vaste volgorde)
  function mat(m, kind, opt = {}) {
    // stappen als functie: bij gpuRe (H.gpuReAll, B5) opnieuw pand() → storage buffer ↔ textuur kan nog wisselen (WebGPU-adapter faalt → WebGL2)
    if (kind === 'roof') return gpuSet(m, { kind, bake: 'surf', stages: () => { const d = pand(); return [palRoof(d), GPATCH.roof, seasonRoof, grow(d)]; } });
    if (kind === 'wall') return gpuSet(m, { kind, bake: 'wall', stages: () => { const d = pand(); return [palWall(d), ramen(d), GPATCH.wall, grow(d)]; } });
    if (kind === 'terrain') { // diorama knipt het terrein (verzoek B): maskNode AND H.dioCut(0); iso/diorama.js laadt later → pas bij bouwen opvragen
      const k = T.Fn(() => H.dioCut?.(0) ?? T.bool(true))(); m.maskNode = m.maskNode ? m.maskNode.and(k) : k;
      return gpuSet(m, { kind, bake: 'terr', stages: [terrKaart, GPATCH.terrain] }); }
    if (kind === 'bizwall') return gpuSet(m, { kind, bake: 'wall', stages: [bizBand(opt.data)] });
    if (kind === 'tree') { leaf(m); return gpuSet(m, { kind, bake: 'surf', stages: [treeGrow, seasonLeaf] }); }
    if (opt.key === 'groenkroon') leaf(m);
    let g = opt.gpu || m.userData.gpu; if (typeof g === 'function') g = g(GL); // celify: eigen TSL-stap van de module, ook als (lib) => stap
    gpuSet(m, { kind: 'cel', bake: bakeKind(opt.key || ''), stages: [g] }); H.dioCutMat?.(m); return m; // ronde 4: meteen afknippen (iso/diorama.js), anders 1e beeld zonder + 2e shader na scan
  }
  // gewoon (niet-cel) materiaal met alleen een nabewerking in sRGB : post(s) met s = vec4-var
  function plain(m, post) { const key = 'h3d-plain-' + (++GPU_KEY); m.customProgramCacheKey = () => key; m.outputNode = T.Fn(() => { const c = T.output, s = v4(T.pow(T.max(c.xyz, 0), v3(1 / 2.2)), c.w).toVar(); post(s); return v4(T.pow(T.max(s.xyz, 0), v3(2.2)), s.w); })(); m.needsUpdate = true; return m; }
  GL = { T, un, plain, tex, tld, lin, pick, gBox, bzH, bzN, h21, snHash, snN, sm3, seasonLeaf, seasonRoof, seasonGround, seasonGround2, bake, bkFade, lampL, skyR, lit, gpuSet, mat, leaf };
  return GL;
}
function gpuMat(m, kind, opt) { return gpuLib().mat(m, kind, opt); }
