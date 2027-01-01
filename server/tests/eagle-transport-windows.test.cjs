// From server/: node --test tests/eagle-transport-windows.test.cjs (after yarn build).
//
// Every plugin loaded and the client's own bytes: ordinary windows, prompts, boxes and items do not stop an eagle flight,
// and the quest refusal can be continued beside one.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");

const ROPE = 954, LASSO = 5210, BUSY = 12393, JUNGLE_EAGLE = 1488;
const FROM = [2025, 4955, 3], BESIDE = [2025, 4960, 3];
const LANDING = { "Quick-travel": [2520, 9322, 0], "rope use": [2521, 9321, 0] };
const out = (f) => f.player.getPacketSender();
const at = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const bytes = (f, hex) => f.connection.dispatch(decodeClientPackets(Buffer.from(hex, "hex")));

before(() => {
  h.key = "eagles_peak";
  return h.setup([[2025, 4957], [2520, 9322], [3426, 9568], [2731, 10206]], { definitions: true });
});
after(h.teardown);

function rider(t, { stage = h.quest().completionValue, from = FROM, carried = [] } = {}) {
  const f = h.actor(t, { stage, items: [ROPE, ...carried], at: from });
  for (let i = 0; i < 3; i++) h.worldTick(f);
  out(f).sendInterfaceRemoval();
  h.worldTick(f);
  f.eagle = h.spawn(f, JUNGLE_EAGLE, [2023, 4961, 3]);
  return f;
}

/** OPNPC1, or the rope in slot 0 used on the eagle (OPNPCU). */
function board(f, way) {
  const index = f.eagle.getIndex(), target = [index >> 8, ((index & 255) + 128) & 255];
  const packet = way === "rope use" ? [36, 0, 128, 0, 0, 0, 0, 0x95, 0xba, 0x03, ...target] : [76, 0, ...target];
  return f.connection.dispatch(decodeClientPackets(Buffer.from(packet)));
}

const SETTINGS = "1700740020ffffffff", XP_SETUP = () => "19" + h.core.CacheDefinitions.getComponentId("orbs:xp_drops").toString(16).padStart(8, "0") + "ffffffff";
function prompt(f) {
  f.player.setEnteredAmountAction({ execute() {} });
  out(f).sendEnterAmountPrompt("Amount");
}
/** [what opens, the window it leaves up, the chatbox it leaves up, the busy flag it leaves]. */
const OPENS = {
  "All Settings": [(f) => bytes(f, SETTINGS), 134, -1, 0],
  "All Settings, closed again": [(f) => bytes(f, SETTINGS + "37"), -1, -1, 0],
  "the XP drops setup": [(f) => bytes(f, XP_SETUP()), 137, -1, 1],
  "the XP drops setup, closed again": [(f) => bytes(f, XP_SETUP() + "37"), -1, -1, 0],
  "an amount prompt": [prompt, -1, -1, 0],
  "a level-up box": [(f) => f.player.getSkillManager().addExperience(h.core.Skill.COOKING, 400), -1, 233, 0],
  "a bank": [(f) => f.player.getBank(0).open(), 12, -1, 1],
  "the rope dragged to another slot": [(f) => bytes(f, "f200000007"), -1, -1, 0],
};

for (const way of Object.keys(LANDING)) for (const [name, [open, window, chat, busy]] of Object.entries(OPENS)) {
  test(`${way} lands through ${name}`, async (t) => {
    for (const tick of [0, 1, 2, 3]) {
      const f = rider(t);
      await board(f, way);
      for (let i = 0; i < 10 && !f.animations.some((a) => a.id === LASSO); i++) h.worldTick(f);
      assert.ok(f.player.__eagleTravelling, "the lasso is thrown");
      for (let i = 0; i < tick; i++) h.worldTick(f);
      await open(f);
      for (let i = 0; i < 12; i++) h.worldTick(f);
      assert.deepEqual(at(f), LANDING[way], `opened ${tick} ticks after the lasso`);
      assert.equal(f.player.getInterfaceId(), window);
      assert.equal(out(f).getChatboxGroupId(), chat);
      assert.equal(out(f).getVarbit(BUSY), busy);
      assert.equal(out(f).hasInputPrompt(), name === "an amount prompt");
      assert.equal(out(f).getSubInterfaceAt((161 << 16) | 1)?.groupId, undefined);
      assert.ok(!f.player.__eagleTravelling && !f.player.getMovementQueue().isMovementBlocked());
      assert.equal(f.player.getInventory().getAmount(ROPE), 1);
    }
  });
}

