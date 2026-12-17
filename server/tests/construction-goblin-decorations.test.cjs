// Run after `yarn build`: node --test tests/construction-goblin-decorations.test.cjs
//
// Goblin decorations on POH curtains and limestone/marble fireplaces.
// rsprox.net 260 (curtains) and 261 (limestone fireplace), rev 229, 10 Mar 2025.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");

let core, C, House, Instance, Goblin;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  C = core.CacheDefinitions;
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Goblin = require("../plugins/skills/construction/GoblinDecorations.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
function ownerInParlour(t, furniture, buildingMode = false) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`goblindecor${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const sent = [];
  t.mock.method(player, "sendMessage", (text) => { sent.push({ message: text }); });
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "PARLOUR", rotation: 0, furniture };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  return { player, sent, house: House.houseFor(player) };
}

function drawn(house, id) {
  const found = house.furnitureObjects.find((object) => object.getId() === id);
  assert.ok(found, `furniture ${id} is drawn`);
  return found;
}

function useItem(player, object, itemId) {
  const at = object.getLocation();
  const event = {
    player, object, objectId: object.getId(), itemId,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false,
  };
  PM.emitItemOnObject(event);
  return event;
}

function clickOption(player, object, option) {
  const at = object.getLocation();
  const clickType = object.getDefinition().getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${object.getId()} offers ${option}`);
  const event = {
    player, object, objectId: object.getId(), clickType,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false,
  };
  PM.emitObjectInteraction(event);
  return event;
}

function choose(player, label) {
  const pending = MultiChatboxPrompt.getPending(player);
  assert.ok(pending, `a menu is open to pick ${label}`);
  const slot = pending.options.indexOf(label) + 1;
  assert.ok(slot > 0, `${label} is in ${pending.options}`);
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot,
  }), true);
}

const PLAIN_CURTAINS = () => C.getLocId("poh_curtains_2") ?? 6775;
const XMAS_CURTAINS = () => Goblin.CURTAIN_BY_BUILDABLE.CURTAINS;
const PLAIN_STONE = () => C.getLocId("poh_fireplace_2") ?? 6782;
const XMAS_STONE = () => Goblin.FIREPLACE_BY_BUILDABLE.STONE_FIREPLACE;
const PLAIN_MARBLE = () => C.getLocId("poh_fireplace_3") ?? 6784;
const XMAS_MARBLE = () => Goblin.FIREPLACE_BY_BUILDABLE.MARBLE_FIREPLACE;
const PLAIN_CLAY = () => C.getLocId("poh_fireplace_1") ?? 6780;

test("using goblin decorations on curtains keeps the kit and draws Christmas curtains (rsprox 260)", (t) => {
  const { player, sent, house } = ownerInParlour(t, { CURTAINS: "CURTAINS" });
  player.getInventory().add(new core.Item(Goblin.ITEM, 1), true);
  const curtains = drawn(house, PLAIN_CURTAINS());
  const event = useItem(player, curtains, Goblin.ITEM);
  assert.equal(event.handled, true);
  assert.equal(player.getInventory().contains(Goblin.ITEM), true);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === XMAS_CURTAINS()));
  assert.deepEqual(sent.map((row) => row.message), [Goblin.DECORATE("Curtains")]);
});

test("Remove-decorations outside building mode is refused (rsprox 260)", (t) => {
  const { player, sent, house } = ownerInParlour(t, { CURTAINS: "CURTAINS" });
  player.getInventory().add(new core.Item(Goblin.ITEM, 1), true);
  useItem(player, drawn(house, PLAIN_CURTAINS()), Goblin.ITEM);
  sent.length = 0;
  const decorated = drawn(house, XMAS_CURTAINS());
  const event = clickOption(player, decorated, "Remove-decorations");
  assert.equal(event.handled, true);
  assert.deepEqual(sent.map((row) => row.message), [Goblin.REMOVE_BUILDING_MODE]);
  assert.equal(player.getInventory().contains(Goblin.ITEM), true);
});

test("Remove-decorations in building mode clears the look and leaves the kit (rsprox 260)", (t) => {
  const { player, sent, house } = ownerInParlour(t, { CURTAINS: "CURTAINS" }, true);
  player.getInventory().add(new core.Item(Goblin.ITEM, 1), true);
  useItem(player, drawn(house, PLAIN_CURTAINS()), Goblin.ITEM);
  sent.length = 0;
  const decorated = drawn(house, XMAS_CURTAINS());
  clickOption(player, decorated, "Remove-decorations");
  const pending = MultiChatboxPrompt.getPending(player);
  assert.equal(pending?.title, Goblin.REMOVE_PROMPT);
  assert.deepEqual(pending.options, ["Yes - remove it.", "No - leave it."]);
  choose(player, "Yes - remove it.");
  assert.equal(player.getInventory().getAmount(Goblin.ITEM), 1);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === PLAIN_CURTAINS()));
  assert.deepEqual(sent.map((row) => row.message), [Goblin.REMOVE("Christmas curtains")]);
});

test("limestone fireplace decorates and removes like the capture (rsprox 261)", (t) => {
  const { player, sent, house } = ownerInParlour(t, { FIREPLACE: "STONE_FIREPLACE" }, true);
  player.getInventory().add(new core.Item(Goblin.ITEM, 1), true);
  useItem(player, drawn(house, PLAIN_STONE()), Goblin.ITEM);
  assert.deepEqual(sent.map((row) => row.message), [Goblin.DECORATE("Limestone fireplace")]);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === XMAS_STONE()));
  sent.length = 0;
  clickOption(player, drawn(house, XMAS_STONE()), "Remove-decorations");
  choose(player, "Yes - remove it.");
  assert.deepEqual(sent.map((row) => row.message), [Goblin.REMOVE("Decorated limestone fireplace")]);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === PLAIN_STONE()));
});

test("marble fireplace follows the limestone pattern (user)", (t) => {
  const { player, sent, house } = ownerInParlour(t, { FIREPLACE: "MARBLE_FIREPLACE" });
  player.getInventory().add(new core.Item(Goblin.ITEM, 1), true);
  useItem(player, drawn(house, PLAIN_MARBLE()), Goblin.ITEM);
  assert.deepEqual(sent.map((row) => row.message), [Goblin.DECORATE("Marble fireplace")]);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === XMAS_MARBLE()));
});

test("clay fireplace refuses goblin decorations (Wiki / rsprox 261)", (t) => {
  const { player, sent, house } = ownerInParlour(t, { FIREPLACE: "CLAY_FIREPLACE" });
  player.getInventory().add(new core.Item(Goblin.ITEM, 1), true);
  const event = useItem(player, drawn(house, PLAIN_CLAY()), Goblin.ITEM);
  assert.equal(event.handled, true);
  assert.equal(player.getInventory().contains(Goblin.ITEM), true);
  assert.deepEqual(sent.map((row) => row.message), [Goblin.CLAY_REFUSAL]);
  assert.ok(house.furnitureObjects.some((object) => object.getId() === PLAIN_CLAY()));
});
