/* La forja de mapas: la parte que no dibuja.

   Un plano es una lista de capas, y cada capa una lista de piezas: suelo
   (sala, círculo, polígono, casillas, cueva), agua, muros sueltos, puertas,
   objetos, textos y luces. Las paredes no se dibujan a mano: salen solas del
   borde del suelo, como en Dungeon Scrawl. Para eso el suelo se rasteriza a
   ocho puntos por casilla y se sacan sus contornos (marching squares), que
   luego se simplifican en trazos rectos.

   Todo va en casillas, con decimales. Lo usa el editor (forja.js) y las
   pruebas; aquí no hay nada del navegador. */

import { normalizeAtmos } from "./atmos-core.js";

export const SUB = 8;                       // puntos de muestreo por casilla
export const DESIGN_VERSION = 1;
const MAX_ITEMS = 4000;

/* ---------- Azar con semilla ---------- */
export function rng(seed = 1) {
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* Ruido suave: valores al azar en una rejilla, interpolados. Da los bordes
   irregulares de las cuevas y la rugosidad de las paredes. */
function hash2(x, y, seed) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x, y, seed = 1) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const s = t => t * t * (3 - 2 * t);
  const a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed), c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
  const u = s(fx), v = s(fy);
  return (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * 2 - 1;   // -1..1
}
const fbm = (x, y, seed) => noise2(x, y, seed) * 0.65 + noise2(x * 2.3, y * 2.3, seed + 7) * 0.35;

/* ---------- Estilos ----------
   Además de colores, cada estilo dice de qué está hecho el plano:
   ground    el terreno de fondo, fuera de las salas ("" liso, o un material)
   floorMat  el suelo de las salas ("" liso con motas, o un material)
   pathMat   de qué son los caminos nuevos
   waterMotion  cómo se mueve el agua: quieta, mar (con marea) o pantano
   wallMat      de qué son los muros en un plano realista: piedra, madera o roca
   real         pintado como un lugar (forja-real.js) o como un plano a tinta
   depths       lo de fuera de las salas es roca que se pierde en lo negro */
