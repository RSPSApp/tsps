// From server/: node --test tests/tourist-trap-escape.test.cjs
// The Tourist Trap: Ana's way out of the mine, and the talks around it. Every click, drop, item use and dialogue
// button is a packet on the real map; the words are the transcript's (Transcript:The Tourist Trap), and the waits,
// landings, animations and sounds are live's (rev 243, the five rsprox.com recordings named in Ana.TouristTrap.js).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { inDesert } = require("../plugins/quests/touristtrap/Places.TouristTrap");
const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");

const PACK = 149 << 16;
const ON_LIFT = "the-tourist-trap:ana-on-lift";
const RETRIEVED = "the-tourist-trap:cart-ana-retrieved";
const PRISON = [3290, 9435, 0];
const WEST = [3303, 9417];
const EAST = [3318, 9430];
const WEST_LANDING = [3302, 9417, 0];
const EAST_LANDING = [3319, 9431, 0];
const BUCKET = [18951, [3292, 9423]];
const WINCH = [18888, [3279, 3017]];
const WINCH_BARREL = [18963, [3278, 3017]];
const [ANA_NPC, SHABIM, IRENA, SLAVE, CAVE_GUARD] = [6230, 4637, 4640, 4632, 4667];

let I;
let E;
before(async () => {
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // keeps the shared save file out of it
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
/** Every jump into the mine cart from here on lands (or fails). */
const jumps = (t, land) => t.mock.method(Math, "random", () => (land ? 0.9 : 0.1));
/** Searches a cart, gets in and rides to the end of the track; the lines on the way, the last being the box on landing. */
const rideCart = async (f, cart) => {
  const out = await play(f, object(2684, cart, "Search"), ["Yes, of course."]);
  return out.concat(await h.converse(f, async () => { while (ObstacleRunner.isBusy(f.player)) h.tick(f); }));
};
const sounds = (f, id) => f.calls.filter((call) => call.name === "sendSoundEffect" && call.args[0] === id);
const animated = (f, id) => f.animations.filter((animation) => animation.id === id).map((animation) => animation.tick);
/** Back in the mine, for the barrel to be used on her again. */
function anaIsBack(f) {
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 18);
}

for (const stage of [19, 21, 24]) {
  test(`dropping the barrel with Ana in it at stage ${stage}: the guards take her back, and she can be fetched again`, async (t) => {
    const f = actor(t, { at: [3302, 9465, 0], stage, items: [I.ANA_IN_A_BARREL] });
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
    const again = await play(f, itemOnNpc(I.BARREL, ana));
    assert.ok(again[0].endsWith("Oh no, NOT AGAIN!"), JSON.stringify(again));
    assert.equal(has(f, I.ANA_IN_A_BARREL), 1, JSON.stringify(chat(f)));
    assert.equal(h.stage(f), 19);
  });
}

test("the barrel goes over Ana as her complaint is continued, with the player's words between her two lines", async (t) => {
  const f = actor(t, { at: [3302, 9465, 0], stage: 18, items: [I.BARREL] });
  const overhead = [];
  t.mock.method(f.player, "forceChat", (text) => overhead.push([f.tick, text]));
  const ana = h.spawn(f, ANA_NPC, [3302, 9466, 0]);
  h.ticks(f, 3);
  await itemOnNpc(I.BARREL, ana)(f);
  for (let i = 0; i < 20 && !h.shown(f); i++) h.tick(f);
  assert.equal(h.shown(f)?.text, "Hey, what do you think you're doing?");
  assert.deepEqual([has(f, I.BARREL), has(f, I.ANA_IN_A_BARREL), h.stage(f)], [1, 0, 18], "she is still arguing");
  await h.continueLine(f);
  assert.deepEqual([has(f, I.BARREL), has(f, I.ANA_IN_A_BARREL), h.stage(f)], [0, 1, 19]);
  assert.deepEqual(overhead.map(([, text]) => text), ["Shush... It's for your own good!"]);
  for (let i = 0; i < 5 && !h.shown(f); i++) h.tick(f);
  assert.ok(h.shown(f)?.text.includes("You manage to squeeze Ana into the barrel"), JSON.stringify(h.shown(f)));
  assert.equal(f.tick - overhead[0][0], 2);
});

for (const stage of [19, 21, 24, 26]) {
  test(`outside the desert Ana climbs out of a dropped barrel at stage ${stage}, and she is back in the mine`, async (t) => {
    // Lumbridge, Musa Point, the first tile north of the Shantay Pass, and the Chasm of Tears, mapped beside the desert's caves.
    for (const at of [[3222, 3218, 0], [2954, 3146, 0], [3304, 3117, 0], [3252, 9512, 2]]) {
      const f = actor(t, { at, stage, items: [I.ANA_IN_A_BARREL] });
      const lines = await play(f, dropAna);
      assert.deepEqual(lines, ["Ana (in a Barrel): You drop the barrel on the floor, Ana gets out."], "no guard is there to come");
      h.ticks(f, 6);
      anaIsBack(f);
      assert.equal(onFloor(f, I.ANA_IN_A_BARREL), null, "no Ana on the floor");
      assert.deepEqual(where(f), at);
      assert.equal(varbit(f, 2805), 0, "she shows in the mine");
    }
  });
}

test("the desert is where its heat strikes and the caves below it, to the tile", () => {
  const desert = {
    "the strip west of the pass": [[3225, 3132], [3225, 3133]],
    "the strip east of the pass": [[3450, 3116], [3450, 3117]],
    "the Shantay Pass": [[3304, 3115], [3304, 3116]],
    "the desert's east edge": [[3519, 2971], [3520, 2971]],
    "the desert east of Tutorial Island": [[3166, 3100], [3165, 3100]],
    "the Agility Pyramid's top": [[3052, 4695], [3053, 4695]],
    "the Kalphite Lair": [[3456, 9520], [3455, 9520]],
    "the Kalphite Cave": [[3264, 9500], [3263, 9500]],
    "the Kalphite Cave's north": [[3320, 9545], [3320, 9600]],
    "the Smoke Dungeon": [[3263, 9400], [3263, 9408]],
    "the Desert Mining Camp's mine": [[3302, 9466], [3263, 9466]],
    "Enakhra's Temple": [[3104, 9309], [3104, 9279]],
    "the Ruins of Uzer": [[2722, 4890], [2722, 4928]],
    "the Sophanem Dungeon's maze": [[2166, 4409], [2176, 4409]],
    "the Sophanem Dungeon's cavern": [[2400, 4250], [2400, 4400]],
    "the bank below Sophanem": [[2799, 5169], [2799, 5184]],
    "the Scabaras Dungeon": [[3410, 9239], [3456, 9239]],
    "the Water Ravine Dungeon": [[3360, 9568], [3360, 9600]],
    "the desert eagle's eyrie": [[3422, 9571], [3456, 9571]],
    "the genie's cave below Nardah": [[3371, 9310], [3392, 9310]],
    "the Tombs of Amascut": [[3345, 9110], [3392, 9110]],
    "Pyramid Plunder": [[1927, 4477], [1927, 4480]],
    "the Ancient Pyramid": [[2912, 4953], [2944, 4953]],
    "the Ancient Vault": [[3161, 6431], [3200, 6431]],
  };
  const at = ([x, y]) => inDesert(new h.core.Location(x, y, 0));
  for (const [name, [inside, outside]] of Object.entries(desert)) assert.deepEqual([at(inside), at(outside)], [true, false], name);
  // Al Kharid and its mine, and the caves that aren't the desert's: Tears of Guthix, and Lumbridge Swamp's.
  for (const place of [[3293, 3174], [3299, 3300], [3252, 9512], [3170, 9570]]) assert.equal(at(place), false, String(place));
});

test("a second click on Drop, and walking off from the talk, don't bring her back twice or leave her gone", async (t) => {
  const f = actor(t, { at: [3302, 9465, 0], stage: 19, items: [I.ANA_IN_A_BARREL] });
  const slot = slotOf(f, I.ANA_IN_A_BARREL);
  const packet = { type: "inventory_action", widgetId: PACK, itemId: I.ANA_IN_A_BARREL, slot, option: "Drop", optionIndex: 5 };
  await f.connection.dispatch([packet, packet]);
  h.tick(f);
  f.player.getPacketSender().sendInterfaceRemoval();
  h.ticks(f, 3);
  anaIsBack(f);
});

test("in the desert Ana won't be dropped, before the cart ride and after it, and she is an ordinary item once the quest is over", async (t) => {
  // The desert, the last tile before the Shantay Pass, Pollnivneach, the Agility Pyramid's top, and four places below.
  const [pyramid, smoke, lair, temple, uzer] = [[3041, 4695, 3], [3206, 9379, 0], [3500, 9520, 2], [3104, 9309, 0], [2722, 4890, 0]];
  for (const [at, stage] of [[[3270, 3060, 0], 24], [[3304, 3115, 0], 26], [[3355, 2990, 0], 26], ...[pyramid, smoke, lair, temple, uzer].map((place) => [place, 26])]) {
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
  const f = actor(t, { at: [3304, 3112, 0], stage: 26, items: [I.ANA_IN_A_BARREL, I.BRONZE_DAGGER] });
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
  h.ticks(f, 2);
  const spell = h.core.CacheDefinitions.getSpellByName("High Level Alchemy");
  await f.connection.dispatch([{ type: "widget_target", sourceWidgetId: spell.widgetId, sourceItemId: spell.itemId, sourceSlot: -1,
    targetWidgetId: PACK, targetItemId: I.ANA_IN_A_BARREL, targetSlot: slotOf(f, I.ANA_IN_A_BARREL) }]);
  h.ticks(f, 2);
  assert.equal(chat(f).at(-1), "You can't do that to the poor girl!");
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
});

// These saves have the stage numbers from before live's.
test("a save whose Ana was dropped is put right at login; one with her in the bank is left alone", (t) => {
  const login = (f) => h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  const lost = actor(t, { at: [3302, 9465, 0], stage: 21 });
  login(lost);
  anaIsBack(lost);

  const banked = actor(t, { at: [3302, 9465, 0], stage: 21 });
  banked.player.getBank(0).add(new h.core.Item(I.ANA_IN_A_BARREL, 1), false);
  login(banked);
  assert.equal(h.stage(banked), 19);

  const lifted = actor(t, { at: [3302, 9465, 0], stage: 23, attributes: { [RETRIEVED]: true } });
  login(lifted);
  assert.equal(h.stage(lifted), 22);

  const besideCart = actor(t, { at: [3302, 9465, 0], stage: 23 });
  login(besideCart);
  assert.equal(h.stage(besideCart), 20);

  const waiting = actor(t, { at: [3302, 9465, 0], stage: 23, attributes: { [RETRIEVED]: true, [ON_LIFT]: true } });
  login(waiting);
  assert.equal(h.stage(waiting), 22);
});

for (const stage of [17, 18, 19, 20, 21, 22, 24, 30]) {
  test(`the mine carts carry a player both ways at stage ${stage}`, async (t) => {
    jumps(t, true);
    const f = actor(t, { at: [3302, 9418, 0], stage });
    const out = await rideCart(f, WEST);
    assert.ok(out.some((line) => line.includes("You appear in a large open room")), JSON.stringify(out));
    assert.deepEqual(where(f), EAST_LANDING);
    assert.equal(h.stage(f), Math.max(stage, 18));
    assert.equal(animated(f, 5049).length, 1);
    await rideCart(f, EAST);
    assert.deepEqual(where(f), WEST_LANDING);
    assert.equal(h.stage(f), Math.max(stage, 18));
  });
}

for (const [way, cart, at, first, corner, last] of [
  ["there", WEST, [3302, 9418, 0], [3305, 9417], [3318, 9418], [3318, 9430]],
  ["back", EAST, [3319, 9431, 0], [3318, 9428], [3317, 9417], [3303, 9417]],
]) {
  test(`the ride ${way} runs along the track as the cart, two squares every other tick (rsprox 243/923978 ticks 6267 and 6483)`, async (t) => {
    jumps(t, true);
    const f = actor(t, { at, stage: 18 });
    await play(f, object(2684, cart, "Search"), ["Yes, of course."]);
    const [jumped] = animated(f, 5049);
    const seen = new Map();
    /** Where in the mine the player's square in the copy is. */
    const inMine = () => { const [x, y] = where(f), area = f.player.getPrivateArea(); return area ? [x - area.getBaseX() + 3296, y - area.getBaseY() + 9408] : null; };
    let moves = 0, was = inMine();
    while (ObstacleRunner.isBusy(f.player)) {
      h.tick(f);
      const at = f.tick - jumped, now = inMine();
      seen.set(at, { at: now, looks: f.player.getNpcTransformationId(), carts: f.player.getPrivateArea()?.getObjects?.().filter((o) => o.getId() === 2684).length });
      if (now && was && String(now) !== String(was)) moves++;
      was = now;
    }
    assert.deepEqual([seen.get(5).looks, seen.get(6).looks, seen.get(36).looks, seen.get(37).looks], [-1, 4676, 4676, -1]);
    assert.deepEqual(seen.get(8).at, first);
    assert.deepEqual([seen.get(way === "there" ? 22 : 20).at, seen.get(34).at], [corner, last]);
    assert.equal(moves, 14);
    assert.deepEqual([seen.get(36).at, seen.get(37).at], [last, null]);
    assert.deepEqual(sounds(f, 3214).map((call) => [call.tick - jumped, call.args[1], call.args[2]]), [[8, 21, 30]]);
    assert.equal(f.player.getPrivateArea(), null);
    assert.deepEqual(f.calls.filter((call) => call.name === "sendVarbit" && call.args[0] === 12393 && call.args[1] !== 0), [], "never busy");
  });
}

for (const [side, cart, at] of [["west", WEST, [3302, 9418, 0]], ["east", EAST, [3319, 9431, 0]]]) {
  test(`a jump into the ${side} cart can fail: the player falls off, is hurt nine ticks later, and can try again`, async (t) => {
    const f = actor(t, { at, stage: 17 });
    const hits = [];
    t.mock.method(f.player.getCombat().getHitQueue(), "addPendingDamage", (list) => list.forEach((hit) => hits.push([f.tick, hit.getDamage()])));
    const roll = jumps(t, false);
    await play(f, object(2684, cart, "Search"), ["Yes, of course."]);
    const [fell] = animated(f, 5047);
    assert.deepEqual(chat(f).slice(-2), [
      "You fail to fit yourself into the cart in time before it starts its journey.", "You jump onto the edge of the cart, but fall off."]);
    h.ticks(f, 9);
    assert.deepEqual(hits, [[fell + 9, 3]]);
    assert.deepEqual(sounds(f, 519).map((call) => [call.tick, call.args[2]]), [[fell + 9, 20]]);
    assert.equal(where(f)[0] > 3310, side === "east", "still on the same side");
    assert.equal(h.stage(f), 17, "the ride was not made");
    assert.equal(animated(f, 5049).length, 0);

    roll.mock.restore();
    jumps(t, true);
    await rideCart(f, cart);
    assert.deepEqual(where(f), side === "west" ? EAST_LANDING : WEST_LANDING);
    assert.equal(hits.length, 1);
  });
}

test("jumps into the mine cart fail two times in nine", (t) => {
  const f = actor(t, { at: [3302, 9418, 0], stage: 17 });
  const ask = (stepId, variant) => h.PM.emitNpcDialogueCondition({
    player: f.player, npcId: 4630, playing: { page: "The Tourist Trap", variant }, text: "If the player fails:", stepId });
  let roll = 0;
  t.mock.method(Math, "random", () => roll);
  for (const [stepId, variant] of [["FbX26s", "the-deeper-mine-searching-the-mine-cart"], ["2hc9I9", "the-deeper-mine-searching-mine-cart-in-the-eastern-room"]]) {
    roll = 0.222;
    assert.equal(ask(stepId, variant), true);
    roll = 0.223;
    assert.equal(ask(stepId, variant), false);
  }
});

test("the mine cart: a no stays, a player who hasn't reached the mine gains no progress, and Ana won't fit", async (t) => {
  jumps(t, true);
  const f = actor(t, { at: [3302, 9418, 0], stage: 8 });
  await play(f, object(2684, WEST, "Search"), ["No thanks, it looks pretty dangerous."]);
  assert.ok(where(f)[0] < 3310);
  await rideCart(f, WEST);
  assert.deepEqual(where(f), EAST_LANDING);
  assert.equal(h.stage(f), 8);

  const held = actor(t, { at: [3318, 9431, 0], stage: 19, items: [I.ANA_IN_A_BARREL] });
  const lines = await play(held, object(2684, EAST, "Search"), ["Yes, of course."]);
  assert.ok(lines.at(-1).includes("There isn't enough space for both you and this barrel in the cart."), JSON.stringify(lines));
  assert.ok(where(held)[0] > 3310);
});

test("Ana goes down the track once, and the player follows in the cart", async (t) => {
  const f = actor(t, { at: [3318, 9431, 0], stage: 19, items: [I.ANA_IN_A_BARREL] });
  await play(f, itemOnObject(I.ANA_IN_A_BARREL, 2684, EAST));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 20);
  assert.ok(where(f)[0] > 3310, "the cart takes only her");
  f.player.moveTo(new h.core.Location(3302, 9418, 0));
  h.ticks(f, 2);
  await play(f, object(2681, [3303, 9418], "Search"));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1, JSON.stringify(chat(f)));
  assert.equal(h.stage(f), 21);
  const again = await play(f, itemOnObject(I.ANA_IN_A_BARREL, 2684, WEST));
  assert.ok(again.some((line) => line.includes("You dare not put the barrel back in the mine cart.")), JSON.stringify(again));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
});

