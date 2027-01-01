"use strict";

/**
 * Pirate Jackie the Fruit's Agility Arena Store: the cache's omnishop (DB row
 * agilityarena_rewards_newshop) with its stock and prices (vouchers, herbs handed over noted).
 * Her Trade option and her transcript's "I'd like to trade in my tickets" open it. This unit
 * answers the two rows that are not items and the transcript's old-ticket parts.
 *
 * rsprox 75, 1102, 1738, 1863, 4308: Trade (op 3) opens the store; the info texts below; Buy
 * 1/5/10/50 on Agility XP spends that many tickets, then "You don't have enough Agility Arena
 * Tickets." when they run out.
 *
 * Wiki (Agility Arena Store, Graceful outfit, Pirate Jackie the Fruit's transcript):
 * - Agility XP: 345 per Agility arena ticket, 379.5 with Karamja gloves 2 or better equipped.
 * - Graceful recolour: 250 vouchers and the whole default outfit (the cache's cost takes the six
 *   pieces as currencies) become the Agility Arena outfit.
 * - Holding old (2996) and new tickets, "trade in my tickets" asks which shop; otherwise the new
 *   one opens. The old Ticket Exchange stays the shops.json one.
 * - A discontinued ticket used on Jackie converts them to Brimhaven vouchers. No rate is given;
 *   the transcript names one [number] for both, so this converts 1:1.
 * - A recoloured graceful piece used on Jackie asks "Do ye want the colour removing off that?";
 *   Yes (free, no tickets back) reverts that piece to its default colour.
 */

const Transitions = require("./Transitions.BrimhavenAgilityArena");
const Shared = require("./Shared.BrimhavenAgilityArena");

const JACKIE = "Pirate Jackie the Fruit";
const STORE = "agilityarena_rewards_newshop";
const STORE_NAME = "Agility Arena Store";
const STOCK = { XP: "agility_arena_shop_stock_1", RECOLOUR: "agility_arena_shop_stock_4" };
const TICKET_XP = 345;
/** The outfit the recolour hands over; the cost takes graceful_<piece>, this gives graceful_<piece>_skillcapecolour. */
const RECOLOURED = ["hood", "cape", "top", "legs", "gloves", "boots"].map((piece) => `graceful_${piece}_skillcapecolour`);
const BOTH_TICKETS = "If the player has both old and new tickets:";
const CONVERT_VARIANT = "using-a-discontinued-agility-arena-ticket-on-pirate-jackie-the-fruit";
/** "Pirate Jackie the Fruit converts [number] Agility Arena Tickets into Agility Arena Vouchers". */
const CONVERT_STEP = "DTDJGP";
/** The transcript's variant for a recoloured graceful piece used on her (Wiki, Transcript:Pirate Jackie the Fruit). */
const REVERT_VARIANT = "using-agility-arena-graceful-outfit-pieces-on-her";
/** Its "Pirate Jackie reverts the kit to its original colour." message step (Yes branch only in the dump). */
const REVERT_STEP = "PWdp-n";
/** Its "Not right now." branch's missing step: answering No clears the pending piece. */
const REVERT_NO_STEP = "plEr7_";
/** The recoloured piece each player last used on her, awaiting her Yes/No. */
const pendingRevert = new WeakMap();
/** The info panel texts, as live sends them (the cache carries none). */
const DESCRIPTION = {
  agility_arena_shop_stock_1: "Grants a flat amount of Agility experience.",
  agility_arena_shop_stock_2: "A useful herb.",
  agility_arena_shop_stock_3: "A powerful herb.",
  agility_arena_shop_stock_4: "Recolours your Graceful set to be in the Brimhaven colour scheme.",
  agility_arena_shop_stock_5: "You should see the shark...",
  agility_arena_shop_stock_6: "A pack containing 100 crystals of amylase.",
};

let api = null;

function items() {
  return Shared.core().ItemIdentifiers;
}

function isJackie(definition) {
  return definition?.getName?.() === JACKIE;
}

function afterTick(action) {
  const { Task, TaskManager } = Shared.core();
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(1);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

function open(player) {
  const request = { player, shop: STORE, handled: false };
  api.emitCustomEvent("omnishop:open", request);
  return request.handled;
}

function trade({ player }) {
  return open(player);
}

/** The transcript's open_shop for the new store; the dialogue closes its chatbox first. */
function openFromDialogue(request) {
  if (request.action !== "open_shop" || request.target !== STORE_NAME) return;
  request.handled = true;
  request.end = true;
  const { player } = request;
  if (!Transitions.stillTalking(request)) return;
  const coming = Transitions.stillComing(player);
  // A talk or menu begun since the last reply is the newer one and stays.
  const talking = () => player.getDialogueManager().isActive() || Shared.core().MultiChatboxPrompt.getPending(player) != null;
  Transitions.nextTick(player, () => coming() && !talking(), () => open(player));
}

function answerCondition({ definition, text, player }) {
  if (!isJackie(definition) || text !== BOTH_TICKETS) return null;
  const inventory = player.getInventory();
  return inventory.getAmount(items().AGILITY_ARENA_TICKET) > 0
    && inventory.getAmount(items().AGILITY_ARENA_TICKET_3) > 0;
}

function describe(request) {
  if (request.shop === STORE && DESCRIPTION[request.stock]) request.description = DESCRIPTION[request.stock];
}

/** Agility XP hands over no item, so it needs no inventory space; the tickets stay when the XP can't land. */
function canBuy(request) {
  if (request.shop !== STORE || request.stock !== STOCK.XP) return;
  request.unlock = true;
  if (!request.player.getSkillManager().canGainExperience(Shared.core().Skill.AGILITY, TICKET_XP)) {
    request.player.sendMessage("You cannot gain experience in that skill right now.");
    request.cancel = true;
  }
}

/** Buy 5/10/50 on Agility XP spends that many tickets. */
function units(request) {
  if (request.shop === STORE && request.stock === STOCK.XP) request.single = false;
}

function recolour(player) {
  const inventory = player.getInventory();
  for (const piece of RECOLOURED) inventory.adds(Shared.core().CacheDefinitions.getObjId(piece), 1);
  inventory.refreshItems();
}

function purchase(request) {
  if (request.shop !== STORE) return;
  if (request.stock === STOCK.XP) {
    request.handled = true;
    Shared.addXp(request.player, Shared.wearsBonusGloves(request.player) ? TICKET_XP * Shared.GLOVES_XP_BONUS : TICKET_XP);
  } else if (request.stock === STOCK.RECOLOUR) {
    request.handled = true;
    recolour(request.player);
  }
}

/** The old-ticket variant with its [number] filled in: how many the player holds now. */
function withCount(steps, count) {
  return JSON.parse(JSON.stringify(steps).replaceAll("[number]", String(count)));
}

function useOldTicket(event) {
  if (event.itemId !== items().AGILITY_ARENA_TICKET) return;
  if (!isJackie(event.definition ?? event.target?.getDefinition?.())) return;
  event.handled = true;
  const count = event.player.getInventory().getAmount(items().AGILITY_ARENA_TICKET);
  api.emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: event.target, npcId: event.npcId ?? event.target?.getId?.(),
    variant: CONVERT_VARIANT, exact: true, select: (steps) => withCount(steps, count), handled: false,
  });
}

