// Run: node --test tests/tzhaar-jad-unprotected-hit.test.cjs
// Leagues IV's "Survive a hit from TzTok-Jad without prayer": Jad's Magic or Ranged hit that lands (and the
// player lives) with no protection prayer on tells the league. rsprox 83 tick 8892 awards it that way.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const emitted = [];
let resolved;
const register = require("../plugins/minigames/tzhaar/CombatAchievements.TzhaarFightCaves");
register({
  core: {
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
const player = (prayers = [], hitpoints = 50, queued = 0) => ({ isPlayer: () => true, prayers: new Set(prayers), getHitpoints: () => hitpoints, getCombat: () => ({ getHitQueue: () => ({ getQueuedDamage: () => queued }) }) });
const hit = (type, damage = 20) => ({ getCombatType: () => type, getTotalDamage: () => damage });

function fires(attacker, target, h) {
  emitted.length = 0;
  resolved({ attacker, target, hit: h });
  return emitted.some(([name]) => name === "fight-caves:jad-hit-unprotected");
}

test("Jad's magic or ranged hit with no protection prayer counts", () => {
  assert.equal(fires(jad(), player(), hit(2)), true);
  assert.equal(fires(jad(), player(), hit(1)), true);
});

test("a protection prayer, a melee hit, a zero hit, a death or another monster do not", () => {
  assert.equal(fires(jad(), player([3]), hit(2)), false, "protect from magic on");
  assert.equal(fires(jad(), player([1]), hit(2)), false, "any protection prayer, as the task says");
  assert.equal(fires(jad(), player(), hit(0)), false, "melee");
  assert.equal(fires(jad(), player(), hit(2, 0)), false, "a splash");
  assert.equal(fires(jad(), player([], 0), hit(2)), false, "not survived");
  assert.equal(fires(jad(), player([], 10, 50), hit(2, 50)), false, "the queued hit kills: the HP only drops after it resolves");
  assert.equal(fires(jad(), player([], 10, 5), hit(2, 5)), true, "queued damage that leaves the player alive");
  assert.equal(fires(jad("Tz-Kih"), player(), hit(2)), false, "another monster");
});
