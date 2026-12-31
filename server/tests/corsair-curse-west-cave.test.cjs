// Run after `yarn build`: node --test tests/corsair-curse-west-cave.test.cjs
//
// The west cave (31766, ds2_ogre_cave_entrance_2 at 2482,2890,0) is a captured loc teleport whose
// recorded landing is 1971,9035,1 by the Corsair Cove Dungeon's Feldip exit. The quest plugin must
// leave that click to LocTeleports; claiming it sent the player to 2011,9007,1, beside Chief Tess
// (2010,9007,1). The quest's own vine-ladder entrance (31791) still stays with the quest.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const { test } = require("node:test");

const QUEST = process.env.CORSAIR_QUEST || [
  path.resolve(__dirname, "up/server/plugins/quests/quests/CorsairCurse.Quest.js"),
  path.resolve(__dirname, "../plugins/quests/quests/CorsairCurse.Quest.js"),
  path.resolve(__dirname, "../../game/server/plugins/quests/quests/CorsairCurse.Quest.js"),
].find((file) => fs.existsSync(file));
const TELEPORTS = process.env.CORSAIR_TELEPORTS || [
  path.resolve(__dirname, "../plugins/world/data/loc-teleports.json"),
  path.resolve(__dirname, "../../game/server/plugins/world/data/loc-teleports.json"),
].find((file) => fs.existsSync(file));
assert.ok(QUEST, "CorsairCurse.Quest.js");
assert.ok(TELEPORTS, "loc-teleports.json");

class Location {
  constructor(x, y, z = 0) { this.x = x; this.y = y; this.z = z; }
  getX() { return this.x; }
  getY() { return this.y; }
  getZ() { return this.z; }
  clone() { return new Location(this.x, this.y, this.z); }
}
const item = (id) => ({ getId: () => id });
const Skill = { FIREMAKING: { getIndex: () => 11 }, CRAFTING: { getIndex: () => 12 }, DEFENCE: { getIndex: () => 13 } };
const core = {
  Animation: class { constructor(id, delay = 0) { this.id = id; this.delay = delay; } },
  GameObject: class {},
  MagicCombatMethod: class {
    start() { return null; }
    hits() { return []; }
  },
  CombatSpells: Object.fromEntries(["WIND_STRIKE", "WATER_STRIKE", "EARTH_STRIKE", "FIRE_STRIKE", "CURSE"]
    .map((name) => [name, { maximumHit: () => 1 }])),
  Projectile: { createProjectile() { return {}; }, arrivalCycles() { return 0; }, LEGACY_MAGIC_END_BASE: 46 },
  ItemIdentifiers: {
    OGRE_ARTEFACT_2: 21837, TINDERBOX: 590, SPADE: 952, FEATHER: 314, ABYSSAL_WHIP: 4151,
  },
  Location,
  NpcIdentifiers: {
    CAPTAIN_TOCK: 7956, CAPTAIN_TOCK_2: 7957, CAPTAIN_TOCK_3: 7958,
    ITHOI_THE_NAVIGATOR: 7961, ITHOI_THE_NAVIGATOR_2: 7963, ITHOI_THE_NAVIGATOR_3: 7964,
    CABIN_BOY_COLIN: 7965, CABIN_BOY_COLIN_2: 7966, CABIN_BOY_COLIN_3: 7967,
    GNOCCI_THE_COOK: 7970, GNOCCI_THE_COOK_2: 7971, GNOCCI_THE_COOK_3: 7972,
    ARSEN_THE_THIEF: 7976, CHIEF_TESS: 7988, YUSUF: 7995, YUSUF_2: 7996,
  },
  ObjectIdentifiers: {
    TELESCOPE_10: 31632, SPADE_2: 31585, COL_FF9040_TINDERBOX_COL: 31634,
    DRIFTWOOD_4: 31721, WET_DRIFTWOOD: 31723, HOLE_54: 31791, CAVE_59: 31766, VINE_LADDER_2: 31790,
  },
  ObjectManager: { replaceInPlace() {} },
  Skill,
  Task: class {
    constructor(ticks, key, owner) { this.ticks = ticks; this.key = key; this.owner = owner; this.execute = () => {}; }
    stop() {}
  },
  TaskManager: { submit(task) { task.execute(); }, cancelTasks() {} },
};

