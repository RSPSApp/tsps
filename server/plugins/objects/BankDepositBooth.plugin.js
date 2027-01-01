const { Bank } = require("../../src/main/typescript/elvarg/game/model/container/impl/Bank");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { gone } = require("../world/ScopedTalks");
const ZulrahAccess = require("../bosses/zulrah/Access.Zulrah");

let pluginApi;
/** The can-bank check's source for a deposit box (the Bank PIN, for one, lets these through). */
const DEPOSIT_BOX_SOURCE = "deposit-box";

/** Deposit boxes that aren't called one: Zul-Andra's chest and the Trahaearn mine's cart (Wiki, oldid=14703191 and 15330048). */
const ZUL_ANDRA_CHEST = "snakeboss_bankchest";
const OTHER_BOXES = [ZUL_ANDRA_CHEST, "prif_mine_wall_deposit"];
/** What Zul-Urgish says to a player at the chest who hasn't offered to be Zulrah's sacrifice. */
const NOT_ONE_OF_US = "standard-dialogue-using-the-zul-andra-deposit-chest-before-offering-yourself-as-a-sacrifice";

// RuneLite/OpenRune: interface.bank_depositbox and its cache-native components.
const IFACE = Bank.DEPOSIT_BOX_INTERFACE_ID;
const MAIN_MODAL = (161 << 16) | 16;
const INVENTORY_TAB = (161 << 16) | 79;
const INVENTORY_STONE = (161 << 16) | 62;
const CHAT = (162 << 16) | 568;
const uid = (child) => (IFACE << 16) | child;
const CONTAINER = uid(24);
const BTN_DEPOSIT_WORN = uid(30);
const BTN_DEPOSIT_INV = uid(31);
const BTN_QUANTITY_X = uid(38);
const BTN_QUANTITIES = new Map([
  [uid(35), 1],
  [uid(36), 5],
  [uid(37), 10],
  [uid(39), Number.MAX_SAFE_INTEGER],
]);
const BUTTONS = [BTN_DEPOSIT_WORN, BTN_DEPOSIT_INV, BTN_QUANTITY_X, ...BTN_QUANTITIES.keys()];
const BUSY_VARBIT = 12393;
const QUANTITY_MODE_VARBIT = 4430;
const QUANTITY_INPUT_VARP = 1794;
const QUANTITY_ATTRIBUTE = "bank-deposit-box:quantity";
/** bank_depositbox_oplocu_askquantity: All Settings "Bank Deposit Box item quantity check" off. */
const DEPOSIT_ALL_ON_USE_VARBIT = 15958;
const DEPOSIT_ANIMATION = new Animation(834); // seq.human_leverdown
const CONTAINER_FLAGS = 0x12047e | (1 << Bank.SIDE_ITEM_OP); // Op1-6, Op9-10, Depth1, DragTarget

function refresh(player) {
  const sender = player?.getPacketSender?.();
  if (!sender) return;
  // "bank:deposit-box-refreshed" { player }: before the items redraw, for content that labels their ops.
  pluginApi.emitCustomEvent("bank:deposit-box-refreshed", { player });
  sender.clearItemOnInterface(CONTAINER);
  sender.sendItemContainer(player.getInventory(), CONTAINER);
}

function getQuantity(player) {
  const amount = player?.getAttribute?.(QUANTITY_ATTRIBUTE);
  return Number.isInteger(amount) && amount > 0 ? amount : 1;
}

function setQuantity(player, amount) {
  const mode = amount === 1 ? 0
    : amount === 5 ? 1
      : amount === 10 ? 4
        : amount === Number.MAX_SAFE_INTEGER ? 2 : 3;
  player.setAttribute?.(QUANTITY_ATTRIBUTE, amount);
  const sender = player.getPacketSender();
  if (mode === 3) sender.sendConfig(QUANTITY_INPUT_VARP, Math.min(amount, 0x7fffffff));
  sender.sendVarbit(QUANTITY_MODE_VARBIT, mode);
}

