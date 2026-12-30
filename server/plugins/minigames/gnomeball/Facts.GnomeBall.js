"use strict";

/** What a player knows of Gnome Ball, for sdk.data.server.bossFight("Gnome Ball"): the pitch, who hands out the ball, and what the score says. */

const Pitch = require("./Pitch.GnomeBall");

/** Before the referee, just inside the gate. */
const KICK_OFF = [2385, 3488, 0];

function bossFight(core) {
  const { getItem, getNpc } = core.CacheDefinitions;
  const { minX, maxX, minY, maxY, plane } = Pitch.PITCH;
  return {
    npc: "Gnome Ball",
    pitch: { minX, maxX, minY, maxY, z: plane },
    start: KICK_OFF,
    referee: { npc: getNpc.call(core.CacheDefinitions, core.NpcIdentifiers.GNOME_BALL_REFEREE).name, option: "Talk-to" },
    /** What asks for a ball, the first time and after. */
    /** Femi stands at the Stronghold's gate, and asks a newcomer for a hand before letting them in. */
    femi: "Okay then.",
    answers: ["Okay then, I'll have a go.", "I just want to play."],
    ball: getItem.call(core.CacheDefinitions, Pitch.GNOMEBALL).name,
    goal: { object: Pitch.GOAL_NAME, option: "Shoot" },
    score: { varbit: Pitch.SCORE_VARBIT, toWin: Pitch.GOALS_PER_GAME },
  };
}

module.exports = { bossFight };
