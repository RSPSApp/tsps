/**
 * Underground Pass: its conversations. The words are the dump's ("Underground Pass", aligned with the user's
 * rev 243 capture by osrsreboxed-db#192); this unit picks the variant for each NPC, answers the prose
 * conditions and runs what a conversation does, when the capture does it:
 *
 * - King Lathas (spawn 9228): the quest starts as the player's "There's only one way to find out" is continued
 *   (rsprox.com 8034ff95 t432-433, c8df92f4 t2525-2526): varp 161 to 1, the Koftik bits for
 *   bridge/grid/maze/temple/end set (those Koftiks hidden) and the start message, with his "You'll find the
 *   entrance". It completes when his "For now, I thank you..." is continued (t5958), with the bridge Koftik
 *   hidden; the conversation then carries on to his menu (t5964-5985).
 * - Koftik outside (4528): stage 2 and the bridge Koftik shown as his "Anyway, head on in" shows (t182).
 * - Koftik at the bridge (4529): the damp cloth goes in with its objectbox (t501); continuing it sets
 *   upass_found_bridge and hides the outside Koftik (t503). "What does it say?" opens the Diary of Randas
 *   (t518). Once the bridge is found and before it is crossed, he says the captured "again" lines (t542).
 * - Koftik in the lair (4531) speaks when the player arrives (Maze's `underground-pass:entered-lair`, t3862);
 *   upass_koftik_chat is set as his "Head south" shows (t3911), and he plays his "again" lines from then.
 * - Koftik after Iban (4532): the closing box fades to black, he is hidden and the player stands at the
 *   pass's entrance three ticks on (t5827-5830); the fade lifts a tick later and closes at t5838.
 * - The paladins: the supplies (2 meat pies, stew, 2 bread, attack potion(2), prayer potion(2)) and
 *   upass_paladin_food go with the objectbox_double (t3435); with fewer than seven free slots the "tries to
 *   give" box ends it (t3396, t3410). Then each says "Hello again" with his own name and head (t3509, t3518).
 * - Niloof: stage 7 as "She lives on the platforms above" shows (t4104); the meat pizza and two meat pies and
 *   upass_dwarf_food with the box (t4112). Klank's gauntlets with their objectbox (rsprox t~4170).
 * - Kamen: the sip's two message boxes; with the second the player says "Aaarrgghh!" overhead, Strength goes
 *   up 1 and Agility down 4 (t5199-5201). Kamen's "again" lines are chosen by upass_dwarf_food (t5174).
 * - Every captured line has the chathead animation live sent with it (data/lines.json) and the head of the
 *   spawn spoken to (if_setnpchead caveguide1-6, kinglathas, upass_paladin1-3, cave_slave1-7, upassdwarf1-3).
 * - The Mysterious Voice (npc_say, 49 lines over the run) speaks in the pass from the bridge to the end.
 *
 * Wiki only (not capture-verified): Lathas's second visit and post-quest menu paths, Koftik's other variants'
 * effects, Niloof's later visits and his doll/book replacements, Klank's sale (5,000 coins), Kamen's free food
 * (the same box as Niloof's: meat pizza + meat pie, 3 slots), his food sale's tail and its meat pie, bread and
 * stew (Wiki: Kamen), the disciples (robed: one of four answers at random), Kardia before her cat (the door's
 * own words), the cat's catspeak lines, and Lathas's "far too busy" before Biohazard (his own page).
 *
 * Ours (no capture, no Wiki): the start requirement message (25 Ranged); the Voice's cadence (1 in 100 per
 * tick, fitted to the capture's mean gap of ~104 ticks) and area (Common's PASS_BOXES); Kamen's sale needs a
 * slot per item; Klank's sale hands the gauntlets over without a box; starting Regicide from Lathas's
 * post-quest "Yes." raises Regicide's own start hook.
 */
const LINES = require("./data/lines.json").lines;
const DIARY = require("../quests/data/underground-pass-diary");
const { talkMaySetOff } = require("../../world/LastClick");

const P = "the-underground-pass-";
const V = Object.freeze({
  LATHAS_START: "starting-off",
  LATHAS_AGAIN: "starting-off-talking-to-king-lathas-again",
  LATHAS_FINISH: "finishing-up",
  LATHAS_FINISH_AGAIN: "finishing-up-talking-to-king-lathas-again",
  KOFTIK_OUTSIDE: `${P}talking-to-koftik-or-attempting-to-enter-the-pass`,
  KOFTIK_OUTSIDE_AGAIN: `${P}talking-to-koftik-outside-the-pass-again`,
  KOFTIK_BRIDGE: `${P}talking-to-koftik-at-the-bridge`,
  KOFTIK_BRIDGE_AGAIN: `${P}talking-to-koftik-at-the-bridge-again`,
  KOFTIK_BRIDGE_LOWERED: `${P}talking-to-koftik-after-lowering-the-bridge`,
  KOFTIK_GRID: `${P}talking-to-koftik-at-the-grid-puzzle`,
  KOFTIK_MAZE: `${P}talking-to-koftik-after-the-stone-bridge-maze`,
  KOFTIK_LAIR: `${P}talking-to-koftik-in-iban-s-lair`,
  KOFTIK_LAIR_AGAIN: `${P}talking-to-koftik-again`,
  KOFTIK_END: `${P}talking-to-koftik`,
  KOFTIK_AFTER_IBAN: `${P}talking-to-koftik-outside-the-pass-after-killing-iban`,
  SLAVES: [1, 2, 3, 4, 5, 6, 7].map((n) => `${P}talking-to-the-slaves-slave-${n}`),
  PALADIN: `${P}speaking-to-any-of-the-paladins`,
  PALADIN_AGAIN: `${P}talking-to-the-paladins-again-after-receiving-supplies`,
  NILOOF: `${P}talking-to-niloof`,
  NILOOF_AGAIN: `${P}talking-to-niloof-again`,
  NILOOF_RETURN: `${P}returning-to-niloof`,
  NILOOF_ENCOUNTER: `${P}talking-to-niloof-after-encountering-iban`,
  NILOOF_AFTER: `${P}talking-to-niloof-after-killing-iban`,
  KLANK: `${P}talking-to-klank`,
  KLANK_AGAIN: `${P}talking-to-klank-again`,
  KAMEN: `${P}talking-to-kamen`,
  KAMEN_AGAIN: `${P}talking-to-kamen-again-after-receiving-free-food`,
  DISCIPLE: `${P}talking-to-the-disciples-of-iban-if-not-wearing-zamorak-robes`,
  DISCIPLE_ROBED: `${P}talking-to-the-disciples-of-iban-while-wearing-zamorak-robes`,
  WITCH_BEFORE_NILOOF: `${P}attempting-to-open-the-door-or-search-the-window-of-the-witch-s-house-before-talking-to-niloof`,
  WITCH_LOOKING: `${P}opening-the-witch-s-door-or-searching-window`,
  CAT: `${P}the-witch-s-cat`,
  VOICE: `${P}mysterious-voice`,
});

