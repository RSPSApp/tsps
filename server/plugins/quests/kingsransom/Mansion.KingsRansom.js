/**
 * King's Ransom: the Sinclair Mansion's evidence (recording local 1003265, ticks 178-925): the locked doors, the broken
 * window, the form on the shelf, the scrap of paper, the helmet in the bookcase and the two papers' interfaces.
 */
const { giveReward } = require("../QuestRuntime");
const { STAGE, EVIDENCE, ATTRIBUTE, VARBIT } = require("./State.KingsRansom");
const { statement, box, run } = require("./Script.KingsRansom");

const WINDOW = { id: 26123, x: 2748, y: 3577 }; // kr_window's multi: 26110 whole, 26111 broken
const SMASH = { seq: 6923, graphic: 1179, height: 5 };
const FORM_TILE = { x: 2739, y: 3581, z: 1 };
const FORM_TEXT = "The form says: Apply now for great savings! Don't let this great deal pass you by...";
const PAPER_TILE = [2746, 3580, 0];
/** Murder Mystery players swing the shared leaves open; for the quest's own the doorway stays shut and clipped. */
const LEAVES = [
  { x: 2740, closed: "LARGE_DOOR_79", open: 25749, face: 0 },
  { x: 2741, closed: "LARGE_DOOR_80", open: 25751, face: 2 },
];

