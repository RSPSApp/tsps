"use strict";

/** The Fractured Archive as a player can learn it, exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../../bosses/Banks.Bosses");
const Shared = require("./Shared.FracturedArchive");
const Grouping = require("./Grouping.FracturedArchive");
const { ROOMS } = require("./RaidState.FracturedArchive");
const Guardian = require("./Guardian.FracturedArchive");
const Ezekiel = require("./Ezekiel.FracturedArchive");
const Dreadnoth = require("./Dreadnoth.FracturedArchive");
const Xarth = require("./Xarth.FracturedArchive");
const Ocellus = require("./Ocellus.FracturedArchive");
const Quartermaster = require("./Quartermaster.FracturedArchive");
const Vault = require("./Vault.FracturedArchive");
const Omnishop = require("../../interface/Omnishop.plugin");

/** The part of a packed component that is its place in its interface. */
const CHILD = 0xffff;
/** Where a player reads the Grouping Board from. */
const BOARD_SIDE = [4134, 5549, 0];
/** The Guardian's floor between the walls, its corners' batteries in it. */
const GUARDIAN_FLOOR = { minX: 4112, maxX: 4141, minY: 5586, maxY: 5611 };
/** Each room's map square, and the levels a raider stands on in it. */
const square = (x, y, z) => ({ minX: x * 64, maxX: x * 64 + 63, minY: y * 64, maxY: y * 64 + 63, z });
/** What a hit of an Elder maul's special shows on whom it hits (plugins/combat/specials/ElderMaul.SpecialAttack.js). */
const ELDER_MAUL_IMPACT = 2805;
/** The turns a crack's graphics are drawn in. */
const TURNS = ["", "_90", "_180", "_270"];
/** Tells of what is thrown, in client cycles, as the ticks after it. */
const ticks = (cycles) => Math.floor(cycles / 30);

/** Ocellus, last: corner to corner, then between the portals, then from quarter to quarter of a floor that falls away. */
function ocellus(named, { name }) {
  const { TIME, CENTRE } = Ocellus;
  const graphic = (id) => named("spotanim", id);
  const animation = (id) => named("seq", id);
  return {
    title: name, box: square(64, 88, 1), floor: Ocellus.LAYOUT.arena, landing: { x: CENTRE.x, y: CENTRE.y - 9 },
    start: { npc: named("npc", "tfa_ocellus_intro"), options: ["Proceed", "Talk-to"] },
    on: { npc: named("npc", "tfa_blade_npc_vault_entry"), options: ["Travel"] },
    walks: named("npc", "tfa_ocellus_p1"), waits: named("npc", "tfa_ocellus_p2"), blade: named("npc", "tfa_ocellus_p2_sword_hitbox"), fights: named("npc", "tfa_ocellus_p3"),
    shots: { [graphic("vfx_ocellus_fire_attack01_projanim")]: "ranged", [graphic("vfx_ocellus_water_attack01_projanim")]: "magic", [graphic("vfx_ocellus_magic_projanim01")]: "magic" },
    // The cracks to stand on as what is in them runs back to him, so many ticks after each shows; from the middle two at a time.
    crack: { graphics: ["01", "02"].flatMap((kind) => ["", "_start"].flatMap((part) => TURNS.map((turn) => graphic(`vfx_ocellus_p1_floor_crack_${kind}${part}${turn}`)))), flows: TIME.CRACK_FLOWS, middle: { ...Ocellus.MIDDLE, first: TIME.MIDDLE_FIRST_FLOWS, second: TIME.MIDDLE_SECOND_FLOWS, sides: Ocellus.MIDDLE_SIDES.map(([[{ x, y }, [dx, dy]]]) => ({ x, y, dx, dy })) } },
    explodes: 2,
    // With enough of them missed, what he was given all goes into everybody.
    spends: { says: "Embrace... annihilation...", lands: TIME.EXPEND_AFTER_LINE + 1, takes: Ocellus.DAMAGE.ANNIHILATION[1] },
    // Every lit portal fires down the two rows it is as wide as.
    portals: { lit: named("loc", "tfa_ocellus_quadrant_wall_active"), width: 2, lingers: 2, out: [graphic("vfx_ocellus_p2_safe_portal_spawn"), graphic("vfx_ocellus_p2_safe_portal_idle")] },
    bursts: { graphic: graphic("vfx_ocellus_p2_aoe_dodge"), lands: TIME.POOL_BURSTS, late: 2 },
    centre: { x: CENTRE.x, y: CENTRE.y }, clockwise: Ocellus.CLOCKWISE, crossings: Ocellus.CROSSINGS.map(({ from, to, path }) => ({ from, to, path })), stone: { name: "Gap", option: "Jump" },
    slash: { animation: animation("npc_ocellus_phase3_melee_slash"), lands: 2, deep: 3 },
    wave: { animation: animation("npc_ocellus_phase3_melee_superior_slash"), lands: 4, steps: 8 },
    cog: { animation: animation("npc_ocellus_phase3_prayer_in"), every: 3 }, debris: { graphic: graphic("vfx_ocellus_falling_debris"), lands: 5 },
    voids: ["bomb", "aoe", "aoe_insolence_1", "aoe_insolence_4", "aoe_insolence_7"].map((kind) => named("loc", `tfa_ocellus_void_degen_${kind}`)),
    // It shows on whoever it holds, who cannot break it.
    vine: { npc: named("npc", "tfa_ocellus_p3_void_vine"), holds: ["start", "idle"].map((part) => graphic(`vfx_ocellus_spell_entangle01_${part}`)) }, flares: ["heal", "buff", "basic"].map((kind) => named("npc", `tfa_ocellus_p3_bombportal_${kind}`)),
    slam: { says: "Untether...", lands: 29, within: 1 },
    falls: { says: ["Obliteration...", "Run... It matters not..."], lands: TIME.BARRIERS_DOWN_TO_END + 2 },
    last: { says: "End...", deflects: { 15: "melee", 16: "ranged" }, orb: { grows: graphic("vfx_ocellus_soul_fragment_spawn_12_ticks"), ripe: 12, gone: 18 } },
    charged: { graphics: { [graphic("vfx_ocellus_phase3_melee_hybrid")]: "melee", [graphic("vfx_ocellus_phase3_melee_hybrid_magic")]: "magic", [graphic("vfx_ocellus_phase3_melee_hybrid_ranged")]: "ranged" }, lands: 3 },
  };
}

