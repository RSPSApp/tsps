// Run after `yarn build`: node --test tests/meat-and-greet-talks.test.cjs
// Meat and Greet's talks left behind: a line, a box or a menu still open when something takes the player out of it, or when another
// chatbox or a window opens over it: the bank, a creation menu, or a prompt for an amount or a text. Continued or chosen, it moves no stage, takes and gives nothing and says nothing more, and what
// was opened is left as it is. Ours: no public recording shows it.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const {
  h, setup, TALKS, OTHERS, begin, answer, walkThrough, nothingMore, continueNow, progress, chat, FILLER, LUMBRIDGE, AT, SPICE_MERCHANT, partners,
} = require("./helpers/meat-and-greet-talks.cjs");

before(setup);
after(() => h.teardown());

for (const [name, talk] of Object.entries(TALKS)) test(`moved away, no line or option goes on: ${name}`, async () => {
  const count = await walkThrough(talk, async (f, option) => {
    const was = progress(f), said = f.said.length;
    f.player.moveTo(new h.core.Location(...LUMBRIDGE));
    await answer(f, option);
    await nothingMore(f, was, said);
  });
  assert.ok(count > 0, "the talk opens");
});

/** Between them they have the quest's boxes, menus, stages and items. */
const TAKEN = ["Emelio, first", "Emelio, the recipe found", "Emelio, the test passed", "Emelio, one kebab lost", "Emelio, the end",
  "the Spice Merchant, first", "Alba, the wolf dead", "Renata, the test kebab", "Lelia, first", "Lelia, out of the arena", "Lelia, the minotaur dead"];
