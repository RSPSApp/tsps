// Run after `yarn build`: node --test tests/new-account-settings.test.cjs
// What a new account's settings are, through the real login, saves and client messages, with every plugin loaded.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");

const directory = require("./helpers/isolated-plugin-runtime.cjs")("new-settings");
process.env.TSPS_ACCOUNTS_FILE = path.join(directory, "accounts.json");
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(directory, "display-names.json");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { World } = require("../dist/game/World");
const { connectHeadlessClient, dispatchClientMessages } = require("../dist/net/NetworkBuilder");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

const EXPERIENCE = 929;
const SAVED_SETTINGS = "settings:values";

// Four first logins of new accounts (rsprox.com 0f128412a4894985b15d03f0064ab75b, c5130c44d28641f984b964c9394b8e44
// and f31903ebe79747f59829d457af41bf24 on normal worlds, 676c911480d64863b635bd8d753b93d6 on a Deadman world), tick 0.
const VARBITS = {
  12380: 1, // Highlight Agility obstacles
  13135: 2, // Highlight Agility shortcuts
  13085: 1, 13086: 1, // Ore and Woodcutting respawn timers
  14175: 1, 14176: 10, 14177: 1, // Cannon low on ammo, its amount, out of ammo
  9622: 1, // Filter quest start highlights based on requirements
  1627: 0, 12274: 0, // Friend Login/Logout messages
  12384: 1, // Chat timestamps
  11866: 1, // Enable precise timing
  5400: 20000, // Minimum item value needed for loot notification
  12454: 0, // Combat Achievement Tasks - Failure
  13120: 1, // Chatbox Mode - Set Automatically
  13131: 1, // PK Skull Prevention
  13830: 25, 13828: 81, // Anti Drag delay and key
  5599: 1, // Move follower options lower down
  12378: 1, // Hide roofs
  9776: 1, // Auto-equip & sort items from gravestone
  5697: 1, 5698: 1, // Ammo-picking and Rune-picking behaviour
  13130: 0, // Accept trade delay
  10113: 1, // Show Wiki entity lookup
  5368: 0, // Show Activity Adviser
  236: 0, // Show warning when casting: Teleport to Target
  5412: 30000, 6091: 30000, // Drop item and Alchemy spells warning values
  14700: 0, // Buy offer price warning
  11519: 1, // Hiscores - In-world lookup
  14195: 2, // Max hit hitsplats threshold
  11031: 20, // Energy threshold to re-enable running
  624: 0, 3939: 0, // Plank Make basic and mahogany confirmation: asked
  4702: 1, 4693: 1, 4694: 3, 4697: 31, 4698: 31, // XP drops, and their size, duration, counter and progress bar
  // The same as an older account's.
  4180: 1, // Accept Aid
  5411: 1, 5399: 1, 5402: 1, 6092: 1, 15321: 1, 10236: 0, 14196: 0, 9619: 0, 2319: 0, 2320: 0, 14701: 0, 10971: 1,
};
const VARPS = {
  287: 1, // Split friends private chat
  1107: 1, 1306: 2, // Player and NPC Attack options
  168: 20, 169: 45, 872: 25, 3796: 100, // Music, sound effects, area sounds and master volume
};
// An account from before: the same rows with nothing chosen (docs/settings.md, "Defaults").
const OLDER = { 12380: 0, 12384: 0, 5400: 10000, 12454: 1, 13131: 0, 12378: 0, 5697: 0, 13130: 1, 5368: 1, 5412: 150000, 6091: 20000, 14700: 1, 14195: 0, 11031: 0, 624: 1, 3939: 1, 4702: 0, 4693: 0 };
const OLDER_VARPS = { 287: 0, 1107: 0, 1306: 0, 168: 100, 169: 100, 872: 100, 3796: 100 };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadPluginSwitches = () => ({ switches: new Map() });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const settle = () => new Promise((resolve) => setImmediate(resolve));
async function ticks(count) {
  for (let i = 0; i < count; i++) {
    World.process();
    await settle();
  }
}
async function login(name) {
  const { player, error } = await connectHeadlessClient(name, "new-settings");
  assert.ok(player, error);
  await ticks(2);
  return player;
}
/** An account made before the change: its first login doesn't count as one here. */
async function loginOlder(name) {
  const emit = PM.emitPlayerLogin;
  PM.emitPlayerLogin = (event) => emit.call(PM, { ...event, isNewAccount: false });
  try {
    return await relog(await login(name));
  } finally {
    PM.emitPlayerLogin = emit;
  }
}
async function relog(player) {
  const name = player.getUsername();
  player.getSession().getChannel?.()?.close?.();
  player.requestLogout();
  for (let i = 0; i < 20 && World.getPlayerByName(name); i++) await ticks(1);
  assert.ok(!World.getPlayerByName(name), "logged out");
  await GameConstants.PLAYER_PERSISTENCE.flush();
  return login(name);
}
function check(player, varbits, varps, when) {
  const sender = player.getPacketSender();
  const got = Object.fromEntries(Object.keys(varbits).map((id) => [id, sender.getVarbit(Number(id))]));
  assert.deepEqual(got, varbits, `${when}: varbits`);
  const gotVarps = Object.fromEntries(Object.keys(varps).map((id) => [id, sender.getVarp(Number(id))]));
  assert.deepEqual(gotVarps, varps, `${when}: varps`);
}
const send = (player, message) => assert.equal(dispatchClientMessages(player, [message]), true);
const press = (player, groupId, childId, slot, itemId = -1, op = 1) => send(player, {
  type: "widget_action", widgetId: (groupId << 16) | childId, groupId, childId, slot, itemId, buttonNum: op,
});

