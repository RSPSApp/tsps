// A run of the Inferno: a private copy of the arena, its waves, the rocky supports, the
// JalTok-Jad waves and the hand-off to TzKal-Zuk (Zuk.Inferno.js).
// Rules: https://oldschool.runescape.wiki/w/The_Inferno
//
// Arena tiles (spawn points, supports, Jad and revival spots) are the live ones, read off the
// recordings. They sit in region 9043.
const { FINAL_WAVE, JAD_WAVE, TRIPLE_JAD_WAVE, ZUK_WAVE, waveAt } = require("./Waves.Inferno");
const CombatAchievements = require("./CombatAchievements.Inferno");
const { playsOwnSong } = require("../../quests/QuestScenes");

let api;
let core;
let monsters;
let zuk;
let InfernoArea = null;
const sessions = new WeakMap();
const DEFEATED_MESSAGE = "You have been defeated!";

const ATTR_WAVE = "inferno:wave";
/** ::infernowave outside a run: the wave the next run starts at (not saved). */
const ATTR_START_WAVE = "inferno:start-wave";
const ATTR_SUPPORTS = "inferno:supports";
const ATTR_COMPLETIONS = "inferno:completions";
// The ticks the run has run for, kept over a logout so a resumed run still prints its whole length
// (live's resumed recording: "Duration: 1:59:05" for a run of about 21 minutes' play). Elapsed ticks,
// never the cycle the run started on: a process cycle restarts at 0 with the server, so a saved start
// from an older process made the duration - and any "personal best" cut from it - whatever the two
// counters happened to differ by.
const ATTR_ELAPSED_TICKS = "inferno:elapsed-ticks";
// The epoch millisecond the run was put away at. Live's clock rides the pause, so the time spent
// logged out is counted back in on the next login; an epoch needs no process of its own to be read.
const ATTR_PAUSED_AT_MS = "inferno:paused-at-ms";
const TICK_MS = 600;
const WAVE_MESSAGE_COLOUR = "ef1020";
// rsprox 20261116T222326 (three jumps in): Wave 1 is called 21 ticks after the landing. A run
// resumed at a login calls its wave 15 ticks after the login's first tick (live's one resumed run:
// "Wave: 66" on its 15th tick, where 10 put ours on the 9th).
const FIRST_WAVE_AFTER_LANDING_TICKS = 21;
const FIRST_WAVE_AFTER_LOGIN_TICKS = 16;
// Live (80 completions in the Inferno recordings): the last creature's removal, "Wave completed!",
// the song to silence and jingle 76 land on one tick, and the next wave's red message comes 6
// ticks after that tick.
const WAVE_DELAY_TICKS = 6;
const WAVE_COMPLETE_MESSAGE = "Wave completed!";
const WAVE_JINGLE = 76;
// The music with the waves (both live recordings): the completion silences the song (147), the
// inferno track (500) restarts 8 ticks after the completion - two ticks after the next wave's
// message - and it is replayed every ~501 ticks it has been running (three samples: 501, 501, 503),
// which is what keeps a long wave's or the Zuk fight's music from simply stopping halfway.
const SILENCE_SONG = 147;
const WAVE_SONG = 500;
const NO_SONG_FADES = { fadeOutDelay: 0, fadeOutSpeed: 0, fadeInDelay: 0, fadeInSpeed: 0 };
const SONG_AFTER_COMPLETION_TICKS = 8;
const SONG_LOOP_TICKS = 501;
// A run's own song starts ten ticks in (live: the track starts 10 ticks after the landing, 11
// before wave 1's message). A resumed run's starts on the login's 4th recorded tick (live's one
// resumed run), the same one tick earlier than its recorded tick as the wave's.
const SONG_AFTER_START_TICKS = 10;
const SONG_AFTER_LOGIN_TICKS = 5;
// Wave 68's completion to the message box that opens the Zuk transition (Zuk.Inferno.js stages the rest).
const ZUK_WAVE_DELAY_TICKS = 10;
// Live (inferno2 [2090]/[2095]): Zuk falls, and the player is put out five ticks later.
const EXIT_DELAY_TICKS = 5;
// The arena is seen across, as live sends it (`npc_info_large` throughout): the world's 15 tiles drop a
// wave, a support or Zuk from the client as the player crosses it.
const ARENA_NPC_VIEW_DISTANCE = 64;
// tzhaar_fightcave_logout: 1 once a logout is requested, 2 once the run is paused for it.
const LOGOUT_VARBIT = 1548;
// player_in_inferno: 1 from the landing or the login into a run, 0 as the player is put out (rsprox 3958 tick 233, 3961 ticks 1 and 23).
const IN_INFERNO_VARBIT = 11878;
const LOGOUT_PAUSED = "<col=ef1020>Your logout request has been received. The minigame will be paused at the end of this wave.<br><col=ef1020>If you try to log out before that, you will have to repeat this wave.";
// "You can no longer log out at the start of a wave during the Inferno" (Wiki, Inferno, 15 March 2018). The hold runs from
// the completed wave, not from the next one's start: with a click on every tick it let go 20 ticks after "Wave completed!",
// 14 after the next "Wave: N" (rsprox 206; 2110 too), and players who had taken their TokKul and left were still refused 13
// and 16 ticks after their last wave (2101, 2102). A run's or a login's first wave has none (3959, 205), nor has a pause (2107, 2118).
const LOGOUT_HOLD_TICKS = 20;
const LOGOUT_HELD = "You cannot logout at the start of a wave!";
const PAUSED_MESSAGE = "<col=ef1020>The Inferno has been paused. You may now log out.";
const COMPLETION_TOKKUL = 16440;
// rsprox 3961 tick 23, the line's own break with it.
const TOKKUL_LINE = "Well done in Inferno, you can take this TokKul as<br>reward.";
// Ours: what the other full packs in here are told (OpenWindowItems).
const FULL_PACK_MESSAGE = "Your inventory is full, so some of your items have been placed on the ground.";
// Wiki (Jal-nib-rek): 1/100 for a completion, 1/75 when TzKal-Zuk is the Slayer task.
const PET_CHANCE = 100;
const PET_CHANCE_ON_TASK = 75;
// Tokkul for a failed run is half the hitpoints of every creature in the waves cleared.
const FAILED_RUN_TOKKUL_SHARE = 0.5;

const BOUNDS = { minX: 2240, maxX: 2303, minY: 5312, maxY: 5375 };
// rsprox 20261116T222326: the landing, 19 tiles north and 1 east of the cave exit (2269,5325) in
// all three runs, with the landing seq 4367.
const CENTRE = { x: 2270, y: 5344 };
const LANDING_ANIM = 4367;
// Out, on a free tile within 2 of TzHaar-Ket-Keh (2494,5113): 2494,5111, 2497,5115 and 2495,5115
// in the same recording.
const EXIT = { x: 2495, y: 5113 };
const EXIT_SPREAD = 2;
const TZHAAR_KET_KEH_TILE = { x: 2494, y: 5113 };
const NIBBLER_NEST = { x: 2266, y: 5346 };
const NIBBLERS_PER_TILE = 2;
// South-west corners of the nine spots the waves' creatures spawn on (189 wave-start spawns in waves
// 1-66, all on these nine, none reused inside a wave). Which creature takes which spot is rolled per
// wave, unlike the Fight Caves; every creature spawns facing south and turns to the player on its
// first event.
const SPAWNS = [
  { x: 2258, y: 5353 }, { x: 2260, y: 5347 }, { x: 2262, y: 5335 },
  { x: 2258, y: 5330 }, { x: 2272, y: 5330 }, { x: 2280, y: 5333 },
  { x: 2280, y: 5346 }, { x: 2279, y: 5353 }, { x: 2273, y: 5341 },
];
// A Jal-Zek raises the dead on the tile it faces, 0-1 tiles off it: every revival of the recordings
// landed inside this band, a few tiles north-east of the arena centre.
const REVIVAL_BAND = { minX: 2271, maxX: 2276, minY: 5343, maxY: 5346 };
const SINGLE_JAD = { x: 2265, y: 5347 };
// The three Jads attack 3 ticks apart in this order; each then attacks every 9 ticks.
const TRIPLE_JADS = [{ x: 2274, y: 5346 }, { x: 2268, y: 5335 }, { x: 2265, y: 5347 }];
const TRIPLE_JAD_STAGGER_TICKS = 3;
const TRIPLE_JAD_ATTACK_TICKS = 9;
const JAD_FIRST_ATTACK_TICKS = 4;
// Rocky supports: the loc is a multiloc whose varbit picks the damage stage the client draws.
const SUPPORTS = [
  { key: "west", objectId: 30353, x: 2257, y: 5349 }, // rocky_support_multi
  { key: "north", objectId: 30355, x: 2274, y: 5351 }, // inferno_safespot3: rsprox 3958 tick 233, 3959 to 3961 tick 1
  { key: "south", objectId: 30354, x: 2267, y: 5335 },
];
const SUPPORT_HITPOINTS = 255;
// The support's definition has no combat stats, so its maximum falls back to the class default 10 and
// the health bar would read 255/10: the run sets the real one and keeps its damage (its regen clock
// runs whether or not it fights).
const NO_REGEN_FLAG = "combat:no-regen";
const SUPPORT_COLLAPSE_ANIM = 7561;
const SUPPORT_COLLAPSE_TICKS = 3;
// 100_cauldron_explodes, range 10, at the pillar's south-west tile + (1,1): every collapse, mid-run
// included (pillars.bin [353] and [517]).
const SUPPORT_COLLAPSE_SOUND = 1021;
const SUPPORT_COLLAPSE_SOUND_RADIUS = 10;
const SUPPORT_COLLAPSE_SOUND_OFFSET = { x: 1, y: 1 };
const SUPPORT_REACH = 1;
// Wiki (Yt-HurKot): "Inferno healers restore 15-24 hitpoints", every 4 ticks.
const JAD_HEAL_TICKS = 4;
const JAD_MIN_HEAL = 15;
const JAD_MAX_HEAL = 24;
const JAD_HEALERS_SINGLE = 5;
const JAD_HEALERS_EACH = 3;
// Two tiles, counted to the Jad's 5x5 footprint: live's 53 heals across the five Jad kills in
// inferno2 came 38 times from one tile out and 15 times from two, never from farther, and a
// five-healer Jad challenge's 15 come 12 from one and 3 from two - a healer heals on the tick it
// arrives, before it has finished closing in.
const HEALER_REACH = 2;
const HEAL_GRAPHIC = 444; // TZHAAR_HEAL
// Live carries it at height 256 (quarter units) on a Jad's body and at 150 on the ground where a
// Jal-Zek raises a creature: the same graphic, a different graphic (npc spotanim / tile anim).
const HEAL_GRAPHIC_HEIGHT = 256;
const REVIVE_GRAPHIC_HEIGHT = 150;
const HEALER_HEAL_ANIM = 2639;
const MELEER_DIG_AFTER_TICKS = 50;
const MELEER_REDIG_TICKS = { min: 40, max: 60 };
// The dig timer cannot be reset by entering combat inside the wave's first 30 ticks (Wiki: Jal-ImKot).
const MELEER_DIG_RESET_GUARD_TICKS = 30;
const MELEER_DIG_TICKS = 3;
const MELEER_DIG_ANIM = 7600;
const MELEER_RISE_ANIM = 7601;
// Wiki (Jal-ImKot): "There is a six game tick delay before the Jal-ImKot attacks after resurfacing".
// That names no origin, so which end of the rise the six run from is this patch's reading: from the
// *end* of the three-tick rise animation (7601), which puts 6 + 3 = 9 ticks from the tick the rise
// starts - what this constant is, and why it is 9 and not 6. Live, measured from the rise tick
// (inferno1, inferno2, blobs_meleers): first `jalimkot_attack` at rise+9 on 16 of 24 rises, +10 on
// 2, +12 on 1, +69 on 1 (held up behind the player's pathing), 4 with no attack in the window.
// tsps played it on rise+6, the last tick of the animation.
const MELEER_ATTACK_AFTER_RISE_TICKS = 9; // from the start of the rise, not from its end
// Live holds the rise tile this long before its first step (the rise animation's length):
// the earliest live walk off the rise tile is rise+3.
const MELEER_RISE_HOLD_TICKS = 3;
// mole_burrow_down / mole_burrow_up (Wiki: Jal-ImKot), on the dig and the rise, same tick, range 10.
const MELEER_DIG_SOUND = 1641;
const MELEER_RISE_SOUND = 1644;
// The range of a live area sound in the arena (mole burrows, revives, collapses): inaudible past it.
const SOUND_RADIUS = 10;
const MAGER_REVIVE_ANIM = 7611;
// zanik_resurrection, range 10, at the revival tile (Wiki: Jal-Zek).
const MAGER_REVIVE_SOUND = 1095;
const MAGER_REVIVE_SOUND_RADIUS = 10;
const MAGER_REVIVE_MESSAGE = "Jal-Zek uses his power to trigger the rebirth of a fallen foe.";
// Keh's three lines as live writes them, each with the sequence his head plays (inferno2 [1014]
// chatscared2, [2095] chathap2, [2104] chathap1). The <br> is live's own break, not the client's.
const KEH_INTRO_NAME = "Tzhaar-Ket-Keh";
const KEH_INTRO_LINE = "No! TzKal-Zuk's prison is breaking down. There's<br>nothing I can do for you now, JalYt!";
const KEH_INTRO_SEQ = 597;
const KEH_DEFEATED_LINE = "You are very impressive for a JalYt. You managed to<br>defeat TzKal-Zuk, for now...";
const KEH_DEFEATED_SEQ = 568;
const KEH_CAPE_LINE = "Please accept this cape as a token of appreciation.";
const KEH_CAPE_SEQ = 567;
// Wiki (Jal-Zek): "a 1/10 chance of choosing to use its respawn ability instead of performing a
// regular attack" - and no cooldown: the live run revived twice 20 ticks apart in a one-mager wave.
const MAGER_REVIVE_CHANCE = 10;
// The AkRek come out of a dying Jal-Ak two ticks after the blob's death animation starts, on the tick
// the blob itself is removed; they attack 3 ticks later.
const AKREK_FIRST_ATTACK_TICKS = 3;

