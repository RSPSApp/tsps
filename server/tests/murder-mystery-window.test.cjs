// Run after `yarn build`: node --test tests/murder-mystery-window.test.cjs
//
// The ticks of the smashed window, as six public rsprox.com recordings on normal worlds show them (named at each test).
// Real packets, every plugin, the real cache and map. A tick steps the player before it looks for an arrival, as
// Player.process does (the shared harness looks first, which hides a tick).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const WINDOW = { type: "object_option", id: 26123, x: 2748, y: 3577 };
const INVESTIGATE = 2, BREAK = 3;
const BESIDE = [2748, 3576];
const FRANK = 6, THREAD = 1 << 1;
const EVIDENCE = "quest.murder_mystery.evidence";
const BOX = "Some thread seems to have been caught on a loose nail on the window.";
const BOX_TEXT = (229 << 16) | 3;
let core;

before(async () => {
  h.key = "murder_mystery";
  await h.setup([[2740, 3570]]);
  core = h.core;
});
after(() => h.teardown());

const at = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const boxTicks = (f) => f.calls.filter((c) => c.name === "sendString" && c.args[1] === BOX_TEXT
  && String(c.args[0]).replace(/<br>/g, " ") === BOX).map((c) => c.tick);
const click = (f, clickType = INVESTIGATE) => f.connection.dispatch([{ ...WINDOW, clickType }]);
const move = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);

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
    if (here !== f.at) { f.at = here; f.lastStep = f.tick; }
    f.player.getSession().flushClient(core.World.processCycle);
    f.player.resetUpdating();
  }
}

function actor(t, [x, y], { stage = 1, evidence = 0 } = {}) {
  const f = h.actor(t, { at: [x, y, 0], stage, done: [], attributes: { "quest.murder_mystery.murderer": FRANK, [EVIDENCE]: evidence } });
  tick(f, 6); // a fresh login is busy for its first ticks
  f.calls.length = f.messages.length = 0;
  return f;
}

// e044cb3f3e144241b5dc8ff3fa9357ec t147-149, 405e745e2a6c492fba6f587a09b55965 t173-175, 46db01d61e6f491cb7ebace87eabe57f t1733-1735,
// 62c4b4b63ca94af5971f4b9ae140bdd4 t6855-6857, f66c144a0f3241cda358df1275ca87e3 t1554-1556, 428dcf6b287543c3b26398200d78ac47 t10198-10200.
test("walking up to the window, the box comes two ticks after the last step", async (t) => {
  for (const spot of [[2748, 3574], [2748, 3571], [2746, 3571]]) {
    const f = actor(t, spot);
    await click(f);
    tick(f, 12);
    assert.deepEqual(boxTicks(f), [f.lastStep + 2], `from ${spot}, now at ${at(f)}`);
  }
});

// e044cb3f t147-149: walked there first, and clicked on the tick after the last step.
test("a click on the tick after the last step waits a tick too", async (t) => {
  const f = actor(t, [2748, 3574]);
  await move(f, BESIDE);
  for (let i = 0; i < 10 && at(f).join() !== BESIDE.join(); i++) tick(f);
  await click(f);
  tick(f, 6);
  assert.deepEqual(boxTicks(f), [f.lastStep + 2]);
});

// 428dcf6b t10201-10202: the box still up, clicked again without a step.
test("already there, the box comes on the click's tick, and again on a second click", async (t) => {
  const f = actor(t, BESIDE);
  for (let i = 0; i < 2; i++) {
    f.calls.length = 0;
    await click(f);
    tick(f);
    const clicked = f.tick;
    tick(f, 3);
    assert.deepEqual(boxTicks(f), [clicked]);
  }
});

test("with the thread taken the window keeps the same delay (inferred)", async (t) => {
  const f = actor(t, [2748, 3574], { evidence: THREAD });
  await click(f);
  tick(f, 8);
  assert.deepEqual(boxTicks(f), [f.lastStep + 2]);
});

