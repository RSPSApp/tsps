// From server/: node --test tests/dairy-cow.test.cjs (after yarn build).
// The dairy cow's failed cowbell steal, its bottomless milk bucket after the last empty bucket, and milking with no
// bucket. Real players clicking the map's own cows; recordings are cited at each test.
const assert = require("node:assert/strict");
const { test, before, after, beforeEach, afterEach } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { worldTick } = require("./capture-diff.cjs");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const RELLEKKA = { cow: [2678, 3670], id: 8689, from: [2677, 3670, 0] };
const WEST_FARM = { cow: [3172, 3317], id: 8689, from: [3171, 3317, 0] };
const GILLIES = [
  { cow: [3253, 3271], id: 60788, from: [3253, 3270, 0] },
  { cow: [3252, 3275], id: 60788, from: [3252, 3274, 0] },
];
const ZANARIS = { cow: [2435, 4450], id: 12111, from: [2434, 4450, 0], milk: 2 };
const FAIL = 0.99, SUCCEED = 0;
const random = Math.random;
let I;

before(async () => {
  h.key = "cold_war";
  await h.setup([RELLEKKA, WEST_FARM, ...GILLIES, ZANARIS].map(({ cow }) => cow));
  I = h.core.ItemIdentifiers;
});
beforeEach(() => { Math.random = random; });
afterEach(() => { Math.random = random; });
after(() => h.teardown());

const ticks = (f, count) => { for (let i = 0; i < count; i++) worldTick(h, f); };
const tile = (f) => [f.player.getLocation().getX(), f.player.getLocation().getY()];
const texts = (f) => f.messages.map((m) => m.text);
const amount = (f, id) => f.player.getInventory().getAmount(id);
const click = (f, { cow, id }, op) => f.connection.dispatch([{ type: "object_option", id, x: cow[0], y: cow[1], clickType: op }]);

function player(t, at, { items = [], stage = 5, amulet = null } = {}) {
  const f = h.actor(t, { done: [], stage, items, at: at.from });
  f.player.getSkillManager().setMaxLevels(h.core.Skill.THIEVING, 50);
  f.player.getSkillManager().setCurrentLevel(h.core.Skill.THIEVING, 50, false);
  if (amulet) f.player.getEquipment().setItem(h.core.Equipment.AMULET_SLOT, new h.core.Item(amulet, 1));
  ticks(f, 6);
  f.sounds = [];
  f.graphics = [];
  const graphic = f.player.performGraphic.bind(f.player);
  f.player.performGraphic = (g) => { if (g) f.graphics.push({ tick: f.tick, id: g.getId(), height: g.getHeight() }); return graphic(g); };
  f.stolen = 0;
  const watch = (event) => { if (event.player === f.player) f.stolen++; };
  PM.createApi("DairyCowStolenObserver").onCustomEvent("dairy-cow:cowbell-stolen", watch);
  const sender = f.player.getPacketSender(), send = sender.sendSoundEffect;
  sender.sendSoundEffect = (...args) => { f.sounds.push({ tick: f.tick, id: args[0] }); return send.apply(sender, args); };
  return f;
}

const failures = (f) => texts(f).filter((text) => text === "You fail to steal a cowbell.").length;
/** Clicks Steal-cowbell with the chance roll `roll` and the side roll `side`; f.op is the tick the lines or the grab came. */
async function steal(f, roll, side = 0) {
  f.player.getClickDelay().elapsedTime = () => true; // ticks run faster here than its real-time second
  const from = f.animations.length, lines = failures(f);
  // The side is rolled after the lines.
  Math.random = () => failures(f) > lines ? side : roll;
  await click(f, RELLEKKA, 2);
  for (let i = 0; i < 5 && f.animations.length === from; i++) worldTick(h, f);
  Math.random = random;
  f.op = f.animations[from]?.tick;
}

