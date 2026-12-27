"use strict";

// The vanguards: each with what it is worst against, and always the healthiest of them, for they mend when they are too far apart.

const { from, keepUp } = require("../raid/Stage.BotScripts");
const { engage, living } = require("./Room.BotScripts");

/** So much more of its health another must have left before it changes over. */
const EVEN_RATIO = 0.06;
const SHELL_COST = 10;
/** They come up for whoever is this near, whichever way their room is turned. */
const WAKE_TILES = 3;

function turn(stage) {
  const { room, known, me, npcs } = stage;
  const all = living(stage, Object.keys(room.forms).map(Number));
  // A health bar is only up for a while after a blow: the last it showed is what is left.
  known.left ??= new Map();
  for (const one of npcs.filter(({ id }) => id === room.shell || room.forms[id])) if (one.maxHitpoints > 0 && one.hitpoints < one.maxHitpoints) known.left.set(one.index, one.hitpoints / one.maxHitpoints);
  for (const one of npcs) if (one.animation === room.mends) known.left.delete(one.index);
  const left = (one) => known.left.get(one.index) ?? 1;
  const healthiest = [...all].sort((a, b) => left(b) - left(a) || a.index - b.index)[0] ?? null;
  const current = all.find(({ index }) => index === known.quarry);
  const target = current && left(healthiest) - left(current) < EVEN_RATIO ? current : healthiest;
  known.quarry = target?.index;
  const style = target ? room.forms[target.id].weak : "ranged";
  // The melee one follows whoever it is after; the other two throw at a tile.
  const beside = all.find((one) => room.forms[one.id].strikes === "melee" && from(me, one) <= 2);
  const other = all.filter((one) => room.forms[one.id].strikes !== "melee" && one.interactingPlayer && one.interactingIndex === me.index)[0] ?? all.find((one) => room.forms[one.id].strikes !== "melee");
  keepUp(stage, { protect: beside ? "melee" : other ? room.forms[other.id].strikes : null, style, target: target?.id });
  const shells = npcs.filter(({ id }) => id === room.shell);
  // Nobody comes up before somebody is near them.
  const buried = npcs.find(({ id }) => id === room.buried);
  engage(stage, {
    target, style, harm: (_, x, y) => shells.reduce((sum, one) => (from({ x, y }, one) <= 1 ? sum + SHELL_COST : sum), 0),
    far: target ? undefined : (x, y) => (buried ? Math.max(0, from({ x, y }, buried) - WAKE_TILES) : 0),
  });
}

module.exports = { turn };
