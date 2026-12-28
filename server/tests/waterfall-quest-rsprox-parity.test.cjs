// Run after `yarn build`: node --test tests/waterfall-quest-rsprox-parity.test.cjs
// Waterfall Quest against public rsprox.com recordings, all normal worlds: 885e3d5b (rev 243), 262164b0 (243) and
// e5579b81 (241). The harness has the real player, plugins, cache and map; talks, clicks and walks are packets.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
h.key = "waterfall_quest";

const I = { book: 292, golrieKey: 293, pebble: 294, amulet: 295, urn: 296 };
const NPC = { hadley: 4179, gerald: 4180, almera: 4181, hudon: 4182, golrie: 4183 };
const RAFT = [1987, [2509, 3493]], BARREL = [2022, [2512, 3463]], TOMBSTONE = [1992, 2558, 3444];
const VARP = 65;
const GERALD_CHAT = 9108, GOLRIE_CHAT = 9110;
// A save made since the quest's stages were renumbered, so no migration runs.
const SAVED = { "waterfall-quest:version": 1 };

before(() => h.setup([
  [2512, 3481], [2527, 3413], [2557, 3444], [2555, 9844], [2603, 9910], [2515, 9580],
], { definitions: true }));
after(() => h.teardown());

const actor = (t, options) => {
  const f = h.actor(t, { done: [], ...options, attributes: { ...SAVED, ...options.attributes } });
  const { Equipment, Item } = h.core;
  for (const id of options.worn ?? []) f.player.getEquipment().setItem(Equipment.AMULET_SLOT, new Item(id, 1));
  h.ticks(f, 3); // the zone's own first-tick sends
  f.calls.length = 0;
  return f;
};
const tile = (f) => { const at = f.player.getLocation(); return [at.getX(), at.getY(), at.getZ()]; };
const click = (f, [id, [x, y]], clickType = 1) => f.connection.dispatch([{ type: "object_option", id, x, y, clickType }]);
const useOn = (f, itemId, [objectId, x, y]) => f.connection.dispatch([{
  type: "item_on_object", itemId, slot: f.player.getInventory().getSlotForItemId(itemId), widgetId: 149 << 16, objectId, x, y,
}]);
const read = (f, itemId) => f.connection.dispatch([{
  type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(itemId), itemId, widgetId: 149 << 16, option: "Read",
}]);
const walk = (f, [x, y]) => f.connection.dispatch([{ type: "move", worldX: x, worldY: y, modifierFlags: 0, run: false }]);
const held = (f, id) => f.player.getInventory().getAmount(id);
const sent = (f, name, id) => f.calls.filter((call) => call.name === name && call.args[0] === id).map((call) => call.args[1]);
/** Ticks until the chatbox shows `text`. */
function until(f, text, limit = 12) {
  for (let i = 0; i < limit; i++) {
    h.tick(f);
    if (h.shown(f)?.text === text) return;
  }
  assert.fail(`never shown: ${text}; shown: ${JSON.stringify(f.said)}`);
}

// 1. The arrival message waits for Continue.
const ASHORE = "...you crash into a small island.";
const DOWNRIVER = "You climb into the barrel and push off the edge. You are carried down the river.";
const INTO_TOMB = "You place the pebble in the gravestone's small indent. The stone slab slides back revealing a ladder. You climb down it.";

test("the raft's arrival message stays until it is continued, and Hudon's talk follows (885e3d5b t2613-2620)", async (t) => {
  const f = actor(t, { stage: 1, at: [2510, 3494, 0] });
  await click(f, RAFT);
  until(f, ASHORE);
  assert.deepEqual(tile(f), [2512, 3481, 0]);
  h.ticks(f, 10);
  assert.equal(h.shown(f)?.text, ASHORE, "still up ten ticks later");
  await h.continueLine(f);
  assert.deepEqual([h.shown(f)?.who, h.shown(f)?.text], ["PLAYER", "Hello son, are you okay? You need help?"]);
});

