// Run after `yarn build`: node --test tests/ratcatchers-scenes.test.cjs
//
// Ratcatchers' scenes: the smoked-out rats, the cat's ambush and the snake charm. Real plugins, packets, map and ticks;
// the notes, sounds and order are from the user's revision 243 recordings (local 1003249 ticks 4656-5120 and 5744-6580,
// 1003250 ticks 6060-6330 and 7309-7660). No client ran.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");

h.key = "ratcatchers";
let I;
before(async () => {
  await h.setup([[2930, 10213], [3040, 3203]]);
  I = h.core.ItemIdentifiers;
});
after(() => h.teardown());

const HOLE = 10350, CAT = 1561, CATSPEAK = 4677;
const varbit = (f, id) => f.calls.filter((c) => c.name === "sendVarbit" && c.args[0] === id).map((c) => c.args[1]).at(-1);
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const texts = (f) => f.messages.map((m) => m.text);
const amount = (f, id) => f.player.getInventory().getAmount(id);
function actor(t, options) {
  const f = h.actor(t, { done: ["gertrudes_cat", "ictlharins_little_helper"], ...options });
  // The tabs' and the camera's packets too, which the harness does not note.
  const sender = f.player.getPacketSender();
  for (const name of ["closeSubInterface", "sendTabInterface", "sendCameraReset"]) {
    const send = sender[name];
    sender[name] = function (...args) { f.calls.push({ tick: f.tick, name, args }); return send.apply(this, args); };
  }
  f.calls.length = 0; f.messages.length = 0;
  return f;
}
const INVENTORY_TAB = 79; // the inventory in our gameframe (161)
/** The packets that set a scene up and take it down, in order: cutscene status, minimap, the inventory tab, camera reset. */
const staging = (f) => f.calls.flatMap(({ name, args }) => {
  if (name === "sendVarbit" && [542, 6719, 4606, 18141].includes(args[0])) return [`${args[0]}=${args[1]}`];
  if (name === "closeSubInterface" && (args[0] & 0xffff) === INVENTORY_TAB) return ["inventory closed"];
  if (name === "sendTabInterface" && args[0] === INVENTORY_TAB) return ["inventory open"];
  if (name === "sendCameraReset") return ["camera reset"];
  return [];
});
/** What a scene leaves behind: nothing. */
function restored(f, at) {
  const packets = staging(f), last = (start) => packets.filter((packet) => packet.startsWith(start)).at(-1);
  assert.deepEqual(["542", "6719", "4606", "18141"].map(last), ["542=0", "6719=0", "4606=0", "18141=0"]);
  assert.ok(packets.includes("inventory closed"), "the tabs were closed");
  assert.equal(last("inventory"), "inventory open");
  assert.ok(packets.indexOf("camera reset") > packets.indexOf("inventory closed"));
  assert.deepEqual(tile(f), at);
  assert.ok(f.player.getPrivateArea() === null, "back in the shared world");
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free to walk");
  assert.equal(f.player.busy(), false, "free to act");
}
const use = (f, itemId, objectId, [x, y]) => h.dispatch(f, { type: "item_on_object", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), objectId, x, y });
const onItem = (f, used, on) => h.dispatch(f, { type: "inventory_use_on", slot: f.player.getInventory().getSlotForItemId(used), itemId: used,
  target: { kind: "inventory", slot: f.player.getInventory().getSlotForItemId(on), itemId: on } });

test("weeds in a pot, lit with a tinderbox, make the smouldering pot", async (t) => {
  const f = actor(t, { stage: 15, at: [2932, 10213, 0], items: [I.WEEDS, I.POT, I.TINDERBOX] });
  await onItem(f, I.WEEDS, I.POT);
  await onItem(f, I.TINDERBOX, I.POT_OF_WEEDS);
  assert.deepEqual(texts(f).filter((text) => /weeds/.test(text)), ["You place the garden weeds into the pot.", "You light the garden weeds in the pot."]);
  assert.deepEqual([I.WEEDS, I.POT, I.TINDERBOX, I.SMOULDERING_POT].map((id) => amount(f, id)), [0, 0, 1, 1]);
});

for (const [first, second] of [["WEEDS_2", "POT"], ["POT_2", "WEEDS"], ["TINDERBOX_2", "POT_OF_WEEDS"]]) {
  test(`Joe's pot recipe rejects a bank note for ${first}`, async (t) => {
    const items = [I[first], I[second]];
    const f = actor(t, { stage: 15, at: [2932, 10213, 0], items });
    await onItem(f, ...items);
    assert.deepEqual(f.player.getInventory().getItems().slice(0, 2).map(item => item.getId()), items);
    assert.equal(texts(f).filter(line => line === "Nothing interesting happens.").length, 1);
  });
}

