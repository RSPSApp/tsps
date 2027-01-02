"use strict";

/**
 * The Den's lobby and the way in: the pub trapdoor, Brian O'Richard's transcript variants and
 * the doorway checks, the mystic jewel, and the flash powder/tile spawns the cache's ground-item
 * file places on the wrong plane.
 */
const Common = require("./Common.RoguesDen");
const Run = require("./Run.RoguesDen");
const Maze = require("./Obstacles.RoguesDen");
const Guards = require("./Guards.RoguesDen");
const Obstacles = require("../../skills/agility/ObstacleRunner.Agility");
const HiddenPets = require("../../npcs/pets/Hidden.Pets");


function location(x, y, z) {
  return new (Common.core().Location)(x, y, z);
}

function inventoryItems(player) {
  return player.getInventory().getValidItems();
}

function hasDisallowedItems(player) {
  return inventoryItems(player).some((item) => item.getId() !== Common.itemIds.mysticJewel)
    || player.getEquipment().getValidItems().length > 0;
}

/** A cat or dog: a one-off pet comes in hidden. */
function hasFollower(player) {
  return HiddenPets.refuses(Common.api(), player);
}

function inventoryAllowed(player) {
  return !hasDisallowedItems(player);
}

function mayEnter(player) {
  return player.getAttribute(Run.ACCESS_ATTRIBUTE) === true && inventoryAllowed(player) && !hasFollower(player);
}

function enterMaze(event) {
  const { player, object } = event;
  if (String(event.option).toLowerCase() !== "open") return false;
  if (Run.runOf(player)) return false;
  event.handled = true;
  if (Obstacles.isBusy(player)) return true;
  if (Common.maxLevel(player, "THIEVING") < 50 || Common.maxLevel(player, "AGILITY") < 50) {
    player.sendMessage(Common.message("needLevels"));
    return true;
  }
  if (!mayEnter(player)) {
    Run.startBrian(player, "entering-the-maze");
    return true;
  }
  // Recorded (2026-12-07 recording ticks 46-49): from the doorway's tile, one step in as it shuts.
  const [x, y] = Common.DATA.lobby.firstTile;
  Obstacles.run({ player, object }, [
    ...Maze.settleStep(player),
    { run: () => {
      startEntry(player);
      Maze.shutBehind(player, object);
    } },
    { walk: [[x, y]], arrive: true },
    { wait: 1 },
    { face: Common.DATA.lobby.doorTile },
  ]);
  return true;
}

function startEntry(player) {
  Run.start(player);
  if (!Common.hasItem(player, Common.itemIds.mysticJewel)) Common.give(player, Common.itemIds.mysticJewel, 1);
  Common.spam(player, Common.message("enterMaze"));
}

function brianVariant({ player, npcId }) {
  if (npcId !== Common.npcIds.brian) return null;
  if (player.getAttribute(Run.ACCESS_ATTRIBUTE) === true) {
    return "standard-dialogue-after-having-access-to-the-rogues-den-minigame";
  }
  return null;
}

/** What the player held as the maze ended; Brian has taken his things back by the time he speaks. */
function heldAtExit(player) {
  return Run.exitItems.get(player) ?? 28 - player.getInventory().getFreeSlots();
}

function condition(event) {
  if (event.npcId !== Common.npcIds.brian) return null;
  const { player } = event;
  const text = String(event.text ?? "");
  const access = player.getAttribute(Run.ACCESS_ATTRIBUTE) === true;
  const allowed = inventoryAllowed(player);
  const pet = hasFollower(player);

  if (text.includes("under level 50 Thieving")) return Common.maxLevel(player, "THIEVING") < 50;
  if (text.includes("over level 50 Thieving but under level 50 Agility")) {
    return Common.maxLevel(player, "THIEVING") >= 50 && Common.maxLevel(player, "AGILITY") < 50;
  }
  if (text.includes("over level 50 Thieving and Agility")) {
    return Common.maxLevel(player, "THIEVING") >= 50 && Common.maxLevel(player, "AGILITY") >= 50;
  }
  if (text.includes("doesn't have a mystic jewel")) return !Common.hasItem(player, Common.itemIds.mysticJewel);
  if (text.includes("has a mystic jewel")) return Common.hasItem(player, Common.itemIds.mysticJewel);

  if (text.includes("not been granted access to the maze")) return !access;
  if (text.includes("granted access to the maze, but has items")) return access && !allowed;
  if (text.includes("has an empty inventory, but has a follower")) return access && allowed && pet;
  if (text.includes("has an empty inventory, and no follower")) return access && allowed && !pet;

  if (text.includes("three or less items in their inventory")) return heldAtExit(player) <= 3;
  if (text.includes("four or more items in their inventory")) return heldAtExit(player) >= 4;
  return null;
}

