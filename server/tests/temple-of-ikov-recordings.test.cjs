// Run after `yarn build`: node --test tests/temple-of-ikov-recordings.test.cjs
//
// Temple of Ikov as public rsprox.com recordings on normal worlds show it (docs/quests/temple-of-ikov/README.md).
// Real packets, every plugin, the real transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");

const [WINELDA, WINELDA_AT] = [3447, [2655, 9876, 0]];
const [LUCIEN, LUCIEN_AT, BY_LUCIEN] = [13644, [3122, 3484, 0], [3122, 3485, 0]];
const GUARDIAN = 3446, FIRE_WARRIOR = 3448;
const LUCIEN_VIS = 10753; // ikov_lucien_vis: 1 shows him at his house, Talk-to only
const HELPING_LUCIEN = { "quest.temple_of_ikov.side": 2 };
const MESSAGE_BOX = 229, MESSAGE_BOX_TEXT = (MESSAGE_BOX << 16) | 3;
const SCROLL_MODEL = (153 << 16) | 5;
let core, I;

before(async () => {
  h.key = "temple_of_ikov";
  await h.setup([[2655, 9876], [2643, 9892], [3122, 3486], [2574, 3322], [2661, 9803], [2649, 9804], [2646, 9870]], { definitions: true });
  ({ core } = h);
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, { stage = 0, items = [], at, attributes = {}, done = [] }) {
  const f = h.actor(t, { stage, at, attributes, done });
  for (const [id, count] of items) f.player.getInventory().add(new core.Item(id, count), false);
  return f;
}

/** Every call of these packet methods, with the tick it was made on. */
function sent(f, ...names) {
  const calls = [], sender = f.player.getPacketSender();
  for (const name of names) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { calls.push({ tick: f.tick, name, args }); return send(...args); };
  }
  return calls;
}

// 20d69018 t1484: they stand on 2654,9876; fd848627 t2918: on 2658,9876.
for (const at of [[2654, 9876, 0], [2656, 9876, 0]]) {
  test(`Winelda's teleport: the camera turns to the player where they stand, ${at[0]},${at[1]}`, async (t) => {
    const f = actor(t, { stage: 40, items: [[I.LIMPWURT_ROOT, 20]], at });
    const calls = sent(f, "sendCameraLookAt");
    await h.converse(f, () => h.talk(f, h.spawn(f, WINELDA, WINELDA_AT)));
    h.ticks(f, 12);
    assert.deepEqual(calls.map(({ args }) => args.slice(0, 3)), [[at[0], at[1], 50], [2664, 9876, 50]]);
  });
}

test("the completion scroll: the longbow's size and place, and the jingle", (t) => {
  const f = actor(t, { stage: 70, at: [3122, 3487, 0] });
  const calls = sent(f, "sendJingle", "sendInterfacePosition");
  h.quest().complete(f.player);
  h.ticks(f, 1);
  assert.deepEqual(calls.map(({ name, args }) => [name, ...args]).filter(([name, uid]) => name === "sendJingle" || uid === SCROLL_MODEL),
    [["sendJingle", 153, 9955], ["sendInterfacePosition", SCROLL_MODEL, 78, 128]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === SCROLL_MODEL)
    .map(({ args }) => args.slice(1)), [[I.YEW_LONGBOW, 400]]);
});

const ikovVarps = (f) => f.calls.filter(({ name, args }) => name === "sendConfig" && args[0] === 26).map(({ args }) => args[1]);
const visibility = (f) => f.calls.filter(({ name, args }) => name === "sendVarbit" && args[0] === LUCIEN_VIS).at(-1)?.args[1];