function useGraceful(event) {
  const pieces = RECOLOURED.map((piece) => Shared.core().CacheDefinitions.getObjId(piece));
  if (!pieces.includes(event.itemId)) return;
  if (!isJackie(event.definition ?? event.target?.getDefinition?.())) return;
  event.handled = true;
  pendingRevert.set(event.player, event.item);
  api.emitCustomEvent("npc-dialogue:start", {
    player: event.player, npc: event.target, npcId: event.npcId ?? event.target?.getId?.(),
    variant: REVERT_VARIANT, exact: true, handled: false,
  });
}

/**
 * Yes, remove the colours: the piece used on her goes back to its default colour, free.
 * PWdp-n sits only in the Yes branch of the dump's variant (the No branch is the missing
 * step below), and the playing variant is checked too, so a stale pending piece can never
 * revert from another conversation. No clears it here; Escape is handled in revertClosed.
 */
function revertGraceful(event) {
  if (event.stepId === REVERT_NO_STEP) {
    pendingRevert.delete(event.player);
    return;
  }
  if (event.kind !== "message" || event.stepId !== REVERT_STEP) return;
  if (event.playing?.variant && event.playing.variant !== REVERT_VARIANT) return;
  const used = pendingRevert.get(event.player);
  pendingRevert.delete(event.player);
  if (!used) return;
  const recoloured = used.getId();
  const piece = RECOLOURED.find((name) => Shared.core().CacheDefinitions.getObjId(name) === recoloured);
  if (!piece) return;
  const inventory = event.player.getInventory();
  // The exact piece used (by slot), not the first of its id: it may have moved since the click.
  const slot = inventory.getItems().indexOf(used);
  if (slot < 0) return;
  const defaultId = Shared.core().CacheDefinitions.getObjId(piece.replace("_skillcapecolour", ""));
  inventory.setItem(slot, new (Shared.core().Item)(defaultId, 1));
  inventory.refreshItems();
  // The transcript's reply is a two-item box (recoloured piece, default piece), not a chat line.
  event.box = { items: [recoloured, defaultId] };
}

/**
 * "interface:closed": the chatbox closing (Escape, walking away, the talk ending) leaves any
 * pending piece cleared — checked a tick later, once a Continue that reopened the chatbox has
 * had its turn, as Ferox's busy release does.
 */
function revertClosed({ player }) {
  if (!pendingRevert.has(player)) return;
  afterTick(() => {
    if (pendingRevert.has(player) && !(player.getPacketSender().getChatboxGroupId?.() >= 0)) pendingRevert.delete(player);
  });
}

function convert(event) {
  if (event.kind !== "message" || event.stepId !== CONVERT_STEP) return;
  const inventory = event.player.getInventory();
  const count = inventory.getAmount(items().AGILITY_ARENA_TICKET);
  if (count <= 0) {
    event.handled = true;
    return;
  }
  inventory.delete(items().AGILITY_ARENA_TICKET, count);
  inventory.adds(items().BRIMHAVEN_VOUCHER, count);
  inventory.refreshItems();
}

module.exports = function attachStore(pluginApi) {
  api = pluginApi;
  api.onNpcInteraction(JACKIE, { Trade: trade });
  api.onNpcDialogueCondition(answerCondition);
  api.onCustomEvent("npc-dialogue:action", openFromDialogue);
  api.onCustomEvent("npc-dialogue:action", convert);
  api.onCustomEvent("npc-dialogue:action", revertGraceful);
  api.onCustomEvent("interface:closed", revertClosed);
  api.onCustomEvent("omnishop:describe", describe);
  api.onCustomEvent("omnishop:can-buy", canBuy);
  api.onCustomEvent("omnishop:units", units);
  api.onCustomEvent("omnishop:purchase", purchase);
  api.onItemOnNpc(useOldTicket);
  api.onItemOnNpc(useGraceful);
};

Object.assign(module.exports, {
  open, trade, openFromDialogue, answerCondition, describe, canBuy, units, purchase, useOldTicket, convert, useGraceful, revertGraceful, revertClosed,
  withCount, STORE, STOCK, TICKET_XP, RECOLOURED,
});
