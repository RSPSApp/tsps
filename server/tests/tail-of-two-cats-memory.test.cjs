// Normal world 551 rev 243 f9b30c6f79494ebc8a358e863230864c t695–758 and t928–947.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "a_tail_of_two_cats";
before(() => h.setup([[2853, 3459], [3300, 2785]]));
after(() => h.teardown());

function actor(t, stage) {
  const f = h.actor(t, { stage, at: stage === 5 ? [2853, 3459, 0] : [3300, 2785, 0],
    done: ["gertrudes_cat", "ictlharins_little_helper"] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(6544, 1));
  const request = { player: f.player, itemId: 7583, following: false };
  h.PM.emitCustomEvent("pets:summon", request);
  assert.equal(request.following, true);
  return f;
}
const group = f => f.player.getPacketSender().getChatboxGroupId();
const chores = f => f.player.getInventory().getAmount(6545);

function recordHeads(f) {
  const heads = [];
  const sender = f.player.getPacketSender();
  const send = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (widget, id) => {
    if (widget === ((217 << 16) | 2) || widget === ((231 << 16) | 2)) heads.push(id);
    return send(widget, id);
  };
  return heads;
}

test("Bob unlocks the Sphinx on the cat's laugh, after the Devourer exchange", async t => {
  const f = actor(t, 5);
  const bob = h.spawn(f, 4113, [2852, 3459, 0]);
  await h.talk(f, bob);
  assert.equal(h.shown(f)?.text, "Hi Bob!");
  assert.equal(h.stage(f), 5);
  await h.dispatch(f, { type: "move", x: 2853, y: 3460, running: false });
  assert.equal(h.stage(f), 5);
  const heads = recordHeads(f);
  await h.talk(f, bob);
  for (let i = 0; i < 16; i++) {
    assert.equal(h.stage(f), 5);
    await h.continueLine(f);
  }
  assert.equal(h.shown(f)?.text, "Hehe!");
  assert.equal(h.shown(f)?.npcId, 5597);
  assert.equal(h.stage(f), 6);
  for (let i = 0; i < 4; i++) await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Bye.");
  assert.equal(h.shown(f)?.npcId, 4113);
  assert.deepEqual(heads, [567, 610, 575, 567, 610, 588, 589, 610, 588, 610, 589, 610, 610, 588, 589, 605, 605, 590, 575, 588, 610]);
});

/** Asks the Sphinx up to the cutscene choice and picks `answer`. */
async function atCutsceneChoice(t, answer) {
  const f = actor(t, 6);
  const sphinx = h.spawn(f, 4209, [3300, 2783, 0]);
  await h.talk(f, sphinx);
  f.heads = recordHeads(f);
  for (let i = 0; i < 35; i++) {
    const line = h.shown(f);
    if (!line) assert.fail(JSON.stringify(f.said.slice(-3)));
    if (line.who !== "menu") await h.continueLine(f);
    else if (line.text.includes("Skip cutscene")) {
      await h.choose(f, answer ?? line.text.split("|").find(text => /^view the cutscene/i.test(text)));
      return f;
    } else await h.choose(f, "Ask the Sphinx for help for Bob.");
  }
  assert.fail("No cutscene choice");
}
const summary = t => atCutsceneChoice(t, "Skip cutscene and view summary.");

for (const [option, name] of [[0, "teleport"], [1, "no teleport"]]) {
  test(`after the full cutscene (${name}), no room for the chore list leaves the chores unstarted`, async t => {
    const f = await atCutsceneChoice(t, null), inv = f.player.getInventory();
    for (let i = 0; i < 28; i++) inv.add(new h.core.Item(1511, 1), false);
    for (let i = 0; i < 90 && h.shown(f) && h.shown(f).who !== "menu"; i++) await h.continueLine(f);
    assert.equal(h.shown(f)?.who, "menu");
    await h.choose(f, h.shown(f).text.split("|").filter(text => !/select an option/i.test(text))[option]);
    for (let i = 0; i < 4 && h.shown(f); i++) await h.continueLine(f);
    assert.equal(h.stage(f), 6);
    assert.equal(chores(f), 0);
    assert.equal(f.player.getLocation().getX(), 3300, "the player stays by the Sphinx");
  });
}

test("the two summary boxes lead directly to one chore list without a teleport", async t => {
  const f = await summary(t);
  assert.deepEqual(f.heads, [588, 588, 571, 571, 589, 554, 567, 590, 575, 605, 567, 554, 588, 610, 588, 590, 610, 614, 588]);
  assert.equal(group(f), 229, JSON.stringify(h.shown(f)));
  assert.match(h.shown(f).text, /Cutscene Summary.*Bob has$/);
  assert.equal(chores(f), 0);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "asked you to look after Unferth whilst he is away.");
  assert.equal(h.stage(f), 6);
  await h.continueLine(f);
  assert.equal(group(f), 193);
  assert.ok(f.calls.some(c => c.tick === f.tick && c.name === "sendItemOnInterfaces" &&
    c.args[0] === ((193 << 16) | 1) && c.args[1] === 6545 && c.args[2] === 400));
  assert.equal(h.shown(f).text, "Bob has given you a list of chores to help look after Unferth.");
  assert.equal(h.stage(f), 10);
  assert.equal(chores(f), 1);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
  assert.equal(f.player.getLocation().getX(), 3300);
  assert.equal(chores(f), 1);
});

