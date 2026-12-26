import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { initEditor, lineDistance } from './redaktors.js?v=3';

const EYE = 1.7, RADIUS = 0.3, WALK = 3.0, RUN = 7.0, TOUCH_SPEED = 4.5;
const SKY = 0xaab9c8;
const $ = (id) => document.getElementById(id);
const canvas = $('view');
const params = new URLSearchParams(location.search);

let touchMode = matchMedia('(pointer: coarse)').matches;
document.body.classList.toggle('touch', touchMode);

function fail(message, error) {
  if (error) console.error(error);
  $('overlay').hidden = false;
  $('status').textContent = message;
  $('start').disabled = true;
}

// ------------------------------------------------------------------ renderētājs
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (error) {
  fail('Pārlūks nevar parādīt 3D (WebGL 2 nav pieejams).', error);
  throw error;
}
const maxRatio = Math.min(devicePixelRatio || 1, touchMode ? 1.5 : 2);
let ratio = maxRatio;
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;            // ēnas pārrēķina tikai pēc izmaiņām (augi, vārti)

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 90, 330);
const camera = new THREE.PerspectiveCamera(65, 1, 0.15, 700);
camera.rotation.order = 'YXZ';

let dirty = true;
function draw() {
  placeCamera();
  renderer.render(scene, camera);
  dirty = false;
}
// izmēra maiņa notīra audeklu, tāpēc pēc tās uzreiz jāzīmē no jauna
function onResize() {
  resize();
  if (ready) draw();
}
function resize() {
  const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight;
  renderer.setPixelRatio(ratio);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // stāvā ekrānā paplašina vertikālo leņķi, lai nav "caurules" sajūta
  camera.fov = camera.aspect >= 1 ? 62 : Math.min(82, 62 + (1 - camera.aspect) * 38);
  camera.updateProjectionMatrix();
  dirty = true;
}
addEventListener('resize', onResize);
addEventListener('orientationchange', () => setTimeout(onResize, 250));
canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); fail('Grafikas konteksts zudis. Pārlādē lapu.'); });

// ------------------------------------------------------------------ stāvoklis
let meta, blocked, solid, blockedB, stairs, lamp, editor, ready = false, playing = false;
const player = { x: 0, y: 0, yaw: 0, pitch: 0, level: 0, z: 0, inStair: false, lastT: 0 };   // level: 0 = zeme/1. stāvs, -1 = pagrabs; z = acs virs/zem parastā līmeņa        // x, y = plāna koordinātas (+y ziemeļi)
const orbit = { active: false, azimuth: 0, elevation: 0.7, zoom: 1 };
const gates = [];                                       // ceļa vārti un vārtiņi upes pusē
const keys = new Set();
const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
const looks = new Map();
const taps = new Map();
let sun;

// ------------------------------------------------------------------ ielāde
async function fetchBytes(url, onChunk) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  if (!response.body) { const b = await response.arrayBuffer(); onChunk(b.byteLength); return b; }
  const reader = response.body.getReader(), chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); size += value.length; onChunk(value.length);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { out.set(c, at); at += c.length; }
  return out.buffer;
}

async function load() {
  const response = await fetch('assets/scene.json', { cache: 'no-cache' });
  if (response.status === 401) location.assign('login');
  if (!response.ok) throw new Error(`scene.json: ${response.status}`);
  meta = await response.json();
  let loaded = 0;
  const progress = (n) => {
    loaded += n;
    const p = Math.min(99, Math.round(100 * loaded / meta.bytes));
    $('fill').style.width = p + '%';
    $('status').textContent = `Ielādē… ${p}%`;
  };
  const [glb, bits, bitsB] = await Promise.all([
    fetchBytes(`assets/seta.glb?v=${meta.version}`, progress),
    fetchBytes(`assets/collision.bin?v=${meta.version}`, progress),
    ...(meta.levels ? [fetchBytes(`assets/${meta.levels.file}?v=${meta.version}`, progress)] : []),
  ]);
  buildCollision(new Uint8Array(bits));
  if (meta.levels) { blockedB = makeGrid(new Uint8Array(bitsB)).blocked; initLevels(); }
  const gltf = await new GLTFLoader().parseAsync(glb, 'assets/');
  buildScene(gltf.scene);
  resize();
  editor = await initEditor(editorContext());
  resize();
  goTo('varti');
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);
  ready = true;
  $('fill').style.width = '100%';
  $('status').textContent = 'Gatavs!';
  $('start').disabled = false;
}

