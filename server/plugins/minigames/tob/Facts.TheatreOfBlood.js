"use strict";

/** The Theatre of Blood as a player can learn it (Normal Mode), exported to sdk.data.server.bossFight (scripts/player-sdk-data.cjs). */
const Banks = require("../../bosses/Banks.Bosses");
const Shared = require("./Shared.TheatreOfBlood");
const Lobby = require("./Lobby.TheatreOfBlood");
const Maiden = require("./Maiden.TheatreOfBlood");
const Bloat = require("./Bloat.TheatreOfBlood");
const Nylocas = require("./Nylocas.TheatreOfBlood");
const Sotetseg = require("./Sotetseg.TheatreOfBlood");
const Xarpus = require("./Xarpus.TheatreOfBlood");
const Verzik = require("./Verzik.TheatreOfBlood");
const Rewards = require("./Rewards.TheatreOfBlood");
const Supplies = require("./Supplies.TheatreOfBlood");

const { ITEM, INTERFACE, MODES, OBJECT, OUTSIDE, ROOMS, SCRIPT, THEATRE, VARBIT } = Shared;
/** Where a player reads the notice board and searches the retrieval chest from. */
const BOARD_SIDE = [3662, 3217, 0];
const RETRIEVAL_SIDE = [3658, 3215, 0];
/** The Maiden's floor west of her barrier. */
const MAIDEN_FLOOR = { minX: 3160, maxX: 3184, minY: 4435, maxY: 4458 };
/** The Nylocas' arena between its supports. */
const NYLOCAS_FLOOR = { minX: 3290, maxX: 3301, minY: 4243, maxY: 4254 };
/** Out of reach of Sotetseg's horns and short of its maze: where a team stands on one tile. */
const SOTETSEG_STACK = [3279, 4319];
/** South of the maze, off its tiles. */
const SOTETSEG_WAIT = [3279, 4308];
/** From the tiles a team is pulled back to as the maze comes, to his own. */
const SOTETSEG_FLOOR = { minX: 3272, maxX: 3287, minY: 4307, maxY: 4331 };

const forms = ({ melee, ranged, magic }) => ({ [melee]: "melee", [ranged]: "ranged", [magic]: "magic" });

const ofRoom = ({ name, jails }) => ({ wave: name, cells: jails.map(({ x, y }) => ({ x, y })) });

