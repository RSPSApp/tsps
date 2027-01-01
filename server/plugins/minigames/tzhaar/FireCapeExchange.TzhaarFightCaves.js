"use strict";

/**
 * TzHaar-Mej-Jal's fire cape exchange (Wiki: TzHaar-Mej-Jal): a fire cape sells back for 8,000 TokKul, or is
 * given up for a 1/200 roll at the TzRek-Jad pet. The words are the wiki transcript (NpcDialogues plugin); this
 * answers its conditions and carries out the hand-over.
 *
 * Using a fire cape on him, recorded on live (RSProx, rev 243): "I have a fire cape here.", then straight to the menu
 * "Sell your fire cape?" (sell, keep, bargain); the bargain asks once more, "Sacrifice your firecape for a chance at
 * TzRek-Jad?", and the cape goes with his answer. His "Indeed, JalYt..." line and the apprentice exchange of the
 * transcript's talk are not played. The "Exchange fire cape" option plays the same (not recorded).
 */

const Talks = require("./Talks.TzhaarFightCaves");
const MAX_STACK = 0x7fffffff;
const MEJ_JAL = "TzHaar-Mej-Jal";
const SELL_PRICE = 8000;
const PET_CHANCE = 200;
// The message step "You exchange your fire cape for 8,000 TokKul." in the standard dialogue.
const SELL_STEP = "wS-GnT";
const BARGAIN_OPTION = "Yes, I know I won't get my cape back.";
const NO_CAPE_MESSAGE = "You don't have a fire cape to exchange.";
const BARGAIN_MENU_OPTION = "Bargain for TzRek-Jad.";
const SELL_PROMPT = "Sell your fire cape?";
const SACRIFICE_PROMPT = "Sacrifice your firecape for a chance at TzRek-Jad?";
// Right-click option; the wiki spells it with a lower-case "fire cape", the issue report with capitals.
const ACTIONS = { "Talk-to": talk, "Exchange fire cape": exchange, "Exchange Fire Cape": exchange };

let api;
let core;
/** player -> whether the last pet bargain won; read by the "Upon a successful/failing roll" conditions. */
const rolls = new WeakMap();

function init(pluginApi) {
  api = pluginApi;
  core = pluginApi.core;
}

const hasCape = (player) => player.getInventory().contains(core.ItemIdentifiers.FIRE_CAPE);

function canBargain(player) {
  const definitions = {};
  api.emitCustomEvent("pets:definitions", definitions);
  const itemId = core.ItemIdentifiers.TZREK_JAD;
  if (!Array.isArray(definitions.pets) || !definitions.pets.some(pet => pet.itemId === itemId)) return false;
  const request = { player, itemId: core.ItemIdentifiers.TZREK_JAD, owns: false };
  api.emitCustomEvent("pets:owns", request);
  return request.owns === false;
}

function answerCondition({ player, definition, text }) {
  if (definition?.getName?.() !== MEJ_JAL) return null;
  const value = String(text).toLowerCase();
  if (value.includes("does not have a firecape")) return !hasCape(player);
  if (value.includes("has a firecape")) return hasCape(player);
  if (value.includes("does not own the pet")) return canBargain(player);
  if (value.includes("successful roll")) return rolls.get(player) === true;
  if (value.includes("failing a roll")) return rolls.get(player) === false;
  return null;
}

// An item-on-NPC offer is for that cape, wherever it is in the inventory by now: dragging it leaves the menu open.
// A right-click or Talk-to names no particular cape.
function takeCape(event) {
  const inventory = event.player.getInventory(), offered = Talks.offeredItem(event);
  if (!offered) inventory.delete(core.ItemIdentifiers.FIRE_CAPE, 1);
  else {
    const slot = inventory.getItems().indexOf(offered);
    if (slot < 0 || offered.getId() !== core.ItemIdentifiers.FIRE_CAPE || offered.getAmount() < 1) {
      event.end = true;
      return false;
    }
    inventory.deleteAtSlot(slot, 1);
  }
  return true;
}

