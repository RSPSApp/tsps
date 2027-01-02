/**
 * Trouble Brewing's stations: hoppers, boilers, kettle, log store, water, workbench, flowers,
 * mounds, scrapey and jungle trees, bitternut trees and monkeys, and the waiting-room door and
 * exit portal. Every handler first checks the cache placement, so the same object names
 * elsewhere in the world are left alone, and then the player's team.
 */
const Common = require("./Common.TroubleBrewing");
const Game = require("./Game.TroubleBrewing");
const Lobby = require("./Lobby.TroubleBrewing");

let index = null;

function data() {
  if (index) return index;
  const boilerByTile = new Map();
  const hopperByTile = new Map();
  const kettle = new Map();
  const logStore = new Map();
  const pump = new Map();
  const tools = new Map();
  const bench = new Map();
  const conveyor = new Map();
  for (const team of Common.TEAMS) {
    const base = Common.BASE[team];
    base.boilers.forEach((tile, i) => boilerByTile.set(tile, { team, index: i }));
    for (const [kind, tile] of Object.entries(base.hoppers)) hopperByTile.set(tile, { team, kind });
    kettle.set(base.kettle, team);
    logStore.set(base.logStore, team);
    pump.set(base.pump, team);
    tools.set(base.tools, team);
    bench.set(base.bench, team);
    conveyor.set(base.conveyor.join(","), team);
  }
  const flowers = new Map();
  for (const [colour, tiles] of Object.entries(Common.FLOWERS)) for (const tile of tiles) flowers.set(tile, colour);
  return (index = { boilerByTile, hopperByTile, kettle, logStore, pump, tools, bench, conveyor, flowers });
}

const at = (event) => Common.key(event.location ?? event.object?.getLocation?.());
const ids = () => Game.items();

function teamOf(player) {
  return Game.current?.teamOf(player) ?? null;
}

function inGame(player) {
  return Game.current !== null && Game.current.teamOf(player) !== null;
}

/**
 * The hoppers, from rsprox recording 1849 (Leagues V) ticks 836-1666. An ingredient normally goes in the tick after the click
 * (standing there), the first one in the pack whichever was used, with the spam line and brew_use_barley. Only water goes
 * on by itself, a bucket every two ticks until none are left. The XP is the Wiki's; water gives none.
 */
const HOPPER_ANIMATION = 4238; // brew_use_barley
const POUR_TICKS = 2;

/** What an item is to the hoppers, or null when it is no ingredient. */
function ingredient(itemId) {
  const table = ids();
  switch (itemId) {
    case table.bitternut: return { kind: "bitternut", stored: "bitternut", hopper: "bitternut", xp: 200 };
    case table.sweetgrubs: return { kind: "sweetgrub", stored: "sweetgrubs", hopper: "sweetgrub", xp: 100 };
    case table.bark: return { kind: "bark", stored: "scrapey tree bark", hopper: "scrapey bark", xp: 100 };
    case table.water: return { kind: "water", stored: "water", hopper: "water", xp: 0, empty: table.bucket };
    case table.redWater: return { kind: "colour", team: "red", stored: "red water", hopper: "red water", xp: 100, empty: table.bowl };
    case table.blueWater: return { kind: "colour", team: "blue", stored: "blue water", hopper: "blue water", xp: 100, empty: table.bowl };
    default: return null;
  }
}

function storeOne(player, itemId, item) {
  const inventory = player.getInventory();
  if (!inventory.contains(itemId)) return false;
  inventory.deleteNumber(itemId, 1);
  if (item.empty) inventory.addItem(new Common.core.Item(item.empty, 1));
  player.performAnimation(new Common.core.Animation(HOPPER_ANIMATION));
  player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, `You store the ${item.stored} in the hopper.`);
  if (item.xp) player.getSkillManager().addExperiences(Common.core.Skill.COOKING, item.xp);
  Game.current.deposit(player, item.kind);
  return true;
}

/** Item on a hopper. Ours: the other team's hopper takes no ingredient and says nothing, as the other stations here. */
function useOnHopper(event, station) {
  const { player, itemId } = event;
  const item = ingredient(itemId);
  if (!item) return false; // "Nothing interesting happens.", at either team's hopper
  event.handled = true;
  if (station.team !== teamOf(player)) return true;
  if (item.kind !== station.kind || (item.team && item.team !== station.team)) {
    player.sendMessage(`This is not the ${item.hopper} hopper.`);
    return true;
  }
  const game = Game.current;
  const at = player.getLocation().clone();
  // Keyed to the player's index, so walking or another click ends the pouring.
  Common.core.TaskManager.submit(new (class extends Common.core.Task {
    constructor() { super(1, player.getIndex()); }
    execute() {
      const here = player.isRegistered() && player.getLocation().equals(at) && Game.current === game && game.teamOf(player) === station.team;
      if (!here || !storeOne(player, itemId, item) || item.kind !== "water" || !player.getInventory().contains(itemId)) this.stop();
      this.setDelay(POUR_TICKS);
    }
  })());
  return true;
}

