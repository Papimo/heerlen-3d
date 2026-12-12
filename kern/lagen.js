// Zuid-Limburg 3D — kern/lagen.js: lagen (water/spoor/wegen), grenslijn + lagen per vak (B2).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Lagen (data/layers.js): water, spoor, snelwegen als linten op het terrein; labels/bekende gebouwen in labels.js/ui.js ----------
const layerOn = { straten: 1, wijken: 1, water: 1, spoor: 1, wegen: 1, bomen: 1, gebouwen: 1, hoogte: 0, tunnels: 1, mijnerfgoed: 1, energie: 1, land: 1 }; // hoogte = tredes iso/ground.js (standaard uit 2026-12-11); routes-laag weg 2026-12-09, wandelpaden 2026-12-11 (gebruiker); ronde 7: tunnels (A), mijnerfgoed (B), energie = masten/zon + land = kruisen/hekken/kassen (C); bovenleiding/kappen volgen 'spoor'
try { Object.assign(layerOn, JSON.parse(localStorage.getItem('h3d.layers') || '{}')); } catch {}
// effecten aan/uit (menu's Sfeer/Stad in ui.js); elk iso-bestand leest H.fxOn(k) en luistert naar 'fx'
// zuinig = geen effect maar een stand: gedeelde animatietik 10/s i.p.v. 20/s, water stil, geen contactschaduw (standaard uit)
// inkt (zwarte omlijning i.p.v. licht randje) standaard uit, bouwjaar (daken/gevels op bouwjaar i.p.v. Mijnstreek-palet) standaard aan
const FXK = ['wolken', 'lucht', 'verkeer', 'props', 'randen', 'ao', 'diorama', 'zuinig', 'inkt', 'bouwjaar', 'film', 'dik', 'weer', 'aquarel', 'kaart', 'foto', 'poster', 'mini']; // weer = echt weer (iso/weer.js), standaard aan; aquarel/kaart = iso/stijl.js, foto/poster/mini = iso/foto.js (standaard uit)
// wolken (wolkschaduw) standaard uit (buggy): alleen aan als de gebruiker hem zelf aanzet (eigen sleutel h3d.wolken, oude h3d.fx-waarde telt niet)
const NO30 = /[?&]no30\b/.test(location.search); // ontwerp 30 A Zondagochtend (v0.18): rustiger Strakke lijn, AO standaard uit. ?no30 = oud
const fxOn = Object.fromEntries(FXK.map(k => [k, (NO30 ? [] : ['ao']).concat(['zuinig', 'wolken', 'randen', 'inkt', 'dik', 'aquarel', 'kaart', 'foto', 'poster', 'mini']).includes(k) ? 0 : 1])); // sinds test13: Filmisch uit, aquarel aan // film (Filmisch licht) standaard aan sinds 0.9-test5
try { const t = localStorage.getItem('h3d.tilt'); if (t != null) fxOn.randen = t === '0' ? 0 : 1; Object.assign(fxOn, JSON.parse(localStorage.getItem('h3d.fx') || '{}')); fxOn.wolken = localStorage.getItem('h3d.wolken') === '1' ? 1 : 0;
  if (!localStorage.getItem('h3d.look2')) { fxOn.film = 0; fxOn.aquarel = 1; fxOn.kaart = 0; localStorage.setItem('h3d.look2', '1'); localStorage.removeItem('h3d.sat'); } } catch { fxOn.wolken = 0; } fxOn.foto = fxOn.poster = fxOn.aquarel = fxOn.ao = 0; // aquarel + contactschaduw weg (gebruiker 2026-12-09); foto/poster (UI weg) nooit bewaard aan; eenmalig: bewaarde 'uit' van vóór de nieuwe standaard telt niet; daarna geldt de eigen keuze
// uLine 0 = inkt (silhouet + vouwen) · 1 = dun (alleen dieptesprongen, 45%); film = licht E + nabewerking (gloed, ACES, waas)
let lookP = 'eigen';
const applyLook = () => { U.uCl.value = LOOKS[lookP]?.line ? 1 : 0;
  U.uLine.value = U.uCl.value && !fxOn.aquarel && !fxOn.kaart ? 2 : fxOn.inkt ? 0 : 1; // 2 = geen lijn hier: iso/stijl.js tekent hem (anders dubbel)
  inkW = fxOn.dik ? 2 : 1; U.uAnime.value = fxOn.bouwjaar ? 1 : 0;
  if (isoFilm !== fxOn.film) { isoFilm = U.uFilm.value = fxOn.film; sunKey = ''; applyNight(); } };
