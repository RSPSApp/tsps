"use strict";

/**
 * Aggie (Draynor Village) makes red, yellow and blue dyes for 5 coins plus their ingredients
 * (https://oldschool.runescape.wiki/w/Aggie: 3 redberries, 2 onions or 2 woad leaves). Facts in
 * docs/aggie-dyes.md.
 *
 * - Aggie is a multinpc (4284) on `gobdip_met_aggie`: 0 shows `aggie_1op` (Talk-to only), 1 shows
 *   `aggie_2ops` with Dyes. Live sets it as she asks "What sort of dye would you like? Red, yellow or
 *   blue?" (rsprox.net recording 1000216, rev 227, tick 466); it is kept on the player and resent at login.
 * - Dyes opens skillmulti mode 4, "How many bottles would you like?" with Blue dye, Red dye and Yellow
 *   dye, on the most that can be made (rsprox.net recording 3198, rev 232, ticks 4925, 6706, 6720);
 *   all three while any can be made, and an unaffordable pick shows "Aggie wants ..." (tick 6714).
 *   Without the ingredients for any, Aggie says "You don't have the ingredients I'd need for my dyes,
 *   dearie..." with chatquiz3 (local recording 1001362, rev 240, tick 1471).
 * - Talk-to's "Okay, make me some red dye please." ends in the transcript's "The player receives red
 *   dye." (npc-dialogues.json "Aggie", and Prince Ali Rescue's and Land of the Goblins' copies while those quests pick her lines); that action opens the same menu with that dye only (recording
 *   3198, tick 4206). Its refusal is the transcript's own box.
 * - A pick takes the ingredients and 5 coins per bottle, then the dyes, and shows objectbox_double
 *   (ingredient, dye) "You hand the redberries and payment to Aggie.<br>Aggie produces a red bottle
 *   and hands it to you." (recording 3198, ticks 4214, 5390, 6708, 6722), or "... produces 3 blue
 *   bottles and hands them to you." for more than one (local recording 1001362, ticks 1368, 1462).
 */

const NPC_NAME = "Aggie";
/**
 * Pages that play Aggie's dye talk: her own, and Prince Ali Rescue's (both versions) and Land of the
 * Goblins', which carry the same steps under the same ids while the quest picks her variant.
 */
const PAGES = new Set(["Aggie", "Prince Ali Rescue", "Prince Ali Rescue/Historical", "Land of the Goblins"]);
const MET_AGGIE_VARBIT = "gobdip_met_aggie";
const MET_AGGIE_ATTRIBUTE = "aggie-dyes:met";
/** The line live sets `gobdip_met_aggie` with (recording 1000216, tick 466). */
const WHICH_DYE_LINE = "What sort of dye would you like? Red, yellow or blue?";
const MENU_TITLE = "How many bottles would you like?";
/** skillmulti_setup's first argument for Aggie's menu (recording 3198). */
const MENU_MODE = 4;
const PRICE = 5;
/** The inventory's size, the most unstackable dyes one batch can hand over. */
const INVENTORY_SLOTS = 28;
/**
 * Each made batch: Aggie faces her cauldron's tile and plays aggie_dye_making, and the dye's spotanim
 * plays on that tile with delay 5 (recording 3198: 1-3 ticks after each of the four picks; 2 here).
 */
const CAULDRON = [3085, 3258, 0];
const MAKING_SEQ = "aggie_dye_making";
const MAKING_DELAY_TICKS = 2;
const MAKING_SPOTANIM_DELAY = 5;
/** The Talk-to menu opens only while the player is still this close to Aggie. */
const MENU_DISTANCE = 3;
/** Dyes without any ingredients (local recording 1001362, tick 1471). */
const NO_INGREDIENTS = "You don't have the ingredients I'd need for my dyes, dearie. I can make red, yellow and blue dyes. If you'd like some, just bring me the appropriate ingredients.";
const NO_INGREDIENTS_SEQ = "chatquiz3";

