// Run after `yarn build`: node --test tests/player-sdk-chat-frames.test.cjs
//
// Raw CHAT_MESSAGE frames carry their channel's kind in the client mirror: friends chat and friend
// notification notices are game messages, public and private lines keep their chat type's kind, and
// trade or duel requests are request lines. A recorded sendTypedMessage uses the same kinds as a raw frame.
const assert = require("node:assert/strict");
const { test } = require("node:test");
const { scenario } = require("./helpers/scenario.cjs");
const P = require("../dist/net/protocol/ClientProtocol");

test("raw chat frames are named by their kind: public, private, request, clan and game notices", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  s.sdk.client.read.getPlayer(); // the mirror starts with the first read, as a client's at login
  const before = s.sdk.client.read.getChat({ limit: 1000 }).length;
  const send = async (frame) => { s.player.getSession().sendClientPacket(frame); await s.ticks(1); };
  await send(P.encodeChatMessage("game", "Attempting to join chat-channel...", "", "", -1, 11));
  await send(P.encodeChatMessage("game", "Now talking in chat-channel fc", "", "", -1, 11));
  await send(P.encodeChatMessage("game", "Changes will take effect on your friends channel in the next 60 seconds.", "", "", -1, 30));
  await send(P.encodeChatMessage("public", "hello", "Bob", "", 5, 2));
  await send(P.encodeChatMessage("public", "my auto line", "Bob", "", 5, 90));
  await send(P.encodeChatMessage("public", "a mod says", "Mod", "", 6, 1));
  await send(P.encodeChatMessage("private_in", "psst", "Alice", "", 7, 3));
  await send(P.encodeChatMessage("private_in", "a mod whispers", "Mod", "", 8, 7));
  await send(P.encodeChatMessage("trade", "wishes to trade with you.", "Dave", "", 9, 101));
  await send(P.encodeChatMessage("trade", "challenges you to a duel.", "Eve", "", 10, 103));
  await send(P.encodeChatMessage("clan", "go north", "Leader", "Clan", 12, 41));
  await send(P.encodeChatMessage("clan", "guest hello", "Guest", "Clan", 13, 44));

  const lines = s.sdk.client.read.getChat({ limit: 1000 }).slice(before)
    .map(({ type, chatType, from, channel, text }) => ({ type, chatType, from, channel, text }));
  assert.deepEqual(lines, [
    { type: "game", chatType: undefined, from: null, channel: undefined, text: "Attempting to join chat-channel..." },
    { type: "game", chatType: undefined, from: null, channel: undefined, text: "Now talking in chat-channel fc" },
    { type: "game", chatType: undefined, from: null, channel: undefined, text: "Changes will take effect on your friends channel in the next 60 seconds." },
    { type: "public", chatType: 2, from: "Bob", channel: undefined, text: "hello" },
    { type: "public", chatType: 90, from: "Bob", channel: undefined, text: "my auto line" },
    { type: "public", chatType: 1, from: "Mod", channel: undefined, text: "a mod says" },
    { type: "private", chatType: 3, from: "Alice", channel: undefined, text: "psst" },
    { type: "private", chatType: 7, from: "Mod", channel: undefined, text: "a mod whispers" },
    { type: "request", chatType: 101, from: "Dave", channel: undefined, text: "wishes to trade with you." },
    { type: "request", chatType: 103, from: "Eve", channel: undefined, text: "challenges you to a duel." },
    { type: "clan", chatType: 41, from: "Leader", channel: "Clan", text: "go north" },
    { type: "clan", chatType: 44, from: "Guest", channel: "Clan", text: "guest hello" },
  ]);

  const fresh = () => s.sdk.client.read.getChat({ limit: 1000 }).slice(before);
  assert.deepEqual(fresh().filter((line) => line.type === "game").map((line) => line.text), [
    "Attempting to join chat-channel...",
    "Now talking in chat-channel fc",
    "Changes will take effect on your friends channel in the next 60 seconds.",
  ]);
  assert.deepEqual(fresh().filter((line) => line.type === "request").map((line) => line.text), [
    "wishes to trade with you.",
    "challenges you to a duel.",
  ]);
  assert.equal(fresh().filter((line) => line.type === "typed").length, 0, "every line has its own kind");
});

test("recorded chat on a game chat type is game, like the same raw frame", async (t) => {
  const s = await scenario(t, { at: [3222, 3218, 0] });
  s.sdk.client.read.getPlayer();
  const before = s.sdk.client.read.getChat({ limit: 1000 }).length;
  const sender = s.player.getPacketSender();
  sender.sendTypedMessage(P.ChatType.FRIENDS_CHAT_NOTIFICATION, "Upper level complete!", "");
  sender.sendTypedMessage(30, "Changes will take effect on your friends channel in the next 60 seconds.", "");
  sender.sendTypedMessage(P.ChatType.SPAM, "You're stunned!", "");
  await s.ticks(1);

  const lines = s.sdk.client.read.getChat({ limit: 1000 }).slice(before)
    .map(({ type, chatType, from, channel, text }) => ({ type, chatType, from, channel, text }));
  assert.deepEqual(lines, [
    { type: "game", chatType: undefined, from: null, channel: undefined, text: "Upper level complete!" },
    { type: "game", chatType: undefined, from: null, channel: undefined, text: "Changes will take effect on your friends channel in the next 60 seconds." },
    { type: "typed", chatType: 105, from: null, channel: undefined, text: "You're stunned!" },
  ]);
  const game = s.sdk.client.read.getChat({ types: ["game"], limit: 1000 }).map((line) => line.text);
  assert.ok(game.includes("Upper level complete!"), "the recorded type 11 line is a game message");
  assert.ok(game.includes("Changes will take effect on your friends channel in the next 60 seconds."), "the recorded type 30 line is a game message");
  assert.ok(!game.includes("You're stunned!"), "spam stays typed");
});
