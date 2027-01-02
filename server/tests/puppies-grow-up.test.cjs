// Run after `yarn build`: node --test tests/puppies-grow-up.test.cjs
// The shelter's puppies grow up (pets/Dogs.Pets.js) and eat (pets/DogFood.Pets.js): hunger, warnings, age, the dog each
// becomes and what it eats, from the OSRS Wiki's Puppy, Talk:Puppy, Dog and Alan's bones; no recording has a meal or a grown
// dog's menu. A headless world with every plugin loaded, the player's clicks as the client's packets. Supplied, not played:
// the puppy itself (one test buys it from Chase) and, where a test says so, the minutes it has already grown.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario, boot } = require("./helpers/scenario.cjs");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
const Pets = require("../plugins/npcs/Pets.plugin").__internals;
const Clues = require("../plugins/treasuretrails/trails/Runtime.TreasureTrails");
const { medium } = Object.fromEntries(require("../plugins/treasuretrails/trails/Tiers.TreasureTrails").byName);
const DOG_FOOD = require("../plugins/npcs/data/dog-food.json");

const LUMBRIDGE = [3222, 3218], ARENA = [3327, 4770], MINUTE = 100;
const PUPPIES = "pets:puppies", CURRENT = "pets:current", CAT = "pets:cat";
const AGE = 15900, FED = 15901; // puppy_growth_tracker, puppy_fed_timer
const PACK = 149 << 16, OBJECTBOX = 193 << 16;
const PUPPY_NPC = 16433, PUPPY = 34503, DOG_NPC = 16361, DOG = 34431; // the first of each run of 36, items two apart
const BLACK_LABRADOR = 34507;
/** Chase's window: its lists, and which of the cache's breeds the Labrador is. */
const BUY = { breeds: 7, colours: 21, confirm: 24, labrador: 5 };
const HUNGRY = "@mes_hl_red@Your puppy is getting quite hungry.</col>";
const VERY_HUNGRY = "@mes_hl_red@Your puppy is very hungry.</col>";
const STOPPED = "@mes_hl_red@Your puppy has stopped growing. You'll need to feed it for it to continue doing so.</col>";
const GREW = "Your puppy has grown into a dog.";
const NOT_KEEN = "Your puppy doesn't seem too keen to eat that.";
/** The first puppy and the first dog of each breed; three coats each, in the same order (cache names such as husky_grey_puppy and husky_grey). */
const BREEDS = {
  Labrador: [16433, 16361], Husky: [16436, 16376], Chihuahua: [16439, 16364], Collie: [16442, 16367], Corgi: [16445, 16370], Greyhound: [16448, 16373],
  Pug: [16451, 16379], Samoyed: [16454, 16382], Shepherd: [16457, 16385], "Shiba Inu": [16460, 16388], Spaniel: [16463, 16391], Yorkie: [16466, 16394],
};
const COATS = Object.values(BREEDS).flatMap(([puppy, dog]) => [0, 1, 2].map((coat) => [puppy + coat, dog + coat]));
const puppyItem = (npc) => PUPPY + 2 * (npc - PUPPY_NPC), dogItem = (npc) => DOG + 2 * (npc - DOG_NPC);

const codec = new JsonPlayerPersistence();
const saved = (s) => JSON.stringify(PlayerSave.fromPlayer(s.player), codec.replacer.bind(codec));