function choice(event) {
  if (event.npcId !== Common.npcIds.brian) return;
  if (event.option === "Ok that sounds good!") event.player.setAttribute(Run.ACCESS_ATTRIBUTE, true);
}

/** The recorded box: "You gained:", then each skill on its own line. */
function xpText(player) {
  const { thieving = 0, agility = 0 } = Run.lastXp(player);
  return `You gained:<br>${thieving} Thieving Experience.<br>${agility} Agility Experience.`;
}

function dialogueAction(event) {
  if (event.npcId !== Common.npcIds.brian) return;
  const { player } = event;
  const text = String(event.text ?? "");

  if (event.kind === "message" && text.includes("You gained:")) {
    event.text = xpText(player);
    event.box = { statement: true };
    Run.clearXp(player);
    return;
  }
  if (text === "The player exits the maze") {
    // The way out ends with Brian's own line, so the rest of this branch is not played.
    event.handled = true;
    event.end = true;
    // The screen fades a tick after the Continue (rsprox.com fa773ae415914ad681d26a0f804c3c2e t42-43).
    if (!Obstacles.isBusy(player)) Run.leave(player, { hold: 1, emptyHanded: true });
  }
}

function activateJewel({ player }) {
  if (!Run.runOf(player)) {
    player.sendMessage(Common.message("jewelOutside"));
    return true;
  }
  if (!Obstacles.isBusy(player)) Run.startBrian(player, Run.VARIANTS.jewel, { busy: true });
  return true;
}

/** Flash powder and tiles: ground-items.json has them on plane 0, the maze is plane 1. */
function spawnItems() {
  const core = Common.core();
  if (!core.ItemOnGround || !core.GroundItemState) return;
  const manager = Common.api().getItemOnGroundManager();
  const spots = [
    [Common.itemIds.flashPowder, 2969, 4999, 5],
    [Common.itemIds.flashPowder, 2970, 5000, 5],
    [Common.itemIds.flashPowder, 3009, 5063, 5],
    [Common.itemIds.flashPowder, 3009, 5070, 5],
    ...require("./Puzzles.RoguesDen").tileSpawns(),
  ];
  for (const [id, x, y, amount] of spots) {
    manager.register(new core.ItemOnGround(
      core.GroundItemState.SEEN_BY_EVERYONE, undefined,
      new core.Location(x, y, 1), new core.Item(id, amount),
      false, 10, null, true,
    ));
  }
}

function attach(api) {
  api.onServerStartup(spawnItems);
  api.onNpcDialogueVariant(brianVariant);
  api.onNpcDialogueCondition(condition);
  api.onCustomEvent("npc-dialogue:choice", choice);
  api.onCustomEvent("npc-dialogue:action", dialogueAction);
  api.onItemAction((event) => {
    const definition = Common.core().CacheDefinitions.getItem(event.itemId);
    const option = String(event.option ?? definition?.inventoryActions?.[event.clickType - 1] ?? "").toLowerCase();
    if (event.itemId === Common.itemIds.mysticJewel && option === "activate") {
      event.handled = activateJewel(event) === true;
    }
  });
  api.onNpcRoute(Guards.throwRoute);
  api.onItemOnNpc(Guards.useFlashPowder, { noted: false });
}

module.exports = {
  attach, enterMaze, startEntry, condition, choice, dialogueAction, activateJewel, spawnItems,
};
