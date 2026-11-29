/**
 * The Forsaken Tower's first floor: the old notes, the five fluids and the refinery
 * (docs/quests/the-forsaken-tower; rsprox local 1002135 ticks 27930-28020, 1002193 ticks 1214-1273).
 *
 * `lovaquest_refinery` (7799): 0 -> 1 (inspected) -> 2 (an activation failed: "must be cleansed")
 * -> 3 (cleansed) -> 4 (active). The refinery (34595) shows Inspect, Activate, Cleanse, Activate,
 * nothing; the fluid table (34596) has Take-from until it is cleansed.
 *
 * The notes are a riddle over the table's five fluids, which live deals out per player at the start
 * (`lovaquest_fluid_setup`): four lines on note interface 291 (lines 5-8), always in the same
 * frame, with the five names at the positions they stand in (1002135 t27940, 1002193 t1214):
 *   "<1> is directly left of <2>." "<2> is next to <3>." "<5> is directly right of <4>."
 *   "<1> is opposite <5>."
 * The cleansing fluid is the one at its position (both runs took the right one: 3 and 5).
 */
module.exports = function attachForsakenTowerRefinery(api, ft) {
  const { state, common } = ft;
  const { STAGE, VARBIT, FLUID_COUNT } = state;
  const { LOC, ITEM, SOUND } = common;

  const REFINERY = Object.freeze({ NONE: 0, INSPECTED: 1, MUST_CLEANSE: 2, CLEANSED: 3, ACTIVE: 4 });
  /** The five fluids' names as the notes give them; the first is the one the refinery takes. */
  const FLUID_NAMES = Object.freeze(["Cleansing fluid", "Sulphuric acid", "Toadflax blend", "Hydrogen peroxide", "Sodium hydroxide"]);

  const NOTE_INTERFACE = 291;
  const NOTE_FIRST_LINE = 5; // note:line1 (291:5) .. line12 (291:16)
  const NOTE_LINES = 12;

  /** menu_new (947): script 9142 fills it; a pick resumes its text component (947:9) with the line's index. */
  const MENU_GROUP = 947;
  const MENU_TEXT_CHILD = 9;
  const MENU_SCRIPT = 9142;
  const MENU_LAST_INDEX = 512;
  const MAIN_MODAL = (161 << 16) | 16;
  const MAINMODAL_OPEN_SCRIPT = 2524;
  const RESTORE_INPUT_SCRIPT = 2158;
  const PAUSE_BUTTON = 1;
  const TABLE_TITLE = "Which would you like to take?";
  const TABLE_OPTIONS = ["Fluid 1 (Far Left)", "Fluid 2 (Middle Left)", "Fluid 3 (Middle)", "Fluid 4 (Middle Right)", "Fluid 5 (Far Right)", "(Cancel)"];

  const NOTES_FOUND = "There are some old notes in the cupboard. You take them.";
  const FLUID_TAKEN = "You take the fluid from the table.";
  const INSPECTED = "It's an old chemical refinery. It still seems to be in working order.";
  const MUST_CLEANSE = "You attempt to activate the refinery but nothing happens. A warning on the control panel reads 'Foreign objects detected, refinery must be cleansed'.";
  const CLEANSED = "You pour the fluid into the refinery. The warning on the control panel disappears.";
  const ACTIVATED = "You activate the refinery.";
  // Ours: a wrong fluid is in no recording; the Wiki says it hurts and poisons (amounts differ
  // between its pages), which is not played here.
  const WRONG_FLUID = "You pour the fluid into the refinery, but the warning on the control panel remains.";
  const WRONG_FLUID_MAX_HIT = 40;
  const NEED_FLUID = "You need some fluid to cleanse the refinery.";
  const CUPBOARD_EMPTY = "You search the cupboard but find nothing.";

  const refinery = (player) => state.get(player, VARBIT.REFINERY);
  const inTower = (player) => state.stage(player) >= STAGE.IN_TOWER;
  const tables = new WeakMap();

  /** The table's order, dealt now if it never was (a save from before this). */
  function order(player) {
    let current = state.fluidOrder(player);
    if (!current) {
      current = [...Array(FLUID_COUNT).keys()];
      for (let i = current.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [current[i], current[j]] = [current[j], current[i]];
      }
      state.setFluidOrder(player, current);
      state.set(player, VARBIT.FLUID_SETUP, 1);
    }
    return current;
  }

  /** The cleansing fluid's item: the unknown fluid numbered with its position on the table. */
  const cleansingFluid = (player) => ITEM.FLUIDS[order(player).indexOf(0) + 1];
  const heldFluid = (player) => ITEM.FLUIDS.slice(1).find((id) => common.held(player, id));

  function riddle(player) {
    const name = order(player).map((index) => FLUID_NAMES[index]);
    return [
      `${name[0]} is directly left of ${name[1]}.`,
      `${name[1]} is next to ${name[2]}.`,
      `${name[4]} is directly right of ${name[3]}.`,
      `${name[0]} is opposite ${name[4]}.`,
    ];
  }

  // --- The notes

  function searchNotesCupboard(event) {
    if (event.objectId !== LOC.SHELVES_NOTES) return false;
    const { player } = event;
    if (!inTower(player)) return false;
    // Gone once the refinery is cleansed (the Wiki, Old notes); ours for a second copy.
    if (refinery(player) >= REFINERY.CLEANSED || common.owns(player, ITEM.NOTES)) {
      player.sendMessage(CUPBOARD_EMPTY);
      return true;
    }
    if (!common.room(player)) return true;
    order(player);
    state.set(player, VARBIT.FOUND_NOTES, 1);
    player.getInventory().adds(ITEM.NOTES, 1);
    common.box(player, NOTES_FOUND, { item: ITEM.NOTES });
    return true;
  }

  /** Read (t27940): the note's twelve lines, the riddle on 5-8. */
  function readNotes(event) {
    const { player } = event;
    if (event.itemId !== ITEM.NOTES) return false;
    const lines = [...Array(NOTE_LINES)].map(() => "");
    riddle(player).forEach((line, index) => { lines[4 + index] = line; });
    const sender = player.getPacketSender();
    lines.forEach((line, index) => sender.sendString(line, (NOTE_INTERFACE << 16) | (NOTE_FIRST_LINE + index)));
    sender.sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1]);
    sender.sendInterface(NOTE_INTERFACE);
    return true;
  }

  // --- The table

  function takeFromTable(event) {
    if (event.objectId !== LOC.FLUID_TABLE) return false;
    const { player } = event;
    if (!inTower(player)) return false;
    order(player);
    tables.set(player, true);
    player.setInterfaceId(MENU_GROUP);
    player.getPacketSender()
      .sendInterfaceScript(MAINMODAL_OPEN_SCRIPT, [-1, -1])
      .sendSubInterface(MAIN_MODAL, MENU_GROUP, 0)
      .sendClientScript(MENU_SCRIPT, TABLE_TITLE, TABLE_OPTIONS.join("|"), 1, -1, 0, 0)
      .sendInterfaceFlagsRange((MENU_GROUP << 16) | MENU_TEXT_CHILD, 0, MENU_LAST_INDEX, PAUSE_BUTTON);
    return true;
  }

  /** A fluid picked (t27956): "You take the fluid from the table." beside it. */
  function pickFluid(event) {
    const { player } = event;
    if (event.groupId !== MENU_GROUP || event.childId !== MENU_TEXT_CHILD || !tables.has(player)) return;
    event.handled = true;
    tables.delete(player);
    const sender = player.getPacketSender();
    sender.sendInterfaceScript(RESTORE_INPUT_SCRIPT, []);
    sender.closeSubInterface(MAIN_MODAL);
    if (player.getInterfaceId() === MENU_GROUP) player.setInterfaceId(-1);
    const position = (event.slot ?? event.action) + 1;
    if (!(position >= 1 && position <= FLUID_COUNT)) return;
    if (!common.room(player)) return;
    const fluid = ITEM.FLUIDS[position];
    player.getInventory().adds(fluid, 1);
    common.box(player, FLUID_TAKEN, { item: fluid });
  }

  function tableClosed({ player, interfaceId }) {
    if (interfaceId === MENU_GROUP) tables.delete(player);
  }

  // --- The refinery

  function activatePrompt(player, fluid) {
    common.confirm(player, "Activate the refinery?", () => activate(player, fluid));
  }

  function cleansePrompt(player, fluid) {
    common.confirm(player, "Cleanse the refinery?", () => cleanse(player, fluid));
  }

  /** Activate: until cleansed it fails and asks to cleanse (t27984); cleansed, it runs (t28020). */
  function activate(player, fluid) {
    const current = refinery(player);
    if (current === REFINERY.CLEANSED) {
      state.set(player, VARBIT.REFINERY, REFINERY.ACTIVE);
      ft.puzzleSolved(player);
      common.sound(player, SOUND.FOUND_GEM);
      return common.box(player, ACTIVATED);
    }
    if (current >= REFINERY.ACTIVE) return player.getPacketSender().sendInterfaceRemoval();
    state.set(player, VARBIT.REFINERY, REFINERY.MUST_CLEANSE);
    common.box(player, MUST_CLEANSE, { then: () => cleansePrompt(player, fluid) });
  }

  /** "Cleanse the refinery?" Yes (t28011): the fluid goes in and, the right one, takes the notes with it. */
  function cleanse(player, fluid) {
    const used = fluid !== undefined && common.held(player, fluid) ? fluid : heldFluid(player);
    if (used === undefined) return common.box(player, NEED_FLUID);
    if (refinery(player) !== REFINERY.MUST_CLEANSE) return player.getPacketSender().sendInterfaceRemoval();
    player.getInventory().deleteNumber(used, 1);
    common.sound(player, SOUND.LIQUID);
    if (used !== cleansingFluid(player)) {
      // The Wiki: "up to 40 damage and poisoning" (its quick guide: 25+).
      common.hurt(player, 1 + Math.floor(Math.random() * WRONG_FLUID_MAX_HIT));
      common.poison(player);
      return common.box(player, WRONG_FLUID, { item: used });
    }
    player.getInventory().deleteNumber(ITEM.NOTES, 1);
    state.set(player, VARBIT.REFINERY, REFINERY.CLEANSED);
    common.box(player, CLEANSED, { item: used, then: () => activatePrompt(player) });
  }

  /** The refinery at whatever stage it is in, `fluid` being one used on it. */
  function useRefinery(player, fluid) {
    switch (refinery(player)) {
      case REFINERY.NONE:
        state.set(player, VARBIT.REFINERY, REFINERY.INSPECTED);
        return common.box(player, INSPECTED, { then: () => activatePrompt(player, fluid) });
      case REFINERY.INSPECTED:
      case REFINERY.CLEANSED:
        return activatePrompt(player, fluid);
      case REFINERY.MUST_CLEANSE:
        return cleansePrompt(player, fluid);
      default:
        return undefined;
    }
  }

  function refineryOption(event) {
    if (event.objectId !== LOC.REFINERY) return false;
    const { player } = event;
    if (!inTower(player)) return false;
    useRefinery(player);
    return true;
  }

  function fluidOnRefinery(event) {
    const { player, itemId, objectId } = event;
    if (objectId !== LOC.REFINERY || !ITEM.FLUIDS.includes(itemId) || !inTower(player)) return;
    if (refinery(player) >= REFINERY.ACTIVE) return;
    event.handled = true;
    useRefinery(player, itemId);
  }

  api.onObjectInteraction("Cupboard", { Search: searchNotesCupboard });
  api.onItemAction("Old notes", { Read: readNotes });
  api.onObjectInteraction("Table", { "Take-from": takeFromTable });
  api.onInterfaceActionClick(pickFluid);
  api.onCustomEvent("interface:closed", tableClosed);
  api.onObjectInteraction("Refinery", { Inspect: refineryOption, Activate: refineryOption, Cleanse: refineryOption });
  api.onItemOnObject(fluidOnRefinery, { noted: false });

  return { order, cleansingFluid, riddle };
};
