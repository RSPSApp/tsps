"use strict";

/**
 * Fortis Colosseum: shared ids, tiles and small helpers every unit uses.
 *
 * Wiki: https://oldschool.runescape.wiki/w/Fortis_Colosseum
 * docs/fortis-colosseum.md records the live capture these ids and tiles come from.
 */

const { closeFade } = require("../../world/AtmosphereOverlay");
const { playsOwnSong } = require("../../quests/QuestScenes");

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

/** Where the entrance in the city puts you: the lobby under the Colosseum (capture). */
const LOBBY = { x: 1799, y: 9506, z: 0 };
/** The lobby's stairs back up lead here, where the capture stood to use the entrance (1796, 3106). */
const CITY = { x: 1795, y: 3106, z: 0 };
/** Death puts you back in the lobby beside Minimus (capture). */
const LOBBY_RESPAWN = { x: 1804, y: 9508, z: 0 };

/**
 * The arena floor in the city's map square. It is walled in (no city tile reaches it), so a
 * private area over it keeps every run apart without copying the map.
 */
const ARENA = { minX: 1806, maxX: 1842, minY: 3088, maxY: 3128 };
/** Where each run starts, and where Minimus and the seated Sol Heredit wait (capture). */
const ARENA_START = { x: 1824, y: 3094 };
const MINIMUS_START = { x: 1824, y: 3106 };
/** Where the forced arrival walk ends: five tiles short of Minimus (capture t16-22). */
const ARRIVAL_WALK = { x: 1824, y: 3101 };
/** Where the arrival teleport faces: up the column at Minimus (capture t15). */
const ARRIVAL_FACE = { x: 1824, y: 3104 };
const SOL_SEAT = { x: 1823, y: 3123 };

const NPC = {
  MINIMUS_LOBBY: 12807,
  MINIMUS_ARENA: 12808,
  SOL_SEATED: 12827,
  SOL_HEREDIT: 12821,
  HARMINIA: 12766,
};

const OBJECT = {
  CITY_ENTRANCE: "Colosseum entrance",
  LOBBY_STAIRS: "Stairs",
  TUNNEL: "Entrance",
  BANK_CHEST: 50748,
  /** Blocks the tiles under the seated Sol Heredit (capture). */
  SOL_SEAT_BLOCKER: 50703,
  /** The throne his seat turns into as he jumps down (capture: added at cutscene +5). */
  SOL_THRONE: 52514,
};

const VARP = {
  WAVE_START_TIME: 4133,
  WAVE_DAMAGE_TAKEN: 4134,
  LAST_MODIFIER_GLORY: 4135,
  /**
   * colosseum_last_wave_duration: the wave just cleared, in ticks, set on its completion tick. The
   * intermission script (4943) reads it for the summary tab's wave duration and speed bonus.
   */
  LAST_WAVE_DURATION: 4136,
  /** colosseum_total_duration: every wave so far added up, set with the wave's own (the summary's total time). */
  TOTAL_DURATION: 4137,
  /**
   * total_colosseum_waves_completed: the account's lifetime cleared waves, +1 on every completion
   * (wave 12's included) and never reset. Read by cache script 1797 (`>= 100` opens a rank).
   */
  TOTAL_WAVES_COMPLETED: 4131,
  /** total_sol_kills: the account's lifetime Sol Heredit kills, +1 on the kill tick. Summed into the totals by 4776/4778/10310. */
  TOTAL_SOL_KILLS: 4187,
  /** colosseum_glory: the best Glory. The emote tab's Fortis Salute reads it (cache script 4922). */
  BEST_GLORY: 4130,
};

const VARBIT = {
  /** Set once Minimus has given his introduction (capture). */
  INTRO: 9807,
  /** The modifier picked on the intermission screen, 1-3 (capture). */
  SELECTED_MODIFIER: 9788,
  HIGHEST_WAVE: 11410,
  MULTIWAY: 4605,
  /** colosseum_killtime_latest: the last Sol kill's run time in ticks (1479, 1016, 769, 549, ...). */
  KILLTIME_LATEST: 9812,
  /** colosseum_killtime_best: that time only when it beat the previous one (1150 t27067 and t28168 send none). */
  KILLTIME_BEST: 9811,
};