function useOnBoiler(event, station) {
  const { player, itemId } = event;
  if (station.team !== teamOf(player)) {
    return true;
  }
  const inventory = player.getInventory();
  if (itemId === ids().logs) {
    inventory.deleteNumber(itemId, 1);
    Game.current.addLog(player, station.index);
    return true;
  }
  if (itemId === ids().tinderbox) {
    Game.current.lightBoiler(player, station.index);
    return true;
  }
  return false;
}

function useOnKettle(event, team) {
  const { player, itemId } = event;
  if (team !== teamOf(player)) {
    return true;
  }
  const table = ids();
  if (itemId === table.bowl) return Game.current.takeColouredWater(player);
  const colour = itemId === table.redFlowers ? "red" : itemId === table.blueFlowers ? "blue" : null;
  if (!colour) return false;
  const inventory = player.getInventory();
  inventory.deleteNumber(itemId, 1);
  return Game.current.addFlowers(player, colour);
}

/**
 * The team's water pump (brew_water_pump), from rsprox recording 1849 (Leagues V) ticks 730,
 * 1041, 1050 and 1362. Your own team's bucket is left to WaterSources, which fills one a tick
 * with human_pickuptable, synth 2609 and the spam "You fill the bucket." on the first. A bowl is
 * refused here, before WaterSources would fill it. Ours: the other team's pump does nothing, as
 * the other stations here.
 */
const PUMP_BOWL = "That bowl is too small to hold a useful amount of water, try a bucket instead.";

function useOnPump(event, team) {
  const { player, itemId } = event;
  const table = ids();
  if (team !== teamOf(player)) {
    event.handled = true;
    return true;
  }
  if (itemId === table.bowl) {
    event.handled = true;
    player.sendMessage(PUMP_BOWL);
    return true;
  }
  if (itemId === table.bucket) return false;
  event.handled = true;
  return false;
}

/**
 * The watering hole fills only the bucket used on it (Wiki: "this is done manually as opposed to using the pump where it
 * fills buckets automatically"). Ours: it looks and sounds as the pump does; no recording of it was found.
 */
const FILL_ANIMATION = 832; // human_pickuptable
const FILL_SOUND = 2609;

function fillBucket({ player, itemSlot }) {
  player.getInventory().setItem(itemSlot, new Common.core.Item(ids().water, 1)).refreshItems();
  player.performAnimation(new Common.core.Animation(FILL_ANIMATION));
  player.getPacketSender().sendSoundEffect(FILL_SOUND, 1, 0);
  player.getPacketSender().sendTypedMessage(Common.core.ChatType.SPAM, "You fill the bucket.");
}

function useOnMound(event) {
  const { player, itemId } = event;
  if (itemId !== ids().meat) return false;
  player.getInventory().deleteNumber(itemId, 1);
  if (Math.random() < 0.2) {
    return true;
  }
  player.getInventory().addItem(new Common.core.Item(ids().sweetgrubs, 1));
  player.getSkillManager().addExperiences(Common.core.Skill.HUNTER, 40);
  return true;
}

function useOnBitternutTree(event) {
  const { player, itemId } = event;
  const table = ids();
  if (itemId !== table.redMonkey && itemId !== table.blueMonkey) return false;
  const game = Game.current;
  if (!game) return false;
  if (player.getInventory().getFreeSlots() < 1) {
    return true;
  }
  player.getInventory().deleteNumber(itemId, 1);
  Common.later(10, () => {
    if (!player.isRegistered?.() || !game.teams.has(player)) return;
    player.getInventory().addItem(new Common.core.Item(table.bitternut, 1));
    player.getSkillManager().addExperiences(Common.core.Skill.HUNTER, 50);
  });
  return true;
}

function useOnLogStore(event, team) {
  if (event.itemId !== ids().logs) return false;
  if (team !== teamOf(event.player)) {
    return true;
  }
  event.player.getInventory().deleteNumber(ids().logs, 1);
  Game.current.stateOf(team).storeLogs = Math.min(Common.STORE_LOGS, Game.current.stateOf(team).storeLogs + 1);
  return true;
}

