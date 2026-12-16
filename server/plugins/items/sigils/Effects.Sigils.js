"use strict";

/**
 * The passive damage sigils (docs/deadman-sigils.md, Wiki: Sigil of Consistency / Aggression / Resistance / Titanium):
 * Consistency +1 damage on every landed hit; Aggression +10% damage dealt and +5% damage taken; Resistance 25% and
 * Titanium 60% less damage from monsters. An attuned sigil held in the inventory or bank is active (Common.attunedSigils).
 */
const { attunedSigils } = require("./Common.Sigils");

const OFFSET = { "Sigil of Consistency": 1 };
const DEALT = { "Sigil of Aggression": 1.1 };
const TAKEN = { "Sigil of Aggression": 1.05 };
const FROM_NPC = { "Sigil of Resistance": 0.75, "Sigil of Titanium": 0.4 };

module.exports = function attach(api) {
  const core = api.core;
  const names = (entity) => (entity?.isPlayer?.() ? attunedSigils(entity, core).map((entry) => entry.name) : []);

  api.onCombatHitDamage((event) => {
    const damage = event.damage;
    let amount = damage.getDamage();
    for (const name of names(event.attacker)) {
      if (OFFSET[name] && amount > 0) amount += OFFSET[name];
      if (DEALT[name]) amount = Math.floor(amount * DEALT[name]);
    }
    const worn = names(event.target);
    for (const name of worn) if (TAKEN[name]) amount = Math.ceil(amount * TAKEN[name]);
    // Resistance and Titanium do not stack (Wiki): the larger cut applies.
    const cut = Math.min(1, ...worn.map((name) => FROM_NPC[name] ?? 1));
    if (cut < 1 && event.attacker?.isNpc?.()) amount = Math.floor(amount * cut);
    if (amount !== damage.getDamage()) damage.setDamage(amount);
  });
};