/** Step ids of the dump (stable across regeneration: they hash the step). */
const STEP = Object.freeze({
  CLOTH_NO_ROOM: "R-NImC", CLOTH_ROOM: "or5ytQ", CLOTH_REFUSED: "hjJkH6", CLOTH_GIVEN: "dKjVQR",
  KOFTIK_IMAGES: "3znvym", KOFTIK_LEADS: "uv92OS",
  PALADIN_NO_ROOM: "gz5oQS", PALADIN_ROOM: "tH5Aa7", PALADIN_REFUSED: "3KurtI", PALADIN_GIVEN: "5VMTyv",
  NILOOF_FOOD_ROOM: "smCzeS", NILOOF_FOOD_NO_ROOM: "VWg2tY", NILOOF_FOOD: "PE6tP2",
  RETURN_WITHOUT: "wlcCLH", RETURN_WITH: "LpPZZl", SHOW_DOLL: "VxbW5F",
  RETURN_DOLL_FULL: "SjUn7L", RETURN_DOLL_ROOM: "148hc0", RETURN_DOLL_REFUSED: "NNpsII", RETURN_DOLL_GIVEN: "lzsRTE",
  RETURN_BOOK_FULL: "qasbHO", RETURN_BOOK_ROOM: "fi7Wrt", RETURN_BOOK_REFUSED: "6wKYjZ", RETURN_BOOK_GIVEN: "Ndmv27",
  LOST_DOLL: "b1tqv1", DOLL_FULL: "oYcEU2", DOLL_ROOM: "wJJOnQ", DOLL_REFUSED: "IjWCs4", DOLL_GIVEN: "mQDqE_",
  LOST_BOOK: "mubow5", BOOK_FULL: "9PH4Zg", BOOK_ROOM: "2PGLSE", BOOK_REFUSED: "SIslEp", BOOK_GIVEN: "37Ws3c",
  KLANK_NO_GAUNTLETS: "E6hoLC", KLANK_NO_ROOM: "MM1W8P", KLANK_ROOM: "5a91_T", KLANK_REFUSED: "9fBj0Y",
  KLANK_GIVEN: "togqjv", KLANK_CONTINUES: "I9f5fO", KLANK_NO_COINS: "eLjI7-",
  KLANK_PAGE_HAS_COINS: "TwL7qI", KLANK_PAGE_NO_COINS: "TeF8xg", KLANK_PAGE_SALE: "86A90e",
  SIP: ["AohvL6", "52VkCl"], BURNS: ["oXUJYQ", "1F36O4"],
  KAMEN_FREE_ROOM: ["Hk4An_", "SpKAkM"], KAMEN_FREE_NO_ROOM: ["RibTsL", "pQkckP"],
  KAMEN_FREE_MISSING: "QTjJcV", KAMEN_FREE_GIVEN: "Vj8ttE", KAMEN_FREE_REFUSED: ["1WL-Yx", "EcMgXd"],
  // The sale after the brew; the "Well maybe a good meal?" menu reaches the same steps (osrsreboxed-db#194 anchors).
  KAMEN_SALE_NO_ROOM: ["sZpzIc"], KAMEN_SALE_NO_COINS: ["Wfkek9"],
  KAMEN_SALE_OK: ["SoqzZq"], KAMEN_SALE_GIVEN: ["W5Jrt0"],
  REGICIDE_NO_REQS: "eumAOL", REGICIDE_UNKNOWN: "Mw_lTN", REGICIDE_REQS: "JFOT5p", REGICIDE_YES: "W65Mvn",
  DISCIPLE_ATTACKS: "gLZYTX",
  CAT_CATSPEAK: "44HR14",
});
/** Our message step in the dump's {{missing}} box of Kamen's first free food (Wiki: same words and pictures). */
const KAMEN_FREE_BOX = { type: "message", text: "The dwarf gives you some food.", id: "upass-kamen-free-food" };

/** Koftik's own page, before the quest: the cave entrance (Upper asks through `underground-pass:entrance`). */
const KOFTIK_PAGE_ENTER = "standard-dialogue-attempting-to-enter-the-underground-pass";
/** Koftik's own page after the quest: its staff conditions (true = "has Iban's staff") and the box that gives one. */
const KOFTIK_PAGE = "Koftik";
const KOFTIK_AFTER = "after-underground-pass";
/** King Lathas's own page: his "far too busy" line, before Biohazard. */
const LATHAS_PAGE = "King Lathas";
const LATHAS_BUSY = "standard-dialogue";
const KOFTIK_STAFF_STEPS = new Map([["3Fpogc", true], ["gWDyy-", false], ["fL6gBJ", true], ["U_RQve", false]]);
const KOFTIK_GIVES_STAFF = new Set(["I9dDfC", "RcPkDh"]);
const KLANK_ATTRIBUTE = "quest.underground_pass.klank_gauntlets";
const ENTRANCE = [2481, 9717, 0]; // t5830: the teleport after Koftik's last box
const CATSPEAK = [4677, 6544];
const REGICIDE_HOOK = "quest:regicide:start";
const KLANK_PRICE = 5000;
const KAMEN_PRICE = 75;
/** King Lathas's offer. */
const START_PROMPT = "Start the Underground Pass quest?";
/** Wiki (Underground Pass, Details): recommended, not required. */
const RECOMMENDED = Object.freeze({ COMBAT: 60, AGILITY: 50, THIEVING: 50 });
/** Fitted: 49 lines from t653 to t5675 (mean gap ~104 ticks). */
const VOICE_CHANCE = 1 / 100;

