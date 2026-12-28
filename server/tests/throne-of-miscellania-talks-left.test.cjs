// Run after `yarn build`: node --test tests/throne-of-miscellania-talks-left.test.cjs
// Throne of Miscellania's talks, broken off at every box by a player who dies, teleports, is moved, is carried off, clicks elsewhere,
// leaves the game or has something else opened over the chat: what was still open then moves nothing on, gives nothing and says nothing.
// Ours: no public recording continues such a line.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, AWAY, CLICKS, home, queuedLogout, each, box, begin, answer, step, items, progress, play, TALKS, BIT, VARGAS, BRAND } = require("./helpers/throne-of-miscellania.cjs");
const { SETTLE, FORCED_TICKS, ELSE, OVER, STAYS, setupElse, boxes, atBox, assertNothing, reply, carryOff } = require("./helpers/throne-of-miscellania-exits.cjs");

before(setupElse);
after(() => h.teardown());

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: continued by a player who has left, it does nothing`, async () => {
    const count = await boxes(talk);
    for (const [way, leave] of Object.entries(AWAY)) for (const settled of way === "a move" ? [true] : [false, true]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${way}${settled ? "" : " still under way"}, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), packet = answer(f), said = f.said.length;
      await leave(f);
      if (settled) h.ticks(f, way === "a move" ? 1 : SETTLE);
      await reply(f, packet);
      h.ticks(f, SETTLE);
      assert.ok(home(f), `${label}: away`);
      assertNothing(f, was, had, label, way === "a death");
      assert.deepEqual([h.shown(f), box(f)[0], f.said.slice(said)], [null, -1, []], label);
    });
  });

  test(`${name}: continued in a forced move, it does nothing, then or once it lands`, async () => {
    const count = await boxes(talk);
    for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `box ${i + 1} of ${count}`, f = await atBox(t, talk, i), was = progress(f), had = items(f), packet = answer(f), said = f.said.length;
      carryOff(f);
      await reply(f, packet);
      h.ticks(f, FORCED_TICKS + 3);
      await reply(f, packet);
      h.ticks(f, 3);
      assertNothing(f, was, had, label);
      assert.deepEqual([h.shown(f), f.said.slice(said)], [null, []], label);
    });
  });

  test(`${name}: another click gives nothing`, async () => {
    const count = await boxes(talk);
    for (const [way, click] of Object.entries(CLICKS)) for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), label = `${way}, box ${i + 1} of ${count}`;
      await click(f);
      h.ticks(f, 3);
      assertNothing(f, was, had, label);
    });
  });

  test(`${name}: continued by a player who has left the game, it does nothing`, async () => {
    const count = await boxes(talk);
    for (let i = 0; i < count; i++) await each(async (t) => {
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), packet = answer(f), before = h.shown(f), label = `box ${i + 1} of ${count}`;
      queuedLogout(f);
      assert.equal(f.player.isRegistered(), false);
      await reply(f, packet);
      const now = h.shown(f);
      assert.ok(now === null || (now.who === before.who && now.text === before.text), `${label}: ${now?.text}`);
      h.ticks(f, 3);
      assertNothing(f, was, had, label);
      assert.equal(h.shown(f), null, label);
    });
  });

  test(`${name}: what opens over it ends it and stays`, async () => {
    const count = await boxes(talk);
    for (const [what, [open, look]] of Object.entries(OVER)) for (const wait of [0, 2]) for (let i = 0; i < count; i++) await each(async (t) => {
      const label = `${what} ${wait} ticks on, box ${i + 1} of ${count}`;
      const f = await atBox(t, talk, i), was = progress(f), had = items(f), packet = answer(f);
      open(f);
      h.ticks(f, wait);
      const said = f.said.length;
      await reply(f, packet);
      h.ticks(f, 3);
      assert.deepEqual(look(f), STAYS[what], label);
      assertNothing(f, was, had, label);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== ELSE), [], label);
    });
  });
}

/** Prince Brand's menu offers another topic, which plays with the pick. */
const ANOTHER = { ...BRAND, stage: 10, bits: BIT.MET, attributes: { "throne-of-miscellania:partner": 1 }, picks: ["[Random option]"] };
async function atMenu(t) {
  const f = await begin(t, ANOTHER);
  for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await step(f);
  assert.equal(h.shown(f)?.who, "menu");
  return f;
}

test("Prince Brand's next topic comes with the pick", async (t) => {
  const f = await atMenu(t);
  await reply(f, answer(f));
  assert.ok(["PLAYER", "Prince Brand"].includes(h.shown(f)?.who));
});

test("Prince Brand's next topic does not come back once left", async () => {
  const leaving = { ...AWAY, ...CLICKS, "a forced move": carryOff, "a one-tile move": (f) => f.player.moveTo(f.player.getLocation().clone().add(1, 0)), "a logout": queuedLogout };
  for (const [way, leave] of Object.entries(leaving)) await each(async (t) => {
    const f = await atMenu(t);
    await reply(f, answer(f));
    const was = progress(f), said = f.said.length;
    await leave(f);
    h.ticks(f, SETTLE);
    assert.deepEqual([h.shown(f), progress(f)], [null, was], way);
    assert.ok(f.said.length - said <= 1, `${way}: only the topic's first line`);
  });
});

test("Prince Brand's next topic does not replace what opens after the pick", async () => {
  for (const [what, [open, look]] of Object.entries(OVER)) await each(async (t) => {
    const f = await atMenu(t);
    await reply(f, answer(f));
    open(f);
    h.ticks(f, 4);
    assert.deepEqual(look(f), STAYS[what], what);
  });
});

/** f239706f 1431. */
test("the heirs' menu comes with the click that leaves his last line", async (t) => {
  const f = await begin(t, { ...VARGAS, stage: 80, attributes: { "throne-of-miscellania:trust": 1 }, picks: [] }), ticks = [];
  const shown = await play(f, (f) => ticks.push(f.tick));
  assert.equal(shown.at(-1).who, "menu");
  assert.equal(shown.at(-1).text, "I think Prince Brand would make the best heir.|Never mind.");
  assert.equal(ticks.at(-1) - ticks.at(-2), 1, "one click, one tick");
});
