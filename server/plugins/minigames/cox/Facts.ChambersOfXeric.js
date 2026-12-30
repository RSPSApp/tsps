"use strict";

/** The Chambers of Xeric as a player can learn them, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../../bosses/Banks.Bosses");
const Shared = require("./Shared.ChambersOfXeric");
const Layout = require("./Layout.ChambersOfXeric");
const { ROOM_TILES, OLM, OLM_TILES } = require("./Map.ChambersOfXeric");
const Lobby = require("./Lobby.ChambersOfXeric");
const { TAB } = require("./Raid.ChambersOfXeric");
const Tekton = require("./Tekton.ChambersOfXeric");
const Vanguards = require("./Vanguards.ChambersOfXeric");
const Guardians = require("./Guardians.ChambersOfXeric");
const Mystics = require("./Mystics.ChambersOfXeric");
const Shamans = require("./Shamans.ChambersOfXeric");
const Muttadiles = require("./Muttadiles.ChambersOfXeric");
const Vasa = require("./Vasa.ChambersOfXeric");
const Vespula = require("./Vespula.ChambersOfXeric");
const IceDemon = require("./IceDemon.ChambersOfXeric");
const Thieving = require("./Thieving.ChambersOfXeric");
const Tightrope = require("./Tightrope.ChambersOfXeric");
const Crabs = require("./Crabs.ChambersOfXeric");
const Olm = require("./Olm.ChambersOfXeric");
const Rewards = require("./Rewards.ChambersOfXeric");
const Supplies = require("./Supplies.ChambersOfXeric");
const Resources = require("./Resources.ChambersOfXeric");

const ELDER_MAUL_IMPACT = 2805;
const BOARD_SIDE = [1246, 3560, 0];
const uid = (group, component) => (group << 16) | component;
const values = (table) => Object.values(table);

/**
 * A room as it lies on the map, where its three versions are side by side. All are entered from the south, and the way on is by the side of
 * the version (`chambers.versions`). `shut`: the objects and `guards`: the NPCs that say it isn't done yet; `gates`: what closes behind those
 * who go in, and is passed with a click.
 */
function room(key, facts = {}) {
  const { chunkY, plane } = Layout.ROOMS[key];
  return { y: chunkY * 8, z: plane, ...facts };
}

