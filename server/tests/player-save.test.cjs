// Run after `yarn build`: node --test tests/player-save.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");

// The cache the server always has loaded: FriendsChatManager.onLogin sends the friends_panel varbit (6516), whose
// definition comes from it.
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
});

const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");

test("disk-loaded bank restore rejects negative quantities without consuming valid saved slots or coins", (t) => {
  const fs = require("node:fs");
  const os = require("node:os");
  const { Item } = require("../dist/game/model/Item");
  const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const { PlayerStatus } = require("../dist/game/model/PlayerStatus");
  const { PlayerSession } = require("../dist/net/PlayerSession");
  const persistencePlugin = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  persistencePlugin.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence() {}, log() {},
  });
  const { JsonPlayerPersistence } = persistencePlugin;
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tsps-bank-restore-"));
  const originalDirectory = JsonPlayerPersistence.SAVE_DIRECTORY;
  t.after(() => { JsonPlayerPersistence.SAVE_DIRECTORY = originalDirectory; fs.rmSync(directory, { recursive: true, force: true }); });
  JsonPlayerPersistence.SAVE_DIRECTORY = directory;
  const codec = new JsonPlayerPersistence();
  const raw = PlayerSave.fromPlayer(new Player(null));
  raw.setBanks(new Map([[0, [
    new Item(I.COINS, -5),
    new Item(I.COINS, 10, { "test:slot": "valid" }),
    new Item(I.ABYSSAL_WHIP, 0, { "test:slot": "reserved" }),
    new Item(I.RING_OF_DUELING_6_, 1, { "test:slot": "last" }),
    new Item(I.ABYSSAL_WHIP, 2147483648, { "test:slot": "upper-bound" }),
  ]]]));
  fs.writeFileSync(codec.resolveFilePath("bankrestore"), JSON.stringify(raw, codec.replacer.bind(codec)));
  const save = codec.load("bankrestore");
  assert.equal(save.getBanks().get(0)[0].getAmount(), -5, "actual disk hydration accepts the malformed legacy row");
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("bankrestore");
  save.applyToPlayer(player);
  assert.deepEqual(player.getBank(0).getItems().slice(0, 5).map((item) => [item.getId(), item.getAmount(), item.getMeta()]), [
    [-1, 0, null],
    [I.COINS, 10, { "test:slot": "valid" }],
    [I.ABYSSAL_WHIP, 0, { "test:slot": "reserved" }],
    [I.RING_OF_DUELING_6_, 1, { "test:slot": "last" }],
    [I.ABYSSAL_WHIP, 2147483647, { "test:slot": "upper-bound" }],
  ], "invalid row leaves empty padding, never a negative stack or a shifted valid row");
  player.setStatus(PlayerStatus.BANKING);
  player.setInterfaceId(Bank.MAIN_INTERFACE_ID);
  for (let attempt = 0; attempt < 2; attempt++) {
    const slot = player.getBank(0).getItems().findIndex((item) => item.getId() === I.COINS && item.getAmount() > 0);
    if (slot >= 0) Bank.withdraw(player, I.COINS, slot, -1, 0);
  }
  assert.equal(player.getInventory().getAmount(I.COINS), 10, "normal Withdraw-All returns all valid coins");
  assert.equal(player.getBank(0).getAmount(I.COINS), 0);
});

