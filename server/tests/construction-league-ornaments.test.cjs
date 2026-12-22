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
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

let core, House, Instance, Ornaments, Ids, Data, Goblin;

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
  Data = require("../plugins/skills/construction/Data.Construction");
  Goblin = require("../plugins/skills/construction/GoblinDecorations.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
function ownerWith(t, roomKey, furniture, buildingMode, extraRooms = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`ornaments${nextIndex++}`);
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
  for (const [key, room] of Object.entries(extraRooms)) {
    const [x, y] = key.split(",").map(Number);
    save.rooms[1][x][y] = room;
  }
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

function drawnIds(house, id) {
  return house.furnitureObjects.filter((object) => object.getId() === id).length;
}

function hotspotTarget(house, position, roomKey, hotspotKey) {
  const tiles = house.hotspotTiles(position).filter((object) => Data.hotspotIn(roomKey, object.id)?.key === hotspotKey);
  assert.equal(tiles.length, 1);
  const tile = tiles[0];
  const target = house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
  assert.ok(target);
  return target;
}

test("the pool scroll decorates every ornate rejuvenation pool, and Revert clears them all", (t) => {
  const plain = 29241;
  const look = Ids.loc("league_4_poh_pool_rejuvenation");
  const scroll = Ids.obj(Ornaments.KITS.ORNATE_REJUVENATION_POOL.scroll);
  const varbit = core.CacheDefinitions.getVarbitId("poh_decor_leagues_4_pool");
  const { player, sent, house } = ownerWith(t, "SUPERIOR_GARDEN", { POOL_SPACE: "ORNATE_REJUVENATION_POOL" }, true, {
    "5,6": { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: { POOL_SPACE: "ORNATE_REJUVENATION_POOL" } },
  });
  player.getInventory().adds(scroll, 1);
  const used = { player, itemId: scroll, ...at(house, plain) };
  PM.emitItemOnObject(used);
  settle();
  assert.equal(used.handled, true);
  assert.equal(player.getInventory().contains(scroll), false);
  assert.equal(drawnIds(house, look), 2);
  assert.equal(drawnIds(house, plain), 0);
  assert.equal(house.save.leagueDecorations.pool, true);
  assert.equal(player.getPacketSender().getVarbit(varbit), 1);
  click(player, house, look, "Revert");
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1,
  }), true);
  settle();
  assert.equal(player.getInventory().getAmount(scroll), 1);
  assert.equal(drawnIds(house, plain), 2);
  assert.equal(drawnIds(house, look), 0);
  assert.equal(house.save.leagueDecorations, undefined);
  assert.equal(player.getPacketSender().getVarbit(varbit), 0);
  assert.match(sent.at(-1), /^You carefully remove the decorations from the /);
});

test("an ornate pool built while the house has the fiery theme takes that look", (t) => {
  const plain = 29241;
  const look = Ids.loc("league_4_poh_pool_rejuvenation");
  const scroll = Ids.obj(Ornaments.KITS.ORNATE_REJUVENATION_POOL.scroll);
  const { player, house } = ownerWith(t, "SUPERIOR_GARDEN", { POOL_SPACE: "ORNATE_REJUVENATION_POOL" }, true);
  player.getInventory().adds(scroll, 1);
  PM.emitItemOnObject({ player, itemId: scroll, ...at(house, plain) });
  settle();
  const position = { plane: 1, x: 5, y: 6 };
  house.save.rooms[1][5][6] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: {} };
  player.setAttribute("construction:creative", true);
  House.completeFurniture(player, house, hotspotTarget(house, position, "SUPERIOR_GARDEN", "POOL_SPACE"), Data.BUILDABLE_BY_KEY.get("ORNATE_REJUVENATION_POOL"), new Map());
  settle();
  assert.equal(drawnIds(house, look), 2);
  assert.equal(drawnIds(house, plain), 0);
});

test("a saved fiery pool adopts the house flag and stamps the other ornate pools", (t) => {
  const plain = 29241;
  const look = Ids.loc("league_4_poh_pool_rejuvenation");
  const { house } = ownerWith(t, "SUPERIOR_GARDEN", { POOL_SPACE: "ORNATE_REJUVENATION_POOL" }, true, {
    "5,6": { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: { POOL_SPACE: "ORNATE_REJUVENATION_POOL" } },
  });
  const [first] = house.furnitureEntries().map((row) => row.furniture).filter((furniture) => furniture.buildableKey === "ORNATE_REJUVENATION_POOL");
  first.ornament = true;
  first.displayObjectId = look;
  delete house.save.leagueDecorations;
  house.redrawFurniture();
  assert.equal(house.save.leagueDecorations.pool, true);
  assert.equal(drawnIds(house, look), 2);
  assert.equal(drawnIds(house, plain), 0);
});

