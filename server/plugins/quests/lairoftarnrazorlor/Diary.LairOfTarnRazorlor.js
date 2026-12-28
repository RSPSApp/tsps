"use strict";

/**
 * Tarn's diary: Read, and its use on a Salve amulet.
 *
 * Captured (LairOfTarnRazorlor.bin): Read (tick 952) sets busy, plays human_readbook (1350) and opens the book (392)
 * titled "The Diary of Tarn Razorlor"; closing it clears busy. The pages are data/diary.json (every spread, from
 * local captures 1768 and 3082). The diary on a Salve amulet (tick 957): busy, the make-X ("How many would you like to
 * enchant?", the amulet shown as "Salve amulet", up to the amulets held); the choice (958) turns them all on the next
 * tick (959): "You enchant the Salve amulets.", spotanim 1012, seq 5637, sound 141, busy off.
 *
 * A single amulet (local capture 1768, tick 9762) turns at once, with no menu: "You enchant the Salve amulet.", the
 * same animation, spotanim and sound.
 *
 * Wiki (Salve amulet(ei)): the diary also turns a Salve amulet(i) into a Salve amulet(ei); not captured.
 */
const DIARY = require("./data/diary.json");

const BUSY_VARBIT = 12393;
const ENCHANT_SEQ = 5637;
const ENCHANT_SPOT = 1012;
const ENCHANT_SOUND = 141;
const ENCHANT_ONE = "You enchant the Salve amulet.";
const ENCHANT_MANY = "You enchant the Salve amulets.";

module.exports = function createDiary(api) {
  const { Animation, CacheDefinitions, CreationMenu, Graphic, Item } = api.core;
  const { openBook, bookPagesFromSpreads } = require("../QuestRuntime");

  const named = (name) => {
    const id = CacheDefinitions.getObjId(name);
    if (!Number.isInteger(id)) throw new Error(`Lair of Tarn Razorlor: cache has no obj "${name}"`);
    return id;
  };
  const DIARY_ID = named("lotr_diary");
  /** Plain to enchanted: the Salve amulet and each of its imbued forms (Nightmare Zone, Soul Wars, scroll of imbuing). */
  const ENCHANTS = new Map([
    [named("crystalshard_necklace"), named("lotr_crystalshard_necklace_upgrade")],
    [named("nzone_salve_amulet"), named("nzone_salve_amulet_e")],
    [named("sw_salve_amulet"), named("sw_salve_amulet_e")],
    [named("pvpa_salve_amulet"), named("pvpa_salve_amulet_e")],
  ]);
  const PAGES = bookPagesFromSpreads(DIARY.spreads);

  function read({ player }) {
    openBook(player, DIARY.title, PAGES);
    return true;
  }

  function held(player, itemId) {
    return player.getInventory().getAmount(itemId);
  }

  function useOnAmulet(event) {
    const { player } = event;
    if (event.handled) return false;
    const ids = [event.usedItemId, event.usedWithItemId];
    if (!ids.includes(DIARY_ID)) return false;
    const amulet = ids.find((id) => ENCHANTS.has(id));
    if (amulet === undefined) return false;
    event.handled = true;
    if (held(player, amulet) === 1) {
      enchant(player, amulet, 1);
      return true;
    }
    const sender = player.getPacketSender();
    sender.sendVarbit(BUSY_VARBIT, 1);
    let answered = false;
    sender.sendCreationMenu(new CreationMenu("How many would you like to enchant?", [amulet], {
      execute: (itemId, amount) => {
        answered = true;
        api.core.TaskManager.submit(new api.core.CountdownTask(player, 1, () => enchant(player, itemId, amount)));
      },
    }, {
      maxAmount: held(player, amulet),
      // Closed without a choice (Escape, a walk): the busy varbit set for the menu goes back to 0. An answer keeps it
      // until the enchant a tick later. The core closes the menu just before it runs the answer, so look a tick on.
      onClose: () => api.core.TaskManager.submit(new api.core.CountdownTask(player, 1, () => {
        if (!answered) sender.sendVarbit(BUSY_VARBIT, 0);
      })),
    }));
    return true;
  }

  function enchant(player, amulet, amount) {
    const product = ENCHANTS.get(amulet);
    const count = Math.min(amount | 0, held(player, amulet));
    player.getPacketSender().sendVarbit(BUSY_VARBIT, 0);
    if (!product || count <= 0 || !player.getInventory().contains(DIARY_ID)) return;
    const inventory = player.getInventory();
    for (let i = 0; i < count; i++) {
      const slot = inventory.getSlotForItemId(amulet);
      if (slot < 0) break;
      // The amulet keeps what it carries: whether its imbue is paid back, a preset's restriction.
      inventory.setItem(slot, new Item(product, 1, inventory.getItems()[slot].getMeta()));
    }
    inventory.refreshItems();
    player.sendMessage(count === 1 ? ENCHANT_ONE : ENCHANT_MANY);
    player.performGraphic(new Graphic(ENCHANT_SPOT));
    player.performAnimation(new Animation(ENCHANT_SEQ));
    player.getPacketSender().sendSound(ENCHANT_SOUND, 1, 0);
  }

  function attach() {
    api.onItemAction("Tarn's diary", { Read: read });
    api.onItemOnItem(useOnAmulet);
  }

  return { attach, ENCHANTS, DIARY_ID, _test: { enchant, useOnAmulet, read } };
};
