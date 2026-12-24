// Run after `yarn build`: node --test tests/eyes-of-glouphrie-panel.test.cjs
//
// Oaknock's lock, control panel and exchanger, as five public rsprox.com recordings on normal worlds show them
// (docs/quests/eyes-of-glouphrie-panel.md). Real packets, every plugin, the real map and transcripts.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const NUMBERS = "quest.the_eyes_of_glouphrie.numbers", NUMBER_VARBITS = [2510, 2511, 2512, 2513];
const LOCK = 145, PANEL = 189, EXCHANGER = 111, SIDE = 185, SIDE_INVENTORY = 440, HAND = 9629, SELECTED = 856;
const REACH = 4581, LEVER = 2400, COIN = 10, COINS_OUT = 2114, UNLOCK = 2419;
const MACHINE_AT = [17282, 2390, 9826], EXCHANGER_AT = [17283, 2391, 9826], MACHINE_PANEL_VARBIT = 2502;
const BRIMSTAIL = 4913;
/** A disc by its value's two factors: colour (red 1 to violet 7) and shape (circle 0, triangle 1, square 2, pentagon 3). */
const disc = (colour, shape) => 9597 + (colour - 1) * 4 + shape;
const value = (id) => (Math.floor((id - 9597) / 4) + 1) * [1, 3, 4, 5][(id - 9597) % 4];
const pack = ([a, b, c, d]) => a | (b << 6) | (c << 12) | (d << 18);
/** dcbee996's numbers and the discs that player used: a red pentagon, then 6, 2 + 8 and 1 + 4 + 16. */
const RECORDED = [5, 6, 10, 21], RED_PENTAGON = disc(1, 3);
const ROWS = [[disc(6, 0)], [disc(2, 0), disc(2, 2)], [disc(1, 0), disc(4, 0), disc(4, 2)]];

before(async () => {
  h.key = "the_eyes_of_glouphrie";
  await h.setup([[2390, 9825], [2409, 9817]], { definitions: true });
});
after(h.teardown);

function actor(t, stage, items = [], { at = [2390, 9825, 0], numbers = RECORDED } = {}) {
  const f = h.actor(t, { stage: 0, at, done: ["grand_tree"], items });
  if (numbers) f.player.setAttribute(NUMBERS, pack(numbers));
  h.quest().setStage(f.player, stage);
  const sender = f.player.getPacketSender();
  f.sounds = [];
  f.side = null;
  const sound = sender.sendSound.bind(sender), inventory = sender.sendInventory.bind(sender);
  sender.sendSound = (id, ...rest) => { f.sounds.push(id); return sound(id, ...rest); };
  sender.sendInventory = (id, size, cells, ...rest) => {
    if (id === SIDE_INVENTORY) f.side = cells.map((cell) => cell && [cell.id, cell.amount]);
    return inventory(id, size, cells, ...rest);
  };
  h.ticks(f, 2);
  f.messages.length = 0;
  return f;
}
const amount = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const shown = (f) => NUMBER_VARBITS.map((id) => varbit(f, id));
const said = (f) => f.messages.map((m) => m.text);

async function open(f, [id, x, y]) {
  f.sounds.length = f.messages.length = f.animations.length = 0;
  await f.connection.dispatch([{ type: "object_option", id, x, y, clickType: 1 }]);
  h.ticks(f, 3);
  return f.player.getInterfaceId();
}
async function press(f, group, child, slot = -1, itemId = -1) {
  await f.connection.dispatch([{ type: "widget_action", widgetId: (group << 16) | child, groupId: group, childId: child, buttonNum: 1, opId: 1, slot, itemId }]);
  h.tick(f);
}
/** Picks a disc in the side panel, by the cell it is drawn in, and puts it in. */
async function insert(f, id, group, child) {
  await press(f, SIDE, 0, f.side.findIndex((cell) => cell?.[0] === id), id);
  await press(f, group, child);
}
const fill = async (f) => { for (const [row, ids] of ROWS.entries()) for (const id of ids) await insert(f, id, PANEL, 24 + row); };

