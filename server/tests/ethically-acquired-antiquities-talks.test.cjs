// Run after `yarn build`: node --test tests/ethically-acquired-antiquities-talks.test.cjs
// Ethically Acquired Antiquities' talks with the player taken out of them, or with another chatbox or window over them: the talk
// is over and moves nothing on, and what came is left as it is. Ours: no public recording shows it.
const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
require("./helpers/clean-hook-log.cjs");
const E = require("./helpers/ethically-acquired.cjs");
const { h, begin, step, walkThrough, progress, chat, continueNow, TALKS, OTHERS, ELSE } = E;

const random = Math.random;
before(async () => {
  await E.setup();
  Math.random = () => 0; // the same visitor's answer and the same find each time
});
after(() => {
  Math.random = random;
  return h.teardown();
});

const HERE = ["notice", "herminius", "closer", "academic", "citizen", "crew", "artima", "sails", "betty", "haig", "pocket", "crate", "after", "the notes lost"];
/** The curator's "Ah..." is the talk's last line: the interrogation follows it. */
const last = (name) => (name === "found" ? "Ah..." : null);

async function nothingMore(f, was, said) {
  h.ticks(f, 8);
  assert.deepEqual(progress(f), was);
  assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
  assert.deepEqual([h.shown(f), chat(f), f.player.getInterfaceId()], [null, -1, -1]);
}

test("moved away, no line, box or option of any talk goes on", async () => {
  for (const name of Object.keys(TALKS)) {
    const count = await walkThrough(name, async (f, option) => {
      const was = progress(f), said = f.said.length;
      E.place(f, E.LUMBRIDGE);
      await step(f, option);
      await nothingMore(f, was, said);
    }, last(name));
    assert.ok(count > 0, name);
  }
});

test("carried off by a forced movement that has not landed, none goes on", async () => {
  for (const name of HERE) await walkThrough(name, async (f, option) => {
    const was = progress(f), said = f.said.length;
    E.force(f);
    await step(f, option);
    await nothingMore(f, was, said);
  });
});

test("dead, none goes on", async () => {
  for (const name of HERE) await walkThrough(name, async (f, option) => {
    const { stage, saved, xp } = progress(f), said = f.said.length;
    f.player.setHitpoints(0);
    f.player.appendDeath();
    await step(f, option);
    h.ticks(f, 12);
    const now = progress(f);
    assert.deepEqual([now.stage, now.saved, now.xp], [stage, saved, xp]);
    assert.deepEqual(f.said.slice(said).map(({ text }) => text), []);
  });
});

for (const [kind, [group, open]] of Object.entries(OTHERS)) {
  test(`${kind} opened over a talk ends it and stays`, async () => {
    for (const name of HERE) await walkThrough(name, async (f) => {
      const was = progress(f);
      open(f.player);
      const said = f.said.length;
      h.ticks(f, 8);
      assert.deepEqual([chat(f), f.player.getPacketSender().hasInputPrompt()], [group, kind === "an amount prompt"], "still up");
      assert.deepEqual(progress(f), was);
      assert.deepEqual(f.said.slice(said).filter(({ text }) => text !== ELSE && text !== "One|Two"), []);
    });
  });
  if (!E.continueOf[group]) continue;
  test(`${kind} opened over a talk and continued on the same tick moves nothing on`, async () => {
    for (const name of HERE) await walkThrough(name, async (f) => {
      const was = progress(f), said = f.said.length;
      open(f.player);
      await continueNow(f, group);
      await nothingMore(f, was, said);
    });
  });
}

test("the bank opened over a talk ends it and stays open", async () => {
  for (const name of HERE) await walkThrough(name, async (f) => {
    const was = progress(f), said = f.said.length;
    f.player.getBank(0).open();
    h.ticks(f, 8);
    assert.equal(f.player.getInterfaceId(), 12);
    assert.deepEqual(progress(f), was);
    assert.deepEqual([f.said.slice(said), h.shown(f), f.player.getDialogueManager().isActive()], [[], null, false]);
  });
});

test("the display's and the notes' windows leave a thought only with a player who closed them", async (t) => {
  const ways = {
    "a teleport": (f) => E.place(f, E.LUMBRIDGE),
    "a forced move": (f) => E.force(f),
    "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  };
  for (const [way, leave] of Object.entries(ways)) {
    const f = E.actor(t, { at: E.by.display });
    await E.click(f, E.DISPLAY);
    leave(f);
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 4);
    assert.deepEqual([f.said, h.stage(f)], [[], 0], way);
  }
});

test("only the quest's own state takes an NPC's talk: before and after it they have their own", async (t) => {
  for (const [npc, stages] of [[E.REGULUS, [0, 10, 38]], [E.ARTIMA, [0, 14, 38]], [E.BETTY, [0, 16]], [E.HAIG, [0, 20, 38]], [E.CREW, [0, 16, 38]], [E.STAN, [0, 14, 18, 38]]]) {
    for (const stage of stages) {
      const f = E.actor(t, { stage, at: E.at(npc) });
      const played = [];
      h.PM.createApi("EthicallyAcquiredPages").onCustomEvent("npc-dialogue:line", ({ player, playing }) => { if (player === f.player) played.push(playing?.page); });
      await E.talkTo(f, npc);
      assert.ok(h.shown(f), `${npc} talks at ${stage}`);
      assert.ok(!played.includes("Ethically Acquired Antiquities"), `${npc} at ${stage}`);
    }
  }
});

