// KALDR — procedural outerwear generator.
// Every garment on the site is generated from a small "spec" object: no model files.
import * as THREE from 'three';

const TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// pattern: baffle | quilt | smooth | fleece     collar: stand | tall | rib | cord | funnel
// hem: binding | rib     zip: full | half       pockets: zip | flap | kangaroo
export const TYPE_DEFAULTS = {
  puffer:   { pattern: 'baffle', baffles: 9,  bulge: 0.031, length: 1.0,  hood: true,  sleeves: true,  gloss: 0.55, collar: 'stand', hem: 'binding', zip: 'full', pockets: 'zip' },
  hoodie:   { pattern: 'baffle', baffles: 8,  bulge: 0.035, length: 1.0,  hood: true,  sleeves: true,  gloss: 0.6,  collar: 'stand', hem: 'binding', zip: 'full', pockets: 'zip' },
  cropped:  { pattern: 'baffle', baffles: 5,  bulge: 0.05,  length: 0.72, hood: false, sleeves: true,  gloss: 0.75, collar: 'tall',  hem: 'binding', zip: 'full', pockets: 'zip' },
  longline: { pattern: 'baffle', baffles: 15, bulge: 0.028, length: 1.62, hood: true,  sleeves: true,  gloss: 0.45, collar: 'stand', hem: 'binding', zip: 'full', pockets: 'zip' },
  shell:    { pattern: 'smooth', baffles: 0,  bulge: 0,     length: 1.04, hood: true,  sleeves: true,  gloss: 0.25, collar: 'stand', hem: 'binding', zip: 'full', pockets: 'zip' },
  anorak:   { pattern: 'smooth', baffles: 0,  bulge: 0,     length: 1.06, hood: true,  sleeves: true,  gloss: 0.12, collar: 'stand', hem: 'binding', zip: 'half', pockets: 'kangaroo' },
  parka:    { pattern: 'baffle', baffles: 11, bulge: 0.03,  length: 1.32, hood: true,  sleeves: true,  gloss: 0.35, collar: 'stand', hem: 'binding', zip: 'full', pockets: 'zip' },
  vest:     { pattern: 'baffle', baffles: 8,  bulge: 0.034, length: 0.96, hood: false, sleeves: false, gloss: 0.55, collar: 'stand', hem: 'binding', zip: 'full', pockets: 'zip' },
  bomber:   { pattern: 'smooth', baffles: 0,  bulge: 0,     length: 0.86, hood: false, sleeves: true,  gloss: 0.85, collar: 'rib',   hem: 'rib',     zip: 'full', pockets: 'flap' },
  fleece:   { pattern: 'fleece', baffles: 0,  bulge: 0,     length: 0.98, hood: false, sleeves: true,  gloss: 0,    collar: 'funnel', hem: 'binding', zip: 'full', pockets: 'zip' },
  quilted:  { pattern: 'quilt',  baffles: 0,  bulge: 0.012, length: 0.95, hood: false, sleeves: true,  gloss: 0.4,  collar: 'cord',  hem: 'binding', zip: 'full', pockets: 'flap' },
};

export function normalizeSpec(spec = {}) {
  const type = TYPE_DEFAULTS[spec.type] ? spec.type : 'puffer';
  const out = { type, color: '#2c6fd1', lining: '#ff7a2f', trim: '#18181b', sleeveColor: null, ...TYPE_DEFAULTS[type] };
  for (const [k, v] of Object.entries(spec)) if (v !== undefined && v !== null) out[k] = v;
  return out;
}

/* ------------------------------------------------------------------ */
/* Shared textures                                                     */
/* ------------------------------------------------------------------ */
function heightToNormal(h, S, strength) {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const at = (x, y) => h[((y + S) % S) * S + ((x + S) % S)];
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      img.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      img.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      img.data[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

const _tex = {};
function fabricNormalMap() {
  if (_tex.ripstop) return _tex.ripstop;
  const S = 256, h = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const gx = Math.min(x % 16, 16 - (x % 16));
      const gy = Math.min(y % 16, 16 - (y % 16));
      const grid = Math.max(Math.exp(-gx * gx / 0.9), Math.exp(-gy * gy / 0.9));
      const weave = 0.5 + 0.5 * Math.sin(x * 1.57) * Math.sin(y * 1.57);
      h[y * S + x] = grid * 0.35 + weave * 0.3 + Math.random() * 0.18;
    }
  }
  return (_tex.ripstop = heightToNormal(h, S, 1.6));
}

