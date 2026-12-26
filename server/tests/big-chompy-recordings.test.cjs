// Run after `yarn build`: node --test tests/big-chompy-recordings.test.cjs
//
// Big Chompy Bird Hunting against its public recordings (docs/quests/big-chompy-bird-hunting/README.md, "Public
// recordings", which lists them with their ticks). Real packets, plugins, cache and map; each tick runs as World.process does.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

const RANTZ = 1470;
const RANTZ_AT = [2630, 2980, 0], BY_RANTZ = [2630, 2981, 0];
const SCROLL_MODEL = (153 << 16) | 5;
let core, I;

before(async () => {
  h.key = "big_chompy_bird_hunting";
  await h.setup([[2630, 2980], [2636, 2966], [2600, 2965]], { definitions: true });
  ({ core } = h);
  I = core.ItemIdentifiers;
});
after(() => h.teardown());

function actor(t, { stage = 0, items = [], at = BY_RANTZ } = {}) {
  const f = h.actor(t, { stage, at, done: [] });
  for (const [id, count] of items) f.player.getInventory().add(new core.Item(id, count), false);
  return f;
}
const amount = (f, id) => f.player.getInventory().getAmount(id);

/** Every call of these packet methods, with the tick it was made on. */
function sent(f, ...names) {
  const calls = [], sender = f.player.getPacketSender();
  for (const name of names) {
    const send = sender[name].bind(sender);
    sender[name] = (...args) => { calls.push({ tick: f.tick, name, args }); return send(...args); };
  }
  return calls;
}

test("the reward scroll: the bow's size and place, and the jingle", async (t) => {
  const f = actor(t, { stage: 60, items: [[I.SEASONED_CHOMPY, 1]] });
  const calls = sent(f, "sendJingle", "sendInterfacePosition");
  await h.converse(f, () => h.talk(f, h.spawn(f, RANTZ, RANTZ_AT)));
  assert.equal(h.stage(f), 65);
  assert.deepEqual(calls.map(({ name, args }) => [name, ...args]).filter(([name, uid]) => name === "sendJingle" || uid === SCROLL_MODEL),
    [["sendJingle", 154, 5869], ["sendInterfacePosition", SCROLL_MODEL, 78, 128]]);
  assert.deepEqual(f.calls.filter(({ name, args }) => name === "sendItemOnInterfaces" && args[0] === SCROLL_MODEL)
    .map(({ args }) => args.slice(1)), [[I.OGRE_BOW, 400]]);
});

const npcs = (f, id) => [...core.World.getNpcs()].filter((npc) => npc?.getId?.() === id && npc.getOwner?.() === f.player);
const BAIT = [2636, 2966, 0], AWAY = [2630, 2976, 0];
const lines = (f) => f.messages.map(({ tick, text }) => [tick, String(text)]);

/** The inventory op the cache names `option` on `itemId`, as the client sends it. */
async function itemOp(f, itemId, option) {
  const { ItemActionPacketListener } = require("../dist/net/packet/impl/ItemActionPacketListener");
  const at = f.player.getInventory().getItems().findIndex((item) => item?.getId?.() === itemId);
  const op = [2, 3, 4, 5, 6, 7].find((n) => ItemActionPacketListener.resolveInventoryWidgetAction(itemId, n)?.option === option);
  await h.dispatch(f, { type: "widget_action", widgetId: 149 << 16, groupId: 149, childId: 0, buttonNum: op, slot: at, itemId });
}

/** A toad dropped on the clearing at stage 25, and the bird its `roll`th try calls down. */
async function lure(t, roll = 1) {
  const f = actor(t, { stage: 25, items: [[I.BLOATED_TOAD, 1]], at: BAIT });
  h.spawn(f, RANTZ, RANTZ_AT);
  let chance = 0.99;
  t.mock.method(Math, "random", () => chance);
  await itemOp(f, I.BLOATED_TOAD, "Drop");
  f.player.moveTo(new core.Location(...AWAY));
  const [toad] = npcs(f, core.NpcIdentifiers.BLOATED_TOAD);
  assert.ok(toad, "the bait is down");
  h.ticks(f, 25 * roll - 5);
  chance = 0.01;
  for (let i = 0; i < 8 && !npcs(f, core.NpcIdentifiers.CHOMPY_BIRD).length; i++) h.tick(f);
  const [bird] = npcs(f, core.NpcIdentifiers.CHOMPY_BIRD);
  assert.ok(bird, "a bird landed");
  return { f, bird, toad, landed: f.tick };
}