test("saved bank slots keep a shared jewellery placeholder beside live variants and duplicate stacks", (t) => {
  const { Bank } = require("../dist/game/model/container/impl/Bank");
  const { Item } = require("../dist/game/model/Item");
  const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
  const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
  const { ItemIdentifiers: I } = require("../dist/util/ItemIdentifiers");
  const { PluginManager: PM } = require("../dist/plugins/PluginManager");
  let identity;
  require("../plugins/items/JewelleryPlaceholders")({
    core: { CacheDefinitions, ItemDefinition },
    onCustomEvent: (_name, handler) => { identity = handler; },
  }, require("../plugins/items/Teleports.Jewellery").JEWELLERY.map((family) => family.charged.map(([id]) => id)));
  const emit = PM.emitCustomEvent;
  t.mock.method(PM, "emitCustomEvent", function(name, event) {
    emit.call(this, name, event);
    if (name === Bank.PLACEHOLDER_IDENTITY_EVENT) identity(event);
  });
  const player = new Player(null);
  player.setPlaceholders(true);
  player.getBank(1).setItem(0, new Item(I.RING_OF_DUELING_1_, 0, { "test:slot": "reservation" }));
  player.getBank(1).setItem(1, new Item(I.RING_OF_DUELING_6_, 2, { "test:slot": "live" }));
  player.getBank(1).setItem(2, new Item(I.RING_OF_DUELING_6_, 3, { "test:slot": "live" }));
  player.getBank(3).setItem(0, new Item(I.RING_OF_DUELING_7_, 1, { "test:slot": "other-tab" }));
  const { JsonPlayerPersistence } = require("../plugins/persistence/JsonPlayerPersistence.plugin");
  // Registration sets the codec's skill owner even when the offline browser-host guard skips disk persistence.
  require("../plugins/persistence/JsonPlayerPersistence.plugin").register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence() {}, log() {},
  });
  const codec = new JsonPlayerPersistence();
  const save = codec.hydratePlayerSave(JSON.parse(JSON.stringify(PlayerSave.fromPlayer(player), codec.replacer.bind(codec)), codec.reviver.bind(codec)));
  const loaded = new Player(null);
  const contents = (p, tab) => p.getBank(tab).getValidItems().map((item) => [item.getId(), item.getAmount(), item.getMeta()]);
  save.applyToPlayer(loaded);
  assert.deepEqual(contents(loaded, 1), contents(player, 1));
  assert.deepEqual(contents(loaded, 3), contents(player, 3));
  assert.equal(Bank.usedSlots(loaded), Bank.usedSlots(player));
  assert.equal(loaded.isPlaceholders(), true);
  // Reusing a hydrated save for another load must not share mutable bank stacks with the first character.
  loaded.getBank(1).getItems()[1].setAmount(9).setMetaValue("test:slot", "changed");
  const second = new Player(null);
  save.applyToPlayer(second);
  assert.deepEqual(contents(second, 1), contents(player, 1));
  const small = new Player(null);
  const large = new Player(null);
  for (let slot = 0; slot < 400; slot++) large.getBank(0).setItem(slot, new Item(I.COINS, 1, { "test:slot": slot }));
  t.mock.method(Bank, "getCapacity", () => 1);
  PlayerSave.fromPlayer(large).applyToPlayer(small);
  assert.deepEqual(contents(small, 0), contents(large, 0), "over-capacity saves still load whole beyond the initial tab allocation");
});

test("a snapshot retains trade escrow without changing the live trade", () => {
  const { Item } = require("../dist/game/model/Item");
  const { ItemDefinition } = require("../dist/game/definition/ItemDefinition");
  const original = ItemDefinition.forId;
  ItemDefinition.forId = () => ({ isStackable: () => true });
  try {
    const player = new Player(null);
    player.getTrading().getContainer().setItem(0, new Item(995, 100, { source: "escrow" }));
    const save = PlayerSave.fromPlayer(player);
    const coins = save.getInventory().find(item => item.getId() === 995);
    assert.equal(coins.getAmount(), 100);
    assert.deepEqual(coins.getMeta(), { source: "escrow" });
    assert.equal(player.getInventory().getAmount(995), 0);
    assert.equal(player.getTrading().getContainer().getAmount(995), 100);
  } finally {
    ItemDefinition.forId = original;
  }
});

