// Run after `yarn build`: node --test tests/agility.test.cjs
const assert = require("node:assert/strict");
const { test, before } = require("node:test");
const path = require("node:path");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { Location } = require("../dist/game/model/Location");
const { Skill } = require("../dist/game/model/Skill");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ObjectIds } = require("../dist/util/IdEnums");
const { PluginManager } = require("../dist/plugins/PluginManager");
const AchievementDiaries = require("../plugins/achievements/AchievementDiaries.plugin");
const DiaryData = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const DiaryProgress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const YanilleGrappleDiary = require("../plugins/achievements/diaries/ArdougneYanilleGrappleDiary.AchievementDiaries");
const MithGrapple = require("../plugins/skills/agility/MithGrapple.Agility");

MithGrapple.breakChance = 0; // no grapple breaks but where a test says so (catherby-grapple.test.cjs)

/** Runs submitted tasks on demand instead of on the game loop. */
const tasks = [];
const taskManager = {
  submit(task) {
    if (task.isRunning()) return;
    task.setRunning(true);
    if (task.isImmediate()) task.execute();
    tasks.push(task);
  },
};

/** Ticks played so far, for timing checks. */
let ticksPlayed = 0;

function tick() {
  ticksPlayed++;
  for (const task of tasks.splice(0)) {
    if (task.tick()) tasks.push(task);
  }
}

const hooks = { persisted: {}, areas: [], route: [], click: new Map(), objectActions: new Map(), logout: [], login: [], teleport: [], events: [], npcs: {}, answers: {}, listeners: {} };
const groundItems = [];
/** Answers ItemOnGroundManager.ownedBy: the stacks a test has put on the floor. */
const floorStacks = [];
const Agility = require("../plugins/skills/Agility.plugin");
const agilityApi = {
  core: PluginManager.getCoreApi(),
  getTaskManager: () => taskManager,
  getItemOnGroundManager: () => ({
    registerLocation: (player, item, position, privateArea, options) => groundItems.push({ item, position, options }),
    ownedBy: () => floorStacks,
    inventoryCapacity: () => 1,
  }),
  onGroundItemPickup: (handler) => { hooks.pickup = handler; },
  persistAttribute: (key, value) => { hooks.persisted[key] = value; },
  onObjectRoute: (handler) => hooks.route.push(handler),
  onObjectFirstClick: (ids, handler) => ids.forEach((id) => hooks.click.set(id, handler)),
  onObjectInteraction: (name, actions) => hooks.objectActions.set(name, { ...(hooks.objectActions.get(name) ?? {}), ...actions }),
  onCanTeleport: (handler) => hooks.teleport.push(handler),
  registerRunEnergyRestoreModifier: (modifier) => require("../dist/game/content/combat/EquipmentEffects").registerRunEnergyRestoreModifier(modifier),
  registerArea: (area) => hooks.areas.push(area),
  onPlayerLogout: (handler) => hooks.logout.push(handler),
  onServerShutdown() {},
  onPlayerLogin: (handler) => hooks.login.push(handler),
  onPlayerProcess() {},
  onNpcInteraction: (name, actions) => { hooks.npcs[name] = actions; },
  onNpcDialogueCondition() {},
  // Every listener of an event runs, as in PluginManager.
  onCustomEvent: (name, handler) => {
    const earlier = hooks.listeners[name];
    hooks.listeners[name] = earlier ? (event) => { earlier(event); handler(event); } : handler;
  },
  emitCustomEvent: (name, payload) => {
    hooks.events.push({ name, payload });
    hooks.answers[name]?.(payload);
  },
  log() {},
};

const { COURSES } = require("../plugins/skills/agility/courses/Courses.Agility");
const { Anim } = require("../plugins/skills/agility/Constants.Agility");
const { ShortcutAnim } = require("../plugins/skills/agility/shortcuts/Builders.Agility");
const { SHORTCUTS } = require("../plugins/skills/agility/shortcuts/Shortcuts.Agility");
const { build } = require("../plugins/skills/agility/shortcuts/ShortcutData.Agility");
const SHORTCUT_DATA = require("../plugins/skills/data/agility-shortcuts.json");

/** The packet sender's methods return it, as the real one's do, so calls can chain. */
function chainable(sender) {
  for (const [key, method] of Object.entries(sender)) sender[key] = (...args) => (method(...args), sender);
  return sender;
}

function createPlayer(x, y, z, level = 99, { skills = {}, worn = [], held = [], boostedTo = level } = {}) {
  let location = new Location(x, y, z);
  let forceMovement = null;
  let skillAnimation = -1;
  const attributes = new Map();
  const state = { xp: 0, otherXp: {}, messages: [], spam: [], varbits: new Map(), varbitLog: [], scripts: [], sounds: [], animations: [], hits: 0, blocked: false, walked: 0 };
  const player = {
    state,
    getRunEnergy: () => state.energy ?? 50,
    setRunEnergy: value => { state.energy = Math.min(100, value); },
    getLocation: () => location,
    setLocation: (next) => { location = next.clone(); return player; },
    moveTo: (next) => { location = next.clone(); return player; },
    setWalkingDirection: () => { state.walked++; },
    setRunningDirection: () => { state.ran = (state.ran ?? 0) + 1; },
    getMovementQueue: () => ({
      reset() {},
      setBlockMovement: (blocked) => { state.blocked = blocked; },
      handleRegionChange() {},
    }),
    getForceMovement: () => forceMovement,
    setForceMovement: (value) => { forceMovement = value; return player; },
    getSkillAnimation: () => skillAnimation,
    setSkillAnimation: (id) => { skillAnimation = id; (state.renders ??= []).push(id); },
    setTemporaryMovementType: (type) => { state.temporaryMovementType = type; },
    getUpdateFlag: () => ({ flag() {} }),
    performAnimation: (animation) => state.animations.push(animation.getId()),
    performGraphic() {},
    mergeObject: (object, start, end, bounds) => { state.merges = [...(state.merges ?? []), { object, start, end, bounds }]; },
    setPositionToFace() {},
    forceChat() {},
    sendMessage: (message) => state.messages.push(message),
    getDialogueManager: () => ({ startDialogues: () => { state.mesboxes = (state.mesboxes ?? 0) + 1; } }),
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    getSkillManager: () => ({
      getCurrentLevel: (skill) => (skill === Skill.AGILITY ? boostedTo : skills[skill.getName?.().toLowerCase?.()] ?? 99),
      getMaxLevel: () => level,
      addExperiences: (skill, amount) => {
        if (skill === Skill.AGILITY) state.xp += amount;
        else state.otherXp[skill.getName()] = (state.otherXp[skill.getName()] ?? 0) + amount;
      },
      getExperience: () => state.xp,
    }),
    // getVarbit answers the varbits sent (the Lighthouse bridge reads Horror from the Deep's planks).
    getPacketSender: () => Object.assign(chainable({
      // A shortcut's fade overlay and message boxes (the Karuulm pipe's).
      sendSubInterface: (uid, id, type, options) => { (state.overlays ??= []).push(["open", id, options?.postScripts?.[0]?.args ?? null]); },
      closeSubInterface: () => { (state.overlays ??= []).push(["close"]); },
      sendChatboxInterface() {},
      sendString() {},
      sendInterfaceFlagsRange() {},
      sendVarbit: (id, value) => { state.varbits.set(id, value); state.varbitLog.push([id, value]); },
      sendRunEnergy: () => { state.energyUpdates = (state.energyUpdates ?? 0) + 1; },
      sendClientScript: (id, ...args) => state.scripts.push([id, ...args]),
      sendInterface: (id) => (state.interfaces ??= []).push(id),
      sendInterfaceScript: (id, args) => state.scripts.push([id, ...args]),
      sendTypedMessage: (type, message) => { state.spam.push(message); state.messages.push(message); },
      sendSound() {},
      sendSoundEffect: (id, loops, delay) => { state.sounds.push(id); (state.soundDetails ??= []).push([id, loops, delay]); },
      sendObjectAnimation() {},
      sendGlobalGraphic: (graphic, at) => { (state.tileGraphics ??= []).push([graphic.id, graphic.delay, at.getX(), at.getY(), at.getZ()]); },
      sendTabInterface() {},
      sendGameframeTabSetup() {},
    }), { getVarbit: (id) => state.varbits.get(id) ?? 0 }),
    getSpellbook: () => ({ getInterfaceId: () => 218 }), getWeapon: () => ({ getCategory: () => 0 }),
    getCombat: () => ({
      getHitQueue: () => ({ addPendingDamage: (damage) => {
        state.hits++;
        (state.damage ??= []).push(...damage.map((hit) => hit.getDamage()));
      } }),
      // An agility run is a full stall that holds incoming hits (Combat.holdFullStall).
      holdFullStall: (holdsHits) => { state.stall = { holdsHits }; },
      releaseFullStall: () => { state.stall = null; },
    }),
    getInventory: () => ({
      isFull: () => false,
      addItem() {},
      refreshItems() {},
      contains: (id) => held.includes(id),
      getAmount: (id) => held.filter((item) => item === id).length,
      delete: (id, amount) => {
        for (let i = 0; i < amount; i++) held.splice(held.indexOf(id), 1);
      },
    }),
    getEquipment: () => ({ getItems: () => worn, refreshItems() {} }),
    isRegistered: () => true,
    getHitpoints: () => 99,
    getUsername: () => "agility tester",
    getPrivateArea: () => null,
  };
  return player;
}

function gameObject(id, x, y, z, face = 0) {
  const definition = CacheDefinitions.getObject(id);
  const actions = definition?.actions ?? [];
  return {
    getId: () => id,
    getFace: () => face,
    getLocation: () => new Location(x, y, z),
    getDefinition: () => ({
      getName: () => definition?.name,
      getSizeX: () => definition?.sizeX ?? 1,
      getSizeY: () => definition?.sizeY ?? 1,
      getActions: () => actions,
      getInteractions: () => actions,
    }),
  };
}

function tileOf(player) {
  const location = player.getLocation();
  return [location.getX(), location.getY(), location.getZ()];
}

/** Routes the player the way the object packet would, clicks, and plays the obstacle out. */
function operate(player, objectId, objectTile, face = 0, clickType = 1) {
  const object = gameObject(objectId, ...objectTile, face);
  const definition = object.getDefinition();
  const route = { player, object, definition, objectId, clickType, destination: null };
  hooks.route.forEach((handler) => handler(route));
  if (route.destination) {
    player.setLocation(new Location(route.destination.x, route.destination.y, route.destination.z));
  }
  const option = definition.getActions()?.[clickType - 1];
  const handler = clickType === 1
    ? hooks.click.get(objectId)
    : hooks.objectActions.get(definition.getName())?.[option];
  assert.ok(handler, `no click handler for object ${objectId}, option ${option}`);
  const handled = handler({
    player,
    object,
    definition,
    objectId,
    clickType,
    option,
    location: { x: objectTile[0], y: objectTile[1], z: objectTile[2] },
    handled: false,
  });
  for (let ticks = 0; player.getAttribute("agility.obstacle") != null; ticks++) {
    assert.ok(ticks < 100, `obstacle ${objectId} never finished`);
    tick();
  }
  return handled;
}

/**
 * One lap in index order, using each index's first obstacle; the object sits beside the player.
 * `beforeLast` runs just before the final obstacle is clicked.
 */
function runLap(course, player, { beforeLast } = {}) {
  const byIndex = new Map();
  // A course that shares its first obstacles runs those from the course they belong to.
  const shared = course.sharesWith ? COURSES.find((other) => other.key === course.sharesWith.course) : null;
  for (const obstacle of shared?.obstacles ?? []) {
    if (obstacle.index <= course.sharesWith.through && !byIndex.has(obstacle.index)) byIndex.set(obstacle.index, obstacle);
  }
  for (const obstacle of course.obstacles) {
    if (obstacle.index != null && !byIndex.has(obstacle.index)) byIndex.set(obstacle.index, obstacle);
  }
  const indices = [...byIndex.keys()].sort((a, b) => a - b);
  for (const index of indices) {
    const obstacle = byIndex.get(index);
    if (index === indices.at(-1)) beforeLast?.();
    if (obstacle.npc != null) {
      hooks.npcs["Agility Trainer"]["Give-Stick"]({ player, npc: { getId: () => obstacle.npc }, npcId: obstacle.npc });
      continue;
    }
    const objectId = Array.isArray(obstacle.object) ? obstacle.object[0] : obstacle.object;
    const [x, y, z] = obstacle.at ?? tileOf(player);
    assert.notEqual(operate(player, objectId, obstacle.at ?? [x, y + 1, z]), false, `${course.key} obstacle ${index} was not handled`);
  }
}

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Agility.register(agilityApi);
});

/** A loc the cache has: named, or a nameless multiloc (Wyrmscraig's cliff top) drawn as one. */
function isCacheLoc(id) {
  const loc = Number.isInteger(id) ? CacheDefinitions.getObject(id) : null;
  return !!loc && ((loc.name && loc.name !== "null") || (loc.transforms ?? []).some((other) => other >= 0));
}

test("every obstacle and shortcut uses an object id from the cache", () => {
  for (const entry of [...COURSES.flatMap((course) => course.obstacles), ...SHORTCUTS]) {
    if (entry.npc != null) {
      assert.ok(CacheDefinitions.getNpc(entry.npc)?.name, `unknown npc id ${entry.npc} (${entry.course?.key})`);
      continue;
    }
    // Stepped on, not clicked: the Agility Pyramid's stone blocks.
    if (entry.tiles) continue;
    const ids = Array.isArray(entry.object) ? entry.object : [entry.object];
    for (const id of ids) {
      assert.ok(isCacheLoc(id), `unknown object id ${id} (${entry.course?.key ?? "shortcut"})`);
    }
  }
});

test("course indices run 1..n without gaps", () => {
  for (const course of COURSES) {
    const indices = [...new Set(course.obstacles.map((obstacle) => obstacle.index).filter((index) => index != null))];
    indices.sort((a, b) => a - b);
    // A course that shares its first obstacles with another starts after them.
    const first = (course.sharesWith?.through ?? 0) + 1;
    assert.deepEqual(indices, indices.map((_, i) => i + first), course.key);
  }
});

const LAP_ENDS = {
  gnome: [2484, 3437, 0],
  draynor: [3103, 3261, 0],
  alkharid: [3299, 3194, 0],
  canifis: [3510, 3485, 0],
  seers: [2704, 3464, 0],
  pollnivneach: [3363, 2998, 0],
  ardougne: [2668, 3297, 0],
  prifddinas: [3240, 6109, 0],
  barbarian: [2543, 3553, 0],
  pyramid: [3364, 2830, 0],
  "shayzien-basic": [1554, 3639, 0],
  "shayzien-advanced": [1522, 3626, 0],
  "wyrm-basic": [1645, 2933, 0],
  "wyrm-advanced": [1645, 2933, 0],
  werewolf: [3528, 9873, 0],
  "ape-atoll": [2770, 2747, 0],
};
/** Courses that need gear to finish a lap. */
const LAP_GEAR = { "shayzien-advanced": () => grappleGear() };
/** Courses that need an item carried to finish a lap: Werewolf's stick, fetched on the way. */
const LAP_ITEMS = { werewolf: [4179] };
/** Courses whose obstacles can fail even at 99 (the Wilderness course, Wiki): the lap rolls every success. */
const LAP_ALWAYS_SUCCEEDS = new Set(["wilderness"]);
/** XP a lap pays in other skills (Barbarian Outpost's Strength, Wiki). */
const LAP_OTHER_XP = { barbarian: { Strength: 41.3 } };
/** The greegree form a course needs to finish a lap (Greegrees.plugin.js answers in game). */
const LAP_FORMS = { "ape-atoll": "small-ninja-monkey" };

function answerForm(form) {
  if (form) hooks.answers["greegree:form"] = (request) => { request.form = form; };
  else delete hooks.answers["greegree:form"];
}

// Dorgesh-Kaan's obstacles carry no lap index: a delivery to Turgall pays (tests/dorgesh-kaan-agility.test.cjs).
for (const course of COURSES.filter((entry) => entry.countsLaps !== false)) {
  test(`${course.name}: a full lap counts once and pays the course's lap experience`, () => {
    groundItems.length = 0;
    const player = createPlayer(3200, 3200, 0, 99, { worn: LAP_GEAR[course.key]?.() ?? [], held: [...(LAP_ITEMS[course.key] ?? [])] });
    answerForm(LAP_FORMS[course.key]);
    const previousQuestAnswer = hooks.answers["quest:is-complete"];
    if (course.key === "ape-atoll") hooks.answers["quest:is-complete"] = (request) => {
      request.complete = request.key === "monkey_madness_ii";
    };
    const random = Math.random;
    if (LAP_ALWAYS_SUCCEEDS.has(course.key)) Math.random = () => 0;
    MithGrapple.breakChance = 1; // never on Shayzien's course (Wiki)
    try {
      runLap(course, player);
    } finally {
      Math.random = random;
      MithGrapple.breakChance = 0;
      answerForm(null);
      if (previousQuestAnswer) hooks.answers["quest:is-complete"] = previousQuestAnswer;
      else delete hooks.answers["quest:is-complete"];
    }

    assert.equal(player.getAttribute("agility.laps")?.[course.key], 1);
    assert.ok(
      player.state.messages.some((message) => message.startsWith(`Your ${course.name} lap count is:`)),
      "lap count message"
    );
    if (course.lapXp > 0) {
      assert.equal(Math.round(player.state.xp * 10) / 10, course.lapXp);
    }
    assert.deepEqual(player.state.otherXp, LAP_OTHER_XP[course.key] ?? {});
    const busy = player.state.varbitLog.filter(([id]) => id === 12393).map(([, value]) => value);
    assert.ok(busy.length > 0 && busy.at(-1) === 0, "BUSY set while each obstacle plays and cleared after (rsprox 1788, 1885)");
    if (LAP_ENDS[course.key]) {
      assert.deepEqual(tileOf(player), LAP_ENDS[course.key]);
    }
    assert.equal(player.state.blocked, false, "movement unblocked after the lap");
    // Cleared, unless the last tick started a landing, which plays out.
    assert.ok([65535, Anim.LAND].includes(player.state.animations.at(-1)), "transient obstacle animation cleared");
    if (course.name.includes("Rooftop")) {
      assert.equal(player.state.energyUpdates, course.finalIndex, "energy updated after every successful rooftop obstacle");
      assert.equal(player.state.energy, 50 + Math.floor(1.5 * course.finalIndex), "1.5% an obstacle (rsprox 339, 3154)");
    } else {
      assert.equal(player.state.energyUpdates, undefined, "no invented energy restore on other courses");
    }
  });
}

test("a Draynor lap completes the Lumbridge & Draynor easy diary task", () => {
  hooks.events.length = 0;
  const draynor = COURSES.find((course) => course.key === "draynor");
  const player = createPlayer(3103, 3279, 0);
  runLap(draynor, player);
  const task = hooks.events.find((event) => event.name === "diary:task");
  assert.deepEqual(task?.payload, {
    player,
    diary: "lumbridge",
    task: "complete-a-lap-of-the-draynor-village-agility-co",
  });
});

test("every shortcut plays out from either side without leaving the player locked", () => {
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    for (const shortcut of SHORTCUTS) {
      const objectId = Array.isArray(shortcut.object) ? shortcut.object[0] : shortcut.object;
      const [x, y, z] = shortcut.at ?? [3000, 3000, 0];
      for (const [dx, dy] of [[-2, -2], [2, 2]]) {
        const player = createPlayer(x + dx, y + dy, z);
        operate(player, objectId, [x, y, z]);
        assert.equal(player.getAttribute("agility.obstacle") ?? null, null);
        assert.equal(player.state.blocked, false);
        assert.equal(player.state.stall ?? null, null, "the full stall ends with the shortcut");
      }
    }
  } finally {
    Math.random = random;
  }
});

test("Rocks (Giants' Plateau) climb both ways between the cache's 62403/62404 rocks", () => {
  const entries = SHORTCUT_DATA.shortcuts.filter((shortcut) => shortcut.name.startsWith("Rocks (Giants' Plateau)"));
  assert.deepEqual(entries.map((shortcut) => [shortcut.object, shortcut.at]), [
    [62403, [3392, 3155, 0]],
    [62404, [3395, 3155, 0]],
  ]);
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    for (const [objectId, at] of [[62403, [3392, 3155, 0]], [62404, [3395, 3155, 0]]]) {
      for (const [start, landing] of [[[3391, 3155, 0], [3396, 3155, 0]], [[3396, 3155, 0], [3391, 3155, 0]]]) {
        const player = createPlayer(...start);
        operate(player, objectId, at);
        assert.deepEqual(tileOf(player), landing, `object ${objectId} from ${start}`);
        assert.equal(player.state.blocked, false);
        assert.ok(player.state.animations.includes(ShortcutAnim.CLIMB_LOOP), `object ${objectId}: human_climbing_loop`);
        assert.deepEqual(player.state.soundDetails, [[2454, 5, 5]], `object ${objectId}: climbing_loop x5 delay 5`);
        assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393), [[12393, 1], [12393, 0]], `object ${objectId}: BUSY on, then off as it ends`);
      }
    }
  } finally {
    Math.random = random;
  }
});

test("Karuulm Slayer Dungeon stepover rocks (34544) are shortcuts that cross two tiles in either direction", () => {
  const rocks = SHORTCUTS.filter((shortcut) => shortcut.object === 34544);
  assert.deepEqual(rocks.map((shortcut) => shortcut.at).sort(), [[1302, 10205, 0], [1311, 10215, 0], [1321, 10205, 0]]);
  const east = rocks.find((shortcut) => shortcut.at[0] === 1321);
  const context = (pos) => ({ obj: { id: 34544, x: 1321, y: 10205, z: 0 }, pos });
  const west = east.steps(context({ x: 1320, y: 10205, z: 0 }));
  const back = east.steps(context({ x: 1322, y: 10205, z: 0 }));
  assert.deepEqual([west[0].move, back[0].move].map((m) => [m.x ?? m[0], m.y ?? m[1]]), [[1322, 10205], [1320, 10205]]);
  assert.equal(east.end, "You climb over the rocks.");
});

test("as captured (rsprox local 1000143, 1000473, 1521): the Alchemical Hydra lair rocks (34548) climb two tiles on the player's column", () => {
  const rocks = SHORTCUTS.filter((shortcut) => shortcut.object === 34548);
  assert.equal(rocks.length, 1);
  const [entry] = rocks;
  const obj = { id: 34548, x: 1351, y: 10251, z: 0, sizeX: 2, sizeY: 1 };
  const at = (x, y) => ({ obj, pos: { x, y, z: 0 } });
  const tile = (value) => [value[0], value[1], value[2]];
  // Clicked from the south-west, the player walks to the west column's south tile.
  assert.deepEqual(tile(entry.route(at(1349, 10247))), [1351, 10250, 0]);
  assert.deepEqual(tile(entry.route(at(1353, 10248))), [1352, 10250, 0]);
  const north = entry.steps(at(1351, 10250));
  assert.deepEqual(tile(north[0].move), [1351, 10252, 0]);
  assert.equal(north[0].anim, 839);
  assert.deepEqual(north[0].speed, [0, 60]);
  assert.equal(north[0].ticks, 2);
  assert.deepEqual(north[1], { anim: -1 });
  assert.deepEqual(tile(entry.steps(at(1352, 10250))[0].move), [1352, 10252, 0]);
  // Back out from the lair side.
  assert.deepEqual(tile(entry.route(at(1352, 10256))), [1352, 10252, 0]);
  assert.deepEqual(tile(entry.steps(at(1352, 10252))[0].move), [1352, 10250, 0]);
  assert.equal(entry.end, "You climb over the rocks.");
  assert.equal(entry.requires, undefined);
});

/** A real Player whose packet sender records every call as [method, ...args]. */
function recordingPlayer(x, y, z, agility) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const player = new Player(null);
  const calls = [];
  const sender = new Proxy({}, { get: (_, key) => (...args) => (calls.push([key, ...args]), sender) });
  player.getPacketSender = () => sender;
  player.setUsername(`pipe${Math.random()}`.slice(0, 12));
  player.setRegistered(true);
  player.setLocation(new Location(x, y, z));
  player.getSkillManager().setCurrentLevel(Skill.AGILITY, agility, false).setMaxLevels(Skill.AGILITY, agility, false);
  return { player, calls };
}

test("as captured (rsprox 1521, 2952, 4001): the Karuulm Mysterious pipe fades, shows three boxes and moves on capture tick +5", () => {
  const PIPE = 34655;
  const KaruulmPipe = require("../plugins/skills/agility/shortcuts/KaruulmPipe.Agility");
  const [into, further, out] = KaruulmPipe.MESSAGES;
  const { player, calls } = recordingPlayer(1316, 10210, 0, 88);
  const object = gameObject(PIPE, 1316, 10214, 0);
  const route = { player, object, objectId: PIPE, clickType: 1, destination: null };
  hooks.route.forEach((handler) => handler(route));
  // Live arrives south of the pipe (all three recordings), not beside it.
  assert.deepEqual([route.destination.x, route.destination.y, route.destination.z], [1316, 10213, 0]);
  player.setLocation(new Location(1316, 10213, 0));

  // Test tick N is capture tick N + 1 (the click is handled the tick after arriving).
  const perTick = [];
  let from = calls.length;
  const tiles = [];
  const xp = player.getSkillManager().getExperience(Skill.AGILITY);
  hooks.click.get(PIPE)({ player, object, objectId: PIPE, clickType: 1, location: { x: 1316, y: 10214, z: 0 } });
  for (;;) {
    perTick.push(calls.slice(from));
    tiles.push(tileOf(player));
    if (player.getAttribute("agility.obstacle") == null) break;
    assert.ok(perTick.length < 20, "the pipe never finished");
    from = calls.length;
    tick();
  }
  const varbits = (entry) => entry.filter(([name]) => name === "sendVarbit").map(([, id, value]) => [id, value]);
  const fades = (entry) => entry.filter(([name, uid, id]) => name === "sendSubInterface" && uid === ((161 << 16) | 1) && id === 174)
    .map(([, , , , options]) => options.postScripts[0].args);
  const texts = (entry) => entry.filter(([name, text, uid]) => name === "sendString" && uid === ((229 << 16) | 3)).map(([, text]) => text);
  const continues = (entry) => entry.filter(([name, , uid]) => name === "sendString" && uid === ((229 << 16) | 4)).map(([, text]) => text);

  // Live's if_settextalign: line height 31 for the two-line boxes (the captured <br>), 0 for the one-line one.
  const aligns = (entry) => entry.filter(([name, id]) => name === "sendClientScript" && id === 600).map(([, , , , height]) => height);
  assert.equal(perTick.length, 6, "the crossing ends on capture tick +6");
  assert.deepEqual([aligns(perTick[1]), aligns(perTick[2]), aligns(perTick[5])], [[31], [0], [31]]);
  // +2: BUSY, the fade out and the first box with no continue.
  assert.deepEqual(varbits(perTick[1]), [[12393, 1]]);
  assert.deepEqual(fades(perTick[1]), [[0, 255, 0, 0, 50]]);
  assert.deepEqual(texts(perTick[1]), [into]);
  assert.deepEqual(continues(perTick[1]), [""]);
  // +3: the minimap off and the second box.
  assert.deepEqual(varbits(perTick[2]), [[6719, 2]]);
  assert.deepEqual(texts(perTick[2]), [further]);
  assert.deepEqual(continues(perTick[2]), [""]);
  // +5: moved, the minimap back.
  assert.deepEqual(tiles.slice(0, 4).map(String), Array(4).fill("1316,10213,0"));
  assert.deepEqual(tiles[4], [1346, 10232, 0]);
  assert.deepEqual(varbits(perTick[4]), [[6719, 0]]);
  // +6: the fade in and the last box, with a continue; nothing closes yet.
  assert.deepEqual(fades(perTick[5]), [[0, 0, 0, 255, 50]]);
  assert.deepEqual(texts(perTick[5]), [out]);
  assert.deepEqual(continues(perTick[5]), ["Click here to continue"]);
  assert.equal(player.getSkillManager().getExperience(Skill.AGILITY), xp, "no Agility XP (Wiki)");
  const allVarbits = perTick.flatMap(varbits);
  assert.ok(!allVarbits.some(([id, value]) => id === 12393 && value === 0), "BUSY stays on while the last box is up");
  assert.ok(!calls.some(([name]) => name === "closeSubInterface"));

  // The box's close (its continue, or walking off) takes the overlay down and clears BUSY, once.
  const before = calls.length;
  hooks.listeners["interface:closed"]({ player, interfaceId: 229 });
  assert.deepEqual(calls.slice(before), [["closeSubInterface", (161 << 16) | 1], ["sendVarbit", 12393, 0]]);
  hooks.listeners["interface:closed"]({ player, interfaceId: 229 });
  assert.equal(calls.length, before + 2);

  // Ours (not recorded): from the east end back west, onto the tile the west end is entered from.
  const back = recordingPlayer(1346, 10232, 0, 88);
  operate(back.player, PIPE, [1346, 10231, 0]);
  assert.deepEqual(tileOf(back.player), [1316, 10213, 0]);

  // Ours: a crossing cut short (a death inside) puts the minimap, the overlay and BUSY back.
  const dying = recordingPlayer(1316, 10213, 0, 88);
  hooks.click.get(PIPE)({ player: dying.player, object, objectId: PIPE, clickType: 1, location: { x: 1316, y: 10214, z: 0 } });
  tick();
  tick();
  dying.player.setHitpoints(0);
  const atDeath = dying.calls.length;
  for (let i = 0; i < 8 && dying.player.getAttribute("agility.obstacle") != null; i++) tick();
  assert.equal(dying.player.getAttribute("agility.obstacle") ?? null, null);
  const undone = dying.calls.slice(atDeath).filter(([name]) => name === "sendVarbit" || name === "closeSubInterface");
  assert.deepEqual(undone, [["sendVarbit", 6719, 0], ["closeSubInterface", (161 << 16) | 1], ["sendVarbit", 12393, 0]]);
  assert.equal(dying.player.getAttribute(KaruulmPipe.PIPE_ATTRIBUTE) ?? null, null);

  // Below 88 nothing moves.
  const low = recordingPlayer(1316, 10213, 0, 87);
  operate(low.player, PIPE, [1316, 10214, 0]);
  assert.deepEqual(tileOf(low.player), [1316, 10213, 0]);
  assert.ok(!low.calls.some(([name, uid]) => name === "sendSubInterface" && uid === ((161 << 16) | 1)));
});

test("shortcut audit: current directional Agility gates and captured no-sequence climbs", () => {
  const entry = (name, objectId) => SHORTCUTS.find((shortcut) =>
    shortcut.name === name && (Array.isArray(shortcut.object) ? shortcut.object.includes(objectId) : shortcut.object === objectId));
  const context = (obj, pos) => ({ obj: { ...obj, id: obj.id ?? 0 }, pos });

  assert.equal(entry("Strange floor (Fremennik Slayer Dungeon)", 16544).level, 43);
  assert.equal(entry("Pipe (Brimhaven Dungeon)", 21727).level, 1);
  assert.equal(entry("Pipe (Brimhaven Dungeon, toward demons)", 60840).level, 34);
  assert.equal(entry("Pipe (Brimhaven Dungeon Entrance)", 21728).level, 22);
  assert.equal(entry("Pipe (Brimhaven Dungeon Entrance, toward entrance)", 60841).level, 1);
  assert.equal(entry("Log balance (Brimhaven Dungeon, heading east)", 20882).level, 30);
  assert.equal(entry("Log balance (Brimhaven Dungeon, heading west)", 20884).level, 1);
  // Wiki: 12 heading south (from the north bank), none heading north, from either stone.
  for (const [id, stone] of [[21738, { x: 2649, y: 9561 }], [21739, { x: 2647, y: 9558 }]]) {
    const stones = entry("Stepping stones (Western Brimhaven Dungeon)", id);
    assert.deepEqual([stones.level(context(stone, { x: 2649, y: 9562 })), stones.level(context(stone, { x: 2647, y: 9557 }))], [12, 1]);
  }

  const river = entry("Stepping stones (Eastern Brimhaven Dungeon)", 19040);
  assert.deepEqual([
    river.level(context({ x: 2688, y: 9547 }, { x: 2690, y: 9547 })),
    river.level(context({ x: 2684, y: 9548 }, { x: 2682, y: 9548 })),
    river.level(context({ x: 2695, y: 9531 }, { x: 2695, y: 9533 })),
    river.level(context({ x: 2696, y: 9527 }, { x: 2697, y: 9525 })),
  ], [1, 56, 56, 1]);

  const pyramid = entry("Climbing rocks (Agility Pyramid)", 11948);
  assert.equal(pyramid.level(context({ x: 3335, y: 2827 }, { x: 3334, y: 2827 })), 1);
  assert.equal(pyramid.level(context({ x: 3335, y: 2827 }, { x: 3336, y: 2827 })), 30);
  // rsprox 2932, 101, 1757, 1788: the climber faces west, into the rock, both ways. Down (east) is the
  // sequence 740 exact move with its direction west; up (west) is a walk a tile a tick in the climbing walk.
  for (const [rocks, from] of [[{ x: 3335, y: 2827 }, { x: 3334, y: 2827 }], [{ x: 3349, y: 2828 }, { x: 3348, y: 2828 }]]) {
    assert.deepEqual(pyramid.steps(context(rocks, from)), [
      { move: [from.x + 4, from.y], anim: 740, dir: "west", speed: [0, 120], ticks: 3 },
      { anim: -1 },
    ]);
  }
  for (const [rocks, from] of [[{ x: 3337, y: 2828 }, { x: 3338, y: 2828 }], [{ x: 3351, y: 2828 }, { x: 3352, y: 2828 }]]) {
    assert.deepEqual(pyramid.steps(context(rocks, from)), [
      { render: 737 },
      { walk: [[from.x - 4, from.y]], arrive: true },
      { render: null },
    ]);
  }

  const middleRailing = entry("Railing (Arceuus Library, middle floor)", 28373);
  const topRailing = entry("Railing (Arceuus Library, top floor)", 28373);
  assert.equal(middleRailing.level, 52);
  assert.equal(topRailing.level, 62);
  for (const [obj, from, landing] of [
    [{ x: 1628, y: 3806, z: 1, face: 3 }, [1627, 3806, 1], [1629, 3806, 0]],
    [{ x: 1637, y: 3804, z: 2, face: 1 }, [1638, 3804, 2], [1636, 3804, 0]],
    [{ x: 1629, y: 3803, z: 1, face: 2 }, [1629, 3802, 1], [1629, 3804, 0]],
    [{ x: 1631, y: 3812, z: 2, face: 0 }, [1631, 3813, 2], [1631, 3811, 0]],
  ]) {
    assert.deepEqual(middleRailing.route(context(obj, { x: from[0], y: from[1], z: from[2] })), from);
    assert.deepEqual(middleRailing.steps(context(obj, { x: from[0], y: from[1], z: from[2] })), [{ move: landing }]);
  }

  const yanille = entry("Climbing rocks (Yanille)", 23543);
  const yanilleObj = { x: 2561, y: 3108, z: 0 };
  assert.equal(yanille.precondition(context(yanilleObj, { x: 2561, y: 3106, z: 0 })), null);
  assert.match(yanille.precondition(context(yanilleObj, { x: 2561, y: 3111, z: 0 })), /this side/);
  assert.deepEqual(yanille.steps(context(yanilleObj, { x: 2561, y: 3108, z: 0 })), [
    { move: [2561, 3111, 0], speed: [0, 60], ticks: 1 },
    { sound: 2453 },
    { msg: "You climb over the wall." },
  ]);
  const townPlayer = createPlayer(2561, 3106, 0, 5);
  operate(townPlayer, 23543, [2561, 3108, 0]);
  assert.deepEqual(tileOf(townPlayer), [2561, 3111, 0]);
  assert.equal(townPlayer.state.xp, 25);
  const northPlayer = createPlayer(2561, 3111, 0, 5);
  operate(northPlayer, 23543, [2561, 3108, 0]);
  assert.deepEqual(tileOf(northPlayer), [2561, 3111, 0]);
  assert.equal(northPlayer.state.xp, 0);
  assert.ok(northPlayer.state.messages.some((message) => message.includes("this side")));
  const taverleySteps = entry("Climbing rocks (Taverley)", 53255).steps(
    context({ x: 2946, y: 3439, z: 0 }, { x: 2947, y: 3439, z: 0 })
  );
  assert.deepEqual(taverleySteps, [
    { move: [2943, 3439, 0], speed: [0, 60], ticks: 1 },
    { sound: 2453 },
    { msg: "You climb over the wall." },
  ]);
});

