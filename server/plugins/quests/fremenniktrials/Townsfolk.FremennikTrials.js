/**
 * Rellekka's townsfolk around The Fremennik Trials, where no trial unit answers:
 *
 * - While the quest runs, those not on the council play the quest page's "not a council member" talk
 *   (rsprox 1002313 t701 Bjorn, t707 Eldgrim, t2390 Agnar; the rest the Wiki's transcript).
 * - Once it is complete, each townsperson's own page has an after-the-quest talk, and live plays it
 *   (rsprox 1002313 t7650-t8337: Eldgrim, Thora, Askeladden, Sigli, Inga, Skulgrimen, Thorvald,
 *   Sigmund, Haskell, Torfinn, Agnar, Yrsa, Peer and Swensen all greet the player by their Fremennik
 *   name). The trial units stop answering then.
 *
 * It is registered after every quest (Quests.plugin.js), so a later Fremennik quest that owns one of
 * these NPCs in its own stage window (The Fremennik Isles, Lunar Diplomacy, Olaf's Quest, The
 * Fremennik Exiles, Dragon Slayer II ...) answers first; this is only the fallback.
 */
const QuestRuntime = require("../QuestRuntime");
const { createTalkGuard, followTalks } = require("./Talk.FremennikTrials");
const { ownsAnywhere } = require("../OwnedItems.Quests");

const QUEST_KEY = "fremennik_trials";
const QUEST_PAGE = "The Fremennik Trials";
/** The quest page and its two helpers' own, whose talks are the quest file's to guard. */
const QUEST_PAGES = new Set([QUEST_PAGE, "Fossegrimen", "Council workman"]);
const NOT_COUNCIL = "the-non-council-members-";
/** The Sailor's op3 version, not his Talk-to. */
const NOT_COUNCIL_EXTRA = "-travelling-to-miscellania-during-the-trials";
/** Waterbirth Island lies west of Rellekka's harbour. */
const WATERBIRTH_MAX_X = 2580;
/** Ungael lies far west of Rellekka's harbour. */
const UNGAEL_MAX_X = 2400;

/** Page -> its after-quest variant, or a function of the player for pages with more than one. */
const AFTER = new Map([
  // Before The Fremennik Exiles (its plugin claims him while it can start or runs; rsprox 1002313 t7551).
  ["Brundt the Chieftain", (player) => questDone(player, "the_fremennik_exiles")
    ? "standard-dialogue-after-the-fremennik-exiles" : "standard-dialogue-before-the-fremennik-exiles"],
  ["Eldgrim", "after-the-fremennik-trials"],
  ["Bjorn", "after-the-fremennik-trials"],
  ["Thora the Barkeep", "after-the-fremennik-trials"],
  ["Askeladden", (player) => onWaterbirth(player)
    ? "after-completing-the-fremennik-trials-waterbirth-island" : "after-completing-the-fremennik-trials-rellekka"],
  ["Sigli the Huntsman", "after-the-fremennik-trials"],
  ["Inga", "after-the-fremennik-trials"],
  ["Skulgrimen", "after-the-fremennik-trials"],
  ["Thorvald the Warrior", "after-the-fremennik-trials"],
  ["Sigmund The Merchant", "after-the-fremennik-trials"],
  // His after-quest "Can I come?" sails for free (Wiki rewards; rsprox 1002313 t8049-8081).
  ["Jarvald", (player) => onWaterbirth(player)
    ? "standard-dialogue-after-the-fremennik-trials-waterbirth-island" : "standard-dialogue-after-the-fremennik-trials-rellekka"],
  ["Haskell", "after-the-fremennik-trials-but-before-the-fremennik-exiles"],
  // After Dragon Slayer II his page has its own talks, at Rellekka and on Ungael (west of Rellekka).
  ["Torfinn", (player) => !questDone(player, "dragon_slayer_ii") ? "after-the-fremennik-trials-but-before-dragon-slayer-ii"
    : player.getLocation().getX() < UNGAEL_MAX_X ? "after-dragon-slayer-ii-ungael" : "after-dragon-slayer-ii-rellekka"],
  ["Agnar", "after-the-fremennik-trials"],
  ["Yrsa", "after-the-fremennik-trials"],
  ["Peer the Seer", "standard-dialogue-after-the-fremennik-trials-without-a-skeletal-piece"],
  ["Reinn (Sunset Coast)", "standard-dialogue-after-completing-the-fremennik-trials"],
  ["Swensen the Navigator", "after-the-fremennik-trials"],
  ["Olaf the Bard", "after-the-fremennik-trials"],
  ["Fish monger", "after-the-fremennik-trials"],
  ["Manni the Reveller", "after-the-fremennik-trials"],
  ["Lalli", "after-the-fremennik-trials"],
  ["Longhall Bouncer", "after-completing-the-bard-s-trial"],
]);

