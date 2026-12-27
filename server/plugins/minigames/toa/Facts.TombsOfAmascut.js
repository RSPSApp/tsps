"use strict";

/** The Tombs of Amascut as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../../bosses/Banks.Bosses");
const Shared = require("./Shared.TombsOfAmascut");
const Crondis = require("./Crondis.TombsOfAmascut");
const Akkha = require("./Akkha.TombsOfAmascut");
const BaBa = require("./BaBa.TombsOfAmascut");
const Kephri = require("./Kephri.TombsOfAmascut");
const Zebak = require("./Zebak.TombsOfAmascut");
const Lobby = require("./Lobby.TombsOfAmascut");

const { INTERFACE, SCRIPT, VARBIT, ROOMS, PATHS, MAX_PARTY_SIZE } = Shared;
/** Where a player reads the Grouping Obelisk from. */
const OBELISK_SIDE = [3358, 9118, 0];
const QUICK = ["Quick-Enter", "Enter"];
const SQUARE = 64;
/** The middle of the two lanes on either side of the palm, between their statues. */
const LANES = [3929, 3943];
const uid = (group, child) => (group << 16) | child;

/** The map square a room is all of, at the level its party stands on. */
function square({ spawn }) {
  const [minX, minY] = [spawn.x, spawn.y].map((at) => Math.floor(at / SQUARE) * SQUARE);
  return { minX, maxX: minX + SQUARE - 1, minY, maxY: minY + SQUARE - 1, z: spawn.z };
}

const floorOf = ({ bounds: { minX, maxX, minY, maxY } }) => ({ minX, maxX, minY, maxY });
/** A room of a path: `title` as the game says it is won, and what begins it. */
const puzzle = (key, facts) => ({
  title: `Path of ${PATHS.find((path) => path.key === ROOMS[key].path).name}`, box: square(ROOMS[key]), floor: floorOf(ROOMS[key]),
  start: { loc: "Barrier", options: ["Quick-Pass", "Pass"] }, ...facts,
});

/** What waters the palm, and the statues whose spears cross the ways to the waterfalls. */
function crondis(core) {
  const { SPEAR_ROWS, SPEAR_PHASES, SPEAR_REACH, ACID_TIMING } = Crondis;
  const N = core.NpcIdentifiers;
  return puzzle("CRONDIS_PUZZLE", {
    on: { loc: "Entry", options: QUICK, tile: { x: 3924, y: 5280 } },
    container: { id: Crondis.CONTAINER, tiles: Crondis.CONTAINER_TILES, holds: Crondis.CONTAINER_FULL, spills: Crondis.SPILL_MESSAGE },
    waterfall: Crondis.WATERFALL_FULL,
    // From its mouth in the middle of the room to the fall at its end.
    lanes: LANES.flatMap((x) => [[5269, 5255, 5250], [5291, 5305, 5306]].map(([mouth, end, fall]) => ({ fall: { x: x - 3, y: fall }, mouth: { x, y: mouth }, end: { x, y: end }, floor: { minX: x - 2, maxX: x + 2, minY: Math.min(mouth, end), maxY: Math.max(mouth, end) } }))),
    palm: ["", "_2", "_3", "_4", "_5"].map((stage) => N[`COL_00FFFF_PALM_OF_RESOURCEFULNESS_COL${stage}`]),
    // Each spear strikes the tiles from its own to two past it, for three ticks of every ten since the challenge began.
    spears: {
      every: Crondis.SPEAR_CYCLE, strikes: [4, 5, 6], reach: SPEAR_REACH.TO,
      at: SPEAR_ROWS.flatMap((row, index) => SPEAR_PHASES[index].map((phase, spear) => {
        const east = spear >= 5;
        return { x: row.x + (east ? 4 : 2), y: row.y + (spear % 5) * 2 + (east ? 1 : 0), phase };
      })),
    },
    acid: { loc: Crondis.ACID, tiles: ACID_TIMING.TILES, first: ACID_TIMING.HIT_BASE_TICKS, tilesPerTick: ACID_TIMING.TILES_PER_TICK, north: 5280 },
    crocodile: N.CROCODILE_5,
  });
}

/** The room of a path's boss: through its crystal, and back with Osmumten. */
const lair = (core, key, facts) => ({
  title: ROOMS[key].name, box: square(ROOMS[key]), start: { loc: "Teleport crystal", options: ["Quick-Use", "Use"] },
  on: { npc: core.NpcIdentifiers.OSMUMTEN, options: ["Proceed", "Talk-to"], tile: ROOMS[key].osmumten }, ...facts,
});

