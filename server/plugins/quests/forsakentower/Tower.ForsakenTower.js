/**
 * The Forsaken Tower's ground floor: the way in and the display case (docs/quests/the-forsaken-tower).
 *
 * - The entrance (33491) is the Doors plugin's pass-through gate (#6912); going in at stage 3 makes
 *   it 4, on the tick the door opens (rsprox local 1002135 t27386).
 * - The display case (34588) shows by the stage: Inspect (33487) to 7, Search (33488) at 8, Search
 *   again (33489) at 9, nothing (33490) from 10. Inspect sets `lovaquest_foundhammer` and shows the
 *   sealed case beside the hammer (t27393); Search at 8 takes it (t29449, sound pick) and the
 *   stage is 9. The search at 9 is for a hammer that was lost (the Wiki, Dinh's hammer: "You can
 *   reobtain it from the display case"); ours plays the same line.
 * - The south-west crate (33565) holds the optional Ancient letter (22775), and Read shows it on the
 *   handwritten scroll (222). The Wiki gives the crate (The Forsaken Tower, Ancient letter) and the
 *   text (Transcript:Ancient letter); its picture of the read letter is this scroll. No recording
 *   searches the crate or reads the letter, so the search's lines are ours. The plain cupboards
 *   (33513) hold nothing (ours: no source).
 */
module.exports = function attachForsakenTowerGround(api, ft) {
  const { state, common } = ft;
  const { STAGE, VARBIT } = state;
  const { LOC, ITEM, SOUND } = common;

  const ENTRANCE = Object.freeze({ x: 1382, y: 3817, z: 0 });
  const SEALED = "The display case is sealed. It contains an old ornate hammer made of some strange metal. There's a strange panel beneath the display case with some symbols on it.";
  const TAKE_HAMMER = "The display case contains an old ornate hammer made of some strange metal. You take it.";

  // Ours: no recording or Wiki page words the search.
  const LETTER_FOUND = "You search the crate and find an ancient letter.";
  const CRATE_EMPTY = "You search the crate but find nothing.";
  const CUPBOARD_EMPTY = "You search the cupboard but find nothing.";
  const LETTER_SCROLL = "messagescroll_handwriting"; // 222, eleven messagescrollN_hw lines
  /** Transcript:Ancient letter, broken as the Wiki's picture of the read letter breaks it. */
  const LETTER_LINES = Object.freeze([
    "High Priest Nistirio",
    "",
    "Cautious of prying eyes, our lord has instructed me to",
    "investigate possible new locations for our experiments.",
    "One of the locations I have looked at is Dinh's Redoubt.",
    "While it has potential, the tower is too small for our",
    "needs. However, Dinh has left behind many useful pieces",
    "of equipment. I will have them transported to you at",
    "Quidamortem at once. Make sure they are kept safe.",
    "",
    "Xamphur",
  ]);

  const quest = () => ft.quest();
  const stage = (player) => state.stage(player);

  /** The entrance's Open from outside at stage 3: in the tower (t27386). The gate itself is the Doors plugin's. */
  function enterTower(request) {
    const { player, objectId, location } = request;
    if (objectId !== LOC.ENTRY_DOOR || !location) return;
    const x = location.x ?? location.getX?.();
    const y = location.y ?? location.getY?.();
    const z = location.z ?? location.getZ?.() ?? 0;
    if (x !== ENTRANCE.x || y !== ENTRANCE.y || z !== ENTRANCE.z) return;
    if (player.getLocation().getY() >= ENTRANCE.y) return;
    if (stage(player) === STAGE.FIND_HAMMER) quest().setStage(player, STAGE.IN_TOWER);
  }

  function inspectCase(event) {
    if (event.objectId !== LOC.DISPLAY_CASE) return false;
    const { player } = event;
    if (stage(player) < STAGE.IN_TOWER) return false;
    state.set(player, VARBIT.FOUND_HAMMER, 1);
    common.box(player, SEALED, { item: ITEM.HAMMER });
    return true;
  }

  function searchCase(event) {
    if (event.objectId !== LOC.DISPLAY_CASE) return false;
    const { player } = event;
    const current = stage(player);
    if (current !== STAGE.ALL_PUZZLES && current !== STAGE.HAS_HAMMER) return false;
    if (current === STAGE.HAS_HAMMER && common.owns(player, ITEM.HAMMER)) {
      // Ours: no recording searches the case with the hammer carried or banked.
      player.sendMessage("The display case is empty.");
      return true;
    }
    if (!common.room(player)) return true;
    player.getInventory().adds(ITEM.HAMMER, 1);
    common.sound(player, SOUND.PICK);
    if (current === STAGE.ALL_PUZZLES) quest().setStage(player, STAGE.HAS_HAMMER);
    common.box(player, TAKE_HAMMER, { item: ITEM.HAMMER });
    return true;
  }

  function searchLetterCrate(event) {
    if (event.objectId !== LOC.CRATE_LETTER) return false;
    const { player } = event;
    if (common.owns(player, ITEM.LETTER)) {
      player.sendMessage(CRATE_EMPTY);
      return true;
    }
    if (!common.room(player)) return true;
    player.getInventory().adds(ITEM.LETTER, 1);
    common.box(player, LETTER_FOUND, { item: ITEM.LETTER });
    return true;
  }

  function searchShelves(event) {
    if (event.objectId !== LOC.SHELVES) return false;
    event.player.sendMessage(CUPBOARD_EMPTY);
    return true;
  }

  function readLetter(event) {
    if (event.itemId !== undefined && event.itemId !== ITEM.LETTER) return false;
    const { CacheDefinitions } = api.core;
    const sender = event.player.getPacketSender();
    LETTER_LINES.forEach((line, index) => {
      sender.sendString(line, CacheDefinitions.getComponentId(`${LETTER_SCROLL}:messagescroll${index + 1}_hw`));
    });
    sender.sendInterfaceScript(2524, [-1, -1]).sendInterface(CacheDefinitions.getInterfaceId(LETTER_SCROLL));
    return true;
  }

  api.onCustomEvent("door:toggle", enterTower);
  api.onObjectInteraction("Crate", { Search: searchLetterCrate });
  api.onObjectInteraction("Cupboard", { Search: searchShelves });
  api.onItemAction("Ancient letter", { Read: readLetter });
  api.onObjectInteraction("Display Case", { Inspect: inspectCase, Search: searchCase });
};
