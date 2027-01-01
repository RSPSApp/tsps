// Run after `yarn build`: node --test tests/tempoross-combat-achievements.test.cjs
// Tempoross's eight Combat Achievements (plugins/minigames/tempoross/CombatAchievements.Tempoross.js):
// the task names are the cache's own; the per-fight counters and the win conditions emit the
// events the Combat Achievements plugin completes tasks from.
const assert = require("node:assert/strict");
const os = require("node:os");
const path = require("node:path");
const { before, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { BotPlayerSession } = require("../dist/net/BotPlayerSession");
const Shared = require("../plugins/minigames/tempoross/Shared.Tempoross");
const Records = require("../plugins/minigames/tempoross/Records.Tempoross");
const CombatAchievements = require("../plugins/minigames/tempoross/CombatAchievements.Tempoross");
const StatsBoard = require("../plugins/minigames/tempoross/StatsBoard.Tempoross");
const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
const { Attacks, attachAttacks } = require("../plugins/minigames/tempoross/Attacks.Tempoross");
const { Cannons, attachCannons } = require("../plugins/minigames/tempoross/Cannons.Tempoross");
const { Tethers } = require("../plugins/minigames/tempoross/Tethers.Tempoross");
const { Cove } = require("../plugins/minigames/tempoross/Cove.Tempoross");
const DATA = require("../plugins/minigames/data/tempoross.json");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");

const core = PluginManager.getCoreApi();
let events = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Data({ core: { CacheDefinitions } });
  Shared.bind({ core, emitCustomEvent: (name, payload) => events.push({ name, payload }), onCustomEvent: () => {} });
  // Fight.reward now records the board's world fastest; keep it out of the real saves.
  StatsBoard._useFile(path.join(os.tmpdir(), `tempoross-stats-combat-achievements-${process.pid}.json`));
});

const tasks = () => events.filter((event) => event.name === "combat-achievements:complete").map((event) => event.payload.task);
const kills = () => events.filter((event) => event.name === "combat-achievements:kill");
const player = (name) => {
  const p = new Player(new BotPlayerSession());
  p.setUsername(name);
  return p;
};
const fight = (crew = 1) => ({ cove: { crew } });
const reset = () => { events = []; };

test("all eight Tempoross tasks are in the cache under the names the plugin emits", () => {
  const expected = new Map([
    [353, "Tempoross Novice"], [354, "Tempoross Champion"], [355, "Dress Like You Mean It"],
    [356, "Master of Buckets"], [357, "Calm Before the Storm"], [358, "Why Cook?"],
    [359, "The Lone Angler"], [360, "Fire in the Hole!"],
  ]);
  for (const [id, name] of expected) assert.equal(Data.taskNamed(name)?.id, id, name);
});

test("a win reports the subdued count, and login restores it for the kill-count tasks", () => {
  reset();
  const p = player("ca-kills");
  const count = Records.addKill(p);
  CombatAchievements.subdued(fight(), p, { kills: count });
  assert.deepEqual(kills().map((event) => [event.payload.monster, event.payload.count]), [["Tempoross", 1]]);
  for (let i = 0; i < 3; i++) Records.addKill(p);
  const request = { player: p, counts: {} };
  CombatAchievements.answerKillCount(request);
  assert.equal(request.counts.Tempoross, 4);
});

test("the real win path awards ten permits at 8,300 points and completes Why Cook? and The Lone Angler", () => {
  reset();
  const p = player("ca-why-cook");
  p.getPacketSender().sendVarbit(Shared.VARBIT.POINTS, 8300);
  Fight.prototype.reward.call(fight(), p, 300);
  assert.equal(Records.permits(p), 10);
  assert.ok(tasks().includes("Why Cook?"));
  assert.ok(tasks().includes("The Lone Angler"));
});

