const test = require("node:test");
const assert = require("node:assert/strict");
const { QUIET_TICKS, toldLately, noteRefusal } = require("../plugins/world/GuardRefusals");

test("a guard is quiet for QUIET_TICKS after a refusal, and only to the player it refused", () => {
  const player = {};
  const other = {};
  assert.equal(toldLately(player, "guard", 500), false);
  noteRefusal(player, "guard", 500);
  assert.equal(toldLately(player, "guard", 500), true);
  assert.equal(toldLately(player, "guard", 500 + QUIET_TICKS - 1), true);
  assert.equal(toldLately(player, "guard", 500 + QUIET_TICKS), false);
  assert.equal(toldLately(other, "guard", 501), false);
});

test("each guard keeps its own quiet time", () => {
  const player = {};
  noteRefusal(player, "first", 10);
  assert.equal(toldLately(player, "second", 11), false);
  assert.equal(toldLately(player, "first", 11), true);
});