test("the lift: the guard helps with the barrel, and only then does the winch bring Ana up, once", async (t) => {
  const f = actor(t, { at: [3293, 9422, 0], stage: 21, items: [I.ANA_IN_A_BARREL] });
  const up = () => { f.player.moveTo(new h.core.Location(3281, 3019, 0)); h.ticks(f, 2); };
  up();
  const early = await winch(f);
  assert.ok(early.some((line) => line.includes("nothing significant seems to happen")), JSON.stringify(early));
  assert.equal(h.stage(f), 21, "she is still in the pack");

  f.player.moveTo(new h.core.Location(3293, 9422, 0));
  h.ticks(f, 2);
  await bucket(f, ["No thanks, I can manage."]);
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
  await object(...BUCKET, "Use")(f);
  for (let i = 0; i < 40 && !h.shown(f)?.text.startsWith("Oh, there's no one operating the lift"); i++) {
    const line = h.shown(f);
    if (line?.who === "menu") await h.choose(f, line.text.startsWith("Yes") ? "Yes please." : "I said you were very gregarious!");
    else if (line) await h.continueLine(f);
    else h.tick(f);
  }
  assert.ok(f.said.some((line) => line.text === "The guard places the barrel carefully on the lift platform."), JSON.stringify(f.said));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1, "not before the guard's last line is continued (rsprox.com 294bc829 t693)");
  await h.continueLine(f);
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 22);
  const waiting = await bucket(f);
  assert.ok(waiting.some((line) => line.includes("operate that lift yourself")), JSON.stringify(waiting));
  f.player.moveTo(new h.core.Location(3302, 9418, 0));
  h.ticks(f, 2);
  const beside = await play(f, object(2681, [3303, 9418], "Search"));
  assert.ok(beside.some((line) => line.includes("Ana is in a barrel on the lift underground, she's not here!")), JSON.stringify(beside));

  up();
  assert.equal(varbit(f, 2808), 0, "no barrel beside the winch yet");
  const camera = [];
  for (const name of ["sendCameraMoveTo", "sendCameraLookAt", "sendCameraReset"]) {
    t.mock.method(f.player.getPacketSender(), name, () => camera.push([f.tick, name]));
  }
  const turned = t.mock.method(f.player.getPacketSender(), "sendObjectAnimation", () => f.player.getPacketSender());
  await object(...WINCH, "Operate")(f);
  for (let i = 0; i < 10 && !animated(f, 5054).length; i++) h.tick(f);
  const [start] = animated(f, 5054);
  assert.equal(chat(f).at(-1), "You try to operate the winch.");
  assert.deepEqual(turned.mock.calls.map((call) => [call.arguments[0].getId(), call.arguments[1].getId()]), [[18888, 5053]]);
  assert.deepEqual(sounds(f, 3212).map((call) => call.args), [[3212, 5, 10]]);
  await object(...WINCH, "Operate")(f);
  while (f.tick < start + 11) h.tick(f);
  assert.deepEqual([h.shown(f), h.stage(f), varbit(f, 2808)], [null, 22, 0], "the barrel is still on its way");
  h.tick(f);
  assert.ok(h.shown(f)?.text.startsWith("You see a barrel coming to the surface."), JSON.stringify(h.shown(f)));
  assert.deepEqual(camera, [...["sendCameraMoveTo", "sendCameraLookAt", "sendCameraMoveTo"].map((name) => [start, name]), [start + 12, "sendCameraReset"]]);
  assert.equal(animated(f, 5054).length, 1, "a second click while it turns does nothing");
  await h.converse(f, async () => {});
  assert.equal(h.stage(f), 23);
  assert.equal(varbit(f, 2808), 1);
  const empty = await winch(f);
  assert.ok(empty.some((line) => line.includes("nothing significant seems to happen")), JSON.stringify(empty));
});

