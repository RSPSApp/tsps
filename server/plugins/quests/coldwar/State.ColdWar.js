/**
 * Cold War: the live stage values (varbit 3293 peng_quest, varp 968) and the quest's other varbits, as the user's
 * revision 243.1 capture (ColdWar.bin) moves them; each stage's comment names what sets it and the capture tick.
 *
 * The other varbits (cache varbit definitions, gamevals from the capture):
 *   3294 peng_multi_hide       the bird hide: 0 snow patch, 1 structure (t304), 2 covered (t387), 3 destroyed (t1124)
 *   3295 peng_farmer           Fred: set when the player told the sheep he is an enemy (ours: the capture warned him)
 *   3296 peng_dwarf_fly        the zoo penguin heard about the cannon (Between a Rock..., t1480)
 *   3297 peng_balloon_fly      ... and the balloon (Enlightened Journey, t1482)
 *   3298 peng_multi_larry      Larry stands at the Lumbridge sheep field: 1 from stage 45 (t1490) to 100 (t2675)
 *   3299 peng_multi_kgp        the outpost guards: 1 from stage 70 (t2237), 2 after the bards (t3410), 0 at the end
 *   3300-3302 peng_emote_1-3   the greeting's three moves, as penguin emote buttons 1-8 (t420)
 *   3303 peng_emote_chat       the emote tab answers a penguin (t1450)
 *   3304 peng_teleport_check   Larry's teleports (not read here)
 *   3305 peng_agility_state    the Penguin Agility lap: 0-3 (Course.ColdWar.js)
 *   3306 peng_transmog         in the penguin suit
 *   3307 peng_emote_check      greeting moves right so far, 0-3
 *   3308 peng_doing_greeting   a greeting is under way
 *   3309 peng_chat_check       Larry's suit story told (t1345), and the Charos ring's persuasion (t1885)
 *   3310 peng_pong_chat        Ping and Pong asked for the instruments (t3199), 0 at the end
 */
const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 5, // Larry's "Start the Cold War quest?" Yes. (t212)
  HIDE_BUILT: 10, // the spade finishes the hide (t387)
  OBSERVED: 15, // the observation scene ends (t433)
  PLAN: 20, // Larry's "We can't discuss it here..." (t506)
  BOOK: 25, // Larry hands over the clockwork book (t555)
  SUIT_SHOWN: 30, // "Yes, I have it." with the suit; the hide is destroyed (t1124)
  ZOO_TEST: 35, // Larry's offer at the destroyed hide, either answer (t1166)
  ZOO_GREETED: 40, // the zoo penguin's greeting done (t1473)
  ZOO_REPORT: 45, // the zoo penguin's report (t1490)
  SHEEP_GREETED: 50, // the sheep's greeting done (t1715)
  PHRASE: 55, // the zoo penguin tells the phrase (t1885)
  SHEEP_TASK: 60, // "Do not trust the walrus." to the sheep (t1992)
  FRED: 65, // Fred bullied or warned (t2074)
  OUTPOST_KNOWN: 70, // the sheep's report and the outpost's place (t2237)
  ID_NEEDED: 75, // the guard's "No ID, no entry!" (t2462)
  NOODLE: 80, // Noodle asks for the tar and feathers (t2493)
  ID: 85, // Noodle's ID and fake report (t2519)
  ENTRY: 90, // the guard's "All right, you can go in..." (t2541)
  DEBRIEFED: 95, // the three reports handed in (t2662)
  PHYSICAL: 100, // "...an agility course..." (t2675)
  COURSE_DONE: 105, // the Agility Instructor's "Well done soldier!" (t3046)
  ARMY_REPORTED: 110, // Larry hears about the army (t3105)
  BARDS: 115, // Ping and Pong want instruments (t3199)
  BARDS_PLAYED: 120, // the bards' song (t3365)
  CAUGHT: 125, // Pescaling Pax's scene ends in the Icelords' pen (t3479)
  ICELORD_KILLED: 130, // the first Icelord dies (t3532); the crack (21157) shows from here
  COMPLETE: 135, // the last scene (t3630); the cache quest row's endstate
});

