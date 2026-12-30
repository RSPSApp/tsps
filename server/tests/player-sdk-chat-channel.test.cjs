// What other players bring to a script. sdk.client.read.getChatChannel: the chat-channel's tab, decoded from the friends chat packet (Frames.PlayerSdk.js applyChatChannel).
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

test("an option the server put on the player menu is clicked by its name", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  const other = await scenario(t, { at: [3223, 3218, 0] });
  await s.ticks(2);
  const click = (option) => s.sdk.client.write.interactPlayer(other.player.getIndex(), option);
  assert.throws(() => click("Challenge"), /No player option "Challenge"/);
  s.player.getPacketSender().sendPlayerOption(1, "Challenge");
  await s.ticks(1);
  assert.doesNotThrow(() => click("Challenge"));
  const { Messages } = require("../plugins/player-sdk/runtime/Sdk.PlayerSdk").shared;
  assert.deepEqual(Messages.playerOption(5, "challenge", new Map([[1, "Challenge"]])), Messages.playerOption(5, 1));
  assert.deepEqual(Messages.playerOption(5, "Follow", new Map([[1, "Challenge"]])), Messages.playerOption(5, "Follow"));
});

test("a bot is only asked something when the script it runs says it answers", async () => {
  const Runner = require("../plugins/player-sdk/runtime/Runner.PlayerSdk");
  const { answerForBot } = require("../plugins/bots/Spawn.Bots");
  const { defineBotScript } = require("../plugins/player-sdk/runtime/Script.PlayerSdk");
  const current = Runner.current;
  const ask = (run, bot = true) => {
    Runner.current = () => run;
    const query = { player: { isPlayerBot: () => bot, getUsername: () => "Bot" }, canAnswer: true };
    answerForBot(query);
    return query.canAnswer;
  };
  const running = (answersPlayers) => ({ status: "running", live: { script: { answersPlayers } } });
  try {
    assert.equal(ask(null), false);
    assert.equal(ask(running(undefined)), false);
    assert.equal(ask(running(true)), true);
    assert.equal(ask({ ...running(true), status: "finished" }), false);
    assert.equal(ask(null, false), true, "a player is not a bot");
  } finally { Runner.current = current; }
  assert.throws(() => defineBotScript({ id: "asked", name: "Asked", answersPlayers: "yes", tick() {} }), /answersPlayers is true or false/);
});
