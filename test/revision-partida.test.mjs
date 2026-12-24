/* Lo que salió al jugar una partida entera de prueba: el primero de la
   iniciativa no puede empezar con el movimiento gastado, un jugador solo toca
   la vida de su ficha y una operación mal formada no deja nada a medias. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../public/js/engine.js";
import { emptyDoc, migrate, normalizeBeast, normalizeChar, normalizeMap, normalizeSpell } from "../public/js/schema.js";
import { imgURL, registerLocalImage } from "../public/js/util.js";

let n = 0;
const rid = () => "x" + (n++);

function table() {
  const doc = emptyDoc();
  const map = doc.maps[0];
  Object.assign(map, { cols: 20, rows: 20, radius: 8 });
  doc.session.showMapToParty = true;
  doc.session.allowPlayerMove = true;
  doc.chars = [
    normalizeChar({ id: "pc1", kind: "pc", name: "Ana", hp: 10, maxHp: 10, speed: 30, mapId: map.id, mx: 2, my: 2 }),
    normalizeChar({ id: "pc2", kind: "pc", name: "Bru", hp: 10, maxHp: 10, speed: 30, mapId: map.id, mx: 2, my: 4 }),
    normalizeChar({ id: "g1", kind: "monster", name: "Goblin", hp: 7, maxHp: 7, mapId: map.id, mx: 6, my: 2 })
  ];
  const eng = createEngine({ rid });
  eng.doc = doc;
  const dm = { id: "c-dm", name: "DM", role: "dm", charId: null };
  const ana = { id: "c-ana", name: "Ana", role: "player", charId: "pc1" };
  const tv = { id: "c-tv", name: "Tele", role: "screen", charId: null };
  return { eng, dm, ana, tv, char: id => eng.doc.chars.find(c => c.id === id) };
}

test("al empezar el combate nadie llega con el movimiento gastado de explorar", async () => {
  const { eng, dm, ana, char } = table();
  await eng.run(ana, [{ type: "token.move", id: "pc1", x: 5, y: 3 }]);
  assert.ok(char("pc1").used.move > 0, "explorando, el paso cuenta");
  await eng.run(dm, [{ type: "session.patch", fields: { combat: { on: true, round: 1, index: 0, order: ["pc1", "g1", "pc2"] } } }]);
  assert.equal(char("pc1").used.move, 0, "el primero empieza su turno entero");
  assert.equal(char("pc1").used.action, false);
});

test("el primero del combate arde al empezar si está en llamas", async () => {
  const { eng, dm, char } = table();
  char("g1").conditions = ["en_llamas"];
  await eng.run(dm, [{ type: "session.patch", fields: { combat: { on: true, round: 1, index: 0, order: ["g1", "pc1"] } } }]);
  assert.ok(char("g1").hp < 7, "pierde vida por el fuego");
  assert.ok(eng.doc.log.some(e => /arde/.test(e.text)));
});

test("retocar un combate ya empezado no vuelve a empezar el turno", async () => {
  const { eng, dm, char } = table();
  await eng.run(dm, [{ type: "session.patch", fields: { combat: { on: true, round: 1, index: 0, order: ["pc1", "g1"] } } }]);
  char("pc1").used = { action: true, bonus: false, reaction: false, move: 15 };
  await eng.run(dm, [{ type: "session.patch", fields: { combat: { on: true, round: 1, index: 0, order: ["pc1", "g1", "pc2"] } } }]);
  assert.equal(char("pc1").used.move, 15);
  assert.equal(char("pc1").used.action, true);
});

test("un jugador solo cambia la vida de su personaje; la tele, ninguna", async () => {
  const { eng, dm, ana, tv, char } = table();
  assert.equal((await eng.run(ana, [{ type: "hp.apply", id: "pc1", damage: 3 }])).error, null);
  assert.equal(char("pc1").hp, 7);
  assert.match((await eng.run(ana, [{ type: "hp.apply", id: "g1", damage: 50 }])).error, /Solo el DM/);
  assert.match((await eng.run(ana, [{ type: "hp.apply", id: "pc2", heal: 5 }])).error, /Solo el DM/);
  assert.match((await eng.run(tv, [{ type: "hp.apply", id: "pc1", heal: 5 }])).error, /Solo el DM/);
  assert.equal(char("g1").hp, 7);
  assert.equal((await eng.run(dm, [{ type: "hp.apply", id: "g1", damage: 2 }])).error, null);
  assert.equal(char("g1").hp, 5);
});

test("una petición de tirada se contesta solo por el propio personaje", async () => {
  const { eng, dm, ana } = table();
  await eng.run(dm, [{ type: "request.set", request: { id: "q1", ids: ["pc1", "pc2"], label: "Percepción" } }]);
  assert.match((await eng.run(ana, [{ type: "request.done", id: "q1", charId: "pc2" }])).error, /tu personaje/);
  assert.deepEqual(eng.doc.session.requests[0].ids, ["pc1", "pc2"]);
  assert.equal((await eng.run(ana, [{ type: "request.done", id: "q1", charId: "pc1" }])).error, null);
  assert.deepEqual(eng.doc.session.requests[0].ids, ["pc2"]);
});

test("una operación mal formada da un error y lo anterior del lote se queda aplicado", async () => {
  const { eng, dm, char } = table();
  const out = await eng.run(dm, [{ type: "hp.apply", id: "g1", damage: 1 }, { type: "shape.add" }, null]);
  assert.ok(out.error);
  assert.equal(out.applied, 1);
  assert.equal(char("g1").hp, 6);
  const bad = await eng.run(dm, [{ type: "char.order", ids: null }]);
  assert.match(bad.error, /no válida/);
});

test("la tele no dibuja áreas en el mapa", async () => {
  const { eng, tv } = table();
  const out = await eng.run(tv, [{ type: "shape.add", shape: { kind: "circle", x: 1, y: 1, r: 2 } }]);
  assert.match(out.error, /pantalla/);
});

test("aplicar 0 de daño no deja una línea rara en el registro", async () => {
  const { eng, dm, char } = table();
  const before = eng.doc.log.length;
  assert.equal((await eng.run(dm, [{ type: "hp.apply", id: "pc1", damage: 0 }])).error, null);
  assert.equal(eng.doc.log.length, before);
  assert.equal(char("pc1").hp, 10);
  await eng.run(dm, [{ type: "hp.apply", id: "pc1", temp: 4 }]);
  assert.match(eng.doc.log.at(-1).text, /gana 4 de vida temporal/);
});

test("ids, retratos y campos numéricos se sanean para que no cuelen HTML ni rutas raras", async () => {
  const { eng, ana } = table();
  const c = normalizeChar({ id: 'x" onmouseover="alert(1)', name: "Ana", avatarId: 'x" onerror="alert(1)' });
  assert.match(c.id, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(c.avatarId, "");
  assert.equal(normalizeMap({ id: 'm" onclick="x', imageId: 'y" onerror="z"' }).imageId, "");
  assert.equal(normalizeBeast({ id: 'b"', avatarId: 'x")' }).avatarId, "");
  assert.match(normalizeSpell({ id: 's" onmouseover="x' }).id, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(migrate({ chars: [], maps: [], session: { handoutId: 'h" onerror="1' } }).session.handoutId, "");

  assert.equal(imgURL('x" onerror="alert(1)'), "");
  assert.equal(imgURL("javascript:alert(1)"), "");
  assert.equal(imgURL("img/../../x"), "");
  assert.equal(imgURL("0123456789abcdef.webp"), "img/0123456789abcdef.webp");
  assert.equal(imgURL("fotos/Goblin%20rojo.png"), "fotos/Goblin%20rojo.png");
  registerLocalImage("local1", "blob:http://x/abc");
  assert.equal(imgURL("local1"), "blob:http://x/abc");

  const out = await eng.run(ana, [{ type: "char.add", char: { kind: "pc", name: "Kira", id: 'x" onmouseover="1', avatarId: 'x" onerror="1' } }]);
  assert.equal(out.error, null, out.error);
  const kira = eng.doc.chars.find(x => x.name === "Kira");
  assert.match(kira.id, /^[A-Za-z0-9_-]{1,64}$/);
  assert.equal(kira.avatarId, "");

  await eng.run(ana, [{ type: "char.patch", id: kira.id, fields: { avatarId: 'x" onerror="1', hp: "<img src=x onerror=alert(1)>", speed: "<b>30</b>" } }]);
  assert.equal(kira.avatarId, "");
  assert.equal(typeof kira.hp, "number");
  assert.equal(typeof kira.speed, "number");
  await eng.run(ana, [{ type: "char.patch", id: kira.id, fields: JSON.parse('{"__proto__":{"kind":"monster"}}') }]);
  assert.equal(Object.getPrototypeOf(kira), Object.prototype);
  assert.equal(kira.kind, "pc");
});

test("un jugador no cambia de mapa con op.mapId ni corrompe la casilla al mover", async () => {
  const { eng, ana, char } = table();
  const active = eng.doc.maps[0];
  const hidden = normalizeMap({ name: "Oculto", cols: 20, rows: 20 });
  eng.doc.maps.push(hidden);

  const out = await eng.run(ana, [{ type: "token.move", id: "pc1", x: 5, y: 5, mapId: hidden.id }]);
  assert.equal(out.error, null, out.error);
  assert.equal(char("pc1").mapId, active.id);
  for (const x of ["abc", null, "", false]) {
    assert.match((await eng.run(ana, [{ type: "token.move", id: "pc1", x, y: 3 }])).error, /casilla no es válida/i);
  }
  assert.equal(char("pc1").mx, 5);
  assert.equal((await eng.run(ana, [{ type: "token.move", id: "pc1", x: "4", y: "3" }])).error, null);
  assert.equal(char("pc1").mx, 4);
  assert.equal(typeof char("pc1").mx, "number");
});

test("las plantillas del mapa son solo del DM", async () => {
  const { eng, dm, ana, tv } = table();
  const map = eng.doc.maps[0];
  await eng.run(dm, [{ type: "shape.add", mapId: map.id, shape: { id: "sh1", kind: "circle", x: 3, y: 3, size: 20 } }]);
  assert.equal(map.shapes.length, 1);
  assert.match((await eng.run(ana, [{ type: "shape.add", mapId: map.id, shape: { kind: "circle", x: 2, y: 2 } }])).error, /Solo el DM/);
  assert.match((await eng.run(ana, [{ type: "shape.remove", mapId: map.id, id: "sh1" }])).error, /Solo el DM/);
  assert.match((await eng.run(ana, [{ type: "shape.clear", mapId: map.id }])).error, /Solo el DM/);
  assert.match((await eng.run(tv, [{ type: "shape.clear", mapId: map.id }])).error, /pantalla/i);
  assert.equal(map.shapes.length, 1);
});
