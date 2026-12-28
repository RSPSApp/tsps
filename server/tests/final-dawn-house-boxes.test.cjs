// The Final Dawn: what happens in Janus's house is told in item boxes, and in message boxes when there is nothing to
// show, each with its sound on the same tick: rsprox 232/3128 (a normal world) ticks 974-1151, and 237/1162 (Leagues)
// ticks 8552-8752, which has the same boxes, items and sounds.
// From server/: node --test tests/final-dawn-house-boxes.test.cjs
const assert = require("node:assert/strict");
const { after, before, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const COINS = 995, COINS_5 = 999, BONES = 526, BIG_BONES = 532, COOKED_MEAT = 2142, LOGS = 1511, KNIFE = 946;
const EMPTY_SACK = 5418, PURSE = 30941, EMPTY_PURSE = 30942, SANDY_PURSE = 30943, BLACKJACK = 30944, BRANCH = 30945, BASEMENT_KEY = 30946, ALANS_BONES = 30973;
const VIBIA = 14303, DOG = 14236, JANUS_OUT = 14243;
const WINDOW = 56498, PLANT = 56470, SAND_POT = 56472;
const STREET = [1653, 3093, 0], HALL = [1650, 3093, 0], TOP = [1648, 3097, 2];
const OPEN = "You open the coin purse and find a few coins inside.";
const NO_COINS = "You open the coin purse, but there is nothing inside.";
const FILL = "You fill the coin purse with sand from the plant pot.";
const CUT = "You cut a dead branch from the plant.";
const BIND = "You bind the sand-filled purse to the end of the springy branch, creating a makeshift blackjack.";
const SAND = "This plant pot has been filled with sand.";
const DEAD = "This plant doesn't seem to be quite as healthy as the others. It has a few dead branches sprouting from it.";
const FORCED = "You manage to force open the window cover. Inside the room you see a dog roaming around.";

before(async () => {
  h.key = "the_final_dawn";
  await h.setup([[1648, 3096]], { definitions: true });
});
after(() => h.teardown());

const has = (f, id) => f.player.getInventory().getAmount(id);
const slotOf = (f, id) => f.player.getInventory().getItems().findIndex((item) => item?.getId() === id);
const own = (f, id) => [...h.core.World.getNpcs()].find((npc) => npc?.getId() === id && npc.getOwner?.() === f.player);

function actor(t, stage, at, items = [], attributes = {}) {
  const f = h.actor(t, { stage, at, items, attributes, done: ["the_heart_of_darkness", "perilous_moons"] });
  h.PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  h.ticks(f, 3);
  return f;
}
/** The box on screen as the client was sent it: its kind, the item drawn, the words, and the sounds of its tick. */
function box(f) {
  const line = h.shown(f);
  if (!line) return null;
  const { tick } = f.said.at(-1);
  const sent = f.calls.filter((call) => call.tick === tick);
  const item = sent.findLast((call) => call.name === "sendItemOnInterfaces" && call.args[0] === ((193 << 16) | 1));
  return { kind: line.who, item: item?.args[1] ?? null, text: line.text,
    sounds: sent.filter((call) => call.name === "sendSoundEffect").map((call) => call.args[0]) };
}
const soundsOf = (f) => f.calls.filter((call) => call.name === "sendSoundEffect").map((call) => [call.tick, call.args[0], call.args[2]]);
const FORCE = { type: "object_option", id: WINDOW, x: 1652, y: 3093, clickType: 1 };
const item = (id, text, ...sounds) => ({ kind: "ItemStatementDialogue", item: id, text, sounds });
const statement = (text) => ({ kind: "StatementDialogue", item: null, text, sounds: [] });
/** One box: Continue closes it, and its words were not also sent as a game message. */
async function only(f, expected) {
  assert.deepEqual(box(f), expected);
  assert.deepEqual(f.messages.filter((message) => message.text === expected.text && message.type === undefined), []);
  await h.continueLine(f);
  assert.equal(h.shown(f), null);
}
async function shows(f, packet, expected) {
  await h.dispatch(f, packet);
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  await only(f, expected);
}
const emptyPurse = (f) => ({ type: "inventory_action", itemId: SANDY_PURSE, slot: slotOf(f, SANDY_PURSE), widgetId: 149 << 16, option: "Empty" });
const openPurse = (f) => ({ type: "inventory_action", itemId: PURSE, slot: slotOf(f, PURSE), widgetId: 149 << 16, option: "Open" });
/** The item's own Destroy, answered Yes. */
async function destroy(f, id) {
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: 7, opId: 7, slot: slotOf(f, id), itemId: id, option: "Destroy" });
  await h.dispatch(f, { type: "dialogue_continue", widgetId: 584 << 16, childIndex: 1 });
  h.tick(f);
  assert.equal(has(f, id), 0, "destroyed");
}
const useOnObject = (f, id, objectId, [x, y]) => ({ type: "item_on_object", itemId: id, slot: slotOf(f, id), widgetId: 149 << 16, objectId, x, y });

