"use strict";

const { core } = require("./Core.PlayerSdk");

// Same names the Doors plugin opens; a matching object whose definition still
// offers "Open" is a closed door or gate.
const DOOR_NAMES = new Set([
  "Door", "Doors", "Large door", "Castle door", "Cell Door", "Cell door",
  "Glass door", "Magic door", "Metal door", "Mind Door", "Tent door",
  "Gate", "Metal gate", "Doorway",
]);

const TOLL_OPTION = /^pay-toll\((\d+)gp\)$/i;

/** The object as this player sees it: multi-locs (Al Kharid's toll gate) resolve per player. */
function definitionFor(object, player) {
  try {
    return (player && core().ObjectDefinition.forPlayer(object.getId(), player)) ?? object?.getDefinition?.();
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
  const tollIndex = options.findIndex((action) => TOLL_OPTION.test(String(action ?? "")));
  if (tollIndex >= 0) {
    return tollIndex + 1;
  }
  // Some gates (60760/60763 in the Lumbridge cow field) offer "Release" instead.
  const openIndex = options.findIndex((action) => /^(open|release)$/i.test(String(action ?? "")));
  return openIndex + 1;
}

/** Whether the object is a closed door or gate this player can get through. */
function isClosedDoor(object, player) {
  return passOption(object, player) > 0;
}

module.exports = { DOOR_NAMES, TOLL_OPTION, definitionFor, passOption, isClosedDoor };
