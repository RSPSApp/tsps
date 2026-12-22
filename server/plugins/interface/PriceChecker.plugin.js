const { ItemContainer } = require("../../src/main/typescript/elvarg/game/model/container/ItemContainer");
const { StackType } = require("../../src/main/typescript/elvarg/game/model/container/StackType");
const { Item } = require("../../src/main/typescript/elvarg/game/model/Item");
const { ItemOnGroundManager } = require("../../src/main/typescript/elvarg/game/entity/impl/grounditem/ItemOnGroundManager");
const { PlayerStatus } = require("../../src/main/typescript/elvarg/game/model/PlayerStatus");
const { Sound } = require("../../src/main/typescript/elvarg/game/Sound");
const { Sounds } = require("../../src/main/typescript/elvarg/game/Sounds");

// OpenRune cache names: interface.ge_pricechecker and interface.ge_pricechecker_side.
const PRICE_CHECKER_INTERFACE_ID = 464;
const PRICE_CHECKER_SIDE_INTERFACE_ID = 238;
const SIDE_MODAL = (161 << 16) | 74; // toplevel_osrs_stretch:sidemodal, as the GE and bank use
const PRICE_CHECKER_CONTAINER_ID = (PRICE_CHECKER_INTERFACE_ID << 16) | 2;
const PRICE_CHECKER_INVENTORY_CONTAINER_ID = (PRICE_CHECKER_SIDE_INTERFACE_ID << 16) | 0;
const OPEN_PRICE_CHECKER_BUTTON = (387 << 16) | 3; // component.wornitems:pricechecker
const PRICE_CHECKER_DEPOSIT_ALL_BUTTON = (PRICE_CHECKER_INTERFACE_ID << 16) | 10; // component.ge_pricechecker:all
const PRICE_CHECKER_OUTPUT = (PRICE_CHECKER_INTERFACE_ID << 16) | 12; // component.ge_pricechecker:output
const PRICE_CHECKER_SLOTS = 28;
const PRICE_CHECKER_INVENTORY_ID = 90; // cache ge_pricechecker inventory
const PRICE_CHECKER_ITEM_FLAGS = 1086; // Op1-5 and Op10, as interface.ge_pricechecker configures.

class PriceCheckerContainer extends ItemContainer {
  constructor(player) {
    super(player, PRICE_CHECKER_SLOTS);
  }

  capacity() {
    return PRICE_CHECKER_SLOTS;
  }

  stackType() {
    return StackType.DEFAULT;
  }

  open() {
    const opening =
      this.player.getStatus?.() !== PlayerStatus.PRICE_CHECKING ||
      this.player.getInterfaceId?.() !== PRICE_CHECKER_INTERFACE_ID;
    this.player.setStatus(PlayerStatus.PRICE_CHECKING);
    this.player.getMovementQueue().reset();
    this.player
      .getPacketSender()
      .sendInterface(PRICE_CHECKER_INTERFACE_ID)
      .sendSubInterface(SIDE_MODAL, PRICE_CHECKER_SIDE_INTERFACE_ID, 3)
      .sendInterfaceScript(149, [PRICE_CHECKER_INVENTORY_CONTAINER_ID, 93, 4, 7, 1, -1,
        "Add", "Add-5", "Add-10", "Add-All", "Add-X"]);
    this.refreshItems();
    if (opening) {
      Sounds.sendSound(this.player, Sound.CONTAINER_OPEN);
    }
    return this;
  }

