// Run after `yarn build`: node --test tests/plague-city-grill.test.cjs
//
// The sewer grill of Plague City, tick by tick, as six public rsprox.com recordings on normal worlds show it (named at
// each test). Real packets, every plugin, the real cache and map. A tick steps the player before it looks for an
// arrival, as Player.process does (the shared harness looks first, which hides a tick).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const GRILL = { id: 11422, x: 2514, y: 9739 }, EDMOND = 6205;
const PULL = 3192, TIE = 3191, HEAVE = 3187, CHECKED = 1786, PIPE = 1787;
const FADE = 174, OUT = 255, IN = 0, LUMBRIDGE = [3222, 3218];
const AT_GRILL = [2514, 9739], BACK = [2514, 9740], CHECKED_ATTRIBUTE = "plague-city:grill-checked";
const TOO_SECURE = /^The grill is too secure\./, ROPE_BOX = /^You tie the end of the rope/;
let core, I;

before(async () => {
  h.key = "plague_city";
  await h.setup([[2514, 9739], [3222, 3218]], { definitions: true });
  core = h.core;
  I = core.ItemIdentifiers;
});
after(h.teardown);

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
function tick(f, times = 1) {
  for (let i = 0; i < times; i++) {
    f.tick++;
    core.World.processCycle++;
    core.TaskManager.process();
    f.connection.processTurnPackets();
    AreaManager.process(f.player);
    const movement = f.player.getMovementQueue();
    movement.beginCycle();
    movement.processEntityPursuit();
    movement.process();
    core.TaskManager.processWalkTo(f.player.getIndex());
    const here = at(f).join();
    if (here !== f.at) { f.at = here; f.moves.push([f.tick, at(f)]); }
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}

function actor(t, stage, [x, y], { items = [], checked = false } = {}) {
  const f = h.actor(t, { at: [x, y, 0], stage, done: [], items, attributes: { [CHECKED_ATTRIBUTE]: checked } });
  f.at = `${x},${y}`;
  f.moves = [];
  tick(f, 6); // a fresh login is busy for its first ticks
  f.fades = [];
  const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (group === FADE) f.fades.push(options.postScripts[0].args[1]);
    return mount(uid, group, type, options);
  };
  f.calls.length = f.animations.length = f.messages.length = 0;
  return f;
}
const click = (f, { id, x, y } = GRILL) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const useRope = (f, slot = Math.max(0, f.player.getInventory().getSlotForItemId(I.ROPE))) => f.connection.dispatch([{
  type: "item_on_object", objectId: GRILL.id, x: GRILL.x, y: GRILL.y, itemId: I.ROPE,
  slot, widgetId: 149 << 16 }]);
const played = (f, id) => f.animations.filter((a) => a.id === id).map((a) => a.tick);
const boxes = (f, words) => f.calls.filter((c) => c.name === "sendString" && words.test(String(c.args[0]))).map((c) => c.tick);
const varbit = (f, id, value) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id && c.args[1] === value).map((c) => c.tick);
const free = (f) => !f.player.getMovementQueue().isMovementBlocked();

// Walking up: 4d03aefa18874e2e89b6fca6b576a56e t754-756, b5689ba08ebc4fa2befc5ef3fda06876 t1098-1100, ff5de9cad3df470bb9277e9d9d091ce1
// t705-707, 9fc75a7e293e46fba628daa8d19911e8 t5725-5727, 46bc97e1a44c43adb87f487620a1d30c t19817-19819.
// Already there: ece7460bb26a43fa997f550bff4bd456 t8962-8964.
test("the grill is pulled a tick after the player turns to it, walking up or already there", async (t) => {
  for (const spot of [[2514, 9742], AT_GRILL]) {
    const f = actor(t, 8, spot);
    await click(f);
    tick(f, 10);
    const [pull] = played(f, PULL);
    assert.equal(pull, f.moves.length ? f.moves.at(-1)[0] + 2 : 8, `from ${spot}`);
    assert.deepEqual([boxes(f, TOO_SECURE), varbit(f, CHECKED, 1)], [[pull], [pull]]);
  }
});

// Turned, back, tie, box: ff5de9ca t709-712, 9fc75a7e t5730-5733, ece7460b t8967-8970, 46bc97e1 t19822-19825 (already there);
// 4d03aefa t774-777, b5689ba0 t1113-1116 (walked up).
test("the rope: a tile back, the tie a tick later, the rope at the grill and its box a tick after that", async (t) => {
  for (const spot of [AT_GRILL, [2514, 9742]]) {
    const f = actor(t, 8, spot, { items: [I.ROPE], checked: true });
    await useRope(f);
    tick(f, 12);
    const [tie] = played(f, TIE);
    assert.deepEqual(f.moves.at(-1), [tie - 1, BACK], `from ${spot}`);
    assert.equal(h.stage(f), 9);
    const stage = f.calls.find((c) => c.name === "sendConfig" && c.args[0] === 165 && c.args[1] === 9);
    assert.equal(stage.tick, tie);
    assert.deepEqual([varbit(f, PIPE, 1), boxes(f, ROPE_BOX)], [[tie + 1], [tie + 1]]);
    assert.equal(f.player.getInventory().getAmount(I.ROPE), 0);
  }
});