test("a new account starts with live's settings for new players and keeps them", async () => {
  let player = await login("Set One");
  check(player, VARBITS, VARPS, "first login");
  player = await relog(player);
  check(player, VARBITS, VARPS, "second login");
});

test("an account made before keeps its settings", async () => {
  const player = await relog(await loginOlder("Set Two"));
  check(player, OLDER, OLDER_VARPS, "login");
  assert.deepEqual(player.getAttribute(SAVED_SETTINGS) ?? {}, {}, "nothing is chosen for them");
});

test("what a new account changes stays changed", async () => {
  let player = await login("Set Three");
  PM.emitCustomEvent("settings:set", { player, settingId: 7, value: 0 });
  player.applyAudioSettingFromClient(168, 70);
  player = await relog(player);
  check(player, { ...VARBITS, 12378: 0 }, { ...VARPS, 168: 70 }, "second login");
});

test("the past-experience answer changes its own settings after that", async (t) => {
  let player = await login("Set Four");
  if (player.getAttribute("tutorial-island:progress") !== 1) return t.skip("Tutorial Island is off");
  // Past the name and the design, which come first.
  player.setAttribute("display-names:first-name-pending", false);
  player.getPacketSender().sendInterface(EXPERIENCE);
  send(player, { type: "dialogue_continue", widgetId: (EXPERIENCE << 16) | 4, childIndex: 3 }); // "I'm an experienced player."
  await ticks(2);
  assert.equal(player.getAttribute("tutorial-island:experience"), "experienced");
  const experienced = { ...VARBITS, 4180: 0, 5411: 0, 10971: 0, 11519: 0, 6091: 150000, 624: 1, 2319: 1, 2320: 1, 3939: 1 };
  check(player, experienced, VARPS, "answered");
  player = await relog(player);
  check(player, experienced, VARPS, "second login");
});

test("dropping a rune platelegs asks a new account first, not an older one", async () => {
  const { Item } = require("../dist/game/model/Item");
  const { Location } = require("../dist/game/model/Location");
  const { ItemIdentifiers } = require("../dist/util/ItemIdentifiers");
  const LEGS = ItemIdentifiers.RUNE_PLATELEGS; // Between 30,000 and 150,000 coins.
  const drop = async (player) => {
    player.setAttribute("tutorial-island:progress", 1000);
    player.moveTo(new Location(3222, 3218, 0));
    player.getInventory().resetItems();
    player.getInventory().addItem(new Item(LEGS, 1));
    await ticks(2);
    send(player, { type: "interface_close" });
    press(player, 149, 0, 0, LEGS, 7);
    await ticks(2);
    return player.getInventory().getAmount(LEGS) === 0;
  };
  const player = await login("Set Five");
  assert.equal(await drop(player), false, "asked first");
  assert.equal(player.getDialogueManager().isActive(), true);
  assert.equal(await drop(await loginOlder("Set Six")), true, "an older account's goes down at once");
});

test("Plank Make on basic logs asks a new account before it takes coins, not an older one", async () => {
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const { MagicSpellbook } = require("../dist/game/model/MagicSpellbook");
  const { Skill } = require("../dist/game/model/Skill");
  const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
  const spell = CacheDefinitions.getSpellByName("plank make");
  PM.createApi("DreamMentorDone").onCustomEvent("quest:is-complete", (q) => { if (q.key === "dream_mentor") q.complete = true; });
  const cast = async (player) => {
    PM.emitCustomEvent("account:skip-onboarding", { player }); // the name screen, which makes them busy
    player.setAttribute("tutorial-island:progress", 1000);
    for (const skill of [Skill.MAGIC, Skill.DEFENCE]) player.getSkillManager().setMaxLevel(skill, 99).setCurrentLevel(skill, 99);
    player.setSpellbook(MagicSpellbook.LUNAR);
    const held = player.getInventory();
    held.resetItems();
    for (const [id, amount] of [[I.ASTRAL_RUNE, 2], [I.NATURE_RUNE, 1], [I.EARTH_RUNE, 15], [I.COINS, 1000], [I.LOGS, 1]]) held.adds(id, amount);
    await ticks(2);
    send(player, { type: "interface_close" });
    send(player, { type: "widget_target", sourceWidgetId: spell.widgetId, sourceSlot: -1, sourceItemId: spell.itemId,
      targetWidgetId: 149 << 16, targetSlot: held.getSlotForItemId(I.LOGS), targetItemId: I.LOGS });
    await ticks(2);
    return [held.getAmount(I.COINS), held.getAmount(I.PLANK)];
  };
  const player = await login("Set Seven");
  const after = await cast(player);
  assert.equal(player.getDialogueManager().getCurrent()?.getTitle(), "Spend 70 coins to make planks?");
  assert.deepEqual(after, [1000, 0], "nothing is taken before the answer");
  assert.deepEqual(await cast(await loginOlder("Set Eight")), [930, 1], "an older account's plank is made at once");
});
