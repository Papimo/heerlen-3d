// Zuid-Limburg 3D — kern/palet.js: basispalet, woningdetails, looks (seizoenen), andere gebouwen dimmen.
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// ---------- Basispalet (suggestie 8): 12 kleuren; daken, gevels, grond, wegen en water zijn ervan afgeleid (iso/ground.js ST via H.pal) ----------
// design/27 f Schematisch beperkt (2026-12-03); vorige paletten + proefpaletten a–g afgewezen. Oud bewaard 'h3d.palet' telt niet meer.
const PALETS = {
  '0': { dakR: '#d0705a', dakB: '#7c8a99', dakO: '#d0705a', gevel: '#f6f2ea', grond: '#efebe2', gras: '#b5d69a', bos: '#8fbf7e', akker: '#e8dca6', water: '#7fb8dc', weg: '#c4c6c9', pad: '#e8e2d6', inkt: '#4a5260' },
};
// ---------- R4 kleurrichtingen (ronde 3 K, design/r4_kleuren.html): ?kleur=a|b|c|d, gebruiker koos C (2026-12-11) = standaard. Wens: realistisch maar levendig.
// pal = basispalet-afwijkingen (→ ground.js ST, daken uPalR), g30 = ground.js G30-groepen, grond(k, kleur) = extra per grondsoort, dak = kern/licht.js R_OLD/R_MID/R_NEW,
// tone = nabewerking (niet bewaard), licht = kern/klok.js ISO_L.B, shc = cel-schaduwkleur (kern/gevels.js SHC_DAY). C = gemeten uit luchtfoto's (PDOK winter: daken/straten, Sentinel-2 zomer: groen/akker), lichter + iets verzadigder.
const KLEUREN = {
  a: { naam: 'Zomerdag NL', pal: { water: '#5a9fd0', akker: '#e0cc84', weg: '#b4b2ae', pad: '#ddd3c1' },
    g30: { gras: '#9cc46e', bos: '#578e4a', pave: '#dcd2bf', park: '#b4b0a8', grond: '#e8e1d0' },
    dak: { old: ['#9e3f31', '#ab4a3a', '#8b3a2d'], mid: ['#b4523b', '#c05e44', '#a54a35'], nw: ['#3b3e44', '#4a4e55', '#5c6067'] },
    tone: { sat: 0.95, con: 1.03, bri: 0.95, warm: 0.02, vib: 0 } },
  b: { naam: 'Gouden uur', pal: { water: '#5a9fd0', akker: '#e4cb7c', weg: '#b8b2aa', pad: '#e0d3bd' },
    g30: { gras: '#93bd55', bos: '#4b843d', pave: '#e0d3bb', park: '#b8b2a8', grond: '#ebe1cc' },
    dak: { old: ['#9e3f31', '#ab4a3a', '#8b3a2d'], mid: ['#b4523b', '#c05e44', '#a54a35'], nw: ['#3b3e44', '#4a4e55', '#5c6067'] },
    tone: { sat: 0.97, con: 1.08, bri: 0.97, warm: 0.13, vib: 0 },
    licht: { sun: 22, sunC: '#ffd6a0', sunI: 1.0, sky: '#cdd5e6', gnd: '#c9bba0', ambI: 0.5 }, shc: [0.74, 0.84, 1.12] },
  c: { naam: 'Luchtfoto', pal: { water: '#4f7d96', akker: '#cdb98a', weg: '#8f8c88', pad: '#c4bcae', dakB: '#5a5d62' },
    g30: { gras: '#a3b27a', bos: '#62785a', pave: '#c6bfb3', park: '#97948e', grond: '#d9d2c3' },
    grond: (k, c) => /^crop\.(1|5)\.|akker/.test(k) ? '#cdb98a' : /heide/.test(k) ? '#a8907e' : null,
    dak: { old: ['#985646', '#a6604c', '#844d3e'], mid: ['#a85f48', '#b46a51', '#985543'], nw: ['#46484c', '#55585d', '#696b6e'] },
    tone: { sat: 1.0, con: 1.04, bri: 0.97, warm: 0.04, vib: 0 } },
  d: { naam: 'Helder & schoon', pal: { water: '#4aa3d8', akker: '#ead47e', weg: '#b9bcc0', pad: '#e6e0d4' },
    g30: { gras: '#8cc95a', bos: '#2f7d47', pave: '#e4ddcf', park: '#b9b8b4', grond: '#ece7db' },
    grond: (k, c) => c === 'gras' && /weide|crop|berm/.test(k) ? '#a6cc5c' : c === 'gras' && /park|sport|tuin/.test(k) ? '#74b84e' : c === 'bos' && /heesters|struik|boomgaard/.test(k) ? '#4f9a4a' : null,
    dak: { old: ['#a8443a', '#8f4a3c', '#b45e48'], mid: ['#c4643c', '#6f8090', '#ad4a38'], nw: ['#3e4650', '#5f6c7a', '#858d96'] },
    tone: { sat: 1.03, con: 1.0, bri: 0.97, warm: 0, vib: 0 },
    licht: { sunI: 0.72, ambI: 0.74, sky: '#e4ecf4' }, shc: [0.88, 0.95, 1.16] },
};
const KQ = (QS.get('kleur') || '').toLowerCase(), KL = KLEUREN[KQ] || (KQ === '0' || /[?&]oudkleur4\b/.test(location.search) ? null : KLEUREN.c); H.kleur = KL; // gekozen 2026-12-11: C Luchtfoto standaard; ?kleur=0 / ?oudkleur4 = v0.26
if (KL?.pal) Object.assign(PALETS['0'], KL.pal);
const PAL = { k: '0', P: PALETS['0'] };
{ const hx = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), to = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  const mx = (a, b, t) => { const A = hx(a), B = hx(b); return to(A.map((v, i) => v + (B[i] - v) * t)); }; // mengen
  const sh = (c, k) => k >= 0 ? mx(c, '#ffffff', k) : mx(c, '#000000', -k); // lichter (k > 0) / donkerder (k < 0)
  H.pal = { k: PAL.k, P: PAL.P, mx, sh, all: PALETS }; }
