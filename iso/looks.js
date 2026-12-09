// iso/looks.js — gekozen looks uit design/23_looks.html (vast, alleen iso):
//  · tik: U.uLkT (wolkenzee, padlichtjes), alleen nabewerking ('post')
//  · wegen c: abri's bij bushaltes (data/transit.js stops, richting uit de dichtstbijzijnde busroute)
//  · rand c: wolkenzee onder het diorama (bewegende laag, vlak op laagste terrein − 60 m)
//  · wandelpaden buiten de stad (data/paden.js) als spoor van voetstapjes; aan/uit = laag 'paden' (menu Lagen, H.layerOn)
(() => {
  if (typeof H3D === 'undefined' || !H3D.on || !H3D.U?.uLkT) return;
  const H = H3D, U = H.U, D = window.H3D_DATA || {};
  const O = H.toRD(new THREE.Vector3(0, 0, 0)); // area.origin (RD)
  const iso = () => H.getMode?.() === 'iso';
  const padOn = () => H.layerOn?.('paden') !== false; // mijnlaag vervallen (gebruiker 2026-12-08; data/mijn blijft)
  const hRel = (x, y) => H.heightAt(x + O[0], y + O[1]); // hoogte op m t.o.v. origin (noord +y)
  const chunkOf = c => c.i + '_' + c.j;

  // ---------- tik ----------
  // uLkT drijft alleen nog de wolkenzee (voetstapjes staan stil). A2: zee niet in beeld → 0/s; anders 'dyn' (zee = bewegende laag, kern/post.js A1).
  // Zee in beeld = een punt op de schermrand (8 stuks) kijkt langs alle geladen vakken heen (op lijnhoogte van het laagste terrein).
  let t0 = performance.now(), seaT = 0, seaWas = false;
  const ND = [[-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0]], RV = new THREE.Vector3(), RD = new THREE.Vector3(), PL = new THREE.Plane(new THREE.Vector3(0, 1, 0)), RY = new THREE.Ray();
  function seaInView() {
    const c = H.camera?.(); if (!sea.visible || !c || !H.chunks) return false;
    PL.constant = -(minH + 20);
    for (const [x, y] of ND) {
      RV.set(x * 0.98, y * 0.98, -1).unproject(c); RD.set(x * 0.98, y * 0.98, 1).unproject(c).sub(RV).normalize(); RY.set(RV, RD);
      if (!RY.intersectPlane(PL, RD)) return true; // kijkt boven de horizon langs: zee/lucht
      const [rx, ry] = H.toRD(RD), km = H.areaInfo?.km || 1000;
      if (!H.chunks.get(Math.floor(rx / km) + '_' + Math.floor(ry / km))?.dem) return true;
    }
    return false;
  }
  H.animate(now => {
    if (!iso()) return 'none';
    if (now - seaT > 500) { seaT = now; const v = seaInView(); if (!v && !seaWas) return 'none'; seaWas = v; } // ±2/s nakijken
    else if (!seaWas) return 'none';
    U.uLkT.value = (now - t0) / 1000;
    return 'dyn';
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
  let sea; { // anime-wolkenzee: 3 tinten met harde rand, drijft mee op uLkT
    const T = THREE.TSL, { vec2, vec3, mix, smoothstep, floor } = T, lt = H.tslU(U.uLkT), nt = H.tslU(U.uNight || { value: 0 }), G = { h1: p => { let q = T.fract(p.xyx.mul(0.1031)); q = q.add(T.dot(q, q.yzx.add(33.33))); return T.fract(q.x.add(q.y).mul(q.z)); } };
    const n = p => { const i = floor(p), f0 = T.fract(p), f = f0.mul(f0).mul(f0.mul(-2).add(3)); return mix(mix(G.h1(i), G.h1(i.add(vec2(1, 0))), f.x), mix(G.h1(i.add(vec2(0, 1))), G.h1(i.add(vec2(1, 1))), f.x), f.y); };
    const p = T.positionWorld.xz.div(420).add(vec2(lt.mul(0.012), lt.mul(0.007))), f = n(p).mul(0.5).add(n(p.mul(2.1).add(3.1)).mul(0.3)).add(n(p.mul(4.7).sub(1.7)).mul(0.2));
    const c = mix(vec3(0.74, 0.8, 0.9), vec3(1.0, 0.99, 0.96), floor(smoothstep(0.35, 0.75, f).mul(3)).div(3));
    const m = new THREE.MeshBasicNodeMaterial(); m.colorNode = mix(c, c.mul(vec3(0.32, 0.36, 0.52)), nt);
    sea = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000).rotateX(-Math.PI / 2), m);
  }
  sea.visible = false; sea.frustumCulled = false; sea.renderOrder = -1;
  H.addDynamic(sea);
  function minOf(c) { for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) { const h = H.heightAt(c.x0 + i * 124, c.y0 + j * 124); if (h < minH) minH = h; } sea.position.y = minH - 60; }

  // ---------- wandelpaden (laag 'paden') ----------
  const PD = D.paden?.byChunk, padMeshes = new Map(), PU = { uLkT: U.uLkT, uMpp: { value: 1 }, uNight: U.uNight || { value: 0 } };
  let padMat; { // padlint: aS = (dwars −1..1, afstand m, soort); breedte ≥ ±8 px. Schrijft diepte (anders valt het buiten de bewegende-laag-samenvoeging, kern/post.js dynAt)
    const T = THREE.TSL, { vec3, max, mix, smoothstep, abs, select, fract } = T, aN = T.attribute('aN', 'vec2'), aS = T.attribute('aS', 'vec3'), lt = H.tslU(PU.uLkT), mpp = H.tslU(PU.uMpp), nt = H.tslU(PU.uNight);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, side: THREE.DoubleSide });
    // voetstapjes (gebruiker 2026-12-09, was lichtlint + lopende lichtjes): om en om links/rechts, schalen mee bij uitzoomen (min. ±4 px)
    const q = T.exp2(T.ceil(T.log2(max(T.float(1), mpp.mul(5)))).max(0)), W = q.mul(0.8), st = q.mul(0.8); // schaal in stappen van ×2 (anders glijden de stapjes tijdens zoomen); halve lintbreedte, staplengte (m)
    m.positionNode = T.positionLocal.add(vec3(aN.x, 0, aN.y).mul(aS.x).mul(W));
    const ph = aS.y.div(st), lr = select(fract(T.floor(ph).mul(0.5)).greaterThan(0.25), T.float(1), T.float(-1));
    const ex = fract(ph).sub(0.5).mul(st).div(st.mul(0.34)), ey = aS.x.mul(W).sub(lr.mul(W).mul(0.32)).div(W.mul(0.2));
    const e = ex.mul(ex).add(ey.mul(ey)), foot = smoothstep(0.6, 1.0, e).oneMinus();
    const day = select(aS.z.greaterThan(0.5), vec3(0.62, 0.24, 0.08), vec3(0.5, 0.27, 0.1)), night = vec3(1.0, 0.82, 0.55);
    m.colorNode = mix(day, night, T.clamp(nt, 0, 1));
    m.opacityNode = foot.mul(0.85);
    padMat = m;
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
    const m = new THREE.Mesh(g, padMat); m.frustumCulled = false; m.visible = padOn() && iso();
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
