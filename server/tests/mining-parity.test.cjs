// From server/: node --test tests/mining-parity.test.cjs (after yarn build).
// Mining a rock as live OSRS does it: rsprox recordings 3139 and 3182 (iron), 1105/3280 (mithril),
// 73 (no pickaxe), 403 (a gem), and the Wiki rock pages (level, XP, respawn, success chart), Pickaxe
// (ticks between rolls), Skilling success rate and Template:MiningPreGemDropTable.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
const { Dialogue } = require("../dist/game/model/dialogues/entries/Dialogue");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { GameObject } = require("../dist/game/entity/impl/object/GameObject");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { ItemIds } = require("../dist/util/IdEnums");

const core = PluginManager.getCoreApi();
const MINING_PLUGIN = require.resolve("../plugins/skills/Mining.plugin");
const CALCIFIED_WATER = require.resolve("../plugins/skills/mining/CalcifiedWater.Mining");
let Mining = require(MINING_PLUGIN);

const MINING_SUCCESS_SOUND = 3600;
const SMELT_SOUND = 2725;
const RESPAWN_TIMER_SCRIPT = 5474;
const ORE_MINED_VARP = 4526; // tracking_ore_mined
const RESET_ANIMATION = core.Animation.DEFAULT_RESET_ANIMATION.getId();
const noop = () => {};

/** Exercise guild guards through the real generic door/ladder handlers and cache map. */
function guildVisitor(x, y, current = 60, members = true) {
  const hooks = new Map(), interactions = new Map(), tasks = [], packets = [], messages = [], boxes = [];
  const guildCore = { ...core, TaskManager: { submit: task => tasks.push(task) },
    WorldDefinition: { ...core.WorldDefinition, isMembersWorld: () => members } };
  const api = new Proxy({ core: guildCore, getTaskManager: () => guildCore.TaskManager,
    onCustomEvent(name, handler) {
      if (!hooks.has(name)) hooks.set(name, []);
      hooks.get(name).push(handler);
    },
    emitCustomEvent(name, event) { for (const handler of hooks.get(name) ?? []) handler(event); },
    onObjectInteraction(name, handlers) { interactions.set(name, handlers); },
  }, { get: (target, key) => target[key] ?? noop });
  require("../plugins/areas/MiningGuild.plugin").register(api);
  require("../plugins/objects/Doors.plugin").register(api);
  require("../plugins/objects/Ladders.plugin").register(api);
  const player = new Player(new BotPlayerSession());
  player.setUsername("guildcheck");
  player.setRegistered(true);
  player.setLocation(new core.Location(x, y, 0));
  player.getSkillManager().setMaxLevel(core.Skill.MINING, 59);
  player.getSkillManager().setCurrentLevel(core.Skill.MINING, current);
  player.sendMessage = message => messages.push(message);
  // A box logs its own chat line as it opens, as the real one does.
  player.getDialogueManager = () => ({ startDialogues: chain => { for (const d of chain.getDialogues().values()) { Dialogue.sendBoxChatLine(player, d.getText()); boxes.push(d.getText()); } } });
  player.getPacketSender = () => new Proxy({
    sendObjectRemoval: object => packets.push(["remove", object]),
    sendObject: object => packets.push(["restore", object]),
    sendSound: (id, loops, delay) => packets.push(["sound", id, loops, delay]),
    sendTypedMessage: (type, text) => messages.push([type, text]),
  }, { get: (target, key) => target[key] ?? noop });
  function click(object, option) {
    const location = object.getLocation(), definition = object.getDefinition();
    return interactions.get(definition.getName())[option]({ player, object, objectId: object.getId(),
      definition, location: { x: location.getX(), y: location.getY(), z: location.getZ() }, clickType: 1 });
  }
  function finish() {
    for (let tick = 0; tick < 8; tick++) {
      player.getMovementQueue().process();
      for (const task of [...tasks]) task.execute();
    }
  }
  return { player, click, finish, tasks, packets, messages, boxes };
}

function guildObject(x, y, name) {
  core.RegionManager.loadMapFiles(x, y);
  const object = (MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? [])
    .find(object => object.getId() === core.CacheDefinitions.getLocId(name));
  assert.ok(object, `${name} at ${x},${y} must exist in the active cache`);
  return object;
}

test("Mining Guild: all four surface ladders require 60 current Mining, and boosts count", () => {
  core.RegionManager.init();
  for (const [x, y] of [[3018, 3339], [3019, 3338], [3019, 3340], [3020, 3339]]) {
    const ladder = guildObject(x, y, "mguild_ladder");
    const low = guildVisitor(x, y, 59);
    low.click(ladder, "Climb-down");
    assert.equal(low.tasks.length, 0, "under-level entry never reaches the generic climb");
    // 234/03285:506107: a mesbox chat line and the box, the same tick.
    assert.deepEqual(low.messages, [[core.ChatType.MESBOX, "You need a Mining level of 60 to access the Mining Guild."]]);
    assert.deepEqual(low.boxes, ["You need a Mining level of 60 to access the Mining Guild."]);
    const boosted = guildVisitor(x, y, 60);
    boosted.click(ladder, "Climb-down");
    assert.ok(boosted.tasks.length > 0, "59 base boosted to 60 may climb");
    boosted.finish();
    assert.ok(boosted.player.getLocation().getY() >= 9700, "the real cache link enters the mine");

    const exit = guildVisitor(x, y + 6400, 1);
    exit.click(guildObject(x, y + 6400, "ladder_from_cellar"), "Climb-up");
    exit.finish();
    assert.ok(exit.player.getLocation().getY() < 4000, "a drained player can always climb out");
  }
});

test("Mining Guild: outer and both members doors check entry, cross, and restore the closed wall", (t) => {
  const locsAt = (x, y) => (MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? []);
  for (const [x, y, name] of [[3046, 9756, "mguild_door"], [3019, 9732, "mguild_door_inner1"], [3043, 9729, "mguild_door_inner2"]]) {
    const door = guildObject(x, y, name);
    assert.equal(door.getFace(), 1, "the cached doorway faces north");
    const low = guildVisitor(x, y + 1, 59);
    low.click(door, "Open");
    assert.equal(low.tasks.length, 0);
    assert.equal(low.packets.length, 0);
    // 234/03285:506107: a mesbox chat line and the box, the same tick.
    assert.deepEqual(low.messages, [[core.ChatType.MESBOX, "You need a Mining level of 60 to access the Mining Guild."]]);
    assert.deepEqual(low.boxes, ["You need a Mining level of 60 to access the Mining Guild."]);
    assert.ok(locsAt(x, y).includes(door), "a refused click leaves the door shut");

    // 233/03241.txt tick 12674 (and a distant observer's ticks 13489, 13847): the shared world gets
    // inviswall on the doorway and inactivepoordoor quarter-turned north, so everyone in view sees it.
    const registered = [], deregistered = [];
    const { register: realRegister, deregister: realDeregister } = core.ObjectManager;
    const register = t.mock.method(core.ObjectManager, "register", function (object, update) {
      registered.push([object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getFace(), update]);
      return realRegister.call(this, object, update);
    });
    const deregister = t.mock.method(core.ObjectManager, "deregister", function (object, update) {
      deregistered.push([object.getId(), object.getLocation().getX(), object.getLocation().getY(), object.getFace(), update]);
      return realDeregister.call(this, object, update);
    });
    const eligible = guildVisitor(x, y + 1, 60);
    eligible.click(door, "Open");
    const inviswall = core.CacheDefinitions.getLocId("inviswall"), leaf = core.CacheDefinitions.getLocId("inactivepoordoor");
    assert.deepEqual(registered, [[inviswall, x, y, 1, true], [leaf, x, y + 1, 2, true]]);
    assert.deepEqual(deregistered, [[door.getId(), x, y, 1, true]]);
    assert.ok(locsAt(x, y).some(object => object.getId() === inviswall), "the doorway still blocks walking while open");
    assert.ok(!locsAt(x, y).includes(door));
    eligible.finish();
    assert.equal(eligible.player.getLocation().getY(), y);
    assert.deepEqual(registered.at(-1), [door.getId(), x, y, 1, true], "the door is back two ticks later");
    assert.ok(locsAt(x, y).some(object => object.getId() === door.getId()));
    assert.ok(!locsAt(x, y + 1).some(object => object.getId() === leaf));
    register.mock.restore();
    deregister.mock.restore();
    const exit = guildVisitor(x, y, 1);
    exit.click(door, "Open");
    exit.finish();
    assert.equal(exit.player.getLocation().getY(), y + 1, "leaving has no skill requirement");
  }
});

test("Mining Guild: the main entrance remains free-to-play, while members doors permit only exit", () => {
  for (const [x, y, name] of [[3046, 9756, "mguild_door"], [3019, 9732, "mguild_door_inner1"], [3043, 9729, "mguild_door_inner2"]]) {
    const door = guildObject(x, y, name), visitor = guildVisitor(x, y + 1, 60, false);
    visitor.click(door, "Open");
    visitor.finish();
    assert.equal(visitor.player.getLocation().getY(), name === "mguild_door" ? y : y + 1);
    if (name !== "mguild_door") assert.match(visitor.messages[0], /members' world/);
    const exit = guildVisitor(x, y, 1, false);
    exit.click(door, "Open");
    exit.finish();
    assert.equal(exit.player.getLocation().getY(), y + 1);
  }
});

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

function loc(name) {
  return core.CacheDefinitions.getLocId(name);
}

function createPlayer({ pickaxe = ItemIds.RUNE_PICKAXE, level = 99, full = false, amulet = -1, worn = {}, at = [3285, 3367] } = {}) {
  const attributes = new Map();
  const packets = { sounds: [], configs: [], scripts: [] };
  const added = [];
  const dialogues = [];
  const xp = [];
  const sender = {
    sendSoundEffect: (id) => packets.sounds.push(id),
    sendConfig: (id, value) => packets.configs.push([id, value]),
    sendClientScript: (...args) => packets.scripts.push(args),
    // Spam lines land in `messages` too; `spam` keeps which ones went to that channel.
    sendTypedMessage: (type, text) => {
      player.messages.push(text);
      if (type === core.ChatType.SPAM) player.spam.push(text);
    },
  };
  const player = {
    packets, added, dialogues, xp, messages: [], spam: [], animations: [], graphics: [],
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getPacketSender: () => sender,
    // The box logs its own chat line as it opens, as the real one does.
    getDialogueManager: () => ({ startDialogues: (chain) => { dialogues.push(chain); Dialogue.sendBoxChatLine(player, chain.getDialogues().get(0)?.getText?.()); } }),
    getInventory: () => ({
      contains: (id) => id === pickaxe,
      isFull: () => full,
      adds: (id, amount) => added.push([id, amount]),
      getAddableAmount: (item) => item.getAmount(),
      add: (item) => added.push([item.getId(), item.getAmount()]),
      addItem: (item) => added.push([item.getId(), item.getAmount()]),
      getItems: () => [],
    }),
    getEquipment: () => {
      const items = amulet > 0 ? [null, null, { getId: () => amulet }] : [];
      for (const [slot, id] of Object.entries(worn)) items[slot] = { getId: () => id };
      return { getItems: () => items };
    },
    getSkillManager: () => ({
      getCurrentLevel: () => level,
      addExperiences: (skill, amount) => xp.push([skill, amount]),
    }),
    getMovementQueue: () => ({ size: () => 0 }),
    getForceMovement: () => null,
    getHitpoints: () => 10,
    isRegistered: () => true,
    getLocation: () => new core.Location(at[0], at[1], 0),
    sendMessage(text) { player.messages.push(text); },
    performAnimation(animation) { player.animations.push(animation.getId()); },
    performGraphic(graphic) { player.graphics.push([graphic.id, graphic.height]); },
  };
  return player;
}

function harness({ emit = noop } = {}) {
  const interactions = new Map();
  const hooks = {};
  const tasks = [];
  const registered = [];
  const events = {};
  const api = new Proxy({
    core,
    getTaskManager: () => ({ submit(task) { task.setRunning(true); tasks.push(task); } }),
    getObjectManager: () => ({ register: (object) => registered.push(object), deregister: noop }),
    onObjectInteraction: (name, actions) => interactions.set(name, actions),
    onPlayerLogin: (fn) => {
      const previous = hooks.login;
      hooks.login = event => { previous?.(event); fn(event); };
    },
    onCustomEvent: (key, fn) => { events[key] = fn; },
    emitCustomEvent: emit,
    persistAttribute: noop,
  }, { get: (target, key) => target[key] ?? noop });
  // The plugin keeps its tick counter at module level; each harness is a fresh server.
  delete require.cache[MINING_PLUGIN];
  // Cam Torum's oozing water keeps its cycle at module level: fresh too, or ticks from earlier tests could start
  // its water during a later one.
  delete require.cache[CALCIFIED_WATER];
  Mining = require(MINING_PLUGIN);
  Mining.register(api);
  return {
    interactions, hooks, registered, events,
    tick(count = 1) { while (count-- > 0) [...tasks].forEach((task) => task.tick()); },
  };
}

function mineRock(h, player, name, rockId, x = 3285, y = 3368) {
  const rock = new GameObject(rockId, new core.Location(x, y, 0), 10, 0, null);
  const original = MapObjects.get;
  MapObjects.get = (id) => (id === rock.getId() ? rock : null);
  const restore = () => { MapObjects.get = original; };
  try {
    h.interactions.get(name).Mine({ player, object: rock, definition: { getName: () => name } });
  } catch (error) {
    // A rock with no handler (or a throwing one) must not leave the stub behind for later tests.
    restore();
    throw error;
  }
  return { rock, restore };
}

test("rock level, experience and respawn follow the Wiki rock pages", () => {
  const byName = new Map(Mining.ROCKS.map((rock) => [rock.objectName, rock]));
  // Wiki respawn seconds / 0.6 = ticks: iron 5.4 s, silver and gold 1 min, coal 30 s, mithril 2 min,
  // adamantite 4 min, runite 12 min, copper and tin 2.4 s, clay 2 ticks.
  const expected = {
    "Clay rocks": [1, 5, 2], "Copper rocks": [1, 17.5, 4], "Tin rocks": [1, 17.5, 4], "Iron rocks": [15, 35, 9],
    "Silver rocks": [20, 40, 100], "Coal rocks": [30, 50, 50], "Gold rocks": [40, 65, 100],
    "Mithril rocks": [55, 80, 200], "Adamantite rocks": [70, 95, 400], "Runite rocks": [85, 125, 1200],
  };
  for (const [name, [level, xp, respawn]] of Object.entries(expected)) {
    const rock = byName.get(name);
    assert.deepEqual([rock.level, rock.xp, rock.respawnTicks], [level, xp, respawn], name);
  }
});

// Wiki Prospector_outfit: helmet 0.4%, jacket 0.8%, legs 0.6%, boots 0.2% and 0.5% for the set (2.5%);
// golden pieces count the same; Varrock_armour_4 "acts as a prospector jacket in terms of XP bonus".
test("the prospector outfit adds its Wiki Mining XP to every ore, extra ores included", () => {
  const I = core.ItemIdentifiers, E = core.Equipment;
  const slots = { head: E.HEAD_SLOT, body: E.BODY_SLOT, legs: E.LEG_SLOT, feet: E.FEET_SLOT };
  const outfits = [
    [{}, 35],
    [{ [slots.head]: I.PROSPECTOR_HELMET }, 35 * 1.004],
    [{ [slots.head]: I.PROSPECTOR_HELMET, [slots.body]: I.PROSPECTOR_JACKET }, 35 * 1.012],
    [{ [slots.body]: I.GOLDEN_PROSPECTOR_JACKET, [slots.legs]: I.PROSPECTOR_LEGS_3 }, 35 * 1.014],
    [{ [slots.head]: I.PROSPECTOR_HELMET, [slots.body]: I.PROSPECTOR_JACKET, [slots.legs]: I.PROSPECTOR_LEGS,
      [slots.feet]: I.PROSPECTOR_BOOTS }, 35 * 1.025],
    [{ [slots.head]: I.GOLDEN_PROSPECTOR_HELMET, [slots.body]: I.PROSPECTOR_JACKET, [slots.legs]: I.GOLDEN_PROSPECTOR_LEGS,
      [slots.feet]: I.PROSPECTOR_BOOTS_2 }, 35 * 1.025],
    [{ [slots.head]: I.PROSPECTOR_HELMET, [slots.body]: I.VARROCK_ARMOUR_4, [slots.legs]: I.PROSPECTOR_LEGS,
      [slots.feet]: I.PROSPECTOR_BOOTS }, 35 * 1.025],
    [{ [slots.body]: I.VARROCK_ARMOUR_3 }, 35],
  ];
  for (const [worn, expected] of outfits) {
    // A Mining cape's extra ore gives the same XP again, with the same outfit bonus (Varrock_armour_4 changes).
    const h = harness({ emit: (key, request) => { if (key === "mining:extra-ore") request.bonuses.push({}); } });
    const player = createPlayer({ worn });
    const originalRandom = Math.random;
    Math.random = () => 0;
    const { restore } = mineRock(h, player, "Iron rocks", loc("ironrock2"));
    try {
      h.tick(9);
      assert.deepEqual(player.xp.length, 2, JSON.stringify(worn));
      for (const [, amount] of player.xp) assert.ok(Math.abs(amount - expected) < 1e-9, JSON.stringify(worn));
    } finally {
      Math.random = originalRandom;
      restore();
    }
  }
});

test("mining iron: swing a tick after the click, live messages, sound, ore counter, rocks2 and the respawn timer", () => {
  const h = harness();
  const player = createPlayer();
  const originalRandom = Math.random;
  Math.random = () => 0;
  const { rock, restore } = mineRock(h, player, "Iron rocks", loc("ironrock2"));
  try {
    assert.deepEqual(player.messages, [], "nothing on the click's own tick");
    h.tick(1);
    assert.deepEqual(player.messages, ["You swing your pick at the rock."]);
    assert.equal(player.animations.length, 1);
    h.tick(8);
    assert.equal(player.messages.at(-1), "You manage to mine some iron.");
    assert.deepEqual(player.added, [[ItemIds.IRON_ORE, 1]]);
    assert.ok(player.packets.sounds.includes(MINING_SUCCESS_SOUND));
    assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 1]]);
    assert.equal(player.xp.at(-1)[1], 35);

    const depleted = h.registered[0];
    assert.equal(depleted.getId(), loc("rocks2"), "ironrock2 is mined out as rocks2");
    const [script, coordinate, locId, shape, timer, ticks, colour, zero] = player.packets.scripts.at(-1);
    assert.equal(script, RESPAWN_TIMER_SCRIPT);
    assert.equal(coordinate, (0 << 28) | (rock.getLocation().getX() << 14) | rock.getLocation().getY());
    assert.deepEqual([locId, shape, timer, ticks, colour, zero], [loc("rocks2"), 10, 1, 9, 16765184, 0]);
  } finally {
    restore();
    Math.random = originalRandom;
  }
});

