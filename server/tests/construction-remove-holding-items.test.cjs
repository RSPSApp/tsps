// Run after `yarn build`: node --test tests/construction-remove-holding-items.test.cjs
//
// Building mode refuses to remove a room whose cape hanger shows a cape, and a tip jar (or the only
// tip jar's room) with money in it. The clicks go in as decoded client messages with every plugin loaded.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

// rsprox.net 254 and 2803 (rev 229).
const TIP_JAR_HAS_MONEY = "You can't remove the tip jar while there's money in it.";
const STORAGE_IN_ROOM = "Empty the storage in this room before removing it.";
const SETTINGS_SIDE = 116, HOUSE_OPTIONS = 370, VIEWER = 422;
const EAST = { plane: 1, x: 5, y: 5 };
const WEST = { plane: 1, x: 3, y: 5 };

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
/** An owner in building mode; `rooms` go beside the starting garden and parlour. */
function owner(t, rooms) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`fullroom${nextIndex++}`);
  player.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setRegistered(true);
  const connection = new ClientConnection(channel);
  connection.player = player;
  const messages = [];
  t.mock.method(player, "sendMessage", (text) => { messages.push(text); });
  t.after(() => {
    try { House.releaseHouse(player, true); } finally {
      core.TaskManager.cancelTasks(player.getIndex());
      core.TaskManager.cancelTasks(player);
      core.World.getPlayers().remove(player);
    }
  });
  const save = Instance.createDefaultHouseSave();
  for (const [{ plane, x, y }, roomKey] of rooms) save.rooms[plane][x][y] = { roomKey, rotation: 0, furniture: {} };
  player.setAttribute("construction:house", save);
  player.moveTo(new core.Location(2954, 3224, 0));
  player.setNeedsPlacement(false);
  assert.equal(House.enterHouse(player, true), true);
  player.setNeedsPlacement(false);
  player.getPacketSender().sendInterfaceRemoval();
  assert.equal(player.busy(), false);
  return { player, connection, messages, house: House.houseFor(player) };
}

/** Builds `key` in the room at `position` and returns the loc drawn for it. */
function build(house, position, key) {
  const { roomKey } = house.getRoom(position);
  const tile = house.hotspotTiles(position).find(object => House.hotspotChoices(Data.hotspotIn(roomKey, object.id)?.key)
    ?.some(buildable => buildable.key === key));
  assert.ok(tile, `${roomKey} has a space for ${key}`);
  house.setFurniture(house.getFurnitureTarget({ x: tile.x, y: tile.y, z: tile.plane }, tile.id), Data.BUILDABLE_BY_KEY.get(key));
  house.redrawFurniture();
  return locAt(house, position, key);
}

function locAt(house, position, key) {
  return house.furnitureObjects.find(object => {
    const at = object.getLocation();
    const spot = { x: at.getX(), y: at.getY(), z: at.getZ() };
    const room = house.getRoomPositionAt(spot);
    return room?.plane === position.plane && room.x === position.x && room.y === position.y
      && house.getFurnitureAt(spot, object.getId(), object.getType())?.buildableKey === key;
  });
}

/** The packet, then a few server ticks in the server's order: tasks, then the player's packets, movement and walk-to. */
async function send(f, packet) {
  f.messages.length = 0;
  f.player.setNeedsPlacement(false);
  await f.connection.dispatch([packet]);
  for (let i = 0; i < 4; i++) {
    core.TaskManager.process();
    f.connection.processTurnPackets();
    const queue = f.player.getMovementQueue();
    queue.beginCycle();
    if (queue.hasPendingWork()) queue.process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.setNeedsPlacement(false);
  }
}

/** Clicks `option` on a drawn piece of furniture, the player beside it. */
async function clickLoc(f, object, option) {
  const at = object.getLocation();
  f.player.moveTo(new core.Location(at.getX(), at.getY() + 1, at.getZ()));
  const clickType = core.ObjectDefinition.forId(object.getId()).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `the loc offers ${option}`);
  await send(f, { type: "object_option", id: object.getId(), x: at.getX(), y: at.getY(), clickType });
}