const talk = createTalkGuard((page) => AFTER.has(page));
/** What follows their last line is the ferries', set after our handlers, which hold that click to where the talk was had themselves. */
const FERRYMEN = new Set(["Jarvald", "Haskell", "Torfinn"]);
const holdLine = (event) => FERRYMEN.has(event.playing?.page) ? talk.checkLine(event) : talk.holdLine(event);

function questDone(player, key) {
  const request = { player, key, complete: false };
  api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

function questBegun(player, key) {
  const request = { player, key, started: false };
  api.emitCustomEvent("quest:is-started", request);
  return request.started === true || questDone(player, key);
}

function onWaterbirth(player) {
  return player.getLocation().getX() < WATERBIRTH_MAX_X;
}

const quest = () => QuestRuntime.getRegisteredQuests().findLast((entry) => entry.key === QUEST_KEY);

function questComplete(player) {
  return Boolean(quest()?.isComplete(player));
}

function questRunning(player) {
  const q = quest();
  return Boolean(q) && q.getStage(player) >= 1 && !q.isComplete(player);
}

/**
 * From the dialogue index: NPC id -> its page among those above, and NPC id -> its "not a council
 * member" variant on the quest page. `talkers`: everyone with a page this quest guards.
 */
function pagesById(index) {
  const byId = new Map();
  const notCouncil = new Map();
  const talkers = new Set();
  for (const [id, entries] of Object.entries(index ?? {})) {
    for (const entry of entries ?? []) {
      const page = String(entry.page ?? "").replace(/^Transcript:/, "");
      if (AFTER.has(page) || QUEST_PAGES.has(page)) talkers.add(Number(id));
      if (AFTER.has(page) && !byId.has(Number(id))) byId.set(Number(id), page);
      if (page !== QUEST_PAGE) continue;
      const variant = (entry.variants ?? []).find((name) => name.startsWith(NOT_COUNCIL) && !name.endsWith(NOT_COUNCIL_EXTRA));
      if (variant) notCouncil.set(Number(id), variant);
    }
  }
  return { byId, notCouncil, talkers };
}

/**
 * Whether this quest has the talk of a Talk-to: it chose the variant, before any other quest, for the player as they are now.
 * The Fish monger's is the Thieving plugin's while he remembers a theft from his stall (Stalls.Thieving.js).
 */
const STALL_THEFTS = "thieving:stall-thefts";
function ownTalk({ player, npc, npcId, definition }) {
  ensurePages();
  if (!talkerIds.has(npcId)) return false;
  if (pageById.get(npcId) === "Fish monger" && player.getAttribute(STALL_THEFTS)?.fish) return false;
  const choice = core.PluginManager.emitNpcDialogueVariant({ player, npc, npcId, definition });
  if (!choice) return false;
  const { page, variant } = typeof choice === "string" ? { variant: choice } : choice;
  if (questComplete(player)) {
    const own = townsfolkVariant({ npcId, player });
    return own !== null && own.page === page && own.variant === variant;
  }
  const data = require("../../../data/definitions/npc-dialogues.json");
  return (page ? [page] : [...QUEST_PAGES, ...AFTER.keys()]).some((name) =>
    (QUEST_PAGES.has(name) || AFTER.has(name)) && Object.hasOwn(data[name]?.variants ?? {}, variant));
}

let pageById = null;
let notCouncilById = null;
let talkerIds = null;

function townsfolkVariant({ npcId, player }) {
  ensurePages();
  if (!player) return null;
  if (questRunning(player)) {
    const variant = notCouncilById.get(npcId);
    return variant ? { page: QUEST_PAGE, variant } : null;
  }
  const page = pageById.get(npcId);
  if (!page || !questComplete(player)) return null;
  const variant = AFTER.get(page);
  return { page, variant: typeof variant === "function" ? variant(player) : variant };
}

// ---- what those talks ask and hand out --------------------------------------------------------------

const FLEECE_PRICE = 1000;
/** Jarvald's armour-component talk names these (Transcript:Jarvald, "Fremennik armour components"). */
const ARMOUR_COMPONENTS = ["dagannoth hide", "rock-shell chunk", "rock-shell shard", "rock-shell splinter",
  "skull piece", "ribcage piece", "fibula piece", "circular hide", "flattened hide", "stretched hide"];

let core = null;
let api = null;

/**
 * Brundt before The Fremennik Exiles (rsprox 1002313 t7551-t7563): only "Ask for a quest. | Ask about
 * anything else." until Lunar Diplomacy / Mountain Daughter are started; asking for a quest while the
 * Exiles' requirements are unmet (its plugin would have claimed him otherwise) is his "Not at the
 * moment" answer and then the requirements message box.
 */
const BRUNDT_OPTIONS = new Map([
  ["Ask about a Seal of Passage.", "lunar_diplomacy"],
  ["Ask about the mountain camp.", "mountain_daughter"],
]);
const ASK_FOR_QUEST = "Ask for a quest.";
const NO_QUEST_LINE = "Do you have any quests?";
const NOT_AT_THE_MOMENT = "Not at the moment";
const EXILES_REQUIREMENTS = "You do not meet all of the requirements to start The Fremennik Exiles quest.";

function brundtMenu(notice) {
  ensurePages();
  const { player, npcId } = notice;
  if (!player || pageById.get(npcId) !== "Brundt the Chieftain" || !questComplete(player)) return;
  const options = notice.options ?? [];
  // Only his before-the-Exiles talk's own option: the Exiles start talk has an "Ask for a quest." too.
  const own = beforeExilesAsk();
  if (!own || !options.some((option) => option.text === ASK_FOR_QUEST && JSON.stringify(option.steps) === own)) return;
  notice.options = options
    .filter((option) => !BRUNDT_OPTIONS.has(option.text) || questBegun(player, BRUNDT_OPTIONS.get(option.text)))
    .map((option) => option.text !== ASK_FOR_QUEST ? option
      : { ...option, steps: [...notQuestSteps(), { type: "message", text: EXILES_REQUIREMENTS }] });
}

/** The steps (as JSON) of "Ask for a quest." in Brundt's standard-dialogue-before-the-fremennik-exiles. */
let beforeExilesAskSteps;
function beforeExilesAsk() {
  if (beforeExilesAskSteps !== undefined) return beforeExilesAskSteps;
  const steps = require("../../../data/definitions/npc-dialogues.json")["Brundt the Chieftain"]
    ?.variants?.["standard-dialogue-before-the-fremennik-exiles"];
  const option = (steps ?? []).flatMap((step) => step.type === "choice" ? step.options ?? [] : []).find((o) => o.text === ASK_FOR_QUEST);
  beforeExilesAskSteps = option ? JSON.stringify(option.steps) : null;
  return beforeExilesAskSteps;
}

/** His "Do you have any quests?" / "Not at the moment ..." from the same page's hello menu. */
function notQuestSteps() {
  const page = require("../../../data/definitions/npc-dialogues.json")["Brundt the Chieftain"];
  let found = null;
  (function walk(value) {
    if (found || !value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach(walk);
    if (value.text === NO_QUEST_LINE && Array.isArray(value.steps)
      && value.steps.some((step) => String(step.npc ?? step.text ?? "").startsWith(NOT_AT_THE_MOMENT))) {
      found = value.steps;
      return;
    }
    Object.values(value).forEach(walk);
  })(page);
  return found ?? [];
}

/** Message boxes, not chat: Brundt's requirements line and Mord's and Maria's refusals (t7557, t7989-t8014). */
const BOX_STEPS = new Set(["tp-Z16", "XLYr8c"]);
function brundtBox(action) {
  if (action.kind !== "message") return;
  if (action.text === EXILES_REQUIREMENTS || BOX_STEPS.has(action.stepId)) action.box = { statement: true };
}

const inventory = (player) => player.getInventory();
const freeSlots = (player) => inventory(player).getFreeSlots();
/** Unnoted only: Askeladden "will not accept noted items for these trades" (Wiki: Askeladden). */
const unnoted = (item) => item?.getDefinition?.()?.isNoted?.() !== true;
const holdsNamed = (player, name) => inventory(player).getValidItems().some((item) =>
  unnoted(item) && String(item.getDefinition?.()?.getName?.() ?? "").toLowerCase() === name);
const petRockKept = (player) => ownsAnywhere(api, player, core.ItemIdentifiers.PET_ROCK);

/**
 * Askeladden on Waterbirth after the quest (Transcript:Askeladden): kegs of beer for 700 coins each, and
 * one cooked lobster per dagannoth part, all at once or one group at a time.
 */
const KEG_PRICE = 700;
const MAX_COINS = 2147483647;
const PART_GROUPS = [
  ["dagannoth hide"],
  ["rock-shell chunk", "rock-shell shard", "rock-shell splinter"],
  ["fibula piece", "ribcage piece", "skull piece"],
  ["circular hide", "flattened hide", "stretched hide"],
];
const ALL_PARTS = PART_GROUPS.flat();
const itemName = (item) => String(item?.getDefinition?.()?.getName?.() ?? "").toLowerCase();
const kegs = (player) => inventory(player).getAmount(core.ItemIdentifiers.KEG_OF_BEER);
const hasParts = (player, names = ALL_PARTS) => names.some((name) => holdsNamed(player, name));
const everyGroup = (player) => PART_GROUPS.every((names) => hasParts(player, names));

/** Only as many kegs as the coin stack can take: nothing is sold for coins that would not arrive. Whether any was sold. */
function sellKegs(player, count) {
  const room = Math.floor((MAX_COINS - inventory(player).getAmount(core.ItemIdentifiers.COINS)) / KEG_PRICE);
  const sold = Math.min(count, kegs(player), room);
  if (sold <= 0) return false;
  inventory(player).deleteNumber(core.ItemIdentifiers.KEG_OF_BEER, sold);
  inventory(player).adds(core.ItemIdentifiers.COINS, sold * KEG_PRICE);
  return true;
}

/** The single part an item-on Askeladden trade is waiting on, by player. */
const pendingPartTrade = new WeakMap();

/** The one part used on Askeladden goes, and a lobster comes back. Whether it was traded. */
function tradeOnePart(player) {
  const itemId = pendingPartTrade.get(player);
  pendingPartTrade.delete(player);
  if (!itemId || !inventory(player).contains(itemId, 1)) return false;
  inventory(player).deleteNumber(itemId, 1);
  QuestRuntime.giveReward(player, core.ItemIdentifiers.LOBSTER, 1);
  return true;
}

/** Each part named goes, and a lobster for each (to the floor if it should not fit). Whether any was traded. */
function tradeParts(player, names) {
  const inv = inventory(player);
  let traded = 0;
  inv.getItems().forEach((item, slot) => {
    if (!item || !unnoted(item) || !names.includes(itemName(item))) return;
    traded += Math.max(1, item.getAmount?.() ?? 1);
    inv.setItem(slot, new core.Item(-1, 0));
  });
  inv.refreshItems();
  if (traded > 0) QuestRuntime.giveReward(player, core.ItemIdentifiers.LOBSTER, traded);
  return traded > 0;
}

/** The talks (`playing`) whose fleece is paid for. */
const paidTalks = new WeakSet();
function payForFleece(player, playing) {
  if (inventory(player).getAmount(core.ItemIdentifiers.COINS) < FLEECE_PRICE || !playing) return false;
  inventory(player).deleteNumber(core.ItemIdentifiers.COINS, FLEECE_PRICE);
  paidTalks.add(playing);
  return true;
}

/** What does not fit goes on the floor: the coins are already paid. */
function handOverFleece(player, playing) {
  if (!playing || !paidTalks.delete(playing)) return false;
  QuestRuntime.giveReward(player, core.ItemIdentifiers.GOLDEN_FLEECE, 1);
  return true;
}

/** Condition text -> answer, for the pages above only. Whether a Colosseum title is reached, the Colosseum plugin answers. */
function colosseumRankReached(player, rank) {
  const request = { player, rank, reached: false };
  api.emitCustomEvent("colosseum:has-rank", request);
  return request.reached === true;
}

const CONDITIONS = new Map([
  // Reinn's after-Trials Colosseum branch (Transcript:Reinn (Sunset Coast)).
  ["If the player is a Rookie:", (player) => !colosseumRankReached(player, "Brawler")],
  ["If the player is Brawler or higher:", (player) => colosseumRankReached(player, "Brawler")],
  ["If the player's inventory is full:", (player) => freeSlots(player) <= 0],
  ["If the player has inventory space but doesn't have a pet rock in their inventory, bank, or player-owned house:",
    (player) => freeSlots(player) > 0 && !petRockKept(player)],
  ["If the player has inventory space and has a pet rock in their inventory, bank, or player-owned house:",
    (player) => freeSlots(player) > 0 && petRockKept(player)],
  ["If the player has enough coins:", (player) => inventory(player).getAmount(core.ItemIdentifiers.COINS) >= FLEECE_PRICE],
  ["If the player does not have enough coins:", (player) => inventory(player).getAmount(core.ItemIdentifiers.COINS) < FLEECE_PRICE],
  ["If the player has Fremennik armour components", (player) => ARMOUR_COMPONENTS.some((name) => holdsNamed(player, name))],
  // Brundt's "(Charm) Can I have a new name?" ends on "[new Fremennik name] [honorific]": ours has no
  // rename, so the option stays hidden (live showed four options, 1002313 t7563).
  ["If the player is wearing a ring of Charos(a):", () => false],
  ["If the player has space in their inventory:", (player) => freeSlots(player) > 0],
  ["If the player doesn't have any Kegs of Beer or animal parts in their inventory:", (player) => !kegs(player) && !hasParts(player)],
  ["If the player only has Kegs of Beer in their inventory:", (player) => kegs(player) > 0 && !hasParts(player)],
  ["If the player only has animal parts in their inventory:", (player) => !kegs(player) && hasParts(player)],
  ["If the player has both Kegs of Beer and animal parts in their inventory:", (player) => kegs(player) > 0 && hasParts(player)],
  ["If the player has no more Kegs of beer to sell:", (player) => kegs(player) <= 0],
  ["If the player has more Kegs of beer to sell:", (player) => kegs(player) > 0],
  ["If the player has doesn't have every type of animal part to sell:", (player) => !everyGroup(player)],
  ["If the player has every type of animal part to sell:", (player) => everyGroup(player)],
  ["If the player has any regular Dagannoth hides in their inventory:", (player) => hasParts(player, PART_GROUPS[0])],
  ["If the player has any Rock-shell chunks, Rock-shell shards, or Rock-shell splinters in their inventory:", (player) => hasParts(player, PART_GROUPS[1])],
  ["If the player has any Fibula pieces, Ribcage pieces, or Skull pieces in their inventory:", (player) => hasParts(player, PART_GROUPS[2])],
  ["If the player has any Circular hides, Flattened hides, or Stretched hides in their inventory:", (player) => hasParts(player, PART_GROUPS[3])],
]);
const HAS_ITEM = /^If the player has (?:an? )?([a-z' -]+):$/i;

function answerCondition({ player, npcId, text }) {
  ensurePages();
  if (!player || !pageById.has(npcId) || !questComplete(player)) return null;
  const value = String(text ?? "").trim();
  const known = CONDITIONS.get(value);
  if (known) return known(player);
  // Jarvald's "If the player has a skull piece:" and the like.
  const item = HAS_ITEM.exec(value)?.[1]?.toLowerCase();
  return item && ARMOUR_COMPONENTS.includes(item) ? holdsNamed(player, item) : null;
}

/**
 * Hand-outs by step id: Askeladden's new pet rock, Lalli's fleece for 1,000 coins (Wiki: The Fremennik Trials). One that
 * answers false found nothing to take any more (the coins, kegs or parts left the pack during the talk): the talk ends there.
 */
const ACTIONS = new Map([
  ["JdNEob", (player) => QuestRuntime.giveReward(player, core.ItemIdentifiers.PET_ROCK, 1)],
  ["8crW88", (player) => QuestRuntime.giveReward(player, core.ItemIdentifiers.PET_ROCK, 1)],
  ["-DoHQL", payForFleece],
  ["7l2lk5", handOverFleece],
  ["w-VJub", (player) => sellKegs(player, kegs(player))],
  ["g1agAw", (player) => tradeOnePart(player)],
  ["Y5BiSE", (player) => tradeParts(player, ALL_PARTS)],
  ["Lg0hW-", (player) => tradeParts(player, PART_GROUPS[0])],
  ["nEmUve", (player) => tradeParts(player, PART_GROUPS[1])],
  ["xYgTeC", (player) => tradeParts(player, PART_GROUPS[2])],
  ["riWfdL", (player) => tradeParts(player, PART_GROUPS[3])],
]);

/** "You sell Askeladden a Keg of Beer." is the one-keg sale itself (its line still shows). */
const SELL_ONE_KEG = new Set(["8XXesy", "p60THq"]);

function handleAction(event) {
  ensurePages();
  if (!FERRYMEN.has(event.playing?.page) && talk.endsAt(event)) return;
  if (event.kind === "message" && SELL_ONE_KEG.has(event.stepId) && event.player && questComplete(event.player)) {
    if (!sellKegs(event.player, 1)) event.handled = event.end = true;
    return;
  }
  const act = ACTIONS.get(event.stepId);
  if (!act || !event.player || !pageById.has(event.npcId) || !questComplete(event.player)) return;
  event.handled = true;
  if (act(event.player, event.playing) === false) event.end = true;
}

/**
 * Torfinn after Dragon Slayer II: his "Yes please." branch ends before its "Player is transported to ..."
 * step (Transcript:Torfinn writes {{tact|end}} first), so the runner never reaches it. The trip (the
 * ferries' ungael / ungael-back routes) starts as the player's line is continued.
 */
const TORFINN_YES = "Yes please.";
function torfinnTrip(event) {
  ensurePages();
  const { player, npcId } = event;
  if (!player || pageById.get(npcId) !== "Torfinn" || String(event.text ?? "") !== TORFINN_YES) return;
  if (!questComplete(player) || !questDone(player, "dragon_slayer_ii")) return;
  const route = player.getLocation().getX() < UNGAEL_MAX_X ? "ungael-back" : "ungael";
  event.after = () => api.emitCustomEvent("ferries:travel", { player, npc: event.npc, startedOn: event.startedOn, route });
}

/**
 * The quest page writes some "not a council member" options as continuing on the NPC's own page
 * ({{topt|What Jarvald is doing.|quest=no}}): the dump gives them no steps. While the quest runs they
 * take that option's steps from the NPC's own before-the-Trials talk (Jarvald's at Rellekka or on
 * Waterbirth, by where the player is).
 */
function ownPageOptions(notice) {
  ensurePages();
  const { player, npcId } = notice;
  if (!player || !notCouncilById.has(npcId) || !questRunning(player)) return;
  const options = notice.options ?? [];
  if (!options.some((option) => !option.steps?.length)) return;
  const own = ownBeforeTrials(npcId, player);
  if (!own) return;
  notice.options = options.map((option) => {
    if (option.steps?.length) return option;
    const steps = optionSteps(own, option.text);
    return steps ? { ...option, steps } : option;
  });
}

/** The NPC's own page's before-the-Trials variant (the Waterbirth one when the player is there). */
function ownBeforeTrials(npcId, player) {
  const dialogues = require("../../../data/definitions/npc-dialogues.json");
  const index = require("../../../data/definitions/npc-dialogue-index.json");
  for (const entry of index[String(npcId)] ?? []) {
    const page = String(entry.page ?? "").replace(/^Transcript:/, "");
    if (page === QUEST_PAGE) continue;
    const names = (entry.variants ?? []).filter((name) => name.includes("before-the-fremennik-trials"));
    const name = names.find((n) => onWaterbirth(player) === n.includes("waterbirth")) ?? names[0];
    const steps = name ? dialogues[page]?.variants?.[name] : null;
    if (steps) return steps;
  }
  return null;
}

function optionSteps(steps, text) {
  let found = null;
  (function walk(value) {
    if (found || !value || typeof value !== "object") return;
    if (Array.isArray(value)) return value.forEach(walk);
    if (value.text === text && Array.isArray(value.steps) && value.steps.length) { found = value.steps; return; }
    Object.values(value).forEach(walk);
  })(steps);
  return found;
}

function ensurePages() {
  if (pageById) return;
  ({ byId: pageById, notCouncil: notCouncilById, talkers: talkerIds } = pagesById(require("../../../data/definitions/npc-dialogue-index.json")));
}

/** Rellekka citizens whose failed-pickpocket shout is theirs alone after the Trials (dump variants, overhead). */
const SHOUT_NAMES = new Set(["Agnar", "Borrokar", "Freidir", "Inga", "Jennella", "Lanzig", "Lensa", "Pontak", "Sassilik"]);
const SHOUT_LINES = [
  "You shame us, [Fremennik name]!",
  "How can you steal from me, [Fremennik name]?",
  "You have betrayed your heritage, [Fremennik name]!",
  "Why would you try to steal from me, [Fremennik name]?",
];
/** Pickpocket's shadow-veil notice chance (Pickpocket.Thieving.js): unnoticed picks draw no shout. */
const SHADOW_VEIL_CHANCE = 0.15;

function pickpocketShout({ player, method, npcId, npc }) {
  if (!player || !npc || method !== "pickpocket" || !SHOUT_NAMES.has(core.NpcDefinition.forId(npcId)?.getName?.())) return;
  if (!questComplete(player)) return;
  if (core.ArceuusSpells.hasShadowVeil(player) && Math.random() < SHADOW_VEIL_CHANCE) return;
  const request = { player };
  api.emitCustomEvent("fremennik-trials:name", request);
  const name = request.name ?? player.getDisplayName?.() ?? "";
  const line = SHOUT_LINES[Math.floor(Math.random() * SHOUT_LINES.length)].replace("[Fremennik name]", name);
  npc.forceChat(line);
}

module.exports = function registerFremennikTrialsTownsfolk(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
  followTalks(api, ownTalk);
  api.onNpcDialogueVariant(townsfolkVariant);
  api.onCustomEvent("thieving:failure", pickpocketShout);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", handleAction);
  api.onCustomEvent("npc-dialogue:action", brundtBox);
  api.onCustomEvent("npc-dialogue:menu", brundtMenu);
  api.onCustomEvent("npc-dialogue:line", torfinnTrip);
  api.onCustomEvent("npc-dialogue:choice", talk.endsAt);
  api.onCustomEvent("npc-dialogue:line", talk.skips);
  api.onCustomEvent("npc-dialogue:line", holdLine);
  api.onCustomEvent("npc-dialogue:action", talk.holdLine);
  api.onCustomEvent("npc-dialogue:menu", talk.holdMenu);
  api.onCustomEvent("npc-dialogue:menu", ownPageOptions);
  // After the Trials, using an animal part on Askeladden on Waterbirth offers the trade for one part.
  api.onItemOnNpc((event) => {
    const { player, itemId } = event;
    const npcId = event.target?.getContentId?.(player) ?? event.npcId ?? event.target?.getId?.();
    const askeladdenIds = [core.NpcIdentifiers.ASKELADDEN, core.NpcIdentifiers.ASKELADDEN_2, core.NpcIdentifiers.ASKELADDEN_3, core.NpcIdentifiers.ASKELADDEN_4];
    if (!player || !askeladdenIds.includes(npcId) || !questComplete(player)) return;
    const name = String(core.ItemDefinition.forId(itemId)?.getName?.() ?? "").toLowerCase();
    if (!ALL_PARTS.includes(name)) return;
    pendingPartTrade.set(player, itemId);
    event.handled = QuestRuntime.startTranscript(api, player, npcId, "Askeladden",
      "after-completing-the-fremennik-trials-waterbirth-island-using-animal-parts-on-him", null, event.target ?? event.npc ?? null) !== false;
    if (!event.handled) pendingPartTrade.delete(player);
  });
};