test("the window's cover is forced open in a message box", async (t) => {
  const f = actor(t, 14, STREET);
  await shows(f, FORCE, statement(FORCED));
  assert.equal(h.stage(f), 15);
  // The arm and its sound (10 client cycles late) come a tick before the box (3128 ticks 973-974).
  const shown = f.said.at(-1).tick;
  assert.deepEqual(f.animations, [{ tick: shown - 1, id: 3685 }]);
  assert.deepEqual(soundsOf(f), [[shown - 1, 2097, 10]]);
});

test("the window stays shut for a player who is gone before the box", async (t) => {
  const f = actor(t, 14, STREET);
  await h.dispatch(f, FORCE);
  for (let i = 0; i < 15 && !f.animations.length; i++) h.tick(f);
  assert.equal(h.shown(f), null);
  f.player.moveTo(new h.core.Location(3222, 3218, 0));
  h.ticks(f, 3);
  assert.deepEqual([h.shown(f), h.stage(f)], [null, 14]);
});

for (const [treat, id] of [["bones", BONES], ["big bones", BIG_BONES], ["cooked meat", COOKED_MEAT]]) {
  test(`the dog takes the ${treat}, shown in the box`, async (t) => {
    const f = actor(t, 16, HALL, [id]);
    const dog = own(f, DOG) ?? h.spawn(f, DOG, [1651, 3093, 0]);
    await shows(f, { type: "item_on_npc", itemId: id, slot: slotOf(f, id), widgetId: 149 << 16, targetIndex: dog.getIndex() },
      item(id, `The dog takes the ${treat}. He quickly calms down and gives your hand a little lick.`));
    assert.deepEqual([has(f, id), h.stage(f)], [0, 17]);
  });
}

