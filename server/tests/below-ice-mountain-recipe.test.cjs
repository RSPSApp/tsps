// Marley's steak sandwich and the breadcrumbs of its make menu: what each click spends, and the pace of a batch.
// Every click is the client's own frame.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { decodeClientPackets } = require("../dist/net/protocol/ClientProtocol");
const { ClientPacketId: Op } = require("../dist/net/protocol/NativeClientPackets");

h.key = "below_ice_mountain";
h.tick = h.worldTick;
before(async () => h.setup([[3086, 3471]]));
after(() => h.teardown());

const INVENTORY_USE_ON = 241, INVENTORY_MOVE = 242; // ClientPackets.ts
const INVENTORY = 149 << 16, MAKE_MENU = 270 << 16, CRUMBS = 15, SANDWICH = 16;
const AT = [3085, 3471, 0];
const UNDEAD_MEAT = 4293, BREAD_NOTE = 2310;

/** A frame of [width, value] fields, named as the decoder's Reader names them. */
function frame(opcode, ...fields) {
  const bytes = [opcode];
  for (const [kind, v] of fields) {
    const [b3, b2, b1, b0] = [v >>> 24, v >>> 16, v >>> 8, v].map((n) => n & 255);
    bytes.push(...{ byte: [b0], neg: [-v & 255], short: [b1, b0], shortAdd: [(b0 + 128) & 255, b1],
      shortAddLE: [b1, (b0 + 128) & 255], int: [b3, b2, b1, b0] }[kind]);
  }
  return Buffer.from(bytes);
}
const queue = (f, bytes) => f.connection.dispatch(decodeClientPackets(bytes));
const send = async (f, bytes) => { await queue(f, bytes); h.tick(f); };
const idAt = (f, slot) => f.player.getInventory().get(slot).getId();

/** As the client's encodeInventoryUseOn has it: length, source, kind 4 (inventory), no id, no tile, plane 0, target. */
const useFrame = (f, from, to) => frame(INVENTORY_USE_ON, ["byte", 13], ["short", from], ["short", idAt(f, from)],
  ["byte", 4], ["short", 0], ["byte", 0], ["byte", 0], ["short", to], ["short", idAt(f, to)]);
const replyFrame = (child, amount) => frame(Op.RESUME_PAUSEBUTTON, ["shortAddLE", amount], ["int", MAKE_MENU | child]);
const walkFrame = (x, y) => frame(Op.MOVE_GAMECLICK, ["shortAddLE", y], ["neg", 0], ["shortAddLE", x], ["shortAdd", 0]);
const itemFrame = (f, opcode, slot) => frame(opcode, ["int", INVENTORY], ["short", slot], ["short", idAt(f, slot)]);
const moveFrame = (from, to) => frame(INVENTORY_MOVE, ["short", from], ["short", to]);
const CLOSE = Buffer.from("37", "hex");

/** Slots 0, 3 and 5 hold bread, 1, 4 and 6 meat, 2 the knife, and logs fill the pack. */
function actor(t, { stage = 1, learned = 10, last } = {}) {
  const I = h.core.ItemIdentifiers;
  const items = [I.BREAD, I.COOKED_MEAT, I.KNIFE, I.BREAD, I.COOKED_MEAT, I.BREAD, I.COOKED_MEAT];
  while (items.length < 28) items.push(I.LOGS);
  if (last) items[27] = last;
  const f = h.actor(t, { stage, at: AT, items, attributes: { "quest.below_ice_mountain.marley": learned } });
  h.quest("recipe_for_disaster").setStage(f.player, 4);
  h.tick(f); // the login's placement ends with its first tick
  return f;
}

function counts(f, made, crumbs = 0, message) {
  const I = h.core.ItemIdentifiers, inventory = f.player.getInventory();
  assert.deepEqual([I.BREAD, I.COOKED_MEAT, I.STEAK_SANDWICH, I.BREADCRUMBS].map((id) => inventory.getAmount(id)),
    [3 - made - crumbs, 3 - made, made, crumbs], message);
}

async function open(f) {
  await send(f, useFrame(f, 2, 5));
  assert.equal(f.player.getCreationMenu()?.getItems().length, 2);
}

async function begin(f, amount = 3) {
  await open(f);
  await send(f, replyFrame(SANDWICH, amount));
  counts(f, 1);
}

