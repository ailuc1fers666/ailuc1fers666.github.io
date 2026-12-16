// Koku un krūmu redaktors: stādīšana, noņemšana, atsaukšana, saglabāšana visiem, eksports / imports.
import * as THREE from 'three';
import { SPECIES, BY_KEY, PlantField, prototype, size, rotationOf } from './augi.js?v=3';

const DRAFT_KEY = 'seta-augi-v1';
const MAX_PLANTS = 1500;
const $ = (id) => document.getElementById(id);
const round = (v, k = 100) => Math.round(v * k) / k;

// ------------------------------------------------------------------ dati
function parseLayout(data) {
  if (!data || data.seta !== 'augi' || data.v !== 1) throw new Error('Tas nav sētas stādījumu fails.');
  if (data.augi === null) return null;
  if (!Array.isArray(data.augi) || data.augi.length > MAX_PLANTS) throw new Error('Failā ir nederīgs augu saraksts.');
  return data.augi.map((p) => {
    if (!Array.isArray(p) || p.length !== 5 || !Object.hasOwn(BY_KEY, p[0])) throw new Error('Failā ir nezināms augs.');
    const [key, x, y, sx, sz] = p;
    const ok = [x, y, sx, sz].every((v) => typeof v === 'number' && Number.isFinite(v)) &&
      Math.abs(x) <= 500 && Math.abs(y) <= 500 && sx >= 0.2 && sx <= 3 && sz >= 0.2 && sz <= 3;
    if (!ok) throw new Error('Failā ir nederīgas auga koordinātas.');
    return [key, x, y, sx, sz];
  });
}
const layoutOf = (augi) => ({ seta: 'augi', v: 1, augi });
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

async function getJSON(url, options = {}) {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), 10000);
  try {
    const response = await fetch(url, { cache: 'no-store', ...options, signal: abort.signal });
    let body = null;
    try { body = await response.json(); } catch { /* nav JSON */ }
    return { status: response.status, ok: response.ok, body };
  } finally {
    clearTimeout(timer);
  }
}

