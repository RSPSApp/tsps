// Run after `yarn build`: node --test tests/side-channels-clock.test.cjs
// The social tab's clock shows the UTC time: live sends varbit 8354 with the minute of the UTC day at login and every
// 25 ticks after (rsprox 1043, revision 235: ticks 0, 25 and 50 at 08:03:51, 08:04:06 and 08:04:21 UTC, reading 08:03,
// 08:04 and 08:04). Every plugin loaded, a real Player, the engine's own login and per-tick events.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const CLOCK = 8354;
const MINUTE = 60_000;
const at = (time) => Date.parse(`2026-05-02T${time}Z`);

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

let next = 8350;
function login(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("clock" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  t.after(() => p.setRegistered(false));
  const sender = p.getPacketSender();
  const sent = [];
  const sendVarbit = sender.sendVarbit.bind(sender);
  t.mock.method(sender, "sendVarbit", (id, value) => {
    if (id === CLOCK) sent.push(value);
    return sendVarbit(id, value);
  });
  PM.emitPlayerLogin({ player: p, username: p.getUsername() });
  return { p, sent };
}

const ticks = (p, count) => { for (let i = 0; i < count; i++) PM.emitPlayerProcess({ player: p }); };

test("the clock is the minute of the UTC day, at login and every 25 ticks after", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at("08:03:51") });
  const { p, sent } = login(t);
  assert.deepEqual(sent, [8 * 60 + 3], "at login");
  ticks(p, 24);
  assert.equal(sent.length, 1, "not before the 25th tick");
  t.mock.timers.setTime(at("08:04:06"));
  ticks(p, 1);
  assert.deepEqual(sent.slice(1), [8 * 60 + 4]);
  t.mock.timers.setTime(at("08:04:21"));
  ticks(p, 25);
  assert.deepEqual(sent.slice(2), [8 * 60 + 4], "sent again, changed or not");
});

test("the clock starts over at midnight UTC, and each player counts from their own login", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: at("23:59:59") });
  const first = login(t);
  assert.deepEqual(first.sent, [24 * 60 - 1]);
  ticks(first.p, 10);
  t.mock.timers.setTime(at("23:59:59") + MINUTE);
  const second = login(t);
  assert.deepEqual(second.sent, [0]);
  ticks(first.p, 15);
  ticks(second.p, 15);
  assert.deepEqual([first.sent.slice(1), second.sent.slice(1)], [[0], []]);
});