const { P: PP, mx: pmx, sh: psh } = H.pal;
const U = { uNight: { value: 0 }, uIso: { value: 1 }, uLvl: { value: 1 }, uDim: { value: 0 }, uEye: { value: new THREE.Vector3() },
  uPalR: { value: pal([PP.dakR, psh(PP.dakR, -0.08), PP.dakB, PP.dakO, psh(PP.dakR, -0.16), pmx(PP.bos, PP.dakB, 0.35), pmx(PP.dakR, PP.dakO, 0.25), psh(PP.dakB, 0.08)]) }, // iso-daken (uit het basispalet)
  uPalW: { value: pal([PP.gevel, psh(PP.gevel, 0.35), pmx(psh(PP.gevel, 0.5), PP.gras, 0.15), pmx(psh(PP.gevel, 0.55), PP.water, 0.15), pmx(psh(PP.gevel, 0.3), PP.dakR, 0.12), psh(PP.gevel, 0.55), pmx(psh(PP.gevel, 0.35), PP.dakR, 0.1), pmx(psh(PP.gevel, 0.4), PP.akker, 0.15)]) }, // iso-gevels
  // anime-look (design/15_anime.html): uAnime 1 = daken/gevels op bouwjaar (schakelaar Sfeer › Daken op bouwjaar), uLine 0 inkt / 1 licht randje,
  // uShC = kleur van de cel-schaduw (iso; middag zacht = blauwgrijs, 's avonds neutraal)
  uAnime: { value: 1 }, uLine: { value: 1 }, uShC: { value: new THREE.Color(1, 1, 1) },
  // gevelstijl (design/20_stijl.html, ronde 2026-11-14): uGev 0 huidig · 1 A maquette · 2 B echte gevels · 3 D schilderij; uDak 1 = C dakrand (+ iso/dakdetail.js)
  uGev: { value: 0 }, uDak: { value: 0 },
  uCl: { value: 0 }, // look Strakke lijn (design/26 c): 1 = vlakke kleuren zonder korrel/vlekken (H.setLookP)
  // avondlicht (design/21): lichtkaart rond de camera (iso/nacht.js: tLmp = licht rgb, tLmpH = bovenkant lamp), uLmpR = (x0, z0, 1/maat, basis-y), uLmpK = sterkte (0 = uit),
  tLmp: { value: (() => { const t = new THREE.DataTexture(new Uint8Array(4), 1, 1); t.needsUpdate = true; return t; })() }, tLmpH: { value: null },
  uLmpR: { value: new THREE.Vector4(0, 0, 1, 0) }, uLmpK: { value: 0 }, uSkyS: { value: 0 } };
