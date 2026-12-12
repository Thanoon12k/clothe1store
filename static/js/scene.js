// KALDR — 3D stage: infinite clothing rail, scroll-driven story, product viewer, thumbnail studio.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildJacket, disposeJacket, applyColor } from './jacket.js';
import { audio } from './audio.js';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const damp = (a, b, lambda, dt) => a + (b - a) * (1 - Math.exp(-lambda * dt));
const SPACING = 0.95;
const BG_LIGHT = new THREE.Color('#ecebe6');

function modelSpec(product, colorHex) {
  return { ...product.model, color: colorHex || product.colors[0].hex };
}

function studioLights(scene, renderer, { shadows = true, mapSize = 2048 } = {}) {
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  pm.dispose();
  const key = new THREE.DirectionalLight('#ffffff', 2.3);
  key.position.set(3, 5, 6);
  if (shadows) {
    key.castShadow = true;
    key.shadow.mapSize.set(mapSize, mapSize);
    Object.assign(key.shadow.camera, { left: -7, right: 7, top: 4, bottom: -5, near: 1, far: 30 });
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    key.shadow.radius = 7;
  }
  scene.add(key);
  const hemi = new THREE.HemisphereLight('#ffffff', '#b9b4a8', 0.85);
  scene.add(hemi);
  const rim = new THREE.DirectionalLight('#7fb2ff', 0);
  rim.position.set(-4, 2, -3);
  scene.add(rim);
  const warm = new THREE.DirectionalLight('#ffb27a', 0);
  warm.position.set(4, -1, -2);
  scene.add(warm);
  return { key, hemi, rim, warm };
}

function makeRenderer(canvas, { alpha = true, maxDpr = 2 } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  return renderer;
}

/* ====================================================================== */
/* Main stage                                                              */
/* ====================================================================== */
const KEYS = {
  hero:  { cam: [0, -0.86, 9.8], look: [0, -1.06, 0], d: 0, fp: [0, 0, 0], rot: 0, spin: 0, railY: 0, railZ: 0, fogNear: 40, fogFar: 80, bg: '#ecebe6', snow: 0, rim: 0, warm: 0, exposure: 1.0, colorMix: 0 },
  drop:  { cam: [0, -0.6, 6.4], look: [0.0, -0.72, 0], d: 1, fp: [1.05, 0.12, 1.55], rot: -0.35, spin: 1, railY: 0.55, railZ: -1.6, fogNear: 6, fogFar: 12, bg: '#e9e6df', snow: 0, rim: 0.4, warm: 0.3, exposure: 1.0, colorMix: 0 },
  tech:  { cam: [0, -0.6, 6.0], look: [0, -0.74, 0], d: 1, fp: [-0.95, 0.12, 1.75], rot: 0.62, spin: 0.12, railY: 4, railZ: -2, fogNear: 4.5, fogFar: 10, bg: '#0d0e12', snow: 1, rim: 2.2, warm: 1.2, exposure: 1.05, colorMix: 0 },
  color: { cam: [0, -0.6, 6.2], look: [0, -0.72, 0], d: 1, fp: [0, 0.12, 1.5], rot: 0, spin: 0, railY: 4, railZ: -2, fogNear: 4.5, fogFar: 10, bg: '#ecebe6', snow: 0.0, rim: 0.6, warm: 0.4, exposure: 1.0, colorMix: 1 },
  shop:  { cam: [0, 1.6, 6.2], look: [0, 1.3, 0], d: 1, fp: [0, 0.12, 1.5], rot: 0, spin: 0, railY: 4, railZ: -2, fogNear: 4.5, fogFar: 10, bg: '#f5f4f0', snow: 0, rim: 0.4, warm: 0.2, exposure: 1.0, colorMix: 1 },
};

