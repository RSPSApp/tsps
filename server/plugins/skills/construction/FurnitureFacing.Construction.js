"use strict";

// Locs and actors turn clockwise from the cache model's south-facing pose.
const APPROACH = [[0,-1],[-1,-1],[-1,0],[-1,1],[0,1],[1,1],[1,0],[1,-1]];

function furnitureFacing(object) {
  const yaw = object.getRenderOffset?.()?.[2] ?? 0;
  const turn = Math.round(yaw / 45);
  const direction = ((object.getFace() & 3) * 2 + Number(object.getType() === 11) + turn) & 7;
  const [dx, dy] = APPROACH[direction];
  return {dx, dy, yaw: yaw - turn * 45};
}

module.exports = { furnitureFacing };