const SHOOTS = "Rantz: Hey, dere's da chompy, I's gonna shoot it.", MISSES = "Rantz keeps missing the chompy bird...";

/**
 * The ticks after the landing of each stage, of Rantz's two lines and of the bait going. The bird is beside its bait from
 * tick `arrives` on (the harness moves no NPCs), and three tiles off until then.
 */
function demonstration({ f, bird, toad, landed }, arrives) {
  const at = {};
  bird.moveTo(new core.Location(2636, 2963, 0));
  for (let i = 1; i <= 40 && at[40] === undefined; i++) {
    if (i === arrives) bird.moveTo(new core.Location(2636, 2965, 0));
    h.tick(f);
    at[h.stage(f)] ??= i;
    if (!toad.isRegistered()) at.gone ??= i;
  }
  for (const [tick, text] of lines(f)) if (text === SHOOTS || text === MISSES) at[text === SHOOTS ? "shoots" : "misses"] = tick - landed;
  return at;
}

for (const [arrives, eaten] of [[1, "before the quest is at 35"], [12, "before he shoots"]]) {
  test(`a bird that eats its bait ${eaten} doesn't cut Rantz's show short: 35 at +11, his lines at +17 and +22, 40 with the miss`, async (t) => {
    const at = demonstration(await lure(t), arrives);
    assert.ok(arrives === 1 ? at.gone < 11 : at.gone > 11 && at.gone < 22, `eaten at +${at.gone}`);
    assert.deepEqual([at[35], at.shoots, at.misses, at[40]], [11, 17, 22, 22]);
  });
}

test("a bird still eating eleven ticks after it landed: 35 the tick after the bait goes, and the rest as far apart as ever", async (t) => {
  const at = demonstration(await lure(t), 7);
  assert.ok(at.gone > 11 && at.gone < 16, `eaten at +${at.gone}`);
  assert.deepEqual([at[35], at.shoots, at.misses, at[40]], [1, 7, 12, 12].map((n) => at.gone + n));
});

test("a bait that bursts as the bird lands: the show goes on and ends with the miss", async (t) => {
  const at = demonstration(await lure(t, 4));
  assert.ok(at.gone <= 1);
  assert.deepEqual([at[35], at.shoots, at.misses, at[40]], [11, 17, 22, 22]);
});

for (const [tiles, lands] of [[15, 121], [14, 116], [12, 106]]) {
  test(`Rantz's arrow over ${tiles} tiles: from client cycle 41 to ${lands}`, async (t) => {
    const { f, bird } = await lure(t);
    const flights = sent(f, "sendProjectile");
    for (let i = 1; i <= 19; i++) {
      bird.moveTo(new core.Location(RANTZ_AT[0], RANTZ_AT[1] - tiles, 0));
      h.tick(f);
    }
    assert.deepEqual(flights.map(({ args }) => [args[4], args[8], args[3]]), [[242, 41, lands]]);
  });
}

test("a toad being eaten croaks aloud (sound 1458) as it says so", async (t) => {
  const { f, bird, toad } = await lure(t);
  const played = [], play = core.Sounds.playAreaSound;
  t.mock.method(core.Sounds, "playAreaSound", (sound) => { played.push([f.tick, sound.soundId, sound.radius]); return play.call(core.Sounds, sound); });
  let croaked;
  const speak = toad.forceChat.bind(toad);
  toad.forceChat = (text) => { croaked = f.tick; return speak(text); };
  bird.moveTo(new core.Location(2636, 2965, 0));
  h.ticks(f, 12);
  assert.ok(croaked);
  assert.deepEqual(played.filter(([, id]) => id === 1458), [[croaked, 1458, 5]]);
});

test("a bait still down when Rantz misses doesn't hold the quest back", async (t) => {
  const at = demonstration(await lure(t), 20);
  assert.equal(at.gone, undefined);
  assert.deepEqual([at[35], at.shoots, at.misses, at[40]], [11, 17, 22, 22]);
});

const BUBBLES = [2601, 2967], BY_BUBBLES = [2602, 2967, 0];
const COLLECTS = "You collect some gas from the swamp.";

