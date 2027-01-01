// Run after `yarn build`: node --test tests/magic-mushtrees-parity.test.cjs
// Real-packet parity tests for Fossil Island's Magic Mushtrees (docs/spirit-trees.md),
// against rev 242-243 normal-world rsprox.com recordings (80a08834, fbaa54ea, 832babad, 7ee001a1, 82ff82a5).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\mushtrees-" + process.pid;

const INTERFACE = 608;
const NAME_UIDS = [5, 9, 13, 17].map((c) => (INTERFACE << 16) | c);
const BUTTON_CHILDS = [4, 8, 12, 16];
const DISCOVERED_ATTRIBUTE = "magic-mushtrees:discovered";

const TREES = [
  { name: "House on the Hill", loc: 30920, obj: [3764, 3880, 1], stand: [3764, 3879, 1] },
  { name: "Verdant Valley", loc: 30924, obj: [3758, 3756, 0], stand: [3760, 3758, 0] },
  { name: "Sticky Swamp", loc: 30924, obj: [3677, 3755, 0], stand: [3676, 3755, 0] },
  { name: "Mushroom Meadow", loc: 30924, obj: [3674, 3871, 0], stand: [3676, 3871, 0] },
];

const hookErrors = [];
let restoreError = null;

before(async () => {
  const originalError = console.error;
  console.error = (...args) => {
    hookErrors.push(args.map(String).join(" "));
    originalError(...args);
  };
  restoreError = () => { console.error = originalError; };
  await h.setup(TREES.map((t) => t.obj.slice(0, 2)), { definitions: true });
});

after(() => {
  h.teardown();
  restoreError?.();
  // Node's own warning as the save database loads is no error of the server's.
  assert.deepEqual(hookErrors.filter((line) => !/^\(node:\d+\) ExperimentalWarning: SQLite is an experimental feature/.test(line)), [], "no runtime hook errors");
});

const buttonPacket = (child) => ({
  type: "widget_action",
  widgetId: (INTERFACE << 16) | child,
  groupId: INTERFACE,
  childId: child,
  slot: -1,
  buttonNum: 1,
  opId: 1,
});

function makeActor(t, at, attributes = {}) {
  const f = h.actor(t, { at, done: [], attributes });
  h.ticks(f, 3);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.moveTo(new h.core.Location(...at));
  h.ticks(f, 2);
  f.calls.length = 0;
  f.messages.length = 0;
  f.animations.length = 0;
  return f;
}

async function useTree(f, tree) {
  await f.connection.dispatch([{ type: "object_option", id: tree.loc, x: tree.obj[0], y: tree.obj[1], clickType: 1 }]);
  for (let i = 0; i < 15 && f.player.getInterfaceId() !== INTERFACE; i++) h.tick(f);
}

function menuStrings(f) {
  const latest = new Map();
  for (const call of f.calls) {
    if (call.name === "sendString" && NAME_UIDS.includes(call.args[1])) {
      latest.set(call.args[1], call.args[0]);
    }
  }
  return NAME_UIDS.map((uid) => latest.get(uid));
}

test("undiscovered mushtrees show 'Not yet found' and unlock as each tree is used (80a08834 t9967, fbaa54ea t1053)", async (t) => {
  const f = makeActor(t, TREES[3].stand);
  await useTree(f, TREES[3]);
  assert.equal(f.player.getInterfaceId(), INTERFACE);
  assert.deepEqual(menuStrings(f), [
    "<col=8f8f8f>1.</col> Not yet found",
    "<col=8f8f8f>2.</col> Not yet found",
    "<col=8f8f8f>3.</col> Not yet found",
    "<col=8f8f8f>4.</col> Mushroom Meadow",
  ]);
  assert.equal(f.player.getAttribute(DISCOVERED_ATTRIBUTE), 0b1000);

  // Close and visit Verdant Valley: matches the exact rev 243 recorded set (2 and 4 discovered; 1 and 3 Not yet found).
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  f.player.moveTo(new h.core.Location(...TREES[1].stand));
  h.tick(f);
  f.calls.length = 0;
  await useTree(f, TREES[1]);
  assert.deepEqual(menuStrings(f), [
    "<col=8f8f8f>1.</col> Not yet found",
    "<col=8f8f8f>2.</col> Verdant Valley",
    "<col=8f8f8f>3.</col> Not yet found",
    "<col=8f8f8f>4.</col> Mushroom Meadow",
  ]);
  assert.equal(f.player.getAttribute(DISCOVERED_ATTRIBUTE), 0b1010);

  // Visit House on the Hill (30920, plane 1) and Sticky Swamp (30924): all four names appear.
  for (const idx of [0, 2]) {
    await f.connection.dispatch([{ type: "interface_close" }]);
    h.tick(f);
    f.player.moveTo(new h.core.Location(...TREES[idx].stand));
    h.tick(f);
    f.calls.length = 0;
    await useTree(f, TREES[idx]);
  }
  assert.deepEqual(menuStrings(f), [
    "<col=8f8f8f>1.</col> House on the Hill",
    "<col=8f8f8f>2.</col> Verdant Valley",
    "<col=8f8f8f>3.</col> Sticky Swamp",
    "<col=8f8f8f>4.</col> Mushroom Meadow",
  ]);
  assert.equal(f.player.getAttribute(DISCOVERED_ATTRIBUTE), 0b1111);
});