test("a failed cowbell steal kicks the player a tile sideways at once, and MOO comes with 1 damage two ticks later", async (t) => {
  // rsprox 75 ticks 20202-20204 (north), 20210-20212 and 910449 ticks 11324-11326 (south).
  for (const [side, landed] of [[0, [2677, 3669]], [0.9, [2677, 3671]]]) {
    const f = player(t, RELLEKKA);
    const slides = [], set = f.player.setForceMovement.bind(f.player);
    f.player.setForceMovement = (slide) => { if (slide) slides.push(slide); return set(slide); };
    const hitpoints = f.player.getHitpoints();
    await steal(f, FAIL, side);
    assert.deepEqual(texts(f).slice(-2), ["You fail to steal a cowbell.", "The cow kicks you and stuns you!"]);
    assert.deepEqual(f.messages.slice(-2).map((m) => m.tick), [f.op, f.op], "with the kick");
    assert.deepEqual(f.animations.filter((a) => a.tick === f.op).map((a) => a.id), [1157], "the flyback alone");
    assert.deepEqual(f.sounds.map((s) => s.id), [2727]);
    assert.deepEqual(f.graphics, [{ tick: f.op, id: 245, height: 124 }], "the stun spot animation, high, on the click tick");
    assert.deepEqual(tile(f), landed);
    assert.equal(slides.length, 1);
    assert.deepEqual([slides[0].getStart().getX(), slides[0].getStart().getY(), slides[0].getEnd().getX(), slides[0].getEnd().getY()],
      [2677, 3670, 0, landed[1] - 3670]);
    assert.deepEqual([slides[0].getSpeed(), slides[0].getReverseSpeed(), slides[0].getDirection()], [0, 45, 1], "45 cycles, facing east");
    assert.equal(h.shown(f), null, "no MOO yet");
    ticks(f, f.op + 1 - f.tick);
    assert.equal(h.shown(f), null, "nor a tick later");
    assert.equal(f.player.getHitpoints(), hitpoints);
    ticks(f, 1);
    assert.deepEqual(h.shown(f), { who: "Dairy cow", text: "MOO", npcId: 5842 });
    ticks(f, 1);
    assert.equal(f.player.getHitpoints(), hitpoints - 1);
    assert.equal(f.player.getForceMovement(), null);
    await h.continueLine(f);
    assert.equal(h.shown(f), null, "MOO can be clicked away while stunned");
    assert.equal(amount(f, I.COWBELLS), 0);
    assert.equal(f.stolen, 0, "a failed steal is not a stolen cowbell (the league deed counts the event)");
  }
});

test("the kick leaves the player in place when neither side has room", async (t) => {
  const f = player(t, RELLEKKA);
  t.mock.method(h.core.RegionManager, "canMove", () => false);
  await steal(f, FAIL);
  assert.deepEqual(tile(f), [2677, 3670]);
  assert.equal(texts(f).at(-1), "The cow kicks you and stuns you!");
});

test("the stun holds a second steal off for 8 ticks", async (t) => {
  // rsprox 75: failed at tick 20202 and again at 20210.
  const f = player(t, RELLEKKA);
  await steal(f, FAIL);
  const first = f.op;
  ticks(f, 6);
  await steal(f, FAIL);
  assert.equal(failures(f), 1, "still stunned");
  ticks(f, Math.max(0, first + 8 - f.tick));
  await steal(f, FAIL);
  assert.equal(failures(f), 2);
});

test("a cowbell comes a tick after the grab", async (t) => {
  // rsprox 976042 ticks 2439-2440 and 971238 ticks 2786-2787, normal worlds.
  const f = player(t, RELLEKKA);
  await steal(f, SUCCEED);
  assert.deepEqual(f.animations.filter((a) => a.tick === f.op).map((a) => a.id), [832]);
  assert.deepEqual(f.sounds.map((s) => s.id), [2581]);
  assert.equal(amount(f, I.COWBELLS), 0);
  assert.equal(f.stolen, 0, "not before the bell");
  ticks(f, 1);
  assert.equal(amount(f, I.COWBELLS), 1);
  assert.equal(f.stolen, 1, "one dairy-cow:cowbell-stolen event, with the bell");
  assert.deepEqual(f.messages.at(-1), { tick: f.op + 1, text: "You steal a cowbell." });
  assert.equal(f.player.getSkillManager().getCurrentLevel(h.core.Skill.THIEVING), 50);
});

test("the Zanaris cow talks, and gives its bell once the talk is through", async (t) => {
  // rsprox 424 ticks 12021 and 12122-12141, a normal world.
  const f = player(t, ZANARIS);
  Math.random = () => FAIL; // nothing is rolled
  const heads = [], sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation;
  sender.sendInterfaceAnimation = (...args) => { heads.push(args[1]); return animate.apply(sender, args); };
  const said = (op) => h.converse(f, async () => {
    await click(f, ZANARIS, op);
    h.ticks(f, 3);
    assert.equal(amount(f, I.COWBELLS), 0, "not before the talk is through");
  });
  assert.deepEqual(await said(1), ["Dairy cow: What are yooo interrupting me for? Can't you see I'm working here?"]);
  assert.equal(amount(f, I.COWBELLS), 0);
  const xp = f.player.getSkillManager().getExperience(h.core.Skill.THIEVING);
  assert.deepEqual(await said(4), [
    "Dairy cow: Moo, what do yoooou think you're doing?",
    "PLAYER: Err... Nothing. Just checking that your cowbell was working. Don't want you to get lost!",
    "Dairy cow: How exactly am I going to get lost when I'm tied down? What were yooo really doing?",
    "PLAYER: I don't think you'll believe me.",
    "Dairy cow: I'm a talking cow, I'll believe almost anything.",
    "PLAYER: Fine. I need the bell to trick some penguins into helping me get into their secret lair.",
    "Dairy cow: Well why didn't you say so? I've got a ton of these things. Go ahead and take the bell.",
  ]);
  assert.deepEqual(heads, [615, 614, 576, 615, 592, 614, 611, 615]);
  assert.equal(amount(f, I.COWBELLS), 1);
  assert.equal(texts(f).at(-1), "You take the cow's bell.");
  assert.equal(f.player.getSkillManager().getExperience(h.core.Skill.THIEVING), xp, "no Thieving XP");
  assert.equal(f.stolen, 0);
});

