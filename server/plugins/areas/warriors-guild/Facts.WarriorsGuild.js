"use strict";

/** What a player knows of the Warriors' Guild, for sdk.data.server.bossFight("Warriors' Guild"): the animators, the tokens and the cyclopes' rooms. */

const Entrance = require("./Entrance.WarriorsGuild");
const Cyclopes = require("./Cyclopes.WarriorsGuild");
const Animator = require("./Animator.WarriorsGuild");

const title = (name) => name[0].toUpperCase() + name.slice(1);

function bossFight() {
  const { TOP_DOORS, TOP_LOBBY, BASEMENT_DOOR, BASEMENT_ROOM, METALS } = Cyclopes;
  const metals = METALS.map(title);
  return {
    npc: "Warriors' Guild",
    // Attack and Strength together, or either of them alone.
    levels: { together: Entrance.COMBINED_LEVEL, alone: Entrance.MAX_LEVEL },
    bank: [2843, 3542, 0],
    token: "Warrior guild token",
    animator: { object: "Magical Animator", option: "Animate", tile: [2851, 3537, 0], ticks: Animator.ATTACK_TICK },
    // Worst to best; each comes alive as "Animated <metal> armour" and pays more tokens than the one before.
    sets: metals.map((metal) => ({ foe: `Animated ${metal} Armour`, pieces: ["full helm", "platebody", "platelegs"].map((piece) => `${metal} ${piece}`) })),
    entry: Cyclopes.ENTRY_TOKENS,
    perMinute: Cyclopes.TOKENS_PER_MINUTE,
    foe: "Cyclops",
    timeUp: "Your time is up, please make your way to the exit.",
    defenders: [...metals, "Dragon"].map((metal) => `${metal} defender`),
    // Which defender the top floor drops next: 1 for the first of the list.
    nextVarbit: Cyclopes.DEFENDER_TIER_VARBIT,
    floors: {
      top: {
        door: { object: "Door", option: "Open", tile: [TOP_DOORS.x, TOP_DOORS.ys[0], TOP_DOORS.z] },
        outside: [TOP_DOORS.x - 1, TOP_DOORS.ys[0], TOP_DOORS.z],
        areas: [
          { minX: TOP_DOORS.x, maxX: 2877, minY: 3534, maxY: 3557, z: TOP_DOORS.z },
          { minX: TOP_LOBBY.minX, maxX: TOP_LOBBY.maxX, minY: TOP_LOBBY.maxY + 1, maxY: 3557, z: TOP_DOORS.z },
        ],
      },
      // Opened by the best defender of the top floor; it drops the last of the list.
      basement: {
        door: { object: "Door", option: "Open", tile: [BASEMENT_DOOR.x, BASEMENT_DOOR.y, BASEMENT_DOOR.z] },
        outside: [BASEMENT_DOOR.x, BASEMENT_DOOR.y, BASEMENT_DOOR.z],
        areas: BASEMENT_ROOM.map((area) => ({ ...area, z: BASEMENT_DOOR.z })),
      },
    },
  };
}

module.exports = { bossFight };
