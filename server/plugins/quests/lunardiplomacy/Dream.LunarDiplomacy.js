/**
 * Lunar Diplomacy's Dream World, as live plays it (rsprox recording of a full run, rev 243; the OSRS Wiki
 * where the recording has no example). Every tile below is a real map tile: the dream plays in a copy of
 * x1728-1791 y5056-5119 (every plane) and the fight with Me in a copy of x1792-1855, both on plane 2.
 *
 * - Entering (soaked kindling on the lit brazier, tick E): the kindling goes, songs 147 then jingle 96, a
 *   white fade out and sound 2425. E+3: stage 165, the copy, the player at 1763,5087 and the seven dream
 *   NPCs, song 622. E+6: anim 4191 and the fade in. E+9: "Huh? Where am I?" over the player's head.
 * - Spring platforms (Step-on): the player is thrown to the same loc's copy on its island (S+2 anim 4365,
 *   loc anim 4359, sound 1694; S+4 the player turns into npc 716; S+7 the island tile, song 623; S+9 back,
 *   anim 4367, loc anim 4358, sound 1695). A challenge's last line throws the player back to the centre
 *   copy and sets lunar_spoken_centre; reporting to the Ethereal Being clears it and moves the
 *   challenge's progress varbit on once more.
 * - The six challenges keep their progress in their live varbits: race 2409 (1 won, 2 reported), emote
 *   2405 (5, 6), numbers 2406 (5 sequences, 6 done, 7 reported), dice 2410 (5 rounds, 6 reported), memory
 *   2408 (1, 2) and trees 2407 (1, 2).
 * - The final challenge: the Being's "Would you like to face your final challenge?" sets stage 175, and
 *   "Of course. I'm ready." fades to a copy of the arena with Me (785). Every 30 ticks both are teleported
 *   to the other side (lunar_battle_pos). Me's death sets stage 180 and fades back to a fresh dream copy.
 * - The lectern ("My life", Read): the player's own life story, then a white fade back to 2074,3911 on
 *   Lunar Isle, the brazier out, and "Huh? Was it all a dream?".
 *
 * A logout in the dream comes back at 2074,3911 (QuestScenes' recovery); the challenges a player has won
 * stay won and the number and dice counts are kept (Wiki: "any progress made in the Dream World will be saved"),
 * and a new soaked kindling from the Oneiromancer is needed to go back. A death in it is safe (Wiki, Ironman Mode): the
 * player keeps everything and gets up at their usual respawn point (no source has another).
 */
const { createQuestScenes } = require("../QuestScenes");
const { startTranscript, loadTranscripts } = require("../QuestRuntime");

const PAGE = "Lunar Diplomacy";
const V = (slug) => `visiting-the-dream-world-${slug}`;
const PLANE = 2;
const SCENE_NAME = "lunar-dream";
const SCENE_EXIT_ATTRIBUTE = "quest.lunar_diplomacy.scene-exit";
const VARS_ATTRIBUTE = "quest.lunar_diplomacy.dream-vars";

const DREAM_INSTANCE = { sourceChunk: [1728 >> 3, 5056 >> 3], size: 8 };
const ARENA_INSTANCE = { sourceChunk: [1792 >> 3, 5056 >> 3], size: 8 };
/** Both copies' playable boxes: a swap keeps the scene's bounds. */
const BOUNDS = [[1728, 1855, 5056, 5119, PLANE]];
const ENTRY = [1763, 5087, PLANE];
const EXIT = [2074, 3911, 0];
const ARENA_ENTRY = [1839, 5088, PLANE];
const ME_SPAWN = [1814, 5088, PLANE];

// NPCs.
const BEING = 777;
const BEING_ALT = 778;
const NUMERATOR = 779;
const EXPERT = 780;
const PERCEPTIVE = 781;
const GUIDE = 782;
const FLUKE = 783;
const MIMIC = 784;
const ME = new Set([785, 786]);
const FLIGHT_NPC = 716;
const DREAM_SPAWNS = [
  [BEING, 1761, 5087, 2],
  [EXPERT, 1783, 5079, 0],
  [PERCEPTIVE, 1765, 5112, 0],
  [FLUKE, 1737, 5068, 0],
  [MIMIC, 1770, 5070, 0],
  [NUMERATOR, 1786, 5066, 0],
  [GUIDE, 1734, 5111, 0],
];

// Varbits (cache names lunar_*).
const VB = {
  springboard: 2398,
  emoteProg: 2405, numProg: 2406, treeProg: 2407, floorProg: 2408, skillProg: 2409, diceProg: 2410,
  diceCurnum: 2411, floorA: 2412, floorB: 2413, floorC: 2414, floorD: 2415,
  numIntro: 2416, numCurseq: 2417, treeIntro: 2418, emoteCanMimic: 2419, emoteLoc: 2420, numSeqN: 2421,
  treeNpcCol: 2422, skillIntro: 2424, logmultiNpc: 2425, logmultiPl: 2426, logcol: 2427, battlePos: 2428,
  spokenCentre: 2429, treePlaying: 3184,
};
const DICE_VARBITS = [2399, 2400, 2401, 2402, 2403, 2404];
const FLOOR_VARBITS = [VB.floorA, VB.floorB, VB.floorC, VB.floorD];

// Animations, sounds, music.
const STAND_UP = 4191;
const THROWN = 4365;
const LANDING = 4367;
const PLATFORM_THROW = 4359;
const PLATFORM_IDLE = 4358;
const THROW_SOUND = 1694;
const LAND_SOUND = 1695;
const WHITEOUT_SOUND = 2425;
const WHITE = 16777215;
const SILENCE_SONG = 147;
const DREAM_JINGLE = 96;
const WIN_JINGLE = 95;
const CENTRE_SONG = 622;
const ISLAND_SONG = 623;

/**
 * The challenges: the progress varbit and its "won" and "reported" values, the islands' platform loc and
 * the tiles of its two copies, the Being's report and the line that reports it.
 */
const CHALLENGES = {
  race: { prog: VB.skillProg, done: 1, reported: 2, platform: 16634, centre: [1770, 5088], island: [1785, 5078],
    report: V("talking-to-the-ethereal-being-after-winning-the-race"), praise: "Very, very good!", condition: "tkYqSR" },
  number: { prog: VB.numProg, done: 6, reported: 7, platform: 16633, centre: [1768, 5080], island: [1787, 5067],
    report: V("talking-to-ethereal-being-after-finishing-the-number-puzzle"), praise: "Exactly. By understanding others", condition: "zLllWz" },
  emote: { prog: VB.emoteProg, done: 5, reported: 6, platform: 16632, centre: [1765, 5079], island: [1773, 5070],
    report: V("talking-to-the-ethereal-being-after-finishing-the-emote-challenge"), praise: "That seems about right to me.", condition: "U-czsD" },
  dice: { prog: VB.diceProg, done: 5, reported: 6, platform: 16637, centre: [1751, 5080], island: [1735, 5069],
    report: V("talking-to-the-ethereal-being-after-finishing-the-dice-puzzle"), praise: "Spot on.", condition: "t1XUsL" },
  memory: { prog: VB.floorProg, done: 1, reported: 2, platform: 16636, centre: [1751, 5095], island: [1736, 5112],
    report: V("talking-to-the-ethereal-being-after-finishing-the-memory-puzzle"), praise: "Bingo!", condition: "kJyxCu" },
  tree: { prog: VB.treeProg, done: 1, reported: 2, platform: 16635, centre: [1764, 5098], island: [1768, 5112],
    report: V("talking-to-the-ethereal-being-after-completing-the-woodcutting-trial"), praise: "I am very impressed.", condition: "BQo8YI" },
};
const KEYS = Object.keys(CHALLENGES);
const PLATFORM_KEY = new Map(KEYS.map((key) => [CHALLENGES[key].platform, key]));
/** The Being's "If the player has completed all the challenges" conditions and their "(Continues below)" actions. */
const ALL_DONE_CONDITIONS = new Set(["dAdHHT", "hJaZXC", "wVQR7j", "bnzkn0", "EGce4M", "8KkPgr"]);
const CONTINUES_BELOW = new Set(["N5TggJ", "MVfi59", "5yDZWh", "ryda55", "EZWPaK", "h8X6ps"]);

// The race (Ethereal Expert).
const RACE_PLAYER_START = [1785, 5081];
const RACE_EXPERT_START = [1782, 5081];
const RACE_FINISH_Y = 5107;

const HURDLE_SOUND = 1696;
const HURDLE_JUMP = 4380;
const HURDLE_FAIL = 4381;
const HURDLE_FAIL_GRAPHIC = 720;
const HURDLE_DAMAGE = 8;
const HURDLE_DAMAGE_SOUND = 520;
const HURDLE_LOCK_TICKS = 10;
const EXPERT_STEP_TICKS = 4;
/** ForceMovement's direction index for north. */
const NORTH = 0;

// The emotes (Ethereal Mimic): his tile and the emote to copy for each lunar_emote_loc.
const MIMIC_HOME = [1770, 5070];
const EMOTE_ROUNDS = [
  null,
  { tile: [1769, 5057], sequence: 860, line: "Well done!", condition: "jWfih2" }, // Cry
  { tile: [1770, 5064], sequence: 858, line: "Woo hoo!", condition: "675j-9" }, // Bow
  { tile: [1773, 5070], sequence: 866, line: "That's it!", condition: "oumczS" }, // Dance
  { tile: [1766, 5061], sequence: 863, line: "Nice one!", condition: "AeddfT" }, // Wave
  { tile: [1773, 5070], sequence: 857, line: "Yep, you've got it!", condition: "eqgwkv" }, // Think
];
const MIMIC_WAVE = 863;
const MIMIC_YES = 855;
const MIMIC_NO = 856;

