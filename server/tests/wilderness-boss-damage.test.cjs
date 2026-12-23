// Run after `yarn build`: node --test tests/wilderness-boss-damage.test.cjs
// Vet'ion's and Calvar'ion's recorded hits (docs/wilderness-bosses.md): the bash has a minimum in each form,
// Calvar'ion's lightning depends on the swing, each bolt over a player hits on its own, and Protect from Melee
// halves only the melee swing's lightning. Artio's blow through that prayer is a third, Callisto's a half.
// A bear trap has a minimum too, and that prayer halves it.
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PrayerHandler } = require("../dist/game/content/PrayerHandler");
const Common = require("../plugins/bosses/wildernessbosses/Common.WildernessBosses");
const Caves = require("../plugins/bosses/wildernessbosses/Caves.WildernessBosses");
const Bears = require("../plugins/bosses/wildernessbosses/Bears.WildernessBosses");
const Traps = require("../plugins/bosses/wildernessbosses/Traps.WildernessBosses");
const Vetion = require("../plugins/bosses/wildernessbosses/Vetion.WildernessBosses");

const core = PluginManager.getCoreApi();
const api = new Proxy({ core, getObjectManager: () => ({ deregister() {} }), getPrayerHandler: () => PrayerHandler, emitCustomEvent: () => {}, getPluginConfig: (key, fallback) => fallback }, {
  get: (target, name) => (name in target ? target[name] : () => {}),
});
Common.attach(api);
Bears.attach(api);
Traps.attach(api, { playersIn: () => [] });
Vetion.attach(api);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

const at = (x, y) => new core.Location(x, y, 1);
const { later } = Common;

/** A real boss and player side by side, with the damage of every blow collected as [lowest, highest]. */
function fight(t, id, form = 1, later = (ticks, run) => run()) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(9742);
  player.setUsername("wilddmg");
  player.setRegistered(true);
  player.setLocation(at(1883, 11545));
  player.needsPlacement = false;
  for (const skill of [core.Skill.PRAYER, core.Skill.HITPOINTS]) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  const npc = new NPC(id, at(1884, 11545));
  npc.setRegistered(true);
  t.after(() => { player.setRegistered(false); npc.setRegistered(false); });
  const state = { form, hounds: [] };
  Vetion._test.fights.set(npc, state);
  t.mock.method(Caves, "playersIn", () => [player]);
  t.mock.method(Common, "later", later);
  let pick = "low";
  t.mock.method(Common, "randomBetween", (min, max) => (pick === "low" ? min : max));
  let blows = [];
  t.mock.method(Common, "bossHit", (n, method, p, damage) => blows.push(damage));
  const ends = (act) => ["low", "high"].map((end) => { pick = end; blows = []; act(); return blows.length === 1 ? blows[0] : blows; });
  const boss = Vetion._test.BOSSES[id];
  const strike = (swing, ...tiles) => ends(() => Vetion._test.strike(npc, null, boss, state, tiles, swing));
  const pray = (prayer) => {
    PrayerHandler.activatePrayerPrayerId(player, PrayerHandler[prayer]);
    assert.ok(PrayerHandler.isActivated(player, PrayerHandler[prayer]));
  };
  return { npc, player, boss, state, ends, strike, pray };
}

const ON = at(1883, 11545);
const BESIDE = at(1882, 11545);

for (const [id, form, range] of [[6611, 1, [25, 35]], [6611, 2, [29, 45]], [11993, 1, [13, 20]], [11993, 2, [15, 26]]]) {
  test(`${id}'s bash in form ${form} hits ${range.join("-")}`, (t) => {
    const f = fight(t, id, form);
    assert.deepEqual(f.ends(() => Vetion._test.bash(f.npc, null, f.boss, f.state, f.player)), range);
  });
}