test("the first rock variant is mined out as rocks1", () => {
  const h = harness();
  const player = createPlayer();
  const originalRandom = Math.random;
  Math.random = () => 0;
  const { restore } = mineRock(h, player, "Copper rocks", loc("copperrock1"));
  try {
    h.tick(10);
    assert.equal(h.registered[0].getId(), loc("rocks1"));
    assert.equal(player.messages.at(-1), "You manage to mine some copper.");
  } finally {
    restore();
    Math.random = originalRandom;
  }
});

test("a yield modifier can preserve a rock once without duplicating experience", (t) => {
  const h = harness({ emit(name, event) {
    if (name === "mining:rock-preservation") event.preserve = true;
    if (name === "skills:bonus-item") event.chance = 0.08;
    if (name === "skills:action-experience") event.multiplier *= 1.1;
  } });
  const player = createPlayer();
  t.mock.method(Math, "random", () => 0);
  const { restore } = mineRock(h, player, "Iron rocks", loc("ironrock2"));
  try {
    h.tick(2);
    assert.deepEqual(player.added, [[ItemIds.IRON_ORE, 1], [ItemIds.IRON_ORE, 1]]);
    assert.equal(h.registered.length, 0);
    assert.deepEqual(player.xp, [[core.Skill.MINING, 35 * 1.10]]);
    h.tick(3);
    assert.equal(h.registered.length, 1);
    assert.equal(player.xp.length, 2);
  } finally {
    restore();
  }
});

test("a mined-out rock says it has no ore", () => {
  const h = harness();
  const player = createPlayer();
  for (const name of ["rocks1", "rocks2"]) {
    const event = { player, object: { getId: () => loc(name) } };
    h.interactions.get("Rocks").Mine(event);
    assert.equal(event.handled, true, name);
  }
  assert.deepEqual(player.messages, Array(2).fill("There is currently no ore available in this rock."));
  const other = { player, object: { getId: () => loc("punishrocks") } };
  h.interactions.get("Rocks").Mine(other);
  assert.equal(other.handled, undefined, "other rocks are left to their own plugins");
});

// rsprox captures AshPile-MithrilPickaxe and AshPile-DragonPickaxe (rev 242, Mining 73); Wiki Ash pile and
// Volcanic ash (level 22, 10 XP, 19/20 volcanic ash by level, 1/20 one soda ash, 1/4 depletion a success).
function withRandom(values, fn) {
  const original = Math.random;
  const queue = Array.isArray(values) ? [...values] : null;
  Math.random = () => (queue ? (queue.length > 1 ? queue.shift() : queue[0]) : values);
  try {
    return fn();
  } finally {
    Math.random = original;
  }
}

test("ash piles: a mithril pickaxe's first roll is its interval after arrival, four volcanic ash at 73, then the empty pile for 49 ticks", () => {
  // Mining enhancers never add ash (Wiki Volcanic ash): an offered extra ore is not taken.
  const h = harness({ emit: (key, request) => { if (key === "mining:extra-ore") request.bonuses.push({ message: "extra" }); } });
  const player = createPlayer({ pickaxe: ItemIds.MITHRIL_PICKAXE, level: 73 });
  withRandom(0, () => {
    const { rock, restore } = mineRock(h, player, "Ash pile", loc("fossil_ashpile"));
    try {
      h.tick(1);
      assert.deepEqual(player.spam, ["You swing your pick at the rock."]);
      // Captured: swing message at arrival +1, ore at arrival +5 (76 of 76 mithril first rolls).
      h.tick(3);
      assert.deepEqual(player.added, [], "no roll before the pickaxe's interval has passed");
      h.tick(1);
      assert.deepEqual(player.added, [[core.ItemIdentifiers.VOLCANIC_ASH, 4]]);
      assert.equal(player.spam.at(-1), "You manage to mine some volcanic ash.");
      assert.ok(!player.spam.includes("extra"));
      assert.deepEqual(player.xp.map(([, amount]) => amount), [10]);
      assert.ok(player.packets.sounds.includes(MINING_SUCCESS_SOUND));
      assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 4]], "each ash counts as an ore");

      assert.equal(h.registered[0].getId(), loc("fossil_ashpile_empty"));
      const [script, coordinate, locId, shape, timer, ticks] = player.packets.scripts.at(-1);
      assert.equal(script, RESPAWN_TIMER_SCRIPT);
      assert.equal(coordinate, (rock.getLocation().getX() << 14) | rock.getLocation().getY());
      assert.deepEqual([locId, shape, timer, ticks], [loc("fossil_ashpile_empty"), 10, 1, 49]);
      assert.equal(Mining.isMiningActive(player), false);
      assert.equal(player.animations.at(-1), RESET_ANIMATION);
    } finally {
      restore();
    }
  });
});

test("ash piles: the next pile's first roll waits its own full interval, not the last pile's timer", () => {
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.MITHRIL_PICKAXE, level: 73 });
  withRandom(0, () => {
    let mined = mineRock(h, player, "Ash pile", loc("fossil_ashpile"));
    h.tick(5);
    mined.restore();
    assert.equal(player.added.length, 1);
    // Captured: a pile emptied at 44, the next clicked at 45 and reached at 48; its ore came at 53, not 49.
    h.tick(3);
    mined = mineRock(h, player, "Ash pile", loc("fossil_ashpile"));
    try {
      h.tick(4);
      assert.equal(player.added.length, 1);
      h.tick(1);
      assert.equal(player.added.length, 2);
    } finally {
      mined.restore();
    }
  });
});

test("ash piles: one volcanic ash at 22 and one more every 15 levels, six from 97", () => {
  const expected = [[22, 1], [36, 1], [37, 2], [51, 2], [52, 3], [67, 4], [81, 4], [82, 5], [96, 5], [97, 6], [99, 6], [104, 6]];
  for (const [level, amount] of expected) {
    const h = harness();
    const player = createPlayer({ pickaxe: ItemIds.MITHRIL_PICKAXE, level });
    withRandom(0, () => {
      const { restore } = mineRock(h, player, "Ash pile", loc("fossil_ashpile"));
      try {
        h.tick(5);
        assert.deepEqual(player.added, [[core.ItemIdentifiers.VOLCANIC_ASH, amount]], `level ${level}`);
      } finally {
        restore();
      }
    });
  }
});

test("ash piles: a soda ash success gives one soda ash and 10 XP, and the pile can stand on", () => {
  const h = harness();
  const player = createPlayer({ level: 99 });
  // 0.96: the ore roll lands at 99, the outcome is the 1/20 soda ash, the 1/4 depletion roll misses.
  withRandom(0.96, () => {
    const { restore } = mineRock(h, player, "Ash pile", loc("fossil_ashpile"));
    try {
      h.tick(4);
      assert.deepEqual(player.added, [[core.ItemIdentifiers.SODA_ASH, 1]]);
      assert.equal(player.spam.at(-1), "You manage to mine some soda ash.");
      assert.deepEqual(player.xp.map(([, amount]) => amount), [10]);
      assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 1]]);
      assert.equal(h.registered.length, 0, "the pile stays");
      assert.equal(Mining.isMiningActive(player), true);
    } finally {
      restore();
    }
  });
});

test("ash piles: the pile goes on a quarter of successes, never on a miss", () => {
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.MITHRIL_PICKAXE, level: 22 });
  // Roll order each roll: gem pre-roll, ore roll, outcome, depletion. A miss (0.99 on the ore roll) leaves it.
  withRandom([0, 0.99, 0, 0, 0, 0.3, 0, 0, 0, 0.2], () => {
    const { restore } = mineRock(h, player, "Ash pile", loc("fossil_ashpile"));
    try {
      h.tick(5);
      assert.deepEqual(player.added, [], "a miss");
      assert.equal(h.registered.length, 0);
      h.tick(5);
      assert.equal(player.added.length, 1);
      assert.equal(h.registered.length, 0, "0.3 is past the 1/4 depletion chance");
      h.tick(5);
      assert.equal(player.added.length, 2);
      assert.equal(h.registered[0].getId(), loc("fossil_ashpile_empty"));
    } finally {
      restore();
    }
  });
});

test("ash piles: 22 Mining, and the estimated chart's 95% at 73 that the captures measured", () => {
  const chances = [];
  const h = harness({ emit: (key, attempt) => { if (key === "mining:attempt") chances.push(attempt.chance); } });
  const low = createPlayer({ pickaxe: ItemIds.BRONZE_PICKAXE, level: 21 });
  mineRock(h, low, "Ash pile", loc("fossil_ashpile")).restore();
  assert.equal(low.dialogues[0].getDialogues().get(0).getText(), "You need a Mining level of 22 to mine this rock.");
  const player = createPlayer({ level: 73 });
  withRandom(0.99, () => {
    const { restore } = mineRock(h, player, "Ash pile", loc("fossil_ashpile"));
    try {
      h.tick(4);
    } finally {
      restore();
    }
  });
  // 750 of 789 captured rolls landed (95.1%).
  assert.equal(chances[0], 243 / 256);
});

test("an empty ash pile says it has no ore", () => {
  const h = harness();
  const player = createPlayer();
  const event = { player, object: { getId: () => loc("fossil_ashpile_empty") } };
  h.interactions.get("Empty ash pile").Mine(event);
  assert.equal(event.handled, true);
  assert.deepEqual(player.messages, ["There is currently no ore available in this rock."]);
});

test("failed starts are message boxes with the live wording", () => {
  const h = harness();
  const noPickaxe = createPlayer({ pickaxe: -1 });
  let mined = mineRock(h, noPickaxe, "Iron rocks", loc("ironrock1"));
  mined.restore();
  assert.equal(noPickaxe.dialogues.length, 1);
  // Only the box's own mesbox line, no game message besides it.
  assert.deepEqual(noPickaxe.messages, [noPickaxe.dialogues[0].getDialogues().get(0).getText().replace(/<br>/g, " ")]);

  const lowLevel = createPlayer({ level: 50 });
  mined = mineRock(h, lowLevel, "Mithril rocks", loc("mithrilrock1"));
  mined.restore();
  assert.equal(lowLevel.dialogues.length, 1);

  const full = createPlayer({ full: true });
  mined = mineRock(h, full, "Iron rocks", loc("ironrock1"));
  mined.restore();
  assert.equal(full.dialogues.length, 1);

  const text = (player) => player.dialogues[0].getDialogues().get(0).getText();
  assert.match(text(noPickaxe), /You need a pickaxe to mine this rock\. You do not have a pickaxe which you have the Mining level to use\./);
  assert.match(text(lowLevel), /You need a Mining level of 55 to mine this rock\./);
  assert.match(text(full), /Your inventory is too full to hold any more iron ore\./);
});

test("daeyalt rocks, full inventory (226/01637:75573): 'Your inventory is too full to hold any more ore.'", () => {
  const h = harness();
  const full = createPlayer({ full: true });
  const mined = mineRock(h, full, "Daeyalt rocks", loc("area_sanguine_mine_minerocks_01"));
  mined.restore();
  assert.equal(full.dialogues.length, 1);
  assert.equal(full.dialogues[0].getDialogues().get(0).getText(), "Your inventory is too full to hold any more ore.");
});