test("clicking a Magic Mushtree from three tiles away, after a walk, and over an open chatbox opens the menu", async (t) => {
  // Three tiles east of Mushroom Meadow (3674,3871 -> stand at 3679,3871, walk to 3676,3871).
  const f = makeActor(t, [3679, 3871, 0], { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(f, TREES[3]);
  assert.equal(f.player.getInterfaceId(), INTERFACE);
  assert.deepEqual(menuStrings(f), [
    "<col=8f8f8f>1.</col> Not yet found",
    "<col=8f8f8f>2.</col> Verdant Valley",
    "<col=8f8f8f>3.</col> Not yet found",
    "<col=8f8f8f>4.</col> Mushroom Meadow",
  ]);

  // Walk first, then click Use.
  const f2 = makeActor(t, [3679, 3871, 0], { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await f2.connection.dispatch([{ type: "move", x: 3677, y: 3871, run: false }]);
  h.tick(f2);
  await useTree(f2, TREES[3]);
  assert.equal(f2.player.getInterfaceId(), INTERFACE);

  // Use while another chatbox box is open.
  const f3 = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  f3.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder()
    .add(new h.core.StatementDialogue(0, "Some other box.")));
  h.tick(f3);
  await useTree(f3, TREES[3]);
  assert.equal(f3.player.getInterfaceId(), INTERFACE);
});

for (const [loc, x, y, z] of [[30920, 3767, 3880, 1], [30924, 3677, 3871, 0]]) {
  test(`Use on nearby unlisted ${loc} leaves the menu closed and discovery unchanged`, async (t) => {
    const f = makeActor(t, [x, y - 1, z]);
    const object = new h.core.GameObject(loc, new h.core.Location(x, y, z), 10, 0, null);
    h.core.MapObjects.add(object);
    t.after(() => h.core.MapObjects.remove(object));
    await useTree(f, { loc, obj: [x, y, z] });
    assert.equal(f.player.getInterfaceId(), -1);
    assert.equal(f.player.getAttribute(DISCOVERED_ATTRIBUTE) ?? 0, 0);
  });
}

test("current-tree and undiscovered refusals keep the player in place, and an unlisted loc is ignored", async (t) => {
  const f = makeActor(t, TREES[3].stand);
  await useTree(f, TREES[3]);
  f.messages.length = 0;

  // Click Mushroom Meadow (current tree).
  await f.connection.dispatch([buttonPacket(BUTTON_CHILDS[3])]);
  h.ticks(f, 2);
  assert.ok(f.messages.some((m) => m.text === "You are already at that Magic Mushtree."));
  assert.equal(f.player.getInterfaceId(), INTERFACE);

  // Click House on the Hill (undiscovered).
  f.messages.length = 0;
  await f.connection.dispatch([buttonPacket(BUTTON_CHILDS[0])]);
  h.ticks(f, 2);
  assert.ok(f.messages.some((m) => m.text === "You haven't discovered that Magic Mushtree yet."));
  assert.equal(f.player.getInterfaceId(), INTERFACE);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], TREES[3].stand);

  // Unlisted Magic Mushtree loc outside Fossil Island does not open 608.
  const f2 = makeActor(t, [3222, 3222, 0]);
  const MagicMushtrees = require("../plugins/world/MagicMushtrees.plugin.js");
  MagicMushtrees._test.useMushtree({ player: f2.player, object: { getLocation: () => new h.core.Location(3222, 3223, 0) } });
  assert.equal(f2.player.getInterfaceId(), -1);
});

const BUSY_VARBIT = 12393;
const RESET_ANIM = 65535;
const FADE_OVERLAY = 174;
const FADE_OVERLAY_MESSAGE = (FADE_OVERLAY << 16) | 4;
const OVERLAY_ATMOSPHERE_UID = (161 << 16) | 1;

function spyExtras(f) {
  const sender = f.player.getPacketSender();
  const extras = { sounds: [], scripts: [], closes: [], facings: [], varbits: [] };
  const mount = sender.mountSubInterface.bind(sender);
  extras.mounts = [];
  sender.mountSubInterface = (...args) => {
    extras.mounts.push({ tick: f.tick, args });
    return mount(...args);
  };
  const origSound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { extras.sounds.push({ tick: f.tick, id }); return origSound(id, ...rest); };
  const origScript = sender.sendInterfaceScript.bind(sender);
  sender.sendInterfaceScript = (id, ...rest) => { extras.scripts.push({ tick: f.tick, id, args: rest }); return origScript(id, ...rest); };
  const origClose = sender.closeSubInterface.bind(sender);
  sender.closeSubInterface = (uid, ...rest) => { extras.closes.push({ tick: f.tick, uid }); return origClose(uid, ...rest); };
  const origVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value, ...rest) => { extras.varbits.push({ tick: f.tick, id, value }); return origVarbit(id, value, ...rest); };
  const origFace = f.player.setPositionToFace.bind(f.player);
  f.player.setPositionToFace = (loc) => {
    extras.facings.push({ tick: f.tick, loc: loc ? [loc.getX(), loc.getY(), loc.getZ()] : null });
    return origFace(loc);
  };
  return extras;
}

test("Mushroom Meadow to Verdant Valley uses the recorded crawl and fade timing (80a08834 t9966-9977, fbaa54ea t1052-1063)", async (t) => {
  const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  const extras = spyExtras(f);
  await useTree(f, TREES[3]);
  const openTick = f.tick;

  // One tick after opening, varbit busy (12393) becomes 1.
  assert.deepEqual(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === BUSY_VARBIT), [], "busy not yet 1 on open tick");
  h.tick(f);
  assert.deepEqual(
    f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === BUSY_VARBIT).map((c) => [c.tick - openTick, c.args[1]]),
    [[1, 1]],
    "busy becomes 1 one tick after open",
  );

  // Wait another tick then choose Verdant Valley (button2 = 608:8).
  h.tick(f);
  f.calls.length = 0;
  f.animations.length = 0;
  extras.sounds.length = 0;
  extras.scripts.length = 0;
  extras.closes.length = 0;
  extras.facings.length = 0;

  await f.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.tick(f);
  const chooseTick = f.tick;

  // Tick 0 of crawl: face mushtree, anim 844, script 2158, sound 2266, 174:4 "", fade out, close 608; busy stays 1.
  assert.ok(extras.facings.some((x) => x.tick === chooseTick && x.loc?.join(",") === "3674,3871,0"), "faces Mushroom Meadow tree");
  assert.deepEqual(f.animations.filter((a) => a.tick === chooseTick).map((a) => a.id), [844], "crawl animation 844");
  assert.ok(extras.scripts.some((s) => s.tick === chooseTick && s.id === 2158), "chatdefault_restoreinput 2158");
  assert.ok(extras.sounds.some((s) => s.tick === chooseTick && s.id === 2266), "sound 2266");
  assert.ok(f.calls.some((c) => c.tick === chooseTick && c.name === "sendString" && c.args[0] === "" && c.args[1] === FADE_OVERLAY_MESSAGE), "clears 174:4");
  assert.ok(extras.mounts.some((c) => c.tick === chooseTick && c.args[0] === OVERLAY_ATMOSPHERE_UID && c.args[1] === FADE_OVERLAY && c.args[3]?.postScripts?.[0]?.scriptId === 948 && c.args[3].postScripts[0].args.join(",") === "0,255,0,0,50"), "fade out script 948");
  assert.equal(f.player.getInterfaceId(), -1);
  assert.deepEqual(f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === BUSY_VARBIT), [], "no spurious busy=0 when closing 608 into crawl");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);

  // Ticks 1-2: still at origin, movement blocked.
  h.ticks(f, 2);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], TREES[3].stand);

  // Tick 3: moves to Verdant Valley (3760, 3758, 0) and resets animation (DEFAULT_RESET_ANIMATION = 65535).
  h.tick(f);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], TREES[1].stand);
  assert.ok(f.animations.some((a) => a.tick === chooseTick + 3 && a.id === RESET_ANIM), "resets animation on move tick");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), true, "still held until fade-in tick");

  // Tick 4: movement unblocked, busy -> 0, anim reset, 174:4 "", fade in script 948.
  h.tick(f);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.ok(extras.varbits.some((v) => v.tick === chooseTick + 4 && v.id === BUSY_VARBIT && v.value === 0), "busy clears to 0 on fade-in");
  assert.ok(f.animations.some((a) => a.tick === chooseTick + 4 && a.id === RESET_ANIM), "resets animation on fade-in");
  assert.ok(f.calls.some((c) => c.tick === chooseTick + 4 && c.name === "sendString" && c.args[0] === "" && c.args[1] === FADE_OVERLAY_MESSAGE), "clears 174:4 on fade-in");
  assert.ok(extras.mounts.some((c) => c.tick === chooseTick + 4 && c.args[0] === OVERLAY_ATMOSPHERE_UID && c.args[1] === FADE_OVERLAY && c.args[3]?.postScripts?.[0]?.args?.join(",") === "0,0,0,255,50"), "fade in script 948");

  // Tick 6: overlay closes.
  h.ticks(f, 2);
  assert.ok(extras.closes.some((c) => c.tick === chooseTick + 6 && c.uid === OVERLAY_ATMOSPHERE_UID), "closes overlay_atmosphere on +6");
  assert.equal(f.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);
});