function buildScene(model) {
  const ground = /^s_(zale|apkartne|grants|zalsgrants|plaksnes|uzarta_zeme)/;
  const cache = new Map();
  const anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  model.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    if (!cache.has(src)) {
      if (src.map) src.map.anisotropy = anisotropy;
      cache.set(src, new THREE.MeshLambertMaterial({
        map: src.map, color: src.color, vertexColors: src.vertexColors,
        transparent: src.transparent, opacity: src.opacity, depthWrite: !src.transparent,
        side: src.side,
      }));
    }
    o.material = cache.get(src);
    o.receiveShadow = true;
    o.castShadow = !ground.test(o.name) && !src.transparent;
  });
  scene.add(model);

  const addGate = (data, options) => gates.push({
    ...data, ...options, open: false, amount: 0, manual: false, near: false,
    leaves: data.leaves.map((leaf) => ({ ...leaf, node: model.getObjectByName(leaf.name) })),
  });
  addGate(meta.gate, { openAt: 4.2, closeAt: 5.2, speed: 1.4, label: 'vārtus' });
  // vārtiņi veras abos virzienos: vienmēr prom no gājēja
  addGate(meta.wicket, { openAt: 2.8, closeAt: 3.4, speed: 2.4, label: 'vārtiņus', away: true });
  for (const d of meta.doors || []) addGate(d, { openAt: 0, closeAt: 0, speed: 2.4, label: d.label, kind: 'door' });   // durvis un garāžas vārti: tikai ar roku (V)

  // apkārtnes turpinājums līdz apvārsnim: tā pati faktūra, zem upes gultnes
  const outer = model.getObjectByName('s_apkartne');
  const shape = new THREE.Shape([[-800, -800], [800, -800], [800, 800], [-800, 800]].map(([a, b]) => new THREE.Vector2(a, b)));
  if (meta.underHole) shape.holes.push(new THREE.Path(meta.underHole.map(([a, b]) => new THREE.Vector2(a, b))));
  const plane = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2);          // (x, y) -> (x, 0, -y), kā visa pasaule
  const material = outer ? outer.material.clone() : new THREE.MeshLambertMaterial({ color: 0x71825a });
  if (outer) {
    const p = plane.attributes.position, uv = plane.attributes.uv, tile = meta.outerTile;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / tile[0], p.getZ(i) / tile[1]);   // kā eksportā (glTF V uz leju)
    material.vertexColors = false;
  }
  const under = new THREE.Mesh(plane, material);
  under.position.y = -1.18;
  scene.add(under);

  scene.add(new THREE.HemisphereLight(
    new THREE.Color().setRGB(0.5, 0.64, 0.82), new THREE.Color().setRGB(0.28, 0.26, 0.2), 2.6));
  const [sx, sy, sz] = meta.sunDir;
  const toSun = new THREE.Vector3(-sx, -sz, sy).normalize();
  sun = new THREE.DirectionalLight(new THREE.Color().setRGB(1, 0.95, 0.87), 2.8);
  const cx = meta.overview.target[0], cz = -meta.overview.target[1];
  const r = meta.overview.radius + 8;
  sun.target.position.set(cx, 0, cz);
  sun.position.copy(sun.target.position).addScaledVector(toSun, 150);
  sun.castShadow = true;
  const size = Math.min(2048, renderer.capabilities.maxTextureSize);
  sun.shadow.mapSize.set(size, size);
  Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 20, far: 320 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  scene.add(sun, sun.target);
  lamp = new THREE.PointLight(0xfff0da, 0, 11, 1.3);                 // spuldze telpās un pagrabā: seko spēlētājam
  scene.add(lamp);
}