// Look-voorkeuzes (test16, keuze uit 5 voorstellen: 1 Zomermiddag + 3 Prentenboek, met meer kleur); zet stijl-schakelaars + schuiven in één keer
const LOOKS = {
  zomer: { fx: { film: 0, aquarel: 0, kaart: 0 }, sat: 1.2, con: 1.1, bri: 1.05, warm: 0, vib: 0.8, aq: [0.7, 1, 1.25] },
  prent: { fx: { film: 0, aquarel: 0, kaart: 0 }, sat: 1.3, con: 0.95, bri: 1.08, warm: 0.15, vib: 0.9, aq: [0.3, 0.5, 1.4] }, // aq: minder papierwas + zachtere randen dan gewone aquarel
  // Strakke lijn (design/26 c, standaard): vlakke kleuren (uCl) + één lijn uit iso/stijl.js; line = [verzadiging, schaduw oplichten, lijnsterkte, witwas], ink = lijnkleur
  lijn: { fx: { film: 1, aquarel: 0, kaart: 0 }, // film 1: Filmisch standaard aan (gebruiker 2026-12-11)
         sat: 1.25, con: 1.02, bri: 1.1, warm: 0.05, vib: 1, aq: [0.7, 1, 1.25], line: [1.2, 0.14, 0.85, 0], ink: PP.inkt } }; // aq: papier, randen, verzadiging; prent: minder papierwas + zachtere randen dan gewone aquarel
if (!NO30) Object.assign(LOOKS.lijn, { sat: 1.35, con: 1.04, bri: 1.08, warm: 0.08, vib: 0.4, line: [1.25, 0.22, 0.7, 0], ink: '#3f3830' }); // ontwerp 30 A: vol maar niet neon (vib duwt groen extra, kern/post.js), dunne warmgrijze lijn
LOOKS.pen = { ...LOOKS.lijn, line: [1, 0, 1, 0], ink: '#22201d' }; // Pentekening (design/32 optie 2): Strakke lijn-basis + iso/pen.js (papier, arcering, steunkleur)
try { lookP = localStorage.getItem('h3d.lookp') || 'eigen'; } catch {}
applyLook();
if (LOOKS[lookP]) U.uAq.value.set(...LOOKS[lookP].aq);
H.setLookP = k => { const L = LOOKS[k]; if (!L) return; const was = LOOKS[lookP]; lookP = k; let fx = L.fx;
  // randen (miniatuur-waas) en weer: uit bij kiezen van Strakke lijn, zelf weer aan te zetten; andere look → terug zoals het was
  try { if (L.line && !was?.line) { localStorage.setItem('h3d.lookbk', JSON.stringify({ randen: fxOn.randen, weer: fxOn.weer })); fx = { ...fx, randen: 0, weer: 0 }; }
    else if (!L.line && was?.line) fx = { ...fx, ...JSON.parse(localStorage.getItem('h3d.lookbk') || '{}') }; } catch {}
  applyLook();
  for (const f in fx) if (!!fxOn[f] !== !!fx[f]) H.setFx(f, fx[f]);
  H.setSat(L.sat); for (const t of ['con', 'bri', 'warm', 'vib']) H.setTone(t, L[t]); U.uAq.value.set(...L.aq);
  try { localStorage.setItem('h3d.lookp', k); } catch {} shadowDirty = true; emit('lookp', k); redraw(); };
