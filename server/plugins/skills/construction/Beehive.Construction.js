"use strict";

const { api, Animation, CountdownTask, Graphic, HitDamage, HitMask, PluginManager, TaskManager, World } = require("./Core.Construction");
const Ids = require("./Ids.Construction");
const Instance = require("./Instance.Construction");

// Forestry POH beehives. rsprox.net 2822 (rev 230, world 367, activity `-`, 9 Apr 2025):
// tick 459 Release-bees on forestry_poh_beehive01_rot2 (47481): "You release the bees...",
// seq human_pickuptable 832, NPC forestry_poh_bees 9504 on the player's tile, sound_area 3046
// range 3. Ticks 464 and 469: seq human_unarmedblock 424, spotanim forestry_poh_bees_attack
// 2370, hit 0, overheads "Not the bees!" then "Ouch, that stings!", synth 7529. First swarm
// deleted tick 509 (~50 ticks). Tick 534 Release while bees out: "The bees are still at
// large. Return them to their hive?" / "Return the bees.|Leave the bees to roam." Tick 589
// Return: "You guide the bees back to their hive.", human_pickuptable, NPC deleted, sound
// 3046. Examine tick 603: "These bees don't look very happy." (cache examine). Wiki Agitated
// bees also lists "Aah!", which 2822 did not say. Building mode and guest Release are
// uncaptured.
const HIVE_KEYS = new Set(["BEEHIVE_STYLE_1", "BEEHIVE_STYLE_2"]);
const BEES = Ids.npc("forestry_poh_bees");
const RELEASE_ANIMATION = new Animation(Ids.seq("human_pickuptable"));
const BLOCK_ANIMATION = new Animation(Ids.seq("human_unarmedblock"));
const STING_GRAPHIC = new Graphic(Ids.spotanim("forestry_poh_bees_attack"));
const RELEASE_SOUND = 3046;
const STING_SOUND = 7529;
const RELEASE_MESSAGE = "You release the bees...";
const RETURN_PROMPT = "The bees are still at large. Return them to their hive?";
const RETURN_MESSAGE = "You guide the bees back to their hive.";
const STING_LINES = ["Not the bees!", "Ouch, that stings!"];
const SWARM_TICKS = 50;
const STING_GAP = 5;
// 2822: across four swarms, every one-tile crawl stayed within 4 tiles of the tile the swarm
// spawned on in that room (ticks 459-486 reached 4). Jumps of 5 or more tiles happen as the
// player changes rooms, so they are not a roam. The spawn uses that observed distance.
const WANDER_RADIUS = 4;

/** house -> { npc, until, nextSting: WeakMap } */
const swarms = new WeakMap();

function furnitureAt(event) {
  const house = event.player.getPrivateArea();
  if (!(house instanceof Instance.PlayerHouseInstance)) return null;
  return { house, furniture: house.getFurnitureAt(event.location, event.objectId, event.object?.getType() ?? 10) };
}

function liveSwarm(house) {
  const swarm = swarms.get(house);
  if (!swarm) return null;
  if (!swarm.npc?.isRegistered() || swarm.until <= World.getProcessCycle()) {
    despawn(house);
    return null;
  }
  return swarm;
}

function despawn(house) {
  const swarm = swarms.get(house);
  swarms.delete(house);
  const npc = swarm?.npc;
  if (npc?.isRegistered()) {
    house.leave(npc, false);
    PluginManager.removeNpc(npc);
  }
}

function spawnBees(player, house) {
  despawn(house);
  const at = player.getLocation();
  const npc = PluginManager.spawnNpc({ id: BEES, x: at.getX(), y: at.getY(), z: at.getZ(), wanderRadius: WANDER_RADIUS });
  if (!npc) return;
  npc.__skipDefaultRespawn = true;
  house.enter(npc);
  swarms.set(house, { npc, until: World.getProcessCycle() + SWARM_TICKS, nextSting: new WeakMap() });
  TaskManager.submit(new CountdownTask({}, SWARM_TICKS, () => {
    const swarm = swarms.get(house);
    if (swarm?.npc === npc) despawn(house);
  }));
}

function playRelease(player) {
  player.performAnimation(RELEASE_ANIMATION);
  const at = player.getLocation();
  for (const occupant of player.getPrivateArea()?.getPlayers?.() ?? [player]) {
    occupant.getPacketSender().sendAreaSound(RELEASE_SOUND, at.getX(), at.getY(), at.getZ(), 1, 0, 3);
  }
}

function releaseBees(event) {
  const found = furnitureAt(event);
  if (!found || !HIVE_KEYS.has(found.furniture?.buildableKey)) return false;
  const { player } = event;
  const { house } = found;
  if (liveSwarm(house)) {
    api.sendMultiChatboxPrompt(player, RETURN_PROMPT,
      "Return the bees.", () => returnBees(player, house),
      "Leave the bees to roam.", () => {});
    return true;
  }
  player.sendMessage(RELEASE_MESSAGE);
  playRelease(player);
  spawnBees(player, house);
  return true;
}

function returnBees(player, house) {
  if (player.getPrivateArea() !== house) return;
  player.sendMessage(RETURN_MESSAGE);
  playRelease(player);
  despawn(house);
}

function adjacent(a, b) {
  return a.getZ() === b.getZ() && Math.max(Math.abs(a.getX() - b.getX()), Math.abs(a.getY() - b.getY())) <= 1;
}

function processOccupant(player, house) {
  const swarm = liveSwarm(house);
  if (!swarm) return;
  const beesAt = swarm.npc.getLocation();
  if (!adjacent(player.getLocation(), beesAt)) return;
  const now = World.getProcessCycle();
  if ((swarm.nextSting.get(player) ?? 0) > now) return;
  swarm.nextSting.set(player, now + STING_GAP);
  player.performAnimation(BLOCK_ANIMATION);
  player.performGraphic(STING_GRAPHIC);
  player.forceChat(STING_LINES[Math.floor(Math.random() * STING_LINES.length)]);
  player.getPacketSender().sendSound(STING_SOUND, 0, 0);
  player.getCombat().getHitQueue().addPendingDamage([new HitDamage(0, HitMask.RED)]);
}

function leftHouse(house) {
  if ([...house.getPlayers()].length === 0) despawn(house);
}

Object.assign(module.exports, { releaseBees, processOccupant, leftHouse, BEES, RELEASE_MESSAGE, RETURN_MESSAGE });
