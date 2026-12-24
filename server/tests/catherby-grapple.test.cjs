// Run after `yarn build`: node --test tests/catherby-grapple.test.cjs
// The Catherby Crossbow Tree (rsprox 358, rev 230, normal world) and Rocks (rsprox 357, rev 230,
// normal world) on the real engine: every plugin loaded, the cache map, real Players clicking
// through ObjectActionPacketListener and World.process ticks.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");
const MithGrapple = require("../plugins/skills/agility/MithGrapple.Agility");

const CHANCE = MithGrapple.breakChance;
MithGrapple.breakChance = 0; // but in the tests at the end of the file

const TREE = [2841, 3434];
const TREE_ROCK = [2841, 3426];
const ROCKS = [2869, 3429];
const WASTE_TREE = [2333, 3077]; // the Poison Waste's grapple tree, 49908

let core, Progress, diary;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  PM.emitServerStartup({});
  core.RegionManager.loadMapFiles(...[2841, 3425]);
  core.RegionManager.loadMapFiles(...[2866, 3429]);
  core.RegionManager.loadMapFiles(...WASTE_TREE);
  Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
  diary = require("../plugins/achievements/diaries/Data.AchievementDiaries").BY_KEY.get("kandarin");
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
  close() {}, onData() {}, onError() {}, onClose() {} });

