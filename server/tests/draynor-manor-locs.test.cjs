// Run after `yarn build`: node --test tests/draynor-manor-locs.test.cjs
//
// Draynor Manor's haunted scenery (bug reports 2026-12-05): the wardrobe, the whistle-room door,
// the front doors, the back door, the secret bookcases, the secret-room lever, the puzzle ladders
// and the crypt stairs. Every test drives the real producer (ObjectActionPacketListener for the
// clicks, emitItemOnObject for the key on the closet door), the real plugins, the real map and
// the real task/movement ticks.
//
// Sources: OSRS Wiki Wardrobe (skeleton, cobweb) (Open/Close/Search, 1/21 skeleton, Mod Ash) and
// the captured closet door + secret-room lever (rsprox 106205 [12159]-[12160] and
// [12004]-[12008], docs/quests/ernest-the-chicken/README.md).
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
  CRYPT_STAIRS_DOWN: 2616,
  CRYPT_STAIRS_UP: 2617,
};
const INVISWALL = 38848;
/** The captured closet door's open leaf (draynorpanelleddoor_inactive). */
const PANELLED_OPEN = 11445;
const KEY = 275; // ItemIdentifiers.KEY, Ernest the Chicken's small key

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
  const sentObjects = [];
  const sender = player.getPacketSender();
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  const sendSound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay) => { sounds.push([id, loops, delay]); return sendSound(id, loops, delay); };
  const sendObject = sender.sendObject.bind(sender);
  sender.sendObject = (object) => { sentObjects.push(object.getId?.() ?? object.id); return sendObject(object); };
  const perform = player.performAnimation.bind(player);
  player.performAnimation = (animation) => {
    animations.push(animation.getId?.() ?? animation.id);
    return perform(animation);
  };
  players.push(player);
  return { player, messages, animations, sounds, sentObjects };
}

function tick(count = 1) {
  for (let i = 0; i < count; i++) {
    for (const player of players) {
      player.getMovementQueue().process();
      core.TaskManager.processWalkTo(player.getIndex());
    }
    core.TaskManager.process();
  }
}

function click(player, id, x, y, option = 1) {
  new ObjectActionPacketListener().executeAction(player, id, x, y, option);
}

/** The loc ids standing on a tile, as every player sees them. */
function idsAt(x, y, z) {
  core.RegionManager.loadMapFiles(x, y);
  return (core.MapObjects.mapObjects.get(core.MapObjects.getHash(x, y, z)) ?? []).map((object) => object.getId());
}

const at = (player) => [player.getLocation().getX(), player.getLocation().getY(), player.getLocation().getZ()];
const has = (ids, id) => ids.includes(id);

function until(condition, limit = 10) {
  for (let i = 0; i < limit && !condition(); i++) tick();
  return condition();
}

// ---------------------------------------------------------------------------
// Wardrobe (bug report 2026-12-05-005853)
// ---------------------------------------------------------------------------

test("the wardrobe opens, shows its skeleton one time in 21, and closes again", (t) => {
  const rng = t.mock.method(core.Misc, "getRandom", () => 10); // 10 is not 0: empty
  const { player } = actor(3111, 3360, 2);
  click(player, O.WARDROBE, 3112, 3360);
  assert.ok(until(() => has(idsAt(3112, 3360, 2), O.WARDROBE_OPEN)), "the closed wardrobe becomes its open leaf");
  assert.ok(!has(idsAt(3112, 3360, 2), O.WARDROBE), "the closed loc is gone while it is open");

  click(player, O.WARDROBE_OPEN, 3112, 3360, 3); // Close
  assert.ok(until(() => has(idsAt(3112, 3360, 2), O.WARDROBE)), "Close puts the closed wardrobe back");

  rng.mock.mockImplementation(() => 0); // 0: the 1/21 skeleton
  click(player, O.WARDROBE, 3112, 3360);
  assert.ok(until(() => has(idsAt(3112, 3360, 2), O.WARDROBE_SKELETON)), "one in 21 opens the skeleton wardrobe");
});

test("the skeleton wardrobe's Search gives the Wiki's line", (t) => {
  t.mock.method(core.Misc, "getRandom", () => 0);
  const { player, messages } = actor(3111, 3360, 2);
  click(player, O.WARDROBE, 3112, 3360);
  assert.ok(until(() => has(idsAt(3112, 3360, 2), O.WARDROBE_SKELETON)));
  click(player, O.WARDROBE_SKELETON, 3112, 3360, 2); // Search
  assert.ok(until(() => messages.length > 0), "Search answers");
  assert.deepEqual(messages, ["Eek! There's a skeleton in there!"]);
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
});

// ---------------------------------------------------------------------------
// The haunted doors and bookcases (bug reports 2026-12-05-010215, -014248, -014424,
// -014521, -014730, -014915, -015528)
// ---------------------------------------------------------------------------

