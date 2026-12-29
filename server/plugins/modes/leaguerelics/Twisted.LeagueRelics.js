"use strict";

const Common = require("./Common.LeagueRelics");
let effects;
const prayerTasks = new WeakMap();

function devotion({ player, drops }) {
  if (!Common.effectActive(player, effects.twistedDevotion) || !Array.isArray(drops)) return;
  for (const drop of drops) {
    if (drop.noted || !(drop.amount > 0)) continue;
    const name = Common.core.ItemDefinition.forId(drop.itemId)?.getName?.() ?? "";
    if (/^ensouled /i.test(name)) {
      drop.amount *= effects.twistedDevotion.heads;
      continue;
    }
    const lookup = { itemId: drop.itemId, bone: null };
    Common.api.emitCustomEvent("prayer:bone", lookup);
    if (!lookup.bone) continue;
    while (drop.amount > 0) {
      const request = { player, itemId: drop.itemId, scale: effects.twistedDevotion.boneXp, handled: false };
      Common.api.emitCustomEvent("prayer:bury", request);
      if (!request.handled) break;
      drop.amount--;
    }
  }
  for (let i = drops.length - 1; i >= 0; --i) if (drops[i].amount === 0) drops.splice(i, 1);
}
function drain(p, rate) { return Common.effectActive(p, effects.twistedDevotion) ? rate * effects.twistedDevotion.drain : rate; }

function resource(skill) {
  const { MINING, FISHING, WOODCUTTING } = Common.core.Skill;
  return !!skill && (skill === MINING || skill === FISHING || skill === WOODCUTTING);
}
function room(e) {
  if (!e.room && Common.effectActive(e.player, effects.twistedCourier) && (resource(e.skill) || e.skill === Common.core.Skill.FARMING) && Common.bankHasRoom(e.player, Common.core.ItemDefinition.unnotedId(e.itemId))) e.room = true;
}
function gather(e) {
  if (e.consumed || !resource(e.skill) || !(e.amount > 0)) return;
  const left = Math.max(0, e.amount - (e.stored || 0));
  if (Common.effectActive(e.player, effects.twistedCourier)) {
    if (left && Common.bank(e.player, Common.core.ItemDefinition.unnotedId(e.itemId), left)) e.stored = e.amount;
  } else if (Common.effectActive(e.player, effects.twistedHarvester)) {
    // Reserve room for the ordinary gather. Only the extra items bypass skill XP.
    const inv = e.player.getInventory();
    const capacity = inv.getAddableAmount(new Common.core.Item(e.itemId, left + e.amount * (effects.twistedHarvester.amount - 1)));
    const bonus = Math.max(0, Math.min(capacity - left, e.amount * (effects.twistedHarvester.amount - 1)));
    if (bonus) inv.adds(e.itemId, bonus);
    e.bonusAmount = (e.bonusAmount || 0) + bonus;
  }
}
function pick(e) {
  if (Common.effectActive(e.player, effects.twistedHarvester) && e.herb) {
    e.amount *= effects.twistedHarvester.amount;
    e.dropOverflow = true;
  }
  if (Common.effectActive(e.player, effects.twistedCourier) && Common.bank(e.player, Common.core.ItemDefinition.unnotedId(e.itemId), e.amount - e.stored)) e.stored = e.amount;
}
function growth(e) { if (Common.effectActive(e.player, effects.twistedHarvester)) e.rate *= effects.twistedHarvester.growth; }
function pack(e) { if (Common.effectActive(e.player, effects.twistedHarvester)) e.multiplier = effects.twistedHarvester.amount; }
function ore(e) {
  if (Common.effectActive(e.player, effects.twistedHarvester)) e.amount *= effects.twistedHarvester.amount;
  if (Common.effectActive(e.player, effects.twistedCourier)) e.banked = Common.bank(e.player, Common.core.ItemDefinition.unnotedId(e.itemId), e.amount);
}
function points(e) {
  if (e.minigame === "aerial-fishing" && Common.effectActive(e.player, effects.twistedHarvester)) e.points *= effects.twistedHarvester.amount;
  if (e.minigame === "wintertodt" && Common.effectActive(e.player, effects.twistedDinh)) e.points *= effects.twistedDinh.points;
}
function courier(e) { if (Common.effectActive(e.player, effects.twistedCourier)) e.bank = true; }
function cart(e) {
  if (Common.effectActive(e.player, effects.twistedCourier)) e.banked = Common.bank(e.player, Common.core.ItemDefinition.unnotedId(e.itemId), e.amount);
}
function offer(e) {
  if (!Common.effectActive(e.player, effects.twistedSelection)) return;
  e.choices = Number.MAX_SAFE_INTEGER;
  e.amount = "master";
  e.boss = true;
}
function contract(e) { if (Common.effectActive(e.player, effects.twistedSelection)) e.choose = true; }
function cold(e) { if (Common.effectActive(e.player, effects.twistedDinh)) e.protected = true; }
function blessing(player, target) {
  if (!Common.effectActive(player, effects.twistedBlessing) || !target?.isNpc?.()) return 1;
  const query = { player, npc: target, assignedOnly: true, onTask: false };
  Common.api.emitCustomEvent("slayer:on-task", query);
  return query.onTask ? effects.twistedBlessing.onTask : effects.twistedBlessing.offTask;
}
function accuracy(player, roll) {
  if (!Common.effectActive(player, effects.twistedBlessing)) return roll;
  return roll * blessing(player, Common.core.hitTargetOf(player));
}
function damage(e) {
  if (!e.accurate || !Common.effectActive(e.attacker, effects.twistedBlessing) || Common.isBuildingDerivedHit()) return;
  const rate = blessing(e.attacker, e.target);
  e.damage.setDamage(Math.floor(e.damage.getDamage() * rate));
}
function boxes(e) {
  if (!Common.effectActive(e.player, effects.twistedTreasure)) return;
  e.unlocked = true;
  e.capacity = Infinity;
}
function protect(player, hit, context = {}) {
  if (!Common.effectActive(player, effects.twistedResilience) || !context.attacker?.isNpc?.()) return;
  const before = hit.getDamage();
  hit.setDamage(Math.floor(hit.getUncappedDamage() * effects.twistedResilience.damage));
  hit.capTo(before);
}
function prayer({ player }) {
  if (!Common.effectActive(player, effects.twistedResilience) || prayerTasks.has(player)) return;
  const { Task, TaskManager, Skill } = Common.core;
  const task = new (class extends Task {
    constructor() { super(effects.twistedResilience.prayerTicks, player, false); }
    execute() {
      if (!player.isRegistered() || !Common.effectActive(player, effects.twistedResilience)) {
        prayerTasks.delete(player);
        this.stop();
        return;
      }
      const skills = player.getSkillManager(), max = skills.getMaxLevel(Skill.PRAYER);
      if (skills.getCurrentLevel(Skill.PRAYER) < max) skills.increaseCurrentLevel(Skill.PRAYER, 1, max);
    }
  })();
  prayerTasks.set(player, task);
  TaskManager.submit(task);
}