  refreshItems() {
    const prices = [];
    let total = 0;
    for (const item of this.getItems()) {
      if (!item?.isValid?.()) {
        prices.push(0n);
        continue;
      }
      const value = Math.max(0, Math.min(0x7fffffff, Number(item.getDefinition().getGrandExchangeValue()) || 0));
      // CS2 785 publishes unit prices. The display script (787) multiplies by quantity.
      prices.push(BigInt(value));
      total += value * item.getAmount();
    }
    this.player
      .getPacketSender()
      .sendInterfaceFlagsRange(PRICE_CHECKER_CONTAINER_ID, 0, PRICE_CHECKER_SLOTS - 1, PRICE_CHECKER_ITEM_FLAGS)
      .sendInterfaceFlagsRange(PRICE_CHECKER_INVENTORY_CONTAINER_ID, 0, PRICE_CHECKER_SLOTS - 1, PRICE_CHECKER_ITEM_FLAGS)
      .sendInventory(PRICE_CHECKER_INVENTORY_ID, PRICE_CHECKER_SLOTS,
        this.getItems().map((item) => ({ id: item.getId(), amount: item.getAmount() })))
      .sendInterfaceScript(785, prices)
      .sendString(
        `Total guide price:<br><col=ffffff>${Math.min(total, Number.MAX_SAFE_INTEGER).toLocaleString("en-US")}</col>`,
        PRICE_CHECKER_OUTPUT
      );
    this.player
      .getPacketSender()
      .sendItemContainer(
        this.player.getInventory(),
        PRICE_CHECKER_INVENTORY_CONTAINER_ID
      );
    return this;
  }

  full() {
    this.player.sendMessage("The pricechecker cannot hold any more items.");
    return this;
  }

  /**
   * Moves up to `amount` of the item in inventory `slot` (and, for an unstackable item, its sellable copies in other
   * slots) into the checker, slot by slot. Moving by id (switchItems) deleted the first copy of the id, which could be
   * a preset or untradeable one, while a plain copy went in: on closing, that plain copy came back as a second item.
   */
  depositFrom(slot, amount) {
    const inventory = this.player.getInventory();
    const first = inventory.getItems()[slot];
    if (!first || first.getId() <= 0) return 0;
    const id = first.getId();
    // Read before the move: emptying the slot turns `first` into an empty item, which isn't stackable.
    const stackable = first.getDefinition().isStackable();
    const slots = [slot, ...inventory.getItems().map((_, index) => index).filter((index) => index !== slot)];
    let left = amount;
    let moved = 0;
    for (const index of slots) {
      if (left <= 0) break;
      const source = inventory.getItems()[index];
      if (!source || source.getId() !== id || !source.isSellable()) continue;
      const take = Math.min(left, source.getAmount());
      const piece = source.clone().setAmount(take);
      if (this.getAddableAmount(piece) < take) {
        this.full();
        break;
      }
      inventory.deleteAtSlot(index, take, false);
      this.add(piece, false);
      left -= take;
      moved += take;
      if (stackable) break;
    }
    return moved;
  }

  depositAll() {
    if (
      this.player.getStatus() == PlayerStatus.PRICE_CHECKING &&
      this.player.getInterfaceId() == PRICE_CHECKER_INTERFACE_ID
    ) {
      let movedAny = false;
      const inventory = this.player.getInventory();
      for (let slot = 0; slot < inventory.capacity(); slot++) {
        const item = inventory.getItems()[slot];
        if (!item || item.getId() <= 0 || !item.isSellable() || item.getDefinition().getGrandExchangeValue() <= 0) {
          continue;
        }
        movedAny = this.depositFrom(slot, item.getAmount()) > 0 || movedAny;
      }
      this.refreshItems();
      inventory.refreshItems();
      if (movedAny) {
        Sounds.sendSound(this.player, Sound.DROP_ITEM);
      }
    }
  }

  deposit(id, amount, slot) {
    if (
      this.player.getStatus() == PlayerStatus.PRICE_CHECKING &&
      this.player.getInterfaceId() == PRICE_CHECKER_INTERFACE_ID
    ) {
      const source = this.player.getInventory().getItems()[slot];
      if (source?.getId() == id) {
        if (!source.isSellable()) {
          this.player.sendMessage("That item cannot be pricechecked because it isn't sellable.");
          return true;
        }
        if (source.getDefinition().getGrandExchangeValue() == 0) {
          this.player.sendMessage("There's no point pricechecking that item. It has no value.");
          return true;
        }
        if (this.depositFrom(slot, amount) > 0) Sounds.sendSound(this.player, Sound.DROP_ITEM);
        this.refreshItems();
        this.player.getInventory().refreshItems();
      }
      return true;
    }
    return false;
  }

