"use strict";

/**
 * Riding a stunted demonic gorilla (7098) in Kruk's form: in Glough's laboratory during Monkey Madness II, and after it
 * in the hunter area, where a maniacal monkey trap needs it.
 *
 * No recording shows it. Sources: Wiki, Maniacal monkey (Hunter): "To set a trap, mount a stunted demonic gorilla while
 * holding the Kruk monkey greegree"; Stunted demonic gorilla: "In order to leave Glough's laboratory via the passage
 * while mounted, the player must first disembark the gorilla in a holding area. However, the player may leave by
 * teleportation as normal." The cache's mm2_player_gorilla (7099, "Kruk") is the rider and the gorilla in one model.
 * Ours: the gorilla climbed on stays where it is for others, and the refusals' words.
 */

const RIDER_NPC = 7099; // mm2_player_gorilla
const GORILLA = 7098;
const HOLDING_AREA = 25369;
const CLIMB_ON = "You utilise your agile abilities and mount the gorilla."; // Transcript:Monkey Madness II
const HUNTER_AREA = Object.freeze({ minX: 2880, maxX: 2943, minY: 9088, maxY: 9151, z: 0 });

const inHunterArea = (at) => at.getZ() === HUNTER_AREA.z && at.getX() >= HUNTER_AREA.minX && at.getX() <= HUNTER_AREA.maxX
  && at.getY() >= HUNTER_AREA.minY && at.getY() <= HUNTER_AREA.maxY;

/** `ridesInLab(player)`: the quest has the player on the laboratory's gorilla, and in the laboratory. */
function attach(api, { ridesInLab, finished }) {
  const { Task, TaskManager } = api.core;
  /** Riders in the hunter area. Kept in memory only: a logout ends the ride. */
  const riders = new WeakSet();
  const watched = new WeakSet();

  function formOf(player) {
    const request = { player, form: null };
    api.emitCustomEvent("greegree:form", request);
    return request.form;
  }

  const riding = (player) => (riders.has(player) && inHunterArea(player.getLocation())) || ridesInLab(player);

  const look = (player) => api.emitCustomEvent("greegree:refresh", { player });

  /** Ends the ride however it stops: the greegree off, a teleport, a death. Not keyed to the player, as a click must not stop it. */
  function watch(player) {
    if (watched.has(player)) return;
    watched.add(player);
    TaskManager.submit(new (class extends Task {
      execute() {
        if (player.isRegistered() && formOf(player) === "kruk" && riding(player)) return;
        watched.delete(player);
        this.stop();
        end(player);
      }
    })(1, false));
  }

  function end(player) {
    riders.delete(player);
    if (player.isRegistered()) look(player);
  }

  function climbOn(player) {
    if (formOf(player) !== "kruk") {
      player.sendMessage("You need to hold the Kruk monkey greegree to climb on the gorilla.");
      return;
    }
    if (riders.has(player)) {
      player.sendMessage("You're already riding a gorilla.");
      return;
    }
    riders.add(player);
    look(player);
    player.sendMessage(CLIMB_ON);
  }

  /** A click on the gorilla or a holding area of the hunter area; true when it was one. */
  function handleNpc({ player, npc, npcId }) {
    if (npcId !== GORILLA || !finished(player) || !inHunterArea(npc.getLocation())) return false;
    climbOn(player);
    return true;
  }

  function handleObject({ player, objectId }) {
    if (objectId !== HOLDING_AREA || !inHunterArea(player.getLocation())) return false;
    if (riders.has(player)) {
      end(player);
      player.sendMessage("You dismount the stunted gorilla.");
    } else {
      player.sendMessage("You have already dismounted the gorilla."); // Transcript:Monkey Madness II, holding pen
    }
    return true;
  }

  api.onCustomEvent("greegree:look", (request) => {
    if (request.form !== "kruk" || !riding(request.player)) return;
    request.npc = RIDER_NPC;
    watch(request.player);
  });
  // "maniacal-monkey:riding" { player, riding }: whether the player may set a trap in the hunter area.
  api.onCustomEvent("maniacal-monkey:riding", (request) => {
    if (riders.has(request.player) && riding(request.player) && formOf(request.player) === "kruk") request.riding = true;
  });

  return { handleNpc, handleObject, refresh: look, ridingInHunterArea: (player) => riders.has(player) };
}

module.exports = { attach, RIDER_NPC };