test("a win with nine permits, a hit or a crewmate does not complete Why Cook? or The Lone Angler", () => {
  reset();
  const p = player("ca-nine");
  CombatAchievements.subdued(fight(), p, { permits: 9, kills: 1 });
  assert.ok(!tasks().includes("Why Cook?"));
  assert.ok(tasks().includes("The Lone Angler"));

  reset();
  const hit = player("ca-hit");
  const attacked = fight();
  CombatAchievements.hit(attacked, hit);
  CombatAchievements.subdued(attacked, hit, { permits: 10, kills: 1 });
  assert.ok(tasks().includes("Why Cook?"));
  assert.ok(!tasks().includes("The Lone Angler"));

  reset();
  CombatAchievements.subdued(fight(2), player("ca-duo"), { permits: 10, kills: 1 });
  assert.ok(!tasks().includes("The Lone Angler"));
});

test("five fires in one fight complete Master of Buckets, per player", () => {
  reset();
  const p = player("ca-buckets");
  const other = player("ca-buckets-other");
  const f = fight();
  for (let i = 0; i < 4; i++) {
    CombatAchievements.doused(f, p);
    CombatAchievements.doused(f, other);
  }
  assert.deepEqual(tasks(), []);
  CombatAchievements.doused(f, p);
  assert.deepEqual(tasks(), ["Master of Buckets"]);
});

test("loading all four crates completes Fire in the Hole!, counting each crate once", () => {
  reset();
  const p = player("ca-cannons");
  const f = fight();
  const crates = [{}, {}, {}, {}];
  for (const crate of crates.slice(0, 3)) CombatAchievements.loaded(f, p, crate);
  CombatAchievements.loaded(f, p, crates[0]);
  assert.deepEqual(tasks(), []);
  CombatAchievements.loaded(f, p, crates[3]);
  assert.deepEqual(tasks(), ["Fire in the Hole!"]);
});

test("repairing a mast or totem completes Calm Before the Storm", () => {
  reset();
  CombatAchievements.repaired(player("ca-repair"));
  assert.deepEqual(tasks(), ["Calm Before the Storm"]);
});

test("the full angler or a mix of angler and spirit pieces completes Dress Like You Mean It", () => {
  const i = core.ItemIdentifiers;
  const slots = [core.Equipment.HEAD_SLOT, core.Equipment.BODY_SLOT, core.Equipment.LEG_SLOT, core.Equipment.FEET_SLOT];
  const dress = (p, ids) => ids.forEach((id, index) => p.getEquipment().setItem(slots[index], new core.Item(id, 1)));

  reset();
  const angler = player("ca-angler");
  dress(angler, [i.ANGLER_HAT, i.ANGLER_TOP, i.ANGLER_WADERS, i.ANGLER_BOOTS]);
  CombatAchievements.subdued(fight(), angler, { kills: 1 });
  assert.ok(tasks().includes("Dress Like You Mean It"));

  reset();
  const mixed = player("ca-mixed");
  dress(mixed, [i.ANGLER_HAT, i.SPIRIT_ANGLER_TOP, i.ANGLER_WADERS, i.SPIRIT_ANGLER_BOOTS]);
  CombatAchievements.subdued(fight(), mixed, { kills: 1 });
  assert.ok(tasks().includes("Dress Like You Mean It"));

  reset();
  const partial = player("ca-partial");
  dress(partial, [i.ANGLER_HAT, i.ANGLER_TOP, i.ANGLER_WADERS]);
  CombatAchievements.subdued(fight(), partial, { kills: 1 });
  assert.ok(!tasks().includes("Dress Like You Mean It"));
});

test("a win that misses both tasks sends the recorded failure lines, Dress before Why Cook", () => {
  reset();
  CombatAchievements.subdued(fight(), player("ca-failed"), { permits: 9, kills: 1 });
  const failed = events.filter((event) => event.name === "combat-achievements:failed")
    .map((event) => [event.payload.task, event.payload.reason]);
  assert.deepEqual(failed, [
    ["Dress Like You Mean It", "You did not wear a variation of the full angler outfit."],
    ["Why Cook?", "You did not earn enough permits."],
  ]);
  assert.deepEqual(tasks(), ["The Lone Angler"]);
});