/**
 * The menu's dyes in its order (recording 3198: Blue, Red, Yellow). `receive` is the transcript's
 * "The player receives ... dye." step, `lacks` its condition and `refusal` the box the condition plays.
 */
const DYES = [
  { key: "blue", label: "Blue dye", dye: "bluedye", ingredient: "woadleaf", amount: 2, noun: "woad leaves",
    want: "two woad leaves", spotanim: "woadleaf_spotanim",
    receive: "4kcivD", lacks: "WUXHEJ", refusal: "You don't have enough woad leaves to make the blue dye." },
  { key: "red", label: "Red dye", dye: "reddye", ingredient: "redberries", amount: 3, noun: "redberries",
    want: "three redberries", spotanim: "redberry_spotanim",
    receive: "bMfkaS", lacks: "Ga-EA_", refusal: "You don't have enough berries to make the red dye." },
  { key: "yellow", label: "Yellow dye", dye: "yellowdye", ingredient: "onion", amount: 2, noun: "onions",
    want: "two onions", spotanim: "onion_spotanim",
    receive: "WsCsbT", lacks: "83sE3M", refusal: "You don't have enough onions to make the yellow dye." },
];
/** The blue branch's refusal the dump nests as an empty condition under WUXHEJ. */
const BLUE_REFUSAL_CONDITION = "_-vloh";

let api = null;
let core = null;
let resolved = null;

function ids() {
  if (resolved) return resolved;
  const obj = (name) => core.CacheDefinitions.getObjId(name);
  resolved = {
    coins: obj("coins"),
    dyes: DYES.map((entry) => ({ ...entry, dyeId: obj(entry.dye), ingredientId: obj(entry.ingredient),
      spotanimId: core.CacheDefinitions.getSpotanimId(entry.spotanim) })),
    fiveCoins: obj("coins_5"),
    makingSeq: core.CacheDefinitions.getSeqId(MAKING_SEQ),
    varbit: core.CacheDefinitions.getVarbitId(MET_AGGIE_VARBIT),
    refusalSeq: core.CacheDefinitions.getSeqId?.(NO_INGREDIENTS_SEQ) ?? -1,
  };
  return resolved;
}

function isAggie(name) {
  return name === NPC_NAME;
}

function npcName(event) {
  return event.npc?.getCurrentDefinition?.(event.player)?.getName?.()
    ?? event.definition?.getName?.()
    ?? (event.npcId != null ? core.NpcDefinition?.forId?.(event.npcId)?.getName?.() : undefined);
}

/** How many bottles of `dye` the carried ingredients and coins pay for. */
function affordable(player, dye) {
  const inventory = player.getInventory();
  return Math.min(Math.floor(inventory.getAmount(dye.ingredientId) / dye.amount),
    Math.floor(inventory.getAmount(ids().coins) / PRICE));
}

function sendMetVarbit(player) {
  const id = ids().varbit;
  if (Number.isInteger(id) && id >= 0) player.getPacketSender?.()?.sendVarbit?.(id, 1);
}

function meet(player) {
  if (player.getAttribute(MET_AGGIE_ATTRIBUTE) !== true) player.setAttribute(MET_AGGIE_ATTRIBUTE, true);
  sendMetVarbit(player);
}

/** Local recording 1001362 ticks 1368/1462: "Aggie produces 18 blue bottles and hands them to you." */
function handText(dye, count = 1) {
  const made = count === 1 ? `a ${dye.key} bottle and hands it` : `${count} ${dye.key} bottles and hands them`;
  return `You hand the ${dye.noun} and payment to Aggie.<br>Aggie produces ${made} to you.`;
}

/** Slots free once `count` bottles' ingredients and coins are taken (a stack frees one only when emptied). */
function roomAfter(player, dye, count) {
  const inventory = player.getInventory();
  const freed = (itemId, taken) => {
    if (!core.ItemDefinition.forId(itemId)?.isStackable?.()) return taken;
    return inventory.getAmount(itemId) === taken ? 1 : 0;
  };
  return inventory.getFreeSlots() + freed(dye.ingredientId, dye.amount * count) + freed(ids().coins, PRICE * count);
}