/** Clicks Build on the door hotspot into the room at `target`, from the room beside it. */
async function clickDoorInto(f, target) {
  const entry = [...f.house.doorTargets.entries()].find(([, to]) => to.x === target.x && to.y === target.y && to.plane === target.plane);
  assert.ok(entry, "a door hotspot leads there");
  const [x, y, z] = entry[0].split(":").map(Number);
  const id = f.house.roomDoors.find(door => door.getLocation().getX() === x && door.getLocation().getY() === y)?.getId()
    ?? [...Data.ROOM_DOOR_HOTSPOT_IDS][0];
  f.player.moveTo(new core.Location(x, y, z));
  await send(f, { type: "object_option", id, x, y, clickType: 5 });
}

/** The house viewer's Delete on the room at `target`. */
async function deleteInViewer(f, target) {
  const press = (group, childId) => send(f, { type: "widget_action", widgetId: (group << 16) | childId, groupId: group, childId, buttonNum: 1 });
  await press(SETTINGS_SIDE, 31);
  await press(HOUSE_OPTIONS, 1);
  assert.equal(f.player.getInterfaceId(), VIEWER);
  // One component a room from the 6th on, by floor, then column, then row.
  const rooms = f.house.save.rooms.flatMap((plane, z) => plane.flatMap((column, x) => column.flatMap((room, y) => room ? [{ plane: z, x, y }] : [])));
  await press(VIEWER, 6 + rooms.findIndex(room => room.plane === target.plane && room.x === target.x && room.y === target.y));
  await press(VIEWER, 67);
}

const text = (f) => f.player.getDialogueManager().getCurrent()?.getText?.();

const question = (f) => core.MultiChatboxPrompt.getPending(f.player);

/** Answers a Yes/No question, after checking it. */
async function answer(f, title, option) {
  assert.equal(question(f)?.title, title, text(f) ?? f.messages.join(" | "));
  const childIndex = question(f).options.indexOf(option) + 1;
  await send(f, { type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex });
}

const noQuestion = (f) => assert.equal(question(f), null, "nothing is asked");

const REMOVE_GALLERY = "Remove the achievement gallery?";
const REMOVE_GARDEN = "Remove the garden?";
const REMOVE_IT = "Really remove it?";

