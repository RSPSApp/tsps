"use strict";

/**
 * TzHaar-Ket-Keh takes a spare infernal cape for a 1/100 chance at Jal-Nib-Rek; the cape is lost
 * either way (Wiki: Infernal cape, Jal-nib-rek; his transcript in npc-dialogues.json, "I have a
 * spare infernal cape."). The words are the transcript's; this answers its conditions and rolls on
 * the final choice.
 *
 * Once TzKal-Zuk is beaten Ket-Keh also has "Exchange" (the cache's 11248, picked by
 * total_zuk_kills). His transcript's "right-click-exchange-option" has an owner of Jal-Nib-Rek
 * turned away; for anyone else its content is missing, so "Exchange" (and an infernal cape used on
 * him) goes straight to the same "Sacrifice infernal cape for a chance at Jal-Nib-Rek?" prompt. With
 * no cape to hand over, ours: a game message.
 */

const KET_KEH = "TzHaar-Ket-Keh";
// The multi-NPC spawned by the Inferno (Run.Inferno's TZHAAR_KET_KEH); its own name is "null".
const KET_KEH_ID = 7690;
const PET_CHANCE = 100;
const GAMBLE_CHOICE = /^yes, i accept that i won't get my cape back/i;
/** The transcript's roll outcomes. */
const ROLL_WON = "Nl1UrI";
const ROLL_LOST = "9NLiKz";
/** The talk option that holds the prompt, and the right-click variant. */
const SPARE_CAPE_OPTION = "Wm81Mu";
const SPARE_CAPE_VARIANT = "historical-dialogue";
const EXCHANGE_VARIANT = "right-click-exchange-option";
const NO_CAPE_MESSAGE = "You need an infernal cape to exchange with TzHaar-Ket-Keh.";

const { isThere } = require("../../world/LastClick");
const { question, uninterrupted } = require("./Replies.Inferno");
const { gone } = require("../../world/ScopedTalks");
const offers = new WeakMap();
const used = new WeakMap();

function available(player) {
  const sender = player.getPacketSender();
  return !gone(player) && !player.isLeavingWorld?.() && !player.getMovementQueue().isMovementBlocked()
    && !sender.isBusyModal() && player.getInterfaceId() !== api.core.Bank.MAIN_INTERFACE_ID;
}

// The transcript's startedOn object is unique to a conversation. Remember the actual
// cape at the final question, including the chosen slot for Use -> Ket-Keh.
function offer(event) {
  const { player, definition, startedOn, prompt, options } = event;
  if (!isKetKeh(definition) || !startedOn || !available(player)) return;
  const fire = prompt === "Fire cape: Really sacrifice it?";
  if (!fire && !options.some(option => GAMBLE_CHOICE.test(option.text))) return;
  const id = fire ? items().FIRE_CAPE : items().INFERNAL_CAPE;
  const pack = player.getInventory(), selected = !fire && used.get(player);
  const slot = selected ? selected.slot : pack.getSlotForItemId(id);
  if (!Number.isInteger(slot) || slot < 0) return;
  const cape = pack.get(slot);
  if (cape?.getId() !== id || (selected && selected.item !== cape)) return;
  const sender = player.getPacketSender();
  const pending = { startedOn, id, slot, cape, valid: uninterrupted(player) };
  offers.set(player, pending);
  const presented = event.onPresented;
  event.onPresented = (mount) => {
    pending.opened = sender.getInterruptibleInterfaceOpens();
    question(player, mount);
    presented?.(mount);
  };
}

// Opening a bank directly leaves the previous question up. Withdraw only a
// cape question immediately covered by this window, before a reply can close it.
function cover({ player, groupId }) {
  const pending = offers.get(player);
  if (!pending || groupId !== api.core.Bank.MAIN_INTERFACE_ID) return;
  offers.delete(player);
  const sender = player.getPacketSender();
  if (sender.getInterruptibleInterfaceOpens() !== pending.opened + 1) return;
  sender.closeChatboxQuestion();
}

function take({ player, startedOn }, id) {
  const offer = offers.get(player);
  if (!offer || offer.startedOn !== startedOn || offer.id !== id) return false;
  offers.delete(player);
  const pack = player.getInventory();
  if (!offer.valid() || !isThere(player, { from: startedOn })
      || pack.get(offer.slot) !== offer.cape || offer.cape.getId() !== id || offer.cape.getAmount() !== 1) return false;
  pack.deleteAtSlot(offer.slot);
  return pack.isSlotFree(offer.slot);
}

function forget({ player }) {
  offers.delete(player);
  outcomes.delete(player);
}

