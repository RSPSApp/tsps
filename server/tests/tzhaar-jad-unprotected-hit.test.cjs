// Run: node --test tests/tzhaar-jad-unprotected-hit.test.cjs
// Leagues IV's "Survive a hit from TzTok-Jad without prayer": Jad's Magic or Ranged hit that lands (and the
// player is still alive two ticks after the hitsplat, with no protection prayer against its style on, tells the league.
// rsprox 227/00083: Protect from Magic on against Jad's Ranged hit still awards it, two ticks after the hitsplat (t8890 -> t8892).
const assert = require("node:assert/strict");
const { test } = require("node:test");

const emitted = [];
let resolved, cycle = 100;
const register = require("../plugins/minigames/tzhaar/CombatAchievements.TzhaarFightCaves");
register({
  core: {
    World: { getProcessCycle: () => cycle },
    CombatType: { 0: "MELEE", 1: "RANGED", 2: "MAGIC" },
    PrayerHandler: { PROTECT_FROM_MELEE: 1, PROTECT_FROM_MISSILES: 2, PROTECT_FROM_MAGIC: 3, isActivated: (player, id) => player.prayers.has(id) },
  },
  persistAttribute() {},
  onPlayerDealtDamage() {},
  onCombatHitResolved: (handler) => (resolved = handler),
  onCustomEvent() {},
  emitCustomEvent: (name, payload) => emitted.push([name, payload]),
});

const jad = (name = "TzTok-Jad") => ({ isNpc: () => true, getCurrentDefinition: () => ({ getName: () => name }) });
const player = (prayers = [], hitpoints = 50) => ({ isPlayer: () => true, prayers: new Set(prayers), hp: hitpoints, getHitpoints() { return this.hp; } });
const hit = (type, damage = 20) => ({ getCombatType: () => type, getTotalDamage: () => damage });
const MAGIC = 2, RANGED = 1, MELEE = 0;

/** Jad's hit on `target` this tick, then the tick passes; `during` runs on that tick after the hit (another attacker). */
function fires(attacker, target, h, during = () => {}) {
  emitted.length = 0;
  cycle += 10;
  resolved({ attacker, target, hit: h });
  during(target);
  register.tick(target);
  assert.equal(emitted.length, 0, "nothing on the hit's own tick");
  cycle += 1;
  register.tick(target);
  assert.equal(emitted.length, 0, "nothing on the tick after the hitsplat");
  cycle += 1;
  register.tick(target);
  register.tick(target);
  return emitted.filter(([name]) => name === "fight-caves:jad-hit-unprotected").length;
}

test("Jad's magic or ranged hit with no protection against it counts once, two ticks after the hitsplat", () => {
  assert.equal(fires(jad(), player(), hit(MAGIC)), 1);
  assert.equal(fires(jad(), player(), hit(RANGED)), 1);
});

test("the prayer against the hit's own style stops it; another protection prayer does not (rsprox 227/00083 t8892)", () => {
  assert.equal(fires(jad(), player([3]), hit(MAGIC)), 0, "protect from magic against magic");
  assert.equal(fires(jad(), player([2]), hit(RANGED)), 0, "protect from missiles against ranged");
  assert.equal(fires(jad(), player([3]), hit(RANGED)), 1, "protect from magic against Jad's ranged hit");
  assert.equal(fires(jad(), player([1]), hit(MAGIC)), 1, "protect from melee against magic");
});

test("a melee hit, a splash, a death or another monster do not", () => {
  assert.equal(fires(jad(), player(), hit(MELEE)), 0, "melee");
  assert.equal(fires(jad(), player(), hit(MAGIC, 0)), 0, "a splash");
  assert.equal(fires(jad(), player([], 0), hit(MAGIC)), 0, "dead");
  assert.equal(fires(jad("Tz-Kih"), player(), hit(MAGIC)), 0, "another monster");
});

test("another attacker's hit on the same tick that kills the player cancels it", () => {
  assert.equal(fires(jad(), player([], 10), hit(MAGIC, 5), (target) => { target.hp = 0; }), 0);
  assert.equal(fires(jad(), player([], 10), hit(MAGIC, 5), (target) => { target.hp = 5; }), 1, "survives both");
});

test("a hit from a run left behind does not count when the player enters again", () => {
  const target = player();
  emitted.length = 0;
  cycle += 10;
  resolved({ attacker: jad(), target, hit: hit(MAGIC) });
  register.finish(target, false);
  cycle += 5;
  register.tick(target);
  assert.equal(emitted.length, 0);
});
