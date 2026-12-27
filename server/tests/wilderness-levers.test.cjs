// Run after `yarn build`: node --test tests/wilderness-levers.test.cjs
// The Wilderness teleport levers as rsprox captures of live OSRS show them (docs/wilderness-levers.md).
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
const freeToAct = require("./free-to-act.cjs");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { ObjectManager } = require("../dist/game/entity/impl/object/ObjectManager");
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { RegionManager } = require("../dist/game/collision/RegionManager");

const Levers = require("../plugins/objects/Levers.plugin");

let core;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  ObjectDefinition.init();
  RegionManager.init();
  core = PluginManager.getCoreApi();
});

const loc = (name) => CacheDefinitions.getLocId(name);
const varbit = (name) => CacheDefinitions.getVarbitId(name);

/** Registers the plugin against a fake api, keeping its hooks and the tasks it submits. */
function harness({ diaryComplete = false, teleportSpy = () => {} } = {}) {
  const hooks = {};
  const tasks = [];
  const persisted = [];
  const api = {
    // Static methods do not spread: inherit the real ones (onTeleporting), stubbing the checks and the plain teleport.
    core: { ...core, TeleportHandler: Object.assign(Object.create(core.TeleportHandler), { checkReqs: () => true, teleport: teleportSpy }) },
    // As TaskManager.submit: an immediate task runs once on the tick it is submitted.
    getTaskManager: () => ({ submit: (task) => { task.setRunning(true); if (task.isImmediate()) task.execute(); tasks.push(task); } }),
    persistAttribute: (key, value) => persisted.push([key, value]),
    onObjectInteraction: (name, actions) => { hooks[name] = actions; },
    onPlayerLogin: (handler) => { hooks.login = handler; },
    onCustomEvent: (name, handler) => { hooks[name] = handler; },
    diaryTasks: [],
    emitCustomEvent: (name, request) => {
      if (name === "diary:task") api.diaryTasks.push([request.player, request.diary, request.task]);
      if (name === "diary:is-complete" && request.diary === "wilderness" && request.tier === "easy") {
        request.complete = diaryComplete;
      }
    },
  };
  Levers.register(api);
  return { hooks, tasks, persisted, diaryTasks: api.diaryTasks };
}

function player(varbits = {}) {
  const attributes = new Map();
  const sent = new Map(Object.entries(varbits).map(([id, value]) => [Number(id), value]));
  const log = [];
  let tick = 0;
  let location = new core.Location(3153, 3922, 0);
  const self = {
    log,
    sent,
    setTick: (value) => { tick = value; },
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    isRegistered: () => true,
    hitpoints: 10,
    getHitpoints: () => self.hitpoints,
    getLocation: () => location,
    setLocation: (to) => { location = to; },
    moveTo: (to) => { location = to; log.push([tick, "tele", to.getX(), to.getY()]); },
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; }, resetFollow() {} }),
    getForceMovement: () => null,
    setForceMovement() {},
    getSkillAnimation: () => -1,
    setSkillAnimation() {},
    // The teleport's hold (TeleportHandler.onTeleporting, untargetable, teleporting).
    area: null,
    getPrivateArea: () => self.area,
    untargetable: false,
    teleporting: false,
    combatResets: 0,
    setUntargetable: (value) => { self.untargetable = value; },
    isUntargetable: () => self.untargetable,
    setTeleporting: (value) => { self.teleporting = value; },
    getSkillManager: () => ({ stopSkillable() {} }),
    getIndex: () => 1,
    interactionCleared() {},
    getCombat: () => ({ reset: () => { self.combatResets++; } }),
    getUpdateFlag: () => ({ flag() {} }),
    performAnimation: (animation) => log.push([tick, "anim", animation.getId()]),
    performGraphic: (graphic) => log.push([tick, "gfx", graphic.getId()]),
    sendMessage: (message) => log.push([tick, "msg", message]),
    setPositionToFace() {},
    getDialogueManager: () => ({ startDialogues: (builder) => { self.dialogue = builder; } }),
    getPacketSender: () => ({
      getVarbit: (id) => sent.get(id) ?? 0,
      getVarp: () => 0,
      sendVarbit: (id, value) => { sent.set(id, value); log.push([tick, "varbit", id, value]); },
      sendSoundEffect: (id) => log.push([tick, "sound", id]),
      sendTypedMessage: (type, text) => log.push([tick, type === core.ChatType.SPAM ? "spam" : `chat${type}`, text]),
      sendInterfaceRemoval() {},
    }),
  };
  return freeToAct(self);
}