test("Escape on menu clears busy when set and sends no busy when closed on open tick; shared busy and atmosphere overlay are respected", async (t) => {
  // Close after tick +1: busy 1 -> 0.
  const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  const extras = spyExtras(f);
  await useTree(f, TREES[3]);
  h.tick(f); // busy = 1
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  assert.deepEqual(
    extras.varbits.filter((v) => v.id === BUSY_VARBIT).map((v) => v.value),
    [1, 0],
  );
  assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);

  // Close synchronously on the open tick (before +1): never sends busy 1 or 0.
  const f2 = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  const extras2 = spyExtras(f2);
  await useTree(f2, TREES[3]);
  f2.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f2, 3);
  assert.deepEqual(extras2.varbits.filter((v) => v.id === BUSY_VARBIT), []);
  assert.equal(f2.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);

  // Shared busy: if setBusyModal(true) holds busy on fade-in, mushtree does not clear it to 0.
  const f3 = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  const extras3 = spyExtras(f3);
  await useTree(f3, TREES[3]);
  h.tick(f3);
  await f3.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(f3, 4); // landed on tick 3, right before fade-in on tick 4
  f3.player.getPacketSender().setBusyModal(true);
  extras3.varbits.length = 0;
  h.ticks(f3, 4);
  assert.deepEqual(extras3.varbits.filter((v) => v.id === BUSY_VARBIT && v.value === 0), [], "does not clear another busyModal's busy");
  f3.player.getPacketSender().setBusyModal(false);

  // Shared overlay_atmosphere: another overlay mounted in 161:1 during the crawl is not closed on tick +6.
  const f4 = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(f4, TREES[3]);
  await f4.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(f4, 2);
  f4.player.getPacketSender().sendSubInterface(OVERLAY_ATMOSPHERE_UID, 96, 1); // darkness overlay takes 161:1
  const otherMount = f4.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID);
  h.ticks(f4, 7);
  assert.equal(f4.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), otherMount, "foreign atmosphere overlay stays mounted");
});

test("a pre-existing fade survives crawl start, interruption and completion with its message intact", async (t) => {
  for (const interrupt of [false, true]) {
    const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 10 });
    await useTree(f, TREES[3]);
    h.tick(f);
    const sender = f.player.getPacketSender();
    sender.sendSubInterface(OVERLAY_ATMOSPHERE_UID, FADE_OVERLAY, 1);
    const foreign = sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID);
    assert.equal(foreign.groupId, FADE_OVERLAY);
    const intact = () => {
      assert.equal(sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), foreign);
      assert.ok(!f.calls.some(c => c.name === "sendString" && c.args[1] === FADE_OVERLAY_MESSAGE));
    };
    await f.connection.dispatch([buttonPacket(8)]);
    intact();
    if (interrupt) {
      h.tick(f); // Process the choice before interrupting the crawl.
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
      intact();
      f.player.moveTo(new h.core.Location(3682, 3871, 0));
    }
    h.ticks(f, 9);
    if (interrupt) {
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      assert.equal(sender.getVarbit(BUSY_VARBIT), 0);
    }
    intact();
    assert.equal(f.player.getLocation().getX(), interrupt ? 3682 : 3760);
  }
});

test("destinationAllowed refusal stops the crawl before animation or fade and clears busy", async (t) => {
  let block = true;
  h.PM.createApi("MushtreeLockedTest").onCanTeleport((event) => {
    if (!block || event.destination?.getX?.() !== 3760 || event.destination?.getY?.() !== 3758) return;
    event.player.sendMessage("You haven't unlocked that area yet.");
    event.allow = false;
  });
  try {
    const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
    await useTree(f, TREES[3]);
    h.tick(f); // busy = 1
    f.calls.length = 0;
    f.animations.length = 0;
    f.messages.length = 0;
    await f.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
    h.ticks(f, 7);
    assert.ok(f.messages.some((m) => m.text === "You haven't unlocked that area yet."));
    assert.deepEqual(f.animations, [], "no crawl animation on refusal");
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], TREES[3].stand);
    assert.ok(f.calls.some((c) => c.name === "sendVarbit" && c.args[0] === BUSY_VARBIT && c.args[1] === 0), "busy cleared on refusal");
  } finally {
    block = false;
  }
});

const MAIN_MODAL = (161 << 16) | 16;
const BANK_INTERFACE_ID = 12;
const VARROCK_TELEPORT_TAB = 8007;

