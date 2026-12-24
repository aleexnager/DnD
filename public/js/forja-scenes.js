/* La forja de mapas: escenarios.

   Al abrir la forja se elige dónde pasa la escena (una casa, una taberna,
   una mazmorra, una cueva, un castillo, un barco, el mar, la costa, una
   pradera con un río, un bosque, un pantano) y sale un plano de partida
   con su estilo, sus materiales, sus objetos y lo que se mueve: el agua, la
   marea, el fuego, la niebla. Todo se puede retocar después; cada escenario
   también puede empezar vacío, solo con su estilo y su terreno.

   Sin nada del navegador: lo usan el editor y las pruebas. */

import * as F from "./forja-core.js";
import { SCENE_ATMOS } from "./atmos-core.js";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/* ---------- Ayudas ---------- */
function base(preset, scene, cols, rows, terrain = false) {
  const d = F.newDesign({ cols, rows, preset, scene });
  if (terrain) d.layers.unshift({ id: F.uidF(), name: "Terreno", visible: true, locked: false, opacity: 1, items: [] });
  return d;
}
const layer = (d, name) => d.layers.find(l => l.name === name);
/* Las copas, lo último: tapan la maleza y las piedras de debajo */
const canopy = it => +["tree", "palm", "deadTree"].includes(it.kind);
const put = (d, name, items) => { layer(d, name).items.push(...items.map(F.normalizeItem).filter(Boolean).sort((a, b) => canopy(a) - canopy(b))); };
const segDist = (px, py, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / L, 0, 1) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
};
const lineDist = (x, y, pts) => { let d = Infinity; for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(x, y, pts[i - 1], pts[i])); return d; };

/* Naturaleza esparcida: n objetos donde ok(x, y) lo permita y sin pisarse */
function scatter(R, d, kinds, n, ok, { scale = [1, 1], gap = 1.2, taken = [] } = {}) {
  const out = [];
  for (let tries = 0; out.length < n && tries < n * 40; tries++) {
    const x = 0.6 + R() * (d.cols - 1.2), y = 0.6 + R() * (d.rows - 1.2);
    const s = scale[0] + R() * (scale[1] - scale[0]);
    if (!ok(x, y, s)) continue;
    if ([...taken, ...out].some(o => Math.hypot(o.x - x, o.y - y) < gap * Math.max(s, o.scale || 1) * 0.75)) continue;
    out.push({ type: "prop", kind: kinds[Math.floor(R() * kinds.length)], x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, rot: Math.floor(R() * 360), scale: Math.round(s * 100) / 100 });
  }
  taken.push(...out);
  return out;
}

/* Un río o un camino que cruza el plano dando curvas */
function meander(R, from, to, wiggle, steps = 7) {
  const pts = [];
  const nx = -(to[1] - from[1]), ny = to[0] - from[0], L = Math.hypot(nx, ny) || 1;
  const ph = R() * 6;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, off = i === 0 || i === steps ? 0 : Math.sin(t * Math.PI * 2 + ph) * wiggle + (R() - 0.5) * wiggle * 0.6;
    pts.push([Math.round((from[0] + (to[0] - from[0]) * t + nx / L * off) * 100) / 100, Math.round((from[1] + (to[1] - from[1]) * t + ny / L * off) * 100) / 100]);
  }
  return pts;
}

/* ---------- Edificios: una planta partida en estancias ----------
   El suelo es un rectángulo (las paredes de fuera salen solas) y se parte
   en estancias con tabiques (muros sueltos), cada uno con una puerta. */
function partition(R, rect, min) {
  const leaves = [], walls = [];
  const go = (r, depth) => {
    const canV = r.w >= min * 2, canH = r.h >= min * 2;
    if (depth > 5 || (!canV && !canH) || (depth > 1 && r.w * r.h < min * min * 3 && R() < 0.5)) { leaves.push(r); return; }
    const vertical = canV && (!canH || r.w > r.h * 1.2 || (r.w * 1.2 >= r.h && R() < 0.5));
    if (vertical) {
      const at = r.x + min + Math.floor(R() * (r.w - min * 2 + 1));
      walls.push({ x1: at, y1: r.y, x2: at, y2: r.y + r.h, v: true });
      go({ x: r.x, y: r.y, w: at - r.x, h: r.h }, depth + 1); go({ x: at, y: r.y, w: r.x + r.w - at, h: r.h }, depth + 1);
    } else {
      const at = r.y + min + Math.floor(R() * (r.h - min * 2 + 1));
      walls.push({ x1: r.x, y1: at, x2: r.x + r.w, y2: at, v: false });
      go({ x: r.x, y: r.y, w: r.w, h: at - r.y }, depth + 1); go({ x: r.x, y: at, w: r.w, h: r.y + r.h - at }, depth + 1);
    }
  };
  go(rect, 0);
  /* Una puerta por tabique, lejos de donde otro tabique lo toca */
  const ends = walls.flatMap(w => [[w.x1, w.y1], [w.x2, w.y2]]);
  const doors = walls.map(w => {
    const len = w.v ? w.y2 - w.y1 : w.x2 - w.x1, cand = [];
    for (let k = 0; k < len; k++) {
      const a = w.v ? [w.x1, w.y1 + k] : [w.x1 + k, w.y1], b = w.v ? [w.x1, w.y1 + k + 1] : [w.x1 + k + 1, w.y1];
      if (!ends.some(e => (e[0] === a[0] && e[1] === a[1]) || (e[0] === b[0] && e[1] === b[1]))) cand.push([a, b]);
    }
    const pick = cand.length ? cand[Math.floor(R() * cand.length)] : (w.v ? [[w.x1, w.y1 + 1], [w.x1, w.y1 + 2]] : [[w.x1 + 1, w.y1], [w.x1 + 2, w.y1]]);
    return { x1: pick[0][0], y1: pick[0][1], x2: pick[1][0], y2: pick[1][1] };
  });
  return { leaves, walls, doors };
}

