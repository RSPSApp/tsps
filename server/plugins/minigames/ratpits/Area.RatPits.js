/**
 * The four underground Rat Pits rooms.
 *
 * The rooms are ordinary world areas (no instancing): entering one gives the player the
 * "Challenge" player option (slot 4, as the other social minigames do), and leaving clears
 * it. Challenge eligibility itself is checked again when the option is used.
 */
const Common = require("./Common.RatPits");

let core;
let onEnter;
let onLeave;

function createArea() {
  return new (class RatPitsArea extends core.Area {
    postEnter(character) {
      if (!character?.isPlayer?.()) return;
      if (!Common.closedLine(character)) character.getPacketSender?.().sendPlayerOption(Common.CHALLENGE_OPTION_SLOT, "Challenge", false);
      onEnter?.(character);
    }

    postLeave(character, logout) {
      if (!character?.isPlayer?.()) return;
      if (!logout && character.isRegistered?.() !== false) {
        character.getPacketSender?.().sendPlayerOption(Common.CHALLENGE_OPTION_SLOT, "", false);
      }
      onLeave?.(character, logout);
    }
  })(Common.PITS.map((pit) => new core.Boundary(
    pit.boundary.minX, pit.boundary.maxX, pit.boundary.minY, pit.boundary.maxY, pit.boundary.z
  )));
}

function attach(api, hooks = {}) {
  core = api.core;
  onEnter = hooks.onEnter;
  onLeave = hooks.onLeave;
  const area = createArea();
  api.registerArea(area);
  return area;
}

module.exports = { attach, createArea };