// An interface id alone survives a gameframe redraw and can be reused by a later visit.
const boxes = new Map();
const amounts = new WeakSet();
const pending = new Map();
const menus = new Map();

function unavailable(player) {
  return gone(player) || player.isLeavingWorld?.() || pluginApi.core?.Server?.isShuttingDown();
}

/** Still here, and not taken elsewhere. A movement hold is no such thing: swinging a bullroarer takes one. */
function journey(player) {
  const serial = player.getTeleportSerial?.();
  const starts = player.getTeleportStarts?.();
  const movement = player.getForceMovementGeneration?.();
  return () => !unavailable(player) && serial === player.getTeleportSerial?.()
    && starts === player.getTeleportStarts?.()
    && movement === player.getForceMovementGeneration?.();
}

function cancelAmount(player, action) {
  pending.delete(player);
  // The prompt goes with its action, or it stays on screen taking an answer nobody hears.
  if (action && player.getEnteredAmountAction() === action) player.getPacketSender().abortInputPrompt();
}

function retire({ player }) {
  menus.delete(player);
  cancelAmount(player, pending.get(player));
  closeBox(player);
}

/** The box and its own prompt. An item used on a box needs no window, so its question outlasts one opened over it. */
function closeBox(player) {
  const action = pending.get(player);
  if (action?.box) cancelAmount(player, action);
  const box = boxes.get(player);
  if (!box) return;
  boxes.delete(player);
  const sender = player.getPacketSender();
  // Whoever wrote busy since then keeps it: the diary claims it before its window takes the box's place.
  if (box.busy !== null && box.busy === sender.getBusyWrites()) sender.sendVarbit(BUSY_VARBIT, 0);
  const closed = sender.closeSubInterfaceMount(box.main);
  if (sender.getSubInterfaceAt(INVENTORY_TAB) === box.side) {
    sender.sendSubInterface(INVENTORY_TAB, 149, 1);
    sender.sendInterfaceFlagsRange(INVENTORY_STONE, -1, -1, 2);
  }
  if (player.getInterfaceId() === IFACE && (closed || sender.getSubInterfaceAt(MAIN_MODAL)?.groupId !== IFACE)) {
    player.setInterfaceId(-1);
  }
}

/** A notice or a talk that comes or goes in the chatbox leaves the box as it is. Only its amount prompt goes with one that comes. */
function current(player, box) {
  if (!box || boxes.get(player) !== box) return false;
  const sender = player.getPacketSender();
  if (box.here() && player.getInterfaceId() === IFACE
      && sender.getSubInterfaceAt(MAIN_MODAL) === box.main
      && sender.getSubInterfaceAt(INVENTORY_TAB) === box.side) return true;
  closeBox(player);
  return false;
}

/**
 * Busy goes up the tick after the box opens and comes down with it (RSProx bf7398a5c0df4ae4ab6c96584d40efca; rsprox.net
 * 4254 t135-149, 4283 t96-99). Only the varbit, as the bank does: setBusyModal would also end the questions that
 * can be asked over the box, such as a spell's Configure. One that is up already takes any busy write for another
 * owner's, so busy waits for its answer.
 */
function raiseBusy({ player }) {
  const box = boxes.get(player);
  if (!box || box.busy !== null || box.opened === pluginApi.core?.World?.getProcessCycle() || !current(player, box)) return;
  const sender = player.getPacketSender();
  if (sender.getVarbit(BUSY_VARBIT) || sender.getChatboxOwner()) return;
  sender.sendVarbit(BUSY_VARBIT, 1);
  box.busy = sender.getBusyWrites();
}

