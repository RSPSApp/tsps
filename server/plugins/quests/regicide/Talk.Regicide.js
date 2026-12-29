/**
 * Regicide: its conversations. The words are the dump's ("Regicide", aligned with the user's rev 243.1
 * capture by osrsreboxed-db; "Koftik" and "Tyras guard" for their own pages). This unit picks the variant for
 * each NPC by stage, answers the prose conditions and runs what a conversation does when the capture does it:
 *
 * - King Lathas: stage 2 and the start message as "Very well. Anything else I should know?" shows (t211). The
 *   start reached from Underground Pass's ending ("Start the Regicide quest?" there) plays the same branch.
 *   At the end the scroll goes as "Anyway, I'll send word..." shows (t4830) and the quest completes as it is
 *   continued (t4835).
 * - Koftik in Iban's temple: the stew and two bread with regicide_koftik_food and the objectbox_double (t997);
 *   after that his own page's "inside Iban's temple" lines (t1012).
 * - Essyllt: stage 3 as her last line is continued (t1112). Idris's scene is Isafdar's.
 * - Lord Iorwerth: stage 4 as "You'll find him at Tyras's old camp" shows (t1286); the pendant with its box
 *   (t1474) and taken as his "how goes your search" shows at stage 10 (t2198); the book and stage 11 with its
 *   box (t2235); each ingredient answer sets its regicide_*_chat varbit as it shows (t2270-t2345); the scroll
 *   and stage 13 with its box (t4622).
 * - The Elf Tracker: stage 5 on "As I was saying..." (t1385), 6 on "I tell you what" (t1614) and 8 on "These
 *   forests aren't always as dense" (t1660), each as it shows.
 * - The Chemist: regicide_chemist_chat as "You'll also need plenty of coal" shows (t2599).
 * - The catapult guard: the rabbit goes behind a fade once his "You cooked me a rabbit!" is continued
 *   (t4405-t4409); Catapult runs it.
 * - Arianwyn: Iorwerth's message (kings_letter_v2, 463) opens after "You show the message to the elf" and the
 *   conversation carries on when it is closed (t4723-t4736); stage 14 as "Deliver your message" shows (t4770).
 * - Every captured line carries the chathead animation live sent with it (data/lines.json) and the head of the
 *   speaker (if_setnpchead kinglathas 9228, lord_iorwerth 638, regicide_old_camp_tracker 889, ...).
 * - Iorwerth's first ingredients menu shows three options and "More options..." (t2261); later ones leave out
 *   the option just asked (t2275-t2348).
 *
 * Wiki only (not capture-verified): the King's Messenger (the recording begins at stage 1), Lathas's "No." and
 * "again" lines, the tracker before Iorwerth, the lost pendant/book/scroll replacements and their full-pack
 * boxes, Iorwerth before the bomb is used and after the report, the guards' and Hining's lines after Tyras, the
 * Chemist's lamp and impling-jar topics (his own page), the guard by the tent.
 *
 * Ours (no capture, no Wiki): the start requirement messages; the second page of Iorwerth's paged menu (the
 * three options left, no way back); the messenger walks up beside the player at login.
 *
 * Ours: every talk ends when its player is taken out of it (a teleport, a death, a forced move) or when another chatbox, a
 * window, a make menu or a prompt opens over it, and what was still open leads to nothing. No public recording leaves one
 * that way. The quest plays its talks itself for that (`play`, `talkTo`), through Guard.Regicide.js.
 */
const { staying } = require("../../world/Landing");
const { ownsAnywhere } = require("../OwnedItems.Quests");
const LINES = require("./data/lines.json").lines;

const V = Object.freeze({
  MESSENGER: "starting-off-message-from-the-king",
  LATHAS_START: "starting-off-talking-to-king-lathas",
  LATHAS_AGAIN: "starting-off-talking-to-lathas-again",
  KOFTIK: "starting-off-talking-to-koftik-in-iban-s-temple",
  ELVES: "entering-isafdar-encountering-idris-morvran-and-essyllt",
  TRACKER_BEFORE: "entering-isafdar-talking-to-the-elf-tracker-before-iorwerth",
  TRACKER_BEFORE_AGAIN: "entering-isafdar-talking-to-the-elf-tracker-before-iorwerth-talking-to-the-elf-tracker-again",
  IORWERTH_FIRST: "entering-isafdar-speaking-with-lord-iorwerth",
  IORWERTH_AGAIN: "entering-isafdar-talking-to-iorwerth-again",
  TRACKER_REFUSES: "tracking-tyras-camp-speaking-with-the-elf-tracker",
  IORWERTH_PENDANT: "tracking-tyras-camp-speaking-with-lord-iorwerth-again",
  TRACKER_PENDANT: "tracking-tyras-camp-returning-to-the-elf-tracker",
  IORWERTH_SEARCH: "tracking-tyras-camp-speaking-with-lord-iorwerth-again-2",
  TRACKER_BEFORE_TRACKS: "tracking-tyras-camp-speaking-with-the-elf-tracker-again-before-finding-the-tracks",
  FOOTPRINTS: "tracking-tyras-camp-finding-the-tracks",
  TRACKER_AFTER_TRACKS: "tracking-tyras-camp-speaking-with-the-elf-tracker-again-after-finding-the-tracks",
  TRACKER_CAMP: "tracking-tyras-camp-returning-to-the-elf-tracker-after-finding-the-camp",
  GUARD_FIGHT: "tracking-tyras-camp-fighting-the-tyras-guard",
  HINING: "tracking-tyras-camp-talking-to-general-hining",
  CAMP_GUARD_QUEST: "tracking-tyras-camp-talking-to-a-tyras-guard-in-the-camp-during-the-quest",
  TENT_GUARD: "tracking-tyras-camp-talking-to-the-guard-outside-king-tyras-s-tent",
  TENT_ENTER: "tracking-tyras-camp-trying-to-enter-king-tyras-s-tent",
  IORWERTH_BOOK: "making-a-bomb-speaking-with-lord-iorwerth",
  IORWERTH_LOST_BOOK: "making-a-bomb-losing-the-book",
  IORWERTH_UNREAD: "making-a-bomb-speaking-with-lord-iorwerth-before-reading-the-book",
  IORWERTH_INGREDIENTS: "making-a-bomb-speaking-with-lord-iorwerth-about-ingredients",
  CHEMIST: "making-a-bomb-speaking-with-the-chemist",
  IORWERTH_BOMB: "committing-regicide-returning-to-lord-iorwerth-before-using-the-bomb",
  CATAPULT_REFUSED: "committing-regicide-trying-to-use-the-catapult-before-distracting-the-guard",
  RABBIT: "committing-regicide-using-a-cooked-rabbit-on-the-guard",
  BRIBE: "committing-regicide-bribing-the-guard",
  AFTER_CATAPULT_GUARD: "committing-regicide-talking-to-tyras-forces-after-killing-him-talking-to-the-catapult-guard",
  AFTER_CAMP_GUARD: "committing-regicide-talking-to-tyras-forces-after-killing-him-talking-to-a-tyras-guard-in-the-camp",
  AFTER_HINING: "committing-regicide-talking-to-tyras-forces-after-killing-him-talking-to-general-hining",
  TRACKER_AFTER: "committing-regicide-talking-to-the-elf-tracker",
  IORWERTH_REPORT: "committing-regicide-reporting-to-lord-iorwerth",
  IORWERTH_LOST_SCROLL: "committing-regicide-losing-the-scroll",
  IORWERTH_AFTER: "committing-regicide-talking-to-lord-iorwerth-again",
  ARIANWYN: "reporting-to-king-lathas-meeting-arianwyn",
  LATHAS_END: "reporting-to-king-lathas-speaking-with-king-lathas",
});

