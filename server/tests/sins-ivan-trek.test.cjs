// Run after `yarn build`: node --test --test-concurrency=1 tests/sins-ivan-trek.test.cjs
//
// Sins of the Father, issue 6068: Ivan's escort through Mort Myre and Carl's cutscenes, against rsprox captures
// 102, 1637 and local 101499. Real Player, plugins, cache and map (quest-capture-harness): talks and clicks are
// packets and each tick runs as World.process does. Tiles are the captures' source tiles; the trek and the quest
// scenes run in copies of them.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");

// Ivan at Paterdomus is the cache's multinpc myq5_ivan_paterdomus, shown as 9530 from myq5 34 to 36.
const PATERDOMUS_IVAN = { id: 1036, at: [3444, 3485, 0] };
const PATERDOMUS = [3445, 3485, 0];
/** What a player on this quest has finished: without them their earlier Ivan dialogues answer first. */
const PREREQUISITES = ["in_search_of_the_myreque", "in_aid_of_the_myreque", "darkness_of_hallowvale", "taste_of_hope"];
const ITEM = { knife: 946, hammer: 2347, axe: 1351, longVine: 7777, shortVine: 7778, logs: 1511 };

let core;

before(async () => {
  h.key = "sins_of_the_father";
  await h.setup([PATERDOMUS, [2048, 5040], [2090, 5005], [2090, 5040], [2334, 5005], [2398, 5006], [3485, 3241], [3749, 3291], [3728, 9760]]);
  core = h.core;
});
after(() => h.teardown());

const source = (f) => {
  const at = f.player.getArea()?.toSource?.(f.player.getLocation()) ?? f.player.getLocation();
  return [at.getX(), at.getY()];
};
const real = (f, [x, y]) => {
  const tile = f.player.getArea().sourceTile(x, y, 0);
  return [tile.getX(), tile.getY()];
};
const inScene = (f) => typeof f.player.getArea()?.toSource === "function";
const amount = (f, id) => f.player.getInventory().getAmount(id);
const chatText = (f) => h.shown(f)?.text ?? "";
const owned = (f, id) => [...core.World.getNpcs()].filter((npc) => npc && npc.getId() === id && npc.getOwner?.() === f.player);

function until(f, done, limit = 60, what = "condition") {
  for (let i = 0; i < limit; i++) {
    if (done()) return i;
    h.tick(f);
  }
  assert.fail(`${what} never happened; at ${source(f)}, chat ${JSON.stringify(h.shown(f))}, messages ${JSON.stringify(f.messages.slice(-6))}`);
}

async function click(f, id, tile, clickType = 1) {
  await h.dispatch(f, { type: "object_option", id, x: real(f, tile)[0], y: real(f, tile)[1], clickType });
}

async function useOnObject(f, itemId, id, tile) {
  const slot = f.player.getInventory().getItems().findIndex((item) => item?.getId() === itemId);
  const [x, y] = real(f, tile);
  await h.dispatch(f, { type: "item_on_object", slot, itemId, widgetId: 149 << 16, objectId: id, x, y });
}

async function useOnItem(f, first, second) {
  const items = f.player.getInventory().getItems();
  const from = items.findIndex((item) => item?.getId() === first);
  const to = items.findIndex((item, slot) => slot !== from && item?.getId() === second);
  await h.dispatch(f, { type: "inventory_use_on", slot: from, itemId: first, target: { kind: "inventory", slot: to, id: second } });
}

/** Continues whatever is said until the chat is empty or a menu waits. */
async function readOut(f) {
  for (let i = 0; i < 40; i++) {
    const line = h.shown(f);
    if (!line || line.who === "menu") return;
    await h.continueLine(f);
  }
}

/** The source tile a mist stands on. */
function mistAt(f, mist) {
  const at = f.player.getArea().toSource(mist.getLocation());
  return [at.getX(), at.getY()];
}

