// Run after `yarn build`: node --test tests/temple-trekking-rewards.test.cjs
//
// Temple Trekking's reward tokens and tomes in the real world with every plugin loaded, clicked with the bytes the client sends.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const Common = require("../plugins/minigames/templetrekking/Common.TempleTrekking");

const TOKEN = 10936;
const FISHING_TOME = 7779;
const SEEDS = 5321;
const SEED_REWARD = 5;
const KNIFE = 946;
const CLOSE = "37";
const ALL_SETTINGS = "5b00740020ffffffff01";
const EQUIPMENT_STATS = "5b01830001ffffffff01";
// Chat-channel's Setup, then Set prefix: a text prompt.
const PREFIX_PROMPT = ["1700070014ffffffff", "17005e000affffffff"];

const hex = (value, bytes) => (value >>> 0).toString(16).padStart(bytes * 2, "0");
/** IF_BUTTON1 (23) and IF_BUTTON2 (25) on `child` of `group`; 65535 is no slot or item. */
const button = (op, group, child, slot = 65535, item = 65535) =>
  (op === 2 ? "19" : "17") + hex(group, 2) + hex(child, 2) + hex(slot, 2) + hex(item, 2);
const icon = reward => button(1, 274, 6, reward);
const CLAIM = button(1, 274, 11);
/** INVENTORY_MOVE (242): the item in `from` dragged to `to`. */
const drag = (from, to) => "f2" + hex(from, 2) + hex(to, 2);

/** A watched player with `items` from slot 0 on, and the points of two tokens. */
async function holding(t, items, points = { [TOKEN]: [8000, 325] }) {
  const core = await boot();
  const { player } = await scenario(t, { seed: 3 });
  player.setPlayerBot(false);
  const inv = player.getInventory();
  for (let slot = 0; slot < 28; slot++) inv.setItem(slot, new core.Item(-1, 0));
  for (const [id, amount = 1] of items) inv.adds(id, amount);
  player.setAttribute(Common.TOKEN_POINTS_ATTRIBUTE, points);
  const client = new ClientConnection({
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  });
  client.player = player;
  const send = async (...frames) => {
    for (const frame of frames) await client.dispatch(decodeClientPackets(Buffer.from(frame, "hex")));
    client.processTurnPackets();
  };
  return {
    core, player, inv, send,
    points: () => player.getAttribute(Common.TOKEN_POINTS_ATTRIBUTE)[TOKEN],
    /** Look-at on the token in `slot`, then the reward's icon. */
    open: async (reward = SEED_REWARD, slot = 0) => {
      await send(button(2, 149, 0, slot, TOKEN));
      assert.equal(player.getInterfaceId(), 274);
      await send(icon(reward));
    },
    read: () => send(button(2, 149, 0, 0, FISHING_TOME)),
  };
}

// ------------------------------------------------------------------ as before

for (const [name, frame] of [
  ["IF_BUTTON1 without a slot", CLAIM],
  ["IF_BUTTON1 with slot 0", button(1, 274, 11, 0)],
  ["IF_BUTTON", "0d" + "0112000b"],
]) {
  test(`Claim by ${name}, sent twice, pays the oldest points once`, async t => {
    const { inv, points, open, send } = await holding(t, [[TOKEN]]);
    await open();
    await send(frame, frame);
    assert.equal(inv.getAmount(TOKEN), 0);
    assert.equal(inv.getAmount(SEEDS), 20);
    assert.deepEqual(points(), [325]);
  });
}

test("no reward chosen claims nothing", async t => {
  const { inv, points, send } = await holding(t, [[TOKEN]]);
  await send(button(2, 149, 0, 0, TOKEN), CLAIM);
  assert.equal(inv.getAmount(TOKEN), 1);
  assert.deepEqual(points(), [8000, 325]);
});

test("a token dragged to another slot while the window is open still pays", async t => {
  const { inv, points, open, send } = await holding(t, [[TOKEN], [KNIFE]]);
  await open();
  await send(drag(0, 9));
  assert.equal(inv.getItems()[9].getId(), TOKEN);
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 0);
  assert.equal(inv.getAmount(KNIFE), 1);
  assert.equal(inv.getAmount(SEEDS), 20);
  assert.deepEqual(points(), [325]);
});

for (const [name, before] of [
  ["All Settings open", [ALL_SETTINGS]], ["equipment stats open", [EQUIPMENT_STATS]],
  ["equipment stats opened and closed", [EQUIPMENT_STATS, CLOSE]], ["a text prompt open", PREFIX_PROMPT],
]) {
  test(`with ${name}, a token is claimed and a tome is read`, async t => {
    const claiming = await holding(t, [[TOKEN]]);
    await claiming.send(...before);
    await claiming.open();
    await claiming.send(CLAIM);
    assert.equal(claiming.inv.getAmount(SEEDS), 20);

    const reading = await holding(t, [[FISHING_TOME]]);
    await reading.send(...before);
    await reading.read();
    assert.equal(reading.inv.getAmount(FISHING_TOME), 0);
  });
}

