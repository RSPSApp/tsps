"use strict";

/**
 * Elnock Inquisitor (npc 5734) in Puro-Puro: his Wiki transcript on Talk-to, the once-per-account
 * equipment gift its "spare equipment" option hands over (a butterfly net, seven impling jars and an
 * impling scroll, as the Elnock Inquisitor and Impetuous Impulses Wiki pages list it; the
 * transcript's action line names only the net and jars), and the four jar exchanges from Impetuous Impulses
 * (https://oldschool.runescape.wiki/w/Impetuous_Impulses#Elnock's_Exchange). No normal-world
 * recording has him talk, so the Wiki transcript decides (osrsreboxed-db#221).
 *
 * Trade opens Elnock's Exchange (interface 540), as rsprox captures (rev 237) show: the four
 * offers are shop_frame (540:4) slots 0, 3, 6 and 9, a click sets varbit ii_elnex (3729) to
 * slot / 3 + 1, and Confirm (540:7) trades the selected one, or says "You don't have the
 * required implings in jars to trade for this.". The cache's enum 2752 lists the offers in
 * that order, each struct requiring all three jar stacks (3, 2 and 1 of rising
 * implings); the fourth takes one jar of any impling. His Exchange and Quick-withdraw options are
 * his equipment storage (Storage.ImpetuousImpulses.js).
 *
 * His "Can you tell me about the wheat?" branch is the Strength XP toggle players were opted out
 * of on 1 March 2023: it offers to turn XP off when it is on, and on when it is off. The branch's
 * lines and conditions are already in the transcript, so this plugin only answers the two
 * conditions and sets the flag the wheat reads
 * (https://oldschool.runescape.wiki/w/Elnock_Inquisitor).
 */
const Wheat = require("./Wheat.ImpetuousImpulses");
const JarGenerator = require("./JarGenerator.ImpetuousImpulses");

const GIFT_ATTRIBUTE = "impetuous-impulses:gift-claimed";
/**
 * Session-only: the kit was handed over in the conversation now playing. The export orders his two
 * "spare equipment" answers [not received, already received] and the hand-over ends the first, so the
 * second is evaluated after the claim; this keeps it answering from the state before the hand-over.
 * Cleared when it is read and at the start of every Talk-to.
 */
const JUST_CLAIMED_ATTRIBUTE = "impetuous-impulses:gift-just-claimed";

/** Elnock Inquisitor. Conditions and actions are keyed by id rather than by name. */
const ELNOCK_NPC_ID = 5734;

/**
 * His two transcripts. The wheat branch, the jar exchange dialogue and equipment storage only
 * exist in the "after learning" one, so nothing reaches them until the player has been told how
 * to catch implings — which is what the variant names describe and why this plugin answers the
 * variant question at all.
 */
const BEFORE_LEARNING = "standard-dialogue-before-learning-how-to-catch-implings-from-elnock";
const AFTER_LEARNING = "standard-dialogue-after-learning-how-to-catch-implings-from-elnock";
/** Persisted: the player has asked him how to catch implings. */
const TAUGHT_ATTRIBUTE = "impetuous-impulses:taught";
const TEACH_OPTION = "Can I catch these implings";
/** The wheat branch's two outcome steps; the source spells "Strengh" and these must match it. */
const WHEAT_XP_OFF_STEP = "0SHgjt";
const WHEAT_XP_ON_STEP = "tkBmXQ";
const WHEAT_ON_CONDITION = "If the player turned Strengh XP on for pushing wheat:";
const WHEAT_OFF_CONDITION = "If the player turned Strengh XP off for pushing wheat:";
/** His "spare equipment" answer: the two conditions, as the export words them, and the hand-over step. */
const KIT_CLAIMED_CONDITION = "If the player has already recieved free equiment from Elnock before:";
const KIT_CONDITION = "If the player has not recieved free equipment from Elnock before:";
const KIT_STEP = "YbxoJ0";
const SCROLL_CONDITION = "If the player has an Impling scroll in their inventory:";
/** The "Yes, please" outcome of his scroll offer, and the line the transcript attaches to it. */
const SCROLL_STEP = "ttn9iM";
const SCROLL_MESSAGE = "Elnock gives you a scroll. If you check it whilst in the maze, you will see " +
  "how many of each impling you have captured.";
/**
 * The export turned the bare prompt line "Turn wheat Strengh XP ON?" into a textless `unavailable`
 * marker, which ends playback by default. Handling it here is what lets the Yes/No that follows
 * play — the alternative would be teaching the shared dialogue engine to skip every such marker,
 * and 816 of them exist, most of which really do hide missing content.
 */
const PROMPT_GAP_STEP = "-azHS5";