/** Each holds the rider for a few ticks of its own: Swing (IF_BUTTONX on the item's option) and Read. */
const HOLDS = { "a bullroarer swung": [716, "Swing"], "a dossier read": [9589, "Read"] };
for (const way of Object.keys(LANDING)) for (const [name, [id, option]] of Object.entries(HOLDS)) {
  test(`${way} lands through ${name}`, async (t) => {
    const op = [2, 3, 4, 6, 7][h.core.CacheDefinitions.getItem(id).inventoryActions.indexOf(option)];
    for (const tick of [0, 1, 2, 3]) {
      const f = rider(t, { carried: [id] }), queue = f.player.getMovementQueue();
      await board(f, way);
      for (let i = 0; i < 10 && !f.animations.some((a) => a.id === LASSO); i++) h.worldTick(f);
      for (let i = 0; i < tick; i++) h.worldTick(f);
      const hold = queue.getBlockMovementGeneration();
      await bytes(f, `5b009500000001${id.toString(16).padStart(4, "0")}${op.toString(16).padStart(2, "0")}`);
      h.worldTick(f);
      if (tick < 3) assert.ok(queue.getBlockMovementGeneration() > hold, "the item takes a hold of its own");
      for (let i = 0; i < 14; i++) h.worldTick(f);
      assert.deepEqual(at(f), LANDING[way], `used ${tick} ticks after the lasso`);
      assert.equal(out(f).getVarbit(BUSY), 0);
      assert.ok(!f.player.__eagleTravelling && !queue.isMovementBlocked());
    }
  });
}

for (const way of Object.keys(LANDING)) {
  test(`${way}: dropping the rope before the landing ends the flight with a line`, async (t) => {
    for (const tick of [0, 1, 2]) {
      const f = rider(t);
      await board(f, way);
      for (let i = 0; i < 10 && !f.animations.some((a) => a.id === LASSO); i++) h.worldTick(f);
      for (let i = 0; i < tick; i++) h.worldTick(f);
      const from = at(f), said = t.mock.method(f.player, "sendMessage");
      await bytes(f, "5b00950000000003ba07");
      for (let i = 0; i < 12; i++) h.worldTick(f);
      assert.equal(f.player.getInventory().getAmount(ROPE), 0);
      assert.deepEqual(at(f), from, `dropped ${tick} ticks after the lasso`);
      assert.deepEqual(said.mock.calls.map((call) => call.arguments[0]), ["You no longer have the rope, so the eagle leaves without you."]);
      assert.equal(out(f).getVarbit(BUSY), 0);
      assert.ok(!f.player.__eagleTravelling && !f.player.getMovementQueue().isMovementBlocked());
    }
  });
}

test("a level-up box, a prompt or a held busy flag on the walk to the eagle does not stop the boarding", async (t) => {
  for (const way of Object.keys(LANDING)) {
    for (const open of [OPENS["a level-up box"][0], prompt, (f) => out(f).sendVarbit(BUSY, 1)]) {
      const f = rider(t);
      await board(f, way);
      h.worldTick(f);
      await open(f);
      for (let i = 0; i < 14; i++) h.worldTick(f);
      assert.deepEqual(at(f), LANDING[way]);
    }
  }
});