  /** Moves up to `amount` of the checker's item in `slot` (and its other copies) back, each with its own meta. */
  withdraw(id, amount, slot) {
    if (
      this.player.getStatus() == PlayerStatus.PRICE_CHECKING &&
      this.player.getInterfaceId() == PRICE_CHECKER_INTERFACE_ID
    ) {
      if (this.items[slot]?.getId() == id) {
        const inventory = this.player.getInventory();
        // Read before the move: emptying the slot turns its item into an empty one, which isn't stackable.
        const stackable = this.items[slot].getDefinition().isStackable();
        const slots = [slot, ...this.items.map((_, index) => index).filter((index) => index !== slot)];
        let left = amount;
        let moved = false;
        for (const index of slots) {
          if (left <= 0) break;
          const source = this.items[index];
          if (!source || source.getId() !== id) continue;
          const take = Math.min(left, source.getAmount(), inventory.getAddableAmount(source.clone().setAmount(Math.min(left, source.getAmount()))));
          if (take <= 0) {
            inventory.full();
            break;
          }
          const piece = source.clone().setAmount(take);
          this.deleteAtSlot(index, take, false);
          inventory.add(piece, false);
          left -= take;
          moved = true;
          if (stackable) break;
        }
        this.refreshItems();
        inventory.refreshItems();
        if (moved) Sounds.sendSound(this.player, Sound.PICK_UP_ITEM);
      }
      return true;
    }
    return false;
  }
}

// Remove temporary items before closing. Returning them first could drop them on
// the floor if the inventory filled while Guide prices was open.
// "price-checker:remove-temporary-items" { player, discard(id, item), keepOpen? }: what `discard` accepts is taken out of
// the window (it may read the item first); the window then closes, unless `keepOpen` (the caller closes it itself, with
// "price-checker:close", once its own clean-up has made room). The same items as a save kept them beside a full inventory
// go too (OpenWindowItems), so an activity's clean-up at login needs only this event.
function removeTemporaryItems({ player, discard, keepOpen }) {
  const checker = player.__priceCheckerContainer;
  if (!checker) return;
  for (const item of checker.getValidItems()) {
    if (discard(item.getId(), item)) checker.deleteAtSlot(checker.getItems().indexOf(item), item.getAmount(), false);
  }
  if (!keepOpen && player.getInterfaceId() === PRICE_CHECKER_INTERFACE_ID) player.getPacketSender().sendInterfaceRemoval();
}

// "price-checker:close" { player, overflowAt? }: closed if it is open, its items back in the inventory. For an activity about
// to take its own items back; a conversation or another window stays as it is. What the inventory cannot take goes on the
// ground at `overflowAt` (a place the player can reach after leaving) and not where the player stands. A logout closes the
// window before the activity hears of it, so `returnItems` asks first, and this then still empties it.
function closeIfOpen({ player, overflowAt }) {
  const open = player.getInterfaceId() === PRICE_CHECKER_INTERFACE_ID;
  if (!open && !player.isLoggingOut?.()) return;
  const checker = player.__priceCheckerContainer;
  if (overflowAt && checker) {
    const inventory = player.getInventory();
    // Often called before the player has left an instance: outside it, the items must not belong to it.
    const instance = player.getPrivateArea();
    const area = instance?.contains?.(overflowAt) ? instance : null;
    let dropped = false;
    for (const item of checker.getValidItems()) {
      const returned = item.clone();
      const fits = Math.max(0, Math.min(returned.getAmount(), inventory.getAddableAmount(returned)));
      checker.deleteAtSlot(checker.getItems().indexOf(item), returned.getAmount(), false);
      if (fits > 0) inventory.add(returned.clone().setAmount(fits), false);
      if (fits < returned.getAmount()) {
        ItemOnGroundManager.registerLocation(player, returned.clone().setAmount(returned.getAmount() - fits), overflowAt, area);
        dropped = true;
      }
    }
    inventory.refreshItems();
    if (dropped) player.sendMessage("Your inventory is full, so your items from the price checker have been placed on the ground.");
  }
  if (open) player.getPacketSender().sendInterfaceRemoval();
}