/** Step ids of the dump (they hash the step, so stay put across regeneration). */
const STEP = Object.freeze({
  MESSENGER_SCROLL: "oJUE-4",
  KOFTIK_FOOD: "7F7cHs",
  IDRIS_KILLED: "Ru0gbO",
  PENDANT_FULL: "Qdws2-", PENDANT_ROOM: "WBg5U8", PENDANT_REFUSED: "EXKp8h", PENDANT_GIVEN: "Yq0Mj5",
  SHOW_PENDANT: "cZHYin",
  FOOTPRINTS: "YP6KIU",
  BOOK_FULL: "rvcRU9", BOOK_ROOM: "4mU6yd", BOOK_REFUSED: "Gwjjc1", BOOK_GIVEN: "YFImo8",
  LOST_BOOK_FULL: "fxR4cJ", LOST_BOOK_ROOM: "0Xdj57", LOST_BOOK_REFUSED: "sE0JJj", LOST_BOOK_GIVEN: "GhpQNp",
  NO_RABBIT: "S7zt9a", RABBIT: "lv8Qfz",
  SCROLL_FULL: "2ZndI0", SCROLL_ROOM: "oX62Le", SCROLL_REFUSED: "i37agP", SCROLL_GIVEN: "iCbSyT",
  LOST_SCROLL_FULL: "tZictb", LOST_SCROLL_ROOM: "kxWto5", LOST_SCROLL_REFUSED: "YAF15j", LOST_SCROLL_GIVEN: "YGAr_i",
  SHOW_MESSAGE: "cadgHq", OPENS_MESSAGE: "qubLuH",
  NO_PROOF: "5JsTCQ", PROOF: "7iVduK", HAND_OVER: "HgxCWD",
});

const KOFTIK_PAGE = "Koftik";
const KOFTIK_AFTER = "after-underground-pass-after-underground-pass-inside-iban-s-temple";
const GUARD_PAGE = "Tyras guard";
const GUARD_IN_CAMP = "standard-dialogue-in-tyras-camp";
const LATHAS_PAGE = "King Lathas";
// Transcript:King Lathas, "After Regicide": in full mourner gear he tells the player off. Gas mask, top, trousers,
// gloves, boots and cloak (the outfit Song of the Elves also checks).
const LATHAS_AFTER = "after-regicide-while-not-wearing-full-mourner-gear";
const LATHAS_AFTER_MOURNER = "after-regicide-while-wearing-full-mourner-gear";
const MOURNER_GEAR = [1506, 6065, 6067, 6068, 6069, 6070];
const CHEMIST_PAGE = "Chemist";
const CHEMIST_OWN = "standard-dialogue";
const START_HOOK = "quest:regicide:start";

/** Iorwerth's message (kings_letter_v2 463, t4723). */
const LETTER = Object.freeze({
  INTERFACE: 463, TEXT: 1, SIGNATURE: 2,
  text: "King Lathas<br>Your agent did well. We are a step closer to welcoming the Dark Lord into this realm. You will yet live to see Camelot crushed under foot.",
  signature: "Lord Iorwerth",
});

