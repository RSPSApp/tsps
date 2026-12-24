// Run after `yarn build`: node --test tests/temple-of-ikov-recordings.test.cjs
//
// Temple of Ikov as public rsprox.com recordings on normal worlds show it (docs/quests/temple-of-ikov/README.md).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const [WINELDA, WINELDA_AT] = [3447, [2655, 9876, 0]];
const SCROLL_MODEL = (153 << 16) | 5;
let core, I;

before(async () => {
  h.key = "temple_of_ikov";
  await h.setup([[2655, 9876], [2643, 9892], [3122, 3486], [2574, 3322]], { definitions: true });
  ({ core } = h);
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, { stage = 0, items = [], at }) {
  const f = h.actor(t, { stage, at, done: [] });
  for (const [id, count] of items) f.player.getInventory().add(new core.Item(id, count), false);
  return f;
}

/** Every call of these packet methods, with the tick it was made on. */
function sent(f, ...names) {
  const calls = [], sender = f.player.getPacketSender();
  for (const name of names) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { calls.push({ tick: f.tick, name, args }); return send(...args); };
  }
  return calls;
}

// 20d69018 t1484: they stand on 2654,9876; fd848627 t2918: on 2658,9876.
for (const at of [[2654, 9876, 0], [2656, 9876, 0]]) {
  test(`Winelda's teleport: the camera turns to the player where they stand, ${at[0]},${at[1]}`, async (t) => {
    const f = actor(t, { stage: 40, items: [[I.LIMPWURT_ROOT, 20]], at });
    const calls = sent(f, "sendCameraLookAt");
    await h.converse(f, () => h.talk(f, h.spawn(f, WINELDA, WINELDA_AT)));
    h.ticks(f, 12);
    assert.deepEqual(calls.map(({ args }) => args.slice(0, 3)), [[at[0], at[1], 50], [2664, 9876, 50]]);
  });
}

test("the completion scroll: the longbow's size and place, and the jingle", (t) => {
  const f = actor(t, { stage: 70, at: [3122, 3487, 0] });
  const calls = sent(f, "sendJingle", "sendInterfacePosition");
  h.quest().complete(f.player);
  h.ticks(f, 1);
  assert.deepEqual(calls.map(({ name, args }) => [name, ...args]).filter(([name, uid]) => name === "sendJingle" || uid === SCROLL_MODEL),
    [["sendJingle", 153, 0], ["sendInterfacePosition", SCROLL_MODEL, 78, 128]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === SCROLL_MODEL)
    .map(({ args }) => args.slice(1)), [[I.YEW_LONGBOW, 400]]);
});