/** A player at a tile with item ids in the pack, their messages and boxes noted, and their packets sent. */
async function join(t, { at = LUMBRIDGE, items = [], save, ...setup } = {}) {
  const s = await scenario(t, { at, ...setup });
  const { player } = s, messages = [];
  player.setPlayerBot(false); // a bot is told nothing
  const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
  connection.player = player;
  const sendMessage = player.getPacketSender().sendMessage;
  t.mock.method(player.getPacketSender(), "sendMessage", function (...args) { messages.push(args.length > 1 ? args : args[0]); return sendMessage.apply(this, args); });
  for (const item of items) player.getInventory().adds(...[item].flat(), ...(Array.isArray(item) ? [] : [1]));
  if (save) {
    codec.hydratePlayerSave(JSON.parse(save, codec.reviver.bind(codec))).applyToPlayer(player);
    PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: false });
    player.needsPlacement = false;
  }
  const slotOf = (id) => player.getInventory().getItems().findIndex((item) => item?.getId() === id);
  const f = {
    ...s, messages, slotOf,
    follower: () => player.getAttribute(CURRENT),
    out: () => player.getAttribute(CURRENT)?.getId() ?? null,
    amount: (id) => player.getInventory().getAmount(id),
    pack: () => player.getInventory().getItems().filter((item) => item?.getId() > 0).map((item) => item.getId()),
    varbits: () => [s.sdk.client.read.getVarbit(AGE), s.sdk.client.read.getVarbit(FED)],
    minutes: (count) => s.ticks(count * MINUTE),
    async send(packets, ticks = 2) {
      await connection.dispatch([packets].flat());
      connection.processTurnPackets();
      await s.ticks(ticks);
    },
    drop: (id) => f.send({ type: "inventory_action", itemId: id, slot: slotOf(id), widgetId: PACK, option: "Drop", optionIndex: 5 }, 3),
    use: (id, npc = f.follower(), slot = slotOf(id)) => ({ type: "item_on_npc", widgetId: PACK, targetIndex: npc.getIndex(), itemId: id, slot }),
    feed: (id, npc) => f.send(f.use(id, npc), 4),
    /** An option of the follower's own menu, by its name in the cache. */
    option(name, npc = f.follower(), ticks = 4) {
      const clickType = npc.getCurrentDefinition(player).getActions().findIndex((action) => action?.toLowerCase() === name.toLowerCase()) + 1;
      assert.ok(clickType > 0, `${name} on npc ${npc.getId()}`);
      return f.send({ type: "npc_option", index: npc.getIndex(), clickType }, ticks);
    },
    menu: () => MultiChatboxPrompt.getPending(player) ?? null,
    async choose(option) {
      const index = f.menu()?.options.indexOf(option) ?? -1;
      assert.ok(index >= 0, `"${option}" in ${JSON.stringify(f.menu())}`);
      await f.send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 });
    },
    /** The text and item of the item box that is open, or of any other box. */
    box() {
      const current = player.getDialogueManager().getCurrent();
      return current ? [current.getText?.(), current.getItemId?.()] : null;
    },
    press: (button) => f.send({ type: "dialogue_continue", widgetId: OBJECTBOX, childIndex: button }),
    goOn: () => f.send({ type: "dialogue_continue", widgetId: (player.getPacketSender().getChatboxGroupId() << 16) | ([231, 217].includes(player.getPacketSender().getChatboxGroupId()) ? 5 : 0), childIndex: -1 }),
  };
  t.after(() => { if (player.isRegistered() && player.getAttribute(CURRENT)) PM.emitPlayerLogout({ player, username: player.getUsername() }); });
  return f;
}

/** A player with this puppy or dog at their heels, `grown` and `fed` minutes into its life. */
async function walking(t, { item = PUPPY, grown, fed = 0, items = [], ...setup } = {}) {
  const f = await join(t, { items: [item, ...items], ...setup });
  if (grown !== undefined) f.player.setAttribute(PUPPIES, { [item]: { grown, fed } });
  await f.drop(item);
  assert.ok(f.follower()?.isRegistered(), "it follows");
  assert.equal(f.amount(item), 0);
  f.messages.length = 0;
  return f;
}
const age = (f, item = PUPPY) => f.player.getAttribute(PUPPIES)?.[item] ?? null;

/** "Guess age.", read off the box: [age, time left]. */
async function guess(f) {
  await f.option("Interact");
  await f.choose("Guess age.");
  assert.equal(f.box()[0], "I wonder how old you are...");
  await f.goOn();
  const text = f.box()[0].replace(/<br>/g, " ").replace(/<[^>]*>/g, "");
  await f.goOn();
  return text.match(/^After taking a good look at your puppy, you estimate their age is (.*)\. They will grow into a dog in (.*), assuming you keep feeding them\.$/).slice(1);
}

