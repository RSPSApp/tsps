const assert = require("node:assert/strict");
const path = require("node:path");
const { test } = require("node:test");

const { Server } = require("../dist/Server");
const { Dialogue } = require("../dist/game/model/dialogues/entries/Dialogue");
Server.installProductionPathResolver();

const { PluginManager } = require("../dist/plugins/PluginManager");
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { Player } = require("../dist/game/entity/impl/player/Player");
const Diaries = require("../plugins/achievements/AchievementDiaries.plugin");
const Progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
const Data = require("../plugins/achievements/diaries/Data.AchievementDiaries");
const Altars = require("../plugins/objects/Altars.plugin");
const Camulet = require("../plugins/items/Camulet.plugin");
const DesertFinish = require("../plugins/achievements/diaries/DesertFinish.AchievementDiaries");

let core = null;
let api = null;
let ready = null;
let Trophies = null;
let hard = false;

async function setup() {
  if (ready) return ready;
  ready = (async () => {
    await CachePipeline.initialize(path.resolve(__dirname, ".."));
    core = PluginManager.getCoreApi();
    // Dream Mentor gives these Lunar spells, and the Jaldraocht altar's Ancients need Desert Treasure I (Wiki);
    // the quest plugins are not loaded here.
    PluginManager.createApi("DreamMentorDone").onCustomEvent("quest:is-complete", (q) => { if (q.key === "dream_mentor" || q.key === "desert_treasure_i") q.complete = true; });
    core.ObjectDefinition.init();
    core.RegionManager.init();
    api = PluginManager.createApi("DesertDiaryFinishTest");
    require("../plugins/skills/construction/Core.Construction").init(api);
    Trophies = require("../plugins/skills/construction/Trophies.Construction");
    Diaries.register(api);
    Altars.register(api);
    Camulet.register(api);
    DesertFinish.register(api);
    Trophies.attachTrophies(api);
  })();
  return ready;
}

const DESERT = Data.BY_KEY.get("desert");
const done = (player, key) => Progress.doneTasks(player, DESERT).has(key);

function fakePlayer({ x = 3300, y = 3000, name = "desert-test" } = {}) {
  const attributes = new Map();
  const messages = [];
  const dialogues = [];
  const player = {
    messages,
    dialogues,
    getAttribute: (key) => attributes.get(key),
    setAttribute: (key, value) => attributes.set(key, value),
    sendMessage: (message) => messages.push(message),
    isRegistered: () => true,
    getDisplayName: () => name,
    getLocation: () => new core.Location(x, y, 0),
    isPlayer: () => true,
    getPrivateArea: () => null,
    getPacketSender: () => ({
      sendTypedMessage: (type, message) => messages.push(message),
      sendVarbit() {},
      sendTabInterface() {},
      sendInterfaceRemoval() {},
      sendString() {},
      sendChatboxInterface() { return this; },
      sendNpcHeadOnInterface() { return this; },
      sendInterfaceAnimation() { return this; },
    }),
    getDialogueManager: () => ({
      isActive: () => false,
      getCurrent: () => null,
      // The box logs its own chat line as it opens, as the real one does.
      startDialogues: (chain) => { dialogues.push(chain); Dialogue.sendBoxChatLine(player, chain.getDialogues().get(0)?.getText?.()); },
    }),
  };
  return player;
}

function actor(x, y, z = 0) {
  const player = new Player(null, new core.Location(x, y, z));
  player.setIndex(1000 + Math.floor(Math.random() * 1000));
  player.setUsername("desert-finish-test");
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  player.getSession = () => ({ sendClientPacket: () => true, write() {} });
  return player;
}

function interact(player, objectId, x, y, z = 0, clickType = 1) {
  const object = new core.GameObject(objectId, new core.Location(x, y, z), 10, 0, null);
  const event = { player, object, objectId, clickType, handled: false };
  PluginManager.emitObjectInteraction(event);
  return event;
}

