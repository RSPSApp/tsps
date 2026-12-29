// Run after `yarn build`: node --test tests/multiloc-parent-handlers.test.cjs
//
// The map places a multiloc parent and a click names it, so a handler keyed on the child a player sees never
// fires. Each case is a real packet with the parent's id at the real tile, through the real route. The control
// is the same event with the child's id, which the handler has always answered. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
// The bots rewrite their tracked object index on load, and nothing here needs them.
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2], [3, 0], [0, 3], [-1, -1], [2, 2]];

let core;
let next = 7200;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
});
after(() => PM.emitServerShutdown({}));

function actor(t, at, quest, stage) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("multiloc" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(at);
  p.needsPlacement = false;
  const c = new ClientConnection(channel);
  c.player = p;
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => {
    messages.push(message);
    return p.getPacketSender();
  });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  QuestRuntime.getRegisteredQuests().find((entry) => entry.key === quest).setStage(p, stage);
  return { p, c, messages };
}

async function send(f, packet) {
  await f.c.dispatch([packet]);
  f.c.processTurnPackets();
  for (let i = 0; i < 12; i++) {
    core.TaskManager.processWalkTo(f.p.getIndex());
    f.p.getMovementQueue().process();
    core.TaskManager.process();
  }
}

function spy(t, method) {
  const seen = [];
  const real = PM[method];
  t.mock.method(PM, method, (event, ...rest) => {
    seen.push(event);
    return real.call(PM, event, ...rest);
  });
  return seen;
}

/** Sends the packet from each open side of the tile until the event comes, or none is left. */
async function fromASide(t, seen, { tile, quest, stage, varbits = [], prepare = () => {}, packet }) {
  core.RegionManager.loadMapFiles(tile[0], tile[1]);
  const sides = SIDES.map(([dx, dy]) => new core.Location(tile[0] + dx, tile[1] + dy, tile[2]))
    .filter((location) => !core.RegionManager.blocked(location, null));
  for (const side of sides) {
    const f = actor(t, side, quest, stage);
    for (const [id, value] of varbits) f.p.getPacketSender().sendVarbit(id, value);
    prepare(f);
    const found = MapObjects.getPrivateArea(f.p, packet.objectId ?? packet.id, new core.Location(tile[0], tile[1], tile[2]));
    await send(f, packet);
    t.diagnostic(`from ${side.getX()},${side.getY()}: object ${found ? "found" : "missing"}, events ${seen.length}, said ${f.messages}`);
    if (seen.length) return f;
  }
  assert.fail(`the packet reached no handler from any side of ${tile}`);
}

async function itemOn(t, { quest, stage, stageAfter, item, parent, child, tile, varbits }) {
  const seen = spy(t, "emitItemOnObject");
  const f = await fromASide(t, seen, {
    tile, quest, stage, varbits,
    prepare: (a) => a.p.getInventory().setItem(0, new core.Item(item, 1)),
    packet: { type: "item_on_object", itemId: item, slot: 0, widgetId: 149 << 16, objectId: parent, x: tile[0], y: tile[1] },
  });
  const real = seen[0];
  assert.equal(real.objectId, parent, "the event names the parent");
  const handled = real.handled === true;
  const reached = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === quest).getStage(f.p);
  assert.equal(PM.emitItemOnObject({ ...real, objectId: child, handled: false }), true, "control: the child id is answered");
  assert.equal(handled, true, `the real use of ${parent} is handled`);
  if (stageAfter !== undefined) assert.equal(reached, stageAfter, "and moves the quest on");
}

test("Hand in the Sand: truth serum on Sandy's coffee mug", (t) => itemOn(t, {
  quest: "hand_in_the_sand", stage: 90, item: core.ItemIdentifiers.TRUTH_SERUM,
  parent: 10806, child: 10807, tile: [2789, 3176, 0],
}));

test("Hand in the Sand: the lens on Betty's counter, once she has placed the vial", (t) => itemOn(t, {
  quest: "hand_in_the_sand", stage: 70, item: core.ItemIdentifiers.ROSE_TINTED_LENS,
  parent: 10812, child: 10813, tile: [3013, 3258, 0], varbits: [[1537, 1]],
}));

