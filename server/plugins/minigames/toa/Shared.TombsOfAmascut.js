"use strict";

/**
 * Tombs of Amascut: shared constants, room/path tables and small helpers every ToA unit uses.
 *
 * Rooms sit at their real cache coordinates. Each raid party gets one PrivateArea covering
 * the whole tombs region, so parties never see each other's NPCs, objects or floor items
 * (the same isolation TzHaar Fight Cave uses), instead of a copied dynamic region.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Tombs_of_Amascut
 */

const { blockNow } = require("../../combat/effects/DinhsBulwark.EquipmentEffects");
const { OVERLAY_ATMOSPHERE_UID } = require("../../world/AtmosphereOverlay");

const state = { api: null, core: null };

function bind(api) {
  state.api = api;
  state.core = api.core;
}

function core() {
  return state.core;
}

function api() {
  return state.api;
}

// The Jaltevas pyramid lobby beneath Necropolis, and the street outside it.
const LOBBY = { minX: 3340, maxX: 3377, minY: 9100, maxY: 9132, z: 0 };
const LOBBY_RETURN = { x: 3358, y: 9113, z: 0 };
const LOBBY_ENTRANCE = { x: 3359, y: 9128, z: 0 };
const NECROPOLIS_EXIT = { x: 3357, y: 2713, z: 0 };
const OBELISK_TILE = { x: 3358, y: 9119, z: 0 };

// Every ToA room lies in this block of the map (chunks 440-495 x 640-679).
const TOMBS_REGION = { minX: 3520, maxX: 3967, minY: 5120, maxY: 5439 };
const TOMBS_PLANES = [0, 1, 2, 3];

const MAX_PARTY_SIZE = 8;
const MAX_LOBBY_PARTIES = 45;

// Raid level -> mode name (wiki: Entry 0-149, Normal 150-299, Expert 300+).
function modeName(raidLevel) {
  if (raidLevel >= 300) return "Expert";
  if (raidLevel >= 150) return "Normal";
  return "Entry";
}

/** Cache varps/varbits the ToA interfaces read. */
const VARBIT = {
  PARTY_STATUS: 14345,
  HUD_PLAYER_BASE: 14346,
  HUD_PLAYER_ME: 14354,
  HUD_HIDE_PLAYERS: 14355,
  HUD_PLAYER_SIGHT_BASE: 14362,
  HUD_RAID_LEVEL: 14380,
  HUD_PATH: 14381,
  FRIENDS_ONLY: 14318,
  SHOULD_HAVE_LOOT: 14319,
  /** The raid summary's running totals, and those for the current room. */
  DAMAGE_TAKEN: 14323,
  TITLE_SELECTED: 14324,
  DAMAGE_DONE: 14325,
  /** TOA_TITLE_ACHIEVED_SWIMMER, the first of 18 in a row (Summary.*). */
  TITLE_ACHIEVED_BASE: 14326,
  DAMAGE_DONE_CURRENT: 14374,
  DAMAGE_TAKEN_CURRENT: 14375,
  /** The helpful spirit: claimed, and its stock rolled for this player. */
  SPIRIT_CLAIMED: 14321,
  SPIRIT_ROLLED: 14322,
  /** ITT_MET_TRADER: the helpful spirit's first meeting has been played. */
  MET_TRADER: 14462,
  /** The client's busy flag, up while a message box or a cinematic holds the player. */
  BUSY: 12393,
  MINIMAP_STATE: 6719,
  /** TOA_KICKED_FROM_RAID: 1 from the timer start, 0 at every exit. */
  KICKED_FROM_RAID: 3211,
  /** Smelling salts' time left, in 25-tick steps, and whether liquid adrenaline is working. */
  SALTS_TIMER: 14344,
  ADRENALINE_ACTIVE: 14361,
  PRESET_SELECT: 14541,
  REWARD_CHEST_PURPLE: 14373,
};
const VARP = {
  /** TOA_MYCONTROLLER: the client's raid controller, an instance id while it runs and -1 outside. */
  MYCONTROLLER: 3603,
  PRESET_BASE: 3680,
};

/** Interface groups (RuneLite InterfaceID: TOA_*). */
const INTERFACE = {
  LOOT: 771,
  PARTY_OVERVIEW: 772,
  PARTY_OVERLAY: 773,
  PARTY_MANAGEMENT: 774,
  INVOCATION_INFO: 776,
  SUPPLIES_SHOP: 777,
  SUPPLIES_BAG: 778,
  RAID_HUD: 481,
  REWARD_POTENTIAL: 289,
};

