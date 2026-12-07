// Zuid-Limburg 3D — kern/bossen.js: bossen (bomen per vak), plekken (OSM).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ontwerp 30 A (v0.18): bomen één salie-familie, geen herfsttinten. ?no30 = oud (ook iso/props.js treeCol)
const NO30T = /[?&]no30\b/.test(location.search), TREE30 = (r, n) => n ? [0.36 + r() * 0.02, 0.45 + r() * 0.05, 0.24 + r() * 0.04] : [0.25 + r() * 0.03, 0.55 + r() * 0.08, 0.33 + r() * 0.05];
// ---------- Bossen: bomen per vak als InstancedMesh; ver weg minder bomen (willekeurige volgorde → eerste n = gelijkmatige uitdunning) ----------
const TREE_SP = 10; // m tussen bomen (raster met verspringing)
const TREE_BLK = 3; // bomen per vak in 3×3 blokken (eigen InstancedMesh → culling per blok)
// lo = ver weg / klein in beeld (< TREE_LO_PPM px per m): alleen kroon, octaëder/5-kant (8 of 5 driehoeken i.p.v. 30/17). Onderkanten open (nooit zichtbaar).
const TREE_LO_PPM = 1.5;
H.treeLo = d => dbs.y / (2 * d * TAN21) < TREE_LO_PPM; // iso/props.js: zelfde grens voor straatbomen
H.ppm = d => dbs.y / (2 * d * TAN21); // px per m op gelijkwaardige afstand d (iso/woning.js, iso/dakdetail.js: details per grootte)
H.treePpm = d => dbs.y / (2 * d * TAN21); // px per m bij gelijkwaardige afstand d (iso/props.js: tussen-LoD)
// bolle klont (design/15_anime.html bomen A): 4 bollen samengevoegd, voor een boom van 1 m hoog (kroon ±0,36–0,93 m, Ø ±0,85 m).
// Vertexkleur = helderheid over de hoogte (donker koel onder → licht warm boven), × kleur per boom. detail 0 = 80 driehoeken, 1 = 320.
function blobCrown(detail = 0, seed = 7) {
  const P = [], rnd = (k => () => (k = (k * 16807) % 2147483647) / 2147483647)(seed);
  for (let b = 0; b < 4; b++) {
    const a = b / 4 * Math.PI * 2 + rnd(), r = b ? 0.55 : 0, sc = b ? 0.62 + rnd() * 0.15 : 0.78, oy = b ? -0.05 + rnd() * 0.3 : 0.25;
    const g = new THREE.IcosahedronGeometry(sc, detail).attributes.position.array;
    for (let k = 0; k < g.length; k += 3) P.push((g[k] + Math.cos(a) * r) * 0.33, (g[k + 1] + oy) * 0.33 + 0.6, (g[k + 2] + Math.sin(a) * r) * 0.33);
  }
  const C = new Float32Array(P.length), lo = [0.55, 0.62, 0.62], mid = [1, 1, 1], hi = [1.5, 1.42, 1.12];
  for (let k = 0; k < P.length; k += 3) {
    const t = Math.min(1, Math.max(0, ((P[k + 1] - 0.6) / 0.33 + 0.6) / 1.5)), u = t < 0.5 ? t / 0.5 : (t - 0.5) / 0.5, A = t < 0.5 ? lo : mid, B = t < 0.5 ? mid : hi;
    for (let q = 0; q < 3; q++) C[k + q] = A[q] + (B[q] - A[q]) * u * u * (3 - 2 * u);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); geo.computeVertexNormals();
  return geo;
}
H.blobCrown = blobCrown; // iso/props.js: straatbomen dezelfde kroon
// Doos 1×1×1 (midden 0) met 8 gedeelde hoekpunten i.p.v. 24 (BoxGeometry) / 36 (toNonIndexed): voor flatShading-materialen hetzelfde beeld
// (normaal per pixel uit dFdx/dFdy), 3–4,5× minder hoekpunten. normal = hoekdiagonaal (alleen nog voor shadow.normalBias). ?nobox8 = BoxGeometry.
const BOX8 = !QS.has('nobox8');
H.box8 = () => {
  if (!BOX8) return new THREE.BoxGeometry(1, 1, 1);
  const P = [], N = [];
  for (let i = 0; i < 8; i++) { const x = i & 1, y = i >> 1 & 1, z = i >> 2 & 1; P.push(x - 0.5, y - 0.5, z - 0.5); const l = Math.sqrt(3); N.push((2 * x - 1) / l, (2 * y - 1) / l, (2 * z - 1) / l); }
  const g = new THREE.BufferGeometry(); // tegen de klok in van buiten: +x, −x, +y, −y, +z, −z
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setIndex([1, 3, 7, 1, 7, 5, 0, 6, 2, 0, 4, 6, 2, 6, 7, 2, 7, 3, 0, 1, 5, 0, 5, 4, 4, 5, 7, 4, 7, 6, 0, 2, 3, 0, 3, 1]);
  g.computeBoundingSphere(); return g;
};
function treeGeo(conifer, lo) { // boom van 1 m hoog: stam (donker) + kroon (wit, gekleurd per boom via instanceColor)
  const crown = conifer ? new THREE.ConeGeometry(0.22, 0.85, lo ? 5 : 7, 1, true).translate(0, 0.55, 0)
    : lo ? new THREE.OctahedronGeometry(1, 0).scale(0.4, 0.4, 0.4).translate(0, 0.62, 0) : blobCrown(0); // bos: grove bollen (±130k bomen)
  const th = conifer ? 0.3 : 0.5; // bolle kroon begint pas op ±0,42 → stam tot 0,5 (anders zweeft de kroon, zichtbaar bij rijden)
  const trunk = new THREE.CylinderGeometry(0.035, 0.05, th, 5, 1, true).translate(0, th / 2, 0);
  const flat = g => g.index ? g.toNonIndexed() : g, parts = [...(lo ? [] : [[flat(trunk), [0.42, 0.36, 0.3]]]), [flat(crown), [1, 1, 1]]];
  const n = parts.reduce((t, [g]) => t + g.attributes.position.count, 0), P = new Float32Array(n * 3), C = new Float32Array(n * 3);
  let o = 0;
  for (const [g, col] of parts) { const a = g.attributes.position.array, gc = g.attributes.color?.array; P.set(a, o * 3); for (let k = 0; k < a.length / 3; k++) C.set(gc ? [gc[k * 3] * col[0], gc[k * 3 + 1] * col[1], gc[k * 3 + 2] * col[2]] : col, (o + k) * 3); o += a.length / 3; }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('color', new THREE.BufferAttribute(C, 3));
  return g;
}
// bomen per vak (zodra het terrein er is): punten één keer voor heel Heerlen (scanlijn, vaste volgorde), hoogte + meshes per vak
let treePts = null, treeRes = null;
const TREE_FADE = 0.9, TREE_SPREAD = 0.8; // s: groeien per boom, willekeurige wachttijd ervoor (bos komt geleidelijk op)
function treePoints(woods) {
  let seed = 1234567;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const per = new Map(); // 'i_j' → [x, y, naald]
  for (const [needle, a] of woods) {
    let y0 = Infinity, y1 = -Infinity;
    for (let k = 1; k < a.length; k += 2) { y0 = Math.min(y0, a[k]); y1 = Math.max(y1, a[k]); }
    for (let y = Math.ceil(y0 / TREE_SP) * TREE_SP; y < y1; y += TREE_SP) { // scanlijn: snijpunten van de rij met de rand → binnenstukken
      const xs = [];
      for (let k = 0; k + 3 < a.length; k += 2) { const ya = a[k + 1], yb = a[k + 3]; if ((ya <= y) !== (yb <= y)) xs.push(a[k] + (y - ya) / (yb - ya) * (a[k + 2] - a[k])); }
      xs.sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) for (let x = Math.ceil(xs[k] / TREE_SP) * TREE_SP + ((y / TREE_SP) & 1) * TREE_SP / 2; x < xs[k + 1]; x += TREE_SP) {
        const px = x + (rnd() - 0.5) * TREE_SP * 0.8, py = y + (rnd() - 0.5) * TREE_SP * 0.8, key = Math.floor(px / area.km) + '_' + Math.floor(py / area.km);
        if (H.roadNear?.(px, py)) continue; // niet op wegen/paden/spoor door het bos (marge per soort in iso/ground.js)
        let L = per.get(key); if (!L) per.set(key, L = []);
        L.push(px, py, needle || rnd() < 0.15 ? 1 : 0);
      }
    }
  }
  return per;
}
function treesFor(c) {
  const vw = H.VAK && c.vak ? c.vak.layers?.woods || [] : null; // fase 2: bossen van dit vak (hele vlakken die het vak raken)
  const woods = vw || H.layerData?.woods; if (!woods || c.trees || !scene) return;
  const P = vw ? treePoints(vw).get(c.i + '_' + c.j) : (treePts ||= treePoints(woods)).get(c.i + '_' + c.j); c.trees = []; if (!P) return;
  let seed = 7654321 + c.i * 1013 + c.j * 7919;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const L = []; for (let k = 0; k < P.length; k += 3) L.push(P[k], P[k + 1], heightAt(P[k], P[k + 1]), P[k + 2]);
  if (!treeRes) {
    const m = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    m.onBeforeCompile = sh => { // bijkomende bomen groeien zacht uit de grond (aTA = starttijd per boom) i.p.v. ineens te verschijnen
      sh.uniforms.uTT = TREE_U.uTT;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTT; attribute float aTA;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          { float k = aTA < 0.0 ? clamp((-aTA - uTT) / 0.30, 0.0, 1.0) : clamp((uTT - aTA) / ${TREE_FADE.toFixed(2)}, 0.0, 1.0); k = k * k * (3.0 - 2.0 * k); transformed *= k; }`); // 105: aTA < 0 = krimpt tot −aTA (kern/tegels.js treeCount, TREE_SHRINK)
      H.seasonize(sh, 'leaf'); H.leafNrm(sh);
    };
    treeRes = { geo: [treeGeo(false), treeGeo(true)], geoLo: [treeGeo(false, true), treeGeo(true, true)], mat: celify(m, 'tree') };
  }
  const { geo, geoLo, mat } = treeRes;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  {
    const n = L.length / 4, ord = Array.from({ length: n }, (_, k) => k);
    for (let k = n - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [ord[k], ord[j]] = [ord[j], ord[k]]; }
    for (const kind of [0, 1]) {
      const idx = ord.filter(k => L[k * 4 + 3] === kind); if (!idx.length) continue;
      // per boom (vaste volgorde → zelfde bos als voorheen) matrix + kleur, dan verdeeld over 3×3 blokken van ±333 m:
      // één InstancedMesh per blok → buiten beeld valt het hele blok weg (per vak kostte ±9 ms GPU aan bomen die niet in beeld stonden)
      const ms = [], cs = [], blk = [];
      for (const k of idx) {
        const h = (kind ? 13 : 11) + rnd() * 9, w = 0.85 + rnd() * 0.35;
        ps.set(L[k * 4] - O[0], L[k * 4 + 2] - 0.4, -(L[k * 4 + 1] - O[1])); q.setFromAxisAngle(up, rnd() * 6.28); sc.set(h * w, h, h * w);
        ms.push(m4.compose(ps, q, sc).clone());
        const t = rnd(); cs.push((!NO30T ? col.setHSL(...TREE30(rnd, kind)) : kind ? col.setHSL(0.36 + rnd() * 0.04, 0.38, 0.22 + rnd() * 0.06) : t < 0.12 ? col.setHSL(0.06 + rnd() * 0.07, 0.6, 0.42 + rnd() * 0.08) : col.setHSL(0.22 + rnd() * 0.08, 0.46 + rnd() * 0.14, 0.3 + rnd() * 0.1)).clone()); // ±12% herfst
        const bi = Math.min(TREE_BLK - 1, Math.max(0, Math.floor((L[k * 4] - c.x0) / area.km * TREE_BLK))), bj = Math.min(TREE_BLK - 1, Math.max(0, Math.floor((L[k * 4 + 1] - c.y0) / area.km * TREE_BLK)));
        blk.push(bj * TREE_BLK + bi);
      }
      for (let b = 0; b < TREE_BLK * TREE_BLK; b++) {
        const sel = []; blk.forEach((v, i) => { if (v === b) sel.push(i); }); if (!sel.length) continue;
        const aTA = new THREE.InstancedBufferAttribute(new Float32Array(sel.length), 1);
        const own = g => { const n = new THREE.BufferGeometry(); for (const k in g.attributes) n.setAttribute(k, g.attributes[k]); n.setAttribute('aTA', aTA); n.boundingSphere = g.boundingSphere; return n; }; // zelfde buffers, eigen aTA
        const gHi = own(geo[kind]), gLo = own(geoLo[kind]);
        const im = new THREE.InstancedMesh(gHi, mat, sel.length);
        sel.forEach((i, n) => { im.setMatrixAt(n, ms[i]); im.setColorAt(n, cs[i]); });
        im.name = 'bos'; im.computeBoundingSphere(); im.receiveShadow = true; im.full = sel.length; im.geoHi = gHi; im.geoLo = gLo; im.aTA = aTA; im.count = 0; // updateDetail zet de dichtheid (en laat ze groeien)
        im.visible = !!layerOn.bomen; scene.add(H.freeze(im)); (layerObjs.bomen ||= []).push(im); c.trees.push(im);
        H.treesDry?.(im); // geen bomen in water (iso/ground.js watermasker)
      }
    }
  }
  lastLod = 0; // dichtheid meteen naar afstand zetten
}

// ---------- Plekken (OSM) ----------
H.places = []; let poisRaw = null;
H.pois = d => {
  poisRaw = d;
  H.places = d.rows.map((r, k) => { const o = { k }; d.fields.forEach((f, i) => { o[f] = r[i]; }); return o; });
  if (area?.off) H.places = H.places.filter(p => H.hasVak(p.x, p.y)); // uitgezette gemeente: geen plekken zonder terrein
  emit('pois', H.places);
};

document.addEventListener('DOMContentLoaded', init);