for (const amount of [true, false]) {
  test(`${amount ? "dialogue_amount" : "dialogue_input"} retires 608 even when answered before the next tick`, async (t) => {
    for (const held of [false, true]) {
      const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 10 });
      const sender = f.player.getPacketSender();
      const replies = [];
      const action = { execute(value) { replies.push(value); } };
      await useTree(f, TREES[3]);
      h.tick(f);
      const extras = spyExtras(f);
      if (amount) {
        f.player.setEnteredAmountAction(action);
        sender.sendEnterAmountPrompt("How many?");
      } else {
        f.player.setEnteredSyntaxAction(action);
        sender.sendEnterInputPrompt("What name?");
      }
      if (held) {
        h.tick(f);
        assert.equal(f.player.getInterfaceId(), -1);
        assert.equal(sender.hasInputPrompt(), true);
      }
      await f.connection.dispatch([amount ? { type: "dialogue_amount", amount: 5 } : { type: "dialogue_input", value: "abc" }]);
      f.connection.processTurnPackets();
      await f.connection.dispatch([buttonPacket(8)]);
      h.ticks(f, 9);
      assert.deepEqual(replies, [amount ? 5 : "abc"]);
      assert.equal(sender.getSubInterfaceAt(MAIN_MODAL), undefined);
      assert.equal(f.player.getInterfaceId(), -1);
      assert.ok(!extras.scripts.some(s => s.id === 2158));
      assert.ok(f.player.getLocation().equals(new h.core.Location(...TREES[3].stand)));
      await useTree(f, TREES[3]);
      await f.connection.dispatch([buttonPacket(8)]);
      h.ticks(f, 9);
      assert.ok(f.player.getLocation().equals(new h.core.Location(...TREES[1].stand)));
    }
  });
}

test("menu busy passes to a teleport or same-turn reopen and settles on Escape and shutdown", async (t) => {
  const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 10 });
  const extras = spyExtras(f);
  const writes = () => extras.varbits.filter(v => v.id === BUSY_VARBIT).map(v => v.value);
  await useTree(f, TREES[3]);
  h.tick(f);
  h.core.TeleportHandler.teleport(f.player, new h.core.Location(3212, 3424, 0), h.core.TeleportType.NORMAL, false);
  h.ticks(f, 9);
  assert.deepEqual(writes(), [1, 1, 0]);
  assert.equal(f.player.getLocation().getX(), 3212);
  f.player.moveTo(new h.core.Location(...TREES[3].stand));
  h.ticks(f, 2);
  extras.varbits.length = 0;
  await useTree(f, TREES[3]);
  h.tick(f);
  // A blocked close defers release. Reacquire before another task tick.
  f.player.getMovementQueue().setBlockMovement(true);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getMovementQueue().setBlockMovement(false);
  await f.connection.dispatch([{ type: "object_option", id: TREES[3].loc, x: 3674, y: 3871, clickType: 1 }]);
  f.connection.processTurnPackets();
  h.core.TaskManager.processWalkTo(f.player.getIndex());
  assert.equal(f.player.getInterfaceId(), INTERFACE);
  h.tick(f);
  assert.equal(f.player.getInterfaceId(), INTERFACE);
  assert.deepEqual(writes(), [1]);
  await f.connection.dispatch([{ type: "interface_close" }]);
  h.tick(f);
  assert.deepEqual(writes(), [1, 0]);
  await useTree(f, TREES[3]);
  h.tick(f);
  f.player.getMovementQueue().setBlockMovement(true);
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getMovementQueue().setBlockMovement(false);
  assert.deepEqual(writes(), [1, 0, 1]);
  h.PM.emitServerShutdown({});
  assert.deepEqual(writes(), [1, 0, 1, 0]);
  h.tick(f);
  assert.deepEqual(writes(), [1, 0, 1, 0]);
});