test("Jaldraocht altar drains all Prayer and switches to Ancient Magicks, crediting the diary once", async () => {
  await setup();
  const player = actor(3232, 9310);
  player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 70);
  player.getSkillManager().setCurrentLevels(core.Skill.PRAYER, 70);
  player.setSpellbook(core.MagicSpellbook.NORMAL);

  const event = interact(player, 6552, 3232, 9311);
  assert.equal(event.handled, true);
  assert.equal(player.getSkillManager().getCurrentLevel(core.Skill.PRAYER), 0, "the altar drains every Prayer point");
  assert.equal(player.getSpellbook(), core.MagicSpellbook.ANCIENT, "the altar activates Ancient Magicks");
  assert.equal(done(player, "activate-ancient-magicks-at-the-altar-in-the-jal"), true);

  interact(player, 6552, 3232, 9311);
  assert.equal(player.getSpellbook(), core.MagicSpellbook.NORMAL, "using it again swaps back to the standard book");
  assert.equal(done(player, "activate-ancient-magicks-at-the-altar-in-the-jal"), true);
});

test("a Camulet rub teleports inside Enakhra's Temple, spends one shared charge and credits the diary on arrival", async (t) => {
  await setup();
  const arrivals = [];
  t.mock.method(core.TeleportHandler, "checkReqs", () => true);
  t.mock.method(core.TeleportHandler, "teleport", (player, target, type, warn, onArrival) => {
    arrivals.push([target.getX(), target.getY(), target.getZ()]);
    onArrival?.();
  });

  const player = fakePlayer();
  const item = new core.Item(core.ItemIdentifiers.CAMULET, 1);
  const event = { player, item, itemId: item.getId(), interfaceId: 0, option: "Rub", clickType: 4, handled: false };
  Camulet._test.onItemAction(event);

  assert.equal(event.handled, true);
  assert.deepEqual(arrivals, [[3105, 9315, 0]], "the wiki's inside-temple landing");
  assert.equal(Camulet._test.charges(player), 3, "one shared charge is spent on arrival");
  assert.equal(done(player, "teleport-to-enakhra-s-temple-with-the-camulet"), true);

  Camulet._test.setCharges(player, 0);
  arrivals.length = 0;
  Camulet._test.onItemAction({ ...event, handled: false });
  assert.equal(arrivals.length, 0, "an empty Camulet cannot teleport");
  assert.equal(player.messages.at(-2), "You rub the amulet...", "rsprox 3021, 3160, 3165: the rub message comes first");
  assert.equal(player.messages.at(-1), "Your Camulet has run out of teleport charges. You can renew them by applying camel dung.",
    "then the box's mesbox line (231/03021.txt:24821)");
  assert.equal(player.dialogues.at(-1).getDialogues?.()?.length ?? 1, 1, "the empty Camulet answers in a message box");

  player.setAttribute("quest.enakhras_lament.camulet-unlimited", 1);
  Camulet._test.setCharges(player, 0);
  Camulet._test.onItemAction({ ...event, handled: false });
  assert.deepEqual(arrivals, [[3105, 9315, 0]], "the upgraded Camulet teleports without spending a charge");
  assert.equal(Camulet._test.charges(player), 0);
});