test("the numbers are drawn as the machine is repaired, kept over a login and gone with the quest", (t) => {
  const f = actor(t, 6, [], { numbers: null });
  assert.deepEqual(shown(f), [0, 0, 0, 0]);
  h.quest().setStage(f.player, 7);
  const drawn = shown(f);
  assert.ok(drawn.every((number) => number >= 1 && number <= 63), String(drawn));
  for (const stage of [8, 9]) {
    h.quest().setStage(f.player, stage);
    assert.deepEqual(shown(f), drawn, `stage ${stage}`);
  }
  for (const id of NUMBER_VARBITS) f.player.getPacketSender().sendVarbit(id, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.deepEqual(shown(f), drawn, "after a login");
  h.quest().setStage(f.player, 12);
  assert.deepEqual(shown(f), [0, 0, 0, 0]);
});

test("a save from before the numbers draws them at login", (t) => {
  const f = actor(t, 9, [], { numbers: null });
  f.player.setAttribute(NUMBERS, 0);
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.ok(shown(f).every((number) => number >= 1 && number <= 63));
});

test("every draw can be answered: one disc for the first two numbers, two and three for the others", (t) => {
  const values = [...Array(28).keys()].map((i) => 9597 + i).filter((id) => id !== disc(3, 0)).map(value);
  const one = new Set(values), two = new Set(values.flatMap((a) => values.map((b) => a + b)));
  const three = new Set([...two].flatMap((a) => values.map((b) => a + b)));
  const f = actor(t, 6, [], { numbers: null });
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    h.quest().setStage(f.player, 6);
    h.quest().setStage(f.player, 7);
    const [a, b, c, d] = shown(f);
    assert.ok(one.has(a) && one.has(b) && two.has(c) && three.has(d) && Math.max(c, d) <= 63, String([a, b, c, d]));
    seen.add(String([a, b, c, d]));
  }
  assert.ok(seen.size > 100, "the numbers differ from player to player");
});

test("the lock: only the discs are shown, the right one opens it and stays inside", async (t) => {
  const { HAMMER } = h.core.ItemIdentifiers;
  const f = actor(t, 8, [HAMMER, RED_PENTAGON, HAMMER, disc(3, 1), disc(3, 1)]);
  f.player.getAppearance().getLook()[h.core.Appearance.SKIN_COLOUR] = 6;
  await useOnMachine(f, RED_PENTAGON, 1);
  assert.ok(f.animations.some((a) => a.id === REACH));
  assert.equal(varbit(f, HAND), 6, "the hand has the player's skin colour");
  assert.deepEqual(f.side.filter(Boolean), [[RED_PENTAGON, 1], [disc(3, 1), 2]]);
  await insert(f, RED_PENTAGON, LOCK, 8);
  assert.deepEqual(f.side.slice(0, 2), [null, [disc(3, 1), 2]], "its cell empties and the others stay put");
  assert.equal(amount(f, RED_PENTAGON), 1, "not paid yet");
  f.messages.length = 0;
  await press(f, LOCK, 12);
  assert.deepEqual([h.stage(f), varbit(f, MACHINE_PANEL_VARBIT)], [9, 2]);
  assert.equal(amount(f, RED_PENTAGON), 0);
  assert.equal(f.player.getInterfaceId(), -1);
  assert.deepEqual(said(f), ["The front panel of the machine is unlocked! Well done."]);
  assert.deepEqual(f.sounds, [COIN, UNLOCK]);
});

test("a disc of another value does not open the lock and is not taken", async (t) => {
  const f = actor(t, 8, [disc(1, 2)]);
  await useOnMachine(f, disc(1, 2));
  await insert(f, disc(1, 2), LOCK, 8);
  await press(f, LOCK, 12);
  assert.equal(h.stage(f), 8);
  assert.equal(amount(f, disc(1, 2)), 1);
});

/** A disc used on the locked machine opens the lock. */
async function useOnMachine(f, itemId, slot = 0) {
  f.sounds.length = f.animations.length = 0;
  await f.connection.dispatch([{ type: "item_on_object", itemId, slot, objectId: MACHINE_AT[0], x: 2390, y: 9826, widgetId: 149 << 16 }]);
  h.ticks(f, 3);
  assert.equal(f.player.getInterfaceId(), LOCK);
}

test("the control panel: the player's own numbers, six discs, and the machine starts", async (t) => {
  const f = actor(t, 9, [...ROWS.flat(), disc(6, 0)]);
  assert.equal(await open(f, MACHINE_AT), PANEL);
  assert.deepEqual(f.sounds, [LEVER]);
  assert.deepEqual(shown(f), RECORDED);
  await fill(f);
  assert.deepEqual([850, 851, 852, 853, 854, 855].map((id) => f.player.getPacketSender().getVarp(id)), ROWS.flat());
  assert.deepEqual([2540, 2541, 2542].map((id) => varbit(f, id)), RECORDED.slice(1));
  assert.equal(f.sounds.filter((id) => id === COIN).length, 6);
  await press(f, PANEL, 39);
  assert.equal(h.stage(f), 10);
  assert.deepEqual([...new Set(ROWS.flat())].map((id) => amount(f, id)), [1, 0, 0, 0, 0, 0], "one of each is paid");
  assert.equal(f.sounds.at(-1), UNLOCK);
});