test("bank preferences survive a save and load", () => {
  const player = new Player(null);
  player.setNoteWithdrawal(true);
  player.setInsertMode(true);
  player.setBankQuantityMode(4);
  player.setBankCustomQuantity(137);
  player.setPlaceholders(true);

  const save = PlayerSave.fromPlayer(player);
  const loaded = new Player(null);
  save.applyToPlayer(loaded);

  assert.equal(loaded.withdrawAsNote(), true);
  assert.equal(loaded.insertModeReturn(), true);
  assert.equal(loaded.getBankQuantityMode(), 4);
  assert.equal(loaded.getBankCustomQuantity(), 137);
  assert.equal(loaded.isPlaceholders(), true);

  const resaved = PlayerSave.fromPlayer(loaded);
  assert.deepEqual(resaved.attributes, {
    "bank:note-withdrawal": true,
    "bank:insert-mode": true,
    "bank:quantity-mode": 4,
    "bank:custom-quantity": 137,
    "bank:placeholders": true,
  });
  for (const field of [
    "bankNoteWithdrawal",
    "bankInsertMode",
    "bankQuantityMode",
    "bankCustomQuantity",
    "bankPlaceholders",
  ]) {
    assert.equal(field in resaved, false, `${field} is no longer a dedicated save field`);
  }
});

test("older saves without bank preferences retain the defaults", () => {
  const save = PlayerSave.fromPlayer(new Player(null));

  const loaded = new Player(null);
  save.applyToPlayer(loaded);

  assert.equal(loaded.withdrawAsNote(), false);
  assert.equal(loaded.insertModeReturn(), false);
  assert.equal(loaded.getBankQuantityMode(), 0);
  assert.equal(loaded.getBankCustomQuantity(), 0);
  assert.equal(loaded.isPlaceholders(), false);
  assert.deepEqual(PlayerSave.fromPlayer(loaded).attributes, {});
});

test("legacy dedicated bank fields migrate to persistent attributes", () => {
  const save = Object.assign(PlayerSave.fromPlayer(new Player(null)), {
    bankNoteWithdrawal: true,
    bankInsertMode: true,
    bankQuantityMode: 4,
    bankCustomQuantity: 137,
    bankPlaceholders: true,
  });
  const loaded = new Player(null);
  save.applyToPlayer(loaded);

  assert.equal(loaded.withdrawAsNote(), true);
  assert.equal(loaded.insertModeReturn(), true);
  assert.equal(loaded.getBankQuantityMode(), 4);
  assert.equal(loaded.getBankCustomQuantity(), 137);
  assert.equal(loaded.isPlaceholders(), true);
  assert.deepEqual(PlayerSave.fromPlayer(loaded).attributes, {
    "bank:note-withdrawal": true,
    "bank:insert-mode": true,
    "bank:quantity-mode": 4,
    "bank:custom-quantity": 137,
    "bank:placeholders": true,
  });
});

test("an older save's player fields load as attributes and are saved back as attributes", () => {
  const save = Object.assign(PlayerSave.fromPlayer(new Player(null)), {
    pcPoints: 250,
    recentKills: ["1.2.3.4"],
    xpLocked: true,
  });
  save.attributes["killstreaks:deaths"] = 3;

  const player = new Player(null);
  save.applyToPlayer(player);
  const resaved = PlayerSave.fromPlayer(player);

  assert.deepEqual(resaved.attributes, {
    "pest-control:points": 250,
    "killstreaks:recent-kills": ["1.2.3.4"],
    "skills:xp-locked": true,
    "killstreaks:deaths": 3,
  });
  assert.equal("pcPoints" in resaved, false, "the old field is not written again");
});

test("an attribute already in the save wins over the old field", () => {
  const save = Object.assign(PlayerSave.fromPlayer(new Player(null)), { totalKills: 1 });
  save.attributes["killstreaks:total-kills"] = 9;

  const player = new Player(null);
  save.applyToPlayer(player);

  assert.equal(player.getAttribute("killstreaks:total-kills"), 9);
});

test("camelCase attribute keys from older saves migrate to kebab-case", () => {
  PlayerSave.persistAttribute("warriors-guild:defender");
  const save = PlayerSave.fromPlayer(new Player(null));
  save.attributes["warriorsGuild:defender"] = true;

  const player = new Player(null);
  save.applyToPlayer(player);
  assert.equal(player.getAttribute("warriors-guild:defender"), true);

  const resaved = PlayerSave.fromPlayer(player);
  assert.deepEqual(resaved.attributes, { "warriors-guild:defender": true });
});