const WINDOW_ITEMS_ATTRIBUTE = "inventory:window-items"; // PlayerSave.WINDOW_ITEMS_ATTRIBUTE (given back by OpenWindowItems)

/** Their own boat is at sea. A logout has recorded it and stepped them ashore before the window closes (Sailing.onLogout). */
function sailing(player) {
  const state = player.getSailing?.();
  return state?.boats.find((boat) => boat.slot === state.activeBoatSlot)?.location.kind === "at_sea";
}

// Closing the price checker (or logging out) hands everything back, like OSRS.
function returnItems({ player, interfaceId }) {
  const priceChecker = player?.__priceCheckerContainer;
  if (interfaceId !== PRICE_CHECKER_INTERFACE_ID || !priceChecker) {
    return;
  }
  // "price-checker:logout" { player }: an activity they are in takes its own items back first, as at its other exits.
  if (player.isLoggingOut?.() && priceChecker.getValidItems().length > 0) pluginApi.emitCustomEvent("price-checker:logout", { player });
  // Closing can't be refused, so what doesn't fit goes on the floor. Not at a logout inside an instance or on their boat:
  // the floor there is gone with the instance, and the next login is aboard again (Sailing.onLogin). It is kept beside the
  // inventory (as a save with the window open keeps it) and comes back at that login, wherever it puts the player.
  const inventory = player.getInventory();
  const keep = player.isLoggingOut?.() && (!!player.getPrivateArea?.() || sailing(player));
  const waiting = [];
  let dropped = false;
  for (const item of priceChecker.getValidItems()) {
    const returned = item.clone();
    const fits = keep ? Math.max(0, Math.min(returned.getAmount(), inventory.getAddableAmount(returned))) : returned.getAmount();
    dropped ||= inventory.getAddableAmount(returned) < returned.getAmount();
    priceChecker.deleteAtSlot(priceChecker.getItems().indexOf(item), returned.getAmount(), false);
    if (fits > 0) inventory.forceAdd(player, returned.clone().setAmount(fits));
    if (fits < returned.getAmount()) waiting.push({ id: returned.getId(), amount: returned.getAmount() - fits, meta: returned.getMeta() ?? null });
  }
  if (waiting.length > 0) {
    const rows = player.getAttribute(WINDOW_ITEMS_ATTRIBUTE);
    player.setAttribute(WINDOW_ITEMS_ATTRIBUTE, [...(Array.isArray(rows) ? rows : []), ...waiting]);
    dropped = false;
  }
  inventory.refreshItems();
  if (dropped) player.sendMessage("Your inventory is full, so your items from the price checker have been placed on the ground.");
}

/** "persistence:window-items": a save has the checker's items with the player's own. */
function savedItems({ player, items }) {
  items.push(...(player.__priceCheckerContainer?.getValidItems() ?? []));
}

function getPriceChecker(player) {
  if (!player) {
    return null;
  }
  if (!player.__priceCheckerContainer) {
    player.__priceCheckerContainer = new PriceCheckerContainer(player);
  }
  return player.__priceCheckerContainer;
}

let pluginApi;

function handlePriceCheckerButton(player, buttonId) {
  switch (buttonId) {
    case OPEN_PRICE_CHECKER_BUTTON:
      // Live refuses while fighting something alive and opens once the fight is over
      // (rsprox 240/1001355 t1964 refused, t1969 opened). docs/interface-interruption.md.
      if (pluginApi.getCombatFactory().inLiveCombat(player)) {
        player.getPacketSender().sendMessage("You cannot open the price checker screen while in combat.");
        return true;
      }
      if (player.busy?.()) {
        player.getPacketSender().sendInterfaceRemoval();
      }
      getPriceChecker(player)?.open();
      return true;
    case PRICE_CHECKER_DEPOSIT_ALL_BUTTON:
      getPriceChecker(player)?.depositAll();
      return true;
    default:
      return false;
  }
}

