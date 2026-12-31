"use strict";

/** The Tombs of Amascut as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../../bosses/Banks.Bosses");
const Shared = require("./Shared.TombsOfAmascut");
const Crondis = require("./Crondis.TombsOfAmascut");
const Akkha = require("./Akkha.TombsOfAmascut");
const BaBa = require("./BaBa.TombsOfAmascut");
const Het = require("./Het.TombsOfAmascut");
const Kephri = require("./Kephri.TombsOfAmascut");
const Rewards = require("./Rewards.TombsOfAmascut");
const Apmeken = require("./Apmeken.TombsOfAmascut");
const Scabaras = require("./Scabaras.TombsOfAmascut");
const Wardens = require("./Wardens.TombsOfAmascut");
const Zebak = require("./Zebak.TombsOfAmascut");
const Lobby = require("./Lobby.TombsOfAmascut");

const { ABANDON, INTERFACE, SCRIPT, VARBIT, ROOMS, PATHS, MAX_PARTY_SIZE } = Shared;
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

/** Three by three tiles of stone. */
const block = ({ x, y }) => ({ minX: x, maxX: x + 2, minY: y, maxY: y + 2 });

function het(core) {
  const N = core.NpcIdentifiers;
  const rising = [Het.BREAKABLE_RISING, Het.BREAKABLE_END_RISING, Het.SOLID_RISING, Het.SOLID_END_RISING];
  return puzzle("HET_PUZZLE", {
    floor: { minX: 3670, maxX: 3690, minY: 5270, maxY: 5290 }, on: { loc: "Entry", options: QUICK, tile: { x: 3668, y: 5280 } },
    // A wall that rises is, once it stands, the object before it.
    walls: { rising, breakable: rising.slice(0, 2).map((id) => id - 1), solid: rising.slice(2).map((id) => id - 1) },
    mirrors: { loose: Het.MIRROR, fixed: Het.MIRROR_FIXED, dirty: Het.MIRROR_DIRTY, item: Het.MIRROR_ITEM }, carries: Het.LOOSE_MIRRORS.length,
    beam: { x: Het.BEAM_START.x, y: Het.BEAM_START.y, way: "W", every: Het.BEAM_INTERVAL, graphics: Object.values(Het.BEAM_GRAPHIC) },
    shield: block(Het.SHIELD_TILE), stops: [block(Het.CASTER_TILE), block(Het.SEAL_TILE)],
    seal: { weak: N.COL_00FFFF_HETS_SEAL_WEAKENED_COL, side: { x: Het.SEAL_TILE.x + 1, y: Het.SEAL_TILE.y - 1 }, north: { x: Het.SEAL_TILE.x + 1, y: Het.SEAL_TILE.y + 3 } },
    orb: N.COL_00FFFF_ORB_OF_DARKNESS_COL,
  });
}

function scabaras(core) {
  const { BUTTON_OFFSET, CHAMBERS, CHAMBER_FLOOR, PASSAGE_SIDES, PLATFORM_SIDES } = Scabaras;
  const N = core.NpcIdentifiers;
  return puzzle("SCABARAS_PUZZLE", {
    on: { loc: "Entry", options: QUICK, tile: { x: 3578, y: 5280 } },
    // In the order the game numbers them: north and south, first those to the west. Each done opens a gate of the other way.
    chambers: CHAMBERS.map(({ base }) => ({ base: { ...base } })), chamber: { ...CHAMBER_FLOOR }, stairs: { x: 3534 }, sides: CHAMBERS.slice(0, 2).map(({ base }) => ({ x: 3532, y: base.y + 3 })),
    crossings: [{ loc: Scabaras.PASSAGE, x: PASSAGE_SIDES.north.x }, { loc: Scabaras.PLATFORM, x: PLATFORM_SIDES.north.x }],
    // A step on one turns it and those beside it in the ring.
    lights: { plate: Scabaras.LIGHT_PLATE, lit: Scabaras.LIGHT_ACTIVE, offsets: Scabaras.LIGHT_OFFSETS },
    // Every step adds what the plate is worth: by value, where they lie.
    sums: { plates: Scabaras.SUM_OFFSETS.map((_, value) => Scabaras.SUM_PLATE_BASE + value), offsets: Scabaras.SUM_OFFSETS, tablet: { loc: Scabaras.SUM_TABLET, offset: BUTTON_OFFSET }, fails: Scabaras.GRAPHIC.SMALL_ROCKS },
    memory: { plate: Scabaras.MEMORY_PLATE, shown: Scabaras.MEMORY_YELLOW, offsets: Scabaras.MEMORY_OFFSETS, button: { loc: Scabaras.PRESSURE_BUTTON, offset: BUTTON_OFFSET, shows: Scabaras.SEQUENCE_LENGTH } },
    obelisks: { dark: N.COL_00FFFF_OBELISK_COL, lit: N.COL_00FFFF_OBELISK_COL_2, option: "Hit" }, rocks: { graphic: Scabaras.GRAPHIC.ROCKFALL, lands: Scabaras.ROCK_TICKS },
    match: { down: Scabaras.MATCH_DOWN_BASE, up: Scabaras.MATCH_UP_BASE, count: Scabaras.MATCH_OFFSETS.length, middle: Scabaras.MIDDLE_Y, from: 3565 },
    scarab: N.SCARAB,
  });
}

