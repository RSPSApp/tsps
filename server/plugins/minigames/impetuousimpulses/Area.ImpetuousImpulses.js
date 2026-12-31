"use strict";

/**
 * Puro-Puro itself: a wheat push is cancelled when its player leaves, and a logout inside is
 * moved to the entry field so the saved position is outside.
 * No temporary NPCs or objects are spawned by this plugin, so there is nothing else to
 * clean up on leave. The roaming spawn points are Roaming.ImpetuousImpulses.js and the imp
 * defenders Defenders.ImpetuousImpulses.js.
 */
const Entry = require("./Entry.ImpetuousImpulses");
const Wheat = require("./Wheat.ImpetuousImpulses");
const Roaming = require("./Roaming.ImpetuousImpulses");

/** The whole maze square, so the lane inside the enclosing walls counts too. */
const BOUNDS = Roaming.MAZE_BOUNDS;
const PLANE = 0;

let core;
let area;

/** The players currently in Puro-Puro. */
function players() {
  return area?.getPlayers() ?? [];
}

function init(api) {
  core = api.core;
}

function registerArea(api) {
  init(api);
  class PuroPuro extends core.Area {
    postLeave(mobile, logout) {
      if (!mobile.isPlayer()) return;
      Wheat.cancel(mobile.getAsPlayer());
      Entry.restoreMap(mobile.getAsPlayer());
      if (logout) Entry.leaveAtField(mobile.getAsPlayer());
    }
  }
  area = new PuroPuro([new core.Boundary(BOUNDS[0], BOUNDS[1], BOUNDS[2], BOUNDS[3], PLANE)]);
  api.registerArea(area);
}

module.exports = registerArea;
Object.assign(module.exports, { init, players, BOUNDS, PLANE, _test: { BOUNDS, PLANE } });
