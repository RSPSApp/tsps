"use strict";

/**
 * Gives back the imbues a PvP death takes off its victim's items: SlayerHelmet's black masks and Slayer helmets, and
 * ScrollOfImbuing's rings. Each plugin keeps its own account of what it took, so either pays with the other switched off.
 */
class ImbueRefunds {
  /** Victim -> the imbues the death took, given back once it has returned the kept items. */
  #owed = new WeakMap();

  /** `nmz`: paid for in Nightmare Zone points; `zeal`: the imbued item's id if in Zeal Tokens, else null. */
  owe(player, { base, nmz, zeal }) {
    const owed = this.#owed.get(player) ?? [];
    owed.push({ base, nmz, zeal });
    this.#owed.set(player, owed);
  }

  /**
   * For "player:died" (after the kept items are back). A Nightmare Zone imbue is refunded in points, a Soul Wars one in
   * Zeal Tokens; any other, or one whose points would pass the cap (ours: the Wiki says nothing of the cap) or whose shop
   * gives nothing back, as a scroll of imbuing (deliverScroll).
   */
  pay(api, player) {
    const owed = this.#owed.get(player);
    if (!owed) return;
    this.#owed.delete(player);
    for (const { base, nmz, zeal } of owed) {
      if (zeal != null) {
        const request = { player, imbuedItemId: zeal, refunded: null };
        api.emitCustomEvent("soul-wars:refund-imbue", request);
        if (request.refunded != null) continue;
      } else if (nmz) {
        const request = { player, baseItemId: base, refunded: null };
        api.emitCustomEvent("nightmare-zone:refund-imbue", request);
        if (request.refunded != null) continue;
      }
      this.#deliverScroll(api, player);
    }
  }

  /**
   * Ours (the Wiki doesn't say where it goes): the refunded scroll goes to the inventory, else the bank (none for an
   * Ultimate Ironman), else on the floor where the victim stands a tick later, past the respawn's move, so it never
   * lies on the death tile for the killer.
   */
  #deliverScroll(api, player) {
    const { Item, Bank, ItemIdentifiers, ItemOnGroundManager, TaskManager, Task } = api.core;
    const id = ItemIdentifiers.SCROLL_OF_IMBUING;
    const scroll = new Item(id, 1);
    const inventory = player.getInventory();
    if (inventory.getAddableAmount(scroll) >= 1) {
      inventory.add(scroll);
      return;
    }
    const mode = { player, mode: "none" };
    api.emitCustomEvent("ironman:mode", mode);
    if (mode.mode !== "ultimate") {
      const bank = player.getBank(Bank.getTabForItem(player, id));
      if (bank.getAddableAmount(scroll) >= 1) {
        bank.add(scroll, false);
        return;
      }
    }
    TaskManager.submit(new (class extends Task {
      constructor() { super(1, player, false); }
      execute() {
        this.stop();
        if (player.isRegistered?.() === false) return;
        ItemOnGroundManager.registerLocation(player, scroll, player.getLocation().clone());
      }
    })());
  }
}

module.exports = { ImbueRefunds };
