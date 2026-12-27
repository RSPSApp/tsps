// Run after `yarn build`: node --test tests/shadow-of-the-storm-timing.test.cjs
//
// Who goes where and when in the escort, after the first ritual, on the way to the second and at Denath's call, as two rev 243 normal-world
// recordings agree: 6fda120df59944eb819955286a075c63 (world 509) and db1de8c79abf40dcbc4a6e81251646b3 (world 312).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const X = require("./helpers/shadow-of-the-storm.cjs");
const { h, S, BIT, NPC, ROOM, UZER, HELPERS, DENATH_ORDER, tick, varbit, own, each, actor, talkTo, itemOption, speaks } = X;

let core, I, N;
before(async () => { ({ core, I, N } = await X.setup()); });
after(() => h.PM.emitServerShutdown({}));

const BLACK = () => [["CAPE_SLOT", I.BLACK_CAPE], ["BODY_SLOT", I.BLACK_DESERT_SHIRT], ["LEG_SLOT", I.BLACK_DESERT_ROBE]];
const helpers = (f) => Number(f.player.getAttribute(HELPERS)) || 0;
const there = (npc) => Boolean(npc) && npc.isRegistered() && !core.World.getRemoveNPCQueue().includes(npc);
const tile = (npc) => [npc.getLocation().getX(), npc.getLocation().getY()];
async function readTo(f, words, picks = []) {
  for (let i = 0; i < 90; i++) {
    const line = speaks(f);
    if (line?.who !== "menu" && line?.text.startsWith(words)) return;
    if (!line) tick(f);
    else if (line.who === "menu") await h.choose(f, picks.shift());
    else await h.continueLine(f);
  }
  assert.fail(`never "${words}": ${JSON.stringify(f.said.slice(-4))}`);
}
/** One of the room's, in its sigil form too. */
const member = (f, id) => [...core.World.getNpcs()].find((npc) => npc?.getOwner?.() === f.player && [npc.getId(), npc.getRealId(), npc.__shadowId].includes(id));
async function firstRitual(t) {
  const f = actor(t, { stage: S.RITUAL, at: ROOM, items: () => [I.DEMONIC_SIGIL, I.SILVERLIGHT_2] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername(), isNewAccount: false });
  tick(f, 10);
  await itemOption(f, I.DEMONIC_SIGIL, "Chant");
  return f;
}

test("6fda120d t2776-2786: the escort's Dave walks off south as Denath asks, and is gone 10 ticks later on whatever line", async () => {
  for (const reads of [true, false]) await each(async (t) => {
    const f = actor(t, { stage: S.INFILTRATE, at: X.DOWN, items: () => [I.SILVERLIGHT_2], worn: BLACK });
    await talkTo(NPC.DAVE_PORTAL)(f);
    await readTo(f, "So you wish to join us?", ["I want to join your group.", "I'm evil!"]);
    const dave = () => { const npc = own(f, N.EVIL_DAVE_2); return there(npc) ? npc : undefined; };
    const from = dave()?.getLocation().getY();
    assert.ok(from >= 4905, `control: he is at the circle, ${from}`);
    for (let i = 1; i <= 9; i++) {
      if (reads && i % 2) { await h.continueLine(f); } else { tick(f); }
      if (i === 5) assert.ok(dave()?.getLocation().getY() < from, "on his way");
      if (i < 5) assert.ok(dave(), `tick ${i}`);
    }
    tick(f, 2);
    assert.equal(dave(), undefined, `gone, reading on: ${reads}`);
  });
});

test("6fda t4186-4207, db1d t13845-13864: Matthew, Jennifer and Patrick step in as the talk after the first ritual goes on", async () => {
  await each(async (t) => {
    const f = await firstRitual(t);
    for (const [words, id, to] of [["Of course! How could we be so stupid?", "MATTHEW", [2719, 4902]], ["What was that?!", "JENNIFER_2", [2718, 4901]],
      ["Look! The portal's closing!", "PATRICK", [2717, 4901]]]) {
      await readTo(f, words, [...DENATH_ORDER].slice(f.said.filter((l) => l.who === "PLAYER").length));
      for (let i = 0; i < 7; i++) tick(f);
      assert.deepEqual(tile(own(f, N[id])), to, words);
    }
  });
});

test("6fda t4209-4222, db1d t13868-13881: Dave leaves on his line, Eric and Tanya on 'No, don't leave!', each gone 10 ticks later", async () => {
  await each(async (t) => {
    const f = await firstRitual(t);
    await readTo(f, "I'm getting out of here!", [...DENATH_ORDER]);
    const [dave, eric, tanya] = ["EVIL_DAVE_2", "ERIC", "TANYA"].map((id) => member(f, N[id]));
    const stood = [tile(eric), tile(tanya)], from = tile(dave)[1];
    for (let i = 0; i < 6; i++) tick(f);
    assert.ok(tile(dave)[1] <= from - 5, `Dave is on his way: ${tile(dave)}`);
    assert.deepEqual([tile(eric), tile(tanya)], stood, "the others wait for Matthew's line");
    await h.continueLine(f);
    assert.match(speaks(f).text, /^No, don't leave!/);
    // Read on at once to the end of the cutscene: they still walk out.
    let ticks = 0;
    for (; ticks < 5; ticks++) await h.continueLine(f);
    assert.equal(varbit(f, 542), 0, "control: the cutscene is over");
    assert.ok(!there(dave), "Dave is gone");
    assert.ok(there(eric) && there(tanya), "they outlast it");
    for (; ticks < 11; ticks++) tick(f);
    assert.ok(!there(eric) && !there(tanya), "and are gone");
  });
});
