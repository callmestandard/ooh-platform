// The 3D highway on the home page. Plain three.js, no React: TheDrive.tsx
// creates it, tells it how far the visitor has scrolled, and disposes of it.
// Everything is drawn from simple shapes in code, so there are no models or
// pictures to download.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type Brand = { text: string; bg: string; ink: string };
export type RoadScene = {
  setBrand: (b: Brand) => void;
  /** 0 = start of the road, 1 = the end. */
  setProgress: (p: number) => void;
  setPointer: (x: number, y: number) => void;
  setRunning: (on: boolean) => void;
  resize: () => void;
  dispose: () => void;
};

const NAVY = '#0B2A52', YELLOW = '#FFC21A', WHITE = '#FFFFFF';
const ROAD_START = 40, ROAD_END = -470;

// ── Time of day ────────────────────────────────────────────────────────────
// Afternoon, golden hour, dusk, night.
const SKY = [
  { at: 0,    zenith: '#559FE6', horizon: '#DDF0FA', sun: '#FFFFFF', sunPower: 2.6, ambient: 2.3, night: 0 },
  { at: 0.34, zenith: '#4B78B8', horizon: '#FFD596', sun: '#FFC777', sunPower: 2.3, ambient: 1.7, night: 0 },
  { at: 0.62, zenith: '#2A2E66', horizon: '#F47F5E', sun: '#FF8A5C', sunPower: 0.9, ambient: 1.0, night: 0.65 },
  { at: 0.84, zenith: '#0A1533', horizon: '#3A3A72', sun: '#8C9CFF', sunPower: 0.25, ambient: 0.7, night: 1 },
  { at: 1,    zenith: '#050D20', horizon: '#14284F', sun: '#8C9CFF', sunPower: 0.2, ambient: 0.62, night: 1 },
].map(s => ({ ...s, zenith: new THREE.Color(s.zenith), horizon: new THREE.Color(s.horizon), sun: new THREE.Color(s.sun) }));

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
const smooth = (t: number) => { const x = clamp01(t); return x * x * x * (x * (x * 6 - 15) + 10); };

/** Same "random" numbers every visit, so the street always looks the same. */
function seeded(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

// ── Geometry helpers ───────────────────────────────────────────────────────

/** Paint a whole shape one colour, so many shapes can merge into one. */
function paint(geo: THREE.BufferGeometry, color: string) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const c = new THREE.Color(color);
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: string) =>
  paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);
const pole = (r: number, h: number, x: number, y: number, z: number, color: string) =>
  paint(new THREE.CylinderGeometry(r, r, h, 10).translate(x, y, z), color);

