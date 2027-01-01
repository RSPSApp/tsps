"use strict";

const { gone } = require("../../world/ScopedTalks");

const CHATBOX = (162 << 16) | 568;
const STATEMENT = 229, NPC = 231, PLAYER = 217, ITEM = 193;
const CONTINUE = new Map([[STATEMENT, 4], [NPC, 5], [PLAYER, 5], [ITEM, 0]]);
const STORE = 1430, STOCK = 16, BANK = 12;
const PVP_ICONS = 90, ICONS_TARGET = (161 << 16) | 3, SKIP = (PVP_ICONS << 16) | 16;
const retired = new WeakSet();
const talks = new WeakMap();
const shops = new WeakMap();
const amounts = new WeakSet();
const sessions = new WeakMap();
const pins = new WeakMap();
let core;
let shutdown = 0;

function logout({ player }) {
  sessions.set(player, {});
  const talk = talks.get(player);
  if (talk?.mount) retired.add(talk.mount);
  talks.delete(player);
  shops.delete(player);
  pins.delete(player);
}

// A window already open does not stop an action. windowCheck catches one that opens after a question.
function free(player) {
  return !gone(player) && !player.isLoggingOut() && !player.isLeavingWorld() && !player.isLocked()
    && !player.getMovementQueue().isMovementBlocked() && !core.Server.isShuttingDown()
    && !player.getUpdateFlag().flagged(core.Flag.FORCED_MOVEMENT);
}

// A cancelled teleport, forced move or movement hold can leave the player on the very same tile. A changed tile alone
// says nothing: items and spells work on the move, and a new walk closes the chatbox by itself.
function stay(player) {
  const movement = player.getMovementQueue();
  const serial = player.getTeleportSerial(), starts = player.getTeleportStarts(), force = player.getForceMovementGeneration();
  const block = movement.getBlockMovementGeneration(), stop = shutdown, session = sessions.get(player);
  return () => stop === shutdown && session === sessions.get(player) && free(player)
    && player.getTeleportSerial() === serial && player.getTeleportStarts() === starts
    && player.getForceMovementGeneration() === force && movement.getBlockMovementGeneration() === block;
}

function uninterrupted(player) {
  const sender = player.getPacketSender(), present = stay(player);
  const main = player.getInterfaceOpens(), writes = sender.getBusyWrites();
  return () => present() && player.getInterfaceOpens() === main && sender.getBusyWrites() === writes;
}

function windowCheck(player) {
  const valid = uninterrupted(player), sender = player.getPacketSender();
  const opens = sender.getInterruptibleInterfaceOpens();
  return () => valid() && sender.getInterruptibleInterfaceOpens() === opens;
}

// The bank covers the backpack, so an item option processed there was clicked before it opened.
function backpack(player) {
  return free(player) && player.getInterfaceId() !== BANK;
}

/**
 * Follows a Bank PIN request. Its lockout redraws a countdown box and then reopens the keypad itself, so only those
 * opens are expected, and so is BUSY when the keypad raises it as a modal (setBusyModal) and drops it on closing.
 * Returns whether nothing else opened, prompted or wrote BUSY by the time the PIN was accepted.
 */
function pinCheck(player) {
  const sender = player.getPacketSender(), keypad = core.CacheDefinitions.getInterfaceId("bankpin_keypad");
  let opens, main, box, writes, modal, valid = true;
  function note() {
    writes = sender.getBusyWrites();
    modal = sender.isBusyModal();
    opens = sender.getInterruptibleInterfaceOpens();
    main = player.getInterfaceOpens();
    box = sender.getSubInterfaceAt(CHATBOX);
  }
  // One write for each change of the modal. Raised and dropped again since the last look makes two.
  function busyIsModal() {
    const since = sender.getBusyWrites() - writes;
    return sender.isBusyModal() === modal ? since === 0 || (since === 2 && !modal) : since === 1;
  }
  function expect(drawn, reopened) {
    valid &&= busyIsModal() && player.getInterfaceOpens() === main + reopened
      && sender.getInterruptibleInterfaceOpens() === opens + drawn + reopened;
    note();
  }
  function look() {
    const now = sender.getSubInterfaceAt(CHATBOX), open = player.getInterfaceId() === keypad;
    const counting = !open && now?.groupId === STATEMENT;
    if (counting && sender.hasInputPrompt()) valid = false;
    expect(counting && now !== box ? 1 : 0, 0);
    return valid && (open || counting);
  }
  const wait = { opened: groupId => { if (groupId === keypad) expect(0, 1); } };
  note();
  pins.set(player, wait);
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      if (pins.get(player) !== wait || !look()) this.stop();
    }
  })(1, player));
  return () => {
    expect(0, 0);
    if (pins.get(player) === wait) pins.delete(player);
    return valid;
  };
}

