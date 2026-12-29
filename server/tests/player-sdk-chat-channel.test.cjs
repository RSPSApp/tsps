// sdk.client.read.getChatChannel: the chat-channel's tab, decoded from the friends chat packet (Frames.PlayerSdk.js applyChatChannel).
// Run after `yarn build`.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const P = require("../dist/net/protocol/ClientProtocol");

test("the channel, its owner and its members, as the packet lists them; null once left", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const read = () => s.sdk.client.read.getChatChannel();
  assert.equal(read(), null);
  const send = async (snapshot) => { s.player.getSession().sendClientPacket(P.encodeFriendsChatSnapshot({ friends: [], ignores: [], ...snapshot })); await s.ticks(1); };
  const members = [{ name: "Ann", world: 1, rank: 7 }, { name: "Bob", world: 1, rank: -1 }];
  await send({ channel: { name: "Pals", owner: "Ann", minKickRank: 7, localRank: -1, members } });
  assert.deepEqual(read(), { name: "Pals", owner: "Ann", kickRank: 7, rank: -1, members });
  read().members.pop();
  assert.equal(read().members.length, 2, "a script gets a copy");
  await send({});
  assert.equal(read(), null);
});
