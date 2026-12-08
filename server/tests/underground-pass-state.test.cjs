// node --test tests/underground-pass-state.test.cjs
// Underground Pass state: live's varp 161/162 layout, the Koftik varbits per stage as the user's capture
// "Underground Pass" (rev 243.1) sets them, and saves from the older plugin moved onto it.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const {
  STAGE, BIT, koftikBitsFor, migrateLegacy,
} = require("../plugins/quests/undergroundpass/Common.UndergroundPass");

const bit = (value, at, width = 1) => (value >>> at) & ((1 << width) - 1);
const koftik = (value) => ({
  outside: bit(value, BIT.KOFTIK_OUTSIDE, 2), bridge: bit(value, BIT.KOFTIK_BRIDGE), grid: bit(value, BIT.KOFTIK_GRID),
  maze: bit(value, BIT.KOFTIK_MAZE), temple: bit(value, BIT.KOFTIK_TEMPLE), end: bit(value, BIT.KOFTIK_END),
});

test("the Koftik varbits follow the capture's stage changes (1 hides that Koftik)", () => {
  assert.equal(koftikBitsFor(STAGE.NOT_STARTED, 0), 0);
  // t35: all five hidden, Koftik outside shown.
  assert.deepEqual(koftik(koftikBitsFor(STAGE.STARTED, 0)), { outside: 0, bridge: 1, grid: 1, maze: 1, temple: 1, end: 1 });
  // t182: Koftik at the bridge shown.
  assert.deepEqual(koftik(koftikBitsFor(STAGE.KOFTIK, 0)), { outside: 0, bridge: 0, grid: 1, maze: 1, temple: 1, end: 1 });
  // t503: the cloth handed over hides Koftik outside.
  assert.equal(koftik(koftikBitsFor(STAGE.KOFTIK, 1)).outside, 1);
  // t637, t2410, t3278: Koftik moves on with the player.
  assert.deepEqual(koftik(koftikBitsFor(STAGE.BRIDGE, 1)), { outside: 1, bridge: 0, grid: 0, maze: 1, temple: 1, end: 1 });
  assert.deepEqual(koftik(koftikBitsFor(STAGE.WELL, 1)), { outside: 1, bridge: 0, grid: 1, maze: 0, temple: 1, end: 1 });
  assert.deepEqual(koftik(koftikBitsFor(STAGE.BOULDER, 1)), { outside: 1, bridge: 0, grid: 1, maze: 1, temple: 0, end: 1 });
  // t5752 then t5830: after the temple Koftik leads the player out and is shown outside again; t5958 hides the bridge one.
  assert.deepEqual(koftik(koftikBitsFor(STAGE.DOLL, 1)), { outside: 0, bridge: 0, grid: 1, maze: 1, temple: 1, end: 1 });
  assert.deepEqual(koftik(koftikBitsFor(STAGE.COMPLETE, 1)), { outside: 0, bridge: 1, grid: 1, maze: 1, temple: 1, end: 1 });
});

test("an old save moves onto live's stages (old stage + 1) and bit layout", () => {
  assert.deepEqual(migrateLegacy(0, 0), { stage: 0, bits: 0 });
  // Old 10 (complete) -> 11.
  assert.equal(migrateLegacy(10, 0).stage, STAGE.COMPLETE);
  // Old 5 (entered the lair) -> 6.
  const lair = migrateLegacy(5, (1 << 14) | (1 << 15) | (1 << 16) | (1 << 18) | (1 << 20) | (1 << 5));
  assert.equal(lair.stage, STAGE.LAIR);
  for (const b of [...BIT.BADGE, BIT.CAVE_UNICORN, BIT.READ_WELL, BIT.ORB[0], BIT.FOUND_BRIDGE]) {
    assert.equal(bit(lair.bits, b), 1, `bit ${b}`);
  }
  assert.equal(koftik(lair.bits).temple, 0);
  // Old bits with no live counterpart (started 11, Koftik insane 17, met Koftik 22) are dropped.
  const dropped = migrateLegacy(1, (1 << 11) | (1 << 17) | (1 << 22));
  assert.equal(bit(dropped.bits, BIT.LATHAS_MET), 0);
  assert.equal(bit(dropped.bits, BIT.READ_JOURNAL), 0);
  assert.equal(bit(dropped.bits, BIT.KOFTIK_CHAT), 0);
  // Old bit 10 (read the journal) moves to 17; old 30 (Kamen's free food) has no live bit.
  const moved = migrateLegacy(7, (1 << 10) | (1 << 30));
  assert.equal(bit(moved.bits, BIT.READ_JOURNAL), 1);
  assert.equal(bit(moved.bits, BIT.DWARF_FOOD), 0);
});
