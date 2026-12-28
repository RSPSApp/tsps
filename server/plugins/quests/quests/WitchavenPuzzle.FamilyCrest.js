"use strict";

const LEVERS_ATTRIBUTE = "family-crest:witchaven-levers";
const UNLOCKED_ATTRIBUTE = "family-crest:perfect-gold-unlocked";
const LEVER_SOUND_ID = 2400; // Witchaven lever, retail capture 242/912170.
const { ignoreInputNow, ignoreInputWhenDue, isDelayed } = require("../../objects/ArriveDelay");
const leverObjects = new WeakMap();
let api;
let core;
let levers;
let doors;

function leverBits(player) {
  return Number(player.getAttribute(LEVERS_ATTRIBUTE)) & 7;
}

function clearLevers({ player }) {
  for (const object of leverObjects.get(player) ?? []) {
    core.ObjectManager.deregister(object, true);
    const lever = levers.find((entry) => entry.up === object.getId());
    const base = core.MapObjects.get(lever.down, object.getLocation(), null);
    if (base) player.getPacketSender().sendObject(base);
  }
  leverObjects.delete(player);
}

function showLevers({ player }) {
  const here = player.getLocation();
  if (here.getZ() !== 0 || here.getX() < 2660 || here.getX() > 2780 || here.getY() < 9620 || here.getY() > 9770) return;
  clearLevers({ player });
  const shown = [];
  for (const lever of levers) {
    if ((leverBits(player) & lever.bit) === 0) continue;
    const at = new core.Location(lever.x, lever.y, 0);
    const base = core.MapObjects.get(lever.down, at, null);
    if (!base) continue;
    const object = new core.GameObject(lever.up, at, base.getType(), base.getFace(), null).setOwner(player);
    core.ObjectManager.register(object, true);
    shown.push(object);
  }
  leverObjects.set(player, shown);
}

/** Gone from the lever, though still on its tile: logged out, dead, or on the way out with a teleport or a forced move. */
const taken = (player) => !player.isRegistered() || player.isDyingReturn() || player.getHitpoints() <= 0
  || player.isTeleportingReturn() || player.getForceMovement() != null;

/**
 * Live faces the lever on the tick the pull acts and turns it on the next, for a player who stood on its tile (8a4df274
 * t1480-1482, t1508-1510, 4e067f43 t3220-3222, t3248-3250) as for one who walked up (8a4df274 t1401-1403, 4e067f43
 * t3140-3142). Input on the tick it turns is ignored, as on that of any delayed op (objects/ArriveDelay.js), and on no other: a
 * pull that comes to nothing holds nothing up. Live answers a click on the lever as it no longer stands with nothing
 * (8a4df274 t1483, t1511).
 */
function pullLever(event) {
  const { player, objectId } = event;
  const lever = levers.find((entry) => (entry.down === objectId || entry.up === objectId)
    && event.location.x === entry.x && event.location.y === entry.y && event.location.z === 0);
  // Not a Witchaven lever: leave it to its owner (an option hook's undefined counts as handled).
  if (!lever) return false;
  event.handled = true;
  const stands = () => ((leverBits(player) & lever.bit) !== 0 ? lever.up : lever.down) === objectId;
  if (isDelayed(core, player) || taken(player) || !stands()) return true;
  const start = player.getLocation().clone(), serial = player.getTeleportSerial(), area = player.getPrivateArea();
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      this.stop();
      if (taken(player) || !player.getLocation().equals(start) || player.getTeleportSerial() !== serial || player.getPrivateArea() !== area) return;
      if (!stands()) return;
      ignoreInputNow(core, player);
      turnLever(player, lever);
    }
  })(1));
  return true;
}

function turnLever(player, lever) {
  const bits = leverBits(player) ^ lever.bit;
  player.setAttribute(LEVERS_ATTRIBUTE, bits);
  // The permanent unlock is the final arrangement in the Wiki's six-pull solution.
  if ((bits & 6) === 4) player.setAttribute(UNLOCKED_ATTRIBUTE, true);
  const direction = (bits & lever.bit) !== 0 ? "up" : "down";
  const sequence = core.CacheDefinitions.getSeqId(`macro_lever_switch_${direction}`);
  if (sequence != null) player.performAnimation(new core.Animation(sequence));
  core.Sounds.sendSound(player, new core.Sound(LEVER_SOUND_ID, 1, 0, 0));
  player.sendMessage(`The lever is now ${direction}.`);
  showLevers({ player });
}

function guardDoor(event) {
  if (event.handled || !doors.has(event.objectId)) return;
  const bits = leverBits(event.player);
  const outer = (bits & 1) !== 0;
  const south = (bits & 2) !== 0;
  const inner = (bits & 4) !== 0;
  const { ObjectIdentifiers: O } = core;
  // Cache gamevals encode the conditions: h2, h2i2, g2h1, i2h1 and h2g1.
  const allowed = new Map([
    [O.DOOR_73, south],
    [O.DOOR_74, south && inner],
    [O.DOOR_75, outer && !south],
    [O.DOOR_76, event.player.getLocation().getX() >= 2728
      || event.player.getAttribute(UNLOCKED_ATTRIBUTE) === true || inner && !south],
    [O.DOOR_77, south && !outer],
  ]);
  if (allowed.get(event.objectId)) return;
  event.handled = true;
  // Live: "This door is locked." (local recording 1002252 ticks 1214, 1244, 1276, 1323).
  event.player.sendMessage("This door is locked.");
}

function attach(registry) {
  api = registry;
  core = api.core;
  const { ObjectIdentifiers: O } = core;
  levers = [
    { down: O.LEVER_11, up: O.LEVER_12, x: 2722, y: 9710, bit: 1 },
    { down: O.LEVER_13, up: O.LEVER_14, x: 2724, y: 9669, bit: 2 },
    { down: O.LEVER_15, up: O.LEVER_16, x: 2722, y: 9718, bit: 4 },
  ];
  doors = new Set([O.DOOR_73, O.DOOR_74, O.DOOR_75, O.DOOR_76, O.DOOR_77]);
  api.persistAttribute(LEVERS_ATTRIBUTE, 0);
  api.persistAttribute(UNLOCKED_ATTRIBUTE, false);
  ignoreInputWhenDue(api);
  api.onObjectInteraction("Lever", { Pull: pullLever });
  api.onCustomEvent("door:toggle", guardDoor);
  api.onPlayerMapSquareChange(showLevers);
  api.onCustomEvent("player:bootstrap-complete", showLevers);
  api.onPlayerLogout(clearLevers);
}

module.exports = { attach };