test("the barrel's arrival message is continued into Gerald's talk (885e3d5b t2685-2693)", async (t) => {
  const f = actor(t, { stage: 2, at: [2511, 3463, 0] });
  await click(f, BARREL);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [2527, 3413, 0]);
  h.ticks(f, 6);
  assert.equal(h.shown(f)?.text, DOWNRIVER, "live's was up for five ticks");
  await h.continueLine(f);
  assert.equal(h.shown(f)?.who, "Gerald");
});

test("the player can walk off under the arrival message, which closes it (885e3d5b t3463-3465)", async (t) => {
  const f = actor(t, { stage: 3, at: [2559, 3446, 0], items: [I.pebble] });
  await useOn(f, I.pebble, TOMBSTONE);
  until(f, INTO_TOMB);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [2555, 9844, 0]);
  assert.equal(h.shown(f)?.text, INTO_TOMB);
  await walk(f, [2548, 9844]);
  h.ticks(f, 2);
  assert.equal(h.shown(f), null, "the walk closes the message");
  assert.ok(tile(f)[0] < 2555, `walking: ${tile(f)}`);
});

test("the player is held until the arrival message, and a click then does nothing", async (t) => {
  const f = actor(t, { stage: 2, at: [2511, 3463, 0] });
  await click(f, BARREL);
  h.tick(f);
  await walk(f, [2511, 3463]);
  await click(f, [2010, [2511, 3464]]);
  h.ticks(f, 3);
  assert.deepEqual(tile(f), [2527, 3413, 0]);
  assert.equal(h.shown(f)?.text, DOWNRIVER);
});

test("walking off the barrel's message leaves Gerald's talk for later", async (t) => {
  const f = actor(t, { stage: 2, at: [2511, 3463, 0] });
  await click(f, BARREL);
  h.ticks(f, 5);
  await walk(f, [2530, 3416]);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null);
  assert.notDeepEqual(tile(f), [2527, 3413, 0]);
  await h.talk(f, h.spawn(f, NPC.gerald, [2531, 3416, 0]));
  assert.match(h.shown(f)?.text ?? "", /^Blimey!/);
});

// 2. The tomb's chest looks at the inventory only.
const EMPTY_CHEST = "You search the chest but find nothing.";
const CHEST_FIND = "You find a small amulet in the chest.";
const CHEST = [1994, [2530, 9844]];

for (const [name, options, amulets] of [
  ["worn", { worn: [I.amulet] }, 1],
  ["carried", { items: [I.amulet] }, 1],
  ["neither worn nor carried", {}, 1],
]) {
  test(`the tomb's chest with the amulet ${name} (885e3d5b t3491-3492 for the worn one)`, async (t) => {
    const f = actor(t, { stage: 4, at: [2531, 9844, 0], ...options });
    // It is one shared chest: shut it if the last player left it open.
    if (h.core.ObjectManager.objectsAt(new h.core.Location(...CHEST[1], 0)).some((o) => o.getId() === 1995)) {
      await click(f, [1995, CHEST[1]], 2);
      h.ticks(f, 2);
    }
    await click(f, CHEST);
    h.ticks(f, 3);
    h.ticks(f, 3);
    assert.equal(held(f, I.amulet), amulets);
    assert.equal(h.shown(f)?.text === CHEST_FIND, name !== "carried");
    assert.equal(f.messages.filter((m) => m.text === EMPTY_CHEST).length, name === "carried" ? 1 : 0);
  });
}

// 3. The completion scroll's urn.
test("the completion scroll draws the urn at zoom 400 (262164b0 t17856, e5579b81 t2188)", async (t) => {
  const f = actor(t, { stage: 8, at: [2603, 9911, 0], items: [I.urn] });
  await useOn(f, I.urn, [2014, 2603, 9910]);
  until(f, "You carefully pour the ashes into the chalice and remove Baxtorian's treasure...");
  await h.continueLine(f);
  h.ticks(f, 2);
  assert.equal(h.stage(f), 10);
  const scroll = f.calls.find((call) => call.name === "sendItemOnInterfaces" && call.args[0] === (153 << 16 | 5));
  assert.deepEqual(scroll?.args.slice(1), [I.urn, 400]);
});

