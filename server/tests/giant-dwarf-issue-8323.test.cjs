// Run after `yarn build`: node --test tests/giant-dwarf-issue-8323.test.cjs
// Issue #8323: stackables counting toward the bookcase's 30kg, only plain logs fuelling Vermundi's machine,
// the right boot taken by hand, "[company name]" shown as the consortium speaker's name. Real cache and plugins.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Runtime = require("../plugins/quests/QuestRuntime");

let core, next = 9960;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function player() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++); p.setUsername("gd8323" + next); p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(2865, 10200, 0)); p.needsPlacement = false;
  Runtime.getRegisteredQuests().find((q) => q.key === "giant_dwarf").setStage(p, 20);
  return p;
}
const line = (p) => p.getDialogueManager().getCurrent?.();
const count = (p, id) => p.getInventory().getAmount(id);

test("coins and runes weigh nothing on the library ladder", () => {
  const p = player();
  p.setAttribute("quest.giant_dwarf.librarian", true);
  p.getInventory().adds(995, 1_000_000);
  PM.emitObjectInteraction({ player: p, object: new core.GameObject(6092, new core.Location(2860, 10228, 0), 10, 0, null), objectId: 6092, clickType: 1, location: { x: 2860, y: 10228, z: 0 }, handled: false });
  assert.equal(count(p, 5065), 1);
});

test("maple logs fuel the spinning machine", () => {
  const p = player();
  p.setAttribute("quest.giant_dwarf.clothes", 2);
  p.getInventory().adds(453, 1);
  p.getInventory().adds(1517, 1);
  PM.emitItemOnObject({ player: p, item: p.getInventory().get(0), itemId: 453, objectId: 6080, object: new core.GameObject(6080, new core.Location(2885, 10188, 0), 10, 0, null), itemSlot: 0, location: { x: 2885, y: 10188, z: 0 }, handled: false });
  // Live fills it for two ticks before the fuel is gone.
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.equal(count(p, 1517), 0);
  assert.equal(count(p, 453), 0);
});

test("the right boot cannot be picked up by hand", (t) => {
  const p = player();
  p.setAttribute("quest.giant_dwarf.boots", 2);
  t.mock.method(Math, "random", () => 0.9);
  const event = { player: p, groundItem: { getItem: () => new core.Item(5063, 1) }, groundItemId: 5063, clickType: 3, location: { x: 2836, y: 10226, z: 0 }, handled: false };
  PM.emitGroundItemPickup(event);
  assert.equal(event.handled, true);
});

test("a right boot dropped elsewhere is picked up as any item", () => {
  const p = player();
  const event = { player: p, groundItem: { getItem: () => new core.Item(5063, 1) }, groundItemId: 5063, clickType: 3, location: { x: 3222, y: 3218, z: 0 }, handled: false };
  PM.emitGroundItemPickup(event);
  assert.equal(event.handled, false);
});

test("a consortium secretary is shown by the company's name", () => {
  const p = player();
  const request = { player: p, npcId: 5992, variant: { page: "The Giant Dwarf", variant: "the-head-of-a-dwarf-talking-to-a-company-secretary" }, handled: false };
  PM.emitCustomEvent("npc-dialogue:start", request);
  let named = null;
  for (let i = 0; i < 6 && line(p) && !named; i++) {
    if (line(p).getNpcId?.() !== undefined) named = line(p).speakerName;
    else p.getDialogueManager().advance();
  }
  assert.equal(named, "Blue Opal Secretary");
});
