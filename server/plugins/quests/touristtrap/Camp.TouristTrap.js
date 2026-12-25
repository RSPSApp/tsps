"use strict";

const { hasKey } = require("../../items/KeyAvailability");
const ObstacleRunner = require("../../skills/agility/ObstacleRunner.Agility");
const { createGuards } = require("./Guards.TouristTrap");
const { createCell } = require("./Cell.TouristTrap");
const { createPrisonMine } = require("./PrisonMine.TouristTrap");
const { onTalk } = require("./Talks.TouristTrap");
const { CAMP, MINE } = require("./Places.TouristTrap");

/**
 * The Desert Mining Camp around The Tourist Trap: the main gate and its key, the guards and their cell, the prison mine
 * and the tables Captain Siad keeps the keys in. Doors.plugin swings the gates; this answers "door:toggle" first.
 */
const PAGE = "The Tourist Trap";
const CAMP_GATE_IDS = new Set([2673, 2674]);
const CAMP_GATE_X = 3273;
const MINE_DOOR_IDS = new Set([2675, 2676]);
const ANY_GUARD_ID = 4667;
const CAPTAIN_SIAD_ID = 4636;
/** "(Continues with Getting jailed dialogue.)", with either capital. */
const JAILED_ACTION = /continues with getting jailed dialogue/i;
const TABLE_ID = 18902;
const SIAD_DESK = "3290,3033,1";
const NOTHING_FOUND = "...but you find nothing of interest.";