const FLAT = { ground: "", floorMat: "", pathMat: "", waterMotion: "still", wallMat: "", real: false, depths: false };
const REAL = { ...FLAT, real: true };
export const STYLES = {
  pergamino: { ...FLAT, name: "Pergamino", bg: "#efe6d0", floor: "#fbf6ea", wall: "#2b2116", wallWidth: 0.16, hatch: true, hatchColor: "#2b2116", hatchWidth: 0.9,
    shadow: true, grid: "floor", gridColor: "#2b2116", gridAlpha: 0.18, texture: 0.05, water: "#a9c7d6", text: "#2b2116", font: "Georgia, serif" },
  mazmorra: { ...REAL, wallMat: "stone", depths: true, ground: "rock", floorMat: "flagstone", pathMat: "cobble", name: "Mazmorra", bg: "#15161a", floor: "#5a5751", wall: "#0d0d0f", wallWidth: 0.3, hatch: false, hatchColor: "#000000", hatchWidth: 0.8,
    shadow: true, grid: "floor", gridColor: "#000000", gridAlpha: 0.2, texture: 0.12, water: "#2b5a60", text: "#e8dcc0", font: "Georgia, serif" },
  cueva: { ...REAL, wallMat: "rock", depths: true, ground: "rock", floorMat: "cave", pathMat: "dirt", name: "Cueva", bg: "#2a2119", floor: "#8a7457", wall: "#1a120b", wallWidth: 0.24, hatch: false, hatchColor: "#120c07", hatchWidth: 1.1,
    shadow: true, grid: "floor", gridColor: "#1a120b", gridAlpha: 0.16, texture: 0.14, water: "#2a5f68", text: "#f1e3c4", font: "Georgia, serif" },
  tinta: { ...FLAT, name: "Tinta", bg: "#ffffff", floor: "#ffffff", wall: "#000000", wallWidth: 0.14, hatch: true, hatchColor: "#000000", hatchWidth: 1.2,
    shadow: false, grid: "floor", gridColor: "#000000", gridAlpha: 0.22, texture: 0, water: "#cfe3ee", text: "#000000", font: "Georgia, serif" },
  plano: { ...FLAT, name: "Plano azul", bg: "#1b3a63", floor: "#24497a", wall: "#e9f2ff", wallWidth: 0.1, hatch: false, hatchColor: "#e9f2ff", hatchWidth: 0.8,
    shadow: false, grid: "all", gridColor: "#e9f2ff", gridAlpha: 0.22, texture: 0, water: "#3a6ea8", text: "#e9f2ff", font: "Courier New, monospace" },
  bosque: { ...REAL, wallMat: "wood", ground: "forest", floorMat: "planks", pathMat: "dirt", name: "Bosque", bg: "#3f5a31", floor: "#b39b72", wall: "#3a2a18", wallWidth: 0.2, hatch: false, hatchColor: "#24361d", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d2a16", gridAlpha: 0.14, texture: 0.16, water: "#3a6468", text: "#f5ecd6", font: "Georgia, serif" },
  casa: { ...REAL, wallMat: "wood", ground: "grass", floorMat: "planks", pathMat: "dirt", name: "Casa y taberna", bg: "#5f8a3c", floor: "#a77b4c", wall: "#2b1d12", wallWidth: 0.22, hatch: false, hatchColor: "#2b1d12", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d1409", gridAlpha: 0.12, texture: 0.1, water: "#3a6468", text: "#f5ecd6", font: "Georgia, serif" },
  castillo: { ...REAL, wallMat: "stone", ground: "grass", floorMat: "tiles", pathMat: "cobble", name: "Castillo", bg: "#5f8a3c", floor: "#b8b1a3", wall: "#262422", wallWidth: 0.42, hatch: false, hatchColor: "#262422", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1a1917", gridAlpha: 0.14, texture: 0.08, water: "#35606a", text: "#f5ecd6", font: "Georgia, serif" },
  barco: { ...REAL, wallMat: "wood", ground: "water", floorMat: "deck", pathMat: "planks", waterMotion: "sea", name: "Barco y mar", bg: "#2f6680", floor: "#9c8466", wall: "#3a2414", wallWidth: 0.2, hatch: false, hatchColor: "#1d3a4a", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#0f2a38", gridAlpha: 0.12, texture: 0.06, water: "#255d74", text: "#f5ecd6", font: "Georgia, serif" },
  costa: { ...REAL, wallMat: "wood", ground: "grass", floorMat: "planks", pathMat: "sand", waterMotion: "sea", name: "Costa", bg: "#5f8a3c", floor: "#a77b4c", wall: "#2b1d12", wallWidth: 0.2, hatch: false, hatchColor: "#2b1d12", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d2a16", gridAlpha: 0.12, texture: 0.08, water: "#2a6f82", text: "#f5ecd6", font: "Georgia, serif" },
  pradera: { ...REAL, wallMat: "wood", ground: "grass", floorMat: "planks", pathMat: "dirt", name: "Pradera", bg: "#6a9440", floor: "#a77b4c", wall: "#2b1d12", wallWidth: 0.2, hatch: false, hatchColor: "#2b1d12", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d2a16", gridAlpha: 0.12, texture: 0.08, water: "#3d6b70", text: "#f5ecd6", font: "Georgia, serif" },
  volcan: { ...REAL, wallMat: "stone", ground: "basalt", floorMat: "basalt", pathMat: "ash", waterMotion: "still", name: "Volcán", bg: "#2c2a29", floor: "#3a3532", wall: "#141110", wallWidth: 0.3, hatch: false, hatchColor: "#141110", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#000000", gridAlpha: 0.16, texture: 0.08, water: "#3f5f6a", text: "#f5ecd6", font: "Georgia, serif" },
  pantano: { ...REAL, wallMat: "wood", ground: "mud", floorMat: "planks", pathMat: "planks", waterMotion: "swamp", name: "Pantano", bg: "#4a4630", floor: "#7d6a4a", wall: "#1f1a10", wallWidth: 0.18, hatch: false, hatchColor: "#1f1a10", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#14120a", gridAlpha: 0.14, texture: 0.1, water: "#3a4a2a", text: "#efe6c8", font: "Georgia, serif" }
};
/* Materiales: de qué está hecho un suelo, un terreno o un camino. Los dibuja
   forja-draw.js; aquí solo están los nombres y para qué sirve cada uno. */
export const MATERIALS = {
  planks: { name: "Tablones", for: ["floor", "area", "path"] },
  deck: { name: "Cubierta de barco", for: ["floor", "area"] },
  flagstone: { name: "Losas de piedra", for: ["floor", "area"] },
  tiles: { name: "Baldosas", for: ["floor", "area"] },
  cobble: { name: "Adoquines", for: ["floor", "area", "path", "ground"] },
  carpet: { name: "Alfombra", for: ["floor", "area"] },
  cave: { name: "Roca de cueva", for: ["floor", "area"] },
  dirt: { name: "Tierra", for: ["floor", "area", "path", "ground"] },
  grass: { name: "Hierba", for: ["area", "ground", "path"] },
  forest: { name: "Sotobosque", for: ["area", "ground"] },
  sand: { name: "Arena", for: ["floor", "area", "path", "ground"] },
  rock: { name: "Roca", for: ["area", "ground"] },
  snow: { name: "Nieve", for: ["floor", "area", "ground", "path"] },
  mud: { name: "Barro", for: ["area", "ground", "path"] },
  ash: { name: "Ceniza y tierra quemada", for: ["area", "ground", "path"] },
  basalt: { name: "Roca volcánica", for: ["floor", "area", "ground"] },
  lava: { name: "Lava", for: ["area", "path"] },
  water: { name: "Agua (mar)", for: ["ground"] },
  river: { name: "Río (agua que corre)", for: ["path"] }
};
export const matsFor = use => Object.entries(MATERIALS).filter(([, m]) => m.for.includes(use)).map(([k, m]) => [k, m.name]);
const matOk = (v, use) => (MATERIALS[v] && MATERIALS[v].for.includes(use) ? v : "");
export const FX_AREAS = { fog: "Niebla", mist: "Bruma", smoke: "Humo" };
export const WALL_MATS = { stone: "Piedra", wood: "Madera", rock: "Roca viva" };
export const LIGHT_ANIMS = { steady: "Fija", fire: "Fuego (titila)", pulse: "Magia (late)" };
export const styleOf = d => ({ ...STYLES.pergamino, ...(STYLES[d.style && d.style.preset] || {}), ...((d.style && d.style.custom) || {}) });
/* El material que de verdad lleva una pieza: el suyo o el del estilo */
export const floorMatOf = (it, st) => it.mat || st.floorMat;
export const pathMatOf = (it, st) => it.mat || "";

/* ---------- El plano ---------- */
export const uidF = () => Math.random().toString(36).slice(2, 10);

export function newDesign({ cols = 28, rows = 18, preset = "mazmorra", scene = "", atmos } = {}) {
  return {
    v: DESIGN_VERSION, cols, rows, scene, base: null, atmos: normalizeAtmos(atmos),
    style: { preset, custom: {} },
    layers: [
      { id: uidF(), name: "Suelo y paredes", visible: true, locked: false, opacity: 1, items: [] },
      { id: uidF(), name: "Objetos", visible: true, locked: false, opacity: 1, items: [] },
      { id: uidF(), name: "Textos", visible: true, locked: false, opacity: 1, items: [] }
    ]
  };
}

const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const clampN = (v, a, b) => Math.max(a, Math.min(b, v));
const pts = (list, max = 600) => (Array.isArray(list) ? list : []).slice(0, max)
  .filter(p => Array.isArray(p) && Number.isFinite(+p[0]) && Number.isFinite(+p[1]))
  .map(p => [Math.round(+p[0] * 1000) / 1000, Math.round(+p[1] * 1000) / 1000]);

/* El nombre de una imagen subida a la mesa; un proyecto ajeno no puede traer la
   dirección de otro sitio */
const ownImage = v => (/^[\w-]{1,80}\.[a-z0-9]{2,5}$/.test(v) ? v : "");

/* El fondo fotográfico: un escenario de la biblioteca (scene) o una imagen
   propia (img, el archivo subido), en casillas, con su espejo y sus ajustes de
   color. sun es hacia dónde caen las sombras de la foto y cuánto se alargan,
   para que las de los objetos que se pongan encima vayan igual. */
export function normalizeBase(raw, cols, rows) {
  if (!raw || typeof raw !== "object") return null;
  const scene = /^[a-z]{2,20}$/.test(raw.scene) ? raw.scene : "", img = scene ? "" : ownImage(raw.img);
  if (!scene && !img) return null;
  const sun = Array.isArray(raw.sun) && raw.sun.length === 3 ? raw.sun.map(v => clampN(num(v), -3, 3)) : null;
  return { scene, img, x: num(raw.x), y: num(raw.y), w: clampN(num(raw.w, cols), 1, 300), h: clampN(num(raw.h, rows), 1, 300),
    flipX: !!raw.flipX, flipY: !!raw.flipY, sun, ...normalizeTint(raw) };
}
/* Tono (grados), saturación, brillo, contraste y opacidad */
export const normalizeTint = raw => ({ hue: clampN(num(raw.hue), -180, 180), sat: clampN(num(raw.sat, 1), 0, 2), bri: clampN(num(raw.bri, 1), 0.2, 2),
  con: clampN(num(raw.con, 1), 0.3, 2), alpha: clampN(num(raw.alpha, 1), 0.1, 1) });

export const SHAPES = ["rect", "ellipse", "poly", "cells", "cave"];
export const DOOR_KINDS = ["door", "open", "double", "secret", "portcullis", "arch", "window"];

/* Las piezas que cuentan: ni las ocultas ni las de capas ocultas */
export const shownItems = design => design.layers.filter(l => l.visible).flatMap(l => l.items.filter(it => !it.hidden));

/* Deja una pieza en forma, venga de donde venga (un archivo, el portapapeles) */
export function normalizeItem(raw = {}) {
  /* ghost: el muro, la puerta o la luz que ya está en la foto de fondo. No se
     pinta, pero en Mesa cuenta como cualquier otro. */
  const base = { id: String(raw.id || uidF()).slice(0, 20), type: raw.type, ...(raw.hidden ? { hidden: true } : {}),
    ...(raw.ghost && ["wall", "door", "light"].includes(raw.type) ? { ghost: true } : {}) };
  switch (raw.type) {
    case "floor": case "water": case "area":
      return {
        ...base, shape: SHAPES.includes(raw.shape) ? raw.shape : "rect", op: raw.op === "cut" ? "cut" : "add",
        ...(raw.type === "water" ? {} : { mat: matOk(raw.mat, raw.type === "area" ? "area" : "floor") || (raw.type === "area" ? "grass" : "") }),
        x: num(raw.x), y: num(raw.y), w: Math.max(0.1, num(raw.w, 1)), h: Math.max(0.1, num(raw.h, 1)),
        r: Math.max(0, num(raw.r)), rough: clampN(num(raw.rough), 0, 1), seed: Math.trunc(num(raw.seed, 1)) || 1,
        smooth: !!raw.smooth, radius: clampN(num(raw.radius, 1), 0.2, 12),
        points: pts(raw.points, 2000),
        cells: (Array.isArray(raw.cells) ? raw.cells : []).filter(k => /^-?\d+,-?\d+$/.test(k)).slice(0, 20000)
      };
    case "wall":
      return { ...base, kind: raw.kind === "window" ? "window" : "wall", points: pts(raw.points), smooth: !!raw.smooth };
    case "door":
      return { ...base, kind: DOOR_KINDS.includes(raw.kind) ? raw.kind : "door",
        x1: num(raw.x1), y1: num(raw.y1), x2: num(raw.x2, 1), y2: num(raw.y2) };
    case "prop":
      return { ...base, kind: String(raw.kind || "barrel").slice(0, 24), x: num(raw.x), y: num(raw.y),
        rot: num(raw.rot) % 360, scale: clampN(num(raw.scale, 1), 0.1, 40), color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "",
        flip: !!raw.flip, tone: clampN(num(raw.tone), -1, 1), ...normalizeTint(raw),
        ...(raw.kind === "img" ? { img: ownImage(raw.img), name: String(raw.name || "").slice(0, 60), ar: clampN(num(raw.ar, 1), 0.05, 20) } : {}) };
    case "text":
      return { ...base, text: String(raw.text || "").slice(0, 120), x: num(raw.x), y: num(raw.y), size: clampN(num(raw.size, 0.7), 0.2, 6),
        color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "", align: ["left", "center", "right"].includes(raw.align) ? raw.align : "center",
        rot: num(raw.rot) % 360, bold: !!raw.bold, shadow: raw.shadow !== false, font: ["serif", "sans", "mono", "hand"].includes(raw.font) ? raw.font : "serif" };
    case "light":
      return { ...base, x: num(raw.x), y: num(raw.y), radius: clampN(num(raw.radius, 4), 0.5, 30), dim: clampN(num(raw.dim, 0), 0, 30),
        color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "#ffcf7a", anim: LIGHT_ANIMS[raw.anim] ? raw.anim : "steady" };
    case "path":
      return { ...base, points: pts(raw.points), width: clampN(num(raw.width, 1), 0.1, 6), color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "#8a6d45",
        dashed: !!raw.dashed, smooth: raw.smooth !== false, mat: matOk(raw.mat, "path") };
    case "fx":
      return { ...base, kind: FX_AREAS[raw.kind] ? raw.kind : "fog", shape: raw.shape === "rect" ? "rect" : "ellipse",
        x: num(raw.x), y: num(raw.y), w: Math.max(0.5, num(raw.w, 4)), h: Math.max(0.5, num(raw.h, 4)),
        density: clampN(num(raw.density, 0.6), 0.05, 1), speed: clampN(num(raw.speed, 1), 0, 4),
        color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "" };
  }
  return null;
}

export function normalizeDesign(raw = {}) {
  const d = newDesign({ cols: clampN(Math.trunc(num(raw.cols, 28)), 5, 150), rows: clampN(Math.trunc(num(raw.rows, 18)), 5, 150) });
  d.scene = typeof raw.scene === "string" ? raw.scene.slice(0, 20) : "";
  d.base = normalizeBase(raw.base, d.cols, d.rows);
  d.atmos = normalizeAtmos(raw.atmos);
  d.style = { preset: STYLES[raw.style && raw.style.preset] ? raw.style.preset : "pergamino",
    custom: raw.style && typeof raw.style.custom === "object" && raw.style.custom ? { ...raw.style.custom } : {} };
  if (Array.isArray(raw.layers) && raw.layers.length) {
    let total = 0;
    d.layers = raw.layers.slice(0, 24).map(l => ({
      id: String(l.id || uidF()).slice(0, 20), name: String(l.name || "Capa").slice(0, 40),
      visible: l.visible !== false, locked: !!l.locked, opacity: clampN(num(l.opacity, 1), 0, 1),
      items: (Array.isArray(l.items) ? l.items : []).map(normalizeItem).filter(Boolean).filter(() => ++total <= MAX_ITEMS)
    }));
  }
  return d;
}

/* ---------- Curvas suaves ----------
   Catmull-Rom: pasa por los puntos que se pusieron, con curva entre ellos */
export function smoothPath(points, closed = false, steps = 6) {
  if (points.length < 3) return points.slice();
  const out = [], n = points.length;
  const P = i => closed ? points[(i + n) % n] : points[Math.max(0, Math.min(n - 1, i))];
  const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(k => 0.5 * (2 * p1[k] + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3)));
    }
  }
  if (!closed) out.push(points[n - 1]);
  return out;
}

/* ---------- Distancia con signo a cada forma (negativo = dentro) ---------- */
function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? clampN(((px - a[0]) * dx + (py - a[1]) * dy) / L, 0, 1) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}
export function insidePoly(poly, x, y) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/* El polígono de verdad de una pieza (con la curva hecha si es suave) */
const polyCache = new WeakMap();
export function polyOf(it) {
  let p = polyCache.get(it);
  if (!p) { p = it.smooth ? smoothPath(it.points, true, 8) : it.points; polyCache.set(it, p); }
  return p;
}
function sdf(it, x, y) {
  switch (it.shape) {
    case "rect": {
      const cx = it.x + it.w / 2, cy = it.y + it.h / 2, r = Math.min(it.r, it.w / 2, it.h / 2);
      const qx = Math.abs(x - cx) - (it.w / 2 - r), qy = Math.abs(y - cy) - (it.h / 2 - r);
      return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
    }
    case "ellipse": {
      const rx = it.w / 2, ry = it.h / 2, cx = it.x + rx, cy = it.y + ry;
      return (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
    }
    case "poly": {
      const poly = polyOf(it);
      if (poly.length < 3) return 1;
      let d = Infinity;
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDist(x, y, poly[j], poly[i]));
      return insidePoly(poly, x, y) ? -d : d;
    }
    case "cave": {
      const p = it.points;
      if (!p.length) return 1;
      let d = p.length === 1 ? Math.hypot(x - p[0][0], y - p[0][1]) : Infinity;
      for (let i = 1; i < p.length; i++) d = Math.min(d, segDist(x, y, p[i - 1], p[i]));
      return d - it.radius;
    }
  }
  return 1;
}
/* Caja de una pieza, en casillas, con margen para la rugosidad */
export function boundsOf(it) {
  if (it.type === "door") return { x: Math.min(it.x1, it.x2) - 0.3, y: Math.min(it.y1, it.y2) - 0.3, w: Math.abs(it.x2 - it.x1) + 0.6, h: Math.abs(it.y2 - it.y1) + 0.6 };
  if (it.type === "prop" && it.kind === "img") { const a = it.rot * Math.PI / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a)), h = it.scale / it.ar, w = it.scale * c + h * s, t = it.scale * s + h * c; return { x: it.x - w / 2, y: it.y - t / 2, w, h: t }; }
  if (it.type === "prop") { const s = 0.5 * it.scale + 0.1; return { x: it.x - s, y: it.y - s, w: 2 * s, h: 2 * s }; }
  if (it.type === "light") return { x: it.x - 0.4, y: it.y - 0.4, w: 0.8, h: 0.8 };
  if (it.type === "text") { const w = Math.max(1, it.text.length * it.size * 0.55); return { x: it.x - (it.align === "center" ? w / 2 : it.align === "right" ? w : 0), y: it.y - it.size * 0.8, w, h: it.size * 1.1 }; }
  if (it.type === "wall" || it.type === "path" || (it.points && it.points.length && it.shape !== "cells" && it.shape !== "rect" && it.shape !== "ellipse")) {
    const p = it.type === "floor" || it.type === "water" || it.type === "area" ? (it.shape === "cave" ? it.points : polyOf(it)) : it.points;
    if (!p.length) return { x: 0, y: 0, w: 0, h: 0 };
    const pad = (it.shape === "cave" ? it.radius : 0) + (it.rough || 0) * 0.6 + (it.width || 0) / 2;
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    return { x: Math.min(...xs) - pad, y: Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + 2 * pad, h: Math.max(...ys) - Math.min(...ys) + 2 * pad };
  }
  if (it.shape === "cells") {
    if (!it.cells.length) return { x: 0, y: 0, w: 0, h: 0 };
    const c = it.cells.map(k => k.split(",").map(Number));
    const xs = c.map(q => q[0]), ys = c.map(q => q[1]);
    return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs) + 1, h: Math.max(...ys) - Math.min(...ys) + 1 };
  }
  const pad = (it.rough || 0) * 0.6;
  return { x: it.x - pad, y: it.y - pad, w: it.w + 2 * pad, h: it.h + 2 * pad };
}