const logout = (f) => {
  h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  h.core.TaskManager.cancelTasks(f.player);
};
const startWinch = async (f) => {
  await object(...WINCH, "Operate")(f);
  for (let i = 0; i < 10 && !animated(f, 5054).length; i++) h.tick(f);
  assert.equal(animated(f, 5054).length, 1);
};
const onLift = (t, options = {}) => actor(t, { at: [3281, 3019, 0], stage: 22, ...options });

test("the winch cut short by a logout or a teleport, on any of its ticks, leaves Ana on the lift to be raised once", async (t) => {
  for (const [how, cut] of [["logout", logout], ["teleport", (f) => f.player.moveTo(new h.core.Location(3283, 3021, 0))]]) {
    for (let at = 0; at < 12; at++) {
      const f = onLift(t);
      await startWinch(f);
      h.ticks(f, at);
      const reset = t.mock.method(f.player.getPacketSender(), "sendCameraReset", function reset() { return this; });
      cut(f);
      h.ticks(f, 13);
      assert.deepEqual([h.stage(f), varbit(f, 2808)], [22, 0], `${how} on tick ${at}`);
      if (how === "teleport") assert.equal(reset.mock.callCount(), 1, `tick ${at}: the camera is given back`);
      reset.mock.restore();
      await winch(f);
      assert.deepEqual([h.stage(f), varbit(f, 2808)], [23, 1], `${how} on tick ${at}`);
    }
  }
});