function register(api, common) {
  const { questStartMessage, loadTranscripts, getRegisteredQuests } = require("../QuestRuntime");
  const { settleAtShutdown } = require("../QuestShutdown");
  const { PAGE, STAGE, NPC, ITEM } = common;
  const { Skill } = api.core;

  // ---- who is who ------------------------------------------------------------------------------
  /** Base ids (what the client clicks) and the shown forms the dialogue index also names. */
  const IDS = Object.freeze({
    LATHAS: [NPC.LATHAS, 9005, 8046, 8842, 8843, 11022],
    MESSENGER: [3439],
    KOFTIK: [NPC.KOFTIK],
    IDRIS: [NPC.IDRIS], MORVRAN: [NPC.MORVRAN, 8869, 8870, 9149], ESSYLLT: [NPC.ESSYLLT, 8847, 8871, 8872, 8950, 9016, 9249],
    IORWERTH: [NPC.IORWERTH, 8758, 8873, 8874, 8875, 8876],
    TRACKER: [NPC.TRACKER, 8761],
    HINING: [NPC.HINING, 8944],
    TENT_GUARD: [NPC.TENT_GUARD],
    CAMP_GUARDS: [NPC.TYRAS_GUARD, NPC.CAMP_GUARD],
    LAZY_GUARD: [NPC.LAZY_GUARD, 8762],
    CHEMIST: [NPC.CHEMIST],
    QUARTERMASTER: [NPC.QUARTERMASTER],
    ARIANWYN: [NPC.ARIANWYN, 8865, 8866, 8867, 8868, 9014, 9248],
  });
  const GROUP = new Map();
  for (const [name, ids] of Object.entries(IDS)) for (const id of ids) GROUP.set(id, name);
  /** The head live sends for each speaker (if_setnpchead in the capture). */
  const HEAD = Object.freeze({
    "King Lathas": NPC.LATHAS, Koftik: NPC.KOFTIK, Idris: NPC.IDRIS, Morvran: NPC.MORVRAN, Essyllt: NPC.ESSYLLT,
    "Lord Iorwerth": NPC.IORWERTH, "Elf Tracker": NPC.TRACKER, "General Hining": NPC.HINING, Chemist: NPC.CHEMIST,
    Arianwyn: NPC.ARIANWYN, "King's Messenger": 3439,
  });

  const stage = (player) => common.stage(player);
  const otherQuest = (key) => getRegisteredQuests().find((entry) => entry.key === key);
  const undergroundPassDone = (player) => otherQuest("underground_pass")?.isComplete?.(player) === true;
  const ownsBomb = (player) => common.owns(player, ITEM.BOMB) || common.owns(player, ITEM.BOMB_FUSED);
  /** Iorwerth replaces what is lost, not what is only out of the pack: banked, on the ground, in a grave or at Death's Office. */
  const lost = (player, itemId) => !ownsAnywhere(api, player, itemId);
  /** The tracker's "Leave me be" after his first refusal (no varbit holds it; this login only). */
  const trackerRefused = new WeakSet();
  const regicide = (variant) => ({ page: PAGE, variant });
  const { guard } = common;

  // ---- dump helpers ----------------------------------------------------------------------------
  function steps(variant, page = PAGE) {
    const found = loadTranscripts(api)?.[page]?.variants?.[variant];
    if (!Array.isArray(found)) throw new Error(`${page}: no "${variant}" transcript`);
    return found;
  }
  function flat(list, out = []) {
    for (const step of list ?? []) {
      out.push(step);
      flat(step.steps, out);
      for (const option of step.options ?? []) flat(option.steps, out);
    }
    return out;
  }
  const lineOf = (variant, match) => {
    const step = flat(steps(variant)).find((entry) => (entry.type === "line" || typeof entry.player === "string")
      && match.test(entry.player ?? entry.text));
    if (!step) throw new Error(`${PAGE}: no line ${match} in "${variant}"`);
    return step.player ?? step.text;
  };
  const optionSteps = (variant, prompt, text, page = PAGE) => {
    const menu = flat(steps(variant, page)).find((entry) => entry.type === "choice" && (prompt == null || entry.prompt === prompt));
    return menu?.options?.find((option) => option.text === text)?.steps ?? [];
  };

  // ---- variants ------------------------------------------------------------------------------
  function lathas(player) {
    const s = stage(player);
    if (s === STAGE.MESSAGE) return regicide(V.LATHAS_START);
    if (s >= STAGE.STARTED && s < STAGE.SCROLL) return regicide(V.LATHAS_AGAIN);
    // Wiki (Regicide, Trivia): a player who avoided Arianwyn finds the king too busy and is told to come back later.
    if (s === STAGE.SCROLL) return { page: LATHAS_PAGE, variant: "standard-dialogue" };
    if (s === STAGE.ARIANWYN) return regicide(V.LATHAS_END);
    if (s >= STAGE.COMPLETE) {
      const mourner = MOURNER_GEAR.every((id) => common.wearing(player, id));
      return { page: LATHAS_PAGE, variant: mourner ? LATHAS_AFTER_MOURNER : LATHAS_AFTER };
    }
    return null;
  }
  function iorwerth(player) {
    const s = stage(player);
    switch (s) {
      case STAGE.SCOUTS: return regicide(V.IORWERTH_FIRST);
      case STAGE.IORWERTH: return regicide(V.IORWERTH_AGAIN);
      // Ours: with the pendant still theirs he sends the player back to the tracker, as before the refusal.
      case STAGE.TRACKER_REFUSED: return regicide(lost(player, ITEM.PENDANT) ? V.IORWERTH_PENDANT : V.IORWERTH_AGAIN);
      case STAGE.PENDANT_SHOWN: case STAGE.FOOTPRINTS: case STAGE.FOREST: case STAGE.GUARD:
        return regicide(V.IORWERTH_SEARCH);
      case STAGE.CAMP: return regicide(V.IORWERTH_BOOK);
      case STAGE.BOOK:
        if (ownsBomb(player)) return regicide(V.IORWERTH_BOMB);
        if (lost(player, ITEM.BOOK)) return regicide(V.IORWERTH_LOST_BOOK);
        return regicide(common.flag(player, "READ_BOOK") ? V.IORWERTH_INGREDIENTS : V.IORWERTH_UNREAD);
      case STAGE.TYRAS: return regicide(V.IORWERTH_REPORT);
      case STAGE.SCROLL: case STAGE.ARIANWYN:
        return regicide(lost(player, ITEM.IORWERTHS_MESSAGE) ? V.IORWERTH_LOST_SCROLL : V.IORWERTH_AFTER);
      default: return null;
    }
  }
  function tracker(player) {
    const s = stage(player);
    switch (s) {
      case STAGE.SCOUTS: return regicide(trackerRefused.has(player) ? V.TRACKER_BEFORE_AGAIN : V.TRACKER_BEFORE);
      case STAGE.IORWERTH: return regicide(V.TRACKER_REFUSES);
      case STAGE.TRACKER_REFUSED: return regicide(common.has(player, ITEM.PENDANT) ? V.TRACKER_PENDANT : V.TRACKER_REFUSES);
      case STAGE.PENDANT_SHOWN: return regicide(V.TRACKER_BEFORE_TRACKS);
      case STAGE.FOOTPRINTS: case STAGE.FOREST: case STAGE.GUARD: return regicide(V.TRACKER_AFTER_TRACKS);
      case STAGE.CAMP: case STAGE.BOOK: return regicide(V.TRACKER_CAMP);
      case STAGE.TYRAS: return regicide(V.TRACKER_AFTER);
      default: return null;
    }
  }

  /** `{ page, variant }` for an NPC now, or null when Regicide has nothing to say there. */
  /**
   * Song of the Elves finished: the camp is at peace, and its NPCs say their own pages' lines (rsprox.net 2972,
   * Regicide 15 and Song of the Elves done: Hining's "Good day adventurer.", both camp guards' standard line, the
   * catapult guard's "Things are much nicer around here"). The tent guard's and the tent door's lines there are not
   * in the dialogue data yet, so those two keep the post-Regicide ones.
   */
  const afterElves = (player) => common.questComplete(player, "song_of_the_elves");
  function conversationFor(player, npcId) {
    const group = GROUP.get(npcId);
    if (!group || !player) return null;
    const s = stage(player);
    switch (group) {
      case "LATHAS": return lathas(player);
      case "MESSENGER": return s === STAGE.NOT_STARTED ? regicide(V.MESSENGER) : null;
      case "KOFTIK":
        if (s >= STAGE.STARTED && s < STAGE.COMPLETE && !common.flag(player, "KOFTIK_FOOD")) return regicide(V.KOFTIK);
        return undergroundPassDone(player) ? { page: KOFTIK_PAGE, variant: KOFTIK_AFTER } : null;
      case "IORWERTH": return iorwerth(player);
      case "TRACKER": return tracker(player);
      case "HINING":
        if (s >= STAGE.COMPLETE && afterElves(player)) return { page: "General Hining", variant: "after-song-of-the-elves" };
        if (s >= STAGE.TYRAS) return regicide(V.AFTER_HINING);
        return s >= STAGE.GUARD ? regicide(V.HINING) : null;
      case "TENT_GUARD":
        if (s >= STAGE.TYRAS) return regicide(V.AFTER_CAMP_GUARD);
        return s >= STAGE.GUARD ? regicide(V.TENT_GUARD) : null;
      case "CAMP_GUARDS":
        if (s >= STAGE.COMPLETE && afterElves(player)) return { page: GUARD_PAGE, variant: GUARD_IN_CAMP };
        if (s >= STAGE.TYRAS) return regicide(V.AFTER_CAMP_GUARD);
        if (s < STAGE.GUARD) return null;
        // t1902-t1905: the guard in the camp (3434) has his own line during the quest; his page's standard line is
        // what a finished account hears (rsprox.net 2972), and what the gap's guard (3433, unrecorded mid-quest) says.
        return npcId === NPC.TYRAS_GUARD ? regicide(V.CAMP_GUARD_QUEST) : { page: GUARD_PAGE, variant: GUARD_IN_CAMP };
      case "LAZY_GUARD":
        if (s >= STAGE.COMPLETE && afterElves(player)) {
          return { page: "Tyras guard (Catapult)", variant: "standard-dialogue-after-the-completion-of-song-of-the-elves" };
        }
        if (s >= STAGE.TYRAS) return regicide(V.AFTER_CATAPULT_GUARD);
        // t4378 at stage 11; Ours before it: his own page has only the after-Song-of-the-Elves line.
        return s >= STAGE.STARTED ? regicide(V.BRIBE) : null;
      case "CHEMIST": return s === STAGE.BOOK ? regicide(V.CHEMIST) : null;
      // After the quest his camp talk is the finished-regicide variant (Transcript:Quartermaster,
      // "standard-dialogue-after-finishing-regicide"), not the before-stocked one.
      case "QUARTERMASTER": return s >= STAGE.COMPLETE
        ? { page: "Quartermaster", variant: "standard-dialogue-after-finishing-regicide" } : null;
      case "ARIANWYN": return s === STAGE.SCROLL ? regicide(V.ARIANWYN) : null;
      default: return null;
    }
  }

  function selectVariant(context) {
    const id = context?.npc?.getId?.() ?? context?.npcId;
    return conversationFor(context?.player, id) ?? conversationFor(context?.player, context?.npcId);
  }

  // ---- conditions ------------------------------------------------------------------------------
  function answer(player, stepId) {
    const room = common.freeSlots(player) >= 1;
    switch (stepId) {
      case STEP.PENDANT_FULL: return !common.has(player, ITEM.PENDANT) && !room;
      case STEP.PENDANT_ROOM: return common.has(player, ITEM.PENDANT) || room;
      case STEP.BOOK_FULL: case STEP.LOST_BOOK_FULL: return !common.has(player, ITEM.BOOK) && !room;
      case STEP.BOOK_ROOM: case STEP.LOST_BOOK_ROOM: return common.has(player, ITEM.BOOK) || room;
      case STEP.SCROLL_FULL: case STEP.LOST_SCROLL_FULL: return !common.has(player, ITEM.IORWERTHS_MESSAGE) && !room;
      case STEP.SCROLL_ROOM: case STEP.LOST_SCROLL_ROOM: return common.has(player, ITEM.IORWERTHS_MESSAGE) || room;
      // Ours: before the book there is nothing to distract him for, so the rabbit stays in the pack.
      case STEP.NO_RABBIT: return !common.heldRabbit(player) || stage(player) !== STAGE.BOOK;
      case STEP.RABBIT: return common.heldRabbit(player) != null && stage(player) === STAGE.BOOK;
      case STEP.NO_PROOF: return !common.has(player, ITEM.IORWERTHS_MESSAGE);
      case STEP.PROOF: return common.has(player, ITEM.IORWERTHS_MESSAGE);
      default: return undefined;
    }
  }
  function answerCondition({ player, stepId, pages }) {
    if (!player || !stepId || (pages && !pages.some((entry) => entry.page === PAGE))) return null;
    const result = answer(player, stepId);
    return typeof result === "boolean" ? result : null;
  }

  // ---- what lines do ---------------------------------------------------------------------------
  const at = (stages, run) => (player) => { if ([].concat(stages).includes(stage(player))) run(player); };

  function start(player) {
    if (stage(player) >= STAGE.STARTED) return;
    common.advance(player, STAGE.STARTED);
    player.sendMessage(questStartMessage(player, "Regicide"));
  }
  function complete(player) {
    if (stage(player) !== STAGE.ARIANWYN) return;
    handingIn.delete(player);
    common.quest().complete(player);
  }
  /**
   * The letter goes as the king's last line shows (t4830) and the quest completes as it is continued (t4835). Ours:
   * a line closed by walking off or by a logout completes it as well, so the letter is never lost for nothing. With a
   * window or another's box over the line it completes once that is closed: its scroll takes the place of nothing. A player
   * taken away from it (a teleport, a death, a forced move) completes nothing: Lord Iorwerth has another letter for them.
   */
  /** Player -> whether they are still where the king's last line showed. */
  const handingIn = new WeakMap();
  const stillThere = (player) => handingIn.get(player)?.() === true && player.getForceMovement() == null;
  function handIn(player) {
    const message = offered.get(player);
    if (!message?.valid() || !common.takeFrom(player, message.slot, message.id)) return;
    offered.delete(player);
    // Wiki (Regicide): a crystal pendant still held or banked is removed at the end.
    common.takeEverywhere(player, ITEM.PENDANT);
    handingIn.set(player, staying(player));
    const watch = () => common.later(player, 1, () => {
      if (!handingIn.has(player)) return;
      if (!stillThere(player)) return handingIn.delete(player);
      if (!guard.clear(player)) return watch();
      complete(player);
    });
    watch();
  }
  const finishHandIn = (player) => { if (stillThere(player)) complete(player); };
  api.onPlayerLogout(({ player }) => finishHandIn(player));
  settleAtShutdown(api, finishHandIn);

  /** The item backing this conversation, until it is consumed or the talk ends. */
  const offered = new WeakMap();

  let effects = null;
  function table() {
    if (effects) return effects;
    const SHOWN = new Map(), AFTER = new Map();
    const add = (map, text, run) => map.set(text, [...(map.get(text) ?? []), run]);
    // Lathas: t211, t4830, t4835.
    add(SHOWN, lineOf(V.LATHAS_START, /^Very well\. Anything else/), start);
    add(SHOWN, lineOf(V.LATHAS_END, /^Anyway, I'll send word/), at(STAGE.ARIANWYN, handIn));
    add(AFTER, lineOf(V.LATHAS_END, /^Anyway, I'll send word/), complete);
    // Essyllt: t1112.
    add(AFTER, lineOf(V.ELVES, /^You should speak with Lord Iorwerth/), (player) => {
      common.advance(player, STAGE.SCOUTS);
      api.emitCustomEvent("regicide:elves-briefed", { player });
    });
    // Iorwerth: t1286, t2198, t2270-2345.
    add(SHOWN, lineOf(V.IORWERTH_FIRST, /^You'll find him at Tyras's old camp/), at(STAGE.SCOUTS, (player) => common.advance(player, STAGE.IORWERTH)));
    add(SHOWN, lineOf(V.IORWERTH_BOOK, /how goes your search/), (player) => {
      // Wiki (Regicide): he takes it back from the inventory or the bank.
      common.takeEverywhere(player, ITEM.PENDANT);
    });
    add(SHOWN, lineOf(V.IORWERTH_INGREDIENTS, /^Ah, I see\. There's a mine/), (player) => common.setFlag(player, "QUICKLIME_CHAT"));
    add(SHOWN, lineOf(V.IORWERTH_INGREDIENTS, /^Check the shore south/), (player) => common.setFlag(player, "SULPHUR_CHAT"));
    add(SHOWN, lineOf(V.IORWERTH_INGREDIENTS, /^Hmm\.\.\. I know someone from Ardougne/), (player) => common.setFlag(player, "NAPHTHA_CHAT"));
    add(SHOWN, lineOf(V.IORWERTH_INGREDIENTS, /^Have a look around the camp/), (player) => common.setFlag(player, "BARREL_CHAT"));
    add(SHOWN, lineOf(V.IORWERTH_INGREDIENTS, /^Some sort of fabric/), (player) => common.setFlag(player, "FUSE_CHAT"));
    // The tracker: t1385, t1614, t1660; his first refusal before Iorwerth.
    add(SHOWN, lineOf(V.TRACKER_REFUSES, /^As I was saying/), at(STAGE.IORWERTH, (player) => common.advance(player, STAGE.TRACKER_REFUSED)));
    add(SHOWN, lineOf(V.TRACKER_PENDANT, /^I tell you what/), at(STAGE.TRACKER_REFUSED, (player) => common.advance(player, STAGE.PENDANT_SHOWN)));
    add(SHOWN, lineOf(V.TRACKER_AFTER_TRACKS, /^These forests aren't always as dense/), at(STAGE.FOOTPRINTS, (player) => common.advance(player, STAGE.FOREST)));
    add(AFTER, lineOf(V.TRACKER_BEFORE, /^Human! You must be one of Tyras's men\. I have no time/), (player) => trackerRefused.add(player));
    // The Chemist: t2599.
    add(SHOWN, lineOf(V.CHEMIST, /^You'll also need plenty of coal/), (player) => common.setFlag(player, "CHEMIST_CHAT"));
    // The catapult guard: t4405 (Catapult's fade).
    add(AFTER, lineOf(V.BRIBE, /^You cooked me a rabbit!/), (player) => api.emitCustomEvent("regicide:guard-bribed", { player, offered: offered.get(player) }));
    // Arianwyn: t4770.
    // Stage 14 as the line shows (t4770); she leaves once it is continued (t4772), or closed any other way.
    add(SHOWN, lineOf(V.ARIANWYN, /^Deliver your message, act normal/), at(STAGE.SCROLL, (player) => {
      common.advance(player, STAGE.ARIANWYN);
      const watch = () => common.later(player, 1, () => {
        if (guard.talking(player)) return watch();
        api.emitCustomEvent("regicide:arianwyn-done", { player });
      });
      watch();
    }));
    effects = { SHOWN, AFTER };
    return effects;
  }

  const ours = (event) => event.playing?.page === PAGE;

  function handleLine(request) {
    const { player } = request;
    if (!player) return;
    if (!ours(request)) {
      // The temple greeting belongs to Koftik's own page (2968 t3988), including after Regicide.
      if (request.playing?.page === KOFTIK_PAGE && request.playing.variant === KOFTIK_AFTER
          && request.step?.npc === "Hello [player name]. How's things?") {
        request.expression = LINES[`Koftik|${request.step.npc}`];
      }
      return;
    }
    const own = typeof request.step?.player === "string";
    const text = String(request.text ?? "");
    const speaker = request.step?.speaker ?? request.definition?.getName?.();
    const clicked = request.npc?.getId?.();
    if (!own) {
      const head = HEAD[speaker] ?? (GROUP.has(clicked) ? clicked : undefined);
      if (head != null) request.speakerId = head;
    }
    // The record's own words: a shown line has "[player name]" filled in (t2198), which the tables keep.
    const raw = request.step?.text ?? request.step?.npc ?? request.step?.player;
    const said = own ? "player" : speaker;
    const anim = LINES[`${said}|${text}`] ?? LINES[`${said}|${raw}`] ?? (own ? undefined : LINES[`Tyras guard|${text}`]);
    if (Number.isInteger(anim)) request.expression = anim;
    const { SHOWN, AFTER } = table();
    for (const [map, slot] of [[SHOWN, "before"], [AFTER, "after"]]) {
      const runs = map.get(text) ?? (typeof raw === "string" ? map.get(raw) : undefined);
      if (!runs) continue;
      const earlier = request[slot];
      request[slot] = () => { earlier?.(); runs.forEach((run) => run(player)); };
    }
  }

  // ---- boxes and actions -----------------------------------------------------------------------
  const giveIfMissing = (player, id) => { if (!common.has(player, id)) common.give(player, id); };
  const BOXES = new Map([
    [STEP.MESSENGER_SCROLL, { items: [ITEM.KINGS_MESSAGE], run: (player) => {
      giveIfMissing(player, ITEM.KINGS_MESSAGE);
      common.advance(player, STAGE.MESSAGE);
      api.emitCustomEvent("regicide:message-delivered", { player });
    } }],
    // t997: varbit, stew and two bread, objectbox_double (stew, bread).
    [STEP.KOFTIK_FOOD, { items: [ITEM.STEW, ITEM.BREAD], run: (player) => {
      if (common.flag(player, "KOFTIK_FOOD")) return;
      common.setFlag(player, "KOFTIK_FOOD");
      common.give(player, ITEM.STEW, 1);
      common.give(player, ITEM.BREAD, 2);
    } }],
    [STEP.PENDANT_REFUSED, { items: [ITEM.PENDANT] }],
    [STEP.PENDANT_GIVEN, { items: [ITEM.PENDANT], run: (player) => giveIfMissing(player, ITEM.PENDANT) }],
    [STEP.SHOW_PENDANT, { items: [ITEM.PENDANT] }],
    [STEP.BOOK_REFUSED, { items: [ITEM.BOOK] }],
    [STEP.BOOK_GIVEN, { items: [ITEM.BOOK], run: (player) => {
      giveIfMissing(player, ITEM.BOOK);
      common.advance(player, STAGE.BOOK);
    } }],
    [STEP.LOST_BOOK_REFUSED, { items: [ITEM.BOOK] }],
    [STEP.LOST_BOOK_GIVEN, { items: [ITEM.BOOK], run: (player) => giveIfMissing(player, ITEM.BOOK) }],
    [STEP.SCROLL_REFUSED, { items: [ITEM.IORWERTHS_MESSAGE] }],
    [STEP.SCROLL_GIVEN, { items: [ITEM.IORWERTHS_MESSAGE], run: (player) => {
      giveIfMissing(player, ITEM.IORWERTHS_MESSAGE);
      common.advance(player, STAGE.SCROLL);
    } }],
    [STEP.LOST_SCROLL_REFUSED, { items: [ITEM.IORWERTHS_MESSAGE] }],
    [STEP.LOST_SCROLL_GIVEN, { items: [ITEM.IORWERTHS_MESSAGE], run: (player) => giveIfMissing(player, ITEM.IORWERTHS_MESSAGE) }],
    [STEP.SHOW_MESSAGE, { items: [ITEM.IORWERTHS_MESSAGE] }],
    [STEP.HAND_OVER, { items: [ITEM.IORWERTHS_MESSAGE] }],
  ]);

  /** Each Arianwyn whose letter has been read. */
  const read = new WeakSet();
  const afterLetter = (list) => list.slice(list.findIndex((step) => step.id === STEP.OPENS_MESSAGE) + 1);
  /**
   * t4723-t4736: the letter opens once the box is continued; Arianwyn carries on when it is closed. Ours: with something else
   * opened in the letter's place she waits to be talked to.
   */
  const reading = new WeakMap();
  function openLetter(player, npc) {
    const sender = player.getPacketSender();
    sender.sendString(LETTER.text, (LETTER.INTERFACE << 16) | LETTER.TEXT);
    sender.sendString(LETTER.signature, (LETTER.INTERFACE << 16) | LETTER.SIGNATURE);
    sender.sendInterface(LETTER.INTERFACE);
    reading.set(player, { npc: npc ?? null, here: staying(player) });
  }
  function letterClosed({ player, interfaceId }) {
    if (!player || interfaceId !== LETTER.INTERFACE || !reading.has(player)) return;
    const { npc, here } = reading.get(player);
    reading.delete(player);
    // A teleport closes the window before it takes the player, so they are looked at once the click is done with.
    player.getPacketSender().afterInterfaceRemoval(() => {
      if (stage(player) !== STAGE.SCROLL || !here() || npc?.isRegistered() === false) return;
      if (npc) read.add(npc);
      if (!guard.clear(player)) return;
      play(player, NPC.ARIANWYN, V.ARIANWYN, npc, afterLetter);
    });
  }

  function handleAction(event) {
    const { player } = event;
    if (!player || !ours(event)) return;
    const box = event.kind === "message" ? BOXES.get(event.stepId) : null;
    if (!box) return;
    box.run?.(player, event);
    event.box = { items: box.items };
  }

  // ---- menus -------------------------------------------------------------------------------------
  function handleMenu(notice) {
    const { player } = notice;
    if (!player) return;
    const group = GROUP.get(notice.npc?.getId?.() ?? notice.npcId);
    if (group !== "IORWERTH" || stage(player) !== STAGE.BOOK) return;
    const options = Array.isArray(notice.options) ? notice.options : [];
    if (!options.some((option) => /^I need (some|a) /.test(String(option.text)))) return;
    // t2275-t2348: back from an answer, the option just asked is left out (five fit on one page).
    if (notice.via === "other" && notice.chosen) notice.options = options.filter((option) => option.text !== notice.chosen);
    // t2261: all six show as three and "More options...".
    notice.pageSize = 3;
    notice.moreLabel = "More options...";
  }

  /** The Chemist's Regicide menu also carries his own topics (t2566): they play his page's answers. */
  function handleChoice(choice) {
    const { player } = choice;
    if (!player || choice.playing?.page !== PAGE || choice.playing?.variant !== V.CHEMIST) return;
    const own = { "Lamps.": "Yes.", "Impling jars.": "No, I'm more interested in impling jars." }[choice.option];
    if (!own) return;
    choice.end = true;
    const branch = optionSteps(CHEMIST_OWN, null, own, CHEMIST_PAGE);
    queueMicrotask(() => converse(player, NPC.CHEMIST, { page: CHEMIST_PAGE, variant: CHEMIST_OWN }, choice.npc ?? null, () => branch));
  }

  // ---- the start from Underground Pass -------------------------------------------------------------
  function startRequirementsMissing(player) {
    const skills = player.getSkillManager();
    const missing = [];
    // Wiki: 56 Agility and 10 Crafting (not boostable for the start: ours).
    // Wiki (Regicide, Requirements): 56 Agility is boostable and "not required to start"; the forest asks for it.
    if (skills.getMaxLevel(Skill.CRAFTING) < 10) missing.push("You need a Crafting level of at least 10 to start this quest.");
    return missing;
  }
  /** "Start the Regicide quest?" "Yes." in Underground Pass's ending plays Regicide's own "Yes." branch. */
  function startHook(event) {
    const { player, hook } = event ?? {};
    if (!player || hook !== START_HOOK) return;
    event.end = true;
    if (stage(player) >= STAGE.STARTED) return;
    const missing = startRequirementsMissing(player);
    if (missing.length) {
      missing.forEach((text) => player.sendMessage(text));
      return;
    }
    const branch = optionSteps(V.LATHAS_START, "Start the Regicide quest?", "Yes.");
    queueMicrotask(() => converse(player, event.npcId ?? NPC.LATHAS, regicide(V.LATHAS_START), event.npc ?? null, () => branch));
  }

  // ---- clicks -------------------------------------------------------------------------------------
  /** Once their part is done the elves have nothing to say (t1116-t1120: engine "Nothing interesting happens."). */
  const SCENE_ELVES = new Set([NPC.IDRIS, NPC.MORVRAN, NPC.ESSYLLT]);
  function npcInteraction(event) {
    const { player, npc } = event;
    if (!player || !npc) return;
    // Stage 2: the ambush's elves only ever play the ambush (restarted or resumed by Isafdar), never the pages of
    // later quests that share their ids (Eluned's Lletya teleport, Song of the Elves' Morvran).
    if (SCENE_ELVES.has(npc.getId?.()) && stage(player) === STAGE.STARTED) {
      event.handled = true;
      api.emitCustomEvent("regicide:elves-talk", { player, npc });
      return;
    }
    // Wiki (Crystal pendant): after the camp is reported, Lord Iorwerth takes the pendant, held, worn or banked, on
    // any talk during the quest (stage 10's own line takes it as it shows, t2198). A pendant kept past the quest stays.
    const s = stage(player);
    if (GROUP.get(npc.getId?.()) === "IORWERTH" && s > STAGE.CAMP && s < STAGE.COMPLETE) common.takeEverywhere(player, ITEM.PENDANT);
    // Stage 13: Talk-to on the player's own Arianwyn after her chat was closed early plays it again (Mourning's
    // End Part I's handler for 3432 would otherwise answer first). Talk-to with the letter open closes it and goes on
    // from there (rsprox.com 8085 t6124-t6125), as it does once the letter has been read (ours).
    if (npc.getId?.() === NPC.ARIANWYN && stage(player) === STAGE.SCROLL && npc.getOwner?.() === player) {
      event.handled = true;
      if (common.has(player, ITEM.IORWERTHS_MESSAGE)) play(player, NPC.ARIANWYN, V.ARIANWYN, npc, read.has(npc) ? afterLetter : undefined);
      else common.message(player, "Nothing interesting happens.");
      return;
    }
    // Only Regicide's own scene actors: later quests' variants of these elves (Song of the Elves' Arianwyn 9014,
    // say) have handlers of their own, which this hook runs ahead of.
    const id = npc.getId?.();
    const done = SCENE_ELVES.has(id) ? stage(player) >= STAGE.SCOUTS
      : id === NPC.ARIANWYN ? stage(player) >= STAGE.ARIANWYN : false;
    if (!done) return;
    event.handled = true;
    common.message(player, "Nothing interesting happens.");
  }

  /**
   * Talk-to on one of the quest's NPCs, when the talk he has now is this quest's: the pick is the one every quest's
   * selectors come to together, as a plain Talk-to makes it, so another quest's talk with him stays its own.
   */
  function talkTo(event) {
    const { player, npc } = event;
    if (!player || !npc || !GROUP.has(npc.getId?.()) && !GROUP.has(event.npcId)) return;
    if (!/^talk-to$/i.test(event.definition?.getActions?.()?.[event.clickType - 1] ?? "")) return;
    const own = selectVariant(event);
    if (!own) return;
    const picked = api.core.PluginManager.emitNpcDialogueVariant({ player, npc, npcId: event.npcId, definition: event.definition, pages: [] });
    if (picked?.page !== own.page || picked.variant !== own.variant) return;
    if (converse(player, event.npcId, own, npc)) event.handled = true;
  }

  /** The talks that stop at a scene and what plays there: Isafdar's goes on with Morvran's line, the letter's close with Arianwyn's. */
  const SCENES = new Map([
    [V.ELVES, [STEP.IDRIS_KILLED, (player, npc) => api.emitCustomEvent("regicide:idris-attacked", { player, npc })]],
    [V.ARIANWYN, [STEP.OPENS_MESSAGE, openLetter]],
  ]);
  /** Plays `{ page, variant }`, or the part of it `select` takes. */
  function converse(player, npcId, own, npc = null, select) {
    offered.delete(player);
    const id = own.variant === V.LATHAS_END ? ITEM.IORWERTHS_MESSAGE
      : own.variant === V.BRIBE ? common.heldRabbit(player) : null;
    const item = id && common.offer(player, id);
    if (item) offered.set(player, item);
    const valid = () => (offered.get(player)?.valid() ?? true)
      && (npc?.getOwner?.() !== player || npc.isRegistered());
    const [step, scene] = select ? [] : SCENES.get(own.variant) ?? [];
    if (!scene) return guard.play(player, npcId, own, { select, npc, valid });
    const upTo = (list) => list.slice(0, list.findIndex(({ id }) => id === step));
    return guard.play(player, npcId, own, { select: upTo, npc, valid, then: () => scene(player, npc) });
  }

  /** Plays a Regicide variant for an NPC outside Talk-to (a loc, an item used on it). */
  function play(player, npcId, variant, npc = null, select) {
    return converse(player, npc?.getContentId?.(player) ?? npcId, regicide(variant), npc, select);
  }
  /**
   * A cooked rabbit used on the catapult guard: the Wiki's one player line ("using a cooked rabbit on the
   * guard"), then his answer and the hand-over as the bribe's rabbit branch has them (t4400-t4405).
   * Ours: joining the two; the Wiki's transcript stops at the player's line.
   */
  function rabbitOnGuard(player, npc, rabbit) {
    const branch = flat(steps(V.BRIBE)).find((entry) => entry.id === STEP.RABBIT)?.steps ?? [];
    const answer = branch.slice(branch.findIndex((entry) => entry.type === "line"));
    const select = () => [...steps(V.RABBIT), ...answer];
    const played = play(player, npc?.getId?.() ?? NPC.LAZY_GUARD, V.RABBIT, npc, select);
    offered.set(player, rabbit);
    return played;
  }
  /** The fight's overhead (t1696) as the dump writes it. */
  const guardShout = () => flat(steps(V.GUARD_FIGHT)).find((step) => step.type === "line")?.text;

  api.onNpcDialogueVariant(selectVariant);
  api.onNpcDialogueCondition(answerCondition);
  api.onBeforeNpcInteraction(npcInteraction);
  api.onNpcInteraction(talkTo);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  api.onCustomEvent("npc-dialogue:hook", startHook);
  api.onCustomEvent("interface:closed", letterClosed);

  /** The footprints' box (t1642) as the dump writes it. */
  const footprintsText = () => steps(V.FOOTPRINTS).find((step) => step.id === STEP.FOOTPRINTS)?.text;

  return { V, STEP, IDS, conversationFor, answer, play, rabbitOnGuard, guardShout, footprintsText, start, startRequirementsMissing, LETTER };
}

module.exports = { register, V, STEP, LETTER, START_HOOK };
