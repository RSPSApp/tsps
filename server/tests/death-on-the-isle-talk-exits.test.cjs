// Run after `yarn build`: node --test tests/death-on-the-isle-talk-exits.test.cjs
//
// Scripted talks sampled at their lines with death, NORMAL and TELE_TAB travel, a move by the server,
// a logout, a walk, Escape, the run orb, an emote and a side tab, or by another chat or window over it, with the client's answer
// to the line it still shows sent after it: nothing more comes. Ours: no public recording leaves a talk of this quest. Real
// packets, every plugin, the real transcripts.
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const X = require("./helpers/death-on-the-isle.cjs");
const { h, assert, at, near, tick, send, each, actor, state, items, AWAY, CLICKS, KINDS, WINDOWS, LUMBRIDGE } = X;

before(X.setup);
after(h.teardown);

/** The talk as opened, read `depth` boxes on; false once it is shorter than that. */
async function readTo(t, [who, open, picks], depth) {
  const f = actor(t, who), left = [...picks];
  await open(f);
  for (let i = 0; i < depth; i++) {
    if (!await X.goOn(f, left)) return null;
    for (let wait = 0; wait < 8 && !h.shown(f)?.text; wait++) tick(f);
  }
  if (!h.shown(f)?.text) return null;
  f.left = left;
  return f;
}
/** Which boxes of a talk are tried: each, or for a long one the first, the last and every `step`th. */
async function depths(talk, step) {
  let count = 0;
  await each(async (t) => {
    const [who, open, picks] = talk, f = actor(t, who);
    await X.readThrough(f, open, [...picks], () => { count++; });
  });
  return Array.from({ length: count }, (_, i) => i).filter((i) => count <= 4 || i % step === 0 || i === count - 1);
}

for (const [name, talk] of Object.entries(X.TALKS)) {
  test(`${name}: left at sampled lines, nothing more of it comes`, async () => {
    const exits = Object.entries({ ...AWAY, ...CLICKS, "a logout": X.logout });
    for (const depth of await depths(talk, 8)) for (const [index, [exit, leave]] of exits.entries()) {
      // The move by the server at each of those, the others in turn, all of them at the first line.
      if (exit !== "a move by the server" && depth && (depth + index) % 5) continue;
      await each(async (t) => {
        const f = await readTo(t, talk, depth);
        if (!f) return;
        const line = h.shown(f), what = `${exit} at "${line.text}"`, stale = X.reply(f, f.left);
        const was = state(f), had = items(f), said = f.said.length, opened = f.opened.length, current = f.player.getDialogueManager().getCurrent();
        await leave(f);
        // The run orb may leave the chat as it is: then its continue is no stale one.
        if (CLICKS[exit] && h.shown(f)?.text === line.text && f.player.getDialogueManager().getCurrent() === current) tick(f);
        if (CLICKS[exit] && h.shown(f)?.text === line.text) return;
        await send(f, stale);
        tick(f, AWAY[exit] ? 14 : 6);
        assert.deepEqual(state(f), was, what);
        if (exit !== "a death") assert.deepEqual(items(f), had, `${what}: items`);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text && text !== line.text), [], what);
        assert.deepEqual(f.opened.slice(opened), [], `${what}: an interface`);
        if (!AWAY[exit]) return;
        assert.ok(near(f, LUMBRIDGE), `${what}: at ${at(f)}`);
        X.free(f, what);
      });
    }
  });

  test(`${name}: another chat or window over sampled lines ends it, and stays up`, async () => {
    const kinds = [...KINDS, ...Object.keys(WINDOWS)];
    for (const depth of await depths(talk, 8)) for (const kind of depth ? [kinds[depth % kinds.length]] : kinds) await each(async (t) => {
      const f = await readTo(t, talk, depth);
      if (!f) return;
      const what = `${kind} at "${h.shown(f).text}"`, stale = X.reply(f, f.left);
      const was = state(f), had = items(f), window = WINDOWS[kind];
      if (window) {
        window[0](f);
        await send(f, stale);
        tick(f, 6);
        assert.ok(window[1](f), `${what}: stays`);
      } else {
        const other = X.replaceTalk(f, kind);
        tick(f, 6);
        X.stillUp(f, other, what);
        await X.answer(f, other);
        tick(f, 5);
        assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, what);
      }
      assert.deepEqual(state(f), was, what);
      assert.deepEqual(items(f), had, `${what}: items`);
      assert.equal(f.player.getDialogueManager().isActive(), false, what);
    });
  });
}

test("a line carried off by a forced movement moves nothing on", async () => {
  // Ours: a shove can start under an open line, on the tick its continue comes.
  for (const [talk, line] of [["Patzi inside", "No, no. I think you're doing more than enough right now, thank you."], ["the man on the floor", "Okay, let's get to it."]]) {
    await each(async (t) => {
      const [who, open, picks] = X.TALKS[talk], f = actor(t, who);
      await open(f);
      for (let i = 0; i < 120 && h.shown(f)?.text !== line; i++) h.shown(f)?.text ? await X.goOn(f, picks) : tick(f);
      assert.equal(h.shown(f)?.text, line);
      const was = state(f);
      X.force(f);
      await send(f, X.packetFor(f));
      tick(f, 6);
      assert.deepEqual(state(f), was, line);
      assert.equal(h.shown(f), null, line);
    });
  }
});

test("a chat that opens on the way to someone or something of the quest is left alone", async () => {
  const ways = {
    "a talk": [{ stage: 4 }, (f) => send(f, { type: "npc_option", index: h.spawn(f, X.NPC.PATZI, [at(f)[0], at(f)[1] + 5, 0]).getIndex(), clickType: 1 })],
    "the wardrobe": [{ stage: 6, at: [1401, 2967, 0] }, (f) => send(f, { type: "object_option", id: X.LOC.WARDROBE, x: 1399, y: 2970, clickType: 1 })],
  };
  for (const [way, [who, go]] of Object.entries(ways)) for (const kind of KINDS) await each(async (t) => {
    const f = actor(t, who), was = state(f), had = items(f), what = `${kind} on the way to ${way}`;
    await go(f);
    tick(f);
    const other = X.replaceTalk(f, kind);
    tick(f, 12);
    X.stillUp(f, other, what);
    assert.deepEqual([state(f), items(f)], [was, had], what);
  });
});