test("a win that earns both completes Dress before Why Cook", () => {
  const i = core.ItemIdentifiers;
  const p = player("ca-both");
  [i.ANGLER_HAT, i.ANGLER_TOP, i.ANGLER_WADERS, i.ANGLER_BOOTS]
    .forEach((id, index) => p.getEquipment().setItem([core.Equipment.HEAD_SLOT, core.Equipment.BODY_SLOT,
      core.Equipment.LEG_SLOT, core.Equipment.FEET_SLOT][index], new core.Item(id, 1)));
  reset();
  CombatAchievements.subdued(fight(), p, { permits: 10, kills: 1 });
  assert.deepEqual(tasks(), ["Dress Like You Mean It", "Why Cook?", "The Lone Angler"]);
});

/**
 * A player and cove for driving the real Tempoross action handlers, as in
 * tempoross-animations.test.cjs: Shared is rebound with a collecting TaskManager and the CA
 * event collector, so the production hooks produce the events rather than the CA helpers.
 */
function producerFixture() {
  const scheduled = [];
  Shared.bind({
    core: {
      ...core,
      Animation: class { constructor(id) { this.id = id; } },
      Graphic: class { constructor(id, delay = 0, height = 0) { this.id = id; this.delay = delay; this.height = height; } },
      Task: class { stop() {} },
      TaskManager: { submit: (task) => scheduled.push(task) },
    },
    emitCustomEvent: (name, payload) => events.push({ name, payload }),
    onCustomEvent: () => {},
  });
  const cove = Object.create(Cove.prototype);
  cove.players = new Set();
  cove.crew = 1;
  cove.area = { enter() {} };
  cove.tile = (tile) => tile;
  const sender = { sendVarbit() {}, sendSound() { return sender; }, sendClientScript() {},
    sendTypedMessage() { return sender; }, getVarbit: () => 0 };
  const location = { equals: () => true };
  const inventory = {
    contains: () => true,
    getItems: () => [{ getId: () => Shared.ITEM.RAW }],
    getAmount: () => 3,
    delete() {}, adds() {}, refreshItems() {},
  };
  const player = {
    moveTo() {}, setAttribute() {}, getPacketSender: () => sender,
    getLocation: () => location, isRegistered: () => true,
    performAnimation() {}, performGraphic() {}, setPositionToFace() {}, sendMessage() {},
    getInventory: () => inventory,
    getSkillManager: () => ({ getMaxLevel: () => 99, addExperiences() {} }),
    getEquipment: () => ({ contains: () => false, getItems: () => [] }),
    getMovementQueue: () => ({ reset() { return this; }, setBlockMovement() { return this; } }),
  };
  cove.arrive(player, 0);
  cove.fight = { tethers: { untether() {} }, addPoints() {} };
  return { player, cove, scheduled };
}

test("the real Douse handler completes Master of Buckets on the fifth fire", () => {
  reset();
  const fixture = producerFixture();
  const { player, cove } = fixture;
  let fire = {};
  cove.fight.attacks = { fireOf: () => fire, extinguish() { fire = {}; } };
  const npc = { __temporossCove: cove, getId: () => Shared.NPC.FIRE, getLocation: () => ({}) };
  let douse;
  attachAttacks({ onNpcInteraction(_name, hooks) { douse = hooks.Douse; }, onItemOnNpc() {} });
  const douseOne = () => douse({ player, npc });
  for (let i = 0; i < 4; i++) douseOne();
  assert.deepEqual(tasks(), []);
  douseOne();
  assert.deepEqual(tasks(), ["Master of Buckets"]);
});

