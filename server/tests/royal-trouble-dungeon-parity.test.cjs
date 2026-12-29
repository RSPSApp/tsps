// Run after `yarn build`: node --test tests/royal-trouble-dungeon-parity.test.cjs
// Royal Trouble's dungeon against capture 91 (rsprox leagues-v/rsprox-91-rev227.txt) and the Wiki on the real engine:
// every plugin loaded, the cache map, real Players clicking through the packet listeners and World.process ticks.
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
const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");

const ROPESWING = 15252;
const ROPESWING_TILE = [2539, 10299];
const SIDE_SCAFFOLD = 15240;
const SIDE_SCAFFOLD_TILE = [2508, 10286];
const FIRST_FIRE = 15206;
const FIRST_FIRE_TILE = [2555, 10295];
const VENT_TILE = [2554, 10272];
const VENT_APPROACH = [2554, 10271];
// The walkable tile under the 15122 wall at 2568,10252 (its own tile is blocked cave wall).
const ROCKFALL_TILE = [2569, 10252];
const ROCKFALL_APPROACH = [2569, 10254];
const BUSY_VARBIT = 12393;
const LIFT_VARBIT = 2146;
const PULLEY_BEAM = 7969;
const ROPE = 954;
const BURNT_DIARY = 7961;

let core;
let royal;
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
  for (const [x, y] of [SIDE_SCAFFOLD_TILE, ROPESWING_TILE, FIRST_FIRE_TILE, VENT_TILE, ROCKFALL_TILE]) {
    core.RegionManager.loadMapFiles(x, y);
  }
  royal = require("../plugins/quests/QuestRuntime").questNamed("Royal Trouble");
  assert.ok(royal, "Royal Trouble is registered");
});
after(() => PM.emitServerShutdown({}));

const channel = () => ({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
  close() {}, onData() {}, onError() {}, onClose() {} });

let next = 1;
/** A real player on `tile` with Royal Trouble started and `attributes` set, recording what it is sent each tick. */
function actor(t, tile, attributes = {}) {
  const p = new Player(new PlayerSession(channel()));
  const name = `royaldungeon${next++}`;
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name));
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(tile[0], tile[1], 0));
  assert.equal(core.World.getPlayers().add(p), true);
  p.needsPlacement = false;
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  royal.setStage(p, 10);
  for (const [key, value] of Object.entries(attributes)) p.setAttribute(key, value);
  const log = [];
  let tick = 0;
  const at = (entry) => log.push([tick, ...entry]);
  const sender = p.getPacketSender();
  const wrap = (object, method, record) => {
    const original = object[method].bind(object);
    object[method] = (...args) => { record(...args); return original(...args); };
  };
  wrap(p, "performAnimation", (animation) => at(["anim", animation.getId()]));
  wrap(p, "setForceMovement", (move) => { if (move) at(["move", move.getStart().getX(), move.getStart().getY(), move.getEnd().getX(), move.getEnd().getY(), move.getSpeed(), move.getReverseSpeed(), move.getDirection(), move.getAnimation()]); });
  wrap(sender, "sendMessage", (message) => at(["msg", message]));
  wrap(sender, "sendSoundEffect", (id, loops, delay) => at(["sound", id, loops, delay ?? 0]));
  wrap(sender, "sendObjectAnimation", (object, animation) => at(["locanim", object.getId(), animation.getId()]));
  wrap(sender, "sendVarbit", (id, value) => { if (id === BUSY_VARBIT || id === LIFT_VARBIT) at(["varbit", id, value]); });
  wrap(p.getCombat().getHitQueue(), "addPendingDamage", (hits) => { for (const hit of hits) at(["hit", hit.getDamage()]); });
  t.after(() => {
    p.getAttribute("agility.obstacle")?.stop?.();
    if (p.isRegistered()) core.World.getPlayers().removes(p);
  });
  const a = {
    p, log, tiles: [],
    tile: () => [p.getLocation().getX(), p.getLocation().getY()],
    process() { core.World.process(); tick++; a.tiles.push([tick, ...a.tile()]); },
    get tick() { return tick; },
  };
  return a;
}

const of = (a, kind) => a.log.filter(([, k]) => k === kind).map(([tick, , ...rest]) => [tick, ...rest]);
const messages = (a) => of(a, "msg").map(([, message]) => message);
const tileAfter = (a, tick) => a.tiles.find(([t]) => t === tick)?.slice(1);