async function useOnBubbles(f, itemId) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId?.() === itemId);
  await h.dispatch(f, { type: "item_on_object", objectId: core.ObjectIdentifiers.SWAMP_BUBBLES, x: BUBBLES[0], y: BUBBLES[1],
    itemId, slot, widgetId: core.Inventory.INTERFACE_ID });
}

test("bellows used on swamp bubbles fill the tick after, with Suck's line, animation, graphic and sound", async (t) => {
  for (const id of [I.OGRE_BELLOWS, I.OGRE_BELLOWS_1_, I.OGRE_BELLOWS_2_]) {
    const f = actor(t, { stage: 20, items: [[id, 1]], at: BY_BUBBLES });
    const sounds = sent(f, "sendSound", "sendTypedMessage"), graphics = [];
    const draw = f.player.performGraphic.bind(f.player);
    f.player.performGraphic = (graphic) => { graphics.push([graphic.getId(), graphic.getDelay(), graphic.getHeight()]); return draw(graphic); };
    await useOnBubbles(f, id);
    const used = f.tick;
    for (let i = 0; i < 3 && !amount(f, I.OGRE_BELLOWS_3_); i++) h.tick(f);
    assert.deepEqual([amount(f, id), amount(f, I.OGRE_BELLOWS_3_)], [0, 1]);
    assert.ok(f.tick - used <= 1);
    assert.deepEqual(sounds.map(({ name, args }) => [name, ...args]), [["sendTypedMessage", core.ChatType.SPAM, COLLECTS], ["sendSound", 1454, 255, 30]]);
    assert.deepEqual(f.animations.map(({ id: animation }) => animation), [1026]);
    assert.deepEqual(graphics, [[241, 30, 64]]);
  }
});

test("Suck clicked tick after tick fills one pair the tick after the last click (local 1003234 ticks 488-500)", async (t) => {
  const run = async (clicks, until) => {
    const f = actor(t, { stage: 20, items: [[I.OGRE_BELLOWS, 1], [I.OGRE_BELLOWS, 1], [I.OGRE_BELLOWS, 1]], at: BY_BUBBLES });
    for (let i = 0; i < 10 && f.player.busy(); i++) h.tick(f); // the login
    const collected = sent(f, "sendTypedMessage"), start = f.tick;
    for (let at = 487; at <= until; at++) {
      if (clicks.includes(at)) {
        // Left for the tick to read, after its tasks, as a client's click is.
        f.connection.inject([{ type: "object_option", id: core.ObjectIdentifiers.SWAMP_BUBBLES, x: BUBBLES[0], y: BUBBLES[1], clickType: 1 }]);
        await f.connection.idle();
      }
      h.tick(f);
    }
    return collected.filter(({ args }) => args[1] === COLLECTS).map(({ tick }) => tick - start + 486);
  };
  // The player turns to the bubbles for the last click, sent at 498, on 499.
  assert.deepEqual(await run([487, 491, 492, 493, 494, 499], 515), [488, 495, 500]);
  assert.deepEqual(await run([487], 515), [488, 493, 498], "one click: ours, 5 ticks apart");
  assert.deepEqual(await run([487, 488, 489, 490, 491, 492], 493), [493], "clicks every tick never fill one each");
});

test("View equipment stats clicked between two fills opens and ends them", async (t) => {
  const f = actor(t, { stage: 20, items: [[I.OGRE_BELLOWS, 1], [I.OGRE_BELLOWS, 1], [I.OGRE_BELLOWS, 1]], at: BY_BUBBLES });
  await h.dispatch(f, { type: "object_option", id: core.ObjectIdentifiers.SWAMP_BUBBLES, x: BUBBLES[0], y: BUBBLES[1], clickType: 1 });
  h.ticks(f, 2);
  assert.equal(amount(f, I.OGRE_BELLOWS_3_), 1);
  const stops = [], stop = f.player.stopAction.bind(f.player);
  f.player.stopAction = () => { stops.push(f.tick); return stop(); };
  f.connection.inject([{ type: "widget_action", widgetId: (387 << 16) | 1, groupId: 387, childId: 1, buttonNum: 1, simple: true }]);
  await f.connection.idle();
  h.tick(f);
  assert.deepEqual(stops, [f.tick], "the button works at once");
  assert.equal(f.player.getInterfaceId(), 84, "the equipment stats screen");
  h.ticks(f, 12);
  assert.equal(amount(f, I.OGRE_BELLOWS_3_), 1);
});