test("three hours at its owner's heels, fed when it asks, make a dog; the warnings, the stop and the age on the way", async (t) => {
  const f = await walking(t, { items: [[2309, 20]] }); // Bread
  assert.deepEqual([f.out(), f.varbits(), await guess(f)], [PUPPY_NPC, [0, 0], ["0 minutes", "3 hours  00 minutes"]]);
  f.messages.length = 0;
  const heard = [];
  for (let minute = 1; minute <= 33; minute++) {
    await f.minutes(1);
    heard.push(...f.messages.splice(0).map((line) => [minute, line]));
  }
  assert.deepEqual(heard, [[15, HUNGRY], [25, VERY_HUNGRY], [30, STOPPED]]);
  assert.deepEqual([age(f), f.varbits()], [{ grown: 30, fed: 30 }, [30, 30]], "and there it stays");
  await f.feed(2309);
  assert.deepEqual([f.messages, f.amount(2309), age(f), f.varbits()], [["You feed your puppy."], 19, { grown: 30, fed: 0 }, [30, 0]]);
  assert.deepEqual(await guess(f), ["30 minutes", "2 hours 30 minutes"]);
  let minutes = 30;
  while (f.out() === PUPPY_NPC && minutes < 300) {
    await f.minutes(1);
    minutes += 1;
    if (f.varbits()[1] === 14) await f.feed(2309);
    if (minutes === 97) assert.deepEqual(await guess(f), ["1 hour 37 minutes", "1 hour 23 minutes"]);
  }
  assert.equal(minutes, 180);
  assert.deepEqual([f.out(), f.messages.at(-1), age(f), f.varbits()], [DOG_NPC, GREW, null, [0, 0]]);
  assert.ok(!f.messages.includes(HUNGRY), "fed in time, it never asked");
  const dog = f.follower();
  await f.minutes(40);
  assert.ok(f.follower() === dog && f.messages.at(-1) === GREW, "a dog needs no food");
});

test("each of the 36 coats becomes the dog of its own breed and coat, whose item it is picked up as and dropped from", async (t) => {
  assert.equal(new Set(COATS.flat()).size, 72);
  const f = await join(t);
  const name = (npc) => f.core.CacheDefinitions.getNpc(npc).name, coat = (npc) => f.core.CacheDefinitions.getNpcNames().get(npc);
  for (const [puppy, dog] of COATS) {
    assert.equal(coat(puppy).replace("labrador_choco", "labrador_brown"), `${coat(dog)}_puppy`);
    assert.match(name(puppy).toLowerCase(), new RegExp(`^${name(dog).toLowerCase()} puppy$`));
    f.player.getInventory().adds(puppyItem(puppy), 1);
    f.player.setAttribute(PUPPIES, { [puppyItem(puppy)]: { grown: 179, fed: 7 } });
    await f.drop(puppyItem(puppy));
    assert.equal(f.out(), puppy);
    await f.minutes(1);
    assert.deepEqual([f.out(), f.messages.at(-1), age(f, puppyItem(puppy)), f.pack()], [dog, GREW, null, []], coat(dog));
    await f.option("Pick-up");
    assert.deepEqual([f.out(), f.pack()], [null, [dogItem(dog)]], coat(dog));
    await f.drop(dogItem(dog));
    assert.deepEqual([f.out(), f.pack()], [dog, []], coat(dog));
    await f.option("Pick-up");
    f.player.getInventory().resetItems();
  }
});

/** What they eat, one item at a time, and what is left of it. */
const EATEN = {
  Bread: [2309], Cake: [1891], "Meat pie, its dish too": [2327], "Frog spawn": [5004], Egg: [1944], Bones: [526], "Long bone": [10976], "Dragon bones": [536],
  "Guthix rest(4), the cup too": [4417], "Monkey bar": [4014], "Tuna potato": [7060], "Blighted manta ray": [24589], Shark: [385],
  "Cabbages(3)": [5464, 5462], "Cabbages(1)": [5460, 5418], "Potatoes(2)": [5422, 5420],
};
const UPSET = (name) => `Feeding the ${name} to your puppy would give them an upset stomach.`;
const POTION = "Magical potions are not famous for their nutritional substance. Try some proper food.";
const REFUSED = {
  4561: UPSET("purple sweets"), 10476: UPSET("purple sweets"), 1973: UPSET("chocolate bar"), 1897: UPSET("chocolate cake"), 1901: UPSET("chocolate slice"),
  1957: UPSET("onion"), 5444: UPSET("onions"), 1550: UPSET("garlic"), 1987: UPSET("grapes"), 1993: UPSET("jug of wine"), 1917: UPSET("beer"), 5747: UPSET("dwarven stout"),
  7054: UPSET("chilli potato"), 7058: UPSET("mushroom potato"), 2011: UPSET("curry"), 1961: UPSET("easter egg"),
  2434: POTION, 11429: POTION,
  317: NOT_KEEN, 3146: NOT_KEEN, 10879: NOT_KEEN, 1978: NOT_KEEN, 2313: NOT_KEEN, 5418: NOT_KEEN, 995: NOT_KEEN, 952: NOT_KEEN, 2310: NOT_KEEN, 34503: NOT_KEEN,
};