test("filling a pot consumes the chosen weeds and pot", async (t) => {
  const f = actor(t, { stage: 15, at: [2932, 10213, 0], items: [I.POT, I.WEEDS, I.POT, I.WEEDS] });
  await h.dispatch(f, { type: "inventory_use_on", itemId: I.POT, slot: 2,
    target: { kind: "inventory", itemId: I.WEEDS, slot: 3 } });
  assert.deepEqual(f.player.getInventory().getItems().slice(0, 4).map(item => item.getId()), [I.POT, I.WEEDS, I.POT_OF_WEEDS, -1]);
});

for (const reverse of [false, true]) test(`lighting clears the chosen pot and fills an earlier gap (pot first: ${reverse})`, async (t) => {
  const f = actor(t, { stage: 15, at: [2932, 10213, 0], items: [I.VIAL, I.POT_OF_WEEDS, I.TINDERBOX, I.POT_OF_WEEDS] });
  const inv = f.player.getInventory();
  inv.deleteAtSlot(0);
  const pot = { itemId: I.POT_OF_WEEDS, slot: 3 };
  const tinderbox = { itemId: I.TINDERBOX, slot: 2 };
  await h.dispatch(f, { type: "inventory_use_on", ...(reverse ? pot : tinderbox),
    target: { kind: "inventory", ...(reverse ? tinderbox : pot) } });
  assert.deepEqual(inv.getItems().slice(0, 4).map(item => item.getId()), [I.SMOULDERING_POT, I.POT_OF_WEEDS, I.TINDERBOX, -1]);
});

async function smoke(f) {
  f.said.length = 0;
  await h.converse(f, async () => {
    await use(f, I.SMOULDERING_POT, HOLE, [2933, 10212]);
    for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  });
  // The scene runs between two lines, longer than a conversation's own pause.
  await h.converse(f, async () => { for (let i = 0; i < 40 && !h.shown(f); i++) h.tick(f); });
  return f.said.map((line) => line.text);
}

test("the smoke alone fails; a cat that saw it offers its help, and its ambush ends the task", async (t) => {
  const f = actor(t, { stage: 15, at: [2933, 10213, 0], items: [I.SMOULDERING_POT, CAT] });
  f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(CATSPEAK, 1));
  await h.dispatch(f, { type: "inventory_action", itemId: CAT, slot: 1, widgetId: 149 << 16, option: "Drop", optionIndex: 5 });
  assert.ok(Boolean(f.player.getAttribute("pets:current")), "the cat follows");

  const first = await smoke(f);
  assert.ok(first.some((text) => text.startsWith("The rats quickly scamper back")), JSON.stringify(first));
  assert.equal(h.stage(f), 15);
  assert.equal(varbit(f, 1410), 1);
  restored(f, [2933, 10212, 0]);

  const second = await smoke(f);
  assert.ok(second.some((text) => text.startsWith("Listen, why don't you leave")), JSON.stringify(second));
  assert.ok(second.includes("Mua-ha-ha!"));
  assert.equal(varbit(f, 1422), 1);
  assert.equal(h.stage(f), 16);
  assert.equal(varbit(f, 1404), 100);
  assert.ok(f.player.getAttribute("pets:current")?.isRegistered(), "the cat is still the player's follower");
  restored(f, [2933, 10212, 0]);
});

test("a logout in the smoke leaves the task as it was, and the player where they stood", async (t) => {
  const f = actor(t, { stage: 15, at: [2933, 10213, 0], items: [I.SMOULDERING_POT] });
  await h.converse(f, () => use(f, I.SMOULDERING_POT, HOLE, [2933, 10212]));
  h.ticks(f, 4);
  // As World takes a player out: their area first.
  f.player.getArea().leave(f.player, true);
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(h.stage(f), 15);
  assert.deepEqual(tile(f), [2933, 10212, 0], "saved in the shared world, not in the copy");
});

// ---- the snake charm ----

const FLUTE = 282;
const KEY = new Map([[63, 12], [62, 13], [60, 14], [56, 15], [48, 16], [32, 17], [1, 18]]);
const TUNE = [63, 56, 62, 60, 127, 32, 1, 48];
const press = (f, childId) => h.dispatch(f, { type: "widget_action", widgetId: (FLUTE << 16) | childId, groupId: FLUTE, childId, buttonNum: 1, slot: -1, itemId: -1 });
async function open(t, stage, at = [3040, 3203, 0]) {
  const f = actor(t, { stage, at, items: [I.SNAKE_CHARM, I.MUSIC_SCROLL] });
  await h.dispatch(f, { type: "inventory_action", slot: 0, itemId: I.SNAKE_CHARM, widgetId: 149 << 16, option: "Play", optionIndex: 1 });
  assert.equal(f.player.getInterfaceId(), FLUTE);
  return f;
}
async function play(f, notes) {
  for (const [index, note] of notes.entries()) {
    await press(f, KEY.get(note & 63));
    if (note & 64) await press(f, 11);
    if (index < 7) await press(f, 21);
  }
  await press(f, 20);
}