test("another player's numbers refuse the same discs", async (t) => {
  const f = actor(t, 9, ROWS.flat(), { numbers: [15, 21, 10, 44] }); // 7b489d53's
  assert.equal(await open(f, MACHINE_AT), PANEL);
  await fill(f);
  await press(f, PANEL, 39);
  assert.equal(h.stage(f), 9);
  for (const id of ROWS.flat()) assert.equal(amount(f, id), 1);
});

test("the exchanger: its messages and sounds, and it closes as the discs come out", async (t) => {
  const PENTAGON = disc(7, 3);
  const f = actor(t, 8, [PENTAGON], { at: [2391, 9825, 0] });
  assert.equal(await open(f, EXCHANGER_AT), EXCHANGER);
  assert.ok(f.animations.some((a) => a.id === REACH));
  assert.deepEqual([f.sounds, said(f)], [[], []]);
  await insert(f, PENTAGON, EXCHANGER, 14);
  assert.equal(f.player.getPacketSender().getVarp(SELECTED), -1);
  assert.deepEqual(f.side.filter(Boolean), []);
  await press(f, EXCHANGER, 13);
  assert.deepEqual([f.sounds, said(f)], [[COIN, COIN], ["You hear the machine make some whirring noises."]]);
  await press(f, EXCHANGER, 15);
  assert.deepEqual([f.sounds.at(-1), said(f).at(-1)], [COINS_OUT, "The discs you put into the slot, clunk out into your hand."]);
  assert.deepEqual(f.side.filter(Boolean), [[PENTAGON, 1]]);
  assert.equal(f.player.getInterfaceId(), EXCHANGER);
  await insert(f, PENTAGON, EXCHANGER, 14);
  await press(f, EXCHANGER, 13);
  f.messages.length = 0;
  await press(f, EXCHANGER, 17);
  assert.equal(f.player.getInterfaceId(), -1);
  assert.deepEqual([f.sounds.at(-1), said(f)], [COINS_OUT, ["The discs shown in the window clunk out of the machine into your hands.", ""]]);
  const held = f.player.getInventory().getItems().filter((item) => item.getId() >= 9597 && item.getId() <= 9624);
  assert.equal(held.reduce((sum, item) => sum + value(item.getId()) * item.getAmount(), 0), 35);
  await press(f, EXCHANGER, 17);
  assert.equal(said(f).length, 2, "a second press after it closed gives nothing");
});

for (const [name, leave] of [
  ["closing it", (f) => f.connection.dispatch([{ type: "interface_close" }])],
  ["walking off", (f) => f.connection.dispatch([{ type: "move", worldX: 2391, worldY: 9822, modifierFlags: 0 }])],
  ["a teleport", (f) => f.player.moveTo(new h.core.Location(2409, 9816, 0))],
]) {
  test(`${name} with discs in the machine leaves them with the player`, async (t) => {
    const f = actor(t, 9, ROWS.flat());
    assert.equal(await open(f, MACHINE_AT), PANEL);
    await fill(f);
    await leave(f);
    h.ticks(f, 3);
    if (name !== "a teleport") await press(f, PANEL, 39);
    assert.equal(h.stage(f), 9);
    for (const id of ROWS.flat()) assert.equal(amount(f, id), 1);
  });
}

const PANEL_TALK = "I think Oaknock's machine is now unlocked, what do I do now?", DISCS_TALK = "I can't work out what to do with these discs!";
for (const [stage, pick, lines] of [[8, DISCS_TALK, 6], [9, PANEL_TALK, 5]]) {
  test(`Brimstail finds three more discs each time he is asked at stage ${stage}`, async (t) => {
    const f = actor(t, stage, [disc(7, 3)], { at: [2409, 9816, 0] });
    const npc = h.spawn(f, BRIMSTAIL, [2409, 9817, 0]);
    const count = () => f.player.getInventory().getItems().filter((item) => item.getId() >= 9597 && item.getId() <= 9624).reduce((n, item) => n + item.getAmount(), 0);
    for (const total of [4, 7, 10]) {
      const talk = (await h.converse(f, () => h.talk(f, npc), [pick])).filter((line) => !line.startsWith("MENU"));
      assert.deepEqual(talk.slice(-2), ["Brimstail: Oh, I've been rooting through my drawers and I've found a few more discs that you might find useful.",
        "PLAYER: Thanks, I'm sure they'll be very useful."]);
      assert.equal(talk.length, lines + 1, JSON.stringify(talk));
      assert.equal(count(), total);
      h.ticks(f, 2);
    }
  });
}