function init(pluginApi, combat, zukPhase) {
  api = pluginApi;
  core = pluginApi.core;
  monsters = combat;
  zuk = zukPhase;
}

function ids() {
  const Npcs = core.NpcIdentifiers;
  return {
    bat: Npcs.JAL_MEJRAH, blob: Npcs.JAL_AK, meleer: Npcs.JAL_IMKOT, ranger: Npcs.JAL_XIL,
    mager: Npcs.JAL_ZEK, jad: Npcs.JALTOK_JAD, nibbler: Npcs.JAL_NIB,
  };
}

const cycle = () => core.World.getProcessCycle();
const tile = ({ x, y }) => new core.Location(x, y, 0);
const sessionOf = (player) => sessions.get(player) ?? null;

function inArena(player) {
  const location = player.getLocation();
  return location.getZ() === 0
    && location.getX() >= BOUNDS.minX && location.getX() <= BOUNDS.maxX
    && location.getY() >= BOUNDS.minY && location.getY() <= BOUNDS.maxY;
}

/**
 * TzHaar-Ket-Keh's chathead is named by hand: the server's definition for 7690 has no name, so the
 * box went out nameless where live shows it (rsprox 20261116T222326).
 */
const SPEAKER_NAMES = { 7690: "TzHaar-Ket-Keh" };
// rsprox 20261116T222326: "Not a very good attempt..." plays chathead seq 610.
const DISAPPOINTED_SEQ = 610;

function say(player, npcId, ...lines) {
  sayWith(player, npcId, undefined, ...lines);
}

/**
 * One of Keh's lines with its continue held back - blank text and no PAUSEBUTTON - as live sends the
 * cutscene's (inferno2 [1014]). It is no chain: nothing advances it, the wave's message closes it.
 */
function sayHeld(player, npcId, text, expression, name = SPEAKER_NAMES[npcId]) {
  new core.NpcDialogue(0, npcId, text, name, expression).sendHeld(player);
}

// NpcDialogue's chat_left. Live closes it as the Zuk fight's message lands (inferno2 [1022]).
const NPC_DIALOGUE_GROUP = 231;

function closeChatbox(player) {
  player.getPacketSender().closeInterface(NPC_DIALOGUE_GROUP);
}

/**
 * Live's wave end: the song to silence and the wave jingle on the one tick (seven completions in the
 * recordings, and Zuk's fall too). The client is told nothing to resume - live sends no track with
 * either jingle - so the session's current track is cleared first, or `sendJingle` puts the arena
 * track back with it and the music restarts under the jingle. On Single or Shuffle the player's own
 * song goes on after the jingle instead: the recordings are all in Area mode.
 */
function silenceAndJingle(player, jingle) {
  if (!playsOwnSong(api, player)) {
    player.getPacketSender().sendSong(SILENCE_SONG, NO_SONG_FADES);
    player.getSession?.().setCurrentMusicTrack?.(-1);
  }
  player.getPacketSender().sendJingle(jingle);
}

function sayWith(player, npcId, expression, ...lines) {
  const { DialogueChainBuilder, EndDialogue, NpcDialogue } = core;
  const chain = new DialogueChainBuilder();
  lines.forEach((line, index) => chain.add(new NpcDialogue(index, npcId, line, SPEAKER_NAMES[npcId], expression)));
  chain.add(new EndDialogue(lines.length));
  player.getDialogueManager().startDialogues(chain);
}

/** Into the pack as far as it fits, a stack near its limit too. Returns whether any of it went on the ground. */
function give(player, itemId, amount) {
  if (amount <= 0) return false;
  const inventory = player.getInventory();
  const fits = inventory.getAddableAmount(new core.Item(itemId, amount));
  if (fits > 0) inventory.adds(itemId, fits);
  const rest = amount - fits;
  if (rest <= 0) return false;
  // Not on the floor for a player who won't be standing there. What doesn't fit waits for the next login of one whose
  // connection is gone, also while a fight still holds them, and for the respawn of one who is dying (OpenWindowItems).
  if (player.keepsOverflow?.() || player.isQueuedToLeave?.() || player.hasLeftWorld?.()) {
    player.keepForNextLogin([new core.Item(itemId, rest)]);
    return false;
  }
  core.ItemOnGroundManager.registerLocation(player, new core.Item(itemId, rest), player.getLocation().clone(), null);
  return true;
}

/** The Elite Karamja Diary doubles the TokKul (Wiki: Karamja Diary). */
function tokkulFor(player, amount) {
  const request = { player, amount };
  api.emitCustomEvent("diary:tokkul", request);
  return request.amount;
}

function createArea() {
  InfernoArea ??= class extends core.PrivateArea {
    /** Whatever opened it (a chat option runs as no plugin): the Hardcore and Ring of Life lists match it. */
    pluginName = "Inferno";

    constructor() {
      super([new core.Boundary(BOUNDS.minX, BOUNDS.maxX, BOUNDS.minY, BOUNDS.maxY, 0)]);
    }

    getName() {
      return "The Inferno";
    }

    isMulti() {
      return true;
    }
  };
  return new InfernoArea();
}

/**
 * Spawns an Inferno NPC into the run. `wave` creatures are the ones the wave waits on;
 * supports, healers and the like are not.
 */
function spawn(session, id, at, { target = null, wave = true } = {}) {
  const npc = api.spawnNpc({ id, x: at.x, y: at.y, z: 0, owner: session.player, wanderRadius: 0 });
  if (!npc) return null;
  npc.__skipDefaultRespawn = true;
  npc.__infernoRun = session;
  npc.__infernoLastStrike = cycle();
  session.area.add(npc);
  if (wave) session.npcs.add(npc);
  if (target) npc.getCombat().attack(target);
  return npc;
}

/** The ticks a run spent put away, from the epoch millisecond it was saved at. */
function offlineTicks(pausedAtMs) {
  const saved = Number(pausedAtMs) || 0;
  return saved > 0 ? Math.floor(Math.max(0, Date.now() - saved) / TICK_MS) : 0;
}

