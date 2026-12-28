"use strict";

/** Attune, Unlock and Unattune on a sigil in the inventory. Every refusal comes before anything changes. */
const Common = require("./Common.Sigils");

const { DATA } = Common;
const MAX_INT = 0x7fffffff;
const CAST_ANIMATION = "human_spellcast_dmm";
const ATTUNE_GRAPHIC = "sigil_attune_combat";
const UNATTUNE_GRAPHIC = "sigil_unattune";

let api;
let core;

function cast(player, graphicName) {
  const { Animation, CacheDefinitions, Graphic, GraphicHeight } = core;
  player.performAnimation(new Animation(CacheDefinitions.getSeqId(CAST_ANIMATION)));
  player.performGraphic(Graphic.atHeight(CacheDefinitions.getSpotanimId(graphicName), GraphicHeight.SPELL_CAST));
}

/** A bank booth or banker in reach (LeagueMode's shared `league:near-bank`). */
function nearBank(player) {
  const query = { player, near: false };
  api.emitCustomEvent("league:near-bank", query);
  return query.near === true;
}

/** Combat and a skull stop both, as they stop the worn-items screens; the Wiki wants a bank for both directions. */
function blocked(player, verb) {
  if (player.isSkulled() || core.CombatFactory.inLiveCombat(player)) {
    player.sendMessage(`You can't ${verb} a sigil while you are in combat or skulled.`);
    return true;
  }
  if (nearBank(player)) return false;
  player.sendMessage(`You can only ${verb} a sigil while in a bank.`);
  return true;
}

/** The held sigil that can't be combined with this one, or undefined. */
function conflictingSigil(sigil, attuned) {
  return attuned.find((other) => other !== sigil && other.exclusiveGroup !== undefined && other.exclusiveGroup === sigil.exclusiveGroup);
}

function setForm(player, slot, expected, newId) {
  const inventory = player.getInventory();
  if (inventory.getItems()[slot]?.getId() !== expected) return false;
  inventory.setItem(slot, new core.Item(newId, 1)).refreshItems();
  return true;
}

/** What this iteration pays for a duplicate, or undefined (data/iterations.json: only permanent, which has no Skull Store). */
function cashOutCoins() {
  return require("../../modes/deadman/Common.DeadmanMode").iteration(api).sigilCashOutCoins;
}

function cashOut(player, slot, itemId) {
  if (player.getInventory().getItems()[slot]?.getId() !== itemId) return;
  // The attuned copy may have been dropped, banked away or unattuned while the prompt was open.
  if (!Common.attunedSigils(player, core).includes(Common.lookup(itemId).sigil)) return;
  const coins = cashOutCoins();
  if (player.getInventory().getAmount(core.ItemIdentifiers.COINS) > MAX_INT - coins) {
    player.sendMessage("You don't have enough space in your inventory for the coins.");
    return;
  }
  player.getInventory().deleteAtSlot(slot, 1);
  player.getInventory().add(new core.Item(core.ItemIdentifiers.COINS, coins));
  player.sendMessage(`You cash the sigil out for ${coins.toLocaleString("en-US")} coins.`);
}

function offerCashOut(player, slot, itemId) {
  api.sendMultiChatboxPrompt(player, `You already have this sigil attuned. Cash it out for ${cashOutCoins().toLocaleString("en-US")} coins?`,
    "Cash it out", () => cashOut(player, slot, itemId), "Keep it", () => {});
}

function attune(event) {
  const { player, slot } = event;
  const { sigil } = Common.lookup(event.itemId);
  if (blocked(player, "attune")) return true;
  const attuned = Common.attunedSigils(player, core);
  if (attuned.includes(sigil)) {
    if (cashOutCoins()) {
      offerCashOut(player, slot, event.itemId);
      return true;
    }
    // Only the iterations with the Skull Store hand out the skull.
    const store = require("../../modes/deadman/Common.DeadmanMode").includes("Skull", api);
    player.sendMessage(`You already have this sigil attuned.${store ? " Use it on your Deadman's skull to sell it back." : ""}`);
    return true;
  }
  const clash = conflictingSigil(sigil, attuned);
  if (clash) {
    player.sendMessage(`You can't attune this sigil while the ${clash.name} is attuned.`);
    return true;
  }
  if (sigil.kind === "attune" && attuned.filter((other) => other.kind === "attune").length >= DATA.attuneSlots) {
    player.sendMessage(`You already have ${DATA.attuneSlots} sigils attuned. Unattune one first.`);
    return true;
  }
  if (!setForm(player, slot, event.itemId, sigil.attuned)) return true;
  cast(player, ATTUNE_GRAPHIC);
  player.sendMessage(sigil.kind === "unlock" ? `You unlock the ${sigil.name}.` : `You attune the ${sigil.name}.`);
  return true;
}

function unattune(event) {
  const { player, slot } = event;
  const { sigil } = Common.lookup(event.itemId);
  if (blocked(player, "unattune")) return true;
  if (!setForm(player, slot, event.itemId, sigil.unattuned)) return true;
  cast(player, UNATTUNE_GRAPHIC);
  player.sendMessage(`You unattune the ${sigil.name}.`);
  return true;
}

/** Every distinct cache name of a sigil's two forms (their capitalisation differs). */
function itemNames() {
  const names = new Set();
  for (const sigil of DATA.sigils) {
    for (const id of [sigil.attuned, sigil.unattuned]) names.add(core.CacheDefinitions.getItem(id).name);
  }
  return [...names];
}

module.exports = function attachSigilAttunement(api_) {
  api = api_;
  core = api.core;
  for (const name of itemNames()) api.onItemAction(name, { Attune: attune, Unlock: attune, Unattune: unattune });
};
Object.assign(module.exports, { conflictingSigil });