test("walking away from the summary keeps the Sphinx conversation available", async t => {
  const f = await summary(t);
  await h.continueLine(f);
  await h.dispatch(f, { type: "move", x: 3301, y: 2785, running: false });
  await h.dispatch(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
  assert.equal(h.stage(f), 6);
  assert.equal(chores(f), 0);
});

test("no room for the chore list leaves the summary retryable", async t => {
  const f = await summary(t);
  await h.continueLine(f);
  const inv = f.player.getInventory();
  for (let i = 0; i < 28; i++) inv.add(new h.core.Item(1511, 1), false);
  assert.equal(inv.getFreeSlots(), 0);
  await h.continueLine(f);
  assert.equal(h.stage(f), 6);
  assert.equal(chores(f), 0);
  assert.notEqual(group(f), 193);
});

// World 550, rev 243, dee90af81a064f0c9aef3eb9bf6127e5 t17661 and t17880.
for (const [npc, stage, option, trigger] of [
  [3500, 3, "Ask about Bob's parents.", "No, sorry. If it's a legend, it's Reldo"],
  [4242, 4, "I have a cat related question.", "Let's ask Bob!"],
]) {
  async function ask(f) {
    await h.talk(f, h.spawn(f, npc, [3300, 2784, 0]));
    for (let i = 0; i < 4 && h.shown(f)?.who !== "menu"; i++) await h.continueLine(f);
    await h.choose(f, option);
  }

  test(`${option} advances only on the recorded lead`, async t => {
    const f = actor(t, stage);
    const heads = recordHeads(f);
    await ask(f);
    for (let i = 0; i < 50; i++) {
      const line = h.shown(f);
      assert.ok(line, JSON.stringify(f.said.slice(-3)));
      if (line.text.startsWith(trigger)) {
        assert.equal(h.stage(f), stage + 1);
        assert.equal(f.player.getPacketSender().getVarbit(1028), stage === 3 ? 25 : 30);
        assert.equal(heads.at(-1), stage === 3 ? 590 : 605);
        if (stage === 4) assert.equal(line.npcId, 5597);
        return;
      }
      assert.equal(h.stage(f), stage, line.text);
      await h.continueLine(f);
    }
    assert.fail("missing lead");
  });

  test(`${option} can be interrupted before the lead`, async t => {
    const f = actor(t, stage);
    await ask(f);
    await h.dispatch(f, { type: "move", x: 3301, y: 2785, running: false });
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), stage);
  });

  test(`${option} without catspeak leaves the lead available`, async t => {
    const f = actor(t, stage);
    f.player.getEquipment().deleteNumber(6544, 1);
    await ask(f);
    for (let i = 0; i < 10 && h.shown(f); i++) await h.continueLine(f);
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), stage);
  });
}

test("finding Bob unlocks Gertrude only when the cat suggests visiting her", async t => {
  const f = actor(t, 2);
  const bob = h.spawn(f, 4113, [3300, 2784, 0]);
  await h.talk(f, bob);
  assert.equal(h.stage(f), 2);
  await h.dispatch(f, { type: "move", x: 3301, y: 2785, running: false });
  assert.equal(h.stage(f), 2);
  const heads = recordHeads(f);
  await h.talk(f, bob);
  for (let i = 0; i < 55; i++) {
    const line = h.shown(f);
    assert.ok(line, JSON.stringify(f.said.slice(-3)));
    if (line.text.includes("let's go and talk to Gertrude!")) {
      assert.equal(h.stage(f), 3);
      assert.equal(f.player.getPacketSender().getVarbit(1028), 20);
      assert.equal(line.npcId, 5597);
      assert.equal(heads.at(-1), 589);
      return;
    }
    assert.equal(h.stage(f), 2, line.text);
    await h.continueLine(f);
  }
  assert.fail("missing Gertrude lead");
});

// World 551, rev 243, 921226 tick 509: the holiday scene unlocks its track.
test("Bob's holiday scene unlocks Bob's on Holiday", async t => {
  const f = actor(t, 50);
  await h.talk(f, h.spawn(f, 4113, [3300, 2783, 0]));
  const unlock = () => f.messages.filter(({ text }) => /^You have unlocked a new music track: .*Bob's on Holiday/.test(text));
  for (let i = 0; i < 8 && unlock().length === 0; i++) await h.continueLine(f);
  assert.equal(unlock().length, 1);
});
