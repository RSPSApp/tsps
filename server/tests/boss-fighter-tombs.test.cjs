// The Tombs of Amascut as the boss fighter plays them: how it works out each puzzle, held against the rooms' own code.
const test = require("node:test");
const assert = require("node:assert/strict");
const { boot } = require("./helpers/scenario.cjs");
const Akkha = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Akkha.BotScripts");
const Apmeken = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Apmeken.BotScripts");
const BaBa = require("../plugins/bots/bot-scripts/boss-fighter/tombs/BaBa.BotScripts");
const Het = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Het.BotScripts");
const Scabaras = require("../plugins/bots/bot-scripts/boss-fighter/tombs/Scabaras.BotScripts");

let core;
let rooms;
let HetContent;

test.before(async () => {
  core = await boot();
  require("../plugins/minigames/toa/Shared.TombsOfAmascut").bind({ core, emitCustomEvent() {} });
  HetContent = require("../plugins/minigames/toa/Het.TombsOfAmascut");
  rooms = require("../plugins/minigames/toa/Facts.TombsOfAmascut").bossFight(core).tombs.rooms;
});

test("the plates it steps on light the whole ring, from whatever is lit", () => {
  for (let mask = 0; mask < 256; mask++) {
    const lit = Array.from({ length: 8 }, (_, i) => !!((mask >> i) & 1));
    for (const plate of Scabaras.presses(lit)) for (const i of [plate + 7, plate, plate + 1]) lit[i % 8] = !lit[i % 8];
    assert.ok(lit.every(Boolean), `from ${mask}`);
  }
});

/** The room's own beam over a floor with the bot's mirrors on it and what it mines and cleans gone: whether it reaches the shield. */
function beamReaches(things, way) {
  const layout = new Map();
  for (const [at, { kind, rotation }] of things) if (kind === "solid" || kind === "fixed") layout.set(at, { id: kind === "fixed" ? HetContent.MIRROR_FIXED : HetContent.SOLID_RISING - 1, rotation });
  for (const { x, y, rotation } of way.mirrors) layout.set(`${x},${y}`, { id: HetContent.MIRROR, rotation });
  const { HetPuzzleRoom } = HetContent._test;
  const room = { weakenPending: false, turn: HetPuzzleRoom.prototype.turn, areaSound() {}, beamHits() {}, beamGraphic() {}, blockerAt: (x, y) => layout.get(`${x},${y}`) ?? null };
  HetPuzzleRoom.prototype.fireBeam.call(room);
  return room.weakenPending;
}

test("the light goes the way it works out, by the room's own beam", () => {
  const { floor, stops, shield } = rooms.het;
  let seed = 7;
  const random = (below) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * below); };
  const within = (box, x, y) => x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
  let solved = 0;
  for (let round = 0; round < 60; round++) {
    const things = new Map();
    for (let n = 0; n < 45; n++) {
      const [x, y] = [floor.minX + random(21), floor.minY + random(21)];
      if ([...stops, shield].some((box) => within(box, x, y))) continue;
      things.set(`${x},${y}`, { kind: ["solid", "solid", "breakable", "fixed"][random(4)], x, y, rotation: random(4) });
    }
    const way = Het.wayOf({ room: rooms.het }, { things, blocked: () => false });
    if (!way) continue;
    solved += 1;
    assert.ok(way.mirrors.length <= rooms.het.carries, "no more mirrors than there are");
    assert.ok(beamReaches(things, way), `round ${round}: ${JSON.stringify(way.mirrors)}`);
  }
  assert.ok(solved >= 40, `only ${solved} of 60 floors had a way`);
});

test("Akkha's quadrants are the room's", () => {
  const { AkkhaRoom } = require("../plugins/minigames/toa/Akkha.TombsOfAmascut")._test;
  for (const [x, y] of [[3681, 5408], [3680, 5408], [3681, 5407], [3680, 5407], [3690, 5400], [3672, 5415]]) {
    assert.equal(Akkha.quadrantOf({ x, y }, rooms.akkha), AkkhaRoom.prototype.quadrantOf(new core.Location(x, y, 0)), `${x},${y}`);
  }
});

test("cover from Ba-Ba's rock is beside a body, never at its corner", () => {
  const body = { x: 10, y: 10 };
  assert.ok(BaBa.beside({ x: 9, y: 11 }, body, 2));
  assert.ok(BaBa.beside({ x: 10, y: 12 }, body, 2));
  assert.ok(!BaBa.beside({ x: 9, y: 9 }, body, 2));
  assert.ok(!BaBa.beside({ x: 10, y: 10 }, body, 2), "nor inside it");
});

test("a fault in Apmeken's room is known by what the seer is shown or says, until it is mended or judged", () => {
  const chat = [];
  const say = (tick, text, from = "") => chat.push({ serial: chat.length, tick, text, from });
  const known = { since: 0 };
  const stage = (tick) => ({ read: { getChat: () => chat }, room: rooms.apmeken, known, me: { name: "One" }, players: [{ name: "Two" }], tick });
  const { hazards, judged } = rooms.apmeken;
  assert.equal(Apmeken.trouble(stage(1)), null);
  say(5, hazards[0].says, "Two");
  assert.deepEqual([Apmeken.trouble(stage(6)).kind, Apmeken.trouble(stage(6)).seer.name], [hazards[0].kind, "Two"]);
  say(8, `<col=229628>${hazards[0].mended} coming from the hole.`);
  assert.equal(Apmeken.trouble(stage(9)), null, "its own part is done");
  say(40, `<col=a53fff>You sense ${hazards[1].shown}.`);
  const mine = Apmeken.trouble(stage(41));
  assert.deepEqual([mine.kind, mine.mine, mine.seer.name], [hazards[1].kind, true, "One"]);
  assert.equal(Apmeken.trouble(stage(40 + judged)), null, "it has been judged");
});
