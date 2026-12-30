"use strict";

// A small skeletal animation for tests: two bones, the second 100 units above the first, which turns half a turn in 50 cycles.

const u16 = (value) => [(value >> 8) & 0xff, value & 0xff];
const floats = (values) => { const out = Buffer.alloc(values.length * 4); values.forEach((value, i) => out.writeFloatBE(value, i * 4)); return out; };

/** A frame map without slots: one bone per parent (-1 for none), each 100 units above it. */
const frameMap = (parents) => Buffer.concat([Buffer.from([0, ...u16(parents.length), 1]),
  ...parents.map((parent) => Buffer.concat([Buffer.from(u16(parent)), floats([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, parent < 0 ? 0 : 100, 0, 1]), floats([0, 0, 0])]))]);

/** A curve of bone 0 around z (type 3), in one straight line: [tick, value, in x, in y, out x, out y] a point. */
const curve = (to) => Buffer.concat([Buffer.from([1, 64, 3, ...u16(2), 0, 0, 0, 0]),
  Buffer.from(u16(0)), floats([0, 0, 0, 50, to]), Buffer.from(u16(50)), floats([to, 50, to, 0, 0])]);

function skeletalFiles({ curves = 1, angle = Math.PI } = {}) {
  let seed = 1;
  // The last curve of a kind counts; the ones before it only make the file bigger.
  const list = Array.from({ length: curves }, (_, i) => curve(i === curves - 1 ? angle : (seed = (seed * 16807) % 2147483647) / 1e9));
  return new Map([
    ["seq.dat", Buffer.from([13, 0, 0, 0, 0, 15, ...u16(0), ...u16(50), 0])],
    ["keyframes.dat", Buffer.concat([Buffer.from([1, ...u16(30000), ...u16(0), ...u16(50), 0, ...u16(curves)]), ...list])],
    ["framemap-30000.dat", frameMap([-1, 0])],
  ]);
}

module.exports = { skeletalFiles, frameMap };
