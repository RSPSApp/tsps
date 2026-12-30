"use strict";

/**
 * Impetuous Impulses: Puro-Puro, reached through the Zanaris crop circle or the roaming one the
 * Wandering impling shows (Hunter 17, not boostable), Elnock's equipment gift, jar sales and jar exchanges, and the magical wheat push.
 * Catching implings is already the Hunter plugin's (skills/hunter/Catching.Hunter.js); this
 * plugin adds the entry gate, the exit portal, Elnock, the wheat, the roaming spawns and the imp
 * defenders. Each unit lives in ./impetuousimpulses/.
 */
const Talk = require("./impetuousimpulses/Talk.ImpetuousImpulses");
const Entry = require("./impetuousimpulses/Entry.ImpetuousImpulses");
const Elnock = require("./impetuousimpulses/Elnock.ImpetuousImpulses");
const Wheat = require("./impetuousimpulses/Wheat.ImpetuousImpulses");
const Roaming = require("./impetuousimpulses/Roaming.ImpetuousImpulses");
const Defenders = require("./impetuousimpulses/Defenders.ImpetuousImpulses");
const JarGenerator = require("./impetuousimpulses/JarGenerator.ImpetuousImpulses");
const Area = require("./impetuousimpulses/Area.ImpetuousImpulses");
const Supplies = require("./impetuousimpulses/Supplies.ImpetuousImpulses");
const Storage = require("./impetuousimpulses/Storage.ImpetuousImpulses");
const JarSales = require("./impetuousimpulses/JarSales.ImpetuousImpulses");
const Gate = require("./impetuousimpulses/Gate.ImpetuousImpulses");

function talkToElnock(event) {
  return Talk.play(event, Elnock.variant(event));
}

module.exports = {
  name: "ImpetuousImpulses",
  description: "Adds Puro-Puro: the Zanaris and roaming crop circle entries, the Wandering impling's Check-gates, the exit portal, Elnock's equipment, jar sales and jar exchanges, his equipment storage, the magical wheat, roaming spawns and imp defenders freeing jarred implings.",
  members: true,
  _test: {
    init(api) {
      Entry.init(api);
      Elnock.init(api);
      Storage.init(api);
      JarSales.init(api);
      Wheat.init(api);
      Area.init(api);
      Roaming.init(api);
      Defenders.init(api);
    },
    enterCropCircle: Entry.enterCropCircle,
    fieldOf: Entry.fieldOf,
    moveToField: Entry.moveToField,
    portalOption: Entry.portalOption,
    ENTRY_ATTRIBUTE: Entry.ENTRY_ATTRIBUTE,
    DEFAULT_FIELD: Entry.DEFAULT_FIELD,
    gift: Elnock.gift,
    trade: Elnock.trade,
    elnock: Elnock._test,
    storage: Storage._test,
    jarSales: JarSales._test,
    GIFT_ATTRIBUTE: Elnock.GIFT_ATTRIBUTE,
    fastChance: Wheat.fastChance,
    mediumChance: Wheat.mediumChance,
    rollTier: Wheat.rollTier,
    pushThrough: Wheat.pushThrough,
    cancel: Wheat.cancel,
    TIERS: Wheat.TIERS,
    pushes: Wheat.pushes,
    xpEnabled: Wheat.xpEnabled,
    setXpEnabled: Wheat.setXpEnabled,
    WHEAT_XP_ATTRIBUTE: Wheat.WHEAT_XP_ATTRIBUTE,
    roaming: Roaming,
    defenders: Defenders,
    gate: Gate,
  },
  register(api) {
    Entry(api);
    Talk.register(api);
    api.onNpcInteraction("Elnock Inquisitor", { "Talk-to": talkToElnock });
    Elnock(api);
    Storage(api);
    JarSales(api);
    Supplies(api);
    JarGenerator(api);
    Wheat(api);
    Roaming(api);
    Defenders(api);
    Area(api);
    Gate(api);
  },
};