/** The most bottles (up to `amount`) that can be paid for and still fit in the inventory. */
function makeable(player, dye, amount) {
  // Dyes don't stack, so no batch holds more than the inventory's 28 slots: that bounds the search
  // whatever amount a client sends.
  let count = Math.min(amount, affordable(player, dye), INVENTORY_SLOTS);
  while (count > 0 && roomAfter(player, dye, count) < count) count--;
  return count;
}

/** Makes up to `amount` bottles: the ingredients and coins go, the dyes come into the slots they leave. */
function make(player, dye, amount, npc) {
  const { DialogueChainBuilder, DoubleItemStatementDialogue } = core;
  if (affordable(player, dye) <= 0) {
    // Recording 3198 tick 6714 (red, no redberries): redberries and coins_5, nothing taken. The
    // yellow and blue lines follow its wording (not recorded).
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new DoubleItemStatementDialogue(
      0, dye.ingredientId, ids().fiveCoins, `Aggie wants ${dye.want} and five coins to make ${dye.key} dye.`)));
    return 0;
  }
  const count = makeable(player, dye, amount);
  if (count <= 0) {
    // Ours: no recording of a full pack; the engine's usual line, and nothing is taken.
    player.sendMessage("You don't have enough inventory space.");
    return 0;
  }
  const inventory = player.getInventory();
  inventory.deleteNumber(dye.ingredientId, dye.amount * count);
  inventory.deleteNumber(ids().coins, PRICE * count);
  inventory.adds(dye.dyeId, count);
  inventory.refreshItems?.();
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new DoubleItemStatementDialogue(0, dye.ingredientId, dye.dyeId, handText(dye, count))));
  if (npc) later(MAKING_DELAY_TICKS, () => brew(npc, dye));
  return count;
}

function later(ticks, fn) {
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(ticks, false);
    }
    execute() {
      this.stop();
      fn();
    }
  })());
}

/** Aggie turns to her cauldron and stirs; the dye's spotanim rises from it for everyone nearby. */
function brew(npc, dye) {
  if (typeof npc.isRegistered === "function" && !npc.isRegistered()) return;
  const tile = new core.Location(...CAULDRON);
  npc.forcePositionToFace?.(tile) ?? npc.setPositionToFace?.(tile);
  const seq = ids().makingSeq;
  if (Number.isInteger(seq) && seq >= 0) npc.performAnimation(new core.Animation(seq));
  const spotanim = dye.spotanimId;
  if (!Number.isInteger(spotanim) || spotanim < 0) return;
  core.World.forEachNetworkPlayer((viewer) => {
    if (viewer.getLocation().isWithinDistance(tile, 32)) {
      viewer.getPacketSender().sendGraphic(new core.Graphic(spotanim, MAKING_SPOTANIM_DELAY), tile);
    }
  });
}

function openMenu(player, dyes, npc) {
  const max = Math.max(...dyes.map((dye) => affordable(player, dye)));
  player.getPacketSender().sendCreationMenu(new core.CreationMenu(MENU_TITLE, dyes.map((dye) => dye.dyeId), {
    execute: (itemId, amount) => {
      const dye = dyes.find((entry) => entry.dyeId === itemId);
      if (dye) make(player, dye, amount, npc);
    },
  }, { mode: MENU_MODE, labels: dyes.map((dye) => dye.label), maxAmount: max }));
}

function refuse(player, npc) {
  const { DialogueChainBuilder, NpcDialogue } = core;
  const speaker = npc?.getId?.() ?? 4284;
  const expression = ids().refusalSeq >= 0 ? ids().refusalSeq : undefined;
  player.getDialogueManager().startDialogues(new DialogueChainBuilder()
    .add(new NpcDialogue(0, speaker, NO_INGREDIENTS, NPC_NAME, expression)));
}