test("two players turn the winch at the same time, and one whose Ana is gone from the lift meanwhile gets nothing", async (t) => {
  const first = onLift(t);
  const second = onLift(t);
  await startWinch(first);
  h.ticks(first, 3);
  await startWinch(second);
  const [begun] = animated(second, 5054);
  while (second.tick < begun + 12) { h.tick(second); }
  for (const f of [first, second]) {
    await h.converse(f, async () => {});
    assert.equal(h.stage(f), 23);
  }
  const lost = onLift(t);
  await startWinch(lost);
  h.ticks(lost, 5);
  h.quest().setStage(lost.player, 18);
  h.ticks(lost, 10);
  assert.deepEqual([h.stage(lost), h.shown(lost)], [18, null]);
});

/** Everything that takes more than a tick: where it starts, its click, another object near, and the ticks it holds the player for. */
const RIDE_TICKS = [0, 1, 3, 6, 8, 21, 34, 36, 37]; // black, the copy, the look, the first move, half way, the end of the track, the landing
const SCENES = {
  "the ride east": { at: [3302, 9418, 0], stage: 17, cart: WEST, other: object(2681, [3303, 9418], "Search"), ticks: 38, tries: RIDE_TICKS },
  "the ride back": { at: [3319, 9431, 0], stage: 20, cart: EAST, ticks: 38, tries: RIDE_TICKS },
  "the fall": { at: [3302, 9418, 0], stage: 17, cart: WEST, falls: true, other: object(2681, [3303, 9418], "Search"), ticks: 8 },
  "the winch": { at: [3281, 3019, 0], stage: 22, lift: true, click: object(...WINCH, "Operate"), other: object(2676, [3302, 3036], "Open"), ticks: 11 },
  "the cave going in": { at: [3280, 9414, 0], stage: 17, click: object(2698, [3281, 9414], "Walk through"), ticks: 5 },
  "the cave going out": { at: [3284, 9414, 0], stage: 19, click: object(2699, [3283, 9414], "Walk through"), ticks: 5 },
  "the mine door going in": { at: [3302, 3035, 0], stage: 8, click: object(2676, [3302, 3036], "Open"), ticks: 5, stages: [8, 9] },
  "the mine door going out": { at: [3279, 9427, 0], stage: 9, click: object(2691, [3279, 9426], "Open"), ticks: 1 },
};
const move = ([x, y]) => (f) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0 }]);
/** Starts the scene and plays it out, with `meddle(f, tick)` on every tick that holds the player. Returns what it left behind. */
async function playScene(t, scene, meddle = () => {}, twice = false, held = scene.ticks) {
  t.mock.restoreAll();
  jumps(t, !scene.falls);
  const f = actor(t, { at: scene.at, stage: scene.stage });
  const hits = [];
  t.mock.method(f.player.getCombat().getHitQueue(), "addPendingDamage", (list) => hits.push(...list.map((hit) => hit.getDamage())));
  if (scene.cart) {
    await object(2684, scene.cart, "Search")(f);
    for (let i = 0; i < 40 && h.shown(f)?.who !== "menu"; i++) {
      if (h.shown(f)) await h.continueLine(f);
      else h.tick(f);
    }
    await h.choose(f, "Yes, of course.");
  } else {
    await scene.click(f);
    if (twice) await scene.click(f);
    for (let i = 0; i < 10 && !ObstacleRunner.isBusy(f.player); i++) h.tick(f);
  }
  assert.ok(ObstacleRunner.isBusy(f.player));
  for (let i = 0; i < held; i++) {
    assert.ok(ObstacleRunner.isBusy(f.player), `held on tick ${i}`);
    await meddle(f, i);
    h.tick(f);
  }
  h.ticks(f, 14);
  return { f, left: { where: where(f), stage: h.stage(f), hits, texts: chat(f).filter((line) => !/music track/.test(line)) } };
}

