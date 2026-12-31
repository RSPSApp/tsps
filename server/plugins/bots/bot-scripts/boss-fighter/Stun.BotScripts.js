"use strict";

// A boss that shoots ever faster until a spell stuns it (`stun`), and that only a blow from behind hurts while it is out:
// when to cast, and which tiles are behind it. Pure functions over plain data, like the cues (Cues.BotScripts).

const Cues = require("./Cues.BotScripts");

/** How far round the boss the way behind it may lead. */
const ROUND_TILES = 30;

/** Whether its attacks come too fast to go on praying against them: one that was noticed flew no longer than this. */
const tooFast = (memory, { flies }, tick) => memory.attacks.some((attack) => attack.noticedAt <= tick && attack.landsAt - attack.begunAt <= flies);

/** The eighth of the ground round its middle a tile is in, clockwise from north; `out`, `across` and `along` draw the line beside a diagonal one. */
function sectorOf({ x, y }, middle, { out, across, along }) {
  const [dx, dy] = [x - middle.x, y - middle.y], [wide, high] = [Math.abs(dx), Math.abs(dy)];
  if (!wide && !high) return 0;
  if (along * Math.min(wide, high) > across * (Math.max(wide, high) - out)) return dx > 0 ? (dy > 0 ? 1 : 3) : dy > 0 ? 7 : 5;
  if (wide > high) return dx > 0 ? 2 : 6;
  return dy >= 0 ? 0 : 4;
}

/** The middle of its body, and the sector the spell that stunned it was cast from. */
function facing(body, at, stun) {
  const middle = { x: body.x + (body.size - 1) / 2, y: body.y + (body.size - 1) / 2 };
  return { middle, sector: sectorOf(at, middle, stun.sector) };
}

/** Whether a tile is behind it: enough sectors round from there. */
function isBehind(face, stun, tile) {
  const round = Math.abs(sectorOf(tile, face.middle, stun.sector) - face.sector);
  return Math.min(round, 8 - round) >= stun.apart;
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