test("Hand in the Sand: the lens on the counter before she has does nothing", async (t) => {
  const seen = spy(t, "emitItemOnObject");
  const item = core.ItemIdentifiers.ROSE_TINTED_LENS;
  const tile = [3013, 3258, 0];
  await fromASide(t, seen, {
    tile, quest: "hand_in_the_sand", stage: 70,
    prepare: (f) => f.p.getInventory().setItem(0, new core.Item(item, 1)),
    packet: { type: "item_on_object", itemId: item, slot: 0, widgetId: 149 << 16, objectId: 10812, x: tile[0], y: tile[1] },
  });
  assert.notEqual(seen[0].handled, true, "the empty counter isn't Betty's");
});

/** Plays on through message boxes, as a player clicking Continue does. */
async function continueDialogue(f) {
  for (let i = 0; i < 12 && f.p.getDialogueManager().isActive(); i++) {
    await send(f, { type: "dialogue_continue", widgetId: f.p.getPacketSender().chatboxGroupId << 16, childIndex: -1 });
  }
}

test("Hand in the Sand: with the serum made, a real pour takes it and moves the quest to 100", async (t) => {
  const seen = spy(t, "emitItemOnObject");
  const item = core.ItemIdentifiers.TRUTH_SERUM;
  const tile = [2789, 3176, 0];
  const f = await fromASide(t, seen, {
    tile, quest: "hand_in_the_sand", stage: 90,
    prepare: (a) => {
      a.p.setAttribute("quest.hand_in_the_sand.serum", 6);
      a.p.getInventory().setItem(0, new core.Item(item, 1));
    },
    packet: { type: "item_on_object", itemId: item, slot: 0, widgetId: 149 << 16, objectId: 10806, x: tile[0], y: tile[1] },
  });
  assert.equal(seen[0].objectId, 10806, "the event names the parent");
  await continueDialogue(f);
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "hand_in_the_sand");
  assert.equal(quest.getStage(f.p), 100, f.messages.join(" | "));
  assert.equal(f.p.getInventory().getAmount(item), 0, "the serum is gone");
});

test("Hand in the Sand: with the vial down, a real use of the lens makes the serum", async (t) => {
  const seen = spy(t, "emitItemOnObject");
  const I = core.ItemIdentifiers;
  const tile = [3013, 3258, 0];
  const f = await fromASide(t, seen, {
    tile, quest: "hand_in_the_sand", stage: 70, varbits: [[1537, 1]],
    prepare: (a) => {
      a.p.setAttribute("quest.hand_in_the_sand.serum", 4);
      a.p.setAttribute("quest.hand_in_the_sand.counter", true);
      a.p.getInventory().setItem(0, new core.Item(I.ROSE_TINTED_LENS, 1));
    },
    packet: { type: "item_on_object", itemId: I.ROSE_TINTED_LENS, slot: 0, widgetId: 149 << 16, objectId: 10812, x: tile[0], y: tile[1] },
  });
  assert.equal(seen[0].objectId, 10812, "the event names the parent");
  await continueDialogue(f);
  assert.equal(f.p.getAttribute("quest.hand_in_the_sand.serum"), 5, "the serum is made");
  assert.equal(f.p.getInventory().getAmount(I.ROSE_TINTED_LENS), 0, "the lens is gone");
  assert.equal(f.p.getInventory().getAmount(I.TRUTH_SERUM), 1, "and the vial is in hand");
});

test("Making Friends with My Arm: squeezing through the broken fence after the quest", async (t) => {
  const tile = [2866, 3938, 0];
  const seen = spy(t, "emitObjectInteraction");
  const f = await fromASide(t, seen, {
    tile, quest: "making_friends_with_my_arm", stage: 200, varbits: [[6528, 200]],
    packet: { type: "object_option", id: 46815, x: tile[0], y: tile[1], clickType: 1, action: "Squeeze-through" },
  });
  assert.equal(seen[0].objectId, 46815, "the event names the parent");
  assert.equal(seen[0].handled, true, "the real click is handled");
  assert.notDeepEqual([f.p.getLocation().getX(), f.p.getLocation().getY()], tile.slice(0, 2), "and moves the player");
});