function createCamp(api, { ana, startTranscript, wearingSlaveClothes, isComplete, isSiadDistracted, enteredCamp }) {
  const { DialogueChainBuilder, ItemStatementDialogue } = api.core;
  const { METAL_KEY, CELL_DOOR_KEY, WROUGHT_IRON_KEY } = api.core.ItemIdentifiers;
  const CELL_KEY_FOUND = { itemId: CELL_DOOR_KEY, text: "You find a cell door key." };
  const GATE_KEY_FOUND = { itemId: METAL_KEY, text: "You find the key to the main gate." };
  // The transcript gives the wrought iron key the gate key's line.
  const MINE_KEY_FOUND = { itemId: WROUGHT_IRON_KEY, text: "You find the key to the main gate." };
  /** Wiki (Desert Mining Camp, Metal key, Cell door key): which table holds which key. */
  const TABLES = new Map([
    ["3291,3034,0", [CELL_KEY_FOUND]],
    ["3286,3033,1", [GATE_KEY_FOUND]],
  ]);

  const guards = createGuards(api, { isComplete, wearingSlaveClothes });
  const cell = createCell(api, { stopsAtWindow: ana.stopsAtWindow });
  const prisonMine = createPrisonMine(api, { startTranscript, guards });
  const read = (player, variant, npcId = ANY_GUARD_ID, select) => startTranscript(api, player, npcId, PAGE, variant, select);

  /** In: the metal key and the guards' search. Out: no key, but not with Ana and not dressed as a slave. */
  function guardGate(event) {
    if (event.handled || !CAMP_GATE_IDS.has(event.objectId)) return;
    const { player } = event;
    if (player.getLocation().getX() > CAMP_GATE_X) {
      if (ana.stopsAtGate(player) || guards.stopsAtGate(player)) event.handled = true;
      return;
    }
    if (!hasKey(api, player, METAL_KEY)) {
      event.handled = true;
      player.sendMessage("This gate needs a key in order to be opened.");
      return;
    }
    player.sendMessage("The guards search you thoroughly as you go through the gates.");
    enteredCamp(player);
  }

  function searchGate(event) {
    const { player, objectId } = event;
    if (!CAMP_GATE_IDS.has(objectId)) return prisonMine.searchGate(event);
    event.handled = true;
    read(player, player.getLocation().getX() > CAMP_GATE_X
      ? "inside-the-camp-searching-the-gates-while-inside-the-mining-camp"
      : "getting-into-the-camp-searching-the-gate");
    return true;
  }

  function watchMineDoor(event) {
    if (!MINE_DOOR_IDS.has(event.objectId)) return false;
    event.handled = true;
    read(event.player, "inside-the-camp-watch-mine-door-entrance");
    return true;
  }

  /** Gives each key the player lacks, then shows them in item boxes; true if any was missing. `drop`: what does not fit falls to the floor. */
  function findKeys(player, keys, drop = false) {
    const missing = keys.filter(({ itemId }) => !hasKey(api, player, itemId));
    const found = [];
    for (const { itemId, text } of missing) {
      if (!drop && player.getInventory().getFreeSlots() < 1) {
        player.getInventory().full();
        break;
      }
      player.getInventory().forceAdd(player, new api.core.Item(itemId, 1));
      found.push(new ItemStatementDialogue(found.length, itemId, text));
    }
    if (found.length) {
      const boxes = new DialogueChainBuilder();
      boxes.add(...found);
      player.getDialogueManager().startDialogues(boxes);
    }
    return missing.length > 0;
  }

  function searchDesk(player) {
    if (!isSiadDistracted(player)) {
      // Caught, as at his chest: he looks up and asks what the player is doing there.
      read(player, "the-quest-for-tenti-s-talking-to-captain-siad", CAPTAIN_SIAD_ID, (steps) => steps.slice(1));
      return;
    }
    player.sendMessage("You search the captains desk while he's not looking...");
    // Wiki (Wrought iron key): Siad's table only replaces it after the quest.
    const keys = [CELL_KEY_FOUND, GATE_KEY_FOUND, ...(isComplete(player) ? [MINE_KEY_FOUND] : [])];
    // Wiki transcript: "all 3 keys fall to floor if full inv".
    if (!findKeys(player, keys, true)) player.sendMessage(NOTHING_FOUND);
  }

  function searchTable(event) {
    const { player, object, objectId } = event;
    if (objectId !== TABLE_ID) return false;
    const at = object.getLocation();
    const key = `${at.getX()},${at.getY()},${at.getZ()}`;
    const keys = TABLES.get(key);
    if (!keys && key !== SIAD_DESK) return false;
    event.handled = true;
    if (!keys) searchDesk(player);
    else if (!findKeys(player, keys)) player.sendMessage(NOTHING_FOUND);
    return true;
  }

  /** A conversation that ends in the cell ("Your head on a stick."). */
  function jailedByTalk(event) {
    if (event.kind === "message" || !JAILED_ACTION.test(String(event.text ?? ""))) return;
    if (!event.pages?.some(({ page }) => page === PAGE)) return;
    event.handled = true;
    event.end = true;
    guards.arrest(event.player);
  }

  function attach() {
    ObstacleRunner.init(api);
    api.onZoneEnter(CAMP, guards.watch);
    api.onZoneEnter(MINE, guards.watch);
    api.onCustomEvent("door:toggle", guardGate);
    api.onCustomEvent("door:toggle", cell.guardDoor);
    api.onCustomEvent("door:toggle", prisonMine.openGate);
    api.onObjectInteraction("Gate", { Search: searchGate });
    api.onObjectInteraction("Mine door entrance", { Watch: watchMineDoor });
    api.onObjectInteraction("Rocks", { Mine: prisonMine.mineRocks });
    api.onObjectInteraction("Table", { Search: searchTable });
    api.onObjectInteraction("Cell wall window", { Bend: cell.bendBars, Escape: cell.escapeThroughBars });
    api.onObjectInteraction("Rock", { Climb: cell.climbRock });
    api.onObjectInteraction("Cliff", { "Climb-up": cell.climbCliff, "Climb-down": cell.dropOutside });
    api.onNpcDialogueCondition(prisonMine.answerCondition);
    onTalk(api, "line", prisonMine.letOut);
    onTalk(api, "action", jailedByTalk);
  }

  return { attach, guards };
}

module.exports = { createCamp };
