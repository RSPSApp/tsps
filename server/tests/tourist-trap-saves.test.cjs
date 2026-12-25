// Run after `yarn build`: node --test tests/tourist-trap-saves.test.cjs
//
// The Tourist Trap: saves made before its stages were live's (rsprox.com c4d5249a, rev 243, varp 197) keep their place.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter } = require("./tourist-trap-harness.cjs");
before(setup);
after(h.teardown);

const VERSION = "the-tourist-trap:stage-version", LEGACY_VERSION = "quest.the_tourist_trap.stage-version", QUEST_VARP = 197;
const loadSave = (t, stage, attributes, items = []) => enter(t, { stage, items, login: true, attributes });

/** [the old stage, what the save also had, the stage now]. */
const OLD_SAVES = [
  [1, {}, 1], [2, {}, 4], [4, {}, 5], [7, {}, 8], [8, {}, 9], [9, {}, 10], [10, {}, 11], [12, {}, 12], [13, {}, 14], [15, {}, 15],
  [16, {}, 16], [17, {}, 17], [18, {}, 17], [19, {}, 17], [20, {}, 18], [21, { items: ["ANA_IN_A_BARREL"] }, 19], [22, {}, 20], [23, {}, 20],
  [23, { attributes: { "the-tourist-trap:cart-ana-retrieved": true }, items: ["ANA_IN_A_BARREL"] }, 21],
  [23, { attributes: { "the-tourist-trap:cart-ana-retrieved": true } }, 22],
  [24, {}, 23], [24, { items: ["ANA_IN_A_BARREL"] }, 24], [25, {}, 25], [26, {}, 25],
  [27, { items: ["ANA_IN_A_BARREL"] }, 26], [27, {}, 27], [27, { attributes: { "the-tourist-trap:xp-choices": 1 } }, 28],
  [27, { attributes: { "the-tourist-trap:xp-choices": 2 } }, 29], [30, {}, 30],
];
test("a save from before the live stage numbers keeps its place", (t) => {
  for (const [was, { items = [], attributes = {} }, now] of OLD_SAVES) {
    const f = loadSave(t, was, { ...attributes, [VERSION]: 1 }, items);
    assert.equal(h.stage(f), now, `version 1 stage ${was} ${JSON.stringify(attributes)} ${items}`);
    h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
    assert.equal(h.stage(f), now, `stage ${was}, logged in again`);
  }
});

test("a save from when the driver had just agreed can still ride", (t) => {
  assert.equal(loadSave(t, 26, { [VERSION]: 1 }).player.getAttribute("the-tourist-trap:driver-agreed"), true);
});

test("a version kept under the older key is read once, and the client is sent the stage it means now", (t) => {
  const f = loadSave(t, 10, { [LEGACY_VERSION]: 1, [VERSION]: 0 });
  assert.equal(h.stage(f), 11);
  assert.deepEqual([f.player.getAttribute(VERSION), f.player.getAttribute(LEGACY_VERSION)], [2, 0]);
  assert.ok(f.calls.some(({ name, args }) => name === "sendConfig" && args[0] === QUEST_VARP && args[1] === 11));
});

/** The oldest saves carry no version at all. */
for (const [was, now] of [[10, 8], [20, 11], [22, 11], [25, 19], [30, 30]]) {
  test(`a save from before versions, at stage ${was}`, (t) => {
    assert.equal(h.stage(loadSave(t, was, { [VERSION]: 0, [LEGACY_VERSION]: 0 }, was === 25 ? ["ANA_IN_A_BARREL"] : [])), now);
  });
}
