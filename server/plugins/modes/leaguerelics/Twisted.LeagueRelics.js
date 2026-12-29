"use strict";

// Twisted League only. Slots in player attributes are one-based; tiers start at zero.
const Common = require("./Common.LeagueRelics");
const prayerTasks = new WeakMap();
function has(p, tier, slot) {
  return p?.getProfile?.() === "league" && Number(p.getAttribute("league:type")) === 1
    && Common.chosen(p)[tier] === slot;
}

function devotion({ player, drops }) {
  if (!has(player, 0, 3) || !Array.isArray(drops)) return;
  for (const drop of drops) {
    if (drop.noted || !(drop.amount > 0)) continue;
    const name = Common.core.ItemDefinition.forId(drop.itemId)?.getName?.() ?? "";
    if (/^ensouled /i.test(name)) {
      drop.amount *= 2;
      continue;
    }
    const lookup = { itemId: drop.itemId, bone: null };
    Common.api.emitCustomEvent("prayer:bone", lookup);
    if (!lookup.bone) continue;
    while (drop.amount > 0) {
      const request = { player, itemId: drop.itemId, scale: 4, handled: false };
      Common.api.emitCustomEvent("prayer:bury", request);
      if (!request.handled) break;
      drop.amount--;
    }
  }
  for (let i = drops.length - 1; i >= 0; --i) if (drops[i].amount === 0) drops.splice(i, 1);
}
function drain(p, rate) { return has(p, 0, 3) ? rate / 2 : rate; }

function resource(skill) {
  const { MINING, FISHING, WOODCUTTING } = Common.core.Skill;
  return !!skill && (skill === MINING || skill === FISHING || skill === WOODCUTTING);
}
function room(e) {
  if (!e.room && has(e.player, 1, 2) && (resource(e.skill) || e.skill === Common.core.Skill.FARMING) && Common.bankHasRoom(e.player, e.itemId)) e.room = true;
}
function gather(e) {
  if (e.consumed || !resource(e.skill) || !(e.amount > 0)) return;
  const left = Math.max(0, e.amount - (e.stored || 0));
  if (has(e.player, 1, 2)) {
    if (left && Common.bank(e.player, e.itemId, left)) e.stored = e.amount;
  } else if (has(e.player, 1, 1)) {
    // Reserve room for the ordinary gather. Only the extra items bypass skill XP.
    const inv = e.player.getInventory();
    const capacity = inv.getAddableAmount(new Common.core.Item(e.itemId, left + e.amount * 2));
    const bonus = Math.max(0, Math.min(capacity - left, e.amount * 2));
    if (bonus) inv.adds(e.itemId, bonus);
    e.bonusAmount = (e.bonusAmount || 0) + bonus;
  }
}
function pick(e) {
  if (has(e.player, 1, 1) && e.herb) {
    e.amount *= 3;
    e.dropOverflow = true;
  }
  if (has(e.player, 1, 2) && Common.bank(e.player, e.itemId, e.amount - e.stored)) e.stored = e.amount;
}
function growth(e) { if (has(e.player, 1, 1)) e.rate *= 5; }
function pack(e) { if (has(e.player, 1, 1)) e.multiplier = 3; }
function ore(e) {
  if (has(e.player, 1, 1)) e.amount *= 3;
  if (has(e.player, 1, 2)) e.banked = Common.bank(e.player, e.itemId, e.amount);
}
function points(e) {
  if (e.minigame === "aerial-fishing" && has(e.player, 1, 1)) e.points *= 3;
  if (e.minigame === "wintertodt" && has(e.player, 3, 1)) e.points *= 3;
}
function courier(e) { if (has(e.player, 1, 2)) e.bank = true; }
function cart(e) {
  if (has(e.player, 1, 2)) e.banked = Common.bank(e.player, e.itemId, e.amount);
}
function offer(e) {
  if (!has(e.player, 1, 3)) return;
  e.choices = Number.MAX_SAFE_INTEGER;
  e.amount = "master";
  e.boss = true;
}
function contract(e) { if (has(e.player, 1, 3)) e.choose = true; }
function cold(e) { if (has(e.player, 3, 1)) e.protected = true; }
function blessing(player, target) {
  if (!has(player, 3, 2) || !target?.isNpc?.()) return 1;
  const query = { player, npc: target, assignedOnly: true, onTask: false };
  Common.api.emitCustomEvent("slayer:on-task", query);
  return query.onTask ? 1.3 : 1.1;
}
function accuracy(player, roll) {
  if (!has(player, 3, 2)) return roll;
  return roll * blessing(player, Common.core.hitTargetOf(player));
}
function damage(e) {
  if (!e.accurate || !has(e.attacker, 3, 2) || Common.isBuildingDerivedHit()) return;
  const rate = blessing(e.attacker, e.target);
  e.damage.setDamage(Math.floor(e.damage.getDamage() * rate));
}
function boxes(e) {
  if (!has(e.player, 3, 3)) return;
  e.unlocked = true;
  e.capacity = Infinity;
}
function protect(player, hit, context = {}) {
  if (!has(player, 4, 2) || !context.attacker?.isNpc?.()) return;
  const before = hit.getDamage();
  hit.setDamage(Math.floor(hit.getUncappedDamage() / 2));
  hit.capTo(before);
}
function prayer({ player }) {
  if (!has(player, 4, 2) || prayerTasks.has(player)) return;
  const { Task, TaskManager, Skill } = Common.core;
  const task = new (class extends Task {
    constructor() { super(6, player, false); }
    execute() {
      if (!player.isRegistered() || !has(player, 4, 2)) {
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
  require("./Clues.LeagueRelics")(api, { league: 1, key: "twisted-3-2", clueOneIn: 10, vesselMultiplier: 10, implingJars: false, maxCasketRolls: false });
  api.onCustomEvent("treasure-trails:scroll-boxes", boxes);
  api.registerIncomingDamageModifier(protect, { reducesRoll: true });
  api.onCustomEvent("league:login", prayer);
  api.onCustomEvent("league:relic-unlocked", prayer);
};