/* ¿Este punto (en casillas) está dentro de la pieza de suelo o agua? */
export function insideItem(it, x, y) {
  if (it.shape === "cells") return it.cells.includes(Math.floor(x) + "," + Math.floor(y));
  /* Sin rugosidad basta con saber si está dentro: mucho más rápido en polígonos largos */
  if (!it.rough && it.shape === "poly") { const p = polyOf(it); return p.length > 2 && insidePoly(p, x, y); }
  const d = sdf(it, x, y);
  if (!it.rough) return d <= 0;
  return d <= it.rough * 0.45 * fbm(x * 1.1, y * 1.1, it.seed);
}

/* ---------- Rasterizar: qué es suelo y qué es agua ---------- */
export function rasterize(design) {
  const W = design.cols * SUB, H = design.rows * SUB;
  const floor = new Uint8Array(W * H), water = new Uint8Array(W * H), land = new Uint8Array(W * H);
  for (const layer of design.layers) {
    if (!layer.visible) continue;
    for (const it of layer.items) {
      if (it.type !== "floor" && it.type !== "water" && it.type !== "area") continue;
      const mask = it.type === "floor" ? floor : it.type === "water" ? water : land;
      const v = it.op === "cut" ? 0 : 1;
      if (it.shape === "cells") {
        for (const k of it.cells) {
          const [cx, cy] = k.split(",").map(Number);
          if (cx < 0 || cy < 0 || cx >= design.cols || cy >= design.rows) continue;
          for (let j = 0; j < SUB; j++) mask.fill(v, (cy * SUB + j) * W + cx * SUB, (cy * SUB + j) * W + cx * SUB + SUB);
        }
        continue;
      }
      const b = boundsOf(it);
      const i0 = Math.max(0, Math.floor(b.x * SUB)), i1 = Math.min(W - 1, Math.ceil((b.x + b.w) * SUB));
      const j0 = Math.max(0, Math.floor(b.y * SUB)), j1 = Math.min(H - 1, Math.ceil((b.y + b.h) * SUB));
      for (let j = j0; j <= j1; j++) {
        const y = (j + 0.5) / SUB;
        for (let i = i0; i <= i1; i++) {
          if (insideItem(it, (i + 0.5) / SUB, y)) mask[j * W + i] = v;
        }
      }
    }
  }
  return { W, H, floor, water, land };
}

