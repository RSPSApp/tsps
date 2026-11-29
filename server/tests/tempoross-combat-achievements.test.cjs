// Run after `yarn build`: node --test tests/tempoross-combat-achievements.test.cjs
// Tempoross's eight Combat Achievements (plugins/minigames/tempoross/CombatAchievements.Tempoross.js):
// the task names are the cache's own; the per-fight counters and the win conditions emit the
// events the Combat Achievements plugin completes tasks from.
const assert = require("node:assert/strict");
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
const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");

const core = PluginManager.getCoreApi();
let events = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  Data({ core: { CacheDefinitions } });
  Shared.bind({ core, emitCustomEvent: (name, payload) => events.push({ name, payload }), onCustomEvent: () => {} });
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
