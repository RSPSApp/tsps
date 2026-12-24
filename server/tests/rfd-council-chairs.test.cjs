// From server/: node --test tests/rfd-council-chairs.test.cjs (after yarn build).
// Recipe for Disaster (#8304): the empty chairs freed guests leave in the frozen dining room, in a real, headless world
// against the rescue recordings (rev 243.1). Live's room is 24 tiles south of ours; the tiles below are ours.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const path = require("node:path");
const { scenario } = require("./helpers/scenario.cjs");
const { PluginManager } = require(path.resolve(__dirname, "../dist/plugins/PluginManager"));

const EMPTY_CHAIR = 12318, EMPTY_CHAIR_OGRE = 12319, GENERALS_CHAIR = 12335;
const BENTNOZE = 12332, WARTFACE = 12334;
const FLAGS = "recipe-for-disaster:rescues";
const ROOM = { minX: 1860, maxX: 1867, minY: 5340, maxY: 5355 };
/** The chair by the Culinaromancer, which stands in the cache's frozen room before anyone is freed. */
const ROOM_CHAIR = "12318 1862,5343 r3";
/** Rescue flag, the guest's locs, and the loc_add of their chair in the recordings (id, tile, rotation). */
const GUESTS = [
  ["the Mountain Dwarf", 1, [12330], "12318 1862,5345 r3"],
  ["the generals", 2, [BENTNOZE, WARTFACE, GENERALS_CHAIR], "12318 1862,5350 r3"],
  ["Pirate Pete", 4, [12337], "12318 1862,5347 r3"],
  ["the Lumbridge Guide", 8, [12339], "12318 1865,5349 r1"],
  ["Evil Dave", 16, [12341], "12318 1865,5347 r1"],
  ["Skrach Uglogwee", 32, [12343], "12319 1863,5352 r0"],
  ["Sir Amik Varze", 64, [12345], "12318 1865,5345 r1"],
  ["King Awowogei", 128, [12347], "12318 1865,5343 r1"],
];

/** The locs of the room as this player's client has them: the map's, then every loc_add and loc_del it was sent. */
function watchRoom(t, s) {
  const { Location, MapObjects } = s.core;
  const shown = new Map();
  const key = (object) => `${object.getLocation().getX()},${object.getLocation().getY()}/${object.getType()}`;
  for (let x = ROOM.minX; x <= ROOM.maxX; x++) for (let y = ROOM.minY; y <= ROOM.maxY; y++) {
    for (const object of MapObjects.getObjectsAt(new Location(x, y, 0), null)) shown.set(key(object), object);
  }
  // Loc packets go to players on a connection whose scene holds the tile; the headless player has neither.
  t.mock.method(s.player, "isPlayerBot", () => false);
  t.mock.method(s.player.getSession(), "isTileInScene", () => true);
  const sender = s.player.getPacketSender();
  const { sendObject, sendObjectRemoval } = sender;
  sender.sendObject = function (object, ...rest) { shown.set(key(object), object); return sendObject.call(this, object, ...rest); };
  sender.sendObjectRemoval = function (object, ...rest) { shown.delete(key(object)); return sendObjectRemoval.call(this, object, ...rest); };
  t.after(() => Object.assign(sender, { sendObject, sendObjectRemoval }));
  return {
    ids: () => [...shown.values()].map((object) => object.getId()),
    chairs: () => [...shown.values()].filter((object) => [EMPTY_CHAIR, EMPTY_CHAIR_OGRE].includes(object.getId()))
      .map((object) => `${object.getId()} ${object.getLocation().getX()},${object.getLocation().getY()} r${object.getFace()}`).sort(),
  };
}

/** A player in the dining room with these guests freed, as a login there builds the room. */
async function inRoom(t, rescues, setup = {}) {
  const s = await scenario(t, { at: [1864, 5349, 0], quests: { "Recipe for Disaster": 4, "Goblin Diplomacy": "complete" }, ...setup });
  const room = watchRoom(t, s);
  s.player.setAttribute(FLAGS, rescues);
  s.player.setAttribute("recipe-for-disaster:feast-seen", true);
  PluginManager.emitPlayerLogin({ player: s.player, username: s.username, isNewAccount: false });
  await s.ticks(1);
  return { s, room };
}

test("with nobody freed the generals hold up their chair, and only the room's own chair is empty", async (t) => {
  const { room } = await inRoom(t, 0);
  assert.deepEqual(room.chairs(), [ROOM_CHAIR]);
  for (const [name, , locs] of GUESTS) for (const id of locs) assert.ok(room.ids().includes(id), `${name}: ${id}`);
});

test("each freed guest leaves the recorded empty chair, and nobody else's", async (t) => {
  for (const [name, flag, locs, chair] of GUESTS) {
    const { room } = await inRoom(t, flag);
    assert.deepEqual(room.chairs(), [ROOM_CHAIR, chair].sort(), name);
    for (const id of locs) assert.ok(!room.ids().includes(id), `${name}: ${id} is gone`);
  }
});

test("the slop swaps the generals and the chair held up between them for one empty chair (RFD-GoblinGenerals tick 1430)", async (t) => {
  const { s, room } = await inRoom(t, 0, { at: [1861, 5349, 0], inventory: [["Slop of compromise", 1]] });
  s.player.setAttribute("recipe-for-disaster:goblin-stage", 35);
  assert.ok(room.ids().includes(GENERALS_CHAIR));
  await s.run(async (sdk) => {
    const slot = sdk.client.read.getInventory().findIndex((item) => item?.id === s.core.ItemIdentifiers.SLOP_OF_COMPROMISE);
    sdk.client.write.useItemOnLoc(slot, 1862, 5349, BENTNOZE);
    await sdk.client.actions.waitForTicks(6);
  }, { maxTicks: 40 });
  assert.equal(s.player.getAttribute(FLAGS), 2, "the generals are freed");
  assert.deepEqual(room.chairs(), [ROOM_CHAIR, "12318 1862,5350 r3"].sort());
  assert.deepEqual(room.ids().filter((id) => [BENTNOZE, WARTFACE, GENERALS_CHAIR, 12313].includes(id)), []);
});

test("once time runs again in the all-freed scene, every chair is empty (RFD-KingAwowogei tick 4569)", async (t) => {
  const { s, room } = await inRoom(t, 255);
  const all = [ROOM_CHAIR, ...GUESTS.map(([, , , chair]) => chair)].sort();
  assert.deepEqual(room.chairs(), all, "the frozen half has them too (tick 4535)");
  PluginManager.emitCustomEvent("npc-dialogue:action", { player: s.player, action: "recipe-for-disaster:all-freed", handled: false });
  await s.ticks(45);
  assert.ok(!room.ids().includes(12313), "the feast's held-up chair is not left behind");
  assert.deepEqual(room.chairs(), all);
});

test("after the quest the room has the empty chairs and no one frozen", async (t) => {
  const { room } = await inRoom(t, 255, { quests: { "Recipe for Disaster": "complete", "Goblin Diplomacy": "complete" } });
  assert.deepEqual(room.chairs(), [ROOM_CHAIR, ...GUESTS.map(([, , , chair]) => chair)].sort());
  assert.ok(!room.ids().includes(12313) && !room.ids().includes(GENERALS_CHAIR));
});
