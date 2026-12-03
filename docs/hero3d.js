/* Retail Lens: the homepage 3D skyline, built with Three.js.
   One glowing tower per category per month, soft shadows, a reflective floor, bloom,
   drag-to-rotate, hover and click picking, a custom cursor, story/time-lapse hooks and a
   scroll-driven "flatten into a heatmap" effect. app.js drives it through the returned API. */
import * as THREE from 'three';
import { EffectComposer } from './vendor/three/postprocessing/EffectComposer.js';
import { RenderPass } from './vendor/three/postprocessing/RenderPass.js';
import { UnrealBloomPass } from './vendor/three/postprocessing/UnrealBloomPass.js';
import { OutputPass } from './vendor/three/postprocessing/OutputPass.js';
import { ShaderPass } from './vendor/three/postprocessing/ShaderPass.js';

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
  // Supersampling: the scene renders at renderScale (desktop: twice the screen's density, 2x to 3x), then our own
  // filter shrinks it to a canvas that matches the screen's real pixels exactly. Letting the browser shrink it instead
  // (by uneven factors such as 1.6 on a 125% Windows screen) drops detail and brings the zig-zags back.
  renderer.setPixelRatio(dpr);
  let renderScale = small ? Math.min(Math.max(dpr, 1.5), 2) : Math.min(Math.max(dpr * 2, 2), 3);
  // When adapting to a slow GPU, never go below 1.5x (or the screen's own density) on desktop
  const minPR = small ? 1 : Math.min(3, Math.max(1.5, dpr));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const canvas = renderer.domElement; canvas.className = 'hero-canvas'; canvas.setAttribute('aria-hidden', 'true');
  mount.appendChild(canvas);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 1, .1, 200);

  // The composer's render targets bypass the canvas's own antialiasing, so they carry their own MSAA
  // and half-float precision (no jagged edges, no banding in the glow).
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })); // 4x MSAA on top of 2-3x supersampling
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .8, .55, .2);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  // Final anti-aliasing pass (FXAA, in display colour space). MSAA only smooths silhouettes; this also smooths
  // the thin, slanted highlights along the towers' rounded corners, which otherwise show up as tiny stair-steps.
  const fxaa = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, resolution: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 resolution; varying vec2 vUv;
      void main() {
        vec2 px = 1.0 / resolution;
        vec4 cM = texture2D(tDiffuse, vUv);
        vec3 L = vec3(0.299, 0.587, 0.114);
        float nw = dot(texture2D(tDiffuse, vUv + vec2(-1.0, -1.0) * px).rgb, L), ne = dot(texture2D(tDiffuse, vUv + vec2(1.0, -1.0) * px).rgb, L);
        float sw = dot(texture2D(tDiffuse, vUv + vec2(-1.0, 1.0) * px).rgb, L), se = dot(texture2D(tDiffuse, vUv + vec2(1.0, 1.0) * px).rgb, L);
        float m = dot(cM.rgb, L), lo = min(m, min(min(nw, ne), min(sw, se))), hi = max(m, max(max(nw, ne), max(sw, se)));
        vec2 dir = vec2(-((nw + ne) - (sw + se)), (nw + sw) - (ne + se));
        float reduce = max((nw + ne + sw + se) * 0.03125, 1.0 / 128.0);
        dir = clamp(dir / (min(abs(dir.x), abs(dir.y)) + reduce), vec2(-8.0), vec2(8.0)) * px;
        vec3 a = 0.5 * (texture2D(tDiffuse, vUv + dir * (1.0 / 3.0 - 0.5)).rgb + texture2D(tDiffuse, vUv + dir * (2.0 / 3.0 - 0.5)).rgb);
        vec3 b = a * 0.5 + 0.25 * (texture2D(tDiffuse, vUv - dir * 0.5).rgb + texture2D(tDiffuse, vUv + dir * 0.5).rgb);
        float lb = dot(b, L);
        gl_FragColor = vec4((lb < lo || lb > hi) ? a : b, cM.a);
      }`,
  });
  composer.addPass(fxaa);
  // Final resolve: shrink the supersampled image to the canvas with a 4x4-tap tent filter over each pixel's footprint
  // (a proper average of every source pixel, at any ratio), so thin highlights stay smooth lines instead of zig-zags
  const resolve = new ShaderPass({
    uniforms: { tDiffuse: { value: null }, srcRes: { value: new THREE.Vector2(1, 1) }, dstRes: { value: new THREE.Vector2(1, 1) } },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform sampler2D tDiffuse; uniform vec2 srcRes; uniform vec2 dstRes; varying vec2 vUv;
      void main() {
        vec2 foot = max(srcRes / dstRes, vec2(1.0)) / srcRes;   // one output pixel, in source UV units
        vec4 acc = vec4(0.0); float wsum = 0.0;
        for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
          vec2 o = (vec2(float(x), float(y)) + 0.5) / 4.0 - 0.5;
          float w = (1.0 - abs(o.x)) * (1.0 - abs(o.y));
          acc += texture2D(tDiffuse, vUv + o * foot * 1.2) * w; wsum += w;
        }
        gl_FragColor = acc / wsum;
      }`,
  });
  composer.addPass(resolve);
  composer.setPixelRatio(renderScale);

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
  // Floor grid drawn per pixel (not as 1px GL lines): lines are anti-aliased with screen-space derivatives and fade out
  // before they get thinner than a pixel, so there are no staircases or moiré at low angles or far away
  const gridMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uCell: { value: 70 / 56 }, uLine: { value: new THREE.Color(0x18223a) }, uAxis: { value: new THREE.Color(0x2a3a5c) }, uOpacity: { value: .55 }, uFade: { value: new THREE.Vector2(16, 34) } },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uCell; uniform vec3 uLine; uniform vec3 uAxis; uniform float uOpacity; uniform vec2 uFade; varying vec3 vW;
      void main() {
        vec2 c = vW.xz / uCell, d = max(fwidth(c), vec2(1e-5));
        vec2 g = abs(fract(c - 0.5) - 0.5) / (d * 1.1);
        float line = 1.0 - min(min(g.x, g.y), 1.0);
        line *= 1.0 - smoothstep(0.2, 0.5, max(d.x, d.y));   // too dense to draw cleanly: fade instead of shimmering
        vec2 a = abs(vW.xz) / (max(fwidth(vW.xz), vec2(1e-5)) * 1.4);
        float axis = (1.0 - min(min(a.x, a.y), 1.0)) * (1.0 - smoothstep(0.3, 0.7, max(d.x, d.y)));
        float alpha = max(line, axis) * uOpacity * (1.0 - smoothstep(uFade.x, uFade.y, length(vW.xz)));
        if (alpha < 0.002) discard;
        gl_FragColor = vec4(mix(uLine, uAxis, axis), alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(70, 70), gridMat);
  grid.rotation.x = -Math.PI / 2; grid.position.y = .002; scene.add(grid);
  // A soft pool of light under the skyline (additive, so it tints the floor without blurring anything)
  const poolTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    const gr = g.createRadialGradient(128, 128, 0, 128, 128, 128); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(.45, 'rgba(255,255,255,.35)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 256); return new THREE.CanvasTexture(c); })();
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(34, 20), new THREE.MeshBasicMaterial({ map: poolTex, color: 0x2a64c8, transparent: true, opacity: .5, blending: THREE.AdditiveBlending, depthWrite: false }));
  pool.rotation.x = -Math.PI / 2; pool.position.y = .003; scene.add(pool);
  const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: .5 }));
  shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = .004; shadowCatcher.receiveShadow = true; scene.add(shadowCatcher);

  /* ---------- Towers ---------- */
  const geo = column(W, D, .2, 16); // generously rounded corners, so their highlight is a band, never a sub-pixel line
  const towers = [], meshes = [];
  const heat = new THREE.Color(), tmp = new THREE.Color(), WHITE = new THREE.Color(1, 1, 1);
  const ramp = a => a.map(([s, c]) => [s, new THREE.Color(c)]);
  const HEATS = { dark: ramp([[0, '#0e2a5c'], [.35, '#1757ac'], [.65, '#338ced'], [1, '#cce3fd']]), light: ramp([[0, '#f8dde3'], [.35, '#eea0b2'], [.65, '#d4566f'], [1, '#8a2239']]) };
  let HEAT = HEATS.dark, clay = false;
  const heatAt = t => { for (let k = 1; k < HEAT.length; k++) if (t <= HEAT[k][0]) { const [s0, c0] = HEAT[k - 1], [s1, c1] = HEAT[k]; return heat.copy(c0).lerp(c1, (t - s0) / (s1 - s0)); } return heat.copy(HEAT.at(-1)[1]); };
  cats.forEach((c, j) => months.forEach((mo, i) => {
    const v = values[j][i] || 0, col = new THREE.Color(colors[c]);
    const g = new THREE.Group(); g.position.copy(base(i, j)); scene.add(g);
    // Coloured glass (WHITE lightens the surface tint so it reads as glass, not paint): real transmission (refraction of what is behind), tinted by the category colour,
    // with a clear coat that picks up the studio softboxes as crisp reflections along the rounded edges
    const mat = new THREE.MeshPhysicalMaterial({ color: col, emissive: col.clone(), emissiveIntensity: .2, metalness: 0, roughness: .03, iridescence: .35, iridescenceIOR: 1.3, iridescenceThicknessRange: [200, 500],
      transmission: 1, thickness: .9, ior: 1.5, attenuationColor: col.clone(), attenuationDistance: 1.2,
      clearcoat: 1, clearcoatRoughness: .14, specularIntensity: 1, envMapIntensity: 1.5 });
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
  const ann = mk('ann3d'); ann.hidden = true;
  const tip = mk('tip3d'); tip.hidden = true;
  const cursor = mk('cur3d'); cursor.innerHTML = '<span></span>'; cursor.hidden = true;
  const v3 = new THREE.Vector3();
  const camPrev = new Float64Array(16); let camMovedAt = 0, camStill = false;
  // Labels glide at sub-pixel precision while the view moves (whole-pixel steps look like shaking)
  // and snap to whole pixels once they stop, where fractional positions would blur the text.
  // ax/ay pick the anchor point on the label.
  const place = (el, p, w, h, ax = .5, ay = .5, dy = 0, hide = false) => {
    v3.copy(p).project(camera); const x = (v3.x * .5 + .5) * w, y = (-v3.y * .5 + .5) * h;
    if (!el._w) { el._w = el.offsetWidth; el._h = el.offsetHeight; }
    const vis = !hide && v3.z < 1 && x > -40 && x < w + 40 && y > -40 && y < h + 40;
    const fx = x - el._w * ax, fy = y - el._h * ay + dy;
    // Snap to whole pixels only once the camera has been still for a moment and this label has stopped moving;
    // deciding per frame from the label's own tiny movement made slow auto-rotate flip between snapped and smooth
    const still = camStill && el._fx !== undefined && Math.abs(fx - el._fx) < .01 && Math.abs(fy - el._fy) < .01;
    el._fx = fx; el._fy = fy;
    el.style.transform = still ? `translate(${Math.round(fx)}px,${Math.round(fy)}px)` : `translate(${fx.toFixed(2)}px,${fy.toFixed(2)}px)`;
    el.style.opacity = vis ? '' : '0';
  };
  // Hide or show a label only after the change holds for a few frames, so labels on a tower's edge don't flicker
  const steady = (el, hide) => {
    if (el._hid === undefined) { el._hid = hide; el._n = 0; }
    else if (hide !== el._hid) { if (++el._n >= 5) { el._hid = hide; el._n = 0; } }
    else el._n = 0;
    return el._hid;
  };
  // Is a tower between the camera and this point? (hides labels that would sit on top of a tower)
  const occRay = new THREE.Raycaster(), occDir = new THREE.Vector3();
  const blocked = p => { occDir.copy(p).sub(camera.position); const d = occDir.length(); occRay.set(camera.position, occDir.normalize()); occRay.far = d - .2; return occRay.intersectObjects(meshes, false).length > 0; };
  // Does any part of a label's on-screen box touch a tower, in front of it or behind? Casts rays through the
  // box's corners, edge midpoints and centre (from its last placed position), so text never sits on a tower.
  const scrRay = new THREE.Raycaster(), scrNdc = new THREE.Vector2();
  const BOX_PTS = [[0, 0], [.5, 0], [1, 0], [0, .5], [.5, .5], [1, .5], [0, 1], [.5, 1], [1, 1]];
  const onTower = (el, w, h) => {
    if (el._fx === undefined || !el._w) return false;
    const pad = 3, bx = el._fx - pad, by = el._fy - pad, bw = el._w + pad * 2, bh = el._h + pad * 2;
    for (const [u, v] of BOX_PTS) {
      scrNdc.set((bx + u * bw) / w * 2 - 1, -((by + v * bh) / h * 2 - 1));
      scrRay.setFromCamera(scrNdc, camera);
      if (scrRay.intersectObjects(meshes, false).length) return true;
    }
    return false;
  };

  // The "Drag to explore" pill sits over the scene until the first touch: keep month labels from sliding under it
  const sceneEl = mount.closest('.scene'), cueEl = sceneEl && sceneEl.querySelector('.scene-cue');
  const underCue = (el, p, box, w, h) => {
    if (!box) return false; v3.copy(p).project(camera);
    const x = (v3.x * .5 + .5) * w, y = (-v3.y * .5 + .5) * h, hw = (el._w || 0) / 2 + 6, hh = (el._h || 0) / 2 + 6;
    return x + hw > box.l && x - hw < box.r && y + hh > box.t && y - hh < box.b;
  };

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
  function annotate(a) { annotation = a; ann.hidden = !a; ann._w = 0; if (a) ann.innerHTML = a.html; }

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
    if (p && e.pointerType === 'mouse') { tip.hidden = false; tip.innerHTML = tipFor(p.i, p.j); tip.style.transform = `translate(${Math.round(e.clientX - r.left + 16)}px,${Math.round(e.clientY - r.top + 16)}px)`; } else tip.hidden = true;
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
  // A small studio (dark room + soft light panels) baked into an environment map for glass reflections
  const envs = {};
  function studio(light) {
    const key = light ? 'light' : 'dark'; if (envs[key]) return envs[key];
    const s = new THREE.Scene();
    s.add(new THREE.Mesh(new THREE.BoxGeometry(40, 40, 40), new THREE.MeshBasicMaterial({ color: light ? 0x8f8378 : 0x070b16, side: THREE.BackSide })));
    const panel = (w, h, x, y, z, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
    // Large, soft light panels: on the towers' rounded corners a narrow strip light reflects as a hairline,
    // so every panel is wide enough to reflect as a soft band instead
    panel(20, 10, 0, 16, 2, '#ffffff', 1.25);        // overhead softbox
    panel(10, 16, -15, 5, 8, '#ffffff', 1.25);       // left softbox
    panel(10, 16, 15, 5, -6, light ? '#ffe6d6' : '#9cc8ff', 1.4); // right softbox, tinted
    panel(18, 8, 0, 4, -16, light ? '#ffd9e0' : '#4d7dff', 1.0); // back rim
    const pm = new THREE.PMREMGenerator(renderer); envs[key] = pm.fromScene(s, .035).texture; pm.dispose();
    return envs[key];
  }
  function setTheme(t, cols) {
    theme = t; if (cols) colors = cols;
    const light = t === 'light'; clay = light; HEAT = light ? HEATS.light : HEATS.dark;
    renderer.toneMapping = light ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    hemi.color.set(light ? '#fff3e6' : '#d8e6ff'); hemi.groundColor.set(light ? '#e8cdbb' : '#0b1020');
    sun.color.set(light ? '#fff0dc' : '#ffffff'); sun.intensity = light ? 2.4 : 1.75;
    shadowCatcher.material.color.set(light ? '#6b3a22' : '#000000');
    pool.material.blending = light ? THREE.NormalBlending : THREE.AdditiveBlending; pool.material.needsUpdate = true;
    scene.environment = studio(light);
    towers.forEach(tw => { tw.mat.roughness = light ? .14 : .09; tw.mat.attenuationDistance = light ? 1.3 : 1.0; tw.mat.envMapIntensity = light ? 1.2 : 1.25; });
    if (scene.background) scene.background.dispose();
    scene.background = light ? bgTexture('#fffaf4', '#f4e4d8') : bgTexture('#2c4a88', '#070a14');
    scene.fog = new THREE.Fog(light ? '#f4e6db' : '#070a12', 26, 52);
    floorMat.color.set(light ? '#fff6ee' : '#0a0f1d'); floorMat.metalness = light ? 0 : .55; floorMat.roughness = light ? 1 : .38; floorMat.opacity = light ? 1 : .86;
    gridMat.uniforms.uAxis.value.set(light ? 0xe6d3c3 : 0x2a3a5c); gridMat.uniforms.uLine.value.set(light ? 0xeddfd2 : 0x18223a);
    gridMat.uniforms.uOpacity.value = light ? .6 : .55;
    hemi.intensity = light ? 1.9 : .55; amb.intensity = light ? .6 : .25; rim.intensity = light ? 0 : 18;
    shadowCatcher.material.opacity = light ? .2 : .38;
    pool.material.color.set(light ? '#f6c3cc' : '#2a64c8'); pool.material.opacity = light ? .45 : .5;
    scene.fog.color.set(light ? '#f4e6db' : '#0a1122');
    bloom.enabled = !light; bloom.strength = light ? 0 : .6; bloom.threshold = light ? .92 : .62; bloom.radius = .45;
    renderer.toneMappingExposure = light ? 1.0 : .95;
    towers.forEach(tw => { tw.base.set(colors[tw.c]); tw.mat.color.copy(tw.base); tw.mat.emissive.copy(tw.base); tw.mirror.material.color.copy(tw.base); tw.mat.attenuationColor.copy(tw.base); });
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
    const sw = composer.readBuffer.width, sh = composer.readBuffer.height;
    fxaa.uniforms.resolution.value.set(sw, sh);
    resolve.uniforms.srcRes.value.set(sw, sh); resolve.uniforms.dstRes.value.set(Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr)));
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(mount); resize();
  if ('IntersectionObserver' in window) new IntersectionObserver(es => es.forEach(en => visible = en.isIntersecting), { threshold: 0 }).observe(mount);

  /* ---------- Frame loop ---------- */
  let last = performance.now(), frames = 0; const perf = { sum: 0, n: 0 };
  const pos = new THREE.Vector3();
  renderer.setAnimationLoop(now => {
    const raw = now - last, dt = Math.min(.05, raw / 1000); last = now;
    if (!visible || document.hidden) return;
    if (!snapshot && !navigator.webdriver && raw < 250) { perf.sum += raw; if (++perf.n === 90) { const avg = perf.sum / perf.n; perf.sum = perf.n = 0;
      if (avg > 26 && renderScale > minPR) { renderScale = Math.max(minPR, renderScale - .5); composer.setPixelRatio(renderScale); resize(); } } }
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
    camera.updateMatrixWorld(); // labels below project with this frame's camera, not the last one (that lag made them trail and wobble)
    { const e = camera.matrixWorld.elements; let moved = false; for (let k = 0; k < 16; k++) if (Math.abs(e[k] - camPrev[k]) > 1e-6) { moved = true; camPrev[k] = e[k]; } if (moved) camMovedAt = now; camStill = now - camMovedAt > 200; }
    // Towers
    for (const tw of towers) {
      const active = onlyMonthsUpTo == null || tw.i <= onlyMonthsUpTo;
      const goal = active && now >= tw.start ? tw.target : 0;
      tw.h += (goal - tw.h) * (reduceMotion || snapshot ? 1 : Math.min(1, dt * 7));
      const hh = Math.max(.001, lerp(tw.h, Math.max(.05, tw.target * .015), fl));
      tw.mesh.scale.y = hh; tw.mirror.scale.y = -hh;
      const key = tw.i + ':' + tw.j, isHover = hover && hover.i === tw.i && hover.j === tw.j;
      // Clay look (light theme): matte, almost no self-glow; the highlight is a gentle lift instead of a neon glow
      const want = ((hl ? (hl.has(key) ? .45 : .14) : .24) + (isHover ? .3 : 0)) * (clay ? .6 : 1.35);
      tw.glow += (want - tw.glow) * Math.min(1, dt * 8);
      tw.mat.emissiveIntensity = tw.glow;
      const dim = hl && !hl.has(key) ? .35 : 1; tw.dk += ((hl && !hl.has(key) ? (clay ? .93 : .82) : 1) - tw.dk) * Math.min(1, dt * 8);
      tmp.copy(tw.base); if (fl > .001) tmp.lerp(heatAt(tw.v / max), fl);
      tw.mat.emissive.copy(tmp); tw.mat.attenuationColor.copy(tmp).offsetHSL(0, .15, clay ? 0 : .06); tw.mat.color.copy(tmp).offsetHSL(0, .12, clay ? .06 : .1).lerp(WHITE, clay ? .34 : .3).multiplyScalar(tw.dk); tw.mirror.material.opacity = clay ? 0 : .14 * dim; tw.mirror.visible = !clay;
    }
    // Labels
    const w = mount.clientWidth, h = mount.clientHeight;
    let cueBox = null;
    if (cueEl && !cueEl.hidden && !sceneEl.classList.contains('touched') && !sceneEl.classList.contains('in-story')) { const m = mount.getBoundingClientRect(), c = cueEl.getBoundingClientRect(); if (c.width) cueBox = { l: c.left - m.left, r: c.right - m.left, t: c.top - m.top, b: c.bottom - m.top }; }
    mLabels.forEach((el, i) => { const p = base(i, -.8); p.y = .02; place(el, p, w, h, .5, .5, 0, steady(el, blocked(p) || onTower(el, w, h) || underCue(el, p, cueBox, w, h))); el.classList.toggle('on', !!hl && [...hl].some(k => +k.split(':')[0] === i)); });
    if (annotation) { const tw = T(annotation.i, annotation.j); if (tw) { const p = tw.g.position.clone(); p.y = tw.mesh.scale.y + .12; place(ann, p, w, h, .5, 1, -12); } }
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