test("adopting a save with two fiery pools gives back the extra pool scroll", (t) => {
  const look = Ids.loc("league_4_poh_pool_rejuvenation");
  const scroll = Ids.obj(Ornaments.KITS.ORNATE_REJUVENATION_POOL.scroll);
  const { player, house } = ownerWith(t, "SUPERIOR_GARDEN", { POOL_SPACE: "ORNATE_REJUVENATION_POOL" }, true, {
    "5,6": { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: { POOL_SPACE: "ORNATE_REJUVENATION_POOL" } },
  });
  for (const furniture of house.furnitureEntries().map((row) => row.furniture).filter((piece) => piece.buildableKey === "ORNATE_REJUVENATION_POOL")) {
    furniture.ornament = true;
    furniture.displayObjectId = look;
  }
  delete house.save.leagueDecorations;
  house.redrawFurniture();
  assert.equal(house.save.leagueDecorations.pool, true);
  assert.equal(player.getInventory().getAmount(scroll), 1);
  house.redrawFurniture();
  assert.equal(player.getInventory().getAmount(scroll), 1, "the extra scroll is given back once");
});

test("removing a garden returns the pool scroll only when no ornate pool is left", (t) => {
  const plain = 29241;
  const scroll = Ids.obj(Ornaments.KITS.ORNATE_REJUVENATION_POOL.scroll);
  const { player, house } = ownerWith(t, "SUPERIOR_GARDEN", { POOL_SPACE: "ORNATE_REJUVENATION_POOL" }, true, {
    "5,6": { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: { POOL_SPACE: "ORNATE_REJUVENATION_POOL" } },
  });
  player.getInventory().adds(scroll, 1);
  PM.emitItemOnObject({ player, itemId: scroll, ...at(house, plain) });
  settle();
  House.removeRoomPrompt(player, house, { plane: 1, x: 5, y: 6 });
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1,
  }), true);
  settle();
  assert.equal(player.getInventory().contains(scroll), false);
  assert.equal(house.save.leagueDecorations.pool, true);
  House.removeRoomPrompt(player, house, { plane: 1, x: 4, y: 6 });
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1,
  }), true);
  settle();
  assert.equal(player.getInventory().getAmount(scroll), 1);
  assert.equal(house.save.leagueDecorations, undefined);
});

test("reverting the fiery pool restores goblin pool decorations when that kit is on", (t) => {
  const plain = 29241;
  const look = Ids.loc("league_4_poh_pool_rejuvenation");
  const frozen = Goblin.POOL_BY_BUILDABLE.ORNATE_REJUVENATION_POOL;
  const scroll = Ids.obj(Ornaments.KITS.ORNATE_REJUVENATION_POOL.scroll);
  const { player, house } = ownerWith(t, "SUPERIOR_GARDEN", { POOL_SPACE: "ORNATE_REJUVENATION_POOL" }, true);
  player.getInventory().add(new core.Item(Goblin.ITEM, 1), true);
  PM.emitItemOnObject({ player, itemId: Goblin.ITEM, ...at(house, plain) });
  settle();
  at(house, frozen);
  player.getInventory().adds(scroll, 1);
  PM.emitItemOnObject({ player, itemId: scroll, ...at(house, frozen) });
  settle();
  at(house, look);
  click(player, house, look, "Revert");
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1,
  }), true);
  settle();
  at(house, frozen);
  assert.equal(house.save.goblinDecorations.pool, true);
});

test("the spirit tree scroll stays one tree per scroll", (t) => {
  const plain = Ids.loc("poh_spirit_tree");
  const look = Ids.loc("league_5_poh_spirit_tree");
  const scroll = Ids.obj(Ornaments.KITS.SPIRIT_TREE.scroll);
  const { player, house } = ownerWith(t, "SUPERIOR_GARDEN", { TELEPORT_SPACE: "SPIRIT_TREE" }, true, {
    "5,6": { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: { TELEPORT_SPACE: "SPIRIT_TREE" } },
  });
  player.getInventory().adds(scroll, 1);
  PM.emitItemOnObject({ player, itemId: scroll, ...at(house, plain) });
  settle();
  assert.equal(drawnIds(house, look), 1);
  assert.equal(drawnIds(house, plain), 1);
});

