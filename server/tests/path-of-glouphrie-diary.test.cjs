"use strict";

/** The Path of Glouphrie: the three chapters of Bolrie's diary as scenes, as rsprox.net 1694 times them (ticks 3059 to 3245). */
const { after, before, test } = require("node:test");
const assert = require("node:assert/strict");
const h = require("./quest-capture-harness.cjs");
const s = require("./helpers/path-of-glouphrie-scenes.cjs");
const { refusesTeleports } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const DIARY = 854, CHAPTER_VARBITS = [15291, 15292, 15293];
const AT = [2776, 4253, 0];
const KING = "King Bolrie", NARRATOR = "Bolrie", TRAITOR = "Glouphrie the Untrusted";

const LINES = [[
  [NARRATOR, "When I became King", 590], [NARRATOR, "Human activity in the area", 589], [NARRATOR, "Fearing the worst", 590],
  ["Advisor", "My King, we have received word", 592], [KING, "Finally! How long", 567], ["Advisor", "He will not be sending", 593],
  [KING, "What? But can't he see", 615], ["Advisor", "I have conversed with the spirit trees", 594], [KING, "Healthorg has become a weak old fool!", 615],
  ["Advisor", "All may not be lost.", 594], [KING, "They'll almost certainly pick his son", 616], ["Advisor", "Then perhaps they need", 593],
  [KING, "Yes... perhaps they do.", 592],
], [
  [NARRATOR, "And so the reign", 589], [NARRATOR, "With Healthorg gone", 590], [NARRATOR, "But my advisor and I", 588],
], [
  [NARRATOR, "Despite our best attempts", 589], [NARRATOR, "Healthorg was a great king", 590], [NARRATOR, "We needed to show them the truth.", 590],
  ["Advisor", "Argenthorg... this is human food!", 592], [KING, "So it's true!", 615], ["Argenthorg", "I don't understand!", 571],
  [KING, "The truth is out now", 615], ["Argenthorg", "This is all a lie!", 614], ["Advisor", "The evidence is right", 592],
  ["Argenthorg", "Wait... I know what this is!", 615], [KING, "What are you on about?", 575], ["Argenthorg", "Guards! Seek out Yewnock", 615],
  ["Argenthorg", "Glouphrie!", 614], [KING, "No! I don't believe it.", 571], [TRAITOR, "As you should have.", 593], [KING, "Liar! You deceived me!", 614],
  [TRAITOR, "No, I simply told you", 593],
  [NARRATOR, "There ended my campaign", 590], [NARRATOR, "I don't know what the gnomes", 590], [NARRATOR, "And so I am preparing", 590],
  [NARRATOR, "As for the one who chooses", 589],
]];

h.key = "the_path_of_glouphrie";
before(() => h.setup([[2774, 4256], [2537, 3166], [2460, 3476], [2335, 5417], [2391, 9825]], { definitions: true }));
after(() => h.teardown());

const { press, openDiary: open } = s;
s.testControls(test, "diary", (t) => open(t, 0));
const read = (f, chapter) => s.varbit(f, CHAPTER_VARBITS[chapter]) === 1;

/** From the last continue: the tick the chapter counts, the way back, and the diary open again. */
function finish(f, chapter, wait) {
  const last = f.tick;
  while (!read(f, chapter) && f.tick < last + 40) h.tick(f);
  assert.equal(f.tick - last, wait);
  h.ticks(f, 2);
  assert.deepEqual([s.where(f.player), s.facing(f)], [AT, [0, -1]]);
  assert.deepEqual([s.view(f), s.held(f)], [s.backOutside(1), true], "the tabs, the map and the view come back with the player");
  h.tick(f);
  assert.deepEqual(s.sent(f, f.tick, "song"), [[0, "song", 772]]);
  for (let tick = 4; tick < 6; tick++) {
    h.tick(f);
    assert.deepEqual([h.shown(f), f.player.getPacketSender().getChatboxGroupId(), s.held(f), f.player.getInterfaceId() === DIARY], [null, -1, true, false]);
  }
  h.tick(f);
  s.assertFree(f);
  assert.deepEqual([f.player.getInterfaceId(), s.view(f)], [DIARY, s.backOutside(1)], "the diary opens again");
}