// ff5de9ca t709-712: slot 3 clears with stage 9, before the box. Add an earlier spare.
test("the grill takes the selected rope when the knot is tied", async t => {
  const f = actor(t, 8, AT_GRILL, { items: [I.ROPE, I.LOGS, I.LOGS, I.ROPE], checked: true });
  const inv = f.player.getInventory();
  await useRope(f, 3);
  tick(f, 2);
  assert.equal(inv.getAmount(I.ROPE), 2);
  tick(f);
  assert.equal(h.stage(f), 9);
  assert.equal(inv.get(3).getId(), -1);
  assert.equal(inv.get(0).getId(), I.ROPE);
  tick(f);
  assert.deepEqual(boxes(f, ROPE_BOX), [f.tick]);
});

test("moving the selected rope during the step back cancels the knot without taking a spare", async t => {
  const f = actor(t, 8, AT_GRILL, { items: [I.ROPE, I.LOGS, I.LOGS, I.ROPE], checked: true });
  const inv = f.player.getInventory();
  await useRope(f, 3);
  tick(f, 2);
  inv.swap(3, 1);
  tick(f, 4);
  assert.deepEqual([h.stage(f), played(f, TIE), boxes(f, ROPE_BOX)], [8, [], []]);
  assert.equal(inv.getAmount(I.ROPE), 2);
  assert.equal(inv.get(3).getId(), I.LOGS);
  await useRope(f, 1);
  tick(f, 8);
  assert.equal(h.stage(f), 9);
  assert.equal(inv.get(0).getId(), I.ROPE);
  assert.equal(inv.get(1).getId(), -1);
});

test("a second click with the rope ties one", async (t) => {
  const f = actor(t, 8, AT_GRILL, { items: [I.ROPE, I.ROPE], checked: true });
  for (let i = 0; i < 4; i++) { await useRope(f); tick(f); }
  tick(f, 8);
  assert.deepEqual([h.stage(f), played(f, TIE).length, f.player.getInventory().getAmount(I.ROPE)], [9, 1, 1]);
});

const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType[type], false);
const INTERRUPTIONS = [
  ["death", (f) => f.player.appendDeath()],
  ["moved", (f) => f.player.moveTo(new core.Location(3222, 3218, 0))],
  ["spell", teleport("NORMAL")], ["tablet", teleport("TELE_TAB")],
  ["walk", (f) => f.connection.dispatch([{ type: "move", worldX: 2517, worldY: 9745, modifierFlags: 0 }])],
  ["cancelled", (f) => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); }],
  ["logout", (f) => { core.World.getPlayers().remove(f.player); f.player.setRegistered(false); }],
];
const LEAVES = ["death", "moved", "spell", "tablet"];
const placedElsewhere = (how) => how !== "death";

test("a death, a teleport or a move before the pull: no pull, no box and nothing remembered", async (t) => {
  for (const [how, act] of INTERRUPTIONS.filter(([name]) => LEAVES.includes(name))) {
    const f = actor(t, 8, AT_GRILL);
    await click(f);
    tick(f);
    await act(f);
    tick(f, 10);
    assert.deepEqual([played(f, PULL), boxes(f, TOO_SECURE), varbit(f, CHECKED, 1), !!f.player.getAttribute(CHECKED_ATTRIBUTE)], [[], [], [], false], how);
  }
});

test("interrupted on any tick, the rope and the stage go together and it can be tied again", async (t) => {
  for (let wait = 1; wait <= 3; wait++) for (const [how, act] of INTERRUPTIONS) {
    const f = actor(t, 8, AT_GRILL, { items: [I.ROPE], checked: true });
    await useRope(f);
    tick(f, wait);
    await act(f);
    const kept = how === "death" ? null : f.player.getInventory().getAmount(I.ROPE);
    tick(f, 12);
    if (kept !== null) assert.equal(h.stage(f) === 9, f.player.getInventory().getAmount(I.ROPE) === 0, `${how} at ${wait}`);
    if (LEAVES.includes(how) && wait < 3) {
      assert.deepEqual([h.stage(f), played(f, TIE), boxes(f, ROPE_BOX)], [8, [], []], `${how} at ${wait}`);
      if (kept !== null) assert.equal(f.player.getInventory().getAmount(I.ROPE), 1, `${how} at ${wait}`);
    }
    if (how === "logout") continue;
    assert.ok(free(f), `${how} at ${wait}`);
    if (h.stage(f) === 9) continue;
    f.player.getInventory().resetItems();
    f.player.getInventory().add(new core.Item(I.ROPE, 1), false);
    f.player.moveTo(new core.Location(...AT_GRILL, 0));
    tick(f, 3);
    await useRope(f);
    tick(f, 5);
    assert.equal(h.stage(f), 9, `${how} at ${wait}: tied again`);
  }
});