function building(R, d, { rect, min, kind, hall = 0 }) {
  let { leaves, walls, doors } = { leaves: [], walls: [], doors: [] };
  if (hall) {
    /* Una sala grande a un lado (la sala común de una taberna) y el resto en
       estancias; dos puertas entre las dos partes */
    const hw = Math.max(min, Math.round(rect.w * hall)), at = rect.x + hw;
    const rest = partition(R, { x: at, y: rect.y, w: rect.w - hw, h: rect.h }, min);
    leaves = [{ x: rect.x, y: rect.y, w: hw, h: rect.h }, ...rest.leaves];
    const ends = new Set(rest.walls.flatMap(w => [[w.x1, w.y1], [w.x2, w.y2]]).map(p => p.join(",")));
    const free = [];
    for (let y = rect.y + 1; y < rect.y + rect.h - 1; y++) if (!ends.has(at + "," + y) && !ends.has(at + "," + (y + 1))) free.push(y);
    const pick = [free[Math.floor(free.length * 0.25)], free[Math.floor(free.length * 0.75)]].filter((v, i, a) => v !== undefined && a.indexOf(v) === i);
    walls = [{ x1: at, y1: rect.y, x2: at, y2: rect.y + rect.h, v: true }, ...rest.walls];
    doors = [...pick.map(y => ({ x1: at, y1: y, x2: at, y2: y + 1 })), ...rest.doors];
  } else ({ leaves, walls, doors } = partition(R, rect, min));
  /* Puerta de la calle, abajo; ventanas en las paredes de fuera */
  const junction = new Set(walls.flatMap(w => [[w.x1, w.y1], [w.x2, w.y2]]).map(p => p.join(",")));
  const bottom = rect.y + rect.h;
  let fx = hall ? rect.x + Math.floor(rect.w * hall / 2) : rect.x + Math.floor(rect.w / 2);
  for (let k = 0; k < rect.w && (junction.has(fx + "," + bottom) || junction.has(fx + 1 + "," + bottom)); k++) fx = rect.x + 1 + ((fx - rect.x) % (rect.w - 2));
  const front = { x1: fx, y1: bottom, x2: fx + (kind === "castle" ? 2 : 1), y2: bottom };
  const windows = [];
  if (kind !== "castle") {
    const spots = [];
    for (let x = rect.x + 1; x < rect.x + rect.w - 1; x++) { spots.push([x, rect.y, x + 1, rect.y]); if (Math.abs(x - fx) > 1) spots.push([x, bottom, x + 1, bottom]); }
    for (let y = rect.y + 1; y < rect.y + rect.h - 1; y++) { spots.push([rect.x, y, rect.x, y + 1]); spots.push([rect.x + rect.w, y, rect.x + rect.w, y + 1]); }
    const free = spots.filter(([x1, y1, x2, y2]) => !junction.has(x1 + "," + y1) && !junction.has(x2 + "," + y2));
    for (let i = 0; i < Math.min(free.length, 3 + Math.floor(R() * 4)); i++) {
      const [x1, y1, x2, y2] = free.splice(Math.floor(R() * free.length), 1)[0];
      windows.push({ type: "door", kind: "window", x1, y1, x2, y2 });
    }
  }
  put(d, "Suelo y paredes", [
    { type: "floor", shape: "rect", x: rect.x, y: rect.y, w: rect.w, h: rect.h },
    ...walls.map(w => ({ type: "wall", kind: "wall", points: [[w.x1, w.y1], [w.x2, w.y2]] })),
    ...doors.map(dr => ({ type: "door", kind: R() < 0.2 ? "open" : "door", ...dr })),
    { type: "door", kind: kind === "castle" ? "portcullis" : "door", ...front },
    ...windows
  ]);
  return { rooms: hall ? [leaves[0], ...leaves.slice(1).sort((a, b) => b.w * b.h - a.w * a.h)] : leaves.sort((a, b) => b.w * b.h - a.w * a.h), doors: [...doors, front], front };
}

/* ---------- Los escenarios ---------- */
function house(o, tavern = false) {
  const R = F.rng(o.seed);
  const d = base("casa", tavern ? "taberna" : "casa", o.cols, o.rows, true);
  if (!o.content) return d;
  const bw = clamp(o.cols - 6, 9, tavern ? 24 : 20), bh = clamp(o.rows - 6, 7, 14);
  const rect = { x: Math.round((o.cols - bw) / 2), y: Math.max(1, Math.round((o.rows - bh) / 2) - 1), w: bw, h: bh };
  const { rooms, doors, front } = building(R, d, { rect, min: 3, hall: tavern ? 0.58 : 0 });
  const take = F.furnisher(R, d, doors);
  const props = [], lights = [];
  const lamp = (p, radius, color = "#ffb15a") => { if (p) lights.push({ type: "light", x: p.x, y: p.y, radius, color, anim: "fire" }); };
  /* Una mesa con sus asientos alrededor, mirando a ella */
  const seats = (t, dist, kind, n) => {
    for (let k = 0; k < n; k++) { const a = k / n * 360 + 45 + R() * 14; props.push({ type: "prop", kind, x: t.x + Math.sin(a * Math.PI / 180) * dist, y: t.y - Math.cos(a * Math.PI / 180) * dist, rot: a, scale: 1 }); }
  };
  rooms.forEach((r, i) => {
    const room = i === 0 ? (tavern ? "common" : "hall") : ["bedroom", "kitchen", "store", "bedroom"][(i - 1) % 4];
    const add = (k, opt) => { const list = take(r, k, opt); props.push(...list); return list[0]; };
    if (room === "common") {
      lamp(add("fireplace", { wall: true, scale: 1.6 }), 5);
      const bar = take(r, "counter", { wall: true, run: 3, scale: 1.1, margin: 0.7 });
      props.push(...bar);
      if (bar.length) lamp(bar[1], 3, "#ffd27a");
      const n = Math.max(2, Math.floor(r.w * r.h / 13));
      for (let k = 0; k < n; k++) {
        const t = add("roundTable", { scale: 1.25, margin: 0.6 }); if (!t) break;
        seats(t, 0.82, R() < 0.5 ? "stool" : "chair", 3 + Math.floor(R() * 2));
        if (k % 2) lamp(t, 2.2, "#ffd27a");
        if (R() < 0.5) props.push({ type: "prop", kind: "candelabra", x: t.x, y: t.y, scale: 0.7 });
      }
      for (let k = 0; k < 4; k++) add("barrel", { wall: true, scale: 0.8 });
      lights.push({ type: "light", x: r.x + r.w / 2, y: r.y + r.h / 2, radius: Math.min(7, Math.max(r.w, r.h) / 2 + 1), color: "#ffd27a", anim: "fire" });
    } else if (room === "hall") {
      lamp(add("fireplace", { wall: true, scale: 1.5 }), 4.5);
      const t = add("table", { scale: 1.7, margin: 0.55 });
      if (t) {
        props.splice(props.indexOf(t), 0, { type: "prop", kind: "rug", x: t.x, y: t.y, scale: 2.5 });
        for (const [dx, dy, rot] of [[-0.42, -0.72, 0], [0.42, -0.72, 0], [-0.42, 0.72, 180], [0.42, 0.72, 180]]) props.push({ type: "prop", kind: "chair", x: t.x + dx, y: t.y + dy, rot });
        props.push({ type: "prop", kind: "candelabra", x: t.x, y: t.y, scale: 0.9 }); lamp(t, 3, "#ffd27a");
      }
      add("bookshelf", { wall: true, scale: 1.3 }); add("cabinet", { wall: true, scale: 1.2 });
    } else if (room === "bedroom") {
      add("bed", { wall: true, scale: 1.4 }); add("chest", { wall: true, scale: 0.9 }); add("cabinet", { wall: true, scale: 1.1 });
      add("rug", { scale: 1.3 });
      lamp(add("lantern", { wall: true }), 2.8, "#ffd27a");
    } else if (room === "kitchen") {
      put(d, "Suelo y paredes", [{ type: "floor", shape: "rect", x: r.x, y: r.y, w: r.w, h: r.h, mat: "tiles" }]);
      lamp(add("fireplace", { wall: true, scale: 1.3 }), 3.2);
      const t = add("table", { scale: 1.3 }); if (t) props.push({ type: "prop", kind: "pot", x: t.x + 0.3, y: t.y, scale: 0.7 }, { type: "prop", kind: "basket", x: t.x - 0.3, y: t.y, scale: 0.8 });
      add("cauldron", { wall: true, scale: 0.8 }); add("barrel", { wall: true, scale: 0.8 }); add("sacks", { wall: true, scale: 0.8 }); add("cabinet", { wall: true, scale: 1.1 });
    } else {
      for (let k = 0; k < 6; k++) add(["crate", "barrel", "sacks"][Math.floor(R() * 3)], { wall: true, scale: 0.75 + R() * 0.15 });
    }
  });
  put(d, "Objetos", props);
  put(d, "Objetos", lights);
  /* Fuera: el camino hasta la puerta, un pozo y el jardín */
  const path = [[front.x1 + 0.5, front.y1], [front.x1 + 0.5 + (R() - 0.5) * 3, (front.y1 + o.rows) / 2], [front.x1 + 0.5 + (R() - 0.5) * 4, o.rows + 1]];
  put(d, "Suelo y paredes", [{ type: "path", points: path, width: 1.3, mat: "dirt" }]);
  const inHouse = (x, y, s) => x > rect.x - 1 - s / 2 && x < rect.x + rect.w + 1 + s / 2 && y > rect.y - 1 - s / 2 && y < rect.y + rect.h + 1 + s / 2;
  const outside = (x, y, s) => !inHouse(x, y, s) && lineDist(x, y, path) > 1.2 + s / 2;
  const taken = [];
  put(d, "Objetos", [...scatter(R, d, ["well"], 1, outside, { scale: [1.3, 1.3], taken }), ...scatter(R, d, ["tree"], Math.round(o.cols * o.rows / 55), outside, { scale: [2.2, 3.6], gap: 1, taken }),
    ...scatter(R, d, ["bush", "flowers", "rock", "grassTuft", "fern"], Math.round(o.cols * o.rows / 26), outside, { scale: [0.8, 1.3], taken })]);
  return d;
}