/** Clientscripts the ToA interfaces use to populate their lists. */
const SCRIPT = {
  PARTY_LIST_ROW: 6601,
  PARTY_MEMBER_ROW: 6722,
  PARTY_APPLICANT_ROW: 6727,
  PARTY_MANAGEMENT_INIT: 6729,
  HUD_PLAYER_NAMES: 6585,
  HUD_TIMER: 6580,
  TEXT_POPUP: 4212,
  CAMERA_RESET: 626,
  FADE: 948,
  /** toplevel_mainmodal_open, and the raid summary's member row (Summary.*). */
  MAINMODAL_OPEN: 2524,
  SUMMARY_MEMBER_ROW: 6590,
};

/**
 * The health bar (headbar) each raid NPC carries: the style id live sends for it, and the width its
 * cache definition gives it (healthbar configs, opcode 14: 10 -> 100, 11 -> 120, 12 -> 70, 13 -> 140,
 * 17 -> 60, 19 -> 100, 20 -> 120, 21 -> 140, 36 -> 100, 38 -> 140). A bar's fill is sent in the definition's own
 * units, so a bar drawn at another width reads short: the seal at 400 units fills a quarter of live's.
 */
const HEALTH_BAR = {
  /** toa_het_goal: protected (a full bar), then a block per pickaxe hit. */
  HET_SEAL: { id: 10, width: 100 },
  /** the Crondis palm and its later tree forms: the water poured into it. */
  CRONDIS_PALM: { id: 11, width: 120 },
  /** Akkha's Shadow (11797). */
  AKKHA_SHADOW: { id: 12, width: 70 },
  /** Kephri, shielded and downed. */
  KEPHRI_SHIELDED: { id: 13, width: 140 },
  /** the three Kephri overlords: melee, ranged, mage. */
  KEPHRI_OVERLORD: { id: 17, width: 60 },
  /** Akkha, every form. */
  AKKHA: { id: 19, width: 100 },
  /** Ba-Ba, every form. */
  BABA: { id: 21, width: 140 },
  /** Zebak, both forms. */
  ZEBAK: { id: 20, width: 120 },
  /** Kephri's enrage form. */
  KEPHRI_ENRAGED: { id: 21, width: 140 },
  /** the two phase-1 wardens, Elidinis and Tumeken (bar 36, 119 sends each); Akkha's hourglass too. */
  WARDENS: { id: 36, width: 100 },
  /** the Wardens' phase-1 obelisk (bar 20, 55 sends). */
  WARDENS_OBELISK: { id: 20, width: 120 },
  /** Elidinis' phase-2 mage and ranged forms (bar 38, 52 and 41 sends). */
  WARDENS_ELIDINIS: { id: 38, width: 140 },
  /** the exposed warden and Tumeken's phase 3 (bar 21, 23 and 163 sends). */
  WARDENS_EXPOSED: { id: 21, width: 140 },
};

const OVERLAY_HUD_UID = (161 << 16) | 8;
const MAIN_MODAL_UID = (161 << 16) | 16;
const FADE_OVERLAY_GROUP = 174;
/** Every recording: script 948 over 50 cycles, the move 4 ticks after, 2 more until it's gone. */
const FADE_CYCLES = 50;
const FADE_MOVE_TICKS = 3;
const FADE_CLEAR_TICKS = 2;
const MINIMAP_HIDDEN = 2;
/** A wipe's retry: live's fade out at 541 and back in at 546 (rev 243 capture). */
const FADE_WIPE_TICKS = 4;

/** Interface event masks (if_setevents). */
const EVENT = {
  CONTINUE: 1 << 0,
  OP1: 1 << 1,
  OP2: 1 << 2,
  OP3: 1 << 3,
  OP4: 1 << 4,
  OP9: 1 << 9,
  DRAG: 1 << 17,
  DRAG_TARGET: 1 << 20,
};

const JINGLE = {
  PUZZLE_DONE: 295,
  OSMUMTEN: 296,
  FAILURE: 90,
};

const SOUND = {
  INVOCATION_ON: 6589,
  INVOCATION_OFF: 6588,
  CONFIRM: 2655,
  DECLINE: 2277,
  CLEAR: 2381,
  TELEPORT: 198,
};

