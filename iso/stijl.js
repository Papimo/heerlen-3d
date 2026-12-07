// iso/stijl.js — stijlmodi (keuze design/25: d aquarel + e prentbriefkaart 1930, alleen iso, alleen nabewerking).
//  Schakelaars Sfeer › Stijl (fx 'aquarel' / 'kaart', één tegelijk; aquarel standaard aan sinds test13). Nabewerking order 16, stil, ook tijdens rijden.
//  Afgewezen in ronde 25: pentekening, kleurplaat, blauwdruk.
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null;
  if (!H?.on || !H.addPost) return;
  const iso = () => H.getMode?.() === 'iso';
  const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

  // iso (orthografisch) of rijden (perspectief, H.driving): diepte in tN = afstand langs de kijkas → wereldpunt per pixel
  const camW = new THREE.Matrix4(), lrbt = new THREE.Vector4(), tanF = new THREE.Vector2(1, 1), persp = { value: 0 };
  function cam() {
    const c = H.camera(); if (!c) return;
    c.updateMatrixWorld(); camW.copy(c.matrixWorld);
    persp.value = c.isPerspectiveCamera ? 1 : 0;
    if (c.isPerspectiveCamera) { const t = Math.tan(c.fov * Math.PI / 360); tanF.set(t * c.aspect, t); return; }
    const cx = (c.right + c.left) / 2, cy = (c.top + c.bottom) / 2, dx = (c.right - c.left) / (2 * c.zoom), dy = (c.top - c.bottom) / (2 * c.zoom);
    lrbt.set(cx - dx, cx + dx, cy - dy, cy + dy);
  }
  const SU = { tIn: { value: null }, tN: { value: null }, tDN: { value: null }, uDyn: { value: 0 }, uFog: { value: new THREE.Vector2() }, uLw: { value: new THREE.Vector2(1, 1) }, uRes: { value: new THREE.Vector2(1, 1) }, uHalf: { value: 800 }, uCamW: { value: camW }, uLRBT: { value: lrbt }, uSty: { value: 0 }, uPersp: persp, uTanF: { value: tanF }, uNt: H.U?.uNight || { value: 0 }, uCs: { value: new THREE.Vector4(1, 0, 0, 0) }, uCk: { value: new THREE.Vector3() }, uRs: { value: new THREE.Vector3(...(/[?&]no30\b/.test(location.search) ? [1, 0, 1] : [0, 1.5, 0.35])) }, uAq: H.aqU || { value: new THREE.Vector3(0.7, 1, 1.25) } }; // uAq = papier, donkere randen, verzadiging (kern/lagen.js LOOKS)
  const styM = new THREE.ShaderMaterial({ name: 'stijl', uniforms: SU, depthTest: false, depthWrite: false, vertexShader: VS,
    fragmentShader: `varying vec2 vUv; uniform sampler2D tIn; uniform highp sampler2D tN, tDN; uniform float uDyn; uniform vec2 uFog, uLw; uniform vec2 uRes; uniform float uHalf; uniform mat4 uCamW; uniform vec4 uLRBT; uniform float uSty, uPersp, uNt; uniform vec2 uTanF; uniform vec3 uAq, uCk, uRs; uniform vec4 uCs;
      ${H.NRM_GLSL}
      float h1(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y); }
      vec3 toS(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
      vec3 toL(vec3 c) { return pow(max(c, 0.0), vec3(2.2)); }
      vec4 nf(ivec2 p) { return gFetch(tN, clamp(p, ivec2(0), textureSize(tN, 0) - 1)); }
      vec3 wpos(vec2 uv, float d) {
        if (uPersp > 0.5) return (uCamW * vec4((uv * 2.0 - 1.0) * uTanF * d, -d, 1.0)).xyz;
        return (uCamW * vec4(mix(uLRBT.x, uLRBT.y, uv.x), mix(uLRBT.z, uLRBT.w, uv.y), -d, 1.0)).xyz; }
      float edges(ivec2 p, int s, float mpp) { // randen: normaal-sprong, diepte-sprong, rand van de lucht
        vec4 a = nf(p); vec3 na = a.g > 0.0 ? nrmUnpack(a.r) : vec3(0.0); float e = 0.0;
        ivec2 OF[4] = ivec2[4](ivec2(s, 0), ivec2(-s, 0), ivec2(0, s), ivec2(0, -s));
        for (int i = 0; i < 4; i++) {
          vec4 b = nf(p + OF[i]);
          if ((a.g > 0.0) != (b.g > 0.0)) { e = 1.0; continue; }
          if (a.g <= 0.0) continue;
          e = max(e, smoothstep(0.12, 0.3, 1.0 - dot(na, nrmUnpack(b.r))));
          if (uPersp > 0.5) { float c2 = nf(p - OF[i]).g; if (c2 > 0.0) e = max(e, smoothstep(0.04, 0.08, abs(b.g + c2 - 2.0 * a.g) / a.g)); } // rijden: 2e afgeleide (scherende grond geeft geen valse randen)
          else { float k = mpp * float(s) * 2.5 + 0.6; e = max(e, smoothstep(k, k * 2.0, abs(b.g - a.g))); }
        }
        return e;
      }
      // ---- look Strakke lijn: één gladde lijn ----
      vec2 nd(ivec2 p) { p = clamp(p, ivec2(0), textureSize(tN, 0) - 1); vec2 s = gFetch(tN, p).xy; // incl. bewegende laag (bussen, treinen)
        if (uDyn > 0.5) { vec2 d = gFetch(tDN, p).xy; if (d.y > 0.0 && (s.y <= 0.0 || d.y < s.y)) s = d; } return s; }
      float edgeJ(ivec2 p, ivec2 o, float mpp) { // sprong tussen buurpixels p en p + o
        vec2 a = nd(p), b = nd(p + o);
        if ((a.y > 0.0) != (b.y > 0.0)) return 1.0;
        if (a.y <= 0.0) return 0.0;
        bool la = abs(a.x - LEAF) < 0.5, lb = abs(b.x - LEAF) < 0.5; // boomkroon: alleen rand met iets anders, of met een kroon ver erachter
        if (la != lb) return uRs.z;
        if (la) return uRs.z * smoothstep(1.0, 1.6, abs(b.y - a.y) / (mpp * 2.5 + 2.5));
        vec3 na = nrmUnpack(a.x), nb = nrmUnpack(b.x);
        float e = a.x == b.x ? 0.0 : smoothstep(0.12, 0.3, 1.0 - dot(na, nb));
        if (uRs.y > 0.0 && uPersp < 0.5) { // ontwerp 30 A (?no30 = uit): lijnhiërarchie — kleine treden tussen twee liggende vlakken (stoeprand, dakopbouw, autodak, parkeervak) zwakker
          float ya = (mat3(uCamW) * na).y, yb = (mat3(uCamW) * nb).y, j = abs(b.y - a.y);
          if (ya > 0.8 && yb > 0.8) { float k = mpp * 2.5 + 0.6; return max(e, smoothstep(k, k * 2.0, j)) * mix(uRs.x, 1.0, smoothstep(uRs.y, uRs.y * 2.0, j)); } }
        if (e >= 1.0) return e;
        if (uPersp > 0.5) { // rijden: 2e afgeleide aan beide kanten (scherende grond geeft geen valse randen)
          float q = min(abs(nd(p - o).y + b.y - 2.0 * a.y), abs(a.y + nd(p + 2 * o).y - 2.0 * b.y)) / a.y;
          return max(e, smoothstep(0.04, 0.08, q)); }
        float k = mpp * 2.5 + 0.6; return max(e, smoothstep(k, k * 2.0, abs(b.y - a.y)));
      }
      // Trapvrij zonder MSAA: volg de rand langs de pixelrij tot het trapje, schat daaruit waar de echte (schuine) rand loopt (zoals MLAA) → dekking = afstand tot die lijn
      float lineDir(ivec2 p, ivec2 o, ivec2 t, float w, float mpp, int nMax) {
        float best = 0.0;
        for (int k = -2; k < 2; k++) {
          float d0 = float(k) + 0.5; if (abs(d0) > w * 0.5 + 1.0) continue;
          ivec2 q = p + k * o; float s = edgeJ(q, o, mpp); if (s < 0.1) continue;
          float len[2] = float[2](0.0, 0.0), eo[2] = float[2](0.0, 0.0);
          for (int r = 0; r < 2; r++) { ivec2 st = r == 0 ? -t : t, u = q;
            for (int i = 0; i < nMax; i++) { u += st;
              if (edgeJ(u, o, mpp) < 0.5) { eo[r] = 0.5 * (step(0.5, edgeJ(u + o, o, mpp)) - step(0.5, edgeJ(u - o, o, mpp))); break; }
              len[r] += 1.0; } }
          float x = (len[0] + 0.5) / (len[0] + len[1] + 1.0), off = x < 0.5 ? eo[0] * (1.0 - 2.0 * x) : eo[1] * (2.0 * x - 1.0);
          float m = 2.0 * (x < 0.5 ? eo[0] : eo[1]) / (len[0] + len[1] + 1.0); // helling van de echte rand → loodrechte afstand (45°: gelijke dikte)
          best = max(best, s * clamp(w * 0.5 + 0.5 - abs(d0 + off) / sqrt(1.0 + m * m), 0.0, 1.0));
        }
        return best;
      }
      void main() {
        vec4 c = texture2D(tIn, vUv); ivec2 p = ivec2(gl_FragCoord.xy); highp vec4 n = nf(p); // 90: n.g = diepte in m → highp
        vec3 cs = toS(c.rgb); float lum = dot(cs, vec3(0.299, 0.587, 0.114)), mpp = 2.0 * uHalf / uRes.y;
        float sc = max(1.0, uRes.y / 1000.0); int s = int(sc + 0.5); highp vec2 g = gl_FragCoord.xy / sc;
        bool sky = n.g <= 0.0; highp vec3 wp = sky ? vec3(g, 0.0).xzy : wpos(vUv, n.g);
        float e = uSty > 2.5 ? 0.0 : edges(p, s, mpp); vec3 o = cs;
        if (uSty > 2.5) { // look Strakke lijn (design/26 c): geen ruis, korrel, papier of kleurstappen; alleen kleur, opgelichte schaduw en een gelijkmatige lijn
          if (uPersp > 0.5 && !sky) mpp = 2.0 * n.g * uTanF.y / uRes.y; // rijden: pixelmaat hangt van de afstand af
          float w = min(mix(1.7, 0.8, smoothstep(0.12, 1.2, mpp)) * sc * uLw.x, 2.8); int nMax = mpp < 0.6 ? 8 : 4; // dichtbij ±1,7 px, ver uit 0,8 px
          e = max(lineDir(p, ivec2(0, 1), ivec2(1, 0), w, mpp, nMax), lineDir(p, ivec2(1, 0), ivec2(0, 1), w, mpp, nMax));
          if (uFog.y > 0.0) e *= sky ? 0.0 : 1.0 - smoothstep(uFog.x, uFog.y, n.g); // rijden: lijn lost op in de mist
          float dag = 1.0 - 0.8 * uNt, sh = 1.0 - smoothstep(0.05, 0.6, lum);
          o = max(mix(vec3(lum), cs, uCs.x), 0.0);
          o = mix(o, o * 0.55 + vec3(0.30, 0.31, 0.36), uCs.y * sh * dag);
          o = mix(o, vec3(0.98, 0.97, 0.95), uCs.w * dag);
          o = mix(o, uCk * mix(0.5, 1.0, dag), e * min(uCs.z * uLw.y, 1.0) * clamp(1.2 / max(mpp, 0.001), 0.4, 1.0));
        } else if (uSty < 1.5) { // aquarel: verzadigd, vlekkerig, papier op de lichtste plekken, natte randen
          vec3 paper = vec3(0.97, 0.95, 0.9);
          vec2 px = 2.0 * sc / uRes; float ce = 0.0;
          for (int i = 0; i < 4; i++) { vec2 d = i == 0 ? vec2(px.x, 0) : i == 1 ? vec2(-px.x, 0) : i == 2 ? vec2(0, px.y) : vec2(0, -px.y); ce = max(ce, length(toS(texture2D(tIn, vUv + d).rgb) - cs)); }
          o = mix(vec3(lum), cs, uAq.z); o = mix(o, floor(o * 7.0 + 0.5) / 7.0, 0.35);
          highp vec2 bq = sky ? g / 6.0 : wp.xz;
          o *= 0.9 + 0.2 * (vn(bq / 40.0) * 0.6 + vn(bq / 9.0) * 0.4);
          o = mix(o, paper, smoothstep(0.72, 0.92, lum) * uAq.x + (sky ? 0.35 : 0.0));
          o *= 1.0 - 0.25 * uAq.y * smoothstep(0.08, 0.3, ce); o = mix(o, o * 0.55, e * 0.5 * uAq.y);
          o *= (0.96 + 0.06 * h1(floor(g * 0.7))) * (0.98 + 0.03 * vn(g * 0.3));
        } else { // prentbriefkaart 1930: sepia met handkleuring, vervaagd, vignet, korrel
          vec3 sep = vec3(lum) * vec3(1.08, 0.94, 0.74);
          o = mix(sep, cs, 0.32); o = mix(vec3(0.95, 0.9, 0.8), o, 0.86);
          vec2 q = vUv - 0.5; o *= 1.0 - 0.55 * dot(q, q);
          o += (h1(g) - 0.5) * 0.05; o = mix(o, vec3(0.3, 0.2, 0.12), e * 0.45);
        }
        gl_FragColor = vec4(toL(o), 1.0);
        #include <colorspace_fragment>
      }` });
  styM.fragmentShader = H.mp(styM.fragmentShader); // 90 halve precisie (kern/basis.js)
  let post = null;
  function apply() {
    const C = H.getLook?.(), id = H.fxOn('aquarel') ? 1 : H.fxOn('kaart') ? 2 : C?.line ? 3 : 0, on = iso() && id > 0; if (H.aqU) SU.uAq = H.aqU; // Look-voorkeuzes (kern/lagen.js) kunnen later geladen zijn
    if (on && !post) post = H.addPost({ material: styM, order: 16, still: true, drive: true, before: cam, enabled: true });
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