// The numbers (Ethereal Numerator): the buttons are locs 16619 (Zero) to 16628 (Nine).
const BUTTON_ZERO = 16619; // "Zero" ... "Nine", Press
const DIGIT_NAMES = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const PRESS_ANIMATION = 832;
const PRESS_SOUND = 1698;
/** The Wiki's 16 sequences and their next two numbers; ids 10, 11 and 14 are the recording's lunar_num_curseq. */
const SEQUENCES = new Map([
  [0, [[0, 1, 3, 4], [6, 7]]],
  [1, [[1, 1, 1, 2, 1, 3, 1, 4], [1, 5]]],
  [2, [[1, 1, 2, 2, 3], [3, 4]]],
  [3, [[1, 1, 2, 3, 1, 1, 4], [5, 1]]],
  [4, [[1, 2, 3], [4, 5]]],
  [5, [[1, 3, 5], [7, 9]]],
  [6, [[1, 4, 2, 5], [3, 6]]],
  [7, [[1, 6, 2, 5], [3, 4]]],
  [8, [[1, 9, 2, 8], [3, 7]]],
  [9, [[2, 6, 3, 7], [4, 8]]],
  [10, [[9, 7, 5], [3, 1]]],
  [11, [[2, 3, 5, 6], [8, 9]]],
  [12, [[3, 4, 2, 5], [1, 6]]],
  [13, [[7, 3, 6, 2], [5, 1]]],
  [14, [[9, 8, 7, 6], [5, 4]]],
  [15, [[8, 6, 4], [2, 0]]],
]);
const SEQUENCES_TO_WIN = 5;

// The dice (Ethereal Fluke): die k's top face is ((k + value) mod 6) + 1; 6 is the rolling model.
const DICE_TILES = [[1735, 5064], [1732, 5060], [1739, 5060], [1739, 5067], [1732, 5067], [1737, 5063]];
const DICE_FLIPPED = [5, 3, 1, 5, 3, 1];
const DICE_ROLLING = 6;
const ROLL_ANIMATION = 423;
const ROLL_SOUND = 1691;
const DIE_SPIN_SOUND = 1693;
const DIE_SPIN = 4360;
const DIE_SETTLE = 4361;
/** Ticks from the kick to the settled face (recording ticks 5995-5998, 6005-6008). */
const DIE_SETTLE_TICKS = 3;
/** Ticks from a settled face to the sum being read (recording ticks 6033-6035). */
const DICE_CHECK_TICKS = 2;
const DICE_ROUNDS = 5;

// The memory path (Ethereal Guide): puffs in columns x 1731/1734/1737/1740, rows y 5085-5106.
const PUFF = 16638;
const EDGE = 16858;
const FLOOR_COLUMNS = [1731, 1734, 1737, 1740];
const FLOOR_SOUTH_ROW = 5085;
const FLOOR_NORTH_ROW = 5106;
const NORTH_EDGE_Y = 5108;
const SOUTH_EDGE_Y = 5083;
/** The Wiki's ten paths as lunar_floor_col a/b/c/d (bit (y - 5085) / 3 set = a real puff). */
const FLOOR_PATHS = [
  [220, 84, 116, 7], [222, 82, 83, 112], [224, 46, 42, 59], [0, 206, 75, 120], [14, 202, 74, 123],
  [0, 206, 91, 112], [14, 218, 115, 0], [0, 206, 107, 56], [119, 92, 192, 0], [0, 3, 58, 238],
];
const PUFF_JUMP = 3067;
const PUFF_SOUND = 1697;
const PATH_END_SOUND = 2461;
/** Every jump's slide covers two tiles, the last tile of a puff-to-puff jump being the settle (recording ticks 6243-6335). */
const JUMP_SLIDE = 2;
/**
 * A false puff: no recording has one, so the cache's sequences for it play in the order of their names once the
 * jump has landed (its slide ends 85 client cycles in), each for its own length.
 */
const PUFF_FALL = 4363; // quest_lunar_puff_platform_fall, 91 cycles
const PUFF_RETURN = 4364; // quest_lunar_puff_platform_return
const PLAYER_FALL = 4366; // quest_lunar_falling_on_platform, 85 cycles
const JUMP_LAND_TICKS = 3;
const PUFF_FALL_TICKS = 3;
const UNREACHABLE = "I can't reach that!";

// The trees (Ethereal Perceptive): a log fells its tree to a stump for 39 ticks (recording ticks 6441-6480).
const DREAM_TREE = 16604;
const DREAM_STUMP = 16605;
const STUMP_TICKS = 39;
const PLAYER_TREES = [[1749, 5110], [1749, 5112], [1751, 5108], [1751, 5114]];
const PLAYER_PILE = [1759, 5110];
const HIS_PILE = [1760, 5113];
const DREAM_LOG = 9067;
const BRONZE_AXE = 1351;
const CHOP_SOUND = 1702;
const CHOP_TICKS = 7;
const LOGS_TO_WIN = 20;
const PERCEPTIVE_FIRST_DEPOSIT = 39;
const PERCEPTIVE_DEPOSIT_TICKS = 50;
const PERCEPTIVE_DEPOSIT_TILE = [1761, 5113];
const PERCEPTIVE_REST_TILE = [1763, 5112];
/** His trees and where he stands at each; the recording opens on the first and then takes them in no set order. */
const PERCEPTIVE_TREES = [
  { tree: [1767, 5114], stand: [1767, 5113], face: [1767, 5114] },
  { tree: [1769, 5112], stand: [1768, 5112], face: [1769, 5112] },
  { tree: [1767, 5108], stand: [1767, 5110], face: [1767, 5109] },
  { tree: [1769, 5110], stand: [1768, 5110], face: [1769, 5110] },
];
/** One of his trips, in ticks before its deposit (recording ticks 6459-6504). */
const PERCEPTIVE_TO_REST = 45;
const PERCEPTIVE_TO_TREE = 35;
const PERCEPTIVE_CHOP = 25;
const PERCEPTIVE_FELL = 20;
const PERCEPTIVE_TO_PILE = 10;
const PERCEPTIVE_STUMP_TICKS = 29;
const DEPOSIT_ANIMATION = 832;
const DEPOSIT_SOUND = 2739;
const HIS_SOUND_RANGE = 5;

// The fight.
const TELEPORT_GRAPHIC = 111;
const TELEPORT_ANIMATION = 714;
const BATTLE_TICKS = 30;
const BATTLE_PLAYER_TILES = [null, [1829, 5082], [1829, 5095]];
const BATTLE_ME_TILES = [null, [1818, 5096], [1817, 5080]];
const ME_DEATH = 836;
/** The Wiki's overheads during the fight; it gives no rate, and one short recorded fight had neither, so both are estimates. */
const ME_TAUNT = "Are you me? Am I you?";
const PLAYER_RETORT = "Leave me alone... Me...";
const TAUNT_TICKS = 10;
const TAUNT_CHANCE = 1 / 3;
const RETORT_TICKS = 3;

/** Wiki (Transcript:Lunar Diplomacy 15345870, "Trying to teleport out"): two message boxes, one after the other. */
const TELEPORT_REFUSED = ["You can't teleport now, you need to wake up first!", "Now is not the time!"];

/** A teleport tried in the Dream World, Dream Mentor's part of it too. */
function refuseTeleport(core, player) {
  const { DialogueChainBuilder, EndDialogue, StatementDialogue } = core;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(
    ...TELEPORT_REFUSED.map((text, index) => new StatementDialogue(index, text)), new EndDialogue(TELEPORT_REFUSED.length)));
  return false;
}

/** "ring-of-life:can-escape", for a worn Defence cape too. */
function silenceRingOfLife(inDream, request) {
  if (inDream(request.player)) request.refused = true;
}

/** "escape-crystal:escape": the crystal's own triggers, auto-afk and ring of life. Its Teleport option is a click. */
function silenceEscapeCrystal(inDream, request) {
  if (request.cause !== "teleport" && inDream(request.player)) request.handled = true;
}

/**
 * What would save a player by itself stays silent in the Dream World. Ours: no source shows what it does there, and its
 * own try would open the two boxes with every hit.
 */
function silenceEscapes(api, inDream) {
  api.onCustomEvent("ring-of-life:can-escape", silenceRingOfLife.bind(null, inDream));
  api.onCustomEvent("escape-crystal:escape", silenceEscapeCrystal.bind(null, inDream));
}

/**
 * `ctx`: the quest's { quest, stageOf, setStage, stages, wearingCeremonial, extinguishBrazier, hasAnyAxe,
 * legacyChallengesAttribute }.
 */
