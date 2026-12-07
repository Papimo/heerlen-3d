// iso/pen.js — look Pentekening (keuze design/32 optie 2 "Pen + steunkleur", arcering standaard). Alleen iso/rijden, alleen nabewerking.
//  Aan bij look 'pen' (kern/lagen.js LOOKS.pen, menu Weergave › Stijl › Look) en geen aquarel/kaart.
//  pen   (order 15, vóór iso/stijl.js 16): beeld → papier + arcering (vast op daken/gevels, wereldruimte) + waterverfwas op water/groen
//  lijn  (iso/stijl.js 16): de bestaande trapvrije lijn van de Strakke lijn, inkt LOOKS.pen.ink
//  nacht (order 17): avond/nacht → negatief (lichte inkt op donker papier), steunkleur blijft
// Bron: design/32_pen-proef.js (daar ook de afgewezen opties 1/4/5).
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null;
  if (!H?.on || !H.addPost) return;
  const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const camW = new THREE.Matrix4(), lrbt = new THREE.Vector4(), tanF = new THREE.Vector2(1, 1), persp = { value: 0 };
  function cam() { // zelfde als iso/stijl.js
    const c = H.camera(); if (!c) return;
    c.updateMatrixWorld(); camW.copy(c.matrixWorld);
    persp.value = c.isPerspectiveCamera ? 1 : 0;
    if (c.isPerspectiveCamera) { const t = Math.tan(c.fov * Math.PI / 360); tanF.set(t * c.aspect, t); return; }
    const cx = (c.right + c.left) / 2, cy = (c.top + c.bottom) / 2, dx = (c.right - c.left) / (2 * c.zoom), dy = (c.top - c.bottom) / (2 * c.zoom);
    lrbt.set(cx - dx, cx + dx, cy - dy, cy + dy);
  }
  const night = H.U?.uNight || { value: 0 };
  const COMMON = `
    float h1(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
    float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
    vec3 toS(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
    vec3 toL(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }`;

  const U1 = { tIn: { value: null }, tN: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uHalf: { value: 800 }, uCamW: { value: camW }, uLRBT: { value: lrbt },
    uPersp: persp, uTanF: { value: tanF }, uK: { value: 0 }, uNt: night }; // uK = arcering (+ = minder), standaard 0
  const penM = new THREE.ShaderMaterial({ name: 'pen', uniforms: U1, depthTest: false, depthWrite: false, vertexShader: VS,
    fragmentShader: H.mp(`varying vec2 vUv; uniform sampler2D tIn; uniform highp sampler2D tN; uniform vec2 uRes, uTanF; uniform float uHalf, uPersp, uK, uNt; uniform mat4 uCamW; uniform vec4 uLRBT;
      ${H.NRM_GLSL}
      ${COMMON}
      vec4 nf(ivec2 p) { return gFetch(tN, clamp(p, ivec2(0), textureSize(tN, 0) - 1)); }
      vec3 wpos(vec2 uv, float d) {
        if (uPersp > 0.5) return (uCamW * vec4((uv * 2.0 - 1.0) * uTanF * d, -d, 1.0)).xyz;
        return (uCamW * vec4(mix(uLRBT.x, uLRBT.y, uv.x), mix(uLRBT.z, uLRBT.w, uv.y), -d, 1.0)).xyz; }
      // één lijnenreeks op afstand s (m); fw = m per pixel langs x → breedte w in px
      float ln(float x, float s, float fw, float w) { float d = abs(fract(x / s + 0.5) - 0.5) * s / fw; return 1.0 - smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, d); }
      // arcering met vaste schermafstand (±5–10 px): elke 2e lijn blijft staan, de tussenlijnen vervagen bij uitzoomen → geen sprongen
      float hatch(float x, float fw, float w) { float L = log2(fw * 5.0), s0 = exp2(floor(L)), f = fract(L); return max(ln(x, s0 * 2.0, fw, w), ln(x, s0, fw, w) * (1.0 - f)); }
      void main() {
        vec3 cs = toS(texture2D(tIn, vUv).rgb);
        ivec2 p = ivec2(gl_FragCoord.xy); highp vec4 n = nf(p);
        bool sky = n.y <= 0.0, leaf = abs(n.x - LEAF) < 0.5;
        vec3 paper = vec3(0.985, 0.975, 0.955), ink = vec3(0.133, 0.125, 0.114), o = paper;
        if (sky) { gl_FragColor = vec4(toL(paper), 1.0); return; }
        highp vec3 wp = wpos(vUv, n.y);
        vec3 nw = leaf ? vec3(0.0, 1.0, 0.0) : normalize(mat3(uCamW) * nrmUnpack(n.x));
        bool flt = nw.y > 0.6;
        vec2 t = normalize(vec2(-nw.z, nw.x) + 1e-5);
        float hw = dot(wp.xz, t);
        // dak/grond: diagonaal (+ tegendiagonaal); gevel: verticaal (+ schuin)
        float c1 = flt ? wp.x + wp.z : hw, c2 = flt ? wp.x - wp.z : hw + wp.y;
        float mpp = 2.0 * uHalf / uRes.y;
        if (uPersp > 0.5) mpp = 2.0 * n.y * uTanF.y / uRes.y;
        float lo = mpp * 0.05, hi = mpp * 4.0;
        float f1 = clamp(fwidth(c1), lo, hi), f2 = clamp(fwidth(c2), lo, hi);
        float lum = dot(cs, vec3(0.299, 0.587, 0.114)) / mix(1.0, 0.45, uNt) + uK; // avond: scène is donkerder
        // steunkleur: water blauw, groen groen, als waterverf (kleur geschat uit het beeld)
        float water = smoothstep(0.04, 0.12, cs.b - max(cs.r, cs.g * 0.92));
        float green = leaf ? 1.0 : smoothstep(0.03, 0.1, cs.g - max(cs.r, cs.b));
        vec3 wc = water > green ? vec3(0.60, 0.75, 0.87) : vec3(0.73, 0.84, 0.60);
        float wash = max(water, green);
        o = mix(paper, wc, wash * (0.72 + 0.28 * (vn(wp.xz / 9.0) * 0.6 + vn(wp.xz / 37.0) * 0.4)));
        lum += 0.16 * wash; // gekleurde vlakken minder arceren
        // arcering: donker = schuin, donkerder = kruis, donkerst = egaal
        float a = hatch(c1, f1, 1.0) * smoothstep(0.47, 0.33, lum);
        float b = hatch(c2, f2, 1.0) * smoothstep(0.27, 0.15, lum);
        float sol = smoothstep(0.1, 0.03, lum) * 0.35;
        o = mix(o, ink, max(max(a, b) * 0.72, sol));
        gl_FragColor = vec4(toL(o), 1.0);
        #include <colorspace_fragment>
      }`) });

  const U2 = { tIn: { value: null }, uNt: night };
  const ntM = new THREE.ShaderMaterial({ name: 'pen-nacht', uniforms: U2, depthTest: false, depthWrite: false, vertexShader: VS,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tIn; uniform float uNt;
      ${COMMON}
      void main() {
        vec3 o = toS(texture2D(tIn, vUv).rgb); float l = dot(o, vec3(0.299, 0.587, 0.114));
        vec3 nt = mix(vec3(0.115, 0.125, 0.15), vec3(0.93, 0.9, 0.84), 1.0 - l) + (o - vec3(l)) * 0.7; // negatief, steunkleur blijft
        o = mix(o, nt, smoothstep(0.25, 0.75, uNt));
        gl_FragColor = vec4(toL(o), 1.0);
        #include <colorspace_fragment>
      }` });

  let pPen = null, pNt = null;
  function apply() {
    const on = H.getMode?.() === 'iso' && H.getLookP?.() === 'pen' && !H.fxOn('aquarel') && !H.fxOn('kaart');
    if (on && !pPen) {
      pPen = H.addPost({ material: penM, order: 15, still: true, drive: true, before: cam, enabled: true });
      pNt = H.addPost({ material: ntM, order: 17, still: true, drive: true, enabled: true });
    }
    if (!pPen) return;
    pPen.enabled = pNt.enabled = on; H.redraw();
  }
  H.on('lookp', apply); H.on('mode', apply); H.on('fx', k => { if (k === 'aquarel' || k === 'kaart') apply(); });
  setTimeout(apply, 1500);
})();