const EXCHANGE_INTERFACE = 540;
const SHOP_FRAME_UID = (EXCHANGE_INTERFACE << 16) | 4;
const CONFIRM_UID = (EXCHANGE_INTERFACE << 16) | 7;
const SELECTED_VARBIT = 3729;
/**
 * toplevel_mainmodal_open (2524): its [-1, -1] sets the default main modal background and size
 * (varcs toplevel_mainmodal_bg_colour/bg_trans), which toplevel_subchange's toplevel_resize reads
 * while the Exchange opens. Live sends it just before the open; without it the Exchange took a
 * previous modal's size, e.g. a shop's or the Forestry kit's [-1, -3] (issue 6268).
 */
const SCRIPT_MAINMODAL_OPEN = 2524;
const OP1 = 1 << 1;
/** Enum 2752's offers, by ii_elnex value. */
const OFFERS = Object.freeze(["repellent", "net", "generator", "jars"]);
const MISSING_JARS_MESSAGE = "You don't have the required implings in jars to trade for this.";
/** Session-only: which offer the open Exchange has selected (ii_elnex). */
const SELECTED_ATTRIBUTE = "impetuous-impulses:elnex";

let core;
let trades;
let jarIds;
let kit;

function build(coreApi) {
  const I = coreApi.ItemIdentifiers;
  kit = [[I.INSECT_NET, 1], [I.IMPLING_JAR, 7], [I.IMPLING_SCROLL, 1]];
  jarIds = [I.BABY_IMPLING_JAR, I.YOUNG_IMPLING_JAR, I.GOURMET_IMPLING_JAR, I.EARTH_IMPLING_JAR,
    I.ESSENCE_IMPLING_JAR, I.ECLECTIC_IMPLING_JAR, I.NATURE_IMPLING_JAR, I.MAGPIE_IMPLING_JAR,
    I.NINJA_IMPLING_JAR, I.DRAGON_IMPLING_JAR, I.LUCKY_IMPLING_JAR, I.CRYSTAL_IMPLING_JAR];
  trades = {
    jars: {
      give: [I.IMPLING_JAR, 3],
      message: "Elnock takes the impling and gives you three impling jars.",
    },
    // All three stacks are required (Wiki transcript; structs 1240-1242 bind their item/count pairs).
    repellent: {
      pay: [[I.BABY_IMPLING_JAR, 3], [I.YOUNG_IMPLING_JAR, 2], [I.GOURMET_IMPLING_JAR, 1]],
      give: [I.IMP_REPELLENT, 1],
      message: "Elnock takes the impling jars and gives you some imp repellent.",
    },
    net: {
      pay: [[I.GOURMET_IMPLING_JAR, 3], [I.EARTH_IMPLING_JAR, 2], [I.ESSENCE_IMPLING_JAR, 1]],
      give: [I.MAGIC_INSECT_NET, 1],
      message: "Elnock takes the impling jars and gives you a magic butterfly net.",
    },
    generator: {
      pay: [[I.ESSENCE_IMPLING_JAR, 3], [I.ECLECTIC_IMPLING_JAR, 2], [I.NATURE_IMPLING_JAR, 1]],
      give: [I.JAR_GENERATOR, 1],
      message: "Elnock takes the impling jars and gives you a jar generator.",
    },
  };
}

function init(api) {
  core = api.core;
  build(core);
  JarGenerator.init(api);
}

/** Equipment takes every listed stack; the jar offer takes one jar of any impling. */
function paymentFor(player, recipe) {
  const items = player.getInventory().getItems();
  const available = (id) => items.reduce((sum, item) => sum + (item?.getId() === id && !JarGenerator.restricted(item) ? item.getAmount() : 0), 0);
  const id = recipe.pay ? null : jarIds.find((id) => available(id) >= 1);
  const required = recipe.pay ?? (id == null ? [] : [[id, 1]]);
  if (!required.length || !required.every(([id, count]) => available(id) >= count)) return null;
  const slots = [];
  for (const [id, count] of required) {
    let left = count;
    for (let slot = 0; slot < items.length && left > 0; slot++) {
      const item = items[slot];
      if (item?.getId() !== id || JarGenerator.restricted(item)) continue;
      const taken = Math.min(left, item.getAmount());
      if (taken > 0) slots.push([slot, taken]);
      left -= taken;
    }
  }
  return slots;
}