function fleeceNormalMap() {
  if (_tex.fleece) return _tex.fleece;
  const S = 256, h = new Float32Array(S * S);
  // clumpy pile: blurred random blobs at a few scales
  const layer = (cell, amp) => {
    const n = S / cell, g = new Float32Array(n * n).map(() => Math.random());
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = fx - ix, ty = fy - iy;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const v = (i, j) => g[((j + n) % n) * n + ((i + n) % n)];
        const a = lerp(v(ix, iy), v(ix + 1, iy), sx), b = lerp(v(ix, iy + 1), v(ix + 1, iy + 1), sx);
        h[y * S + x] += lerp(a, b, sy) * amp;
      }
    }
  };
  layer(32, 0.6); layer(16, 0.5); layer(8, 0.4); layer(4, 0.35);
  for (let i = 0; i < h.length; i++) h[i] += Math.random() * 0.25;
  return (_tex.fleece = heightToNormal(h, S, 2.2));
}

function logoTexture() {
  if (_tex.logo) return _tex.logo;
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#121214';
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 88, 18);
  ctx.fill();
  ctx.fillStyle = '#f4f3ee';
  ctx.font = '800 54px "Archivo", "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('KALDR', 128, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return (_tex.logo = t);
}

/* ------------------------------------------------------------------ */
/* Geometry helpers                                                    */
/* ------------------------------------------------------------------ */
// Grid geometry (rows x cols) with a duplicated seam column whose normals get averaged.
function gridGeometry(rows, cols, fn, { closed = true } = {}) {
  const pos = new Float32Array((rows + 1) * (cols + 1) * 3);
  const uv = new Float32Array((rows + 1) * (cols + 1) * 2);
  const col = new Float32Array((rows + 1) * (cols + 1) * 3);
  const out = { p: new THREE.Vector3(), u: 0, v: 0, ao: 1 };
  let k = 0;
  for (let r = 0; r <= rows; r++) {
    for (let c = 0; c <= cols; c++) {
      out.ao = 1;
      fn(r / rows, c / cols, out);
      pos[k * 3] = out.p.x; pos[k * 3 + 1] = out.p.y; pos[k * 3 + 2] = out.p.z;
      uv[k * 2] = out.u; uv[k * 2 + 1] = out.v;
      col[k * 3] = col[k * 3 + 1] = col[k * 3 + 2] = out.ao;
      k++;
    }
  }
  const idx = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = r * (cols + 1) + c, b = a + 1, d = a + cols + 1, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (closed) {
    const n = g.attributes.normal;
    for (let r = 0; r <= rows; r++) {
      const a = r * (cols + 1), b = a + cols;
      const x = n.getX(a) + n.getX(b), y = n.getY(a) + n.getY(b), z = n.getZ(a) + n.getZ(b);
      const l = Math.hypot(x, y, z) || 1;
      n.setXYZ(a, x / l, y / l, z / l);
      n.setXYZ(b, x / l, y / l, z / l);
    }
  }
  return g;
}

function withColor(g, v = 1) {
  const n = g.attributes.position.count;
  g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(v), 3));
  return g;
}

/* ------------------------------------------------------------------ */
/* Body                                                                */
/* ------------------------------------------------------------------ */
const NECK_Y = -0.2;
const SHOULDER_DROP = 0.22; // vertical distance from neck to shoulder point

