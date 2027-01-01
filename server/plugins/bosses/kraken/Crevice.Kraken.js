"use strict";

/**
 * The Kraken Cove crevice shortcut (see ../Kraken.plugin.js for behaviour and sources).
 *
 * Crevice (ObjectIdentifiers CREVICE_4 = 537) at (2280, 10017) Enter leads into the
 * Kraken boss pool at (2280, 10022); Crevice (CREVICE_5 = 538) at (2280, 10021) Use
 * leads back out to (2280, 10016). The out-landing is the tile players stand on at
 * the crevice (verified walkable in testing). The boss-side landing has no Wiki or
 * cache source: it is cross-checked against ReasonPS and stated as such (rule 10) —
 * an RSPS reference, not a capture. Plain moves: no squeeze animation was captured,
 * so none is played (estimate). Private rents an owned room; Peek counts the public
 * boss room (Wiki: Transcript:Crevice (Kraken Cove); cache loc 537 op3).
 */

const Shared = require("./Shared.Kraken");
const { playersInBossRoom } = require("./Area.Kraken");
const Instance = require("./Instance.Kraken");
const { cancelExplosiveWake } = require("./Disturb.Kraken");
const PRIVATE_FEE = 25000;
/**
 * The spam line after the fee (rsprox_transcripts/237/01150.txt t11116, t11119: "Payment has been
 * taken from your inventory: 25,000 x Coins"). Nobody recorded a bank payment here; the bank
 * wording is live's for other bank-paid fees (Vorkath's and Theatre of Blood's retrieval).
 */
const PAYMENT_SOURCE_TEXT = { inventory: "your inventory", bank: "your bank" };
/**
 * The recorded prompt and warning (rsprox_transcripts/237/01150.txt): Private opens chatbox_multi_init
 * "Pay 25,000 x Coins?" / "Yes, pay 25,000 x Coins.|No, don't pay." (t11116). On Yes (t11119) the payment
 * line, then the red mesbox below with no continue while the room loads, shown again with "Click here to
 * continue" two ticks later (t11121).
 */
const PROMPT_TITLE = "Pay 25,000 x Coins?";
const PROMPT_YES = "Yes, pay 25,000 x Coins.";
const PROMPT_NO = "No, don't pay.";
const WARNING = "<col=7f0000>Any items you leave in here will be lost.</col>";
const WARNING_CONTINUE_TICKS = 2;

const CREVICE_IN_TILE = [2280, 10017, 0];
const BOSS_SIDE_TILE = [2280, 10022, 0];
const CREVICE_OUT_TILE = [2280, 10021, 0];
const COVE_SIDE_TILE = [2280, 10016, 0];

function creviceIds() {
  const { CREVICE_4, CREVICE_5 } = Shared.core().ObjectIdentifiers;
  return { IN: CREVICE_4, OUT: CREVICE_5 };
}

function at(object, tile) {
  const location = object?.getLocation?.();
  return !!location
    && location.getX() === tile[0]
    && location.getY() === tile[1]
    && location.getZ() === tile[2];
}

function go(player, tile) {
  const { Location } = Shared.core();
  player.moveTo(new Location(tile[0], tile[1], tile[2]));
  return true;
}

function enter({ player, object }) {
  if (!object || !Shared.alive(player)) return false;
  if (object.getId?.() !== creviceIds().IN || !at(object, CREVICE_IN_TILE)) return false;
  return go(player, BOSS_SIDE_TILE);
}

function use({ player, object }) {
  if (!object || !Shared.alive(player)) return false;
  if (object.getId?.() !== creviceIds().OUT || !at(object, CREVICE_OUT_TILE)) return false;
  cancelExplosiveWake(player);
  Instance.leave(player);
  return go(player, COVE_SIDE_TILE);
}

// Wiki (Kraken): the fee "can be deducted directly from the bank". The recording pays from the
// inventory; which source goes first is ours: the inventory when it holds the fee, else the bank.
function feeSource(player) {
  return player.getInventory().getAmount(Shared.core().ItemIdentifiers.COINS) >= PRIVATE_FEE ? "inventory" : "bank";
}

function containers(player, source) {
  if (source === "inventory") return [player.getInventory()];
  const { Bank } = Shared.core();
  const out = [];
  for (let tab = 0; tab < Bank.TOTAL_BANK_TABS; tab++) {
    if (tab !== Bank.BANK_SEARCH_TAB_INDEX) out.push(player.getBank(tab));
  }
  return out;
}

function coins(containers, id) {
  return containers.reduce((sum, container) => sum + container.getAmount(id), 0);
}

function snapshot(containers) {
  return containers.map(container => ({ container, entries: container.getItems().map(item => item && ({
    item, id: item.getId(), amount: item.getAmount(), meta: item.clone().getMeta(),
  })) }));
}

function restore(snapshots) {
  for (const { container, entries } of snapshots) {
    for (const entry of entries) if (entry) entry.item.setId(entry.id).setAmount(entry.amount).setMeta(entry.meta);
    container.setItems(entries.map(entry => entry?.item ?? null));
    container.refreshItems();
  }
}

