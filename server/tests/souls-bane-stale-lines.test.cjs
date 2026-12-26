// Run after `yarn build`: node --test tests/souls-bane-stale-lines.test.cjs
//
// Every talk of A Soul's Bane, on the surface and in the rift, left at every line and menu: moved far away, teleporting or
// dying, and then the line continued or the option picked. Nothing may follow. A walk, Escape, the run orb, a prayer, a helm and an
// emote close the chat, and a continue after them does nothing either. Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, LUMBRIDGE, AWAY, CLICKS, OTHER_BOXES, OTHER_CONTINUES, OTHER_TEXT, WINDOWS, LOC, at, box, near, inside, visitor, standing, send, climbDown, click, watch, tick, equipped, logout, each } = require("./helpers/souls-bane-scenes.cjs");

before(setup);
after(h.teardown);

const LAUNA = 2009, TOLNA = 2010, BRANA = 1056, HUMAN = 1057;
/** A spell of the side tab picks no target yet and leaves the talk as it is. */
const { "a spell of the side tab": _spell, ...CLOSING } = CLICKS;
const above = (id) => async (f) => h.spawn(f, id, [3309, 3453, 0]);
const below = (id) => async (f) => {
  await climbDown(f);
  const [npc] = standing(f, id);
  f.player.moveTo(f.player.getPrivateArea().sourceTile(...(id === BRANA ? [2970, 5212] : [2983, 5212]), 0));
  tick(f, 1);
  return npc;
};

/** Talk -> stage, who is spoken to, the menu's picks, and the stage it leads to when nothing breaks it off. */
const TALKS = {
  "Launa's tale, and the quest taken": [0, above(LAUNA), ["Yes."], 1],
  "Launa's tale, and the quest refused": [0, above(LAUNA), ["No."], 0],
  ...Object.fromEntries([1, 4, 9, 11].map((stage) => [`Launa at stage ${stage}`, [stage, above(LAUNA), [], stage]])),
  "Brana by the heads": [10, below(BRANA), [], 10],
  "Brana after the heads": [11, below(BRANA), [], 11],
  "Tolna himself": [11, below(HUMAN), [], 12],
  "Tolna at the rift, and the reward": [12, above(TOLNA), [], 13],
  "Tolna afterwards": [13, above(TOLNA), [], 13],
};

async function open(t, stage, meet) {
  const f = visitor(t, stage);
  equipped(f);
  await h.talk(f, await meet(f));
  assert.ok(h.shown(f), "they answer");
  return f;
}

/** Continues the line on screen, or picks the menu's next option; false when the talk is over. */
async function goOn(f, picks) {
  const line = h.shown(f);
  if (!line) return false;
  if (line.who !== "menu") await h.continueLine(f);
  else if (picks.length) await h.choose(f, picks.shift());
  else return false;
  return !!h.shown(f);
}

const saved = (f) => ({
  stage: h.stage(f), points: f.player.getAttribute(h.QuestRuntime.QUEST_POINTS_ATTRIBUTE) ?? 0,
  experience: [h.core.Skill.DEFENCE, h.core.Skill.HITPOINTS].map((skill) => f.player.getSkillManager().getExperience(skill)),
});
const coins = (f) => f.player.getInventory().getAmount(995);

/** Plays the talk to its \`depth\`-th line: the actor, or null when the talk is shorter. */
async function toLine(t, [stage, meet, picks], depth) {
  const f = await open(t, stage, meet), left = [...picks];
  for (let i = 0; i < depth; i++) if (!await goOn(f, left)) return null;
  return { f, line: h.shown(f), pick: left[0] };
}

test("another box in the place of a line, or as it closes, stays, and nothing more is said, given or moved on", async () => {
  for (const talk of ["Tolna himself", "Tolna at the rift, and the reward"]) for (const [other, open] of Object.entries(OTHER_BOXES)) for (const closed of [false, true]) {
    for (let depth = 0, more = true; more; depth += 3) await each(async (t) => {
      const reached = await toLine(t, TALKS[talk], depth);
      if (!reached) { more = false; return; }
      const { f, line } = reached, what = `${other}${closed ? " as it closes" : ""} at "${line.text}"`, was = saved(f);
      if (closed) f.player.getPacketSender().sendInterfaceRemoval();
      open(f);
      const [group, owner] = box(f), said = f.said.length;
      tick(f, 25);
      assert.deepEqual(box(f), [group, owner], `${what}: the box went`);
      assert.deepEqual([saved(f), coins(f)], [was, 0], what);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text && !text.includes(OTHER_TEXT) && text !== "Yes.|No."), [], what);
    });
  }
});

