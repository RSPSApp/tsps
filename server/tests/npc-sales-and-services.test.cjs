const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin.js");
let core, codec, nextIndex = 9880;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
});
after(() => PM.emitServerShutdown({}));

function fixture(t) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: packet => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername(`sales${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3170, 3176));
  const connection = new ClientConnection(channel); connection.player = player;
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, packets };
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

function options(f) {
  return core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
}

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
}

/** Continues until the next menu or the end, returning the lines shown. */
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 15 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}

async function talk(f, npcId, location) {
  const npc = core.NPC.create(npcId, location);
  assert.ok(core.World.getNpcs().add(npc)); // a talk goes on only with an NPC that is still in the world
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  return readLines(f);
}

/** Answers each menu with the first option that matches, reading lines between them. */
async function converse(f, picks) {
  const lines = [];
  for (const pick of picks) {
    lines.push(...(await readLines(f)));
    const option = options(f).find((text) => pick.test(text));
    assert.ok(option, `menu offers ${pick} (got ${JSON.stringify(options(f))})`);
    await choose(f, option);
  }
  lines.push(...(await readLines(f)));
  return lines;
}

/** Fills every slot but the first with logs. */
function fill(inventory) {
  for (let slot = 1; slot < 28; slot++) inventory.setItem(slot, new core.Item(core.ItemIdentifiers.LOGS, 1));
}

/** Talks to the NPC and answers each menu with the first option matching the next pattern. */
async function run(f, npcId, picks) {
  const lines = await talk(f, npcId, new core.Location(3171, 3176));
  lines.push(...(await converse(f, picks)));
  return lines;
}

// Sales: [name, npc id, menu picks, item key, price, extra setup]
const SALES = [
  ["Dragon Inn cheap beer", 1320, [/cheap beer/i], "BEER", 2],
  ["Dragon Inn Dragon Bitter", 1320, [/Dragon Bitter/i], "DRAGON_BITTER", 2],
  ["Rusty Anchor Inn beer", 1313, [/buy a beer/i], "BEER", 2],
  ["Raqueel's beer", 10739, [/buy some beer/i, /Buy beer for 5/i], "BEER", 5],
  ["Warrens beer", 7911, [/buy a beer/i], "BEER", 2],
  ["Blue Moon Inn cabbage", 2895, [/sell me any food/i, /buy a cabbage/i], "CABBAGE", 1],
  ["Blurberry Bar lemon", 6532, [/ingredient/i, /lemon/i], "LEMON", 20],
  ["Blurberry Bar cocktail shaker", 6532, [/ingredient/i, /shaker/i], "COCKTAIL_SHAKER", 20],
  ["Ali the Carter's water", 4746, [/I'll buy|Ok, I feel sorry/i], "WATERSKIN_4_", 1000],
  ["Roavar's mead", 6527, [/buy a beer/i, /Yes please/i], "MOONLIGHT_MEAD", 5],
  ["Tindar's frogs' legs", 2311, [/Yes please/i], "COATED_FROGS_LEGS", 10],
  ["the Makeover Mage's amulet", 1306, [/Can I have one/i, /here you go/i], "YIN_YANG_AMULET", 100],
];

test("sales take the price and give the item in one step, refuse without coins or room, and do not repeat", async (t) => {
  const I = core.ItemIdentifiers;
  for (const [name, npcId, picks, key, price] of SALES) {
    // Exactly the price: bought, every coin gone.
    let f = fixture(t), inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, price));
    let lines = await run(f, npcId, picks);
    assert.equal(inventory.getAmount(I[key]), 1, `${name}: ${JSON.stringify(lines)}`);
    assert.equal(inventory.getAmount(I.COINS), 0, `${name} took the price`);
    // Twice in a row: the coins are gone, so nothing more comes.
    lines = await run(f, npcId, picks).catch(() => []);
    assert.equal(inventory.getAmount(I[key]), 1, `${name} twice`);
    // One coin short: nothing changes.
    f = fixture(t); inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, price - 1));
    if (price > 1) {
      await run(f, npcId, picks).catch(() => []);
      assert.equal(inventory.getAmount(I[key]), 0, `${name} short`);
      assert.equal(inventory.getAmount(I.COINS), price - 1, `${name} short coins kept`);
    }
    // A full bag with spare coins: nothing taken. (Exactly the price in a full bag frees the coin slot, as in Bartenders.)
    f = fixture(t); inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, price + 5)); fill(inventory);
    lines = await run(f, npcId, picks).catch(() => ["refused before the last menu"]);
    assert.equal(inventory.getAmount(I[key]), 0, `${name} full bag: ${JSON.stringify(lines)}`);
    assert.equal(inventory.getAmount(I.COINS), price + 5, `${name} full bag kept the coins`);
    // Exactly the price in a full bag: the coins' slot is freed for the item.
    f = fixture(t); inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, price)); fill(inventory);
    await run(f, npcId, picks);
    assert.equal(inventory.getAmount(I[key]), 1, `${name} full bag, exact coins`);
  }
});

test("the dyer takes the materials and 25 coins for each dye, and nothing without them", async (t) => {
  const I = core.ItemIdentifiers;
  const recipes = [["red", I.REDBERRIES, 3, I.RED_DYE], ["yellow", I.ONION, 2, I.YELLOW_DYE], ["blue", I.WOAD_LEAF, 2, I.BLUE_DYE]];
  for (const [colour, material, amount, dye] of recipes) {
    const picks = [/make some dye/i, new RegExp(`${colour} dye`, "i"), new RegExp(`make me some ${colour} dye`, "i")];
    let f = fixture(t), inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, 30)); inventory.setItem(1, new core.Item(material, amount));
    const lines = await run(f, 3442, picks);
    assert.equal(inventory.getAmount(dye), 1, `${colour}: ${JSON.stringify(lines)}`);
    assert.equal(inventory.getAmount(material), 0, `${colour} materials taken`);
    assert.equal(inventory.getAmount(I.COINS), 5, `${colour} 25 coins taken`);
    // Short of coins, or one material short: nothing changes.
    for (const [coins, held] of [[24, amount], [30, amount - 1]]) {
      f = fixture(t); inventory = f.player.getInventory();
      inventory.setItem(0, new core.Item(I.COINS, coins)); inventory.setItem(1, new core.Item(material, held));
      await run(f, 3442, picks).catch(() => []);
      assert.equal(inventory.getAmount(dye), 0, `${colour} ${coins} coins, ${held} materials`);
      assert.equal(inventory.getAmount(material), held);
      assert.equal(inventory.getAmount(I.COINS), coins);
    }
  }
});

test("free hand-ins come only with room, only when needed, and the spare spade is not given to anyone who has one", async (t) => {
  const I = core.ItemIdentifiers;
  const gifts = [["Konoo's spade", 6922, [/spare spade/i], "SPADE"], ["the Abyss book", 2583, [/need your help/i, /another Abyssal book/i], "ABYSSAL_BOOK"],
    ["the Fossil Island note book", 7769, [/lost my notebook/i], "FOSSIL_ISLAND_NOTE_BOOK"]];
  for (const [name, npcId, picks, key] of gifts) {
    let f = fixture(t), inventory = f.player.getInventory();
    let lines = await run(f, npcId, picks);
    assert.equal(inventory.getAmount(I[key]), 1, `${name}: ${JSON.stringify(lines)}`);
    f = fixture(t); inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, 1)); fill(inventory);
    const forceAdd = t.mock.method(inventory, "forceAdd");
    lines = await run(f, npcId, picks);
    assert.equal(inventory.getAmount(I[key]), 0, `${name} full bag`);
    assert.match(String(lines.at(-1)), /room|space/i, `${name} full bag, refused: ${JSON.stringify(lines)}`);
    // forceAdd would leave it at the player's feet.
    assert.equal(forceAdd.mock.callCount(), 0, `${name} full bag, nothing dropped: ${JSON.stringify(lines)}`);
    forceAdd.mock.restore();
  }
  // He keeps his spare when the player already has a spade.
  const f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(I.SPADE, 1));
  await run(f, 6922, [/spare spade/i]);
  assert.equal(inventory.getAmount(I.SPADE), 1);
  // The note book is not offered to someone who owns one, banked or carried.
  const g = fixture(t);
  g.player.getInventory().setItem(0, new core.Item(I.FOSSIL_ISLAND_NOTE_BOOK, 1));
  await talk(g, 7769, new core.Location(3171, 3176));
  assert.ok(options(g).length > 0, "the shop keeper's menu is up");
  assert.ok(!options(g).some((text) => /lost my notebook/i.test(text)), JSON.stringify(options(g)));
  // The Abyssal book is a replacement for a lost one: offered to someone with none, not to someone who has one banked.
  for (const banked of [false, true]) {
    const mage = fixture(t);
    if (banked) mage.player.getBank(0).add(new core.Item(I.ABYSSAL_BOOK, 1));
    await talk(mage, 2583, new core.Location(3171, 3176));
    await choose(mage, "I need your help with something.");
    await readLines(mage);
    assert.ok(options(mage).length > 0, "the Dark Mage's help menu is up");
    assert.equal(options(mage).some((text) => /another Abyssal book/i.test(text)), !banked,
      `${banked ? "a banked book" : "no book"}: ${JSON.stringify(options(mage))}`);
  }
});

test("the knight in the snow hands over his notes once, with room, and is then in no condition to talk, also after a save and load", async (t) => {
  const I = core.ItemIdentifiers;
  // No room: nothing given, and he is not marked as having given them.
  let f = fixture(t), inventory = f.player.getInventory();
  inventory.setItem(0, new core.Item(I.COINS, 1)); fill(inventory);
  await run(f, 5929, []);
  assert.equal(inventory.getAmount(I.KNIGHTS_NOTES), 0, "no room, no notes");
  assert.ok(f.player.getAttribute("dialogue-handouts:knights-notes-given") !== true);
  // Room: one set of notes.
  f = fixture(t); inventory = f.player.getInventory();
  let lines = await run(f, 5929, []);
  assert.equal(inventory.getAmount(I.KNIGHTS_NOTES), 1, JSON.stringify(lines));
  // Talking again, with the notes gone: his own line, nothing given.
  inventory.deleteNumber(I.KNIGHTS_NOTES, 1);
  const said = [];
  const sendMessage = f.player.sendMessage.bind(f.player);
  t.mock.method(f.player, "sendMessage", (text) => { said.push(String(text)); return sendMessage(text); });
  const sendString = f.player.getPacketSender().sendString.bind(f.player.getPacketSender());
  t.mock.method(f.player.getPacketSender(), "sendString", (...args) => { said.push(...args.filter((a) => typeof a === "string")); return sendString(...args); });
  lines = await talk(f, 5929, new core.Location(3171, 3176));
  assert.ok([...lines, ...said].some((line) => /almost comatose/i.test(String(line))), JSON.stringify({ lines, said }));
  assert.equal(inventory.getAmount(I.KNIGHTS_NOTES), 0, "no second set");
  // The same after the player is saved and loaded.
  const saved = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(f.player), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  const restored = fixture(t);
  codec.hydratePlayerSave(saved).applyToPlayer(restored.player);
  const saidAfter = [];
  const sendAfter = restored.player.sendMessage.bind(restored.player);
  t.mock.method(restored.player, "sendMessage", (text) => { saidAfter.push(String(text)); return sendAfter(text); });
  const stringAfter = restored.player.getPacketSender().sendString.bind(restored.player.getPacketSender());
  t.mock.method(restored.player.getPacketSender(), "sendString", (...args) => { saidAfter.push(...args.filter((a) => typeof a === "string")); return stringAfter(...args); });
  lines = await talk(restored, 5929, new core.Location(3171, 3176));
  assert.ok([...lines, ...saidAfter].some((line) => /almost comatose/i.test(String(line))), JSON.stringify({ lines, saidAfter }));
  assert.equal(restored.player.getInventory().getAmount(I.KNIGHTS_NOTES), 0, "still no second set after loading");
});

test("Nelta and Cuali heal a hurt player by 2 plus a fifth of Hitpoints, and decline when unhurt", async (t) => {
  for (const npcId of [13262, 13324]) {
    const f = fixture(t), skills = f.player.getSkillManager();
    skills.setMaxLevel(core.Skill.HITPOINTS, 50, false);
    skills.setCurrentLevel(core.Skill.HITPOINTS, 10, false);
    const lines = await run(f, npcId, [/heal me/i]);
    assert.equal(skills.getCurrentLevel(core.Skill.HITPOINTS), 22, JSON.stringify(lines));
    const full = fixture(t), fullSkills = full.player.getSkillManager();
    fullSkills.setMaxLevel(core.Skill.HITPOINTS, 50, false);
    fullSkills.setCurrentLevel(core.Skill.HITPOINTS, 50, false);
    const talked = await run(full, npcId, [/heal me/i]);
    assert.equal(fullSkills.getCurrentLevel(core.Skill.HITPOINTS), 50);
    assert.ok(talked.some((line) => /don't appear to actually need|cannot/i.test(String(line))), JSON.stringify(talked));
  }
});
