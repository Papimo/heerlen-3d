// Zuid-Limburg 3D — kern/gevels.js: gevelstijlen (design/20).
// Kern = kern/*.js (was app.js), geladen in volgorde (index.html). Gedeelde namen zijn globale const/let/function uit eerdere kern-bestanden (niet op window).
// gevelstijl B (design/20; A/D vervallen), dakrand C, kleur per pand en oplichten: kern/shaders.js palRoof/palWall/gevB (TSL).
// terrein (+ ondergrond), daken, muren: materiaalsoort in kern/shaders.js mat()
function terrMat(m) { return shadeMat(m, 'terrain'); }
MAT.roof = shadeMat(MAT.roof, 'roof'); // node-graaf (kern/shaders.js gpuMat)
MAT.wall = shadeMat(MAT.wall, 'wall');
const C = (...a) => a.map(h => new THREE.Color(h));
const SKYC = C('#d3e6f2', '#e2b79a', '#1c2640'), SUNC = C('#ffecc8', '#ffb27a', '#aebfff');
const ZEN = C('#5b9ee6', '#6a6aa8', '#070d22'), ZEN_ISO = C('#78b4ea', '#6a6aa8', '#070d22'); // lucht bovenin (verloop naar de horizon = mistkleur)
const skyCv = document.createElement('canvas'); skyCv.width = 2; skyCv.height = 128;
const skyTex = new THREE.CanvasTexture(skyCv); skyTex.colorSpace = THREE.SRGBColorSpace;
const skyH = new THREE.Color(), skyZ = new THREE.Color();
function paintSky() {
  const x = skyCv.getContext('2d'), g = x.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0, '#' + skyZ.getHexString()); g.addColorStop(0.55, '#' + skyH.getHexString()); g.addColorStop(1, '#' + skyH.getHexString());
  x.fillStyle = g; x.fillRect(0, 0, 2, 128); skyTex.needsUpdate = true;
}
const HEMI = C('#ffffff', '#7f8fb8'), HEMIG = C('#8d8577', '#2a2630');
// iso = licht A Middag zacht (design/15_anime.html): wittere zon, blauwe hemel → blauwgrijze schaduw (uShC), meer omgevingslicht
const SKYC_ISO = C('#e2f0f4', '#e2b79a', '#1c2640'), SUNC_ISO = C('#fff4e0', '#ffb27a', '#aebfff'), HEMIG_ISO = C('#c2b79f', '#2a2630');
const HEMI_ISO = C('#a9c8ef', '#7f8fb8'), SHC_DAY = new THREE.Color(0.84, 0.91, 1.1), SHC_NONE = new THREE.Color(1, 1, 1);
const lerp3 = (a, n, out) => n < 0.5 ? out.lerpColors(a[0], a[1], n * 2) : out.lerpColors(a[1], a[2], n * 2 - 2 + 1);
let lightMode = 'dag';
try { lightMode = ['dag', 'schemer', 'avond', 'nu'].includes(localStorage.getItem('h3d.light')) ? localStorage.getItem('h3d.light') : 'dag'; } catch {}