for (const name of TAKEN) {
  test(`carried off by a forced movement that has not landed, no line or option goes on: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const was = progress(f), said = f.said.length, { ForceMovement, Location } = h.core;
      f.player.setForceMovement(new ForceMovement(f.player.getLocation().clone(), new Location(0, 2), 0, 60, 0, 819));
      await answer(f, option);
      f.player.setForceMovement(null);
      await nothingMore(f, was, said);
    });
  });
  test(`dead, no line or option goes on: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const { stage, vars, xp } = progress(f), said = f.said.length;
      f.player.setHitpoints(0);
      f.player.appendDeath();
      await answer(f, option);
      h.ticks(f, 8);
      const now = progress(f);
      assert.deepEqual([now.stage, now.vars, now.xp], [stage, vars, xp]);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
    });
  });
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
  for (const [when, wait] of [["on the same tick", 0], ["ticks later", 2]]) test(`the bank opened over the talk ends it and stays, continued ${when}: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const was = progress(f), said = f.said.length, group = chat(f);
      const child = option === undefined ? -1 : h.shown(f).text.split("|").indexOf(option) + 1;
      f.player.getBank(0).open();
      h.ticks(f, wait);
      await continueNow(f, group, child);
      h.ticks(f, 8);
      assert.deepEqual([f.player.getInterfaceId(), h.shown(f), chat(f), f.player.getDialogueManager().isActive()], [12, null, -1, false]);
      assert.deepEqual(progress(f), was);
      assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
    });
  });
}

const CHATBOX = (162 << 16) | 568, CREATION = 270;
const packet = async (f, sent) => { await f.connection.dispatch([sent]); f.connection.processTurnPackets(); };
const push = (f, ticks = 2) => {
  const { TaskManager, ForceMovementTask, ForceMovement, Location } = h.core;
  TaskManager.submit(new ForceMovementTask(f.player, ticks, new ForceMovement(f.player.getLocation().clone(), new Location(0, 0), 0, 30, 0, -1)));
};
/** Each window: opened as other features open it, whether it is all there still, and its own answer, which must reach it. */
const WINDOWS = {
  "a creation menu": {
    open(f) {
      f.menu = new h.core.CreationMenu("How many?", [FILLER], { execute: (id, count) => f.answers.push([id, count]) });
      f.player.getPacketSender().sendCreationMenu(f.menu);
    },
    stays: (f) => f.player.getCreationMenu() === f.menu && f.player.getPacketSender().getSubInterfaceAt(CHATBOX)?.groupId === CREATION,
    answer: [{ type: "dialogue_continue", widgetId: (CREATION << 16) | 15, childIndex: 3 }, [FILLER, 3]],
  },
  "an amount prompt": {
    open(f) {
      f.action = { execute: (value) => f.answers.push(value) };
      f.player.setEnteredAmountAction(f.action);
      f.player.getPacketSender().sendEnterAmountPrompt("How many?");
    },
    stays: (f) => f.player.getEnteredAmountAction() === f.action,
    answer: [{ type: "dialogue_amount", amount: 7 }, 7],
  },
  "a text prompt": {
    open(f) {
      f.action = { execute: (value) => f.answers.push(value) };
      f.player.setEnteredSyntaxAction(f.action);
      f.player.getPacketSender().sendEnterInputPrompt("Whose?");
    },
    stays: (f) => f.player.getEnteredSyntaxAction() === f.action,
    answer: [{ type: "dialogue_input", value: "Bob" }, "Bob"],
  },
};
for (const name of TAKEN) for (const [kind, { open, stays, answer: [sent, got] }] of Object.entries(WINDOWS)) {
  for (const [when, wait] of [["on the same tick", 0], ["ticks later", 2]]) test(`${kind} opened over the talk ends it and still works, continued ${when}: ${name}`, async () => {
    await walkThrough(TALKS[name], async (f, option) => {
      const was = progress(f), said = f.said.length, group = chat(f);
      const child = option === undefined ? -1 : h.shown(f).text.split("|").indexOf(option) + 1;
      f.answers = [];
      open(f);
      h.ticks(f, wait);
      await continueNow(f, group, child);
      assert.ok(stays(f), "left as it is");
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

test("a menu's pick on the tick of a forced movement leaves the prompt opened since as it is", async (t) => {
  for (const { open, stays } of [WINDOWS["an amount prompt"], WINDOWS["a text prompt"], WINDOWS["a creation menu"]]) {
    const f = await begin(TALKS["Emelio, first"]);
    t.after(() => f.leave());
    for (let i = 0; i < 20 && h.shown(f)?.who !== "menu"; i++) await answer(f);
    const was = progress(f);
    f.answers = [];
    push(f);
    open(f);
    await continueNow(f, 219, 1);
    assert.ok(stays(f));
    h.ticks(f, 6);
    assert.ok(stays(f));
    assert.deepEqual(progress(f), was);
  }
});

// ------------------------------------------------------------------ the spice box

const KEYPAD = 888, CODE = 2546;
/** At the merchant's "Sure thing!", the last line before the keypad. */
async function beforeKeypad(t) {
  const f = await begin(TALKS["the Spice Merchant, again"]);
  t.after(() => f.leave());
  for (let i = 0; i < 20 && !/^Sure thing!/.test(h.shown(f)?.text ?? ""); i++) await answer(f, "Could I have a look at that locked box?");
  assert.match(h.shown(f).text, /^Sure thing!/);
  return f;
}

const number = (amount) => ({ type: "dialogue_amount", amount });
/** With the keypad up, on the tick of the line's continue. */
async function atKeypad(t) {
  const f = await beforeKeypad(t);
  f.answers = [];
  await continueNow(f, chat(f));
  assert.equal(f.player.getInterfaceId(), KEYPAD);
  return f;
}

for (const kind of ["an amount prompt", "a text prompt"]) {
  test(`answering ${kind} before continuing Sure thing! prevents the keypad on the same tick`, async (t) => {
    const f = await beforeKeypad(t), group = chat(f), was = progress(f);
    const { open, answer: [sent, got] } = WINDOWS[kind];
    f.answers = [];
    open(f);
    await packet(f, sent);
    assert.deepEqual(f.answers, [got]);
    await continueNow(f, group);
    assert.notEqual(f.player.getInterfaceId(), KEYPAD);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    await packet(f, number(CODE));
    h.ticks(f, 2);
    assert.deepEqual(f.answers, [got]);
    assert.deepEqual(progress(f), was);
    assert.equal(h.shown(f), null);
  });
}

test("reopening group 888 keeps the replacement keypad mounted and answers its handler", async (t) => {
  const f = await atKeypad(t), sender = f.player.getPacketSender(), target = (161 << 16) | 16;
  const was = progress(f);
  sender.sendInterface(KEYPAD);
  const replacement = sender.getSubInterfaceAt(target);
  f.player.setEnteredAmountAction({ execute: value => f.answers.push(value) });
  await packet(f, number(CODE));
  h.ticks(f, 2);
  assert.deepEqual(f.answers, [CODE]);
  assert.equal(replacement.groupId, KEYPAD);
  assert.equal(sender.getSubInterfaceAt(target), replacement);
  assert.equal(f.player.getInterfaceId(), KEYPAD);
  assert.deepEqual(progress(f), was);
});

test("the keypad opens on the tick of the line's continue, as recorded, and takes the code once", async (t) => {
  const f = await beforeKeypad(t), scripts = [], sender = f.player.getPacketSender(), send = sender.sendClientScript;
  t.mock.method(sender, "sendClientScript", function (...args) { scripts.push(args[0]); return send.apply(this, args); });
  await continueNow(f, chat(f));
  assert.deepEqual([f.player.getInterfaceId(), chat(f), f.player.getDialogueManager().isActive()], [KEYPAD, -1, false]);
  assert.ok(scripts.includes(7374), "set up on the same tick");
  h.ticks(f, 10);
  assert.equal(f.player.getInterfaceId(), KEYPAD, "it stays until it is answered");
  await packet(f, number(CODE));
  assert.equal(f.player.getInterfaceId(), -1);
  assert.match(h.shown(f).text, /You unlock the box/);
  const was = progress(f);
  await packet(f, number(CODE));
  assert.deepEqual(progress(f), was);
  assert.match(h.shown(f).text, /You unlock the box/);
});

test("a wrong code and the close button leave the box shut", async (t) => {
  for (const [amount, words] of [[1234, ["The box remains locked."]], [2147483647, []]]) {
    const f = await atKeypad(t), was = progress(f), from = f.messages.length;
    await packet(f, number(amount));
    assert.equal(f.player.getInterfaceId(), -1);
    assert.equal(f.player.getEnteredAmountAction(), null);
    assert.deepEqual(progress(f), was);
    assert.deepEqual(f.messages.slice(from).map(({ text }) => text), words);
  }
});

const PLACE = Object.fromEntries(Object.entries(WINDOWS).map(([kind, { open, stays }]) => [kind, [open, stays]]));
/** What can come over the keypad, or take its player, and what must then be left as it is. */
const OVER_KEYPAD = {
  ...PLACE,
  ...Object.fromEntries(Object.entries(OTHERS).map(([kind, [group, open]]) => [kind, [(f) => open(f.player), (f) => chat(f) === group]])),
  "the bank": [(f) => f.player.getBank(0).open(), (f) => f.player.getInterfaceId() === 12],
  "a window that sets no interface": [(f) => f.player.getPacketSender().sendSubInterface((161 << 16) | 16, 275, 0), (f) => f.player.getPacketSender().getSubInterfaceAt((161 << 16) | 16)?.groupId === 275],
  "a move": [(f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)), () => true],
  "a move to the same tile": [(f) => f.player.moveTo(f.player.getLocation().clone()), () => true],
  "a forced movement, landed": [(f) => { push(f, 1); h.ticks(f, 2); assert.equal(f.player.getForceMovement(), null); }, () => true],
  "a forced movement on its way": [(f) => push(f, 8), (f) => f.player.getForceMovement() !== null],
  "a death": [(f) => { f.player.setHitpoints(0); f.player.appendDeath(); }, () => true],
};
for (const [way, [leave, stays]] of Object.entries(OVER_KEYPAD)) for (const wait of [0, 2]) {
  test(`the code opens nothing after ${way} with the keypad open, ${wait} ticks on`, async (t) => {
    const f = await atKeypad(t), was = progress(f);
    leave(f);
    h.ticks(f, wait);
    assert.ok(stays(f));
    const mine = way === "an amount prompt";
    await packet(f, number(CODE));
    assert.equal(progress(f).vars, was.vars);
    assert.ok(mine ? f.answers[0] === CODE : stays(f), "left as it is");
    h.ticks(f, 2);
    assert.ok(!/You unlock the box/.test(h.shown(f)?.text ?? ""));
    assert.notEqual(f.player.getInterfaceId(), KEYPAD, "no dead keypad is left up");
  });
}

test("a player taken away on the tick of the line's continue gets no keypad", async (t) => {
  for (const [, leave] of Object.entries({ move: (f) => f.player.moveTo(new h.core.Location(...LUMBRIDGE)), push, bank: (f) => f.player.getBank(0).open() })) {
    const f = await beforeKeypad(t), group = chat(f);
    leave(f);
    await continueNow(f, group);
    for (let i = 0; i < 6; i++) { assert.notEqual(f.player.getInterfaceId(), KEYPAD); h.tick(f); }
  }
});

test("the talks still belong to whoever they are with: the shop's outside the quest, Alba's and Emelio's own pages", async (t) => {
  for (const [npc, stage] of [[SPICE_MERCHANT, 0], [SPICE_MERCHANT, 6]]) {
    const f = await begin({ npc, stage });
    t.after(() => f.leave());
    const was = progress(f);
    f.player.moveTo(new h.core.Location(AT[0], AT[1], 0)); // the quest's guard is not on a talk of another page
    assert.ok(h.shown(f), "a talk of their own");
    assert.deepEqual(progress(f), was);
    assert.ok(partners.get(npc));
  }
});