const INTERFACE = {
  INTERMISSION: 865,
};

const COMPONENT = {
  MOD_BUTTONS: [15, 16, 17],
  CONFIRM: 41,
  /** Claim (10) opens a client-side popup; its Confirm (22) is the click that reaches us (cache 865). */
  CLAIM_CONFIRM: 22,
};

const SCRIPT = {
  INTERMISSION_INIT: 4931,
  /** Redraws the three modifier buttons, highlighting varbit 9788's (args: the offer, waves done). */
  INTERMISSION_BUTTONS: 4934,
  /** Redraws the Continue button for the selection (arg: waves done). */
  INTERMISSION_CONTINUE: 4932,
  FADE: 948,
};

/**
 * The content's own sounds (capture). Every one of them was measured on the wire: see
 * docs/fortis-colosseum.md, section Sounds.
 */
const SOUND = {
  JAVELIN_HIT_PLAYER: 8348,
  VOLATILITY_EXPLOSION: 7970,
  VOLATILITY_EXPLOSION_LARGE: 7992,
  JAVELIN_HIT: 8353,
  JAVELIN_HIT_FLOOR: 8352,
  JAVELIN_ARTILLERY_WHOOSH: 8356,
  SHAMAN_WATER_IMPACT: 8339,
  SHOCKWAVE_IMPACT: 5774,
  MANTICORE_HIT: 600,
  CRYSTAL_BEAM: 8230,
  CRYSTAL_CHARGE: 8053,
  CRYSTAL_CHARGE_TOP: 10046,
  CRYSTAL_TOTEM_FIRST_BEAM: 8253,
  CRYSTAL_TOTEM_FUSE: 8213,
  DOOM_IMPACT: 8025,
  MODIFIER_CONTINUE: 8010,
  MODIFIER_GLORY: 8014,
  MODIFIER_CLAIM: 7998,
  MODIFIER_CLAIM_CHEST: 7971,
  BACK_BREAK: 8095,
  /** Capture (R2, every bee wave): the jar the swarm launches from - falling, then two breaks. */
  BEE_JAR_FALLING: 8016,
  BEE_JAR_BREAK: 7974,
  BEE_JAR_BREAK_B: 7983,
};

/**
 * The Colosseum's track, and the silence the client plays around the victory jingle (capture: every
 * wave start re-sends the track, and the kill replaces it with silence, the jingle and silence).
 */
const MUSIC = { COLOSSEUM: 782, SILENCE: 147, VICTORY_JINGLE: 305, VICTORY_JINGLE_LENGTH: 4671 };
/** A wave start fades the track out and back in over this many client cycles (capture). */
const MUSIC_WAVE_FADES = { fadeOutDelay: 0, fadeOutSpeed: 60, fadeInDelay: 60, fadeInSpeed: 0 };
const MUSIC_NO_FADES = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
/** Silence is faded out over this many cycles at the end of the kill (capture). */
const MUSIC_KILL_TAIL_FADES = { fadeOutDelay: 0, fadeOutSpeed: 50, fadeInDelay: 0, fadeInSpeed: 0 };
/** The 552-tick refresh's own silence, fading out at 20 (capture: R1 t595, then the track at +2). */
const MUSIC_REFRESH_SILENCE_FADES = { fadeOutDelay: 0, fadeOutSpeed: 20, fadeInDelay: 0, fadeInSpeed: 0 };
/** Capture (R1: 595, 1147, 1699 ... 5013, all 552 apart): the run's track lasts 552 ticks. */
const MUSIC_REFRESH_TICKS = 552;

/** A heal splat (RuneLite HitsplatID.HEAL). */
const HEAL_SPLAT = 6;

/** minimap_state: 2 hides the minimap (the Sol Heredit cutscene), 0 shows it (capture). */
const MINIMAP_STATE_VARBIT = 6719;

