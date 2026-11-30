/**
 * The Forsaken Tower's top floor: the three energy pylons, a four-disk Tower of Hanoi
 * (docs/quests/the-forsaken-tower; rsprox local 1002135 ticks 28110-29393, 1002193 ticks 1441-2624).
 *
 * `lovaquest_pylon_1..3` (7847-7849) hold one bit per disk on that pylon (bit 0 the level 1 disk,
 * the smallest, which sits on top); each pylon's multiloc shows its stack by it, and 16 is the
 * solved pylon. The start puts all four on the west pylon (15, with `lovaquest_pylon_setup`).
 * Rebalance takes the top disk into the inventory as an item, or puts the carried one on top
 * (sounds pick2 / put_down, the disk beside each box); the first take marks the altar 1. With all
 * four on the middle pylon the three pylons go to 16, the altar to 2 and the stage up (t29393).
 * Reset puts the disks back on the west pylon (the Wiki, Energy Pylon).
 */
module.exports = function attachForsakenTowerPylons(api, ft) {
  const { state, common } = ft;
  const { STAGE, VARBIT } = state;
  const { LOC, ITEM, SOUND } = common;

  const PYLON_VARBITS = [VARBIT.PYLON_1, VARBIT.PYLON_2, VARBIT.PYLON_3];
  const ALL_DISKS = 0b1111;
  const SOLVED = 16;
  const ALTAR = Object.freeze({ NONE: 0, STARTED: 1, CHARGED: 2 });
  const MIDDLE = 1;
  // Ours: no recording or Wiki page has these.
  const TOO_BIG = "You can't place a larger energy disk on top of a smaller one.";
  const NOTHING_TO_TAKE = "There are no energy disks on this pylon.";
  const RESET = "You reset the energy pylons.";

  const pylons = (player) => PYLON_VARBITS.map((varbit) => state.get(player, varbit));
  const topDisk = (mask) => {
    for (let level = 1; level <= 4; level++) if (mask & (1 << (level - 1))) return level;
    return 0;
  };
  const carried = (player) => {
    for (let level = 1; level <= 4; level++) if (common.held(player, ITEM.DISKS[level])) return level;
    return 0;
  };

  /** The disks on the west pylon, none carried. */
  function setUp(player) {
    for (let level = 1; level <= 4; level++) player.getInventory().deleteNumber(ITEM.DISKS[level], 28);
    state.set(player, VARBIT.PYLON_1, ALL_DISKS);
    state.set(player, VARBIT.PYLON_2, 0);
    state.set(player, VARBIT.PYLON_3, 0);
    state.set(player, VARBIT.PYLON_SETUP, 1);
  }

  const solved = (player) => state.get(player, VARBIT.ALTAR) >= ALTAR.CHARGED;

  function rebalance(event) {
    const index = LOC.PYLONS.indexOf(event.objectId);
    if (index === -1) return false;
    const { player } = event;
    if (state.stage(player) < STAGE.IN_TOWER || solved(player)) return false;
    if (state.get(player, VARBIT.PYLON_SETUP) === 0) setUp(player);
    const masks = pylons(player);
    const disk = carried(player);
    if (disk === 0) {
      const top = topDisk(masks[index]);
      if (top === 0) {
        player.sendMessage(NOTHING_TO_TAKE);
        return true;
      }
      if (!common.room(player)) return true;
      if (state.get(player, VARBIT.ALTAR) === ALTAR.NONE) state.set(player, VARBIT.ALTAR, ALTAR.STARTED);
      state.set(player, PYLON_VARBITS[index], masks[index] & ~(1 << (top - 1)));
      player.getInventory().adds(ITEM.DISKS[top], 1);
      common.sound(player, SOUND.PICK2);
      common.box(player, `You take the level ${top} energy disk from the pylon.`, { item: ITEM.DISKS[top] });
      return true;
    }
    const top = topDisk(masks[index]);
    if (top !== 0 && top < disk) {
      player.sendMessage(TOO_BIG);
      return true;
    }
    const placed = masks[index] | (1 << (disk - 1));
    player.getInventory().deleteNumber(ITEM.DISKS[disk], 1);
    if (index === MIDDLE && placed === ALL_DISKS) {
      state.set(player, PYLON_VARBITS[index], placed);
      state.set(player, VARBIT.ALTAR, ALTAR.CHARGED);
      ft.puzzleSolved(player);
      for (const varbit of PYLON_VARBITS) state.set(player, varbit, SOLVED);
      common.sound(player, SOUND.FOUND_GEM);
      common.box(player, `You add the level ${disk} energy disk to the pylon, successfully rebalancing the runic altar.`, { item: ITEM.DISKS[disk] });
      return true;
    }
    state.set(player, PYLON_VARBITS[index], placed);
    common.sound(player, SOUND.PUT_DOWN);
    common.box(player, `You add the level ${disk} energy disk to the pylon.`, { item: ITEM.DISKS[disk] });
    return true;
  }

  function reset(event) {
    if (!LOC.PYLONS.includes(event.objectId)) return false;
    const { player } = event;
    if (state.stage(player) < STAGE.IN_TOWER || solved(player)) return false;
    setUp(player);
    player.sendMessage(RESET);
    return true;
  }

  api.onObjectInteraction("Energy Pylon", { Rebalance: rebalance, Reset: reset });

  return { setUp };
};