test("an infernal pickaxe's smelted ore shows smoke and plays 2725, with the usual mining message", () => {
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.INFERNAL_PICKAXE });
  const item = { getId: () => ItemIds.INFERNAL_PICKAXE, getMetaValue: () => undefined, setMetaValue: noop, setId: noop };
  player.getInventory = () => ({
    contains: (id) => id === ItemIds.INFERNAL_PICKAXE, isFull: () => false, adds: (id, amount) => player.added.push([id, amount]),
    getItems: () => [item], refreshItems: noop,
  });
  const originalRandom = Math.random;
  Math.random = () => 0;
  const { restore } = mineRock(h, player, "Iron rocks", loc("ironrock1"));
  try {
    h.tick(10);
    assert.deepEqual(player.added, [], "the ore is destroyed");
    assert.deepEqual(player.graphics.at(-1), [86, 150], "smokepuff");
    assert.ok(player.packets.sounds.includes(SMELT_SOUND));
    assert.ok(player.packets.sounds.includes(MINING_SUCCESS_SOUND));
    assert.equal(player.messages.at(-1), "You manage to mine some iron.");
    assert.deepEqual(player.packets.configs, [], "a smelted ore is not counted as mined");
  } finally {
    restore();
    Math.random = originalRandom;
  }
});

test("the ore counter is sent again on login", () => {
  const h = harness();
  const player = createPlayer();
  player.setAttribute("mining:ores-mined", 7);
  h.hooks.login({ player });
  assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 7]]);
});

test("Mining is tracking_ore_mined's one writer: stardust counts through it, and it answers the count", () => {
  const h = harness();
  const player = createPlayer();
  player.setAttribute("mining:ores-mined", 23);
  // Leagues VI capture 237/01101: four stardust from one star roll, tracking_ore_mined 23 -> 27.
  h.events["mining:count-ore"]({ player, amount: 4 });
  assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 27]]);
  h.events["mining:count-ore"]({ player, amount: 0 });
  assert.equal(player.packets.configs.length, 1, "nothing kept, nothing sent");
  const asked = { player, count: 0 };
  h.events["mining:ores-mined"](asked);
  assert.equal(asked.count, 27, "the league summary reads Mining's count");
});

test("each pickaxe swings its own animation", () => {
  // human_mining_<pickaxe> sequences, as recorded (black 90, crystal 3276, dragon 561, infernal 1634, steel 69, mithril 1098).
  const expected = {
    [ItemIds.BRONZE_PICKAXE]: 625, [ItemIds.IRON_PICKAXE]: 626, [ItemIds.STEEL_PICKAXE]: 627,
    [ItemIds.BLACK_PICKAXE]: 3873, [ItemIds.MITHRIL_PICKAXE]: 629, [ItemIds.ADAMANT_PICKAXE]: 628,
    [ItemIds.RUNE_PICKAXE]: 624, [ItemIds.DRAGON_PICKAXE]: 7139, [ItemIds.CRYSTAL_PICKAXE]: 8347,
    [ItemIds.INFERNAL_PICKAXE]: 4482, [ItemIds.ECHO_PICKAXE]: 8347,
    // Cosmetic and uncharged variants: their own cache sequences.
    [ItemIds.GILDED_PICKAXE]: 8313, [ItemIds.DRAGON_PICKAXE_3]: 642, [ItemIds._3RD_AGE_PICKAXE]: 7283,
    [ItemIds.DRAGON_PICKAXE_OR_]: 8346, [ItemIds.DRAGON_PICKAXE_OR__3]: 8887, [ItemIds.DRAGON_PICKAXE_OR__5]: 11833,
    [ItemIds.INFERNAL_PICKAXE_OR_]: 11831, [ItemIds.INFERNAL_PICKAXE_OR__3]: 11832,
    // Infernal Gathering's Trailblazer pickaxe (custom item 50004) swings the crystal pickaxe's.
    50004: 8347,
    [ItemIds.INFERNAL_PICKAXE_UNCHARGED_]: 4482, [ItemIds.INFERNAL_PICKAXE_UNCHARGED__2]: 11831,
    [ItemIds.INFERNAL_PICKAXE_UNCHARGED__4]: 11832, [ItemIds.CRYSTAL_PICKAXE_INACTIVE_]: 8347,
  };
  for (const pickaxe of Mining.PICKAXES) {
    assert.equal(pickaxe.animation.getId(), expected[pickaxe.id], `pickaxe ${pickaxe.id}`);
  }
});

test("every pickaxe variant can mine, and its wall swings are cache sequences (3rd age pickaxe, issue 1883)", () => {
  const variants = [
    ItemIds._3RD_AGE_PICKAXE, ItemIds.GILDED_PICKAXE, ItemIds.DRAGON_PICKAXE_3, ItemIds.DRAGON_PICKAXE_OR_,
    ItemIds.DRAGON_PICKAXE_OR__3, ItemIds.DRAGON_PICKAXE_OR__5, ItemIds.INFERNAL_PICKAXE_OR_, ItemIds.INFERNAL_PICKAXE_OR__3,
    ItemIds.INFERNAL_PICKAXE_UNCHARGED_, ItemIds.INFERNAL_PICKAXE_UNCHARGED__2, ItemIds.INFERNAL_PICKAXE_UNCHARGED__4,
    ItemIds.CRYSTAL_PICKAXE_INACTIVE_,
  ];
  for (const id of variants) {
    const found = Mining.findBestPickaxe(createPlayer({ pickaxe: id }));
    assert.equal(found?.id, id, `pickaxe ${id}`);
    assert.ok(core.CacheDefinitions.getSeqName(found.animation.getId()), `swing of ${id}`);
    for (const kind of ["wall", "sang"]) {
      const name = found.walls?.[kind]
        ?? (kind === "wall" ? `human_mining_${found.key}_pickaxe_wall` : `sang_mining_wall_${found.key}_pickaxe`);
      assert.notEqual(core.CacheDefinitions.getSeqId(name), null, `${kind} swing ${name}`);
    }
  }
});

// Wiki (Ore vein): "The mining gem drop table has a 1/256 chance to roll on every mining attempt"; on a hit the
// player "can not receive an ore". "mining:gem-roll" is how the Motherlode Mine's veins ask for it.
test("mining:gem-roll: the gem pre-roll for content's own rocks, a find line and the gem on a hit", () => {
  const h = harness();
  const player = createPlayer();
  // Face 255 hits; 0.6 lands on the sapphire row (the table's 70/128 "nothing" comes first).
  let restoreRandom = scriptRandom([face(255), 0.6]);
  const hit = { player, gem: false };
  try { h.events["mining:gem-roll"](hit); } finally { restoreRandom(); }
  assert.equal(hit.gem, true);
  assert.deepEqual(player.added.map(([id]) => id), [ItemIds.UNCUT_SAPPHIRE]);
  assert.equal(player.messages.at(-1), "You just found a Sapphire!");
  restoreRandom = scriptRandom([face(100)]);
  const miss = { player, gem: false };
  try { h.events["mining:gem-roll"](miss); } finally { restoreRandom(); }
  assert.equal(miss.gem, false, "1/256: most rolls miss");
});

test("the inactive crystal pickaxe needs 71 Mining, as the cache's param_23 says, and mines like a dragon pickaxe", () => {
  assert.equal(Mining.findBestPickaxe(createPlayer({ pickaxe: ItemIds.CRYSTAL_PICKAXE_INACTIVE_, level: 70 })), null);
  const found = Mining.findBestPickaxe(createPlayer({ pickaxe: ItemIds.CRYSTAL_PICKAXE_INACTIVE_, level: 71 }));
  assert.equal(found?.id, ItemIds.CRYSTAL_PICKAXE_INACTIVE_);
  assert.equal(found.fastRollChance, 1 / 6);
});

// rsprox_transcripts/231/03063.txt:16924-17021 (normal world): oploc1 on lotr_mine_wall_coal_mid, the wall swing,
// "You manage to mine some coal." (spam), lotr_mine_wall_depleted_mid with coal's timer, then on the depleted vein
// "There is no ore currently available in this vein." (spam).
test("Abandoned Mine ore veins: mined as their ore, wall swing, the matching depleted vein, and its own empty line", () => {
  const h = harness();
  const player = createPlayer();
  // Checked first: mineRock mocks MapObjects.get, and a throw before its restore would break later tests.
  assert.ok(h.interactions.get("Coal ore vein")?.Mine, "Coal ore vein can be mined");
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineRock(h, player, "Coal ore vein", loc("lotr_mine_wall_coal_mid"));
  try {
    for (let tick = 0; tick < 12 && !h.registered.length; tick++) h.tick(1);
    assert.equal(player.animations.at(0), core.CacheDefinitions.getSeqId("human_mining_rune_pickaxe_wall"), "the wall swing");
    assert.deepEqual(player.added, [[ItemIds.COAL, 1]]);
    assert.ok(player.spam.includes("You manage to mine some coal."), player.spam.join(" | "));
    assert.equal(h.registered.at(-1).getId(), loc("lotr_mine_wall_depleted_mid"));
    assert.equal(player.packets.scripts.at(-1)[5], 50, "coal's 30 s timer");
  } finally {
    restoreRandom();
    restore();
  }
  for (const vein of ["Tin ore vein", "Copper ore vein", "Clay ore vein", "Iron ore vein", "Mithril ore vein", "Adamant ore vein"]) {
    assert.ok(h.interactions.get(vein)?.Mine, `${vein} can be mined`);
  }
  // Every vein loc in the cache, each position going to its own depleted vein (the map places tin_l, tin_r,
  // tin_single, copper_l and copper_r too).
  for (const ore of ["tin", "copper", "clay", "coal", "iron", "mithril", "adamant"]) {
    const vein = Mining.ORE_VEINS.find((rock) => Object.keys(rock.depletedRocks)[0].startsWith(`lotr_mine_wall_${ore}_`));
    assert.ok(vein, ore);
    for (const pos of ["l", "r", "mid", "single"]) {
      assert.notEqual(loc(`lotr_mine_wall_${ore}_${pos}`), null, `${ore}_${pos} is a cache loc`);
      assert.equal(vein.depletedRocks[`lotr_mine_wall_${ore}_${pos}`], `lotr_mine_wall_depleted_${pos}`, `${ore}_${pos}`);
    }
  }
  // The review's repro: tin on lotr_mine_wall_tin_l goes to lotr_mine_wall_depleted_l, not rocks1.
  const tinHarness = harness();
  const tinMiner = createPlayer();
  const restoreTinRandom = scriptRandom([], 0);
  const tin = mineRock(tinHarness, tinMiner, "Tin ore vein", loc("lotr_mine_wall_tin_l"));
  try {
    for (let tick = 0; tick < 12 && !tinHarness.registered.length; tick++) tinHarness.tick(1);
    assert.deepEqual(tinMiner.added, [[ItemIds.TIN_ORE, 1]]);
    assert.equal(tinHarness.registered.at(-1)?.getId(), loc("lotr_mine_wall_depleted_l"));
  } finally {
    restoreTinRandom();
    tin.restore();
  }
  const depleted = createPlayer();
  const empty = new GameObject(loc("lotr_mine_wall_depleted_mid"), new core.Location(3285, 3368, 0), 0, 0, null);
  h.interactions.get("Depleted vein").Mine({ player: depleted, object: empty, definition: { getName: () => "Depleted vein" } });
  assert.deepEqual(depleted.spam, ["There is no ore currently available in this vein."]);
});

const itemName = (id) => core.CacheDefinitions.getItem(id).name;

/** Math.random from a list (then `rest`), for one roll at a time: the gem pre-roll comes first. */
function scriptRandom(values, rest = 0.9) {
  const original = Math.random;
  Math.random = () => (values.length ? values.shift() : rest);
  return () => { Math.random = original; };
}

/** A random value on face `face` of the 256-sided roll. */
const face = (n) => (n + 0.5) / 256;

test("quarry sandstone (232/03162): one piece, \"You manage to quarry some sandstone.\", then rocks1 for 9 ticks", () => {
  const h = harness();
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineRock(h, player, "Sandstone rocks", loc("enakh_sandstone_rocks"));
  try {
    h.tick(1);
    assert.deepEqual(player.messages, ["You swing your pick at the rock."]);
    h.tick(1);
    assert.equal(player.messages.at(-1), "You manage to quarry some sandstone.");
    assert.equal(itemName(player.added[0][0]), "Sandstone (10kg)", "the 10kg roll comes first");
    assert.equal(player.added.length, 1);
    assert.equal(player.xp.at(-1)[1], 60);
    assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 1]], "sandstone counts as ore mined, as recorded");
    assert.equal(h.registered.at(-1).getId(), loc("rocks1"));
    assert.equal(player.packets.scripts.at(-1)[0], RESPAWN_TIMER_SCRIPT);
    assert.equal(player.packets.scripts.at(-1)[5], 9);
  } finally {
    restoreRandom();
    restore();
  }
});

test("quarry rocks (Wiki): sandstone 35 and granite 45 roll their cascading charts biggest piece first", () => {
  const byName = new Map(Mining.ROCKS.map((rock) => [rock.objectName, rock]));
  const sandstone = byName.get("Sandstone rocks");
  const granite = byName.get("Granite rocks");
  assert.deepEqual([sandstone.level, granite.level], [35, 45]);
  assert.deepEqual([sandstone.petBase, granite.petBase], [741600, 741600], 'Wiki: rock golem and clue geode base for both');
  assert.deepEqual(sandstone.cascade.map((o) => [o.xp, ...o.chance]), [[60, 4, 50], [50, 8, 75], [40, 16, 100], [30, 25, 200]]);
  assert.deepEqual(granite.cascade.map((o) => [o.xp, ...o.chance]), [[75, 6, 64], [60, 8, 75], [50, 16, 100]]);
  assert.equal(sandstone.gems, undefined, "no gem pre-roll on quarry rocks");

  // At 35 the numerators are 21 (10kg), 32 (5kg), 46 (2kg) and 87 (1kg): face 40 fails 10kg and 5kg, hits 2kg.
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.MITHRIL_PICKAXE, level: 35 });
  const restoreRandom = scriptRandom([face(40), face(40), face(40)]);
  const { restore } = mineRock(h, player, "Sandstone rocks", loc("enakh_sandstone_rocks"));
  try {
    h.tick(2);
    assert.deepEqual(player.added.map(([id, amount]) => [itemName(id), amount]), [["Sandstone (2kg)", 1]]);
    assert.equal(player.xp.at(-1)[1], 40);
  } finally {
    restoreRandom();
    restore();
  }
  // Every size failed: nothing, and the rock stays.
  const h2 = harness();
  const miss = createPlayer({ pickaxe: ItemIds.MITHRIL_PICKAXE, level: 35 });
  const restoreMiss = scriptRandom([], face(200));
  const mined = mineRock(h2, miss, "Sandstone rocks", loc("enakh_sandstone_rocks"));
  try {
    h2.tick(2);
    assert.deepEqual(miss.added, []);
    assert.deepEqual(h2.registered, []);
  } finally {
    restoreMiss();
    mined.restore();
  }
});

