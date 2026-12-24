/**
 * The Dig Site's shared state: the stages, the saved attributes, the quest varbits and the small
 * helpers every unit uses.
 *
 * Stages are varp 131 (itexamlevel) as Quest Helper keys its steps: 1 started, 2 the stamped
 * letter handed in, 3-5 passed exams 1-3, 6 a workman has the invitation, 7 the compound is on
 * the bricks, 8 the bricks are blown, 9 complete.
 */
const { aboard, onTheWay } = require("../../world/Landing");
const { afterArrival } = require("../../objects/ArriveDelay");

const STAGE = Object.freeze({
  NOT_STARTED: 0,
  STARTED: 1,
  EXAM_1: 2,
  EXAM_2: 3,
  EXAM_3: 4,
  TALISMAN: 5,
  SHAFTS: 6,
  FUSE: 7,
  TABLET: 8,
  COMPLETE: 9,
});

const PAGE = "The Dig Site";

const NPC = Object.freeze({
  STUDENT_GREEN: 3632, // student1
  STUDENT_ORANGE: 3633, // student3
  STUDENT_PURPLE: 3634, // student2
});

const STAMPED_ATTRIBUTE = "quest.the_dig_site.letter_stamped";
/** Left by the older stage layout; only the migration reads it. */
const DELIVERED_ATTRIBUTE = "quest.the_dig_site.letter_delivered";
const VERSION_ATTRIBUTE = "quest.the_dig_site.version";
const PANNING_PERMISSION_ATTRIBUTE = "dig-site:panning-permission";
const OPAL_ASKED_ATTRIBUTE = "dig-site:opal-asked";
const EXPERT_LETTER_ATTRIBUTE = "dig-site:expert-letter";
const WEST_ROPE_ATTRIBUTE = "dig-site:west-winch-rope";
const EAST_ROPE_ATTRIBUTE = "dig-site:east-winch-rope";
const BRICKS_SEARCHED_ATTRIBUTE = "dig-site:bricks-searched";
const BARREL_OPEN_ATTRIBUTE = "dig-site:barrel-open";
/** The student's pickpocket gave the teddy (rsprox 3228 tick 2865 sets itdigsiteteddy). */
const STUDENT_TEDDY_ATTRIBUTE = "dig-site:student-teddy";

/** The highest exam level whose answer each student has given, by the item they lost. */
const LEARNT_ATTRIBUTES = Object.freeze({
  green: "dig-site:learnt-green",
  purple: "dig-site:learnt-purple",
  orange: "dig-site:learnt-orange",
});

const STATE_VERSION = 2;
/** The old layout's stages 2-4 passed the three exams; 7 and 8 held Terry's handouts, before any digging. */
const LEGACY_STAGES = Object.freeze({ 2: STAGE.EXAM_2, 3: STAGE.EXAM_3, 4: STAGE.TALISMAN, 7: STAGE.TALISMAN, 8: STAGE.TALISMAN });

/**
 * Set as the tablet is taken, so that the plinth stays bare after Terry has it (varp 135 keeps the bit through the
 * hand-in: rsprox.com f363cd11 tick 4311, 97746f92 tick 1222). When it is back is our choice: on the next way down
 * either winch or, as this is not saved, in the next session.
 */
const TABLET_TAKEN_ATTRIBUTE = "dig-site:tablet-taken";
/** The stone tablet (the plinth shows bare floor while the player has it). */
const STONE_TABLET_ID = 699;

/**
 * Cache varbits (varp 135, and the museum's varp 1011), each mirrored from an attribute, the
 * stage or what the player holds.
 */
const VARBITS = Object.freeze([
  [2544, (player) => player.getAttribute(PANNING_PERMISSION_ATTRIBUTE) === true], // itdigsitetea
  [2545, (player) => player.getAttribute(WEST_ROPE_ATTRIBUTE) === true], // itdigsitewinch1
  [2546, (player) => player.getAttribute(EAST_ROPE_ATTRIBUTE) === true], // itdigsitewinch2
  [2547, (player) => player.getAttribute(BARREL_OPEN_ATTRIBUTE) === true], // itdigsitebarrel
  [2548, (player) => player.getAttribute(TABLET_TAKEN_ATTRIBUTE) === true || owned(player, STONE_TABLET_ID)], // itdigsitetablet: a lost tablet is back on the plinth
  [2549, (player) => player.getAttribute(BRICKS_SEARCHED_ATTRIBUTE) === true], // itdigsitehint
  [2550, (player) => player.getAttribute(EXPERT_LETTER_ATTRIBUTE) === true], // itexpertletter
  [2551, (player) => stageOf(player) >= STAGE.STARTED], // itexaminerletter
  [2552, (player) => player.getAttribute(STAMPED_ATTRIBUTE) === true], // itcuratorletter
  [2559, (player) => player.getAttribute(STUDENT_TEDDY_ATTRIBUTE) === true], // itdigsiteteddy
  // The Varrock Museum's cases (locs 12232/12233) stand empty until the finds are in them.
  [3643, (player) => stageOf(player) >= STAGE.COMPLETE], // vm_digsite_tablet
  // Filled as Terry takes the talisman: varp 1011 goes 0 to 2 there (rsprox.com f363cd11 tick 3469).
  [3644, (player) => stageOf(player) >= STAGE.COMPLETE || player.getAttribute(EXPERT_LETTER_ATTRIBUTE) === true], // vm_digsite_talisman
]);