test("one item feeds once: the whole food, its dish with it, or the top cabbage of a sack", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12 });
  for (const [what, [item, left]] of Object.entries(EATEN)) {
    f.player.getInventory().resetItems();
    f.player.getInventory().adds(item, 1);
    f.player.setAttribute(PUPPIES, { [PUPPY]: { grown: 50, fed: 12 } });
    f.messages.length = 0;
    await f.feed(item);
    assert.deepEqual([f.pack(), age(f), f.varbits(), f.messages.filter((line) => !/music track/.test(line)), f.box()], [left ? [left] : [], { grown: 50, fed: 0 }, [50, 0], ["You feed your puppy."], null], what);
  }
});

test("what it won't eat is kept, each with its own line in a box", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12 });
  for (const [id, line] of Object.entries(REFUSED)) {
    f.player.getInventory().resetItems();
    f.player.getInventory().adds(Number(id), 1);
    f.messages.length = 0;
    await f.feed(Number(id));
    assert.deepEqual([f.box(), f.pack(), age(f).grown - age(f).fed], [[line, PUPPY], [Number(id)], 38], f.core.CacheDefinitions.getItem(Number(id)).name);
    await f.goOn();
    assert.equal(f.box(), null);
    assert.ok(!f.messages.includes("You feed your puppy."));
  }
  assert.equal(f.out(), PUPPY_NPC);
});

test("every name and gameval of the food data is one of the cache's", async (t) => {
  const { core } = await join(t), cache = core.CacheDefinitions;
  const names = new Set(Array.from({ length: cache.getCounts().items }, (_, id) => (cache.hasItem(id) ? cache.getItem(id)?.name?.replace(/ ?\(m?\d*\)$/, "") : null)));
  assert.deepEqual(Object.values(DOG_FOOD.upset).flat().filter((name) => !names.has(name)), []);
  assert.deepEqual([...DOG_FOOD.eats, DOG_FOOD.emptySack, ...DOG_FOOD.sacks.flatMap((sack) => [1, 10].map((held) => `sack_${sack}_${held}`))].filter((name) => !Number.isInteger(cache.getObjId(name))), []);
});

test("two meals in one tick, a slot that changed and a stack: each click feeds what it was made with, once", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12, items: [2309, 2309, 995] });
  await f.send([f.use(2309), f.use(2309)], 4);
  assert.deepEqual([f.amount(2309), age(f).fed, f.messages.filter((line) => line === "You feed your puppy.").length], [1, 0, 1]);
  const stale = f.use(2309);
  f.player.getInventory().resetItems();
  f.player.getInventory().adds(1891, 1);
  f.messages.length = 0;
  await f.send({ ...stale, slot: 0 }, 4);
  assert.deepEqual([f.pack(), f.messages, f.box()], [[1891], [], null]);
});

const ALAN = 30973;
const ALAN_ASKS = ["Are you sure you wish to feed your puppy alan's bones?", PUPPY], ALAN_EATEN = ["You feed your puppy alan's bones. Something feels wrong about all of this.", PUPPY];

test("Alan's bones are asked about first: No keeps them, Yes feeds them", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12, items: [ALAN] });
  await f.feed(ALAN);
  assert.deepEqual(f.box(), ALAN_ASKS);
  await f.press(0);
  assert.deepEqual([f.box(), f.messages.at(-1), f.pack(), age(f).fed], [null, "It would feel wrong to do so", [ALAN], 12]);
  await f.feed(ALAN);
  await f.press(1);
  assert.deepEqual([f.box(), f.pack(), age(f).fed], [ALAN_EATEN, [], 0]);
  await f.press(1);
  assert.equal(f.box(), null);
});

