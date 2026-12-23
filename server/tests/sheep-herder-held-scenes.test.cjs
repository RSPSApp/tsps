// Run after `yarn build`: node --test tests/sheep-herder-held-scenes.test.cjs
// Sheep Herder: the ticks of the incinerator, and when the busy varbit (12393) goes on and off in the three scenes that
// hold the player, against the rsprox.com recordings named below, which agree (revisions 241 to 243, normal worlds). Real packets,
// plugins, cache and map. A tick steps the player before it looks for an arrival, as Player.process does (the shared
// harness looks first, which hides a tick).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { AreaManager } = require("../dist/game/model/areas/AreaManager");

const DISPOSAL = "quest.sheep_herder.disposal";
const [PENNED, DEAD, BURNT] = [1, 2, 6];
const BUSY = 12393, RED = 2231, GREEN = 2232;
const FEED = 279, RED_BONES = 280, GREEN_BONES = 281;
const FURNACE_ANIM = 3243, FURNACE_SOUND = 2725;
const INCINERATOR = [2606, 3360], BESIDE = [2605, 3361];
const LUMBRIDGE = [3222, 3218];
let core;

before(async () => {
  h.key = "sheep_herder";
  await h.setup([[2594, 3361]], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const loc = (x, y) => new core.Location(x, y, 0);
const at = (mobile) => [mobile.getLocation().getX(), mobile.getLocation().getY()];
const count = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const used = (f, itemId) => ({ itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16 });
const burn = (f, itemId) => f.connection.dispatch([{ type: "item_on_object", ...used(f, itemId), objectId: 165, x: INCINERATOR[0], y: INCINERATOR[1] }]);
const move = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const press = (f) => f.connection.dispatch([{ type: "dialogue_continue", widgetId: (229 << 16) | 4, childIndex: -1 }]);
/** Every change of busy the client was sent, as [tick, value]. */
const busy = (f) => f.busy.filter(([, value], i, all) => value !== (i ? all[i - 1][1] : 0));
const said = (f, text) => f.messages.filter((m) => m.text === text).map((m) => m.tick);
const PUT = "You put the remains into the furnace.", DUST = "The remains burn to dust.";
const JUMPED = "The sheep obligingly jumps over the gate and into the enclosure!";
const DEAD_BOX = "You watch as the sheep collapses dead onto the floor.";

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
    AreaManager.process(f.player);
    const here = at(f.player).join();
    if (here !== f.at) { f.at = here; f.lastStep = f.tick; }
    for (const npc of f.npcs) if (npc.isRegistered()) npc.process();
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}

function actor(t, { sheep = [], items = [], spot }) {
  const f = h.actor(t, { stage: 2, at: [...spot, 0], items, done: [] });
  f.player.setAttribute(DISPOSAL, sheep.reduce((mask, value, i) => mask | (value << (i * 3)), 0));
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  for (const [slot, id] of [["BODY_SLOT", 284], ["LEG_SLOT", 285], ["WEAPON_SLOT", 278]]) {
    f.player.getEquipment().setItem(core.Equipment[slot], new core.Item(id, 1));
  }
  f.busy = [];
  const sender = f.player.getPacketSender(), send = sender.sendVarbit;
  sender.sendVarbit = (id, value) => {
    if (id === BUSY) f.busy.push([f.tick, value]);
    return send.call(sender, id, value);
  };
  tick(f, 6); // a fresh login is busy for its first ticks
  return f;
}

// 157fad2b7c7049c39bd04be6af5c4207 t203-210, 9bf8d5d3854e41e398e58d5cf27816d3 t218-225,
// 1f72e034c63a4907bc341e6e2d38597c t257-266, 31ae2e183e8f41c5b7bbb6367b949c67 t1548-1558,
// 776ea443f5e545cd8c3e1abed4854189 t2769-2778.
test("walking up to the incinerator, the bones go in two ticks after the last step, and burn in three", async (t) => {
  for (const spot of [[2605, 3359], [2602, 3361], [2598, 3359]]) {
    const f = actor(t, { sheep: [DEAD], items: [RED_BONES], spot });
    await burn(f, RED_BONES);
    tick(f, 14);
    const step = f.lastStep;
    assert.deepEqual(at(f.player), BESIDE);
    assert.deepEqual([said(f, PUT), said(f, DUST)], [[step + 2], [step + 5]], `from ${spot}`);
    assert.deepEqual(f.animations.filter((a) => a.id === FURNACE_ANIM).map((a) => a.tick), [step + 2]);
    assert.deepEqual(f.calls.filter((c) => c.name === "sendSoundEffect" && c.args[0] === FURNACE_SOUND).map((c) => c.tick), [step + 2]);
    assert.deepEqual(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === RED && c.args[1] === BURNT).map((c) => c.tick), [step + 5]);
    assert.deepEqual(busy(f), [[step + 2, 1], [step + 5, 0]], "busy as the bones go in: the delay already held the player");
  }
});

// 157f t215-218, 9bf8 t230-233, 1f72 t272-275, 31ae t1565-1568.
test("already beside the incinerator, the bones go in on the click's tick, and busy follows a tick later", async (t) => {
  const f = actor(t, { sheep: [DEAD, DEAD], items: [RED_BONES, GREEN_BONES], spot: BESIDE });
  for (const [bones, bit] of [[RED_BONES, RED], [GREEN_BONES, GREEN]]) {
    f.messages.length = f.calls.length = f.busy.length = 0;
    await burn(f, bones);
    tick(f);
    const start = f.tick;
    tick(f, 6);
    assert.deepEqual([said(f, PUT), said(f, DUST), varbit(f, bit)], [[start], [start + 3], BURNT]);
    assert.deepEqual(busy(f), [[start + 1, 1], [start + 3, 0]]);
  }
});

const LEAVE = {
  "a teleport": (f) => core.TeleportHandler.teleport(f.player, loc(...LUMBRIDGE), core.TeleportType.NORMAL, false),
  "being moved": (f) => f.player.moveTo(loc(...LUMBRIDGE)),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    core.TaskManager.cancelTasks(f.player.getIndex());
  },
  "losing the bones": (f) => f.player.getInventory().deleteNumber(RED_BONES, 1),
};