/** Clicks `option` on the lever loc `name` at (x, y), a wall decoration of `shape` and `face`. */
function use(h, who, name, option, x, y, shape = 4, face = 0) {
  const objectId = loc(name);
  const definition = ObjectDefinition.forPlayer(objectId, who);
  const clickType = definition.getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${name} shows ${option}`);
  const object = mapLever(objectId, x, y)
    ?? new core.GameObject(objectId, new core.Location(x, y, 0), shape, face, null);
  return h.hooks.Lever[option]({ player: who, objectId, object, definition, clickType, location: { x, y, z: 0 } });
}

/** The cache map's own lever at (x, y), as a click hands it over, or null where there is none. */
function mapLever(objectId, x, y) {
  RegionManager.loadMapFiles(x, y, true);
  return MapObjects.get(objectId, new core.Location(x, y, 0), null) ?? null;
}

/** The loc ids MapObjects (clipping, later clicks) holds on (x, y) in a wall-decoration shape. */
function locsAt(x, y, shape) {
  return (MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? []).filter((o) => o.getType() === shape).map((o) => o.getId());
}

/**
 * Runs the submitted tasks one tick at a time, the handler's own tick being 0. A task submitted
 * during a tick first runs on the next, as TaskManager does. `afterTick` sees each tick's end.
 */
function runTicks(h, who, ticks, afterTick = () => {}) {
  for (let tick = 1; tick <= ticks; tick++) {
    who.setTick(tick);
    for (const task of [...h.tasks]) if (task.isRunning()) task.execute();
    afterTick(tick);
  }
}

test("register persists the warning choice and wires the levers' options by name", () => {
  const h = harness();
  assert.deepEqual(h.persisted, [["levers:skip-wilderness-warning", false]]);
  assert.deepEqual(Object.keys(h.hooks.Lever).sort(), ["Ardougne", "Edgeville", "Pull"]);
  assert.equal(typeof h.hooks["lever:teleport"], "function", "the plain lever:teleport event stays");
});

test("the Deserted Keep lever's Pull goes to East Ardougne, as recording 1444", () => {
  const h = harness();
  const who = player();
  assert.equal(use(h, who, "wildoutlever", "Pull", 3153, 3923), true);
  runTicks(h, who, 8);
  assert.deepEqual(who.log.filter((entry) => entry[1] === "tele"), [[6, "tele", 2562, 3311]]);
  assert.deepEqual(who.log.filter((entry) => entry[1] === "msg").map((entry) => entry[2]),
    ["You pull the lever...", "... and teleport out of the Wilderness."]);
});

test("a pull plays the captured sequence: pull, the lever's click, the cast, landing three ticks later", () => {
  const h = harness();
  const who = player();
  use(h, who, "magearena_lever_to_cellar", "Pull", 3090, 3956);
  runTicks(h, who, 8);
  const busy = varbit("busy");
  const at = (kind, value) => who.log.find((entry) => entry[1] === kind && (value === undefined || entry[2] === value))?.[0];
  assert.equal(at("anim", CacheDefinitions.getSeqId("macro_lever_switch_down")), 1, "pull a tick after arrival");
  assert.equal(at("msg", "You pull the lever..."), 1);
  assert.ok(who.log.some((entry) => entry[0] === 1 && entry[1] === "varbit" && entry[2] === busy && entry[3] === 1));
  assert.equal(at("sound", 2400), 2, "the lever clicks a tick later");
  assert.equal(at("anim", CacheDefinitions.getSeqId("human_castteleport")), 3, "the cast a tick after that");
  assert.equal(at("gfx", CacheDefinitions.getSpotanimId("teleport_casting")), 3);
  assert.equal(at("sound", 200), 3);
  assert.deepEqual(who.log.find((entry) => entry[1] === "tele"), [6, "tele", 2539, 4712]);
  assert.equal(at("msg", "... and teleport into the mage's cave."), 6);
  assert.ok(who.log.some((entry) => entry[0] === 6 && entry[1] === "varbit" && entry[2] === busy && entry[3] === 0));
});

// Recordings 224/01444.txt (Edgeville and Keep levers), 224/01487.txt, 226/01630.txt and
// 233/00454.txt (the bank pair): the lever's down loc a tick after the pull, as its click
// sounds, and the lever back up four ticks later, as the player lands.
for (const [name, down, x, y, shape, face] of [
  ["edgeville_wildy_lever", "ikov_leverdown", 3090, 3475, 4, 0],
  ["wildinlever", "ikov_leverdown", 2561, 3311, 4, 0],
  ["wildoutlever", "ikov_leverdown", 3153, 3923, 5, 0],
  ["magearena_lever_to_cellar", "magearena_lever_down", 3090, 3956, 4, 0],
  ["magearena_lever_from_cellar", "magearena_lever_down", 2539, 4712, 4, 3],
]) {
  test(`${name} drops to ${down} a tick after the pull and is back up as the player lands`, () => {
    const h = harness();
    const who = player();
    who.setAttribute("levers:skip-wilderness-warning", true);
    const lever = mapLever(loc(name), x, y);
    assert.ok(lever, `the map has ${name} at ${x},${y}`);
    assert.deepEqual([lever.getType(), lever.getFace()], [shape, face], "shape and rotation as recorded");
    assert.deepEqual(locsAt(x, y, shape), [loc(name)]);
    use(h, who, name, "Pull", x, y, shape, face);
    const seen = [];
    runTicks(h, who, 8, () => seen.push(locsAt(x, y, shape)));
    const pullTick = who.log.find((entry) => entry[1] === "anim")[0];
    const soundTick = who.log.find((entry) => entry[1] === "sound" && entry[2] === 2400)[0];
    const landTick = who.log.find((entry) => entry[1] === "tele")[0];
    assert.equal(soundTick, pullTick + 1);
    const downId = loc(down);
    const downTicks = seen.map((ids, i) => ids.includes(downId) ? i + 1 : null).filter((t) => t !== null);
    assert.deepEqual(downTicks, [pullTick + 1, pullTick + 2, pullTick + 3, pullTick + 4], "down from the click until the landing");
    assert.equal(landTick, pullTick + 5);
    assert.deepEqual(seen.at(-1), [loc(name)], "the lever is back up, with no down loc left behind");
    assert.ok(seen.slice(pullTick, pullTick + 4).every((ids) => ids.length === 1 && ids[0] === downId),
      "only the down loc while it is down");
    // Pulled again: still one lever and nothing piled up.
    who.setLocation(new core.Location(x, y, 0));
    use(h, who, name, "Pull", x, y, shape, face);
    runTicks(h, who, 8);
    assert.deepEqual(locsAt(x, y, shape), [loc(name)], "a second pull leaves just the lever");
    const lowered = h.tasks.find((task) => task.constructor.name === "TimedObjectReplacementTask");
    assert.ok(lowered && !lowered.isRunning(), "the swap has finished");
  });
}

test("a pull cut short by death still puts the lever back up", () => {
  const h = harness();
  const who = player();
  use(h, who, "magearena_lever_to_cellar", "Pull", 3090, 3956);
  runTicks(h, who, 2);
  assert.deepEqual(locsAt(3090, 3956, 4), [loc("magearena_lever_down")]);
  who.hitpoints = 0;
  runTicks(h, who, 8);
  assert.deepEqual(locsAt(3090, 3956, 4), [loc("magearena_lever_to_cellar")]);
});

test("a second player's pull while the lever is down does nothing", () => {
  const h = harness();
  const first = player();
  const second = player();
  use(h, first, "magearena_lever_to_cellar", "Pull", 3090, 3956);
  runTicks(h, first, 2);
  assert.deepEqual(locsAt(3090, 3956, 4), [loc("magearena_lever_down")]);
  const tasks = h.tasks.length;
  use(h, second, "magearena_lever_to_cellar", "Pull", 3090, 3956);
  assert.equal(h.tasks.length, tasks, "no pull starts on the down lever");
  runTicks(h, first, 8);
  assert.deepEqual(second.log, []);
  assert.deepEqual(locsAt(3090, 3956, 4), [loc("magearena_lever_to_cellar")]);
});

test("a pull cut short by death clears busy", () => {
  const h = harness();
  const who = player();
  use(h, who, "magearena_lever_to_cellar", "Pull", 3090, 3956);
  runTicks(h, who, 1);
  const busy = varbit("busy");
  assert.equal(who.sent.get(busy), 1);
  assert.equal(who.untargetable, true, "held from the pull");
  who.hitpoints = 0;
  runTicks(h, who, 8);
  assert.equal(who.sent.get(busy), 0, "buff timers would stay paused");
  assert.equal(who.log.find((entry) => entry[1] === "tele"), undefined);
  assert.deepEqual([who.untargetable, who.teleporting], [false, false], "and let go");
});

test("a pull holds the player as a teleport does, from the pull until the landing", () => {
  const h = harness();
  const who = player();
  who.setAttribute("levers:skip-wilderness-warning", true);
  use(h, who, "edgeville_wildy_lever", "Pull", 3090, 3475);
  const held = [];
  runTicks(h, who, 8, (tick) => held.push([tick, who.untargetable, who.teleporting]));
  const pullTick = who.log.find((entry) => entry[1] === "anim")[0];
  const landTick = who.log.find((entry) => entry[1] === "tele")[0];
  for (const [tick, untargetable, teleporting] of held) {
    const holding = tick >= pullTick && tick < landTick;
    assert.deepEqual([untargetable, teleporting], [holding, holding], `tick ${tick}: ${holding ? "held" : "free"}`);
  }
  assert.equal(who.combatResets, 1, "the fight stops at the pull (no auto-retaliate)");
});

test("a main-world lever pulled from inside a private area flips there and leaves the world's lever up", () => {
  const { PrivateArea } = require("../dist/game/model/areas/impl/PrivateArea");
  const [x, y] = [2271, 4680];
  const id = loc("dragonkingoutlever");
  const downId = loc("ikov_leverdown");
  const lever = mapLever(id, x, y);
  const shape = lever.getType();
  const here = (o) => o.getType() === shape && o.getLocation().getX() === x && o.getLocation().getY() === y;
  const inArea = (area) => (area
    ? area.getObjects()
    : (MapObjects.mapObjects.get(MapObjects.getHash(x, y, 0)) ?? []).filter((o) => !o.getPrivateArea()))
    .filter(here).map((o) => o.getId());
  for (const leaveEarly of [false, true]) {
    const area = new (class extends PrivateArea {})();
    const h = harness();
    const who = player();
    who.area = area;
    who.setLocation(new core.Location(x, y, 0));
    h.hooks["lever:teleport"]({ player: who, object: lever, destination: new core.Location(3067, 10254, 0) });
    const seen = [];
    runTicks(h, who, 8, (tick) => {
      seen.push([inArea(area), inArea(null)]);
      if (leaveEarly && tick === 3) area.destroy();
    });
    assert.ok(seen.every(([, world]) => world.length === 1 && world[0] === id), "the main world's lever never moves");
    assert.deepEqual(seen[1][0], [downId], "the area sees it down");
    if (leaveEarly) {
      assert.deepEqual(area.getObjects(), [], "an area gone before it comes back up keeps nothing");
    } else {
      assert.deepEqual(seen.at(-1)[0], [id], "and back up, there");
      area.destroy();
    }
  }
});

test("the Edgeville lever warns as live, lands beside the Keep lever and skips the warning once told to", () => {
  const h = harness();
  const who = player();
  use(h, who, "edgeville_wildy_lever", "Pull", 3090, 3475);
  const [statement, options] = [...who.dialogue.getDialogues().values()];
  assert.equal(statement.getText(), "<col=7f0000>Warning!</col> The lever will teleport you deep into the <col=7f0000>Wilderness</col>.");
  assert.equal(options.getTitle(), "Are you sure you wish to pull it?");
  assert.deepEqual(options.getOptions(), ["Yes, I'm brave.", "Eeep! The Wilderness... No thank you.", "Yes, and don't show this warning again."]);
  assert.equal(h.tasks.length, 0, "nothing happens before a choice");

  options.execute(3);
  assert.equal(who.getAttribute("levers:skip-wilderness-warning"), true);
  assert.equal(who.sent.get(varbit("wilderness_lever_blockwarning_standard")), 1);
  runTicks(h, who, 8);
  assert.deepEqual(who.log.find((entry) => entry[1] === "tele"), [6, "tele", 3154, 3924], "pull a tick after the choice, land five after that");
  assert.equal(who.sent.get(varbit("wildoutlever_vis")), undefined, "no diary: the Keep lever stays Pull");
  assert.deepEqual(h.diaryTasks, [[who, "wilderness", "enter-the-wilderness-from-the-ardougne-or-edgevi"]], "the Edgeville lever completes the easy Wilderness Diary task on landing, and no Ardougne one");

  who.dialogue = undefined;
  use(h, who, "edgeville_wildy_lever", "Pull", 3090, 3475);
  assert.equal(who.dialogue, undefined, "the warning is skipped");
  const relogged = player();
  relogged.setAttribute("levers:skip-wilderness-warning", true);
  h.hooks.login({ player: relogged });
  assert.equal(relogged.sent.get(varbit("wilderness_lever_blockwarning_standard")), 1, "the setting is sent again on login");
});

test("the easy Wilderness Diary gives the Keep lever its Ardougne and Edgeville options", () => {
  const h = harness({ diaryComplete: true });
  const who = player();
  who.sent.set(varbit("wilderness_lever_blockwarning_standard"), 1);
  who.setAttribute("levers:skip-wilderness-warning", true);
  use(h, who, "edgeville_wildy_lever", "Pull", 3090, 3475);
  runTicks(h, who, 8);
  assert.equal(who.sent.get(varbit("wildoutlever_vis")), 1, "as recording 1444 sets it on landing");

  const definition = ObjectDefinition.forPlayer(loc("wildoutlever"), who);
  assert.deepEqual(definition.getInteractions().slice(0, 3), ["Ardougne", "Edgeville", "Swap-options"]);
  const out = harness({ diaryComplete: true });
  use(out, who, "wildoutlever", "Edgeville", 3153, 3923);
  who.log.length = 0;
  runTicks(out, who, 8);
  assert.deepEqual(who.log.find((entry) => entry[1] === "tele").slice(2), [3090, 3475]);
  assert.equal(who.log.filter((entry) => entry[1] === "msg").at(-1)[2], "... and teleport out of the Wilderness.");
});

test("the East Ardougne lever warns, lands beside the Keep lever and completes the easy Ardougne Diary task", () => {
  const h = harness({ diaryComplete: true });
  const who = player();
  who.setLocation(new core.Location(2561, 3310, 0));
  use(h, who, "wildinlever", "Pull", 2561, 3311);
  const [statement, options] = [...who.dialogue.getDialogues().values()];
  assert.equal(statement.getText(), "<col=7f0000>Warning!</col> The lever will teleport you deep into the <col=7f0000>Wilderness</col>.");
  assert.equal(options.getOptions().length, 3);
  options.execute(2);
  runTicks(h, who, 8);
  assert.equal(who.log.find((entry) => entry[1] === "tele"), undefined, "Eeep! stays put");
  assert.deepEqual(h.diaryTasks, []);

  options.execute(1);
  runTicks(h, who, 8);
  assert.deepEqual(who.log.find((entry) => entry[1] === "tele"), [6, "tele", 3154, 3924]);
  assert.deepEqual(who.log.filter((entry) => entry[1] === "msg").map((entry) => entry[2]),
    ["You pull the lever...", "... and teleport into the Wilderness."]);
  assert.deepEqual(h.diaryTasks, [[who, "ardougne", "use-the-ardougne-lever-to-teleport-to-the-wilder"], [who, "wilderness", "enter-the-wilderness-from-the-ardougne-or-edgevi"]], "the easy Wilderness Diary task counts on landing too");
  assert.equal(who.sent.get(varbit("wildoutlever_vis")), 1, "the Keep lever shows its diary options");
});

test("other levers fall through", () => {
  const h = harness();
  const who = player();
  const objectId = loc("magearena_lever_in");
  const definition = ObjectDefinition.forPlayer(objectId, who);
  assert.equal(h.hooks.Lever.Pull({ player: who, objectId, definition, clickType: 1, location: { x: 3104, y: 3956, z: 0 } }), false);
  assert.equal(h.tasks.length, 0);
});

test("lever:teleport hands its onArrival callback to the teleport, to run on landing", () => {
  const calls = [];
  const h = harness({ teleportSpy: (...args) => calls.push(args) });
  const who = player();
  const onArrival = () => {};
  h.hooks["lever:teleport"]({ player: who, destination: new core.Location(3000, 3000, 0), onArrival });
  assert.equal(calls.length, 1);
  assert.equal(calls[0][4], onArrival, "TeleportHandler.teleport's arrival callback");
});

// The King Black Dragon's levers (docs/king-black-dragon.md): rsprox_transcripts/242/900155.txt ticks
// 1103-1114 record the entrance lever's pull, down loc, cast and landing, with spam "You pull the
// lever..." on the pull (1109) and "... and teleport into the Dragon's lair." on landing (1114).
// The lines are the caller's: the KBD plugin passes them; none is sent unless given.
const KBD_PULL = { spam: "You pull the lever..." };
const KBD_INTO_LAIR = { spam: "... and teleport into the Dragon's lair." };
for (const [name, x, y, to, message, landedLine] of [
  ["dragonkinginlever", 3067, 10253, [2271, 4680, 0], KBD_PULL, KBD_INTO_LAIR],
  ["dragonkingoutlever", 2271, 4680, [3067, 10254, 0], KBD_PULL, null],
  ["dragonkinginlever", 3067, 10253, [2271, 4680, 0], null, null],
]) {
  const lines = [message && "pull line", landedLine && "landing line"].filter(Boolean).join(" and ") || "no lines";
  test(`lever:teleport given ${name} plays the captured pull, its down loc, and lands, with ${lines}`, () => {
    const calls = [];
    const h = harness({ teleportSpy: (...args) => calls.push(args) });
    const who = player();
    who.setLocation(new core.Location(x, y, 0));
    const lever = mapLever(loc(name), x, y);
    assert.ok(lever, `the map has ${name} at ${x},${y}`);
    const shape = lever.getType();
    let landed = 0;
    h.hooks["lever:teleport"]({ player: who, object: lever, message, landed: landedLine, destination: new core.Location(...to), onArrival: () => landed++ });
    const seen = [];
    runTicks(h, who, 8, () => seen.push(locsAt(x, y, shape)));
    assert.equal(calls.length, 0, "the pull, not the plain teleport");
    const at = (kind, value) => who.log.find((entry) => entry[1] === kind && (value === undefined || entry[2] === value))?.[0];
    const pullTick = at("anim", CacheDefinitions.getSeqId("macro_lever_switch_down"));
    assert.equal(pullTick, 1);
    assert.equal(at("sound", 2400), 2, "the lever clicks a tick later");
    assert.equal(at("anim", CacheDefinitions.getSeqId("human_castteleport")), 3);
    assert.equal(at("gfx", CacheDefinitions.getSpotanimId("teleport_casting")), 3);
    assert.deepEqual(who.log.find((entry) => entry[1] === "tele"), [6, "tele", to[0], to[1]]);
    assert.equal(who.getLocation().getZ(), to[2]);
    assert.deepEqual(who.log.filter((entry) => entry[1] === "msg"), [], "no plain game messages");
    assert.deepEqual(who.log.filter((entry) => entry[1] === "spam"), [
      ...(message ? [[1, "spam", message.spam]] : []),
      ...(landedLine ? [[6, "spam", landedLine.spam]] : []),
    ], "the given lines, as spam, on the pull and on landing (the capture's ticks 1109 and 1114, five apart)");
    const downId = loc("ikov_leverdown");
    assert.deepEqual(seen.map((ids, i) => ids.includes(downId) ? i + 1 : null).filter((t) => t !== null), [2, 3, 4, 5],
      "the lever shows ikov_leverdown (the same up and down models as the Wilderness levers) until the landing");
    assert.deepEqual(seen.at(-1), [loc(name)], "and is back up");
    assert.equal(landed, 1, "onArrival runs once, on landing");
  });
}

test("All Settings' Deep Wilderness lever default option puts the Keep lever's Edgeville first", () => {
  for (const [first, look] of [[0, 1], [1, 2]]) {
    const h = harness({ diaryComplete: true });
    const who = player({ [varbit("wilderness_lever_first_op")]: first });
    who.sent.set(varbit("wilderness_lever_blockwarning_standard"), 1);
    who.setAttribute("levers:skip-wilderness-warning", true);
    use(h, who, "edgeville_wildy_lever", "Pull", 3090, 3475);
    runTicks(h, who, 8);
    assert.equal(who.sent.get(varbit("wildoutlever_vis")), look, first ? "Edgeville first, as recording 4155's player had it" : "Ardougne first");
    const ops = ObjectDefinition.forPlayer(loc("wildoutlever"), who).getInteractions().slice(0, 2);
    assert.deepEqual(ops, first ? ["Edgeville", "Ardougne"] : ["Ardougne", "Edgeville"]);
  }
});