function createLunarDream(api, ctx) {
  const { Animation, ForceMovement, Graphic, HitDamage, HitMask, Location } = api.core;
  const { stageOf, setStage, stages: S } = ctx;
  const Scenes = createQuestScenes(api, { onEnd: handleSceneEnd, recoveryAttribute: SCENE_EXIT_ATTRIBUTE });
  /** player -> what is happening in this visit (lost with the visit, as the challenge in hand is). */
  const sessions = new WeakMap();

  // ==========================================================================
  // State
  // ==========================================================================

  function vars(player) {
    const raw = player.getAttribute(VARS_ATTRIBUTE);
    return raw && typeof raw === "object" ? raw : {};
  }

  function get(player, varbit) {
    return vars(player)[varbit] | 0;
  }

  function set(player, varbit, value) {
    const next = { ...vars(player), [varbit]: value | 0 };
    player.setAttribute(VARS_ATTRIBUTE, next);
    player.getPacketSender().sendVarbit(varbit, value | 0);
  }

  function prog(player, key) {
    return get(player, CHALLENGES[key].prog);
  }

  function won(player, key) {
    return prog(player, key) >= CHALLENGES[key].done;
  }

  function reported(player, key) {
    return prog(player, key) >= CHALLENGES[key].reported;
  }

  function allWon(player) {
    return KEYS.every((key) => won(player, key));
  }

  function allReported(player) {
    return KEYS.every((key) => reported(player, key));
  }

  function pendingReport(player) {
    return KEYS.find((key) => won(player, key) && !reported(player, key)) ?? null;
  }

  function session(player) {
    let state = sessions.get(player);
    if (!state) {
      state = { npcs: new Map(), me: null, busy: false, pendingReturn: null, race: null, emote: { loc: 0, can: 0 },
        number: null, dice: null, tree: null, jump: null, fightOnClose: false, treeArmed: false, battle: 0 };
      sessions.set(player, state);
    }
    return state;
  }

  function scene(player) {
    const current = Scenes.get(player);
    return current?.name === SCENE_NAME ? current : null;
  }

  function inDream(player) {
    return scene(player) !== null;
  }

  function here(player) {
    return Scenes.toSource(player);
  }

  /** The clicked loc's real-map tile (an event's `sourceLocation` is where the player stands). */
  function sourceOf(event) {
    const location = event.object?.getLocation?.();
    if (!location) return null;
    const source = Scenes.toSource(event.player, location);
    return { x: source.getX(), y: source.getY() };
  }

  function npc(player, id) {
    const actor = session(player).npcs.get(id);
    return actor?.isRegistered?.() ? actor : null;
  }

  function talk(player, npcId, variant, actor = npc(player, npcId)) {
    return startTranscript(api, player, npcId, PAGE, variant, undefined, actor);
  }

  function variantSteps(variant) {
    const steps = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    return Array.isArray(steps) ? steps : [];
  }

  function pageGuard(event) {
    const pages = event.pages;
    if (!Array.isArray(pages) || pages.length === 0) return true;
    return pages.some((entry) => entry.page === PAGE);
  }

  function anim(mobile, id) {
    mobile?.performAnimation?.(new Animation(id));
  }

  function sound(player, id, delay = 0) {
    player.getPacketSender().sendSound(id, 1, delay);
  }

  function winTune(player) {
    player.getPacketSender().sendSong(SILENCE_SONG).sendJingle(WIN_JINGLE, 0);
  }

  function transmog(player, id) {
    player.setNpcTransformationId(id);
    player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
  }

  function block(player, on) {
    player.getMovementQueue().reset().setBlockMovement(on);
  }

  function later(player, ticks, callback) {
    const current = scene(player);
    if (current) Scenes.later(current, ticks, callback);
  }

  function relocate(player, actor, [x, y]) {
    if (actor?.isRegistered?.()) actor.moveTo(Scenes.tileFor(player, [x, y, PLANE]));
  }

  function whiteFade(player, out) {
    Scenes.fade(player, out, 50, 255, WHITE);
    sound(player, WHITEOUT_SOUND);
  }

  // ==========================================================================
  // Entering, leaving and the scene
  // ==========================================================================

  function rules(player) {
    return {
      canTeleport: () => refuseTeleport(api.core, player),
      npcAggression: () => null,
      canAttack: () => null,
      process: (mobile) => { if (mobile === player) tick(player); },
    };
  }

  function spawnDreamNpcs(player, current) {
    const state = session(player);
    state.npcs.clear();
    for (const [id, x, y, wander] of DREAM_SPAWNS) {
      const actor = Scenes.actor(current, id, [x, y, PLANE], null, { wanderRadius: wander });
      if (actor) state.npcs.set(id, actor);
    }
  }

  /**
   * Clears what a visit leaves mid-move; the rest is kept (Wiki: "any progress made in the Dream World will be
   * saved"): the challenges won, the number sequences solved and the sequence on, the dice rounds and target and
   * their faces. The race, the emote round, the memory path and the woodcutting trial are each one go, so they
   * start again.
   */
  function resetVisit(player) {
    const values = vars(player);
    const state = session(player);
    Object.assign(state, { busy: false, pendingReturn: null, race: null, emote: { loc: 0, can: 0 }, number: null, dice: null,
      tree: null, jump: null, fightOnClose: false, treeArmed: false, battle: 0, me: null });
    set(player, VB.emoteLoc, 0);
    set(player, VB.emoteCanMimic, 0);
    if (!won(player, "emote")) set(player, VB.emoteProg, 0);
    // A die left spinning by a logout is put back unrolled.
    for (const varbit of DICE_VARBITS) if (get(player, varbit) === DICE_ROLLING) set(player, varbit, 0);
    set(player, VB.springboard, 0);
    if (!won(player, "tree")) resetTreeVars(player);
    set(player, VB.battlePos, 0);
    return values;
  }

  /** Soaked kindling on the lit brazier, tick E (the kindling is already gone). */
  function enter(player) {
    const sender = player.getPacketSender();
    block(player, true);
    sender.sendSong(SILENCE_SONG).sendJingle(DREAM_JINGLE, 0);
    whiteFade(player, true);
    Scenes.later(player, 3, () => {
      if (stageOf(player) < S.DREAM) setStage(player, S.DREAM);
      resetVisit(player);
      const current = Scenes.open(player, SCENE_NAME, BOUNDS, rules(player), { instance: DREAM_INSTANCE, at: ENTRY, exit: EXIT });
      Scenes.controls(player, true);
      spawnDreamNpcs(player, current);
      sender.sendSong(CENTRE_SONG);
      Scenes.later(current, 3, () => {
        anim(player, STAND_UP);
        whiteFade(player, false);
      });
      Scenes.later(current, 6, () => {
        Scenes.controls(player, false);
        player.forceChat("Huh? Where am I?");
      });
    });
  }

  /** The lectern's last line continued, tick R. */
  function wake(player) {
    if (!inDream(player)) return;
    block(player, true);
    whiteFade(player, true);
    later(player, 4, () => {
      ctx.extinguishBrazier(player);
      Scenes.end(player, false, { release: false });
      player.moveTo(new Location(...EXIT));
      Scenes.controls(player, true);
      Scenes.later(player, 3, () => {
        anim(player, STAND_UP);
        whiteFade(player, false);
      });
      Scenes.later(player, 6, () => Scenes.controls(player, false));
    });
  }

  function handleSceneEnd(player, ended, logout) {
    if (ended?.name !== SCENE_NAME) return;
    transmog(player, -1);
    block(player, false);
    const state = session(player);
    state.npcs.clear();
    state.me = null;
    sessions.delete(player);
    // Dream logs stay in the dream (Wiki: they can't be taken out).
    dropDreamLogs(player);
    if (logout) ctx.extinguishBrazier(player);
    else if (stageOf(player) < S.DEFEATED) ctx.extinguishBrazier(player);
  }

  function tick(player) {
    const state = sessions.get(player);
    if (!state) return;
    if (state.pendingReturn && !state.busy && !Scenes.chatOpen(player)) throwBack(player, state.pendingReturn);
    if (state.fightOnClose && !Scenes.chatOpen(player)) {
      state.fightOnClose = false;
      startFight(player);
    }
    if (state.treeArmed && !Scenes.chatOpen(player)) {
      state.treeArmed = false;
      if (ctx.hasAnyAxe(player)) startTreeGame(player);
    }
    if (state.race?.go) raceTick(player, state);
  }

  // ==========================================================================
  // Spring platforms
  // ==========================================================================

  function stepPlatform(event) {
    const { player } = event;
    const key = PLATFORM_KEY.get(event.objectId);
    const at = sourceOf(event);
    if (!key || !at) return;
    const challenge = CHALLENGES[key];
    const state = session(player);
    if (state.busy) return;
    const onIsland = at.x === challenge.island[0] && at.y === challenge.island[1];
    if (onIsland) {
      leaveIsland(player, key);
      return;
    }
    if (pendingReport(player) || get(player, VB.spokenCentre) === 1) {
      state.platformKey = key;
      talk(player, BEING, V("trying-to-step-on-a-spring-platform-from-the-center-island-after-just-finishing-a-challenge"), null);
      return;
    }
    if (won(player, key)) {
      talk(player, BEING, V("trying-to-step-on-a-spring-platform-to-an-already-completed-island"), null);
      return;
    }
    throwOut(player, key, event.object);
  }

  /** Clicking the island's own platform: back to the centre, giving up whatever is half done there. */
  function leaveIsland(player, key) {
    const state = session(player);
    if (key === "tree" && state.tree?.playing) {
      talk(player, PERCEPTIVE, V("leaving-the-area-before-finishing-the-competition"));
      return;
    }
    if (key === "emote" && !won(player, "emote")) resetEmote(player);
    if (key === "race") endRace(player);
    throwBack(player, key);
  }

  function throwOut(player, key, platform) {
    const challenge = CHALLENGES[key];
    const state = session(player);
    state.busy = true;
    if (key === "memory") pickFloorPath(player);
    if (key === "tree") set(player, VB.treeIntro, 0);
    const [x, y] = challenge.centre;
    block(player, false);
    Scenes.walk(player, [x, y, PLANE]);
    later(player, 2, () => {
      block(player, true);
      Scenes.place(player, [x, y, PLANE]);
      anim(player, THROWN);
      if (platform) player.getPacketSender().sendObjectAnimation(platform, new Animation(PLATFORM_THROW));
      sound(player, THROW_SOUND);
    });
    later(player, 4, () => transmog(player, FLIGHT_NPC));
    later(player, 7, () => {
      Scenes.place(player, [...challenge.island, PLANE]);
      player.getPacketSender().sendSong(ISLAND_SONG);
    });
    later(player, 9, () => {
      transmog(player, -1);
      anim(player, LANDING);
      if (platform) player.getPacketSender().sendObjectAnimation(platform, new Animation(PLATFORM_IDLE));
      sound(player, LAND_SOUND);
      block(player, false);
      state.busy = false;
    });
  }

  /** A challenge's last line continued (or its dialogue closed), tick T. */
  function throwBack(player, key) {
    const state = session(player);
    if (state.busy || !inDream(player)) return;
    state.pendingReturn = null;
    state.busy = true;
    if (won(player, key) && !reported(player, key)) set(player, VB.spokenCentre, 1);
    block(player, true);
    anim(player, THROWN);
    sound(player, THROW_SOUND);
    later(player, 2, () => transmog(player, FLIGHT_NPC));
    later(player, 4, () => {
      Scenes.place(player, [...CHALLENGES[key].centre, PLANE]);
      player.getPacketSender().sendSong(CENTRE_SONG);
    });
    later(player, 5, () => {
      transmog(player, -1);
      anim(player, LANDING);
      sound(player, LAND_SOUND);
      block(player, false);
      state.busy = false;
    });
  }

  // ==========================================================================
  // The Ethereal Being
  // ==========================================================================

  function selectBeing(player) {
    const stage = stageOf(player);
    if (stage >= S.DEFEATED) return V("talking-to-the-ethereal-being-after-defeating-me");
    if (stage >= S.FIGHT) return V("talking-to-the-ethereal-being-after-learning-about-the-final-challenge");
    if (stage < S.BEING) return V("talking-to-the-ethereal-being-in-the-dream-world");
    const pending = pendingReport(player);
    if (pending) return CHALLENGES[pending].report;
    if (allReported(player)) return V("continued-conversation-with-the-ethereal-being-after-finishing-all-the-challenges");
    if (KEYS.some((key) => reported(player, key))) return V("talking-to-the-ethereal-being-after-completing-some-trials");
    return V("talking-to-the-ethereal-being-again");
  }

  function reportLine(player, text) {
    const key = KEYS.find((entry) => text.startsWith(CHALLENGES[entry].praise));
    if (!key || !won(player, key) || reported(player, key)) return;
    set(player, VB.spokenCentre, 0);
    set(player, CHALLENGES[key].prog, CHALLENGES[key].reported);
  }

  // ==========================================================================
  // The race
  // ==========================================================================

  function startRace(player) {
    const state = session(player);
    const expert = npc(player, EXPERT);
    endRace(player);
    set(player, VB.skillIntro, 1);
    state.race = { go: false, fails: 0, lockedUntil: 0, ticks: 0, expertY: RACE_EXPERT_START[1], jumping: false };
    block(player, true);
    Scenes.place(player, [...RACE_PLAYER_START, PLANE]);
    relocate(player, expert, RACE_EXPERT_START);
    // Live clears both facings here: held on the player, the Expert would slide up his lane sideways.
    player.setPositionToFace(null);
    expert?.setPositionToFace(null);
    const race = state.race;
    later(player, 4, () => { if (state.race === race) expert?.forceChat("On your marks!"); });
    later(player, 7, () => { if (state.race === race) expert?.forceChat("Get set!"); });
    later(player, 10, () => {
      if (state.race !== race) return;
      expert?.forceChat("Go !!!");
      race.go = true;
      block(player, false);
    });
  }

  function endRace(player) {
    const state = session(player);
    state.race = null;
    relocate(player, npc(player, EXPERT), RACE_EXPERT_START);
  }

  function raceTick(player, state) {
    const race = state.race;
    race.ticks++;
    const at = here(player);
    if (!race.jumping && at.getY() >= RACE_FINISH_Y && at.getX() >= 1783) {
      finishRace(player, true);
      return;
    }
    if (race.expertY < RACE_FINISH_Y && race.ticks % EXPERT_STEP_TICKS === 0) {
      race.expertY++;
      // Live sends each step as a teleport without the jump flag, which clients walk.
      npc(player, EXPERT)?.teleportInView(Scenes.tileFor(player, [RACE_EXPERT_START[0], race.expertY, PLANE]));
    }
    // A player moved in the middle of a jump stays drawn where the jump ends, so the loss waits for the landing.
    if (race.expertY >= RACE_FINISH_Y && !race.jumping && race.ticks >= race.lockedUntil) finishRace(player, false);
  }

  function finishRace(player, playerWon) {
    const state = session(player);
    state.race = null;
    block(player, false);
    Scenes.place(player, [...RACE_PLAYER_START, PLANE]);
    relocate(player, npc(player, EXPERT), RACE_EXPERT_START);
    if (playerWon) {
      if (!won(player, "race")) set(player, VB.skillProg, 1);
      winTune(player);
      talk(player, EXPERT, V("winning-the-race"));
    } else {
      talk(player, EXPERT, V("losing-the-race"));
    }
  }

  /** Jump-over: two tiles north from the tile south of the hurdle in the player's lane. */
  function jumpHurdle(event) {
    const { player } = event;
    const state = session(player);
    const race = state.race;
    if (!race?.go) {
      if (!race) talk(player, EXPERT, V("trying-to-jump-the-hurdle-without-talking-to-the-ethereal-expert"), null);
      return;
    }
    if (race.jumping || race.lockedUntil > race.ticks) return;
    const at = sourceOf(event);
    const from = here(player);
    // The hurdle is 3 x 1 from its tile eastwards; the jump is from the row south of it, in its span.
    if (!at || from.getY() !== at.y - 1 || from.getX() < at.x || from.getX() > at.x + 2) return;
    const hy = at.y;
    const x = from.getX();
    race.jumping = true;
    block(player, true);
    sound(player, HURDLE_SOUND);
    later(player, 2, () => {
      if (state.race !== race) return;
      if (Math.random() < hurdleChance(player)) {
        slide(player, [x, hy - 1], [x, hy + 1], 90, 200, HURDLE_JUMP);
        race.lockedUntil = race.ticks + HURDLE_LOCK_TICKS;
        later(player, 1, () => { race.jumping = false; });
        later(player, HURDLE_LOCK_TICKS, () => block(player, false));
        return;
      }
      slide(player, [x, hy - 1], [x, hy], 90, 200, HURDLE_FAIL);
      player.performGraphic(new Graphic(HURDLE_FAIL_GRAPHIC, 0, 92));
      later(player, 1, () => slide(player, [x, hy], [x, hy - 1], 90, 200, -1, { facing: NORTH }));
      later(player, HURDLE_LOCK_TICKS, () => {
        player.getCombat().getHitQueue().addPendingDamage([new HitDamage(HURDLE_DAMAGE, HitMask.RED)]);
        sound(player, HURDLE_DAMAGE_SOUND, 20);
        block(player, false);
        if (state.race !== race) return;
        race.jumping = false;
        race.fails++;
        if (race.fails >= 3) finishRace(player, false);
      });
    });
  }

  /** The Wiki gives no rate; it suggests an Agility boost, so the chance rises with Agility (an estimate). */
  function hurdleChance(player) {
    const level = player.getSkillManager().getCurrentLevel(api.core.Skill.AGILITY);
    return Math.min(0.95, 0.55 + level / 250);
  }

  /**
   * Moves the player to `at` (the slide's end unless given) this tick with a forced move from `from` to `to`
   * (live's ExactMove). They face the way they travel unless `facing` says otherwise.
   */
  function slide(player, from, to, speed, endDelay, animation, { at = to, facing = null } = {}) {
    const start = Scenes.tileFor(player, [from[0], from[1], PLANE]);
    const end = Scenes.tileFor(player, [to[0], to[1], PLANE]);
    const dx = end.getX() - start.getX();
    const dy = end.getY() - start.getY();
    facing ??= dx > 0 ? 1 : dx < 0 ? 3 : dy > 0 ? NORTH : 2;
    player.moveTo(Scenes.tileFor(player, [at[0], at[1], PLANE]));
    const move = new ForceMovement(start, new Location(dx, dy, 0), speed, endDelay, facing, animation);
    player.setForceMovement(move);
    if (animation >= 0) anim(player, animation);
    Scenes.later(player, 1, () => { if (player.getForceMovement() === move) player.setForceMovement(null); });
  }

  // ==========================================================================
  // The emotes
  // ==========================================================================

  function resetEmote(player) {
    const state = session(player);
    state.emote = { loc: 0, can: 0 };
    set(player, VB.emoteLoc, 0);
    set(player, VB.emoteCanMimic, 0);
    relocate(player, npc(player, MIMIC), MIMIC_HOME);
  }

  function setEmoteRound(player, loc) {
    const state = session(player);
    state.emote = { loc, can: 0 };
    set(player, VB.emoteLoc, loc);
    set(player, VB.emoteCanMimic, 0);
    const round = EMOTE_ROUNDS[loc];
    if (round) relocate(player, npc(player, MIMIC), round.tile);
  }

  /** Talk-to during the rounds: no words, the Mimic shows the emote to copy a tick later. */
  function mimicShows(player) {
    const state = session(player);
    const round = EMOTE_ROUNDS[state.emote.loc];
    if (!round) return;
    const mimic = npc(player, MIMIC);
    Scenes.later(player, 1, () => {
      if (session(player).emote !== state.emote) return;
      state.emote.can = 1;
      set(player, VB.emoteCanMimic, 1);
      if (mimic) Scenes.face(mimic, player.getLocation());
      anim(mimic, round.sequence);
    });
  }

  function handleEmote({ player, sequence }) {
    if (!player || !inDream(player)) return;
    const state = session(player);
    const round = EMOTE_ROUNDS[state.emote.loc];
    if (!round || state.emote.can !== 1 || Scenes.chatOpen(player)) return;
    const mimic = npc(player, MIMIC);
    if (sequence === round.sequence) {
      anim(mimic, MIMIC_YES);
      state.emote.answered = true;
      talk(player, MIMIC, V("using-the-correct-emote"));
      return;
    }
    state.emote.can = 0;
    set(player, VB.emoteCanMimic, 0);
    anim(mimic, MIMIC_NO);
    talk(player, MIMIC, V("using-the-wrong-emote"));
  }

  // ==========================================================================
  // The numbers
  // ==========================================================================

  function newSequence(player) {
    const last = session(player).number?.id;
    const ids = [...SEQUENCES.keys()].filter((id) => id !== last);
    const id = ids[Math.floor(Math.random() * ids.length)];
    session(player).number = { id, n: 0 };
    set(player, VB.numSeqN, 0);
    set(player, VB.numCurseq, id);
  }

  function sequenceText(player, extra = 0) {
    const number = session(player).number ?? { id: get(player, VB.numCurseq), n: 0 };
    const [shown, answers] = SEQUENCES.get(number.id) ?? SEQUENCES.get(14);
    return [...shown, ...answers.slice(0, extra)].join(", ");
  }

  function pressButton(event) {
    const { player } = event;
    const digit = event.objectId - BUTTON_ZERO;
    const state = session(player);
    if (get(player, VB.numIntro) !== 1) {
      talk(player, NUMERATOR, V("trying-to-press-numbers-before-talking-to-the-ethereal-numerator"), null);
      return;
    }
    if (state.busy || state.pressing) return;
    state.pressing = true;
    block(player, true);
    anim(player, PRESS_ANIMATION);
    later(player, 2, () => {
      state.pressing = false;
      block(player, false);
      const word = `${DIGIT_NAMES[digit]}!`;
      player.forceChat(word);
      player.sendMessage(word);
      sound(player, PRESS_SOUND);
      if (won(player, "number")) return;
      answer(player, digit);
    });
  }

  function answer(player, digit) {
    const state = session(player);
    if (!state.number) {
      state.number = { id: get(player, VB.numCurseq), n: get(player, VB.numSeqN) };
    }
    const [, answers] = SEQUENCES.get(state.number.id) ?? SEQUENCES.get(14);
    if (digit !== answers[state.number.n]) {
      newSequence(player);
      talk(player, NUMERATOR, V("pressing-numbers-picking-the-wrong-number"));
      return;
    }
    if (state.number.n === 0) {
      state.number.n = 1;
      set(player, VB.numSeqN, 1);
      talk(player, NUMERATOR, V("pressing-numbers-picking-the-first-right-number"));
      return;
    }
    const done = Math.min(SEQUENCES_TO_WIN, get(player, VB.numProg) + 1);
    set(player, VB.numProg, done);
    if (done >= SEQUENCES_TO_WIN) {
      set(player, VB.numProg, CHALLENGES.number.done);
      winTune(player);
      talk(player, NUMERATOR, V("finishing-the-last-sequence"));
      return;
    }
    state.completed = done;
    newSequence(player);
    talk(player, NUMERATOR, V("pressing-numbers-picking-the-second-right-number"));
  }

  // ==========================================================================
  // The dice
  // ==========================================================================

  function diceState(player) {
    const state = session(player);
    if (!state.dice) state.dice = { values: DICE_VARBITS.map((varbit) => get(player, varbit)), rolling: false };
    return state.dice;
  }

  function diceTotal(values) {
    return values.reduce((sum, value, k) => sum + ((k + value) % 6) + 1, 0);
  }

  function newTarget(player) {
    const previous = get(player, VB.diceCurnum);
    let target;
    do target = 12 + Math.floor(Math.random() * 19);
    while (target === 21 || target === previous);
    set(player, VB.diceCurnum, target);
    return target;
  }

  function rollDie(event) {
    const { player } = event;
    const at = sourceOf(event);
    const k = DICE_TILES.findIndex(([x, y]) => at && x === at.x && y === at.y);
    if (k < 0) return;
    if (won(player, "dice")) return;
    if (get(player, VB.diceCurnum) === 0) {
      talk(player, FLUKE, V("trying-to-roll-dice-before-talking-to-the-ethereal-fluke"), null);
      return;
    }
    const dice = diceState(player);
    if (dice.rolling) return;
    dice.rolling = true;
    // Live holds the player from the kick until the sum has been read.
    block(player, true);
    const object = event.object;
    anim(player, ROLL_ANIMATION);
    sound(player, ROLL_SOUND);
    later(player, 1, () => {
      set(player, DICE_VARBITS[k], DICE_ROLLING);
      if (object) player.getPacketSender().sendObjectAnimation(object, new Animation(DIE_SPIN));
      sound(player, DIE_SPIN_SOUND);
    });
    later(player, DIE_SETTLE_TICKS, () => {
      dice.values[k] = dice.values[k] === 0 ? DICE_FLIPPED[k] : 0;
      set(player, DICE_VARBITS[k], dice.values[k]);
      if (object) player.getPacketSender().sendObjectAnimation(object, new Animation(DIE_SETTLE));
      later(player, DICE_CHECK_TICKS, () => {
        dice.rolling = false;
        block(player, false);
        checkDice(player);
      });
    });
  }

  function checkDice(player) {
    const dice = diceState(player);
    if (won(player, "dice") || diceTotal(dice.values) !== get(player, VB.diceCurnum)) return;
    const rounds = get(player, VB.diceProg) + 1;
    set(player, VB.diceProg, rounds);
    if (rounds >= DICE_ROUNDS) {
      winTune(player);
      session(player).pendingReturn = "dice";
      talk(player, FLUKE, V("finishing-the-dice-puzzle"));
      return;
    }
    dice.values.forEach((value, k) => {
      if (value === 0) return;
      dice.values[k] = 0;
      set(player, DICE_VARBITS[k], 0);
    });
    const target = newTarget(player);
    player.sendMessage(`The next number is: ${target}`);
    npc(player, FLUKE)?.forceChat(`Well done! The next number is: ${target}`);
    talk(player, FLUKE, V("getting-the-right-number"));
  }

  // ==========================================================================
  // The memory path
  // ==========================================================================

  function pickFloorPath(player) {
    const path = FLOOR_PATHS[Math.floor(Math.random() * FLOOR_PATHS.length)];
    FLOOR_VARBITS.forEach((varbit, index) => set(player, varbit, path[index]));
  }

  function realPuff(player, x, y) {
    const column = FLOOR_COLUMNS.indexOf(x);
    if (column < 0 || y < FLOOR_SOUTH_ROW || y > FLOOR_NORTH_ROW || (y - FLOOR_SOUTH_ROW) % 3 !== 0) return false;
    return ((get(player, FLOOR_VARBITS[column]) >> ((y - FLOOR_SOUTH_ROW) / 3)) & 1) === 1;
  }

  function onPath(x, y) {
    return FLOOR_COLUMNS.includes(x) && (y === SOUTH_EDGE_Y || y === NORTH_EDGE_Y
      || (y >= FLOOR_SOUTH_ROW && y <= FLOOR_NORTH_ROW && (y - FLOOR_SOUTH_ROW) % 3 === 0));
  }

  /** A puff or south-edge click resolves where the player stands (one jump), or from the north edge of its column. */
  function routeJump(event) {
    const { player } = event;
    if (!inDream(player) || (event.objectId !== PUFF && event.objectId !== EDGE)) return;
    const target = sourceOf(event);
    if (!target || !FLOOR_COLUMNS.includes(target.x)) return;
    const from = here(player);
    // From the north edge another column's first puff is walked along to, not jumped at.
    const alongEdge = from.getY() === NORTH_EDGE_Y && target.y === FLOOR_NORTH_ROW && target.x !== from.getX();
    if (!alongEdge && onPath(from.getX(), from.getY())) {
      event.destination = { x: player.getLocation().getX(), y: player.getLocation().getY(), z: player.getLocation().getZ() };
      return;
    }
    if (target.y === FLOOR_NORTH_ROW && event.objectId === PUFF) {
      const edge = Scenes.tileFor(player, [target.x, NORTH_EDGE_Y, PLANE]);
      event.destination = { x: edge.getX(), y: edge.getY(), z: edge.getZ() };
    }
  }

  function jumpTo(event) {
    const { player } = event;
    const target = sourceOf(event);
    const state = session(player);
    if (!target || state.jump || state.busy) return;
    const from = here(player);
    const dx = target.x - from.getX();
    const dy = target.y - from.getY();
    if (event.objectId === EDGE && target.y === NORTH_EDGE_Y) return;
    if (dx !== 0 && dy !== 0) {
      talk(player, GUIDE, V("attempting-to-jump-diagonally-between-clouds"), null);
      return;
    }
    const distance = Math.abs(dx) + Math.abs(dy);
    const edgeJump = from.getY() === NORTH_EDGE_Y || target.y === SOUTH_EDGE_Y;
    if (distance !== (edgeJump ? 2 : 3)) {
      if (distance > 0) player.sendMessage(UNREACHABLE);
      return;
    }
    state.jump = true;
    block(player, true);
    Scenes.face(player, [target.x, target.y]);
    later(player, 2, () => {
      const unitX = Math.sign(dx);
      const unitY = Math.sign(dy);
      const start = [from.getX(), from.getY()];
      slide(player, start, [start[0] + unitX * JUMP_SLIDE, start[1] + unitY * JUMP_SLIDE], 53, 85, -1, { at: [target.x, target.y] });
      player.performAnimation(new Animation(PUFF_JUMP, 20));
      const end = target.y === SOUTH_EDGE_Y;
      sound(player, end ? PATH_END_SOUND : PUFF_SOUND, 20);
      if (end) {
        later(player, 1, () => {
          state.jump = null;
          block(player, false);
          reachEnd(player);
        });
        return;
      }
      if (!realPuff(player, target.x, target.y)) {
        collapse(player, state, event.object);
        return;
      }
      later(player, 4, () => {
        state.jump = null;
        block(player, false);
      });
    });
  }

  /**
   * Wiki: a false puff "will collapse and return you to the start". The move back waits for the jump's slide: a client
   * still drawing it keeps the player on the puff, where every further click is refused from the island.
   */
  function collapse(player, state, puff) {
    const puffPlays = (id) => { if (puff) player.getPacketSender().sendObjectAnimation(puff, new Animation(id)); };
    later(player, JUMP_LAND_TICKS, () => {
      puffPlays(PUFF_FALL);
      anim(player, PLAYER_FALL);
    });
    later(player, JUMP_LAND_TICKS + PUFF_FALL_TICKS, () => {
      puffPlays(PUFF_RETURN);
      anim(player, -1);
      Scenes.place(player, [...CHALLENGES.memory.island, PLANE]);
      state.jump = null;
      block(player, false);
    });
  }

  function reachEnd(player) {
    if (!won(player, "memory")) set(player, VB.floorProg, 1);
    winTune(player);
    session(player).pendingReturn = "memory";
    talk(player, GUIDE, V("reaching-the-end-of-the-path"));
  }

  // ==========================================================================
  // The trees
  // ==========================================================================

  function resetTreeVars(player) {
    for (const varbit of [VB.treePlaying, VB.logcol, VB.logmultiPl, VB.treeNpcCol, VB.logmultiNpc]) set(player, varbit, 0);
  }

  function startTreeGame(player) {
    const state = session(player);
    if (state.tree?.playing || won(player, "tree")) return;
    resetTreeVars(player);
    dropDreamLogs(player);
    set(player, VB.treePlaying, 1);
    const game = { playing: true, total: 0, his: 0 };
    state.tree = game;
    const perceptive = npc(player, PERCEPTIVE);
    perceptiveTrip(player, game, perceptive, PERCEPTIVE_FIRST_DEPOSIT, PERCEPTIVE_TREES[0]);
  }

  /** The Perceptive's round to a tree and back, ending in a deposit `ticks` from now; the next one follows. */
  function perceptiveTrip(player, game, perceptive, ticks, { tree, stand, face }) {
    const on = (before, run) => {
      if (before > ticks) return;
      later(player, ticks - before, () => {
        if (session(player).tree === game && game.playing && perceptive?.isRegistered?.()) run();
      });
    };
    const walk = (...tiles) => {
      perceptive.setPositionToFace(null);
      for (const tile of tiles) Scenes.walk(perceptive, [...tile, PLANE]);
    };
    // Someone standing in his way stops his walk, so he is put on the tile his work is done from (Ours).
    const arrive = (tile) => {
      const target = Scenes.tileFor(player, [...tile, PLANE]);
      if (perceptive.getLocation().equals(target)) return;
      perceptive.getMovementQueue().reset();
      perceptive.teleportInView(target);
    };
    on(PERCEPTIVE_TO_REST, () => walk([1761, 5112], PERCEPTIVE_REST_TILE));
    on(PERCEPTIVE_TO_TREE, () => walk(stand));
    on(PERCEPTIVE_CHOP, () => {
      arrive(stand);
      Scenes.face(perceptive, face);
      anim(perceptive, 879);
      hisSound(player, perceptive, CHOP_SOUND);
    });
    on(PERCEPTIVE_FELL, () => {
      anim(perceptive, -1);
      fell(player, dreamTree(player, tree), PERCEPTIVE_STUMP_TICKS);
      walk(PERCEPTIVE_REST_TILE);
    });
    on(PERCEPTIVE_TO_PILE, () => walk([1761, 5112], PERCEPTIVE_DEPOSIT_TILE));
    on(0, () => {
      arrive(PERCEPTIVE_DEPOSIT_TILE);
      Scenes.face(perceptive, HIS_PILE);
      perceptiveDeposits(player, game, perceptive);
      if (!game.playing) return;
      const next = PERCEPTIVE_TREES[Math.floor(Math.random() * PERCEPTIVE_TREES.length)];
      perceptiveTrip(player, game, perceptive, PERCEPTIVE_DEPOSIT_TICKS, next);
    });
  }

  function hisSound(player, perceptive, id) {
    const at = perceptive.getLocation();
    player.getPacketSender().sendAreaSound(id, at.getX(), at.getY(), at.getZ(), 1, 0, HIS_SOUND_RANGE);
  }

  /** A standing dream tree in the player's copy, or null while it is a stump. */
  function dreamTree(player, [x, y]) {
    return api.core.MapObjects.getPrivateArea(player, DREAM_TREE, Scenes.tileFor(player, [x, y, PLANE])) ?? null;
  }

  function perceptiveDeposits(player, game, perceptive) {
    game.his += 2;
    perceptive?.forceChat("Dat's two more logs from dem troys.");
    anim(perceptive, DEPOSIT_ANIMATION);
    hisSound(player, perceptive, DEPOSIT_SOUND);
    player.sendMessage(`He's collected: ${game.his} logs so far!`);
    set(player, VB.treeNpcCol, game.his);
    set(player, VB.logmultiNpc, Math.min(9, game.his / 2));
    if (game.his < LOGS_TO_WIN) return;
    game.playing = false;
    session(player).tree = null;
    resetTreeVars(player);
    dropDreamLogs(player);
    talk(player, PERCEPTIVE, V("losing-the-competition"));
  }

  function chopTree(event) {
    const { player } = event;
    const state = session(player);
    const at = sourceOf(event);
    if (!at) return;
    const ours = PLAYER_TREES.some(([x, y]) => x === at.x && y === at.y);
    if (!state.tree?.playing) {
      if (!won(player, "tree")) talk(player, PERCEPTIVE, V("trying-to-cut-the-dream-tree-before-talking-to-the-ethereal-perceptive"), null);
      return;
    }
    if (!ours) {
      talk(player, PERCEPTIVE, V("during-the-competition-trying-to-chop-his-trees"));
      return;
    }
    const axe = { player, itemId: null, axe: null };
    api.emitCustomEvent("woodcutting:axe", axe);
    if (!axe.axe && !ctx.hasAnyAxe(player)) {
      player.sendMessage("You need an axe to chop down this tree.");
      return;
    }
    if (player.getInventory().getFreeSlots() === 0) {
      player.sendMessage("Your inventory is too full to hold any more logs.");
      return;
    }
    const animation = axe.axe?.animationId ?? 879;
    const tree = event.object;
    const start = player.getLocation();
    const token = {};
    state.chop = token;
    let ticks = 0;
    const swing = () => later(player, 1, () => {
      if (state.chop !== token || !state.tree?.playing || !player.getLocation().equals(start)) return;
      ticks++;
      if (ticks > CHOP_TICKS) {
        state.chop = null;
        player.getInventory().adds(DREAM_LOG, 1);
        player.sendMessage("You get some strange logs.");
        anim(player, -1);
        fell(player, tree);
        return;
      }
      anim(player, animation);
      sound(player, CHOP_SOUND);
      swing();
    });
    later(player, 1, swing);
  }

  /** The log's tree turns to a stump on the same tick and stands again `ticks` later. */
  function fell(player, tree, ticks = STUMP_TICKS) {
    if (!tree) return;
    const { GameObject, ObjectManager } = api.core;
    const stump = new GameObject(DREAM_STUMP, tree.getLocation().clone(), tree.getType(), tree.getFace(), tree.getPrivateArea());
    ObjectManager.deregister(tree, true);
    ObjectManager.register(stump, true);
    later(player, ticks, () => {
      if (tree.getPrivateArea()?.isDestroyed?.()) return;
      ObjectManager.deregister(stump, true);
      ObjectManager.register(tree, true);
    });
  }

  /** Dream logs are only worth anything in the trial they were cut in. */
  function dropDreamLogs(player) {
    const logs = player.getInventory().getAmount(DREAM_LOG);
    if (logs > 0) player.getInventory().deleteNumber(DREAM_LOG, logs);
  }

  function deposit(event) {
    const { player } = event;
    const at = sourceOf(event);
    if (!at) return;
    const state = session(player);
    if (at.x === HIS_PILE[0] && at.y === HIS_PILE[1]) {
      player.sendMessage("That's the woodcutter's pile. Why help him?");
      return;
    }
    if (at.x !== PLAYER_PILE[0] || at.y !== PLAYER_PILE[1]) return;
    const game = state.tree;
    const logs = player.getInventory().getAmount(DREAM_LOG);
    if (logs === 0) {
      player.sendMessage("You have no logs.");
      return;
    }
    if (!game?.playing) return;
    player.getInventory().deleteNumber(DREAM_LOG, logs);
    game.total += logs;
    set(player, VB.logcol, Math.min(63, game.total));
    set(player, VB.logmultiPl, Math.min(9, Math.floor(game.total / 2)));
    if (game.total < LOGS_TO_WIN) {
      player.sendMessage(`You deposited ${logs} logs, giving you ${game.total} in total.`);
      return;
    }
    game.playing = false;
    set(player, VB.treeProg, 1);
    set(player, VB.spokenCentre, 1);
    winTune(player);
    talk(player, PERCEPTIVE, V("winning-the-competition"));
  }

  // ==========================================================================
  // The fight with Me
  // ==========================================================================

  function startFight(player) {
    const current = scene(player);
    const state = session(player);
    if (!current || stageOf(player) !== S.FIGHT || state.me || state.busy) return;
    state.busy = true;
    block(player, true);
    whiteFade(player, true);
    Scenes.later(current, 3, () => {
      state.npcs.clear();
      Scenes.swap(current, ARENA_INSTANCE, ARENA_ENTRY);
      const me = Scenes.actor(current, mePlayerId(player), ME_SPAWN);
      state.me = me;
      state.battle = 0;
      set(player, VB.battlePos, 0);
      Scenes.later(current, 1, () => {
        whiteFade(player, false);
        block(player, false);
        state.busy = false;
        if (me?.isRegistered?.()) me.getCombat().attack(player);
      });
      battleTeleports(player, current, me);
      taunts(player, current, me);
    });
  }

  function taunts(player, current, me) {
    const fighting = () => session(player).me === me && me?.isRegistered?.() && me.getHitpoints?.() > 0;
    Scenes.later(current, TAUNT_TICKS, () => {
      if (!fighting()) return;
      if (Math.random() < TAUNT_CHANCE) {
        me.forceChat(ME_TAUNT);
        player.sendMessage(`Me : ${ME_TAUNT}`);
        Scenes.later(current, RETORT_TICKS, () => { if (fighting()) player.forceChat(PLAYER_RETORT); });
      }
      taunts(player, current, me);
    });
  }

  /** Me is drawn as the player's mirror: 785, or 786 for a female player. */
  function mePlayerId(player) {
    const female = player.getAppearance?.()?.isMale?.() === false || player.getAppearance?.()?.getGender?.() === 1;
    return female ? 786 : 785;
  }

  /** Every 30 ticks both are teleported to the other side of the arena (lunar_battle_pos). */
  function battleTeleports(player, current, me) {
    Scenes.later(current, BATTLE_TICKS, () => {
      const state = session(player);
      if (state.me !== me || !me?.isRegistered?.() || me.getHitpoints?.() <= 0) return;
      player.sendMessage("You've been teleported for some unknown reason...");
      player.performGraphic(new Graphic(TELEPORT_GRAPHIC, 0, 92));
      anim(player, TELEPORT_ANIMATION);
      block(player, true);
      Scenes.later(current, 3, () => {
        if (state.me !== me) return;
        state.battle++;
        const pos = ((state.battle - 1) % 2) + 1;
        set(player, VB.battlePos, Math.min(7, state.battle));
        anim(player, -1);
        Scenes.place(player, [...BATTLE_PLAYER_TILES[pos], PLANE]);
        me.performGraphic(new Graphic(TELEPORT_GRAPHIC, 0, 92));
        anim(me, TELEPORT_ANIMATION);
        Scenes.later(current, 3, () => {
          block(player, false);
          if (state.me !== me || !me.isRegistered?.()) return;
          anim(me, -1);
          me.moveTo(Scenes.tileFor(current, [...BATTLE_ME_TILES[pos], PLANE]));
          me.getCombat().attack(player);
        });
      });
      battleTeleports(player, current, me);
    });
  }

  function handleNpcDeath(event) {
    const died = event.npc;
    const id = event.npcId ?? died?.getId?.();
    if (!ME.has(id)) return;
    const player = died?.__questSceneOwner ?? (event.killer?.isPlayer?.() ? event.killer : null);
    if (!player || session(player).me !== died) return;
    meDefeated(player, died);
  }

  function meDefeated(player, me) {
    const current = scene(player);
    if (!current) return;
    const state = session(player);
    state.me = null;
    state.busy = true;
    block(player, true);
    anim(me, ME_DEATH);
    player.getPacketSender().sendSong(SILENCE_SONG).sendJingle(DREAM_JINGLE, 0);
    whiteFade(player, true);
    Scenes.later(current, 2, () => Scenes.removeActor(current, me));
    Scenes.later(current, 3, () => {
      set(player, VB.spokenCentre, 1);
      if (stageOf(player) === S.FIGHT) setStage(player, S.DEFEATED);
      Scenes.swap(current, DREAM_INSTANCE, ENTRY);
      spawnDreamNpcs(player, current);
      Scenes.later(current, 1, () => {
        anim(player, STAND_UP);
        player.getPacketSender().sendSong(CENTRE_SONG);
        whiteFade(player, false);
      });
      Scenes.later(current, 4, () => {
        block(player, false);
        state.busy = false;
      });
    });
  }

  // ==========================================================================
  // Dialogue
  // ==========================================================================

  /** Talk-to variants for the dream NPCs; null for any other NPC. */
  function selectVariant(player, npcId) {
    if (!inDream(player)) return null;
    const state = session(player);
    switch (npcId) {
      case BEING:
      case BEING_ALT:
        return selectBeing(player);
      case EXPERT:
        return state.race ? V("talking-to-the-ethereal-expert-during-the-race") : V("talking-to-the-ethereal-expert");
      case MIMIC:
        return V("talking-to-the-ethereal-mimic");
      case NUMERATOR:
        return get(player, VB.numIntro) === 1 ? V("talking-to-ethereal-numerator-after-receiving-a-sequence") : V("talking-to-the-ethereal-numerator");
      case FLUKE:
        return get(player, VB.diceCurnum) > 0 || won(player, "dice") ? V("talking-to-the-ethereal-fluke-again") : V("talking-to-the-ethereal-fluke");
      case GUIDE:
        return V("talking-to-the-ethereal-guide");
      case PERCEPTIVE:
        if (state.tree?.playing) return V("during-the-competition-talking-to-the-ethereal-perceptive-during-the-competition");
        return get(player, VB.treeIntro) === 1 ? V("talking-to-the-ethereal-perceptive-again") : V("talking-to-the-ethereal-perceptive");
      default:
        return null;
    }
  }

  /** Talk-to the Mimic while a round is on: no words, he shows the emote. */
  function handleNpcInteraction(event) {
    if (event.clickType !== 1 || event.npcId !== MIMIC || !inDream(event.player)) return false;
    const state = session(event.player);
    if (!EMOTE_ROUNDS[state.emote.loc]) return false;
    event.handled = true;
    mimicShows(event.player);
    return true;
  }

  function answerCondition(event) {
    const { player, stepId } = event;
    if (!inDream(player)) return null;
    const state = session(player);
    if (stepId === "0qwE7F") return state.platformKey === "emote";
    if (stepId === "3Cg30p") return true;
    if (ALL_DONE_CONDITIONS.has(stepId)) return allReported(player);
    for (const key of KEYS) if (CHALLENGES[key].condition === stepId) return reported(player, key);
    const round = EMOTE_ROUNDS.findIndex((entry) => entry?.condition === stepId);
    if (round > 0) return state.emote.loc === round;
    return null;
  }

  function handleChoice(event) {
    if (!pageGuard(event)) return;
    const { player, npcId, option } = event;
    if (!inDream(player)) return;
    const state = session(player);
    if (npcId === EXPERT && option === "Ok." && state.race) {
      startRace(player);
      return;
    }
    if (npcId === MIMIC && option === "Suppose I may as well have a go.") {
      state.emote.accepted = true;
      return;
    }
    if ((npcId === BEING || npcId === BEING_ALT) && option === "Of course. I'm ready." && stageOf(player) === S.FIGHT) {
      state.fightOnClose = true;
      return;
    }
    if (npcId === PERCEPTIVE && option === "Ok, let's go!") {
      state.treeArmed = true;
      return;
    }
    if (npcId === PERCEPTIVE && option === "That's ok.") {
      state.tree = null;
      resetTreeVars(player);
      dropDreamLogs(player);
      throwBack(player, "tree");
    }
  }

  function handleAction(event) {
    if (!pageGuard(event)) return;
    const { player, stepId } = event;
    if (!inDream(player)) return;
    const state = session(player);
    switch (stepId) {
      case "UGBC3o":
      case "4ew6ZW":
        event.handled = true;
        player.sendMessage(sequenceText(player));
        return;
      case "9KMyyp": // checkDice has sent this one with the round, as live does
        event.handled = true;
        return;
      case "hCGtYM":
        event.handled = true;
        player.sendMessage(String(event.text ?? "").replace("[number]", String(get(player, VB.diceCurnum))));
        return;
      case "LWBOM9":
        event.handled = true;
        state.treeArmed = false;
        player.sendMessage("Go go go!");
        startTreeGame(player);
        return;
      case "YcUAR4":
        event.handled = true;
        startRace(player);
        return;
      case "EJZ-fm":
        event.handled = true;
        return;
      default:
        break;
    }
    if (CONTINUES_BELOW.has(stepId)) {
      event.handled = true;
      event.steps = variantSteps(V("continued-conversation-with-the-ethereal-being-after-finishing-all-the-challenges"));
    }
  }

  function handleLine(event) {
    if (!pageGuard(event)) return;
    const { player, npcId } = event;
    const text = String(event.text ?? "");
    // The arrival line is said over the player's head at E+9 (enter), not when the kindling's transcript reaches it.
    if (text === "Huh? Where am I?") {
      event.skip = true;
      return;
    }
    if (!inDream(player)) return;
    const state = session(player);
    const stage = stageOf(player);
    if (text.startsWith("'It was in the age of the fifth")) {
      event.pauseTicks = 10;
      event.after = () => wake(player);
      return;
    }
    switch (npcId) {
      case BEING:
      case BEING_ALT:
        if (text === "Good point." && stage < S.BEING) setStage(player, S.BEING);
        else if (text === "Would you like to face your final challenge?" && stage === S.BEING && allReported(player)) setStage(player, S.FIGHT);
        else if (text === "Of course. I'm ready." && stage === S.FIGHT) event.after = () => { state.fightOnClose = false; startFight(player); };
        else reportLine(player, text);
        return;
      case EXPERT:
        if (text.endsWith("Now be gone!") && won(player, "race")) setReturn(event, state, "race");
        return;
      case NUMERATOR:
        if (text.startsWith("Erm, ok, I can't turn down") && get(player, VB.numIntro) !== 1) {
          set(player, VB.numIntro, 1);
          newSequence(player);
        } else if (text.includes("[sequence]")) {
          const extra = text.startsWith("So far we have") ? 1 : 0;
          event.text = text.replace("[sequence]", sequenceText(player, extra));
        } else if (text.startsWith("That's it! You've completed")) {
          const done = get(player, VB.numProg);
          event.text = text
            .replace("[number]", String(done))
            .replace("[sequence/sequences]", done === 1 ? "sequence" : "sequences")
            .replace("[number]", String(SEQUENCES_TO_WIN - done));
        } else if (text === "Off you go!" && won(player, "number")) {
          setReturn(event, state, "number");
        }
        return;
      case FLUKE:
        if (text === "Ok..." && get(player, VB.diceCurnum) === 0 && !won(player, "dice")) {
          newTarget(player);
        } else if (text.includes("[number]")) {
          event.text = text.replace("[number]", String(get(player, VB.diceCurnum)));
          if (text.startsWith("The number you want is")) npc(player, FLUKE)?.forceChat(event.text);
        } else if (text === "Ok, back you go!" && won(player, "dice")) {
          setReturn(event, state, "dice");
        }
        return;
      case MIMIC:
        if (text === "Follow!" && state.emote.accepted) {
          state.emote.accepted = false;
          event.after = () => {
            anim(npc(player, MIMIC), MIMIC_WAVE);
            later(player, 2, () => setEmoteRound(player, 1));
          };
          return;
        }
        if (text === "Ok, back you go!" && won(player, "emote")) {
          setReturn(event, state, "emote");
          return;
        }
        if (!state.emote.answered) return;
        if (text === EMOTE_ROUNDS[5].line && state.emote.loc === 5) {
          event.after = () => {
            state.emote.answered = false;
            set(player, VB.emoteLoc, 6);
            set(player, VB.emoteProg, CHALLENGES.emote.done);
            state.emote = { loc: 6, can: 1 };
          };
          return;
        }
        if (EMOTE_ROUNDS[state.emote.loc]?.line === text) {
          const next = state.emote.loc + 1;
          event.after = () => setEmoteRound(player, next);
        }
        return;
      case GUIDE:
        if (text.startsWith("Very deep!") && won(player, "memory")) setReturn(event, state, "memory");
        return;
      case PERCEPTIVE:
        if (text === "Wew ya.") set(player, VB.treeIntro, 1);
        else if (text.startsWith("We ow you gonna chop dem troys?")) giveAxe(player);
        else if (text.endsWith("Now off ya go!") && won(player, "tree")) setReturn(event, state, "tree");
        else if (text.startsWith("Ah new ya wud.")) event.after = () => throwBack(player, "tree");
        return;
      default:
    }
  }

  /** The last line of a won challenge: the throw back runs on its continue, or as soon as its chatbox goes. */
  function setReturn(event, state, key) {
    state.pendingReturn = key;
    event.after = () => throwBack(event.player, key);
  }

  function giveAxe(player) {
    if (ctx.hasAnyAxe(player) || player.getInventory().getFreeSlots() === 0) return;
    player.getInventory().adds(BRONZE_AXE, 1);
  }

  // ==========================================================================
  // Objects, equipment, logins
  // ==========================================================================

  /** A dream loc's op: only inside the player's own dream, otherwise the loc is left to other content. */
  function inDreamOnly(run) {
    return (event) => {
      if (!event.player || !inDream(event.player)) return false;
      run(event);
      return true;
    };
  }

  function readMyLife(event) {
    const { player } = event;
    talk(player, BEING, V("reading-my-life"), null);
  }

  /**
   * Wiki (Quick guide): "You cannot equip any different equipment when fighting Me". Equipping swaps the worn
   * piece off, so it is refused as Remove is (the recording has no refusal for equipping).
   */
  function canEquip(event) {
    canUnequip(event);
  }

  function canUnequip(event) {
    if (!event.player || !inDream(event.player)) return;
    event.allow = false;
    talk(event.player, BEING, V("trying-to-unequip-lunar-items-while-in-the-dream-world"), null);
  }

  function syncVarbits(player) {
    const sender = player.getPacketSender();
    const values = vars(player);
    for (const [varbit, value] of Object.entries(values)) sender.sendVarbit(Number(varbit), value | 0);
  }

  /** Live clears the dream's varps when the quest completes (824 keeps only its 512, 825-828 go to 0). */
  function clearVars(player) {
    const values = vars(player);
    player.setAttribute(VARS_ATTRIBUTE, {});
    for (const varbit of Object.keys(values)) player.getPacketSender().sendVarbit(Number(varbit), 0);
  }

  /** Saves from before the live varbits: {key: {done, reported}} becomes each challenge's progress varbit. */
  function migrate(player) {
    const legacy = player.getAttribute(ctx.legacyChallengesAttribute);
    if (!legacy || typeof legacy !== "object") return;
    for (const key of KEYS) {
      const entry = legacy[key === "number" ? "number" : key];
      if (!entry?.done || won(player, key)) continue;
      set(player, CHALLENGES[key].prog, entry.reported ? CHALLENGES[key].reported : CHALLENGES[key].done);
    }
    player.setAttribute(ctx.legacyChallengesAttribute, null);
  }

  function handleLogin(player) {
    migrate(player);
    syncVarbits(player);
  }

  /** Wiki (Ironman Mode, Hardcore Ironman): a death in the Dream World during Lunar Diplomacy is a safe one, so nothing is lost. */
  function keepItemsOnDeath(event) {
    if (inDream(event.player)) event.shouldDrop = false;
  }

  /** Wiki (Group Ironman Mode, Hardcore Worlds): it still costs a Hardcore group a life, and counts on a Hardcore World. */
  function dangerousToGroups(death) {
    if (inDream(death.player)) death.groupDangerous = true;
  }

  function reset(player) {
    if (inDream(player)) Scenes.end(player, false);
    clearVars(player);
    sessions.delete(player);
  }

  api.persistAttribute(VARS_ATTRIBUTE, null);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("player:emote", handleEmote);
  api.onNpcInteraction(handleNpcInteraction);
  api.onObjectInteraction("My life", { Read: inDreamOnly(readMyLife) });
  api.onObjectInteraction("Platform", { "Step-on": inDreamOnly(stepPlatform) });
  api.onObjectInteraction("Hurdle", { "Jump-over": inDreamOnly(jumpHurdle) });
  for (const digit of DIGIT_NAMES) api.onObjectInteraction(digit, { Press: inDreamOnly(pressButton) });
  api.onObjectInteraction("Dice", { Roll: inDreamOnly(rollDie) });
  api.onObjectInteraction("Dream puff", { "Jump-to": inDreamOnly(jumpTo) });
  api.onObjectInteraction("Platform edge", { "Jump-to": inDreamOnly(jumpTo) });
  api.onObjectInteraction("Dream tree", { Chop: inDreamOnly(chopTree) });
  api.onObjectInteraction("Log pile", { Deposit: inDreamOnly(deposit) });
  api.onObjectRoute(routeJump);
  silenceEscapes(api, inDream);
  api.onShouldDropItemsOnDeath(keepItemsOnDeath);
  api.onCustomEvent("player:death-dangerous", dangerousToGroups);
  api.onCanEquip(canEquip);
  api.onCanUnequip(canUnequip);
  api.onNpcDeath(handleNpcDeath);

  return {
    enter,
    inDream,
    selectVariant,
    answerCondition,
    allWon,
    allReported,
    syncVarbits,
    clearVars,
    handleLogin,
    reset,
    spokenCentre: (player) => get(player, VB.spokenCentre),
  };
}

module.exports = { createLunarDream, refuseTeleport, silenceEscapes, CHALLENGES, SEQUENCES, FLOOR_PATHS, DICE_FLIPPED };
