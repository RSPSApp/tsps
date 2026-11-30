/**
 * The Forsaken Tower's basement: the generator crank, the steam generator and the power grid
 * (docs/quests/the-forsaken-tower; rsprox local 1002135 ticks 27418-27610, 1002193 ticks 783-980).
 *
 * `lovaquest_electricity` (7797) runs 0 -> 1 (the generator inspected) -> 2 (started) -> 3 (the grid
 * inspected) -> 4 (aligned); the generator (34589: Inspect, Start, nothing) and the grid (34590:
 * Inspect to 2, Align at 3, nothing at 4) show by it.
 *
 * The grid is interface 624 (lovaquest_electricity): 36 tiles (row a-f, column 1-6) whose rotations
 * are varbits 7811-7846, drawn by the interface's own scripts (2737-2742; enum 2177 picks each
 * tile's model). Each click is a tile's Rotate-right (op 1, +1) or Rotate-left (op 2, -1). The first
 * "Yes." to "Align the power grid?" shuffles them (`lovaquest_power_grid_shuffle`, t27466); the grid
 * is aligned when every tile is at its solution rotation, a straight piece (model 36235) at either of
 * its two (both runs end on the same grid, the straights excepted; Quest Helper's PowerPuzzle has
 * the same table).
 */
module.exports = function attachForsakenTowerBasement(api, ft) {
  const { state, common } = ft;
  const { STAGE, VARBIT, GRID_TILES } = state;
  const { LOC, ITEM, SOUND } = common;

  const ELECTRICITY = Object.freeze({ NONE: 0, INSPECTED: 1, RUNNING: 2, GRID_INSPECTED: 3, ALIGNED: 4 });
  const GRID_INTERFACE = 624;
  const GRID_COMPONENT = (GRID_INTERFACE << 16) | 2; // lovaquest_electricity:grid
  const MAINMODAL_OPEN_SCRIPT = 2524;
  /** if_setevents OP1 | OP2: the tiles' two ops are sent to the server. */
  const TILE_OPS = (1 << 1) | (1 << 2);
  /** Each tile's solution rotation; STRAIGHT accepts 0 or 2 (row a first, six to a row). */
  const STRAIGHT = -1;
  const SOLUTION = Object.freeze([
    0, 0, 1, 0, STRAIGHT, 1,
    3, 0, STRAIGHT, 3, 0, 1,
    0, 3, STRAIGHT, 3, 3, 1,
    1, STRAIGHT, 2, 0, 2, 2,
    2, 3, 2, 0, 0, 1,
    3, STRAIGHT, STRAIGHT, 0, 1, 2,
  ]);

  const CRANK_FOUND = "There is an old generator crank in the crate. You take it.";
  const CRANK_MISSING = "It's an old steam generator. There's some fuel already in it but it needs cranking up to start it. However, the crank is missing.";
  const HAS_CRANK = "You have a crank that can start the generator.";
  const STARTED = "You use the crank to start up the generator.";
  const NOT_ALIGNED = "It's an old power grid. It's receiving power, but it is not aligned.";
  const ALIGN_PROMPT = "Align the power grid?";
  const ALIGNED = "You successfully align the power grid.";
  // Ours: no recording or Wiki page has these.
  const NO_POWER = "It's an old power grid. It doesn't seem to be receiving any power.";
  const CRATE_EMPTY = "You search the crate but find nothing.";

  const electricity = (player) => state.get(player, VARBIT.ELECTRICITY);
  const inTower = (player) => state.stage(player) >= STAGE.IN_TOWER;

  /** The crate (33498): the crank, again if it was lost (not carried or banked) before the generator ran (the Wiki, Generator crank). */
  function searchCrate(event) {
    if (event.objectId !== LOC.CRATE_CRANK) return false;
    const { player } = event;
    if (!inTower(player) || electricity(player) >= ELECTRICITY.RUNNING || common.owns(player, ITEM.CRANK)) {
      player.sendMessage(CRATE_EMPTY);
      return true;
    }
    if (!common.room(player)) return true;
    state.set(player, VARBIT.FOUND_CRANK, 1);
    player.getInventory().adds(ITEM.CRANK, 1);
    common.box(player, CRANK_FOUND, { item: ITEM.CRANK });
    return true;
  }

  function startPrompt(player) {
    common.menu(player, HAS_CRANK, [["Start the generator.", () => startGenerator(player)], ["Leave it alone.", null]]);
  }

  /** "Start the generator." (t27443): the crank is used up and the generator runs. */
  function startGenerator(player) {
    if (electricity(player) !== ELECTRICITY.INSPECTED || !common.held(player, ITEM.CRANK)) {
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    player.getInventory().deleteNumber(ITEM.CRANK, 1);
    state.set(player, VARBIT.ELECTRICITY, ELECTRICITY.RUNNING);
    common.box(player, STARTED, { item: ITEM.CRANK });
  }

  /** Inspect (t27432): the generator is inspected; with the crank, the start prompt follows. */
  function inspectGenerator(event) {
    if (event.objectId !== LOC.GENERATOR) return false;
    const { player } = event;
    if (!inTower(player)) return false;
    if (electricity(player) === ELECTRICITY.NONE) state.set(player, VARBIT.ELECTRICITY, ELECTRICITY.INSPECTED);
    const withCrank = common.held(player, ITEM.CRANK);
    common.box(player, CRANK_MISSING, { then: withCrank ? () => startPrompt(player) : undefined });
    return true;
  }

  /** Start (electricity 1): ours asks the same as the inspect does once the crank is there. */
  function startOption(event) {
    if (event.objectId !== LOC.GENERATOR) return false;
    const { player } = event;
    if (common.held(player, ITEM.CRANK)) startPrompt(player);
    else common.box(player, CRANK_MISSING);
    return true;
  }

  /** The grid inspected with the generator running (t27457), then "Align the power grid?". */
  function inspectGrid(event) {
    if (event.objectId !== LOC.POWER_GRID) return false;
    const { player } = event;
    if (!inTower(player)) return false;
    if (electricity(player) < ELECTRICITY.RUNNING) {
      common.box(player, NO_POWER);
      return true;
    }
    state.set(player, VARBIT.ELECTRICITY, ELECTRICITY.GRID_INSPECTED);
    common.box(player, NOT_ALIGNED, { then: () => common.confirm(player, ALIGN_PROMPT, () => openGrid(player)) });
    return true;
  }

  function alignOption(event) {
    if (event.objectId !== LOC.POWER_GRID) return false;
    const { player } = event;
    common.confirm(player, ALIGN_PROMPT, () => openGrid(player));
    return true;
  }

  const tile = (player, index) => state.get(player, state.gridVarbit(index));
  const tileRight = (index, rotation) => SOLUTION[index] === STRAIGHT ? rotation % 2 === 0 : rotation === SOLUTION[index];
  function aligned(player) {
    for (let index = 0; index < GRID_TILES; index++) if (!tileRight(index, tile(player, index))) return false;
    return true;
  }

  /** The first opening deals each tile a random rotation (t27466); the grid keeps it after that. */
  function shuffle(player) {
    do {
      for (let index = 0; index < GRID_TILES; index++) state.set(player, state.gridVarbit(index), Math.floor(Math.random() * 4));
    } while (aligned(player));
    state.set(player, VARBIT.GRID_SHUFFLE, 1);
  }

  function openGrid(player) {
    if (electricity(player) !== ELECTRICITY.GRID_INSPECTED) {
      player.getPacketSender().sendInterfaceRemoval();
      return;
    }
    if (state.get(player, VARBIT.GRID_SHUFFLE) === 0) shuffle(player);
    // Live's open (t27466): toplevel_mainmodal_open, the interface, then its tiles' events (OP1 and OP2,
    // Rotate-right and Rotate-left); without them the client never sends a tile's click.
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    sender.sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1]);
    sender.sendInterface(GRID_INTERFACE);
    sender.sendInterfaceFlagsRange(GRID_COMPONENT, 0, GRID_TILES - 1, TILE_OPS);
  }

  /** A tile's Rotate-right (op 1) or Rotate-left (op 2); the last right tile aligns it (t27610). */
  function rotate(event) {
    const { player } = event;
    const index = event.slot ?? event.action;
    const op = event.opId ?? 1;
    if (player.getInterfaceId?.() !== GRID_INTERFACE || electricity(player) !== ELECTRICITY.GRID_INSPECTED) return true;
    if (!Number.isInteger(index) || index < 0 || index >= GRID_TILES) return true;
    const turn = op === 2 ? 3 : 1;
    state.set(player, state.gridVarbit(index), (tile(player, index) + turn) % 4);
    if (!aligned(player)) return true;
    state.set(player, VARBIT.ELECTRICITY, ELECTRICITY.ALIGNED);
    ft.puzzleSolved(player);
    const sender = player.getPacketSender();
    sender.sendInterfaceRemoval();
    common.sound(player, SOUND.FOUND_GEM);
    common.box(player, ALIGNED);
    return true;
  }

  api.onObjectInteraction("Crate", { Search: searchCrate });
  api.onObjectInteraction("Steam Generator", { Inspect: inspectGenerator, Start: startOption });
  api.onObjectInteraction("Power Grid", { Inspect: inspectGrid, Align: alignOption });
  api.onInterfaceActionButton(GRID_COMPONENT, rotate);
};