// 4. When a talk counts.
/** Continues the talk, checking `value` before the line starting `at` shows and after it does. */
async function countsAt(f, at, value) {
  for (let i = 0; i < 20; i++) {
    const text = h.shown(f)?.text ?? "";
    if (text.startsWith(at)) {
      assert.equal(value(), true, `counted as "${at}" is shown`);
      return;
    }
    assert.equal(value(), false, `counted too early, at "${text}"`);
    await h.continueLine(f);
  }
  assert.fail(`never said: ${at}`);
}
const lastVarbit = (f, id) => sent(f, "sendVarbit", id).at(-1) === 1;

test("Hudon's talk moves the quest on as he says he's fine alone (885e3d5b t2645)", async (t) => {
  const f = actor(t, { stage: 1, at: [2512, 3481, 0] });
  await h.talk(f, h.spawn(f, NPC.hudon, [2511, 3482, 0]));
  await countsAt(f, "I'm fine alone.", () => h.stage(f) === 2);
  assert.equal(sent(f, "sendConfig", VARP).at(-1), 2);
});

test("Gerald's talk counts as he names Hadley (885e3d5b t2708), and is told again until then", async (t) => {
  const f = actor(t, { stage: 2, at: [2527, 3413, 0] });
  const gerald = h.spawn(f, NPC.gerald, [2528, 3413, 0]);
  await h.talk(f, gerald);
  await h.continueLine(f);
  await walk(f, [2527, 3415]);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null, "cut short");
  await h.talk(f, gerald);
  assert.match(h.shown(f)?.text ?? "", /^Blimey!/);
  await countsAt(f, "You could ask Hadley the tourist guide.", () => lastVarbit(f, GERALD_CHAT));
});

test("Golrie's talk counts as he gives the pebble away (885e3d5b t3344)", async (t) => {
  const f = actor(t, { stage: 3, at: [2515, 9580, 0], items: [I.golrieKey] });
  await h.talk(f, h.spawn(f, NPC.golrie, [2516, 9580, 0]));
  await countsAt(f, "Oh that. Yes, have it.", () => lastVarbit(f, GOLRIE_CHAT));
  assert.equal(held(f, I.pebble), 1);
});

test("Golrie's talk doesn't count with no room for the pebble", async (t) => {
  const f = actor(t, { stage: 3, at: [2515, 9580, 0], items: Array(28).fill(385) });
  const golrie = h.spawn(f, NPC.golrie, [2516, 9580, 0]);
  await h.converse(f, () => h.talk(f, golrie));
  assert.equal(held(f, I.pebble), 0);
  assert.equal(lastVarbit(f, GOLRIE_CHAT), false);
  await h.talk(f, golrie);
  assert.equal(h.shown(f)?.text, "Who are you, and what are you doing here?");
});

// 5. Gerald and Hadley talk by stage (Wiki, Transcript:Gerald, Transcript:Hadley and Transcript:Waterfall Quest).
const GERALD_MET = { "waterfall-quest:gerald-met": 1 };
const BOOKCASE = [1989, [2520, 3426]];
const HADLEY_CHAT = 9109;
const HADLEY_WELCOME = /^Well hello, come in, come in/;
const HADLEY_HOLIDAY = /^Are you on holiday\?/;
for (const [stage, attributes, opening, last] of [
  [0, {}, "Hello there.", "The last one was this big!"],
  [1, {}, "Hello.", "Nope, plenty of small fish though."],
  [2, GERALD_MET, "Hello.", "You could ask Hadley the tourist guide. He'll be in this building just here."],
  [3, GERALD_MET, "Hello there.", "Adventurers pass through here every week, they never find anything though."],
  [3, {}, "Hello there.", "Adventurers pass through here every week, they never find anything though."],
  [10, GERALD_MET, "Hello there.", "Adventurers pass through here every week, they never find anything though."],
  [10, {}, "Hello there.", "Adventurers pass through here every week, they never find anything though."],
]) {
  const unmet = stage >= 3 && attributes !== GERALD_MET ? ", never met before" : "";
  test(`Gerald's talk at stage ${stage}${unmet}`, async (t) => {
    const f = actor(t, { stage, at: [2527, 3413, 0], attributes });
    await h.converse(f, () => h.talk(f, h.spawn(f, NPC.gerald, [2528, 3413, 0])));
    assert.deepEqual([f.said[0]?.text, f.said.at(-1)?.text], [opening, last]);
    assert.equal(h.stage(f), stage);
  });
}