function canvasTexture(w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  draw(canvas.getContext('2d')!);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ── Artwork on the boards ──────────────────────────────────────────────────

function drawArt(c: CanvasRenderingContext2D, font: string, { text, bg, ink }: Brand, led = false) {
  const { width: w, height: h } = c.canvas;
  c.fillStyle = bg;
  c.fillRect(0, 0, w, h);

  // Biggest size that fits, on one or two lines, like a real poster.
  const words = text.trim().split(/\s+/).filter(Boolean);
  const layouts = [[words.join(' ')]];
  for (let i = 1; i < words.length; i++) layouts.push([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
  let best = { size: 0, lines: layouts[0] };
  const setFont = (px: number) => { c.font = `800 ${px}px ${font}`; };
  for (const lines of layouts) {
    setFont(100);
    const widest = Math.max(...lines.map(l => c.measureText(l).width), 1);
    const size = Math.min((w * 0.86 / widest) * 100, (h * 0.78) / (lines.length * 0.98));
    if (size > best.size) best = { size, lines };
  }
  setFont(best.size);
  c.fillStyle = ink;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  const lead = best.size * 0.96;
  best.lines.forEach((l, i) => {
    const m = c.measureText('H').actualBoundingBoxAscent;
    const y = h / 2 + m / 2 + (i - (best.lines.length - 1) / 2) * lead;
    c.fillText(l, w / 2, y);
  });

  if (led) { // the dot grid of a digital screen
    c.fillStyle = 'rgba(0,0,0,.2)';
    for (let x = 0; x < w; x += 8) c.fillRect(x, 0, 2, h);
    for (let y = 0; y < h; y += 8) c.fillRect(0, y, w, 2);
  }
}

// ── The scene ──────────────────────────────────────────────────────────────

type Stop = { pos: THREE.Vector3; look: THREE.Vector3 };

export function createRoadScene(canvas: HTMLCanvasElement, opts: { brand: Brand; font: string; still?: boolean }): RoadScene {
  const { font } = opts;
  const small = Math.min(window.innerWidth, window.innerHeight) < 640;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.5 : 1.75));

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog('#D6ECF8', 70, 330);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.3, 900);
  const rnd = seeded(4021);
  const trash: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => { trash.push(x); return x; };

  const solid = keep(new THREE.MeshLambertMaterial({ vertexColors: true }));
  const add = (geos: THREE.BufferGeometry[], mat: THREE.Material = solid) => {
    const m = new THREE.Mesh(keep(mergeGeometries(geos)!), mat);
    scene.add(m);
    return m;
  };

  // ── Light and sky ──
  const hemi = new THREE.HemisphereLight('#ffffff', '#B98A5E', 2);
  const sun = new THREE.DirectionalLight('#ffffff', 2);
  sun.position.set(-30, 45, 40);
  scene.add(hemi, sun);

  const skyMat = keep(new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() }, sunDir: { value: new THREE.Vector3(0, 0.2, -1) }, sunColor: { value: new THREE.Color() }, glow: { value: 1 } },
    vertexShader: 'varying vec3 v; void main(){ v = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: `varying vec3 v; uniform vec3 zenith, horizon, sunDir, sunColor; uniform float glow;
      void main(){ vec3 d = normalize(v); float h = clamp(d.y * 1.9, 0., 1.);
        vec3 col = mix(horizon, zenith, pow(h, .62));
        float s = max(dot(d, normalize(sunDir)), 0.);
        col += sunColor * glow * (smoothstep(.9994, .9996, s) * .9 + pow(s, 90.) * .35 + pow(s, 9.) * .16);
        gl_FragColor = vec4(col, 1.);
        #include <colorspace_fragment>
      }`,
  }));
  const sky = new THREE.Mesh(keep(new THREE.SphereGeometry(600, 32, 20)), skyMat);
  scene.add(sky);

  const starGeo = keep(new THREE.BufferGeometry());
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: 420 }, () => {
    const a = rnd() * Math.PI * 2, e = 0.12 + rnd() * 1.2;
    return [Math.cos(a) * Math.cos(e) * 560, Math.sin(e) * 560, Math.sin(a) * Math.cos(e) * 560];
  }).flat(), 3));
  const starMat = keep(new THREE.PointsMaterial({ color: '#DCE6FF', size: 1.7, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // ── Ground, road, kerbs ──
  const len = ROAD_START - ROAD_END, mid = (ROAD_START + ROAD_END) / 2;
  const flat = (w: number, x: number, y: number, color: string) =>
    paint(new THREE.PlaneGeometry(w, len).rotateX(-Math.PI / 2).translate(x, y, mid), color);
  add([
    paint(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2).translate(0, -0.12, mid), '#7C9A55'),
    flat(17, -16.5, -0.04, '#C0693A'), flat(17, 16.5, -0.04, '#C0693A'), // laterite verges
    flat(17.6, 0, 0, '#3E434D'),
  ]);
  const dashes: THREE.BufferGeometry[] = [];
  for (let z = ROAD_START; z > ROAD_END; z -= 9) for (const x of [-4.5, 4.5]) {
    dashes.push(paint(new THREE.PlaneGeometry(0.2, 4).rotateX(-Math.PI / 2).translate(x, 0.03, z), '#F4F1E6'));
  }
  // Kerbs painted in blocks, the way road crews paint them.
  for (let z = ROAD_START, i = 0; z > ROAD_END; z -= 2.4, i++) {
    const c = i % 2 ? '#F5F2E8' : '#22262E';
    for (const x of [-8.9, 8.9]) dashes.push(box(0.4, 0.34, 2.4, x, 0.15, z, c));
    dashes.push(box(1, 0.5, 2.4, 0, 0.22, z, i % 2 ? '#FFC21A' : '#22262E'));
  }
  add(dashes);

  // ── Buildings ──
  const facade = (lit: boolean) => canvasTexture(128, 128, c => {
    c.fillStyle = lit ? '#000' : '#fff'; c.fillRect(0, 0, 128, 128);
    const r = seeded(77);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const on = r() > 0.42;
      c.fillStyle = lit ? (on ? (r() > 0.3 ? '#FFD48A' : '#BFD9FF') : '#0a0f1c') : '#5D6C80';
      c.fillRect(x * 32 + 8, y * 32 + 7, 16, 16);
    }
  });
  const wallMat = keep(new THREE.MeshLambertMaterial({ map: keep(facade(false)), emissiveMap: keep(facade(true)), emissive: '#ffffff', emissiveIntensity: 0 }));
  const roofMat = keep(new THREE.MeshLambertMaterial({ color: '#ffffff' }));
  const WALLS = ['#F3E3C3', '#F0C9A4', '#CFE0E4', '#E9E4DA', '#F5D77B', '#B9D3BE', '#E3B7A0', '#DDE3EE'];
  const ROOFS = ['#9C4A2E', '#7A3B28', '#8C8F96', '#A65A38', '#59616E'];
  const homes: { x: number; z: number; w: number; h: number; d: number }[] = [];
  for (const side of [-1, 1]) {
    for (let z = 18; z > ROAD_END - 40; z -= 8 + rnd() * 6) {
      homes.push({ x: side * (34 + rnd() * 5), z, w: 8 + rnd() * 5, h: 3.4 + rnd() * 4, d: 7 + rnd() * 4 });
      if (rnd() > 0.35) homes.push({ x: side * (50 + rnd() * 14), z: z + 3, w: 9 + rnd() * 7, h: 5 + rnd() * 8, d: 9 });
    }
    // Taller blocks further back, thickening towards the end of the road.
    for (let i = 0; i < 34; i++) {
      const z = -60 - i * 13;
      homes.push({ x: side * (72 + rnd() * 60), z, w: 11 + rnd() * 9, h: 10 + rnd() * (12 + i * 0.9), d: 13 });
    }
  }
  const unit = keep(new THREE.BoxGeometry(1, 1, 1));
  const walls = new THREE.InstancedMesh(unit, wallMat, homes.length);
  const roofs = new THREE.InstancedMesh(unit, roofMat, homes.length);
  const mat4 = new THREE.Matrix4(), tint = new THREE.Color();
  homes.forEach((b, i) => {
    walls.setMatrixAt(i, mat4.makeScale(b.w, b.h, b.d).setPosition(b.x, b.h / 2, b.z));
    walls.setColorAt(i, tint.set(WALLS[Math.floor(rnd() * WALLS.length)]));
    roofs.setMatrixAt(i, mat4.makeScale(b.w + 0.9, 0.45, b.d + 0.9).setPosition(b.x, b.h + 0.2, b.z));
    roofs.setColorAt(i, tint.set(ROOFS[Math.floor(rnd() * ROOFS.length)]));
  });
  scene.add(walls, roofs);

  // ── Palm trees ──
  const frond = () => {
    const g = new THREE.ConeGeometry(0.42, 3.6, 4).toNonIndexed();
    g.scale(1, 1, 0.22); g.translate(0, 1.7, 0); g.rotateX(Math.PI / 2 + 0.42);
    return g;
  };
  const leaves = Array.from({ length: 8 }, (_, i) =>
    paint(frond().rotateY((i / 8) * Math.PI * 2).translate(0, 7.4, 0), i % 2 ? '#3F7D3A' : '#569146'));
  const palmGeo = keep(mergeGeometries([paint(new THREE.CylinderGeometry(0.16, 0.3, 7.4, 7).translate(0, 3.7, 0), '#8A6A4B'), ...leaves])!);
  const palms: [number, number, number][] = [];
  for (let z = 6; z > ROAD_END; z -= 17 + rnd() * 12) for (const s of [-1, 1]) if (rnd() > 0.3) palms.push([s * (20.5 + rnd() * 4), z - rnd() * 6, 0.75 + rnd() * 0.5]);
  const palmMesh = new THREE.InstancedMesh(palmGeo, solid, palms.length);
  const q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
  palms.forEach(([x, z, s], i) => palmMesh.setMatrixAt(i, mat4.compose(new THREE.Vector3(x, 0, z), q.setFromAxisAngle(up, rnd() * 6), new THREE.Vector3(s, s, s))));
  scene.add(palmMesh);

  // ── Power poles and sagging wires ──
  const POLE_X = -25.5; // behind the boards, so no wire crosses one
  const poleGeos: THREE.BufferGeometry[] = [], wire: number[] = [];
  for (let z = 30; z > ROAD_END; z -= 30) {
    poleGeos.push(pole(0.14, 9.6, POLE_X, 4.8, z, '#6B5442'), box(2.8, 0.18, 0.18, POLE_X, 9, z, '#6B5442'));
    for (const dx of [-1.2, 0, 1.2]) for (let k = 0; k < 8; k++) {
      const p = (n: number) => { const t = n / 8; return [POLE_X + dx, 9.15 - Math.sin(t * Math.PI) * 1.1, z - t * 30]; };
      wire.push(...p(k), ...p(k + 1));
    }
  }
  add(poleGeos);
  const wireGeo = keep(new THREE.BufferGeometry());
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wire, 3));
  scene.add(new THREE.LineSegments(wireGeo, keep(new THREE.LineBasicMaterial({ color: '#2A2F3A', transparent: true, opacity: 0.7 }))));

  // ── Glow used by every lamp ──
  const glowTex = keep(canvasTexture(64, 64, c => {
    const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  }));
  const glowMat = (color: string, size: number) => keep(new THREE.PointsMaterial({ color, size, map: glowTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));

  // ── Street lights down the middle ──
  const lampGeos: THREE.BufferGeometry[] = [], lampAt: number[] = [];
  // Only on the stretches between stops: a post in front of a board or a
  // headline would spoil the view the visitor stopped for.
  for (const z of [-44, -62, -114, -132, -184, -202, -256, -274]) {
    lampGeos.push(pole(0.1, 8.4, 0, 4.2, z, '#8F98A6'), box(4.4, 0.1, 0.1, 0, 8.4, z, '#8F98A6'), box(0.9, 0.12, 0.35, -2.2, 8.32, z, '#D7DCE4'), box(0.9, 0.12, 0.35, 2.2, 8.32, z, '#D7DCE4'));
    lampAt.push(-2.2, 8.1, z, 2.2, 8.1, z);
  }
  add(lampGeos);
  const points = (at: number[], mat: THREE.PointsMaterial) => {
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    const p = new THREE.Points(g, mat);
    p.frustumCulled = false;
    scene.add(p);
    return p;
  };
  const lampGlow = glowMat('#FFC873', 7);
  points(lampAt, lampGlow);

  // ── Traffic: danfos and cars ──
  const wheels = (w: number, l: number) => [-1, 1].flatMap(sx => [-1, 1].map(sz =>
    paint(new THREE.CylinderGeometry(0.36, 0.36, 0.3, 12).rotateZ(Math.PI / 2).translate(sx * w * 0.46, 0.36, sz * l * 0.31), '#15181E')));
  const danfoGeo = keep(mergeGeometries([
    box(2.1, 1.05, 4.9, 0, 0.92, 0, '#FFC21A'), box(1.96, 0.85, 4.5, 0, 1.86, 0.1, '#FFC21A'),
    box(2.0, 0.5, 3.9, 0, 1.86, 0.1, '#28323F'), box(1.6, 0.52, 4.56, 0, 1.88, 0.1, '#28323F'),
    box(2.14, 0.1, 4.92, 0, 1.16, 0, '#15181E'), box(2.14, 0.1, 4.92, 0, 0.92, 0, '#15181E'),
    box(1.7, 0.1, 3.6, 0, 2.34, 0.1, '#E0A60E'), ...wheels(2.1, 4.9),
  ])!);
  const carGeo = keep(mergeGeometries([
    box(1.9, 0.62, 4.3, 0, 0.72, 0, '#FFFFFF'), box(1.6, 0.56, 2.2, 0, 1.28, 0.15, '#2A3442'), box(1.5, 0.08, 1.9, 0, 1.58, 0.15, '#FFFFFF'), ...wheels(1.9, 4.3),
  ])!);
  type Car = { x: number; z: number; v: number; danfo: boolean };
  const traffic: Car[] = [];
  const spread = (n: number, x: number, v: number) => { for (let i = 0; i < n; i++) traffic.push({ x, z: ROAD_START - (i + rnd() * 0.6) * (len / n), v: v * (0.94 + rnd() * 0.12), danfo: rnd() > 0.45 }); };
  spread(11, -2.6, 15); spread(9, -6.6, 11); spread(9, 6.7, -9);
  const buses = traffic.filter(t => t.danfo), cars = traffic.filter(t => !t.danfo);
  const busMesh = new THREE.InstancedMesh(danfoGeo, solid, buses.length);
  const carMesh = new THREE.InstancedMesh(carGeo, solid, cars.length);
  cars.forEach((_, i) => carMesh.setColorAt(i, tint.set(['#D8DDE5', '#8A1F2B', '#2C4E7C', '#F2F2EE', '#4C5561'][i % 5])));
  busMesh.frustumCulled = carMesh.frustumCulled = false;
  scene.add(busMesh, carMesh);
  const headGlow = glowMat('#FFF1CF', 3.2), tailGlow = glowMat('#FF3B30', 1.9);
  const oncoming = traffic.filter(t => t.v > 0), ahead = traffic.filter(t => t.v < 0);
  const heads = points(oncoming.flatMap(() => [0, 0, 0, 0, 0, 0]), headGlow), tails = points(ahead.flatMap(() => [0, 0, 0, 0, 0, 0]), tailGlow);
  const moveTraffic = (dt: number) => {
    let b = 0, c = 0, h = 0, t = 0;
    const hp = heads.geometry.attributes.position, tp = tails.geometry.attributes.position;
    for (const v of traffic) {
      v.z += v.v * dt;
      if (v.v > 0 && v.z > ROAD_START) v.z = ROAD_END;
      if (v.v < 0 && v.z < ROAD_END) v.z = ROAD_START;
      mat4.makeRotationY(v.v > 0 ? Math.PI : 0).setPosition(v.x, 0, v.z);
      if (v.danfo) busMesh.setMatrixAt(b++, mat4); else carMesh.setMatrixAt(c++, mat4);
      for (const s of [-0.7, 0.7]) {
        if (v.v > 0) hp.setXYZ(h++, v.x + s, 0.85, v.z + 2.6); else tp.setXYZ(t++, v.x + s, 0.95, v.z + 2.6);
      }
    }
    busMesh.instanceMatrix.needsUpdate = carMesh.instanceMatrix.needsUpdate = true;
    hp.needsUpdate = tp.needsUpdate = true;
  };

  // ── Billboards ──
  type Board = { face: THREE.MeshBasicMaterial; led: boolean };
  const boards: Board[] = [];
  const floodAt: number[] = [];
  const STEEL = '#4A5361';
  function board(o: { kind: 'unipole' | 'legs' | 'gantry' | 'led'; w: number; h: number; x: number; y: number; z: number; turn: number; tex: THREE.Texture }) {
    const { w, h, y } = o;
    const g: THREE.BufferGeometry[] = [box(w + 0.7, h + 0.7, 0.7, 0, 0, -0.45, '#2B323D')];
    const bottom = -h / 2, ground = -y;
    if (o.kind === 'unipole') {
      g.push(pole(0.75, y - h / 2 + 0.4, 0, (bottom + ground) / 2, -0.9, STEEL), box(w * 0.7, 0.5, 0.5, 0, bottom - 0.5, -0.9, STEEL));
    } else if (o.kind === 'gantry') {
      for (const s of [-1, 1]) g.push(box(0.6, y + h / 2, 0.6, s * 10.2, ground + (y + h / 2) / 2, -0.9, STEEL));
      for (const dy of [h / 2 + 0.5, bottom - 0.5]) g.push(box(20.6, 0.34, 0.34, 0, dy, -0.9, STEEL));
      for (let i = -5; i <= 5; i++) g.push(box(0.16, h + 1, 0.16, i * 2, 0, -1.1, STEEL));
    } else {
      for (const s of [-1, 1]) g.push(box(0.55, y - h / 2 + 0.6, 0.55, s * w * 0.3, (bottom + ground) / 2, -0.7, STEEL));
    }
    const lamps = o.kind === 'led' ? 0 : Math.round(w / 4);
    if (lamps) g.push(box(w, 0.12, 1.2, 0, bottom - 0.75, 0.5, STEEL)); // walkway
    const holder = new THREE.Group();
    holder.position.set(o.x, y, o.z);
    holder.rotation.y = o.turn;
    for (let i = 0; i < lamps; i++) {
      const lx = ((i + 0.5) / lamps - 0.5) * w * 0.92;
      g.push(box(0.09, 0.09, 1.7, lx, bottom - 0.62, 1.2, STEEL), box(0.7, 0.3, 0.36, lx, bottom - 0.45, 2, '#C9CFD8'));
      const p = new THREE.Vector3(lx, bottom - 0.2, 2).applyAxisAngle(up, o.turn).add(holder.position);
      floodAt.push(p.x, p.y, p.z);
    }
    holder.add(new THREE.Mesh(keep(mergeGeometries(g)!), solid));
    const face = keep(new THREE.MeshBasicMaterial({ map: o.tex, fog: false }));
    holder.add(new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), face));
    // Light spilling around the board at night.
    const halo = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map: glowTex, color: '#FFD9A0', transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false })));
    halo.scale.set(w * 2.1, h * 2.6, 1);
    halo.position.z = -2;
    holder.add(halo);
    scene.add(holder);
    boards.push({ face, led: o.kind === 'led' });
    halos.push(halo.material);
  }
  const halos: THREE.SpriteMaterial[] = [];
  const art = (w: number, h: number, b: Brand, led = false) => keep(canvasTexture(1024, Math.round((1024 * h) / w), c => drawArt(c, font, b, led)));

  let brand = opts.brand;
  const brandTex = art(18, 9, brand);
  board({ kind: 'unipole', w: 18, h: 9, x: 13.6, y: 11.5, z: -36, turn: -0.2, tex: brandTex });
  board({ kind: 'legs', w: 16, h: 8, x: -14.2, y: 10, z: -106, turn: 0.22, tex: art(16, 8, { text: 'Find your spot', bg: YELLOW, ink: NAVY }) });
  board({ kind: 'gantry', w: 17, h: 5, x: 0, y: 10.4, z: -176, turn: 0, tex: art(17, 5, { text: 'Get your price', bg: WHITE, ink: NAVY }) });
  board({ kind: 'led', w: 15, h: 9, x: 14, y: 11, z: -248, turn: -0.22, tex: art(15, 9, { text: 'You’re booked', bg: '#0E4FB3', ink: WHITE }, true) });
  board({ kind: 'unipole', w: 26, h: 13, x: 0, y: 16, z: -338, turn: 0, tex: brandTex });
  const floodGlow = glowMat('#FFE2AE', 3.4);
  points(floodAt, floodGlow);

  // ── Camera stops, one per board ──
  const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const WIDE: Stop[] = [
    { pos: V(2.6, 3.4, 2),    look: V(2, 10.6, -36) },
    { pos: V(2.6, 3.6, -72),  look: V(-2.4, 9.4, -106) },
    { pos: V(2.6, 3.4, -142), look: V(1.4, 7.4, -176) },
    { pos: V(2.6, 3.6, -212), look: V(2.6, 9.8, -248) },
    { pos: V(1.6, 4.2, -292), look: V(0, 11.5, -338) },
  ];
  const TALL: Stop[] = [
    { pos: V(4, 3.4, 6),      look: V(13.2, 17.4, -36) },
    { pos: V(0.5, 3.6, -68),  look: V(-13.6, 5.4, -106) },
    { pos: V(2.6, 3.4, -136), look: V(0, 5.8, -176) },
    { pos: V(4, 3.6, -208),   look: V(13.4, 6.4, -248) },
    { pos: V(1.2, 4.2, -280), look: V(0, 10, -338) },
  ];

  let target = 0, at = 0, px = 0, py = 0, sx = 0, sy = 0, tall = false;
  const look = new THREE.Vector3();
  const zen = new THREE.Color(), hor = new THREE.Color();

  function place(time: number) {
    const stops = tall ? TALL : WIDE;
    const u = clamp01(at) * (stops.length - 1);
    const i = Math.min(Math.floor(u), stops.length - 2);
    const f = smooth((u - i - 0.16) / 0.68); // pause at each board, drive between them
    camera.position.lerpVectors(stops[i].pos, stops[i + 1].pos, f);
    look.lerpVectors(stops[i].look, stops[i + 1].look, f);
    const bump = opts.still ? 0 : Math.sin(time * 1.3) * 0.05;
    camera.position.x += sx * 0.9;
    camera.position.y += bump - sy * 0.35;
    camera.lookAt(look.x + sx * 1.1, look.y - sy * 0.5, look.z);

    // Time of day
    let k = 0;
    while (k < SKY.length - 2 && at > SKY[k + 1].at) k++;
    const a = SKY[k], b = SKY[k + 1], m = smooth((at - a.at) / (b.at - a.at));
    zen.lerpColors(a.zenith, b.zenith, m); hor.lerpColors(a.horizon, b.horizon, m);
    const night = lerp(a.night, b.night, m);
    skyMat.uniforms.zenith.value.copy(zen);
    skyMat.uniforms.horizon.value.copy(hor);
    skyMat.uniforms.sunColor.value.lerpColors(a.sun, b.sun, m);
    skyMat.uniforms.sunDir.value.set(lerp(-0.62, -0.2, at), lerp(0.62, -0.42, Math.min(1, at * 1.25)), -1);
    skyMat.uniforms.glow.value = 1 - night * 0.85;
    (scene.fog as THREE.Fog).color.copy(hor);
    sky.position.copy(camera.position);
    stars.position.copy(camera.position);
    starMat.opacity = Math.max(0, night - 0.5) * 1.8;
    sun.color.lerpColors(a.sun, b.sun, m);
    sun.intensity = lerp(a.sunPower, b.sunPower, m);
    hemi.color.copy(zen).lerp(tint.set('#ffffff'), 0.55);
    hemi.intensity = lerp(a.ambient, b.ambient, m);

    wallMat.emissiveIntensity = night * 0.95;
    lampGlow.opacity = headGlow.opacity = tailGlow.opacity = night;
    // Floodlights: the boards dim with the evening, then snap on.
    const on = smooth((at - 0.4) / 0.05);
    floodGlow.opacity = on;
    const dim = lerp(1, 0.62, smooth((at - 0.28) / 0.12));
    boards.forEach((bd, n) => {
      const v = bd.led ? 1 : lerp(dim, 1, on);
      bd.face.color.setScalar(v);
      halos[n].opacity = on * 0.34;
    });
  }

  function resize() {
    const el = canvas.parentElement!;
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    tall = camera.aspect < 0.95;
    camera.fov = tall ? 58 : camera.aspect < 1.4 ? 56 : 50;
    camera.updateProjectionMatrix();
    draw(0);
  }

  let last = 0, clock = 0, raf = 0, running = false;
  function draw(dt: number) {
    moveTraffic(dt);
    place(clock);
    renderer.render(scene, camera);
  }
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now; clock += dt;
    // Ease towards the scroll position so wheel steps become a smooth drive.
    const ease = 1 - Math.exp(-dt * 7);
    at += (target - at) * ease;
    sx += (px - sx) * ease * 0.5; sy += (py - sy) * ease * 0.5;
    draw(dt);
  }

  resize();

  return {
    setBrand(b) {
      brand = b;
      const c = (brandTex.image as HTMLCanvasElement).getContext('2d')!;
      drawArt(c, font, brand);
      brandTex.needsUpdate = true;
      if (!running) draw(0);
    },
    setProgress(p) { target = clamp01(p); },
    setPointer(x, y) { px = x; py = y; },
    setRunning(on) {
      if (on === running || opts.still) return;
      running = on;
      if (on) { last = performance.now(); raf = requestAnimationFrame(frame); } else cancelAnimationFrame(raf);
    },
    resize,
    dispose() {
      cancelAnimationFrame(raf);
      running = false;
      [walls, roofs, palmMesh, busMesh, carMesh].forEach(m => m.dispose());
      trash.forEach(t => t.dispose());
      renderer.dispose();
    },
  };
}
