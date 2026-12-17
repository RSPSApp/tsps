// Run after `yarn build`: node --test tests/draynor-manor-locs.test.cjs
//
// Draynor Manor's haunted scenery, checked against the live capture
// captures/draynor_manor.bin (rev 243.1; transcript captures/draynor_manor.txt, tick numbers in
// the comments are the transcript's). Every test drives the real producers
// (ObjectActionPacketListener, emitItemOnObject), the real plugins, map and tick loop.
//
// Captured facts used here:
//   t13-15  front doors 134/135: both inviswalls + 11446/11447 leaves 3354, bigdoor_open 46;
//           t14 message + bigdoor_close 45; t15 both doors back.
//   t32     panelled door 11470 -> 11471 one tile past, door_open 62, stays open.
//   t39-41  bookcases: 155/156 clear the middle, 157 slides out to 3357/3360, coffin_open 54;
//           back two ticks later.
//   t46-47  wardrobe 388 -> 389 one tick after human_openbigcupboard 545 + wardrobe_open 96;
//           t55 "The wardrobe is empty."; t58-59 human_closechest 535 + wardrobe_close 95.
//   t61-62  ladder 133 down: human_pickupfloor 827, teleport, ernest_clunk 1565 delay 5.
//   t106-107 ladder 132 up: human_reachforladder 828, "You climb up the ladder.", teleport.
//   t113-119 lever 160: human_leverdown 834, 161, lever 2400, BUSY; step t115, up t116,
//           bookcase out t117 with 42, player through, back t119.
//   t145/148 crypt stairs: teleport, no animation.
//   t161-163 backdoor 136: inviswall + 11448 at 3360, creakydoor_open 56; back at t163.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, afterEach, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

const O = {
  WHISTLE_DOOR: 22,
  CLOSET_DOOR: 131,
  LADDER_UP: 132,
  LADDER_DOWN: 133,
  LARGE_DOOR_L: 134,
  LARGE_DOOR_R: 135,
  BACK_DOOR: 136,
  BOOKCASE_L: 155,
  BOOKCASE_R: 156,
  BOOKCASE_OPEN: 157,
  LEVER: 160,
  LEVER_DOWN: 161,
  WARDROBE: 388,
  WARDROBE_OPEN: 389,
  WARDROBE_SKELETON: 390,
  PANELLED_DOOR: 11470,
  PANELLED_DOOR_OPEN: 11471,
  FRONT_LEAF_L: 11446,
  FRONT_LEAF_R: 11447,
  BACK_LEAF: 11448,
  CLOSET_LEAF: 11445,
  CRYPT_STAIRS_DOWN: 2616,
  CRYPT_STAIRS_UP: 2617,
};
const INVISWALL = 38848;
const KEY = 275; // ItemIdentifiers.KEY, Ernest the Chicken's small key
const BUSY_VARBIT = 12393;

let core;
let next = 6100;
const players = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PluginManager.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3100, 3360);
  core.RegionManager.loadMapFiles(3110, 9750);
  core.RegionManager.loadMapFiles(3077, 9770);
  PluginManager.emitServerStartup({});
});
after(() => PluginManager.emitServerShutdown({}));
afterEach(() => {
  tick(4);
  for (const player of players.splice(0)) {
    const here = player.getLocation();
    const away = new core.Location(3000, 3000, 0);
    if (!here.equals(away)) core.World.onPlayerMoved?.(player, here, away);
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  }
});

function actor(x, y, z, { items = [] } = {}) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("manor" + player.getIndex());
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, z));
  player.needsPlacement = false;
  for (const item of items) player.getInventory().adds(item, 1);
  const messages = [];
  const animations = [];
  const sounds = [];
  const varbits = [];
  const sentObjects = [];
  const sender = player.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  const sendSound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay) => { sounds.push([id, loops, delay]); return sendSound(id, loops, delay); };
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { varbits.push([id, value]); return sendVarbit(id, value); };
  const sendObject = sender.sendObject.bind(sender);
  sender.sendObject = (object) => { sentObjects.push(object.getId?.() ?? object.id); return sendObject(object); };
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => {
    animations.push(animation.getId?.() ?? animation.id);
    return perform(animation);
  };
  players.push(player);
  return { player, messages, animations, sounds, varbits, sentObjects };
}

/** One world tick in World.process order: tasks, then movement/walk-to (where clicks resolve). */
function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.process();
    for (const player of players) {
      player.getMovementQueue().process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
  }
}

function click(player, id, x, y, option = 1) {
  new ObjectActionPacketListener().executeAction(player, id, x, y, option);
}

/** The locs on a tile as every player sees them: id, type and rotation. */
function locsAt(x, y, z) {
  core.RegionManager.loadMapFiles(x, y);
  return (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z)) ?? [])
    .map((object) => ({ id: object.getId(), type: object.getType(), face: object.getFace() }));
}

function idsAt(x, y, z) {
  return locsAt(x, y, z).map((loc) => loc.id);
}

function hasLoc(x, y, z, id, face = null, type = null) {
  return locsAt(x, y, z).some((loc) => loc.id === id
    && (face == null || loc.face === face) && (type == null || loc.type === type));
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];

function until(condition, limit = 10) {
  for (let i = 0; i < limit && !condition(); i++) tick();
  return condition();
}

// ---------------------------------------------------------------------------
// Wardrobe (capture t44-59, bug report 2026-12-05-005853)
// ---------------------------------------------------------------------------

test("the wardrobe animates on the click, opens a tick later, and closes a tick later", (t) => {
  t.mock.method(core.Misc, "getRandom", () => 10); // not 0: the empty wardrobe
  const { player, animations, sounds, varbits } = actor(3092, 3361, 0);
  click(player, O.WARDROBE, 3091, 3361);
  assert.ok(until(() => animations.includes(545)), "human_openbigcupboard plays on the handler tick");
  assert.deepEqual(sounds, [[96, 1, 0]], "wardrobe_open 96");
  assert.ok(!hasLoc(3091, 3361, 0, O.WARDROBE_OPEN), "the loc swaps on the next tick, not the click");
  tick(1);
  assert.ok(hasLoc(3091, 3361, 0, O.WARDROBE_OPEN), "the open leaf appears a tick later");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1], [BUSY_VARBIT, 0]],
    "the BUSY varbit is set and cleared");
  tick(5);
  assert.ok(hasLoc(3091, 3361, 0, O.WARDROBE_OPEN), "the wardrobe stays open");

  const searched = [];
  player.getPacketSender().sendMessage = (message) => { searched.push(message); return player.getPacketSender(); };
  click(player, O.WARDROBE_OPEN, 3091, 3361, 2); // Search
  assert.ok(until(() => searched.length > 0), "Search answers");
  assert.deepEqual(searched, ["The wardrobe is empty."]);

  click(player, O.WARDROBE_OPEN, 3091, 3361, 3); // Close
  assert.ok(until(() => animations.includes(535)), "human_closechest plays on the handler tick");
  assert.ok(sounds.some(([id]) => id === 95), "wardrobe_close 95");
  assert.ok(hasLoc(3091, 3361, 0, O.WARDROBE_OPEN), "the loc closes on the next tick too");
  tick(1);
  assert.ok(hasLoc(3091, 3361, 0, O.WARDROBE), "the closed wardrobe is back a tick later");
});

