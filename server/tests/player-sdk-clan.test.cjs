// The clan packets in the SDK's client mirror (plugins/player-sdk/client/mirror/Frames.PlayerSdk.js applyClan): sdk.client.read.getClan,
// sdk.client.queries.getGroup (what the Group Ironman tab draws), sdk.client.queries.accountMode (the ironman varbit), and group chat in getChat.
// Run after `yarn build`: node --test tests/player-sdk-clan.test.cjs

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const P = require("../dist/net/protocol/ClientProtocol");

const GIM = 1;
/** The clan settings as the Group Ironman tab sends them (Tab.GroupIronman.js settingsSnapshot). */
const settings = (members, { prestige = 1, lives = 0 } = {}) => ({
  updateNum: 1, creationTime: 8000, name: "Iron Pals", allowGuests: false, talkRank: 0, kickRank: 126, ownerSlot: 0, replacementOwnerSlot: 0xffff,
  members: members.map((name, i) => ({ name, rank: i === 0 ? 126 : 0, extraInfo: i < 2 ? 1 << 28 : 0, joinRuneDay: 8000, muted: false })),
  banned: [], settings: [{ id: 37, value: members.length }, { id: 39, value: prestige }, { id: 40, value: 0 }, { id: 41, value: lives }],
});
const channel = (users) => ({ key: 7, updateNum: 1, name: "Iron Pals", talkRank: 0, kickRank: 126, users: users.map((name, i) => ({ name, rank: i === 0 ? 126 : 0, world: 1 })) });

async function bot(t) {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  s.sdk.client.read.getPlayer(); // the mirror starts with the SDK's first read, as a client does at login
  s.send = async (frame) => { s.player.getSession().sendClientPacket(frame); await s.ticks(1); };
  return s;
}

test("getGroup reads the group as the tab draws it: leader, who is online, prestige stars, size, prestige and lives", async (t) => {
  const s = await bot(t);
  assert.equal(s.sdk.client.queries.getGroup(), null, "no group yet");
  await s.send(P.encodeClanSettingsFull(GIM, settings(["Ann", "Bob", "Cy"], { lives: 3 })));
  await s.send(P.encodeClanChannelFull(GIM, channel(["Ann", "Cy"])));
  const group = s.sdk.client.queries.getGroup();
  assert.deepEqual({ ...group, members: undefined }, { name: "Iron Pals", leader: "Ann", size: 3, prestige: true, lives: 3, members: undefined });
  assert.deepEqual(group.members.map((m) => [m.name, m.leader, m.online, m.prestige]), [["Ann", true, true, true], ["Bob", false, false, true], ["Cy", false, true, false]]);
  assert.equal(s.sdk.client.read.getClan(0), null, "clan type 0 (a clan of one's own) is separate");
});

test("the deltas: a member joins the channel and leaves it, one is added to the group, a setting changes; a group left is gone", async (t) => {
  const s = await bot(t);
  await s.send(P.encodeClanSettingsFull(GIM, settings(["Ann", "Bob"])));
  await s.send(P.encodeClanChannelFull(GIM, channel(["Ann"])));
  await s.send(P.encodeClanChannelDelta(GIM, 7, 2, [{ type: "add", user: { name: "Bob", rank: 0, world: 1 } }, { type: "delete", index: 0 }]));
  await s.send(P.encodeClanSettingsDelta(GIM, 2, [{ type: "add_member", name: "Dee", joinRuneDay: 8001 }, { type: "int_setting", setting: 39, value: 0 }, { type: "member_extra_info", index: 2, value: 1, startBit: 28, endBit: 28 }]));
  const group = s.sdk.client.queries.getGroup();
  assert.deepEqual(group.members.map((m) => [m.name, m.online, m.prestige]), [["Ann", false, true], ["Bob", true, true], ["Dee", false, true]]);
  assert.equal(group.prestige, false);
  await s.send(P.encodeClanSettingsFull(GIM, null));
  await s.send(P.encodeClanChannelFull(GIM, null));
  assert.equal(s.sdk.client.queries.getGroup(), null);
});

test("clan settings and channel keep signed guest ranks and the missing owner slot across updates", async (t) => {
  const s = await bot(t);
  const cfg = settings(["Guest", "Bob"]);
  cfg.ownerSlot = -1;
  cfg.members[0].rank = -1;
  const chat = channel(["Guest"]);
  chat.users[0].rank = -1;
  const frame = P.encodeClanSettingsFull(GIM, cfg);
  const mirror = { clans: {} };
  require("../plugins/player-sdk/client/mirror/Frames.PlayerSdk").applyClan(mirror, frame);
  assert.equal(mirror.clans[GIM].settings.ownerSlot, -1);
  await s.send(frame);
  await s.send(P.encodeClanChannelFull(GIM, chat));
  const clan = s.sdk.client.read.getClan(GIM);
  assert.equal(clan.owner, null);
  assert.equal(clan.members[0].rank, -1);
  assert.equal(clan.channel.users[0].rank, -1);

  await s.send(P.encodeClanSettingsDelta(GIM, 2, [{ type: "member_rank", index: 1, rank: -1 }]));
  await s.send(P.encodeClanChannelDelta(GIM, 7, 2, [{ type: "add", user: { name: "Bob", rank: -1, world: 1 } }]));
  const updated = s.sdk.client.read.getClan(GIM);
  assert.equal(updated.members[1].rank, -1);
  assert.equal(updated.channel.users[1].rank, -1);
});

test("group chat comes through getChat as a clan line with the group's channel name (chat type 41)", async (t) => {
  const s = await bot(t);
  await s.send(P.encodeChatMessage("clan", "anyone got a pickaxe?", "Bob", "Iron Pals", 1, 41));
  const line = s.sdk.client.read.getChat({ types: ["clan"] }).at(-1);
  assert.deepEqual([line.text, line.from, line.channel, line.chatType], ["anyone got a pickaxe?", "Bob", "Iron Pals", 41]);
});

test("accountMode reads the ironman varbit the client was sent", async (t) => {
  const s = await bot(t);
  assert.equal(s.sdk.client.queries.accountMode(), "none");
  s.player.getPacketSender().sendVarbit(s.sdk.data.cache.varbit("ironman"), 5);
  await s.ticks(1);
  assert.equal(s.sdk.client.queries.accountMode(), "group-hardcore");
});