const GRAPHIC = { TELEPORT: 409 };

/**
 * The rooms, in the order the entries lead through them. `spawn` is where a player arrives
 * (randomised by up to `spread`), `challenge` where the teleport crystal and a completed room
 * put them, and `bounds` the fight/puzzle floor that counts as "in the challenge".
 */
const ROOMS = {
  MAIN_HALL: {
    key: "MAIN_HALL", name: "Beneath Cursed Sands",
    spawn: { x: 3550, y: 5161, z: 0 }, spread: { x: 2, y: 0 },
  },
  CRONDIS_PUZZLE: {
    key: "CRONDIS_PUZZLE", name: "Test of Resourcefulness", path: "CRONDIS", puzzle: true,
    spawn: { x: 3954, y: 5279, z: 0 }, spread: { x: 0, y: 2 },
    challenge: { x: 3943, y: 5280, z: 0 },
    bounds: { minX: 3923, minY: 5250, maxX: 3949, maxY: 5311, z: 0 },
    next: "CRONDIS_BOSS",
  },
  CRONDIS_BOSS: {
    key: "CRONDIS_BOSS", name: "Jaws of Gluttony", path: "CRONDIS", boss: "Zebak",
    spawn: { x: 3958, y: 5407, z: 0 }, spread: { x: 0, y: 2 },
    challenge: { x: 3941, y: 5408, z: 0 },
    bounds: { minX: 3904, minY: 5387, maxX: 3962, maxY: 5429, z: 0 },
    // The entrance corridor east of the arena is not part of the fight.
    excluded: [
      { minX: 3957, minY: 5404, maxX: 3960, maxY: 5414 },
      { minX: 3952, minY: 5406, maxX: 3957, maxY: 5410 },
    ],
    osmumten: { x: 3928, y: 5408, z: 0, face: 4 },
  },
  SCABARAS_PUZZLE: {
    key: "SCABARAS_PUZZLE", name: "Test of Isolation", path: "SCABARAS", puzzle: true,
    spawn: { x: 3522, y: 5279, z: 0 }, spread: { x: 0, y: 2 },
    challenge: { x: 3575, y: 5280, z: 0 },
    bounds: { minX: 3533, minY: 5268, maxX: 3574, maxY: 5292, z: 0 },
    next: "SCABARAS_BOSS",
  },
  SCABARAS_BOSS: {
    key: "SCABARAS_BOSS", name: "A Mother's Curse", path: "SCABARAS", boss: "Kephri",
    spawn: { x: 3535, y: 5408, z: 0 }, spread: { x: 0, y: 2 },
    challenge: { x: 3544, y: 5408, z: 0 },
    bounds: { minX: 3543, minY: 5400, maxX: 3559, maxY: 5416, z: 0 },
    osmumten: { x: 3558, y: 5408, z: 0, face: 3 },
  },
  HET_PUZZLE: {
    key: "HET_PUZZLE", name: "Test of Strength", path: "HET", puzzle: true,
    spawn: { x: 3698, y: 5279, z: 0 }, spread: { x: 0, y: 2 },
    challenge: { x: 3667, y: 5280, z: 0 },
    bounds: { minX: 3670, minY: 5267, maxX: 3690, maxY: 5293, z: 0 },
    next: "HET_BOSS",
  },
  HET_BOSS: {
    key: "HET_BOSS", name: "Sands of Time", path: "HET", boss: "Akkha",
    // Live's entry teleport lands on one tile, (3696,5407) (rev 243 capture, tick 1826). The base
    // spawned at (3698,5406) with a two-tile spread, so the party could arrive two tiles off it.
    spawn: { x: 3696, y: 5407, z: 1 }, spread: { x: 0, y: 0 },
    challenge: { x: 3689, y: 5408, z: 1 },
    bounds: { minX: 3670, minY: 5395, maxX: 3691, maxY: 5419, z: 1 },
    osmumten: { x: 3673, y: 5407, z: 1, face: 4 },
  },
  APMEKEN_PUZZLE: {
    key: "APMEKEN_PUZZLE", name: "Test of Companionship", path: "APMEKEN", puzzle: true,
    spawn: { x: 3792, y: 5279, z: 0 }, spread: { x: 0, y: 2 },
    challenge: { x: 3814, y: 5280, z: 0 },
    bounds: { minX: 3797, minY: 5267, maxX: 3819, maxY: 5293, z: 0 },
    next: "APMEKEN_BOSS",
  },
  APMEKEN_BOSS: {
    key: "APMEKEN_BOSS", name: "Ape-ex Predator", path: "APMEKEN", boss: "Ba-Ba",
    // Live's entry teleport lands on one tile, (3792,5408) (rev 243 capture, tick 309).
    spawn: { x: 3792, y: 5408, z: 0 }, spread: { x: 0, y: 0 },
    challenge: { x: 3800, y: 5408, z: 0 },
    bounds: { minX: 3796, minY: 5399, maxX: 3823, maxY: 5418, z: 0 },
    osmumten: { x: 3817, y: 5408, z: 0, face: 3 },
  },
  WARDENS_P1: {
    key: "WARDENS_P1", name: "Amascut's Promise", boss: "The Wardens", wardens: true,
    spawn: { x: 3807, y: 5176, z: 1 }, spread: { x: 2, y: 0 },
    challenge: { x: 3808, y: 5166, z: 1 },
    bounds: { minX: 3792, minY: 5137, maxX: 3825, maxY: 5171, z: 1 },
    next: "WARDENS_P3",
  },
  WARDENS_P3: {
    key: "WARDENS_P3", name: "Amascut's Promise", boss: "The Wardens", wardens: true,
    spawn: { x: 3935, y: 5168, z: 1 }, spread: { x: 2, y: 0 },
    challenge: { x: 3936, y: 5157, z: 1 },
    bounds: { minX: 3924, minY: 5151, maxX: 3947, maxY: 5166, z: 1 },
    next: "REWARD",
  },
  REWARD: {
    key: "REWARD", name: "Laid to Rest",
    spawn: { x: 3680, y: 5170, z: 0 }, spread: { x: 0, y: 0 },
    challenge: { x: 3680, y: 5170, z: 0 },
  },
};