test("the real Fill action loads four distinct crates toward Fire in the Hole!", () => {
  reset();
  const fixture = producerFixture();
  const { player, cove } = fixture;
  const crates = [0, 1, 2, 3].map(() => ({ queue: [], disabledUntil: -1, data: { cannon: 0 }, cannonLoc: null }));
  let index = 0;
  cove.fight.cannons = { crateOf: () => crates[index], disabled: () => false };
  cove.fight.result = null;
  let fill;
  attachCannons({ onNpcInteraction(_name, hooks) { fill = hooks.Fill; } });
  for (index = 0; index < crates.length; index++) {
    fill({ player, npc: { __temporossCove: cove, getLocation: () => ({}) } });
    fixture.scheduled.pop().execute();
    Shared.stopAction(player);
    assert.equal(crates[index].queue.length, 1, `crate ${index} loaded`);
  }
  assert.deepEqual(tasks(), ["Fire in the Hole!"]);
});

test("the real repair path completes Calm Before the Storm", () => {
  reset();
  const { player, cove } = producerFixture();
  const tethers = Object.create(Tethers.prototype);
  tethers.cove = cove;
  tethers.fight = { addPoints() {} };
  cove.replaceLoc = (loc) => loc;
  tethers.repair(player, { data: { kind: "mast", loc: 1 }, broken: true, loc: {} });
  assert.deepEqual(tasks(), ["Calm Before the Storm"]);
});

test("a real fire pulse marks the player hit, so The Lone Angler does not complete", () => {
  reset();
  const { player } = producerFixture();
  const fight = { ticks: 0, cove: { crew: 1 }, players: new Set([player]), forEachPlayer(fn) { fn(player); } };
  const attacks = Object.create(Attacks.prototype);
  attacks.fight = fight;
  attacks.cove = { templateTile: () => [10, 10] };
  attacks.fires = new Map([["10,10", { x: 10, y: 10, spreadAt: 999, spreads: 2 }]]);
  attacks.nextBurnAt = 0;
  attacks.tickFires();
  CombatAchievements.subdued(fight, player, { permits: 10, kills: 1 });
  assert.ok(!tasks().includes("The Lone Angler"));
});

test("a real wave on an untethered player marks them hit", () => {
  reset();
  const { player, cove } = producerFixture();
  const fight = {
    phase: "surfaced", enraged: false, boss: { performAnimation() {} }, setBoss(id) { this.bossId = id; },
    cove: { crew: 1 }, players: new Set([player]), forEachPlayer(fn) { fn(player); },
    tethers: { siteOf: () => null, breakSites() {} }, addPoints() {},
  };
  cove.removeLoc = () => {}; cove.mapGraphic = () => {}; cove.placeLoc = () => ({}); cove.sound = () => {};
  cove.templateTile = () => [...DATA.cove.boss, 0];
  const attacks = Object.create(Attacks.prototype);
  attacks.fight = fight; attacks.cove = cove; attacks.debris = []; attacks.pending = [];
  attacks.fires = new Map(); attacks.waves = 0;
  attacks.waveHits();
  CombatAchievements.subdued(fight, player, { permits: 10, kills: 1 });
  assert.ok(!tasks().includes("The Lone Angler"));
});

test("a real torrent on a loader marks the player hit", () => {
  reset();
  const { player, cove } = producerFixture();
  cove.replaceLoc = (loc) => loc;
  const crate = { data: { cannon: 1 }, cannonLoc: {}, disabledUntil: -1 };
  const fight = { ticks: 0, cove: { crew: 1 }, players: new Set([player]) };
  const cannons = Object.create(Cannons.prototype);
  cannons.fight = fight; cannons.cove = cove; cannons.crates = [crate];
  Shared.startAction(player, "load", () => true);
  player.__temporossLoading = crate;
  cannons.disable(crate);
  CombatAchievements.subdued(fight, player, { permits: 10, kills: 1 });
  assert.ok(!tasks().includes("The Lone Angler"));
});

test("the kill-count event is registered by attachCombatAchievements", () => {
  const handlers = {};
  CombatAchievements.attachCombatAchievements({ onCustomEvent(name, handler) { handlers[name] = handler; } });
  const p = player("ca-registered");
  Records.addKill(p);
  const request = { player: p, counts: {} };
  handlers["combat-achievements:kill-count"](request);
  assert.equal(request.counts.Tempoross, 1);
});