/* Los contornos de una sola pieza (con su rugosidad), para pintarla con su
   material. Se guardan mientras la pieza no cambie. */
const loopsCache = new WeakMap();
export function itemLoops(it, cols, rows) {
  const hit = loopsCache.get(it);
  if (hit && hit.cols === cols && hit.rows === rows) return hit.loops;
  const one = { cols, rows, layers: [{ visible: true, items: [{ ...it, type: "floor", op: "add" }] }] };
  const r = rasterize(one);
  const loops = contours(r.floor, r.W, r.H).map(l => (it.rough || it.shape === "ellipse" || it.shape === "cave" ? softLoop(l, 0.14) : simplifyLoop(l, 0.03))).filter(l => l.length > 2);
  loopsCache.set(it, { cols, rows, loops });
  return loops;
}

/* ---------- Contornos (marching squares) ----------
   Devuelve lazos cerrados en casillas. Cada tramo deja el dentro al mismo
   lado, así se encadenan sin ambigüedad. */
const EDGE = { T: [0.5, 0], R: [1, 0.5], B: [0.5, 1], L: [0, 0.5] };
const CASES = {
  1: [["L", "B", "d"]], 2: [["B", "R", "c"]], 3: [["L", "R", "d"]], 4: [["T", "R", "b"]],
  5: [["T", "R", "b"], ["B", "L", "d"]], 6: [["T", "B", "b"]], 7: [["L", "T", "b"]],
  8: [["L", "T", "a"]], 9: [["T", "B", "a"]], 10: [["L", "T", "a"], ["B", "R", "c"]], 11: [["T", "R", "a"]],
  12: [["L", "R", "a"]], 13: [["B", "R", "a"]], 14: [["L", "B", "a"]]
};
const CORNER = { a: [0, 0], b: [1, 0], c: [1, 1], d: [0, 1] };
export function contours(mask, W, H) {
  const at = (i, j) => (i < 0 || j < 0 || i >= W || j >= H ? 0 : mask[j * W + i]);
  const next = new Map();       // inicio -> tramo
  const key = (x, y) => Math.round(x * 2) + "," + Math.round(y * 2);
  for (let j = -1; j < H; j++) {
    for (let i = -1; i < W; i++) {
      const idx = at(i, j) * 8 + at(i + 1, j) * 4 + at(i + 1, j + 1) * 2 + at(i, j + 1);
      const segs = CASES[idx];
      if (!segs) continue;
      for (const [e1, e2, corner] of segs) {
        let A = [i + EDGE[e1][0], j + EDGE[e1][1]], B = [i + EDGE[e2][0], j + EDGE[e2][1]];
        const P = [i + CORNER[corner][0], j + CORNER[corner][1]];
        if ((B[0] - A[0]) * (P[1] - A[1]) - (B[1] - A[1]) * (P[0] - A[0]) < 0) [A, B] = [B, A];
        next.set(key(A[0], A[1]), { A, B });
      }
    }
  }
  const loops = [];
  const used = new Set();
  for (const [k0, s0] of next) {
    if (used.has(k0)) continue;
    const loop = [];
    let k = k0, s = s0;
    while (s && !used.has(k)) {
      used.add(k);
      loop.push(s.A);
      k = key(s.B[0], s.B[1]);
      s = next.get(k);
    }
    if (loop.length > 2) loops.push(loop.map(([x, y]) => [(x + 0.5) / SUB, (y + 0.5) / SUB]));
  }
  return loops;
}

/* Ramer-Douglas-Peucker sobre un lazo cerrado */
function rdp(points, eps) {
  if (points.length < 3) return points.slice();
  let max = 0, idx = 0;
  const a = points[0], b = points[points.length - 1];
  for (let i = 1; i < points.length - 1; i++) {
    const d = segDist(points[i][0], points[i][1], a, b);
    if (d > max) { max = d; idx = i; }
  }
  if (max <= eps) return [a, b];
  return [...rdp(points.slice(0, idx + 1), eps).slice(0, -1), ...rdp(points.slice(idx), eps)];
}
export function simplifyLoop(loop, eps = 0.06) {
  if (loop.length < 4) return loop.slice();
  /* Se parte por el punto más lejano del primero, para no perder esquinas */
  let far = 0, fd = -1;
  for (let i = 0; i < loop.length; i++) { const d = Math.hypot(loop[i][0] - loop[0][0], loop[i][1] - loop[0][1]); if (d > fd) { fd = d; far = i; } }
  const pass = (l, e) => { const A = rdp(l.slice(0, far2(l) + 1), e), B = rdp([...l.slice(far2(l)), l[0]], e); return [...A.slice(0, -1), ...B.slice(0, -1)]; };
  /* Primero se juntan los puntos en línea, luego se cuadran las esquinas y
     solo después se simplifica de verdad: si no, la simplificación se come
     la esquina antes de poder cuadrarla */
  const fine = sharpen(pass(loop, 0.01));
  return (fine.length > 3 ? pass(fine, eps) : fine).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}
const far2 = l => { let far = 0, fd = -1; for (let i = 0; i < l.length; i++) { const d = Math.hypot(l[i][0] - l[0][0], l[i][1] - l[0][1]); if (d > fd) { fd = d; far = i; } } return far; };
/* El muestreo deja las esquinas achaflanadas en un pelo (1/16 de casilla):
   un tramo tan corto se cambia por el cruce de los dos lados de al lado, y
   la esquina vuelve a ser una esquina. */
function sharpen(loop, tiny = 0.16) {
  let p = loop.slice();
  for (let pass = 0; pass < 2 && p.length > 4; pass++) {
    const out = [];
    const n = p.length;
    const skip = new Set();
    for (let i = 0; i < n; i++) {
      if (skip.has(i)) continue;
      const a = p[(i - 1 + n) % n], b = p[i], c = p[(i + 1) % n], d = p[(i + 2) % n];
      /* Solo en una esquina de verdad (los lados de al lado giran más de 60°):
         en un círculo los tramos cortos son la curva, y se quedan */
      const u = [b[0] - a[0], b[1] - a[1]], v = [d[0] - c[0], d[1] - c[1]];
      const cos = (u[0] * v[0] + u[1] * v[1]) / ((Math.hypot(...u) * Math.hypot(...v)) || 1);
      if (Math.hypot(c[0] - b[0], c[1] - b[1]) < tiny && cos < 0.5 && !skip.has((i + 1) % n)) {
        const X = cross(a, b, c, d);
        if (X && Math.hypot(X[0] - b[0], X[1] - b[1]) < tiny * 1.5) { out.push(X); skip.add((i + 1) % n); continue; }
      }
      out.push(b);
    }
    if (skip.has(0) && out.length) out.shift();
    p = out;
  }
  return p;
}
function cross(a, b, c, d) {
  const x1 = b[0] - a[0], y1 = b[1] - a[1], x2 = d[0] - c[0], y2 = d[1] - c[1];
  const den = x1 * y2 - y1 * x2;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * y2 - (c[1] - a[1]) * x2) / den;
  return [a[0] + t * x1, a[1] + t * y1];
}

/* Una orilla o una zona natural: sin escalones del muestreo. Se simplifica
   sin cuadrar esquinas y se redondea (Chaikin). */
export function softLoop(loop, eps = 0.09, size = null) {
  if (loop.length < 4) return loop.slice();
  let p = rdp([...loop, loop[0]], eps).slice(0, -1);
  if (p.length < 3) p = loop.slice();
  /* Lo que toca el borde del plano sigue más allá: si no, al suavizar se
     redondea la esquina y asoma el terreno */
  if (size) p = p.map(q => q.map((v, i) => v < 0.1 ? -1 : v > size[i] - 0.1 ? size[i] + 1 : v));
  /* Los lados largos, a trozos: la curva se queda en la esquina */
  p = p.flatMap((a, i) => { const b = p[(i + 1) % p.length], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5); return Array.from({ length: Math.max(1, n) }, (_, k) => [a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); });
  for (let k = 0; k < 2; k++) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = out;
  }
  p = rdp([...p, p[0]], 0.015).slice(0, -1);
  return p.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}