let next = 1;
/** A real player on `tile` with the crossbow and grapple worn when `geared`, recording what it is sent. */
function actor(t, tile, { geared = true, agility = 99, strength = 99, ranged = 99 } = {}) {
  const p = new Player(new PlayerSession(channel()));
  const name = `catherby${next++}`;
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(tile[0], tile[1], 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  for (const [skill, level] of [[core.Skill.AGILITY, agility], [core.Skill.STRENGTH, strength], [core.Skill.RANGED, ranged]]) {
    p.getSkillManager().setMaxLevels(skill, level, false).setCurrentLevels(skill, level, false);
  }
  if (geared) {
    p.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_CROSSBOW, 1));
    p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(9419, 1));
  }
  const log = [];
  let tick = 0;
  const at = (entry) => log.push([tick, ...entry]);
  const sender = p.getPacketSender();
  const wrap = (object, name, record) => {
    const original = object[name].bind(object);
    object[name] = (...args) => { record(...args); return original(...args); };
  };
  wrap(p, "performAnimation", (animation) => at(["anim", animation.getId()]));
  wrap(p, "setForceMovement", (move) => { if (move) at(["move", move.getStart().getX(), move.getStart().getY(), move.getEnd().getX(), move.getEnd().getY(), move.getSpeed(), move.getReverseSpeed(), move.getDirection(), move.getAnimation()]); });
  wrap(sender, "sendTypedMessage", (type, message) => at(["msg", message]));
  wrap(sender, "sendMessage", (message) => at(["msg", message]));
  wrap(sender, "sendSoundEffect", (id, loops, delay) => at(["sound", id, loops, delay ?? 0]));
  wrap(sender, "sendObjectAnimation", (object, animation) => at(["rope", object.getId(), animation.id]));
  wrap(sender, "sendGlobalGraphic", (graphic, objectTile) => at(["splash", graphic.id, graphic.delay, objectTile.getX(), objectTile.getY()]));
  wrap(sender, "closeSubInterface", (uid) => at(["close", uid & 0xffff]));
  wrap(sender, "sendClientScript", (id, ...args) => { if (id === 915) at(["tab", args[0]]); });
  t.after(() => {
    p.getAttribute("agility.obstacle")?.stop?.();
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  return {
    p, log, trail: [],
    tile: () => [p.getLocation().getX(), p.getLocation().getY()],
    process() { core.World.process(); tick++; },
    get tick() { return tick; },
  };
}

const of = (a, kind) => a.log.filter(([, k]) => k === kind).map(([tick, , ...rest]) => [tick, ...rest]);
const locAt = (tile, type) => core.MapObjects.getType(new core.Location(tile[0], tile[1], 0), type, null);
const ropes = (tiles, type = 22) => tiles.map((tile) => locAt(tile, type)?.getId() ?? null);
const done = (p) => Progress.doneTasks(p, diary).has("use-the-grapple-shortcut-to-get-from-the-water-o");

/** Clicks the loc's first option through the real click entry. */
function click(a, objectId, tile) {
  new ObjectActionPacketListener().executeAction(a.p, objectId, tile[0], tile[1], 1);
}

/** Plays ticks until `done()` or the cap, returning the tiles after each tick from the click. */
function play(a, done, cap = 20) {
  const trail = [];
  for (let i = 0; i < cap && !done(); i++) {
    a.process();
    trail.push(a.tile());
  }
  a.trail = trail;
  return trail;
}

test("Crossbow Tree from the Obelisk island to the Catherby shore (rsprox 358 ticks 1454-1481)", (t) => {
  const a = actor(t, [2841, 3423], { agility: 36, strength: 22, ranged: 39 });
  click(a, 17062, TREE);
  play(a, () => a.p.getAttribute("agility.obstacle") != null, 10);
  const startTick = a.tick - 1;
  assert.ok(a.trail.some(([x, y]) => x === 2841 && y === 3425), `walks to the island launch tile (${a.trail})`);
  assert.deepEqual(a.trail.slice(-1), [[2841, 3425]], "starts the crossing on 2841,3425");
  play(a, () => a.p.getAttribute("agility.obstacle") == null, 25);
  assert.deepEqual(a.tile(), [2841, 3433], "lands on the Catherby shore");
  const rel = (entries) => entries.map(([tick, ...rest]) => [tick - startTick, ...rest]);
  assert.deepEqual(rel(of(a, "anim")), [[5, 4230], [12, 4468], [16, 65535]], "fire at +5, swim at +12, reset at +16");
  assert.deepEqual(rel(of(a, "sound")), [[5, 2928, 1, 0], [12, 2929, 1, 3]], "fire sound at +5, swim sound delayed 3 at +12");
  assert.deepEqual(rel(of(a, "splash")), [[12, 68, 6, 2841, 3428]], "watersplash at 2841,3428");
  assert.deepEqual(rel(of(a, "move")), [[12, 2841, 3425, 0, 5, 0, 160, 0, 4468]], "exact move 2841,3425 -> 2841,3430 over 160 cycles north");
  assert.deepEqual(rel(of(a, "tab")), [[0, 9], [16, 1]], "tabs hidden, restored three ticks after landing");
  const ropeTiles = [3427, 3428, 3429, 3430, 3431, 3432, 3433].map((y) => [2841, y]);
  const elapsed = () => a.tick - 1 - startTick;
  while (elapsed() < 22) a.process();
  assert.equal(elapsed(), 22, "rope reset 14 ticks after appearing at +8");
  assert.deepEqual(ropes(ropeTiles), [null, null, null, null, null, null, 730], "the 3433 ground decoration comes back");
  assert.equal(locAt(TREE, 10)?.getId(), 17062);
  assert.equal(locAt(TREE_ROCK, 10)?.getId(), 17064);
  assert.equal(done(a.p), true, "the Medium Kandarin Diary water-obelisk task");
});

test("Catherby Rocks grapple up the cliff (rsprox 357 ticks 442-464 and 1259-1281)", (t) => {
  const a = actor(t, [2864, 3429], { agility: 32, strength: 35, ranged: 35 });
  click(a, 17042, ROCKS);
  play(a, () => a.p.getAttribute("agility.obstacle") != null, 10);
  const startTick = a.tick - 1;
  assert.ok(a.trail.some(([x, y]) => x === 2866 && y === 3429), `walks to the west launch tile (${a.trail})`);
  assert.deepEqual(a.trail.slice(-1), [[2866, 3429]]);
  play(a, () => a.p.getAttribute("agility.obstacle") == null, 25);
  assert.deepEqual(a.tile(), [2869, 3430], "lands on the hilltop");
  const rel = (entries) => entries.map(([tick, ...rest]) => [tick - startTick, ...rest]);
  assert.deepEqual(rel(of(a, "anim")).filter(([, id]) => id !== 65535), [[2, 4460]], "xbows_human_shoot_grapple_up_cliff two ticks after arriving");
  assert.deepEqual(rel(of(a, "sound")), [[2, 2928, 1, 55], [5, 2454, 7, 55]], "fire two ticks in, climb sound three ticks later");
  assert.deepEqual(rel(of(a, "tab")), [[0, 9], [13, 1]], "tabs hidden, restored two ticks after landing");
  assert.equal(locAt(ROCKS, 22)?.getId(), 17067, "the rope is still out after landing");
  click(a, 17043, ROCKS);
  play(a, () => of(a, "msg").length > 0, 3);
  assert.deepEqual(of(a, "msg").map(([, message]) => message), ["You can't do that from here."], "clicking the grappled rock from the hilltop");
  assert.deepEqual(a.tile(), [2869, 3430]);
  const ropeTiles = [[2867, 3429], [2868, 3429], [2869, 3429]];
  const elapsed = () => a.tick - 1 - startTick;
  while (elapsed() < 19) a.process();
  assert.equal(elapsed(), 19, "rope reset 14 ticks after appearing at +5");
  assert.deepEqual(ropes(ropeTiles), [null, null, 17030], "the ground decoration comes back");
  assert.equal(locAt(ROCKS, 10)?.getId(), 17042);
});

test("the Catherby refusals match the captures from the shore and hilltop", (t) => {
  const shore = actor(t, [2841, 3433], { agility: 36, strength: 22, ranged: 39 });
  click(shore, 17062, TREE);
  play(shore, () => of(shore, "msg").length > 0, 5);
  assert.deepEqual(of(shore, "msg").map(([, message]) => message), ["I can't do that from here."]);
  assert.deepEqual(shore.tile(), [2841, 3433]);
  assert.equal(shore.p.getAttribute("agility.obstacle") == null, true);

  const barehanded = actor(t, [2841, 3433], { geared: false, agility: 72 });
  click(barehanded, 17062, TREE);
  play(barehanded, () => of(barehanded, "msg").length > 0, 5);
  assert.deepEqual(of(barehanded, "msg").map(([, message]) => message), ["I can't do that from here."]);
  assert.equal(barehanded.p.getAttribute("agility.obstacle") == null, true, "barehanded also refuses from the shore");

  const hilltop = actor(t, [2869, 3430], { agility: 32, strength: 35, ranged: 35 });
  click(hilltop, 17042, ROCKS);
  play(hilltop, () => of(hilltop, "msg").length > 0, 5);
  assert.deepEqual(of(hilltop, "msg").map(([, message]) => message), ["You can't do that from here."]);
  assert.deepEqual(hilltop.tile(), [2869, 3430]);
  assert.equal(hilltop.p.getAttribute("agility.obstacle") == null, true);

  // Recorded off-row refusal (rsprox 357 ticks 1196, 1213) and out-of-range without gear:
  // the range answer comes before the missing crossbow.
  for (const [tile, geared] of [[[2864, 3432], true], [[2860, 3429], false], [[2863, 3429], true]]) {
    const refusedRocks = actor(t, tile, { geared, agility: 32, strength: 35, ranged: 35 });
    click(refusedRocks, 17042, ROCKS);
    play(refusedRocks, () => of(refusedRocks, "msg").length > 0, 5);
    assert.deepEqual(of(refusedRocks, "msg").map(([, message]) => message), ["You can't do that from here."], `from ${tile}`);
    assert.deepEqual(refusedRocks.tile(), tile, `refused where they stand from ${tile}`);
    assert.equal(refusedRocks.p.getAttribute("agility.obstacle") == null, true);
  }
  // On the launch row, the missing crossbow is answered on the click from 2864,3429 (tick 206).
  const nearNoGear = actor(t, [2864, 3429], { geared: false, agility: 32, strength: 35, ranged: 35 });
  click(nearNoGear, 17042, ROCKS);
  play(nearNoGear, () => of(nearNoGear, "msg").length > 0, 10);
  assert.deepEqual(of(nearNoGear, "msg").map(([, message]) => message), ["You need a crossbow equipped to do that."]);
  assert.deepEqual(nearNoGear.tile(), [2864, 3429], "refused from where the player stands, without walking to the launch tile");
  assert.equal(nearNoGear.p.getAttribute("agility.obstacle") == null, true);
});

test("barehanded Crossbow Tree crosses at 72 Agility without touching the tabs", (t) => {
  const a = actor(t, [2841, 3423], { geared: false, agility: 72 });
  click(a, 17062, TREE);
  play(a, () => a.p.getAttribute("agility.obstacle") != null, 10);
  play(a, () => a.p.getAttribute("agility.obstacle") == null, 10);
  assert.deepEqual(a.tile(), [2841, 3433]);
  assert.deepEqual(of(a, "tab"), [], "barehanded never hides or restores tabs");
  assert.equal(done(a.p), false, "barehanded does not complete the grapple diary task");
});

test("cancelling a crossing restores the tabs, while barehanded leaves them alone", (t) => {
  for (const [geared, agility] of [[true, 36], [false, 72]]) {
    const a = actor(t, [2841, 3425], { geared, agility, strength: 22, ranged: 39 });
    click(a, 17062, TREE);
    a.process();
    assert.ok(a.p.getAttribute("agility.obstacle") != null, "the crossing is running");
    a.p.getAttribute("agility.obstacle").stop(); // teleport/death cancellation path
    const tabs = of(a, "tab").map(([, tab]) => tab);
    assert.deepEqual(tabs, geared ? [9, 1] : [], geared ? "tabs restored after a grapple cancel" : "barehanded had no tabs to restore");
  }
});

test("logging out mid-Crossbow-Tree crossing lands on the shore and cleans up the rope", (t) => {
  const a = actor(t, [2841, 3425], { agility: 36, strength: 22, ranged: 39 });
  click(a, 17062, TREE);
  for (let i = 0; i < 10 && locAt(TREE, 10)?.getId() === 17062; i++) a.process();
  assert.equal(locAt(TREE, 10)?.getId(), 17063, "the rope is out before logout");
  a.p.onLogout();
  assert.deepEqual(a.tile(), [2841, 3433], "logout fast-forward lands on the shore");
  assert.equal(a.p.getAttribute("agility.obstacle") == null, true);
  for (let i = 0; i < 20; i++) a.process();
  assert.equal(locAt(TREE, 10)?.getId(), 17062, "the tree is restored");
  assert.equal(locAt(TREE_ROCK, 10)?.getId(), 17064, "the island rock is restored");
});

test("a second Crossbow Tree crossing while the rope is out refreshes its 14-tick life", (t) => {
  let worldTick = 0;
  const step = () => { core.World.process(); worldTick++; };
  const first = actor(t, [2841, 3425], { agility: 36, strength: 22, ranged: 39 });
  click(first, 17062, TREE);
  // Start the second crossing at tick 4, while the tree is still basic and before the first rope
  // appears at tick 8; its own rig step lands at tick 12, before the first timer's deadline at 22.
  for (let i = 0; i < 4; i++) step();
  assert.equal(locAt(TREE, 10)?.getId(), 17062, "the tree is still basic at tick 4");
  const second = actor(t, [2841, 3425], { agility: 36, strength: 22, ranged: 39 });
  click(second, 17062, TREE);
  for (let i = 0; i < 4; i++) step();
  assert.equal(worldTick, 8);
  assert.equal(locAt(TREE, 10)?.getId(), 17063, "first rope out at tick 8");
  assert.equal(locAt(TREE_ROCK, 10)?.getId(), 17065);
  for (let i = 0; i < 4; i++) step();
  assert.equal(worldTick, 12, "the second crossing refreshes the rig at tick 12");
  const rope = locAt([2841, 3433], 22);
  const tree = locAt(TREE, 10);
  assert.equal(rope?.getId(), 17034, "the 3433 rope arc is out");
  assert.equal(tree?.getId(), 17063, "the tree is grappled");
  // Through the first timer's old deadline at tick 22, the same objects stay in place; a stale
  // timer must not remove them before the second crossing's deadline at tick 26.
  for (let tick = 13; tick <= 25; tick++) {
    step();
    assert.equal(locAt([2841, 3433], 22), rope, `same rope object at tick ${tick}`);
    assert.equal(locAt(TREE, 10), tree, `same grappled tree at tick ${tick}`);
  }
  assert.equal(locAt(TREE_ROCK, 10)?.getId(), 17065, "rope stays out until 14 ticks after the second rig");
  assert.equal(locAt(TREE, 10)?.getId(), 17063);
  step();
  assert.equal(worldTick, 26);
  assert.equal(locAt(TREE, 10)?.getId(), 17062, "rope goes 14 ticks after the second crossing's rig");
  assert.equal(locAt(TREE_ROCK, 10)?.getId(), 17064);
  assert.equal(locAt([2841, 3433], 22)?.getId(), 730, "the decoration is restored");
});

function setPathStage(a, stage, liveValue) {
  const quest = require("../plugins/quests/QuestRuntime").questNamed("The Path of Glouphrie");
  quest.setStage(a.p, stage);
  assert.equal(a.p.getPacketSender().getVarbit(15288), liveValue);
}

/** A player with Longramble's coordinates, whose way to him is the Poison Waste's grapple tree. */
function sentToLongramble(t, tile, options) {
  const a = actor(t, tile, { agility: 45, strength: 43, ranged: 47, ...options });
  setPathStage(a, 24, 26);
  return a;
}

test("the Poison Waste tree cannot be grappled before learning Longramble's coordinates", (t) => {
  for (const [stage, live] of [[0, 0], [22, 24]]) {
    const a = actor(t, [2333, 3076]);
    setPathStage(a, stage, live);
    click(a, 49908, WASTE_TREE);
    play(a, () => false, 10);
    assert.deepEqual(of(a, "move"), []);
    assert.deepEqual(of(a, "rope"), []);
    assert.deepEqual(a.tile(), [2333, 3076]);
  }
});

test("the Poison Waste's grapple tree, both ways (rsprox 243/970523 ticks 5228-5235)", (t) => {
  const a = sentToLongramble(t, [2333, 3074]);
  const cross = (landing, dy, ropeSwing) => {
    a.log.length = 0;
    click(a, 49908, WASTE_TREE);
    play(a, () => a.p.getAttribute("agility.obstacle") != null, 10);
    const startTick = a.tick - 1;
    play(a, () => a.p.getAttribute("agility.obstacle") == null, 15);
    assert.deepEqual(a.tile(), landing);
    const events = (kind) => of(a, kind).map(([tick, ...rest]) => [tick - startTick, ...rest]);
    assert.deepEqual(events("anim").filter(([, id]) => id !== 65535), [[1, 10430]]);
    assert.deepEqual(events("rope"), [[1, 49589, ropeSwing]]);
    assert.deepEqual(events("sound"), [[1, 2928, 1, 0], [1, 3503, 1, 6], [6, 2455, 1, 0]]);
    assert.deepEqual(events("move").map(([tick, x, y, dx, dy, from, to]) => [tick, x, y, dx, dy, from, to]),
      [[4, 2334, 3081 - dy, 0, dy, 15, 29], [5, 2334, 3081, 0, dy, 0, 15]], "five tiles a tick, three ticks after the shot");
  };
  cross([2334, 3086], 5, 6070);
  cross([2334, 3076], -5, 6072);
  setPathStage(a, 50, 50);
  cross([2334, 3086], 5, 6070);
});

test("the Poison Waste's grapple tree asks for the crossbow and the grapple", (t) => {
  const refused = (options) => {
    const a = sentToLongramble(t, [2334, 3076], options);
    if (options.grapple === false) a.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(-1, 0));
    click(a, 49908, WASTE_TREE);
    play(a, () => of(a, "msg").length > 0, 6);
    assert.deepEqual(a.tile(), [2334, 3076]);
    return of(a, "msg").map(([, message]) => message);
  };
  assert.deepEqual(refused({ grapple: false }), ["You need a mithril grapple-tipped bolt with a rope to do that."], "rsprox 226/01694 tick 3727");
  assert.deepEqual(refused({ geared: false }), ["You need a crossbow equipped to do that."]);
});

