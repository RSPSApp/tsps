// Real NPC/dialogue packets using the imported Eadgar's Ruse transcript: the Parrot and Fake man
// typed lines need the cache's own chatheads (3853 Parrot, 4770 Fake Man), not the talked-to NPC's.
const assert = require('node:assert/strict');
const { before, after, test, mock } = require('node:test');
const h = require('./quest-capture-harness.cjs');

before(async () => {
  h.key = 'eadgars_ruse';
  const wc = require('../dist/game/definition/WorldDefinition');
  const read = wc.readWorldConfig;
  const patch = mock.method(wc, 'readWorldConfig', (...args) => {
    const c = read(...args);
    return { ...c, plugins: { ...c.plugins, WorldAdmin: false } };
  });
  try { await h.setup([[2907, 3417]]); } finally { patch.mock.restore(); }
});
after(() => h.teardown());

const heads = (f) => f.calls.filter((call) => call.name === 'sendNpcHeadOnInterface').map((call) => call.args[0]);

test("Eadgar's Ruse Parrot lines use the cache Parrot chathead (3853), not Eadgar's", async (t) => {
  const f = h.actor(t, { at: [2907, 3417, 0], stage: 30, done: [], items: [h.core.ItemIdentifiers.DRUNK_PARROT] });
  const eadgar = h.spawn(f, h.core.NpcIdentifiers.EADGAR, [2908, 3417, 0]);
  const lines = await h.converse(f, () => h.talk(f, eadgar), []);
  assert.ok(lines.some((line) => line.includes('Raaawk! Polly wanna cracker!')), JSON.stringify(lines));
  const sent = heads(f);
  assert.equal(sent.filter((id) => id === h.core.NpcIdentifiers.PARROT_3).length, 2,
    `both Parrot lines use 3853: ${JSON.stringify(sent)}`);
  assert.ok(!sent.includes(h.core.NpcIdentifiers.PARROT), 'the headless 1827 Parrot is not used for the chatbox');
  assert.ok(sent.includes(h.core.NpcIdentifiers.EADGAR), "Eadgar's own lines keep his head");
});

test("Eadgar's Ruse Fake man lines use the cache Fake Man chathead (4770), not Burntmeat's", async (t) => {
  const f = h.actor(t, { at: [2907, 3417, 0], stage: 87, done: [], items: [h.core.ItemIdentifiers.FAKE_MAN] });
  const burntmeat = h.spawn(f, h.core.NpcIdentifiers.BURNTMEAT, [2908, 3417, 0]);
  const lines = await h.converse(f, () => h.talk(f, burntmeat), []);
  assert.ok(lines.some((line) => line.includes('Heeeeeeelp!')), JSON.stringify(lines));
  const sent = heads(f);
  assert.equal(sent.filter((id) => id === h.core.NpcIdentifiers.FAKE_MAN).length, 2,
    `both Fake man lines use 4770: ${JSON.stringify(sent)}`);
  assert.ok(sent.includes(h.core.NpcIdentifiers.BURNTMEAT), "Burntmeat's own lines keep his head");
});