for (const [name, scene] of Object.entries(SCENES)) {
  test(`${name}: clicking again, walking off, another object and logging out don't change where it ends`, async (t) => {
    const { left } = await playScene(t, scene);
    const again = scene.cart ? object(2684, scene.cart, "Search") : scene.click;
    const step = move([scene.at[0] - 1, scene.at[1]]);
    const tries = scene.tries ?? Array.from({ length: scene.ticks }, (_, at) => at);
    for (const [what, click] of Object.entries({ "the same click": again, "a walk click": step, "another object": scene.other })) {
      if (!click) continue;
      assert.deepEqual((await playScene(t, scene, click)).left, left, `${what} on every tick`);
      for (const at of tries) {
        const once = await playScene(t, scene, async (f, tick) => { if (tick === at) await click(f); });
        assert.deepEqual(once.left, left, `${what} on tick ${at}`);
      }
    }
    if (!scene.cart) assert.deepEqual((await playScene(t, scene, undefined, true)).left, left, "a double click");
    for (const at of tries) {
      const cut = (await playScene(t, scene, (f, tick) => { if (tick === at) logout(f); }, false, at + 1)).left;
      if (scene.lift) assert.deepEqual([cut.where, cut.stage], [left.where, 22], `logged out on tick ${at}`);
      else {
        assert.deepEqual(cut.where, left.where, `logged out on tick ${at}`);
        assert.ok((scene.stages ?? [left.stage]).includes(cut.stage), `stage ${cut.stage}, logged out on tick ${at}`);
      }
    }
  });
}