/**
 * The four paths off the Nexus. `entrance` is the doorway object in the Nexus, and `back` the
 * westmost of the `spread` + 1 tiles you land on returning from that path; they must clear the
 * doorway's footprint. `hud` is TOA_CLIENT_CURRENT_PATH's value for the path (223/00014: Crondis
 * 4, Scabaras 1, Het 2, Apmeken 3), `levelVarbit` TOA_CLIENT_<PATH>_LEVEL.
 */
const PATHS = [
  // Apmeken's doorway (3x2, turned) covers x 3562-3563, so the return tiles lie west of it.
  { key: "APMEKEN", name: "Apmeken", first: "APMEKEN_PUZZLE", entrance: { x: 3562, y: 5146 }, back: { x: 3559, y: 5146 }, spread: 2, hud: 3, levelVarbit: 14379 },
  { key: "SCABARAS", name: "Scabaras", first: "SCABARAS_PUZZLE", entrance: { x: 3559, y: 5155 }, back: { x: 3558, y: 5154 }, spread: 0, hud: 1, levelVarbit: 14377 },
  { key: "HET", name: "Het", first: "HET_PUZZLE", entrance: { x: 3539, y: 5146 }, back: { x: 3541, y: 5146 }, spread: 2, hud: 2, levelVarbit: 14378 },
  { key: "CRONDIS", name: "Crondis", first: "CRONDIS_PUZZLE", entrance: { x: 3541, y: 5155 }, back: { x: 3544, y: 5154 }, spread: 0, hud: 4, levelVarbit: 14376 },
];
const PATH_BY_KEY = Object.fromEntries(PATHS.map((path, index) => [path.key, { ...path, index }]));
const WARDENS_ENTRANCE = { x: 3548, y: 5134 };

function loc(tile, z) {
  const { Location } = core();
  return new Location(tile.x, tile.y, z ?? tile.z ?? 0);
}

function inBox(location, box) {
  const x = location.getX();
  const y = location.getY();
  if (box.z !== undefined && location.getZ() !== box.z) return false;
  return x >= box.minX && x <= box.maxX && y >= box.minY && y <= box.maxY;
}

function inTombs(location) {
  return inBox(location, TOMBS_REGION);
}

function inLobby(location) {
  return inBox(location, LOBBY);
}

function random(min, max) {
  return core().Misc.randomInclusive(min, max);
}

