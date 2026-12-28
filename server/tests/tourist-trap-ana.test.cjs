// Run after `yarn build`: node --test tests/tourist-trap-ana.test.cjs
//
// The Tourist Trap: the cave, the barrel, the mine cart, Ana in her barrel, the lift, the winch and the wooden cart
// (rsprox.com c4d5249a, rev 243, ticks 16521-17141), over real packets with every plugin loaded.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const { h, setup, enter, where, has, writtenAt, saidAt, until, play, LEAVING, letGo, roll, useOnLoc, useOnNpc, clickLoc } = require("./tourist-trap-harness.cjs");
const ObstacleRunner = require("../plugins/skills/agility/ObstacleRunner.Agility");
before(setup);
after(h.teardown);

const BUSY = 12393, ANA_STATE = 2805, WINCH_BARREL = 2808, CART_ANA = 2809;
const WEST = [3279, 9414, 0], AT_CART = [3302, 9417, 0], AT_EAST_CART = [3319, 9431, 0], BY_ANA = [3302, 9465, 0];
const AT_LIFT = [3292, 9424, 0], AT_WINCH = [3280, 3018, 0], AT_CAMP_CART = [3286, 3022, 0], OUTSIDE = [3258, 3029, 0];
const CAVE_IN = [2698, [3281, 9414]], CAVE_OUT = [2699, [3283, 9414]];
const FULL_BARREL = [2680, [3304, 9415]], EMPTY_BARREL = [2681, [3303, 9418]];
const CART = [2684, [3303, 9417]], EAST_CART = [2684, [3318, 9430]];
const ANA_TILE = [3302, 9466, 0], DRIVER_TILE = [3287, 3022, 0];
const LIFT = [18951, [3292, 9423]], WINCH = [18888, [3279, 3017]], SURFACE_BARREL = [18963, [3278, 3017]], CAMP_CART = [2682, [3287, 3023]];
const ANA_BELOW = 6230, BOX = "StatementDialogue";
const GET_IN = "Yes, of course.";
const ROOM_BOX = "You appear in a large open room with what looks like lots of miners working away. This is a very rough looking area, the miners look like they're on their last legs.";
const BACK_BOX = "You appear back in the barrel loading room. A nearby slave looks surprised to see you popping out of the cart.";
const LOADED_BOX = "You carefully place Ana in the barrel into the mine cart. Soon the cart moves out of sight and then it returns.";
const SQUEEZED = /-- You manage to squeeze Ana into the barrel/;
const varbit = (f, id) => f.player.getPacketSender().getVarbit(id);
const enters = (t, stage, at, items = [], more = {}) => enter(t, { stage, at, items, robes: true, login: true, ...more });
const click = (f, [id, at], option = 1) => clickLoc(f, id, at, option);
const idle = (f, ticks) => { for (let i = 0; i < ticks; i++) h.tick(f); };
const sounds = (f, id) => f.calls.filter(({ name, args }) => /Sound/.test(name) && args[0] === id).map(({ tick }) => tick);
const animated = (f, id) => f.animations.filter((entry) => entry.id === id).map(({ tick }) => tick);
const texts = (lines) => lines.map(({ text }) => text);
/** The screen is not left black: every fade the client got is closed or faded back. */
const settled = (f, stage) => {
  letGo(f, `stage ${stage}`);
  assert.equal(h.stage(f), stage);
};

test("the cave: searched, black, and out on the far side each way", async (t) => {
  const f = enters(t, 17, WEST);
  await click(f, CAVE_IN);
  until(f, () => where(f)[0] === 3286);
  idle(f, 5);
  assert.deepEqual(where(f), [3286, 9415, 0]);
  const searched = saidAt(f, "The guards search you thoroughly as you go through the gates.");
  assert.ok(searched > 0 && saidAt(f, "And emerge in a different part of this huge underground complex.") > searched);
  assert.deepEqual([sounds(f, 3215).length, sounds(f, 3219).length], [1, 1]);
  settled(f, 17);
  await click(f, CAVE_OUT);
  until(f, () => where(f)[0] === 3278);
  idle(f, 5);
  assert.ok(saidAt(f, "... and emerge in a different part of this huge underground complex.") > 0);
  settled(f, 17);
});