/**
 * Nine ticks of a mist's walk, its tile after each. The harness gives NPCs no turn of their own: the mist takes its turn
 * after each tick's tasks, as World.process gives it.
 */
function mistWalk(f, mist) {
  const path = [];
  for (let tick = 1; tick <= 9; tick++) {
    h.tick(f);
    mist.process();
    path.push(mistAt(f, mist));
  }
  return path;
}

function kill(f, npc) {
  npc.getCombat().addDamage(f.player, 10);
  npc.setHitpoints(0);
  npc.appendDeath();
  h.ticks(f, 6);
}

async function setOff(f) {
  const ivan = f.ivan ??= h.spawn(f, PATERDOMUS_IVAN.id, PATERDOMUS_IVAN.at);
  assert.equal(ivan.getContentId(f.player), 9530, "Ivan waits at Paterdomus");
  f.player.moveTo(new core.Location(ivan.getLocation().getX() + 1, ivan.getLocation().getY(), 0));
  h.ticks(f, 2);
  const lines = await h.converse(f, () => h.talk(f, ivan), ["I'm ready."]);
  return lines;
}

/** Script 948's fades and the move into Burgh de Rott, by tick. */
function watchFades(f) {
  const seen = { fades: [], burgh: null };
  const sender = f.player.getPacketSender();
  const mount = sender.mountSubInterface.bind(sender);
  sender.mountSubInterface = (...args) => {
    for (const script of args[3]?.postScripts ?? []) {
      if (script.scriptId === 948) seen.fades.push({ tick: f.tick, args: script.args });
    }
    return mount(...args);
  };
  const move = f.player.moveTo.bind(f.player);
  f.player.moveTo = (location) => {
    if (location.getX() === 3485 && location.getY() === 3241) seen.burgh = f.tick;
    return move(location);
  };
  return seen;
}

const fadeIns = (seen) => seen.fades.filter((fade) => fade.args[3] === 255);

/** The event's opening line shows on the tick the screen fades back in. */
function assertOpensOnFadeIn(f, seen, text) {
  const line = f.said.find((entry) => entry.text.includes(text));
  assert.ok(line, `"${text}" was said`);
  assert.equal(line.tick, fadeIns(seen).at(-1).tick, `"${text}" shows with the fade in`);
}

/** Waits out a trip: faded out, onto the travel map, then into the event's copy with controls back. */
function travelTo(f, tile) {
  const ticks = until(f, () => inScene(f) && source(f)[0] === tile[0] && source(f)[1] === tile[1], 40, `arrival at ${tile}`);
  h.ticks(f, 3);
  return ticks;
}

async function takePath(f, id, tile) {
  await click(f, id, tile);
  until(f, () => h.shown(f)?.who === "menu", 40, "the path's question");
  assert.equal(h.shown(f).title, "Are you sure you want to continue?");
  await h.choose(f, "Yes.");
}