test("Arceuus railings use their cached Jump-down option and award Agility XP", () => {
  for (const [objectId, floor, level, xp] of [[28373, 1, 52, 3], [28374, 2, 62, 4]]) {
    const actions = CacheDefinitions.getObject(objectId)?.actions ?? [];
    assert.equal(actions[0], "Inspect", `object ${objectId} keeps its Inspect action first`);
    const clickType = actions.indexOf("Jump-down") + 1;
    assert.ok(clickType > 1, `object ${objectId} has a cached Jump-down action`);

    const inspect = createPlayer(1627, 3806, floor, level);
    assert.equal(operate(inspect, objectId, [1628, 3806, floor], 3, actions.indexOf("Inspect") + 1), false);
    assert.deepEqual(tileOf(inspect), [1627, 3806, floor], "Inspect does not route or jump");
    assert.equal(inspect.state.xp, 0, "Inspect does not award Agility XP");

    const player = createPlayer(1627, 3806, floor, level);
    operate(player, objectId, [1628, 3806, floor], 3, clickType);
    assert.deepEqual(tileOf(player), [1629, 3806, 0]);
    assert.equal(player.state.xp, xp);
  }

  const demonPipe = createPlayer(2698, 9492, 0, 34);
  operate(demonPipe, 60840, [2698, 9493, 0]);
  assert.deepEqual(tileOf(demonPipe), [2698, 9500, 0]);
  assert.equal(demonPipe.state.xp, 10);
});

test("the cache-backed Varrock broken fence crosses its clipped north-south edge", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const core = PluginManager.getCoreApi();
  const objectId = core.ObjectIdentifiers.BROKEN_FENCE_2;
  const location = new Location(3308, 3492, 0);
  core.ObjectDefinition.init();
  RegionManager.init();
  RegionManager.loadMapFiles(location.getX(), location.getY());

  const fence = MapObjects.get(objectId, location, null);
  assert.ok(fence, "the cache places the Broken fence at the Quest Helper Lumber Yard route tile");
  assert.equal(fence.getType(), 10);
  assert.equal(fence.getFace(), 1, "cache rotation 1 blocks the north-south crossing");
  assert.equal(fence.getDefinition().getActions()[0], "Climb-over");
  assert.equal(RegionManager.canMove(3308, 3491, 3308, 3492, 0, 1, 1, null), false,
    "the south approach is clipped until the obstacle runs");

  const south = createPlayer(3308, 3491, 0, 1);
  assert.notEqual(operate(south, objectId, [3308, 3492, 0]), false);
  assert.deepEqual(tileOf(south), [3308, 3494, 0], "Climb-over lands north of the clipped fence");
  // Live sends no message for it (Gertrude's Cat capture, revision 242, ticks 375-382).
  assert.ok(!south.state.messages.some((message) => /climb over/i.test(message)), JSON.stringify(south.state.messages));
  assert.equal(south.getAttribute("agility.obstacle") ?? null, null);

  const north = createPlayer(3308, 3494, 0, 1);
  assert.notEqual(operate(north, objectId, [3308, 3492, 0]), false);
  assert.deepEqual(tileOf(north), [3308, 3491, 0], "the reverse interaction lands south of the fence");
  assert.equal(north.getAttribute("agility.obstacle") ?? null, null);
});

/** Snapshot the actor tile, not just the final destination or the exact move's offset. */
function traceShortcut(player, id, at, arrived = false) {
  const queue = player.getMovementQueue();
  player.getMovementQueue = () => ({ ...queue, didMovePreviousCycle: () => arrived });
  const start = ticksPlayed;
  const busy = [];
  const sender = player.getPacketSender();
  const send = sender.sendVarbit;
  sender.sendVarbit = (key, value) => {
    if (key === 12393) busy.push([ticksPlayed - start, value]);
    return send(key, value);
  };
  player.getPacketSender = () => sender;
  const force = [];
  const set = player.setForceMovement;
  player.setForceMovement = (move) => {
    if (move) force.push([ticksPlayed - start, move.getStart().getX(), move.getStart().getY(),
      move.getEnd().getX(), move.getEnd().getY(), move.getSpeed(), move.getReverseSpeed()]);
    return set(move);
  };
  const sequences = [];
  const animate = player.performAnimation;
  player.performAnimation = (sequence) => {
    sequences.push([sequence.getId(), sequence.getDelay()]);
    return animate(sequence);
  };
  const frames = timeline(player, id, at);
  assert.equal(player.getForceMovement() ?? null, null);
  assert.equal(player.state.blocked, false);
  assert.equal(player.state.stall ?? null, null);
  return { frames, busy, force, sequences };
}

test("short crossing: Varrock walks onto the fence then places north with sequence 882", () => {
  const player = createPlayer(3308, 3491, 0, 1);
  const { frames, busy, force } = traceShortcut(player, 2618, [3308, 3492, 0], true);
  assert.deepEqual(frames.map(f => f.tile[1]), [3491, 3492, 3492, 3494, 3494, 3494, 3494]);
  assert.deepEqual(force, [[3, 3308, 3493, 0, 1, 0, 104]]);
  assert.deepEqual(busy, [[1, 1], [6, 0]]);
  assert.deepEqual(player.state.animations, [882]);
  assert.deepEqual(player.state.sounds, []);
  assert.deepEqual(player.state.messages, []);
  assert.equal(player.state.xp, 0);
});

for (const [id, level, at, path, arrived] of [
  [16529, 21, [3138, 3516], [[3137, 3516], [3138, 3516], [3141, 3513], [3142, 3513]], false],
  [16530, 21, [3141, 3513], [[3142, 3513], [3141, 3513], [3138, 3516], [3137, 3516]], true],
  [16527, 26, [2948, 3310], [[2948, 3309], [2948, 3310], [2948, 3312], [2948, 3313]], true],
  [16528, 26, [2948, 3312], [[2948, 3313], [2948, 3312], [2948, 3310], [2948, 3309]], true],
]) {
  test(`short crossing: tunnel ${id} places each leg and holds BUSY through emergence`, () => {
    const player = createPlayer(...path[0], 0, level - 1, { boostedTo: level });
    const { frames, busy } = traceShortcut(player, id, [...at, 0], arrived);
    assert.deepEqual(frames.map(f => f.tile.slice(0, 2)), [...path, path[3]]);
    assert.deepEqual(busy, [[arrived ? 1 : 2, 1], [4, 0]]);
    assert.deepEqual(player.state.animations, [2589, 2590, 2591]);
    assert.deepEqual(frames.map(f => f.sounds), [[], [2452], [], [], []]);
    assert.equal(player.state.xp, 0);
  });
}

for (const [id, level, x, y] of [[16509, 70, 2886, 9799], [16511, 51, 3149, 9906]]) {
  test(`short crossing: pipe ${id} delays both squeezes and pays on the second sound`, (t) => {
    t.mock.method(Math, "random", () => 0);
    const low = createPlayer(x, y, 0, level - 1);
    operate(low, id, [x + 1, y, 0]);
    assert.deepEqual(tileOf(low), [x, y, 0]);
    assert.equal(low.state.xp, 0);
    const player = createPlayer(x, y, 0, level - 1, { boostedTo: level });
    const { frames, busy, force, sequences } = traceShortcut(player, id, [x + 1, y, 0]);
    assert.deepEqual(sequences, [[749, 30], [749, 30]]);
    assert.deepEqual(force, [[0, x, y, 3, 0, 30, 96], [4, x + 3, y, 3, 0, 30, 96]]);
    assert.deepEqual(frames.map(f => f.tile[0] - x), [3, 3, 3, 3, 6, 6, 6, 6]);
    assert.deepEqual(busy, [[1, 1], [7, 0]]);
    assert.deepEqual(ticksWith(frames, f => f.sounds.includes(2489)), [3, 7]);
    assert.deepEqual(ticksWith(frames, f => f.animations.includes(749)), [0, 4]);
    assert.deepEqual(frames.map(f => f.xp), [0, 0, 0, 0, 0, 0, 0, 10]);
  });
}

/** A loc's first option, or (for a multiloc like Wyrmscraig's cliff top) one of the locs it shows. */
function firstOption(id) {
  const loc = CacheDefinitions.getObject(id);
  return (loc?.actions ?? [])[0] ?? (loc?.transforms ?? []).filter((other) => other >= 0).map(firstOption).find(Boolean);
}

test("every shortcut in agility-shortcuts.json has a loc the player can click", () => {
  for (const entry of SHORTCUT_DATA.shortcuts) {
    assert.ok([].concat(entry.object).some(firstOption), `${entry.name}: no clickable loc`);
  }
});

test("the shortcut data refuses unknown kinds, scripts, animations and keys", () => {
  const base = { name: "Test", object: ObjectIds.STILE, level: 1 };
  assert.throws(() => build({ ...base }, 0), /needs one of/);
  assert.throws(() => build({ ...base, script: "nope" }, 0), /unknown script "nope"/);
  assert.throws(() => build({ ...base, steps: [{ anim: "NOT_AN_ANIM" }] }, 0)[0].steps, /unknown animation "NOT_AN_ANIM"/);
  assert.throws(() => build({ ...base, steps: [], colour: "red" }, 0), /unknown key "colour"/);
});

test("the shortcut data checks a quest requirement's message at load, as it does levelMessage", () => {
  const base = { name: "Test", object: ObjectIds.STILE, level: 1, steps: [] };
  const requires = (quest) => [{ skills: { agility: 1 }, quest }];
  assert.throws(() => build({ ...base, requires: requires({ key: "watchtower", message: { npc: { text: "no id" } } }) }, 0), /quest message needs/);
  assert.throws(() => build({ ...base, requires: requires([{ key: "grand_tree", message: "ok" }, { key: "tree_gnome_village" }]) }, 0), /quest message needs/);
  assert.doesNotThrow(() => build({ ...base, requires: requires({ key: "watchtower", message: { npc: { id: 4373, text: "Use the path!", then: "Finish Watchtower." } } }) }, 0));
  assert.doesNotThrow(() => build({ ...base, requires: requires([{ key: "grand_tree", message: "a" }, { key: "tree_gnome_village", message: "b" }]) }, 0));
});

test("the shortcut data checks a quest requirement's key and stage at load, and every shipped shortcut passes", () => {
  const base = { name: "Test", object: ObjectIds.STILE, level: 1, steps: [] };
  const requires = (quest) => [{ skills: { agility: 1 }, quest }];
  // A typo'd stage used to fall through to a completion check in unmet().
  assert.throws(() => build({ ...base, requires: requires({ key: "watchtower", stage: "start", message: "a" }) }, 0), /quest stage must be "started" or "complete"/);
  assert.throws(() => build({ ...base, requires: requires([{ key: "grand_tree", message: "a" }, { key: "tree_gnome_village", stage: "completed", message: "b" }]) }, 0), /quest stage must be/);
  assert.throws(() => build({ ...base, requires: requires({ key: "", message: "a" }) }, 0), /quest key must be a non-empty string/);
  assert.throws(() => build({ ...base, requires: requires({ message: "a" }) }, 0), /quest key must be a non-empty string/);
  assert.throws(() => build({ ...base, requires: requires({ key: 7, message: "a" }) }, 0), /quest key must be a non-empty string/);
  assert.doesNotThrow(() => build({ ...base, requires: requires({ key: "watchtower", stage: "started", message: "a" }) }, 0));
  assert.doesNotThrow(() => build({ ...base, requires: requires({ key: "watchtower", stage: "complete", message: "a" }) }, 0));
  SHORTCUT_DATA.shortcuts.forEach((entry, index) => assert.doesNotThrow(() => build(entry, index), entry.name));
});

test("the shortcut data checks equipped, items and diary requirement messages at load", () => {
  const base = { name: "Test", object: ObjectIds.STILE, level: 1, steps: [] };
  const requires = (extra) => [{ skills: { agility: 1 }, ...extra }];
  assert.throws(() => build({ ...base, requires: requires({ equipped: [{ slot: "cape", name: "x" }] }) }, 0), /equipped message needs/);
  assert.throws(() => build({ ...base, requires: requires({ items: [{ ids: [1] }] }) }, 0), /items message needs/);
  assert.throws(() => build({ ...base, requires: requires({ diary: { key: "falador", tier: "easy" } }) }, 0), /diary message needs/);
  assert.throws(() => build({ ...base, requires: requires({ equipped: [{ slot: "feet", ids: [3105], message: "ok" }, { slot: "cape", name: "x", message: { npc: { text: "no id" } } }] }) }, 0), /equipped message needs/);
  assert.doesNotThrow(() => build({ ...base, requires: requires({ equipped: [{ slot: "weapon", name: "crossbow", message: "You need a crossbow equipped to do that." }] }) }, 0));
  assert.doesNotThrow(() => build({ ...base, requires: requires({ items: [{ ids: [1], message: { mesbox: "You need a rope." } }] }) }, 0));
  assert.doesNotThrow(() => build({ ...base, requires: requires({ diary: { key: "falador", tier: "medium", claimed: true, message: "Finish the diary." } }) }, 0));
});

test("cache-rotated Kandarin stiles route to the near side and cross their long footprint (#2871)", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  RegionManager.init();
  const placements = [
    { at: [2761, 3436, 0], ends: [[2761, 3435, 0], [2761, 3438, 0]], approaches: [[2761, 3433, 0], [2761, 3440, 0]] },
    { at: [2638, 3350, 0], ends: [[2637, 3350, 0], [2640, 3350, 0]] },
    { at: [2647, 3375, 0], ends: [[2646, 3375, 0], [2649, 3375, 0]] },
    { at: [2655, 3347, 0], ends: [[2654, 3347, 0], [2657, 3347, 0]] },
    { at: [2917, 3438, 0], ends: [[2916, 3438, 0], [2919, 3438, 0]] },
  ];
  for (const { at, ends, approaches = ends } of placements) {
    RegionManager.loadMapFiles(at[0], at[1]);
    const object = MapObjects.get(ObjectIds.STILE, new Location(...at), null);
    assert.ok(object, `cache stile at ${at}`);
    for (const side of [0, 1]) {
      const from = ends[side], to = ends[1 - side];
      assert.equal(RegionManager.blocked(new Location(...from), null), false, "approach is walkable");
      assert.equal(RegionManager.blocked(new Location(...to), null), false, "landing is walkable");
      const player = createPlayer(...approaches[side], 1);
      const route = { player, object, objectId: ObjectIds.STILE, clickType: 1, destination: null };
      hooks.route.forEach(handler => handler(route));
      assert.deepEqual(route.destination, { x: from[0], y: from[1], z: from[2] },
        `the approach stays on side ${side} at ${at}`);
      // Arrival is fixtured here; live MCP covers the actual approach path.
      player.setLocation(new Location(...from));
      assert.notEqual(operate(player, ObjectIds.STILE, at, object.getFace()), false);
      assert.deepEqual(tileOf(player), to, `crossing from side ${side} at ${at}`);
      assert.equal(player.state.xp, 0, "a level-1 stile grants no XP");
    }
  }
});

test("Piscatoris falconry stile (19222) crosses its 1x2 footprint both ways at level 1", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  RegionManager.init();
  const at = [2371, 3620, 0], ends = [[2371, 3619, 0], [2371, 3622, 0]];
  RegionManager.loadMapFiles(at[0], at[1]);
  const object = MapObjects.get(19222, new Location(...at), null);
  assert.ok(object, "cache stile at the falconry fence");
  for (const side of [0, 1]) {
    const from = ends[side], to = ends[1 - side];
    const player = createPlayer(...from, 1);
    const route = { player, object, objectId: 19222, clickType: 1, destination: null };
    hooks.route.forEach(handler => handler(route));
    assert.deepEqual(route.destination, { x: from[0], y: from[1], z: from[2] }, `approach stays on side ${side}`);
    player.setLocation(new Location(...from));
    assert.notEqual(operate(player, 19222, at, object.getFace()), false);
    assert.deepEqual(tileOf(player), to, `crossing from side ${side}`);
    assert.equal(player.state.xp, 0);
  }
});

test("Tenzing's stile (3730) steps onto it, walks over it and steps off, both ways (rsprox local 1001800 ticks 25271-25275)", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  RegionManager.init();
  const at = [2817, 3562, 0], ends = [[2817, 3561, 0], [2817, 3564, 0]];
  RegionManager.loadMapFiles(at[0], at[1]);
  const object = MapObjects.get(3730, new Location(...at), null);
  assert.ok(object, "cache stile at Tenzing's hut");
  for (const end of ends) assert.equal(RegionManager.blocked(new Location(...end), null), false, `${end} is walkable`);
  for (const side of [0, 1]) {
    const from = ends[side], to = ends[1 - side];
    const player = createPlayer(...from, 1);
    const route = { player, object, objectId: 3730, clickType: 1, destination: null };
    hooks.route.forEach(handler => handler(route));
    assert.deepEqual(route.destination, { x: from[0], y: from[1], z: from[2] }, `approach stays on side ${side}`);
    player.setLocation(new Location(...from));
    const moves = [];
    const setForceMovement = player.setForceMovement;
    player.setForceMovement = (value) => { if (value) moves.push(value); return setForceMovement(value); };
    assert.notEqual(operate(player, 3730, at, object.getFace()), false);
    assert.deepEqual(tileOf(player), to, `crossing from side ${side} ends off the stile`);
    assert.equal(moves.length, 1, "one exact move, over the stile");
    assert.deepEqual(player.state.messages ?? [], [], "no message");
  }
});

test("Mount Karuulm rocks face the mountain both ways; the climbs up are as captured (issue #5158)", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  RegionManager.init();
  RegionManager.loadMapFiles(1324, 3785);
  const NORTH = 0; // ForceMovement direction 0 is exactmove angle 1024
  const CLIMB_LOOP = CacheDefinitions.getSeqId("human_climbing_loop");
  // rsprox local 1002943, 1002734 and 19 more (rev 231-243): every climb up is an exactmove at angle 1024.
  for (const [name, id, at, from, to, moves, sounds] of [
    ["lower, up", 34397, [1324, 3778, 0], [1324, 3777, 0], [1324, 3785, 0], [[[1324, 3777], [1324, 3785], 120]], [[2454, 5, 5]]],
    ["lower, down", 34397, [1324, 3784, 0], [1324, 3785, 0], [1324, 3777, 0], [[[1324, 3785], [1324, 3777], 180]], []],
    ["upper, up", 34396, [1324, 3788, 0], [1324, 3787, 0], [1324, 3795, 0],
      [[[1324, 3787], [1324, 3790], 60], [[1324, 3791], [1324, 3795], 90]], [[2454, 3, 5], [2454, 4, 5]]],
    ["upper, down", 34396, [1324, 3794, 0], [1324, 3795, 0], [1324, 3787, 0],
      [[[1324, 3795], [1324, 3791], 90], [[1324, 3790], [1324, 3787], 60]], []],
  ]) {
    const object = MapObjects.get(id, new Location(...at), null);
    assert.ok(object, `rocks ${id} at ${at}`);
    const player = createPlayer(...from, 99);
    const recorded = [];
    const setForceMovement = player.setForceMovement;
    player.setForceMovement = (value) => {
      if (value) recorded.push([[value.getStart().getX(), value.getStart().getY()],
        [value.getStart().getX() + value.getEnd().getX(), value.getStart().getY() + value.getEnd().getY()],
        value.getReverseSpeed(), value.getDirection()]);
      return setForceMovement(value);
    };
    assert.notEqual(operate(player, id, at, object.getFace()), false, name);
    assert.deepEqual(tileOf(player), to, `${name} lands`);
    assert.deepEqual(recorded.map(([, , , direction]) => direction), moves.map(() => NORTH), `${name}: every move faces north`);
    assert.deepEqual(recorded.map(([start, end, cycles]) => [start, end, cycles]), moves, `${name}: the moves and their cycles`);
    if (sounds.length) {
      assert.deepEqual(player.state.soundDetails, sounds, `${name}: climbing_loop as captured`);
      assert.ok(player.state.animations.includes(CLIMB_LOOP), `${name}: human_climbing_loop`);
      assert.ok(player.state.varbitLog.some(([varbit, value]) => varbit === 12393 && value === 1), `${name}: busy while climbing`);
      assert.equal(player.state.varbits.get(12393), 0, `${name}: busy clears`);
    }
  }
});

test("Trollheim hard rocks play the climb sound 2454 (rsprox 3 tick 22), both ways", () => {
  // rsprox 3 (rev 223): synth 2454 loops=4 on the climb tick, player crossing 2903->2900 at y3680.
  // The sound step mirrors the Trollheim easy/medium entries (delay 10); rev 223 transcripts do not print delay.
  for (const [from, landing] of [[[2903, 3680, 0], [2900, 3680, 0]], [[2900, 3680, 0], [2903, 3680, 0]]]) {
    const player = createPlayer(...from, 99);
    operate(player, 16524, [2902, 3680, 0]);
    assert.deepEqual(tileOf(player), landing, `hard rocks land from ${from}`);
    assert.deepEqual(player.state.soundDetails, [[2454, 4, 10]], `hard rocks from ${from}: climb sound as captured`);
  }
});

test("the dense essence mine rocks from below refuse with the slope line (rsprox 1668 t2847)", () => {
  // Handler-level: the player starts on the recorded approach tile (1752,3854,0), one
  // step west of the click tile (1753,3854,0) in 1668; the refusal itself moves nobody.
  const player = createPlayer(1752, 3854, 0, 99);
  operate(player, 27985, [1751, 3854, 0]);
  assert.deepEqual(player.state.messages, ["There is absolutely no way that you could climb up a slope like that."]);
  assert.deepEqual(tileOf(player), [1752, 3854, 0], "the refusal itself does not move the player (no crossing)");
});

test("native Lizardman Canyon handholds enter and leave both crossings at level 1", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  RegionManager.init();
  RegionManager.loadMapFiles(1470, 3687);
  // The east pair as recorded (rsprox 231/00725 ticks 238 and 743-747): east to west walks a tile a tick with
  // the climbing render; west to east is one 4-tick move with sequence 1148. The west pair has no recording.
  for (const [upperLoc, lowerLoc, upper, lower, recorded] of [
    [[1474, 3687, 0], [1471, 3687, 0], [1475, 3687, 0], [1470, 3687, 0], true],
    [[1459, 3690, 0], [1457, 3690, 0], [1460, 3690, 0], [1456, 3690, 0], false],
  ]) {
    for (const [id, at, from, to, animation] of [
      [27362, upperLoc, upper, lower, recorded ? null : "human_climbing_down"],
      [42009, lowerLoc, lower, upper, recorded ? "death_human_climbing_down" : "human_climbing"],
    ]) {
      const object = MapObjects.get(id, new Location(...at), null);
      assert.ok(object, `the active map places handholds ${id} at ${at}`);
      assert.equal(CacheDefinitions.getObject(id).name, "Handholds");
      assert.equal(object.getDefinition().getActions()[0], "Climb");
      assert.equal(RegionManager.blocked(new Location(...from), null), false, "approach is walkable");
      assert.equal(RegionManager.blocked(new Location(...to), null), false, "landing is walkable");
      const player = createPlayer(...from, 1);
      const moves = [];
      const setForceMovement = player.setForceMovement;
      player.setForceMovement = (value) => { if (value) moves.push(value.getDirection()); return setForceMovement(value); };
      const route = { player, object, objectId: id, clickType: 1, destination: null };
      hooks.route.forEach(handler => handler(route));
      assert.deepEqual([route.destination.x, route.destination.y, route.destination.z], from,
        "routing stays on this side of the clipped cliff");
      const startTick = ticksPlayed;
      assert.notEqual(operate(player, id, at), false);
      const ticks = ticksPlayed - startTick;
      assert.deepEqual(tileOf(player), to);
      if (recorded && id === 42009) {
        // rsprox 231/00725 ticks 237-238: facing west (512) a tick, then the 4-tick move east, still facing west
        // (exactmove angle 512, ForceMovement direction 3).
        assert.deepEqual(moves, [3], "one exact move, facing west");
        assert.equal(ticks, 5, "the 1-tick facing lead-in, then the 4-tick move");
      }
      if (animation) assert.ok(player.state.animations.includes(CacheDefinitions.getSeqId(animation)), animation);
      else assert.equal(player.state.renders?.[0], CacheDefinitions.getSeqId("human_climbing"), "the climbing walk render");
      assert.equal(player.state.xp, 0, "a canyon entrance does not award Agility XP");
      assert.equal(player.state.blocked, false, "finishing the climb releases movement");
    }
  }
});

test("the Corsair Cove Resource Area rocks are climbed as recorded, both ways (rsprox 230/00355 ticks 5204-5212, 5529-5536)", () => {
  const { RegionManager, MapObjects } = PluginManager.getCoreApi();
  RegionManager.init();
  RegionManager.loadMapFiles(2487, 2898);
  const WEST = 3; // ForceMovement direction 3 is exactmove angle 512
  const TOP = [2485, 2898, 0];
  const BOTTOM = [2489, 2898, 0];
  // `far`: a tile on the rock's own side that is nearer the other end, across the cliff.
  for (const [gameval, id, at, option, from, to, message, far] of [
    ["ds2_corsair_shortcut_bottom", 31758, [2488, 2898, 0], "Climb-up", BOTTOM, TOP, "You climb up the rocks.", [2486, 2909, 0]],
    ["ds2_corsair_shortcut_top", 31759, [2486, 2898, 0], "Climb-down", TOP, BOTTOM, "You climb down the rocks.", [2487, 2884, 0]],
  ]) {
    const object = MapObjects.get(id, new Location(...at), null);
    assert.equal(object?.getDefinition().getActions()[0], option, `${gameval} is on the map at ${at}`);
    for (const tile of [from, to]) assert.equal(RegionManager.blocked(new Location(...tile), null), false, `${tile} is open floor`);
    const player = createPlayer(...from, 30);
    const log = [];
    const startTick = ticksPlayed;
    const stamp = (...entry) => log.push([ticksPlayed - startTick, ...entry]);
    const { setForceMovement, performAnimation, getPacketSender, setPositionToFace } = player;
    player.setPositionToFace = (tile) => { stamp("face", tile.getX() - player.getLocation().getX(), tile.getY() - player.getLocation().getY()); return setPositionToFace(tile); };
    player.performAnimation = (animation) => { stamp("anim", animation.getId()); return performAnimation(animation); };
    player.setForceMovement = (value) => {
      if (value) stamp("move", value.getEnd().getX(), value.getEnd().getY(), value.getSpeed(), value.getReverseSpeed(), value.getDirection());
      return setForceMovement(value);
    };
    player.getPacketSender = () => {
      const sender = getPacketSender();
      const { sendTypedMessage, sendSoundEffect } = sender;
      sender.sendTypedMessage = (type, text) => { stamp("message", text); return sendTypedMessage(type, text); };
      sender.sendSoundEffect = (...sound) => { stamp("sound", ...sound); return sendSoundEffect(...sound); };
      return sender;
    };
    assert.notEqual(operate(player, id, at), false);
    const climb = CacheDefinitions.getSeqId("death_human_climbing_down");
    assert.deepEqual(log, [
      // Tick 0 turns them to the rock they clicked (the object click's own turn); then west, whichever way they climb.
      [1, "face", -1, 0],
      [2, "message", message],
      [2, "sound", 2454, 6, 12],
      [2, "anim", climb],
      [2, "move", to[0] - from[0], 0, 0, 120, WEST],
      // The way down plays the climb again two ticks into the move, without its sound (ticks 5208 and 5210).
      ...(option === "Climb-down" ? [[4, "anim", climb]] : []),
      [6, "anim", 0xffff], // the reset, on landing
    ], option);
    assert.deepEqual(player.state.spam, [message], "a spam message, and no other");
    assert.deepEqual(player.state.messages, [message]);
    assert.deepEqual(tileOf(player), to);
    assert.equal(player.state.xp, 2, "2 Agility XP each way");
    assert.equal(player.state.renders, undefined, "no climbing walk");
    assert.equal(player.state.blocked, false, "landing releases movement");
    for (const start of [from, far, to]) {
      const route = { player: createPlayer(...start, 30), object, objectId: id, clickType: 1, destination: null };
      hooks.route.forEach(handler => handler(route));
      assert.deepEqual(route.destination, { x: from[0], y: from[1], z: 0 }, `from ${start} the rock is climbed from its own side`);
    }
    const low = createPlayer(...from, 29);
    operate(low, id, at);
    assert.deepEqual(tileOf(low), from, "29 Agility is not enough");
    assert.equal(low.state.xp, 0);
  }
});

test("the native Draynor underwall tunnel crosses both ways in one click (rsprox 4001)", () => {
  const core = PluginManager.getCoreApi();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3067, 3257);
  for (const [id, tile, from, to] of [
    [19032, [3067, 3257, 0], [3066, 3257, 0], [3070, 3257, 0]],
    [19036, [3069, 3257, 0], [3070, 3257, 0], [3066, 3257, 0]],
  ]) {
    const object = core.MapObjects.get(id, new Location(...tile), null);
    assert.equal(object?.getDefinition().getActions()[0], "Climb-into");
    const player = createPlayer(...from, 42);
    const route = { player, object, objectId: id, clickType: 1, destination: null };
    hooks.route.forEach(handler => handler(route));
    assert.deepEqual(route.destination, { x: from[0], y: from[1], z: 0 });
    operate(player, id, tile);
    assert.deepEqual(tileOf(player), to);
    assert.ok(player.state.animations.includes(844));
    assert.equal(player.state.xp, 0);
    assert.equal(player.state.blocked, false);
    const low = createPlayer(...from, 41);
    operate(low, id, tile);
    assert.deepEqual(tileOf(low), from);
    assert.match(low.state.messages.at(-1), /42/);
  }
});

/** Plays a crossing, logging each exact move (tick it started, its end tile, cycles, sounds sent by then). */
function crossLogged(player, id, tile) {
  const moves = [];
  const startTick = ticksPlayed;
  const setForceMovement = player.setForceMovement;
  player.setForceMovement = (value) => {
    if (value) {
      const end = value.getEnd();
      moves.push({
        tick: ticksPlayed - startTick,
        to: [player.getLocation().getX() + end.getX(), player.getLocation().getY() + end.getY()],
        cycles: [value.getSpeed(), value.getReverseSpeed()],
        sounds: player.state.sounds.slice(),
      });
    }
    return setForceMovement(value);
  };
  operate(player, id, tile);
  return { moves, ticks: ticksPlayed - startTick };
}

test("the underwall tunnels cross in three one-tick legs with the tunnel sound (rsprox 238/4169, 237/4001)", () => {
  for (const [name, ids, level, path] of [
    ["Grand Exchange", [16530, 16529], 21, [[3142, 3513], [3141, 3513], [3138, 3516], [3137, 3516]]],
    ["Falador", [16528, 16527], 26, [[2948, 3313], [2948, 3312], [2948, 3310], [2948, 3309]]],
    ["Yanille", [16520, 16519], 16, [[2575, 3112], [2575, 3111], [2575, 3108], [2575, 3107]]],
  ]) {
    for (const [id, route] of [[ids[0], path], [ids[1], path.slice().reverse()]]) {
      const [from, ...legs] = route;
      const player = createPlayer(...from, 0, level);
      const { moves, ticks } = crossLogged(player, id, from.concat(0));
      assert.deepEqual(moves.map((move) => move.to), legs, `${name}: in, through and out`);
      assert.deepEqual(moves.map((move) => move.cycles), [[0, 30], [0, 30], [0, 30]]);
      assert.deepEqual(tileOf(player), legs[2].concat(0));
      assert.deepEqual(player.state.sounds, [2452]);
      assert.deepEqual(moves[0].sounds, [2452], "the sound plays as the player enters");
      assert.equal(moves[0].tick, 1, "a tick facing the tunnel first");
      assert.deepEqual(moves.map((move) => move.tick), [1, 2, 3], "then one leg a tick");
      assert.equal(ticks - moves[0].tick, 3, "free a tick after the last leg starts");
      assert.deepEqual(player.state.animations.slice(-3), [2589, 2590, 2591], "enter, walk, and the exit plays out");
      assert.equal(player.state.xp, 0);
    }
  }
});

test("the Draynor underwall tunnel plays the tunnel sound with the crawl (rsprox 237/4001)", () => {
  for (const [id, from, to] of [[19032, [3066, 3257, 0], [3070, 3257, 0]], [19036, [3070, 3257, 0], [3066, 3257, 0]]]) {
    const player = createPlayer(...from, 42);
    operate(player, id, [3067, 3257, 0]);
    assert.deepEqual(tileOf(player), to);
    assert.deepEqual(player.state.sounds, [2452]);
    assert.deepEqual(player.state.animations.slice(-2), [844, 65535], "the crawl, then reset on landing");
  }
});

