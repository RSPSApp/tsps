const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runTrack, cartOutcome, PANEL_ROUTES } = require('../plugins/quests/hauntedmine/Track.HauntedMine');

const settings = (on) => (junction) => (on.includes(junction) ? 1 : 0);

test('the Wiki lever solution (A, B, E, I branch) reaches the end cart', () => {
  assert.equal(runTrack(settings(['A', 'B', 'E', 'I'])).end, 'SUCCESS');
  assert.equal(cartOutcome(settings(['A', 'B', 'E', 'I'])).kind, 'success');
});

test('rsprox.net 1846 (Leagues V) levers (A and I branch) go round H to the sink at 37_47', () => {
  const outcome = cartOutcome(settings(['A', 'I']));
  assert.deepEqual([outcome.kind, outcome.end, outcome.route, outcome.sink], ['sink', 'DEAD_GV', '37_47', { varbit: 2522, x: 2789, y: 4527 }]);
});

test("every lever setting takes one of the ways the panel's eight layers draw, and every layer is some setting's", () => {
  const junctions = ['A', 'B', 'C', 'D', 'E', 'I', 'J', 'K'], taken = {};
  for (let mask = 0; mask < 256; mask++) {
    const outcome = cartOutcome(settings(junctions.filter((_, bit) => mask & (1 << bit))));
    taken[outcome.route] = (taken[outcome.route] ?? 0) + 1;
    if (outcome.kind === 'sink') assert.ok(outcome.route.startsWith(`${outcome.sink.x - 2752}_${outcome.sink.y - 4480}`), 'the layer is named after its sink');
  }
  assert.deepEqual(taken, { success: 8, '38_42': 64, '38_44': 16, '37_47': 32, '39_50': 32, '35_59_v1': 8, '35_59_v2': 64, returned: 32 });
  assert.deepEqual(Object.keys(taken).sort(), [...PANEL_ROUTES].sort());
});