U.tLmpH.value = U.tLmp.value;
// licht iso (design/17_licht.html B Materiaal-middag / E Filmisch): zon uL (wereld), kleuren lineair, glans/glas/baksteen; applyNight + isoSun vullen ze
Object.assign(U, { uL: { value: new THREE.Vector3(0, 1, 0) }, uSunC: { value: new THREE.Color() }, uSkyC: { value: new THREE.Color() }, uGndC: { value: new THREE.Color() },
  uHor: { value: new THREE.Color() }, uZen: { value: new THREE.Color() }, uSoft: { value: 0.02 }, uFExp: { value: 1.2 }, uFGlow: { value: 2.5 }, /* Filmisch: belichting vóór ACES + gloedsterkte (ISO_L.E exp/glow) */ uGloss: { value: 1.5 }, uGlass: { value: 1.3 }, uMat: { value: 1 },
  uPerM: { value: 1 / 1400 }, uDR: { value: 3000 }, uFilm: { value: 0 }, uSat: { value: 1.5 }, uCon: { value: 1 }, uBri: { value: 1 }, uWarm: { value: 0 }, uVib: { value: 0 }, uAq: { value: new THREE.Vector3(0.7, 1, 1.25) } }); // uVib = kleurkracht (groen/oranje extra), uAq = aquarel (papier, donkere randen, verzadiging) → iso/stijl.js
// A2 gebakken licht (iso/bake.js vult de atlas): uBk = atlas (R zon zichtbaar · G contactschaduw · BA hoogte), uBkI = vak → atlasplek
Object.assign(U, { uBk: { value: null }, uBkI: { value: null }, uBkR: { value: new THREE.Vector4(0, 0, 512, 0) }, uBkN: { value: new THREE.Vector2(0, 0) }, uBaked: { value: 0 }, uBkAO: { value: 0 } });
// P5 rustige kleurkracht (v0.25, stappenplan P5): Strakke lijn stond op sat 1,35 / vib 0,4 / bri 1,08 → in lineaire ruimte (post.js gpuGrade) duwt dat gras en daken naar neon;
// de zon+lucht-belichting (~1,3×) maakt gras al lichter dan zijn palet. Calm = sat 1 · vib 0 · bri 0,93 · con 0,98 · warm 0. Oud: ?oudkleur. LOOKS.lijn (kern/lagen.js, P2) kan dit later overnemen.
const CALM = { sat: 1, vib: 0, bri: 0.93, con: 0.98, warm: 0 }, OUDKLEUR = /[?&]oudkleur\b/.test(location.search), R3KLEUR = /[?&]r3kleur\b/.test(location.search); // R3-gras/daken: gebruiker 2026-12-11 'niet beter, overal schaduw/donker gras' → alleen met ?r3kleur
if (!OUDKLEUR) {
  H.on('lookp', k => { if (k !== 'lijn') return; H.setSat(CALM.sat); for (const t of ['con', 'bri', 'warm', 'vib']) H.setTone(t, CALM[t]); }); // kiezen/omzetten naar Strakke lijn
  try { if (!localStorage.getItem('h3d.look8')) { localStorage.setItem('h3d.look8', '1'); // eenmalig: bewaarde Strakke-lijn-waarden van bestaande bezoekers → rustig
    if (localStorage.getItem('h3d.lookp') === 'lijn') { localStorage.setItem('h3d.sat', CALM.sat); localStorage.setItem('h3d.tone', JSON.stringify({ con: CALM.con, bri: CALM.bri, warm: CALM.warm, vib: CALM.vib })); } } } catch {}
}
U.uPostN = { value: KL?.postN || 5 }; // posterstappen (kern/post.js gpuGrade; verzoek K → G): 5 = huidige 6 helderheidsniveaus
// R4 ?kleur: toon + licht zetten (niet bewaren). Na de Strakke-lijn-omzetting ('lookp', CALM hierboven) en zodra klok.js/gevels.js geladen zijn.
if (KL) { const kTone = () => { const t = KL.tone; if (!t) return; U.uSat.value = t.sat; U.uCon.value = t.con; U.uBri.value = t.bri; U.uWarm.value = t.warm; U.uVib.value = t.vib; redraw(); };
  H.on('lookp', kTone);
  addEventListener('DOMContentLoaded', () => { if (KL.licht) Object.assign(ISO_L.B, KL.licht); if (KL.shc) SHC_DAY.setRGB(...KL.shc); kTone(); if (scene) { sunKey = ''; applyNight(); } }); }