export class Stage {
  constructor(canvas, { products, featured, palette, onPick, onHover }) {
    this.canvas = canvas;
    this.products = products;
    this.featuredProduct = featured;
    this.palette = palette.map((p) => ({ ...p, c: new THREE.Color(p.hex) }));
    this.onPick = onPick;
    this.onHover = onHover;
    this.isMobile = matchMedia('(pointer: coarse)').matches || innerWidth < 760;

    const r = makeRenderer(canvas, { maxDpr: this.isMobile ? 1.6 : 2 });
    this.renderer = r;
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(BG_LIGHT.clone(), 40, 80);
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
    this.lights = studioLights(this.scene, r, { mapSize: this.isMobile ? 1024 : 2048 });

    // shadow-catching back wall
    this.wall = new THREE.Mesh(new THREE.PlaneGeometry(60, 30), new THREE.ShadowMaterial({ opacity: 0.075 }));
    this.wall.position.set(0, -2, -1.15);
    this.wall.receiveShadow = true;
    this.scene.add(this.wall);

    // rail
    this.railGroup = new THREE.Group();
    this.scene.add(this.railGroup);
    const railMat = new THREE.MeshStandardMaterial({ color: '#d7d7da', metalness: 1, roughness: 0.22 });
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.026, 40, 24), railMat);
    rail.rotation.z = Math.PI / 2;
    rail.castShadow = true;
    this.railGroup.add(rail);

    // jackets on the rail
    this.items = [];
    const order = [...products];
    // put featured near the centre of the initial view
    const fi = order.findIndex((p) => p.slug === featured.slug);
    if (fi > -1) order.unshift(order.splice(fi, 1)[0]);
    const n = order.length;
    this.railLen = n * SPACING;
    const proxyGeo = new THREE.BoxGeometry(0.98, 1.55, 0.5);
    const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
    order.forEach((p, i) => {
      // alternate the colour on the rail for a lively spread
      // hang the most vivid colourway of each piece (the rail should feel like a colour story)
      let colorIdx = 0;
      if (i > 0) {
        let best = -1;
        p.colors.forEach((c, k) => {
          const hsl = new THREE.Color(c.hex).getHSL({});
          const score = hsl.s * (1 - Math.abs(hsl.l - 0.5) * 1.4) + (k === 0 ? 0.08 : 0);
          if (score > best) { best = score; colorIdx = k; }
        });
      }
      const pivot = new THREE.Group();
      const jacket = buildJacket(modelSpec(p, p.colors[colorIdx].hex));
      pivot.add(jacket);
      const proxy = new THREE.Mesh(proxyGeo, proxyMat);
      proxy.position.y = -0.95;
      proxy.userData.item = null;
      pivot.add(proxy);
      this.scene.add(pivot);
      // slot index centred around 0: 0, 1, -1, 2, -2 ...
      const slot = i === 0 ? 0 : (i % 2 ? (i + 1) / 2 : -i / 2);
      const item = {
        product: p, colorIdx, pivot, jacket, proxy,
        slot, rx: 0, vrx: 0, rz: 0, vrz: 0, ry: (Math.random() - 0.5) * 0.25 - 0.08, lift: 0, hover: 0,
        drop: 0, dropDelay: 0, landed: false,
      };
      proxy.userData.item = item;
      this.items.push(item);
    });
    this.featured = this.items[0];
    this.featuredColor = new THREE.Color(this.featured.product.colors[this.featured.colorIdx].hex);
    this.userColor = this.featuredColor.clone();

    // snow
    this._makeSnow();

    // state
    this.railOffset = 0;
    this.railVel = 0;
    this.prevRailVel = 0;
    this.autoDrift = -0.06;
    this.pointer = new THREE.Vector2(0, 0);
    this.pointerPx = { x: 0, y: 0 };
    this.pointerSmooth = new THREE.Vector2(0, 0);
    this.prevPointerWorldX = null;
    this.ray = new THREE.Raycaster();
    this.hovered = null;
    this.dragging = false;
    this.dragMoved = 0;
    this.sceneState = { s: 0, smooth: 0, colorProgress: 0 };
    this.keys = ['hero', 'drop', 'tech', 'color', 'shop'];
    this.introT = 0;
    this.introStarted = false;
    this.paused = false;
    this.time = 0;
    this.hotspots = [];
    this.tmpV = new THREE.Vector3();
    this.clock = new THREE.Clock();

    this._bind();
    this.resize();
  }

  _makeSnow() {
    const N = this.isMobile ? 350 : 800;
    const pos = new Float32Array(N * 3), seed = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 9;
      pos[i * 3 + 1] = (Math.random() - 0.5) * 6;
      pos[i * 3 + 2] = (Math.random() - 0.3) * 5;
      seed[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uScale: { value: 1 } },
      vertexShader: `attribute float seed; uniform float uTime; uniform float uScale; varying float vA;
        void main(){ vec3 p = position; float t = uTime*(0.15+seed*0.25);
          p.y = mod(p.y - t + 3.0, 6.0) - 3.0 - 0.8; p.x += sin(uTime*0.6+seed*30.0)*0.25; p.z += cos(uTime*0.4+seed*20.0)*0.15;
          vec4 mv = modelViewMatrix*vec4(p,1.0); gl_Position = projectionMatrix*mv;
          gl_PointSize = (0.03 + seed*0.085) * uScale / -mv.z; vA = 0.35 + seed*0.65; }`,
      fragmentShader: `uniform float uOpacity; varying float vA;
        void main(){ float d = length(gl_PointCoord-0.5); float a = smoothstep(0.5,0.0,d); gl_FragColor = vec4(vec3(0.85,0.92,1.0), a*a*uOpacity*vA); }`,
    });
    this.snow = new THREE.Points(g, m);
    this.snow.frustumCulled = false;
    this.snow.position.z = 1;
    this.scene.add(this.snow);
  }

  _bind() {
    this._onMove = (e) => {
      const x = e.clientX, y = e.clientY;
      const dx = x - this.pointerPx.x;
      this.pointerPx = { x, y };
      this.pointer.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
      if (this.dragging) {
        const worldPerPx = this._worldPerPx();
        this.dragMoved += Math.abs(dx);
        const v = dx * worldPerPx;
        this.railOffset += v;
        this.railVel = v / Math.max(1 / 120, this._lastMoveDt());
      }
    };
    this._lastMove = performance.now();
    this._onDown = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (!this._interactive() || !this._overStage(e)) return;
      this.dragging = true;
      this.dragMoved = 0;
      this.pointerPx = { x: e.clientX, y: e.clientY };
      document.body.classList.add('is-dragging');
    };
    this._onUp = () => {
      if (!this.dragging) return;
      this.dragging = false;
      document.body.classList.remove('is-dragging');
      if (this.dragMoved < 6 && this.hovered) {
        audio.click();
        this.hovered.vrx -= 2.2;
        this.onPick && this.onPick(this.hovered.product, this.hovered.colorIdx);
      }
    };
    addEventListener('pointermove', this._onMove, { passive: true });
    addEventListener('pointerdown', this._onDown);
    addEventListener('pointerup', this._onUp);
    addEventListener('pointercancel', this._onUp);
    addEventListener('resize', () => this.resize());
  }

  _lastMoveDt() {
    const now = performance.now();
    const dt = (now - this._lastMove) / 1000;
    this._lastMove = now;
    return clamp(dt, 1 / 240, 0.1);
  }

  _overStage(e) {
    // only start drags on the bare stage, not on UI
    const el = e.target;
    if (el.closest('a, button, input, select, textarea, label, .hero__copy, .eyebrow')) return false;
    return el === this.canvas || !!el.closest('[data-stage-hit]');
  }

  _interactive() { return this.sceneState.smooth < 0.35 && !this.paused && this.introT > 0.6; }

  _worldPerPx() {
    const dist = this.camera.position.z - this.railGroup.position.z;
    const h = 2 * dist * Math.tan((this.camera.fov * Math.PI) / 360);
    return h / innerHeight;
  }

  resize() {
    const w = innerWidth, h = innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.snow.material.uniforms.uScale.value = h / 2;
  }

  setSections(sections) { this.sections = sections; }

  setHotspots(list) { this.hotspots = list; }

  startIntro() {
    this.introStarted = true;
    this.introClock = performance.now();
    this.items.forEach((it) => {
      const d = Math.abs(it.slot);
      it.dropDelay = 0.15 + d * 0.11 + Math.random() * 0.05;
    });
  }

  setUserColor(hex) {
    this.userColor.set(hex);
  }

  pickColorForSlug(slug, idx) {
    const it = this.items.find((i) => i.product.slug === slug);
    if (!it) return;
  }

  /* Scroll → story state */
  _computeScroll() {
    if (!this.sections || !this.sections.length) return;
    const y = scrollY;
    const tops = this.sections.map((s) => s.el.offsetTop);
    let s = 0;
    for (let i = 0; i < tops.length - 1; i++) {
      if (y >= tops[i]) {
        const span = Math.max(1, tops[i + 1] - tops[i]);
        s = i + clamp((y - tops[i]) / span, 0, 1);
      }
    }
    this.sceneState.s = s;
    const ci = this.keys.indexOf('color');
    if (ci > -1 && this.sections[ci]) {
      const el = this.sections[ci].el;
      this.sceneState.colorProgress = clamp((y - el.offsetTop + innerHeight * 0.3) / (el.offsetHeight + innerHeight * 0.2), 0, 1);
    }
    const shop = this.sections[this.keys.indexOf('shop')];
    this.covered = shop ? y >= shop.el.offsetTop + 2 : false;
  }

  _blendKeys(sm) {
    const i = Math.floor(sm), f = sm - i;
    const a = KEYS[this.keys[clamp(i, 0, this.keys.length - 1)]];
    const b = KEYS[this.keys[clamp(i + 1, 0, this.keys.length - 1)]];
    const w = easeInOut(smooth(0.35, 1.0, f));
    return { a, b, w, ia: i };
  }

  paletteColorAt(p) {
    const n = this.palette.length;
    const x = clamp(p, 0, 0.9999) * n;
    const i = Math.floor(x), f = smooth(0.55, 1, x - i);
    const c1 = this.palette[i].c, c2 = this.palette[(i + 1) % n].c;
    return { color: c1.clone().lerp(c2, i === n - 1 ? 0 : f), index: i };
  }

  update() {
    const rawDt = clamp(this.clock.getDelta(), 1 / 500, 0.5);
    const dt = Math.min(rawDt, 1 / 20);
    this.time += dt;
    this._computeScroll();
    const st = this.sceneState;
    st.smooth = damp(st.smooth, st.s, 4.2, rawDt);
    if (this.covered && Math.abs(st.smooth - st.s) < 0.002) return false; // nothing visible

    const { a, b, w } = this._blendKeys(st.smooth);
    const L = (k) => lerp(a[k], b[k], w);
    const L3 = (k) => [0, 1, 2].map((j) => lerp(a[k][j], b[k][j], w));
    this.blend = { a, b, w };

    const mobile = this.aspect < 0.9;
    // ---- camera
    const cam = L3('cam'), look = L3('look');
    const portraitBoost = mobile ? clamp(2.9 / (0.536 * this.aspect) / 9.8, 1, 2.2) : 1;
    const heroW = 1 - smooth(0, 1, st.smooth);
    const zScale = lerp(mobile ? 1.55 : 1, portraitBoost, heroW);
    this.pointerSmooth.x = damp(this.pointerSmooth.x, this.pointer.x, 3, dt);
    this.pointerSmooth.y = damp(this.pointerSmooth.y, this.pointer.y, 3, dt);
    const intro = this.introStarted ? clamp((performance.now() - this.introClock) / 2600, 0, 1) : 0;
    this.introT = intro;
    const introE = 1 - Math.pow(1 - intro, 3);
    this.camera.position.set(
      cam[0] + this.pointerSmooth.x * 0.25,
      cam[1] + this.pointerSmooth.y * 0.12 - (mobile ? 0.75 * heroW : 0) + (1 - introE) * 0.6,
      cam[2] * zScale + (1 - introE) * 3.5,
    );
    this.camera.lookAt(look[0], look[1] - (mobile ? 0.75 * heroW : 0), look[2]);

    // ---- atmosphere
    const colorW = (a.colorMix || 0) * (1 - w) + (b.colorMix || 0) * w;
    const pc = this.paletteColorAt(st.colorProgress);
    this.currentPalette = pc;
    const bgA = new THREE.Color(a.bg), bgB = new THREE.Color(b.bg);
    if (a === KEYS.color) bgA.lerp(pc.color, 0.22);
    if (b === KEYS.color) bgB.lerp(pc.color, 0.22);
    const bg = bgA.lerp(bgB, w);
    this.scene.fog.color.copy(bg);
    this.scene.fog.near = L('fogNear');
    this.scene.fog.far = L('fogFar');
    this.bgColor = bg;
    const snowLevel = L('snow');
    this.snow.material.uniforms.uOpacity.value = snowLevel * 0.9;
    this.snow.material.uniforms.uTime.value = this.time;
    this.snow.visible = snowLevel > 0.01;
    this.lights.rim.intensity = L('rim');
    this.lights.warm.intensity = L('warm');
    this.renderer.toneMappingExposure = L('exposure');
    this.wall.material.opacity = 0.075 * (1 - snowLevel);

    // ---- rail motion
    if (!this.dragging) {
      this.railVel = damp(this.railVel, this.autoDrift * (this.hovered ? 0 : 1), 2.2, dt);
      this.railOffset += this.railVel * dt;
    }
    let railAcc = (this.railVel - this.prevRailVel) / dt;
    if (!Number.isFinite(railAcc)) railAcc = 0;
    railAcc = clamp(railAcc, -60, 60);
    this.prevRailVel = this.railVel;
    const railY = L('railY'), railZ = L('railZ');
    this.railGroup.position.set(0, railY, railZ);

    // ---- hover via raycast (hero only)
    let hovered = null;
    if (this._interactive() && !this.dragging && innerWidth > 0) {
      this.ray.setFromCamera(this.pointer, this.camera);
      const hits = this.ray.intersectObjects(this.items.map((i) => i.proxy), false);
      hovered = hits.length ? hits[0].object.userData.item : null;
      if (hovered === this.featured && st.smooth > 0.05) hovered = null;
    }
    if (hovered !== this.hovered) {
      if (hovered) {
        hovered.vrx -= 1.4 + Math.random() * 0.6;
        audio.swish(0.35);
        audio.clink(0.9 + Math.random() * 0.3);
      }
      this.hovered = hovered;
      this.onHover && this.onHover(hovered ? hovered.product : null);
    }

    // brushing through the rail with the cursor
    const wpp = this._worldPerPx();
    const pointerWorldX = (this.pointerPx.x - innerWidth / 2) * wpp + this.camera.position.x;
    if (this.prevPointerWorldX !== null && this._interactive() && !this.dragging) {
      const vx = (pointerWorldX - this.prevPointerWorldX) / dt;
      const ny = this.pointer.y;
      if (Math.abs(vx) > 1.2 && ny < 0.75 && ny > -0.5) {
        let touched = 0;
        for (const it of this.items) {
          const dx = it.pivot.position.x - pointerWorldX;
          if (Math.abs(dx) < 0.5) { it.vrz += clamp(vx, -12, 12) * 0.035; touched++; }
        }
        if (touched) audio.swish(clamp(Math.abs(vx) / 10, 0, 1));
      }
    }
    this.prevPointerWorldX = pointerWorldX;

    // ---- per-jacket physics + placement
    const half = this.railLen / 2;
    const d = L('d');
    const de = easeInOut(clamp(d, 0, 1));
    const fp = L3('fp');
    if (mobile) { fp[0] *= 0.0; fp[1] += 0.55; fp[2] += 0.6; }
    let fRot = lerp(a.rot + this.time * 0.35 * a.spin, b.rot + this.time * 0.35 * b.spin, w);
    if (colorW > 0) fRot = lerp(fRot, st.colorProgress * TAU * 1.0 - 0.2, colorW);
    fRot += this.pointerSmooth.x * 0.35 * de;

    for (const it of this.items) {
      // pendulum (front/back swing rx, side sway rz)
      const k = 26, c = 2.6;
      it.vrx += (-k * it.rx - c * it.vrx) * dt;
      it.vrz += (-k * it.rz - c * it.vrz - railAcc * 0.05) * dt;
      it.vrz = clamp(it.vrz, -6, 6);
      it.rx += it.vrx * dt; it.rz += it.vrz * dt;
      it.rx = clamp(it.rx, -0.6, 0.6); it.rz = clamp(it.rz, -0.5, 0.5);
      if (!Number.isFinite(it.rx + it.rz + it.vrx + it.vrz)) { it.rx = it.rz = it.vrx = it.vrz = 0; }
      it.hover = damp(it.hover, it === this.hovered ? 1 : 0, 9, dt);

      // infinite rail wrap
      let x = it.slot * SPACING + this.railOffset;
      x = ((x + half) % this.railLen + this.railLen) % this.railLen - half;
      if (Math.abs(x - it.pivot.userData.lastX) > SPACING * 3) { it.vrz *= 0.2; }
      it.pivot.userData.lastX = x;

      // intro drop
      let introY = 0;
      if (this.introStarted) {
        const tt = (performance.now() - this.introClock) / 1000 - it.dropDelay;
        const p = clamp(tt / 0.7, 0, 1);
        const bounce = p < 1 ? (1 - p) : 0;
        introY = (1 - easeOutBack(p)) * 3.2 + bounce * 0;
        if (p >= 1 && !it.landed) {
          it.landed = true;
          it.vrz += (Math.random() - 0.5) * 2.5; it.vrx -= 1.2;
          audio.clink(0.8 + Math.random() * 0.5);
        }
      } else introY = 3.2;

      const rail = this.tmpV.set(x, railY + introY + it.hover * 0.04, railZ + it.hover * 0.18);
      if (it === this.featured && de > 0.0001) {
        it.pivot.position.set(lerp(rail.x, fp[0], de), lerp(rail.y, fp[1], de), lerp(rail.z, fp[2], de));
        it.pivot.rotation.set(it.rx * (1 - de) + Math.sin(this.time * 0.9) * 0.025 * de, lerp(it.ry, fRot, de), it.rz * (1 - de));
      } else {
        it.pivot.position.copy(rail);
        it.pivot.rotation.set(it.rx, it.ry * (1 - it.hover) , it.rz);
      }
    }

    // featured colour: user choice, or palette in the colourway chapter
    const target = this.userColor.clone().lerp(pc.color, colorW);
    const m = this.featured.jacket.userData.mats.outer;
    applyColor(this.featured.jacket, m.color.clone().lerp(target, 1 - Math.exp(-10 * dt)));

    // hotspots (tech chapter)
    if (this.hotspots.length) {
      const techW = (a === KEYS.tech ? 1 - w : 0) + (b === KEYS.tech ? w : 0);
      const fj = this.featured.pivot;
      fj.updateMatrixWorld();
      for (const h of this.hotspots) {
        const p = this.tmpV.copy(h.local).applyMatrix4(fj.matrixWorld);
        // facing test
        const nrm = h.normal.clone().transformDirection(fj.matrixWorld);
        const toCam = this.camera.position.clone().sub(p).normalize();
        const facing = smooth(-0.1, 0.35, nrm.dot(toCam));
        p.project(this.camera);
        const sx = (p.x * 0.5 + 0.5) * innerWidth, sy = (-p.y * 0.5 + 0.5) * innerHeight;
        h.el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
        const op = clamp(techW * 1.4 - 0.4, 0, 1) * facing;
        h.el.style.opacity = op.toFixed(3);
        h.el.classList.toggle('is-live', op > 0.5);
      }
    }
    this.renderer.render(this.scene, this.camera);
    return true;
  }
}