test("a Camulet with the hard diary asks for the destination; Check-charge and ugthanki dung follow the live texts", async (t) => {
  await setup();
  const arrivals = [];
  t.mock.method(core.TeleportHandler, "checkReqs", () => true);
  t.mock.method(core.TeleportHandler, "teleport", (player, target, type, warn, onArrival) => {
    arrivals.push([target.getX(), target.getY(), target.getZ()]);
    onArrival?.();
  });
  const prompts = [];
  const player = fakePlayer();
  const originalPrompt = api.sendMultiChatboxPrompt;
  api.sendMultiChatboxPrompt = (who, title, ...rest) => prompts.push({ title, rest });
  const event = { player, item: new core.Item(core.ItemIdentifiers.CAMULET, 1), itemId: core.ItemIdentifiers.CAMULET, interfaceId: 0, option: "Rub", clickType: 4, handled: false };

  Camulet._test.onItemAction(event);
  assert.equal(prompts.length, 0, "without the hard diary the rub goes straight to the temple");
  assert.deepEqual(arrivals, [[3105, 9315, 0]]);

  api.onCustomEvent("diary:is-complete", (query) => { if (query.tier === "hard" && query.diary === "desert" && hard) query.complete = true; });
  hard = true;
  arrivals.length = 0;
  Camulet._test.onItemAction({ ...event, handled: false });
  assert.equal(arrivals.length, 0, "the prompt comes before any teleport");
  assert.equal(prompts[0].title, "Where would you like to teleport to?");
  assert.deepEqual(prompts[0].rest.filter((x) => typeof x === "string"), ["Enakhra's Temple.", "Enakhra's Temple Entrance.", "Nowhere."]);
  prompts[0].rest[3]();
  assert.deepEqual(arrivals, [[3191, 2924, 0]], "the entrance lands near the quarry");
  assert.equal(done(player, "teleport-to-enakhra-s-temple-with-the-camulet"), true);

  // Check-charge on an empty Camulet (rsprox 3021).
  Camulet._test.setCharges(player, 0);
  const check = { ...event, option: "Check-charge", handled: false };
  Camulet._test.onItemAction(check);
  assert.equal(check.handled, true);
  assert.equal(player.messages.at(-1), "Your Camulet has no charges left.<br>You can recharge it by applying camel dung.");

  // Wiki: a bucket of dung fully recharges and none is wasted on a full Camulet.
  const slots = [new core.Item(core.ItemIdentifiers.UGTHANKI_DUNG, 1)];
  player.getInventory = () => ({ setItem: (slot, item) => { slots[slot] = item; return { refreshItems() {} }; } });
  const dung = { player, usedItemId: core.ItemIdentifiers.UGTHANKI_DUNG, usedItemSlot: 0, usedWithItemId: core.ItemIdentifiers.CAMULET, usedWithItemSlot: 1, handled: false };
  Camulet._test.rechargeWithDung(dung);
  assert.equal(Camulet._test.charges(player), 4);
  assert.equal(slots[0].getId(), core.ItemIdentifiers.BUCKET, "the bucket comes back empty");
  slots[0] = new core.Item(core.ItemIdentifiers.UGTHANKI_DUNG, 1);
  Camulet._test.rechargeWithDung({ ...dung, handled: false });
  assert.equal(slots[0].getId(), core.ItemIdentifiers.UGTHANKI_DUNG, "a full Camulet wastes no dung");
  api.sendMultiChatboxPrompt = originalPrompt;
});

test("Humidify credits waterskins refilled in the desert, but not in a settlement or with another vessel", async () => {
  await setup();
  const inDesert = fakePlayer({ x: 3300, y: 3000 });
  inDesert.getInventory = () => ({ contains: (id) => id === core.ItemIdentifiers.WATERSKIN_3_ });
  const containers = new Map([[core.ItemIdentifiers.WATERSKIN_3_, core.ItemIdentifiers.WATERSKIN_4_]]);
  api.emitCustomEvent("magic:water-containers", { player: inDesert, containers });
  api.emitCustomEvent("magic:humidified", { player: inDesert });
  assert.equal(done(inDesert, "refill-your-waterskins-in-the-desert-using-lunar"), true);

  const inTown = fakePlayer({ x: 3350, y: 2980 });
  inTown.getInventory = () => ({ contains: (id) => id === core.ItemIdentifiers.WATERSKIN_3_ });
  api.emitCustomEvent("magic:water-containers", { player: inTown, containers });
  api.emitCustomEvent("magic:humidified", { player: inTown });
  assert.equal(done(inTown, "refill-your-waterskins-in-the-desert-using-lunar"), false, "a desert settlement does not count");

  const bucketsOnly = fakePlayer({ x: 3300, y: 3000 });
  bucketsOnly.getInventory = () => ({ contains: (id) => id === core.ItemIdentifiers.BUCKET });
  api.emitCustomEvent("magic:water-containers", {
    player: bucketsOnly,
    containers: new Map([[core.ItemIdentifiers.BUCKET, core.ItemIdentifiers.BUCKET_OF_WATER]]),
  });
  api.emitCustomEvent("magic:humidified", { player: bucketsOnly });
  assert.equal(done(bucketsOnly, "refill-your-waterskins-in-the-desert-using-lunar"), false, "no waterskin was refilled");
});