// ------------------------------------------------------------------ redaktors
function editorContext() {
  return {
    meta, scene, camera, renderer, canvas, placeCamera,
    solid: (x, y) => solid(x, y),
    redraw: () => { dirty = true; },
    // kur centrēt skatu no augšas
    focus: () => (orbit.active ? { x: meta.overview.target[0], y: meta.overview.target[1] }
      : { x: player.x - Math.sin(player.yaw) * 6, y: player.y + Math.cos(player.yaw) * 6 }),
    viewChanged() {
      if (orbit.active) leaveOrbit();
      if (editor?.top) {
        if (document.pointerLockElement) document.exitPointerLock();
        scene.fog.near = 500; scene.fog.far = 900;
        camera.near = 1;
      } else {
        scene.fog.near = 90; scene.fog.far = 330;
        camera.near = 0.15;
        for (const b of document.querySelectorAll('#hud [data-view]')) b.classList.remove('on');
        // ja kamēr stādīja, augs nonācis tieši zem kājām
        if (!canStand(player.x, player.y)) [player.x, player.y] = nearestFree(player.x, player.y);
      }
      camera.updateProjectionMatrix();
      stopAll();
      updateHint();
      dirty = true;
    },
    panelChanged() {
      const panel = $('editpanel');
      document.body.style.setProperty('--panel', panel.hidden ? '0px' : panel.offsetHeight + 'px');
      if (stick.id === null && playing) showStick();
    },
    // mazs attēls sarakstam: uzzīmē galvenajā audeklā un uzreiz nokopē
    thumbnail(geometry, width, height, fit) {
      const s = new THREE.Scene();
      s.background = new THREE.Color(0xc3d0dc);
      s.add(new THREE.HemisphereLight(new THREE.Color().setRGB(0.6, 0.72, 0.9), new THREE.Color().setRGB(0.3, 0.28, 0.22), 2.6));
      const light = new THREE.DirectionalLight(0xfff2de, 2.6);
      light.position.set(5, 8, 6);
      const material = new THREE.MeshLambertMaterial({ vertexColors: true });
      const mesh = new THREE.Mesh(geometry, material);
      const box = geometry.boundingBox;
      const h = box.max.y, w = Math.max(box.max.x - box.min.x, box.max.z - box.min.z);
      const half = fit || Math.max(h, w * height / width) * 0.55;
      const floor = new THREE.Mesh(new THREE.CircleGeometry(w * 0.55, 24).rotateX(-Math.PI / 2),
        new THREE.MeshLambertMaterial({ color: 0x7f9657 }));
      s.add(light, mesh, floor);
      const cam = new THREE.OrthographicCamera(-half * width / height, half * width / height, half, -half, 0.1, 200);
      const mid = fit ? fit * 0.92 : h / 2;                  // fit: vienāds mērogs visiem, zeme apakšā
      cam.position.set(0, mid + 60 * Math.sin(fit ? 0.1 : 0.22), 60 * Math.cos(fit ? 0.1 : 0.22));
      cam.lookAt(0, mid, 0);
      renderer.setPixelRatio(1);
      renderer.setSize(width, height, false);
      renderer.render(s, cam);
      const out = document.createElement('canvas');
      out.width = width; out.height = height;
      out.getContext('2d').drawImage(canvas, 0, 0, width, height);
      floor.geometry.dispose(); floor.material.dispose(); material.dispose();
      renderer.setPixelRatio(ratio);
      resize();
      return out.toDataURL('image/png');
    },
  };
}

// ------------------------------------------------------------------ sadursmes
function buildCollision(bits) { ({ blocked, solid } = makeGrid(bits)); }
function makeGrid(bits) {
  const { w, h, res, x0, y0 } = meta.grid;
  const grown = new Uint8Array(w * h);
  const n = Math.ceil(RADIUS / res), offsets = [];
  for (let dj = -n; dj <= n; dj++)
    for (let di = -n; di <= n; di++)
      if (Math.hypot(di, dj) * res <= RADIUS + 1e-6) offsets.push([di, dj]);
  for (let k = 0; k < w * h; k++) {
    if (!(bits[k >> 3] & (1 << (k & 7)))) continue;
    const i = k % w, j = (k - i) / w;
    for (const [di, dj] of offsets) {
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < w && b < h) grown[b * w + a] = 1;
    }
  }
  const blockedF = (x, y) => {
    const i = Math.floor((x - x0) / res), j = Math.floor((y - y0) / res);
    return i < 0 || j < 0 || i >= w || j >= h || grown[j * w + i] === 1;
  };
  const solidF = (x, y) => {                     // bez gājēja rādiusa: stādīšanas pārbaudei
    const i = Math.floor((x - x0) / res), j = Math.floor((y - y0) / res);
    if (i < 0 || j < 0 || i >= w || j >= h) return true;
    const k = j * w + i;
    return (bits[k >> 3] & (1 << (k & 7))) !== 0;
  };
  return { blocked: blockedF, solid: solidF };
}