test("the achievement gallery stays while a cape is on its hanger, and goes once the cape is taken", async (t) => {
  const f = owner(t, [[WEST, "ACHIEVEMENT_GALLERY"]]);
  const { player, house } = f;
  const cape = core.ItemIdentifiers.INFERNAL_CAPE;
  const hanger = build(house, WEST, "CAPE_HANGER");
  const at = hanger.getLocation();
  player.moveTo(new core.Location(at.getX(), at.getY() + 1, at.getZ()));
  player.getInventory().add(new core.Item(cape, 1), false);
  PM.emitItemOnObject({ player, object: hanger, objectId: hanger.getId(), itemId: cape,
    location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  assert.equal(player.getInventory().getAmount(cape), 0);
  const mounted = locAt(house, WEST, "CAPE_HANGER");

  await clickDoorInto(f, WEST);
  noQuestion(f);
  assert.deepEqual(f.messages, [STORAGE_IN_ROOM]);
  await deleteInViewer(f, WEST);
  noQuestion(f);
  assert.deepEqual(f.messages, [STORAGE_IN_ROOM]);
  assert.equal(house.getRoom(WEST)?.roomKey, "ACHIEVEMENT_GALLERY");

  player.getPacketSender().sendInterfaceRemoval();
  await clickLoc(f, mounted, "Take");
  assert.equal(player.getInventory().getAmount(cape), 1);
  await clickDoorInto(f, WEST);
  await answer(f, REMOVE_GALLERY, "Yes");
  assert.equal(house.getRoom(WEST), null);
  assert.equal(player.getInventory().getAmount(cape), 1);
});

test("a cape mounted while the question is open keeps the gallery", async (t) => {
  const f = owner(t, [[WEST, "ACHIEVEMENT_GALLERY"]]);
  build(f.house, WEST, "CAPE_HANGER");
  await clickDoorInto(f, WEST);
  const furniture = Object.values(f.house.getRoom(WEST).furnitureByLocation).find(entry => entry.buildableKey === "CAPE_HANGER");
  furniture.mountedCape = { cape: core.ItemIdentifiers.INFERNAL_CAPE };
  await answer(f, REMOVE_GALLERY, "Yes");
  assert.deepEqual(f.messages, [STORAGE_IN_ROOM]);
  assert.equal(f.house.getRoom(WEST)?.roomKey, "ACHIEVEMENT_GALLERY");
});

for (const [name, tips] of [["coins", { coins: 2500, platinum: 0 }], ["platinum tokens", { coins: 0, platinum: 50 }]]) {
  test(`the only tip jar and its room stay while it holds ${name}`, async (t) => {
    const f = owner(t, [[EAST, "GARDEN"]]);
    const { player, house } = f;
    const jar = build(house, EAST, "TIP_JAR");
    house.save.tipJar = { ...tips, muted: false, bankOnLogout: false };

    // Recorded: the jar asks first and refuses after the Yes; the room refuses at once.
    await clickLoc(f, jar, "Remove");
    await answer(f, REMOVE_IT, "Yes");
    assert.equal(text(f), TIP_JAR_HAS_MONEY);
    assert.ok(locAt(house, EAST, "TIP_JAR"));
    await clickDoorInto(f, EAST);
    noQuestion(f);
    assert.equal(text(f), TIP_JAR_HAS_MONEY);
    await deleteInViewer(f, EAST);
    noQuestion(f);
    assert.equal(text(f), TIP_JAR_HAS_MONEY);
    assert.equal(house.getRoom(EAST)?.roomKey, "GARDEN");
    assert.deepEqual([house.save.tipJar.coins, house.save.tipJar.platinum], [tips.coins, tips.platinum]);

    Object.assign(house.save.tipJar, { coins: 0, platinum: 0 });
    player.getPacketSender().sendInterfaceRemoval();
    await clickLoc(f, locAt(house, EAST, "TIP_JAR"), "Remove");
    await answer(f, REMOVE_IT, "Yes");
    assert.equal(locAt(house, EAST, "TIP_JAR"), undefined, "an empty jar comes out");
    build(house, EAST, "TIP_JAR");
    await clickDoorInto(f, EAST);
    await answer(f, REMOVE_GARDEN, "Yes");
    assert.equal(house.getRoom(EAST), null, "the room goes with an empty jar in it");
  });
}

test("with a second tip jar in the house, a jar with money still stays but one jar's room may go", async (t) => {
  const f = owner(t, [[EAST, "GARDEN"], [WEST, "GARDEN"]]);
  const { house } = f;
  const jar = build(house, EAST, "TIP_JAR");
  build(house, WEST, "TIP_JAR");
  house.save.tipJar = { coins: 2500, platinum: 0, muted: false, bankOnLogout: false };

  await clickLoc(f, jar, "Remove");
  await answer(f, REMOVE_IT, "Yes");
  assert.equal(text(f), TIP_JAR_HAS_MONEY);
  await clickDoorInto(f, EAST);
  await answer(f, REMOVE_GARDEN, "Yes");
  assert.equal(house.getRoom(EAST), null);
  assert.equal(house.save.tipJar.coins, 2500, "the other jar still shows the money");

  await clickDoorInto(f, WEST);
  noQuestion(f);
  assert.equal(text(f), TIP_JAR_HAS_MONEY);
  assert.equal(house.getRoom(WEST)?.roomKey, "GARDEN");
});
