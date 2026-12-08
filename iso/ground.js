// iso/ground.js — stroom B: eigen grond in iso i.p.v. kaarttegels (keuze design/3_grond.html: Grond 1 Speelgoedmat · Water 2 Schuimrand).
// Data: window.H3D_DATA.ground (tools/build-ground.cjs). Vector i.p.v. plaatjes: de tekencode (paintAll, zelfde als design/3_grond.html paint())
// tekent op een vector-'canvas' (VCtx) dat driehoeken maakt → één mesh voor heel Heerlen (±tientallen MB i.p.v. ±21–85 MB per vak).
// Per beeld tekent de GPU die mesh van bovenaf in één doel ter grootte van het scherm (gPass, vóór de scène); het terrein leest daar zijn kleur
// op wereldpositie (uGrVP). Altijd scherp, geheugen vast. Patronen (gras, maaistrepen, bloemetjes, streepjeslijnen) rekent de shader uit.
// Water: kleur-sleutel in het doel + schuimrand uit buur-monsters (grWat), geen masker per vak meer.
(() => {
  const H = typeof H3D !== 'undefined' ? H3D : null; // H3D = top-level const in kern/basis.js (niet op window)
  const GD0 = () => ({ q: 0.5, land: [], bgt: [], area: [], pitch: [], line: [], cross: [], crop: [], park: [], grave: [] });
  const GD = window.H3D_DATA?.ground || (H?.VAK && ((window.H3D_DATA ||= {}).ground = GD0())); // fase 2: zonder data/ground.js (alleen per vak) een lege
  // fase 2 (B2): grond van één vak uit c.vak (ground-secties + bgt-vlakken, globale volgnummers in landN); null = geen vak-data → globale GD
  const vakGD = c => { if (!H.VAK || !c?.vak) return null; const v = c.vak, g = Object.assign(GD0(), v.ground || {}); g.bgt = v.bgt?.land || []; return g; };
  if (!H || !GD) return;
  // Wegen-index (bomen niet op wegen): H.roadNear(x, y, marge) = ligt RD-punt binnen halve breedte + marge (+ berm/extra per soort) van een weg/pad/spoor?
  // Lui gebouwd uit de ruwe lijnen (GD.line wordt na het bouwen van de grond leeggemaakt → referentie RAW vasthouden tot de index er is).
  {
    let RAW = GD.line, IDX = null; const CELL = 40;
    const EXTRA = { snelweg: 6, autoweg: 4, hoofd: 3, weg: 2.5, straat: 2, erfweg: 1.5, dienst: 1.5, spoor: 2.5, tram: 1.5, fiets: 1, zand: 1, pad: 0.5, voet: 0.5, stoep: 0 };
    const SEEN = new Set(); // fase 2: lijnnummers (ground.lineN) die al in de index zitten
    const build = () => { IDX ||= new Map(); if (RAW && !H.VAK) add(RAW); RAW = null; };
    H.on('vak', (i, j, v) => { const g = v.ground; if (!g?.line) return; IDX ||= new Map(); add(g.line, g.lineN, g.q); }); // fase 2: wegen per vak erbij (blijven: klein)
    const add = (list, N, q = GD.q || 0.5) => {
      const O = H.areaInfo?.origin; if (!O) return;
      for (let n = 0; n < list.length; n++) {
        if (N) { if (SEEN.has(N[n])) continue; SEEN.add(N[n]); }
        const [c, w, br, d] = list[n];
        if (c === 'beek' || br) continue; // beek = water; brug = ligt erboven
        const hw = (ST.hw[c]?.berm || 0) + (EXTRA[c] ?? 1), half = w / 20 + hw;
        let x = 0, y = 0, px = 0, py = 0;
        for (let k = 0; k < d.length; k += 2) {
          x += d[k]; y += d[k + 1]; const ax = O[0] + x * q, ay = O[1] + y * q;
          if (k) { // stuk px,py → ax,ay in elke cel die het (met halve breedte) raakt
            const s = [px, py, ax, ay, half, w / 20];
            const e = half + 3, i0 = Math.floor((Math.min(px, ax) - e) / CELL), i1 = Math.floor((Math.max(px, ax) + e) / CELL), j0 = Math.floor((Math.min(py, ay) - e) / CELL), j1 = Math.floor((Math.max(py, ay) + e) / CELL); // +3 = ruimte voor marge bij opvragen
            for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const key = i * 65536 + j; let L = IDX.get(key); if (!L) IDX.set(key, L = []); L.push(s); }
          }
          px = ax; py = ay;
        }
      }
    };
    H.roadNear = (x, y, m = 0, bare = false) => { // m ≤ 3; bare = alleen de weg zelf (zonder berm/extra), voor houtwallen langs de weg
      if (!IDX) build();
      const L = IDX.get(Math.floor(x / CELL) * 65536 + Math.floor(y / CELL)); if (!L) return false;
      for (const [ax, ay, bx, by, hx, hb] of L) {
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        const ex = ax + dx * t - x, ey = ay + dy * t - y, r = (bare ? hb : hx) + m;
        if (ex * ex + ey * ey < r * r) return true;
      }
      return false;
    };
  }
  // Watermasker (regel gebruiker: waar water is staan geen bomen). H.waterNear(x, y, m) = RD-punt binnen ±m meter van water?
  // Raster 2 m in tegels van 40 m (alleen tegels met water). Bronnen: grond-water (vlakken, beken met breedte, BRP-sloten/poelen), BGT-water (komt na het
  // eerste beeld), OSM-vijvers/-beken uit layers (Geleenbeek 5,2 m breed = iso/groen.js), later erbij via H.waterAdd (grachten iso/kastelen.js).
  // H.treesDry(im): bomen (InstancedMesh, wereldcoördinaten, im.full = alle bomen) die in water staan plat maken (schaal 0); opnieuw zodra er water bijkomt.
  {
    const RES = 2, NT = 20, T = new Map(), q = GD.q || 0.5, MARGIN = 1.5, WW = { river: 8, canal: 6, stream: 2.5, ditch: 1.4, drain: 1.4 };
    let SRC = { area: (GD.area || []).filter(a => a[0] === 'water'), line: (GD.line || []).filter(l => l[0] === 'beek'), crop: (GD.crop || []).filter(c => c[0] === 13) }; // crop 13 = water (sloot/poel, build-ground CROPS)
    let ready = false, bgtDone = false, layDone = false; const DRY = new Set(), WAIT = [];
    const mark = (cx, cy) => { const i = Math.floor(cx / NT), j = Math.floor(cy / NT), k = i * 65536 + j; let t = T.get(k); if (!t) T.set(k, t = new Uint8Array(NT * NT)); t[(cy - j * NT) * NT + cx - i * NT] = 1; };
    const wet = (x, y) => { const cx = Math.floor(x / RES), cy = Math.floor(y / RES), i = Math.floor(cx / NT), j = Math.floor(cy / NT), t = T.get(i * 65536 + j); return !!t && t[(cy - j * NT) * NT + cx - i * NT] === 1; };
    function fill(rings) { // even-odd scanline over alle ringen (gaten/binnenring vallen weg), celmiddens
      let y0 = Infinity, y1 = -Infinity; for (const r of rings) for (let k = 1; k < r.length; k += 2) { y0 = Math.min(y0, r[k]); y1 = Math.max(y1, r[k]); }
      for (let cy = Math.floor(y0 / RES); cy * RES <= y1; cy++) {
        const y = (cy + 0.5) * RES, xs = [];
        for (const r of rings) for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) { const ya = r[b + 1], yb = r[a + 1]; if ((ya <= y) !== (yb <= y)) xs.push(r[b] + (y - ya) / (yb - ya) * (r[a] - r[b])); }
        xs.sort((p, s) => p - s);
        for (let k = 0; k + 1 < xs.length; k += 2) for (let cx = Math.ceil(xs[k] / RES - 0.5); (cx + 0.5) * RES <= xs[k + 1]; cx++) mark(cx, cy);
      }
    }
    function line(r, half) { // band met halve breedte (+ halve cel: smalle sloten vallen niet tussen de celmiddens door)
      const e = half + RES * 0.5;
      for (let k = 0; k + 3 < r.length; k += 2) {
        const ax = r[k], ay = r[k + 1], dx = r[k + 2] - ax, dy = r[k + 3] - ay, l2 = dx * dx + dy * dy;
        for (let cy = Math.floor((Math.min(ay, ay + dy) - e) / RES); cy * RES <= Math.max(ay, ay + dy) + e; cy++) for (let cx = Math.floor((Math.min(ax, ax + dx) - e) / RES); cx * RES <= Math.max(ax, ax + dx) + e; cx++) {
          const px = (cx + 0.5) * RES, py = (cy + 0.5) * RES, t = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0, ex = ax + dx * t - px, ey = ay + dy * t - py;
          if (ex * ex + ey * ey <= e * e) mark(cx, cy);
        }
      }
    }
    const dec = (d, O) => { const a = new Float64Array(d.length); let x = 0, y = 0; for (let k = 0; k < d.length; k += 2) { x += d[k]; y += d[k + 1]; a[k] = O[0] + x * q; a[k + 1] = O[1] + y * q; } return a; };
    function more() { // later binnenkomende bronnen; true = er kwam water bij
      const O = H.areaInfo.origin; let ch = false;
      const B = window.H3D_DATA.bgt?.land;
      if (H.VAK) return WAIT.length ? (WAIT.splice(0).forEach(add), true) : false; // fase 2: water komt per vak (H.on('vak') hieronder)
      if (!bgtDone && B) { bgtDone = true; for (const [c, rs] of B) if (c === 'water') { fill(rs.map(d => dec(d, O))); ch = true; } }
      const L = H.layerData;
      if (!layDone && L) { layDone = true; ch = true; for (const [, r] of L.ponds || []) fill([r]); for (const [nm, cls, r] of L.water || []) line(r, /^Geleenbeek$/.test(nm) ? 2.6 : (WW[cls] || 2.5) / 2); }
      while (WAIT.length) { add(WAIT.shift()); ch = true; }
      return ch;
    }
    function build() {
      const O = H.areaInfo?.origin; if (!O) return false;
      if (H.VAK) SRC = { area: [], crop: [], line: [] };
      for (const [, rs] of SRC.area) fill(rs.map(d => dec(d, O)));
      for (const [, rs] of SRC.crop) fill(rs.map(d => dec(d, O)));
      for (const [, w, , d] of SRC.line) line(dec(d, O), w / 20); // w in dm
      SRC = null; ready = true; more(); return true;
    }
    const add = o => { if (o.rings) fill(o.rings); else line(o.line, o.half); };
    H.waterNear = (x, y, m = MARGIN) => {
      if (!ready && !build()) return false;
      if (wet(x, y)) return true; if (!m) return false;
      const d = m * 0.7071;
      return wet(x + m, y) || wet(x - m, y) || wet(x, y + m) || wet(x, y - m) || wet(x + d, y + d) || wet(x - d, y + d) || wet(x + d, y - d) || wet(x - d, y - d);
    };
    function dry(im, bb) {
      const O = H.areaInfo?.origin; if (!O || !im.instanceMatrix) return 0;
      const a = im.instanceMatrix.array, n = Math.min(im.full ?? im.count, a.length / 16); let ch = 0;
      for (let i = 0; i < n; i++) {
        const o = i * 16; if (a[o + 5] === 0) continue; // al plat
        const x = a[o + 12] + O[0], y = O[1] - a[o + 14];
        if (bb && (x < bb[0] - 4 || x > bb[2] + 4 || y < bb[1] - 4 || y > bb[3] + 4)) continue;
        if (H.waterNear(x, y)) { for (const k of [0, 1, 2, 4, 5, 6, 8, 9, 10]) a[o + k] = 0; ch++; }
      }
      if (ch) im.instanceMatrix.needsUpdate = true;
      return ch;
    }
    const redo = bb => { let n = 0; for (const im of DRY) n += dry(im, bb); if (n) { H.shadowDirty?.(); H.redraw?.(); } };
    H.treesUndry = im => { DRY.delete(im); }; // B3: vak ontladen → bomen niet meer bijhouden
    H.treesDry = im => { if (!im) return; DRY.add(im); if (dry(im)) H.redraw?.(); };
    H.waterAdd = o => { // {rings: [vlakke RD-ringen]} (even-odd: buiten + binnen = band) of {line: vlakke RD-lijn, half}
      if (!ready && !build()) { WAIT.push(o); return; }
      add(o); let bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (const r of o.rings || [o.line]) for (let k = 0; k < r.length; k += 2) bb = [Math.min(bb[0], r[k]), Math.min(bb[1], r[k + 1]), Math.max(bb[2], r[k]), Math.max(bb[3], r[k + 1])];
      const e = o.half || 0; redo([bb[0] - e, bb[1] - e, bb[2] + e, bb[3] + e]);
    };
    window.addEventListener('h3d-bgt', () => { if (ready && more()) redo(); });
    const WSEEN = new Set(); // fase 2: water per vak ('sectie.veld#N' al toegevoegd)
    H.on('vak', (i, j, v) => {
      const O = H.areaInfo.origin, nw = (id, N, n) => { if (!N) return true; const k = id + N[n]; if (WSEEN.has(k)) return false; WSEEN.add(k); return true; };
      const os = [], g = v.ground || {}, gq = g.q || 0.5, dq = (d, q) => { const a = new Float64Array(d.length); let x = 0, y = 0; for (let k = 0; k < d.length; k += 2) { x += d[k]; y += d[k + 1]; a[k] = O[0] + x * q; a[k + 1] = O[1] + y * q; } return a; };
      (g.area || []).forEach((a, n) => { if (a[0] === 'water' && nw('a', g.areaN, n)) os.push({ rings: a[1].map(d => dq(d, gq)) }); });
      (g.crop || []).forEach((a, n) => { if (a[0] === 13 && nw('c', g.cropN, n)) os.push({ rings: a[1].map(d => dq(d, gq)) }); });
      (g.line || []).forEach((l, n) => { if (l[0] === 'beek' && nw('l', g.lineN, n)) os.push({ line: dq(l[3], gq), half: l[1] / 20 }); });
      const b = v.bgt; (b?.land || []).forEach((a, n) => { if (a[0] === 'water' && nw('b', b.landN, n)) os.push({ rings: a[1].map(d => dq(d, b.q || 0.5)) }); });
      const L = v.layers || {};
      (L.ponds || []).forEach((p, n) => { if (nw('p', L.pondsN, n)) os.push({ rings: [p[1]] }); });
      (L.water || []).forEach((w, n) => { if (nw('w', L.waterN, n)) os.push({ line: w[2], half: /^Geleenbeek$/.test(w[0]) ? 2.6 : (WW[w[1]] || 2.5) / 2 }); });
      if (!os.length) return;
      if (!ready && !build()) { WAIT.push(...os); return; }
      let bb = [Infinity, Infinity, -Infinity, -Infinity];
      for (const o of os) { add(o); const e = o.half || 0; for (const r of o.rings || [o.line]) for (let k = 0; k < r.length; k += 2) bb = [Math.min(bb[0], r[k] - e), Math.min(bb[1], r[k + 1] - e), Math.max(bb[2], r[k] + e), Math.max(bb[3], r[k + 1] + e)]; }
      redo(bb); // één keer per vak
    });
    H.on('layers', () => { if (ready && more()) redo(); });
  }
  if (window.H3D_DATA.bgt) GD.bgt = window.H3D_DATA.bgt.land; // BGT-vlakken (tools/build-bgt.cjs): wat de grond echt is; OSM-land blijft eronder (wonen/werk onder erf en panden)

  // ---------- stijl Speelgoedmat ----------
  // basispalet (suggestie 8, kern/palet.js PALETS → H.pal): hoofdvlakken afgeleid van 12 kleuren; bijzondere vlakken (heide, werk, sport…) houden een eigen tint
  const { P, mx, sh } = H.pal || { P: { grond: '#e7dfcc', gras: '#9fd27e', bos: '#6fae5f', akker: '#e8d58a', water: '#5aa9d6', weg: '#a4a7ad', pad: '#e0d3b9', gevel: '#f2dcb6', dakR: '#c95f48', dakO: '#d08a52' }, mx: (a) => a, sh: (a) => a };
  const ST = {
    base: P.grond,
    land: { akker: [P.akker, mx(P.akker, P.gras, 0.25), mx(P.akker, P.dakO, 0.2), mx(P.akker, P.gras, 0.15)], erf: mx(P.pad, P.akker, 0.15), weide: sh(P.gras, 0.08), gras: P.gras, park: sh(P.gras, -0.06), boomgaard: mx(P.gras, P.bos, 0.15),
      tuin: sh(P.gras, 0.2), sport: sh(P.gras, 0.05), speel: mx(P.pad, P.akker, 0.35), kerkhof: mx(P.bos, P.weg, 0.5), wonen: mx(P.grond, P.gevel, 0.3), werk: '#e2dbe6', winkel: '#efd9cf', industrie: '#d9d6df', bouw: '#dccaa6',
      heide: '#c9aecb', struik: mx(P.gras, P.bos, 0.2), bos: P.bos, spoorterrein: mx(P.pad, P.weg, 0.35) },
    area: { plein: mx(P.pad, P.grond, 0.3), asfalt: sh(P.weg, -0.05), fietsvlak: mx(P.dakR, P.weg, 0.25), parkeren: sh(P.weg, 0.04), water: P.water, zwembad: sh(P.water, 0.12), baan: mx(P.dakR, P.dakO, 0.3), perron: mx(P.pad, P.weg, 0.4) },
    line: { snelweg: sh(P.weg, -0.2), hoofd: sh(P.weg, -0.14), weg: sh(P.weg, -0.07), straat: P.weg, erfweg: mx(P.weg, P.pad, 0.5), dienst: sh(P.weg, 0.06), voet: P.pad, pad: P.pad,
      stoep: mx(P.pad, P.weg, 0.25), fiets: mx(P.dakR, P.weg, 0.15), zand: mx(P.akker, P.pad, 0.5), beek: P.water, spoor: '#9a8f84', tram: '#a59c92' },
    // BGT (tools/build-bgt.cjs): erf en rijbanen zitten er niet in (= OSM-land / OSM-linten)
    bgt: { tegels: mx(P.pad, P.grond, 0.5), stenen: mx(P.pad, P.weg, 0.4), klinkers: '#c9a08a', asfalt: P.weg, grind: mx(P.pad, P.akker, 0.2), zand: mx(P.akker, P.pad, 0.4), gras: P.gras, weide: sh(P.gras, 0.08),
      heesters: mx(P.gras, P.bos, 0.5), bos: P.bos, akker: P.akker, boomgaard: mx(P.gras, P.bos, 0.15), heide: '#c9aecb', moeras: mx(P.gras, P.water, 0.25), water: P.water,
      tuin: sh(P.gras, 0.2) }, // tuin = BGT-erf in een woonwijk (achter-/voortuinen)
    grind: mx(P.pad, P.akker, 0.2), // grindpaden begraafplaats
    graveBlots: ['#8b8a6c', '#b2ae94', '#7e8a72', '#a49a7c'], gravePlot: '#8f957d', // kerkhof Verwilderd (design/12_begraafplaats.html)
    pitch: { gras: '#8cc96a', kunstgras: '#5fae5a', hard: '#6f93a8', gravel: '#c8653f', zand: '#e1c993', beton: '#c9c6c0' },
    // velden BRP (tools/build-ground.cjs CROPS): [vulkleur (zomer), soort]. Soort 1/2 = gras(+bloemen), 0 = vlak, ≥ 8 = gewas-shader GMAT (rijen + seizoen)
    crop: [['#a9d585', 1], ['#e3c76b', 8], ['#619d40', 9], ['#6fae4a', 10], ['#7cae55', 11], ['#ccbb6c', 12], ['#9fca78', 13], ['#9ac476', 14], ['#99c273', 15],
      ['#b4cf86', 2], ['#7fb262', 1], ['#6fae5f', 1], ['#93c27a', 2], [P.water, 0]], // laatste = water (sleutel grWat)
    berm: ['#a9d585', 6.5], // grasberm langs het spoor: kleur, halve breedte (m) vanaf de hartlijn (ballast 3 m ligt erover)
    chalk: '#ffffff', mow: 0.06, rails: '#5c544c', bridge: '#5f574e',
    // oude lint-look (kern/lagen.js): [wegdek, stoeprand]; erf/voetgangers zachter. extra = lint was iets breder dan de OSM-breedte, kerb = deel binnen de stoeprand (26/32)
    rib: { street: { hoofd: ['#8f9196', '#c4c1bb'], weg: ['#8f9196', '#c4c1bb'], straat: ['#8f9196', '#c4c1bb'], erfweg: ['#b3aea6', '#d6d2ca'], voet: ['#b3aea6', '#d6d2ca'] },
      extra: 0.6, kerb: 26 / 32, berm: '#c9c4ba', asphalt: '#3d3f45', paint: '#fbfaf5',
      railW: 6, ballast: '#a49c90', sleeper: '#6e5a48', rail: '#4d4f55',
      round: ['#8a8c91', '#e2dfd8'], isle: '#8cc46c', ink: '#3a332e' },
    // wegen-ontwerp (design/10_wegen.html): Wegen 1 Belijnd asfalt · Fietspaden 4 Zacht terracotta · Rotondes 4 Grafisch wit · Stoepen 2 Volgens OSM · Zebrapaden 3 Per soort
    road: { asp: '#56595f', aspSoft: '#9a948b', walk: '#e2dcd1', walkEdge: '#9a9389', bike: '#d39a86', isle: '#f3eee4',
      bikeX: '#b8574a', paint: '#fbfaf5' },
    // snelweg (A76/A79) en autoweg (N-weg, OSM trunk): donker ZOAB met korrel, grasberm, eigen markering (kantstreep, stroken 3/9, blokmarkering bij invoegen)
    hw: { snelweg: { asp: '#35383d', berm: 3.5, R: 14 }, autoweg: { asp: '#45484d', berm: 1.6, R: 9 } },
  };
  // verharde berm/verkeerseiland/transitie (tools/build-bgt.cjs bermOf) = zelfde kleur als het wegdek ernaast (0.13.2: was P.weg = lichtgrijze vlekken)
  Object.assign(ST.bgt, { wegberm: ST.road.asp, wegberm_a: ST.hw.autoweg.asp, wegberm_s: ST.hw.snelweg.asp });

  // ---------- grondkleuren live (0.14, design/28_grondkleuren.html): elke ST-kleur krijgt een paletplek ('#rrggbb~n'; parseInt in mixH/shade/hex3 stopt bij '~').
  // Mesh bewaart n (aC.x, vlag 2 in aK.y), GMAT leest de kleur uit uPal → kleur wijzigen = direct zichtbaar. ?grondoud = oud (kleur ingebakken).
  // GRONDPALET = standaard-afwijkingen (plak hier de tekst van 'Kopieer' uit het menu of de ontwerppagina).
  const GRONDPALET = {};
  // ontwerp 30 A Zondagochtend (v0.18; ?no30 = oud): groen in 2 tinten (gras/bos), warme lichte bestrating, één parkeer- en één grondkleur.
  // Groepering op sleutelnaam + oorspronkelijke kleur; water, wegdek, fietspad, spoor, heide en graanvelden blijven. GRONDPALET gaat voor.
  const NO30 = new URLSearchParams(location.search).has('no30');
  const G30 = { gras: '#86c95e', bos: '#4f9e4c', pave: '#e8dcc6', park: '#c9c6c0', grond: '#efe6d4' };
  const rust30 = (k, orig) => {
    if (NO30 || /water|zwembad|beek|^rib\.|asp|snelweg|autoweg|hoofd|bike|fiets|klinkers|baan|heide|spoor|rails|ballast|sleeper|tram|bridge|chalk|paint|graveBlots/.test(k)) return null;
    const n = parseInt(orig.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255, groen = g > r + 8 && g > b + 8;
    if (k === 'base' || /wonen$/.test(k)) return G30.grond;
    if (/parkeren/.test(k)) return G30.park;
    if (/stoep|tegels|stenen|plein|walk|perron|grind|zand|speel|erf$|\.pad$|\.voet$|isle$/.test(k) && !groen) return G30.pave;
    if (/^crop\.(1|5)\./.test(k)) return null; // graan/geel gewas
    return groen ? (/bos|heesters|struik|kerkhof/.test(k) || 0.3 * r + 0.59 * g + 0.11 * b < 140 ? G30.bos : G30.gras) : null;
  };
  const PALQ = !new URLSearchParams(location.search).has('grondoud');
  const GK = { keys: [], orig: [], def: [], cur: [], slot: new Map(), tex: null };
  const GK_LINK = { 'bgt.water': 'area.water', 'crop.13.0': 'area.water', 'line.beek': 'area.water' }; // water = één kleur (grWat herkent water aan uGrW1/uGrW2)
  const HEX6 = /^#[0-9a-f]{6}$/i;
  if (PALQ) {
    ST.road.bike = ST.area.fietsvlak = '#b54538'; ST.road.bikeX = '#9e332b'; // fietsrood: was een vaste vervanging in GMAT (BIKE1–3), nu gewoon de paletkleur
    let saved = {}; try { saved = JSON.parse(localStorage.getItem('h3d.grond') || '{}') || {}; } catch (e) { /* leeg */ }
    const leaves = [], walk = (o, p) => { for (const k of Object.keys(o)) { const v = o[k], key = p ? p + '.' + k : k; if (typeof v === 'string' && HEX6.test(v)) leaves.push([o, k, key, v.toLowerCase()]); else if (v && typeof v === 'object') walk(v, key); } };
    walk(ST, '');
    for (const [o, k, key, v] of leaves) {
      if (GK_LINK[key] || GK.keys.length >= 256) continue;
      const i = GK.keys.length, d = HEX6.test(GRONDPALET[key] || '') ? GRONDPALET[key].toLowerCase() : rust30(key, v) || v, c = HEX6.test(saved[key] || '') ? saved[key].toLowerCase() : d;
      GK.keys.push(key); GK.orig.push(v); GK.def.push(d); GK.cur.push(c); GK.slot.set(key, i); o[k] = c + '~' + i;
    }
    for (const [o, k, key] of leaves) { const i = GK.slot.get(GK_LINK[key]); if (i != null) { GK.slot.set(key, i); o[k] = GK.cur[i] + '~' + i; } }
    const a = new Uint8Array(256 * 4);
    GK.cur.forEach((c, i) => { const n = parseInt(c.slice(1), 16); a.set([n >> 16, n >> 8 & 255, n & 255, 255], 4 * i); });
    GK.tex = new THREE.DataTexture(a, 256, 1); GK.tex.needsUpdate = true; // RGBA u8, Nearest (standaard), sRGB-waarden ongewijzigd (zoals aC)
  }
  const RANK = { snelweg: 6, autoweg: 5, hoofd: 4, weg: 3, straat: 2, erfweg: 1, voet: 0 }; // rijbanen (rest = paden/spoor); op-/afrit telt als 3 (rk)

  // ---------- data → features per vak (absolute RD) ----------
  let KM = 1000, BY = null; // BY: 'i_j' → { land, area, pitch, line, wat }
  const M = 40; // marge rond het vak (lijnen/randen die erin steken)

  // iso/straat.js (design/21 § 3): rijbanen (stoepranden) + oversteken (zebraborden) bewaren vóór GD.line/cross geleegd worden
  const KEEP_RD = { hoofd: 1, weg: 1, straat: 1, erfweg: 1, dienst: 1 }; H.KEEP_RD = KEEP_RD; // iso/straat.js (fase 2: stoepranden per vak)
  function keepStreet() { if (GD.lineKeep) return; GD.lineKeep = GD.line.filter(l => KEEP_RD[l[0]] && !l[2]); GD.crossKeep = GD.cross || []; }
  // ---------- data → één lijst voor heel het gebied (absolute RD) ----------
  let ALL = null;
  function prep() {
    if (ALL) return ALL;
    ALL = prepGD(GD);
    GD.landKeep = GD.land.filter(l => l[0] === 'kerkhof' || l[0] === 'park' || l[0] === 'gras'); // iso/props.js (laadt na het eerste beeld, 96) leest deze nog
    keepStreet();
    GD.land = GD.bgt = GD.area = GD.pitch = GD.line = GD.cross = []; // ruwe data niet meer nodig
    return ALL;
  }
  // gd → lijsten in absolute RD (zonder bij-effecten; fase 2: ook per vak, gd = c.vak.ground + bgt-vlakken, n = globaal volgnummer via landN)
  function prepGD(GD) {
    const A = H.areaInfo, O = A.origin, q = GD.q || 0.5;
    const ALL = { land: [], bgt: [], area: [], pitch: [], line: [], cross: [], jn: [], isl: [], crop: [] };
    ALL.park = GD.park || []; ALL.grave = GD.grave || []; // vakindeling/begraafplaats-rijen: blijven in GD staan (iso/props.js zet er auto's/stenen op)
    const dec = d => { const a = new Float64Array(d.length); let x = 0, y = 0; for (let k = 0; k < d.length; k += 2) { x += d[k]; y += d[k + 1]; a[k] = O[0] + x * q; a[k + 1] = O[1] + y * q; } return a; };
    GD.land.forEach(([c, rs], n) => ALL.land.push({ c, rs: rs.map(dec), n: GD.landN ? GD.landN[n] : n }));
    (GD.bgt || []).forEach(([c, rs]) => ALL.bgt.push({ c, rs: rs.map(dec) }));
    GD.area.forEach(([c, rs]) => ALL.area.push({ c, rs: rs.map(dec) }));
    (GD.crop || []).forEach(([c, rs, a]) => ALL.crop.push({ c, rs: rs.map(dec), a: a / 1000 })); // GD.crop blijft (iso/farm.js)
    GD.pitch.forEach(([c, rs, surf, box]) => ALL.pitch.push({ c, rs: rs.map(dec), surf, box }));
    const S = [];
    GD.line.forEach(([c, w, br, d, fl = 0]) => { const f = { c, w: w / 10, br, dead: 0, a: dec(d), sw: ST.hw[c] ? 0 : fl & 3, ring: !!(fl & 4), link: !!(ST.hw[c] && fl & 8), lanes: ST.hw[c] ? fl >> 4 & 15 : 0 }; ALL.line.push(f); if (RANK[c] != null && !br) S.push(f); });
    (GD.cross || []).forEach(([k, bike, d]) => ALL.cross.push({ k, bike, a: dec(d) }));
    const BRK = new Set(); for (const f of ALL.line) if (f.br && RANK[f.c] != null) for (const e of [0, f.a.length - 2]) BRK.add(Math.round(f.a[e] * 2) + ',' + Math.round(f.a[e + 1] * 2));
    ALL.jn = junctions(S, BRK); ALL.isl = islands(S); ALL.med = H.noMed ? [] : medians(S);
    return ALL;
  }
  // kruisingen: knooppunten met ≥ 3 armen (gedeelde punten + eindpunt midden op een ander lijnstuk). Per knoop: hoogste rang/breedte, rotonde?
  function junctions(S, BRK) {
    const key = (x, y) => Math.round(x * 2) + ',' + Math.round(y * 2), NODES = new Map();
    const node = (x, y) => { const k = key(x, y); let n = NODES.get(k); if (!n) NODES.set(k, n = { x, y, arms: [] }); return n; };
    const arm = (n, f, x1, y1, k, s) => { const dx = x1 - n.x, dy = y1 - n.y, L = Math.hypot(dx, dy) || 1; n.arms.push({ f, dx: dx / L, dy: dy / L, L, k, s }); }; // k = punt-index van de knoop in f, s = richting (±1)
    const G = new Map(), gk = (x, y) => Math.floor(x / 20) + ',' + Math.floor(y / 20);
    for (const f of S) {
      const a = f.a, n = a.length / 2;
      for (let k = 0; k < n; k++) { const nd = node(a[2 * k], a[2 * k + 1]); if (k > 0) arm(nd, f, a[2 * k - 2], a[2 * k - 1], k, -1); if (k < n - 1) arm(nd, f, a[2 * k + 2], a[2 * k + 3], k, 1); }
      for (let k = 0; k < n - 1; k++) { const g = gk((a[2 * k] + a[2 * k + 2]) / 2, (a[2 * k + 1] + a[2 * k + 3]) / 2); if (!G.has(g)) G.set(g, []); G.get(g).push([f, k]); }
    }
    for (const f of S) for (const e of [0, f.a.length / 2 - 1]) {
      const x = f.a[2 * e], y = f.a[2 * e + 1], nd = NODES.get(key(x, y)); if (nd.arms.length !== 1) continue;
      const gx = Math.floor(x / 20), gy = Math.floor(y / 20);
      found: for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [g, k] of G.get((gx + i) + ',' + (gy + j)) || []) {
        if (g === f) continue;
        const ax = g.a[2 * k], ay = g.a[2 * k + 1], bx = g.a[2 * k + 2], by = g.a[2 * k + 3], vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1;
        const t = Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L2));
        if (Math.hypot(ax + vx * t - x, ay + vy * t - y) < 0.8) { arm(nd, g, ax, ay, -1, 0); arm(nd, g, bx, by, -1, 0); break found; } // midden op een stuk: geen index
      }
      if (nd.arms.length === 1 && !(BRK && BRK.has(key(x, y)))) f.dead |= e ? 2 : 1; // doodlopend (niet op een brug aansluitend) → recht afkappen i.p.v. rond kopje (gebruiker 0.9.2-test4)
    }
    const out = [], rk = f => f.link ? 3 : RANK[f.c];
    for (const n of NODES.values()) {
      if (n.arms.length === 2) { // aansluiting kop-aan-kop: alleen bij een breedtesprong (→ taps verloop in paintAll)
        const [a, b] = n.arms; if (a.f === b.f || Math.abs(a.f.w - b.f.w) < 0.6) continue;
        n.taper = true;
      } else if (n.arms.length < 3) continue;
      n.arms.sort((p, q) => Math.atan2(p.dy, p.dx) - Math.atan2(q.dy, q.dx)); // tegen de klok in → buren voor afgeronde hoeken
      n.maxR = Math.max(...n.arms.map(a => rk(a.f))); n.maxW = Math.max(...n.arms.map(a => a.f.w + (ST.hw[a.f.c] ? 0 : ST.rib.extra))); n.ring = n.arms.some(a => a.f.ring);
      n.hw = n.arms.some(a => ST.hw[a.f.c]); n.bb = [n.x, n.y, n.x, n.y]; out.push(n);
    }
    return out;
  }
  // gescheiden rijbanen (twee evenwijdige OSM-lijnen van dezelfde soort, ≥ weg) met een smalle tussenruimte: die strook dichtsmeren met asfalt
  // → één brede weg i.p.v. twee wegen met elk een rand (gebruiker 0.9.2-test4). Per lijnstuk: midden → dichtstbijzijnde evenwijdige stuk van de andere rijbaan;
  // vierhoek hartlijn ↔ hartlijn. Gat = ruimte tussen de asfaltranden (straat ≤ 6 m, snelweg/autoweg ≤ 4 m). ?nomed = uit
  function medians(S) {
    const RD = ST.rib, HW = ST.hw, aw = f => HW[f.c] ? f.w : (f.w + RD.extra) * RD.kerb, G = new Map(), gk = (x, y) => Math.floor(x / 25) + ',' + Math.floor(y / 25), out = [];
    const C = S.filter(f => RANK[f.c] >= 3 && !f.ring);
    for (const f of C) for (let k = 0; k < f.a.length / 2 - 1; k++) { const g = gk((f.a[2 * k] + f.a[2 * k + 2]) / 2, (f.a[2 * k + 1] + f.a[2 * k + 3]) / 2); if (!G.has(g)) G.set(g, []); G.get(g).push([f, k]); }
    const proj = (g, k, px, py) => { const a = g.a, ax = a[2 * k], ay = a[2 * k + 1], vx = a[2 * k + 2] - ax, vy = a[2 * k + 3] - ay, t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1))); return [ax + vx * t, ay + vy * t]; };
    for (const f of C) for (let k = 0; k < f.a.length / 2 - 1; k++) {
      const a = f.a, ax = a[2 * k], ay = a[2 * k + 1], bx = a[2 * k + 2], by = a[2 * k + 3], L = Math.hypot(bx - ax, by - ay); if (L < 1) continue;
      const dx = (bx - ax) / L, dy = (by - ay) / L, mx = (ax + bx) / 2, my = (ay + by) / 2, gx = Math.floor(mx / 25), gy = Math.floor(my / 25);
      let best = null, bd = 1e9;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [g, q] of G.get((gx + i) + ',' + (gy + j)) || []) {
        if (g === f || g.c !== f.c || g.link !== f.link) continue;
        const ga = g.a, ex = ga[2 * q + 2] - ga[2 * q], ey = ga[2 * q + 3] - ga[2 * q + 1], el = Math.hypot(ex, ey); if (el < 1) continue;
        if (Math.abs(dx * ex + dy * ey) / el < 0.966) continue; // ≤ 15° (rijrichting maakt niet uit)
        const [px, py] = proj(g, q, mx, my), d = Math.hypot(px - mx, py - my), gap = d - aw(f) / 2 - aw(g) / 2;
        if (gap <= 0.05 || gap > (HW[f.c] ? 4 : 6) || Math.abs((px - mx) * dx + (py - my) * dy) > 0.5 || d >= bd) continue; // recht ernaast, niet ervoor/erachter
        bd = d; best = [g, q];
      }
      if (!best) continue;
      const [g, q] = best, p0 = proj(g, q, ax, ay), p1 = proj(g, q, bx, by);
      out.push({ f, p: [ax, ay, bx, by, p1[0], p1[1], p0[0], p0[1]] });
    }
    return out;
  }
  // rotondes: OSM-stukken met junction=roundabout aan elkaar rijgen → gesloten ring (straal ≥ 6 m) = eiland in de echte vorm
  function islands(S) {
    const k1 = (x, y) => Math.round(x) + ',' + Math.round(y), left = S.filter(f => f.ring), out = [];
    while (left.length) {
      let ch = Array.from(left.shift().a), grown = true;
      while (grown && !(ch.length > 6 && k1(ch[0], ch[1]) === k1(ch.at(-2), ch.at(-1)))) {
        grown = false;
        const i = left.findIndex(p => k1(p.a[0], p.a[1]) === k1(ch.at(-2), ch.at(-1)));
        if (i >= 0) { ch = ch.concat(Array.from(left[i].a).slice(2)); left.splice(i, 1); grown = true; continue; }
        const j = left.findIndex(p => k1(p.a.at(-2), p.a.at(-1)) === k1(ch[0], ch[1]));
        if (j >= 0) { ch = Array.from(left[j].a).slice(0, -2).concat(ch); left.splice(j, 1); grown = true; }
      }
      if (ch.length < 8 || k1(ch[0], ch[1]) !== k1(ch.at(-2), ch.at(-1))) continue;
      const n = ch.length / 2 - 1; let cx = 0, cy = 0, r = 0;
      for (let k = 0; k < n; k++) { cx += ch[2 * k]; cy += ch[2 * k + 1]; } cx /= n; cy /= n;
      for (let k = 0; k < n; k++) r += Math.hypot(ch[2 * k] - cx, ch[2 * k + 1] - cy); r /= n;
      if (r >= 6) out.push({ a: ch, cx, cy, r, bb: [cx - r, cy - r, cx + r, cy + r] });
    }
    return out;
  }
  let X0 = 0, Y0 = 0;
  const path = (x, rs) => { x.beginPath(); for (const a of rs) { x.moveTo(a[0] - X0, a[1] - Y0); for (let k = 2; k < a.length; k += 2) x.lineTo(a[k] - X0, a[k + 1] - Y0); x.closePath(); } };
  const pick = (v, n) => Array.isArray(v) ? v[(n * 7919) % v.length] : v;
  const shade = (hex, k) => { const n = parseInt(hex.slice(1), 16); const f = v => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`; };
  // grasvlakken minder leeg: zachte vlekken licht/donker (maaipatroon, droge plekken), dichtbij grasplukjes en in weides/parken wat bloemetjes
  const GRASSY = { gras: 1, weide: 1, park: 1, sport: 1, kerkhof: 1, tuin: 1, boomgaard: 1, struik: 1, heesters: 1 };
  const FLOWERS = { weide: 1, park: 1, tuin: 1 };
  // parkeervakken (witte U-lijnen, fijn) + grindpaden begraafplaats; data [cx2, cy2, hoek·1000, …] zie tools/build-ground.cjs layoutPark/layoutGrave
  function parkGrave(x, F) {
    const O = H.areaInfo.origin, q = GD.q;
    x.lineCap = 'butt';
    // kerkhof Verwilderd (design/12_begraafplaats.html): vlekken + grafvak achter elke steen. Kleuren vooraf gemengd (geen alfa nodig)
    const inR = (px, py, r) => { let o = false; for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) if ((r[a + 1] > py) !== (r[b + 1] > py) && px < (r[b] - r[a]) * (py - r[a + 1]) / (r[b + 1] - r[a + 1]) + r[a]) o = !o; return o; };
    const edR = (px, py, r) => { let m = Infinity; for (let a = 0, b = r.length - 2; a < r.length; b = a, a += 2) { const ax = r[b], ay = r[b + 1], dx = r[a] - ax, dy = r[a + 1] - ay, t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1))); m = Math.min(m, Math.hypot(px - ax - t * dx, py - ay - t * dy)); } return m; };
    const mixH = (h1, h2, t) => { const a = parseInt(h1.slice(1), 16), b = parseInt(h2.slice(1), 16), f = s => Math.round(((a >> s) & 255) * (1 - t) + ((b >> s) & 255) * t); return `rgb(${f(16)},${f(8)},${f(0)})`; };
    const KHs = [], seen = new Set();
    for (const f of F.land) if (f.c === 'kerkhof') { const r = f.rs[0], key = Math.round(r[0]) + ',' + Math.round(r[1]) + ',' + r.length; if (!seen.has(key)) { seen.add(key); KHs.push(f.rs); } }
    const inKH = (px, py, e) => KHs.some(rs => inR(px, py, rs[0]) && !rs.slice(1).some(h => inR(px, py, h)) && (!e || edR(px, py, rs[0]) >= e));
    let bs = 11; const br = () => ((bs = (bs * 16807) % 2147483647) / 2147483647);
    const ell = (px, py, rx, ry, rot) => { x.beginPath(); const c = Math.cos(rot), s = Math.sin(rot); for (let k = 0; k < 10; k++) { const a = k / 10 * 6.283, u = Math.cos(a) * rx, v = Math.sin(a) * ry; x.lineTo(px + u * c - v * s - X0, py + u * s + v * c - Y0); } x.closePath(); x.fill(); };
    x.kind = 1;
    for (const rs of KHs) {
      const r = rs[0]; bs = 11 + Math.abs(Math.round(r[0] * 7 + r[1] * 13)) % 2147483000; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (let k = 0; k < r.length; k += 2) { x0 = Math.min(x0, r[k]); x1 = Math.max(x1, r[k]); y0 = Math.min(y0, r[k + 1]); y1 = Math.max(y1, r[k + 1]); }
      const n = (x1 - x0) * (y1 - y0) / 100;
      for (let i = 0; i < n; i++) {
        const px = x0 + br() * (x1 - x0), py = y0 + br() * (y1 - y0), rad = 3 + br() * 11, sq = 0.6 + br() * 0.5, rot = br() * 3, bc = ST.graveBlots[i % ST.graveBlots.length];
        if (!inR(px, py, r) || edR(px, py, r) < rad * 0.8) continue;
        x.fillStyle = mixH(bc, ST.land.kerkhof, 0.5); ell(px, py, rad, rad * sq, rot);
        x.fillStyle = bc; ell(px, py, rad * 0.6, rad * 0.6 * sq, rot);
      }
    }
    // grafvakken: zelfde posities als iso/props.js stonesOf (dichtheid 2, tussenrij), vak 0,9 × 2 m achter de steen (+v)
    x.fillStyle = ST.gravePlot;
    for (const g of F.grave) {
      const an = g[2] / 1000, c = Math.cos(an), s = Math.sin(an), cx = O[0] + g[0] * q, cy = O[1] + g[1] * q, sp = g[3] / 10, R = g[4];
      const vs = [...new Set(R.filter((_, k) => k % 3 === 1))].sort((p, r2) => p - r2), has = new Set(vs); let D = Infinity;
      for (let k = 1; k < vs.length; k++) D = Math.min(D, vs[k] - vs[k - 1]);
      for (let k = 0; k + 2 < R.length; k += 3) {
        const rows = [[R[k + 1], 0]]; if (D >= 7 && has.has(R[k + 1] + D)) rows.push([R[k + 1] + D / 2, 1]);
        for (const [v2, tus] of rows) for (let i = 0; i <= (R[k + 2] - 1) * 2; i++) {
          const u = R[k] / 2 + i * sp / 2, v = v2 / 2, sx = cx + u * c - v * s, sy = cy + u * s + v * c;
          if (tus && !inKH(sx, sy, 2.5)) continue;
          x.beginPath();
          for (const [du, dv] of [[-0.45, 0.1], [0.45, 0.1], [0.45, 2.1], [-0.45, 2.1]]) x.lineTo(sx + du * c - dv * s - X0, sy + du * s + dv * c - Y0);
          x.closePath(); x.fill();
        }
      }
    }
    x.kind = 0;
    for (const g of F.grave) {
      const c = Math.cos(g[2] / 1000), s = Math.sin(g[2] / 1000), cx = O[0] + g[0] * q, cy = O[1] + g[1] * q, P = g[5];
      x.beginPath();
      for (let k = 0; k < P.length; k += 3) { const v = P[k] * q; [P[k + 1], P[k + 2]].forEach((u2, i) => { const u = u2 * q, px = cx + u * c - v * s - X0, py = cy + u * s + v * c - Y0; i ? x.lineTo(px, py) : x.moveTo(px, py); }); }
      x.lineWidth = 2; x.strokeStyle = ST.grind; x.stroke();
    }
    x.fine = 1; x.lineWidth = 0.12; x.strokeStyle = ST.road.paint; x.globalAlpha = 0.9;
    for (const g of F.park) {
      const c = Math.cos(g[2] / 1000), s = Math.sin(g[2] / 1000), cx = O[0] + g[0] * q, cy = O[1] + g[1] * q, R = g[3];
      const pt = (u, v, mv) => { const px = cx + u * c - v * s - X0, py = cy + u * s + v * c - Y0; mv ? x.moveTo(px, py) : x.lineTo(px, py); };
      x.beginPath();
      for (let k = 0; k < R.length; k += 3) {
        const u0 = R[k] / 2, vf = R[k + 1] / 2, n = Math.abs(R[k + 2]), vb = vf + Math.sign(R[k + 2]) * 5;
        pt(u0, vf, 1); pt(u0, vb); pt(u0 + n * 2.5, vb); pt(u0 + n * 2.5, vf);
        for (let i = 1; i < n; i++) { pt(u0 + i * 2.5, vf, 1); pt(u0 + i * 2.5, vb); }
      }
      x.stroke();
    }
    x.fine = 0; x.globalAlpha = 1; x.lineCap = 'round';
  }
  function pitchLines(x, f) {
    const r = f.box; if (!r) return;
    const O = H.areaInfo.origin, [cx, cy, L, W, ang] = r, sp = f.c;
    x.save(); x.translate(O[0] + cx - X0, O[1] + cy - Y0); x.rotate(ang);
    x.strokeStyle = ST.chalk; x.lineWidth = 0.55; x.globalAlpha = 0.9;
    const box = (u, v, w, h) => x.strokeRect(u - w / 2, v - h / 2, w, h);
    const line = (u0, v0, u1, v1) => { x.beginPath(); x.moveTo(u0, v0); x.lineTo(u1, v1); x.stroke(); };
    const circ = (u, v, rr, a0 = 0, a1 = Math.PI * 2) => { x.beginPath(); x.arc(u, v, rr, a0, a1); x.stroke(); };
    if (sp === 'soccer' && L > 25) {
      const m = Math.min(3, L * 0.03), l = L - 2 * m, w = W - 2 * m, kl = Math.min(1, l / 100), kw = Math.min(1, w / 64);
      box(0, 0, l, w); line(0, -w / 2, 0, w / 2); circ(0, 0, 9.15 * Math.min(kl, kw));
      for (const sd of [-1, 1]) {
        const e = sd * l / 2;
        box(e - sd * 16.5 * kl / 2, 0, 16.5 * kl, Math.min(w, 40.3 * kw)); box(e - sd * 5.5 * kl / 2, 0, 5.5 * kl, 18.3 * kw);
        x.lineWidth = 1.2; line(e + sd * 0.8, -3.66 * kw, e + sd * 0.8, 3.66 * kw); x.lineWidth = 0.55;
      }
    } else if (sp === 'tennis') {
      const n = Math.max(1, Math.round(W / 17)), k = Math.min(1.1, (L - 4) / 23.77, (W / n - 3) / 10.97);
      for (let c = 0; c < n; c++) {
        x.save(); x.translate(0, (c - (n - 1) / 2) * W / n); x.scale(k, k);
        box(0, 0, 23.77, 10.97); line(-11.885, -4.115, 11.885, -4.115); line(-11.885, 4.115, 11.885, 4.115);
        line(-6.4, -4.115, -6.4, 4.115); line(6.4, -4.115, 6.4, 4.115); line(-6.4, 0, 6.4, 0);
        x.strokeStyle = '#3a3530'; x.lineWidth = 0.4; line(0, -6, 0, 6); x.restore();
      }
    } else if (sp === 'basketball') {
      const k = Math.min(1, L / 28, W / 15); x.scale(k, k);
      box(0, 0, 28, 15); line(0, -7.5, 0, 7.5); circ(0, 0, 1.8);
      for (const sd of [-1, 1]) { box(sd * (14 - 2.9), 0, 5.8, 4.9); circ(sd * 12.4, 0, 6.75, sd > 0 ? Math.PI * 0.6 : -Math.PI * 0.4, sd > 0 ? Math.PI * 1.4 : Math.PI * 0.4); }
    } else if (sp === 'field_hockey') {
      const m = 2, l = L - 2 * m, w = W - 2 * m;
      box(0, 0, l, w); line(0, -w / 2, 0, w / 2); line(-l / 4, -w / 2, -l / 4, w / 2); line(l / 4, -w / 2, l / 4, w / 2);
      circ(-l / 2, 0, Math.min(14.6, w / 3), -Math.PI / 2, Math.PI / 2); circ(l / 2, 0, Math.min(14.6, w / 3), Math.PI / 2, Math.PI * 1.5);
    } else if (!/equestrian|boules|skateboard|chess/.test(sp)) box(0, 0, L - 2, W - 2);
    x.restore();
  }
  function pitchSurf(f) {
    const s = f.surf, P = ST.pitch;
    if (s && P[s]) return P[s];
    if (f.c === 'tennis') return P.gravel; if (f.c === 'equestrian') return P.zand; if (/boules/.test(f.c)) return P.zand;
    if (/skateboard|basketball|chess/.test(f.c)) return P.beton; if (f.c === 'field_hockey') return P.kunstgras;
    return P.gras;
  }
  const isWat = f => f.c === 'water' || f.c === 'zwembad';
  // vormpjes voor markering (RD-m, canvas al geschaald)
  const quad = (x, p, col) => { x.beginPath(); x.moveTo(p[0] - X0, p[1] - Y0); for (let k = 2; k < p.length; k += 2) x.lineTo(p[k] - X0, p[k + 1] - Y0); x.closePath(); x.fillStyle = col; x.fill(); };
  const rect = (x, cx, cy, ux, uy, lu, ln, col) => { const nx = -uy, ny = ux, a = lu / 2, b = ln / 2; quad(x, [cx - ux * a - nx * b, cy - uy * a - ny * b, cx + ux * a - nx * b, cy + uy * a - ny * b, cx + ux * a + nx * b, cy + uy * a + ny * b, cx - ux * a + nx * b, cy - uy * a + ny * b], col); };
  // haaientanden over breedte wid; punt (dx,dy) wijst naar wie voorrang moet geven
  function teeth(x, cx, cy, dx, dy, wid) {
    const nx = -dy, ny = dx, n = Math.max(1, Math.floor(wid / 0.75));
    for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * 0.75, bx = cx + nx * o, by = cy + ny * o; quad(x, [bx - nx * 0.25, by - ny * 0.25, bx + nx * 0.25, by + ny * 0.25, bx + dx * 0.6, by + dy * 0.6], ST.road.paint); }
  }
  const scaleRing = (I, rr) => { const o = [], k = rr / I.r; for (let i = 0; i < I.a.length; i += 2) o.push(I.cx + (I.a[i] - I.cx) * k, I.cy + (I.a[i + 1] - I.cy) * k); return o; };
  // rotondes "Grafisch wit": echte vorm uit OSM, licht eiland met inktrand + witte binnenstreep. Rijbaan = de ringstraten zelf.
  function islands2D(x, F) {
    for (const I of F.isl) {
      const ri = I.r - 7.6 / 2 - 0.2;
      x.fillStyle = ST.road.isle; path(x, [scaleRing(I, ri)]); x.fill(); x.strokeStyle = ST.rib.ink; x.lineWidth = 0.48; x.stroke();
      x.fine = 1; const a = scaleRing(I, I.r - 7.6 / 2 + 0.55); x.beginPath(); x.moveTo(a[0] - X0, a[1] - Y0); for (let k = 2; k < a.length; k += 2) x.lineTo(a[k] - X0, a[k + 1] - Y0); x.lineWidth = 0.15; x.strokeStyle = ST.road.paint; x.stroke(); x.fine = 0;
    }
  }
  // oversteken "Per soort": zebra voor voetgangers (ook onbekend), rode fietsoversteek met blokken, met lichten = alleen blokjeslijnen, ongemarkeerd = niets
  function zebras(x, F) {
    const P = ST.road.paint;
    for (const c of F.cross) {
      const a = c.a, ax = a[0], ay = a[1], bx = a.at(-2), by = a.at(-1), len = Math.hypot(bx - ax, by - ay); if (len < 2) continue;
      const ux = (bx - ax) / len, uy = (by - ay) / len, nx = -uy, ny = ux;
      if (c.bike) { rect(x, (ax + bx) / 2, (ay + by) / 2, ux, uy, len, 2.6, ST.road.bikeX); for (let t = 0.25; t < len; t += 1) for (const s of [-1.5, 1.5]) rect(x, ax + ux * t + nx * s, ay + uy * t + ny * s, ux, uy, 0.45, 0.45, P); }
      else if (c.k === 'l') { for (let t = 0.25; t < len; t += 0.8) for (const s of [-1.5, 1.5]) rect(x, ax + ux * t + nx * s, ay + uy * t + ny * s, ux, uy, 0.4, 0.4, P); }
      else if (c.k !== 'g') for (let t = 0.5; t < len - 0.2; t += 1) rect(x, ax + ux * t, ay + uy * t, ux, uy, 0.5, 3, P);
    }
  }

  // ---------- tekenen: alles in schilder-volgorde (zelfde als design/3_grond.html paint()) ----------
  // Breedtes die op het canvas van de resolutie afhingen (Math.max(w, 1,6 · px)) → minPx: de shader maakt de lijn ver weg minstens zoveel texels breed.
  // fine = 1 → pas vanaf ±1 texel/m (was: vanaf 1024 px/km). Generator: bouwt in stukjes (yield), zie startBuild.
  function* paintAll(x, F) {
    let w = 0; const Y = () => (++w & 31) === 0;
    x.lineJoin = x.lineCap = 'round';
    const B = F.bgt.length > 0; // met BGT: OSM-land alleen als onderlaag (geen gras-/bloempatroon) en kerkhof er weer bovenop
    for (const f of F.land) { x.fillStyle = pick(ST.land[f.c] || ST.base, f.n); x.kind = !B && GRASSY[f.c] ? (FLOWERS[f.c] ? 2 : 1) : 0; path(x, f.rs); x.fill('evenodd'); if (Y()) yield; }
    for (const f of F.bgt) { x.fillStyle = ST.bgt[f.c] || ST.base; x.kind = GRASSY[f.c] ? (FLOWERS[f.c] ? 2 : 1) : 0; path(x, f.rs); x.fill('evenodd'); if (Y()) yield; }
    if (B) for (const f of F.land) if (f.c === 'kerkhof') { x.fillStyle = ST.land.kerkhof; x.kind = 1; path(x, f.rs); x.fill('evenodd'); }
    // velden (BRP): gewas per perceel; grote eerst, smalle landschapselementen (heg, houtwal, graft, sloot) erbovenop
    for (const f of F.crop) { const [col, k] = ST.crop[f.c] || ST.crop[5]; x.fillStyle = col; x.kind = k; x.dir = [Math.cos(f.a), Math.sin(f.a)]; path(x, f.rs); x.fill('evenodd'); if (Y()) yield; }
    // grasbermen langs het spoor (geen brug, niet op spoorterrein/station): strook ±ST.berm[1] m, ballast komt er later overheen
    {
      const off = (a, d) => { const o = [], n = a.length / 2; for (let k = 0; k < n; k++) { const p = Math.max(0, k - 1), q = Math.min(n - 1, k + 1); let dx = a[q * 2] - a[p * 2], dy = a[q * 2 + 1] - a[p * 2 + 1]; const L = Math.hypot(dx, dy) || 1; o.push(a[k * 2] - dy / L * d, a[k * 2 + 1] + dx / L * d); } return o; };
      const ST8 = F.land.filter(f => f.c === 'spoorterrein').map(f => ({ r: f.rs[0], b: bbR(f.rs[0]) }));
      const inSt = (px, py) => ST8.some(o => px >= o.b[0] && px <= o.b[2] && py >= o.b[1] && py <= o.b[3] && pip(px, py, o.r));
      x.fillStyle = ST.berm[0]; x.kind = 2;
      for (const f of F.line) {
        if (f.c !== 'spoor' || f.br) continue;
        const a = f.a, runs = []; let cur = [];
        for (let k = 0; k < a.length; k += 2) { if (inSt(a[k], a[k + 1])) { if (cur.length >= 4) runs.push(cur); cur = []; } else cur.push(a[k], a[k + 1]); }
        if (cur.length >= 4) runs.push(cur);
        for (const r of runs) {
          const L = off(r, ST.berm[1]), R = off(r, -ST.berm[1]), ring = L.slice();
          for (let k = R.length - 2; k >= 0; k -= 2) ring.push(R[k], R[k + 1]);
          path(x, [ring]); x.fill('nonzero');
        }
        if (Y()) yield;
      }
    }
    x.kind = 0;
    for (const f of F.area) {
      if (isWat(f)) continue;
      x.fillStyle = ST.area[f.c] || ST.base; path(x, f.rs); x.fill('evenodd');
      if (f.c === 'baan') { x.strokeStyle = ST.chalk; x.lineWidth = 0.3; x.stroke(); }
      if (Y()) yield;
    }
    for (const f of F.pitch) {
      const mow = /gras/.test(f.surf || 'gras') && f.box && !/tennis|equestrian|boules|basketball|skateboard|chess/.test(f.c);
      x.fillStyle = pitchSurf(f); x.kind = mow ? 3 : 0; if (mow) { const a = f.box[4] + Math.PI / 2; x.dir = [Math.cos(a), Math.sin(a)]; }
      path(x, f.rs); x.fill('evenodd'); x.kind = 0;
      pitchLines(x, f); if (Y()) yield;
    }
    for (const f of F.area) if (isWat(f)) { x.fillStyle = ST.area[f.c]; path(x, f.rs); x.fill('evenodd'); }
    // B2: look Strakke lijn — rand om gras en water (lijnsoort 30: GMAT toont hem alleen bij uCl, ?no16b2 = uit). Randen die twee vlakken van dezelfde groep delen niet.
    {
      const q = v => Math.round(v * 10), ek = (a, k, m) => { const i = q(a[k]) + ',' + q(a[k + 1]), j = q(a[m]) + ',' + q(a[m + 1]); return i < j ? i + ';' + j : j + ';' + i; };
      const edgeRuns = rss => {
        const N = new Map(), out = [];
        for (const rs of rss) for (const a of rs) for (let k = 0, n = a.length; k < n; k += 2) { const e = ek(a, k, (k + 2) % n); N.set(e, (N.get(e) || 0) + 1); }
        for (const rs of rss) for (const a of rs) {
          let cur = null; const n = a.length;
          for (let k = 0; k < n; k += 2) { const m = (k + 2) % n; if (N.get(ek(a, k, m)) === 1) { if (!cur) cur = [a[k], a[k + 1]]; cur.push(a[m], a[m + 1]); } else if (cur) { out.push(cur); cur = null; } }
          if (cur) out.push(cur);
        }
        return out;
      };
      const gr = (B ? F.bgt : F.land).filter(f => GRASSY[f.c]).map(f => f.rs), wa = F.area.filter(isWat).map(f => f.rs);
      x.skind = 30; x.strokeStyle = ST.rib.ink; x.lineWidth = 0.45; x.minPx = 1.2;
      for (const a of [...edgeRuns(gr), ...edgeRuns(wa)]) { x.beginPath(); x.moveTo(a[0] - X0, a[1] - Y0); for (let k = 2; k < a.length; k += 2) x.lineTo(a[k] - X0, a[k + 1] - Y0); x.stroke(); if (Y()) yield; }
      x.skind = 0; x.minPx = 0;
    }
    parkGrave(x, F); yield;
    // lijnen: beken, wegen, spoor, rotondes; bruggen als laatste (met donkere rand)
    const stroke = (f, wd, col, mp = 0) => { const a = f.a; x.beginPath(); x.moveTo(a[0] - X0, a[1] - Y0); for (let k = 2; k < a.length; k += 2) x.lineTo(a[k] - X0, a[k + 1] - Y0); x.lineWidth = wd; x.minPx = mp; x.strokeStyle = col; x.stroke(); x.minPx = 0; };
    const offset = (a, d) => { // polylijn d m opzij (links +), hoeken via gemiddelde normaal
      const o = [], n = a.length / 2;
      for (let k = 0; k < n; k++) {
        const p = Math.max(0, k - 1), q = Math.min(n - 1, k + 1);
        let dx = a[q * 2] - a[p * 2], dy = a[q * 2 + 1] - a[p * 2 + 1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
        o.push(a[k * 2] - dy * d, a[k * 2 + 1] + dx * d);
      }
      return { a: o };
    };
    const RT = ST.rib, RD = ST.road, HW = ST.hw, ink = 0.3, IK = 1.6 + 1.2; // inkt 0,3 m per kant; ver weg wegdek ≥ 1,6 texel + inkt ≥ 0,6 texel per kant
    const rk = f => f.link ? 3 : RANK[f.c], isRd = f => RT.street[f.c] || HW[f.c];
    const wOf = f => HW[f.c] ? f.w : f.w + RT.extra, aw = f => HW[f.c] ? f.w : wOf(f) * RT.kerb;
    const asp = f => HW[f.c] ? HW[f.c].asp : RANK[f.c] >= 1 ? RD.asp : RD.aspSoft;
    // lagen van een rijbaan: 0 inkt, 1 stoeprand (snelweg: wegdek), 2 wegdek → halve breedte, kleur, soort (23 = ZOAB-korrel)
    const half = (f, l) => l === 0 ? wOf(f) / 2 + ink : l === 1 ? wOf(f) / 2 : aw(f) / 2;
    const colOf = (f, l) => l === 0 ? RT.ink : l === 1 && !HW[f.c] ? RT.street[f.c][1] : asp(f);
    const kindOf = (f, l) => l > 0 && HW[f.c] ? 23 : 0;
    const minOf = l => l === 0 ? IK : 1.6;
    // stuk van een lijn vanaf de knoop (arm: punt k, richting s) over len m; zonder index (T-aansluiting midden op een stuk) = recht
    const head = (n, A, len) => {
      const o = [n.x, n.y], a = A.f.a, m = a.length / 2;
      if (A.k < 0) { o.push(n.x + A.dx * len, n.y + A.dy * len); return o; }
      let px = n.x, py = n.y, left = len;
      for (let k = A.k + A.s; k >= 0 && k < m && left > 0; k += A.s) {
        const qx = a[2 * k], qy = a[2 * k + 1], L = Math.hypot(qx - px, qy - py);
        if (L >= left) { o.push(px + (qx - px) * left / L, py + (qy - py) * left / L); break; }
        o.push(qx, qy); left -= L; px = qx; py = qy;
      }
      return o;
    };
    // afgeronde hoek tussen arm A en de volgende arm B (tegen de klok in) voor laag l; middelpunt uit de inktlaag → alle lagen concentrisch
    const fillet = (n, A, B, l, R0) => {
      const cr = A.dx * B.dy - A.dy * B.dx; let th = Math.atan2(cr, A.dx * B.dx + A.dy * B.dy); if (th < 0) th += Math.PI * 2;
      if (th > 2.6 || th < 0.06) return null;
      const nax = -A.dy, nay = A.dx, nbx = -B.dy, nby = B.dx, ha = half(A.f, 0), hb = half(B.f, 0), la = half(A.f, l), lb = half(B.f, l);
      const lim = HW[A.f.c] && HW[B.f.c] ? 60 : Math.min(A.k < 0 ? 1e9 : A.L, B.k < 0 ? 1e9 : B.L, 35), det = -(nax * nby - nay * nbx);
      for (let R = R0; R > 0.7; R *= 0.6) {
        const a1 = ha + R, b1 = hb + R, p0 = (a1 * -nby - nay * b1) / det, p1 = (nax * b1 - a1 * -nbx) / det;
        const ta = p0 * A.dx + p1 * A.dy, tb = p0 * B.dx + p1 * B.dy; if (ta <= 0 || tb <= 0 || ta > lim || tb > lim) continue;
        const cx = n.x + p0, cy = n.y + p1, ra = a1 - la, rb = b1 - lb; // afstand middelpunt → rand van laag l
        let a0 = Math.atan2(-nay, -nax), d = Math.atan2(nby, nbx) - a0; d = ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
        const o = [n.x, n.y], st = Math.max(2, Math.ceil(Math.abs(d) / 0.2));
        for (let i = 0; i <= st; i++) { const t = i / st, r = ra + (rb - ra) * t, an = a0 + d * t; o.push(cx + Math.cos(an) * r, cy + Math.sin(an) * r); }
        return { o, ta, tb };
      }
      return null;
    };
    const fil = (x2, pts, col, kd) => { x2.kind = kd; quad(x2, pts, col); x2.kind = 0; };
    // knoop-vormen voor laag l: afgeronde hoeken (≥ 3 armen) of taps verloop (2 armen, breedtesprong)
    const nodeShapes = (n, l) => {
      if (n.taper) {
        const [p, q] = n.arms, [A, B] = p.f.w >= q.f.w ? [p, q] : [q, p], ha = half(A.f, l), hb = half(B.f, l);
        const T = Math.min(B.k < 0 ? 40 : B.L, Math.max(6, 7 * (ha - hb))), nx = -B.dy, ny = B.dx, ex = n.x + B.dx * T, ey = n.y + B.dy * T;
        fil(x, [n.x + nx * ha, n.y + ny * ha, ex + nx * hb, ey + ny * hb, ex - nx * hb, ey - ny * hb, n.x - nx * ha, n.y - ny * ha], colOf(A.f, l), kindOf(A.f, l));
        return;
      }
      const R0 = n.hw ? Math.max(...n.arms.map(a => HW[a.f.c] ? HW[a.f.c].R : 5)) : 5;
      for (let i = 0; i < n.arms.length; i++) {
        const A = n.arms[i], B = n.arms[(i + 1) % n.arms.length], F2 = fillet(n, A, B, l, R0); if (!F2) continue;
        const lo = rk(A.f) <= rk(B.f) ? A.f : B.f, hi = lo === A.f ? B.f : A.f, f = l === 1 ? lo : hi; // stoeprand loopt door van de kleinere weg, wegdek van de grotere
        fil(x, F2.o, colOf(f, l), kindOf(f, l));
      }
    };
    for (const br of [0, 1]) {
      const L = F.line.filter(f => f.br === br && (!br || H.brPaint || f.c === 'beek' || f.c === 'zand')), J = br ? [] : F.jn; // bruggen = 3D (iso/bridges.js; niet beek/zand)
      if (br) for (const f of L) if (f.c !== 'beek') stroke(f, (isRd(f) ? wOf(f) : f.w) + 2.2, ST.bridge);
      for (const f of L) if (f.c === 'beek') stroke(f, f.w, ST.line.beek, 1.6);
      // grasberm langs snelweg/autoweg (vóór paden en stoepen, die liggen er dan bovenop)
      if (!br) { x.skind = 1; for (const f of L) if (HW[f.c] && !f.link) stroke(f, f.w + 2 * HW[f.c].berm, ST.land.gras); x.skind = 0; }
      yield;
      for (const f of L) { if (/^(beek|spoor|tram|fiets|stoep)$/.test(f.c) || isRd(f)) continue; stroke(f, f.w, ST.line[f.c] || ST.line.pad, 1.2); if (Y()) yield; }
      for (const f of L) if (f.c === 'stoep') { const sw = Math.max(f.w, 1.8); stroke(f, sw + 0.35, RD.walkEdge); stroke(f, sw, RD.walk); }
      const S = L.filter(f => RT.street[f.c]), RR = L.filter(isRd), M = L.filter(f => HW[f.c]);
      for (const f of S) if (f.sw) {
        const d = (f.w + RT.extra) / 2 + 0.9;
        for (const [bit, o] of [[1, d], [2, -d]]) if (f.sw & bit) { const g = offset(f.a, o); stroke(g, 2.15, RD.walkEdge); stroke(g, 1.8, RD.walk); }
      }
      yield;
      for (const f of L) if (f.c === 'fiets') stroke(f, f.w * 0.85, RD.bike, 1.02);
      // alle rijbanen (straten, autoweg, snelweg, op-/afritten) samen per laag: eerst alle randen, dan stoepranden, dan wegdek → aansluitingen lopen in elkaar over
      for (let l = 0; l < 3; l++) {
        for (const f of RR) { if (l === 1 && HW[f.c]) continue; x.skind = kindOf(f, l); x.noCap = f.dead; stroke(f, half(f, l) * 2, colOf(f, l), minOf(l) * (l === 2 && !HW[f.c] ? RT.kerb : 1)); if (Y()) yield; }
        x.skind = 0; x.noCap = 0;
        if (l === 2 && !br) for (const m of F.med || []) fil(x, m.p, asp(m.f), kindOf(m.f, 2)); // gescheiden rijbanen: tussenstrook asfalt (zie medians)
        for (const n of J) nodeShapes(n, l);
        yield;
      }
      // markering (fijn): straten kantstrepen + middenstreep op doorgaande wegen
      x.fine = 1;
      for (const f of S) if (RANK[f.c] >= 3 && aw(f) >= 5) { x.noCap = f.dead; stroke(f, aw(f) - 0.7, RD.paint); stroke(f, aw(f) - 0.98, asp(f)); } x.noCap = 0;
      x.lineCap = 'butt'; x.setLineDash([3, 6]); for (const f of S) if (RANK[f.c] >= 3) stroke(f, 0.15, RD.paint);
      for (const f of S) if (RANK[f.c] === 2 && aw(f) >= 5.5) stroke(f, 0.12, RD.paint); // middenstreep woonstraten (design/23 wegen)
      x.setLineDash([]);
      // snelweg/autoweg: doorgetrokken kantstrepen 0,45 m uit de rand, stroken 3 m / gat 9 m (aantal uit OSM lanes, anders breedte / 3,5 m)
      for (const f of M) {
        const e = f.w / 2 - 0.45, nl = f.lanes || Math.max(1, Math.round(f.w / 3.5));
        if (f.w >= 4) for (const d of [e, -e]) stroke(offset(f.a, d), 0.2, RD.paint);
        if (!f.link && nl >= 2) { x.setLineDash([3, 9]); for (let i = 1; i < nl; i++) stroke(offset(f.a, -e + 2 * e * i / nl), 0.15, RD.paint); x.setLineDash([]); }
        if (Y()) yield;
      }
      x.lineCap = 'round';
      // knopen: wegdek nog eens over de kruising (veegt doorlopende strepen weg), dan haaientanden en blokmarkering bij invoegen
      for (const n of J) {
        if (n.taper || n.ring) continue;
        const d = Math.max(...n.arms.map(a => half(a.f, 2))) + 0.4;
        x.lineCap = 'butt'; for (const A of n.arms) { x.skind = kindOf(A.f, 2); const h = head(n, A, n.hw ? Math.min(d, 4) : d); x.beginPath(); x.moveTo(h[0] - X0, h[1] - Y0); for (let k = 2; k < h.length; k += 2) x.lineTo(h[k] - X0, h[k + 1] - Y0); x.lineWidth = half(A.f, 2) * 2; x.strokeStyle = asp(A.f); x.stroke(); }
        x.skind = 0; x.lineCap = 'round';
        nodeShapes(n, 2);
      }
      x.fine = 1;
      for (const n of J) if (!n.taper && n.maxR >= 3 && n.maxR < 5 && !n.ring) for (const a of n.arms) { const r = rk(a.f); if (r < n.maxR && r >= 1) { const d = n.maxW / 2 + 1; teeth(x, n.x + a.dx * d, n.y + a.dy * d, a.dx, a.dy, aw(a.f) - 0.6); } }
      // blokmarkering (1 m / 3 m) langs de hoofdrijbaan waar een op-/afrit invoegt: over de lengte van de afgeronde wig
      x.lineCap = 'butt'; x.setLineDash([1, 3]);
      for (const n of J) if (n.hw && !n.taper) for (let i = 0; i < n.arms.length; i++) {
        const A = n.arms[i]; if (!HW[A.f.c] || A.f.link) continue;
        for (const [B, sd] of [[n.arms[(i + 1) % n.arms.length], 1], [n.arms[(i + n.arms.length - 1) % n.arms.length], -1]]) {
          if (!B.f.link) continue;
          const F2 = sd > 0 ? fillet(n, A, B, 2, HW[A.f.c].R) : fillet(n, B, A, 2, HW[A.f.c].R); if (!F2) continue;
          const len = sd > 0 ? F2.ta : F2.tb, h = head(n, A, len); if (h.length < 4) continue;
          stroke(offset(h, sd * (half(A.f, 2) - 0.45)), 0.4, RD.paint); // links (+) = afrit tegen de klok in naast A
        }
      }
      x.setLineDash([]); x.lineCap = 'round'; x.fine = 0;
      yield;
      // spoor: ballast 6 m, dwarsliggers (2,8 m breed, om de 0,65 m), twee spoorstaven 1,5 m uit elkaar; tram blijft oude stijl
      for (const f of L) if (f.c === 'tram') {
        stroke(f, f.w, ST.line.tram); x.setLineDash([0.3, 0.55]); stroke(f, 2.6, shade(ST.line.tram, 0.7)); x.setLineDash([]);
        x.lineCap = 'butt'; stroke(f, 1.75, ST.rails); stroke(f, 1.2, ST.line.tram); x.lineCap = 'round';
      }
      const R = L.filter(f => f.c === 'spoor');
      for (const f of R) stroke(f, RT.railW + 2 * ink, RT.ink, IK);
      for (const f of R) stroke(f, RT.railW, RT.ballast);
      x.lineCap = 'butt'; x.setLineDash([0.27, 0.38]); for (const f of R) stroke(f, RT.railW * 0.46, RT.sleeper); x.setLineDash([]);
      for (const f of R) for (const d of [-0.75, 0.75]) stroke(offset(f.a, d), 0.19, RT.rail, 0.8);
      x.lineCap = 'round';
      if (!br) { islands2D(x, F); x.fine = 1; zebras(x, F); x.fine = 0; }
      yield;
    }
  }

  // ---------- vector-'canvas': deel van CanvasRenderingContext2D, uitvoer = driehoeken in Buf ----------
  const DASH = { '3,6': [4, 9, 3], '3,9': [5, 12, 3], '0.3,0.55': [6, 0.85, 0.3], '0.27,0.38': [7, 0.65, 0.27], '1,3': [22, 4, 1] }; // [soort, periode, aan] (zelfde tabel in GMAT; 8–21 = velden, 23 = ZOAB-korrel)
  const COL = new Map();
  function rgba(s, ga) {
    let c = COL.get(s);
    if (!c) {
      const t = s.indexOf('~');
      if (t > 0) { const n = +s.slice(t + 1); c = [n & 255, n >> 8, 0, 1]; c.p = 2; } // paletplek (grondkleuren live)
      else if (s[0] === '#') { const n = parseInt(s.slice(1), 16); c = [n >> 16, n >> 8 & 255, n & 255, 1]; }
      else { const m = s.match(/[\d.]+/g).map(Number); c = [m[0], m[1], m[2], m[3] ?? 1]; }
      COL.set(s, c);
    }
    const r = [c[0], c[1], c[2], Math.round(255 * c[3] * ga)]; if (c.p) r.p = c.p; return r;
  }
  // hoekpunt: xy (f32, m t.o.v. origin) · aC kleur sRGB + alfa · aK [soort, fijn, halve breedte dm, minPx·20] · aO richting (i8) · aU afstand langs de lijn (cm)
  function Buf() {
    let cap = 1 << 16, icap = 1 << 17, n = 0, ni = 0;
    let P = new Float32Array(cap * 2), C = new Uint8Array(cap * 4), K = new Uint8Array(cap * 4), O = new Int8Array(cap * 2), U = new Uint16Array(cap), I = new Uint32Array(icap);
    const g = (A, k, m) => { const b = new A.constructor(m * k); b.set(A); return b; };
    return {
      get n() { return n; },
      v(x, y, s, ox, oy, u) {
        if (n === cap) { cap *= 2; P = g(P, 2, cap); C = g(C, 4, cap); K = g(K, 4, cap); O = g(O, 2, cap); U = g(U, 1, cap); }
        P[2 * n] = x; P[2 * n + 1] = y; C.set(s.c, 4 * n);
        K[4 * n] = s.k; K[4 * n + 1] = s.f; K[4 * n + 2] = s.hw; K[4 * n + 3] = s.mp;
        O[2 * n] = Math.round(ox * 127); O[2 * n + 1] = Math.round(oy * 127); U[n] = u; return n++;
      },
      t(a, b, c) { if (ni + 3 > icap) { icap *= 2; I = g(I, 1, icap); } I[ni++] = a; I[ni++] = b; I[ni++] = c; },
      out: () => ({ P: P.slice(0, 2 * n), C: C.slice(0, 4 * n), K: K.slice(0, 4 * n), O: O.slice(0, 2 * n), U: U.slice(0, n), I: I.slice(0, ni), n, ni }),
    };
  }
  const pip = (px, py, a) => { let ins = false; for (let i = 0, j = a.length - 2; i < a.length; j = i, i += 2) { const yi = a[i + 1], yj = a[j + 1]; if ((yi > py) !== (yj > py) && px < (a[j] - a[i]) * (py - yi) / (yj - yi) + a[i]) ins = !ins; } return ins; };
  const bbR = a => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < a.length; k += 2) { if (a[k] < x0) x0 = a[k]; if (a[k] > x1) x1 = a[k]; if (a[k + 1] < y0) y0 = a[k + 1]; if (a[k + 1] > y1) y1 = a[k + 1]; } return [x0, y0, x1, y1]; };
  // even-oneven: ring binnen een oneven aantal andere ringen = gat in de ring die er direct omheen ligt
  function evenOdd(R) {
    if (R.length === 1) return [[R[0], []]];
    const bb = R.map(bbR), inside = (i, j) => { const a = bb[i], b = bb[j]; return a[0] >= b[0] && a[2] <= b[2] && a[1] >= b[1] && a[3] <= b[3] && pip(R[i][0], R[i][1], R[j]); };
    const d = R.map((_, i) => R.reduce((s, _b, j) => s + (j !== i && inside(i, j) ? 1 : 0), 0)), out = new Map();
    R.forEach((a, i) => { if (d[i] % 2 === 0) out.set(i, [a, []]); });
    R.forEach((a, i) => { if (d[i] % 2) for (let j = 0; j < R.length; j++) if (out.has(j) && d[j] === d[i] - 1 && inside(i, j)) { out.get(j)[1].push(a); break; } });
    return [...out.values()];
  }
  const V2 = a => { const o = []; for (let k = 0; k < a.length; k += 2) o.push(new THREE.Vector2(a[k], a[k + 1])); return o; };
  function VCtx(B) {
    let T = [1, 0, 0, 1, 0, 0], subs = [], cur = null; const stack = [];
    const KEYS = ['fillStyle', 'strokeStyle', 'lineWidth', 'lineCap', 'globalAlpha', 'dash', 'fine', 'minPx', 'kind', 'skind', 'dir'];
    const x = { fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'round', globalAlpha: 1, dash: null, fine: 0, minPx: 0, kind: 0, skind: 0, noCap: 0, dir: [1, 0] }; // noCap: bit 1/2 = begin/eind zonder ronde kap (doodlopend) // skind = soort voor lijnen (gras 1, korrel 23)
    const pt = (px, py) => { const X = T[0] * px + T[2] * py + T[4], Y = T[1] * px + T[3] * py + T[5], a = cur.a, m = a.length; if (m && Math.abs(a[m - 2] - X) < 1e-4 && Math.abs(a[m - 1] - Y) < 1e-4) return; a.push(X, Y); };
    const sc = () => Math.sqrt(Math.abs(T[0] * T[3] - T[1] * T[2]));
    function fillRings(R) {
      if (!R.length) return;
      const cc = rgba(x.fillStyle, x.globalAlpha), s = { c: cc, k: x.kind, f: (x.fine ? 1 : 0) | (cc.p || 0), hw: 0, mp: 0 }, [dx, dy] = x.kind === 3 || x.kind >= 8 ? x.dir : [0, 0];
      for (const [outer, holes] of evenOdd(R)) {
        const cont = V2(outer), hv = holes.map(V2);
        let tri; try { tri = THREE.ShapeUtils.triangulateShape(cont, hv); } catch (e) { continue; } // haalt dubbele eindpunten weg (in place)
        const b0 = B.n; for (const p of cont.concat(...hv)) B.v(p.x, p.y, s, dx, dy, 0);
        for (const t of tri) B.t(b0 + t[0], b0 + t[1], b0 + t[2]);
      }
    }
    // lint met ronde hoeken (taartpunten aan de buitenkant) en ronde/platte kappen; aO = eenheidsrichting vanaf de hartlijn → shader kan verbreden
    function ribbon(a, closed, hw) {
      const mp = x.minPx; if (hw <= 0 && !mp) return;
      let n = a.length / 2;
      if (n > 2 && Math.abs(a[0] - a[2 * n - 2]) < 1e-4 && Math.abs(a[1] - a[2 * n - 1]) < 1e-4) { n--; closed = true; }
      if (n < 2) return;
      const cc = rgba(x.strokeStyle, x.globalAlpha), s = { c: cc, k: x.dash ? x.dash[0] : x.skind || 0, f: (x.fine ? 1 : 0) | (cc.p || 0), hw: Math.min(255, Math.round(hw * 10)), mp: Math.min(255, Math.round(mp * 20)) };
      const per = x.dash ? x.dash[1] : 0, round = x.lineCap === 'round', m = closed ? n : n - 1;
      const ucm = (v, b) => Math.min(65535, Math.round((v - b) * 100));
      const fan = (cx, cy, a0, da, uu) => {
        const k = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI / 8))), c0 = B.v(cx, cy, s, 0, 0, uu); let prev = -1;
        for (let i = 0; i <= k; i++) { const an = a0 + da * i / k, ox = Math.cos(an), oy = Math.sin(an), v = B.v(cx + ox * hw, cy + oy * hw, s, ox, oy, uu); if (prev >= 0) B.t(c0, prev, v); prev = v; }
      };
      let u = 0, pdx = 0, pdy = 0, pb = 0, fdx = 0, fdy = 0, have = false;
      const join = (px, py, dx, dy, uu) => {
        const cr = pdx * dy - pdy * dx, an = Math.atan2(cr, pdx * dx + pdy * dy); if (Math.abs(an) < 1e-3) return;
        const a0 = cr > 0 ? Math.atan2(-pdx, pdy) : Math.atan2(pdx, -pdy); // buitenkant: rechts bij een bocht naar links en omgekeerd
        fan(px, py, a0, an, uu);
      };
      for (let i = 0; i < m; i++) {
        const q = (i + 1) % n, ax = a[2 * i], ay = a[2 * i + 1], bx = a[2 * q], by = a[2 * q + 1];
        let dx = bx - ax, dy = by - ay; const L = Math.hypot(dx, dy); if (L < 1e-6) continue; dx /= L; dy /= L;
        const nx = -dy, ny = dx, base = per ? Math.floor(u / per) * per : 0;
        if (have) join(ax, ay, dx, dy, ucm(u, pb));
        else { fdx = dx; fdy = dy; if (round && !closed && !(x.noCap & 1)) fan(ax, ay, Math.atan2(ny, nx), Math.PI, 0); }
        const v0 = B.v(ax + nx * hw, ay + ny * hw, s, nx, ny, ucm(u, base)), v1 = B.v(ax - nx * hw, ay - ny * hw, s, -nx, -ny, ucm(u, base));
        const v2 = B.v(bx + nx * hw, by + ny * hw, s, nx, ny, ucm(u + L, base)), v3 = B.v(bx - nx * hw, by - ny * hw, s, -nx, -ny, ucm(u + L, base));
        B.t(v0, v1, v2); B.t(v2, v1, v3);
        u += L; pdx = dx; pdy = dy; pb = base; have = true;
        if (i === m - 1) {
          if (closed) join(a[0], a[1], fdx, fdy, ucm(u, pb));
          else if (round && !(x.noCap & 2)) fan(bx, by, Math.atan2(-ny, -nx), Math.PI, ucm(u, pb));
        }
      }
    }
    return Object.assign(x, {
      setTransform(a, b, c, d, e, f) { T = [a, b, c, d, e, f]; },
      translate(a, b) { T[4] += T[0] * a + T[2] * b; T[5] += T[1] * a + T[3] * b; },
      rotate(r) { const c = Math.cos(r), s = Math.sin(r), [a, b, cc, d] = T; T[0] = a * c + cc * s; T[1] = b * c + d * s; T[2] = cc * c - a * s; T[3] = d * c - b * s; },
      scale(a, b) { T[0] *= a; T[1] *= a; T[2] *= b; T[3] *= b; },
      save() { stack.push([T.slice(), KEYS.map(k => x[k])]); },
      restore() { const s = stack.pop(); if (s) { T = s[0]; KEYS.forEach((k, i) => { x[k] = s[1][i]; }); } },
      setLineDash(a) { x.dash = a.length ? DASH[a.join(',')] || null : null; },
      beginPath() { subs = []; cur = null; },
      moveTo(px, py) { cur = { a: [], closed: false }; subs.push(cur); pt(px, py); },
      lineTo(px, py) { if (!cur) x.moveTo(px, py); else pt(px, py); },
      closePath() { if (cur) { cur.closed = true; cur = null; } },
      arc(cx, cy, r, a0, a1) {
        const TAU = Math.PI * 2; let d = a1 - a0; d = d >= TAU - 1e-9 ? TAU : ((d % TAU) + TAU) % TAU;
        const rw = r * sc(), st = rw > 0.05 ? Math.min(Math.PI / 4, 2 * Math.acos(Math.max(-1, 1 - 0.03 / rw))) : Math.PI / 2, n = Math.max(2, Math.ceil(d / st));
        for (let i = 0; i <= n; i++) { const a = a0 + d * i / n, px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r; if (!cur) x.moveTo(px, py); else pt(px, py); }
      },
      strokeRect(px, py, w, h) { x.beginPath(); x.moveTo(px, py); x.lineTo(px + w, py); x.lineTo(px + w, py + h); x.lineTo(px, py + h); x.closePath(); x.stroke(); },
      fill() { fillRings(subs.map(s => s.a).filter(a => a.length >= 6)); },
      stroke() { const w = x.lineWidth * sc(); for (const s of subs) if (s.a.length >= 4) ribbon(s.a, s.closed, w / 2); },
    });
  }

  // ---------- grond-pass: mesh van bovenaf in één schermgroot doel (alleen iso) ----------
  const hex3 = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255].map(v => v.toFixed(4)).join(', '); };
  const BIKE1 = hex3(ST.road.bike), BIKE2 = hex3(ST.area.fietsvlak), BIKE3 = hex3(ST.road.bikeX);
  const W1 = hex3(ST.area.water), W2 = hex3(ST.area.zwembad), BASEV = hex3(ST.base);
  const SEAS = ['zomer', 'herfst', 'winter', 'lente'];
  const GT = { uClip: { value: new THREE.Vector4(-1e9, -1e9, 1e9, 1e9) }, uTpm: { value: 1 }, uCl: H.U?.uCl || { value: 0 }, uRgK: { value: 1 }, uSeason: { get value() { return Math.max(0, SEAS.indexOf(H.getSeason?.())); } } }; // velden kleuren mee (kern/palet.js SEASONS)
  if (PALQ) GT.uPal = { value: GK.tex }; // grondkleuren live
  if (H) H.brPaint = new URLSearchParams(location.search).has('brugverf'); // ?brugverf = oud: bruggen ook op de grond schilderen (lag in iso verschoven naast het 3D-dek, over de weg eronder)
  if (H) H.noMed = new URLSearchParams(location.search).has('nomed'); // ?nomed = gescheiden rijbanen niet dichtsmeren (zie medians)
  const NOB2 = new URLSearchParams(location.search).has('no16b2') || !NO30; // geen grondranden in Strakke lijn sinds ontwerp 30 A (?no30 = weer aan, tenzij ?no16b2)
  const GMS = new URLSearchParams(location.search).has('nogmsaa') ? 4 : 0; // ?nogmsaa = oud gedrag (rtG MSAA 4× bij PR<1,5); standaard uit (terrein leest rtG bilineair)
  const NOGD = new URLSearchParams(location.search).has('nogdiscard'); // ?nogdiscard = oud gedrag (discard); anders alfa 0 (materiaal blendt zonder diepte → zelfde beeld, geen TBDR-straf)
  const OLDTRAM = new URLSearchParams(location.search).has('oudspoor'); // ?oudspoor = oud: in Strakke lijn geen spuitsporen (graan egaal)
  // ---------- ?webgpu (stap 7c): GMAT als node-materiaal (TSL) — zelfde rekenwerk als de GLSL hieronder ----------
  // Vertex: vertexNode (grondrand buiten Strakke lijn → buiten beeld), fragment: fragmentNode = ruwe uitvoer (sRGB-waarden, terrein decodeert).
  // uClip per vak via onObjectUpdate (userData.clip), i.p.v. onBeforeRender + uniformsNeedUpdate.
  function gpuGMat() {
    const T = THREE.TSL, f = v => T.float(v), un = o => T.uniform(o.value).onRenderUpdate(() => o.value);
    const FULL = new THREE.Vector4(-1e9, -1e9, 1e9, 1e9), uClip = T.uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => object.userData.clip || FULL);
    const uTpm = un(GT.uTpm), uCl = un(GT.uCl), uRgK = un(GT.uRgK), uSeason = un(GT.uSeason);
    const aC = T.attribute('aC', 'vec4'), aK = T.attribute('aK', 'vec4'), aO = T.attribute('aO', 'vec2'), aU = T.attribute('aU', 'float'), pos = T.positionGeometry.xy;
    const thin = aK.x.lessThan(2.5).or(aK.x.greaterThan(3.5).and(aK.x.lessThan(7.5))).or(aK.x.greaterThan(21.5));
    const p = T.select(thin, pos.add(aO.mul(T.max(0, aK.w.mul(0.025).div(uTpm).sub(aK.z.mul(0.1))))), pos); // minPx
    let vC = aC, vF = aK.y;
    if (PALQ) { const pal = T.texture(GK.tex), pc = pal.load(T.ivec2(T.int(T.floor(aC.x.mul(255).add(0.5))), 0)); // paletplek (grondkleuren live)
      vC = T.select(aK.y.greaterThan(1.5), T.vec4(pc.rgb, aC.a), aC); vF = T.select(aK.y.greaterThan(1.5), aK.y.sub(2), aK.y); }
    const vP = T.varying(p), vD = T.varying(aO), vU = T.varying(aU.div(100)), vKind = T.varying(aK.x), vCv = T.varying(vC), vFine = T.varying(vF);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthTest: false, depthWrite: false, name: 'GMAT' });
    const kill = NOB2 ? aK.x.greaterThan(29.5) : aK.x.greaterThan(29.5).and(uCl.lessThan(0.5)); // B2: grondrand alleen in Strakke lijn
    m.maskNode = T.Fn(() => H.dioCut?.(0) ?? T.bool(true))(); // verzoek B: diorama-uitsnede (iso/diorama.js laadt later → pas bij bouwen opvragen)
    m.vertexNode = T.select(kill, T.vec4(2, 2, 2, 1), T.cameraProjectionMatrix.mul(T.modelViewMatrix).mul(T.vec4(p, 0, 1)));
    const h12 = T.Fn(([q0]) => { const q = T.fract(T.vec3(q0.x, q0.y, q0.x).mul(0.1031)).toVar(); q.addAssign(T.dot(q, q.yzx.add(33.33))); return T.fract(q.x.add(q.y).mul(q.z)); })
      .setLayout({ name: 'gH12', type: 'float', inputs: [{ name: 'q0', type: 'vec2' }] });
    const vn = T.Fn(([q]) => { const i = T.floor(q), f0 = T.fract(q), w = f0.mul(f0).mul(T.vec2(3).sub(f0.mul(2)));
      return T.mix(T.mix(h12(i), h12(i.add(T.vec2(1, 0))), w.x), T.mix(h12(i.add(T.vec2(0, 1))), h12(i.add(T.vec2(1, 1))), w.x), w.y); })
      .setLayout({ name: 'gVn', type: 'float', inputs: [{ name: 'q', type: 'vec2' }] });
    const seg = (q, a, b) => { const pa = q.sub(a), ba = b.sub(a); return T.length(pa.sub(ba.mul(T.clamp(T.dot(pa, ba).div(T.dot(ba, ba)), 0, 1)))); };
    const rowC = (s, P, w, aa) => { const d = T.abs(T.fract(s.div(P)).sub(0.5)).mul(P); return T.mix(f(w).div(P), T.smoothstep(f(w).mul(0.5).add(aa), f(w).mul(0.5).sub(aa), d), T.smoothstep(1.5, 4, uTpm.mul(P))); };
    const rowM = (s, P, w, aa) => T.select(uCl.greaterThan(0.5), f(w).div(P), rowC(s, P, w, aa));
    const v3 = (r, g, b) => T.vec3(r, g, b);
    function crop(ci, s, n, aa, out) { // velden (BRP), = crop() in de GLSL
      const S = uSeason, vr = f(0.93).add(n.mul(0.14)), soil = v3(0.62, 0.49, 0.36).mul(vr), wet = soil.mul(0.84);
      const plough = T.mix(soil, wet.mul(0.82), rowM(s, 0.9, 0.42, aa)), tw = T.max(0.55, f(1.1).div(uTpm)), RC = OLDTRAM ? rowM : rowC;
      const tram = T.max(RC(s.add(0.9), 24, tw, aa), RC(s.sub(0.9), 24, tw, aa));
      const gr = v3(0.62, 0.79, 0.47).mul(vr);
      const seas = (a, b, c, d) => T.If(S.lessThan(0.5), () => { out.assign(a()); }).ElseIf(S.lessThan(1.5), () => { out.assign(b()); }).ElseIf(S.lessThan(2.5), () => { out.assign(c()); }).Else(() => { out.assign(d()); });
      T.If(ci.equal(0), () => { seas( // graan
        () => { const wv = T.select(uCl.greaterThan(0.5), f(0.5), T.smoothstep(0.35, 0.65, T.sin(s.div(9).add(n.mul(5))).mul(0.5).add(0.5)));
          const g = T.mix(v3(0.80, 0.58, 0.17), v3(0.98, 0.83, 0.38), wv).mul(n.mul(0.2).add(0.9));
          return T.mix(T.mix(g, v3(0.70, 0.50, 0.16), rowM(s, 0.25, 0.09, aa).mul(0.35)), v3(0.47, 0.40, 0.22), tram.mul(0.85)); },
        () => T.mix(v3(0.86, 0.77, 0.54).mul(vr), v3(0.72, 0.62, 0.42), rowM(s, 0.25, 0.1, aa).mul(0.6)),
        () => T.mix(T.mix(wet, v3(0.47, 0.66, 0.33), rowM(s, 0.25, 0.12, aa).mul(0.45).add(0.3)), wet, tram.mul(0.7)),
        () => T.mix(T.mix(v3(0.47, 0.72, 0.33).mul(vr), v3(0.38, 0.62, 0.27), rowM(s, 0.25, 0.1, aa)), soil, tram.mul(0.7))); })
      .ElseIf(ci.equal(1), () => { seas( // mais
        () => T.mix(v3(0.22, 0.40, 0.15), v3(0.38, 0.62, 0.24).mul(vr), rowM(s, 0.75, 0.55, aa)),
        () => T.mix(soil, v3(0.80, 0.70, 0.47), rowM(s, 0.75, 0.14, aa).mul(0.8)),
        () => plough, () => T.mix(soil, v3(0.45, 0.66, 0.30), rowM(s, 0.75, 0.12, aa).mul(0.7))); })
      .ElseIf(ci.equal(2), () => { seas( // bieten
        () => T.mix(soil.mul(0.88), v3(0.36, 0.62, 0.27).mul(vr), rowM(s, 0.5, 0.4, aa)),
        () => T.mix(soil, v3(0.44, 0.60, 0.30).mul(vr), rowM(s, 0.5, 0.3, aa)),
        () => plough, () => T.mix(soil, v3(0.50, 0.68, 0.34), rowM(s, 0.5, 0.1, aa).mul(0.6))); })
      .ElseIf(ci.equal(3), () => { const rug = T.mix(soil.mul(0.82), soil.mul(1.1), rowM(s, 0.75, 0.42, aa)); // aardappel
        seas(() => T.mix(soil.mul(0.82), v3(0.45, 0.64, 0.32).mul(vr), rowM(s, 0.75, 0.5, aa)), () => rug, () => plough, () => rug); })
      .ElseIf(ci.equal(4), () => { seas( // overig bouwland
        () => v3(0.80, 0.73, 0.44).mul(vr), () => T.mix(soil, soil.mul(0.9), rowM(s, 0.5, 0.2, aa)),
        () => plough, () => T.mix(soil, v3(0.55, 0.72, 0.38).mul(vr), 0.6)); })
      .ElseIf(ci.equal(5), () => { out.assign(T.mix(gr, gr.mul(0.9), rowM(s, 6, 1.6, aa))); }) // boomstrook
      .ElseIf(ci.equal(6), () => { out.assign(T.mix(gr, soil, rowM(s, 2.5, 0.8, aa))); }) // wijn
      .Else(() => { out.assign(T.mix(gr, v3(0.42, 0.55, 0.33), rowM(s, 1.6, 0.6, aa))); }); // kerstbomen
    }
    m.fragmentNode = T.Fn(() => {
      const clipOut = vP.x.lessThan(uClip.x).or(vP.y.lessThan(uClip.y)).or(vP.x.greaterThanEqual(uClip.z)).or(vP.y.greaterThanEqual(uClip.w));
      if (NOGD) T.Discard(clipOut);
      const rgb = vCv.rgb.toVar(), a = vCv.a.toVar(), k = T.floor(vKind.add(0.5)).toVar(), fk = T.smoothstep(0.8, 1, uTpm).toVar(), aa = f(0.5).div(uTpm).toVar();
      T.If(vFine.greaterThan(0.5), () => { a.mulAssign(fk); });
      if (!PALQ) { const B1 = v3(...hex3(ST.road.bike).split(',').map(Number)), B2 = v3(...hex3(ST.area.fietsvlak).split(',').map(Number)), B3 = v3(...hex3(ST.road.bikeX).split(',').map(Number));
        const d1 = rgb.sub(B1), d2 = rgb.sub(B2), d3 = rgb.sub(B3), q3 = T.dot(d3, d3);
        T.If(T.min(T.dot(d1, d1), T.min(T.dot(d2, d2), q3)).lessThan(0.004), () => { rgb.assign(T.select(q3.lessThan(0.004), v3(0.62, 0.2, 0.17), v3(0.71, 0.27, 0.22))); }); }
      const vPd = T.dot(vP, T.vec2(vD.y.negate(), vD.x)); // afstand dwars op de rijen
      T.If(k.greaterThan(29.5), () => { a.mulAssign(uRgK); }) // B2: grondrand
      .ElseIf(k.greaterThan(22.5), () => { T.If(uCl.lessThan(0.5), () => { // ZOAB-korrel
        const g = h12(T.floor(vP.div(0.3))).mul(0.6).add(h12(T.floor(vP.div(1.1)).add(9.1)).mul(0.4)); rgb.mulAssign(f(1).add(fk.mul(g.sub(0.5)).mul(0.22))); }); })
      .ElseIf(k.greaterThan(21.5), () => { T.If(T.mod(vU, 4).greaterThan(1), () => { a.assign(0); }); }) // blokmarkering
      .ElseIf(k.greaterThan(7.5), () => crop(T.int(k.sub(7.5)), vPd, T.select(uCl.greaterThan(0.5), f(0.5), vn(vP.div(9).add(3.7)).mul(0.6).add(vn(vP.div(2.7)).mul(0.4))), aa, rgb))
      .ElseIf(k.greaterThan(3.5), () => { // streepjes (DASH)
        const P = T.select(k.lessThan(4.5), f(9), T.select(k.lessThan(5.5), f(12), T.select(k.lessThan(6.5), f(0.85), f(0.65))));
        const on = T.select(k.lessThan(5.5), f(3), T.select(k.lessThan(6.5), f(0.3), f(0.27)));
        T.If(T.mod(vU, P).greaterThan(on), () => { a.assign(0); }); })
      .ElseIf(k.greaterThan(2.5), () => { T.If(uCl.lessThan(0.5).and(T.fract(vPd.div(5)).lessThan(0.5)), () => { rgb.assign(T.min(rgb.mul(1.06), 1)); }); }) // maaistrepen
      .ElseIf(k.greaterThan(0.5).and(uCl.lessThan(0.5)), () => { // gras: vlekken, plukjes, bloemetjes
        const col = T.vec3(rgb).toVar(), q = vP;
        const n = vn(q.div(8).add(13.1)).mul(0.65).add(vn(q.div(3.1).sub(4.2)).mul(0.35)), mm = vn(q.div(12).add(71));
        rgb.assign(T.mix(rgb, col.mul(0.88), T.smoothstep(0.42, 0.32, n).mul(0.45)));
        rgb.assign(T.mix(rgb, T.min(col.mul(1.07), 1), T.smoothstep(0.64, 0.74, n).mul(0.45)));
        rgb.assign(T.mix(rgb, T.min(col.mul(1.12), 1), T.smoothstep(0.7, 0.8, mm).mul(0.3)));
        T.If(fk.greaterThan(0), () => {
          const g = T.floor(q.div(4.2)).toVar(), o = g.mul(4.2).add(T.vec2(h12(g), h12(g.add(17.3))).mul(4.2)).toVar();
          const d = seg(q, o, o.add(T.vec2(h12(g.add(5.7)).sub(0.5).mul(0.4), h12(g.add(3.1)).mul(0.5).add(0.5))));
          rgb.assign(T.mix(rgb, col.mul(0.8), fk.mul(T.smoothstep(aa.add(0.09), f(0.09).sub(aa), d))));
          T.If(k.greaterThan(1.5), () => {
            const fl0 = T.floor(q.div(11)).toVar(), fc = fl0.mul(11).add(1.2).add(T.vec2(h12(fl0.add(2.2)), h12(fl0.add(9.4))).mul(8.6)).toVar(), r = h12(fl0.add(4.4));
            const fl = T.select(r.lessThan(0.5), v3(1, 0.98, 0.94), T.select(r.lessThan(0.8), v3(1, 0.847, 0.29), v3(0.914, 0.545, 0.69))).toVar();
            for (let i = 0; i < 4; i++) { const dp = fc.add(T.vec2(h12(fl0.add(i * 3.1)), h12(fl0.add(i * 7.7 + 1.3))).sub(0.5).mul(2.4));
              rgb.assign(T.mix(rgb, fl, fk.mul(T.smoothstep(aa.add(0.22), f(0.22).sub(aa), T.length(q.sub(dp)))))); }
          });
        });
      });
      if (NOGD) T.Discard(a.lessThan(0.004));
      return T.select(clipOut.or(a.lessThan(0.004)), T.vec4(0), T.vec4(rgb, a));
    })();
    return m;
  }
  const GMAT = H && H.GPU ? gpuGMat() : new THREE.ShaderMaterial({
    uniforms: GT, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `attribute vec4 aC, aK; attribute vec2 aO; attribute float aU; uniform float uTpm, uCl;${PALQ ? ' uniform sampler2D uPal;' : ''}
      varying vec4 vC; varying vec2 vP, vD; varying float vU, vKind, vFine;
      void main() {
        vec2 p = position.xy;
        if (aK.x < 2.5 || (aK.x > 3.5 && aK.x < 7.5) || aK.x > 21.5) p += aO * max(0.0, 0.025 * aK.w / uTpm - 0.1 * aK.z); // minPx: ver weg niet dunner dan zoveel texels
        vP = p; vD = aO; vU = aU / 100.0; vC = aC; vKind = aK.x; vFine = aK.y;${PALQ ? `
        if (aK.y > 1.5) { vFine = aK.y - 2.0; vC = vec4(texture2D(uPal, vec2((floor(aC.x * 255.0 + 0.5) + 0.5) / 256.0, 0.5)).rgb, aC.a); } // paletplek (grondkleuren live)` : ''}
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 0.0, 1.0);
        if (aK.x > 29.5 && (${NOB2 ? 'true' : 'uCl < 0.5'})) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // B2: grondrand alleen in Strakke lijn (anders buiten beeld = geen pixelwerk)
      }`,
    fragmentShader: `uniform float uTpm, uSeason, uCl, uRgK; uniform vec4 uClip; varying vec4 vC; varying vec2 vP, vD; varying float vU, vKind, vFine;
      float h12(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float vn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h12(i), h12(i + vec2(1, 0)), f.x), mix(h12(i + vec2(0, 1)), h12(i + vec2(1, 1)), f.x), f.y); }
      float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
      // rij-masker: 1 op een rij (breedte w, periode P m); te klein in texels → gemiddelde dekking (geen flikkering ver weg)
      float rowC(float s, float P, float w, float aa) { float d = abs(fract(s / P) - 0.5) * P; return mix(w / P, smoothstep(w * 0.5 + aa, w * 0.5 - aa, d), smoothstep(1.5, 4.0, P * uTpm)); }
      float rowM(float s, float P, float w, float aa) { return uCl > 0.5 ? w / P : rowC(s, P, w, aa); } // schoon (Strakke lijn): fijne rijen egaal
      // velden (BRP): ci = gewas (ST.crop soort − 8), s = afstand dwars op de rijen, n = ruis; sRGB. Seizoen 0 zomer · 1 herfst · 2 winter (kaal + ploegvoren) · 3 lente
      vec3 crop(int ci, float s, float n, float aa) {
        float S = uSeason, vr = 0.93 + 0.14 * n;
        vec3 soil = vec3(0.62, 0.49, 0.36) * vr, wet = soil * 0.84;
        vec3 plough = mix(soil, wet * 0.82, rowM(s, 0.9, 0.42, aa));
        float tw = max(0.55, 1.1 / uTpm), tram = ${OLDTRAM ? 'max(rowM(s + 0.9, 24.0, tw, aa), rowM(s - 0.9, 24.0, tw, aa))' : 'max(rowC(s + 0.9, 24.0, tw, aa), rowC(s - 0.9, 24.0, tw, aa))'}; // spuitsporen graan (ver weg ≥ 1 texel)
        if (ci == 0) { // graan
          if (S < 0.5) { // rijp: diep goud, windgolven dwars op de rijen (licht/donker banden), vlekken, spuitsporen donker
            float wv = uCl > 0.5 ? 0.5 : smoothstep(0.35, 0.65, sin(s / 9.0 + n * 5.0) * 0.5 + 0.5);
            vec3 g = mix(vec3(0.80, 0.58, 0.17), vec3(0.98, 0.83, 0.38), wv) * (0.9 + 0.2 * n);
            g = mix(g, vec3(0.70, 0.50, 0.16), 0.35 * rowM(s, 0.25, 0.09, aa));
            return mix(g, vec3(0.47, 0.40, 0.22), 0.85 * tram); }
          if (S < 1.5) return mix(vec3(0.86, 0.77, 0.54) * vr, vec3(0.72, 0.62, 0.42), 0.6 * rowM(s, 0.25, 0.1, aa));
          if (S < 2.5) return mix(mix(wet, vec3(0.47, 0.66, 0.33), 0.3 + 0.45 * rowM(s, 0.25, 0.12, aa)), wet, 0.7 * tram); // wintertarwe komt op
          return mix(mix(vec3(0.47, 0.72, 0.33) * vr, vec3(0.38, 0.62, 0.27), rowM(s, 0.25, 0.1, aa)), soil, 0.7 * tram);
        }
        if (ci == 1) { // mais
          if (S < 0.5) return mix(vec3(0.22, 0.40, 0.15), vec3(0.38, 0.62, 0.24) * vr, rowM(s, 0.75, 0.55, aa));
          if (S < 1.5) return mix(soil, vec3(0.80, 0.70, 0.47), 0.8 * rowM(s, 0.75, 0.14, aa)); // stoppels
          if (S < 2.5) return plough;
          return mix(soil, vec3(0.45, 0.66, 0.30), 0.7 * rowM(s, 0.75, 0.12, aa));
        }
        if (ci == 2) { // bieten (oogst laat → herfst nog loof)
          if (S < 0.5) return mix(soil * 0.88, vec3(0.36, 0.62, 0.27) * vr, rowM(s, 0.5, 0.4, aa));
          if (S < 1.5) return mix(soil, vec3(0.44, 0.60, 0.30) * vr, rowM(s, 0.5, 0.3, aa));
          if (S < 2.5) return plough;
          return mix(soil, vec3(0.50, 0.68, 0.34), 0.6 * rowM(s, 0.5, 0.1, aa));
        }
        if (ci == 3) { // aardappel: ruggen 0,75 m
          vec3 rug = mix(soil * 0.82, soil * 1.1, rowM(s, 0.75, 0.42, aa));
          if (S < 0.5) return mix(soil * 0.82, vec3(0.45, 0.64, 0.32) * vr, rowM(s, 0.75, 0.5, aa));
          if (S < 2.5 && S > 1.5) return plough;
          return rug;
        }
        if (ci == 4) { // overig bouwland
          if (S < 0.5) return vec3(0.80, 0.73, 0.44) * vr;
          if (S < 1.5) return mix(soil, soil * 0.9, rowM(s, 0.5, 0.2, aa));
          if (S < 2.5) return plough;
          return mix(soil, vec3(0.55, 0.72, 0.38) * vr, 0.6);
        }
        vec3 gr = vec3(0.62, 0.79, 0.47) * vr; // fruit/wijn/kerst: gras tussen de rijen (bomen/ranken in iso/farm.js); seizoen via seasonGround
        if (ci == 5) return mix(gr, gr * 0.9, rowM(s, 6.0, 1.6, aa)); // boomstrook (gemaaid, iets donkerder)
        if (ci == 6) return mix(gr, soil, rowM(s, 2.5, 0.8, aa));   // wijn: kale strook onder de ranken
        return mix(gr, vec3(0.42, 0.55, 0.33), rowM(s, 1.6, 0.6, aa)); // kerstbomen
      }
      void main() {
        if (vP.x < uClip.x || vP.y < uClip.y || vP.x >= uClip.z || vP.y >= uClip.w) { ${NOGD ? 'discard;' : 'gl_FragColor = vec4(0.0); return;'} } // B4: alleen binnen het eigen vak
        vec4 c = vC; float k = floor(vKind + 0.5), fk = smoothstep(0.8, 1.0, uTpm), aa = 0.5 / uTpm;
        if (vFine > 0.5) c.a *= fk;
        ${PALQ ? '' : `{ vec3 b1 = c.rgb - vec3(${BIKE1}), b2 = c.rgb - vec3(${BIKE2}), b3 = c.rgb - vec3(${BIKE3}); // rood fietsasfalt (design/23 wegen)
          if (min(dot(b1, b1), min(dot(b2, b2), dot(b3, b3))) < 0.004) c.rgb = dot(b3, b3) < 0.004 ? vec3(0.62, 0.2, 0.17) : vec3(0.71, 0.27, 0.22); }`}
        if (k > 29.5) { c.a *= uRgK; // B2: grondrand (Strakke lijn), effen inkt; uRgK = sterkte
        } else if (k > 22.5) { if (uCl < 0.5) { // ZOAB-korrel (snelweg/autoweg): fijne spikkels licht/donker, alleen dichtbij
          vec2 q = floor(vP / 0.3); float g = h12(q) * 0.6 + h12(floor(vP / 1.1) + 9.1) * 0.4;
          c.rgb *= 1.0 + fk * (g - 0.5) * 0.22; }
        } else if (k > 21.5) { // blokmarkering 1 m / 3 m
          if (mod(vU, 4.0) > 1.0) ${NOGD ? 'discard' : 'c.a = 0.0'};
        } else if (k > 7.5) { // velden (BRP), rijen dwars op vD
          c.rgb = crop(int(k - 7.5), dot(vP, vec2(-vD.y, vD.x)), uCl > 0.5 ? 0.5 : vn(vP / 9.0 + 3.7) * 0.6 + vn(vP / 2.7) * 0.4, aa);
        } else if (k > 3.5) { // streepjes (DASH in ground.js)
          float P = k < 4.5 ? 9.0 : k < 5.5 ? 12.0 : k < 6.5 ? 0.85 : 0.65, on = k < 5.5 ? 3.0 : k < 6.5 ? 0.3 : 0.27;
          if (mod(vU, P) > on) ${NOGD ? 'discard' : 'c.a = 0.0'};
        } else if (k > 2.5) { // maaistrepen 5 m (2,5 m lichter)
          if (uCl < 0.5 && fract(dot(vP, vec2(-vD.y, vD.x)) / 5.0) < 0.5) c.rgb = min(c.rgb * 1.06, 1.0);
        } else if (k > 0.5 && uCl < 0.5) { // gras: vlekken licht/donker/droog, dichtbij plukjes (en bloemetjes)
          vec3 col = c.rgb; vec2 p = vP;
          float n = vn(p / 8.0 + 13.1) * 0.65 + vn(p / 3.1 - 4.2) * 0.35, m = vn(p / 12.0 + 71.0);
          c.rgb = mix(c.rgb, col * 0.88, 0.45 * smoothstep(0.42, 0.32, n));
          c.rgb = mix(c.rgb, min(col * 1.07, 1.0), 0.45 * smoothstep(0.64, 0.74, n));
          c.rgb = mix(c.rgb, min(col * 1.12, 1.0), 0.3 * smoothstep(0.7, 0.8, m));
          if (fk > 0.0) {
            vec2 g = floor(p / 4.2), o = g * 4.2 + vec2(h12(g), h12(g + 17.3)) * 4.2;
            float d = seg(p, o, o + vec2((h12(g + 5.7) - 0.5) * 0.4, 0.5 + 0.5 * h12(g + 3.1)));
            c.rgb = mix(c.rgb, col * 0.8, fk * smoothstep(0.09 + aa, 0.09 - aa, d));
            if (k > 1.5) {
              vec2 f = floor(p / 11.0), fc = f * 11.0 + 1.2 + vec2(h12(f + 2.2), h12(f + 9.4)) * 8.6;
              float r = h12(f + 4.4); vec3 fl = r < 0.5 ? vec3(1.0, 0.98, 0.94) : r < 0.8 ? vec3(1.0, 0.847, 0.29) : vec3(0.914, 0.545, 0.69);
              for (int i = 0; i < 4; i++) { vec2 dp = fc + (vec2(h12(f + float(i) * 3.1), h12(f + float(i) * 7.7 + 1.3)) - 0.5) * 2.4;
                c.rgb = mix(c.rgb, fl, fk * smoothstep(0.22 + aa, 0.22 - aa, length(p - dp))); }
            }
          }
        }
        if (c.a < 0.004) ${NOGD ? 'discard' : 'c.a = 0.0'};
        gl_FragColor = c; // sRGB-waarden ongewijzigd; terrein decodeert (grLin)
      }`,
  });
  const gScene = new THREE.Scene(), top = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 20000);
  const G = { mesh: null, ready: false, gen: null };
  const tmp = new THREE.Vector3(), dir = new THREE.Vector3(), fw = new THREE.Vector3(), pts = Array.from({ length: 8 }, () => new THREE.Vector3()), clr = new THREE.Color();
  let rtG = null, lastKey = '', gDirty = true;
  const topN = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 20000); // rijden: scherpe grond dichtbij
  const boxOf = c => c.gBox || (c.gBox = new THREE.Box3().setFromObject(c.terrain));
  function foot(cam, h0, h1) { // schermhoeken → grond op hoogte h0 en h1
    let k = 0;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
      tmp.set(sx, sy, -1).unproject(cam);
      for (const h of [h0, h1]) pts[k++].copy(tmp).addScaledVector(dir, (h - tmp.y) / dir.y);
    }
  }
  const dbV = new THREE.Vector2();
  function gPass(cam) {
    if (!iso() || !(G.mesh || GV.m.size)) { GU.uGrOn.value = 0; return; }
    GU.uGrNOn.value = 0; GU.uGrXOn.value = 0;
    if (!cam.isOrthographicCamera) { if (H.driving?.()) drivePass(cam); else GU.uGrOn.value = 0; return; }
    const r = H.renderer, db = r.getDrawingBufferSize(dbV), W = db.x, Hh = db.y; // WebGPU: geen gl-context
    cam.updateMatrixWorld();
    const key = cam.matrixWorld.elements.join() + '|' + cam.projectionMatrix.elements.join() + '|' + W + 'x' + Hh;
    if (!gDirty && key === lastKey) return;
    lastKey = key; gDirty = false;
    cam.getWorldDirection(dir); if (Math.abs(dir.y) < 0.05) { GU.uGrOn.value = 0; return; }
    // hoogtebereik: eerst alle vakken, dan alleen de vakken onder het beeld (kleiner gebied = meer texels per m)
    let h0 = Infinity, h1 = -Infinity;
    for (const c of H.chunks.values()) if (c.terrain) { const b = boxOf(c); h0 = Math.min(h0, b.min.y); h1 = Math.max(h1, b.max.y); }
    if (!(h1 >= h0)) { h0 = 0; h1 = 1; }
    foot(cam, h0, h1);
    let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
    let l0 = Infinity, l1 = -Infinity;
    for (const c of H.chunks.values()) if (c.terrain) { const b = boxOf(c); if (b.max.x < x0 || b.min.x > x1 || b.max.z < z0 || b.min.z > z1) continue; l0 = Math.min(l0, b.min.y); l1 = Math.max(l1, b.max.y); }
    if (l1 >= l0) foot(cam, l0 - 2, l1 + 2);
    // camera recht van boven; 'boven' in het doel = kijkrichting over de grond → doel ligt net als het scherm
    fw.set(dir.x, 0, dir.z).normalize();
    let cx = 0, cz = 0; for (const p of pts) { cx += p.x / 8; cz += p.z / 8; }
    top.position.set(cx, 10000, cz); top.up.copy(fw); top.lookAt(cx, 0, cz); top.updateMatrixWorld();
    let L = Infinity, R = -Infinity, B = Infinity, T = -Infinity;
    for (const p of pts) { tmp.copy(p).applyMatrix4(top.matrixWorldInverse); L = Math.min(L, tmp.x); R = Math.max(R, tmp.x); B = Math.min(B, tmp.y); T = Math.max(T, tmp.y); }
    L -= 2; R += 2; B -= 2; T += 2;
    Object.assign(top, { left: L, right: R, bottom: B, top: T }); top.updateProjectionMatrix();
    // doel: breedte = scherm, hoogte 1,5× (grond loopt naar achter langer door dan het scherm hoog is). Alleen groeien (bewegen tekent op pixelratio 1 →
    // anders bij elk begin/einde opnieuw aanmaken). MSAA 4× alleen bij pixelratio < 1,5 (bij 1600×900 × 1,5: zonder ±20 MB, met ±100 MB).
    const mx = Math.min(4096, (r.capabilities.maxTextureSize || 8192));
    let w = Math.min(mx, W), h = Math.min(mx, Math.ceil(Hh * 1.5 / 16) * 16);
    if (!rtG) { rtG = new THREE.WebGLRenderTarget(w, h, { samples: r.capabilities.isWebGL2 && GMS && r.getPixelRatio() < 1.5 ? 4 : 0, depthBuffer: false }); GU.tGr.value = rtG.texture; }
    else if (w > rtG.width || h > rtG.height) rtG.setSize(Math.max(w, rtG.width), Math.max(h, rtG.height));
    w = rtG.width; h = rtG.height;
    paint(L, R, B, T, w, h);
  }
  // rijden (iso/drive.js, perspectief): vierkant van 520 m, 40 m achter tot 480 m vóór de camera; opnieuw bij 8 m verplaatsen of ±4° draaien
  // (één schaal: ±2048 px / 520 m ≈ 25 cm per texel; verder weg zonder grondlaag → basiskleur)
  const DRV = { back: 40, size: 480, step: 8, ang: 0.07 };
  // + scherp vak dichtbij: 192 m (24 m achter, 168 m vóór), 2048² ≈ 9 cm per texel; opnieuw bij 16 m of ±4°. Shader kiest per pixel scherp (binnen) of grof
  // + heel dichtbij (X): 64 m (10 m achter, 54 m vóór), 2048² ≈ 3 cm per texel, zonder MSAA (16 MB); opnieuw bij 8 m of ±4°. ?nonear2 = zonder
  const DRN = { back: 24, size: 192, step: 16, ang: 0.07, px: 2048, ms: 4, cam: topN, rt: null, key: '', u: 'N' };
  const DRX = { back: 10, size: 64, step: 8, ang: 0.07, px: 2048, ms: 0, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 20000), rt: null, key: '', u: 'X' };
  const NEAR2 = !new URLSearchParams(location.search).has('nonear2');
  function drivePassN(cam, D, dirty) {
    const qa = Math.round(Math.atan2(fw.x, fw.z) / D.ang), qx = Math.round(cam.position.x / D.step) * D.step, qz = Math.round(cam.position.z / D.step) * D.step;
    const key = qx + ',' + qz + ',' + qa, on = GU['uGr' + D.u + 'On'];
    // gPass zet 'aan' elk beeld op 0 → ook zonder opnieuw schilderen weer aanzetten (stond alleen aan in het beeld waarin geschilderd werd = bijna nooit scherp)
    if (key === D.key && !dirty && D.rt) { on.value = 1; return; }
    D.key = key;
    const f = new THREE.Vector3(Math.sin(qa * D.ang), 0, Math.cos(qa * D.ang)), c = D.size / 2 - D.back, cx = qx + f.x * c, cz = qz + f.z * c, hs = D.size / 2, tc = D.cam;
    tc.position.set(cx, 10000, cz); tc.up.copy(f); tc.lookAt(cx, 0, cz);
    Object.assign(tc, { left: -hs, right: hs, bottom: -hs, top: hs }); tc.updateProjectionMatrix(); tc.updateMatrixWorld();
    const r = H.renderer, mx = Math.min(D.px, (r.capabilities.maxTextureSize || 8192));
    if (!D.rt) { D.rt = new THREE.WebGLRenderTarget(mx, mx, { samples: r.capabilities.isWebGL2 ? D.ms : 0, depthBuffer: false }); GU['tGr' + D.u].value = D.rt.texture; }
    r.getClearColor(clr); const ca = r.getClearAlpha(), at = r.getRenderTarget();
    GT.uTpm.value = mx / D.size;
    r.setRenderTarget(D.rt); r.setClearColor(0x000000, 0); r.clear(true, false, false); r.render(gScene, tc);
    r.setClearColor(clr, ca); r.setRenderTarget(at);
    GU['uGrVP' + D.u].value.multiplyMatrices(tc.projectionMatrix, tc.matrixWorldInverse); on.value = 1;
  }
  let gDirtyN = true;
  function drivePass(cam) {
    cam.getWorldDirection(dir); fw.set(dir.x, 0, dir.z); if (fw.lengthSq() < 1e-6) fw.set(0, 0, -1);
    const qa = Math.round(Math.atan2(fw.x, fw.z) / DRV.ang), qx = Math.round(cam.position.x / DRV.step) * DRV.step, qz = Math.round(cam.position.z / DRV.step) * DRV.step;
    const key = 'drv' + qx + ',' + qz + ',' + qa;
    if (gDirty) gDirtyN = true;
    const dN = gDirtyN; gDirtyN = false; drivePassN(cam, DRN, dN); if (NEAR2) drivePassN(cam, DRX, dN); GT.uTpm.value = (rtG?.width || 2048) / DRV.size; // GT.uTpm terugzetten voor de grove pass
    if (!gDirty && key === lastKey) return;
    lastKey = key; gDirty = false;
    fw.set(Math.sin(qa * DRV.ang), 0, Math.cos(qa * DRV.ang));
    const c = DRV.size / 2 - DRV.back, cx = qx + fw.x * c, cz = qz + fw.z * c;
    top.position.set(cx, 10000, cz); top.up.copy(fw); top.lookAt(cx, 0, cz); top.updateMatrixWorld();
    const hs = DRV.size / 2;
    Object.assign(top, { left: -hs, right: hs, bottom: -hs, top: hs }); top.updateProjectionMatrix();
    // doel van de iso-camera hergebruiken als het groot genoeg is; anders 2048² (MSAA ×4 op 4096² zou ±270 MB kosten)
    const r = H.renderer, mx = Math.min(2048, (r.capabilities.maxTextureSize || 8192));
    if (!rtG) { rtG = new THREE.WebGLRenderTarget(mx, mx, { samples: r.capabilities.isWebGL2 && GMS && r.getPixelRatio() < 1.5 ? 4 : 0, depthBuffer: false }); GU.tGr.value = rtG.texture; }
    else if (rtG.width < 1600 || rtG.height < 1600) rtG.setSize(Math.max(mx, rtG.width), Math.max(mx, rtG.height));
    paint(-hs, hs, -hs, hs, rtG.width, rtG.height);
  }
  function paint(L, R, B, T, w, h) {
    const r = H.renderer;
    const tpm = w / (R - L);
    GT.uTpm.value = tpm;
    r.getClearColor(clr); const ca = r.getClearAlpha(), at = r.getRenderTarget();
    r.setRenderTarget(rtG); r.setClearColor(0x000000, 0); r.clear(true, false, false); r.render(gScene, top);
    r.setClearColor(clr, ca); r.setRenderTarget(at);
    GU.uGrVP.value.multiplyMatrices(top.projectionMatrix, top.matrixWorldInverse);
    GU.uGrM.value.set(1 / (R - L), 1 / (T - B)); GU.uGrTpm.value = tpm; GU.uGrOn.value = 1;
  }
  H.addPreScene?.(gPass);
  H.on?.('season', () => { gDirty = true; });
  H.on?.('lookp', () => { gDirty = true; });
  H.groundMB = () => G.mb || GV.mb || 0;

  // ---------- opbouw in stukjes (±12 ms per tik) ----------
  // eerst in een worker (zelfde tekencode via toString, three.js via importScripts); lukt dat niet (file://, fout, >90 s) → hoofddraad in stukjes
  function clipGD() { // houdt een item als het eerste punt (delta-gecodeerd, halve m t.o.v. origin) in een geladen vak ligt
    const A = H.areaInfo, km = A.km, O = A.origin, q = GD.q, have = new Set(A.chunks.map(([i, j]) => i + '_' + j));
    const inD = d => { if (!d?.length) return true; const x = O[0] + d[0] * q, y = O[1] + d[1] * q; return have.has(Math.floor(x / km) + '_' + Math.floor(y / km)); };
    for (const k of ['land', 'bgt', 'area', 'pitch', 'crop']) if (GD[k]) GD[k] = GD[k].filter(r => inD(r[1]?.[0]));
    if (GD.line) GD.line = GD.line.filter(r => inD(r[3]));
    if (GD.cross) GD.cross = GD.cross.filter(r => inD(r[2]));
  }
  // ---------- B4: grond per vak ----------
  // Elk vak krijgt een eigen mesh met alle items (na prep, in de globale schilder-volgorde) waarvan de bbox het vak (+ marge) raakt;
  // GMAT knipt op de vakrand (uClip, per mesh in onBeforeRender) → volgorde tussen vakken maakt niet uit. Vak weg ('unchunk') = mesh weg. ?nogrvak = één mesh voor alles (oud).
  function vakIndex(F, km) { // 'i_j' → { lijst: [itemnummers] } (oplopend = schilder-volgorde blijft)
    const IX = new Map(), MG = 40, O = H.areaInfo.origin, q = GD.q;
    const put = (L, n, b, e) => {
      const i0 = Math.floor((b[0] - e) / km), i1 = Math.floor((b[2] + e) / km), j0 = Math.floor((b[1] - e) / km), j1 = Math.floor((b[3] + e) / km);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = i + '_' + j; let o = IX.get(k); if (!o) IX.set(k, o = {}); (o[L] ||= []).push(n); }
    };
    const bbs = rs => { const b = [Infinity, Infinity, -Infinity, -Infinity]; for (const a of rs) { const c = bbR(a); b[0] = Math.min(b[0], c[0]); b[1] = Math.min(b[1], c[1]); b[2] = Math.max(b[2], c[2]); b[3] = Math.max(b[3], c[3]); } return b; };
    for (const L of ['land', 'bgt', 'area', 'crop', 'pitch']) F[L].forEach((f, n) => put(L, n, bbs(f.rs), MG));
    F.line.forEach((f, n) => put('line', n, bbR(f.a), MG + 40)); // + halve breedte snelweg met bermen
    F.cross.forEach((f, n) => put('cross', n, bbR(f.a), MG));
    F.jn.forEach((f, n) => put('jn', n, [f.x, f.y, f.x, f.y], MG + 80)); // afgeronde hoeken tot ±60 m
    F.isl.forEach((f, n) => put('isl', n, f.bb, MG));
    (F.med || []).forEach((f, n) => put('med', n, bbR(f.p), MG));
    F.grave.forEach((g, n) => { const x = O[0] + g[0] * q, y = O[1] + g[1] * q, R = g[4], P = g[5] || [], sp = g[3] / 10; let r = 5;
      for (let k = 0; k + 2 < R.length; k += 3) r = Math.max(r, Math.hypot(Math.abs(R[k] / 2) + R[k + 2] * sp, Math.abs(R[k + 1] / 2) + 3));
      for (let k = 0; k + 2 < P.length; k += 3) r = Math.max(r, Math.hypot(Math.abs(P[k] * q), Math.max(Math.abs(P[k + 1]), Math.abs(P[k + 2])) * q) + 2);
      put('grave', n, [x, y, x, y], MG + r); });
    F.park.forEach((g, n) => { const x = O[0] + g[0] * q, y = O[1] + g[1] * q, R = g[3]; let r = 5;
      for (let k = 0; k + 2 < R.length; k += 3) r = Math.max(r, Math.hypot(Math.abs(R[k] / 2) + Math.abs(R[k + 2]) * 2.5, Math.abs(R[k + 1] / 2) + 5));
      put('park', n, [x, y, x, y], MG + r); });
    return IX;
  }
  function vakF(F, ix) { const o = Object.assign({}, F); for (const L of ['land', 'bgt', 'area', 'crop', 'pitch', 'line', 'cross', 'jn', 'isl', 'med', 'park', 'grave']) o[L] = ((ix && ix[L]) || []).map(n => F[L][n]); return o; }
  const VAK = H.VAK || !new URLSearchParams(location.search).has('nogrvak'); // fase 2: met per-vak data altijd per vak
  const GV = { m: new Map(), q: [], busy: null, w: null, F: null, IX: null, mb: 0, ms: 0, n: 0 }; // m: 'i_j' → mesh (null = leeg vak)
  const clipOn = function () { GT.uClip.value.copy(this.userData.clip); GMAT.uniformsNeedUpdate = true; };
  function vakStart(t0) {
    G.gen = 'vak';
    const ready = how => { G.ready = true; console.info(`heerlen-3d grond: per vak${H.VAK ? ' uit data/v' : ''} (${how}), voorbereiden ${Math.round(performance.now() - t0)} ms`); for (const c of H.chunks.values()) if (c.gOn) vakWant(c); };
    vakWorker().then(w => {
      GV.w = w;
      GD.landKeep = GD.land.filter(l => l[0] === 'kerkhof' || l[0] === 'park' || l[0] === 'gras'); keepStreet();
      GD.land = GD.bgt = GD.area = GD.pitch = GD.line = GD.cross = []; // ruwe data niet meer nodig (park/grave blijven voor iso/props.js)
      ready('worker');
    }).catch(e => {
      console.info('heerlen-3d grond: worker lukt niet → hoofddraad', e?.message || e);
      if (!H.VAK) { GV.F = prep(); GV.IX = vakIndex(GV.F, H.areaInfo.km); } ready('hoofddraad');
    });
  }
  function vakWorker() { // blijvende worker: eerst {gd} → prep + index, dan {key} → buffers van dat vak
    return new Promise((ok, no) => {
      if (typeof Worker === 'undefined' || location.protocol === 'file:') return no('geen worker / file://');
      const arrows = { path, pick, shade, isWat, quad, rect, scaleRing, V2, pip, bbR };
      const src = `importScripts(${JSON.stringify(new URL(H.threeSrc || 'vendor/three.js', document.baseURI).href)});
        const ST = ${JSON.stringify(ST)}, RANK = ${JSON.stringify(RANK)}, GRASSY = ${JSON.stringify(GRASSY)}, FLOWERS = ${JSON.stringify(FLOWERS)}, DASH = ${JSON.stringify(DASH)}, COL = new Map();
        let X0 = 0, Y0 = 0, ALL = null, GD = null, H = null, F = null, IX = null;
        ${Object.entries(arrows).map(([k, f]) => `const ${k} = ${f};`).join('\n')}
        ${[prep, prepGD, junctions, medians, islands, parkGrave, pitchLines, pitchSurf, teeth, islands2D, zebras, paintAll, rgba, Buf, evenOdd, VCtx, vakIndex, vakF].map(f => f.toString()).join('\n')}
        onmessage = e => {
          const d = e.data;
          if (d.gd) {
            GD = d.gd; H = { areaInfo: { origin: d.origin }, noMed: d.noMed, brPaint: d.brPaint }; X0 = d.origin[0]; Y0 = d.origin[1];
            try { F = prep(); IX = vakIndex(F, d.km); postMessage({ ready: 1 }); } catch (err) { postMessage({ err: String(err && err.stack || err) }); }
            return;
          }
          try { const B = Buf(), x = VCtx(B); for (const _ of paintAll(x, d.vgd ? prepGD(d.vgd) : vakF(F, IX.get(d.key)))); const o = B.out(); o.key = d.key; postMessage(o, [o.P.buffer, o.C.buffer, o.K.buffer, o.O.buffer, o.U.buffer, o.I.buffer]); }
          catch (err) { postMessage({ key: d.key, err: String(err && err.stack || err) }); }
        };`;
      let w, url;
      try { url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); w = new Worker(url); } catch (e) { return no(e); }
      let up = false;
      const to = setTimeout(() => { if (!up) { w.terminate(); URL.revokeObjectURL(url); no('time-out'); } }, 90000);
      w.onerror = e => { e.preventDefault?.(); if (!up) { clearTimeout(to); w.terminate(); URL.revokeObjectURL(url); no(e.message || 'worker-fout'); } else { console.error('heerlen-3d grond (worker):', e.message); vakDone(GV.busy?.key, null); } };
      w.onmessage = e => {
        const d = e.data;
        if (!up) { clearTimeout(to); if (d.err) { w.terminate(); URL.revokeObjectURL(url); return no(d.err); } up = true; URL.revokeObjectURL(url); return ok(w); }
        if (d.err) console.error('heerlen-3d grond, vak', d.key, d.err);
        vakDone(d.key, d.err ? null : d);
      };
      const { q, land, bgt, area, pitch, line, cross, park, grave, crop } = H.VAK ? GD0() : GD; // fase 2: geen globale voorbereiding (elk vak brengt eigen data)
      w.postMessage({ noMed: !!H.noMed, brPaint: !!H.brPaint, origin: H.areaInfo.origin, km: H.areaInfo.km, gd: { q, land, bgt, area, pitch, line, cross, park, grave, crop } });
    });
  }
  function vakWant(c) {
    const key = c.i + '_' + c.j;
    if (GV.m.has(key)) { setTimeout(() => { if (H.chunks.get(key) === c) H.emit?.('ground', c); }, 0); return; }
    if (GV.busy?.key !== key && !GV.q.includes(key)) GV.q.push(key);
    vakPump();
  }
  function vakPump() {
    if (!G.ready || GV.busy) return;
    let key; while ((key = GV.q.shift())) { const c = H.chunks.get(key); if (c?.gOn && !GV.m.has(key)) break; }
    if (!key) return;
    const tok = GV.busy = { key, t: performance.now() };
    const vgd = vakGD(H.chunks.get(key)); // fase 2: grond uit de vak-data
    if (GV.w) { GV.w.postMessage({ key, vgd }); return; }
    const B = Buf(), x = VCtx(B), gen = paintAll(x, vgd ? prepGD(vgd) : vakF(GV.F, GV.IX.get(key)));
    const tick = () => {
      if (GV.busy !== tok) return; // vak intussen ontladen
      const t = performance.now();
      try { while (performance.now() - t < 12) if (gen.next().done) return vakDone(key, B.out()); }
      catch (e) { console.error('heerlen-3d grond, vak', key, e); return vakDone(key, null); }
      setTimeout(tick, 0);
    };
    tick();
  }
  function vakDone(key, o) {
    const b = GV.busy; GV.busy = null;
    const c = key && H.chunks.get(key);
    if (c?.gOn && !GV.m.has(key)) {
      let m = null;
      if (o?.ni) {
        const g = new THREE.BufferGeometry(), at = (a, k, nm) => new THREE.BufferAttribute(a, k, nm).onUpload(function () { this.array = null; });
        g.setAttribute('position', at(o.P, 2)); g.setAttribute('aC', at(o.C, 4, true)); g.setAttribute('aK', at(o.K, 4, false));
        g.setAttribute('aO', at(o.O, 2, true)); g.setAttribute('aU', at(o.U, 1, false)); g.setIndex(at(o.I, 1));
        const km = H.areaInfo.km, x0 = c.i * km - X0, y0 = c.j * km - Y0;
        g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x0 + km / 2, y0 + km / 2, 0), km * 0.75); // alles buiten het vak wordt geknipt
        m = new THREE.Mesh(g, GMAT); m.rotation.x = -Math.PI / 2; m.updateMatrix(); m.matrixAutoUpdate = false; // (x, y) → wereld (x, 0, −y)
        m.userData.clip = new THREE.Vector4(x0, y0, x0 + km, y0 + km); m.userData.mb = (o.P.byteLength + o.C.byteLength + o.K.byteLength + o.O.byteLength + o.U.byteLength + o.I.byteLength) / 1048576;
        m.onBeforeRender = clipOn; gScene.add(m); GV.mb += m.userData.mb;
      }
      GV.m.set(key, m); GV.n++; if (b) GV.ms += performance.now() - b.t;
      gDirty = true; H.emit?.('ground', c); H.redraw();
    }
    vakPump();
  }
  function vakDrop(c) {
    const key = c.i + '_' + c.j, m = GV.m.get(key);
    if (m) { gScene.remove(m); m.geometry.dispose(); GV.mb -= m.userData.mb; gDirty = true; }
    GV.m.delete(key);
    const k = GV.q.indexOf(key); if (k >= 0) GV.q.splice(k, 1);
    if (!GV.w && GV.busy?.key === key) { GV.busy = null; vakPump(); } // hoofddraad: afbreken; worker: antwoord wordt genegeerd
  }
  H.groundVak = () => ({ vakken: GV.m.size, MB: +GV.mb.toFixed(1), gebouwd: GV.n, msPerVak: GV.n ? Math.round(GV.ms / GV.n) : 0, wacht: GV.q.length, worker: !!GV.w }); // meten
  function startBuild() {
    if (G.gen || G.ready) return;
    if (window.H3D_WAIT?.has('bgt') && !H.VAK) { if (!G.wait) { G.wait = 1; window.addEventListener('h3d-bgt', startBuild, { once: true }); } return; } // index.html laadt data/bgt.js na het eerste beeld (?nodefer = meteen); grond wacht tot hij er is
    if (window.H3D_DATA.bgt && !GD.bgt?.length) GD.bgt = window.H3D_DATA.bgt.land;
    const t0 = performance.now();
    X0 = H.areaInfo.origin[0]; Y0 = H.areaInfo.origin[1];
    if (H.areaInfo.off) clipGD(); // gemeente uitgezet: vlakken/lijnen buiten de geladen vakken niet tekenen (geheugen)
    if (VAK) return vakStart(t0);
    G.gen = 'worker';
    buildInWorker().then(o => {
      GD.landKeep = GD.land.filter(l => l[0] === 'kerkhof' || l[0] === 'park' || l[0] === 'gras'); keepStreet();
      GD.land = GD.bgt = GD.area = GD.pitch = GD.line = GD.cross = []; // ruwe data niet meer nodig (park/grave blijven voor iso/props.js)
      finish(o, t0, 'worker');
    }).catch(e => { console.info('heerlen-3d grond: worker lukt niet → hoofddraad', e?.message || e); buildMain(t0); });
  }
  function buildInWorker() {
    return new Promise((ok, no) => {
      if (typeof Worker === 'undefined' || location.protocol === 'file:') return no('geen worker / file://'); // importScripts van file:// mag niet vanuit een blob-worker
      const arrows = { path, pick, shade, isWat, quad, rect, scaleRing, V2, pip, bbR };
      const src = `importScripts(${JSON.stringify(new URL(H.threeSrc || 'vendor/three.js', document.baseURI).href)});
        const ST = ${JSON.stringify(ST)}, RANK = ${JSON.stringify(RANK)}, GRASSY = ${JSON.stringify(GRASSY)}, FLOWERS = ${JSON.stringify(FLOWERS)}, DASH = ${JSON.stringify(DASH)}, COL = new Map();
        let X0 = 0, Y0 = 0, ALL = null, GD = null, H = null;
        ${Object.entries(arrows).map(([k, f]) => `const ${k} = ${f};`).join('\n')}
        ${[prep, prepGD, junctions, medians, islands, parkGrave, pitchLines, pitchSurf, teeth, islands2D, zebras, paintAll, rgba, Buf, evenOdd, VCtx].map(f => f.toString()).join('\n')}
        onmessage = e => {
          GD = e.data.gd; H = { areaInfo: { origin: e.data.origin }, noMed: e.data.noMed, brPaint: e.data.brPaint }; X0 = e.data.origin[0]; Y0 = e.data.origin[1];
          try { const B = Buf(), x = VCtx(B), F = prep(); for (const _ of paintAll(x, F)); const o = B.out(); postMessage(o, [o.P.buffer, o.C.buffer, o.K.buffer, o.O.buffer, o.U.buffer, o.I.buffer]); }
          catch (err) { postMessage({ err: String(err && err.stack || err) }); }
        };`;
      let w, url;
      try { url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })); w = new Worker(url); } catch (e) { return no(e); }
      const end = () => { clearTimeout(to); w.terminate(); URL.revokeObjectURL(url); };
      const to = setTimeout(() => { end(); no('time-out'); }, 90000);
      w.onerror = e => { e.preventDefault?.(); end(); no(e.message || 'worker-fout'); };
      w.onmessage = e => { end(); e.data.err ? no(e.data.err) : ok(e.data); };
      const { q, land, bgt, area, pitch, line, cross, park, grave, crop } = GD;
      w.postMessage({ noMed: !!H.noMed, brPaint: !!H.brPaint, origin: H.areaInfo.origin, gd: { q, land, bgt, area, pitch, line, cross, park, grave, crop } });
    });
  }
  function buildMain(t0) {
    const B = Buf(), x = VCtx(B), F = prep();
    G.gen = paintAll(x, F);
    const tick = () => {
      const t = performance.now();
      try { while (performance.now() - t < 12) if (G.gen.next().done) return finish(B.out(), t0, 'hoofddraad'); }
      catch (e) { console.error('heerlen-3d grond:', e); return; }
      setTimeout(tick, 0);
    };
    tick();
  }
  function finish(o, t0, how) {
    const g = new THREE.BufferGeometry();
    const at = (a, k, nm) => new THREE.BufferAttribute(a, k, nm).onUpload(function () { this.array = null; }); // JS-kopie weg na upload
    g.setAttribute('position', at(o.P, 2)); g.setAttribute('aC', at(o.C, 4, true)); g.setAttribute('aK', at(o.K, 4, false));
    g.setAttribute('aO', at(o.O, 2, true)); g.setAttribute('aU', at(o.U, 1, false)); g.setIndex(at(o.I, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const m = new THREE.Mesh(g, GMAT); m.rotation.x = -Math.PI / 2; m.frustumCulled = false; gScene.add(m); // (x, y) → wereld (x, 0, −y)
    G.mesh = m; G.ready = true; gDirty = true;
    G.mb = (o.P.byteLength + o.C.byteLength + o.K.byteLength + o.O.byteLength + o.U.byteLength + o.I.byteLength) / 1048576;
    console.info(`heerlen-3d grond: ${o.n} hoekpunten, ${o.ni / 3} driehoeken, ${G.mb.toFixed(1)} MB, ${Math.round(performance.now() - t0)} ms (${how})`);
    for (const c of H.chunks.values()) if (c.gOn) H.emit?.('ground', c); // iso/laden.js: inkleuren; kern/vakken.js: panden mogen komen
    H.redraw();
  }

  // ---------- shader terrein (alleen iso): kleur uit het grond-doel op wereldpositie ----------
  const GU = { tGr: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, uGrVP: { value: new THREE.Matrix4() }, uGrM: { value: new THREE.Vector2(1, 1) },
    uGrTpm: { value: 1 }, uGrOn: { value: 0 }, uGrT: { value: 0 },
    tGrN: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, uGrVPN: { value: new THREE.Matrix4() }, uGrNOn: { value: 0 },
    tGrX: { value: new THREE.DataTexture(new Uint8Array(4), 1, 1) }, uGrVPX: { value: new THREE.Matrix4() }, uGrXOn: { value: 0 } };
  // grondkleuren live: API (ui.js menu 'Grondkleuren', design/28 via postMessage {h3d:'grond'}). Opslag h3d.grond = afwijkingen van de standaard.
  const v3 = h => { const n = parseInt(h.slice(1), 16); return new THREE.Vector3((n >> 16) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); };
  if (PALQ) {
    const at = k => GK.cur[GK.slot.get(k)];
    Object.assign(GU, { uGrBase: { value: v3(at('base')) }, uGrW1: { value: v3(at('area.water')) }, uGrW2: { value: v3(at('area.zwembad')) } });
    const sync = () => { GK.tex.needsUpdate = true; GU.uGrBase.value.copy(v3(at('base'))); GU.uGrW1.value.copy(v3(at('area.water'))); GU.uGrW2.value.copy(v3(at('area.zwembad'))); gDirty = true; H.redraw?.(); };
    const diff = ref => { const o = {}; GK.keys.forEach((k, i) => { if (GK.cur[i] !== ref(k, i)) o[k] = GK.cur[i]; }); return o; };
    const save = () => { const o = diff((k, i) => GK.def[i]); try { if (Object.keys(o).length) localStorage.setItem('h3d.grond', JSON.stringify(o)); else localStorage.removeItem('h3d.grond'); } catch (e) { /* vol/privé */ } };
    H.grondSoorten = () => GK.keys.map((k, i) => ({ k, orig: GK.orig[i], def: GK.def[i], cur: GK.cur[i] }));
    H.grondKleur = (o, noSave) => {
      for (const [k, v] of Object.entries(o || {})) { const i = GK.slot.get(k); if (i == null || !HEX6.test(v || '')) continue; const n = parseInt(v.slice(1), 16); GK.cur[i] = v.toLowerCase(); GK.tex.image.data.set([n >> 16, n >> 8 & 255, n & 255, 255], 4 * i); }
      sync(); if (!noSave) save(); H.emit?.('grondkleur');
    };
    H.grondReset = () => { H.grondKleur(Object.fromEntries(GK.keys.map((k, i) => [k, GK.def[i]]))); };
    H.grondKopie = () => { const o = {}; GK.keys.forEach((k, i) => { if (GK.cur[i] !== (GK.orig[i])) o[k] = GK.cur[i]; }); return 'GRONDPALET = ' + JSON.stringify(o, null, 1).replace(/\n\s*/g, ' ') + ';'; }; // t.o.v. de kleuren in de code (ST) → plakken in iso/ground.js GRONDPALET
  }
  GU.tGrN.value.needsUpdate = true; GU.tGrX.value.needsUpdate = true;
  GU.tGr.value.needsUpdate = true;
  // looks (design/23, vast): water c (dieper donkerder, lichte oever, stille glinstering; niet bij winter = ijs) + helling (zonkant licht). Op de albedo, addLit (kern/licht.js) belicht daarna
  const LK_WATER = `if (!(uSeason > 1.5 && uSeason < 2.5)) {
            float deep = smoothstep(0.45, 1.0, s2 / 8.0), shore = 1.0 - smoothstep(0.55, 0.9, s1 / 8.0);
            vec3 wc = diffuseColor.rgb;
            wc = mix(wc, wc * vec3(0.5, 0.64, 0.8), deep);
            wc = mix(wc, vec3(0.78, 0.88, 0.92), shore * 0.55);
            vec3 V = normalize(cameraPosition - vGrW); float sp = pow(max(dot(reflect(-V, vec3(0.0, 1.0, 0.0)), uL), 0.0), 4.0);
            float n = uCl > 0.5 ? 0.0 : grN(vGrW.xz * 0.9) * grN(vGrW.xz * 2.3); // schoon: geen glinstervlekjes
            wc = mix(wc, vec3(1.6), smoothstep(0.36, 0.44, n) * (0.35 + 0.65 * sp) * (0.3 + 0.7 * deep));
            diffuseColor.rgb = mix(diffuseColor.rgb, wc, grW); grK = 0.0;
          }`;
  const HELWEG = new URLSearchParams(location.search).has('helweg'); // ?helweg = oud: helling-licht ook op wegen
  // Tredes (design/30 optie A): in Strakke lijn hoogtebanden van TR.step m (echte NAP-hoogte, niet de overdreven scènehoogte) + lijn op elke trede i.p.v. hellingslicht per driehoek. ?no16t = oud.
  const NO16T = new URLSearchParams(location.search).has('no16t');
  const TR = { step: 5, con: 0.5, ls: 0.75, lw: 1 }; // keuze gebruiker: trede, kleurverschil banden, lijnsterkte, lijndikte
  const f1 = v => (+v).toFixed(4), H0 = 80, EX = H.EXAG || 1;
  const LK_TREDE = NO16T ? '' : `if (uCl > 0.5) {
          highp float trD = (${f1(H0)} + (vGrW.y - ${f1(H0)}) / ${f1(EX)}) / ${f1(TR.step)}, trB = floor(trD);
          float trT = clamp((trB * ${f1(TR.step)} - 30.0) / 140.0, 0.0, 1.0), trDry = 1.0 - grWat(grC);
          diffuseColor.rgb *= mix(1.0, mix(1.0, mix(0.8, 1.18, trT) * (mod(trB, 2.0) < 0.5 ? 0.97 : 1.03), ${f1(TR.con * 2)}), trDry);
          float trF = fwidth(trD), trE = 1.0 - smoothstep(trF * ${f1(0.6 * TR.lw)}, trF * ${f1(0.6 * TR.lw + 1)}, abs(fract(trD + 0.5) - 0.5));
          trE *= smoothstep(0.0, 0.25, 0.02 / max(trF, 1e-4)); // ver weg op vlak land: lijnen niet laten dichtslibben
          grLn = trE * trDry * ${f1(TR.ls)};
        } else `;
  const LK_LAND = `${LK_TREDE}{ // helling: zonkant lichter, schaduwkant donkerder (vlaknormaal uit de terreinpositie)
          vec3 hn = normalize(cross(dFdx(vGrW), dFdy(vGrW))); if (hn.y < 0.0) hn = -hn;
          ${HELWEG ? 'float hk = 1.6;' : 'float hk = 1.6 * smoothstep(0.035, 0.1, max(grC.r, max(grC.g, grC.b)) - min(grC.r, min(grC.g, grC.b)));'} // grijs (asfalt, beton, tegels) niet: driehoekjes van het AHN-talud gaven hoekige vlekken op de weg (0.13.2)
          diffuseColor.rgb *= clamp(1.0 + hk * (dot(hn, uL) - uL.y), 0.55, 1.6);
        }`;
  H.patchTerrain('ground', s => {
    Object.assign(s.uniforms, GU); H.seasonize?.(s, '');
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vGrW;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGrW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vGrW; uniform sampler2D tGr, tGrN, tGrX; uniform mat4 uGrVP, uGrVPN, uGrVPX; uniform vec2 uGrM; uniform float uGrT, uGrTpm, uGrOn, uGrNOn, uGrXOn;
      ${PALQ ? 'uniform vec3 uGrBase, uGrW1, uGrW2;\n      #define GR_BASE uGrBase' : `const vec3 GR_BASE = vec3(${BASEV});`}
      float grH(vec2 p) { vec3 q = fract(p.xyx * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float grN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(grH(i), grH(i + vec2(1, 0)), f.x), mix(grH(i + vec2(0, 1)), grH(i + vec2(1, 1)), f.x), f.y); }
      vec3 grAt(vec2 uv) { if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return GR_BASE; vec4 t = texture2D(tGr, uv); return t.rgb + GR_BASE * (1.0 - t.a); }
      vec3 grLin(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }
      float grWat(vec3 c) { vec3 a = c - ${PALQ ? 'uGrW1' : `vec3(${W1})`}, b = c - ${PALQ ? 'uGrW2' : `vec3(${W2})`}; return 1.0 - smoothstep(0.03, 0.08, sqrt(min(dot(a, a), dot(b, b)))); }`)
      // na color_fragment én na het iso-kaartfilter van terrMat (anders kleurt dat filter de grond mee)
      .replace('#include <alphamap_fragment>', `float grK = 0.0, grLn = 0.0;
      if (uIso > 0.5) {
        highp vec2 grUv = (uGrVP * vec4(vGrW, 1.0)).xy * 0.5 + 0.5;
        vec3 grC = uGrOn > 0.5 && grUv.x > 0.0 && grUv.y > 0.0 && grUv.x < 1.0 && grUv.y < 1.0 ? grAt(grUv) : GR_BASE; // buiten het doel (rijden: >560 m) geen uitgerekte randpixels
        if (uGrNOn > 0.5) { highp vec2 nUv = (uGrVPN * vec4(vGrW, 1.0)).xy * 0.5 + 0.5; // rijden: scherp vak dichtbij, rand zacht overvloeien
          vec2 e2 = min(nUv, 1.0 - nUv); float nk = smoothstep(0.0, 0.04, min(e2.x, e2.y));
          if (nk > 0.0) { vec4 tn = texture2D(tGrN, nUv); grC = mix(grC, tn.rgb + GR_BASE * (1.0 - tn.a), nk); } }
        if (uGrXOn > 0.5) { highp vec2 xUv = (uGrVPX * vec4(vGrW, 1.0)).xy * 0.5 + 0.5; // heel dichtbij (3 cm per texel)
          vec2 e3 = min(xUv, 1.0 - xUv); float xk = smoothstep(0.0, 0.08, min(e3.x, e3.y));
          if (xk > 0.0) { vec4 tx = texture2D(tGrX, xUv); grC = mix(grC, tx.rgb + GR_BASE * (1.0 - tx.a), xk); } }
        diffuseColor.rgb = grLin(grC);
        float grW = grWat(grC) * smoothstep(0.8, 1.0, uGrTpm) * uGrOn;
        ${H.seasonize ? 'diffuseColor.rgb = seasonGround2(diffuseColor.rgb, grWat(grC), grC, vGrW.xz);' : ''}
        if (grW > 0.0) { // schuimrand: aandeel water binnen 1,6 m (smal) en 8 m (geen schuim op smalle beken)
          float s1 = 0.0, s2 = 0.0;
          for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982; vec2 d = vec2(cos(a), sin(a)) * uGrM;
            s1 += grWat(grAt(grUv + d * 1.6)); s2 += grWat(grAt(grUv + d * 8.0)); }
          float wid = 0.3 + 0.08 * sin(uGrT * 1.4 + grN(vGrW.xz / 6.0) * 6.0);
          grK = (1.0 - smoothstep(wid * 0.75, wid, s1 / 16.0)) * smoothstep(0.28, 0.42, s2 / 8.0) * 0.92 * grW;
          ${H.seasonize ? LK_WATER : ''}
        }
        ${H.seasonize ? LK_LAND : ''}
      }
      #include <alphamap_fragment>`)
      .replace('#include <opaque_fragment>', `if (grLn > 0.0) outgoingLight = mix(outgoingLight, vec3(0.015, 0.02, 0.033), grLn); // tredelijn (design/30: rgb 0.13/0.15/0.2 in sRGB)
      if (grK > 0.0) {
        float lit = dot(outgoingLight, vec3(0.3, 0.59, 0.11)) / max(dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11)), 0.001);
        outgoingLight = mix(outgoingLight, vec3(0.97, 0.99, 1.0) * clamp(lit, 0.3, 1.1), grK);
      }
      #include <opaque_fragment>`);
  });

  // ---------- ?webgpu (stap 7c): terrein-grond als TSL-haak = tegenhanger van H.patchTerrain('ground') hierboven ----------
  // Haakt in via A's H.gpuPatch('terrain', 'ground', { color, post }) (kern/shaders.js GPATCH; 'ground' zet A's terreinkaart-filter uit).
  // G7.albedo(c, x): na kaartkleur, vóór A's cel-licht (c = lineaire albedo) · G7.light(out, diff, x): na het licht (lineair; post rekent sRGB om).
  // x = { T, p: wereldpositie (vec3), uL?: zonrichting (standaard U.uL), season(c, wat, grC, xz)?: A's seasonGround2 (alleen met H.seasonize) }.
  // Texturen rtG/N/X volgen GU.tGr*.value via setter (doelen worden later gemaakt/vergroot).
  if (H && H.GPU) {
    const GTX = {}, T = THREE.TSL;
    for (const k of ['tGr', 'tGrN', 'tGrX']) { let v = GU[k].value; v.minFilter = v.magFilter = THREE.LinearFilter; const ns = GTX[k] = [];
      Object.defineProperty(GU[k], 'value', { get: () => v, set: t => { v = t; for (const n of ns) n.value = t; } }); }
    const un = o => T.uniform(o.value).onRenderUpdate(() => o.value), f = v => T.float(v);
    const tex = k => { const n = T.texture(GU[k].value); n.mergeable = false; GTX[k].push(n); return n; }; // niet samenvoegen (zie kern/shaders.js nm)
    H.grU = GU; // console: H.grU.uGrOn.value, H.grU.tGr.value (grond-doel)
    const hex = h => T.vec3(...hex3(h).split(',').map(Number));
    const grH = q0 => { const q = T.fract(T.vec3(q0.x, q0.y, q0.x).mul(0.1031)); const r = q.add(T.dot(q, q.yzx.add(33.33))); return T.fract(r.x.add(r.y).mul(r.z)); };
    const grN = q => { const i = T.floor(q), f0 = T.fract(q), w = f0.mul(f0).mul(T.vec2(3).sub(f0.mul(2)));
      return T.mix(T.mix(grH(i), grH(i.add(T.vec2(1, 0))), w.x), T.mix(grH(i.add(T.vec2(0, 1))), grH(i.add(T.vec2(1, 1))), w.x), w.y); };
    const grLin = c => T.mix(c.div(12.92), T.pow(c.add(0.055).div(1.055), T.vec3(2.4)), T.step(0.04045, c));
    // één keer per x: uniforms + grondkleur grC + waterstand (albedo en light delen dezelfde knopen)
    const st = x => x._gr || (x._gr = (() => {
      const u = { VP: un(GU.uGrVP), M: un(GU.uGrM), Tpm: un(GU.uGrTpm), On: un(GU.uGrOn), Tt: un(GU.uGrT), VPN: un(GU.uGrVPN), NOn: un(GU.uGrNOn), VPX: un(GU.uGrVPX), XOn: un(GU.uGrXOn),
        iso: un(H.U.uIso), cl: un(GT.uCl), season: un(GT.uSeason) };
      const BASE = PALQ ? un(GU.uGrBase) : hex(ST.base), WA = PALQ ? un(GU.uGrW1) : hex(ST.area.water), WB = PALQ ? un(GU.uGrW2) : hex(ST.area.zwembad);
      const tG = tex('tGr'), tN = tex('tGrN'), tX = tex('tGrX'), p = x.p;
      const uvOf = VP => { const c = VP.mul(T.vec4(p, 1)); return T.vec2(c.x.mul(0.5).add(0.5), c.y.mul(-0.5).add(0.5)); }; // TSL: v van boven (rtG = doel)
      const inside = uv => uv.x.greaterThan(0).and(uv.y.greaterThan(0)).and(uv.x.lessThan(1)).and(uv.y.lessThan(1));
      const smp = (t, uv) => { const c = t.sample(uv).level(0); return c.rgb.add(BASE.mul(f(1).sub(c.a))); };
      const grAt = uv => T.select(inside(uv), smp(tG, uv), BASE);
      const grWat = c => { const a = c.sub(WA), b = c.sub(WB); return f(1).sub(T.smoothstep(0.03, 0.08, T.sqrt(T.min(T.dot(a, a), T.dot(b, b))))); };
      const grUv = uvOf(u.VP).toVar();
      let grC = T.select(u.On.greaterThan(0.5).and(inside(grUv)), grAt(grUv), BASE);
      const nUv = uvOf(u.VPN), e2 = T.min(nUv, f(1).sub(nUv)), nk = T.smoothstep(0, 0.04, T.min(e2.x, e2.y)).mul(T.step(0.5, u.NOn)); // rijden: scherp vak dichtbij
      grC = T.mix(grC, smp(tN, nUv), nk);
      const xUv = uvOf(u.VPX), e3 = T.min(xUv, f(1).sub(xUv)), xk = T.smoothstep(0, 0.08, T.min(e3.x, e3.y)).mul(T.step(0.5, u.XOn)); // heel dichtbij
      grC = T.mix(grC, smp(tX, xUv), xk).toVar();
      const wat = grWat(grC), grW = wat.mul(T.smoothstep(0.8, 1, u.Tpm)).mul(u.On);
      let s1 = f(0), s2 = f(0); // schuimrand: aandeel water binnen 1,6 m en 8 m
      for (let i = 0; i < 8; i++) { const a = i * 0.7853982, d = T.vec2(Math.cos(a), Math.sin(a)).mul(u.M);
        s1 = s1.add(grWat(grAt(grUv.add(d.mul(1.6))))); s2 = s2.add(grWat(grAt(grUv.add(d.mul(8))))); }
      const wid = f(0.3).add(T.sin(u.Tt.mul(1.4).add(grN(p.xz.div(6)).mul(6))).mul(0.08));
      const winter = u.season.greaterThan(1.5).and(u.season.lessThan(2.5));
      const grK0 = f(1).sub(T.smoothstep(wid.mul(0.75), wid, s1.div(16))).mul(T.smoothstep(0.28, 0.42, s2.div(8))).mul(0.92).mul(grW);
      return { u, grC, wat, grW, s1, s2, grK: H.seasonize ? T.select(winter, grK0, f(0)) : grK0 }; // met looks (LK_WATER): schuim alleen bij ijs (winter)
    })());
    // tredes (design/30, Strakke lijn): banden op echte NAP-hoogte + lijn per trede
    const trede = (x, s) => { const p = x.p, EXg = H.EXAG || 1, trD = f(80).add(p.y.sub(80).div(EXg)).div(5), trB = T.floor(trD), trDry = f(1).sub(s.wat);
      const trT = T.clamp(trB.mul(5).sub(30).div(140), 0, 1), alt = T.select(T.mod(trB, 2).lessThan(0.5), f(0.97), f(1.03));
      const mul = T.mix(f(1), T.mix(f(1), T.mix(f(0.8), f(1.18), trT).mul(alt), 1.0), trDry);
      const trF = T.fwidth(trD), trE = f(1).sub(T.smoothstep(trF.mul(0.6), trF.mul(1.6), T.abs(T.fract(trD.add(0.5)).sub(0.5)))).mul(T.smoothstep(0, 0.25, f(0.02).div(T.max(trF, 1e-4))));
      return { mul, ln: trE.mul(trDry).mul(0.75) }; };
    const G7 = {
      albedo(c, x) {
        const s = st(x), { u } = s, p = x.p, uL = x.uL || un(H.U.uL);
        let d = grLin(s.grC);
        if (x.season) d = x.season(d, s.wat, s.grC, p.xz);
        if (H.seasonize) { // LK_WATER (niet bij winter = ijs): dieper donkerder, lichte oever, glinstering
          const deep = T.smoothstep(0.45, 1, s.s2.div(8)), shore = f(1).sub(T.smoothstep(0.55, 0.9, s.s1.div(8)));
          let wc = T.mix(d, d.mul(T.vec3(0.5, 0.64, 0.8)), deep); wc = T.mix(wc, T.vec3(0.78, 0.88, 0.92), shore.mul(0.55));
          const V = T.normalize(T.cameraPosition.sub(p)), sp = T.pow(T.max(T.dot(T.reflect(V.negate(), T.vec3(0, 1, 0)), uL), 0), 4);
          const n = T.select(u.cl.greaterThan(0.5), f(0), grN(p.xz.mul(0.9)).mul(grN(p.xz.mul(2.3))));
          wc = T.mix(wc, T.vec3(1.6), T.smoothstep(0.36, 0.44, n).mul(sp.mul(0.65).add(0.35)).mul(deep.mul(0.7).add(0.3)));
          const winter = u.season.greaterThan(1.5).and(u.season.lessThan(2.5));
          d = T.select(winter.not().and(s.grW.greaterThan(0)), T.mix(d, wc, s.grW), d);
          // LK_LAND: Strakke lijn = tredes, anders helling (zonkant licht, grijs niet)
          const hn0 = T.normalize(T.cross(T.dFdx(p), T.dFdy(p))), hn = T.select(hn0.y.lessThan(0), hn0.negate(), hn0), g = s.grC;
          const hk = HELWEG ? f(1.6) : T.smoothstep(0.035, 0.1, T.max(g.r, T.max(g.g, g.b)).sub(T.min(g.r, T.min(g.g, g.b)))).mul(1.6);
          const hel = T.clamp(f(1).add(hk.mul(T.dot(hn, uL).sub(uL.y))), 0.55, 1.6);
          d = d.mul(NO16T ? hel : T.select(u.cl.greaterThan(0.5), trede(x, s).mul, hel));
        }
        return T.select(u.iso.greaterThan(0.5), d, c);
      },
      light(out, diff, x) {
        const s = st(x), { u } = s, ln = H.seasonize && !NO16T ? T.select(u.cl.greaterThan(0.5), trede(x, s).ln, f(0)) : f(0);
        let o = T.mix(out, T.vec3(0.015, 0.02, 0.033), ln); // tredelijn
        const lit = T.dot(o, T.vec3(0.3, 0.59, 0.11)).div(T.max(T.dot(diff, T.vec3(0.3, 0.59, 0.11)), 0.001));
        o = T.mix(o, T.vec3(0.97, 0.99, 1).mul(T.clamp(lit, 0.3, 1.1)), s.grK); // schuimrand
        return T.select(u.iso.greaterThan(0.5), o, out);
      } };
    // A's haak (kern/shaders.js GPATCH): color(F) vóór A's cel-licht, post(F) erna op F.s (sRGB). x per F (zelfde Fn-bouw → color en post delen st(x)).
    // diff = albedo na deze stap (kopie, latere terreinstappen veranderen F.col niet meer voor de schuimverhouding). post rekent lineair terug (= oude light()).
    const xOf = F => F._grX || (F._grX = { T, p: F.W, season: H.seasonize ? (c, wat, grC, xz) => F.L.seasonGround2(c, wat, grC, xz) : null });
    H.gpuPatch?.('terrain', 'ground', {
      color(F) { const x = xOf(F); F.col.assign(G7.albedo(F.col, x)); x.diff = F.col.toVar(); },
      post(F) { const x = xOf(F), lin = T.pow(T.max(F.s, 0), T.vec3(2.2)); F.s.assign(T.pow(T.max(G7.light(lin, x.diff, x), 0), T.vec3(1 / 2.2))); } });
  }

  const iso = () => H.getMode?.() === 'iso';
  H.groundReady = c => !iso() || (VAK ? GV.m.has(c.i + '_' + c.j) : G.ready); // kern/vakken.js loadTick: panden pas na de grond (B4: van dít vak)
  H.on('unchunk', c => { c.gOn = false; if (VAK) vakDrop(c); }); // B3/B4: vak ontladen → grond-mesh van het vak weg
  H.on('terrain', c => {
    c.gOn = true; if (!iso()) return;
    startBuild();
    if (VAK) { if (G.ready) vakWant(c); return; } // vakStart pakt de al geladen vakken op zodra de index er is
    if (G.ready) setTimeout(() => { if (H.chunks.get(c.i + '_' + c.j) === c) H.emit?.('ground', c); }, 0); // B3: niet voor een intussen ontladen vak
  });
  H.on('mode', () => { if (iso()) { startBuild(); if (VAK && G.ready) for (const c of H.chunks.values()) if (c.gOn) vakWant(c); } gDirty = true; H.redraw(); });
})();