test("a player who walks off the barrel's message and reads the book first gets Gerald's later talk", async (t) => {
  const f = actor(t, { stage: 2, at: [2511, 3463, 0] });
  await click(f, BARREL);
  until(f, DOWNRIVER);
  h.ticks(f, 2);
  await walk(f, [2530, 3416]);
  h.ticks(f, 4);
  assert.equal(h.shown(f), null, "walked off before Gerald spoke");
  // Upstairs at the bookcase; the search and the reading are clicks.
  f.player.moveTo(new h.core.Location(2520, 3427, 1));
  h.ticks(f, 2);
  await click(f, BOOKCASE);
  h.ticks(f, 4);
  assert.equal(held(f, I.book), 1);
  await read(f, I.book);
  h.tick(f);
  assert.equal(h.stage(f), 3);
  f.player.moveTo(new h.core.Location(2527, 3413, 0));
  h.ticks(f, 2);
  f.said.length = 0;
  await h.converse(f, () => h.talk(f, h.spawn(f, NPC.gerald, [2528, 3413, 0])));
  assert.deepEqual([f.said[0]?.text, f.said.at(-1)?.text],
    ["Hello there.", "Adventurers pass through here every week, they never find anything though."]);
});

test("washed ashore after reading the book, Gerald doesn't speak up", async (t) => {
  const f = actor(t, { stage: 3, at: [2511, 3463, 0] });
  await click(f, BARREL);
  until(f, DOWNRIVER);
  await h.continueLine(f);
  h.ticks(f, 3);
  assert.equal(h.shown(f), null);
});

for (const [stage, answer, option] of [
  [0, HADLEY_WELCOME, "What happened to the elven king?"], [1, HADLEY_WELCOME, "What happened to the elven king?"],
  [2, HADLEY_HOLIDAY, "Is there treasure under the waterfall?"], [10, HADLEY_HOLIDAY, "Is there treasure under the waterfall?"],
]) {
  test(`Hadley's talk at stage ${stage}`, async (t) => {
    const f = actor(t, { stage, at: [2517, 3427, 0] });
    await h.converse(f, () => h.talk(f, h.spawn(f, NPC.hadley, [2518, 3427, 0])), [option, "Thanks, goodbye."]);
    assert.match(f.said[1]?.text ?? "", answer);
    assert.equal(f.said.at(-1)?.text, "Enjoy your visit.");
    assert.equal(lastVarbit(f, HADLEY_CHAT), stage >= 2);
  });
}

// 6. Golrie's gate and talk (Wiki, Transcript:Golrie).
const GOT_PEBBLE = { "waterfall-quest:got-pebble": 1 };
const GATE = [1991, [2515, 9575]];
for (const [stage, line] of [
  [0, "What are you doing down here? Leave before you get yourself into trouble."],
  [3, "Hello, are you okay?"],
  [10, "Golrie has locked himself in."],
]) {
  test(`Golrie's gate without the key at stage ${stage}`, async (t) => {
    const f = actor(t, { stage, at: [2515, 9574, 0] });
    await h.clickObject(f, ...GATE);
    assert.equal(h.shown(f)?.text, line);
    assert.ok(tile(f)[1] <= 9575, "still outside");
  });
}