for (const [from, to, stage] of [[5, 6, 1], [6, 5, 5]]) {
  test(`slot ${from} on slot ${to} spends the clicked bread and meat, with spares and a full pack`, async (t) => {
    const f = actor(t, { stage }), piles = h.core.World.getItems().length;
    await send(f, useFrame(f, from, to));
    counts(f, 1);
    const I = h.core.ItemIdentifiers;
    assert.deepEqual([0, 1, 3, 4, 5, 6].map((slot) => idAt(f, slot)), [I.BREAD, I.COOKED_MEAT, I.BREAD, I.COOKED_MEAT, I.STEAK_SANDWICH, -1]);
    assert.equal(h.core.World.getItems().length, piles);
  });
}

test("bread on meat needs the recipe and a knife", async (t) => {
  const f = actor(t, { learned: 5 });
  await send(f, useFrame(f, 5, 6));
  counts(f, 0);
  f.player.setAttribute("quest.below_ice_mountain.marley", 10);
  f.player.getInventory().deleteAtSlot(2, 1);
  await send(f, useFrame(f, 5, 6));
  counts(f, 0);
});

for (const [name, last, slot] of [["undead meat", UNDEAD_MEAT, 5], ["a bread note", BREAD_NOTE, 6]]) {
  test(`${name} does not spend the real one`, async (t) => {
    const f = actor(t, { last });
    await send(f, useFrame(f, 27, slot));
    counts(f, 0);
    assert.equal(idAt(f, 27), last);
  });
}

test("the same click twice in a tick makes one sandwich", async (t) => {
  const f = actor(t), click = useFrame(f, 5, 6);
  await queue(f, click);
  await send(f, click);
  counts(f, 1);
});

for (const child of [CRUMBS, SANDWICH]) test(`menu button ${child} spends the selected loaf first`, async (t) => {
  const f = actor(t), I = h.core.ItemIdentifiers;
  await open(f);
  await send(f, replyFrame(child, 1));
  counts(f, Number(child === SANDWICH), Number(child === CRUMBS));
  assert.equal(idAt(f, 0), I.BREAD);
  assert.equal(idAt(f, 3), I.BREAD);
});

// rsprox.com bf9d00f9 5663-5679 and bc569379 2351-2367: a loaf every four ticks, each with its line and animation 1248.
test("breadcrumbs are sliced a loaf every four ticks, as recorded", async (t) => {
  const f = actor(t), I = h.core.ItemIdentifiers, animations = [];
  const perform = f.player.performAnimation;
  f.player.performAnimation = function (animation) { animations.push(animation.getId()); return perform.call(this, animation); };
  await open(f);
  await send(f, replyFrame(CRUMBS, 3));
  for (let tick = 0; tick <= 13; tick++) {
    if (tick) h.tick(f);
    const made = Math.min(3, 1 + Math.floor(tick / 4));
    counts(f, 0, made, `+${tick}`);
    assert.equal(f.messages.filter(({ text }) => text === "You slice the bread into breadcrumbs.").length, made);
    assert.equal(animations.filter((id) => id === 1248).length, made);
  }
  assert.deepEqual([0, 3, 5].map((slot) => idAt(f, slot)), [I.BREADCRUMBS, I.BREADCRUMBS, I.BREADCRUMBS]);
});

test("breadcrumbs stop at the amount that was asked for", async (t) => {
  const f = actor(t);
  await open(f);
  await send(f, replyFrame(CRUMBS, 2));
  h.ticks(f, 12);
  counts(f, 0, 2);
});

test("a batch makes one sandwich every four ticks until the bread is gone", async (t) => {
  const f = actor(t);
  await begin(f);
  for (let tick = 1; tick <= 12; tick++) {
    h.tick(f);
    counts(f, Math.min(3, 1 + Math.floor(tick / 4)), 0, `+${tick}`);
  }
});

test("a loaf used on the knife spends that loaf and shows the slicing", async (t) => {
  const f = actor(t), I = h.core.ItemIdentifiers; // rsprox.com c6cf251c 26382
  await send(f, useFrame(f, 5, 2));
  counts(f, 0, 1);
  assert.deepEqual([0, 3, 5].map((slot) => idAt(f, slot)), [I.BREAD, I.BREAD, I.BREADCRUMBS]);
  assert.equal(f.messages.filter(({ text }) => text === "You slice the bread into breadcrumbs.").length, 1);
});

