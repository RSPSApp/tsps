/**
 * The Dig Site's shared state: the stages, the saved attributes, the quest varbits and the small
 * helpers every unit uses.
 *
 * Stages are varp 131 (itexamlevel) as Quest Helper keys its steps: 1 started, 2 the stamped
 * letter handed in, 3-5 passed exams 1-3, 6 a workman has the invitation, 7 the compound is on
 * the bricks, 8 the bricks are blown, 9 complete.
 */
const { aboard, onTheWay } = require("../../world/Landing");
const { ignoreInputNow } = require("../../objects/ArriveDelay");
const { isThere, tileOf } = require("../../world/LastClick");
const { ownsAnywhere } = require("../OwnedItems.Quests");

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

/** Set from the click that paid for a climb down or a dig until it is through (payOnce). */
const CLIMB_PAID_ATTRIBUTE = "dig-site:climb-paid";
const DIG_PAID_ATTRIBUTE = "dig-site:dig-paid";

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

function questComplete(player, key) {
  const request = { player, key, complete: false };
  shared.api.emitCustomEvent("quest:is-complete", request);
  return request.complete === true;
}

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

/** Carried, banked, in a grave or at Death's Office, or on the ground as the player's own: not lost (OwnedItems.Quests.js). */
const owned = (player, itemId, options) => ownsAnywhere(shared.api, player, itemId, options);

const banked = (player, itemId) => !held(player, itemId) && shared.core.Bank.owns(player, itemId);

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

const hasRoom = (player) => player.getInventory().getFreeSlots() > 0;

/** Closes a talk whose next line is no longer true: an item it hands over is gone, or one it gives has no room. */
function endTalk(player) {
  player.getPacketSender().sendInterfaceRemoval();
}

/** Players the quest has talked to: a Continue still reaches a talk on the tick its player dies, so the death ends it. */
const talked = new WeakSet();

function endTalkOnDeath({ player }) {
  if (talked.delete(player)) endTalk(player);
}

/** Where a talk is had: beside its NPC, or on the tile it began on (all that counts once he is gone), until something moves the player from there. */
function placeHere(player, npc = null) {
  const from = tileOf(player), notMoved = unmoved(player);
  return () => notMoved() && isThere(player, { npc: npc?.isRegistered() ? npc : null, from });
}

/**
 * The talks that are the quest's, or its people's: the pages of the transcripts, the certificates shown to the curator, and of the
 * Examiner's page the one after the quest (the others there are Treasure Trails').
 */
const TALK_PAGES = new Set([PAGE, "Digsite workman", "Student", "Terry Balando", "Doug Deeping", "Researcher", "Panning guide"]);
const EXAMINER_AFTER = { page: "Examiner", variant: "standard-dialogue-after-completing-the-dig-site-quest" };
const isOurTalk = (playing) => TALK_PAGES.has(playing?.page) || playing?.variant === EXAMINER_AFTER.variant
  || String(playing?.variant ?? "").startsWith("showing-digsite-certificates");

/** Each talk's place, by the `playing` its events share. */
const places = new WeakMap();

/** For a talk whose own scene has moved the player: it goes on from here. */
const moveTalk = ({ player, playing, npc }) => void places.set(playing, placeHere(player, npc));

/** Whether an event is of a quest talk left behind: a line, box or menu still on screen after its player was moved away. */
function isStale(event) {
  const { player, playing } = event;
  if (!isOurTalk(playing)) return false;
  if (!places.has(playing)) moveTalk(event); // the talk's first event
  return !places.get(playing)();
}

/** Nothing of a talk left behind is chosen, handed over or completed. Registered before the quest's own handlers. */
function refuseStaleStep(event) {
  if (isStale(event)) event.handled = event.end = true;
}

/** Nor does it open its next menu. */
function refuseStaleMenu(event) {
  if (!isStale(event)) return;
  event.handled = true;
  endTalk(event.player);
}

/** Nor its next line, and no line of it does anything. Registered after the quest's own handlers, whose `before` and `after` it holds. */
function holdLine(event) {
  if (!isOurTalk(event.playing)) return;
  const { player, before, after } = event;
  talked.add(player);
  isStale(event); // notes the place
  event.before = () => (isStale(event) ? endTalk(player) : before?.());
  if (after) event.after = () => (isStale(event) ? endTalk(player) : after());
}

/** The quest's own boxes, one after the other for a player who stays. */
function dialogue(player, ...entries) {
  const { ActionDialogue, DialogueChainBuilder } = shared.core;
  const builder = new DialogueChainBuilder(), there = placeHere(player);
  let index = 0;
  for (const entry of entries) {
    if (index > 0) {
      builder.add(new ActionDialogue(index++, { execute: () => {
        if (there()) player.getDialogueManager().advance();
        else endTalk(player);
      } }));
    }
    builder.add(entry(index++));
  }
  player.getDialogueManager().startDialogues(builder);
}

const playerSays = (text, expression) => (index) => new shared.core.PlayerDialogue(index, text, expression);
const npcSays = (npcId, text) => (index) => new shared.core.NpcDialogue(index, npcId, text);
const itemBox = (itemId, text) => (index) => new shared.core.ItemStatementDialogue(index, itemId, text);