test("the trek plays the four captured events in their own copies and ends in Burgh de Rott", async (t) => {
  const f = h.actor(t, { stage: 34, at: PATERDOMUS, done: PREREQUISITES, items: [ITEM.hammer, ITEM.axe] });
  const seen = watchFades(f);
  const lines = await setOff(f);
  assert.ok(lines.some((line) => line.includes("Then let us depart.")), JSON.stringify(lines));
  assert.equal(h.stage(f), 36);

  // The travel map's one chunk first, then the bog.
  until(f, () => inScene(f), 8, "the travel map");
  assert.deepEqual(source(f), [2052, 5042]);
  travelTo(f, [2090, 5005]);

  // Bog: the knife from the backpack, three cuts, the long vine over the branch, the swing.
  assertOpensOnFadeIn(f, seen, "Well that's torn it");
  assert.equal(amount(f, ITEM.knife), 0);
  await readOut(f);
  await click(f, 13872, [2096, 5009]);
  until(f, () => amount(f, ITEM.knife) === 1, 20, "the knife");
  for (const [stage, id] of [13847, 13848, 13849].entries()) {
    await click(f, id, [2095, 5010]);
    until(f, () => amount(f, ITEM.shortVine) === stage + 1, 20, `vine ${stage + 1}`);
    if (stage === 0) {
      await useOnItem(f, ITEM.shortVine, ITEM.shortVine);
      assert.equal(amount(f, ITEM.longVine), 0);
    }
  }
  await useOnItem(f, ITEM.shortVine, ITEM.shortVine);
  until(f, () => amount(f, ITEM.longVine) === 1, 10, "the long vine");
  assert.equal(amount(f, ITEM.shortVine), 0);
  h.ticks(f, 4);
  await readOut(f);
  await useOnObject(f, ITEM.longVine, 38004, [2093, 5014]);
  until(f, () => amount(f, ITEM.longVine) === 0, 20, "the throw");
  h.ticks(f, 2);
  await click(f, 38005, [2093, 5014]);
  until(f, () => source(f)[1] === 5017, 20, "the swing");
  until(f, () => chatText(f).includes("That's amazing!"), 10, "Ivan's reaction");
  await readOut(f);

  // Nail beasts: the path waits for all three.
  await takePath(f, 38008, [2091, 5024]);
  travelTo(f, [2334, 5005]);
  const beasts = [...owned(f, 9612), ...owned(f, 9613)];
  assert.equal(beasts.length, 3);
  await click(f, 38009, [2333, 5021]);
  until(f, () => chatText(f).includes("nail beasts"), 40, "the refusal");
  await readOut(f);
  for (const beast of beasts) kill(f, beast);
  await takePath(f, 38009, [2333, 5021]);

  // Bridge: three logs from the dead trees, three repairs with the hammer, then across.
  travelTo(f, [2082, 5041]);
  assertOpensOnFadeIn(f, seen, "Rotten luck!");
  await readOut(f);
  for (const [index, tree] of [[2082, 5038], [2081, 5036], [2083, 5035]].entries()) {
    await click(f, 1365, tree);
    until(f, () => amount(f, ITEM.logs) === index + 1, 30, `log ${index + 1}`);
  }
  // With no hammer and no axe wielded, live's two-item box.
  f.player.getInventory().deleteNumber(ITEM.hammer, 1);
  await click(f, 13834, [2090, 5039]);
  until(f, () => chatText(f).startsWith("The bridge"), 30, "the bridge's state");
  await h.continueLine(f);
  await h.choose(f, "Yes.");
  const box = f.player.getDialogueManager().getCurrent();
  assert.equal(box.constructor.name, "DoubleItemStatementDialogue");
  assert.deepEqual(box.getItemIds(), [ITEM.hammer, ITEM.axe]);
  assert.ok(box.getText().startsWith("You'll either need an axe equipped"));
  assert.equal(amount(f, ITEM.logs), 3, "no log is used");
  await h.continueLine(f);
  // The Imcando hammer repairs it as a hammer does (Wiki).
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.IMCANDO_HAMMER, 1), false);

  for (const [index, bridge] of [13834, 13835, 13836].entries()) {
    await click(f, bridge, [2090, 5039]);
    until(f, () => chatText(f).startsWith("The bridge"), 30, "the bridge's state");
    await h.continueLine(f);
    await h.choose(f, "Yes.");
    until(f, () => amount(f, ITEM.logs) === 2 - index, 15, `repair ${index + 1}`);
    h.ticks(f, 2);
    await readOut(f);
  }
  await click(f, 13837, [2090, 5039]);
  until(f, () => source(f)[0] === 2091 && source(f)[1] === 5039, 20, "the crossing");
  await takePath(f, 38010, [2103, 5038]);

  // Juvinates, then Burgh de Rott.
  travelTo(f, [2398, 5006]);
  assertOpensOnFadeIn(f, seen, "And what do we have here");
  await readOut(f);
  const juvinates = [...owned(f, 9614), ...owned(f, 9615)];
  assert.equal(juvinates.length, 2);
  const credits = [];
  const emit = h.PM.emitCustomEvent;
  h.PM.emitCustomEvent = function (name, payload) {
    if (name === "slayer:credit-kill") credits.push(payload);
    return emit.call(this, name, payload);
  };
  t.after(() => { h.PM.emitCustomEvent = emit; });
  const [first, second] = juvinates;
  // A hit leaving it just above a quarter (38 of 150): it stays.
  first.getCombat().addDamage(f.player, 10);
  first.decrementHealth(new core.HitDamage(first.getHitpoints() - 38, core.HitMask.RED));
  h.ticks(f, 3);
  assert.equal(first.isRegistered(), true, "38 of 150: still there 3 ticks later");
  assert.equal(f.messages.some((entry) => entry.text.includes("vaporous cloud")), false);
  // A hit to a quarter of its hitpoints (37 of 150): the juvinate turns to mist a tick later, not at 0 (1637 t2934 to
  // t2935 and t2979 to t2980, at health bars of 6 and 5 of 30).
  const tile = first.getLocation().clone();
  first.getCombat().addDamage(f.player, 10);
  first.decrementHealth(new core.HitDamage(first.getHitpoints() - Math.floor(first.getDefinition().getHitpoints() / 4), core.HitMask.RED));
  assert.equal(first.getHitpoints(), 37);
  assert.equal(first.isRegistered(), true, "still there on the hit's tick");
  const random = Math.random;
  Math.random = () => 0.99; // the mist two tiles south and west, as both recorded escapes
  h.tick(f);
  Math.random = random;
  assert.equal(first.isRegistered(), false, "gone a tick after the hit");
  assert.ok(f.messages.some((entry) => entry.tick === f.tick && entry.text === "The vampyre transforms into a vaporous cloud and escapes."));
  assert.equal(h.shown(f).text, "Ha, ha, ha, time to disappear and rejuvenate!");
  assert.equal(h.shown(f).npcId, first.getId());
  assert.equal(f.player.getDialogueManager().getCurrent().expression, 567, "chathap1");
  const [mist] = owned(f, 4435);
  assert.ok(mist, "mist where it stood");
  assert.deepEqual([mist.getLocation().getX() - tile.getX(), mist.getLocation().getY() - tile.getY()], [-2, -2]);
  assert.ok(mist.getInteractingMobile() === f.player, "it faces the player");
  const misted = f.tick;
  const fades = [];
  const animate = mist.performAnimation;
  mist.performAnimation = function (animation) {
    fades.push([f.tick - misted, animation.getId()]);
    return animate.call(this, animation);
  };
  // It walks a step a tick to 2388,5000 from the next tick on, over what blocks walkers. From this start, 2396,5007,
  // the recorded one goes south-west four times, south, south-west twice and west twice (1637 t2981 to t2989).
  assert.deepEqual(mistAt(f, mist), [2396, 5007]);
  const path = mistWalk(f, mist);
  assert.deepEqual(path, [[2395, 5006], [2394, 5005], [2393, 5004], [2392, 5003], [2392, 5002], [2391, 5001], [2390, 5000],
    [2389, 5000], [2388, 5000]], "a step a tick, as recorded");
  assert.deepEqual(fades, [[9, 1262]], "mist_disappear 9 ticks after it came");
  assert.equal(mist.isRegistered(), true, "the mist is still there 9 ticks on");
  h.tick(f);
  assert.equal(mist.isRegistered(), false, "and gone 10 ticks after it came");
  await readOut(f);
  // A hit to 0: no death, the same escape. A held one's hold ends with it. From 2399,5008 its mist starts where the
  // first recorded one did, 2397,5006, and goes south-west six times and west three times (1637 t2936 to t2944).
  second.moveTo(new core.Location(...real(f, [2399, 5008]), 0));
  h.tick(f);
  h.PM.emitCustomEvent("vampyres:hold", { player: f.player, npc: second, held: false });
  assert.equal(second.getId(), 9617, "held");
  second.getCombat().addDamage(f.player, 10);
  second.setHitpoints(0);
  second.appendDeath();
  Math.random = () => 0.99;
  h.tick(f);
  Math.random = random;
  assert.equal(second.isRegistered(), false);
  const [other] = owned(f, 4435);
  assert.deepEqual(mistAt(f, other), [2397, 5006]);
  assert.deepEqual(mistWalk(f, other), [[2396, 5005], [2395, 5004], [2394, 5003], [2393, 5002], [2392, 5001], [2391, 5000],
    [2390, 5000], [2389, 5000], [2388, 5000]], "the first recorded walk");
  h.ticks(f, 2);
  await readOut(f);
  assert.equal(f.messages.filter((entry) => entry.text.includes("vaporous cloud")).length, 2);
  const probe = { npc: second, held: false };
  h.PM.emitCustomEvent("vampyres:held", probe);
  assert.equal(probe.held, false, "no longer held");
  assert.deepEqual(credits.map((credit) => [credit.player === f.player, credit.npcId]),
    [[true, first.getRealId()], [true, second.getRealId()]], "each escape is the trek's Slayer kill");
  await takePath(f, 38011, [2397, 5023]);
  until(f, () => !inScene(f) && f.player.getLocation().getX() === 3485, 40, "Burgh de Rott");
  assert.equal(f.player.getLocation().getY(), 3241);
  assert.equal(h.stage(f), 38);
  until(f, () => chatText(f).includes("Another successful journey"), 10, "Ivan's thanks");
  await readOut(f);
  h.ticks(f, 6);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3485, 3241], "Ivan leaves, the player stays");
  assert.equal(f.player.getMovementQueue().isMovementBlocked?.() ?? false, false);

  // Every trek fade up to the arrival runs through the swamp colour; the one in at Burgh de Rott follows the move.
  const arrival = fadeIns(seen).find((fade) => fade.tick > seen.burgh - 1);
  assert.equal(arrival.tick, seen.burgh + 1);
  for (const fade of seen.fades.filter((entry) => entry.tick <= arrival.tick)) {
    assert.deepEqual([fade.args[0], fade.args[2]], [3487788, 3487788], `fade at ${fade.tick}`);
  }
});