test("Ana is taken from the barrel beside the winch as the transcript has it, and not with a full pack", async (t) => {
  const f = actor(t, { at: [3278, 3018, 0], stage: 23, attributes: { "the-tourist-trap:stage-version": 2 } });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  fill(f);
  const search = () => play(f, object(...WINCH_BARREL, "Search"));
  const full = await search();
  assert.deepEqual(full, ["StatementDialogue: You search the barrel and find Ana.", "Ana (in a Barrel): Let me out of here, I feel sick!"]);
  assert.equal(chat(f).at(-1), "You're carrying so many items that you cannot manage Ana as well.");
  assert.equal(varbit(f, 2808), 1);
  f.player.getInventory().deleteNumber(I.BRONZE_DAGGER, 1);
  await search();
  assert.equal(chat(f).at(-1), "You pick up Ana in a Barrel.");
  assert.equal(has(f, I.ANA_IN_A_BARREL), 1);
  assert.deepEqual([varbit(f, 2808), h.stage(f)], [1, 24], "the barrel stays (rsprox.com c4d5249a t17114)");
  await search();
  assert.equal(chat(f).at(-1), "The barrel is empty.");
});

test("the cave and the mine's doors: live's words, waits and landings", async (t) => {
  const f = actor(t, { at: [3280, 9414, 0], stage: 17 });
  const GUARDS = "The guards search you thoroughly as you go through the gates.";
  const through = async (id, tile, option, there) => {
    f.messages.length = 0;
    await object(id, tile, option)(f);
    for (let i = 0; i < 20 && !there(where(f)); i++) h.tick(f);
    const landed = [f.tick, where(f)];
    h.ticks(f, 9);
    return landed;
  };
  const [arrived, east] = await through(2698, [3281, 9414], "Walk through", ([x]) => x > 3283);
  assert.deepEqual(east, [3286, 9415, 0]);
  assert.deepEqual(f.messages.map(({ tick, text }) => [tick - arrived, text]), [[-3, GUARDS], [-3, "You walk into the dark of the cavern..."],
    [3, "And emerge in a different part of this huge underground complex."]]);
  assert.deepEqual([sounds(f, 3215).length, sounds(f, 3219).length], [1, 1]);
  const [, west] = await through(2699, [3283, 9414], "Walk through", ([x]) => x < 3283);
  assert.deepEqual(west, [3278, 9415, 0]);
  assert.deepEqual(chat(f), [GUARDS, "You walk into the darkness of the cavern...", "... and emerge in a different part of this huge underground complex."]);

  f.player.moveTo(new h.core.Location(3279, 9427, 0));
  h.ticks(f, 2);
  const [, surface] = await through(2691, [3279, 9426], "Open", ([, y]) => y < 9000);
  const lines = () => chat(f).filter((line) => !line.startsWith("You have unlocked a new music track"));
  assert.deepEqual([surface, lines(), sounds(f, 46).length], [[3301, 3036, 0], [], 1]);
  const [, below] = await through(2676, [3302, 3036], "Open", ([, y]) => y > 9000);
  assert.deepEqual(below, [3278, 9426, 0]);
  assert.deepEqual(lines(), ["The doors open with some effort!", GUARDS]);
  assert.deepEqual(where(f), [3278, 9427, 0], "walked on through the inner doors");
  assert.ok(h.core.MapObjects.get(2690, new h.core.Location(3278, 9426, 0), null), "the inner doors are shut again");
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
  const f = actor(t, { at: [3316, 9432, 0], stage: 19, items: [I.ANA_IN_A_BARREL, I.VARROCK_TELEPORT] });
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

  const door = actor(t, { at: [3279, 9427, 0], stage: 21, items: [I.ANA_IN_A_BARREL] });
  const taken = await play(door, object(2691, [3279, 9426], "Open"));
  h.ticks(door, 6);
  assert.ok(taken.some((line) => line.includes("A guard comes over and takes the barrel off you.")), JSON.stringify(taken));
  anaIsBack(door);
  assert.deepEqual(where(door), PRISON);

  const gate = actor(t, { at: [3274, 3029, 0], stage: 24, items: [I.ANA_IN_A_BARREL, I.METAL_KEY] });
  const stopped = await play(gate, object(2673, [3273, 3029], "Open"));
  h.ticks(gate, 6);
  assert.ok(stopped.some((line) => line.includes("The guards grab Ana and drag her away.")), JSON.stringify(stopped));
  anaIsBack(gate);
  assert.deepEqual(where(gate), [3274, 3029, 0]);
});

