// Run after `yarn build`: node --test tests/mimic-arena-exit.test.cjs
// Leaving the Mimic's arena however the fight ends: leaving, dying or logging out tears the
// instance down, and logging back in where a fight was puts the player by the strange casket,
// where the keyhole puts them. A login anywhere else moves nobody.
const assert = require("node:assert/strict");
const { test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const Shared = require("../plugins/bosses/mimic/Shared.Mimic");
const State = require("../plugins/bosses/mimic/State.Mimic");
const Lair = require("../plugins/bosses/mimic/Lair.Mimic");
const Challenge = require("../plugins/bosses/mimic/Challenge.Mimic");
const { Item } = require("../dist/game/model/Item");
const { Location } = require("../dist/game/model/Location");

class PrivateArea {
  enter(player) { player.area = this; }
  add(npc) { npc.area = this; }
  destroy() { this.destroyed = true; }
  postLeave() {}
}

/** Lair against a fake API; `login(player)` runs its login hooks, `removed` is the NPC removal queue. */
function setup() {
  const logins = [], removed = [];
  const core = { ItemIdentifiers: { MIMIC: 23184 }, NpcIdentifiers: { THE_MIMIC: 7979, THE_MIMIC_2: 8633 },
    ObjectIdentifiers: {}, PrivateArea, Boundary: class {}, Location, World: { getRemoveNPCQueue: () => removed } };
  const api = {
    core, onObjectInteraction() {}, onCustomEvent() {}, onPlayerLogin: handler => logins.push(handler),
    spawnNpc: definition => ({ id: definition.id, getId() { return this.id; }, isRegistered: () => true, getHitpoints: () => 100,
      setNpcTransformationId(id) { this.id = id; }, setFlag() {}, getCombat: () => ({ attack() {} }) }),
  };
  Shared.bind(api);
  Lair.attach(api);
  return { removed, login: player => { for (const handler of logins) handler({ player }); } };
}

function playerAt(x, y, z) {
  const moves = [];
  return {
    moves, location: new Location(x, y, z), getLocation() { return this.location; }, getArea() { return this.area; },
    moveTo(to) { moves.push([to.getX(), to.getY(), to.getZ()]); this.location = to; },
  };
}

/** A player at Watson's strange casket with an elite Mimic. */
function fighter() {
  const items = [new Item(23184)], attributes = new Map();
  const player = Object.assign(playerAt(1645, 3570, 1), {
    isRegistered: () => true, getHitpoints: () => 10, isPlayer: () => true, getAsPlayer() { return this; },
    getPrivateArea() { return this.area; }, sendMessage() {},
    getAttribute: key => attributes.get(key), setAttribute: (key, value) => attributes.set(key, value),
    getInventory: () => ({ getItems: () => items, getSlotForItemId: id => items.findIndex(item => item?.getId() === id) }),
  });
  State.initialize(items[0], "elite", 5);
  State.ensure(player, items[0]);
  return player;
}

test("leaving, dying or logging out with the Mimic awake tears the instance down", () => {
  for (const logout of [false, true]) {
    const { removed } = setup();
    const player = fighter();
    assert.equal(Lair.enterArena(player), true);
    const area = player.area, session = Lair.sessionOf(area);
    assert.equal(Challenge.challenge({ player, npc: session.casket }), true);
    area.postLeave(player, logout);
    assert.equal(Lair.sessionOf(area), null, "no session outlives the fight");
    assert.ok(removed.length > 0 && removed.every(npc => npc === session.boss), "the Mimic goes with it");
    assert.equal(area.destroyed, true);
  }
});

test("a login in the arena room puts the player by the strange casket", () => {
  const { login } = setup();
  for (const [x, y] of [[2719, 4314], [2710, 4311], [2727, 4324]]) {
    const player = playerAt(x, y, 1);
    login(player);
    assert.deepEqual(player.moves, [[1645, 3570, 1]], `from ${x}, ${y}`);
  }
});

test("a login anywhere else stays put, the open-world Mimic's floor below the arena included", () => {
  const { login } = setup();
  for (const [x, y, z] of [[2718, 4318, 0], [2709, 4314, 1], [2719, 4325, 1], [1645, 3570, 1], [3222, 3218, 0]]) {
    const player = playerAt(x, y, z);
    login(player);
    assert.deepEqual(player.moves, [], `at ${x}, ${y}, ${z}`);
  }
});