/** Clicks a loose railing from `from` and returns what the player gets as [ticks after the click, event] rows. */
function squeeze(objectId, railing, from, justArrived = false) {
  const player = createPlayer(...from, 0, 63);
  const startTick = ticksPlayed;
  const rows = [];
  const log = (event) => rows.push([ticksPlayed - startTick, event]);
  const { getMovementQueue, getPacketSender, setLocation, performAnimation, setForceMovement } = player;
  player.getMovementQueue = () => Object.assign(getMovementQueue(), {
    didMovePreviousCycle: () => justArrived && ticksPlayed === startTick,
  });
  player.getPacketSender = () => Object.assign(getPacketSender(), {
    sendVarbit: (id, value) => log(id === 12393 ? `busy ${value}` : `varbit ${id}`),
    sendTypedMessage: (type, text) => log(`spam: ${text}`),
  });
  player.sendMessage = (text) => log(`game: ${text}`);
  player.setLocation = (next) => { log(`walk ${next.getX()},${next.getY()}`); return setLocation(next); };
  player.performAnimation = (animation) => { log(`anim ${animation.getId()}`); performAnimation(animation); };
  player.setForceMovement = (move) => {
    if (move) log(`slide ${move.getSpeed()}-${move.getReverseSpeed()} ${["north", "east", "south", "west"][move.getDirection()]}`);
    return setForceMovement(move);
  };
  operate(player, objectId, [...railing, 0]);
  assert.equal(player.state.blocked, false, "free once across");
  assert.equal(player.state.xp, 0, "no Agility XP");
  return { rows, tile: tileOf(player).slice(0, 2) };
}

/** A squeeze's rows from tick `at`: the line, the railing's sequence and the slide, then BUSY off two ticks later. */
const squeezed = (at, facing) => [
  [at, "spam: You squeeze through the loose railing."], [at, "anim 3844"], [at, `slide 15-90 ${facing}`], [at + 2, "busy 0"],
];

test("Yanille's loose railing: BUSY comes with the squeeze from a standing start (rsprox local 1002873, 1002897, 1002949), a tick before it for a player who just walked up (1001800, 1002235, 1003073, 1003208)", () => {
  const railing = [2515, 3161];
  const outside = [2515, 3160];
  assert.deepEqual(squeeze(2186, railing, outside), { rows: [[1, "busy 1"], ...squeezed(1, "north")], tile: railing });
  assert.deepEqual(squeeze(2186, railing, railing), { rows: [[1, "busy 1"], ...squeezed(1, "south")], tile: outside });
  assert.deepEqual(squeeze(2186, railing, outside, true), { rows: [[1, "busy 1"], ...squeezed(2, "north")], tile: railing });
  // local 1003073 ticks 3037-3045: clicked from inside the maze, the route ends beside the railing's tile;
  // the player steps onto it with BUSY and squeezes out a tick later, in one click.
  assert.deepEqual(squeeze(2186, railing, [2516, 3161], true), {
    rows: [[1, "busy 1"], [1, "walk 2515,3161"], ...squeezed(2, "south")], tile: outside,
  });
});

test("McGrubor's Wood's loose railing: a tick facing it, then BUSY with the squeeze, the player facing west (rsprox local 1002816, 1003106, 1003155)", () => {
  const railing = [2662, 3500];
  const outside = [2661, 3500];
  for (const justArrived of [false, true]) {
    assert.deepEqual(squeeze(51, railing, outside, justArrived), { rows: [[1, "busy 1"], ...squeezed(1, "west")], tile: railing });
  }
  assert.deepEqual(squeeze(51, railing, railing), { rows: [[1, "busy 1"], ...squeezed(1, "west")], tile: outside });
  for (const beside of [[2662, 3499], [2662, 3501]]) {
    assert.deepEqual(squeeze(51, railing, beside), {
      rows: [[0, "walk 2662,3500"], [1, "busy 1"], ...squeezed(1, "west")], tile: outside,
    }, "one click crosses from beside the railing too");
  }
});

test("Taverley Dungeon's loose railing: its own line and squeeze, BUSY only for a player who just walked up (rsprox 362, 3250, local 1002289, rsprox.com 41b45f22, 714ad099)", () => {
  const railing = [2935, 9810];
  const inside = [2936, 9810];
  const fence = (at, facing) => [[at, "game: You squeeze through the fence."], [at, "anim 1237"], [at, `slide 0-76 ${facing}`]];
  assert.deepEqual(squeeze(28849, railing, railing), { rows: fence(1, "east"), tile: inside });
  assert.deepEqual(squeeze(28849, railing, inside, true), { rows: [[1, "busy 1"], ...fence(2, "west"), [2, "busy 0"]], tile: railing });
});

test("Taverley Dungeon's loose railing takes a click from the squeeze's own tick on; the others hold the player two ticks (rsprox.com 41b45f22 t823-825, 714ad099 t1413-1416)", () => {
  for (const [objectId, railing, stalledTicks] of [[28849, [2935, 9810], [0]], [2186, [2515, 3161], [0, 1, 2]], [51, [2662, 3500], [0, 1, 2]]]) {
    const player = createPlayer(...railing, 0, 63);
    const startTick = ticksPlayed;
    const stalled = [];
    let freed = null;
    const setAttribute = player.setAttribute;
    player.setAttribute = (key, value) => {
      // The runner lets go of its own attribute as the run ends: only the feet were held until then.
      if (key === "agility.obstacle" && value === null) freed = ticksPlayed - startTick;
      return setAttribute(key, value);
    };
    const { getCombat } = player;
    let from = null;
    player.getCombat = () => Object.assign(getCombat(), {
      holdFullStall: () => { from = ticksPlayed; },
      releaseFullStall: () => { for (let t = from; t < ticksPlayed; t++) stalled.push(t - startTick); from = null; },
    });
    operate(player, objectId, [...railing, 0]);
    assert.deepEqual(stalled, stalledTicks, `${objectId}: ticks whose clicks are dropped`);
    assert.equal(freed, objectId === 28849 ? 2 : 3, `${objectId}: when the player can walk again`);
    assert.equal(player.state.blocked, false);
  }
});

test("Hemenster's loose railing crosses both ways as Yanille's does", () => {
  const railing = [2522, 3375];
  const across = [2523, 3375];
  assert.deepEqual(squeeze(19171, railing, [2522, 3374]), { rows: [[0, "walk 2522,3375"], [1, "busy 1"], ...squeezed(1, "east")], tile: across });
  assert.deepEqual(squeeze(19171, railing, across), { rows: [[1, "busy 1"], ...squeezed(1, "west")], tile: railing });
});

test("a railing crossing cut short by a death clears BUSY and leaves the player unlocked where they are", () => {
  const player = createPlayer(2515, 3160, 0, 1);
  const { getHitpoints } = player;
  player.getHitpoints = () => (player.state.varbits.get(12393) === 1 ? 0 : getHitpoints());
  operate(player, 2186, [2515, 3161, 0]);
  assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393), [[12393, 1], [12393, 0]]);
  assert.equal(player.state.blocked, false);
  assert.deepEqual(tileOf(player), [2515, 3161, 0], "the squeeze changes the tile at once");
});

test("the Piscatoris colony wall hole: a two-tick entry, three-tick crawl and exit, with its sounds (rsprox 224/1440)", () => {
  for (const [from, legs] of [
    [[2344, 3650], [[2344, 3651], [2344, 3654], [2344, 3655]]],
    [[2344, 3655], [[2344, 3654], [2344, 3651], [2344, 3650]]],
  ]) {
    const player = createPlayer(...from, 0, 1);
    const { moves, ticks } = crossLogged(player, 12656, [2344, from[1] === 3650 ? 3651 : 3654, 0]);
    assert.deepEqual(moves.map((move) => move.to), legs);
    assert.deepEqual(moves.map((move) => move.tick - moves[0].tick), [0, 2, 5]);
    assert.deepEqual(moves.map((move) => move.cycles), [[0, 50], [0, 100], [15, 33]]);
    assert.deepEqual(moves.map((move) => move.sounds), [[2489], [2489], [2489, 2490]]);
    assert.equal(ticks - moves[0].tick, 6);
    assert.deepEqual(tileOf(player), legs[2].concat(0));
    assert.deepEqual(player.state.animations.slice(-4), [2589, 2590, 2591, 65535], "enter, walk, exit, then reset");
  }
});

test("the native Draynor River Lum stone routes to this shore and finishes across the river", () => {
  const { RegionManager } = require("../dist/game/collision/RegionManager");
  const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
  const DRAYNOR_STONE = 16533;
  const stoneTile = [3151, 3363, 0];
  // rsprox 237/04001.txt:45675: the east crossing starts from 3155.
  const west = [3149, 3363, 0], east = [3155, 3363, 0];
  RegionManager.init();
  RegionManager.loadMapFiles(...stoneTile);
  const object = MapObjects.get(DRAYNOR_STONE, new Location(...stoneTile), null);
  assert.ok(object, "the active cache places a single clickable stone in the river");
  assert.equal(object.getDefinition().getName(), "Stepping stone");
  assert.equal(object.getDefinition().getActions()[0], "Jump-onto");
  assert.equal(RegionManager.blocked(new Location(...stoneTile), null), true, "the stone is not a walking destination");
  for (const shore of [west, east]) assert.equal(RegionManager.blocked(new Location(...shore), null), false);

  for (const [from, approach, to] of [[west, west, east], [east, east, west], [[3147, 3363, 0], west, east], [[3156, 3363, 0], east, west]]) {
    const player = createPlayer(...from, 31);
    const landings = [], moveTo = player.moveTo;
    player.moveTo = location => {
      landings.push([location.getX(), location.getY(), location.getZ()]);
      return moveTo(location);
    };
    const route = { player, object, objectId: DRAYNOR_STONE, clickType: 1, destination: null };
    hooks.route.forEach(handler => handler(route));
    assert.deepEqual(route.destination, { x: approach[0], y: approach[1], z: approach[2] }, "approach stays on the near shore");
    assert.notEqual(operate(player, DRAYNOR_STONE, stoneTile), false);
    assert.deepEqual(landings, [stoneTile, to], "the crossing uses the actual stone before reaching shore");
    assert.deepEqual(tileOf(player), to, "one click completes the crossing");
    assert.equal(player.state.xp, 3);
    // rsprox 237/04001.txt:45813 (the newest crossing).
    assert.equal(player.state.messages.at(-1), "You manage to make it to the other side of the river.");
    assert.equal(player.state.blocked, false);
    assert.equal(player.getAttribute("agility.obstacle") ?? null, null);
  }

  const underLevel = createPlayer(...west, 30);
  assert.notEqual(operate(underLevel, DRAYNOR_STONE, stoneTile), false);
  assert.deepEqual(tileOf(underLevel), west);
  assert.equal(underLevel.state.xp, 0);
  assert.equal(underLevel.state.blocked, false);
  assert.match(underLevel.state.messages.at(-1), /31.*Agility|Agility.*31/);
});

test("the Draynor River Lum stone: two stepping-stone jumps 3 ticks apart, the other-side line 3 ticks after the second (rsprox 237/04001)", () => {
  for (const [from, legs] of [[[3155, 3363, 0], [[3151, 3363], [3149, 3363]]], [[3149, 3363, 0], [[3151, 3363], [3155, 3363]]]]) {
    const player = createPlayer(...from, 31);
    const { moves, ticks } = crossLogged(player, 16533, [3151, 3363, 0]);
    assert.deepEqual(moves.map((move) => move.to), legs);
    assert.deepEqual(moves.map((move) => move.tick), [0, 3], "rsprox ticks 3807 and 3810");
    assert.deepEqual(moves.map((move) => move.cycles), [[47, 59], [47, 59]], "exactmove delay1 47, delay2 59");
    assert.equal(ticks, 6, "the other-side line on tick 3813");
    assert.deepEqual(player.state.animations.filter((id) => id === 769).length, 2, "human_steppingstonejump each leg");
    assert.deepEqual(tileOf(player), legs[1].concat(0));
    assert.equal(player.state.messages.at(-1), "You manage to make it to the other side of the river.");
    assert.equal(player.state.xp, 3);
  }
});

test("Brimhaven Dungeon's lava stepping stones: the captured lines, seven jumps two ticks apart, BUSY, and the way back (rsprox local 1000195, 1000283; 90, 552)", () => {
  const random = Math.random;
  try {
    Math.random = () => 0;
    const south = [[2649, 9561], [2649, 9560], [2648, 9560], [2647, 9560], [2647, 9559], [2647, 9558], [2647, 9557]];
    for (const [objectId, objectTile, start, path] of [
      [21738, [2649, 9561, 0], [2649, 9562, 0], south],
      [21739, [2647, 9558, 0], [2647, 9557, 0], [...south.slice(0, -1).reverse(), [2649, 9562]]],
    ]) {
      const player = createPlayer(...start, 12);
      const ticks = timeline(player, objectId, objectTile);
      const jumps = ticksWith(ticks, (entry) => entry.animations.includes(741));
      assert.deepEqual(jumps, [2, 4, 6, 8, 10, 12, 14], `${objectId}: the first jump two ticks after reaching the stones, then every two ticks`);
      for (const at of jumps) assert.deepEqual(ticks[at].sounds, [2461], "synth 2461 with each jump");
      assert.deepEqual(ticks[2].messages, ["You carefully start crossing the stepping stones..."], "the start line with the first jump");
      assert.deepEqual(ticks[15].messages, ["...You safely cross to the other side."], "the end line the tick after the last jump");
      assert.equal(ticks[15].xp, 7.5);
      assert.equal(ticks.length, 16);
      assert.deepEqual(tileOf(player), path.at(-1).concat(0));
      assert.deepEqual(player.state.spam, ["You carefully start crossing the stepping stones...", "...You safely cross to the other side."]);
      assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393), [[12393, 1], [12393, 0]], "BUSY on, then off as it ends");
    }
  } finally {
    Math.random = random;
  }
});

test("Brimhaven Dungeon's lava stepping stones need 12 Agility going south from either stone, none going north (Wiki)", () => {
  for (const [objectId, objectTile] of [[21738, [2649, 9561, 0]], [21739, [2647, 9558, 0]]]) {
    const low = createPlayer(2649, 9562, 0, 11);
    operate(low, objectId, objectTile);
    assert.deepEqual(tileOf(low), [2649, 9562, 0], `${objectId}: refused below 12 from the north`);
    assert.equal(low.state.xp, 0);
    assert.match(low.state.messages.at(-1), /12/);
  }
});

test("Brimhaven Dungeon's lava stepping stones: a fall after the third jump lands on the north bank, hurt, with no XP (rsprox local 1000433)", () => {
  const random = Math.random;
  try {
    Math.random = () => 0.999;
    const player = createPlayer(2649, 9562, 0, 12);
    const ticks = timeline(player, 21738, [2649, 9561, 0]);
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(741)), [2, 4, 6], "three jumps");
    assert.deepEqual(ticks[8].animations, [764], "the slip two ticks after the third jump");
    assert.deepEqual(ticks[8].messages, ["...You lose your footing and fall into the lava."]);
    assert.deepEqual(ticks[8].sounds, [2493]);
    assert.ok(ticks[10].moved, "landed two ticks after the slip");
    assert.deepEqual(ticks[10].sounds, [2412]);
    assert.equal(ticks.length, 11, "BUSY clears with the landing");
    assert.deepEqual(tileOf(player), [2648, 9562, 0]);
    assert.equal(player.state.hits, 1);
    assert.equal(player.state.xp, 0);
    assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393), [[12393, 1], [12393, 0]]);
    // Going north never falls, from either stone (no capture of a fall that way).
    for (const [objectId, objectTile] of [[21739, [2647, 9558, 0]], [21738, [2649, 9561, 0]]]) {
      const back = createPlayer(2647, 9557, 0, 1);
      timeline(back, objectId, objectTile);
      assert.deepEqual(tileOf(back), [2649, 9562, 0], `${objectId}: across to the north bank`);
      assert.equal(back.state.hits, 0);
      assert.equal(back.state.xp, 7.5);
      assert.deepEqual(back.state.spam, ["You carefully start crossing the stepping stones...", "...You safely cross to the other side."]);
    }
  } finally {
    Math.random = random;
  }
});

test("a crossing's via tiles are walked in travel order, both ways", () => {
  const [crossing] = build({
    name: "Test stones", object: ObjectIds.STILE, level: 1,
    between: { ends: [[10, 10, 0], [10, 14, 0]], via: [[10, 11], [10, 12], [10, 13]], cross: [{ use: "hops", args: ["...via", "to"] }] },
  }, 0);
  const moves = (pos) => crossing.steps({ pos, obj: { x: 10, y: 12, z: 0 } }).filter((step) => step.move).map((step) => step.move);
  assert.deepEqual(moves({ x: 10, y: 10, z: 0 }), [[10, 11], [10, 12], [10, 13], [10, 14, 0]]);
  assert.deepEqual(moves({ x: 10, y: 14, z: 0 }), [[10, 13], [10, 12], [10, 11], [10, 10, 0]]);
});

/** The worn items for a crossbow and a mith grapple, in their equipment slots. */
function grappleGear() {
  const { Equipment } = PluginManager.getCoreApi();
  const worn = new Array(14).fill(null);
  worn[Equipment.WEAPON_SLOT] = { getId: () => 9183, getDefinition: () => ({ getName: () => "Mithril crossbow" }) };
  worn[Equipment.AMMUNITION_SLOT] = { getId: () => 9419, getDefinition: () => ({ getName: () => "Mith grapple" }) };
  return worn;
}

test("a grapple needs the gear and skills, or the barehanded Agility level (Wiki: Rough wall)", () => {
  const wall = [3033, 3390, 0];
  const fires = (player) => player.state.animations.includes(1779); // fire and climb (rsprox, rev 237)
  const bare = createPlayer(3033, 3390, 0, 40, { skills: { strength: 37, ranged: 19 } });
  operate(bare, ObjectIds.ROUGH_WALL_8, wall);
  assert.deepEqual(tileOf(bare), [3033, 3390, 0], "refused: no crossbow, and short of the barehanded 52");
  assert.ok(bare.state.messages.includes("You need a crossbow equipped to do that."));

  const geared = createPlayer(3033, 3390, 0, 11, { skills: { strength: 37, ranged: 19 }, worn: grappleGear() });
  operate(geared, ObjectIds.ROUGH_WALL_8, wall);
  assert.deepEqual(tileOf(geared), [3033, 3389, 1]);
  assert.ok(fires(geared), "fires the grapple");

  const weak = createPlayer(3033, 3390, 0, 11, { skills: { strength: 36, ranged: 19 }, worn: grappleGear() });
  operate(weak, ObjectIds.ROUGH_WALL_8, wall);
  assert.deepEqual(tileOf(weak), [3033, 3390, 0]);
  assert.ok(weak.state.messages.includes("You need a Strength level of at least 37 to attempt this."));

  const climber = createPlayer(3033, 3390, 0, 52);
  operate(climber, ObjectIds.ROUGH_WALL_8, wall);
  assert.deepEqual(tileOf(climber), [3033, 3389, 1], "barehanded at 52");
  assert.ok(!fires(climber), "no grapple fired");
});

test("the Catherby rocks grapple needs 35 Strength (Wiki: 32 Agility, 35 Strength, 35 Ranged)", () => {
  const rocks = [2869, 3429, 0];
  const weak = createPlayer(2864, 3429, 0, 32, { skills: { strength: 34, ranged: 35 }, worn: grappleGear() });
  operate(weak, 17042, rocks);
  assert.ok(weak.state.messages.includes("You need a Strength level of at least 35 to attempt this."), weak.state.messages.join(" | "));
  assert.deepEqual(tileOf(weak), [2864, 3429, 0], "refused at 34 Strength where the player stands on the launch tile");
  const strong = createPlayer(2864, 3429, 0, 32, { skills: { strength: 35, ranged: 35 }, worn: grappleGear() });
  const object = gameObject(17042, ...rocks, 0, 0);
  const route = { player: strong, object, objectId: 17042, clickType: 1, destination: null };
  hooks.route.forEach((handler) => handler(route));
  strong.setLocation(new Location(route.destination.x, route.destination.y, route.destination.z));
  hooks.click.get(17042)({ player: strong, object, objectId: 17042, clickType: 1, location: { x: 2869, y: 3429, z: 0 }, handled: false });
  assert.ok(!strong.state.messages.some((m) => /Strength level/.test(m)), "35 Strength is enough");
  strong.getAttribute("agility.obstacle")?.stop();
});

test("Stepping stone (Champions' Guild south) hops as local captures 1002281/1002550: a stone every 2 ticks, 2.5 XP twice", () => {
  const JUMP = 741; // human_spot_jump
  const short = createPlayer(3193, 3346, 0, 51);
  operate(short, 62412, [3193, 3344, 0]);
  assert.deepEqual(tileOf(short), [3193, 3346, 0], "refused at 51 Agility");
  assert.equal(short.state.xp, 0);

  for (const [start, tiles] of [
    [[3193, 3346, 0], [[3193, 3344, 0], [3193, 3342, 0], [3193, 3340, 0], [3193, 3338, 0]]],
    [[3193, 3338, 0], [[3193, 3340, 0], [3193, 3342, 0], [3193, 3344, 0], [3193, 3346, 0]]],
  ]) {
    const player = createPlayer(...start, 52);
    const moves = [];
    const setForceMovement = player.setForceMovement;
    player.setForceMovement = (value) => {
      if (value) moves.push([value.getSpeed(), value.getReverseSpeed(), value.getAnimation()]);
      return setForceMovement(value);
    };
    const busy = () => player.state.varbitLog.filter(([id]) => id === 12393).map(([, value]) => value);
    const ticks = timeline(player, 62412, [3193, 3344, 0]);
    // Capture tick +6 (the first hop) is test tick 0; a hop every 2 ticks, BUSY off 2 ticks after the last.
    assert.deepEqual(ticksWith(ticks, (entry) => entry.moved), [0, 2, 4, 6], `from ${start}`);
    assert.deepEqual(ticks.filter((entry) => entry.moved).map((entry) => entry.tile), tiles, `from ${start}: lands on each tile the tick it jumps`);
    assert.deepEqual(ticks.map((entry) => entry.animations), [[JUMP], [], [JUMP], [], [JUMP], [], [JUMP], [], []], "no reset at the end (none captured)");
    assert.deepEqual(ticks.map((entry) => entry.sounds).flat(), [2461, 2461, 2461, 2461]);
    assert.deepEqual(player.state.soundDetails, Array(4).fill([2461, 1, 20]));
    // Wiki: 2.5 XP twice, 5 a crossing; the capture pays the first with the third hop, the second as BUSY goes off.
    assert.deepEqual(ticksWith(ticks, (entry) => entry.xp > 0), [4, ticks.length - 1], `from ${start}`);
    assert.equal(player.state.xp, 5);
    assert.equal(ticks.length - 1, 8, "BUSY off 2 ticks after the last hop");
    assert.deepEqual(busy(), [1, 0]);
    // Exact move cycles 30-45, the jump on the move.
    assert.deepEqual(moves, Array(4).fill([30, 45, JUMP]));
  }
});

test("Stepping stone (Mort Myre Swamp): the leap line lands on the far shore, both ways (rsprox 1695 ticks 10469-10476; 361)", () => {
  for (const [from, to] of [[[3417, 3325, 0], [3422, 3325, 0]], [[3422, 3325, 0], [3417, 3325, 0]]]) {
    const player = createPlayer(...from, 99);
    timeline(player, 13504, [3419, 3325, 0]);
    assert.deepEqual(tileOf(player), to, `from ${from}`);
    assert.deepEqual(player.state.spam, ["You leap to the shore."], `from ${from}`);
    assert.deepEqual(player.state.messages, player.state.spam, `from ${from}: spam only`);
    assert.deepEqual(player.state.soundDetails, [[2461, 1, 15], [2461, 1, 15]], `from ${from}: synth 2461 on each hop`);
  }
});

test("Pillar (Corsair Cove Dungeon): two spot jumps with the gap line on the first, both ways (rsprox 350 ticks 1363-1370)", () => {
  for (const [from, to] of [[[1981, 8999, 1], [1981, 8994, 1]], [[1981, 8998, 1], [1981, 8994, 1]], [[1981, 8994, 1], [1981, 8998, 1]]]) {
    const player = createPlayer(...from, 99);
    const ticks = timeline(player, 31809, [1981, 8996, 1]);
    assert.deepEqual(tileOf(player), to, `from ${from}`);
    assert.deepEqual(player.state.spam, ["You cross the gap."], `from ${from}`);
    assert.deepEqual(player.state.soundDetails, [[2461, 1, 15], [2461, 1, 15]], `from ${from}: synth 2461 on each hop`);
    const soundTicks = ticks.map((entry, index) => entry.sounds.includes(2461) ? index : -1).filter((index) => index >= 0);
    const spamTick = ticks.findIndex((entry) => entry.messages.includes("You cross the gap."));
    assert.equal(spamTick, soundTicks[0], `from ${from}: the line lands with the first jump`);
    assert.equal(soundTicks[1] - soundTicks[0], 2, `from ${from}: the jumps are two ticks apart`);
  }
});

test("logging out on the Champions' Guild south stones lands on the far shore with both XP drops", () => {
  const player = createPlayer(3193, 3346, 0, 52);
  const object = gameObject(62412, 3193, 3344, 0);
  hooks.click.get(62412)({ player, object, objectId: 62412, clickType: 1, location: { x: 3193, y: 3344, z: 0 }, handled: false });
  tick();
  assert.equal(player.state.xp, 0, "the first XP comes with the third hop");
  hooks.logout.forEach((handler) => handler({ player }));
  assert.deepEqual(tileOf(player), [3193, 3338, 0]);
  assert.equal(player.getAttribute("agility.obstacle"), null);
  assert.equal(player.state.xp, 5);
});

test("the Crossbow Tree grapples from the Obelisk island to the Catherby shore, as rsprox 358 (rev 230)", () => {
  const core = agilityApi.core;
  const saved = { getType: core.MapObjects.getType, replace: core.ObjectManager.replaceInPlace, register: core.ObjectManager.register, deregister: core.ObjectManager.deregister };
  const key = (type, x, y) => `${type}:${x},${y}`;
  const placed = new Map([
    [key(10, 2841, 3434), new core.GameObject(17062, new Location(2841, 3434, 0), 10, 1, null)],
    [key(10, 2841, 3426), new core.GameObject(17064, new Location(2841, 3426, 0), 10, 1, null)],
    [key(22, 2841, 3433), new core.GameObject(730, new Location(2841, 3433, 0), 22, 1, null)],
  ]);
  const swaps = [];
  core.MapObjects.getType = (at, type) => placed.get(key(type, at.getX(), at.getY())) ?? null;
  core.ObjectManager.replaceInPlace = (from, to) => { swaps.push(["replace", from.getId(), to.getId(), to]); return to; };
  core.ObjectManager.register = (object) => swaps.push(["add", object.getId(), object]);
  core.ObjectManager.deregister = (object) => swaps.push(["del", object.getId(), object]);
  try {
    const player = createPlayer(2841, 3423, 0, 36, { skills: { strength: 22, ranged: 39 }, worn: grappleGear() });
    const moves = [];
    const setForceMovement = player.setForceMovement;
    player.setForceMovement = (value) => { if (value) moves.push(value); return setForceMovement(value); };
    const route = { player, object: gameObject(17062, 2841, 3434, 0, 1), objectId: 17062, clickType: 1, destination: null };
    hooks.route.forEach((handler) => handler(route));
    assert.deepEqual([route.destination.x, route.destination.y, route.destination.z], [2841, 3425, 0], "walks to the island launch tile");
    hooks.events.length = 0;
    const ticks = timeline(player, 17062, [2841, 3434, 0]);
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(4230)), [5], "xbows_human_fire_and_reload five ticks after arriving");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(4468)), [12], "xbows_water_obelisk_swimming_anim with the teleport");
    assert.equal(moves.length, 1, "one exact swim move");
    assert.deepEqual([moves[0].getStart().getX(), moves[0].getStart().getY()], [2841, 3425]);
    assert.deepEqual([moves[0].getEnd().getX(), moves[0].getEnd().getY()], [0, 5], "drawn five tiles north from 2841,3425");
    assert.equal(moves[0].getSpeed(), 0);
    assert.equal(moves[0].getReverseSpeed(), 160);
    assert.equal(moves[0].getDirection(), 0, "north");
    assert.equal(moves[0].getAnimation(), 4468);
    assert.deepEqual(player.state.soundDetails, [[2928, 1, 0], [2929, 1, 3]], "fire at the shot, swim sound delayed 3");
    assert.deepEqual(player.state.tileGraphics, [[68, 6, 2841, 3428, 0]], "watersplash between the island and the shore");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.moved), [12, 13], "teleport to 2841,3432 then a walk to 2841,3433");
    assert.deepEqual(tileOf(player), [2841, 3433, 0]);
    assert.deepEqual(player.state.messages, [], "no message on a successful grapple");
    assert.deepEqual(player.state.scripts.filter(([id]) => id === 915), [[915, 9], [915, 1]], "tabs hidden, then restored three ticks after landing");
    assert.equal(ticksWith(ticks, (entry) => entry.animations.includes(65535)).length, 1, "the swim pose is reset at the end");
    const swapsOf = (kind, id) => swaps.filter(([k, from]) => k === kind && from === id);
    const treeSwap = swaps.find(([kind, from, to]) => kind === "replace" && from === 17062 && to === 17063);
    const rockSwap = swaps.find(([kind, from, to]) => kind === "replace" && from === 17064 && to === 17065);
    assert.ok(treeSwap, "the tree turns grappled");
    assert.ok(rockSwap, "the island rock gains the rope");
    for (const [entry, x, y, face] of [[treeSwap, 2841, 3434, 1], [rockSwap, 2841, 3426, 1]]) {
      assert.deepEqual([entry[3].getLocation().getX(), entry[3].getLocation().getY()], [x, y]);
      assert.equal(entry[3].getType(), 10);
      assert.equal(entry[3].getFace(), face);
    }
    const treeRopes = swapsOf("add", 17034).map(([, , object]) => [object.getLocation().getX(), object.getLocation().getY(), object.getType(), object.getFace()]);
    assert.deepEqual(treeRopes, [3427, 3428, 3429, 3430, 3431, 3432].map((y) => [2841, y, 22, 1]), "rope tiles at 2841,3427-3432");
    const ropeOnDecor = swaps.find(([kind, from, to]) => kind === "replace" && from === 730 && to === 17034);
    assert.ok(ropeOnDecor, "rope takes the 3433 ground decoration's place");
    assert.deepEqual([ropeOnDecor[3].getLocation().getX(), ropeOnDecor[3].getLocation().getY(), ropeOnDecor[3].getType(), ropeOnDecor[3].getFace()], [2841, 3433, 22, 1]);
    const crossed = hooks.events.find((event) => event.name === "agility:obstacle" && event.payload.shortcut === "Crossbow Tree");
    assert.ok(crossed, "the obstacle event names the Crossbow Tree");
    assert.equal(crossed.payload.objectId, 17062);
    assert.equal(crossed.payload.method, "grapple");
    assert.deepEqual(tileOf(crossed.payload.player), [2841, 3433, 0], "the event's player is on the Catherby shore landing");
    for (let i = 0; i < 6; i++) tick();
    assert.ok(swapsOf("del", 17034).length === 6, "the six decoration-free ropes go 14 ticks after appearing");
    const decorBack = swaps.find(([kind, from, to]) => kind === "replace" && from === 17034 && to === 730);
    assert.ok(decorBack, "the 3433 ground decoration comes back");
    assert.deepEqual([decorBack[3].getLocation().getX(), decorBack[3].getLocation().getY(), decorBack[3].getType(), decorBack[3].getFace()], [2841, 3433, 22, 1]);
    const treeBack = swaps.find(([kind, from, to]) => kind === "replace" && from === 17063 && to === 17062);
    const rockBack = swaps.find(([kind, from, to]) => kind === "replace" && from === 17065 && to === 17064);
    assert.ok(treeBack && rockBack, "the tree and island rock are basic again");
    assert.deepEqual([treeBack[3].getLocation().getX(), treeBack[3].getLocation().getY(), treeBack[3].getFace()], [2841, 3434, 1]);
    assert.deepEqual([rockBack[3].getLocation().getX(), rockBack[3].getLocation().getY(), rockBack[3].getFace()], [2841, 3426, 1]);

    const shore = createPlayer(2841, 3433, 0, 36, { skills: { strength: 22, ranged: 39 }, worn: grappleGear() });
    const shoreRoute = { player: shore, object: gameObject(17062, 2841, 3434, 0, 1), objectId: 17062, clickType: 1, destination: null };
    hooks.route.forEach((handler) => handler(shoreRoute));
    assert.deepEqual([shoreRoute.destination.x, shoreRoute.destination.y], [2841, 3433], "no route to the island from the shore");
    const refused = timeline(shore, 17062, [2841, 3434, 0]);
    assert.deepEqual(refused[0].messages, ["I can't do that from here."]);
    assert.equal(shore.getAttribute("agility.obstacle") == null, true, "nothing plays from the shore");
    assert.deepEqual(tileOf(shore), [2841, 3433, 0]);

    const barehanded = createPlayer(2841, 3423, 0, 72);
    operate(barehanded, 17062, [2841, 3434, 0]);
    assert.deepEqual(tileOf(barehanded), [2841, 3433, 0], "the 72-Agility barehanded climb still crosses");
    assert.deepEqual(barehanded.state.scripts.filter(([id]) => id === 915), [], "barehanded never hides or restores tabs");
    const cancelledBarehanded = createPlayer(2841, 3425, 0, 72);
    hooks.click.get(17062)({ player: cancelledBarehanded, object: gameObject(17062, 2841, 3434, 0, 1), objectId: 17062, clickType: 1, location: { x: 2841, y: 3434, z: 0 }, handled: false });
    cancelledBarehanded.getAttribute("agility.obstacle").stop();
    assert.deepEqual(cancelledBarehanded.state.scripts, [], "cancelling a barehanded crossing does not restore tabs");
    const cancelledGrapple = createPlayer(2841, 3425, 0, 36, { skills: { strength: 22, ranged: 39 }, worn: grappleGear() });
    hooks.click.get(17062)({ player: cancelledGrapple, object: gameObject(17062, 2841, 3434, 0, 1), objectId: 17062, clickType: 1, location: { x: 2841, y: 3434, z: 0 }, handled: false });
    cancelledGrapple.getAttribute("agility.obstacle").stop();
    assert.deepEqual(cancelledGrapple.state.scripts.filter(([id]) => id === 915), [[915, 9], [915, 1]], "cancelling a grapple crossing brings the tabs back");
    // Restore the scenery state left by the cancelled grapple before the next assertions.
    for (let i = 0; i < 20 && tasks.length; i++) tick();
  } finally {
    for (let i = 0; i < 30 && tasks.length; i++) tick();
    core.MapObjects.getType = saved.getType;
    core.ObjectManager.replaceInPlace = saved.replace;
    core.ObjectManager.register = saved.register;
    core.ObjectManager.deregister = saved.deregister;
  }
});

