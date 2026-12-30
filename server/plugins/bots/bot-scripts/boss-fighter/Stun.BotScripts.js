"use strict";

// A boss that shoots ever faster until a spell stuns it (`stun`), and that only a blow from behind hurts while it is out:
// when to cast, and which tiles are behind it. Pure functions over plain data, like the cues (Cues.BotScripts).

const Cues = require("./Cues.BotScripts");

/** How far round the boss the way behind it may lead. */
const ROUND_TILES = 30;

/** Whether its attacks come too fast to go on praying against them: one that was noticed flew no longer than this. */
const tooFast = (memory, { flies }, tick) => memory.attacks.some((attack) => attack.noticedAt <= tick && attack.landsAt - attack.begunAt <= flies);

/** The middle of its body, and the side it turned to: where the player stood as it was stunned. */
function facing(body, at) {
  const middle = { x: body.x + (body.size - 1) / 2, y: body.y + (body.size - 1) / 2 };
  const [dx, dy] = [at.x - middle.x, at.y - middle.y];
  return { middle, way: Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dy) || 1] };
}

/** Whether a tile is behind it: so far back from its middle, and no further aside. */
function isBehind({ middle, way }, { back, aside }, { x, y }) {
  const [dx, dy] = [x - middle.x, y - middle.y];
  return dx * way[0] + dy * way[1] <= -back && Math.abs(dx * way[1] - dy * way[0]) <= aside;
}

/** The nearest tile behind it a player can walk to and shoot from, or null. */
function behindTile(face, stun, memory, { me, tick, body, reach, blocked }) {
  const hurts = (tile) => Cues.landsOnIn(memory, tile, tick) !== null;
  let best = null;
  for (const [key, steps] of Cues.walkable(me, blocked, ROUND_TILES)) {
    const [x, y] = key.split(",").map(Number);
    if ((best && steps >= best.steps) || !isBehind(face, stun, { x, y }) || hurts({ x, y }) || !Cues.inReach({ x, y }, body, body.size, reach)) continue;
    best = { tile: { x, y, z: me.z }, steps };
  }
  return best?.tile ?? null;
}

module.exports = { tooFast, facing, isBehind, behindTile };
