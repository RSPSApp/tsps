// Requiring this (after the harness) keeps the test's own shooting stars out of data/saves/shooting-stars.json, which every
// test and server of the checkout shares, and fails the file if anything writes there all the same.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { after } = require("node:test");
const Noticeboard = require("../../plugins/skills/shootingstars/Noticeboard.ShootingStars");

const write = fs.writeFileSync;
let writes = 0;
fs.writeFileSync = (file, ...rest) => {
  if (/shooting-stars\.json$/.test(String(file))) writes++;
  return write(file, ...rest);
};
after(() => assert.equal(writes, 0, "the shared shooting stars' save was written"));
Noticeboard.resetForTests();
