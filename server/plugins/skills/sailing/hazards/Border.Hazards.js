"use strict";

// The edge of the charted sea (rsprox 966, its south at x 1943): sailing onto it says "The seas here
// are dangerous. You cannot sail any further this way.", and again every 5 ticks; from 16 ticks in
// the sea rumbles every 6 (sound 2218 and a camera shake) until the boat turns back. No damage.
// Ours: the north edge, at the end of the mapped sea, as the west (beta 1001238) and south are.
const CameraShake = require("../../../interface/CameraShake.plugin");

/** Boats are at the edge outside these tiles; the mapped sea spans 1024-3967 by 2112-4159. */
const BOUNDS = Object.freeze({ minX: 1024, maxX: 3967, minY: 2112, maxY: 4159 });
const MESSAGE = "<col=ff0000>The seas here are dangerous. You cannot sail any further this way.";
const MESSAGE_TICKS = 5;
const RUMBLE_START = 16;
const RUMBLE_TICKS = 6;
const SOUND_RUMBLE = 2218;
const SOUND_LOOPS = 3;
const AXES = [0, 1, 2];
const SHAKE = [2, 5];

/** Each boat at the edge: how many ticks it has been there. */
const atEdge = new Map();

function beyond(x, y) {
  return x < BOUNDS.minX || x >= BOUNDS.maxX + 1 || y < BOUNDS.minY || y >= BOUNDS.maxY + 1;
}

function rumble(player) {
  const sender = player.getPacketSender();
  sender.sendSoundEffect(SOUND_RUMBLE, SOUND_LOOPS, 0);
  const [low, high] = SHAKE;
  for (const axis of AXES) CameraShake.send(sender, "atmospheric", axis, low + Math.floor(Math.random() * (high - low + 1)), 0, 0);
}

/** A boat's tick at `x`, `y` with `players` aboard: warned and shaken at the edge. */
function tickBorder(boat, players, x, y) {
  if (!beyond(x, y)) return leave(boat, players);
  const ticks = atEdge.get(boat) ?? 0;
  atEdge.set(boat, ticks + 1);
  for (const player of players) {
    if (ticks % MESSAGE_TICKS === 0) player.sendMessage(MESSAGE);
    if (ticks >= RUMBLE_START && (ticks - RUMBLE_START) % RUMBLE_TICKS === 0) rumble(player);
  }
}

/** One player gone from a boat still at the edge. */
function calm(boat, player) {
  if ((atEdge.get(boat) ?? 0) > RUMBLE_START) player.getPacketSender().sendCameraReset();
}

function leave(boat, players) {
  const ticks = atEdge.get(boat);
  if (ticks === undefined) return;
  atEdge.delete(boat);
  if (ticks > RUMBLE_START) for (const player of players) player.getPacketSender().sendCameraReset();
}

module.exports = { tickBorder, leave, calm, beyond, BOUNDS, MESSAGE };