// ------------------------------------------------------------------ ģeometrija plānā
function segDistance(x, y, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t);
}
export function lineDistance(x, y, line) {
  let d = Infinity;
  for (let i = 0; i + 1 < line.length; i++) d = Math.min(d, segDistance(x, y, line[i], line[i + 1]));
  return d;
}
function inPolygon(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[i], [bx, by] = poly[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}
const edgeDistance = (x, y, poly) => lineDistance(x, y, [...poly, poly[0]]);
// upes krasta augstums (kā build_seta.py)
export function groundHeight(river, x, y) {
  const d = lineDistance(x, y, river);
  const t = Math.max(0, Math.min(1, (3.8 - d) / 2.4));
  return -1.1 * t * t * (3 - 2 * t);
}

// ------------------------------------------------------------------ redaktors
export async function initEditor(ctx) {
  const { meta, scene, camera, renderer, canvas } = ctx;
  const original = parseLayout(layoutOf(meta.plants));
  let siteDefault = null;                     // site/izkartojums.json
  let shared = null;                          // { rev, savedAt, augi } no servera; null = statisks hostings
  let serverMode = false;
  let canEdit = true;                         // skatītājam (loma "viewer") redaktora nav
  const signIn = () => location.assign('login');

  try {
    const r = await getJSON('izkartojums.json');
    if (r.ok) siteDefault = parseLayout(r.body);
  } catch (error) { console.warn('izkartojums.json netika nolasīts:', error.message); }

  const readShared = (body) => ({
    rev: body.rev, savedAt: body.savedAt, augi: body.layout ? parseLayout(body.layout) : null,
  });
  let loadProblem = '';
  try {
    const flag = await getJSON('serveris.json');
    if (flag.status === 401) signIn();
    serverMode = !!(flag.ok && flag.body && flag.body.api);
    canEdit = !serverMode || flag.body.role === 'host';
    if (serverMode) {
      const r = await getJSON('api/layout');
      if (!r.ok || !r.body) throw new Error(`serveris atbild ${r.status}`);
      shared = readShared(r.body);
    }
  } catch (error) {
    console.warn('Kopīgais izkārtojums netika ielādēts:', error.message);
    loadProblem = 'Neizdevās ielādēt kopīgo stādījumu no servera.';
  }

  const defaults = () => siteDefault ?? original;
  const base = () => shared?.augi ?? defaults();
  let plants = base();
  let draftRev = shared?.rev ?? null;         // kopīgā versija, uz kuras balstās nesaglabātās izmaiņas
  let storageOk = true;
  try {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
    if (draft && canEdit) {
      plants = parseLayout(layoutOf(draft.augi)) ?? plants;
      // melnraksts no laika bez servera (baseRev nav) skaitās no versijas 0, lai nepārrakstītu citu saglabāto klusējot
      if (serverMode) draftRev = Number.isInteger(draft.baseRev) ? draft.baseRev : 0;
      else draftRev = draft.baseRev ?? null;
    }
  } catch (error) { console.warn('Saglabātais melnraksts netika nolasīts:', error.message); }

  const history = [];                         // atsaukšanai
  let editing = false, top = false, species = null, selected = -1, pending = null, saving = false, saveError = '';
  const view = { x: 0, y: 0, d: 60 };         // skats no augšas
  const field = new PlantField(scene, (x, y) => groundHeight(meta.river, x, y), matchMedia('(pointer: coarse)').matches ? 24 : 45);
  const dirty = () => !same(plants, base());

  function persist() {
    if (!canEdit) return;                     // skatītājs neaiztiek šajā ierīcē glabāto melnrakstu
    const changed = dirty();
    if (!changed && shared) draftRev = shared.rev;
    try {
      if (changed) localStorage.setItem(DRAFT_KEY, JSON.stringify({ augi: plants, baseRev: draftRev }));
      else localStorage.removeItem(DRAFT_KEY);
      storageOk = true;
    } catch { storageOk = false; }
  }
  function apply() {                          // pēc katras izkārtojuma maiņas
    selected = -1;
    pending = null;
    field.set(plants, camera);
    renderer.shadowMap.needsUpdate = true;
    refresh();
    ctx.redraw();
  }
  function commit(next) {
    history.push(plants);
    if (history.length > 100) history.shift();
    plants = next;
    saveError = '';
    persist();
    apply();
  }
  function undo() {
    if (!history.length) return;
    plants = history.pop();
    saveError = '';
    persist();
    apply();
    toast('Atsaukts.');
  }

  // ---------------------------------------------------------------- noteikumi, kur drīkst stādīt
  function check(key, x, y, s = 1) {
    const block = BY_KEY[key].block * s;
    if (plants.length >= MAX_PLANTS) return { ok: false, text: 'Pārāk daudz augu.' };
    if (!inPolygon(x, y, meta.property) || edgeDistance(x, y, meta.property) < 0.2) return { ok: false, text: 'Ārpus īpašuma.' };
    if (lineDistance(x, y, meta.river) < 3.3) return { ok: false, text: 'Pārāk tuvu ūdenim.' };
    const wall = Math.min(1.0, Math.max(0.35, block * 0.7));
    if (meta.buildings.some((b) => inPolygon(x, y, b) || edgeDistance(x, y, b) < wall)) return { ok: false, text: 'Šeit ir ēka.' };
    for (const [dx, dy] of [[0, 0], [0.25, 0], [-0.25, 0], [0, 0.25], [0, -0.25]]) {
      if (ctx.solid(x + dx, y + dy)) return { ok: false, text: 'Šeit ir žogs, dzīvžogs vai cits šķērslis.' };
    }
    if (plants.some((p) => Math.hypot(p[1] - x, p[2] - y) < 0.4)) return { ok: false, text: 'Šeit jau aug cits augs.' };
    let warn = '';
    const reach = Math.max(block, 0.3);
    if (Math.hypot(x - meta.gate.center[0], y - meta.gate.center[1]) < 2 + reach) warn = 'aizšķērso vārtus';
    else if (Math.hypot(x - meta.wicket.center[0], y - meta.wicket.center[1]) < 0.9 + reach) warn = 'aizšķērso vārtiņus';
    else if (lineDistance(x, y, meta.drive) < 1.45 + reach || inPolygon(x, y, meta.yard)) warn = 'aizšķērso piebrauktuvi';
    return { ok: true, text: warn ? `Uzmanību: ${warn}.` : '' };
  }

  // ---------------------------------------------------------------- rādīšana: ēna-augs un atlase
  const marker = (opacity) => {
    const group = new THREE.Group();
    const material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.95, depthTest: false, fog: false, toneMapped: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.88, 1, 48).rotateX(-Math.PI / 2), ringMaterial);
    const dot = new THREE.Mesh(new THREE.CircleGeometry(0.14, 20).rotateX(-Math.PI / 2), ringMaterial);
    ring.renderOrder = dot.renderOrder = 10;
    group.add(mesh, ring, dot);
    group.visible = false;
    scene.add(group);
    return {
      group,
      show([key, x, y, sx, sz], tint, glow) {
        mesh.geometry = prototype(key);
        mesh.scale.set(sx * 1.02, sz * 1.02, sx * 1.02);
        mesh.rotation.y = rotationOf(x, y);
        material.color.set(tint);
        material.emissive.set(glow);
        ringMaterial.color.set(glow).multiplyScalar(2.5);
        const radius = Math.max(0.55, size(key).r * sx);
        ring.scale.set(radius, 1, radius);
        group.position.set(x, groundHeight(meta.river, x, y) + 0.08, -y);
        group.visible = true;
      },
      hide() { group.visible = false; },
    };
  };
  const ghost = marker(0.7), highlight = marker(0.75);

  function showMarkers() {
    if (editing && pending) {
      const bad = !pending.check.ok, warn = pending.check.text && !bad;
      ghost.show(pending.plant, bad ? 0xff5a4a : 0xffffff, bad ? 0x771100 : warn ? 0x665500 : 0x2a5a10);
    } else ghost.hide();
    if (editing && selected >= 0) highlight.show(plants[selected], 0xffffff, 0x775500);
    else highlight.hide();
    ctx.redraw();
  }

  // ---------------------------------------------------------------- trāpījumi
  const raycaster = new THREE.Raycaster();
  function rayAt(clientX, clientY) {
    ctx.placeCamera();
    camera.updateMatrixWorld();
    const rect = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(
      (clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1), camera);
    const o = raycaster.ray.origin, d = raycaster.ray.direction;
    return { o: [o.x, -o.z, o.y], d: [d.x, -d.z, d.y] };       // plāna koordinātas + augstums
  }
  // zemes punkts zem pirksta; ja stars vispirms atduras ēkā, atgriež sienas punktu
  function groundHit({ o, d }) {
    if (d[2] > -0.02) return null;
    const end = -o[2] / d[2];
    const limit = top ? end + 3 : Math.min(end + 3, 90);
    for (let t = Math.max(0, (4 - o[2]) / d[2]); t < limit; t += 0.2) {
      const x = o[0] + d[0] * t, y = o[1] + d[1] * t, z = o[2] + d[2] * t;
      if (z < 3.5 && meta.buildings.some((b) => inPolygon(x, y, b))) return [x, y];
      if (z <= 0 && z <= groundHeight(meta.river, x, y)) return [x, y];
    }
    return null;
  }
  // pirksta izmērs metros attālumā t
  const fingerAt = (t) => t * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 2 * 22 / canvas.clientHeight;

  // wide = atlasīšanas režīms (trāpa visā vainagā); citādi tikai ap stumbru, lai zem vainaga var stādīt
  function pickPlant(ray, wide) {
    const { o, d } = ray;
    let best = -1, bestScore = Infinity;
    const flat = d[0] * d[0] + d[1] * d[1];
    plants.forEach(([key, x, y, sx, sz], i) => {
      const s = size(key), block = BY_KEY[key].block * sx;
      const hit = (radius, z0, z1) => {
        let t0 = 0, t1 = Infinity;
        if (flat > 1e-8) {
          const near = ((x - o[0]) * d[0] + (y - o[1]) * d[1]) / flat;
          const miss = Math.hypot(o[0] + d[0] * near - x, o[1] + d[1] * near - y);
          if (miss > radius) return;
          const half = Math.sqrt((radius * radius - miss * miss) / flat);
          t0 = near - half; t1 = near + half;
        } else if (Math.hypot(o[0] - x, o[1] - y) > radius) return;
        if (Math.abs(d[2]) > 1e-8) {
          const a = (z0 - o[2]) / d[2], b = (z1 - o[2]) / d[2];
          t0 = Math.max(t0, Math.min(a, b)); t1 = Math.min(t1, Math.max(a, b));
        } else if (o[2] < z0 || o[2] > z1) return;
        // t0 = 0 nozīmē, ka kamera ir vainaga iekšā: tādu netver
        if (t0 > t1 || t0 <= 0.01) return;
        const finger = fingerAt(t0);
        if (top) {                            // no augšas: tuvākais stumbram attiecībā pret izmēru
          const tm = (Math.min(s.h * sz, 1.5) - o[2]) / d[2], th = (s.h * sz * 0.6 - o[2]) / d[2];
          const off = Math.min(...[tm, th].map((t) => Math.hypot(o[0] + d[0] * t - x, o[1] + d[1] * t - y)));
          const score = off / Math.max(radius, finger);
          if (score < bestScore) { best = i; bestScore = score; }
        } else if (t0 < bestScore) { best = i; bestScore = t0; }
      };
      const t = Math.hypot(x - o[0], y - o[1], o[2]);
      const finger = fingerAt(t);
      if (wide) {
        hit(Math.max(block, finger, 0.3), 0, Math.min(s.h * sz, 2.2));
        hit(Math.max(s.r * sx * 0.85, finger), s.low * sz, s.h * sz);
      } else {
        hit(Math.max(Math.min(block, 1.2) * 0.8, finger * 0.8, 0.3), 0, Math.min(s.h * sz, 2));
      }
    });
    return best;
  }

  // ---------------------------------------------------------------- darbības
  function candidate(x, y) {
    const s = round(0.93 + Math.random() * 0.14, 1000);
    return { plant: [species, round(x), round(y), s, s], check: check(species, round(x), round(y), s) };
  }
  function place(c) {
    const now = check(c.plant[0], c.plant[1], c.plant[2], c.plant[3]);
    if (!now.ok) { pending = { plant: c.plant, check: now }; showMarkers(); refresh(); return false; }
    commit([...plants, c.plant]);
    toast(`Iestādīts: ${BY_KEY[c.plant[0]].name}. ${now.text}`, now.text ? 'warn' : '');
    return true;
  }
  function remove() {
    if (selected < 0) return;
    const name = BY_KEY[plants[selected][0]].name;
    commit(plants.filter((_, i) => i !== selected));
    toast(`Noņemts: ${name}.`);
  }
  function tap(clientX, clientY, pointerType) {
    if (!editing) return;
    const ray = rayAt(clientX, clientY);
    const ground = groundHit(ray);
    const mouse = pointerType === 'mouse';
    if (species && pending && !mouse && ground) {         // pieskāriens ēnai = apstiprināt
      const near = Math.max(0.35, fingerAt(Math.hypot(ground[0] - ray.o[0], ground[1] - ray.o[1], ray.o[2])));
      if (Math.hypot(ground[0] - pending.plant[1], ground[1] - pending.plant[2]) < near) { place(pending); return; }
    }
    const found = pickPlant(ray, !species);
    const had = selected;
    selected = -1;
    pending = null;
    if (found >= 0) selected = found;
    else if (species && ground) {
      const c = candidate(...ground);
      if (!mouse) pending = c;
      else if (had < 0) { place(c); return; }
    } else if (species) toast('Pieskaries zemei.');
    showMarkers();
    refresh();
  }
  function hover(clientX, clientY) {
    if (!editing || !species || selected >= 0) return;
    const ray = rayAt(clientX, clientY);
    const ground = pickPlant(ray, false) >= 0 ? null : groundHit(ray);
    pending = ground ? candidate(...ground) : null;
    if (pending) pending.hover = true;
    showMarkers();
    refresh();
  }

  // ---------------------------------------------------------------- saglabāšana visiem
  async function save() {
    if (!serverMode || saving) return;
    if (!shared) { await refreshShared(); if (!shared) { saveError = 'Serveris nav sasniedzams.'; refresh(); return; } }
    saving = true;
    saveError = '';
    refresh();
    const sent = plants;
    try {
      const r = await getJSON('api/layout', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseRev: draftRev, layout: layoutOf(sent) }),
      });
      if (r.ok && r.body) {
        shared = { rev: r.body.rev, savedAt: r.body.savedAt, augi: sent };
        draftRev = shared.rev;
        persist();
        toast('Saglabāts visiem.');
      } else if (r.status === 409 && r.body) {
        conflict(readShared(r.body));
      } else if (r.status === 401) {
        saveError = 'Sesija beigusies.';
        dialog('Sesija beigusies', 'Izmaiņas ir saglabātas šajā ierīcē. Piesakies no jauna un spied “Saglabāt visiem”.',
          [['Pieslēgties', signIn], ['Vēlāk', () => {}]]);
      } else {
        saveError = r.body?.error || `Serveris atbild ar kļūdu ${r.status}.`;
        toast(`Neizdevās saglabāt. ${saveError}`, 'bad');
      }
    } catch (error) {
      saveError = 'Nav savienojuma ar serveri.';
      toast(`Neizdevās saglabāt. ${saveError} Izmaiņas paliek šajā ierīcē.`, 'bad');
    }
    saving = false;
    refresh();
  }
  const when = (iso) => (iso ? new Date(iso).toLocaleString('lv-LV', { dateStyle: 'short', timeStyle: 'short' }) : '');
  function conflict(theirs) {
    saveError = 'Cita ierīce saglabāja pirmā.';
    dialog('Divas atšķirīgas versijas',
      `Kamēr tu mainīji, no citas ierīces tika saglabāta jauna versija (${when(theirs.savedAt)}). Nekas nav pārrakstīts.`, [
        ['Ielādēt jaunāko', () => {
          history.push(plants);
          shared = theirs;
          plants = base();
          draftRev = theirs.rev;
          saveError = '';
          persist();
          apply();
          toast('Ielādēta jaunākā versija. “Atsaukt” atgriež tavējo.');
        }],
        ['Saglabāt manējo pāri', () => {      // viņu versija paliek vēsturē
          shared = theirs;
          draftRev = theirs.rev;
          saveError = '';
          save();
        }],
        ['Atcelt', () => {}],
      ]);
  }
  // cita ierīce varēja saglabāt, kamēr cilne bija fonā
  async function refreshShared() {
    if (!serverMode || saving) return;
    try {
      const r = await getJSON('api/layout');
      if (r.status === 401) signIn();            // melnraksts paliek šajā ierīcē
      if (!r.ok || !r.body) return;
      const next = readShared(r.body);
      if (shared && next.rev === shared.rev) return;
      const changed = dirty() && shared;
      const first = !shared;
      if (changed) { toast('Cita ierīce saglabāja jaunu versiju.', 'warn'); return; }
      const hadDraft = first && !same(plants, base());
      shared = next;
      if (!hadDraft) { plants = base(); draftRev = next.rev; history.length = 0; }
      persist();
      apply();
      if (!first) toast('Ielādēts jaunākais stādījums.');
    } catch { /* nākamreiz */ }
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshShared(); });

  // ---------------------------------------------------------------- izvēlne
  function dialog(title, text, buttons, list) {
    $('dialog-title').textContent = title;
    $('dialog-text').textContent = text;
    const body = $('dialog-list');
    body.replaceChildren(...(list || []));
    $('dialog-buttons').replaceChildren(...buttons.map(([label, action]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => { $('dialog').hidden = true; action(); });
      return b;
    }));
    $('dialog').hidden = false;
  }
  function exportFile() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(layoutOf(plants))], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'izkartojums.json';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  async function importFile(file) {
    try {
      if (file.size > 300000) throw new Error('Fails ir pārāk liels.');
      let data;
      try { data = JSON.parse(await file.text()); } catch { throw new Error('Tas nav JSON fails.'); }
      commit(parseLayout(data) ?? original);
      toast(`Ielādēts no faila: ${plants.length} augi.${serverMode ? ' Spied “Saglabāt visiem”, lai redz arī citi.' : ''}`);
    } catch (error) {
      toast(error.message, 'bad');
    }
  }
  $('file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (file) importFile(file);
  });
  async function showHistory() {
    try {
      const r = await getJSON('api/history');
      if (!r.ok) throw new Error();
      const items = r.body.versions.map((v) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = `Versija ${v.rev} · ${when(v.savedAt)} · ${v.count} augi`;
        b.dataset.rev = v.rev;
        b.addEventListener('click', async () => {
          $('dialog').hidden = true;
          try {
            const one = await getJSON(`api/history/${v.rev}`);
            if (!one.ok) throw new Error();
            commit(readShared(one.body).augi ?? original);
            toast(`Parādīta versija ${v.rev}. Spied “Saglabāt visiem”, lai to atjaunotu visiem.`);
          } catch { toast('Neizdevās ielādēt versiju.', 'bad'); }
        });
        return b;
      });
      dialog('Saglabāto versiju vēsture', items.length ? 'Izvēlies versiju, ko apskatīt.' : 'Vēl nekas nav saglabāts.',
        [['Aizvērt', () => {}]], items);
    } catch { toast('Vēsture nav pieejama (nav savienojuma ar serveri).', 'bad'); }
  }
  function menu() {
    const item = (label, action) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => { $('dialog').hidden = true; action(); });
      return b;
    };
    const items = [
      item('Eksportēt failā', exportFile),
      item('Importēt no faila', () => $('file').click()),
      item('Atjaunot sākotnējo', () => dialog('Atjaunot sākotnējo?',
        'Visi iestādītie augi pazudīs un noņemtie atgriezīsies. To var atsaukt.',
        [['Atjaunot', () => {
          commit(defaults());
          toast(serverMode ? 'Atjaunots sākotnējais. Spied “Saglabāt visiem”, lai tā redz visi.' : 'Atjaunots sākotnējais.');
        }], ['Atcelt', () => {}]])),
    ];
    if (serverMode) {
      items.push(item('Saglabāto versiju vēsture', showHistory));
      items.push(item('Atmest manas nesaglabātās izmaiņas', () => {
        commit(base());
        toast('Rādīts kopīgais stādījums.');
      }));
      items.push(item('Iziet no konta', () => $('logout').requestSubmit()));
    }
    dialog('Stādījumi', serverMode
      ? '“Saglabāt visiem” saglabā mājas serverī, un to redz katrs, kas atver lapu.'
      : 'Šai lapai nav servera: izmaiņas saglabājas tikai šajā pārlūkā. Dalīties var ar failu.', [['Aizvērt', () => {}]], items);
  }

  // ---------------------------------------------------------------- saskarne
  let toastTimer = 0;
  function toast(text, kind = '') {
    const el = $('toast');
    el.textContent = text.trim();
    el.className = kind;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, kind ? 5000 : 3200);
  }
  function refresh() {
    const changed = dirty();
    $('undo').disabled = !history.length;
    $('save').hidden = !serverMode;
    $('save').disabled = saving || !changed;
    $('save').textContent = saving ? 'Saglabā…' : 'Saglabāt visiem';
    $('save').classList.toggle('on', changed && !saving);
    let state;
    if (!serverMode) state = storageOk ? 'Saglabājas tikai šajā ierīcē' : '⚠ Pārlūks neļauj saglabāt';
    else if (saveError) state = `⚠ Nav saglabāts: ${saveError}`;
    else if (changed) state = shared && draftRev !== shared.rev ? '● Nesaglabāts · ir jaunāka kopīgā versija' : '● Nesaglabātas izmaiņas';
    else state = shared ? '✓ Visiem redzams šis stādījums' : '⚠ Serveris nav sasniedzams';
    $('savestate').textContent = state;
    $('unsaved').hidden = !(canEdit && serverMode && changed && !editing);

    $('viewmode').textContent = top ? 'Pastaigā' : 'No augšas';
    const planting = pending && !pending.hover;
    $('place').hidden = !planting || !pending.check.ok;
    $('cancel').hidden = !planting && selected < 0;
    $('delete').hidden = selected < 0;
    let message;
    if (selected >= 0) message = `Atlasīts: ${BY_KEY[plants[selected][0]].name}`;
    else if (pending) message = pending.check.ok ? (pending.check.text || `${BY_KEY[species].name}: te var stādīt`) : pending.check.text;
    else if (species) message = `${BY_KEY[species].name}: pieskaries zemei`;
    else message = 'Pieskaries augam, lai to noņemtu, vai izvēlies, ko stādīt';
    $('editmsg').textContent = message;
    $('editmsg').className = pending && !pending.check.ok ? 'bad' : pending?.check.text ? 'warn' : '';
    for (const b of $('species').children) b.classList.toggle('on', (b.dataset.key || null) === species);
    ctx.panelChanged();
  }
  function choose(key) {
    species = key || null;
    selected = -1;
    pending = null;
    showMarkers();
    refresh();
  }
  function setTop(on) {
    top = on;
    if (on) {
      const c = ctx.focus();
      view.x = c.x; view.y = c.y;
      const half = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      view.d = THREE.MathUtils.clamp(15 / (half * camera.aspect), 36, 90);
    }
    pending = null;
    ctx.viewChanged();
    showMarkers();
    refresh();
  }
  function enter() {
    if (editing || !canEdit) return;
    editing = true;
    document.body.classList.add('editing');
    $('hud').hidden = true;
    $('editbar').hidden = false;
    $('editpanel').hidden = false;
    species = null;
    setTop(true);
    refreshShared();
  }
  function leave() {
    editing = top = false;
    species = null; selected = -1; pending = null;
    document.body.classList.remove('editing');
    $('hud').hidden = false;
    $('editbar').hidden = true;
    $('editpanel').hidden = true;
    ctx.viewChanged();
    showMarkers();
    refresh();
  }

  // saraksts ar priekšskatījumiem
  const cards = [];
  const card = (key, label, image, note) => {
    const b = document.createElement('button');
    b.type = 'button';
    if (key) b.dataset.key = key;
    const picture = document.createElement(image ? 'img' : 'i');
    if (image) { picture.src = image; picture.alt = ''; picture.draggable = false; } else picture.textContent = '✋';
    const name = document.createElement('span');
    name.textContent = label;
    b.append(picture, name);
    if (note) { const small = document.createElement('small'); small.textContent = note; b.append(small); }
    b.addEventListener('click', () => choose(key));
    return b;
  };
  cards.push(card(null, 'Atlasīt / noņemt'));
  for (const s of SPECIES.filter((s) => !s.existing)) {
    const metres = size(s.key).h;
    cards.push(card(s.key, s.name, ctx.thumbnail(prototype(s.key), 144, 144), `≈ ${metres < 3 ? metres.toFixed(1).replace('.', ',') : Math.round(metres)} m`));
  }
  $('species').replaceChildren(...cards);
  $('species').addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) $('species').scrollTop += e.deltaY;
  }, { passive: true });

  const on = (id, action) => $(id).addEventListener('click', (e) => { e.currentTarget.blur(); action(); });
  on('edit', enter);
  on('unsaved', enter);
  on('done', leave);
  on('undo', undo);
  on('save', save);
  on('more', menu);
  on('viewmode', () => setTop(!top));
  on('place', () => { if (pending) place(pending); });
  on('cancel', () => { selected = -1; pending = null; showMarkers(); refresh(); });
  on('delete', remove);

  // ---------------------------------------------------------------- skats no augšas: vilkšana, tuvināšana
  const pointers = new Map();
  let gesture = false;
  const clampView = () => {
    const [cx, cy] = meta.overview.target, r = meta.overview.radius;
    view.x = THREE.MathUtils.clamp(view.x, cx - r, cx + r);
    view.y = THREE.MathUtils.clamp(view.y, cy - r * 0.8, cy + r * 0.8);
    view.d = THREE.MathUtils.clamp(view.d, 10, 220);
  };
  const metresPerPixel = () => 2 * view.d * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) / canvas.clientHeight;
  function pan(dx, dy) {                       // ekrāna pikseļos; augšā ir rietumi, pa labi ziemeļi
    const k = metresPerPixel();
    view.x -= dy * k;
    view.y -= dx * k;
    clampView();
    ctx.redraw();
  }
  function zoom(factor, clientX, clientY) {
    const before = groundHit(rayAt(clientX, clientY));
    view.d *= factor;
    clampView();
    const after = groundHit(rayAt(clientX, clientY));
    if (before && after) { view.x += before[0] - after[0]; view.y += before[1] - after[1]; clampView(); }
    ctx.redraw();
  }
  function pointerDown(e) {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* jau atlaists */ }
    if (!pointers.size) gesture = false;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY });
    if (pointers.size > 1) gesture = true;
  }
  canvas.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) {
      if (editing && e.pointerType === 'mouse' && !document.pointerLockElement && !e.buttons) hover(e.clientX, e.clientY);
      return;
    }
    if (!top) return;
    const others = [...pointers].filter(([id]) => id !== e.pointerId).map(([, v]) => v);
    if (others.length) {
      const o = others[0];
      const before = Math.hypot(p.x - o.x, p.y - o.y), after = Math.hypot(e.clientX - o.x, e.clientY - o.y);
      pan((e.clientX - p.x) / 2, (e.clientY - p.y) / 2);
      if (before > 10 && after > 10) zoom(before / after, (e.clientX + o.x) / 2, (e.clientY + o.y) / 2);
    } else {
      if (!gesture && Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 9) gesture = true;
      if (gesture) pan(e.clientX - p.x, e.clientY - p.y);
    }
    p.x = e.clientX; p.y = e.clientY;
  });
  const lift = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    if (e.type === 'pointerup' && !gesture && top) tap(e.clientX, e.clientY, e.pointerType);
  };
  for (const type of ['pointerup', 'pointercancel']) canvas.addEventListener(type, lift);
  canvas.addEventListener('lostpointercapture', (e) => pointers.delete(e.pointerId));
  canvas.addEventListener('wheel', (e) => {
    if (!top) return;
    e.preventDefault();
    zoom(Math.exp(e.deltaY * 0.001), e.clientX, e.clientY);
  }, { passive: false });
  canvas.addEventListener('pointerleave', () => {
    if (pending?.hover) { pending = null; showMarkers(); refresh(); }
  });

  persist();
  field.set(plants, camera);
  refresh();
  $('edit').hidden = !canEdit;
  $('logout').hidden = !serverMode;
  document.body.classList.toggle('viewer', !canEdit);
  if (loadProblem) toast(loadProblem, 'bad');

  return {
    get active() { return editing; },
    get top() { return top; },
    view,
    tap,
    pointerDown,
    pan,
    key(e) {
      if (!editing) {
        if (e.code !== 'KeyE' || !canEdit || e.ctrlKey || e.metaKey || e.repeat) return false;
        enter();
        return true;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') undo();
      else if (e.code === 'Delete' || e.code === 'Backspace') remove();
      else if (e.code === 'Escape') { if (!$('dialog').hidden) $('dialog').hidden = true; else choose(selected >= 0 || pending ? species : null); }
      else return false;
      return true;
    },
    leaveTop() { if (top) setTop(false); },
    // augu sadursmes: no auga iekšpuses vienmēr drīkst iet prom
    blocks(x, y, fromX, fromY, radius) {
      for (const [key, px, py, sx] of plants) {
        const reach = BY_KEY[key].block * sx + radius;
        if (Math.abs(x - px) > reach || Math.abs(y - py) > reach) continue;
        const d = Math.hypot(x - px, y - py);
        if (d < reach && (fromX === undefined || d <= Math.hypot(fromX - px, fromY - py))) return true;
      }
      return false;
    },
    updateDetail(eye) { return field.update(eye); },
    // testiem
    debug: {
      plants: () => plants.map((p) => [...p]),
      info: () => ({ editing, top, species, selected, pending: pending && { ...pending }, dirty: dirty(), serverMode,
        rev: shared?.rev ?? null, draftRev, undo: history.length, canEdit }),
      screenOf(x, y, z = 0) {
        ctx.placeCamera();
        camera.updateMatrixWorld();
        const v = new THREE.Vector3(x, z, -y).project(camera), rect = canvas.getBoundingClientRect();
        return { x: rect.left + (v.x + 1) / 2 * rect.width, y: rect.top + (1 - v.y) / 2 * rect.height, ahead: v.z < 1 };
      },
      check,
      focus(x, y, d) { view.x = x; view.y = y; view.d = d; ctx.redraw(); },
      prototype,
      size,
      thumbnail: (key, w, h, fit) => ctx.thumbnail(prototype(key), w, h, fit),
    },
  };
}