const VARP_STAGE = 968;
const VARBIT = Object.freeze({
  STAGE: 3293, HIDE: 3294, FARMER: 3295, DWARF_FLY: 3296, BALLOON_FLY: 3297, LARRY: 3298, KGP: 3299,
  EMOTE_1: 3300, EMOTE_2: 3301, EMOTE_3: 3302, EMOTE_CHAT: 3303, TELEPORT_CHECK: 3304, AGILITY: 3305,
  TRANSMOG: 3306, EMOTE_CHECK: 3307, DOING_GREETING: 3308, CHAT_CHECK: 3309, PONG_CHAT: 3310,
});

const ATTRIBUTE = Object.freeze({
  HIDE: "cold-war:hide",
  FARMER: "cold-war:farmer", // 1 warned, 2 told the sheep Fred is an enemy (ours: kept from the old plugin)
  GREETING: "cold-war:greeting", // "a,b,c": emote button ids 1-8
  FLIGHTS: "cold-war:flights", // bit 0 the cannon, bit 1 the balloon
  KGP: "cold-war:kgp",
  PONG_CHAT: "cold-war:pong-chat",
  SUIT_TOLD: "cold-war:suit-told",
  PHRASE_ASKED: "cold-war:phrase-asked",
  ICELORD_KILLS: "cold-war:icelord-kills",
  LAPS: "cold-war:penguin-laps",
  SAVE_VERSION: "cold-war:save-version",
});
/** 2: live stage values. Saves without it hold the stages 1-29 this plugin used before (one-time migration). */
const SAVE_VERSION = 2;

/** The old plugin's stages 0-29 (130 and 135 kept their values), by index, as live values. */
const LEGACY_STAGES = [0, STAGE.STARTED, STAGE.STARTED, STAGE.STARTED, STAGE.HIDE_BUILT, STAGE.OBSERVED, STAGE.BOOK,
  STAGE.BOOK, STAGE.SUIT_SHOWN, STAGE.ZOO_TEST, STAGE.ZOO_REPORT, STAGE.ZOO_REPORT, STAGE.SHEEP_GREETED,
  STAGE.SHEEP_GREETED, STAGE.PHRASE, STAGE.SHEEP_TASK, STAGE.FRED, STAGE.OUTPOST_KNOWN, STAGE.OUTPOST_KNOWN,
  STAGE.ID_NEEDED, STAGE.NOODLE, STAGE.ID, STAGE.ENTRY, STAGE.PHYSICAL, STAGE.COURSE_DONE, STAGE.ARMY_REPORTED,
  STAGE.BARDS, STAGE.BARDS, STAGE.BARDS_PLAYED, STAGE.CAUGHT];
const LEGACY = Object.freeze({
  HIDE: "quest.cold_war.hide",
  FARMER: "quest.cold_war.farmer",
  GREETING: "quest.cold_war.greeting",
  GREETING_PROGRESS: "quest.cold_war.greeting-progress",
  SUIT: "quest.cold_war.in-suit",
  SUIT_EVER: "quest.cold_war.suit-worn",
  OBSERVED_TALKED: "quest.cold_war.observed-talked",
  PHRASE_ATTEMPTED: "quest.cold_war.phrase-attempted",
  ZOO_GREETED: "quest.cold_war.zoo-greeted",
  SHEEP_GREETED: "quest.cold_war.sheep-greeted",
  KGP_GREETED: "quest.cold_war.kgp-greeted",
  NOODLE_ASKED: "quest.cold_war.noodle-asked",
  KGP: "quest.cold_war.kgp",
  DWARF_FLY: "quest.cold_war.dwarf-fly",
  BALLOON_FLY: "quest.cold_war.balloon-fly",
  ICELORD_KILLS: "quest.cold_war.icelord-kills",
});