test("Alan's bones are shown in their own box", async (t) => {
  const f = actor(t, 16, HALL, [ALANS_BONES]);
  const dog = own(f, DOG) ?? h.spawn(f, DOG, [1651, 3093, 0]);
  await h.dispatch(f, { type: "item_on_npc", itemId: ALANS_BONES, slot: 0, widgetId: 149 << 16, targetIndex: dog.getIndex() });
  for (let i = 0; i < 15 && !h.shown(f); i++) h.tick(f);
  assert.equal(box(f)?.item, ALANS_BONES);
  assert.match(box(f).text, /^The dog takes Alan's bones\./);
});

test("opening the coin purse shows and gives its five coins", async (t) => {
  const f = actor(t, 19, TOP, [PURSE]);
  await shows(f, openPurse(f), item(COINS_5, OPEN, 10473));
  assert.deepEqual([has(f, PURSE), has(f, EMPTY_PURSE), has(f, COINS), h.stage(f)], [0, 1, 5, 20]);
});

test("with no room the purse's coins fall at the player's feet; with a stack of coins they join it", async (t) => {
  const full = actor(t, 19, TOP, [PURSE, ...Array(27).fill(LOGS)]);
  await shows(full, openPurse(full), item(COINS_5, OPEN, 10473));
  assert.deepEqual([has(full, EMPTY_PURSE), has(full, COINS)], [1, 0]);
  const dropped = h.PM.createApi("HouseBoxes").getItemOnGroundManager().ownedBy(full.player.getUsername())
    .filter((ground) => ground.getItem().getId() === COINS);
  assert.deepEqual(dropped.map((ground) => [ground.getItem().getAmount(), ground.getPosition().getX(), ground.getPosition().getY(), ground.getPosition().getZ()]), [[5, ...TOP]]);
  const stacked = actor(t, 19, TOP, [PURSE, COINS, ...Array(26).fill(LOGS)]);
  await shows(stacked, openPurse(stacked), item(COINS_5, OPEN, 10473));
  assert.equal(has(stacked, COINS), 6);
});

test("a purse taken again for a destroyed one opens empty: its coins are paid once, at every stage it is laid again", async (t) => {
  const f = actor(t, 19, [1650, 3095, 1]);
  const lying = () => h.PM.createApi("HouseBoxes").getItemOnGroundManager().ownedBy(f.player.getUsername())
    .filter((ground) => ground.getItem().getId() === PURSE && !ground.isPendingRemoval()).length;
  const take = async () => {
    await h.dispatch(f, { type: "ground_item_action", itemId: PURSE, x: 1649, y: 3096, option: "Take" });
    for (let i = 0; i < 20 && !has(f, PURSE); i++) h.tick(f);
    assert.equal(has(f, PURSE), 1, "taken");
  };
  await take();
  await destroy(f, PURSE);
  await take();
  await shows(f, openPurse(f), item(COINS_5, OPEN, 10473)); // destroyed unopened, so the coins were never paid
  assert.deepEqual([has(f, COINS), h.stage(f)], [5, 20]);
  for (const stage of [20, 21, 22]) {
    h.quest().setStage(f.player, stage);
    await destroy(f, EMPTY_PURSE);
    assert.equal(lying(), 1, "laid again at once");
    await take();
    await shows(f, openPurse(f), item(EMPTY_PURSE, NO_COINS));
    assert.deepEqual([has(f, PURSE), has(f, EMPTY_PURSE), has(f, COINS), h.stage(f)], [0, 1, 5, stage]);
  }
});

test("emptying the sandy purse shows the empty one", async (t) => {
  const f = actor(t, 21, TOP, [SANDY_PURSE]);
  await shows(f, emptyPurse(f), item(EMPTY_PURSE, "You empty the sand from the coin purse."));
  assert.deepEqual([has(f, SANDY_PURSE), has(f, EMPTY_PURSE), has(f, COINS)], [0, 1, 0]);
});

test("the pot and the plant are inspected in message boxes; the sand, the branch and the blackjack in item boxes with their sounds", async (t) => {
  const f = actor(t, 20, TOP, [EMPTY_PURSE, KNIFE]);
  const pot = [1645, 3098], plant = [1650, 3095];
  await shows(f, { type: "object_option", id: SAND_POT, x: pot[0], y: pot[1], clickType: 1 }, statement(SAND));
  await shows(f, useOnObject(f, EMPTY_PURSE, SAND_POT, pot), item(SANDY_PURSE, FILL, 2584));
  await shows(f, { type: "object_option", id: PLANT, x: plant[0], y: plant[1], clickType: 1 }, statement(DEAD));
  await shows(f, useOnObject(f, KNIFE, PLANT, plant), item(BRANCH, CUT, 10468));
  await shows(f, { type: "inventory_use_on", itemId: BRANCH, slot: slotOf(f, BRANCH), target: { kind: "inventory", slot: slotOf(f, SANDY_PURSE) } },
    item(BLACKJACK, BIND, 3769));
  assert.deepEqual([SANDY_PURSE, BRANCH, BLACKJACK].map((id) => has(f, id)), [0, 0, 1]);
  assert.equal(h.stage(f), 22);
});

/** Talks to Vibia and returns the item boxes of the talk, up to `last`. */
async function shownToVibia(f, last) {
  const boxes = [];
  await h.talk(f, own(f, VIBIA));
  for (let i = 0; i < 20 && h.shown(f) && h.shown(f).text !== last; i++) {
    if (h.shown(f).who === "ItemStatementDialogue") boxes.push(box(f));
    await h.continueLine(f);
  }
  return boxes;
}

test("the sack and the blackjack are shown to Vibia in item boxes", async (t) => {
  const f = actor(t, 22, HALL, [EMPTY_SACK, BLACKJACK]);
  assert.deepEqual(await shownToVibia(f, "I think we have everything we need now."),
    [item(EMPTY_SACK, "You give the sack to Captain Vibia."), item(BLACKJACK, "You show the makeshift blackjack to Captain Vibia.")]);
  assert.deepEqual([has(f, EMPTY_SACK), has(f, BLACKJACK)], [0, 1]);
});

test("the branch alone is shown to her in one too", async (t) => {
  const f = actor(t, 22, HALL, [BRANCH]);
  assert.deepEqual(await shownToVibia(f), [item(BRANCH, "You show the branch to Captain Vibia.")]);
  assert.equal(has(f, BRANCH), 1);
});

test("searching Janus shows the basement key", async (t) => {
  const f = actor(t, 23, [1648, 3093, 0], [], { "quest.the_final_dawn.bits": 1 << 2 }); // Janus is caught
  const janus = own(f, JANUS_OUT);
  assert.ok(janus, "Janus lies in the hall");
  await h.talk(f, janus);
  assert.deepEqual(box(f), item(BASEMENT_KEY, "You search Janus and find a key to the basement."));
  assert.deepEqual(f.animations.slice(-1), [{ tick: f.said.at(-1).tick - 1, id: 827 }], "the player bends down a tick before (3128 ticks 1151-1152)");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.text, "I've found the basement key.");
});