/** What the Quartermaster sells for the credits of each boss, as the list of it that is open shows it: another one once somebody has died. */
function supplies(core, named) {
  const { VIEW, listing } = Omnishop;
  return {
    seller: { npc: named("npc", "tfa_midraid_supplies_npc"), option: "Resupply" }, points: named("varbit", "tfa_supply_points"),
    interface: VIEW.interface, items: core.CacheDefinitions.getComponentId(VIEW.list), buy: VIEW.buy, shop: core.CacheDefinitions.getVarpId(VIEW.shop),
    stocks: Object.fromEntries(Quartermaster.SHOPS.map((shop) => listing(core, shop)).map(({ row, stock }) => [row, stock])),
  };
}

function bossFight(core) {
  const cache = core.CacheDefinitions;
  const { npc, loc, varbit, iface, component } = Shared.ids();
  const { named, LOBBY, SCRIPT, SLOT, TILE, MAX_PARTY_SIZE } = Shared;
  const { LIST_BUTTON, DETAILS_BUTTON } = Grouping;
  const name = (id) => cache.getObject(id).name;
  const opened = (section, side) => [named("loc", `tfa_nexus_section${section}_door_${side}_slightly_opened`)];
  /** The way out of a boss's room once it has fallen: whoever leads back to the Nexus. */
  const back = { npc: npc.NAVIGATOR, option: "Quick-follow" };
  const enter = ["Quick-enter", "Enter"];
  const arena = (key, facts) => ({
    title: ROOMS[key].name, landing: { x: ROOMS[key].arrival.x, y: ROOMS[key].arrival.y },
    start: { loc: "Archive transporter", options: ["Quick-use", "Use"] }, on: back, ...facts,
  });
  return {
    npc: "Ocellus",
    restingStyle: null,
    bank: Banks.FRACTURED_ARCHIVE,
    // Every square of it, round the lobby they all lie about.
    lair: { minX: 63 * 64, maxX: 66 * 64 - 1, minY: 86 * 64, maxY: 91 * 64 - 1, except: { ...LOBBY } },
    entrance: { object: name(loc.RAID_DOOR), options: { public: "Enter" }, tile: BOARD_SIDE },
    exit: { object: name(loc.EXIT), option: "Exit", tile: [TILE.RAID_ARRIVAL.x, TILE.RAID_ARRIVAL.y, 0] },
    archive: {
      party: {
        board: loc.GROUPING_BOARD, option: "Inspect", most: MAX_PARTY_SIZE,
        list: { interface: iface.PARTY_LIST, script: SCRIPT.PARTY_ROW, buttons: component.LIST_CONTENTS, rows: component.LIST_ROWS, refresh: LIST_BUTTON.REFRESH, make: LIST_BUTTON.MY_PARTY, size: MAX_PARTY_SIZE },
        details: { interface: iface.PARTY_DETAILS, applicant: SCRIPT.PARTY_APPLICANT, buttons: component.DETAILS_BUTTONS, refresh: DETAILS_BUTTON.REFRESH, apply: DETAILS_BUTTON.PRIMARY, accept: DETAILS_BUTTON.ACCEPT_FIRST },
        names: component.LOBBY_NAMES, state: varbit.PARTY_STATUS, inside: 2,
        door: { id: loc.RAID_DOOR, tile: [TILE.LEAVE.x, TILE.LEAVE.y, 0] },
      },
      slots: varbit.SLOTS, mySlot: varbit.PARTY_SLOT, dead: SLOT.DEAD,
      yes: ["Yes, and don't ask again.", "Yes."],
      // Two of these bring any of them down to as little Defence as it can have.
      weakens: { weapon: "Elder maul", graphic: ELDER_MAUL_IMPACT, hits: 2, energy: 50 },
      supplies: supplies(core, named),
      won: "Challenge complete:",
      // Each room: the map square it is a part of, where a party arrives, what begins its fight and what leads on from it.
      rooms: {
        guardian: {
          title: ROOMS.GUARDIAN.name, box: square(64, 87, 0), landing: { x: TILE.RAID_ARRIVAL.x, y: 5588 }, floor: GUARDIAN_FLOOR,
          start: { npc: npc.GUARDIAN_START, options: ["Touch"] }, on: { locs: opened(1, "west"), options: enter },
          flying: npc.GUARDIAN, grounded: npc.GUARDIAN_UNSHIELDED,
          battery: { npc: npc.BATTERY_ACTIVE, reach: Guardian.BATTERY_REACH },
          focus: { says: "focuses intently on ", me: "you", beams: Guardian.TIME.BEAM_AFTER_FOCUS },
          mushroom: { grows: loc.MUSHROOM_SPAWN, ripe: loc.MUSHROOM_ACTIVE, fuse: Guardian.TIME.MUSHROOM_FUSE }, vine: { npc: npc.TENTACLE, lashes: Guardian.TIME.VINE_ATTACKS },
        },
        // Between two bosses: the doors of the next section, and the one to Ocellus.
        nexus: { box: square(64, 87, 2), doors: [...opened(2, "east"), ...opened(3, "east"), loc.OCELLUS_DOOR_OPEN], options: enter },
        ezekiel: arena("EZEKIEL", {
          box: square(63, 86, 0), floor: Ezekiel.LAYOUT.arena, npc: named("npc", "tfa_ezekiel"),
          sword: { npc: named("npc", "tfa_ezekiel_sword"), flies: Ezekiel.TIME.FLY, width: 3 },
          star: { graphic: named("spotanim", "vfx_ezekiel_star_explosion01") },
          pen: {
            ...Ezekiel.LAYOUT.pen, npc: named("npc", "tfa_ezekiel_finale_vfx"), lands: ticks(Ezekiel.IMPACT_DELAYS[0]),
            rows: Object.fromEntries(Ezekiel.FINALE_SWORDS.map(({ telegraph, row }) => [named("spotanim", telegraph), row])),
          },
        }),
        dreadnoth: arena("DREADNOTH", {
          box: square(65, 88, 0), floor: Dreadnoth.LAYOUT.arena, npc: named("npc", "tfa_jelly_boss"), jelly: named("npc", "tfa_jelly_minion"),
          crawls: Dreadnoth.TIME.CRAWL, burning: named("loc", "tfa_jelly_boss_damage_tile"), rising: named("spotanim", "jelly_spawning_idle"),
          // It leaps and shakes the floor as it lands, then what it threw up comes down.
          volley: { animation: named("seq", "dreadnoth_jump01"), slams: 1, lands: 1 + Math.ceil(Dreadnoth.PROJ01[0].end / 30) },
          jump: { graphic: named("spotanim", "tfa_boss_jelly_5x5_jump"), lands: Dreadnoth.TIME.JUMP_CYCLES / 30, radius: 2, says: "*glub glub*" },
        }),
        xarth: arena("XARTH", {
          box: square(65, 86, 0), floor: Xarth.LAYOUT.arena, npc: named("npc", "tfa_xarth"), corpse: named("npc", "tfa_xarth_corpse"), fire: named("loc", "tfa_xarth_arenafire"),
          heaps: { npc: named("npc", "tfa_xarth_rubble_npc"), size: 2, tiles: Xarth.LAYOUT.rubble, second: 1 },
          shower: named("spotanim", "vfx_xarth_aoe_hitanim_01"),
          blast: { animation: named("seq", "xarth_attack_flame_blast_01"), lands: Xarth.TIME.BLAST_WAVE },
        }),
        ocellus: ocellus(named, ROOMS.OCELLUS),
        // Each raider's own chest, by their number in the party: opened, it is a Rift to search. One of them may be told of the great one instead.
        vault: {
          loot: { interface: iface.CHESTS, inventory: Vault.CHEST_INV, bankAll: component.CHEST_BANK_ALL & CHILD, takeAll: component.CHEST_TAKE_ALL & CHILD, empty: Vault.EMPTY_MESSAGE },
          box: square(64, 90, 2), landing: { x: 4127, y: 5794 }, chests: Array.from({ length: MAX_PARTY_SIZE }, (_, slot) => ["closed", "open"].map((state) => named("npc", `tfa_rewards_chest_vault_${slot + 1}_${state}`))),
          special: { npcs: ["closed", "open"].map((state) => named("npc", `tfa_unique_chest_vault_${state}`)), says: "Something special waits for you" },
          options: ["Search", "Open"], on: { npc: named("npc", "tfa_vault_exit_small"), option: "Quick-leave" },
        },
      },
    },
  };
}

module.exports = { bossFight };