for (const [chapter, waits, wait] of [
  [0, [6, 0, 0, 8, ...Array(9).fill(0)], 0], // 3065, 3086 to 3093
  [1, [6, 0, 0], 16], // 3118, 3121 to 3137
  [2, [6, 0, 0, 23, ...Array(8).fill(0), 34, 0, 0, 0, 0, 5, 0, 0, 0], 0], // 3151, 3154 to 3177, 3187 to 3221, 3227 to 3232
]) {
  test(`chapter ${chapter + 1}: its lines, heads and the ticks between them`, async (t) => {
    const f = await open(t, chapter);
    assert.deepEqual(await s.play(f, LINES[chapter]), waits);
    finish(f, chapter, wait);
    assert.equal(h.stage(f), chapter === 2 ? 16 : 14, "the last one readies the machine");
  });
}

test("each chapter takes the view, the map and the tabs, and stays busy from the diary's first opening to its close", async (t) => {
  for (const chapter of LINES.keys()) {
    const f = await open(t, chapter, (player) => assert.equal(player.getPacketSender().getVarbit(12393), 1));
    const sender = f.player.getPacketSender(), busy = sender.getBusyWrites();
    h.ticks(f, 2);
    assert.deepEqual(s.view(f), s.inScene(chapter === 2 ? 2 : 1)); // rsprox.com 2325d95e t3956, t4047 and t4092
    await s.play(f, LINES[chapter]);
    h.ticks(f, 30);
    assert.deepEqual([f.player.getInterfaceId(), sender.getBusyWrites()], [DIARY, busy], "no 0 in between");
    sender.sendInterfaceRemoval();
    assert.deepEqual(s.view(f), s.backOutside(0));
  }
});

// Each window is busy by the varbit alone, as a bank is: a busy modal would refuse the answer.
for (const [name, at, stage, object, group] of [["diary", AT, 14, [49673, 2776, 4252], DIARY], ["machine", [2775, 4256, 0], 16, [49662, 2774, 4256], 848]]) {
  const openWindow = async (t) => {
    const f = h.actor(t, { at, stage, done: [], attributes: { "quest.the_path_of_glouphrie.bits": 2, "the-path-of-glouphrie:migration": 2 } });
    h.ticks(f, 2);
    await h.dispatch(f, { type: "object_option", id: object[0], x: object[1], y: object[2], clickType: 1 });
    h.ticks(f, 4);
    assert.deepEqual([f.player.getInterfaceId(), s.varbit(f, 12393)], [group, 1]);
    return f;
  };
  const click = (f, groupId, childId, op) => f.connection.dispatch([{ type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, buttonNum: op, opId: op, slot: -1, itemId: -1 }]);

  test(`a spell's Configure question can be answered over the open ${name}`, async (t) => {
    h.PM.createApi("DiaryTiers").onCustomEvent("diary:is-complete", (request) => { request.complete ||= request.player.diaryDone === true; });
    const f = await openWindow(t);
    f.player.diaryDone = true;
    await click(f, 218, 26, 10); // Varrock Teleport
    h.tick(f);
    await h.choose(f, "Change to the Grand Exchange.");
    assert.ok(f.messages.some(({ text }) => text === "Your default option is now the Grand Exchange teleport."));
    assert.deepEqual([f.player.getInterfaceId(), s.varbit(f, 12393)], [-1, 0]);
  });

  test(`busy ends with the ${name} when another window takes its place`, async (t) => {
    const f = await openWindow(t), sender = f.player.getPacketSender();
    await click(f, 116, 32, 1); // All Settings
    h.tick(f);
    assert.deepEqual([f.player.getInterfaceId(), s.varbit(f, 12393)], [134, 0]);
    const again = await openWindow(t);
    await click(again, 387, 1, 1); // Equipment stats, busy themselves
    h.tick(again);
    assert.deepEqual([again.player.getInterfaceId(), s.varbit(again, 12393)], [84, 1]);
    again.player.getPacketSender().sendInterfaceRemoval();
    sender.sendInterfaceRemoval();
    assert.deepEqual([f, again].map((each) => s.varbit(each, 12393)), [0, 0]);
  });
}