function sameContext(event, position, area) {
  const { player, object } = event;
  if (!Shared.alive(player) || player.getPrivateArea?.() || player.getArea() !== area) return false;
  if (!player.getLocation().equals(position) || object?.getId?.() !== creviceIds().IN || !at(object, CREVICE_IN_TILE)) return false;
  return Shared.core().World.findCacheObject(player, object.getId(), object.getLocation()) === object;
}

function bankUnlocked(event, position, area) {
  const pin = { player: event.player, feature: "kraken-instance", resume: () => {
    const player = event.player, sender = player.getPacketSender();
    if (sameContext(event, position, area) && player.getInterfaceId() < 0
      && sender.getChatboxGroupId() < 0 && !player.getEnteredAmountAction()
      && !player.getEnteredSyntaxAction() && !player.getDialogueManager().getCurrent()) {
      promptPrivate(event, position, area);
    }
  } };
  Shared.api().emitCustomEvent("bank-pin:guard", pin);
  return !pin.locked && sameContext(event, position, area);
}

function confirmPrivate(event, position, area, source) {
  const { player } = event;
  if (!sameContext(event, position, area)) return;
  if (source === "bank" && !bankUnlocked(event, position, area)) return;
  const selected = containers(player, source), id = Shared.core().ItemIdentifiers.COINS;
  // No source gives live's line for too few coins, so none is sent.
  if (coins(selected, id) < PRIVATE_FEE) return;
  const before = snapshot(selected), total = coins(selected, id);
  const room = Instance.create(player);
  if (!room) { player.sendMessage("The private room could not be opened."); return; }
  try {
    if (!sameContext(event, position, area)) { Instance.discard(room); return; }
    if (source === "bank" && !bankUnlocked(event, position, area)) { Instance.discard(room); return; }
    let left = PRIVATE_FEE;
    for (const container of selected) {
      const take = Math.min(left, container.getAmount(id));
      if (take > 0) container.deleteNumber(id, take);
      left -= take;
    }
    if (left || coins(selected, id) !== total - PRIVATE_FEE) throw new Error("Kraken fee debit did not complete");
    Instance.enter(room, player);
    go(player, BOSS_SIDE_TILE);
    player.getPacketSender().sendTypedMessage(Shared.core().ChatType.SPAM,
      `Payment has been taken from ${PAYMENT_SOURCE_TEXT[source]}: ${PRIVATE_FEE.toLocaleString("en-GB")} x Coins`);
  } catch (error) {
    try { Instance.leave(player); }
    finally {
      try { Instance.discard(room); }
      finally { restore(before); player.moveTo(position); }
    }
    player.sendMessage("The private room could not be opened.");
    return;
  }
  // Outside the debit's rollback: the room is paid for and entered.
  warn(player, room);
}

/** The lost-items warning: first without a continue, then the box the player clicks on. */
function warn(player, room) {
  const { StatementDialogue, DialogueChainBuilder } = Shared.core();
  StatementDialogue.send(player, WARNING, false);
  later(WARNING_CONTINUE_TICKS, () => {
    if (player.getPrivateArea?.() !== room || !Shared.alive(player) || player.getDialogueManager().getCurrent()) return;
    player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, WARNING)));
  });
}

function later(ticks, action) {
  const { Task, TaskManager } = Shared.core();
  TaskManager.submit(new (class extends Task {
    constructor() {
      super(Math.max(1, ticks), null, false);
    }
    execute() {
      this.stop();
      action();
    }
  })());
}

function payPrivate(event, position, area) {
  confirmPrivate(event, position, area, feeSource(event.player));
}

function promptPrivate(event, position, area) {
  if (!sameContext(event, position, area)) return;
  Shared.api().sendMultiChatboxPrompt(event.player, PROMPT_TITLE,
    PROMPT_YES, () => payPrivate(event, position, area),
    PROMPT_NO, () => {});
}

function privateEntry(event) {
  if (!event.object || !Shared.alive(event.player)) return false;
  if (event.object.getId?.() !== creviceIds().IN || !at(event.object, CREVICE_IN_TILE)) return false;
  promptPrivate(event, event.player.getLocation().clone(), event.player.getArea());
  return true;
}

/** Peek's line (Wiki: Transcript:Crevice (Kraken Cove), Peeking). */
function peekText(count) {
  if (count === 0) return "You look inside the crevice and see no adventurers inside the cave.";
  if (count === 1) return "You look inside the crevice and see 1 adventurer inside the cave.";
  return `You look inside the crevice and see ${count} adventurers inside the cave.`;
}

/** Peek on the entrance crevice: how many adventurers are in the public boss room. */
function peek({ player, object }) {
  if (!object || !Shared.alive(player)) return false;
  if (object.getId?.() !== creviceIds().IN || !at(object, CREVICE_IN_TILE)) return false;
  player.sendMessage(peekText(playersInBossRoom().length));
  return true;
}

function attach(api) {
  api.onObjectInteraction("Crevice", { Enter: enter, Use: use, Private: privateEntry, Peek: peek });
}

module.exports = { attach, enter, use, peek, peekText, COVE_SIDE_TILE };
