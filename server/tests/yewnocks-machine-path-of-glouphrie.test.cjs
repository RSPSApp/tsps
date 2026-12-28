// Run after `yarn build`: node --test tests/yewnocks-machine-path-of-glouphrie.test.cjs
//
// Yewnock's machine and disc exchanger, clicked as a client clicks them (rsprox 243/970523 ticks 4269-4517).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const MACHINE = 49662, EXCHANGER = 49663;
const RED_CIRCLE = 9597, YELLOW_PENTAGON = 9608, GREEN_SQUARE = 9611, BLUE_CIRCLE = 9613, INDIGO_SQUARE = 9619, VIOLET_TRIANGLE = 9622;
const TARGETS = "the-path-of-glouphrie:machine-discs";

before(async () => {
  h.key = "the_path_of_glouphrie";
  await h.setup([[2774, 4256]], { definitions: true });
});
after(() => h.teardown());

const actor = (t, items, extra = {}) => {
  const f = h.actor(t, { at: [2775, 4256, 0], stage: 16, done: [], items, attributes: { "the-path-of-glouphrie:migration": 2, ...extra } });
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  return f;
};
const varp = (f, id) => f.player.getPacketSender().getVarp(id);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const use = (f, id, option) => PM.emitObjectInteraction({
  player: f.player, objectId: id, clickType: 1, option, handled: false, location: { x: 2774, y: id === MACHINE ? 4256 : 4257, z: 0 },
  definition: h.core.ObjectDefinition.forId(id), object: new h.core.GameObject(id, new h.core.Location(2774, 4256, 0), 10, 0, null),
});
async function click(f, group, child, slot = 0xffff, itemId = 0xffff) {
  const frame = Buffer.alloc(9);
  frame[0] = 23; // IF_BUTTON1
  frame.writeInt32BE((group << 16) | child, 1);
  frame.writeUInt16BE(slot, 5);
  frame.writeUInt16BE(itemId, 7);
  await f.connection.dispatch(decodeClientPackets(frame));
  f.connection.processTurnPackets();
}
async function put(f, itemId, group, child) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  await click(f, 852, 0, slot, itemId);
  await click(f, group, child);
}

test("the machine shows its three discs and starts on one disc and two of their worth", async (t) => {
  const f = actor(t, [VIOLET_TRIANGLE, RED_CIRCLE, YELLOW_PENTAGON], { [TARGETS]: [GREEN_SQUARE, BLUE_CIRCLE, GREEN_SQUARE] });
  assert.equal(use(f, MACHINE, "Operate"), true);
  assert.equal(f.player.getInterfaceId(), 848);
  assert.deepEqual([3994, 3995, 3996, 3997, 3998, 3999].map((id) => varp(f, id)), [-1, -1, -1, GREEN_SQUARE, BLUE_CIRCLE, GREEN_SQUARE]);

  await put(f, RED_CIRCLE, 848, 19); // the wrong one in the first place
  await put(f, VIOLET_TRIANGLE, 848, 20);
  await put(f, YELLOW_PENTAGON, 848, 21);
  await click(f, 848, 26);
  assert.equal(h.quest().getStage(f.player), 16);
  assert.equal(amount(f, RED_CIRCLE), 1, "a wrong set is not taken");
  await click(f, 848, 25);
  assert.equal(varp(f, 3994), -1);

  await put(f, VIOLET_TRIANGLE, 848, 19);
  assert.equal(varp(f, 3994), VIOLET_TRIANGLE);
  await put(f, VIOLET_TRIANGLE, 848, 20);
  assert.equal(varp(f, 3995), -1, "one disc is in one place");
  await put(f, RED_CIRCLE, 848, 20);
  await put(f, YELLOW_PENTAGON, 848, 21);
  const cameras = [], looks = [], resets = [], sender = f.player.getPacketSender();
  const move = sender.sendCameraMoveTo.bind(sender), look = sender.sendCameraLookAt.bind(sender), reset = sender.sendCameraReset.bind(sender);
  sender.sendCameraMoveTo = (...args) => { cameras.push(args.slice(0, 3)); return move(...args); };
  sender.sendCameraLookAt = (...args) => { looks.push(args.slice(0, 3)); return look(...args); };
  sender.sendCameraReset = (...args) => { resets.push(args); return reset(...args); };
  await click(f, 848, 26);
  // RSProx 1694 t3309-3328: the return establishing shot at the village is the
  // only camera command until the reset 20 ticks after activation -- no move
  // or look intervenes (the old schedule replaced it at +3 and +6).
  const held = () => {
    assert.deepEqual(cameras, [[2534, 3172, 200]], "the return shot holds");
    assert.deepEqual(looks, [[2534, 3168, 100]]);
  };
  held();
  h.ticks(f, 3);
  held();
  h.ticks(f, 3);
  held();
  h.ticks(f, 13);
  assert.equal(resets.length, 0, "still held before the recorded reset");
  held();
  h.ticks(f, 1);
  assert.equal(resets.length, 1, "camera released");
  held();
  h.ticks(f, 5);
  assert.equal(resets.length, 1, "no second reset");
  held();
  assert.equal(h.quest().getStage(f.player), 18);
  assert.deepEqual([VIOLET_TRIANGLE, RED_CIRCLE, YELLOW_PENTAGON].map((id) => amount(f, id)), [0, 0, 0]);
  assert.equal(f.player.getPacketSender().getVarbit(15288), 20, "live's stage for the creature found out");
  assert.equal(f.player.getPacketSender().getVarbit(15294), 2);
});