test("the cave stays shut before the guard has his pineapple", async (t) => {
  const f = enters(t, 16, WEST);
  await click(f, CAVE_IN);
  idle(f, 12);
  assert.ok(where(f)[0] < 3282);
});

test("a barrel: asked in an item box, taken in another, and no second one", async (t) => {
  const f = enters(t, 17, AT_CART);
  await click(f, EMPTY_BARREL, 2);
  const lines = await play(f, ["Yeah, cool!"]);
  const barrel = h.core.ItemIdentifiers.BARREL;
  assert.deepEqual(lines.filter(({ who }) => who !== "menu").map(({ item }) => item), [barrel, barrel]);
  assert.equal(has(f, "BARREL"), 1);
  await click(f, EMPTY_BARREL, 2);
  await play(f);
  assert.equal(has(f, "BARREL"), 1);
  assert.ok(saidAt(f, "You can only manage one of these at a time.") > 0);
});

test("a barrel with a full pack: told so once, and not told it was taken", async (t) => {
  const f = enters(t, 17, AT_CART, Array(28).fill("SPADE"));
  await click(f, EMPTY_BARREL, 2);
  const lines = await play(f, ["Yeah, cool!"]);
  assert.ok(!lines.some(({ text }) => text.startsWith("You take the barrel")));
  assert.equal(f.messages.filter(({ text }) => String(text) === "Not enough space in your inventory.").length, 1);
  assert.equal(has(f, "BARREL"), 0);
});

test("the mine cart: two boxes, the climb in, black, and stage 18 with the first ride; back again too", async (t) => {
  roll(t, 0.9); // the jump lands
  const f = enters(t, 17, AT_CART);
  await click(f, CART, 2);
  const lines = [...await play(f, [GET_IN]), ...await play(f)];
  assert.deepEqual(lines.slice(0, 2).map(({ who, text }) => [who, text]), [
    [BOX, "You search the mine cart..."],
    [BOX, "There may be just enough space to squeeze yourself into the cart. Would you like to try?"],
  ]);
  assert.deepEqual([lines.at(-1).who, lines.at(-1).text], [BOX, ROOM_BOX]);
  assert.equal(animated(f, 5049).length, 1);
  assert.deepEqual(where(f), AT_EAST_CART);
  settled(f, 18);
  await click(f, EAST_CART, 2);
  const back = [...await play(f, [GET_IN]), ...await play(f)];
  assert.equal(back.at(-1).text, BACK_BOX);
  assert.deepEqual(where(f), AT_CART);
  settled(f, 18);
});

test("Ana: into the barrel as her protest is continued, with the shush overhead and stage 19", async (t) => {
  const f = enters(t, 18, BY_ANA, ["BARREL"]);
  const overhead = t.mock.method(f.player, "forceChat");
  await useOnNpc(f, "BARREL", h.spawn(f, ANA_BELOW, ANA_TILE));
  const lines = await play(f);
  assert.match(lines[0].text, /^Hey, what do you think you're doing\?/);
  assert.match(lines[1].text, SQUEEZED);
  assert.deepEqual([lines[0].stage, lines[1].stage, lines.length], [18, 19, 2]);
  assert.deepEqual(overhead.mock.calls.map((call) => call.arguments[0]), ["Shush... It's for your own good!"]);
  assert.deepEqual([has(f, "BARREL"), has(f, "ANA_IN_A_BARREL"), varbit(f, ANA_STATE)], [0, 1, 1]);
});

test("Ana: a barrel dropped before her line is continued leaves her where she is", async (t) => {
  const f = enters(t, 18, BY_ANA, ["BARREL"]);
  await useOnNpc(f, "BARREL", h.spawn(f, ANA_BELOW, ANA_TILE));
  await play(f, [], () => true);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.BARREL, 1);
  const lines = await play(f);
  assert.ok(!lines.some(({ text }) => SQUEEZED.test(text)));
  assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL")], [18, 0]);
});

test("Ana lost: she is back in the mine, and another barrel takes the quest back to her", async (t) => {
  for (const stage of [19, 21, 26]) {
    const f = enters(t, stage, BY_ANA, ["BARREL"]);
    assert.equal(varbit(f, ANA_STATE), 0, `stage ${stage}`);
    await useOnNpc(f, "BARREL", h.spawn(f, ANA_BELOW, ANA_TILE));
    const lines = await play(f);
    assert.match(lines[0].text, /NOT AGAIN!$/);
    assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL"), varbit(f, ANA_STATE)], [19, 1, 1]);
  }
});