function click(a, objectId, tile) {
  new ObjectActionPacketListener().executeAction(a.p, objectId, tile[0], tile[1], 1);
}

function useOn(a, itemId, objectId, tile) {
  a.p.getInventory().adds(itemId, 1);
  const slot = a.p.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  UseItemPacketListener.itemOnObject(a.p, 149, objectId, itemId, slot, tile[0], tile[1]);
}

function play(a, done, cap) {
  for (let i = 0; i < cap && !done(); i++) a.process();
}

/** Walks the player to `tile` through real movement, then plays on until they arrive. */
function walkTo(a, tile) {
  a.p.getMovementQueue().walkToTile(new core.Location(tile[0], tile[1], 0), () => {});
  play(a, () => a.tile()[0] === tile[0] && a.tile()[1] === tile[1], 10);
  assert.deepEqual(a.tile(), tile, "arrived on foot");
}

function swinger(t) {
  const a = actor(t, [2538, 10299], { "royal-trouble:ropeloc": 1 });
  a.p.getPacketSender().sendVarbit(2147, 1); // royal_misc_ropeloc: the multiloc shows the tied rope
  click(a, ROPESWING, ROPESWING_TILE);
  play(a, () => of(a, "varbit").some(([, id, value]) => id === BUSY_VARBIT && value === 1), 3);
  const [busy] = of(a, "varbit").find(([, id, value]) => id === BUSY_VARBIT && value === 1) ?? [];
  assert.notEqual(busy, undefined, "the swing starts");
  return { a, busy };
}

test("the ropeswing glides over the gap as capture 91 records (t21471-21474)", (t) => {
  const { a, busy } = swinger(t);
  // The tick it starts: a step onto the rope's tile, held as on an obstacle.
  assert.deepEqual(a.tile(), [2539, 10299]);
  assert.equal(a.p.getCombat().isHeldStall(), true, "clicks are dropped while swinging");
  play(a, () => a.p.getAttribute("agility.obstacle") == null, 5);
  assert.deepEqual(a.tile(), [2543, 10299], "lands on the capture's tile");
  // The harness records tiles after process() increments its counter, so the glide tick (logged busy+1) ends at entry busy+2.
  assert.deepEqual(tileAfter(a, busy + 2), [2543, 10299], "placed across on the glide's own tick");
  assert.deepEqual(of(a, "move"), [[busy + 1, 2539, 10299, 4, 0, 45, 70, 1, 751]],
    "exact move from 2539,10299 four tiles east over cycles 45-70, facing east (1536)");
  assert.deepEqual(of(a, "anim"), [[busy + 1, 751]], "seq 751 with the glide and no reset after it");
  assert.deepEqual(of(a, "locanim"), [[busy + 1, ROPESWING, 497]], "the rope swings with it");
  assert.deepEqual(of(a, "sound"), [[busy + 2, 2494, 1, 0]], "the swing's sound a tick later");
  assert.deepEqual(of(a, "varbit"), [[busy, BUSY_VARBIT, 1], [busy + 2, BUSY_VARBIT, 0]], "BUSY from the step to the sound");
  assert.equal(a.p.getCombat().isHeldStall(), false);
  assert.equal(a.p.getForceMovement(), null);
});

test("a logout mid-swing lands the player across the gap", (t) => {
  const { a } = swinger(t);
  assert.deepEqual(a.tile(), [2539, 10299], "still on the rope's tile, the glide not begun");
  a.p.onLogout();
  assert.deepEqual(a.tile(), [2543, 10299]);
  assert.equal(a.p.getAttribute("agility.obstacle"), null);
  assert.equal(a.p.getForceMovement(), null);
});

