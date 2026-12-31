// Run after `yarn build`: node --test tests/tail-of-two-cats-talks.test.cjs
// A Tail of Two Cats: a line, box or menu left open goes on to nothing once its player is out of the talk.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const { h, ITEM, NPC, REGIONS, actor, talkTo, count, group, kept, WAYS_OUT, WINDOWS, CLICKS } = require("./tail-of-two-cats-harness.cjs");

const hookErrors = [], { error } = console;
before(async () => {
  console.error = (...args) => {
    if (/hook failed|failed \(/.test(String(args[0]))) hookErrors.push(args.map(String).join(" "));
    error(...args);
  };
  await h.setup(REGIONS);
});
after(() => {
  h.teardown();
  console.error = error;
  assert.deepEqual(hookErrors, []);
});

/** Every box whose Continue moves the quest on: { stage, npc, the line before }. */
const BOXES = {
  "Bob's kittenhood (20)": { stage: 2, npc: NPC.BOB, shows: "Nothing! The furthest back I can remember" },
  "Robert the Strong, to Gertrude (25)": { stage: 3, npc: NPC.GERTRUDE, shows: "Hmm... Gertrude, do you know anything" },
  "\"Bob?!\", to Reldo (30)": { stage: 4, npc: NPC.RELDO, shows: "Bob?!" },
  "the Devourer, to Bob (35)": { stage: 5, npc: NPC.BOB, shows: "Well no... I was hypnotised!" },
  "\"We can't let Bob see him like this!\" (50)": { stage: 20, npc: NPC.UNFERTH, shows: "We can't let Bob see him like this!" },
  "the package under the bed (70)": { stage: 60, npc: NPC.UNFERTH, shows: "Before you go, I found the strangest thing." },
};
async function up(t, { stage, npc, shows }) {
  const f = actor(t, stage);
  await talkTo(f, npc, shows);
  return f;
}

for (const [name, box] of Object.entries(BOXES)) {
  test(`${name}: goes on for a player who stays`, async (t) => {
    const f = await up(t, box);
    await h.continueLine(f);
    assert.ok(h.stage(f) > box.stage);
  });

  test(`${name}: continued by a player taken out of it, nothing goes on`, async (t) => {
    for (const [how, leave] of Object.entries(WAYS_OUT)) for (const wait of [0, 2]) {
      const f = await up(t, box), was = kept(f), what = `${how}, ${wait ? "two ticks later" : "in the same tick"}`;
      leave(f);
      if (wait) h.ticks(f, wait);
      if (h.shown(f)) await h.continueLine(f);
      h.tick(f);
      assert.equal(h.shown(f), null, `${what}: no line or menu follows`);
      assert.ok(!f.player.getDialogueManager().isActive(), `${what}: no talk is left`);
      assert.equal(kept(f), was, what);
    }
  });

  test(`${name}: a click elsewhere or a logout moves nothing on`, async (t) => {
    for (const [click, packet] of Object.entries(CLICKS)) {
      const f = await up(t, box), was = kept(f);
      await f.connection.dispatch([packet(f)]);
      h.ticks(f, 2);
      assert.equal(kept(f), was, click);
      if (h.shown(f)) continue;
      await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]);
      h.ticks(f, 2);
      assert.equal(kept(f), was, `${click}, then a Continue of the closed line`);
    }
    const f = await up(t, box), was = kept(f);
    f.player.onLogout();
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    h.ticks(f, 2);
    assert.equal(kept(f), was, "a logout");
  });

  test(`${name}: a window opened over it ends it and stays open`, async (t) => {
    for (const [window, [open, isUp]] of Object.entries(WINDOWS)) {
      const f = await up(t, box), was = kept(f);
      open(f);
      h.ticks(f, 2);
      assert.deepEqual([isUp(f), h.shown(f), f.player.getDialogueManager().isActive()], [true, null, false], window);
      assert.equal(kept(f), was, window);
    }
  });
}

test("Bob's voyage moves the player to Unferth's house, and his talk goes on to its last line", async (t) => {
  const f = actor(t, 50);
  await talkTo(f, NPC.BOB, "Wonderful!");
  for (let i = 0, idle = 0; i < 300 && idle < 130 && h.shown(f)?.text !== "Phew!"; i++) {
    if (h.shown(f)) { idle = 0; await h.continueLine(f); } else { idle++; h.tick(f); }
  }
  assert.deepEqual([h.shown(f)?.text, h.stage(f)], ["Phew!", 60]);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.deepEqual([h.shown(f), group(f)], [null, -1]);
});

