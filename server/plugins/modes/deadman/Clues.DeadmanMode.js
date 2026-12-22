"use strict";

/**
 * Clue scrolls (Wiki: Accumulation charm, "Clue scroll drop rates ... are tripled"; Stockpiling charm, "Clue scroll
 * drops become stackable as scroll boxes. (The player can continue to acquire scroll boxes in excess of the standard
 * clue scroll cap.)"). Accumulation triples what a kill's tertiary clue entries, an impling jar's clue, and a clue geode,
 * nest or bottle come to; Stockpiling answers `treasure-trails:scroll-boxes` with boxes and no cap.
 */
const Common = require("./Common.DeadmanMode");

const { ACCUMULATION, STOCKPILING } = Common.CHARM;
const MULTIPLIER = 3;
const CLUE_SCROLL = /^clue scroll \(/i;

module.exports = function attach(api) {
  if (!Common.enabled(api)) return;
  const accumulating = (player) => Common.holds(player, ACCUMULATION);
  api.onCustomEvent("npc-drops:tertiary-chance", (request) => {
    if (Array.isArray(request.rules) && accumulating(request.player)) request.rules.push({ pattern: CLUE_SCROLL, multiplier: MULTIPLIER });
  });
  api.onCustomEvent("hunter:impling-clue-chance", (request) => {
    if (accumulating(request.player)) request.oneIn = Math.max(1, Math.ceil(request.oneIn / MULTIPLIER));
  });
  api.onCustomEvent("treasure-trails:vessel-chance", (request) => {
    if (accumulating(request.player)) request.multiplier *= MULTIPLIER;
  });
  api.onCustomEvent("treasure-trails:scroll-boxes", (request) => {
    if (!Common.holds(request.player, STOCKPILING)) return;
    request.unlocked = true;
    request.capacity = Number.POSITIVE_INFINITY;
  });
};
