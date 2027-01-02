// Demonic Pacts tasks completed by the deed itself, done through the plugin that does it (a real
// potion mixed, a real tree chopped...), so each task kind's event and names are proven to match
// what the content emits, not only a hand-emitted event (docs/leagues.md, Tasks).
const assert = require("node:assert/strict");
const os = require("node:os");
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
const BirdBath = require("../plugins/objects/BirdBath.plugin.js")._test;
const StatsBoard = require("../plugins/minigames/tempoross/StatsBoard.Tempoross");

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  // Tempoross' Fight.reward now records the board's world fastest; keep it out of the real saves.
  StatsBoard._useFile(path.join(os.tmpdir(), `tempoross-stats-league-task-deeds-${process.pid}.json`));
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
    f.player.getMovementQueue().processEntityPursuit(); // the gate answers before the tick's movement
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

test("League Yama return greetings: one rank-appropriate line; only the last reopens the topics (Wiki: tact above)", async (t) => {
  const spawn = [1500, 5609, 0];
  const f = pactsCharacter(t, [1503, 5608, 0]);
  f.player.setAttribute("league:type", 6);
  const npcId = core.NpcIdentifiers.YAMA_4;
  const npc = core.NPC.create(npcId, new core.Location(...spawn));
  const talk = () => assert.ok(PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false }));
  const options = () => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
  const resume = async (choice) => {
    const group = f.player.getPacketSender().getChatboxGroupId();
    const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
    await send(f, { type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }, 0);
  };
  const readLines = async () => {
    const lines = [];
    for (let i = 0; i < 20 && f.player.getDialogueManager().getCurrent() && !options().length; i++) {
      const text = f.player.getDialogueManager().getCurrent().getText?.();
      if (text) lines.push(text);
      await resume();
    }
    return lines;
  };

  const prefix = "standard-dialogue-demonic-pacts-league-";
  const variants = require("../data/definitions/npc-dialogues.json").Yama.variants;
  const expectedTopics = variants[prefix + "initial-dialogue"][1].options.map(option => option.text);
  const choose = async (topic) => {
    const index = options().indexOf(topic);
    assert.ok(index >= 0, "Expected topic " + topic);
    await resume(index + 1);
  };
  // A new account's character designer opens on a microtask after login; let it open and close first.
  await ticks(f, 1);
  f.player.getPacketSender().sendInterfaceRemoval();
  talk();
  const firstLines = await readLines();
  assert.match(firstLines.join(" "), /^Make it quick,/);
  assert.deepEqual(options(), expectedTopics, "initial greeting must open the topics");
  await choose("Goodbye.");
  await readLines();

  let roll = 0;
  t.mock.method(Math, "random", () => roll);
  const thresholds = require("../plugins/modes/data/league-ranks.json").leagues[6].wiki;
  for (const [rank, suffix] of [[2, "subsequent-dialogue-at-iron-or-lower-rank"], [3, "subsequent-dialogue-at-steel-or-higher-rank"]]) {
    f.player.setAttribute("league:tasks", { "test-yama-rank": thresholds[rank - 1] });
    const alternatives = variants[prefix + suffix][0].options;
    for (const [index, alternative] of alternatives.entries()) {
      roll = (index + 0.5) / alternatives.length;
      talk();
      const expectedGreeting = alternative.steps[0].npc.replace("[player name]", f.player.getDisplayName());
      assert.deepEqual((await readLines()).map(line => line.replace(/<br>/g, " ")), [expectedGreeting]);
      if (index < alternatives.length - 1) {
        assert.deepEqual(options(), [], "a greeting without {{tact|above}} ends the conversation");
        assert.ok(!f.player.getDialogueManager().getCurrent(), "and closes the dialogue");
        continue;
      }
      assert.deepEqual(options(), expectedTopics, "the last greeting continues to the topics above");
      await choose("What have you done to the Sage?");
      assert.ok((await readLines()).length > 0);
      assert.deepEqual(options(), expectedTopics, "lore topics return to the menu");
      await choose("Goodbye.");
      const farewell = await readLines();
      // Wiki: "I await your return." was seen at Mithril, Rune and Dragon rank only.
      assert.ok(!farewell.includes("I await your return."), `no farewell line at rank ${rank}`);
      assert.deepEqual(options(), []);
    }
  }
  f.player.setAttribute("league:tasks", { "test-yama-rank": thresholds[3] });
  const higher = variants[prefix + "subsequent-dialogue-at-steel-or-higher-rank"][0].options;
  roll = (higher.length - 0.5) / higher.length;
  talk();
  await readLines();
  await choose("Goodbye.");
  assert.ok((await readLines()).includes("I await your return."), "Mithril rank hears the farewell");
});

function completed(f) {
  const query = { player: f.player, ids: [] };
  PM.emitCustomEvent("league:completed-tasks", query);
  return query.ids;
}

function done(f, id) {
  const ids = completed(f);
  return Array.isArray(ids) ? ids.includes(id) : false;
}

test("a Demonic Pacts character: the deeds' tasks are the league's own", (t) => {
  const f = pactsCharacter(t);
  const query = { player: f.player, league: null };
  PM.emitCustomEvent("league:profile", query);
  assert.equal(query.league, 6);
});

test("special: a Shield Slam with a Dragon axe wielded is a special performed, not the Dragon axe's", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const Effects = require("../plugins/combat/effects/Rondache.EquipmentEffects");
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(item("Dragon axe"), 1));
  player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(core.ItemIdentifiers.RONDACHE, 1));
  Effects.setCharges(player, 20);
  const target = new core.NPC(3106, new core.Location(player.getLocation().getX() + 1, player.getLocation().getY(), 0));
  target.setRegistered(true);
  t.after(() => target.setRegistered(false));
  t.mock.method(player.getCombat(), "getTarget", () => target);
  t.mock.method(player.getCombat(), "resolveCanReachForCurrentCycle", () => true);
  t.mock.method(core.CombatFactory, "canAttack", () => core.CanAttackResponse.CAN_ATTACK);
  t.mock.method(core.CombatFactory, "addPendingHit", () => {});
  core.CombatSpecial.getForWeaponId(core.ItemIdentifiers.RONDACHE).getCombatMethod().start(player, target);
  assert.equal(Effects.charges(player), 0, "the slam happened");
  assert.equal(done(f, "perform-a-special-attack"), true, "Perform a Special Attack");
  assert.equal(done(f, "use-the-special-attack-of-a-dragon-axe"), false, "not the Dragon axe's special");
});

test("produce: a potion mixed is the potion, whatever its doses (Make an Attack Potion)", async (t) => {
  const f = pactsCharacter(t);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(item("Guam potion (unf)")), true);
  inventory.add(new core.Item(item("Eye of newt")), true);
  await send(f, { type: "inventory_use_on", itemId: item("Guam potion (unf)"), slot: 0, target: { kind: "inventory", slot: 1 } }, 6);
  assert.equal(inventory.getAmount(item("Attack potion(3)")), 1, `the real Herblore mixes it: ${f.messages}`);
  assert.ok(done(f, "make-an-attack-potion"));
});

/** A real tree chopped where the player stands: `count` logs' worth of woodcutting:success. */
async function chop(t, f, x, y, treeDx = 1) {
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.WOODCUTTING, 99);
  skills.setCurrentLevel(core.Skill.WOODCUTTING, 99);
  f.player.getInventory().add(new core.Item(item("Rune axe")), true);
  core.RegionManager.loadMapFiles(x, y);
  const tree = new core.GameObject(core.ObjectIdentifiers.MAGIC_TREE, new core.Location(x + treeDx, y, 0), 10, 0, null);
  core.ObjectManager.register(tree, true);
  t.after(() => core.ObjectManager.deregister(tree, true));
  // Every roll succeeds but the bird's nest's (a nest takes a log's place) and the ent seed's (a seed does too).
  t.mock.method(Math, "random", () => (/maybeDropBirdNest|maybeGiveEntSeed/.test(new Error().stack) ? 0.99 : 0));
  await send(f, { type: "object_option", id: tree.getId(), x: x + treeDx, y, action: "Chop down" }, 12);
  return f.player.getInventory().getAmount(item("Magic logs"));
}

test("produce with an area: logs chopped in Varlamore count for Varlamore's task, elsewhere not", async (t) => {
  const there = pactsCharacter(t, [1666, 3136, 0]);
  assert.ok(await chop(t, there, 1666, 3136) > 0, `the real Woodcutting chops magic logs: ${there.messages}`);
  const progress = there.player.getAttribute("league:task-progress") ?? {};
  assert.ok(progress["chop-20-magic-logs-in-varlamore"] > 0, `counted in Varlamore: ${JSON.stringify(progress)}`);
  // Zanaris: always open in Demonic Pacts, and no part of Varlamore.
  const away = pactsCharacter(t, [2412, 4434, 0]);
  assert.ok(await chop(t, away, 2412, 4434) > 0, `chopped in Zanaris: ${away.messages}`);
  assert.equal((away.player.getAttribute("league:task-progress") ?? {})["chop-20-magic-logs-in-varlamore"], undefined, "not outside Varlamore");
});


test("bird-nest: a nest falls from a tree being chopped (Obtain a Bird Nest)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.WOODCUTTING, 99);
  skills.setCurrentLevel(core.Skill.WOODCUTTING, 99);
  f.player.getInventory().add(new core.Item(item("Rune axe")), true);
  core.RegionManager.loadMapFiles(1666, 3136);
  const tree = new core.GameObject(core.ObjectIdentifiers.MAGIC_TREE, new core.Location(1667, 3136, 0), 10, 0, null);
  core.ObjectManager.register(tree, true);
  t.after(() => core.ObjectManager.deregister(tree, true));
  t.mock.method(Math, "random", () => (new Error().stack.includes("maybeGiveEntSeed") ? 0.99 : 0)); // every roll succeeds, the nest's too, but no ent seed in a log's place
  await send(f, { type: "object_option", id: tree.getId(), x: 1667, y: 3136, action: "Chop down" }, 12);
  assert.ok(done(f, "obtain-a-bird-nest"), `the real Woodcutting drops a nest: ${f.messages}`);
});

test("deed: Elsie's story, Aggie's insult and Ali's tea are credited at their recorded lines (RSProx 1723 t10862, 1718 t9439, 1858 t7706)", (t) => {
  for (const league of [4, 5, 6]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", league);
    const emit = (payload) => { const line = { player: f.player, step: { player: f.player }, ...payload }; PM.emitCustomEvent("npc-dialogue:line", line); line.after?.(); }; // continued past
    const elsie = { npcId: 2900, text: "Thank you. I'll leave you to your knitting now." };
    const aggie = { npcId: 120, text: "You mad old witch, you can't help me." };
    const ali = { npcId: 12102, text: "Of course! I'll get the water boiling at once. Is there anything else I can do for you while you wait?" };
    emit({ ...elsie, npcId: 1 });
    emit({ ...aggie, text: "What can I help you with?" });
    emit({ ...ali, npcId: 1 });
    for (const id of ["have-elsie-tell-you-a-story", "insult-aggie-the-witch", "drink-some-of-ali-s-tea"]) assert.ok(!done(f, id), `league ${league}: ${id} on another line or NPC`);
    emit(elsie);
    emit(aggie);
    emit(ali);
    assert.equal(done(f, "have-elsie-tell-you-a-story"), league !== 6, `league ${league}: Elsie`);
    assert.equal(done(f, "insult-aggie-the-witch"), league !== 6, `league ${league}: Aggie`);
    assert.equal(done(f, "drink-some-of-ali-s-tea"), league !== 4, `league ${league}: Ali`);
  }
});

test("deed: Elsie takes the tea through a real Talk-to, and the task waits for her story to be continued past", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const tea = core.ItemIdentifiers.CUP_OF_TEA_2;
  f.player.getInventory().add(new core.Item(tea, 1), true);
  const npc = core.NPC.create(2900, f.player.getLocation().clone());
  const clickType = npc.getDefinition().getActions().indexOf("Talk-to") + 1;
  PM.emitNpcInteraction({ player: f.player, npc, npcId: 2900, definition: npc.getDefinition(), clickType, handled: false });
  const manager = f.player.getDialogueManager();
  const advance = () => { for (let i = 0; i < 40 && manager.isActive() && !core.MultiChatboxPrompt.getPending(f.player); i++) manager.advance(); };
  advance();
  assert.ok(core.MultiChatboxPrompt.getPending(f.player), "her tea offer");
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player: f.player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1, action: 1 });
  assert.equal(done(f, "have-elsie-tell-you-a-story"), false, "not as the story is queued");
  assert.equal(f.player.getInventory().getAmount(tea), 1, "held until her tea line: closing the chat here keeps it");
  advance();
  assert.equal(f.player.getInventory().getAmount(tea), 0, "the tea is taken");
  assert.ok(done(f, "have-elsie-tell-you-a-story"), `${f.messages}`);
});

test("deed: the Blast Furnace Foreman's level 60 line unlocks free use (RSProx 1757 tick 22778-22780)", (t) => {
  const f = pactsCharacter(t);
  const emit = (payload) => { const line = { player: f.player, step: { player: f.player }, ...payload }; PM.emitCustomEvent("npc-dialogue:line", line); line.after?.(); }; // continued past
  emit({ npcId: 2923, text: "You! Get to work!" });
  emit({ npcId: 1, text: "A human has level 60 smithing? How extraordinary!" });
  assert.equal(done(f, "unlock-free-use-of-the-blast-furnace"), false, "another line, another NPC");
  const smithing = (level) => f.player.getSkillManager().setMaxLevel(core.Skill.SMITHING, level);
  smithing(59);
  emit({ npcId: 2923, text: "A human has level 60 smithing? How extraordinary!" });
  assert.equal(done(f, "unlock-free-use-of-the-blast-furnace"), false, "the line plays below 60 too");
  smithing(60);
  emit({ npcId: 2923, text: "A human has level 60 smithing? How extraordinary!" });
  assert.equal(done(f, "unlock-free-use-of-the-blast-furnace"), true);
});

test("deed: a Mysterious Hallowed Goods purchase completes the Sepulchre reward task; another shop's does not (RSProx 1862 tick 22483)", (t) => {
  const f = pactsCharacter(t);
  const buy = (shopName, name) => PM.emitCustomEvent("shop:purchase", { player: f.player, shopName, itemId: item(name), amount: 1 });
  buy("Lumbridge General Store", "Hammer");
  assert.equal(done(f, "purchase-a-reward-from-the-hallowed-sepulchre"), false);
  buy("Mysterious Hallowed Goods", "Hallowed token");
  assert.equal(done(f, "purchase-a-reward-from-the-hallowed-sepulchre"), true);
});

test("deed: buying the Ectoplasmator from Nomad's own shop completes the Trailblazer Reloaded task", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 4);
  f.player.getSkillManager().setCurrentLevel(core.Skill.PRAYER, 40, false).setMaxLevels(core.Skill.PRAYER, 40, false);
  require("../plugins/minigames/soulwars/Common.SoulWars").addVarp(f.player, "zeal_tokens", 250);
  assert.equal(done(f, "purchase-an-ectoplasmator"), false);
  require("../plugins/minigames/soulwars/Rewards.SoulWars").buyOther({ player: f.player, slot: 1 });
  assert.equal(done(f, "purchase-an-ectoplasmator"), true);
});

test("deed: the Ash Covered Tome and a Castle Wars halo, bought through their shops", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 4);
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
  const stock = require("../data/definitions/shops.json");
  f.player.setAttribute("shop-currency:Volcanic Mine points", 100_000);
  for (const [shopId, itemName, task] of [
    [1457, "Ash covered tome", "buy-an-ash-covered-tome"],
    [1432, "Saradomin halo", "purchase-a-halo-from-castlewars"],
  ]) {
    f.player.getInventory().resetItems();
    f.player.getInventory().add(new core.Item(core.ItemIdentifiers.CASTLE_WARS_TICKET, 1_000_000), true);
    ShopManager.open(f.player, shopId);
    assert.equal(done(f, task), false, task);
    const slot = stock.find((shop) => shop.id === shopId).originalStock.findIndex((entry) => core.ItemDefinition.forId(entry.id).getName() === itemName);
    ShopManager.handleItemContainerAction(f.player, { kind: "buy_sell", containerId: ShopManager.ITEMS_INTERFACE_ID, slot, amount: 1, itemId: 0 });
    assert.equal(done(f, task), true, `${task}: ${f.messages}`);
  }
});

test("deed: a Prifddinas lap of 1:10 or less (a 114-tick clock) completes the timed task, a slower one does not (RSProx 1149: 1:12.60 no, 1:04.80 yes)", (t) => {
  const f = pactsCharacter(t);
  const lap = (ticks, course = "prifddinas") => PM.emitCustomEvent("agility:lap", { player: f.player, course, laps: 1, count: 1, ticks });
  lap(116);
  lap(115);
  lap(60, "draynor");
  lap(undefined);
  assert.equal(done(f, "complete-the-prifddinas-agility-course-in-1-10"), false);
  lap(114);
  assert.equal(done(f, "complete-the-prifddinas-agility-course-in-1-10"), true);
});

test("travel and catches: a fairy ring, two charter routes, the Molch boat and two Hunter catches", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload) => PM.emitCustomEvent(name, { player, ...payload });
  // Another ring, the route sailed backwards, another dock and another creature earn nothing.
  emit("fairy-rings:travelled", { code: "AIS" });
  emit("charter-ships:arrived", { fromPort: "Civitas illa Fortis", toPort: "Sunset Coast" });
  emit("lake-molch:travelled", { dock: "Molch" });
  emit("hunter:success", { method: "tracking", creature: "COMMON_KEBBIT" });
  const tasks = ["travel-to-aldarin-via-fairy-ring", "charter-a-ship-from-sunset-coast-to-civitas",
    "charter-a-ship-from-prifddinas-to-port-tyras", "travel-to-molch-island", "catch-a-polar-kebbit", "catch-a-red-salamander"];
  for (const id of tasks) assert.equal(done(f, id), false, id);
  emit("fairy-rings:travelled", { code: "CKQ" });
  emit("charter-ships:arrived", { fromPort: "Sunset Coast", toPort: "Civitas illa Fortis" });
  emit("charter-ships:arrived", { fromPort: "Prifddinas", toPort: "Port Tyras" });
  emit("lake-molch:travelled", { dock: "Molch Island" });
  emit("hunter:success", { method: "tracking", creature: "POLAR_KEBBIT" });
  emit("hunter:success", { method: "net", npcId: core.NpcIdentifiers.RED_SALAMANDER });
  for (const id of tasks) assert.equal(done(f, id), true, id);
});

test("farming contracts: the guild's own count reaches 1, 10 and 50", (t) => {
  const f = pactsCharacter(t);
  const handedIn = (n) => PM.emitCustomEvent("farming:contract-completed", { player: f.player, completed: n });
  const ids = ["complete-1-farming-contract", "complete-10-farming-contracts", "complete-50-farming-contracts"];
  const reached = () => ids.map((id) => done(f, id));
  handedIn(1);
  assert.deepEqual(reached(), [true, false, false]);
  handedIn(9);
  assert.deepEqual(reached(), [true, false, false]);
  handedIn(10);
  assert.deepEqual(reached(), [true, true, false]);
  handedIn(50);
  assert.deepEqual(reached(), [true, true, true]);
});

test("crafting: Ancient essence adds up by amount, any Shayzien (1) piece smithed, the pouches stitched", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const mined = (itemId, amount) => PM.emitCustomEvent("mining:success", { player, itemId, amount });
  mined(core.ItemIdentifiers.PURE_ESSENCE, 1000);
  for (let i = 0; i < 249; i++) mined(core.ItemIdentifiers.ANCIENT_ESSENCE, 4);
  mined(core.ItemIdentifiers.ANCIENT_ESSENCE, 3);
  assert.equal(done(f, "mine-1000-ancient-essence"), false, "999 mined");
  mined(core.ItemIdentifiers.ANCIENT_ESSENCE, 1);
  assert.equal(done(f, "mine-1000-ancient-essence"), true);
  assert.equal(done(f, "smith-shayzien-1"), false);
  // A higher tier is a different set (the item name's "(5)" must not read as a potion dose).
  PM.emitCustomEvent("skills:produced", { player, skill: core.Skill.SMITHING, itemId: item("Shayzien helm (5)"), amount: 1, kind: "smith" });
  assert.equal(done(f, "smith-shayzien-1"), false, "tier 5 is not the task");
  PM.emitCustomEvent("skills:produced", { player, skill: core.Skill.SMITHING, itemId: item("Shayzien greaves (1)"), amount: 1, kind: "smith" });
  assert.equal(done(f, "smith-shayzien-1"), true);
  assert.equal(done(f, "create-the-colossal-rune-pouch"), false);
  PM.emitCustomEvent("runecrafting:pouches-stitched", { player });
  assert.equal(done(f, "create-the-colossal-rune-pouch"), true);
});

test("single deeds: silk sold, the swaying tree's branch, Brimstail's essence mine teleport", (t) => {
  const f = pactsCharacter(t);
  const cases = [["silk-merchant:sold", "sell-some-silk-to-a-silk-trader"], ["fremennik-trials:branch-cut", "cut-the-swaying-tree"],
    ["runecrafting:brimstail-essence", "brimstail-rune-essence-mine-teleport"]];
  for (const [event, id] of cases) {
    assert.equal(done(f, id), false, id);
    PM.emitCustomEvent(event, { player: f.player });
    assert.equal(done(f, id), true, id);
  }
});

test("silk sold into the Civitas silk stall's shop counts, as live (rsprox 1098)", (t) => {
  const f = pactsCharacter(t);
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
  const silk = core.ItemIdentifiers.SILK;
  f.player.getInventory().add(new core.Item(silk, 1), true);
  ShopManager.open(f.player, 1132); // Fortis Silk Stall
  const slot = f.player.getInventory().getSlotForItemId(silk);
  ShopManager.handleItemContainerAction(f.player, { kind: "buy_sell", containerId: ShopManager.INVENTORY_INTERFACE_ID, slot, itemId: silk, amount: 1 });
  assert.equal(f.player.getInventory().getAmount(silk), 0, `the real shop buys it: ${f.messages}`);
  assert.ok(done(f, "sell-some-silk-to-a-silk-trader"));
});

test("traps, the moon chest, a Rellekka cow bell and Sophanem pottery, only where the task says", (t) => {
  const away = pactsCharacter(t);
  const emit = (f, name, payload = {}) => PM.emitCustomEvent(name, { player: f.player, ...payload });
  emit(away, "regicide:trap-passed", { trap: "pass" });
  assert.equal(done(away, "cross-a-trap-in-isafdar"), true);
  assert.equal(done(away, "successfully-hop-over-the-tripwire-in-tirannwn"), false, "a stick trap is no tripwire");
  emit(away, "regicide:trap-passed", { trap: "tripwire" });
  assert.equal(done(away, "successfully-hop-over-the-tripwire-in-tirannwn"), true);
  // A leaves jump on its own (fresh character, so the stick pass above cannot have done it).
  const leaves = pactsCharacter(t);
  emit(leaves, "regicide:trap-passed", { trap: "jump" });
  assert.equal(done(leaves, "cross-a-trap-in-isafdar"), true, "a leaves jump crosses a trap");
  assert.equal(done(leaves, "successfully-hop-over-the-tripwire-in-tirannwn"), false, "a leaves jump is no tripwire");
  emit(away, "chests:opened", { chest: "Grubby Chest", key: "grubby" });
  assert.equal(done(away, "open-the-varlamore-moon-chest"), false);
  emit(away, "chests:opened", { chest: "Chest", key: "moon" });
  assert.equal(done(away, "open-the-varlamore-moon-chest"), true);
  assert.equal(done(away, "open-a-chest-with-the-moon-key"), true);
  const bowl = { skill: core.Skill.CRAFTING, itemId: item("Unfired bowl"), amount: 1, kind: "pottery" };
  emit(away, "skills:produced", bowl);
  emit(away, "dairy-cow:cowbell-stolen");
  assert.equal(done(away, "craft-some-pottery-in-sophanem"), false, "shaped elsewhere");
  assert.equal(done(away, "steal-a-cow-bell-in-rellekka"), false, "stolen elsewhere");
  const sophanem = pactsCharacter(t, [3297, 2783, 0], [6]);
  emit(sophanem, "skills:produced", bowl);
  assert.equal(done(sophanem, "craft-some-pottery-in-sophanem"), true);
  const rellekka = pactsCharacter(t, [2678, 3698, 0], [8]);
  emit(rellekka, "dairy-cow:cowbell-stolen");
  assert.equal(done(rellekka, "steal-a-cow-bell-in-rellekka"), true);
});

test("the Elidinis statuette, daeyalt runes and three different snelms worn", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  for (const [event, id] of [["spirits-of-the-elid:statuette-prayed", "pray-at-the-elidinis-statuette"],
    ["runecrafting:daeyalt-used", "craft-a-rune-using-daeyalt-essence"]]) {
    assert.equal(done(f, id), false, id);
    PM.emitCustomEvent(event, { player });
    assert.equal(done(f, id), true, id);
  }
  const wear = (name) => {
    player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(item(name), 1));
    PM.emitCustomEvent("equipment:changed", { player });
  };
  for (const name of ["Myre snelm", "Pointed myre snelm", "Myre snelm"]) wear(name);
  assert.equal(done(f, "wear-3-different-snelms"), false, "two different ones, one worn twice");
  wear("Ochre snelm");
  assert.equal(done(f, "wear-3-different-snelms"), true);
});

test("a cape dyed the task's colour (rsprox 1098)", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("dyes:cape-dyed", { player: f.player, colour: "orange" });
  assert.equal(done(f, "dye-a-cape-purple"), false);
  PM.emitCustomEvent("dyes:cape-dyed", { player: f.player, colour: "purple" });
  assert.equal(done(f, "dye-a-cape-purple"), true);
});

test("Pirate Jackie's snapdragon and full Mort'ton sanctity (rsprox 1102, 1846)", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const bought = (shop, name) => PM.emitCustomEvent("omnishop:bought", { player, shop, itemId: item(name), amount: 1 });
  bought("another_shop", "Snapdragon");
  bought("agilityarena_rewards_newshop", "Coins");
  assert.equal(done(f, "buy-a-snapdragon-from-pirate-jackie-the-fruit"), false);
  bought("agilityarena_rewards_newshop", "Snapdragon");
  assert.equal(done(f, "buy-a-snapdragon-from-pirate-jackie-the-fruit"), true);
  assert.equal(done(f, "achieve-100-shades-of-mort-ton-sanctity"), false);
  PM.emitCustomEvent("shades-of-mortton:full-sanctity", { player });
  assert.equal(done(f, "achieve-100-shades-of-mort-ton-sanctity"), true);
});

test("harvests at named patches: the first pick counts, by crop and map square (rsprox 1858)", (t) => {
  const f = pactsCharacter(t);
  const pick = (crop, region) => PM.emitCustomEvent("farming:harvested", { player: f.player, crop, region, itemId: 1, amount: 1 });
  const ids = ["harvest-a-snapdragon-in-weiss", "harvest-any-herb-at-the-troll-stronghold", "harvest-some-snape-grass-in-prifddinas"];
  pick("SNAPDRAGON", 12083); // Falador's herb patch
  pick("SNAPE_GRASS", 12083);
  pick("GUAM", 11325); // Weiss, but no snapdragon
  assert.deepEqual(ids.map((id) => done(f, id)), [false, false, false]);
  pick("SNAPDRAGON", 11325);
  assert.deepEqual(ids.map((id) => done(f, id)), [true, false, false]);
  pick("GUAM", 11321);
  pick("SNAPE_GRASS", 13151);
  assert.deepEqual(ids.map((id) => done(f, id)), [true, true, true]);
});

test("the green flame inspected (rsprox 1106)", (t) => {
  const f = pactsCharacter(t);
  assert.equal(done(f, "inspect-a-green-flame"), false);
  PM.emitCustomEvent("green-flame:inspected", { player: f.player });
  assert.equal(done(f, "inspect-a-green-flame"), true);
});

test("ashes scattered in Yama's lair, not elsewhere (rsprox 1098)", (t) => {
  const f = pactsCharacter(t);
  const scatter = (region) => PM.emitCustomEvent("prayer:scattered", { player: f.player, itemId: 25769, region });
  scatter(12850);
  assert.equal(done(f, "scatter-some-ashes-in-yama-s-lair"), false);
  scatter(5975);
  assert.equal(done(f, "scatter-some-ashes-in-yama-s-lair"), true);
});

test("two entrances count on arrival, not on the click: the Haunted Mine's stairs and the Hunter Guild's cave (rsprox 1149, 1107)", (t) => {
  const f = pactsCharacter(t, [3452, 3243, 0], [5]);
  const arrive = (who, objectId) => PM.emitCustomEvent("loc-teleports:arrived", { player: who.player, objectId });
  PM.emitCustomEvent("object:operated", { player: f.player, objectId: 4919, option: "walk-down", object: { getId: () => 4919 } });
  arrive(f, 4918); // another loc
  assert.equal(done(f, "enter-the-haunted-mine"), false);
  arrive(f, 4919);
  assert.equal(done(f, "enter-the-haunted-mine"), true);
  const guild = pactsCharacter(t, [1534, 3049, 0]);
  PM.emitCustomEvent("object:operated", { player: guild.player, objectId: 51761, option: "enter", object: { getId: () => 51761 } });
  assert.equal(done(guild, "enter-a-dark-cave-in-varlamore"), false);
  arrive(guild, 51761);
  assert.equal(done(guild, "enter-a-dark-cave-in-varlamore"), true);
});

test("bird-nest: a clue nest falling counts too (Obtain a Bird Nest)", async (t) => {
  const f = pactsCharacter(t, [1666, 3136, 0]);
  await chop(t, f, 1666, 3136); // no ordinary nest, but every clue nest roll succeeds
  assert.ok(f.messages.some((message) => /bird's nest falls/.test(message)), `a clue nest fell: ${f.messages}`);
  assert.ok(done(f, "obtain-a-bird-nest"));
});

test("buy: an item bought from the shop named (Purchase an Onyx in Mor Ul Rek)", (t) => {
  const f = pactsCharacter(t);
  const { ShopManager } = require("../dist/game/model/container/shop/ShopManager");
  const { ShopDefinitionLoader } = require("../dist/game/definition/loader/impl/ShopDefinitionLoader");
  assert.equal(new ShopDefinitionLoader().load(), true, "the server's shops");
  ShopManager.initialize();
  const shopId = 1468; // TzHaar-Hur-Lek's Ore and Gem Store (Default)
  f.player.getInventory().add(new core.Item(item("Tokkul"), 1000000), true);
  ShopManager.open(f.player, shopId);
  const slot = ShopManager.displayEntries(ShopManager.shopsById.get(shopId)).findIndex(({ itemId }) => itemId === item("Uncut onyx"));
  ShopManager.handleWidgetAction(f.player, { groupId: ShopManager.MAIN_INTERFACE_ID, childId: 16, buttonNum: 0, option: "Buy 1", slot: slot + 1, itemId: item("Uncut onyx") });
  assert.equal(f.player.getInventory().getAmount(item("Uncut onyx")), 1, `the real shop sells it: ${f.messages}`);
  assert.ok(done(f, "purchase-an-onyx-in-mor-ul-rek"));
});

test("bank: a bank opened inside the town's bank (Use the Bank in Nardah), not elsewhere", async (t) => {
  // A character with the town's area unlocked, standing before its bank's counter or booth.
  const at = (x, y, areas) => {
    core.RegionManager.loadMapFiles(x, y);
    const f = pactsCharacter(t);
    f.player.setAttribute("league:areas", areas);
    f.player.moveTo(new core.Location(x, y, 0));
    f.player.needsPlacement = false;
    return f;
  };
  const lletya = at(2351, 3164, [21, 7]); // Varlamore and Tirannwn
  await send(lletya, { type: "object_option", id: 20127, x: 2351, y: 3165, action: "Bank" }, 4);
  assert.ok(core.Bank.isOpen(lletya.player), `the real counter opens the bank: ${lletya.messages}`);
  assert.ok(done(lletya, "use-the-bank-in-lletya") && !done(lletya, "use-the-bank-in-nardah"), "Lletya's bank, not Nardah's");
  // Nardah bank's booths stand at x 3426, the player before them.
  const nardah = at(3427, 2891, [21, 6]); // and the Kharidian Desert
  await send(nardah, { type: "object_option", id: 10517, x: 3426, y: 2891, action: "Bank" }, 4);
  assert.ok(core.Bank.isOpen(nardah.player), `the real booth opens the bank: ${nardah.messages}`);
  assert.ok(done(nardah, "use-the-bank-in-nardah"));
});

/** A real NPC of the cache's name dying to the player through the engine's death task. */
function kill(f, name) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  const id = core.CacheDefinitions.getNpcId(name) ?? [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === name);
  assert.ok(id !== undefined && id !== null, `no NPC ${name}`);
  const at = f.player.getLocation();
  const npc = new NPC(id, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  npc.getCombat().addDamage(f.player, 1);
  const task = new NPCDeathTask(npc);
  task.execute();
  task.execute();
}

test("kill: a boss in its own lair counts its kills (Defeat Sarachnis in the Forthos Dungeon 50 times)", (t) => {
  const f = pactsCharacter(t);
  kill(f, "Sarachnis");
  assert.equal((f.player.getAttribute("league:task-kills") ?? {})["defeat-sarachnis-50-times"], 1, JSON.stringify(f.player.getAttribute("league:task-kills")));
});

test("enter: inside a named place's bounds, by its zones (Enter the Crafting Guild)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [21, 2, 3]); // Varlamore, Karamja and Asgarnia unlocked
  f.player.moveTo(new core.Location(2933, 3290, 0));
  PM.emitPlayerProcess({ player: f.player });
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2933, 3290], "in Asgarnia");
  assert.ok(!done(f, "enter-the-crafting-guild"), "outside its door");
  f.player.moveTo(new core.Location(2933, 3285, 0));
  PM.emitPlayerProcess({ player: f.player });
  assert.ok(done(f, "enter-the-crafting-guild"), "inside its walls");
});

test("kill with a place: a death inside its bounds counts, elsewhere not (Defeat a Runite Golem in the Resource Area)", (t) => {
  const at = (x, y) => {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:areas", [21, 2, 11]); // Varlamore, Karamja and the Wilderness unlocked
    f.player.moveTo(new core.Location(x, y, 0));
    return f;
  };
  const away = at(3185, 3950);
  kill(away, "Runite Golem");
  assert.ok(!done(away, "defeat-a-runite-golem"), "north of its fence");
  const there = at(3185, 3934);
  kill(there, "Runite Golem");
  assert.ok(done(there, "defeat-a-runite-golem"));
});

/**
 * A raw shark cooked on a fire beside the player through the real Cooking. At 99 a shark on a fire
 * still burns about 1 in 5 (Wiki: Shark); with cooking gauntlets (15, 270) it never does.
 */
async function cookShark(t, f) {
  const at = f.player.getLocation();
  core.RegionManager.loadMapFiles(at.getX(), at.getY());
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.COOKING, 99);
  skills.setCurrentLevel(core.Skill.COOKING, 99);
  f.player.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(core.ItemIdentifiers.COOKING_GAUNTLETS));
  const fire = new core.GameObject(core.ObjectIdentifiers.FIRE, new core.Location(at.getX() + 1, at.getY(), 0), 10, 0, null);
  core.ObjectManager.register(fire, true);
  t.after(() => core.ObjectManager.deregister(fire, true));
  f.player.getInventory().add(new core.Item(item("Raw shark")), true);
  await send(f, { type: "item_on_object", itemId: item("Raw shark"), slot: 0, widgetId: 149 << 16, objectId: fire.getId(), x: at.getX() + 1, y: at.getY() }, 10);
  return f.player.getInventory().getAmount(item("Shark"));
}

test("produce with a place: a shark cooked in Darkmeyer counts for its task, outside its walls not", async (t) => {
  const at = (x, y) => {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:areas", [21, 2, 5]); // Varlamore, Karamja and Morytania unlocked
    f.player.moveTo(new core.Location(x, y, 0));
    f.player.needsPlacement = false;
    return f;
  };
  const there = at(3606, 3361);
  assert.equal(await cookShark(t, there), 1, `the real Cooking cooks it: ${there.messages}`);
  assert.equal((there.player.getAttribute("league:task-progress") ?? {})["cook-20-sharks-in-darkmeyer"], 1, "inside the city's walls");
  const away = at(3580, 3360);
  assert.equal(await cookShark(t, away), 1, `cooked west of the walls: ${away.messages}`);
  assert.equal((away.player.getAttribute("league:task-progress") ?? {})["cook-20-sharks-in-darkmeyer"], undefined, "outside Darkmeyer");
});

test("teleport: a teleport spell cast and landed (Teleport to Civitas illa Fortis)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.MAGIC, 99);
  skills.setCurrentLevel(core.Skill.MAGIC, 99);
  for (const [rune, amount] of [["Law rune", 2], ["Earth rune", 1], ["Fire rune", 1]]) f.player.getInventory().add(new core.Item(item(rune), amount), true);
  assert.equal(core.SpellTeleports.handleSelf(f.player, "Civitas illa Fortis Teleport"), true);
  assert.equal(f.player.getInventory().getAmount(item("Law rune")), 0, `the real cast pays its runes: ${f.messages}`);
  assert.ok(!done(f, "teleport-to-civitas-illa-fortis"), "not until it lands");
  await ticks(f, 8);
  assert.ok(done(f, "teleport-to-civitas-illa-fortis"), `landed at ${f.player.getLocation()}`);
  assert.ok(done(f, "teleport-using-law-runes"), "a law rune teleport too");
});

test("rifts: Guardians of the Rift's own count of rifts closed (Guardians of the Rift 1 Rift closed)", (t) => {
  const f = pactsCharacter(t);
  const Rewards = require("../plugins/minigames/guardiansoftherift/Rewards.GuardiansOfTheRift");
  Rewards.closed({ player: f.player, state: { elemental: 150, catalytic: 150 } });
  assert.ok(f.messages.some((text) => /closed the rift/.test(text)), `the real close: ${f.messages}`);
  assert.ok(done(f, "guardians-of-the-rift-1-rift-closed"));
  assert.ok(!done(f, "guardians-of-the-rift-10-rifts-closed"), "one of ten");
});

test("tob: a Theatre of Blood raid finished in a mode the task names (Complete the Theatre of Blood 25 Times)", (t) => {
  const f = pactsCharacter(t);
  // Verzik beaten: the raid counts the completion, by its mode, for each player still in it.
  const Stats = require("../plugins/minigames/tob/Stats.TheatreOfBlood");
  Stats.countCompletion(f.player, "entry");
  assert.equal((f.player.getAttribute("league:task-progress") ?? {})["complete-the-theatre-of-blood-25-times"], undefined, "Entry Mode is not the task's");
  Stats.countCompletion(f.player, "normal");
  assert.ok(f.messages.some((text) => /Theatre of Blood count is/.test(text)), `the real count: ${f.messages}`);
  assert.equal(f.player.getAttribute("league:task-progress")["complete-the-theatre-of-blood-25-times"], 1);
  Stats.countCompletion(f.player, "hard");
  assert.equal(f.player.getAttribute("league:task-progress")["complete-the-theatre-of-blood-25-times"], 2, "Hard Mode counts too");
});

test("emote: an emote performed from the tab, by its slot (Use the Fortis Salute emote)", async (t) => {
  const f = pactsCharacter(t);
  const emote = async () => {
    f.player.getPacketSender().sendInterfaceRemoval(); // whatever the login left open
    await send(f, { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, slot: 53, itemId: -1, buttonNum: 1 }, 1);
  };
  await emote();
  assert.ok(!done(f, "use-the-fortis-salute-emote"), `locked until Grand Champion: ${f.messages}`);
  f.player.getPacketSender().sendConfig(core.CacheDefinitions.getVarpId("colosseum_glory"), 20000);
  await emote();
  assert.ok(done(f, "use-the-fortis-salute-emote"), `the real Emotes performs it: ${f.messages}`);
});

test("take: a ground item picked up or telegrabbed where the task says (White berries in Tirannwn; a Bloody bracer in Slepe)", (t) => {
  const manager = core.ItemOnGroundManager;
  const at = (x, y, areas) => {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:areas", areas);
    f.player.moveTo(new core.Location(x, y, 0));
    f.player.needsPlacement = false;
    return f;
  };
  const lletya = at(2341, 3171, [21, 2, 7]); // Varlamore, Karamja and Tirannwn unlocked
  manager.pickup(lletya.player, manager.registers(lletya.player, new core.Item(item("White berries"))));
  assert.equal(lletya.player.getInventory().getAmount(item("White berries")), 1, `the real pick-up: ${lletya.messages}`);
  assert.equal(lletya.player.getAttribute("league:task-progress")["pick-up-10-whiteberries-in-tirannwn"], 1);
  const slepe = at(3724, 3335, [21, 2, 5]); // and Morytania
  const { MagicOnItemPacketListener } = require("../dist/net/packet/impl/MagicOnItemPacketListener");
  const bracer = manager.registers(slepe.player, new core.Item(item("Bloody bracer")));
  manager.pickup(slepe.player, manager.registers(slepe.player, new core.Item(item("Bloody bracer"))));
  assert.ok(!done(slepe, "telegrab-a-bloody-bracer"), "picked up by hand is no telegrab");
  new MagicOnItemPacketListener().landGroundItemGrab(slepe.player, bracer.getItem().getId(), bracer.getPosition());
  assert.equal(slepe.player.getInventory().getAmount(item("Bloody bracer")), 2, `the real grab lands: ${slepe.messages}`);
  assert.ok(done(slepe, "telegrab-a-bloody-bracer"));
});

for (const type of [null, 2]) {
test(`pickpocket-loot: an item in the pocket's loot (Pickpocket a Diamond From a TzHaar${type ? `, league type ${type}` : ""})`, async (t) => {
  const f = pactsCharacter(t);
  if (type) f.player.setAttribute("league:type", type); // 2020's text says "Diamond"; the pocket gives an Uncut diamond
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.THIEVING, 99);
  skills.setCurrentLevel(core.Skill.THIEVING, 99);
  f.player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(item("Fire cape"))); // the TzHaar's requirement
  core.RegionManager.loadMapFiles(1666, 3136);
  const id = [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === "TzHaar-Hur" && (core.CacheDefinitions.getNpc(each).actions ?? []).includes("Pickpocket"));
  const hur = core.NPC.create(id, new core.Location(1667, 3136, 0));
  core.World.getNpcs().add(hur);
  t.after(() => core.World.getNpcs().remove(hur));
  const option = hur.getCurrentDefinition(f.player).getActions().findIndex((action) => action?.toLowerCase() === "pickpocket") + 1;
  // Pickpocketing's own rolls: the success roll, then the table's last row, the uncut diamond.
  const rolls = [0, 0.999];
  t.mock.method(Math, "random", () => (new Error().stack.includes("Pickpocket.Thieving") ? rolls.shift() ?? 0.5 : 0.5));
  await send(f, { type: "npc_option", index: hur.getIndex(), clickType: option }, 6);
  assert.equal(f.player.getInventory().getAmount(item("Uncut diamond")), 1, `the real Thieving picks it: ${f.messages}`);
  assert.ok(done(f, "pickpocket-a-diamond-from-a-tzhaar"));
});
}

test("pickpocket-loot counts the loot as given: the wealthy citizen's 40th dry pick is the house key (Steal a House Key)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.THIEVING, 99);
  skills.setCurrentLevel(core.Skill.THIEVING, 99);
  f.player.setAttribute(require("../plugins/skills/thieving/WealthyCitizens.Thieving")._test.KEY_DRY_STREAK_ATTRIBUTE, 40);
  const { npc, clickType } = npcBeside(t, f, "Wealthy citizen", "pickpocket");
  // The success roll, then middling rolls (no clue): coins, which the dry streak swaps for the key.
  const rolls = [0];
  t.mock.method(Math, "random", () => (new Error().stack.includes("Pickpocket.Thieving") ? rolls.shift() ?? 0.5 : 0.5));
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType }, 6);
  assert.equal(f.player.getInventory().getAmount(item("House keys")), 1, `the real Thieving gives the key: ${f.messages}`);
  assert.ok(done(f, "steal-a-house-key"));
});

test("shortcut: an agility shortcut crossed, by its name (Take a Shortcut Across the Shilo Village River)", async (t) => {
  core.RegionManager.loadMapFiles(2863, 2971);
  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [21, 2]); // Varlamore and Karamja
  f.player.moveTo(new core.Location(2863, 2971, 0)); // the south bank
  f.player.needsPlacement = false;
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.AGILITY, 99);
  skills.setCurrentLevel(core.Skill.AGILITY, 99);
  await send(f, { type: "object_option", id: 16466, x: 2863, y: 2974, action: "Cross" }, 16);
  assert.equal(f.player.getLocation().getY(), 2976, `the real shortcut crosses the river: ${f.messages}`);
  assert.ok(done(f, "take-a-shortcut-across-the-shilo-village-river"));
});

test("deed: a plugin's own event of the deed (Worship the Ectofuntus; Fill a Large Pouch, not a medium one)", async (t) => {
  core.RegionManager.loadMapFiles(3658, 3517);
  const ecto = pactsCharacter(t);
  ecto.player.setAttribute("league:areas", [21, 5]); // Varlamore and Morytania
  ecto.player.moveTo(new core.Location(3658, 3517, 0)); // south of the Ectofuntus
  ecto.player.needsPlacement = false;
  ecto.player.getInventory().add(new core.Item(item("Bucket of slime")), true);
  ecto.player.getInventory().add(new core.Item(item("Bonemeal")), true);
  await send(ecto, { type: "object_option", id: 16648, x: 3658, y: 3518, action: "Worship" }, 6);
  assert.equal(ecto.player.getInventory().getAmount(item("Bucket of slime")), 0, `the real Ectofuntus takes the slime: ${ecto.messages}`);
  assert.ok(done(ecto, "worship-the-ectofuntus"));

  const rc = pactsCharacter(t);
  const skills = rc.player.getSkillManager();
  skills.setMaxLevel(core.Skill.RUNECRAFTING, 99);
  skills.setCurrentLevel(core.Skill.RUNECRAFTING, 99);
  rc.player.getInventory().add(new core.Item(item("Medium pouch")), true);
  rc.player.getInventory().add(new core.Item(item("Large pouch")), true);
  rc.player.getInventory().add(new core.Item(item("Pure essence"), 20), true);
  await inventoryOption(rc, "Medium pouch", "Fill");
  assert.ok(!done(rc, "fill-a-large-pouch"), "a medium pouch is no large one");
  await inventoryOption(rc, "Large pouch", "Fill");
  assert.ok(rc.player.getInventory().getAmount(item("Pure essence")) < 20 - 6, `the real pouches take the essence: ${rc.messages}`);
  assert.ok(done(rc, "fill-a-large-pouch"));
});

test("producing a toxic blowpipe awards its task once on the empty crafted result", async (t) => {
  const f = pactsCharacter(t);
  const inventory = f.player.getInventory();
  f.player.getSkillManager().setMaxLevel(core.Skill.FLETCHING, 78);
  f.player.getSkillManager().setCurrentLevel(core.Skill.FLETCHING, 78);
  inventory.add(new core.Item(item("Chisel")), true);
  inventory.add(new core.Item(item("Tanzanite fang")), true);
  assert.ok(!done(f, "craft-a-toxic-blowpipe"));
  const craft = () => send(f, {
    type: "inventory_use_on", itemId: item("Chisel"), slot: inventory.getSlotForItemId(item("Chisel")),
    target: { kind: "inventory", slot: inventory.getSlotForItemId(item("Tanzanite fang")) },
  }, 2);
  await craft();
  assert.equal(inventory.getAmount(item("Tanzanite fang")), 0);
  assert.equal(inventory.getAmount(item("Toxic blowpipe (empty)")), 1);
  assert.ok(done(f, "craft-a-toxic-blowpipe"));
  const points = { player: f.player, points: 0 };
  PM.emitCustomEvent("league:points", points);
  const firstPoints = points.points;
  inventory.add(new core.Item(item("Tanzanite fang")), true);
  await craft();
  assert.equal(inventory.getAmount(item("Toxic blowpipe (empty)")), 2);
  PM.emitCustomEvent("league:points", points);
  assert.equal(points.points, firstPoints, "a second craft does not award duplicate points");
});

test("deed: the heart invigorated, darts loaded, the looting bag opened, a prayer scroll read", async (t) => {
  const f = pactsCharacter(t);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(item("Imbued heart")), true);
  await inventoryOption(f, "Imbued heart", "Invigorate");
  assert.ok(f.player.getSkillManager().getCurrentLevel(core.Skill.MAGIC) > f.player.getSkillManager().getMaxLevel(core.Skill.MAGIC), `the real heart boosts Magic: ${f.messages}`);
  assert.ok(done(f, "activate-an-imbued-heart"));

  inventory.add(new core.Item(item("Toxic blowpipe")), true);
  inventory.add(new core.Item(item("Mithril dart"), 10), true);
  inventory.add(new core.Item(item("Rune dart"), 10), true);
  const useOn = (dart) => send(f, { type: "inventory_use_on", itemId: item(dart), slot: inventory.getSlotForItemId(item(dart)), target: { kind: "inventory", slot: inventory.getSlotForItemId(item("Toxic blowpipe")) } }, 2);
  await useOn("Mithril dart");
  assert.ok(f.messages.includes("Darts: <col=007f00>Mithril dart x 10</col>."), `the real blowpipe loads them and answers with its Check line: ${f.messages}`);
  assert.ok(!done(f, "load-a-blowpipe-with-rune-darts"), "mithril darts are no rune darts");
  await useOn("Rune dart");
  assert.ok(done(f, "load-a-blowpipe-with-rune-darts"), `rune darts loaded: ${f.messages}`);

  inventory.add(new core.Item(item("Looting bag")), true);
  await inventoryOption(f, "Looting bag", "Open");
  assert.ok(done(f, "open-a-looting-bag"), `the real bag opens: ${f.messages}`);

  inventory.add(new core.Item(item("Arcane prayer scroll")), true);
  await inventoryOption(f, "Arcane prayer scroll", "Read");
  await send(f, { type: "dialogue_continue", widgetId: 193 << 16, childIndex: 0 }, 2); // the box of the scroll comes before its menu
  await send(f, { type: "dialogue_continue", widgetId: core.OptionDialogue.OPTIONS_WIDGET_ID, childIndex: 1 }, 2);
  assert.equal(inventory.getAmount(item("Arcane prayer scroll")), 0, `the real scroll is read: ${f.messages}`);
  assert.ok(done(f, "activate-an-arcane-or-dexterous-prayer-scroll"));
});

test("deed: the Lunar spellbook switched to at an altar, the run turned off from the orb", async (t) => {
  core.RegionManager.loadMapFiles(1666, 3136);
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.DEFENCE, 40);
  skills.setCurrentLevel(core.Skill.DEFENCE, 40);
  // The altar switches only to unlocked books (Wiki: Occult altar): Desert Treasure I and Lunar Diplomacy done.
  for (const key of ["desert_treasure_i", "lunar_diplomacy"]) {
    const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === key);
    quest.setStage(f.player, quest.completionValue);
  }
  const altar = new core.GameObject(core.ObjectIdentifiers.ALTAR_OF_THE_OCCULT, new core.Location(1667, 3136, 0), 10, 0, null);
  core.ObjectManager.register(altar, true);
  t.after(() => core.ObjectManager.deregister(altar, true));
  await send(f, { type: "object_option", id: altar.getId(), x: 1667, y: 3136, action: "Ancient" }, 4);
  assert.ok(!done(f, "switch-to-the-lunar-spellbook"), `the Ancient book is no Lunar one: ${f.messages}`);
  await send(f, { type: "object_option", id: altar.getId(), x: 1667, y: 3136, action: "Lunar" }, 4);
  assert.equal(f.player.getSpellbook(), core.MagicSpellbook.LUNAR, `the real altar switches the book: ${f.messages}`);
  assert.ok(done(f, "switch-to-the-lunar-spellbook"));

  f.player.setRunning(false);
  f.player.setRunEnergy?.(10000);
  await send(f, { type: "varp_transmit", varpId: 173, value: 1 }, 1);
  assert.ok(f.player.isRunningReturn() && !done(f, "turn-off-your-run"), "turned on is no turning off");
  await send(f, { type: "varp_transmit", varpId: 173, value: 0 }, 1);
  assert.ok(!f.player.isRunningReturn(), "the real toggle turns it off");
  assert.ok(done(f, "turn-off-your-run"));
});

test("deed: a special attack performed, by its weapon (the Dragon Axe's Lumber Up); a cannon set up", async (t) => {
  core.RegionManager.loadMapFiles(1666, 3136);
  const f = pactsCharacter(t);
  f.player.getSkillManager().setMaxLevel(core.Skill.ATTACK, 60);
  f.player.getSkillManager().setCurrentLevel(core.Skill.ATTACK, 60);
  f.player.getInventory().add(new core.Item(item("Dragon axe")), true);
  await inventoryOption(f, "Dragon axe", "Wield", 2);
  assert.equal(f.player.getEquipment().get(core.Equipment.WEAPON_SLOT).getId(), item("Dragon axe"), `the real equipment wields it: ${f.messages}`);
  const orb = core.CacheDefinitions.getComponentId("orbs:specbutton");
  await send(f, { type: "widget_action", widgetId: orb, groupId: orb >>> 16, childId: orb & 0xffff, slot: 65535, itemId: 65535, buttonNum: 1 }, 2);
  assert.ok(f.player.getSpecialPercentage() < 100, `the real special spends its energy: ${f.messages}`);
  assert.ok(done(f, "use-the-special-attack-of-a-dragon-axe") && done(f, "perform-a-special-attack"));

  const gunner = pactsCharacter(t);
  for (const part of ["Cannon base", "Cannon stand", "Cannon barrels", "Cannon furnace"]) gunner.player.getInventory().add(new core.Item(item(part)), true);
  await inventoryOption(gunner, "Cannon base", "Set-up", 1, 12);
  assert.ok(gunner.player.getInventory().getAmount(item("Cannon furnace")) === 0, `the real set-up uses every part: ${gunner.messages}`);
  assert.ok(done(gunner, "set-up-a-dwarf-cannon"));
});

test("deed: iron arrows fired, kept or not, counting to six; bronze ones not (Shoot 6 iron arrows)", (t) => {
  const f = pactsCharacter(t);
  const I = core.ItemIdentifiers;
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(I.SHORTBOW, 1));
  f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.BRONZE_ARROW, 100));
  const at = f.player.getLocation().clone();
  for (let shot = 0; shot < 6; shot++) core.CombatFactory.decrementAmmo(f.player, at, 1);
  assert.equal(done(f, "shoot-6-iron-arrows"), false, "bronze arrows are not iron arrows");
  f.player.getEquipment().setItem(core.Equipment.AMMUNITION_SLOT, new core.Item(I.IRON_ARROW, 100));
  for (let shot = 0; shot < 5; shot++) core.CombatFactory.decrementAmmo(f.player, at, 1);
  assert.equal(done(f, "shoot-6-iron-arrows"), false, "five are not six");
  core.CombatFactory.decrementAmmo(f.player, at, 1);
  assert.ok(done(f, "shoot-6-iron-arrows"), "the sixth completes it");
});

test("deed: a weed raked from a flower patch (Rake a Flower Patch), not from an allotment", async (t) => {
  const { CACHE } = require("../plugins/skills/farming/Data.Farming");
  const rakeAt = async (type) => {
    // The Civitas illa Fortis patches, an open walk away.
    const patch = CACHE.patches.find((each) => each.type === type && each.x === 1585);
    core.RegionManager.loadMapFiles(patch.x, patch.y);
    const f = pactsCharacter(t, [1592, 3096, 0]);
    f.player.setAttribute("league:areas", [21, 1, 2, 3, 4, 5, 6, 7, 8, 11, 20]);
    f.player.getInventory().add(new core.Item(item("Rake")), true);
    await send(f, { type: "object_option", id: patch.id, x: patch.x, y: patch.y, action: "Rake" }, 12);
    return f;
  };
  const allotment = await rakeAt("ALLOTMENT");
  assert.ok(allotment.player.getInventory().getAmount(item("Weeds")) > 0, `the real rake weeds it: ${allotment.messages}`);
  assert.ok(!done(allotment, "rake-a-flower-patch"));
  const flower = await rakeAt("FLOWER");
  assert.ok(flower.player.getInventory().getAmount(item("Weeds")) > 0, `the real rake weeds it: ${flower.messages}`);
  assert.ok(done(flower, "rake-a-flower-patch"));
});

test("deed: a bucket filled from a compost bin of supercompost (Fill a Bucket With Supercompost)", async (t) => {
  const { CACHE } = require("../plugins/skills/farming/Data.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const bin = CACHE.patches.find((each) => each.type === "COMPOST" && each.x === 3056); // Falador's
  core.RegionManager.loadMapFiles(bin.x, bin.y);
  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [21, 3]); // Varlamore and Asgarnia
  // South of it: the side the bin's access mask (7836: 27, face 0) leaves open (#7942).
  f.player.moveTo(new core.Location(bin.x, bin.y - 1, bin.z));
  f.player.needsPlacement = false;
  // A bin rotted to supercompost and opened, as the bin's own state keeps it.
  Patches.stateFor(f.player, bin).bin = { count: 3, super: 3, tomatoes: 0, tier: 2, closedAt: 1, open: true };
  Patches.syncPatch(f.player, bin);
  f.player.getInventory().add(new core.Item(item("Bucket")), true);
  await send(f, { type: "object_option", id: bin.id, x: bin.x, y: bin.y, action: "Take" }, 2);
  for (let i = 0; i < 4; i++) Patches.tick();
  assert.equal(f.player.getInventory().getAmount(item("Supercompost")), 1, `the real bin fills the bucket: ${f.messages}`);
  assert.ok(done(f, "fill-a-bucket-with-supercompost"));
});

/** A cache NPC of the name with the option, beside the player; the option's click. */
function npcBeside(t, f, name, option) {
  const id = [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === name && (core.CacheDefinitions.getNpc(each).actions ?? []).some((action) => action?.toLowerCase() === option));
  const at = f.player.getLocation();
  const npc = core.NPC.create(id, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return { npc, clickType: npc.getCurrentDefinition(f.player).getActions().findIndex((action) => action?.toLowerCase() === option) + 1 };
}

test("npc-op: an NPC's option that something answered (Talk to a Gladiator); Renu's Pet is answered too", async (t) => {
  core.RegionManager.loadMapFiles(1666, 3136);
  const f = pactsCharacter(t);
  const gladiator = npcBeside(t, f, "Gladiator", "talk-to");
  await send(f, { type: "npc_option", index: gladiator.npc.getIndex(), clickType: gladiator.clickType }, 4);
  assert.ok(f.player.getDialogueManager().isActive(), `the real Talk-to starts the Wiki's dialogue: ${f.messages}`);
  assert.ok(done(f, "talk-to-a-gladiator"));
  // Renu's Pet is answered now (Renu.Quetzals.js): "Pet Renu" is its headpat's deed, not the npc-op
  // (league-task-completions.test.cjs times it); the real click completes it once she pats.
  const other = pactsCharacter(t);
  const renu = npcBeside(t, other, "Renu", "pet");
  await send(other, { type: "npc_option", index: renu.npc.getIndex(), clickType: renu.clickType }, 4);
  assert.ok(!other.messages.includes("Nothing interesting happens."), `Renu's Pet is answered: ${other.messages}`);
  assert.ok(done(other, "pet-renu"));
});

test("deed: bones fed to a Varlamore dog, not meat (Feed a dog some bones; RSProx 237/1098 tick 10208)", async (t) => {
  core.RegionManager.loadMapFiles(1666, 3136);
  const feed = async (food) => {
    const f = pactsCharacter(t);
    const dog = npcBeside(t, f, "Chiribaya", "shoo-away");
    f.player.getInventory().setItem(0, new core.Item(item(food), 1));
    await send(f, { type: "item_on_npc", targetIndex: dog.npc.getIndex(), itemId: item(food), slot: 0, widgetId: 149 << 16 }, 6);
    assert.equal(f.player.getInventory().getAmount(item(food)), 0, `the real dog eats the ${food}: ${f.messages}`);
    return f;
  };
  const meat = await feed("Raw beef");
  assert.ok(!done(meat, "feed-a-dog-some-bones"), "meat is no bones");
  const bones = await feed("Bones");
  assert.ok(bones.messages.includes("You give the dog some nice bones.<br>It happily gnaws on them."), bones.messages.join(" | "));
  assert.ok(done(bones, "feed-a-dog-some-bones"));
});

test("deed: a long rope attached to a Darkmeyer wall (Create the long rope shortcut in Darkmeyer; RSProx 227/1862 tick 18627)", async (t) => {
  core.RegionManager.loadMapFiles(3667, 3375);
  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [21, 2, 5]); // Varlamore, Karamja and Morytania unlocked
  f.player.moveTo(new core.Location(3667, 3375, 0)); // Darkmeyer's side of the inner wall
  f.player.needsPlacement = false;
  const rope = item("Long rope");
  f.player.getInventory().setItem(0, new core.Item(rope, 1));
  assert.ok(!done(f, "create-the-long-rope-shortcut-in-darkmeyer"));
  const wall = core.CacheDefinitions.getLocId("darkm_outer_wall_2h_shortcut");
  await send(f, { type: "item_on_object", itemId: rope, slot: 0, widgetId: 149 << 16, objectId: wall, x: 3668, y: 3375 }, 6);
  assert.equal(f.player.getInventory().getAmount(rope), 0, `the real wall takes the rope: ${f.messages}`);
  assert.ok(done(f, "create-the-long-rope-shortcut-in-darkmeyer"), "the first rope attached completes it");
});

test("produce: a baked potato buttered (Butter a potato; RSProx 237/1105 tick 14343)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.COOKING, 39);
  skills.setCurrentLevel(core.Skill.COOKING, 39);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(item("Baked potato")), true);
  inventory.add(new core.Item(item("Pat of butter")), true);
  await send(f, { type: "inventory_use_on", itemId: item("Pat of butter"), slot: 1, target: { kind: "inventory", slot: 0 } }, 6);
  assert.equal(inventory.getAmount(item("Potato with butter")), 1, `the real Cooking butters it: ${f.messages}`);
  assert.ok(done(f, "butter-a-potato"));
});

test("kill-each: one death of each NPC, in the task's area (Defeat a Moss, Fire & Hill Giant in Kourend)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [21, 2, 20]); // Varlamore, Karamja and Kourend unlocked
  f.player.moveTo(new core.Location(1640, 3670, 0)); // Kourend Castle's grounds
  f.player.needsPlacement = false;
  kill(f, "Moss giant");
  kill(f, "Moss giant");
  kill(f, "Fire giant");
  assert.ok(!done(f, "defeat-a-moss-fire-and-hill-giant-in-kourend"), "no Hill Giant yet");
  assert.deepEqual(f.player.getAttribute("league:task-kills")["defeat-a-moss-fire-and-hill-giant-in-kourend"], { "Moss giant": 1, "Fire giant": 1 });
  kill(f, "Hill Giant");
  assert.ok(done(f, "defeat-a-moss-fire-and-hill-giant-in-kourend"));
});

/** A real NPC of the cache's name beside the player, killed with one blow of `opts` (the last hit
 * `onCombatHitResolved` records). `hurt` makes it have damaged the player first (a `noDamage` kill must not). */
function killWith(f, name, opts = {}) {
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
  const id = typeof name === "number" ? name : core.CacheDefinitions.getNpcId(name) ?? [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === name);
  assert.ok(id !== undefined && id !== null, `no NPC ${name}`);
  const at = f.player.getLocation();
  const npc = new NPC(id, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
  const style = opts.style ?? core.CombatType.MELEE;
  const damage = opts.damage ?? 1;
  if (opts.hurt) PM.emitCombatHitResolved({ attacker: npc, target: f.player, hit: { getSpell: () => null, getCombatType: () => style, getTotalDamage: () => 1 } });
  PM.emitCombatHitResolved({ attacker: f.player, target: npc, hit: { getSpell: () => opts.spell ?? null, getCombatType: () => style, getTotalDamage: () => damage } });
  npc.getCombat().addDamage(f.player, damage);
  const task = new NPCDeathTask(npc);
  task.execute();
  task.execute();
}

test("conditional kill: the killing blow's weapon must be the one named (Defeat a Scorpion with a Mithril Spear)", (t) => {
  const f = pactsCharacter(t);
  killWith(f, "Scorpion");
  assert.ok(!done(f, "defeat-a-scorpion-with-a-mithril-spear"), "an unarmed blow is not the spear");
  f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(item("Rune scimitar")));
  killWith(f, "Scorpion");
  assert.ok(!done(f, "defeat-a-scorpion-with-a-mithril-spear"), "another weapon is not the spear");
  f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(item("Mithril spear")));
  killWith(f, "Scorpion");
  assert.ok(done(f, "defeat-a-scorpion-with-a-mithril-spear"), f.messages.join(" | "));
});

test("conditional kill: the killing blow is the hit that takes the last hitpoints, not one landing after it that tick", (t) => {
  const f = pactsCharacter(t);
  f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(item("Mithril spear")));
  const method = core.CombatFactory.MELEE_COMBAT;
  const spear = { rollAccuracy: false, handleAfterHitEffects: false };
  const cannonball = { ...spear, experience: false, noWeapon: true };
  const scorpion = [...Array(20000).keys()].find((id) => core.CacheDefinitions.getNpc(id)?.name === "Scorpion");
  for (const [first, second, counts] of [[cannonball, spear, false], [spear, cannonball, true]]) {
    const npc = new core.NPC(scorpion, f.player.getLocation().clone());
    npc.setRegistered(true); npc.setNeedsPlacement(false);
    t.after(() => { npc.setRegistered(false); core.TaskManager.cancelTasks(npc); });
    const hits = [first, second].map((config) => new core.PendingHit(f.player, npc, method, { ...config, damage: npc.getHitpoints() }));
    for (const hit of hits) core.CombatFactory.executeHit(hit);
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle() + 1);
    assert.equal(npc.getHitpoints(), 0);
    const { NPCDeathTask } = require("../dist/game/task/impl/NPCDeathTask");
    const death = new NPCDeathTask(npc);
    death.execute(); death.execute();
    assert.equal(done(f, "defeat-a-scorpion-with-a-mithril-spear"), counts);
  }
});

test("conditional kill: the killing blow's spell must be of the element named (Defeat an Imp with an earth spell)", (t) => {
  const f = pactsCharacter(t);
  killWith(f, "Imp", { spell: core.CombatSpells.WIND_BLAST });
  assert.ok(!done(f, "defeat-an-imp-with-an-earth-spell"), "a wind spell is not an earth one");
  killWith(f, "Imp", { spell: core.CombatSpells.EARTH_BLAST });
  assert.ok(done(f, "defeat-an-imp-with-an-earth-spell"), f.messages.join(" | "));
});

test("conditional kill: the killing blow's style must be the one named (Defeat a Oryx with melee)", (t) => {
  const f = pactsCharacter(t);
  killWith(f, "Oryx", { style: core.CombatType.RANGED });
  assert.ok(!done(f, "defeat-a-oryx-with-melee"), "a ranged blow is not melee");
  killWith(f, "Oryx", { style: core.CombatType.MELEE });
  assert.ok(done(f, "defeat-a-oryx-with-melee"), f.messages.join(" | "));
});

test("conditional kill: one blow of at least the target's hitpoints (Defeat a Rock Crab in one hit)", (t) => {
  const f = pactsCharacter(t);
  const { NPC } = require("../dist/game/entity/impl/npc/NPC");
  const id = [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === "Rock Crab");
  const hp = new NPC(id, new core.Location(0, 0, 0)).getMaxHitpoints();
  killWith(f, "Rock Crab", { damage: hp - 1 });
  assert.ok(!done(f, "defeat-a-rock-crab-in-one-hit"), "one short of its hitpoints is no one-hit kill");
  killWith(f, "Rock Crab", { damage: hp });
  assert.ok(done(f, "defeat-a-rock-crab-in-one-hit"), f.messages.join(" | "));
});

test("conditional kill: the target must not have damaged a player (Defeat a Jaguar without taking any damage from it)", (t) => {
  const f = pactsCharacter(t);
  killWith(f, "Jaguar", { hurt: true });
  assert.ok(!done(f, "defeat-a-jaguar-without-taking-any-damage-from-it"), "it hurt a player");
  killWith(f, "Jaguar");
  assert.ok(done(f, "defeat-a-jaguar-without-taking-any-damage-from-it"), f.messages.join(" | "));
});

test("conditional kill: a Kalphite killed with a Keris partisan, in Trailblazer Reloaded and Raging Echoes", (t) => {
  for (const league of [4, 5]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", league);
    killWith(f, "Kalphite Worker");
    assert.ok(!done(f, "kill-a-kalphite-with-the-keris-partisan"), `league ${league}: an unarmed blow`);
    f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(25979));
    killWith(f, "Scorpion");
    assert.ok(!done(f, "kill-a-kalphite-with-the-keris-partisan"), `league ${league}: a Keris on a Scorpion`);
    killWith(f, "Kalphite Soldier");
    assert.ok(done(f, "kill-a-kalphite-with-the-keris-partisan"), `league ${league}: ${f.messages.join(" | ")}`);
  }
});

test("kill: a Slayer boss and one of Fenkenstrain's experiments (Trailblazer Reloaded)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 4);
  kill(f, "Goblin");
  assert.ok(!done(f, "defeat-a-slayer-boss") && !done(f, "defeat-one-of-fenkenstrain-s-experiments"));
  kill(f, "Experiment");
  assert.ok(done(f, "defeat-one-of-fenkenstrain-s-experiments"));
  kill(f, "Cerberus");
  assert.ok(done(f, "defeat-a-slayer-boss"));
});

test("conditional kill: the equipment worn at the death (Defeat a Jubster while dressed like it)", (t) => {
  const f = pactsCharacter(t);
  killWith(f, "Jubster");
  assert.ok(!done(f, "defeat-a-jubster-while-dressed-like-it"), "no beret, no kill");
  f.player.getEquipment().set(core.Equipment.HEAD_SLOT ?? 0, new core.Item(item("Black beret")));
  killWith(f, "Jubster");
  assert.ok(done(f, "defeat-a-jubster-while-dressed-like-it"), f.messages.join(" | "));
});

test("conditional kill: solo, no other player's damage (the condition the solo boss tasks need)", (t) => {
  // No catalog task uses it yet (Defeat Nex Solo and Defeat the Royal Titans solo need an
  // encounter-level signal), so the decision itself is driven: nobody else's damage passes.
  const { blowSatisfies } = require("../plugins/modes/leaguetasks/Triggers.LeagueTasks")._test;
  const task = { trigger: { kind: "kill", npcs: ["Nex"], solo: true, count: 1 } };
  const player = { isRegistered: () => true };
  const partner = { isRegistered: () => true };
  const gone = { isRegistered: () => false };
  const blow = { weapon: -1, spell: null, style: "melee", damage: 5, worn: new Set(), hitpoints: 10 };
  assert.ok(blowSatisfies(task, blow, { npc: {}, damagers: [player] }, player), "alone it passes");
  assert.ok(!blowSatisfies(task, blow, { npc: {}, damagers: [player, partner] }, player), "a second damager fails it");
  assert.ok(blowSatisfies(task, blow, { npc: {}, damagers: [player, gone] }, player), "an unregistered damager is no partner");
  const open = { trigger: { kind: "kill", npcs: ["Nex"], count: 1 } };
  assert.ok(blowSatisfies(open, blow, { npc: {}, damagers: [player, partner] }, player), "without solo another damager is fine");
});

test("conditional kill: so many kills within a window of ticks (Defeat 3 chickens in 6 seconds)", (t) => {
  const f = pactsCharacter(t);
  killWith(f, "Chicken");
  killWith(f, "Chicken");
  assert.ok(!done(f, "defeat-3-chickens-in-6-seconds"), "two is short of three");
  killWith(f, "Chicken");
  assert.ok(done(f, "defeat-3-chickens-in-6-seconds"), f.messages.join(" | "));
});

test("kill-any-with: any NPC killed with one of the items as the final blow (Defeat 5 creatures with a mace)", (t) => {
  const f = pactsCharacter(t);
  f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(item("Rune scimitar")));
  for (let i = 0; i < 6; i++) killWith(f, "Chicken");
  assert.ok(!done(f, "defeat-5-creatures-with-a-mace"), "a scimitar is no mace");
  f.player.getEquipment().set(core.Equipment.WEAPON_SLOT, new core.Item(item("Iron mace")));
  for (let i = 0; i < 4; i++) killWith(f, "Chicken");
  assert.ok(!done(f, "defeat-5-creatures-with-a-mace"), "four of five");
  killWith(f, "Goblin");
  assert.ok(done(f, "defeat-5-creatures-with-a-mace"), f.messages.join(" | "));
});

test("kill-any-one: one of a group reaching the count, a mix counting nothing (Defeat Any God Wars Dungeon Boss 100 Times)", (t) => {
  const f = pactsCharacter(t);
  for (let i = 0; i < 50; i++) { killWith(f, "Kree'arra"); killWith(f, "General Graardor"); }
  assert.ok(!done(f, "defeat-any-god-wars-dungeon-boss-100-times"), "fifty and fifty is no one boss at one hundred");
  for (let i = 0; i < 50; i++) killWith(f, "Kree'arra");
  assert.ok(done(f, "defeat-any-god-wars-dungeon-boss-100-times"), f.messages.join(" | "));
  assert.ok(!done(f, "defeat-any-god-wars-dungeon-boss-250-times"), "a hundred is short of two hundred and fifty");
});

test("kill-each with noLeave: every king without leaving; a step outside wipes it (Defeat the Dagannoth Kings Without Leaving)", (t) => {
  const f = pactsCharacter(t, [2910, 4440, 0], [8]); // Unlock the Fremennik Province before entering its lair.
  f.player.moveTo(new core.Location(2910, 4440, 0));
  f.player.needsPlacement = false;
  killWith(f, "Dagannoth Rex");
  killWith(f, "Dagannoth Prime");
  assert.deepEqual(f.player.getAttribute("league:task-kills")["defeat-the-dagannoth-kings-without-leaving"], { "Dagannoth Rex": 1, "Dagannoth Prime": 1 });
  // Leaving the lair: the crossed map square is the leaving edge (no per-tick hook).
  f.player.moveTo(new core.Location(2900, 4300, 0));
  PM.emitPlayerMapSquareChange({ player: f.player, previous: new core.Location(2910, 4440, 0), location: new core.Location(2900, 4300, 0) });
  assert.equal(f.player.getAttribute("league:task-kills")["defeat-the-dagannoth-kings-without-leaving"], undefined, "a step outside the lairs wipes the counts");
  assert.ok(!done(f, "defeat-the-dagannoth-kings-without-leaving"));
  killWith(f, "Dagannoth Supreme");
  assert.ok(!done(f, "defeat-the-dagannoth-kings-without-leaving"), "a kill outside its lairs is no kill");

  // A teleport-like map square change is another leaving edge (a move to another 64x64 square).
  f.player.moveTo(new core.Location(2910, 4440, 0));
  f.player.needsPlacement = false;
  killWith(f, "Dagannoth Rex");
  assert.equal(f.player.getAttribute("league:task-kills")["defeat-the-dagannoth-kings-without-leaving"]?.["Dagannoth Rex"], 1);
  f.player.moveTo(new core.Location(2900, 4300, 0));
  PM.emitPlayerMapSquareChange({ player: f.player, previous: new core.Location(2910, 4440, 0), location: new core.Location(2900, 4300, 0) });
  assert.equal(f.player.getAttribute("league:task-kills")["defeat-the-dagannoth-kings-without-leaving"], undefined, "an out-of-lair square change wipes the counts");

  // A stale session's counts (logged out inside) are swept at login.
  f.player.moveTo(new core.Location(2910, 4440, 0));
  f.player.needsPlacement = false;
  killWith(f, "Dagannoth Rex");
  assert.ok(f.player.getAttribute("league:task-kills")["defeat-the-dagannoth-kings-without-leaving"]);
  f.player.moveTo(new core.Location(1908, 4367, 0));
  PM.emitCustomEvent("league:login", { player: f.player, league: 6 });
  assert.equal(f.player.getAttribute("league:task-kills")["defeat-the-dagannoth-kings-without-leaving"], undefined, "login sweeps counts held outside the place");

  // Inside again, the three kings in a sitting complete it.
  f.player.moveTo(new core.Location(2910, 4440, 0));
  f.player.needsPlacement = false;
  killWith(f, "Dagannoth Rex");
  killWith(f, "Dagannoth Prime");
  killWith(f, "Dagannoth Supreme");
  assert.ok(done(f, "defeat-the-dagannoth-kings-without-leaving"), f.messages.join(" | "));
});

test("an area's gift completes its task though the task's own area is locked (The Garden of Death with the Desert)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  f.player.setAttribute("league:areas", [6]);
  const id = "complete-the-garden-of-death";
  PM.emitCustomEvent("league:complete-task", { player: f.player, id });
  assert.ok(!done(f, id), "its own area, Kourend, is locked");
  PM.emitCustomEvent("league:complete-task", { player: f.player, id, gift: true });
  assert.ok(done(f, id), f.messages.join(" | "));
});

test("ca-complete: the task is a Combat Achievement, from its completion (Defeat Awakened Vardorvis)", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("combat-achievements:completed", { player: f.player, silent: false, task: { id: 1, name: "Vardorvis Sleeper", tier: "Elite" } });
  assert.ok(done(f, "defeat-awakened-vardorvis"), f.messages.join(" | "));
});

test("ca-complete backfills at login from the achievement's own state (a CA cannot be done twice)", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  // A character who completed the achievement before this league task existed: the CA state is saved
  // but the league task is not. It is completed through the achievements plugin itself, so the league
  // task is never named (no `combat-achievements:completed` for it), then the save is reloaded.
  const first = pactsCharacter(t);
  const ca = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
  ca.complete(first.player, "Vardorvis Sleeper", { silent: true });
  assert.equal(ca.isComplete(first.player, require("../plugins/achievements/combatachievements/Data.CombatAchievements").taskNamed("Vardorvis Sleeper").id), true);
  // The deploy's save predates the league task, so its league task map does not hold this one.
  first.player.setAttribute("league:tasks", {}, true);
  assert.ok(!done(first, "defeat-awakened-vardorvis"), "the league task is not in the save");
  const saved = PlayerSave.fromPlayer(first.player);

  const reloaded = pactsCharacter(t);
  saved.applyToPlayer(reloaded.player);
  reloaded.player.setAttribute("league:tasks", {}, true);
  assert.ok(!done(reloaded, "defeat-awakened-vardorvis"), "not done before the login sweep");
  PM.emitCustomEvent("league:login", { player: reloaded.player, league: 6 });
  assert.ok(done(reloaded, "defeat-awakened-vardorvis"), `the login sweep backfills it: ${reloaded.messages.join(" | ")}`);
});

test("deed: the Penance Queen's own kill event (Defeat the Penance Queen)", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("barbarian-assault:queen-kill", { player: f.player, awardPoints: false });
  assert.ok(done(f, "defeat-the-penance-queen"), f.messages.join(" | "));
});

test("conditional/area kills: the monster and the place (Snail, Elf, Tortoise, Spinner, Hydra, Guard, Imp)", (t) => {
  const at = (x, y) => { const f = pactsCharacter(t); f.player.setAttribute("league:areas", [21, 5, 7, 4, 20, 3]); f.player.moveTo(new core.Location(x, y, 0)); f.player.needsPlacement = false; return f; };
  const snail = at(3500, 3500); // Morytania
  killWith(snail, "Blood Blamish Snail");
  assert.ok(done(snail, "defeat-a-snail"), "a blamish snail in Morytania");
  const elf = at(2351, 3164); // Tirannwn
  killWith(elf, "Elf Warrior");
  assert.ok(done(elf, "defeat-an-elf-in-tirannwn"));
  const tortoise = at(2700, 3400); // Kandarin
  killWith(tortoise, 6075);
  assert.ok(!done(tortoise, "defeat-a-tortoise-with-riders-in-kandarin"), "the tortoise without riders");
  killWith(tortoise, 6076);
  assert.ok(done(tortoise, "defeat-a-tortoise-with-riders-in-kandarin"), "the tortoise with riders");
  const spinners = at(2660, 2600); // Pest Control's arena, Asgarnia
  for (let i = 0; i < 5; i++) killWith(spinners, "Spinner");
  assert.ok(done(spinners, "defeat-5-spinners"), spinners.messages.join(" | "));
  const hydra = at(1290, 10240); // the Karuulm Slayer Dungeon
  killWith(hydra, "Hydra");
  assert.ok(done(hydra, "defeat-a-hydra"));
  const guard = at(1640, 9570); // the Kualti Headquarters Barracks
  killWith(guard, "Guard");
  assert.ok(done(guard, "defeat-a-guard-in-varlamore-underground"));
  const imp = at(1380, 9451); // the Kastori basement
  killWith(imp, "Imp");
  assert.ok(done(imp, "defeat-an-imp-in-a-basement"));
});

/** An inventory item's option, as the client clicks it. */
async function inventoryOption(f, name, option, optionIndex = 1, count = 4) {
  const id = item(name);
  await send(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option, optionIndex }, count);
}

test("bury: bones buried by hand count, any kind for 'Bury 6 bones' and the named ones for theirs", async (t) => {
  const f = pactsCharacter(t);
  f.player.getInventory().add(new core.Item(item("Dragon bones")), true);
  await inventoryOption(f, "Dragon bones", "Bury");
  assert.equal(f.player.getInventory().getAmount(item("Dragon bones")), 0, `the real Prayer buries it: ${f.messages}`);
  assert.ok(done(f, "bury-some-wyvern-or-dragon-bones"));
  assert.equal(f.player.getAttribute("league:task-progress")["bury-6-bones"], 1);
});

test("burn: logs lit for a fire (Burn Some Normal Logs)", async (t) => {
  const f = pactsCharacter(t);
  core.RegionManager.loadMapFiles(1666, 3136);
  f.player.getInventory().add(new core.Item(item("Tinderbox")), true);
  f.player.getInventory().add(new core.Item(item("Logs")), true);
  t.mock.method(Math, "random", () => 0);
  await send(f, { type: "inventory_use_on", itemId: item("Tinderbox"), slot: 0, target: { kind: "inventory", slot: 1 } }, 10);
  assert.equal(f.player.getInventory().getAmount(item("Logs")), 0, `the real Firemaking lights it: ${f.messages}`);
  assert.ok(done(f, "burn-some-normal-logs"));
});

test("burn: logs Woodsman burns as they are chopped count, Endless Harvest's doubled set too, none banked", async (t) => {
  const f = pactsCharacter(t);
  // Demonic Pacts' Endless Harvest (tier 1, slot 1) and Woodsman (tier 2, slot 3), their toggles on (the default).
  f.player.setAttribute("league:relics", { 0: 1, 1: 3 });
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.FIREMAKING, 99);
  skills.setCurrentLevel(core.Skill.FIREMAKING, 99);
  const firemaking = skills.getExperience(core.Skill.FIREMAKING);
  const burnt = [];
  PM.createApi("WoodsmanBurnObserver").onCustomEvent("league:log-burnt", (event) => event.player === f.player && burnt.push(event.amount));
  assert.equal(await chop(t, f, 1666, 3136), 0, `the logs are burnt, not carried: ${f.messages}`);
  const logs = burnt.reduce((sum, amount) => sum + amount, 0);
  assert.ok(logs > 0 && logs % 2 === 0, `each chop burns two logs (Endless Harvest's doubled set): ${JSON.stringify(burnt)}`);
  const magic = item("Magic logs");
  assert.equal(f.player.getBank(core.Bank.getTabForItem(f.player, magic)).getAmount(magic), 0, "nothing banked");
  assert.ok(skills.getExperience(core.Skill.FIREMAKING) > firemaking, "the Firemaking XP");
  assert.ok(done(f, "burn-some-magic-logs"), `Burn Some Magic Logs: ${JSON.stringify(f.player.getAttribute("league:task-progress"))}`);
});

test("burn-food: food burnt on a fire (Burn Some Food)", async (t) => {
  const f = pactsCharacter(t);
  core.RegionManager.loadMapFiles(1666, 3136);
  const range = new core.GameObject(core.ObjectIdentifiers.FIRE, new core.Location(1667, 3136, 0), 10, 0, null);
  core.ObjectManager.register(range, true);
  t.after(() => core.ObjectManager.deregister(range, true));
  f.player.getInventory().add(new core.Item(item("Raw shrimps")), true);
  t.mock.method(Math, "random", () => 0); // a roll of 0 is under any burn chance
  await send(f, { type: "item_on_object", itemId: item("Raw shrimps"), slot: 0, widgetId: 149 << 16, objectId: range.getId(), x: 1667, y: 3136 }, 10);
  assert.equal(f.player.getInventory().getAmount(item("Burnt shrimp")), 1, `the real Cooking burns it: ${f.messages}`);
  assert.ok(done(f, "burn-some-food"));
});

test("cast: a spell whose cost is paid, named by the server's registries (Cast Low Level Alchemy)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.MAGIC, 99);
  skills.setCurrentLevel(core.Skill.MAGIC, 99);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(item("Nature rune"), 1), true);
  inventory.add(new core.Item(item("Fire rune"), 3), true);
  inventory.add(new core.Item(item("Bronze dagger")), true);
  const spell = core.CacheDefinitions.getSpellByName("Low Level Alchemy");
  const slot = inventory.getSlotForItemId(item("Bronze dagger"));
  await send(f, { type: "widget_target", sourceWidgetId: spell.widgetId, sourceItemId: spell.itemId, sourceSlot: -1, targetWidgetId: 149 << 16, targetItemId: item("Bronze dagger"), targetSlot: slot }, 4);
  assert.equal(inventory.getAmount(item("Bronze dagger")), 0, `the real alchemy casts: ${f.messages}`);
  assert.ok(done(f, "cast-low-level-alchemy"));
});

test("alch: an alchemy paying at least the coins (Convert an item into at least 500 coins)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.MAGIC, 99);
  skills.setCurrentLevel(core.Skill.MAGIC, 99);
  const inventory = f.player.getInventory();
  inventory.add(new core.Item(item("Nature rune"), 2), true);
  inventory.add(new core.Item(item("Fire rune"), 10), true);
  const spell = core.CacheDefinitions.getSpellByName("High Level Alchemy");
  const { MagicOnItemPacketListener } = require("../dist/net/packet/impl/MagicOnItemPacketListener");
  const alch = async (name) => {
    f.player.setAttribute(MagicOnItemPacketListener.ALCH_NEXT_CAST_ATTRIBUTE, 0); // the last cast's delay over
    inventory.add(new core.Item(item(name)), true);
    await send(f, { type: "widget_target", sourceWidgetId: spell.widgetId, sourceItemId: spell.itemId, sourceSlot: -1, targetWidgetId: 149 << 16, targetItemId: item(name), targetSlot: inventory.getSlotForItemId(item(name)) }, 6);
  };
  await alch("Bronze dagger");
  assert.ok(inventory.getAmount(core.ItemIdentifiers.COINS) > 0, `the real alchemy pays: ${f.messages}`);
  assert.ok(!done(f, "convert-an-item-into-at-least-500-coins"), "a bronze dagger is worth less");
  await alch("Rune dagger");
  assert.ok(done(f, "convert-an-item-into-at-least-500-coins"), `a rune dagger is not: ${inventory.getAmount(core.ItemIdentifiers.COINS)} coins`);
});

test("cast: a combat spell's cost paid is its cast (Cast Ice Burst)", (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.MAGIC, 99);
  skills.setCurrentLevel(core.Skill.MAGIC, 99);
  f.player.setSpellbook(core.MagicSpellbook.ANCIENT);
  const inventory = f.player.getInventory();
  for (const [rune, amount] of [["Death rune", 2], ["Chaos rune", 4], ["Water rune", 4]]) inventory.add(new core.Item(item(rune), amount), true);
  assert.equal(core.CombatSpells.ICE_BURST.canCast(f.player, true), true, `the real cast: ${f.messages}`);
  assert.equal(inventory.getAmount(item("Death rune")), 0, "its runes paid");
  assert.ok(done(f, "cast-ice-burst"));
});

test("steal: a theft from the stall named (Steal From a Gem Stall)", async (t) => {
  const f = pactsCharacter(t);
  core.RegionManager.loadMapFiles(1666, 3136);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.THIEVING, 99);
  skills.setCurrentLevel(core.Skill.THIEVING, 99);
  const stall = new core.GameObject(11731 /* Ardougne's gem stall, with Steal-from */, new core.Location(1668, 3136, 0), 10, 0, null);
  core.ObjectManager.register(stall, true);
  t.after(() => core.ObjectManager.deregister(stall, true));
  t.mock.method(Math, "random", () => 0);
  await send(f, { type: "object_option", id: stall.getId(), x: 1668, y: 3136, action: "Steal-from" }, 12);
  assert.ok(f.player.getInventory().getValidItems().length > 0, `the real Thieving steals: ${f.messages}`);
  assert.ok(done(f, "steal-from-a-gem-stall"));
});

/** A plant picked from a field through the real Pickable plugin (never depleting). */
async function pickPlant(t, f, objectId, option = "Pick", at = [1667, 3136]) {
  core.RegionManager.loadMapFiles(at[0], at[1]);
  const plant = new core.GameObject(objectId, new core.Location(at[0], at[1], 0), 10, 0, null);
  core.ObjectManager.register(plant, true);
  try {
    await send(f, { type: "object_option", id: objectId, x: at[0], y: at[1], action: option }, 4);
  } finally {
    core.ObjectManager.deregister(plant, true);
  }
}

test("pick: crops from a field, by the plant (Pick 6 flax; 6 wheat, 6 cabbages and 6 potatoes)", async (t) => {
  const f = pactsCharacter(t);
  t.mock.method(Math, "random", () => 0.99);
  for (let i = 0; i < 6; i++) await pickPlant(t, f, core.ObjectIdentifiers.FLAX);
  assert.equal(f.player.getInventory().getAmount(item("Flax")), 6, `the real Pickable picks: ${f.messages}`);
  assert.ok(done(f, "pick-6-flax"));
  await pickPlant(t, f, core.ObjectIdentifiers.WHEAT);
  assert.equal(f.player.getInventory().getAmount(item("Grain")), 1);
  assert.deepEqual(f.player.getAttribute("league:task-progress")["pick-6-wheat-6-cabbages-and-6-potatoes"], { Wheat: 1 }, "counted per plant: wheat's grain");
});

test("collection-log: a tier's Treasure Trails slots filled, as the real log keeps them", (t) => {
  const f = pactsCharacter(t);
  const Data = require("../plugins/achievements/collectionlog/Data.CollectionLog");
  const easy = Data.tabs().flatMap((tab) => tab.categories).find((category) => category.name === "Easy Treasure Trails");
  assert.ok(easy?.items.length >= 50, "the cache's Easy Treasure Trails category");
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: easy.items[0], silent: true });
  assert.ok(done(f, "gain-a-unique-item-from-an-easy-clue"), "the first slot");
  assert.ok(!done(f, "fill-5-easy-clue-collection-log-slots"));
  for (const itemId of easy.items.slice(1, 5)) PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId, silent: true });
  assert.ok(done(f, "fill-5-easy-clue-collection-log-slots"), "the fifth");
  assert.ok(done(f, "5-collection-log-slots"), "five of the whole log too");
  assert.ok(!done(f, "15-collection-log-slots"));
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: easy.items[0], silent: true });
  assert.ok(!done(f, "gain-10-unique-items-from-easy-clues"), "a slot already filled is no new one");
});

test("check-health: a grown crop's health checked, by its type (Check a grown fruit tree)", (t) => {
  const f = pactsCharacter(t);
  const Data = require("../plugins/skills/farming/Data.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const patch = Data.CACHE.patches.find((each) => each.type === "FRUIT_TREE");
  const state = Patches.stateFor(f.player, patch);
  Object.assign(state, { crop: "APPLE", stage: 6, status: "grown", checked: false, lives: 6, weeds: 0, nextAt: Number.MAX_SAFE_INTEGER });
  f.player.moveTo(new core.Location(patch.x, patch.y, patch.z));
  t.mock.method(core.MapObjects, "get", () => null);
  t.mock.method(core.ObjectDefinition, "forPlayer", () => ({ getInteractions: () => ["Check-health"] }));
  PM.emitObjectInteraction({ player: f.player, object: { getId: () => patch.id, getLocation: () => new core.Location(patch.x, patch.y, patch.z), getDefinition: () => core.ObjectDefinition.forId(patch.id), getType: () => 10, getFace: () => 0, getPrivateArea: () => null }, objectId: patch.id, clickType: 1,
    location: { x: patch.x, y: patch.y, z: patch.z }, sourceLocation: { x: patch.x, y: patch.y, z: patch.z }, handled: false });
  assert.ok(f.messages.some((text) => /perfect health/.test(text)) || state.checked, `the real Farming checks it: ${f.messages}`);
  assert.ok(done(f, "check-a-grown-fruit-tree"));
});

test("equip-all: a set worn at once, a slot taking either (Equip a Full Bronze Set, with the plateskirt)", async (t) => {
  const f = pactsCharacter(t);
  for (const name of ["Bronze platebody", "Bronze full helm", "Bronze plateskirt"]) {
    f.player.getInventory().add(new core.Item(item(name)), true);
  }
  for (const name of ["Bronze platebody", "Bronze full helm"]) await inventoryOption(f, name, "Wear", 2, 2);
  assert.ok(!done(f, "equip-a-full-bronze-set"), "not yet the legs");
  await inventoryOption(f, "Bronze plateskirt", "Wear", 2, 2);
  assert.equal(f.player.getEquipment().getItems().filter((each) => each && each.getId() >= 0).length, 3, `the real Equipment wears them: ${f.messages}`);
  assert.ok(done(f, "equip-a-full-bronze-set"));
});

test("pact equipment groups: a godsword, a zenyte piece, or one moon armour piece", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.DEFENCE, core.Skill.STRENGTH, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.HITPOINTS]) {
    skills.setMaxLevel(skill, 99);
    skills.setCurrentLevel(skill, 99);
  }
  const wear = async (name) => {
    f.player.getInventory().add(new core.Item(item(name)), true);
    await inventoryOption(f, name, "Wear", 2, 2);
  };
  await wear("Armadyl godsword");
  assert.ok(done(f, "equip-a-godsword"), f.messages.join(" "));
  await wear("Blood Moon helm");
  assert.ok(done(f, "equip-any-piece-of-armour-from-the-moons-of-peril"));
  await wear("Amulet of torture");
  assert.ok(done(f, "equip-some-zenyte-jewelry"));
});

test("a page's listed gear, a team cape in the Wilderness, and 75 prayer at an altar", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.DEFENCE, core.Skill.STRENGTH, core.Skill.RANGED, core.Skill.MAGIC, core.Skill.PRAYER, core.Skill.AGILITY, core.Skill.HITPOINTS]) {
    skills.setMaxLevel(skill, 99);
    skills.setCurrentLevel(skill, 99);
  }
  const wear = async (name) => {
    f.player.getInventory().add(new core.Item(item(name)), true);
    await inventoryOption(f, name, "Wear", 2, 2);
  };
  await wear("Mithril scimitar");
  assert.ok(done(f, "equip-a-mithril-weapon"), f.messages.join(" | "));
  await wear("Staff of air");
  assert.ok(done(f, "equip-an-elemental-staff"), f.messages.join(" | "));
  await wear("Damaged book");
  assert.ok(done(f, "equip-a-damaged-god-book"), f.messages.join(" | "));
  await wear("Beekeeper's hat");
  assert.ok(done(f, "equip-a-piece-of-beekeeper-s-outfit"), f.messages.join(" | "));
  await wear("Crystal helm");
  assert.ok(done(f, "equip-any-piece-of-crystal-armour"), f.messages.join(" | "));

  skills.setCurrentLevel(core.Skill.PRAYER, 90);
  const altarId = core.ObjectIdentifiers.ALTAR;
  const definition = core.ObjectDefinition.forId(altarId);
  const pray = () => {
    const interactions = definition.getInteractions();
    PM.emitObjectInteraction({
      player: f.player,
      object: { getId: () => altarId, getLocation: () => new core.Location(3200, 3200, 0) },
      definition,
      objectId: altarId,
      clickType: interactions.findIndex((action) => action === "Pray-at" || action === "Pray") + 1,
      location: { x: 3200, y: 3200, z: 0 },
      handled: false,
    });
  };
  pray();
  assert.equal(done(f, "restore-75-prayer-points-at-an-altar"), false, "nine points restored is short of 75");
  skills.setCurrentLevel(core.Skill.PRAYER, 10);
  pray();
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 99, f.messages.join(" | "));
  assert.ok(done(f, "restore-75-prayer-points-at-an-altar"), f.messages.join(" | "));

  const areas = f.player.getAttribute("league:areas") ?? [];
  f.player.setAttribute("league:areas", [...new Set([...areas, 11])]);
  f.player.moveTo(new core.Location(3200, 3680, 0));
  await wear("Team-1 cape");
  assert.ok(done(f, "equip-any-team-cape"), f.messages.join(" | "));
});

test("assembling a Slayer helm awards the task", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.CRAFTING, 55);
  skills.setCurrentLevel(core.Skill.CRAFTING, 55);
  const unlock = core.CacheDefinitions.getVarbitId("slayer_helm_unlocked");
  assert.equal(Number.isInteger(unlock), true);
  f.player.getPacketSender().sendVarbit(unlock, 1);
  for (const name of ["Black mask", "Earmuffs", "Facemask", "Nose peg", "Spiny helmet", "Enchanted gem"]) {
    f.player.getInventory().add(new core.Item(item(name)), true);
  }
  const { UseItemPacketListener } = require("../dist/net/packet/impl/UseItemPacketListener");
  const inventory = f.player.getInventory();
  UseItemPacketListener.itemOnItem(f.player, inventory.getSlotForItemId(item("Earmuffs")), inventory.getSlotForItemId(item("Black mask")));
  assert.equal(inventory.getAmount(item("Slayer helmet")), 1, f.messages.join(" | "));
  assert.ok(done(f, "assemble-a-slayer-helm"), f.messages.join(" | "));
});

test("item sets from the cache: a piece, the whole set, one whole Barrows set (Verac's, worn for real)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.DEFENCE]) {
    skills.setMaxLevel(skill, 99);
    skills.setCurrentLevel(skill, 99);
  }
  const pieces = ["Verac's helm", "Verac's brassard", "Verac's plateskirt", "Verac's flail"];
  for (const name of pieces) f.player.getInventory().add(new core.Item(item(name)), true);
  await inventoryOption(f, "Verac's flail", "Wield", 2, 2);
  assert.ok(!done(f, "equip-a-piece-of-any-barrows-armour-set"), "the flail is no armour");
  await inventoryOption(f, "Verac's helm", "Wear", 2, 2);
  assert.ok(done(f, "equip-a-piece-of-any-barrows-armour-set"), `the helm is: ${f.messages}`);
  for (const name of pieces.slice(1, 3)) await inventoryOption(f, name, "Wear", 2, 2);
  assert.ok(done(f, "equip-full-veracs-armour-set"));
  assert.ok(done(f, "equip-any-full-barrows-armour-set"));
});

test("a minigame completed as its plugin credits it: the Fight Cave won, not a Jad dying elsewhere", (t) => {
  const f = pactsCharacter(t);
  kill(f, "TzTok-Jad");
  assert.equal((f.player.getAttribute("league:task-kills") ?? {})["complete-the-fight-caves-5-times"], undefined, "a TzTok-Jad death alone (TzHaar-Ket-Rak's Challenges) is no completion");
  const FightCaves = require("../plugins/minigames/tzhaar/CombatAchievements.TzhaarFightCaves");
  FightCaves.finish(f.player, true);
  assert.equal(f.player.getAttribute("league:task-kills")["complete-the-fight-caves-5-times"], 1, "the cave won");
});

test("slayer: a task completed by the real Slayer plugin; a superior killed (on task or off)", (t) => {
  const f = pactsCharacter(t);
  const Tasks = require("../plugins/skills/slayer/Tasks.Slayer");
  const Data = require("../plugins/skills/slayer/Data.Slayer");
  const master = [...Data.get().masters.values()].find((each) => each.names.includes("Turael"));
  const assigned = Tasks.assign(f.player, master, () => 0);
  assert.ok(!assigned?.refused && Tasks.current(f.player), `the real Slayer assigns one: ${assigned?.refused}`);
  Tasks.complete(f.player, Tasks.current(f.player));
  assert.ok(done(f, "complete-1-slayer-task"));
  assert.equal(f.player.getAttribute("league:task-progress")["complete-200-slayer-tasks"], 1);
  kill(f, "Crushing hand");
  assert.ok(done(f, "defeat-a-superior-slayer-creature"), "the real Superiors' death handler");
});

test("pest-control: a real match won on the novice boat (Novice or higher, not Intermediate)", (t) => {
  const f = pactsCharacter(t);
  const plugin = require("../plugins/minigames/PestControl.plugin");
  const boat = plugin._test.BOATS.find((each) => each.key === "novice");
  const match = new plugin._test.PestControlMatch(boat, [f.player], () => {});
  match.players.get(f.player).activity = 100;
  match.finish(true, "won");
  assert.match(
    String(f.player.getDialogueManager().getCurrent()?.getText() ?? ""),
    /Void Knight Commendation points/,
    "rewarded Squire dialogue"
  );
  assert.ok(done(f, "complete-a-game-of-novice-pest-control"));
  assert.ok(!done(f, "complete-a-game-of-intermediate-pest-control"));
});

test("temple-trek: a real trek rewarded, by its companion's difficulty (Complete a Hard Temple Trek)", (t) => {
  const f = pactsCharacter(t);
  const Common = require("../plugins/minigames/templetrekking/Common.TempleTrekking");
  const Trek = require("../plugins/minigames/templetrekking/Trek.TempleTrekking");
  const follower = Common.data.followers.find((entry) => entry.difficulty === "hard");
  const trek = new Trek.Trek(f.player, follower);
  trek.route = 0;
  t.mock.method(Common, "itemStatement", () => {});
  t.mock.method(trek, "finish", () => {});
  trek.reward();
  assert.ok(done(f, "complete-a-hard-temple-trek"));
  assert.ok(!done(f, "complete-an-easy-temple-trek"), "a trek of its own difficulty only");
});

test("a group encounter as its plugin credits it: a Wintertodt round subdued", (t) => {
  const f = pactsCharacter(t);
  require("../plugins/minigames/wintertodt/CombatAchievements.Wintertodt").subdued(f.player, 500, 1);
  assert.ok(done(f, "defeat-the-wintertodt-1-time"));
  assert.equal(f.player.getAttribute("league:task-kills")["defeat-the-wintertodt-10-times"], 1);
});

test("prayer: a prayer switched on by the real PrayerHandler (Use the Protect from Melee prayer)", (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.PRAYER, 99);
  skills.setCurrentLevel(core.Skill.PRAYER, 99);
  core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.PROTECT_FROM_MELEE);
  assert.ok(core.PrayerHandler.isActivated(f.player, core.PrayerHandler.PROTECT_FROM_MELEE), `on: ${f.messages}`);
  assert.ok(done(f, "use-the-protect-from-melee-prayer"));
  assert.ok(!done(f, "use-the-piety-prayer"));
});

test("prayer { all }: both prayers on at once, in either order (Superhuman Strength and Improved Reflexes; rsprox 73 tick 780)", (t) => {
  const Actions = require("../plugins/modes/leaguetasks/Actions.LeagueTasks");
  const task = core.PrayerHandler && require("../plugins/modes/leaguetasks/Common.LeagueTasks").catalog(6).tasks.find((each) => each.id === "use-the-piety-prayer");
  const was = task.trigger;
  task.trigger = { kind: "prayer", all: ["Protect from Melee", "Thick Skin"] };
  Actions.reindex();
  t.after(() => { task.trigger = was; Actions.reindex(); });
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.PRAYER, 99);
  skills.setCurrentLevel(core.Skill.PRAYER, 99);
  core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.PROTECT_FROM_MELEE);
  assert.ok(!done(f, task.id), "one of the two is not enough");
  core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.THICK_SKIN);
  assert.ok(done(f, task.id), `both: ${f.messages}`);
});

test("pet: a skilling pet awarded by the real Woodcutting (Obtain any Skilling Pet)", async (t) => {
  const f = pactsCharacter(t);
  assert.ok(await chop(t, f, 1666, 3136) > 0);
  assert.ok((f.player.getAttribute("pets.owned") ?? []).length > 0, "a roll of 0 also awards the Beaver");
  assert.ok(done(f, "obtain-a-skilling-pet"));
});

test("equip in an area: worn there, also as the player walks in wearing it (Equip a dark bow in Tirannwn)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.RANGED, 99);
  skills.setCurrentLevel(core.Skill.RANGED, 99);
  f.player.setAttribute("league:areas", [21, 7]); // Varlamore and Tirannwn unlocked
  f.player.getInventory().add(new core.Item(item("Dark bow")), true);
  await inventoryOption(f, "Dark bow", "Wield", 2, 2);
  assert.ok(f.player.getEquipment().getItems().some((each) => each?.getId() === item("Dark bow")), `the real Equipment wields it: ${f.messages}`);
  assert.ok(!done(f, "equip-a-dark-bow-in-tirannwn"), "not in Tirannwn yet");
  f.player.moveTo(new core.Location(2341, 3171, 0)); // Lletya
  assert.ok(done(f, "equip-a-dark-bow-in-tirannwn"), "crossing into Tirannwn wearing it");
});

test("tempoross: subdued, as the real fight rewards it (no NPC dies)", (t) => {
  const f = pactsCharacter(t);
  const { Fight } = require("../plugins/minigames/tempoross/Fight.Tempoross");
  const { VARBIT } = require("../plugins/minigames/tempoross/Shared.Tempoross");
  f.player.getPacketSender().sendVarbit(VARBIT.POINTS, 1999);
  Fight.prototype.reward.call({}, f.player, 300);
  assert.ok(!done(f, "defeat-tempoross-1-time"), "a win without a permit is no kill");
  f.player.getPacketSender().sendVarbit(VARBIT.POINTS, 2000);
  Fight.prototype.reward.call({}, f.player, 300);
  assert.ok(f.messages.some((text) => /Tempoross kill count/.test(text)), `the real reward: ${f.messages}`);
  assert.ok(done(f, "defeat-tempoross-1-time"));
});

test("open-chest: a key chest opened by the real KeyChests (Open the Crystal Chest)", async (t) => {
  const f = pactsCharacter(t);
  core.RegionManager.loadMapFiles(1666, 3136);
  const Data = require("../plugins/objects/keychests/Data.KeyChests");
  const chest = Data.get().chests.find((each) => each.name === "Crystal chest");
  const loc = new core.GameObject(chest.locId, new core.Location(1667, 3136, 0), 10, 0, null);
  core.ObjectManager.register(loc, true);
  t.after(() => core.ObjectManager.deregister(loc, true));
  f.player.getInventory().add(new core.Item(chest.keyId), true);
  const option = core.ObjectDefinition.forId(chest.locId).getInteractions().find(Boolean);
  await send(f, { type: "object_option", id: chest.locId, x: 1667, y: 3136, action: option }, 8);
  assert.equal(f.player.getInventory().getAmount(chest.keyId), 0, `the key used: ${f.messages}`);
  assert.ok(done(f, "open-the-crystal-chest"));
});

test("open-chest: the Zombie Pirate's Locker opened by the real KeyChests (Open 1 Zombie Pirate Locker)", async (t) => {
  const f = pactsCharacter(t);
  core.RegionManager.loadMapFiles(1666, 3136);
  const Data = require("../plugins/objects/keychests/Data.KeyChests");
  const chest = Data.get().chests.find((each) => each.name === "Zombie Pirate's Locker");
  const loc = new core.GameObject(chest.locId, new core.Location(1667, 3136, 0), 10, 0, null);
  core.ObjectManager.register(loc, true);
  t.after(() => core.ObjectManager.deregister(loc, true));
  f.player.getInventory().add(new core.Item(chest.keyId), true);
  await send(f, { type: "object_option", id: chest.locId, x: 1667, y: 3136, action: "Open" }, 8);
  assert.equal(f.player.getInventory().getAmount(chest.keyId), 0, `the key used: ${f.messages}`);
  assert.ok(done(f, "open-1-zombie-pirate-locker"));
  assert.ok(!done(f, "open-15-zombie-pirate-lockers"));
});

test("plant: seeds dibbed in an allotment through the real Farming (Plant some seeds in an allotment patch)", (t) => {
  const f = pactsCharacter(t);
  const Data = require("../plugins/skills/farming/Data.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const patch = Data.CACHE.patches.find((each) => each.type === "ALLOTMENT");
  Object.assign(Patches.stateFor(f.player, patch), { weeds: 0 });
  f.player.moveTo(new core.Location(patch.x, patch.y, patch.z));
  t.mock.method(core.MapObjects, "get", () => null);
  for (const name of ["Seed dibber", "Potato seed"]) f.player.getInventory().add(new core.Item(Data.itemId(name), name === "Potato seed" ? 3 : 1), true);
  const seed = Data.itemId("Potato seed");
  PM.emitItemOnObject({ player: f.player, object: { getId: () => patch.id, getLocation: () => new core.Location(patch.x, patch.y, patch.z), getDefinition: () => core.ObjectDefinition.forId(patch.id) },
    objectId: patch.id, item: f.player.getInventory().get(f.player.getInventory().getSlotForItemId(seed)), itemId: seed, itemSlot: f.player.getInventory().getSlotForItemId(seed),
    interfaceType: 0, location: { x: patch.x, y: patch.y, z: patch.z }, handled: false });
  for (let i = 0; i < 4; i++) { core.TaskManager.process(); Patches.tick(); }
  assert.ok(f.player.getInventory().getAmount(seed) < 3, `the real Farming plants them: ${f.messages}`);
  assert.ok(done(f, "plant-seeds-in-an-allotment-patch"));
});

test("plunder-chest: a room's Grand Gold Chest searched in a real Pyramid Plunder run", (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.THIEVING, 99);
  skills.setCurrentLevel(core.Skill.THIEVING, 99);
  const C = require("../plugins/minigames/pyramidplunder/Common.PyramidPlunder");
  const Entrance = require("../plugins/minigames/pyramidplunder/Entrance.PyramidPlunder");
  const Containers = require("../plugins/minigames/pyramidplunder/Containers.PyramidPlunder");
  require("../plugins/quests/QuestRuntime").questNamed("Icthlarin's Little Helper").setStage(f.player, 1);
  Entrance._test.tryStart(f.player, () => 0);
  t.after(() => C.endRun(f.player));
  const b = C.roomData(1).bounds;
  Containers._test.searchChest({ player: f.player, objectId: C.ids().chest, location: { x: b.minX + 2, y: b.minY + 2, z: 0 } }, () => 0.5);
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  assert.ok(done(f, "room-1-of-pyramid-plunder"), `the room 1 chest: ${f.messages}`);
  assert.ok(!done(f, "room-2-of-pyramid-plunder"));
});

test("sepulchre-floor: a floor credited by the real Hallowed Sepulchre run (Complete floor 3)", (t) => {
  const f = pactsCharacter(t);
  const { Run } = require("../plugins/minigames/hallowedsepulchre/Run.HallowedSepulchre");
  Run.prototype.credit.call({ player: f.player, floorNumber: 3, floorSpent: 100, floor: { xp: 1 } }, false);
  assert.ok(f.messages.some((text) => /3/.test(text)), `credited: ${f.messages}`);
  assert.ok(done(f, "floor-3-of-the-hallowed-sepulchre"));
  assert.ok(!done(f, "floor-4-of-the-hallowed-sepulchre"));
});

test("rumours: a Hunter rumour handed in to the real guild hunter (Complete a Hunter Rumour)", (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.HUNTER, 99);
  skills.setCurrentLevel(core.Skill.HUNTER, 99);
  const Rumours = require("../plugins/skills/hunter/Rumours.Hunter");
  const [taskKey, task] = Object.entries(Rumours.tasks).find(([, each]) => each.part && core.ItemIdentifiers[each.part]);
  const s = Rumours.state(f.player);
  s.unlocked = true;
  s.assignments[0] = { task: taskKey, found: true };
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers[task.part]), true);
  Rumours.assign(f.player, 0);
  assert.ok(f.messages.some((text) => text === "You have completed <col=ff3045>1</col> rumours for the Hunter Guild."), `the real rumour: ${f.messages}`);
  assert.ok(done(f, "complete-a-hunter-rumour"));
  assert.equal(f.player.getAttribute("league:task-progress")["complete-10-hunter-rumours"], 1);
});

test("random-event: an event ended with its reward by the real random events plugin (the Maze)", (t) => {
  const f = pactsCharacter(t);
  const Teleports = require("../plugins/npcs/random-events/Teleports.RandomEvents");
  const session = { player: f.player, kind: "maze", data: {}, cleanup: [], finishing: false, returnLocation: f.player.getLocation().clone() };
  Teleports.finish(session, { reward: [{ id: item("Coins"), amount: 10 }], back: false });
  assert.ok(done(f, "complete-the-maze-random-event"));
  const pillory = { player: f.player, kind: "pillory", data: {}, cleanup: [], finishing: false, returnLocation: f.player.getLocation().clone() };
  Teleports.finish(pillory, { message: "You leave.", back: false });
  assert.ok(!done(f, "complete-the-pillory-random-event"), "left without its reward");
});

test("dummy: a dummy hit through the real attack dummies plugin (Attack a dummy)", async (t) => {
  const f = pactsCharacter(t);
  core.RegionManager.loadMapFiles(1666, 3136);
  const dummy = new core.GameObject(52645, new core.Location(1667, 3136, 0), 10, 0, null);
  core.ObjectManager.register(dummy, true);
  t.after(() => core.ObjectManager.deregister(dummy, true));
  await send(f, { type: "object_option", id: 52645, x: 1667, y: 3136, action: "Attack" }, 4);
  assert.ok(f.messages.includes("You hit the dummy."), `hit: ${f.messages}`);
  assert.ok(done(f, "attack-a-dummy"));
});

test("gather-with: logs chopped with the axe named (Chop Some Logs With a Rune Axe), not another", async (t) => {
  const f = pactsCharacter(t);
  assert.ok(await chop(t, f, 1666, 3136) > 0, "the real Woodcutting with a rune axe");
  assert.ok(done(f, "chop-some-logs-with-a-rune-axe"));
  assert.ok(!done(f, "chop-some-logs-with-a-steel-axe"));
});

// A variable-yield cut (the infected roots: tear, log, both, or nothing) credits "chop logs
// with a rune axe" only when this cut actually produced logs, through the registered consumer.
for (const row of [
  { name: "nothing", rolls: [0.999, 0.999], credited: false },
  { name: "a tear only", rolls: [0, 0.999], credited: false },
  { name: "a log", rolls: [0.999, 0], credited: true },
]) {
  test("gather-with roots credit: " + row.name, async (t) => {
    const f = pactsCharacter(t, [1292, 9515, 1], EVERY_AREA);
    const quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "the_final_dawn");
    quest.setStage(f.player, quest.completionValue);
    const skills = f.player.getSkillManager();
    skills.setMaxLevel(core.Skill.WOODCUTTING, 80);
    skills.setCurrentLevel(core.Skill.WOODCUTTING, 80);
    f.player.getInventory().add(new core.Item(item("Rune axe")), true);
    core.RegionManager.loadMapFiles(1289, 9515);
    const queue = [...row.rolls];
    t.mock.method(Math, "random", () => {
      const stack = new Error().stack;
      if (/rollYield/.test(stack)) return queue.length ? queue.shift() : 0.999;
      if (/rollLog/.test(stack)) return 0;
      return 0.999;
    });
    for (let i = 0; i < 10 && f.player.busy(); i++) await ticks(f, 1);
    await send(f, { type: "object_option", id: 56780, x: 1289, y: 9515, clickType: 1 }, 20);
    const I = core.ItemIdentifiers;
    for (let i = 0; i < 40 && f.player.getInventory().getAmount(I.LOGS) + f.player.getInventory().getAmount(I.DEMON_TEAR) === 0; i++) await ticks(f, 1);
    await ticks(f, 6);
    if (row.credited) assert.ok(f.player.getInventory().getAmount(I.LOGS) >= 1, "the roots gave a log: " + JSON.stringify(f.messages));
    else assert.equal(f.player.getInventory().getAmount(I.LOGS), 0, "the roots gave no log");
    assert.equal(done(f, "chop-some-logs-with-a-rune-axe"), row.credited, row.name + " credits the rune-axe logs task only when logs were made");
  });
}

// A successful felling action without its resource must not increment log-production tasks.
// These are real native Yew chops through the existing league character fixture, not
// hand-emitted woodcutting events or calls to the league consumer helper.
for (const row of [
  {name:"kept log",draw:0.2,logs:1,progress:1},
  {name:"omitted log",draw:0.199999,logs:0,progress:0},
]) {
  test("native felling yield and league production: "+row.name, async t => {
    // Demonic Pacts starts in Varlamore; Lumbridge is locked Misthalin in this league.
    const at=[1666,3136,0],f=pactsCharacter(t,at),ids=core.ItemIdentifiers,skill=core.Skill.WOODCUTTING;
    const position=()=>[f.player.getLocation().getX(),f.player.getLocation().getY(),f.player.getLocation().getZ()];
    assert.deepEqual(position(),at,"the native fixture must actually remain in its permitted area: "+JSON.stringify(f.messages));
    const skills=f.player.getSkillManager();
    skills.setMaxLevel(skill,99);
    skills.setCurrentLevel(skill,99);
    f.player.getInventory().add(new core.Item(ids.RUNE_FELLING_AXE),true);
    f.player.getInventory().add(new core.Item(ids.FORESTERS_RATION,2),true);
    core.RegionManager.loadMapFiles(at[0],at[1]);
    // The first display-name YEW_TREE is a POH decoration; use the wild tree's cache name.
    const yew=core.CacheDefinitions.getLocId("yewtree");
    assert.ok(Number.isInteger(yew),"the active cache must contain the named wild Yew tree");
    const tree=new core.GameObject(yew,new core.Location(at[0]+1,at[1],at[2]),10,0,null);
    core.ObjectManager.register(tree,true);
    t.after(()=>core.ObjectManager.deregister(tree,true));
    let observing=true,petRolls=0;
    const actions=[],xp=[],add=skills.addExperiences.bind(skills);
    t.mock.method(skills,"addExperiences",(which,amount)=>{
      if(which===skill) xp.push(amount);
      return add(which,amount);
    });
    const observer=PM.createApi("FellingLeagueObserve"+f.player.getIndex());
    observer.onCustomEvent("woodcutting:success",e=>{if(observing&&e.player===f.player)actions.push({logId:e.logId,logAmount:e.logAmount});});
    observer.onCustomEvent("pets:skilling-roll",e=>{if(observing&&e.player===f.player)petRolls++;});
    t.after(()=>{observing=false;});
    t.mock.method(Math,"random",()=>{
      const stack=new Error().stack;
      if(stack.includes("maybeDropBirdNest")||stack.includes("maybeGiveEntSeed")) return 0.99;
      if(stack.includes("fellingChop")) return row.draw;
      return 0;
    });
    const definition=core.ObjectDefinition.forPlayer(tree.getId(),f.player);
    assert.ok(definition,"the actual per-player Yew definition must be present");
    assert.equal(definition.getName(),"Yew tree");
    assert.ok(definition.getActions()?.includes("Chop down"),"the actual Yew definition must expose the native action");
    assert.deepEqual(position(),at,"the actor must still be adjacent before native dispatch");
    await f.connection.dispatch([{type:"object_option",id:tree.getId(),x:at[0]+1,y:at[1],action:"Chop down"}]);
    f.connection.processTurnPackets();
    // Stop observation at the first actual successful action; no synthetic stop/success hook.
    for(let i=0;i<32&&actions.length===0;i++) await ticks(f,1);
    assert.equal(actions.length,1,"one actual Yew chop must complete before yield assertions: "+JSON.stringify({position:position(),messages:f.messages,xp,actions}));

    const floor=core.World.getItems().filter(g=>g.getItem().getId()===ids.YEW_LOGS&&g.getOwner()===f.player.getUsername());
    t.after(()=>{for(const g of floor)core.ItemOnGroundManager.deregister(g);});
    assert.equal(f.player.getInventory().getAmount(ids.YEW_LOGS)+floor.reduce((n,g)=>n+g.getItem().getAmount(),0),row.logs);
    const progress=f.player.getAttribute("league:task-progress")??{};
    assert.equal(progress["chop-100-yew-logs"]??0,row.progress,"the actual produce-count task only advances for its log");
    assert.deepEqual(xp,[192.5],"literal 175 x1.1 Yew XP before normal server/league scaling");
    assert.equal(petRolls,1,"both kept and omitted logs retain the genuine pet opportunity");
    assert.equal(f.player.getInventory().getAmount(ids.FORESTERS_RATION),1,"one completed chop spends one ration");
    assert.deepEqual(actions,[{logId:ids.YEW_LOGS,logAmount:row.logs}],"one real chop reports its actual felling yield");
  });
}

// The equip kinds that gather over time (`equip-each`, `equip-count`) and the ID- and stack-based
// `equip` forms the generator derives (docs/leagues.md, Tasks).
async function wearAll(f, names, option = "Wear") {
  for (const name of names) {
    f.player.getInventory().add(new core.Item(item(name)), true);
    await inventoryOption(f, name, option, 2, 2);
  }
}

test("equip-each: the godswords gathered one at a time (Equip Every Godsword)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.ATTACK, 99);
  skills.setCurrentLevel(core.Skill.ATTACK, 99);
  const swords = ["Armadyl godsword", "Bandos godsword", "Saradomin godsword", "Zamorak godsword"];
  for (let i = 0; i < swords.length; i++) {
    await wearAll(f, [swords[i]], "Wield");
    assert.ok(!done(f, "equip-every-godsword"), `not yet the fifth: ${i + 1} worn`);
  }
  const stored = f.player.getAttribute("league:task-worn")["equip-every-godsword"];
  assert.equal(Object.keys(stored).length, 4, "each share the weapon slot, so they are collected");
  await wearAll(f, ["Ancient godsword"], "Wield");
  assert.ok(done(f, "equip-every-godsword"), f.messages.join(" | "));
  assert.equal(f.player.getAttribute("league:task-worn")["equip-every-godsword"], undefined, "kept nothing once done");
});

test("equip-each survives a logout and reload (Equip Every Completed God Book)", async (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const books = ["Holy book", "Unholy book", "Book of Balance", "Book of War", "Book of Law"];
  const first = pactsCharacter(t);
  await wearAll(first, books.slice(0, 3), "Wield");
  assert.ok(!done(first, "equip-every-completed-god-book"));
  assert.equal(Object.keys(first.player.getAttribute("league:task-worn")["equip-every-completed-god-book"]).length, 3);
  const saved = PlayerSave.fromPlayer(first.player);
  const reloaded = pactsCharacter(t);
  saved.applyToPlayer(reloaded.player);
  PM.emitCustomEvent("league:login", { player: reloaded.player, league: 6 });
  assert.equal(Object.keys(reloaded.player.getAttribute("league:task-worn")["equip-every-completed-god-book"] ?? {}).length, 3, "the three worn survive the save");
  await wearAll(reloaded, ["Book of Darkness"], "Wield");
  assert.ok(!done(reloaded, "equip-every-completed-god-book"), "four of six is not all");
  await wearAll(reloaded, ["Book of War", "Book of Law"], "Wield");
  assert.ok(done(reloaded, "equip-every-completed-god-book"), reloaded.messages.join(" | "));
});

test("equip-each with any: the Avernic treads alone (Equip all of the Cerberus Boots)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.DEFENCE, core.Skill.STRENGTH, core.Skill.RANGED, core.Skill.MAGIC]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  await wearAll(f, ["Avernic treads (max)"]);
  assert.ok(done(f, "equip-all-of-the-cerberus-boots"), f.messages.join(" | "));
});

test("equip-each over time: the Zenyte pieces, the amulet and necklace sharing a slot (Equip All Zenyte Jewelry)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  await wearAll(f, ["Amulet of torture", "Necklace of anguish", "Tormented bracelet"]);
  assert.ok(!done(f, "equip-all-zenyte-jewelry"), "not yet the ring, and the amulet and necklace trade places");
  await wearAll(f, ["Ring of suffering"]);
  assert.ok(done(f, "equip-all-zenyte-jewelry"), f.messages.join(" | "));
});

test("equip-count: distinct echo items, the same one twice is no new one (Equip 2 unique Echo Items)", async (t) => {
  const { EquipPacketListener } = require("../dist/net/packet/impl/EquipPacketListener");
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  await wearAll(f, ["Infernal tecpatl"], "Wield");
  assert.ok(done(f, "equip-one-unique-echo-item"), f.messages.join(" | "));
  assert.ok(!done(f, "equip-2-unique-echo-items"), "one is not two");
  assert.equal(EquipPacketListener.unequip(f.player, core.Equipment.WEAPON_SLOT), true);
  await wearAll(f, ["Infernal tecpatl"], "Wield");
  assert.ok(!done(f, "equip-2-unique-echo-items"), "the same tecpatl worn twice is still one unique item");
  await wearAll(f, ["V's helm"]);
  assert.ok(done(f, "equip-2-unique-echo-items"), f.messages.join(" | "));
  assert.ok(!done(f, "equip-3-unique-echo-items"));
});

test("equip-count: items merely named Echo are not Demonic Pacts echo items (Echo boots, the Raging Echoes tools)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.DEFENCE]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  await wearAll(f, ["Echo boots"]);
  await wearAll(f, ["Echo axe"], "Wield");
  assert.equal(done(f, "equip-one-unique-echo-item"), false, "Echo boots are the Colosseum's and the Echo axe a Raging Echoes relic tool");
  const tasks = require("../plugins/modes/data/league-tasks.json").leagues[6].tasks.filter((task) => /^Equip .* unique Echo Items?$/i.test(task.name));
  assert.equal(tasks.length, 4);
  const uniques = ["Infernal tecpatl", "Fang of the hound", "Shadowflame quadrant", "Devil's element", "Nature's recurve", "V's helm", "King's barrage", "Lithic sceptre", "Drygore blowpipe", "Crystal blessing"];
  for (const task of tasks) assert.deepEqual([...task.trigger.items].sort(), [...uniques].sort(), task.name);
});

test("equip-each/count: progress is kept by item, and an older save's index keys move to their items or, for the changed echo lists, are dropped", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.DEFENCE]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  // An older save: indexes into the lists. Echo index 3 was Echo boots in the old 23-entry list (Devil's element's place now);
  // the godswords' list is unchanged, so indexes 0-3 are still the Armadyl, Bandos, Saradomin and Zamorak godswords.
  f.player.setAttribute("league:task-worn", {
    "equip-2-unique-echo-items": { 3: 1 },
    "equip-every-godsword": { 0: 1, 1: 1, 2: 1, 3: 1 },
  });
  await wearAll(f, ["Infernal tecpatl"], "Wield");
  assert.ok(done(f, "equip-one-unique-echo-item"), f.messages.join(" | "));
  assert.equal(done(f, "equip-2-unique-echo-items"), false, "the old Echo boots index is not a second echo item");
  assert.deepEqual(Object.keys(f.player.getAttribute("league:task-worn")["equip-2-unique-echo-items"]), ["infernal tecpatl"], "kept by item name");
  const swords = f.player.getAttribute("league:task-worn")["equip-every-godsword"];
  assert.equal(Object.keys(swords).length, 4, "the four godswords moved to their keys");
  assert.ok(Object.keys(swords).every((stored) => !/^\d+$/.test(stored)), Object.keys(swords).join(", "));
  await wearAll(f, ["Ancient godsword"], "Wield");
  assert.ok(done(f, "equip-every-godsword"), f.messages.join(" | "));
});

test("Raging Echoes unique-equipment tasks use its own catalog and real equip packets", async t => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.RANGED, core.Skill.MAGIC]) {
    f.player.getSkillManager().setMaxLevel(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99);
  }
  await wearAll(f, ["Echo axe"], "Wield");
  assert.equal(done(f, "equip-one-unique-echo-item"), false, "the Echo axe is not one of Raging Echoes' echo items");
  await wearAll(f, ["Amulet of the monarchs"]);
  assert.ok(done(f, "equip-one-unique-echo-item"), f.messages.join(" | "));
  await wearAll(f, ["Amulet of the monarchs"]);
  assert.equal(done(f, "equip-two-unique-echo-items"), false, "repeating one item is still one");
  await wearAll(f, ["Emperor ring"]);
  assert.ok(done(f, "equip-two-unique-echo-items"), f.messages.join(" | "));
  await wearAll(f, ["Gloves of the damned"]);
  assert.ok(done(f, "equip-three-unique-echo-items"), f.messages.join(" | "));
});

test("equip with a count: a stack of Black Chinchompas (Equip 100 Black Chinchompas)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.RANGED, 99);
  skills.setCurrentLevel(core.Skill.RANGED, 99);
  f.player.getInventory().add(new core.Item(item("Black chinchompa"), 100), true);
  await inventoryOption(f, "Black chinchompa", "Wield", 2, 2);
  const worn = f.player.getEquipment().getItems().find((each) => each?.getId() === item("Black chinchompa"));
  assert.equal(worn?.getAmount(), 100, `the whole stack is worn: ${f.messages}`);
  assert.ok(done(f, "equip-100-black-chinchompas"));
  assert.ok(!done(f, "equip-250-black-chinchompas"), "one hundred is short of two hundred and fifty");
});

test("equip by cache id: a Chompy bird hat of one rank (Equip a Marksman Chompy Hat)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.RANGED, core.Skill.FLETCHING]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  // Every rank shares the name \"Chompy bird hat\", so the trigger is the id whose examine names the rank
  // (item(\"Chompy bird hat\") is the first such id, 2978, not this rank's).
  f.player.getInventory().add(new core.Item(2983), true);
  await send(f, { type: "inventory_action", slot: f.player.getInventory().getSlotForItemId(2983), itemId: 2983, widgetId: 149 << 16, option: "Wear", optionIndex: 2 }, 2);
  assert.ok(f.player.getEquipment().getItems().some((each) => each?.getId() === 2983), f.messages.join(" | "));
  assert.ok(done(f, "equip-a-marksman-chompy-hat"));
  assert.ok(!done(f, "equip-an-ogre-forester-chompy-hat"), "a different rank is a different hat");
});

test("equip-any-set: one god's whole dragonhide set, not a mixed one (Equip a Full God Dragonhide Set)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.DEFENCE, core.Skill.RANGED]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  await wearAll(f, ["Saradomin d\'hide body", "Zamorak chaps"]);
  assert.ok(!done(f, "equip-a-full-god-dragonhide-set"), "two gods is no one set");
  await wearAll(f, ["Saradomin coif", "Saradomin chaps"]);
  assert.ok(!done(f, "equip-a-full-god-dragonhide-set"), "the bracers are still missing");
  await wearAll(f, ["Saradomin bracers"]);
  assert.ok(done(f, "equip-a-full-god-dragonhide-set"), f.messages.join(" | "));
});


/** A loc of a name beside the player, its option's click as a real object_option packet. */
async function objectOption(t, f, objectId, option, count = 6) {
  const at = f.player.getLocation();
  const definition = core.ObjectDefinition.forId(objectId);
  const actions = [...(definition.getInteractions() ?? [])];
  const index = actions.findIndex((action) => String(action).toLowerCase() === option.toLowerCase());
  assert.ok(index >= 0, `${option} in ${JSON.stringify(actions)} for ${objectId}`);
  const object = new core.GameObject(objectId, new core.Location(at.getX() + 1, at.getY(), at.getZ()), 10, 0, null);
  core.ObjectManager.register(object, true);
  t.after(() => { try { core.ObjectManager.deregister(object, true); } catch { /* swapped out */ } });
  await send(f, { type: "object_option", id: objectId, x: at.getX() + 1, y: at.getY(), clickType: index + 1 }, count);
  return object;
}

test("object-op: a chest credits only a real open, from its own success event (Open a Bronze Chest)", async (t) => {
  core.RegionManager.loadMapFiles(3511, 9724);
  const f = pactsCharacter(t, [3510, 9723, 0], [21, 5]); // Varlamore and Morytania (Mort'ton)
  // Shades of Mort'ton: a bronze chest needs its own key; the wrong key (here none) is a refusal.
  const bronzeKey = 3450; // shadekey_bronze_bloodred
  const chest = await objectOption(t, f, 4111, "Open", 4);
  assert.match(f.messages.join(" | "), /key/i, "the real chest complains of the key");
  assert.ok(!done(f, "open-a-bronze-chest"), `a wrong key is no open: ${f.messages.join(" | ")}`);
  // The click pipeline's own event is not the chest's success, either.
  PM.emitCustomEvent("object:operated", { player: f.player, objectId: 4111, option: "open" });
  assert.ok(!done(f, "open-a-bronze-chest"), "an object:operated click is not a chest:opened success");

  f.player.getInventory().add(new core.Item(bronzeKey), true);
  // The same chest again (the refused open walked the player up to it, Morytania being unlocked).
  const open = [...core.ObjectDefinition.forId(4111).getInteractions()].findIndex((action) => String(action).toLowerCase() === "open") + 1;
  await send(f, { type: "object_option", id: 4111, x: chest.getLocation().getX(), y: chest.getLocation().getY(), clickType: open }, 4);
  assert.equal(f.player.getInventory().getAmount(bronzeKey), 0, `the real chest takes the key: ${f.messages}`);
  assert.ok(done(f, "open-a-bronze-chest"), f.messages.join(" | "));
  assert.ok(!done(f, "open-a-black-chest") && !done(f, "open-a-gold-chest"), "another metal's chest is another task");

  // The option must be the one the task names: a "Search" on a Crate is no Fill of bananas.
  const crate = 2072;
  const pirate = pactsCharacter(t, [3009, 3207, 0]);
  core.RegionManager.loadMapFiles(3009, 3207);
  await objectOption(t, pirate, crate, "Search", 3);
  assert.ok(!done(pirate, "fill-a-crate-with-bananas"), "Search is not Fill");
});

test("object-op: an id the task names with its option and count (Open 1 Muddy Chest, Open 10 Muddy Chests)", async (t) => {
  // The Wilderness tile the wilderness-chests test uses, no spawns within 30 tiles; one real open.
  core.RegionManager.loadMapFiles(2990, 3800);
  const f = pactsCharacter(t, [2989, 3800, 0], [21, 11]); // Varlamore and the Wilderness
  // Without a key the chest is a refusal: the lock line, no loot, no deed.
  await objectOption(t, f, 170, "Open", 6);
  assert.ok(!done(f, "open-1-muddy-chest"), `a locked chest is no open: ${f.messages.join(" | ")}`);
  // Nor does a click credit it: the deed is the chest's own Loot.
  PM.emitCustomEvent("object:operated", { player: f.player, objectId: 170, option: "open" });
  assert.ok(!done(f, "open-1-muddy-chest"), "a click on the closed loc is not an open");

  // One real open with a key credits it; the chest swaps to its open variant, so the remaining nine
  // opens are the same success event (as the content emits it once per real open).
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.MUDDY_KEY, 1), true);
  await objectOption(t, f, 170, "Open", 8);
  assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.MUDDY_KEY), 0, `the key opens it: ${f.messages}`);
  assert.ok(done(f, "open-1-muddy-chest"), f.messages.join(" | "));
  assert.ok(!done(f, "open-10-muddy-chests"), "one open is not ten");
  for (let i = 0; i < 9; i++) PM.emitCustomEvent("chest:opened", { player: f.player, objectId: 170 });
  assert.ok(done(f, "open-10-muddy-chests"), "ten opens reach the ten-chest task");
  // A wrong id or a wrong option is no Muddy chest.
  const other = pactsCharacter(t);
  PM.emitCustomEvent("chest:opened", { player: other.player, objectId: 171 });
  PM.emitCustomEvent("object:operated", { player: other.player, objectId: 170, option: "search", location: { x: 2990, y: 3800, z: 0 } });
  assert.ok(!done(other, "open-1-muddy-chest"), "another loc or another option opens nothing");
});

test("coin-pouch: only a completed Open-all credits, with the pouches it really opened (Open 28 Coin Pouches at once)", async (t) => {
  const pouch = item("Coin pouch");
  const coins = core.ItemIdentifiers.COINS;
  const f = pactsCharacter(t);
  f.player.getInventory().add(new core.Item(pouch, 28), true);
  await inventoryOption(f, "Coin pouch", "Open-all", 1, 4);
  assert.equal(f.player.getInventory().getAmount(pouch), 0, `the real Open-all empties the stack: ${f.messages}`);
  assert.ok(f.player.getInventory().getAmount(coins) > 0);
  assert.ok(done(f, "open-28-coin-pouches-at-once"), f.messages.join(" | "));

  // 27 at once is not 28.
  const few = pactsCharacter(t);
  few.player.getInventory().add(new core.Item(pouch, 27), true);
  await inventoryOption(few, "Coin pouch", "Open-all", 1, 4);
  assert.ok(!done(few, "open-28-coin-pouches-at-once"), "27 at once is not 28");

  // A refused Open-all emits nothing (the pouch plugin's own test proves it refuses and keeps the stack),
  // so the event only ever carries real opens: 27 opened really is 27, never 28.
  const apart = pactsCharacter(t);
  PM.emitCustomEvent("coin-pouch:opened", { player: apart.player, coins: 9000, all: true, pouches: 27 });
  assert.ok(!done(apart, "open-28-coin-pouches-at-once"), "27 pouches is not 28");
  PM.emitCustomEvent("coin-pouch:opened", { player: apart.player, coins: 9000, all: true, pouches: 28 });
  assert.ok(done(apart, "open-28-coin-pouches-at-once"), "28 pouches completes it");
});

test("item-op: the mystery box and the frozen cache, by name and option (Open the Mystery Box; Open a Frozen Cache)", async (t) => {
  const f = pactsCharacter(t);
  f.player.getInventory().add(new core.Item(item("Mystery box")), true);
  await inventoryOption(f, "Mystery box", "Open", 1, 3);
  assert.ok(done(f, "open-the-mystery-box"), f.messages.join(" | "));

  const cache = pactsCharacter(t);
  cache.player.getInventory().add(new core.Item(item("Frozen cache")), true);
  await inventoryOption(cache, "Frozen cache", "Open", 1, 3);
  assert.ok(done(cache, "open-a-frozen-cache"), cache.messages.join(" | "));
  assert.ok(!done(cache, "open-the-mystery-box"), "a cache is no mystery box");
});

test("bank: the Mage Arena bank cave's chest, inside the cave only (Use the Bank at the Mage Arena)", async (t) => {
  core.RegionManager.loadMapFiles(2534, 4711);
  const f = pactsCharacter(t, [2534, 4712, 0], [21, 11]); // Varlamore and the Wilderness
  await objectOption(t, f, 26707, "Use", 3);
  assert.ok(done(f, "use-the-bank-at-the-mage-arena"), f.messages.join(" | "));

  // A bank opened elsewhere is no Mage Arena bank (the place bounds are the cave alone).
  const outside = pactsCharacter(t, [3200, 3200, 0]);
  PM.emitCustomEvent("bank:opened", { player: outside.player });
  assert.ok(!done(outside, "use-the-bank-at-the-mage-arena"), "a bank outside the cave is no Mage Arena bank");
});

test("prayer-restore with a place: the altar's restoration inside it (Use a prayer altar to restore 90 in Prifddinas)", async (t) => {
  core.RegionManager.loadMapFiles(3246, 6116);
  const f = pactsCharacter(t, [3247, 6116, 0], [21, 7]); // Varlamore and Tirannwn
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.PRAYER, 99);
  skills.setCurrentLevel(core.Skill.PRAYER, 5);
  await objectOption(t, f, 8749, "Pray-at", 3);
  assert.ok(skills.getCurrentLevel(core.Skill.PRAYER) > 5, `the real altar restores Prayer: ${f.messages}`);
  assert.ok(done(f, "use-a-prayer-altar-to-restore-90-prayer-in-prifddinas"), f.messages.join(" | "));

  // The same restoration elsewhere is no Prifddinas prayer (the place bounds say so).
  const outside = pactsCharacter(t, [3200, 3200, 0]);
  const away = outside.player.getSkillManager();
  away.setMaxLevel(core.Skill.PRAYER, 99);
  away.setCurrentLevel(core.Skill.PRAYER, 5);
  away.setCurrentLevels(core.Skill.PRAYER, 5);
  PM.emitCustomEvent("altars:prayed", { player: outside.player, restored: 94, location: { x: 3200, y: 3200, z: 0 } });
  assert.ok(!done(outside, "use-a-prayer-altar-to-restore-90-prayer-in-prifddinas"), "an altar outside Prifddinas is no task");
});

test("deed: the water pump, the STASH unit and the portal nexus, from the content's own events", async (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("water-source:filled", { player: f.player, name: "water pump" });
  assert.ok(done(f, "fill-something-up-from-a-water-pump"), "a water pump fills it");
  const other = pactsCharacter(t);
  PM.emitCustomEvent("water-source:filled", { player: other.player, name: "sink" });
  assert.ok(!done(other, "fill-something-up-from-a-water-pump"), "a sink is no pump");

  const stash = pactsCharacter(t);
  PM.emitCustomEvent("stash:filled", { player: stash.player, tier: "easy" });
  assert.ok(!done(stash, "fill-a-medium-stash-unit") && !done(stash, "fill-a-hard-stash-unit"), "an easy unit is neither");
  PM.emitCustomEvent("stash:filled", { player: stash.player, tier: "medium" });
  assert.ok(done(stash, "fill-a-medium-stash-unit") && !done(stash, "fill-a-hard-stash-unit"), "a medium unit is the medium task");

  const nexus = pactsCharacter(t);
  PM.emitCustomEvent("construction:portal", { player: nexus.player, destination: "Varrock teleport" });
  assert.ok(!done(nexus, "use-your-portal-nexus-to-teleport-to-weiss"), "another destination is no Weiss");
  PM.emitCustomEvent("construction:portal", { player: nexus.player, destination: "weiss teleport" });
  assert.ok(done(nexus, "use-your-portal-nexus-to-teleport-to-weiss"), "the Weiss teleport is the task");
});

test("check-health with a place: the crop's patch inside it (Check a grown Papaya Tree in Lletya)", (t) => {
  const Data = require("../plugins/skills/farming/Data.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const patch = Data.CACHE.patches.find((each) => each.type === "FRUIT_TREE" && each.x === 2346 && each.y === 3161);
  const f = pactsCharacter(t, [patch.x, patch.y, patch.z], [21, 7]); // Varlamore and Tirannwn
  // The Lletya fruit patch wants Mourning's End Part I started (the real gate).
  const Mourning = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((each) => each.key === "mournings_end_part_i");
  assert.ok(Mourning, "the quest registers");
  Mourning.setStage(f.player, 1);
  const state = Patches.stateFor(f.player, patch);
  Object.assign(state, { crop: "PAPAYA", stage: 6, status: "grown", checked: false, lives: 6, weeds: 0, nextAt: Number.MAX_SAFE_INTEGER });
  t.mock.method(core.MapObjects, "get", () => null);
  t.mock.method(core.ObjectDefinition, "forPlayer", () => ({ getInteractions: () => ["Check-health"] }));
  PM.emitObjectInteraction({ player: f.player, object: { getId: () => patch.id, getLocation: () => new core.Location(patch.x, patch.y, patch.z), getDefinition: () => core.ObjectDefinition.forId(patch.id), getType: () => 10, getFace: () => 0, getPrivateArea: () => null }, objectId: patch.id, clickType: 1,
    location: { x: patch.x, y: patch.y, z: patch.z }, sourceLocation: { x: patch.x, y: patch.y, z: patch.z }, handled: false });
  assert.ok(state.checked, `the real Farming checks it: ${f.messages}`);
  assert.ok(done(f, "check-a-grown-papaya-tree-in-lletya"), f.messages.join(" | "));
  assert.ok(!done(f, "check-a-grown-crystal-tree"), "a papaya is no crystal tree");
});

test("equip-all by cache id: the two Yakhide pieces share a name (Equip a full set of Yakhide Armour)", async (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.DEFENCE, 99);
  skills.setCurrentLevel(core.Skill.DEFENCE, 99);
  f.player.getEquipment().set(4, new core.Item(10822));
  assert.ok(!done(f, "equip-a-full-set-of-yakhide-armour"), "only the body");
  f.player.getEquipment().set(7, new core.Item(10824));
  PM.emitCustomEvent("equipment:changed", { player: f.player });
  assert.ok(done(f, "equip-a-full-set-of-yakhide-armour"), f.messages.join(" | "));
});

test("obtain: a source says an item was obtained, by amount and only from the right source", (t) => {
  // A casket from fishing is the fishing event; the same casket from a clue is no fishing casket.
  const f = pactsCharacter(t);
  PM.emitCustomEvent("fishing:junk", { player: f.player, itemId: item("Casket"), amount: 1 });
  assert.ok(done(f, "obtain-a-casket-from-fishing"), "the fishing casket counts");
  PM.emitCustomEvent("fishing:junk", { player: f.player, itemId: item("Old boot"), amount: 1 });
  assert.ok(done(f, "obtain-an-old-boot-from-a-fishing-spot"), "the old boot counts");
  // A logged obtain of the same casket elsewhere is another source, and no fishing deed.
  const g = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("Casket"), amount: 1 });
  assert.ok(!done(g, "obtain-a-casket-from-fishing"), "a casket from the log is not a fishing casket");
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("Old boot"), amount: 1 });
  assert.ok(!done(g, "obtain-an-old-boot-from-a-fishing-spot"), "nor an old boot");
});

test("obtain: house keys landed by Fishing.landCatch from the Fishing Trawler's park fishing complete Fish a House Key", (t) => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  const f = pactsCharacter(t);
  assert.ok(!done(f, "fish-a-house-key"));
  f.player.getInventory().add(new core.Item(item("Big fishing net"), 1));
  Fishing.landCatch(f.player, Fishing.TOOLS.PARK_NET, Fishing.findTool(f.player, Fishing.TOOLS.PARK_NET), [Fishing.FISH.PARK_HOUSE_KEYS]);
  assert.ok(f.player.getInventory().contains(item("House keys")), "the keys were landed");
  assert.ok(done(f, "fish-a-house-key"), f.messages.join(" | "));
  // The same keys obtained another way are no fishing deed.
  const g = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("House keys"), amount: 1 });
  assert.ok(!done(g, "fish-a-house-key"));
});

test("obtain: a mining gem counts, a gem from a drop does not (Obtain a Gem While Mining)", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("mining:gem", { player: f.player, itemId: item("Uncut sapphire") });
  assert.ok(done(f, "obtain-a-gem-while-mining"), "a mining gem counts");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("Uncut sapphire"), amount: 1 });
  assert.ok(!done(g, "obtain-a-gem-while-mining"), "a gem from a drop is no mining gem");
  PM.emitCustomEvent("npc-drops:roll", { player: g.player, drops: [{ itemId: item("Uncut ruby"), amount: 1 }] });
  assert.ok(!done(g, "obtain-a-gem-while-mining"), "nor is a ruby off a monster");
  // A clue geode is its own source (the geode the mining rolls), not a plain gem.
  const h = pactsCharacter(t);
  PM.emitCustomEvent("mining:geode", { player: h.player, itemId: item("Clue geode (easy)") });
  assert.ok(done(h, "obtain-a-clue-geode-while-mining"), "the mining geode counts");
  PM.emitCustomEvent("mining:gem", { player: h.player, itemId: item("Uncut diamond") });
  assert.ok(done(h, "obtain-a-gem-while-mining"), "and a gem too");
});

test("obtain: a Kebab from a random event, not from a shop or the log", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("random-events:reward", { player: f.player, itemId: item("Kebab"), amount: 1 });
  assert.ok(done(f, "obtain-a-kebab-from-a-random-event"), "the random event\u2019s kebab counts");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("shop:purchase", { player: g.player, shopName: "Kebab seller", itemId: item("Kebab"), amount: 1, originalStock: true });
  assert.ok(!done(g, "obtain-a-kebab-from-a-random-event"), "a bought kebab is no random event");
});

test("obtain: the crystal impling\u2019s dragonstone amulet, not another impling\u2019s", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("hunter:impling-loot", { player: f.player, impling: "CRYSTAL", rewards: [[item("Dragonstone amulet"), 1]] });
  assert.ok(done(f, "receive-a-dragonstone-amulet-from-an-impling"), "the crystal impling\u2019s amulet counts");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("hunter:impling-loot", { player: g.player, impling: "DRAGON", rewards: [[item("Dragonstone amulet"), 1]] });
  assert.ok(!done(g, "receive-a-dragonstone-amulet-from-an-impling"), "a dragon impling is no crystal impling");
});

test("obtain: the Rogue\u2019s Castle chest\u2019s dragonstone, a noted one counted too", (t) => {
  const f = pactsCharacter(t, [1666, 3136, 0], [21, 11]); // Varlamore and the Wilderness
  PM.emitCustomEvent("rogues-chest:loot", { player: f.player, drops: [{ itemId: item("Dragonstone"), amount: 2 }] });
  assert.ok(done(f, "loot-a-dragonstone-from-the-rogues-castle"), "the chest\u2019s dragonstone counts");
  // A dragonstone off a revenant (a plain drop) is not this chest.
  const g = pactsCharacter(t);
  PM.emitCustomEvent("npc-drops:roll", { player: g.player, drops: [{ itemId: item("Dragonstone"), amount: 1 }] });
  assert.ok(!done(g, "loot-a-dragonstone-from-the-rogues-castle"), "a revenant\u2019s dragonstone is no chest");
});

test("obtain: a Zalcano shard and tool seed from the real drop roll, never a miss", (t) => {
  const f = pactsCharacter(t);
  // A roll that granted nothing is no drop (the crystal tool seed is a rare extra).
  PM.emitCustomEvent("npc-drops:roll", { player: f.player, drops: [] });
  assert.ok(!done(f, "obtain-a-crystal-tool-seed"), "an empty roll grants nothing");
  PM.emitCustomEvent("npc-drops:roll", { player: f.player, drops: [{ itemId: item("Zalcano shard"), amount: 1 }] });
  assert.ok(done(f, "obtain-a-zalcano-shard") && !done(f, "obtain-a-crystal-tool-seed"), "the shard is the shard, not the seed");
  PM.emitCustomEvent("npc-drops:roll", { player: f.player, drops: [{ itemId: item("Crystal tool seed"), amount: 1 }] });
  assert.ok(done(f, "obtain-a-crystal-tool-seed"), "the tool seed is the seed");
});

test("obtain: the Big Harpoonfish and Fish Barrel from Tempoross\u2019s reward", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item("Big harpoonfish"), amount: 1 });
  assert.ok(done(f, "obtain-the-big-harpoonfish"), "the harpoonfish counts");
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item("Fish barrel"), amount: 1 });
  assert.ok(done(f, "obtain-the-fish-barrel"), "the fish barrel counts");
});

test("obtain: the Plank Sack and Huntsman\u2019s Kit from their reward paths", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item("Plank sack"), amount: 1 });
  assert.ok(done(f, "obtain-the-plank-sack"), "the plank sack counts");
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item("Huntsman's kit"), amount: 1 });
  assert.ok(done(f, "obtain-the-huntsman-s-kit"), "the huntsman\u2019s kit counts");
});

test("obtain: a bird\u2019s nest seed\u2019s search, only the high-level seeds", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("woodcutting:nest-search", { player: f.player, itemId: item("Yew seed") });
  assert.ok(!done(f, "obtain-a-high-level-tree-seed-from-a-birds-nest"), "a yew seed is not high level");
  PM.emitCustomEvent("woodcutting:nest-search", { player: f.player, itemId: item("Magic seed") });
  assert.ok(done(f, "obtain-a-high-level-tree-seed-from-a-birds-nest"), "a magic seed is");
  for (const seed of ["Dragonfruit tree seed", "Redwood tree seed", "Spirit seed"]) {
    const g = pactsCharacter(t);
    PM.emitCustomEvent("woodcutting:nest-search", { player: g.player, itemId: item(seed) });
    assert.ok(done(g, "obtain-a-high-level-tree-seed-from-a-birds-nest"), `${seed} counts`);
  }
});

test("obtain: a Frozen Cache from opening a cache, not from a drop", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("phantom-muspah:frozen-cache", { player: f.player, itemId: item("Frozen cache") });
  assert.ok(done(f, "obtain-a-frozen-cache-from-a-cache"), "the opened cache\u2019s cache counts");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("npc-drops:roll", { player: g.player, drops: [{ itemId: item("Frozen cache"), amount: 1 }] });
  assert.ok(!done(g, "obtain-a-frozen-cache-from-a-cache"), "a cache off the boss is no cache\u2019s cache");
});

test("obtain-all: every one of the Revenant weapons, gathered over time and persisted", (t) => {
  const f = pactsCharacter(t);
  const weapons = ["Craw's bow (u)", "Viggora's chainmace (u)", "Thammaron's sceptre (u)"];
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item(weapons[0]), amount: 1 });
  assert.ok(!done(f, "obtain-every-revenant-weapon"), "one is not every one");
  // The same weapon twice is still one.
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item(weapons[0]), amount: 1 });
  assert.ok(!done(f, "obtain-every-revenant-weapon"), "a duplicate is no new weapon");
  const held = f.player.getAttribute("league:task-obtained");
  assert.ok(held && held["obtain-every-revenant-weapon"], `the store is kept: ${JSON.stringify(held)}`);
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item(weapons[1]), amount: 1 });
  assert.ok(!done(f, "obtain-every-revenant-weapon"), "two are not every one");
  PM.emitCustomEvent("collection-log:obtain", { player: f.player, itemId: item(weapons[2]), amount: 1 });
  assert.ok(done(f, "obtain-every-revenant-weapon"), "all three is the task");
});

test("obtain: a boss pet is any pet without a skill, a skilling pet is the skilling one", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("pets:obtained", { player: f.player, itemId: item("Pet kree'arra"), skill: "Farming" });
  assert.ok(!done(f, "obtain-a-boss-pet"), "a skilling pet is no boss pet");
  PM.emitCustomEvent("pets:obtained", { player: f.player, itemId: item("Pet snakeling"), skill: null });
  assert.ok(done(f, "obtain-a-boss-pet"), "a pet with no skill is a boss pet");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("pets:obtained", { player: g.player, itemId: item("Pet snakeling"), skill: null });
  assert.ok(!done(g, "obtain-a-skilling-pet"), "a boss pet is no skilling pet");
  PM.emitCustomEvent("pets:obtained", { player: g.player, itemId: item("Beaver"), skill: "Woodcutting" });
  assert.ok(done(g, "obtain-a-skilling-pet"), "a skilling pet is the skilling one");
});

test("haircut: the hair makeover counts, a beard or body change does not", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("makeover:applied", { player: f.player, type: 1 }); // TYPE_FACIAL_HAIR
  assert.ok(!done(f, "get-a-haircut"), "a beard is no haircut");
  PM.emitCustomEvent("makeover:applied", { player: f.player, type: 0 }); // TYPE_HAIR
  assert.ok(done(f, "get-a-haircut"), "the hair is the haircut");
});

test("coin-pouch: 800 coins at once, not two pouches times 400", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("coin-pouch:opened", { player: f.player, coins: 400, all: false });
  assert.ok(!done(f, "obtain-800-coins-from-coin-pouches-at-once"), "400 is short of 800");
  PM.emitCustomEvent("coin-pouch:opened", { player: f.player, coins: 812, all: true });
  assert.ok(done(f, "obtain-800-coins-from-coin-pouches-at-once"), "one Open-all of 812 reaches it");
  // Only one source ever satisfies it, so a second short pouch after the first must not add up.
  const g = pactsCharacter(t);
  PM.emitCustomEvent("coin-pouch:opened", { player: g.player, coins: 400, all: false });
  PM.emitCustomEvent("coin-pouch:opened", { player: g.player, coins: 400, all: false });
  assert.ok(!done(g, "obtain-800-coins-from-coin-pouches-at-once"), "400 twice is no 800 at once");
});

test("archery-target: a round\u2019s score reaches the tier", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("archery-competition:score", { player: f.player, score: 240, tickets: 24 });
  assert.ok(!done(f, "get-250-target-points"), "240 is short of 250");
  PM.emitCustomEvent("archery-competition:score", { player: f.player, score: 250, tickets: 25 });
  assert.ok(done(f, "get-250-target-points") && !done(f, "get-750-target-points"), "250 is the 250 task, not the 750");
  PM.emitCustomEvent("archery-competition:score", { player: f.player, score: 1000, tickets: 100 });
  assert.ok(done(f, "get-750-target-points") && done(f, "get-1000-target-points"), "1000 reaches the top two");
});

test("miscellania: a full-approval collection counts, a partial one does not", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("miscellania:collected", { player: f.player, approval: 99 });
  assert.ok(!done(f, "collect-miscellania-resources-at-full-approval"), "99% is not full");
  PM.emitCustomEvent("miscellania:collected", { player: f.player, approval: 100 });
  assert.ok(done(f, "collect-miscellania-resources-at-full-approval"), "100% is full");
});

test("colosseum-glory: a run\u2019s Glory reaches 40,000 and then 58,000", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("colosseum:glory", { player: f.player, glory: 39999 });
  assert.ok(!done(f, "obtain-40-000-glory"), "39,999 is short");
  PM.emitCustomEvent("colosseum:glory", { player: f.player, glory: 40000 });
  assert.ok(done(f, "obtain-40-000-glory") && !done(f, "obtain-58-000-glory"), "40,000 is the first tier");
  PM.emitCustomEvent("colosseum:glory", { player: f.player, glory: 58000 });
  assert.ok(done(f, "obtain-58-000-glory"), "58,000 is the second");
});

test("motherlode-nuggets: 20 nuggets sum from the sack", (t) => {
  const f = pactsCharacter(t, [1666, 3136, 0], [21, 3]); // Varlamore and Asgarnia (the Motherlode Mine)
  PM.emitCustomEvent("motherlode:nuggets", { player: f.player, amount: 19 });
  assert.ok(!done(f, "obtain-20-golden-nuggets"), "19 is short");
  PM.emitCustomEvent("motherlode:nuggets", { player: f.player, amount: 1 });
  assert.ok(done(f, "obtain-20-golden-nuggets"), "20 reaches it");
});

test("agility-tickets: a tag counts, and a clean run of tags is the streak task", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("minigame:points", { player: f.player, minigame: "brimhaven-agility-arena", points: 1 });
  assert.ok(done(f, "receive-an-agility-arena-ticket"), "a tag is a ticket");
  // Only the streak variant counts the streak, reset by any trap hit.
  const g = pactsCharacter(t);
  for (let i = 1; i <= 29; i++) PM.emitCustomEvent("brimhaven-agility-arena:streak", { player: g.player, tickets: i });
  assert.ok(!done(g, "receive-30-agility-arena-tickets-with-no-mistakes"), "29 tags are short of 30");
  PM.emitCustomEvent("brimhaven-agility-arena:streak", { player: g.player, tickets: 1 }); // a trap hit reset it
  PM.emitCustomEvent("brimhaven-agility-arena:streak", { player: g.player, tickets: 30 });
  assert.ok(done(g, "receive-30-agility-arena-tickets-with-no-mistakes"), "30 in a row is the task");
});

test("mine 5 gem rocks in a row: the streak counts in Shilo Village, not elsewhere in Karamja or short of five", (t) => {
  const streak = (f, n) => PM.emitCustomEvent("mining:streak", { player: f.player, rock: "Gem rocks", streak: n });
  const shilo = pactsCharacter(t, [2823, 3001, 0], [21, 2]); // Varlamore and Karamja unlocked
  shilo.player.setAttribute("league:type", 4);
  streak(shilo, 4);
  assert.ok(!done(shilo, "mine-5-gem-rocks-in-a-row-without-failing"), "four is short of five");
  streak(shilo, 5);
  assert.ok(done(shilo, "mine-5-gem-rocks-in-a-row-without-failing"), "five in Shilo Village");
  const lunar = pactsCharacter(t, [2780, 3180, 0], [21, 2]); // Brimhaven, outside the Shilo box
  lunar.player.setAttribute("league:type", 4);
  streak(lunar, 5);
  assert.ok(!done(lunar, "mine-5-gem-rocks-in-a-row-without-failing"), "gem rocks elsewhere do not count");
});

test("pick: the abbey's own cabbage field counts, elsewhere no (Pick up a Cabbage in the Citharede Abbey)", async (t) => {
  const f = pactsCharacter(t, [3413, 3178, 0], [6]); // the Desert (the abbey's league region)
  t.mock.method(Math, "random", () => 0.99); // the plant never depletes
  await pickPlant(t, f, core.ObjectIdentifiers.CABBAGE, "Pick", [3413, 3179]);
  assert.equal(f.player.getInventory().getAmount(item("Cabbage")), 1, `the real Pickable picks: ${f.messages}`);
  assert.ok(done(f, "pick-up-a-cabbage-in-the-citharede-abbey"), "the abbey's cabbage counts");
  // The same cabbage picked far from the abbey is another place and no deed. The default
  // character stands in open Varlamore, so the pick really happens and only the place differs.
  const g = pactsCharacter(t);
  await pickPlant(t, g, core.ObjectIdentifiers.CABBAGE, "Pick", [1667, 3136]);
  assert.equal(g.player.getInventory().getAmount(item("Cabbage")), 1, `the real Pickable picks: ${g.messages}`);
  assert.ok(!done(g, "pick-up-a-cabbage-in-the-citharede-abbey"), "a cabbage outside the abbey is no deed");
});

test("obtain: the Lyre off a Fremennik raider's roll (Loot a Lyre), not a placed one", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("npc-drops:roll", { player: f.player, drops: [{ itemId: item("Lyre"), amount: 1 }] });
  assert.ok(done(f, "loot-a-lyre"), "the granted Lyre drop counts");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("Lyre"), amount: 1 });
  assert.ok(!done(g, "loot-a-lyre"), "a logged Lyre from elsewhere is no kill's loot");
});

test("deed: the gout tuber dug up in Tai Bwo Wannai, never handed over another way", (t) => {
  const f = pactsCharacter(t, [2800, 3100, 0], [2]); // Karamja
  PM.emitCustomEvent("tai-bwo-wannai-cleanup:gout-tuber", { player: f.player });
  assert.ok(done(f, "find-a-gout-tuber"), "the dug tuber counts");
  const g = pactsCharacter(t, [2800, 3100, 0], [2]);
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("Gout tuber"), amount: 1 });
  assert.ok(!done(g, "find-a-gout-tuber"), "a logged gout tuber is no dug one");
});

test("deed: the crystal acorn Pennant trades (Receive a Crystal Acorn from Pennant), not an impling's", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("pennant:crystal-acorn", { player: f.player, itemId: item("Crystal acorn") });
  assert.ok(done(f, "receive-a-crystal-acorn-from-pennant"), "Pennant's acorn counts");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("Crystal acorn"), amount: 1 });
  assert.ok(!done(g, "receive-a-crystal-acorn-from-pennant"), "an impling's acorn is no Pennant acorn");
  const h = pactsCharacter(t);
  PM.emitCustomEvent("pennant:crystal-acorn", { player: h.player, itemId: item("Crystal weapon seed") });
  assert.ok(!done(h, "receive-a-crystal-acorn-from-pennant"), "the seed is not the acorn (the item must match)");
});

test("deed: the beehive stings the player (Get Stung By Bees)", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("bees:stung", { player: f.player });
  assert.ok(done(f, "get-stung-by-bees"), "the sting counts");
  const g = pactsCharacter(t);
  PM.emitCustomEvent("collection-log:obtain", { player: g.player, itemId: item("Bucket of wax"), amount: 1 });
  assert.ok(!done(g, "get-stung-by-bees"), "taking wax is no sting");
});

test("deed: a teleport with the Eternal teleport crystal (Use an Elven Teleport Crystal), on arrival", async (t) => {
  const f = pactsCharacter(t, [1666, 3136, 0], [21, 7]); // Varlamore and Tirannwn
  f.player.getInventory().add(new core.Item(item("Eternal teleport crystal")), true);
  await inventoryOption(f, "Eternal teleport crystal", "Toggle", 3, 1);
  assert.ok(!done(f, "use-an-elven-teleport-crystal"), "Toggle is no teleport");
  await inventoryOption(f, "Eternal teleport crystal", "Lletya", 1, 1);
  assert.ok(!done(f, "use-an-elven-teleport-crystal"), "not before the arrival");
  await ticks(f, 6);
  assert.equal(f.player.getLocation().getY() > 6000, true, `the toggled left-click goes to Prifddinas: ${f.player.getLocation()}`);
  assert.ok(done(f, "use-an-elven-teleport-crystal"), "the arrival counts");
});

// ---- issue 6108: the Demonic Pacts tasks the generator left without a trigger ----------------------

/** An NPC of the cache name at an offset from the player (its south-west tile there). */
function npcAt(t, f, name, dx, dy) {
  const id = [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === name);
  const at = f.player.getLocation();
  const npc = core.NPC.create(id, new core.Location(at.getX() + dx, at.getY() + dy, at.getZ()));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  return npc;
}

/** The emote tab's slot, clicked (Bow 2, Dance 12, Cry 16, Salute 21: the slots RSProx 237/1098 clicks). */
async function emote(f, slot) {
  await ticks(f, 1); // whatever the login opens next (the league's screens), then closed
  f.player.getPacketSender().sendInterfaceRemoval();
  await send(f, { type: "widget_action", widgetId: (216 << 16) | 2, groupId: 216, childId: 2, slot, itemId: -1, buttonNum: 1 }, 1);
}

test("near: an emote by a child, bard or quetzal counts within the recorded distance, a farther one not (RSProx 237/1098)", async (t) => {
  core.RegionManager.loadMapFiles(1666, 3136);
  const f = pactsCharacter(t);
  const cases = [
    // Cry: 2 tiles from a child (RSProx 237/1098: cried at tick 14398, the task at 14399).
    { id: "cry-near-a-child", slot: 16, npc: "Child", near: 2, far: 3 },
    // Dance: none 3 tiles from the bards (tick 25550), completed 1 tile away (25555).
    { id: "dance-near-a-bard", slot: 12, npc: "Bard", near: 1, far: 3 },
  ];
  for (const each of cases) {
    const npc = npcAt(t, f, each.npc, each.far, 0);
    await emote(f, each.slot);
    assert.equal(f.player.getAnimation()?.getId() > 0, true, `the real Emotes plays it: ${f.messages}`);
    assert.ok(!done(f, each.id), `${each.id}: ${each.far} tiles is too far`);
    const at = f.player.getLocation();
    npc.moveTo(new core.Location(at.getX() + each.near, at.getY(), at.getZ()));
    await emote(f, 0); // Yes: another emote is none
    assert.ok(!done(f, each.id), `${each.id}: another emote`);
    await emote(f, each.slot);
    assert.ok(done(f, each.id), `${each.id}: ${each.near} tiles`);
    core.World.getNpcs().remove(npc);
  }
});

test("near, in Varlamore only: a cry beside a child in Yama's Lair is no Varlamore task", async (t) => {
  const f = pactsCharacter(t, [1503, 5602, 0]);
  npcAt(t, f, "Child", 1, 0);
  await emote(f, 16);
  assert.equal(f.player.getAnimation()?.getId() > 0, true, `cried: ${f.messages}`);
  assert.ok(!done(f, "cry-near-a-child"), "area 21, as the task's region");
});

test("near a multinpc: Bow beside Civitas' quetzal, Renu's unnamed spawn 13355, 2 tiles from its footprint (RSProx 237/1098 tick 14440)", async (t) => {
  core.RegionManager.loadMapFiles(1696, 3139);
  const f = pactsCharacter(t, [1696, 3138, 0]);
  const renu = core.NPC.create(13355, new core.Location(1696, 3141, 0));
  core.World.getNpcs().add(renu);
  t.after(() => core.World.getNpcs().remove(renu));
  await emote(f, 2);
  assert.ok(!done(f, "bow-near-a-quetzal"), "3 tiles off");
  f.player.moveTo(new core.Location(1696, 3139, 0)); // the recorded tile
  f.player.needsPlacement = false;
  await emote(f, 2);
  assert.ok(done(f, "bow-near-a-quetzal"), `bowed 2 tiles from it: ${f.messages}`);
});

test("near a loc: Salute next to Civitas' statue of Quoatlos, 3 tiles from its footprint as recorded (RSProx 237/1098 tick 15055)", async (t) => {
  core.RegionManager.loadMapFiles(1719, 3155);
  const f = pactsCharacter(t, [1718, 3161, 0]);
  await emote(f, 21);
  assert.ok(!done(f, "salute-next-to-a-statue-of-quoatlos"), "4 tiles off");
  f.player.moveTo(new core.Location(1718, 3160, 0));
  f.player.needsPlacement = false;
  await emote(f, 21);
  assert.ok(done(f, "salute-next-to-a-statue-of-quoatlos"), `the statue's 3x3 at 1719,3155: ${f.messages}`);
});

test("near a loc by option: a prayer switched on beside an altar (Activate a prayer near an altar), not away from one", (t) => {
  const f = pactsCharacter(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.PRAYER, 99);
  skills.setCurrentLevel(core.Skill.PRAYER, 99);
  const pray = (offset) => {
    const at = f.player.getLocation();
    const altar = new core.GameObject(core.ObjectIdentifiers.ALTAR, new core.Location(at.getX() + offset, at.getY(), 0), 10, 0, null);
    core.ObjectManager.register(altar, true);
    core.PrayerHandler.deactivatePrayers?.(f.player);
    core.PrayerHandler.activatePrayerPrayerId(f.player, core.PrayerHandler.THICK_SKIN);
    assert.ok(core.PrayerHandler.isActivated(f.player, core.PrayerHandler.THICK_SKIN), `on: ${f.messages}`);
    core.ObjectManager.deregister(altar, true);
    return done(f, "activate-a-prayer-near-an-altar");
  };
  assert.equal(pray(3), false, "3 tiles from the altar");
  assert.equal(pray(1), true, "beside it, as recorded (RSProx 237/1098 tick 9770)");
});

test("wearing: something cooked with an apron on (Cook something with an apron); a golden apron, or none, is not", async (t) => {
  const f = pactsCharacter(t);
  const cook = async (apron) => {
    f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(apron ? item(apron) : -1));
    f.player.getInventory().resetItems();
    assert.equal(await cookShark(t, f), 1, `the real Cooking cooks it: ${f.messages}`);
    return done(f, "cook-something-with-an-apron");
  };
  assert.equal(await cook(null), false, "no apron");
  assert.equal(await cook("Golden apron"), false, "the Wiki: a golden apron does not work");
  assert.equal(await cook("Brown apron"), true, "a brown apron (RSProx 237/1098 tick 15774)");
  const g = pactsCharacter(t);
  g.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(item("White apron")));
  assert.equal(await cookShark(t, g), 1);
  assert.ok(done(g, "cook-something-with-an-apron"), "a white apron");
});

test("wearing: written as a list or as { items }, both read the same", async (t) => {
  const Common = require("../plugins/modes/leaguetasks/Common.LeagueTasks");
  const task = Common.catalog(6).tasks.find((each) => each.id === "cook-something-with-an-apron");
  const list = task.trigger.wearing;
  t.after(() => { task.trigger.wearing = list; });
  task.trigger.wearing = { items: list };
  const f = pactsCharacter(t);
  f.player.getEquipment().setItem(core.Equipment.BODY_SLOT, new core.Item(item("White apron")));
  assert.equal(await cookShark(t, f), 1);
  assert.ok(done(f, "cook-something-with-an-apron"));
});

test("chop-logs: any logs chopped (Chop Some Logs)", async (t) => {
  const f = pactsCharacter(t);
  assert.ok(!done(f, "chop-some-logs"));
  assert.ok(await chop(t, f, 1666, 3136) > 0, `the real Woodcutting: ${f.messages}`);
  assert.ok(done(f, "chop-some-logs"));
});

test("deed: the League Home Teleport landing, either home (Cast Home Teleport; RSProx 237/1098 tick 4444)", async (t) => {
  for (const [opId, landTicks] of [[3, 24], [2, 4]]) {
    const f = pactsCharacter(t);
    PM.emitSpellCast({ player: f.player, spellName: "League Home Teleport", spellWidget: (218 << 16) | 5, spellItemId: -1, opId, handled: false });
    for (let i = 0; i < landTicks - 1; i++) core.TaskManager.process();
    assert.ok(!done(f, "cast-home-teleport"), `op ${opId}: not before the landing`);
    for (let i = 0; i < 2; i++) core.TaskManager.process();
    assert.ok(done(f, "cast-home-teleport"), `op ${opId}: landed at ${f.player.getLocation()}`);
  }
});

test("deed: an unlit torch lit with a tinderbox (Light a Torch; RSProx 237/1098 tick 16024)", async (t) => {
  const f = pactsCharacter(t);
  f.player.getInventory().add(new core.Item(item("Tinderbox")), true);
  f.player.getInventory().add(new core.Item(item("Unlit torch")), true);
  await send(f, { type: "inventory_use_on", itemId: item("Tinderbox"), slot: 0, target: { kind: "inventory", slot: 1 } }, 2);
  assert.equal(f.player.getInventory().getAmount(item("Lit torch")), 1, `the real LightSources lights it: ${f.messages}`);
  assert.ok(done(f, "light-a-torch"));
});

test("deed: planks made at a sawmill (Turn any Logs Into a Plank; RSProx 237/1103 tick 485)", (t) => {
  const f = pactsCharacter(t);
  const Sawmill = require("../plugins/npcs/Sawmill.plugin.js")._test;
  const oak = Sawmill.data().planks.find((plank) => plank.plank === item("Oak plank"));
  f.player.getInventory().add(new core.Item(Sawmill.data().coins, 1000), true);
  assert.equal(Sawmill.convert(f.player, 3101, oak, 1), 0, "no logs, no plank");
  assert.ok(!done(f, "turn-any-logs-into-a-plank"));
  f.player.getInventory().add(new core.Item(item("Oak logs")), true);
  assert.equal(Sawmill.convert(f.player, 3101, oak, 1), 1);
  assert.ok(done(f, "turn-any-logs-into-a-plank"));
});

test("deed and npc-op: a sitting caique pecks on the fourth tick (Pet a Caique); Xolo petted in Varlamore (Pet Xolo in Civitas)", async (t) => {
  core.RegionManager.loadMapFiles(1666, 3136);
  const f = pactsCharacter(t);
  const caique = npcBeside(t, f, "Caique", "pet");
  await send(f, { type: "npc_option", index: caique.npc.getIndex(), clickType: caique.clickType }, 2);
  assert.ok(!done(f, "pet-a-caique"), "not before the peck");
  await ticks(f, 4);
  assert.ok(done(f, "pet-a-caique"), `pecked (RSProx 237/1098 tick 27022): ${f.messages}`);
  core.World.getNpcs().remove(caique.npc);
  f.player.getPacketSender().sendInterfaceRemoval();
  const xolo = npcBeside(t, f, "Xolo", "pet");
  await send(f, { type: "npc_option", index: xolo.npc.getIndex(), clickType: xolo.clickType }, 3);
  assert.ok(done(f, "pet-xolo-in-civitas"), `the real StrayDogs pets it: ${f.messages}`);
});

test("npc-op: petting Frank (Pet) plays the captured line, animation and sound, and completes Pet Frank (RSProx 3053 tick 1203, 1757 tick 897)", async (t) => {
  core.RegionManager.loadMapFiles(1666, 3136);
  const f = pactsCharacter(t);
  const frank = npcBeside(t, f, "Frank", "pet");
  const sounds = [];
  const sender = f.player.getPacketSender();
  const sendSound = sender.sendSoundEffect.bind(sender);
  sender.sendSoundEffect = (id, loops, delay) => { sounds.push([id, loops, delay]); return sendSound(id, loops, delay); };
  const said = [];
  const forceChat = f.player.forceChat.bind(f.player);
  f.player.forceChat = (text) => { said.push(text); return forceChat(text); };
  const played = [];
  const animate = f.player.performAnimation.bind(f.player);
  f.player.performAnimation = (animation) => { played.push(animation.getId()); return animate(animation); };
  assert.ok(!done(f, "pet-frank"));
  await send(f, { type: "npc_option", index: frank.npc.getIndex(), clickType: frank.clickType }, 3);
  assert.ok(f.messages.some((message) => /You pet the bloodveld\./.test(message)), String(f.messages));
  assert.deepEqual(said, ["Who's a good boy?"]);
  assert.ok(sounds.some(([id, , delay]) => id === 312 && delay === 15), JSON.stringify(sounds));
  assert.deepEqual(played, [core.CacheDefinitions.getSeqId("human_pickupfloor")]);
  assert.ok(done(f, "pet-frank"), `${f.messages}`);
});

test("deeds: a buffalo milked, a bird bath drunk from, scenery admired, stew given to Oli, a full barrel handed in (the Varlamore tasks of issue 6108)", async (t) => {
  const f = pactsCharacter(t);
  const go = (x, y) => { f.player.moveTo(new core.Location(x, y, 0)); f.player.needsPlacement = false; core.RegionManager.loadMapFiles(x, y); };
  const objectAt = (x, y, name) => core.MapObjects.getObjectsAt(new core.Location(x, y, 0), null).find((object) => object.getDefinition()?.getName() === name);

  // Milk a Buffalo: a Dairy Buffalo, two ticks after the arrival (RSProx 237/1098: clicked 14560, arrived 14569, effects 14571).
  go(1587, 3118);
  const dairy = new core.GameObject(52576, new core.Location(1588, 3118, 0), 10, 0, null);
  core.ObjectManager.register(dairy, true);
  t.after(() => core.ObjectManager.deregister(dairy, true));
  f.player.getInventory().add(new core.Item(item("Bucket")), true);
  await send(f, { type: "object_option", id: 52576, x: 1588, y: 3118, action: "Milk" }, 1);
  assert.ok(!done(f, "milk-a-buffalo"), "not before the milking");
  await ticks(f, 6);
  assert.equal(f.player.getInventory().getAmount(item("Bucket of milk")), 1, `milked: ${f.messages} ${f.player.getLocation()}`);
  assert.ok(done(f, "milk-a-buffalo"));

  // Drink from a bird bath: Yes, then the outcome two ticks on (1098 tick 14897).
  go(1556, 3170);
  const bath = objectAt(1555, 3170, "Bird bath");
  assert.ok(bath, "the bird bath west of Civitas");
  f.player.getPacketSender().sendInterfaceRemoval();
  BirdBath.drinkFrom({ player: f.player, object: bath });
  for (let i = 0; i < 2; i++) core.TaskManager.process(); // the question two ticks on (1098 tick 14893)
  const menu = f.player.getDialogueManager().getCurrent();
  assert.equal(menu?.constructor?.name, "OptionDialogue", "Drink from the bird bath? Yes. / No.");
  menu.execute(1);
  assert.ok(!done(f, "drink-from-a-bird-bath"), "not on the Yes");
  t.mock.method(Math, "random", () => 0.99); // the poison outcome, as recorded
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  t.mock.restoreAll();
  assert.ok(done(f, "drink-from-a-bird-bath"), `drank: ${f.messages}`);
  assert.ok(f.messages.includes("You have been poisoned!"), f.messages.join(" | "));
  assert.equal(f.player.getDialogueManager().getCurrent()?.getText?.() ?? f.player.getDialogueManager().getCurrent()?.text, "Eugh! I don't feel too good...");

  // Admire some beautiful scenery: the Auburn Valley's beautiful rock at 1438,3330 (1098 tick 16910).
  f.player.getPacketSender().sendInterfaceRemoval();
  f.player.getDialogueManager().reset();
  go(1437, 3331);
  const rock = objectAt(1438, 3330, "Beautiful rock");
  assert.ok(rock, "the beautiful rock");
  await send(f, { type: "object_option", id: rock.getId(), x: 1438, y: 3330, action: "Admire" }, 6);
  assert.ok(done(f, "admire-some-beautiful-scenery"), `admired: ${f.messages}`);

  // Give Oli some Stew: on the arrival, with the item box (1098 tick 15383).
  go(1653, 3103);
  const oli = core.NPC.create(13318, new core.Location(1654, 3103, 0));
  core.World.getNpcs().add(oli);
  t.after(() => core.World.getNpcs().remove(oli));
  f.player.getInventory().resetItems();
  f.player.getInventory().setItem(0, new core.Item(item("Stew"), 1));
  await send(f, { type: "item_on_npc", targetIndex: oli.getIndex(), itemId: item("Stew"), slot: 0, widgetId: 149 << 16 }, 4);
  assert.equal(f.player.getInventory().getAmount(item("Stew")), 0, `Oli eats it: ${f.messages}`);
  assert.ok(done(f, "give-oli-some-stew"));

  // Fill a Grape Barrel for the Foreman: on the payment (1098 tick 16598; the whole flow is in
  // vineyard-foreman-barrel.test.cjs).
  const Vineyard = require("../plugins/world/Vineyard.plugin.js")._test;
  f.player.getInventory().add(new core.Item(item("Grape barrel")), true);
  f.player.setAttribute(Vineyard.GRAPES_ATTRIBUTE, 3);
  Vineyard.handIn(f.player);
  assert.ok(!done(f, "fill-a-grape-barrel-for-the-foreman"), "a barrel short of full pays nothing");
  f.player.setAttribute(Vineyard.GRAPES_ATTRIBUTE, 4);
  Vineyard.handIn(f.player);
  assert.ok(done(f, "fill-a-grape-barrel-for-the-foreman"));
});

// ---- the second batch of Demonic Pacts mappings (after issue 6108) ----------------------------------

/** A cache NPC id by its name. */
function npcId(name) {
  const id = [...Array(20000).keys()].find((each) => core.CacheDefinitions.getNpc(each)?.name === name);
  assert.ok(id !== undefined, `no NPC ${name}`);
  return id;
}

test("batch 2: hunter catches, area produce, snelms, ammo, stall thefts and shooting stars count for their tasks", async (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const at = (x, y) => { player.moveTo(new core.Location(x, y, 0)); player.needsPlacement = false; };
  const hunt = (name) => PM.emitCustomEvent("hunter:success", { player, npcId: npcId(name), method: "test" });
  const made = (name, amount = 1) => PM.emitCustomEvent("skills:produced", { player, itemId: item(name), amount, kind: "make" });

  hunt("Copper longtail");
  assert.ok(done(f, "snare-a-bird"), "a snared bird");
  for (let i = 0; i < 18; i++) hunt("Tropical wagtail");
  assert.ok(!done(f, "snare-a-bird-20-times"), "19 birds");
  hunt("Crimson swift"); // in Civitas: no Feldip Hills task
  assert.ok(done(f, "snare-a-bird-20-times"), "20 birds");
  assert.ok(!done(f, "catch-a-crimson-swift-in-the-feldip-hills"), "not in Kandarin");
  hunt("Sunlight Moth");
  assert.ok(!done(f, "catch-a-butterfly"), "a moth is no butterfly");
  hunt("Ruby harvest");
  assert.ok(done(f, "catch-a-butterfly"));
  hunt("Tecu salamander");
  assert.ok(done(f, "catch-a-swamp-lizard-or-salamander"));
  hunt("Sabre-toothed kyatt");
  assert.ok(done(f, "trap-a-sabre-toothed-kyatt"));

  made("Broken bark snelm");
  assert.ok(done(f, "craft-a-snelm"), "the broken bark snelm is a snelm too");
  made("Broad bolts", 10);
  assert.ok(done(f, "fletch-some-broad-arrows-or-bolts"));
  made("Rune brutal", 150);
  made("Rune brutal", 50);
  assert.ok(done(f, "make-200-brutal-rune-arrows"));

  PM.emitCustomEvent("thieving:success", { player, method: "stall", stall: "Spice stall", itemId: item("Spice"), objectId: 58105 });
  assert.ok(!done(f, "steal-from-the-fortis-spice-stall"), "Port Roberts' spice stall, also in Varlamore");
  PM.emitCustomEvent("thieving:success", { player, method: "stall", stall: "Spice stall", itemId: item("Spice"), objectId: 51936 });
  assert.ok(done(f, "steal-from-the-fortis-spice-stall"), "the spice stall in Civitas");
  PM.emitCustomEvent("thieving:success", { player, method: "stall", stall: "Fish stall", itemId: item("Raw salmon") });
  assert.ok(done(f, "steal-a-fish"));

  PM.emitCustomEvent("shooting-stars:mined", { player, size: 7 });
  assert.ok(done(f, "mine-a-shooting-star"));
  assert.ok(!done(f, "mine-a-size-8-shooting-star"), "size 7");
  PM.emitCustomEvent("shooting-stars:mined", { player, size: 9 });
  assert.ok(done(f, "mine-a-size-8-shooting-star"), "size 9");

  // Tirannwn, Kandarin and Kourend unlocked, then the deeds there.
  player.setAttribute("league:areas", [21, 7, 4, 20]);
  at(2200, 3200); // Tirannwn (Lletya's woods)
  // The real Cooking: raw rabbit on a fire is a Cooked rabbit (the server's only rabbit recipe).
  const fire = new core.GameObject(core.ObjectIdentifiers.FIRE, new core.Location(2201, 3200, 0), 10, 0, null);
  core.ObjectManager.register(fire, true);
  t.after(() => core.ObjectManager.deregister(fire, true));
  core.RegionManager.loadMapFiles(2200, 3200);
  player.getInventory().resetItems();
  player.getInventory().add(new core.Item(item("Raw rabbit")), true);
  player.getSkillManager().setMaxLevel(core.Skill.COOKING, 99);
  player.getSkillManager().setCurrentLevel(core.Skill.COOKING, 99); // past the rabbit's burn level
  await send(f, { type: "item_on_object", itemId: item("Raw rabbit"), slot: 0, widgetId: 149 << 16, objectId: fire.getId(), x: 2201, y: 3200 }, 10);
  assert.equal(player.getInventory().getAmount(item("Cooked rabbit")), 1, `cooked: ${f.messages}`);
  assert.ok(done(f, "cook-a-rabbit-in-tirannwn"), `cooked in Tirannwn at ${player.getLocation()}`);
  for (let i = 0; i < 25; i++) PM.emitCustomEvent("mining:success", { player, itemId: item("Gold ore") });
  assert.ok(done(f, "mine-25-gold-rocks-in-tirannwn"));
  at(2550, 2910); // the Feldip Hills
  hunt("Spined larupia");
  assert.ok(done(f, "trap-a-spined-larupia-in-the-feldip-hills"), `Kandarin at ${player.getLocation()}`);
  at(1634, 3661); // the Kourend Castle courtyard stalls: Kourend, but not Hosidius
  PM.emitCustomEvent("thieving:success", { player, method: "stall", stall: "Fruit Stall", itemId: item("Golovanova fruit top") });
  assert.ok(!done(f, "steal-a-golovanova-fruit-top"), "the castle courtyard");
  at(1750, 3600); // Hosidius
  PM.emitCustomEvent("thieving:success", { player, method: "stall", stall: "Fruit Stall", itemId: item("Cooking apple") });
  assert.ok(!done(f, "steal-a-golovanova-fruit-top"), "an apple");
  PM.emitCustomEvent("thieving:success", { player, method: "stall", stall: "Fruit Stall", itemId: item("Golovanova fruit top") });
  assert.ok(done(f, "steal-a-golovanova-fruit-top"), `Kourend at ${player.getLocation()}`);
});

test("batch 2: Deadeye and Mystic Vigour, Eagle Eye's and Mystic Might's slots with their scrolls read (PrayerHandler)", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const P = core.PrayerHandler;
  const skills = player.getSkillManager();
  skills.setMaxLevel(core.Skill.PRAYER, 99);
  skills.setCurrentLevel(core.Skill.PRAYER, 99);
  P.activatePrayerPrayerId(player, P.EAGLE_EYE);
  assert.ok(!done(f, "activate-deadeye"), "plain Eagle Eye");
  P.deactivatePrayers(player);
  player.setAttribute(P.DEADEYE_UNLOCKED_ATTRIBUTE, true);
  player.setAttribute(P.MYSTIC_VIGOUR_UNLOCKED_ATTRIBUTE, true);
  P.activatePrayerPrayerId(player, P.EAGLE_EYE);
  assert.ok(done(f, "activate-deadeye"), `Deadeye: ${f.messages}`);
  P.activatePrayerPrayerId(player, P.MYSTIC_MIGHT);
  assert.ok(done(f, "activate-mystic-vigour"), `Mystic Vigour: ${f.messages}`);
});

// ---- named places from subjects' location lines (issue 6108 follow-ups) ---------------------------

test("places from location lines: the Stonecutter Outpost's rocks, Tlati's trees, the Shayzien yews, the Forsaken Tower's magic trees, two sand pits, Land's End's bank chest and Puro-Puro", async (t) => {
  const f = pactsCharacter(t, [1666, 3136, 0], [21, 20, 8, 1]);
  const { player } = f;
  const at = (x, y) => { player.moveTo(new core.Location(x, y, 0)); player.needsPlacement = false; };
  const mined = (name) => PM.emitCustomEvent("mining:success", { player, itemId: item(name) });
  const chopped = (name) => PM.emitCustomEvent("woodcutting:success", { player, logId: item(name), logAmount: 1 });

  // Coal: Civitas is no Stonecutter Outpost; beside its coal rocks (1732,2948, Coal rocks' location line) it is.
  mined("Coal");
  assert.ok(!done(f, "mine-some-coal-from-stonecutter-outpost"), "coal mined in Civitas");
  at(1733, 2948);
  mined("Coal");
  assert.ok(done(f, "mine-some-coal-from-stonecutter-outpost"), `the outpost at ${player.getLocation()}`);
  for (let i = 0; i < 20; i++) mined("Mithril ore");
  assert.ok(done(f, "mine-20-mithril-ore-in-the-stonecutter-outpost"));

  at(1666, 3136);
  chopped("Teak logs");
  assert.ok(!done(f, "chop-a-tree-in-the-tlati-rainforest"), "a teak chopped in Civitas");
  at(1256, 3005); // beside a Tlati Rainforest teak (Teak tree's location line)
  chopped("Teak logs");
  assert.ok(done(f, "chop-a-tree-in-the-tlati-rainforest"));

  at(1486, 3598); // a Shayzien yew
  for (let i = 0; i < 15; i++) chopped("Yew logs");
  assert.ok(done(f, "chop-15-yew-logs-in-shayzien"));
  at(1373, 3819); // a Forsaken Tower magic tree
  chopped("Magic logs");
  assert.ok(done(f, "chop-a-magic-log-at-the-forsaken-tower"));

  at(1520, 3001); // the Sunset Coast's sand pit
  PM.emitCustomEvent("sand-pit:filled", { player });
  assert.ok(done(f, "fill-a-bucket-with-sand-at-the-sunset-coast"));
  at(2667, 3708); // Rellekka's
  for (let i = 0; i < 19; i++) PM.emitCustomEvent("sand-pit:filled", { player });
  assert.ok(!done(f, "fill-up-20-buckets-of-sand-in-rellekka"), "19 buckets");
  PM.emitCustomEvent("sand-pit:filled", { player });
  assert.ok(done(f, "fill-up-20-buckets-of-sand-in-rellekka"));

  // Puro-Puro: its map square, the server's own bounds too (Catching.Hunter's inPuroPuro). The hunt there is
  // the same path as the others; the test can't stand a player inside, as Impetuous Impulses sends back
  // anyone not let in through its entrance.
  const Common = require("../plugins/modes/leaguetasks/Common.LeagueTasks");
  assert.equal(Common.inPlace("puro-puro", 2590, 4320), true);
  assert.equal(Common.inPlace("puro-puro", 2624, 4320), false);
  assert.equal(Common.catalog(6).byId.get("catch-50-implings-in-puro-puro").trigger.place, "puro-puro");

  // Land's End: a Bank chest (Use, as the cache's 19051 there) beside its location line's tile.
  core.RegionManager.loadMapFiles(1513, 3421);
  at(1512, 3421);
  await objectOption(t, f, 19051, "Use", 3);
  assert.ok(done(f, "bank-at-land-s-end"), `the Land's End bank chest: ${f.messages}`);

});

// ---- PR B: condition kinds -----------------------------------------------------------------------

test("ca-boss with monsters: every one of a Wiki group's Combat Achievement monsters finished (all three Dagannoth Kings)", (t) => {
  const f = pactsCharacter(t);
  const Data = require("../plugins/achievements/combatachievements/Data.CombatAchievements");
  const Progress = require("../plugins/achievements/combatachievements/Progress.CombatAchievements");
  const finish = (name) => {
    const monster = [...Data.monsters().values()].find((each) => each.name === name);
    assert.ok(monster?.tasks.length > 0, `CA monster ${name}`);
    for (const task of monster.tasks) Progress.complete(f.player, task.id, { silent: true });
  };
  finish("DK: Prime");
  finish("DK: Rex");
  assert.ok(!done(f, "dagannoth-kings-combat-achievements"), "two of the three kings");
  finish("DK: Supreme");
  assert.ok(done(f, "dagannoth-kings-combat-achievements"), "all three, on the real plugin's completion event");
  finish("Kalphite Queen");
  assert.ok(done(f, "kalphite-queen-combat-achievements"), "a single monster the generator could not word");
});

test("resetOn: five cooked in a row (Cook 5 pieces of food in a row without burning them); a burn starts the count again", async (t) => {
  const f = pactsCharacter(t);
  for (let i = 0; i < 3; i++) {
    f.player.getInventory().resetItems();
    assert.equal(await cookShark(t, f), 1, `the real Cooking: ${f.messages}`);
  }
  PM.emitCustomEvent("cooking:burnt", { player: f.player, itemId: item("Burnt shark") });
  assert.equal((f.player.getAttribute("league:task-progress") ?? {})["successfully-cook-5-pieces-of-food"], undefined, "the burn reset it");
  for (let i = 0; i < 4; i++) {
    f.player.getInventory().resetItems();
    await cookShark(t, f);
  }
  assert.ok(!done(f, "successfully-cook-5-pieces-of-food"), "four since the burn");
  f.player.getInventory().resetItems();
  await cookShark(t, f);
  assert.ok(done(f, "successfully-cook-5-pieces-of-food"), "five in a row");

  // A failed pick of a man-table target (Citizens share it) starts the citizen streak again.
  for (let i = 0; i < 9; i++) PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "man" });
  PM.emitCustomEvent("thieving:failure", { player: f.player, method: "pickpocket", target: "man" });
  for (let i = 0; i < 9; i++) PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "man" });
  assert.ok(!done(f, "successfully-pickpocket-a-citizen-10-times-in-a-row"), "nine since the failure");
  PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "man" });
  assert.ok(done(f, "successfully-pickpocket-a-citizen-10-times-in-a-row"));
});

test("prayer-bonus: worn items reaching a Prayer bonus of 15, then 30, as BonusManager sums them", (t) => {
  const f = pactsCharacter(t);
  const E = core.Equipment;
  const wear = (slot, name) => { f.player.getEquipment().setItem(slot, new core.Item(item(name))); f.player.getEquipment().refreshItems(); };
  wear(E.BODY_SLOT, "Monk's robe top"); // +6
  assert.ok(!done(f, "reach-a-prayer-bonus-of-15"));
  wear(E.LEG_SLOT, "Monk's robe"); // +5
  wear(E.AMULET_SLOT, "Holy symbol"); // +8
  assert.ok(done(f, "reach-a-prayer-bonus-of-15"), `bonus ${f.player.getBonusManager().getOtherBonus()[core.BonusManager.PRAYER]}`);
  assert.ok(!done(f, "reach-a-prayer-bonus-of-30"));
});

test("hit: one hit of 66 with an elemental spell, 150 with the Keris Partisan, through the hit-resolved hook", (t) => {
  const f = pactsCharacter(t);
  const target = npcAt(t, f, "Goblin", 1, 0);
  const land = (damage, spell = null) => PM.emitCombatHitResolved({ attacker: f.player, target, hit: { getTotalDamage: () => damage, getSpell: () => spell } });
  target.setHitpoints(5);
  land(66, core.CombatSpells.WATER_WAVE);
  assert.ok(!done(f, "deal-66-damage-with-an-elemental-spell"), "a 66 roll on 5 hitpoints is a 5 hitsplat");
  // 70 hitpoints with a 60 already queued this tick: a second 66 shows as 10.
  target.setHitpoints(70);
  const queue = target.getCombat().getHitQueue();
  queue.addPendingDamage([new core.HitDamage(60, core.HitMask.RED), new core.HitDamage(66, core.HitMask.RED)]);
  land(66, core.CombatSpells.WATER_WAVE);
  assert.ok(!done(f, "deal-66-damage-with-an-elemental-spell"), "a 66 behind a queued 60 on 70 hitpoints is a 10 hitsplat");
  queue.pendingDamage.length = 0; // the queued hits never land in this test (no tick runs)
  target.setHitpoints(300);
  land(65, core.CombatSpells.FIRE_SURGE);
  assert.ok(!done(f, "deal-66-damage-with-an-elemental-spell"), "65");
  land(70, core.CombatSpells.SARADOMIN_STRIKE);
  assert.ok(!done(f, "deal-66-damage-with-an-elemental-spell"), "a god spell is no elemental one");
  land(66, core.CombatSpells.WATER_WAVE);
  assert.ok(done(f, "deal-66-damage-with-an-elemental-spell"));
  land(160);
  assert.ok(!done(f, "hit-150-with-the-keris-partisan"), "no Keris wielded");
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(25979));
  land(150);
  assert.ok(done(f, "hit-150-with-the-keris-partisan"));
});

// ---- spells and item teleports (issue 6108 follow-ups) -------------------------------------------

test("spells and item teleports: their own events complete their tasks; Degrime through the real spell effect", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });

  emit("spell:teleport-arrival", { name: "moonclan teleport" });
  assert.ok(done(f, "cast-moonclan-teleport"));
  emit("magic:lunar-cast", { name: "spellbook swap" });
  assert.ok(done(f, "cast-spellbook-swap"));
  emit("farming:spell-fertilized", { spell: "cure plant" });
  assert.ok(!done(f, "cast-fertile-soil"), "another farming spell");
  emit("farming:spell-fertilized", { spell: "fertile soil" });
  assert.ok(done(f, "cast-fertile-soil"));

  // Degrime: 25 herbs at once is not 26.
  const { ArceuusUtilities } = require("../dist/game/content/combat/magic/ArceuusUtilities");
  const skills = player.getSkillManager();
  skills.setMaxLevel(core.Skill.HERBLORE, 99);
  skills.setCurrentLevel(core.Skill.HERBLORE, 99);
  const grimy = (n) => { player.getInventory().resetItems(); player.getInventory().add(new core.Item(item("Grimy guam leaf"), n), true); };
  grimy(25);
  for (let i = 0; i < 25; i++) player.getInventory().setItem(i, new core.Item(item("Grimy guam leaf"), 1));
  ArceuusUtilities.degrime(player);
  assert.ok(!done(f, "cast-degrime-spell-full-clean"), "25 herbs");
  for (let i = 0; i < 26; i++) player.getInventory().setItem(i, new core.Item(item("Grimy guam leaf"), 1));
  ArceuusUtilities.degrime(player);
  assert.equal(player.getInventory().getAmount(item("Guam leaf")), 26, "the real Degrime cleaned them");
  assert.ok(done(f, "cast-degrime-spell-full-clean"));

  emit("xerics-talisman:teleported", { destination: "glade" });
  assert.ok(!done(f, "teleport-to-xeric-s-honour"), "another destination");
  emit("xerics-talisman:teleported", { destination: "honour" });
  assert.ok(done(f, "teleport-to-xeric-s-honour"));
  emit("cam-torum:arrived");
  assert.ok(done(f, "teleport-to-cam-torum-using-a-calcified-moth"));
  emit("giantsoul-amulet:teleported", { lair: "obor" });
  assert.ok(!done(f, "teleport-with-a-giantsoul-amulet"), "Obor's lair");
  emit("giantsoul-amulet:teleported", { lair: "branda and eldric" });
  assert.ok(done(f, "teleport-with-a-giantsoul-amulet"));
  emit("basalt:teleported", { itemId: item("Stony basalt") });
  assert.ok(!done(f, "use-some-icy-basalt-to-teleport-to-weiss"), "stony basalt");
  emit("basalt:teleported", { itemId: item("Icy basalt") });
  assert.ok(done(f, "use-some-icy-basalt-to-teleport-to-weiss"));

  emit("runecrafting:success", { runeId: item("Mist rune"), rolls: 9, combination: true, amountPerEssence: 0, bound: 4, runeAmount: 244, extractRunes: 240 });
  assert.ok(!done(f, "craft-200-essence-into-runes"), "a runic extract's runes are not essence");
  for (const [rune, essence] of [["Air rune", 150], ["Mist rune", 50]]) emit("runecrafting:success", { runeId: item(rune), rolls: essence, amountPerEssence: 1 });
  assert.ok(done(f, "craft-any-combination-rune"), "a mist rune");
  assert.ok(done(f, "craft-200-essence-into-runes"), "200 essence, whatever the rune");
  assert.ok(!done(f, "craft-2500-essence-into-runes"));
  // sunfire-and-aether-runes.test.cjs pins these fields as a real craft sends them.
  emit("runecrafting:success", { runeId: item("Aether rune"), rolls: 200, combination: true, amountPerEssence: 0, bound: 99, runeAmount: 2499, extractRunes: 2400 });
  assert.ok(!done(f, "craft-100-aether-runes"), "99 bound; an extract's runes are not counted, as for every rune");
  emit("runecrafting:success", { runeId: item("Aether rune"), rolls: 4800, combination: true, amountPerEssence: 0, bound: 2400, runeAmount: 2400, extractRunes: 0 });
  assert.ok(done(f, "craft-100-aether-runes"));
  assert.ok(!done(f, "craft-2500-essence-into-runes"), "aether runes do not work for it (Wiki)");
  emit("runecrafting:success", { runeId: item("Sunfire rune"), rolls: 2300, amountPerEssence: 3, runeAmount: 6900 });
  assert.ok(done(f, "craft-2500-essence-into-runes"), "200 before, and 2,300 into sunfire runes");
  // "any type of combination rune (including sunfire runes)"; "Aether runes are combination runes" (Wiki).
  for (const [rune, fields] of [["Aether rune", { combination: true, amountPerEssence: 0, bound: 1, extractRunes: 0 }], ["Sunfire rune", { amountPerEssence: 1 }]]) {
    const g = pactsCharacter(t);
    PM.emitCustomEvent("runecrafting:success", { player: g.player, runeId: item("Fire rune"), rolls: 1, amountPerEssence: 1, runeAmount: 1 });
    assert.ok(!done(g, "craft-any-combination-rune"), "a fire rune");
    PM.emitCustomEvent("runecrafting:success", { player: g.player, runeId: item(rune), rolls: 1, runeAmount: 1, ...fields });
    assert.ok(done(g, "craft-any-combination-rune"), rune);
  }

  emit("skills:produced", { itemId: item("Pat of butter"), amount: 1, kind: "churn" });
  assert.ok(done(f, "churn-some-butter"));
  emit("crystal-singing:sung", { itemId: item("Crystal bow"), amount: 1 });
  assert.ok(!done(f, "craft-a-piece-of-crystal-armour"), "a bow is no armour");
  emit("crystal-singing:sung", { itemId: item("Crystal legs"), amount: 1 });
  assert.ok(done(f, "craft-a-piece-of-crystal-armour"));

  // Inside the Mage Arena (Spells.MageArena.js's box) a god spell is no task; outside it is.
  const civitas = player.getLocation();
  player.setAttribute("league:areas", [21, 11]); // the Wilderness unlocked, or the area rules send the player back
  player.setLocation(new core.Location(3105, 3934, 0));
  assert.equal(player.getLocation().getX(), 3105, "in the Mage Arena");
  emit("magic:cast-committed", { spell: core.CombatSpells.CLAWS_OF_GUTHIX });
  assert.ok(!done(f, "cast-claws-of-guthix"), "cast inside the arena");
  player.setLocation(civitas);
  for (const [spell, id] of [["CLAWS_OF_GUTHIX", "cast-claws-of-guthix"], ["FLAMES_OF_ZAMORAK", "cast-flames-of-zamorak"], ["SARADOMIN_STRIKE", "cast-saradomin-strike"]]) {
    emit("magic:cast-committed", { spell: core.CombatSpells[spell] });
    assert.ok(done(f, id), spell);
  }
});

test("deed: the teleport anchoring scroll absorbed through its real Read and Yes, not on opening it (Use a teleport anchoring scroll)", async (t) => {
  const f = pactsCharacter(t);
  f.player.getInventory().add(new core.Item(item("Teleport anchoring scroll")), true);
  await inventoryOption(f, "Teleport anchoring scroll", "Read", 1, 3);
  assert.ok(!done(f, "use-a-teleport-anchoring-scroll"), "the question is open, nothing absorbed yet");
  const manager = f.player.getDialogueManager();
  for (let i = 0; i < 3 && manager.getCurrent()?.constructor?.name !== "OptionDialogue"; i++) manager.advance();
  manager.getCurrent().execute(1);
  assert.equal(f.player.getInventory().getAmount(item("Teleport anchoring scroll")), 0, "the scroll is used up");
  assert.ok(done(f, "use-a-teleport-anchoring-scroll"), f.messages.join(" | "));
});

// ---- deeds reported by their content: Varlamore and Kourend (issue 6108 follow-ups) -------------

test("Varlamore and Kourend deeds: Colosseum waves, Mixology buys, Stealing Valuables, the library, the Chambers of Xeric, deep delves", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });

  emit("colosseum:wave-completed", { wave: 1 });
  assert.ok(done(f, "complete-wave-1-of-fortis-colosseum"));
  emit("colosseum:wave-completed", { wave: 11 });
  assert.ok(!done(f, "complete-wave-12-of-fortis-colosseum"), "wave 11");
  emit("colosseum:wave-completed", { wave: 12 });
  assert.ok(done(f, "complete-wave-12-of-fortis-colosseum"));

  emit("omnishop:purchase", { shop: "mixology_rewards", itemId: 29996 });
  assert.ok(done(f, "purchase-the-reagents-pouch"));
  assert.ok(!done(f, "purchase-the-chugging-barrel"));
  emit("omnishop:purchase", { shop: "mixology_rewards", itemId: 30000 });
  assert.ok(done(f, "purchase-the-chugging-barrel"));

  emit("house-robbery:stole", { amount: 14 }); // a shiny object
  emit("house-robbery:stole", { amount: 10 });
  assert.ok(!done(f, "steal-25-valuables"), "24 valuables");
  emit("house-robbery:stole", { amount: 1 });
  assert.ok(done(f, "steal-25-valuables"), "25");
  emit("thieving:looted", { method: "pickpocket", target: "wealthy citizen", loot: [{ id: 995, amount: 85 }] });
  assert.ok(!done(f, "steal-a-house-key"), "coins");
  emit("thieving:looted", { method: "pickpocket", target: "wealthy citizen", loot: [{ id: 29325, amount: 1 }] });
  assert.ok(done(f, "steal-a-house-key"));
  emit("house-robbery:informed", { npcId: 13318 });
  assert.ok(done(f, "pay-an-urchin-for-information"));

  for (let i = 0; i < 10; i++) emit("arceuus-library:book-handed-in");
  assert.ok(done(f, "turn-in-1-library-book") && done(f, "turn-in-10-library-books") && !done(f, "turn-in-50-library-books"));

  emit("combat-achievements:kill", { monster: "CM: Chambers of Xeric", count: 7 });
  assert.ok(done(f, "1-chambers-of-xeric"), "a Challenge Mode completion counts once");
  emit("doom:delve-defeated", { level: 7 });
  assert.ok(!done(f, "complete-1-deep-delve"), "delve level 7");
  emit("doom:delve-defeated", { level: 9 });
  assert.ok(done(f, "complete-1-deep-delve"), "level 8 or above");
});

// ---- deeds reported by their content: Asgarnia, Kandarin and Fremennik (issue 6108 follow-ups) ---

test("Asgarnia, Kandarin and Fremennik deeds through their plugins: lockbox, glory, dusty key, Blast Furnace, Trawler, Barbarian Assault, kegs, shot put, Gnomeball", async (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const inventory = player.getInventory();

  // Camdozaal: the real Open on an Ornate lockbox (a Simple one is no task). Two items carry each name; the
  // lockboxes are their gamevals.
  const open = async (gameval) => {
    const id = core.CacheDefinitions.getObjId(gameval);
    inventory.add(new core.Item(id), true);
    await send(f, { type: "inventory_action", slot: inventory.getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Open", optionIndex: 1 }, 4);
    return inventory.getAmount(id);
  };
  assert.equal(await open("camdozaal_vault_chest_low"), 0, `the real simple lockbox opens: ${f.messages}`);
  assert.ok(!done(f, "open-an-ornate-lockbox"), "a simple lockbox");
  assert.equal(await open("camdozaal_vault_chest_high"), 0, `the real ornate lockbox opens: ${f.messages}`);
  assert.ok(done(f, "open-an-ornate-lockbox"));
  inventory.resetItems().refreshItems();

  // The Heroes' Guild: an uncharged glory used on the Fountain of Heroes.
  const fountain = core.ObjectIdentifiers.FOUNTAIN_OF_HEROES;
  const heroes = require("../plugins/quests/QuestRuntime").questNamed("Heroes' Quest"); // the fountain's requirement
  heroes.setStage(player, heroes.completionValue);
  const at = player.getLocation();
  const object = new core.GameObject(fountain, new core.Location(at.getX() + 1, at.getY(), at.getZ()), 10, 0, null);
  core.ObjectManager.register(object, true);
  t.after(() => { try { core.ObjectManager.deregister(object, true); } catch { /* gone */ } });
  const { AMULET_OF_GLORY: glory, AMULET_OF_GLORY_4_: glory4 } = core.ItemIdentifiers;
  inventory.add(new core.Item(glory), true);
  await send(f, { type: "item_on_object", itemId: glory, slot: inventory.getSlotForItemId(glory), widgetId: 149 << 16, objectId: fountain, x: at.getX() + 1, y: at.getY() }, 6);
  assert.equal(inventory.getAmount(glory4), 1, `the real fountain charges it: ${f.messages}`);
  assert.ok(done(f, "charge-an-amulet-of-glory-in-the-heroes-guild"));
  core.ObjectManager.deregister(object, true);
  inventory.resetItems().refreshItems();

  // The Blast Furnace dispenser: bars taken count by their metal, summed.
  const Furnace = require("../plugins/minigames/blastfurnace/Furnace.BlastFurnace")._test;
  const mithril = item("Mithril bar");
  Furnace.stateOf(player).bars[mithril] = 100;
  for (let i = 0; i < 4; i++) {
    Furnace.take(player, mithril, 25);
    assert.equal(inventory.getAmount(mithril), 25, `the real dispenser hands over 25: ${f.messages}`);
    if (i < 3) assert.ok(!done(f, "blast-furnace-100-mithril-bars"), `${(i + 1) * 25} bars`);
    inventory.resetItems().refreshItems();
  }
  assert.ok(done(f, "blast-furnace-100-mithril-bars") && !done(f, "blast-furnace-100-runite-bars"));

  // The Fishing Trawler: a trip back in port.
  require("../plugins/minigames/fishingtrawler/Sea.FishingTrawler").dock({ contribution: new Map() }, [player]);
  assert.ok(done(f, "complete-a-fishing-trawler-game"));

  // Barbarian Assault: the upgrade to level 5 in a role (4 is no task).
  const Points = require("../plugins/minigames/barbarianassault/Points.BarbarianAssault");
  Points.setLevel(player, "collector", 3);
  Points.setPoints(player, "collector", 5000);
  assert.ok(Points.upgradeRole(player, "collector"));
  assert.ok(!done(f, "reach-level-5-in-any-barbarian-assault-role"), "level 4");
  assert.ok(Points.upgradeRole(player, "collector"));
  assert.ok(done(f, "reach-level-5-in-any-barbarian-assault-role"));

  // The Warriors' Guild: kegs picked up one by one in Jimmy's room, the fifth completes.
  const Kegs = require("../plugins/areas/warriors-guild/Kegs.WarriorsGuild")._test;
  player.setAttribute("league:areas", [21, 3, 4, 8]); // Varlamore and Asgarnia
  player.setLocation(new core.Location(2865, 3540, 1));
  for (const [index, keg] of [15669, 15670, 15671, 15672, 15673].entries()) {
    if (index === 4) assert.ok(!done(f, "balance-5-barrels-on-your-head"), "four kegs");
    Kegs.pickUpKeg({ player, objectId: keg });
    ticks(f, 3);
  }
  assert.ok(done(f, "balance-5-barrels-on-your-head"), `five kegs: ${f.messages}`);

  // The shot put: a landed throw of 12 yards or more (11 is no task).
  const ShotPut = require("../plugins/areas/warriors-guild/ShotPut.WarriorsGuild")._test;
  const lane = ShotPut.lanes()[0];
  ShotPut.landShot(player, lane, 11, 100, player.getLocation());
  assert.ok(!done(f, "throw-a-shot-put-12-yards"), "11 yards");
  ShotPut.landShot(player, lane, 12, 100, player.getLocation());
  assert.ok(done(f, "throw-a-shot-put-12-yards"));

  // Gnomeball: a goal.
  require("../plugins/minigames/gnomeball/Pitch.GnomeBall").scoreGoal(player, { goals: 0 });
  assert.ok(done(f, "score-a-goal-in-gnomeball"));
});

test("deed: the dusty key's gate opened through the real door (Unlock a gate in Taverley Dungeon using the Dusty Key)", async (t) => {
  core.RegionManager.loadMapFiles(2923, 9803);
  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [21, 3]); // Varlamore and Asgarnia
  f.player.moveTo(new core.Location(2923, 9803, 0)); // beside the gate
  f.player.needsPlacement = false;
  await objectOption(t, f, core.ObjectIdentifiers.GATE_57, "Open", 4);
  assert.ok(!done(f, "unlock-a-gate-in-taverley-dungeon"), `no key: ${f.messages}`);
  f.player.getInventory().add(new core.Item(core.ItemIdentifiers.DUSTY_KEY), true);
  await objectOption(t, f, core.ObjectIdentifiers.GATE_57, "Open", 4);
  assert.ok(done(f, "unlock-a-gate-in-taverley-dungeon"), f.messages.join(" | "));
});

test("Barbarian Gathering: a shark caught with bare hands is a barehanded one (Barehand Catch a Shark); a harpoon's is not", (t) => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  const tool = Fishing.TOOLS.SHARK_HARPOON;
  const shark = tool.fish.find((fish) => fish.id === item("Raw shark"));
  t.mock.method(Math, "random", () => 0.99); // no big shark in place of the raw one
  const fisher = () => {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:relics", { 0: 2 }); // Demonic Pacts' Barbarian Gathering
    f.player.getSkillManager().setMaxLevel(core.Skill.FISHING, 99);
    f.player.getSkillManager().setCurrentLevel(core.Skill.FISHING, 99);
    return f;
  };
  const harpooned = fisher();
  harpooned.player.getInventory().add(new core.Item(item("Harpoon")), true);
  Fishing.landCatch(harpooned.player, tool, Fishing.hasToolRequirements(harpooned.player, tool), [shark]);
  assert.equal(harpooned.player.getInventory().getAmount(item("Raw shark")), 1, "a harpooned shark");
  assert.ok(!done(harpooned, "barehand-catch-a-shark"), "a harpoon is no bare hand");
  const bare = fisher();
  const hands = Fishing.hasToolRequirements(bare.player, tool);
  assert.equal(hands?.barehand, true, "no harpoon: the relic's bare hands");
  Fishing.landCatch(bare.player, tool, hands, [shark]);
  assert.equal(bare.player.getInventory().getAmount(item("Raw shark")), 1, `caught by hand: ${bare.messages}`);
  assert.ok(done(bare, "barehand-catch-a-shark"), "Barehand Catch a Shark");
});

test("Barbarian Gathering: only a harpoon spot's hand catch is barehanded; a netted shrimp leaves Otto's harpoon lesson open, a tuna finishes it", (t) => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  t.mock.method(Math, "random", () => 0.99); // no big fish
  const TASKED = 1, DONE = 2;
  const fisher = () => {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:relics", { 0: 2 }); // Barbarian Gathering
    f.player.setAttribute("barbarian-training", { harpoon: TASKED }); // Otto asked about harpoons
    for (const skill of [core.Skill.FISHING, core.Skill.STRENGTH]) {
      f.player.getSkillManager().setMaxLevel(skill, 99);
      f.player.getSkillManager().setCurrentLevel(skill, 99);
    }
    return f;
  };
  const lesson = (f) => f.player.getAttribute("barbarian-training")?.harpoon;
  const netted = fisher();
  const net = Fishing.TOOLS.NET;
  const hands = Fishing.hasToolRequirements(netted.player, net);
  assert.equal(hands?.barehand, false, "a net spot's hands are not barehanded");
  Fishing.landCatch(netted.player, net, hands, [net.fish.find((fish) => fish.id === item("Raw shrimps"))]);
  assert.equal(netted.player.getInventory().getAmount(item("Raw shrimps")), 1, "the shrimp is caught");
  assert.equal(lesson(netted), TASKED, "a shrimp is no harpoon lesson");
  const harpooned = fisher();
  const harpoon = Fishing.TOOLS.HARPOON;
  const tunaHands = Fishing.hasToolRequirements(harpooned.player, harpoon);
  assert.equal(tunaHands?.barehand, true, "a harpoon spot's hands are barehanded");
  Fishing.landCatch(harpooned.player, harpoon, tunaHands, [harpoon.fish.find((fish) => fish.id === item("Raw tuna"))]);
  assert.equal(lesson(harpooned), DONE, "a barehanded tuna finishes the lesson (Wiki: relic holders can)");
});

test("Asgarnia, Kandarin and Fremennik deeds through their events: minnows, Castle Wars, the dusty key, the pyre ship, barehanded sharks", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  for (let i = 0; i < 24; i++) emit("minnows:traded", { amount: 40 });
  assert.ok(!done(f, "trade-in-1000-minnows"), "960 minnows");
  emit("minnows:traded", { amount: 40 });
  assert.ok(done(f, "trade-in-1000-minnows"));
  emit("castlewars:player-result", { result: "loss" });
  emit("castlewars:player-result", { result: "tie" });
  assert.ok(!done(f, "win-a-game-of-castle-wars"));
  emit("castlewars:player-result", { result: "win" });
  assert.ok(done(f, "win-a-game-of-castle-wars"));
  emit("taverley-dungeon:key-door", { key: "JAIL_KEY" });
  assert.ok(!done(f, "unlock-a-gate-in-taverley-dungeon"), "the jail door");
  emit("taverley-dungeon:key-door", { key: "DUSTY_KEY" });
  assert.ok(done(f, "unlock-a-gate-in-taverley-dungeon"));
  emit("barbarian-pyre:lit", { logsId: item("Logs") });
  assert.ok(done(f, "light-a-pyre-ship"));
  emit("fishing:success", { skill: core.Skill.FISHING, itemId: item("Raw shark"), barehand: false });
  assert.ok(!done(f, "barehand-catch-a-shark"), "a harpooned shark");
  emit("fishing:success", { skill: core.Skill.FISHING, itemId: item("Raw tuna"), barehand: true });
  assert.ok(!done(f, "barehand-catch-a-shark"), "a barehanded tuna");
  emit("fishing:success", { skill: core.Skill.FISHING, itemId: item("Raw shark"), barehand: true });
  assert.ok(done(f, "barehand-catch-a-shark"));
});

// ---- deeds reported by their content: Morytania, the Desert and Tirannwn (issue 6108 follow-ups) --

test("Desert and Morytania deeds through their plugins: sq'irks, Osman's juice, Simon's pyramid tops, the Necropolis obelisk", async (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const inventory = player.getInventory();
  player.setAttribute("league:areas", [21, 6]); // Varlamore and the Desert
  const skills = player.getSkillManager();
  skills.setMaxLevel(core.Skill.THIEVING, 99);
  skills.setCurrentLevel(core.Skill.THIEVING, 99);

  // The Sorceress's Garden: the real Pick-Fruit on the winter tree counts for winter only (a pick sends the player
  // into the central garden, so the other seasons go through the event).
  const start = player.getLocation().clone();
  await objectOption(t, f, 13407, "Pick-Fruit");
  assert.equal(inventory.getAmount(item("Winter sq'irk")), 1, `the real tree gives the fruit: ${f.messages}`);
  player.moveTo(start);
  player.needsPlacement = false;
  ticks(f, 2);
  assert.ok(done(f, "pick-a-winter-sq-irk") && !done(f, "pick-a-spring-sq-irk"));
  PM.emitCustomEvent("sorceress-garden:picked", { player, season: "spring" });
  assert.ok(done(f, "pick-a-spring-sq-irk") && !done(f, "pick-a-autumn-sq-irk"));

  // Osman: Talk-to with a winter sq'irkjuice hands it in.
  inventory.resetItems().refreshItems();
  inventory.add(new core.Item(item("Winter sq'irkjuice")), true);
  const { npc, clickType } = npcBeside(t, f, "Osman", "talk-to");
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType }, 4);
  assert.equal(inventory.getAmount(item("Winter sq'irkjuice")), 0, `the real Osman takes it: ${f.messages}`);
  assert.ok(done(f, "turn-in-a-winter-sq-irkjuice-to-osman"));
  core.World.getNpcs().remove(npc);
  player.getDialogueManager().reset();

  // Simon Templeton: the pyramid tops he buys (none carried is no sale).
  const Simon = require("../plugins/minigames/pyramidplunder/Simon.PyramidPlunder")._test;
  Simon.sellTops({ player });
  assert.ok(!done(f, "turn-in-a-pyramid-top-to-simon-templeton"), "no tops");
  const top = core.CacheDefinitions.getObjId("agility_pyramid_gold_pyramid");
  inventory.add(new core.Item(top), true);
  Simon.sellTops({ player });
  assert.equal(inventory.getAmount(top), 0, "the real sale takes it");
  assert.ok(done(f, "turn-in-a-pyramid-top-to-simon-templeton"));

  // The Necropolis obelisk: Commune with a Pharaoh's sceptre in the pack (without one, nothing).
  const obelisk = require("../plugins/items/pharaohssceptre/Common.PharaohsSceptre").ids.locs.obelisk;
  await objectOption(t, f, obelisk, "Commune", 4);
  assert.ok(!done(f, "commune-a-pharoah-s-sceptre-to-the-necropolis"), "no sceptre");
  inventory.add(new core.Item(core.CacheDefinitions.getObjId("pharaohs_sceptre")), true); // two items share the name
  await objectOption(t, f, obelisk, "Commune", 4);
  assert.ok(done(f, "commune-a-pharoah-s-sceptre-to-the-necropolis"), f.messages.join(" | "));
});

test("Morytania deeds through their events: the Taxidermist, bark runescrolls, Shades pyres, sacred eels, Andras", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  emit("taxidermist:stuffed", { itemId: 1 });
  assert.ok(done(f, "have-the-taxidermist-stuff-something-for-you"));
  emit("runecrafting:bark-learnt", { kind: "swampbark" });
  assert.ok(done(f, "learn-how-to-make-swampbark") && !done(f, "learn-how-to-make-bloodbark"));
  emit("runecrafting:bark-learnt", { kind: "bloodbark" });
  assert.ok(done(f, "learn-how-to-make-bloodbark"));
  for (let i = 0; i < 19; i++) emit("shades-of-mortton:cremated", { remains: 1, wood: 1, reward: null });
  assert.ok(!done(f, "burn-20-pyre-logs"), "19 pyres");
  emit("shades-of-mortton:cremated", { remains: 1, wood: 1, reward: null });
  assert.ok(done(f, "burn-20-pyre-logs"));
  for (let i = 0; i < 50; i++) emit("cooking:sacred-eel-dissected", { itemId: 1, scales: 3 });
  assert.ok(done(f, "dissect-50-sacred-eels") && !done(f, "dissect-250-sacred-eels"));
  emit("ferries:andras-permanent-access");
  assert.ok(done(f, "unlock-permanent-boat-travel-with-andras"));
  // Osman's 50 summer juices add up over hand-ins; winter glasses don't count toward them.
  emit("sorceress-garden:juice-handed-in", { season: "winter", amount: 1 });
  for (let i = 0; i < 49; i++) emit("sorceress-garden:juice-handed-in", { season: "summer", amount: 1 });
  assert.ok(!done(f, "turn-in-50-summer-sq-irkjuices-to-osman"), "49 summer and a winter");
  emit("sorceress-garden:juice-handed-in", { season: "summer", amount: 1 });
  assert.ok(done(f, "turn-in-50-summer-sq-irkjuices-to-osman"));
});

// ---- deeds reported by their content: the player-owned house and the Chaos Temple (issue 6108 follow-ups) ----

test("house deeds: furniture by its buildable through the real build, and the house's own events", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const House = require("../plugins/skills/construction/House.Construction");
  const Data = require("../plugins/skills/construction/Data.Construction");
  const build = (key) => House.completeFurniture(player, { setFurniture() {} }, { hotspotKey: "TEST" }, Data.BUILDABLE_BY_KEY.get(key), new Map());
  build("OAK_ALTAR");
  assert.ok(!done(f, "build-a-gilded-altar"), "an oak altar");
  for (const [key, id] of [["OAK_LARDER", "build-an-oak-larder"], ["MAHOGANY_PORTAL_FRAME", "build-a-mahogany-portal"], ["GILDED_ALTAR", "build-a-gilded-altar"],
    ["DEMONIC_THRONE", "build-a-demonic-throne"], ["LUMBRIDGE_LANDSCAPE", "hang-a-painting-of-a-watermill"]]) {
    build(key);
    assert.ok(done(f, id), key);
  }
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  // Daddy's Home's free house, through House's real "construction:grant-house", counts as bought.
  const grant = { player, granted: false };
  PM.emitCustomEvent("construction:grant-house", grant);
  assert.equal(grant.granted, true, "a first house");
  assert.ok(done(f, "purchase-a-player-owned-house"));
  emit("poh:entered", { location: player.getLocation() });
  assert.ok(done(f, "enter-your-player-owned-house"));
  emit("construction:room-built", { room: "PARLOUR" });
  assert.ok(done(f, "build-a-room-in-your-player-owned-house"));
  emit("construction:house-redecorated", { style: "Fancy stone" });
  assert.ok(done(f, "redecorate-your-player-owned-house"));
  emit("construction:house-moved", { location: "Yanille" });
  assert.ok(done(f, "move-your-house-to-yanille") && !done(f, "move-your-house-to-prifddinas"));
  emit("construction:house-moved", { location: "Prifddinas" });
  assert.ok(done(f, "move-your-house-to-prifddinas"));
  emit("construction:ranging-hit", { game: "darts", score: 5 });
  assert.ok(!done(f, "land-a-hoop-on-a-stick"), "a dart");
  emit("construction:ranging-hit", { game: "hoop", score: 5 });
  assert.ok(done(f, "land-a-hoop-on-a-stick"));
  const dagannoth = item("Dagannoth bones");
  emit("bone-altars:offered", { itemId: dagannoth, site: "GILDED_ALTAR", burners: 1 });
  emit("bone-altars:offered", { itemId: dagannoth, site: "MARBLE_ALTAR", burners: 2 });
  emit("bone-altars:offered", { itemId: item("Bones"), site: "GILDED_ALTAR", burners: 2 });
  assert.ok(!done(f, "sacrifice-a-dagannoth-bone-on-a-gilded-altar"), "one burner; a marble altar; plain bones");
  emit("bone-altars:offered", { itemId: dagannoth, site: "GILDED_ALTAR", burners: 2 });
  assert.ok(done(f, "sacrifice-a-dagannoth-bone-on-a-gilded-altar"));
});

test("deed: bones used on the real Chaos Temple altar (Sacrifice some Bones / Dragon Bones at the Western Chaos Temple)", async (t) => {
  core.RegionManager.loadMapFiles(2947, 3820);
  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [21, 11]); // Varlamore and the Wilderness
  f.player.moveTo(new core.Location(2948, 3820, 0));
  f.player.needsPlacement = false;
  const altarId = core.CacheDefinitions.getLocId("chaosaltar");
  const altar = new core.GameObject(altarId, new core.Location(2947, 3820, 0), 10, 0, null);
  core.ObjectManager.register(altar, true);
  t.after(() => { try { core.ObjectManager.deregister(altar, true); } catch { /* gone */ } });
  const inventory = f.player.getInventory();
  const use = async (name) => {
    inventory.add(new core.Item(item(name)), true);
    await send(f, { type: "item_on_object", itemId: item(name), slot: inventory.getSlotForItemId(item(name)), widgetId: 149 << 16, objectId: altarId, x: 2947, y: 3820 }, 4);
  };
  await use("Big bones");
  assert.ok(!done(f, "sacrifice-some-bones-at-the-chaos-temple"), `big bones: ${f.messages}`);
  await use("Bones");
  assert.ok(done(f, "sacrifice-some-bones-at-the-chaos-temple"), f.messages.join(" | "));
  assert.ok(!done(f, "sacrifice-some-dragon-bones-at-the-chaos-temple"));
  await use("Dragon bones");
  assert.ok(done(f, "sacrifice-some-dragon-bones-at-the-chaos-temple"));
});

// ---- deeds reported by their content: General (issue 6108 follow-ups) ----

test("General deeds through their events: Slayer, random events, Jacky Jester, Death's Coffer, hides, the Font, potions, smithing, silver", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  emit("slayer:on-task-kill", { npcName: "Greater abyssal demon" });
  assert.ok(!done(f, "slay-an-abyssal-demon"), "a greater abyssal demon");
  emit("slayer:on-task-kill", { npcName: "Abyssal demon" });
  assert.ok(done(f, "slay-an-abyssal-demon"));
  for (let i = 0; i < 247; i++) emit("slayer:on-task-kill", { npcName: "Cow" });
  assert.ok(!done(f, "slay-250-creatures"), "249 on task");
  emit("slayer:on-task-kill", { npcName: "Cow" });
  assert.ok(done(f, "slay-250-creatures"));
  for (const [event, id] of [["random-events:jekyll-traded", "trade-a-herb-with-jekyll"], ["random-events:sandwich-lady-cross", "upset-the-sandwich-lady"],
    ["construction:jester-won", "beat-jacky-jester"], ["deaths-office:coffer-sacrificed", "sacrifice-something-to-death-s-coffer"],
    ["scaly-dragonhide:scraped", "scrape-some-blue-dragonhide"], ["abyssal-sire:font-consumed", "offer-an-unsired-to-the-font-of-consumption"],
    ["herblore:extra-dose", "make-a-4-dose-potion"], ["farming:protected", "protect-your-crops"]]) {
    emit(event, {});
    assert.ok(done(f, id), event);
  }
  emit("random-events:completed", { event: "maze" });
  assert.ok(!done(f, "complete-the-postie-pete-random-event"), "the maze");
  emit("random-events:completed", { event: "eviltwin" });
  assert.ok(done(f, "complete-the-postie-pete-random-event"));
  emit("smithing:success", { metal: "adamantite", itemId: 1 });
  assert.ok(!done(f, "smith-a-rune-item"), "adamant");
  // Demonic Pacts' row: rune dart tips, arrowtips, nails, bolts (unf) and javelin tips don't count.
  for (const label of ["Dart tips", "Arrowtips", "Nails", "Bolts", "Javelin tips"]) emit("smithing:success", { metal: "runite", label, itemId: 1 });
  assert.ok(!done(f, "smith-a-rune-item"), "rune ammunition and nails");
  emit("smithing:success", { metal: "runite", label: "Platebody", itemId: 1 });
  assert.ok(done(f, "smith-a-rune-item"));
  // Raging Echoes' row: "Rune nails do not work" (and nothing else is excluded there).
  const echoes = pactsCharacter(t);
  echoes.player.setAttribute("league:type", 5);
  const echo = (payload) => PM.emitCustomEvent("smithing:success", { player: echoes.player, ...payload });
  echo({ metal: "runite", label: "Nails", itemId: 1 });
  assert.ok(!done(echoes, "smith-a-rune-item"), "rune nails in Raging Echoes");
  echo({ metal: "runite", label: "Dart tips", itemId: 1 });
  assert.ok(done(echoes, "smith-a-rune-item"), "dart tips count there");
  for (let i = 0; i < 19; i++) emit("crafting:made", { bar: "Silver bar", itemId: 1 });
  emit("crafting:made", { bar: "Gold bar", itemId: 1 });
  assert.ok(!done(f, "craft-20-silver-items"), "19 silver and a gold");
  emit("crafting:made", { bar: "Silver bar", itemId: 1 });
  assert.ok(done(f, "craft-20-silver-items"));
  emit("firemaking:success", { skill: core.Skill.FIREMAKING, itemId: item("Logs") });
  assert.ok(!done(f, "burn-some-coloured-logs"), "plain logs");
  emit("firemaking:success", { skill: core.Skill.FIREMAKING, itemId: item("Purple logs") });
  assert.ok(done(f, "burn-some-coloured-logs"));
});

// ---- deeds reported by their content: Forestry (issue 6108 follow-ups) ----

test("Forestry deeds through their events: roots, entlings, the leprechaun, and each event completed by its kind", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  emit("forestry:root-chopped", { kind: "roots" });
  assert.ok(done(f, "chop-some-rising-roots"));
  emit("forestry:entling-pruned");
  assert.ok(done(f, "give-an-entling-a-haircut"));
  emit("forestry:leprechaun-banked");
  assert.ok(done(f, "have-a-leprechaun-send-something-to-the-bank"));
  emit("forestry:event-completed", { event: "flowering" });
  assert.ok(done(f, "complete-the-flowering-bush-event") && !done(f, "complete-the-ritual-forestry-event"));
  for (const [kind, id] of [["pheasant", "complete-the-pheasant-forestry-event"], ["ritual", "complete-the-ritual-forestry-event"], ["sapling", "complete-the-struggling-sapling-event"]]) {
    emit("forestry:event-completed", { event: kind });
    assert.ok(done(f, id), kind);
  }
});

// ---- deeds reported by their content: Varlamore (issue 6108 follow-ups) ----

test("Varlamore deeds through their events: quetzals, deposits, the spool, the moth, Achilka, the crab, the Cam Torum beard", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  emit("quetzals:flown", { site: "Civitas illa Fortis" });
  assert.ok(done(f, "travel-using-the-quetzal-transport-system"));
  emit("quetzals:site-built", { site: "Cam Torum", all: false });
  assert.ok(done(f, "build-a-quetzal-landing-site") && !done(f, "build-all-quetzal-landing-sites"));
  emit("quetzals:site-built", { site: "Salvager Overlook", all: true });
  assert.ok(done(f, "build-all-quetzal-landing-sites"));
  for (let i = 0; i < 9; i++) emit("smithing:calcified-crushed", { itemId: 1 });
  assert.ok(!done(f, "break-down-10-calcified-deposits"), "nine");
  emit("smithing:calcified-crushed", { itemId: 1 });
  assert.ok(done(f, "break-down-10-calcified-deposits"));
  emit("fletching:spool-filled", { added: 9999, stored: 9999 });
  assert.ok(done(f, "store-some-bowstrings-inside-a-bowstring-spool") && !done(f, "store-10k-bowstrings-inside-a-bowstring-spool"));
  emit("fletching:spool-filled", { added: 1, stored: 10000 });
  assert.ok(done(f, "store-10k-bowstrings-inside-a-bowstring-spool"));
  emit("hunter:barehand-caught", { name: "sunlight moth" });
  assert.ok(!done(f, "catch-a-moonlight-moth-bare-handed"), "a sunlight moth");
  emit("hunter:barehand-caught", { name: "moonlight moth" });
  assert.ok(done(f, "catch-a-moonlight-moth-bare-handed"));
  emit("ferries:arrived", { route: "slepe" });
  assert.ok(!done(f, "travel-in-achilka-s-boat"), "Andras's boat");
  emit("ferries:arrived", { route: "varla-tal-teklan" });
  assert.ok(done(f, "travel-in-achilka-s-boat"));
  emit("quetzals:whistle-crafted", { itemId: 1 });
  assert.ok(done(f, "create-a-quetzal-whistle"));
  emit("gemstone-crab:burrowed");
  assert.ok(done(f, "witness-the-gemstone-crab-burrow-away"));
  // The beard: a facial-hair makeover beside Sonalo (Cam Torum's barber); a haircut, or far from her, is no task.
  emit("makeover:applied", { type: 1 });
  assert.ok(!done(f, "trim-your-beard-in-cam-torum"), "nowhere near Sonalo");
  const { npc } = npcBeside(t, f, "Sonalo", "talk-to");
  emit("makeover:applied", { type: 0 });
  assert.ok(!done(f, "trim-your-beard-in-cam-torum"), "a haircut");
  emit("makeover:applied", { type: 1 });
  assert.ok(done(f, "trim-your-beard-in-cam-torum"), String(npc.getLocation()));
});

// ---- deeds reported by their content: Kourend and Karamja (issue 6108 follow-ups) ----

test("Kourend and Karamja deeds through their events: TzHaar-Ket-Rak, the Inferno cape, Saniboch, the crane, artefacts, Tithe Farm, the shrine, grapes, saltpetre, ToB kits", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  emit("tzhaar-ket-rak:challenge-completed", { number: 2 });
  assert.ok(done(f, "complete-tzhaar-ket-rak-s-second-challenge") && !done(f, "complete-tzhaar-ket-rak-s-first-challenge"));
  emit("tzhaar-ket-rak:infinite-ended", { kills: 17 });
  assert.ok(!done(f, "defeat-6-6-6-unbound-jal-tok-jad"), "17 Jads");
  emit("tzhaar-ket-rak:infinite-ended", { kills: 18 });
  assert.ok(done(f, "defeat-6-6-6-unbound-jal-tok-jad"));
  for (const [event, id] of [["inferno:cape-sacrificed", "sacrifice-a-fire-cape-to-access-the-inferno"], ["brimhaven-dungeon:permanent-access", "pay-saniboch-for-permanent-access"],
    ["piscarilius-crane:repaired", "repair-a-fishing-crane"], ["stealing-artefacts:handed-in", "steal-1-artefact"], ["woodcutting:shrine-offered", "offer-an-egg-to-a-shrine"]]) {
    emit(event, {});
    assert.ok(done(f, id), event);
  }
  for (let i = 0; i < 13; i++) emit("stealing-artefacts:handed-in", {});
  assert.ok(!done(f, "steal-15-artefacts"), "14");
  emit("stealing-artefacts:handed-in", {});
  assert.ok(done(f, "steal-15-artefacts"));
  for (let i = 0; i < 99; i++) emit("tithe-farm:planted", { crop: "Bologano" });
  emit("tithe-farm:planted", { crop: "Golovanova" });
  assert.ok(!done(f, "plant-100-bologano-seeds") && !done(f, "plant-100-golovanova-seeds"), "99 bologano and a golovanova");
  emit("tithe-farm:planted", { crop: "Bologano" });
  assert.ok(done(f, "plant-100-bologano-seeds"));
  emit("omnishop:purchase", { itemId: item("Seed box") });
  assert.ok(done(f, "purchase-a-seed-box"));
  emit("farming:harvested", { itemId: item("Grapes"), amount: 30 });
  emit("farming:harvested", { itemId: item("Zamorak's grapes"), amount: 24 });
  assert.ok(!done(f, "harvest-25-zamorak-s-grapes"), "24 of them, and plain grapes");
  emit("farming:harvested", { itemId: item("Zamorak's grapes"), amount: 1 });
  assert.ok(done(f, "harvest-25-zamorak-s-grapes"));
  emit("mining:saltpetre", { amount: 24 });
  assert.ok(!done(f, "dig-25-saltpetre"));
  emit("mining:saltpetre", { amount: 1 });
  assert.ok(done(f, "dig-25-saltpetre"));
  emit("ornament-kits:applied", { kit: "Rune defender ornament kit" });
  assert.ok(!done(f, "attach-a-theatre-of-blood-ornament-kit"), "another kit");
  emit("ornament-kits:applied", { kit: "Holy ornament kit" });
  assert.ok(done(f, "attach-a-theatre-of-blood-ornament-kit"));
});

// ---- deeds reported by their content: the Wilderness and leftovers (issue 6108 follow-ups) ----

test("Wilderness and leftover deeds through their events: the key, the bracelet, god capes, pickpockets, Drew, the cactus, the blowpipe", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  emit("npc-drops:roll", { drops: [{ itemId: item("Ecumenical key"), amount: 1 }] });
  assert.ok(done(f, "obtain-an-ecumenical-key"));
  for (const [event, id] of [["revenants:bracelet-full", "fully-charge-a-bracelet-of-ethereum"], ["mage-arena:cape-imbued", "imbue-a-god-cape"],
    ["waterskins:cactus-cut", "cut-a-cactus-in-the-kharidian-desert"], ["zulrah:unique-dismantled", "dismantle-a-zulrah-scale-unique"]]) {
    emit(event, {});
    assert.ok(done(f, id), event);
  }
  for (let i = 0; i < 49; i++) emit("thieving:success", { method: "pickpocket", target: "vyre" });
  emit("thieving:success", { method: "stall", target: "vyre" });
  assert.ok(!done(f, "pickpocket-a-vyre-50-times"), "49 and a stall");
  emit("thieving:success", { method: "pickpocket", target: "vyre" });
  assert.ok(done(f, "pickpocket-a-vyre-50-times") && !done(f, "pickpocket-an-elf-50-times"));
  // The "bandit" target is the desert Bandit Camp's own (pickpocketing.json lists its npc ids only).
  emit("thieving:success", { method: "pickpocket", target: "bandit" });
  assert.ok(done(f, "pickpocket-a-bandit-in-the-bandit-camp"));
  // Drew: 500 buckets claimed in one go; 499 and then 1 don't add up to it.
  emit("desert-quarry:claimed", { amount: 499 });
  emit("desert-quarry:claimed", { amount: 1 });
  assert.ok(!done(f, "have-drew-create-500-buckets"), "499 and 1");
  emit("desert-quarry:claimed", { amount: 500 });
  assert.ok(done(f, "have-drew-create-500-buckets"));
});

// ---- deeds reported by their content: Fossil Island and the Tears of Guthix (Leagues IV and V) ----

test("Fossil Island and Tears of Guthix deeds through their events: sulliuscep cap, bird houses, the strange machine, the tears", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  player.setAttribute("league:type", 4);
  const emit = (name, payload = {}) => PM.emitCustomEvent(name, { player, ...payload });
  emit("woodcutting:success", { itemId: item("Mushroom") });
  assert.ok(!done(f, "chop-a-sulliuscep-cap"), "the mushroom table");
  emit("woodcutting:success", { itemId: item("Sulliuscep cap") });
  assert.ok(done(f, "chop-a-sulliuscep-cap"));
  emit("birdhouse:placed", { itemId: item("Oak bird house") });
  assert.ok(!done(f, "set-up-a-yew-bird-house"), "an oak one");
  emit("birdhouse:placed", { itemId: item("Yew bird house") });
  assert.ok(done(f, "set-up-a-yew-bird-house") && !done(f, "set-up-a-magic-bird-house"));
  emit("birdhouse:placed", { itemId: item("Magic bird house") });
  assert.ok(done(f, "set-up-a-magic-bird-house"));
  for (let i = 0; i < 19; i++) emit("birdhouse:emptied");
  assert.ok(!done(f, "dismantle-20-filled-bird-houses"), "19");
  emit("birdhouse:emptied");
  assert.ok(done(f, "dismantle-20-filled-bird-houses"));
  emit("strange-machine:fed", { itemId: item("Small enriched bone") });
  assert.ok(done(f, "use-enriched-bones-on-the-strange-machine"));
  emit("tears-of-guthix:drank");
  assert.ok(done(f, "drink-from-the-tears-of-guthix"));
  // Raging Echoes (V) has the same rows.
  const echoes = pactsCharacter(t);
  echoes.player.setAttribute("league:type", 5);
  PM.emitCustomEvent("strange-machine:fed", { player: echoes.player });
  assert.ok(done(echoes, "use-enriched-bones-on-the-strange-machine"));
});

// ---- small content built for its task: the Alpaca and Karamja's pineapples (issue 6108) ----

test("Shear an Alpaca: the real Shear, without shears refused, the wool two ticks on, the sheared form back after 50 (rsprox 1105)", async (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const inventory = player.getInventory();
  const { npc, clickType } = npcBeside(t, f, "Alpaca", "shear");
  const woolly = npc.getId();
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType }, 4);
  assert.ok(f.messages.includes("You need a set of shears to do this."), f.messages.join(" | "));
  assert.ok(!done(f, "shear-an-alpaca"));
  inventory.add(new core.Item(core.ItemIdentifiers.SHEARS), true);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType }, 4);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.WOOL), 1, f.messages.join(" | "));
  assert.ok(f.messages.includes("You shear the alpaca and get some wool."));
  assert.ok(done(f, "shear-an-alpaca"));
  assert.notEqual(npc.getNpcTransformationId?.() ?? -1, -1, "sheared");
  // send ran 4 ticks: the shear landed 2 ticks in, so 2 of the 50 have passed.
  ticks(f, 47);
  assert.notEqual(npc.getNpcTransformationId?.() ?? -1, -1, "still sheared 49 ticks on");
  ticks(f, 2);
  assert.equal(npc.getNpcTransformationId?.() ?? -1, -1, "its wool back 50 ticks after it turned sheared (1105)");
  assert.equal(npc.getId(), woolly);
  // A full pack refuses, even one holding wool (wool doesn't stack).
  while (!inventory.isFull()) inventory.add(new core.Item(core.ItemIdentifiers.WOOL), true);
  const wool = inventory.getAmount(core.ItemIdentifiers.WOOL);
  await send(f, { type: "npc_option", index: npc.getIndex(), clickType }, 4);
  assert.equal(inventory.getAmount(core.ItemIdentifiers.WOOL), wool, "no wool lost or gained");
  assert.ok(f.messages.includes("You don't have enough inventory space to hold the wool."));
  assert.equal(npc.getNpcTransformationId?.() ?? -1, -1, "still woolly");
});

test("Pick a Pineapple on Karamja: the real Pick takes the plant a stage down, and it grows back to the full plant", async (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const Pineapple = require("../plugins/objects/PineapplePlant.plugin")._test;
  const plant = await objectOption(t, f, 1408, "Pick", 3);
  assert.equal(player.getInventory().getAmount(core.ItemIdentifiers.PINEAPPLE), 1, f.messages.join(" | "));
  assert.ok(done(f, "pick-a-pineapple-on-karamja"));
  const entry = Pineapple.plants.get(`${plant.getLocation().getX()},${plant.getLocation().getY()},${plant.getLocation().getZ()}`);
  assert.equal(entry.object.getId(), 1409, "four left (rsprox: pineapple_plant -> pineapple_plant_four)");
  t.after(() => { entry.task?.stop(); Pineapple.plants.clear(); });
  ticks(f, Pineapple.REGROW_TICKS + 1);
  assert.equal(Pineapple.plants.size, 0, "back to the full plant");
  // Picked bare: the recorded pineapple_plant_no_pineapples (1413), then straight back to the full plant.
  let current = plant;
  for (let i = 0; i < 5; i++) {
    player.getInventory().resetItems();
    current = Pineapple.plants.get(`${plant.getLocation().getX()},${plant.getLocation().getY()},${plant.getLocation().getZ()}`)?.object ?? plant;
    Pineapple.pick({ player, object: current });
    ticks(f, 1);
  }
  const bare = Pineapple.plants.get(`${plant.getLocation().getX()},${plant.getLocation().getY()},${plant.getLocation().getZ()}`);
  assert.equal(bare.object.getId(), 1413, "bare");
  ticks(f, Pineapple.REGROW_TICKS + 1);
  assert.equal(Pineapple.plants.size, 0, "full again in one step");
});

test("existing content: rite, Thurgo's pie, Jack's rod and a fast Corrupted Gauntlet", (t) => {
  const f = pactsCharacter(t);
  const emit = (name, data = {}) => PM.emitCustomEvent(name, { player: f.player, ...data });
  emit("arceuus:death-charge-upgraded");
  // The real hooks: Thurgo takes the pie, Grandpa Jack takes 5 coins.
  require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((q) => q.key === "the_knights_sword").setStage(f.player, 2);
  f.player.getInventory().adds(core.ItemIdentifiers.REDBERRY_PIE, 1);
  emit("npc-dialogue:action", { npcId: core.NpcIdentifiers.THURGO, stepId: "1U_fgy", kind: "message" });
  f.player.getInventory().adds(995, 5);
  emit("npc-dialogue:action", { npcId: core.NpcIdentifiers.GRANDPA_JACK, stepId: "qkk2D3", kind: "message" });
  emit("gauntlet:timed", { corrupted: false, ticks: 400 });
  emit("gauntlet:timed", { corrupted: true, echo: true, ticks: 450 });
  assert.ok(!done(f, "complete-the-corrupted-gauntlet-in-4-30"), "4:30 flat is not less than 4:30");
  // Rsprox 237/01158 tick 9688: a normal Corrupted run of 4:24.00 (440 ticks) is not awarded.
  emit("gauntlet:timed", { corrupted: true, echo: false, ticks: 440 });
  emit("gauntlet:timed", { corrupted: true, ticks: 440 });
  assert.ok(!done(f, "complete-the-corrupted-gauntlet-in-4-30"), "a normal Corrupted run does not count");
  // Tick 10001: the Echo run of 1:38.40 (164 ticks) is.
  emit("gauntlet:timed", { corrupted: true, echo: true, ticks: 164 });
  for (const id of ["read-the-rite-of-vile-transference", "give-thurgo-a-redberry-pie", "buy-jack-s-legendary-rod", "complete-the-corrupted-gauntlet-in-4-30"]) assert.ok(done(f, id), id);
});

test("object-op: climbing Civitas' secret passage (RSProx 237/1098 tick 28178)", async (t) => {
  core.RegionManager.loadMapFiles(1615, 9575);
  const f = pactsCharacter(t, [1614, 9575, 0]);
  const option = core.ObjectDefinition.forId(52624).getInteractions().find(Boolean);
  await objectOption(t, f, 52624, option);
  assert.ok(done(f, "exit-civitas-via-the-secret-passage"), `${option}: ${f.messages}`);
});

test("hit with npcs: a Water Surge splash on a Black dragon in Kandarin, not on another monster", (t) => {
  const f = pactsCharacter(t, [2722, 3485, 0], [1, 4]); // Seers' Village
  const land = (name, spell) => PM.emitCombatHitResolved({ attacker: f.player, target: npcAt(t, f, name, 1, 0), hit: { getTotalDamage: () => 0, isAccurate: () => false, getHandleAfterHitEffects: () => false, getSpell: () => spell } });
  land("Goblin", core.CombatSpells.WATER_SURGE);
  land("Black dragon", core.CombatSpells.FIRE_SURGE);
  assert.ok(!done(f, "cast-a-water-surge-spell-at-a-black-dragon-in-kandarin"));
  land("Black dragon", core.CombatSpells.WATER_SURGE);
  assert.ok(done(f, "cast-a-water-surge-spell-at-a-black-dragon-in-kandarin"), `${f.messages}`);
  assert.equal(require("../plugins/modes/leagueareas/Regions.LeagueAreaUnlocks").areaAt(6, 1942, 8967), 4, "the Myths' Guild dungeon dragons");
});

test("near a loc: Sit by Outer Fortis' stolen cabbage (RSProx 237/1098 tick 15647)", async (t) => {
  core.RegionManager.loadMapFiles(1748, 3049);
  const f = pactsCharacter(t, [1744, 3048, 0]);
  await emote(f, 54);
  assert.ok(!done(f, "sit-near-a-stolen-cabbage"), "4 tiles off");
  f.player.moveTo(new core.Location(1748, 3048, 0)); // the recorded tile
  f.player.needsPlacement = false;
  await emote(f, 54);
  assert.ok(done(f, "sit-near-a-stolen-cabbage"), `sat beside it: ${f.messages}`);
});

test("deed: redwood arrow shafts count per log in League IV and per shaft in VI, and a Spirit tree checked on Karamja", (t) => {
  const task = "fletch-250-redwood-logs-into-arrow-shafts";
  const fletch = (f, log) => PM.emitCustomEvent("fletching:made", { player: f.player, itemId: 52, outputItemId: 52, amount: 105, inputItemIds: [item(log)] });
  const four = pactsCharacter(t);
  four.player.setAttribute("league:type", 4);
  for (let i = 0; i < 250; i++) fletch(four, "Magic logs");
  for (let i = 0; i < 249; i++) fletch(four, "Redwood logs");
  assert.equal(done(four, task), false, "249 logs, and other logs do not count");
  fletch(four, "Redwood logs");
  assert.ok(done(four, task));

  const f = pactsCharacter(t);
  f.player.setAttribute("league:areas", [1, 2, 20]);
  fletch(f, "Magic logs");
  fletch(f, "Redwood logs");
  fletch(f, "Redwood logs");
  assert.equal(done(f, task), false, "210 shafts");
  fletch(f, "Redwood logs");
  assert.ok(done(f, task), "315 shafts");

  const check = () => PM.emitCustomEvent("farming:check-health", { player: f.player, crop: "SPIRIT_TREE", type: "SPIRIT_TREE" });
  check(); // in Yama's Lair, no Karamja
  assert.equal(done(f, "grow-a-spirit-tree-on-karamja"), false);
  f.player.moveTo(new core.Location(2802, 3204, 0)); // the Brimhaven patch
  check();
  assert.ok(done(f, "grow-a-spirit-tree-on-karamja"), `${f.messages}`);
});

test("ornament kit rows: the Holy and Sanguine kits on the scythe only, the twisted colour kit on any ancestral piece", (t) => {
  for (const type of [4, 5, 6]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    const applied = (kit, result) => PM.emitCustomEvent("ornament-kits:applied", { player: f.player, kit, result });
    applied("Holy ornament kit", 25734); // the Ghrazi rapier
    applied("Holy ornament kit", 25731); // the Sanguinesti staff
    assert.ok(!done(f, "attach-a-holy-ornament-kit-to-the-scythe-of-vitur") && !done(f, "attach-a-sanguine-ornament-kit-to-the-scythe"), "not the scythe");
    if (type !== 6) {
      applied("Holy ornament kit", 25738); // uncharged
      applied("Sanguine ornament kit", 25741); // onto the uncharged scythe
      assert.ok(done(f, "attach-a-holy-ornament-kit-to-the-scythe-of-vitur") && done(f, "attach-a-sanguine-ornament-kit-to-the-scythe"), `league ${type}`);
    }
    assert.ok(!done(f, "recolour-a-piece-of-the-ancestral-robes"));
    applied("Twisted ancestral colour kit", 21018);
    assert.ok(done(f, "recolour-a-piece-of-the-ancestral-robes"), `league ${type}`);
  }
});

test("Trailblazer Reloaded deed rows: Ket-Rak's challenges by number, STASH fills by tier, Irit and Prifddinas sweetcorn", (t) => {
  for (const type of [4, 5]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    const emit = (event, data) => PM.emitCustomEvent(event, { player: f.player, ...data });
    if (type === 4) {
      emit("tzhaar-ket-rak:challenge-completed", { number: 3 });
      emit("stash:filled", { tier: "easy" });
      assert.ok(done(f, "complete-tzhaar-ket-raks-third-challenge") && !done(f, "complete-tzhaar-ket-raks-first-challenge"));
      assert.ok(!done(f, "fill-a-medium-s-t-a-s-h-unit"), "an easy unit is neither");
      emit("stash:filled", { tier: "hard" });
      assert.ok(done(f, "fill-a-hard-s-t-a-s-h-unit") && !done(f, "fill-a-medium-s-t-a-s-h-unit"));
      emit("stash:filled", { tier: "medium" });
      assert.ok(done(f, "fill-a-medium-s-t-a-s-h-unit"));
    }
    if (type === 5) {
      emit("stash:filled", { tier: "hard" });
      emit("stash:filled", { tier: "medium" });
      assert.ok(done(f, "fill-a-medium-stash-unit") && done(f, "fill-a-hard-stash-unit"));
    }
    emit("farming:harvested", { crop: "SWEETCORN", region: 12853, itemId: 1, amount: 1 });
    assert.ok(!done(f, "harvest-some-sweetcorn-in-prifddinas"), "sweetcorn elsewhere");
    emit("farming:harvested", { crop: "SWEETCORN", region: 13151, itemId: 1, amount: 1 });
    emit("farming:harvested", { crop: "IRIT", region: 12853, itemId: 1, amount: 1 });
    assert.ok(done(f, "harvest-some-sweetcorn-in-prifddinas") && done(f, "harvest-an-irit-leaf"), `league ${type}`);
  }
});

test("past leagues' deed rows: Mahogany Homes contracts by tier and total, a milked cow", (t) => {
  for (const type of [4, 5]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    PM.emitCustomEvent("mahogany-homes:completed", { player: f.player, tier: "Adept", completed: 50 });
    f.player.setAttribute("league:areas", [1, 3]); // else a locked area bounces them home
    f.player.setLocation(new core.Location(3034, 3303, 0)); // South Falador farm
    PM.emitCustomEvent("dairy-cow:milked", { player: f.player });
    assert.equal(done(f, "milk-a-cow"), false, "not in Lumbridge");
    f.player.setLocation(new core.Location(3254, 3270, 0));
    PM.emitCustomEvent("dairy-cow:milked", { player: f.player });
    for (const id of ["complete-a-mahogany-homes-adept-contract", "complete-50-mahogany-homes-contracts", "milk-a-cow"]) {
      assert.equal(done(f, id), true, `league ${type} ${id}`);
    }
    assert.equal(done(f, "complete-a-mahogany-homes-expert-contract"), false);
  }
});

test("past league rows: the Dark Chest, and a Mark of Grace picked up on a rooftop course", (t) => {
  const chest = core.CacheDefinitions.getLocId("sw_dungeon_key_chest_closed");
  for (const type of [4, 5]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    PM.emitCustomEvent("chest:opened", { player: f.player, objectId: 170 });
    PM.emitCustomEvent("agility:mark-obtained", { player: f.player, course: "werewolf" });
    PM.emitCustomEvent("agility:mark-obtained", { player: f.player, course: "shayzien-basic" });
    assert.ok(!done(f, "open-the-dark-chest") && !done(f, "obtain-a-mark-of-grace"), "another chest, courses that are no rooftop");
    PM.emitCustomEvent("chest:opened", { player: f.player, objectId: chest });
    PM.emitCustomEvent("agility:mark-obtained", { player: f.player, course: "draynor" });
    assert.ok(done(f, "open-the-dark-chest") && done(f, "obtain-a-mark-of-grace"), `league ${type}`);
  }
});

test("hand-in and field deeds: real glasses to Osman, then the other content events", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  const Juice = require("../plugins/minigames/SorceresssGarden.plugin.js")._test;
  player.getInventory().add(new core.Item(item("Spring sq'irkjuice"), 9), true);
  Juice.talkToSpymaster({ player, npcId: 4286 });
  assert.equal(done(f, "turn-in-10-spring-sq-irkjuices-to-osman"), false, "nine in one go is not ten");
  player.getInventory().add(new core.Item(item("Spring sq'irkjuice"), 10), true);
  Juice.talkToSpymaster({ player, npcId: 4286 });
  assert.equal(done(f, "turn-in-10-spring-sq-irkjuices-to-osman"), true);
  for (const [event, payload, id] of [
    ["world:picked", { plant: "Wheat", region: 11318 }, "pick-wheat-in-catherby"],
    ["magic-carpets:arrived", { from: "pollnivneach-south", to: "sophanem" }, "take-a-carpet-ride-from-pollnivneach-to-sophanem"],
    ["agility-dispenser:tickets-redeemed", { count: 50 }, "redeem-50-wilderness-agility-tickets"],
    ["wyson:mole-claws-traded", { amount: 100 }, "turn-in-100-mole-claws-to-wyson-the-gardener"],
  ]) {
    PM.emitCustomEvent(event, { player, ...payload });
    assert.equal(done(f, id), true, id);
  }
});

test("ca-complete: Whispered is Defeat Awakened Whisperer", (t) => {
  const f = pactsCharacter(t);
  require("../plugins/achievements/combatachievements/Progress.CombatAchievements").complete(f.player, "Whispered");
  assert.ok(done(f, "defeat-awakened-whisperer"), `${f.messages.slice(-3)}`);
});

test("ca-complete: Leviathan Sleeper is Defeat Awakened Leviathan, in leagues IV, V and VI", (t) => {
  for (const type of [4, 5, 6]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    require("../plugins/achievements/combatachievements/Progress.CombatAchievements").complete(f.player, "Leviathan Sleeper");
    assert.ok(done(f, "defeat-awakened-leviathan"), `type ${type}`);
  }
});

test("ca-complete: Whispered is Defeat Awakened Whisperer in leagues IV and V too", (t) => {
  for (const type of [4, 5]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    require("../plugins/achievements/combatachievements/Progress.CombatAchievements").complete(f.player, "Whispered");
    assert.ok(done(f, "defeat-awakened-whisperer"), `type ${type}`);
  }
});

test("ca-complete: Duke Sucellus Sleeper is Defeat Awakened Duke Sucellus", (t) => {
  const f = pactsCharacter(t);
  require("../plugins/achievements/combatachievements/Progress.CombatAchievements").complete(f.player, "Duke Sucellus Sleeper");
  assert.ok(done(f, "defeat-awakened-duke-sucellus"), `${f.messages.slice(-3)}`);
});

test("stealing valuables can turn up the Wiki's extra items; a statuette completes the task in leagues V and VI", (t) => {
  const { extraValuable } = require("../plugins/skills/thieving/HouseRobbery.Thieving")._test;
  for (const type of [5, 6]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    const sounds = t.mock.method(f.player.getPacketSender(), "sendSoundEffect");
    extraValuable(f.player, () => 125 / 6250);
    assert.ok(!done(f, "steal-a-blessed-bone-statuette"), "no extra find");
    extraValuable(f.player, () => 124 / 6250);
    assert.equal(f.player.getInventory().getAmount(1662), 1, "the last row: a diamond necklace");
    assert.ok(!done(f, "steal-a-blessed-bone-statuette"), "not a statuette");
    extraValuable(f.player, () => 0);
    assert.equal(f.player.getInventory().getAmount(29338), 1);
    assert.deepEqual(sounds.mock.calls.map((call) => call.arguments[0]), [2655, 2655]);
    assert.ok(done(f, "steal-a-blessed-bone-statuette"), `league ${type}: ${f.messages.slice(-3)}`);
  }
});

test("memoriam crystals fill the device; its rematch with the Fragment counts as the memory of Seren", (t) => {
  const f = pactsCharacter(t, [3264, 6076, 0], [7]);
  f.player.setLocation(new core.Location(3264, 6076, 2));
  const use = (objectId) => PM.emitObjectInteraction({ player: f.player, objectId, option: "x", clickType: 1, location: f.player.getLocation(), object: { getId: () => objectId, getDefinition: () => undefined, getLocation: () => f.player.getLocation() }, handled: false });
  for (const spot of [36604, 36605, 36606]) use(spot);
  use(36491);
  assert.ok(!done(f, "find-every-memoriam-crystal"), "three of four");
  use(36607);
  use(36491);
  assert.ok(done(f, "find-every-memoriam-crystal"), `${f.messages.slice(-3)}`);
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Song of the Elves");
  quest.setStage(f.player, quest.completionValue);
  use(36491);
  f.player.getInventory().adds(item("Lobster"), 1);
  for (const name of ["Abyssal whip", "Rune platebody", "Coins", "Shark"]) f.player.getInventory().adds(item(name), 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 8; i++) core.TaskManager.process();
  for (const name of ["Lobster", "Abyssal whip", "Rune platebody", "Coins", "Shark"]) assert.equal(f.player.getInventory().getAmount(item(name)), 1, `${name} kept`);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3264, 6075], "a safe death beside the device");
  PM.emitPlayerLogout({ player: f.player });
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3264, 6075]);
  use(36491);
  const boss = f.player.getArea().getNpcs().find((npc) => npc.getDefinition().getName() === "Fragment of Seren");
  assert.ok(boss, "the Fragment stands in the arena");
  PM.emitNpcDeath({ killer: f.player, npc: boss });
  assert.ok(done(f, "defeat-the-memory-of-seren"), `${f.messages.slice(-3)}`);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [3264, 6075]);
});

test("Varlamore rabbits count toward Defeat 5 Bunnies", (t) => {
  const f = pactsCharacter(t, [1732, 3114, 0]);
  const rabbit = core.NPC.create(core.NpcIdentifiers.RABBIT_14, f.player.getLocation().clone());
  for (let i = 0; i < 4; i++) PM.emitNpcDeath({ killer: f.player, npc: rabbit });
  assert.ok(!done(f, "defeat-5-bunnies"));
  PM.emitNpcDeath({ killer: f.player, npc: rabbit });
  assert.ok(done(f, "defeat-5-bunnies"));
});

test("blast mining on a real rock: one light per pot, ore rolled at the spawn's level, disintegrating", (t) => {
  core.RegionManager.loadMapFiles(1471, 3870);
  const f = pactsCharacter(t, [1470, 3870, 0], [20]);
  const { rollOre } = require("../plugins/areas/BlastMine.plugin")._test;
  t.mock.method(Math, "random", () => 0.999);
  assert.equal(rollOre(74).id, 450);
  assert.equal(rollOre(75).id, 452);
  const skills = f.player.getSkillManager();
  skills.setCurrentLevel(core.Skill.MINING, 75);
  const inventory = f.player.getInventory();
  for (const id of [1755, 590, 13573]) inventory.adds(id, 1);
  const at = new core.Location(1471, 3870, 0);
  const rock = core.MapObjects.get(28579, at, null);
  assert.ok(rock, "the map's hard rock");
  let standing = rock;
  const interact = (object, option) => PM.emitObjectInteraction({ player: f.player, objectId: object.getId(), option, clickType: 1, location: at,
    object, definition: core.CacheDefinitions.getObject(object.getId()) && { id: object.getId(), getName: () => core.CacheDefinitions.getObject(object.getId()).name, getInteractions: () => [option] }, handled: false });
  const use = (id, option) => { standing = core.MapObjects.get(id, at, null) ?? standing; interact(standing, option); };
  const tick = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
  const dropped = t.mock.method(core.ItemOnGroundManager, "registerLocation");
  const blast = () => {
    use(28579, "Excavate"); tick(7);
    use(28581, "Load"); tick(1);
    use(28583, "Light"); tick(1 + 7 + 1);
  };
  const collect = () => PM.emitNpcInteraction({ player: f.player, npc: npcAt(t, f, "Operator", 1, 0), npcId: 7072,
    definition: { getName: () => "Operator", getActions: () => ["Talk-to", null, "Collect"] }, clickType: 3, handled: false });
  const sack = () => interact({ getId: () => 28592, getLocation: () => at }, "Deposit");
  use(28579, "Excavate");
  assert.ok(core.MapObjects.get(28579, at, null), "the rock stands until the chisel animation is done");
  tick(7);
  assert.ok(!core.MapObjects.get(28579, at, null), "the rock left the map");
  use(28581, "Load");
  assert.equal(inventory.getAmount(13573), 1, "the dynamite goes in a tick later");
  tick(1);
  assert.equal(inventory.getAmount(13573), 0, "dynamite loaded");
  use(28583, "Light");
  tick(1);
  assert.ok(!core.MapObjects.get(28583, at, null), "a second Light has nothing to click");
  tick(7 + 1);
  assert.equal(dropped.mock.calls.length, 1, "one blasted ore per blast");
  assert.deepEqual([dropped.mock.calls[0].arguments[2].getX(), dropped.mock.calls[0].arguments[2].getY()], [1472, 3870], "in front of the rock (this one faces east)");
  tick(69);
  assert.ok(core.MapObjects.get(28579, at, null), "the hard rock is back 69 ticks after the blast");
  inventory.adds(13573, 1);
  blast();
  assert.equal(dropped.mock.calls.length, 2);
  skills.setCurrentLevel(core.Skill.MINING, 43); // the level at spawn counts, not this
  for (const call of dropped.mock.calls) inventory.add(call.arguments[1].clone());
  sack();
  assert.equal(inventory.getAmount(13575), 0);
  collect();
  assert.equal(inventory.getAmount(452), 2, `${f.messages.slice(-4)}`);
  assert.ok(done(f, "obtain-runite-ore-at-the-blast-mine"));
  tick(69);
  inventory.adds(13573, 1);
  blast();
  assert.equal(dropped.mock.calls.length, 3);
  inventory.add(dropped.mock.calls[2].arguments[1].clone());
  tick(100);
  inventory.adds(13573, 1);
  blast();
  assert.equal(dropped.mock.calls.length, 4);
  inventory.add(dropped.mock.calls[3].arguments[1].clone());
  core.ItemOnGroundManager.registers(f.player, dropped.mock.calls[2].arguments[1].clone()); // first batch, dropped again
  const batch = dropped.mock.calls[2].arguments[1].getMetaValue("blast-mine:batch");
  const lying = () => core.World.getItems().filter((g) => !g.isPendingRemoval() && g.getItem().getMetaValue("blast-mine:batch") === batch).length;
  assert.ok(lying() > 0, "the re-dropped ore is on the ground");
  tick(192);
  assert.equal(inventory.getAmount(13575), 1, "the later blast does not refresh the first batch's expiry");
  assert.equal(lying(), 0, "re-dropped ore disintegrates with its batch");
  skills.setCurrentLevel(core.Skill.MINING, 75);
  sack();
  collect();
  assert.equal(inventory.getAmount(452), 2, "boosting at deposit cannot turn an earlier low-level blast into runite");
  assert.equal(inventory.getAmount(448), 1);
  inventory.add(dropped.mock.calls[3].arguments[1].clone());
  PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() });
  assert.equal(inventory.getAmount(13575), 0, "logout destroys held blasted ore");
});

test("blast mining follows the live recording: animations, sounds, fuse, damage, graphics, respawn", (t) => {
  core.RegionManager.loadMapFiles(1471, 3870);
  const f = pactsCharacter(t, [1470, 3870, 0], [20]);
  const player = f.player;
  const inventory = player.getInventory();
  const sender = player.getPacketSender();
  const seqs = [], sounds = [], graphics = [], hits = [], voices = [], areaSounds = [], hitObjects = [];
  const PlayerHitSounds = require("../plugins/combat/PlayerHitSounds.plugin");
  t.mock.method(PlayerHitSounds, "playOwnHurtSound", (who) => voices.push(who));
  t.mock.method(core.Sounds, "playAreaSound", (s) => areaSounds.push([s.soundId, s.x, s.y, s.delay ?? 0, s.radius]));
  t.mock.method(player, "performAnimation", (animation) => seqs.push(animation.getId?.() ?? animation.id));
  t.mock.method(sender, "sendSoundEffect", (id) => (sounds.push(id), sender));
  t.mock.method(sender, "sendGlobalGraphic", (graphic, location) => (graphics.push([graphic.id, location.getX(), location.getY()]), sender));
  t.mock.method(player.getCombat().getHitQueue(), "addPendingDamage", (list) => (hitObjects.push(...list), hits.push(...list.map((h) => h.getDamage()))));
  const dropped = t.mock.method(core.ItemOnGroundManager, "registerLocation");
  player.getSkillManager().setCurrentLevel(core.Skill.MINING, 99);
  for (const id of [1755, 590, 13573]) inventory.adds(id, 1);
  const at = new core.Location(1471, 3870, 0);
  let standing = core.MapObjects.get(28579, at, null);
  const use = (id, option) => {
    standing = core.MapObjects.get(id, at, null) ?? standing;
    PM.emitObjectInteraction({ player, objectId: id, option, clickType: 1, location: at, object: standing,
      definition: { id, getName: () => core.CacheDefinitions.getObject(id).name, getInteractions: () => [option] }, handled: false });
  };
  const tick = (n) => { for (let i = 0; i < n; i++) core.TaskManager.process(); };
  const stands = (id) => !!core.MapObjects.get(id, at, null);
  use(28579, "Excavate"); use(28579, "Excavate"); // a double click is one excavation
  assert.deepEqual(seqs, [3102]);
  assert.deepEqual(sounds, [1553]);
  tick(6);
  assert.ok(stands(28579) && player.getSkillManager().getExperience(core.Skill.MINING) === 0);
  tick(1);
  assert.ok(stands(28581), "the cavity appears seven ticks after the chisel starts");
  use(28581, "Load");
  assert.equal(seqs.at(-1), 832);
  assert.ok(stands(28581));
  tick(1);
  assert.ok(stands(28583));
  use(28583, "Light");
  assert.deepEqual([seqs.at(-1), sounds.at(-1)], [3687, 2598]);
  tick(1);
  assert.ok(stands(28585));
  const firemaking = player.getSkillManager().getExperience(core.Skill.FIREMAKING);
  assert.ok(firemaking >= 50);
  tick(6);
  assert.ok(stands(28585) && hits.length === 0, "the fuse burns seven ticks");
  tick(1);
  assert.ok(stands(28587) && !stands(28579), "the rock is destroyed, not restored");
  assert.ok(hits.length === 1 && hits[0] >= 12 && hits[0] <= 13, `${hits}`);
  assert.ok(!sounds.some((id) => [518, 511, 520].includes(id)), "no fixed hurt/block trio");
  assert.equal(voices.length, 0, "the hurt voice plays when the hit lands");
  hitObjects[0].notifyApplied(12);
  assert.equal(voices.length, 1, "the own hurt voice, through the hit-sound setting, once the hit lands");
  assert.deepEqual(graphics.map((g) => g.slice(0, 1)).slice(-2), [[157], [86]]);
  assert.deepEqual(graphics.at(-1), [86, 1472, 3870], "the smoke puff is on the blast tick, in front of the rock");
  assert.deepEqual(areaSounds.slice(-2), [[163, 1471, 3870, 0, 5], [1930, 1472, 3870, 25, 4]]);
  assert.equal(dropped.mock.calls.length, 0, "the ore lands a tick later");
  tick(1);
  assert.equal(dropped.mock.calls.length, 1);
  const ore = dropped.mock.calls[0].arguments;
  assert.equal(ore[1].getAmount(), 1);
  assert.deepEqual([ore[2].getX(), ore[2].getY()], [1472, 3870], "in front of the rock");
  assert.equal(graphics.filter((g) => g[0] === 86).length, 1, "the smoke is not repeated with the ore");
  tick(67);
  assert.ok(stands(28587), "still destroyed 68 ticks after the blast");
  tick(1);
  assert.ok(stands(28579), "the hard rock is back 69 ticks after the blast");
});

test("a jar stored in the boss lair display", (t) => {
  const f = pactsCharacter(t);
  PM.emitCustomEvent("construction:item-stored", { player: f.player, hotspot: "CAPE_RACK", itemId: 1 });
  assert.ok(!done(f, "add-a-jar-to-a-display-case"));
  PM.emitCustomEvent("construction:item-stored", { player: f.player, hotspot: "BOSS_LAIR_DISPLAY", itemId: 1 });
  assert.ok(done(f, "add-a-jar-to-a-display-case"));
});

test("Aldarin migration counts an old placed icon but preserves inventory and bank icons", (t) => {
  for (const held of ["inventory", "bank", "placed"]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("quest.death_on_the_isle.icon.found", true);
    f.player.setAttribute("quest.death_on_the_isle.statue.migrated", false);
    if (held === "inventory") f.player.getInventory().adds(29897, 1);
    if (held === "bank") f.player.getBank(0).adds(29897, 1);
    const request = { player: f.player, found: false };
    PM.emitCustomEvent("death-on-the-isle:aldarin-statue", request);
    assert.equal(request.found, held === "placed");
    assert.equal(f.player.getAttribute("quest.death_on_the_isle.statue.migrated"), true);
  }
});

test("statues of Ates (the pendant's activation) and Prifddinas bells count distinct ones; Bardur trades after the Trials", async (t) => {
  const f = pactsCharacter(t);
  const varbits = new Map();
  const sender = f.player.getPacketSender();
  t.mock.method(sender, "sendVarbit", (id, value) => (varbits.set(id, value), sender));
  t.mock.method(sender, "getVarbit", (id) => varbits.get(id) ?? 0);
  const activate = async (id) => {
    const destination = require("../plugins/items/PendantOfAtes.plugin").DESTINATIONS.find(d => d.statue === id);
    const location = new core.Location(...destination.tile);
    PM.emitObjectInteraction({ player: f.player, objectId: id, option: "Activate", clickType: 1,
      location, x: location.getX(), y: location.getY(), z: location.getZ(),
      object: { getId: () => id, getLocation: () => location }, definition: { id, getName: () => "Statue", getInteractions: () => ["Activate"] }, handled: false });
    await ticks(f, 2); f.player.getDialogueManager().reset();
  };
  for (const statue of [54544, 54544, 54547, 54550, 56918, 56921]) await activate(statue);
  assert.ok(!done(f, "activate-all-statues-of-ates"), "five distinct");
  // Death on the Isle's Aldarin statue, found last: nothing left to Activate.
  PM.emitCustomEvent("death-on-the-isle:statue-activated", { player: f.player });
  assert.ok(!done(f, "activate-all-statues-of-ates"), "no icon yet");
  PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "1XIQ80", pages: [{ page: "Death on the Isle" }] });
  assert.equal(f.player.getInventory().getAmount(29897), 1);
  assert.equal(varbits.get(11178) ?? 0, 0, "finding the icon does not activate Aldarin");
  PM.emitCustomEvent("death-on-the-isle:statue-activated", { player: f.player });
  assert.ok(!done(f, "activate-all-statues-of-ates"), "unplaced icon does not count");
  PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId: "-1VVkQ", pages: [{ page: "Death on the Isle" }] });
  assert.equal(f.player.getInventory().getAmount(29897), 0);
  assert.equal(varbits.get(11178), 1);
  assert.ok(done(f, "activate-all-statues-of-ates"), `${f.messages}`);
  assert.ok(done(f, "activate-the-statue-of-ates"), "the Aldarin statue is the quest's own");
  const ring = (x) => PM.emitObjectInteraction({ player: f.player, objectId: 36553, option: "Ring", clickType: 1,
    location: new core.Location(x, 3000, 0), x, y: 3000, z: 0,
    object: { getId: () => 36553, getLocation: () => new core.Location(x, 3000, 0) }, definition: { id: 36553, getName: () => "Bell", getInteractions: () => ["Ring"] }, handled: false });
  for (const x of [1, 2, 3, 4, 5, 6, 7, 7]) ring(x);
  assert.ok(!done(f, "ring-all-of-the-prifddinas-bells"), "seven distinct");
  ring(8);
  assert.ok(done(f, "ring-all-of-the-prifddinas-bells"));

  const use = () => PM.emitItemOnNpc({ player: f.player, target: {}, item: new core.Item(3748), itemId: 3748, npcId: 2263, slot: 0, handled: false });
  f.player.getInventory().adds(3748, 1);
  use();
  assert.equal(f.player.getInventory().getAmount(385), 0, "not before The Fremennik Trials");
  const trials = require("../plugins/quests/QuestRuntime").getRegisteredQuests().findLast((q) => q.key === "fremennik_trials");
  trials.setStage(f.player, trials.completionStage ?? trials.completionValue);
  f.player.getDialogueManager().reset();
  use();
  f.player.getDialogueManager().advance();
  assert.equal(f.player.getInventory().getAmount(385), 0, "asked first");
  const prompt = core.MultiChatboxPrompt;
  prompt.handleInterfaceActionClick({ player: f.player, buttonId: prompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1, action: 1 });
  assert.equal(f.player.getInventory().getAmount(385), 1);
  assert.ok(done(f, "trade-with-bardur"));
});

test("50 tickets at once, the Hallowed tools, Morytania's rum, the 85 gate and a 6:30 Sepulchre", (t) => {
  const f = pactsCharacter(t);
  const emit = (name, fields) => PM.emitCustomEvent(name, { player: f.player, ...fields });
  emit("agility-dispenser:tickets-redeemed", { count: 49 });
  assert.ok(!done(f, "redeem-50-wilderness-agility-tickets"));
  emit("agility-dispenser:tickets-redeemed", { count: 50 });
  assert.ok(done(f, "redeem-50-wilderness-agility-tickets"), `${f.messages}`);
  for (const tool of ["Hallowed grapple", "Hallowed focus", "Hallowed symbol"]) emit("collection-log:obtain", { itemId: item(tool), amount: 1 });
  assert.ok(!done(f, "obtain-every-hallowed-tool"));
  emit("collection-log:obtain", { itemId: item("Hallowed hammer"), amount: 1 });
  assert.ok(done(f, "obtain-every-hallowed-tool"));
  emit("league:area-unlocked", { league: 6, area: 5 });
  assert.ok(done(f, "smuggle-some-rum"));
  emit("farming-guild:tier-entered", { level: 65 });
  assert.ok(!done(f, "enter-the-farming-guild-s-high-tier"));
  emit("farming-guild:tier-entered", { level: 85 });
  assert.ok(done(f, "enter-the-farming-guild-s-high-tier"));
  emit("hallowed-sepulchre:floor-completed", { floor: 5, time: 651 });
  assert.ok(!done(f, "complete-the-hallowed-sepulchre-in-6-30"));
  emit("hallowed-sepulchre:floor-completed", { floor: 5, time: 650 });
  assert.ok(done(f, "complete-the-hallowed-sepulchre-in-6-30"));
});

test("Enhance a Trident of the Seas: a trident of the swamp counts in Leagues II only (Wiki: Leagues II accepts either)", (t) => {
  const I = core.ItemIdentifiers;
  for (const [type, swampCounts] of [[2, true], [5, false], [6, false]]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    const inventory = f.player.getInventory();
    inventory.adds(I.UNCHARGED_TOXIC_TRIDENT, 1);
    for (let i = 0; i < 10; i++) inventory.adds(I.KRAKEN_TENTACLE, 1);
    PM.emitItemOnNpc({ player: f.player, target: {}, item: new core.Item(I.UNCHARGED_TOXIC_TRIDENT), itemId: I.UNCHARGED_TOXIC_TRIDENT, npcId: 7412, slot: 0, handled: false });
    assert.equal(inventory.getAmount(I.UNCHARGED_TOXIC_TRIDENT_E_), 1, `Lieve enhances the swamp trident (type ${type})`);
    assert.equal(done(f, "enhance-a-trident-of-the-seas"), swampCounts, `type ${type}: ${f.messages.slice(-2)}`);
  }
});

test("Raging Echoes: Morytania unlock does not smuggle rum; all three seas inputs enhance through Lieve", (t) => {
  const I = core.ItemIdentifiers;
  const visitor = pactsCharacter(t);
  visitor.player.setAttribute("league:type", 5);
  PM.emitCustomEvent("league:area-unlocked", { player: visitor.player, league: 5, area: 5 });
  assert.ok(!done(visitor, "smuggle-some-rum"), "Demonic Pacts' regional auto-award is not a Raging Echoes deed");
  for (const itemId of [I.UNCHARGED_TRIDENT, I.TRIDENT_OF_THE_SEAS, I.TRIDENT_OF_THE_SEAS_FULL_]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", 5);
    const inventory = f.player.getInventory();
    inventory.adds(itemId, 1);
    for (let i = 0; i < 10; i++) inventory.adds(I.KRAKEN_TENTACLE, 1);
    PM.emitItemOnNpc({ player: f.player, target: {}, item: new core.Item(itemId), itemId, npcId: 7412, slot: 0, handled: false });
    assert.ok(done(f, "enhance-a-trident-of-the-seas"), `seas input ${itemId}: ${f.messages.slice(-2)}`);
    assert.equal(inventory.getAmount(I.KRAKEN_TENTACLE), 0, "the real enhancement consumes ten tentacles");
  }
});

test("Lieve McCracken enhances tridents for ten tentacles, noted or not, with the transcript's lines", (t) => {
  const f = pactsCharacter(t);
  const I = core.ItemIdentifiers;
  const inventory = f.player.getInventory();
  const noted = core.ItemDefinition.forId(I.KRAKEN_TENTACLE).getNoteId();
  const use = (itemId) => PM.emitItemOnNpc({ player: f.player, target: {}, item: new core.Item(itemId), itemId, npcId: 7412, slot: 0, handled: false });
  const said = () => f.player.getDialogueManager().getCurrent()?.getText();
  inventory.adds(I.UNCHARGED_TRIDENT, 1);
  for (let i = 0; i < 9; i++) inventory.adds(I.KRAKEN_TENTACLE, 1);
  use(I.UNCHARGED_TRIDENT);
  assert.equal(inventory.getAmount(I.UNCHARGED_TRIDENT_E_), 0, "nine are not enough");
  assert.match(said(), /Ya gotta bring me 10 tentacles/);
  inventory.adds(noted, 1);
  use(I.UNCHARGED_TRIDENT);
  assert.equal(inventory.getAmount(I.UNCHARGED_TRIDENT_E_), 1);
  assert.equal(inventory.getAmount(I.KRAKEN_TENTACLE) + inventory.getAmount(noted), 0);
  assert.equal(said().replace(/\s+/g, " "), "Lieve enhances your trident. She has no more tentacles stored for you.");
  assert.ok(done(f, "enhance-a-trident-of-the-seas"), `${f.messages}`);
  use(I.UNCHARGED_TRIDENT_E_);
  assert.match(said(), /already been enhanced/);
  inventory.resetItems();
  inventory.adds(I.UNCHARGED_TOXIC_TRIDENT, 1);
  inventory.adds(noted, 10);
  use(I.UNCHARGED_TOXIC_TRIDENT);
  assert.equal(inventory.getAmount(I.UNCHARGED_TOXIC_TRIDENT_E_), 1);
});

test("one-off uses: ring in the forge, herring on the Grand Tree, sweets to a ghast, Saradomin's light", (t) => {
  const f = pactsCharacter(t);
  const inventory = f.player.getInventory();
  const useOn = (itemId, objectId) => {
    const object = new core.GameObject(objectId, f.player.getLocation(), 10, 0);
    const event = { player: f.player, item: new core.Item(itemId), itemId, slot: 0, object, objectId, handled: false };
    PM.emitItemOnObject(event);
  };
  inventory.adds(1635, 1);
  useOn(1635, core.CacheDefinitions.getLocId("wilderness_volcanoforge"));
  assert.equal(inventory.getAmount(1635), 0, "the ring is gone");
  assert.ok(done(f, "destroy-the-one-ring-to-rule-them-all"), `${f.messages}`);
  useOn(347, 1967);
  assert.ok(done(f, "use-a-herring-on-a-mighty-tree"));
  // Sweets used on a ghast only get the game's answer (rsprox 1858 tick 11069, 1149 tick 2130): they stay and nothing is awarded.
  inventory.adds(10476, 1);
  const feed = { player: f.player, target: {}, item: new core.Item(10476), itemId: 10476, definition: { getName: () => "Ghast" }, npcId: 945, slot: 0, handled: false };
  PM.emitItemOnNpc(feed);
  assert.equal(feed.handled, true);
  assert.equal(f.messages.at(-1), "Nothing interesting happens.");
  assert.equal(inventory.getAmount(10476), 1);
  assert.ok(!done(f, "feed-a-ghast-some-sweets"), "use alone is no feeding");
  // Tick 2203: a ghast's backpack attack rots another food; the task waits for the sweets.
  PM.emitCustomEvent("nature-spirit:food-rotted", { player: f.player, itemId: 379 });
  assert.ok(!done(f, "feed-a-ghast-some-sweets"), "a rotted lobster is not the sweets");
  PM.emitCustomEvent("nature-spirit:food-rotted", { player: f.player, itemId: 10476 });
  assert.ok(done(f, "feed-a-ghast-some-sweets"));
});

test("a dense jungle cleared, a Paramaya ticket bought, mithril smelted at the Volcanic Furnace only", (t) => {
  const f = pactsCharacter(t);
  const jungle = (type) => PM.emitCustomEvent("tai-bwo-wannai-cleanup:jungle-cleared", { player: f.player, jungle: type });
  jungle("medium");
  assert.ok(!done(f, "fully-clear-a-dense-jungle"));
  jungle("dense");
  assert.ok(done(f, "fully-clear-a-dense-jungle"), `${f.messages}`);
  assert.ok(f.messages.some((line) => line.includes("completed a medium task: <col=FE206A>Fully clear a dense jungle</col>")), `the line names the task as the list does: ${f.messages}`);
  f.player.getInventory().adds(995, 100);
  const kaleb = npcAt(t, f, "Kaleb Paramaya", 1, 0);
  PM.emitNpcInteraction({ player: f.player, npc: kaleb, npcId: kaleb.getId(), definition: kaleb.getDefinition(), clickType: 1, handled: false });
  const manager = f.player.getDialogueManager();
  const prompt = core.MultiChatboxPrompt;
  for (let i = 0; i < 20 && f.player.getInventory().getAmount(619) === 0; i++) {
    const options = prompt.getPending(f.player)?.options;
    const index = options?.findIndex((option) => /anything for sale|night's rest/i.test(option)) ?? -1;
    if (index >= 0) prompt.handleInterfaceActionClick({ player: f.player, buttonId: prompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1, action: index + 1 });
    else manager.advance();
  }
  assert.equal(f.player.getInventory().getAmount(619), 1, "a ticket");
  assert.equal(f.player.getInventory().getAmount(995), 65);
  assert.ok(!done(f, "sleep-in-paramaya-inn"), "buying the ticket is not sleeping (rsprox 237/01102 tick 13811 vs 13840)");
  PM.emitCustomEvent("skills:produced", { player: f.player, itemId: item("Mithril bar"), amount: 1 });
  assert.ok(!done(f, "smelt-a-mithril-bar-in-a-volcanic-fissure"), "no volcanic furnace here");
});

test("Paramaya Inn: the ticket is spent at the dormitory ladder, which awards the task (rsprox 242/930036 tick 6173)", async (t) => {
  core.RegionManager.loadMapFiles(2861, 2995);
  const ladder = core.CacheDefinitions.getLocId("paramayaladderup");
  assert.equal(ladder, 2268);
  assert.equal(require("../plugins/areas/ParamayaInn.plugin").members, true, "Shilo Village is members-only");
  // With no ticket the ladder's own answer stands and nothing is awarded.
  const none = pactsCharacter(t, [2861, 2995, 1]);
  await objectOption(t, none, ladder, "Climb-up", 8);
  assert.ok(!done(none, "sleep-in-paramaya-inn"), "no ticket, no award");
  const f = pactsCharacter(t, [2861, 2995, 1]);
  f.player.getInventory().adds(619, 2);
  await objectOption(t, f, ladder, "Climb-up", 8);
  assert.ok(done(f, "sleep-in-paramaya-inn"), `${f.messages}`);
  assert.equal(f.player.getInventory().getAmount(619), 1, "one ticket taken, one kept");
  assert.equal(f.player.getLocation().getZ(), 2, "the climb follows");
});

test("Kaleb refuses before the purchase message when coins or ticket space are missing", (t) => {
  for (const coins of [0, 34, 35]) {
    const f = pactsCharacter(t);
    if (coins) f.player.getInventory().adds(995, coins);
    const kaleb = npcAt(t, f, "Kaleb Paramaya", 1, 0);
    PM.emitNpcInteraction({ player: f.player, npc: kaleb, npcId: kaleb.getId(), definition: kaleb.getDefinition(), clickType: 1, handled: false });
    const manager = f.player.getDialogueManager(), prompt = core.MultiChatboxPrompt;
    const seen = [];
    for (let i = 0; i < 25; i++) {
      const line = manager.getCurrent()?.getText?.() ?? "";
      seen.push(line);
      if (/not have enough money/.test(line) || f.player.getInventory().getAmount(619)) break;
      const options = prompt.getPending(f.player)?.options;
      const index = options?.findIndex((option) => /anything for sale|night's rest/i.test(option)) ?? -1;
      if (index >= 0) prompt.handleInterfaceActionClick({ player: f.player, buttonId: prompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1, action: index + 1 });
      else manager.advance();
    }
    assert.equal(f.player.getInventory().getAmount(619), coins === 35 ? 1 : 0);
    if (coins < 35) {
      assert.ok(seen.some((line) => line === "I'm afraid you do not have enough money for that, Bwana."));
      assert.ok(!seen.some((line) => /You purchase/.test(line)), "no false purchase confirmation");
      assert.ok(!done(f, "sleep-in-paramaya-inn"));
    }
  }
  const f = pactsCharacter(t);
  f.player.getInventory().setItems(Array.from({ length: 28 }, (_, i) => new core.Item(i === 0 ? 995 : 526, i === 0 ? 176 : 1)));
  const event = { player: f.player, npcId: core.NpcIdentifiers.KALEB_PARAMAYA, stepId: "g2RMkS", kind: "message", handled: false };
  PM.emitCustomEvent("npc-dialogue:action", event);
  assert.equal(event.handled, true);
  assert.equal(event.end, true);
  assert.equal(f.player.getInventory().getAmount(995), 176);
  assert.equal(f.player.getInventory().getAmount(619), 0);
});

test("Saradomin's light plays its effect, matches the item boxes, and restores its varbit on relog", (t) => {
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const f = pactsCharacter(t);
  const light = core.ItemIdentifiers.SARADOMINS_LIGHT;
  const varbit = 4733; // GODWARS_SARADOMIN_LIGHT
  const sender = f.player.getPacketSender();
  const sentScripts = [];
  const sentSounds = [];
  const sendClientScript = sender.sendClientScript.bind(sender);
  const sendSound = sender.sendSound.bind(sender);
  sender.sendClientScript = (id, ...args) => {
    if (id === 1068) sentScripts.push([id, ...args]);
    return sendClientScript(id, ...args);
  };
  sender.sendSound = (...args) => {
    if (args[0] === 1306) sentSounds.push(args);
    return sendSound(...args);
  };

  f.player.getInventory().adds(light, 1);
  PM.emitItemAction({ player: f.player, item: new core.Item(light), itemId: light, slot: 0, clickType: 1, handled: false });
  const manager = f.player.getDialogueManager();
  assert.equal(manager.getCurrent()?.getItemId(), light);
  assert.equal(manager.getCurrent()?.getText(), "As you commune with the holy star, you feel the light of Saradomin preparing to fill your mind and enlighten your vision. If you submit, it will help you see through the darkness of Zamorak's evil.");
  assert.equal(f.player.getInventory().getAmount(light), 1, "asked first");
  assert.equal(sender.getVarbit(varbit), 0);
  assert.ok(!done(f, "consume-a-saradomin-s-light"));

  manager.advance();
  assert.deepEqual(core.MultiChatboxPrompt.getPending(f.player), {
    title: "Submit to the light of Saradomin?",
    options: ["Yes, let the light in.", "No, cancel."],
  });
  assert.equal(core.MultiChatboxPrompt.handleInterfaceActionClick({
    player: f.player,
    buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID,
    groupId: 219,
    slot: 1,
    action: 1,
  }), true);

  assert.equal(f.player.getInventory().getAmount(light), 0);
  assert.equal(sender.getVarbit(varbit), 1);
  assert.deepEqual(sentScripts, [[1068]]);
  assert.deepEqual(sentSounds, [[1306, 1, 0]]);
  assert.equal(manager.getCurrent()?.getItemId(), light);
  assert.equal(manager.getCurrent()?.getText(), "You submit to the light of Saradomin. Zamorak's darkness will henceforth have no effect on you.");
  assert.ok(done(f, "consume-a-saradomin-s-light"), `${f.messages}`);

  f.player.getInventory().adds(light, 1);
  PM.emitItemAction({ player: f.player, item: new core.Item(light), itemId: light, slot: 0, clickType: 1, handled: false });
  assert.equal(manager.getCurrent()?.getItemId(), light);
  assert.equal(manager.getCurrent()?.getText(), "You have already been enlightened by the light of Saradomin. Perhaps you could give it to someone else.");
  assert.equal(f.player.getInventory().getAmount(light), 1, "an already-consumed light stays in the inventory");

  const saved = PlayerSave.fromPlayer(f.player);
  const fresh = pactsCharacter(t);
  assert.equal(fresh.player.getPacketSender().getVarbit(varbit), 0, "fresh characters start without the light");
  const relogged = pactsCharacter(t);
  saved.applyToPlayer(relogged.player);
  PM.emitPlayerLogin({ player: relogged.player, username: relogged.player.getUsername(), isNewAccount: false, profile: "league" });
  assert.equal(relogged.player.getAttribute("saradomins-light:consumed"), true);
  assert.equal(relogged.player.getPacketSender().getVarbit(varbit), 1, "the saved light is restored on login");
});

test("NPC errands through real Talk-to: Arnold, the Old Nite, iron sheets, Longramble and the mushroom", (t) => {
  const f = pactsCharacter(t);
  const say = (name, stepId) => PM.emitCustomEvent("npc-dialogue:action", { player: f.player, stepId, definition: { name, getName: () => name }, handled: false });
  const inventory = f.player.getInventory();
  const manager = f.player.getDialogueManager();
  const prompt = core.MultiChatboxPrompt;
  /** Talk-to, taking the first listed option each menu offers, to the end of the chat. */
  const talk = (name, ...picks) => {
    manager.reset();
    const npc = npcAt(t, f, name, 1, 0);
    const definition = npc.getDefinition();
    PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getId(), definition, clickType: definition.getActions().indexOf("Talk-to") + 1, handled: false });
    for (let i = 0; i < 40; i++) {
      const options = prompt.getPending(f.player)?.options;
      const index = options?.findIndex((option) => picks.includes(option)) ?? -1;
      if (index >= 0) prompt.handleInterfaceActionClick({ player: f.player, buttonId: prompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1, action: index + 1 });
      else if (manager.isActive()) manager.advance();
      else break;
    }
  };
  say("Arnold Lydspor", "_sNVIa");
  assert.equal(inventory.getAmount(1965), 1);
  assert.ok(done(f, "receive-a-gift-from-arnold"), `${f.messages}`);

  talk("Camarst", "Got anything strong to drink?");
  assert.ok(!done(f, "order-a-drink-at-the-old-nite"), "no coins, no beer");
  inventory.adds(995, 10);
  talk("Camarst", "Got anything strong to drink?");
  assert.equal(inventory.getAmount(995), 8);
  assert.equal(inventory.getAmount(1917), 1);
  assert.ok(done(f, "order-a-drink-at-the-old-nite"));

  inventory.resetItems();
  f.player.setAttribute("quest.swan_song.stage", 190);
  for (let i = 0; i < 19; i++) inventory.adds(7941, 1);
  talk("Franklin Caranos", "Yes, that'll do nicely.");
  assert.equal(inventory.getAmount(995), 380);
  assert.ok(!done(f, "sell-20-iron-sheets"), "19 sheets are not 20");
  inventory.adds(7941, 1);
  talk("Franklin Caranos", "Yes, that'll do nicely.");
  assert.ok(done(f, "sell-20-iron-sheets"));

  inventory.adds(2187, 1);
  assert.ok(!done(f, "feed-longramble"));
  PM.emitCustomEvent("npc-dialogue:action", { player: f.player, npcId: 12466, stepId: "fVX5us", definition: { name: "Longramble", getName: () => "Longramble" }, handled: false });
  assert.ok(done(f, "feed-longramble"), "The Path of Glouphrie's own trade");
  say("Malignius Mortifer", "zYJA9e");
  assert.ok(done(f, "become-a-mushroom"));
});

test("a deposit counts for Peer only through Peer's box", (t) => {
  const f = pactsCharacter(t);
  f.player.getInterfaceId = () => 192; // the fixture has no client to hold the box open
  const deposit = (source) => {
    PM.emitCustomEvent("bank:open-deposit-box", { player: f.player, source });
    f.player.getInventory().adds(995, 5);
    PM.emitInterfaceActionClick({ player: f.player, buttonId: (192 << 16) | 31, action: 1, handled: false });
  };
  deposit(undefined);
  assert.ok(!done(f, "deposit-an-item-using-peer-the-seer"), "an ordinary box is not Peer");
  deposit("peer-the-seer");
  assert.ok(done(f, "deposit-an-item-using-peer-the-seer"), `${f.messages}`);
});

test("headbang beside Ket'sal K'uk (emote slot 15)", async (t) => {
  const f = pactsCharacter(t);
  await emote(f, 15);
  assert.ok(!done(f, "headbang-with-ket-sal-k-uk"), "nobody to headbang with");
  npcAt(t, f, "Ket'sal K'uk", 1, 0);
  await emote(f, 15);
  assert.ok(done(f, "headbang-with-ket-sal-k-uk"));
});

test("a Penguin Agility lap needs its sections in order: the pool, the stones, the ice, then the fence door", async (t) => {
  const f = pactsCharacter(t, [2653, 4039, 1], [8]);
  f.player.setAttribute("quest.cold_war.stage", 105);
  const at = (x, y, z = 1) => { f.player.moveTo(new core.Location(x, y, z)); f.player.needsPlacement = false; };
  const click = (id, x, y) => PM.emitObjectInteraction({ player: f.player, objectId: id, option: "Cross", clickType: 1, location: { x, y, z: 1 },
    object: { getId: () => id, getDefinition: () => undefined, getLocation: () => new core.Location(x, y, 1) }, handled: false });
  // The fence gate is a pass-through gate in Doors, which asks the quest first (door:toggle).
  const gate = () => PM.emitCustomEvent("door:toggle", { player: f.player, objectId: 21172, clickType: 1, location: { x: 2652, y: 4039, z: 1 },
    object: { getId: () => 21172, getLocation: () => new core.Location(2652, 4039, 1) }, handled: false });
  const random = Math.random;
  Math.random = () => 0.99; // no slip
  t.after(() => { Math.random = random; });
  at(2653, 4039);
  gate();
  await ticks(f, 3);
  assert.ok(!done(f, "complete-the-penguin-agility-course"), "the door alone is no lap");
  // Out of the crusher pool's exit: section 1.
  at(2630, 4057, 0);
  const exit = new core.Location(2629, 4057, 0);
  f.player.moveTo(exit);
  PM.emitPlayerLocationChange({ player: f.player, previous: new core.Location(2630, 4057, 0), location: exit });
  assert.equal(f.player.getLocation().getZ(), 1, `${f.player.getLocation()}`);
  // The last jump stone: section 2.
  at(2635, 4063);
  click(21133, 2635, 4065);
  await ticks(f, 4);
  // The last glitter: section 3.
  at(2665, 4070);
  click(21155, 2664, 4070);
  await ticks(f, 4);
  at(2653, 4039);
  gate();
  await ticks(f, 3);
  assert.ok(done(f, "complete-the-penguin-agility-course"), `${f.messages.slice(-3)}`);
  assert.equal(f.player.getAttribute("cold-war:penguin-laps"), 1);
});

test("an ent's flower stepped on; an ent seed exchanged for a nest", (t) => {
  const f = pactsCharacter(t);
  const Trails = require("../plugins/minigames/valetotems/Trails.ValeTotems");
  Trails.step(f.player, { parts: [{}], ent: {} }, 0);
  assert.ok(done(f, "step-onto-an-ent-trail"), `${f.messages}`);
  const inventory = f.player.getInventory();
  const use = (spawnId) => {
    const npc = core.NPC.create(spawnId, f.player.getLocation().clone());
    if (spawnId === core.CacheDefinitions.getNpcId("ent_totems_ent_destination_1"))
      assert.notEqual(npc.getContentId(f.player), spawnId, "the packet carries the resolved variant");
    return PM.emitItemOnNpc({ player: f.player, target: npc, item: new core.Item(31018), itemId: 31018,
      definition: npc.getCurrentDefinition(f.player), npcId: npc.getContentId(f.player), slot: 0, handled: false });
  };
  const ent = core.CacheDefinitions.getNpcId("ent_totems_ent_destination_1");
  inventory.adds(31018, 5);
  use(7234); // the Woodcutting Guild's
  assert.equal(inventory.getAmount(31018), 5, "only the Vale Totems ents");
  for (let i = 0; i < 27; i++) inventory.adds(item("Logs"), 1);
  use(ent);
  assert.equal(inventory.getAmount(31018), 5, "no room for the nest");
  assert.ok(!done(f, "exchange-an-ent-seed-with-an-ent"));
  inventory.resetItems();
  inventory.adds(31018, 1);
  use(ent);
  assert.equal(inventory.getAmount(31018), 0);
  assert.ok([5074, 22798, 5070, 5071, 5072].some((id) => inventory.getAmount(id) === 1));
  assert.ok(done(f, "exchange-an-ent-seed-with-an-ent"));
});

// Wiki (Ent seed): one of six results is a clue nest. It names no tier, so the nest is a beginner one; a player
// who already owns that tier's clue gets another nest, and the other results still come at the other draws.
test("an ent seed can be exchanged for a clue nest, or another nest for a player who owns that clue", (t) => {
  const f = pactsCharacter(t);
  const inventory = f.player.getInventory();
  const I = core.ItemIdentifiers;
  const ent = core.NPC.create(core.CacheDefinitions.getNpcId("ent_totems_ent_destination_1"), f.player.getLocation().clone());
  const exchange = () => PM.emitItemOnNpc({ player: f.player, target: ent, item: new core.Item(31018), itemId: 31018,
    definition: ent.getCurrentDefinition(f.player), npcId: ent.getContentId(f.player), slot: 0, handled: false });
  const nests = () => [5074, 22798, 5070, 5071, 5072].filter((id) => inventory.getAmount(id) > 0);
  const nestOrBox = () => [I.CLUE_NEST_BEGINNER_, I.SCROLL_BOX_BEGINNER_].filter((id) => inventory.getAmount(id) > 0);
  const random = t.mock.method(Math, "random", () => 0.99);
  inventory.adds(31018, 2);
  exchange();
  assert.equal(inventory.getAmount(31018), 1);
  assert.equal(nestOrBox().length, 1, `the sixth result is a beginner clue nest or scroll box: ${inventory.getItems().map((i) => i?.getId())}`);
  assert.deepEqual(nests(), [], "no other nest with it");
  assert.ok(done(f, "exchange-an-ent-seed-with-an-ent"));
  exchange();
  assert.equal(inventory.getAmount(31018), 0);
  assert.equal(nests().length, 1, "owning that tier's clue, the next clue-nest draw gives another nest");

  // After X Marks the Spot the clue nest is a scroll box, and its empty nest falls to the ground.
  inventory.resetItems();
  inventory.adds(31018, 1);
  const dropped = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, payload) => {
    emit(name, payload);
    if (name === "quest:is-complete" && payload.key === "x_marks_the_spot") payload.complete = true;
  });
  t.mock.method(core.ItemOnGroundManager, "registers", (_player, item) => dropped.push(item.getId()));
  exchange();
  assert.deepEqual(nestOrBox(), [I.SCROLL_BOX_BEGINNER_]);
  assert.deepEqual(dropped, [I.BIRD_NEST_6], "the empty nest drops");
  random.mock.restore();
});

test("the Chasm of Fire's recorded lift rides down to the third level", async (t) => {
  core.RegionManager.loadMapFiles(1437, 10094);
  core.RegionManager.loadMapFiles(1458, 10075);
  const f = pactsCharacter(t, [1437, 10094, 0], [20]);
  const ride = async (x, y, z) => {
    f.player.moveTo(new core.Location(x, y, z));
    f.player.needsPlacement = false;
    await send(f, { type: "object_option", id: 30258, x, y, clickType: 1 }, 6);
  };
  await ride(1437, 10094, 2);
  assert.equal(f.player.getLocation().getZ(), 1, `${f.player.getLocation()} ${f.messages}`);
  assert.ok(!done(f, "enter-level-3-of-the-chasm-of-fire"));
  await ride(1458, 10075, 1);
  assert.equal(f.player.getLocation().getZ(), 0);
  assert.ok(done(f, "enter-level-3-of-the-chasm-of-fire"), `${f.messages}`);
});

test("a desert bandit takes offence at a god item, once", (t) => {
  const f = pactsCharacter(t, [3170, 2980, 0], [6]);
  const bandit = npcAt(t, f, "Bandit", 1, 0);
  const shouts = [];
  t.mock.method(bandit, "forceChat", (line) => shouts.push(line));
  const hit = () => PM.emitCombatHitResolved({ attacker: f.player, target: bandit, hit: { getSpell: () => null, getCombatType: () => core.CombatType.MELEE,
    getTotalDamage: () => 0, isAccurate: () => false, getHandleAfterHitEffects: () => false, getHits: () => [] } });
  hit();
  assert.deepEqual(shouts, [], "no god item, no offence");
  f.player.getEquipment().set(core.Equipment.AMULET_SLOT, new core.Item(item("Holy symbol")));
  hit();
  hit();
  assert.deepEqual(shouts, ["Time to die, Saradominist filth!"]);
  assert.ok(done(f, "offend-some-bandits"), `${f.messages}`);
});

test("Fishing Guild: the real door turns away 67 Fishing and credits coming in at 68", async (t) => {
  const f = pactsCharacter(t, [2611, 3393, 0], [1, 4]);
  core.RegionManager.loadMapFiles(2611, 3394);
  const click = () => send(f, { type: "object_option", id: 20925, x: 2611, y: 3394, clickType: 1 }, 4);
  const level = (value) => f.player.getSkillManager().setCurrentLevels(core.Skill.FISHING, value);
  level(67);
  await click();
  assert.ok(f.player.getDialogueManager().getCurrent()?.getText().startsWith("Hello, only the top fishers"), `${f.messages}`);
  assert.ok(!done(f, "enter-the-fishing-guild"));
  f.player.getDialogueManager().reset();
  level(68);
  await click();
  assert.ok(done(f, "enter-the-fishing-guild"), `${f.player.getLocation()} ${f.messages}`);
});

test("Inferior Demonbane as the final blow; a trip between two grown spirit trees", (t) => {
  const f = pactsCharacter(t);
  killWith(f, "Lesser demon", { spell: core.CombatSpells.DARK_DEMONBANE });
  assert.ok(!done(f, "inferior-demonslaying"));
  killWith(f, "Lesser demon", { spell: core.CombatSpells.INFERIOR_DEMONBANE });
  assert.ok(done(f, "inferior-demonslaying"), `${f.messages}`);
  const trip = (planted, fromPlanted) => PM.emitCustomEvent("spirit-trees:travelled", { player: f.player, tree: "Hosidius", planted, fromPlanted });
  trip(true, false);
  trip(false, true);
  assert.ok(!done(f, "travel-between-your-spirit-trees"));
  trip(true, true);
  assert.ok(done(f, "travel-between-your-spirit-trees"));
});

test("places: a real cup of tea drunk in Auburn Valley (RSProx 237/1104 tick 1286)", async (t) => {
  // Two characters: a second sip on one would wait on the eat delay.
  const drinkAt = async (at) => {
    const f = pactsCharacter(t, at, [1, 21]);
    f.player.getInventory().adds(1978, 1);
    const [held] = f.player.getInventory().getItems();
    assert.ok(PM.emitItemAction({ player: f.player, item: held, itemId: 1978, slot: 0, clickType: 1, handled: false }), "the real Food takes the Drink");
    await ticks(f, 6);
    assert.equal(f.player.getInventory().getAmount(1978), 0, "drunk");
    return done(f, "drink-a-cup-of-tea-in-auburn-valley");
  };
  assert.ok(!(await drinkAt([1500, 5608, 0])), "not in the valley");
  assert.ok(await drinkAt([1368, 3317, 0]), "on the recorded tile");
  assert.ok(!(await drinkAt([1380, 3352, 0])), "not in Auburnvale (the Wiki's task note)");
});

test("places: exactly 14 Prayer restored in Hosidius, steel smithed at Kourend Castle", (t) => {
  const f = pactsCharacter(t, [1743, 3500, 0], [1, 10, 20]);
  const prayed = (restored) => PM.emitCustomEvent("altars:prayed", { player: f.player, restored });
  prayed(13);
  prayed(15);
  assert.ok(!done(f, "restore-14-prayer-points-in-hosidius"), "exactly 14");
  prayed(14);
  assert.ok(done(f, "restore-14-prayer-points-in-hosidius"));
  const smith = (metal) => PM.emitCustomEvent("smithing:success", { player: f.player, metal, itemId: 1 });
  smith("steel");
  assert.ok(!done(f, "smith-steel-in-kourend-castle"), "Hosidius is not the castle");
  f.player.moveTo(new core.Location(1596, 3663, 0));
  smith("iron");
  assert.ok(!done(f, "smith-steel-in-kourend-castle"));
  smith("steel");
  assert.ok(done(f, "smith-steel-in-kourend-castle"), `${f.messages}`);
});

test("places: 15 Vorkath without leaving Ungael; leaving starts the count again", (t) => {
  const f = pactsCharacter(t, [2272, 4058, 0], [1, 8]);
  const go = (x, y) => { f.player.moveTo(new core.Location(x, y, 0)); f.player.needsPlacement = false; ticks(f, 2); };
  for (let i = 0; i < 14; i++) kill(f, "Vorkath");
  go(2640, 3693); // Rellekka
  go(2272, 4058);
  kill(f, "Vorkath");
  assert.ok(!done(f, "defeat-vorkath-15-times-without-leaving"), "the 14 before leaving are gone");
  for (let i = 0; i < 14; i++) kill(f, "Vorkath");
  assert.ok(done(f, "defeat-vorkath-15-times-without-leaving"), `${f.messages}`);
});

test("a Port Sarim jail pirate counts in the cells, not elsewhere", (t) => {
  const outside = pactsCharacter(t, [3040, 3240, 0], [3]);
  killWith(outside, "Pirate");
  assert.ok(!done(outside, "defeat-a-port-sarim-prisoner"));
  const f = pactsCharacter(t, [3012, 3188, 0], [3]);
  killWith(f, "Pirate");
  assert.ok(done(f, "defeat-a-port-sarim-prisoner"), `${f.messages}`);
});

test("wyrm bones buried by the Colossal Wyrm Remains", (t) => {
  const f = pactsCharacter(t, [1640, 2915, 0], [21]);
  PM.emitCustomEvent("prayer:buried", { player: f.player, itemId: item("Wyrm bones") });
  assert.ok(done(f, "bury-some-wyrm-bones-near-a-wyrm-skeleton"), `${f.messages}`);
});

test("the League-only TzHaar-Ket-Rak challenge counts in leagues IV, V and VI", (t) => {
  for (const [type, id] of [[4, "complete-tzhaar-ket-raks-special-challenge"], [5, "complete-tzhaar-ket-rak-s-special-challenge"]]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", type);
    PM.emitCustomEvent("tzhaar-ket-rak:challenge-completed", { player: f.player, number: 8 });
    assert.ok(done(f, id), `league ${type}`);
  }
});

test("Galvek's Pool of Dreams rematch keeps all items through a real player death", (t) => {
  const f = pactsCharacter(t, [2466, 2845, 0], [1, 2, 4, 7]);
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Dragon Slayer II");
  quest.setStage(f.player, quest.completionValue);
  PM.emitObjectInteraction({ player: f.player, objectId: 31825, option: "Reminisce", clickType: 1,
    location: f.player.getLocation(), object: { getId: () => 31825, getDefinition: () => undefined,
      getLocation: () => f.player.getLocation() }, handled: false });
  assert.equal(f.player.getAttribute("dragon-slayer-ii:galvek-rematch"), true);
  const names = ["Lobster", "Abyssal whip", "Rune platebody", "Coins", "Shark"];
  for (const name of names) f.player.getInventory().adds(item(name), 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  for (let i = 0; i < 8; i++) core.TaskManager.process();
  for (const name of names) assert.equal(f.player.getInventory().getAmount(item(name)), 1, `${name} kept`);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2466, 2845]);
  assert.equal(f.player.getAttribute("dragon-slayer-ii:galvek-rematch"), false);

});

test("Galvek's Pool of Dreams rematch keeps all items when Galvek dies during the death animation", (t) => {
  const f = pactsCharacter(t, [2466, 2845, 0], [1, 2, 4, 7]);
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Dragon Slayer II");
  quest.setStage(f.player, quest.completionValue);
  PM.emitObjectInteraction({ player: f.player, objectId: 31825, option: "Reminisce", clickType: 1,
    location: f.player.getLocation(), object: { getId: () => 31825, getDefinition: () => undefined,
      getLocation: () => f.player.getLocation() }, handled: false });
  assert.equal(f.player.getAttribute("dragon-slayer-ii:galvek-rematch"), true);
  const names = ["Lobster", "Abyssal whip", "Rune platebody", "Coins", "Shark"];
  for (const name of names) f.player.getInventory().adds(item(name), 1);
  f.player.setHitpoints(0);
  f.player.appendDeath();
  core.TaskManager.process();
  const quests = require("../plugins/quests/quests/DragonSlayerII.Quest")._test;
  quests.handleNpcDeath({ killer: f.player, npc: f.player.getAttribute("dragon-slayer-ii:instance-boss") });
  assert.ok(f.messages.some((m) => String(m).includes("the memory fades")), "the kill landed mid-death");
  for (let i = 0; i < 8; i++) core.TaskManager.process();
  for (const name of names) assert.equal(f.player.getInventory().getAmount(item(name)), 1, `${name} kept`);
  assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [2466, 2845]);
  assert.equal(f.player.getAttribute("dragon-slayer-ii:galvek-rematch"), false);

});

test("Galvek's queued deck damage does not follow the player to the pool", (t) => {
  const f = pactsCharacter(t, [2466, 2845, 0], [1, 2, 4, 7]);
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Dragon Slayer II");
  quest.setStage(f.player, quest.completionValue);
  PM.emitObjectInteraction({ player: f.player, objectId: 31825, option: "Reminisce", clickType: 1,
    location: f.player.getLocation(), object: { getId: () => 31825, getDefinition: () => undefined,
      getLocation: () => f.player.getLocation() }, handled: false });
  const queue = f.player.getCombat().getHitQueue();
  queue.addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]);
  const quests = require("../plugins/quests/quests/DragonSlayerII.Quest")._test;
  quests.handleNpcDeath({ killer: f.player, npc: f.player.getAttribute("dragon-slayer-ii:instance-boss") });
  assert.equal(queue.getAccumulatedDamage?.() ?? queue.pendingDamage.length, 0);
});

for (const type of [4, 5]) test(`pan an uncut jade from the Digsite tray, pickpocket a H.A.M. member or a Hero (league type ${type}; rsprox 70 t1310 is the tray Search and 1723 t8665 the H.A.M. pickpocket, both Raging Echoes recordings)`, (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", type);
  f.player.getInventory().setItem(0, new core.Item(679, 1)); // a full panning tray
  const search = () => PM.emitItemAction({ player: f.player, item: f.player.getInventory().forSlot(0), itemId: 679, slot: 0, clickType: 2, handled: false });
  t.mock.method(Math, "random", () => 12 / 40 + 0.01); // an opal (bound 14); the jade is 14-16
  search();
  assert.equal(f.player.getInventory().getAmount(item("Uncut jade")), 0, "an opal is no jade");
  assert.ok(!done(f, "pan-for-an-uncut-jade"));
  f.player.getInventory().setItem(0, new core.Item(679, 1));
  Math.random.mock.mockImplementation(() => 15 / 40);
  search();
  assert.equal(f.player.getInventory().getAmount(item("Uncut jade")), 1, f.messages.join(" | "));
  assert.ok(done(f, "pan-for-an-uncut-jade"));
  PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "H.A.M. member" });
  PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "hero" });
  assert.ok(done(f, "pickpocket-a-h-a-m-member") && done(f, "pickpocket-a-hero"), f.messages.slice(-3).join(" | "));
});

for (const type of [2, 4, 5]) test(`waka canoe, bullseye lantern lit, 4 runes from 1 essence (league type ${type}; the recordings rsprox 1723 t9318, 95 t1895, 1757 t18632 are Raging Echoes', rev 227)`, (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", type);
  PM.emitCustomEvent("canoes:shaped", { player: f.player, shape: "dugout" });
  assert.ok(!done(f, "build-a-waka-canoe"));
  PM.emitCustomEvent("canoes:shaped", { player: f.player, shape: "waka" });
  assert.ok(done(f, "build-a-waka-canoe"));
  PM.emitCustomEvent("oil-lights:lit", { player: f.player, itemId: 4539 }); // OIL_LANTERN_3, a lit oil lantern: another name
  assert.ok(!done(f, "light-a-bullseye-lantern"));
  PM.emitCustomEvent("oil-lights:lit", { player: f.player, itemId: 4550 });
  assert.ok(done(f, "light-a-bullseye-lantern"));
  PM.emitCustomEvent("runecrafting:success", { player: f.player, rolls: 10, runeId: 556, amountPerEssence: 3, runeAmount: 30 });
  assert.ok(!done(f, "craft-4-runes-with-1-essence"));
  PM.emitCustomEvent("runecrafting:success", { player: f.player, rolls: 10, runeId: 556, amountPerEssence: 4, runeAmount: 40 });
  assert.ok(done(f, "craft-4-runes-with-1-essence"));
});

test("Trailblazer Reloaded: Resurrect Crops completes its task only when the crop is restored (through the real spell)", (t) => {
  const Data = require("../plugins/skills/farming/Data.Farming");
  const Model = require("../plugins/skills/farming/Model.Farming");
  const Patches = require("../plugins/skills/farming/Patches.Farming");
  const FarmingCore = require("../plugins/skills/farming/Core.Farming");
  const Spells = require("../plugins/skills/farming/Spells.Farming");
  FarmingCore.init({ core });
  Data.initializeFarmingData();
  const spell = core.CacheDefinitions.getSpellByName("Resurrect Crops");
  const patch = Data.CACHE.patches.find((each) => each.type === Data.CROPS.get("RANARR").type);
  const setup = (status) => {
    const f = pactsCharacter(t, [patch.x, patch.y, patch.z], [1, 2, 4, 7, 20]);
    f.player.setAttribute("league:type", 4);
    const skills = f.player.getSkillManager();
    skills.setMaxLevels(core.Skill.MAGIC, 99, false).setExperiences(core.Skill.MAGIC, 13034431, false).setCurrentLevels(core.Skill.MAGIC, 78, false);
    f.player.setSpellbook(core.MagicSpellbook.ARCEUUS);
    for (const [name, count] of [["Earth rune", 25], ["Blood rune", 8], ["Nature rune", 12], ["Soul rune", 8]]) f.player.getInventory().add(new core.Item(Data.itemId(name), count), false);
    const farm = { offset: 0, patches: {}, tools: {} };
    farm.patches[Data.patchKey(patch)] = { ...Model.emptyPatch(Date.now(), farm), crop: "RANARR", stage: 2, status, resurrected: false, checked: false };
    f.player.setAttribute(Patches.FARM_ATTRIBUTE, farm);
    return f;
  };
  const cast = (f) => Spells.farmingSpell({ player: f.player, spellWidget: spell.widgetId, spellItemId: spell.itemId, spellId: spell.widgetId, handled: false }, patch);
  t.mock.method(FarmingCore.MapObjects, "get", () => null);
  const roll = t.mock.method(Math, "random", () => 0.99);
  const failed = setup("dead");
  cast(failed);
  assert.ok(failed.messages.some((line) => /The spell fails/.test(line)), "the roll fails");
  assert.ok(!done(failed, "cast-resurrect-crops"), "a failed cast clears the crop and does not count");
  roll.mock.mockImplementation(() => 0);
  const restored = setup("dead");
  cast(restored);
  assert.ok(restored.messages.some((line) => /You restore the crop to life/.test(line)));
  assert.ok(done(restored, "cast-resurrect-crops"), restored.messages.join(" | "));
  const order = restored.messages.findIndex((line) => /You restore the crop/.test(line)) < restored.messages.findIndex((line) => /Cast Resurrect Crops/.test(line));
  assert.ok(order, "the task line follows the restore line");
  const growing = setup("growing");
  cast(growing);
  assert.ok(growing.messages.includes("You cannot resurrect this crop."), "without the relic a living crop is refused");
  assert.ok(!done(growing, "cast-resurrect-crops"));
  // Farmer's Fortune (a tier 6 relic whose crops never die): the Wiki lets the spell be cast on any patch to complete the task.
  const fortune = setup("growing");
  const relic = require("../plugins/modes/leaguerelics/Common.LeagueRelics");
  t.mock.method(relic, "effectActive", (player, effect) => player === fortune.player && effect === relic.data.effects.farmersFortune);
  cast(fortune);
  assert.ok(done(fortune, "cast-resurrect-crops"), fortune.messages.join(" | "));
});

test("Trailblazer Reloaded shares the deeds of its identical Demonic Pacts tasks", (t) => {
  const triggers = require("../plugins/modes/data/league-task-triggers.json");
  const shared = ["become-a-mushroom", "give-thurgo-a-redberry-pie", "deposit-an-item-using-peer-the-seer", "order-a-drink-at-the-old-nite", "enter-the-fishing-guild", "sell-20-iron-sheets", "feed-a-ghast-some-sweets", "ring-all-of-the-prifddinas-bells", "complete-the-penguin-agility-course", "headbang-with-ket-sal-k-uk", "smelt-a-mithril-bar-in-a-volcanic-fissure", "destroy-the-one-ring-to-rule-them-all", "feed-longramble", "obtain-every-hallowed-tool", "find-every-memoriam-crystal", "enter-the-farming-guild-s-high-tier", "add-a-jar-to-a-display-case", "travel-between-your-spirit-trees", "defeat-awakened-duke-sucellus", "defeat-vorkath-15-times-without-leaving", "enhance-a-trident-of-the-seas", "complete-the-hallowed-sepulchre-in-6-30"];
  const leagues = require("../plugins/modes/data/league-tasks.json").leagues;
  const theirs = (id) => [6, 5].map((n) => triggers[n][id] ?? leagues[n].tasks.find((task) => task.id === id)?.trigger).find(Boolean);
  for (const id of shared) assert.deepEqual(triggers[4][id], theirs(id), id);
  const f = pactsCharacter(t, [2650, 3400, 0], [1, 2, 4, 7, 3, 5, 8, 11, 20]);
  f.player.setAttribute("league:type", 4);
  PM.emitCustomEvent("fishing-guild:entered", { player: f.player });
  PM.emitCustomEvent("penguin-agility:lap", { player: f.player });
  // Trailblazer Reloaded names the Draynor Manor cabbage (1967), not any cabbage (the Pacts row is any Cabbage).
  assert.deepEqual(triggers[4]["eat-a-magic-cabbage"], { kind: "deed", event: "food:eaten", where: { itemId: 1967 }, count: 1 });
  PM.emitCustomEvent("food:eaten", { player: f.player, itemId: 1965 });
  assert.ok(!done(f, "eat-a-magic-cabbage"), "an ordinary cabbage is not the magic one");
  PM.emitCustomEvent("food:eaten", { player: f.player, itemId: 1967 });
  assert.ok(done(f, "eat-a-magic-cabbage"), f.messages.join(" | "));
  assert.ok(done(f, "enter-the-fishing-guild") && done(f, "complete-the-penguin-agility-course"), `${f.messages.slice(-3)}`);
});

test("Trailblazer Reloaded: through the Al Kharid gate and into Puro-Puro from a Gielinor crop circle (not Zanaris; rsprox 67 tick 78, 1000175 tick 1086)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 4);
  // The gate's own emit is driven in wooden-gate.test.cjs; here the event maps to the task.
  PM.emitCustomEvent("al-kharid-gate:crossed", { player: f.player });
  assert.ok(done(f, "go-through-the-al-kharid-gate"));
  assert.ok(!done(f, "enter-puro-puro-from-gielinor"));
  // Entering from Zanaris (the only circle here) is not "from Gielinor", whatever the place says.
  f.player.setAttribute("league:areas", [1, 2, 3, 4, 5, 6, 7, 8, 9, 21]);
  f.player.moveTo(new core.Location(2590, 4320, 0));
  PM.emitPlayerProcess({ player: f.player });
  PM.emitCustomEvent("impetuous-impulses:entered", { player: f.player, mainland: false });
  assert.ok(!done(f, "enter-puro-puro-from-gielinor"), "Zanaris's circle does not count");
  PM.emitCustomEvent("impetuous-impulses:entered", { player: f.player, mainland: true });
  assert.ok(done(f, "enter-puro-puro-from-gielinor"), f.messages.slice(-2).join(" | "));
});

for (const type of [2, 4, 5]) test(`enter: the Cooks' Guild west of Varrock, by the Wiki's outline (Enter the Cooks' Guild; rsprox 75 tick 15313, league type ${type})`, (t) => {
  const f = pactsCharacter(t, [3140, 3430, 0], [1]);
  f.player.setAttribute("league:type", type);
  f.player.moveTo(new core.Location(3140, 3430, 0));
  PM.emitPlayerProcess({ player: f.player });
  assert.ok(!done(f, "enter-the-cooks-guild"), "outside its door");
  f.player.moveTo(new core.Location(3142, 3450, 0));
  PM.emitPlayerProcess({ player: f.player });
  assert.ok(done(f, "enter-the-cooks-guild"), "inside its walls");
});

test("Leagues II (Trailblazer League 2020): its Wiki catalog is the type 2 task list, and a derived trigger completes a task", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 2);
  const list = { player: f.player, league: null };
  PM.emitCustomEvent("league:profile", list);
  assert.equal(list.league, 2);
  const tasks = require("../plugins/modes/data/league-tasks.json").leagues[2].tasks;
  assert.equal(tasks.length, 963);
  assert.ok(tasks.filter((task) => task.trigger).length > 600, "most tasks get a derived trigger");
  PM.emitPlayerLevelUp({ player: f.player, skill: core.Skill.WOODCUTTING, oldLevel: 1, newLevel: 2 });
  assert.ok(done(f, "achieve-your-first-level-up"), f.messages.join(" | "));
});

test("Leagues II overlay: a task the Wiki words like a later league's takes its trigger (Cast Home Teleport, Bury Some Bones)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 2);
  const { leagues } = require("../plugins/modes/data/league-tasks.json");
  const overlay = require("../plugins/modes/data/league-task-triggers.json")["2"];
  assert.ok(Object.keys(overlay).length > 150);
  const ids = new Set(leagues[2].tasks.map((task) => task.id));
  for (const id of Object.keys(overlay)) assert.ok(ids.has(id), id);
  assert.deepEqual(overlay["cast-home-teleport"], { kind: "deed", event: "magic:home-teleport-landed", count: 1 });
});

test("Leagues II overlay, second batch: differently worded twins take the later leagues' trigger (a Falador lap, Zenyte jewellery)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 2);
  const overlay = require("../plugins/modes/data/league-task-triggers.json")["2"];
  assert.deepEqual(overlay["complete-the-falador-agility-course"], { kind: "agility-laps", courses: ["falador"], count: 1 });
  assert.equal(overlay["equip-all-zenyte-jewelry"].kind, "equip-each");
  PM.emitCustomEvent("runecrafting:success", { player: f.player, rolls: 1, runeId: 556, amountPerEssence: 1, runeAmount: 1 });
  assert.ok(done(f, "craft-any-rune"), f.messages.slice(-2).join(" | "));
});

test("Leagues II has its own area map: Varrock is Misthalin (area 1) and an area-bound trigger completes there", (t) => {
  const f = pactsCharacter(t, [3213, 3424, 0], [1]);
  f.player.setAttribute("league:type", 2);
  const query = { x: 3213, y: 3424, league: 2, area: null };
  PM.emitCustomEvent("league:area-at", query);
  assert.equal(query.area, 1);
  const kourend = { x: 1640, y: 3670, league: 2, area: null };
  PM.emitCustomEvent("league:area-at", kourend);
  assert.equal(kourend.area, 20, "Kourend's squares are owned, but the league offers no way to unlock it");
  assert.ok(!require("../plugins/modes/data/league-areas.json").leagues[2].areas.includes(20));
  f.player.setAttribute("league:areas", [1, 2]);
  const steal = () => PM.emitCustomEvent("thieving:success", { player: f.player, method: "stall", stall: "Tea stall", itemId: item("Cup of tea"), objectId: 635 });
  f.player.moveTo(new core.Location(2965, 3380, 0));
  steal();
  assert.ok(!done(f, "steal-from-the-varrock-tea-stall"), "a tea stall in Falador is not Varrock's");
  f.player.moveTo(new core.Location(3270, 3410, 0));
  steal();
  assert.ok(done(f, "steal-from-the-varrock-tea-stall"), f.messages.join(" | "));
});

test("Trailblazer Reloaded, Varrock: pet a stray dog (rsprox 1723 tick 10337), refuse exotic bones, slash a web in the sewers (rsprox 1704 tick 661)", async (t) => {
  core.RegionManager.loadMapFiles(3210, 3420);
  const f = pactsCharacter(t, [3210, 3420, 0], [1]);
  f.player.setAttribute("league:type", 4);
  f.player.moveTo(new core.Location(3210, 3420, 0));
  f.player.needsPlacement = false;
  const dog = npcBeside(t, f, "Stray dog", "pet");
  // Cat ears: the dog barks and backs away (Wiki), so no pet happens and the task is not awarded.
  f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(core.ItemIdentifiers.CAT_EARS, 1));
  await send(f, { type: "npc_option", index: dog.npc.getIndex(), clickType: dog.clickType }, 8);
  assert.ok(!done(f, "pet-a-stray-dog-in-varrock"), `refused with cat ears: ${f.messages}`);
  f.player.getEquipment().setItem(core.Equipment.HEAD_SLOT, new core.Item(-1, 0));
  await send(f, { type: "npc_option", index: dog.npc.getIndex(), clickType: dog.clickType }, 8);
  assert.ok(done(f, "pet-a-stray-dog-in-varrock"), `petted: ${f.messages}`);
  const bones = item("Shaikahan bones");
  f.player.getInventory().setItem(0, new core.Item(bones, 1));
  assert.ok(!done(f, "try-and-feed-a-stray-dog-something-exotic"));
  await send(f, { type: "item_on_npc", targetIndex: dog.npc.getIndex(), itemId: bones, slot: 0, widgetId: 149 << 16 }, 6);
  assert.ok(done(f, "try-and-feed-a-stray-dog-something-exotic"), f.messages.join(" | "));
  assert.equal(f.player.getInventory().getAmount(bones), 1, "the bones are kept");
  const web = new core.GameObject(733, new core.Location(3211, 3420, 0), 10, 0, null);
  core.ObjectManager.register(web, true);
  t.after(() => { try { core.ObjectManager.deregister(web, true); } catch { /* slashed */ } });
  f.player.getInventory().add(new core.Item(item("Knife"), 1), true);
  t.mock.method(Math, "random", () => 0);
  PM.emitObjectInteraction({ player: f.player, objectId: 733, option: "Slash", clickType: 1, location: web.getLocation(), x: 3211, y: 3420, z: 0,
    object: web, definition: core.ObjectDefinition.forId(733), handled: false });
  assert.ok(!done(f, "slash-a-web-in-varrock-sewers"), "live awards it when the web turns slashed, 2 ticks on (rsprox 1704 t659 -> t661)");
  await ticks(f, 3);
  assert.ok(done(f, "slash-a-web-in-varrock-sewers"), f.messages.join(" | "));
});

test("Trailblazer Reloaded siblings of Demonic Pacts deeds: Sepulchre 8:00, Farming Guild mid tier, Blast Mine adamantite", (t) => {
  const f = pactsCharacter(t, [2650, 3400, 0], [1, 2, 4, 7, 5, 8, 20]);
  f.player.setAttribute("league:type", 4);
  const emit = (name, payload) => PM.emitCustomEvent(name, { player: f.player, ...payload });
  emit("hallowed-sepulchre:floor-completed", { floor: 5, time: 801 });
  assert.ok(!done(f, "complete-the-hallowed-sepulchre-in-8-00"));
  emit("hallowed-sepulchre:floor-completed", { floor: 5, time: 800 });
  assert.ok(done(f, "complete-the-hallowed-sepulchre-in-8-00"));
  emit("farming-guild:tier-entered", { level: 85 });
  assert.ok(!done(f, "enter-the-farming-guild-s-mid-tier"));
  emit("farming-guild:tier-entered", { level: 65 });
  assert.ok(done(f, "enter-the-farming-guild-s-mid-tier"));
  emit("blast-mine:ore-collected", { itemId: 452, amount: 1 });
  assert.ok(!done(f, "obtain-adamantite-ore-at-the-blast-mine"), "runite is the other task");
  emit("blast-mine:ore-collected", { itemId: 449, amount: 1 });
  assert.ok(done(f, "obtain-adamantite-ore-at-the-blast-mine"));
  const triggers = require("../plugins/modes/data/league-task-triggers.json")[4];
  assert.deepEqual(triggers["kill-8-penguins-within-5-seconds"].window, { count: 8, ticks: 8 });
  assert.deepEqual(triggers["kill-three-chickens-in-6-seconds"].window, { count: 3, ticks: 10 });
});

test("Trailblazer Reloaded: Inferior Demonbane kills a demon, but an Imp does not count (Wiki)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 4);
  const spell = core.CombatSpells.INFERIOR_DEMONBANE;
  killWith(f, "Imp", { spell });
  assert.ok(!done(f, "inferior-demonbane-demon-kill"), "imps are excluded");
  killWith(f, "Lesser demon", { spell });
  assert.ok(done(f, "inferior-demonbane-demon-kill"), f.messages.join(" | "));
});

for (const type of [2, 5]) test(`Leagues ${type === 2 ? "II" : "V (Raging Echoes)"}: only a Varrock guard completes the Varrock task, in Misthalin (rsprox 95 tick 1219, Leagues V)`, (t) => {
  const f = pactsCharacter(t, [3213, 3424, 0], [1, 3]);
  f.player.setAttribute("league:type", type);
  const pick = (npcId) => PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "Guard", npcId });
  f.player.moveTo(new core.Location(2965, 3380, 0)); // Falador: Asgarnia
  f.player.needsPlacement = false;
  pick(11915);
  assert.ok(!done(f, "pickpocket-a-varrock-guard"), "not in Falador");
  f.player.moveTo(new core.Location(3093, 3516, 0)); // Edgeville: Misthalin, but its Guard is NPC 3254
  f.player.needsPlacement = false;
  pick(3254);
  assert.ok(!done(f, "pickpocket-a-varrock-guard"), "an Edgeville guard is not a Varrock one");
  f.player.moveTo(new core.Location(3213, 3424, 0));
  f.player.needsPlacement = false;
  pick(11915);
  assert.ok(done(f, "pickpocket-a-varrock-guard"), f.messages.slice(-2).join(" | "));
});

test("Leagues II: a real pickpocket of a Varrock guard (NPC 11917) completes the task, so Pickpocketing's thieving:success carries the npcId", async (t) => {
  const f = pactsCharacter(t, [3213, 3424, 0], [1]);
  f.player.setAttribute("league:type", 2);
  f.player.moveTo(new core.Location(3213, 3424, 0));
  f.player.needsPlacement = false;
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.THIEVING, 99);
  skills.setCurrentLevel(core.Skill.THIEVING, 99);
  core.RegionManager.loadMapFiles(3213, 3424);
  const guard = core.NPC.create(11917, new core.Location(3214, 3424, 0));
  core.World.getNpcs().add(guard);
  t.after(() => core.World.getNpcs().remove(guard));
  const option = guard.getCurrentDefinition(f.player).getActions().findIndex((action) => action?.toLowerCase() === "pickpocket") + 1;
  const rolls = [0];
  t.mock.method(Math, "random", () => (new Error().stack.includes("Pickpocket.Thieving") ? rolls.shift() ?? 0.5 : 0.5));
  await send(f, { type: "npc_option", index: guard.getIndex(), clickType: option }, 6);
  assert.ok(done(f, "pickpocket-a-varrock-guard"), f.messages.slice(-3).join(" | "));
});

test("Trailblazer Reloaded: a whole Gilded armour set or a whole (t)/(g) wizard set, worn for real", async (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 4);
  const skills = f.player.getSkillManager();
  for (const skill of [core.Skill.DEFENCE, core.Skill.RANGED]) { skills.setMaxLevel(skill, 99); skills.setCurrentLevel(skill, 99); }
  await wearAll(f, ["Gilded d'hide body", "Gilded d'hide chaps"]);
  assert.ok(!done(f, "equip-a-full-gilded-set"), "no vambraces yet");
  await wearAll(f, ["Gilded d'hide vambraces"]);
  assert.ok(done(f, "equip-a-full-gilded-set"), f.messages.join(" | "));
  await wearAll(f, ["Blue wizard hat (t)", "Black wizard robe (t)", "Blue skirt (t)"]);
  assert.ok(!done(f, "equip-a-full-gilded-or-trimmed-wizard-set"), "two colours are no one set");
  await wearAll(f, ["Blue wizard robe (t)"]);
  assert.ok(done(f, "equip-a-full-gilded-or-trimmed-wizard-set"), f.messages.join(" | "));
});

for (const type of [2, 4, 5]) test(`Use the Range in Lumbridge Castle (rsprox 1718 tick 7634, Leagues V): the range (object 114) inside the castle, not a fire in its courtyard or a range elsewhere (league type ${type})`, (t) => {
  const f = pactsCharacter(t, [3211, 3215, 0], [1]);
  f.player.setAttribute("league:type", type);
  const cook = (objectId, x, y) => {
    f.player.moveTo(new core.Location(x, y, 0));
    f.player.needsPlacement = false;
    PM.emitCustomEvent("cooking:success", { player: f.player, itemId: 361, objectId, amount: 1 });
  };
  cook(26185, 3215, 3222); // a fire lit in the courtyard
  assert.ok(!done(f, "use-the-range-in-lumbridge-castle"), "a fire is not the range");
  cook(114, 3222, 3250); // a range outside the castle (the village)
  assert.ok(!done(f, "use-the-range-in-lumbridge-castle"), "a range outside the castle");
  cook(114, 3211, 3215);
  assert.ok(done(f, "use-the-range-in-lumbridge-castle"), f.messages.slice(-2).join(" | "));
});

test("Trailblazer Reloaded: tan a cowhide with the Al Kharid tanner (area 6), not elsewhere", (t) => {
  const f = pactsCharacter(t, [3275, 3192, 0], [1, 6]);
  f.player.setAttribute("league:type", 4);
  f.player.moveTo(new core.Location(3213, 3424, 0));
  f.player.needsPlacement = false;
  PM.emitCustomEvent("tanning:done", { player: f.player, itemId: 1739, tanner: "Ellis", count: 1 });
  assert.ok(!done(f, "tan-a-cow-hide-in-the-kharidian-desert"), "Varrock is Misthalin");
  f.player.moveTo(new core.Location(3275, 3192, 0));
  f.player.needsPlacement = false;
  PM.emitCustomEvent("tanning:done", { player: f.player, itemId: 1741, tanner: "Ellis", count: 1 });
  assert.ok(!done(f, "tan-a-cow-hide-in-the-kharidian-desert"), "leather is no cowhide");
  PM.emitCustomEvent("tanning:done", { player: f.player, itemId: 1739, tanner: "Ellis", count: 1 });
  assert.ok(done(f, "tan-a-cow-hide-in-the-kharidian-desert"), f.messages.slice(-2).join(" | "));
});


test("Leagues II: the identically worded H.A.M. member and Hero pickpockets take the same rows (#7305's convention)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 2);
  PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "H.A.M. member" });
  PM.emitCustomEvent("thieving:success", { player: f.player, method: "pickpocket", target: "hero" });
  assert.ok(done(f, "pickpocket-a-h-a-m-member") && done(f, "pickpocket-a-hero"), f.messages.slice(-2).join(" | "));
});

for (const type of [2, 4]) test(`Enter Draynor Manor: only the front door's crossing awards it (rsprox: none; the Wiki's task text), league type ${type}`, (t) => {
  const f = pactsCharacter(t, [3108, 3352, 0], [1]);
  f.player.setAttribute("league:type", type);
  f.player.moveTo(new core.Location(3108, 3352, 0)); // the teleport landing, inside the gate
  f.player.needsPlacement = false;
  PM.emitPlayerProcess({ player: f.player });
  assert.ok(!done(f, "enter-draynor-manor"), "the grounds are not the front door");
  PM.emitCustomEvent("draynor-manor:front-door", { player: f.player });
  assert.ok(done(f, "enter-draynor-manor"), f.messages.slice(-2).join(" | "));
});

for (const type of [4, 5]) test(`Chop a log from a potato tree: the two trees in Lumbridge's potato fields, not another tree (rsprox 1718 t2287, 1000359; league type ${type})`, (t) => {
  const f = pactsCharacter(t, [3146, 3273, 0], [1]);
  f.player.setAttribute("league:type", type);
  const chop = (x, y) => {
    f.player.moveTo(new core.Location(x, y, 0));
    f.player.needsPlacement = false;
    PM.emitCustomEvent("woodcutting:success", { player: f.player, logId: 1511, logAmount: 1 });
  };
  chop(3189, 3229); // an ordinary tree by the castle
  assert.ok(!done(f, "chop-a-log-from-a-potato-tree"), "a tree outside the field");
  chop(3262, 3301); // the oak at 3259,3300, from its east side
  assert.ok(done(f, "chop-a-log-from-a-potato-tree"), f.messages.slice(-2).join(" | "));
});

for (const type of [4, 5]) test(`Chop a log from a potato tree: the lone tree at 3146,3274 (league type ${type})`, (t) => {
  const f = pactsCharacter(t, [3146, 3273, 0], [1]);
  f.player.setAttribute("league:type", type);
  f.player.moveTo(new core.Location(3145, 3274, 0));
  f.player.needsPlacement = false;
  PM.emitCustomEvent("woodcutting:success", { player: f.player, logId: 1511, logAmount: 1 });
  assert.ok(done(f, "chop-a-log-from-a-potato-tree"), f.messages.slice(-2).join(" | "));
});

for (const type of [2, 4, 5]) test(`Check a grown Magic Tree in Lumbridge: the patch inside the Lumbridge tree box, not a Magic Tree elsewhere (rsprox 1844 t6077; league type ${type})`, (t) => {
  const f = pactsCharacter(t, [3192, 3230, 0], [1]);
  f.player.setAttribute("league:type", type);
  const check = (x, y, crop) => {
    f.player.moveTo(new core.Location(x, y, 0));
    f.player.needsPlacement = false;
    PM.emitCustomEvent("farming:check-health", { player: f.player, crop, type: crop });
  };
  check(3192, 3230, "YEW");
  assert.ok(!done(f, "check-a-grown-magic-tree-in-lumbridge"), "a yew is no magic tree");
  check(3213, 3424, "MAGIC");
  assert.ok(!done(f, "check-a-grown-magic-tree-in-lumbridge"), "a magic tree away from Lumbridge");
  check(3193, 3233, "MAGIC");
  assert.ok(done(f, "check-a-grown-magic-tree-in-lumbridge"), f.messages.slice(-2).join(" | "));
});

test("native Gorak deaths use exported tables, unlock only in the Plane and credit surviving shared loot", (t) => {
  const plugin = require("../plugins/npcs/Goraks.plugin.js")._test;
  const f = pactsCharacter(t, [3030, 5340, 0], [21]);
  const selections = [], settled = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    const result = emit(name, event);
    if (event.player === f.player && name === "npc-drops:table") selections.push(event.table?.label);
    if (event.player === f.player && name === "npc-drops:generated") settled.push(event.drops.map(drop => drop.itemId));
    return result;
  });
  t.mock.method(Math, "random", () => 0.6);
  assert.equal(f.player.getLocation().getX(), 3030, "General Gorak square does not bounce");
  f.player.moveTo(new core.Location(2900, 5350, 0)); f.player.needsPlacement = false;
  assert.notEqual(f.player.getLocation().getX(), 2900, "nearby locked GWD area stays blocked");
  f.player.setAttribute("league:areas", [3, 21]);
  f.player.setLocation(new core.Location(2900, 5350, 0)); f.player.needsPlacement = false;
  ragingKill(t, f, 3141);
  assert.equal(selections.at(-1), "Full", "GWD before a Plane kill uses Full");
  assert.equal(f.player.getAttribute(plugin.PLANE_KILL_ATTRIBUTE) ?? 0, 0);
  assert.equal(done(f, "get-a-gem-from-a-gorak"), false);
  f.player.setLocation(new core.Location(3030, 5340, 0)); f.player.needsPlacement = false;
  ragingKill(t, f, 1834);
  assert.equal(selections.at(-1), "Full", "the first Plane kill itself still uses Full");
  assert.equal(f.player.getAttribute(plugin.PLANE_KILL_ATTRIBUTE), 1);
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  const snapshot = PlayerSave.fromPlayer(f.player);
  assert.equal(snapshot.attributes[plugin.PLANE_KILL_ATTRIBUTE], 1);
  f.player.setAttribute(plugin.PLANE_KILL_ATTRIBUTE, 0);
  snapshot.applyToPlayer(f.player);
  assert.equal(f.player.getAttribute(plugin.PLANE_KILL_ATTRIBUTE), 1, "real save snapshot restores unlock");
  ragingKill(t, f, 1834);
  assert.equal(selections.at(-1), "Gems");
  assert.deepEqual(settled.at(-1), [532, 1623], "exported guaranteed bones and shared sapphire");
  assert.equal(done(f, "get-a-gem-from-a-gorak"), true);
  f.player.setLocation(new core.Location(2900, 5350, 0)); f.player.needsPlacement = false;
  ragingKill(t, f, 3141);
  assert.equal(selections.at(-1), "Gems", "saved Plane kill applies to GWD too");
  ragingKill(t, f, 3141, () => f.player.setTeleporting(true));
  assert.equal(selections.at(-1), "Full", "native teleport hold selects Full");
  f.player.setTeleporting(false);
});


test("native assisted Ironman Gorak death removes the actual gem before task credit", (t) => {
  const f = pactsCharacter(t, [3030, 5340, 0], [21]);
  const assist = pactsCharacter(t, [3030, 5340, 0], [21]);
  const plugin = require("../plugins/npcs/Goraks.plugin.js")._test;
  t.mock.method(Math, "random", () => 0.6);
  ragingKill(t, f, 1834);
  assert.equal(f.player.getAttribute(plugin.PLANE_KILL_ATTRIBUTE), 1);
  assert.equal(done(f, "get-a-gem-from-a-gorak"), false);
  f.player.setAttribute("ironman:mode", "ironman");
  ragingKill(t, f, 1834, () => {}, assist);
  assert.equal(done(f, "get-a-gem-from-a-gorak"), false, "settled shared-kill loot is empty");
  assert.ok(f.messages.some(line => line.includes("don't get loot if other")));
});


test("native Zombie pirate death explicitly selects regular or medium-diary loot", t => {
  const f = pactsCharacter(t, [3240, 3600, 0], [11, 21]);
  const tables = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    const result = emit(name, event);
    if (name === "npc-drops:table" && event.player === f.player) tables.push(event.table?.table_id);
    return result;
  });
  ragingKill(t, f, 13489);
  assert.equal(tables.at(-1), "zombie_pirate_2", "regular even when diary table is first in export");
  const diary = require("../plugins/achievements/diaries/Data.AchievementDiaries").BY_KEY.get("wilderness");
  const progress = require("../plugins/achievements/diaries/Progress.AchievementDiaries");
  for (const task of diary.tiers.medium.tasks) progress.completeTask(f.player, diary, task.key, { silent: true });
  ragingKill(t, f, 13489);
  assert.equal(tables.at(-1), "zombie_pirate", "medium diary now selects its own table");
});

test("native public Scurrius death gives the helper its explicit non-MVP table", t => {
  const f = pactsCharacter(t);
  const assist = pactsCharacter(t);
  for (const fixture of [f, assist]) {
    fixture.player.setAttribute("league:type", 5);
    fixture.player.setAttribute("league:areas", [1]);
    fixture.player.moveTo(new core.Location(3295, 9867, 0)); fixture.player.needsPlacement = false;
  }
  const rolled = [];
  const emit = PM.emitCustomEvent.bind(PM);
  t.mock.method(PM, "emitCustomEvent", (name, event) => {
    const result = emit(name, event);
    if (name === "npc-drops:roll-table" && [f.player, assist.player].includes(event.player)) {
      rolled.push([event.player, event.tableId, event.drops.slice()]);
    }
    return result;
  });
  t.mock.method(Math, "random", () => 0.6);
  ragingKill(t, f, core.NpcIdentifiers.SCURRIUS, () => {}, assist);
  assert.equal(rolled.find(([player]) => player === f.player)?.[1], "scurrius");
  const helper = rolled.find(([player]) => player === assist.player);
  assert.equal(helper?.[1], "scurrius_2", "a helper's NPC now maps both variants, so role is explicit");
  assert.deepEqual(helper[2].map(drop => drop.itemId), [532, 361], "real non-MVP bones and tuna, not MVP loot");
});


test("Leagues IV gaps 4: Barrows sets worn together over time, and a kill in Karuulm without protective boots", (t) => {
  const f = pactsCharacter(t, [3222, 3218, 0], [1, 20, 5]);
  f.player.setAttribute("league:type", 4);
  f.player.moveTo(new core.Location(1300, 10200, 0));
  f.player.needsPlacement = false;
  const equipment = f.player.getEquipment();
  const wearSet = (head, body, legs) => {
    equipment.set(core.Equipment.HEAD_SLOT, new core.Item(item(head)));
    equipment.set(core.Equipment.BODY_SLOT, new core.Item(item(body)));
    equipment.set(core.Equipment.LEG_SLOT, new core.Item(item(legs)));
    PM.emitCustomEvent("equipment:changed", { player: f.player });
  };
  wearSet("Ahrim's hood", "Ahrim's robetop", "Ahrim's robeskirt");
  wearSet("Dharok's helm", "Dharok's platebody", "Dharok's platelegs");
  wearSet("Guthan's helm", "Guthan's platebody", "Guthan's chainskirt");
  wearSet("Karil's coif", "Karil's leathertop", "Karil's leatherskirt");
  wearSet("Torag's helm", "Torag's platebody", "Torag's platelegs");
  assert.ok(!done(f, "equip-every-barrows-armour-set"), "five of six");
  wearSet("Verac's helm", "Verac's brassard", "Torag's platelegs"); // legs of another set
  assert.ok(!done(f, "equip-every-barrows-armour-set"), "a set is its three pieces together");
  wearSet("Verac's helm", "Verac's brassard", "Verac's plateskirt");
  assert.ok(done(f, "equip-every-barrows-armour-set"), f.messages.join(" | "));

  equipment.set(core.Equipment.FEET_SLOT, new core.Item(item("Granite boots")));
  killWith(f, "Chicken");
  assert.ok(!done(f, "kill-a-creature-in-mount-karuulm"), "boots of protection worn");
  equipment.set(core.Equipment.FEET_SLOT, new core.Item(item("Leather boots")));
  killWith(f, "Chicken");
  assert.ok(done(f, "kill-a-creature-in-mount-karuulm"), f.messages.join(" | "));
});

test("Trailblazer Reloaded: transform into Uri, flex by The Guns", async (t) => {
  core.RegionManager.loadMapFiles(3210, 3420);
  const f = pactsCharacter(t, [3210, 3420, 0], [1, 4]);
  f.player.setAttribute("league:type", 4);
  const sender = f.player.getPacketSender();
  sender.sendVarbit(core.CacheDefinitions.getVarbitId("emote_uri_transform"), 1);
  sender.sendVarbit(core.CacheDefinitions.getVarbitId("emote_flex"), 1);
  await emote(f, 45);
  assert.ok(done(f, "transform-into-uri"), f.messages.join(" | "));
  await emote(f, 40);
  assert.ok(!done(f, "flex-in-front-of-the-guns"), "no Guns beside you");
  const guns = npcAt(t, f, "'The Guns'", 2, 0);
  await emote(f, 40);
  assert.ok(done(f, "flex-in-front-of-the-guns"), `${guns ? "beside The Guns" : ""} ${f.messages.slice(-3)}`);
});

test("Leagues IV gaps 3: a Clueless scroll read, the Keep lever's Edgeville pull that lands, the last lighthouse jump and a matching tribal mask and Broodoo shield", async (t) => {
  const f = pactsCharacter(t, [3153, 3922, 0], [1, 11, 8, 2]);
  f.player.setAttribute("league:type", 4);
  const inventory = f.player.getInventory();

  // Reading the scroll answers with the Wiki's line; Drop is no reading.
  inventory.adds(20249, 1);
  PM.emitItemAction({ player: f.player, item: new core.Item(20249), itemId: 20249, slot: 0, interfaceId: 149 << 16, clickType: 5, handled: false });
  assert.ok(!done(f, "read-a-clueless-scroll"), "Drop is not Read");
  PM.emitItemAction({ player: f.player, item: new core.Item(20249), itemId: 20249, slot: 0, interfaceId: 149 << 16, clickType: 3, handled: false });
  assert.ok(f.messages.includes("You attempt to make out the text, but it makes no sense whatsoever."), f.messages.join(" | "));
  assert.ok(done(f, "read-a-clueless-scroll"));

  // The Keep lever: a teleblocked pull is refused and credits nothing; a real pull credits on landing.
  core.RegionManager.loadMapFiles(3153, 3923);
  const lever = core.CacheDefinitions.getLocId("wildoutlever");
  f.player.getPacketSender().sendVarbit(core.CacheDefinitions.getVarbitId("wildoutlever_vis"), 1);
  f.player.getCombat().getTeleblockTimer().start(300);
  await send(f, { type: "object_option", id: lever, x: 3153, y: 3923, clickType: 2 }, 12);
  assert.ok(!done(f, "use-a-lever-to-teleport-to-edgeville"), "teleblocked: no teleport, no credit");
  f.player.getCombat().getTeleblockTimer().start(0);
  f.player.moveTo(new core.Location(3153, 3922, 0));
  f.player.needsPlacement = false;
  await send(f, { type: "object_option", id: lever, x: 3153, y: 3923, clickType: 2 }, 12);
  assert.ok(done(f, "use-a-lever-to-teleport-to-edgeville"), `${f.player.getLocation().getX()},${f.player.getLocation().getY()} ${f.messages.join(" | ")}`);

  // The lighthouse: a jump away from the shore is not the task; the last jump onto it is.
  core.RegionManager.loadMapFiles(2514, 3619);
  f.player.moveTo(new core.Location(2514, 3620, 0));
  f.player.needsPlacement = false;
  await send(f, { type: "object_option", id: 4558, x: 2514, y: 3617, clickType: 1 }, 14);
  assert.ok(!done(f, "reach-the-lighthouse-via-stepping-stones"), `a jump away: ${f.player.getLocation().getX()},${f.player.getLocation().getY()}`);
  f.player.moveTo(new core.Location(2514, 3617, 0));
  f.player.needsPlacement = false;
  await send(f, { type: "object_option", id: 4559, x: 2514, y: 3619, clickType: 1 }, 14);
  assert.ok(done(f, "reach-the-lighthouse-via-stepping-stones"), `${f.player.getLocation().getX()},${f.player.getLocation().getY()}`);

  // A tribal mask and Broodoo shield of one colour, worn through the inventory's Wear.
  for (const skill of [core.Skill.DEFENCE, core.Skill.MAGIC]) { // the shield needs 25 of each
    f.player.getSkillManager().setMaxLevel(skill, 25);
    f.player.getSkillManager().setCurrentLevel(skill, 25, true);
  }
  const wear = async (id) => {
    inventory.adds(id, 1);
    await send(f, { type: "inventory_action", slot: inventory.getSlotForItemId(id), itemId: id, widgetId: 149 << 16, option: "Wear", optionIndex: 2 }, 2);
  };
  await wear(6335); // a green mask
  await wear(6237); // with an orange shield
  assert.ok(!done(f, "equip-a-matching-tribal-mask-and-broodoo-shield"), "colours differ");
  await wear(6339); // a blue mask
  await wear(6259 + 4); // and shield, a few charges used
  assert.ok(done(f, "equip-a-matching-tribal-mask-and-broodoo-shield"), f.messages.join(" | "));
});

test("Leagues IV gaps 5: Open on bone seeds raises a Skeleton Mage beside the player that dies a few ticks later", async (t) => {
  const f = pactsCharacter(t, [3222, 3218, 0], [1, 4]);
  f.player.setAttribute("league:type", 4);
  const inventory = f.player.getInventory();
  inventory.adds(7950, 1);
  const definition = core.CacheDefinitions.getItem(7950);
  const open = definition.inventoryActions.indexOf("Open") + 1;
  assert.ok(open > 0, "the pot has an Open option");
  assert.equal(PM.emitItemAction({ player: f.player, item: new core.Item(7950), itemId: 7950, slot: 0, interfaceId: 149 << 16, clickType: open, handled: false }), true);
  const mages = () => { const found = []; for (const npc of core.World.getNpcs()) if (npc?.getId() === 4318) found.push(npc); return found; };
  const mage = mages()[0];
  assert.ok(mage, "a Skeleton Mage stands there");
  assert.equal(Math.max(Math.abs(mage.getLocation().getX() - f.player.getLocation().getX()), Math.abs(mage.getLocation().getY() - f.player.getLocation().getY())), 1, "one tile away");
  assert.equal(inventory.getAmount(7950), 1, "the pot stays");
  assert.ok(done(f, "spawn-a-skeletal-mage"), f.messages.join(" | "));
  assert.equal(PM.emitItemAction({ player: f.player, item: new core.Item(7950), itemId: 7950, slot: 0, interfaceId: 149 << 16, clickType: open, handled: false }), true, "handled");
  assert.equal(mages().length, 1, "no second mage while one is out");
  for (let i = 0; i < 7; i++) core.TaskManager.process();
  assert.equal(mage.getHitpoints(), 0, "it finishes its emote and dies");
  core.World.updateLocalNpcs(f.player, [mage]);
  assert.ok(f.player.getLocalNpcs().includes(mage), "the owner sees it collapse");
});

test("Leagues IV gaps 5: a cat sold to a West Ardougne civilian", (t) => {
  const f = pactsCharacter(t, [3222, 3218, 0], [1, 4]);
  f.player.setAttribute("league:type", 4);
  PM.emitCustomEvent("civilian-cats:sold", { player: f.player, itemId: core.ItemIdentifiers.PET_CAT, price: 100 });
  assert.ok(done(f, "trade-in-a-cat-for-death-runes"), f.messages.join(" | "));
});

test("Leagues IV gaps 5: a chaos core bound at the Chaos Altar", (t) => {
  const f = pactsCharacter(t, [3222, 3218, 0], [1, 3]);
  f.player.setAttribute("league:type", 4);
  PM.emitCustomEvent("runecrafting:cores-bound", { player: f.player, itemId: 26000, cores: 1, runeAmount: 11 });
  assert.ok(!done(f, "craft-a-chaos-rune-using-a-chaos-core"), "some other item");
  PM.emitCustomEvent("runecrafting:cores-bound", { player: f.player, itemId: core.ItemIdentifiers.CHAOS_CORE, cores: 1, runeAmount: 11 });
  assert.ok(done(f, "craft-a-chaos-rune-using-a-chaos-core"), f.messages.join(" | "));
});

test("Leagues IV gaps 2: each deed event completes its task, and only the right one", (t) => {
  const f = pactsCharacter(t, [3222, 3218, 0], [1, 6, 20]);
  f.player.setAttribute("league:type", 4);
  const emit = (name, data) => PM.emitCustomEvent(name, { player: f.player, ...data });
  emit("nature-spirit:food-rotted", { itemId: 10476 });
  assert.ok(!done(f, "use-a-herring-on-a-tree"), "another event");
  emit("queen-of-thieves:conrad-murdered", {});
  assert.ok(done(f, "brutally-murder-conrad-king"));
  emit("shantay-pass:port-sarim-jailed", {});
  assert.ok(done(f, "get-sent-to-port-sarim-jail"));
  emit("gertrude:kitten-colour-chosen", { colour: "grey" });
  assert.ok(done(f, "charm-gertrude"));
  for (const itemId of ["LOACH", "EEL_SUSHI", "MUSHROOMS", "ROAST_FROG"]) {
    assert.ok(core.ItemIdentifiers[itemId], `${itemId} exists`);
  }
  const eat = (itemId) => PM.emitCustomEvent("food:eaten", { player: f.player, itemId });
  eat(core.ItemIdentifiers.SHRIMPS); // not a delicacy
  assert.ok(!done(f, "taste-a-dorgeshuun-delicacy"));
  eat(core.ItemIdentifiers.EEL_SUSHI);
  assert.ok(done(f, "taste-a-dorgeshuun-delicacy"), "Gourmet's Eel sushi");
});

test("Leagues IV gaps 2: a herring on a real tree, not a stump, patch or spirit tree; Molch's altar while poisoned; Ponts's last line", (t) => {
  const f = pactsCharacter(t, [3222, 3218, 0], [1, 20, 4]);
  f.player.setAttribute("league:type", 4);
  const inventory = f.player.getInventory();
  inventory.adds(core.ItemIdentifiers.RAW_HERRING, 1);
  const useOn = (objectId) => {
    const at = f.player.getLocation();
    const object = new core.GameObject(objectId, at, 10, 0);
    const event = { player: f.player, item: new core.Item(core.ItemIdentifiers.RAW_HERRING), itemId: core.ItemIdentifiers.RAW_HERRING, slot: 0, object, objectId, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
    PM.emitItemOnObject(event);
    return event.handled;
  };
  for (const [name, id] of [["a tree stump", 1341], ["a tree patch", 8392], ["a spirit tree", 26259], ["a bloodwood tree", 40798], ["the house's Tree space", 15363]]) {
    assert.equal(useOn(id), false, `${name} has no herring line`);
    assert.ok(!done(f, "use-a-herring-on-a-tree"), name);
  }
  assert.equal(useOn(core.ObjectIdentifiers.TREE), true);
  const messagesBefore = f.messages.length;
  assert.equal(useOn(1318), true, "a normal evergreen");
  assert.equal(useOn(7941), true, "a patch-grown apple tree (Chop-down)");
  assert.equal(useOn(37989), true, "blisterwood (Chop)");
  assert.ok(f.messages.slice(messagesBefore).includes("This is indeed a mighty tree. But alas, it is not the mightiest tree in the forest."), "blisterwood's own line");
  assert.ok(done(f, "use-a-herring-on-a-tree"), f.messages.join(" | "));

  // Pray-at on Molch's altar while poisoned, through the altar plugin.
  const pray = (x, y, poisoned) => {
    f.player.getPoisonDamage = () => (poisoned ? 2 : 0);
    const object = new core.GameObject(29941, new core.Location(x, y, 0), 10, 0, null);
    PM.emitObjectInteraction({ player: f.player, object, objectId: 29941, location: { x, y, z: 0 }, clickType: 1, handled: false });
  };
  pray(1282, 3677, false);
  pray(1310, 3619, true);
  assert.ok(!done(f, "pray-at-an-altar-in-molch-while-poisoned"), "unpoisoned, or the altar at Xeric's Shrine");
  pray(1282, 3677, true);
  assert.ok(done(f, "pray-at-an-altar-in-molch-while-poisoned"), f.messages.join(" | "));

  // Ponts the Bridgemaster: the line behind "has finished Dragon Slayer II" needs the quest and a members world.
  const manager = f.player.getDialogueManager();
  const prompt = core.MultiChatboxPrompt;
  const talk = () => {
    manager.reset();
    const npc = npcAt(t, f, "Ponts the Bridgemaster", 1, 0);
    const definition = npc.getDefinition();
    PM.emitNpcInteraction({ player: f.player, npc, npcId: npc.getId(), definition, clickType: definition.getActions().indexOf("Talk-to") + 1, handled: false });
    for (let i = 0; i < 40; i++) {
      const options = prompt.getPending(f.player)?.options;
      const index = options?.findIndex((option) => /^My name is/.test(option) || option === "To cross this bridge!" || option === "Blue!") ?? -1;
      if (index >= 0) prompt.handleInterfaceActionClick({ player: f.player, buttonId: prompt.OPTIONS_WIDGET_ID, groupId: 219, slot: index + 1, action: index + 1 });
      else if (manager.isActive()) manager.advance();
      else break;
    }
  };
  talk();
  assert.ok(!done(f, "prove-yourself-to-ponts"), "Dragon Slayer II not finished");
  const quest = require("../plugins/quests/QuestRuntime").questNamed("Dragon Slayer II");
  quest.setStage(f.player, quest.completionValue ?? quest.getCompletionStage?.());
  assert.ok(quest.isComplete(f.player), "the quest fixture is complete");
  talk();
  assert.ok(done(f, "prove-yourself-to-ponts"), f.messages.join(" | "));
});

test("Leagues IV: Dance in a graveyard counts beside a gravestone, not far from one (RSProx 227/1718 tick 600, Lumbridge graveyard)", async (t) => {
  core.RegionManager.loadMapFiles(3241, 3195);
  const f = pactsCharacter(t, [3241, 3195, 0], [1]);
  f.player.setAttribute("league:type", 4);
  await emote(f, 0);
  assert.ok(!done(f, "dance-in-a-graveyard"), "another emote");
  f.player.moveTo(new core.Location(3222, 3218, 0)); // the castle courtyard
  f.player.needsPlacement = false;
  await emote(f, 12);
  assert.ok(!done(f, "dance-in-a-graveyard"), "a dance away from the graves");
  f.player.moveTo(new core.Location(3241, 3195, 0));
  f.player.needsPlacement = false;
  await emote(f, 12);
  assert.ok(done(f, "dance-in-a-graveyard"), `danced among the graves: ${f.messages}`);
});

/** Talk to a cache NPC through its real transcript and hand back the dialogue manager. */
function talkTo(f, npcId) {
  const npc = core.NPC.create(npcId, f.player.getLocation().clone());
  const definition = npc.getDefinition();
  const clickType = definition.getActions().indexOf("Talk-to") + 1;
  assert.ok(clickType > 0, `NPC ${npcId} offers Talk-to`);
  PM.emitNpcInteraction({ player: f.player, npc, npcId, definition, clickType, handled: false });
  return f.player.getDialogueManager();
}

/** Advance to the next dialogue menu and return its options. */
function dialogueMenu(f, manager) {
  for (let i = 0; i < 60 && manager.isActive() && !core.MultiChatboxPrompt.getPending(f.player); i++) manager.advance();
  const pending = core.MultiChatboxPrompt.getPending(f.player);
  assert.ok(pending, "a dialogue menu is open");
  return pending.options;
}

function chooseDialogueOption(f, manager, text) {
  const slot = dialogueMenu(f, manager).indexOf(text) + 1;
  assert.ok(slot > 0, `the menu offers ${JSON.stringify(text)}`);
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player: f.player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot, action: slot });
}

function advanceToDialogueLine(manager, text) {
  for (let i = 0; i < 80 && manager.isActive(); i++) {
    if (manager.getCurrent?.()?.getText?.() === text) return true;
    manager.advance();
  }
  return manager.getCurrent?.()?.getText?.() === text;
}

test("deed: Raging Echoes' Bob and Tramp are credited on the player's own line as the reply appears (RSProx 1723 t11297)", (t) => {
  for (const { npcId, task, choice, reply } of [
    { npcId: 10619, task: "ask-for-a-quest-from-bob", choice: "Give me a quest!", reply: "Get yer own!" },
    { npcId: 3255, task: "upset-the-homeless", choice: "Sorry, you'll have to earn it yourself, just like I did.", reply: "Please yourself." },
  ]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", 5);
    f.player.getInventory().adds(995, 1); // the Tramp shows his menu only to someone with a coin
    const manager = talkTo(f, npcId);
    chooseDialogueOption(f, manager, choice);
    assert.equal(manager.getCurrent?.()?.getText?.(), choice, `${task}: the player's own line shows`);
    assert.equal(done(f, task), false, `${task}: not while the player's line shows`);
    assert.ok(advanceToDialogueLine(manager, reply), `${task}: the reply appears`);
    assert.ok(done(f, task), `${task}: credited as the reply appears, without continuing past it`);
  }
});

test("deed: Raging Echoes' Lumbridge altar needs a real Prayer restore (RSProx 1718 t1688 no award at full, t1736 restore)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  core.RegionManager.loadMapFiles(3243, 3207);
  const altar = [...core.MapObjects.mapObjects.values()].flat().find((object) => {
    const at = object.getLocation();
    return at.getX() === 3243 && at.getY() === 3207 && at.getZ() === 0
      && core.ObjectDefinition.forId(object.getId())?.getName?.() === "Altar";
  });
  assert.ok(altar, "the real Lumbridge church altar is on the map");
  const skills = f.player.getSkillManager();
  skills.setMaxLevels(core.Skill.PRAYER, 70);
  const pray = () => assert.equal(PM.emitObjectInteraction({ player: f.player, object: altar, objectId: altar.getId(), location: altar.getLocation(), clickType: 1, handled: false }), true);
  skills.setCurrentLevels(core.Skill.PRAYER, 70);
  pray();
  assert.equal(done(f, "pray-at-an-altar-in-lumbridge"), false, "full Prayer restores nothing");
  skills.setCurrentLevels(core.Skill.PRAYER, 30);
  pray();
  assert.equal(skills.getCurrentLevel(core.Skill.PRAYER), 70, "the altar restores Prayer");
  assert.ok(done(f, "pray-at-an-altar-in-lumbridge"), "the restore credits the task");
});

test("deed: the Revenant Caves' Emblem Trader buys an ancient medallion for coins, once, and only that trader and those items (Wiki: Ancient medallion)", async (t) => {
  const f = pactsCharacter(t, [3196, 10223, 0], [1, 11]);
  f.player.setAttribute("league:type", 2);
  const inventory = f.player.getInventory();
  const trader = core.NPC.create(core.NpcIdentifiers.EMBLEM_TRADER, f.player.getLocation().clone());
  core.World.getNpcs().add(trader);
  t.after(() => core.World.getNpcs().remove(trader));
  const crater = core.NPC.create(core.NpcIdentifiers.EMBLEM_TRADER_2, f.player.getLocation().clone());
  const use = (npc, itemId, slot = inventory.getItems().findIndex((i) => i?.getId() === itemId)) => PM.emitItemOnNpc({ player: f.player, target: npc, definition: npc.getDefinition(), npcId: npc.getContentId(f.player), targetIndex: npc.getIndex(), item: inventory.get(slot), itemId, slot, handled: false });
  const MEDALLION = 22299;
  const LOGS = item("Logs");
  for (let i = 0; i < 26; i++) inventory.add(new core.Item(LOGS), false);
  inventory.add(new core.Item(MEDALLION), false);
  inventory.add(new core.Item(MEDALLION), false);
  assert.equal(inventory.getFreeSlots(), 0, "the pack is full: two medallions and 26 logs");
  use(crater, MEDALLION);
  use(trader, LOGS);
  assert.equal(inventory.getAmount(MEDALLION), 2, "the crater's trader and a log buy nothing");
  assert.ok(!done(f, "trade-with-the-emblem-trader"));
  await send(f, { type: "item_on_npc", targetIndex: trader.getIndex(), itemId: MEDALLION, slot: 27, widgetId: 149 << 16 }, 4);
  assert.ok(!done(f, "trade-with-the-emblem-trader"), "nothing is traded before the confirmation");
  core.MultiChatboxPrompt.handleInterfaceActionClick({ player: f.player, buttonId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, groupId: 219, slot: 1, action: 1 });
  assert.equal(inventory.get(26)?.getId(), MEDALLION, "the first medallion stays when the second slot is sold");
  assert.equal(inventory.get(27)?.getId(), core.ItemIdentifiers.COINS, "the coins reuse the clicked slot");
  assert.equal(inventory.getAmount(MEDALLION), 1, "one medallion is sold and the other stays");
  assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 4000000);
  assert.equal(inventory.getFreeSlots(), 0, "the coins take the slot the medallion left");
  assert.ok(done(f, "trade-with-the-emblem-trader"), `${f.messages}`);
});

for (const inProgress of [false, true]) for (const sessions of [1, 2, 3]) {
  for (const offered of [24999, 25000]) {
    test(`Atlas ${inProgress ? "mid-quest" : "post-quest"} Talk-to retraining: ${sessions} earlier sessions and ${offered} coins`, async t => {
      const f = pactsCharacter(t, [3029, 3464, 0], [1, 3]);
      f.player.setAttribute("league:type", 4);
      const quest = require("../plugins/quests/QuestRuntime").questNamed("Below Ice Mountain");
      if (inProgress) {
        // Below Ice Mountain started, Checkal's errand past Atlas's first workout (15).
        quest.setStage(f.player, 1);
        f.player.setAttribute("quest.below_ice_mountain.checkal", 15);
      } else quest.setStage(f.player, quest.completionValue);
      f.player.setAttribute("quest.below_ice_mountain.atlas-sessions", sessions);
      const inventory = f.player.getInventory();
      inventory.add(new core.Item(core.ItemIdentifiers.COINS, offered), false);
      await ticks(f, 1);
      f.player.getPacketSender().sendInterfaceRemoval();
      const { npc, clickType } = npcBeside(t, f, "Atlas", "talk-to");
      await send(f, { type: "npc_option", index: npc.getIndex(), clickType }, 3);
      const manager = f.player.getDialogueManager();
      const lines = [];
      const pending = () => core.MultiChatboxPrompt.getPending(f.player);
      const resume = async choice => {
        const group = f.player.getPacketSender().getChatboxGroupId();
        const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
        await send(f, { type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }, 0);
      };
      for (let i = 0; i < 30 && manager.isActive() && !pending(); i++) {
        lines.push(manager.getCurrent()?.getText?.());
        await resume();
      }
      const options = pending()?.options ?? [];
      assert.ok(options.includes("Yes"), `Atlas offers the paid workout: ${lines}`);
      assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), offered, "the offer does not take payment");
      await resume(options.indexOf("Yes") + 1);
      for (let i = 0; i < 30 && manager.isActive() && !f.player.getAttribute("below-ice-mountain:training"); i++) {
        lines.push(manager.getCurrent()?.getText?.());
        await resume();
      }
      if (offered < 25000) {
        assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), offered);
        assert.ok(!f.player.getAttribute("below-ice-mountain:training"));
        assert.ok(!done(f, "pay-atlas-to-re-train-you"));
        assert.ok(lines.some(line => /don't have enough money/.test(line)), String(lines));
      } else {
        await ticks(f, 3); // the room opens, and is paid, under the black
        assert.equal(inventory.getAmount(core.ItemIdentifiers.COINS), 0, "the real paid-training action takes exactly 25,000");
        assert.ok(done(f, "pay-atlas-to-re-train-you"), String(f.messages));
        assert.equal(f.player.getAttribute("below-ice-mountain:training"), 1);
        assert.equal(f.player.getPrivateArea()?.getName(), "Barbarian Workout");
        assert.equal(f.player.getAttribute("quest.below_ice_mountain.atlas-sessions"), sessions, "session count increments only after completing the workout");
      }
      assert.ok(!lines.some(line => /uncover ancient ruins/.test(line)), "Atlas never jumps to Willow's quest offer");
    });
  }
}


// Raging Echoes recorded kills: real PendingHit resolution and the NPC's native death task.
function ragingKill(t, f, npcId, afterImpact = () => {}, assist = null) {
  const npc = new core.NPC(npcId, f.player.getLocation().clone());
  npc.setRegistered(true); npc.setNeedsPlacement(false);
  t.after(() => { npc.setRegistered(false); core.TaskManager.cancelTasks(npc); });
  if (assist) {
    const assistHit = new core.PendingHit(assist.player, npc, core.CombatFactory.MELEE_COMBAT,
      { damage: 1, rollAccuracy: false, experience: false, handleAfterHitEffects: false });
    core.CombatFactory.executeHit(assistHit);
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle() + 1);
  }
  const hit = new core.PendingHit(f.player, npc, core.CombatFactory.MELEE_COMBAT,
    { damage: npc.getHitpoints(), rollAccuracy: false, experience: false, handleAfterHitEffects: false });
  core.CombatFactory.executeHit(hit);
  npc.getCombat().getHitQueue().process(core.World.getProcessCycle() + (assist ? 2 : 1));
  assert.equal(npc.getHitpoints(), 0, 'the native killing blow lands');
  afterImpact();
  const { NPCDeathTask } = require('../dist/game/task/impl/NPCDeathTask');
  const death = new NPCDeathTask(npc);
  death.execute(); death.execute();
}
function ragingCharacter(t, at) {
  const f = pactsCharacter(t, at, [1, 4, 20]);
  f.player.setAttribute('league:type', 5);
  f.player.setFightType(core.FightType.UNARMED_PUNCH);
  return f;
}
test('Raging kill: spear belongs to the goblin, not the player (1723 t9718)', t => {
  const f = ragingCharacter(t, [1876, 5245, 0]);
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(core.ItemIdentifiers.BRONZE_SPEAR));
  ragingKill(t, f, 3028);
  assert.equal(done(f, 'kill-a-goblin-holding-a-spear'), false, 'a player spear does not make an unarmed goblin count');
  f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(-1));
  ragingKill(t, f, 2486);
  assert.equal(done(f, 'kill-a-goblin-holding-a-spear'), true, 'the recorded Stronghold spear goblin counts without a player spear');
});
test('Raging kill: both spider names require a Kick in Misthalin, not a Punch or another area', t => {
  for (const npcId of [3017, 3019]) {
    const f = ragingCharacter(t, [3170, 3238, 0]);
    ragingKill(t, f, npcId);
    assert.equal(done(f, 'kill-a-spider-by-kicking-it'), false, 'a Punch never counts');
    f.player.setFightType(core.FightType.UNARMED_KICK);
    f.player.moveTo(new core.Location(2530, 3570, 0));
    ragingKill(t, f, npcId);
    assert.equal(done(f, 'kill-a-spider-by-kicking-it'), false, 'a Kick at the Outpost never counts');
    f.player.moveTo(new core.Location(3170, 3238, 0));
    ragingKill(t, f, npcId, () => f.player.setFightType(core.FightType.UNARMED_PUNCH));
    assert.equal(done(f, 'kill-a-spider-by-kicking-it'), true, 'the recorded Lumbridge woods Kick counts');
  }
});
test('Raging kill: Barbarian Village task excludes Kourend and the Outpost', t => {
  const f = ragingCharacter(t, [1580, 3640, 0]);
  ragingKill(t, f, 3055);
  assert.equal(done(f, 'kill-a-barbarian-in-the-barbarian-village'), false, 'Kourend is not Barbarian Village');
  f.player.moveTo(new core.Location(2530, 3570, 0));
  ragingKill(t, f, 3055);
  assert.equal(done(f, 'kill-a-barbarian-in-the-barbarian-village'), false, 'the Outpost is not Barbarian Village');
  f.player.moveTo(new core.Location(3082, 3420, 0));
  ragingKill(t, f, 3055);
  assert.equal(done(f, 'kill-a-barbarian-in-the-barbarian-village'), true);
});

test("Leagues V: Dance in a graveyard counts beside a gravestone too (the shared deed, RSProx 227/1718 tick 600)", async (t) => {
  core.RegionManager.loadMapFiles(3241, 3195);
  const f = pactsCharacter(t, [3241, 3195, 0], [1]);
  f.player.setAttribute("league:type", 5);
  await emote(f, 0);
  f.player.moveTo(new core.Location(3241, 3195, 0));
  f.player.needsPlacement = false;
  await emote(f, 12);
  assert.ok(done(f, "dance-in-a-graveyard"), `danced among the graves: ${f.messages}`);
});

test("Leagues V: the needle and the Lumbridge to Champions' Guild canoe complete their tasks, other canoe trips do not", async (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const emit = (name, fields) => PM.emitCustomEvent(name, { player: f.player, ...fields });
  emit("canoe:departed", { from: 1, to: 3 });
  emit("canoe:departed", { from: 2, to: 1 });
  assert.ok(!done(f, "take-a-canoe-to-champions-guild"), "another trip");
  emit("canoe:departed", { from: 1, to: 2 });
  assert.ok(done(f, "take-a-canoe-to-champions-guild"), `${f.messages}`);
  emit("scenery-search:needle", {});
  assert.ok(done(f, "find-the-needle"), `${f.messages}`);
});

test("Leagues V: Equip a Rat Bone Weapon takes the bone mace, shortbow or staff, not a bone club (Wiki: Rat bone weapons; RSProx 227/83 tick 20935)", async (t) => {
  for (const [name, counts] of [["Bone mace", true], ["Bone shortbow", true], ["Bone staff", true], ["Bone club", false]]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", 5);
    f.player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(item(name), 1));
    PM.emitCustomEvent("equipment:changed", { player: f.player });
    assert.equal(done(f, "equip-a-rat-bone-weapon"), counts, name);
  }
});

test("Leagues V: Drink a beer in the Longhall counts a Beer drunk inside the hall, not outside it or another drink (RSProx 227/1723 tick 9478)", async (t) => {
  core.RegionManager.loadMapFiles(3078, 3440);
  const f = pactsCharacter(t, [3078, 3440, 0], [1, 2]);
  f.player.setAttribute("league:type", 5);
  const drink = (name) => PM.emitCustomEvent("potions:drunk", { player: f.player, itemId: 1917, name });
  f.player.moveTo(new core.Location(3078, 3425, 0)); // the village square
  f.player.needsPlacement = false;
  drink("Beer");
  assert.ok(!done(f, "drink-a-beer-in-the-longhall"), "outside the hall");
  for (const [x, y] of [[3074, 3438], [3083, 3438], [3078, 3435], [3078, 3446]]) { // just outside each wall
    f.player.moveTo(new core.Location(x, y, 0));
    f.player.needsPlacement = false;
    drink("Beer");
    assert.ok(!done(f, "drink-a-beer-in-the-longhall"), `outside the wall at ${x},${y}`);
  }
  f.player.moveTo(new core.Location(3078, 3440, 0));
  f.player.needsPlacement = false;
  drink("Cider");
  assert.ok(!done(f, "drink-a-beer-in-the-longhall"), "another drink");
  drink("Beer");
  assert.ok(done(f, "drink-a-beer-in-the-longhall"), `${f.messages}`);
});

test("Hat stand: a hat falls to the floor and completes Leagues V's Use a Hat Stand; a ram skull helm and other items do not (Wiki: Hat stand; RSProx 227/70 tick 2221)", async (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const inventory = f.player.getInventory();
  const at = f.player.getLocation();
  const onStand = (itemId) => {
    const slot = inventory.getSlotForItemId(itemId);
    const object = new core.GameObject(15463, at, 10, 0);
    const event = { player: f.player, item: inventory.get(slot), itemId, itemSlot: slot, object, objectId: 15463, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false };
    PM.emitItemOnObject(event);
    return event.handled;
  };
  const dropped = [];
  const boxes = [];
  t.mock.method(f.player.getDialogueManager(), "startDialogues", (chain) => boxes.push(chain));
  const dropMeta = [];
  t.mock.method(core.ItemOnGroundManager, "registerLocation", (_owner, floorItem) => { dropped.push(floorItem.getId()); dropMeta.push(floorItem.getMeta()); });
  inventory.adds(item("Bronze med helm"), 1);
  inventory.get(inventory.getSlotForItemId(item("Bronze med helm"))).setMetaValue("crystal-armour", { charges: 7 });
  inventory.adds(item("Ram skull helm"), 1);
  inventory.adds(item("Bronze dagger"), 1);
  for (const name of ["Ram skull helm", "Bronze dagger"]) {
    assert.ok(onStand(item(name)), name);
    assert.equal(inventory.getAmount(item(name)), 1, `${name} stays`);
  }
  assert.ok(f.messages.includes("That is too valuable to use here. What if it fell off?"), f.messages.join("|"));
  assert.ok(f.messages.includes("You can't put that on a hatstand."), f.messages.join("|"));
  assert.ok(!done(f, "use-a-hat-stand"));
  inventory.adds(19699, 1); // a Hornwood helm: a Destroy option, so it stays
  assert.ok(onStand(19699));
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(inventory.getAmount(19699), 1, "a Destroy hat stays");
  assert.ok(f.messages.includes("It'll probably fall off if you do that."), f.messages.join("|"));
  assert.ok(!done(f, "use-a-hat-stand"), "a refused hat does not count");
  inventory.adds(6886, 1); // an energised progress hat: Destroy, but the Wiki's exception
  assert.ok(onStand(item("Bronze med helm")));
  assert.ok(onStand(6886), "a second use while one runs is refused");
  assert.equal(inventory.getAmount(6886), 1, "the second hat stays");
  assert.equal(inventory.getAmount(item("Bronze med helm")), 1, "the hat is still there on the click's tick");
  assert.ok(!done(f, "use-a-hat-stand"), "the task comes after the fall");
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(inventory.getAmount(item("Bronze med helm")), 0, "the hat left the pack");
  assert.deepEqual(dropped, [item("Bronze med helm")], "and fell to the floor");
  assert.deepEqual(dropMeta[0], { "crystal-armour": { charges: 7 } }, "with its charges and other metadata");
  assert.equal(boxes.length, 1, "only the fall opens a box; the refusals are game messages");
  assert.ok(!f.messages.includes("Oops - it fell off the hatstand!"), "no separate game message: the box is the chat line");
  assert.ok(done(f, "use-a-hat-stand"), f.messages.join("|"));
  assert.ok(onStand(6886));
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(inventory.getAmount(6886), 0, "the energised progress hat falls too");
  inventory.adds(6887, 1);
  assert.ok(onStand(6887));
  core.TaskManager.cancelTasks(f.player); // logout: Player.onLogout's sweep
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(inventory.getAmount(6887), 1, "a use cut short by logout takes nothing");
});

test("Hat stand: a logout after the hat has fallen keeps the task; one before the fall takes nothing", async (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const inventory = f.player.getInventory();
  const at = f.player.getLocation();
  const use = (itemId) => PM.emitItemOnObject({ player: f.player, item: inventory.get(inventory.getSlotForItemId(itemId)), itemId, itemSlot: inventory.getSlotForItemId(itemId), object: new core.GameObject(15463, at, 10, 0), objectId: 15463, location: { x: at.getX(), y: at.getY(), z: at.getZ() }, handled: false });
  t.mock.method(core.ItemOnGroundManager, "registerLocation", () => {});
  inventory.adds(6887, 1);
  use(6887);
  core.TaskManager.cancelTasks(f.player); // logout before the fall
  for (let i = 0; i < 4; i++) core.TaskManager.process();
  assert.equal(inventory.getAmount(6887), 1);
  assert.ok(!done(f, "use-a-hat-stand"));
  use(6887);
  core.TaskManager.process(); // the fall
  core.TaskManager.cancelTasks(f.player); // Player.onLogout's sweep, before the save
  assert.equal(inventory.getAmount(6887), 0, "the hat fell");
  assert.ok(done(f, "use-a-hat-stand"), "and the task is kept");
});

test("Trailblazer 2020: Take the Advanced Shortcut to the Cosmic Altar through the real Zanaris jutting wall (the deed Trailblazer Reloaded maps by its name)", async (t) => {
  core.RegionManager.loadMapFiles(2409, 4401);
  const f = pactsCharacter(t, [2409, 4400, 0], [1, 3]);
  f.player.setAttribute("league:type", 2);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.AGILITY, 99);
  skills.setCurrentLevel(core.Skill.AGILITY, 99);
  f.player.moveTo(new core.Location(2409, 4400, 0));
  f.player.needsPlacement = false;
  await send(f, { type: "object_option", id: 17002, x: 2409, y: 4401, action: "Squeeze-past" }, 16);
  assert.notEqual(f.player.getLocation().getY(), 4400, `the wall was crossed: ${f.messages}`);
  assert.ok(done(f, "take-the-advanced-shortcut-to-the-cosmic-altar"), `${f.messages}`);
});

// #7455: exercise resolved native hits and death, not a synthetic task receipt.
test('7455 Jaguar: only positive resolved damage disqualifies; warrior counts too', t => {
  const task = 'defeat-a-jaguar-without-taking-any-damage-from-it';
  const npcId = name => {
    const id = Array.from({length:core.CacheDefinitions.getCounts().npcs}, (_,i)=>i)
      .find(i=>core.CacheDefinitions.getNpc(i)?.name === name);
    assert.notEqual(id, undefined, name); return id;
  };
  for (const [name, damage, otherVictim, expected] of [
    ['Jaguar',0,false,true], ['Jaguar warrior',0,false,true],
    ['Jaguar',1,false,false], ['Jaguar warrior',1,true,false],
    ['Jaguar cub',0,false,false],
  ]) {
    const f = pactsCharacter(t);
    const victim = otherVictim ? pactsCharacter(t).player : f.player;
    const npc = new core.NPC(npcId(name), f.player.getLocation().clone());
    npc.setRegistered(true); npc.setNeedsPlacement(false);
    t.after(()=>{npc.setRegistered(false);core.TaskManager.cancelTasks(npc);});
    const hit = new core.PendingHit(npc,victim,core.CombatFactory.MELEE_COMBAT,
      {damage,rollAccuracy:false,experience:false,handleAfterHitEffects:false});
    core.CombatFactory.executeHit(hit);
    victim.getCombat().getHitQueue().process(core.World.getProcessCycle()+1);
    const kill = new core.PendingHit(f.player,npc,core.CombatFactory.MELEE_COMBAT,
      {damage:npc.getHitpoints(),rollAccuracy:false,experience:false,handleAfterHitEffects:false});
    core.CombatFactory.executeHit(kill);
    npc.getCombat().getHitQueue().process(core.World.getProcessCycle()+2);
    assert.equal(npc.getHitpoints(),0);
    const {NPCDeathTask}=require('../dist/game/task/impl/NPCDeathTask');
    const death=new NPCDeathTask(npc);death.execute();death.execute();
    assert.equal(done(f,task),expected,`${name}, damage=${damage}, another player=${otherVictim}`);
  }
});

test('7455 Hotfoot: actual Fishing delivery counts accepted cooked swordfish, including banked doubles', t => {
  const Fishing=require('../plugins/skills/Fishing.plugin');
  const task='cook-100-swordfish';
  const fresh=(picks={1:1})=>{
    const f=pactsCharacter(t);f.player.setAttribute('league:relics',picks);
    f.player.getEquipment().setItem(core.Equipment.FEET_SLOT,new core.Item(core.ItemIdentifiers.SEARING_BOOTS));
    return f;
  };
  const f=fresh();
  const inventory=f.player.getInventory();
  const catchFish=(who,raw='Raw swordfish',amount=1)=>Fishing.giveCatch(who.player,item(raw),amount,100);
  for(let i=0;i<99;i++){catchFish(f);inventory.deleteNumber(item('Swordfish'),1);}
  assert.equal(done(f,task),false,'99 actual cooked fish are below the threshold');
  catchFish(f);assert.equal(done(f,task),true,'the 100th actual cooked product completes it');
  assert.equal(inventory.getAmount(item('Raw swordfish')),0);
  const banked=fresh({0:1,1:1});
  for(let i=0;i<49;i++)catchFish(banked);
  assert.equal(done(banked,task),false,'49 catches bank 98 cooked fish');
  assert.equal(banked.player.getBank(core.Bank.getTabForItem(banked.player,item('Swordfish'))).getAmount(item('Swordfish')),98);
  catchFish(banked);assert.equal(done(banked,task),true,'the 100th banked cooked fish counts too');
  assert.equal(banked.player.getInventory().getAmount(item('Swordfish')),0,'banking does not require leftover inventory delivery');
  for(const [guard,mutate] of [
    ['no relic',p=>p.setAttribute('league:relics',{})],
    ['no boots',p=>p.getEquipment().resetItems()],
    ['other league',p=>p.setAttribute('league:type',5)],
    ['normal world',p=>p.setProfile('main')],
    ['full inventory',p=>p.getInventory().adds(item('Logs'),28)],
  ]){
    const g=fresh();mutate(g.player);for(let i=0;i<100;i++)catchFish(g);
    assert.equal(done(g,task),false,guard);
    assert.equal(g.player.getInventory().getAmount(item('Swordfish')),0,`${guard}: no cooked output was accepted`);
  }
  const noRecipe=fresh();for(let i=0;i<100;i++)catchFish(noRecipe,'Seaweed');
  assert.equal(done(noRecipe,task),false,'no cooked recipe is no cooked swordfish');
});

test("Hotfoot: its cooked fish count as food cooked (Successfully Cook 5 Pieces of Food), each fish once", (t) => {
  const Fishing = require("../plugins/skills/Fishing.plugin");
  const f = pactsCharacter(t);
  f.player.setAttribute("league:relics", { 1: 1 });
  f.player.getEquipment().setItem(core.Equipment.FEET_SLOT, new core.Item(core.ItemIdentifiers.SEARING_BOOTS));
  for (const skill of [core.Skill.COOKING, core.Skill.FISHING]) {
    f.player.getSkillManager().setMaxLevel(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99);
  }
  const progress = () => (f.player.getAttribute("league:task-progress") ?? {})["successfully-cook-5-pieces-of-food"] ?? 0;
  for (let i = 0; i < 4; i++) Fishing.giveCatch(f.player, item("Raw shrimps"), 1, 10);
  assert.equal(f.player.getInventory().getAmount(item("Shrimps")), 4, "the boots cook the catch");
  assert.equal(progress(), 4, "one a fish");
  assert.ok(!done(f, "successfully-cook-5-pieces-of-food"), "four cooked");
  Fishing.giveCatch(f.player, item("Raw shrimps"), 1, 10);
  assert.ok(done(f, "successfully-cook-5-pieces-of-food"), "five cooked by the boots");
});

test("7455 Ent trail: walking over the reported pair grants task credit and activates the perk", async (t) => {
  const first = [1369, 3344];
  const second = [1367, 3342];
  const task = "step-onto-an-ent-trail";
  const f = pactsCharacter(t, [...first, 0], [1, 21]);
  const charges = core.CacheDefinitions.getVarbitId("ent_totems_trail_xp_buff_actions");
  const sender = f.player.getPacketSender();
  const { encodeLocAnim, encodeSound, encodeTileSpotAnim } = require("../dist/net/protocol/ClientProtocol");
  const outgoing = t.mock.method(f.player.getSession(), "sendClientPacket");
  const animation = core.CacheDefinitions.getSeqId("nature_ent01_trail01_active_idle");
  const bloom = core.CacheDefinitions.getSpotanimId("druidicspirit_bloom_spotanim");
  assert.equal(animation, 12346, "cache sequence named in the recording");
  assert.equal(bloom, 263, "cache bloom graphic named in the recording");
  const inactive = core.CacheDefinitions.getSeqId("nature_ent01_trail01_inactive_idle");
  assert.equal(inactive, 12344, "cache sequence used when another trail opens");
  const flowerAnimations = (part, tile, sequence = animation) => {
    const id = core.CacheDefinitions.getLocId(`ent_totems_trail_part_${part}`);
    const flower = core.ObjectManager.objectsAt(new core.Location(...tile, 0)).find((object) => object.getId() === id);
    const expected = encodeLocAnim(id, ...tile, 0, flower.getType(), flower.getFace(), sequence);
    return outgoing.mock.calls.filter(({ arguments: [packet] }) => packet.equals(expected)).length;
  };
  // Live sends synth_sound 10393 with each step's animation and 10385 with the bloom (232/03127, 242/900262).
  const soundsOf = (id) => {
    const expected = encodeSound(id, { loops: 1, delay: 0 });
    return outgoing.mock.calls.filter(({ arguments: [packet] }) => packet.equals(expected)).length;
  };
  const bloomsAt = (tile) => {
    const expected = encodeTileSpotAnim(bloom, ...tile, 0, 0, 0);
    return outgoing.mock.calls.filter(({ arguments: [packet] }) => packet.equals(expected)).length;
  };
  core.RegionManager.loadMapFiles(...first);

  for (const [part, tile] of [first, second].entries()) {
    const id = core.CacheDefinitions.getLocId(`ent_totems_trail_part_${part}`);
    const at = new core.Location(...tile, 0);
    const flowerExists = () => core.ObjectManager.objectsAt(at).some((object) => object.getId() === id);
    for (let tick = 0; tick < 80 && !flowerExists(); tick++) core.TaskManager.process();
    assert.ok(flowerExists(), "the production Ent places the flower from the report");
  }

  f.player.process();
  assert.equal(done(f, task), false, "standing on a flower does not count as stepping");
  const walk = async ([worldX, worldY], run = false) => {
    await send(f, { type: "move", worldX, worldY, modifierFlags: 0, run }, 0);
    f.player.process();
    assert.deepEqual([f.player.getLocation().getX(), f.player.getLocation().getY()], [worldX, worldY]);
  };

  await walk([1370, 3344]);
  await walk([1368, 3344], true);
  assert.equal(f.player.getMovementQueue().didRunThisCycle(), true, "the first flower was the intermediate run tile");
  assert.equal(done(f, task), true, "the real movement packet grants the task after one flower");
  assert.equal(sender.getVarbit(charges), 0, "one flower alone grants no XP perk");
  assert.equal(flowerAnimations(0, first), 1, "the first flower plays the active sequence");
  assert.equal(flowerAnimations(1, second), 0, "the other flower waits for its own step");
  assert.equal(bloomsAt(first), 0, "one flower does not play the activation bloom");
  assert.equal(bloomsAt(second), 0, "the bloom waits for the completing step");
  assert.equal(soundsOf(10393), 1, "the first flower step plays its sound");
  assert.equal(soundsOf(10385), 0, "no completion sound before the pair completes");

  const Trails = require("../plugins/minigames/valetotems/Trails.ValeTotems");
  const otherPair = { parts: [] };
  const otherFirst = [1367, 3343];
  Trails.placeFlower(otherPair, 0, new core.Location(...otherFirst, 0));
  Trails.placeFlower(otherPair, 1, new core.Location(1366, 3343, 0));
  t.after(() => Trails.removePair(otherPair));

  await walk(otherFirst);
  assert.equal(flowerAnimations(0, first, inactive), 1, "switching trails closes the first flower");
  assert.equal(flowerAnimations(0, otherFirst), 1, "the newly stepped flower opens on the same tick");
  assert.equal(sender.getVarbit(charges), 0, "steps on different trails do not grant the perk");

  await walk(second);
  assert.equal(flowerAnimations(0, otherFirst, inactive), 1, "returning to the first trail closes the other half-open flower");
  assert.equal(sender.getVarbit(charges), 0, "the reset flower no longer counts toward completion");
  assert.equal(flowerAnimations(1, second), 1, "the second flower opens as a new first step");
  assert.equal(bloomsAt(second), 0, "the restarted pair has not bloomed yet");

  await walk([1368, 3343]);
  await walk(first);
  assert.equal(sender.getVarbit(charges), 4, "stepping both flowers again activates the perk");
  assert.ok(f.messages.some((message) => message.includes("You feel closer to the ent!")));
  assert.equal(flowerAnimations(0, first), 2, "stepping the reset flower reopens it");
  assert.equal(bloomsAt(first), 1, "the bloom is at the completing flower");
  assert.equal(soundsOf(10393), 4, "every new step plays the step sound: first, other pair, restarted, completing");
  assert.equal(soundsOf(10385), 1, "the completing step plays the completion sound with the bloom");

  await walk([1368, 3343]);
  await walk(otherFirst);
  assert.equal(flowerAnimations(0, otherFirst), 2, "the other unfinished pair also restarts");
  assert.equal(sender.getVarbit(charges), 4, "starting a new pair preserves earned charges");
  await walk(second);
  assert.equal(flowerAnimations(1, second), 1, "a completed pair stays complete after switching");
  assert.equal(bloomsAt(second), 0, "a completed pair does not bloom again");
  assert.equal(bloomsAt(first), 1, "the original pair blooms once");
});

test("Civitas workshop: both cache ovens count only after a piece is fired there", async (t) => {
  const id = core.ObjectIdentifiers.POTTERY_OVEN_2;
  const task = "use-the-pottery-oven-in-civitas";
  const unfired = item("Unfired bowl");
  const { CREATION_MENU_GROUP_ID, CREATION_MENU_FIRST_ITEM_COMPONENT } = require("../dist/net/packet/PacketSender");
  const fire = async (f, x, y, itemOnOven) => {
    const inventory = f.player.getInventory();
    const option = { type: "object_option", id, x, y, action: "Fire" };
    await send(f, option, 3);
    assert.equal(done(f, task), false, "a click with no pottery earns no credit");
    assert.ok(!f.player.getCreationMenu());
    f.player.getSkillManager().setCurrentLevel(core.Skill.CRAFTING, 30);
    inventory.add(new core.Item(unfired), true);
    const packet = itemOnOven
      ? { type: "item_on_object", itemId: unfired, slot: inventory.getSlotForItemId(unfired), widgetId: 149 << 16, objectId: id, x, y }
      : option;
    await send(f, packet, 4);
    assert.equal(done(f, task), false, "opening the firing menu earns no credit");
    const index = f.player.getCreationMenu()?.getItems().indexOf(unfired) ?? -1;
    assert.ok(index >= 0, f.messages.join(" | "));
    const widgetId = (CREATION_MENU_GROUP_ID << 16) | (CREATION_MENU_FIRST_ITEM_COMPONENT + index);
    await send(f, { type: "dialogue_continue", widgetId, childIndex: 1 }, 10);
    assert.equal(inventory.getAmount(item("Bowl")), 1, "the normal Crafting action fires a bowl");
  };

  for (const x of [1764, 1767]) {
    const y = 3094;
    const f = pactsCharacter(t, [x, y + 1, 0], [1, 21]);
    assert.ok(core.MapObjects.get(id, new core.Location(x, y, 0), null), "use the city oven from the cache");
    await fire(f, x, y, x === 1767);
    assert.equal(done(f, task), true);
  }
  const away = pactsCharacter(t, [1666, 3136, 0], [1, 21]);
  const otherOven = new core.GameObject(id, new core.Location(1667, 3136, 0), 10, 0, null);
  core.ObjectManager.register(otherOven, true);
  t.after(() => core.ObjectManager.deregister(otherOven, true));
  await fire(away, 1667, 3136, false);
  assert.equal(done(away, task), false, "the same oven ID away from the workshop does not count");
});

test("7455 Tlati: chopping the rainforest's actual ordinary tree counts outside the old hardwood bounds", async (t) => {
  const task = "chop-a-tree-in-the-tlati-rainforest";
  const treeId = core.ObjectIdentifiers.TREE_168;
  const f = pactsCharacter(t, [1329, 3099, 0], [1, 21]);
  f.player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 99);
  f.player.getInventory().add(new core.Item(item("Rune axe")), true);
  core.RegionManager.loadMapFiles(1330, 3099);
  assert.ok(core.MapObjects.get(treeId, new core.Location(1330, 3099, 0), null), "the cache places a normal tree outside the old boxes");
  t.mock.method(Math, "random", () => (/maybeDropBirdNest|maybeGiveEntSeed/.test(new Error().stack) ? 0.99 : 0));
  await send(f, { type: "object_option", id: treeId, x: 1330, y: 3099, action: "Chop down" }, 12);
  assert.ok(f.player.getInventory().getAmount(item("Logs")) > 0, "the genuine rainforest tree yields logs");
  assert.equal(done(f, task), true);

  const outside = pactsCharacter(t, [1399, 3100, 0], [1, 21]);
  assert.ok(await chop(t, outside, 1399, 3100) > 0, "a successful chop at the outer edge");
  assert.equal(done(outside, task), false, "the outside tree does not count even when the player is inside");

  const valley = pactsCharacter(t, [1357, 3184, 0], [1, 21]);
  valley.player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 99);
  valley.player.getInventory().add(new core.Item(item("Rune axe")), true);
  core.RegionManager.loadMapFiles(1358, 3184);
  await send(valley, { type: "object_option", id: core.ObjectIdentifiers.DEAD_TREE, x: 1358, y: 3184, action: "Chop down" }, 12);
  assert.ok(valley.player.getInventory().getAmount(item("Logs")) > 0, "the cache-placed Auburn Valley dead tree yields logs");
  assert.equal(done(valley, task), false, "an Auburn Valley chop does not count as a Tlati Rainforest chop");

  // Cache trees on opposite sides of the southern cut. Both are in the old task area.
  for (const [x, y, id, expected] of [
    [1274, 2989, treeId, true],
    [1383, 2980, core.ObjectIdentifiers.TREE_3, false],
  ]) {
    const coast = pactsCharacter(t, [x - 1, y, 0], [1, 21]);
    coast.player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 99);
    coast.player.getInventory().add(new core.Item(item("Rune axe")), true);
    assert.ok(core.MapObjects.get(id, new core.Location(x, y, 0), null), `cache tree at ${x}, ${y}`);
    await send(coast, { type: "object_option", id, x, y, action: "Chop down" }, 12);
    assert.ok(coast.player.getInventory().getAmount(item("Logs")) > 0, `successful chop at ${x}, ${y}`);
    assert.equal(done(coast, task), expected, `Tlati task credit at ${x}, ${y}`);
  }
});


test('7455 Hotfoot Knapsack: accepted cooked output counts once; partial/full/kind refusals never invent products', t => {
  const Fishing=require('../plugins/skills/Fishing.plugin');
  const Storage=require('../plugins/items/storage/Common.StorageItems');
  const Knapsack=require('../plugins/items/storage/Knapsack.StorageItems');
  const task='cook-100-swordfish', cooked=item('Swordfish');
  const fresh=(closed=false)=>{
    const f=pactsCharacter(t);f.player.setAttribute('league:relics',{0:2,1:1});
    f.player.getEquipment().setItem(core.Equipment.FEET_SLOT,new core.Item(core.ItemIdentifiers.SEARING_BOOTS));
    f.player.getInventory().adds(core.CacheDefinitions.getObjId(closed?'barbarian_knapsack_closed':'barbarian_knapsack'),1);
    return f;
  };
  const catchFish=(f,amount=1)=>Fishing.giveCatch(f.player,item('Raw swordfish'),amount,100);
  const progress=f=>f.player.getAttribute('league:task-progress')?.[task]??0;
  const receipts=[];let observing=true;
  PM.createApi('HotfootKnapsackObserve').onCustomEvent('skills:produced',e=>{if(observing&&e.itemId===cooked)receipts.push(e);});
  t.after(()=>{observing=false;});
  const fullPack=fresh();fullPack.player.getInventory().adds(item('Logs'),27);
  for(let i=0;i<99;i++)catchFish(fullPack);
  assert.equal(done(fullPack,task),false,'99 accepted cooked fish remain below threshold');
  assert.equal(progress(fullPack),99);
  catchFish(fullPack);
  assert.equal(done(fullPack,task),true,'100 accepted into the Knapsack completes the real task');
  assert.equal(Storage.amountOf(fullPack.player,Knapsack.family,cooked),100);
  assert.equal(fullPack.player.getInventory().getAmount(cooked),0);
  assert.equal(fullPack.player.getBank(core.Bank.getTabForItem(fullPack.player,cooked)).getAmount(cooked),0);
  assert.equal(receipts.filter(e=>e.player===fullPack.player).reduce((n,e)=>n+e.amount,0),100,'exactly once');

  const split=fresh();
  assert.equal(Storage.store(split.player,Knapsack.family,cooked,139),139,'pre-existing bag contents are not new cooking');
  catchFish(split,3);
  assert.equal(Storage.amountOf(split.player,Knapsack.family,cooked),140);
  assert.equal(split.player.getInventory().getAmount(cooked),2);
  assert.equal(progress(split),3,'one stored + two actual inventory products, without counting the old139');

  const partial=fresh();Storage.store(partial.player,Knapsack.family,cooked,139);
  partial.player.getInventory().adds(item('Logs'),27);
  const floor=[];
  t.mock.method(core.ItemOnGroundManager,'registers',(player,dropped)=>{floor.push([player,dropped.getId(),dropped.getAmount()]);});
  catchFish(partial,3);
  assert.equal(Storage.amountOf(partial.player,Knapsack.family,cooked),140);
  assert.deepEqual(floor,[[partial.player,cooked,2]],'the two the Knapsack and inventory refuse go on the floor, not lost');
  assert.equal(progress(partial),3,'one accepted + two on the floor; the old 139 do not count');
  for(let i=0;i<100;i++)catchFish(partial);
  assert.equal(progress(partial),3,'full container + full inventory: nothing is cooked, no further products');
  assert.equal(floor.length,1,'nor dropped');
  core.ItemOnGroundManager.registers.mock.restore();
  assert.equal(done(partial,task),false);

  const rawStored=fresh();
  const barrel=Storage.FAMILIES.get('fish-barrel');
  rawStored.player.getInventory().adds(core.CacheDefinitions.getObjId('fish_barrel_open'),1);
  assert.equal(Storage.store(rawStored.player,barrel,item('Raw swordfish'),27),27);
  catchFish(rawStored,3);
  assert.equal(Storage.amountOf(rawStored.player,barrel,item('Raw swordfish')),28);
  assert.equal(Storage.amountOf(rawStored.player,Knapsack.family,cooked),2);
  assert.equal(progress(rawStored),2,'one raw fish stored before processing is not cooked output');

  for(const closed of [false,true]){
    const refused=fresh(closed);
    if(!closed)for(const name of ['Logs','Coal','Raw shrimps'])Storage.store(refused.player,Knapsack.family,item(name),1);
    refused.player.getInventory().adds(item('Logs'),27);
    for(let i=0;i<100;i++)catchFish(refused);
    assert.equal(Storage.amountOf(refused.player,Knapsack.family,cooked),0);
    assert.equal(progress(refused),0,closed?'closed Knapsack':'fourth-kind refusal');
    assert.equal(done(refused,task),false);
  }
});

test("Amulet of the Eye worn under the Al Kharid portal, not away from it", async (t) => {
  for (const [at, expected] of [[[3345, 3292, 0], true], [[3345, 3270, 0], false]]) {
    const f = pactsCharacter(t, at, [1, 6]);
    f.player.setAttribute("league:type", 4);
    f.player.setAttribute("league:areas", [1, 6]);
    f.player.moveTo(new core.Location(...at));
    assert.equal(f.player.getLocation().getY(), at[1], "stands where the test puts it");
    f.player.getInventory().add(new core.Item(item("Amulet of the Eye")), true);
    await inventoryOption(f, "Amulet of the Eye", "Wear", 2, 2);
    assert.equal(done(f, "equip-the-amulet-of-the-eye-under-the-portal"), expected, `${at}: ${f.messages.join(" | ")}`);
  }
});

test("Leagues V: the north Lumbridge staircase, a Varrock cabbage, a Gorak's gem, a gang boss and the Hunters' loot sacks", async (t) => {
  const at5 = (at) => {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", 5);
    f.player.setAttribute("league:areas", [1, 2, 3]);
    f.player.moveTo(new core.Location(...at));
    f.player.needsPlacement = false;
    return f;
  };
  const climb = async (y, action = "Climb-up", z = 1) => {
    core.RegionManager.loadMapFiles(3206, y);
    const f = at5([3206, y, 0]);
    await send(f, { type: "object_option", id: 56230, x: 3204, y, action }, 12);
    assert.equal(f.player.getLocation().getZ(), z, `climbed at ${y} ${f.player.getLocation().toString()} ${f.messages}`);
    return f;
  };
  assert.ok(!done(await climb(3207), "use-the-northern-staircase-in-lumbridge"), "the south staircase");
  assert.ok(done(await climb(3229), "use-the-northern-staircase-in-lumbridge"));
  assert.ok(done(await climb(3229, "Top-floor", 2), "use-the-northern-staircase-in-lumbridge"), "Top-floor goes up from the bottom floor too");

  core.RegionManager.loadMapFiles(3227, 3386);
  const picker = at5([3226, 3386, 0]);
  await send(picker, { type: "object_option", id: 1161, x: 3227, y: 3386, action: "Pick" }, 6);
  assert.ok(done(picker, "pick-a-cabbage-in-varrock"), `${picker.messages}`);

  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const roll = (npcId, name) => PM.emitCustomEvent("npc-drops:roll", { player: f.player, npc: null, npcId, drops: [{ itemId: item(name), amount: 1 }], countKill: false });
  roll(core.NpcIdentifiers.GOBLIN, "Uncut ruby");
  roll(1834, "Iron halberd");
  assert.ok(!done(f, "get-a-gem-from-a-gorak"), "a goblin's ruby and a Gorak's halberd");
  roll(1834, "Uncut ruby");
  assert.ok(done(f, "get-a-gem-from-a-gorak"));
  killWith(f, "Gang boss");
  assert.ok(done(f, "defeat-a-gang-boss"));
  for (const tier of ["adept", "master"]) {
    const sack = core.ItemIdentifiers[`HUNTERS_LOOT_SACK_${tier.toUpperCase()}_`];
    f.player.getInventory().resetItems();
    f.player.getInventory().adds(sack, 1);
    const id = `open-${tier === "adept" ? "an-adept" : "a-master"}-hunter-s-loot-sack`;
    assert.ok(!done(f, id), `${tier} unopened`);
    assert.ok(PM.emitItemAction({ player: f.player, itemId: sack, item: f.player.getInventory().getItems()[0], slot: 0, clickType: 1, option: "Open", handled: false }));
    assert.ok(done(f, id), `${tier} opened: ${f.messages}`);
  }
});

test("Have a conversation with a cat: a grown cat understood (catspeak amulet), not a kitten or a purr", async (t) => {
  const cases = [["Cat", "Catspeak amulet", true], ["Cat", "Catspeak amulet(e)", true], ["Cat", null, false], ["Kitten", "Catspeak amulet", false]];
  for (const [name, amulet, expected] of cases) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", 4);
    if (amulet) f.player.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(amulet.endsWith("(e)") ? core.ItemIdentifiers.CATSPEAK_AMULET_E_ : core.ItemIdentifiers.CATSPEAK_AMULET, 1));
    let id = core.NpcIdentifiers.CAT_2;
    if (name === "Kitten") for (id = 5591; core.NpcDefinition.forId(id).getName() !== "Kitten"; id++);
    assert.equal(core.NpcDefinition.forId(id).getName(), name);
    const at = f.player.getLocation();
    const cat = core.NPC.create(id, new core.Location(at.getX() + 1, at.getY(), at.getZ()));
    core.World.getNpcs().add(cat);
    t.after(() => core.World.getNpcs().remove(cat));
    await send(f, { type: "npc_option", index: cat.getIndex(), clickType: 3 }, 4);
    assert.equal(done(f, "have-a-conversation-with-a-cat"), expected, `${name} ${amulet}: ${f.messages.join(" | ")} active=${f.player.getDialogueManager().isActive()}`);
  }
});

test("deed (Raging Echoes): the Certer kebab, Shayzien (5) smithing and the Charos rum line (Wiki: Certer, Shayzien armour, Transcript:Customs officer)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const kebab = core.ItemIdentifiers.KEBAB;
  PM.emitCustomEvent("random-events:reward", { player: f.player, itemId: kebab, amount: 1, source: null });
  assert.ok(!done(f, "obtain-a-kebab-from-the-certer-brothers"), "another event's kebab");
  PM.emitCustomEvent("random-events:reward", { player: f.player, itemId: kebab, amount: 1, source: "certer" });
  assert.ok(done(f, "obtain-a-kebab-from-the-certer-brothers"));
  PM.emitCustomEvent("skills:produced", { player: f.player, itemId: 13357, amount: 1 });
  assert.ok(!done(f, "smith-shayzien-5"), "a (1) piece");
  PM.emitCustomEvent("skills:produced", { player: f.player, itemId: 13381, amount: 1 });
  assert.ok(done(f, "smith-shayzien-5"));
  const line = (npcId) => { const e = { player: f.player, step: { player: f.player }, npcId, text: "This is not the Karamja rum we are looking for." }; PM.emitCustomEvent("npc-dialogue:line", e); e.after?.(); };
  line(1);
  assert.ok(!done(f, "smuggle-some-rum"));
  line(14984);
  assert.ok(done(f, "smuggle-some-rum"));
  assert.ok(!done(f, "stun-a-monster"));
  PM.emitCustomEvent("thieving:blackjack-knockout", { player: f.player, npcId: 3549 });
  assert.ok(!done(f, "stun-a-monster"), "a Knock-Out is not the combat stun (rsprox 1757: two Knock-Outs award nothing)");
  PM.emitCustomEvent("combat:blackjack-stun", { player: f.player, ticks: 2 });
  assert.ok(done(f, "stun-a-monster"), "a blackjack's combat stun (rsprox 1757 t21614)");
});

test("deed (Raging Echoes): Capture 10 sandworms counts ten sandworm catches", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const catchOne = (method) => PM.emitCustomEvent("hunter:success", { player: f.player, method, xp: 10 });
  for (let i = 0; i < 9; i++) catchOne("sandworms");
  catchOne("herbiboar");
  assert.ok(!done(f, "capture-10-sandworms"));
  catchOne("sandworms");
  assert.ok(done(f, "capture-10-sandworms"));
});

test("deed: Get a chair to follow you completes in Trailblazer Reloaded and Raging Echoes on chair:followed", (t) => {
  for (const league of [4, 5]) {
    const f = pactsCharacter(t);
    f.player.setAttribute("league:type", league);
    assert.ok(!done(f, "get-a-chair-to-follow-you"));
    PM.emitCustomEvent("chair:followed", { player: f.player });
    assert.ok(done(f, "get-a-chair-to-follow-you"), `league ${league}`);
  }
});

test("deed (Raging Echoes): Grandpa Jack's rod and Meztlan's banishment are credited at their lines (RSProx 4182 t4039; Wiki: Grandpa Jack)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 5);
  const line = (npcId, text) => { const e = { player: f.player, step: { player: f.player }, npcId, text }; PM.emitCustomEvent("npc-dialogue:line", e); e.after?.(); };
  const said = "I used to work downstairs... but I started using the lab after hours for my own projects and the supervisor found out. Now I've been assigned to rooftop duty to look after the plants.";
  line(1, said);
  assert.ok(!done(f, "investigate-meztlan"), "another NPC");
  line(13922, said);
  assert.ok(done(f, "investigate-meztlan"));
  assert.ok(!done(f, "obtain-jack-s-legendary-rod"));
  PM.emitCustomEvent("fishing-contest:rod-bought", { player: f.player });
  assert.ok(done(f, "obtain-jack-s-legendary-rod"));
});

test("Trailblazer League (2020): Daeyalt shards, 60 clean agility tickets and the Prince Awowogei back", (t) => {
  const f = pactsCharacter(t);
  const { player } = f;
  player.setAttribute("league:type", 2);
  PM.emitCustomEvent("daeyalt:converted", { player, amount: 1999 });
  assert.equal(done(f, "convert-2-000-daeyalt-shards-into-essence"), false, "1999 is short");
  PM.emitCustomEvent("daeyalt:converted", { player, amount: 2000 });
  assert.equal(done(f, "convert-2-000-daeyalt-shards-into-essence"), true);
  PM.emitCustomEvent("brimhaven-agility-arena:streak", { player, tickets: 59 });
  assert.equal(done(f, "receive-60-agility-arena-tickets-with-no-mistakes"), false, "59 is short");
  PM.emitCustomEvent("brimhaven-agility-arena:streak", { player, tickets: 60 });
  assert.equal(done(f, "receive-60-agility-arena-tickets-with-no-mistakes"), true);
  player.getEquipment().setItem(core.Equipment.CAPE_SLOT, new core.Item(item("Princely monkey"), 1));
  PM.emitCustomEvent("equipment:changed", { player });
  assert.equal(done(f, "equip-a-prince-awowogei-monkey-back"), true);
});

test("Shattered Relics: the Kourend III pack completes the favour and Architectural Alliance tasks", (t) => {
  const Unlocks = require("../plugins/modes/league/Unlocks.LeagueMode");
  const all = (f) => done(f, "friend-of-house-arceuus") && done(f, "friend-of-house-shayzien") && done(f, "architectural-alliance");
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 3);
  Unlocks._test.unlock(f.player, 2, { name: "Kourend II" });
  assert.ok(!done(f, "friend-of-house-arceuus"));
  Unlocks._test.unlock(f.player, 2, { name: "Kourend III" });
  assert.ok(all(f), "bought");

  const held = pactsCharacter(t);
  held.player.setAttribute("league:type", 3);
  held.player.setAttribute(Unlocks._test.UNLOCKS_ATTRIBUTE, { skills: [], bosses: [], quests: ["Kourend III"] });
  PM.emitCustomEvent("league:login", { player: held.player });
  assert.ok(all(held), "already held");
});

test("Shattered Relics: a fragment's cooked fish count for the Cooking tasks (league:food-cooked)", (t) => {
  const f = pactsCharacter(t);
  f.player.setAttribute("league:type", 3);
  PM.emitCustomEvent("league:food-cooked", { player: f.player, itemId: item("Shrimps"), amount: 5, skill: core.Skill.COOKING, kind: "hotfoot" });
  assert.ok(done(f, "cook-a-shrimp"));
  assert.ok(done(f, "successfully-cook-5-pieces-of-food"));
});
