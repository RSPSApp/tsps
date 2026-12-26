// Run after `yarn build`, from server/: node --test tests/custom-skeletal-animations.test.cjs (needs no cache)
//
// Custom skeletal animations: seq.dat, keyframes.dat and a frame map with bones are checked as the client decodes them, and reach
// players in pieces that fit a content packet. The client's side: client/tests/custom-skeletal-animations.test.ts.
"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { encodeContentData } = require("../dist/net/protocol/ClientProtocol");
const Files = require("../plugins/world/CustomAnimationFiles.cjs");
const { skeletalFiles, frameMap } = require("./helpers/skeletal-animation.cjs");

const cache = { getFrameMapData: () => undefined };
const check = (files) => Files.animationFiles(files, "wave", cache);
const changed = (files, name, change) => { const copy = Buffer.from(files.get(name)); change(copy); return new Map([...files, [name, copy]]); };

test("a skeletal animation is checked and sent with its own frame map", () => {
  const files = skeletalFiles();
  const checked = check(files);
  assert.equal(checked.length, 50);
  assert.deepEqual([...Files.animationKeeps(files, checked).keys()].sort(), ["framemap-30000.dat", "keyframes.dat", "seq.dat"]);
  const row = Files.animationRow(checked, 50000, "wave", 30007);
  assert.equal(row.skeletal, true);
  assert.deepEqual([...Buffer.from(row.data, "base64")].slice(0, 5), [13, ...Files.u32(30007 * 65536)], "it plays the keyframes of its own group");
  assert.deepEqual(Object.keys(row.framemaps), ["30000"]);
  assert.ok(Buffer.from(row.frames[0], "base64").equals(files.get("keyframes.dat")));
});

test("a big one is split over packets", () => {
  const files = skeletalFiles({ curves: 6000 });
  const rows = Files.animationRows(encodeContentData, check(files), 50000, "big", 30000);
  assert.ok(rows.length > 1);
  for (const row of rows) assert.ok(Files.fitsPacket(encodeContentData, row));
  const pieces = Object.assign({}, ...rows.map((row) => row.frames));
  assert.ok(Buffer.concat(Object.keys(pieces).map(Number).sort((a, b) => a - b).map((piece) => Buffer.from(pieces[piece], "base64"))).equals(files.get("keyframes.dat")));
});

test("files the client can't play are refused with the reason", () => {
  const files = skeletalFiles(), without = (name) => new Map([...files].filter(([file]) => file !== name));
  assert.throws(() => check(without("keyframes.dat")), /has no keyframes\.dat/);
  assert.throws(() => check(without("framemap-30000.dat")), /has no framemap-30000\.dat/);
  assert.throws(() => check(new Map([...files, ["seq.dat", Buffer.from([13, 0, 0, 0, 0, 0])]])), /has no length/);
  assert.throws(() => check(new Map([...files, ["framemap-30000.dat", Buffer.from([1, 1, 1, 1])]])), /has no bones/);
  assert.throws(() => check(new Map([...files, ["framemap-30000.dat", frameMap([1, 0])]])), /its own parent/);
  assert.throws(() => check(new Map([...files, ["framemap-30000.dat", frameMap([-1, 5])]])), /unknown parent 5/);
  assert.throws(() => check(changed(files, "keyframes.dat", (data) => { data[11] = 64 + 9; })), /moves bone 9; its frame map has 2/);
  assert.throws(() => check(changed(files, "keyframes.dat", (data) => { data[12] = 40; })), /unknown type 1\/40/);
  assert.throws(() => check(changed(files, "keyframes.dat", (data) => { data.writeFloatBE(NaN, 21); })), /isn't a number/);
  assert.throws(() => check(new Map([...files, ["keyframes.dat", files.get("keyframes.dat").subarray(0, 40)]])), /truncated/);
  assert.throws(() => check(new Map([...files, ["keyframes.dat", Buffer.concat([files.get("keyframes.dat"), Buffer.from([0])])]])), /1 byte\(s\) after its last curve/);
});
