/**
 * Yewnock's machine and disc exchanger (rsprox 243/970523 ticks 4269-4517, 226/01694 ticks 3252-3330).
 *
 * - The machine (848) shows three discs. One disc worth the first two together goes in the first place, two
 *   discs worth the third together in the others. The client keeps all six in varps 3994-3999, -1 for none; the
 *   three shown are drawn when the machine is first opened and stay the player's.
 * - The exchanger (849) takes up to three discs and offers others of the same worth, as Oaknock's does.
 * - Both open the player's discs beside them (852): pick one, then the place for it. A disc put in leaves the side
 *   panel but not the inventory; it is taken when the machine starts or the exchange is accepted.
 * - A place clicked with no disc picked says "You need to select a disc first." with pillory_wrong, on either
 *   (226/01694 ticks 3261, 3292 and 3297).
 *
 * Ours: which discs may be drawn (two recordings only, 16+5 with 16 and 4+12 with 24), what the machine says to a
 * wrong set, that a closed panel gives its discs back, and that a place already filled says the same with no disc picked.
 */
module.exports = function createYewnocksMachine(api, { discs, mayOperate, onSolved }) {
  const { Inventory, Item, Misc } = api.core;
  const TARGETS_ATTRIBUTE = "the-path-of-glouphrie:machine-discs";
  const VARP_PLACED = [3994, 3995, 3996]; // pog_coin_display1_obj, _display2_1_obj, _display2_2_obj
  const VARP_TARGETS = [3997, 3998, 3999]; // pog_coin_target1_1_obj, _target1_2_obj, _target2_obj
  const VARP_SELECTED = 856; // eyeglo_coin_selected
  const MACHINE = 848, EXCHANGER = 849, SIDE = 852;
  const MACHINE_PLACED_MODELS = [13, 14, 15], MACHINE_TARGET_MODELS = [16, 17, 18];
  const MACHINE_PLACES = [19, 20, 21], MACHINE_RESET = 25, MACHINE_START = 26, MACHINE_CLOSE = 27;
  const EXCHANGER_INPUT_MODELS = [8, 13, 18], EXCHANGER_INPUTS = [9, 14, 19], EXCHANGER_OFFER_MODELS = [21, 24, 27, 30];
  const EXCHANGER_RESET = 34, EXCHANGER_ACCEPT = 37, EXCHANGER_EXCHANGE = 40, EXCHANGER_CLOSE = 41;
  const INPUT_INVENTORY = 438, OFFER_INVENTORY = 439, SIDE_INVENTORY = 440;
  const SIDE_SCRIPT = 1890; // pog_setup_interface_inv
  const SIDE_MODAL_UID = (161 << 16) | 74;
  const SIDE_FLAGS = (1 << 1) | (1 << 10); // Select, Examine
  const MODEL_ZOOM = 200;
  const SOUND_DISC = 10, SOUND_TAKE = 2114, SOUND_LEVER = 2400, SOUND_NO_DISC = 2277; // pillory_wrong
  const NO_DISC_MESSAGE = "You need to select a disc first.";

  const uid = (group, child) => (group << 16) | child;
  const open = new WeakMap();
  const pick = (list) => list[Misc.getRandom(list.length - 1)];

  function targetsOf(player) {
    const saved = player.getAttribute(TARGETS_ATTRIBUTE);
    if (Array.isArray(saved) && saved.length === 3 && saved.every((id) => discs.value(id) > 0)) return saved;
    return null;
  }

  function drawTargets(player) {
    const all = [...discs.VALUE_BY_ITEM.keys()];
    const makes = (points) => discs.BY_VALUE.has(points);
    const pairs = all.flatMap((a) => all.filter((b) => a !== b && makes(discs.value(a) + discs.value(b))).map((b) => [a, b]));
    const sums = all.filter((id) => [...discs.BY_VALUE.keys()].some((points) => makes(discs.value(id) - points)));
    const targets = [...pick(pairs), pick(sums)];
    player.setAttribute(TARGETS_ATTRIBUTE, targets);
    return targets;
  }

  function sendVarps(player) {
    const sender = player.getPacketSender();
    const placed = open.get(player)?.placed ?? [];
    const targets = targetsOf(player) ?? [];
    VARP_PLACED.forEach((varp, index) => sender.sendConfig(varp, placed[index]?.id ?? -1));
    VARP_TARGETS.forEach((varp, index) => sender.sendConfig(varp, targets[index] ?? -1));
  }

  const used = (state, slot) => state.placed.filter((entry) => entry?.slot === slot).length;
  const itemAt = (player, slot) => player.getInventory().getItems()[slot];
  /** Whether this is still a disc the player carries there, with one to spare beside those already put in. */
  const spare = (player, state, entry) => {
    const item = entry && itemAt(player, entry.slot);
    return !!item && item.getId() === entry.id && discs.value(entry.id) > 0 && item.getAmount() > used(state, entry.slot);
  };
  const allHeld = (player, state) => state.placed.every((entry) => !entry
    || (itemAt(player, entry.slot)?.getId() === entry.id && itemAt(player, entry.slot).getAmount() >= used(state, entry.slot)));
  const worth = (entries) => entries.reduce((sum, entry) => sum + (entry ? discs.value(entry.id) : 0), 0);

  function render(player, state) {
    const sender = player.getPacketSender();
    const carried = player.getInventory().getItems().map((item, slot) => {
      const amount = item && item.getId() >= 0 && discs.value(item.getId()) > 0 ? item.getAmount() - used(state, slot) : 0;
      return amount > 0 ? { id: item.getId(), amount } : null;
    });
    const model = (child, id) => id === undefined || id === null
      ? sender.clearItemOnInterface(uid(state.group, child)) : sender.sendItemOnInterfaces(uid(state.group, child), id, MODEL_ZOOM);
    const stock = (ids) => ids.map((id) => (id === undefined || id === null ? null : { id, amount: 1 }));
    sender.sendInventory(SIDE_INVENTORY, 28, carried, SIDE);
    sender.sendConfig(VARP_SELECTED, state.selected?.id ?? -1);
    if (state.group === MACHINE) {
      const targets = targetsOf(player) ?? [];
      sendVarps(player);
      MACHINE_TARGET_MODELS.forEach((child, index) => model(child, targets[index]));
      MACHINE_PLACED_MODELS.forEach((child, index) => model(child, state.placed[index]?.id));
      return;
    }
    sender.sendInventory(INPUT_INVENTORY, 3, stock(state.placed.map((entry) => entry?.id)), EXCHANGER);
    sender.sendInventory(OFFER_INVENTORY, 4, stock(state.offer), EXCHANGER);
    EXCHANGER_INPUT_MODELS.forEach((child, index) => model(child, state.placed[index]?.id));
    EXCHANGER_OFFER_MODELS.forEach((child, index) => model(child, state.offer[index]));
  }

  function openPanel(player, group) {
    const state = { group, selected: null, placed: [null, null, null], offer: [] };
    const sender = player.getPacketSender();
    sender.sendInterface(group);
    sender.setBusyModal(true); // each close ends it, except the lever's (rsprox.com 2325d95e t4269 to t4517)
    sender.sendSubInterface(SIDE_MODAL_UID, SIDE, 3);
    open.set(player, state);
    render(player, state);
    sender.sendClientScript(SIDE_SCRIPT, uid(SIDE, 0), SIDE_INVENTORY);
    sender.sendInterfaceFlagsRange(uid(SIDE, 0), 0, 27, SIDE_FLAGS);
  }

  function openMachine(player) {
    if (!mayOperate(player)) return;
    if (!targetsOf(player)) drawTargets(player);
    openPanel(player, MACHINE);
  }

  const openExchanger = (player) => openPanel(player, EXCHANGER);

  function put(player, state, place) {
    if (!state.selected) {
      player.sendMessage(NO_DISC_MESSAGE);
      player.getPacketSender().sendSound(SOUND_NO_DISC, 1, 0);
      return false;
    }
    if (state.placed[place] || !spare(player, state, state.selected)) return false;
    if (state.group === EXCHANGER && worth([...state.placed, state.selected]) > discs.MAX_EXCHANGE) return false;
    state.placed[place] = state.selected;
    state.selected = null;
    state.offer = [];
    player.getPacketSender().sendSound(SOUND_DISC, 1, 0);
    return true;
  }

  function empty(state) {
    Object.assign(state, { selected: null, placed: [null, null, null], offer: [] });
  }

  /** The inventory without the discs put in and with `gained`, or null when it does not fit. */
  function settled(player, state, gained) {
    const next = new Inventory(player).setItems(player.getInventory().getCopiedItems());
    for (const entry of state.placed) {
      if (!entry) continue;
      const item = next.getItems()[entry.slot];
      if (item.getAmount() === 1) next.setItem(entry.slot, new Item(-1, 0));
      else item.setAmount(item.getAmount() - 1);
    }
    for (const id of gained) {
      const item = new Item(id, 1);
      if (next.getAddableAmount(item) !== 1) return null;
      next.add(item, false);
    }
    return next.getItems();
  }

  function start(player, state) {
    const [one, ...two] = state.placed;
    const targets = targetsOf(player);
    if (!targets || !state.placed.every(Boolean) || !allHeld(player, state)
      || worth([one]) !== discs.value(targets[0]) + discs.value(targets[1]) || worth(two) !== discs.value(targets[2])) {
      player.sendMessage("Nothing happens.");
      return;
    }
    const inventory = player.getInventory();
    inventory.setItems(settled(player, state, []));
    inventory.refreshItems();
    player.getPacketSender().sendSound(SOUND_LEVER, 1, 0);
    state.solved = true;
    const sender = player.getPacketSender();
    sender.holdBusyModal(() => sender.sendInterfaceRemoval());
    onSolved(player);
  }

  function accept(player, state) {
    if (!state.offer.length || !allHeld(player, state)) return;
    const next = settled(player, state, state.offer);
    if (!next) {
      player.sendMessage("You need more inventory space for the exchange.");
      return;
    }
    const inventory = player.getInventory();
    inventory.setItems(next);
    inventory.refreshItems();
    empty(state);
    player.sendMessage("You collect some discs from the exchanger.");
    player.getPacketSender().sendSound(SOUND_TAKE, 1, 0);
  }

  function handleButton(event) {
    const { player, buttonId, slot, itemId } = event;
    const state = open.get(player);
    if (!state || player.getInterfaceId() !== state.group || event.action !== 1) return;
    const group = buttonId >>> 16, child = buttonId & 0xffff;
    if (group !== SIDE && group !== state.group) return;
    event.handled = true;
    if (group === SIDE) {
      const selected = { slot, id: itemId };
      if (!spare(player, state, selected)) return;
      state.selected = selected;
    } else if (group === MACHINE) {
      if (child === MACHINE_CLOSE) return void player.getPacketSender().sendInterfaceRemoval();
      if (child === MACHINE_START) return void start(player, state);
      if (child === MACHINE_RESET) empty(state);
      else if (!put(player, state, MACHINE_PLACES.indexOf(child))) return;
    } else {
      if (child === EXCHANGER_CLOSE) return void player.getPacketSender().sendInterfaceRemoval();
      if (child === EXCHANGER_RESET) empty(state);
      else if (child === EXCHANGER_ACCEPT) accept(player, state);
      else if (child === EXCHANGER_EXCHANGE) {
        if (!state.placed.some(Boolean)) return;
        state.offer = discs.exchangeOffer(worth(state.placed));
        player.getPacketSender().sendSound(SOUND_DISC, 1, 0);
      } else if (!put(player, state, EXCHANGER_INPUTS.indexOf(child))) return;
    }
    render(player, state);
  }

  function handleClosed({ player, interfaceId }) {
    const state = open.get(player);
    if (!state || (interfaceId !== state.group && interfaceId !== SIDE)) return;
    open.delete(player);
    player.getPacketSender().sendConfig(VARP_SELECTED, -1);
    if (state.group === MACHINE && !state.solved) sendVarps(player); // the discs of a solved one go with the scene
  }

  function handleLogout({ player }) {
    open.delete(player);
  }

  function register() {
    api.persistAttribute(TARGETS_ATTRIBUTE, null);
    api.onInterfaceActionButton([
      ...[...MACHINE_PLACES, MACHINE_RESET, MACHINE_START, MACHINE_CLOSE].map((child) => uid(MACHINE, child)),
      ...[...EXCHANGER_INPUTS, EXCHANGER_RESET, EXCHANGER_ACCEPT, EXCHANGER_EXCHANGE, EXCHANGER_CLOSE].map((child) => uid(EXCHANGER, child)),
      uid(SIDE, 0),
    ], handleButton);
    api.onCustomEvent("interface:closed", handleClosed);
    api.onPlayerLogout(handleLogout);
  }

  return { register, openMachine, openExchanger, sendVarps };
};