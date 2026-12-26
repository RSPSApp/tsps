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

test("A t323, B t25710, N t7165: 'No, I don't think so...' counts as asked with the player's thanks; A t348, B t25730, N t7185: 'Oh... Sorry' on the visitor's line", async (t) => {
  const random = Math.random;
  t.after(() => { Math.random = random; });
  for (const [draw, line, before] of [[0, "That's a shame. Well, thanks for your help.", "No, I don't think so..."], [0.99, "Oh... Sorry, but I don't think I can be much help.", "I'm looking into the missing diadem display."]]) {
    const f = actor(t, { stage: 6, at: at(E.ACADEMIC), attributes: { [ATTR("informant")]: "tourist" } });
    Math.random = () => draw;
    await talkTo(f, E.ACADEMIC);
    await until(f, says(before));
    Math.random = random;
    assert.deepEqual(sets(f, VB.ACADEMIC), []);
    assert.equal(await next(f), line);
    assert.deepEqual(sets(f, VB.ACADEMIC), [1]);
    assert.equal(h.stage(f), 6);
  }
});

test("A t945, B t26387, N t7600: Haig's stage 24 comes with the player's 'Okay, if you say so...', not with his denial", async (t) => {
  const f = actor(t, { stage: 22, at: at(E.HAIG) });
  await talkTo(f, E.HAIG);
  await until(f, says("What awful news!"), ["I'm looking for Xerna's Diadem."]);
  assert.equal(h.stage(f), 22);
  assert.equal(await next(f), "Okay, if you say so...");
  assert.deepEqual([h.stage(f), sets(f, VB.STAGE)], [24, [24]]);
});

test("B t25571-25574, A t200-204, N t7115-7119: the display's notice stays up until it is closed, and the player's thought comes in that tick", async (t) => {
  const DISPLAY_NOTICE = 873, THOUGHT = "A high price? I guess I am somewhat of an expert on finding things for museums...";
  const closings = {
    "its close button or Escape": (f) => f.connection.dispatch([{ type: "interface_close" }]),
    "another click on the display": (f) => f.connection.dispatch([{ type: "object_option", id: E.DISPLAY[0], x: 1721, y: 3165, clickType: 1 }]),
  };
  for (const [how, close] of Object.entries(closings)) {
    const f = actor(t, { at: by.display });
    await click(f, E.DISPLAY);
    for (let i = 0; i < 3 && f.player.getInterfaceId() !== DISPLAY_NOTICE; i++) h.tick(f);
    h.ticks(f, 30);
    assert.deepEqual([f.player.getInterfaceId(), h.shown(f)], [DISPLAY_NOTICE, null], how);
    await close(f);
    h.tick(f);
    assert.deepEqual([f.player.getInterfaceId(), h.shown(f)?.text], [-1, THOUGHT], how);
    h.ticks(f, 3);
    assert.equal(h.shown(f)?.text, THOUGHT, `${how}: the thought stays`);
    await h.continueLine(f);
    await h.choose(f, "Yes.");
    assert.equal(h.stage(f), 2);
  }
});
