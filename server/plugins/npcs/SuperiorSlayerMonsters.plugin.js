"use strict";

/**
 * Superior Slayer monsters whose attacks aren't their ordinary version's: the marble gargoyle, the greater abyssal
 * demon and the night beast (docs/superior-slayer-monsters.md, from data/superior-slayer-monsters.json). The
 * Nechryarch is in Nechryael.plugin.js and the Basilisk Sentinel in BasiliskKnights.plugin.js; how superiors appear,
 * leave and drop is ../skills/slayer/Superiors.Slayer.js.
 */
const Common = require("./superiors/Common.Superiors");
const MarbleGargoyle = require("./superiors/MarbleGargoyle.Superiors");
const GreaterAbyssalDemon = require("./superiors/GreaterAbyssalDemon.Superiors");
const NightBeast = require("./superiors/NightBeast.Superiors");

module.exports = {
  name: "SuperiorSlayerMonsters",
  description: "The marble gargoyle's melee, ranged and stone ball, the greater abyssal demon's four teleports and the night beast's magic and three-volley special.",
  members: true,
  register(api) {
    Common.bind(api);
    // Not the marble gargoyle's stoned form (MARBLE_GARGOYLE_2), nor the event worlds' versions: they don't fight like this.
    const { MARBLE_GARGOYLE, GREATER_ABYSSAL_DEMON, NIGHT_BEAST } = api.core.NpcIdentifiers;
    api.registerNpcCombatMethodProvider([MARBLE_GARGOYLE], MarbleGargoyle.combatMethod(), { singleton: false });
    api.registerNpcCombatMethodProvider([GREATER_ABYSSAL_DEMON], GreaterAbyssalDemon.combatMethod(), { singleton: false });
    api.registerNpcCombatMethodProvider([NIGHT_BEAST], NightBeast.combatMethod(), { singleton: false });
    api.onCustomEvent("combat:damage-apply", NightBeast.volleyLands);
  },
};