H.getLook = () => LOOKS[lookP];
H.getLookP = () => lookP; H.aqU = U.uAq;
H.FXK = FXK;
H.fxOn = k => k === 'zuinig' ? zuinigNow() : !!fxOn[k];
if (IDLE && navigator.getBattery) navigator.getBattery().then(b => { // op accu → Zuinig automatisch (zonder fxOn/localStorage aan te raken); gebruikerskeuze blijft staan
  const upd = () => { const a = !b.charging; if (a !== autoZ) { autoZ = a; shadowDirty = true; if (!fxOn.zuinig) emit('fx', 'zuinig', a); redraw(); } };
  b.addEventListener('chargingchange', upd); upd();
}).catch(() => {});
H.setFx = (k, on) => { fxOn[k] = on ? 1 : 0; try { localStorage.setItem('h3d.fx', JSON.stringify(fxOn)); if (k === 'wolken') localStorage.setItem('h3d.wolken', on ? '1' : '0'); } catch {} applyLook(); shadowDirty = true; emit('fx', k, !!on); redraw(); };
try { if (!localStorage.getItem('h3d.look6')) { localStorage.setItem('h3d.look6', '1'); for (const f of ['wolken', 'randen']) if (fxOn[f]) H.setFx(f, 0); } } catch {} // eenmalig: zware effecten uit (design/27 § 6 f); daarna eigen keuze
try { if (!localStorage.getItem('h3d.look5')) { localStorage.setItem('h3d.look5', '1'); localStorage.setItem('h3d.look4', '1'); H.setLookP('lijn'); } } catch {} // eenmalig: iedereen naar de standaard Strakke lijn (design/26 c; look2–4 = oudere omzettingen); ná H.setFx
try { if (!localStorage.getItem('h3d.look8')) { localStorage.setItem('h3d.look8', '1'); if (!fxOn.film) H.setFx('film', 1); } } catch {} // eenmalig: Filmisch aan (gebruiker 2026-12-11)
try { if (!NO30 && !localStorage.getItem('h3d.look7')) { localStorage.setItem('h3d.look7', '1'); if (fxOn.ao) H.setFx('ao', 0); H.setLookP('lijn'); } } catch {} // eenmalig: ontwerp 30 A (nieuwe Strakke lijn-waarden, AO uit)
const layerObjs = {}; // laag → [meshes]
H.layerOn = k => !!layerOn[k];
H.setLayer = (k, on) => {
  layerOn[k] = on ? 1 : 0; try { localStorage.setItem('h3d.layers', JSON.stringify(layerOn)); } catch {}
  for (const o of layerObjs[k] || []) o.visible = layerVis(k, o);
  shadowDirty = true; emit('layer', k, !!on); redraw();
};
// linten (wegen/spoor/water als 3D-strook) niet in iso: daar schildert iso/ground.js ze in dezelfde stijl op de grond (±6,5 ms GPU)
function layerVis(k, o) { return !!layerOn[k] && !(o.userData.ribbon && isoCam()); }
function ribbonsForMode() { for (const k in layerObjs) for (const o of layerObjs[k]) if (o.userData.ribbon) o.visible = layerVis(k, o); }
H.layers = d => { H.layerData = d; emit('layers', d); for (const c of H.chunks.values()) { treesFor(c); vakQueue(c); } };
// hoogte alleen waar een vak geladen is (anders null → lint daar onderbreken)
const hAt = (x, y) => H.chunks.get(Math.floor(x / area.km) + '_' + Math.floor(y / area.km))?.dem ? heightAt(x, y) : null;
// lijnen [{ xy, w, bridge }] → één geometrie. uv: u dwars (0..1), v langs in meters. Brug: hoogte lineair tussen de eindpunten.
// skirt > 0: zijkanten tot `skirt` m onder het wegdek (verhoogde weg met rand; normaal naar buiten → schaduwkant)
// → één geometrie per km-vak (stukken op het midden van elk segment ingedeeld), zodat frustum culling werkt; was één mesh voor heel Heerlen (±6 ms GPU in iso)
// B2: only = alleen stukken met het midden in dat vak ('i_j'); hf = hoogte (standaard hAt; per vak: buurvak nog niet geladen → rand van het eigen vak)
function ribbonGeo(lines, lift, skirt = 0, only = null, hf = hAt) {
  const per = skirt ? 4 : 2, B = new Map(), km = area.km;
  const bucket = (x, y) => { const k = Math.floor(x / km) + '_' + Math.floor(y / km); if (only && k !== only) return null; let b = B.get(k); if (!b) B.set(k, b = { P: [], N: [], UV: [], I: [], q: -2, at: 0 }); return b; };
  for (const { xy, w, bridge } of lines) {
    const pts = [];
    for (let k = 0; k + 3 < xy.length; k += 2) {
      const x0 = xy[k], y0 = xy[k + 1], x1 = xy[k + 2], y1 = xy[k + 3], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 8));
      for (let s = 0; s < n; s++) pts.push(x0 + (x1 - x0) * s / n, y0 + (y1 - y0) * s / n);
    }
    pts.push(xy[xy.length - 2], xy[xy.length - 1]);
    const m = pts.length / 2, cum = [0];
    for (let q = 1; q < m; q++) cum[q] = cum[q - 1] + Math.hypot(pts[2 * q] - pts[2 * q - 2], pts[2 * q + 1] - pts[2 * q - 1]);
    let hA = 0, hB = 0;
    if (bridge) { hA = hf(pts[0], pts[1]); hB = hf(pts[2 * m - 2], pts[2 * m - 1]); if (hA == null || hB == null) continue; }
    let pv = null; // vorig punt: { q, v: [P, N, UV] }
    const put = (b, V, q) => { b.at = b.P.length / 3; b.P.push(...V[0]); b.N.push(...V[1]); b.UV.push(...V[2]); b.q = q; };
    for (let q = 0; q < m; q++) {
      const x = pts[2 * q], y = pts[2 * q + 1];
      const h = bridge ? hA + (hB - hA) * cum[q] / (cum[m - 1] || 1) : hf(x, y);
      if (h == null) { pv = null; continue; }
      const a = Math.max(0, q - 1), b = Math.min(m - 1, q + 1);
      let dx = pts[2 * b] - pts[2 * a], dy = pts[2 * b + 1] - pts[2 * a + 1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const nx = -dy * w / 2, ny = dx * w / 2, top = h + lift;
      const V = skirt ? [[x + nx - O[0], top - skirt, -(y + ny - O[1]), x + nx - O[0], top, -(y + ny - O[1]), x - nx - O[0], top, -(y - ny - O[1]), x - nx - O[0], top - skirt, -(y - ny - O[1])],
        [-dy, 0.4, -dx, 0, 1, 0, 0, 1, 0, dy, 0.4, dx], [0, cum[q], 0, cum[q], 1, cum[q], 1, cum[q]]]
        : [[x + nx - O[0], top, -(y + ny - O[1]), x - nx - O[0], top, -(y - ny - O[1])], [0, 1, 0, 0, 1, 0], [0, cum[q], 1, cum[q]]];
      if (pv) {
        const bk = bucket((x + pts[2 * pv.q]) / 2, (y + pts[2 * pv.q + 1]) / 2);
        if (!bk) { pv = { q, v: V }; continue; }
        if (bk.q !== pv.q || bk.line !== xy) put(bk, pv.v, pv.q); // vorig punt staat nog niet in dit vak → kopiëren
        const prev = bk.at; put(bk, V, q); bk.line = xy; const base = bk.at;
        if (skirt) for (let e = 0; e < 3; e++) bk.I.push(prev + e, prev + e + 1, base + e, prev + e + 1, base + e + 1, base + e);
        else bk.I.push(prev, prev + 1, base, prev + 1, base + 1, base);
      }
      pv = { q, v: V };
    }
  }
  return [...B.values()].map(b => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(b.P, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(b.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(b.UV, 2));
    g.setIndex(b.I); g.computeBoundingSphere();
    return g;
  });
}
// patroon langs het lint: canvas (dwars × langs), herhaald elke `period` meter
function stripTex(wpx, hpx, period, draw) {
  const cv = document.createElement('canvas'); cv.width = wpx; cv.height = hpx;
  draw(cv.getContext('2d'), wpx, hpx);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1 / period);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = renderer.getMaxAnisotropy();
  return t;
}
const ribbonMat = (opt, off) => new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: off, polygonOffsetUnits: off, ...opt });
const railTex = () => stripTex(64, 32, 0.65, (x, w, h) => { // ballast, dwarsliggers, twee spoorstaven
  x.fillStyle = '#a49c90'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#6e5a48'; x.fillRect(w * 0.27, 0, w * 0.46, h * 0.42);
  x.fillStyle = '#4d4f55'; x.fillRect(w * 0.37, 0, 2, h); x.fillRect(w * 0.62, 0, 2, h);
});
const laneTex = n => stripTex(32 * n + 24, 64, 12, (x, w, h) => { // donker asfalt, lichte berm, brede doorgetrokken randen, streep 3 m / gat 9 m
  x.fillStyle = '#c9c4ba'; x.fillRect(0, 0, w, h);
  x.fillStyle = '#3d3f45'; x.fillRect(4, 0, w - 8, h);
  x.fillStyle = '#fbfaf5'; x.fillRect(7, 0, 3, h); x.fillRect(w - 10, 0, 3, h);
  for (let k = 1; k < n; k++) x.fillRect(12 + 32 * k - 1, 0, 2, h * 0.25);
});
const streetTex = (fill, edge) => stripTex(32, 8, 50, (x, w, h) => { // gewone straat: grijs wegdek, lichtere stoeprand
  x.fillStyle = edge; x.fillRect(0, 0, w, h);
  x.fillStyle = fill; x.fillRect(3, 0, w - 6, h);
});
// gewone straten (OSM highway) → breedte in m; voetgangersgebied/woonerf lichter
const STREET_W = { primary: 10, secondary: 8.5, tertiary: 7, unclassified: 5.5, residential: 5.5, living_street: 4.5, pedestrian: 4.5 };
// ---------- B2: grenslijn + lagen per vak (was: pas na 'loaded' = alle vakken) ----------
// Per vak K: stukken met het midden in K; hoogte buiten K (buurvak nog niet geladen) = rand van K. Bruggen (hoogte tussen de eindpunten)
// en vijvers (laagste oever) pas als alle benodigde vakken er zijn, dan in één keer. Rotondes bij het vak van hun middelpunt.
const vakDone = new Set(), vakQ = []; let vakT = 0, LI = null, LM = null, OL = null;
const vakKey = (x, y) => Math.floor(x / area.km) + '_' + Math.floor(y / area.km);
function vakQueue(c) { const k = c.i + '_' + c.j; if (!vakQ.includes(k)) vakQ.push(k); if (!vakT) vakT = setTimeout(vakRun, 40); }
// v0.28.2 (?oudlagen = oud: één vak in één taak, tot 35 ms op 2200): vak als generator in stukjes van ±4 ms per timertik
const OUDLAGEN = QS.has('oudlagen'); let vakG = null;
function vakRun() { // één vak per 40 ms (geen piek als er veel tegelijk binnenkomen)
  vakT = 0; if (!scene) return;
  if (OUDLAGEN) { const k = vakQ.shift(); if (!k) return; try { buildVak(k); } catch (e) { console.warn('lagen vak', k, e); } if (vakQ.length) vakT = setTimeout(vakRun, 40); return; }
  const t0 = performance.now();
  do {
    if (!vakG) { const k = vakQ.shift(); if (!k) break; vakG = buildVakG(k); vakG.k = k; }
    try { if (vakG.next().done) vakG = null; } catch (e) { console.warn('lagen vak', vakG.k, e); vakG = null; }
  } while (vakG && performance.now() - t0 < 4);
  if (vakG || vakQ.length) vakT = setTimeout(vakRun, vakG ? 0 : 40);
}
on('terrain', vakQueue);
function hInK(key) { // hoogte; buiten de geladen vakken: dichtstbijzijnde punt van vak key
  const [i, j] = key.split('_').map(Number), x0 = i * area.km, y0 = j * area.km, x1 = x0 + area.km - 0.01, y1 = y0 + area.km - 0.01;
  return (x, y) => hAt(x, y) ?? hAt(Math.min(x1, Math.max(x0, x)), Math.min(y1, Math.max(y0, y)));
}
function keysOf(xy) { // vakken waar een lijn doorheen gaat (stappen van 100 m, ook lange rechte stukken)
  const ks = new Set();
  for (let k = 0; k + 1 < xy.length; k += 2) {
    ks.add(vakKey(xy[k], xy[k + 1])); if (k + 3 >= xy.length) break;
    const dx = xy[k + 2] - xy[k], dy = xy[k + 3] - xy[k + 1], n = Math.floor(Math.hypot(dx, dy) / 100);
    for (let s = 1; s <= n; s++) ks.add(vakKey(xy[k] + dx * s / (n + 1), xy[k + 1] + dy * s / (n + 1)));
  }
  return ks;
}
function layerIndex(d, seen) { // vak → { water, rail, streets, lanes1, lanes2, rounds }; bruggen/vijvers apart (wachten op hun vakken)
  // fase 2: ook voor één vak (d = c.vak.layers); seen = globale volgnummers (railN/pondsN) van bruggen/vijvers die al in LI zitten
  const V = new Map(), put = (k, cat, it) => { let e = V.get(k); if (!e) V.set(k, e = {}); (e[cat] ||= []).push(it); };
  const bridges = [], ponds = [], nw = (id, N, n) => { if (!seen || !N) return true; const k = id + N[n]; if (seen.has(k)) return false; seen.add(k); return true; };
  const line = (cat, it, bridge) => { if (bridge) { const xy = it.xy; bridges.push({ cat, it, ks: [vakKey(xy[0], xy[1]), vakKey(xy.at(-2), xy.at(-1))] }); return; } for (const k of keysOf(it.xy)) put(k, cat, it); };
  for (const [, ww, xy] of d.water || []) line('water', { xy, w: ww === 'river' ? 12 : ww === 'canal' ? 10 : 5 });
  (d.rail || []).forEach(([bridge, xy], n) => { if (!bridge || nw('r', d.railN, n)) line('rail', { xy, w: 6, bridge }, bridge); });
  for (const [, type, xy] of d.streets || []) { const w = STREET_W[type]; if (w) line('st' + w, { xy, w }); }
  for (const [type, , bridge, xy] of d.roads || []) { const one = type.endsWith('+'); line(one ? 'lanes1' : 'lanes2', { xy, w: one ? 6 : 10.5, bridge }, bridge); }
  for (const r of d.rounds || []) put(vakKey(r[1], r[2]), 'rounds', r);
  (d.ponds || []).forEach(([, xy], n) => { if (!nw('p', d.pondsN, n)) return; const ks = new Set(); for (let k = 0; k + 1 < xy.length; k += 2) ks.add(vakKey(xy[k], xy[k + 1])); ponds.push({ xy, ks: [...ks] }); });
  return { V, bridges, ponds };
}
const LSEEN = new Set(); // fase 2: bruggen/vijvers uit vak-data die al in LI staan
function vakV(key) { // linten van vak key: globaal deel (layers-g: roads/rounds) + c.vak.layers (water/rail/streets) van dit vak
  const g = LI.V.get(key) || {}, L = H.VAK && H.chunks.get(key)?.vak?.layers; if (!L) return g;
  const X = layerIndex(L, LSEEN); LI.bridges.push(...X.bridges); LI.ponds.push(...X.ponds);
  const v = X.V.get(key) || {}, o = { ...g }; for (const k in v) o[k] = (o[k] || []).concat(v[k]); return o;
}
function layerMats() {
  return { water: ribbonMat({ color: '#7eaed3' }, -2), rail: ribbonMat({ map: railTex() }, -3),
    st: ribbonMat({ map: streetTex('#8f9196', '#c4c1bb') }, -3), stSoft: ribbonMat({ map: streetTex('#b3aea6', '#d6d2ca') }, -3),
    round: ribbonMat({ map: streetTex('#8a8c91', '#e2dfd8') }, -4), isle: new THREE.MeshLambertMaterial({ color: '#8cc46c' }),
    lanes2: ribbonMat({ map: laneTex(2) }, -4), lanes1: ribbonMat({ map: laneTex(1) }, -4) };
}
// ribbon-instellingen per soort: [laag, lift, skirt, materiaal]
const LCAT = { water: ['water', 0.4, 0, 'water'], rail: ['spoor', 0.9, 0, 'rail'], lanes2: ['wegen', 1.4, 2, 'lanes2'], lanes1: ['wegen', 1.3, 2, 'lanes1'] };
const lcat = cat => LCAT[cat] || ['wegen', 0.7, 1.2, +cat.slice(2) < 5 ? 'stSoft' : 'st'];
function outlineLines() { // [{ r: [[x, y]…], loop, mat }]: buitengrens gestreept; grens tussen de gemeenten fijner (gedeelde grens één keer)
  const outMat = new THREE.LineDashedMaterial({ color: '#7b3f8c', dashSize: 18, gapSize: 12, transparent: true, opacity: 0.8 }), L = [];
  for (const r of area.rings || [area.outline]) L.push({ r, loop: true, mat: outMat }); // los eiland = eigen buitengrens
  if ((area.parts || []).length > 1) {
    const onOut = new Set((area.rings || [area.outline]).flat().map(p => p[0] + ',' + p[1])), inner = new THREE.LineDashedMaterial({ color: '#7b3f8c', dashSize: 8, gapSize: 10, transparent: true, opacity: 0.55 });
    for (const p of area.parts.slice(1)) {
      const r = p.ring, n = r.length; let run = [];
      for (let k = 0; k <= n; k++) {
        const q = r[k % n], out = onOut.has(q[0] + ',' + q[1]);
        if (!out) { if (!run.length && k) run.push(r[k - 1]); run.push(q); }
        else if (run.length) { run.push(q); L.push({ r: run, loop: false, mat: inner }); run = []; }
      }
      if (run.length) L.push({ r: run, loop: false, mat: inner });
    }
  }
  return L;
}
const OLV = new Map(); // vaksleutel → Map(mat → { p, d }) ; grenslijn per vak, samengevoegd door olBuild
function olBuild() { // ronde 4 stap 2: hele grenslijn opnieuw als één LineSegments per materiaal (klein: enkele duizenden punten)
  for (const l of [...outline.children]) { outline.remove(l); l.geometry.dispose(); }
  const all = new Map();
  for (const per of OLV.values()) for (const [m, e] of per) { const t = all.get(m) || (all.set(m, { p: [], d: [] }), all.get(m)); for (const x of e.p) t.p.push(x); for (const x of e.d) t.d.push(x); }
  for (const [m, e] of all) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(e.p, 3)); g.setAttribute('lineDistance', new THREE.Float32BufferAttribute(e.d, 1));
    outline.add(new THREE.LineSegments(g, m));
  }
  redraw();
}
function dropVakLayers(key) { // B3: grenslijn + linten/rotondes van vak key weg (bruggen/vijvers over meerdere vakken blijven)
  const kill = o => { o.parent?.remove(o); o.geometry?.dispose(); };
  if (OLV.delete(key)) olBuild();
  for (const k in layerObjs) { const L = layerObjs[k]; for (let n = L.length - 1; n >= 0; n--) if (L[n].userData.vak === key) { kill(L[n]); L.splice(n, 1); } }
  vakDone.delete('o' + key); vakDone.delete('l' + key);
  const q = vakQ.indexOf(key); if (q >= 0) vakQ.splice(q, 1);
}
function buildVak(key) { const g = buildVakG(key); while (!g.next().done); }
function* buildVakG(key) {
  const hf = hInK(key);
  if (!outline) { outline = new THREE.Group(); scene.add(outline); OL = outlineLines(); }
  if (!vakDone.has('o' + key)) { // grenslijn: stukken (opeenvolgende segmenten) met het midden in dit vak
    vakDone.add('o' + key);
    const per = new Map(); // mat → { p: [x,y,z…] (paren), d: [afstand…] } ; ronde 4 stap 2: alles samen in één LineSegments per soort (was ±40 losse Lines)
    for (const { r, loop, mat } of OL) {
      const n = r.length, segs = loop ? n : n - 1; let run = [];
      const flush = () => {
        if (run.length >= 2) {
          const e = per.get(mat) || (per.set(mat, { p: [], d: [] }), per.get(mat)); let s = 0, a = toWorld(run[0][0], run[0][1], hf(run[0][0], run[0][1]) + 1.5);
          for (let k = 1; k < run.length; k++) { const b = toWorld(run[k][0], run[k][1], hf(run[k][0], run[k][1]) + 1.5), t = s + a.distanceTo(b); e.p.push(a.x, a.y, a.z, b.x, b.y, b.z); e.d.push(s, t); s = t; a = b; }
        }
        run = [];
      };
      for (let k = 0; k < segs; k++) {
        const p = r[k], q = r[(k + 1) % n];
        if (vakKey((p[0] + q[0]) / 2, (p[1] + q[1]) / 2) === key) { if (!run.length) run.push(p); run.push(q); } else flush();
      }
      flush();
    }
    if (per.size) { OLV.set(key, per); olBuild(); }
    yield;
  }
  const d = H.layerData; if (!d || vakDone.has('l' + key)) { redraw(); return; }
  vakDone.add('l' + key);
  LI ||= layerIndex(H.VAK ? { roads: d.roads, rounds: d.rounds } : d); // fase 2: globaal alleen layers-g (roads/rounds), de rest per vak (vakV)
  LM ||= layerMats();
  const add = (k, mesh, ribbon, own = true) => { mesh.receiveShadow = true; mesh.userData.ribbon = !!ribbon; if (own) mesh.userData.vak = key; mesh.visible = layerVis(k, mesh); scene.add(H.freeze(mesh)); (layerObjs[k] ||= []).push(mesh); };
  const addR = (k, geos, mat, own = true) => { for (const g of geos) add(k, new THREE.Mesh(g, mat), true, own); };
  const V = vakV(key);
  for (const cat in V) {
    if (cat === 'rounds') continue;
    const [k, lift, skirt, mat] = lcat(cat); addR(k, ribbonGeo(V[cat], lift, skirt, key, hf), LM[mat]);
    yield;
  }
  // bruggen: hele lijn zodra beide eindvakken er zijn
  LI.bridges = LI.bridges.filter(b => {
    if (!b.ks.every(k => H.chunks.get(k)?.dem)) return true;
    const [k, lift, skirt, mat] = lcat(b.cat); addR(k, ribbonGeo([b.it], lift, skirt), LM[mat], false); return false; // over meerdere vakken: blijft (B3)
  });
  yield;
  // vijvers plat op de laagste oeverhoogte, als alle vakken van de oever er zijn
  const PP = [], PI = [];
  LI.ponds = LI.ponds.filter(({ xy, ks }) => {
    if (!ks.every(k => H.chunks.get(k)?.dem)) return true;
    let lo = Infinity; const ring = [];
    for (let k = 0; k + 1 < xy.length; k += 2) { lo = Math.min(lo, hAt(xy[k], xy[k + 1])); ring.push(new THREE.Vector2(xy[k], xy[k + 1])); }
    ring.pop(); // laatste = eerste
    if (ring.length < 3) return false;
    const base = PP.length / 3;
    for (const v of ring) PP.push(v.x - O[0], lo + 0.3, -(v.y - O[1]));
    for (const t of THREE.ShapeUtils.triangulateShape(ring, [])) PI.push(base + t[0], base + t[1], base + t[2]);
    return false;
  });
  if (PI.length) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(PP, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(PP.length).map((_, k) => k % 3 === 1 ? 1 : 0), 3));
    g.setIndex(PI); g.computeBoundingSphere();
    add('water', new THREE.Mesh(g, LM.water), true, false); // vijvers: blijven (B3)
  }
  yield;
  // rotondes: standaardvorm i.p.v. de OSM-lijn: ronde rijbaan (iets boven de straten, dekt de aansluitingen) + groen middeneiland
  if (V.rounds) {
    const ring = [], isle = [], RS = 40;
    for (const [type, cx, cy, r0] of V.rounds) {
      const big = /^(motorway|trunk|primary|secondary)/.test(type), w = big ? 8 : 6.5, R = Math.min(34, Math.max(w / 2 + 6, Math.round(r0 / 2) * 2));
      const xy = [];
      for (let k = 0; k <= RS + 1; k++) { const a = k / RS * Math.PI * 2; xy.push(cx + Math.cos(a) * R, cy + Math.sin(a) * R); }
      ring.push({ xy, w });
      isle.push([cx, cy, R - w / 2 - 0.3, hf(cx, cy)]);
    }
    addR('wegen', ribbonGeo(ring, 0.8, 1.3, null, hf), LM.round);
    const ig = new THREE.CylinderGeometry(1, 1, 1, 32).translate(0, -0.5, 0), im = new THREE.InstancedMesh(ig, LM.isle, isle.length);
    const m4 = new THREE.Matrix4();
    isle.forEach(([x, y, r, h], i) => im.setMatrixAt(i, m4.makeScale(r, 3, r).setPosition(x - O[0], h + 1.1, -(y - O[1]))));
    im.computeBoundingSphere(); add('wegen', im, true); // als lint: niet in iso (daar schildert iso/ground.js de echte rotondevorm)
  }
  emit('layervak', key); // iso/diorama.js: nieuwe linten afknippen
  shadowDirty = true; redraw();
}