// 7746f46d t3014-3037.
test("the staff to Lucien: the quest ends on 90 and he stays at his house", async (t) => {
  const f = actor(t, { stage: 60, items: [[I.STAFF_OF_ARMADYL, 1], [I.PENDANT_OF_LUCIEN, 1]], at: BY_LUCIEN, attributes: HELPING_LUCIEN });
  f.calls.length = 0;
  const lucien = h.spawn(f, LUCIEN, LUCIEN_AT);
  assert.deepEqual(await h.converse(f, () => h.talk(f, lucien), ["Yes! Here it is."]), [
    "Lucien: Have you got the Staff of Armadyl yet?",
    "MENU[Select an option]: Yes! Here it is.|No, not yet.",
    "PLAYER: Yes! Here it is.",
    "ItemStatementDialogue: You give Lucien the Staff of Armadyl.",
    "Lucien: Muhahahhahahaha!",
    "Lucien: I can feel the power of the staff running through me! I will be more powerful and they shall bow down to me!",
    "Lucien: I suppose you want your reward? I shall grant you much power!",
  ]);
  assert.equal(h.quest().isComplete(f.player), true);
  assert.deepEqual(ikovVarps(f), [90], "60 to 90 in one change");
  assert.equal(f.player.getInventory().getAmount(I.STAFF_OF_ARMADYL), 0);
  assert.equal(visibility(f), 1);

  f.calls.length = 0;
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual([ikovVarps(f).at(-1), visibility(f)], [90, 1], "the same after a login");
});

test("helping the Guardians still ends on 80, with Lucien gone", (t) => {
  const f = actor(t, { stage: 70, at: BY_LUCIEN, attributes: { "quest.temple_of_ikov.side": 1 } });
  f.calls.length = 0;
  h.quest().complete(f.player);
  assert.deepEqual([ikovVarps(f), visibility(f)], [[80], 3]);
});

// Wiki, Transcript:Lucien and Pendant of Lucien.
test("Lucien at his house once he has the staff: nothing to say, but another pendant", async (t) => {
  const f = actor(t, { stage: 80, at: BY_LUCIEN, attributes: HELPING_LUCIEN });
  const lucien = h.spawn(f, LUCIEN, LUCIEN_AT);
  assert.deepEqual(await h.converse(f, () => h.talk(f, lucien)), [
    "Lucien: Yes?", "PLAYER: I've lost the pendant you gave me.", "Lucien: Imbecile!",
    "ItemStatementDialogue: Lucien has given you another pendant!",
  ]);
  assert.equal(f.player.getInventory().getAmount(I.PENDANT_OF_LUCIEN), 1);
  assert.deepEqual(await h.converse(f, () => h.talk(f, lucien)), ["Lucien: Yes?", "PLAYER: Er... Nothing.", "Lucien: Then be gone!"]);
  assert.equal(f.player.getInventory().getAmount(I.PENDANT_OF_LUCIEN), 1, "only one");
  const wgs = h.quest("while_guthix_sleeps");
  wgs.setStage(f.player, wgs.completionValue);
  assert.equal(visibility(f), 3, "gone once While Guthix Sleeps is over");
  assert.deepEqual(await h.converse(f, () => h.talk(f, lucien)), [], "and no longer theirs to talk to");
});

test("Lucien at his house: no pendant from him once While Guthix Sleeps is over, though his talk was open", async (t) => {
  const f = actor(t, { stage: 80, at: BY_LUCIEN, attributes: HELPING_LUCIEN });
  await h.talk(f, h.spawn(f, LUCIEN, LUCIEN_AT));
  const wgs = h.quest("while_guthix_sleeps");
  wgs.setStage(f.player, wgs.completionValue);
  await h.converse(f, async () => {});
  assert.equal(f.player.getInventory().getAmount(I.PENDANT_OF_LUCIEN), 0);
});

// Wiki, Transcript:Temple of Ikov: both are {{tbox}}, as every box recorded in this dungeon is, and the chat lines are {{mes}}.
for (const [name, id, tile, at, words] of [
  ["the dark stairs without a light", 98, [2650, 9804], [2649, 9804, 0], "It's a bit dark down here! You decide not to venture far."],
  ["the ice gate while it is locked", 90, [2661, 9803], [2661, 9804, 0], "The door won't open!"],
]) {
  test(`${name}: the refusal is a box`, async (t) => {
    const f = actor(t, { stage: 10, at });
    await h.clickObject(f, id, tile);
    h.ticks(f, 6);
    const chatbox = () => f.player.getPacketSender().getChatboxGroupId();
    assert.equal(chatbox(), MESSAGE_BOX);
    assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendString" && args[1] === MESSAGE_BOX_TEXT).map(({ args }) => args[0]), [words]);
    await h.continueLine(f);
    assert.notEqual(chatbox(), MESSAGE_BOX);
    assert.ok(f.player.getLocation().getY() >= tile[1], "they have not gone through");
  });
}