function makeBody(spec) {
  const H = 1.36 * spec.length;
  const top = NECK_Y;
  const isVest = !spec.sleeves;
  const exp = 2 / 2.5; // superellipse -> flatter sides
  const T = spec.type;

  const profile = (v) => {
    const dTop = (1 - v) * H;
    let w = 0.415 + 0.045 * smooth(0.25, 0.8, v);
    let d = 0.2 + 0.025 * smooth(0.35, 0.8, v);
    if (T === 'parka') w += 0.05 * (1 - smooth(0, 0.45, v));
    if (T === 'longline') { w += 0.07 * (1 - smooth(0, 0.6, v)); d += 0.02 * (1 - smooth(0, 0.5, v)); }
    if (T === 'cropped') { w = 0.47 + 0.01 * v; d = 0.235; }
    if (T === 'bomber') { w += 0.025 * Math.exp(-Math.pow((v - 0.2) / 0.12, 2)) - 0.05 * (1 - smooth(0, 0.12, v)); d -= 0.03 * (1 - smooth(0, 0.12, v)); }
    if (T === 'fleece' || T === 'quilted') { w -= 0.015; d -= 0.015; }
    const s = smooth(isVest ? 0.27 : SHOULDER_DROP, 0.0, dTop);
    w = lerp(w, 0.152, Math.pow(s, 1.15));
    d = lerp(d, 0.132, s);
    return { w, d };
  };

  // point on the outer surface: v in [0,1] hem->neck, th in [0,1] around (0 = back)
  const surface = (v, th, target, withPattern = true) => {
    const a = th * TAU - Math.PI / 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const { w, d } = profile(v);
    const dTop = (1 - v) * H;
    const x = Math.sign(ca) * Math.pow(Math.abs(ca), exp) * w;
    const z = Math.sign(sa) * Math.pow(Math.abs(sa), exp) * d;
    let nx = x / (w * w), nz = z / (d * d);
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;

    let da = a - Math.PI / 2; da = Math.atan2(Math.sin(da), Math.cos(da));
    const zipOn = spec.zip === 'half' ? smooth(H * 0.42, H * 0.38, dTop) : 1;
    const zip = Math.exp(-(da * da) / 0.0035) * zipOn;
    let off = 0, ao = 1;
    if (withPattern) {
      if (spec.pattern === 'baffle') {
        const ph = Math.abs(Math.sin(Math.PI * (v - 0.035) / 0.965 * spec.baffles));
        const b = Math.pow(ph, 0.55) * smooth(0.0, 0.05, v);
        // gentle irregularity so it doesn't look CG-perfect
        const irr = 1 + 0.08 * Math.sin(a * 3 + v * 17) + 0.05 * Math.sin(a * 7 - v * 9);
        off += spec.bulge * b * (1 - 0.85 * zip) * irr;
        ao *= 0.55 + 0.45 * Math.pow(ph, 0.4);
      } else if (spec.pattern === 'quilt') {
        const qu = th * 15, qv = dTop * 5.2;
        const p1 = Math.abs(Math.sin(Math.PI * (qu + qv))), p2 = Math.abs(Math.sin(Math.PI * (qu - qv)));
        const ph = Math.min(p1, p2);
        off += spec.bulge * Math.pow(ph, 0.5) * (1 - zip);
        ao *= 0.68 + 0.32 * Math.pow(ph, 0.35);
      } else {
        // smooth fabrics: soft drape folds + back yoke seam
        const folds = spec.pattern === 'fleece' ? 0.002 : 0.0045;
        const wr = Math.sin(a * 9 + v * 3.0) * folds * (1 - smooth(0.6, 0.9, v));
        off += wr;
        const yoke = Math.exp(-Math.pow((dTop - 0.3) / 0.008, 2)) * (spec.pattern === 'fleece' ? 0 : 1);
        off -= yoke * 0.004;
        ao *= 1 - yoke * 0.35;
        ao *= 0.9 + 0.1 * (0.5 + 0.5 * Math.sin(a * 9 + v * 3.0));
        if (T === 'bomber') { // blouson gathers above the rib
          const g = Math.exp(-Math.pow((dTop - (H - 0.13)) / 0.07, 2));
          off += g * 0.006 * Math.sin(a * 26);
          ao *= 1 - g * 0.12 * (0.5 + 0.5 * Math.sin(a * 26));
        }
      }
    }
    off -= zip * 0.012;
    ao *= 1 - zip * 0.3;
    const hem = 1 - smooth(0.012, 0.03, v);
    off -= hem * 0.006;
    ao *= 1 - (1 - smooth(0.0, 0.02, v)) * 0.25;
    if (!isVest) {
      const pit = Math.exp(-Math.pow((dTop - 0.38) / 0.12, 2)) * Math.pow(Math.abs(ca), 6);
      ao *= 1 - 0.35 * pit;
    }
    const y = top - dTop;
    target.p.set(x + nx * off, y, z + nz * off);
    target.ao = ao;
    target.u = th * 9;
    target.v = y * 4.8;
    return target;
  };

  const rows = Math.round(110 * Math.max(0.8, spec.length));
  const geo = gridGeometry(rows, 128, (v, th, o) => surface(v, th, o));
  return { geo, surface, H, top, profile };
}