/**
 * The Dyes option: all three dyes while any can be made (recording 3198 tick 6706: no redberries,
 * Red dye still listed), or her refusal when none can.
 */
function dyesOption({ player, npc }) {
  if (ids().dyes.every((dye) => affordable(player, dye) <= 0)) refuse(player, npc);
  else openMenu(player, ids().dyes, npc);
  return true;
}

const onPage = (event) => PAGES.has(event.playing?.page) && isAggie(npcName(event) ?? NPC_NAME);

/**
 * Aggie's page has the question as an `npc` step; Prince Ali Rescue's copies have it as a typed
 * line (`{ type: "line", speaker: "Aggie", text }`). Either sets the varbit as it plays.
 */
function onLine(request) {
  const step = request.step;
  const spoken = typeof step?.npc === "string" || (step?.type === "line" && isAggie(step?.speaker ?? ""));
  if (!onPage(request) || request.text !== WHICH_DYE_LINE || !spoken) return;
  meet(request.player);
}

function answerCondition(event) {
  if (!event.player || !onPage(event)) return null;
  if (event.stepId === ids().dyes[0].lacks || event.stepId === BLUE_REFUSAL_CONDITION) {
    // The dump nests the blue refusal as an empty condition; the receive step plays it (below).
    return false;
  }
  const dye = ids().dyes.find((entry) => entry.lacks === event.stepId);
  return dye ? affordable(event.player, dye) < 1 : null;
}

/** Talk-to's "The player receives ... dye.": that dye's menu once the chatbox closes, or its refusal. */
function onAction(event) {
  if (event.handled || !event.player || !onPage(event)) return;
  const { player, step, npc } = event;
  if (step?.type === "message") {
    if (event.kind === "message" && ids().dyes.some((dye) => dye.refusal === step.text)) event.box = { statement: true };
    return;
  }
  const dye = ids().dyes.find((entry) => entry.receive === step?.id);
  if (!dye) return;
  event.handled = true;
  if (affordable(player, dye) < 1) {
    event.steps = [{ type: "message", text: dye.refusal, id: BLUE_REFUSAL_CONDITION }, { type: "end" }];
    return;
  }
  event.end = true;
  core.TaskManager.submit(new (class extends core.Task {
    constructor() {
      super(1, player.getIndex(), false);
    }
    execute() {
      this.stop();
      if (!player.isRegistered() || player.getDialogueManager().isActive() || affordable(player, dye) <= 0) return;
      // Moved away (or teleported) since the line: no menu far from her.
      const here = player.getLocation();
      const there = npc?.getLocation?.();
      if (there && (here.getZ() !== there.getZ() || !here.isWithinDistance(there, MENU_DISTANCE))) return;
      openMenu(player, [dye], npc);
    }
  })());
}

function onLogin({ player }) {
  if (player.getAttribute(MET_AGGIE_ATTRIBUTE) === true) sendMetVarbit(player);
}

module.exports = {
  name: "AggieDyes",
  description: "Aggie in Draynor Village makes red, yellow and blue dyes from their ingredients and 5 coins, from Talk-to or her Dyes option.",
  register(pluginApi) {
    api = pluginApi;
    core = pluginApi.core;
    api.persistAttribute(MET_AGGIE_ATTRIBUTE, false);
    api.onPlayerLogin(onLogin);
    api.onNpcInteraction(NPC_NAME, { Dyes: dyesOption });
    api.onNpcDialogueCondition(answerCondition);
    api.onCustomEvent("npc-dialogue:line", onLine);
    api.onCustomEvent("npc-dialogue:action", onAction);
  },
  _test: { makeable, DYES, MENU_TITLE, MENU_MODE, PRICE, NO_INGREDIENTS, WHICH_DYE_LINE, MET_AGGIE_ATTRIBUTE, handText, affordable },
};