for (const form of [1, 2]) {
  test(`Calvar'ion's lightning in form ${form} strikes by its swing, and Protect from Melee halves the melee swing's`, (t) => {
    const f = fight(t, 11993, form);
    assert.deepEqual(f.strike("melee", ON), [17, 34]);
    assert.deepEqual(f.strike("melee", BESIDE), [0, 16]);
    assert.deepEqual(f.strike("magic", ON), [14, 21]);
    assert.deepEqual(f.strike("magic", BESIDE), [0, 12]);
    f.pray("PROTECT_FROM_MELEE");
    assert.deepEqual(f.strike("melee", ON), [8, 17]);
    assert.deepEqual(f.strike("melee", BESIDE), [0, 8]);
    assert.deepEqual(f.strike("magic", ON), [14, 21]);
    f.pray("PROTECT_FROM_MAGIC");
    assert.deepEqual(f.strike("melee", ON), [17, 34]);
    assert.deepEqual(f.strike("magic", ON), [14, 21]);
  });
}

test("Vet'ion's lightning hits 20-40 on the bolt's tile and 0-21 next to it, prayer or not", (t) => {
  const f = fight(t, 6611);
  f.pray("PROTECT_FROM_MELEE");
  for (const swing of ["melee", "magic"]) {
    assert.deepEqual(f.strike(swing, ON), [20, 40]);
    assert.deepEqual(f.strike(swing, BESIDE), [0, 21]);
  }
});

test("two bolts over a player hit twice, one out of reach not at all", (t) => {
  const f = fight(t, 11993);
  assert.deepEqual(f.strike("melee", ON, BESIDE, at(1880, 11545)), [[17, 0], [34, 16]]);
});

for (const [name, id, range] of [["Callisto", 6609, [17, 27]], ["Artio", 11992, [5, 11]]]) {
  test(`${name}'s melee through Protect from Melee hits ${range.join("-")}`, (t) => {
    const f = fight(t, id);
    f.pray("PROTECT_FROM_MELEE");
    assert.deepEqual(f.ends(() => Bears._test.melee(f.npc, Bears._test.BEARS[id], null, f.player)), range);
  });
}

/** The hits on a player on a trap of Artio's, by tick, as [lowest, highest] of the trap's roll; `orb` throws them onto it. */
function trapHits(t, { orb = false, prayer } = {}) {
  return ["low", "high"].map((end) => {
    const f = fight(t, 11992, 1, later);
    if (prayer) f.pray(prayer);
    t.mock.method(Common, "randomBetween", (min, max) => (end === "low" ? min : max));
    t.mock.method(core.RegionManager, "canMove", () => true);
    const [tick, hits] = [{ now: 0 }, []];
    t.mock.method(f.player.getCombat().getHitQueue(), "addPendingDamage", ([hit]) => hits.push([tick.now, hit.getDamage()]));
    const start = f.player.getLocation();
    const onto = orb ? start.transform(-1, -1) : start;
    Traps._test.lairs.set("artio", { npc: f.npc, active: false, traps: new Map([[`${onto.getX()},${onto.getY()}`, { location: onto, object: { performAnimation() {} } }]]) });
    if (orb) Bears._test.knockBack(f.npc, Bears._test.BEARS[11992], f.player);
    Traps.playerTick(f.player, { key: "artio" });
    for (tick.now = 1; tick.now <= 5; tick.now++) core.TaskManager.process();
    assert.equal(Traps.at("artio", onto.getX(), onto.getY()), null, "the trap is gone");
    return hits;
  });
}

test("a bear trap hits 10-15 a tick after it springs, half through Protect from Melee only", (t) => {
  assert.deepEqual(trapHits(t), [[[1, 10]], [[1, 15]]]);
  assert.deepEqual(trapHits(t, { prayer: "PROTECT_FROM_MELEE" }), [[[1, 5]], [[1, 7]]]);
  assert.deepEqual(trapHits(t, { prayer: "PROTECT_FROM_MISSILES" }), [[[1, 10]], [[1, 15]]]);
});

test("a trap the orb throws a player onto hits together with the orb's 5", (t) => {
  assert.deepEqual(trapHits(t, { orb: true }), [[[3, 5], [3, 10]], [[3, 5], [3, 15]]]);
});