/* Tube with variable radius (sleeves) */
function variableTube(curve, segs, radial, radiusFn) {
  const frames = curve.computeFrenetFrames(segs, false);
  const pts = curve.getSpacedPoints(segs);
  return gridGeometry(segs, radial, (t, s, o) => {
    const i = Math.round(t * segs);
    const P = pts[i], N = frames.normals[i], B = frames.binormals[i];
    const a = -s * TAU;
    const { r, ao } = radiusFn(t, a);
    const bx = Math.cos(a), by = Math.sin(a);
    o.p.set(P.x + r * (bx * N.x + by * B.x), P.y + r * (bx * N.y + by * B.y), P.z + r * (bx * N.z + by * B.z));
    o.ao = ao; o.u = s * 3; o.v = t * 4;
    return o;
  });
}

/* ------------------------------------------------------------------ */
/* Materials                                                           */
/* ------------------------------------------------------------------ */
function outerMaterial(spec, hex) {
  const color = new THREE.Color(hex);
  const fleece = spec.pattern === 'fleece';
  return new THREE.MeshPhysicalMaterial({
    color,
    vertexColors: true,
    roughness: fleece ? 0.95 : (spec.bulge > 0 ? 0.42 : 0.5 - spec.gloss * 0.12),
    metalness: 0,
    sheen: fleece ? 1 : 0.6,
    sheenRoughness: fleece ? 0.8 : 0.45,
    sheenColor: color.clone().lerp(new THREE.Color('#ffffff'), fleece ? 0.5 : 0.35),
    clearcoat: spec.gloss * 0.6,
    clearcoatRoughness: 0.38,
    normalMap: fleece ? fleeceNormalMap() : fabricNormalMap(),
    normalScale: fleece ? new THREE.Vector2(0.7, 0.7) : new THREE.Vector2(0.18, 0.18),
  });
}

export function makeMaterials(spec) {
  const outer = outerMaterial(spec, spec.color);
  const sleeve = spec.sleeveColor ? outerMaterial(spec, spec.sleeveColor) : outer;
  const lining = new THREE.MeshStandardMaterial({ color: spec.lining, roughness: 0.7, side: THREE.BackSide, vertexColors: true });
  const liningFront = new THREE.MeshStandardMaterial({ color: spec.lining, roughness: 0.8, vertexColors: true });
  const trim = new THREE.MeshStandardMaterial({ color: spec.trim, roughness: spec.collar === 'cord' ? 0.9 : 0.75, vertexColors: true });
  const metal = new THREE.MeshStandardMaterial({ color: '#d4d4d8', metalness: 1, roughness: 0.22 });
  const zipper = new THREE.MeshStandardMaterial({ color: '#2a2a2e', metalness: 0.6, roughness: 0.35 });
  const wood = new THREE.MeshStandardMaterial({ color: '#c79f6e', roughness: 0.55 });
  const logo = new THREE.MeshStandardMaterial({ map: logoTexture(), roughness: 0.6, transparent: true });
  return { outer, sleeve, lining, liningFront, trim, metal, zipper, wood, logo };
}

/* ------------------------------------------------------------------ */
/* Template (geometry) cache — jackets of the same cut share geometry  */
/* ------------------------------------------------------------------ */
const GEO_KEYS = ['type', 'pattern', 'baffles', 'bulge', 'length', 'hood', 'sleeves', 'collar', 'hem', 'zip', 'pockets'];
const _templates = new Map();

function part(list, geo, mat, { position, rotation, scale, quaternion } = {}) {
  geo.userData.shared = true;
  list.push({ geo, mat, position, rotation, scale, quaternion });
}