/* El plano entero, ya calculado: lazos del suelo y del agua. Se guarda para
   no repetirlo mientras no cambie. */
const solved = new WeakMap();
export function solve(design) {
  let s = solved.get(design);
  if (s) return s;
  const r = rasterize(design);
  const floorLoops = contours(r.floor, r.W, r.H).map(l => simplifyLoop(l)).filter(l => l.length > 2);
  const waterLoops = contours(r.water, r.W, r.H).map(l => softLoop(l, 0.17, [design.cols, design.rows])).filter(l => l.length > 2);
  s = { ...r, floorLoops, waterLoops };
  /* La tierra firme (terreno y salas), solo si hace falta: sobre un mar de
     fondo, su contorno es la orilla */
  if (styleOf(design).ground === "water") {
    const both = new Uint8Array(r.W * r.H);
    for (let i = 0; i < both.length; i++) both[i] = (r.floor[i] || r.land[i]) && !r.water[i] ? 1 : 0;
    s.landLoops = contours(both, r.W, r.H).map(l => softLoop(l, 0.17, [design.cols, design.rows])).filter(l => l.length > 2);
    /* La orilla de verdad (playa, isla) y el casco de un barco, que solo chapotea */
    for (let i = 0; i < both.length; i++) both[i] = r.land[i] && !r.water[i] && !r.floor[i] ? 1 : 0;
    s.shoreLoops = contours(both, r.W, r.H).map(l => softLoop(l, 0.17, [design.cols, design.rows])).filter(l => l.length > 2);
  } else { s.landLoops = []; s.shoreLoops = []; }
  solved.set(design, s);
  return s;
}

/* ¿Hay suelo en esta casilla? (en su centro) */
export function floorAt(design, x, y) {
  const s = solve(design);
  const i = Math.floor(x * SUB), j = Math.floor(y * SUB);
  return i >= 0 && j >= 0 && i < s.W && j < s.H && !!s.floor[j * s.W + i];
}

/* ---------- Puertas que cortan paredes ---------- */
/* Quita de un trazo lo que pasa por el hueco de una puerta (de A a B) */
function cutPolyline(line, A, B, tol = 0.22) {
  const dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy) || 1;
  const gap = p => {
    const t = ((p[0] - A[0]) * dx + (p[1] - A[1]) * dy) / (L * L);
    return t > -0.02 && t < 1.02 && segDist(p[0], p[1], A, B) < tol;
  };
  /* Se densifica para que el hueco caiga bien aunque el trazo sea largo */
  const dense = [];
  for (let i = 0; i < line.length; i++) {
    if (i) {
      const a = line[i - 1], b = line[i], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.1);
      for (let k = 1; k < n; k++) dense.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n, true]);
    }
    dense.push([line[i][0], line[i][1], false]);
  }
  const runs = [];
  let cur = [];
  for (const p of dense) {
    if (gap(p)) { if (cur.length > 1) runs.push(cur); cur = []; continue; }
    cur.push(p);
  }
  if (cur.length > 1) runs.push(cur);
  /* Fuera de los puntos de relleno, se queda la forma original */
  return runs.map(r => r.filter((p, i) => !p[2] || i === 0 || i === r.length - 1).map(p => [Math.round(p[0] * 100) / 100, Math.round(p[1] * 100) / 100]))
    .filter(r => r.length > 1);
}

/* Trozos de 400 puntos como mucho (lo que admite un muro libre de Mesa) */
function chunk(line, max = 380) {
  if (line.length <= max) return [line];
  const out = [];
  for (let i = 0; i < line.length - 1; i += max - 1) out.push(line.slice(i, i + max));
  return out;
}

const DOOR_TYPE = { door: "door", double: "door", portcullis: "door", open: "doorOpen", arch: null, secret: "wall", window: "window" };

/* Las paredes: el borde del suelo y los muros sueltos, con el hueco de esas
   puertas ya cortado */
function wallLines(design, items, doors) {
  let lines = solve(design).floorLoops.map(l => [...l, l[0]]);
  for (const it of items) if (it.type === "wall" && it.kind !== "window" && it.points.length > 1) lines.push(it.smooth ? smoothPath(it.points, false, 6) : it.points);
  for (const d of doors) lines = lines.flatMap(l => cutPolyline(l, [d.x1, d.y1], [d.x2, d.y2]));
  return lines;
}

/* Lo que el plano le da a Mesa: muros libres (paredes, puertas, ventanas) y
   las casillas de luz si se quiere. */
export function toMesa(design, { lights = false } = {}) {
  const items = shownItems(design), walls = [];
  for (const it of items) if (it.type === "wall" && it.kind === "window" && it.points.length > 1) walls.push({ type: "window", points: it.smooth ? smoothPath(it.points, false, 6) : it.points });
  const doors = items.filter(it => it.type === "door");
  for (const d of doors) if (DOOR_TYPE[d.kind]) walls.push({ type: DOOR_TYPE[d.kind], points: [[d.x1, d.y1], [d.x2, d.y2]] });
  for (const l of wallLines(design, items, doors)) for (const c of chunk(l)) walls.push({ type: "wall", points: c });
  const cells = {};
  if (lights) {
    for (const it of items.filter(i => i.type === "light")) {
      const r = it.radius;
      for (let y = Math.floor(it.y - r); y <= Math.ceil(it.y + r); y++) for (let x = Math.floor(it.x - r); x <= Math.ceil(it.x + r); x++) {
        if (x < 0 || y < 0 || x >= design.cols || y >= design.rows) continue;
        if (Math.hypot(x + 0.5 - it.x, y + 0.5 - it.y) <= r) cells[x + "," + y] = "lit";
      }
    }
  }
  return { walls, cells };
}

/* ---------- Hasta dónde llega una luz ----------
   Lo que se ve desde (x, y) a r casillas, con los muros y las puertas
   cerradas por medio (por una ventana o un vano sí pasa). Es un polígono, o
   null si no hay nada que la pare. Una puerta secreta es pared, como en los
   muros que se dan a Mesa: la luz no la delata. */
const lightWalls = new WeakMap();
function wallsForLight(design) {
  let segs = lightWalls.get(design);
  if (segs) return segs;
  /* Solo se cortan los huecos por los que pasa: junto a una puerta cerrada el
     muro sigue entero y no queda rendija */
  const items = shownItems(design), doors = items.filter(it => it.type === "door");
  const open = d => ["doorOpen", "window"].includes(DOOR_TYPE[d.kind]) || !DOOR_TYPE[d.kind];
  const lines = [...wallLines(design, items, doors.filter(open)), ...doors.filter(d => !open(d)).map(d => [[d.x1, d.y1], [d.x2, d.y2]])];
  segs = lines.flatMap(p => p.slice(1).map((q, i) => [p[i], q]));
  lightWalls.set(design, segs);
  return segs;
}
export function lightPoly(design, x, y, r, max = Infinity) {
  const segs = wallsForLight(design).filter(([a, b]) => segDist(x, y, a, b) < r);
  if (!segs.length) return null;
  /* Una luz pegada al muro (una chimenea, un farol colgado) alumbra desde el
     lado de la sala */
  for (const [a, b] of segs) {
    if (segDist(x, y, a, b) > 0.1) continue;
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / L * 0.2, ny = (b[0] - a[0]) / L * 0.2;
    const k = floorAt(design, x + nx, y + ny) ? 1 : -1;
    x += nx * k; y += ny * k;
    break;
  }
  const angles = [];
  for (let i = 0; i < 48; i++) angles.push(i / 48 * Math.PI * 2 - Math.PI);
  for (const s of segs) for (const [px, py] of s) {
    if (Math.hypot(px - x, py - y) > r) continue;
    const a = Math.atan2(py - y, px - x);
    angles.push(a - 1e-4, a, a + 1e-4);
  }
  angles.sort((a, b) => a - b);
  let poly = angles.map(a => {
    const dx = Math.cos(a), dy = Math.sin(a);
    let best = r;
    for (const [p, q] of segs) {
      const ex = q[0] - p[0], ey = q[1] - p[1], den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = ((p[0] - x) * ey - (p[1] - y) * ex) / den, u = ((p[0] - x) * dy - (p[1] - y) * dx) / den;
      if (t > 0 && t < best && u >= -1e-6 && u <= 1 + 1e-6) best = t;
    }
    return [x + dx * best, y + dy * best];
  });
  for (let eps = 0.02; eps < 1; eps *= 1.6) {
    poly = rdp([...poly, poly[0]], eps).slice(0, -1);
    if (poly.length <= max) break;
  }
  return poly.map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100]);
}