test("a disabled plugin's attributes survive a save and load when it is enabled again", () => {
  const key = "test-addon:run";
  const run = { seed: "abc", rewards: { "smithing:bronze-sword": 1249 } };
  const save = PlayerSave.fromPlayer(new Player(null));
  save.attributes[key] = run;

  const inactive = new Player(null);
  save.applyToPlayer(inactive);
  assert.equal(inactive.getAttribute(key), undefined, "the disabled plugin's data is not live");
  inactive.setAttribute("test-addon:temporary", true);
  const resaved = PlayerSave.fromPlayer(inactive);
  assert.deepEqual(resaved.attributes[key], run);
  assert.equal(resaved.attributes["test-addon:temporary"], undefined);

  PlayerSave.persistAttribute(key, null);
  const active = new Player(null);
  resaved.applyToPlayer(active);
  assert.deepEqual(active.getAttribute(key), run);
  active.setAttribute(key, null);
  assert.equal(PlayerSave.fromPlayer(active).attributes[key], undefined);
});

test("an attribute equal to its default isn't saved, and loads as the default when missing", () => {
  PlayerSave.persistAttribute("test:keybind", 1);
  const player = new Player(null);
  player.setAttribute("test:keybind", 1);
  const save = PlayerSave.fromPlayer(player);
  assert.equal("test:keybind" in save.attributes, false);

  const loaded = new Player(null);
  save.applyToPlayer(loaded);
  assert.equal(loaded.getAttribute("test:keybind"), 1);

  loaded.setAttribute("test:keybind", 0);
  const resaved = PlayerSave.fromPlayer(loaded);
  assert.equal(resaved.attributes["test:keybind"], 0, "an empty value that isn't the default is kept");
});

test("a new account, with no save to load, starts every persisted attribute at its default", () => {
  // A first-session kill count read as undefined + 1 = NaN made every save fail until relog.
  PlayerSave.persistAttribute("test:kills", 0);
  const player = new Player(null);
  player.setAttribute("test:kept", 5);
  PlayerSave.persistAttribute("test:kept", 0);
  PlayerSave.applyAttributeDefaults(player);
  assert.equal(player.getAttribute("test:kills"), 0);
  assert.equal(player.getAttribute("test:kept"), 5, "a value already set stays");
  player.setAttribute("test:kills", player.getAttribute("test:kills") + 1);
  assert.equal(PlayerSave.fromPlayer(player).attributes["test:kills"], 1);
});

test("a new bot, with no save to load, starts every persisted attribute at its default too", (t) => {
  const { GameConstants } = require("../dist/game/GameConstants");
  const { Location } = require("../dist/game/model/Location");
  const { createBotPlayer } = require("../plugins/bots/behaviours/spawn/PlayerFactory.PlayerBots");
  PlayerSave.persistAttribute("test:bot-kills", 0);
  const queue = [];
  const api = { getWorld: () => ({ getPlayerByName: () => null, getAddPlayerQueue: () => queue }) };
  const unsaved = createBotPlayer("defaultsbot1", new Location(3222, 3218), { api, activity: "developer", loadPersistence: false, saveRandomizedAppearance: false });
  assert.equal(unsaved.getAttribute("test:bot-kills"), 0, "a minigame bot that never loads a save");
  t.mock.method(GameConstants.PLAYER_PERSISTENCE, "load", () => null);
  const fresh = createBotPlayer("defaultsbot2", new Location(3222, 3218), { api, activity: "developer", saveRandomizedAppearance: false });
  assert.equal(fresh.getAttribute("test:bot-kills"), 0, "a world bot with no save yet");
});