function dungeon(o) {
  if (!o.content) return base("mazmorra", "mazmorra", o.cols, o.rows);
  const d = F.generate({ cols: o.cols, rows: o.rows, rooms: Math.max(4, Math.round(o.cols * o.rows / 70)), seed: o.seed, preset: "mazmorra", props: true });
  const R = F.rng(o.seed + 1);
  let objs = d.layers[1].items;
  const extra = [];
  /* Los braseros alumbran y titilan; antorchas en algunas paredes */
  for (const it of objs) if (it.kind === "brazier") extra.push({ type: "light", x: it.x, y: it.y, radius: 3.5, color: "#ffb15a", anim: "fire" });
  const floors = d.layers[0].items.filter(i => i.type === "floor" && i.shape === "rect" && i.w >= 3 && i.h >= 3);
  for (const r of floors) {
    /* Antorchas en la pared de arriba, donde de verdad hay pared */
    const spots = Array.from({ length: r.w }, (_, k) => r.x + 0.5 + k).filter(x => !F.floorAt(d, x, r.y - 0.4) && !objs.some(p => Math.hypot(p.x - x, p.y - r.y) < 1.1));
    if (spots.length && R() < 0.75) {
      const x = spots[Math.floor(R() * spots.length)];
      extra.push({ type: "prop", kind: "torch", x, y: r.y + 0.62, rot: 180, scale: 1 }, { type: "light", x, y: r.y + 0.75, radius: 4.5, color: "#ffb15a", anim: "fire" });
    }
    if (R() < 0.3 && !F.floorAt(d, r.x + 0.5, r.y - 0.4) && !F.floorAt(d, r.x - 0.4, r.y + 0.5)) extra.push({ type: "prop", kind: "web", x: r.x + 0.6, y: r.y + 0.6, scale: 0.9 });
  }
  const big = floors.slice().sort((a, b) => b.w * b.h - a.w * a.h);
  const clear = r => { d.layers[1].items = objs.filter(p => p.x < r.x || p.x > r.x + r.w || p.y < r.y || p.y > r.y + r.h || p.kind.startsWith("stairs")); };
  if (big[1]) { clear(big[1]); objs = d.layers[1].items; d.layers[0].items.push(F.normalizeItem({ type: "water", shape: "ellipse", x: big[1].x + 0.9, y: big[1].y + 0.9, w: Math.max(2, big[1].w - 1.8), h: Math.max(2, big[1].h - 1.8), rough: 0.45, seed: Math.floor(R() * 1e6) })); }
  if (big[2]) extra.push({ type: "fx", kind: "mist", shape: "rect", x: big[2].x, y: big[2].y, w: big[2].w, h: big[2].h, density: 0.35 });
  if (big[0]) {
    const r = big[0], cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    clear(r); objs = d.layers[1].items;
    extra.push({ type: "light", x: cx, y: cy, radius: 3.4, color: "#8fb8ff", anim: "pulse" }, { type: "prop", kind: "altar", x: cx, y: cy, scale: 1.5 });
    if (r.w >= 5 && r.h >= 5) for (const [x, y] of [[1.1, 1.1], [r.w - 1.1, 1.1], [1.1, r.h - 1.1], [r.w - 1.1, r.h - 1.1]]) extra.push({ type: "prop", kind: "pillar", x: r.x + x, y: r.y + y, scale: 0.9 });
  }
  objs.push(...extra.map(F.normalizeItem));
  return d;
}