test("Rocks (Catherby) grapple up the cliff as rsprox 357 (rev 230)", () => {
  const core = agilityApi.core;
  const saved = { getType: core.MapObjects.getType, replace: core.ObjectManager.replaceInPlace, register: core.ObjectManager.register, deregister: core.ObjectManager.deregister };
  const key = (type, x, y) => `${type}:${x},${y}`;
  const placed = new Map([
    [key(10, 2869, 3429), new core.GameObject(17042, new Location(2869, 3429, 0), 10, 0, null)],
    [key(22, 2869, 3429), new core.GameObject(17030, new Location(2869, 3429, 0), 22, 0, null)],
  ]);
  const swaps = [];
  core.MapObjects.getType = (at, type) => placed.get(key(type, at.getX(), at.getY())) ?? null;
  core.ObjectManager.replaceInPlace = (from, to) => { swaps.push(["replace", from.getId(), to.getId(), to]); return to; };
  core.ObjectManager.register = (object) => swaps.push(["add", object.getId(), object]);
  core.ObjectManager.deregister = (object) => swaps.push(["del", object.getId(), object]);
  try {
    const player = createPlayer(2864, 3429, 0, 32, { skills: { strength: 35, ranged: 35 }, worn: grappleGear() });
    const route = { player, object: gameObject(17042, 2869, 3429, 0, 0), objectId: 17042, clickType: 1, destination: null };
    hooks.route.forEach((handler) => handler(route));
    assert.deepEqual([route.destination.x, route.destination.y, route.destination.z], [2866, 3429, 0], "walks to the west launch tile");
    hooks.events.length = 0;
    const ticks = timeline(player, 17042, [2869, 3429, 0]);
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(4460)), [2], "xbows_human_shoot_grapple_up_cliff two ticks after arriving");
    assert.deepEqual(player.state.soundDetails, [[2928, 1, 55], [2454, 7, 55]], "fire then the rock's climb sound, both delayed 55");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.moved), [7, 9, 11], "one rope tile every two ticks");
    assert.deepEqual(ticks.filter((entry) => entry.moved).map((entry) => entry.tile), [
      [2867, 3429, 0], [2868, 3429, 0], [2869, 3430, 0],
    ]);
    assert.deepEqual(tileOf(player), [2869, 3430, 0]);
    assert.deepEqual(player.state.scripts.filter(([id]) => id === 915), [[915, 9], [915, 1]], "tabs hidden, then restored two ticks after landing");
    const swapsOf = (kind, id) => swaps.filter(([k, from]) => k === kind && from === id);
    const rockSwap = swaps.find(([kind, from, to]) => kind === "replace" && from === 17042 && to === 17043);
    const ropeUnder = swaps.find(([kind, from, to]) => kind === "replace" && from === 17030 && to === 17067);
    assert.ok(rockSwap, "the rock turns grappled");
    assert.ok(ropeUnder, "rope takes the 2869 ground decoration's place");
    for (const [entry, x, y, type, face] of [[rockSwap, 2869, 3429, 10, 0], [ropeUnder, 2869, 3429, 22, 0]]) {
      assert.deepEqual([entry[3].getLocation().getX(), entry[3].getLocation().getY()], [x, y]);
      assert.equal(entry[3].getType(), type);
      assert.equal(entry[3].getFace(), face);
    }
    const ropeAdds = swapsOf("add", 17067).map(([, , object]) => [object.getLocation().getX(), object.getLocation().getY(), object.getType(), object.getFace()]);
    assert.deepEqual(ropeAdds, [[2867, 3429, 22, 0], [2868, 3429, 22, 0]], "rope on 2867 and 2868");
    const crossed = hooks.events.find((event) => event.name === "agility:obstacle" && event.payload.shortcut === "Rocks (Catherby)");
    assert.ok(crossed, "the obstacle event names Rocks (Catherby)");
    assert.equal(crossed.payload.objectId, 17042);
    assert.equal(crossed.payload.method, "grapple");
    assert.deepEqual(tileOf(crossed.payload.player), [2869, 3430, 0], "the event's player is on the hilltop");
    for (let i = 0; i < 6; i++) tick();
    const underBack = swaps.find(([kind, from, to]) => kind === "replace" && from === 17067 && to === 17030);
    const rockBack = swaps.find(([kind, from, to]) => kind === "replace" && from === 17043 && to === 17042);
    assert.ok(underBack && rockBack, "the ground decoration and rock are back");
    assert.deepEqual([underBack[3].getLocation().getX(), underBack[3].getLocation().getY(), underBack[3].getType(), underBack[3].getFace()], [2869, 3429, 22, 0]);
    assert.deepEqual([rockBack[3].getLocation().getX(), rockBack[3].getLocation().getY(), rockBack[3].getType(), rockBack[3].getFace()], [2869, 3429, 10, 0]);
    assert.equal(swapsOf("del", 17067).length, 2, "the two decoration-free ropes are removed");
    const removedRopes = swapsOf("del", 17067).map(([, , object]) => [object.getLocation().getX(), object.getLocation().getY(), object.getType(), object.getFace()]);
    assert.deepEqual(removedRopes, [[2867, 3429, 22, 0], [2868, 3429, 22, 0]]);

    for (const objectId of [17042, 17043]) {
      const landing = createPlayer(2869, 3430, 0, 32, { skills: { strength: 35, ranged: 35 }, worn: grappleGear() });
      const refused = timeline(landing, objectId, [2869, 3429, 0]);
      assert.deepEqual(refused[0].messages, ["You can't do that from here."], `object ${objectId} from the hilltop`);
      assert.equal(landing.getAttribute("agility.obstacle") == null, true);
    }
  } finally {
    for (let i = 0; i < 30 && tasks.length; i++) tick();
    core.MapObjects.getType = saved.getType;
    core.ObjectManager.replaceInPlace = saved.replace;
    core.ObjectManager.register = saved.register;
    core.ObjectManager.deregister = saved.deregister;
  }
});

test("Rocks (Catherby hilltop) climb both ways at 68 Agility, as local capture 1002301 (rev 243)", () => {
  const random = Math.random;
  Math.random = () => 0.5;
  try {
    for (const [objectId, at, start, landing] of [
      [62423, [2867, 3428, 0], [2866, 3428, 0], [2869, 3428, 0]],
      [62424, [2868, 3428, 0], [2869, 3428, 0], [2866, 3428, 0]],
    ]) {
      const short = createPlayer(...start, 67);
      operate(short, objectId, at);
      assert.deepEqual(tileOf(short), start, `object ${objectId}: refused at 67 Agility`);

      const player = createPlayer(...start, 68);
      operate(player, objectId, at);
      assert.deepEqual(tileOf(player), landing, `object ${objectId} from ${start}`);
      assert.equal(player.state.blocked, false);
      assert.ok(player.state.animations.includes(ShortcutAnim.CLIMB_LOOP), `object ${objectId}: human_climbing_loop`);
      assert.equal(player.state.animations.at(-1), 65535, `object ${objectId}: the animation reset as it ends`);
      assert.deepEqual(player.state.soundDetails, [[2454, 5, 5]], `object ${objectId}: climbing_loop x5 delay 5`);
      assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393), [[12393, 1], [12393, 0]], `object ${objectId}: BUSY on, then off`);
      assert.deepEqual(player.state.messages ?? [], [], `object ${objectId}: no message`);
      assert.equal(player.state.xp, 0, `object ${objectId}: no XP`);
    }
  } finally {
    Math.random = random;
  }
});

test("Catherby Rocks refuses off the launch row before the gear check (rsprox 357 ticks 183-202, 1196)", () => {
  for (const [tile, message] of [
    [[2864, 3432], "You can't do that from here."],
    [[2860, 3429], "You can't do that from here."],
    [[2863, 3429], "You can't do that from here."],
  ]) {
    const player = createPlayer(...tile, 0, 32, { skills: { strength: 35, ranged: 35 } });
    operate(player, 17042, [2869, 3429, 0]);
    assert.ok(player.state.messages.includes(message), `${tile}: ${player.state.messages.join(" | ")}`);
    assert.equal(player.state.messages.includes("You need a crossbow equipped to do that."), false, `${tile}: range refusal first`);
    assert.equal(player.getAttribute("agility.obstacle") == null, true);
  }
  const near = createPlayer(2864, 3429, 0, 32, { skills: { strength: 35, ranged: 35 } });
  operate(near, 17042, [2869, 3429, 0]);
  assert.ok(near.state.messages.includes("You need a crossbow equipped to do that."), near.state.messages.join(" | "));
});

test("the Catherby grapple rocks (17042) no longer climb barehanded: that is the hilltop rocks beside them", () => {
  const climber = createPlayer(2864, 3429, 0, 99);
  operate(climber, 17042, [2869, 3429, 0]);
  assert.deepEqual(tileOf(climber), [2864, 3429, 0], "answered where the player stands");
  assert.ok(climber.state.messages.includes("You need a crossbow equipped to do that."), climber.state.messages.join(" | "));
});

test("the Strong Tree crosses barehanded at 78 Agility, with no grapple fired (Wiki: Shortcuts)", () => {
  const tree = [2873, 3134, 0];
  const fires = (player) => player.state.animations.includes(4230); // xbows_human_fire_and_reload
  const short = createPlayer(2874, 3142, 0, 77);
  operate(short, 17074, tree);
  assert.deepEqual(tileOf(short), [2874, 3142, 0], "refused: no crossbow, and short of the barehanded 78");
  const climber = createPlayer(2874, 3142, 0, 78);
  operate(climber, 17074, tree);
  assert.deepEqual(tileOf(climber), [2874, 3136, 0], "barehanded across the north channel at 78");
  assert.ok(!fires(climber), "no grapple fired");
});

test("the Strong Tree grapple crosses both channels in one click, as recorded (rsprox-361)", () => {
  const tree = [2873, 3134, 0];
  hooks.events.length = 0;
  const geared = createPlayer(2874, 3142, 0, 53, { skills: { strength: 21, ranged: 42 }, worn: grappleGear() });
  const ticks = timeline(geared, 17074, tree);
  assert.deepEqual(tileOf(geared), [2874, 3127, 0], "one click: island, then the south bank");
  const walked = ticks.map((entry) => entry.tile);
  assert.ok(walked.some((tile) => tile[0] === 2875 && tile[1] === 3135), "walks round the tree on its east side (rsprox-361 ticks 6191-6199)");
  assert.ok(!walked.some((tile) => tile[0] === 2874 && (tile[1] === 3134 || tile[1] === 3135)), "never through the 2x2 tree");
  const swimTick = ticks.findIndex((entry) => entry.animations.includes(4464));
  const secondFire = ticks.findIndex((entry, index) => index > swimTick && entry.animations.includes(4230));
  assert.ok(secondFire - swimTick >= 12, `the second shot follows the island walk and pause (swim ${swimTick}, fire ${secondFire})`);
  const crossed = hooks.events.find((event) => event.name === "agility:obstacle" && event.payload.shortcut === "Strong Tree (Karamja)");
  assert.equal(crossed?.payload.start?.y, 3142, "the finish event carries the bank tile the crossing started from");
  assert.equal(geared.state.animations.filter((anim) => anim === 4230).length, 2, "fired at each tree");
  assert.ok(geared.state.animations.includes(4464) && geared.state.animations.includes(4465), "the recorded swims");
  assert.ok(geared.state.sounds.includes(2928) && geared.state.sounds.includes(2929), "fire and swim sounds");
  assert.deepEqual(geared.state.spam.filter((line) => line.includes("successfully grapple")), [
    "You successfully grapple the tree on the island.",
    "You successfully grapple the tree on the opposite shore.",
  ]);
  const islander = createPlayer(2874, 3136, 0, 53, { skills: { strength: 21, ranged: 42 }, worn: grappleGear() });
  operate(islander, 17074, tree);
  assert.deepEqual(tileOf(islander), [2874, 3142, 0], "from the island, one grapple to the north bank");
  assert.deepEqual(islander.state.spam.filter((line) => line.includes("successfully grapple")), [
    "You successfully grapple the tree on the island.",
  ]);
});

test("the Strong Tree stays grappleable while its ropes are out (17075/17076)", () => {
  const tree = [2873, 3134, 0];
  for (const treeId of [17075, 17076]) {
    const islander = createPlayer(2874, 3136, 0, 53, { skills: { strength: 21, ranged: 42 }, worn: grappleGear() });
    operate(islander, treeId, tree);
    assert.deepEqual(tileOf(islander), [2874, 3142, 0], `tree ${treeId} (ropes out) still grapples to the north bank`);
  }
});

test("as captured (rsprox 4001, rev 237): a grapple wall fades out 5 ticks into the climb, lands with the fade in, and clears BUSY 2 ticks later", () => {
  const FADE_OUT = [0, 255, 0, 0, 50];
  const FADE_IN = [0, 0, 0, 255, 50];
  for (const [start, objectId, wall, landing] of [
    [[3033, 3390, 0], ObjectIds.ROUGH_WALL_8, [3033, 3390, 0], [3033, 3389, 1]],
    [[3032, 3388, 0], 17050, [3032, 3389, 0], [3032, 3389, 1]],
    // Yanille's north side lands across the wall's two tiles, on 3073 (rsprox 358 and 4001),
    [[2556, 3075, 0], 17047, [2556, 3074, 0], [2556, 3073, 1]],
    // and the south side on 3074, the far tile again (rsprox 358).
    [[2556, 3072, 0], 17047, [2556, 3073, 0], [2556, 3074, 1]],
  ]) {
    const player = createPlayer(...start, 39, { skills: { strength: 38, ranged: 21 }, worn: grappleGear() });
    const { state } = player;
    const ticks = timeline(player, objectId, wall);
    const climb = ticksWith(ticks, (entry) => entry.animations.includes(1779));
    assert.equal(climb.length, 1, `one fire-and-climb at ${wall}`);
    const at = climb[0];
    const moved = ticksWith(ticks, (entry) => entry.moved);
    assert.deepEqual(moved, [at + 7], "on the wall 7 ticks after the climb starts");
    assert.deepEqual(tileOf(player), landing);
    assert.deepEqual(state.overlays, [["open", 174, FADE_OUT], ["open", 174, FADE_IN], ["close"]]);
    assert.equal(ticks.length - 1, at + 9, "the crossing ends 2 ticks after the landing");
    assert.deepEqual(state.varbitLog.filter(([id]) => id === 12393), [[12393, 1], [12393, 0]], "BUSY on, then off as it ends");
  }
});

test("a grapple climb cut short closes the fade overlay and clears BUSY", () => {
  const player = createPlayer(3033, 3390, 0, 11, { skills: { strength: 37, ranged: 19 }, worn: grappleGear() });
  const wall = [3033, 3390, 0];
  hooks.click.get(ObjectIds.ROUGH_WALL_8)({ player, object: gameObject(ObjectIds.ROUGH_WALL_8, ...wall), objectId: ObjectIds.ROUGH_WALL_8, clickType: 1, location: { x: wall[0], y: wall[1], z: wall[2] }, handled: false });
  for (let i = 0; i < 6; i++) tick();
  assert.deepEqual(player.state.overlays, [["open", 174, [0, 255, 0, 0, 50]]], "faded out");
  player.getAttribute("agility.obstacle").stop();
  assert.deepEqual(player.state.overlays.at(-1), ["close"]);
  assert.equal(player.state.varbits.get(12393), 0);
});

test("Yanille's south-wall grapple updates Ardougne medium progress after crossing", () => {
  const wall = [2556, 3074, 0];
  const credits = () => hooks.events.filter((event) => event.name === "agility:yanille-grapple");
  const taskKey = "grapple-over-yanille-s-south-wall";
  const ardougne = DiaryData.BY_KEY.get("ardougne");
  const medium = ardougne.tiers.medium;
  const assertNoProgress = (player) => {
    assert.equal(player.getAttribute(DiaryProgress.TASKS_ATTRIBUTE)?.ardougne?.includes(taskKey) ?? false, false);
    assert.equal(player.state.varbits.get(medium.countVarbit), undefined);
  };

  DiaryProgress({
    core: PluginManager.getCoreApi(),
    persistAttribute() {},
    onPlayerLogin() {},
    onPlayerProcess() {},
    getTaskManager: () => taskManager,
    emitCustomEvent() {},
  });
  hooks.answers["diary:task"] = AchievementDiaries._test.onTask;
  YanilleGrappleDiary.register({
    onCustomEvent: (name, handler) => { hooks.answers[name] = handler; },
    emitCustomEvent: (name, payload) => {
      hooks.events.push({ name, payload });
      hooks.answers[name]?.(payload);
    },
  });

  hooks.events.length = 0;
  const grappler = createPlayer(2556, 3075, 0, 39, {
    skills: { strength: 38, ranged: 21 },
    worn: grappleGear(),
  });
  operate(grappler, 17047, wall);
  assert.deepEqual(tileOf(grappler), [2556, 3073, 1], "rsprox 358, 4001");
  assert.equal(credits().length, 1);
  assert.equal(credits()[0].payload.method, "grapple");
  assert.deepEqual(grappler.getAttribute(DiaryProgress.TASKS_ATTRIBUTE).ardougne, [taskKey]);
  assert.equal(grappler.state.varbits.get(medium.countVarbit), 1);
  assert.equal(grappler.state.varbits.get(ardougne.startedVarbit), 1);

  hooks.events.length = 0;
  const otherApproach = createPlayer(2556, 3072, 0, 39, {
    skills: { strength: 38, ranged: 21 },
    worn: grappleGear(),
  });
  operate(otherApproach, 17047, [2556, 3073, 0]);
  assert.deepEqual(tileOf(otherApproach), [2556, 3074, 1], "rsprox 358");
  assert.equal(credits().length, 1);
  assert.deepEqual(otherApproach.getAttribute(DiaryProgress.TASKS_ATTRIBUTE).ardougne, [taskKey]);
  assert.equal(otherApproach.state.varbits.get(medium.countVarbit), 1);

  hooks.events.length = 0;
  const barehanded = createPlayer(2556, 3075, 0, 69, {
    skills: { strength: 37, ranged: 21 },
    worn: grappleGear(),
  });
  operate(barehanded, 17047, wall);
  assert.deepEqual(tileOf(barehanded), [2556, 3073, 1], "the far tile, as the grapple lands");
  assert.equal(credits().length, 0, "the level-69 barehanded alternative does not count");
  assertNoProgress(barehanded);

  hooks.events.length = 0;
  const privateArea = createPlayer(2556, 3075, 0, 39, {
    skills: { strength: 38, ranged: 21 },
    worn: grappleGear(),
  });
  privateArea.getPrivateArea = () => ({});
  operate(privateArea, 17047, wall);
  assert.equal(credits().length, 0, "a private crossing does not count");
  assertNoProgress(privateArea);

  hooks.events.length = 0;
  const interrupted = createPlayer(2556, 3075, 0, 39, {
    skills: { strength: 38, ranged: 21 },
    worn: grappleGear(),
  });
  hooks.click.get(17047)({ player: interrupted, object: gameObject(17047, ...wall), objectId: 17047, clickType: 1, location: { x: wall[0], y: wall[1], z: wall[2] }, handled: false });
  interrupted.getAttribute("agility.obstacle").stop();
  assert.equal(credits().length, 0, "an interrupted action does not count");
  assertNoProgress(interrupted);

  hooks.events.length = 0;
  const otherWall = createPlayer(2556, 3072, 0, 39, {
    skills: { strength: 38, ranged: 21 },
    worn: grappleGear(),
  });
  otherWall.setLocation(new Location(3033, 3390, 0));
  operate(otherWall, 17047, [3033, 3390, 0]);
  assert.deepEqual(tileOf(otherWall), [3033, 3389, 1]);
  assert.equal(credits().length, 0, "a Falador wall crossing does not count");
  assertNoProgress(otherWall);

  hooks.events.length = 0;
  const loggedOut = createPlayer(2556, 3075, 0, 39, {
    skills: { strength: 38, ranged: 21 },
    worn: grappleGear(),
  });
  const object = gameObject(17047, ...wall);
  hooks.click.get(17047)({ player: loggedOut, object, objectId: 17047, clickType: 1, location: { x: wall[0], y: wall[1], z: wall[2] }, handled: false });
  tick();
  hooks.logout.forEach((handler) => handler({ player: loggedOut }));
  assert.equal(credits().length, 0, "logout fast-forward does not count");
  assertNoProgress(loggedOut);

  hooks.events.length = 0;
  const dead = createPlayer(2556, 3075, 0, 39, {
    skills: { strength: 38, ranged: 21 },
    worn: grappleGear(),
  });
  hooks.click.get(17047)({ player: dead, object: gameObject(17047, ...wall), objectId: 17047, clickType: 1, location: { x: wall[0], y: wall[1], z: wall[2] }, handled: false });
  dead.getHitpoints = () => 0;
  tick();
  assert.equal(credits().length, 0, "death interrupts the crossing");
  assertNoProgress(dead);

  delete hooks.answers["agility:yanille-grapple"];
  delete hooks.answers["diary:task"];
});

test("a quest gate refuses only when the quest plugin says it isn't done", () => {
  const window = [3290, 3158, 0];
  try {
    hooks.answers["quest:is-complete"] = (request) => {
      if (request.key === "prince_ali_rescue") request.complete = false;
    };
    const before = createPlayer(3290, 3157, 0);
    operate(before, ObjectIds.BIG_WINDOW, window);
    assert.ok(before.state.messages.includes("You need to complete Prince Ali Rescue to use this shortcut."));
    hooks.answers["quest:is-complete"] = (request) => {
      if (request.key === "prince_ali_rescue") request.complete = true;
    };
    const after = createPlayer(3290, 3157, 0);
    operate(after, ObjectIds.BIG_WINDOW, window);
    assert.ok(!after.state.messages.some((message) => message.includes("Prince Ali")));
  } finally {
    delete hooks.answers["quest:is-complete"];
  }
  const unknown = createPlayer(3290, 3157, 0);
  operate(unknown, ObjectIds.BIG_WINDOW, window);
  assert.ok(!unknown.state.messages.some((message) => message.includes("Prince Ali")), "a quest no plugin knows is no bar");
});

// Wiki (Shortcuts): the Al Kharid big window and broken wall are one shortcut that "Requires completion of Prince Ali
// Rescue"; the Stalker Den cave is "after Shadows of Custodia". The broken wall and the cave had no quest gate.
test("the Al Kharid broken wall and the Stalker Den cave need their quests", () => {
  try {
    hooks.answers["quest:is-complete"] = (request) => { request.complete = false; };
    const wall = createPlayer(3295, 3157, 0);
    operate(wall, 33344, [3295, 3157, 0]);
    assert.ok(wall.state.messages.includes("You need to complete Prince Ali Rescue to use this shortcut."), wall.state.messages.join(" | "));
    const cave = createPlayer(1324, 3363, 0);
    operate(cave, 57279, [1324, 3364, 0]);
    assert.ok(cave.state.messages.includes("You need to complete Shadows of Custodia to use this shortcut."), cave.state.messages.join(" | "));
  } finally {
    delete hooks.answers["quest:is-complete"];
  }
});

/** Runs `body` with the given diary tiers done and (separately) claimed, as "key:tier". */
function withDiaries({ complete = [], claimed = [] }, body) {
  hooks.answers["diary:is-complete"] = (request) => { request.complete = complete.includes(`${request.diary}:${request.tier}`); };
  hooks.answers["diary:is-reward-claimed"] = (request) => { request.claimed = claimed.includes(`${request.diary}:${request.tier}`); };
  try {
    body();
  } finally {
    delete hooks.answers["diary:is-complete"];
    delete hooks.answers["diary:is-reward-claimed"];
  }
}

// Wiki (Shortcuts; Crevice (Heroes' Guild)): the hard Falador Diary unlocks the crevice (#6420).
test("a diary shortcut refuses a player without the tier and lets one with it through", () => {
  withDiaries({}, () => {
    const player = createPlayer(2898, 9902, 0);
    operate(player, ObjectIds.CREVICE_7, [2898, 9901, 0]);
    assert.ok(player.state.messages.includes("You need to complete the hard Falador Diary to use this shortcut."), player.state.messages.join(" | "));
    assert.equal(player.state.xp, 0, "not crossed");
  });
  withDiaries({ complete: ["falador:hard"] }, () => {
    const player = createPlayer(2898, 9902, 0);
    operate(player, ObjectIds.CREVICE_7, [2898, 9901, 0]);
    assert.ok(!player.state.messages.some((message) => message.includes("Diary")), player.state.messages.join(" | "));
  });
});

// Wiki (Narrow crevice (Deep Wilderness Dungeon)): "You need to complete the medium tier of the
// Wilderness achievement diary to use this shortcut" (sic, no period).
test("the Deep Wilderness Dungeon crevice gives the Wiki's diary refusal", () => {
  withDiaries({}, () => {
    const player = createPlayer(3046, 10326, 0);
    operate(player, 19043, [3046, 10327, 0]);
    assert.ok(player.state.messages.includes("You need to complete the medium tier of the Wilderness achievement diary to use this shortcut"), player.state.messages.join(" | "));
    assert.deepEqual(tileOf(player), [3046, 10326, 0]);
  });
});

// Wiki (Dark tunnel (Motherlode Mine)): the northern tunnel by the bank needs the medium Falador
// Diary, and "the reward for the medium diary must be accepted"; the southern one needs no diary.
test("the Motherlode Mine's eastern dark tunnel needs the medium Falador Diary claimed (#6420)", () => {
  const refusal = "You need to complete the medium Falador Diary to use this shortcut.";
  withDiaries({ complete: ["falador:easy", "falador:medium"] }, () => {
    const player = createPlayer(3759, 5670, 0);
    operate(player, 10047, [3760, 5670, 0]);
    assert.ok(player.state.messages.includes(refusal), "done but not claimed: " + player.state.messages.join(" | "));
    assert.deepEqual(tileOf(player), [3759, 5670, 0]);
  });
  withDiaries({ complete: ["falador:easy", "falador:medium"], claimed: ["falador:easy", "falador:medium"] }, () => {
    const player = createPlayer(3759, 5670, 0);
    operate(player, 10047, [3760, 5670, 0]);
    assert.ok(!player.state.messages.includes(refusal), player.state.messages.join(" | "));
    assert.deepEqual(tileOf(player), [3765, 5671, 0], "through to the bank side");
  });
});

test("the Motherlode Mine's southern dark tunnel needs no diary and crosses between its own ends", () => {
  withDiaries({}, () => {
    const north = createPlayer(3745, 5646, 0);
    operate(north, 10047, [3745, 5645, 0]);
    assert.deepEqual(tileOf(north), [3744, 5641, 0], north.state.messages.join(" | "));
    const south = createPlayer(3744, 5641, 0);
    operate(south, 10047, [3744, 5642, 0]);
    assert.deepEqual(tileOf(south), [3745, 5646, 0], south.state.messages.join(" | "));
    assert.ok(!south.state.messages.some((message) => message.includes("Diary")));
  });
});

test("failures roll the OSRS low/high success chance the Wiki charts", () => {
  const random = Math.random;
  try {
    // Lumbridge Swamp Caves stones: low 51, high 252 -> 52/256 at level 1.
    const stones = [3207, 9572, 0];
    Math.random = () => 51.5 / 256;
    const lucky = createPlayer(3208, 9572, 0, 1);
    operate(lucky, ObjectIds.STEPPING_STONE_2, stones);
    assert.equal(lucky.state.xp, 3, "success: 3 XP");
    Math.random = () => 52.5 / 256;
    const unlucky = createPlayer(3208, 9572, 0, 1);
    operate(unlucky, ObjectIds.STEPPING_STONE_2, stones);
    assert.equal(unlucky.state.xp, 1, "failure: 1 XP");
  } finally {
    Math.random = random;
  }
});

/** The Lumbridge Swamp Caves' two stones, both ways: [object, stone, near end, far end, the water tile a fall lands on]. */
const SWAMP_CAVE_STONES = [
  [5949, [3221, 9554, 0], [3221, 9556, 0], [3221, 9552, 0], [3222, 9554, 0]],
  [5949, [3221, 9554, 0], [3221, 9552, 0], [3221, 9556, 0], [3220, 9554, 0]],
  // Ours: every recording is of 5949, so this stone's falls mirror it.
  [5948, [3206, 9572, 0], [3208, 9572, 0], [3204, 9572, 0], [3206, 9571, 0]],
  [5948, [3206, 9572, 0], [3204, 9572, 0], [3208, 9572, 0], [3206, 9573, 0]],
];

test("the Lumbridge Swamp Caves' stones: two leaps three ticks apart, the XP with the second (rsprox.com 162a4e1e t19319, 57c9276c t11741)", (t) => {
  t.mock.method(Math, "random", () => 0);
  for (const [id, stone, from, to] of SWAMP_CAVE_STONES) {
    const player = createPlayer(...from, 1);
    const ticks = timeline(player, id, stone);
    assert.deepEqual(ticks.map((entry) => entry.tile), [stone, stone, stone, to, to, to, to], "placed as each leap starts");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(769)), [0, 3]);
    assert.deepEqual(player.state.soundDetails, [[2461, 1, 35], [2461, 1, 35]]);
    assert.deepEqual(ticks.map((entry) => entry.xp), [0, 0, 0, 3, 0, 0, 0]);
    assert.deepEqual(player.state.animations, [769, 769], "no reset at the end");
    assert.deepEqual(player.state.spam, ["You leap across with a mighty leap!"]);
    assert.deepEqual(player.state.messages, player.state.spam, "spam only, and no end line");
    assert.deepEqual(player.state.varbitLog.filter(([varbit]) => varbit === 12393), [[12393, 1], [12393, 0]]);
    const { moves } = crossLogged(createPlayer(...from, 1), id, stone);
    assert.deepEqual(moves.map((move) => move.cycles), [[47, 59], [47, 59]]);
  }
});

test("falling off a Lumbridge Swamp Caves stone: into the water on the left, out on the far bank, unhurt (rsprox.com 38b2f7d2 t4088, 3501e226 t2547)", (t) => {
  t.mock.method(Math, "random", () => 0.999);
  for (const [id, stone, from, to, water] of SWAMP_CAVE_STONES) {
    const player = createPlayer(...from, 1);
    const ticks = timeline(player, id, stone);
    assert.deepEqual(ticks.map((entry) => entry.tile), [stone, stone, stone, stone, water, water, to, to, to]);
    assert.deepEqual(ticks.map((entry) => entry.messages), [
      ["You leap across with a mighty leap!"], [], [], ["You slip over on the slimy stone."], [], [], [], [], ["You scramble out of the muddy water."],
    ]);
    assert.deepEqual(player.state.spam, player.state.messages, "all spam");
    assert.deepEqual(ticks.map((entry) => entry.sounds), [[2461], [], [], [2493, 2493], [1658], [], [], [], []]);
    assert.deepEqual(player.state.soundDetails[1], [2493, 7, 0]);
    assert.deepEqual(player.state.animations, [769, 764], "no reset at the end");
    assert.deepEqual(ticks.map((entry) => entry.render), [-1, -1, -1, -1, 765, 765, 765, -1, -1], "human_drowning in the water");
    assert.deepEqual(player.state.tileGraphics, [[68, 1, ...water]], "the splash");
    assert.deepEqual(ticks.map((entry) => entry.xp), [0, 0, 0, 0, 0, 0, 0, 0, 1]);
    assert.equal(player.state.hits, 0);
    assert.equal(player.state.temporaryMovementType, 1, "two tiles to the bank, drawn as a walk");
    const { moves } = crossLogged(createPlayer(...from, 1), id, stone);
    assert.deepEqual(moves.map((move) => move.cycles), [[47, 59], [0, 5]]);
  }
});

test("the swamp caves' water puts out a candle, not a sapphire or bullseye lantern (rsprox.com 3501e226 t2224, 38b2f7d2 t4094; Wiki: Light sources)", (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const { Item } = require("../dist/game/model/Item");
  const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
  // Only its core: extinguishAll needs nothing else of the plugin.
  require("../plugins/items/LightSources.plugin").register(new Proxy({ core: PluginManager.getCoreApi() }, { get: (api, key) => api[key] ?? (() => {}) }));
  for (const [lights, after, sounds] of [
    [[ItemIdentifiers.LIT_CANDLE], [ItemIdentifiers.CANDLE], [2412]],
    [[ItemIdentifiers.SAPPHIRE_LANTERN_3, ItemIdentifiers.BULLSEYE_LANTERN_3], [ItemIdentifiers.SAPPHIRE_LANTERN_3, ItemIdentifiers.BULLSEYE_LANTERN_3], []],
    [[], [], []],
  ]) {
    const player = createPlayer(3221, 9556, 0, 1);
    const items = lights.map((id) => new Item(id, 1));
    const inventory = player.getInventory();
    player.getInventory = () => ({ ...inventory, getItems: () => items });
    const ticks = timeline(player, 5949, [3221, 9554, 0]);
    assert.deepEqual(items.map((item) => item.getId()), after);
    assert.deepEqual(ticks[6].sounds, sounds, "as the player reaches the bank");
  }
});

test("Werewolf deathslide failure pays XP without reporting obstacle completion", (t) => {
  const course = COURSES.find(entry => entry.key === "werewolf");
  const deathslide = course.obstacles.find(obstacle => obstacle.index === 11);
  const start = [3528, 9910, 0];
  const completions = [];
  hooks.answers["agility:course-obstacle-completed"] = event => {
    completions.push(event);
    event.energyUnits = 300;
  };
  t.after(() => {
    delete hooks.answers["agility:roll"];
    delete hooks.answers["agility:course-obstacle-completed"];
  });

  hooks.answers["agility:roll"] = event => { event.success = false; };
  const fallen = createPlayer(...start, 60);
  operate(fallen, deathslide.object, start);
  assert.equal(fallen.state.xp, 160);
  assert.equal(fallen.state.hits, 1);
  assert.equal(fallen.getRunEnergy(), 50);
  assert.deepEqual(completions, []);

  hooks.answers["agility:roll"] = event => { event.success = true; };
  const landed = createPlayer(...start, 60);
  operate(landed, deathslide.object, start);
  assert.equal(landed.state.xp, 200);
  assert.equal(landed.getRunEnergy(), 53);
  assert.deepEqual(completions.map(({ player, course }) => [player, course]), [[landed, "werewolf"]]);
});

