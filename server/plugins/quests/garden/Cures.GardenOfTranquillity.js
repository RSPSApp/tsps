/**
 * Bernald's vines and Alain's stronger plant cure, as the revision 243 recording GardenOfTraquility has them:
 *
 * - A cure on the diseased vines (ticks 3368-3374, 3618-3625): on arrival the treat message, farming_plant_cure and
 *   farming_plantcure; 6 ticks later the result line, the empty vial in the cure's slot and varbit 988 (2 after the
 *   plain cure, 4 after the strong one, when the vines blossom).
 * - The strong cure (ticks 3489-3497), each on the click's tick, the result in the slot the ingredient held:
 *   a hammer on the essence ("You break up the rune essence into shards.", smash_gem); the pestle on the shards
 *   ("You grind the rune shards into dust.", spam, human_herbing_grind, grind); the dust in the plant cure ("You mix
 *   the rune dust into the plant cure.", human_herbing_vial, gt_grind_rune; the cure's slot empties).
 * - The pestle on whole essence refuses with the Wiki's line; pure essence follows the Wiki's "[rune/pure]".
 */
const CURE_SEQ = 2288; // farming_plant_cure
const CURE_SOUND = 2438; // farming_plantcure
const CURE_RESULT_DELAY = 6;
const SMASH_SOUND = 2589; // smash_gem
const GRIND_SEQ = 364; // human_herbing_grind
const GRIND_SOUND = 2608; // grind
const MIX_SEQ = 363; // human_herbing_vial
const MIX_SOUND = 1127; // gt_grind_rune
const VARBIT_TRIED = 2;
const VARBIT_CURED = 4;

module.exports = function createCures(api, g) {
  const { Animation, ChatType, CountdownTask, Item, TaskManager } = api.core;
  const I = g.items;
  const busy = new WeakMap();

  const animate = (player, id) => player.performAnimation(new Animation(id));
  const sound = (player, id) => player.getPacketSender().sendSound(id, 1, 0);
  /** The item in `slot` becomes `id`, as live swaps it in place. */
  const swap = (player, slot, id) => {
    const inventory = player.getInventory();
    inventory.setItem(slot, new Item(id, 1));
    inventory.refreshItems();
  };

  /** A cure (plain or strong) on the vines from `slot`. */
  function treat(player, slot, strong) {
    if (busy.get(player)) return;
    busy.set(player, true);
    player.sendMessage(`You treat the diseased grapevines with ${strong ? "strong plant cure" : "plant cure"} ...`);
    animate(player, CURE_SEQ);
    sound(player, CURE_SOUND);
    const cure = strong ? I.STRONG_PLANT_CURE : I.PLANT_CURE;
    TaskManager.submit(new CountdownTask(player, CURE_RESULT_DELAY, () => {
      busy.delete(player);
      if (player.isRegistered?.() === false) return;
      const inventory = player.getInventory();
      const at = inventory.getItems()[slot]?.getId?.() === cure ? slot : inventory.getItems().findIndex((item) => item?.getId?.() === cure);
      if (at < 0) return;
      swap(player, at, I.VIAL);
      player.sendMessage(strong ? "... and they blossom with new found life!" : "... but it doesn't seem to make any difference.");
      g.vset(player, g.VARBIT_BERNALD, strong ? VARBIT_CURED : VARBIT_TRIED);
      if (strong) g.refreshVines(player);
    }));
  }

  /** Item on item: true when it was one of the cure's steps. */
  function combine(event) {
    const { player, usedItemId, usedWithItemId, usedItemSlot, usedWithItemSlot } = event;
    const slotOf = (id) => (usedItemId === id ? usedItemSlot : usedWithItemId === id ? usedWithItemSlot : -1);
    const pair = (a, b) => slotOf(a) >= 0 && slotOf(b) >= 0 && usedItemId !== usedWithItemId;
    const essence = [I.RUNE_ESSENCE, I.PURE_ESSENCE].find((id) => slotOf(id) >= 0);
    const kind = essence === I.PURE_ESSENCE ? "pure" : "rune";
    if (essence && pair(I.HAMMER, essence)) {
      swap(player, slotOf(essence), I.RUNE_SHARDS);
      player.sendMessage(`You break up the ${kind} essence into shards.`);
      sound(player, SMASH_SOUND);
      return true;
    }
    if (essence && pair(I.PESTLE_AND_MORTAR, essence)) {
      player.sendMessage(`The ${kind} essence is too big to grind. You might want to break it up into shards first.`);
      return true;
    }
    if (pair(I.PESTLE_AND_MORTAR, I.RUNE_SHARDS)) {
      swap(player, slotOf(I.RUNE_SHARDS), I.RUNE_DUST);
      player.getPacketSender().sendTypedMessage(ChatType.SPAM, "You grind the rune shards into dust.");
      animate(player, GRIND_SEQ);
      sound(player, GRIND_SOUND);
      return true;
    }
    if (pair(I.RUNE_DUST, I.PLANT_CURE)) {
      swap(player, slotOf(I.RUNE_DUST), I.STRONG_PLANT_CURE);
      player.getInventory().deletedItem(new Item(I.PLANT_CURE, 1), slotOf(I.PLANT_CURE), true);
      player.sendMessage("You mix the rune dust into the plant cure.");
      animate(player, MIX_SEQ);
      sound(player, MIX_SOUND);
      return true;
    }
    return false;
  }

  return { treat, combine, stop: (player) => busy.delete(player) };
};
