/**
 * What a task asks about the hit that killed a monster, noted as that hit lands: the death event comes
 * ticks later, when the freeze may be over and the player may have changed weapon.
 *   KillingHit.finishers(api, accepts)  a WeakMap of npc -> the player whose attack killed it, for the
 *                                       attacks `accepts({ player, target, hit })` takes when they are made
 *   KillingHit.whileHeld(npc)           whether it was held in place when it died ("whilst he is immobilised")
 */

/** npc -> { tick, source, godsword }: the last freeze or bind that took hold on it. */
const holds = new WeakMap();
/** NPCs that were held in place when their killing hit landed. */
const heldAtDeath = new WeakSet();

let core;

const tick = () => core.World.getProcessCycle();

/** Anything that freezes or binds: ice spells, Bind and its like, grasps, a weapon's effect. */
function frozen({ target, source }) {
  if (target?.isNpc?.()) holds.set(target, { tick: tick(), source, godsword: false });
}

/**
 * Wiki, Sleeping Giant: "The Zamorak godsword's special attack cannot be used to complete this task." Ours:
 * the same for Rex, whose page lists curse, grasp and ice spells and no godsword.
 */
function godswordFroze({ attacker, target, hit }) {
  const hold = holds.get(target);
  if (!hold || hold.source !== attacker || hold.tick !== tick()) return;
  const godsword = core.CombatSpecial.getById("zamorak_godsword");
  if (godsword && hit?.getCombatMethod?.() === godsword.getCombatMethod()) hold.godsword = true;
}

function damageApplied({ target }) {
  const hold = holds.get(target);
  if (!hold || target.getHitpoints() > 0) return;
  holds.delete(target);
  if (!hold.godsword && target.getTimers().has(core.TimerKey.FREEZE)) heldAtDeath.add(target);
}

function finishers(api, accepts) {
  const byNpc = new WeakMap();
  api.onPlayerDealtDamage(({ player, target, hit }) => {
    if (!target?.isNpc?.() || !accepts({ player, target, hit })) return;
    for (const damage of hit.getHits()) damage.onApplied((taken) => {
      if (taken > 0 && target.getHitpoints() <= 0) byNpc.set(target, player);
    });
  });
  return byNpc;
}

module.exports = function attachKillingHit(api) {
  core = api.core;
  api.onCustomEvent("combat:frozen", frozen);
  api.onCombatHitResolved(godswordFroze);
  api.onCustomEvent("combat:damage-applied", damageApplied);
};

Object.assign(module.exports, { finishers, whileHeld: (npc) => heldAtDeath.has(npc) });