test("the lift's second crossbeam and rope send capture 91's lines and sounds (t21373, t21379)", (t) => {
  const a = actor(t, [2507, 10286], { "royal-trouble:lift-stage": 2 });
  useOn(a, PULLEY_BEAM, SIDE_SCAFFOLD, SIDE_SCAFFOLD_TILE);
  play(a, () => messages(a).length >= 2, 4);
  assert.deepEqual(messages(a), ["You add the beam to the scaffold as a crossbeam.", "It looks more stable now."]);
  assert.deepEqual(of(a, "sound").map(([, ...sound]) => sound), [[1750, 1, 0]]);
  assert.deepEqual(of(a, "varbit").map(([, ...varbit]) => varbit), [[LIFT_VARBIT, 3]]);

  a.log.length = 0;
  useOn(a, ROPE, SIDE_SCAFFOLD, SIDE_SCAFFOLD_TILE);
  play(a, () => messages(a).length >= 2, 4);
  assert.deepEqual(messages(a), ["You wind the rope through the pulleys.", "The lift seems to be almost fixed now."]);
  assert.deepEqual(of(a, "sound").map(([, ...sound]) => sound), [[1749, 1, 0]]);
  assert.deepEqual(of(a, "varbit").map(([, ...varbit]) => varbit), [[LIFT_VARBIT, 4]]);
  assert.equal(a.p.getInventory().getAmount(ROPE), 0);
});

test("approaching the first fire remains plays the player's line, then the search on arrival (t21477-21482)", (t) => {
  const a = actor(t, [2545, 10299]);
  click(a, FIRST_FIRE, FIRST_FIRE_TILE);
  const line = () => {
    const current = a.p.getDialogueManager().getCurrent();
    return current instanceof core.PlayerDialogue ? current.getText() : null;
  };
  play(a, () => line() != null, 3);
  assert.equal(line(), "I can see the embers of a fire up ahead. Has someone else been in these caves?");
  const [x, y] = a.tile();
  assert.ok(Math.max(Math.abs(x - FIRST_FIRE_TILE[0]), Math.abs(y - FIRST_FIRE_TILE[1])) > 2, `said on the way, at ${x},${y}`);
  a.process();
  assert.equal(a.p.getDialogueManager().isActive(), false, "the line closes the next tick");
  play(a, () => messages(a).length > 0, 20);
  assert.deepEqual(messages(a), ["You find a burnt diary with one page in the embers."]);
  assert.equal(a.p.getInventory().getAmount(BURNT_DIARY), 1);
  assert.equal(a.p.getAttribute("royal-trouble:chapters"), 1);
});

const nearFire = ([x, y]) => Math.max(Math.abs(x - FIRST_FIRE_TILE[0]), Math.abs(y - FIRST_FIRE_TILE[1])) <= 2;

test("a double Search on the fire remains still walks to them before the diary", (t) => {
  const a = actor(t, [2545, 10299]);
  click(a, FIRST_FIRE, FIRST_FIRE_TILE);
  click(a, FIRST_FIRE, FIRST_FIRE_TILE);
  let found = null;
  for (let i = 0; i < 20 && found == null; i++) {
    a.process();
    if (messages(a).includes("You find a burnt diary with one page in the embers.")) found = a.tile();
  }
  assert.notEqual(found, null, "the diary is found");
  assert.ok(nearFire(found), `found beside the remains, not from afar: at ${found}`);
});

test("a walk click as the fire line shows replaces the walk to the remains", (t) => {
  const a = actor(t, [2545, 10299]);
  click(a, FIRST_FIRE, FIRST_FIRE_TILE);
  play(a, () => a.p.getDialogueManager().getCurrent() instanceof core.PlayerDialogue, 3);
  assert.ok(a.p.getDialogueManager().getCurrent() instanceof core.PlayerDialogue, "the line shows");
  const away = a.tile();
  // A walk click, as the connection runs MOVE_GAMECLICK (NetworkBuilder walk): combat reset, then requestWalk.
  a.p.getCombat().reset();
  a.p.getMovementQueue().requestWalk(new core.Location(away[0] - 2, away[1], 0), false);
  play(a, () => false, 20);
  assert.deepEqual(messages(a), [], "no search");
  assert.equal(a.p.getInventory().getAmount(BURNT_DIARY), 0);
  assert.ok(!nearFire(a.tile()), `not taken to the remains: at ${a.tile()}`);
});

