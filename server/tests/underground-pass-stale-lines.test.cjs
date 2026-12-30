// Run after `yarn build`: node --test tests/underground-pass-stale-lines.test.cjs
// Underground Pass's talks left behind: the player is moved, sets off on a teleport or dies with a line, menu or item box
// still up, or a box of another feature takes its place, and then answers. No stage, item or line may follow. Real clicks
// on the NPCs, real packets, plugins, cache and map; the rule is ours.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const BITS = "quest.underground_pass.ibanmulti", LUMBRIDGE = [3222, 3218, 0], VARROCK = [3212, 3424, 0];
/** Who, the stage, the tile, the answers to its menus. */
const TALKS = {
  "King Lathas, the start": { npc: 9228, stage: 0, at: [2579, 3292, 1], picks: ["I am. What's our plan?", "Yes."] },
  "King Lathas, the end": { npc: 9228, stage: 10, at: [2579, 3292, 1], picks: ["Sounds good. See you later."] },
  "Koftik outside": { npc: 4528, stage: 1, at: [2435, 3314, 0], picks: ["Tell me more..."] },
  "Koftik at the bridge": { npc: 4529, stage: 2, at: [2448, 9716, 0], picks: [] },
  "Sir Jerro": { npc: 9210, stage: 5, at: [2423, 9719, 0], picks: [] },
  "Niloof": { npc: 4551, stage: 6, at: [2315, 9801, 0], picks: [] },
  "Klank": { npc: 4552, stage: 7, at: [2319, 9807, 0], picks: [] },
  "Kamen": { npc: 4553, stage: 7, at: [2325, 9803, 0], picks: ["Yes please.", "Yes please!", "Yes."] },
  "Niloof, after the witch's house": { npc: 4551, stage: 8, at: [2315, 9801, 0], picks: [], silent: true },
  "Koftik at the grid": { npc: 4530, stage: 3, at: [2437, 9714, 0], picks: [], silent: true },
  "Koftik below the well": { npc: 8977, stage: 4, at: [2417, 9660, 0], picks: [], silent: true },
  "Koftik in the lair": { npc: 4531, stage: 6, at: [2175, 4725, 1], picks: [] },
  "Koftik after Iban's end": { npc: 4532, stage: 10, at: [2145, 4647, 1], picks: [] },
  "Koftik after the quest": { npc: 4528, stage: 11, at: [2435, 3314, 0], picks: [], silent: true },
};

before(async () => {
  h.key = "underground_pass";
  await h.setup([...Object.values(TALKS).map(({ at }) => at), LUMBRIDGE, VARROCK]);
});
after(() => h.teardown());

const exits = require("./underground-pass-exits-harness.cjs")(() => h.core);
const state = (f) => JSON.stringify([h.stage(f), Number(f.player.getAttribute(BITS)) | 0,
  f.player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => [item.getId(), item.getAmount()])]);
/** Without what a death took. */
const progress = (f) => JSON.stringify([h.stage(f), Number(f.player.getAttribute(BITS)) | 0]);

/**
 * Every way out of a talk: by the thing itself, and by a window or another feature's box over it. `stays`: whether what came
 * is still up. The side tab alone leaves the talk as it was.
 */
const LEAVES = {
  ...Object.fromEntries(Object.entries({ ...exits.LEAVE, ...exits.TELEPORTS, ...exits.CLICKS }).filter(([way]) => way !== "a side tab").map(([way, act]) => [way, { act }])),
  "moved away and back": { act: (f, at) => { exits.LEAVE["moved away"](f); f.player.moveTo(new h.core.Location(...at)); } },
  ...Object.fromEntries(Object.entries(exits.WINDOWS).map(([way, [act, stays]]) => [way, { act, stays }])),
  "another feature's box": { act: exits.otherBox, stays: exits.otherUp },
};

function answer(f, picks) {
  const menu = h.MultiChatboxPrompt.getPending(f.player);
  if (menu) {
    const pick = Math.max(0, menu.options.findIndex((option) => picks.includes(option)));
    return { type: "dialogue_continue", widgetId: h.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: pick + 1 };
  }
  const group = f.player.getPacketSender().getChatboxGroupId();
  const child = [231, 217].includes(group) ? 5 : group === 229 ? 4 : 0;
  return { type: "dialogue_continue", widgetId: (group << 16) | child, childIndex: -1 };
}
const send = async (f, packet) => { await f.connection.dispatch([packet]); h.tick(f); };