test("sending Ana: black, she is gone, and the box", async (t) => {
  const f = enters(t, 19, AT_EAST_CART, ["ANA_IN_A_BARREL"]);
  await useOnLoc(f, "ANA_IN_A_BARREL", ...EAST_CART);
  const lines = await play(f);
  assert.deepEqual(texts(lines), [LOADED_BOX]);
  assert.equal(has(f, "ANA_IN_A_BARREL"), 0);
  settled(f, 20);
});

test("finding Ana: the unloaded barrels have her, the others do not", async (t) => {
  const f = enters(t, 20, AT_CART);
  await click(f, EMPTY_BARREL, 2);
  const lines = await play(f);
  assert.deepEqual(lines.map(({ who, text, stage }) => [who, text, stage]), [
    [BOX, "You search the barrels and find Ana.", 20], ["NPC", "Let me out!", 20],
  ].map(([who, text, stage], i) => [i ? lines[i].who : who, text, stage]));
  assert.ok(saidAt(f, "You pick up Ana in a Barrel.") > 0);
  assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL"), varbit(f, ANA_STATE)], [21, 1, 0]);
});

test("finding Ana with a full inventory: told so, and she can be picked up later", async (t) => {
  const f = enters(t, 20, AT_CART, Array(28).fill("SPADE"));
  await click(f, EMPTY_BARREL, 2);
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL")], [20, 0]);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.SPADE, 1);
  await click(f, EMPTY_BARREL, 2);
  await play(f);
  assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL")], [21, 1]);
});

test("the lift: a click is enough with Ana in hand", async (t) => {
  const f = enters(t, 21, AT_LIFT, ["ANA_IN_A_BARREL"]);
  await click(f, LIFT, 2);
  const [line] = await play(f, [], () => true);
  assert.equal(line.text, "The guard notices the barrel (with Ana in it) that you're carrying.");
});

const LIFT_PICKS = ["Yes please.", "I said you were very gregarious!"];
test("the lift: the guard helps, and takes the barrel with his last line", async (t) => {
  const f = enters(t, 21, AT_LIFT, ["ANA_IN_A_BARREL"]);
  await useOnLoc(f, "ANA_IN_A_BARREL", ...LIFT);
  const lines = await play(f, LIFT_PICKS);
  assert.deepEqual(lines.filter(({ who }) => who === BOX).map(({ text }) => text), [
    "The guard notices the barrel (with Ana in it) that you're carrying.",
    "The guard comes over and helps you. He takes one end of the barrel.",
    "The guard places the barrel carefully on the lift platform.",
  ]);
  assert.equal(lines.at(-1).stage, 21);
  assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL"), varbit(f, ANA_STATE)], [22, 0, 1]);
});

test("the winch: wound for twelve ticks, then the barrel is up, with its box and Ana's voice", async (t) => {
  const f = enters(t, 22, AT_WINCH);
  await click(f, WINCH, 2);
  const lines = await play(f);
  const [wound] = animated(f, 5054);
  assert.equal(saidAt(f, "You try to operate the winch."), wound);
  assert.equal(lines[0].tick - wound, 12);
  assert.deepEqual([lines[0].who, lines[0].stage], [BOX, 23]);
  assert.match(lines[0].text, /^You see a barrel coming to the surface\./);
  assert.equal(lines[1].text, "Get me OUT OF HERE!");
  assert.equal(varbit(f, WINCH_BARREL), 1);
  settled(f, 23);
});

test("the barrel by the winch: Ana is picked up once", async (t) => {
  const f = enters(t, 23, AT_WINCH);
  await click(f, SURFACE_BARREL, 2);
  assert.deepEqual(texts(await play(f)), ["You search the barrel and find Ana.", "Let me out of here, I feel sick!"]);
  assert.ok(saidAt(f, "You pick up Ana in a Barrel.") > 0);
  assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL"), varbit(f, WINCH_BARREL)], [24, 1, 1]);
  await click(f, SURFACE_BARREL, 2);
  assert.deepEqual(await play(f), []);
  assert.equal(has(f, "ANA_IN_A_BARREL"), 1);
});