for (const [what, leave] of [["bellows that leave the pack", (f) => f.player.getInventory().deleteNumber(I.OGRE_BELLOWS, 1)],
  ["a player who is moved away", (f) => f.player.moveTo(new core.Location(...AWAY))]]) {
  test(`${what} before the bubbles fill them: nothing is filled`, async (t) => {
    const f = actor(t, { stage: 20, items: [[I.OGRE_BELLOWS, 1]], at: BY_BUBBLES });
    await useOnBubbles(f, I.OGRE_BELLOWS);
    assert.equal(amount(f, I.OGRE_BELLOWS_3_), 0);
    leave(f);
    h.ticks(f, 3);
    assert.equal(amount(f, I.OGRE_BELLOWS_3_), 0);
    assert.ok(!lines(f).some(([, text]) => text === COLLECTS));
  });
}

// The rule is the Wiki's (Bloated toad, Changes, 25 February 2016); the refusal's words are ours.
test("a player in combat can't inflate a toad, by its option or with the bellows, and can once the fight is over", async (t) => {
  const REFUSAL = "You can't inflate a toad while in combat.";
  for (const use of ["inflate", "bellows"]) {
    const f = actor(t, { stage: 20, items: [[I.OGRE_BELLOWS_3_, 1]], at: [2597, 2962, 0] });
    const toad = h.spawn(f, core.NpcIdentifiers.SWAMP_TOAD, [2596, 2962, 0]);
    const enemy = h.spawn(f, core.NpcIdentifiers.GOBLIN, [2598, 2962, 0]);
    const click = () => h.dispatch(f, use === "inflate" ? { type: "npc_option", index: toad.getIndex(), clickType: 1 }
      : { type: "item_on_npc", targetIndex: toad.getIndex(), itemId: I.OGRE_BELLOWS_3_, slot: 0, widgetId: core.Inventory.INTERFACE_ID });
    f.player.getCombat().setUnderAttack(enemy);
    await click();
    h.ticks(f, 6);
    assert.equal(lines(f).filter(([, text]) => text === REFUSAL).length, 1);
    assert.deepEqual([amount(f, I.BLOATED_TOAD), amount(f, I.OGRE_BELLOWS_3_), toad.isRegistered()], [0, 1, true]);
    f.player.getCombat().setUnderAttack(null);
    await click();
    h.ticks(f, 6);
    assert.deepEqual([amount(f, I.BLOATED_TOAD), amount(f, I.OGRE_BELLOWS_2_), toad.isRegistered()], [1, 1, false]);
  }
});

const TILE = (l) => [l.getX(), l.getY(), l.getZ()];

test("a toad put down: the next tick the player walks a tile west off it and the quest is at 30", async (t) => {
  const f = actor(t, { stage: 25, items: [[I.BLOATED_TOAD, 2]], at: BAIT });
  t.mock.method(Math, "random", () => 0.99);
  await itemOp(f, I.BLOATED_TOAD, "Drop");
  const [toad] = npcs(f, core.NpcIdentifiers.BLOATED_TOAD);
  assert.deepEqual([h.stage(f), TILE(f.player.getLocation()), TILE(toad.getLocation())], [25, BAIT, BAIT]);
  h.tick(f);
  assert.deepEqual([h.stage(f), TILE(f.player.getLocation())], [30, [BAIT[0] - 1, BAIT[1], 0]]);
  // The second toad, on the new tile.
  await itemOp(f, I.BLOATED_TOAD, "Drop");
  h.tick(f);
  assert.deepEqual([h.stage(f), TILE(f.player.getLocation())], [30, [BAIT[0] - 2, BAIT[1], 0]]);
});

test("a player moved away in that tick stays where they are, and the quest still moves on", async (t) => {
  const f = actor(t, { stage: 25, items: [[I.BLOATED_TOAD, 1]], at: BAIT });
  t.mock.method(Math, "random", () => 0.99);
  await itemOp(f, I.BLOATED_TOAD, "Drop");
  f.player.moveTo(new core.Location(...AWAY));
  h.ticks(f, 2);
  assert.deepEqual([h.stage(f), TILE(f.player.getLocation())], [30, AWAY]);
});

