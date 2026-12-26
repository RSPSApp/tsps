// Run after `yarn build`: node --test tests/login-name-spaces.test.cjs
// Extra spaces and underscores in a login name don't count, so every spelling of a name is one account.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after, afterEach } = require("node:test");

const directory = require("./helpers/isolated-plugin-runtime.cjs")("name-spaces");
process.env.TSPS_ACCOUNTS_FILE = path.join(directory, "accounts.json");
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(directory, "display-names.json");
process.env.DISABLE_PLAYER_BOTS = "1";
const loadPlugins = require("./helpers/without-tutorial-island.cjs");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { World } = require("../dist/game/World");
const { Item } = require("../dist/game/model/Item");
const { PrivateChatStatus } = require("../dist/game/model/PlayerRelations");
const { ClientConnection, connectHeadlessClient } = require("../dist/net/NetworkBuilder");
const { LOGIN_TOKENS_ATTRIBUTE, hashLoginToken } = require("../dist/net/login/LoginTokens");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Misc } = require("../dist/util/Misc");
const { PlayerPunishment } = require("../dist/util/PlayerPunishment");
const { FriendsChatManager } = require("../plugins/interface/FriendsChatManager");
const { playerRoutes } = require("../plugins/tools/worldadmin/Players.WorldAdmin");

const PASSWORD = "name-spaces";
const COINS = 995;
const SPELLINGS = ["red fox", "red_fox", "Red  Fox", "red__fox", "red_ fox", "_red_fox_", " red fox "];
PlayerPunishment.BAN_DIRECTORY = PlayerPunishment.MUTE_DIRECTORY = directory + path.sep;
const listFile = (list) => path.join(directory, `${list}.txt`);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  loadPlugins();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));
afterEach(() => { for (const player of [...World.getPlayers()]) if (player) World.getPlayers().remove(player); });

async function login(name) {
  const { player, error } = await connectHeadlessClient(name, PASSWORD);
  assert.ok(player, `${JSON.stringify(name)}: ${error}`);
  return player;
}

