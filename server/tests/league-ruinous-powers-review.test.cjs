// Run after `yarn build`: node --test tests/league-ruinous-powers-review.test.cjs
// Ruinous Powers (Trailblazer Reloaded): the quick-prayer orb, Protect Item, prayer-disables, the Ancient Vows'
// exclusivity, Fumus' Vow's conditions and Dampen's downside.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { PrayerHandler, PrayerData } = require("../dist/game/content/PrayerHandler");
const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
const { CombatType } = require("../dist/game/content/combat/CombatType");
const { PendingHit } = require("../dist/game/content/combat/hit/PendingHit");
const { CombatPoisonData } = require("../dist/game/task/impl/CombatPoisonEffect");
const { Equipment } = require("../dist/game/model/container/impl/Equipment");
const { Item } = require("../dist/game/model/Item");
const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { Skill } = require("../dist/game/model/Skill");
const { SkullType } = require("../dist/game/model/SkullType");
const { HitDamage } = require("../dist/game/content/combat/hit/HitDamage");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  CombatPoisonData.init();
});

function nativePlayer(t, prayer = 99) {
  const player = new Player(null);
  const sender = new Proxy({}, { get: () => () => sender });
  t.mock.method(player, "getPacketSender", () => sender);
  t.mock.method(player, "sendMessage", () => {});
  player.getSkillManager().setMaxLevel(Skill.PRAYER, prayer, false);
  player.getSkillManager().setCurrentLevel(Skill.PRAYER, prayer, false);
  return player;
}
const active = (player, id) => PrayerHandler.isActivated(player, id) === true;

test("the quick-prayer orb does nothing while the Ruinous book is open", (t) => {
  const player = nativePlayer(t);
  const quick = player.getQuickPrayers();
  quick.toggle(PrayerHandler.PROTECT_FROM_MELEE);
  quick.toggle(PrayerHandler.PROTECT_FROM_MISSILES);
  PrayerHandler.setRuinousBook(player, true);
  quick.handleButton(1500);
  assert.ok(!player.getPrayerActive().some(Boolean), "no standard prayers light");
  PrayerHandler.setRuinousBook(player, false);
  quick.handleButton(1500);
  assert.ok(player.getPrayerActive().some(Boolean), "with the standard book it still lights the selected prayers");
});

test("Ruinous Protect Item: refused under a red skull, counted by the Items Kept on Death preview", (t) => {
  const player = nativePlayer(t);
  PrayerHandler.setRuinousBook(player, true);
  CombatFactory.skull(player, SkullType.RED_SKULL, 300);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.RUINOUS_PROTECT_ITEM);
  assert.equal(active(player, PrayerHandler.RUINOUS_PROTECT_ITEM), false, "a red skull cannot use it");

  const kept = nativePlayer(t);
  PrayerHandler.setRuinousBook(kept, true);
  PrayerHandler.activatePrayerPrayerId(kept, PrayerHandler.RUINOUS_PROTECT_ITEM);
  assert.equal(active(kept, PrayerHandler.RUINOUS_PROTECT_ITEM), true);
  const source = require("node:fs").readFileSync(path.resolve(__dirname, "../plugins/interface/ItemsKeptOnDeath.plugin.js"), "utf8");
  assert.match(source, /isActivated\(player, PrayerHandler\.RUINOUS_PROTECT_ITEM\)/, "the preview reads the Ruinous prayer too");
});

test("a prayer-disable takes Dampen away and blocks it for the timer", (t) => {
  const player = nativePlayer(t);
  PrayerHandler.setRuinousBook(player, true);
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.DAMPEN_MELEE);
  assert.equal(active(player, PrayerHandler.DAMPEN_MELEE), true);
  CombatFactory.disableProtectionPrayers(player, 5);
  assert.equal(active(player, PrayerHandler.DAMPEN_MELEE), false, "switched off");
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.DAMPEN_MAGIC);
  assert.equal(active(player, PrayerHandler.DAMPEN_MAGIC), false, "and refused while disabled");
});

test("only one Ancient Vow is active at a time", (t) => {
  const player = nativePlayer(t);
  PrayerHandler.setRuinousBook(player, true);
  for (const id of PrayerHandler.RUINOUS_VOWS) PrayerHandler.activatePrayerPrayerId(player, id);
  assert.deepEqual(PrayerHandler.RUINOUS_VOWS.map((id) => active(player, id)), [false, false, false, true], "the last one wins");
});

