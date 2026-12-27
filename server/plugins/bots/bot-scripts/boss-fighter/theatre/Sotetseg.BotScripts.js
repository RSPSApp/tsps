"use strict";

// Sotetseg: the whole team on one tile, out of reach of its horns, so that the great ball is everyone's to share; each prays against the
// ball that is on its way to it. Whoever it sends to the shadow realm takes the portal back, and the others wait for that beside the maze.

const { act, from, inside, keepUp } = require("./Stage.BotScripts");

/** From a ball's start to its landing at the most. */
const BALL_TICKS = 8;

/** The style of the ball that gets to the player first. */
function incoming({ balls }, { projectiles, me, tick }) {
  const mine = projectiles.filter((ball) => balls[ball.id] && ball.target?.index === me.index && ball.tick + (ball.lands ?? BALL_TICKS) > tick);
  return mine.length ? balls[mine.sort((a, b) => a.tick - b.tick)[0].id] : "magic";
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
  keepUp(stage, { protect: incoming(room, stage), style: "ranged" });
  const [x, y] = room.stack;
  if (!sotetseg) {
    // The maze is on the floor, or about to be: nobody moves until it is gone.
    if (inside({ ...room.floor, maxY: room.wait[1] }, me)) return;
    return;
  }
  act(stage, { target: sotetseg, style: "ranged", floor: room.floor, far: (tx, ty) => from({ x: tx, y: ty }, { x, y, size: 1 }) });
}

module.exports = { turn, incoming };