for (const [name, items, last] of [
  ["with the pebble", [I.pebble], "Well good luck."],
  ["without the pebble", [], "You look amongst the junk on the floor and find Glarial's pebble."],
]) {
  for (const stage of [3, 10]) {
    test(`Golrie's later talk ${name} at stage ${stage}`, async (t) => {
      const f = actor(t, { stage, at: [2515, 9580, 0], items, attributes: GOT_PEBBLE });
      await h.converse(f, () => h.talk(f, h.spawn(f, NPC.golrie, [2516, 9580, 0])));
      assert.equal(f.said.at(-1)?.text, last);
      assert.equal(held(f, I.pebble), 1);
    });
  }
}

test("the greeting at Golrie's gate has live's head (e5579b81 t681)", async (t) => {
  const f = actor(t, { stage: 3, at: [2515, 9574, 0] });
  const sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation.bind(sender), heads = [];
  sender.sendInterfaceAnimation = (uid, animation) => {
    heads.push([uid >> 16, animation?.getId?.() ?? animation]);
    return animate(uid, animation);
  };
  await h.clickObject(f, ...GATE);
  assert.equal(h.shown(f)?.text, "Hello, are you okay?");
  assert.deepEqual(heads, [[217, 588]]);
});

test("Golrie's first talk, begun again with the pebble in hand, finds no second one", async (t) => {
  const f = actor(t, { stage: 3, at: [2515, 9580, 0], items: [I.golrieKey, I.pebble] });
  await h.converse(f, () => h.talk(f, h.spawn(f, NPC.golrie, [2516, 9580, 0])));
  assert.equal(f.messages.some((m) => m.text.startsWith("You look amongst the junk")), false);
  assert.equal(lastVarbit(f, GOLRIE_CHAT), true);
  assert.deepEqual([held(f, I.pebble), held(f, I.golrieKey)], [1, 0]);
});

// 7. Hudon called from the house's bank (Wiki, Transcript:Hudon and Transcript:Waterfall Quest).
const HUDON_CANT_HEAR = "Hudon can't hear you because of the noise of the waterfall. Perhaps the acoustics would be better from that island?";
const OUT_OF_REACH = "I can't reach that!";
for (const [stage, at] of [[0, [2509, 3494]], [1, [2509, 3494]], [1, [2518, 3490]], [1, [2521, 3496]], [2, [2509, 3494]]]) {
  test(`Hudon called from ${at} at stage ${stage}`, async (t) => {
    const f = actor(t, { stage, at: [...at, 0] });
    await h.talk(f, h.spawn(f, NPC.hudon, [2511, 3484, 0]));
    const heard = stage < 2;
    assert.equal(h.shown(f)?.text, heard ? HUDON_CANT_HEAR : undefined);
    assert.equal(f.messages.some((m) => m.text === OUT_OF_REACH), !heard);
    if (heard) await h.continueLine(f);
    assert.equal(h.shown(f), null);
    assert.equal(h.stage(f), stage);
  });
}

test("on his island at stage 1 Hudon talks as before", async (t) => {
  const f = actor(t, { stage: 1, at: [2512, 3481, 0] });
  await h.talk(f, h.spawn(f, NPC.hudon, [2511, 3484, 0]));
  assert.equal(h.shown(f)?.text, "Hello son, are you okay? You need help?");
});

// 8. The raised room's door, both ways.
for (const [name, at, door, route] of [
  ["in, e5579b81 t2150-2154", [2566, 9900, 0], [2566, 9901], [[2566, 9901], [2566, 9902], [2566, 9902], [2604, 9901], [2604, 9901]]],
  ["out, 7540d139 t28279-28283", [2604, 9903, 0], [2604, 9900], [[2604, 9901], [2604, 9900], [2604, 9900], [2566, 9901], [2566, 9901]]],
]) {
  test(`the raised room's door takes the player ${name}`, async (t) => {
    const f = actor(t, { stage: 8, at, items: [298] });
    const fades = [];
    const sender = f.player.getPacketSender();
    const mount = sender.mountSubInterface;
    sender.mountSubInterface = function (uid, id, type, options) {
      const script = options?.postScripts?.find((entry) => entry.scriptId === 948);
      if (script) fades.push([f.tick, script.args[1] === 255 ? "out" : "in"]);
      return mount.call(this, uid, id, type, options);
    };
    await click(f, [2002, door]);
    for (let i = 0; i < 8 && !fades.length; i++) h.tick(f);
    const start = f.tick;
    const walked = [tile(f).slice(0, 2)];
    for (let i = 0; i < 4; i++) {
      h.tick(f);
      walked.push(tile(f).slice(0, 2));
      if (i === 0) assert.equal(sent(f, "sendSoundEffect", 62).length, 1, "the door swings a tick into the fade");
    }
    assert.deepEqual(walked, route);
    assert.deepEqual(fades, [[start, "out"], [start + 4, "in"]]);
    await walk(f, [tile(f)[0], tile(f)[1] - 1]);
    assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, "free to go");
    assert.equal(f.player.hasFlag("movement:ignore-clipping"), false, "walls stop the player again");
  });
}