function apmeken(core) {
  const { HAZARD } = Apmeken;
  const N = core.NpcIdentifiers, I = core.ItemIdentifiers;
  return puzzle("APMEKEN_PUZZLE", {
    on: { loc: "Entry", options: QUICK, tile: { x: 3821, y: 5280 } },
    crates: [{ loc: Apmeken.POTION_CRATE, item: I.NEUTRALISING_POTION }, { loc: Apmeken.HAMMER_CRATE, item: I.HAMMER }], potion: I.NEUTRALISING_POTION,
    vents: Apmeken.VENTS, support: Apmeken.ROOF, supports: Apmeken.ROOFS, pool: Apmeken.VENOM_POOL,
    // What whoever holds Apmeken's Sight is shown, and what they tell the rest; it is judged so many ticks later.
    judged: Apmeken.HAZARD_JUDGED_AFTER,
    hazards: [
      { kind: HAZARD.VENTS, shown: "strange fumes coming from holes", says: "Vents!", mended: "You neutralise the fumes", repeat: "have already been neutralised" },
      { kind: HAZARD.ROOF, shown: "an issue with the roof supports", says: "Roof!", mended: "You repair the damaged roof support", repeat: "has already been repaired" },
      { kind: HAZARD.CORRUPTION, shown: "corruption beginning to take hold", says: "Corruption, to me!", mended: "neutralises your corruption", repeat: "guides your group into overcoming" },
    ],
    // The style each kind always falls to, how it strikes itself, and in which order they are best dealt with.
    baboons: [
      { ids: [N.VOLATILE_BABOON], weak: "ranged", strikes: null, blasts: true, last: 0 },
      { ids: [N.BABOON_SHAMAN], weak: "ranged", strikes: "magic", last: 1 },
      { ids: [N.CURSED_BABOON], weak: "ranged", strikes: null, last: 2 },
      { ids: [N.BABOON_MAGE, N.BABOON_MAGE_2], weak: "ranged", strikes: "magic", last: 3 },
      { ids: [N.BABOON_THROWER, N.BABOON_THROWER_2], weak: "melee", strikes: "ranged", last: 3 },
      { ids: [N.BABOON_BRAWLER, N.BABOON_BRAWLER_2], weak: "magic", strikes: "melee", last: 3 },
      { ids: [N.BABOON_THRALL], weak: "melee", strikes: "melee", last: 4 },
    ],
  });
}

/** The room of a path's boss: through its crystal, and back with Osmumten. */
const lair = (core, key, facts) => ({
  title: ROOMS[key].boss, box: square(ROOMS[key]), start: { loc: "Teleport crystal", options: ["Quick-Use", "Use"] },
  on: { npc: core.NpcIdentifiers.OSMUMTEN, options: ["Proceed", "Talk-to"], tile: ROOMS[key].osmumten }, ...facts,
});

