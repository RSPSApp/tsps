// From server/: node --test tests/tourist-trap-escape.test.cjs
// The Tourist Trap: Ana's way out of the mine, and the talks around it. Every click, drop, item use and dialogue
// button is a packet on the real map; the words are the transcript's (Transcript:The Tourist Trap).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const PACK = 149 << 16;
const ON_LIFT = "the-tourist-trap:ana-on-lift";
const RETRIEVED = "the-tourist-trap:cart-ana-retrieved";
const PRISON = [3290, 9435, 0];
const WEST = [3303, 9417];
const EAST = [3318, 9430];
const BUCKET = [18951, [3292, 9423]];
const WINCH = [18888, [3279, 3017]];
const [ANA_NPC, SHABIM, IRENA, SLAVE, CAVE_GUARD] = [6230, 4637, 4640, 4632, 4667];

let I;
let E;
before(async () => {
  await h.setup([[3274, 3028], [3290, 3034], [3279, 3017], [3302, 3036], [3180, 3040], [3279, 9427], [3290, 9435], [3303, 9417], [3318, 9430], [3302, 9465]]);
  h.key = "the_tourist_trap";
  I = h.core.ItemIdentifiers;
  E = h.core.Equipment;
});
after(() => h.teardown());

const where = (f) => { const l = f.player.getLocation(); return [l.getX(), l.getY(), l.getZ()]; };
const has = (f, id) => f.player.getInventory().getAmount(id);
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const chat = (f) => f.messages.map((m) => String(m.text).replace(/^[^|]*\|/, ""));
function actor(t, options) {
  const f = h.actor(t, { done: [], ...options });
  const wear = (slot, id) => f.player.getEquipment().setItem(slot, new h.core.Item(id, 1));
  if (options.robes !== false) {
    wear(E.BODY_SLOT, I.SLAVE_SHIRT);
    wear(E.LEG_SLOT, I.SLAVE_ROBE);
    wear(E.FEET_SLOT, I.SLAVE_BOOTS);
  }
  h.ticks(f, 2);
  f.messages.length = 0;
  return f;
}
const fill = (f, id = I.BRONZE_DAGGER) => { while (f.player.getInventory().getFreeSlots() > 0) f.player.getInventory().add(new h.core.Item(id, 1), false); };
const onFloor = (f, id) => h.core.ItemOnGroundManager.getGroundItem(f.player.getUsername(), id, f.player.getLocation(), null);
const slotOf = (f, itemId) => f.player.getInventory().getSlotForItemId(itemId);
const packAction = (itemId, option, optionIndex) => (f) => f.connection.dispatch([
  { type: "inventory_action", widgetId: PACK, itemId, slot: slotOf(f, itemId), option, optionIndex }]);