test("before Cold War the cowbell is refused in a message box", async (t) => {
  // rsprox 911400 tick 588, a Deadman world.
  const f = player(t, RELLEKKA, { stage: 0 });
  await click(f, RELLEKKA, 2);
  ticks(f, 3);
  assert.deepEqual(h.shown(f), { who: "StatementDialogue", text: "You need to have started the Cold War quest to attempt this.", npcId: undefined });
  assert.deepEqual(f.animations, []);
});

test("after the last empty bucket the milking goes on into a bottomless milk bucket", async (t) => {
  // rsprox 911393, a normal world: last bucket at tick 1652, then 1659, 1666 and 1673. Wiki: 6 with the amulet.
  for (const [amulet, wait] of [[null, 7], [I.COWBELL_AMULET, 6]]) {
    const f = player(t, WEST_FARM, { items: [I.BUCKET, I.BUCKET, I.BOTTOMLESS_MILK_BUCKET_EMPTY_], amulet });
    const uses = () => f.player.getInventory().getItems().find((item) => item?.getId() === I.BOTTOMLESS_MILK_BUCKET)?.getMetaValue("bottomless-milk")?.uses ?? 0;
    await click(f, WEST_FARM, 1);
    ticks(f, 4 + 8 + 3 * wait);
    const at = f.messages.filter((m) => m.text === "You milk the cow.").map((m) => m.tick);
    assert.deepEqual(at.slice(1).map((tick, i) => tick - at[i]).slice(0, 4), [8, wait, wait, wait], `amulet ${amulet}`);
    assert.deepEqual([amount(f, I.BUCKET), amount(f, I.BUCKET_OF_MILK), uses()], [0, 2, at.length - 2]);
  }
});

test("a full bottomless milk bucket, or one of another milk, ends the milking with the last bucket", async (t) => {
  for (const meta of [{ uses: 10000, type: "BUCKET_OF_MILK" }, { uses: 5, type: "CHOCOLATEY_MILK" }]) {
    const f = player(t, WEST_FARM, { items: [I.BUCKET] });
    const bottomless = new h.core.Item(I.BOTTOMLESS_MILK_BUCKET, 1);
    bottomless.setMetaValue("bottomless-milk", { ...meta, type: I[meta.type] });
    f.player.getInventory().addItem(bottomless);
    await click(f, WEST_FARM, 1);
    ticks(f, 25);
    assert.equal(texts(f).filter((text) => text === "You milk the cow.").length, 1, meta.type);
    assert.equal(bottomless.getMetaValue("bottomless-milk").uses, meta.uses);
  }
});

test("milking without a bucket: Gillie Groats speaks at her two cows, the others give the line", async (t) => {
  // rsprox 3179 ticks 11994-12002 and 911370 tick 2524, normal worlds; 227/00090 (west of Lumbridge); 232/00424 (Zanaris).
  const who = "Gillie Groats the Milkmaid";
  for (const cow of GILLIES) {
    const f = player(t, cow);
    const heads = [], sender = f.player.getPacketSender(), animate = sender.sendInterfaceAnimation;
    sender.sendInterfaceAnimation = (...args) => { heads.push(args[1]); return animate.apply(sender, args); };
    const said = await h.converse(f, async () => {
      await click(f, cow, 1);
      h.ticks(f, 3);
    });
    assert.deepEqual(said, [
      `${who}: Tee hee! You've never milked a cow before, have you?`,
      "PLAYER: Erm... No. How could you tell?",
      `${who}: Because you're spilling milk all over the floor. What a waste! You need something to hold the milk.`,
      "PLAYER: Ah yes, I really should have guessed that one, shouldn't I?",
      `${who}: You're from the city, aren't you... Try it again with an empty bucket.`,
      "PLAYER: Right, I'll do that.",
    ]);
    assert.deepEqual(heads, [605, 554, 606, 589, 606, 588]);
    assert.ok(!texts(f).includes("You'll need an empty bucket to collect the milk."));
  }
  for (const cow of [WEST_FARM, RELLEKKA, ZANARIS]) {
    const f = player(t, cow);
    await click(f, cow, cow.milk ?? 1);
    ticks(f, 3);
    assert.equal(h.shown(f), null);
    assert.equal(texts(f).at(-1), "You'll need an empty bucket to collect the milk.");
  }
});