// Live, rsprox.com cb49e38e67da4cf9895ab29063b09a3d t716, t718 and t1501: two Continues in one tick pass two lines of an NPC.
test("two Continues in one tick pass two lines of a chapter", async (t) => {
  const scene = await open(t, 0);
  s.until(scene, "When I became King");
  const line = { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 };
  await scene.connection.dispatch([line, { ...line }]);
  h.tick(scene);
  assert.match(h.shown(scene)?.text, /^<col=000080>Fearing the worst/);
});

test("chapter 1: the advisor walks up to his king, who turns to him", async (t) => {
  const f = await open(t, 0);
  h.ticks(f, 2);
  assert.deepEqual([s.where(f.player), s.where(s.cast(f, 12471)), s.where(s.cast(f, 12474))], [[2537, 3166, 1], [2536, 3166, 1], [2540, 3163, 1]]);
  await s.play(f, LINES[0].slice(0, 3));
  s.until(f, "My King, we have received word");
  assert.deepEqual(s.where(s.cast(f, 12474)), [2536, 3165, 1]);
  assert.deepEqual(s.sent(f, f.start, "move", "look", "overlay"), [[3, "move", 2528, 3166, 480], [3, "look", 2538, 3166, 300], [3, "overlay", 857]]);
});

test("chapter 2: the statue, the posters and their sounds", async (t) => {
  const f = await open(t, 1);
  await s.play(f, LINES[1]);
  const last = f.tick;
  h.ticks(f, 16);
  assert.deepEqual(s.sent(f, last, "overlay", "sound"), [[0, "overlay", 853], [0, "sound", 7519, 20], [0, "sound", 7498, 220], [12, "overlay", 856]]);
});

test("chapter 3: the saboteur, the workshop and the advisor's true face", async (t) => {
  const f = await open(t, 2);
  await s.play(f, LINES[2].slice(0, 3));
  h.ticks(f, 6);
  assert.deepEqual(s.where(s.cast(f, 1426)), [2336, 5416, 0], "at the tables at 3160");
  h.ticks(f, 1);
  assert.deepEqual(s.sent(f, f.tick, "loc"), [[0, "loc", 49603, 10464], [0, "loc", 49604, 10464], [0, "loc", 49602, 10461]]);
  const way = []; // from 3161: he walks out, is moved to the door at 3167 and is gone at 3170
  for (let tick = 1; tick <= 9; tick++) {
    h.tick(f);
    if (tick >= 3) way.push([tick, s.cast(f, 1426) ? s.where(s.cast(f, 1426)) : null]);
  }
  const looks = Object.fromEntries([12471, 12474].map((id) => [id, s.facing(f, s.cast(f, id))]));
  s.until(f, "Argenthorg... this is human food!");
  assert.deepEqual(way, [[3, [2337, 5415, 0]], [4, [2337, 5414, 0]], [5, [2337, 5413, 0]], [6, [2337, 5411, 0]], [7, [2337, 5411, 0]], [8, [2337, 5411, 0]], [9, null]]);
  assert.deepEqual([12471, 12474].map((id) => looks[id]), [[0, -1], [0, 1]], "Bolrie comes in with his back to the hall");
  assert.deepEqual([12471, 12474, 12475].map((id) => s.where(s.cast(f, id))), [[2338, 5415, 0], [2337, 5415, 0], [2338, 5417, 0]]);
  await s.play(f, LINES[2].slice(3, 12));
  h.ticks(f, 3);
  assert.deepEqual([s.where(f.player), s.where(s.cast(f, 12470))], [[2391, 9825, 0], [2390, 9825, 0]], "Yewnock's workshop");
  s.until(f, "Glouphrie!");
  assert.deepEqual([s.where(f.player), s.cast(f, 12474), s.where(s.cast(f, 4645))], [[2335, 5417, 0], undefined, [2337, 5415, 0]]);
});

