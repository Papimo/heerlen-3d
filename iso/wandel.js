// iso/wandel.js — Wandeling uitzetten: beginpunt + km, Rondje of Enkele reis, willekeurig over de wandelgraaf (data/wandel.js ← tools/wandelgraaf.cjs, pas geladen bij gebruik).
// Paneel #wandel (knop 🥾 #wandelbtn), beginpunt = klik op de kaart (ui.js pick → H.wandel.pick) of knop "🥾 Wandeling vanaf hier" in elk kaartje (ui.js card → H.wandel.decorate).
// Lijn = gewone ondoorzichtige mesh in de scène (níet de bewegende laag, zie wiki Valkuilen), breedte in px via projectiematrix (uVH); start/finish = DOM-vlaggen (#wflags).
(() => {
  if (typeof H3D === 'undefined' || !H3D.on) return;
  const H = H3D, $ = id => document.getElementById(id);
  const KF = [0.8, 1, 1.6, 1.15]; // kosten per soort: pad, woonstraat, drukkere weg, trap
  const SPEED = 4.5; // km/u
  let G = null, loading = null;

  // ---------- graaf ----------
  const dec = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
  function prep(d) {
    const g = { n: d.n, m: d.m, N: dec(d.N, Int32Array), NG: dec(d.NG, Uint8Array), E: dec(d.E, Uint32Array), EL: dec(d.EL, Uint32Array), EK: dec(d.EK, Uint8Array), GO: dec(d.GO, Uint32Array), GP: dec(d.GP, Int32Array) };
    const deg = new Uint32Array(g.n + 1);
    for (let e = 0; e < g.m; e++) { deg[g.E[2 * e] + 1]++; deg[g.E[2 * e + 1] + 1]++; }
    for (let i = 0; i < g.n; i++) deg[i + 1] += deg[i];
    const fill = deg.slice(0, g.n), adj = new Uint32Array(2 * g.m);
    for (let e = 0; e < g.m; e++) { adj[fill[g.E[2 * e]]++] = e; adj[fill[g.E[2 * e + 1]]++] = e; }
    g.AS = deg; g.AE = adj;
    g.grid = new Map(); // 100 m-cellen → knopen
    for (let i = 0; i < g.n; i++) { const k = Math.floor(g.N[2 * i] / 200) + ',' + Math.floor(g.N[2 * i + 1] / 200); let a = g.grid.get(k); if (!a) g.grid.set(k, a = []); a.push(i); }
    g.dist = new Float64Array(g.n); g.len = new Float64Array(g.n); g.prev = new Int32Array(g.n); g.pen = new Uint8Array(g.m); g.jit = new Float32Array(g.m);
    return g;
  }
  function load() {
    if (G) return Promise.resolve(G);
    return loading ||= new Promise((res, rej) => {
      const s = document.createElement('script'); s.src = 'data/wandel.js';
      s.onload = () => { s.remove(); const d = window.H3D_DATA?.wandel; if (!d) { loading = null; return rej(new Error('geen wandeldata')); } G = prep(d); delete window.H3D_DATA.wandel; res(G); };
      s.onerror = () => { s.remove(); loading = null; rej(new Error('data/wandel.js ontbreekt')); };
      document.head.appendChild(s);
    });
  }
  const O = () => H.areaInfo.origin;
  const nx = i => G.N[2 * i] / 2, ny = i => G.N[2 * i + 1] / 2;
  function allowed() { // gemeente-index → aan? (uitgezette gemeenten = geen route)
    const A = H.areaInfo || {}, off = new Set((A.offParts || []).map(p => p.name)), P = A.allParts || [];
    return P.map(p => !off.has(p.name));
  }
  function nearest(x, y, ok, need) { // x,y in m t.o.v. origin; need(i) = extra eis (bereikbaar)
    const cx = Math.floor(x / 100), cy = Math.floor(y / 100);
    let best = -1, bd = Infinity;
    for (let r = 0; r < 12; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        const a = G.grid.get((cx + i) + ',' + (cy + j)); if (!a) continue;
        for (const k of a) { if (ok[G.NG[k]] === false || (need && !need(k))) continue; const d = Math.hypot(nx(k) - x, ny(k) - y); if (d < bd) { bd = d; best = k; } }
      }
      if (best >= 0 && bd < r * 100) break;
    }
    return best;
  }
  // Dijkstra vanaf src (stopt bij dst als gegeven); kosten = lengte × soort × toeval (jit) × straf voor al gelopen randen
  function dijkstra(src, dst, ok) {
    const { dist, len, prev, E, EL, EK, AS, AE, NG, pen, jit } = G;
    dist.fill(Infinity); prev.fill(-1); dist[src] = 0; len[src] = 0;
    const hc = [0], hn = [src]; // binaire hoop
    const push = (c, v) => { let i = hc.length; hc.push(c); hn.push(v); while (i) { const p = (i - 1) >> 1; if (hc[p] <= c) break; hc[i] = hc[p]; hn[i] = hn[p]; i = p; } hc[i] = c; hn[i] = v; };
    const pop = () => { const v = hn[0], lc = hc.pop(), ln = hn.pop(); if (hc.length) { let i = 0; for (;;) { let a = 2 * i + 1; if (a >= hc.length) break; if (a + 1 < hc.length && hc[a + 1] < hc[a]) a++; if (hc[a] >= lc) break; hc[i] = hc[a]; hn[i] = hn[a]; i = a; } hc[i] = lc; hn[i] = ln; } return v; };
    while (hc.length) {
      const c = hc[0], v = pop(); if (c > dist[v]) continue; if (v === dst) break;
      for (let k = AS[v]; k < AS[v + 1]; k++) {
        const e = AE[k], u = E[2 * e] === v ? E[2 * e + 1] : E[2 * e];
        if (ok[NG[u]] === false) continue;
        const L = EL[e] / 10, nc = c + L * KF[EK[e]] * jit[e] * (pen[e] ? 4 : 1);
        if (nc < dist[u]) { dist[u] = nc; len[u] = len[v] + L; prev[u] = e; push(nc, u); }
      }
    }
  }
  function pathTo(src, dst) { // randen [e, vooruit] van src naar dst (na dijkstra)
    const out = []; let v = dst;
    while (v !== src) { const e = G.prev[v]; if (e < 0) return null; const a = G.E[2 * e]; out.push([e, a !== v]); v = a === v ? G.E[2 * e + 1] : a; }
    return out.reverse();
  }
  const legLen = P => P.reduce((s, [e]) => s + G.EL[e] / 10, 0);
  function points(P) { // randen → punten [x,y] (m t.o.v. origin)
    const pts = [];
    const put = (x, y) => { const l = pts[pts.length - 1]; if (!l || l[0] !== x || l[1] !== y) pts.push([x, y]); };
    for (const [e, fw] of P) {
      const a = G.E[2 * e], b = G.E[2 * e + 1], mid = [];
      for (let k = G.GO[e]; k < G.GO[e + 1]; k++) mid.push([G.GP[2 * k] / 2, G.GP[2 * k + 1] / 2]);
      const seq = [[nx(a), ny(a)], ...mid, [nx(b), ny(b)]];
      if (!fw) seq.reverse();
      for (const p of seq) put(p[0], p[1]);
    }
    return pts;
  }
  const shuffleJit = () => { for (let e = 0; e < G.m; e++) G.jit[e] = 0.75 + Math.random() * 0.5; };

  function roundTrip(A, L, ok) {
    let best = null, scale = 1 / 3.6;
    for (let t = 0; t < 14; t++) {
      shuffleJit(); G.pen.fill(0);
      const th = Math.random() * Math.PI * 2, sp = (50 + Math.random() * 40) * Math.PI / 180, r = L * scale;
      const p1 = nearest(nx(A) + r * Math.cos(th), ny(A) + r * Math.sin(th), ok), p2 = nearest(nx(A) + r * Math.cos(th + sp), ny(A) + r * Math.sin(th + sp), ok);
      if (p1 < 0 || p2 < 0 || p1 === A || p2 === A || p1 === p2) { scale *= 0.9; continue; }
      const legs = []; let fail = false;
      for (const [s, d] of [[A, p1], [p1, p2], [p2, A]]) {
        dijkstra(s, d, ok); const P = pathTo(s, d); if (!P) { fail = true; break; }
        for (const [e] of P) G.pen[e] = 1; legs.push(...P);
      }
      if (fail) continue;
      const len = legLen(legs), seen = new Set(); let dup = 0;
      for (const [e] of legs) { if (seen.has(e)) dup += G.EL[e] / 10; seen.add(e); }
      const err = Math.abs(len - L) / L, score = err + (dup / len) * 0.6;
      if (!best || score < best.score) best = { score, legs, len, err };
      if (err < 0.08 && dup / len < 0.15) break;
      scale = Math.min(0.5, Math.max(0.1, scale * Math.pow(L / len, 0.8)));
    }
    return best;
  }
  function oneWay(A, L, ok) {
    shuffleJit(); G.pen.fill(0); dijkstra(A, -1, ok);
    let c = [], lo = 0.94, hi = 1.06;
    for (let tries = 0; tries < 4 && !c.length; tries++, lo -= 0.06, hi += 0.06)
      for (let i = 0; i < G.n; i++) { const l = G.len[i]; if (G.dist[i] < Infinity && l >= L * lo && l <= L * hi && Math.hypot(nx(i) - nx(A), ny(i) - ny(A)) > L * 0.35) c.push(i); }
    if (!c.length) return null;
    const B = c[Math.random() * c.length | 0], legs = pathTo(A, B);
    return legs && { legs, len: legLen(legs) };
  }

  // ---------- tekenen ----------
  const UHW = { value: 3 }; // halve breedte (m) = ±6 px, bijgewerkt op 'frame' alleen als de zoom verandert
  const hwNow = () => { const c = H.camera?.(); return c?.isOrthographicCamera ? Math.max(1.4, 6 * (c.top - c.bottom) / c.zoom / innerHeight) : 1.6; };
  const MAT = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, depthTest: false, depthWrite: false }) // altijd bovenop: wegen/grond dekten de lijn af (ook met 1,2 m optillen);
  MAT.onBeforeCompile = s => {
    s.uniforms.uHW = UHW;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aW; uniform float uHW; varying float vSd;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + vec3(aW.x, 0.0, aW.y) * aW.z * uHW; vSd = aW.z;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vSd;')
      .replace('vec4 diffuseColor = vec4( diffuse, opacity );', 'vec4 diffuseColor = vec4(mix(vec3(0.85, 0.13, 0.33), vec3(1.0), smoothstep(0.6, 0.7, abs(vSd))), opacity);');
  };
  MAT.customProgramCacheKey = () => 'wandel1';
  if (H.GPU) { const L = H.gpuLib(), T = L.T, aW = T.attribute('aW', 'vec3'); // ?webgpu: zelfde lint als node-knopen (three neemt ze bij het omzetten over)
    MAT.positionNode = T.positionGeometry.add(T.vec3(aW.x, 0, aW.y).mul(aW.z).mul(L.un(UHW)));
    MAT.colorNode = T.mix(T.vec3(0.85, 0.13, 0.33), T.vec3(1), T.smoothstep(0.6, 0.7, T.varying(aW.z).abs())); }
  let mesh = null, route = null;
  function ribbon(pts) {
    const R = []; // herbemonsterd ≤ 8 m, volgt het terrein
    for (let i = 0; i < pts.length; i++) {
      if (i) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 8); for (let s = 1; s < n; s++) R.push([ax + (bx - ax) * s / n, ay + (by - ay) * s / n]); }
      R.push(pts[i]);
    }
    const P = new Float32Array(R.length * 6), W = new Float32Array(R.length * 6), I = [];
    for (let i = 0; i < R.length; i++) {
      const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
      for (let s = 0; s < 2; s++) { const k = (i * 2 + s) * 3; P[k] = R[i][0]; P[k + 2] = -R[i][1]; W[k] = -dy / l; W[k + 1] = -dx / l; W[k + 2] = s ? 1 : -1; }
      if (i) { const v = i * 2; I.push(v - 2, v - 1, v, v - 1, v + 1, v); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aW', new THREE.BufferAttribute(W, 3)); g.setIndex(I);
    g.userData.R = R; lift(g); return g;
  }
  function lift(g) { // hoogte uit het terrein (vakken die later laden → opnieuw via 'terrain')
    const R = g.userData.R, P = g.attributes.position.array, o = O();
    for (let i = 0; i < R.length; i++) { const h = H.heightAt(R[i][0] + o[0], R[i][1] + o[1]) + 1.2; P[i * 6 + 1] = P[i * 6 + 4] = h; }
    g.attributes.position.needsUpdate = true; g.computeBoundingSphere();
  }
  let liftT = 0;
  H.on('terrain', () => { if (!mesh) return; clearTimeout(liftT); liftT = setTimeout(() => { if (mesh) { lift(mesh.geometry); H.redraw(); } }, 300); });
  function clearMesh() { if (mesh) { mesh.removeFromParent(); mesh.geometry.dispose(); mesh = null; H.redraw(); } }
  function show(pts) {
    clearMesh();
    mesh = new THREE.Mesh(ribbon(pts), MAT); mesh.frustumCulled = false; mesh.renderOrder = 50; mesh.name = 'wandeling';
    UHW.value = hwNow(); H.scene.add(mesh); H.redraw();
  }

  // ---------- vlaggen (DOM, volgen de camera op 'frame') ----------
  const flags = document.createElement('div'); flags.id = 'wflags'; document.body.appendChild(flags);
  const F = { A: null, B: null };
  function setFlag(k, p, txt) {
    if (!p) { F[k]?.el.remove(); F[k] = null; return; }
    if (!F[k]) { const el = document.createElement('div'); el.className = 'wflag ' + k; flags.appendChild(el); F[k] = { el }; }
    F[k].p = p; F[k].el.textContent = txt; placeFlags();
  }
  const V = new THREE.Vector3();
  function placeFlags() {
    const cam = H.camera?.(); if (!cam) return; const o = O();
    for (const k of ['A', 'B']) {
      const f = F[k]; if (!f) continue;
      V.set(f.p[0], H.heightAt(f.p[0] + o[0], f.p[1] + o[1]) + 1.2, -f.p[1]).project(cam);
      const vis = V.z < 1 && Math.abs(V.x) < 1.2 && Math.abs(V.y) < 1.2;
      f.el.style.display = vis ? '' : 'none';
      if (vis) f.el.style.transform = `translate(${(V.x + 1) / 2 * innerWidth}px, ${(1 - V.y) / 2 * innerHeight}px)`;
    }
  }
  H.on('frame', () => { placeFlags(); if (mesh) { const w = hwNow(); if (Math.abs(w - UHW.value) / UHW.value > 0.05) { UHW.value = w; H.redraw(); } } });

  // ---------- paneel ----------
  const st = { start: null, km: +(localStorage.getItem('h3d.wkm') || 5), kind: localStorage.getItem('h3d.wkind') || 'rond', picking: false, busy: false };
  const panel = document.createElement('div'); panel.id = 'wandel'; panel.hidden = true;
  panel.innerHTML = `<button class="x" data-w="close" title="Sluiten">×</button><h3>🥾 Wandeling</h3>
    <div class="wrow"><b>Begin</b><span id="wstart"></span></div>
    <div class="wrow"><b>Afstand</b><span class="wkm"><button data-w="min">−</button><input id="wkm" type="number" min="1" max="40" step="0.5"><i>km</i><button data-w="plus">+</button></span></div>
    <div class="wseg"><button data-kind="rond">⟳ Rondje</button><button data-kind="enkel">→ Enkele reis</button></div>
    <button id="wgo" class="wgo" data-w="go"></button>
    <div id="wres"></div>`;
  document.body.appendChild(panel);
  const kmIn = $('wkm');
  const fmt = (v, d = 1) => v.toFixed(d).replace('.', ',');
  function render() {
    kmIn.value = st.km;
    panel.querySelectorAll('[data-kind]').forEach(b => b.classList.toggle('on', b.dataset.kind === st.kind));
    $('wstart').innerHTML = st.picking ? '<span class="wpick">Klik op de kaart…</span>'
      : st.start ? `<span>gekozen</span> <button data-w="pick">ander punt</button>` : '<button data-w="pick">Kies op de kaart</button>';
    const go = $('wgo'); go.textContent = st.busy ? 'Even zoeken…' : route ? '🎲 Andere route' : 'Maak route'; go.disabled = st.busy || !st.start;
    $('wbtn')?.classList.toggle('on', !panel.hidden);
  }
  function open(on = true) {
    panel.hidden = !on;
    if (on) { if (!st.start) st.picking = true; load().catch(e => { $('wres').textContent = 'Kan wandeldata niet laden: ' + e.message; }); }
    else { st.picking = false; }
    render();
  }
  function setStart(x, y) { // RD
    const o = O(); st.start = [x - o[0], y - o[1]]; st.picking = false; route = null;
    clearMesh(); setFlag('B', null); setFlag('A', st.start, '🚩'); $('wres').textContent = '';
    if (panel.hidden) panel.hidden = false;
    make();
  }
  async function make() {
    if (!st.start || st.busy) return;
    st.busy = true; render();
    try {
      await load(); await new Promise(r => setTimeout(r, 30)); // knoptekst eerst tonen
      const ok = allowed(), A = nearest(st.start[0], st.start[1], ok);
      if (A < 0) throw new Error('Geen pad in de buurt van dit punt.');
      const L = st.km * 1000, r = st.kind === 'rond' ? roundTrip(A, L, ok) : oneWay(A, L, ok);
      if (!r) throw new Error(st.kind === 'rond' ? 'Geen rondje gevonden; probeer een ander punt of afstand.' : 'Niet zo ver te lopen vanaf hier (gebied te klein); kies minder km.');
      const pts = points(r.legs); route = { pts, len: r.len, kind: st.kind };
      show(pts);
      setFlag('A', [nx(A), ny(A)], '🚩'); setFlag('B', st.kind === 'rond' ? null : pts[pts.length - 1], '🏁');
      const min = Math.round(r.len / 1000 / SPEED * 60);
      $('wres').innerHTML = `<b>${fmt(r.len / 1000)} km</b> · ${st.kind === 'rond' ? 'rondje' : 'enkele reis'} · ±${min >= 60 ? Math.floor(min / 60) + ' u ' + (min % 60) + ' min' : min + ' min'} lopen`;
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      const o = O(), asp = innerWidth / innerHeight;
      H.flyTo((x0 + x1) / 2 + o[0], (y0 + y1) / 2 + o[1], { half: Math.max(150, Math.max(y1 - y0, (x1 - x0) / asp) * 0.62), ms: 1100, arc: false });
    } catch (e) { $('wres').textContent = e.message; }
    st.busy = false; render();
  }
  function clearAll() { route = null; st.start = null; clearMesh(); setFlag('A', null); setFlag('B', null); $('wres').textContent = ''; }
  panel.addEventListener('click', e => {
    const k = e.target.closest('[data-kind]'); if (k) { st.kind = k.dataset.kind; localStorage.setItem('h3d.wkind', st.kind); route = null; render(); if (st.start) make(); return; }
    const w = e.target.closest('[data-w]')?.dataset.w;
    if (w === 'close') { open(false); clearAll(); render(); }
    else if (w === 'pick') { st.picking = true; render(); }
    else if (w === 'go') make();
    else if (w === 'min' || w === 'plus') { st.km = Math.min(40, Math.max(1, st.km + (w === 'plus' ? 1 : -1))); localStorage.setItem('h3d.wkm', st.km); route = null; render(); }
  });
  kmIn.addEventListener('change', () => { const v = +kmIn.value.replace(',', '.'); if (v > 0) { st.km = Math.min(40, Math.max(1, Math.round(v * 2) / 2)); localStorage.setItem('h3d.wkm', st.km); route = null; } render(); });
  ['pointerdown', 'wheel', 'keydown'].forEach(t => panel.addEventListener(t, e => e.stopPropagation()));

  // knop in de werkbalk (naast rijden)
  const btn = document.createElement('button'); btn.id = 'wbtn'; btn.className = 'round'; btn.title = 'Wandeling uitzetten: beginpunt + km, rondje of enkele reis'; btn.textContent = '🥾';
  btn.addEventListener('click', () => open(panel.hidden));
  const db = $('drivebtn'); if (db) db.after(btn); else $('tools')?.appendChild(btn);

  H.wandel = {
    pick(hit) { if (!st.picking || panel.hidden || !hit || hit.x == null) return false; setStart(hit.x, hit.y); return true; }, // ui.js pick: true = klik opgeëist
    decorate(card) { // ui.js card(): knop "Wandeling vanaf hier" bij elk kaartje met een plek
      const acts = card.querySelector('.acts'), src = card.querySelector('[data-x][data-y]'); if (!acts || !src) return;
      const b = document.createElement('button'); b.textContent = '🥾 Wandeling vanaf hier'; b.dataset.wx = src.dataset.x; b.dataset.wy = src.dataset.y;
      b.addEventListener('click', e => { e.stopPropagation(); setStart(+b.dataset.wx, +b.dataset.wy); });
      acts.appendChild(b);
    },
    open, make, get route() { return route; },
  };
  render();
})();