test("the whistle-room door opens for two ticks and walks the player through, both ways", () => {
  const down = actor(3106, 3361, 2);
  click(down.player, O.WHISTLE_DOOR, 3106, 3361);
  assert.ok(until(() => has(idsAt(3106, 3361, 2), INVISWALL)), "the doorway is held while the door is open");
  assert.ok(has(idsAt(3106, 3362, 2), PANELLED_OPEN), "the open leaf stands past the edge");
  assert.ok(until(() => at(down.player)[1] === 3362), "the player ends on the other side");
  assert.deepEqual(at(down.player), [3106, 3362, 2]);
  tick(2);
  assert.ok(has(idsAt(3106, 3361, 2), O.WHISTLE_DOOR), "the door is back two ticks later");

  tick(4);
  const up = actor(3106, 3362, 2);
  click(up.player, O.WHISTLE_DOOR, 3106, 3361);
  assert.ok(until(() => at(up.player)[1] === 3360), "and back through the other way");
  assert.deepEqual(at(up.player), [3106, 3360, 2]);
});

for (const id of [O.LARGE_DOOR_L, O.LARGE_DOOR_R]) {
  test(`the large door ${id} opens for two ticks and walks the player inside`, () => {
    const x = id === O.LARGE_DOOR_L ? 3108 : 3109;
    const { player, messages } = actor(x, 3352, 0);
    click(player, id, x, 3353);
    assert.ok(until(() => has(idsAt(x, 3353, 0), INVISWALL)), "the doorway is held by the blocker");
    assert.deepEqual(messages, ["The doors slam shut behind you."]);
    assert.ok(until(() => at(player)[1] === 3354), "the player is walked inside");
    assert.deepEqual(at(player), [x, 3354, 0]);
    tick(2);
    assert.ok(has(idsAt(x, 3353, 0), id), "the door is back two ticks later");
  });
}

test("a diagonal approach to the front doors still walks the player inside", () => {
  // Clicked from 3109,3352, diagonally south-east of the left leaf at 3108,3353.
  const { player } = actor(3109, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => at(player)[1] === 3354), `diagonal entry crosses the doorway, at ${at(player)}`);
  assert.deepEqual(at(player), [3108, 3354, 0]);
});

test("a bystander is neither moved nor able to follow the opener through the held doorway", () => {
  const first = actor(3123, 3360, 0);
  const second = actor(3123, 3362, 0);
  click(first.player, O.BACK_DOOR, 3123, 3361);
  assert.ok(until(() => has(idsAt(3123, 3361, 0), INVISWALL)), "the first player opens it");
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
  assert.deepEqual(at(player), [3108, 3354, 0]);
  tick(2);
  assert.ok(has(idsAt(3108, 3353, 0), O.LARGE_DOOR_L), "the door is back");
});

test("dying mid-crossing still puts the door back", () => {
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => has(idsAt(3108, 3353, 0), INVISWALL)), "the door is open");
  player.setHitpoints(0);
  tick(4);
  assert.ok(has(idsAt(3108, 3353, 0), O.LARGE_DOOR_L), "the closed door is back after death");
});

test("logging out mid-crossing leaves the door closed again", () => {
  const { player } = actor(3108, 3352, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => has(idsAt(3108, 3353, 0), INVISWALL)), "the door is open");
  player.setRegistered(false);
  core.TaskManager.cancelTasks(player.getIndex());
  tick(4);
  assert.ok(has(idsAt(3108, 3353, 0), O.LARGE_DOOR_L), "the closed door is back after the logout");
});

test("the large doors still refuse from inside, as the Wiki says they lock behind you", () => {
  const { player, messages } = actor(3108, 3354, 0);
  click(player, O.LARGE_DOOR_L, 3108, 3353);
  assert.ok(until(() => messages.length > 0), "the door answers");
  assert.deepEqual(messages, ["The doors won't open."]);
  assert.deepEqual(at(player), [3108, 3354, 0], "the player does not move");
});

test("the back door opens for two ticks and walks the player through, both ways", () => {
  const out = actor(3123, 3360, 0);
  click(out.player, O.BACK_DOOR, 3123, 3361);
  assert.ok(until(() => at(out.player)[1] === 3362), "outside to inside");
  assert.deepEqual(at(out.player), [3123, 3362, 0]);
  assert.ok(has(idsAt(3123, 3361, 0), INVISWALL));
  tick(2);
  assert.ok(has(idsAt(3123, 3361, 0), O.BACK_DOOR), "the door is back");

  tick(4);
  const back = actor(3123, 3362, 0);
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
  assert.ok(has(idsAt(3107, 3367, 0), O.CLOSET_DOOR), "the door stays shut");

  const inside = actor(3108, 3367, 0, { items: [KEY] });
  click(inside.player, O.CLOSET_DOOR, 3107, 3367);
  assert.ok(until(() => has(idsAt(3107, 3367, 0), INVISWALL)), "the captured inviswall holds the doorway");
  assert.deepEqual(inside.messages, ["You unlock the door."]);
  assert.deepEqual(inside.sounds.slice(0, 2), [[2419, 1, 0], [58, 1, 0]], "unlock, then the door opens");
  assert.ok(has(idsAt(3108, 3367, 0), PANELLED_OPEN), "the captured open leaf appears east");
  assert.ok(until(() => at(inside.player)[0] === 3106), "the player is walked through to the room");
  assert.deepEqual(at(inside.player), [3106, 3367, 0]);
  tick(2);
  assert.ok(has(idsAt(3107, 3367, 0), O.CLOSET_DOOR), "the door is back two ticks later");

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
  PluginManager.emitItemOnObject({ player, object: door, objectId: O.CLOSET_DOOR, itemId: KEY, handled: false });
  assert.ok(until(() => has(idsAt(3107, 3367, 0), INVISWALL)), "the door opens for two ticks");
  assert.deepEqual(messages, ["You unlock the door."]);
  assert.ok(until(() => at(player)[0] === 3106), "the player is walked into the room");
});

