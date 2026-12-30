// Run after `yarn build`: node --test tests/another-slice-of-ham-exits-talks.test.cjs
//
// Another Slice of H.A.M.: every talk of the quest by every way out of it. Real players, packets, maps and every plugin; the
// deaths, the spell, the tablet and the windows are the game's own. What is held to is ours: no public recording leaves one
// (docs/quests/another-slice-of-ham/README.md).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const A = require("./helpers/another-slice-of-ham-exits.cjs");
const { X, h, send, I, FOLLOWING, MACED, HOLE, BY_GENERALS, BY_TEGDAK, go, chat, menu, state, begin, next, onward, quiet } = A;

before(() => A.setup());
after(() => h.teardown());

/** Every talk: who, from what state, the options taken on the way, and at which boxes it is broken off (all, or the last ones). */
const dug = { spots: 63, "handed-in": 4, delivered: 0b1111 };
const TALKS = {
  "Ur-tag's start": { npc: 2315, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 0, picks: [/arguing/, /^Yes/] },
  "Alvijar's start": { npc: 5177, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 0, picks: [/^Yes/] },
  "Ur-tag during the dig": { npc: 2315, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 1, picks: [/What can I do/] },
  "Alvijar with Zanik gone": { npc: 5177, by: [2731, 5367, 1], at: [2730, 5367, 1], stage: 8 },
  "Tegdak's tools": { npc: 5182, by: [2511, 5568, 0], at: BY_TEGDAK, stage: 1 },
  "Tegdak's new tools": { npc: 5182, by: [2511, 5568, 0], at: BY_TEGDAK, stage: 2, picks: [/./, /./] },
  "Tegdak and an unclean find": { npc: 5182, by: [2511, 5568, 0], at: BY_TEGDAK, stage: 2, items: [I.DIRTY, I.TROWEL], picks: [/./] },
  "Tegdak and the last two finds": { npc: 5182, by: [2511, 5568, 0], at: BY_TEGDAK, stage: 2, items: [11050, 11058], attributes: dug },
  "Zanik at the dig": { npc: 5184, by: [2511, 5568, 0], at: BY_TEGDAK, stage: 3, picks: [/^Yes/] },
  "a builder": { npc: 5178, by: [2511, 5568, 0], at: BY_TEGDAK, stage: 2 },
  "the scribe": { npc: 2302, by: [2712, 5368, 1], at: [2713, 5368, 1], stage: 3, attributes: FOLLOWING },
  "Oldak": { npc: 11398, by: [2704, 5368, 0], at: [2705, 5368, 0], stage: 4, attributes: FOLLOWING, boxes: 8 },
  "Oldak again": { npc: 11398, by: [2704, 5368, 0], at: [2705, 5368, 0], stage: 5, attributes: FOLLOWING, boxes: 3 },
  "a village goblin": { npc: 655, by: [2956, 3500, 0], at: [2957, 3500, 0], stage: 5, attributes: FOLLOWING },
  "the generals' price for a lost mace": { npc: 670, by: [2956, 3512, 0], at: BY_GENERALS, stage: 8, coins: 1000, attributes: MACED, picks: [/rescue Zanik/, /^Fair/] },
  "the generals without the coins": { npc: 670, by: [2956, 3512, 0], at: BY_GENERALS, stage: 8, coins: 999, attributes: MACED, picks: [/rescue Zanik/, /^Fair/] },
  "Mossfists": { npc: 5161, by: [3170, 3173, 0], at: [3171, 3173, 0], stage: 8, items: [I.MACE], attributes: MACED },
  "Slimetoes in the caves": { npc: 5162, by: [3171, 9568, 0], at: HOLE, stage: 9, items: [I.MACE, I.LANTERN], attributes: MACED },
};

async function toBox(t, talk, box) {
  const f = await begin(t, talk);
  for (let i = 0; i < box; i++) await onward(f);
  return f;
}
async function boxesOf(talk) {
  if (talk.boxes) return talk.boxes;
  return X.each(async (t) => {
    const f = await begin(t, talk);
    let count = 0;
    for (; chat(f) >= 0 && count < 60; count++) await onward(f);
    assert.ok(count > 0 && count < 60, `${count} boxes`);
    return count;
  });
}