function buildTemplate(spec) {
  const parts = [];
  const body = makeBody(spec);
  part(parts, body.geo, 'outer');
  part(parts, body.geo, 'lining');

  const tmp = { p: new THREE.Vector3(), u: 0, v: 0, ao: 1 };
  const vAt = (dTop) => clamp(1 - dTop / body.H, 0, 1);
  const pointOn = (v, th, lift = 0, pattern = true) => {
    body.surface(v, th, tmp, pattern);
    const p = tmp.p.clone();
    const n = new THREE.Vector3(p.x, 0, p.z).normalize();
    return p.addScaledVector(n, lift);
  };
  const puff = spec.pattern === 'baffle' ? spec.bulge : (spec.pattern === 'quilt' ? spec.bulge : 0);

  // ---- zipper
  {
    const v0 = spec.zip === 'half' ? vAt(body.H * 0.4) : 0.01;
    const pts = [];
    for (let i = 0; i <= 60; i++) pts.push(pointOn(v0 + (i / 60) * (1 - v0), 0.5, 0.004));
    part(parts, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 120, 0.0065, 6), 'zipper');
    const pp = pointOn(vAt(0.06), 0.5, 0.016);
    part(parts, new THREE.BoxGeometry(0.018, 0.055, 0.008), 'metal', { position: pp.add(new THREE.Vector3(0, -0.03, 0)) });
  }

  // ---- pockets
  const pTop = Math.min(0.8, body.H * 0.55), pBot = Math.min(1.09, body.H * 0.82);
  if (spec.pockets === 'kangaroo') {
    const v1 = vAt(body.H * 0.52), v0 = vAt(body.H * 0.82);
    const g = gridGeometry(14, 30, (t, s, o) => {
      const v = lerp(v0, v1, t), th = 0.5 + (s - 0.5) * 0.2 * lerp(1.0, 0.86, t);
      body.surface(v, th, o, true);
      const n = new THREE.Vector3(o.p.x, 0, o.p.z).normalize();
      const edge = Math.min(t, 1 - t, s, 1 - s);
      o.p.addScaledVector(n, 0.004 + 0.008 * smooth(0, 0.12, edge));
      o.ao = 0.78 + 0.22 * smooth(0, 0.15, edge);
      return o;
    }, { closed: false });
    part(parts, g, 'outer');
    const zp = [];
    for (let i = 0; i <= 16; i++) zp.push(pointOn(lerp(v0, v1, 0.92), 0.5 + (i / 16 - 0.5) * 0.15, 0.014));
    part(parts, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(zp), 30, 0.004, 5), 'zipper');
  } else {
    for (const sgn of [-1, 1]) {
      const pts = [];
      for (let i = 0; i <= 20; i++) {
        const t = i / 20;
        const th = 0.5 + sgn * lerp(0.07, 0.13, t);
        pts.push(pointOn(vAt(lerp(pTop, pBot, t)), th, 0.006 + puff * 0.4));
      }
      if (spec.pockets === 'flap') {
        // welt pocket: a slim raised band
        const curve = new THREE.CatmullRomCurve3(pts);
        part(parts, withColor(new THREE.TubeGeometry(curve, 30, 0.011, 6), 0.9), 'trim');
      } else {
        part(parts, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.0042, 5), 'zipper');
      }
    }
  }

  // ---- chest logo patch (wearer's left = +x)
  {
    const p = pointOn(vAt(0.35), 0.43, 0.01 + puff * 0.7);
    const n = new THREE.Vector3(p.x, 0, p.z).normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    part(parts, new THREE.PlaneGeometry(0.1, 0.0375), 'logo', { position: p, quaternion: q });
  }

  // ---- collar
  {
    const cy = body.top;
    const kind = spec.collar;
    const collarH = { stand: 0.11, tall: 0.17, rib: 0.07, cord: 0.09, funnel: 0.15 }[kind] || 0.11;
    const ribbed = kind === 'rib';
    const g = gridGeometry(20, 128, (t, s, o) => {
      const a = s * TAU - Math.PI / 2;
      let r = lerp(0.158, kind === 'funnel' ? 0.175 : 0.168, t);
      if (kind === 'tall') r += Math.sin(t * Math.PI) * 0.03;
      else if (puff > 0) r += Math.sin(t * Math.PI) * 0.012;
      else r += 0.004 * Math.sin(t * Math.PI);
      if (ribbed) r += 0.0025 * Math.abs(Math.sin(s * TAU * 60));
      if (kind === 'cord') r += 0.0018 * Math.abs(Math.sin(s * TAU * 80));
      // the collar opens at the front zip
      let da = a - Math.PI / 2; da = Math.atan2(Math.sin(da), Math.cos(da));
      const open = Math.exp(-(da * da) / 0.004) * t;
      o.p.set(Math.cos(a) * r, cy - 0.025 + t * collarH - open * 0.02, Math.sin(a) * r * 0.86 - open * 0.01);
      o.ao = (0.75 + 0.25 * Math.sin(t * Math.PI)) * (ribbed ? 0.85 + 0.15 * Math.abs(Math.sin(s * TAU * 60)) : 1);
      o.u = s * 4; o.v = t;
      return o;
    });
    const cm = (ribbed || kind === 'cord') ? 'trim' : 'outer';
    part(parts, g, cm);
    part(parts, g, 'lining');
    part(parts, new THREE.TorusGeometry(0.168, 0.008, 8, 64), 'trim', {
      rotation: new THREE.Euler(Math.PI / 2, 0, 0), scale: new THREE.Vector3(kind === 'tall' ? 1.03 : 1, kind === 'funnel' ? 0.9 : 0.86, 1),
      position: new THREE.Vector3(0, cy - 0.025 + collarH, 0),
    });
  }

  // ---- hood (falls behind the collar)
  if (spec.hood) {
    const sg = new THREE.SphereGeometry(1, 64, 40, 0, TAU, 0, Math.PI * 0.62);
    const pa = sg.attributes.position;
    const col = new Float32Array(pa.count * 3);
    for (let i = 0; i < pa.count; i++) {
      const x = pa.getX(i), y = pa.getY(i), z = pa.getZ(i);
      const polar = Math.acos(clamp(y, -1, 1));
      let k = 1, ao = 1;
      if (spec.pattern === 'baffle') {
        const ph = Math.abs(Math.sin(polar * 4.6 + 0.4));
        k += 0.07 * Math.pow(ph, 0.6);
        ao = 0.72 + 0.28 * Math.pow(ph, 0.4);
      } else {
        k += 0.01 * Math.sin(polar * 9 + Math.atan2(z, x) * 3);
      }
      const seam = Math.exp(-(x * x) / 0.002);
      k -= seam * 0.03; ao *= 1 - seam * 0.25;
      pa.setXYZ(i, x * k, y * k, z * k);
      col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
    }
    sg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    sg.computeVertexNormals();
    const hoodXf = new THREE.Matrix4().compose(
      new THREE.Vector3(0, body.top - 0.15, -0.255),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(-2.62, 0, 0)),
      new THREE.Vector3(0.235, 0.3, 0.11),
    );
    const hoodGeo = sg.clone().applyMatrix4(hoodXf);
    hoodGeo.computeVertexNormals();
    part(parts, hoodGeo, spec.sleeveColor ? 'sleeve' : 'outer');
    part(parts, hoodGeo, 'lining');
    const rim = withColor(new THREE.TorusGeometry(Math.sin(Math.PI * 0.62), 0.05, 8, 64), 0.8);
    rim.rotateX(Math.PI / 2);
    rim.translate(0, Math.cos(Math.PI * 0.62), 0);
    rim.applyMatrix4(hoodXf);
    part(parts, rim, spec.sleeveColor ? 'sleeve' : 'outer');
  }

  // ---- sleeves
  if (spec.sleeves) {
    const yS = body.top - SHOULDER_DROP;
    const len = spec.type === 'parka' || spec.type === 'longline' ? 1.0 : spec.type === 'bomber' ? 0.92 : 0.96;
    const wide = spec.type === 'cropped' ? 1.12 : spec.pattern === 'fleece' ? 0.94 : 1;
    const ribCuff = spec.hem === 'rib';
    for (const sgn of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(sgn * 0.22, yS + 0.02, -0.01),
        new THREE.Vector3(sgn * 0.42, yS - 0.07, 0.0),
        new THREE.Vector3(sgn * 0.535 * wide, yS - 0.26, 0.02),
        new THREE.Vector3(sgn * 0.57 * wide, yS - 0.6 * len, 0.05),
        new THREE.Vector3(sgn * 0.555 * wide, yS - 0.94 * len, 0.09),
      ], false, 'catmullrom', 0.5);
      const nB = Math.max(4, Math.round((spec.baffles || 8) * 0.75 * (spec.type === 'cropped' ? 1.4 : 1)));
      const g = variableTube(curve, 120, 48, (t) => {
        let r = lerp(0.158, 0.108, smooth(0.1, 1.0, t)) * wide;
        r *= lerp(0.72, 1, smooth(0.0, 0.2, t));
        let ao = 1;
        if (spec.pattern === 'baffle') {
          const ph = Math.abs(Math.sin(Math.PI * clamp((t - 0.12) / 0.86, 0, 1) * nB));
          const f = smooth(0.08, 0.16, t) * (1 - smooth(0.96, 0.99, t));
          r += spec.bulge * 0.8 * Math.pow(ph, 0.6) * f;
          ao = lerp(1, 0.58 + 0.42 * Math.pow(ph, 0.4), f);
        } else if (spec.pattern === 'quilt') {
          const ph = Math.abs(Math.sin(Math.PI * t * 9));
          r += spec.bulge * Math.pow(ph, 0.5);
          ao = 0.75 + 0.25 * Math.pow(ph, 0.35);
        } else {
          const bunch = smooth(0.72, 0.95, t);
          r += Math.sin(t * 70) * 0.004 * bunch + Math.sin(t * 30) * 0.003 * smooth(0.3, 0.6, t);
          ao *= 1 - 0.12 * bunch * (0.5 + 0.5 * Math.sin(t * 70));
        }
        ao *= 0.8 + 0.2 * smooth(0.0, 0.18, t);
        return { r, ao };
      });
      part(parts, g, 'sleeve');
      part(parts, g, 'lining');
      const end = curve.getPoint(1), tan = curve.getTangent(1);
      const cuffH = ribCuff ? 0.13 : 0.07;
      const cg = new THREE.CylinderGeometry(0.105 * wide, 0.1 * wide, cuffH, 64, 6, false);
      if (ribCuff) {
        const p = cg.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i), z = p.getZ(i), a = Math.atan2(z, x);
          const k = 1 + 0.03 * Math.abs(Math.sin(a * 30));
          p.setXYZ(i, x * k, p.getY(i), z * k);
        }
        cg.computeVertexNormals();
      }
      withColor(cg, 0.9);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tan);
      part(parts, cg, 'trim', { position: end.clone().addScaledVector(tan, ribCuff ? -0.02 : 0.02), quaternion: q });
    }
  } else {
    // vest arm-holes: a dark binding ellipse sitting on each side panel
    const vA = vAt(0.42);
    const { w } = body.profile(vA);
    const yA = body.top - 0.42;
    for (const sgn of [-1, 1]) {
      const pos = new THREE.Vector3(sgn * (w + spec.bulge * 0.9 + 0.004), yA + 0.035, -0.005);
      const rot = new THREE.Euler(0, sgn * Math.PI / 2, 0);
      part(parts, withColor(new THREE.RingGeometry(0.82, 1, 48), 1), 'trim', { position: pos, rotation: rot, scale: new THREE.Vector3(0.15, 0.17, 1) });
      part(parts, withColor(new THREE.CircleGeometry(0.82, 48), 0.45), 'liningFront', { position: pos.clone().setX(pos.x - sgn * 0.001), rotation: rot, scale: new THREE.Vector3(0.15, 0.17, 1) });
    }
  }

  // ---- hem
  if (spec.hem === 'rib') {
    const g = gridGeometry(10, 160, (t, s, o) => {
      const v = t * 0.075;
      body.surface(v, s, o, false);
      const n = new THREE.Vector3(o.p.x, 0, o.p.z).normalize();
      const rib = Math.abs(Math.sin(s * TAU * 110));
      o.p.addScaledVector(n, 0.008 + 0.0028 * rib - 0.004 * (1 - smooth(0, 0.3, t)));
      o.ao = 0.82 + 0.18 * rib;
      return o;
    });
    part(parts, g, 'trim');
  } else {
    const pts = [];
    for (let i = 0; i <= 96; i++) pts.push(pointOn(0.004, i / 96, 0.0));
    part(parts, withColor(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 128, 0.009, 6, true), 0.7), 'outer');
  }
  return parts;
}

