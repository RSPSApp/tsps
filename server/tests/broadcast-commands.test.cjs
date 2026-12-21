// Run after `yarn build`: node --test tests/broadcast-commands.test.cjs
// Type-14 yellow broadcasts: ::broadcast, ::broadcastme, ::broadcastpoll, ::broadcastnews.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, beforeEach } = require("node:test");

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();

const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { CommandPacketListener } = require("../dist/net/packet/impl/CommandPacketListener");
const AdminCommands = require("../plugins/commands/AdminCommands.plugin");

const NO_PERMISSION = "You do not have permission to use this command.";
let core, Rights, ChatType;
let online = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  ({ PlayerRights: Rights, ChatType } = core);
  core.World.players = { search: (match) => online.find(match) ?? null, forEach: (each) => online.forEach(each) };
  AdminCommands.register(PluginManager.createApi("AdminCommands"));
});

beforeEach(() => {
  online = [];
});

function login(username, rights = Rights.NONE) {
  const player = new Player(null);
  player.setUsername(username);
  player.setRights(rights);
  const messages = [];
  const typed = [];
  const sender = new Proxy({}, {
    get: (_target, key) => (key === "sendTypedMessage"
      ? (type, text) => { typed.push([type, text]); return sender; }
      : () => sender),
  });
  player.getPacketSender = () => sender;
  player.sendMessage = (text) => messages.push(text);
  online.push(player);
  return Object.assign(player, { messages, typed });
}

const type = (player, text) => CommandPacketListener.execute(player, text);

test("::broadcast sends type 14 to every online player", () => {
  const admin = login("Admin", Rights.ADMINISTRATOR);
  const bob = login("Bob");
  type(admin, "broadcast Lethal fog will soon fill the island!");
  assert.deepEqual(admin.typed, [[ChatType.BROADCAST, "Lethal fog will soon fill the island!"]]);
  assert.deepEqual(bob.typed, [[ChatType.BROADCAST, "Lethal fog will soon fill the island!"]]);
  assert.equal(admin.messages.at(-1), "Broadcast sent.");
  assert.deepEqual(bob.messages, []);
});

test("::broadcastme sends type 14 only to the caller", () => {
  const admin = login("Admin", Rights.ADMINISTRATOR);
  const bob = login("Bob");
  type(admin, "broadcastme A magical loot crate has appeared near the centre!");
  assert.deepEqual(admin.typed, [[ChatType.BROADCAST, "A magical loot crate has appeared near the centre!"]]);
  assert.deepEqual(bob.typed, []);
});

test("::broadcastpoll appends |p once, and ::broadcastnews appends |4", () => {
  const admin = login("Admin", Rights.ADMINISTRATOR);
  const bob = login("Bob");
  type(admin, "broadcastpoll The Wyrmscraig rewards poll is open! Click here to vote.");
  assert.deepEqual(bob.typed, [[ChatType.BROADCAST, "The Wyrmscraig rewards poll is open! Click here to vote.|p"]]);

  bob.typed.length = 0;
  type(admin, "broadcastpoll Vote now on the latest Quality of Life improvements! Click here to vote.|p");
  assert.deepEqual(bob.typed, [[ChatType.BROADCAST, "Vote now on the latest Quality of Life improvements! Click here to vote.|p"]]);

  bob.typed.length = 0;
  type(admin, "broadcastnews Week one feedback and fixes for The Blood Moon Rises are here! - click here for the newspost.");
  assert.deepEqual(bob.typed, [[ChatType.BROADCAST, "Week one feedback and fixes for The Blood Moon Rises are here! - click here for the newspost.|4"]]);
});

test("broadcast commands flatten curly punctuation and refuse damaged text", () => {
  const admin = login("Admin", Rights.ADMINISTRATOR);
  const bob = login("Bob");
  type(admin, "broadcast This week\u2019s update is here!");
  assert.deepEqual(bob.typed, [[ChatType.BROADCAST, "This week's update is here!"]]);

  bob.typed.length = 0;
  admin.typed.length = 0;
  admin.messages.length = 0;
  type(admin, "broadcast Hi \u0100bc there");
  type(admin, "broadcastpoll Quest | raid poll is open! Click here to vote.");
  type(admin, "broadcastnews Week one \u0001 feedback");
  assert.deepEqual(bob.typed, []);
  assert.deepEqual(admin.typed, []);
  assert.equal(admin.messages.length, 3);
  for (const line of admin.messages) {
    assert.match(line, /plain quotes and dashes/);
  }
});

test("broadcast commands need an administrator and a message", () => {
  const admin = login("Admin", Rights.ADMINISTRATOR);
  const moderator = login("Moderator", Rights.MODERATOR);
  const player = login("Player");
  type(moderator, "broadcast Hello");
  type(player, "broadcastme Hello");
  type(admin, "broadcast");
  type(admin, "broadcastpoll");
  type(admin, "broadcastnews");
  type(admin, "broadcastme");
  assert.deepEqual(moderator.messages, [NO_PERMISSION]);
  assert.deepEqual(player.messages, [NO_PERMISSION]);
  assert.deepEqual(admin.typed, []);
  assert.deepEqual(admin.messages, [
    "Usage: ::broadcast message",
    "Usage: ::broadcastpoll message",
    "Usage: ::broadcastnews message",
    "Usage: ::broadcastme message",
  ]);
});
