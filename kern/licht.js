// Zuid-Limburg 3D — kern/licht.js: luchtstijl bij rijden (keuze), kleurlijsten daken/gevels voor kern/shaders.js (TSL).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// Fase 3 (v0.23): GLSL-licht (LIT_PARS/LIT_MAIN/addLit/addCel, eigen zachte schaduw softSh/shPC → three-PCF), koepel-lucht SKY_DOME, GLSL-dak/gevelstukken
// (ROOF_MIJN, ANIME_*, BIZ_COMMON, PLAT_D …) en de GLSL-aanhaakpunten voor terrein/muur/dak (→ H.gpuPatch, kern/shaders.js) zijn weg.
// uSkyS: 0 huidig · 1 A helder · 2 B + wolken · 3 C anime (koepel bij rijden vervallen onder WebGPU; keuze blijft bewaard).
const SKY_STYLES = ['0', 'a', 'b', 'c'];
try { const q = QS.get('sky'), st = localStorage.getItem('h3d.sky'), v = SKY_STYLES.includes(q) ? q : SKY_STYLES.includes(st) ? st : '0'; U.uSkyS.value = SKY_STYLES.indexOf(v); } catch {}
H.skyStyle = () => SKY_STYLES[U.uSkyS.value];
H.setSky = (v, keep) => { if (SKY_STYLES.includes(v)) U.uSkyS.value = SKY_STYLES.indexOf(v); if (!keep) try { localStorage.setItem('h3d.sky', v); } catch {} redraw(); emit('skystyle', v); };
// kleurlijsten (hex, sRGB) voor de TSL-paletten in kern/shaders.js; design/15_anime.html kleur C "Mix op bouwjaar", design/16 bedrijfspanden
const W_BRICK = ['#c4836a', '#b5745c', '#d59c7e', '#ead8c2', '#e4cfae', '#c99a7c'], W_PALE = ['#e9d9b8', '#dcc79a', '#e3b99a', '#c9d1b4', '#bfcbd3', '#e6dccb', '#d8bfa0'];
const W_MOD = ['#c9a86e', '#a7826a', '#8f6f6a', '#b99a7a']; // jaren 70/80-baksteen: geelbruin, paarsbruin
const R_OLD = KL?.dak ? KL.dak.old : !R3KLEUR ? ['#a8463a', '#b5503d', '#93412f'] : ['#a2564a', '#ad5f4d', '#8f4d3d'], R_MID = KL?.dak ? KL.dak.mid : !R3KLEUR ? ['#d06a3e', '#de7c48', '#c75f38'] : ['#c2725a', '#cb7f5f', '#b86a50'], R_NEW = KL?.dak ? KL.dak.nw : ['#454952', '#5a616c', '#6f7378']; // KL = ?kleur (kern/palet.js KLEUREN)
const MIJN = ['#6b4a36', '#a8432e', '#c8963a', '#5f6b3a', '#4a5f72', '#7a4e5e', '#2f5f6b', '#b5713a'];