/**
 * Sets off and goes through the first three events to the juvinates: the player is moved over the bog and the bridge
 * (the trek test above plays them), and the nail beasts are killed.
 */
async function toJuvinates(f) {
  await setOff(f);
  travelTo(f, [2090, 5005]);
  await readOut(f);
  f.player.moveTo(new core.Location(...real(f, [2093, 5017]), 0));
  await takePath(f, 38008, [2091, 5024]);
  travelTo(f, [2334, 5005]);
  await readOut(f);
  for (const beast of [...owned(f, 9612), ...owned(f, 9613)]) kill(f, beast);
  await takePath(f, 38009, [2333, 5021]);
  travelTo(f, [2082, 5041]);
  await readOut(f);
  f.player.moveTo(new core.Location(...real(f, [2091, 5039]), 0));
  await takePath(f, 38010, [2103, 5038]);
  travelTo(f, [2398, 5006]);
  await readOut(f);
}

test("Guthix balance kills a held trek juvinate, which counts as one of the event's foes and a Slayer kill", async (t) => {
  const f = h.actor(t, { stage: 34, at: PATERDOMUS, done: PREREQUISITES });
  await toJuvinates(f);
  const [first, second] = [...owned(f, 9614), ...owned(f, 9615)];
  const credits = [];
  const emit = h.PM.emitCustomEvent;
  h.PM.emitCustomEvent = function (name, payload) {
    if (name === "slayer:credit-kill") credits.push(payload);
    return emit.call(this, name, payload);
  };
  t.after(() => { h.PM.emitCustomEvent = emit; });
  first.setHitpoints(Math.floor(first.getDefinition().getHitpoints() / 2));
  h.PM.emitCustomEvent("vampyres:hold", { player: f.player, npc: first, held: false });
  assert.equal(first.getId(), 9616, "held");
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.GUTHIX_BALANCE_4_, 1), false);
  const dose = f.player.getInventory().getItems().findIndex((item) => item?.getId() === core.ItemIdentifiers.GUTHIX_BALANCE_4_);
  await h.dispatch(f, { type: "inventory_use_on", slot: dose, itemId: core.ItemIdentifiers.GUTHIX_BALANCE_4_, target: { kind: "npc", id: first.getIndex() } });
  until(f, () => f.messages.some((entry) => entry.text === "The vampyre dies instantly."), 6, "the potion's outcome");
  until(f, () => !first.isRegistered(), 4, "the dead juvinate leaving");
  assert.equal(f.messages.some((entry) => entry.text.includes("vaporous cloud")), false, "it dies, it does not escape");
  kill(f, second);
  await readOut(f);
  assert.deepEqual(credits.map((credit) => [credit.player === f.player, credit.npcId]),
    [[true, 9616], [true, second.getRealId()]], "each juvinate is the trek's Slayer kill, the dead one as its held form");
  await takePath(f, 38011, [2397, 5023]);
  until(f, () => !inScene(f) && f.player.getLocation().getX() === 3485, 40, "Burgh de Rott: both foes are gone");
});

