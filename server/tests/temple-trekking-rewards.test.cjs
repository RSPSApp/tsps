// Run after `yarn build`: node --test tests/temple-trekking-rewards.test.cjs
//
// Temple Trekking's reward tokens and tomes in the real world with every plugin loaded, clicked with the bytes the client sends.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { boot, scenario } = require("./helpers/scenario.cjs");
const { ItemOnGroundManager } = require("../dist/game/entity/impl/grounditem/ItemOnGroundManager");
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

const noted = (core, id) => core.ItemDefinition.forId(id).getNoteId();
/** Every stack on the floor that is this player's own, under them. */
const floor = ({ player }) => ItemOnGroundManager.ownedBy(player.getUsername()).map(stack => {
  assert.ok(stack.getPosition().equals(player.getLocation()));
  return [stack.getItem().getId(), stack.getItem().getAmount()];
});
/** OPOBJ3 (103): Take. */
const take = (id, at) => Buffer.from([103, id & 255, id >> 8, (at.getX() + 128) & 255, at.getX() >> 8, at.getY() >> 8, (at.getY() + 128) & 255, 128]).toString("hex");

for (const [name, reward, first, second] of [["herbs", 3, [203, 10], [3049, 5]], ["ores", 4, [453, 48], [440, 24]]]) {
  test(`with a full pack the second stack of ${name} lands under the player, and an ironman takes it`, async t => {
    const state = await holding(t, [[TOKEN], ...Array(27).fill([KNIFE])]);
    const { core, player, inv, points, open, send } = state;
    player.setAttribute("ironman:mode", "normal");
    t.mock.method(Common, "randomOf", list => list[0]);
    await open(reward);
    await send(CLAIM, CLAIM);
    assert.equal(inv.getAmount(TOKEN), 0);
    assert.equal(inv.getAmount(KNIFE), 27);
    assert.equal(inv.getAmount(noted(core, first[0])), first[1]);
    assert.deepEqual(floor(state), [[noted(core, second[0]), second[1]]]);
    assert.deepEqual(points(), [325]);
    inv.deleteAtSlot(1);
    await send(take(noted(core, second[0]), player.getLocation()));
    for (let tick = 0; tick < 3; tick++) core.World.process();
    assert.equal(inv.getAmount(noted(core, second[0])), second[1]);
    assert.deepEqual(floor(state), []);
  });
}

test("a full pack does not choose the herb: the first Claim pays the one it rolled", async t => {
  const core = await boot();
  const [tarromin, harralander, toadflax] = [203, 205, 3049].map(id => noted(core, id));
  const state = await holding(t, [[TOKEN], [tarromin], ...Array(26).fill([KNIFE])]);
  const { inv, points, open, send } = state;
  const rolls = [205, 203];
  t.mock.method(Common, "randomOf", () => rolls.shift());
  await open(3);
  await send(CLAIM);
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 0);
  assert.equal(inv.getAmount(harralander), 10);
  assert.equal(inv.getAmount(tarromin), 1);
  assert.deepEqual(floor(state), [[toadflax, 5]]);
  assert.deepEqual(points(), [325]);
  assert.deepEqual(rolls, [203]);
});

test("a tome takes the token's slot in a full pack", async t => {
  const state = await holding(t, [[TOKEN], ...Array(27).fill([KNIFE])]);
  await state.open(7);
  await state.send(CLAIM);
  assert.match(state.core.ItemDefinition.forId(state.inv.getItems()[0].getId()).getName(), / tome$/);
  assert.deepEqual(floor(state), []);
});

test("what a stack has no room for lands under the player", async t => {
  const state = await holding(t, [[TOKEN], [SEEDS, 2147483647 - 19]]);
  const { inv, points, open, send } = state;
  await open();
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 0);
  assert.equal(inv.getAmount(SEEDS), 2147483647);
  assert.deepEqual(floor(state), [[SEEDS, 1]]);
  assert.deepEqual(points(), [325]);
});

test("a second stack that is full lands under the player, and the first goes in", async t => {
  const core = await boot();
  const state = await holding(t, [[TOKEN], [noted(core, 440), 2147483647]]);
  const { inv, points, open, send } = state;
  await open(4);
  await send(CLAIM);
  assert.equal(inv.getAmount(TOKEN), 0);
  assert.equal(inv.getAmount(noted(core, 453)), 48);
  assert.deepEqual(floor(state), [[noted(core, 440), 24]]);
  assert.deepEqual(points(), [325]);
});

// The pack empties a slot by blanking the Item that is in it; other code puts a new one there.
const WAYS_GONE = [
  ["replaced in its slot", (core, inv) => inv.setItem(0, new core.Item(-1, 0))],
  ["deleted in place", (core, inv) => inv.deleteAtSlot(0)],
];
for (const [how, remove] of WAYS_GONE) for (const others of [0, 1]) {
  test(`a token ${how} since Look-at pays nothing, with ${others} other held`, async t => {
    const { core, inv, points, open, send } = await holding(t, Array(1 + others).fill([TOKEN]));
    await open();
    remove(core, inv);
    await send(CLAIM);
    assert.equal(inv.getAmount(TOKEN), others);
    assert.equal(inv.getAmount(SEEDS), 0);
    assert.deepEqual(points(), [8000, 325]);
  });
}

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

for (const [how, remove] of WAYS_GONE) test(`a tome ${how} while its experience was checked does not read another one`, async t => {
  const { core, player, inv, read } = await holding(t, [[FISHING_TOME], [FISHING_TOME]]);
  const skills = player.getSkillManager();
  const before = skills.getExperience(core.Skill.FISHING);
  t.mock.method(skills, "canGainExperience", () => {
    remove(core, inv);
    return true;
  });
  await read();
  assert.equal(inv.getAmount(FISHING_TOME), 1);
  assert.equal(skills.getExperience(core.Skill.FISHING), before);
});