function randomOf(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function shuffle(list) {
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function spread(tile, offsets) {
  return loc({ x: tile.x + random(0, offsets?.x ?? 0), y: tile.y + random(0, offsets?.y ?? 0), z: tile.z });
}

function cycle() {
  return core().World.getProcessCycle();
}

/** Runs `action` once after `ticks` game ticks, keyed to `key` so it can be cancelled with it. */
function later(key, ticks, action) {
  const { Task, TaskManager } = core();
  const task = new (class extends Task {
    constructor() {
      super(Math.max(0, ticks), key, ticks <= 0);
    }
    execute() {
      this.stop();
      action();
    }
  })();
  TaskManager.submit(task);
  return task;
}

/** Runs `action` every `ticks` ticks until it returns false, keyed to `key`. */
function repeat(key, ticks, action) {
  const { Task, TaskManager } = core();
  const task = new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), key, false);
    }
    execute() {
      if (action() === false) this.stop();
    }
  })();
  TaskManager.submit(task);
  return task;
}

function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, text),
    new EndDialogue(1),
  ));
}

function npcSay(player, npcId, text) {
  const { DialogueChainBuilder, NpcDialogue, EndDialogue } = core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new NpcDialogue(0, npcId, text),
    new EndDialogue(1),
  ));
}

/** A chatbox choice: options("Title?", "Yes.", onYes, "No.", onNo). */
function options(player, title, ...pairs) {
  const args = [];
  for (let i = 0; i < pairs.length; i += 2) args.push(pairs[i], pairs[i + 1] ?? (() => {}));
  api().sendMultiChatboxPrompt(player, title, ...args);
}

function confirm(player, title, onYes) {
  options(player, title, "Yes.", onYes, "No.", () => {});
}

/** Fades the screen out (or back in) with interface 174 and its fade script; returns its mount. */
function fade(player, out) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  return player.getPacketSender().mountSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY_GROUP, 1, {
    postScripts: [{ scriptId: SCRIPT.FADE, args }],
  });
}

/**
 * Fades out, runs `action` while the screen is black, then fades back in. `after` runs as the fade
 * goes (the raid's HUD takes its place, 227/01852 ticks 10801-10807); without it the overlay closes.
 * The move is `ticks` after the fade out and the fade back in a tick after the move, with the
 * minimap blacked out from the tick after the fade out and `busy` held until the fade in (live's
 * exits: fade T, minimap T+1, rebuild T+3, fade in T+4, HUD T+6). `ticks` is 3 as every room
 * change has it, 4 for the retry after a wipe (a two-minute failure's fade out at 541 and back in
 * at 546 in the rev 243 capture).
 *
 * What somebody else has opened over the screen meanwhile, such as a house's loading screen, stays until they close it: the fade
 * back in takes the place of this fade, of the raid's panel or of nothing. After an `action` that returns false, which moved
 * nobody, it takes only this fade's place, and `after` doesn't run. `after` gets what closes this fade and nothing else.
 */
function fadeMove(player, action, after = null, ticks = FADE_MOVE_TICKS) {
  let layer = fade(player, true);
  setVarbit(player, VARBIT.BUSY, 1);
  later(player, 1, () => setVarbit(player, VARBIT.MINIMAP_STATE, MINIMAP_HIDDEN));
  later(player, ticks, () => {
    const moved = action() !== false;
    later(player, 1, () => {
      const there = player.getPacketSender().getSubInterfaceAt?.(OVERLAY_ATMOSPHERE_UID);
      if (there === layer || (moved && (!there || there.groupId === INTERFACE.RAID_HUD))) layer = fade(player, false);
      setVarbit(player, VARBIT.MINIMAP_STATE, 0);
      setVarbit(player, VARBIT.BUSY, 0);
      later(player, FADE_CLEAR_TICKS, () => {
        const close = () => player.getPacketSender().closeSubInterfaceMount(layer);
        if (moved && after) after(close);
        else close();
      });
    });
  });
}

function setVarbit(player, id, value) {
  player.getPacketSender().sendVarbit(id, value);
}

/** The captured messages' "Join him..." / "Join her...". */
function pronoun(player) {
  return player.getAppearance?.()?.isMale?.() === false ? "her" : "him";
}

/** Live sends these on the filtered channel (type 105), not as ordinary game messages. */
function filteredLine(player, text) {
  player.getPacketSender().sendTypedMessage(core().ChatType.SPAM, text);
}

function sound(player, id, delay = 0) {
  player.getPacketSender().sendSound(id, 1, delay);
}

