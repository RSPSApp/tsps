"use strict";

// The corrupted scavenger: grubs out of the chests for its trough until it falls asleep, each of the team at a chest of its own.

const { keepUp, shareOut, key } = require("../raid/Stage.BotScripts");
const { click, held, nearest, room: makeRoom } = require("./Errand.BotScripts");
const { seek } = require("./Room.BotScripts");

function turn(stage) {
  const { room, known, me, players, locs } = stage;
  const { grubs } = room;
  keepUp(stage, { protect: null, boost: false });
  // What hatched nothing holds poison or is empty for good.
  known.bad ??= new Set();
  for (const { id, x, y } of locs) if (id === room.empty) known.bad.add(key(x, y));
  const carried = held(stage, grubs.item)?.amount ?? 0;
  if (carried >= (players.length ? grubs.each : grubs.alone)) known.carries = true;
  if (!carried) known.carries = false;
  if (known.carries) {
    const trough = nearest(stage, room.troughs);
    if (trough) click(stage, trough);
    else seek(stage);
    return;
  }
  if (!carried && !makeRoom(stage)) return;
  const chests = locs.filter(({ id, x, y }) => id === room.chest && !known.bad.has(key(x, y)));
  if (chests.length) click(stage, shareOut(me, players, chests) ?? chests[0]);
  else seek(stage);
}

module.exports = { turn };