test("Enakhra's Lament: the sandstone base on the flat ground", (t) => itemOn(t, {
  quest: "enakhras_lament", stage: 3, stageAfter: 4, item: core.ItemIdentifiers.SANDSTONE_BASE,
  parent: 10952, child: 10954, tile: [3189, 2925, 0], varbits: [[1593, 0]],
}));

test("Enakhra's Lament: the sandstone body on the statue once the base is down", (t) => itemOn(t, {
  quest: "enakhras_lament", stage: 6, stageAfter: 7, item: core.ItemIdentifiers.SANDSTONE_BODY,
  parent: 10952, child: 10955, tile: [3189, 2925, 0], varbits: [[1593, 1]],
}));

test("Larry's transformed boat takes the Weiss option to the Weiss coast", async (t) => {
  const tile = [2708, 3732, 0];
  const seen = spy(t, "emitObjectInteraction");
  const f = await fromASide(t, seen, {
    tile, quest: "making_friends_with_my_arm", stage: 200, varbits: [[6528, 200]],
    packet: { type: "object_option", id: 21176, x: tile[0], y: tile[1], clickType: 3, action: "Weiss" },
  });
  assert.equal(seen[0].handled, true, "the real Weiss option is handled");
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2849, 3968, 0]);
});

test("Larry's transformed boat offers a voyage to the iceberg", async (t) => {
  const tile = [2708, 3732, 0];
  const seen = spy(t, "emitObjectInteraction");
  const f = await fromASide(t, seen, {
    tile, quest: "making_friends_with_my_arm", stage: 200, varbits: [[6528, 200]],
    packet: { type: "object_option", id: 21176, x: tile[0], y: tile[1], clickType: 2, action: "Iceberg" },
  });
  assert.equal(seen[0].handled, true, "the real Iceberg option is handled");
  assert.equal(f.p.getDialogueManager().isActive(), true, "Larry speaks before sailing");
  await continueDialogue(f);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2660, 3989, 1]);
});

test("the boat at Weiss returns to the coast near Rellekka: Larry's boat ride and the pier", async (t) => {
  const tile = [2843, 3967, 0];
  const seen = spy(t, "emitObjectInteraction");
  const opened = [];
  const f = await fromASide(t, seen, {
    tile, quest: "making_friends_with_my_arm", stage: 200,
    prepare: (a) => {
      const sender = a.p.getPacketSender();
      const sendSubInterface = sender.sendSubInterface.bind(sender);
      t.mock.method(sender, "sendSubInterface", (uid, id, ...rest) => (opened.push(id), sendSubInterface(uid, id, ...rest)));
    },
    packet: { type: "object_option", id: 21177, x: tile[0], y: tile[1], clickType: 1, action: "Travel" },
  });
  assert.equal(seen[0].handled, true);
  // rsprox 227/910597 ticks 21746-21757: the ship under the my2arm_boatride overlay, then arrival at (2706, 3735).
  assert.ok(opened.includes(110), `Larry's boat ride (my2arm_boatride) opened: ${opened}`);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2706, 3735, 0]);
});

test("the original Rellekka coastal boat still travels to the iceberg", async (t) => {
  const tile = [2708, 3732, 0];
  const seen = spy(t, "emitObjectInteraction");
  const f = await fromASide(t, seen, {
    tile, quest: "making_friends_with_my_arm", stage: 0, varbits: [[6528, 0]],
    // Since the Cold War rebuild (7240476753) the boat to the iceberg answers a player who has started Cold War, as the capture shows.
    prepare: (a) => QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "cold_war").setStage(a.p, 5),
    packet: { type: "object_option", id: 21176, x: tile[0], y: tile[1], clickType: 1, action: "Travel" },
  });
  assert.equal(seen[0].handled, true);
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2660, 3989, 1]);
});

test("the Weiss option works as soon as the first coast arrival unlocks the boat", async (t) => {
  const tile = [2708, 3732, 0];
  const seen = spy(t, "emitObjectInteraction");
  const f = await fromASide(t, seen, {
    tile, quest: "making_friends_with_my_arm", stage: 35, varbits: [[6528, 35]],
    packet: { type: "object_option", id: 21176, x: tile[0], y: tile[1], clickType: 3, action: "Weiss" },
  });
  assert.equal(seen[0].handled, true);
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.deepEqual([f.p.getLocation().getX(), f.p.getLocation().getY(), f.p.getLocation().getZ()], [2849, 3968, 0]);
});