test("outside the mine, a player without Ana still teleports, and one with her still can't until the quest is over", (t) => {
  const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
  const allowed = (f) => TeleportHandler.destinationAllowed(f.player, new h.core.Location(3213, 3424, 0), 20);
  assert.equal(allowed(actor(t, { at: [3270, 3030, 0], stage: 19 })), true);
  assert.equal(allowed(actor(t, { at: [3270, 3030, 0], stage: 26, items: [I.ANA_IN_A_BARREL] })), false);
  assert.equal(allowed(actor(t, { at: [3270, 3030, 0], stage: 30, items: [I.ANA_IN_A_BARREL] })), true);
});

test("Irena's key is given with a full pack, in the slot Ana leaves", async (t) => {
  const f = actor(t, { at: [3304, 3112, 0], stage: 26, items: [I.ANA_IN_A_BARREL] });
  fill(f);
  const irena = h.spawn(f, IRENA, [3304, 3113, 0]);
  irena.getMovementCoordinator().setRadius(0);
  h.ticks(f, 2);
  const lines = await talk(f, irena);
  assert.equal(has(f, I.WROUGHT_IRON_KEY), 1, JSON.stringify(lines));
  assert.equal(has(f, I.ANA_IN_A_BARREL), 0);
  assert.equal(h.stage(f), 27, "the two skills are still to choose");
  assert.ok(lines.includes("ItemStatementDialogue: Ana gives you a wrought iron key..."), JSON.stringify(lines));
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
    for (const box of ["You show Al Shabim the prototype dart.", "You receive six bronze throwing darts from Al Shabim.",
      "<col=000080>*** Dart Construction *** Congratulations! You can now construct darts.", "You receive a tasty looking pineapple from Al Shabim."]) {
      assert.ok(lines.includes(`ItemStatementDialogue: ${box}`), `${box} ${JSON.stringify(lines)}`);
    }
    assert.equal(has(f, I.BRONZE_DART), 6);
    assert.equal(has(f, I.PROTOTYPE_DART), 0);
    assert.deepEqual([has(f, I.TENTI_PINEAPPLE), has(f, I.TECHNICAL_PLANS)], [1, 0], "it goes in the slot the plans leave");
    assert.equal(h.stage(f), 16);
    await talk(f, shabim);
    assert.equal(has(f, I.BRONZE_DART), 6);
  });
}

