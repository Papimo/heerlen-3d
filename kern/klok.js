// Zuid-Limburg 3D — kern/klok.js: klok: echte tijd, versnelbaar.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Klok: echte tijd, versnelbaar (×10/×60); dienstregeling (iso/traffic.js) en licht 'nu' lopen hierop ----------
const CLOCK = { base: Date.now(), t0: performance.now(), speed: 1 };
H.now = () => new Date(CLOCK.base + (performance.now() - CLOCK.t0) * CLOCK.speed);
H.speed = () => CLOCK.speed;
H.setSpeed = (s, reset) => { // reset = terug naar de echte tijd
  CLOCK.base = reset ? Date.now() : H.now().getTime(); CLOCK.t0 = performance.now(); CLOCK.speed = s;
  // licht volgt de versnelde klok níet (gebruiker): alleen verkeer/dienstregeling lopen sneller
  emit('clock', s);
};
function sunElev(d = new Date()) { // zonshoogte in graden boven Heerlen (benadering, ±1°)
  const doy = (d - Date.UTC(d.getUTCFullYear(), 0, 0)) / 864e5, rad = Math.PI / 180;
  const decl = -23.44 * rad * Math.cos(2 * Math.PI * (doy + 10) / 365), lat = 50.89 * rad;
  const ha = ((d.getUTCHours() + d.getUTCMinutes() / 60 + 5.98 / 15) - 12) * 15 * rad;
  return Math.asin(Math.sin(lat) * Math.sin(decl) + Math.cos(lat) * Math.cos(decl) * Math.cos(ha)) / rad;
}
// dag 0 · schemer 0,5 · nacht 1 ('avond' = nacht, oude sleutel); nu = naar de zon: 4° boven → 6° onder de horizon
const goalFor = m => m === 'dag' ? 0 : m === 'schemer' ? 0.5 : m === 'avond' ? 1 : Math.round(10 * Math.min(1, Math.max(0, (4 - sunElev(new Date())) / 10))) / 10; // 'nu': stappen van 0,1 (elke stap = zon opnieuw bakken)
// iso-licht (design/17_licht.html): B Materiaal-middag standaard, E Filmisch = schakelaar Sfeer › Filmisch licht (fxOn.film). sun = zonshoogte°
// tegenlicht (design/27 § 4 c): zon 262° naast de kijkrichting van de standaard-kwartslag (= van achteren), dag 30° hoog (B.sun), vast in de wereld (draait niet mee, isoSun); B = Studio-licht (design/27 § 3 f)
const ISO_L = {
  B: { sun: 30, sunC: '#ffffff', sunI: 0.8, sky: '#e6e6e6', gnd: '#d4d0c8', ambI: 0.62, hor: '#e3edf3', zen: '#7fb0e6', soft: 0.06, gloss: 1.5, glass: 1.3, mat: 1 },
  E: { sun: 24, sunC: '#ffdcb2', sunI: 1.15, sky: '#8fb0dc', gnd: '#a8987f', ambI: 0.48, /* 2026-12-09 optimaliseren: was zon 19, #ffd3a0, 1.2, #86a7d6, #9c8a72, 0.4 */ hor: '#f2dcc0', zen: '#7aa5dc', soft: 0.075, gloss: 1.0, glass: 1.1, mat: 1, exp: 1.2, glow: 2.5 }, // mat 1 sinds test12: baksteen + lateien ook in Filmisch (anders verdwenen details),
  eve: { sun: 6, sunC: '#ff8f52', sunI: 0.95, sky: '#4d5c94', gnd: '#3b3242', ambI: 0.34, hor: '#f2a070', zen: '#2c3a72' },
  night: { sun: 35, sunC: '#aebfff', sunI: 0.22, sky: '#3c4a78', gnd: '#24222c', ambI: 0.32, hor: '#1c2640', zen: '#070d22' } };