test("Break, and the window before the quest, keep their tick", async (t) => {
  for (const [clickType, options, text] of [[BREAK, {}, "You don't want to damage evidence!"],
    [INVESTIGATE, { stage: 0 }, "You need the guards' permission to do that."]]) {
    const f = actor(t, [2748, 3574], options);
    await click(f, clickType);
    tick(f, 8);
    assert.deepEqual(f.messages.filter((m) => m.text === text).map((m) => m.tick), [f.lastStep + 1], text);
  }
});

/** Walks up and stops on the tick after the last step, with the arrive delay running. */
async function walkUp(t) {
  const f = actor(t, [2748, 3574]);
  await click(f);
  for (let i = 0; i < 10 && at(f).join() !== BESIDE.join(); i++) tick(f);
  tick(f);
  assert.deepEqual([at(f), boxTicks(f)], [BESIDE, []], "control: there, and nothing yet");
  return f;
}
const lumbridge = () => new core.Location(3222, 3218, 0);
const LEAVE = {
  "a teleport": (f) => f.player.moveTo(lumbridge()),
  "a death": (f) => { f.player.setHitpoints(0); f.player.appendDeath(); },
  "a logout": (f) => {
    h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
    f.player.setRegistered(false);
    core.TaskManager.cancelTasks(f.player.getIndex());
  },
};

for (const [how, leave] of Object.entries(LEAVE)) {
  test(`${how} during the arrive delay opens no box`, async (t) => {
    const f = await walkUp(t);
    leave(f);
    tick(f, 6);
    assert.deepEqual([boxTicks(f), f.player.getAttribute(EVIDENCE)], [[], 0]);
  });
}

test("a teleport spell during the arrive delay leaves no box over its arrival", async (t) => {
  const f = await walkUp(t);
  core.TeleportHandler.teleport(f.player, lumbridge(), core.TeleportType.NORMAL, false);
  tick(f, 8);
  assert.deepEqual([at(f), h.shown(f) ?? null], [[3222, 3218], null]);
});

test("a click during the arrive delay is ignored: one box, on its tick", async (t) => {
  for (const [what, again] of Object.entries({ "a walk": (f) => move(f, [2748, 3571]), "the window again": (f) => click(f) })) {
    const f = await walkUp(t);
    await again(f);
    tick(f, 6);
    assert.deepEqual([boxTicks(f), at(f)], [[f.lastStep + 2], BESIDE], what);
  }
});

test("a walk click on the way opens no box", async (t) => {
  const f = actor(t, [2748, 3571]);
  await click(f);
  tick(f, 2);
  await move(f, [2748, 3571]);
  tick(f, 10);
  assert.deepEqual([boxTicks(f), at(f)], [[], [2748, 3571]]);
});

test("a tablet or an Ectophial: ignored on the tick the delayed box is due, and otherwise away with no box up", async (t) => {
  const { VARROCK_TELEPORT, ECTOPHIAL } = core.ItemIdentifiers;
  for (const [itemId, option] of [[VARROCK_TELEPORT, "Break"], [ECTOPHIAL, "Empty"]]) {
    for (let wait = 1; wait <= 4; wait++) {
      const f = actor(t, [2748, 3574]);
      f.player.getInventory().add(new core.Item(itemId, 1), true);
      await click(f);
      tick(f, wait);
      const due = at(f).join() === BESIDE.join() && f.tick === f.lastStep + 1;
      const slot = f.player.getInventory().getSlotForItemId(itemId);
      await f.connection.dispatch([{ type: "inventory_action", widgetId: 149 << 16, slot, itemId, option }]);
      tick(f, 12);
      const [x, y] = at(f);
      const away = Math.abs(x - BESIDE[0]) + Math.abs(y - BESIDE[1]) > 100;
      const held = f.player.getInventory().getAmount(itemId);
      const what = `${option} after ${wait}`;
      assert.deepEqual([away, h.shown(f)?.text ?? null, f.player.getAttribute(EVIDENCE)], due ? [false, BOX, 0] : [true, null, 0], what);
      if (due) assert.equal(held, 1, `${what}: not used up`);
    }
  }
});