test("each rock rolls the Wiki skilling success chart", () => {
  const charts = {
    "Clay rocks": [128, 400], "Copper rocks": [100, 350], "Tin rocks": [100, 350], "Blurite rocks": [90, 350],
    "Iron rocks": [96, 350], "Barronite rocks": [80, 100], "Silver rocks": [25, 200], "Coal rocks": [16, 100],
    "Gold rocks": [7, 75], "Mithril rocks": [4, 50], "Adamantite rocks": [2, 25], "Runite rocks": [1, 18],
    "Lead rocks": [112, 278], "Gem rocks": [28, 70], "Amethyst crystals": [-18, 10],
  };
  // Wiki pages without the pre-roll template: gem rocks, sunstone, Daeyalt, and the Weiss salt mine's rocks (no gem
  // in rsprox recording 1634's 29 rolls either).
  const noGems = new Set(["Gem rocks", "Sunstone rocks", "Sunstone monolith", "Daeyalt rocks",
    "Te salt rocks", "Efh salt rocks", "Urt salt rocks", "Basalt rocks"]);
  for (const rock of Mining.ROCKS.filter((entry) => !entry.cascade)) {
    if (charts[rock.objectName]) assert.deepEqual(rock.chance, charts[rock.objectName], rock.objectName);
    else assert.equal(rock.chance.length, 2, `${rock.objectName} has a chart`);
    assert.equal(rock.gems === true, !noGems.has(rock.objectName), `${rock.objectName} gem pre-roll`);
  }
  assert.deepEqual(Mining.ROCKS.find((rock) => rock.objectName === "Gem rocks").gloryChance, [84, 210]);
  // Wiki Runite rocks: 17/256 at level 85; the roll succeeds on faces 0-16 only.
  for (const [value, expected] of [[face(16), 1], [face(17), 0]]) {
    const h = harness();
    const player = createPlayer({ level: 85 });
    const restoreRandom = scriptRandom([0, value]);
    const { restore } = mineRock(h, player, "Runite rocks", loc("runiterock1"));
    try {
      h.tick(2);
      assert.equal(player.added.length, expected, `face ${Math.floor(value * 256)}`);
    } finally {
      restoreRandom();
      restore();
    }
  }
});

test("sunstone monolith: 53 Mining, 15 XP, pickaxe-speed rolls with an estimated chart, never depletes, no momentum, enhancers apply", () => {
  const rock = Mining.ROCKS.find((entry) => entry.objectName === "Sunstone monolith");
  assert.deepEqual([rock.level, rock.xp, rock.oreId, rock.petBase, rock.chance, rock.infinite, rock.momentum, rock.enhancers],
    [53, 15, core.ItemIdentifiers.SUNSTONE, 741600, [20, 70], true, false, true]);
  assert.equal(rock.fixedRollTicks, undefined, "the pickaxe sets the roll interval");
  assert.equal(rock.swingMessage, "You swing your pick at the monolith.");
  assert.deepEqual(rock.objectIds, [core.ObjectIdentifiers.SUNSTONE_MONOLITH]);

  const successes = [];
  const h = harness({ emit: (key, event) => { if (key === "mining:success") successes.push(event); } });
  const player = createPlayer({ pickaxe: ItemIds.RUNE_PICKAXE, level: 86 });
  // Recording 1002257: one success in four rolls at level 86 (25% here), at the rune pickaxe's 3-tick interval.
  withRandom([face(200), face(200), face(200), face(0)], () => {
    const { restore } = mineRock(h, player, "Sunstone monolith", core.ObjectIdentifiers.SUNSTONE_MONOLITH);
    try {
      h.tick(1);
      assert.deepEqual(player.spam, ["You swing your pick at the monolith."], "the recorded monolith swing line");
      h.tick(9);
      assert.deepEqual(player.added, [], "the first three rolls miss");
      h.tick(1);
      assert.deepEqual(player.added, [[core.ItemIdentifiers.SUNSTONE, 1]], "the fourth roll, eleven ticks in, succeeds");
      assert.deepEqual(player.xp.at(-1), [core.Skill.MINING, 15]);
      assert.equal(player.messages.at(-1), "You manage to mine some sunstone.");
      assert.ok(player.packets.sounds.includes(MINING_SUCCESS_SOUND));
      assert.deepEqual(h.registered, [], "the monolith never depletes");
      assert.equal(successes.at(-1).momentum, false, "the monolith does not start momentum");
      h.tick(2);
      assert.equal(player.added.length, 1, "the next roll waits the rune pickaxe's interval");
      h.tick(1);
      assert.deepEqual(player.added, [[core.ItemIdentifiers.SUNSTONE, 1], [core.ItemIdentifiers.SUNSTONE, 1]],
        "the next roll is three ticks later");
      assert.equal(Mining.isMiningActive(player), true);
    } finally {
      restore();
    }
  });

  // Better pickaxes roll sooner: at level 53 with every roll hitting, bronze rolls at ticks 2 and 10,
  // rune at 2, 5, 8 and 11.
  const countBy = (pickaxe) => {
    const hh = harness();
    const miner = createPlayer({ pickaxe, level: 53 });
    return withRandom(0, () => {
      const { restore } = mineRock(hh, miner, "Sunstone monolith", core.ObjectIdentifiers.SUNSTONE_MONOLITH);
      try {
        hh.tick(11);
        return miner.added.reduce((sum, [, amount]) => sum + amount, 0);
      } finally {
        restore();
      }
    });
  };
  assert.deepEqual([countBy(ItemIds.BRONZE_PICKAXE), countBy(ItemIds.RUNE_PICKAXE)], [2, 4]);

  const enhanced = harness({ emit: (key, request) => { if (key === "mining:extra-ore") request.bonuses.push({ message: "extra" }); } });
  const miner = createPlayer({ level: 53 });
  withRandom(0, () => {
    const { restore } = mineRock(enhanced, miner, "Sunstone monolith", core.ObjectIdentifiers.SUNSTONE_MONOLITH);
    try {
      enhanced.tick(2);
      assert.equal(miner.added.reduce((sum, [, amount]) => sum + amount, 0), 2, "an enhancer adds a sunstone");
      assert.deepEqual(miner.xp.map(([, amount]) => amount), [15, 15]);
    } finally {
      restore();
    }
  });

  const low = harness();
  const tooLow = createPlayer({ level: 52 });
  withRandom(0, () => {
    const { restore } = mineRock(low, tooLow, "Sunstone monolith", core.ObjectIdentifiers.SUNSTONE_MONOLITH);
    try {
      low.tick(11);
      assert.deepEqual(tooLow.added, []);
      assert.ok(tooLow.dialogues.some((chain) => String(chain.getDialogues().get(0)?.getText?.()).includes("Mining level of 53")));
    } finally {
      restore();
    }
  });
});

test("the pickaxe sets only how often the game rolls: a bronze pickaxe at 99 mines iron on the first roll", () => {
  // Iron at 99 is 351/256 (always): live 3139/3182 get the ore a tick after the swing, whatever the pickaxe's speed.
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.BRONZE_PICKAXE });
  const restoreRandom = scriptRandom([], 0.5);
  const { restore } = mineRock(h, player, "Iron rocks", loc("ironrock1"));
  try {
    h.tick(1);
    assert.deepEqual(player.added, []);
    h.tick(1);
    assert.deepEqual(player.added, [[ItemIds.IRON_ORE, 1]]);
  } finally {
    restoreRandom();
    restore();
  }
});

/** The ticks (after the click) on which rolls land, while each one fails and costs one Math.random for the gem pre-roll. */
function rollTicks({ pickaxe, rest = face(100), members = true, ticks = 12 }) {
  const { WorldDefinition } = core;
  const originalMembers = WorldDefinition.isMembersWorld;
  WorldDefinition.isMembersWorld = () => members;
  const h = harness();
  const player = createPlayer({ pickaxe, level: 99 });
  const originalRandom = Math.random;
  let calls = 0;
  Math.random = () => { calls++; return rest; };
  const { restore } = mineRock(h, player, "Runite rocks", loc("runiterock1"));
  const rolls = [];
  try {
    for (let tick = 1; tick <= ticks; tick++) {
      const before = calls;
      h.tick(1);
      if (calls > before) rolls.push(tick);
    }
    assert.deepEqual(player.added, [], "every roll failed");
  } finally {
    Math.random = originalRandom;
    WorldDefinition.isMembersWorld = originalMembers;
    restore();
  }
  return rolls;
}

test("rolls land the tick after the swing, then every pickaxe interval (Wiki Pickaxe)", () => {
  assert.deepEqual(rollTicks({ pickaxe: ItemIds.BRONZE_PICKAXE, ticks: 20 }), [2, 10, 18]);
  assert.deepEqual(rollTicks({ pickaxe: ItemIds.ADAMANT_PICKAXE }), [2, 6, 10]);
  assert.deepEqual(rollTicks({ pickaxe: ItemIds.RUNE_PICKAXE }), [2, 5, 8, 11]);
});

test("dragon, infernal and crystal pickaxes sometimes roll a tick early on members worlds only", () => {
  // Face 40 (0.158): under the dragon's 1/6 and the crystal's 1/4, so every interval is 2 ticks.
  for (const pickaxe of [ItemIds.DRAGON_PICKAXE, ItemIds.INFERNAL_PICKAXE, ItemIds.CRYSTAL_PICKAXE]) {
    assert.deepEqual(rollTicks({ pickaxe, rest: face(40) }), [2, 4, 6, 8, 10, 12], `pickaxe ${pickaxe}`);
  }
  // Face 50 (0.197): past the dragon's 1/6, still under the crystal's 1/4.
  assert.deepEqual(rollTicks({ pickaxe: ItemIds.DRAGON_PICKAXE, rest: face(50) }), [2, 5, 8, 11]);
  assert.deepEqual(rollTicks({ pickaxe: ItemIds.CRYSTAL_PICKAXE, rest: face(50) }), [2, 4, 6, 8, 10, 12]);
});

test("\"mining:roll-interval\" answers other mining content with the pickaxe's interval and its early rolls", () => {
  const { WorldDefinition } = core;
  const originalMembers = WorldDefinition.isMembersWorld;
  const originalRandom = Math.random;
  WorldDefinition.isMembersWorld = () => true;
  const h = harness();
  const ask = (pickaxe) => {
    const request = { pickaxe, ticks: null };
    h.events["mining:roll-interval"](request);
    return request.ticks;
  };
  try {
    Math.random = () => 0.1;
    assert.equal(ask({ attemptIntervalTicks: 3, fastRollChance: 1 / 6 }), 2, "a dragon pickaxe's early roll");
    assert.equal(ask({ attemptIntervalTicks: 3 }), 3, "a rune pickaxe never rolls early");
    core.WorldDefinition.isMembersWorld = () => false;
    for (const chance of [1 / 6, 1 / 4]) {
      assert.equal(ask({ attemptIntervalTicks: 3, fastRollChance: chance }), 3, "a virtual fast profile does not roll early on F2P");
    }
    core.WorldDefinition.isMembersWorld = () => true;
    Math.random = () => 0.5;
    assert.equal(ask({ attemptIntervalTicks: 3, fastRollChance: 1 / 6 }), 3);
  } finally {
    Math.random = originalRandom;
    WorldDefinition.isMembersWorld = originalMembers;
  }
});

test("the skilling timer carries over to the next rock: no fresh roll before the last interval ends", () => {
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.BRONZE_PICKAXE });
  const restoreRandom = scriptRandom([], 0.5);
  let mined = mineRock(h, player, "Iron rocks", loc("ironrock1"));
  try {
    h.tick(2);
    assert.equal(player.added.length, 1, "first ore at +2");
    mined.restore();
    mined = mineRock(h, player, "Iron rocks", loc("ironrock2"), 3286, 3368);
    h.tick(7);
    assert.equal(player.added.length, 1, "the bronze pickaxe's 8 ticks have not passed");
    h.tick(1);
    assert.equal(player.added.length, 2, "the next roll comes 8 ticks after the last");
  } finally {
    restoreRandom();
    mined.restore();
  }
});

test("tick manipulation: a skilling delay (knife on teak logs) replaces the pickaxe's interval with its 3 ticks", () => {
  // Wiki Tick_manipulation: the delay clears the timer the last roll left and sets it to 3, so a rock clicked on that
  // tick rolls 3 ticks later whatever the pickaxe; a delay already running is not extended.
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.BRONZE_PICKAXE });
  const restoreRandom = scriptRandom([], 0.5);
  const delay = () => h.events["skills:delay"]({ player, ticks: 3 });
  let mined = mineRock(h, player, "Iron rocks", loc("ironrock1"));
  try {
    h.tick(2);
    assert.equal(player.added.length, 1, "first ore at +2");
    for (const [x, ore] of [[3286, 2], [3284, 3], [3286, 4]]) {
      delay();
      mined.restore();
      mined = mineRock(h, player, "Iron rocks", loc("ironrock2"), x, 3368);
      h.tick(2);
      assert.equal(player.added.length, ore - 1, "the delay has not run out");
      h.tick(1);
      assert.equal(player.added.length, ore, "a roll every 3 ticks, not the bronze pickaxe's 8");
    }

    delay();
    h.tick(1);
    delay();
    mined.restore();
    mined = mineRock(h, player, "Iron rocks", loc("ironrock1"), 3284, 3368);
    h.tick(1);
    assert.equal(player.added.length, 4, "the second delay did not restart the first");
    h.tick(1);
    assert.equal(player.added.length, 5, "the roll comes when the first delay runs out");

    // Used partway through the pickaxe's interval a delay does nothing: the timer is still positive (Wiki: it is set
    // "if the timer is not positive"), so a mistimed one costs no ticks.
    h.tick(3);
    delay();
    mined.restore();
    mined = mineRock(h, player, "Iron rocks", loc("ironrock2"), 3286, 3368);
    h.tick(4);
    assert.equal(player.added.length, 5, "not 3 after the delay");
    h.tick(1);
    assert.equal(player.added.length, 6, "the bronze pickaxe's 8 ticks");
  } finally {
    restoreRandom();
    mined.restore();
  }
});

test("invisible boosts count past 99, a visible boost does not (Wiki Skilling success rate)", () => {
  // Runite: 19/256 at 99; a visible 105 still rolls as 99, an invisible +4 on 99 gives 20/256.
  const cases = [[105, 0, 0], [99, 4, 1]];
  for (const [level, boost, expected] of cases) {
    const h = harness({ emit: (key, request) => { if (key === "mining:level-boost") request.boost += boost; } });
    const player = createPlayer({ level });
    const restoreRandom = scriptRandom([0, face(19)]);
    const { restore } = mineRock(h, player, "Runite rocks", loc("runiterock1"));
    try {
      h.tick(2);
      assert.equal(player.added.length, expected, `level ${level} + ${boost}`);
    } finally {
      restoreRandom();
      restore();
    }
  }
});

/** The Mining Guild plugin's handlers for the events Mining asks, wired like the plugin manager does. */
function guildEvents() {
  const handlers = new Map();
  require("../plugins/areas/MiningGuild.plugin").register(new Proxy({
    core,
    onCustomEvent: (key, fn) => handlers.set(key, [...(handlers.get(key) ?? []), fn]),
  }, { get: (target, key) => target[key] ?? noop }));
  return (key, request) => { for (const fn of handlers.get(key) ?? []) fn(request); };
}