test("replacement windows (Bank, sub-interface modal, creation menu, input prompt, dialogue) drop the mushtree menu without losing the replacement or sending spurious busy=0", async (t) => {
  // 1. Bank opened over 608: no spurious busy=0, stale click does not close Bank or send refusal.
  const fBank = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  const exBank = spyExtras(fBank);
  await useTree(fBank, TREES[3]);
  h.tick(fBank); // busy = 1
  exBank.varbits.length = 0;
  fBank.messages.length = 0;
  fBank.player.getBank(0).open();
  assert.equal(fBank.player.getInterfaceId(), BANK_INTERFACE_ID);
  assert.deepEqual(exBank.varbits.filter((v) => v.id === BUSY_VARBIT && v.value === 0), [], "no spurious busy=0 when Bank opens");
  await fBank.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]); // stale travel click
  await fBank.connection.dispatch([buttonPacket(BUTTON_CHILDS[3])]); // stale same-tree click
  await fBank.connection.dispatch([buttonPacket(BUTTON_CHILDS[0])]); // stale undiscovered click
  h.ticks(fBank, 6);
  assert.equal(fBank.player.getInterfaceId(), BANK_INTERFACE_ID, "Bank stays open");
  assert.equal(fBank.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL)?.groupId, BANK_INTERFACE_ID);
  assert.deepEqual([fBank.player.getLocation().getX(), fBank.player.getLocation().getY()], TREES[3].stand.slice(0, 2));
  assert.equal(fBank.messages.some((m) => /Magic Mushtree/.test(m.text)), false, "no stale mushtree messages");

  // 2. Sub-interface modal mounted on MAIN_MODAL without calling setInterfaceId.
  const fSub = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fSub, TREES[3]);
  h.tick(fSub);
  const spySub = spyExtras(fSub);
  fSub.player.getPacketSender().sendSubInterface(MAIN_MODAL, 275, 0);
  const subMount = fSub.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL);
  const mountSub = fSub.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL);
  assert.ok(mountSub);
  await fSub.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fSub, 6);
  assert.equal(fSub.player.getInterfaceId(), -1);
  assert.equal(fSub.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL), mountSub);
  assert.ok(!spySub.scripts.some(s => s.id === 2158));
  assert.equal(fSub.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL), subMount, "replacement modal stays mounted");
  assert.deepEqual([fSub.player.getLocation().getX(), fSub.player.getLocation().getY()], TREES[3].stand.slice(0, 2));

  // 3. Creation menu (270) opened over 608.
  const fCreate = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fCreate, TREES[3]);
  h.tick(fCreate);
  const spyCreate = spyExtras(fCreate);
  const senderCreate = fCreate.player.getPacketSender();
  const chatModal = (162 << 16) | 568;
  const replies = [];
  const menu = new h.core.CreationMenu("How many?", [952], {
    execute: (id, amount) => replies.push([id, amount]),
  });
  assert.equal(senderCreate.getVarbit(BUSY_VARBIT), 1);
  senderCreate.sendCreationMenu(menu);
  // Check the open event before a tick or packet can retire 608 via the open counter.
  assert.equal(fCreate.player.getInterfaceId(), -1, "creation menu immediately retires 608");
  assert.equal(senderCreate.getSubInterfaceAt(MAIN_MODAL), undefined);
  assert.equal(senderCreate.getVarbit(BUSY_VARBIT), 0);
  const mountCreate = senderCreate.getSubInterfaceAt(chatModal);
  assert.equal(mountCreate?.groupId, 270);
  await fCreate.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  fCreate.connection.processTurnPackets();
  assert.equal(senderCreate.getSubInterfaceAt(chatModal), mountCreate);
  assert.equal(fCreate.player.getCreationMenu(), menu);
  await fCreate.connection.dispatch([{ type: "dialogue_continue", widgetId: (270 << 16) | 15, childIndex: 1 }]);
  fCreate.connection.processTurnPackets();
  assert.deepEqual(replies, [[952, 1]]);
  assert.equal(fCreate.player.getCreationMenu(), null);
  assert.equal(senderCreate.getSubInterfaceAt(chatModal), undefined);
  h.ticks(fCreate, 6);
  assert.ok(!spyCreate.scripts.some(s => s.id === 2158));
  assert.deepEqual([fCreate.player.getLocation().getX(), fCreate.player.getLocation().getY()], TREES[3].stand.slice(0, 2));

  // 4. Input prompt opened over 608.
  const fPrompt = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fPrompt, TREES[3]);
  h.tick(fPrompt);
  fPrompt.player.setEnteredAmountAction({ execute() {} });
  await fPrompt.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fPrompt, 6);
  assert.deepEqual([fPrompt.player.getLocation().getX(), fPrompt.player.getLocation().getY()], TREES[3].stand.slice(0, 2));

  // 5. Dialogue opened over 608.
  const fDlg = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fDlg, TREES[3]);
  h.tick(fDlg);
  const spyDlg = spyExtras(fDlg);
  fDlg.player.getDialogueManager().startDialogues(new h.core.DialogueChainBuilder().add(new h.core.StatementDialogue(0, "Replacement box.")));
  const mountDlg = fDlg.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568);
  assert.ok(mountDlg);
  await fDlg.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fDlg, 6);
  assert.equal(fDlg.player.getInterfaceId(), -1);
  assert.equal(fDlg.player.getPacketSender().getSubInterfaceAt((162 << 16) | 568), mountDlg);
  assert.ok(!spyDlg.scripts.some(s => s.id === 2158));
  assert.equal(fDlg.player.getPacketSender().getSubInterfaceAt(MAIN_MODAL), undefined);
  assert.deepEqual([fDlg.player.getLocation().getX(), fDlg.player.getLocation().getY()], TREES[3].stand.slice(0, 2));
  assert.equal(fDlg.player.getDialogueManager().isActive(), true, "replacement dialogue stays active");
});

test("menu exits: walk, raw move, forced move, stale clicks, run orb, side tab, emote, duplicate click, Use during crawl, and second player", async (t) => {
  // Walk / raw move closes menu and clears busy.
  const fWalk = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fWalk, TREES[3]);
  h.tick(fWalk);
  await fWalk.connection.dispatch([{ type: "move", x: 3677, y: 3871, run: false }]);
  h.ticks(fWalk, 2);
  assert.equal(fWalk.player.getInterfaceId(), -1);
  assert.equal(fWalk.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);

  // Forced move while menu open refuses click and closes own menu.
  const fForce = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fForce, TREES[3]);
  h.tick(fForce);
  fForce.player.setForceMovement(new h.core.ForceMovement(
    fForce.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, 0,
  ));
  await fForce.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fForce, 6);
  assert.equal(fForce.player.getInterfaceId(), -1);
  assert.notDeepEqual([fForce.player.getLocation().getX(), fForce.player.getLocation().getY()], TREES[1].stand.slice(0, 2));

  // Stale same-tree and undiscovered clicks after moveTo away do not emit mushtree messages and close menu.
  for (const child of [BUTTON_CHILDS[3], BUTTON_CHILDS[0]]) {
    const fStale = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
    await useTree(fStale, TREES[3]);
    h.tick(fStale);
    fStale.messages.length = 0;
    fStale.player.moveTo(new h.core.Location(3682, 3871, 0));
    h.tick(fStale);
    await fStale.connection.dispatch([buttonPacket(child)]);
    h.ticks(fStale, 2);
    assert.equal(fStale.player.getInterfaceId(), -1);
    assert.equal(fStale.messages.some((m) => /Magic Mushtree/.test(m.text)), false);
  }

  // Run orb toggle (varp_transmit 173) and side tab click while menu is open do not soft-lock; player can still travel.
  const fOrb = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  fOrb.player.getInventory().add(new h.core.Item(VARROCK_TELEPORT_TAB, 1));
  await useTree(fOrb, TREES[3]);
  h.tick(fOrb);
  const wasRunning = fOrb.player.isRunningReturn();
  await fOrb.connection.dispatch([{ type: "varp_transmit", varpId: 173, value: wasRunning ? 0 : 1 }]);
  h.tick(fOrb);
  assert.notEqual(fOrb.player.isRunningReturn(), wasRunning, "run orb toggled");
  await fOrb.connection.dispatch([{ type: "widget_action", widgetId: (161 << 16) | 62, groupId: 161, childId: 62, slot: -1, buttonNum: 1, opId: 1 }]);
  h.tick(fOrb);
  assert.equal(fOrb.player.getInventory().get(0).getId(), VARROCK_TELEPORT_TAB);
  assert.equal(fOrb.player.getInterfaceId(), INTERFACE, "menu stays open after run orb and side tab");
  await fOrb.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fOrb, 7);
  assert.deepEqual([fOrb.player.getLocation().getX(), fOrb.player.getLocation().getY(), fOrb.player.getLocation().getZ()], TREES[1].stand);

  // Emote / side tab while menu open: no soft-lock (either closes menu cleanly or allows travel).
  const fEmote = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fEmote, TREES[3]);
  h.tick(fEmote);
  await fEmote.connection.dispatch([{ type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, slot: 0, buttonNum: 1, opId: 1 }]);
  h.ticks(fEmote, 2);
  if (fEmote.player.getInterfaceId() === INTERFACE) {
    await fEmote.connection.dispatch([{ type: "interface_close" }]);
    h.tick(fEmote);
  }
  assert.equal(fEmote.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  assert.equal(fEmote.player.getMovementQueue().isMovementBlocked(), false);

  // Two clicks on one tick + Use click during crawl + second player unaffected.
  const fDup = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  const bystander = makeActor(t, [3676, 3872, 0], { [DISCOVERED_ATTRIBUTE]: 0 });
  const exDup = spyExtras(fDup);
  await useTree(fDup, TREES[3]);
  h.tick(fDup);
  fDup.animations.length = 0;
  exDup.sounds.length = 0;
  await fDup.connection.dispatch([buttonPacket(BUTTON_CHILDS[1]), buttonPacket(BUTTON_CHILDS[1])]);
  h.tick(fDup);
  assert.equal(fDup.animations.filter((a) => a.id === 844).length, 1, "only one crawl starts");
  assert.equal(exDup.sounds.filter((s) => s.id === 2266).length, 1, "only one crawl sound");
  // Clicking Use during the crawl does not re-open 608.
  await fDup.connection.dispatch([{ type: "object_option", id: TREES[3].loc, x: TREES[3].obj[0], y: TREES[3].obj[1], clickType: 1 }]);
  h.tick(fDup);
  assert.equal(fDup.player.getInterfaceId(), -1, "608 does not open mid-crawl");
  h.ticks(fDup, 6);
  assert.deepEqual([fDup.player.getLocation().getX(), fDup.player.getLocation().getY()], TREES[1].stand.slice(0, 2));
  assert.deepEqual([bystander.player.getLocation().getX(), bystander.player.getLocation().getY()], [3676, 3872], "bystander unaffected");
  assert.equal(bystander.player.getAttribute(DISCOVERED_ATTRIBUTE), 0);
  assert.equal(bystander.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
});