function createHandlers(api, common) {
  const { PAGE, STAGE, BIT, NPC, ITEM, FADE } = common;
  const { loadTranscripts, giveReward, questStartMessage, openBook, getRegisteredQuests } = require("../QuestRuntime");
  /** Every talk here is over once its player is out of it: a line left open gives no stage and no item (Chats.UndergroundPass.js). */
  const { chats } = common;
  const playTalk = chats.play;
  const { Skill, ChatType } = api.core;

  const LATHAS = NPC.LATHAS;
  const KOFTIKS = [NPC.KOFTIK_OUTSIDE, NPC.KOFTIK_BRIDGE, NPC.KOFTIK_GRID, NPC.KOFTIK_MAZE, NPC.KOFTIK_TEMPLE, NPC.KOFTIK_END];
  const QUEST_NPCS = new Set([LATHAS, ...KOFTIKS, ...NPC.SLAVES, ...NPC.PALADINS, NPC.NILOOF, NPC.KLANK, NPC.KAMEN,
    NPC.MONK, NPC.WITCH, NPC.CAT]);

  // ---- reading the dump ----------------------------------------------------------------------
  function steps(variant) {
    const found = loadTranscripts(api)?.[PAGE]?.variants?.[variant];
    if (!Array.isArray(found)) throw new Error(`${PAGE}: no "${variant}" transcript`);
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
  const byId = (variant, id) => flat(steps(variant)).find((step) => step.id === id);

  // ---- state ---------------------------------------------------------------------------------
  const stage = (player) => common.stage(player);
  const inventory = (player) => player.getInventory();
  const wearing = (player, id) => player.getEquipment?.()?.contains?.(id) === true;
  const owns = (player, id) => common.has(player, id) || wearing(player, id);
  const carriesDollAndBook = (player) => common.has(player, ITEM.DOLL) && common.has(player, ITEM.OLD_JOURNAL);
  const coins = (player) => inventory(player).getAmount(ITEM.COINS);
  const take = (player, id, amount) => { inventory(player).delete(id, amount); };
  const give = (player, id, amount = 1) => giveReward(player, id, amount);
  /** Held, worn or banked: what the Wiki's "If the player has Iban's staff" asks. */
  const ownsAnywhere = (player, id) => common.has(player, id) || wearing(player, id)
    || (player.getBanks?.() ?? []).some((bank) => (bank?.getAmount?.(id) ?? 0) > 0);
  /** Any form of Iban's staff, held, worn or banked. */
  const ownsStaff = (player) => ITEM.STAFF_FORMS.some((id) => ownsAnywhere(player, id));
  const level = (player, skill) => player.getSkillManager().getMaxLevel(skill);
  const otherQuest = (key) => getRegisteredQuests().find((entry) => entry.key === key);
  const otherStage = (player, key) => otherQuest(key)?.getStage(player) ?? 0;
  const robed = (player) => wearing(player, ITEM.ZAMORAK_TOP) && wearing(player, ITEM.ZAMORAK_BOTTOM);
  const klankGave = (player) => common.savedInt(player, KLANK_ATTRIBUTE, 0, 1) === 1;

  /** The spawn the player's current conversation of ours is with (its head and its lines' effects). */
  const talking = new WeakMap();

  // ---- requirements (Wiki: 25 Ranged, Biohazard) ---------------------------------------------
  function startRequirementsMissing(player) {
    const missing = [];
    // Wiki: 25 Ranged, boostable, so the current level counts.
    if (player.getSkillManager().getCurrentLevel(Skill.RANGED) < 25) missing.push("You need a Ranged level of at least 25 to start this quest.");
    return missing;
  }
  // Wiki (Regicide, Requirements): 56 Agility is "not required to start"; only Crafting is checked here.
  const regicideReady = (player) => level(player, Skill.CRAFTING) >= 10;

  /**
   * The box before Lathas's offer. The recorded warning mentions skills alone (rsprox.com 8034ff95 t419).
   * Ours: the combat sentences, other quests' wording (Dragon Slayer I, Fairytale I).
   */
  function startWarning(player) {
    const lowSkill = level(player, Skill.AGILITY) < RECOMMENDED.AGILITY || level(player, Skill.THIEVING) < RECOMMENDED.THIEVING;
    if (player.getSkillManager().getCombatLevel() >= RECOMMENDED.COMBAT) {
      return lowSkill ? "Before starting this quest, be aware that one or more of your skill levels are lower than recommended." : null;
    }
    return `Before starting this quest, be aware that your combat level is lower than the recommended level of ${RECOMMENDED.COMBAT}.`
      + (lowSkill ? " One or more of your skill levels are also lower than recommended." : "");
  }
  function handleMenu(notice) {
    if (notice.playing?.page === PAGE && notice.prompt === START_PROMPT) notice.warning = startWarning(notice.player);
  }

  // ---- variants -------------------------------------------------------------------------------
  function koftikVariant(player, spawn) {
    const s = stage(player);
    if (s < STAGE.STARTED) return null; // his own page before the quest
    switch (spawn) {
      case NPC.KOFTIK_OUTSIDE:
        if (s >= STAGE.DOLL) return V.KOFTIK_AFTER_IBAN;
        return s < STAGE.KOFTIK ? V.KOFTIK_OUTSIDE : V.KOFTIK_OUTSIDE_AGAIN;
      case NPC.KOFTIK_BRIDGE:
        if (s >= STAGE.BRIDGE) return V.KOFTIK_BRIDGE_LOWERED;
        return common.hasBit(player, BIT.FOUND_BRIDGE) ? V.KOFTIK_BRIDGE_AGAIN : V.KOFTIK_BRIDGE;
      case NPC.KOFTIK_GRID: return V.KOFTIK_GRID;
      case NPC.KOFTIK_MAZE: return V.KOFTIK_MAZE;
      case NPC.KOFTIK_TEMPLE: return common.hasBit(player, BIT.KOFTIK_CHAT) ? V.KOFTIK_LAIR_AGAIN : V.KOFTIK_LAIR;
      case NPC.KOFTIK_END: return V.KOFTIK_END;
      default: return null;
    }
  }

  function niloofVariant(player) {
    const s = stage(player);
    if (s >= STAGE.COMPLETE && otherStage(player, "song_of_the_elves") > 0) return null;
    if (s >= STAGE.DOLL) return V.NILOOF_AFTER;
    if (s >= STAGE.TEMPLE) return V.NILOOF_ENCOUNTER;
    // Returning from the witch's house: with the doll and book he hears about them; without either he hands
    // back what is missing (Wiki transcript, "Returning to Niloof").
    if (s >= STAGE.CHEST) return V.NILOOF_RETURN;
    if (s >= STAGE.NILOOF) return V.NILOOF_AGAIN;
    return s >= STAGE.LAIR ? V.NILOOF : null;
  }

  function dwarfVariant(player, spawn) {
    const s = stage(player);
    if (s < STAGE.LAIR) return null;
    if (s >= STAGE.COMPLETE && otherStage(player, "song_of_the_elves") > 0) return null;
    if (spawn === NPC.NILOOF) return niloofVariant(player);
    if (spawn === NPC.KLANK) return klankGave(player) || owns(player, ITEM.GAUNTLETS) ? V.KLANK_AGAIN : V.KLANK;
    if (spawn === NPC.KAMEN) return common.hasBit(player, BIT.DWARF_FOOD) ? V.KAMEN_AGAIN : V.KAMEN;
    return null;
  }

  function lathasVariant(player) {
    const s = stage(player);
    if (s === STAGE.NOT_STARTED) return V.LATHAS_START;
    if (s < STAGE.DOLL) return V.LATHAS_AGAIN;
    if (s < STAGE.COMPLETE) return V.LATHAS_FINISH;
    // Post-quest he is Regicide's (its messenger, then its own lines) once that quest has begun.
    return otherStage(player, "regicide") === 0 ? V.LATHAS_FINISH_AGAIN : null;
  }

  /** `{ variant, select? }` for a spawn, or null when this quest has nothing to say there. */
  function conversationFor(player, spawn) {
    const s = stage(player);
    if (spawn === LATHAS) {
      const variant = lathasVariant(player);
      return variant && { variant };
    }
    // After the quest Koftik outside talks from his own page (Wiki: Koftik, "After Underground Pass"), where he
    // hands back a lost Iban's staff; stage 10 keeps the quest page's "informed the king" lines.
    if (spawn === NPC.KOFTIK_OUTSIDE && s >= STAGE.COMPLETE) return { page: KOFTIK_PAGE, variant: KOFTIK_AFTER };
    if (KOFTIKS.includes(spawn)) {
      const variant = koftikVariant(player, spawn);
      return variant && { variant };
    }
    const slave = NPC.SLAVES.indexOf(spawn);
    if (slave >= 0) return { variant: V.SLAVES[slave] };
    if (NPC.PALADINS.includes(spawn)) {
      if (s >= STAGE.COMPLETE) return null; // the dump's post-quest line is historical
      return { variant: common.hasBit(player, BIT.PALADIN_FOOD) ? V.PALADIN_AGAIN : V.PALADIN };
    }
    // After the quest Klank talks from his own page (Transcript:Klank, after-completing
    // variant), not the quest-page gauntlets sale talks; Song of the Elves yields as below.
    if (spawn === NPC.KLANK && s >= STAGE.COMPLETE && otherStage(player, "song_of_the_elves") === 0) {
      return { page: "Klank", variant: "standard-dialogue-after-completing-underground-pass" };
    }
    if (spawn === NPC.NILOOF || spawn === NPC.KLANK || spawn === NPC.KAMEN) {
      const variant = dwarfVariant(player, spawn);
      return variant && { variant };
    }
    if (spawn === NPC.MONK) {
      return { variant: robed(player) ? V.DISCIPLE_ROBED : V.DISCIPLE };
    }
    if (spawn === NPC.WITCH) {
      if (common.hasBit(player, BIT.GAVECAT)) return null; // her busy box is Lair's
      return { variant: s < STAGE.NILOOF ? V.WITCH_BEFORE_NILOOF : V.WITCH_LOOKING };
    }
    if (spawn === NPC.CAT) {
      if (!CATSPEAK.some((id) => wearing(player, id))) return null; // her "Miaoww" is Lair's
      return { variant: V.CAT, select: (list) => list.find((step) => step.id === STEP.CAT_CATSPEAK)?.steps ?? [] };
    }
    return null;
  }

  /** Plays a spawn's conversation; false when there is none of ours. */
  function talkTo(player, spawn, npc = null) {
    const found = conversationFor(player, spawn);
    if (!found) return false;
    talking.set(player, spawn);
    const contentId = npc?.getContentId?.(player) ?? spawn;
    return playTalk(player, contentId, found.page ?? PAGE, found.variant, found.select, npc) !== false;
  }

  // ---- conditions -----------------------------------------------------------------------------
  /** Wiki prose conditions by step id; undefined leaves the runtime's own answer. */
  function answer(player, stepId) {
    const slots = common.freeSlots(player);
    switch (stepId) {
      case STEP.CLOTH_NO_ROOM: return slots < 1;
      case STEP.CLOTH_ROOM: return slots >= 1;
      case STEP.PALADIN_NO_ROOM: return slots < 7;
      case STEP.PALADIN_ROOM: return slots >= 7;
      case STEP.NILOOF_FOOD_ROOM: return slots >= 3;
      case STEP.NILOOF_FOOD_NO_ROOM: return slots < 3;
      case STEP.RETURN_WITHOUT: return !carriesDollAndBook(player);
      case STEP.RETURN_WITH: return carriesDollAndBook(player);
      // The lost doll's box: a slot is needed only when there's no doll to give back.
      case STEP.RETURN_DOLL_FULL: return !owns(player, ITEM.DOLL) && slots < 1;
      case STEP.RETURN_DOLL_ROOM: return owns(player, ITEM.DOLL) || slots >= 1;
      case STEP.RETURN_BOOK_FULL: return !owns(player, ITEM.OLD_JOURNAL) && slots < 1;
      case STEP.RETURN_BOOK_ROOM: return owns(player, ITEM.OLD_JOURNAL) || slots >= 1;
      case STEP.LOST_DOLL: return !owns(player, ITEM.DOLL);
      case STEP.DOLL_FULL: return slots < 1;
      case STEP.DOLL_ROOM: return slots >= 1;
      case STEP.LOST_BOOK: return !owns(player, ITEM.OLD_JOURNAL);
      // The doll took a slot by now.
      case STEP.BOOK_FULL: return slots < 1;
      case STEP.BOOK_ROOM: return slots >= 1;
      case STEP.KLANK_NO_GAUNTLETS: return !owns(player, ITEM.GAUNTLETS);
      case STEP.KLANK_NO_ROOM: return slots < 1;
      case STEP.KLANK_ROOM: return slots >= 1;
      case STEP.KLANK_NO_COINS: return coins(player) < KLANK_PRICE;
      // His own page's after-completion sale branch (same price).
      case STEP.KLANK_PAGE_HAS_COINS: return coins(player) >= KLANK_PRICE;
      case STEP.KLANK_PAGE_NO_COINS: return coins(player) < KLANK_PRICE;
      case STEP.REGICIDE_NO_REQS: return !regicideReady(player);
      case STEP.REGICIDE_UNKNOWN: return false;
      case STEP.REGICIDE_REQS: return regicideReady(player);
      default:
        if (STEP.KAMEN_SALE_NO_ROOM.includes(stepId)) return slots < KAMEN_SALE.length;
        if (STEP.KAMEN_SALE_NO_COINS.includes(stepId)) return coins(player) < KAMEN_PRICE;
        if (STEP.KAMEN_SALE_OK.includes(stepId)) return true;
        if (STEP.KAMEN_FREE_ROOM.includes(stepId)) return slots >= 3;
        if (STEP.KAMEN_FREE_NO_ROOM.includes(stepId)) return slots < 3;
        return undefined;
    }
  }
  function answerCondition({ player, stepId, pages }) {
    if (player && KOFTIK_STAFF_STEPS.has(stepId)) return KOFTIK_STAFF_STEPS.get(stepId) === ownsStaff(player);
    if (!player || !stepId) return null;
    if (pages && !pages.some((entry) => entry.page === PAGE)
      && !(stepId === STEP.KLANK_PAGE_HAS_COINS || stepId === STEP.KLANK_PAGE_NO_COINS)) return null;
    const result = answer(player, stepId);
    return typeof result === "boolean" ? result : null;
  }

  // ---- what lines do --------------------------------------------------------------------------
  const at = (stages, run) => (player) => { if ([].concat(stages).includes(stage(player))) run(player); };

  function start(player) {
    if (stage(player) !== STAGE.NOT_STARTED) return;
    common.advance(player, STAGE.STARTED);
    common.koftik(player, { bridge: 1, grid: 1, maze: 1, temple: 1, end: 1 });
    player.sendMessage(questStartMessage(player, "Underground Pass"));
  }
  function meetKoftik(player) {
    if (stage(player) !== STAGE.STARTED) return;
    common.advance(player, STAGE.KOFTIK);
    common.koftik(player, { bridge: 0 });
  }
  /**
   * Wiki (Underground Pass): "all quest items will be removed upon completing the quest. In order to keep the
   * desired quest item(s), it/they should be dropped before speaking to King Lathas". The inventory only (the
   * Wiki doesn't mention the bank); Iban's staff and Klank's gauntlets are rewards and stay. So does the
   * history of Iban: each public hand-in clears the piece of railing's slot and leaves the book's (8034ff95 t3852, c8df92f4 t5875).
   */
  const QUEST_ITEMS = Object.freeze([...ITEM.ORBS, ITEM.DAMP_CLOTH, ITEM.RAILING, ITEM.UNICORN_HORN, ...ITEM.BADGES,
    ITEM.CAT, ITEM.DOLL, ITEM.JOURNAL, ...ITEM.AMULETS, ITEM.DOVE, ITEM.SHADOW, ITEM.DWARF_BREW,
    ITEM.ASHES]);
  function removeQuestItems(player) {
    const inventory = player.getInventory();
    for (const id of QUEST_ITEMS) {
      const amount = inventory.getAmount(id);
      if (amount > 0) inventory.delete(id, amount);
    }
    inventory.refreshItems?.();
  }

  function complete(player) {
    if (stage(player) !== STAGE.DOLL) return;
    removeQuestItems(player);
    const talk = chats.current(player);
    common.quest().complete(player);
    // His menu comes after it: a window or another feature's box over that keeps the scroll until it closes (ours).
    if (talk) talk.ended = chats.waitOut;
    common.koftik(player, { bridge: 1 });
  }

  /** `${who}|${text}` -> effects as the line shows (SHOWN) or once it is continued (AFTER). */
  let effects = null;
  function table() {
    if (effects) return effects;
    const SHOWN = new Map(), AFTER = new Map();
    const add = (map, who, text, run) => {
      if (typeof text !== "string" || !text) throw new Error(`${PAGE}: an effect has no line to hang on`);
      const key = `${who}|${text}`;
      map.set(key, [...(map.get(key) ?? []), run]);
    };
    const lineOf = (variant, match) => {
      const step = flat(steps(variant)).find((entry) => (entry.type === "line" || typeof entry.player === "string")
        && match.test(entry.player ?? entry.text));
      return step?.player ?? step?.text;
    };
    // Lathas: 8034ff95 t433 and the capture's t5958.
    add(AFTER, "lathas", lineOf(V.LATHAS_START, /^There's only one way to find out/), start);
    add(AFTER, "lathas", lineOf(V.LATHAS_FINISH, /^For now, I thank you/), complete);
    // Koftik outside: t182 (and his answer to "I'll take my chances.", 243/923505 t619, which ends the same conversation).
    add(SHOWN, "koftik", lineOf(V.KOFTIK_OUTSIDE, /^Anyway, head on in/), meetKoftik);
    add(SHOWN, "koftik", lineOf(V.KOFTIK_OUTSIDE, /^Very well adventurer/), meetKoftik);
    // Koftik in the lair: t3911 (the "again" lines end the same way).
    add(SHOWN, "koftik", lineOf(V.KOFTIK_LAIR, /^Head south and through the tunnel/), (player) => common.setBit(player, BIT.KOFTIK_CHAT));
    // Niloof: t4104.
    add(SHOWN, "niloof", lineOf(V.NILOOF, /^She lives on the platforms above/), at(STAGE.LAIR, (player) => common.advance(player, STAGE.NILOOF)));
    // Klank's sale (Wiki: 5,000 coins; no box is written for it).
    add(AFTER, "klank", lineOf(V.KLANK_AGAIN, /^Okay then, I'll take a pair/), (player) => {
      if (coins(player) < KLANK_PRICE || common.freeSlots(player) < 1) return;
      take(player, ITEM.COINS, KLANK_PRICE);
      give(player, ITEM.GAUNTLETS);
    });
    effects = { SHOWN, AFTER };
    return effects;
  }

  function group(spawn) {
    if (spawn === LATHAS) return "lathas";
    if (KOFTIKS.includes(spawn)) return "koftik";
    if (NPC.SLAVES.includes(spawn)) return "slave";
    if (NPC.PALADINS.includes(spawn)) return "paladin";
    if (spawn === NPC.NILOOF) return "niloof";
    if (spawn === NPC.KLANK) return "klank";
    if (spawn === NPC.KAMEN) return "kamen";
    if (spawn === NPC.MONK) return "disciple";
    if (spawn === NPC.WITCH) return "witch";
    if (spawn === NPC.CAT) return "cat";
    return null;
  }
  /** The spawn of the conversation an event belongs to: the clicked NPC's, else the one we started. */
  function spawnOf(event) {
    const id = event.npc?.getId?.();
    if (QUEST_NPCS.has(id)) return id;
    return talking.get(event.player) ?? null;
  }
  const named = (name) => (typeof name === "string" && name && name !== "null" ? name : undefined);
  const ours = (event) => event.playing?.page === PAGE;

  function handleLine(request) {
    const { player } = request;
    if (!player || !(ours(request) || request.playing?.page === "Klank")) return;
    const spawn = spawnOf(request);
    const who = group(spawn);
    if (!who) return;
    const own = typeof request.step?.player === "string";
    const text = String(request.text ?? "");

    // Kamen's sip: the player's cry is an overhead (t5201), said with the second box (handleAction).
    if (who === "kamen" && own && text === "Aaarrgghh!") { request.skip = true; return; }
    // Kardia speaks through her door overhead, as Lair's door has her.
    if (who === "witch" && !own) {
      request.skip = true;
      (request.npc ?? null)?.forceChat?.(text);
      return;
    }

    const name = own ? "player" : (request.step?.speaker ?? request.definition?.getName?.());
    // The capture's heads are the spawns' (if_setnpchead caveguide5 4531, upass_paladin3 9212, ...), and a
    // paladin's lines carry his own name.
    if (!own) {
      request.speakerId = spawn;
      // The spawn's own definition is unnamed ("null"); its shown form (8987-8989) carries the name.
      if (who === "paladin") request.speakerName = named(request.definition?.getName?.()) ?? request.step?.speaker;
      else request.speakerName ??= request.step?.speaker ?? request.definition?.getName?.();
    }
    const line = `${who === "paladin" && !own ? request.speakerName : name}|${text}`;
    // A row for one NPC's conversation alone comes before the speaker's own.
    const anim = LINES[`${spawn}:${line}`] ?? LINES[line];
    if (Number.isInteger(anim)) request.expression = anim;

    const { SHOWN, AFTER } = table();
    const key = `${who}|${text}`;
    // On Klank's own page the sale exchange runs on the sale message step (handleAction),
    // after his affordability condition: charging here would flip that condition's answer.
    const skipAfter = who === "klank" && request.playing?.page === "Klank";
    for (const [map, slot] of [[SHOWN, "before"], [AFTER, "after"]]) {
      if (skipAfter && slot === "after") continue;
      const runs = map.get(key);
      if (!runs) continue;
      const earlier = request[slot];
      request[slot] = () => { earlier?.(); runs.forEach((run) => run(player)); };
    }
  }

  // ---- boxes, hand-outs and actions -------------------------------------------------------------
  const ATTACK_POTION_2 = 123; // 2dose1attack (t3435's box)
  const PRAYER_POTION_2 = 141;
  const PALADIN_SUPPLIES = [[ITEM.MEAT_PIE, 2], [ITEM.STEW, 1], [ITEM.BREAD, 2], [ATTACK_POTION_2, 1], [PRAYER_POTION_2, 1]];
  const DWARF_FOOD = [[ITEM.MEAT_PIZZA, 1], [ITEM.MEAT_PIE, 2]];
  // Wiki (Kamen): "a 'dinner' of meat pie, bread, and stew" for 75 coins (28 Hitpoints in all).
  const KAMEN_SALE = [[ITEM.STEW, 1], [ITEM.MEAT_PIE, 1], [ITEM.BREAD, 1]];
  const PALADIN_BOX = [ATTACK_POTION_2, ITEM.MEAT_PIE];
  const FOOD_BOX = [ITEM.MEAT_PIZZA, ITEM.MEAT_PIE];
  const handOut = (player, list) => list.forEach(([id, amount]) => give(player, id, amount));

  /** Message step id -> { items?, statement?, run?(player, event) }. */
  const BOXES = new Map([
    [STEP.CLOTH_REFUSED, { items: [ITEM.DAMP_CLOTH] }],
    [STEP.CLOTH_GIVEN, {
      items: [ITEM.DAMP_CLOTH],
      run: (player) => give(player, ITEM.DAMP_CLOTH),
      // t503: on its continue.
      after: (player) => { common.setBit(player, BIT.FOUND_BRIDGE); common.koftik(player, { outside: 1 }); },
    }],
    [STEP.PALADIN_REFUSED, { items: PALADIN_BOX }],
    [STEP.PALADIN_GIVEN, { items: PALADIN_BOX, run: (player) => {
      if (common.hasBit(player, BIT.PALADIN_FOOD)) return;
      handOut(player, PALADIN_SUPPLIES);
      common.setBit(player, BIT.PALADIN_FOOD);
    } }],
    [STEP.NILOOF_FOOD, { items: FOOD_BOX, run: (player) => {
      if (common.hasBit(player, BIT.DWARF_FOOD)) return;
      handOut(player, DWARF_FOOD);
      common.setBit(player, BIT.DWARF_FOOD);
    } }],
    [STEP.SHOW_DOLL, { items: [ITEM.DOLL] }],
    [STEP.DOLL_REFUSED, { items: [ITEM.DOLL] }],
    [STEP.DOLL_GIVEN, { items: [ITEM.DOLL], run: (player) => { if (!owns(player, ITEM.DOLL)) give(player, ITEM.DOLL); } }],
    [STEP.BOOK_REFUSED, { items: [ITEM.OLD_JOURNAL] }],
    [STEP.RETURN_DOLL_REFUSED, { items: [ITEM.DOLL] }],
    [STEP.RETURN_DOLL_GIVEN, { items: [ITEM.DOLL], run: (player) => { if (!owns(player, ITEM.DOLL)) give(player, ITEM.DOLL); } }],
    [STEP.RETURN_BOOK_REFUSED, { items: [ITEM.OLD_JOURNAL] }],
    [STEP.RETURN_BOOK_GIVEN, { items: [ITEM.OLD_JOURNAL], run: (player) => { if (!owns(player, ITEM.OLD_JOURNAL)) give(player, ITEM.OLD_JOURNAL); } }],
    [STEP.BOOK_GIVEN, { items: [ITEM.OLD_JOURNAL], run: (player) => { if (!owns(player, ITEM.OLD_JOURNAL)) give(player, ITEM.OLD_JOURNAL); } }],
    [STEP.KLANK_REFUSED, { items: [ITEM.GAUNTLETS] }],
    [STEP.KLANK_GIVEN, { items: [ITEM.GAUNTLETS], run: (player) => {
      if (!owns(player, ITEM.GAUNTLETS)) give(player, ITEM.GAUNTLETS);
      player.setAttribute(KLANK_ATTRIBUTE, 1);
    } }],
    ...STEP.SIP.map((id) => [id, { statement: true }]),
    ...STEP.BURNS.map((id) => [id, { statement: true, run: (player) => {
      // t5201: the cry overhead, Strength 60 -> 61 and Agility 73 -> 69 with this box.
      player.forceChat("Aaarrgghh!");
      const skills = player.getSkillManager();
      const strength = skills.getCurrentLevel(Skill.STRENGTH);
      // `true`: the stat update goes to the client with the box (update_stat strength/agility at t5201).
      skills.setCurrentLevel(Skill.STRENGTH, Math.max(strength, Math.min(strength + 1, skills.getMaxLevel(Skill.STRENGTH) + 1)), true);
      skills.setCurrentLevel(Skill.AGILITY, Math.max(0, skills.getCurrentLevel(Skill.AGILITY) - 4), true);
    } }]),
    ...STEP.KAMEN_FREE_REFUSED.map((id) => [id, { items: FOOD_BOX }]),
    ...[STEP.KAMEN_FREE_GIVEN, KAMEN_FREE_BOX.id].map((id) => [id, { items: FOOD_BOX, run: (player) => {
      if (common.hasBit(player, BIT.DWARF_FOOD)) return;
      handOut(player, DWARF_FOOD);
      common.setBit(player, BIT.DWARF_FOOD);
    } }]),
    ...STEP.KAMEN_SALE_GIVEN.map((id) => [id, { items: [ITEM.STEW, ITEM.MEAT_PIE], run: (player) => {
      if (coins(player) < KAMEN_PRICE) return;
      take(player, ITEM.COINS, KAMEN_PRICE);
      handOut(player, KAMEN_SALE);
    } }]),
    [STEP.KOFTIK_IMAGES, { statement: true }],
    [STEP.KOFTIK_LEADS, { statement: true, holdTicks: 4, run: (player) => leadOut(player) }],
  ]);

  /**
   * t5827-5838: fade to black, Koftik hidden and the player at the entrance on t5830, fade back on t5831. The fade goes with the
   * box, by its Continue (rsprox.com 8034ff95 t3741-3748) or however else it closes.
   */
  function leadOut(player) {
    const token = common.hold(player, { quiet: true });
    common.fade(player, FADE.TO_BLACK);
    common.scene(player, [
      [3, () => {
        common.koftik(player, { end: 1 });
        common.moveTo(player, ENTRANCE);
        chats.carry(player);
      }],
      [4, () => {
        common.fade(player, FADE.FROM_BLACK);
        common.fadeWithChat(player);
        common.release(player, token, true);
      }],
    ], () => {
      common.release(player, token, true);
      common.closeFade(player);
    }, { chat: chats.current(player)?.owner });
  }

  function handleAction(event) {
    const { player } = event;
    if (!player) return;
    // The diary is the transcript's own interface action, whoever plays it.
    if (event.action === "open_interface" && event.target === "Diary of Randas") {
      event.handled = true;
      event.end = true;
      // After the dialogue's own close, which takes open interfaces with it.
      queueMicrotask(() => openBook(player, DIARY.title, DIARY.pages));
      return;
    }
    // Klank's own-page sale message: the guarded exchange (5000 coins, a free slot), reached
    // only inside his has-enough-coins branch.
    if (event.kind === "message" && event.stepId === STEP.KLANK_PAGE_SALE) {
      if (common.freeSlots(player) < 1) {
        // The refusal as its own box, staying open until Continue; handled stops the sale lines after this step.
        player.getDialogueManager().startDialogues(
          new api.core.DialogueChainBuilder().add(new api.core.StatementDialogue(0, "Klank tries to give you some gauntlets but you don't have enough room for them."))
        );
        event.handled = true;
        return;
      }
      if (coins(player) >= KLANK_PRICE) {
        take(player, ITEM.COINS, KLANK_PRICE);
        give(player, ITEM.GAUNTLETS);
      }
      event.box = { items: [ITEM.GAUNTLETS] };
      return;
    }
    // Koftik's own page after the quest: "Koftik gives you a staff." The Wiki (Iban's staff, Reobtaining) says it
    // is the broken staff, repaired by the Dark Mage. Ours: a full pack drops it at the player's feet.
    if (event.kind === "message" && KOFTIK_GIVES_STAFF.has(event.stepId)) {
      if (!ownsStaff(player)) give(player, ITEM.BROKEN_STAFF);
      event.box = { items: [ITEM.BROKEN_STAFF] }; // a hand-out's item box, as the quest's other hand-outs
      return;
    }
    if (!ours(event)) return;
    const id = event.stepId;
    if (event.kind === "message") {
      const box = BOXES.get(id);
      if (!box || (id === STEP.KOFTIK_LEADS && !talkMaySetOff(event))) return;
      box.run?.(player, event);
      event.box = box.items ? { items: box.items } : { statement: true };
      if (box.holdTicks) event.box.holdTicks = box.holdTicks;
      if (box.after) event.after = () => box.after(player);
      return;
    }
    switch (id) {
      case STEP.KLANK_CONTINUES: { // t4153: the gauntlets' lines follow his joke
        const resume = byId(V.KLANK, STEP.KLANK_NO_GAUNTLETS);
        event.handled = true;
        event.steps = resume ? [resume] : [];
        return;
      }
      case STEP.KAMEN_FREE_MISSING:
        event.handled = true;
        event.steps = [KAMEN_FREE_BOX];
        return;
      case STEP.REGICIDE_YES: // "Continues in Transcript:Regicide": Regicide's own start
        event.handled = true;
        event.end = true;
        queueMicrotask(() => api.emitCustomEvent("npc-dialogue:hook", { player, npc: event.npc ?? null, npcId: NPC.LATHAS_HEAD, hook: REGICIDE_HOOK }));
        return;
      case STEP.DISCIPLE_ATTACKS: {
        event.handled = true;
        event.end = true;
        const npc = event.npc;
        if (npc && typeof npc.getCombat === "function") queueMicrotask(() => npc.getCombat().attack(player));
        return;
      }
      default:
    }
  }

  // ---- clicks and arrivals ------------------------------------------------------------------------
  /** NPCs other quests also talk through (Lathas: Biohazard, Making History, Regicide, ...; the dwarves: Song of the Elves). */
  const SHARED = new Set([LATHAS, NPC.NILOOF, NPC.KLANK, NPC.KAMEN, ...KOFTIKS]);
  /** True when another quest's variant hook answers for this NPC now: its conversation comes first. */
  function claimedElsewhere(event) {
    const answer = api.core.PluginManager?.emitNpcDialogueVariant?.({
      player: event.player, npc: event.npc, npcId: event.npcId, definition: event.definition, pages: [],
    });
    const page = typeof answer === "object" ? answer?.page : undefined;
    return Boolean(answer) && page !== PAGE;
  }

  function npcInteraction(event) {
    const { player, npc, clickType } = event;
    if (!player || !npc) return;
    const spawn = npc.getId?.();
    if (!QUEST_NPCS.has(spawn)) return;
    const action = event.definition?.getActions?.()?.[clickType - 1];
    if (action !== "Talk-to") return;
    if (!conversationFor(player, spawn)) return;
    if (SHARED.has(spawn) && claimedElsewhere(event)) return;
    if (spawn === LATHAS && stage(player) === STAGE.NOT_STARTED) {
      // Before Biohazard he is too busy (Wiki: Transcript:King Lathas, "Standard dialogue").
      if (!common.questComplete(player, "biohazard")) {
        const contentId = npc?.getContentId?.(player) ?? spawn;
        if (playTalk(player, contentId, LATHAS_PAGE, LATHAS_BUSY, undefined, npc) !== false) event.handled = true;
        return;
      }
      const missing = startRequirementsMissing(player);
      if (missing.length) {
        event.handled = true;
        missing.forEach((text) => player.sendMessage(text));
        return;
      }
    }
    if (talkTo(player, spawn, npc)) event.handled = true;
  }

  /**
   * t3862: Koftik speaks as the player arrives in the lair (Maze's event, on the arrival box's Continue). Busy and the fade
   * stay up until he is done (rsprox.com 8034ff95 t2108-2145, c8df92f4 t4151-4186).
   */
  function enteredLair({ player }) {
    if (!player || common.hasBit(player, BIT.KOFTIK_CHAT) || stage(player) < STAGE.LAIR) return;
    const koftik = nearestNpc(NPC.KOFTIK_TEMPLE, player.getLocation(), 15);
    talking.set(player, NPC.KOFTIK_TEMPLE);
    if (playTalk(player, koftik?.getContentId?.(player) ?? NPC.KOFTIK_HEAD, PAGE, V.KOFTIK_LAIR, undefined, koftik) !== false) {
      chats.current(player).takesOver = true;
    }
  }

  function nearestNpc(id, location, range) {
    let best = null;
    let bestDistance = Infinity;
    for (const npc of api.core.World?.getNpcs?.() ?? []) {
      if (!npc || npc.getId() !== id) continue;
      const loc = npc.getLocation();
      if (loc.getZ() !== location.getZ()) continue;
      const distance = Math.max(Math.abs(loc.getX() - location.getX()), Math.abs(loc.getY() - location.getY()));
      if (distance <= range && distance < bestDistance) { best = npc; bestDistance = distance; }
    }
    return best;
  }

  /**
   * `underground-pass:entrance` { player, npc?, handled }: Upper asks before letting the player into the cave
   * (3213). Before Koftik's talk (stage < 2) Koftik answers instead (Wiki: "Talking to Koftik or attempting to
   * enter the pass"); before the quest, his own page's "attempting to enter" lines. Sets `handled` when a
   * conversation started, so the entrance does nothing more.
   */
  function entrance(request) {
    const { player } = request ?? {};
    if (!player || request.handled) return;
    const s = stage(player);
    if (s >= STAGE.KOFTIK) return;
    const koftik = request.npc ?? nearestNpc(NPC.KOFTIK_OUTSIDE, player.getLocation(), 15);
    talking.set(player, NPC.KOFTIK_OUTSIDE);
    const contentId = koftik?.getContentId?.(player) ?? NPC.KOFTIK_HEAD;
    const started = s === STAGE.NOT_STARTED
      ? playTalk(player, contentId, "Koftik", KOFTIK_PAGE_ENTER, undefined, koftik)
      : playTalk(player, contentId, PAGE, V.KOFTIK_OUTSIDE, undefined, koftik);
    if (started !== false) request.handled = true;
  }

  // ---- the Mysterious Voice -----------------------------------------------------------------------
  /** The pass below West Ardougne and Iban's lair (the capture hears it at x 2305-2491, y 9603-9915; lair z1). */
  const inThePass = (location) => common.inPass(location);
  let voices = null;
  const voiceLines = () => (voices ??= flat(steps(V.VOICE)).filter((step) => step.type === "line").map((step) => step.text));
  function voice(player) {
    const s = stage(player);
    // From the bridge's fall until the doll is in the pit: the capture's last voice is t5675, none follows t5752 in
    // the pass, and Koftik says they've stopped (t5798).
    if (s < STAGE.BRIDGE || s >= STAGE.DOLL) return;
    const location = player.getLocation?.();
    if (!location || !inThePass(location) || Math.random() >= VOICE_CHANCE) return;
    const lines = voiceLines();
    sayVoice(player, lines[Math.floor(Math.random() * lines.length)]);
  }
  /** As live sends it: an npc_say chat line "Mysterious Voice|<line>" (t653 and on). */
  function sayVoice(player, line) {
    player.getPacketSender().sendTypedMessage(ChatType.NPC_SAY, `Mysterious Voice|${line}`);
  }

  function dialogueAction(event) {
    handleAction(event);
    chats.finishAction(event);
  }

  const talks = { V, STEP, talkTo, entrance, conversationFor, answer, sayVoice, voiceLines, inThePass };
  return {
    answerCondition, npcInteraction, handleLine, dialogueAction, handleMenu,
    enteredLair, entrance, voice, talks,
  };
}

function register(api, common) {
  const handlers = createHandlers(api, common);
  api.persistAttribute(KLANK_ATTRIBUTE, 0);
  api.onNpcDialogueCondition(handlers.answerCondition);
  api.onNpcInteraction(handlers.npcInteraction);
  api.onCustomEvent("npc-dialogue:line", handlers.handleLine);
  api.onCustomEvent("npc-dialogue:action", handlers.dialogueAction);
  api.onCustomEvent("npc-dialogue:menu", handlers.handleMenu);
  api.onCustomEvent("underground-pass:entered-lair", handlers.enteredLair);
  api.onCustomEvent("underground-pass:entrance", handlers.entrance);
  common.onPassTick(handlers.voice);
  return handlers.talks;
}

module.exports = { register, V, STEP, KLANK_ATTRIBUTE, ENTRANCE, VOICE_CHANCE };