test("one wardrobe in 21 opens with a skeleton, whose Search gives the Wiki's line", (t) => {
  t.mock.method(core.Misc, "getRandom", () => 0);
  const { player, messages } = actor(3092, 3360, 0);
  click(player, O.WARDROBE, 3091, 3360);
  assert.ok(until(() => hasLoc(3091, 3360, 0, O.WARDROBE_SKELETON)));
  click(player, O.WARDROBE_SKELETON, 3091, 3360, 2);
  assert.ok(until(() => messages.length > 0));
  assert.deepEqual(messages, ["Eek! There's a skeleton in there!"]);
});

test("two clicks on one wardrobe in a tick roll one opening", (t) => {
  let rolls = 0;
  t.mock.method(core.Misc, "getRandom", (maximum) => {
    if (maximum !== 20) return 1;
    return rolls++ === 0 ? 0 : 1;
  });
  const first = actor(3092, 3361, 0);
  const second = actor(3092, 3361, 0);
  click(first.player, O.WARDROBE, 3091, 3361);
  click(second.player, O.WARDROBE, 3091, 3361);
  tick(3);
  assert.equal(rolls, 1, "one opening rolls the 1/21 skeleton chance once");
  assert.ok(hasLoc(3091, 3361, 0, O.WARDROBE_SKELETON));
});

test("an opened wardrobe closes by itself 299 ticks after it opened (#8071)", (t) => {
  // rsprox 365: wardrobe 388/390 shut at t8789, back as the map has it at t9088; 3202: the Draynor
  // wardrobe 5622 the same 299 ticks.
  t.mock.method(core.Misc, "getRandom", () => 10);
  assert.ok(until(() => hasLoc(3091, 3361, 0, O.WARDROBE), 400), "closed to start with");
  const { player } = actor(3092, 3361, 0);
  click(player, O.WARDROBE, 3091, 3361);
  assert.ok(until(() => hasLoc(3091, 3361, 0, O.WARDROBE_OPEN)), "open");
  tick(298);
  assert.ok(hasLoc(3091, 3361, 0, O.WARDROBE_OPEN), "still open 298 ticks after");
  tick(1);
  assert.ok(hasLoc(3091, 3361, 0, O.WARDROBE), "the map's wardrobe 299 ticks after");
});

test("the other cache wardrobe family maps to its open leaves too", () => {
  const Wardrobes = require("../plugins/objects/Wardrobes.plugin");
  const { variants, closedIdFor } = Wardrobes._test;
  assert.deepEqual(variants(O.WARDROBE), { open: O.WARDROBE_OPEN, skeleton: O.WARDROBE_SKELETON });
  // draynor_wardrobe 5622 -> draynor_wardrobe_open 5623 / _open_skeleton 5624
  assert.deepEqual(variants(5622), { open: 5623, skeleton: 5624 });
  assert.equal(closedIdFor(5624), 5622);
  assert.equal(closedIdFor(O.WARDROBE_SKELETON), O.WARDROBE);
  assert.equal(variants(53361), null, "a family with other open variants keeps its own handler");
  // Quest wardrobes named `*_spookywardrobe` have an _open but no _open_skeleton: theirs.
  assert.equal(variants(24670), null);
  assert.equal(variants(25040), null);
});

// ---------------------------------------------------------------------------
// The haunted doors (capture t13-15, t161-163; bug reports -010215, -014248, -014424,
// -014915, -015528)
// ---------------------------------------------------------------------------

for (const [id, x, leaf, leafFace] of [
  [O.LARGE_DOOR_L, 3108, O.FRONT_LEAF_L, 0],
  [O.LARGE_DOOR_R, 3109, O.FRONT_LEAF_R, 2],
]) {
  test(`the large door ${id} opens both leaves for two ticks with the captured locs and sounds`, () => {
    const { player, messages, sounds } = actor(x, 3352, 0);
    click(player, id, x, 3353);
    assert.ok(until(() => hasLoc(3108, 3353, 0, INVISWALL) && hasLoc(3109, 3353, 0, INVISWALL)),
      "both doorways are held");
    assert.ok(hasLoc(3108, 3354, 0, O.FRONT_LEAF_L, 0), "left open leaf at 3108,3354 rotation 0");
    assert.ok(hasLoc(3109, 3354, 0, O.FRONT_LEAF_R, 2), "right open leaf at 3109,3354 rotation 2");
    assert.ok(hasLoc(x, 3354, 0, leaf, leafFace), "the clicked leaf is among them");
    assert.ok(sounds.some(([sound]) => sound === 46), "bigdoor_open 46");
    assert.ok(until(() => at(player)[1] === 3354), "the player is walked inside one tile at a time");
    assert.deepEqual(at(player), [x, 3354, 0]);
    assert.deepEqual(messages, ["The doors slam shut behind you."]);
    assert.ok(sounds.some(([sound]) => sound === 45), "bigdoor_close 45");
    assert.ok(until(() => hasLoc(3108, 3353, 0, O.LARGE_DOOR_L, 1)), "the left door is back, rotation 1");
    assert.ok(hasLoc(3109, 3353, 0, O.LARGE_DOOR_R, 1), "the right door is back, rotation 1");
    assert.ok(!idsAt(3108, 3354, 0).includes(O.FRONT_LEAF_L), "the left leaf is gone");
    assert.ok(!idsAt(3109, 3354, 0).includes(O.FRONT_LEAF_R), "the right leaf is gone");
  });
}

