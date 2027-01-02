/* Los fallos de la búsqueda del 2 de enero de 2027, para que no vuelvan */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readdirSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { createEngine } from "../public/js/engine.js";
import { emptyDoc, normalizeChar } from "../public/js/schema.js";
import { roll } from "../public/js/dice.js";

const dm = { id: "dm", role: "dm", name: "DM" };
function table() {
  let n = 0;
  const e = createEngine({ rid: () => "r" + (++n) }), doc = emptyDoc();
  for (const [id, kind, name] of [["a", "pc", "Ana"], ["b", "pc", "Beto"], ["m1", "monster", "Goblin"], ["m2", "monster", "Goblin 2"]])
    doc.chars.push(normalizeChar({ id, kind, name, hp: 10, maxHp: 10 }));
  e.doc = doc;
  return e;
}
const char = (e, id) => e.doc.chars.find(c => c.id === id);
const map = e => e.doc.maps.find(m => m.id === e.doc.session.activeMapId);
const fight = (e, order, index) => e.run(dm, [{ type: "session.patch", fields: { combat: { on: true, order, index, round: 1 } } }]);
const turn = e => e.doc.session.combat.order[e.doc.session.combat.index];

test("el daño a una criatura que la party no conoce no llega a los jugadores", async () => {
  const e = table(), ana = { id: "x", role: "player", name: "Ana", charId: "a" };
  await e.run(dm, [{ type: "char.patch", id: "m1", fields: { hidden: true } }, { type: "hp.apply", id: "m1", damage: 3 }]);
  assert.match(e.doc.log.at(-1).text, /Goblin recibe 3/);
  assert.doesNotMatch(JSON.stringify(e.snapshot(ana).log), /Goblin/);
  await e.run(dm, [{ type: "attack.resolve", attackerId: "a", targetId: "m1", attack: { name: "Espada", atk: 30, damage: "1d6" }, force: true }]);
  assert.doesNotMatch(JSON.stringify(e.snapshot(ana).log), /Goblin/);
  /* A la que sí han visto, sí, aunque se llame parecido a la oculta */
  char(e, "m2").discovered = true;
  await e.run(dm, [{ type: "hp.apply", id: "m2", damage: 2 }]);
  assert.match(JSON.stringify(e.snapshot(ana).log), /Goblin 2 recibe 2/);
});

test("un mensaje privado a quien ya no está no se hace público", async () => {
  const e = table(), before = e.doc.log.length;
  const out = await e.run({ id: "y", role: "player", name: "Beto", charId: "b" }, [{ type: "chat", text: "secreto", to: ["nadie"] }]);
  assert.match(out.error, /ya no está en la mesa/);
  assert.equal(e.doc.log.length, before);
});

test("borrar fichas en combate conserva el turno", async () => {
  let e = table();
  await fight(e, ["a", "m1", "b", "m2"], 2);
  await e.run(dm, [{ type: "char.remove", id: "m1" }]);
  assert.equal(turn(e), "b");
  await e.run(dm, [{ type: "char.remove", id: "b" }]);
  assert.equal(turn(e), "m2", "si se va quien tenía el turno, le toca al siguiente");
  await e.run(dm, [{ type: "char.remove", id: "m2" }]);
  assert.equal(turn(e), "a");
  assert.equal(e.doc.session.combat.round, 2);
  await e.run(dm, [{ type: "char.remove", id: "a" }]);
  assert.deepEqual([e.doc.session.combat.order, e.doc.session.combat.index], [[], 0]);
});

test("al encoger el mapa, las fichas de fuera vuelven a «Sin desplegar»", async () => {
  const e = table(), m = map(e);
  await e.run(dm, [{ type: "token.move", id: "a", mapId: m.id, x: m.cols - 1, y: 1 }, { type: "token.move", id: "b", mapId: m.id, x: 1, y: 1 }]);
  await e.run(dm, [{ type: "map.patch", id: m.id, fields: { cols: 8 } }]);
  assert.deepEqual([char(e, "a").mx, char(e, "a").mapId, char(e, "b").mx], [null, "", 1]);
});