// `savedElapsed` and `pausedAtMs` are a run's clock coming back from a pause (resumeRun); a fresh run
// always starts its own, so whatever an abandoned save left behind cannot stretch it.
// `resumed` keeps the player on the tile they logged in on; only the landing puts them in the middle.
function startRun(player, wave, supportHitpoints, firstWaveTicks, savedElapsed = 0, pausedAtMs = 0, resumed = false) {
  const area = createArea();
  area.enter(player);
  player.setNpcViewDistance?.(ARENA_NPC_VIEW_DISTANCE);
  if (!resumed) player.moveTo(tile(CENTRE));
  const session = {
    player,
    area,
    wave,
    npcs: new Set(),
    fallen: [],
    supports: [],
    nibblerTurn: 0,
    jads: [],
    zuk: null,
    zukDown: false,
    nextWaveAt: cycle() + firstWaveTicks,
    songAt: cycle() + (resumed ? SONG_AFTER_LOGIN_TICKS : SONG_AFTER_START_TICKS),
    exitAt: -1,
    waveStartAt: -1,
    logoutRequested: false,
    // The tick the wave start's hold on the logout button lets go (LOGOUT_HOLD_TICKS), and whether its line was sent.
    logoutHeldUntil: -1,
    logoutHeldTold: false,
    paused: false,
    pausedAt: -1,
    previousPlayerTile: player.getLocation().clone(),
  };
  // The clock counts this process's cycles back to the run's first one; a resumed run puts its saved
  // ticks in front of them, plus the ticks it spent put away, so the length is the whole span from its
  // first wave - with the pause in it, as live's - and no other process's counter leaks in.
  session.startedAt = cycle() - (Math.max(0, Number(savedElapsed) || 0) + offlineTicks(pausedAtMs));
  saveClock(player, session);
  sessions.set(player, session);
  player.getPacketSender().sendVarbit(IN_INFERNO_VARBIT, 1);
  player.setAttribute(ATTR_WAVE, wave);
  // A run resumed after a logout is not watched from its start.
  if (wave === 1) CombatAchievements.start(player);
  if (wave < JAD_WAVE) raiseSupports(session, supportHitpoints);
  else SUPPORTS.forEach((support) => removeSupport(session, support));
  return session;
}

// --- Rocky supports -------------------------------------------------------------------------

function raiseSupports(session, saved) {
  const { GameObject, ObjectManager, NpcIdentifiers: Npcs } = core;
  for (const support of SUPPORTS) {
    const hitpoints = saved?.[support.key];
    if (hitpoints != null && hitpoints <= 0) {
      removeSupport(session, support);
      continue;
    }
    const object = new GameObject(support.objectId, tile(support), 10, 0, session.area);
    ObjectManager.register(object, true);
    const npc = spawn(session, Npcs.COL_00FFFF_ROCKY_SUPPORT_COL, support, { wave: false });
    if (!npc) continue;
    npc.setMaxHitpoints(SUPPORT_HITPOINTS);
    npc.setFlag(NO_REGEN_FLAG);
    npc.setHitpoints(Math.min(hitpoints ?? SUPPORT_HITPOINTS, SUPPORT_HITPOINTS));
    session.supports.push({ ...support, object, npc, stage: -1 });
  }
  session.supports.forEach((support) => drawSupport(session, support));
}

/**
 * The map has the supports standing, so one that is down when a run starts (collapsed before
 * a logout, or every one from the Jad waves on) is removed as a collapse removes it.
 */
function removeSupport(session, support) {
  const { GameObject, ObjectManager } = core;
  ObjectManager.deregister(new GameObject(support.objectId, tile(support), 10, 0, session.area), true);
}

// The loc's multiloc varbit holds the damage the support has taken, 0-255 (5655/5656/5657 are varp
// 1573's first three bytes), and the client draws transforms[damage]: 256 models, a new one every 64.
function drawSupport(session, support) {
  const loc = core.CacheDefinitions.getObject(support.objectId);
  if (!loc?.transforms || loc.transformVarbit === -1) return;
  const damage = Math.max(0, Math.min(SUPPORT_HITPOINTS, SUPPORT_HITPOINTS - Math.floor(Math.max(0, support.npc.getHitpoints()))));
  if (damage === support.stage) return;
  support.stage = damage;
  session.player.getPacketSender().sendVarbit(loc.transformVarbit, damage);
}

function tendSupports(session) {
  for (const support of [...session.supports]) {
    // Supports never attack, so the out-of-combat regeneration would otherwise refill them.
    support.npc.getCombat().getLastAttack().reset();
    if (support.npc.getHitpoints() <= 0) collapse(session, support, true);
    else drawSupport(session, support);
  }
}

// A collapsing support crushes whatever stands next to it: Jal-Nib outright, everything else
// (the player included) for half its remaining hitpoints.
function collapse(session, support, crush) {
  const { Animation, HitDamage, HitMask, NpcIdentifiers: Npcs, ObjectManager } = core;
  session.supports = session.supports.filter((other) => other !== support);
  ObjectManager.deregister(support.object, true);
  // A pillar going down is audible: 100_cauldron_explodes, range 10, at its south-west tile + (1,1).
  session.player.getPacketSender().sendAreaSound(SUPPORT_COLLAPSE_SOUND,
    support.x + SUPPORT_COLLAPSE_SOUND_OFFSET.x, support.y + SUPPORT_COLLAPSE_SOUND_OFFSET.y, 0, 1, 0,
    SUPPORT_COLLAPSE_SOUND_RADIUS);
  // A fallen pillar crushes whatever stands beside it, the scripted collapse at the Jad wave
  // included: live halves the current hitpoints of anything within a tile of the 3x3 footprint
  // (pillars.bin [353] 100 -> 50, [517] 23 -> 11), and a Jal-Nib beside it dies outright. Only a
  // pillar eaten by damage during the run counts against "Nibblers, Begone!".
  if (crush) CombatAchievements.pillarFell(session.player, session.wave);
  for (const victim of [session.player, ...session.npcs]) {
    if (victim.getHitpoints() <= 0 || victim.calculateDistance(support.npc) > SUPPORT_REACH) continue;
    const damage = victim.isNpc() && victim.getId() === Npcs.JAL_NIB
      ? victim.getHitpoints()
      : Math.floor(victim.getHitpoints() / 2);
    if (damage > 0) victim.getCombat().getHitQueue().addPendingDamage([new HitDamage(damage, HitMask.RED)]);
  }
  api.removeNpc(support.npc);
  const rubble = spawn(session, Npcs.COL_00FFFF_ROCKY_SUPPORT_COL_2, support, { wave: false });
  if (!rubble) return;
  rubble.performAnimation(new Animation(SUPPORT_COLLAPSE_ANIM));
  monsters.later(rubble, SUPPORT_COLLAPSE_TICKS, () => api.removeNpc(rubble));
}

function savedSupports(session) {
  const saved = {};
  for (const { key } of SUPPORTS) {
    const support = session.supports.find((standing) => standing.key === key);
    saved[key] = support ? support.npc.getHitpoints() : 0;
  }
  return saved;
}

// Each wave's Jal-Nib go for the next standing support in turn, ignoring the player. With every
// support down they go for the player instead (Wiki: Jal-Nib).
function nibblerTarget(session) {
  if (session.supports.length === 0) return session.player;
  return session.supports[session.nibblerTurn++ % session.supports.length].npc;
}

function tendNibblers(session) {
  let target;
  for (const npc of session.npcs) {
    if (npc.getId() !== core.NpcIdentifiers.JAL_NIB || npc.getHitpoints() <= 0) continue;
    const current = npc.getCombat().getTarget();
    const onPlayer = current?.isPlayer?.() === true;
    // A support is kept until it falls; the player only once there are no supports left.
    const keep = onPlayer ? session.supports.length === 0 : current?.getHitpoints() > 0 && current.isRegistered();
    if (current && keep) continue;
    if (target === undefined) target = nibblerTarget(session);
    if (target) npc.getCombat().attack(target);
    else if (current) npc.getCombat().reset();
  }
}

// --- Waves ----------------------------------------------------------------------------------

function shuffled(list) {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index--) {
    const swap = core.Misc.getRandom(index);
    [copy[index], copy[swap]] = [copy[swap], copy[index]];
  }
  return copy;
}

function spawnWave(session) {
  const { player } = session;
  session.nextWaveAt = -1;
  session.waveStartAt = cycle();
  // The wave-69 message comes with the HUD, twelve ticks into the transition (Zuk.Inferno.js).
  if (session.wave === ZUK_WAVE) {
    zuk.begin(session);
    return;
  }
  player.sendMessage(`<col=${WAVE_MESSAGE_COLOUR}>Wave: ${session.wave}</col>`);
  // A Jal-Zek raises only creatures that died in this wave: the pool empties as the wave opens.
  session.fallen = [];
  const npcIds = ids();
  const { nibblers, monsters: creatures } = waveAt(session.wave);
  if (session.wave === JAD_WAVE) {
    addJad(session, spawn(session, npcIds.jad, SINGLE_JAD, { target: player }), JAD_FIRST_ATTACK_TICKS, JAD_HEALERS_SINGLE);
    return;
  }
  if (session.wave === TRIPLE_JAD_WAVE) {
    TRIPLE_JADS.forEach((at, index) => {
      const jad = spawn(session, npcIds.jad, at, { target: player });
      if (jad) jad.__infernoAttackTicks = TRIPLE_JAD_ATTACK_TICKS;
      addJad(session, jad, JAD_FIRST_ATTACK_TICKS + index * TRIPLE_JAD_STAGGER_TICKS, JAD_HEALERS_EACH);
    });
    return;
  }
  const nibblerTiles = new Map();
  const target = nibblers > 0 ? nibblerTarget(session) : null;
  for (let count = 0; count < nibblers; count++) {
    const at = nibblerTile(nibblerTiles);
    // Hitting a Jal-Nib doesn't turn it on the player.
    spawn(session, npcIds.nibbler, at, { target })?.setFlag("combat:no-retaliate");
  }
  const spawns = shuffled(SPAWNS);
  [...creatures].reverse().forEach((creature, index) => {
    spawn(session, npcIds[creature], spawns[index % spawns.length], { target: player });
  });
}

function nibblerTile(used) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const at = { x: NIBBLER_NEST.x - 1 + core.Misc.getRandom(2), y: NIBBLER_NEST.y - 1 + core.Misc.getRandom(2) };
    const key = `${at.x},${at.y}`;
    if ((used.get(key) ?? 0) >= NIBBLERS_PER_TILE) continue;
    used.set(key, (used.get(key) ?? 0) + 1);
    return at;
  }
  return NIBBLER_NEST;
}

/**
 * Faces `target` as an entity, which is what live sends for every one of the trio's and the
 * mager's ticks (`facing player=(index=...)`, 757 of the mager's 790 facing blocks and 92/65/48 of
 * the three AkRek's): the client turns toward the target as it moves. `interaction:keep` is the
 * engine's flag for holding an NPC's interaction past its two-tile reach, which these stand well
 * outside. A per-tick tile facing is live's `facing coord=`, and only for a fixed spot - a revive's
 * corpse tile.
 */
function faceTarget(npc, target) {
  npc.setFlag?.("interaction:keep", true);
  npc.setMobileInteraction?.(target);
  return npc;
}

