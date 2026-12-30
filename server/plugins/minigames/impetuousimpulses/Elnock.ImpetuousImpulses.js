"use strict";

/**
 * Elnock Inquisitor (npc 5734) in Puro-Puro: his Wiki transcript on Talk-to, the once-per-account
 * equipment gift its "spare equipment" option hands over (a butterfly net, seven impling jars and an
 * impling scroll, as the Elnock Inquisitor and Impetuous Impulses Wiki pages list it; the
 * transcript's action line names only the net and jars), and the four jar exchanges from Impetuous Impulses
 * (https://oldschool.runescape.wiki/w/Impetuous_Impulses#Elnock's_Exchange). No normal-world
 * recording has him talk, so the Wiki transcript decides (Transcript:Elnock Inquisitor, Wiki revision
 * 15420201, imported from osrsreboxed-db#221 and #225).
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
 * lines, conditions and Yes/No are in the transcript, whose "Yes" just ends the talk, so this plugin
 * answers the two conditions and sets the flag the wheat reads on "Yes"
 * (https://oldschool.runescape.wiki/w/Elnock_Inquisitor).
 *
 * "Can I have an impling collector's scroll, please?" hands one over when none is in the inventory,
 * whether or not the kit was claimed, and otherwise refuses. The transcript's two conditions name the
 * inventory only, and he points a player who lost theirs back to him ("You can always get replacements
 * from me if you lost it."), so a scroll in the bank does not count.
 */
const Session = require("./Session.ImpetuousImpulses");
const Talk = require("./Talk.ImpetuousImpulses");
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
/** The wheat branch's two conditions (step ids), and its two Yes/No prompts as the export words them. */
const WHEAT_ON_CONDITION = "RLcgCm";
const WHEAT_OFF_CONDITION = "i24PKa";
const WHEAT_XP_OFF_PROMPT = "Turn wheat Strength XP OFF?";
/** The source still spells this one "Strengh"; it must match. */
const WHEAT_XP_ON_PROMPT = "Turn wheat Strengh XP ON?";
/** His "spare equipment" answer: the two conditions and the hand-over step (step ids). */
const KIT_CLAIMED_CONDITION = "1qUXOp";
const KIT_CONDITION = "4Su830";
const KIT_STEP = "m0LY6U";
/** "Can I have an impling collector's scroll, please?": no scroll in the inventory / one carried (step ids). */
const NO_SCROLL_CONDITION = "Axj97G";
const HAS_SCROLL_CONDITION = "r8nOlr";
/** The hand-over box under NO_SCROLL_CONDITION ({{tbox|pic=Impling scroll.png|…}}). */
const SCROLL_STEP = "7FNKzx";
/** "Can I trade some jarred implings please?": the transcript's open_interface "Elnock's Exchange" (step id). */
const TRADE_STEP = "5EprBl";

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
      // As recorded (a Leagues world recording): "Elnock gives you three impling jars." with synth 2266.
      message: "Elnock gives you three impling jars.",
      sound: 2266,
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

/** His offers in the Exchange's order, each with its slot there and what it takes (null: any one impling) and gives. */
function offers(coreApi) {
  build(coreApi);
  return OFFERS.map((key, index) => ({ slot: index * 3, pay: trades[key].pay ?? null, give: trades[key].give }));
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
      if (taken > 0) slots.push([slot, taken, item, item.getId()]);
      left -= taken;
    }
  }
  if (slots.some(([slot, , item]) => items.indexOf(item) !== slot || items.lastIndexOf(item) !== slot)) return null;
  return slots;
}