test("Curator Herminius talks of the museum again once the quest is over, not of the empty display", async (t) => {
  const f = E.actor(t, { stage: 38, at: E.at(E.HERMINIUS) });
  await E.talkTo(f, E.HERMINIUS);
  const menu = await E.until(f, (line) => line.who === "menu");
  assert.ok(menu.text.includes("Could you tell me more about the early history of Varlamore?"), menu.text);
  assert.ok(!menu.text.includes("empty display"), menu.text);
});

test("Haig stamps Dig Site letters and discusses The Golem before the diadem", async (t) => {
  for (const stage of [22, 24, 28, 30, 32, 34, 35, 36]) {
    const g = E.actor(t, { stage, at: E.at(E.HAIG), attributes: { "quest.the_golem.stage": 3, "quest.the_golem.letter": 3 } });
    await E.talkTo(g, E.HAIG);
    assert.match((await E.until(g, (line) => line.who === "menu")).text, /statuette/);
    const d = E.actor(t, { stage, at: E.at(E.HAIG), items: [682], attributes: { "quest.the_dig_site.stage": 1 } });
    await E.talkTo(d, E.HAIG);
    await E.until(d, E.says("There you go, good luck student"));
    assert.equal(E.count(d, 682), 0);
  }
});

test("Haig replaces a lost sealed Dig Site letter throughout the diadem investigation", async (t) => {
  for (let stage = 22; stage <= 36; stage++) {
    const f = E.actor(t, { stage, at: E.at(E.HAIG), attributes: {
      "quest.the_dig_site.stage": 1, "quest.the_dig_site.letter_stamped": true,
    } });
    await E.talkTo(f, E.HAIG);
    await E.until(f, E.says("I seem to have lost the letter of recommendation"));
    await h.continueLine(f);
    assert.match(h.shown(f).text, /^Yes, I saw you drop it/);
    assert.deepEqual([E.count(f, 683), h.stage(f)], [1, stage]);
  }
});

test("Haig's return talk is owned with or without Dig Site and Bone Voyage", async (t) => {
  for (const extra of [[], ["the_dig_site"], ["the_dig_site", "bone_voyage"]]) {
    const f = E.actor(t, { stage: 36, at: E.at(E.HAIG), done: [...E.DONE, ...extra] });
    await E.talkTo(f, E.HAIG);
    assert.ok(f.player.getDialogueManager().getOwner());
    assert.match((await E.until(f, (line) => line.who === "menu")).text, /About Xerna's Diadem/);
    f.player.getBank(0).open();
    h.tick(f);
    assert.deepEqual([f.player.getInterfaceId(), chat(f), f.player.getDialogueManager().isActive()], [12, -1, false]);
  }
});

for (const name of ["herminius", "tools", "menu"]) {
  const open = async (t) => {
    const f = await begin(name === "menu" ? "herminius" : name);
    t.after(() => f.leave());
    if (name === "menu") await E.until(f, (line) => line.who === "menu");
    return f;
  };
  test(`one creation menu replaces ${name} and survives a stale Continue`, async (t) => {
    const f = await open(t), group = chat(f);
    E.make(f);
    if (E.continueOf[group]) await continueNow(f, group);
    h.ticks(f, 3);
    assert.equal(chat(f), 270);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
  });
  test(`every modal target ends ${name} and stays mounted`, async (t) => {
    for (const target of E.MODALS) for (const type of [0, 3]) {
      const f = await open(t), sender = f.player.getPacketSender(), group = chat(f);
      sender.sendSubInterface(target, 383, type);
      assert.equal(f.player.getDialogueManager().isActive(), false);
      if (E.continueOf[group]) await continueNow(f, group);
      h.ticks(f, 3);
      assert.equal(sender.getSubInterfaceAt(target)?.groupId, 383);
      assert.equal(h.MultiChatboxPrompt.getPending(f.player), null);
    }
  });
  if (name === "tools") continue; // A lone final box would close even without prompt tracking.
  test(`a prompt answered before the next tick ends ${name}`, async (t) => {
    for (const amount of [true, false]) {
      const f = await open(t), group = chat(f), was = progress(f);
      await E.answerPrompt(f, amount);
      if (E.continueOf[group]) await continueNow(f, group);
      else await h.choose(f, "Could you tell me more about that empty display?");
      h.tick(f);
      assert.deepEqual([chat(f), progress(f)], [-1, was]);
    }
  });
}

for (const [name, group] of [["closer", 229], ["crate", 193]]) {
  for (const amount of [true, false]) test(`a same-turn ${amount ? "amount" : "text"} prompt stops ${name} before its next line`, async (t) => {
    const f = await begin(name);
    t.after(() => f.leave());
    assert.equal(chat(f), group);
    const was = progress(f), said = f.said.length;
    await E.answerPrompt(f, amount);
    await continueNow(f, group);
    await nothingMore(f, was, said);
  });
}

test("the last tools box closes only its own talk", async (t) => {
  const f = await begin("tools");
  t.after(() => f.leave());
  E.clear(f);
  await h.continueLine(f);
  assert.equal(chat(f), -1);
  assert.equal(f.calls.some((call) => call.name === "sendInterfaceRemoval"), false);
});
