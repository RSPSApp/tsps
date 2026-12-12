// Run after `yarn build`: node --test tests/vardorvis-prayer-flick.test.cjs
// Vardorvis' fight runs on a task, and tasks run before the players' clicks each tick. Live players
// flick: Protect from Missiles on for the head's landing tick only blocks its prayer lock (rsprox
// 1156 and 3285, scripts/rsprox-vardorvis.mjs), and Wiki (Prayer flicking) a protection prayer
// counts when it is on "the tick your enemy attacks". So his prayer reads wait for the player's turn,
// after their clicks: his slash and axes through the engine's own read (CombatFactory), the head
// through the player's turn hook (onPlayerProcess). Real Players, the real hit queue and prayers.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { World } = require("../dist/game/World");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const Common = require("../plugins/bosses/vardorvis/Common.Vardorvis");
const Head = require("../plugins/bosses/vardorvis/Head.Vardorvis");

let core;
let hooks;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  const real = PluginManager.getCoreApi();
  hooks = {};
  // The head's projectile needs a map area; nothing here reads it.
  class Projectile {
    static centreOf() { return null; }
    withAngle() { return this; }
    withProgress() { return this; }
    sendProjectile() {}
  }
  core = Object.create(real, { Projectile: { value: Projectile } });
  Common.init({
    core,
    emitCustomEvent() {},
    removeNpc() {},
    onPrayerDisabled: (fn) => { hooks.prayerDisabled = fn; },
    onPlayerProcess: (fn) => { hooks.playerProcess = fn; },
  });
  Head.attachHead({ onPrayerDisabled: (fn) => { hooks.prayerDisabled = fn; }, onPlayerProcess: (fn) => { hooks.playerProcess = fn; } });
});

