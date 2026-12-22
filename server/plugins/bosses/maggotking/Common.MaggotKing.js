"use strict";

const fs = require("node:fs");
const path = require("node:path");

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "maggot-king.json"), "utf8"));
const BUSY_VARBIT = 12393;
const MINIMAP_STATE_VARBIT = 6719;
/**
 * The entrance board's "Read" op: its cache 243 entry renames op 1 to "" while this varbit is 0..0, and the client drops
 * an option with no name, so the board lists Examine only until the flag is set. Live unlocks it on the first entry in
 * the lair (https://oldschool.runescape.wiki/w/Scoreboard_(Maggot_King)).
 */
const SCOREBOARD_READ_VARBIT = 15449;
const OVERLAY_ATMOSPHERE_UID = (164 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

let api = null;
let core = null;

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

function questComplete(player) {
  const request = { player, key: data.questKey, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

/** Runs `action` `ticks` ticks from now (at least one). */
function later(ticks, action) {
  const { Task, TaskManager } = core;
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

/** The screen fading to black (`out`) or back (fade_overlay, script 948, 50 cycles), as recorded. */
function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: FADE_SCRIPT, args }],
  });
}

function closeFade(player) {
  player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
}

const loc = ([x, y, z = 0]) => new core.Location(x, y, z);

module.exports = {
  init, data, loc, questComplete, later, fade, closeFade,
  BUSY_VARBIT, MINIMAP_STATE_VARBIT, OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, FADE_SCRIPT, FADE_CYCLES,
  SCOREBOARD_READ_VARBIT,
  api: () => api, core: () => core,
};