for (const roll of [1, 2, 3, 4]) {
  test(`the bait's try ${roll} calls the bird ${25 * roll - 1} ticks after it is placed`, async (t) => {
    const f = actor(t, { stage: 45, items: [[I.BLOATED_TOAD, 1]], at: BAIT });
    let chance = 0.99;
    t.mock.method(Math, "random", () => chance);
    await itemOp(f, I.BLOATED_TOAD, "Drop");
    h.ticks(f, 25 * roll - 2);
    chance = 0;
    assert.equal(npcs(f, core.NpcIdentifiers.CHOMPY_BIRD).length, 0);
    h.tick(f);
    assert.equal(npcs(f, core.NpcIdentifiers.CHOMPY_BIRD).length, 1);
  });
}

test("an ignored bait bursts 99 ticks after it is placed, the toad goes a tick later, and a player beside it is told in spam", async (t) => {
  const f = actor(t, { stage: 25, items: [[I.BLOATED_TOAD, 1]], at: BAIT });
  t.mock.method(Math, "random", () => 0.99);
  const said = sent(f, "sendTypedMessage");
  await itemOp(f, I.BLOATED_TOAD, "Drop");
  const down = f.tick, [toad] = npcs(f, core.NpcIdentifiers.BLOATED_TOAD);
  const burst = () => f.calls.filter(({ name }) => name === "sendGraphic").map(({ tick }) => tick - down);
  h.ticks(f, 98);
  assert.deepEqual(burst(), []);
  h.tick(f);
  assert.deepEqual([burst(), toad.isRegistered()], [[99], true]);
  assert.deepEqual(said.filter(({ args }) => String(args[1]).includes("exploding toad")).map(({ args }) => args),
    [[core.ChatType.SPAM, "You're hit by bits of exploding toad!"]]);
  h.tick(f);
  assert.equal(toad.isRegistered(), false);
});

test("the clearing's arrow goes after 50 ticks, but not before a talk open by then has closed", async (t) => {
  const HINT = 14192;
  const shown = (f) => f.player.getPacketSender().getVarbit(HINT);
  for (const talking of [false, true]) {
    const f = actor(t, { stage: 25 });
    const rantz = h.spawn(f, RANTZ, RANTZ_AT);
    await h.talk(f, rantz);
    await h.continueLine(f);
    const drawn = f.tick;
    assert.equal(shown(f), 7);
    while (h.shown(f)) await h.continueLine(f);
    if (talking) await h.talk(f, rantz);
    h.ticks(f, drawn + 49 - f.tick);
    assert.equal(shown(f), 7);
    h.tick(f);
    assert.equal(shown(f), talking ? 7 : 0);
    if (!talking) continue;
    h.ticks(f, 5);
    assert.equal(shown(f), 7);
    // Walking away closes the chat.
    f.player.getPacketSender().sendInterfaceRemoval();
    h.ticks(f, 1);
    assert.equal(shown(f), 0);
  }
});

// No public recording shows this talk; the price and its range are the Wiki transcript's (its Ogre bow page says 500-550).
test("a lost bow: Rantz names a price from 500 to 549 and takes that many coins", async (t) => {
  for (const [roll, price] of [[0, 500], [0.5, 525], [0.999, 549]]) {
    for (const coins of [price, price - 1]) {
      const f = actor(t, { stage: 45, items: [[I.COINS, coins]] });
      const rantz = h.spawn(f, RANTZ, RANTZ_AT);
      const random = t.mock.method(Math, "random", () => roll);
      const said = await h.converse(f, () => h.talk(f, rantz), ["Yes, I'll buy the bow."]);
      random.mock.restore();
      assert.ok(said.includes(`Rantz: Mee's has, but is not for freeness, dis one cost ${price} of da gold coinses. Does you wants it?`), said[1]);
      const bought = coins === price;
      assert.deepEqual([amount(f, I.OGRE_BOW), amount(f, I.COINS)], bought ? [1, 0] : [0, coins]);
      assert.equal(said.includes("Rantz: Hey you don't got da coins...come back when you have."), !bought);
    }
  }
});

/** Ticks with the bird's own walking, which the harness leaves out; its tile, words and the distance to the player each tick. */
function watch(f, bird, ticks) {
  const said = [], seen = [];
  const speak = bird.forceChat.bind(bird);
  bird.forceChat = (text) => { said.push(text); return speak(text); };
  for (let i = 1; i <= ticks; i++) {
    said.length = 0;
    h.tick(f);
    if (bird.isRegistered()) bird.process();
    const at = bird.getLocation(), me = f.player.getLocation();
    seen.push({ i, said: said.join("|"), away: Math.max(Math.abs(at.getX() - me.getX()), Math.abs(at.getY() - me.getY())) });
  }
  return seen;
}