let next = 9800;
function player(t, name) {
  const p = new Player(null);
  p.getSession = () => ({ sendClientPacket: () => true, write: () => true });
  p.setIndex(next++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setLocation(new core.Location(1127, 3419, 0));
  for (const skill of core.Skill.values()) p.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  p.setHitpoints(99);
  t.after(() => { p.setRegistered(false); core.TaskManager.cancelTasks(p); p.getCombat().getHitQueue().clear(); });
  return p;
}

function vardorvis(t) {
  const npc = new NPC(Common.data.npcs.boss, new core.Location(1127, 3417, 0));
  npc.setRegistered(true);
  t.after(() => npc.setRegistered(false));
  return npc;
}

const on = (p, prayer) => PrayerHandler.activatePrayerPrayerId(p, PrayerHandler[prayer]);
const off = (p, prayer) => PrayerHandler.deactivatePrayer(p, PrayerHandler[prayer]);
const praying = (p, prayer) => PrayerHandler.isActivated(p, PrayerHandler[prayer]);

/**
 * One of his strikes at 40 (accurate, as his axes are), queued in his fight's tick on cycle 1000;
 * `turn` runs as the player's clicks that tick, before their queue drains. Returns what landed and
 * what the strike told its onApplied about the prayer.
 */
function struck(t, { share, delay, before = () => {}, turn = () => {}, after = () => {} }) {
  const victim = player(t, `vardorvis-${next}`);
  let cycle = 1000;
  t.mock.method(World, "getProcessCycle", () => cycle);
  before(victim);
  const heard = [];
  Common.strike(vardorvis(t), victim, "melee", 40, delay, {
    prayerShare: share, accurate: true, onApplied: (amount, prayed) => heard.push({ amount, prayed }),
  });
  turn(victim);
  victim.getCombat().getHitQueue().process(cycle);
  after(victim);
  for (let i = 0; i < 3; i++) victim.getCombat().getHitQueue().process(++cycle);
  return { victim, heard };
}

test("his slash: Protect from Melee switched on in the player's turn on the attack tick lets a quarter through", (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const flicked = struck(t, { share: 0.25, delay: 1, turn: (p) => on(p, "PROTECT_FROM_MELEE") });
  const none = struck(t, { share: 0.25, delay: 1 });
  assert.ok(none.heard[0].amount > 0, "an unprotected slash lands");
  assert.equal(none.heard[0].prayed, false);
  assert.equal(flicked.heard[0].prayed, true, "the flick counts, and the perfect-kill grade hears it");
  assert.equal(flicked.heard[0].amount, Math.floor(none.heard[0].amount * 0.25));
});

test("his slash: the prayer read on the attack tick holds, whatever changes before it lands", (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const kept = struck(t, { share: 0.25, delay: 1, before: (p) => on(p, "PROTECT_FROM_MELEE"), after: (p) => off(p, "PROTECT_FROM_MELEE") });
  assert.equal(kept.heard[0].prayed, true);
  const late = struck(t, { share: 0.25, delay: 1, after: (p) => on(p, "PROTECT_FROM_MELEE") });
  assert.equal(late.heard[0].prayed, false, "switched on after the attack tick: too late");
});

test("an axe's cut (delay 0): Protect from Melee clicked that tick halves it", (t) => {
  t.mock.method(Math, "random", () => 0.999);
  const flicked = struck(t, { share: 0.5, delay: 0, turn: (p) => on(p, "PROTECT_FROM_MELEE") });
  const none = struck(t, { share: 0.5, delay: 0 });
  assert.equal(flicked.heard[0].amount, Math.floor(none.heard[0].amount * 0.5));
});

/**
 * A head gazes from a fight on cycle 1000; its landing runs in the fight's tick three ticks later
 * (before the player's clicks), then `turn` as their clicks, then their turn's hook.
 */
function gazed(t, { before = () => {}, turn = () => {} }) {
  const victim = player(t, `gazed-${next}`);
  let cycle = 1000;
  t.mock.method(World, "getProcessCycle", () => cycle);
  const events = [];
  const fight = {
    player: victim, awakened: false, heads: [],
    boss: { getHitpoints: () => 400, getMaxHitpoints: () => 700, getLocation: () => new core.Location(1127, 3417, 0) },
    session: {
      area: { getBaseX: () => 0, getBaseY: () => 0 },
      spawn: () => ({
        isRegistered: () => true, setScriptedMovement() {}, setPositionToFace() {}, performGraphic() {},
        getLocation: () => new core.Location(1129, 3419, 0),
      }),
    },
    alive: () => true,
    at: (ticks, action) => events.push({ at: cycle + ticks, action }),
  };
  // Keep the head's tile search on any floor tile: this test is about the prayer read.
  t.mock.method(Common, "siteTile", () => [1128, 3418]);
  before(victim);
  Head.gaze(fight);
  cycle += Common.data.head.flightTicks;
  for (const event of events.filter((e) => e.at <= cycle)) event.action();
  turn(victim);
  hooks.playerProcess({ player: victim });
  return victim;
}

test("the head: Protect from Missiles switched on as it lands, in the player's turn, blocks the lock (rsprox 1156, 3285)", (t) => {
  const flicked = gazed(t, { before: (p) => on(p, "PROTECT_FROM_MELEE"), turn: (p) => { off(p, "PROTECT_FROM_MELEE"); on(p, "PROTECT_FROM_MISSILES"); } });
  assert.equal(praying(flicked, "PROTECT_FROM_MISSILES"), true, "no lock: the flick held");
  assert.equal(flicked.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 99, "no prayer drained");
});

test("the head: unblocked as it lands, protection prayers go off and 10 Prayer drains", (t) => {
  const hit = gazed(t, { before: (p) => on(p, "PROTECT_FROM_MELEE") });
  assert.equal(praying(hit, "PROTECT_FROM_MELEE"), false);
  assert.equal(hit.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 99 - Common.data.head.prayerDrain);
});

test("the head: Protect from Missiles switched off as it lands doesn't block it", (t) => {
  const hit = gazed(t, { before: (p) => on(p, "PROTECT_FROM_MISSILES"), turn: (p) => off(p, "PROTECT_FROM_MISSILES") });
  assert.equal(hit.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 99 - Common.data.head.prayerDrain);
});
