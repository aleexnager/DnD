/* La forja de mapas: los objetos realistas.

   Cada objeto es una imagen de un modelo 3D visto desde arriba
   (public/forja/, horneadas con tools/forja/objetos.py). La imagen no lleva
   sombra: la echa el plano, siempre hacia el mismo lado aunque el objeto se
   gire. Solo se cargan los que hacen falta. */

/* Cuántas versiones tiene cada uno (dos árboles seguidos no son el mismo) y
   lo que levanta del suelo, en casillas a tamaño 1: de ahí sale su sombra */
export const SPRITES = {
  barrel: [1, 0.55], crate: [2, 0.5], chest: [1, 0.4], table: [1, 0.4], roundTable: [1, 0.4], chair: [1, 0.35], stool: [1, 0.25], bench: [1, 0.35],
  bed: [1, 0.35], bookshelf: [2, 0.6], cabinet: [1, 0.6], throne: [1, 0.6], counter: [1, 0.5], fireplace: [1, 0.5], weaponRack: [1, 0.4],
  anvil: [1, 0.4], cauldron: [1, 0.4], banner: [1, 0.15], cage: [1, 0.6], rug: [1, 0], spinningWheel: [1, 0.35], bucket: [1, 0.25], basket: [1, 0.2],
  pot: [1, 0.15], shield: [1, 0.05], books: [1, 0.12], sacks: [2, 0.3], hayBale: [1, 0.4], cart: [1, 0.4],
  altar: [1, 0.45], statue: [1, 0.8], bust: [1, 0.4], pillar: [1, 1], squarePillar: [1, 1], coffin: [1, 0.25], sarcophagus: [1, 0.35],
  grave: [2, 0.3], bones: [3, 0.06], fountain: [1, 0.35], well: [1, 0.5],
  stairsDown: [1, 0], stairsUp: [1, 0.3], spiralStairs: [1, 0], ladder: [1, 0.15], trapdoor: [1, 0.03], pit: [1, 0],
  brazier: [1, 0.45], campfire: [1, 0.12], torch: [1, 0.2], lantern: [1, 0.3], chandelier: [1, 0.7], candelabra: [1, 0.35],
  tree: [4, 0.75], palm: [3, 0.9], deadTree: [3, 0.6], bush: [4, 0.3], fern: [3, 0.12], flowers: [3, 0.05], grassTuft: [3, 0.06], reeds: [2, 0.25],
  mushrooms: [2, 0.12], log: [2, 0.16], rock: [5, 0.35], stalagmite: [2, 0.6], rubble: [3, 0.1], web: [1, 0],
  mast: [1, 1.1], helm: [1, 0.4], cannon: [1, 0.3], boat: [1, 0.18], ropeCoil: [1, 0.08]
};
export const SPRITE_SPAN = 1.2;          // casillas que abarca la imagen a tamaño 1

const images = new Map(), pending = new Map();
const fileOf = (kind, v) => (SPRITES[kind][0] > 1 ? `${kind}-${v}` : kind);
export const hashId = id => [...String(id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
const variantOf = it => hashId(it.id) % SPRITES[it.kind][0];

/* Carga los objetos que falten; se resuelve con true si llegó alguno nuevo */
export function loadSprites(kinds) {
  if (typeof Image === "undefined") return Promise.resolve(false);
  const files = [...new Set(kinds)].filter(k => SPRITES[k]).flatMap(k => Array.from({ length: SPRITES[k][0] }, (_, v) => fileOf(k, v))).filter(f => !images.has(f));
  return Promise.all(files.map(f => {
    if (!pending.has(f)) pending.set(f, new Promise(res => {
      const img = new Image();
      img.decoding = "async";
      img.onload = () => { images.set(f, img); res(true); };
      img.onerror = () => { pending.delete(f); res(false); };
      img.src = new URL(`../forja/${f}.webp`, import.meta.url).href;
    }));
    return pending.get(f);
  })).then(r => r.some(Boolean));
}

/* Teñido y aclarado a mano: el color cambia el tono y respeta las luces */
const tinted = new Map();
function dressed(file, img, color, tone) {
  if (!color && !tone) return img;
  const key = [file, color, tone].join("|");
  let c = tinted.get(key);
  if (c) return c;
  c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
  const x = c.getContext("2d");
  x.drawImage(img, 0, 0);
  const cover = (op, fill) => { x.globalCompositeOperation = op; x.fillStyle = fill; x.fillRect(0, 0, c.width, c.height); };
  if (color) cover("color", color);
  if (tone) cover(tone > 0 ? "soft-light" : "multiply", tone > 0 ? `rgba(255,255,255,${tone})` : `rgba(0,0,0,${-tone * 0.8})`);
  x.globalCompositeOperation = "destination-in"; x.drawImage(img, 0, 0);
  if (tinted.size > 80) tinted.delete(tinted.keys().next().value);
  tinted.set(key, c);
  return c;
}

/* ctx ya está en el sitio del objeto, girado y a escala (1 = una casilla).
   Devuelve false si la imagen todavía no ha llegado. */
export function drawSprite(ctx, it) {
  if (!SPRITES[it.kind]) return false;
  const file = fileOf(it.kind, variantOf(it)), img = images.get(file);
  if (!img) return false;
  ctx.drawImage(dressed(file, img, it.color, it.tone || 0), -SPRITE_SPAN / 2, -SPRITE_SPAN / 2, SPRITE_SPAN, SPRITE_SPAN);
  return true;
}