test("the large doors still refuse from inside, as the Wiki says they lock behind you", () => {
  const { player, messages } = actor(3108, 3354, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => messages.length > 0), "the door answers");
  assert.deepEqual(messages, ["The doors won't open."]);
  assert.deepEqual(at(player), [3108, 3354, 0], "the player does not move");
});

test("the front-door league deed fires on the crossing, not the click", (t) => {
  const { player } = actor(3108, 3352, 0);
  const positions = [];
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => {
    if (name === "draynor-manor:front-door") positions.push(at(payload.player));
    return emit(name, payload);
  });
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.deepEqual(positions, [], "the click alone awards nothing");
  tick(4);
  assert.deepEqual(positions, [[3108, 3354, 0]], "the award is the player inside the doorway");
});

test("a walk click away from the front doors awards no league deed", (t) => {
  const { player } = actor(3108, 3352, 0);
  const positions = [];
  const emit = PluginManager.emitCustomEvent.bind(PluginManager);
  t.mock.method(PluginManager, "emitCustomEvent", (name, payload) => {
    if (name === "draynor-manor:front-door") positions.push(at(payload.player));
    return emit(name, payload);
  });
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  player.getMovementQueue().requestWalk(new core.Location(3108, 3350, 0));
  tick(5);
  assert.deepEqual(positions, [], "not entering the manor awards nothing");
});

test("a replaced crossing gives the clipping bypass back before the new route moves", () => {
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => player.hasFlag("movement:ignore-clipping")), "the crossing borrows the flag");
  player.getMovementQueue().requestWalk(new core.Location(3108, 3350, 0));
  tick();
  assert.equal(player.hasFlag("movement:ignore-clipping"), false, "the replacement route keeps ordinary collision");
  tick(3);
  assert.deepEqual(at(player), [3108, 3350, 0]);
});

test("a teleport releases the crossing's clipping bypass", () => {
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => player.hasFlag("movement:ignore-clipping")), "the crossing borrows the flag");
  player.moveTo(new core.Location(3108, 3350, 0));
  player.needsPlacement = false;
  tick();
  assert.equal(player.hasFlag("movement:ignore-clipping"), false, "a teleport ends the crossing's collision override");
});

test("a crossing's borrowed clipping is never saved and ends at logout", () => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => player.hasFlag("movement:ignore-clipping")), "the crossing borrows the flag");
  assert.ok(!PlayerSave.fromPlayer(player).getFlags().includes("movement:ignore-clipping"),
    "a save mid-crossing never carries free walking");
  PluginManager.emitPlayerLogout({ player, username: player.getUsername() });
  assert.equal(player.hasFlag("movement:ignore-clipping"), false, "logout ends the crossing");
});

test("a diagonal approach to the front doors still walks the player inside", () => {
  const { player } = actor(3109, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => at(player)[1] === 3354), `diagonal entry crosses the doorway, at ${at(player)}`);
  assert.deepEqual(at(player), [3108, 3354, 0]);
});

test("a bystander is neither moved nor able to follow the opener through the held doorway", () => {
  const first = actor(3123, 3360, 0);
  const second = actor(3123, 3362, 0);
  click(first.player, O.BACK_DOOR, 3123, 3361);
  assert.ok(until(() => hasLoc(3123, 3361, 0, INVISWALL)), "the first player opens it");
  assert.deepEqual(at(second.player), [3123, 3362, 0], "the bystander is not moved");
  second.player.getMovementQueue().walkToTile(new core.Location(3123, 3360, 0), () => {});
  tick(3);
  assert.ok(at(second.player)[1] !== 3360, "the held doorway blocks the crossing while it is open");
});

test("a second click on the same tick does not open the door twice or walk the player twice", () => {
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => at(player)[1] === 3354), "the player still crosses once");
  tick(2);
  assert.ok(hasLoc(3108, 3353, 0, O.LARGE_DOOR_L), "the door is back");
});

test("dying mid-crossing still puts the door back", () => {
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => hasLoc(3108, 3353, 0, INVISWALL)), "the door is open");
  player.setHitpoints(0);
  tick(4);
  assert.ok(hasLoc(3108, 3353, 0, O.LARGE_DOOR_L), "the closed door is back after death");
});

test("logging out mid-crossing leaves the door closed again", () => {
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => hasLoc(3108, 3353, 0, INVISWALL)), "the door is open");
  player.setRegistered(false);
  core.TaskManager.cancelTasks(player.getIndex());
  tick(4);
  assert.ok(hasLoc(3108, 3353, 0, O.LARGE_DOOR_L), "the closed door is back after the logout");
});

test("the backdoor opens with the captured blocker, leaf and sound, both ways", () => {
  const out = actor(3123, 3358, 0);
  click(out.player, O.BACK_DOOR, 3123, 3361);
  assert.ok(until(() => hasLoc(3123, 3361, 0, INVISWALL, 3)), "inviswall at 3123,3361 rotation 3");
  assert.ok(hasLoc(3123, 3360, 0, O.BACK_LEAF, 0), "hauntedbackdoor_inactive at 3123,3360 rotation 0");
  assert.ok(out.sounds.some(([sound]) => sound === 56), "creakydoor_open 56");
  assert.deepEqual(out.messages, [], "no message");
  assert.ok(until(() => at(out.player)[1] === 3361), "the player is walked to the doorway tile");
  assert.deepEqual(at(out.player), [3123, 3361, 0], "the player stops on the captured doorway tile");
  assert.ok(until(() => hasLoc(3123, 3361, 0, O.BACK_DOOR, 3)), "the door is back, rotation 3");
  assert.ok(!idsAt(3123, 3360, 0).includes(O.BACK_LEAF), "the leaf is gone");

  tick(4);
  const back = actor(3123, 3361, 0);
  click(back.player, O.BACK_DOOR, 3123, 3361);
  assert.ok(until(() => at(back.player)[1] === 3360), "inside to outside");
  assert.deepEqual(at(back.player), [3123, 3360, 0]);
});