async function logout(player) {
  GameConstants.PLAYER_PERSISTENCE.save(player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
  World.getPlayers().remove(player);
}

test("a login name is its words: extra spaces and underscores are dropped, capitals are kept", () => {
  for (const typed of ["Red  Fox", "Red__Fox", "Red _Fox", "_Red_Fox_", " Red Fox "]) {
    assert.equal(Misc.formatDisplayName(typed), "Red Fox", typed);
    assert.equal(Misc.formatNameForProtocol(typed), "red_fox", typed);
  }
  assert.equal(Misc.formatDisplayName("a_b c"), "a b c");
});

test("a new account is named without the extra spaces, and is found online under every spelling", async () => {
  const player = await login("Red__Fox_");
  assert.equal(player.getUsername(), "Red Fox");
  for (const typed of SPELLINGS) assert.equal(World.getPlayerByName(typed), player, typed);
  assert.ok(!World.getPlayerByName("redfox"));
  await logout(player);
});

for (const [stored, title] of [
  ["Blue Owl", "an ordinary stored name"],
  ["Blue  Owl", "a stored name with two spaces between its words"],
  [" Blue Owl ", "a stored name with spaces at its ends"],
  [undefined, "a save from before names were stored"],
]) {
  test(`every spelling opens the same save, with ${title}`, async () => {
    const first = await login("Blue Owl");
    first.getInventory().resetItems();
    first.getInventory().add(new Item(COINS, 782), false);
    await logout(first);
    for (const typed of ["blue owl", "blue_owl", "blue__owl", "_blue_owl", "blue owl_"]) {
      await GameConstants.PLAYER_PERSISTENCE.updateOffline("blue owl", (save) => { save.displayName = stored; });
      const player = await login(typed);
      assert.equal(player.getInventory().getAmount(COINS), 782, typed);
      // Clans and group storage are keyed by the stored name, so it stays as it is.
      assert.equal(player.getUsername(), stored ?? typed.replace(/_+/g, " ").trim(), typed);
      assert.equal(World.getPlayerByName(typed), player, typed);
      await logout(player);
    }
  });
}

test("an account stored with two spaces is one player to friends lists, ignore lists and World Admin", async () => {
  await logout(await login("Grey Cat"));
  await GameConstants.PLAYER_PERSISTENCE.updateOffline("grey cat", (save) => { save.displayName = "Grey  Cat"; });
  const cat = await login("grey cat");
  const player = await login("Red Fox");
  assert.equal(cat.getUsername(), "Grey  Cat");

  const relations = player.getRelations();
  relations.setStatus(PrivateChatStatus.FRIENDS_ONLY, false);
  assert.equal(relations.canReceivePrivateMessageFrom(cat), false, "not a friend yet");
  FriendsChatManager.handleAction(player, { action: "add_friend", name: "grey cat" });
  assert.equal(relations.isFriendWith(cat.getUsername()), true);
  assert.equal(relations.canReceivePrivateMessageFrom(cat), true, "a friend");
  FriendsChatManager.handleAction(player, { action: "remove_friend", name: "grey cat" });
  relations.setStatus(PrivateChatStatus.ON, false);
  FriendsChatManager.handleAction(player, { action: "add_ignore", name: "grey cat" });
  assert.equal(relations.canReceivePrivateMessageFrom(cat), false, "ignored");
  assert.equal(relations.canReceivePublicChatFrom(cat), false, "ignored");

  // Such an account could put itself on its lists before, so it can take itself off.
  const own = cat.getRelations();
  const encoded = cat.getLongUsername();
  own.getFriendList().push(encoded);
  own.getIgnoreList().push(encoded);
  own.rebuildRelationSets();
  FriendsChatManager.handleAction(cat, { action: "remove_friend", name: "grey cat" });
  FriendsChatManager.handleAction(cat, { action: "remove_ignore", name: "grey cat" });
  assert.deepEqual([own.hasFriend(encoded), own.hasIgnore(encoded)], [false, false]);

  let page;
  const api = { core: { World, GameConstants }, getPlayerPunishment: () => PlayerPunishment };
  const response = { writeHead() {}, end(json) { page = JSON.parse(json); } };
  await playerRoutes({ method: "GET" }, response, new URL("http://localhost/api/players"), api);
  assert.deepEqual(page.players.filter(({ id }) => /grey/.test(id)).map(({ id, online }) => ({ id, online })), [{ id: "grey cat", online: true }]);
});

for (const [typed, saved] of [["_red__fox", "red fox"], ["___", "player"]]) {
  test(`signing out a remembered login as ${typed} reaches the save of "${saved}"`, async () => {
    await logout(await login(typed));
    const token = "a remembered login";
    const entries = [{ hash: hashLoginToken(token), lastUsed: Date.now() }];
    await GameConstants.PLAYER_PERSISTENCE.updateOffline(saved, (save) => { save.attributes = { ...save.attributes, [LOGIN_TOKENS_ATTRIBUTE]: entries }; });
    const connection = new ClientConnection({ kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} });
    connection.inject([{ type: "login_forget", username: typed, token }]);
    await connection.idle();
    assert.deepEqual(GameConstants.PLAYER_PERSISTENCE.load(saved).attributes[LOGIN_TOKENS_ATTRIBUTE], []);
  });
}

test("a row in the ban and mute lists is for every spelling of its name", async () => {
  for (const row of ["Red Fox", "red_fox", "Red  Fox", "_red__fox_"]) {
    fs.writeFileSync(listFile("Bans"), `${row}\nGreen Hen\n`);
    fs.writeFileSync(listFile("Mutes"), `${row}\nGreen Hen\n`);
    PlayerPunishment.init();
    for (const name of SPELLINGS) {
      assert.equal(PlayerPunishment.banned(name), true, `ban ${row}: ${name}`);
      assert.equal(PlayerPunishment.muted(name), true, `mute ${row}: ${name}`);
    }
    assert.equal(PlayerPunishment.banned("redfox"), false);
    PlayerPunishment.unban("Red Fox");
    PlayerPunishment.unmute("Red Fox");
    await PlayerPunishment.flush();
    assert.equal(PlayerPunishment.banned("red  fox") || PlayerPunishment.muted("red  fox"), false, row);
    for (const list of ["Bans", "Mutes"]) assert.equal(fs.readFileSync(listFile(list), "utf8"), "Green Hen\n", `${list} ${row}`);
  }
});