/** Glory titles (Wiki): the best Glory earned decides how Minimus greets you. */
const RANKS = [
  [20000, "Grand Champion"], [16000, "Champion"], [12000, "Hero"], [8000, "Gladiator"],
  [5000, "Challenger"], [2000, "Brawler"], [0, "Rookie"],
];
const BANK_GLORY = 2000;

const FINAL_WAVE = 12;
const WAVES_BEFORE_SOL = 11;

const ATTR = {
  INTRO: "colosseum:intro",
  /** Harminia's one-time Champion greeting has been finished. */
  HARMINIA_GREETED: "colosseum:harminia-greeted",
  GLORY: "colosseum:glory",
  NO_WARNING: "colosseum:skip-warning",
  /** The last Sol Heredit kill's run time in ticks (varbit 9812 is read from it at every entry). */
  LAST_KILL: "colosseum:last-kill-ticks",
  /** Set from the entrance click until the run exists: the lock the click sets covers the fade. */
  ENTERING: "colosseum:entering",
};

const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_CYCLES = 50;
/** The fade closes this long after the screen opens; into the arena, as Minimus has spoken (rsprox.net 1227 t258, t333 and t1029, 1242 t113 and t376, normal world). */
const FADE_CLOSE_TICKS = 2;
const ARENA_FADE_CLOSE_TICKS = 6;

function loc({ x, y, z = 0 }) {
  const { Location } = core();
  return new Location(x, y, z);
}

function inArena(location) {
  const x = location.getX();
  const y = location.getY();
  return location.getZ() === 0 && x >= ARENA.minX && x <= ARENA.maxX && y >= ARENA.minY && y <= ARENA.maxY;
}

function gloryOf(player) {
  return Math.max(0, Math.trunc(Number(player.getAttribute(ATTR.GLORY)) || 0));
}

function syncGlory(player) {
  player.getPacketSender().sendConfig(VARP.BEST_GLORY, gloryOf(player));
}

function rankOf(player) {
  const glory = gloryOf(player);
  return RANKS.find(([required]) => glory >= required)[1];
}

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

/**
 * Like `later`, but the action runs after the player's input of that tick (tasks run before it):
 * for a rule that reads what the player has just clicked. `flushAfterInput` is called by the arena
 * once the player's turn is over.
 */
function afterInput(run, ticks, action) {
  return later(run, ticks, () => {
    (run.afterInput ||= []).push(action);
  });
}

function flushAfterInput(run) {
  const due = run.afterInput;
  if (!due || due.length === 0) return;
  run.afterInput = [];
  for (const action of due) action();
}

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

/**
 * A line in the player's chatbox under the speaker's name (capture: every Colosseum NPC line is
 * sent both over the NPC's head and here, as npc_say).
 */
function npcSay(player, name, text) {
  if (!text) return;
  const { ChatType } = core();
  player.getPacketSender().sendTypedMessage(ChatType.NPC_SAY, text, name);
}

/** One sound (capture ids in SOUND): `volume` 1-255, `delay` in client cycles. */
function sound(player, id, { volume = 255, delay = 0 } = {}) {
  if (!player?.getPacketSender) return;
  player.getPacketSender().sendSound(id, volume, delay);
}

/** A positional sound at a tile (the area sounds the capture logs). */
function areaSound(player, id, tile, { radius = 0, delay = 0, attenuation = 0 } = {}) {
  if (!player?.getPacketSender || !tile) return;
  player.getPacketSender().sendAreaSound(id, tile.x, tile.y, tile.z ?? 0, 1, delay, radius, attenuation);
}

/**
 * The cam_forceangle client script (143), as the Signposts and Hallowvale captures use it: pitch
 * then yaw, both in 1/1024 turns.
 */
const SCRIPT_FORCE_ANGLE = 143;
function forceAngle(player, pitch, yaw) {
  player.getPacketSender().sendClientScript(SCRIPT_FORCE_ANGLE, pitch, yaw);
}

/** The run's songs are the Area mode's (every recorded run's): on Single or Shuffle the player's own song goes on. */
const ownSong = (player) => playsOwnSong(api(), player);

