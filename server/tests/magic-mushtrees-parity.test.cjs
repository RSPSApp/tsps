// Run after `yarn build`: node --test tests/magic-mushtrees-parity.test.cjs
// Real-packet parity tests for Fossil Island's Magic Mushtrees (docs/spirit-trees.md),
// against rev 242-243 normal-world rsprox.com recordings (80a08834, fbaa54ea, 832babad, 7ee001a1, 82ff82a5).
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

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
  assert.deepEqual(hookErrors, [], "no runtime hook errors");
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
  assert.ok(f.calls.some((c) => c.tick === chooseTick && c.name === "sendSubInterface" && c.args[0] === OVERLAY_ATMOSPHERE_UID && c.args[1] === FADE_OVERLAY && c.args[3]?.postScripts?.[0]?.scriptId === 948 && c.args[3].postScripts[0].args.join(",") === "0,255,0,0,50"), "fade out script 948");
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
  assert.ok(f.calls.some((c) => c.tick === chooseTick + 4 && c.name === "sendSubInterface" && c.args[0] === OVERLAY_ATMOSPHERE_UID && c.args[1] === FADE_OVERLAY && c.args[3]?.postScripts?.[0]?.args?.join(",") === "0,0,0,255,50"), "fade in script 948");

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
