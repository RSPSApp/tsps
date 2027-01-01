// League tasks for items made outside the skills' own loops: each is made here through its real content, for
// real league characters, and counts once as it is made. Also the raw-meat hunting tasks (a catch, not a yield)
// and Leagues VI's "Drink a Strength Potion", which takes a moonlight potion.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");

let core;
let next = 1700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** An item's id by its display name: the first unnoted one ("Attack potion(3)"). */
let itemIds = null;
function item(name) {
  if (!itemIds) {
    itemIds = new Map();
    const count = core.CacheDefinitions.getCounts().items;
    for (let id = 0; id < count; id++) {
      const definition = core.CacheDefinitions.getItem(id);
      const key = definition?.name?.toLowerCase();
      if (key && key !== "null" && !itemIds.has(key) && !(definition.notedTemplate >= 0 || definition.certtemplate >= 0)) itemIds.set(key, id);
    }
  }
  const id = itemIds.get(name.toLowerCase());
  assert.ok(id !== undefined, `no item ${name}`);
  return id;
}

/** Every league area id (league-areas.json): the default unlocks of a deed's character. */
const EVERY_AREA = [21, 1, 2, 3, 4, 5, 6, 7, 8, 11, 20];

/** A new Demonic Pacts character, logged in through the real hooks, its tutorial done. */
function pactsCharacter(t, at = [1666, 3136, 0], areas = null) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`deeds${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(...at));
  player.needsPlacement = false;
  const connection = new ClientConnection(channel);
  connection.player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  // The login settles (the start in Yama's Lair, the welcome screen), then the deed's own place,
  // an empty pack (the automatic quests' rewards) and nothing open.
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.setAttribute("league:tutorial-stage", 14); // Leagues VI's tutorial over
  // A league character is bounced out of any area it has not unlocked, so a deed in
  // another area needs it unlocked before the final placing (docs/leagues.md, Areas).
  // A task completes only with its area unlocked (docs/leagues.md, Tasks), so a deed test that does
  // not name its areas has every area of every league; one that names them tests what they allow.
  player.setAttribute("league:areas", areas ?? EVERY_AREA);
  // Unlocked long ago: their quests and diaries were given then, not at this character's next login.
  player.setAttribute("league:area-content", [...(areas ?? EVERY_AREA)]);
  player.moveTo(new core.Location(...at));
  player.needsPlacement = false;
  player.getInventory().resetItems();
  player.getPacketSender().sendInterfaceRemoval();
  const messages = [];
  const send = player.sendMessage.bind(player);
  player.sendMessage = (text, ...rest) => (messages.push(String(text)), send(text, ...rest));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return { player, connection, messages };
}

async function ticks(f, count = 10) {
  for (let i = 0; i < count; i++) {
    core.TaskManager.processWalkTo(f.player.getIndex());
    f.player.getMovementQueue().process();
    core.TaskManager.process();
  }
}

async function send(f, packet, count = 10) {
  await f.connection.dispatch([packet]);
  f.connection.processTurnPackets();
  await ticks(f, count);
}

function completed(f) {
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids;
}

function done(f, id) {
  const ids = completed(f);
  return Array.isArray(ids) ? ids.includes(id) : false;
}

/** The skills these deeds need at 99, so only the deed is under test. */
function skilled(t, type = 6, at) {
  const f = pactsCharacter(t, at);
  f.player.setAttribute("league:type", type);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.SMITHING, core.Skill.CRAFTING, core.Skill.MAGIC, core.Skill.FLETCHING]) {
    skills.setMaxLevel(skill, 99);
    skills.setCurrentLevel(skill, 99);
  }
  f.give = (id, amount = 1) => f.player.getInventory().add(new core.Item(id, amount), true);
  f.use = (from, to, count = 6) => {
    const items = f.player.getInventory().getItems();
    const slot = (id) => items.findIndex((each) => each?.getId() === id);
    return send(f, { type: "inventory_use_on", itemId: from, slot: slot(from), target: { kind: "inventory", slot: slot(to) } }, count);
  };
  f.progress = (id) => f.player.getAttribute("league:task-progress")?.[id] ?? 0;
  return f;
}

/** Clicks through the open boxes, a tick each. */
async function clickThrough(f, count = 1) {
  for (let i = 0; i < count; i++) {
    const group = f.player.getPacketSender().getChatboxGroupId();
    await send(f, { type: "dialogue_continue", widgetId: group << 16, childIndex: -1 }, 1);
  }
}

const WINE_TASK = "create-100-jugs-of-blessed-sunfire-wine";

for (const type of [5, 6]) {
  test(`league ${type}: a jug of sunfire wine counts as it is made and never again when it is blessed (rsprox 4054 ticks 3954, 3958; Wiki)`, async (t) => {
    const f = skilled(t, type);
    const { player } = f;
    const id = (name) => core.CacheDefinitions.getObjId(name);
    const WINE = require("../plugins/skills/ralosrise/Common.RalosRise").DATA.sunfireWine;
    const [splinter, wine, product, tool] = [WINE.splinter, WINE.wine, WINE.product, WINE.tool].map(id);
    f.give(tool);
    f.give(splinter, 1000);
    for (let i = 0; i < 3; i++) f.give(wine);
    await f.use(splinter, wine, 1);
    assert.equal(player.getInventory().getAmount(product), 1, `one at once: ${f.messages}`);
    assert.equal(f.progress(WINE_TASK), 1, "counted as it is made");
    await ticks(f, 8);
    assert.equal(player.getInventory().getAmount(product), 3, "and one every four ticks");
    assert.equal(f.progress(WINE_TASK), 3);

    const { bless } = require("../plugins/skills/ralosrise/ExposedAltar.RalosRise");
    assert.equal(typeof bless, "function");
    player.getSkillManager().setMaxLevel(core.Skill.PRAYER, 99);
    player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 99);
    bless({ player });
    assert.equal(player.getInventory().getAmount(product), 0, "blessed");
    assert.equal(f.progress(WINE_TASK), 3, "a blessing is no jug made");

    const { makeOne } = require("../plugins/skills/ralosrise/SunfireWine.RalosRise");
    for (let i = 0; i < 96; i++) {
      player.getInventory().resetItems();
      f.give(tool); f.give(splinter, 2); f.give(wine);
      assert.equal(makeOne(player), true);
    }
    assert.ok(!done(f, WINE_TASK), "99 jugs");
    player.getInventory().resetItems();
    f.give(tool); f.give(splinter, 2); f.give(wine);
    makeOne(player);
    assert.ok(done(f, WINE_TASK), "the hundredth");
  });
}

test("a moonlight potion is Leagues VI's strength potion only (Wiki, the task's note)", (t) => {
  for (const [type, counts] of [[6, true], [5, false], [4, false]]) {
    const f = skilled(t, type);
    const moonlight = item("Moonlight potion(4)");
    PM.emitCustomEvent("potions:drunk", { player: f.player, itemId: moonlight, name: "Moonlight potion" });
    assert.equal(done(f, "drink-a-strength-potion"), counts, `league ${type}`);
    PM.emitCustomEvent("potions:drunk", { player: f.player, itemId: item("Strength potion(4)"), name: "Strength potion" });
    assert.ok(done(f, "drink-a-strength-potion"), `league ${type}: a strength potion`);
  }
});

test("a magic fang on an uncharged trident is a toxic trident crafted; on a staff of the dead it is not", async (t) => {
  const f = skilled(t);
  const I = core.ItemIdentifiers;
  f.give(I.CHISEL); f.give(I.MAGIC_FANG, 1); f.give(I.STAFF_OF_THE_DEAD);
  await f.use(I.MAGIC_FANG, I.STAFF_OF_THE_DEAD);
  assert.equal(f.player.getInventory().getAmount(I.TOXIC_STAFF_UNCHARGED_), 1, `${f.messages}`);
  assert.ok(!done(f, "craft-a-toxic-trident"));
  f.give(I.MAGIC_FANG); f.give(I.UNCHARGED_TRIDENT);
  await f.use(I.MAGIC_FANG, I.UNCHARGED_TRIDENT);
  assert.equal(f.player.getInventory().getAmount(I.UNCHARGED_TOXIC_TRIDENT), 1, `${f.messages}`);
  assert.ok(done(f, "craft-a-toxic-trident"));
});

test("a saturated heart, a divine rune pouch and a dragonfire shield complete their tasks", async (t) => {
  const f = skilled(t);
  const I = core.ItemIdentifiers;
  f.give(I.IMBUED_HEART); f.give(I.ANCIENT_ESSENCE, 150_000);
  require("../plugins/items/imbuedheart/Saturate.ImbuedHeart").saturate(f.player);
  assert.ok(done(f, "create-the-saturated-heart"));
  f.player.getPacketSender().sendInterfaceRemoval();

  f.give(I.RUNE_POUCH); f.give(I.THREAD_OF_ELIDINIS); f.give(I.NEEDLE);
  await f.use(I.THREAD_OF_ELIDINIS, I.RUNE_POUCH, 1);
  assert.ok(!done(f, "create-the-divine-rune-pouch"), "not before it is confirmed");
  await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }, 6);
  assert.equal(f.player.getInventory().getAmount(I.DIVINE_RUNE_POUCH), 1, `${f.messages}`);
  assert.ok(done(f, "create-the-divine-rune-pouch"));

  f.give(I.HAMMER); f.give(I.DRACONIC_VISAGE); f.give(I.ANTI_DRAGON_SHIELD);
  require("../plugins/skills/smithing/DragonShields.Smithing").smithAtAnvil(f.player);
  await clickThrough(f);
  assert.ok(!done(f, "smith-a-dragonfire-shield"), "not before it is ready");
  await ticks(f, 10);
  assert.equal(f.player.getInventory().getAmount(core.CacheDefinitions.getObjId("dragonfire_shield_uncharged")), 1, `${f.messages}`);
  assert.ok(done(f, "smith-a-dragonfire-shield"));
});

test("the singing bowls: an eternal teleport crystal, and a celestial signet from a charged or an uncharged ring", (t) => {
  const I = core.ItemIdentifiers;
  const { sing } = require("../plugins/items/CrystalSinging.plugin.js")._test;
  const crystal = skilled(t);
  crystal.give(I.ENHANCED_CRYSTAL_TELEPORT_SEED); crystal.give(I.CRYSTAL_SHARD, 100);
  sing(crystal.player, I.ETERNAL_TELEPORT_CRYSTAL, 1);
  assert.equal(crystal.player.getInventory().getAmount(I.ETERNAL_TELEPORT_CRYSTAL), 1, `${crystal.messages}`);
  assert.ok(done(crystal, "craft-an-eternal-teleport-crystal"));

  const Celestial = require("../plugins/skills/shootingstars/CelestialRing.ShootingStars");
  for (const charged of [false, true]) {
    const f = skilled(t, 4);
    const ring = new core.Item(I.CELESTIAL_RING_UNCHARGED_, 1);
    f.player.getInventory().add(ring, true);
    if (charged) f.player.getInventory().getItems().find((each) => each?.getId() === I.CELESTIAL_RING_UNCHARGED_).setId(I.CELESTIAL_RING);
    f.give(I.ELVEN_SIGNET); f.give(I.STARDUST, 1000); f.give(I.CRYSTAL_SHARD, 100);
    Celestial.singSignet(f.player);
    assert.ok(done(f, "craft-a-celestial-signet"), `${charged ? "charged" : "uncharged"}: ${f.messages}`);
  }
});

test("planks made in Prifddinas count from the sawmill and from Plank Make, and nowhere else", (t) => {
  const Sawmill = require("../plugins/npcs/Sawmill.plugin.js")._test;
  const TASK = "make-100-mahogany-planks-in-prifddinas";
  const f = skilled(t, 6, [3260, 6080, 0]);
  const [logs, plank] = [item("Mahogany logs"), item("Mahogany plank")];
  const row = Sawmill.data().planks.find((each) => each.plank === plank);
  f.give(Sawmill.data().coins, 1_000_000);
  for (let i = 0; i < 5; i++) f.give(logs);
  assert.equal(Sawmill.convert(f.player, 3101, row, 5), 5);
  assert.equal(f.progress(TASK), 5);
  PM.emitCustomEvent("magic:plank-make", { player: f.player, logId: logs, plankId: plank });
  assert.equal(f.progress(TASK), 6);
  f.player.moveTo(new core.Location(1666, 3136, 0));
  f.player.needsPlacement = false;
  PM.emitCustomEvent("magic:plank-make", { player: f.player, logId: logs, plankId: plank });
  assert.equal(f.progress(TASK), 6, "not outside the city");
});

test("a toxic blowpipe carved from the fang counts in every league with the task", async (t) => {
  for (const type of [2, 3, 6]) {
    const f = skilled(t, type);
    const I = core.ItemIdentifiers;
    f.give(I.CHISEL); f.give(I.TANZANITE_FANG);
    await f.use(I.CHISEL, I.TANZANITE_FANG);
    if (f.player.getInventory().getAmount(I.TOXIC_BLOWPIPE_EMPTY_) === 0) {
      await send(f, { type: "dialogue_continue", widgetId: (270 << 16) | 14, childIndex: 1 }, 6);
    }
    assert.equal(f.player.getInventory().getAmount(I.TOXIC_BLOWPIPE_EMPTY_), 1, `league ${type}: ${f.messages}`);
    assert.ok(done(f, "craft-a-toxic-blowpipe"), `league ${type}`);
  }
});

test("the hunting tasks named after a catch's raw meat count the catch", (t) => {
  const { xp } = require("../plugins/skills/hunter/Context.Hunter");
  const N = core.NpcIdentifiers;
  const f = skilled(t);
  xp(f.player, 1, "deadfall", N.WILD_KEBBIT);
  assert.ok(done(f, "catch-a-wild-kebbit"));
  assert.ok(!done(f, "catch-a-pyre-fox"));
  xp(f.player, 1, "deadfall", N.PYRE_FOX);
  assert.ok(done(f, "catch-a-pyre-fox"));
  for (const [npc, task, count] of [[N.SUNLIGHT_ANTELOPE, "catch-25-sunlight-antelopes", 25], [N.MOONLIGHT_ANTELOPE, "catch-50-moonlight-antelopes", 50]]) {
    for (let i = 1; i < count; i++) xp(f.player, 1, "pit", npc);
    assert.ok(!done(f, task), `${task}: one short`);
    xp(f.player, 1, "pit", npc);
    assert.ok(done(f, task), task);
  }
});

test("each city's knights count for their own pickpocket task", (t) => {
  const N = core.NpcIdentifiers;
  const steal = (f, target, npcId) => PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target, npcId });
  const knight = (name) => {
    for (let id = 0; id < 20000; id++) if (core.CacheDefinitions.getNpc(id)?.name === name) return id;
    throw new Error(`no ${name}`);
  };
  const f = skilled(t);
  // pickpocketing.json names both targets "knight".
  const ardougne = "pickpocket-a-knight-of-ardougne-50-times", varlamore = "pickpocket-a-knight-of-varlamore-20-times";
  for (let i = 0; i < 20; i++) steal(f, "knight", knight("Knight of Varlamore"));
  assert.ok(done(f, varlamore));
  assert.equal(f.progress(ardougne), 0, "not Ardougne's");
  for (let i = 0; i < 49; i++) steal(f, "knight", knight("Knight of Ardougne"));
  assert.ok(!done(f, ardougne), "one short");
  steal(f, "knight", knight("Knight of Ardougne"));
  assert.ok(done(f, ardougne));
  // A man is both the kind of target and the NPC's name: one pocket, one count.
  steal(f, "man", N.MAN);
  assert.equal(f.progress("successfully-pickpocket-a-citizen-10-times-in-a-row"), 1);
});

test("the jerboa a box trap catches is the embertailed one", (t) => {
  const { xp } = require("../plugins/skills/hunter/Context.Hunter");
  const f = skilled(t);
  xp(f.player, 1, "box", core.NpcIdentifiers.EMBERTAILED_JERBOA);
  assert.ok(done(f, "catch-a-jerboa"));
});

test("Osman's sq'irkjuice tasks count for a player at the Thieving experience cap", (t) => {
  const { talkToSpymaster } = require("../plugins/minigames/SorceresssGarden.plugin")._test;
  const f = skilled(t);
  const thieving = core.Skill.THIEVING, skills = f.player.getSkillManager();
  skills.setExperience(thieving, core.SkillManager.MAX_EXPERIENCE);
  const juice = item("Spring sq'irkjuice");
  f.give(juice, 10);
  assert.equal(talkToSpymaster({ player: f.player, npcId: 4286 }), true);
  assert.equal(f.player.getInventory().getAmount(juice), 0);
  assert.ok(done(f, "turn-in-10-spring-sq-irkjuices-to-osman"), String(f.messages));
});