/**
 * Plays a track with its fades. `sendSong` only notes the song - it does not update what a
 * jingle resumes (`lastMusicTrack`), so a popup's jingle after the victory silence would
 * resurrect this track (R1 plays nothing there); the two are kept in step here.
 */
function playSong(player, trackId, fades) {
  if (ownSong(player)) return;
  player.getPacketSender().sendSong(trackId, fades);
  player.getSession?.().setCurrentMusicTrack?.(trackId);
}

/**
 * A jingle on its own. The engine's sendJingle re-sends the track that is playing first (live's
 * jingles do that), which the Colosseum's kill does not want, so the packet is sent directly.
 */
function playJingle(player, jingleId, length) {
  const session = player.getSession?.();
  if (session?.sendClientPacket) {
    session.sendClientPacket(core().encodePlayJingle(jingleId, length));
    return;
  }
  player.getPacketSender?.().sendJingle?.(jingleId, length);
}

/** The victory jingle as captured: silence, the jingle, then silence fading out. */
function playVictoryJingle(player) {
  if (ownSong(player)) {
    player.getPacketSender().sendJingle(MUSIC.VICTORY_JINGLE, MUSIC.VICTORY_JINGLE_LENGTH);
    return;
  }
  playSong(player, MUSIC.SILENCE, MUSIC_NO_FADES);
  playJingle(player, MUSIC.VICTORY_JINGLE, MUSIC.VICTORY_JINGLE_LENGTH);
  playSong(player, MUSIC.SILENCE, MUSIC_KILL_TAIL_FADES);
}

function statement(player, text) {
  const { DialogueChainBuilder, StatementDialogue, EndDialogue } = core();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    new StatementDialogue(0, text),
    new EndDialogue(1),
  ));
}

/** A chatbox choice: options("Title?", "Yes.", onYes, "No.", onNo). */
function options(player, title, ...pairs) {
  const args = [];
  for (let i = 0; i < pairs.length; i += 2) args.push(pairs[i], pairs[i + 1] ?? (() => {}));
  api().sendMultiChatboxPrompt(player, title, ...args);
}

/** Plays one of Minimus's transcript variants (data/definitions/npc-dialogues.json). */
function minimusSays(player, variant, npc = null) {
  const request = { player, npc, npcId: NPC.MINIMUS_LOBBY, variant, handled: false };
  api().emitCustomEvent("npc-dialogue:start", request);
  return request.handled;
}

function fade(player, out, closeTicks = FADE_CLOSE_TICKS) {
  const args = out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
  player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
    postScripts: [{ scriptId: SCRIPT.FADE, args }],
  });
  if (!out) closeFade(core(), player, closeTicks);
}

/** Fades out, runs `action` two ticks later while the screen is black, then fades back in. */
function fadeMove(player, action, closeTicks = FADE_CLOSE_TICKS) {
  fade(player, true);
  later(player, 2, () => {
    action();
    fade(player, false, closeTicks);
  });
}

module.exports = {
  bind, core, api,
  ARENA_FADE_CLOSE_TICKS,
  LOBBY, CITY, LOBBY_RESPAWN, ARENA, ARENA_START, MINIMUS_START, ARRIVAL_WALK, ARRIVAL_FACE, SOL_SEAT,
  NPC, OBJECT, VARP, VARBIT, INTERFACE, COMPONENT, SCRIPT, RANKS, BANK_GLORY,
  FINAL_WAVE, WAVES_BEFORE_SOL, ATTR, SOUND, MUSIC, MUSIC_WAVE_FADES, MUSIC_NO_FADES,
  MUSIC_KILL_TAIL_FADES, MUSIC_REFRESH_SILENCE_FADES, MUSIC_REFRESH_TICKS, HEAL_SPLAT, SCRIPT_FORCE_ANGLE, MINIMAP_STATE_VARBIT,
  loc, inArena, gloryOf, syncGlory, rankOf, later, afterInput, flushAfterInput, repeat, statement, options, minimusSays, fade, fadeMove,
  npcSay, sound, areaSound, forceAngle, ownSong, playSong, playJingle, playVictoryJingle,
};
