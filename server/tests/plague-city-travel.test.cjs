// Run after `yarn build`: node --test tests/plague-city-travel.test.cjs
//
// The dig, the pipe, the manhole and the mud pile of Plague City, tick by tick, as six public rsprox.com recordings on
// normal worlds show them (named at each test). Real packets, every plugin, the real cache and map. A tick steps the
// player before it looks for an arrival, as Player.process does (the shared harness looks first, which hides a tick).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const FADE = 174, OUT = 255, IN = 0, BOX_TEXT = (229 << 16) | 3, BOX_CONTINUE = (229 << 16) | 4, CONTINUE = "Click here to continue";
const MUD = { id: 2532, x: 2566, y: 3332 }, PIPE = { id: 2542, x: 2514, y: 9737 }, HOLE = { id: 2544, x: 2529, y: 3303 }, PILE = { id: 2533, x: 2519, y: 9759 };
const DIG = 830, SQUEEZE = 3195, REACH_DOWN = 827, REACH_UP = 828;
const DIG_BOX = /^You dig deep into the soft soil/, PIPE_BOX = /^You climb up through the sewer pipe/, HOLE_BOX = /^You climb down through the manhole/;
const FOOT = [2514, 9739], INSIDE = [2514, 9736], WEST_ARDOUGNE = [2529, 3304], SEWER = [2518, 9759], GARDEN = [2566, 3331];
let core, I;

before(async () => {
  h.key = "plague_city";
  await h.setup([[2566, 3332], [2514, 9739], [2529, 3303], [3222, 3218]], { definitions: true });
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

function actor(t, stage, [x, y], items = []) {
  const f = h.actor(t, { at: [x, y, 0], stage, done: [], items });
  f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(I.GAS_MASK, 1));
  f.at = `${x},${y}`;
  f.moves = [];
  tick(f, 6); // a fresh login is busy for its first ticks
  f.fades = [];
  const sender = f.player.getPacketSender(), mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (uid, group, type, options) => {
    if (group === FADE) f.fades.push([f.tick, options.postScripts[0].args[1]]);
    return mount(uid, group, type, options);
  };
  f.calls.length = f.animations.length = f.messages.length = 0;
  return f;
}
const click = (f, { id, x, y }) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
const use = (f, itemId, { id, x, y }) => f.connection.dispatch([{
  type: "item_on_object", objectId: id, x, y, itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 }]);
/** Each 229 box sent: its tick, its words and whether it can be continued. */
const boxes = (f) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === BOX_TEXT && c.args[0]).map((c) => {
  const prompt = f.calls.slice(f.calls.indexOf(c)).find((other) => other.name === "sendString" && other.args[1] === BOX_CONTINUE);
  return [c.tick, String(c.args[0]).replace(/<br>/g, " "), prompt?.args[0] === CONTINUE];
});
const assertBoxes = (f, words, first, second) => {
  const sent = boxes(f);
  assert.deepEqual(sent.map(([when, , open]) => [when, open]), [[first, false], [second, true]], JSON.stringify(sent));
  for (const [, text] of sent) assert.match(text, words);
};
const free = (f) => !f.player.getMovementQueue().isMovementBlocked();
const continueBox = () => ({ type: "dialogue_continue", widgetId: BOX_CONTINUE, childIndex: -1 });

// 4d03aefa18874e2e89b6fca6b576a56e t729-733, b5689ba08ebc4fa2befc5ef3fda06876 t1077-1081, ff5de9cad3df470bb9277e9d9d091ce1 t683-687,
// 9fc75a7e293e46fba628daa8d19911e8 t5701-5705, ece7460bb26a43fa997f550bff4bd456 t8937-8941, 46bc97e1a44c43adb87f487620a1d30c t19792-19796.
test("the dig: a box that waits, the sewer three ticks later, its continue and the fade in a tick after that", async (t) => {
  const f = actor(t, 7, GARDEN, [952]);
  await use(f, I.SPADE, MUD);
  tick(f);
  const dug = f.animations.find(({ id }) => id === DIG).tick;
  await f.connection.dispatch([continueBox()]);
  tick(f, 8);
  assert.deepEqual(f.moves, [[dug + 3, SEWER]]);
  assert.equal(h.stage(f), 8);
  assertBoxes(f, DIG_BOX, dug, dug + 4);
  assert.deepEqual(f.fades, [[dug, OUT], [dug + 4, IN]]);
  assert.ok(free(f));
});

