// Run after `yarn build`: node --test tests/construction-league-ornaments.test.cjs
//
// The league reward scrolls on POH furniture (Wiki, each scroll's page).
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

let core, House, Instance, Ornaments, Ids;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Ornaments = require("../plugins/skills/construction/Ornaments.Construction");
  Ids = require("../plugins/skills/construction/Ids.Construction");
});
after(() => PM.emitServerShutdown({}));

function ownerWith(t, roomKey, furniture, buildingMode) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername("ornaments");
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const sent = [];
  t.mock.method(player, "sendMessage", (text) => { sent.push(text); });
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey, rotation: 0, furniture };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  return { player, sent, house: House.houseFor(player) };
}

function settle() {
  for (let i = 0; i < 12; i++) core.TaskManager.process();
}

function at(house, id) {
  const object = house.furnitureObjects.find((found) => found.getId() === id);
  assert.ok(object, `furniture ${id} is drawn`);
  const { x, y, z } = { x: object.getLocation().getX(), y: object.getLocation().getY(), z: object.getLocation().getZ() };
  return { object, objectId: id, location: { x, y, z }, handled: false };
}

function click(player, house, id, option) {
  const event = { player, ...at(house, id) };
  event.clickType = event.object.getDefinition().getInteractions().indexOf(option) + 1;
  assert.ok(event.clickType > 0, `${id} offers ${option}`);
  PM.emitObjectInteraction(event);
  settle();
}

test("a decorated marble portal without a destination saves and loads with its look", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const scroll = Ids.obj(Ornaments.KITS.MARBLE_PORTAL_FRAME.scroll);
  const { player, house } = ownerWith(t, "PORTAL_CHAMBER", { PORTAL_1: "MARBLE_PORTAL_FRAME" }, true);
  player.getInventory().adds(scroll, 1);
  PM.emitItemOnObject({ player, itemId: scroll, ...at(house, Ids.loc("poh_portal_marble_empty")) });
  settle();
  const saved = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(player).attributes["construction:house"]));
  House.releaseHouse(player, true);
  player.setAttribute("construction:house", saved);
  assert.equal(House.enterHouse(player, true), true);
  const loaded = House.houseFor(player);
  at(loaded, Ids.loc("poh_portal_league_5_empty"));
  const { furniture } = loaded.furnitureEntries().find((row) => row.furniture.buildableKey === "MARBLE_PORTAL_FRAME");
  assert.equal(furniture.ornament, true);
  assert.equal("ornamentPlain" in furniture, false);
});

for (const [key, room, hotspot, plainName, lookName, option] of [
  ["ORNATE_REJUVENATION_POOL", "SUPERIOR_GARDEN", "POOL_SPACE", "poh_pool_regeneration", "league_4_poh_pool_rejuvenation", "Revert"],
  ["SPIRIT_TREE", "SUPERIOR_GARDEN", "TELEPORT_SPACE", "poh_spirit_tree", "league_5_poh_spirit_tree", "Remove"],
  ["SCRYING_POOL", "PORTAL_CHAMBER", "TELEPORT_FOCUS", "poh_scrying_pool", "poh_league05_scrying_pool", "Remove"],
  ["CRYSTALLINE_PORTAL_NEXUS", "PORTAL_NEXUS", "PORTAL_NEXUS", "poh_nexus_portal_3", "poh_nexus_portal_league_5", "Remove"],
  ["MARBLE_PORTAL_FRAME", "PORTAL_CHAMBER", "PORTAL_1", "poh_portal_marble_empty", "poh_portal_league_5_empty", "Remove"],
]) {
  test(`${key}: the scroll decorates it, and ${option} gives the scroll back`, (t) => {
    const plain = key === "ORNATE_REJUVENATION_POOL" ? 29241 : Ids.loc(plainName);
    const scroll = Ids.obj(Ornaments.KITS[key].scroll);
    const { player, sent, house } = ownerWith(t, room, { [hotspot]: key }, true);
    player.getInventory().adds(scroll, 1);
    const used = { player, itemId: scroll, ...at(house, plain) };
    PM.emitItemOnObject(used);
    settle();
    assert.equal(used.handled, true);
    assert.equal(player.getInventory().contains(scroll), false);
    const look = Ids.loc(lookName);
    at(house, look);
    click(player, house, look, option);
    assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
      player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1,
    }), true);
    settle();
    assert.equal(player.getInventory().contains(scroll), true);
    at(house, plain);
    assert.match(sent.at(-1), /^You carefully remove the decorations from the /);
  });
}

test("a directed marble portal takes its destination's look, and reverts to it", (t) => {
  const { player, house } = ownerWith(t, "PORTAL_CHAMBER", { PORTAL_1: "MARBLE_PORTAL_FRAME" }, true);
  const [{ furniture }] = house.furnitureEntries().filter((row) => row.furniture.buildableKey === "MARBLE_PORTAL_FRAME");
  furniture.destinations = ["varrock teleport"];
  furniture.displayObjectId = Ids.loc("poh_portal_marble_varrock");
  furniture.ornament = true;
  Ornaments.applySaved(house);
  assert.equal(furniture.displayObjectId, Ids.loc("poh_portal_league_5_varrock"));
  furniture.displayObjectId = Ids.loc("poh_portal_marble_lumbridge"); // directed again
  Ornaments.applySaved(house);
  assert.equal(furniture.displayObjectId, Ids.loc("poh_portal_league_5_lumbridge"));
  assert.equal(furniture.ornamentPlain, Ids.loc("poh_portal_marble_lumbridge"));
});