test("Dampen takes 10% more, rounded down, from the other styles", (t) => {
  const player = nativePlayer(t);
  PrayerHandler.setRuinousBook(player, true);
  assert.equal(PrayerHandler.dampenWeakness(player, CombatType.MELEE), false, "no Dampen: nothing");
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.DAMPEN_MELEE);
  assert.equal(PrayerHandler.dampenWeakness(player, CombatType.MELEE), false, "its own style is protected");
  assert.equal(PrayerHandler.dampenWeakness(player, CombatType.MAGIC), true);
  const hits = [new HitDamage(25, 1)];
  const hit = { getHits: () => hits, getAttacker: () => ({}), getTarget: () => player, hasAppliedImpactProtection: () => false,
    bypassesProtectionPrayer: () => false, getProtectionType: () => CombatType.MAGIC, getCombatType: () => CombatType.MAGIC,
    markImpactProtectionApplied() {}, updateTotalDamage() {} };
  CombatFactory.applyProtectionPrayer(hit);
  assert.equal(hits[0].getDamage(), 27, "25 + floor(25 / 10)");
});

/** One melee hit with a poisoned weapon on a fresh Man, Fumus' Vow on; returns the target and the damage amounts queued on it. */
function fumusHit(t, prepare = () => {}) {
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NpcIdentifiers } = require("../dist/util/NpcIdentifiers");
  const { Location } = require("../dist/game/model/Location");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel), new Location(3222, 3218));
  player.setIndex(2600 + (fumusHit.n = (fumusHit.n ?? 0) + 2)); player.setUsername("fumusvow"); player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getEquipment().setItem(Equipment.WEAPON_SLOT, new Item(ItemIdentifiers.DRAGON_DAGGER_P_PLUS_PLUS_));
  player.setPrayerActive(PrayerHandler.FUMUS_VOW, true);
  const target = NPC.create(NpcIdentifiers.MAN, new Location(3223, 3218));
  target.setIndex(player.getIndex() + 1); target.setRegistered(true);
  t.after(() => { player.setRegistered(false); target.setRegistered(false); TaskManager.cancelTasks(player.getIndex()); TaskManager.cancelTasks(target); });
  prepare(target);
  const queued = [];
  const queue = target.getCombat().getHitQueue();
  const add = queue.addPendingDamage.bind(queue);
  t.mock.method(queue, "addPendingDamage", (hits) => { for (const each of hits) queued.push(each.getDamage()); add(hits); });
  const hit = new PendingHit(player, target, { type: () => CombatType.MELEE, accuracyDefenceType: () => undefined }, { damage: 1, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  t.mock.method(Math, "random", () => 0);
  try { CombatFactory.executeHit(hit); } finally { Math.random.mock.restore(); }
  return { target, queued };
}

const instant = (run) => run.queued.filter((damage) => damage > 1);

test("Fumus' Vow: a fresh poison adds its first hit; a re-poison over a lower severity does too", (t) => {
  const fresh = fumusHit(t);
  assert.equal(fresh.target.isPoisoned(), true);
  assert.ok(instant(fresh).length > 0, `a fresh poison adds its first hit (${fresh.queued})`);
});

test("Fumus' Vow: a re-poison over a lower severity hits", (t) => {
  const weaker = fumusHit(t, (npc) => { npc.setPoisonDamage(5); npc.setVenomed(false); });
  assert.ok(instant(weaker).length > 0, `queued ${weaker.queued}, poison ${weaker.target.getPoisonDamage()}`);
});

test("Fumus' Vow: nothing on a poison-immune, venomed or already stronger target", (t) => {
  const immune = fumusHit(t, (npc) => t.mock.method(npc.getCurrentDefinition(), "isPoisonImmune", () => true));
  assert.deepEqual(instant(immune), [], "an immune target is not hit");
});

test("Fumus' Vow: no extra hit on a venomed target", (t) => {
  assert.deepEqual(instant(fumusHit(t, (npc) => { npc.setPoisonDamage(6); npc.setVenomed(true); })), []);
});

test("Fumus' Vow: no extra hit on a stronger poison", (t) => {
  assert.deepEqual(instant(fumusHit(t, (npc) => { npc.setPoisonDamage(60); npc.setVenomed(false); })), []);
});