test("the closet door is locked without the key and walks you through with it", () => {
  const locked = actor(3108, 3367, 0);
  click(locked.player, O.CLOSET_DOOR, 3107, 3367);
  assert.ok(until(() => locked.messages.length > 0), "the door answers");
  assert.deepEqual(locked.messages, ["The door is locked."]);
  assert.deepEqual(at(locked.player), [3108, 3367, 0]);
  assert.ok(hasLoc(3107, 3367, 0, O.CLOSET_DOOR, 2), "the door stays shut");

  const inside = actor(3108, 3367, 0, { items: [KEY] });
  click(inside.player, O.CLOSET_DOOR, 3107, 3367);
  assert.ok(until(() => hasLoc(3107, 3367, 0, INVISWALL, 2)), "the captured inviswall holds the doorway");
  assert.deepEqual(inside.messages, ["You unlock the door."]);
  assert.deepEqual(inside.sounds.slice(0, 2), [[2419, 1, 0], [58, 1, 0]], "unlock, then the door opens");
  assert.ok(hasLoc(3108, 3367, 0, O.CLOSET_LEAF, 3), "the captured open leaf appears east");
  assert.ok(until(() => at(inside.player)[0] === 3106), "the player is walked through to the room");
  tick(2);
  assert.ok(hasLoc(3107, 3367, 0, O.CLOSET_DOOR, 2), "the door is back two ticks later");

  tick(4);
  const outside = actor(3106, 3367, 0, { items: [KEY] });
  click(outside.player, O.CLOSET_DOOR, 3107, 3367);
  assert.ok(until(() => at(outside.player)[0] === 3108), "and the other way into the alcove");
  assert.deepEqual(at(outside.player), [3108, 3367, 0]);
});

test("using the key on the closet door is the same crossing as its Open", () => {
  const { player, messages } = actor(3108, 3367, 0, { items: [KEY] });
  const door = core.MapObjects.get(O.CLOSET_DOOR, new core.Location(3107, 3367, 0), null);
  assert.ok(door, "the closed door is in the map");
  PluginManager.emitItemOnObject({
    player, object: door, objectId: O.CLOSET_DOOR, itemId: KEY, item: { getId: () => KEY },
    definition: core.ObjectDefinition.forPlayer(O.CLOSET_DOOR, player),
    location: { x: 3107, y: 3367, z: 0 }, sourceLocation: { x: 3108, y: 3367, z: 0 }, handled: false,
  });
  assert.ok(until(() => hasLoc(3107, 3367, 0, INVISWALL)), "the door opens for two ticks");
  assert.deepEqual(messages, ["You unlock the door."]);
  assert.ok(until(() => at(player)[0] === 3106), "the player is walked into the room");
});

test("the key-on-door crossing runs through the real item-on-object producer", () => {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  for (const [from, to] of [[3105, 3108], [3109, 3106]]) {
    const { player, messages } = actor(from, 3367, 0, { items: [KEY] });
    const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === KEY);
    UseItemPacketListener.itemOnObject(player, 0, O.CLOSET_DOOR, KEY, slot, 3107, 3367);
    assert.ok(until(() => at(player)[0] === to), `crossed from ${from} to ${to}, at ${at(player)}`);
    assert.deepEqual(messages, ["You unlock the door."]);
    tick(4);
  }
});

test("the key removed during the approach does not unlock the closet", () => {
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const { player, messages } = actor(3105, 3367, 0, { items: [KEY] });
  const slot = player.getInventory().getItems().findIndex((item) => item?.getId() === KEY);
  UseItemPacketListener.itemOnObject(player, 0, O.CLOSET_DOOR, KEY, slot, 3107, 3367);
  player.getInventory().deleteAtSlot(slot, 1);
  tick(8);
  assert.deepEqual(messages, [], "the use is dropped with the key");
  assert.ok(hasLoc(3107, 3367, 0, O.CLOSET_DOOR), "the door stays closed");
});

test("every forced crossing is a real walk: one tile a tick even with run turned on", () => {
  const { player } = actor(3108, 3352, 0);
  player.setRunning(true);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => hasLoc(3108, 3353, 0, INVISWALL)), "the door opens");
  assert.equal(player.isWalkOnly(), true, "the crossing holds the player to walking");
  const steps = [];
  for (let i = 0; i < 3 && at(player)[1] !== 3354; i++) {
    tick(1);
    steps.push(at(player)[1]);
  }
  assert.deepEqual(steps, [3353, 3354], "one tile per tick, not a two-tile run");
  tick(1);
  assert.equal(player.isWalkOnly(), false, "the walk-only hold ends when the crossing does");
});

test("the backdoor from the north walks straight in with no forced step north first", () => {
  const { player } = actor(3123, 3362, 0);
  click(player, O.BACK_DOOR, 3123, 3361);
  const path = [];
  for (let i = 0; i < 6 && at(player)[1] !== 3360; i++) {
    tick(1);
    path.push(at(player)[1]);
  }
  assert.ok(path.every((y) => y <= 3362), `never steps north first (${path})`);
  assert.deepEqual(at(player), [3123, 3360, 0], "ends on the far side of the backdoor");
});

test("entering the bookcases diagonally uses the nearer middle row, never the panel tile", () => {
  const enter = (from, id, tile, panelY) => {
    const { player, messages } = actor(from[0], from[1], 0);
    click(player, id, tile[0], tile[1]);
    assert.ok(until(() => messages.length > 0), "the secret door is found");
    const entryRow = at(player)[1];
    const expectedRow = Math.abs(entryRow - 3358) <= Math.abs(entryRow - 3359) ? 3358 : 3359;
    const walked = [];
    for (let i = 0; i < 6 && at(player)[0] !== 3096; i++) {
      tick(1);
      walked.push([at(player)[0], at(player)[1]]);
    }
    assert.deepEqual(at(player), [3096, expectedRow, 0], `the nearer middle row (${expectedRow})`);
    assert.ok(!walked.some(([x, y]) => x === 3097 && y === panelY), `panel tile 3097,${panelY} is never crossed`);
    tick(4);
  };
  enter([3098, 3358], O.BOOKCASE_L, [3097, 3358], 3357);
  enter([3098, 3360], O.BOOKCASE_R, [3097, 3359], 3360);
});