test("a loaf moved in the pack still makes the sandwich", async (t) => {
  const f = actor(t);
  await open(f);
  await send(f, moveFrame(5, 27));
  assert.equal(idAt(f, 27), h.core.ItemIdentifiers.BREAD);
  await send(f, replyFrame(SANDWICH, 1));
  counts(f, 1);
});

test("a dropped loaf takes the menu with it", async (t) => {
  const f = actor(t), inventory = f.player.getInventory(), I = h.core.ItemIdentifiers;
  t.after(() => h.core.World.getItems().splice(0));
  await open(f);
  await queue(f, itemFrame(f, Op.IF_BUTTON7, 5));
  await send(f, replyFrame(SANDWICH, 3));
  h.ticks(f, 7);
  assert.deepEqual([I.BREAD, I.COOKED_MEAT, I.STEAK_SANDWICH].map((id) => inventory.getAmount(id)), [2, 3, 0]);
});

test("two replies in a tick start one batch", async (t) => {
  const f = actor(t);
  await open(f);
  await queue(f, replyFrame(SANDWICH, 2));
  await send(f, replyFrame(SANDWICH, 2));
  h.ticks(f, 9);
  counts(f, 2);
});

test("a queued reply to a replaced menu makes no sandwich", async (t) => {
  const f = actor(t);
  await open(f);
  await queue(f, replyFrame(SANDWICH, 3));
  f.player.getPacketSender().sendCreationMenu(new h.core.CreationMenu("Other", [1, 2], { execute() {} }));
  h.ticks(f, 9);
  counts(f, 0);
});

// Ordinary windows never stopped this recipe: [frame that opens it].
const WINDOWS = {
  "All Settings": Buffer.from("1700740020ffffffff", "hex"),
  "equipment stats": Buffer.from("5b01830001ffffffff01", "hex"),
  "the XP drops setup": Buffer.from("1900a00006ffffffff", "hex"),
};
for (const [name, bytes] of Object.entries(WINDOWS)) {
  const opened = (f) => assert.ok(f.player.getInterfaceId() > 0, `${name} is open`);

  test(`${name} open beforehand stops neither a sandwich nor a batch`, async (t) => {
    const f = actor(t);
    await send(f, bytes);
    opened(f);
    await send(f, useFrame(f, 2, 6));
    counts(f, 1);
    await send(f, bytes);
    opened(f);
    await send(f, useFrame(f, 2, 3));
    await send(f, replyFrame(SANDWICH, 2));
    h.ticks(f, 4);
    counts(f, 3);
  });

  for (const closes of [false, true]) test(`${name} opened ${closes ? "and closed " : ""}during a batch leaves it going`, async (t) => {
    const f = actor(t);
    await begin(f);
    await send(f, bytes);
    opened(f);
    if (closes) await send(f, CLOSE);
    h.ticks(f, 9);
    counts(f, 3);
  });
}

// None of these ends a batch on main, and no source read shows that one does on live.
const GOES_ON = {
  "a walk under way when it began": { before: (f) => send(f, walkFrame(AT[0], AT[1] - 12)), moves: true },
  "a walk": { during: (f) => queue(f, walkFrame(AT[0], AT[1] - 4)), moves: true },
  "one step": { during: (f) => queue(f, walkFrame(AT[0], AT[1] + 1)), moves: true },
  "a teleport tablet": { during: (f) => queue(f, itemFrame(f, Op.IF_BUTTON2, 27)), last: "VARROCK_TELEPORT", moves: true },
  "a loaf dragged away": { during: (f) => queue(f, moveFrame(0, 27)) },
};
for (const [name, { before: first, during, last, moves }] of Object.entries(GOES_ON)) test(`${name} leaves a batch going`, async (t) => {
  const f = actor(t, last ? { last: h.core.ItemIdentifiers[last] } : {});
  await first?.(f);
  await begin(f);
  const from = f.player.getLocation().clone();
  await during?.(f);
  h.ticks(f, 9);
  if (moves) assert.ok(!from.equals(f.player.getLocation()), "the player moved");
  counts(f, 3);
});

/** The knife in slot 2 and twelve of each ingredient, or 24 loaves. */
function stocked(t, bread = 12) {
  const f = actor(t), I = h.core.ItemIdentifiers, inventory = f.player.getInventory();
  inventory.resetItems();
  for (const id of [I.BREAD, I.BREAD, I.KNIFE, ...Array(bread - 2).fill(I.BREAD), ...Array(24 - bread).fill(I.COOKED_MEAT)]) inventory.add(new h.core.Item(id, 1), false);
  assert.equal(idAt(f, 2), I.KNIFE);
  return f;
}
const lastSlot = (f, id) => Array.from({ length: 28 }, (_, slot) => slot).findLast((slot) => idAt(f, slot) === id);
const useKnife = (f) => useFrame(f, 2, lastSlot(f, h.core.ItemIdentifiers.BREAD));

