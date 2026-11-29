/**
 * The Forsaken Tower's saved state and the variables live sends for it (docs/quests/the-forsaken-tower).
 *
 * Live keeps the whole quest in four varps (cache varbit layout, read at runtime):
 * - varp 2066: `lovaquest` (bits 0-3, the stage), the four machines (`lovaquest_electricity`,
 *   `_furnace`, `_refinery`, `_altar`), `_reward`, `_favour`, `_power_grid_shuffle` and the found/setup
 *   flags (`_foundhammer`, `_foundcrank`, `_foundjugs`, `_pylon_setup`, `_foundnotes`, `_fluid_setup`,
 *   `_hidden_note`). The tower's multilocs show by these: the display case by the stage, the generator
 *   and power grid by electricity, the furnace, its coolant container and the dispenser by furnace,
 *   the refinery and the fluid table by refinery, the runic altar by altar.
 * - varps 2067-2069: the power grid's 36 tiles (`lovaquest_power_grid_a1`..`f6`, two bits each, read
 *   by the grid interface's own scripts) and the three pylons (`lovaquest_pylon_1`..`3`, one bit per
 *   energy disk, 16 once solved).
 *
 * The stage is QuestRuntime's (attribute quest.the_forsaken_tower.stage); everything else is saved
 * as the varps' words (one attribute each) and sent whole on login. Two things live keeps server-side are saved beside
 * them: the coolant in each jug, and the order of the five fluids on the table (the old notes'
 * riddle names it, rsprox local 1002135 tick 27940, 1002193 tick 1214).
 */