test("the basement gates never show two locs on one tile across two crossings", () => {
  const GATE_IDS = [139, 144, 1553];
  const gateLocs = (x, y) => locsAt(x, y, 0).filter((loc) => GATE_IDS.includes(loc.id));
  const walk = (player, id, x, y, from, rotation) => {
    player.setLocation(new core.Location(from[0], from[1], 0));
    player.needsPlacement = false;
    click(player, id, x, y);
    let opened = false;
    for (let i = 0; i < 10; i++) {
      tick(1);
      const locs = gateLocs(x, y);
      assert.equal(locs.length, 1,
        `tick ${i}: exactly one gate loc on ${x},${y} (got ${locs.map((loc) => loc.id).join("+")})`);
      if (locs[0].id === 1553) {
        opened = true;
        assert.equal(locs[0].face, rotation, `the open 1553 keeps rotation ${rotation}`);
      }
    }
    assert.ok(opened, "the gate opened during the crossing");
    tick(4);
    assert.deepEqual(gateLocs(x, y).map((loc) => loc.id), [id], "the closed gate is back, once");
  };
  // The capture's own route: lever B then lever A (t66, t75) opens 4to5 and 4to7.
  const { player, sentObjects } = actor(3108, 9745, 0);
  click(player, 146, 3108, 9745);
  tick(2);
  player.setLocation(new core.Location(3118, 9752, 0));
  player.needsPlacement = false;
  click(player, 147, 3118, 9752);
  assert.ok(until(() => player.getAttribute("ernest-the-chicken.levers") === 3), "levers A and B open both gates");
  // The gates are multi-locs resolved from varp 668. Sending a resolved 11449/11450 leaf as a
  // per-player loc (the old syncPuzzleVisuals) put a second loc on the tile; the first crossing
  // then showed the map door and the opened 1553 together. Only the varp may change.
  assert.ok(!sentObjects.some((id) => id === 11449 || id === 11450),
    "the levers send no resolved door leaf; the client resolves the multi-loc from the varps");
  walk(player, 144, 3108, 9758, [3108, 9757], 0); // 4to7: face 3 -> 1553 rotation 0
  walk(player, 144, 3108, 9758, [3108, 9759], 0);
  walk(player, 139, 3105, 9760, [3106, 9760], 1); // 4to5: face 0 -> 1553 rotation 1
  walk(player, 139, 3105, 9760, [3104, 9760], 1);
});

test("a lever pull updates the puzzle through varp configs and sends no loc change", () => {
  const { player, sentObjects } = actor(3108, 9745, 0);
  click(player, 146, 3108, 9745); // lever A
  assert.ok(until(() => player.getAttribute("ernest-the-chicken.levers") === 1), "lever A sets its bit");
  assert.deepEqual(sentObjects, [], "no lever or door loc variant is sent; the varbits resolve them");
});

test("the basement prison gates open for two ticks and walk the player through", () => {
  // Levers A and B leave doors 4to5 (bit 3) and 4to7 (bit 8) open, as the capture shows
  // (varp 668 bits 3 and 7, varbits 1796 and 1801).
  const gate = actor(3108, 9757, 0);
  gate.player.setAttribute("ernest-the-chicken.levers", 8 | 3);
  click(gate.player, 144, 3108, 9758);
  assert.ok(gate.sounds.some(([id, loops, delay]) => id === 71 && delay === 15), "iron_door_open 71 delay 15");
  assert.ok(until(() => locsAt(3108, 9758, 0).some((loc) => loc.id === 1553 && loc.type === 0 && loc.face === 0)),
    "inactiveprisondoor_l 1553 appears on the gate tile rotation 0");
  assert.deepEqual(gate.varbits.filter(([id]) => id === BUSY_VARBIT).map(([, value]) => value), [1],
    "the BUSY varbit opens with it");
  assert.ok(until(() => at(gate.player)[1] === 9759), "the player walks through the gate");
  assert.ok(until(() => locsAt(3108, 9758, 0).some((loc) => loc.id === 144)), "the gate is back");
  assert.deepEqual(gate.varbits.filter(([id]) => id === BUSY_VARBIT).map(([, value]) => value), [1, 0],
    "BUSY clears a tick after it opens");

  tick(4);
  const wide = actor(3106, 9760, 0);
  wide.player.setAttribute("ernest-the-chicken.levers", 8 | 3);
  click(wide.player, 139, 3105, 9760);
  assert.ok(until(() => locsAt(3105, 9760, 0).some((loc) => loc.id === 1553 && loc.face === 1)),
    "inactiveprisondoor_l 1553 rotation 1");
  assert.ok(until(() => at(wide.player)[0] === 3104), "the player walks through");
  assert.ok(until(() => locsAt(3105, 9760, 0).some((loc) => loc.id === 139)), "the gate is back");
});

test("a gate opens on the tick the player reaches it, not a fixed offset from the click", () => {
  const cases = [
    { id: 144, adjacent: [3108, 9757], gate: [3108, 9758], far: [3108, 9756], rotation: 0 },
    { id: 139, adjacent: [3106, 9760], gate: [3105, 9760], far: [3107, 9760], rotation: 1 },
  ];
  for (const c of cases) {
    // Adjacent click: the handler runs on the click; the player steps onto the gate on the next
    // tick and 1553 replaces it on that same step (capture t82/t92).
    const a = actor(c.adjacent[0], c.adjacent[1], 0);
    a.player.setAttribute("ernest-the-chicken.levers", 3);
    click(a.player, c.id, c.gate[0], c.gate[1]);
    assert.deepEqual(a.sounds, [[71, 1, 15]], `${c.id}: iron_door_open on the click`);
    assert.ok(!hasLoc(c.gate[0], c.gate[1], 0, 1553), `${c.id}: not open before the step`);
    tick(1);
    assert.deepEqual(at(a.player), [c.gate[0], c.gate[1], 0], `${c.id}: stepped onto the gate`);
    assert.ok(hasLoc(c.gate[0], c.gate[1], 0, 1553, c.rotation, 0),
      `${c.id}: 1553 opens on the step tick, rotation ${c.rotation}`);
    assert.deepEqual(a.varbits.filter(([id]) => id === BUSY_VARBIT).map(([, value]) => value), [1],
      `${c.id}: BUSY opens with the swap`);
    tick(1);
    assert.deepEqual(a.varbits.filter(([id]) => id === BUSY_VARBIT).map(([, value]) => value), [1, 0],
      `${c.id}: BUSY clears a tick later`);
    tick(1);
    assert.ok(hasLoc(c.gate[0], c.gate[1], 0, c.id), `${c.id}: gate back two ticks after opening`);
    tick(4);

    // One tile to walk: the handler runs when the player reaches the adjacent tile, so the
    // sound is a tick after that and the swap still rides the step (today's behaviour).
    const f = actor(c.far[0], c.far[1], 0);
    f.player.setAttribute("ernest-the-chicken.levers", 3);
    click(f.player, c.id, c.gate[0], c.gate[1]);
    assert.deepEqual(f.sounds, [], `${c.id}: no sound on the far click`);
    tick(1);
    assert.deepEqual(at(f.player), [c.adjacent[0], c.adjacent[1], 0], `${c.id}: walked one tile`);
    assert.deepEqual(f.sounds, [], `${c.id}: still no sound before the handler`);
    tick(1);
    assert.deepEqual(f.sounds, [[71, 1, 15]], `${c.id}: sound when the player is adjacent`);
    assert.ok(!hasLoc(c.gate[0], c.gate[1], 0, 1553), `${c.id}: not open until the step`);
    tick(1);
    assert.deepEqual(at(f.player), [c.gate[0], c.gate[1], 0], `${c.id}: stepped onto the gate`);
    assert.ok(hasLoc(c.gate[0], c.gate[1], 0, 1553, c.rotation, 0), `${c.id}: 1553 on the step tick`);
    tick(3);
    assert.ok(hasLoc(c.gate[0], c.gate[1], 0, c.id), `${c.id}: gate back`);
  }
});