test("the right tune on the docks drowns the rats and moves the quest on; the player gets everything back", async (t) => {
  const f = await open(t, 20);
  const jingle = t.mock.method(f.player.getPacketSender(), "sendJingle");
  await play(f, TUNE);
  assert.deepEqual([1395, 1396, 1397, 1398, 1399, 1400, 1401].map((id) => varbit(f, id)), TUNE.slice(0, 7));
  h.ticks(f, 70);
  assert.deepEqual(jingle.mock.calls.map((call) => call.arguments), [[147, 35249]]);
  assert.equal(h.stage(f), 21);
  assert.equal(varbit(f, 1404), 125);
  assert.deepEqual(texts(f).filter((text) => /rat/i.test(text)), ["Rats appear as if from nowhere, drawn to your music.", "Each rat in turn throws itself into the water and drowns."]);
  restored(f, [3040, 3203, 0]);
  h.ticks(f, 30);
  assert.equal(texts(f).filter((text) => text.startsWith("Each rat")).length, 1, "once");
});

test("a wrong tune, or the right one before the scroll is paid for, charms nothing", async (t) => {
  const wrong = await open(t, 20);
  await play(wrong, [...TUNE.slice(0, 7), 63]);
  h.ticks(wrong, 20);
  assert.equal(h.stage(wrong), 20);
  assert.deepEqual(texts(wrong).filter((text) => /rats appear/i.test(text)), []);
  assert.notEqual(wrong.player.getInterfaceId(), FLUTE, "the flute is put away");
  const again = await open(t, 21);
  await play(again, TUNE);
  h.ticks(again, 20);
  assert.equal(h.stage(again), 21);
  assert.deepEqual(texts(again).filter((text) => /rats appear/i.test(text)), []);
});

test("the charm cannot be played for rats before the snake charmer's lesson", async (t) => {
  const f = actor(t, { stage: 19, at: [3040, 3203, 0], items: [I.SNAKE_CHARM] });
  await h.dispatch(f, { type: "inventory_action", slot: 0, itemId: I.SNAKE_CHARM, widgetId: 149 << 16, option: "Play", optionIndex: 1 });
  assert.notEqual(f.player.getInterfaceId(), FLUTE);
  assert.ok(texts(f).some((text) => /not dexterous enough/.test(text)));
});

/** Dies as the server has it: the death event, then the respawn's move. */
function die(f, at) {
  h.PM.emitCustomEvent("player:died", { player: f.player, itemsLost: false, area: f.player.getArea() });
  if (f.player.getArea() && f.player.getPrivateArea()) f.player.getArea().leave(f.player, false);
  f.player.moveTo(new h.core.Location(...at));
}

for (const ticks of [1, 8]) test(`a death ${ticks} ticks into the smoke hands everything back, and the hole can be smoked again`, async (t) => {
  const f = actor(t, { stage: 15, at: [2933, 10213, 0], items: [I.SMOULDERING_POT] });
  await h.converse(f, async () => { await use(f, I.SMOULDERING_POT, HOLE, [2933, 10212]); for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f); });
  for (let i = 0; i < 20 && !staging(f).includes("inventory closed"); i++) h.tick(f);
  h.ticks(f, ticks);
  die(f, [2933, 10213, 0]);
  h.ticks(f, 8);
  restored(f, [2933, 10213, 0]);
  f.calls.length = 0;
  await smoke(f);
  assert.ok(staging(f).includes("inventory closed"), "it plays again");
});

test("three rats come as the tune ends, for the player alone, and are gone with the pier", async (t) => {
  const near = () => [...h.core.World.getNpcs()].filter((npc) => npc?.getId?.() === 2854 && npc.isRegistered() && npc.getOwner?.() === f.player).length;
  const f = await open(t, 20);
  await play(f, TUNE);
  const seen = [];
  for (let i = 0; i < 11; i++) { h.tick(f); seen.push(near()); }
  assert.equal(Math.max(...seen), 3);
  assert.equal(seen.at(-1), 0);
  h.ticks(f, 60);
  restored(f, [3040, 3203, 0]);
});

test("a death before the pier leaves no rats and the charm can be played", async (t) => {
  const f = await open(t, 20);
  await play(f, TUNE);
  h.ticks(f, 6);
  die(f, [3040, 3203, 0]);
  h.ticks(f, 12);
  assert.ok(f.player.getPrivateArea() === null);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  await h.dispatch(f, { type: "inventory_action", slot: 0, itemId: I.SNAKE_CHARM, widgetId: 149 << 16, option: "Play", optionIndex: 1 });
  assert.equal(f.player.getInterfaceId(), FLUTE);
});