/** Preflight the whole exchange, then consume and give; never a partial trade. */
function trade(player, key, recharge = null) {
  if (player.isLeavingWorld?.()) return false;
  const recipe = trades[key];
  if (!recipe) return false;
  const payment = paymentFor(player, recipe);
  if (!payment) {
    player.sendMessage(MISSING_JARS_MESSAGE);
    return false;
  }
  const existing = key === "generator" ? JarGenerator.owned(player) : null;
  if (existing?.duplicate) return false;
  if (existing) {
    if (JarGenerator.restricted(existing.item)) { player.sendMessage("Preset items cannot be used for this."); return false; }
    if (!recharge) {
      let talk;
      const question = new core.OptionDialogue(0, {
        executeOption(option) {
          if (!Talk.valid(player, talk)) return;
          Talk.retire({ player });
          if (Number(option) === 1) trade(player, key, { ...existing, payment });
        },
      }, "Recharge my jar generator.", "Cancel.").setTitle("You already own a jar generator.");
      talk = Talk.question(player, question);
      return true;
    }
    if (recharge.container !== existing.container || recharge.slot !== existing.slot || recharge.item !== existing.item
        || payment.length !== recharge.payment.length || payment.some((row, i) =>
          row.some((value, j) => value !== recharge.payment[i][j]))) return false;
  } else if (recharge) {
    player.sendMessage("You no longer own that jar generator.");
    return false;
  }
  const amount = payment.filter(([, count, item]) => item.getAmount() === count).length;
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
    if (recipe.sound) player.getPacketSender().sendSoundEffect(recipe.sound, 1, 0);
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
  if (player.isLeavingWorld?.() || claimed(player)) return false;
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
function kitCondition({ player, npcId, stepId }) {
  if (npcId !== ELNOCK_NPC_ID) return null;
  if (stepId === KIT_CLAIMED_CONDITION) {
    // The Wiki's two answers are exclusive: right after the hand-over he does not also say he has
    // already given it.
    if (player.getAttribute(JUST_CLAIMED_ATTRIBUTE) === true) {
      player.setAttribute(JUST_CLAIMED_ATTRIBUTE, false);
      return false;
    }
    return claimed(player);
  }
  if (stepId === KIT_CONDITION) return !claimed(player);
  return null;
}

const carriesScroll = (player) => player.getInventory().getAmount(core.ItemIdentifiers.IMPLING_SCROLL) > 0;

/** His scroll option's two answers, from the inventory alone (the bank does not count). */
function scrollCondition({ player, npcId, stepId }) {
  if (npcId !== ELNOCK_NPC_ID) return null;
  if (stepId === NO_SCROLL_CONDITION) return !carriesScroll(player);
  if (stepId === HAS_SCROLL_CONDITION) return carriesScroll(player);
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

function showExchange(event) {
  Session.retire(event);
  openExchange(event);
  Session.panel(core, event.player, EXCHANGE_INTERFACE);
}

function chooseOffer(event) {
  if (Session.clickedSession(event, EXCHANGE_INTERFACE)) selectOffer(event);
}

function acceptOffer(event) {
  if (Session.clickedSession(event, EXCHANGE_INTERFACE)) confirmOffer(event);
}

function selectOffer({ player, slot }) {
  if (!Number.isInteger(slot) || slot < 0 || slot % 3 !== 0 || slot / 3 >= OFFERS.length) return;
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

/**
 * Asking how to catch them is the point the "after learning" text becomes the one he plays. "Yes" to
 * either wheat prompt flips the toggle: the transcript's Yes and No both just end the talk.
 */
function onChoice({ player, npcId, option, prompt }) {
  if (npcId !== ELNOCK_NPC_ID) return;
  if (option === "Yes" && prompt === WHEAT_XP_OFF_PROMPT) Wheat.setXpEnabled(player, false);
  else if (option === "Yes" && prompt === WHEAT_XP_ON_PROMPT) Wheat.setXpEnabled(player, true);
  else if (!taught(player) && String(option ?? "").startsWith(TEACH_OPTION)) player.setAttribute(TAUGHT_ATTRIBUTE, true);
}

/** Answers the wheat branch, which offers to turn XP off when it is on and on when it is off. */
function wheatCondition({ player, npcId, stepId }) {
  if (npcId !== ELNOCK_NPC_ID) return null;
  if (stepId === WHEAT_ON_CONDITION) return Wheat.xpEnabled(player);
  if (stepId === WHEAT_OFF_CONDITION) return !Wheat.xpEnabled(player);
  return null;
}

/** The kit hand-over, the scroll hand-over box and the trade option's Exchange. */
function dialogueAction(event) {
  if (event.npcId !== ELNOCK_NPC_ID) return;
  if (event.stepId === KIT_STEP) gift(event.player);
  else if (event.stepId === SCROLL_STEP) giveScroll(event);
  else if (event.stepId === TRADE_STEP) return tradeFromChat(event);
  else return;
  event.handled = true;
}

/**
 * "Can I trade some jarred implings please?" ends the chat and opens the Exchange a tick later, as his
 * Trade option does, unless the player moved, started another chat or opened something meanwhile.
 */
function tradeFromChat(event) {
  if (event.handled) return;
  Session.defer(core, event, showExchange);
}

/**
 * The scroll option's hand-over: the transcript's box (with the scroll's picture) once the scroll is in
 * the inventory. With no free slot nothing is given, the box is left out (its words would claim a
 * scroll) and the player gets the kit's no-room message; either way his menu follows.
 */
function giveScroll(event) {
  if (carriesScroll(event.player)) return;
  const { player } = event;
  if (player.getInventory().getFreeSlots() < 1) {
    player.sendMessage("You don't have enough inventory space.");
    return;
  }
  player.getInventory().adds(core.ItemIdentifiers.IMPLING_SCROLL, 1);
  event.box = { items: [core.ItemIdentifiers.IMPLING_SCROLL] };
}

function registerElnock(api) {
  init(api);
  api.persistAttribute(GIFT_ATTRIBUTE);
  api.persistAttribute(TAUGHT_ATTRIBUTE, false);
  api.onNpcDialogueVariant(variant);
  api.onCustomEvent("npc-dialogue:choice", onChoice);
  api.onNpcDialogueCondition(wheatCondition);
  api.onNpcDialogueCondition(kitCondition);
  api.onNpcDialogueCondition(scrollCondition);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onNpcInteraction("Elnock Inquisitor", { Trade: showExchange });
  api.onInterfaceActionButton(SHOP_FRAME_UID, chooseOffer);
  api.onInterfaceActionButton(CONFIRM_UID, acceptOffer);
}

module.exports = registerElnock;
Object.assign(module.exports, {
  init, gift, trade, offers, GIFT_ATTRIBUTE, ELNOCK_NPC_ID, EXCHANGE_INTERFACE, SHOP_FRAME_UID, CONFIRM_UID, SELECTED_VARBIT,
  wheatCondition, dialogueAction, variant, onChoice,
  _test: {
    init, gift, trade, kitCondition, openExchange, selectOffer, confirmOffer, OFFERS, SELECTED_VARBIT,
    MISSING_JARS_MESSAGE, wheatCondition, dialogueAction, ELNOCK_NPC_ID,
    KIT_CLAIMED_CONDITION, KIT_CONDITION, KIT_STEP, JUST_CLAIMED_ATTRIBUTE,
    WHEAT_ON_CONDITION, WHEAT_OFF_CONDITION, WHEAT_XP_ON_PROMPT, WHEAT_XP_OFF_PROMPT,
    variant, onChoice, taught, TAUGHT_ATTRIBUTE, BEFORE_LEARNING, AFTER_LEARNING, TEACH_OPTION,
    scrollCondition, NO_SCROLL_CONDITION, HAS_SCROLL_CONDITION, SCROLL_STEP, giveScroll,
  },
});