for (const [chapter, ticks] of [[0, 4], [1, 4], [2, 4]]) for (const way of s.WAYS_OUT) {
  test(`${way} in chapter ${chapter + 1} lets the player go, and it can be read again`, async (t) => {
    const f = await open(t, chapter);
    h.ticks(f, ticks);
    s.until(f, LINES[chapter][0][1]);
    s.takeOut(f, way);
    assert.deepEqual([read(f, chapter), h.stage(f)], [false, 14]);
    f.player.moveTo(new h.core.Location(...AT));
    h.ticks(f, 2);
    await h.dispatch(f, { type: "object_option", id: 49673, x: 2776, y: 4252, clickType: 1 });
    h.ticks(f, 8);
    await press(f, chapter);
    s.until(f, LINES[chapter][0][1]);
  });
}

test("a teleport out of the workshop, the scene's second map, lets the player go too", async (t) => {
  const f = await open(t, 2);
  await s.play(f, LINES[2].slice(0, 12));
  h.ticks(f, 6);
  s.takeOut(f, s.WAYS_OUT[0]);
  assert.equal(read(f, 2), false);
});

test("teleports are refused, and a logout is saved at the lectern", async (t) => {
  const f = await open(t, 0);
  s.until(f, LINES[0][0][1]);
  await refusesTeleports(f, h.tick);
  assert.deepEqual(s.logOut(f), AT);
  s.logIn(f);
  assert.deepEqual([read(f, 0), h.stage(f)], [false, 14]);
});

const chatTarget = (162 << 16) | 568;
const button = (groupId, childId) => ({ type: "widget_action", groupId, childId, widgetId: (groupId << 16) | childId, buttonNum: 1, slot: -1, itemId: -1 });

function redraw({ player }) {
  const sender = player.getPacketSender(), old = sender.getSubInterfaceAt(chatTarget);
  sender.forgetClosedSubInterfaces();
  player.getDialogueManager().refreshCurrent();
  h.PM.createApi("DiaryPlay").emitCustomEvent("gameframe:ready", { player });
  assert.notEqual(sender.getSubInterfaceAt(chatTarget), old);
  assert.equal(sender.getSubInterfaceAt(chatTarget)?.groupId, 231);
}

for (const chapter of LINES.keys()) {
  test(`Play redraw keeps diary chapter ${chapter + 1} readable`, async (t) => {
    const f = await open(t, chapter);
    s.until(f, LINES[chapter][0][1]);
    const area = f.player.getPrivateArea();
    redraw(f);
    h.tick(f);
    assert.ok(f.player.getPrivateArea() === area);
    await s.play(f, LINES[chapter]);
    finish(f, chapter, chapter === 1 ? 16 : 0);
  });

  test(`logout immediately after Play redraw closes diary chapter ${chapter + 1}`, async (t) => {
    const f = await open(t, chapter);
    s.until(f, LINES[chapter][0][1]);
    redraw(f);
    s.logOut(f);
    assert.equal(f.player.getPacketSender().getSubInterfaceAt(chatTarget), undefined);
    assert.equal(read(f, chapter), false);
    s.assertFree(f);
  });
}

test("split widget actions reject retired diary mounts at player input", async (t) => {
  const f = await open(t, 0), { player } = f;
  s.until(f, LINES[0][0][1]);
  const clickedMount = player.getPacketSender().getSubInterfaceAt(chatTarget);
  redraw(f);
  const input = { player, clickedMount, packet: { ...button(231, 5), widgetId: 0 }, handled: false };
  h.PM.createApi("DiaryPlay").emitCustomEvent("player:input", input);
  assert.equal(input.handled, true);
});

test("a raw replacement after Play redraw is not another diary line", async (t) => {
  const f = await open(t, 0), sender = f.player.getPacketSender();
  s.until(f, LINES[0][0][1]);
  redraw(f);
  const replacement = sender.mountSubInterface(chatTarget, 231, 3);
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(chatTarget), replacement);
  assert.equal(f.player.getPrivateArea(), null);
});