// ClientConnection supplies the original mount and prompt before dispatch, including null
// for a click queued without a window. Never let an old answer dismiss a newer prompt.
function input(event) {
  const { player, packet, clickedMount, clickedAmount } = event;
  if (packet.type === "dialogue_amount") {
    const action = player.getEnteredAmountAction();
    if ((amounts.has(action) || amounts.has(clickedAmount)) && clickedAmount !== action) event.handled = true;
    return;
  }
  if (packet.type !== "widget_action" && packet.type !== "dialogue_continue") return;
  const group = packet.type === "widget_action" ? packet.groupId : packet.widgetId >>> 16;
  if (group !== IFACE && (packet.widgetId == null || packet.widgetId >>> 16 !== IFACE)) return;
  const box = boxes.get(player);
  if (group !== IFACE || (packet.widgetId != null && packet.widgetId >>> 16 !== group)
      || (packet.type === "widget_action" && packet.widgetId != null && (packet.widgetId & 0xffff) !== packet.childId)
      || !current(player, box) || clickedMount !== box.main) event.handled = true;
}

function open(player, source) {
  const sender = player?.getPacketSender?.();
  if (!sender) return;
  retire({ player });
  player.setInterfaceId(IFACE);
  Bank.sendSideOps(player);
  // RSProx bf7398a5c0df4ae4ab6c96584d40efca t2829-2839: no opening synth.
  sender.sendInterfaceScript(2524, [-1, -1]);
  const main = sender.mountSubInterface(MAIN_MODAL, IFACE, 0);
  const side = sender.mountSubInterface(INVENTORY_TAB, 907, 1);
  boxes.set(player, { source, main, side, here: journey(player), opened: pluginApi.core?.World?.getProcessCycle(), busy: null });
  sender.sendInterfaceFlagsRange(INVENTORY_STONE, -1, -1, 2);
  sender.sendInterfaceFlagsRange(CONTAINER, 0, 27, CONTAINER_FLAGS);
  setQuantity(player, getQuantity(player));
  refresh(player);
}

function deposit(player, slot, itemId, amount, source = boxes.get(player)?.source) {
  // Single choke point: even an amount entered after the prompt was opened
  // must re-check the bank veto before anything moves.
  if (pluginApi.emitCanBank(player, DEPOSIT_BOX_SOURCE) === false) return false;
  const inv = player?.getInventory?.();
  const slotItem = inv?.forSlot?.(slot);
  if (!inv || !slotItem || slotItem.getId() !== itemId) return false;

  const before = inv.getAmount(itemId);
  const finalAmount = Math.max(0, Math.min(amount, before));
  if (finalAmount <= 0) return false;

  // "bank:deposit-box-item" { player, slot, itemId, amount, handled }: potion storage takes a
  // storable potion when its deposit setting is on. The box's Deposit inventory button is a bulk
  // deposit and goes through the bank's own item check instead.
  const request = { player, slot, itemId, amount: finalAmount, handled: false };
  pluginApi.emitCustomEvent("bank:deposit-box-item", request);
  if (!request.handled) Bank.deposit(player, itemId, slot, finalAmount, true);
  if (inv.getAmount(itemId) >= before) return false;
  player.performAnimation?.(DEPOSIT_ANIMATION);
  refresh(player);
  emitDeposited(player, source);
  return true;
}

/** "bank:deposit-box-deposited" { player, source }: source is whoever asked for the box, if they said. */
function emitDeposited(player, source) {
  pluginApi.emitCustomEvent("bank:deposit-box-deposited", { player, source: source ?? "box" });
}

