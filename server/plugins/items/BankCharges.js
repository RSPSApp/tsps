"use strict";

/**
 * Configure-Charges on a banked item (docs/bank-configure-charges.md;
 * https://oldschool.runescape.wiki/w/Configure-Charges): how many charges the item is to have on withdrawal,
 * paid with what its charges cost from the bank. The client offers it as bank item op 9 on every item with cache
 * param 2257, whose value is a group. The items of a group share one amount.
 *
 * `BankCharges.register(api, spec)`, or a list of specs, from the plugin that owns the item's charges:
 * - `group`: the param's value; `attribute`: the player attribute that keeps the group's amount; `max`: the most
 *   charges an item holds;
 * - `materials`: [[ItemIdentifiers name, how many], ...] for `step` charges (default 1), or a function of the item;
 * - `worth(lots)`: the charges so many lots give, where several together give more than `step` each;
 * - `whole`: true for an item that by hand takes no lot it can't hold in full;
 * - `read(item, player)`, `write(item, charges, player, api)`: the item's charges;
 * - `items`: for a group shared by several plugins, the ItemIdentifiers names of this one's.
 *
 * `BankCharges.setAll(api, player, amount)` sets one amount for every item, as Hofuthand does (Hofuthand.plugin.js):
 * custom event SET_ALL_EVENT { player, amount }, which plugins with their own Configure-Charges answer too.
 */
const { restricted } = require("./PoweredStaff");

const CONFIGURE_CHARGES_OP = 9;
const GROUP_PARAM = 2257;
const SET_ALL_EVENT = "bank-charges:set-all";

/** The groups several plugins share: one amount for all their items. */
const SHARED = {
  WILDERNESS_WEAPONS: { group: 4346, attribute: "bank-charges:wilderness-weapons" },
  CRYSTAL_TOOLS: { group: 4338, attribute: "bank-charges:crystal-tools" },
  CRYSTAL_BOW_HALBERD_SHIELD: { group: 4361, attribute: "bank-charges:crystal-bow-halberd-shield" },
};

function setAll(api, player, amount) {
  api.emitCustomEvent(SET_ALL_EVENT, { player, amount });
}

/** The fewest lots that give `missing` charges. */
function fewestLots(missing, step, worth) {
  let lots = Math.ceil(missing / step);
  while (lots > 0 && worth(lots - 1) >= missing) lots--;
  return lots;
}

function register(api, specs) {
  for (const spec of [specs].flat()) registerGroup(api, spec);
}

function registerGroup(api, spec) {
  const { core } = api;

  const itemIds = spec.items?.map((name) => core.ItemIdentifiers[name]);

  function mine(item) {
    const id = item?.getId() ?? -1;
    if (id <= 0 || (itemIds && !itemIds.includes(id))) return false;
    const params = core.CacheDefinitions.getItem(id)?.params;
    return (params?.get?.(GROUP_PARAM) ?? params?.[GROUP_PARAM]) === spec.group;
  }

  function banked(player, item) {
    return core.Bank.isOpen(player) && mine(item) && item.getAmount() > 0 && tabs(player).some((bank) => bank.getItems().includes(item));
  }

  /** The bank's tabs, without the search results that repeat them. */
  function tabs(player) {
    return player.getBanks().slice(0, core.Bank.BANK_SEARCH_TAB_INDEX).filter(Boolean);
  }

  function setTarget({ player, amount }) {
    player.setAttribute(spec.attribute, Math.min(spec.max, amount));
  }

  function configure(event) {
    const { player, item, op } = event;
    if (op !== CONFIGURE_CHARGES_OP || !mine(item)) return;
    event.handled = true;
    if (!banked(player, item)) return;
    player.setEnteredAmountAction({
      acceptsZero: true,
      execute(amount) {
        if (banked(player, item) && Number.isInteger(amount) && amount >= 0) setTarget({ player, amount });
      },
    });
    player.getPacketSender().sendEnterAmountPrompt(
      `How many charges would you like the item to have on withdrawal? (0 - ${spec.max.toLocaleString("en-US")})`);
  }

  /** Every stack of `id` in the bank that can pay: a preset's copies never do. */
  function stacks(player, id) {
    return tabs(player).flatMap((bank) => bank.getItems().flatMap((item, slot) =>
      (item?.getId() === id && item.getAmount() > 0 && !restricted(item) ? [{ bank, slot, amount: item.getAmount() }] : [])));
  }

  function take(player, id, amount) {
    let left = amount;
    for (const { bank, slot, amount: held } of stacks(player, id)) {
      if (left <= 0) return;
      const taken = Math.min(left, held);
      bank.deleteAtSlot(slot, taken, false);
      left -= taken;
      // As a withdrawal does: a tab with nothing left in it closes up.
      if (slot === 0 && taken === held) core.Bank.reconfigureTabs(player);
    }
  }

  /**
   * Tops one withdrawn item up. Charges are never taken off. Where one lot of materials gives several charges, the
   * last lot may pass the amount asked for, and gives only what the item has room for (the Wiki's 85,899,346
   * ecto-tokens for a full bonecrusher are rounded up), unless the item is a `whole` one: "the bankers can only charge
   * items you'd be able to do in your inventory" (update of 5 March 2025). It takes the fewest lots that will do.
   */
  function topUp(player, item, target) {
    const before = spec.read(item, player);
    if (before >= target) return false;
    const step = spec.step ?? 1;
    const worth = spec.worth ?? ((lots) => lots * step);
    const wanted = Math.min(fewestLots(target - before, step, worth), spec.whole ? Math.floor((spec.max - before) / step) : Infinity);
    if (wanted === 0) return false;
    const materials = (typeof spec.materials === "function" ? spec.materials(item) : spec.materials)
      .map(([name, each]) => ({ id: core.ItemIdentifiers[name], each }));
    const lots = materials.reduce((most, { id, each }) =>
      Math.min(most, Math.floor(stacks(player, id).reduce((total, stack) => total + stack.amount, 0) / each)), wanted);
    if (lots > 0) {
      for (const { id, each } of materials) take(player, id, lots * each);
      spec.write(item, Math.min(spec.max, before + worth(lots)), player, api);
    }
    if (lots < wanted) {
      player.sendMessage(`<col=ff3045>You did not have enough resources to charge your ${item.getDefinition().getName()} up to ${target}.`);
    }
    return lots > 0;
  }

  function withdrawn({ player, items }) {
    if (!Array.isArray(items) || !core.Bank.isOpen(player)) return;
    const target = Math.min(spec.max, Number(player.getAttribute(spec.attribute)) || 0);
    if (target <= 0) return;
    const held = player.getInventory().getItems();
    const charged = items.filter((item) => mine(item) && !restricted(item) && held.includes(item) && topUp(player, item, target));
    if (charged.length > 0) player.getInventory().refreshItems();
  }

  api.persistAttribute(spec.attribute, 0);
  api.onCustomEvent(core.Bank.ITEM_OP_EVENT, configure);
  api.onCustomEvent(core.Bank.WITHDRAWN_ITEMS_EVENT, withdrawn);
  api.onCustomEvent(SET_ALL_EVENT, setTarget);
}

module.exports = { register, setAll, fewestLots, SET_ALL_EVENT, SHARED };