let api;
const outcomes = new WeakMap();

const isKetKeh = (definition) => definition?.getName?.() === KET_KEH;
const items = () => api.core.ItemIdentifiers;

function answer({ player, definition, text, stepId }) {
  if (!isKetKeh(definition)) return null;
  if (stepId === ROLL_WON || stepId === ROLL_LOST) {
    const outcome = outcomes.get(player);
    return outcome ? outcome.pet === (stepId === ROLL_WON) : null;
  }
  const value = String(text ?? "").toLowerCase();
  if (value.includes("has an infernal cape in their inventory")) {
    return player.getInventory().contains(items().INFERNAL_CAPE);
  }
  if (value.includes("does not own jal-nib-rek")) return !ownsJalNibRek(player);
  if (value.includes("owns jal-nib-rek")) return ownsJalNibRek(player);
  return null;
}

function ownsJalNibRek(player) {
  const request = { player, itemId: items().JAL_NIB_REK, owns: false };
  api.emitCustomEvent("pets:owns", request);
  return request.owns === true;
}

/** The spare-cape option's prompt, without the lines that lead up to it. */
function gamblePrompt(steps) {
  const find = (node) => {
    if (Array.isArray(node)) {
      for (const entry of node) {
        const found = find(entry);
        if (found) return found;
      }
      return null;
    }
    if (!node || typeof node !== "object") return null;
    if (node.id === SPARE_CAPE_OPTION && Array.isArray(node.steps)) return node.steps.filter((step) => step?.type === "choice");
    for (const value of Object.values(node)) {
      const found = find(value);
      if (found) return found;
    }
    return null;
  };
  return find(steps) ?? [];
}

function exchange({ player, npc, npcId }) {
  if (!available(player)) return true;
  if (ownsJalNibRek(player)) {
    api.emitCustomEvent("npc-dialogue:start", { player, npc, npcId, variant: EXCHANGE_VARIANT, exact: true, handled: false });
    return true;
  }
  if (!player.getInventory().contains(items().INFERNAL_CAPE)) {
    player.sendMessage(NO_CAPE_MESSAGE);
    return true;
  }
  api.emitCustomEvent("npc-dialogue:start", {
    player, npc, npcId, variant: SPARE_CAPE_VARIANT, exact: true, select: gamblePrompt, handled: false,
  });
  return true;
}

function useCapeOnKetKeh(event) {
  if (event.itemId !== items().INFERNAL_CAPE) return;
  const definition = event.definition ?? event.target?.getDefinition?.() ?? api.core.NpcDefinition.forId(event.npcId);
  if (!isKetKeh(definition) && event.npcId !== KET_KEH_ID) return;
  event.handled = true;
  used.set(event.player, event);
  try {
    exchange({ ...event, npc: event.target });
  } finally {
    used.delete(event.player);
  }
}

function chose(choice) {
  if (!isKetKeh(choice.definition) || typeof choice.option !== "string" || !GAMBLE_CHOICE.test(choice.option)) return;
  const { player } = choice;
  outcomes.delete(player);
  if (ownsJalNibRek(player) || !take(choice, items().INFERNAL_CAPE)) {
    choice.end = true;
    return;
  }
  const won = api.core.Misc.getRandom(PET_CHANCE - 1) === 0;
  if (won) {
    // Taking the cape first frees a slot for a player already followed by another pet.
    // A failed spawn can still leave a reclaimable pet. Only refund an undelivered win.
    const award = { player, itemId: items().JAL_NIB_REK };
    api.emitCustomEvent("pets:award", award);
    if (!award.awarded && !ownsJalNibRek(player)) {
      player.getInventory().adds(items().INFERNAL_CAPE, 1);
      choice.end = true;
      return;
    }
  }
  outcomes.set(player, { pet: won });
}

module.exports = function registerInfernoCapeExchange(pluginApi) {
  api = pluginApi;
  pluginApi.onNpcDialogueCondition(answer);
  pluginApi.onCustomEvent("npc-dialogue:menu", offer);
  pluginApi.onCustomEvent("interface:opened", cover);
  pluginApi.onPlayerLogout(forget);
  pluginApi.onPlayerDeath(forget);
  pluginApi.onCustomEvent("npc-dialogue:choice", chose);
  pluginApi.onNpcInteraction(KET_KEH, { Exchange: exchange });
  pluginApi.onItemOnNpc(useCapeOnKetKeh);
};

Object.assign(module.exports, { offer, take, forget, answer, chose, exchange, gamblePrompt, PET_CHANCE });