for (const [name, talk] of Object.entries(TALKS)) {
  test(`${name}: broken off at its boxes by every exit, nothing more comes of it`, async () => {
    const count = await boxesOf(talk);
    // The first box and the last three, where the stages and the items are.
    const cuts = [...new Set([0, count - 3, count - 2, count - 1].filter((n) => n >= 0))];
    for (const cut of cuts) {
      for (const [how, leave] of Object.entries(X.AWAY)) await X.each(async (t) => {
        const what = `box ${cut}, ${how}`, f = await toBox(t, talk, cut), was = state(f), click = next(f);
        await leave(f);
        // The click already on its way, on the same tick and on the next.
        await send(f, click);
        go(f);
        await send(f, click);
        go(f, 14);
        const now = state(f);
        assert.equal(now[0], was[0], `${what}: the stage`);
        if (how !== "a death") assert.deepEqual(now, was, `${what}: the items`);
        assert.ok(X.home(f), `${what}: at home`);
        assert.equal(chat(f), -1, `${what}: closed`);
        quiet(f);
      });
      await X.each(async (t) => {
        const f = await toBox(t, talk, cut), was = state(f), click = next(f);
        X.forcedMove(f);
        await send(f, click);
        go(f, 8);
        assert.deepEqual([state(f), chat(f)], [was, -1], `box ${cut}, a forced move`);
      });
      await X.each(async (t) => {
        const f = await toBox(t, talk, cut), was = state(f);
        A.logout(f);
        go(f, 4);
        assert.deepEqual(state(f), was, `box ${cut}, a logout`);
      });
      for (const [how, click] of Object.entries(X.CLICKS)) await X.each(async (t) => {
        const f = await toBox(t, talk, cut), was = state(f);
        await click(f);
        go(f, 3);
        assert.deepEqual(state(f), was, `box ${cut}, ${how}`);
        if (how !== "the run orb") assert.equal(chat(f), -1, `box ${cut}, ${how}: closed`);
        quiet(f);
      });
      if (cut !== cuts.at(-1)) continue;
      for (const [how, open] of Object.entries(X.WINDOWS)) await X.each(async (t) => {
        const f = await toBox(t, talk, cut), was = state(f), click = next(f), check = await open(f);
        await send(f, click);
        go(f, 3);
        await check(true);
        assert.deepEqual(state(f), was, `box ${cut}, ${how}`);
      });
      for (const [how, open] of Object.entries(X.OTHER_BOXES)) await X.each(async (t) => {
        const f = await toBox(t, talk, cut), was = state(f);
        await open(f);
        const other = X.box(f);
        go(f, 2);
        assert.deepEqual(X.box(f), other, `box ${cut}, ${how}: stays`);
        await X.useBox(f, how, `box ${cut}, ${how}`);
        go(f, 3);
        assert.deepEqual(state(f), was, `box ${cut}, ${how}`);
      });
    }
  });
}

for (const scene of [false, true]) {
  for (const reply of [{ type: "dialogue_amount", amount: 5 }, { type: "dialogue_input", value: "abc" }]) {
    for (const ticks of [0, 1]) {
      test(`${scene ? "Station opening" : "Tegdak's tools"}: instant ${reply.type} then Continue after ${ticks} ticks`, async (t) => {
        const f = scene ? await A.opening(t) : await toBox(t, TALKS["Tegdak's tools"], 5);
        if (scene) assert.equal(chat(f), 229);
        else assert.equal(h.shown(f).text, "Okay.");
        const click = next(f), sender = f.player.getPacketSender(), answers = [];
        const action = { execute: (value) => answers.push(value) };
        if (reply.type === "dialogue_amount") {
          f.player.setEnteredAmountAction(action);
          sender.sendEnterAmountPrompt("How many?");
        } else {
          f.player.setEnteredSyntaxAction(action);
          sender.sendEnterInputPrompt("Your name?");
        }
        await send(f, reply);
        assert.equal(sender.hasInputPrompt(), false);
        go(f, ticks);
        await send(f, click);
        go(f, 3);
        assert.deepEqual(answers, [reply.amount ?? reply.value]);
        if (!scene) assert.deepEqual([h.stage(f), X.held(f, I.TROWEL), X.held(f, I.BRUSH)], [1, 0, 0]);
        assert.equal(chat(f), -1);
      });
    }
  }
}

test("Inventory with slot zero occupied leaves the kidnapping line usable", async (t) => {
  const f = await A.kidnap(t), sender = f.player.getPacketSender();
  const mount = () => sender.getSubInterfaceAt((162 << 16) | 568);
  const line = mount();
  assert.ok(f.player.getInventory().getItems()[0]);
  assert.equal(h.shown(f).text, "Sigmund!");
  await send(f, X.widget(161, 62, { slot: 0 }));
  go(f);
  assert.equal(mount(), line);
  await onward(f);
  assert.notEqual(mount(), line);
});
