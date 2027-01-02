// Run after `yarn build`: node --test tests/wintertodt-life-savers-deadman.test.cjs
//
// The escape crystal at the Wintertodt on the permanent Deadman world (Wiki, Escape crystal, 13 November 2024: "now disabled on the
// permanent Deadman Mode world"): the cold strikes an idle player and the crystal stays.
const assert = require("node:assert/strict");
const { before, beforeEach, after, test } = require("node:test");
require("./helpers/deadman-on.cjs");
const { CRYSTAL_LINE, Round, crystals, freeze, heard, hold, withCrystal } = require("./helpers/wintertodt-cold.cjs");

hold({ before, beforeEach, after });

test("on a Deadman world the crystal does nothing against the cold", async (t) => {
  for (const [profile, struck, left] of [["deadman", 1, 1], ["main", 0, 0]]) {
    const s = await withCrystal(t);
    s.player.setProfile(profile);
    assert.equal((await freeze(s, () => s.player.blows.length > 0, 30)).length, struck, profile);
    assert.deepEqual([crystals(s), heard(s, CRYSTAL_LINE), Round.inPrison(s.player)], [left, 1 - left, struck === 1], profile);
  }
});
