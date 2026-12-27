/**
 * Legends' Quest: the conversations at the Legends' Guild and with the jungle foresters.
 *
 * The words are the dump's (page "Legends' Quest" and the NPCs' own pages); this unit picks the variant,
 * answers the prose conditions, puts the menus in the recorded order and runs what a conversation does when
 * the user's capture "Legends' Quest" (rev 243) does it. Tick numbers are that recording's.
 *
 * - The gate guards 3951/3952. Before the quest (t58-177): "You approach a nearby guard..." (Talk-to) or "A
 *   nearby guard approaches you..." (the gate, `gateGuards`), then the conversation, the guard addressing the
 *   player as "sir"; the three narration steps are messageboxes; "The Guard marches off on patrol again." is
 *   spam on the tick "You're welcome..." shows (t72); continuing "Good Luck!" asks the Guild unit to open the
 *   gate (t143-148, t175). During the quest (t8268, t8276): spam "A guard nods at you as you walk past." and the
 *   guard's overhead. After it (t8755-8761): spam "The guards salute you as you walk past.", two lines the
 *   guard also shouts, then his welcome.
 * - Radimus Erkle (spawns 10712 in his hut and 10713 in the guild, each showing 3953 to those it stands for).
 *   - The start (t192-247): the quest begins as the notes' objectbox is continued (t238): varp 139 to 1, the
 *     notes and the start message.
 *   - Again (t248-289, t321-338): the menu is five options, by whether the player still has the notes;
 *     paying for a copy takes 30 coins and hands the notes over as "Right then..." shows (t335), then the menu
 *     comes back with the notes' options (t336).
 *   - The hand-in at stage 45 with the gilded totem and the completed notes (t8293-8304): continuing "Well,
 *     you've completed the tasks I set you..." takes both, sets 50, fades to black and shows his
 *     congratulations with no continue; three ticks on the fade lifts and the line comes again with one;
 *     continuing it closes the overlay.
 *   - Training in the guild (t8320-8400): Yes/No, "You can choose N skills...", four skill menus that lead
 *     round to the first; a skill gives 30,000 XP, the next stage and its messagebox on the click's tick;
 *     continuing the box closes the chat and the next line comes a tick later. Continuing "Right, that's all
 *     the training I can offer you..." completes the quest (t8401). Talked to again between two claims he asks
 *     "Hello again! ..." and the Yes/No (rsprox.com fa746e61 t8632-8637, the one recording of it).
 *   - After the quest (t8417-8445): his question, three answers with the one reply, and the dark dagger:
 *     the objectbox, the "How many would you like?" skillmulti and the hand-over box.
 * - The jungle foresters 3954/3955 (t893-1020): Talk-to; the completed notes used on one (the bullroarer and
 *   stage 3 arrive as the hand-over objectbox is continued, t1018; the narration says He or She by the
 *   forester).
 *
 * Wiki only (not capture-verified): the guards' answer to a player who lacks the requirements, and "madam"
 * (Transcript:Legends' Quest writes the guards' address as [sir/madam/none]); Radimus without 30 coins and
 * "No, I won't pay for it."; the cupboard and its machete; the notes shown to a forester a second time, any
 * other item used on one, the oomlie wrap trade (Transcript:Jungle forester) and a forester's answer to a
 * bullroarer swung outside the jungle; more than one dagger from
 * Radimus (Transcript:Radimus Erkle); Radimus's line when a member searches his cupboard.
 *
 * Ours: see the `// Ours:` comments.
 */
const LINES = require("./data/lines.json").lines;
const QuestRuntime = require("../QuestRuntime");
const OSF_MAHOGANY_STAGE = require("../onesmallfavour/State.OneSmallFavour").STAGE.MAHOGANY;
const LocRevert = require("../../objects/LocRevert");

const RADIMUS_PAGE = "Radimus Erkle";
const GUARD_PAGE = "Legends' Guard";
const FORESTER_PAGE = "Jungle forester";

const V = Object.freeze({
  GUARDS: "starting-off",
  GUARD_DURING: "starting-off-talking-to-a-guard-or-entering-exiting-the-guild-after-starting-the-quest",
  GUARD_AFTER: "standard-dialogue-after-legends-quest", // the guards' page
  RADIMUS_START: "starting-off-talking-to-radimus-erkle",
  RADIMUS_AGAIN: "starting-off-talking-to-radimus-again",
  RADIMUS_HAND_IN: "finishing-up-returning-to-radimus-erkle",
  RADIMUS_GUILD: "finishing-up-talking-to-radimus-inside-the-guild",
  RADIMUS_BUSY: "standard-dialogue", // Radimus's page
  RADIMUS_CUPBOARD: "searching-the-cupboard-north-of-the-papyrus-spawn-after-the-legends-quest", // Radimus's page
  CUPBOARD: "starting-off-searching-the-cupboard-without-a-machete",
  CUPBOARD_FULL: "starting-off-searching-the-cupboard-full-inventory-without-a-machete",
  CUPBOARD_HELD: "starting-off-searching-the-cupboard-with-a-machete",
  FORESTER: "mapping-the-jungle-talking-to-a-jungle-forester",
  FORESTER_ITEM: "mapping-the-jungle-using-an-item-on-a-jungle-forester",
  FORESTER_NOTES: "mapping-the-jungle-using-the-completed-notes-on-a-jungle-forester",
  FORESTER_NOTES_AGAIN: "mapping-the-jungle-using-the-completed-notes-on-a-jungle-forester-using-the-completed-notes-on-a-jungle-forester-again",
  FORESTER_HEARS: "contacting-the-kharazi-tribe-swinging-the-bullroarer-near-a-jungle-forester",
  FORESTER_RAW: "using-items-on-the-jungle-forester-raw-oomlie-or-wrapped-oomlie", // the foresters' page
  FORESTER_WRAP: "using-items-on-the-jungle-forester-cooked-oomlie-wrap", // the foresters' page
});

