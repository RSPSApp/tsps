"use strict";

/**
 * The Doom of Mokhaiotl as a player can learn it (Wiki: Doom of Mokhaiotl, Strategies), for sdk.data.server.bossFight("Doom of Mokhaiotl"):
 * what its orbs are prayed against with, what falls and when, and each of its turns from delve 1 to 8. Ids, tiles and timings are the plugin's own.
 */

const Banks = require("../Banks.Bosses");
const Shared = require("./Shared.DoomOfMokhaiotl");
const Boss = require("./Boss.DoomOfMokhaiotl");
const Burrow = require("./Burrow.DoomOfMokhaiotl");
const Hazards = require("./Hazards.DoomOfMokhaiotl");
const Shield = require("./Shield.DoomOfMokhaiotl");
const Acid = require("./Acid.DoomOfMokhaiotl");
const Rewards = require("./Rewards.DoomOfMokhaiotl");
const { delve } = require("./Delves.DoomOfMokhaiotl");

/** The lift to the Crypt of Tonali is a short walk from this one. */
const BANK = Banks.TAL_TEKLAN;
/** A rock's orbs have flown by so many ticks after it was thrown (two rocks one after another at delve 8). */
const ORBS_AFTER_ROCK = 14;
const LEVELS = [1, 2, 3, 4, 5, 6, 7, 8];
const { NPC, OBJECT, ARENA, DEEP, FLOOR, VARP, TILES } = Shared;

const bossFight = () => {
  const { ANIM, ORB, SHOCKWAVE, CHARGE } = Boss;
  const { BURROW, GFX, speed } = Burrow;
  const { INTERFACE, COMPONENT, POPUP } = Rewards;
  const { LARVA, ROCK } = Hazards;
  return {
    npc: NPC.DOOM,
    restingStyle: "ranged",
    bank: BANK,
    // The first delve's square and the one below it, floor for floor.
    lair: ARENA,
    floor: { ...FLOOR, z: 0 },
    centre: [TILES.BOSS.x + 2, TILES.BOSS.y + 2, 0],
    keepOff: 1,
    projectiles: Object.fromEntries(Object.entries(ORB).map(([style, { projectile }]) => [projectile, { style, foretold: { animation: ANIM.ROCK_THROW, within: ORBS_AFTER_ROCK } }])),
    fallingGraphics: { [ROCK.shadowGfx]: { landsAfter: ROCK.rockTicks } },
    pools: [Acid.ACID.loc],
    entrance: { object: OBJECT.GAP, tile: [TILES.LOBBY_GAP.x, TILES.LOBBY_GAP.y, 0], options: { private: "Jump-over" } },
    delve: {
      // Each level's square lies so far from the first's.
      deeper: { x: DEEP.dx, y: DEEP.dy }, varp: VARP.CURRENT_LEVEL,
      rock: OBJECT.ROCK,
      // Larvae: the one style each can be hurt with, or none for any but the one it prays (its head icon). Killed beside it they burst on it.
      larvae: {
        [NPC.LARVA]: {}, [NPC.LARVA_RANGED]: { style: "ranged" }, [NPC.LARVA_MAGIC]: { style: "magic" }, [NPC.LARVA_MELEE]: { style: "melee" },
        [NPC.GIANT_LARVA_RANGED]: { style: "ranged" }, [NPC.GIANT_LARVA_MAGIC]: { style: "magic" },
      },
      prayers: ["melee", "ranged", "magic"], burst: { hits: LARVA.explosion, reach: 1 },
      // The charge only a melee blow stops, so many ticks after its wind-up.
      charge: { animations: [ANIM.BEAM_CHARGE, ANIM.BEAM_LOOP], fires: CHARGE.ticks, icon: CHARGE.headIcon },
      // Its shielded form, which only demonbane and larvae bursting on it hurt (they come from `side`: x, y), and its burrowed one.
      shielded: { npc: NPC.DOOM_SHIELDED, fires: Shield.SHIELD.charge, side: Shield.SHIELD.sides[0] },
      // Each run goes the compass way the player is (the tick before the eye), `beyond` them, its corner staying in `stays`; the rocks on its way break,
      // and at the slam those no other rock shelters.
      burrowed: {
        runs: 3, first: BURROW.firstEye, again: BURROW.nextEyeAfterSlam, beyond: 4, stays: { ...Burrow.BOUNDS, z: 0 },
        npc: NPC.DOOM_BURROWED, eye: GFX.EYE, goes: BURROW.eyeTicks, speed: LEVELS.map(speed),
        slam: { animation: Burrow.ANIM.SLAM, from: 6, stops: 1, landsAfter: BURROW.slamLands, reach: BURROW.slamReach },
      },
      // The earth that comes up before a shockwave: the second one broken calls a shield (3x3) that walks to where the first was.
      wave: {
        earth: NPC.VOLATILE_EARTH, shield: NPC.EARTHEN_SHIELD, size: 3, landsAfter: SHOCKWAVE.lands, every: SHOCKWAVE.between,
        times: LEVELS.map((level) => delve(level).shockwaves), walks: LEVELS.map((level) => delve(level).shieldWalk), hits: SHOCKWAVE.damage[1],
      },
      hole: { object: OBJECT.BURROW_HOLE, down: "Descend", look: "Investigate" },
      // Its screen, by component; what it asks first comes in a popup, answered with a number (1: yes).
      screen: { interface: INTERFACE, claim: COMPONENT.CLAIM, bankAll: COMPONENT.BANK_ALL, leave: COMPONENT.LEAVE, popup: POPUP.GROUP },
    },
  };
};

module.exports = { bossFight };