function cave(o) {
  const R = F.rng(o.seed);
  const d = base("cueva", "cueva", o.cols, o.rows);
  if (!o.content) return d;
  const n = clamp(Math.round(o.cols * o.rows / 80), 4, 12), ch = [];
  for (let t = 0; ch.length < n && t < n * 60; t++) {
    const x = 3 + R() * (o.cols - 6), y = 3 + R() * (o.rows - 6), r = 1.6 + R() * 1.4;
    if (ch.some(c => Math.hypot(c.x - x, c.y - y) < c.r + r + 2)) continue;
    ch.push({ x, y, r });
  }
  const items = [];
  for (const c of ch) {
    const pts = [];
    for (let k = 0; k < 5; k++) pts.push([c.x + (R() - 0.5) * c.r * 1.4, c.y + (R() - 0.5) * c.r * 1.4]);
    items.push({ type: "floor", shape: "cave", points: pts, radius: c.r, rough: 0.55, seed: Math.floor(R() * 1e6) });
  }
  /* Túneles: árbol mínimo entre cámaras, cada uno un trazo que serpentea */
  const inTree = new Set([0]);
  while (inTree.size < ch.length) {
    let best = null;
    for (const i of inTree) for (let j = 0; j < ch.length; j++) if (!inTree.has(j)) {
      const dd = Math.hypot(ch[i].x - ch[j].x, ch[i].y - ch[j].y);
      if (!best || dd < best.dd) best = { i, j, dd };
    }
    inTree.add(best.j);
    items.push({ type: "floor", shape: "cave", points: meander(R, [ch[best.i].x, ch[best.i].y], [ch[best.j].x, ch[best.j].y], 1.2, 6), radius: 0.75 + R() * 0.45, rough: 0.5, seed: Math.floor(R() * 1e6) });
  }
  const sorted = ch.slice().sort((a, b) => b.r - a.r);
  const pool = sorted[0];
  items.push({ type: "water", shape: "ellipse", x: pool.x - pool.r * 0.6, y: pool.y - pool.r * 0.4, w: pool.r * 1.2, h: pool.r * 0.9, rough: 0.5, seed: Math.floor(R() * 1e6) });
  put(d, "Suelo y paredes", items);
  const camp = sorted[1] || sorted[0];
  const props = [{ type: "prop", kind: "campfire", x: camp.x, y: camp.y, scale: 1 }, { type: "light", x: camp.x, y: camp.y, radius: 5, color: "#ffb15a", anim: "fire" },
    { type: "prop", kind: "log", x: camp.x + 1, y: camp.y + 0.2, rot: 80, scale: 0.9 }, { type: "fx", kind: "mist", shape: "ellipse", x: pool.x - pool.r * 1.2, y: pool.y - pool.r * 1.1, w: pool.r * 2.4, h: pool.r * 2.2, density: 0.55 }];
  const inside = (x, y) => F.floorAt(d, x, y) && F.floorAt(d, x + 0.4, y) && F.floorAt(d, x - 0.4, y) && F.floorAt(d, x, y + 0.4) && F.floorAt(d, x, y - 0.4)
    && Math.hypot(x - camp.x, y - camp.y) > 1.6 && Math.hypot(x - pool.x, y - pool.y) > pool.r;
  props.push(...scatter(R, d, ["stalagmite", "rock", "rubble", "bones", "web"], Math.round(n * 2.2), inside, { scale: [0.7, 1.2] }));
  /* Setas y vetas que brillan en las demás cámaras: sin luz no se vería nada */
  for (const c of ch) if (c !== camp && c !== pool && R() < 0.7) {
    const color = R() < 0.5 ? "#7fd8c8" : "#9db4ff", x = c.x + (R() - 0.5) * c.r, y = c.y + (R() - 0.5) * c.r;
    if (inside(x, y)) props.push({ type: "prop", kind: "mushrooms", x, y, scale: 0.9, color: color === "#7fd8c8" ? "#7f9f98" : "#8a90a8", tone: 0.5 }, { type: "light", x, y, radius: 3.6, color, anim: "pulse" });
  }
  put(d, "Objetos", props);
  return d;
}

function castle(o) {
  const R = F.rng(o.seed);
  const d = base("castillo", "castillo", o.cols, o.rows, true);
  if (!o.content) return d;
  const bw = clamp(o.cols - 8, 12, 40), bh = clamp(o.rows - 7, 9, 30);
  const rect = { x: Math.round((o.cols - bw) / 2), y: Math.max(2, Math.round((o.rows - bh) / 2) - 1), w: bw, h: bh };
  const towers = [[rect.x, rect.y], [rect.x + rect.w, rect.y], [rect.x, rect.y + rect.h], [rect.x + rect.w, rect.y + rect.h]];
  put(d, "Suelo y paredes", towers.map(([x, y]) => ({ type: "floor", shape: "ellipse", x: x - 2, y: y - 2, w: 4, h: 4, mat: "flagstone" })));
  const { rooms, doors, front } = building(R, d, { rect, min: 4, kind: "castle" });
  const take = F.furnisher(R, d, doors);
  const props = [], lights = [];
  const torch = (x, y, rot) => { props.push({ type: "prop", kind: "torch", x, y, rot }); lights.push({ type: "light", x, y, radius: 4.5, color: "#ffb15a", anim: "fire" }); };
  rooms.forEach((r, i) => {
    const add = (k, opt) => { const list = take(r, k, opt); props.push(...list); return list[0]; };
    if (i === 0) {
      /* El salón del trono: alfombra hasta el trono, columnas y estandartes */
      const cx = r.x + r.w / 2;
      put(d, "Suelo y paredes", [{ type: "floor", shape: "rect", x: Math.floor(cx) - 1, y: r.y + 1, w: 2, h: Math.max(1, r.h - 1), mat: "carpet" }]);
      props.push({ type: "prop", kind: "throne", x: Math.floor(cx), y: r.y + 1, rot: 0, scale: 1.4 });
      for (let y = r.y + 2; y < r.y + r.h - 1; y += 2) for (const x of [r.x + 1.5, r.x + r.w - 1.5]) if (r.w >= 6) props.push({ type: "prop", kind: "pillar", x, y: y + 0.5 });
      for (const x of [Math.floor(cx) - 2, Math.floor(cx) + 2]) props.push({ type: "prop", kind: "banner", x: x + 0.5, y: r.y + 0.75 }, { type: "prop", kind: "brazier", x: x + 0.5, y: r.y + 1.5 });
      torch(r.x + 0.68, r.y + r.h / 2, 90); torch(r.x + r.w - 0.68, r.y + r.h / 2, 270);
    } else {
      const k = ["barracks", "armory", "chapel", "store", "kitchen"][(i - 1) % 5];
      if (k === "barracks") { for (let n = 0; n < 4; n++) add("bed", { wall: true, scale: 1.3 }); add("chest", { wall: true, scale: 0.9 }); }
      if (k === "armory") { add("weaponRack", { wall: true, scale: 1.3 }); add("weaponRack", { wall: true, scale: 1.3 }); add("anvil", { margin: 0.4 }); add("crate", { wall: true, scale: 0.85 }); }
      if (k === "chapel") {
        const a = add("altar", { wall: true, scale: 1.4 }); if (a) lights.push({ type: "light", x: a.x, y: a.y, radius: 3, color: "#c9b8ff", anim: "pulse" });
        add("statue", { wall: true, scale: 1.2 }); add("bench", { scale: 1.3 }); add("bench", { scale: 1.3 });
      }
      if (k === "store") for (let n = 0; n < 7; n++) add(["barrel", "crate", "sacks"][Math.floor(R() * 3)], { wall: true, scale: 0.85 });
      if (k === "kitchen") { const c = add("fireplace", { wall: true, scale: 1.5 }); if (c) lights.push({ type: "light", x: c.x, y: c.y, radius: 4, color: "#ffb15a", anim: "fire" }); add("table", { scale: 1.5 }); add("cauldron", { wall: true, scale: 0.9 }); }
      if (R() < 0.75 && take({ x: r.x, y: r.y + r.h / 2 - 0.5, w: 1.2, h: 1 }, "candelabra", { wall: false }).length) torch(r.x + 0.68, r.y + r.h / 2, 90);
    }
  });
  for (const [x, y] of towers) props.push({ type: "prop", kind: "spiralStairs", x, y, scale: 1.2 });
  put(d, "Objetos", [...props, ...lights]);
  const road = [[front.x1 + 1, front.y1], [front.x1 + 1 + (R() - 0.5) * 2, o.rows + 1]];
  put(d, "Suelo y paredes", [{ type: "path", points: road, width: 2.2, mat: "cobble" }]);
  const keep = (x, y, s) => x > rect.x - 3 - s / 2 && x < rect.x + rect.w + 3 + s / 2 && y > rect.y - 3 - s / 2 && y < rect.y + rect.h + 3 + s / 2;
  put(d, "Objetos", scatter(R, d, ["tree", "bush", "rock", "grassTuft", "flowers"], Math.round(o.cols * o.rows / 30), (x, y, s) => !keep(x, y, s) && lineDist(x, y, road) > 1.8, { scale: [1, 2] }));
  return d;
}