test("Larry's boat handlers yield an unrelated location with the same visible definition", (t) => {
  const f = actor(t, new core.Location(3000, 3000, 0), "making_friends_with_my_arm", 200);
  const definition = core.ObjectDefinition.forId(33182);
  for (const clickType of [2, 3]) {
    const event = { player: f.p, objectId: 33182, object: { getDefinition: () => definition },
      definition, location: { x: 3001, y: 3000, z: 0 }, clickType, handled: false };
    assert.equal(PM.emitObjectInteraction(event), false);
    assert.equal(f.p.getDialogueManager().isActive(), false);
  }
});

test("Larry's iceberg option can use each recorded opening line", async (t) => {
  const cases = [
    [0, "Did I ever tell you about this one time..."],
    [0.5, "On the way I'll tell you how I got this great rucksack. I had this paper hat lying around..."],
    [0.99, "On the way I'll tell you how I learned to teleport. Well, this one time I got stuck in a wall..."],
  ];
  const random = t.mock.method(Math, "random", () => 0);
  const seen = spy(t, "emitObjectInteraction");
  const tile = [2708, 3732, 0];
  for (const [roll, line] of cases) {
    random.mock.mockImplementation(() => roll);
    seen.length = 0;
    const f = await fromASide(t, seen, {
      tile, quest: "making_friends_with_my_arm", stage: 200, varbits: [[6528, 200]],
      packet: { type: "object_option", id: 21176, x: tile[0], y: tile[1], clickType: 2, action: "Iceberg" },
    });
    assert.equal(f.p.getDialogueManager().getCurrent()?.getText(), line);
  }
});


// The Path of Glouphrie's heavy door (#8318): the map places multiloc 49909 twice, and varbit 15288 shows
// Peek (49600) up to 46 and Open (49599) from 47 on.
const HEAVY_DOOR = 49909;
const HEAVY_DOOR_TILES = [[1521, 4319, 1], [1393, 4383, 1]];

async function clickHeavyDoor(t, tile, stage, action) {
  const seen = spy(t, "emitObjectInteraction");
  const f = await fromASide(t, seen, {
    tile, quest: "the_path_of_glouphrie", stage,
    packet: { type: "object_option", id: HEAVY_DOOR, x: tile[0], y: tile[1], clickType: 1, action },
  });
  assert.equal(seen[0].objectId, HEAVY_DOOR, "the event names the parent");
  assert.equal(seen[0].option, action.toLowerCase(), "and the door shows its option");
  assert.equal(seen[0].handled, true, "the real click is handled");
  return f;
}

function assertFinalCutscene(f) {
  assert.equal(f.p.getDialogueManager().getCurrent()?.getText(), "So, how did you get this ropey old job then, Seventy Two?");
}

for (const tile of HEAVY_DOOR_TILES) {
  test(`The Path of Glouphrie: peeking at the heavy door at ${tile} before the terrorbirds are dead`, async (t) => {
    const f = await clickHeavyDoor(t, tile, 44, "Peek");
    assert.deepEqual(f.messages, ["You can hear muffled squawking beyond the heavy door."]);
    assert.equal(f.p.getDialogueManager().isActive(), false);
  });

  test(`The Path of Glouphrie: peeking at the heavy door at ${tile} once they are starts the final cutscene`, async (t) => {
    assertFinalCutscene(await clickHeavyDoor(t, tile, 46, "Peek"));
  });

  test(`The Path of Glouphrie: the heavy door at ${tile} replays the conversation until the quest is complete`, async (t) => {
    assertFinalCutscene(await clickHeavyDoor(t, tile, 48, "Open"));
  });

  test(`The Path of Glouphrie: the heavy door at ${tile} is not a Warriors' Guild door after the quest`, async (t) => {
    const f = await clickHeavyDoor(t, tile, 50, "Open");
    assert.deepEqual(f.messages, [], "the guild's door always says something");
    assert.equal(f.p.getDialogueManager().isActive(), false);
  });
}

