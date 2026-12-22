"use strict";

// Bot script: walk to a tile (doors and gates on the way are opened), then end.
const walkTo = {
  id: "walk_to",
  name: "Walk to a tile",
  description: "Walks to a tile, opening doors and gates on the way, and ends there.",
  params: {
    tile: { type: "tile", label: "Destination (x y plane)", required: true },
    tolerance: { type: "number", label: "Tiles from the destination that count", default: 2, min: 0, max: 20 },
    run: { type: "boolean", label: "Run", default: true },
  },
  async run({ sdk, params, log }) {
    // The tile's plane too: walkTo's route planner takes the stairs and ladders to another floor (without it the walk stayed on the
    // floor it started on).
    const result = await sdk.client.actions.walkTo(params.tile.x, params.tile.y, params.tolerance, { run: params.run, z: params.tile.z });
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
  description: "Bot script that walks a bot to a tile.",
  script: walkTo,
  register(api) {
    api.onCustomEvent("sdk:collect-scripts", registerScript);
  },
};
