"use strict";

const { core } = require("../../core/Core.PlayerSdk");

// Same names the Doors plugin opens; a matching object whose definition still
// offers "Open" is a closed door or gate.
const DOOR_NAMES = new Set([
  "Door", "Doors", "Large door", "Castle door", "Cell Door", "Cell door",
  "Glass door", "Magic door", "Metal door", "Mind Door", "Tent door",
  "Gate", "Metal gate", "Doorway", "Curtain",
]);

/** Whether a map object of this name and shape can be a way through a wall: a door or gate, or a curtain in a doorway (a wall piece, not one hung on a wall). */
const isDoor = (name, type) => /door|gate/i.test(name) || (name === "Curtain" && type === 0);

const TOLL_OPTION = /^pay-toll\((\d+)gp\)$/i;

/** What the client was told of its variables (the packet mirror), shaped as the cache's multi-loc lookup reads them. */
function clientVars(player, World = core().World, cache = undefined) {
  const View = require("../mirror/ClientView.PlayerSdk");
  const vars = View.track(player, World).widgets.vars;
  const sender = { getVarbit: (id) => View.varbitOf(vars, id, cache), getVarp: (id) => vars.varps[id] ?? 0 };
  return { getPacketSender: () => sender };
}

/** The object as this player sees it: multi-locs (Al Kharid's toll gate) resolve per player, from the variables it was sent. */
function definitionFor(object, player, World) {
  try {
    return (player && core().ObjectDefinition.forPlayer(object.getId(), clientVars(player, World))) ?? object?.getDefinition?.();
  } catch {
    return object?.getDefinition?.();
  }
}

/**
 * The click option (1-based) that gets this player through a closed door/gate,
 * or 0. A toll gate uses its "Pay-toll(10gp)" option (its "Open" starts a guard
 * dialogue bots cannot hold).
 */
function passOption(object, player) {
  const definition = definitionFor(object, player);
  if (!definition || !DOOR_NAMES.has(definition.name)) {
    return 0;
  }
  const options = definition.getInteractions?.() ?? [];
  return options.indexOf(passName(options, definition.name)) + 1;
}

/**
 * Of a door's or gate's options, the one that gets a player through: a toll ("Pay-toll(10gp)") before "Open",
 * which on a toll gate starts a guard dialogue instead (Al Kharid lists Open first); else "Open", or "Release"
 * (gates 60760/60763 in the Lumbridge cow field), or a tent door's "Go-through" (5891, the Mountain Camp's southern tent; other
 * names with that option may ask for more than a click). undefined when it has none.
 */
function passName(options, name = "") {
  const list = (options ?? []).map((action) => String(action ?? ""));
  return list.find((action) => TOLL_OPTION.test(action)) ?? list.find((action) => /^(open|release)$/i.test(action))
    ?? (name === "Tent door" ? list.find((action) => /^go-through$/i.test(action)) : undefined);
}

// Loc id and shape -> whether any form of it is a door with a way through. Made again now and then: definitions can be edited while the server runs.
const everDoors = new Map();
const EVER_DOORS_TICKS = 500;
let everDoorsAt = -Infinity;

/** Whether a loc could be a closed door or gate for anyone: a tree or a wall is not, whatever the player's variables, so a route need not ask. */
function everADoor(id, type, { ObjectDefinition, CacheDefinitions, World }) {
  const now = World.getProcessCycle?.() ?? 0;
  if (now < everDoorsAt || now - everDoorsAt >= EVER_DOORS_TICKS) { everDoors.clear(); everDoorsAt = now; }
  const key = id * 32 + type;
  let ever = everDoors.get(key);
  if (ever === undefined) {
    const transforms = CacheDefinitions?.getObject?.(id)?.transforms ?? [];
    ever = [id, ...transforms].some((form) => {
      if (form == null || form < 0) return false;
      if (form !== id && CacheDefinitions.getObject(form)?.transforms?.length) return true; // a form with forms of its own: ask each time
      const definition = ObjectDefinition.forId(form);
      const name = definition?.getName?.() ?? "";
      return isDoor(name, type) && !!passName(definition?.getInteractions?.(), name);
    });
    everDoors.set(key, ever);
  }
  return ever;
}

/** Whether the object is a closed door or gate this player can get through. */
function isClosedDoor(object, player) {
  return passOption(object, player) > 0;
}

module.exports = { DOOR_NAMES, isDoor, TOLL_OPTION, clientVars, definitionFor, passOption, passName, everADoor, isClosedDoor };
