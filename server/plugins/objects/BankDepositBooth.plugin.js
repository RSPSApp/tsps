const { Bank } = require("../../src/main/typescript/elvarg/game/model/container/impl/Bank");
const { Animation } = require("../../src/main/typescript/elvarg/game/model/Animation");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");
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
const QUANTITY_MODE_VARBIT = 4430;
const QUANTITY_INPUT_VARP = 1794;
const QUANTITY_ATTRIBUTE = "bank-deposit-box:quantity";
/** bank_depositbox_oplocu_askquantity: All Settings "Bank Deposit Box item quantity check" off. */
const DEPOSIT_ALL_ON_USE_VARBIT = 15958;
const DEPOSIT_ANIMATION = new Animation(834); // seq.human_leverdown
const CONTAINER_FLAGS = 0x2047e | (1 << Bank.SIDE_ITEM_OP); // Op1-6, Op9-10, Depth1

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

function open(player) {
  const sender = player?.getPacketSender?.();
  if (!sender) return;
  player.setInterfaceId(IFACE);
  Bank.sendSideOps(player);
  sender.sendSubInterface(MAIN_MODAL, IFACE, 0);
  sender.sendInterfaceFlagsRange(CONTAINER, 0, 27, CONTAINER_FLAGS);
  setQuantity(player, getQuantity(player));
  refresh(player);
  Sounds.sendSound(player, Sound.CONTAINER_OPEN);
}

function deposit(player, slot, itemId, amount, source = sources.get(player)) {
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

function promptAmount(player, callback) {
  // Never overwrite a prompt that is still open: two in-flight X prompts would
  // let the later one deposit against the stale slot.
  if (player.getEnteredAmountAction?.() != null) return;
  player.setEnteredAmountAction({ execute: callback });
  player.getPacketSender().sendEnterAmountPrompt("How many would you like to deposit?");
}

function handleDepositContainerAction(player, interfaceId, itemId, slot, clickType) {
  if (interfaceId !== CONTAINER || player.getInterfaceId?.() !== IFACE) return false;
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
    if (request.deposited) emitDeposited(player, sources.get(player));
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
    promptAmount(player, (entered) => deposit(player, slot, itemId, entered));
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

function handleDepositButton(player, button) {
  if (!player || player.getInterfaceId?.() !== IFACE) return false;
  if (pluginApi.emitCanBank(player, DEPOSIT_BOX_SOURCE) === false) return true;

  const quantity = BTN_QUANTITIES.get(button);
  if (quantity) {
    setQuantity(player, quantity);
    return true;
  }
  if (button === BTN_QUANTITY_X) {
    promptAmount(player, (entered) => {
      if (entered > 0) setQuantity(player, entered);
    });
    return true;
  }
  if (button === BTN_DEPOSIT_WORN || button === BTN_DEPOSIT_INV) {
    const from = button === BTN_DEPOSIT_WORN ? player.getEquipment() : player.getInventory();
    const itemCount = from.getValidItems().length;
    Bank.depositItems(player, from, true);
    if (from.getValidItems().length < itemCount) {
      player.performAnimation?.(DEPOSIT_ANIMATION);
      emitDeposited(player, sources.get(player));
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
  const { player, itemId, itemSlot } = event;
  const count = player.getInventory().getAmount(itemId);
  if (count <= 0) return;
  if (count === 1 || player.getPacketSender().getVarbit(DEPOSIT_ALL_ON_USE_VARBIT) === 1) {
    deposit(player, itemSlot, itemId, count, "box");
    return;
  }

  const choose = (amount) => () => deposit(player, itemSlot, itemId, amount, "box");
  const x = () => promptAmount(player, (amount) => deposit(player, itemSlot, itemId, amount, "box"));
  const options = count > 10
    ? ["1", choose(1), "5", choose(5), "10", choose(10), "X", x, "All", choose(Number.MAX_SAFE_INTEGER)]
    : count > 5
      ? ["1", choose(1), "5", choose(5), "X", x, "All", choose(Number.MAX_SAFE_INTEGER)]
      : ["1", choose(1), "X", x, "All", choose(Number.MAX_SAFE_INTEGER)];
  pluginApi.sendMultiChatboxPrompt(player, "How many would you like to deposit?", ...options);
}

/** Who asked for each open box ("bank:open-deposit-box" { source }). */
const sources = new WeakMap();

function openDepositBox({ player, source }) {
  if (pluginApi.emitCanBank(player, DEPOSIT_BOX_SOURCE) === false) return;
  sources.set(player, source);
  open(player);
}

module.exports = {
  name: "BankDepositBooth",
  description: "Opens the bank deposit box from the Deposit option of a deposit box, Zul-Andra's chest and the Trahaearn mine's cart, and handles its deposit buttons and items used on it.",
  register(api) {
    pluginApi = api;
    api.onObjectInteraction("Bank deposit box", { Deposit: openDepositBox });
    api.onObjectInteraction("Bank Deposit Box", { Deposit: openDepositBox });
    api.onObjectInteraction("Chest", { Deposit: openOtherBox });
    api.onObjectInteraction("Mine cart", { Deposit: openOtherBox });
    // Quest-owned deposit boxes can open the same native bank-deposit modal
    // after validating their own scene and progression gates.
    api.onCustomEvent("bank:open-deposit-box", openDepositBox);

    api.onInterfaceActionClick((event) => {
      if (handleDepositContainerAction(event.player, event.buttonId, event.itemId, event.slot, event.action)) {
        event.handled = true;
      }
    });

    api.onInterfaceActionButton(BUTTONS, (event) =>
      handleDepositButton(event.player, event.buttonId)
    );

    api.onItemOnObject((event) => {
      if (!isDepositBooth(event)) return;
      event.handled = true;
      if (keptOff(event.player, event.object?.getId?.())) return;
      if (pluginApi.emitCanBank(event.player, DEPOSIT_BOX_SOURCE) === false) return;
      promptItemOnBooth(event);
    });
  },
};
