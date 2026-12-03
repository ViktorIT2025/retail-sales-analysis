/* Retail Lens: the homepage 3D skyline, built with Three.js.
   One glowing tower per category per month, soft shadows, a reflective floor, bloom,
   drag-to-rotate, hover and click picking, a custom cursor, story/time-lapse hooks and a
   scroll-driven "flatten into a heatmap" effect. app.js drives it through the returned API. */
import * as THREE from 'three';
import { EffectComposer } from './vendor/three/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/three/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/three/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/three/postprocessing/OutputPass.js';

const SX = 1.25, SZ = 1.75, W = .8, D = 1.0, H = 5.6;
const ease = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, k) => a + (b - a) * k;

/* A column of height 1 standing on y=0: rounded vertical edges with smooth normals, flat top.
   Heights are animated with scale.y, which leaves the rounded corners undistorted. */
function column(w, d, r, seg) {
  const pts = [], hw = w / 2 - r, hd = d / 2 - r;
  [[hw, hd, 0], [-hw, hd, 1], [-hw, -hd, 2], [hw, -hd, 3]].forEach(([cx, cz, q]) => {
    for (let k = 0; k <= seg; k++) { const a = (q + k / seg) * Math.PI / 2; pts.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
  });
  const P = [], N = [], I = []; const v = (x, y, z, nx, ny, nz) => { P.push(x, y, z); N.push(nx, ny, nz); return P.length / 3 - 1; };
  const L = pts.length;
  const bot = pts.map(p => v(p[0], 0, p[1], p[2], 0, p[3])), top = pts.map(p => v(p[0], 1, p[1], p[2], 0, p[3]));
  for (let k = 0; k < L; k++) { const a = k, b = (k + 1) % L; I.push(bot[a], top[b], bot[b], bot[a], top[a], top[b]); }
  const c = v(0, 1, 0, 0, 1, 0), ring = pts.map(p => v(p[0], 1, p[1], 0, 1, 0));
  for (let k = 0; k < L; k++) I.push(c, ring[(k + 1) % L], ring[k]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);
  g.computeBoundingBox(); g.computeBoundingSphere(); return g;
}

export function createHero(opts) {
  const { mount, overlay, months, monthLabels, cats, values, reduceMotion, snapshot, onPick, onInteract, tipFor } = opts;
  let { colors, theme } = opts;
  const n = months.length, m = cats.length;
  const max = Math.max(1, ...values.flat());
  const base = (i, j) => new THREE.Vector3((i - (n - 1) / 2) * SX, 0, ((m - 1) / 2 - j) * SZ);

  /* ---------- Renderer, scene, camera ---------- */
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: !!snapshot });
  const small = matchMedia('(max-width: 760px)').matches;
  const dpr = devicePixelRatio || 1;
  // Desktop always renders at 2x (supersampled on standard screens) for clean edges
  renderer.setPixelRatio(small ? Math.min(Math.max(dpr, 1.5), 2) : 2);
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement; canvas.className = 'hero-canvas'; canvas.setAttribute('aria-hidden', 'true');
  mount.appendChild(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 200);

  // The composer's render targets bypass the canvas's own antialiasing, so give them 4-8x MSAA
  // and half-float precision (no jagged edges, no banding in the glow).
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: small ? 4 : 8 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .8, .55, .2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  /* ---------- Lights ---------- */
  const hemi = new THREE.HemisphereLight(0xd8e6ff, 0x0b1020, .38); scene.add(hemi);
  const amb = new THREE.AmbientLight(0xffffff, .14); scene.add(amb);
  const sun = new THREE.DirectionalLight(0xffffff, 1.75);
  sun.position.set(-9, 17, 11); sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 2048 : 4096, small ? 2048 : 4096);
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 10, bottom: -10, near: 1, far: 50 });
  sun.shadow.bias = -.0002; sun.shadow.normalBias = .025;
  scene.add(sun);
  const rim = new THREE.PointLight(0x4aa3ff, 40, 40, 1.6); rim.position.set(0, 7, -9); scene.add(rim);

  /* ---------- Floor: reflective plane + grid + shadow catcher ---------- */
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x0b1020, metalness: .55, roughness: .38, transparent: true, opacity: .86 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), floorMat);
  floor.rotation.x = -Math.PI / 2; floor.position.y = -.001; scene.add(floor);
  let grid = new THREE.GridHelper(70, 56, 0x2a3a5c, 0x18223a);
  grid.material.transparent = true; grid.material.opacity = .55; grid.position.y = .002; scene.add(grid);
  // A soft pool of light under the skyline (additive, so it tints the floor without blurring anything)
  const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); })();
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(34, 20), new THREE.MeshBasicMaterial({ map: poolTex, color: 0x2a64c8, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = .003; scene.add(pool);
  const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: .5 }));
  shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = .004; shadowCatcher.receiveShadow = true; scene.add(shadowCatcher);

  /* ---------- Towers ---------- */
  const geo = column(W, D, .09, 8);
  const towers = [], meshes = [];
  const heat = new THREE.Color(), tmp = new THREE.Color();
  const ramp = a => a.map(([s, c]) => [s, new THREE.Color(c)]);
  const HEATS = { dark: ramp([[0, '#0e2a5c'], [.35, '#1757ac'], [.65, '#338ced'], [1, '#cce3fd']]), light: ramp([[0, '#f8dde3'], [.35, '#eea0b2'], [.65, '#d4566f'], [1, '#8a2239']]) };
  let HEAT = HEATS.dark, clay = false;
  const heatAt = t => { for (let k = 1; k < HEAT.length; k++) if (t <= HEAT[k][0]) { const [s0, c0] = HEAT[k - 1], [s1, c1] = HEAT[k]; return heat.copy(c0).lerp(c1, (t - s0) / (s1 - s0)); } return heat.copy(HEAT.at(-1)[1]); };
  cats.forEach((c, j) => months.forEach((mo, i) => {
    const v = values[j][i] || 0, col = new THREE.Color(colors[c]);
    const g = new THREE.Group(); g.position.copy(base(i, j)); scene.add(g);
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col.clone(), emissiveIntensity: .16, metalness: .05, roughness: .55 });
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.userData = { i, j }; g.add(mesh);
    const mirror = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: .14, depthWrite: false }));
    mirror.position.y = -.004; g.add(mirror);
    const t = { i, j, c, v, g, mesh, mat, mirror, base: col.clone(), h: 0, target: v / max * H, start: 0, glow: .2, dk: 1 };
    towers.push(t); meshes.push(mesh);
  }));
  const T = (i, j) => towers.find(t => t.i === i && t.j === j);

  /* ---------- HTML overlay: axis labels, annotation, tooltip, cursor ---------- */
  overlay.innerHTML = '';
  const mk = (cls, txt) => { const d = document.createElement('div'); d.className = cls; if (txt != null) d.textContent = txt; overlay.appendChild(d); return d; };
  const mLabels = monthLabels.map(t => mk('lbl3d lbl-m', t));
  const cLabels = cats.map(t => mk('lbl3d lbl-c', t));
  const ann = mk('ann3d'); ann.hidden = true;
  const tip = mk('tip3d'); tip.hidden = true;
  const cursor = mk('cur3d'); cursor.innerHTML = '<span></span>'; cursor.hidden = true;
  const v3 = new THREE.Vector3();
  const place = (el, p, w, h) => { v3.copy(p).project(camera); const x = (v3.x * .5 + .5) * w, y = (-v3.y * .5 + .5) * h; const vis = v3.z < 1 && x > -40 && x < w + 40 && y > -40 && y < h + 40; el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; el.style.opacity = vis ? '' : '0'; };

  /* ---------- Camera state ---------- */
  const HOME = { theta: .62, phi: 1.04, radius: 20, i: null, j: null, y: 1.5 };
  const cam = { theta: HOME.theta, phi: HOME.phi, radius: HOME.radius, target: new THREE.Vector3(0, HOME.y, 0) };
  let tween = null, spin = !reduceMotion && !snapshot, dragging = false, flatten = 0, parallax = { x: 0, y: 0, tx: 0, ty: 0 };
  const aspectFit = () => { const a = Math.max(.3, (mount.clientWidth || 1) / (mount.clientHeight || 1)); return Math.max(1, 1.6 / a) * (a < 1 ? 1.05 : 1); };
  const targetOf = v => { const tp = base(v.i ?? (n - 1) / 2, v.j ?? (m - 1) / 2); tp.y = v.y ?? HOME.y; if (v.i == null) tp.x = 0; if (v.j == null) tp.z = 0; return tp; };
  function view(v, dur = 1100) {
    const to = { theta: v.theta ?? cam.theta, phi: clamp(v.phi ?? cam.phi, .12, 1.45), radius: v.radius ?? cam.radius, target: targetOf(v) };
    // Rotate the short way round
    let dt = (to.theta - cam.theta) % (Math.PI * 2); if (dt > Math.PI) dt -= Math.PI * 2; if (dt < -Math.PI) dt += Math.PI * 2; to.theta = cam.theta + dt;
    if (reduceMotion || dur === 0) { Object.assign(cam, { theta: to.theta, phi: to.phi, radius: to.radius }); cam.target.copy(to.target); tween = null; return Promise.resolve(); }
    return new Promise(res => { tween = { from: { theta: cam.theta, phi: cam.phi, radius: cam.radius, target: cam.target.clone() }, to, t0: performance.now(), dur, res }; });
  }

  /* ---------- Highlight / annotation / hover ---------- */
  let hl = null, hover = null, annotation = null, onlyMonthsUpTo = null;
  function highlight(sel) { hl = sel ? new Set(sel.map(([i, j]) => i + ':' + j)) : null; }
  function annotate(a) { annotation = a; ann.hidden = !a; if (a) ann.innerHTML = a.html; }

  /* ---------- Pointer: drag to rotate, hover, click, custom cursor ---------- */
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  let down = null, moved = 0;
  function pick(e) {
    const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera); const hit = ray.intersectObjects(meshes, false)[0];
    return hit ? hit.object.userData : null;
  }
  canvas.addEventListener('pointerdown', e => {
    down = { x: e.clientX, y: e.clientY, theta: cam.theta, phi: cam.phi, id: e.pointerId }; moved = 0;
    if (e.pointerType === 'mouse') canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    const r = canvas.getBoundingClientRect();
    if (e.pointerType === 'mouse') { cursor.hidden = false; cursor.style.transform = `translate(${e.clientX - r.left}px,${e.clientY - r.top}px)`; parallax.tx = ((e.clientX - r.left) / r.width - .5); parallax.ty = ((e.clientY - r.top) / r.height - .5); }
    if (down) {
      const dx = e.clientX - down.x, dy = e.clientY - down.y; moved = Math.max(moved, Math.hypot(dx, dy));
      if (moved > 4) {
        if (!dragging) { dragging = true; tween = null; spin = false; onInteract && onInteract('drag'); cursor.classList.add('drag'); }
        cam.theta = down.theta - dx * .0065; cam.phi = clamp(down.phi - dy * .005, .25, 1.42);
      }
    }
    const p = dragging ? null : pick(e);
    hover = p; cursor.classList.toggle('hot', !!p);
    if (p && e.pointerType === 'mouse') { tip.hidden = false; tip.innerHTML = tipFor(p.i, p.j); tip.style.transform = `translate(${e.clientX - r.left + 16}px,${e.clientY - r.top + 16}px)`; } else tip.hidden = true;
  });
  const end = e => {
    if (down && moved <= 4 && e.type === 'pointerup') { const p = pick(e); if (p) { onInteract && onInteract('pick'); onPick && onPick(p.i, p.j); } }
    down = null; if (dragging) { dragging = false; cursor.classList.remove('drag'); }
  };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('pointerleave', () => { hover = null; tip.hidden = true; cursor.hidden = true; parallax.tx = parallax.ty = 0; });

  /* ---------- Theme ---------- */
  function bgTexture(inner, outer) {
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    const gr = g.createRadialGradient(256, 200, 20, 256, 256, 380); gr.addColorStop(0, inner); gr.addColorStop(1, outer);
    g.fillStyle = gr; g.fillRect(0, 0, 512, 512); const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return tx;
  }
  function setTheme(t, cols) {
    theme = t; if (cols) colors = cols;
    const light = t === 'light'; clay = light; HEAT = light ? HEATS.light : HEATS.dark;
    renderer.toneMapping = light ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    hemi.color.set(light ? '#fff3e6' : '#d8e6ff'); hemi.groundColor.set(light ? '#e8cdbb' : '#0b1020');
    sun.color.set(light ? '#fff0dc' : '#ffffff'); sun.intensity = light ? 2.4 : 1.75;
    shadowCatcher.material.color.set(light ? '#6b3a22' : '#000000');
    pool.material.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending; pool.material.needsUpdate = true;
    towers.forEach(tw => { tw.mat.roughness = light ? .82 : .55; tw.mat.metalness = light ? 0 : .05; });
    if (scene.background) scene.background.dispose();
    scene.background = light ? bgTexture('#fffaf4', '#f4e4d8') : bgTexture('#2c4a88', '#070a14');
    scene.fog = new THREE.Fog(light ? '#f4e6db' : '#070a12', 26, 52);
    floorMat.color.set(light ? '#fff6ee' : '#0a0f1d'); floorMat.metalness = light ? 0 : .55; floorMat.roughness = light ? 1 : .38; floorMat.opacity = light ? 1 : .86;
    scene.remove(grid); grid.geometry.dispose();
    grid = new THREE.GridHelper(70, 56, light ? 0xe6d3c3 : 0x2a3a5c, light ? 0xeddfd2 : 0x18223a);
    grid.material.transparent = true; grid.material.opacity = light ? .6 : .55; grid.position.y = .002; scene.add(grid);
    hemi.intensity = light ? 1.9 : .55; amb.intensity = light ? .6 : .25; rim.intensity = light ? 0 : 18;
    shadowCatcher.material.opacity = light ? .26 : .5;
    pool.material.color.set(light ? '#f6c3cc' : '#2a64c8'); pool.material.opacity = light ? .45 : .5;
    scene.fog.color.set(light ? '#f4e6db' : '#0a1122');
    bloom.enabled = !light; bloom.strength = light ? 0 : .6; bloom.threshold = light ? .92 : .38; bloom.radius = .45;
    renderer.toneMappingExposure = light ? 1.0 : .95;
    towers.forEach(tw => { tw.base.set(colors[tw.c]); tw.mat.color.copy(tw.base); tw.mat.emissive.copy(tw.base); tw.mirror.material.color.copy(tw.base); });
    overlay.classList.toggle('light', light);
  }
  setTheme(theme);

  /* ---------- Rise-in animation ---------- */
  const t0 = performance.now();
  towers.forEach(tw => { tw.start = t0 + (snapshot || reduceMotion ? 0 : 250 + tw.i * 55 + tw.j * 110); if (snapshot || reduceMotion) tw.h = tw.target; });

  /* ---------- Resize & visibility ---------- */
  let visible = true;
  function resize() {
    const w = mount.clientWidth || 1, h = mount.clientHeight || 1;
    renderer.setSize(w, h, false); composer.setSize(w, h);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(mount); resize();
  if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(en => visible = en.isIntersecting), { threshold: 0 }).observe(mount);

  /* ---------- Frame loop ---------- */
  let last = performance.now(), frames = 0;
  const pos = new THREE.Vector3();
  renderer.setAnimationLoop(now => {
    const dt = Math.min(.05, (now - last) / 1000); last = now;
    if (!visible || document.hidden) return;
    // Camera tween / spin
    if (tween) {
      const k = Math.min(1, (now - tween.t0) / tween.dur), e = ease(k), f = tween.from, to = tween.to;
      cam.theta = lerp(f.theta, to.theta, e); cam.phi = lerp(f.phi, to.phi, e); cam.radius = lerp(f.radius, to.radius, e); cam.target.lerpVectors(f.target, to.target, e);
      if (k === 1) { const r = tween.res; tween = null; r(); }
    } else if (spin && !dragging) cam.theta += dt * .12;
    parallax.x = lerp(parallax.x, reduceMotion ? 0 : parallax.tx, .06); parallax.y = lerp(parallax.y, reduceMotion ? 0 : parallax.ty, .06);
    // Scroll flatten: tilt to a top-down view and squash towers into heat-coloured tiles
    const fl = flatten;
    const phi = lerp(cam.phi + parallax.y * .08, .16, fl), theta = lerp(cam.theta - parallax.x * .12, Math.round(cam.theta / (Math.PI * 2)) * Math.PI * 2, fl);
    const r = cam.radius * aspectFit() * lerp(1, 1.05, fl);
    pos.set(Math.sin(phi) * Math.sin(theta), Math.cos(phi), Math.sin(phi) * Math.cos(theta)).multiplyScalar(r).add(cam.target);
    camera.position.copy(pos); camera.lookAt(cam.target);
    // Towers
    for (const tw of towers) {
      const active = onlyMonthsUpTo == null || tw.i <= onlyMonthsUpTo;
      const goal = active && now >= tw.start ? tw.target : 0;
      tw.h += (goal - tw.h) * (reduceMotion || snapshot ? 1 : Math.min(1, dt * 7));
      const hh = Math.max(.001, lerp(tw.h, Math.max(.05, tw.target * .015), fl));
      tw.mesh.scale.y = hh; tw.mirror.scale.y = -hh;
      const key = tw.i + ':' + tw.j, isHover = hover && hover.i === tw.i && hover.j === tw.j;
      // Clay look (light theme): matte, almost no self-glow; the highlight is a gentle lift instead of a neon glow
      const want = ((hl ? (hl.has(key) ? .45 : .14) : .24) + (isHover ? .3 : 0)) * (clay ? .32 : 1);
      tw.glow += (want - tw.glow) * Math.min(1, dt * 8);
      tw.mat.emissiveIntensity = tw.glow;
      const dim = hl && !hl.has(key) ? .35 : 1; tw.dk += ((hl && !hl.has(key) ? (clay ? .93 : .82) : 1) - tw.dk) * Math.min(1, dt * 8);
      tmp.copy(tw.base); if (fl > .001) tmp.lerp(heatAt(tw.v / max), fl);
      tw.mat.emissive.copy(tmp); tw.mat.color.copy(tmp).multiplyScalar(tw.dk); tw.mirror.material.opacity = clay ? 0 : .14 * dim; tw.mirror.visible = !clay;
    }
    // Labels
    const w = mount.clientWidth, h = mount.clientHeight;
    mLabels.forEach((el, i) => { const p = base(i, -.75); place(el, p, w, h); el.classList.toggle('on', !!hl && [...hl].some(k => +k.split(':')[0] === i)); });
    cLabels.forEach((el, j) => { const p = base(-1.2, j); place(el, p, w, h); });
    if (annotation) { const tw = T(annotation.i, annotation.j); if (tw) { const p = tw.g.position.clone(); p.y = tw.mesh.scale.y + .35; place(ann, p, w, h); } }
    composer.render(dt);
    if (snapshot && ++frames === 6) document.body.dataset.ready = '1';
  });

  /* ---------- Public API ---------- */
  return {
    home: HOME,
    view, highlight, annotate,
    reset: () => view(HOME, 900),
    rotate: (deg, tilt = 0) => { spin = false; return view({ theta: cam.theta + deg * Math.PI / 180, phi: cam.phi - tilt, radius: cam.radius, i: null, j: null, y: cam.target.y }, 500).then(() => { }); },
    setSpin: on => { spin = !!on && !reduceMotion && !snapshot; return spin; },
    get spinning() { return spin; },
    setScroll: p => { flatten = clamp((p - .08) / .75, 0, 1); flatten = flatten * flatten * (3 - 2 * flatten); },
    setTheme,
    // Time-lapse: towers rise month by month. Returns a controller with cancel().
    timelapse(onMonth, step = 650) {
      onlyMonthsUpTo = -1; towers.forEach(tw => tw.h = 0);
      let k = -1, timer = null, cancelled = false;
      const done = new Promise(res => {
        const next = () => { if (cancelled) return res(false); k++; if (k >= n) { onlyMonthsUpTo = null; return res(true); } onlyMonthsUpTo = k; towers.forEach(tw => { if (tw.i === k) tw.start = performance.now(); }); onMonth && onMonth(k); timer = setTimeout(next, step); };
        timer = setTimeout(next, 350);
      });
      return { done, cancel() { cancelled = true; clearTimeout(timer); onlyMonthsUpTo = null; } };
    },
    screenFor(i, j) { const tw = T(i, j); if (!tw) return null; const p = tw.g.position.clone(); p.y = tw.target; v3.copy(p).project(camera); return v3; },
  };
}