function createState(api, quest) {
  const getStage = (player) => quest().getStage(player);
  const number = (player, key) => Number(player.getAttribute(key)) || 0;

  let setting = false;
  function setStage(player, value) {
    if (getStage(player) !== value) {
      setting = true;
      try { quest().setStage(player, value); } finally { setting = false; }
    }
    sync(player);
  }

  /** Only forward: a handler that fires again on a replayed line never takes the quest back. */
  function advance(player, from, to) {
    const stage = getStage(player);
    if (stage >= from && stage < to) setStage(player, to);
  }

  function varbit(player, id, value) {
    player.getPacketSender().sendVarbit(id, value | 0);
  }

  function hide(player) { return number(player, ATTRIBUTE.HIDE); }
  function setHide(player, value) {
    player.setAttribute(ATTRIBUTE.HIDE, value | 0);
    varbit(player, VARBIT.HIDE, value);
  }

  function kgp(player) { return number(player, ATTRIBUTE.KGP); }
  function setKgp(player, value) {
    player.setAttribute(ATTRIBUTE.KGP, value | 0);
    varbit(player, VARBIT.KGP, value);
  }

  function farmer(player) { return number(player, ATTRIBUTE.FARMER); }
  function setFarmer(player, value) {
    player.setAttribute(ATTRIBUTE.FARMER, value | 0);
    varbit(player, VARBIT.FARMER, value === 2 ? 1 : 0);
  }

  function flights(player) { return number(player, ATTRIBUTE.FLIGHTS); }
  function addFlight(player, bit) {
    player.setAttribute(ATTRIBUTE.FLIGHTS, flights(player) | bit);
    varbit(player, bit === 1 ? VARBIT.DWARF_FLY : VARBIT.BALLOON_FLY, 1);
  }

  function flag(player, key, id, on) {
    player.setAttribute(key, on ? 1 : 0);
    if (id != null) varbit(player, id, on ? 1 : 0);
  }
  const suitTold = (player) => number(player, ATTRIBUTE.SUIT_TOLD) === 1;
  const setSuitTold = (player, on) => flag(player, ATTRIBUTE.SUIT_TOLD, VARBIT.CHAT_CHECK, on);
  const pongChat = (player) => number(player, ATTRIBUTE.PONG_CHAT) === 1;
  const setPongChat = (player, on) => flag(player, ATTRIBUTE.PONG_CHAT, VARBIT.PONG_CHAT, on);
  const phraseAsked = (player) => number(player, ATTRIBUTE.PHRASE_ASKED) === 1;
  const setPhraseAsked = (player, on) => flag(player, ATTRIBUTE.PHRASE_ASKED, null, on);

  /** The greeting's three emote button ids, made once (live sets them as the observation scene's penguins meet). */
  function greeting(player) {
    const parts = String(player.getAttribute(ATTRIBUTE.GREETING) ?? "").split(",").map(Number);
    return parts.length === 3 && parts.every((id) => Number.isInteger(id) && id >= 1 && id <= 8) ? parts : null;
  }
  function ensureGreeting(player) {
    let moves = greeting(player);
    if (!moves) {
      moves = [0, 1, 2].map(() => 1 + Math.floor(Math.random() * 8));
      player.setAttribute(ATTRIBUTE.GREETING, moves.join(","));
    }
    varbit(player, VARBIT.EMOTE_1, moves[0]);
    varbit(player, VARBIT.EMOTE_2, moves[1]);
    varbit(player, VARBIT.EMOTE_3, moves[2]);
    return moves;
  }

  /** The guard has left the booth once the bards have played: also for a song cut short by a logout or a crash. */
  function guardGone(player) {
    const stage = getStage(player);
    if (stage >= STAGE.BARDS_PLAYED && stage < STAGE.COMPLETE && kgp(player) !== 2) setKgp(player, 2);
  }

  const larryAtFarm = (stage) => stage >= STAGE.ZOO_REPORT && stage < STAGE.PHYSICAL;

  function sync(player) {
    const stage = getStage(player);
    varbit(player, VARBIT.HIDE, hide(player));
    varbit(player, VARBIT.FARMER, farmer(player) === 2 ? 1 : 0);
    varbit(player, VARBIT.DWARF_FLY, flights(player) & 1);
    varbit(player, VARBIT.BALLOON_FLY, (flights(player) >> 1) & 1);
    varbit(player, VARBIT.LARRY, larryAtFarm(stage) ? 1 : 0);
    varbit(player, VARBIT.KGP, kgp(player));
    const moves = greeting(player) ?? [0, 0, 0];
    varbit(player, VARBIT.EMOTE_1, moves[0]);
    varbit(player, VARBIT.EMOTE_2, moves[1]);
    varbit(player, VARBIT.EMOTE_3, moves[2]);
    varbit(player, VARBIT.CHAT_CHECK, suitTold(player) ? 1 : 0);
    varbit(player, VARBIT.PONG_CHAT, pongChat(player) ? 1 : 0);
  }

  /**
   * What the other varbits hold by a stage reached without playing it (::quest, a quest pack): the hide, the guards
   * and the bards. Keeps what the player did themselves.
   */
  function implied(player, stage) {
    if (stage >= STAGE.SUIT_SHOWN) setHide(player, 3);
    else if (stage >= STAGE.HIDE_BUILT) setHide(player, 2);
    if (stage >= STAGE.OBSERVED) ensureGreeting(player);
    if (stage >= STAGE.COMPLETE) setKgp(player, 0);
    else if (stage >= STAGE.BARDS_PLAYED) setKgp(player, 2);
    else if (stage >= STAGE.OUTPOST_KNOWN) setKgp(player, 1);
    if (stage >= STAGE.COMPLETE) setPongChat(player, false);
    else if (stage >= STAGE.BARDS) setPongChat(player, true);
  }

  /**
   * Once per save: a save from before the live values holds the old stage; map it and the old attributes (the hide,
   * Fred, the flights, the guards, the Icelord kills) to the live stage and attributes.
   */
  function migrate(player) {
    if (number(player, ATTRIBUTE.SAVE_VERSION) >= SAVE_VERSION) return false;
    player.setAttribute(ATTRIBUTE.SAVE_VERSION, SAVE_VERSION);
    const old = getStage(player);
    const legacy = (key) => player.getAttribute(key);
    const clear = () => { for (const key of Object.values(LEGACY)) player.setAttribute(key, undefined); };
    if (old <= 0) {
      clear();
      return false;
    }
    let stage = old >= STAGE.ICELORD_KILLED ? old : LEGACY_STAGES[old] ?? STAGE.STARTED;
    if (old === 9 && legacy(LEGACY.ZOO_GREETED) === true) stage = STAGE.ZOO_GREETED;
    if (old === 18 && legacy(LEGACY.KGP_GREETED) === true) stage = STAGE.ID_NEEDED;
    player.setAttribute(ATTRIBUTE.HIDE, Number(legacy(LEGACY.HIDE)) || 0);
    player.setAttribute(ATTRIBUTE.FARMER, Number(legacy(LEGACY.FARMER)) || 0);
    player.setAttribute(ATTRIBUTE.FLIGHTS, (legacy(LEGACY.DWARF_FLY) === true ? 1 : 0) | (legacy(LEGACY.BALLOON_FLY) === true ? 2 : 0));
    player.setAttribute(ATTRIBUTE.ICELORD_KILLS, Number(legacy(LEGACY.ICELORD_KILLS)) || 0);
    player.setAttribute(ATTRIBUTE.PHRASE_ASKED, legacy(LEGACY.PHRASE_ATTEMPTED) === true ? 1 : 0);
    // The old greeting indexed another emote list; a new one is drawn.
    player.setAttribute(ATTRIBUTE.GREETING, undefined);
    clear();
    // Straight to the attribute: the migration is not a quest event (no stage-changed listeners).
    player.setAttribute(`quest.${quest().key}.stage`, stage);
    player.getPacketSender().sendVarbit(VARBIT.STAGE, stage);
    implied(player, stage);
    sync(player);
    return true;
  }

  return {
    getStage, setStage, setting: () => setting, advance, varbit, hide, setHide, kgp, setKgp, farmer, setFarmer, flights, addFlight,
    suitTold, setSuitTold, pongChat, setPongChat, phraseAsked, setPhraseAsked, greeting, ensureGreeting,
    guardGone, larryAtFarm, sync, implied, migrate,
  };
}

module.exports = { createState, STAGE, VARP_STAGE, VARBIT, ATTRIBUTE, SAVE_VERSION, LEGACY_STAGES, LEGACY };