function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

function leafDistance(leaf, length, amount, x, y) {
  const a = leaf.swing * amount, c = Math.cos(a), s = Math.sin(a);
  const dx = (leaf.dir[0] * c - leaf.dir[1] * s) * length;
  const dy = (leaf.dir[0] * s + leaf.dir[1] * c) * length;
  const px = x - leaf.hinge[0], py = y - leaf.hinge[1];
  const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - dx * t, py - dy * t);
}

// zāles josla līdz krastam, bet ne ūdenī
const inWater = (x, y) => lineDistance(x, y, meta.river) < 3.15;
const walkable = (x, y) => !blocked(x, y) && !inWater(x, y) && meta.walk.some((p) => inPolygon(x, y, p));
// ------------------------------------------------------------------ līmeņi: pagrabs un kāpnes
function initLevels() {
  const st = meta.levels.stairs, [x0, y0] = st.top, [x1, y1] = st.foot, len = Math.hypot(x1 - x0, y1 - y0);
  stairs = { x0, y0, len, ax: (x1 - x0) / len, ay: (y1 - y0) / len, half: st.half, drop: st.drop };
}
function stairParam(x, y) {                       // 0 = kāpņu augša (10. telpa), 1 = apakša (pagrabs); null = ārpus kāpnēm
  if (!stairs) return null;
  const dx = x - stairs.x0, dy = y - stairs.y0;
  const t = (dx * stairs.ax + dy * stairs.ay) / stairs.len, s = -dx * stairs.ay + dy * stairs.ax;
  return t >= 0 && t <= 1 && Math.abs(s) <= stairs.half ? t : null;
}
function levelFor(x, y) {                         // kurā līmenī būs punkts: 'stair' | 0 | -1
  if (stairParam(x, y) !== null) return 'stair';
  return player.inStair ? (player.lastT > 0.5 ? -1 : 0) : player.level;
}
function railBlocks(x, y) {                       // margas atveres galā: tikai 1. stāva līmenim
  for (const poly of meta.levels?.rails || []) {
    let near = inPolygon(x, y, poly);
    for (let i = 0; i < poly.length && !near; i++) {
      const [ax, ay] = poly[i], [bx, by] = poly[(i + 1) % poly.length];
      const px = x - ax, py = y - ay, ex = bx - ax, ey = by - ay;
      const t = Math.max(0, Math.min(1, (px * ex + py * ey) / (ex * ex + ey * ey)));
      near = Math.hypot(px - ex * t, py - ey * t) < RADIUS;
    }
    if (near) return true;
  }
  return false;
}
function settleLevel() {
  if (!stairs) return;
  const t = stairParam(player.x, player.y);
  if (t !== null) { player.inStair = true; player.lastT = t; player.z = -stairs.drop * t; return; }
  if (player.inStair) { player.level = player.lastT > 0.5 ? -1 : 0; player.inStair = false; }
  player.z = player.level < 0 ? -stairs.drop : 0;
}
function resetLevel() { Object.assign(player, { level: 0, z: 0, inStair: false, lastT: 0 }); }

function canStand(x, y) {
  const lv = levelFor(x, y);
  if (lv === 'stair') { if (blocked(x, y)) return false; }
  else if (lv === -1) { if (blockedB(x, y)) return false; }
  else if (!walkable(x, y) || railBlocks(x, y) || editor.blocks(x, y, player.x, player.y, RADIUS)) return false;
  for (const gate of gates) for (const leaf of gate.leaves) {
    const d = leafDistance(leaf, gate.length, gate.amount, x, y);
    // no vārtu vērtnes vienmēr drīkst attālināties
    if (d < RADIUS + 0.04 && d <= leafDistance(leaf, gate.length, gate.amount, player.x, player.y)) return false;
  }
  return true;
}