function promptAmount(player, callback, box) {
  // In the box a later X takes over from the one still open, as in the bank. Elsewhere an open prompt is left alone.
  const open = player.getEnteredAmountAction?.();
  if (open != null && !box) return;
  open?.cancel?.();
  const here = journey(player);
  const sender = player.getPacketSender();
  const action = {
    box,
    cancel() {
      if (pending.get(player) === action) pending.delete(player);
    },
    execute(amount) {
      if (pending.get(player) !== action || player.getEnteredAmountAction() !== action) return;
      action.cancel();
      player.setEnteredAmountAction(null);
      if (box ? !current(player, box) || sender.getInterruptibleInterfaceOpens() !== opens : !here()) return;
      if (Number.isInteger(amount) && amount > 0) callback(amount);
    },
  };
  pending.set(player, action);
  amounts.add(action);
  player.setEnteredAmountAction(action);
  sender.sendEnterAmountPrompt("Enter amount:"); // rsprox.net 2249 t261, t270, t283 and t290
  const opens = sender.getInterruptibleInterfaceOpens();
}

/**
 * A click on the box ends the amount prompt that was up, unless it asks for an amount itself: Deposit inventory,
 * the lock editor and a quantity button all do (rsprox.net 2249 t278, t285 and t291), as in the bank.
 */
function endingPrompt(player, click) {
  const open = player?.getEnteredAmountAction?.();
  const handled = click();
  if (handled && open && player.getEnteredAmountAction() === open) player.getPacketSender().abortInputPrompt();
  return handled;
}

function handleDepositContainerAction(player, interfaceId, itemId, slot, clickType) {
  if (interfaceId !== CONTAINER || player.getInterfaceId?.() !== IFACE) return false;
  const box = boxes.get(player);
  if (box && !current(player, box)) return true;
  if (clickType === Bank.SIDE_ITEM_OP) {
    const item = player.getInventory().forSlot(slot);
    if (!item || item.getId() !== itemId) return true;
    // Eating needs no leave to bank.
    if (Bank.consumeFromSide(player, itemId, slot)) return true;
    if (pluginApi.emitCanBank(player, DEPOSIT_BOX_SOURCE) === false) return true;
    // An item's own bank op (a coal bag's Empty) works here too (Wiki, 27 September 2018), so the bank's handlers answer:
    // `depositBox` tells them that no bank is open, and what banks something sets `deposited`.
    const request = { player, item, slot, op: clickType, handled: false, depositBox: true, deposited: false };
    pluginApi.emitCustomEvent(Bank.INVENTORY_OP_EVENT, request);
    if (request.handled) refresh(player);
    if (request.deposited) emitDeposited(player, boxes.get(player)?.source);
    return true;
  }
  if (pluginApi.emitCanBank(player, DEPOSIT_BOX_SOURCE) === false) return true;

  // cache script bank_depositbox_drawslot: op1 is selected quantity,
  // op2-6 are 1/5/10/X/All, and op10 is Examine.
  const amount = {
    1: getQuantity(player),
    2: 1,
    3: 5,
    4: 10,
    6: Number.MAX_SAFE_INTEGER,
  }[clickType];
  if (amount !== undefined) {
    deposit(player, slot, itemId, amount);
  } else if (clickType === 5) {
    const item = player.getInventory().forSlot(slot);
    // The item itself, in whatever slot it is by the time the amount is entered.
    if (box && item?.getId() === itemId) promptAmount(player, (entered) =>
      deposit(player, player.getInventory().getItems().indexOf(item), itemId, entered), box);
  } else if (clickType === 10) {
    const definition = player.getInventory().forSlot(slot)?.getDefinition?.();
    player.sendMessage(
      definition?.getExamine?.() || definition?.getName?.() || "Nothing interesting happens."
    );
  } else {
    return false;
  }
  return true;
}

/**
 * cache script 705 has already swapped the two slots on screen, so the inventory follows, or the redraw puts them back.
 * After it an open amount prompt is aborted (rsprox.net 2249 t261-265).
 */
