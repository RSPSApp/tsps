"use strict";

/**
 * Vampyre juveniles and juvinates (docs/vampyre-juveniles.md): held by the Retainer special
 * attack of the Rod of Ivandis and the Ivandis, blisterwood and hallowed flails, turning into
 * mist to escape at a quarter of their hitpoints or less and Guthix balance used on a held one.
 */
const Common = require("./vampyrejuveniles/Common.VampyreJuveniles");
const { attachHold } = require("./vampyrejuveniles/Hold.VampyreJuveniles");
const { attachMist } = require("./vampyrejuveniles/Mist.VampyreJuveniles");
const { attachCure } = require("./vampyrejuveniles/Cure.VampyreJuveniles");

module.exports = {
  name: "VampyreJuveniles",
  description: "Lets the Retainer special attack hold vampyre juveniles and juvinates for 50 ticks, turns the roaming ones into mist that escapes at a quarter of their hitpoints or less and lets Guthix balance kill, cure or anger a held one.",
  members: true,
  register(api) {
    Common.init(api);
    attachHold(api);
    attachMist(api);
    attachCure(api);
  },
};