test("a bird that comes within two tiles of its hunter screeches, backs off, and then eats its bait", async (t) => {
  const scene = await lure(t);
  const { f, bird, toad } = scene;
  const sounds = sent(f, "sendSound");
  f.player.moveTo(new core.Location(2635, 2966, 0));
  bird.setLocation(new core.Location(2636, 2961, 0));
  const seen = watch(f, bird, 40);
  const screech = seen.findIndex(({ said }) => said === "Screech!");
  assert.equal(seen[screech].away, 2);
  assert.equal(seen[screech + 1].away, 3);
  assert.equal(sounds.filter(({ args }) => args[0] === 1448).length, 1);
  assert.equal(seen.filter(({ said }) => said === "Screech!").length, 1, "once in its visit");
  assert.ok(seen.findIndex(({ said }) => said === "Sqwark!") > screech + 1);
  assert.equal(toad.isRegistered(), false);
});

test("a bird whose hunter stands off goes straight to its bait", async (t) => {
  const { f, bird } = await lure(t);
  bird.setLocation(new core.Location(2636, 2961, 0));
  const said = watch(f, bird, 20).map((tick) => tick.said).filter(Boolean);
  assert.deepEqual(said, ["Sqwark!", "Gobble!"]);
});

test("a bird left alone flies off 106 ticks after it landed and is gone three ticks later", async (t) => {
  const f = actor(t, { stage: 45, items: [[I.BLOATED_TOAD, 1]], at: BAIT });
  t.mock.method(Math, "random", () => 0);
  await itemOp(f, I.BLOATED_TOAD, "Drop");
  f.player.moveTo(new core.Location(...AWAY));
  h.ticks(f, 24);
  const [bird] = npcs(f, core.NpcIdentifiers.CHOMPY_BIRD);
  const seen = watch(f, bird, 108);
  assert.deepEqual(seen.filter(({ said }) => said === "Rawk!").map(({ i }) => i), [106]);
  assert.equal(bird.isRegistered(), true);
  h.tick(f);
  assert.equal(bird.isRegistered(), false);
});

test("a bird that comes near its hunter as it lands screeches the next tick, facing them until it turns back", async (t) => {
  const { f, bird } = await lure(t);
  f.player.moveTo(new core.Location(2635, 2966, 0));
  bird.setLocation(new core.Location(2633, 2967, 0));
  const [first] = watch(f, bird, 1);
  assert.equal(first.said, "Screech!");
  assert.equal(bird.getInteractingMobile(), f.player);
  watch(f, bird, 1);
  assert.equal(bird.getInteractingMobile(), f.player);
  watch(f, bird, 12);
  assert.equal(bird.getInteractingMobile(), null);
});

test("a bird that was hit still screeches and backs off, and never fights back", async (t) => {
  const { f, bird } = await lure(t);
  const { CombatFactory } = require("../dist/game/content/combat/CombatFactory");
  f.player.moveTo(new core.Location(2635, 2966, 0));
  bird.setLocation(new core.Location(2635, 2961, 0));
  h.ticks(f, 3);
  CombatFactory.handleRetaliation(f.player, bird);
  bird.getCombat().setUnderAttack(f.player);
  const seen = watch(f, bird, 8);
  const screech = seen.findIndex(({ said }) => said === "Screech!");
  assert.deepEqual([seen[screech].away, seen[screech + 1].away], [2, 3]);
  assert.ok(!bird.getCombat().getTarget());
});

for (const [roll, tiles] of [[0, 1], [0.999, 6]]) {
  test(`a retreat of ${tiles}, the ${tiles === 1 ? "fewest" : "most"} tiles recorded`, async (t) => {
    const { f, bird } = await lure(t);
    f.player.moveTo(new core.Location(2632, 2963, 0));
    bird.setLocation(new core.Location(2634, 2963, 0));
    const [first] = watch(f, bird, 1);
    assert.equal(first.said, "Screech!");
    t.mock.method(Math, "random", () => roll);
    assert.equal(Math.max(...watch(f, bird, 10).map(({ away }) => away)), 2 + tiles);
  });
}
