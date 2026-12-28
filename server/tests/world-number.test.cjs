// Run after `yarn build`: node --test tests/world-number.test.cjs
// Somebody on this world reaches the client with the number the client has for its own world (map_world), so the
// cache's scripts draw them as on the same world and offer no "Switch world" (scripts 125, 435, 1658, 4399, 5257).
// Every plugin loaded; the lists are read from the packets each player is sent.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

require("./helpers/isolated-plugin-runtime.cjs")("world-number");
const saves = fs.mkdtempSync(path.join(os.tmpdir(), "world-number-"));
process.env.TSPS_CLANS_FILE = path.join(saves, "clans.json");
process.env.TSPS_ACCOUNTS_FILE = path.join(saves, "accounts.json");
process.on("exit", () => fs.rmSync(saves, { recursive: true, force: true }));
const { scenario } = require("./helpers/scenario.cjs");
const { GameConstants } = require("../dist/game/GameConstants");

const ROOT = path.resolve(__dirname, "../..");
const numberIn = (file, pattern) => Number(pattern.exec(fs.readFileSync(path.join(ROOT, file), "utf8"))?.[1]);
/** The browser client's map_world. */
const CLIENT_WORLD = numberIn("client/rs/cs2/SocialSort.ts", /export const LOCAL_WORLD = (\d+);/);
const FRIENDS_CHAT_UPDATE = 121;
const CLAN_HOME_WORLD_VARBIT = 12167; // clan_transmit_homeworld
const CLAN_HOME_WORLD_SETTING = 6;
const PRIVATE_ON = 0;
const PRIVATE_OFF = 2;
/** Longer than a click's turn and the wait to join a channel. */
const TICKS = 5;

/** A scenario player as the friends list knows one after a login, which `scenario` skips. */
async function friendly(t, name) {
  const s = await scenario(t, { name });
  s.player.setLongUsername(s.core.Misc.stringToLongBigInt(name));
  require("../plugins/interface/FriendsChatManager").FriendsChatManager.onLogin(s.player);
  return s;
}

/** The friends and chat-channel members in the last snapshot this player was sent (encodeFriendsChatSnapshot). */
function snapshotsOf(t, player) {
  const packets = [];
  const session = player.getSession();
  const send = session.sendClientPacket;
  t.mock.method(session, "sendClientPacket", function (packet) {
    if (packet[0] === FRIENDS_CHAT_UPDATE) packets.push(packet);
    return send.apply(this, arguments);
  });
  return () => {
    const packet = packets.at(-1);
    assert.ok(packet, "a snapshot was sent");
    let at = 3;
    const u8 = () => packet[at++];
    const u16 = () => { at += 2; return packet.readUInt16BE(at - 2); };
    const text = () => { const end = packet.indexOf(0, at); const value = packet.toString("latin1", at, end); at = end + 1; return value; };
    const members = [];
    if (u8()) {
      text();
      text();
      at += 2;
      for (let n = u16(); n > 0; n--) { members.push({ name: text(), world: u16() }); at++; }
    }
    const friends = [];
    for (let n = u16(); n > 0; n--) {
      const name = text();
      text();
      const world = u16();
      at++;
      friends.push({ name, world, online: u8() !== 0 });
    }
    return { members, friends };
  };
}

const friend = (snapshot, name) => snapshot.friends.find((entry) => entry.name.toLowerCase() === name.toLowerCase());

test("one number for this world: the server's, the browser client's and the gateway's", () => {
  assert.ok(CLIENT_WORLD > 0, "read from the client");
  assert.equal(GameConstants.WORLD_NUMBER, CLIENT_WORLD);
  assert.equal(numberIn("runelite-gateway/src/main/kotlin/gateway/down/Social.kt", /const val WORLD = (\d+)/), CLIENT_WORLD);
});

test("a friend here is on the client's own world; hidden or not here, on none", async (t) => {
  const anna = await friendly(t, "worldanna");
  const bert = await friendly(t, "worldbert");
  const list = snapshotsOf(t, anna.player);
  anna.sdk.client.write.friendsChatAction({ action: "add_friend", name: "worldbert" });
  anna.sdk.client.write.friendsChatAction({ action: "add_friend", name: "nobodyhere" });
  await anna.ticks(TICKS);
  assert.deepEqual([friend(list(), "worldbert").world, friend(list(), "worldbert").online], [CLIENT_WORLD, true]);
  assert.deepEqual([friend(list(), "nobodyhere").world, friend(list(), "nobodyhere").online], [0, false]);

  bert.sdk.client.write.chatFilter(0, PRIVATE_OFF, 0);
  await bert.ticks(TICKS);
  assert.deepEqual([friend(list(), "worldbert").world, friend(list(), "worldbert").online], [0, false], "private chat Off hides them");
  bert.sdk.client.write.chatFilter(0, PRIVATE_ON, 0);
  await bert.ticks(TICKS);
  assert.equal(friend(list(), "worldbert").world, CLIENT_WORLD);
});

test("chat-channel members are on the client's own world", async (t) => {
  const anna = await friendly(t, "channelanna");
  const bert = await friendly(t, "channelbert");
  const list = snapshotsOf(t, bert.player);
  const { FriendsChatManager } = require("../plugins/interface/FriendsChatManager");
  FriendsChatManager.setOwnChannelName(anna.player, "Worlds");
  for (const s of [anna, bert]) s.sdk.client.write.friendsChatAction({ action: "join", name: "channelanna" });
  await bert.ticks(TICKS);
  assert.deepEqual(list().members.map((member) => member.world), [CLIENT_WORLD, CLIENT_WORLD]);
});

test("clan members and the clan's home world are the client's own world", async (t) => {
  const anna = await scenario(t, { name: "clananna" });
  const bert = await scenario(t, { name: "clanbert" });
  const Core = require("../plugins/interface/clans/Core.Clans");
  const seen = (s) => s.sdk.client.read.getClan(0);
  seen(anna);
  seen(bert);
  const clan = Core.createClan("World Clan", [anna.player]) ?? Core.clanOf(anna.player);
  await anna.ticks(5);
  Core.addMember(clan, bert.player);
  await anna.ticks(5);
  for (const s of [anna, bert]) {
    const { channel, vars } = seen(s);
    assert.deepEqual(channel.users.map((user) => user.world), channel.users.map(() => CLIENT_WORLD), s.username);
    assert.equal(vars[CLAN_HOME_WORLD_SETTING], CLIENT_WORLD);
    assert.equal(s.player.getPacketSender().getVarbit(CLAN_HOME_WORLD_VARBIT), CLIENT_WORLD);
  }
  assert.equal(seen(anna).channel.users.length, 2, "the join came as a delta");
});