/** Preflight the whole exchange, then consume and give; never a partial trade. */
function trade(player, key, recharge = null) {
  const recipe = trades[key];
  if (!recipe) return false;
  const payment = paymentFor(player, recipe);
  if (!payment) {
    player.sendMessage(MISSING_JARS_MESSAGE);
    return false;
  }
  const existing = key === "generator" ? JarGenerator.owned(player) : null;
  if (existing) {
    if (JarGenerator.restricted(existing.item)) { player.sendMessage("Preset items cannot be used for this."); return false; }
    if (recharge !== existing.item) {
      if (recharge) { player.sendMessage("Your jar generator has moved. Please trade Elnock again."); return false; }
      player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(
        new core.OptionDialogue(0, {
          executeOption(option) {
            player.getPacketSender().sendInterfaceRemoval();
            if (Number(option) === 1) trade(player, key, existing.item);
          },
        }, "Recharge my jar generator.", "Cancel.").setTitle("You already own a jar generator."),
      ));
      return true;
    }
  } else if (recharge) {
    player.sendMessage("You no longer own that jar generator.");
    return false;
  }
  const amount = payment.reduce((sum, [, count]) => sum + count, 0);
  // Filled jars do not stack: paying frees a slot per jar.
  if (!existing && player.getInventory().getFreeSlots() + amount < recipe.give[1]) {
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }
  for (const [slot, count] of payment) player.getInventory().deleteAtSlot(slot, count, false);
  player.getInventory().refreshItems();
  if (existing) {
    existing.item.setMetaValue(JarGenerator.CHARGES_META, JarGenerator.FULL_CHARGE);
    existing.container.refreshItems();
    player.sendMessage("Elnock recharges your jar generator.");
  } else {
    player.getInventory().adds(recipe.give[0], recipe.give[1]);
    player.sendMessage(recipe.message);
  }
  return true;
}

const claimed = (player) => player.getAttribute(GIFT_ATTRIBUTE) === true;
/** None of the kit stacks: a slot for the net, each jar and the scroll. */
const hasRoomForKit = (player) =>
  player.getInventory().getFreeSlots() >= kit.reduce((sum, [, amount]) => sum + amount, 0);

/**
 * The free equipment, once per account. The transcript has no full-inventory line, so with too little
 * room nothing is given or claimed, and the player is told why (the same message as his trades).
 */
function gift(player) {
  if (claimed(player)) return false;
  if (!hasRoomForKit(player)) {
    player.sendMessage("You don't have enough inventory space.");
    return false;
  }
  for (const [id, amount] of kit) player.getInventory().adds(id, amount);
  player.setAttribute(GIFT_ATTRIBUTE, true);
  player.setAttribute(JUST_CLAIMED_ATTRIBUTE, true);
  return true;
}

/** Which of his two "spare equipment" answers applies. */
function kitCondition({ player, npcId, text }) {
  if (npcId !== ELNOCK_NPC_ID) return null;
  if (text === KIT_CLAIMED_CONDITION) {
    // The Wiki's two answers are exclusive: right after the hand-over he does not also say he has
    // already given it.
    if (player.getAttribute(JUST_CLAIMED_ATTRIBUTE) === true) {
      player.setAttribute(JUST_CLAIMED_ATTRIBUTE, false);
      return false;
    }
    return claimed(player);
  }
  if (text === KIT_CONDITION) return !claimed(player);
  return null;
}

/**
 * Trade: Elnock's Exchange with nothing selected, as captured (rsprox 95, 1104, local 1000175,
 * 1000195, 1000332, 1000410): ii_elnex 0, toplevel_mainmodal_open [-1, -1], the modal, then the
 * offer setevents, on the same tick.
 */
function openExchange({ player }) {
  const sender = player.getPacketSender();
  sender.sendVarbit(SELECTED_VARBIT, 0);
  sender.sendInterfaceScript(SCRIPT_MAINMODAL_OPEN, [-1, -1]);
  sender.sendInterface(EXCHANGE_INTERFACE);
  for (let slot = 0; slot < OFFERS.length * 3; slot += 3) sender.sendInterfaceFlagsRange(SHOP_FRAME_UID, slot, slot, OP1);
  sender.sendInterfaceFlagsRange(CONFIRM_UID, 9, 9, OP1);
  player.setAttribute(SELECTED_ATTRIBUTE, 0);
}

function selectOffer({ player, slot }) {
  if (!Number.isInteger(slot) || slot % 3 !== 0 || slot / 3 >= OFFERS.length) return;
  const selected = slot / 3 + 1;
  player.setAttribute(SELECTED_ATTRIBUTE, selected);
  player.getPacketSender().sendVarbit(SELECTED_VARBIT, selected);
}

function confirmOffer({ player }) {
  const key = OFFERS[(player.getAttribute(SELECTED_ATTRIBUTE) ?? 0) - 1];
  if (key) trade(player, key);
}

const taught = (player) => player.getAttribute(TAUGHT_ATTRIBUTE) === true;

/** Until he has explained how to catch implings, "before learning" is the only transcript there is. */
function variant({ player, npcId }) {
  if (npcId !== ELNOCK_NPC_ID) return null;
  // A new conversation: an earlier hand-over is "already received" from here on.
  if (player.getAttribute(JUST_CLAIMED_ATTRIBUTE) === true) player.setAttribute(JUST_CLAIMED_ATTRIBUTE, false);
  return taught(player) ? AFTER_LEARNING : BEFORE_LEARNING;
}