/** Step ids of the dump (stable across regeneration: they hash the step). */
const STEP = Object.freeze({
  AT_GATE: "91yikf", AT_GUARD: "ynMVNT",
  SCROLL: ["qTm58A", "wzWhuJ"], UNLOCKS: "y3VAhY", MARCHES_OFF: "vzF5IJ",
  NOT_ELIGIBLE: "naW9Ec", ELIGIBLE: "oUDKgI",
  NODS: "OV-EhC",
  NOTES_GIVEN: "ijIBRW", STERN_LOOK: "UHxjDi",
  HAS_NOTES: "W4Ywri", LOST_NOTES: "FZ1mYr", NO_COINS: "mUmndM", NOTES_AGAIN: "bgnMuT",
  MUTTERS: ["NuIpmT", "JWNj8K"], BACK_TO_MENU: "8t0bvc",
  SHOWS_TOTEM: "fyy9-0", TOTEM_TAKEN: "S8I3DP",
  TRAINING: "2kh5We",
  BUSY: "rPSemf",
  CUPBOARD: "E5bBxh", CUPBOARD_FULL: "LHcGPd", CUPBOARD_HELD: "BV8pE1",
  SHOWS_MAP: ["Szx-ew", "ob3uIw"], COPIES_MAP: "RvfARj", SHOWS_BULLROARER: "8bSj7l", HANDS_BULLROARER: "-SsmZ2",
  WRAP_TAKEN: "ap19F_", WRAP_BULLROARER: "LLMt1e",
});

/** Option texts of the dump the menus are rebuilt from. */
const OPTION = Object.freeze({
  GO: "Can I go on the quest?", KIND: "What kind of quest is it?", PLACE: "What is this place?",
  CHARGE: "Can I speak to someone in charge?", GET_IN: "How do I get in here?", NO_THANKS: "It's okay, thanks.",
  FORGOTTEN: "It's alright, but I've forgotten what to do.", TERRIBLE: "Terrible, I lost my map of the Kharazi jungle.",
  MACHETE: "I need another machete.", CHARCOAL: "I've run out of charcoal.", PAPYRUS: "I've run out of papyrus.",
  COMPLETED: "I've completed the quest.",
  TRAIN: "Yes, I'll train now.", NOT_NOW: "No, I've got something else to do at the moment.",
});