test("an adjacent gate click opens with the step when the step runs in the click cycle", () => {
  const { player, varbits } = actor(3108, 9757, 0);
  player.setAttribute("ernest-the-chicken.levers", 3);
  click(player, 144, 3108, 9758);
  // Production order: the click runs inside the player's own turn, so this cycle's movement and
  // walk-to pass are already done before the next TaskManager.process. A fixed +1 task would
  // leave the gate closed while the player stands on it.
  player.getMovementQueue().process();
  core.TaskManager.processWalkTo(player.getIndex());
  assert.deepEqual(at(player), [3108, 9758, 0], "the step ran in this cycle");
  assert.ok(hasLoc(3108, 9758, 0, 1553, 0, 0), "the swap rides the step, not a later task tick");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT).map(([, value]) => value), [1]);
});

// ---------------------------------------------------------------------------
// The panelled doors (capture t32 and t154)
// ---------------------------------------------------------------------------

test("the panelled door opens one tile past its wall with door_open 62 and stays open", () => {
  const { player, sounds } = actor(3103, 3365, 0);
  click(player, O.PANELLED_DOOR, 3103, 3364);
  assert.ok(until(() => hasLoc(3103, 3363, 0, O.PANELLED_DOOR_OPEN, 0)), "leaf at 3103,3363 rotation 0");
  assert.ok(!idsAt(3103, 3364, 0).includes(O.PANELLED_DOOR), "the closed door is gone");
  assert.deepEqual(sounds.map(([id]) => id), [62], "door_open 62");
  tick(6);
  assert.ok(hasLoc(3103, 3363, 0, O.PANELLED_DOOR_OPEN, 0), "the door stays open");

  const other = actor(3120, 3357, 0);
  click(other.player, O.PANELLED_DOOR, 3120, 3356);
  assert.ok(until(() => hasLoc(3119, 3356, 0, O.PANELLED_DOOR_OPEN, 1)), "leaf at 3119,3356 rotation 1");
});

// ---------------------------------------------------------------------------
// The bookcases (capture t39-41)
// ---------------------------------------------------------------------------

test("the bookcases slide outward for two ticks with coffin_open 54 and walk the player in", () => {
  const { player, messages, sounds } = actor(3098, 3359, 0);
  click(player, O.BOOKCASE_R, 3097, 3359);
  assert.ok(until(() => hasLoc(3097, 3357, 0, O.BOOKCASE_OPEN) && hasLoc(3097, 3360, 0, O.BOOKCASE_OPEN)),
    "the two panels stand on the outer tiles");
  assert.deepEqual(messages, ["You've found a secret door!"]);
  assert.deepEqual(sounds, [[54, 1, 0]], "coffin_open 54");
  assert.ok(!idsAt(3097, 3358, 0).includes(O.BOOKCASE_L), "the middle is cleared (left)");
  assert.ok(!idsAt(3097, 3359, 0).includes(O.BOOKCASE_R), "the middle is cleared (right)");
  assert.ok(until(() => at(player)[0] === 3096), "the player is walked inside");
  assert.deepEqual(at(player), [3096, 3359, 0]);
  tick(2);
  assert.ok(hasLoc(3097, 3358, 0, O.BOOKCASE_L), "the left panel is back");
  assert.ok(hasLoc(3097, 3359, 0, O.BOOKCASE_R), "the right panel is back");
  assert.ok(!idsAt(3097, 3357, 0).includes(O.BOOKCASE_OPEN), "the left open panel is gone");
  assert.ok(!idsAt(3097, 3360, 0).includes(O.BOOKCASE_OPEN), "the right open panel is gone");
});

// ---------------------------------------------------------------------------
// The secret-room lever (capture t113-119)
// ---------------------------------------------------------------------------

test("the lever steps the player out at +2 and through the bookcases at +4", () => {
  const { player, messages, animations, sounds, varbits } = actor(3096, 3357, 0);
  click(player, O.LEVER, 3096, 3357);
  assert.ok(until(() => messages.length > 0), "the lever answers");
  assert.deepEqual(messages, ["The lever opens the secret door!"]);
  assert.ok(animations.includes(834), "human_leverdown 834");
  assert.ok(hasLoc(3096, 3357, 0, O.LEVER_DOWN, 2, 4), "hauntedleverdown 161, type 4 rotation 2");
  assert.ok(sounds.some(([id]) => id === 2400), "lever 2400");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1]], "BUSY set");

  tick(1);
  assert.deepEqual(at(player), [3096, 3357, 0], "no move on the first tick");
  tick(1);
  assert.deepEqual(at(player), [3096, 3358, 0], "the player steps out under the lever at +2");
  tick(1);
  assert.ok(hasLoc(3096, 3357, 0, O.LEVER), "the lever is up again at +3");
  tick(1);
  assert.deepEqual(at(player), [3097, 3358, 0], "the walk through the bookcases starts at +4");
  assert.ok(sounds.some(([id]) => id === 42), "bookcase_open_and_close 42");
  assert.ok(hasLoc(3097, 3357, 0, O.BOOKCASE_OPEN) && hasLoc(3097, 3360, 0, O.BOOKCASE_OPEN),
    "the bookcases are out");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1], [BUSY_VARBIT, 0]],
    "BUSY cleared at +4");
  tick(1);
  assert.deepEqual(at(player), [3098, 3358, 0], "the player is through at +5");
  tick(1);
  assert.ok(hasLoc(3097, 3358, 0, O.BOOKCASE_L), "the bookcases are back at +6");
  assert.ok(hasLoc(3097, 3359, 0, O.BOOKCASE_R));
});