function getTemplate(spec) {
  const key = GEO_KEYS.map((k) => String(spec[k])).join('|');
  let t = _templates.get(key);
  if (!t) { t = buildTemplate(spec); _templates.set(key, t); }
  return t;
}

/* ------------------------------------------------------------------ */
/* Hanger                                                              */
/* ------------------------------------------------------------------ */
let _hangerGeo = null;
export function makeHanger(mats) {
  if (!_hangerGeo) {
    const hookPts = [new THREE.Vector3(0, NECK_Y + 0.03, 0.0), new THREE.Vector3(0, -0.11, 0.0), new THREE.Vector3(0, -0.06, 0.03)];
    for (let i = 0; i <= 14; i++) {
      const a = -0.15 + (i / 14) * (Math.PI + 0.55);
      hookPts.push(new THREE.Vector3(0, Math.sin(a) * 0.046, Math.cos(a) * 0.046));
    }
    const bar = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.38, NECK_Y - 0.17, -0.01), new THREE.Vector3(-0.2, NECK_Y - 0.07, 0),
      new THREE.Vector3(0, NECK_Y - 0.005, 0), new THREE.Vector3(0.2, NECK_Y - 0.07, 0), new THREE.Vector3(0.38, NECK_Y - 0.17, -0.01),
    ]);
    _hangerGeo = {
      hook: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(hookPts), 64, 0.0085, 10),
      bar: new THREE.TubeGeometry(bar, 48, 0.022, 12),
    };
  }
  const g = new THREE.Group();
  g.add(new THREE.Mesh(_hangerGeo.hook, mats.metal), new THREE.Mesh(_hangerGeo.bar, mats.wood));
  return g;
}

