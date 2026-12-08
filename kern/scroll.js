// Zuid-Limburg 3D — kern/scroll.js: scrollend tekenen bij iso-pannen.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- perf-08 stap 1: scrollend tekenen bij iso-pannen ----------
// Ortho + zelfde draaiing/zoom: pannen = het beeld schuift. Vorig beeld (MRT: kleur + normaal/diepte) op hele pixels verschoven kopiëren
// en alleen de nieuw onthulde strook/stroken tekenen; setViewOffset → culling werkt ook op de strook (minder hoekpunten).
// Diepte (G) = afstand tot de camera → bij kopiëren corrigeren met de verschuiving langs de kijkrichting.
// Volledig tekenen bij alles wat via redraw() loopt (laden, groeien, licht, schaduwkaart vers …) en bij stilstand. ?noscroll = uit.
const SC = { ok: false, pos: new THREE.Vector3(), q: new THREE.Quaternion(), m: new THREE.Matrix4(), zoom: 0, w: 0, h: 0, near: 0, far: 0 };
let rtC2 = null, scMat = null, scam = null;
const scR = new THREE.Vector3(), scU = new THREE.Vector3(), scF = new THREE.Vector3(), scD = new THREE.Vector3(), scP = new THREE.Vector3();
function scAnchor() {
  SC.ok = camera === ortho && !QS.has('noscroll'); if (!SC.ok) return;
  camera.updateMatrixWorld();
  SC.pos.copy(camera.position); SC.q.copy(camera.quaternion); SC.m.copy(camera.matrixWorld);
  SC.zoom = camera.zoom; SC.w = rtC.width; SC.h = rtC.height; SC.near = camera.near; SC.far = camera.far;
}
function scrollDraw() { // true = rtC bijgewerkt door schuiven + stroken; false = volledig tekenen
  if (!SC.ok || camera !== ortho || renderer.shadowMap.needsUpdate) return false;
  if (camera.zoom !== SC.zoom || rtC.width !== SC.w || rtC.height !== SC.h || camera.near !== SC.near || camera.far !== SC.far || camera.quaternion.angleTo(SC.q) > 1e-7) return false;
  const W = SC.w, Hh = SC.h, ppx = Hh / ((ortho.top - ortho.bottom) / ortho.zoom);
  scR.setFromMatrixColumn(SC.m, 0).normalize(); scU.setFromMatrixColumn(SC.m, 1).normalize(); scF.setFromMatrixColumn(SC.m, 2).normalize().negate();
  scD.subVectors(camera.position, SC.pos);
  const px = scD.dot(scR) * ppx, py = scD.dot(scU) * ppx, sx = Math.round(px), sy = Math.round(py);
  if (Math.abs(sx) > W / 3 || Math.abs(sy) > Hh / 3) return false; // grote sprong: volledig is even duur
  // nieuw anker = echte camera min de restverschuiving (< ½ px) → stroken vallen exact op het pixelraster van de kopie
  scP.copy(camera.position).addScaledVector(scR, -(px - sx) / ppx).addScaledVector(scU, -(py - sy) / ppx);
  const dz = scD.subVectors(scP, SC.pos).dot(scF);
  mq('scroll');
  if (!scMat) scMat = new THREE.ShaderMaterial({
    uniforms: { tA: { value: null }, tB: { value: null }, uOff: { value: new THREE.Vector2() }, uDz: { value: 0 } },
    vertexShader: '#include <common>\nvoid main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: H.mp(`#include <common>
        uniform sampler2D tA; uniform highp sampler2D tB; uniform vec2 uOff; uniform float uDz;
        void main() {
          ivec2 p = ivec2(gl_FragCoord.xy) + ivec2(uOff), sz = textureSize(tA, 0);
          if (any(lessThan(p, ivec2(0))) || any(greaterThanEqual(p, sz))) { gl_FragColor = vec4(0.0); gNrm = vec4(0.0); return; }
          gl_FragColor = texelFetch(tA, p, 0);
          highp vec2 n = gFetch(tB, p).xy; if (n.y > 0.0) n.y = max(n.y - uDz, 1e-3);
          gNrm = n.y > 0.0 ? gPack(n.x, n.y) : vec4(0.0); // 84: opnieuw inpakken (leeg blijft 0)
        }`), // 90: main() mediump, diepte highp
    depthTest: false, depthWrite: false,
  });
  if (!rtC2) rtC2 = makeTargets().c;
  if (rtC2.width !== W || rtC2.height !== Hh) rtC2.setSize(W, Hh);
  const u = scMat.uniforms; u.tA.value = rtC.textures[0]; u.tB.value = rtC.textures[1]; u.uOff.value.set(sx, sy); u.uDz.value = dz;
  pq.material = scMat; renderer.setRenderTarget(rtC2); renderer.render(postScene, postCam); pq.material = post;
  // onthulde stroken (GL-coördinaten, y omhoog): camera naar rechts (sx > 0) → rechts nieuw; omhoog (sy > 0) → boven nieuw
  const strips = [];
  if (sx) strips.push(sx > 0 ? [W - sx, 0, sx, Hh] : [0, 0, -sx, Hh]);
  if (sy) strips.push(sy > 0 ? [0, Hh - sy, W, sy] : [0, 0, W, -sy]);
  if (strips.length) {
    if (!scam) scam = ortho.clone();
    scam.copy(camera); scam.position.copy(scP); scam.updateMatrixWorld();
    const bg = scene.background; scene.background = null;
    renderer.getClearColor(clr); const ca = renderer.getClearAlpha(); renderer.setClearColor(0x000000, 0);
    for (const [x, y, w, h] of strips) {
      scam.setViewOffset(W, Hh, x, Hh - y - h, w, h);
      rtC2.viewport.set(x, y, w, h); rtC2.scissor.set(x, y, w, h); rtC2.scissorTest = true;
      if (!H.tk?.strip(rtC2, x, y, w, h, scP)) { renderer.setRenderTarget(rtC2); preRender(scam, 'scroll'); } // kern/post.js: met diepte-prepass (?nopre)
    }
    scam.clearViewOffset();
    rtC2.viewport.set(0, 0, W, Hh); rtC2.scissor.set(0, 0, W, Hh); rtC2.scissorTest = false;
    renderer.setClearColor(clr, ca); scene.background = bg;
  }
  renderer.setRenderTarget(null);
  const t = rtC; rtC = rtC2; rtC2 = t;
  RTS.f = { c: rtC, n: rtN = { texture: rtC.textures[1], setSize() {} } };
  post.uniforms.tC.value = rtC.textures[0]; post.uniforms.tN.value = rtN.texture;
  SC.pos.copy(scP);
  return true;
}
// nabewerking los: ook zonder nieuwe scène-render (rtC/rtN hergebruiken) als alleen een post-animatie (wolken) verandert
let dynScene = null;
function runPosts(out = null) { // out = eindresultaat in een doel i.p.v. op het scherm (zoomDraw)
  if (H.GPU) { gpuDraw(false); return; } // WebGPU: alleen de nabewerking opnieuw (scène-pass overgeslagen, kern/post.js gpuPipe); scroll-hergebruik vervallen
  const fresh = postFresh; postFresh = false; // true = net een scène-render/scroll (draw); false = losse tik (wolken e.d.) → gecachte stappen + gloed hergebruiken
  // bewegende laag (laag 1): klein, dus goedkoop; alleen als er iets zichtbaar is
  let dynOn = false; for (const o of dyn) if (o.visible) { dynOn = true; break; }
  if (dynOn) {
    mq('bewegend');
    if (!rtD) {
      ({ c: rtD, n: rtDN } = makeTargets());
    }
    if (rtD.width !== dbs.x || rtD.height !== dbs.y) { rtD.setSize(dbs.x, dbs.y); rtDN.setSize(dbs.x, dbs.y); }
    const bg = scene.background, sm = renderer.shadowMap.needsUpdate; renderer.shadowMap.needsUpdate = false;
    renderer.getClearColor(clr); const ca = renderer.getClearAlpha();
    scene.background = null; renderer.setClearColor(0x000000, 0); camera.layers.set(1);
    // 97: eigen scène met alleen de bewegende objecten + dezelfde lichten/mist (zelfde shaders), i.p.v. de hele scène doorlopen
    // (matrixWorld bijwerken + elk object op laag testen, ±20/s). Objecten houden hun echte ouder (zoals shScene in kern/lus.js); van de scène gehaald = niet tekenen.
    const ds = (dynScene ||= new THREE.Scene());
    { const ch = dynLights.slice(); for (const o of dyn) if (o.parent === scene) ch.push(o); ds.children = ch; ds.fog = scene.fog; ds.environment = scene.environment; }
    try {
      renderer.setRenderTarget(rtD); renderer.render(ds, camera);
      if (!useMRT) { ds.overrideMaterial = NRM; renderer.setRenderTarget(rtDN); renderer.render(ds, camera); ds.overrideMaterial = null; }
    } finally { ds.children = []; }
    camera.layers.set(0); renderer.setClearColor(clr, ca); scene.background = bg; renderer.shadowMap.needsUpdate = sm;
    renderer.setRenderTarget(null);
    post.uniforms.tD.value = useMRT ? rtD.textures[0] : rtD.texture; post.uniforms.tDN.value = rtDN.texture;
  }
  post.uniforms.uDyn.value = dynOn ? 1 : 0;
  // lijndikte/-sterkte naar zoom (pixels per meter): ver uit dun en zachter (kleine panden verdrinken anders in inkt), middenin 2 px, dichtbij weer fijn
  const ppm = dbs.y / (2 * isoHalf());
  // uW altijd 1: symmetrisch bemonsterd → lijn ±2 px; uW 2 gaf ±4 px (te dik bij startzoom)
  post.uniforms.uRes.value.copy(rtS); const dk = inkW > 1 && (driveCam || ppm >= 4) ? 1 : 0; post.uniforms.uW.value = dk ? 2 : 1; post.uniforms.uDk.value = dk; // Dikke lijnen alleen dichtbij (dichtste stand / rijden), dan zwart en vol (gebruiker 0.9.2-test5: ver weg te zwaar) // uRes = maat van rtN (kleiner tijdens bewegen)
  post.uniforms.uK.value = driveCam ? 0.75 : 0.85 * Math.min(1, 0.4 + ppm * 0.3); post.uniforms.uPd.value = driveCam ? 1 : 0; post.uniforms.uPost.value = iso ? 1 : 0; post.uniforms.uFog.value.set(driveCam ? DRV_FAR * 0.45 : 0, driveCam ? DRV_FAR * 0.95 : 0);
  if (driveCam) { const pu = post.uniforms, tf = Math.tan(camera.fov * Math.PI / 360); pu.uCamR.value.setFromMatrix4(camera.matrixWorld); pu.uTanF.value.set(tf * camera.aspect, tf); pu.uSkyT.value = performance.now() / 1000; } // lucht bij rijden (SKY_DOME)
  let on = posts.filter(p => p.enabled !== false && (!driveCam || p.drive)); for (const p of on) p.before?.(); // rijden: wolken/tilt/papier gaan uit van de iso-camera
  if (GLOW4) { if (U.uFilm.value > 0.5) { if (fresh || !glowHave) makeGlow(); } else glowHave = false; } // 92
  // 82: stappen die niet van de tijd afhangen ({ still: true } bij H.addPost) → resultaat gecachet (rtK); bij een tik met alleen postDirty alleen de rest opnieuw.
  // { timed: true } = tijdsafhankelijk (wolken), mag achter de still-stappen (tilt) komen: wolkschaduw is zacht + vermenigvuldigend, dus gelijkwaardig vóór/ná tilt.
  // Stap zonder vlag (bv. iso/laden.js) = onbekend → volgorde blijft, alleen de omlijning (en still-stappen direct erachter) wordt gecachet. Bewegende laag (dynOn) → geen cache.
  if (SPLIT && !on.some(p => !p.still && !p.timed)) on = [...on.filter(p => p.still), ...on.filter(p => p.timed)];
  const steps = [post, ...on.map(p => p.material)];
  let k = 0; if (SPLIT && !dynOn) { k = 1; for (const p of on) { if (!p.still) break; k++; } if (k >= steps.length) k = steps.length - 1; }
  if (steps.length > 1) {
    if (!rtA) { rtA = new THREE.WebGLRenderTarget(4, 4, Object.assign({ depthBuffer: false }, COL)); rtB = rtA.clone(); }
    if (rtA.width !== dbs.x || rtA.height !== dbs.y) { rtA.setSize(dbs.x, dbs.y); rtB.setSize(dbs.x, dbs.y); }
    if (k) { if (!rtK) rtK = rtA.clone(); if (rtK.width !== dbs.x || rtK.height !== dbs.y) rtK.setSize(dbs.x, dbs.y); }
  }
  const run = (i, to, from) => {
    const m = steps[i]; mq(i ? 'post ' + (m.name || i) : 'omlijning');
    if (i) { const u = m.uniforms; if (u.tIn) u.tIn.value = from.texture; if (u.tN) u.tN.value = rtN.texture; if (u.tDN) { u.tDN.value = dynOn ? rtDN.texture : null; u.uDyn.value = dynOn ? 1 : 0; } if (u.uFog) u.uFog.value.copy(post.uniforms.uFog.value); if (u.uRes) u.uRes.value.copy(dbs); if (u.uTime) u.uTime.value = performance.now() / 1000; if (u.uHalf) u.uHalf.value = isoHalf(); if (u.uMove) u.uMove.value = moveNow ? 1 : 0; }
    pq.material = m; renderer.setRenderTarget(to); renderer.render(postScene, postCam);
  };
  let src = null, dst = rtA;
  if (k) {
    const key = on.map(p => p.material.id).join() + [k, dbs.x, dbs.y, moveNow, driveCam, isoHalf()].join('|');
    if (fresh || key !== kKey) { let s = null, d = rtA; for (let i = 0; i < k; i++) { const to = i === k - 1 ? rtK : d; run(i, to, s); s = to; d = d === rtA ? rtB : rtA; } kKey = key; }
    src = rtK;
  }
  for (let i = k; i < steps.length; i++) { run(i, i === steps.length - 1 ? out : dst, src); src = dst; dst = dst === rtA ? rtB : rtA; }
  pq.material = post; renderer.setRenderTarget(null);
}
