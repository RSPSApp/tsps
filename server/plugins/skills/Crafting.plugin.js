/**
 * Crafting (Wiki: Crafting; facts and capture ids in docs/crafting.md): sewing leather and
 * hides, cutting gems and amethyst, gold and silver jewellery, glassblowing, pottery,
 * spinning and weaving, battlestaves, limestone bricks, and gems on silver sickles (b). Each unit is in ./crafting/.
 */
const Shared = require("./crafting/Shared.Crafting");

function stopCraftingOnInteractionCleared({ player }) {
  Shared.stopCrafting(player);
}

// The crafting tables as plain data, for a plugin that lists or plans crafting
// (crafting:describe): `data` is crafting.json, `itemIds` the id of every item name in it.
function describeCrafting(event) {
  const ids = Shared.getCore().ItemIds;
  const itemIds = {};
  const data = JSON.parse(JSON.stringify(Shared.DATA, (key, value) => {
    if (typeof value === "string" && Number.isInteger(ids[value])) itemIds[value] = ids[value];
    return value;
  }));
  event.source = { data, itemIds };
}

module.exports = {
  name: "Crafting",
  description: "Crafting: leather, gems, jewellery, glassblowing, pottery, spinning, weaving, battlestaves, snelms, limestone bricks and light orbs.",
  register(api) {
    Shared.attach(api);
    api.onCustomEvent("player:interaction-cleared", stopCraftingOnInteractionCleared);
    api.onCustomEvent("crafting:describe", describeCrafting);
    require("./crafting/Leather.Crafting")(api);
    require("./crafting/Gems.Crafting")(api);
    require("./crafting/Snelms.Crafting")(api);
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