const ammunition = (a) => a.p.getEquipment().getItems()[core.Equipment.AMMUNITION_SLOT]?.getId();
/** What a player was told, but for the diary's line. */
const lines = (a) => of(a, "msg").map(([, message]) => message).filter((message) => !message.includes("Achievement Diary"));

/** Every grapple used in `t` breaks. */
function breaking(t) {
  MithGrapple.breakChance = 1;
  t.after(() => { MithGrapple.breakChance = 0; });
}

/** Until the last crossing's ropes are gone. */
function ropesDown(a) {
  for (let i = 0; i < 20 && (locAt(TREE, 10)?.getId() !== 17062 || locAt(ROCKS, 10)?.getId() !== 17042); i++) a.process();
}

/** Clicks the loc and plays the crossing out, answering the tick it began on. */
function crossOver(a, objectId, tile) {
  ropesDown(a);
  click(a, objectId, tile);
  play(a, () => a.p.getAttribute("agility.obstacle") != null, 10);
  const startTick = a.tick - 1;
  play(a, () => a.p.getAttribute("agility.obstacle") == null, 25);
  return startTick;
}

test("a grapple breaks as its player reaches the top of the Catherby Rocks (rsprox 357 tick 456)", (t) => {
  breaking(t);
  const a = actor(t, [2864, 3429], { agility: 32, strength: 35, ranged: 35 });
  const startTick = crossOver(a, 17042, ROCKS);
  assert.deepEqual(a.tile(), [2869, 3430], "it carries its player over first");
  assert.deepEqual(of(a, "msg"), [[startTick + 11, "<col=ef1020>After untying the rope, you find that your grapple is broken and useless.</col>"]],
    "two ticks before the tabs are back");
  assert.equal(ammunition(a), -1);
  assert.equal(a.p.getEquipment().getItems()[core.Equipment.WEAPON_SLOT].getId(), core.ItemIdentifiers.BRONZE_CROSSBOW, "the crossbow stays");
  a.log.length = 0;
  a.p.moveTo(new core.Location(2864, 3429, 0));
  ropesDown(a);
  click(a, 17042, ROCKS);
  play(a, () => lines(a).length > 0, 10);
  assert.deepEqual(lines(a), ["You need a mithril grapple tipped bolt with a rope to do that."]);
});