/** Turns it to a fixed tile for this tick (live's `facing coord=`), letting go any entity facing. */
function faceSpot(npc, at) {
  npc.setMobileInteraction?.(null);
  npc.faceTile?.(at);
  return npc;
}

/**
 * `session.npcs` is everything that has to die for the wave to end. A creature counts until its body
 * is gone, as on live: the wave is completed on the tick the last one is removed, not on the killing
 * blow. A Jal-Ak's three blobs join it as it breaks apart.
 */
function tendWave(session) {
  const Npcs = core.NpcIdentifiers;
  const revivable = new Set([Npcs.JAL_MEJRAH, Npcs.JAL_AK, Npcs.JAL_IMKOT, Npcs.JAL_XIL, Npcs.JAL_ZEK]);
  const akrek = new Set([Npcs.JAL_AKREK_MEJ, Npcs.JAL_AKREK_XIL, Npcs.JAL_AKREK_KET]);
  for (const npc of [...session.npcs]) {
    if (npc.getHitpoints() > 0) {
      const id = npc.getId();
      // The trio keeps facing the player, walking included: live renews their facing while they
      // close in (its facing blocks ride the walk ticks), where a one-shot spawn facing left them
      // staring at the tile the player stood on when they appeared.
      if (akrek.has(id) && session.player.isRegistered()) faceTarget(npc, session.player);
      // The mager aims at the player the same way once a revive's held facing is over: the
      // combat:keep-facing flag spans the revive's skipped cycle and drops a tick before it
      // attacks again (Monsters.Inferno.js), so the corpse-facing is not re-aimed out from
      // under it, and after the turn-back the facing follows the player like the trio's.
      if (id === Npcs.JAL_ZEK && session.player.isRegistered()
        && npc.hasFlag?.("combat:keep-facing") !== true) faceTarget(npc, session.player);
      const target = npc.getCombat().getTarget();
      const idle = !target || target.getHitpoints() <= 0 || !target.isRegistered();
      // The engine refills an NPC not hit for 20 seconds by a tenth a tick, fighting or not (a Jad
      // left alone while its healers are dealt with). A creature still fighting is in combat.
      if (!idle) npc.getCombat().getLastAttack().reset();
      if (idle && id !== Npcs.JAL_NIB && id !== Npcs.TZKAL_ZUK && !npc.__infernoDigging) npc.getCombat().attack(session.player);
      continue;
    }
    // A dead creature's body plays its death animation before it is removed: the wave waits for it.
    if (npc.isRegistered()) continue;
    session.npcs.delete(npc);
    if (npc.getId() === Npcs.JAL_AK) splitBlob(session, npc);
    if (revivable.has(npc.getId()) && !npc.__infernoRevived && session.wave < ZUK_WAVE) {
      session.fallen.push(npc.getId());
    }
  }
}

/**
 * The Jal-AkRek formation: a fixed Ket -> Xil -> Mej train that hugs the side of the dying blob facing
 * the player. Xil takes the corpse's centre (+1,+1) and Mej its north-east corner (+2,+2); Ket is the
 * direction-sensitive one, and the player's offset from the blob's south-west tile picks its ring tile
 * from the buckets below (56 recorded splits over five runs: feedback/Inferno/blobs/writeup.md).
 * Offsets are from the blob's south-west tile. The buckets are tried in this order, first match wins;
 * K sits before A so that a player due east (dy 0, dx >= 1) takes the south-east train, as the one
 * recorded pure-east split does. F reaches to dx -1 and H to dy -2, past their nearest recorded rows
 * ((-2, 0) and (0, -3)): the offsets between them are unwitnessed, and without the extensions a player
 * one tile west or two south would take the default east staircase; the default is left for the
 * offsets a player cannot stand on (inside the dying blob's footprint).
 */
const AKREK_BUCKETS = [
  ["B", (dx, dy) => dy >= 1 && dx === 0],
  ["C", (dx, dy) => dy >= 7 && dx === -1],
  ["D", (dx, dy) => dy >= 1 && dx <= -1 && Math.abs(dx) <= 4],
  ["E", (dx, dy) => dy >= 1 && dx <= -5],
  ["F", (dx, dy) => dy === 0 && dx <= -1],
  ["G", (dx, dy) => dy === -1 && dx <= 1],
  ["K", (dx, dy) => dy <= 0 && dx >= Math.abs(dy) + 1],
  ["A", (dx, dy) => dy >= 0 && dx >= 1],
  ["H", (dx, dy) => dy <= -2 && dx <= 0],
  ["I", (dx, dy) => dy <= -4 && dx === 1],
  ["J", (dx, dy) => dy <= -2 && dx >= 1],
];
/**
 * Each AkRek's ordered fallback chain per bucket. A tile that is not free at the removal tick (unwalkable
 * or another living NPC's footprint) sends that AkRek one step along its chain; with the whole chain
 * blocked it takes the first tile anyway, which is how Ket and Xil share the centre in the east buckets,
 * but never one inside a support or the wall, where nothing could reach it and the wave would never end:
 * then it stays on the corpse's own tile, which a blob can only have stood on when it is open.
 */
const AKREK_CHAINS = {
  A: { ket: [[1, 1]], xil: [[1, 1]], mej: [[2, 2]] },
  B: { ket: [[0, 1]], xil: [[0, 2]], mej: [[1, 2]] },
  C: { ket: [[-1, 1]], xil: [[0, 2]], mej: [[1, 2]] },
  D: { ket: [[-1, 1], [0, 1]], xil: [[1, 1], [0, 2]], mej: [[2, 2], [1, 3]] },
  E: { ket: [[-1, 0], [-1, 1]], xil: [[0, 1], [0, 2]], mej: [[1, 1], [2, 2]] },
  F: { ket: [[-1, 0]], xil: [[0, 0], [1, 1]], mej: [[1, 1], [2, 2]] },
  G: { ket: [[-1, -1]], xil: [[0, 0], [1, 1]], mej: [[1, 1], [2, 2]] },
  H: { ket: [[0, -1]], xil: [[0, 0]], mej: [[1, 1]] },
  I: { ket: [[0, -1]], xil: [[1, 0]], mej: [[2, 1]] },
  J: { ket: [[1, -1], [1, 0]], xil: [[1, 1]], mej: [[2, 2]] },
  K: { ket: [[1, 0], [1, -1]], xil: [[1, 1]], mej: [[2, 2], [2, 1]] },
};
// The default staircase: Xil on the corpse's centre, Mej on its north-east corner.
const AKREK_BUCKET_DEFAULT = "A";

/**
 * Where the three land, `blocked(x, y)` being the arena as it stands: unwalkable (a standing pillar) or
 * another living NPC's footprint; `walled(x, y)` the first of those alone. The player's own tile counts as taken. The dying blob's tiles do not:
 * four of the recorded splits put the Xil on the blob's own south-west tile.
 */
function akrekSpawn(southWest, player, blocked, walled) {
  const dx = player.getX() - southWest.x;
  const dy = player.getY() - southWest.y;
  const bucket = AKREK_BUCKETS.find(([, when]) => when(dx, dy))?.[0] ?? AKREK_BUCKET_DEFAULT;
  const chains = AKREK_CHAINS[bucket];
  const first = (chain, taken) => chain.find(([ox, oy]) => !taken(southWest.x + ox, southWest.y + oy));
  const place = (chain) => first(chain, blocked) ?? first(chain, walled) ?? [0, 0];
  return { ket: place(chains.ket), xil: place(chains.xil), mej: place(chains.mej) };
}

/** Whether this tile of the arena is unwalkable: a standing support, or the wall. */
const walledTile = (session, x, y) => core.RegionManager?.blocked?.(tile({ x, y }), session.area) === true;

/** Whether an AkRek cannot stand on this tile: unwalkable, the player, or another living NPC's body. */
function akrekTileBlocked(session, blob, x, y) {
  if (walledTile(session, x, y)) return true;
  const player = session.player.getLocation();
  if (player.getX() === x && player.getY() === y) return true;
  for (const npc of session.area.getNpcs?.() ?? []) {
    if (npc === blob || !npc.isRegistered?.() || npc.getHitpoints?.() <= 0) continue;
    const at = npc.getLocation();
    const size = npc.getSize?.() ?? 1;
    if (x >= at.getX() && x < at.getX() + size && y >= at.getY() && y < at.getY() + size) return true;
  }
  return false;
}

// The blob breaks into a magic, a ranged and a melee blob around where it stood. All three face the
// player and attack 3 ticks later, as on live.
function splitBlob(session, blob) {
  const Npcs = core.NpcIdentifiers;
  const at = blob.getLocation();
  const southWest = { x: at.getX(), y: at.getY() };
  const player = session.player.getLocation();
  const spawns = akrekSpawn(southWest, player, (x, y) => akrekTileBlocked(session, blob, x, y), (x, y) => walledTile(session, x, y));
  const tiles = [
    { id: Npcs.JAL_AKREK_MEJ, x: southWest.x + spawns.mej[0], y: southWest.y + spawns.mej[1] },
    { id: Npcs.JAL_AKREK_XIL, x: southWest.x + spawns.xil[0], y: southWest.y + spawns.xil[1] },
    { id: Npcs.JAL_AKREK_KET, x: southWest.x + spawns.ket[0], y: southWest.y + spawns.ket[1] },
  ];
  for (const { id, x, y } of tiles) {
    const npc = spawn(session, id, { x, y }, { target: session.player });
    if (!npc) continue;
    faceTarget(npc, session.player);
    npc.getCombat().setAttackDelay(AKREK_FIRST_ATTACK_TICKS);
  }
}