function zebak(core) {
  const { GROUND_MIN, GROUND_MAX, MIDDLE, PROJECTILE, ANIMATION, POISON, ROAR_AFTER, VOLLEY } = Zebak;
  const N = core.NpcIdentifiers;
  const floor = { minX: GROUND_MIN.x, maxX: GROUND_MAX.x, minY: GROUND_MIN.y, maxY: GROUND_MAX.y };
  return lair(core, "CRONDIS_BOSS", {
    forms: [N.ZEBAK_2, N.ZEBAK_3], floor, middle: MIDDLE.y,
    // Two tiles off him, out of his bite.
    stand: { ...floor, minX: floor.minX + 2 },
    volleys: { lands: VOLLEY.SPLIT_TICKS + VOLLEY.HIT_TICKS, styles: { [PROJECTILE.MAGIC]: "magic", [PROJECTILE.MAGIC_ENRAGED]: "magic", [PROJECTILE.RANGED]: "ranged", [PROJECTILE.RANGED_ENRAGED]: "ranged" } },
    acid: Array.from({ length: 7 }, (_, look) => POISON + look), wave: [N.COL_00FFFF_WAVE_COL, N.COL_00FFFF_BLOODY_WAVE_COL],
    scream: { animation: ANIMATION.SCREAM, strikes: ROAR_AFTER.DUST.map((dust) => dust + 1), rock: N.COL_00FFFF_BOULDER_COL_4, shelter: 3 },
  });
}

function akkha(core) {
  const { QUADRANT_BASE, QUADRANT_LIGHTS, SHADOW_TILES, ANIMATION, DETONATION_FUSE } = Akkha;
  const N = core.NpcIdentifiers;
  return lair(core, "HET_BOSS", {
    floor: { minX: 3671, maxX: 3690, minY: 5398, maxY: 5417 }, base: { ...QUADRANT_BASE }, middle: { x: 3683, y: 5410 },
    // By form the style he strikes with, which is the one he prays against too.
    forms: { [N.AKKHA_2]: "melee", [N.AKKHA_3]: "ranged", [N.AKKHA_4]: "magic", [N.AKKHA_7]: "magic" }, last: N.AKKHA_7, fake: N.AKKHAS_SHADOW_2,
    shadow: { npc: N.AKKHAS_SHADOW, tiles: SHADOW_TILES.map((tile) => ({ ...tile })) },
    // A shadow's own quadrant, so many ticks after it winds up.
    slam: { animation: ANIMATION.SHADOW_BLAST, first: 2, last: 3 },
    // Each quadrant's light; after the last, all but the lit ones burn in the same order.
    lights: { ids: QUADRANT_LIGHTS.map(([id]) => id), every: 2, blast: 2, apart: 4 },
    mark: { says: "marked for detonation", fuse: DETONATION_FUSE },
    trail: [N.COL_00FFFF_ORB_OF_DARKNESS_COL_2, N.COL_00FFFF_ORB_OF_LIGHTNING_COL, N.COL_00FFFF_FROZEN_ORB_COL, N.COL_00FFFF_BURNING_ORB_COL], unstable: N.COL_00FFFF_UNSTABLE_ORB_COL,
  });
}

function baba(core) {
  const { BOULDER_STARTS, BOULDER_SIZE, GRAPHIC, ANIMATION, ROCK_LANDS, SARCOPHAGUS } = BaBa;
  const N = core.NpcIdentifiers;
  return lair(core, "APMEKEN_BOSS", {
    forms: [N.BA_BA, N.BA_BA_2, N.BA_BA_3], floor: { minX: 3798, maxX: 3818, minY: 5401, maxY: 5415 }, baboon: N.BABOON,
    // By the graphic in its middle: how far it reaches and when it lands.
    slam: { [GRAPHIC.SHADOW_SLOW]: { reach: 2, lands: 4 }, [GRAPHIC.SHADOW_SLOWEST]: { reach: 3, lands: 5 }, [GRAPHIC.SHADOW_FAST]: { reach: 3, lands: 2 } },
    fall: { graphic: GRAPHIC.RUBBLE_FALL, lands: 6 },
    // It does nothing to whoever stands beside rubble or a closed sarcophagus.
    rock: { animation: ANIMATION.THROW_ROCK, lands: ROCK_LANDS, rubble: N.COL_00FFFF_RUBBLE_COL_6, size: 3, coffin: SARCOPHAGUS },
    boulders: { form: N.BA_BA_3, cracked: N.COL_00FFFF_BOULDER_COL_6, whole: N.COL_00FFFF_BOULDER_COL_5, size: BOULDER_SIZE, lanes: BOULDER_STARTS.map(({ y }) => y) },
  });
}