test("The Path of Glouphrie: the heavy door stays the map's own, so each player sees their own stage", (t) => {
  const [x, y, z] = HEAVY_DOOR_TILES[0];
  const at = new core.Location(x, y, z);
  core.RegionManager.loadMapFiles(x, y);
  const players = [[46, 49600], [48, 49599], [50, 49599], [44, 49600]].map(([stage, child]) => {
    const { p } = actor(t, new core.Location(x - 1, y, z), "the_path_of_glouphrie", stage);
    PM.emitPlayerLogin({ player: p, username: p.getUsername() });
    return { p, stage, child };
  });
  // Stage 44's own option-less door (the fight) is that player's alone.
  assert.deepEqual((core.ObjectManager.objectsAt(at) ?? []).filter((object) => !object.getOwner()).map((object) => object.getId()), [], "no copy replaces it");
  for (const { p, stage, child } of players) {
    assert.equal(MapObjects.get(HEAVY_DOOR, at, null)?.getId(), HEAVY_DOOR, "the shared door still stands");
    if (stage === 44) {
      // rsprox 226/1694 tick 4075: the fight replaces the map door with the option-less door.
      assert.ok(MapObjects.getPrivateArea(p, HEAVY_DOOR, at) === null);
      assert.ok(MapObjects.getPrivateArea(p, child, at) === null);
      assert.equal(MapObjects.getPrivateArea(p, 49601, at)?.getId(), 49601);
    } else {
      assert.equal(MapObjects.getPrivateArea(p, HEAVY_DOOR, at)?.getId(), HEAVY_DOOR, `stage ${stage}`);
      assert.ok(MapObjects.getPrivateArea(p, 49601, at) === null);
    }
    assert.equal(core.ObjectDefinition.forPlayer(HEAVY_DOOR, p).id, child, `stage ${stage}`);
  }
});

test("Warriors' Guild: both of its own heavy doors still answer Open", async (t) => {
  for (const [id, y] of [[15658, 3552], [15660, 3551]]) {
    const seen = spy(t, "emitObjectInteraction");
    const f = await fromASide(t, seen, {
      tile: [2852, y, 1], quest: "the_path_of_glouphrie", stage: 0,
      packet: { type: "object_option", id, x: 2852, y, clickType: 1, action: "Open" },
    });
    assert.deepEqual(f.messages, ["You need a Strength level of 50 to open this door."]);
  }
});


/** Ordinary browser loc packets name the placed parent, including owner-only multilocs. */
function ownedBookshelf(t, x = 1461, standX = 1462) {
  const f = actor(t, new core.Location(standX, 9331, 0), "death_on_the_isle", 36);
  f.p.getSession().setPlayer(f.p);
  f.p.getSession().setTurnPacketProcessor(() => f.c.processTurnPackets());
  f.p.setLongUsername(core.Misc.stringToLongBigInt(f.p.getUsername()));
  f.p.setAttribute("bot-skip-persistence", true);
  f.p.setRegistered(false);
  assert.equal(core.World.getPlayers().add(f.p), true);
  f.p.needsPlacement = false; // Complete the fixture's login placement AFTER onAdd/onLogin.
  t.after(() => core.World.getPlayers().remove(f.p));
  const at = new core.Location(x, 9331, 0);
  core.RegionManager.loadMapFiles(x, 9331);
  assert.equal(core.RegionManager.blocked(f.p.getLocation(), null), false, "natural front tile is walkable");
  const child = core.ObjectDefinition.forPlayer(54734, f.p);
  assert.equal(child.id, 54726);
  const shelf = MapObjects.getPrivateArea(f.p, child.id, at);
  assert.ok(shelf, "quest stage synchronizes the actual owned shelf");
  assert.equal(shelf.getId(), 54734);
  assert.equal(shelf.getOwner(), f.p);
  const click = async (id = 54734) => {
    await f.c.dispatch([{type: "object_option", id, x, y: 9331, clickType: 1}]);
    for (let i = 0; i < 3; i++) core.World.process();
  };
  return {...f, at, shelf, click};
}

test("an owned bookshelf's actual base-ID packet reaches Search, with a working child-ID control", async (t) => {
  const key = "quest.death_on_the_isle.backstage.bookshelf";
  const control = ownedBookshelf(t);
  await control.click(54726);
  assert.equal(control.p.getAttribute(key), true, "positive control: ordinary child packet reaches the quest handler");
  assert.equal(control.p.getPacketSender().getVarbit(11250), 1);
  const actual = ownedBookshelf(t, 1458, 1457);
  await actual.click();
  assert.equal(actual.p.getAttribute(key), true, "the browser's placed parent ID must reach the same Search handler");
});