for (const [name, points, seeds, left] of [
  ["no saved points", undefined, 10, []], ["an empty list", { [TOKEN]: [] }, 10, []],
  ["points saved as text", { [TOKEN]: ["8000", 325] }, 20, [325]],
]) {
  test(`${name} pays ${seeds} seeds`, async t => {
    const state = await holding(t, [[TOKEN]], points ?? null);
    await state.open();
    await state.send(CLAIM);
    assert.equal(state.inv.getAmount(TOKEN), 0);
    assert.equal(state.inv.getAmount(SEEDS), seeds);
    assert.deepEqual(state.points(), left);
  });
}

// ------------------------------------------------------------------ changed

for (const [name, reward] of [["herbs", 3], ["ores", 4]]) {
  test(`a full pack keeps the token until both ${name} fit`, async t => {
    const { inv, points, open, send } = await holding(t, [[TOKEN], ...Array(27).fill([KNIFE])]);
    await open(reward);
    await send(CLAIM);
    assert.equal(inv.getAmount(TOKEN), 1);
    assert.equal(inv.getAmount(KNIFE), 27);
    assert.deepEqual(points(), [8000, 325]);
    inv.deleteAtSlot(1);
    await send(CLAIM);
    assert.equal(inv.getAmount(TOKEN), 0);
    assert.equal(inv.getAmount(KNIFE), 26);
    assert.equal(inv.getFreeSlots(), 0);
    assert.deepEqual(points(), [325]);
  });
}

test("a stack without room for the whole amount keeps the token", async t => {
  const { inv, points, open, send } = await holding(t, [[TOKEN], [SEEDS, 2147483647 - 19]]);
  await open();
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 1);
  assert.equal(inv.getAmount(SEEDS), 2147483647 - 19);
  assert.deepEqual(points(), [8000, 325]);
  inv.deleteAtSlot(1, inv.getAmount(SEEDS));
  await send(CLAIM);
  assert.equal(inv.getAmount(SEEDS), 20);
  assert.deepEqual(points(), [325]);
});

test("a full second stack keeps the token and gives no first stack", async t => {
  const core = await boot();
  const noted = id => core.ItemDefinition.forId(id).getNoteId();
  const { inv, points, open, send } = await holding(t, [[TOKEN], [noted(440), 2147483647]]);
  await open(4);
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 1);
  assert.equal(inv.getAmount(noted(453)), 0);
  assert.deepEqual(points(), [8000, 325]);
});

test("a token gone since Look-at does not spend another one", async t => {
  const { core, inv, points, open, send } = await holding(t, [[TOKEN], [TOKEN]]);
  await open();
  inv.setItem(0, new core.Item(-1, 0));
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 1);
  assert.equal(inv.getAmount(SEEDS), 0);
  assert.deepEqual(points(), [8000, 325]);
});

test("saved points that are no number keep the token and the points", async t => {
  const saved = { [TOKEN]: ["bad", 325] };
  const { inv, points, open, send } = await holding(t, [[TOKEN]], saved);
  await open();
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 1);
  assert.equal(inv.getFreeSlots(), 27);
  assert.deepEqual(points(), ["bad", 325]);
});

test("a tome goes only when the experience it rolled can land", async t => {
  const { core, player, inv, read } = await holding(t, [[FISHING_TOME]]);
  const [least, most] = Common.data.rewards.tomes.xp[0];
  const skills = player.getSkillManager();
  const before = skills.getExperience(core.Skill.FISHING);
  t.mock.method(Common, "randomInt", () => most);
  // A plugin may refuse by the amount.
  const can = skills.canGainExperience;
  t.mock.method(skills, "canGainExperience", function (skill, amount, ...rest) {
    return amount <= least && can.call(this, skill, amount, ...rest);
  });
  await read();
  assert.equal(inv.getAmount(FISHING_TOME), 1);
  assert.equal(skills.getExperience(core.Skill.FISHING), before);
});

test("a tome gone while its experience was checked does not read another one", async t => {
  const { core, player, inv, read } = await holding(t, [[FISHING_TOME], [FISHING_TOME]]);
  const skills = player.getSkillManager();
  const before = skills.getExperience(core.Skill.FISHING);
  t.mock.method(skills, "canGainExperience", () => {
    inv.setItem(0, new core.Item(-1, 0));
    return true;
  });
  await read();
  assert.equal(inv.getAmount(FISHING_TOME), 1);
  assert.equal(skills.getExperience(core.Skill.FISHING), before);
});
