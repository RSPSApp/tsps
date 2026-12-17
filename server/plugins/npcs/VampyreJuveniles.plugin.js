"use strict";

/**
 * Vampyre juveniles and juvinates (docs/vampyre-juveniles.md): held by the Retainer special
 * attack of the Rod of Ivandis and the Ivandis, blisterwood and hallowed flails, and turning into
 * mist to escape at a quarter of their hitpoints or less.
 */
const Common = require("./vampyrejuveniles/Common.VampyreJuveniles");
const { attachHold } = require("./vampyrejuveniles/Hold.VampyreJuveniles");
const { attachMist } = require("./vampyrejuveniles/Mist.VampyreJuveniles");

module.exports = {
  name: "VampyreJuveniles",
  description: "Lets the Retainer special attack hold vampyre juveniles and juvinates for 50 ticks, and turns the roaming ones into mist that escapes at a quarter of their hitpoints or less.",
  members: true,
  register(api) {
    Common.init(api);
    attachHold(api);
    attachMist(api);
  },
};
