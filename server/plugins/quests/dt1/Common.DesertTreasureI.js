/**
 * Helpers the Desert Treasure I units share: delayed actions, the screen fade, zones and
 * "when the player is free" (live runs some of the quest's timers as queued scripts, which wait
 * for an open chatbox or bank to close: rsprox capture of a full run, rev 243, ticks 3087-3088 and
 * 3298-3300, where torches burnt out on the tick a bank and a chat closed).
 */
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;
const FADE_OVERLAY = 174;
const FADE_SCRIPT = 948;
const FADE_CYCLES = 50;

module.exports = function createDesertTreasureICommon(api) {
  const { BonusManager, Item, Task, TaskManager, WeaponInterfaceManager } = api.core;

  /** Runs `action` after `ticks` game ticks; returns the task (stop() cancels it). */
  function later(key, ticks, action) {
    const task = new (class extends Task {
      constructor() { super(Math.max(1, ticks), key, false); }
      execute() {
        this.stop();
        action();
      }
    })();
    TaskManager.submit(task);
    return task;
  }

  /** Runs `action` on the first tick the player has no chatbox or modal interface open. */
  function whenFree(player, action) {
    const task = new (class extends Task {
      constructor() { super(1, player, true); }
      execute() {
        if (player.isRegistered?.() === false) {
          this.stop();
          return;
        }
        if (player.hasBlockingInterface?.() === true) return;
        this.stop();
        action();
      }
    })();
    TaskManager.submit(task);
    return task;
  }

  /**
   * The capture's fade (overlay 174 with script 948): to black, or back from it; `instant` is black
   * at once (0,0,0,0,0, as the mirror view's end sends it).
   */
  function fade(player, out, instant = false) {
    const args = instant ? [0, 0, 0, 0, 0] : out ? [0, 255, 0, 0, FADE_CYCLES] : [0, 0, 0, 255, FADE_CYCLES];
    player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1, {
      postScripts: [{ scriptId: FADE_SCRIPT, args }],
    });
  }

  /** The atmosphere slot is shared with the Chill snow overlay: closing the fade drops that too, so the chill is told to send it again. */
  function closeFade(player) {
    player.getPacketSender().closeSubInterface(OVERLAY_ATMOSPHERE_UID);
    api.emitCustomEvent?.("chill:overlay-closed", { player });
  }

  const inZone = (location, zone) => !!location && location.getX() >= zone.minX && location.getX() <= zone.maxX
    && location.getY() >= zone.minY && location.getY() <= zone.maxY && zone.levels.includes(location.getZ());

  /**
   * Takes the item in an equipment slot into the inventory (its metadata kept), then refreshes the
   * worn bonuses: the equipment-stats listener recalculates them only while its panel is open, so a
   * forced removal with it shut would leave the item's bonuses counting. Returns the item, or null.
   */
  function forceUnequip(player, slot) {
    const equipment = player.getEquipment();
    const item = equipment.get(slot);
    if (!item || item.getId() <= 0) return null;
    equipment.set(slot, new Item(-1, 0));
    const inventory = player.getInventory();
    if (typeof inventory.forceAdd === "function") inventory.forceAdd(player, item.clone());
    else inventory.add(item.clone(), false);
    equipment.refreshItems();
    inventory.refreshItems?.();
    BonusManager.update(player);
    WeaponInterfaceManager.assign(player);
    player.getUpdateFlag().flag(api.core.Flag.APPEARANCE);
    return item;
  }

  /** The spell of a magic hit: its cast's while the hit is still being rolled, when getSpell() has none yet. */
  const spellOf = (hit) => hit?.getSpellContext?.()?.spell ?? hit?.getSpell?.() ?? null;

  return { later, whenFree, fade, closeFade, inZone, forceUnequip, spellOf };
};