test("a real Ice Barrage that hits a foe outside a desert settlement credits the diary as it is cast", async () => {
  await setup();
  const { MagicCombatMethod } = require("../dist/game/content/combat/method/impl/MagicCombatMethod");
  const { AccuracyFormulasDpsCalc } = require("../dist/game/content/combat/formula/AccuracyFormulasDpsCalc");
  const { Player } = require("../dist/game/entity/impl/player/Player");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const TASK = "cast-ice-barrage-against-a-foe-in-the-desert";
  const method = new MagicCombatMethod();
  let index = 7400;
  const real = (x, y) => {
    const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel), new core.Location(x, y, 0));
    player.setIndex(index++);
    player.setUsername(`desertbarrage${index}`);
    player.setRegistered(true);
    player.setNeedsPlacement(false);
    player.setHitpoints(20);
    return player;
  };
  // MagicCombatMethod.hits is the cast: it rolls the hits, which land ticks later.
  const cast = (x, y, { spell = "ICE_BARRAGE", accurate = true, autocast = false } = {}) => {
    const caster = real(x, y);
    const chosen = core.CombatSpells[spell].getSpell();
    if (autocast) caster.getCombat().setAutocastSpell(chosen);
    else caster.getCombat().setCastSpell(chosen);
    const roll = AccuracyFormulasDpsCalc.rollAccuracy;
    AccuracyFormulasDpsCalc.rollAccuracy = () => accurate;
    try {
      const hits = method.hits(caster, real(x + 2, y));
      assert.equal(hits[0].isAccurate(), accurate);
    } finally {
      AccuracyFormulasDpsCalc.rollAccuracy = roll;
    }
    return done(caster, TASK);
  };
  assert.equal(cast(3300, 3000), true, "cast by hand");
  assert.equal(cast(3300, 3000, { autocast: true }), true, "autocast");
  assert.equal(cast(3300, 3000, { accurate: false }), false, "a splash is not a successful hit (Wiki)");
  assert.equal(cast(3300, 3000, { spell: "ICE_BLITZ" }), false);
  assert.equal(cast(3350, 2980), false, "a desert settlement does not count");
  assert.equal(cast(3200, 3200), false, "nor does anywhere else");
});

test("talking to the mounted KQ head credits the owner through the real object interaction", async () => {
  await setup();
  const House = require("../plugins/skills/construction/House.Construction");
  const owner = fakePlayer({ name: "Owner" });
  const guest = fakePlayer({ name: "Guest" });
  const house = {
    owner,
    getFurnitureAt: () => ({ buildableKey: "HEAD_DISPLAY_GILDED", trophy: 6 }),
  };
  const original = House.houseFor;
  House.houseFor = (player) => (player === owner || player === guest ? house : null);
  try {
    for (const player of [owner, guest]) {
      const object = new core.GameObject(56127, new core.Location(1920, 5120, 0), 10, 0, null);
      const event = { player, object, objectId: 56127, clickType: 1, handled: false };
      PluginManager.emitObjectInteraction(event);
      assert.equal(event.handled, true, "the mounted KQ head handles Talk-to");
      assert.equal(player.dialogues.length, 1);
    }
  } finally {
    House.houseFor = original;
  }
  assert.equal(done(owner, "speak-to-the-kq-head-in-your-poh"), true);
  assert.equal(done(guest, "speak-to-the-kq-head-in-your-poh"), false, "a guest is not in their own house");

  const missingHead = { player: fakePlayer(), furniture: { trophy: 0 } };
  assert.equal(Trophies._test.talkTo({ ...missingHead, object: { getId: () => 56127 } }), false, "Talk-to without a house display does nothing");
});


test("real Humidify producer credits a refilled waterskin but not a bucket-only cast", async (t) => {
  await setup();
  const { LunarSpells } = require("../dist/game/content/combat/magic/LunarSpells");
  const spell = LunarSpells.SELF.get("humidify");
  t.mock.method(spell, "pay", () => true);
  function castWith(itemId) {
    const player = fakePlayer({ x: 3300, y: 3000 });
    player.getIndex = () => 1;
    const item = new core.Item(itemId, 1);
    player.getInventory = () => ({
      getValidItems: () => [item],
      contains: (id) => item.getId() === id,
      refreshItems() {},
    });
    player.getSkillManager = () => ({ addExperiences() {} });
    assert.equal(LunarSpells.handleSelf(player, "Humidify"), true);
    return { player, item };
  }
  const bucket = castWith(core.ItemIdentifiers.BUCKET);
  assert.equal(bucket.item.getId(), core.ItemIdentifiers.BUCKET_OF_WATER);
  assert.equal(done(bucket.player, "refill-your-waterskins-in-the-desert-using-lunar"), false);
  const skin = castWith(core.ItemIdentifiers.WATERSKIN_3_);
  assert.equal(skin.item.getId(), core.ItemIdentifiers.WATERSKIN_4_);
  assert.equal(done(skin.player, "refill-your-waterskins-in-the-desert-using-lunar"), true);
});