test("a walk click in the lever's delay cancels its forced exit", () => {
  const { player, messages, varbits } = actor(3096, 3357, 0);
  click(player, O.LEVER, 3096, 3357);
  assert.ok(until(() => messages.length > 0), "the lever answers");
  player.getMovementQueue().requestWalk(new core.Location(3095, 3357, 0));
  tick(6);
  assert.deepEqual(at(player), [3095, 3357, 0], "the player's own route is not replaced");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1], [BUSY_VARBIT, 0]],
    "the client BUSY state is cleared when the exit is cancelled");
});

test("a teleport in the lever's delay cancels its forced exit", () => {
  const { player, messages, varbits } = actor(3096, 3357, 0);
  click(player, O.LEVER, 3096, 3357);
  assert.ok(until(() => messages.length > 0), "the lever answers");
  player.moveTo(new core.Location(3100, 3357, 1));
  player.needsPlacement = false;
  tick(6);
  assert.deepEqual(at(player), [3100, 3357, 1], "no delayed step walks the player on the new plane");
  assert.deepEqual(varbits.filter(([id]) => id === BUSY_VARBIT), [[BUSY_VARBIT, 1], [BUSY_VARBIT, 0]],
    "the client BUSY state is cleared when the exit is cancelled");
});

test("a second bookcase crossing keeps the panels out until the last restore", () => {
  const first = actor(3096, 3357, 0);
  const second = actor(3098, 3359, 0);
  click(first.player, O.LEVER, 3096, 3357);
  assert.ok(until(() => first.messages.length > 0), "the lever answers");
  tick(2);
  click(second.player, O.BOOKCASE_R, 3097, 3359);
  tick(1);
  assert.ok(second.messages.includes("You've found a secret door!"));
  tick(2);
  assert.ok(hasLoc(3097, 3357, 0, O.BOOKCASE_OPEN), "the first restore does not close the later crossing");
  tick(1);
  assert.ok(hasLoc(3097, 3358, 0, O.BOOKCASE_L), "both panels are back after the last restore");
  assert.ok(hasLoc(3097, 3359, 0, O.BOOKCASE_R));
});

// ---------------------------------------------------------------------------
// The puzzle ladders (capture t61-62, t106-107; bug report -013446)
// ---------------------------------------------------------------------------

test("the puzzle ladders land south of the destination with the captured animation and clunk", () => {
  const down = actor(3092, 3361, 0);
  click(down.player, O.LADDER_DOWN, 3092, 3362);
  assert.ok(until(() => at(down.player)[1] === 9753), `climbed down, at ${at(down.player)}`);
  assert.deepEqual(at(down.player), [3117, 9753, 0], "south of ladder 132");
  assert.ok(down.animations.includes(827), "human_pickupfloor 827");
  assert.deepEqual(down.messages, [], "no message going down");
  assert.deepEqual(down.sounds, [[1565, 1, 5]], "ernest_clunk 1565 with delay 5");

  tick(4);
  const up = actor(3117, 9753, 0);
  click(up.player, O.LADDER_UP, 3117, 9754);
  assert.ok(until(() => at(up.player)[1] === 3361), `climbed up, at ${at(up.player)}`);
  assert.deepEqual(at(up.player), [3092, 3361, 0], "south of ladder 133");
  assert.ok(up.animations.includes(828), "human_reachforladder 828");
  assert.deepEqual(up.messages, ["You climb up the ladder."]);
  assert.deepEqual(up.sounds, [], "the capture's ascent sends no clunk (t106-107)");
});

test("the whistle-room door opens for two ticks and walks the player through, both ways", () => {
  const down = actor(3106, 3361, 2);
  click(down.player, O.WHISTLE_DOOR, 3106, 3361);
  assert.ok(until(() => hasLoc(3106, 3361, 2, INVISWALL)), "the doorway is held while the door is open");
  assert.ok(hasLoc(3106, 3362, 2, O.CLOSET_LEAF, 2), "the open leaf stands past the edge");
  assert.ok(until(() => at(down.player)[1] === 3362), "the player ends on the other side");
  assert.deepEqual(down.sounds, [[62, 1, 0]], "door_open 62");
  tick(2);
  assert.ok(hasLoc(3106, 3361, 2, O.WHISTLE_DOOR), "the door is back two ticks later");

  tick(4);
  const up = actor(3106, 3362, 2);
  click(up.player, O.WHISTLE_DOOR, 3106, 3361);
  assert.ok(until(() => at(up.player)[1] === 3361), "and back through the other way");
});

// ---------------------------------------------------------------------------
// The Vampyre Slayer crypt stairs (capture t145, t148; bug report -015255)
// ---------------------------------------------------------------------------

test("the crypt stairs teleport the player with no animation", () => {
  const down = actor(3116, 3356, 0);
  click(down.player, O.CRYPT_STAIRS_DOWN, 3115, 3357);
  assert.ok(until(() => at(down.player)[1] > 9000), `down into the crypt, at ${at(down.player)}`);
  assert.deepEqual(at(down.player), [3078, 9771, 0], "keeps the column climbed from");
  assert.deepEqual(down.animations, [], "no animation at all");

  tick(4);
  const up = actor(3078, 9771, 0);
  click(up.player, O.CRYPT_STAIRS_UP, 3077, 9768);
  assert.ok(until(() => at(up.player)[1] < 9000), `up into the manor, at ${at(up.player)}`);
  assert.deepEqual(at(up.player), [3116, 3356, 0], "the same column, out of the crypt");
  assert.deepEqual(up.animations, [], "no animation at all");
});

// ---------------------------------------------------------------------------
// The possessed chairs (capture login scene and t144, bug report -015134)
// ---------------------------------------------------------------------------

function worldActor(x, y, z) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("chair" + next++);
  player.setRegistered(false);
  player.setLocation(new core.Location(x, y, z));
  player.needsPlacement = false;
  assert.equal(core.World.getPlayers().add(player), true, "the player joins the world");
  return player;
}

/** A world tick with the manor's NPCs processed, so their areas (the chair follow) run. */
function tickManor(count = 1) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.process();
    for (const player of core.World.getPlayers()) {
      player?.getMovementQueue?.().process?.();
      core.TaskManager.processWalkTo(player.getIndex());
    }
    for (const npc of core.World.getNpcs()) if (npc?.isRegistered?.()) npc.process();
  }
}