/**
 * A positioned sound (`sound_area_v2`), heard from `tile` by the player who is sent it, within
 * `range` tiles. Live sends most of a room's sounds this way (a puzzle plate, a falling rock, a
 * boss's strike at its own feet) and only the player's own ones on the player; `sound()` is that
 * second form. `delay` is in client cycles, as the capture's `delay` field is.
 *
 * `range` is required on purpose: live has no default (one raid's ranges span 1-15, ten appearing
 * 1381 times and five 209), so a caller must pass the range it measured rather than inherit one.
 */
function soundAt(viewer, id, tile, { range, delay = 0, loops = 1 }) {
  const location = tile.getX ? tile : loc(tile);
  viewer.getPacketSender().sendAreaSound(id, location.getX(), location.getY(), location.getZ() ?? 0, loops, delay, range);
}

/**
 * `soundAt` for the whole party: every player in `source`'s raid (a Raid, or a Room, which has one).
 * Sound and graphics a room plays at a tile belong to everyone in it.
 */
function areaSound(source, id, tile, options) {
  const raid = source?.players ? source : source?.raid;
  if (!raid) return;
  for (const player of raid.players) soundAt(player, id, tile, options);
}

/** `id` and its cache definition's width over `npc` (a boss bar, a shield, a charge). */
function setHealthBar(npc, bar) {
  if (!npc || !bar) return;
  npc.setHealthBar?.({ id: bar.id, width: bar.width });
}

function jingle(player, id) {
  player.getPacketSender().sendJingle(id, 0, { silenceFirst: true });
}

/** A graphic with an explicit delay (client cycles) and height; Graphic's own overloads guess. */
function gfx(id, { delay = 0, height = 0 } = {}) {
  const { Graphic } = core();
  const graphic = new Graphic(id);
  graphic.delay = delay;
  graphic.height = height;
  return graphic;
}

/** Live sends a room's tile graphics out to 31 tiles (Path of Crondis' clouds), past the engine's 15. */
const GRAPHIC_RANGE = 32;

function graphicAt(viewer, id, location, { delay = 0, height = 0 } = {}) {
  viewer.getPacketSender().sendGlobalGraphic(gfx(id, { delay, height }), location, GRAPHIC_RANGE);
}

/**
 * The room's own damage: it has no attacker, so it carries the raid's mark (Raid.damageTaken). A path's puzzle, a trap
 * or a fall; a boss's hit is `bossHit`.
 */
function damage(target, amount) {
  const { HitDamage, HitMask } = core();
  if (!target || amount <= 0 || target.getHitpoints() <= 0) return;
  const hit = new HitDamage(Math.trunc(amount), HitMask.RED);
  hit.__toaRoom = true;
  target.getCombat().getHitQueue().addPendingDamage([hit]);
}

/**
 * `damage` that is a boss's or its fight's hit, which Block on Dinh's bulwark reduces (HitDamage.markMonsterHit). Returns
 * what Block leaves of it, for what a boss gets by it: more than the target has left, if it is. `carried`: a tick of the
 * burn or bleed it left on them (HitDamage.markStatusDamage).
 */
function bossHit(target, amount, { carried = false } = {}) {
  const { HitDamage, HitMask } = core();
  if (!target || amount <= 0 || target.getHitpoints() <= 0) return 0;
  const hit = blockNow(target, new HitDamage(Math.trunc(amount), HitMask.RED).markMonsterHit());
  hit.__toaRoom = true;
  if (carried) hit.markStatusDamage();
  target.getCombat().getHitQueue().addPendingDamage([hit]);
  return hit.getDamage();
}

/**
 * Kills an NPC through its hit queue, so its death runs. setHitpoints(0) alone left it standing at 0
 * forever, and a room counting it never finished (Apmeken's blast, played over the MCP).
 */
function kill(npc) {
  const { HitDamage, HitMask } = core();
  if (!npc || npc.getHitpoints() <= 0) return;
  npc.getCombat().getHitQueue().addPendingDamage([new HitDamage(npc.getHitpoints(), HitMask.RED)]);
}

/**
 * The raids' escape crystal: cache obj tob_teleport (22517), "Escape crystal", ops Teleport, Wear,
 * Auto-afk, Configure. ESCAPE_CRYSTAL (25961) is the Gauntlet's, gauntlet_escape_crystal, with only
 * Activate: holding that one did nothing here (played over the MCP).
 */