/** Asking how to catch them is the point the "after learning" text becomes the one he plays. */
function onChoice({ player, npcId, option }) {
  if (npcId !== ELNOCK_NPC_ID || taught(player)) return;
  if (String(option ?? "").startsWith(TEACH_OPTION)) player.setAttribute(TAUGHT_ATTRIBUTE, true);
}

/** Answers the wheat branch, which offers to turn XP off when it is on and on when it is off. */
function wheatCondition({ player, npcId, text }) {
  if (npcId !== ELNOCK_NPC_ID) return null;
  if (text === WHEAT_ON_CONDITION) return Wheat.xpEnabled(player);
  if (text === WHEAT_OFF_CONDITION) return !Wheat.xpEnabled(player);
  // The cached transcript (Wiki revision 14385708, 2023) offers an impling scroll at every Talk-to,
  // and both answers end the conversation. Varlamore: Part One (20 March 2024, Elnock Inquisitor's
  // Changes table) streamlined his dialogue so that it no longer prompts for a scroll every time he
  // is spoken to, so the offer is skipped and his menu follows. The scroll comes with the kit.
  if (text === SCROLL_CONDITION) return false;
  return null;
}

const HANDLED_STEPS = new Set([WHEAT_XP_OFF_STEP, WHEAT_XP_ON_STEP, SCROLL_STEP, PROMPT_GAP_STEP, KIT_STEP]);

/** Confirming either wheat outcome sets the toggle; the kit, the scroll and the prompt gap are handled too. */
function dialogueAction(event) {
  if (event.npcId !== ELNOCK_NPC_ID || !HANDLED_STEPS.has(event.stepId)) return;
  if (event.stepId === WHEAT_XP_OFF_STEP) Wheat.setXpEnabled(event.player, false);
  else if (event.stepId === WHEAT_XP_ON_STEP) Wheat.setXpEnabled(event.player, true);
  else if (event.stepId === SCROLL_STEP) giveScroll(event.player);
  else if (event.stepId === KIT_STEP) gift(event.player);
  // PROMPT_GAP_STEP needs no work of its own: marking it handled is the whole fix, because a
  // handled action carries on with the rest of the branch instead of ending it.
  event.handled = true;
}

/** His scroll offer (skipped since 2024, see wheatCondition) only narrates the hand-over; the item itself is this. */
function giveScroll(player) {
  if (player.getInventory().getFreeSlots() < 1) {
    player.sendMessage("You need more free inventory space for the impling scroll.");
    return;
  }
  player.getInventory().adds(core.ItemIdentifiers.IMPLING_SCROLL, 1);
  // Handled steps stop the engine sending their own line, so the narration is ours to send. That
  // also keeps it honest in the no-room case, where the transcript's line would claim a scroll.
  player.sendMessage(SCROLL_MESSAGE);
}

function registerElnock(api) {
  init(api);
  api.persistAttribute(GIFT_ATTRIBUTE);
  api.persistAttribute(TAUGHT_ATTRIBUTE, false);
  api.onNpcDialogueVariant(variant);
  api.onCustomEvent("npc-dialogue:choice", onChoice);
  api.onNpcDialogueCondition(wheatCondition);
  api.onNpcDialogueCondition(kitCondition);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onNpcInteraction("Elnock Inquisitor", { Trade: openExchange });
  api.onInterfaceActionButton(SHOP_FRAME_UID, selectOffer);
  api.onInterfaceActionButton(CONFIRM_UID, confirmOffer);
}

module.exports = registerElnock;
Object.assign(module.exports, {
  init, gift, trade, GIFT_ATTRIBUTE,
  wheatCondition, dialogueAction, variant, onChoice,
  _test: {
    init, gift, trade, kitCondition, openExchange, selectOffer, confirmOffer, OFFERS, SELECTED_VARBIT,
    MISSING_JARS_MESSAGE, wheatCondition, dialogueAction, ELNOCK_NPC_ID,
    KIT_CLAIMED_CONDITION, KIT_CONDITION, KIT_STEP, JUST_CLAIMED_ATTRIBUTE,
    WHEAT_ON_CONDITION, WHEAT_OFF_CONDITION, WHEAT_XP_ON_STEP, WHEAT_XP_OFF_STEP,
    variant, onChoice, taught, TAUGHT_ATTRIBUTE, BEFORE_LEARNING, AFTER_LEARNING, TEACH_OPTION,
    SCROLL_CONDITION, SCROLL_STEP, SCROLL_MESSAGE, PROMPT_GAP_STEP, giveScroll, HANDLED_STEPS,
  },
});