test("a possessed chair that sees a player begins to follow them, and stops when they leave", (t) => {
  const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
  core.RegionManager.loadMapFiles(3117, 3356);
  new NpcSpawnDefinitionLoader().load();
  NpcSpawnDefinitionLoader.activateNear(new core.Location(3117, 3356, 0), 20);
  const chairs = core.World.getNpcsNear(new core.Location(3117, 3356, 0), 2)
    .filter((npc) => npc.getId() === 3567)
    .sort((a, b) => a.getLocation().getX() - b.getLocation().getX());
  assert.equal(chairs.length, 3, "the three chairs are spawned");

  // Behind a wall: no line of sight, so nobody follows (Wiki: line of sight).
  const hidden = worldActor(3112, 3356, 0);
  t.after(() => core.World.getPlayers().removes(hidden));
  tickManor(3);
  assert.ok(chairs.every((chair) => chair.getFollowing() == null), "a player behind a wall does not wake a chair");

  // In the chairs' line of sight, three tiles west (capture t144).
  core.World.getPlayers().removes(hidden);
  const seen = worldActor(3114, 3354, 0);
  t.after(() => core.World.getPlayers().removes(seen));
  const followed = [];
  t.mock.method(core.PluginManager, "emitCustomEvent", (name, event) => { if (name === "chair:followed") followed.push(event.player); });
  tickManor(1);
  assert.ok(chairs.every((chair) => chair.getFollowing() === seen), "each chair begins to follow the player");
  assert.ok(followed.includes(seen), "a league's chair task hears of it (chair:followed)");
  tickManor(5);
  console.log("DBG occ", (core.World.npcTileOccupants?.get?.(core.World.getNpcTileKey?.(3116, 3356, 0)) ?? []).map((n) => n?.getId?.() + "@" + n?.getLocation?.().getX() + "," + n?.getLocation?.().getY() + " vis=" + n?.isVisible?.() + " flag=" + n?.holdsNpcFlag?.()), "chairs", chairs.map((c) => `${c.getLocation().getX()},${c.getLocation().getY()} next=${c.getMovementQueue().points?.peekFirst?.()?.position?.getX?.()},${c.getMovementQueue().points?.peekFirst?.()?.position?.getY?.()} blk=${c.getMovementQueue().isStepBlocked?.()}`));
  assert.ok(chairs[0].getLocation().getX() <= 3116, "the nearest chair walks toward the player");

  // Out of range: the follow ends.
  seen.setLocation(new core.Location(3160, 3356, 0));
  tickManor(2);
  assert.ok(chairs.every((chair) => chair.getFollowing() == null), "a player 40 tiles away ends the follow");
});

test("an old chair timer cannot drop the chair's new leader", () => {
  const Chairs = require("../plugins/npcs/PossessedChairs.plugin")._test;
  const tile = new core.Location(3117, 3356, 0);
  let following = null;
  const chair = {
    isRegistered: () => true,
    getLocation: () => tile.clone(),
    getFollowing: () => following,
    setFollowing: (leader) => { following = leader; },
    setMobileInteraction: () => {},
    getMovementQueue: () => ({ reset: () => {} }),
    isNpc: () => true,
    getId: () => 3567,
  };
  const leader = (x) => ({
    isRegistered: () => true,
    getHitpoints: () => 10,
    getLocation: () => new core.Location(x, 3356, 0),
    getPrivateArea: () => null,
  });
  const first = leader(3115);
  const second = leader(3114);
  Chairs.follow(chair, first);
  const old = Chairs.followTimers.get(chair);
  Chairs.follow(chair, second);
  old.execute.call(old);
  assert.equal(chair.getFollowing(), second, "the new leader stays after the old timer runs");
  assert.notEqual(Chairs.followTimers.get(chair), old, "the new timer owns the chair");
  Chairs.stopFollowing(chair);
});

test("the first-floor chair wakes on plane 1", (t) => {
  const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
  core.RegionManager.loadMapFiles(3106, 3364);
  new NpcSpawnDefinitionLoader().load();
  NpcSpawnDefinitionLoader.activateNear(new core.Location(3106, 3364, 1), 20);
  const chair = core.World.getNpcsNear(new core.Location(3106, 3364, 1), 1)
    .find((npc) => npc.getId() === 3567 && npc.getLocation().getZ() === 1);
  assert.ok(chair, "the first-floor chair is spawned");
  const seen = worldActor(3104, 3364, 1);
  t.after(() => {
    core.World.getPlayers().removes(seen);
    tickManor(2);
  });
  tickManor(1);
  assert.equal(chair.getFollowing(), seen, "a player in its line of sight wakes it");
});

test("the four possessed chairs are spawned in the manor at the captured tiles", () => {
  const spawns = require("../data/definitions/npc-spawns.json");
  const entries = spawns.filter((spawn) => spawn.id === 3567);
  assert.deepEqual(entries.map((spawn) => [spawn.x, spawn.y, spawn.level]).sort(),
    [[3106, 3364, 1], [3117, 3356, 0], [3118, 3356, 0], [3119, 3356, 0]], "the captured chair spawns");
  assert.equal(core.CacheDefinitions.getNpcId("draynor_possesed_chair"), 3567, "the cache's gameval");
  const Chairs = require("../plugins/npcs/PossessedChairs.plugin")._test;
  assert.deepEqual(Chairs.MANOR_CHAIRS.levels, [0, 1], "the chair area wakes both floors");

  // And the real spawn loader puts them in the world at those tiles.
  const { NpcSpawnDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcSpawnDefinitionLoader");
  core.RegionManager.loadMapFiles(3117, 3356);
  core.RegionManager.loadMapFiles(3106, 3364);
  new NpcSpawnDefinitionLoader().load();
  NpcSpawnDefinitionLoader.activateNear(new core.Location(3117, 3356, 0), 20);
  NpcSpawnDefinitionLoader.activateNear(new core.Location(3106, 3364, 1), 20);
  const nearest = (x, y, z) => core.World.getNpcsNear(new core.Location(x, y, z), 2)
    .filter((npc) => npc.getId() === 3567)
    .map((npc) => [npc.getLocation().getX(), npc.getLocation().getY(), npc.getLocation().getZ()])
    .sort();
  assert.deepEqual(nearest(3117, 3356, 0), [[3117, 3356, 0], [3118, 3356, 0], [3119, 3356, 0]],
    "the loader spawns the ground-floor chairs");
  assert.deepEqual(nearest(3106, 3364, 1), [[3106, 3364, 1]], "the loader spawns the first-floor chair");
});