test("the slave's trade is talked through before the clothes change hands", async (t) => {
  const desert = [I.DESERT_ROBE, I.DESERT_SHIRT, I.DESERT_BOOTS];
  const f = actor(t, { at: [3301, 3028, 0], stage: 7, items: desert, robes: false });
  const slave = h.spawn(f, SLAVE, [3302, 3028, 0]);
  slave.getMovementCoordinator().setRadius(0);
  h.ticks(f, 2);
  const lines = await talk(f, slave, ["Yes, I'll trade."]);
  assert.ok(lines.some((line) => line.includes("Great! You have the Desert Clothes!")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("I need a desert")), JSON.stringify(lines));
  assert.equal(lines.filter((line) => /^ItemStatementDialogue: The slave gives you /.test(line)).length, 3, JSON.stringify(lines));
  assert.deepEqual(chat(f).filter((line) => line.startsWith("The slave takes")),
    ["robe", "shirt", "boots"].map((clothes) => `The slave takes your desert ${clothes}.`));
  assert.deepEqual([I.SLAVE_ROBE, I.SLAVE_SHIRT, I.SLAVE_BOOTS, ...desert].map((id) => has(f, id)), [1, 1, 1, 0, 0, 0]);
  assert.equal(h.stage(f), 8);
});

test("only the guards at the cave opening ask for a pineapple or take one", async (t) => {
  const f = actor(t, { at: [3282, 3029, 0], stage: 8, items: [I.TENTI_PINEAPPLE] });
  const stand = (tile) => { const npc = h.spawn(f, CAVE_GUARD, tile); npc.getMovementCoordinator().setRadius(0); return npc; };
  const surface = stand([3283, 3029, 0]);
  h.ticks(f, 2);
  const other = await talk(f, surface);
  assert.ok(!other.some((line) => /pineapple/i.test(line)), JSON.stringify(other));
  await itemOnNpc(I.TENTI_PINEAPPLE, surface)(f);
  h.ticks(f, 5);
  assert.equal(h.stage(f), 8);
  assert.equal(has(f, I.TENTI_PINEAPPLE), 1);

  const cave = actor(t, { at: [3278, 9416, 0], stage: 16, items: [I.TENTI_PINEAPPLE] });
  const guard = stand([3279, 9416, 0]);
  h.ticks(cave, 2);
  const shown = await play(cave, itemOnNpc(I.TENTI_PINEAPPLE, guard));
  assert.ok(shown.includes("ItemStatementDialogue: You show the Tenti pineapple to the guard."), JSON.stringify(shown));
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
  h.ticks(started, 16);
  assert.equal(h.stage(started), 9, JSON.stringify(chat(started)));
});
