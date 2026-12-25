/**
 * Crafting (Wiki: Crafting; facts and capture ids in docs/crafting.md): sewing leather, hides
 * and the pheasant costume, cutting gems and amethyst, gold and silver jewellery, glassblowing,
 * pottery, spinning and weaving, battlestaves, limestone bricks, gems on silver sickles (b), and
 * the items made by using one item with a tool or another (crab armour, Broodoo shields and others)
 * and the Confliction gauntlets.
 * Each unit is in ./crafting/.
 */
const Shared = require("./crafting/Shared.Crafting");

function stopCraftingOnInteractionCleared({ player }) {
  Shared.stopCrafting(player);
}

module.exports = {
  name: "Crafting",
  config: {
    "Crafting:tickRateMultiplier": require("./SkillActions").tickRateConfig("making items and pottery"),
  },
  description: "Crafting: leather, the pheasant costume, gems, jewellery, glassblowing, pottery, spinning, weaving, battlestaves, snelms, crab armour and other assembled items, limestone bricks and light orbs.",
  register(api) {
    Shared.attach(api);
    api.onCustomEvent("player:interaction-cleared", stopCraftingOnInteractionCleared);
    require("./crafting/Leather.Crafting")(api);
    require("./crafting/PheasantCostume.Crafting")(api);
    require("./crafting/ClothesPouch.Crafting")(api);
    require("./crafting/Gems.Crafting")(api);
    require("./crafting/Snelms.Crafting")(api);
    require("./crafting/Assembly.Crafting")(api);
    require("./crafting/ConflictionGauntlets.Crafting")(api);
    require("./crafting/Limestone.Crafting")(api);
    require("./crafting/Buttons.Crafting")(api);
    require("./crafting/Jewellery.Crafting")(api);
    require("./crafting/Glassblowing.Crafting")(api);
    require("./crafting/LightOrbs.Crafting")(api);
    require("./crafting/Pottery.Crafting")(api);
    require("./crafting/Spinning.Crafting")(api);
    require("./crafting/Battlestaves.Crafting")(api);
    require("./crafting/GemSickles.Crafting")(api);
    require("./crafting/WallOfFlame.Crafting")(api);
  },
};
