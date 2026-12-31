"use strict";

// Vespula: the portal behind her shot over her head, for it shows from nowhere but beside her and beneath; with it down she is, too.

const { from, keepUp } = require("../raid/Stage.BotScripts");
const { engage, living } = require("./Room.BotScripts");

/** Less than the blows from there are worth, or nobody would go. */
const DRAIN_COST = 0.5;
const STING_COST = 1.5;
const UNDER_COST = 4;

function turn(stage) {
  const { room, npcs } = stage;
  const portal = living(stage, [room.portal])[0] ?? null;
  const her = npcs.find(({ id }) => room.forms.includes(id));
  keepUp(stage, { protect: "ranged", style: "ranged", target: portal?.id });
  engage(stage, { target: portal, style: "ranged", harm: (_, x, y) => (portal && from({ x, y }, portal) <= room.drains ? DRAIN_COST : 0) + (her ? [UNDER_COST, STING_COST][from({ x, y }, her)] ?? 0 : 0) });
}

module.exports = { turn };