test("a hit to a quarter on the outcome tick of a trek juvinate the potion killed: it dies, it does not escape", async (t) => {
  const f = h.actor(t, { stage: 34, at: PATERDOMUS, done: PREREQUISITES });
  await toJuvinates(f);
  const [first, second] = [...owned(f, 9614), ...owned(f, 9615)];
  const credits = [];
  const emit = h.PM.emitCustomEvent;
  h.PM.emitCustomEvent = function (name, payload) {
    if (name === "slayer:credit-kill") credits.push(payload);
    return emit.call(this, name, payload);
  };
  t.after(() => { h.PM.emitCustomEvent = emit; });
  first.setHitpoints(Math.floor(first.getDefinition().getHitpoints() / 2));
  h.PM.emitCustomEvent("vampyres:hold", { player: f.player, npc: first, held: false });
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.GUTHIX_BALANCE_4_, 1), false);
  const dose = f.player.getInventory().getItems().findIndex((item) => item?.getId() === core.ItemIdentifiers.GUTHIX_BALANCE_4_);
  await h.dispatch(f, { type: "inventory_use_on", slot: dose, itemId: core.ItemIdentifiers.GUTHIX_BALANCE_4_, target: { kind: "npc", id: first.getIndex() } });
  until(f, () => f.messages.some((entry) => entry.text === "The vampyre dies instantly."), 6, "the potion's outcome");
  first.getCombat().addDamage(f.player, 40);
  first.decrementHealth(new core.HitDamage(40, core.HitMask.RED)); // 75 to 35 of 150: a quarter or less
  until(f, () => !first.isRegistered(), 4, "the dead juvinate leaving");
  h.ticks(f, 2);
  assert.equal(f.messages.some((entry) => entry.text.includes("vaporous cloud")), false, "it dies, it does not escape");
  assert.deepEqual(credits.map((credit) => credit.npcId), [9616], "one Slayer kill, as the held form");
  kill(f, second);
  await readOut(f);
  await takePath(f, 38011, [2397, 5023]);
  until(f, () => !inScene(f) && f.player.getLocation().getX() === 3485, 40, "Burgh de Rott: both foes are gone");
});