test("both owned bookshelf fronts accept the base and only their active child across Search", async (t) => {
  for (const [x, stand] of [[1461, 1462], [1458, 1457]]) {
    const f = ownedBookshelf(t, x, stand);
    assert.equal(MapObjects.getPrivateArea(f.p, 54734, f.at), f.shelf);
    assert.equal(MapObjects.getPrivateArea(f.p, 54726, f.at), f.shelf);
    await f.click();
    assert.equal(f.p.getAttribute("quest.death_on_the_isle.backstage.bookshelf"), true);
    assert.equal(core.ObjectDefinition.forPlayer(54734, f.p).id, 54727);
    assert.equal(MapObjects.getPrivateArea(f.p, 54726, f.at), null, "previous closed child is stale");
    assert.equal(MapObjects.getPrivateArea(f.p, 54727, f.at), f.shelf);
    await f.click(54727);
    assert.equal(MapObjects.getPrivateArea(f.p, 54734, f.at), f.shelf, "base still works after the morph");
  }
});

test("owned bookshelf lookup does not leak another player's copy or revive a removed shelf", async (t) => {
  const owner = ownedBookshelf(t);
  const other = ownedBookshelf(t, 1458, 1457);
  const quest = QuestRuntime.getRegisteredQuests().find(entry => entry.key === "death_on_the_isle");
  quest.setStage(other.p, 0); // No searchable owner copy for this character.
  assert.equal(MapObjects.getPrivateArea(other.p, 54734, owner.at), null);
  assert.equal(MapObjects.getPrivateArea(other.p, 54726, owner.at), null);
  core.ObjectManager.deregister(owner.shelf, true);
  assert.equal(MapObjects.getPrivateArea(owner.p, 54734, owner.at), null);
  assert.equal(MapObjects.stillStands(owner.p, 54734, owner.at, owner.shelf), false);
  await owner.click();
  assert.notEqual(owner.p.getAttribute("quest.death_on_the_isle.backstage.bookshelf"), true);
});

test("a hidden owned form remains absent even when the packet names its placed base", (t) => {
  const f = ownedBookshelf(t);
  const resolve = core.ObjectDefinition.forPlayer.bind(core.ObjectDefinition);
  // Isolate the resolver's hidden/null result: the lookup must not let base-ID matching bypass it.
  t.mock.method(core.ObjectDefinition, "forPlayer", (id, player) =>
    id === 54734 && player === f.p ? null : resolve(id, player));
  assert.equal(MapObjects.getPrivateArea(f.p, 54734, f.at), null);
  assert.equal(MapObjects.getPrivateArea(f.p, 54726, f.at), null);
});

test("ordinary Search advances the final backstage clue and logout reconstructs only the current shelf", async (t) => {
  const f = ownedBookshelf(t);
  const quest = QuestRuntime.getRegisteredQuests().find(entry => entry.key === "death_on_the_isle");
  f.p.setAttribute("quest.death_on_the_isle.backstage.clothing", true);
  f.p.setAttribute("quest.death_on_the_isle.backstage.poison", true);
  for (const clue of ["bookshelf", "clothing", "poison", "actors"]) {
    f.p.setAttribute(`quest.death_on_the_isle.chat.${clue}`, true);
  }
  quest.setStage(f.p, 38);
  await f.click();
  assert.equal(quest.getStage(f.p), 40, "the genuine bookshelf action completes the three-clue step");
  assert.equal(MapObjects.getPrivateArea(f.p, 54734, f.at), null, "clue copy reverts outside the stage range");
  PM.emitPlayerLogout({player: f.p, username: f.p.getUsername()});
  assert.equal(MapObjects.getPrivateArea(f.p, 54734, f.at), null);
  PM.emitPlayerLogin({player: f.p, username: f.p.getUsername()});
  assert.equal(quest.getStage(f.p), 40);
  assert.equal(MapObjects.getPrivateArea(f.p, 54734, f.at), null, "no obsolete clue copy returns on login");
});