// R3 (v0.26): gras/bos rustiger. Grond-groen (ground.js G30 #86c95e/#4f9e4c + berm/sport/akker-groen) rendert nog te fel/minty: verzadiging ×0,6, lichtheid ×0,78 (drempel: ≥ ~0,80 rendert weer licht-neon, zie Leerpunten) op elk
// groen grondkleur-standaardwaarde; eigen keuzes (h3d.grond) gaan voor. Wacht tot H.grondKleur bestaat (ground.js bouwt later). Afgewezen 2026-12-11 → alleen met ?r3kleur. Roodtinten daken: kern/licht.js R_OLD/R_MID.
if (R3KLEUR) { const calmG = hex => { const n = parseInt(hex.slice(1), 16), r = (n >> 16) / 255, g = (n >> 8 & 255) / 255, b = (n & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    if (!(g > r + 0.03 && g > b + 0.03) || !d) return null; let s = d / (1 - Math.abs(2 * l - 1)), h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; s *= 0.6; const l2 = l * 0.78, c = (1 - Math.abs(2 * l2 - 1)) * s, x = c * (1 - Math.abs(h % 2 - 1)), m = l2 - c / 2, i = Math.floor(h), q = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][i % 6];
    return '#' + q.map(v => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join(''); };
  const t = setInterval(() => { if (!H.grondKleur || !H.grondSoorten) return; clearInterval(t); let saved = false; try { saved = !!localStorage.getItem('h3d.grond'); } catch {} if (saved) return;
    const o = {}; for (const s of H.grondSoorten()) { if (s.cur !== s.def || /water|zwembad|beek|heide/.test(s.k)) continue; const c = calmG(s.def); if (c) o[s.k] = c; } H.grondKleur(o, true); }, 500); }
// R5 seizoenvarianten (ronde 3 K, design/r5_seizoenen.html): ?seiz=a (rustig/realistisch) | b (uitgesproken) | 0 (v0.26). Standaard (gekozen 2026-12-12): herfst B, winter B, lente 0, schemer A. Kleuren in kern/shaders.js (SV), schemerlicht hier (klok.js ISO_L.eve).
H.seizV = /^[0ab]$/.test(QS.get('seiz') || '') ? QS.get('seiz') : '';
{ const EVE = { '0': null, a: { sun: 16, sunC: '#ffad72', sunI: 1.0, sky: '#9098bc', gnd: '#706268', ambI: 0.56, hor: '#f4b07c', zen: '#3a4c88' }, // gouden schemer: hogere zon, minder lange schaduw
    b: { sun: 12, sunC: '#ffbe94', sunI: 0.55, sky: '#8494c8', gnd: '#5a5a70', ambI: 0.72, hor: '#e9a6a0', zen: '#33467e' } }[H.seizV || 'a']; // blauw uur: zachte zon, veel hemellicht
  if (EVE) addEventListener('DOMContentLoaded', () => { Object.assign(ISO_L.eve, EVE); if (scene) { sunKey = ''; applyNight(); } }); }
// seizoenen (knop in Sfeer): één uniform, geen animatie; 0 zomer · 1 herfst · 2 winter · 3 lente. Kleuren in kern/shaders.js (TSL).
const SEASONS = ['zomer', 'herfst', 'winter', 'lente'];
U.uSeason = { value: 0 };
try { U.uSeason.value = Math.max(0, SEASONS.indexOf(localStorage.getItem('h3d.season'))); } catch {}
H.getSeason = () => SEASONS[U.uSeason.value];
H.setSeason = (k, keep) => { U.uSeason.value = Math.max(0, SEASONS.indexOf(k)); if (!keep) try { localStorage.setItem('h3d.season', k); } catch {} shadowDirty = true; redraw(); emit('season', k); }; // keep: ontwerppagina (niet bewaren)
// ---------- woningdetails (keuze design/22_woningen.html, 2026-11-15): per onderdeel '0' huidig of de gekozen optie. Shader-deel in kern/shaders.js gevB/palRoof (gevelstijl B), 3D-stukjes in iso/woning.js ----------
// uWonA = (deur, goot, balkon, plat) als index in WON_O. deur a = geschilderd per pand · goot b = 3D goot/regenpijp/boeiboord · balkon a = geschilderd · plat a = grind + 3D lichtkoepel/ontluchting. Vlaggen ?deur= ?goot= ?balkon= ?plat=
const WON_K = ['deur', 'goot', 'balkon', 'plat'], WON_O = ['0', 'a', 'b'], WON_D = { deur: 'a', goot: 'b', balkon: 'a', plat: 'a' }, won = {};
const wonOk = (k, v) => v === '0' || v === WON_D[k];
U.uWonA = { value: new THREE.Vector4() };
const wonApply = () => U.uWonA.value.set(...WON_K.map(k => WON_O.indexOf(won[k])));
for (const k of WON_K) { let v = WON_D[k]; try { const q = QS.get(k), st = localStorage.getItem('h3d.w.' + k); v = wonOk(k, q) ? q : wonOk(k, st) ? st : v; } catch {} won[k] = v; }
wonApply();
H.won = () => ({ ...won });
H.setWon = (o, keep) => {
  for (const k of WON_K) if (o && wonOk(k, o[k])) { won[k] = o[k]; if (!keep) try { localStorage.setItem('h3d.w.' + k, o[k]); } catch {} }
  wonApply(); shadowDirty = true; redraw(); emit('won', { ...won });
};
// ---------- looks (design/23_looks.html, gekozen 2026-11-15; vast): winter a + herfst b in kern/shaders.js (seasonLeaf/Roof), water c/helling a/fietsasfalt in iso/ground.js,
// abri's, en wolkenzee in iso/looks.js. uLkT = klok voor de wolkenzee
Object.assign(U, { uLkT: { value: 0 } });
// seizoenkleuren zelf: kern/shaders.js seasonLeaf/seasonRoof/seasonGround2 (TSL)
const SUN_DIR = new THREE.Vector3(-0.55, 0.62, 0.35); H.SUN_DIR = SUN_DIR; // ±44° (schaduwen weer leesbaar; anime-1 had -0.5, 0.86, 0.32 = ±55°, daarvoor -0.55, 0.75, 0.35) — vaste zonrichting (× 3000 = zonpositie t.o.v. het doel)
// ---------- Andere gebouwen dimmen (vager, platter) ----------
let dim = false;
try { dim = localStorage.getItem('h3d.dim') === '1'; } catch {}
function applyDim() {
  MAT.wall.color.set(dim ? '#f7f6f3' : '#eeeae4'); MAT.roof.color.set(dim ? '#e6e3de' : '#bdb5ab');
  const k = dim ? 1 - night : 0; // 's avonds geen eigen licht op gewone panden
  MAT.wall.emissive.setScalar(0.0703 * k); MAT.roof.emissive.setScalar(0.0437 * k); // = #4a4a4a / #3a3a3a (lineair)
  U.uDim.value = dim ? 1 : 0;
  redraw();
}
let night = 0, nightGoal = 0; // 0 = dag, 1 = nacht (zie "Licht")
applyDim();
H.setDim = on => { dim = !!on; try { localStorage.setItem('h3d.dim', dim ? '1' : '0'); } catch {} applyDim(); };
H.getDim = () => dim;