function easeOutBack(x) {
  const c1 = 1.4, c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/* ====================================================================== */
/* Product viewer (drawer)                                                 */
/* ====================================================================== */
export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = makeRenderer(canvas, { maxDpr: 2 });
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50);
    this.camera.position.set(0, -0.75, 4.6);
    this.camera.lookAt(0, -0.82, 0);
    this.lights = studioLights(this.scene, this.renderer, { mapSize: 1024 });
    this.lights.rim.intensity = 0.8;
    this.lights.warm.intensity = 0.4;
    const floor = new THREE.Mesh(new THREE.CircleGeometry(3, 64), new THREE.ShadowMaterial({ opacity: 0.12 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.95;
    floor.receiveShadow = true;
    this.scene.add(floor);
    this.holder = new THREE.Group();
    this.scene.add(this.holder);
    this.rot = 0; this.vel = 0.5; this.tilt = 0; this.zoom = 1;
    this.jacket = null;
    this.running = false;
    this.appear = 1;
    this._drag = null;
    const down = (e) => { this._drag = { x: e.clientX, y: e.clientY, t: performance.now() }; canvas.setPointerCapture(e.pointerId); };
    const move = (e) => {
      if (!this._drag) return;
      const dx = e.clientX - this._drag.x, dy = e.clientY - this._drag.y;
      const dtt = Math.max(1, performance.now() - this._drag.t);
      this.rot += dx * 0.01;
      this.vel = (dx * 0.01) / (dtt / 1000);
      this.tilt = clamp(this.tilt + dy * 0.004, -0.35, 0.35);
      this._drag = { x: e.clientX, y: e.clientY, t: performance.now() };
      if (Math.abs(dx) > 3) audio.swish(Math.min(1, Math.abs(dx) / 40));
    };
    const up = () => { this._drag = null; };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = clamp(this.zoom + e.deltaY * 0.001, 0.7, 1.35); }, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
  }

  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  show(product, colorHex) {
    if (this.jacket) { this.holder.remove(this.jacket); disposeJacket(this.jacket); }
    this.jacket = buildJacket(modelSpec(product, colorHex));
    this.holder.add(this.jacket);
    this.appear = 0;
    this.rot = -0.6; this.vel = 3.2; this.tilt = 0;
    this.resize();
    this.start();
  }

  setColor(hex) {
    if (!this.jacket) return;
    const m = this.jacket.userData.mats.outer;
    this._colorTarget = new THREE.Color(hex);
    this.vel += 2.5;
    this._colorFrom = m.color.clone();
    this._colorT = 0;
  }

  start() {
    if (this.running) return;
    this.running = true;
    let last = performance.now();
    const loop = () => {
      if (!this.running) return;
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!this._drag) {
        this.vel = damp(this.vel, 0.35, 1.6, dt);
        this.rot += this.vel * dt;
      }
      this.appear = Math.min(1, this.appear + dt * 1.6);
      const e = 1 - Math.pow(1 - this.appear, 3);
      this.holder.rotation.set(this.tilt * 0.5, this.rot, 0);
      this.holder.position.y = (1 - e) * 1.2 + Math.sin(now / 900) * 0.02;
      this.holder.scale.setScalar(0.85 + 0.15 * e);
      if (this._colorTarget && this.jacket) {
        this._colorT = Math.min(1, this._colorT + dt * 2.5);
        const m = this.jacket.userData.mats.outer;
        applyColor(this.jacket, this._colorFrom.clone().lerp(this._colorTarget, 1 - Math.pow(1 - this._colorT, 3)));
        if (this._colorT >= 1) this._colorTarget = null;
      }
      const z = 4.6 * this.zoom;
      this.camera.position.set(0, -0.75, z);
      this.camera.lookAt(0, -0.82, 0);
      this.renderer.render(this.scene, this.camera);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  stop() { this.running = false; }
}

/* ====================================================================== */
/* Thumbnail studio — renders every product/colour once into images        */
/* ====================================================================== */
export async function renderThumbnails(products, { width = 520, height = 650, onProgress, which = 'all' } = {}) {
  const pick = (p) => (which === 'primary' ? p.colors.slice(0, 1) : which === 'rest' ? p.colors.slice(1) : p.colors);
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const renderer = makeRenderer(canvas, { maxDpr: 1 });
  renderer.setPixelRatio(1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const lights = studioLights(scene, renderer, { mapSize: 1024 });
  lights.rim.intensity = 0.7;
  lights.warm.intensity = 0.25;
  lights.key.shadow.camera.left = -2; lights.key.shadow.camera.right = 2;
  lights.key.shadow.camera.top = 1; lights.key.shadow.camera.bottom = -3;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.1 }));
  floor.position.z = -0.7;
  floor.receiveShadow = true;
  scene.add(floor);
  const camera = new THREE.PerspectiveCamera(26, width / height, 0.1, 50);
  const out = {};
  const total = products.reduce((n, p) => n + pick(p).length, 0);
  let done = 0;
  for (const p of products) {
    if (!pick(p).length) continue;
    const j = buildJacket(modelSpec(p, p.colors[0].hex));
    j.rotation.y = -0.32;
    const len = { parka: 1.3, longline: 1.6, cropped: 0.8, bomber: 0.9 }[p.model.type] || 1;
    scene.add(j);
    const cy = -0.86 - (len - 1) * 0.62;
    camera.position.set(0.15, cy + 0.12, 5.3 + Math.max(0, len - 1) * 2.4);
    camera.lookAt(0, cy, 0);
    out[p.slug] = {};
    for (const c of pick(p)) {
      const m = j.userData.mats.outer;
      applyColor(j, new THREE.Color(c.hex));
      renderer.render(scene, camera);
      const blob = await new Promise((res) => canvas.toBlob(res, 'image/webp', 0.9));
      out[p.slug][c.key] = blob ? URL.createObjectURL(blob) : canvas.toDataURL('image/png');
      done++;
      onProgress && onProgress(done / total);
      await new Promise((r) => setTimeout(r, 0));
    }
    scene.remove(j);
    disposeJacket(j);
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return out;
}