/** What can happen while the question about Alan's bones waits; the answer then does nothing, or feeds once. */
const MEANWHILE = {
  "moved away": (f) => f.player.moveTo(new f.core.Location(3230, 3230, 0)),
  "at 0 Hitpoints": (f) => f.player.setHitpoints(0),
  "the puppy picked up": (f) => Pets.pickup(f.player, f.follower()),
  "the puppy taken out of the world": (f) => f.core.World.getNpcs().remove(f.follower()),
  "another follower in its place": (f) => { Pets.pickup(f.player, f.follower()); f.player.getInventory().adds(BLACK_LABRADOR, 1); Pets.drop(f.player, BLACK_LABRADOR); },
  "the puppy grown up": async (f) => { f.player.setAttribute(PUPPIES, { [PUPPY]: { grown: 179, fed: 12 } }); await f.minutes(1); },
  "the bones gone": (f) => f.player.getInventory().deleteNumber(ALAN, 1),
  "other bones in the slot": (f) => { const at = f.slotOf(ALAN); f.player.getInventory().setItem(at, new f.core.Item(526, 1)); },
};
const BONES_ONLY = ["moved away", "the bones gone", "other bones in the slot"];

/** The clicks that let a puppy go, in order; each answers whether there was something to click. */
const RELEASE = [(f) => f.choose("Release."), (f) => f.press(1), (f) => f.goOn(), (f) => f.goOn(), (f) => f.goOn()];

test("letting a puppy go, cut short before any of its clicks: it stays, or whoever took its place does", async (t) => {
  for (const [what, change] of Object.entries(MEANWHILE).filter(([name]) => !BONES_ONLY.includes(name))) {
    for (let step = 0; step < RELEASE.length; step++) {
      const at = `${what}, before click ${step + 1}`;
      const f = await walking(t, { grown: 50, fed: 12, items: [ALAN] });
      await f.option("Interact");
      for (const click of RELEASE.slice(0, step)) await click(f);
      await change(f);
      const before = [f.out(), f.pack(), age(f)];
      if (step === 0) await f.send({ type: "dialogue_continue", widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: 3 });
      else for (const click of RELEASE.slice(step)) if (f.box()) await click(f);
      await f.ticks(2);
      assert.deepEqual([[f.out(), f.pack(), age(f)], f.messages.filter((line) => /run away/.test(line))], [before, []], at);
      f.leaveWorld();
    }
  }
});

test("a guess at its age that comes late says nothing", async (t) => {
  for (const what of ["at 0 Hitpoints", "the puppy picked up", "another follower in its place", "the puppy grown up"]) {
    const f = await walking(t, { grown: 50, fed: 12, items: [ALAN] });
    await f.option("Interact");
    await f.choose("Guess age.");
    await MEANWHILE[what](f);
    await f.goOn();
    assert.ok(!/their age is/.test(f.box()?.[0] ?? ""), what);
    f.leaveWorld();
  }
});

for (const [what, change] of Object.entries(MEANWHILE)) {
  test(`a late Yes to Alan's bones, ${what}: nothing is eaten`, async (t) => {
    const f = await walking(t, { grown: 50, fed: 12, items: [ALAN] });
    await f.feed(ALAN);
    assert.deepEqual(f.box(), ALAN_ASKS);
    await change(f);
    const before = [f.pack(), age(f)];
    await f.press(1);
    assert.deepEqual([f.pack(), age(f)], before);
    assert.ok(!f.messages.some((line) => /You feed/.test(line)));
    assert.notDeepEqual(f.box(), ALAN_EATEN);
  });
}

test("somebody else's puppy eats nothing, and one that is gone neither", async (t) => {
  const owner = await walking(t, { grown: 50, fed: 12 }), npc = owner.follower();
  const other = await join(t, { items: [2309], at: [3221, 3219] });
  await other.send(other.use(2309, npc), 6);
  assert.deepEqual([other.amount(2309), age(owner), age(other)], [1, { grown: 50, fed: 12 }, null]);
  assert.ok(!other.messages.includes("You feed your puppy."));
  owner.player.getInventory().adds(2309, 1);
  const stale = owner.use(2309, npc);
  await owner.option("Pick-up", npc);
  owner.messages.length = 0;
  await owner.send(stale, 6);
  assert.deepEqual([owner.amount(2309), age(owner), owner.messages.filter((line) => /feed/.test(line))], [1, { grown: 50, fed: 12 }, []]);
});