test("steam vents hit 9 every tick; a rockfall rolls once per step under it, 9 on a hit (Wiki)", (t) => {
  const vent = actor(t, VENT_APPROACH);
  vent.p.setRunning(false);
  walkTo(vent, VENT_TILE);
  vent.process();
  assert.deepEqual(of(vent, "hit").map(([, damage]) => damage), [9, 9], "on arrival and the next tick on the vent");
  assert.deepEqual(messages(vent), Array(2).fill("As you walk over a steam vent, a plume of steam shoots up and hits you!"));
  walkTo(vent, VENT_APPROACH);
  vent.process();
  assert.equal(of(vent, "hit").length, 2, "nothing off the vent");

  const Hazards = require("../plugins/quests/quests/Hazards.RoyalTrouble");
  assert.equal(Hazards.rockfallChance, 1 / 3, "Ours: 1 in 3");
  t.after(() => { Hazards.rockfallChance = 1 / 3; });
  const rockMessage = "Rocks tumble from the cave walls as you walk under them!";
  const rocks = actor(t, ROCKFALL_APPROACH);
  rocks.p.setRunning(false);
  const step = () => {
    walkTo(rocks, [ROCKFALL_TILE[0] + 1, ROCKFALL_TILE[1]]);
    walkTo(rocks, ROCKFALL_TILE);
  };

  Hazards.rockfallChance = 1; // the roll hits
  walkTo(rocks, ROCKFALL_TILE);
  assert.deepEqual(of(rocks, "hit").map(([, damage]) => damage), [9], "a hit for the step under the rocks");
  assert.deepEqual(messages(rocks), [rockMessage]);
  rocks.process();
  rocks.process();
  assert.equal(of(rocks, "hit").length, 1, "no new roll while standing there");

  Hazards.rockfallChance = 0; // the roll misses
  step();
  rocks.process();
  assert.equal(of(rocks, "hit").length, 1, "a missed roll: no damage");
  assert.deepEqual(messages(rocks), [rockMessage], "and no message");

  Hazards.rockfallChance = 1; // the next step rolls again
  rocks.process();
  assert.equal(of(rocks, "hit").length, 1, "standing after the miss rolls nothing");
  step();
  assert.deepEqual(of(rocks, "hit").map(([, damage]) => damage), [9, 9], "the next step under them rolls afresh");
  assert.deepEqual(messages(rocks), [rockMessage, rockMessage]);
});


test("fire remains keep the first page available when the pack is full, then accept the last slot once", (t) => {
  const a = actor(t, [2554, 10295]);
  const inventory = a.p.getInventory();
  inventory.adds(385, 28);
  click(a, FIRST_FIRE, FIRST_FIRE_TILE);
  play(a, () => false, 5);
  assert.equal(inventory.getAmount(BURNT_DIARY), 0);
  assert.equal(Number(a.p.getAttribute("royal-trouble:chapters")) || 0, 0, "no chapter without a page");
  assert.equal(Number(a.p.getAttribute("royal-trouble:fire-bits")) || 0, 0, "remains are still searchable");
  inventory.deleteNumber(385, 1);
  click(a, FIRST_FIRE, FIRST_FIRE_TILE);
  play(a, () => false, 5);
  assert.equal(inventory.getAmount(BURNT_DIARY), 1);
  assert.equal(a.p.getAttribute("royal-trouble:chapters"), 1);
  click(a, FIRST_FIRE, FIRST_FIRE_TILE);
  play(a, () => false, 5);
  assert.equal(inventory.getAmount(BURNT_DIARY), 1, "repeat search grants nothing twice");
  assert.equal(a.p.getAttribute("royal-trouble:chapters"), 1);
});

test("fire remains replace a carried diary in a full pack and refuse a missing diary until there is room", (t) => {
  for (const carriesDiary of [false, true]) {
    const a = actor(t, [2554, 10295], { "royal-trouble:chapters": 1 });
    const inventory = a.p.getInventory();
    if (carriesDiary) inventory.adds(BURNT_DIARY, 1);
    inventory.adds(385, carriesDiary ? 27 : 28);
    click(a, FIRST_FIRE, FIRST_FIRE_TILE);
    play(a, () => false, 5);
    assert.equal(inventory.getAmount(BURNT_DIARY + 1), carriesDiary ? 1 : 0);
    assert.equal(a.p.getAttribute("royal-trouble:chapters"), carriesDiary ? 2 : 1);
    assert.equal(inventory.getAmount(BURNT_DIARY), 0);
    if (!carriesDiary) {
      inventory.deleteNumber(385, 1);
      click(a, FIRST_FIRE, FIRST_FIRE_TILE);
      play(a, () => false, 5);
      assert.equal(inventory.getAmount(BURNT_DIARY + 1), 1);
      assert.equal(a.p.getAttribute("royal-trouble:chapters"), 2);
    }
  }
});
