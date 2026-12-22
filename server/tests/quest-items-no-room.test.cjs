// Run after `yarn build`: node --test tests/quest-items-no-room.test.cjs
// Quest items handed over in dialogue with a bare `adds` vanished on a full inventory while the quest moved on.
// They now land under the player. Real Player, real full Inventory, the dialogue action fired as the game fires it.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");

let core;
let I;
let QuestRuntime;
let next = 9400;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  QuestRuntime = require("../plugins/quests/QuestRuntime");
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function packed(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("noroom" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  t.after(() => p.setRegistered(false));
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(I.LOGS, 1));
  const dropped = [];
  t.mock.method(ItemOnGroundManager, "registers", (player, item) => { dropped.push([item.getId(), item.getAmount()]); return null; });
  return { p, dropped };
}

const droppedAmount = (f, id) => f.dropped.filter(([itemId]) => itemId === id).reduce((sum, [, amount]) => sum + amount, 0);

function fire(f, npcId, stepId) {
  PM.emitCustomEvent("npc-dialogue:action", { player: f.p, npcId, stepId, kind: "action", handled: false });
}

test("Olaf's damp planks land under a player with a full inventory and the quest still moves on", (t) => {
  const f = packed(t);
  const quest = QuestRuntime.questNamed("Olaf's Quest");
  quest.setStage(f.p, 30);
  fire(f, 4488, "X7TD0c");
  assert.equal(quest.getStage(f.p) > 30, true, "the stage moved");
  assert.equal(droppedAmount(f, I.DAMP_PLANKS), 1, "the planks are on the floor, not gone");
});

test("Making Friends with My Arm's potion lands under a player with a full inventory", (t) => {
  const f = packed(t);
  QuestRuntime.questNamed("Making Friends with My Arm");
  fire(f, 4157, "C_sOnO");
  assert.equal(droppedAmount(f, I.REDUCED_CADAVA_POTION), 1, "the potion is on the floor, not gone");
});