test("two puppies side by side keep their own ages, meals and changes", async (t) => {
  const one = await walking(t, { grown: 178, fed: 12, items: [2309] }), two = await walking(t, { grown: 178, fed: 28, at: [3224, 3218], items: [2309] });
  await one.feed(2309);
  await one.minutes(3);
  assert.deepEqual([one.out(), one.messages.at(-1), age(one), one.varbits()], [DOG_NPC, GREW, null, [0, 0]]);
  assert.deepEqual([two.out(), age(two), two.varbits(), two.amount(2309)], [DOG_NPC, null, [0, 0], 1]);
  assert.deepEqual(two.messages.filter((line) => /puppy/.test(line)), [GREW]);
});

test("its age stands still in the pack, in the bank and while nobody is logged in, and goes on from there", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12 });
  await f.minutes(2);
  assert.deepEqual(age(f), { grown: 52, fed: 14 });
  await f.option("Pick-up");
  await f.minutes(3);
  assert.deepEqual([f.pack(), age(f)], [[PUPPY], { grown: 52, fed: 14 }]);
  f.player.getInventory().deleteNumber(PUPPY, 1);
  f.player.getBank(0).adds(PUPPY, 1);
  await f.minutes(1);
  const banked = await join(t, { save: saved(f) });
  banked.player.getBank(0).deleteNumber(PUPPY, 1);
  banked.player.getInventory().adds(PUPPY, 1);
  await banked.drop(PUPPY);
  assert.deepEqual([age(banked), banked.varbits()], [{ grown: 52, fed: 14 }, [52, 14]]);
  await banked.minutes(1);
  assert.deepEqual([age(banked), banked.messages.at(-1)], [{ grown: 53, fed: 15 }, HUNGRY]);
  // Logged out and in with it at their heels: saved as it follows, and by a real logout.
  const save = saved(banked);
  const back = await join(t, { save });
  await back.ticks(2);
  assert.deepEqual([back.out(), age(back), back.varbits()], [PUPPY_NPC, { grown: 53, fed: 15 }, [53, 15]]);
  await back.minutes(1);
  assert.deepEqual(age(back), { grown: 54, fed: 16 });
});

test("a logout on any tick of the minute neither loses the puppy nor grows it, and it isn't counted twice", async (t) => {
  for (const wait of [0, 1, 50, 97, 98, 99]) {
    const f = await walking(t, { grown: 178, fed: 3 });
    await f.ticks(wait);
    const before = age(f).grown;
    f.player.requestLogout();
    for (let i = 0; i < 40 && f.player.isRegistered(); i++) await f.ticks(1);
    assert.equal(f.player.isRegistered(), false, `logged out, ${wait}`);
    const back = await join(t, { save: saved(f) });
    await back.ticks(2);
    assert.deepEqual([back.out(), back.pack()], [PUPPY_NPC, []], `after ${wait}`);
    assert.ok(age(back).grown === before || age(back).grown === before + 1, `after ${wait}: ${JSON.stringify(age(back))}`);
    await back.minutes(2);
    assert.deepEqual([back.out(), back.pack()], [DOG_NPC, []], `after ${wait}`);
  }
});

test("a logout as it becomes a dog brings the dog back, once", async (t) => {
  for (const wait of [94, 95, 96, 97, 98, 99, 100, 101]) {
    const f = await join(t, { items: [PUPPY] });
    f.player.setAttribute(PUPPIES, { [PUPPY]: { grown: 179, fed: 3 } });
    await f.send({ type: "inventory_action", itemId: PUPPY, slot: 0, widgetId: PACK, option: "Drop", optionIndex: 5 }, 0);
    await f.ticks(wait);
    const back = await join(t, { save: saved(f) });
    await back.ticks(2);
    assert.ok([PUPPY_NPC, DOG_NPC].includes(back.out()) && !back.pack().length, `after ${wait}`);
    assert.equal(back.out() === DOG_NPC, age(back) === null, `after ${wait}`);
  }
});

test("a server stop as it follows keeps the puppy and its age", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12 });
  await f.minutes(1);
  const back = await join(t, { save: saved(f) });
  assert.deepEqual([back.out(), age(back)], [PUPPY_NPC, { grown: 51, fed: 13 }]);
});