function opened({ player, groupId }) {
  pins.get(player)?.opened(groupId);
}

// MultiChatboxPrompt owns option identity. Reject interruptions before its normal full removal.
function ask(player, title, ...choices) {
  if (!free(player)) return;
  const sender = player.getPacketSender(), owner = {};
  let valid;
  function beforeSelect() {
    if (valid?.()) return true;
    sender.closeChatboxFor(owner);
    return false;
  }
  sender.withChatboxOwner(owner, () => core.MultiChatboxPrompt.showPrompt("BountyHunter", player, title, choices, beforeSelect));
  valid = windowCheck(player);
}

function remember(player, talk) {
  const sender = player.getPacketSender();
  if (!talk.valid()) talk.interrupted = true;
  if (talk.mount) retired.add(talk.mount);
  if (!CONTINUE.has(sender.getChatboxGroupId()) || sender.getChatboxOwner() !== talk.owner || player.getDialogueManager().getOwner() !== talk.owner) {
    talks.delete(player);
    return;
  }
  talk.mount = sender.getSubInterfaceAt(CHATBOX);
  talk.opens = sender.getInterruptibleInterfaceOpens();
}

function follow(player, owner) {
  if (!owner || !CONTINUE.has(player.getPacketSender().getChatboxGroupId())) return;
  const talk = { owner, valid: uninterrupted(player), interrupted: false };
  const old = talks.get(player);
  if (old?.mount) retired.add(old.mount);
  talks.set(player, talk);
  remember(player, talk);
}

function show(player, chain) {
  const owner = {};
  player.getDialogueManager().startDialogues(chain, owner);
  follow(player, owner);
}

function redraw({ player }) {
  const talk = talks.get(player);
  if (!talk) return;
  // Play draws the box once more. Any other open since the last drawing interrupted it.
  const sender = player.getPacketSender(), drawn = sender.getSubInterfaceAt(CHATBOX) !== talk.mount ? 1 : 0;
  if (sender.getInterruptibleInterfaceOpens() !== talk.opens + drawn) talk.interrupted = true;
  remember(player, talk);
}

function amount(player, title, apply) {
  const action = { execute };
  amounts.add(action);
  player.setEnteredAmountAction(action);
  player.getPacketSender().sendEnterAmountPrompt(title);
  const valid = windowCheck(player);
  function execute(value) {
    if (player.getEnteredAmountAction() !== action || !valid()) return;
    player.setEnteredAmountAction(null);
    if (Number.isSafeInteger(value) && value > 0) apply(value);
  }
}

function drawn({ player, shopId }) {
  if (shopId !== STORE) return;
  const mount = player.getPacketSender().getOpenSubInterfaces().find(m => m.groupId === core.ShopManager.MAIN_INTERFACE_ID);
  if (!mount) return;
  // Remember every drawing, including one superseded by a different shop before input runs.
  retired.add(mount);
  shops.set(player, { mount, valid: windowCheck(player) });
}

function shopping(player, shop) {
  return shop?.valid() && player.getInterfaceId() === shop.mount.groupId
    && player.getPacketSender().getSubInterfaceAt(shop.mount.targetUid) === shop.mount;
}

function limitBuy(event) {
  if (event.shopId === STORE && !shopping(event.player, shops.get(event.player))) event.limit = 0;
}

function unused(index) {
  return index == null || index === -1 || index === 65535;
}