test("Mining Guild below 60 Mining (234/03285:506107): a chat line and a message box, 'You need a Mining level of 60 to access the Mining Guild.'", () => {
  const emit = guildEvents();
  const player = createPlayer({ level: 56, at: [3020, 3339] });
  const request = { player, objectId: core.ObjectIdentifiers.LADDER_354, handled: false };
  emit("ladders:climb", request);
  assert.equal(request.handled, true, "kept out");
  assert.deepEqual(player.messages, ["You need a Mining level of 60 to access the Mining Guild."], "the mesbox chat line too");
  const texts = player.dialogues.flatMap((chain) => [...chain.getDialogues().values()].map((d) => d.getText?.() ?? d.text));
  assert.deepEqual(texts, ["You need a Mining level of 60 to access the Mining Guild."]);
});

test("Mining Guild members' area (Wiki; recording 3285): iron empties for 4 ticks instead of 9, the timer says so", () => {
  const emit = guildEvents();
  for (const [x, y, ticks] of [[3030, 9720, 4], [3028, 9720, 4], [3032, 9737, 9]]) {
    const h = harness({ emit });
    const player = createPlayer({ at: [x - 1, y] });
    const restoreRandom = scriptRandom([], 0);
    const { rock, restore } = mineRock(h, player, "Iron rocks", loc("ironrock1"), x, y);
    try {
      for (let tick = 0; tick < 20 && !h.registered.length; tick++) h.tick(1);
      assert.equal(h.registered.length, 1, "mined out");
      assert.equal(player.packets.scripts.at(-1)[5], ticks, `timer at ${x},${y}`);
      h.tick(ticks - 1);
      assert.equal(h.registered.at(-1) === rock, false, "still empty a tick before");
      h.tick(1);
      assert.equal(h.registered.at(-1), rock, `back after ${ticks} ticks`);
    } finally {
      restoreRandom();
      restore();
    }
  }
});

test("runite (Wiki: 12 minutes, 6 in the Mining Guild and the Wilderness): the Wiki's Wilderness rocks are back after 600 ticks", () => {
  const wild = [
    [2964, 3933], [2948, 3914], [2976, 3937], // Frozen Waste Plateau
    [3059, 3885], [3060, 3884], // Lava Maze runite mine
    [3046, 10265], // Lava Maze Dungeon
  ];
  const elsewhere = [[2941, 9884], [2280, 3160]]; // the Heroes' Guild mine and Isafdar
  for (const [tiles, ticks] of [[wild, 600], [elsewhere, 1200]]) {
    for (const [x, y] of tiles) {
      core.RegionManager.loadMapFiles(x, y);
      const onMap = (MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? [])
        .find((object) => object.getDefinition()?.getName() === "Runite rocks");
      assert.ok(onMap, `the Wiki's runite rock is on the map at ${x},${y}`);
      const h = harness();
      const player = createPlayer({ level: 99, at: [x - 1, y] });
      const restoreRandom = scriptRandom([], 0);
      const { rock, restore } = mineRock(h, player, "Runite rocks", onMap.getId(), x, y);
      try {
        for (let tick = 0; tick < 20 && !h.registered.length; tick++) h.tick(1);
        assert.equal(h.registered.length, 1, "mined out");
        assert.equal(player.packets.scripts.at(-1)[5], ticks, `timer at ${x},${y}`);
        h.tick(ticks - 1);
        assert.equal(h.registered.at(-1) === rock, false, "still empty a tick before");
        h.tick(1);
        assert.equal(h.registered.at(-1) === rock, true, `back after ${ticks} ticks`);
      } finally {
        restoreRandom();
        restore();
      }
    }
  }
});

test("Mining Guild members' area (Wiki rock pages; 3285): half the respawn for its rocks, amethyst keeps 75 s", () => {
  const emit = guildEvents();
  const object = (x, y) => ({ getLocation: () => new core.Location(x, y, 0) });
  const ticksFor = (rock, x, y, ticks) => { const request = { object: object(x, y), rock, ticks }; emit("mining:respawn-ticks", request); return request.ticks; };
  // Members' area: iron 5.4 s -> 2.4 s, mithril 2 min -> 1 min (99 in 3285), adamantite 4 -> 2 min, runite 12 -> 6 min.
  assert.deepEqual([ticksFor("Iron rocks", 3030, 9720, 9), ticksFor("Mithril rocks", 3032, 9716, 200),
    ticksFor("Adamantite rocks", 3039, 9722, 400), ticksFor("Runite rocks", 3056, 9721, 1200)], [4, 100, 200, 600]);
  assert.equal(ticksFor("Amethyst crystals", 3023, 9698, 125), 125, "amethyst's Wiki time is already the guild's");
  // The free-to-play half, the corridors' far ends and the surface keep the normal time.
  assert.deepEqual([ticksFor("Mithril rocks", 3046, 9733, 200), ticksFor("Adamantite rocks", 3034, 9732, 400),
    ticksFor("Iron rocks", 3032, 9737, 9), ticksFor("Iron rocks", 3285, 3368, 9)], [200, 400, 9, 9]);
});

test("Mining Guild members' area (Wiki Mining Guild): an invisible +7 Mining on the success rolls, only inside it", () => {
  const emit = guildEvents();
  const boost = (x, y) => { const request = { player: createPlayer({ at: [x, y] }), boost: 0 }; emit("mining:level-boost", request); return request.boost; };
  assert.deepEqual([boost(3025, 9721), boost(3019, 9731), boost(3043, 9729), boost(3001, 9711)], [7, 7, 7, 7]);
  assert.deepEqual([boost(3034, 9737), boost(3019, 9734), boost(3043, 9730), boost(3025, 3338)], [0, 0, 0, 0]);
  // Runite is 19/256 at 99 and 20/256 at 106: face 19 only lands with the guild's +7 on a level 99.
  for (const [at, expected] of [[[3030, 9726], 1], [[3034, 9737], 0]]) {
    const h = harness({ emit });
    const player = createPlayer({ level: 99, at });
    const restoreRandom = scriptRandom([0, face(19)]);
    const { restore } = mineRock(h, player, "Runite rocks", loc("runiterock1"), at[0] + 1, at[1]);
    try {
      h.tick(2);
      assert.equal(player.added.length, expected, `standing at ${at}`);
    } finally {
      restoreRandom();
      restore();
    }
  }
});

test("a gem pre-roll hit gives a gem instead of the ore: no XP, no sound, the rock stays (403)", () => {
  const h = harness();
  const player = createPlayer();
  // Gem roll on face 255, then the gem table (70 nothing, 32 sapphire, 16 emerald, 8 ruby, 2 diamond of 128): 0.6 -> sapphire.
  const restoreRandom = scriptRandom([face(255), 0.6], 0.99);
  const { restore } = mineRock(h, player, "Iron rocks", loc("ironrock1"));
  try {
    h.tick(2);
    assert.deepEqual(player.added, [[ItemIds.UNCUT_SAPPHIRE, 1]]);
    assert.equal(player.messages.at(-1), "You just found a Sapphire!");
    assert.deepEqual(player.xp, []);
    assert.deepEqual(player.packets.sounds, []);
    assert.deepEqual(h.registered, [], "the rock is not mined out");
    assert.equal(Mining.isMiningActive(player), true, "mining goes on");
  } finally {
    restoreRandom();
    restore();
  }
  const table = [[0.1, null], [0.85, ItemIds.UNCUT_EMERALD, "You just found an Emerald!"], [0.95, ItemIds.UNCUT_RUBY, "You just found a Ruby!"], [0.995, ItemIds.UNCUT_DIAMOND, "You just found a Diamond!"]];
  for (const [roll, itemId, message] of table) {
    const h2 = harness();
    const miner = createPlayer();
    const restoreGem = scriptRandom([face(255), roll], 0.99);
    const mined = mineRock(h2, miner, "Iron rocks", loc("ironrock1"));
    try {
      h2.tick(2);
      assert.deepEqual(miner.added, itemId ? [[itemId, 1]] : [], `table roll ${roll}`);
      if (message) assert.equal(miner.messages.at(-1), message);
      assert.deepEqual(h2.registered, [], "no ore either way");
    } finally {
      restoreGem();
      mined.restore();
    }
  }
});

test("a gem going into an open gem bag: the find line first, then the bag's (Wiki Transcript:Gem bag)", () => {
  const GemBag = require("../plugins/items/storage/GemBag.StorageItems");
  const player = createPlayer();
  // An open gem bag answering "storage:gather" as StorageItems does: it takes the gem and says so.
  const h = harness({
    emit: (key, request) => {
      if (key !== "storage:gather") return;
      request.stored = request.amount;
      request.player.sendMessage(GemBag.STRAIGHT_IN);
    },
  });
  const restoreRandom = scriptRandom([face(255), 0.6], 0.99);
  const { restore } = mineRock(h, player, "Iron rocks", loc("ironrock1"));
  try {
    h.tick(2);
    assert.deepEqual(player.messages.slice(-2), ["You just found a Sapphire!", GemBag.STRAIGHT_IN]);
    assert.deepEqual(player.added, [], "the bag took it");
  } finally {
    restoreRandom();
    restore();
  }
});

test("a charged amulet of glory adds a 3/256 gem roll when the first one misses", () => {
  const { ItemIdentifiers } = core;
  for (const [amulet, expected] of [[ItemIdentifiers.AMULET_OF_GLORY_4_, ItemIds.UNCUT_SAPPHIRE], [ItemIdentifiers.AMULET_OF_ETERNAL_GLORY, ItemIds.UNCUT_SAPPHIRE], [ItemIdentifiers.AMULET_OF_GLORY, ItemIds.IRON_ORE], [-1, ItemIds.IRON_ORE]]) {
    const h = harness();
    const player = createPlayer({ amulet });
    // First gem roll misses (face 100), the glory's roll hits on face 253, then 0.6 -> sapphire. Without a charged glory
    // the 253 is the ore roll instead, which iron at 99 always passes.
    const restoreRandom = scriptRandom([face(100), face(253), 0.6], 0.99);
    const { restore } = mineRock(h, player, "Iron rocks", loc("ironrock1"));
    try {
      h.tick(2);
      assert.deepEqual(player.added, [[expected, 1]], `amulet ${amulet}`);
    } finally {
      restoreRandom();
      restore();
    }
  }
});

/** The essence a miner at `level` gets from the outcrops on a members' or free world. */
function essenceMined(level, members) {
  const { WorldDefinition } = core;
  const originalMembers = WorldDefinition.isMembersWorld;
  WorldDefinition.isMembersWorld = () => members;
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.BRONZE_PICKAXE, level });
  const restoreRandom = scriptRandom([], 0.999);
  const { restore } = mineRock(h, player, "Rune essence", core.ObjectIdentifiers.RUNE_ESSENCE);
  try {
    h.tick(10);
    return player.added;
  } finally {
    restoreRandom();
    restore();
    WorldDefinition.isMembersWorld = originalMembers;
  }
}

test("rune essence: every roll gives essence and there is no gem pre-roll (Wiki Pure essence)", () => {
  assert.deepEqual(essenceMined(30, true), [[ItemIds.PURE_ESSENCE, 1], [ItemIds.PURE_ESSENCE, 1]], "rolls at +2 and +10");
});

// Wiki (Rune Essence mine): "Free players, or members with less than level 30 Mining, will mine rune essence from the
// outcrops"; "Members with a Mining level of 30 or higher will start mining pure essence".
test("the essence mine: rune essence on a free world or below 30 Mining, pure essence for members from 30", () => {
  assert.deepEqual(essenceMined(29, true), [[ItemIds.RUNE_ESSENCE, 1], [ItemIds.RUNE_ESSENCE, 1]], "a member at 29");
  assert.deepEqual(essenceMined(99, false), [[ItemIds.RUNE_ESSENCE, 1], [ItemIds.RUNE_ESSENCE, 1]], "99 on a free world");
  assert.deepEqual(essenceMined(30, true), [[ItemIds.PURE_ESSENCE, 1], [ItemIds.PURE_ESSENCE, 1]], "a member at 30");
});

/** Mines `name` with every roll on face 0 (no gem, a hit, the first outcome), following a staged rock's new locs. */
function mineAll(h, player, name, rockId) {
  const rock = new GameObject(rockId, new core.Location(3285, 3368, 0), 10, 0, null);
  const original = MapObjects.get;
  MapObjects.get = (id) => [rock, ...h.registered].reverse().find((object) => object.getId() === id) ?? null;
  h.interactions.get(name).Mine({ player, object: rock, definition: { getName: () => name } });
  return { rock, restore: () => { MapObjects.get = original; } };
}

test("mining gloves: eligible rocks use the tier save table, with granite as a negative control", () => {
  assert.equal(core.WorldDefinition.isMembersWorld(), true);
  const tiers = [-1, core.ItemIdentifiers.MINING_GLOVES, core.ItemIdentifiers.SUPERIOR_MINING_GLOVES,
    core.ItemIdentifiers.EXPERT_MINING_GLOVES];
  const standard = [0, 1, 2, 3], superior = [0, 0, 1, 2], expert = [0, 0, 0, 1], none = [0, 0, 0, 0];
  const rows = [
    ["Copper rocks", standard], ["Tin rocks", standard], ["Iron rocks", standard],
    ["Silver rocks", standard], ["Lead rocks", standard, "leadrock1"], ["Coal rocks", standard],
    ["Gold rocks", standard], ["Mithril rocks", superior], ["Adamantite rocks", superior],
    ["Sandstone rocks", expert], ["Sunstone rocks", expert, "sunstonerock1"],
    ["Runite rocks", expert], ["Amethyst crystals", expert, "amethystrock1", 2], ["Granite rocks", none],
  ];
  for (const [name, saves, gameval, base = 1] of rows) for (let tier = 0; tier < tiers.length; tier++) {
    const h = harness(), player = createPlayer();
    const items = [];
    if (tiers[tier] > 0) items[core.Equipment.HANDS_SLOT] = { getId: () => tiers[tier] };
    player.getEquipment = () => ({ getItems: () => items });
    const entry = Mining.ROCKS.find(rock => rock.objectName === name);
    assert.ok(entry, name);
    const id = gameval ? loc(gameval) : entry.objectIds[0];
    assert.ok(id >= 0, name);
    const restoreRandom = scriptRandom([], 0);
    const { restore } = mineAll(h, player, name, id);
    try {
      h.tick(12);
      assert.equal(player.added.reduce((sum, [, amount]) => sum + amount, 0), base + saves[tier], `${name}, tier ${tier}`);
      assert.equal(player.xp.length, base + saves[tier], `${name}, tier ${tier}: XP per successful gather`);
      assert.ok(h.registered.length > 0, `${name}, tier ${tier}: rock depleted`);
    } finally {
      restoreRandom();
      restore();
    }
  }
});