// The advice, the answer, the fade out, the real sewer: 4d03aefa t820, 831, 838, 840; b5689ba0 t1157, 1168, 1175, 1177;
// ff5de9ca t746, 757, 764, 766; 9fc75a7e t5768, 5779, 5786, 5788; ece7460b t9011, 9022, 9029, 9031; 46bc97e1 t19858, 19869, 19876, 19878.
async function pullWithEdmond(t, until = (f) => played(f, HEAVE).length) {
  const f = actor(t, 9, [2517, 9754], { checked: true });
  const edmond = h.spawn(f, EDMOND, [2517, 9755, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: edmond.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 40 && !until(f); i++) {
    tick(f);
    if (h.shown(f) && !until(f)) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (f.player.getPacketSender().getChatboxGroupId() << 16) | 5, childIndex: -1 }]);
  }
  assert.ok(until(f));
  return f;
}
const lines = (f) => [[/^Once you're in the city look for/, 231], [/^Alright, thanks I will\./, 217]].map(([words, group]) => {
  const line = f.calls.findIndex((c) => c.name === "sendString" && words.test(String(c.args[0])));
  assert.ok(line >= 0, `${words}`);
  const prompts = f.calls.slice(line).filter((c) => c.name === "sendString" && c.args[1] === ((group << 16) | 5) && c.tick === f.calls[line].tick);
  return [f.calls[line].tick, prompts.at(-1).args[0]];
});

test("after the pull Edmond's advice and the answer move on by themselves, whatever is clicked", async (t) => {
  const f = await pullWithEdmond(t);
  const pull = f.tick;
  for (let i = 0; i < 32; i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    if (group > 0) await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | 5, childIndex: -1 }]);
    tick(f);
  }
  assert.deepEqual(lines(f), [[pull + 6, ""], [pull + 17, ""]]);
  const open = f.calls.find((c) => c.name === "sendConfig" && c.args[0] === 165 && c.args[1] === 10);
  assert.equal(open.tick, pull + 26);
  assert.deepEqual([h.stage(f), at(f), free(f)], [10, BACK, true]);
});

test("a death, a teleport, a move or a logout while the screen goes dark: no scene, and the screen comes back", async (t) => {
  for (let wait = 0; wait <= 2; wait++) for (const [how, act] of INTERRUPTIONS.filter(([name]) => [...LEAVES, "logout"].includes(name))) {
    const f = await pullWithEdmond(t, (g) => g.fades.length), when = `${how} at ${wait}`;
    tick(f, wait);
    await act(f);
    let entered = false;
    for (let i = 0; i < 30; i++) { tick(f); entered ||= !!f.player.getPrivateArea(); }
    assert.deepEqual([entered, played(f, HEAVE), h.stage(f)], [false, [], 9], when);
    assert.deepEqual(f.fades, how === "logout" ? [OUT] : [OUT, IN], when);
    if (how === "logout") continue;
    if (placedElsewhere(how)) assert.deepEqual(at(f), LUMBRIDGE, when);
    assert.deepEqual([free(f), h.shown(f)], [true, null], when);
  }
});

test("clicks while the screen goes dark start nothing", async (t) => {
  const f = await pullWithEdmond(t, (g) => g.fades.length);
  const edmond = [...core.World.getNpcs()].find((npc) => npc?.getId?.() === EDMOND);
  for (let i = 0; i < 2; i++) {
    await f.connection.dispatch([{ type: "npc_option", index: edmond.getIndex(), clickType: 1 }]);
    tick(f);
    assert.equal(h.shown(f)?.who === EDMOND || /^Alright, let's/.test(h.shown(f)?.text ?? ""), false);
  }
  tick(f, 40);
  assert.deepEqual([h.stage(f), played(f, HEAVE).length, f.fades], [10, 1, [OUT, IN, OUT, IN]]);
});

// From the pull: the advice +6, the answer +17, the fade out +24, the real sewer with stage 10 +26, the fade in +27.
test("a death, a teleport, a move or a logout in the scene ends it: nobody is pulled back, left dark or moved on", async (t) => {
  for (const wait of [0, 5, 6, 17, 23, 24, 25, 26]) for (const [how, act] of INTERRUPTIONS.filter(([name]) => [...LEAVES, "logout"].includes(name))) {
    const f = await pullWithEdmond(t), when = `${how} at ${wait}`;
    tick(f, wait);
    await act(f);
    tick(f, 30);
    assert.equal(h.stage(f), wait < 26 ? 9 : 10, when);
    if (how === "logout") continue;
    assert.deepEqual(f.fades, wait < 24 ? [OUT, IN] : [OUT, IN, OUT, IN], when);
    if (placedElsewhere(how)) assert.deepEqual(at(f), LUMBRIDGE, when);
    assert.notDeepEqual(at(f), BACK, when);
    assert.deepEqual([free(f), h.shown(f), f.player.getPrivateArea() ?? null], [true, null, null], when);
  }
});