for (const packet of [button(231, 5), { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 }]) {
  for (const chapter of [null, ...LINES.keys()]) for (const wait of [0, 1]) {
    const when = chapter === null ? "" : ` after Play redraw of chapter ${chapter + 1}`;
    test(`retired diary ${packet.type}${when} leaves a new line usable after ${wait} ticks`, async (t) => {
      const f = await open(t, chapter ?? 0);
      s.until(f, LINES[chapter ?? 0][0][1]);
      if (chapter !== null) redraw(f);
      const sender = f.player.getPacketSender();
      await f.connection.dispatch([packet]);
      const other = new h.core.NpcDialogue(0, 1422, "Somebody else.", "Hazelmere", 588);
      f.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(other));
      const mount = sender.getSubInterfaceAt(chatTarget);
      if (wait) h.tick(f);
      else f.connection.processTurnPackets();
      assert.equal(sender.getSubInterfaceAt(chatTarget), mount);
      assert.equal(h.shown(f).text, "Somebody else.");
      await h.continueLine(f);
      assert.equal(h.shown(f), null);
      assert.equal(read(f, chapter ?? 0), false);
      assert.equal(f.player.getPrivateArea(), null);
    });
  }
}

test("Music and Quests both answer their own buttons with an occupied inventory", async (t) => {
  const f = await open(t, 0);
  s.until(f, LINES[0][0][1]);
  f.player.getInventory().adds(995, 1);
  assert.equal(f.player.getInventory().getAmount(995), 1);
  f.player.setAudioSetting(18, 0);
  await h.dispatch(f, button(239, 15));
  assert.equal(f.player.getAudioSettings()[18], 1);
  await h.dispatch(f, button(161, 62));
  assert.match(h.shown(f).text, /When I became King/);
  await h.continueLine(f);
  assert.match(h.shown(f).text, /Human activity/);
});

for (const [reason, replace] of [
  ["movement hold", (player) => player.getMovementQueue().setBlockMovement(true)],
  ["forced move", (player) => {
    player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(0, -1, 0), 0, 60, 2, 0));
    player.setForceMovement(null);
  }],
  ["busy", (player) => player.getPacketSender().sendVarbit(12393, 1)],
  ["main window", (player) => player.getPacketSender().sendInterface(12)],
  ["amount prompt", (player) => { player.setEnteredAmountAction({ execute() {} }); player.getPacketSender().sendEnterAmountPrompt("How many?"); }],
  ["text prompt", (player) => { player.setEnteredSyntaxAction({ execute() {} }); player.getPacketSender().sendEnterInputPrompt("Which?"); }],
]) test(`a newer ${reason} interrupts the chapter without claiming it`, async (t) => {
  const f = await open(t, 0);
  s.until(f, LINES[0][0][1]);
  const { player } = f, sender = player.getPacketSender();
  replace(player);
  await h.continueLine(f);
  h.ticks(f, 8);
  assert.equal(player.getPrivateArea(), null);
  assert.equal(read(f, 0), false);
  if (reason === "movement hold") assert.ok(player.getMovementQueue().isMovementBlocked());
  if (reason === "busy") assert.equal(sender.getVarbit(12393), 1);
  if (reason === "main window") assert.equal(player.getInterfaceId(), 12);
  if (reason.endsWith("prompt")) assert.ok(sender.hasInputPrompt());
});

test("a new camera, minimap and picture survive the workshop and the return", async (t) => {
  const f = await open(t, 2);
  s.until(f, LINES[2][0][1]);
  const sender = f.player.getPacketSender(), slot = (161 << 16) | 1;
  sender.sendCameraReset();
  const current = sender.watchCamera();
  sender.sendVarbit(6719, 2);
  const writes = sender.getMinimapStateWrites();
  const picture = sender.mountSubInterface(slot, 857, 1);
  await s.play(f, LINES[2]);
  h.ticks(f, 10);
  assert.equal(read(f, 2), true);
  assert.ok(current());
  assert.equal(sender.getMinimapStateWrites(), writes);
  assert.equal(sender.getSubInterfaceAt(slot), picture);
});