test("Werewolf deathslide with a helmet: the Agility Trainer's chathead dialogue refuses (rsprox 1858 t15985-15990; Wiki)", () => {
  const { NpcDialogue } = PluginManager.getCoreApi();
  const course = COURSES.find(entry => entry.key === "werewolf");
  const deathslides = course.obstacles.filter(obstacle => obstacle.index === 11);
  assert.deepEqual(deathslides.map(obstacle => obstacle.object), [11644, 11645, 11646], "all three zip-line locs");
  const start = [3529, 9910, 0];
  const helmet = { getId: () => 1149 };
  const ringOfCharos = { getId: () => 6465 };

  /** Clicks the deathslide and plays the dialogue the server opens, returning the lines and packets. */
  function refuse(objectId, objectTile, worn) {
    const player = createPlayer(...start, 60, { worn });
    const shown = [];
    const packets = [];
    const sender = player.getPacketSender;
    player.getPacketSender = () => {
      const chain = sender();
      for (const method of ["sendChatboxInterface", "sendNpcHeadOnInterface", "sendInterfaceAnimation",
        "sendString", "sendInterfaceFlagsRange", "sendClientScript", "sendTypedMessage"]) {
        const send = chain[method] ?? (() => chain);
        chain[method] = (...args) => {
          const result = send(...args);
          packets.push([method, ...args]);
          return result ?? chain;
        };
      }
      return chain;
    };
    player.getDialogueManager = () => ({
      startDialogues: (chain) => {
        for (const dialogue of chain.getDialogues().values()) {
          shown.push(dialogue);
          dialogue.send(player);
        }
      },
    });
    operate(player, objectId, objectTile);
    return { player, shown, packets };
  }

  const text = "You need to take your headgear off before you try the Deathslide, otherwise you won't be able to get a good enough grip with your teeth.";
  for (const slide of deathslides) {
    const tile = slide.object === 11644 ? [3528, 9911, 0] : slide.object === 11645 ? [3527, 9910, 0] : [3529, 9910, 0];
    const withRing = refuse(slide.object, tile, [helmet, ...Array(11), ringOfCharos]);
    assert.equal(withRing.shown.length, 1, `${slide.object}: the helmet refusal is the trainer's dialogue, not a game message`);
    assert.ok(withRing.shown[0] instanceof NpcDialogue);
    assert.equal(withRing.shown[0].getNpcId(), 5926, "the Agility Trainer (werewolf_trainer_2)");
    assert.equal(withRing.shown[0].getText(), text);
    assert.deepEqual(withRing.player.state.messages, [`Agility Trainer|${text}`], `${slide.object}: the dialogue history line only, no game message`);
    assert.ok(withRing.packets.some(([method, id]) => method === "sendChatboxInterface" && id === 231));
    assert.ok(withRing.packets.some(([method, npc]) => method === "sendNpcHeadOnInterface" && npc === 5926));
    assert.ok(withRing.packets.some(([method, uid, anim]) => method === "sendInterfaceAnimation" && uid === ((231 << 16) | 2) && anim === 6551),
      "the captured wolf chathead animation");
    assert.equal(withRing.player.state.xp, 0);
    assert.deepEqual(tileOf(withRing.player), [3528, 9910, 0], `${slide.object}: the route brings them to the slide's tile; they do not slide`);
    assert.deepEqual(withRing.player.state.animations, []);
    assert.deepEqual(withRing.player.state.sounds, []);

    const human = refuse(slide.object, tile, [helmet, ...Array(11)]);
    assert.equal(human.shown.length, 1);
    assert.ok(human.shown[0] instanceof NpcDialogue);
    assert.equal(human.shown[0].getNpcId(), 5926);
    assert.equal(human.shown[0].getText(), "That headgear won't help you here, human! Take it off!");
    assert.equal(human.player.state.xp, 0);
    assert.deepEqual(tileOf(human.player), [3528, 9910, 0]);
  }
});

test("a failure that still crosses moves the player and hurts them (Wiki: Jutting wall)", () => {
  const random = Math.random;
  try {
    Math.random = () => 0.99;
    const player = createPlayer(2400, 4404, 0, 46);
    operate(player, ObjectIds.JUTTING_WALL_2, [2400, 4403, 0]);
    assert.deepEqual(tileOf(player), [2400, 4402, 0], "still crossed");
    assert.equal(player.state.hits, 1);
    assert.equal(player.state.xp, 6, "the failure's 6 XP");
  } finally {
    Math.random = random;
  }
});

test("Slayer Tower's spikey chains: a failed climb still arrives, with the recorded message, 6 XP and 2-5 damage on that tick", () => {
  const RIPPED = "You rip your hands to pieces on the chain as you climb.";
  const random = Math.random;
  const chains = [
    { id: 16537, at: [3422, 3550, 0], from: [3422, 3549, 0], level: 61, to: 1 },
    { id: 16538, at: [3422, 3550, 1], from: [3422, 3549, 1], level: 61, to: 0 },
    { id: 16537, at: [3447, 3576, 1], from: [3447, 3577, 1], level: 71, to: 2 },
    { id: 16538, at: [3447, 3576, 2], from: [3447, 3577, 2], level: 71, to: 1 },
  ];
  // The Morytania Diary counts this event: only a climb without damage does (Wiki).
  const cleared = [];
  hooks.answers["agility:obstacle"] = ({ player }) => cleared.push(player);
  try {
    for (const { id, at, from, level, to } of chains) {
      Math.random = () => 0.99;
      const ripped = createPlayer(...from, level);
      const ticks = timeline(ripped, id, at);
      const arrival = ticks.findIndex((entry) => entry.moved);
      assert.equal(ripped.getLocation().getZ(), to, "still climbed");
      assert.equal(arrival, 1);
      assert.deepEqual(ticks[arrival].messages, [RIPPED]);
      assert.deepEqual(ripped.state.spam, [RIPPED], "a spam message");
      assert.equal(ticks[arrival].xp, 6);
      assert.equal(ripped.state.xp, 6);
      assert.deepEqual(ripped.state.damage, [5], "the most it hurts");
      assert.deepEqual(cleared, [], "a failed climb is no diary climb");

      // The climb's roll fails, the damage rolls its lowest.
      let rolls = 0;
      Math.random = () => (rolls++ === 0 ? 0.99 : 0);
      const scratched = createPlayer(...from, level);
      timeline(scratched, id, at);
      assert.deepEqual(scratched.state.damage, [2], "the least");
      assert.deepEqual(cleared, []);

      Math.random = () => 0;
      const climbed = createPlayer(...from, level);
      timeline(climbed, id, at);
      assert.equal(climbed.getLocation().getZ(), to);
      assert.equal(climbed.state.xp, 3);
      assert.equal(climbed.state.hits, 0);
      assert.deepEqual(climbed.state.messages, []);
      assert.deepEqual(cleared, [climbed]);
      cleared.length = 0;
    }
  } finally {
    delete hooks.answers["agility:obstacle"];
    Math.random = random;
  }
});

test("Lighthouse basalt rocks: a jump lands on the far rock with 2 XP, a slip washes the player back and hurts them (capture HorrorFromTheDeep ticks 81-96)", () => {
  const random = Math.random;
  try {
    Math.random = () => 0;
    const jumper = createPlayer(2522, 3600, 0, 99);
    const jump = timeline(jumper, 4553, [2522, 3602, 0]);
    assert.ok(jump[0].moved, "lands on the click tick");
    assert.deepEqual(tileOf(jumper), [2522, 3602, 0]);
    assert.ok(jump.some((entry) => entry.sounds.includes(2461)), "the jump sound");
    assert.equal(jumper.state.xp, 2);
    assert.equal(jumper.state.hits, 0);

    Math.random = () => 0.999;
    const slipper = createPlayer(2522, 3600, 0, 1);
    const slip = timeline(slipper, 4553, [2522, 3602, 0]);
    const messages = slip.flatMap((entry) => entry.messages);
    assert.deepEqual(messages, ["You slip on the slimy causeway.", "The tide sweeps you back to shore."]);
    assert.deepEqual(tileOf(slipper), [2521, 3595, 0], "washed back to the beach beside the fall tile");
    assert.equal(slipper.state.hits, 1);
    assert.equal(slipper.state.xp, 0.5);
    assert.equal(slipper.getAttribute("agility.obstacle") ?? null, null, "the obstacle is released");
    assertSwamBack(slip, 2521, 3595);

    // #7645: the reporter's slip, on the pair second from the lighthouse; it washes north to the shore.
    const northSlipper = createPlayer(2514, 3613, 0, 1);
    const northSlip = timeline(northSlipper, 4557, [2514, 3615, 0]);
    assert.deepEqual(tileOf(northSlipper), [2513, 3619, 0], "washed to the shore beside the fall tile");
    assertSwamBack(northSlip, 2513, 3619);
  } finally {
    Math.random = random;
  }
});

/** The tide's wash (#7645): every tile of it is swum (human_swim), and the walk render is back on the shore. */
function assertSwamBack(ticks, shoreX, shoreY) {
  // The first move onto that column is the fall into the water, before the splash.
  const washed = ticks.filter((entry) => entry.moved && entry.tile[0] === shoreX).slice(1);
  assert.ok(washed.length >= 2, "the tide carries the player tile by tile");
  for (const entry of washed.slice(0, -1)) assert.equal(entry.render, 772, `swimming on ${entry.tile}`);
  const shore = washed[washed.length - 1];
  assert.deepEqual(shore.tile.slice(0, 2), [shoreX, shoreY]);
  assert.equal(shore.render, -1, "walking again on the shore tile, as the capture's appearance update there");
  assert.equal(ticks[ticks.length - 1].render, -1);
}

test("Rellekka's broken bridge: a dive that can fail before Horror from the Deep's planks, a safe walk after (capture HorrorFromTheDeep ticks 326-362)", () => {
  const random = Math.random;
  try {
    Math.random = () => 0.999;
    const diver = createPlayer(2596, 3608, 0, 1);
    timeline(diver, 4616, [2598, 3608, 0]);
    assert.deepEqual(tileOf(diver), [2598, 3608, 0], "a failed dive still lands on the far spot");
    assert.equal(diver.state.hits, 1);
    assert.equal(diver.state.xp, 0.7);

    const walker = createPlayer(2596, 3608, 0, 1);
    walker.state.varbits.set(36, 1).set(37, 1);
    timeline(walker, 4616, [2598, 3608, 0]);
    assert.deepEqual(tileOf(walker), [2599, 3608, 0], "past the far spot");
    assert.equal(walker.state.hits, 0, "the repaired bridge never fails, even on the worst roll");
    assert.equal(walker.state.xp, 1);
    assert.ok(walker.state.sounds.includes(2451), "the balancing sound");
  } finally {
    Math.random = random;
  }
});

test("shortcuts sharing an object id are told apart by their tile", () => {
  const dropTile = [3033, 3390, 1];
  const player = createPlayer(3033, 3389, 1);
  operate(player, ObjectIds.WALL_60, dropTile);
  assert.deepEqual(tileOf(player), [3033, 3391, 0]);
});

test("Shayzien: the shared start goes on into either course, and the beams need the grapple", () => {
  const basic = COURSES.find((course) => course.key === "shayzien-basic");
  const advanced = COURSES.find((course) => course.key === "shayzien-advanced");
  const shared = basic.obstacles.filter((obstacle) => obstacle.index <= 3);
  const beam = advanced.obstacles.find((obstacle) => obstacle.index === 4);

  const bare = createPlayer(1554, 3630, 0);
  for (const obstacle of shared) operate(bare, obstacle.object, [1554, 3631, 0]);
  operate(bare, beam.object, [1512, 3637, 2]);
  assert.ok(bare.state.messages.includes("You need a crossbow equipped to do that."));
  assert.deepEqual(bare.getAttribute("agility.progress"), { course: "shayzien-basic", index: 3 }, "still mid-lap");

  const geared = createPlayer(1554, 3630, 0, 99, { worn: grappleGear() });
  for (const obstacle of shared) operate(geared, obstacle.object, [1554, 3631, 0]);
  operate(geared, beam.object, [1512, 3637, 2]);
  assert.deepEqual(geared.getAttribute("agility.progress"), { course: "shayzien-advanced", index: 4 });
});

test("Shayzien's start ladder is claimed from the Ladders plugin and climbed as the course's obstacle", () => {
  const player = createPlayer(1554, 3630, 0);
  const request = { player, object: gameObject(42209, 1554, 3631, 0), objectId: 42209, clickType: 1, handled: false };
  hooks.listeners["ladders:climb"](request);
  assert.equal(request.handled, true);
  for (let ticks = 0; player.getAttribute("agility.obstacle") != null && ticks < 10; ticks++) tick();
  assert.deepEqual(tileOf(player), [1554, 3632, 3]);
  const other = { player, object: gameObject(16683, 3200, 3200, 0), objectId: 16683, clickType: 1, handled: false };
  hooks.listeners["ladders:climb"](other);
  assert.equal(other.handled, false, "other ladders stay the Ladders plugin's");
});

test("skipping an obstacle does not count a lap", () => {
  const course = COURSES.find((entry) => entry.key === "draynor");
  const player = createPlayer(3103, 3279, 3);
  for (const obstacle of course.obstacles.filter((entry) => entry.index !== 3)) {
    operate(player, obstacle.object, [...tileOf(player).slice(0, 1), tileOf(player)[1] + 1, tileOf(player)[2]]);
  }
  assert.equal(player.getAttribute("agility.laps")?.draynor, undefined);
});

test("an obstacle above the player's level is refused without moving them", () => {
  const course = COURSES.find((entry) => entry.key === "ardougne");
  const player = createPlayer(2673, 3297, 0, 50);
  operate(player, course.obstacles[0].object, [2673, 3298, 0]);
  assert.deepEqual(tileOf(player), [2673, 3297, 0]);
  assert.deepEqual(player.state.messages, ["You need an Agility level of at least 90 to attempt this."]);
  assert.equal(player.state.xp, 0);
});

test("Crandor's rocks refuse below 84 Agility in the agility_climb item box, as captured (rev242 tick 3375)", () => {
  const ItemStatementDialogue = PluginManager.getCoreApi().ItemStatementDialogue;
  const text = "You need an Agility level of at least 84 to climb up these rocks.";
  const player = createPlayer(2832, 3247, 0, 1);
  const shown = [];
  player.getDialogueManager = () => ({ startDialogues: (chain) => shown.push(...chain.getDialogues().values()) });
  operate(player, 53234, [2832, 3248, 0]);
  assert.deepEqual(tileOf(player), [2832, 3247, 0], "refused: not moved");
  assert.equal(shown.length, 1);
  assert.ok(shown[0] instanceof ItemStatementDialogue);
  assert.equal(shown[0].getItemId(), 6517);
  assert.equal(shown[0].getText(), text);
  // No generic game message: the item box logs its own mesbox chat line as it opens.
  assert.deepEqual(player.state.messages, []);

  const able = createPlayer(2832, 3247, 0, 84);
  operate(able, 53234, [2832, 3248, 0]);
  for (let i = 0; i < 10; i++) tick();
  assert.deepEqual(tileOf(able), [2832, 3252, 0], "84 Agility climbs to the top");
});

// rsprox captures (docs/agility-shortcuts.md, "Below the level"): each obstacle's own refusal,
// a game message, spam then a game message, or an objectbox with its agility icon.
const CAPTURED_REFUSALS = [
  { name: "Draynor underwall tunnel (1001399)", object: 19036, tile: [3069, 3257, 0], from: [3070, 3257, 0], level: 42, messages: ["You need an agility level of 42 to negotiate this tunnel."] },
  { name: "Grand Exchange underwall tunnel (1001438)", object: 16529, tile: [3138, 3516, 0], from: [3137, 3516, 0], level: 21, messages: ["You need an Agility level of 21 to negotiate this tunnel."] },
  { name: "Edgeville Dungeon pipe (1000186)", object: 16511, tile: [3150, 9906, 0], from: [3149, 9906, 0], level: 51, messages: ["You need 51 Agility to squeeze through the pipe."] },
  { name: "Zanaris advanced jutting wall (1000479)", object: 17002, tile: [2409, 4401, 0], from: [2409, 4402, 0], level: 66, spam: ["You try to squeeze past."], messages: ["You try to squeeze past.", "You need an agility level of 66 to negotiate this tunnel."] },
  { name: "Taverley Dungeon strange floor (1000323)", object: 16510, tile: [2879, 9813, 0], from: [2882, 9813, 0], level: 80, messages: ["You need 80 agility to tackle this obstacle."] },
  { name: "Fremennik Slayer Dungeon strange floor (1000217)", object: 16544, tile: [2774, 10003, 0], from: [2777, 10003, 0], level: 43, messages: ["You need an agility level of 43 to tackle this obstacle."] },
  { name: "Mount Karuulm rocks, climbing up (1000456)", object: 34396, tile: [1324, 3788, 0], from: [1324, 3787, 0], level: 62, messages: ["You need an Agility level of 62 to climb these rocks."] },
  { name: "Mount Karuulm rocks, climbing down", object: 34396, tile: [1324, 3794, 0], from: [1324, 3795, 0], level: 62, messages: ["You need an Agility level of 62 to climb these rocks."] },
  { name: "Shilo Village stepping stone (1000359)", object: 16466, tile: [2863, 2974, 0], from: [2863, 2971, 0], level: 32, itembox: [6514, "The stepping stone looks very small and slippery.<br>You'd better have an Agility level of 32."] },
  { name: "Mokhaiotl pillar (3285)", object: 56608, tile: [1311, 9509, 1], from: [1311, 9506, 1], level: 75, itembox: [6518, "You need an Agility level of 75 to do that."] },
  { name: "Asgarnian Ice Dungeon tunnel (1001401)", object: 53250, tile: [3014, 9549, 0], from: [3012, 9550, 0], level: 82, itembox: [6516, "The tunnel is very dark and dangerous.<br>You'll need an Agility level of 82 to try this."] },
  { name: "Colossal Wyrm advanced ladder (1106)", object: 55191, tile: [1648, 2909, 1], from: [1649, 2910, 1], level: 62, itembox: [6517, "You need an Agility level of 62 to use this course."] },
];

test("shortcuts below their level send the captured refusal, not the generic line, and don't move the player", () => {
  const ItemStatementDialogue = PluginManager.getCoreApi().ItemStatementDialogue;
  for (const entry of CAPTURED_REFUSALS) {
    const player = createPlayer(...entry.from, entry.level - 1);
    const shown = [];
    player.getDialogueManager = () => ({ startDialogues: (chain) => shown.push(...chain.getDialogues().values()) });
    operate(player, entry.object, entry.tile);
    assert.deepEqual(tileOf(player), entry.from, `${entry.name}: not moved`);
    assert.equal(player.state.xp, 0, `${entry.name}: no XP`);
    if (entry.itembox) {
      assert.equal(shown.length, 1, `${entry.name}: one item box`);
      assert.ok(shown[0] instanceof ItemStatementDialogue, `${entry.name}: an item box`);
      assert.deepEqual([shown[0].getItemId(), shown[0].getText()], entry.itembox, entry.name);
      assert.deepEqual(player.state.messages, [], `${entry.name}: no game message`);
    } else {
      assert.equal(shown.length, 0, `${entry.name}: no message box`);
      assert.deepEqual(player.state.messages, entry.messages, entry.name);
      assert.deepEqual(player.state.spam, entry.spam ?? [], `${entry.name}: spam`);
    }
  }
});

test("the Zanaris jutting wall's \"You try to squeeze past.\" is a spam line, as captured", () => {
  const player = createPlayer(2409, 4402, 0, 66);
  operate(player, 17002, [2409, 4401, 0]);
  assert.deepEqual(player.state.spam, ["You try to squeeze past."]);
});

// rsprox_transcripts/227/910361.txt: a player below 73 Agility at 2844,3693 clicking the rocks up.
test("the Troll Stronghold rocks refuse below 73 Agility with their own line, as captured", () => {
  const line = "You need an Agility level of 73 to climb these rocks.";
  const low = createPlayer(2844, 3693, 0, 72);
  operate(low, 16464, [2843, 3693, 0]);
  assert.deepEqual(tileOf(low), [2844, 3693, 0], "refused: not moved");
  assert.deepEqual(low.state.messages, [line]);
  assert.equal(low.state.xp, 0);

  const down = createPlayer(2837, 3693, 0, 72);
  operate(down, 16464, [2838, 3693, 0]);
  assert.deepEqual(down.state.messages, [line], "the top rocks reuse the line");

  const able = createPlayer(2844, 3693, 0, 73);
  operate(able, 16464, [2843, 3693, 0]);
  assert.ok(!able.state.messages.includes(line));
});

test("Varrock's fallable obstacles stop failing at 46, the Wiki's no-fail level", () => {
  const obstacles = [
    { index: 2, object: ObjectIds.CLOTHES_LINE, start: [3214, 3414, 3], tile: [3213, 3414, 3], xp: 23 },
    { index: 4, object: ObjectIds.WALL_14, start: [3194, 3416, 1], tile: [3191, 3415, 1], xp: 28 },
  ];
  const random = Math.random;
  Math.random = () => 0.999;
  try {
    for (const { index, object, start, tile, xp } of obstacles) {
      const failing = createPlayer(...start, 45);
      operate(failing, object, tile);
      assert.equal(failing.state.xp, 0, `obstacle ${index} still fails at 45`);
      assert.equal(failing.state.hits, 1, `obstacle ${index} takes fall damage at 45`);

      const boundary = createPlayer(...start, 46);
      operate(boundary, object, tile);
      assert.equal(boundary.state.xp, xp, `obstacle ${index} succeeds at 46`);
      assert.equal(boundary.state.hits, 0, `obstacle ${index} takes no fall damage at 46`);

      const high = createPlayer(...start, 99);
      operate(high, object, tile);
      assert.equal(high.state.xp, xp, `obstacle ${index} succeeds at 99`);
      assert.equal(high.state.hits, 0, `obstacle ${index} takes no fall damage at 99`);

      const below = createPlayer(...start, 29);
      operate(below, object, tile);
      assert.deepEqual(below.state.messages, ["You need an Agility level of at least 30 to attempt this."], `obstacle ${index} refuses below 30`);
      assert.equal(below.state.xp, 0);
      assert.equal(below.getAttribute("agility.obstacle") ?? null, null);
    }
  } finally {
    Math.random = random;
  }
});

test("rooftop failures fitted to the main-game captures stop at the Wiki's no-fail levels: Seers' 79, Falador's hand holds 66", () => {
  const obstacles = [
    { key: "seers", index: 2, start: [2721, 3494, 3], tile: [2720, 3492, 3], never: 79, xp: 20 },
    { key: "seers", index: 3, start: [2710, 3490, 2], tile: [2710, 3489, 2], never: 79, xp: 20 },
    { key: "falador", index: 3, start: [3050, 3349, 3], tile: [3050, 3350, 3], never: 66, xp: 60.3 },
  ];
  const random = Math.random;
  Math.random = () => 0.999;
  try {
    for (const { key, index, start, tile, never, xp } of obstacles) {
      const { object } = course(key).obstacles.find((entry) => entry.index === index);
      const failing = createPlayer(...start, never - 1);
      operate(failing, object, tile);
      assert.equal(failing.state.xp, 0, `${key} ${index} still fails at ${never - 1}`);
      assert.equal(failing.state.hits, 1, `${key} ${index}: one fall`);
      const boundary = createPlayer(...start, never);
      operate(boundary, object, tile);
      assert.equal(boundary.state.xp, xp, `${key} ${index} never fails from ${never}`);
    }
  } finally {
    Math.random = random;
  }
});

test("rooftop falls land, hurt and end as captured; the damage follows current Hitpoints (rsprox 20261109T090342, 20261027T185126, 20261024T001512)", () => {
  // At 99 Hitpoints: floor(HP x percent) + plus, the formulas the captured falls fit, held to the
  // Wiki's maximum where it gives one (Varrock: 8 for the clothes line, 5 for the wall).
  const falls = [
    { key: "seers", index: 2, start: [2721, 3494, 3], tile: [2720, 3492, 3], landing: [2715, 3494, 0], tick: 5, damage: 9 },
    { key: "seers", index: 3, start: [2710, 3490, 2], tile: [2710, 3489, 2], landing: [2710, 3484, 0], tick: 7, damage: 7 },
    { key: "falador", index: 3, start: [3050, 3349, 3], tile: [3050, 3350, 3], landing: [3050, 3351, 0], tick: 2, damage: 8 },
    { key: "varrock", index: 2, start: [3214, 3414, 3], tile: [3213, 3414, 3], landing: [3212, 3414, 0], tick: 3, damage: 8 },
    { key: "varrock", index: 4, start: [3194, 3416, 1], tile: [3191, 3415, 1], landing: [3190, 3410, 0], tick: 10, damage: 5 },
  ];
  const random = Math.random;
  Math.random = () => 0.999;
  try {
    for (const { key, index, start, tile, landing, tick: at, damage } of falls) {
      const { object, level } = course(key).obstacles.find((entry) => entry.index === index);
      const player = createPlayer(...start, level);
      const ticks = timeline(player, object, tile);
      assert.deepEqual(tileOf(player), landing, `${key} ${index}: landing`);
      assert.equal(ticks.length - 1, at, `${key} ${index}: on the ground and free ${at} ticks after the op`);
      assert.ok(ticks[at].moved, `${key} ${index}: the fall is the last tick's`);
      assert.deepEqual(player.state.damage, [damage], `${key} ${index}: damage`);
      assert.ok(player.state.sounds.includes(2455), `${key} ${index}: the thud`);
      assert.ok(player.state.sounds.some((sound) => sound >= 518 && sound <= 521), `${key} ${index}: a hurt sound`);
      assert.equal(player.state.xp, 0);
    }
  } finally {
    Math.random = random;
  }
});

test("Seers' Village Rooftop plays as captured, tick by tick from the op (rsprox 20261109T090342 and 15 others)", () => {
  const seers = course("seers");
  // [index, start, loc tile, the ticks after the op of: its first animation, the XP; its end tile]
  const expected = [
    [1, [2729, 3489, 0], [2729, 3489, 0], Anim.CLIMB_WALL, 1, 5, [2729, 3491, 3]],
    [2, [2721, 3494, 3], [2720, 3492, 3], Anim.LEAP, 2, 6, [2713, 3494, 2]],
    [3, [2710, 3490, 2], [2710, 3489, 2], null, null, 9, [2710, 3480, 2]],
    [4, [2712, 3477, 2], [2710, 3476, 2], Anim.JUMP_SHORT, 1, 4, [2712, 3472, 3]],
    [5, [2702, 3470, 3], [2700, 3469, 3], Anim.LEAP, 2, 4, [2702, 3465, 2]],
    [6, [2702, 3464, 2], [2703, 3461, 2], Anim.LEAP, 2, 4, [2704, 3464, 0]],
  ];
  const player = createPlayer(2729, 3489, 0, 99);
  for (const [index, start, tile, anim, animTick, xpTick, end] of expected) {
    const obstacle = seers.obstacles.find((entry) => entry.index === index);
    player.setLocation(new Location(...start));
    const ticks = timeline(player, obstacle.object, tile);
    if (anim != null) assert.equal(ticks.findIndex((entry) => entry.animations.includes(anim)), animTick, `obstacle ${index}: first animation`);
    assert.equal(ticks.findIndex((entry) => entry.xp > 0), xpTick, `obstacle ${index}: XP tick`);
    assert.equal(ticks.length - 1, xpTick, `obstacle ${index}: free with the XP`);
    assert.deepEqual(tileOf(player), end, `obstacle ${index}: end tile`);
  }
  assert.equal(player.getAttribute("agility.laps")?.seers, 1);
  assert.deepEqual(player.state.spam.slice(0, 2), ["You climb up the wall...", "...jump, and grab hold of the sign!"]);
  assert.equal(player.state.ran, 1, "the tightrope's two-tile step is sent as a run step");
});

test("Seers' tightrope: a tile, two tiles the next tick, then a tile a tick, creaking on the second and sixth (rsprox 20261110T020354)", () => {
  const rope = course("seers").obstacles.find((entry) => entry.index === 3);
  const player = createPlayer(2710, 3490, 2);
  const tiles = [];
  const setLocation = player.setLocation;
  player.setLocation = (location) => {
    tiles.push([location.getX(), location.getY()]);
    return setLocation(location);
  };
  const ticks = timeline(player, rope.object, [2710, 3489, 2]);
  assert.deepEqual(tiles.map(([, y]) => y), [3490, 3489, 3488, 3487, 3486, 3485, 3484, 3483, 3482, 3481, 3480]);
  assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(2495)), [2, 6]);
  assert.deepEqual(ticksWith(ticks, (entry) => entry.xp > 0), [9]);
});

test("the last obstacle of the Draynor, Varrock and Falador laps ends a tick after the lap, as captured; Seers' with it", () => {
  const lastObstacles = [
    ["draynor", 7, [3101, 3261, 3], [3102, 3261, 3], true],
    ["varrock", 9, [3236, 3415, 3], [3236, 3416, 3], true],
    ["falador", 13, [3024, 3334, 3], [3025, 3332, 3], true],
    ["seers", 6, [2702, 3464, 2], [2703, 3461, 2], false],
  ];
  for (const [key, index, start, tile, extraTick] of lastObstacles) {
    const obstacle = course(key).obstacles.find((entry) => entry.index === index);
    const player = createPlayer(...start);
    player.setAttribute("agility.progress", { course: key, index: index - 1 });
    const ticks = timeline(player, obstacle.object, tile);
    const lap = ticks.findIndex((entry) => entry.messages.some((message) => message.includes("lap count is")));
    assert.ok(lap > 0, `${key}: the lap`);
    assert.equal(ticks.length - 1, lap + (extraTick ? 1 : 0), `${key}: free ${extraTick ? "a tick after" : "with"} the lap`);
  }
});

test("Seers' marks of grace spawn on the five captured tiles (91 marks, rsprox 20261109T090342 and 20261110T020354)", () => {
  assert.deepEqual(course("seers").marks.tiles, [[2727, 3493, 3], [2706, 3493, 2], [2709, 3493, 2], [2712, 3481, 2], [2698, 3465, 2]]);
});

test("Falador's obstacles pay the captured helper_agility_add_xp amounts, adding up to the Wiki's 586", () => {
  const xp = course("falador").obstacles.filter((entry) => entry.object !== ObjectIds.LEDGE_14).map((entry) => entry.xp);
  assert.deepEqual(xp, [10.7, 22.7, 60.3, 26.8, 26.8, 60.3, 53.6, 30, 13.4, 13.4, 13.4, 13.4, 241.2]);
  assert.equal(course("falador").lapBonus, 0);
});

test("Al Kharid's zip line cannot fail after the 2024 fail-point removal", () => {
  const zipline = COURSES.find((entry) => entry.key === "alkharid").obstacles.find((entry) => entry.index === 4);
  const random = Math.random;
  Math.random = () => 0.999;
  try {
    const player = createPlayer(3301, 3163, 3, 20);
    operate(player, zipline.object, [3301, 3163, 3]);
    assert.deepEqual(tileOf(player), [3315, 3163, 1]);
    assert.equal(player.state.xp, 48);
    assert.equal(player.state.hits, 0);
  } finally {
    Math.random = random;
  }
});

test("a low-level Prifddinas runner can fall from a tightrope and take damage", () => {
  const rope = COURSES.find((entry) => entry.key === "prifddinas").obstacles.find((entry) => entry.index === 2);
  const random = Math.random;
  Math.random = () => 0.99;
  try {
    const player = createPlayer(3257, 6105, 2, 75);
    operate(player, rope.object, [3258, 6105, 2]);
    assert.deepEqual(tileOf(player), [3263, 6106, 0]);
    assert.equal(player.state.hits, 1);
    assert.equal(player.state.xp, 0);
  } finally {
    Math.random = random;
  }
});

test("logging out mid-obstacle lands the player on the far side", () => {
  const rope = COURSES.find((entry) => entry.key === "draynor").obstacles.find((entry) => entry.index === 2);
  const player = createPlayer(3099, 3277, 3);
  const object = gameObject(rope.object, 3098, 3277, 3);
  hooks.click.get(rope.object)({ player, object, objectId: rope.object, clickType: 1, location: { x: 3098, y: 3277, z: 3 }, handled: false });
  tick();
  hooks.logout.forEach((handler) => handler({ player }));
  // The rope's last tile, a step down off it (rsprox 1723).
  assert.deepEqual(tileOf(player), [3090, 3276, 3]);
  assert.equal(player.getAttribute("agility.obstacle"), null);
  assert.equal(player.state.xp, 8);
});

test("moves land after exactly their ticks (Rocks, Ralos' Rise: three 2-tick moves, as captured)", () => {
  const player = createPlayer(1455, 3128, 0);
  hooks.click.get(ObjectIds.ROCKS_151)({ player, object: gameObject(ObjectIds.ROCKS_151, 1456, 3128, 0), objectId: ObjectIds.ROCKS_151, clickType: 1, location: { x: 1456, y: 3128, z: 0 }, handled: false });
  let ticks = 0;
  while (tileOf(player)[0] !== 1465 && ticks < 60) {
    tick();
    ticks++;
  }
  assert.equal(ticks, 6);
  for (let more = 0; player.getAttribute("agility.obstacle") != null && more < 5; more++) tick();
});

test("the Mokhaiotl pillars swap sides: each jump sets varbit 16716 so the far pillar shows (as captured)", () => {
  const player = createPlayer(1311, 9506, 1);
  operate(player, 56608, [1311, 9509, 1]);
  assert.deepEqual(tileOf(player), [1311, 9509, 1]);
  assert.equal(player.state.varbits.get(16716), 1);
  operate(player, 56609, [1311, 9506, 1]);
  assert.deepEqual(tileOf(player), [1311, 9506, 1]);
  assert.equal(player.state.varbits.get(16716), 0);
});

test("the Chasm of Fire gaps land where the captures do: one long jump, then two hops", () => {
  // rsprox captures 817, 819: 1440,10098 -> 1446; 1448 -> 1453 -> 1456 a tick apart.
  const player = createPlayer(1440, 10098, 1);
  operate(player, 56372, [1443, 10097, 1]);
  assert.deepEqual(tileOf(player), [1446, 10097, 1]);
  operate(player, 56372, [1450, 10097, 1]);
  assert.deepEqual(tileOf(player), [1456, 10097, 1]);
  operate(player, 56372, [1450, 10097, 1]);
  assert.deepEqual(tileOf(player), [1448, 10097, 1], "the way back mirrors it");
  operate(player, 56372, [1443, 10097, 1]);
  assert.deepEqual(tileOf(player), [1440, 10098, 1]);
});

