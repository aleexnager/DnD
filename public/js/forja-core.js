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
   wallInner    segundo color de las paredes (piedra o madera a dos tonos) */
const FLAT = { ground: "", floorMat: "", pathMat: "", waterMotion: "still", wallInner: "", wallMat: "" };
export const STYLES = {
  pergamino: { ...FLAT, name: "Pergamino", bg: "#efe6d0", floor: "#fbf6ea", wall: "#2b2116", wallWidth: 0.16, hatch: true, hatchColor: "#2b2116", hatchWidth: 0.9,
    shadow: true, grid: "floor", gridColor: "#2b2116", gridAlpha: 0.18, texture: 0.05, water: "#a9c7d6", text: "#2b2116", font: "Georgia, serif" },
  mazmorra: { ...FLAT, wallMat: "stone", floorMat: "flagstone", pathMat: "cobble", wallInner: "#4a4842", name: "Mazmorra", bg: "#15161a", floor: "#5a5751", wall: "#0d0d0f", wallWidth: 0.22, hatch: false, hatchColor: "#000000", hatchWidth: 0.8,
    shadow: true, grid: "floor", gridColor: "#000000", gridAlpha: 0.28, texture: 0.12, water: "#2f5566", text: "#e8dcc0", font: "Georgia, serif" },
  cueva: { ...FLAT, ground: "rock", floorMat: "cave", pathMat: "dirt", name: "Cueva", bg: "#2a2119", floor: "#8a7457", wall: "#1a120b", wallWidth: 0.18, hatch: true, hatchColor: "#120c07", hatchWidth: 1.1,
    shadow: true, grid: "floor", gridColor: "#1a120b", gridAlpha: 0.2, texture: 0.14, water: "#3d6a78", text: "#f1e3c4", font: "Georgia, serif" },
  tinta: { ...FLAT, name: "Tinta", bg: "#ffffff", floor: "#ffffff", wall: "#000000", wallWidth: 0.14, hatch: true, hatchColor: "#000000", hatchWidth: 1.2,
    shadow: false, grid: "floor", gridColor: "#000000", gridAlpha: 0.22, texture: 0, water: "#cfe3ee", text: "#000000", font: "Georgia, serif" },
  plano: { ...FLAT, name: "Plano azul", bg: "#1b3a63", floor: "#24497a", wall: "#e9f2ff", wallWidth: 0.1, hatch: false, hatchColor: "#e9f2ff", hatchWidth: 0.8,
    shadow: false, grid: "all", gridColor: "#e9f2ff", gridAlpha: 0.22, texture: 0, water: "#3a6ea8", text: "#e9f2ff", font: "Courier New, monospace" },
  bosque: { ...FLAT, wallMat: "wood", ground: "forest", floorMat: "planks", pathMat: "dirt", wallInner: "#7a5a3a", name: "Bosque", bg: "#3f5a31", floor: "#b39b72", wall: "#3a2a18", wallWidth: 0.16, hatch: false, hatchColor: "#24361d", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d2a16", gridAlpha: 0.14, texture: 0.16, water: "#4a7f95", text: "#f5ecd6", font: "Georgia, serif" },
  casa: { ...FLAT, wallMat: "wood", ground: "grass", floorMat: "planks", pathMat: "dirt", wallInner: "#8a6a48", name: "Casa y taberna", bg: "#5f8a3c", floor: "#a77b4c", wall: "#2b1d12", wallWidth: 0.24, hatch: false, hatchColor: "#2b1d12", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d1409", gridAlpha: 0.12, texture: 0.1, water: "#4a7f95", text: "#f5ecd6", font: "Georgia, serif" },
  castillo: { ...FLAT, wallMat: "stone", ground: "grass", floorMat: "tiles", pathMat: "cobble", wallInner: "#7c776e", name: "Castillo", bg: "#5f8a3c", floor: "#b8b1a3", wall: "#262422", wallWidth: 0.34, hatch: false, hatchColor: "#262422", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1a1917", gridAlpha: 0.14, texture: 0.08, water: "#3f6f84", text: "#f5ecd6", font: "Georgia, serif" },
  barco: { ...FLAT, wallMat: "wood", ground: "water", floorMat: "deck", pathMat: "planks", waterMotion: "sea", wallInner: "#8a5a32", name: "Barco y mar", bg: "#2f6680", floor: "#9c8466", wall: "#3a2414", wallWidth: 0.16, hatch: false, hatchColor: "#1d3a4a", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#0f2a38", gridAlpha: 0.12, texture: 0.06, water: "#2f6f8c", text: "#f5ecd6", font: "Georgia, serif" },
  costa: { ...FLAT, wallMat: "wood", ground: "grass", floorMat: "planks", pathMat: "sand", waterMotion: "sea", wallInner: "#8a6a48", name: "Costa", bg: "#5f8a3c", floor: "#a77b4c", wall: "#2b1d12", wallWidth: 0.2, hatch: false, hatchColor: "#2b1d12", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d2a16", gridAlpha: 0.12, texture: 0.08, water: "#3a86a3", text: "#f5ecd6", font: "Georgia, serif" },
  pradera: { ...FLAT, wallMat: "wood", ground: "grass", floorMat: "planks", pathMat: "dirt", wallInner: "#8a6a48", name: "Pradera", bg: "#6a9440", floor: "#a77b4c", wall: "#2b1d12", wallWidth: 0.2, hatch: false, hatchColor: "#2b1d12", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#1d2a16", gridAlpha: 0.12, texture: 0.08, water: "#4a8aa6", text: "#f5ecd6", font: "Georgia, serif" },
  volcan: { ...FLAT, wallMat: "stone", ground: "basalt", floorMat: "basalt", pathMat: "ash", waterMotion: "still", wallInner: "#4a4440", name: "Volcán", bg: "#2c2a29", floor: "#3a3532", wall: "#141110", wallWidth: 0.22, hatch: false, hatchColor: "#141110", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#000000", gridAlpha: 0.16, texture: 0.08, water: "#3f5f6a", text: "#f5ecd6", font: "Georgia, serif" },
  pantano: { ...FLAT, wallMat: "wood", ground: "mud", floorMat: "planks", pathMat: "planks", waterMotion: "swamp", wallInner: "#5a4a32", name: "Pantano", bg: "#4a4630", floor: "#7d6a4a", wall: "#1f1a10", wallWidth: 0.18, hatch: false, hatchColor: "#1f1a10", hatchWidth: 0.8,
    shadow: true, grid: "all", gridColor: "#14120a", gridAlpha: 0.14, texture: 0.1, water: "#4d5f3c", text: "#efe6c8", font: "Georgia, serif" }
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
export const LIGHT_ANIMS = { steady: "Fija", fire: "Fuego (titila)", pulse: "Magia (late)" };
export const styleOf = d => ({ ...STYLES.pergamino, ...(STYLES[d.style && d.style.preset] || {}), ...((d.style && d.style.custom) || {}) });
/* El material que de verdad lleva una pieza: el suyo o el del estilo */
export const floorMatOf = (it, st) => it.mat || st.floorMat;
export const pathMatOf = (it, st) => it.mat || "";

/* ---------- El plano ---------- */
export const uidF = () => Math.random().toString(36).slice(2, 10);

export function newDesign({ cols = 28, rows = 18, preset = "pergamino", scene = "", atmos } = {}) {
  return {
    v: DESIGN_VERSION, cols, rows, scene, atmos: normalizeAtmos(atmos),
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

export const SHAPES = ["rect", "ellipse", "poly", "cells", "cave"];
export const DOOR_KINDS = ["door", "open", "double", "secret", "portcullis", "arch", "window"];

/* Deja una pieza en forma, venga de donde venga (un archivo, el portapapeles) */
export function normalizeItem(raw = {}) {
  const base = { id: String(raw.id || uidF()).slice(0, 20), type: raw.type };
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
        rot: num(raw.rot) % 360, scale: clampN(num(raw.scale, 1), 0.2, 8), color: /^#[0-9a-f]{6}$/i.test(raw.color) ? raw.color : "",
        flip: !!raw.flip };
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
function segDist2(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? clampN(((px - a[0]) * dx + (py - a[1]) * dy) / L, 0, 1) : 0;
  const ex = px - a[0] - t * dx, ey = py - a[1] - t * dy;
  return ex * ex + ey * ey;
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
      for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) d = Math.min(d, segDist2(x, y, poly[j], poly[i]));
      d = Math.sqrt(d);
      return insidePoly(poly, x, y) ? -d : d;
    }
    case "cave": {
      const p = it.points;
      if (!p.length) return 1;
      let d = p.length === 1 ? (x - p[0][0]) ** 2 + (y - p[0][1]) ** 2 : Infinity;
      for (let i = 1; i < p.length; i++) d = Math.min(d, segDist2(x, y, p[i - 1], p[i]));
      return Math.sqrt(d) - it.radius;
    }
  }
  return 1;
}
/* Caja de una pieza, en casillas, con margen para la rugosidad */
export function boundsOf(it) {
  if (it.type === "door") return { x: Math.min(it.x1, it.x2) - 0.3, y: Math.min(it.y1, it.y2) - 0.3, w: Math.abs(it.x2 - it.x1) + 0.6, h: Math.abs(it.y2 - it.y1) + 0.6 };
  if (it.type === "prop") { const s = 0.5 * it.scale + 0.1; return { x: it.x - s, y: it.y - s, w: 2 * s, h: 2 * s }; }
  if (it.type === "light") return { x: it.x - 0.4, y: it.y - 0.4, w: 0.8, h: 0.8 };
  if (it.type === "text") { const w = Math.max(1, it.text.length * it.size * 0.55); return { x: it.x - (it.align === "center" ? w / 2 : it.align === "right" ? w : 0), y: it.y - it.size * 0.8, w, h: it.size * 1.1 }; }
  if (it.type === "wall" || it.type === "path" || (it.points && it.points.length && it.shape !== "cells" && it.shape !== "rect" && it.shape !== "ellipse")) {
    const p = it.type === "floor" || it.type === "water" || it.type === "area" ? (it.shape === "cave" ? it.points : polyOf(it)) : it.points;
    if (!p.length) return { x: 0, y: 0, w: 0, h: 0 };
    const pad = (it.shape === "cave" ? it.radius : 0) + (it.rough || 0) * 0.6 + (it.width || 0) / 2;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const q of p) { if (q[0] < x0) x0 = q[0]; if (q[0] > x1) x1 = q[0]; if (q[1] < y0) y0 = q[1]; if (q[1] > y1) y1 = q[1]; }
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + 2 * pad, h: y1 - y0 + 2 * pad };
  }
  if (it.shape === "cells") {
    if (!it.cells.length) return { x: 0, y: 0, w: 0, h: 0 };
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const k of it.cells) { const c = k.indexOf(","), x = +k.slice(0, c), y = +k.slice(c + 1); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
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
  const t = it.rough * 0.45;
  if (d <= -t) return true;
  if (d > t) return false;
  return d <= t * fbm(x * 1.1, y * 1.1, it.seed);
}

/* ---------- Rasterizar: qué es suelo y qué es agua ---------- */
/* Segmentos cercanos a cada casilla, para no medir contra todos en cada
   punto de muestreo. Solo entran los que pueden quedar a `reach` o menos. */
function segmentGrid(points, closed, reach) {
  const grid = new Map(), n = points.length, m = closed ? n : n - 1;
  for (let k = 0; k < m; k++) {
    const a = points[k], b = points[(k + 1) % n];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5));
    for (let q = 0; q < steps; q++) {
      const x0 = a[0] + (b[0] - a[0]) * q / steps, y0 = a[1] + (b[1] - a[1]) * q / steps;
      const x1 = a[0] + (b[0] - a[0]) * (q + 1) / steps, y1 = a[1] + (b[1] - a[1]) * (q + 1) / steps;
      for (let gy = Math.floor(Math.min(y0, y1) - reach); gy <= Math.floor(Math.max(y0, y1) + reach); gy++)
        for (let gx = Math.floor(Math.min(x0, x1) - reach); gx <= Math.floor(Math.max(x0, x1) + reach); gx++) {
          const key = gx + "," + gy;
          let list = grid.get(key);
          if (!list) grid.set(key, list = []);
          if (list[list.length - 1] !== k) list.push(k);
        }
    }
  }
  return grid;
}
function nearDist2(grid, points, closed, x, y) {
  const list = grid.get(Math.floor(x) + "," + Math.floor(y));
  if (!list) return Infinity;
  let d = Infinity;
  for (const k of list) d = Math.min(d, segDist2(x, y, points[k], points[(k + 1) % points.length]));
  return d;
}

/* Pinta una pieza en una máscara que puede ser un recorte del plano:
   (ox, oy) es la esquina del recorte en puntos de muestreo. */
function paintItem(mask, W, H, ox, oy, cols, rows, it, v) {
  if (it.shape === "cells") {
    for (const k of it.cells) {
      const c = k.indexOf(","), cx = +k.slice(0, c), cy = +k.slice(c + 1);
      if (cx < 0 || cy < 0 || cx >= cols || cy >= rows) continue;
      const i0 = Math.max(ox, cx * SUB), i1 = Math.min(ox + W, cx * SUB + SUB);
      for (let j = Math.max(oy, cy * SUB); j < Math.min(oy + H, cy * SUB + SUB); j++)
        if (i1 > i0) mask.fill(v, (j - oy) * W + i0 - ox, (j - oy) * W + i1 - ox);
    }
    return;
  }
  const b = boundsOf(it);
  const i0 = Math.max(ox, 0, Math.floor(b.x * SUB)), i1 = Math.min(ox + W - 1, cols * SUB - 1, Math.ceil((b.x + b.w) * SUB));
  const j0 = Math.max(oy, 0, Math.floor(b.y * SUB)), j1 = Math.min(oy + H - 1, rows * SUB - 1, Math.ceil((b.y + b.h) * SUB));
  if (i1 < i0 || j1 < j0) return;
  const t = (it.rough || 0) * 0.45;

  if (it.shape === "poly") {
    const poly = polyOf(it);
    if (poly.length < 3) return;
    const grid = t ? segmentGrid(poly, true, t) : null;
    const xs = [];
    for (let j = j0; j <= j1; j++) {
      const y = (j + 0.5) / SUB;
      xs.length = 0;
      for (let i = 0, k = poly.length - 1; i < poly.length; k = i++) {
        const xi = poly[i][0], yi = poly[i][1], xk = poly[k][0], yk = poly[k][1];
        if ((yi > y) !== (yk > y)) xs.push(((xk - xi) * (y - yi)) / (yk - yi) + xi);
      }
      xs.sort((a, c) => a - c);
      const row = (j - oy) * W - ox;
      if (!t) {
        for (let q = 0; q + 1 < xs.length; q += 2) {
          const a = Math.max(i0, Math.ceil(xs[q] * SUB - 0.5)), c = Math.min(i1, Math.ceil(xs[q + 1] * SUB - 0.5) - 1);
          if (c >= a) mask.fill(v, row + a, row + c + 1);
        }
        continue;
      }
      let span = 0;
      for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) / SUB;
        while (span + 1 < xs.length && x >= xs[span + 1]) span += 2;
        const inside = span + 1 < xs.length && x >= xs[span] && x < xs[span + 1];
        const d2 = nearDist2(grid, poly, true, x, y);
        if (d2 > t * t) { if (inside) mask[row + i] = v; continue; }
        const d = inside ? -Math.sqrt(d2) : Math.sqrt(d2);
        if (d <= t * fbm(x * 1.1, y * 1.1, it.seed)) mask[row + i] = v;
      }
    }
    return;
  }

  if (it.shape === "cave" && it.points.length > 1) {
    const reach = it.radius + t, grid = segmentGrid(it.points, false, reach);
    for (let j = j0; j <= j1; j++) {
      const y = (j + 0.5) / SUB, row = (j - oy) * W - ox;
      for (let i = i0; i <= i1; i++) {
        const x = (i + 0.5) / SUB;
        const d2 = nearDist2(grid, it.points, false, x, y);
        if (d2 === Infinity) continue;
        const d = Math.sqrt(d2) - it.radius;
        if (!t ? d <= 0 : d <= -t || (d <= t && d <= t * fbm(x * 1.1, y * 1.1, it.seed))) mask[row + i] = v;
      }
    }
    return;
  }

  for (let j = j0; j <= j1; j++) {
    const y = (j + 0.5) / SUB, row = (j - oy) * W - ox;
    for (let i = i0; i <= i1; i++)
      if (insideItem(it, (i + 0.5) / SUB, y)) mask[row + i] = v;
  }
}

export function rasterize(design) {
  const W = design.cols * SUB, H = design.rows * SUB;
  const floor = new Uint8Array(W * H), water = new Uint8Array(W * H), land = new Uint8Array(W * H);
  for (const layer of design.layers) {
    if (!layer.visible) continue;
    for (const it of layer.items) {
      if (it.type !== "floor" && it.type !== "water" && it.type !== "area") continue;
      const mask = it.type === "floor" ? floor : it.type === "water" ? water : land;
      paintItem(mask, W, H, 0, 0, design.cols, design.rows, it, it.op === "cut" ? 0 : 1);
    }
  }
  return { W, H, floor, water, land };
}

/* Los contornos de una sola pieza (con su rugosidad), para pintarla con su
   material. Se guardan mientras la pieza no cambie, y solo se rasteriza
   el recorte que ocupa la pieza, no el plano entero. */
const loopsCache = new WeakMap();
export function itemLoops(it, cols, rows) {
  const hit = loopsCache.get(it);
  if (hit && hit.cols === cols && hit.rows === rows) return hit.loops;
  const b = boundsOf(it);
  const i0 = Math.max(0, Math.floor(b.x * SUB)), i1 = Math.min(cols * SUB - 1, Math.ceil((b.x + b.w) * SUB));
  const j0 = Math.max(0, Math.floor(b.y * SUB)), j1 = Math.min(rows * SUB - 1, Math.ceil((b.y + b.h) * SUB));
  let loops = [];
  if (i1 >= i0 && j1 >= j0) {
    const W = i1 - i0 + 1, H = j1 - j0 + 1, mask = new Uint8Array(W * H);
    paintItem(mask, W, H, i0, j0, cols, rows, it, 1);
    loops = contours(mask, W, H, i0, j0).map(l => (it.rough || it.shape === "ellipse" || it.shape === "cave" ? softLoop(l, 0.14) : simplifyLoop(l, 0.03))).filter(l => l.length > 2);
  }
  loopsCache.set(it, { cols, rows, loops });
  return loops;
}

/* ---------- Contornos (marching squares) ----------
   Devuelve lazos cerrados en casillas. Cada tramo deja el dentro al mismo
   lado, así se encadenan sin ambigüedad. */
/* Tramos por caso, en medios puntos: T(1,0) R(2,1) B(1,2) L(0,1), y la
   esquina llena que queda a un lado: a(0,0) b(2,0) c(2,2) d(0,2) */
const CASES = {
  1: [[0, 1, 1, 2, 0, 2]], 2: [[1, 2, 2, 1, 2, 2]], 3: [[0, 1, 2, 1, 0, 2]], 4: [[1, 0, 2, 1, 2, 0]],
  5: [[1, 0, 2, 1, 2, 0], [1, 2, 0, 1, 0, 2]], 6: [[1, 0, 1, 2, 2, 0]], 7: [[0, 1, 1, 0, 2, 0]],
  8: [[0, 1, 1, 0, 0, 0]], 9: [[1, 0, 1, 2, 0, 0]], 10: [[0, 1, 1, 0, 0, 0], [1, 2, 2, 1, 2, 2]], 11: [[1, 0, 2, 1, 0, 0]],
  12: [[0, 1, 2, 1, 0, 0]], 13: [[1, 2, 2, 1, 0, 0]], 14: [[0, 1, 1, 2, 2, 0]]
};
export function contours(mask, W, H, ox = 0, oy = 0) {
  const next = new Map();       // inicio -> tramo, en medios puntos
  const stride = 2 * (H + oy) + 3;
  const key = (x, y) => x * stride + y;
  for (let j = -1; j < H; j++) {
    const rowA = j >= 0 ? j * W : -1, rowB = j + 1 < H ? (j + 1) * W : -1;
    for (let i = -1; i < W; i++) {
      const a = rowA >= 0 && i >= 0 ? mask[rowA + i] : 0;
      const b = rowA >= 0 && i + 1 < W ? mask[rowA + i + 1] : 0;
      const c = rowB >= 0 && i + 1 < W ? mask[rowB + i + 1] : 0;
      const d = rowB >= 0 && i >= 0 ? mask[rowB + i] : 0;
      const segs = CASES[a * 8 + b * 4 + c * 2 + d];
      if (!segs) continue;
      const gx = 2 * (i + ox), gy = 2 * (j + oy);
      for (const seg of segs) {
        let ax = gx + seg[0], ay = gy + seg[1], bx = gx + seg[2], by = gy + seg[3];
        const px = gx + seg[4], py = gy + seg[5];
        if ((bx - ax) * (py - ay) - (by - ay) * (px - ax) < 0) { const tx = ax, ty = ay; ax = bx; ay = by; bx = tx; by = ty; }
        next.set(key(ax, ay), [ax, ay, bx, by]);
      }
    }
  }
  const loops = [];
  const used = new Set();
  for (const [k0, s0] of next) {
    if (used.has(k0)) continue;
    const loop = [];
    let k = k0, seg = s0;
    while (seg && !used.has(k)) {
      used.add(k);
      loop.push([(seg[0] / 2 + 0.5) / SUB, (seg[1] / 2 + 0.5) / SUB]);
      k = key(seg[2], seg[3]);
      seg = next.get(k);
    }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}

/* Ramer-Douglas-Peucker sobre un lazo cerrado, sin copiar trozos */
function rdp(points, eps) {
  const n = points.length;
  if (n < 3) return points.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [lo, hi] = stack.pop();
    if (hi - lo < 2) continue;
    let max = 0, idx = 0;
    for (let i = lo + 1; i < hi; i++) {
      const d = segDist(points[i][0], points[i][1], points[lo], points[hi]);
      if (d > max) { max = d; idx = i; }
    }
    if (max > eps) { keep[idx] = 1; stack.push([lo, idx], [idx, hi]); }
  }
  return points.filter((_, i) => keep[i]);
}
const far2 = l => {
  let far = 0, fd = -1;
  for (let i = 0; i < l.length; i++) {
    const d = Math.hypot(l[i][0] - l[0][0], l[i][1] - l[0][1]);
    if (d > fd) { fd = d; far = i; }
  }
  return far;
};
export function simplifyLoop(loop, eps = 0.06) {
  if (loop.length < 4) return loop.slice();
  const pass = (l, e) => {
    const far = far2(l);
    const A = rdp(l.slice(0, far + 1), e), B = rdp([...l.slice(far), l[0]], e);
    return [...A.slice(0, -1), ...B.slice(0, -1)];
  };
  /* Primero se juntan los puntos en línea, luego se cuadran las esquinas y
     solo después se simplifica de verdad: si no, la simplificación se come
     la esquina antes de poder cuadrarla */
  const fine = sharpen(pass(loop, 0.01));
  return (fine.length > 3 ? pass(fine, eps) : fine).map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}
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
      const ux = b[0] - a[0], uy = b[1] - a[1], vx = d[0] - c[0], vy = d[1] - c[1];
      const cos = (ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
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
export function softLoop(loop, eps = 0.09) {
  if (loop.length < 4) return loop.slice();
  let p = rdp([...loop, loop[0]], eps).slice(0, -1);
  if (p.length < 3) p = loop.slice();
  for (let k = 0; k < 2; k++) {
    const out = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      out.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    p = out;
  }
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
  const waterLoops = contours(r.water, r.W, r.H).map(l => softLoop(l, 0.17)).filter(l => l.length > 2);
  s = { ...r, floorLoops, waterLoops };
  /* La tierra firme (terreno y salas), solo si hace falta: sobre un mar de
     fondo, su contorno es la orilla */
  if (styleOf(design).ground === "water") {
    const both = new Uint8Array(r.W * r.H);
    for (let i = 0; i < both.length; i++) both[i] = (r.floor[i] || r.land[i]) && !r.water[i] ? 1 : 0;
    s.landLoops = contours(both, r.W, r.H).map(l => softLoop(l, 0.17)).filter(l => l.length > 2);
    /* La orilla de verdad (playa, isla) y el casco de un barco, que solo chapotea */
    for (let i = 0; i < both.length; i++) both[i] = r.land[i] && !r.water[i] && !r.floor[i] ? 1 : 0;
    s.shoreLoops = contours(both, r.W, r.H).map(l => softLoop(l, 0.17)).filter(l => l.length > 2);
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

/* Lo que el plano le da a Mesa: muros libres (paredes, puertas, ventanas) y
   las casillas de luz si se quiere. */
export function toMesa(design, { lights = false } = {}) {
  const s = solve(design);
  let lines = s.floorLoops.map(l => [...l, l[0]]);
  const walls = [];
  const items = design.layers.filter(l => l.visible).flatMap(l => l.items);
  for (const it of items) {
    if (it.type === "wall" && it.points.length > 1) {
      const p = it.smooth ? smoothPath(it.points, false, 6) : it.points;
      if (it.kind === "window") walls.push({ type: "window", points: p });
      else lines.push(p);
    }
  }
  for (const d of items.filter(it => it.type === "door")) {
    const A = [d.x1, d.y1], B = [d.x2, d.y2];
    lines = lines.flatMap(l => cutPolyline(l, A, B));
    const type = DOOR_TYPE[d.kind];
    if (type) walls.push({ type, points: [A, B] });
  }
  for (const l of lines) for (const c of chunk(l)) walls.push({ type: "wall", points: c });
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

/* ---------- Efectos animados ----------
   Lo que se mueve en el plano, en el formato de mapfx.js: el agua y la
   marea, los ríos, el fuego de los objetos que arden y de las luces que
   titilan, y las zonas de niebla, bruma o humo. */
const FIRE_PROPS = { torch: [0.5, 1.4, -0.14], brazier: [0.8, 1.8, 0], campfire: [1, 2.2, 0], chandelier: [0, 1.6, 0], fireplace: [0.7, 2.4, 0.12], lantern: [0, 1.2, 0] };

/* Un contorno, sin los tramos que van por el borde del plano: allí no hay
   orilla, se acaba el dibujo */
export function shoreLines(loops, cols, rows, tol = 0.2) {
  const onEdge = (a, b) => (Math.abs(a[0]) < tol && Math.abs(b[0]) < tol) || (Math.abs(a[1]) < tol && Math.abs(b[1]) < tol)
    || (Math.abs(a[0] - cols) < tol && Math.abs(b[0] - cols) < tol) || (Math.abs(a[1] - rows) < tol && Math.abs(b[1] - rows) < tol);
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

export function fxOf(design) {
  const st = styleOf(design), s = solve(design), out = [];
  const items = design.layers.filter(l => l.visible).flatMap(l => l.items);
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
  for (const it of items) {
    if (it.type === "path" && it.mat === "river" && it.points.length > 1) out.push({ k: "river", points: it.points, w: it.width, color: st.water });
    if (it.type === "prop" && FIRE_PROPS[it.kind] && FIRE_PROPS[it.kind][1]) {
      const [flame, glow, dy] = FIRE_PROPS[it.kind], a = (it.rot || 0) * Math.PI / 180, oy = dy * it.scale;
      out.push({ k: "fire", x: it.x - Math.sin(a) * oy, y: it.y + Math.cos(a) * oy, r: glow * Math.sqrt(it.scale), s: flame * it.scale, color: "#ffb057" });
    }
    if (it.type === "light" && it.anim === "fire") out.push({ k: "fire", x: it.x, y: it.y, r: it.radius, s: 0, color: it.color });
    if (it.type === "light" && it.anim === "pulse") out.push({ k: "pulse", x: it.x, y: it.y, r: it.radius, color: it.color });
    if (it.type === "fx") out.push({ k: it.kind, shape: it.shape, x: it.x, y: it.y, w: it.w, h: it.h, d: it.density, v: it.speed,
      color: it.color || (it.kind === "smoke" ? "#6f6a66" : it.kind === "mist" ? "#c9d6e3" : "#dfe4ea") });
  }
  /* La luz de lo que está dentro de una sala no sale de ella */
  if (s.floorLoops.length) {
    let any = false;
    for (const f of out) if ((f.k === "fire" || f.k === "pulse") && floorAt(design, f.x, f.y)) { f.m = 1; any = true; }
    if (any) out.push({ k: "mask", loops: s.floorLoops });
  }
  return out;
}

/* Las casillas que tapa una zona de niebla o de humo, por si se quiere que
   además estorbe la vista en Mesa */
export function fxCells(design) {
  const cells = {};
  for (const it of design.layers.filter(l => l.visible).flatMap(l => l.items)) {
    if (it.type !== "fx") continue;
    for (let y = Math.floor(it.y); y < Math.ceil(it.y + it.h); y++) for (let x = Math.floor(it.x); x < Math.ceil(it.x + it.w); x++) {
      if (x < 0 || y < 0 || x >= design.cols || y >= design.rows) continue;
      if (it.shape === "ellipse" && Math.hypot((x + 0.5 - it.x - it.w / 2) / (it.w / 2), (y + 0.5 - it.y - it.h / 2) / (it.h / 2)) > 1) continue;
      cells[x + "," + y] = "fog";
    }
  }
  return cells;
}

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
  /* Algo dentro: escaleras en la primera y la última sala, y unas cosas por ahí */
  if (o.props && rooms.length) {
    const first = rooms[0], last = rooms[rooms.length - 1];
    props.push({ type: "prop", kind: "stairsDown", x: first.x + 1, y: first.y + 1, rot: 0, scale: 1 });
    if (rooms.length > 1) props.push({ type: "prop", kind: "stairsUp", x: last.x + last.w - 1, y: last.y + last.h - 1, rot: 180, scale: 1 });
    const kinds = ["barrel", "crate", "chest", "table", "rubble", "bones", "statue", "pillar", "bookshelf", "brazier"];
    for (const r of rooms.slice(1, -1)) {
      if (r.kind !== "square" && r.kind !== "rounded") continue;
      const n = rint(0, 2);
      for (let k = 0; k < n; k++) props.push({ type: "prop", kind: kinds[rint(0, kinds.length - 1)], x: r.x + 0.5 + rint(0, r.w - 1), y: r.y + 0.5 + rint(0, r.h - 1), rot: rint(0, 3) * 90, scale: 1 });
    }
  }
  const d = newDesign({ cols: o.cols, rows: o.rows, preset: opts.preset || "pergamino" });
  d.layers[0].items = [...items, ...doors].map(normalizeItem);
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
      if (hitItem(it, x, y, tol)) return { layer, item: it };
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