function rooms() {
  const { FORM } = Tekton;
  return {
    start: room("RAID_START"),
    upstairs: room("FLOOR_START_UPSTAIRS"),
    end: room("FLOOR_END_DOWNSTAIRS", { hole: "Hole" }),
    scavengers: room("SMALL_SCAVENGER_RUNT"), beasts: room("LARGE_SCAVENGER_BEAST"),
    farm: room("RESOURCES_A"), garden: room("RESOURCES_B"),
    tekton: room("TEKTON", {
      title: "Tekton", posts: Tekton.ANVIL_TILES.map((at) => [at]), shut: [Tekton.OBJECT.CRYSTAL], gates: [Tekton.OBJECT.FIRE], npcs: values(FORM), anvil: FORM.ANVIL, idle: FORM.IDLE, fights: [FORM.FIGHTING, FORM.ENRAGED_FIGHTING],
      sparks: { projectile: Tekton.SPARK.PROJECTILE, radius: 1 },
    }),
    vanguards: room("VANGUARD", {
      title: "Vanguards", posts: Vanguards.SPOTS, shut: [Vanguards.CRYSTAL], buried: Vanguards.FORM.BURIED, shell: Vanguards.FORM.SHELL, mends: Vanguards.ANIM.HEAL,
      // What each strikes with, and what it is worst against.
      forms: { [Vanguards.FORM.MELEE]: { strikes: "melee", weak: "magic" }, [Vanguards.FORM.RANGED]: { strikes: "ranged", weak: "melee" }, [Vanguards.FORM.MAGIC]: { strikes: "magic", weak: "ranged" } },
    }),
    guardians: room("GUARDIANS", { title: "Guardians", shut: [Guardians.OBJECT.BLOCKER], npcs: Guardians.NPC.GUARDIANS, rock: { projectile: Guardians.ROCK, radius: 1 }, rows: Guardians.GUARDIAN_TILES.map((tiles) => tiles.slice(2)), posts: Guardians.GUARDIAN_TILES.map((tiles) => tiles.slice(0, 2)) }),
    mystics: room("DARK_ALTAR_ROOM", { title: "Skeletal Mystics", shut: [Mystics.OBJECT.MARK], npcs: Mystics.NPC.MYSTICS, posts: Mystics.SPAWNS, portals: [Mystics.OBJECT.PORTAL_START, Mystics.OBJECT.PORTAL_MIDDLE], option: "Travel-End" }),
    shamans: room("LIZARDMEN_SHAMAN", {
      title: "Lizardman Shamans", guards: [...Shamans.NPC.SHAMANS, Shamans.NPC.SPAWN], gates: [Shamans.OBJECT.TENDRIL], npcs: Shamans.NPC.SHAMANS, posts: Shamans.SHAMAN_TILES.map((tiles, version) => [...tiles, Shamans.BLOCKER_TILES[version][0][1]]),
      spawn: { npc: Shamans.NPC.SPAWN, radius: Shamans.SPAWN_BLAST.RADIUS }, acid: { projectile: Shamans.ACID, radius: 2 }, jump: { animation: Shamans.ANIM.JUMP, lands: Shamans.JUMP_TICKS, radius: 1 },
    }),
    muttadiles: room("MUTTADILES", { title: "Muttadiles", posts: Muttadiles.SMALL_TILES.map((at) => [at]), shut: [Shared.OBJECT.CRYSTAL], gates: [Muttadiles.OBJECT.TENDRILS], small: Muttadiles.NPC.SMALL, large: Muttadiles.NPC.LARGE, magic: Muttadiles.FLIGHT.MAGIC.id }),
    vasa: room("VASA_NISTIRIO", {
      title: "Vasa Nistirio", posts: Vasa.CENTRE_TILES.map((at) => [at]), shut: [Vasa.OBJECT.EXIT], gates: [Vasa.OBJECT.FIRE], rocks: Vasa.NPC.ROCKS, walks: Vasa.NPC.VASA, siphons: Vasa.NPC.SIPHONING, crystal: Vasa.NPC.CRYSTAL,
      centres: Vasa.CENTRE_TILES.map(({ x, y }) => ({ x: x + 2, y: y + 2 })), boulder: { projectile: Vasa.GFX.BOULDER, radius: 1 },
      // He takes everyone up, sets half of them down beside him and the others by the walls, and bursts: the more are by him, the less it is.
      special: { animation: Vasa.ANIM.SWIRL, sets: Vasa.SPECIAL.TELEPORT, lands: Vasa.SPECIAL.BLAST, near: Vasa.NEAR_RANGE, shares: 4 },
    }),
    vespula: room("VESPULA", {
      title: "Vespula", posts: Vespula.PORTAL_TILES.map((at) => [at]), shut: [Vespula.OBJECT.BOIL], gates: [Vespula.OBJECT.TENDRIL], forms: [Vespula.NPC.VESPULA, Vespula.NPC.ENRAGED, Vespula.NPC.LANDED], portal: Vespula.NPC.PORTAL, soldiers: [Vespula.NPC.SOLDIER, Vespula.NPC.SOLDIER_LANDED], drains: Vespula.PORTAL.REACH,
    }),
    iceDemon: room("ICE_DEMON", {
      title: "Ice Demon", guards: [IceDemon.NPC.FROZEN, IceDemon.NPC.DEMON], frozen: IceDemon.NPC.FROZEN, demon: IceDemon.NPC.DEMON, posts: IceDemon.DEMON_TILES.map((tiles) => [tiles[2]]), harmedBy: [...IceDemon.DEMONBANE],
      braziers: [IceDemon.OBJECT.BRAZIER, IceDemon.OBJECT.LIT_BRAZIER], unlit: IceDemon.OBJECT.BRAZIER, kindling: { item: IceDemon.KINDLING, most: IceDemon.KINDLING_CAP }, sapling: Resources.OBJECT.SAPLING,
      tools: [{ loc: Resources.OBJECT.BRONZE_AXE, item: "(^|[^k])axe$" }, { loc: Resources.OBJECT.TINDERBOX, item: "^Tinderbox$" }],
      throws: [{ projectile: IceDemon.PROJECTILE.BOULDER.id, radius: 1 }, { projectile: IceDemon.PROJECTILE.BURST.id, radius: 1 }],
    }),
    thieving: room("CREATURE_KEEPER", {
      title: "Thieving", guards: [Thieving.NPC.SCAVENGER], posts: Thieving.SCAVENGER_TILES.map(({ at }) => [at]), chest: Thieving.OBJECT.CHEST, empty: Thieving.OBJECT.CHEST_EMPTY, troughs: [Thieving.OBJECT.TROUGH, Thieving.OBJECT.TROUGH_FULL], grubs: { item: Thieving.ITEM.GRUBS, each: 16, alone: Thieving.GRUB_CAP },
    }),
    tightrope: room("DEATHLY_ROOM", {
      title: "Tightrope", shut: [Tightrope.OBJECT.BARRIER], npcs: [Tightrope.NPC.RANGER, Tightrope.NPC.MAGE], posts: Tightrope.ROPE_TILES.map((at) => [at]), rope: Tightrope.OBJECT.TIGHTROPE, stone: { loc: Tightrope.OBJECT.KEYSTONE, item: Tightrope.KEYSTONE }, barrier: Tightrope.OBJECT.BARRIER,
    }),
    crabs: room("CRAB_PUZZLE", {
      title: "Crabs", shut: Array.from({ length: 5 }, (_, lit) => Crabs.OBJECT.DARK + lit), posts: Crabs.CRAB_TILES, starts: Crabs.FOCUS_TILES, crystals: Crabs.SMALL_CRYSTAL_TILES, needs: Crabs.NEEDS, lit: Crabs.OBJECT.LIT,
      // The orb each crab makes, and what paints the crab so.
      colours: Object.entries({ WHITE: null, RED: "melee", GREEN: "ranged", BLUE: "magic" }).map(([colour, style]) => ({ crab: Crabs.CRAB[colour], orb: Crabs.FOCUS[colour], style })),
    }),
  };
}