for (const [id, y] of [[O.BOOKCASE_L, 3358], [O.BOOKCASE_R, 3359]]) {
  test(`the bookcase ${id} moves aside for two ticks and walks the player into the secret room`, () => {
    const { player, messages, sounds } = actor(3098, y, 0);
    click(player, id, 3097, y);
    assert.ok(until(() => has(idsAt(3097, y, 0), O.BOOKCASE_OPEN)), "the bookcase is slid aside");
    assert.deepEqual(messages, ["You've found a secret door!"]);
    assert.deepEqual(sounds, [[54, 1, 0]], "the search sound");
    assert.ok(until(() => at(player)[0] === 3096), "the player is walked inside");
    assert.deepEqual(at(player), [3096, y, 0]);
    tick(2);
    assert.ok(has(idsAt(3097, y, 0), id), "the bookcase is back two ticks later");
  });
}

test("the secret-room lever steps the player out at +2 and through the bookcase at +4", () => {
  const { player, messages, animations, sounds, sentObjects } = actor(3096, 3357, 0);
  // The handler runs a tick after the click; the captured steps are +2 and +4 from the click.
  click(player, O.LEVER, 3096, 3357);
  assert.ok(until(() => messages.length > 0), "the lever answers");
  assert.deepEqual(messages, ["The lever opens the secret door!"]);
  assert.ok(animations.includes(834), "the lever is pulled");
  assert.ok(sentObjects.includes(O.LEVER_DOWN), "the lever is shown down (161) to the player");
  assert.deepEqual(sounds[0], [2400, 1, 0], "the lever's click");

  tick(1);
  assert.deepEqual(at(player), [3096, 3358, 0], "the player steps out under the lever at +2");

  tick(2);
  assert.deepEqual(at(player), [3098, 3358, 0], "the player leaves through the bookcase at +4");
  assert.ok(sounds.some(([id]) => id === 42), "the bookcase's sound 42 plays");
  assert.ok(sentObjects.includes(O.LEVER), "the lever is shown up again");
});

// ---------------------------------------------------------------------------
// The puzzle ladders (bug report 2026-12-05-013446)
// ---------------------------------------------------------------------------

test("the puzzle ladders land on the tile south of the destination ladder", () => {
  const down = actor(3116, 9754, 0);
  click(down.player, O.LADDER_UP, 3117, 9754);
  assert.ok(until(() => at(down.player)[1] === 3361), `climbed up to the secret room, at ${at(down.player)}`);
  assert.deepEqual(at(down.player), [3092, 3361, 0], "south of ladder 133 at 3092,3362");

  tick(4);
  const up = actor(3092, 3361, 0);
  click(up.player, O.LADDER_DOWN, 3092, 3362);
  assert.ok(until(() => at(up.player)[1] === 9753), `climbed down to the basement, at ${at(up.player)}`);
  assert.deepEqual(at(up.player), [3117, 9753, 0], "south of ladder 132 at 3117,9754");
});

// ---------------------------------------------------------------------------
// The Vampyre Slayer crypt stairs (bug report 2026-12-05-015255)
// ---------------------------------------------------------------------------

test("the crypt stairs move the player without playing a climb animation", () => {
  const down = actor(3116, 3356, 0);
  click(down.player, O.CRYPT_STAIRS_DOWN, 3115, 3357);
  assert.ok(until(() => at(down.player)[2] === 0 && at(down.player)[1] > 9000), `down into the crypt, at ${at(down.player)}`);
  assert.deepEqual(at(down.player), [3078, 9771, 0], "keeps the column climbed from, clear of the candles");
  assert.ok(!down.animations.some((id) => id === 827 || id === 828), `no climb animation (${down.animations})`);

  tick(4);
  const up = actor(3078, 9771, 0);
  click(up.player, O.CRYPT_STAIRS_UP, 3077, 9768);
  assert.ok(until(() => at(up.player)[2] === 0 && at(up.player)[1] < 9000), `up into the manor, at ${at(up.player)}`);
  assert.deepEqual(at(up.player), [3116, 3356, 0], "the same column, out of the crypt");
  assert.ok(!up.animations.some((id) => id === 827 || id === 828), `no climb animation (${up.animations})`);
});
