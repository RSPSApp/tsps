"use strict";

/**
 * Vampyre juveniles and juvinates (docs/vampyre-juveniles.md): held by the Retainer special
 * attack of the Rod of Ivandis and the Ivandis, blisterwood and hallowed flails.
 */
const Common = require("./vampyrejuveniles/Common.VampyreJuveniles");
const { attachHold } = require("./vampyrejuveniles/Hold.VampyreJuveniles");

module.exports = {
  name: "VampyreJuveniles",
  description: "Lets the Retainer special attack hold vampyre juveniles and juvinates, which then stand still and do not attack for 50 ticks.",
  members: true,
  register(api) {
    Common.init(api);
    attachHold(api);
  },
};