module.exports = function createMansion(api, state, script, Scenes) {
  const { CacheDefinitions, GameObject, Graphic, Item, ItemIdentifiers: I, Location, NpcIdentifiers: N, ObjectIdentifiers: O } = api.core;
  const carries = (player, id) => player.getInventory().getAmount(id) > 0;
  const say = (player, ...steps) => script.alone(player, N.GUARD_61, steps);
  const searching = (player) => state.stage(player) >= STAGE.INVESTIGATE && state.stage(player) < STAGE.EVIDENCE_SHOWN;
  const wants = (player, bit, item) => searching(player) && !(state.evidence(player) & bit) && !carries(player, item);

  // --- the window -------------------------------------------------------------------------------------------------------

  function window(player, option) {
    const stage = state.stage(player);
    if (stage < STAGE.STARTED) return false;
    const broken = state.is(player, ATTRIBUTE.WINDOW);
    if (option === "Investigate") {
      player.sendMessage(broken ? "A broken window. Could be a way in and out." : "A slightly broken window. Could be easily shattered.");
      return true;
    }
    if (option !== "Break") return false;
    if (stage < STAGE.INVESTIGATE) {
      say(player, statement("You need the guards' permission to do that."));
      return true;
    }
    if (Scenes.held(player)) return true;
    const climb = () => {
      placePaper(player);
      // The window stands on its tile's west edge, so it is always crossed west or east.
      const outside = player.getLocation().getX() >= WINDOW.x;
      Scenes.travel(player, [outside ? WINDOW.x - 1 : WINDOW.x, WINDOW.y, 0], { ticks: 2, moved: () => {
        if (!broken) state.flag(player, ATTRIBUTE.WINDOW, VARBIT.WINDOW);
      } });
    };
    if (broken) climb();
    else {
      Scenes.hold(player);
      Scenes.later(player, 1, () => {
        Scenes.animate(player, SMASH.seq);
        player.getPacketSender().sendGraphic(Graphic.atHeight(SMASH.graphic, SMASH.height), new Location(WINDOW.x, WINDOW.y, 0));
      });
      Scenes.later(player, 4, () => { Scenes.release(player); climb(); });
    }
    return true;
  }

  // --- the evidence -----------------------------------------------------------------------------------------------------

  function bookcase(player, option) {
    if (option !== "Search" || !searching(player)) return false;
    if (!wants(player, EVIDENCE.ARMOUR, I.BLACK_KNIGHT_HELM)) {
      say(player, statement("You search the bookcase..."), statement("You've already searched this bookcase for clues."));
      return true;
    }
    const found = script.variant("breaking-and-entering-searching-the-bookcase")[1].text;
    say(player, statement("You search the bookcase..."),
      run((who) => { if (wants(who, EVIDENCE.ARMOUR, I.BLACK_KNIGHT_HELM)) giveReward(who, I.BLACK_KNIGHT_HELM, 1); }),
      box(I.BLACK_KNIGHT_HELM, found));
    return true;
  }

  const onTile = (groundItem, x, y, z) => {
    const at = groundItem?.getPosition?.();
    return Boolean(at) && at.getX() === x && at.getY() === y && at.getZ() === z;
  };
  const isShelfForm = (groundItem) => groundItem?.isStaticSpawn?.() === true && groundItem.getItem().getId() === I.ADDRESS_FORM
    && onTile(groundItem, FORM_TILE.x, FORM_TILE.y, FORM_TILE.z);

  /** The shelf's form reads like junk mail to anyone the guard has not sent (rsprox 930079 tick 1378). */
  function takeForm(event) {
    const { player, groundItem } = event;
    if (event.handled) return;
    if (groundItem?.getItem?.()?.getId?.() === I.SCRAP_PAPER && onTile(groundItem, ...PAPER_TILE)) {
      if (!searching(player) || wants(player, EVIDENCE.NOTE, I.SCRAP_PAPER)) return;
      event.handled = true;
      say(player, statement("You already have that note."));
      return;
    }
    if (!isShelfForm(groundItem) || wants(player, EVIDENCE.FORM, I.ADDRESS_FORM)) return;
    event.handled = true;
    say(player, statement(searching(player) ? "You already have that form." : FORM_TEXT));
  }

  /** Wiki, Address form: it can't be telegrabbed. */
  function refuseFormTelegrab(request) {
    if (isShelfForm(request.groundItem)) request.allow = false;
  }

  /** The dining room's paper has no world spawn: it lies there for the player who is after it. */
  function placePaper(player) {
    if (!wants(player, EVIDENCE.NOTE, I.SCRAP_PAPER)) return;
    const tile = new Location(...PAPER_TILE);
    const manager = api.getItemOnGroundManager();
    if (manager.getGroundItem(player.getUsername(), I.SCRAP_PAPER, tile, player.getPrivateArea())) return;
    manager.registerLocation(player, new Item(I.SCRAP_PAPER, 1), tile);
  }

  const PAPERS = new Map([
    [I.ADDRESS_FORM, CacheDefinitions.getInterfaceId("kr_address_form")], [I.SCRAP_PAPER, CacheDefinitions.getInterfaceId("kr_scrap_paper")],
  ]);
  function read(event) {
    if (event.option !== "Read" || !PAPERS.has(event.itemId)) return false;
    event.handled = true;
    event.player.getPacketSender().sendInterface(PAPERS.get(event.itemId));
    return true;
  }

  // --- the front doors --------------------------------------------------------------------------------------------------

  const isLeaf = (objectId, at) => at?.z === 0 && LEAVES.some(({ x, closed, open }) => at.x === x
    && ((at.y === 3572 && objectId === O[closed]) || (at.y === 3573 && objectId === open)));

  function frontDoor(request) {
    if (!isLeaf(request.objectId, request.location)) return false;
    const stage = state.stage(request.player);
    if (stage < STAGE.STARTED || stage >= STAGE.COMPLETE) return false;
    request.handled = true;
    say(request.player, statement("You can't open the door, it's locked tight."));
    return true;
  }

  const shut = new WeakMap();
  function syncDoors(player) {
    const stage = state.stage(player);
    const locked = stage >= STAGE.STARTED && stage < STAGE.COMPLETE;
    if (locked === shut.has(player)) return;
    if (!locked) { clearDoors(player); return; }
    const { ObjectManager, OperationType } = api.core;
    shut.set(player, LEAVES.map(({ x, closed, open, face }) => {
      const door = new GameObject(O[closed], new Location(x, 3572, 0), 0, 1, null);
      const swung = new GameObject(open, new Location(x, 3573, 0), 0, face, null);
      ObjectManager.suppressShared(player, swung, true);
      ObjectManager.suppressShared(player, door, true);
      ObjectManager.perform(door.setOwner(player), OperationType.SPAWN);
      return { door, swung };
    }));
  }

  function clearDoors(player, restore = true) {
    const { MapObjects, ObjectManager, OperationType } = api.core;
    for (const { door, swung } of shut.get(player) ?? []) {
      if (restore) ObjectManager.perform(door, OperationType.DESPAWN);
      else MapObjects.remove(door);
      ObjectManager.suppressShared(player, door, false, restore);
      ObjectManager.suppressShared(player, swung, false, restore);
    }
    shut.delete(player);
  }

  function object(event, option) {
    const { player, objectId, location } = event;
    if (objectId === WINDOW.id && location?.x === WINDOW.x && location?.y === WINDOW.y) return window(player, option);
    if (objectId === O.BOOKCASE_98) return bookcase(player, option);
    return false;
  }

  return { object, read, takeForm, refuseFormTelegrab, placePaper, frontDoor, syncDoors, clearDoors };
};
