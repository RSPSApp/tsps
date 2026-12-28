// Run after `yarn build`: node --test tests/yell-cooldown-relog.test.cjs
// The donator ::yell delay was kept only in memory, so a relog skipped it and the next yell went out at once.
// Real engine: every plugin loaded, a real donator Player, the real ::yell command, and a reload through the real
// PlayerSave and JSON codec.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { DonatorRights } = require("../dist/game/model/rights/DonatorRights");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin");

let core;
let codec;
let next = 9600;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  JsonPersistence.register({
    getSkillManager: () => require("../dist/game/content/skill/SkillManager").SkillManager,
    setPlayerPersistence: (backend) => { codec = backend; }, log() {},
  });
});
after(() => PM.emitServerShutdown({}));

function donator(t, name) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername(name);
  p.setRegistered(true);
  p.setHostAddress("127.0.0.1"); // as login sets it; the mute check reads it
  p.setDonatorRights(DonatorRights.REGULAR_DONATOR); // a 40-second yell delay
  const messages = [];
  t.mock.method(p, "sendMessage", (message) => { messages.push(message); });
  t.after(() => p.setRegistered(false));
  return { p, messages };
}

const yell = (p, text) => PM.emitCommand({ player: p, raw: `yell ${text}`, base: "yell", parts: ["yell", ...text.split(" ")], handled: false });

test("a relog keeps the yell delay", (t) => {
  const first = donator(t, "yeller1");
  assert.ok(first.p.isDonator(), "a donator");
  yell(first.p, "hello");
  assert.ok(Number(first.p.getAttribute("yell:until")) > Date.now(), "the yell starts the delay");
  const raw = JSON.parse(JSON.stringify(PlayerSave.fromPlayer(first.p), codec.replacer.bind(codec)), codec.reviver.bind(codec));
  const again = donator(t, "yeller1");
  again.p.setDonatorRights(DonatorRights.REGULAR_DONATOR);
  codec.hydratePlayerSave(raw).applyToPlayer(again.p);
  yell(again.p, "hello again");
  assert.ok(again.messages.some((message) => /^You must wait another \d+ seconds to do that\.$/.test(message)), "the delay survives the relog");
});

test("a yell is shown as typed", (t) => {
  const { World } = require("../dist/game/World");
  const { p, messages } = donator(t, "yeller2");
  const { ChatPacketListener } = require("../dist/net/packet/impl/ChatPacketListener");
  t.mock.method(World, "getPlayers", () => [p]);
  const say = (typed) => {
    p.setAttribute("yell:until", 0);
    messages.length = 0;
    ChatPacketListener.handleText(p, typed);
    return messages.at(-1);
  };
  const shows = (typed, text) => assert.ok(say(typed)?.endsWith(` yeller2: ${text}</col>`), `${JSON.stringify(typed)}: ${messages.at(-1)}`);
  shows("::yell Meet @red@ @ <u>GE", "Meet <at>red<at> <at> <lt>u<gt>GE");
  shows("::Yell 5 < 10 > 3", "5 <lt> 10 <gt> 3");
  shows("::yell one\r\ntwo\tthree", "one  two three");
  shows("::yell\nhi", "hi");
  shows(`::yell ${"<".repeat(90)}`, "<lt>".repeat(73));
  assert.equal(say("::yell site.c<o>m"), undefined, "the filter reads it without its brackets");
  assert.equal(say("::yell site\n.com"), undefined, "and on one line");

  // Every other command is read without brackets, as before.
  const seen = [];
  t.mock.method(PM, "emitCommand", (event) => { seen.push(event.raw); return true; });
  say("::it<em> 995 <5>");
  say("::yelling <b>");
  assert.deepEqual(seen, ["item 995 5", "yelling b"]);
});