function ship(o) {
  const R = F.rng(o.seed);
  const d = base("barco", "barco", o.cols, o.rows);
  if (!o.content) return d;
  const L = Math.min(o.cols - 4, (o.rows - 4) * 2.6), B = Math.min(o.rows - 4, L * 0.34);
  const x0 = Math.round((o.cols - L) / 2), cy = Math.round(o.rows / 2);
  const hull = [[x0, cy - B / 2 + 0.4], [x0 + L * 0.62, cy - B / 2], [x0 + L * 0.88, cy - B * 0.3], [x0 + L, cy], [x0 + L * 0.88, cy + B * 0.3], [x0 + L * 0.62, cy + B / 2], [x0, cy + B / 2 - 0.4]]
    .map(p => p.map(v => Math.round(v * 100) / 100));
  put(d, "Suelo y paredes", [{ type: "floor", shape: "poly", points: hull, smooth: true }]);
  const props = [
    { type: "prop", kind: "mast", x: x0 + L * 0.3, y: cy, scale: 1.4 }, { type: "prop", kind: "mast", x: x0 + L * 0.62, y: cy, scale: 1.6 },
    { type: "prop", kind: "helm", x: x0 + 1.5, y: cy, scale: 1.1 }, { type: "prop", kind: "trapdoor", x: x0 + L * 0.46, y: cy },
    { type: "prop", kind: "lantern", x: x0 + 0.7, y: cy - B / 2 + 1.1 }, { type: "prop", kind: "lantern", x: x0 + 0.7, y: cy + B / 2 - 1.1 },
    { type: "light", x: x0 + 0.7, y: cy - B / 2 + 1.1, radius: 3, color: "#ffd27a", anim: "fire" }, { type: "light", x: x0 + 0.7, y: cy + B / 2 - 1.1, radius: 3, color: "#ffd27a", anim: "fire" }
  ];
  for (let x = x0 + 3; x < x0 + L * 0.75; x += 2.5) {
    props.push({ type: "prop", kind: "cannon", x, y: cy - B / 2 + 1, rot: 270, scale: 1.5 }, { type: "prop", kind: "cannon", x, y: cy + B / 2 - 1, rot: 90, scale: 1.5 });
  }
  for (let k = 0; k < 5; k++) props.push({ type: "prop", kind: R() < 0.5 ? "barrel" : "crate", x: x0 + 2.4 + R() * 1.6, y: cy - 1 + R() * 2, rot: Math.floor(R() * 4) * 90, scale: 0.9 });
  props.push({ type: "prop", kind: "boat", x: x0 + L * 0.5, y: Math.min(o.rows - 1.2, cy + B / 2 + 1.6), rot: 90, scale: 2 });
  put(d, "Objetos", props);
  return d;
}

