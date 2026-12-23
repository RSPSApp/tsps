"use strict";

const { api, Animation, GameObject, Location } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Estate = require("./Estate.Construction");
const House = require("./House.Construction");
const Dungeon = require("./Dungeon.Construction");

// The throne room lever (rsprox captures): Pull plays human_pull_lever and works the room's
// floor trap on guests standing on it. The trapdoor drops them into the oubliette below
// ("The trapdoor opens!"); a cage holds them while the owner picks what to do ("Release|Cancel"
// for the steel cage, "Release|Drop into oubliette|Expel from house" for the magic cages). The
// second op opens "Challenge mode|PvP challenge mode" while both are off, and ends the active
// mode on the next click (rsprox.net 2877 ticks 183-186 and 470-471, 2860 ticks 128-143).
const PULL_LEVER = Ids.seq("human_pull_lever");
const CHALLENGE_SOUND = 2400;
const FLOOR_TRAPS = {
  TRAP_TRAPDOOR: { trapdoor: true },
  STEEL_CAGE_TRAP: { cage: Ids.loc("poh_cage_throneroom"), options: ["Release", "Cancel"] },
  LESSER_MAGIC_CAGE: { cage: Ids.loc("poh_magic_cage_lesser"), options: ["Release", "Drop into oubliette", "Expel from house"] },
  GREATER_MAGIC_CAGE: { cage: Ids.loc("poh_magic_cage_greater"), options: ["Release", "Drop into oubliette", "Expel from house"] },
};
const OUBLIETTE = "OUBLIETTE";

/** house -> { cage: GameObject, prisoners: Player[] } */
const caged = new WeakMap();

function lever(event) {
  const house = House.houseFor(event.player);
  const furniture = house?.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10);
  if (!furniture || !furniture.buildableKey.endsWith("_LEVER")) return null;
  return { house, room: house.getRoomPositionAt(event.location) };
}

function pull(event) {
  const found = lever(event);
  if (!found) return false;
  const { house, room } = found;
  const player = event.player;
  if (house.owner !== player) {
    player.sendMessage("Only the owner of the house can pull the lever.");
    return true;
  }
  player.performAnimation(new Animation(PULL_LEVER));
  const floor = house.furnitureEntries().filter(entry => sameRoom(entry.position, room) && entry.furniture.hotspotKey === "FLOOR_SPACE");
  const trap = FLOOR_TRAPS[floor[0]?.furniture.buildableKey];
  if (!trap) {
    player.sendMessage("There is no fiendish mechanism for the lever to activate.");
    return true;
  }
  const held = caged.get(house);
  if (held) return ownerChoice(player, house, room, trap, held), true;
  const victims = house.getPlayers().filter(other => other !== player && floor.some(entry => entry.location.equals(other.getLocation())));
  if (trap.trapdoor) {
    player.sendMessage("The trapdoor opens!");
    if (!dropAll(house, room, victims)) player.sendMessage("You must build an oubliette below your throne room for the trapdoor to function.");
    return true;
  }
  if (!victims.length) return true;
  const corner = floor.map(entry => entry.location).sort((a, b) => a.getX() - b.getX() || a.getY() - b.getY())[0];
  const cage = new GameObject(trap.cage, corner, 10, 0, house);
  house.addExtraObject(cage);
  for (const victim of victims) victim.getMovementQueue().setBlockMovement(true).reset();
  const prisoners = { cage, prisoners: victims };
  caged.set(house, prisoners);
  ownerChoice(player, house, room, trap, prisoners);
  return true;
}

function ownerChoice(player, house, room, trap, held) {
  api.sendMultiChatboxPrompt(player, "Select an option", ...trap.options.flatMap(option => [option, () => {
    if (option === "Cancel") return;
    const prisoners = held.prisoners.filter(prisoner => prisoner.getPrivateArea() === house);
    release(house, held);
    if (option === "Drop into oubliette" && !dropAll(house, room, prisoners)) {
      player.sendMessage("You must build an oubliette below your throne room for the trapdoor to function.");
    } else if (option === "Expel from house") {
      for (const prisoner of prisoners) house.exitHouse(prisoner, Estate.houseExit(house.save));
    }
  }]));
}

function release(house, held) {
  caged.delete(house);
  house.removeExtraObject(held.cage);
  for (const prisoner of held.prisoners) prisoner.getMovementQueue().setBlockMovement(false);
}

/** Drops players straight down into the oubliette under the throne room; false when there is none. */
function dropAll(house, room, players) {
  const below = house.getRoom({ ...room, plane: room.plane - 1 });
  if (room.plane === 0 || below?.roomKey !== OUBLIETTE) return false;
  for (const victim of players) {
    const at = victim.getLocation();
    victim.moveTo(new Location(at.getX(), at.getY(), at.getZ() - 1));
    victim.sendMessage("You fall into the oubliette!");
  }
  return true;
}

function challengeMode(event) {
  const found = lever(event);
  if (!found) return false;
  const { house } = found;
  const player = event.player;
  if (house.owner !== player) return player.sendMessage("Only the owner of the house can pull the lever."), true;
  if (Dungeon.inChallengeMode(house)) return endChallenge(house, player), true;
  api.sendMultiChatboxPrompt(player, "Select an option",
    "Challenge mode", () => startChallenge(house, player, false),
    "PvP challenge mode", () => startChallenge(house, player, true));
  return true;
}

function startChallenge(house, player, pvp) {
  if (house.owner !== player || house.isDestroyed?.() || Dungeon.inChallengeMode(house)) return;
  pullChallengeLever(house, player);
  Dungeon.setChallengeMode(house, true, pvp);
  announceChallenge(house, pvp ? "PvP Challenge mode is on." : "Challenge mode is on.", true);
}

function endChallenge(house, player) {
  pullChallengeLever(house, player);
  Dungeon.setChallengeMode(house, false);
  announceChallenge(house, "Challenge mode has ended.", false);
}

function pullChallengeLever(house, player) {
  player.performAnimation(new Animation(PULL_LEVER));
  const at = player.getLocation();
  for (const occupant of house.getPlayers()) {
    occupant.getPacketSender().sendAreaSound(CHALLENGE_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 5);
  }
}

function announceChallenge(house, line, on) {
  // Captured (local rec 1001168, rev 230, ticks 115, 209 and 242; a guest's view; PvP line
  // rsprox.net 2860 tick 143). Ours: every occupant reads them, and an empty treasure has no
  // "Treasure:" line (not recorded). PvP with treasure is not recorded.
  const coins = on ? Dungeon.treasureCoins(house) : 0;
  for (const occupant of house.getPlayers()) {
    occupant.sendMessage(line);
    if (coins > 0) occupant.sendMessage(`Treasure: Coins x ${coins.toLocaleString("en-US")}`);
  }
}

function sameRoom(a, b) {
  return a.x === b.x && a.y === b.y && a.plane === b.plane;
}

function attachThroneRoom(api) {
  api.onObjectInteraction("Lever", { Pull: pull, "Challenge-mode": challengeMode });
}

Object.assign(module.exports, { attachThroneRoom });