/** Called by Jal-Zek as an attack starts: raises one fallen creature at half health on the tile it faces. */
function tryRevive(mager) {
  const session = mager.__infernoRun;
  if (!session || session.fallen.length === 0 || session.wave >= ZUK_WAVE) return false;
  if (core.Misc.getRandom(MAGER_REVIVE_CHANCE - 1) !== 0) return false;
  const id = session.fallen.splice(core.Misc.getRandom(session.fallen.length - 1), 1)[0];
  const at = revivalTile(session);
  // The message, the mager's animation and facing, the sound and the add are one tick on live, and the
  // mager then faces the revival tile through its skipped cycle, turning back to the player as it
  // resumes (Monsters.Inferno.js releases the hold on the next attack). Live files the line under the
  // chatbox's filter (inferno1 [3423], rsprox type=spam).
  session.player.getPacketSender().sendTypedMessage(core.ChatType.SPAM, MAGER_REVIVE_MESSAGE);
  mager.performAnimation(new core.Animation(MAGER_REVIVE_ANIM));
  faceSpot(mager, tile(at));
  mager.setFlag?.("combat:keep-facing", true);
  session.player.getPacketSender().sendAreaSound(MAGER_REVIVE_SOUND, at.x, at.y, 0, 1, 0, MAGER_REVIVE_SOUND_RADIUS);
  const revived = spawn(session, id, at, { target: session.player });
  if (!revived) return true;
  revived.__infernoRevived = true;
  revived.setHitpoints(Math.floor(revived.getDefinition().getHitpoints() / 2));
  // Live puts the heal on the ground at the tile the creature rises on (map_anim 444, height 150,
  // its own coord - 33/33 revives), not on the creature, which then walks off with it.
  session.player.getPacketSender().sendGlobalGraphic(
    core.Graphic.atHeight(HEAL_GRAPHIC, REVIVE_GRAPHIC_HEIGHT), tile(at));
  // A revived meleer's burrow clock starts over with it, its combat-reset guard included.
  if (revived.getId() === core.NpcIdentifiers.JAL_IMKOT) {
    const now = cycle();
    revived.__infernoAppearedAt = now;
    revived.__infernoDigAt = now + MELEER_DIG_AFTER_TICKS;
  }
  return true;
}

/** A tile in the band the revivals of the recordings landed in, clear of the pillars. */
function revivalTile(session) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const at = {
      x: core.Misc.randomInclusive(REVIVAL_BAND.minX, REVIVAL_BAND.maxX),
      y: core.Misc.randomInclusive(REVIVAL_BAND.minY, REVIVAL_BAND.maxY),
    };
    if (core.RegionManager?.blocked?.(tile(at), session.area)) continue;
    return at;
  }
  return { x: REVIVAL_BAND.minX, y: REVIVAL_BAND.minY };
}

// Jal-ImKot burrow on the Wiki's timer: 50 ticks after they appear - the wave's opening, or their own
// revival by a Jal-Zek (the four revived diggers of the recordings all dug 50 ticks after it) - then
// every 40-60, the clock re-armed by every attack they make on the player, which cannot reset it
// inside their first 30 ticks.
function tendMeleers(session) {
  const { Animation, NpcIdentifiers: Npcs } = core;
  const now = cycle();
  for (const npc of session.npcs) {
    if (npc.getId() !== Npcs.JAL_IMKOT || npc.getHitpoints() <= 0 || npc.__infernoDigging) continue;
    const appearedAt = npc.__infernoAppearedAt ?? session.waveStartAt;
    // Every swing re-arms the dig clock, so a digger trading blows never goes down. That is the
    // reading the recordings allow of the Wiki's reset ("whenever the Jal-ImKot enters combat"):
    // none of the 24 digs caught its digger swinging - every one went down 20+ ticks past its
    // last attack, chasing - and the one swing between two recorded digs pushed the next one
    // out past it. The attack stamps `__infernoLastStrike` itself (Monsters.Inferno.js), the
    // rise stamps it again; inside the meleer's first 30 ticks the stamp does not count (the
    // Wiki's guard), which is what leaves the wave's opening dig on its +50.
    const struckAt = npc.__infernoLastStrike;
    if (struckAt != null && struckAt > (npc.__infernoDigArmedAt ?? -1)
      && struckAt - appearedAt >= MELEER_DIG_RESET_GUARD_TICKS) {
      npc.__infernoDigArmedAt = struckAt;
      npc.__infernoDigAt = struckAt + redigTicks();
    }
    npc.__infernoDigAt ??= appearedAt + MELEER_DIG_AFTER_TICKS;
    if (now < npc.__infernoDigAt) continue;
    npc.__infernoDigAt = now + redigTicks();
    npc.__infernoDigging = true;
    CombatAchievements.dug(session.player);
    npc.setUntargetable(true);
    npc.setScriptedMovement(true);
    npc.getMovementQueue().reset();
    npc.performAnimation(new Animation(MELEER_DIG_ANIM));
    areaSound(session, MELEER_DIG_SOUND, npc.getLocation(), SOUND_RADIUS);
    // The rise tile is decided as the meleer goes under, from the player's tile at the end of the
    // previous tick (live, all 35 digs) - not from where the player has moved by the time it
    // comes up three ticks later.
    const riseFrom = session.previousPlayerTile ?? npc.getLocation();
    monsters.later(npc, MELEER_DIG_TICKS, () => {
      const at = burrowExit(session, npc, riseFrom);
      if (!at) {
        riseMeleer(session, npc);
        return;
      }
      // A telejump, as OSRS moves a burrowing NPC: the client snaps it onto the new tile in place
      // rather than gliding or dropping it for a tick, so the rise animation and its sound go out
      // with the move itself - the tick live brings it up, three after the dig (inferno1 [2526],
      // [5497], [5664], [7692]).
      npc.telejump(at);
      riseMeleer(session, npc);
    });
  }
}

const redigTicks = () => core.Misc.randomInclusive(MELEER_REDIG_TICKS.min, MELEER_REDIG_TICKS.max);

function riseMeleer(session, npc) {
  const { Animation } = core;
  npc.performAnimation(new Animation(MELEER_RISE_ANIM));
  areaSound(session, MELEER_RISE_SOUND, npc.getLocation(), SOUND_RADIUS);
  npc.setUntargetable(false);
  // Live holds the rise tile for the rise animation before it moves again: risen over the
  // player, its first step is a walk packet 3-5 ticks after the rise (inferno1 [2526->2530],
  // [5497->5500], [5664->5668], [7692->7695]), never on the rise tick. Scripted movement stops
  // the step-off (Combat.processNpcUnderTarget) for those ticks; released, it takes the random
  // cardinal step any NPC over its target takes, so it can stay over the player a while
  // (inferno1 [7854]: E, W, E, E, then S clears it).
  npc.setScriptedMovement(true);
  monsters.later(npc, MELEER_RISE_HOLD_TICKS, () => npc.setScriptedMovement(false));
  npc.__infernoDigging = false;
  npc.__infernoLastStrike = cycle();
  // Nine ticks after the *start* of the rise: the Wiki's six count from the end of the three-tick
  // animation (live: rise+9 on 16 of 24 rises).
  npc.getCombat().setAttackDelay(MELEER_ATTACK_AFTER_RISE_TICKS);
  npc.getCombat().attack(session.player);
}

/**
 * Where a burrowing Jal-ImKot comes up (live, 35 digs, no mismatch): its north-east tile on the player
 * if that footprint fits, else its south-west tile on the player, else north-west or south-east. The
 * player's tile is the one read as it went under - the end of the tick before the dig, as live reads it.
 */
function burrowExit(session, npc, player = session.previousPlayerTile ?? session.player.getLocation()) {
  const { RegionManager } = core;
  const size = npc.getSize();
  const px = player.getX();
  const py = player.getY();
  const last = size - 1;
  const corners = [
    { x: px - last, y: py - last },
    { x: px, y: py },
    { x: px, y: py - last },
    { x: px - last, y: py },
  ];
  return corners.map(tile).find((corner) => {
    for (let dx = 0; dx < size; dx++) {
      for (let dy = 0; dy < size; dy++) {
        if (RegionManager.blocked(corner.transform(dx, dy), session.area)) return false;
      }
    }
    return true;
  }) ?? null;
}

/** An area sound at a tile of the arena, positioned there (radius in tiles: what live sends). */
function areaSound(session, soundId, at, radius = SOUND_RADIUS, delay = 0) {
  session.player.getPacketSender().sendAreaSound(soundId, at.getX(), at.getY(), at.getZ(), 1, delay, radius);
}

// --- JalTok-Jad -------------------------------------------------------------------------------

function addJad(session, jad, firstAttackTicks, healerCount, healerSpots = null) {
  if (!jad) return null;
  jad.getCombat().setAttackDelay(firstAttackTicks);
  const entry = { jad, healerCount, healerSpots, healers: [], called: false };
  session.jads.push(entry);
  return entry;
}

// Yt-HurKot come once, when a Jad first drops to half health, and heal it until drawn off. Unlike
// the Fight Caves, Inferno healers do not respawn when Jad heals to full (Wiki: Yt-HurKot), and a
// healer drawn onto the player never heals its Jad again - not even standing at melee distance of
// it, which is what makes running through Jad to trap them work. A five-healer Jad fight ends every
// healer's healing for good on the tick the player's hit lands (healers healing on 146-174, 148 and
// 148-168, then hit for 56, 40 and 17; the other two, one hit at 155 and one only aggroed, never
// heal), and rsprox (rev 227, 24 drawn-off healers) has 129 attacks, none with a heal.
function tendJads(session) {
  const { Animation, Graphic, NpcIdentifiers: Npcs, PathFinder } = core;
  const now = cycle();
  for (const entry of [...session.jads]) {
    const { jad } = entry;
    entry.healers = entry.healers.filter((healer) => healer.getHitpoints() > 0 && healer.isRegistered());
    // Live takes the healers with the Jad's *body*, not with the killing blow: its death
    // animation plays, and six ticks later the Jad's `del` and every one of its healers' `del` go
    // out on the same tick (inferno2 [411]/[417] 5 healers, [573]/[579] 3, [752]/[758] 3,
    // [994]/[1000] 3, [1641]/[1647] 3 more) - never one before the animation, which is what tsps
    // sent. So the entry lives until the engine removes the body, and the healers are pulled with
    // it.
    if (!jad.isRegistered()) {
      entry.healers.forEach((healer) => api.removeNpc(healer));
      session.jads = session.jads.filter((other) => other !== entry);
      continue;
    }
    // A dying Jad is still in the arena for those ticks: nothing is healed into it (a heal would
    // hold its hitpoints above zero and undo the death) and no healer is called for it.
    if (jad.getHitpoints() <= 0) continue;
    const max = jad.getDefinition().getHitpoints();
    if (!entry.called && jad.getHitpoints() <= max / 2) {
      entry.called = true;
      const healerId = jad.getId() === Npcs.JALTOK_JAD_2 ? Npcs.YT_HURKOT_3 : Npcs.YT_HURKOT_2;
      for (let index = entry.healers.length; index < entry.healerCount; index++) {
        const at = entry.healerSpots?.[index] ?? healerSpot(jad, index);
        const healer = spawn(session, healerId, at, { wave: false });
        if (healer) entry.healers.push(healer);
      }
    }
    for (const healer of entry.healers) {
      const fighting = healer.getCombat().getTarget() != null;
      // Live: once a healer is drawn onto the player it never heals its Jad again, even perched at
      // melee distance of it - what makes "run through Jad to trap the healers behind" work.
      if (fighting) healer.__infernoDrawnOff = true;
      if (!fighting) {
        // Live keeps a healer's face-entity on its Jad from the spawn on and never clears it: 166
        // facing blocks across its 14 healers, not one a reset (inferno2's healer 51681 turns to
        // the player at [328] and stays). tsps7 sent the interaction bare on each heal tick, so the
        // engine's two-tile rule dropped it a tick later and the head flicked back and forth - 21
        // resets in 90 blocks. The flag holds the turn at any range, as the engine's own note says
        // a scripted NPC's should be held.
        faceTarget(healer, jad);
        // Walking and healing are separate: a healer still closing in heals on the tick it is
        // close enough, then keeps walking until it stands beside the Jad.
        const stand = healerStand(jad, healer);
        if (stand.x !== healer.getLocation().getX() || stand.y !== healer.getLocation().getY()) {
          PathFinder.calculateWalkRoute(healer, stand.x, stand.y);
        }
      }
      const distance = healer.calculateDistance(jad);
      if (distance <= HEALER_REACH && !healer.__infernoDrawnOff) {
        // Every 4 ticks each, the healers staggered a tick or more apart.
        healer.__infernoNextHeal ??= now + core.Misc.getRandom(JAD_HEAL_TICKS - 1);
        if (now >= healer.__infernoNextHeal && jad.getHitpoints() < max) {
          healer.__infernoNextHeal = now + JAD_HEAL_TICKS;
          // Its facing is already the Jad's, held by the flag above.
          healer.performAnimation(new Animation(HEALER_HEAL_ANIM));
          jad.performGraphic(Graphic.atHeight(HEAL_GRAPHIC, HEAL_GRAPHIC_HEIGHT));
          jad.heal(core.Misc.randomInclusive(JAD_MIN_HEAL, JAD_MAX_HEAL));
        }
      }
    }
  }
}