test("the discs shown are drawn once, always solvable, and stay the player's", (t) => {
  const worth = (id) => (Math.floor((id - RED_CIRCLE) / 4) + 1) * [1, 3, 4, 5][(id - RED_CIRCLE) % 4];
  const values = new Set(Array.from({ length: 28 }, (_, i) => worth(RED_CIRCLE + i)));
  for (let i = 0; i < 40; i++) {
    const f = actor(t, []);
    use(f, MACHINE, "Operate");
    const [a, b, c] = f.player.getAttribute(TARGETS);
    assert.ok(values.has(worth(a) + worth(b)), `${a} + ${b}`);
    assert.ok([...values].some((one) => values.has(worth(c) - one)), `${c}`);
    use(f, MACHINE, "Operate");
    assert.deepEqual(f.player.getAttribute(TARGETS), [a, b, c]);
  }
});

test("the exchanger offers discs of the same worth and takes the old one only when they are accepted", async (t) => {
  const f = actor(t, [INDIGO_SQUARE]);
  assert.equal(use(f, EXCHANGER, "Use"), true);
  assert.equal(f.player.getInterfaceId(), 849);
  await put(f, INDIGO_SQUARE, 849, 9);
  await click(f, 849, 40);
  assert.equal(amount(f, INDIGO_SQUARE), 1);
  await click(f, 849, 37);
  const worth = f.player.getInventory().getItems().filter((item) => item?.getId() >= RED_CIRCLE && item.getId() <= 9624)
    .reduce((sum, item) => sum + item.getAmount() * (Math.floor((item.getId() - RED_CIRCLE) / 4) + 1) * [1, 3, 4, 5][(item.getId() - RED_CIRCLE) % 4], 0);
  assert.equal(worth, 24);
  assert.ok(f.messages.some(({ text }) => text === "You collect some discs from the exchanger."));
  assert.equal(f.player.getInterfaceId(), 849, "it stays open for another");
});

test("a place clicked with no disc picked asks for one, on the machine and the exchanger (226/01694 ticks 3261-3297)", async (t) => {
  const NO_DISC = "You need to select a disc first.";
  const f = actor(t, [GREEN_SQUARE, INDIGO_SQUARE], { [TARGETS]: [GREEN_SQUARE, BLUE_CIRCLE, GREEN_SQUARE] });
  const sounds = [], sender = f.player.getPacketSender(), sendSound = sender.sendSound.bind(sender);
  sender.sendSound = (id, ...rest) => { sounds.push(id); return sendSound(id, ...rest); };
  const said = () => f.messages.filter(({ text }) => text === NO_DISC).length;

  use(f, MACHINE, "Operate");
  await click(f, 848, 19);
  assert.equal(said(), 1);
  assert.deepEqual(sounds, [2277], "pillory_wrong");
  assert.equal(varp(f, 3994), -1, "nothing is put in");
  await put(f, GREEN_SQUARE, 848, 19);
  assert.equal(varp(f, 3994), GREEN_SQUARE);
  assert.equal(said(), 1, "a picked disc goes in without the message");
  await click(f, 848, 20);
  assert.equal(said(), 2, "the next place needs a disc picked again");
  await click(f, 848, 27);

  use(f, EXCHANGER, "Use");
  await click(f, 849, 9);
  assert.equal(said(), 3);
  await put(f, INDIGO_SQUARE, 849, 9);
  assert.equal(said(), 3);
  assert.equal(amount(f, INDIGO_SQUARE), 1, "only put in, not taken");
});