// iso/stijl.js — stijlmodi (keuze design/25: d aquarel + e prentbriefkaart 1930, alleen iso, alleen nabewerking).
//  Schakelaars Sfeer › Stijl (fx 'aquarel' / 'kaart', één tegelijk; aquarel standaard aan sinds test13). Nabewerking order 16, stil, ook tijdens rijden.
//  Afgewezen in ronde 25: pentekening, kleurplaat, blauwdruk.
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null;
  if (!H?.on || !H.addPost) return;
  const iso = () => H.getMode?.() === 'iso';

  // iso (orthografisch) of rijden (perspectief, H.driving): diepte (G.d) = afstand langs de kijkas → wereldpunt per pixel
  const camW = new THREE.Matrix4(), lrbt = new THREE.Vector4(), tanF = new THREE.Vector2(1, 1);
  function cam() {
    const c = H.camera(); if (!c) return;
    c.updateMatrixWorld(); camW.copy(c.matrixWorld);
    if (c.isPerspectiveCamera) { const t = Math.tan(c.fov * Math.PI / 360); tanF.set(t * c.aspect, t); return; }
    const cx = (c.right + c.left) / 2, cy = (c.top + c.bottom) / 2, dx = (c.right - c.left) / (2 * c.zoom), dy = (c.top - c.bottom) / (2 * c.zoom);
    lrbt.set(cx - dx, cx + dx, cy - dy, cy + dy);
  }
  const SU = { uLw: { value: new THREE.Vector2(1, 1) }, uSty: { value: 0 }, uNt: H.U?.uNight || { value: 0 }, uCs: { value: new THREE.Vector4(1, 0, 0, 0) }, uCk: { value: new THREE.Vector3() }, uRs: { value: new THREE.Vector3(...(/[?&]no30\b/.test(location.search) ? [1, 0, 1] : [0, 1.5, 0.35])) }, uAq: H.aqU || { value: new THREE.Vector3(0.7, 1, 1.25) } }; // uAq = papier, donkere randen, verzadiging (kern/lagen.js LOOKS)
  // TSL-stap (kern/post.js gpuPipe), soort uSty: 1 aquarel · 2 prentbriefkaart 1930 · 3 look Strakke lijn (buurrand × breedte; trapvrij volgen lineDir/MLAA
  // en boomkroon-uitzondering LEAF vervallen in stap 7: geen normaalcode in de WebGPU-G-buffer).
  let gu = null;
  function styG(c, G) {
    const T = THREE.TSL, { vec2, vec3, vec4, float, mix, max, min, smoothstep, dot, abs, clamp, select, floor, length } = T, drive = G.fl.drive, sty = SU.uSty.value;
    const u = gu ||= { lw: T.uniform(SU.uLw.value), cs: T.uniform(SU.uCs.value), ck: T.uniform(SU.uCk.value), rs: T.uniform(SU.uRs.value), nt: H.tslU(SU.uNt),
      aq: T.uniform(new THREE.Vector3()).onRenderUpdate(() => SU.uAq.value), camW: T.uniform(camW), lrbt: T.uniform(lrbt), tanF: T.uniform(tanF) };
    const res = G.res, cs = G.toS(c.rgb), lum = dot(cs, vec3(0.299, 0.587, 0.114)), sc = max(float(1), res.y.div(1000)), si = T.floor(sc.add(0.5));
    const d0 = G.d(), n0 = G.n(), sky = d0.lessThanEqual(0), skyF = select(sky, float(1), float(0)), g = T.screenCoordinate.xy.div(sc);
    let mpp = G.half.mul(2).div(res.y);
    const upY = n => G.nW(n).y;
    const edge = (ox, oy, hier) => { // sprong naar buur (ox, oy) px: lucht-rand, normaal, diepte (rijden: 2e afgeleide)
      const db = G.d(ox, oy), nb = G.n(ox, oy), sb = select(db.lessThanEqual(0), float(1), float(0));
      let e = smoothstep(0.12, 0.3, float(1).sub(dot(n0, nb))), j = abs(db.sub(d0));
      if (drive) { const q = min(abs(G.d(T.float(ox).negate(), T.float(oy).negate()).add(db).sub(d0.mul(2))), abs(d0.add(G.d(T.float(ox).mul(2), T.float(oy).mul(2))).sub(db.mul(2)))).div(max(d0, 1e-3));
        e = max(e, smoothstep(0.04, 0.08, q)); }
      else { const k = mpp.mul(T.float(hier ? 1 : abs(ox).add(abs(oy)))).mul(2.5).add(0.6), dj = smoothstep(k, k.mul(2), j);
        e = hier && SU.uRs.value.y > 0 ? select(upY(n0).greaterThan(0.8).and(upY(nb).greaterThan(0.8)), max(e, dj).mul(mix(u.rs.x, 1, smoothstep(u.rs.y, u.rs.y.mul(2), j))), max(e, dj)) : max(e, dj); }
      return select(abs(sb.sub(skyF)).greaterThan(0.5), float(1), select(sky, float(0), e));
    };
    const edges = (o, hier) => max(max(edge(o, 0, hier), edge(o.negate(), 0, hier)), max(edge(0, o, hier), edge(0, o.negate(), hier)));
    let o;
    if (sty === 3) { // look Strakke lijn
      if (drive) mpp = select(sky, mpp, d0.mul(2).mul(u.tanF.y).div(res.y));
      const w = min(mix(1.7, 0.8, smoothstep(0.12, 1.2, mpp)).mul(sc).mul(u.lw.x), 2.8);
      let e = edges(float(1), true).mul(clamp(w.mul(0.5), 0, 1));
      if (drive) e = e.mul(select(sky, float(0), smoothstep(G.u.fog.x, G.u.fog.y, d0).oneMinus()));
      const dag = u.nt.mul(-0.8).add(1), sh = smoothstep(0.05, 0.6, lum).oneMinus();
      o = max(mix(vec3(lum), cs, u.cs.x), 0);
      o = mix(o, o.mul(0.55).add(vec3(0.30, 0.31, 0.36)), u.cs.y.mul(sh).mul(dag));
      o = mix(o, vec3(0.98, 0.97, 0.95), u.cs.w.mul(dag));
      o = mix(o, u.ck.mul(mix(0.5, 1, dag)), e.mul(min(u.cs.z.mul(u.lw.y), 1)).mul(clamp(float(1.2).div(max(mpp, 0.001)), 0.4, 1)));
    } else {
      const e = edges(si, false), uv = G.uvGL;
      if (sty === 1) { // aquarel
        const tx = G.tex(c), px = sc.mul(2).div(res); let ce = float(0);
        for (const dv of [vec2(px.x, 0), vec2(px.x.negate(), 0), vec2(0, px.y), vec2(0, px.y.negate())]) ce = max(ce, length(G.toS(tx.sample(G.uv.add(dv)).rgb).sub(cs)));
        const camP = drive ? vec4(uv.mul(2).sub(1).mul(u.tanF).mul(d0), d0.negate(), 1) : vec4(mix(u.lrbt.x, u.lrbt.y, uv.x), mix(u.lrbt.z, u.lrbt.w, uv.y), d0.negate(), 1);
        const wp = u.camW.mul(camP).xyz, bq = select(sky, g.div(6), wp.xz);
        o = mix(vec3(lum), cs, u.aq.z); o = mix(o, floor(o.mul(7).add(0.5)).div(7), 0.35);
        o = o.mul(G.vn(bq.div(40)).mul(0.6).add(G.vn(bq.div(9)).mul(0.4)).mul(0.2).add(0.9));
        o = mix(o, vec3(0.97, 0.95, 0.9), smoothstep(0.72, 0.92, lum).mul(u.aq.x).add(skyF.mul(0.35)));
        o = o.mul(u.aq.y.mul(0.25).mul(smoothstep(0.08, 0.3, ce)).oneMinus()); o = mix(o, o.mul(0.55), e.mul(0.5).mul(u.aq.y));
        o = o.mul(G.h1(floor(g.mul(0.7))).mul(0.06).add(0.96)).mul(G.vn(g.mul(0.3)).mul(0.03).add(0.98));
      } else { // prentbriefkaart 1930
        o = mix(vec3(lum).mul(vec3(1.08, 0.94, 0.74)), cs, 0.32); o = mix(vec3(0.95, 0.9, 0.8), o, 0.86);
        const q = uv.sub(0.5); o = o.mul(dot(q, q).mul(-0.55).add(1));
        o = o.add(G.h1(g).sub(0.5).mul(0.05)); o = mix(o, vec3(0.3, 0.2, 0.12), e.mul(0.45));
      }
    }
    return vec4(G.toL(o), 1);
  }
  let post = null;
  function apply() {
    const C = H.getLook?.(), id = H.fxOn('aquarel') ? 1 : H.fxOn('kaart') ? 2 : C?.line ? 3 : 0, on = iso() && id > 0; if (H.aqU) SU.uAq = H.aqU; // Look-voorkeuzes (kern/lagen.js) kunnen later geladen zijn
    if (on && !post) post = H.addPost({ gpu: styG, gkey: () => SU.uSty.value, order: 16, still: true, drive: true, before: cam, enabled: true });
    if (!post) return;
    if (id === 3) { SU.uLw.value.set(H.fxOn('dik') ? 1.6 : 1, H.fxOn('inkt') ? 1.2 : 1); SU.uCs.value.set(...C.line); const n = parseInt(C.ink.slice(1), 16); SU.uCk.value.set((n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); }
    post.enabled = on; SU.uSty.value = id; H.redraw();
  }
  H.on('fx', (k, on) => {
    if (k === 'dik' || k === 'inkt') return apply();
    if (k !== 'aquarel' && k !== 'kaart') return;
    const other = k === 'aquarel' ? 'kaart' : 'aquarel';
    if (on && H.fxOn(other)) H.setFx(other, 0); // één stijl tegelijk (setFx stuurt zelf weer 'fx' → apply)
    apply();
  });
  H.on('lookp', apply); H.on('mode', apply);
  setTimeout(apply, 1500);
})();