// 4d03aefa t1431-1436, b5689ba0 t1798-1803, ff5de9ca t1478-1483, 9fc75a7e t6512-6517, ece7460b t9783-9788, 46bc97e1 t20642-20647.
test("the manhole: it is climbed on the tick after the last step, and the box waits the same way", async (t) => {
  for (const spot of [[2529, 3304], [2529, 3307]]) {
    const f = actor(t, 28, spot);
    core.ObjectManager.register(new core.GameObject(HOLE.id, new core.Location(HOLE.x, HOLE.y, 0), 10, 0), true);
    await click(f, HOLE);
    tick(f, 14);
    const down = f.animations.find(({ id }) => id === REACH_DOWN).tick;
    const walked = f.moves.filter(([when]) => when < down);
    if (walked.length) assert.equal(down, walked.at(-1)[0] + 1);
    assert.deepEqual(f.moves.at(-1), [down + 3, FOOT]);
    assertBoxes(f, HOLE_BOX, down, down + 4);
    assert.deepEqual(f.fades, [[down, OUT], [down + 4, IN]]);
  }
});

// From below it: ff5de9ca t776-784, 9fc75a7e t5798-5806, ece7460b t9042-9050, 46bc97e1 t19889-19897.
// From beside it, 2515,9738: 4d03aefa t846-855, b5689ba0 t1183-1192.
test("the pipe: a tick after turning to it, from the tile below it, then the box that waits and West Ardougne", async (t) => {
  for (const [spot, steps] of [[[2514, 9740], [FOOT]], [[2515, 9738], [[2515, 9739], FOOT]]]) {
    const f = actor(t, 10, spot);
    await click(f, PIPE);
    tick(f, 14);
    const up = f.animations.find(({ id }) => id === SQUEEZE).tick;
    assert.deepEqual(f.moves.map(([, where]) => where), [...steps, INSIDE, WEST_ARDOUGNE], `from ${spot}`);
    const below = f.moves[steps.length - 1][0];
    assert.equal(up, below + (steps.length === 1 ? 2 : 1), `from ${spot}`);
    assert.deepEqual(f.moves.slice(-2).map(([when]) => when), [up, up + 6]);
    assertBoxes(f, PIPE_BOX, up + 1, up + 6);
    assert.deepEqual(f.fades, [[up + 1, OUT], [up + 6, IN]]);
  }
});

// Stepping up to it: 4d03aefa t1455-1458, ff5de9ca t1499-1502, 9fc75a7e t6533-6536, ece7460b t9803-9806, 46bc97e1 t20665-20668.
// Already there: b5689ba0 t1820-1823.
test("the mud pile: the reach comes two ticks after the last step, or on the click's tick once there", async (t) => {
  for (const spot of [[2518, 9762], [2518, 9760]]) {
    const f = actor(t, 28, spot);
    await click(f, PILE);
    tick(f, 8);
    const up = f.animations.find(({ id }) => id === REACH_UP).tick;
    const walked = f.moves.filter(([when]) => when <= up);
    assert.equal(up, walked.length ? walked.at(-1)[0] + 2 : 7);
    assert.deepEqual(f.moves.at(-1), [up + 1, GARDEN]);
    assert.deepEqual(f.messages.map(({ tick: when, text }) => [when, text]), [[up + 1, "You climb up the mud pile."]]);
  }
});

test("a second click on any of them starts nothing twice", async (t) => {
  for (const [stage, spot, what, item, animation, end] of [[7, GARDEN, MUD, 952, DIG, SEWER], [10, [2514, 9740], PIPE, null, SQUEEZE, WEST_ARDOUGNE], [28, [2518, 9762], PILE, null, REACH_UP, GARDEN]]) {
    const f = actor(t, stage, spot, item ? [item] : []);
    const press = () => item ? use(f, item, what) : click(f, what);
    await press();
    for (let i = 0; i < 6; i++) { tick(f); if (at(f).join() !== end.join()) await press(); }
    tick(f, 10);
    assert.equal(f.animations.filter(({ id }) => id === animation).length, 1, `${animation}`);
    assert.deepEqual(at(f), end);
    assert.ok(free(f));
  }
});

const teleport = (type) => (f) => core.TeleportHandler.teleport(f.player, new core.Location(3222, 3218, 0), core.TeleportType[type], false);
const CROSSINGS = [["the dig", 7, GARDEN, MUD, 952, 5, SEWER], ["the pipe", 10, [2514, 9739], PIPE, null, 9, WEST_ARDOUGNE],
  ["the pipe from beside it", 10, [2515, 9738], PIPE, null, 11, WEST_ARDOUGNE], ["the manhole", 28, [2529, 3304], HOLE, null, 5, FOOT],
  ["the mud pile", 28, [2518, 9760], PILE, null, 2, GARDEN], ["the mud pile walked up to", 28, [2518, 9762], PILE, null, 5, GARDEN]];