function move(dx, dy) {
  const length = Math.hypot(dx, dy);
  if (!length) return;
  const steps = Math.ceil(length / 0.08);
  dx /= steps; dy /= steps;
  for (let n = 0; n < steps; n++) {
    // slīdēšana gar šķērsli: pamēģina arvien slīpākus virzienus
    let stepped = false;
    for (const angle of [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4]) {
      const c = Math.cos(angle), s = Math.sin(angle), k = Math.cos(angle);
      const x = player.x + (dx * c - dy * s) * k, y = player.y + (dx * s + dy * c) * k;
      if (canStand(x, y)) { player.x = x; player.y = y; stepped = true; break; }
    }
    if (!stepped) return;
    settleLevel();
  }
}

// ------------------------------------------------------------------ vārti
const distanceTo = (gate) => Math.hypot(player.x - gate.center[0], player.y - gate.center[1]);
const reachable = (g) => g.kind !== 'door' || (player.z === 0 && distanceTo(g) < 3.2);          // durvis: tikai kad esi tuvu
const nearestGate = () => gates.filter(reachable).reduce((a, b) => (distanceTo(b) < distanceTo(a) ? b : a));
// vārtiņu vēršanās virziens: prom no tās puses, kur stāv gājējs
function swingAway(gate) {
  const mine = (player.x - gate.center[0]) * gate.normal[0] + (player.y - gate.center[1]) * gate.normal[1] >= 0;
  for (const leaf of gate.leaves) {
    const toYard = Math.sign(leaf.dir[0] * gate.normal[1] - leaf.dir[1] * gate.normal[0]) || 1;
    leaf.swing = Math.abs(leaf.swing) * (mine ? -toYard : toYard);
  }
}
function updateGates(dt) {
  const away = !orbit.active && !editor.top;
  for (const gate of gates) {
    const near = away && distanceTo(gate) < (gate.near ? gate.closeAt : gate.openAt);
    if (near !== gate.near) { gate.near = near; gate.manual = false; }
    if (!gate.manual) gate.open = near;
    const goal = gate.open ? 1 : 0;
    if (gate.amount === goal) continue;
    if (gate.away && gate.amount === 0) swingAway(gate);
    const step = dt * gate.speed;
    const next = goal > gate.amount ? Math.min(goal, gate.amount + step) : Math.max(goal, gate.amount - step);
    // vērtne neieveļas gājējā
    if (away && gate.leaves.some((leaf) => {
      const d = leafDistance(leaf, gate.length, next, player.x, player.y);
      return d < RADIUS + 0.04 && d < leafDistance(leaf, gate.length, gate.amount, player.x, player.y);
    })) continue;
    gate.amount = next;
    for (const leaf of gate.leaves) if (leaf.node) leaf.node.rotation.y = leaf.swing * gate.amount;
    if (gate.amount === goal) renderer.shadowMap.needsUpdate = true;
    dirty = true;
  }
  const gate = nearestGate();
  const label = `${gate.open ? 'Aizvērt' : 'Atvērt'} ${gate.label}`;
  if ($('gate').textContent !== label) $('gate').textContent = label;
  $('gate').hidden = player.z < -0.3;                              // pagrabā nav ko atvērt
}
$('gate').addEventListener('click', (e) => { toggleGate(); e.currentTarget.blur(); });
function toggleGate() {
  const gate = nearestGate();
  gate.open = !gate.open;
  gate.manual = true;
}

// ------------------------------------------------------------------ skatu punkti
const yawTo = (dx, dy) => Math.atan2(-dx, dy);