test("mining gloves: a shared rock budget remains bounded across a tier swap and competing miners", () => {
  const h = harness(), first = createPlayer(), items = [];
  const hands = core.Equipment.HANDS_SLOT;
  items[hands] = { getId: () => core.ItemIdentifiers.MINING_GLOVES };
  first.getEquipment = () => ({ getItems: () => items });
  const restoreRandom = scriptRandom([], 0);
  const mined = mineAll(h, first, "Iron rocks", loc("ironrock2"));
  try {
    h.tick(2);
    assert.equal(first.added.length, 1);
    assert.equal(h.registered.length, 0, "basic gloves saved the standing rock once");
    items[hands] = { getId: () => core.ItemIdentifiers.EXPERT_MINING_GLOVES };
    h.tick(9);
    assert.equal(first.added.length, 4, "upgrading does not restart the rock's save budget");
    assert.ok(h.registered.length > 0, "the rock is eventually exhausted");
  } finally {
    restoreRandom();
    mined.restore();
  }

  const h2 = harness(), a = createPlayer(), b = createPlayer(), gloves = [];
  gloves[hands] = { getId: () => core.ItemIdentifiers.MINING_GLOVES };
  a.getEquipment = b.getEquipment = () => ({ getItems: () => gloves });
  const restoreSecondRandom = scriptRandom([], 0);
  const shared = mineAll(h2, a, "Iron rocks", loc("ironrock2"));
  try {
    h2.interactions.get("Iron rocks").Mine({ player: b, object: shared.rock, definition: { getName: () => "Iron rocks" } });
    h2.tick(2);
    assert.equal(a.added.length + b.added.length, 2);
    assert.ok(h2.registered.length > 0, "two miners cannot each renew a basic save for the same rock");
  } finally {
    restoreSecondRandom();
    shared.restore();
  }
});

test("mining gloves: a free-to-play world does not apply their save", () => {
  const h = harness(), player = createPlayer(), gloves = [];
  gloves[core.Equipment.HANDS_SLOT] = { getId: () => core.ItemIdentifiers.EXPERT_MINING_GLOVES };
  player.getEquipment = () => ({ getItems: () => gloves });
  const previousMembers = core.WorldDefinition.isMembersWorld;
  core.WorldDefinition.isMembersWorld = () => false;
  const restoreRandom = scriptRandom([], 0);
  const mined = mineAll(h, player, "Iron rocks", loc("ironrock2"));
  try {
    h.tick(2);
    assert.equal(player.added.length, 1);
    assert.ok(h.registered.length > 0);
  } finally {
    core.WorldDefinition.isMembersWorld = previousMembers;
    restoreRandom();
    mined.restore();
  }
});

test("mining gloves: the depletion hook observes each attempt and can retain its four-ore limit", () => {
  const tiers = [-1, core.ItemIdentifiers.MINING_GLOVES, core.ItemIdentifiers.SUPERIOR_MINING_GLOVES,
    core.ItemIdentifiers.EXPERT_MINING_GLOVES];
  for (let tier = 0; tier < tiers.length; tier++) {
    const seen = [];
    const h = harness({ emit: (key, event) => {
      if (key !== "mining:deplete-rock") return;
      seen.push(event.handled);
      if (seen.length < 4) event.handled = true;
    } });
    const player = createPlayer(), gloves = [];
    if (tiers[tier] > 0) gloves[core.Equipment.HANDS_SLOT] = { getId: () => tiers[tier] };
    player.getEquipment = () => ({ getItems: () => gloves });
    const restoreRandom = scriptRandom([], 0);
    const mined = mineAll(h, player, "Iron rocks", loc("ironrock2"));
    try {
      h.tick(12);
      assert.equal(player.added.length, 4, `tier ${tier}: four ores, not repeated glove budgets`);
      assert.deepEqual(seen, Array.from({ length: 4 }, (_, index) => index < tier));
      assert.ok(h.registered.length > 0, "the hook's fourth ore depleted the rock");
    } finally {
      restoreRandom();
      mined.restore();
    }
  }
});

test("expert gloves: a content-kept amethyst wall does not redraw its spent base yield or save", () => {
  const seen = [];
  const h = harness({ emit: (key, event) => {
    if (key !== "mining:deplete-rock") return;
    seen.push(event.handled);
    if (seen.length === 2) event.handled = true;
  } });
  const player = createPlayer(), gloves = [];
  gloves[core.Equipment.HANDS_SLOT] = { getId: () => core.ItemIdentifiers.EXPERT_MINING_GLOVES };
  player.getEquipment = () => ({ getItems: () => gloves });
  const restoreRandom = scriptRandom([], 0);
  const mined = mineAll(h, player, "Amethyst crystals", loc("amethystrock1"));
  try {
    h.tick(14);
    assert.equal(player.added.length, 4, "two base, one glove save, one content save");
    assert.deepEqual(seen, [true, false, false]);
    assert.ok(h.registered.length > 0);
  } finally {
    restoreRandom();
    mined.restore();
  }
});

test("rune essence (70, 3027): sound 3600 and the ore counter with each essence, and no chat line", () => {
  const h = harness();
  // Recorded at 31 Mining (227/00070 levels up to 32): pure essence.
  const player = createPlayer({ level: 30, pickaxe: ItemIds.BRONZE_PICKAXE });
  const restoreRandom = scriptRandom([], 0.999);
  const { restore } = mineRock(h, player, "Rune essence", core.ObjectIdentifiers.RUNE_ESSENCE);
  try {
    h.tick(2);
    assert.deepEqual(player.added, [[ItemIds.PURE_ESSENCE, 1]]);
    assert.deepEqual(player.messages, ["You swing your pick at the rock."], "no essence line");
    assert.deepEqual(player.packets.sounds, [MINING_SUCCESS_SOUND]);
    assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 1]]);
  } finally {
    restoreRandom();
    restore();
  }
});

test("mining lines are spam, and each roll replays the swing (3139, 3162, 468)", () => {
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.BRONZE_PICKAXE });
  const swing = 625; // human_mining_bronze_pickaxe
  const restoreRandom = scriptRandom([], face(100));
  const { restore } = mineRock(h, player, "Runite rocks", loc("runiterock1"));
  try {
    h.tick(18);
    // The swing at +1, then a roll at +2, +10 and +18 (bronze: 8 ticks), each resending the sequence.
    assert.deepEqual(player.animations, [swing, swing, swing, swing]);
    assert.deepEqual(player.spam, ["You swing your pick at the rock."]);
  } finally {
    restoreRandom();
    restore();
  }
  const miner = createPlayer();
  const h2 = harness();
  const restoreHit = scriptRandom([], 0);
  const mined = mineRock(h2, miner, "Iron rocks", loc("ironrock1"));
  try {
    h2.tick(2);
    assert.deepEqual(miner.spam, ["You swing your pick at the rock.", "You manage to mine some iron."]);
    assert.equal(miner.animations.at(-1), RESET_ANIMATION, "the ore that empties the rock stops the swing");
  } finally {
    restoreHit();
    mined.restore();
  }
});

test("Mine on a mined-out rock stops the swing and plays 2661 (3139)", () => {
  const h = harness();
  const player = createPlayer();
  const event = { player, object: { getId: () => loc("rocks2") } };
  h.interactions.get("Rocks").Mine(event);
  assert.deepEqual(player.animations, [RESET_ANIMATION]);
  assert.deepEqual(player.packets.sounds, [2661]);
  assert.deepEqual(player.messages, ["There is currently no ore available in this rock."]);
  assert.deepEqual(player.spam, [], "a game message");
});

test("barronite (1636; Wiki): wall swings, the rock stays through its ores, then runs out after 20 seconds", () => {
  const { Sounds } = core;
  const original = Sounds.playAreaSound;
  const areaSounds = [];
  Sounds.playAreaSound = (options) => areaSounds.push(options);
  const h = harness();
  const player = createPlayer({ pickaxe: ItemIds.INFERNAL_PICKAXE });
  const item = { getId: () => ItemIds.INFERNAL_PICKAXE, getMetaValue: () => undefined };
  const inventory = player.getInventory();
  player.getInventory = () => ({ ...inventory, contains: (id) => id === ItemIds.INFERNAL_PICKAXE, getItems: () => [item] });
  // Face 50: no gem, under barronite's 101/256 at 99, and past the infernal's 1/6 early roll.
  const restoreRandom = scriptRandom([], face(50));
  const { rock, restore } = mineRock(h, player, "Barronite rocks", loc("camdozaalrock1"));
  try {
    h.tick(2);
    assert.equal(player.animations[0], core.CacheDefinitions.getSeqId("human_mining_infernal_pickaxe_wall"));
    assert.equal(player.added.length, 1, "an ore at +2");
    assert.deepEqual(h.registered, [], "the rock stays standing");
    assert.equal(Mining.isMiningActive(player), true);
    h.tick(30);
    assert.deepEqual(h.registered, [], "still standing at +32");
    h.tick(1);
    assert.equal(h.registered[0].getId(), loc("camdozaalrock1_empty"), "runs out 33 ticks (20 s) in");
    assert.deepEqual(areaSounds.map((sound) => [sound.soundId, sound.delay, sound.radius, sound.x, sound.y]), [[2661, 10, 1, rock.getLocation().getX(), rock.getLocation().getY()]]);
    assert.equal(player.animations.at(-1), RESET_ANIMATION);
    assert.equal(Mining.isMiningActive(player), false);
  } finally {
    Sounds.playAreaSound = original;
    restoreRandom();
    restore();
  }
});

test("a respawned barronite rock gets a fresh 20 seconds, and so does one content keeps standing", () => {
  const { Sounds } = core;
  const original = Sounds.playAreaSound;
  Sounds.playAreaSound = noop;
  const restoreRandom = scriptRandom([], 0.99);
  try {
    // Two full cycles on one rock: run out at 33, respawn after 100, run out again 33 mining ticks later.
    const h = harness();
    const player = createPlayer();
    const { rock, restore } = mineRock(h, player, "Barronite rocks", loc("camdozaalrock1"));
    try {
      h.tick(33);
      assert.equal(h.registered.length, 1, "first cycle runs out at 33");
      h.tick(100);
      assert.equal(h.registered.at(-1), rock, "the same rock respawns");
      h.interactions.get("Barronite rocks").Mine({ player, object: rock, definition: { getName: () => "Barronite rocks" } });
      h.tick(32);
      assert.equal(h.registered.length, 2, "standing through the second cycle's tick 32");
      assert.equal(Mining.isMiningActive(player), true);
      h.tick(1);
      assert.equal(h.registered.at(-1).getId(), loc("camdozaalrock1_empty"), "second cycle runs out at 33");
    } finally {
      restore();
    }

    // "mining:deplete-rock" keeps it standing: mining goes on, and the next try is 33 ticks later.
    const kept = [];
    const keeper = harness({ emit: (key, event) => { if (key === "mining:deplete-rock") { kept.push(event); event.handled = true; } } });
    const miner = createPlayer();
    const mined = mineRock(keeper, miner, "Barronite rocks", loc("camdozaalrock1"));
    try {
      keeper.tick(33);
      assert.equal(kept.length, 1);
      assert.equal(Mining.isMiningActive(miner), true, "a kept rock is mined on");
      keeper.tick(32);
      assert.equal(kept.length, 1, "no depletion every tick after the first");
      keeper.tick(1);
      assert.equal(kept.length, 2);
      assert.deepEqual(keeper.registered, []);
    } finally {
      mined.restore();
    }
  } finally {
    Sounds.playAreaSound = original;
    restoreRandom();
  }
});

test("a Mining cape's extra sandstone is the same size, with its line, XP and count (3165)", () => {
  const cape = "Your cape allows you to mine an additional ore.";
  const h = harness({ emit: (key, request) => { if (key === "mining:extra-ore") request.bonuses.push({ message: cape }); } });
  const player = createPlayer();
  const restoreRandom = scriptRandom([0.99, 0.99, 0.99, 0], 0.99);
  const { restore } = mineRock(h, player, "Sandstone rocks", loc("enakh_sandstone_rocks"));
  try {
    h.tick(2);
    assert.deepEqual(player.spam.slice(-2), ["You manage to quarry some sandstone.", cape]);
    assert.deepEqual(player.added.map(([id, amount]) => [itemName(id), amount]), [["Sandstone (1kg)", 1], ["Sandstone (1kg)", 1]]);
    assert.deepEqual(player.xp.map(([, amount]) => amount), [30, 30]);
    assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 1], [ORE_MINED_VARP, 2]]);
  } finally {
    restoreRandom();
    restore();
  }
});

test("an ore handed over as it is mined (\"mining:hand-over\"): the line names who took it, no ore, sound or count (1757)", () => {
  const h = harness({ emit: (key, request) => { if (key === "mining:hand-over") request.taker = "Miner Magnus"; } });
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineRock(h, player, "Coal rocks", loc("coalrock2"));
  try {
    h.tick(2);
    assert.equal(player.spam.at(-1), "You manage to mine some coal, and give it to Miner Magnus.");
    assert.deepEqual(player.added, []);
    assert.deepEqual(player.packets.sounds, []);
    assert.deepEqual(player.packets.configs, []);
    assert.equal(player.xp.at(-1)[1], 50, "the XP is still given");
    assert.equal(h.registered[0].getId(), loc("rocks2"));
  } finally {
    restoreRandom();
    restore();
  }
});

test("lead rocks (Wiki): 25 Mining, 40.5 XP, mined out as their own leadrock1_empty, which says it is empty", () => {
  const h = harness();
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineAll(h, player, "Lead rocks", loc("leadrock1"));
  try {
    h.tick(2);
    assert.equal(player.messages.at(-1), "You manage to mine some lead.");
    assert.deepEqual(player.added, [[core.ItemIdentifiers.LEAD_ORE, 1]]);
    assert.equal(player.xp.at(-1)[1], 40.5);
    assert.equal(h.registered.at(-1).getId(), loc("leadrock1_empty"));
    assert.equal(player.packets.scripts.at(-1)[5], 10, "6 s respawn");
    assert.equal(Mining.isMiningActive(player), false);
  } finally {
    restoreRandom();
    restore();
  }
  const event = { player, object: { getId: () => loc("leadrock1_empty") } };
  h.interactions.get("Rocks").Mine(event);
  assert.equal(event.handled, true);
  assert.equal(player.messages.at(-1), "There is currently no ore available in this rock.");
});

test("nickel rocks (Wiki) give 2-16 ores before going, and ask the enhancers (Varrock armour 4 applies)", () => {
  let extraAsked = false;
  const h = harness({ emit: (key) => { if (key === "mining:extra-ore") extraAsked = true; } });
  const player = createPlayer();
  // Face 0 draws the least: two ores.
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineAll(h, player, "Nickel rocks", loc("nickelrock1"));
  try {
    h.tick(2);
    assert.equal(player.added.length, 1);
    assert.deepEqual(h.registered, [], "the rock holds a second ore");
    assert.equal(Mining.isMiningActive(player), true);
    h.tick(3);
    assert.deepEqual(player.added, [[core.ItemIdentifiers.NICKEL_ORE, 1], [core.ItemIdentifiers.NICKEL_ORE, 1]]);
    assert.equal(h.registered.at(-1).getId(), loc("nickelrock1_empty"));
    // Wiki (Mining enhancers): Varrock armour 4 adds nickel; the cape and ring stop below its level.
    assert.equal(extraAsked, true);
  } finally {
    restoreRandom();
    restore();
  }
});