// Deposit quantity per right-click option, matching OSRS's Deposit-1/5/10/All/X
// convention. clickType 5 (X) prompts for a custom amount instead of a fixed one.
// This is the same clickType numbering ItemActionPacketListener.handleAction and
// InterfaceActionClickOpcode.handle both use for "which of the 5 right-click
// options was chosen" - see BankDepositBooth.plugin.js for the identical pattern.
const AMOUNT_BY_CLICK_TYPE = { 1: 1, 2: 5, 3: 10, 4: Number.MAX_SAFE_INTEGER };

function handlePriceCheckerDeposit(player, itemId, slot, clickType) {
  if (player?.getInterfaceId?.() !== PRICE_CHECKER_INTERFACE_ID) {
    return false;
  }
  const item = player.getInventory()?.getItems?.()[slot];
  if (!item || item.getId() !== itemId) {
    return false;
  }

  const fixedAmount = AMOUNT_BY_CLICK_TYPE[clickType];
  if (fixedAmount === undefined) {
    player.setEnteredAmountAction({
      execute: (entered) => {
        if (Number.isInteger(entered) && entered > 0) {
          getPriceChecker(player)?.deposit(itemId, entered, slot);
        }
      },
    });
    player.getPacketSender().sendEnterAmountPrompt("How many would you like to deposit?");
    return true;
  }

  const amount = Math.min(fixedAmount, player.getInventory().getAmount(itemId));
  if (amount > 0) {
    getPriceChecker(player)?.deposit(itemId, amount, slot);
  }
  return true;
}

function handlePriceCheckerWithdraw(player, itemId, slot, clickType) {
  if (player?.getInterfaceId?.() !== PRICE_CHECKER_INTERFACE_ID) {
    return false;
  }
  const priceChecker = getPriceChecker(player);
  const item = priceChecker?.getItems?.()[slot];
  if (!item || item.getId() !== itemId) {
    return false;
  }

  const fixedAmount = AMOUNT_BY_CLICK_TYPE[clickType];
  if (fixedAmount === undefined) {
    player.setEnteredAmountAction({
      execute: (entered) => {
        if (Number.isInteger(entered) && entered > 0) {
          getPriceChecker(player)?.withdraw(itemId, entered, slot);
        }
      },
    });
    player.getPacketSender().sendEnterAmountPrompt("How many would you like to withdraw?");
    return true;
  }

  const amount = Math.min(fixedAmount, priceChecker.getAmount(itemId));
  if (amount > 0) {
    priceChecker.withdraw(itemId, amount, slot);
  }
  return true;
}

module.exports = {
  name: "PriceChecker",
  description: "Price checker opened from the worn-items tab: deposit items to see each value and the total, and get them back on close.",
  register(api) {
    pluginApi = api;
    api.onCustomEvent("interface:closed", returnItems);
    api.onCustomEvent("persistence:window-items", savedItems);
    api.onCustomEvent("price-checker:remove-temporary-items", removeTemporaryItems);
    api.onCustomEvent("price-checker:close", closeIfOpen);
    api.onInterfaceActionButton(
      [OPEN_PRICE_CHECKER_BUTTON, PRICE_CHECKER_DEPOSIT_ALL_BUTTON],
      ({ player, buttonId }) => handlePriceCheckerButton(player, buttonId)
    );

    // Both item panels (238:0 mirrors the inventory slot-for-slot) arrive through
    // the generic interface-action path, not the main inventory's item actions.
    api.onInterfaceActionButton(
      PRICE_CHECKER_INVENTORY_CONTAINER_ID,
      ({ player, action, itemId, slot }) => {
        if (itemId == null || slot == null) {
          return false;
        }
        return handlePriceCheckerDeposit(player, itemId, slot, action);
      }
    );
    api.onInterfaceActionButton(
      PRICE_CHECKER_CONTAINER_ID,
      ({ player, action, itemId, slot }) => {
        if (itemId == null || slot == null) {
          return false;
        }
        return handlePriceCheckerWithdraw(player, itemId, slot, action);
      }
    );
  },
};