for (const [name, stage, spot, what, item, length, end] of CROSSINGS) {
  test(`${name}: a teleport, a death, a move, cancelled tasks or a logout on any tick carries nobody across and leaves nobody in the dark`, async (t) => {
    for (let wait = 0; wait <= length; wait++) for (const [how, act] of [
      ["death", (f) => f.player.appendDeath()],
      ["moved", (f) => f.player.moveTo(new core.Location(3222, 3218, 0))],
      ["cancelled", (f) => { core.TaskManager.cancelTasks(f.player); core.TaskManager.cancelTasks(f.player.getIndex()); }],
      ["spell", teleport("NORMAL")], ["tablet", teleport("TELE_TAB")],
      ["logout", (f) => { core.World.getPlayers().remove(f.player); f.player.setRegistered(false); }],
    ]) {
      const f = actor(t, stage, spot, item ? [item] : []);
      if (what === HOLE) core.ObjectManager.register(new core.GameObject(HOLE.id, new core.Location(HOLE.x, HOLE.y, 0), 10, 0), true);
      await (item ? use(f, item, what) : click(f, what));
      tick(f, wait);
      const when = `${how} at ${wait}`, before = h.stage(f), placed = [], move = f.player.moveTo.bind(f.player);
      f.player.moveTo = (to, ...rest) => { placed.push(`${to.getX()},${to.getY()}`); return move(to, ...rest); };
      await act(f);
      const where = at(f), fades = f.fades.length;
      tick(f, 14);
      if (how === "logout") {
        assert.deepEqual([at(f), f.fades.length, h.stage(f)], [where, fades, before], when);
        continue;
      }
      if (how !== "cancelled") {
        assert.equal(placed.includes(end.join()), false, `${when}: carried across`);
        assert.equal(h.stage(f), before, when);
        assert.equal(f.player.getPacketSender().getChatboxGroupId() === 229 && !boxes(f).at(-1)[2], false, `${when}: a box nobody can close`);
      }
      if (how !== "cancelled" && how !== "death") assert.deepEqual(at(f), [3222, 3218], when);
      assert.notDeepEqual(at(f), INSIDE, when);
      const shades = f.fades.map(([, to]) => to);
      assert.deepEqual(shades, shades.length ? [OUT, IN] : [], `${when}: a fade without its other half`);
      assert.ok(free(f), `${when}: held in place`);
    }
  });
}

test("clicks on the way to the pipe are ignored, and a login inside it stands below it", async (t) => {
  const f = actor(t, 10, [2515, 9738]);
  await click(f, PIPE);
  tick(f);
  for (let i = 0; i < 3; i++) {
    await f.connection.dispatch([i % 2 ? { type: "object_option", ...PIPE, clickType: 1 } : { type: "move", worldX: 2517, worldY: 9744, modifierFlags: 0 }]);
    tick(f);
  }
  tick(f, 10);
  assert.deepEqual([f.animations.map(({ id }) => id), at(f)], [[SQUEEZE], WEST_ARDOUGNE]);

  const inside = actor(t, 10, INSIDE);
  h.PM.emitPlayerLogin({ player: inside.player, username: inside.player.getUsername(), isNewAccount: false });
  tick(inside, 2);
  assert.deepEqual(at(inside), FOOT);
});

test("the pipe: removing or swapping the gas mask on the way up or inside never carries a bareheaded player into West Ardougne", async (t) => {
  const removeMask = { type: "widget_action", widgetId: (387 << 16) | 15, groupId: 387, childId: 15, buttonNum: 1, opId: 1, slot: -1, itemId: I.GAS_MASK };
  for (const [spot, wait] of [[FOOT, 0], [[2515, 9738], 1]]) {
    const f = actor(t, 10, spot);
    await click(f, PIPE);
    if (wait) tick(f, wait);
    await f.connection.dispatch([removeMask]);
    tick(f, 14);
    assert.notDeepEqual(at(f), WEST_ARDOUGNE, `removed at ${spot}`);
    assert.ok(free(f));
  }
  const mid = actor(t, 10, FOOT, [I.BRONZE_MED_HELM]);
  await click(mid, PIPE);
  tick(mid, 2);
  assert.deepEqual(at(mid), INSIDE);
  await mid.connection.dispatch([
    removeMask,
    { type: "inventory_action", widgetId: core.Inventory.INTERFACE_ID, slot: mid.player.getInventory().getSlotForItemId(I.BRONZE_MED_HELM), itemId: I.BRONZE_MED_HELM, option: "Wear", optionIndex: 2 },
  ]);
  tick(mid, 12);
  assert.deepEqual(at(mid), WEST_ARDOUGNE);
  assert.equal(mid.player.getEquipment().get(core.Equipment.HEAD_SLOT)?.getId(), I.GAS_MASK);
});
