// Run after `node --test tests/tempoross-retired-sailor.test.cjs` (after `yarn build`).
//
// The Retired sailor at the Ruins of Unkah (Wiki, Transcript:Retired sailor): an item
// used on him is exchanged for 25 soaked pages with its box ("You exchange a barrel
// for 25 soaked pages.", "... a tackle box ...", "... a tome ..."), and anything else
// gets his "No thank you.". Driven through PM.emitItemOnNpc on real players.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, I, next = 4000;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  PM.emitServerStartup({});
});

after(() => PM.emitServerShutdown({}));

function actor(name) {
  const transport = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(transport));
  p.setIndex(next++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(3160, 2850, 0));
  p.getInventory().resetItems();
  return p;
}

const sailor = () => new core.NPC(10612, new core.Location(3160, 2850, 0));

function useOnSailor(p, itemId) {
  const event = { player: p, target: sailor(), npcId: 10612, targetIndex: 0, item: p.getInventory().getItems()[0], itemId, slot: 0, interfaceId: 0, handled: false };
  PM.emitItemOnNpc(event);
  return event;
}

test("each reward item is exchanged for 25 soaked pages, with its box", () => {
  const cases = [
    [I.FISH_BARREL, "You exchange a barrel for 25 soaked pages."],
    [I.TACKLE_BOX, "You exchange a tackle box for 25 soaked pages."],
    [I.TOME_OF_WATER_EMPTY_, "You exchange a tome for 25 soaked pages."],
    [I.BIG_HARPOONFISH, "You exchange a big harpoonfish for 25 soaked pages."],
  ];
  cases.forEach(([itemId, text], slot) => {
    const p = actor(`sailor-trade-${slot}`);
    p.getInventory().setItem(0, new core.Item(itemId));
    const event = useOnSailor(p, itemId);
    assert.equal(event.handled, true, text);
    assert.equal(p.getInventory().getAmount(itemId), 0, "the item is traded away");
    assert.equal(p.getInventory().getAmount(I.SOAKED_PAGE), 25, "25 soaked pages come back");
    assert.equal(p.getDialogueManager().getCurrent()?.getText?.(), text);
  });
});

test("any other item gets his refusal and stays with the player", () => {
  const p = actor("sailor-refuse");
  p.getInventory().setItem(0, new core.Item(I.ROPE));
  const event = useOnSailor(p, I.ROPE);
  assert.equal(event.handled, true);
  assert.equal(p.getInventory().getAmount(I.ROPE), 1, "nothing is taken");
  assert.equal(p.getInventory().getAmount(I.SOAKED_PAGE), 0);
  assert.equal(p.getDialogueManager().getCurrent()?.getText?.(), "No thank you.");
});

test("the exchange is not answered for another NPC", () => {
  const p = actor("sailor-other");
  p.getInventory().setItem(0, new core.Item(I.FISH_BARREL));
  const event = { player: p, target: new core.NPC(10605, new core.Location(3160, 2850, 0)), npcId: 10605, targetIndex: 0, item: p.getInventory().getItems()[0], itemId: I.FISH_BARREL, slot: 0, interfaceId: 0, handled: false };
  PM.emitItemOnNpc(event);
  assert.equal(p.getInventory().getAmount(I.FISH_BARREL), 1, "the barrel stays put");
  assert.equal(p.getInventory().getAmount(I.SOAKED_PAGE), 0);
});