const shared = { api: null, core: null, quest: null };

const stageOf = (player) => shared.quest.getStage(player);

function syncVarbits(player) {
  const sender = player.getPacketSender();
  for (const [varbit, value] of VARBITS) sender.sendVarbit(varbit, value(player) ? 1 : 0);
}

function setStage(player, stage) {
  shared.quest.setStage(player, stage);
  syncVarbits(player);
}

function setFlag(player, attribute, value = true) {
  player.setAttribute(attribute, value);
  syncVarbits(player);
}

/** Moves a character saved under the older stage layout onto this one, once. */
function migrate(player) {
  if (Number(player.getAttribute(VERSION_ATTRIBUTE)) >= STATE_VERSION) return;
  const stage = stageOf(player);
  const delivered = player.getAttribute(DELIVERED_ATTRIBUTE) === true;
  const moved = stage === STAGE.STARTED && delivered ? STAGE.EXAM_1 : LEGACY_STAGES[stage];
  if (moved !== undefined) shared.quest.setStage(player, moved);
  player.setAttribute(VERSION_ATTRIBUTE, STATE_VERSION);
}

const held = (player, itemId, amount = 1) => player.getInventory().getAmount(itemId) >= amount;

/** Carried or banked (bank tabs only: the search tab repeats them, placeholders hold 0). */
const owned = (player, itemId) => held(player, itemId) || player.getBanks().some((bank, tab) =>
  tab !== shared.core.Bank.BANK_SEARCH_TAB_INDEX && Number(bank?.getAmount(itemId) ?? 0) > 0);

const banked = (player, itemId) => !held(player, itemId) && owned(player, itemId);

/** Into the inventory, what does not fit onto the floor. */
function give(player, itemId, amount = 1) {
  const inventory = player.getInventory();
  inventory.forceAdd(player, new shared.core.Item(itemId, amount));
}

function takeOne(player, itemId) {
  if (!held(player, itemId)) return false;
  player.getInventory().deleteNumber(itemId, 1);
  return true;
}

function dialogue(player, ...entries) {
  const builder = new shared.core.DialogueChainBuilder();
  entries.forEach((entry, index) => builder.add(entry(index)));
  player.getDialogueManager().startDialogues(builder);
}

const playerSays = (text, expression) => (index) => new shared.core.PlayerDialogue(index, text, expression);
const npcSays = (npcId, text) => (index) => new shared.core.NpcDialogue(index, npcId, text);
const itemBox = (itemId, text) => (index) => new shared.core.ItemStatementDialogue(index, itemId, text);

/** Runs `action` after `ticks`, unless the player has left. */
function later(player, ticks, action) {
  const { Task, TaskManager } = shared.core;
  TaskManager.submit(new (class extends Task {
    constructor() { super(ticks, player, false); }
    execute() {
      this.stop();
      if (player.isRegistered()) action();
    }
  })());
}

/** `later`, skipped when the player has left the tile meanwhile (walked off or teleported). */
function laterIfStill(player, ticks, action) {
  const start = player.getLocation().clone();
  later(player, ticks, () => {
    if (player.getLocation().equals(start)) action();
  });
}

/** Players at a timed step of the quest: a second click starts no second one. */
const working = new WeakSet();
const isWorking = (player) => working.has(player);

/** A check for later: whether the player still stands where they are now, alive and not moved away and back. */
function stays(player) {
  const here = aboard(player), notMoved = onTheWay(player);
  return () => here() && notMoved();
}

/** A timed step: `action` after `ticks` for a player who stays, `onEnd` before it either way. */
function work(player, ticks, action, onEnd) {
  const still = stays(player);
  working.add(player);
  later(player, ticks, () => {
    working.delete(player);
    onEnd?.();
    if (still()) action();
  });
}

/** `action` at once for a player who stood at the loc, a tick later for one who walked up (objects/ArriveDelay.js). */
function onArrival(player, action) {
  working.add(player);
  later(player, 1, () => working.delete(player));
  afterArrival(shared.core, player, action);
}

function init(api, quest) {
  shared.api = api;
  shared.core = api.core;
  shared.quest = quest;
}

module.exports = {
  STAGE, PAGE, NPC, shared,
  STAMPED_ATTRIBUTE, DELIVERED_ATTRIBUTE, VERSION_ATTRIBUTE, PANNING_PERMISSION_ATTRIBUTE,
  OPAL_ASKED_ATTRIBUTE, EXPERT_LETTER_ATTRIBUTE, WEST_ROPE_ATTRIBUTE, EAST_ROPE_ATTRIBUTE,
  BRICKS_SEARCHED_ATTRIBUTE, TABLET_TAKEN_ATTRIBUTE, BARREL_OPEN_ATTRIBUTE, STUDENT_TEDDY_ATTRIBUTE, LEARNT_ATTRIBUTES,
  STATE_VERSION,
  init, stageOf, setStage, setFlag, syncVarbits, migrate, held, owned, banked, give, takeOne,
  dialogue, playerSays, npcSays, itemBox, later, laterIfStill, isWorking, stays, work, onArrival,
};