function sellCape(event) {
  if (event.kind !== "message" || event.stepId !== SELL_STEP) return;
  if (event.definition?.getName?.() !== MEJ_JAL) return;
  const { player } = event;
  if (!hasCape(player)) {
    event.end = true;
    return;
  }
  // The cape frees a slot, but it cannot make room in an existing full stack.
  if (player.getInventory().getAmount(core.ItemIdentifiers.TOKKUL) > MAX_STACK - SELL_PRICE) {
    event.end = true;
    player.sendMessage("You don't have room for that much TokKul.");
    return;
  }
  if (!takeCape(event)) return;
  player.getInventory().adds(core.ItemIdentifiers.TOKKUL, SELL_PRICE);
}

/** The cape goes whether or not the toss is lucky. */
function bargain(event) {
  if (event.option !== BARGAIN_OPTION || event.definition?.getName?.() !== MEJ_JAL) return;
  const { player } = event;
  rolls.delete(player);
  if (!hasCape(player)) {
    event.end = true;
    player.sendMessage(NO_CAPE_MESSAGE);
    return;
  }
  if (!canBargain(player)) {
    event.end = true;
    return;
  }
  if (!takeCape(event)) return;
  const won = core.Misc.getRandom(PET_CHANCE - 1) === 0;
  if (won) {
    const award = { player, itemId: core.ItemIdentifiers.TZREK_JAD, source: "tzhaar:fire-cape-exchange", awarded: false };
    api.emitCustomEvent("pets:award", award);
    if (award.awarded !== true) {
      player.getInventory().adds(core.ItemIdentifiers.FIRE_CAPE, 1);
      event.end = true;
      return;
    }
  }
  rolls.set(player, won);
}

/**
 * The recorded offer, cut from the standard dialogue's fire cape branch: the player's line, its sell menu, and under
 * the bargain only its last menu.
 */
function recordedOffer(steps) {
  const branch = steps.find((step) => step.type === "choice")?.options?.[0]?.steps;
  const said = branch?.find((step) => step.player);
  const menu = branch?.find((step) => step.type === "choice");
  if (!said || !menu) return branch;
  const options = menu.options.map((option) => {
    if (option.text !== BARGAIN_MENU_OPTION) return option;
    const sacrifice = option.steps.find((step) => step.type === "choice");
    return sacrifice ? { ...option, steps: [{ ...sacrifice, prompt: SACRIFICE_PROMPT }] } : option;
  });
  return [said, { ...menu, prompt: SELL_PROMPT, options }];
}

function talk({ player, npc }) {
  return Talks.play(api, { player, npc, npcId: core.NpcIdentifiers.TZHAAR_MEJ_JAL, handled: false });
}

/** The right-click option, and a fire cape used on him: the recorded offer. */
function exchange({ player, npc, cape }) {
  if (!hasCape(player)) {
    player.sendMessage(NO_CAPE_MESSAGE);
    return true;
  }
  return Talks.play(api, {
    player, npc, npcId: core.NpcIdentifiers.TZHAAR_MEJ_JAL, variant: "standard-dialogue", exact: true,
    select: recordedOffer, handled: false,
  }, cape);
}

/** A fire cape used on him. */
function useCape(event) {
  const name = (event.definition ?? event.target?.getDefinition?.())?.getName?.();
  if (name !== MEJ_JAL || event.itemId !== core.ItemIdentifiers.FIRE_CAPE) return;
  event.handled = true;
  exchange({ player: event.player, npc: event.target, cape: event.item });
}

function register(pluginApi) {
  init(pluginApi);
  Talks.attach(api);
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", sellCape);
  api.onCustomEvent("npc-dialogue:choice", bargain);
  api.onNpcInteraction(MEJ_JAL, ACTIONS);
  api.onItemOnNpc(useCape);
}

module.exports = register;
module.exports.answerCondition = answerCondition;
module.exports.sellCape = sellCape;
module.exports.bargain = bargain;
module.exports.exchange = exchange;
module.exports.useCape = useCape;
module.exports.recordedOffer = recordedOffer;
module.exports.init = init;