test("walk, Escape, run, emote and tab clicks leave the chapter usable", async (t) => {
  const f = await open(t, 0);
  s.until(f, LINES[0][0][1]);
  const { CLICKS, send } = require("./helpers/enakhras-lament-exits.cjs");
  for (const packet of [CLICKS["a walk"](f), CLICKS.Escape(), CLICKS["the run orb"](f), CLICKS["an emote"](), button(399, 1)]) {
    await send(f, packet);
    h.tick(f);
    assert.match(h.shown(f).text, /When I became King/);
  }
  await s.play(f, LINES[0]);
  finish(f, 0, 0);
  await press(f, 0);
  assert.match(f.messages.at(-1).text, /already read/);
});

for (const reply of [{ type: "dialogue_amount", amount: 8 }, { type: "dialogue_input", value: "eight" }]) {
  test(`same-turn ${reply.type} retires the scene while answering its own prompt`, async (t) => {
    const f = await open(t, 0);
    s.until(f, LINES[0][0][1]);
    const sender = f.player.getPacketSender();
    let answered = 0;
    const action = { execute() { answered++; } };
    if (reply.type === "dialogue_amount") {
      f.player.setEnteredAmountAction(action);
      sender.sendEnterAmountPrompt("How many?");
    } else {
      f.player.setEnteredSyntaxAction(action);
      sender.sendEnterInputPrompt("What?");
    }
    const { send } = require("./helpers/enakhras-lament-exits.cjs");
    await send(f, reply);
    await send(f, { type: "dialogue_continue", widgetId: (231 << 16) | 5, childIndex: -1 });
    h.tick(f);
    assert.equal(answered, 1);
    assert.equal(f.player.getPrivateArea(), null);
    assert.equal(read(f, 0), false);
  });
}

test("switching worlds does not carry Music or Quests switches into the next world", () => {
  const { resolvePluginEnabled } = require("../dist/plugins/PluginManager");
  const plugins = [require("../plugins/quests/Quests.plugin"), require("../plugins/world/Music.plugin")];
  const enabled = (world) => plugins.map(({ name, enabled }) =>
    resolvePluginEnabled(world.switches, world.defaultEnabled, name, name, enabled));
  const both = h.PM.parsePluginSwitches({ plugins: { Quests: true, Music: true } });
  assert.deepEqual(enabled(both), [true, true]);
  const quiet = h.PM.parsePluginSwitches({ plugins: { Music: false } });
  assert.deepEqual(enabled(quiet), [true, false]);
  assert.deepEqual(enabled(h.PM.parsePluginSwitches({ plugins: { Quests: false } })), [false, true]);
  assert.deepEqual(enabled(both), [true, true]);
  assert.deepEqual(enabled(quiet), [true, false]);
});

// Boarding a boat by its gangplank fades in and leaves that fade mounted.
for (const [name, start] of [["the diary's first chapter", (t, leave) => s.openDiary(t, 0, leave)], ["Dumpling's reveal", s.startReveal]]) {
  test(`${name}: its fades and pictures open over a boarding's finished fade`, async (t) => {
    const ATMOSPHERE = (161 << 16) | 1, runs = [];
    for (const boarded of [false, true]) {
      const layers = [];
      const f = await start(t, (player) => {
        const sender = player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
        if (boarded) require("../plugins/skills/sailing/SailingContent.Sailing").fade(player, false);
        sender.mountSubInterface = (uid, group, ...rest) => {
          if (uid === ATMOSPHERE) layers.push(group);
          return mount(uid, group, ...rest);
        };
      });
      for (let i = 0; i < 120; i++) {
        if (h.shown(f)?.text) await h.continueLine(f);
        else h.tick(f);
      }
      s.assertFree(f);
      assert.equal(f.player.getPacketSender().getSubInterfaceAt(ATMOSPHERE), undefined);
      runs.push(layers);
    }
    assert.ok(runs[0].includes(174));
    assert.deepEqual(runs[1], runs[0]);
  });
}