function sea(o) {
  const R = F.rng(o.seed);
  const d = base("barco", "mar", o.cols, o.rows, true);
  if (!o.content) return d;
  const isles = [], terr = [];
  for (let t = 0; isles.length < clamp(Math.round(o.cols * o.rows / 160), 2, 6) && t < 200; t++) {
    const w = 3 + R() * Math.min(9, o.cols / 3), h = 3 + R() * Math.min(7, o.rows / 3);
    const x = 1 + R() * (o.cols - w - 2), y = 1 + R() * (o.rows - h - 2);
    if (isles.some(i => x < i.x + i.w + 3 && x + w + 3 > i.x && y < i.y + i.h + 3 && y + h + 3 > i.y)) continue;
    isles.push({ x, y, w, h });
    terr.push({ type: "area", shape: "ellipse", x, y, w, h, mat: "sand", rough: 0.7, seed: Math.floor(R() * 1e6) });
    if (w > 4 && h > 4) terr.push({ type: "area", shape: "ellipse", x: x + w * 0.22, y: y + h * 0.22, w: w * 0.56, h: h * 0.56, mat: "grass", rough: 0.6, seed: Math.floor(R() * 1e6) });
  }
  put(d, "Terreno", terr);
  const on = (x, y, s) => isles.some(i => Math.hypot((x - i.x - i.w / 2) / (i.w / 2), (y - i.y - i.h / 2) / (i.h / 2)) < 0.62 - s * 0.05);
  const off = (x, y, s) => isles.every(i => Math.hypot((x - i.x - i.w / 2) / (i.w / 2 + 1.5), (y - i.y - i.h / 2) / (i.h / 2 + 1.5)) > 1);
  const taken = [];
  const big = isles.slice().sort((a, b) => b.w * b.h - a.w * a.h)[0];
  const props = [];
  if (big) props.push({ type: "prop", kind: "campfire", x: big.x + big.w / 2, y: big.y + big.h / 2 }, { type: "light", x: big.x + big.w / 2, y: big.y + big.h / 2, radius: 4, color: "#ffb15a", anim: "fire" },
    { type: "fx", kind: "smoke", shape: "rect", x: big.x + big.w / 2 - 1, y: big.y + big.h / 2 - 3.6, w: 2, h: 3.4, density: 0.5 });
  taken.push(...props.filter(p => p.type === "prop").map(p => ({ ...p, scale: 1.4 })));
  props.push(...scatter(R, d, ["palm"], isles.length * 3, on, { scale: [1.2, 2], gap: 1.4, taken }), ...scatter(R, d, ["rock", "bush"], isles.length * 2, on, { taken }),
    ...scatter(R, d, ["rock"], Math.round(o.cols * o.rows / 90), off, { scale: [0.8, 1.6], taken }), ...scatter(R, d, ["boat"], 1, off, { scale: [1.8, 2.2], taken }));
  put(d, "Objetos", props);
  return d;
}

function coast(o) {
  const R = F.rng(o.seed);
  const d = base("costa", "costa", o.cols, o.rows, true);
  if (!o.content) return d;
  const ph = R() * 6, mid = o.cols * 0.58;
  const shore = y => mid + Math.sin(y * 0.3 + ph) * 1.8 + Math.sin(y * 0.71 + ph * 2) * 0.8;
  const ys = []; for (let y = -1; y <= o.rows + 1; y += 1.5) ys.push(y);
  const r2 = v => Math.round(v * 100) / 100;
  put(d, "Terreno", [{ type: "area", shape: "poly", smooth: true, mat: "sand", points: [...ys.map(y => [r2(shore(y) - 3.6 - Math.sin(y * 0.5) * 0.8), y]), ...ys.slice().reverse().map(y => [r2(shore(y) + 1.5), y])] }]);
  put(d, "Suelo y paredes", [{ type: "water", shape: "poly", smooth: true, points: [...ys.map(y => [r2(shore(y)), y]), [o.cols + 6, o.rows + 8], [o.cols + 14, o.rows / 2], [o.cols + 6, -8]] }]);
  /* El embarcadero, la cabaña del pescador y el sendero entre los dos */
  const py = Math.round(o.rows * (0.35 + R() * 0.3));
  const pier = [[r2(shore(py) - 1.5), py + 0.5], [r2(Math.min(o.cols - 1, shore(py) + 6)), py + 0.5]];
  const hx = Math.max(2, Math.round(shore(py) - 11)), hy = clamp(py - 6, 1, o.rows - 6);
  put(d, "Suelo y paredes", [
    { type: "floor", shape: "rect", x: hx, y: hy, w: 5, h: 4 },
    { type: "door", kind: "door", x1: hx + 5, y1: hy + 2, x2: hx + 5, y2: hy + 3 }, { type: "door", kind: "window", x1: hx + 2, y1: hy, x2: hx + 3, y2: hy },
    { type: "path", points: [[hx + 5, hy + 2.5], [hx + 7, (hy + py) / 2 + 1.5], [pier[0][0], py + 0.5]], width: 1.1, mat: "dirt" },
    { type: "path", points: pier, width: 1.5, mat: "planks" }
  ]);
  const props = [
    { type: "prop", kind: "bed", x: hx + 0.95, y: hy + 0.85, rot: 270, scale: 1.3 }, { type: "prop", kind: "table", x: hx + 2.7, y: hy + 1.9, scale: 1.2 }, { type: "prop", kind: "chair", x: hx + 2.7, y: hy + 1.3 }, { type: "prop", kind: "barrel", x: hx + 4.6, y: hy + 0.6, scale: 0.8 }, { type: "prop", kind: "basket", x: hx + 0.6, y: hy + 3.4 },
    { type: "prop", kind: "fireplace", x: hx + 2.5, y: hy + 3.4, rot: 180, scale: 1.3 }, { type: "light", x: hx + 2.5, y: hy + 3.3, radius: 3, color: "#ffb15a", anim: "fire" },
    { type: "prop", kind: "boat", x: pier[1][0] - 1, y: py + 1.9, rot: 90, scale: 2 }, { type: "prop", kind: "crate", x: pier[0][0] + 1.5, y: py + 0.5 }
  ];
  const house = (x, y, s) => x > hx - 1 - s / 2 && x < hx + 6 + s / 2 && y > hy - 1 - s / 2 && y < hy + 5 + s / 2;
  const taken = props.filter(p => p.type === "prop").map(p => ({ ...p, scale: 1.2 }));
  const land = (x, y, s) => x < shore(y) - 4.5 - s / 2 && !house(x, y, s) && Math.abs(y - py) > 1.5;
  const beach = (x, y) => x > shore(y) - 3.4 && x < shore(y) - 0.6 && Math.abs(y - py - 0.5) > 1.6;
  const sea2 = (x, y, s) => x > shore(y) + 1.5 + s / 2 && Math.abs(y - py - 0.5) > 2.2;
  props.push(...scatter(R, d, ["tree", "bush", "flowers", "grassTuft"], Math.round(o.rows * mid / 14), land, { scale: [1, 2.6], gap: 1, taken }), ...scatter(R, d, ["palm", "rock"], Math.round(o.rows / 3), beach, { scale: [1.2, 2.2], taken }),
    ...scatter(R, d, ["rock"], Math.round(o.rows / 4), sea2, { scale: [0.8, 1.6], taken }));
  put(d, "Objetos", props);
  return d;
}

