"use strict";

/**
 * The Wilderness God Wars Dungeon's large cavern (https://oldschool.runescape.wiki/w/Wilderness_God_Wars_Dungeon):
 * the gods' followers attack as in the main dungeon, unless the player wears something of their god.
 *
 * It is Wilderness, not a part of the main dungeon: an actor holds one area, so this one runs the Wilderness
 * plugin's own rules ("wilderness:rules"), and it keeps no essence or kill count.
 *
 * Multi-way combat: "The large cavern in which the followers fight is a multi-way combat zone" (Wiki), and rsprox 1463
 * (rev 224, a normal world) has the multi-way varbit on throughout it.
 */
const Common = require("./Common.GodWars");
const Combat = require("./Combat.GodWars");

/** The cavern the followers stand in; the small entrance cavern above it is on plane 3 and holds none. */
const CAVERN = { minX: 3008, maxX: 3071, minY: 10112, maxY: 10175, z: 0 };

function createCavernArea(api) {
  const { Area, Boundary } = api.core;
  let wildernessRules = null;
  /** Asked on first use, once every plugin has registered. */
  const rules = () => {
    if (!wildernessRules) {
      const request = { rules: null };
      api.emitCustomEvent("wilderness:rules", request);
      wildernessRules = request.rules;
    }
    return wildernessRules;
  };

  class WildernessGodWarsDungeon extends Area {
    isMulti() {
      return true;
    }

    process(mobile) {
      rules()?.process(mobile);
    }

    postEnter(mobile) {
      rules()?.postEnter(mobile);
    }

    postLeave(mobile, logout) {
      rules()?.postLeave(mobile, logout);
    }

    canAttack(attacker, target, method) {
      // Aviansies fly here too (Wiki, Aviansie).
      if (Combat.deniesMelee(attacker, target, method) === false) return false;
      return rules()?.canAttack(attacker, target, method) ?? null;
    }

    canTeleport(player, wildernessLevelLimit) {
      return rules()?.canTeleport(player, wildernessLevelLimit) ?? null;
    }

    npcAggressionTolerance(player, npc) {
      return rules()?.npcAggressionTolerance(player, npc) ?? null;
    }

    npcAggression(player, npc) {
      return Common.followerAggression(player, npc);
    }
  }
  return new WildernessGodWarsDungeon([new Boundary(CAVERN.minX, CAVERN.maxX, CAVERN.minY, CAVERN.maxY, CAVERN.z)]);
}

function attachWildernessDungeon(api) {
  api.registerArea(createCavernArea(api));
}

module.exports = { attachWildernessDungeon, CAVERN };
