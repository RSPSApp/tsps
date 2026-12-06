// Run after `yarn build`: node --test tests/prayer-ruinous-powers.test.cjs
// Ruinous Powers (Wiki): the second prayer book of Trailblazer Reloaded's relic. Ids 30-53 in the
// order the client draws them (children 9-32), lit as bits of varbit 14827.
const assert = require("node:assert/strict");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { PrayerHandler, PrayerData } = require("../dist/game/content/PrayerHandler");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");

function nativePlayer(t, prayer = 99) {
  const player = new Player(null);
  const varbits = [];
  const sender = new Proxy({}, { get: (_t, name) => (...args) => { if (name === "sendVarbit") varbits.push(args); return sender; } });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "sendMessage", () => {});
  player.getSkillManager().setMaxLevel(Skill.PRAYER, prayer, false);
  player.getSkillManager().setCurrentLevel(Skill.PRAYER, prayer, false);
  return { player, varbits, mask: () => varbits.filter(([id]) => id === 14827).at(-1)?.[1] };
}

test("book open: children 9-32 are prayers 30-53; closed: the standard map", (t) => {
  const { player } = nativePlayer(t);
  assert.equal(PrayerHandler.prayerIdForChild(9, player), 0);
  PrayerHandler.setRuinousBook(player, true);
  assert.equal(PrayerHandler.prayerIdForChild(9, player), PrayerHandler.REJUVENATION);
  assert.equal(PrayerHandler.prayerIdForChild(32, player), PrayerHandler.INTENSIFY);
  assert.equal(PrayerHandler.prayerIdForChild(33, player), null);
  assert.equal(PrayerData.prayerData.get(PrayerHandler.INTENSIFY).getPrayerName(), "Intensify");
});

test("swapping books sends the book varbit and switches every prayer off", (t) => {
  const { player, varbits } = nativePlayer(t);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PIETY);
  PrayerHandler.setRuinousBook(player, true);
  assert.ok(!PrayerHandler.isActivated(player, PrayerHandler.PIETY));
  assert.deepEqual(varbits.filter(([id]) => id === 14826).at(-1), [14826, 1]);
  PrayerHandler.setRuinousBook(player, false);
  assert.deepEqual(varbits.filter(([id]) => id === 14826).at(-1), [14826, 0]);
});

test("a Ruinous prayer lights its bit and respects its level", (t) => {
  const { player, mask } = nativePlayer(t, 70);
  PrayerHandler.setRuinousBook(player, true);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.ANCIENT_STRENGTH);
  assert.equal(mask(), 1 << 0);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.DECIMATE); // Prayer 82
  assert.ok(!PrayerHandler.isActivated(player, PrayerHandler.DECIMATE));
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.TRINITAS); // Prayer 72: still too high
  assert.equal(PrayerHandler.isActivated(player, PrayerHandler.ANCIENT_STRENGTH), true);
});

test("stat prayers replace each other; overheads replace each other", (t) => {
  const { player, mask } = nativePlayer(t);
  PrayerHandler.setRuinousBook(player, true);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.ANCIENT_STRENGTH);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.TRINITAS);
  assert.equal(mask(), 1 << 3);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.DAMPEN_MELEE);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.DAMPEN_MAGIC);
  assert.equal(mask(), (1 << 3) | (1 << 9));
});

test("boosts follow Trailblazer Reloaded's values (25% attack; Ancient Will and Trinitas add no magic damage)", (t) => {
  const { player } = nativePlayer(t);
  const on = (id) => { PrayerHandler.deactivatePrayers(player, false); PrayerHandler.activatePrayerPrayerId(player, id); };
  assert.equal(PrayerHandler.ruinousBoost(player, "attack"), 100);
  on(PrayerHandler.ANCIENT_STRENGTH);
  assert.deepEqual(["attack", "strength", "rangedAttack"].map((s) => PrayerHandler.ruinousBoost(player, s)), [120, 120, 100]);
  on(PrayerHandler.DECIMATE);
  assert.deepEqual(["attack", "strength"].map((s) => PrayerHandler.ruinousBoost(player, s)), [125, 127]);
  on(PrayerHandler.ANNIHILATE);
  assert.deepEqual(["rangedAttack", "rangedStrength"].map((s) => PrayerHandler.ruinousBoost(player, s)), [125, 127]);
  on(PrayerHandler.VAPORISE);
  assert.deepEqual(["magicAttack", "magicDamage"].map((s) => PrayerHandler.ruinousBoost(player, s)), [125, 40]);
  on(PrayerHandler.TRINITAS);
  assert.deepEqual(["attack", "rangedStrength", "magicAttack", "magicDamage"].map((s) => PrayerHandler.ruinousBoost(player, s)), [115, 115, 115, 0]);
  on(PrayerHandler.ANCIENT_WILL);
  assert.deepEqual(["magicAttack", "magicDamage", "attack"].map((s) => PrayerHandler.ruinousBoost(player, s)), [120, 0, 100]);
});

test("Dampen protects against its combat type only", (t) => {
  const { player } = nativePlayer(t);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.DAMPEN_RANGED);
  assert.equal(PrayerHandler.isProtecting(player, CombatType.RANGED), true);
  assert.ok(!PrayerHandler.isProtecting(player, CombatType.MELEE));
});