test("another box in a talk's place stays, and its Continue is its own", async (t) => {
  const { DialogueChainBuilder, StatementDialogue, ActionDialogue } = h.core;
  for (const [name, box] of Object.entries(BOXES)) {
    const f = await up(t, box), was = kept(f);
    let went = 0;
    f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new StatementDialogue(0, "Another box."))
      .add(new ActionDialogue(1, { execute() { went++; f.player.getPacketSender().sendInterfaceRemoval(); } })));
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, "Another box.", name);
    await h.continueLine(f);
    h.tick(f);
    assert.deepEqual([went, h.shown(f), kept(f)], [1, null, was], name);
  }
});

const PICKER = 140, NURSE = (PICKER << 16) | 2;
const pickNurse = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: NURSE, childIndex: -1 }]);
const openPicker = async (t) => {
  const f = actor(t, 30);
  await talkTo(f, NPC.APOTHECARY, "Easy, make sure", ["Talk about A Tail of Two Cats."]);
  await h.continueLine(f);
  assert.equal(group(f), PICKER);
  return f;
};
test("the Apothecary's hats stay up for a player who stays, and give the one picked", async (t) => {
  const f = await openPicker(t);
  h.ticks(f, 5);
  assert.equal(group(f), PICKER);
  await pickNurse(f);
  h.tick(f);
  assert.equal(h.stage(f), 40);
});
test("the Apothecary's hats give nothing to a player taken away from them", async (t) => {
  for (const [how, leave] of Object.entries(WAYS_OUT)) {
    const f = await openPicker(t), was = kept(f);
    leave(f);
    h.ticks(f, 2);
    await pickNurse(f);
    h.ticks(f, 2);
    assert.deepEqual([kept(f), group(f)], [was, -1], how);
  }
});

test("inspecting the table finishes its message without leaving a dialogue or throwing in the start hook", async (t) => {
  const f = actor(t, 10, { at: [2920, 3557, 0] });
  await h.dispatch(f, { type: "object_option", id: 9435, x: 2920, y: 3556, clickType: 1 });
  assert.equal(f.messages.at(-1)?.text, "The table has an empty cake stand and empty milk glass on it.");
  assert.equal(f.player.getDialogueManager().isActive(), false);
  assert.deepEqual(hookErrors, []);
});

for (const [kind, reply] of [["amount", { type: "dialogue_amount", amount: 7 }], ["text", { type: "dialogue_input", value: "cats" }]]) {
  for (const wait of [0, 1]) test(`${kind} reply after ${wait} ticks retires the old line and allows a fresh talk`, async (t) => {
    const box = Object.values(BOXES)[0], f = await up(t, box), was = kept(f), answers = [];
    const action = { execute: (value) => answers.push(value) };
    const sender = f.player.getPacketSender(), widgetId = (group(f) << 16) | 5;
    if (kind === "amount") {
      f.player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Name?");
    }
    h.ticks(f, wait);
    assert.ok(sender.hasInputPrompt());
    await f.connection.dispatch([reply, { type: "dialogue_continue", widgetId, childIndex: -1 }]);
    f.connection.processTurnPackets();
    assert.deepEqual(answers, [reply.amount ?? reply.value]);
    assert.equal(sender.hasInputPrompt(), false);
    h.tick(f);
    assert.deepEqual([kept(f), group(f), h.shown(f)], [was, -1, null]);
    await h.converse(f, () => h.talk(f, f.npc));
    assert.equal(h.stage(f), 3);
  });
}

function store(f, id, where) {
  const { Item, ItemOnGroundManager } = h.core;
  const { player } = f;
  if (where === "bank") return player.getBank(0).add(new Item(id, 1), false);
  if (where === "ground") return ItemOnGroundManager.registerLocation(player, new Item(id, 1), player.getLocation().clone());
  const state = () => {
    const held = { player, grave: null, office: [] };
    h.PM.emitCustomEvent("gravestones:state", held);
    return held;
  };
  const home = player.getLocation().clone();
  player.getInventory().adds(4151, 3); // three whips kept on death
  player.getInventory().adds(id, 1);
  h.PM.emitCustomEvent("gravestones:met-death", { player });
  WAYS_OUT.dead(f);
  for (let i = 0; i < 60 && player.isDyingReturn(); i++) h.tick(f);
  assert.ok(state().grave?.items.some((item) => item.id === id));
  if (where === "office") {
    player.getAttribute("gravestones:grave").duration = 1;
    for (let i = 0; i < 60 && state().grave; i++) h.tick(f);
    assert.ok(state().office.some((item) => item.id === id));
  }
  player.moveTo(home);
  h.ticks(f, 2);
}

