"use strict";

// Sotetseg: the whole team on one tile, out of reach of its horns, so that the great ball is everyone's to share; each prays against the
// ball that is on its way to it. Whoever it sends to the shadow realm takes the portal back, and the others wait for that beside the maze.

const { act, from, keepUp, CYCLES_PER_TICK } = require("../raid/Stage.BotScripts");

/** A maze is on its way from his cry to its tiles; so long after it goes the floor is clear again. */
const FLOOR_SIGHT = 1;

/** The style of the ball that gets to the player first, of those a prayer clicked now is in time for. */
function incoming({ balls }, { projectiles, me, tick }) {
  const lands = ({ speed, tick: thrown }) => thrown + Math.ceil(speed / CYCLES_PER_TICK);
  const mine = projectiles.filter((ball) => balls[ball.id] && ball.target?.player && ball.target.index === me.index && lands(ball) > tick).sort((a, b) => lands(a) - lands(b));
  return mine.length ? balls[mine[0].id] : "magic";
}

function turn(stage) {
  const { room, npcs, me, write, locs, fight, visit, tick } = stage;
  if (me.z === room.realm.z) {
    keepUp(stage, { protect: null });
    const portal = locs.find(({ id }) => id === room.portal);
    if (portal && fight.clickDue(visit, "portal", tick)) write.interactLoc(portal.x, portal.y, portal.id, "Enter");
    else if (!portal && fight.clickDue(visit, "stride", tick)) write.walk(me.x, Math.min(room.realm.maxY, me.y + 10), true);
    return;
  }
  const sotetseg = npcs.find(({ id }) => id === room.fighting);
  keepUp(stage, { protect: incoming(room, stage), style: "ranged", target: sotetseg?.id });
  const [x, y] = room.stack;
  // The maze is on the floor: nobody moves until whoever is in it has found the way out.
  if (npcs.some(({ id }) => id === room.waiting) || locs.filter(({ id }) => id === room.dark).length > FLOOR_SIGHT) return;
  act(stage, { target: sotetseg ?? null, style: "ranged", floor: room.floor, far: (tx, ty) => from({ x: tx, y: ty }, { x, y, size: 1 }) });
}

module.exports = { turn, incoming };