/* ---------- Efectos animados ----------
   Lo que se mueve en el plano, en el formato de mapfx.js: el agua y la
   marea, los ríos, el fuego de los objetos que arden y de las luces que
   titilan, y las zonas de niebla, bruma o humo. */
const FIRE_PROPS = { torch: [0.4, 1.4, -0.14], brazier: [0.7, 1.8, 0], campfire: [0.9, 2.2, 0], chandelier: [0, 1.6, 0], candelabra: [0, 1.3, 0], fireplace: [0.6, 2.4, 0.12], lantern: [0, 1.2, 0],
  candles: [0, 1.4, 0], candlestick: [0, 2, 0], oilLamp: [0, 2, 0], diyaLantern: [0, 2, 0], ironChandelier: [0, 2.6, 0], streetLamp: [0, 2.6, 0], forge: [0.4, 2, 0] };
/* Lo que brilla solo, con su color y su alcance: late como la magia */
const GLOW_PROPS = { crystals: ["#a78bff", 1.8], glowShrooms: ["#6fe3c8", 1.8], magicCircle: ["#8fb8ff", 1.1], portal: ["#b58bff", 1.4], crystalBall: ["#8fb8ff", 1.6], runestone: ["#7fd0ff", 1.3] };

/* Un contorno, sin los tramos que van por el borde del plano: allí no hay
   orilla, se acaba el dibujo */
export function shoreLines(loops, cols, rows, tol = 0.2) {
  const onEdge = (a, b) => (a[0] < tol && b[0] < tol) || (a[1] < tol && b[1] < tol)
    || (a[0] > cols - tol && b[0] > cols - tol) || (a[1] > rows - tol && b[1] > rows - tol);
  const out = [];
  for (const loop of loops) {
    const n = loop.length;
    const cut = [];
    for (let i = 0; i < n; i++) if (onEdge(loop[i], loop[(i + 1) % n])) cut.push(i);
    if (!cut.length) { out.push([...loop, loop[0]]); continue; }
    /* Se empieza justo después de un tramo de borde y se va cortando */
    let cur = [];
    for (let s = 1; s <= n; s++) {
      const i = (cut[0] + s) % n;
      cur.push(loop[i]);
      if (onEdge(loop[i], loop[(i + 1) % n])) { if (cur.length > 1) out.push(cur); cur = []; }
    }
    if (cur.length > 1) out.push(cur);
  }
  return out;
}

/* Lo que va a ras de suelo: el agua lo cubre */
const UNDERFOOT = new Set(["rug", "web", "x", "flowers", "grassTuft", "reeds", "fern", "pit", "trapdoor", "stairsDown", "mast", "chandelier"]);
/* La silueta de un objeto, más o menos: la barca, su casco; lo demás, un óvalo */
const HULL = [[0, -0.5], [0.13, -0.36], [0.22, -0.14], [0.23, 0.14], [0.17, 0.46], [-0.17, 0.46], [-0.23, 0.14], [-0.22, -0.14], [-0.13, -0.36]];
const ROUND = Array.from({ length: 12 }, (_, i) => [Math.cos(i / 12 * Math.PI * 2) * 0.38, Math.sin(i / 12 * Math.PI * 2) * 0.38]);
function propOutline(it) {
  const a = (it.rot || 0) * Math.PI / 180, c = Math.cos(a) * it.scale, s = Math.sin(a) * it.scale;
  return (it.kind === "boat" ? HULL : ROUND).map(([x, y]) => [Math.round((it.x + x * c - y * s) * 100) / 100, Math.round((it.y + x * s + y * c) * 100) / 100]);
}
function wetAt(design, x, y) {
  const s = solve(design), i = Math.floor(x * SUB), j = Math.floor(y * SUB), o = j * s.W + i;
  if (i < 0 || j < 0 || i >= s.W || j >= s.H) return false;
  if (s.water[o] || (styleOf(design).ground === "water" && !s.floor[o] && !s.land[o])) return true;
  return design.layers.some(l => l.visible && l.items.some(it => it.type === "path" && it.mat === "river" && it.points.some((p, k) => k && segDist(x, y, it.points[k - 1], p) < it.width / 2)));
}

export function fxOf(design) {
  const st = styleOf(design), s = solve(design), out = [];
  const items = shownItems(design);
  const rect = [[0, 0], [design.cols, 0], [design.cols, design.rows], [0, design.rows]];
  const mode = st.waterMotion || "still";
  if (st.ground === "water") {
    out.push({ k: "water", loops: [rect, ...s.landLoops], mode: mode === "still" ? "sea" : mode, color: st.water });
    if (mode !== "swamp") {
      const shore = shoreLines(s.shoreLoops, design.cols, design.rows), hull = shoreLines(s.floorLoops, design.cols, design.rows);
      if (shore.length) out.push({ k: "tide", loops: shore, color: "#ffffff", a: 1 });
      if (hull.length) out.push({ k: "tide", loops: hull, color: "#ffffff", a: 0.3 });
    }
  }
  if (s.waterLoops.length) {
    out.push({ k: "water", loops: s.waterLoops, mode, color: st.water });
    if (mode === "sea") {
      const lines = shoreLines(s.waterLoops, design.cols, design.rows);
      if (lines.length) out.push({ k: "tide", loops: lines, color: "#ffffff", a: 1 });
    }
  }
  /* Puentes y embarcaderos tapan el agua que pasa por debajo; los ríos de
     lava son una tira al rojo */
  const strip = it => {
    const line = it.smooth ? smoothPath(it.points, false, 6) : it.points, h = it.width / 2 + 0.05;
    const side = d => line.map((p, i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [Math.round((p[0] - (b[1] - a[1]) / L * d) * 100) / 100, Math.round((p[1] + (b[0] - a[0]) / L * d) * 100) / 100];
    });
    return [...side(h), ...side(-h).reverse()];
  };
  const lava = [];
  for (const it of items) {
    if (it.type === "path" && it.points.length > 1 && it.mat === "planks") out.push({ k: "cover", loops: [strip(it)] });
    if (it.type === "path" && it.points.length > 1 && it.mat === "lava") lava.push(strip(it));
    if (it.type === "area" && it.mat === "lava" && it.op !== "cut") lava.push(...itemLoops(it, design.cols, design.rows));
  }
  if (lava.length) out.push({ k: "lava", loops: lava });
  /* Una barca, una roca o la copa de un árbol quedan por encima del agua */
  if (out.some(f => f.k === "water") || items.some(it => it.mat === "river")) {
    const loops = items.filter(it => it.type === "prop" && !UNDERFOOT.has(it.kind)).map(propOutline).filter(l => l.some(([x, y]) => wetAt(design, x, y)));
    if (loops.length) out.push({ k: "cover", loops });
  }
  for (const it of items) {
    if (it.type === "path" && it.mat === "river" && it.points.length > 1) out.push({ k: "river", points: it.points, w: it.width, color: st.water });
    if (it.type === "prop" && FIRE_PROPS[it.kind] && FIRE_PROPS[it.kind][1]) {
      const [flame, glow, dy] = FIRE_PROPS[it.kind], a = (it.rot || 0) * Math.PI / 180, oy = dy * it.scale;
      out.push({ k: "fire", x: it.x - Math.sin(a) * oy, y: it.y + Math.cos(a) * oy, r: glow * Math.sqrt(it.scale), s: flame * it.scale, color: "#ffb057" });
    }
    if (it.type === "prop" && GLOW_PROPS[it.kind]) out.push({ k: "pulse", x: it.x, y: it.y, r: GLOW_PROPS[it.kind][1] * Math.sqrt(it.scale), color: GLOW_PROPS[it.kind][0] });
    if (it.type === "light") out.push({ k: { fire: "fire", pulse: "pulse" }[it.anim] || "lamp", x: it.x, y: it.y, r: it.radius, ...(it.anim === "fire" ? { s: 0 } : {}), ...(it.ghost ? { b: 1 } : {}), color: it.color });
    if (it.type === "fx") out.push({ k: it.kind, shape: it.shape, x: it.x, y: it.y, w: it.w, h: it.h, d: it.density, v: it.speed,
      color: it.color || (it.kind === "smoke" ? "#6f6a66" : it.kind === "mist" ? "#c9d6e3" : "#dfe4ea") });
  }
  /* La luz se para en los muros. m avisa de que nace dentro de una sala: es
     lo que recortan los aparatos que no conocen el polígono */
  for (const f of out) if (f.k === "fire" || f.k === "pulse" || f.k === "lamp") {
    if (floorAt(design, f.x, f.y)) f.m = 1;
    const poly = lightPoly(design, f.x, f.y, f.r * 1.15, 72);
    if (poly) f.p = poly;
  }
  if (out.some(f => f.m)) out.push({ k: "mask", loops: s.floorLoops });
  return out;
}

