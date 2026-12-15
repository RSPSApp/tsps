const assert = require('node:assert/strict');
const { test } = require('node:test');
const { runTrack, cartOutcome } = require('../plugins/quests/hauntedmine/Track.HauntedMine');

const settings = (on) => (junction) => (on.includes(junction) ? 1 : 0);

test('the Wiki lever solution (A, B, E, I branch) reaches the end cart', () => {
  assert.equal(runTrack(settings(['A', 'B', 'E', 'I'])), 'SUCCESS');
  assert.equal(cartOutcome(settings(['A', 'B', 'E', 'I'])).kind, 'success');
});

test('capture 1846 settings (A and I branch) derail at H and sink at 37_47', () => {
  const outcome = cartOutcome(settings(['A', 'I']));
  assert.equal(outcome.end, 'CRASH_H');
  assert.equal(outcome.kind, 'sink');
  assert.equal(outcome.sink.varbit, 2522);
  assert.deepEqual([outcome.sink.x, outcome.sink.y], [2789, 4527]);
});

test('every lever setting ends somewhere the panel can show', () => {
  const junctions = ['A', 'B', 'C', 'D', 'E', 'I', 'J', 'K'];
  for (let mask = 0; mask < 256; mask++) {
    const on = junctions.filter((_, bit) => mask & (1 << bit));
    const outcome = cartOutcome(settings(on));
    assert.ok(['success', 'sink', 'returned'].includes(outcome.kind), `${on.join('')} -> ${outcome.end}`);
    if (outcome.kind === 'sink') assert.ok(Number.isInteger(outcome.sink.varbit), `${outcome.end} has a sink`);
  }
});