function zebak(core) {
  const { GROUND_MIN, GROUND_MAX, MIDDLE, PROJECTILE, ANIMATION, POISON, ROAR_AFTER, VOLLEY_FLIGHT } = Zebak;
  const N = core.NpcIdentifiers;
  const floor = { minX: GROUND_MIN.x, maxX: GROUND_MAX.x, minY: GROUND_MIN.y, maxY: GROUND_MAX.y };
  return lair(core, "CRONDIS_BOSS", {
    forms: [N.ZEBAK_2, N.ZEBAK_3], floor, middle: MIDDLE.y,
    // Two tiles off him, out of his bite.
    stand: { ...floor, minX: floor.minX + 2 },
    volleys: { lands: VOLLEY_FLIGHT.splitTicks + VOLLEY_FLIGHT.hitTicks, styles: { [PROJECTILE.MAGIC]: "magic", [PROJECTILE.MAGIC_ENRAGED]: "magic", [PROJECTILE.RANGED]: "ranged", [PROJECTILE.RANGED_ENRAGED]: "ranged" } },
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

/** The Wardens' two arenas: the obelisk with the one that rises, and the last one's floor. */
function wardens(core) {
  const { OBELISK_MIDDLE, TRAP_OBJECTS, GRAPHIC, PROJECTILE } = Wardens;
  const N = core.NpcIdentifiers;
  const { DIVINE } = PROJECTILE;
  return {
    title: ROOMS.WARDENS_P1.boss, box: square(ROOMS.WARDENS_P1), floor: floorOf(ROOMS.WARDENS_P1),
    start: { loc: "Teleport crystal", options: ["Quick-Use", "Use"] }, ready: { npc: N.OSMUMTEN_2, option: "Begin" },
    // The pyramids stand four ticks before their blades run.
    blades: { ids: Object.values(TRAP_OBJECTS).flatMap((id) => [id, id + 2]), size: 3, first: 3, last: 9 },
    balls: { lands: 11, styles: { [PROJECTILE.ELIDINIS_BALL]: "apart", [PROJECTILE.TUMEKEN_BALL]: "together" } },
    obelisk: {
      id: N.COL_00FFFF_OBELISK_COL_4, middle: { ...OBELISK_MIDDLE }, lightning: 2,
      // Lines that close in on it and widen as they do: never over the diagonals.
      beam: { warns: GRAPHIC.WARN.BEAM, warnTicks: 3, lines: [{ upright: true, first: 8, reach: 12 }, { upright: false, first: 14, reach: 11 }] },
      wheel: { graphic: GRAPHIC.WHEEL_START, lands: 3 },
      // The tiles straight out from its middle are spared.
      skulls: { shadow: GRAPHIC.INCOMING, projectile: PROJECTILE.SKULL_BOMB, lands: 4, reach: 3 },
    },
    // By form the style that breaks its shield.
    styles: { [N.ELIDINIS_WARDEN_3]: "magic", [N.TUMEKENS_WARDEN_3]: "magic", [N.ELIDINIS_WARDEN_4]: "ranged", [N.TUMEKENS_WARDEN_4]: "ranged" },
    down: [N.ELIDINIS_WARDEN_5, N.TUMEKENS_WARDEN_5], cores: [N.COL_00FFFF_CORE_COL, N.COL_00FFFF_CORE_COL_2],
    volleys: { lands: 3, styles: { [PROJECTILE.MAGE]: "magic", [PROJECTILE.RANGED]: "ranged", [DIVINE.melee]: "melee", [DIVINE.magic]: "magic", [DIVINE.ranged]: "ranged" } },
  };
}

function lastWarden(core) {
  const { ANIMATION, GRAPHIC, PROJECTILE } = Wardens;
  const { ZEBAK, ZEBAK_LEVELLED } = PROJECTILE;
  const N = core.NpcIdentifiers;
  return {
    title: ROOMS.WARDENS_P3.boss, box: square(ROOMS.WARDENS_P3), floor: { minX: 3926, maxX: 3946, minY: 5157, maxY: 5165 },
    on: { loc: "Teleport crystal", options: ["Quick-Use", "Use"], tile: { x: 3936, y: 5157 }, anyone: true },
    forms: [N.TUMEKENS_WARDEN_7, N.ELIDINIS_WARDEN_7], siphon: N.COL_00FFFF_ENERGY_SIPHON_COL,
    // What falls, by its shadow: so many ticks after it, or (null) when the graphic itself shows.
    falls: { ...Object.fromEntries([0, 1, 2, 3].map((look) => [GRAPHIC.FLOOR_BASE + look, null])), [GRAPHIC.THUNDER_INCOMING]: 3, [GRAPHIC.INCOMING]: 3, [GRAPHIC.RUBBLE]: 6, [GRAPHIC.RUBBLE_FASTER]: 3 },
    phantom: { npc: N.AKKHAS_PHANTOM, styles: { [ANIMATION.AKKHA_RANGED]: "ranged", [ANIMATION.AKKHA_MAGE]: "magic" } },
    volleys: { lands: 8, styles: Object.fromEntries([ZEBAK, ZEBAK_LEVELLED].flatMap((ids) => Object.entries(ids).map(([style, id]) => [id, style]))) },
  };
}

/** The burial chamber: a chest for each of the party, and the sarcophagus of whoever found something in it. */
const rewards = () => ({
  box: square(ROOMS.REWARD), landing: { x: Rewards.SPIRIT_SPOT.x, y: Rewards.SPIRIT_SPOT.y + 2 }, options: ["Open", "Search"],
  chests: Rewards.SLOT_CHESTS.map(([loc, varbit]) => ({ loc, varbit })), mine: Rewards.CHEST_STATE.MINE,
  sarcophagus: { locs: [...Rewards.SARCOPHAGUS_IDS], varbit: Rewards.VARBIT_SARCOPHAGUS, mine: Rewards.SARCOPHAGUS_STATE.MINE },
  full: Rewards.VARBIT_CHEST_FULL, loot: { interface: INTERFACE.LOOT, inventory: Rewards.LOOT_INVENTORY, bankAll: Rewards.LOOT_COMPONENT.BANK_ALL, takeAll: Rewards.LOOT_COMPONENT.INVENTORY_ALL },
  on: { npc: [...Rewards.VAULT_SPIRITS], options: ["Leave", "Talk-to"] },
});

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
        names: uid(INTERFACE.PARTY_OVERLAY, 5),
        // A party without invocations, at raid level 0: in its row on the list and on its own screen, and how whoever leads gets it there.
        mode: { name: "0", column: MAX_PARTY_SIZE + 3, script: SCRIPT.PARTY_MANAGEMENT_INIT, argument: 3, index: 0, choose: MANAGEMENT.CLEAR_ALL, says: "Yes.", begins: "has entered the Tombs of Amascut" },
        state: VARBIT.PARTY_STATUS, inside: 2, door,
      },
      // What each raider's orb shows: nothing for no raider, up to 27 for their health, or one of these.
      slots: Array.from({ length: MAX_PARTY_SIZE }, (_, slot) => VARBIT.HUD_PLAYER_BASE + slot), mySlot: VARBIT.HUD_PLAYER_ME, dead: 30, elsewhere: 31,
      yes: ["Yes, and don't ask again.", "Yes.", ABANDON],
      began: "Challenge started:", won: "Challenge complete:", lost: "Your party failed to complete the challenge",
      rooms: {
        // The doors in the order they are taken in: a path that is done, or not the one chosen, has another door.
        nexus: { box: square(ROOMS.MAIN_HALL), doors: ["CRONDIS", "SCABARAS", "APMEKEN", "HET"].map((key) => PATHS.find((path) => path.key === key)).map(({ name, entrance }) => ({ loc: `Path of ${name}`, ...entrance })), below: { ...Shared.WARDENS_ENTRANCE }, options: QUICK },
        crondis: crondis(core), het: het(core), apmeken: apmeken(core), scabaras: scabaras(core), zebak: zebak(core), akkha: akkha(core), baba: baba(core), kephri: kephri(core), wardens: wardens(core), lastWarden: lastWarden(core), rewards: rewards(),
      },
    },
  };
}

module.exports = { bossFight };