/** Clicks, waits for the talk and plays it with these answers. */
const play = (f, packet, picks) => h.converse(f, async () => {
  await packet(f);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
}, picks);
const object = (id, [x, y], option) => (f) => {
  const clickType = h.core.ObjectDefinition.forPlayer(id, f.player).getInteractions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${id} has no ${option}`);
  return f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
};
const itemOnObject = (itemId, objectId, [x, y]) => (f) => f.connection.dispatch([
  { type: "item_on_object", itemId, slot: slotOf(f, itemId), widgetId: PACK, objectId, x, y }]);
const itemOnNpc = (itemId, npc) => (f) => f.connection.dispatch([
  { type: "item_on_npc", itemId, slot: slotOf(f, itemId), widgetId: PACK, targetIndex: npc.getIndex() }]);
const winch = (f) => play(f, object(...WINCH, "Operate"));
const bucket = (f, picks) => play(f, object(...BUCKET, "Use"), picks);
const dropAna = (f) => packAction(I.ANA_IN_A_BARREL, "Drop", 5)(f);
const talk = (f, npc, picks) => h.converse(f, () => h.talk(f, npc), picks);
/** Back in the mine, for the barrel to be used on her again. */
function anaIsBack(f) {
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 20);
  assert.ok(!f.player.getAttribute(RETRIEVED) && !f.player.getAttribute(ON_LIFT));
}

for (const stage of [21, 23, 24]) {
  test(`dropping the barrel with Ana in it at stage ${stage}: the guards take her back, and she can be fetched again`, async (t) => {
    const f = actor(t, { at: [3302, 9465, 0], stage, items: [I.ANA_IN_A_BARREL], attributes: { [RETRIEVED]: stage > 21 } });
    const lines = await play(f, dropAna);
    assert.ok(lines.includes("Ana (in a Barrel): You drop the barrel on the floor, Ana gets out."), JSON.stringify(lines));
    h.ticks(f, 6);
    anaIsBack(f);
    assert.equal(onFloor(f, I.ANA_IN_A_BARREL), null, "no Ana on the floor");
    assert.deepEqual(where(f), PRISON);

    f.player.moveTo(new h.core.Location(3302, 9465, 0));
    f.player.getInventory().adds(I.BARREL, 1);
    const ana = h.spawn(f, ANA_NPC, [3302, 9466, 0]);
    h.ticks(f, 3);
    await itemOnNpc(I.BARREL, ana)(f);
    h.ticks(f, 5);
    assert.equal(has(f, I.ANA_IN_A_BARREL), 1, JSON.stringify(chat(f)));
    assert.equal(h.stage(f), 21);
  });
}

test("a second click on Drop, and walking off from the talk, don't bring her back twice or leave her gone", async (t) => {
  const f = actor(t, { at: [3302, 9465, 0], stage: 21, items: [I.ANA_IN_A_BARREL] });
  const slot = slotOf(f, I.ANA_IN_A_BARREL);
  const packet = { type: "inventory_action", widgetId: PACK, itemId: I.ANA_IN_A_BARREL, slot, option: "Drop", optionIndex: 5 };
  await f.connection.dispatch([packet, packet]);
  h.tick(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  anaIsBack(f);
});

test("away from the camp Ana won't be dropped, before the cart ride and after it, and she is an ordinary item once the quest is over", async (t) => {
  for (const [at, stage] of [[[3270, 3060, 0], 24], [[3304, 3112, 0], 27]]) {
    const f = actor(t, { at, stage, items: [I.ANA_IN_A_BARREL] });
    const lines = await play(f, dropAna);
    assert.ok(lines.some((line) => line.includes("You can't drop me here! I'll die in the desert on my own.")), JSON.stringify(lines));
    assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
    assert.equal(onFloor(f, I.ANA_IN_A_BARREL), null);
    assert.equal(h.stage(f), stage);
  }
  const done = actor(t, { at: [3304, 3112, 0], stage: 30, items: [I.ANA_IN_A_BARREL] });
  await dropAna(done);
  h.ticks(done, 2);
  assert.equal(has(done, I.ANA_IN_A_BARREL), 0);
});

test("Ana can't be banked, one by one, by Deposit inventory or at a deposit box, nor alchemised", async (t) => {
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const banked = (f) => Bank.owns(f.player, I.ANA_IN_A_BARREL) && !has(f, I.ANA_IN_A_BARREL);
  const f = actor(t, { at: [3304, 3112, 0], stage: 27, items: [I.ANA_IN_A_BARREL, I.BRONZE_DAGGER] });
  f.player.getBank(f.player.getCurrentBankTab()).open();
  const refused = () => chat(f).filter((line) => line === "A magical force prevents you from banking this item!").length;
  Bank.deposit(f.player, I.ANA_IN_A_BARREL, slotOf(f, I.ANA_IN_A_BARREL), 1, false);
  assert.equal(refused(), 1);
  Bank.handleWidgetAction(f.player, { groupId: Bank.MAIN_INTERFACE_ID, childId: Bank.DEPOSIT_INVENTORY_CHILD, buttonNum: 1, slot: -1, itemId: -1 });
  assert.equal(refused(), 2);
  assert.equal(has(f, I.BRONZE_DAGGER), 0, "the rest is banked");
  f.player.setInterfaceId(192);
  h.PM.emitInterfaceActionClick({ player: f.player, buttonId: (192 << 16) | 31, groupId: 192, childId: 31, action: 1 });
  assert.equal(refused(), 3);
  assert.ok(!banked(f));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);

  f.player.getPacketSender().sendInterfaceRemoval();
const spell = h.core.CacheDefinitions.getSpellByName("High Level Alchemy");
  h.ticks(f, 2);
  await f.connection.dispatch([{ type: "widget_target", sourceWidgetId: spell.widgetId, sourceItemId: spell.itemId, sourceSlot: -1,
    targetWidgetId: PACK, targetItemId: I.ANA_IN_A_BARREL, targetSlot: slotOf(f, I.ANA_IN_A_BARREL) }]);
  h.ticks(f, 2);
  assert.equal(chat(f).at(-1), "You can't do that to the poor girl!");
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
});

test("a save whose Ana was dropped is put right at login; one with her in the bank is left alone", (t) => {
  const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const lost = actor(t, { at: [3302, 9465, 0], stage: 21 });
  login(lost);
  anaIsBack(lost);

  const banked = actor(t, { at: [3302, 9465, 0], stage: 21 });
  banked.player.getBank(0).add(new h.core.Item(I.ANA_IN_A_BARREL, 1), false);
  login(banked);
  assert.equal(h.stage(banked), 21);

  const lifted = actor(t, { at: [3302, 9465, 0], stage: 23, attributes: { [RETRIEVED]: true } });
  login(lifted);
  assert.equal(h.stage(lifted), 23);
  assert.equal(lifted.player.getAttribute(ON_LIFT), true);

  const besideCart = actor(t, { at: [3302, 9465, 0], stage: 23 });
  login(besideCart);
  assert.ok(!besideCart.player.getAttribute(ON_LIFT));
});

for (const stage of [18, 19, 20, 21, 22, 23, 24, 30]) {
  test(`the mine carts carry a player both ways at stage ${stage}`, async (t) => {
    const f = actor(t, { at: [3302, 9418, 0], stage });
    const out = await play(f, object(2684, WEST, "Search"), ["Yes, of course."]);
    assert.ok(out.some((line) => line.includes("You appear in a large open room")), JSON.stringify(out));
    assert.deepEqual(where(f), [...EAST, 0]);
    assert.equal(h.stage(f), Math.max(stage, 20));
    await play(f, object(2684, EAST, "Search"), ["Yes, of course."]);
    assert.deepEqual(where(f), [...WEST, 0]);
    assert.equal(h.stage(f), stage === 22 ? 23 : Math.max(stage, 20));
  });
}

test("the mine cart: a no stays, a player who hasn't reached the mine gains no progress, and Ana won't fit", async (t) => {
  const f = actor(t, { at: [3302, 9418, 0], stage: 8 });
  await play(f, object(2684, WEST, "Search"), ["No thanks, it looks pretty dangerous."]);
  assert.notDeepEqual(where(f), [...EAST, 0]);
  await play(f, object(2684, WEST, "Search"), ["Yes, of course."]);
  assert.deepEqual(where(f), [...EAST, 0]);
  assert.equal(h.stage(f), 8);

  const held = actor(t, { at: [3318, 9431, 0], stage: 21, items: [I.ANA_IN_A_BARREL] });
  const lines = await play(held, object(2684, EAST, "Search"), ["Yes, of course."]);
  assert.ok(lines.at(-1).includes("There isn't enough space for both you and this barrel in the cart."), JSON.stringify(lines));
  assert.ok(where(held)[0] > 3310);
});

test("Ana goes down the track once, and the player follows in the cart", async (t) => {
  const f = actor(t, { at: [3318, 9431, 0], stage: 21, items: [I.ANA_IN_A_BARREL] });
  await play(f, itemOnObject(I.ANA_IN_A_BARREL, 2684, EAST));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 22);
  assert.ok(where(f)[0] > 3310, "the cart takes only her");
  f.player.moveTo(new h.core.Location(3302, 9418, 0));
  h.ticks(f, 2);
  await play(f, object(2681, [3303, 9418], "Search"));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1, JSON.stringify(chat(f)));
  assert.equal(h.stage(f), 23);
  const again = await play(f, itemOnObject(I.ANA_IN_A_BARREL, 2684, WEST));
  assert.ok(again.some((line) => line.includes("You dare not put the barrel back in the mine cart.")), JSON.stringify(again));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
});

test("the lift: the guard helps with the barrel, and only then does the winch bring Ana up, once", async (t) => {
  const f = actor(t, { at: [3293, 9422, 0], stage: 23, items: [I.ANA_IN_A_BARREL], attributes: { [RETRIEVED]: true } });
  const up = () => { f.player.moveTo(new h.core.Location(3281, 3019, 0)); h.ticks(f, 2); };
  up();
  const early = await winch(f);
  assert.ok(early.some((line) => line.includes("nothing significant seems to happen")), JSON.stringify(early));
  assert.equal(h.stage(f), 23, "she is still in the pack");

  f.player.moveTo(new h.core.Location(3293, 9422, 0));
  h.ticks(f, 2);
  await bucket(f, ["No thanks, I can manage."]);
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
  const lines = await bucket(f, ["Yes please.", "I said you were very gregarious!"]);
  assert.ok(lines.some((line) => line.includes("The guard places the barrel carefully on the lift platform.")), JSON.stringify(lines));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 23);
  const waiting = await bucket(f);
  assert.ok(waiting.some((line) => line.includes("operate that lift yourself")), JSON.stringify(waiting));
  f.player.moveTo(new h.core.Location(3302, 9418, 0));
  h.ticks(f, 2);
  const beside = await play(f, object(2681, [3303, 9418], "Search"));
  assert.ok(beside.some((line) => line.includes("Ana is in a barrel on the lift underground, she's not here!")), JSON.stringify(beside));

  up();
  assert.equal(varbit(f, 2808), 0, "no barrel beside the winch yet");
  const hauled = await winch(f);
  assert.ok(hauled.some((line) => line.includes("You see a barrel coming to the surface.")), JSON.stringify(hauled));
  assert.equal(h.stage(f), 24);
  assert.equal(varbit(f, 2808), 1);
  const empty = await winch(f);
  assert.ok(empty.some((line) => line.includes("nothing significant seems to happen")), JSON.stringify(empty));
});

test("the winch and the bucket answer at every stage, and never replay Ana's rescue", async (t) => {
  for (const stage of [4, 20, 25, 30]) {
    const f = actor(t, { at: [3281, 3019, 0], stage });
    const lines = await winch(f);
    assert.ok(lines.some((line) => line.includes("nothing significant seems to happen")), `${stage}: ${JSON.stringify(lines)}`);
    f.player.moveTo(new h.core.Location(3293, 9422, 0));
    h.ticks(f, 2);
    const guard = await bucket(f);
    assert.ok(guard.some((line) => line.includes("Hey there, what do you want?")), `${stage}: ${JSON.stringify(guard)}`);
    assert.equal(h.stage(f), stage);
  }
});

test("a player holding Ana can't teleport, squeeze her through the cell window, or walk her out", async (t) => {
  const f = actor(t, { at: [3316, 9432, 0], stage: 21, items: [I.ANA_IN_A_BARREL, I.VARROCK_TELEPORT] });
  const lines = await play(f, packAction(I.VARROCK_TELEPORT, "Break", 1));
  h.ticks(f, 8);
  assert.ok(lines.some((line) => line.includes("You can't teleport while holding the barrel")), JSON.stringify(lines));
  assert.deepEqual(where(f), [3316, 9432, 0]);
  assert.equal(has(f, I.VARROCK_TELEPORT), 1);

  const cell = actor(t, { at: [3284, 3034, 0], stage: 24, items: [I.ANA_IN_A_BARREL] });
  await object(2679, [3283, 3034], "Bend")(cell);
  h.ticks(cell, 16);
  const window = await play(cell, object(2679, [3283, 3034], "Escape"));
  assert.ok(window.some((line) => line.includes("You'll never get Ana (in a barrel) through the window.")), JSON.stringify(window));
  assert.deepEqual(where(cell), [3284, 3034, 0]);
  assert.equal(has(cell, I.ANA_IN_A_BARREL), 1);

  const door = actor(t, { at: [3279, 9427, 0], stage: 23, items: [I.ANA_IN_A_BARREL], attributes: { [RETRIEVED]: true } });
  const taken = await play(door, object(2691, [3279, 9426], "Open"));
  h.ticks(door, 6);
  assert.ok(taken.some((line) => line.includes("A guard comes over and takes the barrel off you.")), JSON.stringify(taken));
  anaIsBack(door);
  assert.deepEqual(where(door), PRISON);

  const gate = actor(t, { at: [3274, 3029, 0], stage: 24, items: [I.ANA_IN_A_BARREL, I.METAL_KEY], attributes: { [RETRIEVED]: true } });
  const stopped = await play(gate, object(2673, [3273, 3029], "Open"));
  h.ticks(gate, 6);
  assert.ok(stopped.some((line) => line.includes("The guards grab Ana and drag her away.")), JSON.stringify(stopped));
  anaIsBack(gate);
  assert.deepEqual(where(gate), [3274, 3029, 0]);
});

test("outside the mine, a player without Ana still teleports, and one with her still can't until the quest is over", (t) => {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const allowed = (f) => TeleportHandler.destinationAllowed(f.player, new h.core.Location(3213, 3424, 0), 20);
  assert.equal(allowed(actor(t, { at: [3270, 3030, 0], stage: 21 })), true);
  assert.equal(allowed(actor(t, { at: [3270, 3030, 0], stage: 27, items: [I.ANA_IN_A_BARREL] })), false);
  assert.equal(allowed(actor(t, { at: [3270, 3030, 0], stage: 30, items: [I.ANA_IN_A_BARREL] })), true);
});

test("Irena's key is given with a full pack, in the slot Ana leaves", async (t) => {
  const f = actor(t, { at: [3304, 3112, 0], stage: 27, items: [I.ANA_IN_A_BARREL] });
  fill(f);
  const irena = h.spawn(f, IRENA, [3304, 3113, 0]);
  irena.getMovementCoordinator().setRadius(0);
  h.ticks(f, 2);
  const lines = await talk(f, irena, ["Agility.", "Smithing."]);
  assert.equal(has(f, I.WROUGHT_IRON_KEY), 1, JSON.stringify(lines));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 30);
});

test("a lost pineapple is replaced though the plans are kept, on the floor for a full pack, but not one in the bank", async (t) => {
  const f = actor(t, { at: [3171, 3028, 0], stage: 16, items: [I.TECHNICAL_PLANS] });
  fill(f);
  const shabim = h.spawn(f, SHABIM, [3172, 3028, 0]);
  shabim.getMovementCoordinator().setRadius(0);
  h.ticks(f, 2);
  const lines = await talk(f, shabim, ["I am looking for a pineapple."]);
  assert.ok(lines.some((line) => line.includes("Here is another pineapple, try not to lose this one.")), JSON.stringify(lines));
  assert.ok(onFloor(f, I.TENTI_PINEAPPLE));

  const banked = actor(t, { at: [3171, 3028, 0], stage: 16, items: [I.TECHNICAL_PLANS] });
  banked.player.getBank(0).add(new h.core.Item(I.TENTI_PINEAPPLE, 1), false);
  const kept = await talk(banked, shabim);
  assert.ok(kept.at(-1).endsWith("What is this place?|Goodbye!"), JSON.stringify(kept));
  assert.equal(has(banked, I.TENTI_PINEAPPLE), 0);
  assert.equal(onFloor(banked, I.TENTI_PINEAPPLE), null);
});

for (const full of [false, true]) {
  test(`Al Shabim gives six bronze darts and the pineapple for the prototype, once${full ? ", with a full pack" : ""}`, async (t) => {
    const f = actor(t, { at: [3171, 3028, 0], stage: 11, items: [I.PROTOTYPE_DART, I.TECHNICAL_PLANS], attributes: { "the-tourist-trap:tent-permission": true } });
    if (full) fill(f);
    const shabim = h.spawn(f, SHABIM, [3172, 3028, 0]);
    shabim.getMovementCoordinator().setRadius(0);
    h.ticks(f, 2);
    const lines = await talk(f, shabim);
    assert.ok(chat(f).includes("You receive six bronze throwing darts from Al Shabim."), JSON.stringify(lines));
    assert.equal(has(f, I.BRONZE_DART), 6);
    assert.equal(has(f, I.PROTOTYPE_DART), 0);
    assert.ok(full ? onFloor(f, I.TENTI_PINEAPPLE) : has(f, I.TENTI_PINEAPPLE) === 1);
    assert.equal(h.stage(f), 16);
    await talk(f, shabim, full ? ["I am looking for a pineapple."] : []);
    assert.equal(has(f, I.BRONZE_DART), 6);
  });
}

test("the slave's trade is talked through before the clothes change hands", async (t) => {
  const desert = [I.DESERT_ROBE, I.DESERT_SHIRT, I.DESERT_BOOTS];
  const attributes = { "the-tourist-trap:slave-trade-offered": true };
  const f = actor(t, { at: [3301, 3028, 0], stage: 6, items: desert, robes: false, attributes });
  const slave = h.spawn(f, SLAVE, [3302, 3028, 0]);
  slave.getMovementCoordinator().setRadius(0);
  h.ticks(f, 2);
  const lines = await talk(f, slave, ["Yes, I'll trade."]);
  assert.ok(lines.some((line) => line.includes("Great! You have the Desert Clothes!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("I need a desert")), JSON.stringify(lines));
  assert.deepEqual([I.SLAVE_ROBE, I.SLAVE_SHIRT, I.SLAVE_BOOTS, ...desert].map((id) => has(f, id)), [1, 1, 1, 0, 0, 0]);
  assert.equal(h.stage(f), 7);
});

test("only the guards at the cave opening ask for a pineapple or take one", async (t) => {
  const f = actor(t, { at: [3282, 3029, 0], stage: 7, items: [I.TENTI_PINEAPPLE] });
  const stand = (tile) => { const npc = h.spawn(f, CAVE_GUARD, tile); npc.getMovementCoordinator().setRadius(0); return npc; };
  const surface = stand([3283, 3029, 0]);
  h.ticks(f, 2);
  const other = await talk(f, surface);
  assert.ok(!other.some((line) => /pineapple/i.test(line)), JSON.stringify(other));
  await itemOnNpc(I.TENTI_PINEAPPLE, surface)(f);
  h.ticks(f, 5);
  assert.equal(h.stage(f), 7);
  assert.equal(has(f, I.TENTI_PINEAPPLE), 1);

  const cave = actor(t, { at: [3278, 9416, 0], stage: 16, items: [I.TENTI_PINEAPPLE] });
  const guard = stand([3279, 9416, 0]);
  h.ticks(cave, 2);
  await play(cave, itemOnNpc(I.TENTI_PINEAPPLE, guard));
  assert.equal(h.stage(cave), 17);
  assert.equal(has(cave, I.TENTI_PINEAPPLE), 0);
});

test("the mine door doesn't start the quest, and clothes traded for early don't hold it up later", async (t) => {
  const early = actor(t, { at: [3301, 3036, 0], stage: 0 });
  await object(2676, [3302, 3036], "Open")(early);
  h.ticks(early, 8);
  assert.equal(h.stage(early), 0);
  assert.ok(where(early)[1] > 9000, JSON.stringify(chat(early)));

  const started = actor(t, { at: [3301, 3036, 0], stage: 1 });
  await object(2676, [3302, 3036], "Open")(started);
  h.ticks(started, 8);
  assert.equal(h.stage(started), 7, JSON.stringify(chat(started)));
});
