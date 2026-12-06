// Zuid-Limburg 3D — kern/camera.js: camera, eerste beeld, modussen, rijden-camera.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Camera ----------
let fly = null;
// uitglijden na schuiven: snelheid van het doel over de laatste ±120 ms, daarna op tijd (niet per beeld) uitdempen → gelijk bij weinig beelden/s
function glideStep(now) {
  if (dragOn && !controls.enableDamping) { panS.push([now, controls.target.x, controls.target.z]); while (panS.length > 2 && now - panS[0][0] > 150) panS.shift(); }
  if (!glide) return;
  if (fly || intro || dragOn) { glide = null; return; }
  const dt = Math.min(64, now - glide.t); glide.t = now;
  const dx = glide.vx * dt, dz = glide.vz * dt;
  controls.target.x += dx; controls.target.z += dz; camera.position.x += dx; camera.position.z += dz;
  const k = Math.exp(-dt / GLIDE_TAU); glide.vx *= k; glide.vz *= k;
  if (Math.hypot(glide.vx, glide.vz) * 1000 < glide.stop) glide = null;
}
function glideStart(now) {
  const a = panS[0], b = panS[panS.length - 1]; panS.length = 0;
  if (!a || b === a || now - b[0] > 80 || b[0] - a[0] < 16) return; // stilgehouden vóór loslaten = geen uitglijden
  const span = b[0] - a[0], px = (camera === ortho ? 2 * isoHalf() : camera.position.distanceTo(controls.target)) / innerHeight; // m per pixel (ongeveer)
  let vx = (b[1] - a[1]) / span, vz = (b[2] - a[2]) / span; const v = Math.hypot(vx, vz), max = px * 4; // max ±4 px/ms
  if (v * 1000 < px * 60) return; // te traag (< 60 px/s)
  if (v > max) { vx *= max / v; vz *= max / v; }
  glide = { vx, vz, t: now, stop: px * 8 };
}
// iso: dist = afstand bij de gewone lens (→ zichtbare halve hoogte), of `half` direct; kijkhoek vast, richting op een kwartslag
H.flyTo = (x, y, { dist = 320, polar, azim, ms = 1100, half, arc = true, zfx = false } = {}) => { // arc false = zonder boog (zoomstap)
  const t1 = toWorld(x, y), off = camera.position.clone().sub(controls.target);
  const sph = new THREE.Spherical().setFromVector3(off);
  sph.radius = dist; if (polar !== undefined) sph.phi = polar; if (azim !== undefined) sph.theta = azim;
  sph.phi = Math.min(sph.phi, controls.maxPolarAngle);
  if (camera === ortho) { sph.phi = ISO_POLAR; sph.theta = snapAz(sph.theta); }
  fly = { t0: performance.now(), ms, a: controls.target.clone(), b: t1, sa: new THREE.Spherical().setFromVector3(off), sb: sph };
  if (camera === ortho) { fly.ha = isoHalf(); fly.hb = snapHalf(half ?? dist * TAN21); }
  fly.arc = arc; fly.zfxWant = zfx && !arc && camera === ortho;
  // kortste draairichting
  let d = fly.sb.theta - fly.sa.theta; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; fly.sb.theta = fly.sa.theta + d;
  fly.zfx = fly.zfxWant && Math.abs(d) < 1e-6 && Math.abs(fly.sb.phi - fly.sa.phi) < 1e-6; // 1a: zoomstap zonder draaien = beeld schalen (zoomDraw)
  redraw();
};
// ---------- Eerste beeld (design/11_laden.html "Eerste beeld" 1+2): hoog boven een wolkendek, recht van boven; daalt (halve hoogte ×7 → 1)
// én kantelt naar iso terwijl de wolken openbreken. Wacht (wolken dicht) tot de vakken van het landingsbeeld terrein én panden hebben (max INTRO.hold).
// Klikken/scrollen/toets = meteen landen. Alleen iso; ?nointro = overslaan. Wolkendek zelf: iso/laden.js (H.introCover()).
const INTRO = { dur: 3000, k: 7, polar0: 0.03, hold: 12000 };
let intro = null;
const easeOut3 = t => 1 - (1 - t) ** 3;
function introPose(t, cam = camera) { // t 0 = boven de wolken … 1 = geland
  const h = intro.h * INTRO.k ** (1 - easeOut3(t)), phi = INTRO.polar0 + (ISO_POLAR - INTRO.polar0) * ease(t);
  cam.zoom = ISO_H0 / h; cam.updateProjectionMatrix();
  cam.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(isoD(h), phi, intro.az)));
  cam.up.set(0, 1, 0); cam.lookAt(controls.target); cam.updateMatrixWorld();
}
function startIntro() {
  if (camera !== ortho || QS.has('nointro') || intro) return;
  const h = fly?.hb ?? snapHalf(isoHalf()), az = snapAz(fly?.sb.theta ?? controls.getAzimuthalAngle());
  if (fly) controls.target.copy(fly.b); // bewaarde plek (applyMode zette een vlucht van 1 ms klaar)
  fly = null;
  intro = { t0: performance.now(), go: 0, h, az };
  controls.enabled = false; controls.minPolarAngle = 0; controls.minZoom = ISO_H0 / (intro.h * INTRO.k * 1.05);
  document.body.classList.add('intro'); if (SETTLE) document.body.classList.add('settle');
  introPose(0);
  const skip = () => { if (intro) { intro.go = performance.now() - INTRO.dur; growFloor = 0; } };
  for (const ev of ['pointerdown', 'wheel', 'keydown', 'touchstart']) addEventListener(ev, skip, { once: true, passive: true });
  redraw();
}
function introStep(now) {
  if (!intro.go) { // wachten tot het landingsbeeld terrein én panden heeft (s 3 = gebouwd)
    let ready = true;
    const ac = aheadO ||= ortho.clone(); ac.copy(ortho); introPose(1, ac); const inV = lsVisFn(ac);
    for (const e of LS.values()) if ((e.s < 3 || (e.c?.growWait && !e.c.growDefer && !H.isBaked?.(e.c))) && inV(e)) { ready = false; break; } // ook: schaduw gebakken
    if (SETTLE && window.H3D_WAIT && window.H3D_WAIT.size) ready = false; // grote data (bgt → grond) nog onderweg: inlezen hapert → onder de wolken laten gebeuren
    if (!ready && now - intro.t0 < INTRO.hold) { introPose(0); return; }
    intro.go = now; growFloor = nowS() + INTRO.dur / 1000 * 0.1; // panden groeien terwijl de wolken opengaan (klaar ±2,5 s, wolken weg 2,85 s)
    for (const c of H.chunks.values()) if (c.growDefer) H.startGrow(c);
  }
  const t = Math.min(1, (now - intro.go) / INTRO.dur);
  introPose(t);
  if (t >= 1) {
    intro = null; growFloor = 0;
    controls.minPolarAngle = controls.maxPolarAngle = ISO_POLAR; controls.minZoom = ISO_H0 / ISO_LEVELS[ISO_LEVELS.length - 1];
    controls.enabled = true; document.body.classList.remove('intro');
    emit('intro-end');
    if (SETTLE) { // namen/pins pas tonen als de panden in beeld staan (anders verschijnen ze, verspringen en vallen er weer weg); uiterlijk na 6 s
      const t0 = performance.now(); let calm = 0;
      const iv = setInterval(() => { calm = growing.size ? 0 : calm + 1; if (calm >= 3 || performance.now() - t0 > 6000) { clearInterval(iv); document.body.classList.remove('settle'); redraw(); } }, 250);
    }
  }
}
const SETTLE = !QS.has('nosettle'); // start rustiger: wolken wachten op de grote data, namen/pins wachten op de panden
H.intro = () => !!intro;
// wolkendek-dekking 0–1 voor iso/laden.js: dicht tijdens het wachten, breekt open tijdens de daling
H.introCover = () => !intro ? 0 : !intro.go ? 1 : 1 - THREE.MathUtils.smoothstep((performance.now() - intro.go) / INTRO.dur, 0.3, 0.95);
H.view = name => {
  const [x, y] = toRD(controls.target), sph = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
  if (name === 'boven') H.flyTo(x, y, { dist: sph.radius, polar: 0.05 });
  else if (name === 'schuin') H.flyTo(x, y, { dist: sph.radius, polar: 0.95 });
  else if (name === 'noord') H.flyTo(x, y, { dist: sph.radius, azim: 0, ms: 600 });
  else if (name === 'thuis') H.flyTo(O[0], O[1], { dist: 1400, polar: 0.9, azim: 0.35 });
};
// ---------- Modussen: plat (kaart van boven), 3d (vrij), rond (rustig rond een punt draaien) ----------
let mode = 'iso', idleT = 0; // iso = hoofdmodus en start altijd zo; plat/3d/rond bevroren (menu "Oud", geen nieuwe functies)
const FOV = { plat: 12, '3d': 42, rond: 42, iso: 42 };
let driveCam = null;
const DRV_FAR = 450; H.DRV_FAR = DRV_FAR; // rijden: kijkafstand (m); daarachter niets tekenen, mist vanaf 45%
const isoCam = () => camera === ortho || (!!driveCam && camera === driveCam); // iso-pijplijn (grond, omlijning, bewegende laag)
const visHalf = () => camera === ortho ? isoHalf() : camera.position.distanceTo(controls.target) * Math.tan(persp.fov * Math.PI / 360);
function useCam(cam) { // wisselen tussen perspectief en ortho met dezelfde zichtbare halve hoogte en kijkrichting
  if (camera === cam) return;
  const dir = camera.position.clone().sub(controls.target).normalize(), h = visHalf();
  if (cam === ortho) { ortho.zoom = ISO_H0 / h; ortho.updateProjectionMatrix(); cam.position.copy(controls.target).addScaledVector(dir, isoD()); }
  else cam.position.copy(controls.target).addScaledVector(dir, h / Math.tan(persp.fov * Math.PI / 360));
  camera = cam; controls.object = cam; cam.lookAt(controls.target);
}
function setLook(on) { // iso-look aan/uit (cel-shading, kleur per pand, kaartfilter, licht, omlijning in draw)
  iso = on; U.uIso.value = on ? 1 : 0; document.body.classList.toggle('iso', on); applyNight(); shadowDirty = true;
}
function applyMode(m, animate = true) {
  useCam(m === 'iso' ? ortho : persp); setLook(m === 'iso'); ribbonsForMode();
  const [x, y] = toRD(controls.target), r = camera.position.distanceTo(controls.target);
  const vis = visHalf(); // zichtbare halve hoogte gelijk houden bij andere lens
  const fov = FOV[m], far = animate ? vis / Math.tan(fov * Math.PI / 360) : r; // bij opstarten is de afstand al goed bewaard
  controls.autoRotate = false; clearTimeout(idleT);
  if (m === 'iso') {
    // slepen = schuiven (links én rechts), scrollen = zoomen; draaien alleen per kwartslag (Q/E, H.isoTurn)
    controls.enableRotate = false; controls.zoomToCursor = true; controls.dampingFactor = 0.12;
    controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.minPolarAngle = controls.maxPolarAngle = ISO_POLAR;
    controls.minDistance = 0; controls.maxDistance = Infinity;
    controls.minZoom = ISO_H0 / ISO_LEVELS[ISO_LEVELS.length - 1]; controls.maxZoom = ISO_H0 / ISO_LEVELS[0];
    const h = !animate ? ISO_LEVELS[1] : isoHalf(); // openen: altijd de één-na-dichtste stand (wens gebruiker; helemaal ingezoomd leek niet te laden)
    H.flyTo(x, y, { half: Math.min(ISO_H0 / controls.minZoom, Math.max(ISO_H0 / controls.maxZoom, h)), ms: animate ? 700 : 1 });
    redraw(); return;
  }
  camera.fov = fov; camera.far = m === 'plat' ? 150000 : 40000; camera.updateProjectionMatrix();
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };
  controls.enableRotate = true; controls.zoomToCursor = true; controls.rotateSpeed = 1; controls.dampingFactor = 0.12;
  controls.minPolarAngle = 0; controls.maxPolarAngle = 1.45;
  controls.minDistance = m === 'plat' ? 120 : 25; controls.maxDistance = m === 'plat' ? 60000 : 15000;
  if (m === 'plat') {
    controls.enableRotate = false; controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.maxPolarAngle = 0.002;
    H.flyTo(x, y, { dist: far, polar: 0.001, azim: 0, ms: animate ? 700 : 1 });
  } else if (m === 'rond') {
    // links slepen = draaien (traag), rechts = schuiven; zoomen naar het midden, kijkhoek binnen rustige grenzen
    controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.zoomToCursor = false; controls.rotateSpeed = 0.35; controls.dampingFactor = 0.05;
    controls.minPolarAngle = 0.5; controls.maxPolarAngle = 1.25; controls.autoRotateSpeed = 0.5;
    H.flyTo(x, y, { dist: Math.min(far, 900), polar: 0.95, ms: animate ? 900 : 1 });
    idleT = setTimeout(() => { if (mode === 'rond') controls.autoRotate = true; }, animate ? 1000 : 10);
  } else H.flyTo(x, y, { dist: far, polar: animate ? 0.9 : undefined, ms: animate ? 700 : 1 });
  redraw();
}
H.setMode = m => { if (!FOV[m]) return; mode = m; if (m !== 'iso') for (const c of H.chunks.values()) { c.growDefer = false; H.startGrow(c); } try { localStorage.setItem('h3d.mode', m); } catch {} applyMode(m); emit('mode', m); };
H.getMode = () => mode;
H.spin = on => { clearTimeout(idleT); controls.autoRotate = !!on; redraw(); }; // rondleiding
H.target = () => toRD(controls.target);
H.azimuth = () => controls.getAzimuthalAngle();
H.camera = () => camera; H.isoHalf = isoHalf;
// pannen in iso = zuivere verschuiving op het scherm → labels/pins schuiven als laag mee i.p.v. elk beeld opnieuw plaatsen (labels.js, ui.js)
// panRef() na volledig plaatsen; panShift(ref) → [dx, dy] px, of null als zoom/draaiing/venster veranderde (dan opnieuw plaatsen)
const PSV = new THREE.Vector3();
H.panRef = () => { if (!camera || camera !== ortho) return null; PSV.set(0, 0, 0).project(camera); return { x: PSV.x, y: PSV.y, z: camera.zoom, q: camera.quaternion.clone(), w: innerWidth, h: innerHeight }; };
H.panShift = r => {
  if (!r || !camera || camera !== ortho || camera.zoom !== r.z || innerWidth !== r.w || innerHeight !== r.h || camera.quaternion.angleTo(r.q) > 1e-6) return null;
  PSV.set(0, 0, 0).project(camera); const d = [(PSV.x - r.x) / 2 * r.w, (r.y - PSV.y) / 2 * r.h];
  return Math.abs(d[0]) + Math.abs(d[1]) > 0.05 ? d : null; // niet bewogen (nieuwe pin, laag aan/uit) → gewoon opnieuw plaatsen
};
// ---------- Rijden (iso/drive.js): eigen perspectief-camera binnen de iso-look ----------
const frameFns = new Set();
H.addFrame = f => { frameFns.add(f); return () => frameFns.delete(f); }; // f(now, dt) → true = opnieuw tekenen
H.poke = () => { inputT = performance.now(); }; // rijtoetsen tellen als invoer (verkeer niet pauzeren)
H.driving = () => !!driveCam;
H.setDriveCam = cam => {
  if (cam) {
    if (driveCam) return;
    fly = null; driveCam = cam; camera = cam; controls.enabled = false; KEYS.clear();
    setWallMask(WALL_ALL); ribbonsForMode(); document.body.classList.add('drive');
  } else {
    if (!driveCam) return;
    driveCam = null; camera = ortho; controls.enabled = true;
    setWallMask(isoWallMask()); ribbonsForMode(); document.body.classList.remove('drive');
  }
  shadowDirty = true; lastLod = 0; emit('drive', !!cam); redraw();
};
H.isoTurn = dir => { // iso: kwartslag draaien (dir −1 / +1)
  if (camera !== ortho) return;
  const [x, y] = toRD(fly ? fly.b : controls.target), th = fly ? fly.sb.theta : controls.getAzimuthalAngle();
  H.flyTo(x, y, { half: fly?.hb ?? isoHalf(), azim: snapAz(th) + dir * Math.PI / 2, ms: 450 });
  emit('turn', H.isoQuarter());
};
// kwartslag 0–3 (doel van een lopende draai telt al); 0 = camera zuidoost, kijkt naar noordwest
H.isoQuarter = () => { const th = fly ? fly.sb.theta : controls.getAzimuthalAngle(); return ((Math.round((snapAz(th) - Math.PI / 4) / (Math.PI / 2)) % 4) + 4) % 4; };
H.cameraDistance = () => camera.position.distanceTo(controls.target);

const START = [196723, 322163]; // RD Pancratiuskerk (data/layers.js landmarks 'pancratius')
function restoreView() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem('h3d.view') || 'null'); } catch {}
  const [x, y] = START; // altijd bij de Pancratiuskerk (wens gebruiker); zoom/kijkhoek wel bewaard
  controls.target.copy(toWorld(x, y, 120));
  const sph = new THREE.Spherical(v?.d || 1400, v?.p ?? 0.9, v?.a ?? 0.35);
  savedZoom = v?.z;
  camera.position.copy(controls.target).add(new THREE.Vector3().setFromSpherical(sph));
  controls.update();
}
let saveT = 0, savedZoom;
function saveView() {
  clearTimeout(saveT);
  saveT = setTimeout(() => {
    const [x, y] = toRD(controls.target), s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
    const o = camera === ortho, v = { x: Math.round(x), y: Math.round(y), d: Math.round(o ? isoHalf() / TAN21 : s.radius), p: +s.phi.toFixed(3), a: +s.theta.toFixed(3) };
    if (o) v.z = +ortho.zoom.toFixed(4); // iso: zoom; d = afstand bij de gewone lens
    try { localStorage.setItem('h3d.view', JSON.stringify(v)); } catch {}
  }, 500);
}