test("el daño a 0 de vida cuenta como fallo de muerte", async () => {
  const e = table(), c = char(e, "a"), hit = damage => e.run(dm, [{ type: "hp.apply", id: "a", damage }]);
  await hit(12);
  assert.deepEqual([c.hp, c.deathFail], [0, 0]);
  await hit(1);
  assert.equal(char(e, "a").deathFail, 1);
  await hit(10);
  assert.equal(char(e, "a").deathFail, 3, "el golpe llega a su máximo de vida");
  const f = table();
  await f.run(dm, [{ type: "hp.apply", id: "b", damage: 20 }]);
  assert.equal(char(f, "b").deathFail, 3, "sobran tantos puntos como su máximo");
  await f.run(dm, [{ type: "hp.apply", id: "m1", damage: 40 }]);
  assert.equal(char(f, "m1").deathFail, 0, "a los monstruos no se les cuenta");
});

test("nadie entra con el nombre del DM", () => {
  const e = table();
  for (const name of ["DM", "d.m.", "Máster", "Mesa"]) assert.match(e.join({ name, role: "player" }).error, /se reserva/);
  assert.ok(e.join({ name: "Dmitri", role: "player" }).client);
});

test("la vida no pasa del máximo y con vida no se sigue inconsciente", async () => {
  const e = table();
  await e.run(dm, [{ type: "char.patch", id: "a", fields: { maxHp: 6 } }]);
  assert.equal(char(e, "a").hp, 6);
  await e.run(dm, [{ type: "hp.apply", id: "a", damage: 7 }]);
  assert.ok(char(e, "a").conditions.includes("inconsciente"));
  await e.run(dm, [{ type: "char.patch", id: "a", fields: { hp: 4 } }]);
  assert.ok(!char(e, "a").conditions.includes("inconsciente"));
});

test("al cambiar de personaje, el anterior queda libre", async () => {
  const e = table(), { client } = e.join({ name: "Eva", role: "player", charId: "a" });
  await e.run(client, [{ type: "char.claim", id: "b" }]);
  assert.deepEqual([char(e, "a").claimedBy, char(e, "b").claimedBy], ["", "Eva"]);
});

test("los dados raros se tiran bien o se rechazan", () => {
  for (let i = 0; i < 40; i++) assert.equal(roll("1d1").total, 1);
  assert.equal(roll("100d6").parts[0].rolls.length, 100);
  assert.equal(roll("1d0"), null);
  assert.equal(roll("999d6"), null);
});

test("Mesa arranca con archivos dañados y recupera la copia", { timeout: 40000 }, async () => {
  const data = mkdtempSync(path.join(tmpdir(), "mesa-danada-")), id = "aaaaaaaaaaaa", other = "bbbbbbbbbbbb";
  const port = await new Promise(r => { const s = createServer().listen(0, () => { const p = s.address().port; s.close(() => r(p)); }); });
  const game = title => { const d = emptyDoc(); d.session.title = title; return JSON.stringify({ pin: "123456", clients: [], doc: d }); };
  for (const x of [id, other]) mkdirSync(path.join(data, "campanas", x), { recursive: true });
  writeFileSync(path.join(data, "campanas", id, "mesa.json"), game("Buena").slice(0, 200));
  writeFileSync(path.join(data, "campanas", id, "mesa.copia-1.json"), game("Recuperada"));
  writeFileSync(path.join(data, "campanas", other, "mesa.json"), game("Sana"));
  writeFileSync(path.join(data, "campanas.json"), "{roto");
  const p = spawn(process.execPath, [path.resolve("server.js"), "--port", String(port), "--data", data, "--sin-novedades"], { stdio: "ignore" });
  try {
    let info = null;
    for (let i = 0; i < 100 && !info; i++) {
      await new Promise(r => setTimeout(r, 200));
      try { info = await (await fetch(`http://127.0.0.1:${port}/api/launcher`)).json(); } catch { /* aún no */ }
    }
    assert.ok(info, "el servidor arranca");
    assert.deepEqual(info.campaigns.map(c => c.title).sort(), ["Recuperada", "Sana"]);
    assert.ok(readdirSync(path.join(data, "campanas", id)).some(f => f.startsWith("mesa.danada-")), "lo dañado se guarda aparte");
  } finally {
    const gone = new Promise(r => p.once("exit", r));
    p.kill();
    await gone;
    rmSync(data, { recursive: true, force: true });
  }
});
