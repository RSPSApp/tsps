"use strict";

/**
 * Kraken Cove multicombat and task gate (see ../Kraken.plugin.js for behaviour and sources).
 *
 * The boss fights beside four tentacles and cave krakens swarm the lake, so the cove
 * is multicombat throughout its Slayer-area box (plugins/skills/data/slayer-areas.json:
 * Kraken Cove [[2240, 9984, 2300, 10048]]). Per-area opt-in, as AreaManager requires
 * outside the Wilderness.
 *
 * Wiki: every creature in the cove can only be killed on a Kraken or cave kraken task,
 * so attacks here are refused unless slayer:on-task covers the target.
 */

const Shared = require("./Shared.Kraken");

/** [minX, minY, maxX, maxY] from the cove's Slayer-area box. */
const COVE = [2240, 9984, 2300, 10048];

/**
 * The public boss pool past the entrance crevice, [minX, minY, maxX, maxY]: east of the
 * cave-kraken lake's west shore and south of the crevice landing (2280, 10022), around the
 * boss whirlpool (2278, 10034) and its four tentacle whirlpools. Peek on the crevice counts
 * these (Wiki: Transcript:Crevice (Kraken Cove)).
 */
const BOSS_ROOM = [2268, 10018, 2292, 10048];

let coveArea = null;

/** Alive players in the public boss pool: a private room's tiles are the same but its people are not the public room's. */
function playersInBossRoom() {
  if (!coveArea) return [];
  const [minX, minY, maxX, maxY] = BOSS_ROOM;
  return coveArea.getPlayers().filter((player) => {
    const at = player?.getLocation?.();
    return !player?.getPrivateArea?.()
      && (player.getHitpoints?.() ?? 1) > 0
      && !!at && at.getZ?.() === 0
      && at.getX() >= minX && at.getX() <= maxX && at.getY() >= minY && at.getY() <= maxY;
  });
}

function areaClass() {
  const { Area, Boundary } = Shared.core();
  return class KrakenCoveArea extends Area {
    constructor() {
      super([new Boundary(COVE[0], COVE[2], COVE[1], COVE[3], 0)]);
    }

    getName() {
      return "Kraken Cove";
    }

    isMulti() {
      return true;
    }

    /** `slayer:task-only` (Tasks.Slayer.js): what canAttack refuses for want of a task, asked without a word to the player. */
    refusesOffTask(player, npc) {
      return !Shared.onTask(player, npc);
    }

    /** Only a player whose task covers the cove's monsters may attack them (Wiki). */
    canAttack(attacker, target) {
      if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return null;
      return this.refusesOffTask(attacker.getAsPlayer(), target) ? false : null;
    }
  };
}

function attach(api) {
  coveArea = new (areaClass())();
  api.registerArea(coveArea);
}

module.exports = { attach, areaClass, COVE, BOSS_ROOM, playersInBossRoom };