function choose(player, label) {
  const pending = MultiChatboxPrompt.getPending(player);
  assert.ok(pending, `a menu is open to pick ${label}`);
  const slot = pending.options.indexOf(label) + 1;
  assert.ok(slot > 0, `${label} is in ${pending.options}`);
  assert.equal(MultiChatboxPrompt.handleInterfaceActionClick({
    player, buttonId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot,
  }), true);
}

function tile(player) {
  const at = player.getLocation();
  return [at.getX(), at.getY(), at.getZ()];
}

function scryEntrance(player, house, poolId) {
  house.buildingMode = false;
  const pool = house.furnitureObjects.find((object) => object.getId() === poolId);
  assert.ok(pool, `scrying pool ${poolId} is drawn`);
  player.moveTo(pool.getLocation());
  player.setNeedsPlacement(false);
  const stood = tile(player);
  click(player, house, poolId, "Scry");
  choose(player, "Entrance portal");
  player.getDialogueManager().advance();
  settle();
  return stood;
}

test("a plain scrying pool returns the player to the pool", (t) => {
  const plain = Ids.loc("poh_scrying_pool");
  const { player, house } = ownerWith(t, "PORTAL_CHAMBER", { TELEPORT_FOCUS: "SCRYING_POOL" }, true);
  const stood = scryEntrance(player, house, plain);
  assert.deepEqual(tile(player), stood);
  assert.notDeepEqual(tile(player), (() => {
    const entry = house.getEntryLocation();
    return [entry.getX(), entry.getY(), entry.getZ()];
  })());
});

test("a Raging Echoes scrying pool returns the player to the house entrance portal", (t) => {
  const plain = Ids.loc("poh_scrying_pool");
  const look = Ids.loc("poh_league05_scrying_pool");
  const scroll = Ids.obj(Ornaments.KITS.SCRYING_POOL.scroll);
  const { player, house } = ownerWith(t, "PORTAL_CHAMBER", { TELEPORT_FOCUS: "SCRYING_POOL" }, true);
  player.getInventory().adds(scroll, 1);
  PM.emitItemOnObject({ player, itemId: scroll, ...at(house, plain) });
  settle();
  scryEntrance(player, house, look);
  const entry = house.getEntryLocation();
  assert.deepEqual(tile(player), [entry.getX(), entry.getY(), entry.getZ()]);
});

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

function persistedHouse(player) {
  return PlayerSave.fromPlayer(player).attributes["construction:house"];
}

function relog(player) {
  const saved = persistedHouse(player);
  House.releaseHouse(player, true);
  player.setAttribute("construction:house", saved);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, true), true);
  return House.houseFor(player);
}

test("a Raging Echoes portal keeps its decorations after a logout", (t) => {
  const plain = Ids.loc("poh_portal_marble_empty");
  const look = Ids.loc("poh_portal_league_5_empty");
  const directedLook = Ids.loc("poh_portal_league_5_varrock");
  const scroll = Ids.obj(Ornaments.KITS.MARBLE_PORTAL_FRAME.scroll);
  const { player, house } = ownerWith(t, "PORTAL_CHAMBER", { PORTAL_1: "MARBLE_PORTAL_FRAME" }, true);
  player.getInventory().adds(scroll, 1);
  PM.emitItemOnObject({ player, itemId: scroll, ...at(house, plain) });
  settle();
  at(house, look);
  const saved = persistedHouse(player);
  const portal = Object.values(saved.rooms[1][4][6].furnitureByLocation).find((entry) => entry.buildableKey === "MARBLE_PORTAL_FRAME");
  assert.equal(portal.ornament, true);
  assert.equal(portal.displayObjectId, look);
  assert.equal("ornamentPlain" in portal, false);
  let loaded = relog(player);
  at(loaded, look);
  const [{ furniture }] = loaded.furnitureEntries().filter((row) => row.furniture.buildableKey === "MARBLE_PORTAL_FRAME");
  furniture.destinations = ["varrock teleport"];
  furniture.displayObjectId = Ids.loc("poh_portal_marble_varrock");
  Ornaments.applySaved(loaded);
  loaded.redrawFurniture();
  at(loaded, directedLook);
  loaded = relog(player);
  at(loaded, directedLook);
});