test("the Chasm of Fire platform edge drops a floor, as captured (73 Agility, 3.2 XP)", () => {
  // rsprox captures 817, 819: from 1438,10097 a south-facing move onto the edge (cycles 22-35,
  // 827 delay 4, sounds 2454 and 2461), a tick later the spam line and the floor below.
  const player = createPlayer(1440, 10096, 2);
  const animations = [];
  const original = player.performAnimation;
  player.performAnimation = (animation) => { animations.push([animation.getId(), animation.getDelay?.() ?? 0]); original(animation); };
  const object = gameObject(56371, 1438, 10098, 2);
  const route = { player, object, definition: object.getDefinition(), objectId: 56371, clickType: 1, destination: null };
  hooks.route.forEach((handler) => handler(route));
  assert.deepEqual([route.destination.x, route.destination.y, route.destination.z], [1438, 10097, 2]);
  player.setLocation(new Location(1438, 10097, 2));
  hooks.click.get(56371)({ player, object, objectId: 56371, clickType: 1, location: { x: 1438, y: 10098, z: 2 }, handled: false });
  const move = player.getForceMovement();
  assert.ok(move, "the exact move starts on the arrival tick");
  assert.deepEqual([move.getEnd().getX(), move.getEnd().getY()], [0, 1]);
  assert.deepEqual([move.getSpeed(), move.getReverseSpeed(), move.getDirection()], [22, 35, 2], "cycles 22-35, facing south (angle 0)");
  assert.deepEqual(player.state.sounds, [2454, 2461]);
  assert.deepEqual(animations[0], [827, 4]);
  assert.deepEqual(player.state.spam, []);
  tick();
  assert.deepEqual(tileOf(player), [1438, 10098, 1], "a tick later, the floor below");
  for (let ticks = 0; player.getAttribute("agility.obstacle") != null && ticks < 10; ticks++) tick();
  assert.deepEqual(player.state.spam, ["You slide off the lip of the platform, landing on the one below."]);
  assert.deepEqual(tileOf(player), [1438, 10098, 1]);
  assert.equal(player.state.xp, 3.2);
  assert.deepEqual(animations.map(([id]) => id), [827], "no sequence reset at landing (none in the captures)");

  const novice = createPlayer(1438, 10097, 2, 72);
  hooks.click.get(56371)({ player: novice, object, objectId: 56371, clickType: 1, location: { x: 1438, y: 10098, z: 2 }, handled: false });
  tick();
  assert.deepEqual(tileOf(novice), [1438, 10097, 2]);
  assert.equal(novice.state.xp, 0);
  assert.match(novice.state.messages[0], /Agility level of at least 73/);
});

test("the Fossil Island zip line slides north off the House on the Hill, as captured (74 Agility, no XP)", () => {
  // rsprox captures 3156, 3157: 2586 on arrival, a tick later 1602 with sounds 1933/1934 and a
  // move north each tick (the last in 15 cycles with sound 2462), then 2588 on 3765,3898,0.
  const player = createPlayer(3765, 3880, 1, 74);
  const ticks = timeline(player, 57667, [3765, 3883, 1]);
  const ids = (entry) => entry.animations.map((animation) => animation.id ?? animation);
  const soundIds = (entry) => entry.sounds.map((sound) => sound.id ?? sound);
  assert.deepEqual(ids(ticks[0]), [2586], "the leap on arrival");
  assert.equal(ticks[0].moved, false);
  assert.deepEqual(ids(ticks[1]), [1602], "on the line a tick later");
  assert.deepEqual(soundIds(ticks[1]), [1933, 1934]);
  const legs = [];
  for (let index = 2; index <= 7; index++) legs.push(ticks[index].moved);
  assert.deepEqual(legs, [true, true, true, true, true, true], "a leg a tick");
  assert.deepEqual(soundIds(ticks[6]), [2462], "the last leg's sound");
  assert.deepEqual(ids(ticks[7]), [2588], "the landing");
  assert.deepEqual(tileOf(player), [3765, 3898, 0]);
  assert.equal(ticks.length, 8, "nothing after the landing tick");
  assert.equal(ticks.reduce((sum, entry) => sum + entry.xp, 0), 0);
  assert.ok(!ticks.flatMap(ids).includes(-1), "the landing animation plays out");

  const novice = createPlayer(3765, 3883, 1, 73);
  hooks.click.get(57667)({ player: novice, object: gameObject(57667, 3765, 3883, 1), objectId: 57667, clickType: 1, location: { x: 3765, y: 3883, z: 1 }, handled: false });
  tick();
  assert.deepEqual(tileOf(novice), [3765, 3883, 1]);
  assert.match(novice.state.messages[0], /Agility level of at least 74/);
});

test("the Prifddinas course's second half is played south-west of the city, as captured", () => {
  // rsprox capture 1149: the first dark hole drops to 2269,3389, the last climbs back to the city.
  const course = COURSES.find((entry) => entry.key === "prifddinas");
  const darkHole = course.obstacles.find((entry) => entry.index === 5);
  const player = createPlayer(3269, 6117, 0);
  operate(player, darkHole.object, [3269, 6118, 0]);
  assert.deepEqual(tileOf(player), [2269, 3389, 0]);
  const ladder = course.obstacles.find((entry) => entry.index === 6);
  operate(player, ladder.object, [2270, 3393, 0]);
  assert.deepEqual(tileOf(player), [2269, 3393, 2]);
  const lastRope = course.obstacles.find((entry) => entry.index === 11);
  const roper = createPlayer(2253, 3418, 2);
  operate(roper, lastRope.object, [2253, 3418, 2]);
  assert.deepEqual(tileOf(roper), [2260, 3425, 0]);
});

test("teleports are refused while crossing an obstacle", () => {
  const rope = COURSES.find((entry) => entry.key === "draynor").obstacles.find((entry) => entry.index === 2);
  const player = createPlayer(3099, 3277, 3);
  operate(player, rope.object, [3098, 3277, 3]);
  const idle = { player, allow: null };
  hooks.teleport.forEach((handler) => handler(idle));
  assert.equal(idle.allow, null);

  hooks.click.get(rope.object)({ player, object: gameObject(rope.object, 3098, 3277, 3), objectId: rope.object, clickType: 1, location: { x: 3098, y: 3277, z: 3 }, handled: false });
  const busy = { player, allow: null };
  hooks.teleport.forEach((handler) => handler(busy));
  assert.equal(busy.allow, false);
  hooks.logout.forEach((handler) => handler({ player }));
});

test("a climb faces the loc: across a wall decoration's edge, or the loc's tile", () => {
  const { faceLoc } = require("../plugins/skills/agility/Steps.Agility");
  // Ardougne's wooden beams: a wall decoration (shape 5) on the start tile's north edge (rotation 1).
  const beams = { x: 2673, y: 3298, z: 0, face: 1, type: 5, id: ObjectIds.WOODEN_BEAMS };
  assert.deepEqual(faceLoc(beams), { face: [2673, 3299] });
  assert.deepEqual(faceLoc({ ...beams, face: 0 }), { face: [2672, 3298] }, "rotation 0: west");
  assert.deepEqual(faceLoc({ ...beams, face: 3 }), { face: [2673, 3297] }, "rotation 3: south");
  assert.deepEqual(faceLoc({ ...beams, type: 10 }), { face: [2673, 3298] }, "a centrepiece: its own tile");

  const ardougne = COURSES.find((course) => course.key === "ardougne");
  const first = ardougne.obstacles.find((obstacle) => obstacle.index === 1);
  const steps = first.steps({ player: null, obj: beams, pos: { x: 2673, y: 3298, z: 0 } });
  assert.deepEqual(steps[0], { face: [2673, 3299] }, "the player faces the beams (north) to climb");
});

test("Varrock's rough wall is climbed facing it (west, across its edge)", () => {
  // A wall decoration (shape 5) on the west edge of the start tile (rotation 0).
  const wall = { x: 3221, y: 3414, z: 0, face: 0, type: 5, id: ObjectIds.ROUGH_WALL_3 };
  const varrock = COURSES.find((course) => course.key === "varrock");
  const first = varrock.obstacles.find((obstacle) => obstacle.index === 1);
  const steps = first.steps({ player: null, obj: wall, pos: { x: 3221, y: 3414, z: 0 } });
  assert.deepEqual(steps[0], { face: [3220, 3414] });
});

test("Falador's rough wall is climbed facing it (north, across its edge)", () => {
  // A wall decoration (shape 5) on the north edge of the start tile (rotation 1).
  const wall = { x: 3036, y: 3341, z: 0, face: 1, type: 5, id: ObjectIds.ROUGH_WALL_4 };
  const falador = COURSES.find((course) => course.key === "falador");
  const first = falador.obstacles.find((obstacle) => obstacle.index === 1);
  const steps = first.steps({ player: null, obj: wall, pos: { x: 3036, y: 3341, z: 0 } });
  assert.deepEqual(steps.find((step) => step.face), { face: [3036, 3342] });
});

test("Falador's hand holds play as captured: the jump, the corner, three holds two ticks apart and the drop (rsprox 20261027T185126)", () => {
  const falador = COURSES.find((course) => course.key === "falador");
  const holds = falador.obstacles.find((obstacle) => obstacle.index === 3);
  assert.equal(holds.object, ObjectIds.HAND_HOLDS_4);

  const player = createPlayer(3050, 3349, 3);
  const landings = [];
  const moveTo = player.moveTo;
  player.moveTo = (location) => {
    landings.push([location.getX(), location.getY(), location.getZ()]);
    return moveTo(location);
  };
  hooks.events.length = 0;
  const random = Math.random;
  Math.random = () => 0;
  let ticks;
  try {
    ticks = timeline(player, holds.object, [3050, 3350, 3]);
  } finally {
    Math.random = random;
  }

  assert.deepEqual(landings, [
    [3050, 3351, 3], [3050, 3351, 2], [3051, 3352, 2], [3051, 3353, 2], [3051, 3354, 2], [3051, 3355, 2],
    [3050, 3357, 2], [3050, 3357, 3],
  ]);
  // As captured, from the op: the jump (2583) a tick on, hanging (1118) a tick later, a hold at each
  // of ticks 4, 6 and 8, the drop (1120) at 10 and the roof with the XP at 12.
  assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(Anim.JUMP_SHORT)), [1]);
  assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(Anim.HANG)), [2, 4, 6, 8]);
  assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(Anim.HANG_DROP)), [10]);
  assert.deepEqual(ticksWith(ticks, (entry) => entry.xp > 0), [12]);
  assert.equal(player.state.xp, 60.3, "the captured 603 tenths");
  assert.deepEqual(tileOf(player), [3050, 3357, 3]);
  assert.equal(hooks.events.filter((event) => event.name === "agility:obstacle" && event.payload.objectId === holds.object).length, 1);
  assert.equal(player.getAttribute("agility.obstacle") ?? null, null);
});

test("Falador's diagonal tightrope walks the captured tiles, with the XP on the last (rsprox 20261027T185126)", () => {
  const falador = COURSES.find((course) => course.key === "falador");
  const rope = falador.obstacles.find((obstacle) => obstacle.index === 6);
  const player = createPlayer(3035, 3361, 3);
  const tiles = [];
  const setLocation = player.setLocation;
  player.setLocation = (location) => {
    tiles.push([location.getX(), location.getY(), location.getZ()]);
    return setLocation(location);
  };
  const ticks = timeline(player, rope.object, [3034, 3361, 3]);
  assert.deepEqual(tiles.slice(1), [
    [3034, 3361, 3], [3033, 3361, 3], [3032, 3360, 3], [3031, 3359, 3], [3030, 3358, 3], [3029, 3357, 3],
    [3028, 3356, 3], [3028, 3355, 3], [3028, 3354, 3],
  ], "after the route to 3035,3361: one tile a tick");
  assert.deepEqual(ticksWith(ticks, (entry) => entry.moved).slice(0, 1), [1], "onto the rope a tick after the op");
  assert.deepEqual(ticksWith(ticks, (entry) => entry.xp > 0), [9], "the XP with the last tile, 3028,3354");
  assert.equal(player.state.xp, 60.3);
});

const MARK_OF_GRACE = 11849;
const MARK_COOLDOWN_ATTRIBUTE = "agility:mark-cooldown-minute";

/**
 * A lap of `key` with every obstacle roll passing, then `rolls` (Math.random values, 0 once they
 * run out) for the lap's end, at `minute` on the clock with the `diaries` tiers done. Returns the
 * marks spawned and how many were on the floor before the last obstacle.
 */
function lapWithMarkRolls(key, player, rolls, { minute = 1000, diaries = [] } = {}) {
  const course = COURSES.find((entry) => entry.key === key);
  const { random } = Math;
  const { now } = Date;
  const queue = [...rolls];
  let beforeLast = null;
  groundItems.length = 0;
  hooks.answers["diary:is-complete"] = (request) => { request.complete = diaries.includes(`${request.diary}:${request.tier}`); };
  Math.random = () => 0;
  Date.now = () => minute * 60_000 + 30_000;
  try {
    runLap(course, player, {
      beforeLast: () => {
        beforeLast = groundItems.length;
        Math.random = () => queue.shift() ?? 0;
      },
    });
  } finally {
    Math.random = random;
    Date.now = now;
    delete hooks.answers["diary:is-complete"];
  }
  return { marks: groundItems.filter((entry) => entry.item.getId() === MARK_OF_GRACE), beforeLast };
}

function markCount(key, level, rolls, options = {}) {
  const course = COURSES.find((entry) => entry.key === key);
  return lapWithMarkRolls(key, createPlayer(3200, 3200, 0, level ?? course.marks.level, options), rolls, options).marks.length;
}

test("a mark of grace is rolled when a lap is completed, and lasts 10 minutes for its player only (Wiki: Mark of Grace)", () => {
  const draynor = COURSES.find((course) => course.key === "draynor");
  const { marks, beforeLast } = lapWithMarkRolls("draynor", createPlayer(3103, 3279, 0, 10), [0]);
  assert.equal(beforeLast, 0, "nothing spawns while the lap is under way");
  assert.equal(marks.length, 1);
  assert.deepEqual(marks[0].options, { goesGlobal: false, despawnDelay: 1000 });
  const { x, y, z } = { x: marks[0].position.getX(), y: marks[0].position.getY(), z: marks[0].position.getZ() };
  assert.ok(draynor.marks.tiles.some((tile) => tile[0] === x && tile[1] === y && tile[2] === z), "on one of the course's mark tiles");
});

test("a lap of the Gnome Stronghold or Barbarian Outpost course can leave a mark on its one tile (Wiki: since 8 May 2024)", () => {
  for (const [key, level, at] of [["gnome", 1, [2486, 3421, 2]], ["barbarian", 35, [2532, 3547, 1]]]) {
    const { marks, beforeLast } = lapWithMarkRolls(key, createPlayer(3200, 3200, 0, level), [0]);
    assert.equal(beforeLast, 0, key);
    assert.deepEqual(marks.map(({ position }) => [position.getX(), position.getY(), position.getZ()]), [at], key);
    assert.deepEqual([0.24, 0.26].map((roll) => markCount(key, level + 19, [roll])), [1, 0], `${key}: one in four`);
    assert.deepEqual([0.04, 0.06].map((roll) => markCount(key, level + 20, [roll])), [1, 0], `${key}: a fifth of it 20 levels over`);
  }
});

test("every course's loot tracker source is the cache's entry for it (enum 4976)", () => {
  const sources = CacheDefinitions.getEnumValues(4976);
  // The enum's names for courses this server names otherwise.
  const words = { "ape-atoll": "Ape Atoll", "wyrm-basic": "Colossal Wyrm", "wyrm-advanced": "Colossal Wyrm", gnome: "Gnome Stronghold",
    "shayzien-basic": "Shayzien Basic", "shayzien-advanced": "Shayzien Advanced", wilderness: "Wilderness Agility", werewolf: "Werewolf" };
  for (const course of COURSES) {
    if (course.lootSource == null) continue;
    const name = String(sources.get(course.lootSource));
    const word = words[course.key] ?? course.name.replace(/ (Rooftop|Agility Course)$/, "").replace(/ Village$/, "");
    assert.ok(name.includes(word), `${course.key}: source ${course.lootSource} is "${name}"`);
  }
  assert.equal(COURSES.find((course) => course.key === "barbarian").lootSource, undefined, "the enum has no Barbarian Outpost course");
  assert.equal(COURSES.filter((course) => course.lootSource != null).length, COURSES.length - 1, "every other course has one");
});

test("a lap goes in the loot tracker after the helper's lap end, with the mark it spawned (rsprox 20261109T090342: 7197, then 7198)", () => {
  hooks.events.length = 0;
  // Where the scripts stood when the entry was asked for, to compare with the helper's lap end (5174).
  let scriptsBefore = null;
  hooks.answers["loot-tracker:add"] = ({ player }) => { scriptsBefore = player.state.scripts.length; };
  try {
    lapWithMarkRolls("seers", createPlayer(2729, 3489, 0, 60), [0]);
  } finally {
    delete hooks.answers["loot-tracker:add"];
  }
  const entries = hooks.events.filter((event) => event.name === "loot-tracker:add").map((event) => event.payload);
  assert.equal(entries.length, 1);
  assert.equal(entries[0].source, 27);
  assert.equal(entries[0].category, 5);
  assert.deepEqual(entries[0].items, [[MARK_OF_GRACE, 1]]);
  const [{ player }] = entries;
  const endLap = player.state.scripts.findIndex(([id]) => id === 5174);
  assert.ok(endLap >= 0 && endLap < scriptsBefore, "the helper's lap end was sent before the entry");

  hooks.events.length = 0;
  lapWithMarkRolls("seers", createPlayer(2729, 3489, 0, 60), [0.99, 0.99]);
  const missed = hooks.events.filter((event) => event.name === "loot-tracker:add").map((event) => event.payload);
  assert.deepEqual(missed.map((entry) => entry.items), [[]], "a lap with no mark is still added");
});

test("after a mark, laps can't roll another until the third clock minute on; the cooldown is saved (Wiki: Mark of Grace)", () => {
  assert.equal(hooks.persisted[MARK_COOLDOWN_ATTRIBUTE], 0, "saved, starting at 0");
  const player = createPlayer(3103, 3279, 0, 10);
  assert.equal(lapWithMarkRolls("draynor", player, [0], { minute: 1000 }).marks.length, 1);
  assert.equal(player.getAttribute(MARK_COOLDOWN_ATTRIBUTE), 1003);
  assert.equal(lapWithMarkRolls("draynor", player, [0], { minute: 1002 }).marks.length, 0, "still cooling down");
  assert.equal(player.getAttribute(MARK_COOLDOWN_ATTRIBUTE), 1003, "a lap in the cooldown doesn't restart it");
  assert.equal(lapWithMarkRolls("draynor", player, [0], { minute: 1003 }).marks.length, 1);
});

test("a lap's mark chance is 2/6, 2/5 at Rellekka and 2/3 at Canifis and Ardougne (Wiki: Mark of Grace)", () => {
  assert.equal(markCount("draynor", 10, [0.333]), 1);
  assert.equal(markCount("draynor", 10, [0.334]), 0);
  assert.equal(markCount("falador", null, [0.333]), 1);
  assert.equal(markCount("rellekka", null, [0.399]), 1);
  assert.equal(markCount("rellekka", null, [0.401]), 0);
  assert.equal(markCount("canifis", null, [0.666]), 1);
  assert.equal(markCount("canifis", null, [0.667]), 0);
  assert.equal(markCount("ardougne", null, [0.666]), 1);
  assert.equal(markCount("ardougne", null, [0.667]), 0);
});

test("20+ unboosted levels over a course cut its mark chance to a fifth, except at Canifis (Wiki: Mark of Grace)", () => {
  assert.equal(markCount("draynor", 21, [0.066]), 1);
  assert.equal(markCount("draynor", 21, [0.067]), 0);
  assert.equal(markCount("draynor", 20, [0.333], { boostedTo: 30 }), 1, "a boost doesn't count");
  assert.equal(markCount("seers", 80, [0.066]), 1);
  assert.equal(markCount("seers", 80, [0.067]), 0);
  assert.equal(markCount("canifis", 99, [0.666]), 1);
});

test("diaries reroll missed marks at Seers' and Ardougne and shorten cooldowns at Ardougne, Pollnivneach and Rellekka (Wiki: Mark of Grace)", () => {
  assert.equal(markCount("seers", null, [0.5, 0.04]), 0, "no reroll without the Kandarin diary");
  assert.equal(markCount("seers", null, [0.5, 0.04], { diaries: ["kandarin:easy"] }), 1);
  assert.equal(markCount("seers", null, [0.5, 0.06], { diaries: ["kandarin:easy"] }), 0);
  assert.equal(markCount("seers", null, [0.5, 0.09], { diaries: ["kandarin:easy", "kandarin:medium"] }), 1);
  assert.equal(markCount("seers", null, [0.5, 0.14], { diaries: ["kandarin:easy", "kandarin:medium", "kandarin:hard"] }), 1);
  assert.equal(markCount("seers", null, [0.5, 0.16], { diaries: ["kandarin:easy", "kandarin:medium", "kandarin:hard"] }), 0);
  assert.equal(markCount("ardougne", null, [0.9, 0.24], { diaries: ["ardougne:elite"] }), 1);
  assert.equal(markCount("ardougne", null, [0.9, 0.26], { diaries: ["ardougne:elite"] }), 0);

  const cooldown = (key, rolls, diaries) => {
    const course = COURSES.find((entry) => entry.key === key);
    const player = createPlayer(3200, 3200, 0, course.marks.level);
    assert.equal(lapWithMarkRolls(key, player, rolls, { diaries }).marks.length, 1);
    return player.getAttribute(MARK_COOLDOWN_ATTRIBUTE) - 1000;
  };
  assert.equal(cooldown("ardougne", [0, 0.49], ["ardougne:elite"]), 2);
  assert.equal(cooldown("ardougne", [0, 0.51], ["ardougne:elite"]), 3);
  assert.equal(cooldown("ardougne", [0, 0], []), 3);
  assert.equal(cooldown("pollnivneach", [0, 0.33], ["desert:hard"]), 2);
  assert.equal(cooldown("pollnivneach", [0, 0.34], ["desert:hard"]), 3);
  assert.equal(cooldown("rellekka", [0, 0.33], ["fremennik:hard"]), 2);
  assert.equal(cooldown("rellekka", [0, 0], ["fremennik:medium"]), 3);
  assert.equal(cooldown("seers", [0, 0], ["kandarin:hard"]), 3, "Kandarin rerolls only");
});

test("agility:mark-chance may set a lap's mark chance; unanswered, the course's own stands", () => {
  assert.equal(markCount("draynor", 10, [0.5]), 0);
  hooks.answers["agility:mark-chance"] = (request) => {
    assert.equal(request.course, "draynor");
    assert.ok(Math.abs(request.chance - 2 / 6) < 1e-9, "asked with the course's chance");
    request.chance = 0.6;
  };
  try {
    assert.equal(markCount("draynor", 10, [0.5]), 1);
  } finally {
    delete hooks.answers["agility:mark-chance"];
  }
});

test("a course mark picked up finishes a lap only when agility:mark-taken says so, with its items", () => {
  const player = createPlayer(3098, 3281, 3, 10);
  const added = [];
  const inventory = player.getInventory();
  player.getInventory = () => ({ ...inventory, getAddableAmount: (item) => item.getAmount(), adds: (id, amount) => added.push([id, amount]) });
  player.setAttribute("agility.progress", { course: "draynor", index: 2 });
  const mark = {
    getItem: () => ({ getId: () => MARK_OF_GRACE }), getgoesGlobal: () => false, getDespawnDelay: () => 1000,
    getPosition: () => new Location(3098, 3281, 3),
  };
  // The mark credited to the inventory (ItemOnGroundManager's "ground-items:taken"); a click that took nothing sends none.
  const taken = (groundItem = mark, source = "pickup") => hooks.listeners["ground-items:taken"]({ player, groundItem, source, itemId: MARK_OF_GRACE, amount: 1 });
  assert.equal(hooks.pickup, undefined, "clicking a mark pays nothing before the pickup succeeds");
  hooks.events.length = 0;
  taken();
  assert.deepEqual(hooks.events.find((event) => event.name === "agility:mark-taken")?.payload.course, "draynor");
  assert.deepEqual(player.getAttribute("agility.progress"), { course: "draynor", index: 2 }, "unanswered: nothing but the pick-up");
  assert.equal(player.getAttribute("agility.laps")?.draynor, undefined);
  hooks.answers["agility:mark-taken"] = (request) => {
    request.completesLap = true;
    request.items.push([995, 10]);
  };
  try {
    hooks.events.length = 0;
    taken({ ...mark, getgoesGlobal: () => true });
    assert.equal(hooks.events.length, 0, "a dropped mark is not a course's");
    taken(mark, "telegrab");
    assert.equal(player.getAttribute("agility.laps")?.draynor, undefined, "only a picked-up mark finishes a lap");
    taken();
    assert.equal(player.getAttribute("agility.laps").draynor, 1);
    assert.equal(player.getAttribute("agility.progress"), null);
    assert.deepEqual(added, [[995, 10]]);
  } finally {
    delete hooks.answers["agility:mark-taken"];
  }
});

test("a player's course marks stop ageing while they're logged out; dropped marks don't (Wiki: Mark of Grace)", () => {
  const stack = (id, goesGlobal, despawnDelay) => ({
    paused: null,
    getItem: () => ({ getId: () => id }),
    getgoesGlobal: () => goesGlobal,
    getDespawnDelay: () => despawnDelay,
    setAgingPaused(paused) { this.paused = paused; },
  });
  const courseMark = stack(MARK_OF_GRACE, false, 1000);
  const droppedMark = stack(MARK_OF_GRACE, true, 300);
  const coins = stack(995, false, 1000);
  floorStacks.push(courseMark, droppedMark, coins);
  const player = createPlayer(3200, 3200, 0);
  try {
    hooks.logout.forEach((handler) => handler({ player }));
    assert.deepEqual([courseMark.paused, droppedMark.paused, coins.paused], [true, null, null]);
    hooks.login.forEach((handler) => handler({ player }));
    assert.equal(courseMark.paused, false);
  } finally {
    floorStacks.length = 0;
  }
});