test("elsewhere it breaks as the crossing ends, once, and never on one that isn't finished or is made barehanded", (t) => {
  breaking(t);
  const tree = actor(t, [2841, 3423], { agility: 36, strength: 22, ranged: 39 });
  crossOver(tree, 17062, TREE);
  assert.deepEqual([tree.tile(), lines(tree), ammunition(tree)], [[2841, 3433], [MithGrapple.BROKEN], -1]);
  assert.equal(done(tree.p), true, "the diary's task is done all the same");

  const waste = sentToLongramble(t, [2333, 3074]);
  crossOver(waste, 49908, WASTE_TREE);
  assert.deepEqual([waste.tile(), lines(waste), ammunition(waste)], [[2334, 3086], [MithGrapple.BROKEN], -1]);

  const cut = actor(t, [2841, 3425], { agility: 36, strength: 22, ranged: 39 });
  ropesDown(cut);
  click(cut, 17062, TREE);
  cut.process();
  cut.p.getAttribute("agility.obstacle").stop();
  assert.deepEqual([lines(cut), ammunition(cut)], [[], 9419]);

  // 72 Agility, but too weak for the grapple in their hands.
  const swimmer = actor(t, [2841, 3423], { agility: 72, strength: 1, ranged: 1 });
  crossOver(swimmer, 17062, TREE);
  assert.deepEqual([swimmer.tile(), lines(swimmer), ammunition(swimmer)], [[2841, 3433], [], 9419]);
});

test("a grapple taken off on the way breaks in the pack", (t) => {
  breaking(t);
  const a = actor(t, [2841, 3423], { agility: 36, strength: 22, ranged: 39 });
  ropesDown(a);
  click(a, 17062, TREE);
  play(a, () => a.p.getAttribute("agility.obstacle") != null, 10);
  a.p.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(-1, 0));
  a.p.getInventory().adds(9419, 2);
  play(a, () => a.p.getAttribute("agility.obstacle") == null, 25);
  assert.deepEqual([lines(a), a.p.getInventory().getAmount(9419)], [[MithGrapple.BROKEN], 1]);
});

test("one use in 25 breaks it (Wiki)", (t) => {
  MithGrapple.breakChance = CHANCE;
  t.after(() => { MithGrapple.breakChance = 0; });
  const a = actor(t, [2841, 3423]);
  const roll = t.mock.method(Math, "random", () => 0.04);
  MithGrapple.untie(core, a.p);
  assert.deepEqual([lines(a), ammunition(a)], [[], 9419]);
  roll.mock.mockImplementation(() => 0.0399);
  MithGrapple.untie(core, a.p);
  assert.deepEqual([lines(a), ammunition(a)], [[MithGrapple.BROKEN], -1]);
});
