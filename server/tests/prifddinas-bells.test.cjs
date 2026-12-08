"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const bells = require("../plugins/world/PrifddinasBells.plugin");

const at = (x, y, z = 2) => ({ getX: () => x, getY: () => y, getZ: () => z });

test("each wiki pin, and the tile beside it, is that bell's note", () => {
  for (const note of bells._test.NOTES) {
    assert.equal(bells._test.noteFor(at(note.x, note.y)).sound, note.sound);
    assert.equal(bells._test.noteFor(at(note.x + 1, note.y)).sound, note.sound);
  }
  assert.equal(bells._test.noteFor(at(0, 0)), null);
  assert.equal(bells._test.noteFor(at(3280 + 2, 6128)), null);
});
