// Run after `yarn build`: node --test tests/quest-items-no-room-handlers.test.cjs
// Quest items cut, found or dropped by object and kill handlers (not dialogue) with no room in the inventory.
// Real Player, real full Inventory, the event fired as the game fires it.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core;
let I;
let QuestRuntime;
let next = 9600;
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
  p.setIndex(next++); p.setUsername("handler" + p.getIndex()); p.setRegistered(true); p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3222, 3218, 0));
  t.after(() => p.setRegistered(false));
  const messages = [];
  p.sendMessage = (text) => { messages.push(String(text)); };
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(I.LOGS, 1));
  return { p, messages };
}

test("The Final Dawn: the dead branch is refused with the Wiki's line when there is no room, and the stage stays", (t) => {
  const f = packed(t);
  const quest = QuestRuntime.questNamed("The Final Dawn");
  f.p.getInventory().setItem(0, new core.Item(I.KNIFE, 1));
  quest.setStage(f.p, 21);
  const cut = () => PM.emitItemOnObject({
    player: f.p, itemId: I.KNIFE, objectId: 56470, object: new core.GameObject(56470, f.p.getLocation().clone(), 10, 0, null),
    definition: { getName: () => "Potted fan", getActions: () => [] },
    location: { x: f.p.getLocation().getX(), y: f.p.getLocation().getY(), z: 0 }, handled: false,
  });
  cut();
  assert.equal(quest.getStage(f.p), 21, "the stage did not move");
  assert.equal(f.p.getInventory().getAmount(I.BRANCH_4), 0);
  assert.ok(f.messages.some((m) => m.includes("realise you don't have room to hold it")), f.messages.join("|"));
  f.p.getInventory().setItem(5, new core.Item(-1, 0));
  cut();
  assert.equal(quest.getStage(f.p), 22, "with room the branch is cut and the stage moves");
  assert.equal(f.p.getInventory().getAmount(I.BRANCH_4), 1);
});
