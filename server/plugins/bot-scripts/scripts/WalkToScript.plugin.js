"use strict";

// Player script: walk to a tile (doors and gates on the way are opened), then end.
const walkTo = {
  id: "walk_to",
  group: "world",
  name: "Walk to a tile",
  description: "Walks to a tile, opening doors and gates on the way, and ends there.",
  params: {
    tile: { type: "tile", label: "Destination (x y plane)", required: true },
    tolerance: { type: "number", label: "Tiles from the destination that count", default: 2, min: 0, max: 20 },
    run: { type: "boolean", label: "Run", default: true },
  },
  async run({ actions, params, log }) {
    const result = await actions.walkTo(params.tile.x, params.tile.y, params.tolerance, { run: params.run });
    log(result.message);
    if (!result.success) throw new Error(result.message);
    return result;
  },
};

function registerScript(event) {
  event.register(walkTo);
}

module.exports = {
  name: "WalkToScript",
  description: "Player script that walks a bot to a tile.",
  script: walkTo,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