module.exports = function attach(api) {
  effects = Common.data.effects;
  api.onCustomEvent("npc-drops:generated", devotion);
  api.registerPrayerDrainRateModifier(drain);
  api.onCustomEvent("storage:gather", gather);
  api.onCustomEvent("storage:room", room);
  api.onCustomEvent("farming:pick", pick);
  api.onCustomEvent("farming:player-growth-rate", growth);
  api.onCustomEvent("farming:contract-reward", pack);
  api.onCustomEvent("blast-mine:collect", ore);
  api.onCustomEvent("minigame:points", points);
  api.onCustomEvent("wintertodt:reward", cart);
  api.onCustomEvent("wintertodt:bank-rewards", courier);
  api.onCustomEvent("blast-mine:bank-ores", courier);
  api.onCustomEvent("slayer:task-offer", offer);
  api.onCustomEvent("farming:contract-offer", contract);
  api.onCustomEvent("wintertodt:cold", cold);
  api.registerMeleeAttackAccuracyModifier(accuracy);
  api.registerRangedAttackAccuracyModifier(accuracy);
  api.registerMagicAttackAccuracyModifier(accuracy);
  api.onCombatHitDamage(damage);
  require("./Clues.LeagueRelics")(api, effects.twistedTreasure);
  api.onCustomEvent("treasure-trails:scroll-boxes", boxes);
  api.registerIncomingDamageModifier(protect, { reducesRoll: true });
  api.onCustomEvent("league:login", prayer);
  api.onCustomEvent("league:relic-unlocked", prayer);
};