test("rubium rocks (Wiki): two splinters a success from 72, at least two successes, then a 1/6 chance each", () => {
  const h = harness();
  const player = createPlayer({ level: 72 });
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineAll(h, player, "Rubium rocks", loc("rubiumrock1"));
  try {
    h.tick(2);
    assert.deepEqual(player.added, [[core.ItemIdentifiers.RUBIUM_SPLINTERS, 2]]);
    assert.deepEqual(h.registered, [], "never after the first");
    h.tick(3);
    assert.equal(h.registered.at(-1).getId(), loc("rubiumrock1_empty"), "face 0 is under 1/6");
  } finally {
    restoreRandom();
    restore();
  }
  const low = createPlayer({ level: 71 });
  const h2 = harness();
  const restoreLow = scriptRandom([], 0);
  const mined = mineAll(h2, low, "Rubium rocks", loc("rubiumrock1"));
  try {
    h2.tick(2);
    assert.deepEqual(low.added, [[core.ItemIdentifiers.RUBIUM_SPLINTERS, 1]]);
  } finally {
    restoreLow();
    mined.restore();
  }
});

test("a full inventory still mines a stackable ore the player already holds", () => {
  const h = harness();
  const player = createPlayer({ full: true });
  const inventory = player.getInventory();
  player.getInventory = () => ({ ...inventory, contains: (id) => id === ItemIds.RUNE_PICKAXE || id === core.ItemIdentifiers.RUBIUM_SPLINTERS });
  const { restore } = mineAll(h, player, "Rubium rocks", loc("rubiumrock1"));
  restore();
  assert.deepEqual(player.dialogues, []);
  assert.equal(Mining.isMiningActive(player), true);
});

test("gem rocks (227/1846, 1858; Wiki table): the gem's line, sound 2655, 65 XP, gemrock -> rocks2, and a glory's chart", () => {
  const h = harness();
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineAll(h, player, "Gem rocks", loc("gemrock"));
  try {
    h.tick(2);
    assert.equal(player.messages.at(-1), "You just mined an Opal!");
    assert.deepEqual(player.added, [[core.ItemIdentifiers.UNCUT_OPAL, 1]]);
    assert.ok(player.packets.sounds.includes(2655));
    assert.ok(!player.packets.sounds.includes(MINING_SUCCESS_SOUND));
    assert.equal(player.xp.at(-1)[1], 65);
    assert.deepEqual(player.packets.configs, [[ORE_MINED_VARP, 1]], "recorded: gems count as ore mined");
    assert.equal(h.registered.at(-1).getId(), loc("rocks2"));
    assert.equal(player.packets.scripts.at(-1)[5], 99);
  } finally {
    restoreRandom();
    restore();
  }
  // Level 41 (the rune pickaxe's): 46/256 plain, 136/256 with a charged glory; face 50 tells them apart.
  for (const [amulet, expected] of [[-1, 0], [core.ItemIdentifiers.AMULET_OF_GLORY_4_, 1]]) {
    const h2 = harness();
    const miner = createPlayer({ level: 41, amulet });
    const restoreRoll = scriptRandom([face(50)], 0);
    const mined = mineAll(h2, miner, "Gem rocks", loc("gemrock1"));
    try {
      h2.tick(2);
      assert.equal(miner.added.length, expected, `amulet ${amulet}`);
    } finally {
      restoreRoll();
      mined.restore();
    }
  }
  const byWeight = Mining.ROCKS.find((rock) => rock.objectName === "Gem rocks").outcomes.map((o) => [itemName(o.itemId), o.weight]);
  assert.deepEqual(byWeight, [["Uncut opal", 60], ["Uncut jade", 30], ["Uncut red topaz", 15], ["Uncut sapphire", 9], ["Uncut emerald", 5], ["Uncut ruby", 5], ["Uncut diamond", 4]]);
});

test("amethyst crystals (233-234, Leagues): wall swings, 240 XP, two or three before the empty wall, which says it is empty", () => {
  const h = harness();
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const wall = new GameObject(loc("amethystrock1"), new core.Location(3285, 3368, 0), 0, 0, null);
  const original = MapObjects.get;
  MapObjects.get = (id) => [wall, ...h.registered].reverse().find((object) => object.getId() === id) ?? null;
  h.interactions.get("Amethyst crystals").Mine({ player, object: wall, definition: { getName: () => "Amethyst crystals" } });
  try {
    h.tick(1);
    assert.equal(player.animations.at(-1), core.CacheDefinitions.getSeqId("human_mining_rune_pickaxe_wall"));
    h.tick(1);
    assert.equal(player.messages.at(-1), "You manage to mine some amethyst.");
    assert.equal(player.xp.at(-1)[1], 240);
    assert.deepEqual(h.registered, []);
    h.tick(3);
    const empty = h.registered.at(-1);
    assert.equal(empty.getId(), loc("amethystrock_empty"));
    const [, , locId, shape, , ticks] = player.packets.scripts.at(-1);
    assert.deepEqual([locId, shape, ticks], [loc("amethystrock_empty"), 0, 125], "the wall's own shape (recorded 0)");
  } finally {
    restoreRandom();
    MapObjects.get = original;
  }
  const event = { player, object: { getId: () => loc("amethystrock_empty") } };
  h.interactions.get("Empty wall").Mine(event);
  assert.equal(player.messages.at(-1), "There is currently no ore available in this rock.");
});

test("daeyalt rocks (226-231): sang wall swings, sound 2998, one stage down per ore, then empty, and back whole", () => {
  const h = harness();
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { rock, restore } = mineAll(h, player, "Daeyalt rocks", loc("area_sanguine_mine_minerocks_01"));
  try {
    h.tick(1);
    assert.equal(player.animations.at(-1), core.CacheDefinitions.getSeqId("sang_mining_wall_rune_pickaxe"));
    h.tick(1);
    assert.equal(player.messages.at(-1), "You manage to mine some ore.");
    assert.deepEqual(player.added, [[core.ItemIdentifiers.DAEYALT_ORE, 1]]);
    assert.equal(core.CacheDefinitions.getObjId("sang_jas_ore"), core.ItemIdentifiers.DAEYALT_ORE);
    assert.ok(player.packets.sounds.includes(2998));
    assert.equal(h.registered.at(-1).getId(), loc("area_sanguine_mine_minerocks_02"));
    h.tick(3);
    assert.equal(h.registered.at(-1).getId(), loc("area_sanguine_mine_minerocks_03"));
    h.tick(3);
    assert.equal(h.registered.at(-1).getId(), loc("area_sanguine_mine_minerocks_04"));
    assert.equal(player.messages.at(-1), "This rock face is now empty.");
    assert.equal(player.added.length, 3);
    assert.equal(Mining.isMiningActive(player), false);
    h.tick(47);
    assert.equal(h.registered.at(-1).getId(), loc("area_sanguine_mine_minerocks_01"), "grows back whole");
    assert.equal(h.registered.at(-1).getLocation().getX(), rock.getLocation().getX());
  } finally {
    restoreRandom();
    restore();
  }
});

test("calcified rocks (1105; Wiki): wall swings, shards or a deposit, each shard counted, then out with the first ore after 117 ticks", () => {
  const { Sounds } = core;
  const original = Sounds.playAreaSound;
  const areaSounds = [];
  Sounds.playAreaSound = (options) => areaSounds.push(options);
  const h = harness();
  // The first water cycle is drawn at 117-146 ticks when the plugin attaches; this test runs 119, so a draw of
  // 117 or 118 would wet the rock mid-test. The water has its own tests.
  require(CALCIFIED_WATER)._test.cycle.nextOoze = Infinity;
  const player = createPlayer();
  // Roll 1: no gem, a hit, shards, three of them; roll 2: a deposit; then single shards on every roll.
  const restoreRandom = scriptRandom([0, 0, 0, 0.99, 0, 0, 0.995], 0);
  const { rock, restore } = mineRock(h, player, "Calcified rocks", loc("varlamore_mining_rock04"));
  try {
    h.tick(2);
    assert.equal(player.animations[0], core.CacheDefinitions.getSeqId("human_mining_rune_pickaxe_wall"));
    assert.equal(player.spam.at(-1), "You manage to chip off some bone shards.");
    assert.deepEqual(player.added, [[core.ItemIdentifiers.BLESSED_BONE_SHARDS, 3]]);
    assert.deepEqual(player.xp.at(-1), [core.Skill.MINING, 33]);
    assert.deepEqual(player.packets.configs.at(-1), [ORE_MINED_VARP, 3], "each shard counts (1105: +3 for three)");
    h.tick(3);
    assert.equal(player.spam.at(-1), "You manage to mine a calcified deposit.");
    assert.deepEqual(player.added.at(-1), [core.ItemIdentifiers.CALCIFIED_DEPOSIT, 1]);
    assert.deepEqual(player.xp.at(-1), [core.Skill.MINING, 36]);
    assert.deepEqual(player.packets.configs.at(-1), [ORE_MINED_VARP, 4]);
    // Rolls land on +2, +5, ... +116 with the timer still running; the one on +119 is past it.
    h.tick(113);
    assert.deepEqual(h.registered, [], "still standing at +118");
    assert.equal(player.added.length, 39);
    h.tick(1);
    assert.equal(player.added.length, 40, "the last ore still comes");
    assert.equal(h.registered[0].getId(), loc("varlamore_mining_rock_empty04"));
    assert.deepEqual(areaSounds.map((sound) => [sound.soundId, sound.delay, sound.radius, sound.x, sound.y]), [[2661, 10, 1, rock.getLocation().getX(), rock.getLocation().getY()]]);
    assert.equal(player.packets.scripts.at(-1)[5], 50, "30 s respawn (Wiki)");
    assert.equal(Mining.isMiningActive(player), false);
    h.tick(50);
    assert.equal(h.registered.at(-1), rock, "the same rock respawns");
  } finally {
    Sounds.playAreaSound = original;
    restoreRandom();
    restore();
  }
  const byName = new Map(Mining.ROCKS.map((entry) => [entry.objectName, entry]));
  const calcified = byName.get("Calcified rocks");
  assert.deepEqual([calcified.level, calcified.respawnTicks, calcified.depletionTicks], [41, 50, 117]);
  for (const variant of ["", "02", "03", "04"]) {
    const event = { player, object: { getId: () => loc(`varlamore_mining_rock_empty${variant}`) } };
    h.interactions.get("Rocks").Mine(event);
    assert.equal(event.handled, true, `varlamore_mining_rock_empty${variant} says it is empty`);
  }
});

test("Cam Torum's oozing water (1105): two rocks a half, +15% while wet, then each is mined out the tick after it stops", () => {
  const { Sounds } = core;
  const original = Sounds.playAreaSound;
  const areaSounds = [];
  Sounds.playAreaSound = (options) => areaSounds.push(options);
  core.RegionManager.init();
  const h = harness();
  const Water = require("../plugins/skills/mining/CalcifiedWater.Mining")._test;
  const sites = Water.sites();
  // Wiki Calcified rocks locations; the cache places the same sixteen.
  assert.deepEqual(sites.map((site) => `${site.getLocation().getX()},${site.getLocation().getY()}`).sort(), [
    "1497,9540", "1497,9542", "1497,9543", "1498,9546", "1499,9546", "1501,9537", "1502,9537", "1505,9537",
    "1514,9546", "1516,9546", "1517,9537", "1517,9546", "1518,9537", "1521,9541", "1521,9542", "1521,9543",
  ]);
  const player = createPlayer();
  Object.assign(player, { isPlayer: () => true, isNpc: () => false, getIndex: () => 1, getAsPlayer: () => player, getArea: () => null });
  Water.mine().enter(player);
  try {
    Water.cycle.nextOoze = Water.cycle.tick + 1;
    h.tick(1);
    const water = h.registered.filter((object) => object.getId() === loc("varlamore_mining_special_rock"));
    assert.equal(water.length, 4);
    assert.ok(water.every((object) => object.getType() === 4), "a wall decoration");
    assert.deepEqual(water.map((object) => object.getLocation().getX() >= 1510).sort(), [false, false, true, true], "two west, two east");
    for (const object of water) {
      const site = sites.find((entry) => entry.getLocation().equals(object.getLocation()));
      assert.equal(object.getFace(), site.getFace(), "the rock's rotation");
    }
    assert.equal(player.messages.at(-1), "<col=a53fff>Some cracks around the cave begin to ooze water.");
    assert.equal(player.packets.sounds.at(-1), 2041);
    const lasts = Water.cycle.stopAt - Water.cycle.tick;
    assert.ok(lasts >= 38 && lasts <= 54, `water for ${lasts} ticks`);
    assert.ok(Water.cycle.nextOoze - Water.cycle.tick >= 117 && Water.cycle.nextOoze - Water.cycle.tick <= 146);

    // +15% of a 50% roll: a miss becomes a hit 15% of the time, on a wet rock only.
    const wetRock = sites.find((site) => Water.isWet(site));
    const dryRock = sites.find((site) => !Water.isWet(site));
    const attempt = (object, roll) => {
      const request = { player, object, rock: "Calcified rocks", success: false, chance: 0.5 };
      Water.waterBoost(request, () => roll);
      return request.success;
    };
    assert.equal(attempt(wetRock, 0.149), true);
    assert.equal(attempt(wetRock, 0.151), false);
    assert.equal(attempt(dryRock, 0), false);

    h.tick(lasts);
    assert.equal(Water.isWet(wetRock), false, "no boost once the water stops");
    assert.equal(h.registered.length, 4, "the rocks stand until the next tick");
    h.tick(1);
    const emptied = h.registered.slice(4);
    assert.equal(emptied.length, 4);
    for (const object of emptied) {
      const site = water.find((entry) => entry.getLocation().equals(object.getLocation()));
      assert.ok(site, "each wet rock, mined or not");
      const gameval = core.CacheDefinitions.getLocNames().get(sites.find((entry) => entry.getLocation().equals(object.getLocation())).getId());
      assert.equal(object.getId(), loc(gameval.replace(/rock(\d*)$/, "rock_empty$1")));
    }
    assert.deepEqual(areaSounds.map((sound) => sound.soundId), [2661, 2661, 2661, 2661]);
    assert.equal(player.packets.scripts.length, 4, "the respawn timers go to the players in the mine");
  } finally {
    Water.mine().leave(player, false);
    Sounds.playAreaSound = original;
  }
});

