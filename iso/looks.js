// iso/looks.js — gekozen looks uit design/23_looks.html (vast, alleen iso):
//  · tik: U.uLkT (wolkenzee, padlichtjes), alleen nabewerking ('post')
//  · wegen c: abri's bij bushaltes (data/transit.js stops, richting uit de dichtstbijzijnde busroute)
//  · rand c: wolkenzee onder het diorama (bewegende laag, vlak op laagste terrein − 60 m)
//  · wandelpaden buiten de stad (data/paden.js) als lichtlint met lichtjes die over het pad lopen; aan/uit = laag 'paden' (menu Lagen, H.layerOn)
(() => {
  if (typeof H3D === 'undefined' || !H3D.on || !H3D.U?.uLkT) return;
  const H = H3D, U = H.U, D = window.H3D_DATA || {};
  const O = H.toRD(new THREE.Vector3(0, 0, 0)); // area.origin (RD)
  const iso = () => H.getMode?.() === 'iso';
  const padOn = () => H.layerOn?.('paden') !== false; // mijnlaag vervallen (gebruiker 2026-12-08; data/mijn blijft)
  const hRel = (x, y) => H.heightAt(x + O[0], y + O[1]); // hoogte op m t.o.v. origin (noord +y)
  const chunkOf = c => c.i + '_' + c.j;

  // ---------- tik ----------
  let t0 = performance.now();
  H.animate(now => {
    if (!iso()) return 'none';
    U.uLkT.value = (now - t0) / 1000;
    return 'post';
  }, 'looks');

  // ---------- abri's (wegen c) ----------
  const T = D.transit, abri = { im: null, list: [], byChunk: new Map() };
  if (T?.stops?.length) {
    // richting: dichtstbijzijnde stuk busroute (raster 100 m); abri 3 m rechts van de rijrichting, rug naar de weg
    const busShape = new Set(); for (const p of T.pats || []) if (T.routes[p[0]]?.[0] === 'bus') busShape.add(p[1]);
    const G = new Map(), gk = (x, y) => Math.floor(x / 100) + ',' + Math.floor(y / 100);
    (T.shapes || []).forEach((s, si) => { if (busShape.size && !busShape.has(si)) return; for (let i = 0; i + 3 < s.length; i += 2) { const k = gk(s[i], s[i + 1]); if (!G.has(k)) G.set(k, []); G.get(k).push([s[i], s[i + 1], s[i + 2], s[i + 3]]); } });
    for (const st of T.stops) {
      if (T.groups?.[st[2]]?.[3] === 1) continue; // trein
      const [x, y] = st; let best = null, bd = 40;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const sg of G.get((Math.floor(x / 100) + i) + ',' + (Math.floor(y / 100) + j)) || []) {
        const dx = sg[2] - sg[0], dy = sg[3] - sg[1], L2 = dx * dx + dy * dy || 1, t = Math.max(0, Math.min(1, ((x - sg[0]) * dx + (y - sg[1]) * dy) / L2));
        const d = Math.hypot(x - sg[0] - dx * t, y - sg[1] - dy * t); if (d < bd) { bd = d; best = [dx, dy, sg[0] + dx * t, sg[1] + dy * t]; }
      }
      if (!best) continue;
      const l = Math.hypot(best[0], best[1]) || 1, ux = best[0] / l, uy = best[1] / l;
      const ax = best[2] + uy * 3.2, ay = best[3] - ux * 3.2; // rechts van de rijrichting (noord +y)
      const k = Math.floor((ax + O[0]) / 1000) + '_' + Math.floor((ay + O[1]) / 1000);
      const a = { x: ax, y: ay, ang: Math.atan2(-uy, ux), k, i: abri.list.length };
      abri.list.push(a); if (!abri.byChunk.has(k)) abri.byChunk.set(k, []); abri.byChunk.get(k).push(a);
    }
    // model: dak, achterwand (glas), zijwand, twee palen; vertexkleur
    const parts = [], box = (w, h, d, x, y, z, c) => { const g = new THREE.BoxGeometry(w, h, d).toNonIndexed(); g.translate(x, y, z); const n = g.attributes.position.count, C = new Float32Array(n * 3), cc = new THREE.Color(c); for (let i = 0; i < n; i++) cc.toArray(C, i * 3); g.setAttribute('color', new THREE.BufferAttribute(C, 3)); parts.push(g); };
    box(3.4, 0.14, 1.6, 0, 2.45, 0, '#3c4b57');           // dak
    box(3.2, 1.9, 0.06, 0, 1.3, -0.7, '#a9c7d6');         // achterwand glas
    box(0.06, 1.9, 1.3, -1.6, 1.3, -0.05, '#a9c7d6');     // zijwand
    box(3.2, 0.25, 0.08, 0, 2.2, -0.7, '#e5ebee');        // reclamebalk
    for (const px of [-1.62, 1.62]) box(0.09, 2.4, 0.09, px, 1.2, -0.72, '#2f3438');
    box(1.6, 0.08, 0.4, 0.4, 0.5, -0.45, '#6b5848');      // bankje
    let n = 0; for (const g of parts) n += g.attributes.position.count;
    const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
    for (const g of parts) { pos.set(g.attributes.position.array, o * 3); col.set(g.attributes.color.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const mat = H.celify(new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), 'prop-abri');
    abri.im = new THREE.InstancedMesh(geo, mat, abri.list.length); abri.im.frustumCulled = false; abri.im.visible = false; abri.im.castShadow = true;
    const z = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < abri.list.length; i++) abri.im.setMatrixAt(i, z); // pas zichtbaar als het vak (hoogte) er is
    H.scene.add(abri.im);
  }
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0), p3 = new THREE.Vector3(), s1 = new THREE.Vector3(1, 1, 1);
  function abriChunk(c) {
    const L2 = abri.byChunk.get(chunkOf(c)); if (!L2 || !abri.im) return;
    for (const a of L2) { p3.set(a.x, hRel(a.x, a.y) - 0.05, -a.y); q.setFromAxisAngle(UP, a.ang); abri.im.setMatrixAt(a.i, m4.compose(p3, q, s1)); }
    abri.im.instanceMatrix.needsUpdate = true;
  }

  // ---------- wolkenzee ----------
  let minH = Infinity;
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uLkT: U.uLkT, uNight: U.uNight || { value: 0 } },
    vertexShader: '#include <common>\nvarying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vec4 mvPosition = viewMatrix * w; gl_Position = projectionMatrix * mvPosition; vMrtV = mvPosition.xyz; vMrtV.z += mrtOff(); }',
    fragmentShader: `#include <common>
      uniform float uLkT, uNight; varying vec3 vW;
      float h(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 p = vW.xz / 420.0 + vec2(uLkT * 0.012, uLkT * 0.007);
        float f = n(p) * 0.5 + n(p * 2.1 + 3.1) * 0.3 + n(p * 4.7 - 1.7) * 0.2;
        float top = smoothstep(0.35, 0.75, f), band = floor(top * 3.0) / 3.0; // anime: 3 tinten met harde rand
        vec3 c = mix(vec3(0.74, 0.8, 0.9), vec3(1.0, 0.99, 0.96), band);
        c = mix(c, c * vec3(0.32, 0.36, 0.52), uNight);
        gl_FragColor = vec4(c, 1.0);
        #ifdef gl_FragColor
        gNrm = gOut(normalize(cross(dFdx(vMrtV), dFdy(vMrtV))), mrtOff() - vMrtV.z); // MRT: 2e uitvoer (normaal + diepte), anders tekent de bewegende laag niets
        #endif
        #include <colorspace_fragment>
      }` }));
  if (H.GPU) { // WebGPU (stappenplan 7b): zelfde wolkenzee als node-materiaal (positionWorld i.p.v. vW)
    const T = THREE.TSL, { vec2, vec3, mix, smoothstep, floor } = T, lt = H.tslU(U.uLkT), nt = H.tslU(U.uNight || { value: 0 }), G = { h1: p => { let q = T.fract(p.xyx.mul(0.1031)); q = q.add(T.dot(q, q.yzx.add(33.33))); return T.fract(q.x.add(q.y).mul(q.z)); } };
    const n = p => { const i = floor(p), f0 = T.fract(p), f = f0.mul(f0).mul(f0.mul(-2).add(3)); return mix(mix(G.h1(i), G.h1(i.add(vec2(1, 0))), f.x), mix(G.h1(i.add(vec2(0, 1))), G.h1(i.add(vec2(1, 1))), f.x), f.y); };
    const p = T.positionWorld.xz.div(420).add(vec2(lt.mul(0.012), lt.mul(0.007))), f = n(p).mul(0.5).add(n(p.mul(2.1).add(3.1)).mul(0.3)).add(n(p.mul(4.7).sub(1.7)).mul(0.2));
    const c = mix(vec3(0.74, 0.8, 0.9), vec3(1.0, 0.99, 0.96), floor(smoothstep(0.35, 0.75, f).mul(3)).div(3));
    const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = mix(c, c.mul(vec3(0.32, 0.36, 0.52)), nt); sea.material = m;
  }
  sea.visible = false; sea.frustumCulled = false; sea.renderOrder = -1;
  H.addDynamic(sea);
  function minOf(c) { for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const h = H.heightAt(c.x0 + i * 124, c.y0 + j * 124); if (h < minH) minH = h; } sea.position.y = minH - 60; }

  // ---------- wandelpaden (laag 'paden') ----------
  let PADMAT_GPU = null;
  const PD = D.paden?.byChunk, padMeshes = new Map(), PU = { uLkT: U.uLkT, uMpp: { value: 1 }, uNight: U.uNight || { value: 0 } };
  const padMat = new THREE.ShaderMaterial({
    uniforms: PU, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `#include <common>
      attribute vec2 aN; attribute vec3 aS; uniform float uMpp; varying vec3 vS;
      void main() { // aS = (dwars −1..1, afstand m, soort); breedte ≥ 3 px, zodat het ver uitgezoomd zichtbaar blijft
        float w = max(aS.z > 0.5 ? 3.6 : 3.2, 4.0 * uMpp); // halve breedte incl. gloed (kern ±0,3 daarvan), minstens ±8 px breed
        vec3 p = position + vec3(aN.x, 0.0, aN.y) * aS.x * w; vS = aS;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition; vMrtV = mvPosition.xyz; vMrtV.z += mrtOff();
      }`,
    fragmentShader: `#include <common>
      uniform float uLkT, uNight; varying vec3 vS;
      void main() {
        float a = abs(vS.x), core = 1.0 - smoothstep(0.14, 0.34, a), glow = 1.0 - smoothstep(0.25, 1.0, a);
        vec3 c = mix(vec3(1.0, 0.3, 0.0), vec3(1.0, 0.78, 0.32), core); // lineair: fel amber met gele kern; veldweg roder
        if (vS.z > 0.5) c = mix(vec3(0.95, 0.12, 0.02), vec3(1.0, 0.62, 0.3), core);
        float al = max(core, glow * 0.8);
        { float d = fract((vS.y - uLkT * 4.0) / 30.0); float b = smoothstep(0.0, 0.05, d) * (1.0 - smoothstep(0.05, 0.16, d)); c = mix(c, vec3(1.0), b * 0.9); al = max(al, b * glow); } // lichtjes lopen mee (4 m/s)
        c *= 1.0 + uNight * 0.6;
        gl_FragColor = vec4(c, al);
        #ifdef gl_FragColor
        gNrm = gOut(normalize(cross(dFdx(vMrtV), dFdy(vMrtV))), mrtOff() - vMrtV.z - 25.0); // 25 m naar voren: schijnt door boomkruinen heen // MRT: 2e uitvoer (normaal + diepte), anders tekent de bewegende laag niets
        #endif
        #include <colorspace_fragment>
      }` });
  if (H.GPU) { // WebGPU (stappenplan 7b): padlint als node-materiaal; schrijft diepte (anders valt het buiten de bewegende-laag-samenvoeging, kern/post.js dynAt). 25 m-door-kruinen-truc vervallen
    const T = THREE.TSL, { vec3, max, mix, smoothstep, abs, select, fract } = T, aN = T.attribute('aN', 'vec2'), aS = T.attribute('aS', 'vec3'), lt = H.tslU(PU.uLkT), mpp = H.tslU(PU.uMpp), nt = H.tslU(PU.uNight);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: THREE.DoubleSide });
    m.positionNode = T.positionLocal.add(vec3(aN.x, 0, aN.y).mul(aS.x).mul(max(select(aS.z.greaterThan(0.5), T.float(3.6), T.float(3.2)), mpp.mul(4))));
    const a = abs(aS.x), core = smoothstep(0.14, 0.34, a).oneMinus(), glow = smoothstep(0.25, 1.0, a).oneMinus();
    let c = select(aS.z.greaterThan(0.5), mix(vec3(0.95, 0.12, 0.02), vec3(1.0, 0.62, 0.3), core), mix(vec3(1.0, 0.3, 0.0), vec3(1.0, 0.78, 0.32), core));
    const d = fract(aS.y.sub(lt.mul(4)).div(30)), b = smoothstep(0, 0.05, d).mul(smoothstep(0.05, 0.16, d).oneMinus()); // lichtjes lopen mee (4 m/s)
    c = mix(c, vec3(1), b.mul(0.9));
    m.colorNode = c.mul(nt.mul(0.6).add(1)); m.opacityNode = max(max(core, glow.mul(0.8)), b.mul(glow));
    padMat.dispose(); PADMAT_GPU = m;
  }
  function padChunk(c) {
    const k = chunkOf(c), L2 = H.VAK && c.vak !== undefined ? c.vak?.paden : (PD || window.H3D_DATA?.paden?.byChunk)?.[k]; if (!L2 || padMeshes.has(k)) return; // fase 2: paden van dit vak (c.vak.paden)
    const P = [], N = [], S = [], I = [];
    for (const ln of L2) {
      const kind = ln[0], pts = [];
      for (let i = 1; i + 1 < ln.length; i += 2) pts.push([ln[i] / 2, ln[i + 1] / 2]);
      // elke ≤ 5 m een punt, zodat het lint het terrein volgt
      const R = []; for (let i = 0; i < pts.length; i++) { if (i) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 5); for (let s = 1; s < n; s++) R.push([ax + (bx - ax) * s / n, ay + (by - ay) * s / n]); } R.push(pts[i]); }
      if (R.length < 2) continue;
      let u = 0;
      for (let i = 0; i < R.length; i++) {
        const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        if (i) u += Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]);
        const y = hRel(R[i][0], R[i][1]) + 0.45, v = P.length / 3;
        for (const sd of [-1, 1]) { P.push(R[i][0], y, -R[i][1]); N.push(-dy / l, -dx / l); S.push(sd, u, kind); } // normaal in wereld-xz (z = −y)
        if (i) I.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }
    if (!I.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 2)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 3)); g.setIndex(I);
    const m = new THREE.Mesh(g, PADMAT_GPU || padMat); m.frustumCulled = false; m.visible = padOn() && iso();
    padMeshes.set(k, m); H.addDynamic(m);
  }

  // ---------- aan/uit ----------
  function apply() {
    const on = iso();
    if (abri.im) abri.im.visible = on;
    sea.visible = on && isFinite(minH);
    for (const m of padMeshes.values()) m.visible = on && padOn();
    H.shadowDirty?.(); H.redraw?.();
  }
  H.on('unchunk', c => { // B3: vak ontladen
    const k = chunkOf(c), m = padMeshes.get(k); // let op: H.addDynamic houdt het object zelf nog vast in zijn Set (geen verwijder-API)
    if (m) { m.parent?.remove(m); m.geometry.dispose(); padMeshes.delete(k); } // padMat gedeeld
    const L2 = abri.byChunk.get(k); if (L2 && abri.im) { const z = new THREE.Matrix4().makeScale(0, 0, 0); for (const a of L2) abri.im.setMatrixAt(a.i, z); abri.im.instanceMatrix.needsUpdate = true; } // abri's weer verbergen
    H.redraw?.();
  });
  H.on('chunk', c => { if (!c.dem) return; abriChunk(c); minOf(c); padChunk(c); apply(); });
  if (H.chunks) for (const c of H.chunks.values()) if (c.dem) { abriChunk(c); minOf(c); padChunk(c); }
  H.on('layer', k => { if (k === 'paden') apply(); }); H.on('mode', apply);
  H.on('frame', () => { PU.uMpp.value = iso() ? 2 * (H.isoHalf?.() || 800) / Math.max(1, innerHeight) : 1; });
  apply();
})();