async function dropPet(f) {
  const id = core.ItemIdentifiers.OLMLET;
  f.player.getInventory().add(new core.Item(id, 1), false);
  await f.connection.dispatch([{
    type: "inventory_action", itemId: id, slot: f.player.getInventory().getSlotForItemId(id), widgetId: 149 << 16,
    option: "Drop", optionIndex: 5,
  }]);
  h.ticks(f, 4);
  const pet = f.player.getAttribute("pets:current");
  assert.ok(pet?.isRegistered(), "the pet follows");
  return pet;
}

test("Ivan will not set off while a pet follows, and no pet can be dropped on the trek", async (t) => {
  const f = h.actor(t, { stage: 34, at: PATERDOMUS, done: PREREQUISITES });
  const pet = await dropPet(f);
  t.after(() => core.World.getNpcs().remove(pet));
  const lines = await setOff(f);
  assert.ok(lines.some((line) => line.includes("it seems that you have a follower")), JSON.stringify(lines));
  assert.ok(!lines.some((line) => line.includes("Then let us depart")), JSON.stringify(lines));
  h.ticks(f, 20);
  assert.equal(inScene(f), false);
  assert.equal(h.stage(f), 36, "36 is set on \"What's our plan?\", before the ready menu");
  assert.equal(h.shown(f), null, "the talk is over");

  // Picked up, Ivan sets off; on the trek the pet stays in the pack.
  core.World.getNpcs().remove(pet);
  f.player.setAttribute("pets:current", null);
  await setOff(f);
  travelTo(f, [2090, 5005]);
  assert.equal(f.player.getArea().allowSummonPet(), false);
  assert.equal(f.player.getArea().barsFollowers(), true);
});

