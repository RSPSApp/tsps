// Run after `yarn build`: node --test tests/observatory-quest-hand-ins.test.cjs
// Where the Observatory professor's talks move the quest on, against rsprox.com recordings on normal worlds
// (docs/quests/observatory-quest/README.md). Ticks are 6fda120df59944eb819955286a075c63's.
// Real packets, every plugin, the real cache, map and transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PROFESSOR = [6403, 2440, 3189, 0];
const TOPIC = "Talk about the Observatory quest.";
const HAND_OVER = 6291;
const QUEST_VARP = 112, STAR_SIGN = 3828, CHEST_CHOICE = 3827;
const FADE = 174, FADE_SCRIPT = 948;
const FADE_OUT = [0, 255, 0, 0, 50], FADE_IN = [0, 0, 0, 255, 50];
let core, I;

h.tick = function turn(f) {
  f.tick++;
  core.World.processCycle++;
  core.TaskManager.process();
  f.player.process();
  h.PM.emitPlayerProcess({ player: f.player });
  f.player.getSession().flushClient(core.World.processCycle);
  f.player.resetUpdating();
};

before(async () => {
  h.key = "observatory_quest";
  await h.setup([[2440, 3190]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(h.teardown);

const held = (f, id) => f.player.getInventory().getAmount(id);

function meet(t, stage, items = []) {
  const [id, x, y, z] = PROFESSOR;
  const f = h.actor(t, { stage, items, at: [x, y + 1, z], done: [] });
  f.player.getSession().setTurnPacketProcessor(() => f.connection.processTurnPackets());
  f.npc = h.spawn(f, id, [x, y, z]);
  f.professor = [];
  const animate = f.npc.performAnimation.bind(f.npc);
  f.npc.performAnimation = (animation) => { f.professor.push({ tick: f.tick, id: animation.getId() }); return animate(animation); };
  const sender = f.player.getPacketSender();
  f.fades = [];
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (group === FADE) f.fades.push({ tick: f.tick, args: options.postScripts.find(({ scriptId }) => scriptId === FADE_SCRIPT).args });
    return mount(uid, group, type, options);
  };
  h.ticks(f, 3);
  f.calls.length = 0;
  f.messages.length = 0;
  return f;
}

async function until(f, start, picks = [TOPIC]) {
  const answers = [...picks];
  await h.talk(f, f.npc);
  for (let i = 0; i < 60; i++) {
    const line = h.shown(f);
    if (line?.text.startsWith(start)) return;
    if (line?.who === "menu") await h.choose(f, answers.shift());
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never reached "${start}": ${JSON.stringify(f.said.slice(-4))}`);
}
const START = [TOPIC, "An Observatory?", "Yes."];
const sent = (f, name, id) => f.calls.filter((call) => call.name === name && call.args[0] === id).map(({ tick, args }) => ({ tick, value: args[1] }));
const started = (f) => f.messages.filter(({ text }) => /You've started a new quest: .*Observatory Quest/.test(text));

test("the quest starts with \"Okay, I'll be right back.\", not on Yes: the sign, the stage, the chest and the message (t488)", async (t) => {
  const f = meet(t, 0);
  await until(f, "Go talk to him if you need some advice.", START);
  assert.deepEqual([h.stage(f), sent(f, "sendConfig", QUEST_VARP), sent(f, "sendVarbit", STAR_SIGN), started(f)], [0, [], [], []]);
  await h.continueLine(f);
  assert.equal(h.shown(f).text, "Okay, I'll be right back.");
  assert.equal(h.stage(f), 1);
  assert.deepEqual(sent(f, "sendConfig", QUEST_VARP), [{ tick: f.tick, value: 1 }]);
  assert.deepEqual(started(f).map(({ tick }) => tick), [f.tick]);
  const order = f.calls.filter(({ name, args }) => name === "sendVarbit" && [STAR_SIGN, CHEST_CHOICE].includes(args[0])
    || name === "sendConfig" && args[0] === QUEST_VARP).map(({ args }) => args[0]);
  assert.deepEqual(order, [STAR_SIGN, QUEST_VARP, CHEST_CHOICE]);
  const sign = sent(f, "sendVarbit", STAR_SIGN), chest = sent(f, "sendVarbit", CHEST_CHOICE);
  assert.ok(sign[0].value >= 0 && sign[0].value < 12);
  assert.ok(chest[0].value >= 0 && chest[0].value < 3);
  await h.continueLine(f);
  assert.equal(started(f).length, 1);
});

test("leaving after Yes but before that line starts nothing; the next talk starts it", async (t) => {
  const f = meet(t, 0);
  await until(f, "Oh, thanks so much.", START);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.ticks(f, 4);
  assert.deepEqual([h.stage(f), started(f).length], [0, 0]);
  await until(f, "Okay, I'll be right back.", START);
  assert.deepEqual([h.stage(f), started(f).length], [1, 1]);
});

test("the chest does not change with the glass", async (t) => {
  const f = meet(t, 3, [I.MOLTEN_GLASS]);
  f.player.setAttribute("observatory-quest:chest-choice", 2);
  await until(f, "Excellent work, let's make the lens.");
  assert.equal(f.player.getAttribute("observatory-quest:chest-choice"), 2);
  assert.deepEqual(sent(f, "sendVarbit", CHEST_CHOICE), []);
});

/** [stage, the items given, the line before, what shows next, stage after, items after, ticks] */
const HAND_INS = () => [
  ["the planks", 1, [I.PLANK, I.PLANK, I.PLANK], "Yes, I've got them. Here they are.", "Well done. This will make a big difference.", 2, [[I.PLANK, 0]], "t517-518"],
  ["the bronze bar", 2, [I.BRONZE_BAR], "I certainly do. Here you go.", "Great. Now all I need is the lens made.", 3, [[I.BRONZE_BAR, 0]], "t567-568"],
  ["the glass", 3, [I.MOLTEN_GLASS], "Here it is.", "Excellent work, let's make the lens.", 4, [[I.MOLTEN_GLASS, 0]], "t615-616"],
  ["the mould", 4, [I.LENS_MOULD], "You can use the mould with molten glass to make a new lens.", "The professor gives you back the molten glass.", 5,
    [[I.LENS_MOULD, 1], [I.MOLTEN_GLASS, 1]], "t1344-1345"],
  ["the lens", 5, [I.OBSERVATORY_LENS, I.LENS_MOULD], "Yes, here it is. You may as well take this mould too.", "Wonderful, at last I can fix the telescope.", 5,
    [[I.OBSERVATORY_LENS, 1], [I.LENS_MOULD, 1]], "t1382-1383"],
];
for (const index of [0, 1, 2, 3, 4]) {
  const NAMES = ["the planks (t517-518)", "the bronze bar (t567-568)", "the glass (t615-616)", "the mould (t1344-1345)", "the lens (t1382-1383)"];
  test(`${NAMES[index]}: both hold out a hand as the chat closes, the rest comes a tick later`, async (t) => {
    const [, stage, items, line, next, stageAfter, itemsAfter] = HAND_INS()[index];
    const f = meet(t, stage, items);
    await until(f, line);
    const before = itemsAfter.map(([id]) => held(f, id));
    assert.deepEqual(f.animations.filter(({ id }) => id === HAND_OVER), []);
    await h.continueLine(f);
    const tick = f.tick;
    assert.equal(h.shown(f), null, "the chat closes");
    assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
    assert.deepEqual(f.animations.filter(({ id }) => id === HAND_OVER), [{ tick, id: HAND_OVER }]);
    assert.deepEqual(f.professor.filter(({ id }) => id === HAND_OVER), [{ tick, id: HAND_OVER }]);
    const facing = f.npc.getPositionToFace();
    assert.deepEqual([facing.getX(), facing.getY()], [f.player.getLocation().getX(), f.player.getLocation().getY()]);
    assert.deepEqual([h.stage(f), ...itemsAfter.map(([id]) => held(f, id))], [stage, ...before]);
    h.tick(f);
    assert.equal(h.shown(f).text, next);
    assert.deepEqual([h.stage(f), ...itemsAfter.map(([id]) => held(f, id))], [stageAfter, ...itemsAfter.map(([, amount]) => amount)]);
    await h.continueLine(f);
    assert.equal(f.animations.filter(({ id }) => id === HAND_OVER).length, 1, "once");
  });

  test(`${NAMES[index]}: walking off on that tick, or losing the item, hands nothing over, and he takes it next time`, async (t) => {
    const [, stage, items, line, next, stageAfter] = HAND_INS()[index];
    const f = meet(t, stage, items);
    await until(f, line);
    const continued = { type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 };
    await f.connection.dispatch([continued, { type: "move", worldX: 2440, worldY: 3192, modifierFlags: 0, run: false }]);
    h.ticks(f, 5);
    assert.deepEqual([h.stage(f), h.shown(f), held(f, items[0])], [stage, null, items.filter((id) => id === items[0]).length]);
    await until(f, line);
    await h.continueLine(f);
    f.player.getInventory().deleteNumber(items[0], 1);
    h.ticks(f, 4);
    assert.deepEqual([h.stage(f), h.shown(f)], [stage, null], "the talk ends");
    f.player.getInventory().adds(items[0], 1);
    await until(f, next);
    assert.equal(h.stage(f), stageAfter);
  });
}

test("the lens goes after the farewell: a fade out, and two ticks later the box with the stage and the fade in (t1403-1409)", async (t) => {
  const f = meet(t, 5, [I.OBSERVATORY_LENS, I.LENS_MOULD]);
  await until(f, "Okay. See you there.");
  assert.deepEqual([h.stage(f), held(f, I.OBSERVATORY_LENS), f.fades], [5, 1, []]);
  await h.continueLine(f); // t1403
  const tick = f.tick;
  assert.equal(h.shown(f), null);
  assert.deepEqual(f.fades, [{ tick, args: FADE_OUT }]);
  h.tick(f);
  assert.deepEqual([h.stage(f), held(f, I.OBSERVATORY_LENS), h.shown(f)], [5, 1, null]);
  h.tick(f); // t1405
  assert.ok(h.shown(f).text.startsWith("The professor has gone ahead"));
  assert.deepEqual([h.stage(f), held(f, I.OBSERVATORY_LENS), held(f, I.LENS_MOULD)], [6, 0, 0]);
  assert.deepEqual(f.fades.slice(1), [{ tick: tick + 2, args: FADE_IN }]);
  const overlay = () => f.player.getPacketSender().subInterfaceTargets.has(FADE);
  h.ticks(f, 5);
  assert.ok(overlay(), "the clear overlay stays while the box is up");
  await h.continueLine(f); // t1409
  assert.equal(overlay(), false);
});

for (const [how, packet] of [["walking off", { type: "move", worldX: 2440, worldY: 3192, modifierFlags: 0, run: false }], ["Escape", { type: "interface_close" }]]) {
  test(`${how} while the screen is dark: the light comes back and the lens is kept`, async (t) => {
    const f = meet(t, 5, [I.OBSERVATORY_LENS, I.LENS_MOULD]);
    await until(f, "Okay. See you there.");
    await h.continueLine(f);
    await f.connection.dispatch([packet]);
    h.ticks(f, 8);
    if (h.stage(f) === 5) assert.deepEqual([held(f, I.OBSERVATORY_LENS), held(f, I.LENS_MOULD)], [1, 1]);
    assert.deepEqual(f.fades.map(({ args }) => args), [FADE_OUT, FADE_IN]);
    if (h.shown(f)) await h.continueLine(f);
    h.ticks(f, 2);
    assert.equal(f.player.getPacketSender().subInterfaceTargets.has(FADE), false);
  });
}

for (const ticks of [0, 1, 2, 3]) {
  test(`the player's tasks cancelled ${ticks} ticks into the farewell: the light comes back, they can walk, and the lens is asked for again`, async (t) => {
    const f = meet(t, 5, [I.OBSERVATORY_LENS, I.LENS_MOULD]);
    await until(f, "Okay. See you there.");
    await h.continueLine(f);
    h.ticks(f, ticks);
    core.TaskManager.cancelTasks(f.player);
    h.ticks(f, 6);
    assert.deepEqual(f.fades.map(({ args }) => args), [FADE_OUT, FADE_IN]);
    // The first two are the dark ticks; after them the box is up as usual.
    assert.deepEqual([h.stage(f), held(f, I.OBSERVATORY_LENS), h.shown(f) !== null], ticks < 2 ? [5, 1, false] : [6, 0, true]);
    if (h.shown(f)) await h.continueLine(f);
    h.ticks(f, 2);
    assert.equal(f.player.getPacketSender().subInterfaceTargets.has(FADE), false);
    assert.equal(f.player.getDialogueManager().isActive(), false);
    await f.connection.dispatch([{ type: "move", worldX: 2440, worldY: 3191, modifierFlags: 0, run: false }]);
    h.ticks(f, 4);
    assert.equal(f.player.getLocation().getY(), 3191);
    if (ticks < 2) {
      await until(f, "The professor has gone ahead");
      assert.deepEqual([h.stage(f), held(f, I.OBSERVATORY_LENS)], [6, 0]);
    }
  });
}

test("a logout while the screen is dark ends the fade and keeps the lens", async (t) => {
  const f = meet(t, 5, [I.OBSERVATORY_LENS, I.LENS_MOULD]);
  await until(f, "Okay. See you there.");
  await h.continueLine(f);
  core.World.getPlayers().remove(f.player); // as the world does at a logout: the hooks, then the player's tasks
  for (let i = 0; i < 5; i++) core.TaskManager.process();
  assert.deepEqual([h.stage(f), held(f, I.OBSERVATORY_LENS), f.fades.map(({ args }) => args)], [5, 1, [FADE_OUT]]);
});

for (const [index, name] of ["the planks", "the bronze bar", "the glass", "the mould", "the lens"].entries()) {
  test(`${name}: the player's tasks cancelled as both hold out a hand, nothing is handed over and the next talk does it`, async (t) => {
    const [, stage, items, line, next, stageAfter] = HAND_INS()[index];
    const f = meet(t, stage, items);
    await until(f, line);
    await h.continueLine(f);
    core.TaskManager.cancelTasks(f.player);
    h.ticks(f, 4);
    assert.deepEqual([h.stage(f), held(f, items[0])], [stage, items.filter((id) => id === items[0]).length]);
    await f.connection.dispatch([{ type: "move", worldX: 2440, worldY: 3191, modifierFlags: 0, run: false }]);
    h.ticks(f, 4);
    assert.equal(f.player.getLocation().getY(), 3191);
    await until(f, next);
    assert.equal(h.stage(f), stageAfter);
  });
}