function bossFight({ CacheDefinitions: cache }) {
  const name = (id) => cache.getObject(id).name;
  const { normal } = Verzik.NPC_BY_MODE;
  const ids = Nylocas.IDS_BY_MODE.normal;
  return {
    npc: normal.PHASE3,
    restingStyle: null,
    bank: Banks.VER_SINHAZA,
    lair: { ...THEATRE },
    entrance: { object: name(OBJECT.ENTRANCE), options: { public: "Enter" }, tile: BOARD_SIDE },
    exit: { object: name(OBJECT.TELEPORT_CRYSTAL), option: "Use", tile: [ROOMS.REWARDS.entrance.x, ROOMS.REWARDS.entrance.y, 0] },
    retrieval: { object: name(OBJECT.RETRIEVAL_CHEST), option: "Claim", tile: RETRIEVAL_SIDE },
    theatre: {
      party: {
        board: OBJECT.NOTICE_BOARD, option: "Read", most: Shared.MAX_PARTY_SIZE,
        list: { interface: INTERFACE.PARTIES_OVERVIEW, script: SCRIPT.PARTY_ROW, buttons: Lobby.LIST_BUTTONS_UID, rows: Lobby.LIST_UID, refresh: Lobby.LIST_BUTTON.REFRESH, make: Lobby.LIST_BUTTON.MY_PARTY, size: 5 },
        details: { interface: INTERFACE.PARTY_INFORMATION, applicant: SCRIPT.PARTY_APPLICANT, buttons: Lobby.INFO_UID, refresh: Lobby.INFO_BUTTON.REFRESH, apply: Lobby.INFO_BUTTON.PRIMARY, accept: Lobby.INFO_BUTTON.ACCEPT_FIRST },
        // The column of a party's row that names its mode, the argument of the screen's last script that numbers it, and what chooses another.
        mode: { name: MODES.normal.name, column: 8, script: SCRIPT.PARTY_FOOTER, argument: 3, index: MODES.normal.index, choose: Lobby.INFO_BUTTON.MODE, says: `${MODES.normal.name} Mode.`,
          // What the others are told as whoever leads goes in, with the mode it has become.
          begins: "has entered the Theatre of Blood", tag: MODES.normal.tag },
        names: (INTERFACE.PARTY_HUD << 16) | 12, state: VARBIT.PARTY_STATE, inside: 2,
        door: { id: OBJECT.ENTRANCE, tile: [OUTSIDE.x, OUTSIDE.y, 0] }, ready: "Yes, let's go!",
      },
      barrier: OBJECT.BARRIER, passages: [OBJECT.PASSAGE, OBJECT.XARPUS_DOOR, OBJECT.TREASURE_ROOM],
      supplies: { closed: OBJECT.SUPPLY_CHEST, open: OBJECT.SUPPLY_CHEST_OPEN, interface: INTERFACE.SUPPLIES, points: VARBIT.SUPPLY_POINTS, items: Supplies.ITEMS_UID, buy: Supplies.OPS.BUY_ONE, stock: Supplies.STOCK.map(({ id, cost }, slot) => ({ id, cost, slot })) },
      yes: ["Yes.", "Yes, let's begin."],
      won: { starts: "Wave", says: "complete!" },
      // Each room: its name in the line of its win, the cells its dead wait in, the box it lies in, the tile a party arrives on and the one it goes on from.
      rooms: {
        maiden: {
          ...ofRoom(ROOMS.MAIDEN),
          box: { minX: 3136, maxX: 3230, minY: 4416, maxY: 4479, z: 0 }, gate: { x: 3186, y: 4447 }, out: { x: 3184, y: 4447 }, on: { x: 3177, y: 4423 },
          forms: Maiden.NPC.FORMS, dying: Maiden.NPC.DYING, body: { x: Maiden.SPAWN.x, y: Maiden.SPAWN.y, size: Maiden.SIZE }, floor: MAIDEN_FLOOR,
          crabs: Maiden.NPC.MATOMENOS, spawns: Maiden.NPC.BLOOD_SPAWN, trail: Maiden.OBJECT.TRAIL,
          blood: { graphic: Maiden.GRAPHIC.LINGERING, lasts: Maiden.SPLAT_TICKS },
        },
        bloat: {
          ...ofRoom(ROOMS.BLOAT),
          box: { minX: 3260, maxX: 3330, minY: 4430, maxY: 4465, z: 0 }, gate: { x: 3305, y: 4448 }, out: { x: 3288, y: 4448 }, on: { x: 3270, y: 4448 },
          npc: Bloat.BLOAT, chest: true, corners: Bloat.CORNERS, tank: Bloat.FLOOR.tank, floor: { minX: Bloat.FLOOR.minX, maxX: Bloat.FLOOR.maxX, minY: Bloat.FLOOR.minY, maxY: Bloat.FLOOR.maxY },
          asleep: { animation: Bloat.ANIMATION.ASLEEP, stomps: Bloat.SLEEP.normal.stomp, ticks: Bloat.SLEEP.normal.ticks }, dying: Bloat.ANIMATION.DYING,
          hands: { graphics: Bloat.GRAPHIC.FLESH, lands: Bloat.HANDS.landAfter },
        },
        nylocas: {
          ...ofRoom(ROOMS.NYLOCAS),
          box: { minX: 3264, maxX: 3327, minY: 4224, maxY: 4290, z: 0 }, gate: { x: 3295, y: 4256 }, out: { x: 3295, y: 4254 }, on: { x: 3303, y: 4274 },
          floor: NYLOCAS_FLOOR, middle: { x: Nylocas.VASILIAS_TILE.x + 1, y: Nylocas.VASILIAS_TILE.y + 1 },
          styles: { ...forms(ids.small), ...forms(ids.big), ...forms(ids.smallAggressive), ...forms(ids.bigAggressive) },
          aggressive: [...Object.values(ids.smallAggressive), ...Object.values(ids.bigAggressive)],
          vasilias: { spawning: ids.vasilias.spawning, styles: forms(ids.vasilias) },
        },
        sotetseg: {
          ...ofRoom(ROOMS.SOTETSEG),
          box: { minX: 3264, maxX: 3300, minY: 4291, maxY: 4340, z: 0 }, gate: { x: 3280, y: 4306 }, out: { x: 3280, y: 4308 }, on: { x: 3279, y: 4294 },
          chest: true, waiting: Sotetseg.NPC.WAITING, fighting: Sotetseg.NPC.FIGHTING, floor: SOTETSEG_FLOOR, stack: SOTETSEG_STACK, wait: SOTETSEG_WAIT,
          balls: { [Sotetseg.GRAPHIC.MAGIC]: "magic", [Sotetseg.GRAPHIC.RANGED]: "ranged" },
          realm: Sotetseg.REALM, maze: Sotetseg.MAZE, portal: Sotetseg.OBJECT.PORTAL, dark: Sotetseg.OBJECT.DARK, red: Sotetseg.OBJECT.RED, tornado: Sotetseg.NPC.TORNADO,
        },
        xarpus: {
          ...ofRoom(ROOMS.XARPUS),
          box: { minX: 3150, maxX: 3190, minY: 4370, maxY: 4405, z: 1 }, gate: { x: 3170, y: 4378 }, out: { x: 3170, y: 4394 }, on: { x: 3170, y: 4399 },
          feeding: Xarpus.NPC.normal.FEEDING, fighting: Xarpus.NPC.normal.FIGHTING, waiting: Xarpus.NPC.normal.WAITING, floor: Xarpus.ARENA, centre: Xarpus.CENTRE,
          exhumed: Xarpus.OBJECT.EXHUMED, pool: Xarpus.OBJECT.MIASMA, spit: Xarpus.GRAPHIC.SPIT,
          // Between two of its spits, and how long before one it picks the tile: a pool stays there for good.
          spits: { animation: Xarpus.ANIMATION.SPIT, every: Xarpus.POISON.every, aims: 1 },
          stare: { says: "Xarpus begins to stare intently.", first: Xarpus.COUNTER.firstLook, every: Xarpus.COUNTER.turnTicks },
        },
        verzik: {
          ...ofRoom(ROOMS.VERZIK),
          box: { minX: 3140, maxX: 3200, minY: 4300, maxY: 4335, z: 0 }, on: { x: 3168, y: 4322 },
          forms: { waiting: normal.WAITING, throne: normal.PHASE1, flying: normal.TO_PHASE2, first: normal.PHASE2, turning: normal.TO_PHASE3, spider: normal.PHASE3, dead: normal.DEAD },
          floor: Verzik.ARENA, landing: { x: Verzik.PHASE2_TILE.x, y: Verzik.PHASE2_TILE.y },
          pillars: { npc: Verzik.PILLAR_NPC.STANDING, falling: Verzik.PILLAR_NPC.COLLAPSING, size: Verzik.PILLAR_SIZE, tiles: Verzik.PILLARS.map(({ x, y }) => ({ x, y })) },
          blast: { animation: Verzik.ANIMATION.P1_BLAST, first: Verzik.P1.first, every: Verzik.P1.every, after: 2 },
          // Off her throne: from each of her animations to her next attack, in ticks, and faster below `under` of her health. Whoever is beside her then is hit.
          clock: {
            flying: { gaps: { [Verzik.ANIMATION.P2_ATTACK]: Verzik.P2.every, [Verzik.ANIMATION.P2_BOUNCE]: Verzik.P2.every, [Verzik.ANIMATION.P2_HEAL]: Verzik.P2.afterMatomenos }, every: Verzik.P2.every },
            spider: {
              gaps: { ...Object.fromEntries([Verzik.ANIMATION.P3_MELEE, Verzik.ANIMATION.P3_MAGIC, Verzik.ANIMATION.P3_RANGED].map((id) => [id, Verzik.P3.every])),
                [Verzik.ANIMATION.P3_WEBS]: Verzik.WEBS.next, [Verzik.ANIMATION.P3_DOTS]: Verzik.DOTS.next.normal },
              every: Verzik.P3.every, faster: { under: Verzik.P3.enrageBelow, every: Verzik.P3.enraged },
              // The most one blow takes: hers up close, or a Nylocas bursting beside a player.
              hits: Math.max(Verzik.DAMAGE.normal.melee, ...Verzik.DAMAGE.normal.nylo),
            },
          },
          urn: Verzik.GRAPHIC.URN, purple: Verzik.GRAPHIC.PURPLE, blood: Verzik.GRAPHIC.BLOOD,
          call: { animation: Verzik.ANIMATION.P2_HEAL, ticks: Verzik.P2.shieldTicks },
          nylos: { [normal.NYLOS.melee]: "melee", [normal.NYLOS.ranged]: "ranged", [normal.NYLOS.magic]: "magic" },
          athanatos: normal.ATHANATOS, matomenos: normal.MATOMENOS, web: { npc: normal.WEB, projectile: Verzik.GRAPHIC.WEB }, tornado: normal.TORNADO,
          casts: { [Verzik.ANIMATION.P3_MAGIC]: "magic", [Verzik.ANIMATION.P3_RANGED]: "ranged" },
          safe: { graphic: Verzik.GRAPHIC.DOT, animation: Verzik.ANIMATION.P3_DOTS, lands: Verzik.DOTS.strikes.normal[0] },
          green: { projectile: Verzik.GRAPHIC.GREEN_BALL, passes: Verzik.GREEN.passes },
        },
        rewards: {
          box: { minX: 3210, maxX: 3264, minY: 4290, maxY: 4340, z: 0 }, on: { x: ROOMS.REWARDS.entrance.x, y: ROOMS.REWARDS.entrance.y },
          chests: Rewards.CHESTS.map(({ id, varbit, x, y }) => ({ id, varbit, x, y })), opened: Object.values(Rewards.OPENED), mine: [2, 3],
          loot: { interface: Rewards.INTERFACE, inventory: Rewards.LOOT_INVENTORY, bankAll: Rewards.COMPONENT.BANK_ALL, takeAll: Rewards.COMPONENT.TAKE_ALL, empty: Rewards.EMPTY_MESSAGE },
          crystal: OBJECT.TELEPORT_CRYSTAL, leave: "Leave the Theatre.",
        },
      },
    },
  };
}

module.exports = { bossFight };