/* Las casillas que tapa una zona de niebla o de humo, por si se quiere que
   además estorbe la vista en Mesa */
export function fxCells(design) {
  const cells = {};
  for (const it of shownItems(design)) {
    if (it.type !== "fx") continue;
    for (let y = Math.floor(it.y); y < Math.ceil(it.y + it.h); y++) for (let x = Math.floor(it.x); x < Math.ceil(it.x + it.w); x++) {
      if (x < 0 || y < 0 || x >= design.cols || y >= design.rows) continue;
      if (it.shape === "ellipse" && Math.hypot((x + 0.5 - it.x - it.w / 2) / (it.w / 2), (y + 0.5 - it.y - it.h / 2) / (it.h / 2)) > 1) continue;
      cells[x + "," + y] = "fog";
    }
  }
  return cells;
}

/* ---------- Amueblar una sala ----------
   Lo que ocupa cada mueble a tamaño 1, en casillas: ancho y fondo. */
const BODY = {
  table: [1, 0.62], roundTable: [0.9, 0.9], bed: [0.76, 1.02], bookshelf: [0.96, 0.6], cabinet: [0.98, 0.64], fireplace: [1.05, 0.56], counter: [1.05, 0.55],
  chest: [0.8, 0.6], barrel: [0.74, 0.74], crate: [0.74, 0.74], weaponRack: [0.92, 0.8], altar: [1, 0.6], statue: [0.72, 0.66], throne: [0.62, 0.86],
  rug: [1.04, 0.68], lantern: [0.3, 0.36], candelabra: [0.46, 0.4], anvil: [0.82, 0.6], cauldron: [0.76, 0.7], bench: [1, 0.42], hayBale: [1, 0.72], sacks: [0.8, 0.76],
  bones: [0.7, 0.8], stairsUp: [1.02, 1], stairsDown: [1.02, 1], pillar: [0.84, 0.84], brazier: [0.66, 0.66], sarcophagus: [0.66, 1.02], coffin: [0.56, 1]
};
/* Coloca muebles sin que se pisen ni tapen una puerta. Con wall, de espaldas
   a una pared y pegados a ella; si no, por el medio. margin deja sitio
   alrededor (las sillas de una mesa) y run pone varios en fila. Devuelve la
   lista de lo que ha puesto: vacía si no cabe. */
export function furnisher(R, design, doors = []) {
  const gap = styleOf(design).wallWidth / 2 + 0.13, used = [];
  for (const d of doors) {
    const x0 = Math.min(d.x1, d.x2), y0 = Math.min(d.y1, d.y2), w = Math.abs(d.x2 - d.x1), h = Math.abs(d.y2 - d.y1);
    used.push(w > h ? { x: x0, y: y0 - 1.1, w, h: 2.2 } : { x: x0 - 1.1, y: y0, w: 2.2, h });
  }
  const free = b => used.every(u => b.x >= u.x + u.w || b.x + b.w <= u.x || b.y >= u.y + u.h || b.y + b.h <= u.y);
  const floor = (x, y) => floorAt(design, x, y);
  return (room, kind, { wall = false, rot, scale = 1, margin = 0.06, run = 1, flat = false } = {}) => {
    const [bw, bd] = BODY[kind] || [0.8, 0.8];
    for (let k = 0; k < 60; k++) {
      const side = Math.floor(R() * 4), turn = wall ? side * 90 : rot !== undefined ? rot : 0, across = turn % 180 !== 0;
      const w = (across ? bd : bw * run) * scale, h = (across ? bw * run : bd) * scale;
      const x0 = room.x + gap, y0 = room.y + gap, fx = room.w - gap * 2 - w, fy = room.h - gap * 2 - h;
      if (fx < 0 || fy < 0) continue;
      let x = x0 + R() * fx, y = y0 + R() * fy;
      if (wall) { if (side === 0) y = y0; else if (side === 1) x = x0 + fx; else if (side === 2) y = y0 + fy; else x = x0; }
      const box = { x: x - margin, y: y - margin, w: w + margin * 2, h: h + margin * 2 }, cx = x + w / 2, cy = y + h / 2;
      if (!free(box) || ![[x, y], [x + w, y], [x, y + h], [x + w, y + h]].every(p => floor(...p))) continue;
      if (!flat) used.push(box);
      return Array.from({ length: run }, (_, i) => {
        const o = (i - (run - 1) / 2) * bw * scale;
        return { type: "prop", kind, x: r2(cx + (across ? 0 : o)), y: r2(cy + (across ? o : 0)), rot: turn, scale };
      });
    }
    return [];
  };
}
const r2 = v => Math.round(v * 100) / 100;

/* ---------- Generador de mazmorras ----------
   Salas que no se pisan, unidas por pasillos (árbol mínimo y algún bucle),
   con puertas donde un pasillo estrecho entra en una sala. */