test("a saved value with damaged parts: those start at 0, the sound ones stay, and the puppy goes on", async (t) => {
  const odd = [undefined, null, "12", -1, 1.5, 1e9, NaN, Infinity, true, [], [5], {}, { valueOf: 3 }, { toString: 1 }];
  for (const value of odd) {
    for (const [entry, want] of [
      [{ grown: value, fed: 4 }, { grown: 1, fed: 5 }],
      [{ grown: 90, fed: value }, { grown: 91, fed: 1 }],
      [value, { grown: 1, fed: 1 }],
    ]) {
      const f = await join(t, { items: [PUPPY] });
      const other = { grown: 7, fed: 2 };
      f.player.setAttribute(PUPPIES, { [PUPPY]: entry, [BLACK_LABRADOR]: other });
      await f.drop(PUPPY);
      assert.equal(f.out(), PUPPY_NPC);
      assert.deepEqual(f.varbits(), [want.grown - 1, want.fed - 1]);
      await f.minutes(1);
      assert.deepEqual([age(f), age(f, BLACK_LABRADOR)], [want, other], `${String(JSON.stringify(entry))}`);
      f.leaveWorld();
    }
  }
  for (const whole of ["x", 5, true, [], [{ grown: 3 }], { toString: 1 }]) {
    const f = await join(t, { items: [PUPPY] });
    f.player.setAttribute(PUPPIES, whole);
    await f.drop(PUPPY);
    await f.minutes(1);
    assert.deepEqual([age(f), await guess(f)], [{ grown: 1, fed: 1 }, ["1 minute", "2 hours 59 minutes"]], JSON.stringify(whole));
    f.leaveWorld();
  }
});

test("a transformed player's puppy waits, and so does one whose owner lies dead as the minute ends", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12 });
  f.player.setNpcTransformationId(3223);
  await f.minutes(4);
  assert.deepEqual(age(f), { grown: 50, fed: 12 });
  f.player.setNpcTransformationId(-1);
  await f.minutes(1);
  assert.deepEqual(age(f), { grown: 51, fed: 13 });

  const g = await walking(t, { grown: 50, fed: 12 });
  for (let i = 0; i < MINUTE && age(g).grown === 50; i++) await g.ticks(1); // from here a minute ends every 100 ticks
  await g.ticks(97);
  g.player.setHitpoints(0);
  g.player.appendDeath();
  await g.ticks(4);
  assert.deepEqual([g.player.getHitpoints(), age(g)], [0, { grown: 51, fed: 13 }], "the minute has ended with its owner dead");
  await g.ticks(100);
  assert.deepEqual([g.player.getHitpoints() > 0, age(g)], [true, { grown: 52, fed: 14 }], "the next one counts");
});

test("its owner's death leaves a puppy theirs and its age as it was; a dog runs off", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12 });
  f.player.setHitpoints(0);
  f.player.appendDeath();
  await f.ticks(20);
  assert.ok(f.player.getHitpoints() > 0, "respawned");
  assert.equal(f.out(), PUPPY_NPC);
  assert.ok(f.follower().isRegistered());
  assert.ok(!f.messages.includes("Your pet runs off."));
  await f.minutes(1);
  assert.deepEqual(age(f), { grown: 51, fed: 13 });

  const g = await walking(t, { item: DOG });
  g.player.setAttribute(CAT, { itemId: 1555, growth: 40, hunger: 7 });
  g.player.setHitpoints(0);
  g.player.appendDeath();
  await g.ticks(20);
  assert.deepEqual([g.out(), g.pack().includes(DOG), g.messages.includes("Your pet runs off.")], [null, false, true]);
  assert.deepEqual(g.player.getAttribute(CAT), { itemId: 1555, growth: 40, hunger: 7 }, "a kitten in the bank keeps its age");
});

test("a safe death, in Ferox Enclave's free-for-all arena, loses no dog; one a raid counts as unsafe does", async (t) => {
  const f = await walking(t, { item: DOG, at: ARENA });
  f.player.setHitpoints(0);
  f.player.appendDeath();
  await f.ticks(20);
  assert.ok(f.player.getHitpoints() > 0, "respawned");
  assert.deepEqual([f.out(), f.follower().isRegistered(), f.messages.includes("Your pet runs off.")], [DOG_NPC, true, false]);
  // A raid keeps the items itself and calls its deaths dangerous: the event as PlayerDeath.ts sends it. A raid played: grown-dog-raid-death.test.cjs.
  PM.emitCustomEvent("player:died", { player: f.player, killer: null, itemsLost: false, dangerous: true, groupDangerous: true, area: null });
  assert.deepEqual([f.out(), f.messages.at(-1)], [null, "Your pet runs off."]);
});