/** One generic item-on-object entry point; every station checks its own cache tile. */
function itemOnObject(event) {
  if (!inGame(event.player)) return false;
  const table = data();
  const tile = at(event);
  const hopper = table.hopperByTile.get(tile);
  if (hopper) return useOnHopper(event, hopper); // sets handled itself
  const boiler = table.boilerByTile.get(tile);
  if (boiler) { event.handled = true; return useOnBoiler(event, boiler); }
  const kettle = table.kettle.get(tile);
  if (kettle) { event.handled = true; return useOnKettle(event, kettle); }
  const pump = table.pump.get(tile);
  if (pump) return useOnPump(event, pump); // sets handled itself: own team's buckets go on to WaterSources
  const store = table.logStore.get(tile);
  if (store) { event.handled = true; return useOnLogStore(event, store); }
  if (Common.SWEETGRUB_MOUNDS.has(tile)) { event.handled = true; return useOnMound(event); }
  if (Common.BITTERNUT_TREES.has(tile)) { event.handled = true; return useOnBitternutTree(event); }
  if (Common.WATERING_HOLE.z === 0 && insideWateringHole(event.location) && event.itemId === ids().bucket) {
    event.handled = true; fillBucket(event); return true;
  }
  return false;
}

function insideWateringHole(location) {
  const hole = Common.WATERING_HOLE;
  const x = location.x ?? location.getX();
  const y = location.y ?? location.getY();
  return (location.z ?? location.getZ()) === hole.z && x >= hole.minX && x <= hole.maxX && y >= hole.minY && y <= hole.maxY;
}

function takeLog({ player, location }) {
  if (!inGame(player)) return false;
  const team = data().logStore.get(Common.key(location));
  if (!team) return false;
  if (team !== teamOf(player)) { return true; }
  const state = Game.current.stateOf(team);
  if (state.storeLogs <= 0) { return true; }
  if (player.getInventory().getFreeSlots() < 1) { return true; }
  state.storeLogs--;
  player.getInventory().addItem(new Common.core.Item(ids().logs, 1));
  return true;
}

function takeTool({ player, location }) {
  if (!inGame(player)) return false;
  const team = data().tools.get(Common.key(location));
  if (!team) return false;
  if (team !== teamOf(player)) { return true; }
  const table = ids();
  const supplied = [table.bucket, table.bowl, table.knife, table.tinderbox, table.axe, table.meat, table.torch];
  const inventory = player.getInventory();
  for (const id of supplied) {
    if (inventory.contains(id) || inventory.getFreeSlots() < 1) continue;
    inventory.addItem(new Common.core.Item(id, 1));
  }
  return true;
}

function pickFlowers({ player, location }) {
  const colour = data().flowers.get(Common.key(location));
  if (!colour) return false;
  const team = teamOf(player);
  if (!team) return false;
  if (team !== colour) { return true; }
  const itemId = colour === "red" ? ids().redFlowers : ids().blueFlowers;
  const inventory = player.getInventory();
  if (inventory.getAmount(itemId) >= Common.MAX_FLOWERS) {
    return true;
  }
  if (inventory.getFreeSlots() < 1) { return true; }
  inventory.addItem(new Common.core.Item(itemId, 1));
  return true;
}

function chopTree(event, tiles, logId) {
  if (!inGame(event.player) || !tiles.has(at(event))) return false;
  Common.api.emitCustomEvent("woodcutting:chop", { player: event.player, object: event.object, logId, handled: false });
  return true;
}

function cutScrapey(event) {
  return chopTree(event, Common.SCRAPEY_TREES, ids().scrapeyLogs);
}

function cutJungle(event) {
  return chopTree(event, Common.JUNGLE_TREES, ids().logs);
}

function validateChopping(request) {
  const tile = Common.key(request.object.getLocation());
  if ((Common.SCRAPEY_TREES.has(tile) || Common.JUNGLE_TREES.has(tile)) && !inGame(request.player)) request.allow = false;
}

function knifeOnLogs(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const table = ids();
  if (!((usedItemId === table.knife && usedWithItemId === table.scrapeyLogs)
    || (usedItemId === table.scrapeyLogs && usedWithItemId === table.knife))) return false;
  event.handled = true;
  player.getInventory().deleteNumber(table.scrapeyLogs, 1);
  player.getInventory().addItem(new Common.core.Item(table.bark, 1));
  player.getSkillManager().addExperiences(Common.core.Skill.FLETCHING, 50);
  return true;
}

function dyeMonkey(event) {
  const { player, usedItemId, usedWithItemId } = event;
  const table = ids();
  const bowl = usedItemId === table.redWater || usedItemId === table.blueWater ? usedItemId
    : usedWithItemId === table.redWater || usedWithItemId === table.blueWater ? usedWithItemId : null;
  const monkey = usedItemId === table.monkey ? usedItemId : usedWithItemId === table.monkey ? usedWithItemId : null;
  if (!bowl || !monkey) return false;
  const team = teamOf(player);
  if (!team) return false;
  const correct = team === "red" ? table.redWater : table.blueWater;
  if (bowl !== correct) {
    return false;
  }
  event.handled = true;
  player.getInventory().deleteNumber(table.monkey, 1);
  player.getInventory().deleteNumber(bowl, 1);
  player.getInventory().addItem(new Common.core.Item(table.bowl, 1));
  player.getInventory().addItem(new Common.core.Item(team === "red" ? table.redMonkey : table.blueMonkey, 1));
  return true;
}