/** Walks up and stops on the tick after the last step, with the arrive delay running. */
async function walkUp(t) {
  const f = actor(t, { sheep: [DEAD], items: [RED_BONES], spot: [2605, 3359] });
  await burn(f, RED_BONES);
  for (let i = 0; i < 10 && at(f.player).join() !== BESIDE.join(); i++) tick(f);
  assert.equal(at(f.player).join(), BESIDE.join());
  tick(f);
  assert.deepEqual([said(f, PUT), count(f, RED_BONES)], [[], 1], "control: not yet");
  return f;
}

test("leaving during the arrive delay burns nothing", async (t) => {
  for (const [how, leave] of Object.entries(LEAVE)) {
    const f = await walkUp(t);
    leave(f);
    const bones = count(f, RED_BONES);
    tick(f, 8);
    assert.deepEqual([said(f, PUT), f.player.getAttribute(DISPOSAL)], [[], DEAD], how);
    if (!["a death", "losing the bones"].includes(how)) assert.equal(count(f, RED_BONES), bones, how);
    if (how !== "a teleport") assert.deepEqual(busy(f), [], how); // a spell sends busy of its own
  }
});

test("a click during the arrive delay is ignored: the bones go in once, on their tick", async (t) => {
  for (const [what, click] of Object.entries({ "a walk": (f) => move(f, [2600, 3359]), "the bones again": (f) => burn(f, RED_BONES) })) {
    const f = await walkUp(t);
    await click(f);
    tick(f, 8);
    assert.deepEqual([said(f, PUT), said(f, DUST)], [[f.lastStep + 2], [f.lastStep + 5]], what);
    assert.deepEqual([at(f.player), varbit(f, RED), busy(f).length], [BESIDE, BURNT, 2], what);
  }
});

test("a walk click on the way to the incinerator burns nothing", async (t) => {
  const f = actor(t, { sheep: [DEAD], items: [RED_BONES], spot: [2598, 3359] });
  await burn(f, RED_BONES);
  tick(f, 2);
  await move(f, [2598, 3359]);
  tick(f, 12);
  assert.deepEqual([said(f, PUT), count(f, RED_BONES), at(f.player)], [[], 1, [2598, 3359]]);
});