// 20d69018: the words on 1607, the Guardian after the player on 1608; 7746f46d: 2786 and 2787.
test("taking the staff: the Guardian turns on the player the tick after its words", async (t) => {
  const f = actor(t, { stage: 60, at: [2638, 9907, 0] });
  f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(I.PENDANT_OF_LUCIEN, 1));
  const guardian = h.spawn(f, GUARDIAN, [2639, 9911, 0]);
  f.player.getLocalNpcs().push(guardian);
  const { ItemOnGround, State } = require("../dist/game/entity/impl/grounditem/ItemOnGround");
  const staff = new ItemOnGround(State.SEEN_BY_EVERYONE, null, new core.Location(2638, 9906, 0), new core.Item(I.STAFF_OF_ARMADYL, 1), false, 100, null, true);
  core.ItemOnGroundManager.register(staff);
  t.after(() => core.ItemOnGroundManager.deregister(staff));
  let said, attacked;
  const forceChat = guardian.forceChat.bind(guardian);
  guardian.forceChat = (text) => { if (text === "That is not thine to take!") said ??= f.tick; return forceChat(text); };
  h.ticks(f, 3);
  await new Promise((resolve) => setTimeout(resolve, 400)); // the 300 ms between two pickups
  await h.dispatch(f, { type: "ground_item_action", itemId: I.STAFF_OF_ARMADYL, x: 2638, y: 9906, option: "Take" });
  for (let i = 0; i < 12 && attacked === undefined; i++) {
    h.ticks(f, 1);
    if (guardian.getCombat().getTarget() === f.player) attacked = f.tick;
  }
  assert.ok(said !== undefined, "it speaks");
  assert.equal(attacked - said, 1);
  assert.equal(f.player.getInventory().getAmount(I.STAFF_OF_ARMADYL), 0);
});

const fireWarriorOf = (f) => [...core.World.getNpcs()].find((npc) => npc?.getId() === FIRE_WARRIOR && npc.getOwner() === f.player);

// 20d69018: camera and smoke on 920, the Fire Warrior on 921, his line on 923; 7746f46d: 2037, 2038 and 2040; a147ceb3: 1779, 1780 and 1782.
test("the Fire Warrior's door: the camera and the smoke come first, he the tick after, his line two ticks later", async (t) => {
  const f = actor(t, { stage: 30, at: [2646, 9871, 0] });
  t.after(() => { const npc = fireWarriorOf(f); if (npc) core.World.getNpcs().remove(npc); });
  h.ticks(f, 3);
  const calls = sent(f, "sendCameraMoveTo", "sendAreaSound");
  let appeared, said;
  // The harness lists nobody around the player, so he joins the list here as he is added.
  const tick = h.tick;
  t.after(() => { h.tick = tick; });
  h.tick = (f) => {
    tick(f);
    const npc = fireWarriorOf(f);
    if (!npc || appeared !== undefined) return;
    appeared = f.tick;
    f.player.getLocalNpcs().push(npc);
    const forceChat = npc.forceChat.bind(npc);
    npc.forceChat = (text) => { if (text === "You will not pass!") said = f.tick; return forceChat(text); };
  };
  await h.clickObject(f, 93, [2646, 9870]);
  const [camera] = calls.filter(({ name }) => name === "sendCameraMoveTo");
  const sound = (id) => calls.find(({ name, args }) => name === "sendAreaSound" && args[0] === id)?.tick - camera.tick;
  assert.deepEqual([sound(1930), appeared - camera.tick, sound(1629), said - camera.tick], [0, 1, 1, 3]);
});

test("the Fire Warrior's door: a player who is gone before he appears gets no Fire Warrior, and their camera back", async (t) => {
  const f = actor(t, { stage: 30, at: [2646, 9871, 0] });
  h.ticks(f, 3);
  const calls = sent(f, "sendCameraMoveTo", "sendCameraReset");
  await f.connection.dispatch([{ type: "object_option", id: 93, x: 2646, y: 9870, clickType: 1 }]);
  for (let i = 0; i < 5 && !calls.length; i++) h.tick(f);
  assert.equal(calls.length, 1, "the camera has moved");
  f.player.moveTo(new core.Location(2662, 9815, 0));
  h.ticks(f, 6);
  assert.deepEqual(calls.map(({ name }) => name), ["sendCameraMoveTo", "sendCameraReset"]);
  assert.equal(fireWarriorOf(f) === undefined, true);
});