// Where a healer belongs: the tile just outside the Jad's model, on the side it is already on.
// The Fight Caves code this was copied from routes them at the Jad's own south-west tile, so the
// last step of the route lands inside the 5x5 body - tsps6's healer 892 stood on (2265,5347), its
// Jad's own tile, at [1171] and [1172]. Live never has a healer inside the footprint: 0 of the 566
// healer tiles recorded across the five Jad kills in inferno2 are, and 16 of the 17 healers never
// came closer than one tile.
function healerStand(jad, healer) {
  const size = jad.getSize();
  const at = jad.getLocation();
  const minX = at.getX() - 1;
  const minY = at.getY() - 1;
  const maxX = at.getX() + size;
  const maxY = at.getY() + size;
  const here = healer.getLocation();
  let x = Math.max(minX, Math.min(maxX, here.getX()));
  let y = Math.max(minY, Math.min(maxY, here.getY()));
  // The Jad walked onto the healer (it shifts a tile now and then): step out on the nearest side.
  if (x > minX && x < maxX && y > minY && y < maxY) {
    if (Math.min(x - minX, maxX - x) <= Math.min(y - minY, maxY - y)) {
      x = x - minX <= maxX - x ? minX : maxX;
    } else {
      y = y - minY <= maxY - y ? minY : maxY;
    }
  }
  return { x, y };
}

function healerSpot(jad, index) {
  const size = jad.getSize();
  const at = jad.getLocation();
  const ring = [[-3, -3], [size + 2, -3], [-3, size + 2], [size + 2, size + 2], [2, size + 3]];
  const [dx, dy] = ring[index % ring.length];
  return { x: at.getX() + dx, y: at.getY() + dy };
}

// --- Run lifecycle ------------------------------------------------------------------------------

function processRun({ player }) {
  const session = sessionOf(player);
  if (!session) return;
  // Out of the arena first: the area step runs before this and destroys the arena when its only
  // player was moved out, so checking isDestroyed first would keep the task and saved wave alive.
  if (!inArena(player)) {
    movedOut(player, session);
    return;
  }
  if (session.area.isDestroyed()) {
    sessions.delete(player);
    player.getPacketSender().sendVarbit(IN_INFERNO_VARBIT, 0);
    return;
  }
  const now = cycle();
  if (session.exitAt !== -1) {
    if (now >= session.exitAt) finishRun(player, FINAL_WAVE, true);
    return;
  }
  // Paused for a requested logout: the next wave waits until the player logs out.
  if (session.paused) {
    if (now === session.pausedAt + 1) player.sendMessage(PAUSED_MESSAGE);
    return;
  }
  tendSupports(session);
  tendWave(session);
  tendNibblers(session);
  tendMeleers(session);
  tendJads(session);
  CombatAchievements.tick(player, session.wave);
  // The inferno track, restarted: two ticks after the next wave's message (eight after the
  // completion), and replayed every ~501 ticks so it never just stops mid-wave.
  if (session.songAt !== -1 && now >= session.songAt) {
    if (!playsOwnSong(api, player)) player.getPacketSender().sendSong(WAVE_SONG, NO_SONG_FADES);
    session.songAt = now + SONG_LOOP_TICKS;
  }
  if (session.zuk) {
    if (zuk.tend(session)) {
      // Live (inferno2 [2090]): Zuk's death is the wave's end without the "Wave completed!" line -
      // the health overlay closes, the song goes to silence and the wave jingle plays. The exit
      // five ticks later ([2095]) carries the jingle once more (finishRun).
      zuk.closeHud(player, session.zuk);
      silenceAndJingle(player, WAVE_JINGLE);
      session.songAt = -1;
      session.exitAt = now + EXIT_DELAY_TICKS;
      // Asked as he falls: his death can finish the Slayer task before the run pays out.
      session.petChance = petChance(player);
      // Live (inferno2 [2090]) pays the kill out on the killing hit, not with the exit five
      // ticks later: the run's duration line, then the kill count.
      CombatAchievements.zukKilled(player, Number(player.getAttribute(ATTR_COMPLETIONS) ?? 0) + 1, now - session.startedAt);
      // His Slayer credit comes with them (rsprox 199: the kill count, then the 100k line and the
      // experience, on one tick), not at his death event, which then gives none.
      creditZuk(player, session);
    }
    return;
  }
  if (session.nextWaveAt === -1 && session.npcs.size === 0) {
    // Live: the wave is completed on the tick the last creature is removed, with its message, the
    // song to silence and the jingle.
    player.sendMessage(WAVE_COMPLETE_MESSAGE);
    silenceAndJingle(player, WAVE_JINGLE);
    session.wave = session.nextWave ?? session.wave + 1;
    session.nextWave = null;
    player.setAttribute(ATTR_WAVE, session.wave);
    saveClock(player, session);
    // The supports come down before the Jads, however the run got there.
    if (session.wave >= JAD_WAVE) [...session.supports].forEach((support) => collapse(session, support, false));
    player.setAttribute(ATTR_SUPPORTS, savedSupports(session));
    // A logout asked for during the wave parks the run here, at the wave it would have played next.
    if (session.logoutRequested) {
      session.paused = true;
      session.pausedAt = now;
      player.getPacketSender().sendVarbit(LOGOUT_VARBIT, 2);
      session.songAt = -1;
      return;
    }
    session.logoutHeldUntil = now + LOGOUT_HOLD_TICKS;
    session.logoutHeldTold = false;
    session.nextWaveAt = now + (session.wave === ZUK_WAVE ? ZUK_WAVE_DELAY_TICKS : WAVE_DELAY_TICKS);
    // The inferno track restarts eight ticks after the completion: two after the next wave's
    // message. The Zuk transition silences it again two ticks later and brings it back as he
    // appears (Zuk.Inferno.js), exactly as live plays it.
    session.songAt = now + SONG_AFTER_COMPLETION_TICKS;
  }
  if (session.nextWaveAt !== -1 && now >= session.nextWaveAt) spawnWave(session);
  // Where the player stood at the end of this tick: Jal-ImKot pick their rise tile from the tick before.
  session.previousPlayerTile = player.getLocation().clone();
}

function monsterHitpoints(wave) {
  const { NpcDefinition, NpcIdentifiers: Npcs } = core;
  const npcIds = ids();
  const hitpoints = (id) => NpcDefinition.forId(id).getHitpoints();
  return waveAt(wave).monsters.reduce((total, creature) => {
    if (creature === "zuk") return total;
    let sum = total + hitpoints(npcIds[creature]);
    if (creature === "blob") sum += [Npcs.JAL_AKREK_MEJ, Npcs.JAL_AKREK_XIL, Npcs.JAL_AKREK_KET].reduce((blobs, id) => blobs + hitpoints(id), 0);
    return sum;
  }, 0);
}

function failedRunTokkul(wavesCleared) {
  let total = 0;
  for (let wave = 1; wave <= wavesCleared; wave++) total += monsterHitpoints(wave);
  return Math.floor(total * FAILED_RUN_TOKKUL_SHARE);
}

function petChance(player) {
  const request = { player, npcId: core.NpcIdentifiers.TZKAL_ZUK, location: tile(CENTRE), onTask: false };
  api.emitCustomEvent("slayer:on-task", request);
  return request.onTask === true ? PET_CHANCE_ON_TASK : PET_CHANCE;
}

/**
 * The Inferno's hit reactions, played by the run rather than the combat engine so they can carry the
 * client delay live sends: `npc-combat-defs.json` has no block animation for these two, and both animate
 * two to three ticks after the hit, with the hitsplat.
 * - Jal-Zek: jalakxil_ready (7609), 52 cycles. Its resurrect (7611) is the summoning, so a plain hit no
 *   longer looks like one.
 * - TzKal-Zuk: zuk_defend (7565), 5 cycles a tile from the player to Zuk plus 36 (76 at 8 tiles, 91 at
 *   11): the recorded weapon's flight, the same lag whichever blow lands.
 */
const JAL_ZEK_HIT_ANIM = 7609;
const JAL_ZEK_HIT_DELAY = 52;
const ZUK_HIT_ANIM = 7565;
const ZUK_HIT_DELAY_PER_TILE = 5;
const ZUK_HIT_DELAY_BASE = 36;