test("mid-crawl interruptions: real death, spell teleport, tablet teleport, same-tile moveTo, forced move, and logout", async (t) => {
  // 1. Real death at crawl ticks 1 and 2: aborts immediately, stays where they fell, closes fade overlay, clears busy.
  for (const deathTick of [1, 2]) {
    const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
    await useTree(f, TREES[3]);
    h.tick(f);
    await f.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
    h.ticks(f, deathTick); // tick 1 = chooseTick, tick 2 = crawl tick 1
    f.player.setHitpoints(0);
    f.player.appendDeath();
    h.ticks(f, 10);
    assert.notDeepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], TREES[1].stand.slice(0, 2), `death at tick ${deathTick} does not land at destination`);
    assert.equal(f.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined, `death at tick ${deathTick} closes fade overlay`);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0, `death at tick ${deathTick} clears busy`);
  }

  // 2. Spell teleport mid-crawl: aborts crawl, does not overwrite teleport destination or clear teleport's busy/movement hold.
  const fSpell = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  const exSpell = spyExtras(fSpell);
  await useTree(fSpell, TREES[3]);
  h.tick(fSpell);
  await fSpell.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fSpell, 2); // crawl tick 1
  const varrock = new h.core.Location(3212, 3424, 0);
  exSpell.varbits.length = 0;
  h.core.TeleportHandler.teleport(fSpell.player, varrock, h.core.TeleportType.NORMAL, false);
  h.tick(fSpell); // crawl sees isTeleportingReturn() and aborts without clearing teleport's busy or movement hold
  assert.equal(fSpell.player.getMovementQueue().isMovementBlocked(), true, "teleport keeps movement blocked until landing");
  assert.equal(exSpell.varbits.some((v) => v.id === BUSY_VARBIT && v.value === 0), false, "crawl abort does not clear teleport busy");
  h.ticks(fSpell, 8);
  assert.deepEqual([fSpell.player.getLocation().getX(), fSpell.player.getLocation().getY()], [3212, 3424], "spell teleport lands at Varrock");
  assert.equal(fSpell.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);

  // 3. Teleport tablet mid-crawl: aborts crawl and lands at tablet destination.
  const fTab = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  fTab.player.getInventory().add(new h.core.Item(VARROCK_TELEPORT_TAB, 1));
  await useTree(fTab, TREES[3]);
  h.tick(fTab);
  await fTab.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fTab, 2);
  h.core.TeleportHandler.teleport(fTab.player, varrock, h.core.TeleportType.TELE_TAB, false);
  h.ticks(fTab, 10);
  assert.deepEqual([fTab.player.getLocation().getX(), fTab.player.getLocation().getY()], [3212, 3424], "tablet teleport wins over crawl");
  assert.equal(fTab.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);

  // 4. Same-tile moveTo (teleportSerial bump) mid-crawl: aborts cleanly, closes overlay, clears busy, resets anim, unblocks movement.
  const fSerial = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fSerial, TREES[3]);
  h.tick(fSerial);
  await fSerial.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fSerial, 2);
  fSerial.animations.length = 0;
  fSerial.player.moveTo(new h.core.Location(...TREES[3].stand)); // same tile, bumps teleportSerial
  h.ticks(fSerial, 6);
  assert.deepEqual([fSerial.player.getLocation().getX(), fSerial.player.getLocation().getY()], TREES[3].stand.slice(0, 2));
  assert.equal(fSerial.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(fSerial.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);
  assert.equal(fSerial.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  assert.ok(fSerial.animations.some((a) => a.id === RESET_ANIM), "resets crawl animation on abort");

  // 5. Forced move mid-crawl: aborts cleanly without pulling player to mushtree destination.
  const fForce = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fForce, TREES[3]);
  h.tick(fForce);
  await fForce.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fForce, 2);
  fForce.player.setForceMovement(new h.core.ForceMovement(
    fForce.player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, 0,
  ));
  h.ticks(fForce, 6);
  assert.notDeepEqual([fForce.player.getLocation().getX(), fForce.player.getLocation().getY()], TREES[1].stand.slice(0, 2));
  assert.equal(fForce.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);
  assert.equal(fForce.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);

  // 6. Logout mid-crawl (pre-landing and post-landing): no errors, cleans up cleanly.
  for (const afterTicks of [2, 5]) {
    const fOut = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
    await useTree(fOut, TREES[3]);
    h.tick(fOut);
    await fOut.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
    h.ticks(fOut, afterTicks);
    h.leave(fOut);
    h.ticks(fOut, 6);
  }
});