/** Takes an actor and its NPCs out of the world. */
function leave(f) {
  const { World, TaskManager } = h.core;
  for (const npc of f.npcs.splice(0)) World.getNpcs().remove(npc);
  TaskManager.cancelTasks(f.player.getIndex());
  TaskManager.cancelTasks(f.player);
  World.getPlayers().remove(f.player);
  World.getNpcs().releaseHeldSlots(); // as the end of a world cycle does
}

/** The talk played to its `step`th line, menu or box; nothing when it ends sooner. */
async function playTo(t, talk, step) {
  const [x, y, z] = talk.at;
  const f = h.actor(t, { stage: talk.stage, at: [x + 1, y, z], done: ["biohazard"], items: talk.items ?? [],
    attributes: { [BITS]: talk.bits ?? 0, "quest.underground_pass.schema": 1 } });
  for (const skill of [h.core.Skill.RANGED, h.core.Skill.CRAFTING, h.core.Skill.THIEVING, h.core.Skill.AGILITY]) {
    f.player.getSkillManager().setMaxLevels(skill, 60).setCurrentLevel(skill, 60, false);
  }
  exits.fare(f);
  await h.talk(f, h.spawn(f, talk.npc, talk.at));
  for (let i = 0; i < step; i++) {
    if (!h.shown(f)) return leave(f);
    await send(f, answer(f, talk.picks));
    for (let wait = 0; wait < 8 && f.player.getPacketSender().isChatboxHeld?.(); wait++) h.tick(f);
  }
  return h.shown(f) ? f : leave(f);
}

for (const [name, talk] of Object.entries(TALKS)) test(`${name}: a line left behind is the last`, async (t) => {
  const start = await playTo(t, talk, 0);
  assert.ok(start, "the talk opens");
  // The steps left behind: those whose answer changes the player's state, the first and the last, and one of each kind of box.
  const steps = new Set([0]), kinds = new Set();
  let changes = 0, last = 0;
  for (let step = 0; step < 60; step++) {
    const f = await playTo(t, talk, step);
    if (!f) break;
    last = step;
    const kind = f.player.getPacketSender().getChatboxGroupId(), had = state(f);
    if (!kinds.has(kind)) { kinds.add(kind); steps.add(step); }
    await send(f, answer(f, talk.picks));
    if (f.player.getPacketSender().isChatboxHeld()) h.ticks(f, 5); // Koftik's way out
    if (state(f) !== had) { changes++; steps.add(step); }
    leave(f);
  }
  steps.add(last);
  assert.ok(talk.silent || changes > 0, "an answer of the talk changes something");
  for (const step of steps) for (const [way, { act, stays }] of Object.entries(LEAVES)) for (const wait of [0, 1]) {
    const f = await playTo(t, talk, step), packet = answer(f, talk.picks), had = state(f), progressed = progress(f);
    const what = `${way}, continued ${wait ? "a tick later" : "at once"}: ${h.shown(f).text}`;
    await act(f, talk.at);
    h.ticks(f, wait);
    const other = way === "another feature's box";
    // A Continue of another box in the same place is that box's own.
    if (!other) await send(f, packet);
    if (!other) await send(f, packet);
    h.ticks(f, 2);
    if (way === "a death") assert.equal(progress(f), progressed, what);
    else if (/walk|Escape|orb|emote|spell|tablet/.test(way)) assert.deepEqual([h.shown(f), progress(f)], [null, progressed], what);
    else assert.deepEqual([h.shown(f)?.text === exits.OTHER || h.shown(f) === null, state(f)], [true, had], what);
    if (stays && !(wait === 0 && way === "an amount prompt" && packet.childIndex > 0)) assert.ok(stays(f), `${what}: it stays up`);
    if (other) {
      await send(f, { type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 });
      const box = f.player.getPacketSender().getChatboxGroupId();
      // The completion scroll, held back until then, brings its own (983).
      assert.deepEqual([box === -1 || (h.stage(f) === 11 && box === 983), state(f)], [true, had], `${what}: its own Continue closes it`);
    }
    leave(f);
  }
});