function escapeCrystalId() {
  return core().ItemIdentifiers.ESCAPE_CRYSTAL_2;
}

/**
 * A highlight colour the client resolves itself: `@mes_hl_gre@text`, `blu`, `red`, `pur`, `yel`.
 * Live sends these tags instead of a `<col=......>` id, so the colour follows the player's chat
 * settings; the client's text macros (client/tests/text-macros) do the substitution. Captured:
 * `gre` (the beat-the-target line), `blu` (the spirit's arrival) and `red` (the Path of Scabaras
 * addition tablet's number, rev 243); `red` on the failed-target line is inferred from that token,
 * as no capture shows that line.
 */
function highlight(token, text = "") {
  return `@mes_hl_${token}@${text}`;
}

/** formatTicks with hundredths, as the raid summary prints times ("20:00.60", "1:02:03.00"). */
function formatTicksHundredths(ticks) {
  return `${formatTicks(ticks)}.${String((ticks * 60) % 100).padStart(2, "0")}`;
}

function formatTicks(ticks) {
  if (ticks < 0) return "0:00";
  const seconds = Math.floor((ticks * 600) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const secs = seconds % 60;
  const minutePart = hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}` : String(minutes);
  return `${minutePart}:${String(secs).padStart(2, "0")}`;
}

function displayName(player) {
  return player.getDisplayName();
}

/** Whether a tile is walkable for this raid (its own objects included). */
function floorFree(area, tile) {
  const { RegionManager } = core();
  const location = tile.getX ? tile : loc(tile);
  return !RegionManager.blocked(location, area);
}

/**
 * Moves an NPC a straight line to `tile` whatever the map blocks there, as Near-Reality's
 * collision-free walk steps (Zebak's waves and jugs, Akkha's unstable orbs, Ba-Ba's boulders,
 * the moving Wardens). The route finder found no way over those tiles, so they stood still.
 */
function walkStraight(npc, tile) {
  const location = tile.getX ? tile : loc(tile);
  npc.setFlag("movement:ignore-clipping");
  const movement = npc.getMovementQueue();
  movement.setBlockMovement?.(false);
  movement.reset();
  movement.addSteps(location);
}

/**
 * A projectile between two tiles (or from/to an actor), seen only inside `area`. It leaves
 * after `delay` client cycles and lands `duration` + `perTile` x distance cycles later.
 * Returns the landing time in game ticks, for lining damage up with it.
 *
 * `startHeight`/`endHeight` are the code's quarter units (the packet multiplies by 4): pass the
 * capture's height divided by 4. `progress` is where along the start tile it begins, in 1/128ths of
 * a tile, and is the capture's field unchanged: live's 0 (a fireball's rise and fall, a bomber's
 * arc), 96 (the eggs), 30 (the soldier's heal), 64 (the engine default, a plain straight shot).
 */
function tileProjectile(area, from, to, id, { delay = 0, duration = 30, perTile = 5, startHeight = 43, endHeight = 0, angle = 16, progress = 64 } = {}) {
  const { Projectile } = core();
  const start = from.getLocation ? Projectile.centreOf(from) : (from.getX ? from : loc(from));
  const end = to.getLocation ? Projectile.centreOf(to) : (to.getX ? to : loc(to));
  const lockon = to.getLocation ? to : null;
  const speed = delay + duration + start.getDistance(end) * perTile;
  new Projectile(start, end, lockon, id, delay, speed, startHeight, endHeight, area)
    .withAngle(angle).withProgress(progress).sendProjectile();
  return Math.ceil(speed / 30);
}

/** Throws a player `dx`,`dy` tiles over a few client cycles. */
function knockback(player, dx, dy, { ticks = 2, delay = 0, speed = 30, direction = 0, animation = -1 } = {}) {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = core();
  if (dx === 0 && dy === 0) return;
  TaskManager.submit(new ForceMovementTask(player, ticks,
    new ForceMovement(player.getLocation().clone(), new Location(dx, dy), delay, speed, direction, animation)));
}

/**
 * The player turns to the object they clicked. Live faces the object's own tile on the tick the
 * player stops - `[facing] coord=(3582,5279), sizez=3` for the Scabaras Continue, and the same shape
 * at the room's spawn holes and Simon-says buttons - so a click never leaves the player looking the
 * way their last walk step went. The encoder here has the one-update angle form and no footprint,
 * so the turn is sent at the click and once more on the next tick, and only while the player is
 * still where the click found them: a handler that places the player by hand (a barrier's two-tile
 * walk, which clears the facing on purpose) or a click another plugin answers must not carry an
 * angle back to what they left. The footprint form (`coord` plus `sizez`) is a core change, not a
 * plugin's.
 */
function faceObject(player, object) {
  const tile = object?.getLocation?.();
  const face = player?.forcePositionToFace ?? player?.setPositionToFace;
  if (!tile || typeof face !== "function") return;
  const from = player.getLocation?.();
  face.call(player, tile);
  later(player, 1, () => {
    const now = player.getLocation?.();
    if (from && now && (now.getX() !== from.getX() || now.getY() !== from.getY() || now.getZ() !== from.getZ())) return;
    face.call(player, tile);
  });
}

/**
 * Hooks every option of the objects with these names. The handler gets the event with
 * `option` set to the clicked option's label and returns false to let others handle it.
 * ToA's barriers, entries and exits share their names and differ only by where they stand,
 * so handlers check the player's raid or position rather than one exact option label.
 * The turn towards the object (`faceObject`) is ToA's alone: those names are generic - "Entry",
 * "Exit", "Tile", "Barrier" - and objects elsewhere in the world carry them too, so a click
 * outside the tombs and the lobby is left to whoever answers it.
 */
function onObject(pluginApi, names, handler) {
  const wanted = new Set([].concat(names));
  pluginApi.onObjectInteraction((event) => {
    if (event.handled || !Number.isInteger(event.clickType)) return;
    const definition = event.definition;
    if (!wanted.has(definition?.getName?.())) return;
    event.option = definition.getInteractions?.()?.[event.clickType - 1] ?? "";
    const where = event.player?.getLocation?.();
    if (where && (inTombs(where) || inLobby(where))) faceObject(event.player, event.object);
    if (handler(event) !== false) event.handled = true;
  });
}

/**
 * Stops the player's attack and clears its delay, so the next target can be hit at once.
 * Near-Reality does this for the Wardens' energy siphons and the Scabaras obelisks. Call it as
 * the attack goes out (onPlayerDealtDamage), after its delay was set; the hit still lands.
 */
function skipAttackDelay(player, target = null) {
  const combat = player.getCombat();
  combat.reset();
  combat.setAttackDelay(0);
  // Stopping the attack also stops facing; keep facing what was just struck.
  if (target) player.setPositionToFace(target.getLocation());
}

function isProtected(player, style) {
  const { PrayerHandler } = core();
  const prayer = style === "magic" ? PrayerHandler.PROTECT_FROM_MAGIC
    : style === "ranged" ? PrayerHandler.PROTECT_FROM_MISSILES
      : PrayerHandler.PROTECT_FROM_MELEE;
  return PrayerHandler.isActivated(player, prayer);
}

module.exports = {
  filteredLine,
  walkStraight,
  skipAttackDelay,
  faceObject,
  bind,
  core,
  api,
  LOBBY,
  LOBBY_RETURN,
  LOBBY_ENTRANCE,
  NECROPOLIS_EXIT,
  OBELISK_TILE,
  TOMBS_REGION,
  TOMBS_PLANES,
  MAX_PARTY_SIZE,
  MAX_LOBBY_PARTIES,
  modeName,
  VARBIT,
  VARP,
  INTERFACE,
  SCRIPT,
  OVERLAY_HUD_UID,
  OVERLAY_ATMOSPHERE_UID,
  MAIN_MODAL_UID,
  EVENT,
  JINGLE,
  SOUND,
  GRAPHIC,
  HEALTH_BAR,
  ROOMS,
  PATHS,
  PATH_BY_KEY,
  WARDENS_ENTRANCE,
  loc,
  inBox,
  inTombs,
  inLobby,
  random,
  randomOf,
  shuffle,
  spread,
  cycle,
  later,
  repeat,
  statement,
  npcSay,
  options,
  confirm,
  fade,
  fadeMove,
  FADE_MOVE_TICKS,
  FADE_WIPE_TICKS,
  pronoun,
  sound,
  soundAt,
  areaSound,
  setHealthBar,
  jingle,
  gfx,
  graphicAt,
  damage,
  bossHit,
  kill,
  escapeCrystalId,
  highlight,
  formatTicks,
  formatTicksHundredths,
  displayName,
  isProtected,
  onObject,
  floorFree,
  tileProjectile,
  knockback,
};