test("a floor stack with ageing paused neither ages nor despawns", () => {
  const { ItemOnGround, State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
  const { Item } = require("../dist/game/model/Item");
  const stack = new ItemOnGround(State.SEEN_BY_PLAYER, "agility tester", new Location(3200, 3200, 0), new Item(MARK_OF_GRACE, 1), false, -1, null);
  stack.setDespawnDelay(1000).setAgingPaused(true);
  for (let i = 0; i < 1500; i++) stack.process();
  assert.equal(stack.getTick(), 0);
  stack.setAgingPaused(false);
  for (let i = 0; i < 10; i++) stack.process();
  assert.equal(stack.getTick(), 10);
});

test("agility:lap carries the lap's length in ticks, from its first obstacle (the league's timed laps)", (t) => {
  const draynor = COURSES.find((course) => course.key === "draynor");
  const player = createPlayer(3103, 3279, 0);
  // The clock moves a tick (600 ms) each time it is read: the lap, started at its first obstacle, is a few ticks long.
  let now = Date.UTC(2025, 0, 1);
  t.mock.method(Date, "now", () => (now += 600));
  hooks.events.length = 0;
  runLap(draynor, player);
  const lap = hooks.events.filter(({ name }) => name === "agility:lap").at(-1).payload;
  assert.equal(lap.course, "draynor");
  assert.equal(typeof lap.ticks, "number", "the lap's start was seen");
  assert.ok(lap.ticks > 0, `${lap.ticks}`);
});

test("Grace's Toggle Counter hides the lap count message, and laps still count", () => {
  const draynor = COURSES.find((course) => course.key === "draynor");
  const player = createPlayer(3103, 3279, 0);
  const lapMessages = () => player.state.messages.filter((message) => message.includes("lap count is")).length;
  runLap(draynor, player);
  assert.equal(lapMessages(), 1);

  const said = [];
  player.getDialogueManager = () => ({ startDialogues: (chain) => said.push(...chain.getDialogues().values()) });
  const before = player.state.messages.length;
  hooks.npcs.Grace["Toggle Counter"]({ player });
  // rsprox 233/03247.txt:25731: Grace's chathead (5919, chathap3 569), no game message.
  assert.equal(player.state.messages.length, before, "no game message");
  assert.equal(said.length, 1);
  assert.equal(said[0].getNpcId(), 5919);
  assert.equal(said[0].text, "I've disabled your lap counter messages, if you want to turn it back on, so you can see your total laps after you finish one, speak to me again.");
  runLap(draynor, player);
  assert.equal(lapMessages(), 1, "no message for the second lap");
  assert.equal(player.getAttribute("agility.laps").draynor, 2, "but it counted");

  hooks.npcs.Grace["Toggle Counter"]({ player });
  assert.equal(said.at(-1).text, "I've turned on your lap counter, you'll get a message when you complete a lap on a course. To help you keep track.", "rsprox 233/03247.txt:25773");
  runLap(draynor, player);
  assert.equal(lapMessages(), 2);
});

test("Grace's View Laps lists every course's lap count in the longscroll (rsprox 233/03247.txt:22108)", () => {
  const player = createPlayer(3103, 3279, 0);
  player.setAttribute("agility.laps", { draynor: 3, falador: 1, pyramid: 7, "shayzien-advanced": 4, "wyrm-advanced": 2 });
  hooks.npcs.Grace["View Laps"]({ player });
  assert.deepEqual(player.state.interfaces, [625], "longscroll");
  assert.deepEqual(player.state.scripts[0], [2524, -1, -1], "toplevel_mainmodal_open first (rec 3247 tick 1985)");
  assert.equal(player.state.scripts.length, 2);
  const [script, title, text] = player.state.scripts[1];
  assert.equal(script, 418, "longscroll_setup");
  assert.equal(title, "Agility Course Lap Counts");
  assert.equal(text, "Rooftop Agility Laps<br><br>Draynor Village - 3 Laps<br>Al Kharid - 0 Laps<br>Varrock - 0 Laps<br>"
    + "Canifis - 0 Laps<br>Falador - 1 Laps<br>Seers' Village - 0 Laps<br>Pollnivneach - 0 Laps<br>Rellekka - 0 Laps<br>"
    + "Ardougne - 0 Laps<br><br>Miscellaneous Course:<br><br>Agility Pyramid - 7 Laps<br>Barbarian Outpost Agility - 0 Laps<br>"
    + "Brimhaven Agility Arena- 0 Laps<br>Dorgesh-Kaan Agility - 0 Laps<br>Gnome Stronghold Agility - 0 Laps<br>"
    + "Penguin Agility - 0 Laps<br>Werewolf Agility - 0 Laps<br>Skullball - 0 Laps<br>Wilderness Agility - 0 Laps<br>"
    + "Shayzien Basic - 0 Laps<br>Shayzien Advanced - 4 Laps<br>Ape Atoll Agility - 0 Laps<br>Prifddinas Agility - 0 Laps<br>"
    + "Colossal Wyrm Basic - 0 Laps<br>Colossal Wyrm Advanced - 2 Laps<br>");
});

test("Grace's View Laps shows the Brimhaven Agility Arena's own lap count", () => {
  const player = createPlayer(3103, 3279, 0);
  player.setAttribute("brimhaven-agility-arena:laps", 5);
  hooks.npcs.Grace["View Laps"]({ player });
  const text = player.state.scripts.at(-1)[2];
  assert.match(text, /<br>Brimhaven Agility Arena- 5 Laps<br>/);
  assert.match(text, /<br>Dorgesh-Kaan Agility - 0 Laps<br>/);
});

test("a finished lap shows up in Grace's View Laps", () => {
  const player = createPlayer(3103, 3279, 0);
  runLap(COURSES.find((course) => course.key === "draynor"), player);
  hooks.npcs.Grace["View Laps"]({ player });
  assert.match(player.state.scripts.at(-1)[2], /<br>Draynor Village - 1 Laps<br>/);
});

test("Grace's Talk-to lap question closes the chatbox and opens the same scroll on the continue's tick (rec 3248 tick 699)", () => {
  const player = createPlayer(3103, 3279, 0);
  const calls = [];
  player.getDialogueManager = () => ({ reset: () => calls.push("reset") });
  const sender = player.getPacketSender;
  player.getPacketSender = () => ({ ...sender(), sendInterfaceRemoval: () => calls.push("close") });
  const action = { player, action: "open_interface", target: "Agility course counter", handled: false };
  hooks.listeners["npc-dialogue:action"](action);
  assert.equal(action.handled, true);
  assert.deepEqual(calls, ["reset", "close"], "the dialogue stops before the scroll opens");
  assert.deepEqual(player.state.interfaces, [625], "same tick");
  assert.equal(player.state.scripts.at(-1)[1], "Agility Course Lap Counts");
  const other = { player, action: "open_interface", target: "Ironman", handled: false };
  hooks.listeners["npc-dialogue:action"](other);
  assert.equal(other.handled, false);
});

test("Grace sells the graceful outfit the game equips (11850-11861) and amylase packs", () => {
  const shops = require("../data/definitions/shops.json");
  const grace = shops.find((shop) => shop.name === "Grace's Graceful Clothing");
  assert.equal(grace.currency, "MARK OF GRACE");
  assert.deepEqual(grace.originalStock.map((entry) => entry.id), [11850, 11854, 11856, 11858, 11860, 11852, 12641]);
  const gameplay = require("../data/definitions/item-gameplay.json");
  const items = Array.isArray(gameplay) ? gameplay : Object.values(gameplay);
  for (const id of [11850, 11854, 11856, 11858, 11860, 11852]) {
    assert.ok(items.some((item) => item.id === id && item.weight < 0), `graceful ${id} is wearable and lightens`);
  }
});

const APE_ATOLL = () => COURSES.find((course) => course.key === "ape-atoll");
const apeObstacle = (index) => APE_ATOLL().obstacles.find((obstacle) => obstacle.index === index);
const APE_TILES = { 1: [2754, 2742, 0], 2: [2753, 2741, 0], 3: [2752, 2741, 2], 4: [2746, 2741, 0], 5: [2752, 2731, 0], 6: [2757, 2734, 0] };

/** A human's slip line on each Ape Atoll obstacle (Wiki: the obstacles' pages). */
const APE_HUMAN_SLIPS = {
  1: "The rock is covered in slime and you slip into the water... ...you're not monkey enough to try this!",
  2: "You reach for the tree trunk and lose your footing... ...you're not monkey enough to try this!",
  3: "Your hands slip from the rung... ...you're not monkey enough to try this!",
  4: "The hand holds are too small to hold onto... ...you're not monkey enough to try this!",
  6: "You jump up to seize the vine... ...and lose your grip!",
};

test("Ape Atoll: as a human every obstacle slips and hurts, and the rope drops them at the stepping stone (Wiki)", () => {
  answerForm(null);
  for (const index of [1, 2, 3, 4, 6]) {
    const player = createPlayer(3200, 3200, 0, 99);
    operate(player, apeObstacle(index).object, APE_TILES[index]);
    assert.ok(player.state.messages.includes(APE_HUMAN_SLIPS[index]), `obstacle ${index}`);
    assert.equal(player.state.hits, 1, `obstacle ${index} hurts`);
    assert.equal(player.state.xp, 0);
    assert.ok(!player.getAttribute("agility.progress"), "no lap progress");
  }
  const rope = createPlayer(3200, 3200, 0, 99);
  operate(rope, apeObstacle(5).object, APE_TILES[5]);
  assert.ok(rope.state.messages.includes("You lose your grip on the vine! ...you're not monkey enough to try this!"));
  assert.deepEqual(tileOf(rope), [2755, 2742, 0]);
});

test("Ape Atoll: any monkey but a ninja or Kruk is turned away, and a boost won't reach 48 (Wiki)", () => {
  try {
    answerForm("gorilla");
    const gorilla = createPlayer(2755, 2742, 0, 99);
    operate(gorilla, apeObstacle(1).object, APE_TILES[1]);
    assert.deepEqual(gorilla.state.messages, ["Only the stealthiest and most agile monkey can use this!"]);
    assert.deepEqual(tileOf(gorilla), [2755, 2742, 0]);

    answerForm("kruk");
    const boosted = createPlayer(2755, 2742, 0, 50);
    const skills = boosted.getSkillManager();
    boosted.getSkillManager = () => ({ ...skills, getMaxLevel: () => 45 });
    operate(boosted, apeObstacle(1).object, APE_TILES[1]);
    assert.deepEqual(boosted.state.messages, ["Your Agility boost won't help you here."]);

    const kruk = createPlayer(2755, 2742, 0, 48);
    operate(kruk, apeObstacle(1).object, APE_TILES[1]);
    assert.deepEqual(tileOf(kruk), [2753, 2742, 0], "Kruk jumps the stone");
    assert.equal(kruk.state.xp, 40);
  } finally {
    answerForm(null);
  }
});

test("Ape Atoll: a monkey under 75 can fall to the signpost; from 75, or on the stone and last tree, never (Wiki)", () => {
  const random = Math.random;
  Math.random = () => 0.999;
  answerForm("medium-ninja-monkey");
  try {
    const low = createPlayer(2753, 2742, 0, 48);
    operate(low, apeObstacle(2).object, APE_TILES[2]);
    assert.deepEqual(tileOf(low), [2757, 2745, 0]);
    assert.equal(low.state.hits, 1);
    assert.equal(low.state.xp, 0);

    const ropeFall = createPlayer(2751, 2731, 0, 48);
    operate(ropeFall, apeObstacle(5).object, APE_TILES[5]);
    assert.deepEqual(tileOf(ropeFall), [2753, 2742, 0], "a monkey falls by the first tree");

    for (const [index, level] of [[2, 75], [1, 48], [6, 48]]) {
      const player = createPlayer(3200, 3200, 0, level);
      operate(player, apeObstacle(index).object, APE_TILES[index]);
      assert.equal(player.state.hits, 0, `obstacle ${index} at ${level}`);
    }
  } finally {
    Math.random = random;
    answerForm(null);
  }
});

test("Ape Atoll: the rope won't take a pet across (Wiki)", () => {
  const player = createPlayer(2751, 2731, 0, 99);
  hooks.answers["pets:current"] = (request) => { request.pet = {}; };
  answerForm("small-ninja-monkey");
  try {
    operate(player, apeObstacle(5).object, APE_TILES[5]);
    assert.deepEqual(player.state.messages, ["Your little friend can't make it over the obstacle..."]);
    assert.deepEqual(tileOf(player), [2751, 2731, 0]);
  } finally {
    delete hooks.answers["pets:current"];
    answerForm(null);
  }
});

test("Wilderness Agility dispenser (Wiki): a paid lap started without Tag resets the streak but keeps the unclaimed ticket and reward; the payment stays", () => {
  const listeners = {};
  const Dispenser = require("../plugins/skills/AgilityDispenser.plugin");
  Dispenser.register(new Proxy({
    core: PluginManager.getCoreApi(),
    onCustomEvent: (name, handler) => { listeners[name] = handler; },
  }, { get: (target, key) => (key in target ? target[key] : () => {}) }));
  const answers = ["agility:lap", "agility:obstacle-start"];
  for (const name of answers) hooks.answers[name] = listeners[name];
  const random = Math.random;
  // The Wilderness obstacles can fail even at 99; this is about the dispenser, so the laps pass.
  Math.random = () => 0;
  try {
    const course = COURSES.find((entry) => entry.key === "wilderness");
    const player = createPlayer(3004, 3937, 0);
    player.setAttribute(Dispenser.ATTRIBUTES.deposit, 1);
    const varbit = (name) => player.state.varbits.get(CacheDefinitions.getVarbitId(name));
    runLap(course, player);
    assert.equal(varbit("wildy_agility_reward_lap_new"), 1, "a paid lap: streak 1");
    assert.equal(varbit("wildy_agility_reward_available"), 1);
    player.setLocation(new Location(3004, 3937, 0));
    runLap(course, player, {
      beforeLast: () => {
        assert.equal(player.getAttribute(Dispenser.ATTRIBUTES.ticket), 1,
          "starting another lap does not lose the pending ticket (#2711)");
        assert.equal(player.getAttribute(Dispenser.ATTRIBUTES.reward), 1, "nor the pending reward");
      },
    });
    assert.equal(varbit("wildy_agility_reward_lap_new"), 1, "the untagged lap's pipe reset it, so this lap starts again at 1");
    assert.equal(player.getAttribute(Dispenser.ATTRIBUTES.deposit), 1, "the payment stays");
    assert.equal(varbit("wildy_agility_token_available"), 1, "this lap's own ticket");
  } finally {
    Math.random = random;
    for (const name of answers) delete hooks.answers[name];
  }
});

/** A real Player whose packet sender records game messages; levels set through its SkillManager. */
function realPlayer(x, y, z, agility) {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const player = new Player(null);
  const messages = [];
  const sender = new Proxy({ sendMessage: (text) => (messages.push(text), sender) }, { get: (target, key) => target[key] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.setUsername(`crevice${Math.random()}`.slice(0, 12));
  player.setRegistered(true);
  player.setLocation(new Location(x, y, z));
  player.getSkillManager().setCurrentLevel(Skill.AGILITY, agility, false).setMaxLevels(Skill.AGILITY, agility, false);
  return { player, messages };
}

test("the Waterbirth crevice goes one way, from the crab room down; from below it's slippery", () => {
  const CREVICE = 53258;
  // From the crab room (rsprox 1057, 1851, 3433): crawl, then out at the foot.
  const down = realPlayer(1852, 4406, 3, 81);
  assert.notEqual(operate(down.player, CREVICE, [1853, 4406, 3]), false);
  assert.deepEqual(tileOf(down.player), [1862, 4406, 1]);
  assert.ok(down.messages.includes("You crawl through the narrow crevice."));
  assert.equal(down.player.getMovementQueue().isMovementBlocked(), false);

  // From below (rsprox 2950): the game message and the same line in a message box; no move.
  const slip = "You try to go up the crevice, but it's slippery and you slide back down. Looks like this is one way only.";
  const up = realPlayer(1862, 4406, 1, 99);
  operate(up.player, CREVICE, [1861, 4406, 1]);
  assert.deepEqual(tileOf(up.player), [1862, 4406, 1]);
  assert.deepEqual(up.messages, [slip]);
  assert.ok(up.player.getDialogueManager().getCurrent(), "the message box is open");
  // Clicking again only repeats the refusal; a low level below gets the same slip, not a level check.
  operate(up.player, CREVICE, [1861, 4406, 1]);
  assert.deepEqual(tileOf(up.player), [1862, 4406, 1]);
  assert.deepEqual(up.messages, [slip, slip]);
  const novice = realPlayer(1862, 4406, 1, 1);
  operate(novice.player, CREVICE, [1861, 4406, 1]);
  assert.deepEqual(novice.messages, [slip]);

  // Below the level, the crab room side refuses before anything moves.
  const low = realPlayer(1852, 4406, 3, 80);
  operate(low.player, CREVICE, [1853, 4406, 3]);
  assert.deepEqual(tileOf(low.player), [1852, 4406, 3]);
  assert.deepEqual(low.messages, ["You need an Agility level of at least 81 to attempt this."]);
});

test("run energy does not recover while an Agility obstacle is crossed, and does again after", () => {
  // Wiki (Energy): no regeneration while "crossing an agility obstacle". rsprox_transcripts/223/00003.txt:
  // on the Trollheim climbing rocks no update_runenergy is sent while BUSY is set, and +20 comes back
  // on the tick it clears.
  const { MovementQueue } = require("../dist/game/model/movement/MovementQueue");
  const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
  const CREVICE = 53258;
  const { player } = realPlayer(1852, 4406, 3, 81);
  player.setRunEnergyUnits(5000);
  const resting = MovementQueue.runEnergyRestoreUnits(player);
  assert.equal(resting, Math.floor(81 / 10) + 15);

  const object = gameObject(CREVICE, 1853, 4406, 3);
  hooks.click.get(CREVICE)({ player, object, definition: object.getDefinition(), objectId: CREVICE, clickType: 1, location: { x: 1853, y: 4406, z: 3 }, handled: false });
  let crossingTicks = 0;
  for (; ObstacleRunner.isBusy(player); crossingTicks++) {
    assert.ok(crossingTicks < 100, "the crevice never finished");
    assert.equal(MovementQueue.runEnergyRestoreUnits(player), 0, `tick ${crossingTicks}: no recovery mid-obstacle`);
    tick();
  }
  assert.ok(crossingTicks > 0);
  assert.deepEqual(tileOf(player), [1862, 4406, 1]);
  assert.equal(MovementQueue.runEnergyRestoreUnits(player), resting, "recovery resumes once across");

  // The same runner playing a door or lever (no `agility` flag) leaves recovery alone.
  ObstacleRunner.run({ player }, [{ wait: 2 }]);
  assert.equal(ObstacleRunner.isBusy(player), true);
  assert.equal(MovementQueue.runEnergyRestoreUnits(player), resting);
  while (ObstacleRunner.isBusy(player)) tick();
});

test("a refuse entry is a message or a mesbox, and nothing else", () => {
  assert.throws(() => build({ name: "x", object: 1, level: 1, refuse: { text: "no" } }, 0), /refuse needs a message or a mesbox/);
});

/**
 * Clicks like `operate` and records what each tick sent: tick 0 is the click's handler, the tick
 * after the player arrives, so a capture's tick N from arrival is tick N - 1 here.
 */
function timeline(player, objectId, objectTile) {
  const { state } = player;
  const mark = () => ({ animations: state.animations.length, sounds: state.sounds.length, xp: state.xp, messages: state.messages.length, tile: tileOf(player) });
  const since = (from) => ({
    animations: state.animations.slice(from.animations),
    sounds: state.sounds.slice(from.sounds),
    xp: Math.round((state.xp - from.xp) * 10) / 10,
    messages: state.messages.slice(from.messages),
    moved: String(tileOf(player)) !== String(from.tile),
    tile: tileOf(player),
    render: player.getSkillAnimation?.() ?? null,
  });
  const ticks = [];
  let from = mark();
  const object = gameObject(objectId, ...objectTile);
  const route = { player, object, objectId, clickType: 1, destination: null };
  hooks.route.forEach((handler) => handler(route));
  if (route.destination) player.setLocation(new Location(route.destination.x, route.destination.y, route.destination.z));
  from = mark();
  hooks.click.get(objectId)({ player, object, objectId, clickType: 1, location: { x: objectTile[0], y: objectTile[1], z: objectTile[2] } });
  ticks.push(since(from));
  while (player.getAttribute("agility.obstacle") != null) {
    assert.ok(ticks.length < 100, `obstacle ${objectId} never finished`);
    from = mark();
    tick();
    ticks.push(since(from));
  }
  return ticks;
}

/** The ticks of a `timeline` whose entry passes `test`. */
function ticksWith(ticks, test) {
  return ticks.map((entry, index) => (test(entry) ? index : null)).filter((index) => index != null);
}

test("Troll Country rocks match captured message and animation timing (rsprox 3, local 1001676/1001997)", () => {
  const { Equipment } = PluginManager.getCoreApi();
  const RESET = require("../dist/game/model/Animation").Animation.DEFAULT_RESET_ANIMATION.getId();
  const worn = new Array(14).fill(null);
  worn[Equipment.FEET_SLOT] = { getId: () => 3105, getDefinition: () => ({ getName: () => "Climbing boots" }) };
  const player = createPlayer(2911, 3687, 0, 99, { worn });
  const ticks = timeline(player, 3748, [2910, 3686, 0]);

  assert.deepEqual(ticks[0].messages, ["You climb onto the rock...", "...and step down the other side."]);
  assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(839)), [0], "the captured sequence starts on the click tick");
  assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(RESET)), [3], "the delayed sequence is reset after the captured move");
  assert.deepEqual(ticksWith(ticks, (entry) => entry.moved), [0], "the captured teleport lands on the click tick");
  assert.deepEqual(tileOf(player), [2909, 3686, 0]);
});

test("Catacombs of Kourend cracks: the captured line, BUSY and pipe squeeze, out a tick later (rsprox local 1000456, 1001988, 1002223)", () => {
  for (const [crack, start, end, level] of [
    [[1706, 10077, 0], [1706, 10078, 0], [1716, 10056, 0], 34],
    [[1716, 10057, 0], [1716, 10056, 0], [1706, 10078, 0], 34],
    [[1648, 10008, 0], [1648, 10009, 0], [1646, 10000, 0], 17],
    [[1646, 10001, 0], [1646, 10000, 0], [1648, 10009, 0], 17],
  ]) {
    const player = createPlayer(...start, level);
    const ticks = timeline(player, 28892, crack);
    assert.deepEqual(tileOf(player), end, `from ${start}`);
    assert.deepEqual(ticks[0].messages, ["You squeeze through the narrow tunnel."]);
    assert.deepEqual(player.state.spam, ["You squeeze through the narrow tunnel."], "a spam line");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(746)), [0], "human_pipesqueeze on the first tick");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(748)), [1], "human_pipeunsqueeze with the teleport");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.moved), [1]);
    assert.equal(ticks.length - 1, 2, "BUSY clears the tick after the teleport");
    assert.ok(!ticks.some((entry) => entry.animations.includes(65535)), "no reset cuts the unsqueeze short");
    assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393).map(([, value]) => value), [1, 0]);
    assert.equal(player.state.xp, 0, "no XP");
    assert.equal(player.state.blocked, false);
  }
  const novice = createPlayer(1706, 10078, 0, 33);
  timeline(novice, 28892, [1706, 10077, 0]);
  assert.deepEqual(tileOf(novice), [1706, 10078, 0], "34 Agility for the north crack (Wiki)");
  assert.deepEqual(novice.state.spam, []);
});

test("Coal Trucks log: captured feedback and five-tick crossing in both directions", () => {
  for (const [start, end] of [[[2598, 3477, 0], [2603, 3477, 0]], [[2603, 3477, 0], [2598, 3477, 0]]]) {
    const player = createPlayer(...start, 20);
    const ticks = timeline(player, 23274, [start[0] === 2598 ? 2599 : 2602, 3477, 0]);
    assert.deepEqual(tileOf(player), end);
    assert.deepEqual(ticks[0].messages, ["You walk carefully across the slippery log..."]);
    assert.deepEqual(ticks[5].messages, ["... and make it safely to the other side."]);
    assert.deepEqual(player.state.spam, ["You walk carefully across the slippery log...", "... and make it safely to the other side."]);
    assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(2470)), [1, 4]);
    assert.deepEqual(player.state.soundDetails, [[2470, 2, 0], [2470, 1, 0]]);
    assert.equal(ticks[5].xp, 8.5);
    assert.equal(ticks.length - 1, 5);
    assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393).map(([, value]) => value), [1, 0]);
    assert.equal(player.state.blocked, false);
  }
  const novice = createPlayer(2598, 3477, 0, 19);
  timeline(novice, 23274, [2599, 3477, 0]);
  assert.deepEqual(tileOf(novice), [2598, 3477, 0]);
  assert.deepEqual(novice.state.messages, ["You need an Agility level of at least 20 to attempt this."]);
  assert.equal(novice.state.xp, 0);
  assert.deepEqual(novice.state.sounds, []);
});

test("as captured (RSProx 20261109T224258-5ab63b4): the Auburn Valley log balance, a tile a tick with sound 2470 each", () => {
  for (const [objectId, start, object, finish, steps] of [
    [56991, [1453, 3336, 0], [1453, 3335, 0], [1453, 3329], 7],
    [56990, [1401, 3291, 0], [1401, 3290, 0], [1401, 3283], 8],
    [56990, [1401, 3283, 0], [1401, 3284, 0], [1401, 3291], 8],
  ]) {
    const player = createPlayer(...start, 45);
    const ticks = timeline(player, objectId, object);
    assert.deepEqual(tileOf(player).slice(0, 2), finish);
    assert.equal(ticks.flatMap((entry) => entry.sounds).filter((sound) => (sound.id ?? sound) === 2470).length, steps, `${objectId}: a sound per tile`);
    assert.equal(ticks.reduce((sum, entry) => sum + entry.xp, 0), 19.5);
    assert.equal(player.state.blocked, false);
  }
});

test("as captured (rsprox 1638, local 1001895, 1001899): the Nature Grotto bridge jump and its swamp fall", () => {
  const BRIDGE = 3522;
  const RESET = require("../dist/game/model/Animation").Animation.DEFAULT_RESET_ANIMATION.getId();
  const random = Math.random;
  try {
    // Successes land on one tile per direction, whichever bank tile the jump starts from.
    Math.random = () => 0;
    for (const [start, landing, anim] of [
      [[3440, 3329, 0], [3440, 3331, 0], 769],
      [[3441, 3329, 0], [3440, 3331, 0], 769],
      [[3440, 3331, 0], [3441, 3329, 0], 769],
      [[3441, 3331, 0], [3441, 3329, 0], 769],
    ]) {
      const player = createPlayer(start[0], start[1] - (start[1] === 3329 ? 3 : -3), 0, 17);
      const ticks = timeline(player, BRIDGE, start);
      assert.deepEqual(tileOf(player), landing, `from ${start}`);
      assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(anim)), [1], "the jump a tick after BUSY");
      assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(2461)), [3]);
      assert.equal(ticks.length - 1, 5, "BUSY clears and the XP lands 5 ticks in");
      assert.equal(ticks[5].xp, 15);
      assert.equal(ticks.reduce((sum, entry) => sum + entry.xp, 0), 15);
      assert.ok(!player.state.animations.includes(RESET), "the jump plays out");
      assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393).map(([, value]) => value), [1, 0]);
      assert.equal(player.state.hits, 0);
      assert.deepEqual(player.state.messages, []);
    }

    // Failures drop into the swamp between the banks, then still end on the far bank (Wiki), in
    // two moves: 3 and 6 ticks in, as captured.
    Math.random = () => 0.999;
    for (const [start, anim, move, out, bank] of [
      [[3440, 3329, 0], 770, "north", [3438, 3331, 0], [3438, 3332, 0]],
      [[3440, 3331, 0], 771, "south", [3438, 3328, 0], [3438, 3327, 0]],
    ]) {
      const player = createPlayer(start[0], start[1], 0, 17);
      const ticks = timeline(player, BRIDGE, start);
      assert.deepEqual(tileOf(player), bank, `${move}: on the far bank`);
      assert.deepEqual(ticksWith(ticks, (entry) => entry.moved), [2, 3, 6], `${move}: dropped in at 2, out at 3 and 6`);
      assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(anim)), [1], `${move}: wobble and fall`);
      assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(2461)), [2]);
      assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(1658)), [3]);
      assert.deepEqual(player.state.tileGraphics, [[68, 3, 3439, 3330, 0]]);
      assert.equal(ticks.length - 1, 6);
      assert.deepEqual(ticks[6].messages, ["You nearly drown in the disgusting swamp."]);
      assert.ok(ticks[6].animations.includes(RESET), "the fall is reset as the hit lands");
      assert.equal(player.state.hits, 1);
      assert.ok(player.state.damage.every((damage) => damage >= 1 && damage <= 7));
      assert.equal(ticks[6].xp, 2);
    }
  } finally {
    Math.random = random;
  }
});

test("as captured (rsprox 359; local 1001631, 1001653, 1001659, 1001991, 1002015, 1002076): the Fremennik log balance and its river fall", () => {
  const LOG = 16542;
  const random = Math.random;
  const tiles = (player, ticks) => ticks.map((entry, index) => (entry.moved ? index : null)).filter((index) => index != null);
  try {
    // Successes: two tiles a tick, the success line a tick in, BUSY off and 4 XP 4 ticks in, both ways.
    Math.random = () => 0;
    for (const [start, finish] of [[[2722, 3592, 0], [2722, 3596, 0]], [[2722, 3596, 0], [2722, 3592, 0]]]) {
      const player = createPlayer(...start, 60);
      const ticks = timeline(player, LOG, [2722, 3593, 0]);
      assert.deepEqual(tileOf(player), finish, `from ${start}`);
      assert.deepEqual(tiles(player, ticks), [0, 1], "the middle tile, then the far end");
      assert.deepEqual(ticks[0].messages, ["You attempt to walk across the slippery log."]);
      assert.deepEqual(player.state.spam, ["You attempt to walk across the slippery log."]);
      assert.deepEqual(ticks[1].messages, ["You make it across the log without any problems."]);
      assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(2470)), [0, 1]);
      assert.equal(ticks.length - 1, 4);
      assert.equal(ticks[4].xp, 4);
      assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393).map(([, value]) => value), [1, 0]);
      assert.equal(player.state.hits, 0);
    }

    // Failures: to the middle, into the river east of it (exactmove and teleport on one tick),
    // washed four tiles to the north bank, 6 damage and 2 XP 7 ticks in.
    Math.random = () => 0.999;
    const player = createPlayer(2722, 3592, 0, 48);
    const moves = [];
    const setForceMovement = player.setForceMovement;
    const cleared = [];
    player.setForceMovement = (value) => {
      if (value) moves.push([value.getStart().getX(), value.getStart().getY(), value.getEnd().getX(), value.getEnd().getY(), value.getSpeed(), value.getReverseSpeed(), value.getDirection()]);
      else cleared.push(String(tileOf(player)));
      return setForceMovement(value);
    };
    const path = [];
    const ticks = [];
    const recorded = timeline(player, LOG, [2722, 3593, 0]);
    recorded.forEach((entry, index) => { if (entry.moved) path.push(index); ticks.push(entry); });
    assert.deepEqual(tileOf(player), [2725, 3597, 0], "on the north bank");
    assert.deepEqual(path, [0, 1, 3, 4, 5, 6], "the middle, the fall, then a tile a tick down the river");
    assert.deepEqual(moves, [[2722, 3594, 2, 0, 22, 35, 0]], "exactmove from the middle tile, cycles 22-35, facing north");
    assert.deepEqual(cleared, ["2724,3594,0"], "the teleport onto the river tile keeps the exactmove; it is cleared on the splash tick, before the river walk");
    assert.deepEqual(ticksWith(ticks, (entry) => entry.animations.includes(2582)), [1]);
    assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(2493)), [1]);
    assert.deepEqual(ticksWith(ticks, (entry) => entry.sounds.includes(1658)), [2]);
    assert.deepEqual(player.state.tileGraphics, [[68, 3, 2724, 3594, 0]]);
    assert.deepEqual(ticks.map((entry) => entry.messages), [
      ["You attempt to walk across the slippery log."],
      ["You lose your footing and fall into the water."],
      [],
      ["You're being washed down the river."],
      ["You feel like you're drowning..."],
      ["You finally come to shore."],
      [],
      [],
    ]);
    assert.deepEqual(player.state.spam, ["You attempt to walk across the slippery log.", "You feel like you're drowning...", "You finally come to shore."]);
    assert.deepEqual(player.state.damage, [6]);
    assert.equal(ticks[7].xp, 2);
    assert.equal(ticks.reduce((sum, entry) => sum + entry.xp, 0), 2);
    assert.deepEqual(player.state.varbitLog.filter(([id]) => id === 12393).map(([, value]) => value), [1, 0]);
  } finally {
    Math.random = random;
  }
});

test("the Nature Grotto bridge rolls the Wiki's success chart (low 60, high 252) and is no longer a bare teleport", () => {
  const entry = SHORTCUTS.find((shortcut) => shortcut.name === "Bridge (Nature Grotto)");
  assert.equal(entry.level, 1);
  assert.deepEqual([entry.fail.low, entry.fail.high, entry.fail.xp], [60, 252, 2]);
  const LocTeleports = require("../plugins/world/data/loc-teleports.json");
  assert.ok(!LocTeleports.locs.some((loc) => loc.id === 3522), "the jump is the Agility shortcut's, not a loc teleport");
});

const course = (key) => COURSES.find((entry) => entry.key === key);
const HIGHLIGHT_VARBIT = 13140;
const [START_LAP, END_LAP, ADD_XP] = [5173, 5174, 5175];

test("Varrock: the course helper is highlighted for the lap and told each obstacle's XP in tenths (rsprox 339, 3154)", () => {
  const player = createPlayer(3221, 3414, 0);
  runLap(course("varrock"), player);
  const scripts = player.state.scripts;
  assert.equal(scripts[0][0], START_LAP, "the lap starts as the rough wall ends");
  assert.deepEqual(scripts.filter(([id]) => id === ADD_XP).map(([, xp]) => xp), [135, 230, 190, 280, 100, 245, 45, 35, 1437]);
  assert.deepEqual(scripts.at(-1).slice(0, 1).concat(scripts.at(-1).slice(2)), [END_LAP, 0]);
  assert.ok(scripts.at(-1)[1] >= scripts[0][1], "the end clock is the start's or later");
  assert.deepEqual(player.state.varbitLog.filter(([id]) => id === HIGHLIGHT_VARBIT).map(([, value]) => value), [7, 0]);
  assert.equal(course("varrock").lapBonus, 0, "the Wiki's obstacle XP adds up to the lap");
  assert.equal(course("canifis").lapBonus, 0);
});

// Wiki (Obstacle pipe (Barbarian Outpost)): "Passing through the pipe awards the player 10 Agility experience."
test("the Barbarian Outpost pipe gives 10 Agility XP, either way through", () => {
  for (const from of [[2552, 3561, 0], [2552, 3558, 0]]) {
    const player = createPlayer(...from);
    const ticks = timeline(player, 20210, [2552, 3559, 0]);
    assert.equal(ticks.reduce((sum, entry) => sum + entry.xp, 0), 10, `from ${from}`);
  }
});

test("rooftop gaps: the jump two ticks after arriving, the landing (2588) a tick later, the XP the tick after (rsprox captures)", () => {
  const gaps = [
    ["varrock", ObjectIds.GAP_5, [3201, 3416, 3], [3197, 3416, 1]],
    ["canifis", ObjectIds.GAP_11, [3478, 3493, 3], [3478, 3486, 2]],
    ["draynor", ObjectIds.GAP_3, [3094, 3255, 3], [3096, 3256, 3]],
  ];
  for (const [key, object, from, landing] of gaps) {
    const player = createPlayer(...from);
    const ticks = timeline(player, object, [from[0], from[1] - 1, from[2]]);
    assert.deepEqual(ticks[2].animations, [Anim.LEAP], `${key}: jump`);
    assert.deepEqual(ticks[2].sounds, [2462], `${key}: sound`);
    assert.deepEqual(ticks[3].animations, [Anim.LAND], `${key}: landing`);
    assert.deepEqual(tileOf(player), landing, `${key}: landing tile`);
    assert.equal(ticks.findIndex((entry) => entry.xp > 0), 4, `${key}: XP tick`);
  }
});

test("Varrock's edge: a hop (741, sound 2461), the jump down and the landing with the lap on the next ticks (rsprox 339, 3154)", () => {
  const player = createPlayer(3236, 3415, 3);
  player.setAttribute("agility.progress", { course: "varrock", index: 8 });
  const ticks = timeline(player, ObjectIds.EDGE, [3236, 3416, 3]);
  assert.deepEqual(ticks[1].animations, [Anim.JUMP]);
  assert.deepEqual(ticks[1].sounds, [2461]);
  assert.deepEqual(ticks[2].animations, [Anim.LEAP]);
  assert.deepEqual(ticks[2].sounds, [2462]);
  assert.deepEqual(ticks[3].animations, [Anim.LAND], "the landing isn't cut off");
  assert.ok(ticks[3].messages.some((message) => message.startsWith("Your Varrock Rooftop lap count is:")));
  assert.equal(ticks[3].xp, 143.7);
  assert.deepEqual(tileOf(player), [3236, 3417, 0]);
});

test("the Goblin Village tight-gap sidesteps with synth 2451 thrice on the middle tile (rsprox 350)", () => {
  withDiaries({ complete: ["falador:easy"] }, () => {
    // [loc tile, start tile, first sidestep anim, middle tile, far tile, finish anim]
    for (const [at, taken, firstAnim, middle, far, finishAnim] of [
      [[2928, 3521, 0], [2928, 3520, 0], 752, [2927, 3522, 0], [2926, 3522, 0], 758],
      [[2927, 3522, 0], [2927, 3523, 0], 753, [2928, 3521, 0], [2928, 3520, 0], 759],
    ]) {
      const player = createPlayer(...taken, 14);
      const ticks = timeline(player, 16468, at);
      const animTick = ticks.findIndex((entry) => entry.animations.includes(firstAnim));
      assert.ok(animTick >= 0, `${at}: the sidestep turn plays`);
      const soundTick = ticks.findIndex((entry) => entry.sounds.includes(2451));
      assert.equal(soundTick, animTick + 1, `${at}: synth 2451 one tick after the turn, with the middle step (rsprox-350 ticks 127-129, 357-359)`);
      assert.deepEqual(ticks[soundTick].sounds, [2451], `${at}: only the sidestep sound that tick`);
      assert.deepEqual(ticks[soundTick].tile, middle, `${at}: on the middle tile with the sound`);
      assert.deepEqual(ticks[animTick + 2]?.tile, far, `${at}: on the far tile the tick after`);
      const finishTick = ticks.findIndex((entry, index) => index > animTick && entry.animations.includes(finishAnim));
      assert.equal(finishTick, animTick + 4, `${at}: the closing animation four ticks after the turn`);
      assert.deepEqual(tileOf(player), far);
    }
  });
});

test("the ornate railings squeeze with synth 2490 (rsprox 362 ticks 5340, 6219)", () => {
  for (const [objectId, at, landing] of [
    [16552, [3424, 3476, 0], [3423, 3476, 0]],
    [17000, [3425, 3484, 0], [3425, 3483, 0]],
  ]) {
    const player = createPlayer(at[0], at[1], at[2], 65);
    const ticks = timeline(player, objectId, at);
    const squeezeTick = ticks.findIndex((entry) => entry.animations.includes(746));
    assert.ok(squeezeTick >= 0, `${at}: the squeeze plays`);
    assert.deepEqual(ticks[squeezeTick].sounds, [2490], `${at}: synth 2490 with the squeeze`);
    assert.deepEqual(tileOf(player), landing);
  }
});

test("the castle-wall jump downs land with synth 2462 on the leap tick (rsprox 349, 358, 4001)", () => {
  for (const [objectId, at, landing] of [
    [17051, [3033, 3390, 1], [3033, 3391, 0]],
    [17052, [3032, 3388, 1], [3032, 3387, 0]],
    [17048, [2556, 3074, 1], [2556, 3075, 0]],
    [17048, [2556, 3073, 1], [2556, 3072, 0]],
  ]) {
    const player = createPlayer(...at, 1);
    const ticks = timeline(player, objectId, at);
    const leapTick = ticks.findIndex((entry) => entry.animations.includes(2586));
    assert.ok(leapTick >= 0, `${at}: the leap plays`);
    assert.deepEqual(ticks[leapTick].sounds, [2462], `${at}: synth 2462 with the leap`);
    assert.ok(ticks[leapTick + 1]?.animations.includes(2588), `${at}: the landing the tick after`);
    assert.deepEqual(tileOf(player), landing);
  }
});

test("Draynor's first tightrope: a tile a tick from the tick after arriving, creaking every four, paid on the last tile (rsprox 1723)", () => {
  const player = createPlayer(3100, 3278, 3);
  player.setAttribute("agility.progress", { course: "draynor", index: 1 });
  const ticks = timeline(player, ObjectIds.TIGHTROPE, [3098, 3277, 3]);
  assert.deepEqual(ticks.map((entry, index) => (entry.sounds.length ? index : null)).filter((index) => index != null), [2, 6]);
  assert.equal(ticks.length - 1, 10, "done ten ticks in");
  assert.equal(ticks[10].xp, 8);
  assert.ok(ticks[10].moved, "the XP comes on the last step");
  assert.deepEqual(tileOf(player), [3090, 3276, 3]);
});

test("Shayzien basic: shayzien_agility_low_progress follows the lap and resets when it's done (rsprox 1632)", () => {
  const player = createPlayer(1554, 3629, 0);
  runLap(course("shayzien-basic"), player);
  const progress = player.state.varbitLog.filter(([id]) => id === 12334).map(([, value]) => value);
  assert.deepEqual(progress.slice(0, 3), [1, 2, 3]);
  assert.equal(progress.at(-1), 0);
  assert.deepEqual(player.state.varbitLog.filter(([id]) => id === HIGHLIGHT_VARBIT).map(([, value]) => value), [21, 0]);
});

test("Agility Pyramid: the stairs set the floor and start the lap; its lines are spam, the doorway a message box (rsprox 2932, 1757)", () => {
  const pyramid = course("pyramid");
  const player = createPlayer(3354, 2830, 0);
  operate(player, ObjectIds.STAIRS_50, [3354, 2831, 0]);
  assert.equal(player.state.varbits.get(1550), 1, "agility_pyramid_level");
  assert.equal(player.state.varbits.get(HIGHLIGHT_VARBIT), 6);
  assert.equal(player.state.scripts[0][0], START_LAP);
  const wall = pyramid.obstacles.find((obstacle) => obstacle.object === ObjectIds.LOW_WALL_3);
  const ticks = timeline(player, wall.object, [3355, 2834, 1]);
  assert.deepEqual(ticks[1].messages, ["You climb the low wall..."]);
  assert.deepEqual(ticks[4].messages, ["... and make it over."]);
  assert.equal(ticks[4].xp, 8);
  assert.deepEqual(player.state.spam, ["You climb the low wall...", "... and make it over."]);
  player.setAttribute("agility.progress", { course: "pyramid", index: 6 });
  const mesboxes = player.state.mesboxes ?? 0;
  operate(player, ObjectIds.DOORWAY_15, [3365, 2830, 0]);
  assert.equal(player.state.mesboxes, mesboxes + 1, "You climb down the steep passage... is a message box");
  assert.equal(player.state.varbits.get(1550), 0);
  assert.equal(player.state.varbits.get(HIGHLIGHT_VARBIT), 0);
});