function meadow(o) {
  const R = F.rng(o.seed);
  const d = base("pradera", "pradera", o.cols, o.rows, true);
  if (!o.content) return d;
  const rx = o.cols * (0.4 + R() * 0.2);
  const river = meander(R, [rx, -1], [rx + (R() - 0.5) * o.cols * 0.3, o.rows + 1], Math.min(4, o.cols / 8), 8);
  /* El puente cruza por donde corta el camino */
  const by = Math.round(o.rows * (0.35 + R() * 0.3));
  let bx = rx;
  for (let i = 1; i < river.length; i++) if ((river[i - 1][1] - by) * (river[i][1] - by) <= 0) { const t = (by - river[i - 1][1]) / ((river[i][1] - river[i - 1][1]) || 1); bx = river[i - 1][0] + t * (river[i][0] - river[i - 1][0]); }
  const w = 2.2;
  const road = [[-1, by + (R() - 0.5) * 4], [bx - w - 1.4, by + 0.5], [bx + w + 1.4, by + 0.5], [o.cols + 1, by + (R() - 0.5) * 4]];
  put(d, "Suelo y paredes", [
    { type: "path", points: river, width: w, mat: "river" },
    { type: "path", points: road, width: 1.4, mat: "dirt" },
    { type: "path", points: [[bx - w / 2 - 1.1, by + 0.5], [bx + w / 2 + 1.1, by + 0.5]], width: 1.7, mat: "planks" }
  ]);
  const ok = (x, y, s) => lineDist(x, y, river) > w / 2 + 0.5 + s / 2 && lineDist(x, y, road) > 1.3 + s / 2;
  const taken = [];
  put(d, "Objetos", [
    ...scatter(R, d, ["tree"], Math.round(o.cols * o.rows / 45), ok, { scale: [2.4, 4], gap: 1.1, taken }),
    ...scatter(R, d, ["bush", "flowers", "flowers", "rock", "grassTuft", "grassTuft"], Math.round(o.cols * o.rows / 14), ok, { scale: [0.8, 1.3], taken }),
    ...scatter(R, d, ["reeds"], 6, (x, y) => { const dd = lineDist(x, y, river); return dd > w / 2 && dd < w / 2 + 0.9 && lineDist(x, y, road) > 2; }, { taken })
  ]);
  return d;
}

function forest(o) {
  const R = F.rng(o.seed);
  const d = base("bosque", "bosque", o.cols, o.rows, true);
  if (!o.content) return d;
  const path = meander(R, [-1, o.rows * (0.3 + R() * 0.4)], [o.cols + 1, o.rows * (0.3 + R() * 0.4)], Math.min(4, o.rows / 5), 8);
  const cx = o.cols * (0.3 + R() * 0.4), cy = clamp(path[4][1] + (R() < 0.5 ? -4 : 4), 3, o.rows - 3);
  const cw = Math.min(9, o.cols / 3), chh = Math.min(7, o.rows / 2.5);
  put(d, "Terreno", [{ type: "area", shape: "ellipse", x: cx - cw / 2, y: cy - chh / 2, w: cw, h: chh, mat: "grass", rough: 0.6, seed: Math.floor(R() * 1e6) }]);
  const items = [{ type: "path", points: path, width: 1.3, mat: "dirt" }];
  let stream = null;
  if (R() < 0.6) { stream = meander(R, [o.cols * (0.15 + R() * 0.7), -1], [o.cols * (0.15 + R() * 0.7), o.rows + 1], 3, 7); items.unshift({ type: "path", points: stream, width: 1.1, mat: "river" }); }
  put(d, "Suelo y paredes", items);
  const props = [{ type: "prop", kind: "campfire", x: cx, y: cy }, { type: "light", x: cx, y: cy, radius: 5, color: "#ffb15a", anim: "fire" },
    { type: "prop", kind: "log", x: cx - 1.2, y: cy, rot: 90 }, { type: "prop", kind: "log", x: cx + 1.2, y: cy + 0.2, rot: 100 },
    { type: "fx", kind: "smoke", shape: "rect", x: cx - 1, y: cy - 3.6, w: 2, h: 3.4, density: 0.45 }];
  const clear = (x, y, s) => Math.hypot((x - cx) / (cw / 2 + 0.5), (y - cy) / (chh / 2 + 0.5)) > 1 + s * 0.05;
  const ok = (x, y, s) => clear(x, y, s) && lineDist(x, y, path) > 1.1 + s / 2 && (!stream || lineDist(x, y, stream) > 1 + s / 2);
  const taken = props.filter(p => p.type === "prop").map(p => ({ ...p, scale: 1.4 }));
  props.push(...scatter(R, d, ["tree", "tree", "tree", "tree", "deadTree"], Math.round(o.cols * o.rows / 20), ok, { scale: [2.2, 4], gap: 0.95, taken }),
    ...scatter(R, d, ["bush", "rock", "log", "flowers", "fern", "fern", "mushrooms", "grassTuft"], Math.round(o.cols * o.rows / 12), ok, { scale: [0.7, 1.2], gap: 0.8, taken: [] }));
  if (R() < 0.7) props.push({ type: "fx", kind: "mist", shape: "ellipse", x: R() * o.cols * 0.6, y: R() * o.rows * 0.5, w: o.cols * 0.4, h: o.rows * 0.4, density: 0.35 });
  put(d, "Objetos", props);
  return d;
}

function swamp(o) {
  const R = F.rng(o.seed);
  const d = base("pantano", "pantano", o.cols, o.rows, true);
  if (!o.content) return d;
  const pools = [];
  for (let t = 0; pools.length < clamp(Math.round(o.cols * o.rows / 45), 4, 18) && t < 400; t++) {
    const w = 2 + R() * 5, h = 2 + R() * 4, x = R() * (o.cols - w), y = R() * (o.rows - h);
    if (pools.some(p => x < p.x + p.w + 0.6 && x + w + 0.6 > p.x && y < p.y + p.h + 0.6 && y + h + 0.6 > p.y)) continue;
    pools.push({ x, y, w, h });
  }
  const walk = meander(R, [-1, o.rows * (0.3 + R() * 0.4)], [o.cols + 1, o.rows * (0.3 + R() * 0.4)], 3, 9);
  put(d, "Terreno", [...Array(5)].map(() => ({ type: "area", shape: "ellipse", x: R() * (o.cols - 6), y: R() * (o.rows - 5), w: 4 + R() * 6, h: 3 + R() * 4, mat: "grass", rough: 0.8, seed: Math.floor(R() * 1e6) })));
  put(d, "Suelo y paredes", [...pools.map(p => ({ type: "water", shape: "ellipse", x: p.x, y: p.y, w: p.w, h: p.h, rough: 0.7, seed: Math.floor(R() * 1e6) })),
    { type: "path", points: walk, width: 1.2, mat: "planks" }]);
  const inPool = (x, y, m = 0) => pools.some(p => Math.hypot((x - p.x - p.w / 2) / (p.w / 2 + m), (y - p.y - p.h / 2) / (p.h / 2 + m)) < 1);
  const taken = [];
  const props = [
    ...scatter(R, d, ["reeds"], pools.length * 2, (x, y) => inPool(x, y, 0.8) && !inPool(x, y, -0.6) && lineDist(x, y, walk) > 1, { taken }),
    ...scatter(R, d, ["deadTree", "tree", "tree", "bush", "grassTuft"], Math.round(o.cols * o.rows / 24), (x, y, s) => !inPool(x, y, 0.5) && lineDist(x, y, walk) > 1 + s / 2, { scale: [1.8, 3.4], gap: 0.9, taken })
  ];
  const lamp = walk[Math.floor(walk.length / 2)];
  props.push({ type: "prop", kind: "lantern", x: lamp[0], y: lamp[1] - 0.9 }, { type: "light", x: lamp[0], y: lamp[1] - 0.9, radius: 3, color: "#c8ff8a", anim: "fire" });
  for (let k = 0; k < 3; k++) props.push({ type: "fx", kind: k ? "mist" : "fog", shape: "ellipse", x: R() * o.cols * 0.7, y: R() * o.rows * 0.7, w: o.cols * (0.3 + R() * 0.3), h: o.rows * (0.3 + R() * 0.3), density: 0.3 });
  put(d, "Objetos", props);
  return d;
}

