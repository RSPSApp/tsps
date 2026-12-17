// Run after `yarn build`: node --test tests/construction-spirit-tree-rotate.test.cjs
//
// A spade turns a player-owned house spirit tree (rsprox.net 2884, rev 230, 17 Apr 2025).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { OptionDialogue } = require("../dist/game/model/dialogues/entries/impl/OptionDialogue");
const { NpcDialogue } = require("../dist/game/model/dialogues/entries/impl/NpcDialogue");
const { PlayerDialogue } = require("../dist/game/model/dialogues/entries/impl/PlayerDialogue");

const BUILDING_MODE = "You must be in building mode to try rotating the tree.";
const PROMPT = "Which direction would you like to rotate the tree?";
const DIRECTIONS = ["Clockwise.", "Anti-clockwise.", "180 degrees."];
const DONE = "All done. See, that wasn't so bad.";

let core, House, Instance, Data;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core.RegionManager.init();
  PM.emitServerStartup({});
  House = require("../plugins/skills/construction/House.Construction");
  Instance = require("../plugins/skills/construction/Instance.Construction");
  Data = require("../plugins/skills/construction/Data.Construction");
});
after(() => PM.emitServerShutdown({}));

let nextIndex = 1;
function owner(t, buildingMode) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.getSession().setPlayer?.(player);
  player.setUsername(`treeturn${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => { messages.push(text); });
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const save = Instance.createDefaultHouseSave();
  save.rooms[1][4][6] = { roomKey: "SUPERIOR_GARDEN", rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, buildingMode), true);
  return { player, messages, house: House.houseFor(player) };
}

function plant(house, key) {
  const position = { plane: 1, x: 4, y: 6 };
  const tiles = house.hotspotTiles(position).filter(object => Data.hotspotIn("SUPERIOR_GARDEN", object.id)?.key === "TELEPORT_SPACE");
  assert.equal(tiles.length, 1);
  const tile = tiles[0];
  const target = house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id);
  assert.ok(target);
  house.setFurniture(target, Data.BUILDABLE_BY_KEY.get(key));
  house.redrawFurniture();
  const id = Data.BUILDABLE_BY_KEY.get(key).objectIds[0];
  const object = house.furnitureObjects.find(drawn => drawn.getId() === id);
  assert.ok(object, `${key} is drawn`);
  return object;
}

function useSpade(player, object) {
  const at = object.getLocation();
  const event = {
    player, object, objectId: object.getId(), itemId: core.ItemIdentifiers.SPADE,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false,
  };
  PM.emitItemOnObject(event);
  return event;
}

function clickContinue(player) {
  const current = player.getDialogueManager().getCurrent();
  const group = current instanceof PlayerDialogue ? 217 : current instanceof NpcDialogue ? 231 : null;
  assert.ok(group, `expected a chat line, got ${current?.constructor?.name}`);
  assert.equal(player.getDialogueManager().handleResume((group << 16) | 5, 0), true);
}

function clickUntil(player, text) {
  for (let i = 0; i < 16; i++) {
    const current = player.getDialogueManager().getCurrent();
    if (current?.getText?.() === text) return current;
    clickContinue(player);
  }
  assert.fail(`never reached ${JSON.stringify(text)}; stuck on ${JSON.stringify(player.getDialogueManager().getCurrent()?.getText?.())}`);
}

function choose(player, option) {
  const dialogue = player.getDialogueManager().getCurrent();
  assert.ok(dialogue instanceof OptionDialogue);
  assert.equal(dialogue.getTitle(), PROMPT);
  assert.deepEqual(dialogue.getOptions(), DIRECTIONS);
  assert.equal(player.getDialogueManager().handleResume(OptionDialogue.OPTIONS_WIDGET_ID, option), true);
}

test("a spade outside building mode tells the player to turn building mode on", (t) => {
  const { player, messages, house } = owner(t, false);
  const tree = plant(house, "SPIRIT_TREE");
  const face = tree.getFace();
  const event = useSpade(player, tree);
  assert.equal(event.handled, true);
  assert.deepEqual(messages, [BUILDING_MODE]);
  assert.equal(player.getDialogueManager().getCurrent(), undefined);
  assert.equal(house.furnitureObjects.find(object => object.getId() === tree.getId()).getFace(), face);
});

test("the first spade turn plays the long dialogue, turns the tree, and leaves Remove working", (t) => {
  const { player, house } = owner(t, true);
  const uprooted = core.CacheDefinitions.getVarbitId("poh_spirit_tree_uprooted");
  assert.equal(player.getPacketSender().getVarbit(uprooted), 0);
  const tree = plant(house, "SPIRIT_TREE");
  const at = tree.getLocation();
  const spot = { x: at.getX(), y: at.getY(), z: at.getZ() };
  const furniture = house.getFurnitureAt(spot, tree.getId(), tree.getType());
  const hotspotFace = furniture.face;
  const origin = { x: at.getX(), y: at.getY() };
  assert.equal(useSpade(player, tree).handled, true);
  assert.equal(player.getAnimation()?.getId(), undefined);
  choose(player, 1);
  assert.equal(player.getDialogueManager().getCurrent().getText(), "What are you doing?");
  assert.equal(player.getAnimation().getId(), core.CacheDefinitions.getSeqId("human_dig"));
  clickUntil(player, DONE);
  assert.equal(furniture.turn, 1);
  assert.equal(house.save.spiritTreeUprooted, true);
  assert.equal(furniture.face, hotspotFace);
  const turned = house.furnitureObjects.find(object => object.getId() === tree.getId());
  assert.equal(turned.getFace(), (hotspotFace + 1) & 3);
  assert.deepEqual({ x: turned.getLocation().getX(), y: turned.getLocation().getY() }, origin);
  assert.equal(player.getPacketSender().getVarbit(uprooted), 1);
  assert.equal(house.getFurnitureAt(spot, turned.getId(), turned.getType()), furniture);
  assert.equal(house.canRemoveFurniture(spot, turned.getId(), turned.getType()), null);

  player.getPacketSender().sendVarbit(uprooted, 0);
  House.releaseHouse(player, true);
  assert.equal(House.enterHouse(player, true), true);
  assert.equal(player.getPacketSender().getVarbit(uprooted), 1);
  const reloaded = House.houseFor(player);
  const again = reloaded.furnitureObjects.find(object => object.getId() === tree.getId());
  const kept = reloaded.getFurnitureAt(spot, again.getId(), again.getType());
  assert.equal(kept.turn, 1);
  assert.equal(kept.face, hotspotFace);
  assert.equal(again.getFace(), (hotspotFace + 1) & 3);
  assert.equal(reloaded.canRemoveFurniture(spot, again.getId(), again.getType()), null);
  assert.equal(useSpade(player, again).handled, true);
  choose(player, 1);
  assert.equal(player.getDialogueManager().getCurrent().getText(), "Oh please no... Not again...");
});

test("a later turn uses the short dialogue, and anti-clockwise and 180 degrees add up", (t) => {
  const { player, house } = owner(t, true);
  house.save.spiritTreeUprooted = true;
  const tree = plant(house, "SPIRIT_TREE_AND_FAIRY_RING");
  const furniture = house.getFurnitureAt(
    { x: tree.getLocation().getX(), y: tree.getLocation().getY(), z: tree.getLocation().getZ() },
    tree.getId(), tree.getType());
  const face = furniture.face;
  assert.equal(useSpade(player, tree).handled, true);
  choose(player, 2);
  assert.equal(player.getDialogueManager().getCurrent().getText(), "Oh please no... Not again...");
  clickUntil(player, DONE);
  assert.equal(furniture.turn, 3);
  assert.equal(house.furnitureObjects.find(object => object.getId() === tree.getId()).getFace(), (face + 3) & 3);

  assert.equal(useSpade(player, house.furnitureObjects.find(object => object.getId() === tree.getId())).handled, true);
  choose(player, 3);
  clickUntil(player, DONE);
  assert.equal(furniture.turn, 1);
  assert.equal(house.furnitureObjects.find(object => object.getId() === tree.getId()).getFace(), (face + 1) & 3);
});

test("a spade on the fairy ring is not a rotation, and a decorated tree still turns", (t) => {
  const { player, messages, house } = owner(t, true);
  const ring = plant(house, "FAIRY_RING");
  const ignored = useSpade(player, ring);
  assert.equal(ignored.handled, false);
  assert.deepEqual(messages, []);
  assert.equal(player.getDialogueManager().getCurrent(), undefined);

  house.removeFurniture(ring.getLocation(), ring.getId(), ring.getType());
  house.redrawFurniture();
  const tree = plant(house, "SPIRIT_TREE");
  const furniture = house.getFurnitureAt(
    { x: tree.getLocation().getX(), y: tree.getLocation().getY(), z: tree.getLocation().getZ() },
    tree.getId(), tree.getType());
  furniture.displayObjectId = core.CacheDefinitions.getLocId("xmas20_poh_spirit_tree");
  house.redrawFurniture();
  const decorated = house.furnitureObjects.find(object => object.getId() === furniture.displayObjectId);
  assert.equal(decorated.getDefinition().getName(), "Christmas-Spirit Tree");
  assert.equal(useSpade(player, decorated).handled, true);
  assert.ok(player.getDialogueManager().getCurrent() instanceof OptionDialogue);
});