export const LAYOUTS = ["straight", "winding", "forking", "balanced"];
export function generate(opts = {}) {
  const o = {
    cols: 40, rows: 28, rooms: 8, roomMin: 3, roomMax: 8, corridor: 1, layout: "balanced",
    doors: 0.7, shape: "mixed", roughness: 0, seed: Math.floor(Math.random() * 1e9), props: true, ...opts
  };
  const R = rng(o.seed);
  const rint = (a, b) => a + Math.floor(R() * (b - a + 1));
  const rooms = [];
  for (let tries = 0; rooms.length < o.rooms && tries < o.rooms * 60; tries++) {
    const w = rint(o.roomMin, o.roomMax), h = rint(o.roomMin, Math.max(o.roomMin, Math.round(o.roomMax * 0.85)));
    const x = rint(1, Math.max(1, o.cols - w - 1)), y = rint(1, Math.max(1, o.rows - h - 1));
    if (x + w > o.cols - 1 || y + h > o.rows - 1) continue;
    if (rooms.some(r => x < r.x + r.w + 2 && x + w + 2 > r.x && y < r.y + r.h + 2 && y + h + 2 > r.y)) continue;
    rooms.push({ x, y, w, h, cx: x + Math.floor(w / 2), cy: y + Math.floor(h / 2) });
  }
  const items = [], doors = [], props = [];
  const shapeFor = () => o.shape === "mixed" ? ["square", "square", "rounded", "irregular"][rint(0, 3)] : o.shape;
  for (const r of rooms) {
    r.kind = shapeFor();
    const rough = o.roughness;
    if (r.kind === "rounded") {
      items.push(Math.abs(r.w - r.h) <= 1 && r.w >= 4
        ? { type: "floor", shape: "ellipse", x: r.x, y: r.y, w: r.w, h: r.h, rough, seed: rint(1, 1e6) }
        : { type: "floor", shape: "rect", x: r.x, y: r.y, w: r.w, h: r.h, r: Math.min(r.w, r.h) * 0.3, rough, seed: rint(1, 1e6) });
    } else if (r.kind === "irregular") {
      const n = 10, pts2 = [];
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2, j = 0.78 + R() * 0.3;
        pts2.push([r.x + r.w / 2 + Math.cos(a) * r.w / 2 * j, r.y + r.h / 2 + Math.sin(a) * r.h / 2 * j]);
      }
      items.push({ type: "floor", shape: "poly", points: pts2, smooth: true, rough: Math.max(rough, 0.25), seed: rint(1, 1e6) });
    } else {
      items.push({ type: "floor", shape: "rect", x: r.x, y: r.y, w: r.w, h: r.h, r: 0, rough, seed: rint(1, 1e6) });
    }
  }
  /* Árbol mínimo entre centros (Prim) */
  const links = [];
  if (rooms.length > 1) {
    const inTree = new Set([0]);
    while (inTree.size < rooms.length) {
      let best = null;
      for (const i of inTree) for (let j = 0; j < rooms.length; j++) {
        if (inTree.has(j)) continue;
        const d = Math.hypot(rooms[i].cx - rooms[j].cx, rooms[i].cy - rooms[j].cy);
        if (!best || d < best.d) best = { i, j, d };
      }
      inTree.add(best.j);
      links.push([best.i, best.j]);
    }
    const extra = { straight: 0, winding: 0.1, forking: 0.35, balanced: 0.2 }[o.layout] ?? 0.2;
    for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) {
      if (links.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) continue;
      const d = Math.hypot(rooms[i].cx - rooms[j].cx, rooms[i].cy - rooms[j].cy);
      if (d < Math.max(o.cols, o.rows) * 0.45 && R() < extra) links.push([i, j]);
    }
  }
  const cw = Math.max(1, Math.min(3, Math.round(o.corridor)));
  const leg = (x1, y1, x2, y2) => {
    const x = Math.min(x1, x2), y = Math.min(y1, y2);
    items.push({ type: "floor", shape: "rect", x, y, w: Math.abs(x2 - x1) + cw, h: Math.abs(y2 - y1) + cw, r: 0, rough: o.roughness * 0.6, seed: rint(1, 1e6) });
  };
  for (const [ia, ib] of links) {
    const A = rooms[ia], B = rooms[ib];
    let pts2 = [[A.cx, A.cy]];
    if (o.layout === "winding") {
      const k = rint(1, 2);
      for (let s = 1; s <= k; s++) {
        const t = s / (k + 1);
        pts2.push([clampN(Math.round(A.cx + (B.cx - A.cx) * t + rint(-3, 3)), 1, o.cols - 2), clampN(Math.round(A.cy + (B.cy - A.cy) * t + rint(-3, 3)), 1, o.rows - 2)]);
      }
    }
    pts2.push([B.cx, B.cy]);
    for (let s = 1; s < pts2.length; s++) {
      const [x1, y1] = pts2[s - 1], [x2, y2] = pts2[s];
      if (R() < 0.5) { leg(x1, y1, x2, y1); leg(x2, y1, x2, y2); } else { leg(x1, y1, x1, y2); leg(x1, y2, x2, y2); }
    }
    /* Puertas en los pasillos de una casilla que salen de una sala cuadrada */
    if (cw === 1) {
      for (const [room, toward] of [[A, pts2[1]], [B, pts2[pts2.length - 2]]]) {
        if (room.kind !== "square" || R() > o.doors) continue;
        const d = doorOut(room, toward);
        if (d && !doors.some(e => e.x1 === d.x1 && e.y1 === d.y1 && e.x2 === d.x2 && e.y2 === d.y2)) doors.push({ type: "door", kind: R() < 0.12 ? "secret" : "door", ...d });
      }
    }
  }
  const d = newDesign({ cols: o.cols, rows: o.rows, preset: opts.preset });
  d.layers[0].items = [...items, ...doors].map(normalizeItem);
  /* Algo dentro: escaleras en la primera y la última sala, y cada una de las
     demás con un uso */
  if (o.props && rooms.length) {
    /* Los pasillos que entran en una sala, como puertas: que no se tapen */
    const mouths = rooms.flatMap(r => {
      const out = [];
      for (let x = r.x; x < r.x + r.w; x++) for (const y of [r.y, r.y + r.h]) if (floorAt(d, x + 0.5, y + (y === r.y ? -0.5 : 0.5))) out.push({ x1: x, y1: y, x2: x + 1, y2: y });
      for (let y = r.y; y < r.y + r.h; y++) for (const x of [r.x, r.x + r.w]) if (floorAt(d, x + (x === r.x ? -0.5 : 0.5), y + 0.5)) out.push({ x1: x, y1: y, x2: x, y2: y + 1 });
      return out;
    });
    const put = furnisher(R, d, mouths);
    props.push(...put(rooms[0], "stairsDown", { wall: true }));
    if (rooms.length > 1) props.push(...put(rooms[rooms.length - 1], "stairsUp", { wall: true }));
    const USES = [
      [["barrel", 3, 0.75], ["crate", 3, 0.85], ["sacks", 1, 0.8]], [["sarcophagus", 2, 1.2], ["bones", 2, 0.7]], [["bookshelf", 2, 1.2], ["table", 1, 1.2]],
      [["weaponRack", 2, 1], ["chest", 1, 0.9]], [["brazier", 1, 0.9], ["statue", 2, 1]], [["bed", 2, 1.2], ["chest", 1, 0.8]]
    ];
    for (const r of rooms.slice(1, -1)) for (const [kind, n, scale] of USES[rint(0, USES.length - 1)]) for (let k = 0; k < n; k++) {
      props.push(...put(r, kind, { wall: !["table", "bones", "brazier"].includes(kind), scale, rot: kind === "bones" ? rint(0, 359) : undefined }));
    }
  }
  d.layers[1].items = props.map(normalizeItem);
  return d;
}
/* Puerta en el borde de una sala cuadrada, por donde sale un pasillo hacia (tx, ty) */
function doorOut(room, [tx, ty]) {
  if (tx >= room.x && tx < room.x + room.w) {
    if (ty >= room.y + room.h) return { x1: tx, y1: room.y + room.h, x2: tx + 1, y2: room.y + room.h };
    if (ty < room.y) return { x1: tx, y1: room.y, x2: tx + 1, y2: room.y };
  }
  if (ty >= room.y && ty < room.y + room.h) {
    if (tx >= room.x + room.w) return { x1: room.x + room.w, y1: ty, x2: room.x + room.w, y2: ty + 1 };
    if (tx < room.x) return { x1: room.x, y1: ty, x2: room.x, y2: ty + 1 };
  }
  return null;
}

/* ---------- Pruebas de geometría para el editor ---------- */
/* La pieza que hay bajo el puntero, de arriba abajo (capas visibles y sin candado) */
export function hitTest(design, x, y, { tol = 0.25 } = {}) {
  for (let li = design.layers.length - 1; li >= 0; li--) {
    const layer = design.layers[li];
    if (!layer.visible || layer.locked) continue;
    for (let k = layer.items.length - 1; k >= 0; k--) {
      const it = layer.items[k];
      if (!it.hidden && hitItem(it, x, y, tol)) return { layer, item: it };
    }
  }
  return null;
}
export function hitItem(it, x, y, tol = 0.25) {
  switch (it.type) {
    case "floor": case "water": case "area":
      if (it.shape === "cells") return it.cells.includes(Math.floor(x) + "," + Math.floor(y));
      return sdf(it, x, y) <= tol;
    case "wall": case "path": {
      const p = it.smooth ? smoothPath(it.points, false, 6) : it.points;
      for (let i = 1; i < p.length; i++) if (segDist(x, y, p[i - 1], p[i]) <= tol + (it.width || 0) / 2) return true;
      return false;
    }
    case "door": return segDist(x, y, [it.x1, it.y1], [it.x2, it.y2]) <= tol + 0.1;
    default: {
      const b = boundsOf(it);
      return x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
    }
  }
}

/* Mover una pieza (dx, dy) en casillas */
export function moveItem(it, dx, dy) {
  const P = p => [Math.round((p[0] + dx) * 1000) / 1000, Math.round((p[1] + dy) * 1000) / 1000];
  if (it.type === "door") return { ...it, x1: it.x1 + dx, y1: it.y1 + dy, x2: it.x2 + dx, y2: it.y2 + dy };
  if (it.shape === "cells") {
    const sx = Math.round(dx), sy = Math.round(dy);
    return { ...it, cells: it.cells.map(k => { const [a, b] = k.split(",").map(Number); return (a + sx) + "," + (b + sy); }) };
  }
  const out = { ...it };
  if ("x" in it) { out.x = it.x + dx; out.y = it.y + dy; }
  if (it.points) out.points = it.points.map(P);
  return out;
}
/* Espejo horizontal o vertical respecto al centro de la pieza */
export function mirrorItem(it, axis = "x") {
  const b = boundsOf(it), c = axis === "x" ? b.x + b.w / 2 : b.y + b.h / 2;
  const f = v => 2 * c - v;
  const P = p => axis === "x" ? [f(p[0]), p[1]] : [p[0], f(p[1])];
  if (it.type === "door") return axis === "x" ? { ...it, x1: f(it.x1), x2: f(it.x2) } : { ...it, y1: f(it.y1), y2: f(it.y2) };
  if (it.type === "prop" || it.type === "text") return { ...it, rot: axis === "x" ? (360 - it.rot) % 360 : (180 - it.rot + 360) % 360, flip: !it.flip };
  if (it.shape === "cells") return { ...it, cells: it.cells.map(k => { const [a, bb] = k.split(",").map(Number); return axis === "x" ? `${Math.round(f(a + 0.5) - 0.5)},${bb}` : `${a},${Math.round(f(bb + 0.5) - 0.5)}`; }) };
  const out = { ...it };
  if (it.points) out.points = it.points.map(P);
  return out;
}
