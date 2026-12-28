/**
 * The Forsaken Tower's furnace room: the cupboards, the two coolant jugs, the dispenser, the
 * furnace's coolant container and the furnace (docs/quests/the-forsaken-tower; rsprox local 1002135
 * ticks 27677-27898, 1002193 ticks 1011-1183).
 *
 * `lovaquest_furnace` (7798): 0 -> 2 when a jug is first used on the container -> 3 with exactly 4
 * gallons in it -> 4 once lit. The dispenser (34593) has Fill-jug to 2, the container (34594)
 * Inspect to 1 and Fill at 2, the furnace (34591) Inspect at 0, Light 1-3 and Smelt when lit.
 *
 * The jugs hold coolant the server keeps (live sends no variable for it): a measuring puzzle, 4
 * gallons with a 5- and an 8-gallon jug. Every line, menu and box below is live's where a run
 * shows it; the messages for what no run or Wiki page shows are marked "ours".
 */
module.exports = function attachForsakenTowerFurnace(api, ft) {
  const { state, common } = ft;
  const { STAGE, VARBIT } = state;
  const { LOC, ITEM, SEQ, SOUND, gallons } = common;

  const FURNACE = Object.freeze({ NONE: 0, INSPECTED: 1, CONTAINER_FOUND: 2, COOLED: 3, LIT: 4 });
  const CAPACITY = Object.freeze({ small: 5, large: 8 });
  const COOLANT_NEEDED = 4;
  const LIGHT_TICKS = 4; // "You attempt to light the furnace..." at t27894, lit at t27898
  const EARLY_LIGHT_SHARE = 0.4;
  const { Skill } = api.core;

  const WHICH_JUG = "Would you like to fill a jug with coolant?";
  const JUGS_MENU = "There are some coolant jugs in the cupboard.";
  // Ours: the tinderbox cupboard (lovaquest_tower_shelves_tinderbox) is in no recording; the Wiki
  // says only that a tinderbox is found in a cupboard.
  const TINDERBOX_TAKEN = "You take a tinderbox from the cupboard.";
  const CUPBOARD_EMPTY = "You search the cupboard but find nothing.";
  const JUG_FULL = (size) => `Your ${size}-gallon jug is already full.`; // ours
  const WRONG_AMOUNT = "The container needs exactly 4 gallons of coolant."; // ours
  const NEED_JUG = "You need a jug to fill with coolant."; // ours
  const NEED_TINDERBOX = "You need a tinderbox to light the furnace."; // ours
  const NO_COOLANT = "The furnace needs coolant before it can be lit."; // ours
  /** The Wiki's examines for the container and furnace states with no recorded Inspect. */
  const CONTAINER_EMPTY = "An empty coolant container.";
  const FURNACE_UNLIT = "An old inactive furnace.";

  const furnace = (player) => state.get(player, VARBIT.FURNACE);
  const inTower = (player) => state.stage(player) >= STAGE.IN_TOWER;
  const sizeOf = (key) => CAPACITY[key];
  const keyOf = (itemId) => (itemId === ITEM.JUG_SMALL ? "small" : itemId === ITEM.JUG_LARGE ? "large" : null);
  const itemOf = (key) => (key === "small" ? ITEM.JUG_SMALL : ITEM.JUG_LARGE);

  function contents(player, key) {
    return state.jugs(player)[key];
  }

  function setContents(player, key, value) {
    const jugs = state.jugs(player);
    jugs[key] = value;
    state.setJugs(player, jugs.small, jugs.large);
  }

  // --- Cupboards

  /** Takes the jugs asked for that the player hasn't got; each comes empty. True when one was taken. */
  function takeJugs(player, keys) {
    const missing = keys.filter((key) => !common.held(player, itemOf(key)));
    if (missing.length === 0) {
      // Ours: no recording takes a jug that is already carried.
      player.sendMessage(keys.length === 2 ? "You already have both jugs." : `You already have ${keys[0] === "small" ? "a 5" : "an 8"}-gallon jug.`);
      return false;
    }
    if (!common.room(player, missing.length)) return false;
    for (const key of missing) {
      player.getInventory().adds(itemOf(key), 1);
      setContents(player, key, 0);
    }
    state.set(player, VARBIT.FOUND_JUGS, 1);
    if (missing.length === 2) {
      common.box(player, "You take a 5-gallon jug and an 8-gallon jug from the cupboard.", { items: [ITEM.JUG_SMALL, ITEM.JUG_LARGE] });
    } else if (missing[0] === "small") {
      common.box(player, "You take a 5-gallon jug from the cupboard.", { item: ITEM.JUG_SMALL });
    } else {
      common.box(player, "You take an 8-gallon jug from the cupboard.", { item: ITEM.JUG_LARGE });
    }
    return true;
  }

  /** The jug cupboard (t27681): its menu every time, so a lost or left jug can be taken later (#6979). */
  function searchJugCupboard(player) {
    const close = () => player.getPacketSender().sendInterfaceRemoval();
    const take = (keys) => () => { if (!takeJugs(player, keys)) close(); };
    common.menu(player, JUGS_MENU, [
      ["Take a 5-gallon jug.", take(["small"])],
      ["Take an 8-gallon jug.", take(["large"])],
      ["Take both.", take(["small", "large"])],
      ["Leave them.", null],
    ]);
  }

  function searchTinderboxCupboard(player) {
    if (common.held(player, ITEM.TINDERBOX)) {
      player.sendMessage(CUPBOARD_EMPTY);
      return;
    }
    if (!common.room(player)) return;
    player.getInventory().adds(ITEM.TINDERBOX, 1);
    common.box(player, TINDERBOX_TAKEN, { item: ITEM.TINDERBOX });
  }

  function searchCupboard(event) {
    const { player, objectId } = event;
    if (objectId !== LOC.SHELVES_JUGS && objectId !== LOC.SHELVES_TINDERBOX) return false;
    if (!inTower(player)) return false;
    if (objectId === LOC.SHELVES_JUGS && furnace(player) >= FURNACE.COOLED) player.sendMessage(CUPBOARD_EMPTY); // ours: the jugs' work is done
    else if (objectId === LOC.SHELVES_JUGS) searchJugCupboard(player);
    else searchTinderboxCupboard(player);
    return true;
  }

  // --- The jugs

  /** Check (t27707): an empty jug says so beside it; a jug with coolant offers to empty it (t27781). */
  function checkJug(event) {
    const { player, itemId } = event;
    const key = keyOf(itemId);
    if (!key) return false;
    const size = sizeOf(key);
    const held = contents(player, key);
    if (held === 0) {
      common.box(player, `This ${size}-gallon jug is empty.`, { item: itemId });
      return true;
    }
    common.menu(player, `This ${size}-gallon jug contains ${gallons(held)} of coolant.`, [
      ["Empty the jug.", () => {
        if (!common.held(player, itemId)) return player.getPacketSender().sendInterfaceRemoval();
        setContents(player, key, 0);
        common.sound(player, SOUND.LIQUID);
        common.box(player, `You empty the ${size}-gallon jug.`, { item: itemId });
      }],
      ["Do nothing.", null],
    ]);
    return true;
  }

  /**
   * One jug into the other (t27740-27852): "Add N gallons of coolant to your X-gallon jug?", then the
   * box beside the jug poured into. "It now contains" only when it held some before.
   */
  function pour(player, fromItem, toItem) {
    const from = keyOf(fromItem);
    const to = keyOf(toItem);
    const fromSize = sizeOf(from);
    const toSize = sizeOf(to);
    const available = contents(player, from);
    const room = toSize - contents(player, to);
    if (available === 0) return common.box(player, `This ${fromSize}-gallon jug is empty.`, { item: fromItem });
    if (room === 0) return common.box(player, JUG_FULL(toSize), { item: toItem });
    const amount = Math.min(available, room);
    common.confirm(player, `Add ${gallons(amount)} of coolant to your ${toSize}-gallon jug?`, () => {
      if (!common.held(player, fromItem) || !common.held(player, toItem)) return player.getPacketSender().sendInterfaceRemoval();
      const before = contents(player, to);
      const moved = Math.min(contents(player, from), toSize - before);
      if (moved <= 0) return player.getPacketSender().sendInterfaceRemoval();
      setContents(player, from, contents(player, from) - moved);
      setContents(player, to, before + moved);
      const left = contents(player, from);
      const parts = [`You add ${gallons(moved)} of coolant to your ${toSize}-gallon jug.`];
      if (before > 0) parts.push(`It now contains ${gallons(before + moved)} of coolant.`);
      parts.push(left === 0 ? `Your ${fromSize}-gallon jug is left empty.` : `Your ${fromSize}-gallon jug is left with ${gallons(left)} of coolant.`);
      common.sound(player, SOUND.LIQUID);
      common.box(player, parts.join(" "), { item: toItem });
    });
    return true;
  }

  function jugOnJug(event) {
    const { player } = event;
    const used = event.usedItemId;
    const target = event.usedWithItemId;
    if (!keyOf(used) || !keyOf(target) || keyOf(used) === keyOf(target)) return false;
    pour(player, used, target);
    return true;
  }

  // --- The dispenser

  /** Fills the jug to the brim: "You fill up your 5-gallon jug." */
  function fillJug(player, itemId) {
    if (!common.held(player, itemId)) return player.getPacketSender().sendInterfaceRemoval();
    const key = keyOf(itemId);
    const size = sizeOf(key);
    setContents(player, key, size);
    common.animate(player, SEQ.PICKUP_TABLE);
    common.sound(player, SOUND.TAP_FILL);
    return common.box(player, `You fill up your ${size}-gallon jug.`, { item: itemId });
  }

  /** A jug used on it: "Would you like to fill your 5-gallon jug with coolant?" (t27725). */
  function offerFill(player, itemId) {
    common.confirm(player, `Would you like to fill your ${sizeOf(keyOf(itemId))}-gallon jug with coolant?`, () => fillJug(player, itemId));
  }

  /**
   * Fill-jug: which jug? The pick fills it, with no second question (rsprox.com 7880cf747f0049b1a5e6c89c08dac5d5
   * t713-718, both jugs carried). Ours with one jug: the question a jug used on it asks.
   */
  function fillJugOption(event) {
    if (event.objectId !== LOC.COOLANT) return false;
    const { player } = event;
    const carried = [ITEM.JUG_SMALL, ITEM.JUG_LARGE].filter((id) => common.held(player, id));
    if (carried.length === 0) player.sendMessage(NEED_JUG);
    else if (carried.length === 1) offerFill(player, carried[0]);
    else common.menu(player, WHICH_JUG, [...carried.map((id) => [`${sizeOf(keyOf(id))}-gallon jug.`, () => fillJug(player, id)]), ["No.", null]]);
    return true;
  }

  // --- The coolant container

  /** "Would you like to add your 5-gallon jug to the container?" (t27870); exactly 4 gallons fill it. */
  function offerCoolant(player, itemId) {
    const key = keyOf(itemId);
    const size = sizeOf(key);
    if (furnace(player) < FURNACE.CONTAINER_FOUND) state.set(player, VARBIT.FURNACE, FURNACE.CONTAINER_FOUND);
    common.confirm(player, `Would you like to add your ${size}-gallon jug to the container?`, () => {
      if (!common.held(player, itemId) || furnace(player) !== FURNACE.CONTAINER_FOUND) return player.getPacketSender().sendInterfaceRemoval();
      if (contents(player, key) !== COOLANT_NEEDED) return common.box(player, WRONG_AMOUNT, { item: itemId });
      state.set(player, VARBIT.FURNACE, FURNACE.COOLED);
      common.animate(player, SEQ.PICKUP_TABLE);
      // Live takes both jugs away with it (t27873): the puzzle is done with them.
      player.getInventory().deleteNumber(ITEM.JUG_SMALL, 1);
      player.getInventory().deleteNumber(ITEM.JUG_LARGE, 1);
      state.setJugs(player, 0, 0);
      common.sound(player, SOUND.LIQUID);
      common.box(player, `You add the required ${gallons(COOLANT_NEEDED)} of coolant to the container.`, { item: itemId });
    });
  }

  function inspectContainer(event) {
    if (event.objectId !== LOC.COOLANT_FURNACE) return false;
    const { player } = event;
    if (!inTower(player)) return false;
    if (furnace(player) === FURNACE.NONE) state.set(player, VARBIT.FURNACE, FURNACE.INSPECTED);
    common.box(player, CONTAINER_EMPTY);
    return true;
  }

  /** Fill without a jug in hand: ours takes the jug holding 4 gallons, else the 5-gallon one. */
  function fillContainerOption(event) {
    if (event.objectId !== LOC.COOLANT_FURNACE) return false;
    const { player } = event;
    const carried = [ITEM.JUG_SMALL, ITEM.JUG_LARGE].filter((id) => common.held(player, id));
    if (carried.length === 0) {
      player.sendMessage(NEED_JUG);
      return true;
    }
    const exact = carried.find((id) => contents(player, keyOf(id)) === COOLANT_NEEDED);
    offerCoolant(player, exact ?? carried[0]);
    return true;
  }

  // --- The furnace

  /** Players part way through the attempt: a second click must not start another (or end it early). */
  const lighting = new WeakSet();

  /** "Light the furnace?" (t27890), the attempt (createfire, no continue), lit four ticks on. */
  function offerLight(player) {
    if (lighting.has(player)) return;
    common.confirm(player, "Light the furnace?", () => {
      if (lighting.has(player)) return;
      if (!common.held(player, ITEM.TINDERBOX) || furnace(player) === FURNACE.LIT) return player.getPacketSender().sendInterfaceRemoval();
      lighting.add(player);
      common.animate(player, SEQ.CREATE_FIRE);
      common.heldBox(player, "You attempt to light the furnace...");
      common.later(player, LIGHT_TICKS, () => {
        lighting.delete(player);
        common.animate(player, -1);
        if (furnace(player) !== FURNACE.COOLED) {
          // The Wiki's furnace warning: 40% of total hitpoints (its Assembly tip says up to 34).
          common.hurt(player, Math.floor(player.getSkillManager().getMaxLevel(Skill.HITPOINTS) * EARLY_LIGHT_SHARE));
          return common.box(player, NO_COOLANT);
        }
        state.set(player, VARBIT.FURNACE, FURNACE.LIT);
        ft.puzzleSolved(player);
        common.sound(player, SOUND.FIRE_LIT);
        common.box(player, "You light the furnace.");
      });
    });
  }

  function lightOption(event) {
    if (event.objectId !== LOC.FURNACE) return false;
    const { player } = event;
    if (!common.held(player, ITEM.TINDERBOX)) player.sendMessage(NEED_TINDERBOX);
    else offerLight(player);
    return true;
  }

  function inspectFurnace(event) {
    if (event.objectId !== LOC.FURNACE) return false;
    const { player } = event;
    if (!inTower(player)) return false;
    if (furnace(player) === FURNACE.NONE) state.set(player, VARBIT.FURNACE, FURNACE.INSPECTED);
    common.box(player, FURNACE_UNLIT);
    return true;
  }

  // --- Items used on the room's locs

  function itemOnLoc(event) {
    const { player, itemId, objectId } = event;
    if (!inTower(player)) return;
    if (objectId === LOC.COOLANT && keyOf(itemId) && furnace(player) < FURNACE.COOLED) {
      event.handled = true;
      offerFill(player, itemId);
    } else if (objectId === LOC.COOLANT_FURNACE && keyOf(itemId) && furnace(player) < FURNACE.COOLED) {
      event.handled = true;
      offerCoolant(player, itemId);
    } else if (objectId === LOC.FURNACE && itemId === ITEM.TINDERBOX && furnace(player) < FURNACE.LIT) {
      event.handled = true;
      offerLight(player);
    }
  }

  api.onObjectInteraction("Cupboard", { Search: searchCupboard });
  api.onItemAction("5-gallon jug", { Check: checkJug });
  api.onItemAction("8-gallon jug", { Check: checkJug });
  api.onItemOnItem("5-gallon jug", "8-gallon jug", jugOnJug);
  api.onObjectInteraction("Coolant Dispenser", { "Fill-jug": fillJugOption });
  api.onObjectInteraction("Furnace Coolant", { Inspect: inspectContainer, Fill: fillContainerOption });
  api.onObjectInteraction("Furnace", { Inspect: inspectFurnace, Light: lightOption });
  api.onItemOnObject(itemOnLoc, { noted: false });
};