const startMessages = (f) => f.messages.filter(({ text }) => text.includes("You've started a new quest"));

for (const [talk, setting] of Object.entries(TALKS)) {
  test(`${talk}: a continue on another box over any line or menu closes that box, and the talk is over`, async () => {
    for (const [other, open] of Object.entries(OTHER_BOXES)) for (let depth = 0, more = true; more; depth++) await each(async (t) => {
      const reached = await toLine(t, setting, depth);
      if (!reached) { more = false; return; }
      const { f, line } = reached, what = `${other} over "${line.text}"`;
      open(f);
      const was = [saved(f), coins(f), startMessages(f).length, inside(f)], from = f.said.length;
      const answer = { type: "dialogue_continue", ...OTHER_CONTINUES[other] };
      await send(f, answer);
      assert.deepEqual(box(f)[0], -1, `${what}: a box is up`);
      await send(f, answer);
      tick(f, 4);
      assert.deepEqual([saved(f), coins(f), startMessages(f).length, inside(f)], was, what);
      assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
      assert.deepEqual(f.said.slice(from).filter(({ text }) => text !== line.text && !text.includes(OTHER_TEXT)), [], what);
    });
  });

  test(`${talk}: left at any line, it gives, moves on and opens nothing`, async () => {
    let depth = 0;
    for (let more = true; more; depth++) {
      for (const [name, leave] of Object.entries({ ...AWAY, ...CLOSING })) await each(async (t) => {
        const reached = await toLine(t, setting, depth);
        if (!reached) { more = false; return; }
        const { f, line, pick } = reached, what = `${name} at "${line.text}"`, away = name in AWAY;
        const group = f.player.getPacketSender().getChatboxGroupId();
        const was = saved(f), carried = coins(f), said = f.said.length, opened = [];
        const wasInside = inside(f);
        await leave(f);
        const sender = f.player.getPacketSender(), openMain = sender.sendInterface.bind(sender);
        sender.sendInterface = (id) => { opened.push(id); return openMain(id); };
        // The client's answer to the box it had on screen.
        await send(f, line.who === "menu"
          ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").indexOf(pick) + 1 }
          : { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
        assert.deepEqual(saved(f), was, what);
        tick(f, away ? 14 : 4);
        assert.deepEqual(saved(f), was, what);
        assert.equal(coins(f), carried, what);
        assert.equal(h.shown(f), null, `${what}: ${h.shown(f)?.text}`);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
        assert.deepEqual(opened, [], `${what}: an interface`);
        if (away) assert.ok(near(f, LUMBRIDGE), `${what}: at ${f.player.getLocation()}`);
        else assert.equal(inside(f), wasInside, `${what}: carried off`);
      });
    }
    assert.ok(depth > 2, `${depth} lines`);
  });

  test(`${talk}: a logout at any line leaves everything as it was`, async () => {
    for (let depth = 0, more = true; more; depth++) await each(async (t) => {
      const reached = await toLine(t, setting, depth);
      if (!reached) { more = false; return; }
      const { f, line } = reached, was = saved(f), carried = coins(f);
      logout(f);
      tick(f, 6);
      assert.deepEqual([saved(f), coins(f)], [was, carried], `at "${line.text}"`);
    });
  });
}

test("carried on without a break, each talk leads where it should, and the quest starts with the player's promise", async () => {
  for (const [talk, [stage, meet, picks, end]] of Object.entries(TALKS)) await each(async (t) => {
    const f = await open(t, stage, meet), left = [...picks];
    let promised = null;
    do {
      if (h.stage(f) !== stage) promised ??= h.shown(f)?.text ?? "after the last line";
    } while (await goOn(f, left));
    tick(f, 2);
    assert.equal(h.stage(f), end, talk);
    // rsprox 00053d5d tick 395 and ef167fcf tick 1714: the stage with this line, three after the answer.
    if (end === 1 && stage === 0) assert.equal(promised, "Don't worry. I'll investigate.");
    assert.equal(startMessages(f).length, end === 1 && stage === 0 ? 1 : 0, talk);
  });
});

/** The client's answer to what the talk had on screen. */
const answerTo = (f, line, group, pick) => (line.who === "menu"
  ? { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: line.text.split("|").indexOf(pick) + 1 }
  : { type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
const groupOf = (f) => f.player.getPacketSender().getChatboxGroupId();
/** Nothing of a chat is left to hold the player. */
const chatGone = (f) => [groupOf(f), f.player.getDialogueManager().isActive()];
/** An option picked on the tick a prompt opened over its menu: the engine closes both before anyone hears of it. */
const wiped = (name, line, waited) => name === "an amount prompt" && line.who === "menu" && waited === 0;
/** A make menu sits where the box was; that is seen to once it has gone. */
const closeMakeMenu = (f, name) => {
  if (name !== "a make menu") return;
  f.player.getPacketSender().closeCreationMenu();
  tick(f, 2);
};

for (const [talk, setting] of Object.entries(TALKS)) {
  test(`${talk}: a bank, a main interface, a modal or an input prompt over any line or menu ends the talk and stays`, async () => {
    // Continued on the tick it opened and on the next in turn, from line to line and from window to window.
    for (const [index, [name, [open, stays]]] of Object.entries(WINDOWS).entries()) for (const left of [false, true]) {
      for (let depth = 0, more = true; more; depth++) await each(async (t) => {
        const waited = (depth + index) % 2;
        const reached = await toLine(t, setting, depth);
        if (!reached) { more = false; return; }
        const { f, line, pick } = reached, group = groupOf(f), what = `${name}${left ? " after a move" : ""}, ${waited} ticks on, at "${line.text}"`;
        if (left) AWAY["a move"](f);
        const was = [saved(f), coins(f), startMessages(f).length, at(f)], said = f.said.length;
        open(f);
        tick(f, waited);
        await send(f, answerTo(f, line, group, pick));
        if (!wiped(name, line, waited)) assert.ok(stays(f), `${what}: it went`);
        tick(f, 3);
        if (!wiped(name, line, waited)) assert.ok(stays(f), `${what}: it went later`);
        await send(f, answerTo(f, line, group, pick));
        if (!wiped(name, line, waited)) assert.ok(stays(f), `${what}: it went with a second answer`);
        closeMakeMenu(f, name);
        assert.deepEqual(chatGone(f), [-1, false], what);
        assert.deepEqual([saved(f), coins(f), startMessages(f).length, at(f)], was, what);
        assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== line.text), [], what);
      });
    }
  });
}

test("another's box that comes and goes over a talk, unknown to it, leaves nobody held by the talk", async () => {
  for (const [talk, setting] of Object.entries(TALKS)) for (const waited of [0, 1]) await each(async (t) => {
    const { f } = await toLine(t, setting, 1), sender = f.player.getPacketSender(), owner = {};
    sender.withChatboxOwner(owner, () => h.core.StatementDialogue.send(f.player, OTHER_TEXT, false));
    tick(f, waited);
    sender.closeChatboxFor(owner);
    tick(f, 1);
    assert.deepEqual([...chatGone(f), f.player.hasBlockingInterface()], [-1, false, false], talk);
  });
});

test("a continue of a line the player has left closes nothing else, also under another box", async () => {
  for (const [talk, setting] of Object.entries(TALKS)) await each(async (t) => {
    const { f, line } = await toLine(t, setting, 1), what = `${talk} at "${line.text}"`, was = saved(f);
    AWAY["a move"](f);
    WINDOWS["a main interface"][0](f);
    OTHER_BOXES["a lone message box"](f);
    await send(f, { type: "dialogue_continue", ...OTHER_CONTINUES["a lone message box"] });
    tick(f, 2);
    assert.ok(WINDOWS["a main interface"][1](f), what);
    assert.deepEqual(chatGone(f), [-1, false], what);
    assert.deepEqual(saved(f), was, what);
  });
});

test("the rack's and the way out's questions end under a window, and with the player gone, and leave the window alone", async () => {
  for (const [question, id, answer] of [["the rack", LOC.RACK, "The Sword"], ["the way out", LOC.WAY_UP, "Yes, I don't mind starting this room again."]]) {
    for (const [name, [open, stays]] of Object.entries(WINDOWS)) for (const left of [false, true]) for (const waited of [0, 1]) await each(async (t) => {
      const f = visitor(t, 2), what = `${question}, ${name}${left ? " after a move" : ""}, ${waited} ticks on`;
      await climbDown(f);
      await click(f, id);
      await watch(f, () => h.shown(f)?.who === "menu");
      const line = h.shown(f), index = line.text.split("|").indexOf(answer) + 1;
      if (left) AWAY["a move"](f);
      const from = [!left, at(f)];
      open(f);
      tick(f, waited);
      await send(f, { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index });
      tick(f, 3);
      if (!wiped(name, line, waited)) assert.ok(stays(f), `${what}: it went`);
      closeMakeMenu(f, name);
      assert.deepEqual(chatGone(f), [-1, false], what);
      assert.deepEqual([inside(f), at(f)], from, what);
      assert.equal(f.player.getInventory().getAmount(7806), 0, what);
    });
  }
});