/** A sheep prodded beside the gate; the prod's tick. */
async function jump(t) {
  const f = actor(t, { spot: [2591, 3362] });
  const npc = h.spawn(f, 6179, [2592, 3362, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType: 1 }]);
  tick(f);
  assert.equal(npc.getLocation().getX(), 2595, "control: it jumped");
  return { f, start: f.tick };
}

/** A penned sheep fed; the feed box's tick. */
async function feed(t) {
  const f = actor(t, { sheep: [PENNED], items: [FEED], spot: [2598, 3362] });
  const npc = h.spawn(f, 3990, [2597, 3362, 0]);
  await f.connection.dispatch([{ type: "item_on_npc", targetIndex: npc.getIndex(), ...used(f, FEED) }]);
  tick(f);
  assert.match(h.shown(f).text, /^You feed some poisoned sheep-food/);
  return { f, start: f.tick };
}

// The jump: 157f t81-89, 9bf8 t89-97, 93ca t510-518, 7cbe t164-172, 776e t2631-2644.
test("the jump: busy a tick after the prod, off as the box is continued", async (t) => {
  const { f, start } = await jump(t);
  tick(f, 8);
  assert.equal(h.shown(f).text, JUMPED);
  assert.deepEqual(busy(f), [[start + 1, 1]], "still on with the box open");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  await press(f);
  tick(f);
  assert.deepEqual([h.shown(f), varbit(f, BUSY), busy(f).length], [null, 0, 2]);
});

// 157f t103-116, 9bf8 t115-127, 1f72 t189-203, 31ae t1469-1480, 776e t2658-2673.
test("feeding: busy a tick after the first box, off as the last one is continued", async (t) => {
  const { f, start } = await feed(t);
  tick(f, 3);
  await press(f);
  tick(f, 8);
  assert.equal(h.shown(f).text, DEAD_BOX);
  assert.deepEqual(busy(f), [[start + 1, 1]]);
  assert.equal(varbit(f, RED), DEAD);
  await press(f);
  tick(f);
  assert.deepEqual([h.shown(f), varbit(f, BUSY), busy(f).length], [null, 0, 2]);
});

// 31ae2e183e8f41c5b7bbb6367b949c67 t1455: a click on the gate closes the jump's box, and busy goes off with it.
test("a scene's box closed by a walk, a teleport, a death or another talk turns busy off", async (t) => {
  const close = {
    walk: (f) => move(f, [2590, 3363]),
    teleport: LEAVE["a teleport"],
    death: LEAVE["a death"],
    talk: async (f) => {
      const brumty = h.spawn(f, 3985, [2590, 3362, 0]);
      await f.connection.dispatch([{ type: "npc_option", index: brumty.getIndex(), clickType: 1 }]);
    },
  };
  for (const [how, act] of Object.entries(close)) {
    const { f } = await jump(t);
    tick(f, 5);
    assert.equal(h.shown(f)?.text, JUMPED);
    await act(f);
    tick(f, how === "walk" ? 1 : 9);
    assert.equal(varbit(f, BUSY), 0, how);
    assert.equal(varbit(f, RED), PENNED, how);
  }
});

test("logging out on the prod's tick never turns busy on, and one at the box leaves the sheep penned", async (t) => {
  for (const ticks of [0, 5]) {
    const { f } = await jump(t);
    tick(f, ticks);
    LEAVE["a logout"](f);
    const sent = f.busy.length;
    tick(f, 8);
    assert.equal(f.player.getAttribute(DISPOSAL), PENNED);
    assert.ok(!f.busy.slice(sent).some(([, value]) => value === 1));
  }
});

test("a second scene straight after a box keeps its own busy", async (t) => {
  const { f } = await feed(t);
  await press(f);
  tick(f, 4);
  assert.equal(h.shown(f).text, DEAD_BOX);
  f.player.getInventory().add(new core.Item(RED_BONES, 1), false);
  f.player.setLocation(loc(...BESIDE));
  f.busy.length = 0;
  await burn(f, RED_BONES);
  tick(f, 9);
  assert.equal(varbit(f, RED), BURNT);
  const [on, off] = busy(f).slice(-2);
  assert.deepEqual([on[1], off[1], off[0]], [1, 0, said(f, DUST)[0]]);
});