test("leaving the trek abandons it and Ivan sets off again from Paterdomus", async (t) => {
  const f = h.actor(t, { stage: 34, at: PATERDOMUS, done: PREREQUISITES });
  await setOff(f);
  travelTo(f, [2090, 5005]);
  await readOut(f);
  await click(f, 38006, [2092, 5002]);
  until(f, () => h.shown(f)?.who === "menu", 40, "the escape question");
  await h.choose(f, "Yes.");
  h.ticks(f, 3);
  assert.equal(inScene(f), false);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [PATERDOMUS[0], PATERDOMUS[1]]);
  assert.equal(h.stage(f), 36);
  const lines = await setOff(f);
  assert.ok(lines.some((line) => line.includes("ready to depart")), JSON.stringify(lines));
  travelTo(f, [2090, 5005]);
});

/** Notes the tick of every camera move and reset. */
function watchCamera(f) {
  const seen = { moves: [], resets: [] };
  const sender = f.player.getPacketSender();
  const move = sender.sendCameraMoveTo.bind(sender);
  sender.sendCameraMoveTo = (...args) => {
    seen.moves.push(f.tick);
    return move(...args);
  };
  const reset = sender.sendCameraReset.bind(sender);
  sender.sendCameraReset = () => {
    seen.resets.push(f.tick);
    return reset();
  };
  return seen;
}

/** Continues the line on screen; returns the tick the click was handled in (the one after it is sent). */
async function press(f) {
  await h.continueLine(f);
  return f.tick;
}

/** Continues lines until one containing `text` is on screen, and leaves it there. */
async function readTo(f, text) {
  for (let i = 0; i < 80; i++) {
    if (chatText(f).includes(text)) return;
    if (h.shown(f)?.text) await h.continueLine(f);
    else h.tick(f);
  }
  assert.fail(`never reached "${text}"; at ${JSON.stringify(h.shown(f))}`);
}

/** Nothing moves however long the player takes to read. */
function dawdle(f, seen) {
  const count = seen.moves.length;
  h.ticks(f, 40);
  assert.equal(seen.moves.length, count, "the camera waits for the Continue");
}

const since = (ticks, from) => ticks.map((tick) => tick - from);