function goTo(name) {
  for (const b of document.querySelectorAll('#hud [data-view]')) b.classList.toggle('on', b.dataset.view === name);
  if (name === 'augsa') {
    orbit.active = true;
    orbit.azimuth = 1.3; orbit.elevation = 0.72; orbit.zoom = 1;
    scene.fog.near = 400; scene.fog.far = 900;
    camera.near = 2;
  } else {
    const v = meta.views[name];
    let [x, y] = v.pos;
    if (!walkable(x, y) || editor.blocks(x, y, undefined, undefined, RADIUS)) [x, y] = nearestFree(x, y);
    resetLevel();
    Object.assign(player, { x, y, yaw: yawTo(v.look[0] - x, v.look[1] - y), pitch: -0.03 });
    leaveOrbit();
  }
  camera.updateProjectionMatrix();
  dirty = true;
}
function leaveOrbit() {
  orbit.active = false;
  scene.fog.near = 90; scene.fog.far = 330;
  camera.near = 0.15;
  camera.updateProjectionMatrix();
  for (const b of document.querySelectorAll('#hud [data-view="augsa"]')) b.classList.remove('on');
  dirty = true;
}
function nearestFree(x, y) {
  for (let r = 0.2; r < 15; r += 0.2)
    for (let a = 0; a < 6.28; a += 0.3) {
      const px = x + r * Math.cos(a), py = y + r * Math.sin(a);
      if (walkable(px, py) && !editor.blocks(px, py, undefined, undefined, RADIUS)) return [px, py];
    }
  return [x, y];
}
for (const b of document.querySelectorAll('#hud [data-view]'))
  b.addEventListener('click', () => { goTo(b.dataset.view); b.blur(); });

function placeCamera() {
  if (editor?.top) {                              // redaktora skats no augšas: augšā rietumi, pa labi ziemeļi
    const { x, y, d } = editor.view;
    if (camera.far !== 1500) { camera.far = 1500; camera.updateProjectionMatrix(); }
    camera.position.set(x, d, -y);
    camera.rotation.set(-Math.PI / 2, Math.PI / 2, 0);
  } else if (orbit.active) {
    const [tx, ty] = meta.overview.target;
    const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect);
    const distance = meta.overview.radius * 0.76 / half * orbit.zoom;
    const flat = Math.cos(orbit.elevation) * distance;
    camera.position.set(tx + Math.sin(orbit.azimuth) * flat, Math.sin(orbit.elevation) * distance, -ty + Math.cos(orbit.azimuth) * flat);
    camera.far = distance + 600;
    camera.updateProjectionMatrix();
    camera.lookAt(tx, 0, -ty);
  } else {
    if (camera.far !== 700) { camera.far = 700; camera.updateProjectionMatrix(); }
    camera.position.set(player.x, EYE + player.z, -player.y);
    camera.rotation.set(player.pitch, player.yaw, 0);
    updateLamp();
  }
}

function updateLamp() {
  if (!lamp) return;
  const inside = !editor?.top && (player.z < -0.3 || (meta.indoor || []).some((p) => inPolygon(player.x, player.y, p)));
  const target = inside ? 9 : 0;
  if (lamp.intensity !== target) { lamp.intensity = target; dirty = true; }
  lamp.position.set(player.x, EYE + player.z + 0.1, -player.y);
}

// ------------------------------------------------------------------ vadība
function look(dx, dy, speed) {
  if (orbit.active) {
    orbit.azimuth -= dx * speed;
    orbit.elevation = THREE.MathUtils.clamp(orbit.elevation + dy * speed, 0.25, 1.45);
  } else {
    player.yaw -= dx * speed;
    player.pitch = THREE.MathUtils.clamp(player.pitch - dy * speed, -1.35, 1.35);
  }
  dirty = true;
}

function setTouchMode(on) {
  if (touchMode === on) return;
  touchMode = on;
  document.body.classList.toggle('touch', on);
  showStick();
}
function showStick(x, y) {
  const el = $('stick');
  el.hidden = !(playing && touchMode) || !!editor?.top;
  if (x === undefined) {                       // miera stāvoklis kreisajā apakšējā stūrī
    el.style.left = 'calc(84px + env(safe-area-inset-left))';
    el.style.top = 'calc(100% - 92px - var(--panel, 0px) - env(safe-area-inset-bottom))';
    $('knob').style.transform = '';
  } else {
    el.style.left = x + 'px'; el.style.top = y + 'px';
  }
}

function lock() {
  if (touchMode || editor?.active || !canvas.requestPointerLock) return;
  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});        // piem., uzreiz pēc Esc
  } catch { /* skatīties var arī velkot */ }
}
function updateHint() {
  const hint = $('hint');
  hint.hidden = !playing || touchMode || !!editor?.active;
  hint.textContent = document.pointerLockElement === canvas
    ? (document.body.classList.contains('viewer') ? 'Esc – atbrīvot peli' : 'Esc – atbrīvot peli · E – koki un krūmi') : 'Klikšķis – skatīties ar peli (vai velc)';
}
document.addEventListener('pointerlockchange', () => { keys.clear(); updateHint(); });