/** The chamber at the bottom: `gate` is the barrier it wakes behind, `floor` where it is fought. The tiles an attack takes and the ticks it gives. */
function olm() {
  const { NPC, DORMANT, OBJECT, SHOT, GFX, SIDE_TILES: T } = Olm;
  const [[minX], [maxX, maxY]] = [T.LIGHTNING_LOW, T.RIGHT_CORNER];
  return {
    area: { minX: OLM.chunkX * 8, maxX: (OLM.chunkX + OLM.width) * 8 - 1, minY: OLM.chunkY * 8, maxY: (OLM.chunkY + OLM.height) * 8 - 1 },
    head: NPC.HEAD, rises: DORMANT.HEAD, right: NPC.RIGHT_CLAW, left: NPC.LEFT_CLAW, down: [NPC.RIGHT_CLAW_DOWN, NPC.LEFT_CLAW_DOWN],
    says: "The Great Olm rises with the power of", paired: "You have been paired with",
    gate: { loc: OBJECT.BARRIER, option: "Quick-pass", y: T.BARRIER_Y }, floor: { minX, maxX, minY: T.FIRE_SOUTH_Y, maxY },
    shots: { [SHOT.MAGIC]: "magic", [SHOT.RANGED]: "ranged" }, spheres: Object.fromEntries(SHOT.SPHERES.map((id, style) => [id, ["melee", "ranged", "magic"][style]])),
    acid: OBJECT.ACID, dripping: "The Great Olm has smothered you in acid", drips: 24,
    burning: GFX.BURNING, wall: { projectile: SHOT.WALL, fire: OBJECT.FIRE, flame: NPC.FIRE, stands: Olm.WALL_TICKS.STAND, ends: Olm.WALL_TICKS.END },
    falling: SHOT.FALLING, crystal: SHOT.CRYSTAL, shadow: { graphic: GFX.SHADOW, lands: Olm.SHADOW_TICKS }, bomb: { radius: 4, lands: Olm.BOMB_FUSE },
    clusters: [OBJECT.CLUSTER, OBJECT.CLUSTER_GROWN], bolt: GFX.BOLT, siphon: { graphic: GFX.SIPHON, lands: Olm.SIPHON_TICKS }, swap: { graphics: GFX.PAIRS, lands: Olm.SWAP_TICKS },
    rewards: { landing: { x: T.EXIT_CRYSTAL[0], y: maxY }, chest: OBJECT.CHEST, options: ["Search"], loot: { interface: Rewards.INTERFACE.REWARDS, inventory: Rewards.INVENTORY, bankAll: Rewards.INTERFACE.BANK_ALL, takeAll: Rewards.INTERFACE.TAKE_ALL, empty: Rewards.EMPTY_LINE }, on: { locs: [Shared.OBJECT.STEPS], options: ["Climb"] } },
  };
}