function hitReaction({ attacker, target }) {
  if (!attacker?.isPlayer?.() || !target?.isNpc?.()) return;
  const Npcs = core.NpcIdentifiers;
  const id = target.getId();
  if (id === Npcs.JAL_ZEK || id === Npcs.JAL_ZEK_2) {
    target.performAnimation(new core.Animation(JAL_ZEK_HIT_ANIM, JAL_ZEK_HIT_DELAY));
  } else if (id === Npcs.TZKAL_ZUK) {
    const tiles = attacker.getLocation().getDistance(target.getLocation());
    target.performAnimation(new core.Animation(ZUK_HIT_ANIM, ZUK_HIT_DELAY_BASE + ZUK_HIT_DELAY_PER_TILE * tiles));
  }
}

/** The TzKal-Zuk Slayer task: on it, the helmet's boost covers every creature of the Inferno (Wiki). */
const TZKAL_ZUK_TASK_ID = 105;
/** Wiki (TzKal-Zuk): 101,890 Slayer experience on task, not his 1,200 hitpoints (rsprox 199: one drop of it). */
const ZUK_SLAYER_XP = 101890;
/** Recorded (rsprox 199, rev 227), after the kill count line, with the Slayer experience. */
const ZUK_SLAYER_XP_MESSAGE = "You are granted an extra reward of 100k Slayer XP for slaying TzKal-Zuk.";

/**
 * A TzKal-Zuk Slayer task's credit for his kill, once: as he falls (processRun), or with the pay-out for a player
 * who died before that tick (finishRun), as the Fight Cave credits Jad.
 */
function creditZuk(player, session) {
  if (!session?.zuk?.zuk || session.zukCredited) return;
  session.zukCredited = true;
  api.emitCustomEvent("slayer:credit-kill", { player, npc: session.zuk.zuk });
}

/** "slayer:task-kill": Zuk's Slayer experience is his own, told as recorded. */
function zukSlayerXp(kill) {
  if (kill?.npcId !== core.NpcIdentifiers.TZKAL_ZUK) return;
  kill.xp = ZUK_SLAYER_XP;
  kill.player?.sendMessage?.(ZUK_SLAYER_XP_MESSAGE);
}

/**
 * `slayer:on-task-match` (Tasks.Slayer.js): the arena's creatures count as the TzKal-Zuk task's for the
 * on-task bonuses that ask `slayer:on-task`, which is what the Wiki promises ("a TzKal-Zuk task will
 * affect all monsters inside the Inferno"). Only inside a run: TzHaar-Ket-Rak's challenges play in
 * this same arena - the six-Jad challenge among them - so the bounds alone are no proof of the
 * Inferno. It is no counted kill: the task's count is still Zuk's.
 */
function onTaskMatch(request) {
  if (!request || request.task?.taskId !== TZKAL_ZUK_TASK_ID || !request.player) return;
  const session = sessionOf(request.player);
  if (!session) return;
  if (request.npc) {
    if (request.npc.__infernoRun === session) request.onTask = true;
    return;
  }
  request.onTask = true;
}

// Ends the run outside, by TzHaar-Ket-Keh.
function finishRun(player, wavesCleared, won, landed = null) {
  const { ItemIdentifiers: Items } = core;
  const session = sessionOf(player);
  sessions.delete(player);
  // A pending logout request goes with the run.
  if (session?.logoutRequested) player.getPacketSender().sendVarbit(LOGOUT_VARBIT, 0);
  player.getPacketSender().sendVarbit(IN_INFERNO_VARBIT, 0);
  player.setAttribute(ATTR_WAVE, null);
  player.setAttribute(ATTR_SUPPORTS, null);
  player.setAttribute(ATTR_ELAPSED_TICKS, null);
  player.setAttribute(ATTR_PAUSED_AT_MS, null);
  player.setNpcViewDistance?.(null);
  if (session?.zuk) zuk.closeHud(player, session.zuk);
  // A moved-out run's area is already destroyed by the area step; leaving it would clear the
  // area the player has just entered.
  if (session && !session.area.isDestroyed()) {
    session.area.leave(player, false);
    if (player.getArea() === session.area) player.setArea(null);
    session.area.destroy();
  }
  player.getCombat().reset();
  player.getMovementQueue().setBlockMovement(false);
  if (!landed) player.moveTo(exitTile());
  const keh = TZHAAR_KET_KEH;
  if (won) {
    // Out before his death block: the pet's chance is read, and the kill told and credited, here, in the block's order.
    if (session && session.petChance == null) session.petChance = petChance(player);
    if (session && session.exitAt === -1) {
      CombatAchievements.zukKilled(player, Number(player.getAttribute(ATTR_COMPLETIONS) ?? 0) + 1, cycle() - session.startedAt);
    }
    creditZuk(player, session);
    // Live (inferno2 [2095]): the teleport out goes with the song to silence and the wave jingle.
    silenceAndJingle(player, WAVE_JINGLE);
    player.setAttribute(ATTR_COMPLETIONS, Number(player.getAttribute(ATTR_COMPLETIONS) ?? 0) + 1);
    CombatAchievements.finish(player, true, Number(player.getAttribute(ATTR_COMPLETIONS)), true);
    let dropped = give(player, Items.INFERNAL_CAPE, 1);
    api.emitCustomEvent("collection-log:obtain", { player, itemId: Items.INFERNAL_CAPE, amount: 1 });
    const completionTokkul = tokkulFor(player, COMPLETION_TOKKUL);
    dropped = give(player, Items.TOKKUL, completionTokkul) || dropped;
    if (core.Misc.getRandom((session?.petChance ?? petChance(player)) - 1) === 0) {
      // Pets awards it as a follower (or backpack item on a duplicate) and removes it
      // from the array; without the Pets plugin it still lands as an item.
      const drops = [{ itemId: Items.JAL_NIB_REK, amount: 1 }];
      api.emitCustomEvent("npc-drops:roll", { player, drops });
      if (drops.length > 0) dropped = give(player, Items.JAL_NIB_REK, 1) || dropped;
    }
    if (dropped) player.sendMessage(FULL_PACK_MESSAGE);
    // Live's three boxes, each on its own continue click (inferno2 [2095], [2104], [2106]): his
    // proud head, his calm one, then the item box holding the cape and the TokKul.
    const chain = new core.DialogueChainBuilder();
    chain.add(new core.NpcDialogue(0, keh, KEH_DEFEATED_LINE, SPEAKER_NAMES[keh], KEH_DEFEATED_SEQ));
    chain.add(new core.NpcDialogue(1, keh, KEH_CAPE_LINE, SPEAKER_NAMES[keh], KEH_CAPE_SEQ));
    chain.add(new core.DoubleItemStatementDialogue(2, Items.TOKKUL, Items.INFERNAL_CAPE,
      `TzHaar-Ket-Keh hands you an Infernal cape and<br>${completionTokkul} TokKul.`));
    chain.add(new core.EndDialogue(3));
    player.getDialogueManager().startDialogues(chain);
    return;
  }
  // A run lost - a death, or leaving it - ends a TzKal-Zuk task without using points (Wiki: TzKal-Zuk;
  // his recorded tip: "death will cancel your task"). A win keeps a task of 2 or 3 going.
  api.emitCustomEvent("slayer:leave-task-area", { player, npcId: core.NpcIdentifiers.TZKAL_ZUK, message: "the Inferno" });
  CombatAchievements.finish(player, false);
  // Moved out: the run ends where they landed, with no exit TokKul or dialogue.
  if (landed) return;
  const tokkul = tokkulFor(player, failedRunTokkul(wavesCleared));
  if (give(player, Items.TOKKUL, tokkul)) player.sendMessage(FULL_PACK_MESSAGE);
  if (tokkul > 0) {
    say(player, keh, TOKKUL_LINE);
  } else {
    sayWith(player, keh, DISAPPOINTED_SEQ, "Not a very good attempt JalYt. Better luck next time.");
  }
}

// TzHaar-Ket-Keh by the Inferno. The generated NpcIdentifiers has no entry for this id; it is
// the spawn at 2494, 5113 in data/definitions/npc-spawns.json.
const TZHAAR_KET_KEH = 7690;

/** A free tile within EXIT_SPREAD of the exit spot, never TzHaar-Ket-Keh's own. */
function exitTile() {
  const tiles = [];
  for (let dx = -EXIT_SPREAD; dx <= EXIT_SPREAD; dx++) {
    for (let dy = -EXIT_SPREAD; dy <= EXIT_SPREAD; dy++) {
      const x = EXIT.x + dx;
      const y = EXIT.y + dy;
      if (x === TZHAAR_KET_KEH_TILE.x && y === TZHAAR_KET_KEH_TILE.y) continue;
      const at = tile({ x, y });
      if (core.RegionManager?.blocked?.(at, null)) continue;
      tiles.push(at);
    }
  }
  return tiles.length ? tiles[core.Misc.getRandom(tiles.length - 1)] : tile(EXIT);
}

/** The landing from the chasm (Entry.Inferno.js stages the fall): the run starts here. */
function enter(player) {
  const wave = Number(player.getAttribute(ATTR_START_WAVE) ?? 1);
  player.setAttribute(ATTR_START_WAVE, null);
  startRun(player, wave, null, FIRST_WAVE_AFTER_LANDING_TICKS);
  player.performAnimation(new core.Animation(LANDING_ANIM));
}

/** Moved out of the arena by something other than the ways out: the run ends where they landed
 * (a win already earned is paid there), as the Fight Caves' postLeave ends a run left that way. */
function movedOut(player, session) {
  const landed = player.getLocation().clone();
  if (runWon(session)) finishRun(player, FINAL_WAVE, true, landed);
  else finishRun(player, session.wave - 1, false, landed);
}

function leave(player) {
  const session = sessionOf(player);
  // TzKal-Zuk is down and the way out comes first: the run is won all the same, as it is for a death or a logout then.
  if (session && runWon(session)) finishRun(player, FINAL_WAVE, true);
  else finishRun(player, session ? session.wave - 1 : 0, false);
}

/**
 * A death in here prints "You have been defeated!" instead of "Oh dear, you are dead!", with the
 * usual jingle (rsprox_transcripts/227/00193.txt, 227/00210.txt, 227/02111.txt).
 */
function defeatedLine(event) {
  if (sessionOf(event.player)) event.message = DEFEATED_MESSAGE;
}

/**
 * TzKal-Zuk is down, so the run is won: from the tick his killing hit lands, not only from the tick after it, when the
 * death block is shown. His own body is read too, for a player who dies or loses their connection on that same tick.
 */
function runWon(session) {
  return session.exitAt !== -1 || session.zukDown === true || (session.zuk?.zuk?.getHitpoints() ?? 1) <= 0;
}