/* ------------------------------------------------------------------ */
/* Jacket                                                              */
/* ------------------------------------------------------------------ */
export function buildJacket(rawSpec = {}, { hanger = true, shadows = true } = {}) {
  const spec = normalizeSpec(rawSpec);
  const mats = makeMaterials(spec);
  const root = new THREE.Group();
  root.userData.spec = spec;
  root.userData.mats = mats;
  for (const p of getTemplate(spec)) {
    const m = new THREE.Mesh(p.geo, mats[p.mat]);
    if (p.position) m.position.copy(p.position);
    if (p.rotation) m.rotation.copy(p.rotation);
    if (p.quaternion) m.quaternion.copy(p.quaternion);
    if (p.scale) m.scale.copy(p.scale);
    root.add(m);
  }
  if (hanger) {
    const h = makeHanger(mats);
    root.add(h);
    root.userData.hanger = h;
  }
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = shadows;
      o.receiveShadow = shadows;
      o.userData.jacket = root;
    }
  });
  return root;
}

/* Recolour helpers */
export function applyColor(jacket, color) {
  const m = jacket.userData.mats.outer;
  m.color.copy(color);
  m.sheenColor.copy(color).lerp(new THREE.Color('#ffffff'), jacket.userData.spec.pattern === 'fleece' ? 0.5 : 0.35);
}

export function setJacketColor(jacket, hex, duration = 600) {
  const m = jacket.userData.mats;
  if (!m) return;
  const from = m.outer.color.clone();
  const to = new THREE.Color(hex);
  const t0 = performance.now();
  jacket.userData.spec.color = hex;
  const step = () => {
    const t = clamp((performance.now() - t0) / duration, 0, 1);
    applyColor(jacket, from.clone().lerp(to, 1 - Math.pow(1 - t, 3)));
    if (t < 1) requestAnimationFrame(step);
  };
  step();
}

// Geometry is shared through the template cache, so only materials are released.
export function disposeJacket(j) {
  const m = j.userData.mats;
  if (m) new Set(Object.values(m)).forEach((x) => x.dispose && x.dispose());
}