for (const [button, hex] of [["Space", "3eff7f00e50004"], ["the Continue button", "1700e50004ffffffff"]]) {
  test(`${button} answers the quest refusal beside a window opened over it`, async (t) => {
    for (const [name, open, window] of [
      ["All Settings", SETTINGS, 134], ["equipment stats", "1701830001ffffffff", 84],
      ["items kept on death", "1701830005ffffffff", 4], ["the XP drops setup", XP_SETUP(), 137],
    ]) {
      const f = rider(t, { stage: 20, from: BESIDE });
      await board(f, "Quick-travel");
      for (let i = 0; i < 4; i++) h.worldTick(f);
      assert.equal(out(f).getChatboxGroupId(), 229);
      await bytes(f, open);
      h.worldTick(f);
      assert.equal(f.player.getInterfaceId(), window, name);
      assert.equal(out(f).getChatboxGroupId(), 229);
      await bytes(f, hex);
      h.worldTick(f);
      assert.equal(out(f).getChatboxGroupId(), -1, name);
      assert.ok(!f.player.getDialogueManager().isActive());
      assert.equal(f.player.getInterfaceId(), window, name);
    }
  });
}

// Boarding a boat by its gangplank fades in and leaves that fade mounted; 406 is the God Wars overlay Nex's chamber leaves.
for (const way of Object.keys(LANDING)) for (const [what, leave] of [
  ["a boarding's finished fade", (f) => require("../plugins/skills/sailing/SailingContent.Sailing").fade(f.player, false)],
  ["another feature's old overlay", (f) => out(f).sendSubInterface((161 << 16) | 1, 406, 1)],
]) {
  test(`${way}: the screen fades out and in over ${what}`, async (t) => {
    const f = rider(t), fades = [];
    leave(f);
    const mount = out(f).mountSubInterface.bind(out(f));
    t.mock.method(out(f), "mountSubInterface", (uid, group, type, options) => {
      if (uid === ((161 << 16) | 1)) fades.push([group, options.postScripts[0].args[1] === 255 ? "out" : "in"]);
      return mount(uid, group, type, options);
    });
    await board(f, way);
    for (let i = 0; i < 20; i++) h.worldTick(f);
    assert.deepEqual(fades, [[174, "out"], [174, "in"]]);
    assert.deepEqual(at(f), LANDING[way]);
    assert.equal(out(f).getSubInterfaceAt((161 << 16) | 1), undefined);
  });
}

// The far eagles fly back to the Peak. Nobody recorded Jungle to the Peak: it follows the other two.
for (const [route, id, eagle, from, late] of [
  ["Polar", 1489, [2026, 4962, 3], FROM, 0], ["Polar to the Peak", 1493, [2730, 10203, 0], [2731, 10206, 0], 0],
  ["Desert", 1487, [2019, 4957, 3], FROM, 0], ["Desert to the Peak", 1491, [3428, 9565, 0], [3426, 9568, 0], 0],
  ["Jungle", 1488, [2023, 4961, 3], FROM, 1], ["Jungle to the Peak", 1492, [2523, 9317, 0], [2521, 9320, 0], 0],
]) for (const way of Object.keys(LANDING)) {
  const after = way === "rope use" ? 1 : late;
  test(`${way}, ${route}: busy comes ${after ? "a tick after" : "with"} the lasso`, async (t) => {
    const f = rider(t, { from });
    f.eagle = h.spawn(f, id, eagle);
    const thrown = () => f.animations.some((a) => a.id === LASSO);
    await board(f, way);
    for (let i = 0; i < 15 && !thrown(); i++) {
      assert.equal(out(f).getVarbit(BUSY), 0);
      h.worldTick(f);
    }
    assert.ok(thrown());
    assert.equal(out(f).getVarbit(BUSY), after ? 0 : 1);
    h.worldTick(f);
    assert.equal(out(f).getVarbit(BUSY), 1);
    for (let i = 0; i < 12; i++) h.worldTick(f);
    assert.equal(out(f).getVarbit(BUSY), 0);
    assert.notDeepEqual(at(f), from);
    assert.ok(!f.player.__eagleTravelling);
  });
}
