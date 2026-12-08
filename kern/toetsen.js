// Zuid-Limburg 3D — kern/toetsen.js: toetsen (schuiven), beeldfrequentie-kap.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Toetsen: pijltjes / WASD = schuiven over de grond (t.o.v. de kijkrichting), Shift = 3× sneller ----------
// Snelheid naar zoom: ±0,9 beeldhoogte per seconde. Q/E/+/− zitten in ui.js.
const KEYS = new Set(), KMAP = { ArrowUp: 'f', w: 'f', ArrowDown: 'b', s: 'b', ArrowLeft: 'l', a: 'l', ArrowRight: 'r', d: 'r' };
let keyT = 0;
addEventListener('keydown', e => {
  if (e.target.closest?.('input,textarea,select') || e.ctrlKey || e.metaKey || e.altKey) return;
  const k = KMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (!k) return;
  e.preventDefault(); KEYS.add(k); redraw();
});
addEventListener('keyup', e => { const k = KMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key]; if (k) KEYS.delete(k); });
addEventListener('blur', () => KEYS.clear());
const kF = new THREE.Vector3(), kR = new THREE.Vector3(), kUp = new THREE.Vector3(0, 1, 0);
let kFast = false;
addEventListener('keydown', e => { kFast = e.shiftKey; }); addEventListener('keyup', e => { kFast = e.shiftKey; });
function keyPan(now) {
  const dt = Math.min(0.1, (now - (keyT || now)) / 1000); keyT = now;
  if (!KEYS.size || fly || intro || !controls.enabled) return;
  const fx = (KEYS.has('f') ? 1 : 0) - (KEYS.has('b') ? 1 : 0), rx = (KEYS.has('r') ? 1 : 0) - (KEYS.has('l') ? 1 : 0);
  if (!fx && !rx) return;
  camera.getWorldDirection(kF); kF.y = 0;
  if (kF.lengthSq() < 1e-6) kF.set(-Math.sin(controls.getAzimuthalAngle()), 0, -Math.cos(controls.getAzimuthalAngle())); // recht van boven (plat)
  kF.normalize(); kR.crossVectors(kF, kUp);
  const half = camera === ortho ? isoHalf() : camera.position.distanceTo(controls.target) * Math.tan(camera.fov * Math.PI / 360);
  const sp = 1.8 * half * (kFast ? 3 : 1) * dt / Math.hypot(fx, rx);
  const d = kF.multiplyScalar(fx * sp).addScaledVector(kR, rx * sp);
  controls.target.add(d); camera.position.add(d);
  controls.autoRotate = false;
}
// perf 85 (?nocap = uit): 120 Hz-scherm (gemeten uit rAF-afstand ≥ ±95 Hz) tijdens bewegen/groeien/intro max ±60 beelden/s; Retina iso PR 1,25 i.p.v. 1,5
const CAP = !QS.has('nocap'); let rafDt = 16.7, rafLast = 0, capLast = 0;
let drawSoft = false; // 81: full = 1 = 'zacht' hele beeld (alleen stilstand-overgang/pixelratio, inhoud gelijk) → iso/tegelkaart.js mag uit tegels samenstellen
const DRAWS = { full: 0, part: 0, post: 0 }; H.draws = () => DRAWS; // B0: tellers (scène-render heel/deel, alleen posts) → beelden/s bij stilstand
function loop(now) {
  requestAnimationFrame(loop);
  if (CAP) {
    const d = now - rafLast; rafLast = now; if (d > 2 && d < 40) rafDt += (d - rafDt) * 0.05;
    if (rafDt < 10.5 && (moveNow || growing.size || intro) && now - capLast < 15) return;
    capLast = now;
  }
  if (M.on) { M.raf++; M.tick0 = performance.now(); meterShow(now); if (M.stress) dirty = full = true; }
  const dt = Math.min(100, now - (lastT || now)); lastT = now;
  if (night !== nightGoal) { // licht rustig laten overgaan (±2 s)
    night += Math.sign(nightGoal - night) * Math.min(Math.abs(nightGoal - night), dt / 2000);
    applyNight(); dirty = full = true;
  }
  if (fly) {
    const t = Math.min(1, (now - fly.t0) / fly.ms), e = ease(t);
    controls.target.lerpVectors(fly.a, fly.b, e);
    const s = new THREE.Spherical(fly.sa.radius + (fly.sb.radius - fly.sa.radius) * e, fly.sa.phi + (fly.sb.phi - fly.sa.phi) * e, fly.sa.theta + (fly.sb.theta - fly.sa.theta) * e);
    // boog: halverwege iets hoger als het ver is
    const far = fly.arc ? fly.a.distanceTo(fly.b) : 0; s.radius += Math.sin(Math.PI * e) * Math.min(far * 0.5, 2500);
    if (camera === ortho) { // iso: zoom i.p.v. afstand (zelfde boog: halverwege verder uit)
      const h = fly.ha + (fly.hb - fly.ha) * e + Math.sin(Math.PI * e) * Math.min(far * 0.5, 2500) * TAN21;
      ortho.zoom = ISO_H0 / h; ortho.updateProjectionMatrix(); s.radius = isoD(h);
    }
    camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(s));
    camera.lookAt(controls.target);
    if (t >= 1) fly = null;
    dirty = true;
  }
  if (intro && area) { introStep(now); dirty = full = true; }
  for (const f of frameFns) if (f(now, dt)) { dirty = full = true; why('addFrame'); } // iso/drive.js e.d.: elk scherm-beeld
  keyPan(now); glideStep(now);
  const ctl = controls.update();
  // OrbitControls meldt bij ortho (iso) élke update als veranderd (zoomChanged) → zelf vergelijken, anders tekent iso eindeloos en is nooit 'stil'
  const moved = ctl && (camera.position.distanceToSquared(lastCP) > 1e-8 || controls.target.distanceToSquared(lastCT) > 1e-8 || camera.zoom !== lastZ);
  lastCP.copy(camera.position); lastCT.copy(controls.target); lastZ = camera.zoom;
  if (moved) dirty = true;
  if ((moved && !controls.autoRotate && !driveCam) || fly || intro) moveT = now; // rijden telt niet als 'bewegen' (anders bevriest de schaduw onderweg) // slepen/zoomen/vliegen (rustig ronddraaien telt niet)
  const moving = now - moveT < 250;
  if (moving !== moveNow) { moveNow = moving; dirty = true; if (!full) full = 1; if (!moving) { lastLod = 0; emit('still'); } } // stilstand: scherp + detail/tegels/grond bijwerken
  // iso: canvas blijft op max 1,5 (omlijning + nabewerking zijn per pixel); kleiner tekenen tijdens bewegen gebeurt in draw() → geen canvas-herallocatie
  const prW = zuinigNow() ? 1 : isoCam() ? Math.min(PR, CAP && devicePixelRatio >= 2 ? 1.25 : 1.5) : moving ? PR_MOVE : PR; // Zuinig: altijd 1 (scherp scherm = tot 4× minder pixels)
  // traag? tijdens slepen/zoomen (niet de intro) beelden per seconde tellen; 4 s gemiddeld < 20/s → één keer 'slow' (ui.js stelt Zuinig voor)
  if (moving && moveNow && !intro && !zuinigNow() && !slowSaid && !document.hidden) { slowT += dt; slowN++; if (slowT > 4000) { if (slowN * 1000 / slowT < 20) { slowSaid = true; emit('slow', Math.round(slowN * 1000 / slowT)); } slowT = slowN = 0; } }
  if (renderer.getPixelRatio() !== prW) { renderer.setPixelRatio(prW); dirty = true; if (!full) full = 1; }
  if (!area) return;
  // doel volgt het terrein (anders draai je om een punt in de lucht of onder de grond)
  if (!fly && !driveCam) {
    const [x, y] = toRD(controls.target), gh = heightAt(x, y), d = gh - controls.target.y;
    if (Math.abs(d) > 0.3) { controls.target.y += d * 0.25; camera.position.y += d * 0.25; dirty = true; }
  }
  updateTextures(now);
  loadTick(now);
  if (growing.size) { // panden groeien: elk scherm-beeld tekenen (vloeiender dan de 20/s-tik); klaar → schaduw aan
    const t = nowS(); GU.uGT.value = t; GU.uGOn.value = 1; dirty = full = true;
    for (const c of growing) if (t >= c.growEnd) growDone(c);
  } else if (GU.uGOn.value && !growWaitN) { GU.uGOn.value = 0; dirty = full = true; }
  if (grownQ.length) runGrownQ();
  { const e = GU.uEra.value; if (e.z !== eraGoal) { const st = Math.min(0.05, (now - (eraT || now)) / 1000) / ERA_T; e.z = eraGoal ? Math.min(1, e.z + st) : Math.max(0, e.z - st); dirty = full = true; if (e.z === eraGoal) shadowDirty = true; } eraT = now; }
  if (treeFadeEnd) { const t = nowS(); TREE_U.uTT.value = Math.min(t, treeFadeEnd); dirty = full = true; if (t >= treeFadeEnd) treeFadeEnd = 0; }
  if (selMesh) { // knipperen: 3 s, daarna rustig
    const t = (now - pulseT0) / 1000;
    const o = t < 3 ? 0.15 + 0.4 * (0.5 + 0.5 * Math.sin(t * 7)) : 0.3;
    if (Math.abs(o - MAT.sel.opacity) > 0.005) { MAT.sel.opacity = o; dirty = full = true; }
  }
  if (anims.size && !document.hidden && awake && now - inputT < IDLE_MS && now - animT >= animMs() - 4) { // −4: rAF-jitter, anders valt 50 ms soms op 67 // na 2 min zonder invoer: wolken/ballon/verkeer pauzeren
    const adt = Math.min(200, now - (animT || now)); animT = now;
    const amb = ambientOff(now);
    for (const f of anims) {
      if (amb && AMBIENT.has(f.src)) continue;
      const r = f(now, adt);
      if (r === false) anims.delete(f); else if (r === 'post') postDirty = true; else if (r !== 'none') { dirty = full = true; why('anim ' + (f.src || f.name || '?')); if (M.on) M.af[f.src || f.name || '?'] = (M.af[f.src || f.name || '?'] || 0) + 1; }
    }
  }
  if (SP) { // 1b: schaduwkaart in delen; bewegen = afbreken (bij de volgende stilstand opnieuw)
    if (moving || !sun.castShadow || driveCam) { SP = null; shadowDirty = true; }
    else if (shStep()) {
      const old = sun.shadow; sun.shadow = SP.sh; shSpare = old;
      if (SH_XF && old.map) { U.tShOld.value = old.map.depthTexture || old.map.texture; U.uShOP.value = U.uPerM.value; U.uShOD.value = U.uDR.value; U.uShO.value = 0; shXfT = now; } // kruisvervagen: oude kaart blijft tot de volgende ronde in shSpare staan
      U.uPerM.value = SP.perM; U.uDR.value = SP.dr; SP = null;
      // omrekening nieuw → oud kader + infaden nieuw gebied meteen (vóór dit beeld), niet pas in het shFadeGo-blok ná draw: anders las het eerste beeld
      // de oude kaart met de omrekening van de vorige ronde (= verschoven schaduw op volle sterkte → flits na elke stop, 0.9.2-test2)
      U.uShX.value.copy(old.matrix).multiply(shInv.copy(sun.shadow.matrix).invert()); U.uShT.value = shCovers(old.matrix) ? 1 : 0;
      shFadeOld = old.matrix.clone(); shFadeGo = true; dirty = full = true;
    }
  }
  if (!dirty) {
    if (postDirty && isoCam() && (rtC || H.GPU)) { // verzoek B: onder WebGPU geen rtC; runPosts stuurt door naar gpuDraw(false)
      postDirty = false; DRAWS.post++; mBegin(false); runPosts(); mEnd(false); } // ±1 schermvullende pass per stap i.p.v. 2 scène-renders
    return;
  }
  const fullDraw = full; drawSoft = full === 1; dirty = false; postDirty = false; full = false; DRAWS[fullDraw ? 'full' : 'part']++;
  const dist = camera.position.distanceTo(controls.target);
  if (camera === ortho) { // camera ver genoeg achter het doel dat de onderrand + panden binnen near vallen
    const h = isoHalf(), D = isoD(h);
    if (Math.abs(dist - D) > 1) camera.position.sub(controls.target).setLength(D).add(controls.target);
    camera.near = Math.max(1, D - 2.5 * h - 800); camera.far = D + 6 * h + 8000; camera.updateProjectionMatrix();
    U.uEye.value.copy(camera.position).sub(controls.target).setLength(h / TAN21).add(controls.target);
  } else if (camera === driveCam) {
    U.uEye.value.copy(camera.position);
  } else {
    camera.near = Math.max(1, Math.min(40, dist / 150)); camera.updateProjectionMatrix();
    U.uEye.value.copy(camera.position);
  }
  // zon + schaduwkader rond het doel, grootte naar zoom
  isoSun();
  const S = shadowExt();
  // A2: iso op stand 700/2200 = gebakken zonschaduw (schaduwkaart niet bijwerken); dichterbij scherpe live schaduw. Contactschaduw in iso altijd (zodra gebakken)
  const bk = bakedFor(isoHalf()); // ?nobaked = A/B live schaduw; // rijden: altijd scherpe live schaduw
  if (bk !== U.uBaked.value) { U.uBaked.value = bk; if (!bk) shadowDirty = true; }
  if (H.GPU) sun.shadow.intensity = bk ? 0 : 1; // ?webgpu: three-schaduw (PCF) zit in elk node-materiaal; gebakken → uit via intensity (uniform, geen hercompileren zoals castShadow)
  U.uBkAO.value = iso && U.uBk.value && fxOn.ao && !zuinigNow() ? 1 : 0; // Zuinig: geen contactschaduw (±6,5 ms GPU per beeld)
  // rijden: kader ligt vóór de auto; schaduwkaart (= hele stad nog eens tekenen) pas opnieuw als het zichtbare stuk (auto + DRV_SH m vooruit) er bijna uit valt
  // → rechtdoor rijden ±1× per 250–300 m, bocht van ±90° = 1×. Iso: per 20 m van het doel (zoals altijd)
  let key = Math.round(controls.target.x / 20) + ',' + Math.round(controls.target.z / 20) + ',' + Math.round(S / 50);
  if (!driveCam && camera === ortho && shadowKey && !QS.has('shclose') && isoHalf() < ISO_LEVELS[1] - 1) { // dichtste stand: kaart van de stand ervoor houden zolang het beeld binnen dat kader valt
    const fr = sun.shadow.camera.right, vr = Math.max(isoHalf() * ortho.right / ISO_H0, isoHalf() * 2.2);
    if (fr <= S * 1.05 && Math.hypot(controls.target.x - shC.x, controls.target.z - shC.z) + vr < fr - 20) key = shadowKey;
  }
  if (driveCam) {
    camera.getWorldDirection(shFw); shFw.y = 0; if (shFw.lengthSq() < 1e-6) shFw.set(0, 0, -1); shFw.normalize();
    const p = camera.position, r = S - 20, ax = p.x + shFw.x * DRV_SH - shC.x, az = p.z + shFw.z * DRV_SH - shC.z, bx = p.x - shC.x, bz = p.z - shC.z;
    const ok = ax * ax + az * az < r * r && bx * bx + bz * bz < (r - 30) * (r - 30);
    key = 'drv' + Math.round(S / 50); // zelfde sleutel = niet bijwerken; net ingestapt of kader te klein → andere sleutel
    if (!ok) shadowDirty = true;
  }
  if (!moving && !bk && (shadowDirty || key !== shadowKey)) { // tijdens bewegen blijft de schaduwkaart staan
    shadowDirty = false; shadowKey = key;
    // 1b: gespreid (zie shStep): de nieuwe kaart komt in delen in een tweede schaduw-object; de vorige blijft zichtbaar tot hij klaar is
    const spread = SHSPREAD && shHad && sun.castShadow && sun.visible && !driveCam && !!sun.shadow.map, live = sun.shadow;
    U.uShO.value = 1; // shSpare (= kaart van het kruisvervagen) wordt zo overschreven
    if (spread) { if (!shSpare) { shSpare = live.clone(); shSpare.blurSamples = live.blurSamples; } sun.shadow = shSpare; }
    else { SP = null; renderer.shadowMap.needsUpdate = true;
      shFadeOld = shHad ? sun.shadow.matrix.clone() : null; shFadeGo = true; } // matrix van de vorige kaart (verse kaart overschrijft hem in draw)
    const dx = controls.target.x - shLast.x, dz = controls.target.z - shLast.z; // schuifrichting sinds vorige stilstand (klein = vorige houden)
    if (shKeep && dx * dx + dz * dz > 400) shDir.set(dx, 0, dz).normalize();
    shKeep = true; shLast.copy(controls.target);
    if (driveCam) { shC.copy(camera.position).addScaledVector(shFw, S - 100); shC.y = controls.target.y; } // auto ±100 m van de achterrand, rest vooruit
    else shC.copy(controls.target).addScaledVector(shDir, S * SH_AHEAD);
    sun.target.position.copy(shC);
    // dieptebereik krap om het kader: bias in meters i.p.v. vast 0,0004 × 5900 m (= 2,4 m → schaduw 'zweefde' los naast het pand)
    const R = S * 1.5 + 600, tx = 2 * S / sun.shadow.mapSize.x;
    sun.position.copy(shC).add(SUN_DIR.clone().normalize().multiplyScalar(R + 100));
    { const sc = sun.shadow.camera; sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.near = 100; sc.far = 2 * R + 100; sc.updateProjectionMatrix(); }
    sun.shadow.bias = -(0.12 + tx * 0.5) / (2 * R); sun.shadow.normalBias = Math.min(1.5, 0.15 + tx * 0.4);
    if (spread) { // werpers meteen rond het nieuwe kader (anders 400 ms later nóg een kaart), daarna stap voor stap tekenen
      SP = { sh: shSpare, perM: 1 / (2 * S), dr: 2 * R, groups: null, lights: null, i: 0 }; sun.shadow = live;
      updateDetail(); lastLod = now; shadowDirty = false;
    } else { U.uPerM.value = 1 / (2 * S); U.uDR.value = 2 * R; }
  } else if (moving) dirty = true; // blijven tekenen tot stilstand, dan één keer met verse schaduw
  if (iso) { scene.fog.near = 1e7; scene.fog.far = 2e7; }
  else { scene.fog.near = Math.max(4000, dist * 2.5); scene.fog.far = scene.fog.near + 12000; }
  mBegin(true);
  draw(fullDraw);
  if (shFadeGo) { // schaduwkaart is net ververst: nieuw gebied (buiten vorig kader) ±0,7 s laten opkomen, zoals de panden groeien
    shFadeGo = false; shHad = true;
    if (shFadeOld) U.uShX.value.copy(shFadeOld).multiply(shInv.copy(sun.shadow.matrix).invert()); else U.uShX.value.makeTranslation(9, 9, 0);
    U.uShT.value = shFadeOld && shCovers(shFadeOld) ? 1 : 0; shFadeT = now;
  }
  if (U.uShT.value < 1) { U.uShT.value = Math.min(1, (now - shFadeT) / 700); full = dirty = true; }
  if (U.uShO.value < 1) { const t = Math.min(1, (now - shXfT) / SH_XF_MS); U.uShO.value = t < 1 ? t * t * (3 - 2 * t) : 1; full = dirty = true; }
  saveView();
  emit('frame');
  mEnd(true);
}
