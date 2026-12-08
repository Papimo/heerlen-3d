// iso/routes.js — routes (overdracht blok A): vaste wandel-/fietsroutes per vak (c.vak.routes ← tools/build-routes.cjs) + A→B-lijn.
// Looks in proef (design/32_routes.html, postMessage { h3d: 'route', v }, of ?rt=): '0' huidig (zoals paden-lint iso/looks.js),
// '3' Lichtspoor (vaste routes zacht, A→B fel met pulsen A→B), '4' Lint in de lucht (zwevende band + schaduw, vlaggen bij A en B).
// Laag 'routes' (H.layerOn, standaard aan). A→B nu alleen het voorbeeld uit data/routes-g.js (demo), zichtbaar in de proef.
(() => {
  if (typeof H3D === 'undefined' || !H3D.on || !H3D.U?.uLkT) return;
  const H = H3D, U = H.U, G = window.H3D_DATA?.routesG;
  const O = H.toRD(new THREE.Vector3(0, 0, 0));
  const iso = () => H.getMode?.() === 'iso';
  const on = () => H.layerOn?.('routes') !== false;
  const hRel = (x, y) => H.heightAt(x + O[0], y + O[1]);
  const chunkOf = c => c.i + '_' + c.j;
  const q = new URLSearchParams(location.search);
  let look = q.get('rt') || '0', demoOn = q.has('rt'), show = q.get('rtshow') || 'beide'; // show: 'beide' | 'ab' | 'vast' (proef: één ding tegelijk)
  const LIFT = { '0': 0, '3': 0, '4': 1 };

  // ---------- materiaal: één shader, stijl via uSt; per mesh eigen uAB (A→B) en uSh (schaduw van het zwevende lint) ----------
  const SU = { uLkT: U.uLkT, uMpp: { value: 1 }, uNight: U.uNight || { value: 0 }, uSt: { value: 0 } };
  const mkMat = (ab, sh) => new THREE.ShaderMaterial({
    uniforms: { ...SU, uAB: { value: ab }, uSh: { value: sh } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    vertexShader: `#include <common>
      attribute vec2 aN; attribute vec3 aS; uniform float uMpp, uSt, uAB, uSh; varying vec3 vS;
      void main() { // aS = (dwars −1..1, afstand m, masker 1 wandel / 2 fiets / 3 beide)
        float w = uSt < 0.5 ? max(3.4, 4.0 * uMpp) : uSt < 3.5 ? max(2.2, 2.6 * uMpp) : max(1.6, 2.2 * uMpp); // halve breedte (m), ≥ ±4–8 px
        if (uAB > 0.5) w *= uSt < 3.5 ? 1.9 : 2.4;
        float lift = uSt > 3.5 && uSh < 0.5 ? max(uAB > 0.5 ? 9.0 : 3.5, (uAB > 0.5 ? 26.0 : 9.0) * uMpp) : 0.0; // Lint in de lucht: zweven (m)
        if (uSh > 0.5) w *= 1.25;
        vec3 p = position + vec3(aN.x, 0.0, aN.y) * aS.x * w + vec3(0.0, lift, 0.0); vS = aS;
        vec4 mvPosition = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mvPosition; vMrtV = mvPosition.xyz; vMrtV.z += mrtOff();
      }`,
    fragmentShader: `#include <common>
      uniform float uLkT, uNight, uSt, uAB, uSh; varying vec3 vS;
      void main() {
        float a = abs(vS.x), bike = vS.z > 1.5 && vS.z < 2.5 ? 1.0 : 0.0, both = vS.z > 2.5 ? 1.0 : 0.0;
        vec3 c; float al;
        if (uSh > 0.5) { // schaduw onder het zwevende lint
          c = vec3(0.05, 0.06, 0.12); al = (1.0 - smoothstep(0.3, 1.0, a)) * (uAB > 0.5 ? 0.42 : 0.26);
        } else if (uSt < 0.5) { // 0 · huidig: paden-lint (amber, gele kern, lopende lichtjes)
          float core = 1.0 - smoothstep(0.14, 0.34, a), glow = 1.0 - smoothstep(0.25, 1.0, a);
          c = mix(vec3(1.0, 0.3, 0.0), vec3(1.0, 0.78, 0.32), core);
          if (bike > 0.5) c = mix(vec3(0.0, 0.45, 1.0), vec3(0.55, 0.85, 1.0), core);
          al = max(core, glow * 0.8);
          float d = fract((vS.y - uLkT * 4.0) / 30.0), b = smoothstep(0.0, 0.05, d) * (1.0 - smoothstep(0.05, 0.16, d)); c = mix(c, vec3(1.0), b * 0.9); al = max(al, b * glow);
          c *= 1.0 + uNight * 0.6;
        } else if (uSt < 3.5) { // 3 · Lichtspoor
          float core = 1.0 - smoothstep(0.08, 0.26, a), glow = pow(1.0 - smoothstep(0.0, 1.0, a), 1.6);
          vec3 tint = mix(vec3(1.0, 0.62, 0.22), vec3(0.25, 0.9, 0.75), bike); tint = mix(tint, vec3(1.0, 0.9, 0.55), both);
          if (uAB > 0.5) {
            tint = vec3(1.0, 0.22, 0.42);
            float d = fract((vS.y - uLkT * 22.0) / 70.0), pulse = smoothstep(0.0, 0.03, d) * (1.0 - smoothstep(0.03, 0.35, d)); // pulsen lopen van A naar B
            c = mix(tint, vec3(1.0, 0.85, 0.9), core * 0.8 + pulse * 0.6); al = max(core, glow * (0.75 + pulse * 0.25));
          } else { c = mix(tint, vec3(1.0, 0.95, 0.85), core * 0.6); al = max(core * 0.55, glow * 0.38); }
          c *= 1.0 + uNight * (uAB > 0.5 ? 1.2 : 0.8);
        } else { // 4 · Lint in de lucht: dichte band met donkere zoom en pijltjes
          float edge = smoothstep(0.62, 0.8, a);
          vec3 tint = mix(vec3(0.93, 0.36, 0.16), vec3(0.12, 0.6, 0.45), bike); tint = mix(tint, vec3(0.9, 0.62, 0.12), both);
          if (uAB > 0.5) {
            tint = vec3(0.95, 0.2, 0.38);
            float d = fract((vS.y - uLkT * 6.0) / 24.0), ch = step(abs(a) * 0.35 + abs(d - 0.5) * 2.0, 0.42) * (1.0 - step(abs(a) * 0.35 + abs(d - 0.38) * 2.0, 0.42)); // chevron
            tint = mix(tint, vec3(1.0), ch * 0.85);
          }
          c = mix(tint, tint * 0.35, edge); al = (1.0 - smoothstep(0.9, 1.0, a)) * (uAB > 0.5 ? 1.0 : 0.85);
          c *= 1.0 + uNight * 0.5;
        }
        gl_FragColor = vec4(c, al);
        #ifdef gl_FragColor
        gNrm = gOut(normalize(cross(dFdx(vMrtV), dFdy(vMrtV))), mrtOff() - vMrtV.z - 1.0); // diepte nodig: kern/post.js legt de bewegende laag alleen over waar die diepte > 0 en dichterbij is. 1 m naar voren (padMat: 25 m → vegen boven de lijn; 0 → lijn weg bij stilstand)
        #endif
        #include <colorspace_fragment>
      }` });
  // ?webgpu: zelfde lint als node-materiaal (ShaderMaterial bestaat daar niet); uAB/uSh zijn per materiaal vast → JS-takken
  const mkMatG = (ab, sh) => {
    const L = H.gpuLib(), T = L.T, f = T.float, v3 = T.vec3, St = L.un(SU.uSt), Mpp = L.un(SU.uMpp), Ni = L.un(SU.uNight), LkT = L.un(SU.uLkT);
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const aN = T.attribute('aN', 'vec2'), aS = T.attribute('aS', 'vec3');
    let w = T.select(St.lessThan(0.5), T.max(f(3.4), Mpp.mul(4)), T.select(St.lessThan(3.5), T.max(f(2.2), Mpp.mul(2.6)), T.max(f(1.6), Mpp.mul(2.2))));
    if (ab) w = w.mul(T.select(St.lessThan(3.5), f(1.9), f(2.4)));
    if (sh) w = w.mul(1.25);
    const lift = sh ? f(0) : T.select(St.greaterThan(3.5), T.max(f(ab ? 9 : 3.5), Mpp.mul(ab ? 26 : 9)), f(0));
    m.positionNode = T.positionGeometry.add(v3(aN.x, 0, aN.y).mul(aS.x).mul(w)).add(v3(0, lift, 0));
    m.outputNode = T.Fn(() => {
      const vS = T.varying(aS), a = vS.x.abs(), bike = T.select(vS.z.greaterThan(1.5).and(vS.z.lessThan(2.5)), f(1), f(0)), both = T.select(vS.z.greaterThan(2.5), f(1), f(0));
      const c = v3(0).toVar(), al = f(0).toVar();
      if (sh) { c.assign(v3(0.05, 0.06, 0.12)); al.assign(f(1).sub(T.smoothstep(0.3, 1, a)).mul(ab ? 0.42 : 0.26)); } // schaduw onder het zwevende lint
      else T.If(St.lessThan(0.5), () => { // 0 · paden-lint
        const core = f(1).sub(T.smoothstep(0.14, 0.34, a)), glow = f(1).sub(T.smoothstep(0.25, 1, a));
        c.assign(T.select(bike.greaterThan(0.5), T.mix(v3(0, 0.45, 1), v3(0.55, 0.85, 1), core), T.mix(v3(1, 0.3, 0), v3(1, 0.78, 0.32), core)));
        al.assign(T.max(core, glow.mul(0.8)));
        const d = T.fract(vS.y.sub(LkT.mul(4)).div(30)), b = T.smoothstep(0, 0.05, d).mul(f(1).sub(T.smoothstep(0.05, 0.16, d)));
        c.assign(T.mix(c, v3(1), b.mul(0.9))); al.assign(T.max(al, b.mul(glow)));
        c.mulAssign(Ni.mul(0.6).add(1));
      }).ElseIf(St.lessThan(3.5), () => { // 3 · Lichtspoor
        const core = f(1).sub(T.smoothstep(0.08, 0.26, a)), glow = T.pow(f(1).sub(T.smoothstep(0, 1, a)), 1.6);
        if (ab) { const d = T.fract(vS.y.sub(LkT.mul(22)).div(70)), pulse = T.smoothstep(0, 0.03, d).mul(f(1).sub(T.smoothstep(0.03, 0.35, d)));
          c.assign(T.mix(v3(1, 0.22, 0.42), v3(1, 0.85, 0.9), core.mul(0.8).add(pulse.mul(0.6)))); al.assign(T.max(core, glow.mul(pulse.mul(0.25).add(0.75)))); }
        else { const tint = T.mix(T.mix(v3(1, 0.62, 0.22), v3(0.25, 0.9, 0.75), bike), v3(1, 0.9, 0.55), both);
          c.assign(T.mix(tint, v3(1, 0.95, 0.85), core.mul(0.6))); al.assign(T.max(core.mul(0.55), glow.mul(0.38))); }
        c.mulAssign(Ni.mul(ab ? 1.2 : 0.8).add(1));
      }).Else(() => { // 4 · Lint in de lucht
        const edge = T.smoothstep(0.62, 0.8, a);
        let tint;
        if (ab) { const d = T.fract(vS.y.sub(LkT.mul(6)).div(24)), q = a.mul(0.35), ch = T.step(q.add(d.sub(0.5).abs().mul(2)), 0.42).mul(f(1).sub(T.step(q.add(d.sub(0.38).abs().mul(2)), 0.42))); // chevron
          tint = T.mix(v3(0.95, 0.2, 0.38), v3(1), ch.mul(0.85)); }
        else tint = T.mix(T.mix(v3(0.93, 0.36, 0.16), v3(0.12, 0.6, 0.45), bike), v3(0.9, 0.62, 0.12), both);
        c.assign(T.mix(tint, tint.mul(0.35), edge)); al.assign(f(1).sub(T.smoothstep(0.9, 1, a)).mul(ab ? 1 : 0.85));
        c.mulAssign(Ni.mul(0.5).add(1));
      });
      return T.vec4(c, al);
    })();
    return m;
  };
  const MAT = H.GPU ? { r: mkMatG(0, 0), rs: mkMatG(0, 1), ab: mkMatG(1, 0), abs: mkMatG(1, 1) } : { r: mkMat(0, 0), rs: mkMat(0, 1), ab: mkMat(1, 0), abs: mkMat(1, 1) };

  // ---------- lint-geometrie uit lijnen [masker, x, y, …] (halve m t.o.v. origin) ----------
  function ribbon(lines, yOff) {
    const P = [], N = [], S = [], I = [];
    for (const ln of lines) {
      const kind = ln[0] & 3, pts = []; // code = masker | gemeente << 2
      for (let i = 1; i + 1 < ln.length; i += 2) pts.push([ln[i] / 2, ln[i + 1] / 2]);
      const R = []; for (let i = 0; i < pts.length; i++) { if (i) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) / 5); for (let s = 1; s < n; s++) R.push([ax + (bx - ax) * s / n, ay + (by - ay) * s / n]); } R.push(pts[i]); }
      if (R.length < 2) continue;
      let u = 0;
      for (let i = 0; i < R.length; i++) {
        const a = R[Math.max(0, i - 1)], b = R[Math.min(R.length - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
        if (i) u += Math.hypot(R[i][0] - R[i - 1][0], R[i][1] - R[i - 1][1]);
        const y = hRel(R[i][0], R[i][1]) + yOff, v = P.length / 3;
        for (const sd of [-1, 1]) { P.push(R[i][0], y, -R[i][1]); N.push(-dy / l, -dx / l); S.push(sd, u, kind); }
        if (i) I.push(v - 2, v - 1, v, v - 1, v + 1, v);
      }
    }
    if (!I.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 2)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 3)); g.setIndex(I);
    return g;
  }
  const add = (g, mat, ro) => { const m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.renderOrder = ro; H.addDynamic(m); return m; };

  // ---------- vaste routes per vak ----------
  const per = new Map(); // vak → { m, s }
  function chunk(c) {
    const k = chunkOf(c); if (!c.vak?.routes || per.has(k)) return;
    const A = H.areaInfo || {}, off = new Set((A.offParts || []).map(p => p.name)), PA = A.allParts || [];
    const L = c.vak.routes.filter(ln => !off.has(PA[ln[0] >> 2]?.name)); // alleen gemeenten die aan staan
    const g = ribbon(L, 0.6); if (!g) return;
    per.set(k, { m: add(g, MAT.r, 2), s: add(g, MAT.rs, 1) });
  }

  // ---------- A→B (voorbeeld) + vlaggen ----------
  let ab = null;
  function buildDemo() {
    if (ab || !G?.demo?.length) return;
    const d = G.demo, g = ribbon([[1, ...d]], 0.8); if (!g) return;
    const flag = (x, y, col) => {
      const grp = new THREE.Group(), h = 16, mat = new THREE.MeshBasicMaterial({ color: col });
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, h, 6), new THREE.MeshBasicMaterial({ color: 0x2b2620 })); pole.position.y = h / 2;
      const tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(7, -2.5), new THREE.Vector2(0, -5)]);
      const fl = new THREE.Mesh(new THREE.ShapeGeometry(tri), mat); fl.material.side = THREE.DoubleSide; fl.position.set(0.3, h, 0);
      grp.add(pole, fl); grp.position.set(x, hRel(x, y), -y); grp.visible = false; H.addDynamic(grp); return grp;
    };
    ab = { m: add(g, MAT.ab, 4), s: add(g, MAT.abs, 3), A: flag(d[0] / 2, d[1] / 2, 0x16a34a), B: flag(d[d.length - 2] / 2, d[d.length - 1] / 2, 0xdc2626) };
  }
  H.routeDemoCenter = () => { const d = G?.demo; if (!d?.length) return null; let x = 0, y = 0, n = d.length / 2; for (let i = 0; i < d.length; i += 2) { x += d[i] / 2; y += d[i + 1] / 2; } return [x / n + O[0], y / n + O[1]]; };

  // ---------- aan/uit + stijl ----------
  function apply() {
    const vis = iso() && on(), lift = LIFT[look] || 0;
    SU.uSt.value = +look || 0;
    const vv = vis && show !== 'ab';
    for (const { m, s } of per.values()) { m.visible = vv; s.visible = vv && !!lift; }
    if (ab) { const v = vis && demoOn && show !== 'vast'; ab.m.visible = v; ab.s.visible = v && !!lift; ab.A.visible = ab.B.visible = v && look === '4'; }
    H.redraw?.();
  }
  H.setRouteLook = (v, demo = true) => { look = String(v); demoOn = demo; if (demo) buildDemo(); apply(); };
  addEventListener('message', e => {
    const d = e.data || {}; if (d.h3d !== 'route') return;
    if (d.show) { show = d.show; apply(); }
    if (d.v != null) H.setRouteLook(d.v, d.demo !== false);
    if (d.fly && d.x) H.flyTo(d.x, d.y, { half: d.half || 160 });
    else if (d.fly) { const c = H.routeDemoCenter(); if (c) H.flyTo(c[0], c[1], { dist: d.dist || 900 }); }
  });
  const drop = k => { const r = per.get(k); if (r) { for (const m of [r.m, r.s]) m.parent?.remove(m); r.m.geometry.dispose(); per.delete(k); } };
  H.on('unchunk', c => { drop(chunkOf(c)); H.redraw?.(); });
  H.on('gem', () => { for (const k of [...per.keys()]) drop(k); if (H.chunks) for (const c of H.chunks.values()) if (c.dem) chunk(c); apply(); }); // gemeente aan/uit
  H.on('chunk', c => { if (!c.dem) return; chunk(c); apply(); });
  if (H.chunks) for (const c of H.chunks.values()) if (c.dem) chunk(c);
  H.on('layer', k => { if (k === 'routes') apply(); }); H.on('mode', apply);
  H.on('frame', () => { SU.uMpp.value = iso() ? 2 * (H.isoHalf?.() || 800) / Math.max(1, innerHeight) : 1; });
  if (demoOn) { // proef (design/32): wandelpaden uit zonder de bewaarde laagkeuze van de gebruiker te wijzigen
    buildDemo();
    const keep = localStorage.getItem('h3d.layers'); H.setLayer?.('paden', false); try { if (keep) localStorage.setItem('h3d.layers', keep); else localStorage.removeItem('h3d.layers'); } catch {}
  }
  apply();
})();
