// Run after `yarn build`: node --test tests/gridmaster-sage.test.cjs
// The Sage hands back the Dramen staff, claimed relic items, the shark and unread scrolls.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { Location } = require("../dist/game/model/Location");
const Common = require("../plugins/modes/gridmaster/Common.GridMaster");
const Data = require("../plugins/modes/gridmaster/Data.GridMaster");
const Grid = require("../plugins/modes/gridmaster/Grid.GridMaster");
const Scrolls = require("../plugins/modes/gridmaster/Scrolls.GridMaster");
const Sage = require("../plugins/modes/gridmaster/Sage.GridMaster");

class Dialogue {
  constructor(index, ...args) { this.args = args; }
  setTitle(title) { this.title = title; return this; }
}
class NpcDialogue extends Dialogue {}
class ItemStatementDialogue extends Dialogue {}
class StatementDialogue extends Dialogue {}
class OptionDialogue extends Dialogue {}
class DialogueChainBuilder {
  constructor() { this.chain = []; }
  add(...dialogues) { this.chain.push(...dialogues); return this; }
}
const owned = new Set();
const RELIC_ITEM = 4151;
let grid;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  grid = Data.load(CacheDefinitions);
  Common.init({
    core: { CacheDefinitions, Location, Bank: { owns: (_player, id) => owned.has(id) }, DialogueChainBuilder, NpcDialogue, ItemStatementDialogue, StatementDialogue, OptionDialogue },
    getPluginConfig: () => true,
    setWorldProfile: () => {},
    emitCustomEvent: (name, query) => {
      if (name === "league:relic-items" && query.relic === "power-miner") query.items = [RELIC_ITEM];
    },
  });
});

/** A character that claimed the rewards of these names. */
function character(names, free = 28) {
  const claimed = {};
  for (const name of names) {
    const slot = grid.slots.findIndex((choices, at) => !(at in claimed) && choices.some((reward) => reward.name === name));
    claimed[slot] = grid.slots[slot].findIndex((reward) => reward.name === name) + 1;
  }
  const attributes = new Map([[Grid.STATE_ATTRIBUTE, { claimed, progress: {} }]]);
  const shown = [];
  const added = [];
  return {
    shown, added,
    getProfile: () => "gridmaster",
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getLocation: () => new Location(3224, 3215, 0),
    getInventory: () => ({ getFreeSlots: () => free - added.length, adds: (id) => added.push(id) }),
    getPacketSender: () => ({ sendInterfaceRemoval: () => {} }),
    getDialogueManager: () => ({ startDialogues: (builder) => shown.push(builder.chain) }),
  };
}

const obj = (name) => CacheDefinitions.getObjId(name);
const sageId = () => CacheDefinitions.getNpcId(Common.DATA.sage.npc);

test("the Sage is the cache's NPC, with both of the Wiki's options", () => {
  assert.equal(sageId(), 14799);
  assert.ok(Common.DATA.sage.supplies.every((name) => Number.isInteger(obj(name))));
});

test("owed: the staff, claimed relic items, the shark and unread scrolls, none already owned", () => {
  owned.clear();
  const player = character(["Power Miner", "Corrupted Shark", "Gatherer", "Combatant"]);
  player.setAttribute(Scrolls.BONDS_ATTRIBUTE, { "Combatant scroll": ["ATTACK", "MAGIC", "PRAYER"] });
  assert.deepEqual(Sage.owed(player).sort(), [obj("dramen_staff"), RELIC_ITEM, obj("event_corrupted_shark"), obj("reward_gatherer")].sort());
  owned.add(obj("dramen_staff"));
  owned.add(RELIC_ITEM);
  assert.deepEqual(Sage.owed(player).sort(), [obj("event_corrupted_shark"), obj("reward_gatherer")].sort());
});

test("Collect-items hands over what fits with the transcript's box, or says nothing is needed", () => {
  owned.clear();
  const several = character(["Corrupted Shark"]);
  assert.equal(Sage.collectItems({ player: several, npcId: sageId() }), true);
  assert.equal(several.added.length, 2);
  assert.equal(several.shown.at(-1)[0].args[1], "You receive some items from the Sage.");
  const tight = character(["Corrupted Shark"], 1);
  Sage.collectItems({ player: tight, npcId: sageId() });
  assert.deepEqual(tight.added, [obj("dramen_staff")]);
  owned.add(obj("dramen_staff"));
  const none = character([]);
  Sage.collectItems({ player: none, npcId: sageId() });
  assert.equal(none.shown.at(-1)[0].args[1], "It doesn't look like you need any Grid Master items right now. I'll be here if you ever do.");
});

test("another NPC and a main character are left to others; the courtyard counts as near", () => {
  assert.equal(Sage.talk({ player: character([]), npcId: 14144 }), false);
  assert.equal(Sage.collectItems({ player: { getProfile: () => "main" }, npcId: sageId() }), false);
  assert.equal(Sage.nearSage(character([])), true);
  assert.equal(Sage.nearSage({ getLocation: () => new Location(3200, 3200, 0) }), false);
});