/** The knife-on-bread menu, answered. */
async function order(f, child, amount) {
  await send(f, useKnife(f));
  await send(f, replyFrame(child, amount));
}

const made = (f) => [h.core.ItemIdentifiers.BREADCRUMBS, h.core.ItemIdentifiers.STEAK_SANDWICH].map((id) => f.player.getInventory().getAmount(id));

/** `first`: [breadcrumbs, sandwiches] now; `each`: how many of each every four ticks from here. */
function paced(f, first, each, ticks = 9) {
  assert.deepEqual(made(f), first, "+0");
  for (let tick = 1; tick <= ticks; tick++) {
    h.tick(f);
    assert.deepEqual(made(f), first.map((n, i) => n + each[i] * Math.floor(tick / 4)), `+${tick}`);
  }
}

for (const [name, child, one] of [["breadcrumbs", CRUMBS, [1, 0]], ["sandwiches", SANDWICH, [0, 1]]]) {
  for (const answers of [2, 4]) test(`${answers} orders of ${name} leave one batch at its pace`, async (t) => {
    const f = stocked(t);
    for (let i = 0; i < answers; i++) await order(f, child, 12);
    // Each order takes two ticks and makes its first at once.
    paced(f, one.map((n) => n * answers), one);
  });

  test(`two orders of ${name} in one tick leave one batch`, async (t) => {
    const f = stocked(t), open = useKnife(f), reply = replyFrame(child, 12);
    for (const bytes of [open, reply, open]) await queue(f, bytes);
    await send(f, reply);
    paced(f, one, one);
  });
}

test("the newer order takes over from a batch of the other kind", async (t) => {
  for (const [first, second, start, each] of [[CRUMBS, SANDWICH, [1, 1], [0, 1]], [SANDWICH, CRUMBS, [1, 1], [1, 0]]]) {
    const f = stocked(t);
    await order(f, first, 12);
    await order(f, second, 12);
    paced(f, start, each);
  }
});

test("a sandwich made by hand, bread or the knife on the meat, ends the batch that was running", async (t) => {
  const I = h.core.ItemIdentifiers;
  for (const id of [I.BREAD, I.KNIFE]) {
    const f = stocked(t);
    await order(f, CRUMBS, 12);
    await send(f, useFrame(f, lastSlot(f, id), lastSlot(f, I.COOKED_MEAT)));
    paced(f, [1, 1], [0, 0]);
  }
});

test("a smaller second order is the one that counts", async (t) => {
  const f = stocked(t);
  await order(f, CRUMBS, 12);
  await order(f, CRUMBS, 2);
  h.ticks(f, 12);
  assert.deepEqual(made(f), [3, 0]);
});

test("a death ends a batch for good, with the knife and bread kept", async (t) => {
  const f = stocked(t, 24), I = h.core.ItemIdentifiers, inventory = f.player.getInventory();
  t.after(() => h.core.World.getItems().splice(0));
  await order(f, CRUMBS, 24);
  h.ticks(f, 2);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let tick = 1; f.player.getHitpoints() <= 0; tick++) {
    assert.ok(tick < 20, "no respawn");
    assert.deepEqual(made(f), [1, 0], `dying +${tick}`);
    h.tick(f);
  }
  const bread = inventory.getAmount(I.BREAD), crumbs = made(f);
  assert.ok(bread > 0 && inventory.getAmount(I.KNIFE) === 1, "a loaf and the knife were kept");
  for (let tick = 1; tick <= 12; tick++) {
    h.tick(f);
    assert.deepEqual([inventory.getAmount(I.BREAD), made(f)], [bread, crumbs], `respawned +${tick}`);
  }
});

test("a batch ends with a logout", async (t) => {
  const f = actor(t);
  await begin(f);
  f.player.setRegistered(false);
  h.ticks(f, 9);
  counts(f, 1);
});

test("a batch ends without the knife", async (t) => {
  const f = actor(t);
  t.after(() => h.core.World.getItems().splice(0));
  await begin(f);
  await send(f, itemFrame(f, Op.IF_BUTTON7, 2));
  h.ticks(f, 9);
  counts(f, 1);
});
