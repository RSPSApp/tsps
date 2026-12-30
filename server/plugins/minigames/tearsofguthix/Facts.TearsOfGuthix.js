"use strict";

/** What a player knows of the Tears of Guthix, for sdk.data.server.bossFight("Tears of Guthix"): how Juna lets them in and what runs down her walls. */

const { BLUE, GREEN, NONE, STREAM_TICKS, WALLS, DECORATIONS } = require("./Streams.TearsOfGuthix");

function factsOf({ outside, cave: [minX, maxX, minY, maxY], plane, countdown, tears }) {
  const drawn = (colour) => Object.values(DECORATIONS).map((side) => side[colour]);
  return {
    npc: "Tears of Guthix",
    entrance: { object: "Juna", option: "Story", tile: [...outside, plane] },
    cave: { minX, maxX, minY, maxY, z: plane },
    wall: { object: "Weeping wall", option: "Collect-from", tiles: WALLS.map(({ x, y }) => [x, y, plane]) },
    // What hangs on a wall by its colour: blue tears are gained, green ones lost. A stream stays so many ticks.
    streams: { [BLUE]: drawn(BLUE), [GREEN]: drawn(GREEN), [NONE]: drawn(NONE), ticks: STREAM_TICKS },
    varbits: { countdown, tears },
    // What she says to a player who has to come back another day.
    refusals: ["not yet eligible", "new stories to tell me", "Come again"],
  };
}

module.exports = { factsOf };
