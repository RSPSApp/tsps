"use strict";

/**
 * The hell-rat behemoths of Evil Dave's basement (Edgeville): each of the four sits in an alcove behind a curtain with four
 * doses of one spice, and only a cat fits in to fight it (Wiki, Hell-Rat Behemoth). The clicks and their words are in
 * hellratbehemoths/Curtains.HellRatBehemoths.js, the visit itself and its recording in Fight.HellRatBehemoths.js.
 *
 * The cat and its record belong to the Pets plugin (`pets:cats`, `pets:place`, `pets:behemoth-killed`), the subquest to Recipe
 * for Disaster (`recipe-for-disaster:rescue-status`), the task to Slayer (`slayer:credit-kill`).
 */
const Curtains = require("./hellratbehemoths/Curtains.HellRatBehemoths");
const Fight = require("./hellratbehemoths/Fight.HellRatBehemoths");

module.exports = {
  name: "HellRatBehemoths",
  description: "The four hell-rat behemoths behind the curtains in Evil Dave's basement: a cat fights one, fed through the curtain, for four doses of its spice.",
  members: true,
  register(api) {
    Fight.init(api);
    Curtains.init(api);
    Fight.attach(api);
    Curtains.attach(api);
  },
};
