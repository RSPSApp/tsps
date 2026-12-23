// Run after `yarn build`: node --test tests/getting-ahead-first-talk.test.cjs
//
// When Gordon knows the player: rsprox.net 1692 sets varbit 697 at t970, with the last line before his first menu.
// Real packets, every plugin, the real transcript.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const GORDON_TILE = [1248, 3687, 0];
const FIRST = "Hello. Who are you?";
const LAST = "When we heard, we decided to come up here and start up our own farm.";
const AGAIN = "Hello again. How are things?";
const MET = 697;
let core;

before(async () => {
  h.key = "getting_ahead";
  await h.setup([GORDON_TILE], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const met = (f) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === MET && c.args[1] === 1).length;

async function talkUntil(t, last) {
  const f = h.actor(t, { stage: 0, at: [1248, 3686, 0], done: [] });
  f.gordon = h.spawn(f, core.NpcIdentifiers.GORDON, GORDON_TILE);
  await h.talk(f, f.gordon);
  assert.equal(h.shown(f).text, FIRST);
  for (let i = 0; i < 12 && h.shown(f)?.text !== last; i++) {
    assert.equal(met(f), 0, h.shown(f)?.text);
    await h.continueLine(f);
  }
  assert.equal(h.shown(f).text, last);
  return f;
}

async function talkAgain(f) {
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  await h.talk(f, f.gordon);
  return h.shown(f).text;
}

test("one who walks off halfway through is told who Gordon is again", async (t) => {
  const f = await talkUntil(t, "Thank you. We built it ourselves.");
  assert.equal(met(f), 0);
  assert.equal(await talkAgain(f), FIRST);
});

test("from his last line on, Gordon knows the player", async (t) => {
  const f = await talkUntil(t, LAST);
  assert.equal(met(f), 1);
  assert.equal(await talkAgain(f), AGAIN);
});