function input(event) {
  const { player, packet, clickedMount, clickedAmount } = event;
  if (!packet) return;
  if (packet.type === "dialogue_amount") {
    const action = player.getEnteredAmountAction();
    if (action !== clickedAmount && (amounts.has(action) || amounts.has(clickedAmount))) event.handled = true;
    return;
  }
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const packed = packet.widgetId >>> 16, split = packet.groupId ?? packed;
  const conflicts = packet.widgetId != null && (packed !== split || (packet.childId != null && packet.childId !== (packet.widgetId & 65535)));
  const sender = player.getPacketSender(), shop = shops.get(player);
  const store = core.ShopManager.MAIN_INTERFACE_ID;
  const talk = talks.get(player);
  if (conflicts && (CONTINUE.has(packed) || CONTINUE.has(split)) && talk && sender.getChatboxOwner() === talk.owner) {
    event.handled = true;
    return;
  }
  if (packet.widgetId === SKIP || (split === PVP_ICONS && packet.childId === (SKIP & 65535))) {
    const icons = sender.getSubInterfaceAt(ICONS_TARGET);
    if (conflicts || !free(player) || !unused(packet.slot) || icons?.groupId !== PVP_ICONS || icons !== clickedMount) event.handled = true;
    return;
  }
  if (packed === store || split === store) {
    if (!shop || sender.getSubInterfaceAt(shop.mount.targetUid) !== shop.mount) {
      if (retired.has(clickedMount)) event.handled = true;
      return;
    }
    if (conflicts || !shopping(player, shop) || clickedMount !== shop.mount) event.handled = true;
    else if (packet.childId === STOCK) {
      const row = core.ShopManager.getOpenShop(player)?.stock[packet.slot - 1];
      if (!Number.isInteger(packet.slot) || !row || row.itemId !== packet.itemId) event.handled = true;
    }
    return;
  }
  if (!CONTINUE.has(packed) && !CONTINUE.has(split)) return;
  if (!talk || sender.getChatboxOwner() !== talk.owner || player.getDialogueManager().getOwner() !== talk.owner) {
    if (retired.has(clickedMount) || (talk?.mount && clickedMount === talk.mount)) event.handled = true;
    return;
  }
  event.handled = true;
  const group = talk.mount.groupId, widget = (group << 16) | CONTINUE.get(group);
  const slot = packet.type === "widget_action" ? packet.slot : packet.childIndex;
  // The player SDK resumes the displayed group itself. A widget action must name the button.
  const groupResume = packet.type === "dialogue_continue" && packet.widgetId === (group << 16) && slot === -1;
  const action = packet.type === "widget_action";
  const matches = packet.widgetId == null
    ? action && split === group && packet.childId === CONTINUE.get(group)
    : packet.widgetId === widget;
  const button = matches && (unused(slot) || (slot === CONTINUE.get(group) && (!action || group === ITEM)));
  if (conflicts || clickedMount !== talk.mount || sender.getSubInterfaceAt(CHATBOX) !== talk.mount
      || (!groupResume && !button)) return;
  if (talk.interrupted || !talk.valid() || sender.getInterruptibleInterfaceOpens() !== talk.opens) {
    sender.closeChatboxFor(talk.owner, talk.mount);
    if (player.getDialogueManager().getOwner() === talk.owner) player.getDialogueManager().reset();
  } else {
    player.getDialogueManager().handleResume(widget, unused(slot) ? -1 : slot);
  }
  if (talks.get(player) === talk) remember(player, talk);
}

function stop() {
  shutdown++;
}

module.exports = function attachInteractions(api) {
  core = api.core;
  api.onCustomEvent("player:input", input);
  api.onCustomEvent("gameframe:ready", redraw);
  api.onCustomEvent("interface:opened", opened);
  api.onCustomEvent("shop:interface-drawn", drawn);
  api.onCustomEvent("shop:buy-limit", limitBuy);
  api.onPlayerLogout(logout);
  api.onServerShutdown(stop);
};
Object.assign(module.exports, { ask, show, follow, amount, free, backpack, stay, pinCheck });