test("Carl's barrel camera moves on each Continue, as captured, not on a clock", async (t) => {
  const f = h.actor(t, { stage: 8, at: [3749, 3292, 0], done: [] });
  h.ticks(f, 2);
  const seen = watchCamera(f);
  await h.clickObject(f, 37980, [3749, 3291]);
  await readTo(f, "pretty much out of Bloody Bracer");
  assert.equal(h.stage(f), 10, "10 on continuing the barrel's mesbox");
  dawdle(f, seen);

  let pressed = await press(f);
  until(f, () => chatText(f).includes("all out of Bloody Bracer again"), 30, "Carl's line");
  assert.deepEqual(since(seen.moves, pressed), [4]);
  assert.equal(f.tick - pressed, 15);
  dawdle(f, seen);

  pressed = await press(f);
  until(f, () => chatText(f).includes("what you're hiding"), 40, "the player's line");
  assert.deepEqual(since(seen.moves.slice(1), pressed), [9, 25]);
  assert.equal(f.tick - pressed, 26);
  dawdle(f, seen);
  assert.equal(seen.resets.length, 0);

  assert.equal(h.stage(f), 12, "12 as \"Alright then Carl...\" opens");
  pressed = await press(f);
  until(f, () => inScene(f) && source(f).join() === "3754,3307", 10, "the chase");
  assert.deepEqual(since(seen.resets, pressed), [2]);
  assert.equal(f.tick - pressed, 3, "the follow's copy");
});

test("the crypt cutscene's camera follows the lines and gives Kroy's fight back to the player", async (t) => {
  const BIT_TRAIL = 1 << 9; // followed Carl all the way
  const f = h.actor(t, { stage: 14, at: [3738, 3302, 0], done: [], attributes: { "quest.sins_of_the_father.bits": BIT_TRAIL } });
  h.ticks(f, 2);
  const seen = watchCamera(f);
  const start = f.tick;
  h.PM.emitCustomEvent("ladders:climb", {
    player: f.player, objectId: 32637, clickType: 1, handled: false, object: { getId: () => 32637, getLocation: () => f.player.getLocation() },
  });
  until(f, () => chatText(f).includes("The dungeon Carl?"), 20, "the first line");
  assert.equal(seen.moves.length, 1, "one shot of the church");
  dawdle(f, seen);

  let pressed = await press(f);
  until(f, () => chatText(f).includes("Carl? What do you want?"), 30, "Kroy");
  assert.deepEqual(since(seen.moves.slice(1), pressed), [4, 5]);
  assert.equal(f.tick - pressed, 19);
  dawdle(f, seen);

  await readTo(f, "Fine.");
  assert.equal(seen.moves.length, 3, "no shot moves while they talk");
  pressed = await press(f);
  until(f, () => chatText(f).includes("Alright then, Damien"), 40, "Vanstrom");
  assert.deepEqual(since(seen.moves.slice(3), pressed), [5, 14]);
  assert.equal(f.tick - pressed, 24);

  await readTo(f, "if you'll excuse me");
  pressed = await press(f);
  until(f, () => chatText(f).includes("How much did you hear"), 40, "Kroy again");
  assert.deepEqual(since(seen.moves.slice(5), pressed), [15]);
  assert.equal(f.tick - pressed, 24);

  await readTo(f, "Yes... We shall...");
  pressed = await press(f);
  until(f, () => h.stage(f) === 16, 10, "Kroy attacks");
  assert.deepEqual(since(seen.resets, pressed), [3]);
});

test("a cutscene talk shut early gives the camera back", async (t) => {
  const f = h.actor(t, { stage: 8, at: [3749, 3292, 0], done: [] });
  h.ticks(f, 2);
  const seen = watchCamera(f);
  await h.clickObject(f, 37980, [3749, 3291]);
  await readTo(f, "pretty much out of Bloody Bracer");
  await press(f);
  until(f, () => chatText(f).includes("all out of Bloody Bracer again"), 30, "Carl's line");
  f.player.getDialogueManager().reset();
  until(f, () => seen.resets.length === 1, 10, "the camera coming back");
});
