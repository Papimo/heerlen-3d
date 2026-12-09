// iso/pen.js — look Pentekening (keuze design/32 optie 2 "Pen + steunkleur", arcering standaard). Alleen iso/rijden, alleen nabewerking.
//  Aan bij look 'pen' (kern/lagen.js LOOKS.pen, menu Weergave › Stijl › Look) en geen aquarel/kaart.
//  pen   (order 15, vóór iso/stijl.js 16): beeld → papier + arcering (vast op daken/gevels, wereldruimte) + waterverfwas op water/groen
//  lijn  (iso/stijl.js 16): de bestaande trapvrije lijn van de Strakke lijn, inkt LOOKS.pen.ink
//  nacht (order 17): avond/nacht → negatief (lichte inkt op donker papier), steunkleur blijft
// Bron: design/32_pen-proef.js (daar ook de afgewezen opties 1/4/5).
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null;
  if (!H?.on || !H.addPost) return;
  const camW = new THREE.Matrix4(), lrbt = new THREE.Vector4(), tanF = new THREE.Vector2(1, 1);
  function cam() { // zelfde als iso/stijl.js
    const c = H.camera(); if (!c) return;
    c.updateMatrixWorld(); camW.copy(c.matrixWorld);
    if (c.isPerspectiveCamera) { const t = Math.tan(c.fov * Math.PI / 360); tanF.set(t * c.aspect, t); return; }
    const cx = (c.right + c.left) / 2, cy = (c.top + c.bottom) / 2, dx = (c.right - c.left) / (2 * c.zoom), dy = (c.top - c.bottom) / (2 * c.zoom);
    lrbt.set(cx - dx, cx + dx, cy - dy, cy + dy);
  }
  const night = H.U?.uNight || { value: 0 };
  const hatchK = { value: 0 }; // arcering (+ = minder), standaard 0

  // pen + nacht als TSL-stappen (kern/post.js gpuPipe). Kronen arceren als gewone vlakken (LEAF-uitzondering vervallen in stap 7).
  function penG(c, G) {
    const T = THREE.TSL, { vec2, vec3, vec4, float, mix, max, min, smoothstep, dot, abs, clamp, select, normalize, fract, exp2, log2, floor } = T, drive = G.fl.drive;
    const camWU = T.uniform(camW), lr = T.uniform(lrbt), tf = T.uniform(tanF), uK = H.tslU(hatchK), nt = H.tslU(night);
    const cs = G.toS(c.rgb), d = G.d(), uv = G.uvGL, paper = vec3(0.985, 0.975, 0.955), ink = vec3(0.133, 0.125, 0.114);
    const wp = camWU.mul(drive ? vec4(uv.mul(2).sub(1).mul(tf).mul(d), d.negate(), 1) : vec4(mix(lr.x, lr.y, uv.x), mix(lr.z, lr.w, uv.y), d.negate(), 1)).xyz;
    const nw = normalize(G.nW(G.n())), flt = nw.y.greaterThan(0.6);
    const t = normalize(vec2(nw.z.negate(), nw.x).add(1e-5)), hw = dot(wp.xz, t);
    const c1 = select(flt, wp.x.add(wp.z), hw), c2 = select(flt, wp.x.sub(wp.z), hw.add(wp.y));
    const mpp = drive ? d.mul(2).mul(tf.y).div(G.res.y) : G.half.mul(2).div(G.res.y), lo = mpp.mul(0.05), hi = mpp.mul(4);
    const f1 = clamp(T.fwidth(c1), lo, hi), f2 = clamp(T.fwidth(c2), lo, hi);
    const ln = (x, s, fw) => smoothstep(0, 1, abs(fract(x.div(s).add(0.5)).sub(0.5)).mul(s).div(fw)).oneMinus(); // w = 1 px
    const hatch = (x, fw) => { const L = log2(fw.mul(5)), s0 = exp2(floor(L)), f = fract(L); return max(ln(x, s0.mul(2), fw), ln(x, s0, fw).mul(f.oneMinus())); };
    let lum = dot(cs, vec3(0.299, 0.587, 0.114)).div(mix(1, 0.45, nt)).add(uK);
    const water = smoothstep(0.04, 0.12, cs.b.sub(max(cs.r, cs.g.mul(0.92)))), green = smoothstep(0.03, 0.1, cs.g.sub(max(cs.r, cs.b)));
    const wc = select(water.greaterThan(green), vec3(0.60, 0.75, 0.87), vec3(0.73, 0.84, 0.60)), wash = max(water, green);
    let o = mix(paper, wc, wash.mul(G.vn(wp.xz.div(9)).mul(0.6).add(G.vn(wp.xz.div(37)).mul(0.4)).mul(0.28).add(0.72)));
    lum = lum.add(wash.mul(0.16));
    const a = hatch(c1, f1).mul(smoothstep(0.47, 0.33, lum)), b = hatch(c2, f2).mul(smoothstep(0.27, 0.15, lum)), sol = smoothstep(0.1, 0.03, lum).mul(0.35);
    o = mix(o, ink, max(max(a, b).mul(0.72), sol));
    return vec4(G.toL(select(d.lessThanEqual(0), paper, o)), 1);
  }
  function ntG(c, G) {
    const T = THREE.TSL, { vec3, vec4, mix, dot, smoothstep } = T, nt = H.tslU(night);
    const o = G.toS(c.rgb), l = dot(o, vec3(0.299, 0.587, 0.114)), n = mix(vec3(0.115, 0.125, 0.15), vec3(0.93, 0.9, 0.84), l.oneMinus()).add(o.sub(l).mul(0.7));
    return vec4(G.toL(mix(o, n, smoothstep(0.25, 0.75, nt))), 1);
  }
  let pPen = null, pNt = null;
  function apply() {
    const on = H.getMode?.() === 'iso' && H.getLookP?.() === 'pen' && !H.fxOn('aquarel') && !H.fxOn('kaart');
    if (on && !pPen) {
      pPen = H.addPost({ gpu: penG, order: 15, still: true, drive: true, before: cam, enabled: true });
      pNt = H.addPost({ gpu: ntG, order: 17, still: true, drive: true, enabled: true });
    }
    if (!pPen) return;
    pPen.enabled = pNt.enabled = on; H.redraw();
  }
  H.on('lookp', apply); H.on('mode', apply); H.on('fx', k => { if (k === 'aquarel' || k === 'kaart') apply(); });
  setTimeout(apply, 1500);
})();
