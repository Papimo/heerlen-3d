// iso/bake.js — A2 gebakken licht. Per vak (1 km) één keer: zonschaduw + contactschaduw (AO) → atlas (RGBA8, 512 px/km ≈ 2 m).
// Stap 1: diepte vanuit de zon (vak + rand, 2048²). Stap 2: van bovenaf → per texel zon zichtbaar + hoogte bovenste oppervlak.
// Stap 3: contactschaduw uit hoogteverschillen rondom (tussendoel midRT). Stap 4: oplossen naar 'onder' en 'boven' (3×3 rondom: laagste/hoogste
// oppervlak) → atlasplek (r AO onder · g AO boven · b zon onder · a zon boven). Shaders lezen dat met één lineaire lezing (kern/basis.js H.gpuBake, A: kern/shaders.js bake()).
// Alleen in iso; stil: 1 vak per tik, bewegen: alleen nieuwe vakken, 1 stap per tik (B1) (dichtbij eerst). Zon staat vast (H.SUN_DIR); verandert die → H.rebake().
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null; if (!H) return;
  const P = 512, M = 8, PM = P + 2 * M, TX = 1000 / P, DS = 2048, LR = 780; // px/vak, rand (texels), diepte-res, halve breedte zoncamera (m)
  let atlas, idx, idxData, slot = new Map(), grid, depthRT, topRT, midRT, lightCam, topCam, depthMat, topMat, aoMat, resMat, aoScene, resScene, aoCam;
  let queue = [], baked = new Set(), timer = 0;
  // B3 (v0.16): look Strakke lijn → schaduw één egale tint: geen contactschaduw (AO) en harde zonrand (geen PCF-verloop). ?no16b3 = oud
  const NO16B3 = /[?&]no16b3\b/.test(location.search), FLAT = { value: 0 };
  const NO16B6 = /[?&]no16b6\b/.test(location.search); // B6 (v0.16.1): steile hellingen beschaduwden zichzelf (acne). ?no16b6 = oud
  // B7 (v0.21.8): ver uitgezoomd banden langs de hoogtelijnen op heuvels = schaduw-acne in de bake (diepte-texel 0,76 m, offset 0,6 m te klein).
  // Normaal-/zon-offset groter; ?bkoff=normaal,zon (m) om te proberen, ?bkoff=0.6,0.3 = oud.
  const BKOFF = (new URLSearchParams(location.search).get('bkoff') || '1.5,1.0').split(',').map(Number), BKN = (BKOFF[0] >= 0 ? BKOFF[0] : 1.5).toFixed(3), BKS = (BKOFF[1] >= 0 ? BKOFF[1] : 1.0).toFixed(3);
  // B6a (v0.24): bake als compute (alleen WebGPU): geen diepte vanuit de zon meer; bovenaanzicht met hoogtes (vak + rand RR) → compute loopt per texel
  // over die hoogtekaart naar de zon (zachte rand naar afstand) + AO + onder/boven oplossen, direct in de atlas (StorageTexture). Geen schaduwkaart = geen acne,
  // B6/B7-offsets niet nodig. Hoogtekaart = bovenste oppervlak → onder bomen/bruggen door valt geen licht (was wel bij de schaduwkaart). ?bakeoud = oude weg (ook onder ?webgl).
  const BAKEOUD = /[?&]bakeoud/.test(location.search), RR = 160, NT = P + 2 * RR; // rand 160 texels ≈ 312 m (zon ±44° → schaduw van ±300 m hoog)
  let CMP = false, topHMat, k1, k2, midTex, cu; // compute-weg: hoogte-materiaal, kernels, tussentextuur, uniforms
  // Wens 3 (2026-12-11): three r187 zet bij scene.overrideMaterial transparent = dat van het eigen materiaal (grond is transparant) → met NormalBlending
  // werd de uitvoer gemengd (hoogte in b/a verminkt, ±7 m ruis per texel) → ver uitgezoomd bijna alles in de gebakken schaduw. NoBlending = ruwe uitvoer altijd.
  const RAW = { side: THREE.DoubleSide, blending: THREE.NoBlending, forceSinglePass: true };
  const flatNow = () => NO16B3 ? 0 : (H.U?.uCl?.value > 0.5 || H.getLook?.()?.line ? 1 : 0);

  function init() {
    const r = H.renderer, cs = H.areaInfo?.chunks || []; // alle vakken van de gemeente (plek in de atlas), ook als ze nog niet geladen zijn
    if (!r || !cs.length || !H.gpuReady) return false; // backend (WebGPU of terugval) pas zeker na renderer.init()
    CMP = !BAKEOUD && !!(H.CMP ?? r.backend?.isWebGPUBackend) && typeof r.compute === 'function';
    const is = cs.map(c => c[0]), js = cs.map(c => c[1]);
    grid = { i0: Math.min(...is), j0: Math.min(...js) }; grid.ni = Math.max(...is) - grid.i0 + 1; grid.nj = Math.max(...js) - grid.j0 + 1;
    const sx = Math.ceil(Math.sqrt(cs.length)), sy = Math.ceil(cs.length / sx);
    if (Math.max(sx, sy) * P > H.maxTex()) return false; // WebGPU: standaardlimiet 8192
    cs.forEach((c, n) => slot.set(c[0] + '_' + c[1], [n % sx, Math.floor(n / sx)]));
    const nearest = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false };
    if (CMP) { const t = new THREE.StorageTexture(sx * P, sy * P); t.generateMipmaps = false; t.mipmapsAutoUpdate = false; atlas = { texture: t }; } // rgba8unorm, lineair gelezen
    else atlas = new THREE.WebGLRenderTarget(sx * P, sy * P, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
    idxData = new Uint8Array(grid.ni * grid.nj * 4);
    idx = new THREE.DataTexture(idxData, grid.ni, grid.nj, THREE.RGBAFormat, THREE.UnsignedByteType); Object.assign(idx, nearest); idx.needsUpdate = true;
    const O = H.areaInfo.origin, U = H.U;
    U.uBkI.value = idx; U.uBkR.value.set(grid.i0 * 1000 - O[0], grid.j0 * 1000 - O[1], P, 0); U.uBkN.value.set(grid.ni, grid.nj);
    lightCam = new THREE.OrthographicCamera(-LR, LR, LR, -LR, 3000, 5000);
    const hw = PM * TX / 2; topCam = new THREE.OrthographicCamera(-hw, hw, hw, -hw, 1, 6000); topCam.up.set(0, 0, -1); // beeld: x oost, y noord
    if (CMP) { topCam.left = topCam.bottom = -NT * TX / 2; topCam.right = topCam.top = NT * TX / 2; topCam.updateProjectionMatrix(); cmpMats(); } else gpuMats();
    aoScene = new THREE.Scene(); resScene = new THREE.Scene(); aoCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); // WebGPURenderer roept updateProjectionMatrix aan
    H.gpuBakeTex?.(atlas.texture, idx); // kern/basis.js H.gpuBake (lezen in node-materialen)
    if (CMP) return true;
    const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), aoMat); q.frustumCulled = false; aoScene.add(q);
    const q2 = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), resMat); q2.frustumCulled = false; resScene.add(q2);
    return true;
  }
  // ---------- de 4 stappen als node-materialen (TSL, fragmentNode = ruwe uitvoer; GLSL-versie weg sinds v0.23.0) ----------
  // Conventie three/TSL (WebGPU én WebGL2-terugval): beeld boven = rij 0 → screenCoordinate/load()/uv lopen overal van boven naar onder.
  // Atlas: vakplek begint op rij sy·P van boven; stap 4 spiegelt binnen de plek (zuid op rij 0) → uv = (plek·P + l) / grootte (A: kern/shaders.js bake(), kern/basis.js H.gpuBake).
  // .uniforms = uniform-/textuurknopen (hebben .value) → stepJob/targets zetten .value.
  function gpuMats() {
    const T = THREE.TSL, ph = new THREE.DataTexture(new Uint8Array(4), 1, 1); ph.needsUpdate = true;
    const tDep = T.texture(new THREE.DepthTexture(1, 1)), tTop = T.texture(ph), tMid = T.texture(ph.clone()); // echte doelen: targets()
    const uLVP = T.uniform(new THREE.Matrix4()), uSun = T.uniform(new THREE.Vector3()), uZ = T.uniform(1), uOff = T.uniform(new THREE.Vector2());
    const uFl = T.uniform(0).onRenderUpdate(() => FLAT.value), f = v => T.float(v);
    const empty = t => t.dot(t).lessThan(1e-12); // texel = vec4(0) (niets getekend)
    const hOf = t => t.b.mul(65280).add(t.a.mul(255)).div(65535).mul(1000).sub(100);
    depthMat = new THREE.MeshBasicNodeMaterial({ colorWrite: false, side: THREE.DoubleSide });
    // 2 · van bovenaf: zon zichtbaar (3×3, normaal-offset, B6-hellingsbias) + hoogte 16 bit
    topMat = new THREE.MeshBasicNodeMaterial(RAW); topMat.uniforms = { tDep, uLVP, uSun, uZ };
    topMat.fragmentNode = T.Fn(() => {
      const vW = T.positionWorld, n0 = T.normalize(T.cross(T.dFdx(vW), T.dFdy(vW))), n = T.select(n0.y.lessThan(0), n0.negate(), n0);
      const l = uLVP.mul(T.vec4(vW.add(n.mul(+BKN)).add(uSun.mul(+BKS)), 1)), q = l.xyz.div(l.w);
      const s = T.vec3(q.x.mul(0.5).add(0.5), q.y.mul(-0.5).add(0.5), T.select(uZ.greaterThan(0.5), q.z, q.z.mul(0.5).add(0.5))).toVar(); // v van boven
      let sg = T.vec2(0);
      if (!NO16B6) { const sx = T.dFdx(s), sy = T.dFdy(s), dt = sx.x.mul(sy.y).sub(sx.y.mul(sy.x));
        sg = T.select(dt.abs().greaterThan(1e-16), T.vec2(sx.z.mul(sy.y).sub(sy.z.mul(sx.y)), sx.x.mul(sy.z).sub(sy.x.mul(sx.z))).div(dt), T.vec2(0)).toVar(); }
      const z0 = s.z.sub(0.00025).sub(T.min(sg.x.abs().add(sg.y.abs()).mul(0.5 / DS), 0.001));
      let vis = f(0);
      for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) {
        const o = T.vec2(x / DS, y / DS), c = T.clamp(T.ivec2(T.floor(s.xy.add(o).mul(DS))), T.ivec2(0), T.ivec2(DS - 1));
        vis = vis.add(T.step(z0.add(T.clamp(sg.dot(o), -0.002, 0.002)), tDep.load(c).x));
      }
      vis = vis.div(9); vis = T.select(uFl.greaterThan(0.5), T.step(0.5, vis), vis); // B3: harde rand
      vis = T.select(s.x.lessThan(0).or(s.y.lessThan(0)).or(s.x.greaterThan(1)).or(s.y.greaterThan(1)), f(1), vis);
      const e = T.floor(T.clamp(vW.y.add(100).div(1000), 0, 1).mul(65535).add(0.5)), hi = T.floor(e.div(256));
      return T.vec4(vis, 0, hi.div(255), e.sub(hi.mul(256)).div(255));
    })();
    const quad = m => { m.vertexNode = T.vec4(T.positionGeometry.xy, 0, 1); m.depthTest = m.depthWrite = false; return m; };
    // 3 · contactschaduw (24 monsters 2–6 m), heel midRT
    aoMat = quad(new THREE.MeshBasicNodeMaterial()); aoMat.uniforms = { tTop };
    aoMat.fragmentNode = T.Fn(() => {
      const g = T.ivec2(T.screenCoordinate.xy), t0 = tTop.load(g).toVar(), e0 = empty(t0), h0 = T.select(e0, f(0), hOf(t0)).toVar();
      let occ = f(0);
      for (let r = 0; r < 3; r++) { const rad = r + 1;
        for (let a = 0; a < 8; a++) { const an = a * 0.7854 + r * 0.39;
          const t = tTop.load(T.clamp(g.add(T.ivec2(Math.round(Math.cos(an) * rad), Math.round(Math.sin(an) * rad))), T.ivec2(0), T.ivec2(PM - 1)));
          occ = occ.add(T.clamp(T.select(empty(t), h0, hOf(t)).sub(h0).sub(0.3).div(rad * TX), 0, 1));
        } }
      return T.select(e0, T.vec4(0), T.vec4(t0.r, T.select(uFl.greaterThan(0.5), f(1), f(1).sub(occ.mul(0.45 / 24))), t0.b, t0.a));
    })();
    // 4 · onder/boven oplossen → atlasplek (viewport + uOff = plek; rij van boven)
    resMat = quad(new THREE.MeshBasicNodeMaterial()); resMat.uniforms = { tMid, uOff };
    resMat.fragmentNode = T.Fn(() => {
      const g0 = T.ivec2(T.screenCoordinate.xy.sub(uOff)), g = T.ivec2(g0.x, T.int(P - 1).sub(g0.y)).add(M), ts = []; // plek gespiegeld: zuid boven = zelfde uv-formule als WebGL (verzoek A)
      let mn = f(1e9), mx = f(-1e9);
      for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) {
        const t = tMid.load(g.add(T.ivec2(x, y))).toVar(), e = empty(t), h = hOf(t).toVar(); ts.push([t, e, h]);
        mn = T.min(mn, T.select(e, f(1e9), h)); mx = T.max(mx, T.select(e, f(-1e9), h));
      }
      mn = mn.toVar(); mx = mx.toVar();
      let lo = T.vec2(0), hi = T.vec2(0), nl = f(0), nh = f(0);
      for (const [t, e, h] of ts) {
        const il = e.not().and(h.lessThan(mn.add(1.5))), ih = e.not().and(h.greaterThan(mx.sub(1.5)));
        lo = lo.add(T.select(il, t.gr, T.vec2(0))); nl = nl.add(T.select(il, f(1), f(0)));
        hi = hi.add(T.select(ih, t.gr, T.vec2(0))); nh = nh.add(T.select(ih, f(1), f(0)));
      }
      const [t0, e0] = ts[4], h0 = T.select(e0, f(1e9), hOf(t0));
      lo = T.select(h0.lessThan(mn.add(1.5)), t0.gr, lo.div(T.max(nl, 1))); // eigen texel hoort bij de klasse → niet uitsmeren
      hi = T.select(h0.abs().lessThan(1e8).and(h0.greaterThan(mx.sub(1.5))), t0.gr, hi.div(T.max(nh, 1)));
      return T.select(mn.greaterThan(1e8), T.vec4(1), T.vec4(lo.x, hi.x, lo.y, hi.y));
    })();
  }
  // ---------- B6a: compute-weg ----------
  // topRT (NT²): r = 1 (getekend), b/a = hoogte 16 bit. k1 (PM², binnenstuk met rand M): zon (lopen naar de zon) + AO → midTex. k2 (P²): onder/boven → atlasplek.
  // Rijen van boven = noord (topCam.up = −z) → stap naar de zon in texels = (sun.x, sun.z) genormaliseerd; stijging per stap = TX·sun.y/|sun.xz|.
  function cmpMats() {
    const T = THREE.TSL, f = v => T.float(v), ph = new THREE.DataTexture(new Uint8Array(4), 1, 1); ph.needsUpdate = true;
    const tTop = T.texture(ph);
    cu = { tTop, uDir: T.uniform(new THREE.Vector2(1, 0)), uRise: T.uniform(1), uTop: T.uniform(1000), uOff: T.uniform(new THREE.Vector2()) };
    cu.uFl = T.uniform(0); const { uDir, uRise, uTop, uOff, uFl } = cu; // waarden: stepJob vóór r.compute
    const empty = t => t.dot(t).lessThan(1e-12), hOf = t => t.b.mul(65280).add(t.a.mul(255)).div(65535).mul(1000).sub(100);
    topHMat = new THREE.MeshBasicNodeMaterial(RAW);
    topHMat.fragmentNode = T.Fn(() => {
      const e = T.floor(T.clamp(T.positionWorld.y.add(100).div(1000), 0, 1).mul(65535).add(0.5)), hi = T.floor(e.div(256));
      return T.vec4(1, 0, hi.div(255), e.sub(hi.mul(256)).div(255));
    })();
    const ld = c => tTop.load(T.clamp(c, T.ivec2(0), T.ivec2(NT - 1)));
    const hAt = c => { const t = ld(c); return T.select(empty(t), f(-100), hOf(t)); };
    midTex = new THREE.StorageTexture(PM, PM); midTex.generateMipmaps = false; midTex.mipmapsAutoUpdate = false;
    midTex.minFilter = midTex.magFilter = THREE.NearestFilter;
    const NMAX = Math.ceil((RR + M) * 1.42);
    k1 = T.Fn(() => {
      const id = T.int(T.instanceIndex), gx = id.mod(PM), gy = id.div(PM), g = T.ivec2(gx.add(RR - M), gy.add(RR - M));
      const t0 = ld(g).toVar(), e0 = empty(t0), h0 = T.select(e0, f(0), hOf(t0)).toVar();
      // AO: 24 monsters 2–6 m (zoals de oude stap 3)
      let occ = f(0);
      for (let r = 0; r < 3; r++) { const rad = r + 1;
        for (let a = 0; a < 8; a++) { const an = a * 0.7854 + r * 0.39;
          const t = ld(g.add(T.ivec2(Math.round(Math.cos(an) * rad), Math.round(Math.sin(an) * rad))));
          occ = occ.add(T.clamp(T.select(empty(t), h0, hOf(t)).sub(h0).sub(0.3).div(rad * TX), 0, 1));
        } }
      const ao = T.select(uFl.greaterThan(0.5), f(1), f(1).sub(occ.mul(0.45 / 24)));
      // zon: lopen over de hoogtekaart (bilineair), zachte rand groeit met afstand
      const vis = f(1).toVar(), p0 = T.vec2(g).add(0.5);
      T.Loop(NMAX, ({ i }) => {
        const d = T.float(i).add(1), p = p0.add(uDir.mul(d)), ray = h0.add(uRise.mul(d));
        T.If(p.x.lessThan(0.5).or(p.y.lessThan(0.5)).or(p.x.greaterThan(NT - 0.5)).or(p.y.greaterThan(NT - 0.5)).or(ray.greaterThan(uTop)), () => { T.Break(); });
        const q = p.sub(0.5), c = T.ivec2(T.floor(q)), fr = T.fract(q);
        const hb = T.mix(T.mix(hAt(c), hAt(c.add(T.ivec2(1, 0))), fr.x), T.mix(hAt(c.add(T.ivec2(0, 1))), hAt(c.add(T.ivec2(1, 1))), fr.x), fr.y);
        vis.assign(T.min(vis, T.clamp(ray.sub(hb).div(d.mul(TX * 0.012).add(0.4)).add(0.5), 0, 1)));
        T.If(vis.lessThanEqual(0), () => { T.Break(); });
      });
      const v = T.select(uFl.greaterThan(0.5), T.step(0.5, vis), vis); // B3: harde rand
      T.textureStore(midTex, T.uvec2(T.uint(gx), T.uint(gy)), T.select(e0, T.vec4(0), T.vec4(v, ao, t0.b, t0.a))).toWriteOnly();
    })().compute(PM * PM);
    // k2: zoals de oude stap 4 (resMat), plek gespiegeld (zuid op rij 0 van de plek)
    const tMid = T.texture(midTex);
    k2 = T.Fn(() => {
      const id = T.int(T.instanceIndex), x = id.mod(P), y = id.div(P), g = T.ivec2(x, T.int(P - 1).sub(y)).add(M), ts = [];
      let mn = f(1e9), mx = f(-1e9);
      for (let yy = -1; yy <= 1; yy++) for (let xx = -1; xx <= 1; xx++) {
        const t = tMid.load(g.add(T.ivec2(xx, yy))).toVar(), e = empty(t), h = hOf(t).toVar(); ts.push([t, e, h]);
        mn = T.min(mn, T.select(e, f(1e9), h)); mx = T.max(mx, T.select(e, f(-1e9), h));
      }
      mn = mn.toVar(); mx = mx.toVar();
      let lo = T.vec2(0), hi = T.vec2(0), nl = f(0), nh = f(0);
      for (const [t, e, h] of ts) {
        const il = e.not().and(h.lessThan(mn.add(1.5))), ih = e.not().and(h.greaterThan(mx.sub(1.5)));
        lo = lo.add(T.select(il, t.gr, T.vec2(0))); nl = nl.add(T.select(il, f(1), f(0)));
        hi = hi.add(T.select(ih, t.gr, T.vec2(0))); nh = nh.add(T.select(ih, f(1), f(0)));
      }
      const [t0, e0] = ts[4], h0 = T.select(e0, f(1e9), hOf(t0));
      lo = T.select(h0.lessThan(mn.add(1.5)), t0.gr, lo.div(T.max(nl, 1)));
      hi = T.select(h0.abs().lessThan(1e8).and(h0.greaterThan(mx.sub(1.5))), t0.gr, hi.div(T.max(nh, 1)));
      const o = T.ivec2(uOff);
      T.textureStore(atlas.texture, T.uvec2(T.uint(o.x.add(x)), T.uint(o.y.add(y))), T.select(mn.greaterThan(1e8), T.vec4(1), T.vec4(lo.x, hi.x, lo.y, hi.y))).toWriteOnly();
    })().compute(P * P);
  }
  function targets() {
    if (CMP) { if (!topRT) { topRT = new THREE.WebGLRenderTarget(NT, NT, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: true }); cu.tTop.value = topRT.texture; } return; }
    if (depthRT) return;
    depthRT = new THREE.WebGLRenderTarget(DS, DS, { depthBuffer: true, generateMipmaps: false });
    depthRT.depthTexture = new THREE.DepthTexture(DS, DS); depthRT.depthTexture.type = THREE.FloatType; // WebGPU: depth32float (24plus is daar niet nauwkeuriger)
    const nb = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, depthBuffer: false };
    topRT = new THREE.WebGLRenderTarget(PM, PM, Object.assign({}, nb, { depthBuffer: true }));
    midRT = new THREE.WebGLRenderTarget(PM, PM, nb);
    topMat.uniforms.tDep.value = depthRT.depthTexture; aoMat.uniforms.tTop.value = topRT.texture; resMat.uniforms.tMid.value = midRT.texture;
  }
  function freeTargets() { if (CMP) { topRT?.dispose(); topRT = null; return; } depthRT?.depthTexture.dispose(); depthRT?.dispose(); topRT?.dispose(); midRT?.dispose(); depthRT = topRT = midRT = null; }

  // B1: bakken in 3 stappen (1 diepte · 2 bovenaanzicht · 3 AO + atlas). Stil: alle stappen achter elkaar (zoals voorheen);
  // tijdens bewegen één stap per tik, zodat een nieuw vak geen hapering geeft en niet tot stilstand zonder schaduw blijft. ?nob1 = oud (wacht op stilstand)
  const NOB1 = /[?&]nob1\b/.test(location.search), NOB2 = /[?&]nob2\b/.test(location.search);
  let job = null; // { c, n: volgende stap, cx, cy, cz, sun }
  // R5 A2 (opt-in ?nieuwbakebun; bench gaf geen winst, wel ±10× minder bundel-heropnames): sceneOn zet alle muren/bomen aan → vingerafdruk van élke vak-bundel anders → bundel opnieuw opnemen voor de bake-camera
  // én daarna wéér voor de hoofdcamera (versie is per bundel, niet per camera): 2× alle vakken per bake-stap. Nu: tijdens de bake-render de bundels
  // als gewone groep tekenen (isBundleGroup uit), geen H.bundlePre (H.bunSkip) en zelf hele vakken wegknippen op de bake-camera.
  const OUDBB = !/[?&]nieuwbakebun\b/.test(location.search), bbFr = new THREE.Frustum(), bbM = new THREE.Matrix4();
  function bunLoose(cam) {
    if (OUDBB || !H.bundles) return () => {};
    const B = [...H.bundles()], vis = B.map(b => b.visible);
    bbM.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); bbFr.setFromProjectionMatrix(bbM, cam.coordinateSystem, cam.reversedDepth);
    for (const b of B) { b.isBundleGroup = false; const box = b.userData.box; b.visible = !box || bbFr.intersectsBox(box); }
    H.bunSkip = true;
    return () => { H.bunSkip = false; B.forEach((b, i) => { b.isBundleGroup = true; b.visible = vis[i]; }); };
  }
  function sceneOn() { // tijdelijk: alles wat schaduw werpt volledig (alle muren, alle bomen), geen lijntjes/selectie/lucht; schaduwkaart niet meenemen
    const r = H.renderer, scene = H.scene;
    const hid = H.overlayObjs().filter(o => o.visible); scene.traverse(o => { if ((o.isLine || o.isPoints || o.isSprite) && o.visible) hid.push(o); });
    for (const o of hid) o.visible = false;
    const trees = []; for (const k of H.chunks.values()) for (const im of k.trees || []) { trees.push([im, im.count, im.geometry]); im.count = im.full; }
    H.allWalls(true);
    const st = { rt: r.getRenderTarget(), ac: r.autoClear, bg: scene.background, fog: scene.fog, sm: r.shadowMap.needsUpdate, cc: r.getClearColor(new THREE.Color()), ca: r.getClearAlpha() };
    r.shadowMap.needsUpdate = false; scene.background = null; scene.fog = null; r.setClearColor(0x000000, 0); r.autoClear = true;
    return () => {
      r.setRenderTarget(st.rt); r.autoClear = st.ac; r.setClearColor(st.cc, st.ca); r.shadowMap.needsUpdate = st.sm; scene.background = st.bg; scene.fog = st.fog;
      for (const [im, n, g] of trees) { im.count = n; im.geometry = g; }
      for (const o of hid) o.visible = true;
      H.allWalls(false);
    };
  }
  function startJob(c) {
    const O = H.areaInfo.origin;
    targets();
    if (!c.terrain.geometry.boundingBox) c.terrain.geometry.computeBoundingBox();
    const bb = c.terrain.geometry.boundingBox;
    job = { c, n: 1, cx: c.x0 + 500 - O[0], cy: (bb.min.y + bb.max.y) / 2, cz: -(c.y0 + 500 - O[1]), sun: H.SUN_DIR.clone().normalize() };
  }
  // één stap van job; geeft bij de laatste stap 'fresh' terug (true/false), anders undefined
  function stepJob(all) {
    const r = H.renderer, scene = H.scene, { c, cx, cy, cz, sun } = job;
    if (CMP) {
      if (job.n === 1) { // 1 · van bovenaf: alleen hoogte (vak + rand RR)
        const back = sceneOn();
        topCam.position.set(cx, 3000, cz); topCam.lookAt(cx, 0, cz); topCam.updateMatrixWorld();
        const loose = bunLoose(topCam);
        try { scene.overrideMaterial = topHMat; r.setRenderTarget(topRT); r.render(scene, topCam); } finally { scene.overrideMaterial = null; loose(); back(); } job.n = 2; // G: altijd herstellen (fout → anders scene.fog = null voor altijd)
        if (!all) return;
      }
      // 2 · compute: zon + AO → midTex, onder/boven → atlasplek
      const hz = Math.hypot(sun.x, sun.z) || 1e-3;
      cu.uDir.value.set(sun.x / hz, sun.z / hz); cu.uRise.value = TX * sun.y / hz;
      let top = -1e9; for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const b = H.chunks.get((c.i + di) + '_' + (c.j + dj))?.terrain?.geometry; if (!b) continue; if (!b.boundingBox) b.computeBoundingBox(); top = Math.max(top, b.boundingBox.max.y); }
      cu.uTop.value = top + 250; // hoger dan dit (terrein + 250 m) staat niets → stoppen met lopen
      const [sx, sy] = slot.get(c.i + '_' + c.j); cu.uOff.value.set(sx * P, sy * P);
      cu.uFl.value = FLAT.value; r.compute(k1); r.compute(k2);
      return done(c);
    }
    if (job.n <= 2) {
      const back = sceneOn(); let did = false;
      try { // G: altijd herstellen, ook bij een fout
      if (job.n === 1) { // 1 · diepte vanuit de zon
        lightCam.position.set(cx, cy, cz).addScaledVector(sun, 4000); lightCam.lookAt(cx, cy, cz); lightCam.updateMatrixWorld(); lightCam.updateProjectionMatrix();
        scene.overrideMaterial = depthMat; r.setRenderTarget(depthRT); r.render(scene, lightCam); job.n = 2; did = true;
      }
      if (job.n === 2 && (all || !did)) { // 2 · van bovenaf: zon zichtbaar + hoogte
        topMat.uniforms.uLVP.value.multiplyMatrices(lightCam.projectionMatrix, lightCam.matrixWorldInverse); topMat.uniforms.uSun.value.copy(sun);
        topMat.uniforms.uZ.value = r.coordinateSystem === THREE.WebGPUCoordinateSystem ? 1 : 0; // diepte 0…1 (WebGPU) of −1…1 (WebGL2-terugval)
        topCam.position.set(cx, 3000, cz); topCam.lookAt(cx, 0, cz); topCam.updateMatrixWorld();
        scene.overrideMaterial = topMat; r.setRenderTarget(topRT); r.render(scene, topCam); job.n = 3;
      }
      } finally { scene.overrideMaterial = null; back(); }
      if (!all) return;
    }
    const st = { rt: r.getRenderTarget(), ac: r.autoClear };
    // 3 · contactschaduw per texel → midRT
    r.autoClear = true; r.setRenderTarget(midRT); r.render(aoScene, aoCam);
    // 4 · onder/boven oplossen → atlasplek (alleen dat stuk, rest van de atlas blijft)
    const [sx, sy] = slot.get(c.i + '_' + c.j);
    resMat.uniforms.uOff.value.set(sx * P, sy * P);
    atlas.viewport.set(sx * P, sy * P, P, P); atlas.scissor.set(sx * P, sy * P, P, P); atlas.scissorTest = true;
    r.autoClear = false; r.setRenderTarget(atlas); r.render(resScene, aoCam);
    r.setRenderTarget(st.rt); r.autoClear = st.ac;
    return done(c);
  }
  function done(c) { // bake van vak c klaar: index bijwerken, infaden, buren
    const [sx, sy] = slot.get(c.i + '_' + c.j);
    job = null;
    const i = Math.round(c.x0 / 1000) - grid.i0, j = Math.round(c.y0 / 1000) - grid.j0, k = (j * grid.ni + i) * 4;
    const fresh = idxData[k + 2] !== 255; // opnieuw bakken (rebake): niet nog eens infaden
    idxData[k] = sx; idxData[k + 1] = sy; idxData[k + 2] = 255; if (fresh) { idxData[k + 3] = 0; if (!c.growWait) fadeIn(k, c.growing ? H.GROW_S : FADE); } idx.needsUpdate = true; // wacht het vak nog onder de wolken: infaden bij 'growstart'
    H.U.uBk.value = atlas.texture;
    if (fresh) H.emit('baked', c);
    // B2: vak komt later bij (na de eerste ronde) → gebakken buren missen zijn schaduw/AO aan de rand → buren opnieuw (bij stilstand, geen infaden). ?nob2 = oud
    if (fresh && H.bakeReady === true && !NOB2) for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      const b = H.chunks.get((c.i + di) + '_' + (c.j + dj));
      if (b && b !== c && b.mesh && baked.has(b) && !queue.includes(b)) queue.push(b);
    }
    return fresh;
  }
  let rbN = 0;

  // schaduw van een vers gebakken vak zacht laten opkomen (idx a: 0 → 255, gelezen in H.gpuBake/H.gpuBkFade)
  const FADE = 1.2, fading = new Map(); let fadeStop = null;
  function fadeStep(force) {
    for (const [k, [t0, d]] of fading) {
      const x = force === k ? 1 : Math.min(1, (performance.now() - t0) / 1000 / d);
      idxData[k + 3] = Math.round(255 * x * x * (3 - 2 * x));
      if (x >= 1) fading.delete(k);
    }
    idx.needsUpdate = true;
    if (fading.size) return true;
    fadeStop?.(); fadeStop = null; H.redraw(); return false; // laatste stap ook tekenen
  }
  function fadeIn(k, d = FADE) {
    fading.set(k, [performance.now(), d]);
    if (!fadeStop) fadeStop = H.animate(() => fadeStep() ? undefined : false, 'schaduw infaden');
    setTimeout(() => { if (fading.has(k)) fadeStep(k); }, d * 1000 + 600); // gedeelde tik pauzeert na 2 min zonder invoer → dan meteen af
  }
  function tick() {
    timer = 0;
    if (!queue.length && !job) return;
    if (!H.gpuReady) { timer = setTimeout(tick, 300); return; }
    if (H.U.uIso.value < 0.5) return; // alleen in iso nodig; bij terugkeer in iso gaat het verder (frame-event)
    const mv = H.moving() && !H.intro?.(); // intro: onder de wolken mag het
    if (mv && NOB1) { timer = setTimeout(tick, 300); return; }
    if (!job) {
      const t = H.controls?.target;
      if (t) queue.sort((a, b) => (b.growWait ? 1 : 0) - (a.growWait ? 1 : 0) || H.chunkDist(a, t) - H.chunkDist(b, t)); // wachtende vakken (onder de wolken) eerst
      if (mv && !queue.some(c => !baked.has(c))) { timer = setTimeout(tick, 300); return; } // bewegen: alleen nieuwe vakken, herbakken wacht op stilstand
      const c = mv ? queue.find(c => !baked.has(c)) : queue[0];
      queue.splice(queue.indexOf(c), 1);
      baked.add(c); startJob(c); // eerst toevoegen: 'baked' kan via laden.js meteen 'growstart' geven
    }
    const fresh = stepJob(!mv);
    if (fresh === undefined) { timer = setTimeout(tick, 60); return; } // bewegen: volgende stap over een paar beelden
    if (!queue.length) { H.bakeReady = true; freeTargets(); }
    // nieuw vak: meteen tekenen (infaden); herbakken: niet na elk vak een vol beeld (108 × ±50 ms GPU), wel om de 8 en aan het eind
    if (fresh || !queue.length || ++rbN % 8 === 0) H.redraw();
    if (queue.length) timer = setTimeout(tick, mv ? 120 : 40);
  }
  function schedule() { if (!timer && queue.length) timer = setTimeout(tick, 200); }
  // opnieuw bakken (laag aan/uit, andere zonrichting): oude kaart blijft zichtbaar tot het vak vervangen is
  H._bk = () => ({ atlas, slot, P, topRT, midRT, CMP }); // debug (meet-echt schaduw)
  H.rebake = () => { if (!atlas) return; queue = [...H.chunks.values()].filter(c => c.mesh); schedule(); };
  let ready = false;
  H.bakeCan = () => ready || (ready = init()); // kern/muren.js growGate: kan er gebakken worden → panden wachten onder de wolken op hun schaduw
  H.isBaked = c => baked.has(c) && job?.c !== c; // B1: half gebakken telt nog niet
  // per vak zodra de panden gebouwd zijn (bakken tekent ze op volle hoogte, ook als ze nog niet gegroeid zijn); onthullen wacht op 'baked' (iso/laden.js)
  const pend = new Set(); // vakken van vóór renderer.init() (init() wacht op H.gpuReady)
  H.on('chunk', c => { if (!H.bakeCan()) { if (!H.gpuReady) pend.add(c); return; } if (!queue.includes(c)) queue.push(c); schedule(); });
  // groeien begint (vak onthuld): schaduw komt in dezelfde tijd op
  H.on('growstart', c => { if (!ready || !baked.has(c)) return; const k = ((Math.round(c.y0 / 1000) - grid.j0) * grid.ni + Math.round(c.x0 / 1000) - grid.i0) * 4; fadeIn(k, H.GROW_S); });
  H.on('unchunk', c => { // B3: vak ontladen
    pend.delete(c);
    const qi = queue.indexOf(c); if (qi >= 0) queue.splice(qi, 1);
    if (job?.c === c) job = null;
    if (!baked.delete(c) || !idxData) return;
    const k = ((Math.round(c.y0 / 1000) - grid.j0) * grid.ni + Math.round(c.x0 / 1000) - grid.i0) * 4;
    fading.delete(k); idxData[k + 2] = 0; idxData[k + 3] = 0; idx.needsUpdate = true; // plek in de atlas blijft; bij herladen weer vers (fresh → 'baked')
  });
  H.on('layer', () => { if (ready) H.rebake(); });
  FLAT.value = flatNow();
  const lookChk = () => { const f = flatNow(); if (f === FLAT.value) return; FLAT.value = f; if (ready) H.rebake(); }; // B3: look gewisseld → opnieuw bakken
  H.on('lookp', lookChk); H.on('mode', lookChk); setTimeout(lookChk, 1600);
  H.on('frame', () => {
    if (!ready && pend.size && H.bakeCan()) { for (const c of pend) if (c.mesh && !queue.includes(c)) queue.push(c); pend.clear(); }
    if (ready) schedule();
  });
})();