test("the barrel by the winch, with a full inventory: told so, and Ana stays in it", async (t) => {
  const f = enters(t, 23, AT_WINCH, Array(28).fill("SPADE"));
  await click(f, SURFACE_BARREL, 2);
  await play(f);
  assert.ok(saidAt(f, "You're carrying so many items that you cannot manage Ana as well.") > 0);
  assert.deepEqual([h.stage(f), has(f, "ANA_IN_A_BARREL")], [23, 0]);
});

test("the wooden cart: Ana is loaded three ticks after the player lifts her", async (t) => {
  const f = enters(t, 24, AT_CAMP_CART, ["ANA_IN_A_BARREL"]);
  await useOnLoc(f, "ANA_IN_A_BARREL", ...CAMP_CART);
  const [line] = await play(f);
  assert.equal(line.tick - animated(f, 5050)[0], 3);
  assert.equal(line.who, BOX);
  assert.match(line.text, /^You place Ana \(In the barrel\) carefully on the cart\./);
  assert.deepEqual([has(f, "ANA_IN_A_BARREL"), varbit(f, CART_ANA)], [0, 1]);
  settled(f, 25);
});

const JOKES = ["Nice cart.", "One wagon wheel says to the other, 'I'll see you around'.", "'One good turn deserves another'",
  "Fired... no, shot perhaps!", "In for a penny in for a pound.", "Well, you see, it's like this..."];
const RIOT = [...JOKES, "Prison riot in ten minutes, get your cart out of here!", "You can't leave me here, I'll get killed!"];
const BRIBE = [...JOKES, "There's ten gold in it for you if you leave now - no questions asked.", "A hundred it is!"];
const DRIVER = 4653;
async function driver(f, picks) {
  await h.talk(f, h.spawn(f, DRIVER, DRIVER_TILE));
  return play(f, picks);
}

test("the driver: a riot scares him, his asides are boxes, and the ride leaves with Ana", async (t) => {
  const f = enters(t, 25, AT_CAMP_CART);
  const lines = await driver(f, RIOT);
  assert.equal(lines.at(-1).text, "Oh, right... Okay, you'd better jump in the cart then! Quickly!");
  assert.deepEqual(lines.filter(({ who }) => who === BOX).map(({ text }) => text), [
    "The cart driver seems to be festidiously cleaning his cart. It doesn't look as if he wants to be disturbed.",
    "The cart driver looks around at you and tries to weigh you up.", "He tuts to himself and starts checking the wheels.",
    "He starts checking the steering on the cart.", "The cart driver smiles a bit and then turns to you.",
    "The cart driver laughs at your pun...", "The cart driver seems much happier now.",
    "The cart driver seems visibly shaken...", "The cart driver quickly starts preparing the cart.",
  ]);
  assert.equal(h.stage(f), 25);
  await click(f, CAMP_CART, 2);
  const boarding = await play(f, ["Yes, I'll get on."]);
  assert.deepEqual(boarding.filter(({ who }) => who === BOX).map(({ text }) => text),
    ["There is space on the cart for you get on, would you like to try?", "You decide to climb onto the cart."]);
  const [climbed] = animated(f, 828);
  assert.equal(writtenAt(f, "As soon as you get on the cart, it starts to move. Before too long you are past the gates. You jump off the cart taking Ana with you.") - climbed, 3);
  assert.equal(sounds(f, 3214)[0] - climbed, 6);
  assert.deepEqual([where(f), has(f, "ANA_IN_A_BARREL"), varbit(f, CART_ANA)], [OUTSIDE, 1, 0]);
  settled(f, 26);
});

test("the driver: a bribe costs its hundred coins once he agrees", async (t) => {
  const f = enters(t, 25, AT_CAMP_CART);
  f.player.getInventory().adds(h.core.ItemIdentifiers.COINS, 150);
  await driver(f, BRIBE);
  assert.equal(has(f, "COINS"), 50);
  assert.deepEqual(texts(await driver(f, [])), ["Hurry up, get in the cart or I'll go without you!"]);
  assert.equal(has(f, "COINS"), 50);
});

test("the driver: hurries the player up once he has agreed, and cannot be paid twice", async (t) => {
  const f = enters(t, 25, AT_CAMP_CART, [], { attributes: { "the-tourist-trap:driver-agreed": true } });
  assert.deepEqual(texts(await driver(f, [])), ["Hurry up, get in the cart or I'll go without you!"]);
});

