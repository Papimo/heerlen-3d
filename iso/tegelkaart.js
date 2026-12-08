// iso/tegelkaart.js — 81: iso als tegelkaart (standaard aan sinds 0.19 na test gebruiker; ?notk = uit; ?tk=N = max N tegels). Ontwerp: stappenplan.md § 81.
// Cache van de scène-G-buffer (kleur + normaal/diepte, zoals rtC) in tegels van 256×256 px op een vast raster in het camera-vlak. Nabewerking
// (omlijning, wolken, stijl, bewegende laag) loopt daarna gewoon over het samengestelde rtC. Klassiek script: gebruikt de globale namen uit kern/*.js
// (renderer, camera, ortho, driveCam, rtC, rtS, useMRT, SC, scAnchor, postScene, postCam, pq, post, mq, growing, G84, QS) en haakt in via H.tk:
// kern/post.js draw() (tk.draw / tk.harvest), renderMRT (tk.snap / tk.unsnap), kern/scroll.js stroken (tk.strip), kern/toetsen.js (drawSoft = alleen camera/pixelratio).
(() => {
  if (QS.has('notk') || H.GPU) return; // ?webgpu: hangt aan rtC/G-buffer van kern/post.js (WebGL) → vervalt (stappenplan Vervallen)
  const T = 256, MAX = Math.max(16, +QS.get('tk') || 160);
  const tiles = new Map(); // id (sleutel + i,j) → { rt, gen, pos } in LRU-volgorde (laatst gebruikt achteraan)
  const R = new THREE.Vector3(), Up = new THREE.Vector3(), F = new THREE.Vector3(), D = new THREE.Vector3(), keep = new THREE.Vector3();
  const S = { gen: 0, hit: 0, miss: 0, bump: 0, compose: 0, strips: 0, harvest: 0, key: '' };
  let ppx = 1, mat = null, snapped = false;
  const NOPT = () => ({ type: G84 ? THREE.UnsignedByteType : THREE.FloatType, format: G84 ? THREE.RGBAFormat : THREE.RGFormat, colorSpace: THREE.NoColorSpace, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  function newRT() {
    const c = H.mrt(T, T, 2, { type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace, depthBuffer: false });
    Object.assign(c.textures[1], NOPT()); return c;
  }
  function copyMat() { // texel-kopie kleur + G (diepte − uDz, opnieuw ingepakt); buiten de bron = leeg (zoals scroll.js scMat)
    return mat ||= new THREE.ShaderMaterial({
      uniforms: { tA: { value: null }, tB: { value: null }, uOff: { value: new THREE.Vector2() }, uDz: { value: 0 } },
      vertexShader: '#include <common>\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: H.mp(`#include <common>
        uniform sampler2D tA; uniform highp sampler2D tB; uniform vec2 uOff; uniform float uDz;
        void main() {
          ivec2 p = ivec2(gl_FragCoord.xy) + ivec2(uOff), sz = textureSize(tA, 0);
          if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, sz))) { gl_FragColor = vec4(0.0); gNrm = vec4(0.0); return; }
          gl_FragColor = texelFetch(tA, p, 0);
          highp vec2 n = gFetch(tB, p).xy; if (n.y > 0.0) n.y = max(n.y - uDz, 1e-3);
          gNrm = n.y > 0.0 ? gPack(n.x, n.y) : vec4(0.0);
        }`), // 90: main() mediump, diepte highp
      depthTest: false, depthWrite: false,
    });
  }
  function frame() { // sleutel + assen van de huidige camera; null = tegelkaart niet bruikbaar
    if (camera !== ortho || driveCam || !useMRT || !rtC || H.hideAll) return null;
    camera.updateMatrixWorld();
    R.setFromMatrixColumn(camera.matrixWorld, 0).normalize(); Up.setFromMatrixColumn(camera.matrixWorld, 1).normalize(); F.setFromMatrixColumn(camera.matrixWorld, 2).normalize().negate();
    ppx = rtS.y / ((ortho.top - ortho.bottom) / ortho.zoom);
    const q = camera.quaternion;
    return S.key = [q.x, q.y, q.z, q.w].map(v => v.toFixed(5)).join(',') + '|' + ppx.toFixed(5) + '|' + Math.round(camera.near) + '|' + Math.round(camera.far);
  }
  const corner = p => [p.dot(R) * ppx - rtS.x / 2, p.dot(Up) * ppx - rtS.y / 2]; // vlak-pixel van de linkeronderhoek van het scherm bij camera op p
  const get = (key, i, j) => { const id = key + '#' + i + ',' + j, t = tiles.get(id); if (t && t.gen === S.gen) { tiles.delete(id); tiles.set(id, t); return t; } return null; };
  function slot(key, i, j) { // tegel (nieuw of de oudste hergebruikt)
    const id = key + '#' + i + ',' + j; let t = tiles.get(id);
    if (t) tiles.delete(id);
    else if (tiles.size >= MAX) { const [old, o] = tiles.entries().next().value; tiles.delete(old); t = o; }
    else t = { rt: newRT(), gen: -1, pos: new THREE.Vector3() };
    tiles.set(id, t); return t;
  }
  function blit(to, src, offX, offY, dz) {
    const m = copyMat(), u = m.uniforms; u.tA.value = src.textures[0]; u.tB.value = src.textures[1]; u.uOff.value.set(offX, offY); u.uDz.value = dz;
    pq.material = m; renderer.setRenderTarget(to); renderer.render(postScene, postCam); pq.material = post;
  }
  // tegels (i0..i1, j0..j1) in doel 'to' zetten, alleen binnen [x,y,w,h] (doel-px); camera-anker cam (hele vlak-pixel). false = niet alles geldig → niets gedaan
  function compose(to, key, cam, x, y, w, h) {
    const [u0, v0] = corner(cam), U0 = Math.round(u0), V0 = Math.round(v0);
    const i0 = Math.floor((U0 + x) / T), i1 = Math.floor((U0 + x + w - 1) / T), j0 = Math.floor((V0 + y) / T), j1 = Math.floor((V0 + y + h - 1) / T), L = [];
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const t = get(key, i, j); if (!t) { S.miss++; return false; } L.push([i, j, t]); }
    mq('tegels');
    const vp = to.viewport.clone(), sc = to.scissor.clone(), st = to.scissorTest;
    to.scissor.set(x, y, w, h); to.scissorTest = true;
    for (const [i, j, t] of L) {
      const tx = i * T - U0, ty = j * T - V0; // tegel-linksonder in doel-px
      to.viewport.set(tx, ty, T, T);
      blit(to, t.rt, -tx, -ty, D.subVectors(cam, t.pos).dot(F));
      S.hit++;
    }
    to.viewport.copy(vp); to.scissor.copy(sc); to.scissorTest = st; renderer.setRenderTarget(null);
    return true;
  }
  H.tk = {
    // vóór een volledige scène-render (renderMRT): camera ≤ ½ px opschuiven zodat de schermhoek op een hele vlak-pixel valt
    snap() {
      snapped = false; if (!frame()) return;
      const [u0, v0] = corner(camera.position), du = Math.round(u0) - u0, dv = Math.round(v0) - v0;
      keep.copy(camera.position); camera.position.addScaledVector(R, du / ppx).addScaledVector(Up, dv / ppx); camera.updateMatrixWorld(); snapped = true;
    },
    unsnap() { if (!snapped) return; camera.position.copy(keep); camera.updateMatrixWorld(); snapped = false; },
    // draw(): true = rtC samengesteld uit tegels (geen scène-render). fullDraw zonder 'zacht' = inhoud veranderd → nieuwe generatie
    draw(fullDraw, soft) {
      if (fullDraw && !soft) { S.gen++; S.bump++; return false; }
      if (renderer.shadowMap.needsUpdate || growing.size) return false;
      const key = frame(); if (!key) return false;
      keep.copy(camera.position);
      const [u0, v0] = corner(camera.position); camera.position.addScaledVector(R, (Math.round(u0) - u0) / ppx).addScaledVector(Up, (Math.round(v0) - v0) / ppx); camera.updateMatrixWorld();
      const ok = compose(rtC, key, camera.position, 0, 0, rtS.x, rtS.y);
      if (ok) { scAnchor(); S.compose++; } // anker = samengestelde (opgeschoven) stand → scroll gaat er pixel-exact op door
      camera.position.copy(keep); camera.updateMatrixWorld();
      return ok;
    },
    // scroll.js: strook [x,y,w,h] van doel 'to' (anker scP) uit tegels; false = gewoon tekenen
    strip(to, x, y, w, h, scP) { const key = frame(); if (!key || !compose(to, key, scP, x, y, w, h)) return false; S.strips++; return true; },
    // na scène-render/scroll: volledig zichtbare tegels die nog niet geldig zijn uit rtC kopiëren (anker SC.pos)
    harvest() {
      if (!SC.ok) return; const key = frame(); if (!key) return;
      const [u0, v0] = corner(SC.pos); if (Math.abs(u0 - Math.round(u0)) > 1e-3 || Math.abs(v0 - Math.round(v0)) > 1e-3) return; // anker niet op het raster
      const U0 = Math.round(u0), V0 = Math.round(v0), W = rtC.width, Hh = rtC.height;
      let first = true;
      for (let i = Math.ceil(U0 / T); (i + 1) * T <= U0 + W; i++) for (let j = Math.ceil(V0 / T); (j + 1) * T <= V0 + Hh; j++) {
        if (get(key, i, j)) continue;
        if (first) { mq('tegels oogsten'); first = false; }
        const t = slot(key, i, j); blit(t.rt, rtC, i * T - U0, j * T - V0, 0); t.gen = S.gen; t.pos.copy(SC.pos); S.harvest++;
      }
      renderer.setRenderTarget(null);
    },
  };
  H.tkStat = () => ({ tegels: tiles.size, max: MAX, gen: S.gen, hit: S.hit, miss: S.miss, gewist: S.bump, samengesteld: S.compose, stroken: S.strips, geoogst: S.harvest });
})();