function dragItem(event) {
  const { player, packet } = event;
  if (packet?.type !== "widget_drag" || packet.sourceWidgetId !== CONTAINER) return;
  event.handled = true;
  if (!current(player, boxes.get(player))) return;
  const inventory = player.getInventory();
  const { sourceSlot: from, targetSlot: to } = packet;
  const inside = (slot) => Number.isInteger(slot) && slot >= 0 && slot < inventory.capacity();
  if (packet.targetWidgetId === CONTAINER && inside(from) && inside(to) && from !== to
      && inventory.forSlot(from)?.getId() === packet.sourceItemId) inventory.swap(from, to).refreshItems();
  refresh(player);
  player.getPacketSender().abortInputPrompt();
}

function handleDepositButton(player, button) {
  if (!player || player.getInterfaceId?.() !== IFACE) return false;
  if (pluginApi.emitCanBank(player, DEPOSIT_BOX_SOURCE) === false) return true;

  const box = boxes.get(player);
  if (box && !current(player, box)) return true;
  const quantity = BTN_QUANTITIES.get(button);
  if (quantity) {
    setQuantity(player, quantity);
    return true;
  }
  if (button === BTN_QUANTITY_X) {
    if (box) promptAmount(player, (entered) => setQuantity(player, entered), box);
    return true;
  }
  if (button === BTN_DEPOSIT_WORN || button === BTN_DEPOSIT_INV) {
    const from = button === BTN_DEPOSIT_WORN ? player.getEquipment() : player.getInventory();
    const itemCount = from.getValidItems().length;
    Bank.depositItems(player, from, true);
    if (from.getValidItems().length < itemCount) {
      player.performAnimation?.(DEPOSIT_ANIMATION);
      emitDeposited(player, boxes.get(player)?.source);
    }
    refresh(player);
    return true;
  }
  return false;
}

function isOtherBox(objectId) {
  return OTHER_BOXES.some((name) => pluginApi.core.CacheDefinitions.getLocId(name) === objectId);
}

/** Zul-Andra's chest is for those who "volunteer themselves as sacrifice to Zulrah" (Wiki, Zul-Andra, oldid=15402994). */
function keptOff(player, objectId) {
  const { CacheDefinitions, NpcIdentifiers } = pluginApi.core;
  if (objectId !== CacheDefinitions.getLocId(ZUL_ANDRA_CHEST) || ZulrahAccess.stageOf(player) >= ZulrahAccess.STAGE.ACCEPTED) return false;
  pluginApi.emitCustomEvent("npc-dialogue:start", { player, npcId: NpcIdentifiers.ZUL_URGISH, variant: NOT_ONE_OF_US, exact: true, handled: false });
  return true;
}

function openOtherBox(event) {
  if (!isOtherBox(event.objectId)) return false;
  if (!keptOff(event.player, event.objectId)) openDepositBox(event);
}

function isDepositBooth(event) {
  if (isOtherBox(event.object?.getId?.())) return true;
  const name = event.object?.getDefinition?.()?.getName?.();
  return typeof name === "string" && name.trim().toLowerCase() === "bank deposit box";
}

function promptItemOnBooth(event) {
  const { player, item, itemId } = event;
  // The used item itself, in whatever slot it has been dragged to.
  const slotNow = () => player.getInventory().getItems().indexOf(item);
  const ownsItem = () => slotNow() >= 0 && item?.getId() === itemId && item.getAmount() > 0;
  if (!ownsItem()) return;
  menus.delete(player);
  const count = player.getInventory().getAmount(itemId);
  if (count <= 0) return;
  if (count === 1 || player.getPacketSender().getVarbit(DEPOSIT_ALL_ON_USE_VARBIT) === 1) {
    deposit(player, slotNow(), itemId, count, "box");
    return;
  }

  const sender = player.getPacketSender();
  const here = journey(player);
  const move = (amount) => {
    if (here() && ownsItem()) deposit(player, slotNow(), itemId, amount, "box");
  };
  const choose = (amount) => () => move(amount);
  const x = () => promptAmount(player, move);
  const { OPTIONS_WIDGET_ID } = pluginApi.core.MultiChatboxPrompt;
  const options = count > 10
    ? ["1", choose(1), "5", choose(5), "10", choose(10), "X", x, "All", choose(Number.MAX_SAFE_INTEGER)]
    : count > 5
      ? ["1", choose(1), "5", choose(5), "X", x, "All", choose(Number.MAX_SAFE_INTEGER)]
      : ["1", choose(1), "X", x, "All", choose(Number.MAX_SAFE_INTEGER)];
  const menu = {};
  const beforeSelect = () => {
    const live = menus.get(player) === menu && here() && ownsItem();
    if (menus.get(player) === menu) menus.delete(player);
    // A refused answer takes the menu down too: nothing else would answer it.
    if (!live) sender.closeInterface(OPTIONS_WIDGET_ID >>> 16);
    return live;
  };
  if (!pluginApi.core.MultiChatboxPrompt.showPrompt(module.exports.name, player,
    "How many would you like to deposit?", options, beforeSelect)) return;
  menus.set(player, menu);
}