test("a Continue sent as a window opens over Lathas's last line does not close it for the completion scroll, which comes up as it closes", async (t) => {
  const SCROLL = 153, talk = TALKS["King Lathas, the end"];
  let last = 0;
  for (let step = 0; step < 60; step++) {
    const f = await playTo(t, talk, step);
    if (!f) break;
    if (h.stage(f) === 11) { last = step; leave(f); break; }
    leave(f);
  }
  assert.ok(last > 0, "the quest is done before the talk is");
  for (const [way, [open, up]] of Object.entries({ ...exits.WINDOWS, "another feature's box": [exits.otherBox, exits.otherUp] })) {
    const f = await playTo(t, talk, last), sender = f.player.getPacketSender(), packet = answer(f, talk.picks);
    await open(f);
    // Another box's Continue would be its own.
    if (way !== "another feature's box") await f.connection.dispatch([packet]);
    h.ticks(f, 5);
    assert.deepEqual([up(f), sender.isSubInterfaceOpen(SCROLL)], [true, false], way);
    sender.sendInterfaceRemoval();
    h.ticks(f, 3);
    assert.equal(sender.isSubInterfaceOpen(SCROLL), true, `${way}: closed, and the scroll is up`);
    leave(f);
  }
});

for (const packet of [{ type: "dialogue_amount", amount: 7 }, { type: "dialogue_input", value: "ok" }]) {
  for (const wait of [0, 1]) test("Lathas ignores stale Continue after " + packet.type + " at tick " + wait, async (t) => {
    const f = await playTo(t, TALKS["King Lathas, the start"], 0), stale = answer(f, []);
    const line = h.shown(f).text;
    const sender = f.player.getPacketSender(), had = state(f), answers = [];
    const action = { execute(value) { answers.push(value); } };
    if (packet.type === "dialogue_amount") {
      f.player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("Amount?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("Text?");
    }
    h.ticks(f, wait);
    await f.connection.dispatch([packet, stale]);
    f.connection.processTurnPackets();
    assert.deepEqual(answers, [packet.amount ?? packet.value]);
    assert.equal(sender.getChatboxGroupId(), -1);
    h.ticks(f, 2);
    assert.equal(h.shown(f), null);
    assert.equal(state(f), had);
    await h.talk(f, f.npcs[0]);
    assert.equal(h.shown(f)?.text, line);
    await h.continueLine(f);
    assert.match(h.shown(f)?.text, /King Tyras/);
  });
}

test("a side tab leaves a talk as it is", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    const f = await playTo(t, talk, 0), line = h.shown(f).text;
    await exits.CLICKS["a side tab"](f);
    h.ticks(f, 2);
    assert.equal(h.shown(f)?.text, line, name);
    await send(f, answer(f, talk.picks));
    assert.notEqual(h.shown(f)?.text, line, `${name}: its Continue goes on`);
  }
});

test("two players at the same person: one leaving does not touch the other's talk", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    const a = await playTo(t, talk, 0), b = await playTo(t, talk, 0);
    exits.LEAVE["moved away"](a);
    h.tick(a);
    h.tick(b);
    const line = h.shown(b)?.text;
    assert.ok(line, `${name}: still up`);
    await send(b, answer(b, talk.picks));
    assert.notEqual(h.shown(b)?.text, line, `${name}: goes on`);
    assert.equal(h.shown(a), null);
  }
});

test("the talks end as their last line is continued, and close nothing else", async (t) => {
  for (const [name, talk] of Object.entries(TALKS)) {
    let f = null;
    for (let step = 0; step < 60; step++) {
      const next = await playTo(t, talk, step);
      if (!next) break;
      if (f) leave(f);
      f = next;
    }
    const from = f.calls.filter((call) => call.name === "sendInterfaceRemoval").length;
    await send(f, answer(f, talk.picks));
    h.tick(f);
    if (h.shown(f)) continue; // a menu's own close
    assert.ok(!f.player.getDialogueManager().isActive(), name);
    if (name === "King Lathas, the end") continue; // the scroll, and its own chatbox (983), follow
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1, name);
    assert.equal(f.calls.filter((call) => call.name === "sendInterfaceRemoval").length, from, `${name}: no close of every interface`);
  }
});
