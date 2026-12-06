/**
 * Unnatural Selection (https://oldschool.runescape.wiki/w/Unnatural_Selection), Trailblazer League
 * (2020)'s tier 4 relic: you choose your Slayer assignment, superiors appear 1 in 25, always drop a clue
 * if they can and roll their standard drop table six times. The choice is Culling Spree's offer
 * (Offer.Slayer.js, `slayer:task-offer`) with every eligible task listed; the superior's rolls and clue
 * are Bloodthirsty's (Reloaded) in the same hooks.
 */
const Common = require("./Common.LeagueRelics");

const CLUE_SCROLL = /^clue scroll \(/i;
/** Superiors that spawned for an owner of the relic. */
const ours = new WeakSet();

module.exports = function attach(api) {
  const effect = Common.data.effects.unnaturalSelection;
  const active = (player) => Common.effectActive(player, effect);

  api.onCustomEvent("slayer:task-offer", (request) => {
    if (!active(request.player)) return;
    request.choices = effect.taskChoices;
    request.amount = { min: effect.taskAmount[0], max: effect.taskAmount[1] };
  });
  api.onCustomEvent("slayer:superior-spawn", (request) => {
    if (active(request?.player)) request.chance = Math.min(request.chance, effect.superiorOneIn);
  });
  api.onCustomEvent("slayer:superior-spawned", ({ player, superior }) => {
    if (superior && active(player)) ours.add(superior);
  });
  api.onCustomEvent("slayer:superior-rewards", (rewards) => {
    if (!active(rewards.player)) return;
    // Six rolls in all on the normal monster's table; what the superior's own table rolls counts.
    const own = { player: rewards.player, npc: rewards.npc, npcId: rewards.npc.getId?.(), rolls: 1 };
    api.emitCustomEvent("npc-drops:table-rolls", own);
    rewards.extraRolls = Math.max(rewards.extraRolls, Math.max(0, effect.superiorRolls - (Number.isInteger(own.rolls) ? Math.max(1, own.rolls) : 1)));
  });
  api.onCustomEvent("npc-drops:tertiary-chance", (request) => {
    if (!Array.isArray(request.rules) || !request.npc || !ours.has(request.npc) || !active(request.player)) return;
    request.rules.push({
      pattern: CLUE_SCROLL,
      guarantee: true,
      accept: (entry) => {
        const tier = /\(([a-z]+)\)/i.exec(entry.name ?? "")?.[1]?.toLowerCase();
        if (!tier) return false;
        const check = { player: request.player, tier, allowed: null };
        api.emitCustomEvent("treasure-trails:can-receive", check);
        return check.allowed !== false;
      },
    });
  });
};
