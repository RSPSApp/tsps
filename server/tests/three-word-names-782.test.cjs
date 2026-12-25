// Run after `yarn build`: node --test tests/three-word-names-782.test.cjs
// Names of three and four words (#782): shown with spaces, their ban and mute rows hold, and their saves stay where they are.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after } = require("node:test");

const directory = require("./helpers/isolated-plugin-runtime.cjs")("names-782");
process.env.TSPS_ACCOUNTS_FILE = path.join(directory, "accounts.json");
process.env.TSPS_DISPLAY_NAMES_FILE = path.join(directory, "display-names.json");
process.env.DISABLE_PLAYER_BOTS = "1";
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { GameConstants } = require("../dist/game/GameConstants");
const { World } = require("../dist/game/World");
const { PlayerRights } = require("../dist/game/model/rights/PlayerRights");
const { connectHeadlessClient } = require("../dist/net/NetworkBuilder");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Misc } = require("../dist/util/Misc");
const { PlayerPunishment } = require("../dist/util/PlayerPunishment");
const { FriendsChatManager } = require("../plugins/interface/FriendsChatManager");

const PASSWORD = "names-782";
const FRIENDS_CHAT_UPDATE = 121;
PlayerPunishment.BAN_DIRECTORY = PlayerPunishment.MUTE_DIRECTORY = directory + path.sep;
const listFile = (list) => path.join(directory, `${list}.txt`);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** Logs in through the real login path; keeps every packet the player is sent. */
async function login(name) {
  const { player, error } = await connectHeadlessClient(name, PASSWORD);
  if (!player) return { error };
  // Without Tutorial Island a new account must choose its game mode first, and commands wait for that.
  PM.emitCustomEvent("account:skip-onboarding", { player });
  const packets = [];
  const session = player.getSession();
  const send = session.sendClientPacket.bind(session);
  session.sendClientPacket = (packet) => { packets.push(Buffer.from(packet)); return send(packet); };
  const text = () => packets.map((packet) => packet.toString("latin1")).join("\n");
  const snapshot = () => packets.filter((packet) => packet[0] === FRIENDS_CHAT_UPDATE).at(-1)?.toString("latin1") ?? "";
  return { player, text, snapshot, clear: () => { packets.length = 0; } };
}

function command(player, raw) {
  const parts = raw.split(" ");
  PM.emitCommand({ player, raw, parts, base: parts[0], handled: false });
}

/** Bans.txt and Mutes.txt as they stood when the server started. */
function restartWith({ bans = "", mutes = "" }) {
  fs.writeFileSync(listFile("Bans"), bans);
  fs.writeFileSync(listFile("Mutes"), mutes);
  PlayerPunishment.init();
}

test("every underscore in a name is shown as a space", () => {
  assert.equal(Misc.formatText("ab_cd_ef_gh"), "Ab Cd Ef Gh");
  assert.equal(Misc.formatPlayerName("ab_cd_ef"), "Ab Cd Ef");
  assert.equal(Misc.formatName("ab cd ef"), Misc.formatName("ab_cd_ef"));
});

test("a three-word name is found by friends, private messages, friends chat and staff, and shown with spaces", async () => {
  restartWith({});
  const owner = await login("ab_cd_ef");
  const friend = await login("Xy Zw Vu");
  assert.equal(owner.player.getDisplayName(), "ab cd ef");
  for (const typed of ["Ab Cd Ef", "ab_cd_ef", "AB_cd EF"]) assert.equal(World.getPlayerByName(typed), owner.player, typed);

  FriendsChatManager.handleAction(owner.player, { action: "add_friend", name: "xy_zw_vu" });
  FriendsChatManager.handleAction(friend.player, { action: "add_friend", name: "Ab Cd Ef" });
  assert.match(owner.snapshot(), /Xy Zw Vu/);
  FriendsChatManager.handlePrivateMessage(owner.player, "xy_zw_vu", "hello there");
  assert.match(friend.text(), /ab cd ef[^]*hello there/i);

  // The friends chat of an owner who is offline is read from their save.
  FriendsChatManager.setOwnChannelName(owner.player, "Three");
  await GameConstants.PLAYER_PERSISTENCE.save(owner.player);
  await GameConstants.PLAYER_PERSISTENCE.flush();
  World.getPlayers().remove(owner.player);
  FriendsChatManager.channels.clear();
  assert.equal(World.getPlayerByName("ab cd ef") ?? null, null);
  friend.clear();
  FriendsChatManager.join(friend.player, "ab_cd_ef", true);
  assert.equal(FriendsChatManager.channelOf(friend.player)?.name, "Three");
  assert.match(friend.snapshot(), /Ab Cd Ef/);
  assert.doesNotMatch(friend.snapshot(), /_/);

  friend.player.setRights(PlayerRights.OWNER);
  for (const typed of ["ab_cd_ef", "Ab Cd Ef"]) {
    command(friend.player, `mute ${typed}`);
    assert.equal(PlayerPunishment.muted("ab cd ef"), true, `::mute ${typed}`);
    command(friend.player, `unmute ${typed}`);
    assert.equal(PlayerPunishment.muted("ab cd ef"), false, `::unmute ${typed}`);
  }
  await PlayerPunishment.flush();
  assert.equal(fs.readFileSync(listFile("Mutes"), "utf8"), "");
});

test("a ban or mute row holds with spaces or underscores between the words, and ::unban and ::unmute remove it", async () => {
  // Rows typed by hand or written by somebody's own script; the staff commands write the last kind.
  const rows = [["red big dog", "Red Big_Dog"], ["a b c d", "A B_C_D"], ["old foul one", "old_foul_one"], ["a plain name", "A Plain Name"]];
  const list = rows.map(([, row]) => `${row}\n`).join("");
  restartWith({ bans: list, mutes: list });
  for (const [name, row] of rows) {
    assert.equal(PlayerPunishment.banned(name), true, `banned by ${row}`);
    assert.equal(PlayerPunishment.muted(name), true, `muted by ${row}`);
    assert.equal((await login(name)).error, "Your account has been disabled.", name);
  }
  const staff = await login("staff member");
  staff.player.setRights(PlayerRights.OWNER);
  for (const [name] of rows) {
    command(staff.player, `unban ${name}`);
    command(staff.player, `unmute ${name}`);
  }
  await PlayerPunishment.flush();
  assert.deepEqual([fs.readFileSync(listFile("Bans"), "utf8"), fs.readFileSync(listFile("Mutes"), "utf8")], ["", ""]);
  assert.ok((await login("a b c d")).player, "an unbanned account logs in");
});

test("a save stored for a name of several words is found under every spelling an older build used", async () => {
  const persistence = GameConstants.PLAYER_PERSISTENCE;
  const { player } = await login("we are all x");
  await persistence.save(player);
  await persistence.flush();
  for (const spelling of ["we are all x", "We Are_All_X", "We Are All X", "we_are_all_x"]) {
    assert.equal(persistence.exists(spelling), true, spelling);
    assert.equal(persistence.normalizeUsername(spelling), "we_are_all_x", spelling);
  }
});
