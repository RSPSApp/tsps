"use strict";

/**
 * The members storage items (docs/storage-items.md), on members worlds only: the coal bag, gem bag, gem pouch, fish
 * barrel, log basket, plank sack, tackle box, the Hunters' Guild meat and fur pouches, the Mastering Mixology reagent
 * pouch and the rest below, and death's handling of the containers' contents. They join StorageItems.plugin.js, which
 * loads first and sets up what they share.
 */
const Events = require("./storage/Events.StorageItems");

module.exports = {
  name: "StorageItems (members)",
  description: "Adds the coal bag, gem bag, gem pouch, fish barrel, log basket, plank sack, tackle box, meat and fur pouches and reagent pouch, filled by gathering skills.",
  members: true,
  dependsOn: ["StorageItems"],
  register(api) {
    Events.attachDeaths(api);
    require("./storage/CoalBag.StorageItems")(api);
    require("./storage/GemBag.StorageItems")(api);
    require("./storage/GemSack.StorageItems")(api);
    require("./storage/GemPouch.StorageItems")(api);
    require("./storage/FishBarrel.StorageItems")(api);
    require("./storage/LogBasket.StorageItems")(api);
    require("./storage/PlankSack.StorageItems")(api);
    require("./storage/TackleBox.StorageItems")(api);
    require("./storage/HuntsmansKit.StorageItems")(api);
    require("./storage/HunterPouches.StorageItems")(api);
    require("./storage/ReagentPouch.StorageItems")(api);
    require("./storage/FlamtaerBag.StorageItems")(api);
    require("./storage/Coffin.StorageItems")(api);
    require("./storage/Knapsack.StorageItems")(api);
  },
};
