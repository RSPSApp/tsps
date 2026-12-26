// From server/ after `yarn build`: node --test tests/ethically-acquired-antiquities-capture.test.cjs
//
// Ethically Acquired Antiquities against three whole runs of the quest on live, all on normal worlds: A = rsprox.com
// 8904ca5819b044e3a71bbc038469772a (revision 243, One Small Favour not done), B = rsprox.com caac6192b53a40d294328f77b8ba6343
// (revision 243), N = rsprox.net 1695 (revision 226.1). Real players and packets, the real plugins, cache and map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const E = require("./helpers/ethically-acquired.cjs");
const { h, actor, talkTo, click, until, says, varbit, sets, sounds, count, VB, ATTR, NPCS } = E;

before(E.setup);
after(() => h.teardown());

const at = (npc) => NPCS[npc][1];
const by = { display: [1721, 3164, 0], tools: [1721, 3167, 0], crate: [3266, 3457, 0] };
/** The one continue that shows the next line, with the packets it brought. */
async function next(f) {
  E.clear(f);
  await h.continueLine(f);
  return h.shown(f)?.text;
}

test("A t1436, B t26766, N t7870: the scroll shows the diadem at zoom 400 and [79, 127] with the three reward lines, over jingle 154", async (t) => {
  const f = actor(t, { stage: 36 });
  await talkTo(f, E.HERMINIUS);
  await until(f, says("Well, what matters is that you found it."), ["About that empty display..."]);
  await next(f);
  h.tick(f);
  assert.equal(h.stage(f), 38);
  const args = (name) => f.calls.filter((c) => c.name === name).map((c) => c.args);
  assert.deepEqual(args("sendJingle"), [[154, 0]]);
  const picture = args("sendItemOnInterfaces").at(-1);
  assert.deepEqual(picture.slice(1), [E.DIADEM, 400]);
  assert.deepEqual(args("sendInterfacePosition"), [[picture[0], 79, 127]]);
  const texts = args("sendString").map(([text]) => text);
  const first = texts.indexOf("1 Quest Point");
  assert.deepEqual(texts.slice(first, first + 4), ["1 Quest Point", "6,000 Thieving XP", "5,000 Coins", ""]);
  assert.equal(count(f, E.COINS), 5000);
});
