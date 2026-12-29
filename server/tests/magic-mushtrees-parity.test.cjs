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