function catchMonkey({ player, npc }) {
  const game = Game.current;
  if (!game || !npc) return false;
  if (!game.teams.has(player)) return false;
  return game.catchMonkey(player, npc);
}

function waitingDoor({ player, location }) {
  const tile = Common.key(location);
  for (const team of Common.TEAMS) {
    if (Common.WAITING[team].door === tile) {
      if (Lobby.inQueue(player) || Common.inWaiting(player.getLocation(), team)) Lobby.leaveWaiting(player);
      return true;
    }
  }
  return false;
}

/** Leads anybody out, also somebody who stands in the arena without a place in the round. */
function exitPortal({ player, location }) {
  const tile = Common.key(location);
  if (tile !== "3800,2953,0" && tile !== "3829,2997,0") return false;
  Game.gameOf(player)?.left(player);
  player.moveTo(Common.toLocation(Common.LOBBY_RETURN));
  return true;
}

/**
 * The guides lying about the island are display copies: a Take gives the real guide with human_pickupfloor and synth 2582 at
 * delay 30, and the copy stays (recording 1849 ticks 432-434).
 */
const GUIDE_PICKUP_ANIMATION = 827;
const GUIDE_PICKUP_SOUND = 2582;
const GUIDE_PICKUP_SOUND_DELAY = 30;
/** The pickup animation takes this long, as the Brine Rat Cavern's rope does: a second Take inside it is not acted on. */
const GUIDE_PICKUP_TICKS = 2;
const takingGuide = new Set();

function isDisplayGuide(groundItem) {
  return groundItem?.isStaticSpawn?.() === true && groundItem.getItem().getId() === Common.core.ItemIdentifiers.BREWIN_GUIDE_2;
}

function takeGuide(event) {
  const { player, groundItem } = event;
  if (event.handled || !isDisplayGuide(groundItem)) return;
  event.handled = true;
  if (takingGuide.has(player)) return;
  const inventory = player.getInventory();
  if (inventory.getFreeSlots() <= 0) {
    inventory.full();
    return;
  }
  player.performAnimation(new Common.core.Animation(GUIDE_PICKUP_ANIMATION));
  inventory.addItem(new Common.core.Item(Common.core.ItemIdentifiers.BREWIN_GUIDE, 1));
  player.getPacketSender().sendSound(GUIDE_PICKUP_SOUND, 1, GUIDE_PICKUP_SOUND_DELAY);
  takingGuide.add(player);
  Common.later(GUIDE_PICKUP_TICKS, () => takingGuide.delete(player));
}

/** Telekinetic Grab would take the copy itself, which live stopped in 2022 (Wiki); no source has a line for it. */
function refuseTelegrab(request) {
  if (isDisplayGuide(request.groundItem) || Game.onBelt(request.groundItem)) request.allow = false;
}

function attachStations(api) {
  api.onItemOnObject(itemOnObject, { noted: false });
  api.onItemOnItem(knifeOnLogs, { noted: false });
  api.onItemOnItem(dyeMonkey, { noted: false });
  api.onObjectInteraction("Log Store", { "Take-Log": takeLog });
  api.onObjectInteraction("Workbench", { "Take-Tool": takeTool });
  api.onObjectInteraction("Red flowers", { Pick: pickFlowers });
  api.onObjectInteraction("Blue flowers", { Pick: pickFlowers });
  api.onObjectInteraction("Scrapey Tree", { "Cut-Down": cutScrapey });
  api.onObjectInteraction("Jungle tree", { "Cut-Down": cutJungle });
  api.onObjectInteraction("Waiting Room Door", { Open: waitingDoor });
  api.onObjectInteraction("Portal", { Exit: exitPortal });
  api.onNpcInteraction("Monkey", { Catch: catchMonkey });
  api.onGroundItemPickup(Game.pickupRum);
  api.onGroundItemPickup(takeGuide);
  api.onCustomEvent("magic:can-telekinetic-grab", refuseTelegrab);
  api.onCustomEvent("agent:advance-time", Game.advanceTime);
  api.onCustomEvent("price-checker:logout", ({ player }) => {
    if (Game.gameOf(player)) Game.clearItems(player);
  });
  // Before a death sorts the player's items: the game's are not kept, dropped or put in a grave.
  api.onPlayerBeforeDeath(({ player }) => {
    if (Game.gameOf(player)) Game.clearItems(player);
  });
  api.onCustomEvent("woodcutting:validate-tree", validateChopping);
}

module.exports = { attachStations, data, itemOnObject, takeLog, takeTool, pickFlowers };