test("called-off server shutdown at menu open and every tick of the crawl leaves the player fit to play on (#10993)", async (t) => {
  // Shutdown while menu is open, then called off: player can immediately use mushtree and travel.
  const fMenu = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
  await useTree(fMenu, TREES[3]);
  h.tick(fMenu); // busy = 1
  h.PM.emitServerShutdown({});
  assert.equal(fMenu.player.getInterfaceId(), -1);
  assert.equal(fMenu.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  await useTree(fMenu, TREES[3]);
  assert.equal(fMenu.player.getInterfaceId(), INTERFACE);
  await fMenu.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
  h.ticks(fMenu, 7);
  assert.deepEqual([fMenu.player.getLocation().getX(), fMenu.player.getLocation().getY(), fMenu.player.getLocation().getZ()], TREES[1].stand);

  // Shutdown at every tick 0..5 of the crawl, then called off: no stuck overlay/busy/movement lock, can play on.
  for (let stopAfter = 1; stopAfter <= 6; stopAfter++) {
    const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 0b1010 });
    await useTree(f, TREES[3]);
    h.tick(f);
    await f.connection.dispatch([buttonPacket(BUTTON_CHILDS[1])]);
    h.ticks(f, stopAfter); // 1 = crawl tick 0, 4 = crawl tick 3 (landed), 6 = crawl tick 5
    h.PM.emitServerShutdown({});
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `stopAfter=${stopAfter}: movement unblocked`);
    assert.equal(f.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined, `stopAfter=${stopAfter}: overlay closed`);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0, `stopAfter=${stopAfter}: busy cleared`);
    // Play on: use whichever mushtree the player stands by and travel to the other.
    const atDest = f.player.getLocation().getX() === TREES[1].stand[0];
    const fromTree = atDest ? TREES[1] : TREES[3];
    const toIdx = atDest ? 3 : 1;
    await useTree(f, fromTree);
    assert.equal(f.player.getInterfaceId(), INTERFACE, `stopAfter=${stopAfter}: can reopen mushtree after called-off shutdown`);
    await f.connection.dispatch([buttonPacket(BUTTON_CHILDS[toIdx])]);
    h.ticks(f, 7);
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY(), f.player.getLocation().getZ()], TREES[toIdx].stand, `stopAfter=${stopAfter}: completes next trip`);
  }
});

const runner = require("../plugins/skills/agility/ObstacleRunner.Agility");

const { Server } = require("../dist/Server");
const { GameConstants } = require("../dist/game/GameConstants");

async function stopCalledOff() {
  const saves = GameConstants.PLAYER_PERSISTENCE, { refusedAtShutdown } = saves, { error } = console;
  let refused = 0;
  saves.refusedAtShutdown = () => { refused++; return Promise.reject(new Error("write failed")); };
  console.error = (...args) => { if (!String(args[0]).startsWith("[shutdown] Persistence failed")) error(...args); };
  try {
    await Server.gracefulShutdown("test");
  } finally {
    saves.refusedAtShutdown = refusedAtShutdown;
    console.error = error;
  }
  assert.deepEqual([refused, Server.isShuttingDown()], [1, false]);
}

async function ready(t, crawl = false) {
  const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 10 });
  await useTree(f, TREES[3]);
  h.tick(f);
  assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 1);
  if (crawl) {
    await f.connection.dispatch([buttonPacket(8)]);
    h.tick(f);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), true);
  }
  return f;
}

test("a queued 608 click cannot choose from a replacement map", async t => {
  const f = await ready(t);
  const sender = f.player.getPacketSender();
  const first = sender.getSubInterfaceAt(MAIN_MODAL);
  await f.connection.dispatch([buttonPacket(8)]);
  sender.sendInterfaceRemoval();
  const object = new h.core.GameObject(TREES[3].loc, new h.core.Location(...TREES[3].obj), 10, 0, null);
  require("../plugins/world/MagicMushtrees.plugin")._test.useMushtree({ player: f.player, object });
  const second = sender.getSubInterfaceAt(MAIN_MODAL);
  assert.equal(second.groupId, INTERFACE);
  assert.notEqual(first, second);
  h.tick(f);
  assert.equal(sender.getSubInterfaceAt(MAIN_MODAL), second);
  assert.ok(!f.animations.some(a => a.id === 844));
  await f.connection.dispatch([buttonPacket(8)]);
  h.ticks(f, 7);
  assert.equal(f.player.getLocation().getX(), 3760);
});

for (const crawl of [false, true]) {
  const phase = crawl ? "crawl" : "menu";
  for (const change of ["force", "block", "movement-only obstacle", "busy obstacle"]) {
    test(`${phase} retires after ${change} without taking the next movement or busy hold`, async t => {
      const f = await ready(t, crawl);
      const { player } = f, movement = player.getMovementQueue();
      const obstacle = change.endsWith("obstacle");
      if (obstacle) runner.run({ player }, [{ wait: 10 }], { busyVarbit: change === "busy obstacle" });
      else if (change === "force") {
        player.setForceMovement(new h.core.ForceMovement(player.getLocation().clone(), new h.core.Location(1, 0, 0), 0, 30, 0, 0));
        player.setForceMovement(null);
      } else movement.setBlockMovement(true).setBlockMovement(false);
      if (!crawl) await f.connection.dispatch([buttonPacket(8)]);
      h.ticks(f, 5);
      assert.equal(player.getLocation().getX(), 3676);
      assert.equal(player.getInterfaceId(), -1);
      assert.equal(player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);
      assert.equal(movement.isMovementBlocked(), obstacle);
      assert.equal(player.getPacketSender().getVarbit(BUSY_VARBIT), Number(change === "busy obstacle"));
      if (obstacle) {
        assert.ok(runner.isBusy(player));
        h.ticks(f, 10);
        assert.equal(movement.isMovementBlocked(), false);
        assert.equal(player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
      }
    });
  }

  test(`${phase} stops before world removal on requestLogout`, async t => {
    const f = await ready(t, crawl);
    if (crawl) h.ticks(f, 2);
    else await f.connection.dispatch([buttonPacket(8)]);
    f.player.requestLogout();
    assert.ok(f.player.isLeavingWorld());
    h.tick(f);
    assert.equal(f.player.getLocation().getX(), 3676);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.getPacketSender().getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);
    h.core.World.process();
    assert.equal(f.player.isRegistered(), false);
  });

  for (const exit of ["finish", "interrupt", "shutdown"]) {
    test(`${phase} preserves a later busy write on ${exit}`, async t => {
      const f = await ready(t, crawl);
      const sender = f.player.getPacketSender();
      sender.sendVarbit(BUSY_VARBIT, 1);
      const write = sender.getBusyWrites();
      if (exit === "shutdown") await stopCalledOff();
      else if (exit === "interrupt") f.player.moveTo(new h.core.Location(3682, 3871, 0));
      if (!crawl && exit !== "shutdown") sender.sendInterfaceRemoval();
      h.ticks(f, 8);
      assert.equal(sender.getBusyWrites(), write);
      assert.equal(sender.getVarbit(BUSY_VARBIT), 1);
      assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
      assert.equal(sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), undefined);
      assert.equal(f.player.getInterfaceId(), -1);
    });
  }
}

