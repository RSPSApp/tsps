// Run after `yarn build`: node --test tests/eyes-of-glouphrie-activation.test.cjs
//
// Oaknock's machine starts and Izzie shows her true form, as five public rsprox.com recordings on normal worlds time it
// (docs/quests/eyes-of-glouphrie-activation.md). Real packets, every plugin, the real map.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { refusesTeleports } = require("./helpers/eyes-of-glouphrie-teleports.cjs");

const HOST = 4914, CUTE = 1240, IZZIE = 1239, REVEAL_LOC = 13113;
const QUEST = 2497, IZZIE_FORM = 2504, CUTSCENE = 542, MINIMAP = 6719;
const PANEL = 189, SIDE = 185, NUMBERS = "quest.the_eyes_of_glouphrie.numbers";
const NPC_HEAD = (231 << 16) | 2, PLAYER_HEAD = (217 << 16) | 2;
const BY_MACHINE = [2390, 9825, 0];
const STARTS = "The machine is now fully operational. Congratulations!";
/** The six discs that make 16, 30 and 48, by the panel's rows: `main`'s numbers. */
const ROWS = [["GREEN_SQUARE"], ["BLUE_TRIANGLE", "YELLOW_PENTAGON"], ["RED_SQUARE", "YELLOW_TRIANGLE", "VIOLET_PENTAGON"]];

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2409, 9816], [2390, 9825]], { definitions: true });
});
after(h.teardown);

const lines = (f) => [
  ["PLAYER", "Huzzah! It's working!", 567],
  ["Brimstail", `Well done ${f.player.getDisplayName()}! I knew you'd work it out. I'll make a mage out of you yet...`, 568],
  ["Brimstail", "Wait ... What's happening...", 554],
  ["Brimstail", "Eek!", 571],
  ["PLAYER", "What on earth!?", 554],
  ["Brimstail", "Izzie! No! There's something very wrong going on here...", 597],
];
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const cast = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player
  && npc.isRegistered() && npc.getPrivateArea() && npc.getPrivateArea() === f.player.getPrivateArea());
/** Where a mobile stands, on the cave's own tiles whether or not it is in the copy of it. */
function where(mobile) {
  const at = mobile.getLocation(), area = mobile.getPrivateArea?.();
  const tile = area?.toSource ? area.toSource(at) : at;
  return [tile.getX(), tile.getY()];
}

/** The machine started by its real panel, with the six discs; `f.start` is the press's tick. */
async function start(t) {
  const items = ROWS.flat().map((name) => h.core.ItemIdentifiers[name]);
  const f = h.actor(t, { stage: 0, at: BY_MACHINE, done: ["grand_tree"], items });
  f.player.setAttribute(NUMBERS, 4 | (16 << 6) | (30 << 12) | (48 << 18)); // the numbers, where they are the player's own
  h.quest().setStage(f.player, 9);
  h.ticks(f, 2);
  const sender = f.player.getPacketSender();
  f.cut = [];
  f.heads = {};
  for (const [name, note] of [
    ["sendCameraMoveTo", (x, y, height, rates) => ["move", height, rates.rate, rates.rate2]],
    ["sendCameraLookAt", (x, y, height, rates) => ["look", height, rates.rate, rates.rate2]],
    ["sendJingle", (id, length = 0) => ["jingle", id, length]],
    ["sendGraphic", (graphic) => ["graphic", graphic.id]],
    ["sendObjectAnimation", (object, animation) => ["loc", object.getId(), animation.getId()]],
  ]) {
    const real = sender[name].bind(sender);
    sender[name] = (...args) => { f.cut.push([f.tick, ...note(...args)]); return real(...args); };
  }
  const animate = sender.sendInterfaceAnimation.bind(sender);
  sender.sendInterfaceAnimation = (uid, animation) => { f.heads[uid] = animation; return animate(uid, animation); };
  const chat = f.player.forceChat.bind(f.player);
  f.over = [];
  f.player.forceChat = (text) => { f.over.push([f.tick, text]); return chat(text); };
  const press = async (group, child, slot = -1, itemId = -1) => {
    await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot, itemId }]);
    h.tick(f);
  };
  await f.connection.dispatch([{ type: "object_option", id: 17282, x: 2390, y: 9826, clickType: 1 }]);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), PANEL);
  for (const [row, names] of ROWS.entries()) for (const name of names) {
    const id = h.core.ItemIdentifiers[name];
    await press(SIDE, 0, items.indexOf(id), id);
    await press(PANEL, 24 + row);
  }
  f.messages.length = 0;
  await press(PANEL, 39);
  f.start = f.tick;
  return f;
}
function tick(f) {
  h.tick(f);
}
function until(f, text, limit = 40) {
  for (let i = 0; i < limit && h.shown(f)?.text !== text; i++) tick(f);
  assert.equal(h.shown(f)?.text, text);
}
async function playTo(f, last) {
  for (const [, text] of lines(f)) {
    until(f, text);
    if (text === last) return;
    await h.continueLine(f);
  }
}