function kephri(core) {
  const { FLIGHT, DUNG, EGG_FUSE } = Kephri;
  const N = core.NpcIdentifiers;
  return lair(core, "SCABARAS_BOSS", {
    forms: [N.KEPHRI, N.KEPHRI_3], asleep: N.KEPHRI_2, floor: floorOf(ROOMS.SCABARAS_BOSS), dung: DUNG,
    // The shadows of what falls, and the ticks until it lands.
    falls: Object.fromEntries(FLIGHT.map(({ shadow, ticks }) => [shadow, ticks])),
    eggs: { ids: [N.COL_00FFFF_EGG_COL, N.COL_00FFFF_EGG_COL_2], fuse: EGG_FUSE },
    guards: [N.ARCANE_SCARAB, N.SPITTING_SCARAB, N.SOLDIER_SCARAB], arcane: N.ARCANE_SCARAB, swarm: N.SCARAB_SWARM_6, agile: N.AGILE_SCARAB,
  });
}

function bossFight(core) {
  const { OVERVIEW, MANAGEMENT, OBELISK } = Lobby;
  const { LOBBY_RETURN, LOBBY, TOMBS_REGION, OBELISK_TILE } = Shared;
  const door = { id: OBELISK.ENTRY, tile: [LOBBY_RETURN.x, LOBBY_RETURN.y, 0] };
  return {
    npc: "Tumeken's Warden",
    restingStyle: null,
    bank: Banks.JALTEVAS_PYRAMID,
    lair: { ...TOMBS_REGION },
    entrance: { object: "Entry", options: { public: "Enter" }, tile: OBELISK_SIDE },
    exit: { object: "Exit", option: "Leave", tile: [ROOMS.MAIN_HALL.spawn.x, ROOMS.MAIN_HALL.spawn.y, 0] },
    tombs: {
      party: {
        board: OBELISK.LOC, option: "Inspect", most: MAX_PARTY_SIZE,
        list: { interface: INTERFACE.PARTY_OVERVIEW, script: SCRIPT.PARTY_LIST_ROW, buttons: Lobby.OVERVIEW_BUTTONS_UID, rows: Lobby.OVERVIEW_PARTY_LIST_UID, refresh: OVERVIEW.REFRESH, make: OVERVIEW.MAKE_PARTY, size: MAX_PARTY_SIZE },
        details: { interface: INTERFACE.PARTY_MANAGEMENT, applicant: SCRIPT.PARTY_APPLICANT_ROW, buttons: Lobby.MANAGEMENT_BUTTONS_UID, refresh: MANAGEMENT.REFRESH, apply: MANAGEMENT.MEMBER_OPTION, accept: MANAGEMENT.ACCEPT_FIRST },
        names: uid(INTERFACE.PARTY_OVERLAY, 5), state: VARBIT.PARTY_STATUS, inside: 2, door,
      },
      // What each raider's orb shows: nothing for no raider, up to 27 for their health, or one of these.
      slots: Array.from({ length: MAX_PARTY_SIZE }, (_, slot) => VARBIT.HUD_PLAYER_BASE + slot), mySlot: VARBIT.HUD_PLAYER_ME, dead: 30, elsewhere: 31,
      yes: ["Yes, and don't ask again.", "Yes."],
      began: "Challenge started:", won: "Challenge complete:", lost: "Your party failed to complete the challenge",
      rooms: {
        // The doors in the order they are taken in: a path that is done, or not the one chosen, has another door.
        nexus: { box: square(ROOMS.MAIN_HALL), doors: ["CRONDIS", "SCABARAS", "APMEKEN", "HET"].map((key) => PATHS.find((path) => path.key === key)).map(({ name, entrance }) => ({ loc: `Path of ${name}`, ...entrance })), below: { ...Shared.WARDENS_ENTRANCE }, options: QUICK },
        crondis: crondis(core), zebak: zebak(core), akkha: akkha(core), baba: baba(core), kephri: kephri(core),
      },
    },
  };
}

module.exports = { bossFight };