/** A check for later: whether the player is alive, not moved by a teleport since and not setting off on one. */
function unmoved(player) {
  const notMoved = onTheWay(player);
  return () => notMoved() && !player.isTeleportingReturn();
}

/** The same for one who must also still stand where they are now. */
function stays(player) {
  const here = aboard(player), notMoved = unmoved(player);
  return () => here() && notMoved();
}

/** Whether a talk, menu or box is open: a chain of the dialogue manager's, or a chatbox without one (a lone message box, a menu). */
const inChat = (player) => player.getDialogueManager().isActive() || player.getPacketSender().getChatboxGroupId() >= 0;

/** A check for later: whether another chat has opened since. One open now (the level a step's own experience gave) isn't counted. */
function otherChat(player) {
  const sender = player.getPacketSender(), manager = player.getDialogueManager();
  const opens = sender.getInterruptibleInterfaceOpens(), shown = manager.getCurrent();
  return () => inChat(player) && (sender.getInterruptibleInterfaceOpens() !== opens || manager.getCurrent() !== shown);
}

/** Players at a timed step of the quest, each with it. */
const steps = new WeakMap();
const isWorking = (player) => steps.has(player);
/** Whether the player is held at their step. */
const isHeld = (player) => steps.get(player)?.hold === true && steps.get(player).still();
/** No step starts during another, nor behind a chat that opened while the player walked up: that chat is not the step's. */
const mayStart = (player) => !isWorking(player) && !inChat(player);

/** Ends the player's step and lets go of them at once: `cut` when it is not through, which also stops its animation. */
function endStep(player, cut = true) {
  const step = steps.get(player);
  if (!step) return;
  steps.delete(player);
  if (step.hold) player.endDelay();
  step.onEnd?.();
  if (cut && step.unmoved()) player.performAnimation(new shared.core.Animation(-1));
}

/** The player logs out or dies: at once, since the step's task would come a tick later or never. */
const leaveStep = ({ player }) => endStep(player);

/**
 * A timed step: `action` after `ticks` for a player who stays and opens no other chat; one who doesn't is let go within the
 * tick, with nothing done. `onTick` each tick until then, `onEnd` before the action or as the step is cut short. `hold`: a
 * step that pays its experience on the click keeps the player at it, as live does (busy, varp 3077 bit 16, and no run
 * energy: rsprox.com f363cd11 ticks 3564-3566 and 2660-2665); QuestScenes' holdSceneClicks and teleport:can-start ask isHeld (Shafts).
 */
function work(player, ticks, action, { onTick, onEnd, hold = false } = {}) {
  const { Task, TaskManager } = shared.core;
  const stayed = stays(player), chatted = otherChat(player);
  const step = { hold, onEnd, unmoved: unmoved(player), still: () => stayed() && !chatted() };
  steps.set(player, step);
  if (hold) player.delayFor(ticks);
  let passed = 0;
  TaskManager.submit(new (class extends Task {
    constructor() { super(1, player, false); }
    execute() {
      if (steps.get(player) !== step) return this.stop();
      const still = player.isRegistered() && step.still();
      if (still && ++passed < ticks) return void onTick?.(passed);
      this.stop();
      endStep(player, !still);
      if (still) action();
    }
  })());
}

/** A step's experience, paid on the click: not again for the next try when a death or a logout cut this one short. */
function payOnce(player, attribute, skill, experience) {
  if (player.getAttribute(attribute) === true) return;
  player.setAttribute(attribute, true);
  player.getSkillManager().addExperiences(skill, experience);
}

/** `action` at once for a player who stood at the loc, a tick later for one who walked up, whose clicks are ignored then (objects/ArriveDelay.js). */
function onArrival(player, action) {
  if (!player.getMovementQueue().didMovePreviousCycle()) return void action();
  work(player, 1, action, { onEnd: () => ignoreInputNow(shared.core, player) });
}

function init(api, quest) {
  shared.api = api;
  shared.core = api.core;
  shared.quest = quest;
}

module.exports = {
  STAGE, PAGE, NPC, EXAMINER_AFTER, shared,
  STAMPED_ATTRIBUTE, DELIVERED_ATTRIBUTE, VERSION_ATTRIBUTE, PANNING_PERMISSION_ATTRIBUTE,
  OPAL_ASKED_ATTRIBUTE, EXPERT_LETTER_ATTRIBUTE, WEST_ROPE_ATTRIBUTE, EAST_ROPE_ATTRIBUTE,
  BRICKS_SEARCHED_ATTRIBUTE, TABLET_TAKEN_ATTRIBUTE, BARREL_OPEN_ATTRIBUTE, STUDENT_TEDDY_ATTRIBUTE, LEARNT_ATTRIBUTES,
  CLIMB_PAID_ATTRIBUTE, DIG_PAID_ATTRIBUTE, STATE_VERSION,
  init, stageOf, questComplete, setStage, setFlag, syncVarbits, migrate, held, owned, banked, give, takeOne, hasRoom, endTalk, endTalkOnDeath,
  isStale, moveTalk, refuseStaleStep, refuseStaleMenu, holdLine,
  dialogue, playerSays, npcSays, itemBox, isWorking, isHeld, inChat, mayStart, leaveStep, unmoved, stays, work, payOnce, onArrival,
};