test("the driver: a rescue that lost Ana sends the player back for her", async (t) => {
  const f = enters(t, 26, AT_CAMP_CART, [], { login: false }); // at login she is back in the mine
  assert.deepEqual(texts(await driver(f, [])), ["I should find Ana before attempting to escape again. She must have been caught by the guards."]);
});

test("the cart: no ride before the driver agrees", async (t) => {
  const f = enters(t, 25, AT_CAMP_CART);
  await click(f, CAMP_CART, 2);
  await play(f);
  assert.ok(saidAt(f, "You can see the barrel with Ana in it on the cart already.") > 0);
  assert.equal(h.stage(f), 25);
});

/** Onto the cart with the driver's word given: this returns as the ride starts. */
async function board(f) {
  f.player.setAttribute("the-tourist-trap:driver-agreed", true);
  await click(f, CAMP_CART, 2);
  await play(f, ["Yes, I'll get on."], ({ text }) => text.startsWith("You decide"));
  await h.continueLine(f);
}

test("the ride: a pack that fills on the way leaves the player by the cart, free to ride again", async (t) => {
  const f = enters(t, 25, AT_CAMP_CART);
  await board(f);
  const byCart = where(f);
  h.ticks(f, 2);
  f.player.getInventory().adds(h.core.ItemIdentifiers.SPADE, 28);
  idle(f, 10);
  assert.deepEqual([where(f), has(f, "ANA_IN_A_BARREL"), varbit(f, CART_ANA)], [byCart, 0, 1]);
  settled(f, 25);
  f.player.getInventory().deleteNumber(h.core.ItemIdentifiers.SPADE, 1);
  await board(f);
  idle(f, 10);
  assert.deepEqual([where(f), has(f, "ANA_IN_A_BARREL")], [OUTSIDE, 1]);
  settled(f, 26);
});

test("the ride: whoever logs out on any of its ticks is outside with Ana, or by the cart without her", async (t) => {
  for (let after = 0; after < 8; after++) {
    const f = enters(t, 25, AT_CAMP_CART);
    await board(f);
    const byCart = where(f);
    idle(f, after);
    LEAVING["logs out"](f);
    const out = h.stage(f) === 26;
    assert.deepEqual([where(f), has(f, "ANA_IN_A_BARREL")], out ? [OUTSIDE, 1] : [byCart, 0], `tick ${after}`);
  }
});

/** In a scene: the server's own ones send no `busy`. */
const held = (f) => varbit(f, BUSY) === 1 || ObstacleRunner.isBusy(f.player);
/** Every scripted scene, as [name, stage, tile, items, start]: what it takes to be on its first tick. */
const SCENES = [
  ["the cave", 17, WEST, [], (f) => click(f, CAVE_IN)],
  ["the mine cart", 17, AT_CART, [], async (f) => { await click(f, CART, 2); await play(f, [GET_IN], ({ text }) => text.startsWith("There may be")); await h.continueLine(f); await h.choose(f, GET_IN); }],
  ["sending Ana", 19, AT_EAST_CART, ["ANA_IN_A_BARREL"], (f) => useOnLoc(f, "ANA_IN_A_BARREL", ...EAST_CART)],
  ["the winch", 22, AT_WINCH, [], (f) => click(f, WINCH, 2)],
  ["loading the cart", 24, AT_CAMP_CART, ["ANA_IN_A_BARREL"], (f) => useOnLoc(f, "ANA_IN_A_BARREL", ...CAMP_CART)],
  ["the ride", 25, AT_CAMP_CART, [], board],
];
for (const [name, stage, at, items, start] of SCENES) {
  for (const [how, leave] of Object.entries(LEAVING)) {
    test(`${name}: a player who ${how} on any of its ticks is let go`, async (t) => {
      roll(t, 0.9);
      for (let after = 1; after <= 14; after += 1) {
        const f = enters(t, stage, at, items);
        await start(f);
        until(f, () => held(f) || h.stage(f) !== stage, 12);
        idle(f, after - 1);
        if (!held(f)) break;
        leave(f);
        idle(f, 12);
        letGo(f, `tick ${after}`);
      }
    });
  }
}