function volcano(o) {
  const R = F.rng(o.seed);
  const d = base("volcan", "volcan", o.cols, o.rows, true);
  if (!o.content) return d;
  /* Ríos de lava que bajan del cráter, ceniza alrededor y un paso de roca */
  const cx = o.cols * (0.25 + R() * 0.15), cy = o.rows * (0.2 + R() * 0.15);
  const terr = [{ type: "area", shape: "ellipse", x: cx - 4, y: cy - 3, w: 8, h: 6, mat: "lava", rough: 0.6, seed: Math.floor(R() * 1e6) }];
  const flows = [];
  /* Dos coladas que bajan del cráter y se separan: una hacia abajo y otra
     hacia la derecha */
  const ends = [[cx + o.cols * (0.05 + R() * 0.15), o.rows + 1], [o.cols + 1, cy + o.rows * (0.25 + R() * 0.25)]];
  for (const to of ends) flows.push(meander(R, [cx + (to[0] > cx + 5 ? 2 : 0), cy + 1.5], to, 1.6, 7));
  for (let k = 0; k < 6; k++) terr.push({ type: "area", shape: "ellipse", x: R() * (o.cols - 6), y: R() * (o.rows - 5), w: 4 + R() * 6, h: 3 + R() * 4, mat: "ash", rough: 0.8, seed: Math.floor(R() * 1e6) });
  put(d, "Terreno", terr);
  const trail = meander(R, [-1, o.rows * (0.55 + R() * 0.3)], [o.cols + 1, o.rows * (0.35 + R() * 0.3)], 2, 8);
  put(d, "Suelo y paredes", [...flows.map(f => ({ type: "path", points: f, width: 1.4 + R() * 1.2, mat: "lava" })), { type: "path", points: trail, width: 1.2, mat: "ash" }]);
  const near = (x, y, m) => flows.some(f => lineDist(x, y, f) < m) || Math.hypot((x - cx) / 4.5, (y - cy) / 3.5) < 1;
  const taken = [];
  const props = [
    ...scatter(R, d, ["rock", "rock", "rubble", "deadTree"], Math.round(o.cols * o.rows / 35), (x, y, s) => !near(x, y, 1.8 + s / 2) && lineDist(x, y, trail) > 1, { scale: [0.8, 1.8], taken }),
    { type: "fx", kind: "smoke", shape: "ellipse", x: cx - 3, y: cy - 6, w: 6, h: 7, density: 0.7 }
  ];
  put(d, "Objetos", props);
  return d;
}

/* El catálogo. size: tamaño recomendado si el mapa no dice otro. */
export const SCENES = [
  { id: "casa", name: "Interior de una casa", blurb: "Estancias de madera, ventanas, chimenea y jardín", preset: "casa", size: [26, 18], gen: o => house(o) },
  { id: "taberna", name: "Taberna", blurb: "Sala común con mesas, barra y fuego encendido", preset: "casa", size: [30, 20], gen: o => house(o, true) },
  { id: "mazmorra", name: "Mazmorra", blurb: "Salas de piedra, braseros, una charca y bruma", preset: "mazmorra", size: [36, 26], gen: dungeon },
  { id: "cueva", name: "Cueva", blurb: "Cámaras unidas por túneles, hoguera y un lago", preset: "cueva", size: [34, 24], gen: cave },
  { id: "castillo", name: "Castillo", blurb: "Torres, salón del trono, rastrillo y antorchas", preset: "castillo", size: [36, 26], gen: castle },
  { id: "barco", name: "Barco", blurb: "Cubierta con mástiles y cañones en mar abierto", preset: "barco", size: [34, 18], gen: ship },
  { id: "mar", name: "Mar abierto", blurb: "Islas con playa y palmeras; la marea en la orilla", preset: "barco", size: [34, 24], gen: sea },
  { id: "costa", name: "Costa", blurb: "Playa, embarcadero, cabaña y olas que rompen", preset: "costa", size: [32, 22], gen: coast },
  { id: "pradera", name: "Pradera con río", blurb: "Un río que corre, un puente y un camino", preset: "pradera", size: [32, 22], gen: meadow },
  { id: "bosque", name: "Bosque", blurb: "Senda entre árboles, claro con hoguera y arroyo", preset: "bosque", size: [32, 22], gen: forest },
  { id: "pantano", name: "Pantano", blurb: "Charcas, pasarelas de tablas, juncos y niebla", preset: "pantano", size: [32, 22], gen: swamp },
  { id: "volcan", name: "Volcán", blurb: "Ríos de lava, ceniza que cae y roca negra", preset: "volcan", size: [32, 22], gen: volcano }
];

/* Un plano de partida para un escenario. content: false lo deja vacío, solo
   con el estilo y el terreno del escenario. */
export function makeScene(id, { cols, rows, seed = Math.floor(Math.random() * 1e9), content = true } = {}) {
  const sc = SCENES.find(s => s.id === id);
  if (!sc) return F.newDesign({ cols: cols || 28, rows: rows || 18 });
  const o = { cols: clamp(Math.trunc(cols || sc.size[0]), 12, 150), rows: clamp(Math.trunc(rows || sc.size[1]), 10, 150), seed, content };
  const d = sc.gen(o);
  d.scene = id;
  d.atmos = { ...(SCENE_ATMOS[id] || {}) };
  return F.normalizeDesign(d);
}