test("a saved member rejoins an offline owner's channel with saved settings and rank", () => {
  const { Misc } = require("../dist/util/Misc");
  const { FriendsChatManager, CLAN_CHAT_ATTRIBUTE } = require("../plugins/interface/FriendsChatManager");
  const { GameConstants } = require("../dist/game/GameConstants");
  const { World } = require("../dist/game/World");
  const oldPersistence = GameConstants.PLAYER_PERSISTENCE;
  const oldGetPlayers = World.getPlayers;
  const { channels, membershipByPlayer, temporaryBans, offlinePlayerIds } = FriendsChatManager;
  channels.clear();
  membershipByPlayer.clear();
  temporaryBans.clear();
  offlinePlayerIds.clear();

  const session = { write() {}, sendClientPacket() {} };
  const owner = new Player(session);
  owner.setUsername("Clan Owner");
  owner.setLongUsername(Misc.stringToLongBigInt("clan owner"));
  owner.setIndex(10);
  const friend = Misc.stringToLongBigInt("friend");
  owner.getRelations().getFriendList().push(friend);
  owner.getRelations().loadFriendRanks({ [friend.toString()]: 5 });
  owner.getRelations().setFriendsChatChannelName("My channel");
  owner.getRelations().setFriendsChatRanks(1, 4, 6);
  owner.getRelations().onLogin(owner);
  const ownerSave = PlayerSave.fromPlayer(owner);

  const beforeLogin = new Player(session);
  beforeLogin.setUsername("Friend");
  beforeLogin.setLongUsername(friend);
  beforeLogin.setIndex(11);
  beforeLogin.getRelations().setFriendsChatLastOwner("Clan Owner");
  const memberSave = PlayerSave.fromPlayer(beforeLogin);
  const member = new Player(session);
  memberSave.applyToPlayer(member);
  member.setUsername("Friend");
  member.setLongUsername(friend);
  member.setIndex(11);

  try {
    World.getPlayers = () => ({ search: () => undefined, forEach() {} });
    GameConstants.PLAYER_PERSISTENCE = {
      load: () => ownerSave,
      requestSave() {},
    };
    FriendsChatManager.onLogin(member);

    const channel = FriendsChatManager.channelOf(member);
    assert.equal(channel?.name, "My channel");
    assert.equal(channel?.ownerName, "Clan Owner");
    assert.equal(channel?.rankOf(member), 5);
    assert.equal(member.getRelations().getFriendsChatLastOwner(), "Clan Owner");
    assert.deepEqual(
      [ownerSave.getFriendsChatEntryRank(), ownerSave.getFriendsChatTalkRank(), ownerSave.getFriendsChatKickRank()],
      [1, 4, 6],
    );

    FriendsChatManager.onLogout(member);
    assert.equal(FriendsChatManager.channelOf(member), null);
    assert.equal(member.getAttribute(CLAN_CHAT_ATTRIBUTE), null);
    assert.equal(member.getRelations().getFriendsChatLastOwner(), "Clan Owner");
  } finally {
    channels.clear();
    membershipByPlayer.clear();
    temporaryBans.clear();
    offlinePlayerIds.clear();
    GameConstants.PLAYER_PERSISTENCE = oldPersistence;
    World.getPlayers = oldGetPlayers;
  }
});

test("logging out restarts the special attack restore timer", (t) => {
  const { CombatSpecial } = require("../dist/game/content/combat/CombatSpecial");
  const { TaskManager } = require("../dist/game/task/TaskManager");
  const tasks = [];
  t.mock.method(TaskManager, "submit", (task) => tasks.push(task));
  t.after(() => tasks.forEach((task) => task.stop()));

  const player = new Player(null);
  player.setSpecialPercentage(50);
  player.getSpecialAttackRestore().start(6);
  // Older saves carry the seconds that were left on the timer at logout.
  const save = Object.assign(PlayerSave.fromPlayer(player), { specialAttackRestoreTimer: 6 });
  const loaded = new Player(null);
  save.applyToPlayer(loaded);

  assert.equal(loaded.getSpecialPercentage(), 50);
  assert.equal(CombatSpecial.ensureRestoreTask(loaded), true);
  assert.equal(tasks.at(-1).getRemainingTicks(), 50);
});

test("new accounts default to Punch/Accurate while saved Kick preferences survive", () => {
  const { FightType } = require("../dist/game/content/combat/FightType");
  const player = new Player(null);
  assert.equal(player.getFightType(), FightType.UNARMED_PUNCH);
  assert.equal(PlayerSave.resolveSavedFightType(undefined, []), FightType.UNARMED_PUNCH);
  player.setFightType(FightType.UNARMED_KICK);
  const loaded = new Player(null);
  PlayerSave.fromPlayer(player).applyToPlayer(loaded);
  assert.equal(loaded.getFightType(), FightType.UNARMED_KICK);
});