test("optional movement and logout probes may be absent", async t => {
  const f = makeActor(t, TREES[3].stand, { [DISCOVERED_ATTRIBUTE]: 10 });
  const player = f.player;
  player.getForceMovementGeneration = player.isLeavingWorld = undefined;
  player.getMovementQueue().getBlockMovementGeneration = undefined;
  await useTree(f, TREES[3]);
  await f.connection.dispatch([buttonPacket(8)]);
  h.ticks(f, 8);
  assert.equal(player.getLocation().getX(), 3760);
  assert.equal(player.getMovementQueue().isMovementBlocked(), false);
});

test("Meadow faces the footprint on Use, then the anchor on choice and releases it at landing", async t => {
  const f = await ready(t);
  const face = () => f.player.getPositionToFace();
  assert.deepEqual([face().getX(), face().getY()], [3674.5, 3871.5]);
  await f.connection.dispatch([buttonPacket(8)]);
  h.tick(f);
  assert.deepEqual([face().getX(), face().getY()], [3674, 3871]);
  h.ticks(f, 3);
  assert.equal(face(), null);
});

for (const mode of ["both", "new HUD", "foreign HUD mount", "foreign fade", "no reset listener"]) {
  test(`HP HUD clears follow owned fades (80a08834 t9971 and t9975): ${mode}`, async t => {
    const f = await ready(t);
    const sender = f.player.getPacketSender();
    const extras = spyExtras(f);
    const hidden = [], hide = sender.sendInterfaceDisplayState.bind(sender);
    sender.sendInterfaceDisplayState = (uid, value) => {
      if (uid === ((303 << 16) | 5) && value) hidden.push(f.tick);
      return hide(uid, value);
    };
    if (mode === "no reset listener") {
      const hooks = h.PM.customEventHooks, key = "boss-hud:reset", saved = hooks.get(key);
      assert.ok(hooks.delete(key));
      t.after(() => hooks.set(key, saved));
    }
    const slot = mode === "foreign fade" ? OVERLAY_ATMOSPHERE_UID : (161 << 16) | 2;
    if (mode.startsWith("foreign")) sender.sendSubInterface(slot, mode === "foreign fade" ? 174 : 303, 1);
    const mount = sender.getSubInterfaceAt(slot);
    await f.connection.dispatch([buttonPacket(8)]);
    h.tick(f);
    const start = f.tick;
    if (mode === "new HUD") h.PM.emitCustomEvent("boss-hud:show", { player: f.player, npcId: 50, current: 42, maximum: 50 });
    h.ticks(f, 7);
    const expected = mode === "both" ? [start, start + 4] : mode === "new HUD" ? [start] : [];
    assert.deepEqual(hidden, expected);
    assert.deepEqual(extras.scripts.filter(s => s.id === 2249).map(s => [s.tick, s.args[0]]),
      expected.map(tick => [tick, [(303 << 16) | 1]]));
    assert.equal(sender.getSubInterfaceAt(slot), mount);
    assert.equal(f.player.getLocation().getX(), 3760);
    assert.equal(sender.getVarbit(BUSY_VARBIT), 0);
  });
}

test("all four map buttons reach the configured landing tiles and release their holds", async t => {
  for (let i = 0; i < TREES.length; i++) {
    const from = TREES[(i + 1) % TREES.length];
    const f = makeActor(t, from.stand, { [DISCOVERED_ATTRIBUTE]: 15 });
    await useTree(f, from);
    assert.equal(f.player.getInterfaceId(), INTERFACE);
    h.tick(f);
    await f.connection.dispatch([{ type: "dialogue_continue", widgetId: (INTERFACE << 16) | BUTTON_CHILDS[i], childIndex: -1 }]);
    h.ticks(f, 8);
    const at = f.player.getLocation();
    assert.deepEqual([at.getX(), at.getY(), at.getZ()], TREES[i].stand, TREES[i].name);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
    assert.equal(f.player.getPacketSender().getVarbit(BUSY_VARBIT), 0);
  }
});

test("a fade replaced inside the open hook is never lifted or closed by the crawl", async t => {
  const f = await ready(t);
  const sender = f.player.getPacketSender(), extras = spyExtras(f);
  const emit = sender.emitInterfaceOpened.bind(sender);
  let foreign;
  sender.emitInterfaceOpened = (slot, group, type) => {
    emit(slot, group, type);
    if (slot === OVERLAY_ATMOSPHERE_UID && group === FADE_OVERLAY && !foreign) {
      foreign = true;
      foreign = sender.mountSubInterface(slot, FADE_OVERLAY, 1);
      sender.sendString("Replacement", FADE_OVERLAY_MESSAGE);
    }
  };
  await f.connection.dispatch([buttonPacket(8)]);
  h.ticks(f, 8);
  assert.equal(foreign?.groupId, FADE_OVERLAY);
  assert.equal(sender.getSubInterfaceAt(OVERLAY_ATMOSPHERE_UID), foreign);
  assert.deepEqual(f.calls.filter(c => c.name === "sendString" && c.args[1] === FADE_OVERLAY_MESSAGE).map(c => c.args[0]), ["", "Replacement"]);
  assert.ok(!extras.scripts.some(s => s.id === 2249));
});