function runDeath(event) {
  const session = sessionOf(event.player);
  if (!session) return;
  event.handled = true;
  // Falling after TzKal-Zuk is already down still counts as the win.
  if (runWon(session)) finishRun(event.player, FINAL_WAVE, true);
  else finishRun(event.player, session.wave - 1, false);
}

function keepItemsInRun(event) {
  if (sessions.has(event.player)) event.shouldDrop = false;
}

function noTeleportOut(event) {
  if (!sessions.has(event.player)) return;
  event.player.sendMessage("You can't teleport out of the Inferno.");
  event.allow = false;
}

// Supports, their rubble and the Ancestral Glyph never fight and cannot be struck by the player.
// TzKal-Zuk and the Jal-MejJak act from the run's tick, never through the combat engine.
let passiveIds = null;
let untouchableIds = null;

function guardPassives(event) {
  const { attacker, target } = event;
  const Npcs = core.NpcIdentifiers;
  untouchableIds ??= new Set([Npcs.COL_00FFFF_ROCKY_SUPPORT_COL, Npcs.COL_00FFFF_ROCKY_SUPPORT_COL_2, Npcs.COL_00FFFF_ANCESTRAL_GLYPH_COL]);
  passiveIds ??= new Set([...untouchableIds, Npcs.TZKAL_ZUK, Npcs.JAL_MEJJAK]);
  const inRun = (mob) => mob?.isNpc?.() && mob.__infernoRun != null;
  if (inRun(attacker) && passiveIds.has(attacker.getId())) {
    event.allow = false;
  } else if (inRun(attacker) && attacker.getId() === Npcs.JAL_NIB && target?.isPlayer?.()
    && attacker.__infernoRun.supports.length > 0) {
    // Jal-Nib leave the player alone while any rocky support stands.
    event.allow = false;
  } else if (attacker?.isPlayer?.() && inRun(target) && untouchableIds.has(target.getId())) {
    event.allow = false;
  }
}

// A support at no hitpoints collapses on the run's next tick instead of dying like a creature.
function supportsCollapse(event) {
  const { npc } = event;
  if (npc?.__infernoRun && npc.getId() === core.NpcIdentifiers.COL_00FFFF_ROCKY_SUPPORT_COL) event.preventDeath = true;
}

/**
 * The logout button mid-wave waits for the wave to end, as live does: varbit 1548 goes to 1 with the
 * red message, the run pauses at the wave's completion (varbit 2 and "The Inferno has been paused"),
 * and the next login resumes at the next wave. A second click in the same wave - or a dropped
 * connection - goes straight through, and the wave it happened in is repeated on the next login,
 * exactly as live's message warns. Around the start of a wave that second click is refused instead
 * (LOGOUT_HOLD_TICKS), its line sent once and further clicks ignored in silence (rsprox 206, 3960); a
 * closed connection isn't held. Before a run's or a login's first wave the button needs no holding:
 * runLogout saves anyway.
 */
function holdLogout(event) {
  const session = sessionOf(event.player);
  if (!session) return;
  const held = cycle() < session.logoutHeldUntil;
  if (runWon(session) || session.paused || (session.nextWaveAt !== -1 && !held)) return;
  if (session.logoutRequested) {
    if (!held) return;
    event.allow = false;
    event.reason = session.logoutHeldTold ? "" : LOGOUT_HELD;
    session.logoutHeldTold = true;
    return;
  }
  session.logoutRequested = true;
  event.player.getPacketSender().sendVarbit(LOGOUT_VARBIT, 1);
  event.allow = false;
  event.reason = LOGOUT_PAUSED;
}

/**
 * A run saved over a logout stays on the player for the next login, which rebuilds its arena at the
 * saved wave (resumeRun). Paused, that is the wave it would have played next; a forced logout repeats
 * the wave it happened in. Neither pays anything - the win and a death end a run, not a logout.
 */
function runLogout({ player }) {
  const session = sessionOf(player);
  if (!session) return;
  if (runWon(session)) {
    finishRun(player, FINAL_WAVE, true);
    return;
  }
  // Moved out on the logout tick: the run ends there instead of being saved to resume.
  if (!inArena(player)) {
    movedOut(player, session);
    return;
  }
  saveRun(player, session);
}

/**
 * Writes the run's clock as a pair: the ticks it has run for, and the epoch they were measured at.
 * A login puts the first in front of its own and adds the ticks between the two, 600 ms a tick
 * (resumeRun). Both are written together because a save need not come from the logout hook - a
 * shutdown or a crash keeps whatever was set last - and a fresh count beside an old epoch would put
 * the same paused time in the run's length twice.
 */
function saveClock(player, session) {
  player.setAttribute(ATTR_ELAPSED_TICKS, Math.max(0, cycle() - session.startedAt));
  player.setAttribute(ATTR_PAUSED_AT_MS, Date.now());
}

/** Keeps the run on the player and takes the arena down, without paying it out. */
function saveRun(player, session) {
  sessions.delete(player);
  player.getPacketSender().sendVarbit(LOGOUT_VARBIT, 0);
  player.getPacketSender().sendVarbit(IN_INFERNO_VARBIT, 0);
  player.setAttribute(ATTR_SUPPORTS, savedSupports(session));
  saveClock(player, session);
  if (session.zuk) zuk.closeHud(player, session.zuk);
  session.area.leave(player, false);
  if (player.getArea() === session.area) player.setArea(null);
  session.area.destroy();
  player.setNpcViewDistance?.(null);
  player.getCombat().reset();
  player.getMovementQueue().setBlockMovement(false);
}

function hasSavedRun(player) {
  const wave = Number(player.getAttribute(ATTR_WAVE) ?? 0);
  return wave >= 1 && wave <= FINAL_WAVE && inArena(player);
}

// "welcome-screen:skip": a login back into a saved run goes straight to the arena, as the Fight Caves'
// does (rev 243: the second live run's login opens the gameframe, 164, with no welcome screen, 378,
// where a login outside opens both; the player is in the arena on the login's first tick). The resumed
// wave's clock (FIRST_WAVE_AFTER_LOGIN_TICKS) runs from the login, so it no longer runs behind the screen.
function skipWelcomeScreen(event) {
  if (hasSavedRun(event.player)) event.skip = true;
}

// A run kept over a logout between waves starts again at the next wave, with the supports as they
// stood, and the player where they logged out: live's resumed run has them on their logout tile, not
// in the middle (the run that paused at wave 65 logged out and back in on (2271,5353)). Anyone left inside without a run is put back outside,
// and a run saved by someone who had already left the arena is dropped, as the Fight Caves do:
// a way out past canTeleport (a staff teleport, another plugin's move) left the wave set, and the
// next login started a fresh run wherever they were.
function resumeRun({ player }) {
  const wave = Number(player.getAttribute(ATTR_WAVE) ?? 0);
  if (hasSavedRun(player)) {
    // Live's clock rides the pause: its resumed run reports "Duration: 1:59:05" for a run that was
    // saved mid-way, so the ticks it had run for, and the ones it spent put away, are put back in front
    // of this login's.
    startRun(player, wave, player.getAttribute(ATTR_SUPPORTS) ?? null, FIRST_WAVE_AFTER_LOGIN_TICKS,
      Number(player.getAttribute(ATTR_ELAPSED_TICKS)) || 0, Number(player.getAttribute(ATTR_PAUSED_AT_MS)) || 0, true);
  } else if (inArena(player)) {
    player.moveTo(exitTile());
  } else if (wave !== 0) {
    player.setAttribute(ATTR_WAVE, null);
    player.setAttribute(ATTR_SUPPORTS, null);
    player.setAttribute(ATTR_ELAPSED_TICKS, null);
    player.setAttribute(ATTR_PAUSED_AT_MS, null);
  }
}

/**
 * ::infernowave <n> (developer): the next wave to spawn is n. In a run, a wave under way is
 * finished first; outside, the next run starts at it.
 */
function setNextWave({ player, parts }) {
  const wave = Number(parts?.[1]);
  if (!Number.isInteger(wave) || wave < 1 || wave > FINAL_WAVE) {
    player.sendMessage(`Usage: ::infernowave <1-${FINAL_WAVE}>`);
    return;
  }
  const session = sessionOf(player);
  if (!session) {
    player.setAttribute(ATTR_START_WAVE, wave);
    player.sendMessage(`Your next Inferno run starts at wave ${wave}.`);
    return;
  }
  if (session.nextWaveAt !== -1) {
    session.wave = wave;
    player.setAttribute(ATTR_WAVE, wave);
    if (wave >= JAD_WAVE) [...session.supports].forEach((support) => collapse(session, support, false));
    player.sendMessage(`The next wave is wave ${wave}.`);
    return;
  }
  session.nextWave = wave;
  player.sendMessage(`Once this wave is cleared, the next is wave ${wave}.`);
}

function completions(player) {
  return Number(player.getAttribute(ATTR_COMPLETIONS) ?? 0);
}

/** A surge potion's wait stands still between two waves, a pause to log out included (Wiki). */
function pauseSurge(query) {
  const session = sessions.get(query.player);
  // Not by waveStartAt: a run resumed at a login has started no wave yet.
  if (session && (session.paused || (session.nextWaveAt !== -1 && session.wave > 1))) query.paused = true;
}

/** Playable encounter IDs, read without starting a run or rolling rewards. */
function describeEncounters({ npcIds }) {
  for (const id of Object.values(ids())) npcIds.add(id);
  const N = core.NpcIdentifiers;
  for (const id of [N.JAL_AKREK_MEJ, N.JAL_AKREK_XIL, N.JAL_AKREK_KET, N.YT_HURKOT_2, N.YT_HURKOT_3]) npcIds.add(id);
}

module.exports = {
  BOUNDS, CENTRE,
  ATTR_WAVE, ATTR_SUPPORTS, ATTR_COMPLETIONS, ATTR_ELAPSED_TICKS, ATTR_PAUSED_AT_MS, TZHAAR_KET_KEH, WAVE_MESSAGE_COLOUR,
  KEH_INTRO_NAME, KEH_INTRO_LINE, KEH_INTRO_SEQ,
  init, spawn, say, sayHeld, closeChatbox, faceTarget, tile, cycle, addJad, sessionOf, describeEncounters,
  enter, leave, completions, setNextWave, processRun, defeatedLine, runDeath, keepItemsInRun, noTeleportOut, guardPassives, supportsCollapse, resumeRun, skipWelcomeScreen, runLogout, holdLogout,
  tryRevive, onTaskMatch, zukSlayerXp, ZUK_SLAYER_XP, hitReaction, failedRunTokkul, monsterHitpoints, createArea, pauseSurge,
};
