// Run after `yarn build`: node --test tests/wanted-talks-windows.test.cjs
// Another chatbox or a window opened over a talk of Wanted!: the talk ends there, and what was opened is left as it is.
// Ours: no public recording shows it.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, AMIK, partners, begin, until, TALKS, TAKEN, OTHERS, FILLER, walkThrough, continueNow, packet, progress, chat } = require("./helpers/wanted-talks.cjs");

before(setup);
after(() => h.teardown());

const CHATBOX = (162 << 16) | 568, CREATION = 270;
const WINDOWS = {
  "a creation menu": {
    open(f) {
      f.menu = new h.core.CreationMenu("How many?", [FILLER], { execute: (id, count) => f.answers.push([id, count]) });
      f.player.getPacketSender().sendCreationMenu(f.menu);
    },
    stays: (f) => f.player.getCreationMenu() === f.menu && f.player.getPacketSender().getSubInterfaceAt(CHATBOX)?.groupId === CREATION,
    reply: [{ type: "dialogue_continue", widgetId: (CREATION << 16) | 15, childIndex: 3 }, [FILLER, 3]],
  },
  "an amount prompt": {
    open(f) {
      f.action = { execute: (value) => f.answers.push(value) };
      f.player.setEnteredAmountAction(f.action);
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    },
    stays: (f) => f.player.getEnteredAmountAction() === f.action,
    reply: [{ type: "dialogue_amount", amount: 7 }, 7],
  },
};
for (const name of TAKEN) {
  for (const [kind, [group, open]] of Object.entries(OTHERS)) test(`${kind} opened over the talk ends it and stays: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f) => {
      const was = progress(f);
      open(f.player);
      const said = f.said.length;
      h.ticks(f, 8);
      assert.equal(chat(f), group, "still up");
      assert.deepEqual(progress(f), was);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text).filter((text) => !/Something else|One\|Two/.test(text)), []);
    });
  });
  test(`the bank opened over the talk ends it and stays: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const was = progress(f), said = f.said.length, group = chat(f);
      const child = option === undefined ? -1 : h.shown(f).text.split("|").indexOf(option) + 1;
      f.player.getBank(0).open();
      await continueNow(f, group, child);
      h.ticks(f, 8);
      assert.deepEqual([f.player.getInterfaceId(), h.shown(f), chat(f), f.player.getDialogueManager().isActive()], [12, null, -1, false]);
      assert.deepEqual(progress(f), was);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
    });
  });
  for (const [kind, { open, stays, reply: [sent, got] }] of Object.entries(WINDOWS)) test(`${kind} opened over the talk ends it and still works: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const was = progress(f), said = f.said.length, group = chat(f);
      const child = option === undefined ? -1 : h.shown(f).text.split("|").indexOf(option) + 1;
      f.answers = [];
      open(f);
      await continueNow(f, group, child);
      h.ticks(f, 6);
      assert.ok(stays(f), "still up");
      assert.deepEqual([h.shown(f), f.player.getDialogueManager().isActive()], [null, false]);
      assert.deepEqual(progress(f), was);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
      await packet(f, sent);
      assert.deepEqual(f.answers, [got], "and answers its own");
    });
  });
}

async function handIn(t) {
  const f = await begin(TALKS["Amik, the hat"]);
  t.after(() => f.leave());
  await until(f, "Well hand it over then");
  assert.equal(chat(f), 231);
  return f;
}

const prompts = {
  amount: WINDOWS["an amount prompt"],
  text: {
    open(f) {
      f.action = { execute: (value) => f.answers.push(value) };
      f.player.setEnteredSyntaxAction(f.action);
      f.player.getPacketSender().sendEnterInputPrompt("What name?");
    },
    stays: (f) => f.player.getEnteredSyntaxAction() === f.action,
    reply: [{ type: "dialogue_input", value: "test" }, "test"],
  },
};
for (const [kind, { open, stays, reply: [sent, got] }] of Object.entries(prompts)) {
  for (const ticks of [0, 1]) test(`answering a ${kind} prompt after ${ticks} ticks retires the hand-in and allows a retry`, async (t) => {
    const f = await handIn(t), was = progress(f);
    f.answers = [];
    open(f);
    if (ticks) h.tick(f);
    assert.ok(stays(f));
    await packet(f, sent);
    await continueNow(f, 231);
    h.tick(f);
    assert.deepEqual(f.answers, [got]);
    assert.deepEqual(progress(f), was);
    assert.deepEqual([chat(f), f.player.getInterfaceId(), f.player.getDialogueManager().isActive()], [-1, -1, false]);
    await h.talk(f, partners.get(AMIK));
    await until(f, "Well hand it over then");
    await h.continueLine(f);
    assert.equal(h.stage(f), h.quest().completionValue);
  });
}

test("Inventory with an occupied first slot keeps Sir Amik's hand-in open and usable", async (t) => {
  const f = await handIn(t);
  assert.ok(f.player.getInventory().getItems()[0]?.getId() > 0);
  await packet(f, { type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, buttonNum: 1, slot: 0 });
  h.tick(f);
  assert.equal(chat(f), 231);
  assert.match(h.shown(f).text, /^Well hand it over then/);
  await h.continueLine(f);
  assert.equal(h.stage(f), h.quest().completionValue);
});