/** What the capture has and the dump lacks or words differently (the report's "Dump corrections needed"). */
const TEXT = Object.freeze({
  MARCHES_OFF: "The Guard marches off on patrol again.", // the dump's own words, sent as spam (t72)
  NODS: "A guard nods at you as you walk past.", // the dump's own words, sent as spam (t8268)
  SALUTE: "The guards salute you as you walk past.", // t8755
  PAID: "You hand over 30 Gold Pieces.", // t335
  LOST_MACHETE: "Great, but I need another machete.", // t322: the machete option without the notes
  // t58-100: the guards' lines with their address; {a} is "sir" (Wiki: "madam"), the dump's line has none.
  ADDRESSED: Object.freeze([
    [/^Yes, how can I help you\?$/, "Yes {a}, how can I help you?"],
    [/^This is the Legends' Guild!$/, "This is the Legends' Guild, {a}!"],
    [/^Well, to be honest, (I'm not really sure\..*)$/, "Well, to be honest {a}, $1"],
    [/^Well, (you'll need to be a legendary citizen of Gielinor\.)$/, "Well {a}, $1"],
    [/^Very well!$/, "Very well, {a}!"],
    [/^Well, (Radimus Erkle is the Grand Vizier.*)$/, "Well {a}, $1"],
  ]),
  WELCOME: Object.freeze(["Welcome sir", "Welcome madam", "Welcome"]), // t8759; the dump has "Welcome Sir"
  // t8417-8445: Radimus after the quest (his page words several of these differently).
  ENJOYING: "Hello there! How are you enjoying the Legends' Guild?",
  ENJOYING_OPTIONS: Object.freeze(["It's legendary.", "It's okay.", "It's kind of lame."]),
  HELLO_AGAIN: "Hello again! Would you like to continue with your training?", // fa746e61 t8632, t8656, t8679
  ANYTHING: "Have you got anything for me?",
  THATS_NICE: "That's nice. If you'll excuse me, I have other matters to attend to. Please feel free to explore the rest of the building.",
  DAGGERS: "One of our other members visited the Kharazi Jungle, following in your illustrious footsteps, and they found some weird daggers. Would you like one?",
  SHOWS_DAGGER: "Radimus shows you a familiar-looking dark dagger.",
  HOW_MANY: "How many would you like?",
  ANOTHER_DAGGER: "Radimus gives you another dagger.",
});

/** Chathead animations of the lines this unit words itself (t8417-8438, fa746e61 t8632). */
const EXPRESSION = Object.freeze({ NEUTRAL: 588, CALM: 589, SHIFTY: 592, QUIZ: 554, BORED: 564, CONFIDING: 577 });

const SCHEMA_ATTRIBUTE = "quest.legends_quest.schema";
/** Schema 1: stage 70 is the fourth training claim and 75 the finished quest, as live's varp. */
const SCHEMA = 1;

const NOTES_PRICE = 30;
const TRAINING_XP = 30000;
/** t8363-8366: the next line comes the tick after the training box is continued. */
const TRAINING_GAP_TICKS = 1;
/** t8299-8302: the congratulations stay up without a continue while the screen is black. */
const FADE_HOLD_TICKS = 3;
/** Ours: the overlay comes down by itself if the last line is never continued (live closes it on the continue, t8304). */
const FADE_SAFETY_TICKS = 20;
const ATMOSPHERE_UID = (161 << 16) | 1; // toplevel overlay_atmosphere, where Common mounts the fade
/** skillmulti_setup's mode for Radimus's daggers (t8440). */
const DAGGER_MENU_MODE = 18;
const GUARD_RANGE = 8;

/** legends_cupboard / legends_cupboardopen in Radimus's hut. */
const CUPBOARD = Object.freeze({ CLOSED: 2885, OPEN: 2886, TILE: Object.freeze([2724, 3370, 0]) });
/**
 * Ours: no recording opens this cupboard. Its doors use the values plugins/world/data/loc-swaps.json gives
 * the other household cupboards (human_openchest 536 and cupboard_open 58, human_closechest 535 and
 * cupboard_close 57, the swap a tick later, back by itself after LocRevert's 299 ticks).
 */
const CUPBOARD_FX = Object.freeze({ OPEN_ANIM: 536, OPEN_SOUND: 58, SHUT_ANIM: 535, SHUT_SOUND: 57, SWAP_TICKS: 1 });

const RAW_OOMLIE = 2337; // raw_oomlie
const WRAPPED_OOMLIE = 2341; // wrapped_oomlie
const COOKED_OOMLIE_WRAP = 2343; // cooked_oomlie_wrap

/** The four skill menus (Wiki: Legends' Quest, Rewards lists the same twelve). */
const SKILL_MENUS = Object.freeze([
  ["ATTACK", "DEFENCE", "STRENGTH"], ["HITPOINTS", "PRAYER", "MAGIC"],
  ["WOODCUTTING", "CRAFTING", "SMITHING"], ["HERBLORE", "AGILITY", "THIEVING"],
]);
const COUNT_WORDS = Object.freeze({ 4: "four", 3: "three", 2: "two", 1: "one" });

const ANIMATED_PAGES = new Set(["Legends' Quest", RADIMUS_PAGE, GUARD_PAGE, FORESTER_PAGE]);
let animationsRegistered = false;

/** The recorded chathead animation of each of the quest's lines (data/lines.json). */
function lineAnimation(request) {
  if (!request?.player || !ANIMATED_PAGES.has(request.playing?.page)) return;
  const own = typeof request.step?.player === "string";
  const name = own ? "Player" : request.speakerName ?? request.step?.speaker ?? request.definition?.getName?.();
  const animation = LINES[`${name}|${String(request.text ?? "").trim()}`];
  if (Number.isInteger(animation)) request.expression = animation;
}

/** Wires the line animations once, whichever Talk unit asks first. */
function registerLineAnimations(api) {
  if (animationsRegistered) return;
  animationsRegistered = true;
  api.onCustomEvent("npc-dialogue:line", lineAnimation);
}

let unit = null;

function register(api, common) {
  // One registration: the entry file's. A second call (a test's own) only republishes.
  if (unit) {
    common.units.talk = { ...(common.units.talk ?? {}), ...unit.published };
    return unit;
  }
  const { loadTranscripts, questStartMessage } = require("../QuestRuntime");
  const { PAGE, STAGE, NPC, ITEM, FADE } = common;
  const {
    NpcDialogue, ActionDialogue, Skill, CreationMenu, Animation, GameObject, ObjectManager, MapObjects, World, MultiChatboxPrompt,
  } = api.core;

  api.persistAttribute(SCHEMA_ATTRIBUTE, 0);

  const GUARDS = new Set([NPC.GUARD_1, NPC.GUARD_2]);
  const RADIMUSES = new Set([NPC.RADIMUS, NPC.RADIMUS_HUT, NPC.RADIMUS_GUILD]);
  const FORESTERS = new Set([NPC.FORESTER_M, NPC.FORESTER_F]);
  const MACHETES = [ITEM.MACHETE, ITEM.OPAL_MACHETE, ITEM.JADE_MACHETE, ITEM.RED_TOPAZ_MACHETE];
  const RADIMUS_NAME = "Radimus Erkle";

  // ---- reading the dump ----------------------------------------------------------------------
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
  const byId = (variant, id, page) => flat(steps(variant, page)).find((step) => step.id === id);
  const spoken = (step) => step?.player ?? step?.npc ?? step?.text;
  /** The words of the variant's line that matches. */
  function lineOf(variant, match, page) {
    const step = flat(steps(variant, page)).find((entry) => (entry.type === "line" || typeof entry.player === "string"
      || typeof entry.npc === "string") && match.test(spoken(entry)));
    if (!step) throw new Error(`${page ?? PAGE}: "${variant}" has no line ${match}`);
    return spoken(step);
  }
  /** Every option of the variant's menus, nested ones too. */
  function options(variant, page) {
    const found = [];
    const walk = (list) => {
      for (const step of list ?? []) {
        for (const option of step.options ?? []) { found.push(option); walk(option.steps); }
        walk(step.steps);
      }
    };
    walk(steps(variant, page));
    return found;
  }

  // ---- state ---------------------------------------------------------------------------------
  const stage = (player) => common.stage(player);
  const inventory = (player) => player.getInventory();
  const coins = (player) => inventory(player).getAmount(ITEM.COINS);
  /** 0 he, 1 she, 2 they (Appearance.getPronouns). */
  function pronouns(player) {
    const appearance = player.getAppearance?.();
    return appearance?.getPronouns?.() ?? (appearance?.isMale?.() === false ? 1 : 0);
  }
  /** Held or banked: Radimus's "lost" notes are those the player has nowhere. */
  const owns = (player, id) => common.has(player, id)
    || (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(id) ?? 0) > 0);
  const hasNotes = (player) => owns(player, ITEM.RADIMUS_NOTES) || owns(player, ITEM.RADIMUS_NOTES_COMPLETE);
  const hasMachete = (player) => MACHETES.some((id) => common.carries(player, id));
  const meetsRequirements = (player) => common.units.guild?.meetsRequirements?.(player) ?? true;
  const missing = (player) => common.units.guild?.missingRequirements?.(player) ?? { questPoints: 0, quests: [] };
  const chatOpen = (player) => player.getDialogueManager?.()?.isActive?.() === true
    || (MultiChatboxPrompt?.getPending?.(player) ?? null) !== null;

  /** The conversation of ours each player is in: `{ who, npc, spawn, contentId, gate }`. */
  const talking = new WeakMap();
  const MINE = new Set([PAGE, RADIMUS_PAGE, GUARD_PAGE, FORESTER_PAGE]);
  /** The player's conversation of ours an event of the dialogue runtime belongs to. */
  function conversationOf(event) {
    const convo = talking.get(event.player);
    if (!convo || event.npcId !== convo.contentId) return null;
    if (event.playing && !MINE.has(event.playing.page)) return null;
    return convo;
  }

  /** Plays a variant as one of this unit's conversations. */
  function converse(player, who, npc, variant, { page = PAGE, select, gate = false, contentId } = {}) {
    const spawn = npc?.getId?.() ?? contentId;
    const shown = contentId ?? npc?.getContentId?.(player) ?? spawn;
    talking.set(player, { who, npc, spawn, contentId: shown, gate });
    return common.play(player, shown, variant, select, npc, page);
  }

  /** A line of Radimus's worded here, with the head of the spawn talked to. */
  const radimusLine = (convo, text, expression) => ({ npc: convo?.spawn ?? NPC.RADIMUS, name: RADIMUS_NAME, text, expression });

  // ---- the gate guards ---------------------------------------------------------------------------
  function nearestGuard(player) {
    const here = player.getLocation();
    let best = null;
    let bestDistance = Infinity;
    for (const npc of World.getNpcsNear(here, GUARD_RANGE)) {
      if (!GUARDS.has(npc.getId())) continue;
      const at = npc.getLocation();
      const distance = Math.max(Math.abs(at.getX() - here.getX()), Math.abs(at.getY() - here.getY()));
      if (distance < bestDistance) { best = npc; bestDistance = distance; }
    }
    return best;
  }

  function talkToGuard(player, npc, gate = false) {
    const s = stage(player);
    const contentId = npc?.getId?.() ?? NPC.GUARD_1;
    if (s <= STAGE.NOT_STARTED) return converse(player, "guard", npc, V.GUARDS, { gate, contentId });
    if (s < STAGE.COMPLETE) return converse(player, "guard", npc, V.GUARD_DURING, { contentId });
    common.spam(player, TEXT.SALUTE);
    return converse(player, "guard", npc, V.GUARD_AFTER, { page: GUARD_PAGE, contentId });
  }

  /**
   * The gate clicked before the quest: "A nearby guard approaches you..." and the nearer guard's
   * conversation (t152, t158). The Guild unit calls this for a player below stage 1.
   */
  function gateGuards(player) {
    if (stage(player) > STAGE.NOT_STARTED) return false;
    return talkToGuard(player, nearestGuard(player), true);
  }

  /** Wiki: the missing quests, as the guard lists them. */
  function questList(player) {
    const names = missing(player).quests.map((quest) => quest.name);
    if (names.length < 2) return names.join("");
    return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
  }

  function guardLine(request, convo) {
    const { player } = request;
    const text = String(request.text ?? "");
    const address = ["sir", "madam"][pronouns(player)];
    if (address) {
      const found = TEXT.ADDRESSED.find(([match]) => match.test(text));
      if (found) request.text = text.replace(found[0], found[1]).replace("{a}", address);
    }
    if (text.includes("[well, sir!/")) {
      // t8268: "Hope the quest is going well, sir!"
      request.text = text.replace(/\[well, sir!\/[^\]]*\]/, ["well, sir!", "well, madam!"][pronouns(player)] ?? "well!");
    }
    if (text.includes("[Welcome Sir/")) {
      request.text = text.replace(/\[Welcome Sir\/[^\]]*\]/, TEXT.WELCOME[pronouns(player)] ?? TEXT.WELCOME[2]);
    }
    // Wiki: the guard's count and list for a player who may not start yet.
    if (text.includes("[#]")) {
      const points = missing(player).questPoints;
      // Ours: with enough quest points the sentence about them is left out.
      request.text = points > 0 ? text.replace("[#]", String(points)) : text.replace(/ Additionally you need to gain \[#\] more quest points\./, "");
    }
    if (text.includes("[Heroes' Quest]")) {
      const list = questList(player);
      // Ours: with every quest done only the quest points are named.
      if (!list) { request.skip = true; return; }
      request.text = text.replace(/\[Heroes' Quest\].*\[Waterfall Quest\]/, list);
    }
    if (text.startsWith("You're welcome...")) {
      // t72: with the line, not after it.
      request.before = () => common.spam(player, TEXT.MARCHES_OFF);
    }
    if (text === "Good Luck!" && stage(player) <= STAGE.NOT_STARTED) {
      // t143, t175: after the conversation's own close.
      request.after = () => queueMicrotask(() => common.units.guild?.openGate?.(player, convo.npc));
    }
  }

  let guardBodies = null;
  /** The bodies of the guards' two questions, whichever menu asks them. */
  function guardBody(text) {
    if (!guardBodies) {
      const all = options(V.GUARDS);
      // "Can I go on the quest?" with the scroll and the requirement branches; the menu the dump nests at its
      // end is the question's sibling "What kind of quest is it?", not part of it.
      const go = all.find((option) => option.text === OPTION.GO && option.steps?.some((step) => step.id === STEP.SCROLL[1]));
      const kind = all.find((option) => option.text === OPTION.KIND && typeof option.steps?.[0]?.player === "string");
      guardBodies = {
        [OPTION.GO]: go.steps.filter((step, index) => !(step.type === "choice" && index === go.steps.length - 1)),
        [OPTION.KIND]: kind.steps,
      };
    }
    return guardBodies[text];
  }

  /**
   * t58, t81 and t102: the three menus the dump nests wrongly, as live draws them. The dump's first menu has
   * two options and hangs the other two on the menu after "How do I get in here?".
   */
  function guardMenu(notice) {
    const texts = (notice.options ?? []).map((option) => option?.text);
    if (texts.length === 2 && texts[0] === OPTION.GO && texts[1] === OPTION.GO) {
      notice.options = [notice.options[0], { text: OPTION.KIND }];
    } else if (texts.length === 2 && texts[0] === OPTION.PLACE && texts[1] === OPTION.GET_IN) {
      const all = options(V.GUARDS);
      notice.options = [...notice.options, all.find((option) => option.text === OPTION.CHARGE && typeof option.steps?.[0]?.player === "string"),
        all.find((option) => option.text === OPTION.NO_THANKS)];
    } else if (texts.length === 4 && texts[0] === OPTION.PLACE && texts[1] === OPTION.CHARGE) {
      notice.options = [notice.options[0], notice.options[1], { text: OPTION.GO }];
    }
  }

  // ---- Radimus Erkle -----------------------------------------------------------------------------
  function start(player) {
    if (stage(player) !== STAGE.NOT_STARTED) return;
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA);
    common.advance(player, STAGE.STARTED);
    common.give(player, ITEM.RADIMUS_NOTES);
    player.sendMessage(questStartMessage(player, "Legends' Quest"));
  }

  /** t335: the fee and the copy. Wiki (Radimus notes): the map's progress is lost with the notes. */
  function payForNotes(player) {
    if (hasNotes(player) || coins(player) < NOTES_PRICE) return;
    common.take(player, ITEM.COINS, NOTES_PRICE);
    player.sendMessage(TEXT.PAID);
    // Ours: once the map was finished he hands back the finished one (the stage cannot go back).
    if (stage(player) >= STAGE.MAPPED) common.give(player, ITEM.RADIMUS_NOTES_COMPLETE);
    else {
      common.setAttr(player, common.ATTR.MAP, 0);
      common.give(player, ITEM.RADIMUS_NOTES);
    }
  }

  const canHandIn = (player) => stage(player) === STAGE.GILDED && common.has(player, ITEM.GILDED_TOTEM)
    && common.has(player, ITEM.RADIMUS_NOTES_COMPLETE);

  /** t8299-8304. */
  function handIn(player, offers) {
    // Ours: the two he was shown as the talk began, or neither and the talk ends.
    if (!canHandIn(player) || !offers?.every((offer) => common.stillOffered(offer))) return common.closeChat(player);
    for (const offer of offers) common.takeOffered(player, offer);
    common.advance(player, STAGE.RETURNED);
    common.fade(player, FADE.TO_BLACK);

    const sender = player.getPacketSender();
    const manager = player.getDialogueManager();
    let overlay = true;
    const lift = () => {
      if (!overlay) return;
      overlay = false;
      sender.closeSubInterface(ATMOSPHERE_UID);
    };
    // The lines come with Radimus's shown form as their head (if_setnpchead radimus_erkle 3953).
    const firstText = lineOf(V.RADIMUS_HAND_IN, /^Congratulations, welcome.*building, and I/);
    const first = new NpcDialogue(-1, NPC.RADIMUS, firstText, RADIMUS_NAME, LINES[`${RADIMUS_NAME}|${firstText}`]);
    const secondText = lineOf(V.RADIMUS_HAND_IN, /^Congratulations, welcome.*building and I/);
    let held = null;
    common.talks.show(player, [
      (index, owner) => (held = new ActionDialogue(index, { execute: () => sender.withChatboxOwner(owner, () => first.sendHeld(player)) }, true)),
      (index) => new NpcDialogue(index, NPC.RADIMUS, secondText, RADIMUS_NAME, LINES[`${RADIMUS_NAME}|${secondText}`]),
    ], null, lift);
    const current = common.talks.during(player);
    common.later(player, FADE_HOLD_TICKS, () => {
      if (!overlay || !current()) return;
      common.fade(player, FADE.FROM_BLACK);
      if (manager.getCurrent() === held) manager.advance();
    });
    common.later(player, FADE_SAFETY_TICKS, lift);
  }

  /** The "again" menu as live draws it: five options, by whether the player still has the notes (t250, t322). */
  function againMenu(notice) {
    const texts = new Set(Object.values(OPTION));
    if (!(notice.options ?? []).some((option) => texts.has(option?.text))) return;
    const all = steps(V.RADIMUS_AGAIN).find((step) => step.type === "choice").options;
    const pick = (text, label = text) => {
      const option = all.find((entry) => entry.text === text);
      return { ...option, text: label, condition: undefined };
    };
    notice.options = hasNotes(notice.player)
      ? [pick(OPTION.FORGOTTEN), pick(OPTION.MACHETE), pick(OPTION.CHARCOAL), pick(OPTION.PAPYRUS), pick(OPTION.COMPLETED)]
      : [pick(OPTION.TERRIBLE), pick(OPTION.FORGOTTEN), pick(OPTION.MACHETE, TEXT.LOST_MACHETE), pick(OPTION.CHARCOAL), pick(OPTION.PAPYRUS)];
  }

  // ---- training ----------------------------------------------------------------------------------
  const claimsLeft = (player) => Math.max(0, Math.round((STAGE.TRAINED_4 - stage(player)) / (STAGE.TRAINED_1 - STAGE.RETURNED)));
  let trainingWords = null;
  /** The training's words, from the dump's variant (its menus are nested, so they are laid out here). */
  function training() {
    if (trainingWords) return trainingWords;
    const all = options(V.RADIMUS_GUILD);
    const labels = all.map((option) => option.text);
    const skillLabel = (name) => labels.find((label) => label.replace(/[^a-z]/gi, "").toUpperCase() === name);
    const onward = (menu) => labels.find((label) => new RegExp(`Go to Skill Menu ${menu}\\b`).test(label));
    trainingWords = {
      choose: lineOf(V.RADIMUS_GUILD, /^You can choose \[/),
      increases: byId(V.RADIMUS_GUILD, STEP.TRAINING).text,
      done: lineOf(V.RADIMUS_GUILD, /^Right, that's all the training/),
      decline: all.find((option) => option.text === OPTION.NOT_NOW).steps,
      menus: SKILL_MENUS.map((skills, index) => ({
        skills: skills.map((name) => ({ name, label: skillLabel(name) })),
        onward: onward(((index + 1) % SKILL_MENUS.length) + 1),
      })),
    };
    return trainingWords;
  }
  const skillName = (name) => name.charAt(0) + name.slice(1).toLowerCase();

  /** t8340, t8366, t8379, t8390: "You can choose N skill(s)...", then the first skill menu. */
  function offerTraining(player, convo) {
    const left = claimsLeft(player);
    if (stage(player) < STAGE.RETURNED || common.complete(player)) return;
    if (left <= 0) return finishTraining(player, convo);
    const text = training().choose.replace(/\[four\/three\/two\/one\]/, COUNT_WORDS[left]).replace("skill[s]", left === 1 ? "skill" : "skills");
    common.chain(player, [radimusLine({ spawn: NPC.RADIMUS }, text, LINES[`${RADIMUS_NAME}|${text}`])], () => skillMenu(player, convo, 0));
  }

  function skillMenu(player, convo, index) {
    const menu = training().menus[index];
    common.menu(player, "Select an option", [
      ...menu.skills.map((skill) => [skill.label, () => claim(player, convo, skill.name)]),
      [menu.onward, () => skillMenu(player, convo, (index + 1) % SKILL_MENUS.length)],
    ]);
  }

  /** t8363: the stage, the experience and the box on the click's tick. */
  function claim(player, convo, name) {
    const s = stage(player);
    if (s < STAGE.RETURNED || s >= STAGE.TRAINED_4) return;
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA);
    common.advance(player, s + (STAGE.TRAINED_1 - STAGE.RETURNED));
    player.getSkillManager().addExperiences(Skill[name], TRAINING_XP);
    common.mesbox(player, training().increases.replace("[skill]", skillName(name)), () => {
      common.after(player, TRAINING_GAP_TICKS, () => {
        // Another chat, or a walk out of the hall, ends the training for now.
        if (chatOpen(player) || !near(player, convo?.npc)) return;
        offerTraining(player, convo);
      });
    });
  }

  /** t8400-8401: his last line; continuing it completes the quest. */
  const lastLine = new WeakMap();
  function finishTraining(player, convo) {
    const text = training().done;
    common.chain(player, [radimusLine({ spawn: NPC.RADIMUS }, text, LINES[`${RADIMUS_NAME}|${text}`])], () => complete(player));
    lastLine.set(player, player.getDialogueManager().getCurrent());
  }

  // fa746e61 t8699-8700: Talk-to instead of Continue, with the last line still up.
  // Check before the network handler dismisses a window opened after the click was queued.
  function finalClick(input) {
    const { player, packet } = input;
    if (input.handled || packet?.type !== "npc_option" || packet.clickType !== 1) return;
    const npc = api.core.World.getNpcs().get(packet.index);
    if (npc?.getId() !== NPC.RADIMUS_GUILD || stage(player) !== STAGE.TRAINED_4) return;
    const line = lastLine.get(player);
    if (common.talks.covered(player) || common.talks.gone(player)) {
      input.handled = true;
      return;
    }
    // Anything else open, or nothing, and the click goes the normal way: a fresh talk repeats the final line.
    if (!line || player.getDialogueManager().getCurrent() !== line || !common.talks.holdsBox(player)) return;
    input.handled = true;
    const valid = common.talks.ownsBox(player) && near(player, npc);
    common.talks.stop(player);
    if (valid) complete(player);
  }

  function near(player, npc) {
    if (!npc) return true;
    const a = player.getLocation();
    const b = npc.getLocation();
    return a.getZ() === b.getZ() && Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY())) <= 15;
  }

  /** The Yes/No of the training offer (t8324): the dump has the "No" in a skill menu. */
  function askTraining(player, convo, prompt = "Select an option") {
    common.menu(player, prompt, [
      [OPTION.TRAIN, () => offerTraining(player, convo)],
      [OPTION.NOT_NOW, () => converse(player, "radimus", convo.npc, V.RADIMUS_GUILD, { select: () => training().decline, contentId: convo.contentId })],
    ]);
  }
  function trainingMenu(notice, convo) {
    if (notice.options?.[0]?.text !== OPTION.TRAIN) return false;
    notice.handled = true;
    askTraining(notice.player, convo, notice.prompt);
    return true;
  }

  /** The quest's end, on the recorded continue. False unless the fourth claim is made and the quest not finished. */
  function complete(player) {
    if (stage(player) !== STAGE.TRAINED_4) return false;
    return common.quest().complete(player) !== false;
  }

  /**
   * Saves of the older plugin: it finished the quest at stage 70, with the scroll and the quest points, where
   * 70 now is the fourth claim with Radimus's last line still to continue. A save that has never met this
   * schema and stands at 70 is such a finished quest and moves to 75 with no second reward; every save is then
   * marked, as is any player who starts or claims here, so a 70 reached under this schema stays a 70.
   * To be called at login, before the player can act. Returns true when the save was moved.
   */
  function migrate(player) {
    if ((Number(player.getAttribute(SCHEMA_ATTRIBUTE)) | 0) >= SCHEMA) return false;
    const moved = stage(player) === STAGE.TRAINED_4;
    if (moved) common.quest().setStage(player, STAGE.COMPLETE);
    player.setAttribute(SCHEMA_ATTRIBUTE, SCHEMA);
    return moved;
  }

  // ---- after the quest ---------------------------------------------------------------------------
  /** t8417-8445. */
  function afterQuest(player, npc) {
    const convo = { who: "radimus", npc, spawn: npc?.getId?.() ?? NPC.RADIMUS };
    const line = (text, expression) => radimusLine(convo, text, expression);
    common.chain(player, [line(TEXT.ENJOYING, EXPRESSION.NEUTRAL)], () => common.menu(player, "Select an option", [
      ...TEXT.ENJOYING_OPTIONS.map((answer) => [answer, () => common.chain(player, [
        { player: answer, expression: EXPRESSION.SHIFTY },
        line(TEXT.THATS_NICE, EXPRESSION.BORED),
      ])]),
      [TEXT.ANYTHING, () => common.chain(player, [
        { player: TEXT.ANYTHING, expression: EXPRESSION.QUIZ },
        line(TEXT.DAGGERS, EXPRESSION.CONFIDING),
        { item: ITEM.DARK_DAGGER, text: TEXT.SHOWS_DAGGER },
      ], offerDaggers)],
    ]));
    return true;
  }

  /** t8440-8444: "How many would you like?", then the daggers and their box. */
  function offerDaggers(player) {
    const free = common.freeSlots(player);
    // Ours: with no room the talk ends at the box (no recording asks with a full backpack).
    if (free <= 0) return;
    common.closeChat(player);
    common.talks.creation(player, new CreationMenu(TEXT.HOW_MANY, [ITEM.DARK_DAGGER], {
      execute: (_chosen, amount) => {
        if (!common.complete(player)) return;
        const count = Math.min(common.freeSlots(player), Math.max(0, Math.trunc(Number(amount)) || 0));
        if (!count) return;
        common.give(player, ITEM.DARK_DAGGER, count);
        // Wiki (Transcript:Radimus Erkle): "Radimus gives you [another/[amount]] [dagger/daggers]."
        common.itemBox(player, ITEM.DARK_DAGGER, count === 1 ? TEXT.ANOTHER_DAGGER : `Radimus gives you ${count} daggers.`);
      },
    }, { mode: DAGGER_MENU_MODE, maxAmount: free, lastAmount: 1 }));
  }

  function talkToRadimus(player, npc) {
    const s = stage(player);
    const options = { contentId: NPC.RADIMUS };
    if (s >= STAGE.COMPLETE) return afterQuest(player, npc);
    if (s >= STAGE.TRAINED_4) {
      // Ours: a player who left before his last line hears it on the next Talk-to (live's varp rests at 70).
      talking.set(player, { who: "radimus", npc, spawn: npc?.getId?.() ?? NPC.RADIMUS, contentId: NPC.RADIMUS });
      finishTraining(player, talking.get(player));
      return true;
    }
    if (s > STAGE.RETURNED) {
      const convo = { who: "radimus", npc, spawn: npc?.getId?.() ?? NPC.RADIMUS, contentId: NPC.RADIMUS };
      common.chain(player, [radimusLine(convo, TEXT.HELLO_AGAIN, EXPRESSION.CALM)], () => askTraining(player, convo));
      return true;
    }
    if (s === STAGE.RETURNED) {
      // The first lines and the offer; its menu is answered in trainingMenu.
      return converse(player, "radimus", npc, V.RADIMUS_GUILD, { ...options, select: (list) => list.slice(0, list.findIndex((step) => step.type === "choice") + 1) });
    }
    if (canHandIn(player)) {
      const played = converse(player, "radimus", npc, V.RADIMUS_HAND_IN, options);
      talking.get(player).offers = [ITEM.GILDED_TOTEM, ITEM.RADIMUS_NOTES_COMPLETE].map((id) => common.offered(player, id));
      return played;
    }
    if (s >= STAGE.STARTED) return converse(player, "radimus", npc, V.RADIMUS_AGAIN, options);
    // Ours: a player the guards would not send to him (the grounds can be reached past them) finds him busy,
    // in his own page's words.
    if (!meetsRequirements(player)) return converse(player, "radimus", npc, V.RADIMUS_BUSY, { ...options, page: RADIMUS_PAGE });
    return converse(player, "radimus", npc, V.RADIMUS_START, options);
  }

  // ---- the jungle foresters ----------------------------------------------------------------------
  const talkToForester = (player, npc) => converse(player, "forester", npc, V.FORESTER);

  /**
   * One Small Favour plays on these same foresters (3954/3955) from its start until the mahogany swap (stages 5 to
   * 275): its sections carry the foresters' everyday options too, so it answers the Talk-to, as it does for Rantz.
   * Without this the Talk-to here never reached its selector and the sharpened axe could not be handed over.
   */
  function oneSmallFavourOwnsForester(player) {
    const osf = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "one_small_favour");
    const stage = osf ? osf.getStage(player) : 0;
    return stage > 0 && stage <= OSF_MAHOGANY_STAGE;
  }

  /**
   * Wiki (Transcript:Legends' Quest, "Swinging the bullroarer near a jungle forester"): the forester's answer
   * to a bullroarer swung outside the jungle. The Jungle unit sends the swing and its two messages and calls
   * this a tick later, so only the forester's line of the variant is played.
   */
  function foresterHearsBullroarer(player, forester) {
    if (!forester || !FORESTERS.has(forester.getId?.()) || chatOpen(player)) return false;
    return converse(player, "forester", forester, V.FORESTER_HEARS, { select: (list) => list.filter((step) => step.type !== "message") });
  }

  function itemOnForester(player, npc, itemId) {
    const s = stage(player);
    if (itemId === ITEM.RADIMUS_NOTES_COMPLETE) {
      // Wiki (Bullroarer): during the quest a forester gives another to a player who has none.
      const again = common.complete(player) || (s >= STAGE.BULLROARER && common.has(player, ITEM.BULLROARER));
      return converse(player, "forester", npc, again ? V.FORESTER_NOTES_AGAIN : V.FORESTER_NOTES);
    }
    // Wiki (Transcript:Jungle forester): the oomlie wrap buys a lost bullroarer back.
    // Ours: only once the quest has given one (stage 3), the other items' line before that.
    if (itemId === COOKED_OOMLIE_WRAP && s >= STAGE.BULLROARER) return converse(player, "forester", npc, V.FORESTER_WRAP, { page: FORESTER_PAGE });
    if (itemId === RAW_OOMLIE || itemId === WRAPPED_OOMLIE) return converse(player, "forester", npc, V.FORESTER_RAW, { page: FORESTER_PAGE });
    return converse(player, "forester", npc, V.FORESTER_ITEM);
  }

  /** t1018: the bullroarer, and stage 3 the first time. */
  function handBullroarer(player) {
    if (stage(player) < STAGE.MAPPED) return;
    common.give(player, ITEM.BULLROARER);
    common.advance(player, STAGE.BULLROARER);
  }
  const foresterPronoun = (convo) => (convo.spawn === NPC.FORESTER_F ? "She" : "He");

  // ---- the cupboard in Radimus's hut -------------------------------------------------------------
  const atCupboard = (object) => {
    const at = object?.getLocation?.();
    return Boolean(at) && at.getX() === CUPBOARD.TILE[0] && at.getY() === CUPBOARD.TILE[1] && at.getZ() === CUPBOARD.TILE[2];
  };
  function swapCupboard(player, object, toId, animation, sound) {
    player.performAnimation(new Animation(animation));
    common.sound(player, sound);
    common.worldLater(CUPBOARD_FX.SWAP_TICKS, () => {
      const area = object.getPrivateArea?.() ?? null;
      if (MapObjects.get(object.getId(), object.getLocation(), area) !== object) return;
      const next = new GameObject(toId, object.getLocation().clone(), object.getType(), object.getFace(), area);
      ObjectManager.replaceInPlace(object, next);
      LocRevert.swapped(api.core, object, next);
    });
  }

  /** Wiki (Transcript:Legends' Quest, "Searching the cupboard"). */
  function searchCupboard(player) {
    if (common.complete(player)) {
      // Wiki (Transcript:Radimus Erkle): a member is told to buy his own machetes.
      return converse(player, "radimus", null, V.RADIMUS_CUPBOARD, { page: RADIMUS_PAGE, contentId: NPC.RADIMUS });
    }
    if (hasMachete(player)) return common.mesbox(player, byId(V.CUPBOARD_HELD, STEP.CUPBOARD_HELD).text);
    if (common.freeSlots(player) < 1) return common.itemBox(player, ITEM.MACHETE, byId(V.CUPBOARD_FULL, STEP.CUPBOARD_FULL).text);
    common.give(player, ITEM.MACHETE);
    return common.itemBox(player, ITEM.MACHETE, byId(V.CUPBOARD, STEP.CUPBOARD).text);
  }

  // ---- the dialogue runtime's hooks ----------------------------------------------------------------
  /** Message step id -> `{ items?, statement?, text?(convo), after?(player) }`. */
  const BOXES = new Map([
    ...STEP.SCROLL.map((id) => [id, { statement: true }]),
    [STEP.UNLOCKS, { statement: true }],
    [STEP.NOTES_GIVEN, { items: [ITEM.RADIMUS_NOTES], after: start }],
    [STEP.STERN_LOOK, { statement: true }],
    ...STEP.MUTTERS.map((id) => [id, { statement: true }]),
    [STEP.SHOWS_TOTEM, { statement: true }],
    [STEP.TOTEM_TAKEN, { items: [ITEM.GILDED_TOTEM] }],
    ...STEP.SHOWS_MAP.map((id) => [id, { items: [ITEM.RADIMUS_NOTES_COMPLETE] }]),
    [STEP.COPIES_MAP, { statement: true, text: (convo, text) => text.replace("[He/She]", foresterPronoun(convo)) }],
    [STEP.SHOWS_BULLROARER, { items: [ITEM.BULLROARER] }],
    [STEP.HANDS_BULLROARER, { items: [ITEM.BULLROARER], text: (convo, text) => text.replace(/^He\b/, foresterPronoun(convo)), after: handBullroarer }],
  ]);

  function handleAction(event) {
    const { player } = event;
    if (!player) return;
    const convo = conversationOf(event);
    if (!convo) return;
    const id = event.stepId;
    if (event.kind === "message") {
      if (id === STEP.MARCHES_OFF) { event.handled = true; return; } // sent with the line (guardLine)
      if (id === STEP.NODS) {
        event.handled = true;
        common.spam(player, TEXT.NODS);
        return;
      }
      const box = BOXES.get(id);
      if (!box) return;
      if (box.text) event.text = box.text(convo, String(event.text ?? ""));
      event.box = box.items ? { items: box.items } : { statement: true };
      if (box.after) event.after = () => box.after(player, convo);
      return;
    }
    switch (id) {
      case STEP.NOTES_AGAIN: // the notes went with "Right then..." (t335); the menu comes back (t336)
        event.handled = true;
        event.steps = [byId(V.RADIMUS_AGAIN, STEP.BACK_TO_MENU)];
        return;
      case STEP.WRAP_TAKEN:
        event.handled = true;
        if (!common.has(player, COOKED_OOMLIE_WRAP)) event.end = true;
        else common.take(player, COOKED_OOMLIE_WRAP);
        return;
      case STEP.WRAP_BULLROARER:
        event.handled = true;
        common.give(player, ITEM.BULLROARER);
        return;
      default:
    }
  }

  function handleLine(request) {
    const { player } = request;
    if (!player) return;
    const convo = conversationOf(request);
    if (!convo) return;
    const own = typeof request.step?.player === "string";
    if (own) return;
    const text = String(request.text ?? "");
    if (convo.who === "guard") return guardLine(request, convo);
    if (convo.who !== "radimus") return;
    // The head is the spawn's (if_setnpchead radimus_erkle_hut 10712 / radimus_erkle_guild 10713), whose own
    // definition is unnamed.
    request.speakerId = convo.spawn;
    request.speakerName = RADIMUS_NAME;
    if (text.startsWith("Right then. Please don't lose this one.")) request.before = () => payForNotes(player);
    if (text.startsWith("Well, you've completed the tasks I set you.")) request.after = () => handIn(player, convo.offers);
  }

  function handleMenu(notice) {
    const convo = notice?.player ? talking.get(notice.player) : null;
    if (!convo || notice.npcId !== convo.contentId) return;
    if (convo.who === "guard") return guardMenu(notice);
    if (convo.who !== "radimus") return;
    if (trainingMenu(notice, convo)) return;
    againMenu(notice);
  }

  /**
   * The foresters' menus repeat their questions as jumps, some of them unresolved ("Okay, thanks.", which the
   * page answers with another NPC's line): each is played from the one place it is written out (Wiki).
   */
  function foresterBody(convo, choice) {
    const written = options(V.FORESTER).filter((option) => typeof option.steps?.[0]?.player === "string");
    const key = (text) => String(text ?? "").toLowerCase().replace(/^ok /, "okay ").replace("tribesmen", "tribespeople").replace(/[^a-z]/g, "");
    return written.find((option) => key(option.text) === key(choice.option))?.steps ?? null;
  }

  function handleChoice(choice) {
    const convo = conversationOf(choice);
    if (!convo || (convo.who !== "guard" && convo.who !== "forester")) return;
    const body = convo.who === "guard" ? guardBody(choice.option) : foresterBody(convo, choice);
    if (body) choice.steps = body;
  }

  /** Wiki prose conditions by step id; null leaves the runtime's own answer. */
  function answerCondition(event) {
    const { player, stepId } = event;
    if (!player || !stepId) return null;
    const convo = conversationOf(event);
    if (!convo) return null;
    switch (stepId) {
      case STEP.AT_GATE: return convo.gate === true;
      case STEP.AT_GUARD: return convo.gate !== true;
      case STEP.NOT_ELIGIBLE: return !meetsRequirements(player);
      case STEP.ELIGIBLE: return meetsRequirements(player);
      case STEP.HAS_NOTES: return true;
      case STEP.LOST_NOTES: return !hasNotes(player);
      case STEP.NO_COINS: return coins(player) < NOTES_PRICE;
      default: return null;
    }
  }

  // ---- clicks ---------------------------------------------------------------------------------------
  function npcInteraction(event) {
    const { player, npc, clickType } = event;
    if (!player || !npc || event.handled) return;
    const spawn = npc.getId?.();
    const who = GUARDS.has(spawn) ? "guard" : RADIMUSES.has(spawn) ? "radimus" : FORESTERS.has(spawn) ? "forester" : null;
    if (!who) return;
    const action = event.definition?.getActions?.()?.[clickType - 1];
    if (action !== "Talk-to" && !(action === undefined && clickType === 1)) return;
    if (who === "guard") {
      event.handled = true;
      talkToGuard(player, npc);
      return;
    }
    if (who === "forester" && oneSmallFavourOwnsForester(player)) return;
    if (who === "radimus" ? talkToRadimus(player, npc) : talkToForester(player, npc)) event.handled = true;
  }

  function itemOnNpc(event) {
    const { player, itemId } = event;
    const npc = event.target;
    if (!player || !npc || event.handled || !FORESTERS.has(npc.getId?.())) return;
    if (itemOnForester(player, npc, itemId)) event.handled = true;
  }

  function clickObject(event) {
    const { player, objectId, object } = event;
    if (!player || event.handled || (objectId !== CUPBOARD.CLOSED && objectId !== CUPBOARD.OPEN) || !atCupboard(object)) return;
    const option = String(event.option ?? "").toLowerCase();
    if (objectId === CUPBOARD.CLOSED && option === "open") {
      event.handled = true;
      swapCupboard(player, object, CUPBOARD.OPEN, CUPBOARD_FX.OPEN_ANIM, CUPBOARD_FX.OPEN_SOUND);
    } else if (objectId === CUPBOARD.OPEN && option === "shut") {
      event.handled = true;
      swapCupboard(player, object, CUPBOARD.CLOSED, CUPBOARD_FX.SHUT_ANIM, CUPBOARD_FX.SHUT_SOUND);
    } else if (objectId === CUPBOARD.OPEN && option === "search") {
      event.handled = true;
      searchCupboard(player);
    }
  }

  const published = { gateGuards, talkToGuard, talkToRadimus, talkToForester, foresterHearsBullroarer };
  common.units.talk = { ...(common.units.talk ?? {}), ...published };

  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("player:input", finalClick);
  api.onNpcInteraction(npcInteraction);
  api.onItemOnNpc(itemOnNpc);
  api.onObjectInteraction(clickObject);
  api.onCustomEvent("npc-dialogue:line", handleLine);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:menu", handleMenu);
  api.onCustomEvent("npc-dialogue:choice", handleChoice);
  registerLineAnimations(api);

  unit = { common, published, complete, migrate };
  return unit;
}

const complete = (player) => unit?.complete(player) ?? false;
const migrate = (player) => unit?.migrate(player) ?? false;
/** The registered unit's shared module (tests). */
const registeredCommon = () => unit?.common ?? null;

module.exports = {
  register, registerLineAnimations, complete, migrate, registeredCommon,
  V, STEP, OPTION, TEXT, EXPRESSION, SCHEMA_ATTRIBUTE, NOTES_PRICE, TRAINING_XP, CUPBOARD, CUPBOARD_FX, SKILL_MENUS,
  DAGGER_MENU_MODE, FADE_HOLD_TICKS,
};