for (const [id, npc, stage, last] of [
  [6547, NPC.APOTHECARY, 40, "No problem, I get plenty of these"],
  [ITEM.NURSE_HAT, NPC.APOTHECARY, 40, "No problem, I get plenty of these"],
  [ITEM.MOUSE_TOY, NPC.BOB, 70, "You're welcome!"],
  [ITEM.PRESENT, NPC.BOB, 70, "You're welcome!"],
  [ITEM.AMULET_E, NPC.HILD, 70, "Good. Give me the amulet"],
]) {
  const picks = npc === NPC.APOTHECARY ? ["Talk about A Tail of Two Cats."] : [];
  for (const where of ["bank", "ground", "grave", "office", "mid-talk"]) {
    test(`no replacement for ${id} in ${where}`, async (t) => {
      const f = actor(t, stage, { amulet: null, cat: null, attributes: { "quest.a_tail_of_two_cats.hat": 1 } });
      if (where !== "mid-talk") store(f, id, where);
      f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(ITEM.AMULET, 1));
      f.player.getInventory().adds(ITEM.DEATH_RUNE, 5);
      const was = kept(f);
      if (where === "mid-talk") {
        await talkTo(f, npc, last, picks);
        store(f, id, "ground");
        await h.converse(f, () => h.continueLine(f));
      } else {
        const target = h.spawn(f, npc, [2920, 3557, 0]);
        await h.converse(f, async () => {
          await h.talk(f, target);
          for (let i = 0; i < 5 && h.shown(f)?.who !== "menu" && h.shown(f); i++) await h.continueLine(f);
          if (picks.length && h.MultiChatboxPrompt.getPending(f.player)?.options.includes(picks[0])) await h.choose(f, picks[0]);
        });
        assert.ok(!f.said.some((line) => line.text.startsWith(last)));
      }
      assert.equal(kept(f), was);
      assert.equal(f.player.getEquipment().get(h.core.Equipment.AMULET_SLOT).getId(), ITEM.AMULET);
    });
  }
}

test("a hat acquired while choosing prevents a second hat and keeps the stage", async (t) => {
  const f = await openPicker(t), was = kept(f);
  store(f, 6547, "bank");
  await pickNurse(f);
  h.ticks(f, 2);
  assert.equal(kept(f), was);
});

const reply = (groupId, childId, type = "dialogue_continue", option = -1) => {
  const widgetId = (groupId << 16) | childId;
  return type === "dialogue_continue" ? { type, widgetId, childIndex: option }
    : { type, widgetId, groupId, childId, buttonNum: 1, opId: 1, slot: option, itemId: -1 };
};

test("two queued Continues on Unferth's greeting stop at Meow", async (t) => {
  const f = actor(t, 0);
  await talkTo(f, NPC.UNFERTH, "Hello, I see");
  await f.connection.dispatch([reply(231, 5), reply(231, 5)]);
  h.tick(f);
  assert.equal(h.shown(f)?.text, "Meow.");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "Indeed I do! Do you have a cat?");
});

test("a direct Continue without queued metadata still answers Unferth", async (t) => {
  const f = actor(t, 0);
  await talkTo(f, NPC.UNFERTH, "Hello, I see");
  await f.connection.dispatch([reply(231, 5)], true);
  assert.equal(h.shown(f)?.text, "Meow.");
});

function replaceLine(f) {
  const { DialogueChainBuilder, NpcDialogue } = h.core;
  f.player.getDialogueManager().startDialogues(new DialogueChainBuilder().add(new NpcDialogue(0, 4237, "Replacement.")), {});
}

for (const line of ["Hello, I see", "Meow."]) {
  test(`a queued Continue from ${line} leaves another owner's new line alone`, async (t) => {
    const f = actor(t, 0);
    await talkTo(f, NPC.UNFERTH, line);
    await f.connection.dispatch([reply(231, 5)]);
    replaceLine(f);
    f.connection.processTurnPackets();
    assert.equal(h.shown(f)?.text, "Replacement.");
    await h.continueLine(f);
    assert.equal(h.shown(f), null);
  });
}