module.exports = function createState(api, getQuest) {
  const { CacheDefinitions } = api.core;

  const STAGE = Object.freeze({
    NOT_STARTED: 0,
    /** Lady Lovakengj's "Ah yes, the urgent matter..." (1002135 t26742). */
    STARTED: 1,
    /** Councillor Unkar's "Could you go to him...": go to Undor (t26788). */
    SENT_TO_UNDOR: 2,
    /** Undor's "The Forsaken Tower, as it's now known..." (t27273). */
    FIND_HAMMER: 3,
    /** Through the tower's door (t27386). */
    IN_TOWER: 4,
    /** One more per tower puzzle solved: 5-7, and 8 with the fourth (t27610, 27898, 28020, 29393). */
    ALL_PUZZLES: 8,
    /** The hammer taken from the display case (t29449). */
    HAS_HAMMER: 9,
    /** The hammer given to Undor (t29503). */
    HAMMER_GIVEN: 10,
    COMPLETE: 11,
  });

  const VARP = Object.freeze({ MAIN: 2066, GRID_A: 2067, GRID_B: 2068, GRID_PYLONS: 2069 });
  const SAVED_VARPS = [VARP.MAIN, VARP.GRID_A, VARP.GRID_B, VARP.GRID_PYLONS];

  const VARBIT = Object.freeze({
    STAGE: 7796, // lovaquest
    ELECTRICITY: 7797,
    FURNACE: 7798,
    REFINERY: 7799,
    ALTAR: 7800,
    REWARD: 7801,
    FAVOUR: 7802,
    GRID_SHUFFLE: 7803,
    FOUND_HAMMER: 7804,
    FOUND_CRANK: 7805,
    FOUND_JUGS: 7806,
    PYLON_SETUP: 7807,
    FOUND_NOTES: 7808,
    FLUID_SETUP: 7809,
    HIDDEN_NOTE: 7810,
    GRID_FIRST: 7811, // lovaquest_power_grid_a1; a1..a6, b1..b6, ... f6 follow
    PYLON_1: 7847,
    PYLON_2: 7848,
    PYLON_3: 7849,
  });
  const GRID_TILES = 36;

  const ATTRIBUTE = Object.freeze({
    JUGS: "forsaken-tower:jugs",
    FLUIDS: "forsaken-tower:fluids",
    IGNISIA: "forsaken-tower:talked-to-ignisia",
  });
  /** One saved word per varp: "forsaken-tower:varp-2066" .. "-2069" (varp 2066 without the stage bits). */
  const varpAttribute = (varp) => `forsaken-tower:varp-${varp}`;
  for (const varp of SAVED_VARPS) api.persistAttribute(varpAttribute(varp), 0);
  api.persistAttribute(ATTRIBUTE.JUGS, 0);
  api.persistAttribute(ATTRIBUTE.FLUIDS, 0);
  api.persistAttribute(ATTRIBUTE.IGNISIA, 0);

  // The previous implementation's attributes, folded in once on login (migrate).
  const LEGACY = Object.freeze({
    ELECTRICITY: "quest.the_forsaken_tower.electricity",
    FURNACE: "quest.the_forsaken_tower.furnace",
    REFINERY: "quest.the_forsaken_tower.refinery",
    ALTAR: "quest.the_forsaken_tower.altar",
    FLAGS: "quest.the_forsaken_tower.flags",
    PYLONS: "quest.the_forsaken_tower.pylons",
    HELD_DISK: "quest.the_forsaken_tower.held-disk",
    JUG_5: "quest.the_forsaken_tower.jug-5",
    JUG_8: "quest.the_forsaken_tower.jug-8",
    FLUID: "quest.the_forsaken_tower.fluid",
    FLUID_TAKEN: "quest.the_forsaken_tower.fluid-taken",
  });
  for (const key of Object.values(LEGACY)) api.persistAttribute(key, 0);

  const layouts = new Map();
  /** A varbit's varp and bits, from the cache. */
  function layout(varbit) {
    let entry = layouts.get(varbit);
    if (!entry) {
      const definition = CacheDefinitions.getVarbit(varbit);
      entry = { varp: definition.baseVar, low: definition.startBit, high: definition.endBit };
      layouts.set(varbit, entry);
    }
    return entry;
  }

  function words(player) {
    const out = {};
    for (const varp of SAVED_VARPS) out[varp] = Number(player.getAttribute(varpAttribute(varp))) | 0;
    return out;
  }

  function stage(player) {
    return getQuest().getStage(player);
  }

  function get(player, varbit) {
    if (varbit === VARBIT.STAGE) return stage(player);
    const { varp, low, high } = layout(varbit);
    const width = high - low + 1;
    return ((words(player)[varp] >>> low) & ((2 ** width) - 1)) >>> 0;
  }

  /** Saves the varbit and sends it, as live does for each change. */
  function set(player, varbit, value) {
    if (varbit === VARBIT.STAGE) throw new Error("the stage is QuestRuntime's: use quest.setStage");
    const { varp, low, high } = layout(varbit);
    const width = high - low + 1;
    const mask = (((2 ** width) - 1) * 2 ** low) >>> 0;
    const word = Number(player.getAttribute(varpAttribute(varp))) | 0;
    player.setAttribute(varpAttribute(varp), ((word & ~mask) | ((value * 2 ** low) & mask)) | 0);
    player.getPacketSender().sendVarbit(varbit, value);
  }

  /** The power grid tile at index 0-35 (row a-f, column 1-6: index = row * 6 + column). */
  const gridVarbit = (index) => VARBIT.GRID_FIRST + index;

  /** Varp 2066 with the stage in bits 0-3, as the client holds it. */
  function mainWord(player) {
    const { low, high } = layout(VARBIT.STAGE);
    const mask = (((2 ** (high - low + 1)) - 1) * 2 ** low) >>> 0;
    return ((words(player)[VARP.MAIN] & ~mask) | ((stage(player) * 2 ** low) & mask)) | 0;
  }

  function publish(player) {
    const sender = player.getPacketSender();
    const all = words(player);
    sender.sendConfig(VARP.MAIN, mainWord(player));
    for (const varp of [VARP.GRID_A, VARP.GRID_B, VARP.GRID_PYLONS]) sender.sendConfig(varp, all[varp]);
  }

  /** Jug contents in gallons: the 5-gallon jug in bits 0-3, the 8-gallon jug in bits 4-7. */
  function jugs(player) {
    const packed = Number(player.getAttribute(ATTRIBUTE.JUGS)) | 0;
    return { small: packed & 0xf, large: (packed >> 4) & 0xf };
  }

  function setJugs(player, small, large) {
    player.setAttribute(ATTRIBUTE.JUGS, (small & 0xf) | ((large & 0xf) << 4));
  }

  const FLUID_COUNT = 5;
  /**
   * The table's five fluids, left to right: a permutation of the five names, saved as base-5 digits
   * (position 1 in the lowest). 0 means not yet drawn; drawn at the start, with `_fluid_setup`.
   */
  function fluidOrder(player) {
    const packed = Number(player.getAttribute(ATTRIBUTE.FLUIDS)) | 0;
    if (packed <= 0) return null;
    const order = [];
    let rest = packed - 1;
    for (let i = 0; i < FLUID_COUNT; i++) {
      order.push(rest % FLUID_COUNT);
      rest = Math.floor(rest / FLUID_COUNT);
    }
    return new Set(order).size === FLUID_COUNT ? order : null;
  }

  function setFluidOrder(player, order) {
    let packed = 0;
    for (let i = FLUID_COUNT - 1; i >= 0; i--) packed = packed * FLUID_COUNT + order[i];
    player.setAttribute(ATTRIBUTE.FLUIDS, packed + 1);
  }

  const talkedToIgnisia = (player) => (Number(player.getAttribute(ATTRIBUTE.IGNISIA)) | 0) === 1;
  const setTalkedToIgnisia = (player) => player.setAttribute(ATTRIBUTE.IGNISIA, 1);

  /** Clears the jugs, fluids and puzzle words; the stage and reward flags stay. */
  function clearPuzzles(player) {
    setJugs(player, 0, 0);
    player.setAttribute(ATTRIBUTE.FLUIDS, 0);
  }

  /**
   * The earlier plugin's stages 1-3 and 8-11 are live's; it had no 4-7 and kept the machines in
   * attributes of their own. Fold them into the varps once: the tower stage counts the machines it
   * finished. Its pylons had no disk items and its fluid was a random id, so both start over.
   */
  function migrate(player) {
    const read = (key) => Number(player.getAttribute(key)) | 0;
    const legacy = Object.values(LEGACY).some((key) => read(key) !== 0);
    if (!legacy) return;
    const quest = getQuest();
    const current = stage(player);
    if (current > STAGE.NOT_STARTED && current < STAGE.COMPLETE) {
      const electricity = read(LEGACY.ELECTRICITY);
      const furnace = read(LEGACY.FURNACE);
      const refinery = read(LEGACY.REFINERY);
      const altar = read(LEGACY.ALTAR);
      if (electricity) set(player, VARBIT.ELECTRICITY, Math.min(electricity, 4));
      if (furnace) set(player, VARBIT.FURNACE, Math.min(furnace, 4));
      if (refinery) set(player, VARBIT.REFINERY, Math.min(refinery, 4));
      if (altar >= 2) set(player, VARBIT.ALTAR, 2);
      const flags = read(LEGACY.FLAGS);
      if (flags & 1) set(player, VARBIT.FOUND_CRANK, 1);
      if (flags & 2) set(player, VARBIT.FOUND_JUGS, 1);
      if (flags & 4) set(player, VARBIT.FOUND_NOTES, 1);
      if (flags & 8) set(player, VARBIT.FOUND_HAMMER, 1);
      if (flags & 16) set(player, VARBIT.HIDDEN_NOTE, 1);
      if (current === STAGE.FIND_HAMMER) {
        const solved = [electricity >= 4, furnace >= 4, refinery >= 4, altar >= 2].filter(Boolean).length;
        if (solved > 0) quest.setStage(player, STAGE.IN_TOWER + solved);
      }
      setJugs(player, read(LEGACY.JUG_5), read(LEGACY.JUG_8));
    }
    for (const key of Object.values(LEGACY)) player.setAttribute(key, 0);
  }

  return {
    STAGE, VARP, VARBIT, GRID_TILES, ATTRIBUTE, FLUID_COUNT,
    stage, get, set, gridVarbit, mainWord, publish,
    jugs, setJugs, fluidOrder, setFluidOrder, talkedToIgnisia, setTalkedToIgnisia, clearPuzzles, migrate,
  };
};