test("a grown dog follows, is petted, digs, eats, has its own menu and can be let go", async (t) => {
  const f = await walking(t, { item: DOG, items: [2309, 1957] });
  await f.option("Interact");
  assert.deepEqual(f.menu(), { title: "Interact with dog", options: ["Pet.", "Release."] });
  await f.choose("Pet.");
  await f.option("Pet");
  await f.feed(2309);
  assert.deepEqual([f.amount(2309), f.messages.at(-1), age(f)], [0, "You feed your dog.", null]);
  await f.feed(1957);
  assert.deepEqual(f.box(), ["Feeding the onion to your dog would give them an upset stomach.", DOG]);
  await f.goOn();
  f.player.moveTo(new f.core.Location(3230, 3222, 0));
  await f.ticks(6);
  assert.ok(f.follower().getLocation().isWithinDistance(f.player.getLocation(), 2), "it follows");
  await f.option("Interact");
  await f.choose("Release.");
  assert.deepEqual(f.box(), ["Are you sure you want to release your dog?", DOG]);
  await f.press(1);
  for (let i = 0; i < 6 && f.box(); i++) await f.goOn();
  await f.ticks(3);
  assert.deepEqual([f.out(), f.pack().includes(DOG), f.messages.at(-1)], [null, false, "Your dog has run away."]);
});

test("a grown dog digs up a clue scroll's step, without a spade", async (t) => {
  await boot();
  const step = Clues.data(medium).steps.find((entry) => entry.family === "coordinate" && entry.target === "coord" && !entry.encounter);
  const f = await walking(t, { item: DOG, at: [step.location.x, step.location.y, step.location.z] });
  f.player.getInventory().setItem(0, new f.core.Item(step.itemId, 1).setMetaValue(Clues.metaKey(medium), { version: 1, token: "dog", revision: 0, completed: 1, length: 4, row: step.row }));
  await f.option("Dig");
  assert.equal(f.player.getInventory().getItems()[0].getMetaValue(Clues.metaKey(medium)).completed, 2);
  assert.equal(f.out(), DOG_NPC);
});

test("letting a puppy go forgets its age; a new one from Chase starts at 0", async (t) => {
  const f = await walking(t, { grown: 50, fed: 12, items: [[995, 400]], quests: { "A Ruff Situation": "complete" } });
  await f.option("Interact");
  await f.choose("Release.");
  await f.press(1);
  for (let i = 0; i < 6 && f.box(); i++) await f.goOn();
  await f.ticks(3);
  assert.deepEqual([f.out(), f.messages.at(-1), f.player.getAttribute(PUPPIES)], [null, "Your puppy has run away.", null]);
  assert.deepEqual(f.varbits(), [0, 0], "and the client forgets it too");
  f.player.setAttribute(PUPPIES, { [BLACK_LABRADOR]: { grown: 90, fed: 3 } });
  // One lost another way leaves its minutes behind: the next of its coat doesn't take them over, but a second beside a live one does.
  const chase = f.core.NPC.create(f.core.NpcIdentifiers.CHASE, new f.core.Location(3222, 3219, 0));
  f.core.World.getNpcs().add(chase);
  t.after(() => f.core.World.getNpcs().remove(chase));
  await f.ticks(2);
  const buy = async () => {
    await f.option("Talk-to", chase);
    for (let i = 0; i < 6 && f.player.getInterfaceId() !== 227; i++) await f.goOn();
    assert.equal(f.player.getInterfaceId(), 227, "the shelter's choice of puppies");
    const click = (child, slot) => f.send({ type: "widget_action", widgetId: (227 << 16) | child, groupId: 227, childId: child, buttonNum: 1, slot, itemId: -1 });
    await click(BUY.breeds, BUY.labrador * 5);
    await click(BUY.colours, 2 * 2);
    await click(BUY.confirm, 9);
    await f.goOn();
    assert.equal(f.box()[0], "Pay 200 Coins?");
    await f.press(1);
    await f.goOn();
  };
  await buy();
  assert.deepEqual([f.amount(BLACK_LABRADOR), age(f, BLACK_LABRADOR), f.amount(995)], [1, null, 200]);
  f.player.setAttribute(PUPPIES, { [BLACK_LABRADOR]: { grown: 90, fed: 3 } });
  await buy();
  assert.deepEqual([f.amount(BLACK_LABRADOR), age(f, BLACK_LABRADOR), f.amount(995)], [2, { grown: 90, fed: 3 }, 0]);
});