for (const from of ["another owner", "no box"]) {
  test(`a queued Continue from ${from} cannot answer Unferth's greeting`, async (t) => {
    const f = actor(t, 0), npc = h.spawn(f, NPC.UNFERTH, [2920, 3557, 0]);
    if (from === "another owner") replaceLine(f);
    await f.connection.dispatch([reply(231, 5)]);
    h.PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getContentId(f.player), action: "Talk-to", clickType: 1, handled: false });
    assert.match(h.shown(f)?.text, /^Hello, I see/);
    f.connection.processTurnPackets();
    assert.match(h.shown(f)?.text, /^Hello, I see/);
    await h.continueLine(f);
    assert.equal(h.shown(f)?.text, "Meow.");
  });
}

// Drain separate dispatches without a tick or a yield between a choice and the next click.
function drain(f, packet) {
  const queued = f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  return queued;
}

async function replaceAfterChoice(f, groupId, childId, box) {
  assert.equal(group(f), groupId);
  const queued = f.connection.dispatch([reply(groupId, childId)]);
  f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(box), {});
  f.connection.processTurnPackets();
  await queued;
  assert.equal(h.shown(f)?.text, "Replacement.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
}

const offerHelp = "Tell you what. I'll help you!";
const sphinxMenu = (f) => talkTo(f, NPC.SPHINX, "View the cutscene", ["Ask the Sphinx for help for Bob."]);

test("the Sphinx's queued choice cannot answer another prompt", async (t) => {
  for (const type of ["dialogue_continue", "widget_action"]) {
    const f = actor(t, 6);
    await sphinxMenu(f);
    assert.equal(group(f), 219);
    await f.connection.dispatch([reply(219, 1, type, 1)]);
    let answers = 0;
    h.MultiChatboxPrompt.showPrompt("other", f.player, "Replacement?", ["Answer", () => answers++]);
    f.connection.processTurnPackets();
    assert.equal(answers, 0);
    await h.choose(f, "Answer");
    assert.equal(answers, 1);
  }
});

for (const type of ["dialogue_continue", "widget_action"]) {
  test(`immediate ${type} accepts Unferth's offer`, async (t) => {
    const f = actor(t, 0);
    await talkTo(f, NPC.UNFERTH, "Never mind.");
    const opening = drain(f, reply(217, 5));
    assert.equal(group(f), 219);
    const answer = drain(f, reply(219, 1, type, 1));
    assert.equal(h.shown(f)?.text, offerHelp);
    await Promise.all([opening, answer]);
  });

  test(`immediate ${type} opens the Sphinx summary`, async (t) => {
    const f = actor(t, 6);
    await sphinxMenu(f);
    assert.equal(group(f), 219);
    const answer = drain(f, reply(219, 1, type, 2));
    assert.equal(group(f), 229);
    assert.match(h.shown(f).text, /Cutscene Summary.*Bob has$/);
    await answer;
  });

  test(`after ${type} selects Skip, a stale summary Continue leaves the replacement open`, async (t) => {
    const f = actor(t, 6);
    await sphinxMenu(f);
    h.tick(f);
    const answer = drain(f, reply(219, 1, type, 2));
    await replaceAfterChoice(f, 229, 4, new h.core.StatementDialogue(0, "Replacement."));
    await answer;
  });

  test(`queued ${type} cannot answer Unferth's unseen offer`, async (t) => {
    const f = actor(t, 0);
    await talkTo(f, NPC.UNFERTH, "Never mind.");
    const shared = t.mock.method(h.MultiChatboxPrompt, "handleInterfaceActionClick");
    await f.connection.dispatch([reply(217, 5), reply(219, 1, type, 1)]);
    h.tick(f);
    const stale = shared.mock.calls.find(({ arguments: [event] }) => event.groupId === 219);
    assert.equal(stale?.arguments[0].clickedMount, null);
    assert.equal(stale.result, true);
    assert.deepEqual(h.MultiChatboxPrompt.getPending(f.player)?.options, ["Yes.", "No."]);
    await h.choose(f, "Yes.");
    assert.equal(h.shown(f)?.text, offerHelp);
  });

  test(`an intervening amount prompt invalidates an immediate ${type} choice`, async (t) => {
    const f = actor(t, 6);
    await sphinxMenu(f);
    const sender = f.player.getPacketSender(), answers = [];
    f.player.setEnteredAmountAction({ execute: (value) => answers.push(value) });
    sender.sendEnterAmountPrompt("How many?");
    const amount = drain(f, { type: "dialogue_amount", amount: 7 });
    assert.deepEqual(answers, [7]);
    assert.equal(sender.hasInputPrompt(), false);
    assert.equal(group(f), 219);
    const answer = drain(f, reply(219, 1, type, 2));
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), 6);
    await Promise.all([amount, answer]);
  });

  for (const [button, hat] of [[2, ITEM.NURSE_HAT], [3, 6547]]) {
    test(`after ${type} selects 140:${button}, a stale item Continue leaves the replacement open`, async (t) => {
      const f = actor(t, 30);
      await talkTo(f, NPC.APOTHECARY, "Easy, make sure", ["Talk about A Tail of Two Cats."]);
      const opening = drain(f, reply(231, 5));
      assert.equal(group(f), PICKER);
      const answer = drain(f, reply(PICKER, button, type));
      assert.deepEqual([h.stage(f), count(f, hat)], [40, 1]);
      await replaceAfterChoice(f, 193, 0, new h.core.ItemStatementDialogue(0, 227, "Replacement."));
      await Promise.all([opening, answer]);
    });

    test(`queued ${type} cannot pick unseen hat 140:${button}`, async (t) => {
      const f = actor(t, 30);
      await talkTo(f, NPC.APOTHECARY, "Easy, make sure", ["Talk about A Tail of Two Cats."]);
      const click = () => reply(PICKER, button, type);
      await f.connection.dispatch([reply(231, 5), click()]);
      h.tick(f);
      assert.deepEqual([group(f), h.stage(f), count(f, ITEM.NURSE_HAT), count(f, 6547)], [PICKER, 30, 0, 0]);
      await f.connection.dispatch([click()]);
      h.tick(f);
      assert.deepEqual([h.stage(f), count(f, hat)], [40, 1]);
    });
  }
}