test("the press pays the discs, says so and shows 35 while the machine starts", async (t) => {
  const f = await start(t);
  assert.deepEqual(f.messages.filter((m) => m.text === STARTS).length, 1);
  assert.deepEqual([h.stage(f), varbit(f, QUEST), varbit(f, IZZIE_FORM)], [10, 35, 0]);
  for (const name of ROWS.flat()) assert.equal(f.player.getInventory().getAmount(h.core.ItemIdentifiers[name]), 0);
  h.ticks(f, 4);
  assert.deepEqual([varbit(f, CUTSCENE), varbit(f, MINIMAP)], [1, 2]);
});

test("the scene: its lines, heads and the ticks between them", async (t) => {
  const f = await start(t);
  const waits = [];
  let since = f.start;
  for (const [who, text, head] of lines(f)) {
    until(f, text);
    waits.push(f.tick - since);
    assert.equal(h.shown(f).who, who);
    assert.equal(f.heads[who === "PLAYER" ? PLAYER_HEAD : NPC_HEAD], head, text);
    await h.continueLine(f);
    since = f.tick;
  }
  // 7b489d53: 14054 to 14065; then from each continue as in dcbee996: 2300-2307, 2310-2311, 2313-2317, 2319-2320, 2322.
  assert.deepEqual(waits, [11, 7, 0, 3, 0, 0]);
  const last = f.tick;
  while (varbit(f, QUEST) === 35 && f.tick < last + 20) tick(f);
  assert.equal(f.tick - last, 5, "36 as the screen goes dark (2325 to 2330)");
  while (varbit(f, CUTSCENE) && f.tick < last + 40) tick(f);
  assert.equal(f.tick - last, 11, "and the controls six ticks later (2336)");
  assert.deepEqual([varbit(f, QUEST), varbit(f, IZZIE_FORM), h.stage(f)], [36, 1, 10]);
  assert.deepEqual([where(f.player), f.player.getPrivateArea()], [BY_MACHINE.slice(0, 2), null]);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
});

test("the player's walk, the cast and Izzie's change", async (t) => {
  const f = await start(t);
  await playTo(f, lines(f)[0][1]);
  assert.deepEqual(f.over.map(([, text]) => text), ["Huzzah!"]);
  assert.deepEqual([where(f.player), where(cast(f, HOST)), where(cast(f, CUTE))], [[2391, 9825], [2405, 9817], [2405, 9818]]);
  await h.continueLine(f);
  h.ticks(f, 4);
  assert.deepEqual(where(f.player), [2393, 9824]);
  until(f, lines(f)[1][1]);
  assert.deepEqual(where(f.player), [2406, 9820]);
  await h.continueLine(f);
  until(f, lines(f)[2][1]);
  assert.ok(cast(f, CUTE));
  f.cut.length = 0;
  await h.continueLine(f);
  assert.equal(cast(f, CUTE), undefined);
  assert.deepEqual(f.cut.map(([, ...what]) => what), [["loc", REVEAL_LOC, 4477], ["graphic", 776]]);
  assert.equal(varbit(f, IZZIE_FORM), 0);
  until(f, lines(f)[3][1]);
  assert.equal(varbit(f, IZZIE_FORM), 1);
  assert.equal(cast(f, IZZIE).getContentId(f.player), 1241, "the evil form");
});

test("the camera and the jingles", async (t) => {
  const f = await start(t);
  await playTo(f);
  assert.deepEqual(f.cut.map(([, ...what]) => what).filter(([kind]) => kind !== "loc" && kind !== "graphic"), [
    ["jingle", 218, 107000], ["move", 275, 100, 100], ["look", 225, 50, 175], ["move", 300, 100, 100], ["look", 300, 100, 100],
    ["jingle", 219, 13000], ["move", 125, 1, 1], ["look", 100, 1, 1], ["move", 125, 1, 1], ["look", 25, 1, 1],
  ]);
});

for (const [name, cut] of [
  ["a teleport out", (f) => f.player.moveTo(new h.core.Location(3222, 3218, 0))],
  ["death", (f) => { f.player.setHitpoints(0); f.player.moveTo(new h.core.Location(3222, 3218, 0)); }],
]) {
  test(`${name} mid-scene keeps the working machine and frees the player`, async (t) => {
    const f = await start(t);
    await playTo(f, lines(f)[2][1]);
    cut(f);
    h.ticks(f, 20);
    f.player.setHitpoints(10);
    assert.deepEqual([h.stage(f), varbit(f, QUEST), varbit(f, IZZIE_FORM), varbit(f, CUTSCENE), varbit(f, MINIMAP)], [10, 36, 1, 0, 0]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal([...h.core.World.getNpcs()].some((npc) => npc?.getId?.() === HOST && npc.getOwner?.() === f.player && npc.isRegistered()), false);
  });
}

test("a tablet and a teleport spell are refused during the scene, and it plays on", async (t) => {
  const f = await start(t);
  await playTo(f, lines(f)[1][1]);
  await refusesTeleports(f, tick);
  until(f, lines(f)[1][1]);
  await h.continueLine(f);
  until(f, lines(f)[2][1]);
});

test("a logout mid-scene keeps the working machine and is saved at the machine", async (t) => {
  const f = await start(t);
  await playTo(f, lines(f)[1][1]);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  f.player.getArea()?.leave(f.player, true);
  assert.deepEqual([where(f.player), h.stage(f)], [BY_MACHINE.slice(0, 2), 10]);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(varbit(f, QUEST), 36);
});