/** The area of the tile obstacles has the player stand on its tiles; plays what that triggers. */
function stepOnto(player, tile) {
  player.setLocation(new Location(...tile));
  const [area] = hooks.areas;
  area.process({ isPlayer: () => true, getAsPlayer: () => player });
  const ticks = [];
  while (player.getAttribute("agility.obstacle") != null) {
    assert.ok(ticks.length < 20, "the tile obstacle never finished");
    tick();
    ticks.push({ tile: tileOf(player), varbits: [...player.state.varbitLog] });
  }
  return ticks;
}

test("Agility Pyramid stone blocks: stepping on throws the player two tiles on for 12 XP, the tilt varbit on and off (rsprox 2932, 1757)", () => {
  const blocks = [
    [1551, [3355, 2841, 1], [3355, 2843, 1]],
    [1553, [3374, 2836, 1], [3374, 2834, 1]],
    [1552, [3368, 2849, 2], [3370, 2849, 2]],
    [1554, [3048, 4700, 2], [3048, 4698, 2]],
    [1555, [3044, 4699, 3], [3046, 4699, 3]],
  ];
  for (const [varbit, from, to] of blocks) {
    const player = createPlayer(...from);
    stepOnto(player, from);
    assert.deepEqual(tileOf(player), to, `tilt ${varbit}`);
    assert.equal(player.state.xp, 12);
    assert.deepEqual(player.state.varbitLog.filter(([id]) => id === varbit).map(([, value]) => value), [1, 0]);
    assert.ok(player.state.animations.includes(1115), "agilityarena_dive_player");
    assert.deepEqual(player.state.sounds.slice(0, 2), [1396, 2455]);
  }
});

test("Agility Pyramid stone blocks: a step on from the far side always drops the player a floor (Wiki)", () => {
  const player = createPlayer(3355, 2843, 1);
  stepOnto(player, [3355, 2842, 1]);
  assert.deepEqual(tileOf(player), [3353, 2842, 0]);
  assert.equal(player.state.hits, 1);
  assert.equal(player.state.xp, 0);
  assert.equal(player.state.varbits.get(1550), 0, "back on the ground floor");
});

test("Agility Pyramid stone blocks: standing still on one plays it once", () => {
  const player = createPlayer(3355, 2841, 1);
  stepOnto(player, [3355, 2841, 1]);
  player.setLocation(new Location(3355, 2841, 1));
  const xp = player.state.xp;
  hooks.areas[0].process({ isPlayer: () => true, getAsPlayer: () => player });
  assert.equal(player.getAttribute("agility.obstacle") ?? null, null);
  assert.equal(player.state.xp, xp);
});

test("Agility Pyramid: each staircase up lands on its captured tile from either side (rsprox 2932, 1757)", () => {
  const flights = [
    [[3354, 2831, 0], [[3354, 2830, 0], [3355, 2830, 0]], [3355, 2833, 1]],
    [[3356, 2833, 1], [[3357, 2832, 1]], [3356, 2835, 2]],
    [[3358, 2835, 2], [[3359, 2834, 2]], [3358, 2837, 3]],
    [[3360, 2837, 3], [[3361, 2836, 3]], [3041, 4695, 2]],
    [[3042, 4695, 2], [[3043, 4694, 2]], [3043, 4697, 3]],
  ];
  for (const [stairs, froms, landing] of flights) {
    for (const from of froms) {
      const player = createPlayer(...from);
      operate(player, ObjectIds.STAIRS_50, stairs);
      assert.deepEqual(tileOf(player), landing, `stairs at ${stairs} from ${from}`);
    }
  }
});

test("Agility Pyramid: jump gaps and low walls go straight over, never along (rsprox 2932, 1757)", () => {
  const crossings = [
    [ObjectIds.GAP_17, [3356, 2847, 2], [3357, 2846, 2], [3357, 2849, 2]],
    [ObjectIds.GAP_17, [3364, 2833, 2], [3366, 2834, 2], [3363, 2834, 2]],
    [ObjectIds.GAP_17, [3040, 4697, 2], [3041, 4696, 2], [3041, 4699, 2]],
    [ObjectIds.GAP_17, [3046, 4697, 3], [3046, 4699, 3], [3046, 4696, 3]],
    [ObjectIds.LOW_WALL_3, [3354, 2849, 1, 1], [3355, 2848, 1], [3355, 2850, 1]],
    [ObjectIds.LOW_WALL_3, [3370, 2833, 2, 2], [3371, 2834, 2], [3369, 2834, 2]],
  ];
  for (const [object, [x, y, z, face = 0], from, to] of crossings) {
    const player = createPlayer(...from);
    const loc = gameObject(object, x, y, z, face);
    hooks.click.get(object)({ player, object: loc, objectId: object, clickType: 1, location: { x, y, z } });
    for (let ticks = 0; player.getAttribute("agility.obstacle") != null; ticks++) {
      assert.ok(ticks < 20);
      tick();
    }
    assert.deepEqual(tileOf(player), to, `${object} at ${x},${y} from ${from}`);
  }
});

test("the Ice Troll King's lair's rope bridges: a step onto the end, a three-tile gap jump and a step off, both ways, with no level, XP or message (rsprox 3026 ticks 2917, 2291, 2440)", () => {
  for (const [objectId, objectTile, from, to, off] of [
    [21317, [2385, 10260, 1], [2384, 10259, 1], [2385, 10263], [2385, 10264, 1]],
    [21316, [2385, 10263, 1], [2385, 10266, 1], [2385, 10260], [2385, 10259, 1]],
    [21318, [2397, 10258, 1], [2398, 10258, 1], [2394, 10258], [2393, 10258, 1]],
    [21319, [2394, 10258, 1], [2393, 10258, 1], [2397, 10258], [2398, 10258, 1]],
  ]) {
    const player = createPlayer(...from, 1);
    const moves = [];
    const setForceMovement = player.setForceMovement;
    player.setForceMovement = (value) => {
      if (value) {
        const end = value.getEnd();
        moves.push({ to: [player.getLocation().getX() + end.getX(), player.getLocation().getY() + end.getY()], cycles: [value.getSpeed(), value.getReverseSpeed()] });
      }
      return setForceMovement(value);
    };
    const ticks = timeline(player, objectId, objectTile);
    assert.deepEqual(moves.map((move) => move.to), [to], `${objectId}: one exact move across the gap`);
    assert.deepEqual(moves[0].cycles, [53, 85], "exactmove delay1 53, delay2 85");
    const jumps = ticksWith(ticks, (entry) => entry.animations.includes(3067));
    assert.deepEqual(jumps, [1], `${objectId}: agility_pyramid_gap_jump the tick after stepping onto the bridge end`);
    assert.deepEqual(ticks[1].sounds, [2465], "synth 2465 with the jump");
    assert.deepEqual(tileOf(player), off, `${objectId}: steps off the far end`);
    assert.equal(player.state.xp, 0);
    assert.deepEqual(player.state.messages, []);
  }
});

test("Agility Pyramid: the lap counts at the doorway whatever order the floors' obstacles came in", () => {
  const player = createPlayer(3354, 2830, 0);
  operate(player, ObjectIds.STAIRS_50, [3354, 2831, 0]);
  operate(player, ObjectIds.LOW_WALL_3, [3354, 2849, 1]);
  operate(player, ObjectIds.LEDGE_9, [3362, 2831, 1]);
  player.setLocation(new Location(3045, 4697, 3));
  operate(player, ObjectIds.DOORWAY_15, [3045, 4696, 3]);
  assert.ok(player.state.messages.some((message) => message.startsWith("Your Agility Pyramid lap count is")));
  assert.equal(player.state.scripts.at(-1)[0], END_LAP);
});

test("Agility Pyramid blocks slide out over two ticks, wait two, and slide back: every 15 ticks on floor 1, 13 on floor 3 (rsprox 2932, 1757)", () => {
  const { BLOCKS, offsetAt } = require("../plugins/areas/AgilityPyramid.plugin")._test;
  const [east, north] = BLOCKS;
  const cycle = (block) => Array.from({ length: block.period }, (_, tick) => offsetAt(block, tick));
  assert.deepEqual(cycle(east), [1, 2, 2, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(cycle(north), [1, 2, 2, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([east.npc, east.home, east.dir], [5788, [3372, 2847, 1], [1, 0]]);
  assert.deepEqual([north.npc, north.home, north.dir], [5787, [3366, 2845, 3], [0, 1]]);
});

test("course pipes replay the squeeze with every crawl", () => {
  const SQUEEZE_PIPE = 749; // human_doublepipesqueeze: both hands empty
  const pipes = [
    ["gnome", ObjectIds.OBSTACLE_PIPE_10, { x: 2484, y: 3430, z: 0 }],
    ["wilderness", ObjectIds.OBSTACLE_PIPE_9, { x: 3004, y: 3937, z: 0 }],
    ["werewolf", 11657, { x: 3538, y: 9904, z: 0 }],
  ];
  for (const [key, object, pos] of pipes) {
    const course = COURSES.find((entry) => entry.key === key);
    const obstacle = course.obstacles.find((entry) => entry.object === object);
    const steps = typeof obstacle.steps === "function" ? obstacle.steps({ player: null, obj: pos, pos }) : obstacle.steps;
    const moves = steps.filter((step) => step.move);
    assert.ok(moves.length >= 2, `${key}: the pipe is crawled in two halves`);
    for (const move of moves) assert.equal(move.anim, SQUEEZE_PIPE, `${key}: the crawl to ${move.move} squeezes`);
  }
  // rsprox 449-461: the Wilderness pipe skips unseen from 3940 to 3947 between its halves.
  const wildy = COURSES.find((entry) => entry.key === "wilderness").obstacles.find((entry) => entry.object === ObjectIds.OBSTACLE_PIPE_9);
  const route = wildy.steps({ player: null, obj: null, pos: { x: 3004, y: 3937, z: 0 } }).filter((step) => step.move || step.tele).map((step) => (step.move ?? step.tele)[1]);
  assert.deepEqual(route, [3940, 3947, 3950]);

  // rsprox 449 sends SEQUENCE 749 exactly twice, on the two crawl ticks; the unseen middle tick
  // has no sequence.
  const steps = wildy.steps({ player: null, obj: null, pos: { x: 3004, y: 3937, z: 0 } });
  assert.equal(steps.filter((step) => step.anim === SQUEEZE_PIPE).length, 2);
  const gap = steps.findIndex((step) => step.tele);
  assert.notEqual(gap, -1);
  assert.equal(steps[gap + 1].anim, undefined, "no third sequence on the unseen tick");

  // rsprox 449: each crawl's 30-cycle sequence delay and its exact-move start are the same cycle,
  // so the client's native hand-override gate empties the hands exactly as the crawl begins.
  for (const move of steps.filter((step) => step.anim === SQUEEZE_PIPE)) {
    assert.equal(move.delay, 30);
    assert.deepEqual(move.speed, [30, 126]);
  }
});

test("Wilderness ridge door: opening the south door and the north gates swaps the captured locs for two ticks (rsprox 449/450)", () => {
  const { RIDGE, openRidgeDoor, openRidgeGates } = require("../plugins/skills/agility/shortcuts/Wilderness.Agility")._test;
  const events = [];
  const placed = new Map();
  const key = (id, tile) => `${id}:${tile[0]},${tile[1]},${tile[2]}`;
  const place = (id, tile) => placed.set(key(id, tile), {
    getId: () => id,
    getLocation: () => new Location(tile[0], tile[1], tile[2]),
  });
  place(RIDGE.door, RIDGE.doorTile);
  place(RIDGE.gateLeft, RIDGE.gateLeftTile);
  place(RIDGE.gateRight, RIDGE.gateRightTile);
  const core = {
    Location,
    GameObject: class {
      constructor(id, location, type, face) { this.id = id; this.location = location; this.face = face; }
      getId() { return this.id; }
      getLocation() { return this.location; }
    },
    MapObjects: { get: (id, location) => placed.get(key(id, [location.getX(), location.getY(), location.getZ()])) ?? null },
    ObjectManager: {
      register: (object) => events.push(["register", object.getId()]),
      deregister: (object) => events.push(["deregister", object.getId()]),
    },
    Task: class { constructor(delay, key) { this.delay = delay; this.key = key; } stop() { this.stopped = true; } },
    TaskManager: { submit: (task) => events.push(["task", task]) },
    Sound: class { constructor(id) { this.id = id; } },
    Sounds: { sendSound: (player, sound) => events.push(["sound", sound.id]) },
  };
  const context = { core, player: { getPrivateArea: () => null } };

  assert.equal(openRidgeDoor(context), true);
  assert.deepEqual(events.slice(0, 4), [
    ["deregister", RIDGE.door], ["register", RIDGE.invisWall], ["register", RIDGE.prisonDoorOpen], ["sound", 62],
  ]);
  assert.equal(events[4][0], "task");
  const doorTask = events[4][1];
  assert.equal(doorTask.delay, 2);
  events.length = 0;
  doorTask.execute();
  assert.deepEqual(events, [
    ["deregister", RIDGE.invisWall], ["deregister", RIDGE.prisonDoorOpen], ["register", RIDGE.door],
  ]);

  events.length = 0;
  assert.equal(openRidgeGates(context), true);
  assert.deepEqual(events.filter(([kind]) => kind !== "task"), [
    ["deregister", RIDGE.gateLeft], ["deregister", RIDGE.gateRight],
    ["register", RIDGE.invisWall], ["register", RIDGE.invisWall],
    ["register", RIDGE.gateOpenLeft], ["register", RIDGE.gateOpenRight], ["sound", 62],
  ]);

  // A missing gate leaf leaves every closed loc in place: no partial swap.
  placed.delete(key(RIDGE.gateRight, RIDGE.gateRightTile));
  events.length = 0;
  assert.equal(openRidgeGates(context), false);
  assert.deepEqual(events, []);

  const enter = require("../plugins/skills/agility/shortcuts/Wilderness.Agility").wildernessRidgeIn();
  assert.deepEqual(enter.end, { spam: RIDGE.endIn });
  assert.deepEqual(enter.steps[0], { msg: { spam: RIDGE.start } });
  assert.deepEqual(enter.steps[2], { walk: [[2998, 3930]] });
  assert.deepEqual(enter.steps[4], { walk: [[2998, 3931]], arrive: true });
  const leave = require("../plugins/skills/agility/shortcuts/Wilderness.Agility").wildernessRidgeOut();
  assert.equal(leave.end, undefined, 'the early exit line has no completion duplicate');
  assert.deepEqual(leave.steps[2], { walk: [[2998, 3918]] });
  assert.deepEqual(leave.steps[4], { msg: { spam: RIDGE.endOut } });
  assert.deepEqual(leave.steps.at(-1), { walk: [[2998, 3916]], tilesPerTick: 2, arrive: true, traversalType: 1 });
});

test("as captured (rsprox 449 ticks 15-32, 451 ticks 31-47): the ridge door opens as the player steps in, the north gates as they step out", () => {
  const { RIDGE } = require("../plugins/skills/agility/shortcuts/Wilderness.Agility")._test;
  const core = agilityApi.core;
  const saved = { register: core.ObjectManager.register, deregister: core.ObjectManager.deregister, get: core.MapObjects.get, submit: core.TaskManager.submit };
  const placed = new Map();
  const key = (id, x, y, z) => `${id}:${x},${y},${z}`;
  for (const [id, [x, y, z]] of [[RIDGE.door, RIDGE.doorTile], [RIDGE.gateLeft, RIDGE.gateLeftTile], [RIDGE.gateRight, RIDGE.gateRightTile]]) {
    placed.set(key(id, x, y, z), gameObject(id, x, y, z));
  }
  const swaps = [];
  core.ObjectManager.register = (object) => swaps.push(["add", object.getId()]);
  core.ObjectManager.deregister = (object) => swaps.push(["del", object.getId()]);
  core.MapObjects.get = (id, at) => placed.get(key(id, at.getX(), at.getY(), at.getZ())) ?? null;
  core.TaskManager.submit = (task) => taskManager.submit(task);
  try {
    const player = createPlayer(2998, 3915, 0, 52);
    const rows = [];
    let seen = 0;
    const record = () => {
      rows.push({ tile: tileOf(player).slice(0, 2).join(","), messages: player.state.messages.splice(0), swaps: swaps.slice(seen) });
      seen = swaps.length;
    };
    const object = gameObject(RIDGE.door, ...RIDGE.doorTile);
    const route = { player, object, objectId: RIDGE.door, clickType: 1, destination: null };
    hooks.route.forEach((handler) => handler(route));
    assert.deepEqual([route.destination.x, route.destination.y], [2998, 3916]);
    player.setLocation(new Location(2998, 3916, 0));
    hooks.click.get(RIDGE.door)({ player, object, objectId: RIDGE.door, clickType: 1, location: { x: 2998, y: 3917, z: 0 } });
    record();
    while (player.getAttribute("agility.obstacle") != null) {
      assert.ok(rows.length < 40, "the ridge never finished");
      tick();
      record();
    }
    // Live tick 16: the start message, the door swap and the first step onto the door tile together.
    assert.deepEqual(rows[0], {
      tile: "2998,3917",
      messages: [RIDGE.start],
      swaps: [["del", RIDGE.door], ["add", RIDGE.invisWall], ["add", RIDGE.prisonDoorOpen]],
    });
    // A tile a tick to 2998,3930 (live ticks 17-29), the door back two ticks after it opened (tick 18).
    for (let index = 1; index <= 13; index++) assert.equal(rows[index].tile, `2998,${3917 + index}`, `tick ${index}`);
    assert.deepEqual(rows[2].swaps, [["del", RIDGE.invisWall], ["del", RIDGE.prisonDoorOpen], ["add", RIDGE.door]]);
    // Live tick 30: the north gates swap as the player steps through them, with the end message.
    const last = rows.at(-1);
    assert.equal(rows.length, 15);
    assert.equal(last.tile, "2998,3931");
    assert.deepEqual(last.messages, [RIDGE.endIn]);
    assert.deepEqual(last.swaps, [
      ["del", RIDGE.gateLeft], ["del", RIDGE.gateRight],
      ["add", RIDGE.invisWall], ["add", RIDGE.invisWall],
      ["add", RIDGE.gateOpenLeft], ["add", RIDGE.gateOpenRight],
    ]);
    // ... and are back two ticks later (live tick 32).
    tick();
    tick();
    assert.deepEqual(swaps.slice(seen), [
      ["del", RIDGE.invisWall], ["del", RIDGE.invisWall], ["del", RIDGE.gateOpenLeft], ["del", RIDGE.gateOpenRight],
      ["add", RIDGE.gateLeft], ["add", RIDGE.gateRight],
    ]);
  } finally {
    core.ObjectManager.register = saved.register;
    core.ObjectManager.deregister = saved.deregister;
    core.MapObjects.get = saved.get;
    core.TaskManager.submit = saved.submit;
  }
});

test("Fossil Island sea-floor obstacles and holes each give 4.5 Agility XP (Wiki: Underwater Agility and Thieving)", () => {
  const obstacles = [
    [30962, [3758, 10260, 1], [3757, 10260, 1], 3759],
    [30962, [3726, 10245, 1], [3725, 10245, 1], 3727],
    [30962, [3824, 10264, 1], [3825, 10264, 1], 3823],
    [30964, [3754, 10244, 1], [3754, 10243, 1], null],
    [30964, [3808, 10253, 1], [3807, 10253, 1], 3809],
  ];
  for (const [object, at, from, landingX] of obstacles) {
    const player = createPlayer(...from);
    operate(player, object, at);
    assert.equal(player.state.xp, 4.5, `${object} at ${at}`);
    if (landingX != null) assert.equal(tileOf(player)[0], landingX, `${object} at ${at} crosses`);
  }
  const hole = createPlayer(3754, 10243, 1);
  operate(hole, 30966, [3754, 10241, 1]);
  assert.equal(hole.state.xp, 4.5);
  assert.deepEqual(tileOf(hole), [3779, 10241, 1]);
});
test("the Tree Gnome Village crumbled wall shows its rubble message box and crosses on its continue", () => {
  // rsprox captures local 1001800, 1001802, 1002235 (rev 242).
  const player = createPlayer(2509, 3251, 0);
  const chains = [];
  let resets = 0;
  player.getDialogueManager = () => ({ startDialogues: (chain) => chains.push(chain), reset: () => { resets++; } });
  const removals = [];
  const sender = player.getPacketSender();
  player.getPacketSender = () => ({ ...sender, sendInterfaceRemoval: () => removals.push(true) });

  operate(player, 2185, [2509, 3253, 0]);
  assert.deepEqual(tileOf(player), [2509, 3252, 0], "the player waits at the near end");
  assert.equal(player.getAttribute("agility.obstacle") == null, true, "nothing plays until the box is continued");
  assert.equal(chains.length, 1);
  const dialogues = chains[0].getDialogues();
  // The captured box text breaks the line where live does; the chat copy (sendBoxChatLine) joins it with a space.
  assert.equal(dialogues.get(0).getText(), "The wall has been reduced to rubble. It should be possible to climb<br>over the remains...");
  assert.equal(player.state.animations.length, 0);

  dialogues.get(1).send(player);
  assert.equal(resets, 1);
  assert.equal(removals.length, 1, "the continue closes the box");
  const move = player.getForceMovement();
  assert.equal(move != null, true, "the exact move starts on the continue");
  assert.equal(move.getSpeed(), 30);
  assert.equal(move.getReverseSpeed(), 100);
  assert.deepEqual(player.state.animations, [840], "human_walk_crumbledwall");
  assert.deepEqual(player.state.sounds, [], "no sound");
  let ticks = 0;
  while (player.getAttribute("agility.obstacle") != null && ticks < 10) { tick(); ticks++; }
  assert.equal(ticks, 2, "free 2 ticks after the continue");
  assert.deepEqual(tileOf(player), [2509, 3254, 0]);
  assert.deepEqual(player.state.animations, [840], "the climb is not reset");
});

test("the crumbled wall's continue counts only while the player is still at the wall", () => {
  const player = createPlayer(2509, 3251, 0);
  const chains = [];
  player.getDialogueManager = () => ({ startDialogues: (chain) => chains.push(chain), reset() {} });
  const sender = player.getPacketSender();
  player.getPacketSender = () => ({ ...sender, sendInterfaceRemoval() {} });
  operate(player, 2185, [2509, 3253, 0]);
  assert.equal(chains.length, 1);
  player.setLocation(new Location(2509, 3240, 0));
  chains[0].getDialogues().get(1).send(player);
  assert.equal(player.getAttribute("agility.obstacle") == null, true, "no crossing starts");
  assert.deepEqual(tileOf(player), [2509, 3240, 0]);
});

test("a confirm entry needs a mesbox", () => {
  assert.throws(() => build({ name: "x", object: 1, level: 1, confirm: "go", steps: [] }, 0), /confirm needs a mesbox/);
});

// The older tests above use local fake hooks. This final test exercises the actual loader,
// equipment producer, cache map, object-action listener and World task phases.
test("Broken Raft checks the grapple requirements on both approaches", async (t) => {
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { Inventory } = require("../dist/game/model/container/impl/Inventory");
  const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
  const { EquipmentRequirements } = require("../dist/game/model/equipment/EquipmentRequirements");
  const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
  const core = PluginManager.getCoreApi();
  const oldBots = process.env.DISABLE_PLAYER_BOTS, oldSubmit = core.TaskManager.submit, oldError = console.error;
  const ownedTasks = new Set(), actors = [], errors = [], rolls = new Map(), rollLevels = new Map();
  let started = false;
  process.env.DISABLE_PLAYER_BOTS = "1";
  t.after(() => {
    try {
      for (const p of actors) {
        const task = p.getAttribute("agility.obstacle");
        if (task?.isRunning()) task.stop();
        if (p.isRegistered()) core.World.getPlayers().removes(p);
      }
      if (started) PluginManager.emitServerShutdown({});
      for (const task of ownedTasks) if (task.isRunning()) task.stop();
      core.World.process();
      assert.ok([...ownedTasks].every((task) => !task.isRunning()), "fixture-owned tasks stop");
      assert.deepEqual(errors, [], "no hidden plugin or teardown errors");
    } finally {
      core.TaskManager.submit = oldSubmit; console.error = oldError;
      if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS; else process.env.DISABLE_PLAYER_BOTS = oldBots;
    }
  });
  core.TaskManager.submit = function (...args) { if (args[0]) ownedTasks.add(args[0]); return oldSubmit.apply(this, args); };
  console.error = (...args) => { errors.push(args.map(String).join(" ")); return oldError.apply(console, args); };
  core.ObjectDefinition.init(); core.RegionManager.init();
  PluginManager.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  assert.ok(PluginManager.loadedPlugins.includes("Agility"), "real Agility plugin is registered");
  assert.equal(core.WorldDefinition.isMembersWorld(), true);
  PluginManager.createApi("RaftFixture").onCustomEvent("agility:roll", ({ player, objectId }) => {
    if (objectId !== 17068) return;
    rolls.set(player, (rolls.get(player) ?? 0) + 1);
    const sm = player.getSkillManager();
    rollLevels.set(player, [Skill.AGILITY, Skill.STRENGTH, Skill.RANGED].map((skill) => ({
      current: sm.getCurrentLevel(skill), base: sm.getMaxLevel(skill), xp: sm.getExperience(skill),
    })));
  });
  PluginManager.emitServerStartup({}); started = true;
  const { World, RegionManager, MapObjects, Item, Equipment } = core;
  const raftTile = new Location(3252, 3179, 0);
  RegionManager.loadMapFiles(raftTile.getX(), raftTile.getY());
  const raft = MapObjects.get(17068, raftTile, null);
  assert.ok(raft, "the active map contains the actual Broken Raft object");
  const raftDef = raft.getDefinition();
  assert.equal(raftDef.getName(), "Broken Raft");
  assert.equal(raftDef.getInteractions()[0], "Grapple");
  const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {} });
  function actor(name, tile, agility, strength, ranged, geared, baseLevels) {
    const player = new Player(new PlayerSession(channel())); actors.push(player);
    player.setUsername(name); player.setLongUsername(core.Misc.stringToLongBigInt(name));
    player.setAttribute("bot-skip-persistence", true); player.setLocation(new Location(...tile));
    assert.equal(RegionManager.blocked(player.getLocation(), null), false, "approach tile is walkable in the active map");
    assert.equal(World.getPlayers().add(player), true); player.needsPlacement = false;
    const sm = player.getSkillManager();
    for (const [skill, base] of [[Skill.AGILITY, baseLevels.agility], [Skill.STRENGTH, baseLevels.strength], [Skill.RANGED, baseLevels.ranged]]) {
      sm.setExperiences(skill, core.SkillManager.getExperienceForLevel(base), false);
      sm.setMaxLevel(skill, base); sm.setCurrentLevels(skill, base);
    }
    if (geared) {
      for (const id of [9174, 9419]) {
        player.getInventory().add(new Item(id, 1), true);
        const slot = player.getInventory().getItems().findIndex((item) => item.getId() === id);
        assert.ok(slot >= 0, "real item is present before equipment action");
        const definition = core.ItemDefinition.forId(id);
        assert.ok(definition, "active item definition exists");
        assert.equal(EquipmentRequirements.getUnmet(player, definition), null, "equipment is legal at base levels");
        EquipPacketListener.equip(player, id, slot, Inventory.INTERFACE_ID);
      }
      assert.equal(player.getEquipment().getItems()[Equipment.WEAPON_SLOT].getId(), 9174, "bronze crossbow was actually equipped");
      assert.equal(player.getEquipment().getItems()[Equipment.AMMUNITION_SLOT].getId(), 9419, "mith grapple was actually equipped");
    }
    for (const [skill, desired, base] of [[Skill.AGILITY, agility, baseLevels.agility],
      [Skill.STRENGTH, strength, baseLevels.strength], [Skill.RANGED, ranged, baseLevels.ranged]]) {
      if (desired > base) sm.increaseCurrentLevel(skill, desired - base, desired);
      else sm.setCurrentLevels(skill, desired);
      assert.equal(sm.getMaxLevel(skill), base);
      assert.equal(sm.getCurrentLevel(skill), desired);
      assert.equal(sm.getExperience(skill), core.SkillManager.getExperienceForLevel(base));
    }
    return player;
  }
  async function check(name, tile, agility, strength, ranged, geared, accepted, options = {}) {
    const baseLevels = { agility: options.baseAgility ?? agility, strength: options.baseStrength ?? 19, ranged: options.baseRanged ?? 37 };
    const p = actor(name, tile, agility, strength, ranged, geared, baseLevels), messages = [];
    const send = p.sendMessage.bind(p);
    p.sendMessage = (message, ...args) => { messages.push(String(message)); return send(message, ...args); };
    try {
    assert.deepEqual([p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()], tile, "actor starts on the intended map-derived approach");
    assert.equal(p.getAttribute("agility.obstacle") == null, true, "no earlier obstacle");
    assert.equal(p.getMovementQueue().isMovementBlocked(), false, "movement starts unlocked");
    const snapshot = () => ({ tile: [p.getLocation().getX(), p.getLocation().getY(), p.getLocation().getZ()],
      xp: p.getSkillManager().getExperience(Skill.AGILITY), hp: p.getHitpoints(),
      inventory: p.getInventory().getItems().map((item) => [item.getId(), item.getAmount()]),
      equipment: p.getEquipment().getItems().map((item) => [item.getId(), item.getAmount()]) });
    const before = snapshot();
    const sourceRefusal = () => messages.some((message) => /^You need (?:an? (?:Agility|Strength|Ranged) level of at least |a crossbow equipped)/.test(message));
    new ObjectActionPacketListener().executeAction(p, 17068, raftTile.getX(), raftTile.getY(), 1);
    for (let tick = 0; tick < 30 && !sourceRefusal() && !p.getAttribute("agility.obstacle"); tick++) World.process();
    const obstacle = p.getAttribute("agility.obstacle");
    const sm = p.getSkillManager();
    assert.equal(sm.getCurrentLevel(Skill.AGILITY), agility, "Agility at dispatch outcome");
    assert.equal(sm.getCurrentLevel(Skill.STRENGTH), strength, "Strength at dispatch outcome");
    assert.equal(sm.getCurrentLevel(Skill.RANGED), ranged, "Ranged at dispatch outcome");
    assert.equal(sm.getMaxLevel(Skill.AGILITY), baseLevels.agility);
    assert.equal(sm.getMaxLevel(Skill.STRENGTH), baseLevels.strength);
    assert.equal(sm.getMaxLevel(Skill.RANGED), baseLevels.ranged);
    if (accepted) {
      const expected = [[Skill.AGILITY, agility, baseLevels.agility], [Skill.STRENGTH, strength, baseLevels.strength],
        [Skill.RANGED, ranged, baseLevels.ranged]].map(([skill, current, base]) => ({
        current, base, xp: core.SkillManager.getExperienceForLevel(base),
      }));
      assert.deepEqual(rollLevels.get(p), expected, "current levels, base levels and XP at the actual agility roll");
      assert.ok(obstacle?.isRunning(), "valid requirements start the real obstacle task");
      assert.equal(rolls.get(p), 1, "the actual agility attempt was reached exactly once");
      assert.equal(p.getMovementQueue().isMovementBlocked(), true, "the obstacle owns movement");
      obstacle.stop(); // Immediate initial steps may already have run; stop the remaining crossing.
      assert.equal(p.getAttribute("agility.obstacle"), null);
      assert.equal(p.getMovementQueue().isMovementBlocked(), false, "stopping releases movement");
      assert.equal(p.getForceMovement() == null, true, "stopping leaves no forced movement");
    } else {
      assert.equal(rolls.get(p) ?? 0, 0, "refusal occurs before an agility attempt");
      assert.equal(obstacle == null, true, "refusal does not start an obstacle");
      assert.equal(sourceRefusal(), true, "the existing shortcut consumer reported a requirements refusal");
      if (options.refusal) assert.ok(messages.includes(options.refusal), "the expected skill is named in the refusal");
      assert.equal(p.getMovementQueue().isMovementBlocked(), false, "refusal leaves movement unlocked");
      assert.deepEqual(snapshot(), before, "refusal conserves position, XP, hitpoints and items");
    }
    assert.equal(p.isRegistered(), true); assert.deepEqual(errors, []);
    } finally {
      const task = p.getAttribute("agility.obstacle");
      if (task?.isRunning()) task.stop();
      if (p.isRegistered()) World.getPlayers().removes(p);
    }
  }
  // Approaches come from the existing map-derived server row; no destination or crossing is asserted.
  // The two banks the crossing runs between (rsprox 347); the barehanded way is the raft's Jump-to (river-lum-raft.test.cjs).
  const west = [3246, 3179, 0], east = [3259, 3179, 0];
  await t.test("west exact grapple thresholds", () => check("raftgoodw", west, 8, 19, 37, true, true));
  await t.test("below Agility threshold", () => check("raftagilo", west, 7, 19, 37, true, false));
  await t.test("missing grapple gear", () => check("raftnogear", west, 8, 19, 37, false, false));
  await t.test("west below Strength", () => check("raftweakw", west, 8, 18, 37, true, false,
    { refusal: "You need a Strength level of at least 19 to attempt this." }));
  await t.test("east below Ranged", () => check("raftrangee", east, 8, 19, 36, true, false,
    { refusal: "You need a Ranged level of at least 37 to attempt this." }));
  await t.test("east exact grapple thresholds", () => check("raftgoode", east, 8, 19, 37, true, true));
  await t.test("barehanded below 48", () => check("raftbarelo", west, 47, 1, 1, false, false));
  await t.test("Grapple at 48 Agility without the gear", () => check("raftbareok", east, 48, 1, 1, false, false,
    { refusal: "You need a Strength level of at least 19 to attempt this." }));
  await t.test("Agility boosted above base reaches the grapple requirement", () =>
    check("raftboostag", west, 8, 19, 37, true, true, { baseAgility: 7 }));
  await t.test("Strength boosted above base reaches the grapple requirement", () =>
    check("raftboostst", east, 8, 19, 37, true, true, { baseStrength: 18 }));
  await t.test("Ranged boosted above base reaches the grapple requirement", () =>
    check("raftboostra", west, 8, 19, 37, true, true, { baseRanged: 36 }));
});