const questHandle = {
  getStage: (player) => Number(player.getAttribute?.("stage")) || 0,
  setStage: (player, value) => player.setAttribute?.("stage", value),
  isComplete: () => false,
  complete() {},
  varbitValue: () => 0,
};
const runtime = {
  registerQuest: (_api, def) => { runtime.def = def; return questHandle; },
  refreshQuestList() {},
  startTranscript() { return true; },
  questStartMessage: () => "",
};
const scenes = {
  ensureBound() {},
  playing: () => false,
  tailAfter: () => null,
  stop() {},
  fightOf: () => null,
  fade() {},
  telescope() {},
  fire() {},
  ship() {},
  fight() {},
  leaveFight: () => false,
  heldPlayerLine() {},
};
const stubs = new Map([
  ["../../world/Landing", { died: () => false }],
  ["../QuestRuntime", runtime],
  ["../corsaircurse/Journal.CorsairCurse", { buildLines: () => [] }],
  ["../../world/LastClick", { talkMaySetOff: () => true }],
  ["../corsaircurse/Scenes.CorsairCurse", () => scenes],
]);

const handlers = [];
const api = new Proxy({
  core,
  onObjectInteraction: (handler) => handlers.push(handler),
  onCustomEvent() {},
  emitCustomEvent() {},
  persistAttribute() {},
  getPluginConfig: (_key, fallback) => fallback,
}, {
  get: (target, prop) => (prop in target ? target[prop] : () => {}),
});

const originalLoad = Module._load;
Module._load = function (request, parent, ...rest) {
  if (parent?.filename === QUEST && stubs.has(request)) return stubs.get(request);
  return originalLoad.call(this, request, parent, ...rest);
};
try {
  delete require.cache[require.resolve(QUEST)];
  require(QUEST)(api);
} finally {
  Module._load = originalLoad;
  delete require.cache[require.resolve(QUEST)];
}
assert.equal(handlers.length, 1, "the quest registers its object interaction handler");
const handleObjectInteraction = handlers[0];

function actor(at) {
  const moves = [];
  return {
    moves,
    getLocation: () => new Location(...at),
    moveTo: (location) => moves.push([location.getX(), location.getY(), location.getZ()]),
    getAttribute: () => 0,
    setAttribute() {},
    getPacketSender: () => new Proxy({}, { get: () => () => {} }),
    getInventory: () => ({ getAmount: () => 0, isFull: () => false, adds() {} }),
    performAnimation() {},
    sendMessage() {},
  };
}

test("the west cave (31766) is left to its captured teleport, not sent to Chief Tess", () => {
  const player = actor([2481, 2890, 0]);
  const event = { player, objectId: 31766, handled: false };
  handleObjectInteraction(event);
  assert.equal(event.handled, false, "the quest leaves the west cave click to LocTeleports");
  assert.deepEqual(player.moves, [], "the quest does not move the player to 2011,9007,1 beside Chief Tess");
  const entry = require(TELEPORTS).locs.find((loc) => loc.id === 31766 && loc.x === 2482 && loc.y === 2890 && loc.z === 0 && loc.op === 1);
  assert.ok(entry, "the west cave has its captured loc teleport entry");
  assert.deepEqual(entry.to, [1971, 9035, 1], "LocTeleports lands at 1971,9035,1 by the dungeon's Feldip exit");

  // The quest's own vine-ladder entrance is still its own.
  const delver = actor([2521, 2862, 0]);
  const ladder = { player: delver, objectId: 31791, handled: false };
  handleObjectInteraction(ladder);
  assert.equal(ladder.handled, true, "the vine-ladder entrance (31791) is still handled by the quest");
  assert.deepEqual(delver.moves, [[2012, 9006, 1]], "and still lands in the dungeon");
});