for (const [name, at, door, landing, wall, open] of [
  ["in", [2566, 9900, 0], [2566, 9901], [2604, 9901, 0], [2603, 9901], [2604, 9902]],
  ["out", [2604, 9901, 0], [2604, 9900], [2566, 9901, 0], [2565, 9901], [2566, 9900]],
]) {
  test(`a wall stops the player once the raised room's door has taken them ${name}`, async (t) => {
    const f = actor(t, { stage: 8, at, items: [298] });
    const step = ([x, y]) => f.player.getMovementQueue().addSteps(new h.core.Location(x, y, 0));
    await click(f, [2002, door]);
    h.ticks(f, 10);
    assert.deepEqual(tile(f), landing);
    step(wall);
    h.ticks(f, 2);
    assert.deepEqual(tile(f), landing, "the wall holds");
    f.player.getMovementQueue().reset();
    step(open);
    h.ticks(f, 2);
    assert.deepEqual(tile(f).slice(0, 2), open, "open floor doesn't");
  });
}

test("a player who dies in the raised room's doorway isn't moved on", async (t) => {
  const f = actor(t, { stage: 8, at: [2604, 9901, 0] });
  await click(f, [2002, [2604, 9900]]);
  h.ticks(f, 2);
  assert.deepEqual(tile(f), [2604, 9900, 0]);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  h.ticks(f, 2);
  assert.deepEqual(tile(f), [2604, 9900, 0], "still where they fell");
  h.ticks(f, 14);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false);
  assert.equal(f.player.hasFlag("movement:ignore-clipping"), false);
});

test("a player who is teleported in the raised room's doorway isn't moved on", async (t) => {
  const f = actor(t, { stage: 8, at: [2604, 9901, 0] });
  await click(f, [2002, [2604, 9900]]);
  h.ticks(f, 2);
  assert.deepEqual(tile(f), [2604, 9900, 0]);
  f.player.moveTo(new h.core.Location(2527, 3413, 0));
  h.ticks(f, 5);
  assert.deepEqual(tile(f), [2527, 3413, 0]);
  await walk(f, [2529, 3414]);
  h.ticks(f, 3);
  assert.notDeepEqual(tile(f), [2527, 3413, 0], "free to walk");
});

// 9. The gate's open leaf.
test("Golrie's gate opens to the nameless leaf and shuts two ticks later (885e3d5b t3311-3313)", async (t) => {
  const { ObjectManager, Location } = h.core;
  const at = (x, y) => ObjectManager.objectsAt(new Location(x, y, 0)).map((o) => [o.getId(), o.getType(), o.getFace()]);
  const f = actor(t, { stage: 3, at: [2515, 9575, 0], items: [I.golrieKey] });
  await click(f, GATE);
  for (let i = 0; i < 6 && !at(2515, 9576).length; i++) h.tick(f);
  assert.deepEqual(at(2515, 9576), [[1548, 0, 2]]);
  assert.deepEqual(at(2515, 9575), [[38848, 0, 1]]);
  assert.deepEqual(tile(f), [2515, 9576, 0]);
  h.ticks(f, 2);
  assert.deepEqual(at(2515, 9576), []);
  assert.deepEqual(at(2515, 9575), [[1991, 0, 1]]);
});