function openDepositBox({ player, source }) {
  if (unavailable(player) || pluginApi.emitCanBank(player, DEPOSIT_BOX_SOURCE) === false) return;
  open(player, source);
}

function interfaceChanged({ player, previousId }) {
  if (previousId === IFACE) closeBox(player);
}

function interfaceOpened({ player, targetUid }) {
  if (targetUid === MAIN_MODAL || targetUid === INVENTORY_TAB) closeBox(player);
  else if (targetUid === CHAT) menus.delete(player);
}

function interfaceClosed({ player, interfaceId }) {
  if (interfaceId === (pluginApi.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID >>> 16)) menus.delete(player);
}

function shutdown() {
  menus.clear();
  for (const player of boxes.keys()) retire({ player });
  for (const player of pending.keys()) retire({ player });
}

module.exports = {
  name: "BankDepositBooth",
  description: "Opens the bank deposit box from the Deposit option of a deposit box, Zul-Andra's chest and the Trahaearn mine's cart, and handles its deposit buttons and items used on it.",
  register(api) {
    pluginApi = api;
    api.onCustomEvent("player:input", input);
    api.onCustomEvent("player:widget-action", dragItem);
    api.onCustomEvent("interface:changed", interfaceChanged);
    api.onCustomEvent("interface:opened", interfaceOpened);
    api.onCustomEvent("interface:closed", interfaceClosed);
    api.onPlayerProcess?.(raiseBusy);
    api.onCustomEvent("gameframe:ready", retire);
    api.onCustomEvent("player:died", retire);
    api.onPlayerDisconnect?.(retire);
    api.onPlayerLogout?.(retire);
    api.onServerShutdown?.(shutdown);
    api.onObjectInteraction("Bank deposit box", { Deposit: openDepositBox });
    api.onObjectInteraction("Bank Deposit Box", { Deposit: openDepositBox });
    api.onObjectInteraction("Chest", { Deposit: openOtherBox });
    api.onObjectInteraction("Mine cart", { Deposit: openOtherBox });
    // Quest-owned deposit boxes can open the same native bank-deposit modal
    // after validating their own scene and progression gates.
    api.onCustomEvent("bank:open-deposit-box", openDepositBox);

    api.onInterfaceActionClick((event) => {
      if (endingPrompt(event.player, () =>
        handleDepositContainerAction(event.player, event.buttonId, event.itemId, event.slot, event.action))) event.handled = true;
    });

    api.onInterfaceActionButton(BUTTONS, (event) =>
      endingPrompt(event.player, () => handleDepositButton(event.player, event.buttonId))
    );

    api.onItemOnObject((event) => {
      if (!isDepositBooth(event)) return;
      event.handled = true;
      if (unavailable(event.player) || keptOff(event.player, event.object?.getId?.())) return;
      if (pluginApi.emitCanBank(event.player, DEPOSIT_BOX_SOURCE) === false) return;
      promptItemOnBooth(event);
    });
  },
};