test("Meow's queued Continue cannot reach a replacement in the same stack", async (t) => {
  const f = actor(t, 0);
  await talkTo(f, NPC.UNFERTH, "Hello, I see");
  await f.connection.dispatch([reply(231, 5)]);
  f.connection.processTurnPackets();
  assert.equal(h.shown(f)?.text, "Meow.");
  // dispatch queues synchronously. Do not yield between opening Meow and replacing it.
  const queued = f.connection.dispatch([reply(231, 5)]);
  replaceLine(f);
  f.connection.processTurnPackets();
  await queued;
  assert.equal(h.shown(f)?.text, "Replacement.");
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
});

test("a queued player Continue cannot skip Never mind", async (t) => {
  const f = actor(t, 0);
  await talkTo(f, NPC.UNFERTH, "Whaa...");
  await f.connection.dispatch([reply(231, 5), reply(217, 5)]);
  f.connection.processTurnPackets();
  assert.equal(h.shown(f)?.text, "Never mind.");
  await h.continueLine(f);
  assert.equal(group(f), 219);
});

test("two queued summary Continues stop on the second statement", async (t) => {
  const f = actor(t, 6);
  await talkTo(f, NPC.SPHINX, "<col=000080>Cutscene Summary", ["Ask the Sphinx for help for Bob.", "Skip cutscene and view summary."]);
  await f.connection.dispatch([reply(229, 4), reply(229, 4)]);
  f.connection.processTurnPackets();
  assert.equal(h.shown(f)?.text, "asked you to look after Unferth whilst he is away.");
  assert.equal(h.stage(f), 6);
  await h.continueLine(f);
  assert.equal(h.stage(f), 10);
});

test("a queued Continue cannot advance Bob while logout awaits world removal", async (t) => {
  const f = actor(t, 2);
  await talkTo(f, NPC.BOB, "Nothing! The furthest back I can remember");
  await f.connection.dispatch([reply(group(f), 5)]);
  f.player.requestLogout();
  assert.equal(f.player.isRegistered(), true);
  assert.equal(f.player.isLeavingWorld(), true);
  f.connection.processTurnPackets();
  const stage = h.stage(f);
  h.core.World.process();
  assert.equal(f.player.isRegistered(), false);
  assert.deepEqual([stage, h.stage(f)], [2, 2]);
});
