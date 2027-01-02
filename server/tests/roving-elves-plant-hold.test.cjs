// Run after `yarn build`: node --test tests/roving-elves-plant-hold.test.cjs
//
// Roving Elves: the seed planted around the ticks the raised room's door (Waterfall Quest) has the player. The door lets go
// of them a tick after it has put them in the room, and a planting begun on that tick keeps its own hold.
// Real plugins, Player and session; clicks are client packets. No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId } = require("../dist/net/protocol/NativeClientPackets");

const BELOW = [2566, 9901, 0], DOOR_IN = [2566, 9901], ROOM = [2604, 9901, 0], DOOR_OUT = [2604, 9900], BEYOND = [2604, 9906];
const DOOR = 2002, CRYSTAL = 5248, BUSY = 12393, KEY = 298;
const DIG_TEXT = "You dig a small hole with your spade.", DROP_TEXT = "You drop the crystal seed in the hole.";
const WRONG_PLACE = "This seed may only be planted close to Glarial's remains.";
/** The door is opened on tick 0 and has put the player in the room on tick 4, still held. */
const ARRIVAL = 4;
const PLANTING_TICKS = 4;
h.key = "roving_elves";
let I;
before(async () => {
  await h.setup([BELOW, ROOM], { definitions: true });
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, at, seeds = 1) {
  const f = h.actor(t, { stage: 4, at, done: ["regicide", "waterfall_quest"], items: [I.SPADE, KEY, ...Array(seeds).fill(I.CONSECRATION_SEED_2)] });
  h.ticks(f, 3); // the cavern's music
  f.tick = 0;
  f.messages.length = 0;
  return f;
}
const seeds = (f) => f.player.getInventory().getAmount(I.CONSECRATION_SEED_2);
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const held = (f) => f.player.getMovementQueue().isMovementBlocked();
const busy = (f) => f.player.getPacketSender().getVarbit(BUSY) === 1;
const said = (f) => f.messages.map((m) => [m.tick, m.text]);
const crystals = () => [[2604, 9902], [2605, 9901], [2603, 9901], [2604, 9900]].flatMap(([x, y]) =>
  h.core.ObjectManager.objectsAt(new h.core.Location(x, y, 0))).filter((o) => o.getId() === CRYSTAL).length;
const open = (f, [x, y]) => f.connection.dispatch([{ type: "object_option", id: DOOR, x, y, clickType: 1 }]);
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
/** The seed's "Plant", as the client sends it: IF_BUTTON2 on its inventory slot. */
function plant(f) {
  const frame = Buffer.alloc(9);
  frame[0] = ClientPacketId.IF_BUTTON2;
  frame.writeInt32BE(149 << 16, 1);
  frame.writeUInt16BE(f.player.getInventory().getSlotForItemId(I.CONSECRATION_SEED_2), 5);
  frame.writeUInt16BE(I.CONSECRATION_SEED_2, 7);
  return f.connection.dispatch(decodeClientPackets(frame)).then(() => f.connection.processTurnPackets());
}
/** In through the door from below, up to `tick`. */
async function comeIn(t, tick = ARRIVAL, count = 1) {
  const f = actor(t, BELOW, count);
  await open(f, DOOR_IN);
  h.ticks(f, tick);
  return f;
}
/** Nobody is held, and a walk to `goal` gets somewhere. */
async function walksOff(f, goal, where) {
  assert.equal(held(f), false, `${where}: not held`);
  assert.equal(busy(f), false, `${where}: not busy`);
  const from = tile(f);
  await walk(f, goal);
  h.ticks(f, 2);
  assert.notDeepEqual(tile(f), from, `${where}: walks off`);
}

test("planting on the tick the door lets the player in holds them until the crystal has grown", async (t) => {
  const f = await comeIn(t);
  assert.deepEqual([tile(f), held(f)], [ROOM, true], "in the room, and the door still has them");
  await plant(f);
  const states = [];
  for (let i = 0; i < PLANTING_TICKS; i++) {
    await walk(f, BEYOND);
    h.tick(f);
    states.push([tile(f), held(f), busy(f), seeds(f), h.stage(f)]);
  }
  const planting = [ROOM, true, true, 1, 4];
  assert.deepEqual(states.slice(0, 3), [planting, planting, planting]);
  assert.deepEqual(states[3].slice(1), [false, false, 0, 5]);
  assert.deepEqual(said(f), [[ARRIVAL, DIG_TEXT], [ARRIVAL + 2, DROP_TEXT]]);
  h.ticks(f, 24);
  assert.equal(crystals(), 0);
  await walksOff(f, BEYOND, "after the crystal");
});

test("a Plant click on the ticks before and after does what it did", async (t) => {
  for (let tick = 1; tick <= ARRIVAL + 3; tick++) {
    if (tick === ARRIVAL) continue;
    const f = await comeIn(t, tick);
    await plant(f);
    h.ticks(f, PLANTING_TICKS);
    const where = `tick ${tick}`, early = tick < ARRIVAL;
    assert.deepEqual(said(f), early ? [[tick, WRONG_PLACE]] : [[tick, DIG_TEXT], [tick + 2, DROP_TEXT]], where);
    assert.deepEqual([seeds(f), h.stage(f)], early ? [1, 4] : [0, 5], where);
    assert.equal(held(f), false, where);
    h.ticks(f, 24);
  }
});

test("without a planting the door still lets go a tick after the player is in", async (t) => {
  const f = await comeIn(t);
  assert.equal(held(f), true);
  h.tick(f);
  await walksOff(f, BEYOND, "a tick later");
});

test("two seeds, and Plant clicked on every tick from the arrival on: one is planted", async (t) => {
  const f = await comeIn(t, ARRIVAL, 2);
  await plant(f);
  await plant(f);
  for (let i = 0; i < PLANTING_TICKS + 3; i++) {
    await walk(f, BEYOND);
    h.tick(f);
    await plant(f);
  }
  assert.deepEqual([seeds(f), h.stage(f)], [1, 5]);
  assert.deepEqual(said(f).filter(([, text]) => text === DIG_TEXT), [[ARRIVAL, DIG_TEXT]]);
  h.ticks(f, 24);
});

test("a planting begun on the arrival and cut short at any tick lets go of the player", async (t) => {
  for (let tick = 0; tick < PLANTING_TICKS; tick++) for (const [how, cut] of [
    ["a death", (p) => { p.setHitpoints(0); p.appendDeath(); }],
    ["a move elsewhere", (p) => p.moveTo(new h.core.Location(...BELOW))],
    ["the seed is gone", (p) => p.getInventory().deleteNumber(I.CONSECRATION_SEED_2, 1)],
    ["a logout", (p) => p.onLogout()],
  ]) {
    const f = await comeIn(t), where = `${how} at tick ${tick}`;
    await plant(f);
    h.ticks(f, tick);
    cut(f.player);
    if (how === "a logout") {
      assert.deepEqual([held(f), seeds(f), h.stage(f)], [false, 0, 5], `${where}: planted once`);
    } else {
      h.ticks(f, how === "a death" ? 16 : 6);
      assert.equal(h.stage(f), 4, where);
      if (how === "a move elsewhere") assert.equal(seeds(f), 1, where);
      assert.deepEqual([held(f), busy(f)], [false, false], where);
      assert.equal(crystals(), 0, `${where}: no crystal`);
    }
    h.ticks(f, 24);
  }
});

test("out through the door around a planting: never stuck, and the seed is planted or kept", async (t) => {
  for (const [plantAt, openAt] of [[0, 0], [1, 0], [2, 0], [3, 0], [4, 0], [0, 1], [0, 2], [0, 3], [0, 4], [0, 5]]) {
    const f = actor(t, ROOM), where = `Plant on tick ${plantAt}, Open on tick ${openAt}`;
    for (let i = 0; i < 12; i++) {
      if (i === openAt) await open(f, DOOR_OUT);
      if (i === plantAt) await plant(f);
      h.tick(f);
    }
    assert.equal(seeds(f), h.stage(f) === 5 ? 0 : 1, where);
    assert.deepEqual([held(f), busy(f)], [false, false], where);
    h.ticks(f, 24);
    await walksOff(f, tile(f)[0] === BELOW[0] ? [2566, 9898] : BEYOND, where);
  }
});