$('start').addEventListener('click', (e) => {
  if (!ready) return;
  e.currentTarget.blur();
  playing = true;
  $('overlay').hidden = true;
  $('hud').hidden = false;
  showStick();
  lock();
  updateHint();
  dirty = true;
});

canvas.addEventListener('pointerdown', (e) => {
  if (!playing) return;
  e.preventDefault();
  if (editor.top) {                               // no augšas: vilkšanu un pieskārienus apstrādā redaktors
    if (e.pointerType === 'mouse') { setTouchMode(false); if (e.button !== 0) return; } else setTouchMode(true);
    updateHint();
    editor.pointerDown(e);
    return;
  }
  taps.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), moved: false });
  if (e.pointerType === 'mouse') {
    setTouchMode(false); updateHint();
    if (e.button !== 0) return;
    if (document.pointerLockElement !== canvas) lock();
  } else {
    setTouchMode(true); updateHint();
  }
  try { canvas.setPointerCapture(e.pointerId); } catch { /* rādītājs jau atlaists */ }
  const inStickZone = e.pointerType !== 'mouse' && e.clientX < innerWidth * 0.45 && e.clientY > innerHeight * 0.4;
  if (inStickZone && stick.id === null) {
    Object.assign(stick, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 });
    showStick(e.clientX, e.clientY);
  } else {
    looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }
});
canvas.addEventListener('pointermove', (e) => {
  const t = taps.get(e.pointerId);
  if (t && Math.hypot(e.clientX - t.x, e.clientY - t.y) > 9) t.moved = true;
  if (e.pointerId === stick.id) {
    let x = (e.clientX - stick.ox) / 50, y = (e.clientY - stick.oy) / 50;
    const n = Math.hypot(x, y);
    if (n > 1) { x /= n; y /= n; }
    stick.x = x; stick.y = y;
    $('knob').style.transform = `translate(${x * 36}px, ${y * 36}px)`;
    return;
  }
  const last = looks.get(e.pointerId);
  if (!last || document.pointerLockElement === canvas) return;
  // kā spēlēs: velkot pa labi, skatās pa labi
  look(e.clientX - last.x, e.clientY - last.y, e.pointerType === 'mouse' ? 0.0042 : 0.0055);
  last.x = e.clientX; last.y = e.clientY;
});
function release(e) {
  const t = taps.get(e.pointerId);
  taps.delete(e.pointerId);
  // īss pieskāriens bez vilkšanas redaktora režīmā = stādīt / atlasīt
  if (t && e.type === 'pointerup' && editor.active && !editor.top && !t.moved && performance.now() - t.t < 600) {
    editor.tap(t.x, t.y, e.pointerType);
  }
  looks.delete(e.pointerId);
  if (e.pointerId === stick.id) { stick.id = null; stick.x = stick.y = 0; showStick(); }
}
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, release);
document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) look(e.movementX, e.movementY, 0.0022);
});
canvas.addEventListener('wheel', (e) => {
  if (!orbit.active || editor.top) return;
  e.preventDefault();
  orbit.zoom = THREE.MathUtils.clamp(orbit.zoom * Math.exp(e.deltaY * 0.001), 0.35, 1.6);
  dirty = true;
}, { passive: false });

const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'];
addEventListener('keydown', (e) => {
  if (!playing || e.altKey) return;
  if (editor.key(e)) { e.preventDefault(); return; }
  if (e.ctrlKey || e.metaKey) return;
  if (MOVE_KEYS.includes(e.code)) { keys.add(e.code); e.preventDefault(); return; }
  const view = { Digit1: 'varti', Digit2: 'pagalms', Digit3: 'upe', Digit4: 'vartini', Digit5: 'augsa' }[e.code];
  if (view && !editor.active) goTo(view);
  if (e.code === 'KeyV' && !e.repeat) toggleGate();
});
addEventListener('keyup', (e) => keys.delete(e.code));
const stopAll = () => { keys.clear(); looks.clear(); taps.clear(); stick.id = null; stick.x = stick.y = 0; if (playing) showStick(); };
addEventListener('blur', stopAll);
document.addEventListener('visibilitychange', stopAll);
// iOS Safari: bez lapas ritināšanas un tālummaiņas spēles laikā
document.addEventListener('touchmove', (e) => { if (playing && !e.target.closest?.('.scrollable')) e.preventDefault(); }, { passive: false });
for (const type of ['gesturestart', 'gesturechange', 'dblclick', 'contextmenu'])
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });

// ------------------------------------------------------------------ cikls
const has = (...codes) => codes.some((c) => keys.has(c));
let previous = performance.now(), slowTime = 0, frames = 0, fps = 0;

function frame(now) {
  const elapsed = Math.max(0, (now - previous) / 1000);
  const dt = Math.min(0.2, elapsed);        // arī lēnā ierīcē iet normālā ātrumā
  previous = now;
  if (!ready) return;

  let forward = (has('KeyW', 'ArrowUp') ? 1 : 0) - (has('KeyS', 'ArrowDown') ? 1 : 0);
  let right = (has('KeyD', 'ArrowRight') ? 1 : 0) - (has('KeyA', 'ArrowLeft') ? 1 : 0);
  let speed = has('ShiftLeft', 'ShiftRight') ? RUN : WALK;
  const n = Math.hypot(forward, right);
  if (n > 1) { forward /= n; right /= n; }
  if (Math.hypot(stick.x, stick.y) > 0.08) { forward = -stick.y; right = stick.x; speed = TOUCH_SPEED; }

  let moving = playing && (forward || right);
  if (moving && editor.top) {                     // skatā no augšas taustiņi bīda karti
    const step = speed * dt * 220;
    editor.pan(-right * step, forward * step);
    moving = false;
  }
  if (moving) {
    if (orbit.active) { leaveOrbit(); }
    const s = Math.sin(player.yaw), c = Math.cos(player.yaw);
    move((-s * forward + c * right) * speed * dt, (c * forward + s * right) * speed * dt);
    dirty = true;
  }
  updateGates(dt);
  placeCamera();
  if (editor.updateDetail(camera.position)) dirty = true;

  if (!dirty) return;

  // ja ierīce netiek līdzi, samazina izšķirtspēju
  if (moving && elapsed < 0.5) {
    slowTime += elapsed; frames++;
    if (slowTime > 2) {
      fps = frames / slowTime;
      const next = fps < 28 ? Math.max(0.75, ratio - 0.25) : fps > 55 ? Math.min(maxRatio, ratio + 0.25) : ratio;
      if (next !== ratio) { ratio = next; resize(); }
      slowTime = frames = 0;
    }
  }
  draw();
  if (params.has('info')) {
    const r = renderer.info.render;
    $('info').hidden = false;
    $('info').textContent = `zīmēšanas izsaukumi ${r.calls}\ntrijstūri ${r.triangles}\nkadri/s ${fps ? fps.toFixed(0) : '–'}  izšķirtspēja ×${ratio}`;
  }
}

// atkļūdošanai un testiem
window.seta = {
  state: () => ({
    ready, playing, x: player.x, y: player.y, yaw: player.yaw, pitch: player.pitch, overview: orbit.active, level: player.level, z: player.z, inStair: player.inStair,
    doors: gates.map((g) => [g.label, +g.amount.toFixed(2), g.open]),
    gate: gates[0]?.amount ?? 0, wicket: gates[1]?.amount ?? 0,
    calls: renderer.info.render.calls, triangles: renderer.info.render.triangles,
  }),
  get editor() { return editor?.debug; },
  meta: () => meta,
  place: (x, y, yaw, pitch = 0, level = 0) => { Object.assign(player, { x, y, yaw, pitch, level, inStair: false, z: level < 0 ? -(stairs?.drop || 0) : 0 }); settleLevel(); leaveOrbit(); dirty = true; },
  toggle: () => toggleGate(),
  nearest: () => nearestGate().label,
  walk: (dx, dy) => { move(dx, dy); dirty = true; },
  free: (x, y) => canStand(x, y),
};

resize();
renderer.setAnimationLoop(frame);
load().catch((error) => fail('Neizdevās ielādēt. Pārbaudi savienojumu un pārlādē lapu.', error));