let isoFilm = 0; // = fxOn.film (applyLook)
const SUN_OLD = SUN_DIR.clone(), lc1 = new THREE.Color(), lc2 = new THREE.Color();
const isoStops = n => { const d = ISO_L[isoFilm ? 'E' : 'B']; return n < 0.5 ? [d, ISO_L.eve, n * 2] : [ISO_L.eve, ISO_L.night, n * 2 - 1]; };
const isoNum = (n, k) => { const [a, b, t] = isoStops(n), d = ISO_L[isoFilm ? 'E' : 'B']; return THREE.MathUtils.lerp(a[k] ?? d[k], b[k] ?? d[k], t); };
const isoCol = (n, k, out, i) => { const [a, b, t] = isoStops(n); out.copy(lc1.set(a[k])).multiplyScalar(i ? a[i] : 1).lerp(lc2.set(b[k]).multiplyScalar(i ? b[i] : 1), t); };
let sunKey = '', sunLockN = null; // sunLockN: H.setNightGoal (iso/weer.js dag in 60 s)
function isoSun() { // zonrichting (schaduw, bake, licht) uit doel-dagdeel (niet de overgang: anders steeds opnieuw bakken) + kwartslag
  let k;
  if (iso) {
    // zon vast in de wereld (gebruiker: schaduw blijft liggen bij draaien); richting = zoals in de standaard-kwartslag (th π/4)
    const th = Math.PI / 4, az = Math.PI / 2 - th + 262 * Math.PI / 180, el = isoNum(sunLockN ?? nightGoal, 'sun') * Math.PI / 180;
    k = el.toFixed(3) + az.toFixed(3);
    if (k !== sunKey) SUN_DIR.set(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  } else { k = 'oud'; if (k !== sunKey) SUN_DIR.copy(SUN_OLD); }
  if (k === sunKey) return;
  // herbakken = alle vakken × 2 scène-renders + een vol beeld per vak (±20 s hakkelen) → 1,5 s wachten (snel achter elkaar wisselen = één keer)
  const first = !sunKey; sunKey = k; U.uL.value.copy(SUN_DIR).normalize(); shadowDirty = true; redraw();
  clearTimeout(rebakeT); if (first) H.rebake?.(); else rebakeT = setTimeout(() => H.rebake?.(), 1500);
}
let rebakeT = 0;
function applyNight() {
  if (!scene) return;
  const n = night, w = THREE.MathUtils.smoothstep(n, 0.35, 0.9);
  const hg = iso ? HEMIG_ISO : HEMIG, h0 = iso ? 1.55 : 1.6, s0 = iso ? 3.2 : 2.2; // iso: middag zacht (was 1,3 / 2,6)
  lerp3(iso ? SKYC_ISO : SKYC, n, skyH); lerp3(iso ? ZEN_ISO : ZEN, n, skyZ); scene.fog.color.copy(skyH);
  paintSky(); scene.background = skyTex;
  hemi.color.lerpColors((iso ? HEMI_ISO : HEMI)[0], HEMI[1], n); U.uShC.value.lerpColors(SHC_DAY, SHC_NONE, Math.min(1, n * 2)); hemi.groundColor.lerpColors(hg[0], hg[1], n); hemi.intensity = h0 - (h0 - 0.45) * n;
  lerp3(iso ? SUNC_ISO : SUNC, n, sun.color); sun.intensity = s0 - (s0 - 0.35) * n;
  U.uLvl.value = (hemi.intensity + sun.intensity) / (iso ? 4.3 : 3.9); // iso: ±10% lichter dan vóór middag zacht (4,75 = even licht)
  U.uNight.value = w;
  isoCol(n, 'sunC', U.uSunC.value, 'sunI'); isoCol(n, 'sky', U.uSkyC.value, 'ambI'); isoCol(n, 'gnd', U.uGndC.value, 'ambI');
  isoCol(n, 'hor', U.uHor.value); isoCol(n, 'zen', U.uZen.value);
  for (const [k, u] of [['soft', 'uSoft'], ['gloss', 'uGloss'], ['glass', 'uGlass'], ['mat', 'uMat'], ['exp', 'uFExp'], ['glow', 'uFGlow']]) U[u].value = ISO_L[isoFilm ? 'E' : 'B'][k] ?? ISO_L.E[k];
  for (const m of hlMat.values()) m.emissiveIntensity = HL_GLOW * (1 + 1.6 * w);
  document.body.classList.toggle('night', n > 0.6);
  applyDim();
}
H.setLight = (m, keep) => { lightMode = m; nightGoal = goalFor(m); if (!keep) try { localStorage.setItem('h3d.light', m); } catch {} redraw(); emit('light', m); }; // keep: ontwerppagina (niet bewaren)
H.getLight = () => lightMode;
// wens 2b (design/34_filmisch.html): Filmisch live bijstellen; H.setFilm({ sun, sunC, sunI, sky, gnd, ambI, hor, zen, exp, glow }) — niet bewaard
const FILM0 = { ...ISO_L.E };
H.setFilm = v => { Object.assign(ISO_L.E, FILM0, v || {}); sunKey = ''; applyNight(); redraw(); };
addEventListener('message', e => { if (e.data?.h3d === 'film') H.setFilm(e.data.v); });
// verzadiging (schuif Sfeer › Stijl): 0–2, 1 = ongewijzigd, standaard 1,5 (gebruiker test12: aquarel 150%); bewaard in h3d.sat
try { const v = parseFloat(localStorage.getItem('h3d.sat')); if (v >= 0 && v <= 2) U.uSat.value = v; } catch {}
H.setSat = v => { U.uSat.value = Math.max(0, Math.min(2, +v || 0)); try { localStorage.setItem('h3d.sat', U.uSat.value); } catch {} redraw(); };
H.getSat = () => U.uSat.value;
// contrast / helderheid (0,5–1,5, 1 = gewoon) en warmte (−1 koel … 1 warm); schuiven Stijl en foto; bewaard in h3d.tone
const TONE = { con: ['uCon', 0.5, 1.5], bri: ['uBri', 0.5, 1.5], warm: ['uWarm', -1, 1], vib: ['uVib', 0, 1.5] };
try { const t = JSON.parse(localStorage.getItem('h3d.tone') || '{}'); for (const k in TONE) if (typeof t[k] === 'number') U[TONE[k][0]].value = t[k]; } catch {}
H.setTone = (k, v) => { const T = TONE[k]; if (!T) return; U[T[0]].value = Math.max(T[1], Math.min(T[2], +v || 0));
  try { localStorage.setItem('h3d.tone', JSON.stringify(Object.fromEntries(Object.entries(TONE).map(([q, d]) => [q, U[d[0]].value])))); } catch {} redraw(); };
H.getTone = k => U[TONE[k]?.[0]]?.value;
// iso/weer.js (dag in 60 s): dagdeel direct zetten; lock = zonrichting vast op het huidige doel (geen herbakken), null = los
H.setNightGoal = (n, lock) => { if (lock) sunLockN ??= nightGoal; else sunLockN = null; nightGoal = Math.max(0, Math.min(1, n)); redraw(); };
// nachtsfeer (design/21 § 5): andere nacht-stop voor het iso-licht; '0' = huidig. Zonshoogte = maan (schaduwrichting) → herbakken via isoSun
const NIGHT_LOOKS = { '0': { ...ISO_L.night },
  b: { sun: 32, sunC: '#a9bfff', sunI: 0.3, sky: '#5068b0', gnd: '#2a2c44', ambI: 0.36, hor: '#3a4f86', zen: '#0c1838' },   // blauw uur: helderder, diep blauw
  m: { sun: 42, sunC: '#d6e0fa', sunI: 0.46, sky: '#2c3658', gnd: '#18181f', ambI: 0.2, hor: '#1a2238', zen: '#04081a' },    // maannacht: zilver maanlicht, scherpe schaduw, donker
  s: { sun: 30, sunC: '#b4b0dc', sunI: 0.2, sky: '#4c4468', gnd: '#3c2c2a', ambI: 0.3, hor: '#6a4436', zen: '#0e1028' } };  // stadsgloed: oranje-paarse nevel
let nightLook = '0';
H.setNightLook = k => { nightLook = NIGHT_LOOKS[k] ? k : '0'; Object.assign(ISO_L.night, NIGHT_LOOKS[nightLook]); applyNight(); redraw(); emit('nightlook', nightLook); };
H.nightLook = () => nightLook;
nightGoal = night = goalFor(lightMode);
// gedeeld met iso/*.js: uniforms (uIso, uLvl, uNight, uEye …), nachtwaarde 0–1, iso-palet (kleurtrio's = [dag, avond, nacht])
H.U = U;
H.night = () => night;
H.isoColors = { sky: SKYC_ISO, zenith: ZEN_ISO, sun: SUNC_ISO, hemiGround: HEMIG_ISO, ink: new THREE.Color('#2a2420'), roofs: U.uPalR.value, walls: U.uPalW.value };