function bossFight() {
  const { INTERFACE, OBJECT, VARBIT, OUTSIDE } = Shared;
  const last = ROOM_TILES - 1;
  const half = ROOM_TILES / 2 - 1;
  // Out by the west, the north or the east: the first tile on the other side.
  const ways = [{ x: -1, y: half }, { x: half, y: ROOM_TILES }, { x: ROOM_TILES, y: half }];
  return {
    npc: "Great Olm",
    restingStyle: null,
    bank: Banks.MOUNT_QUIDAMORTEM,
    lairs: [
      { minX: Layout.VARIANT_CHUNK_X[0] * 8, maxX: Layout.VARIANT_CHUNK_X[2] * 8 + last, minY: Layout.ROOMS.FLOOR_END_DOWNSTAIRS.chunkY * 8, maxY: Layout.ROOMS.FLOOR_START_UPSTAIRS.chunkY * 8 + last },
      { minX: OLM.chunkX * 8, maxX: (OLM.chunkX + OLM.width) * 8 - 1, minY: OLM.chunkY * 8, maxY: (OLM.chunkY + OLM.height) * 8 - 1 },
    ],
    entrance: { object: "Chambers of Xeric", options: { public: "Enter" }, tile: BOARD_SIDE },
    exit: { object: "Steps", option: "Climb", tile: [OLM_TILES.entrance.x, OLM_TILES.entrance.y, 0] },
    chambers: {
      party: {
        board: OBJECT.RECRUITING_BOARD, option: "Read", list: INTERFACE.RECRUITING_BOARD, page: INTERFACE.PARTY, buttons: uid(INTERFACE.RECRUITING_BOARD, Lobby.BOARD.BUTTONS), make: Lobby.BOARD_BUTTON.MAKE,
        leads: VARBIT.PARTY_LEADER, says: "Chambers of Xeric: join my chat-channel", none: Lobby.NO_PARTY_LINE, door: { id: OBJECT.ENTRANCE, tile: [1233, 3572, 0] }, outside: { ...OUTSIDE },
      },
      weakens: { weapon: "Elder maul", graphic: ELDER_MAUL_IMPACT, hits: 2, energy: 50 },
      yes: ["Accept warning and proceed.", "Begin the raid.", "Yes", "Leave."],
      begin: { leads: VARBIT.TAB_LEADER, players: VARBIT.TAB_PLAYERS, stage: VARBIT.STAGE, button: uid(INTERFACE.PARTY_TAB, TAB.START) },
      // Behind the barrier the Great Olm wakes; its rope is where they climb down.
      olm: olm(),
      // The full potions its fights leave that heal or restore.
      spoils: [...Supplies.POTION_BY_ID].filter(([, { family, dose }]) => dose === 4 && ["revitalisation", "xerics-aid"].includes(family.key)).map(([id]) => id),
      size: ROOM_TILES, passage: "Passage", versions: Layout.VARIANT_CHUNK_X.map((chunkX, version) => ({ x: chunkX * 8, on: ways[version] })),
      rooms: rooms(),
    },
  };
}

module.exports = { bossFight };