test("Cam Torum's water still finds a rock that is mined out when the mine is first scanned", () => {
  const { MapObjects, GameObject } = core;
  core.RegionManager.init();
  harness();
  const Water = require("../plugins/skills/mining/CalcifiedWater.Mining")._test;
  core.RegionManager.loadMapFiles(Water.MINE.x, Water.MINE.y);
  const hash = MapObjects.getHash(1502, 9537, 1);
  const placed = MapObjects.mapObjects.get(hash);
  const original = placed.find((object) => object.getId() === loc("varlamore_mining_rock02") || core.CacheDefinitions.getObject(object.getId())?.name === "Calcified rocks");
  assert.ok(original, "a calcified rock at 1502,9537");
  const rockId = original.getId();
  const emptyId = loc(core.CacheDefinitions.getLocNames().get(rockId).replace(/rock(\d*)$/, "rock_empty$1"));
  const emptied = new GameObject(emptyId, original.getLocation().clone(), original.getType(), original.getFace(), null);
  MapObjects.mapObjects.set(hash, placed.map((object) => (object === original ? emptied : object)));
  try {
    const sites = Water.sites();
    assert.equal(sites.length, 16, "the mined-out rock still counts as a site");
    const site = sites.find((entry) => entry.getLocation().getX() === 1502 && entry.getLocation().getY() === 9537);
    assert.equal(site.getId(), rockId, "as the rock its empty loc stands in for");
    assert.equal(site.getFace(), original.getFace());
  } finally {
    MapObjects.mapObjects.set(hash, placed);
  }
  // Respawned, the rock can ooze again.
  assert.ok(Water.sites().some((entry) => entry.getLocation().getX() === 1502 && entry.getLocation().getY() === 9537
    && MapObjects.get(entry.getId(), entry.getLocation(), null)), "the respawned rock is standing at its site");
});

test("every loc named for mining in the cache has a handler (this plugin, or the content that owns it)", () => {
  // Rocks other plugins mine, by name: quests, minigames, bosses, stars, Motherlode.
  const elsewhere = new Set([
    "Amalgamation", "Ascension rocks", "Blockage", "Blocked Crevice", "Boulder", "Cave entrance", "Cave exit", "Corrupt Deposit",
    "Crashed Star", "Crystal Deposit", "Guardian parts", "Guardian remains", "Huge guardian remains",
    "Large guardian remains", "Magical rocks", "Ore vein", "Rock Formation (Glowing)", "Rock Formation", "Rock",
    "Rockfall", "Rocks", "Rockslide", "Rubble", "Salt Deposit", "Stalagmite", "Stalagmites", "Wall",
    // Quest locs handled by id.
    "Structural pillar", "Rock of Dalgroth", "Rock slide",
  ]);
  // Not mineable yet (docs/mining.md, Not done): each needs its own area or mechanic. A name leaves this list when
  // Mining answers it (checked below), so it only shrinks. "Pile of Rock" is swamp_rock1-3 and swamp_rock_noore,
  // which the map does not place. tests/mining-every-mine-option.test.cjs clicks every placed Mine loc.
  const notYet = new Set([
    "Pile of Rock", "Gem Rock", "Easter egg rock", "Giant Boulder", "Large Boulder", "Medium Boulder", "Small Boulder",
    "Blocked volcanic chamber", "Fallen guardian",
  ]);
  const h = harness();
  const missing = new Set();
  const count = core.CacheDefinitions.getCounts().objects;
  for (let id = 0; id < count; id++) {
    const definition = core.CacheDefinitions.getObject(id);
    if (!definition?.actions?.some((action) => action && /^mine$/i.test(action))) continue;
    const name = (definition.name ?? "").replace(/<[^>]+>/g, "");
    if (!h.interactions.has(name) && !elsewhere.has(name) && !notYet.has(name)) missing.add(name);
  }
  assert.deepEqual([...missing], []);
  assert.deepEqual([...notYet].filter((name) => h.interactions.has(name)), [], "mineable now: take these off notYet");
});


test("sulphur mining stops when the breathing filter is removed before the roll", () => {
  const h = harness();
  const player = createPlayer();
  let filtered = true;
  player.getEquipment = () => ({ get: () => ({ getId: () => filtered ? core.ItemIdentifiers.GAS_MASK : -1 }), getItems: () => [] });
  const { restore } = mineRock(h, player, "Volcanic sulphur", 28496);
  try {
    assert.equal(Mining.isMiningActive(player), true);
    h.tick();
    filtered = false;
    h.tick(20);
    assert.equal(Mining.isMiningActive(player), false);
    assert.equal(player.added.length, 0);
    assert.equal(player.xp.length, 0);
  } finally {
    restore();
  }
});

test("free worlds skip members pickaxes and keep the best free tool", () => {
  const original = core.WorldDefinition.isMembersWorld;
  try {
    core.WorldDefinition.isMembersWorld = () => false;
    harness();
    assert.equal(core.CacheDefinitions.getItem(ItemIds.DRAGON_PICKAXE).isMembers, true);
    assert.equal(core.CacheDefinitions.getItem(ItemIds.BRONZE_PICKAXE).isMembers, false);
    const player = createPlayer({ pickaxe: ItemIds.DRAGON_PICKAXE });
    const inventory = player.getInventory();
    inventory.contains = id => id === ItemIds.DRAGON_PICKAXE || id === ItemIds.BRONZE_PICKAXE;
    player.getInventory = () => inventory;
    assert.equal(Mining.findBestPickaxe(player)?.id, ItemIds.BRONZE_PICKAXE);
    core.WorldDefinition.isMembersWorld = () => true;
    assert.equal(Mining.findBestPickaxe(player)?.id, ItemIds.DRAGON_PICKAXE);
  } finally {
    core.WorldDefinition.isMembersWorld = original;
  }
});

// A bracelet of clay softens clay and doubles soft clay (Wiki Bracelet_of_clay, Soft_clay_rocks). Mining
// only asks "mining:ore-yield"; the item plugin (tests/bracelet-of-clay.test.cjs) answers.
function yieldHarness({ oreId, amount, taker = null, extra = false }) {
  const spent = [];
  const extraAsked = [];
  const h = harness({
    emit: (key, request) => {
      if (key === "mining:ore-yield") {
        request.oreId = oreId ?? request.oreId;
        request.amount = amount ?? request.amount;
        request.spend = () => spent.push(request.oreId);
      } else if (key === "mining:hand-over") request.taker = taker;
      else if (key === "mining:extra-ore" && extra) { extraAsked.push(request.oreId); request.bonuses.push({}); }
    },
  });
  return { h, spent, extraAsked };
}

test("\"mining:ore-yield\" decides the ore and amount a success gives, and a charge is spent once it is kept", () => {
  const { h, spent } = yieldHarness({ oreId: ItemIds.SOFT_CLAY, amount: 2 });
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineRock(h, player, "Clay rocks", loc("clayrock1"));
  try {
    h.tick(3);
    assert.deepEqual(player.added, [[ItemIds.SOFT_CLAY, 2]]);
    assert.deepEqual(spent, [ItemIds.SOFT_CLAY]);
  } finally {
    restoreRandom();
    restore();
  }
});

test("an ore handed over as it is mined spends no \"mining:ore-yield\" charge", () => {
  const { h, spent } = yieldHarness({ oreId: ItemIds.SOFT_CLAY, taker: "Miner Magnus" });
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineRock(h, player, "Clay rocks", loc("clayrock1"));
  try {
    h.tick(3);
    assert.deepEqual(player.added, []);
    assert.deepEqual(spent, []);
  } finally {
    restoreRandom();
    restore();
  }
});

test("an extra ore is asked for by the rock's own ore but given as what the success yielded", () => {
  const { h, extraAsked } = yieldHarness({ oreId: ItemIds.SOFT_CLAY, extra: true });
  const player = createPlayer();
  const restoreRandom = scriptRandom([], 0);
  const { restore } = mineRock(h, player, "Clay rocks", loc("clayrock1"));
  try {
    h.tick(3);
    assert.deepEqual(extraAsked, [ItemIds.CLAY]);
    assert.deepEqual(player.added, [[ItemIds.SOFT_CLAY, 1], [ItemIds.SOFT_CLAY, 1]]);
  } finally {
    restoreRandom();
    restore();
  }
});

test("Varrock armour 1 may add an extra clay (Wiki Mining_enhancers: clay is armour tier 1)", () => {
  let handler;
  require("../plugins/skills/mining/VarrockArmour.Mining").attach({ core, onCustomEvent: (key, fn) => { if (key === "mining:extra-ore") handler = fn; } });
  const original = Math.random;
  Math.random = () => 0;
  try {
    const request = { player: { getEquipment: () => ({ getItems: () => ({ [core.Equipment.BODY_SLOT]: { getId: () => ItemIds.VARROCK_ARMOUR_1 } }) }) }, oreId: ItemIds.CLAY, bonuses: [] };
    handler(request);
    assert.equal(request.bonuses.length, 1);
  } finally {
    Math.random = original;
  }
});

// The Weiss salt mine: rsprox recording 1634 (rev 226, Mining 99, infernal pickaxe) and the Wiki pages Te salt,
// Efh salt, Urt salt and Basalt (72 Mining, salt in chunks by level, a flat 1/7 depletion, no mining enhancers).
// Roll order each roll (no gem pre-roll here): ore roll, outcome, extra salt (`spread`), depletion.
test("Weiss salt: 72 Mining; a roll every 4 ticks, the first 3 after the swing; 5 XP for a chunk of salt", () => {
  const h = harness({ emit: (key, request) => { if (key === "mining:extra-ore") request.bonuses.push({ message: "extra" }); } });
  const low = createPlayer({ level: 71 });
  mineRock(h, low, "Urt salt rocks", loc("my2arm_saltrock_green")).restore();
  assert.equal(low.dialogues[0].getDialogues().get(0).getText(), "You need a Mining level of 72 to mine this rock.");

  // A rune pickaxe's 3 ticks, and the infernal's 3 (or 2) in the capture, are held to the rock's 4.
  const player = createPlayer({ level: 99 });
  withRandom(0.5, () => {
    const { restore } = mineRock(h, player, "Urt salt rocks", loc("my2arm_saltrock_green"));
    try {
      h.tick(1);
      assert.deepEqual(player.spam, ["You swing your pick at the rock."]);
      h.tick(2);
      assert.deepEqual(player.added, [], "no roll 2 ticks after the swing");
      h.tick(1);
      // 99: five to seven salt; 0.5 is one over the least.
      assert.deepEqual(player.added, [[core.ItemIdentifiers.URT_SALT, 6]]);
      assert.equal(player.spam.at(-1), "You manage to mine some Urt salt.");
      assert.ok(!player.spam.includes("extra"), "mining enhancers do not work here");
      assert.deepEqual(player.xp.map(([, amount]) => amount), [5], "5 XP a success, not per salt (+6 salt, 5 XP)");
      assert.deepEqual(player.packets.sounds, [MINING_SUCCESS_SOUND]);
      assert.equal(h.registered.length, 0, "0.5 is past the 1/7 depletion chance");
      h.tick(3);
      assert.equal(player.added.length, 1);
      h.tick(1);
      assert.equal(player.added.length, 2, "the next roll 4 ticks later");
      assert.equal(Mining.isMiningActive(player), true);
    } finally {
      restore();
    }
  });
});

test("Weiss salt: the salt a success gives scales with the level: 2-4 at 72, 3-5 at 81, 4-6 at 90, 5-7 at 99", () => {
  const expected = [[72, 2, 4], [80, 2, 4], [81, 3, 5], [89, 3, 5], [90, 4, 6], [98, 4, 6], [99, 5, 7], [104, 5, 7]];
  for (const [level, least, most] of expected) {
    for (const [extra, amount] of [[0, least], [0.99, most]]) {
      const h = harness();
      const player = createPlayer({ level });
      withRandom([0, 0, extra, 0.5], () => {
        const { restore } = mineRock(h, player, "Te salt rocks", loc("my2arm_saltrock_red"));
        try {
          h.tick(4);
          assert.deepEqual(player.added, [[core.ItemIdentifiers.TE_SALT, amount]], `level ${level}`);
          assert.equal(player.spam.at(-1), "You manage to mine some Te salt.");
        } finally {
          restore();
        }
      });
    }
  }
});

test("Weiss salt: a mine that depletes leaves my2arm_saltrock_empty with sound 2661 and a 9-tick timer", () => {
  for (const [name, gameval, itemId, line] of [
    ["Efh salt rocks", "my2arm_saltrock_blue", core.ItemIdentifiers.EFH_SALT, "You manage to mine some Efh salt."],
    ["Basalt rocks", "my2arm_saltrock_special", core.ItemIdentifiers.BASALT, "You manage to mine some Basalt."],
  ]) {
    const h = harness();
    const player = createPlayer({ level: 99 });
    // 0: the 1/7 depletion roll lands on the first success.
    withRandom(0, () => {
      const { rock, restore } = mineRock(h, player, name, loc(gameval));
      try {
        h.tick(4);
        assert.deepEqual(player.added, [[itemId, itemId === core.ItemIdentifiers.BASALT ? 1 : 5]], name);
        assert.equal(player.spam.at(-1), line);
        assert.deepEqual(player.xp.map(([, amount]) => amount), [5]);
        assert.deepEqual(player.packets.sounds, [MINING_SUCCESS_SOUND, 2661], "the success sound, then the rock's");
        assert.equal(h.registered[0].getId(), loc("my2arm_saltrock_empty"));
        const [script, coordinate, locId, shape, timer, ticks] = player.packets.scripts.at(-1);
        assert.equal(script, RESPAWN_TIMER_SCRIPT);
        assert.equal(coordinate, (rock.getLocation().getX() << 14) | rock.getLocation().getY());
        assert.deepEqual([locId, shape, timer, ticks], [loc("my2arm_saltrock_empty"), 10, 1, 9]);
        assert.equal(Mining.isMiningActive(player), false);
      } finally {
        restore();
      }
    });
  }
});

test("Weiss salt: a running skilling timer is waited out at the next rock, and a slow pickaxe keeps its own pace", () => {
  const h = harness();
  const player = createPlayer({ level: 99 });
  // 0 then 0: the first success depletes its rock; later rolls hold.
  withRandom([0, 0, 0, 0, 0, 0, 0, 0, 0.5], () => {
    let mined = mineRock(h, player, "Urt salt rocks", loc("my2arm_saltrock_green"));
    h.tick(4);
    mined.restore();
    assert.equal(player.added.length, 1);
    // Captured (1634, ticks 2201-2205): a rock emptied, the next clicked 2 ticks later, its salt 4 after the last.
    h.tick(2);
    mined = mineRock(h, player, "Efh salt rocks", loc("my2arm_saltrock_blue"));
    try {
      h.tick(1);
      assert.equal(player.added.length, 1);
      h.tick(1);
      assert.equal(player.added.length, 2);
    } finally {
      mined.restore();
    }
  });
  const slow = createPlayer({ pickaxe: ItemIds.BRONZE_PICKAXE, level: 99 });
  const h2 = harness();
  withRandom(0.5, () => {
    const { restore } = mineRock(h2, slow, "Basalt rocks", loc("my2arm_saltrock_special"));
    try {
      h2.tick(4);
      assert.equal(slow.added.length, 1);
      h2.tick(7);
      assert.equal(slow.added.length, 1);
      h2.tick(1);
      assert.equal(slow.added.length, 2, "a bronze pickaxe's 8 ticks");
    } finally {
      restore();
    }
  });
});
