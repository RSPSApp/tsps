// Run after `yarn build`: node --test tests/herbiboar-trail-start-options.test.cjs
//
// Issue #8058: the herbiboar trail starts (rocks 30519/30521/30522, grey mushroom 30520, driftwood 30523) have
// "Inspect, Check count, Toggle warning"; only Inspect did anything.
//
// Wiki, Transcript:Rock (herbiboar) (rev 14994294): Check count is an item box with the herbiboar,
// "You have harvested [number] Herbiboars."; Toggle warning sends "You will no longer be warned if you try to track a
// second herbiboar before harvesting a caught one." or "You will now be warned ...". Update:Deadman Reborn: Beta and
// Feedback: starting a new track with one already caught asks for confirmation, on by default.
//
// Native fixture: the options go through PluginManager.emitObjectInteraction with the cache's rock (the event the
// object packet listener sends, its option resolved from the loc's definition) on a real Player. The trail is tracked
// through the real Hunter producers as in farming-herb-sack-autostore.test.cjs. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const OBJECTBOX_ITEM = (193 << 16) | 1;
const OBJECTBOX_TEXT = (193 << 16) | 2;
const NO_LONGER = "You will no longer be warned if you try to track a second herbiboar before harvesting a caught one.";
const NOW = "You will now be warned if you try to track a second herbiboar before harvesting a caught one.";

let core, Herbi, Hunter;
let next = 9300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Herbi = require("../plugins/skills/hunter/Herbiboar.Hunter");
  Hunter = require("../plugins/skills/hunter/Context.Hunter");
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(3700, 3820);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("herbistart" + p.getIndex());
  p.setRegistered(true);
  p.setLocation(new core.Location(...Herbi.data.starts[0], 0));
  p.needsPlacement = false;
  for (const name of ["HERBLORE", "HUNTER"]) {
    p.getSkillManager().setMaxLevels(core.Skill[name], 99, false).setCurrentLevels(core.Skill[name], 99, false);
  }
  QuestRuntime.getRegisteredQuests().find((quest) => quest.key === "bone_voyage").setStage(p, 11);
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    for (const npc of [...core.World.getNpcs()]) if (npc?.getOwner?.() === p) core.World.getNpcs().remove(npc);
  });
  const sent = { messages: [], strings: [], items: [] };
  t.mock.method(p, "sendMessage", (text) => { sent.messages.push(String(text)); });
  t.mock.method(p.getPacketSender(), "sendString", (text, uid) => { sent.strings.push([uid, text]); return p.getPacketSender(); });
  t.mock.method(p.getPacketSender(), "sendItemOnInterfaces", (uid, itemId) => { sent.items.push([uid, itemId]); return p.getPacketSender(); });
  return { p, sent };
}

function advance(n) {
  for (let i = 0; i < n; i++) core.TaskManager.process();
}

/** The trail start rock the issue names (3704,3810), as the map has it. */
const startRock = (at = Herbi.data.starts[0]) => new core.GameObject(core.ObjectIdentifiers.ROCK_51, new core.Location(at[0], at[1], 0), 10, 0, null);

/** Clicks option `clickType` (1 Inspect, 2 Check count, 3 Toggle warning) on a loc, through the plugin hooks. */
function click(p, object, clickType) {
  const loc = object.getLocation();
  return PM.emitObjectInteraction({ player: p, object, objectId: object.getId(), clickType, handled: false,
    location: { x: loc.getX(), y: loc.getY(), z: loc.getZ() } });
}

/** Track and stun a herbiboar through the real producers; returns its NPC. */
function stunHerbiboar(p) {
  const object = (id) => new core.GameObject(id, p.getLocation().clone(), 10, 0, null);
  p.setLocation(new core.Location(...Herbi.data.starts[0], 0));
  Herbi.inspect({ player: p, object: object(core.ObjectIdentifiers.ROCK_72) });
  advance(3);
  const sender = p.getPacketSender();
  for (let step = 0; !sender.getVarbit(5766) && step < 8; step++) {
    const edge = Herbi.data.edges.find((e) => sender.getVarbit(e[0]) >= 3);
    assert.ok(edge, "a trail edge is showing");
    p.setLocation(new core.Location(...edge[sender.getVarbit(edge[0]) === 4 ? 2 : 1].slice(1), 0));
    Herbi.inspect({ player: p, object: object(core.ObjectIdentifiers.MUDDY_PATCH) });
    advance(3);
  }
  assert.ok(sender.getVarbit(5766) > 0, "the trail leads to a tunnel");
  p.setLocation(new core.Location(...Herbi.data.ends[sender.getVarbit(5766) - 1], 0));
  Herbi.attack({ player: p, object: object(core.ObjectIdentifiers.TUNNEL_47) });
  advance(3);
  const npc = [...core.World.getNpcs()].find((n) => n?.getOwner?.() === p && n.getId() === core.NpcIdentifiers.HERBIBOAR);
  assert.ok(npc, "the herbiboar is stunned");
  p.setLocation(new core.Location(...Herbi.data.starts[0], 0));
  return npc;
}

/** Catches the confirmation the next new trail asks; returns its [title, options] as they were sent. */
function catchPrompt(t) {
  const prompts = [];
  t.mock.method(Hunter.H.api, "sendMultiChatboxPrompt", (player, title, ...pairs) => {
    const options = {};
    for (let i = 0; i < pairs.length; i += 2) options[pairs[i]] = pairs[i + 1];
    prompts.push({ title, options });
    return true;
  });
  return prompts;
}

test("Check count: the herbiboar's item box with the harvest count", (t) => {
  const { p, sent } = actor(t);
  p.setAttribute("hunter.herbiboars", 7);
  assert.equal(click(p, startRock(), 2), true, "handled");
  assert.deepEqual(sent.items, [[OBJECTBOX_ITEM, core.ItemIdentifiers.HERBIBOAR]]);
  assert.deepEqual(sent.strings.filter(([uid]) => uid === OBJECTBOX_TEXT), [[OBJECTBOX_TEXT, "You have harvested 7 Herbiboars."]]);
});

test("Check count before any harvest says 0", (t) => {
  const { p, sent } = actor(t);
  assert.equal(click(p, startRock(), 2), true);
  assert.deepEqual(sent.strings.filter(([uid]) => uid === OBJECTBOX_TEXT), [[OBJECTBOX_TEXT, "You have harvested 0 Herbiboars."]]);
});

test("Toggle warning switches it off, then on again, with the transcript's lines", (t) => {
  const { p, sent } = actor(t);
  assert.equal(click(p, startRock(), 3), true, "handled");
  assert.equal(p.getAttribute(Herbi.IGNORE_WARNING_ATTRIBUTE), true, "off: the warning is ignored");
  assert.equal(click(p, startRock(), 3), true);
  assert.equal(p.getAttribute(Herbi.IGNORE_WARNING_ATTRIBUTE), false, "on again");
  assert.deepEqual(sent.messages, [NO_LONGER, NOW]);
});

test("a rock away from the trail starts leaves both options to other handlers", (t) => {
  const { p, sent } = actor(t);
  assert.equal(click(p, startRock([3222, 3218]), 2), false);
  assert.equal(click(p, startRock([3222, 3218]), 3), false);
  assert.deepEqual(sent.messages, []);
  assert.equal(p.getAttribute(Herbi.IGNORE_WARNING_ATTRIBUTE), undefined);
});

test("a new trail with a herbiboar caught asks first; No keeps the herbiboar", (t) => {
  const { p } = actor(t);
  const npc = stunHerbiboar(p);
  const prompts = catchPrompt(t);
  assert.equal(click(p, startRock(), 1), true);
  advance(3);
  assert.equal(prompts.length, 1, "the warning asked");
  assert.deepEqual(Object.keys(prompts[0].options), ["Yes", "No"]);
  prompts[0].options.No();
  advance(3);
  assert.equal(npc.isRegistered(), true, "the caught herbiboar stays");
});

test("a new trail with a herbiboar caught: Yes starts it and the herbiboar escapes", (t) => {
  const { p, sent } = actor(t);
  const npc = stunHerbiboar(p);
  const prompts = catchPrompt(t);
  click(p, startRock(), 1);
  prompts[0].options.Yes();
  advance(3);
  assert.equal(npc.isRegistered(), false, "the old herbiboar is gone");
  assert.ok(sent.messages.includes("Closer inspection reveals tracks leading away from you."), "the new trail started");
});

test("Yes after the caught herbiboar escaped while the prompt was open still starts the new trail", (t) => {
  const { p, sent } = actor(t);
  const npc = stunHerbiboar(p);
  const prompts = catchPrompt(t);
  click(p, startRock(), 1);
  Herbi.clear({ player: p }); // what Herbiboar's process does when the caught herbiboar's time runs out
  assert.equal(npc.isRegistered(), false, "the herbiboar escaped");
  sent.messages.length = 0;
  prompts[0].options.Yes();
  advance(3);
  assert.ok(sent.messages.includes("Closer inspection reveals tracks leading away from you."), "the new trail started");
});

test("Yes after another trail began while the prompt was open leaves that trail alone", (t) => {
  const { p, sent } = actor(t);
  stunHerbiboar(p);
  const prompts = catchPrompt(t);
  click(p, startRock(), 1);
  Herbi.clear({ player: p });
  click(p, startRock(), 1); // no herbiboar caught now: starts without asking
  advance(3);
  const edges = () => Herbi.data.edges.map(([varbit]) => p.getPacketSender().getVarbit(varbit)).join();
  const before = edges();
  sent.messages.length = 0;
  prompts[0].options.Yes();
  advance(3);
  assert.equal(sent.messages.includes("Closer inspection reveals tracks leading away from you."), false, "no second restart");
  assert.equal(edges(), before, "the trail that began stays as it was");
});

test("with the warning off, a new trail starts without asking", (t) => {
  const { p, sent } = actor(t);
  const npc = stunHerbiboar(p);
  click(p, startRock(), 3);
  const prompts = catchPrompt(t);
  click(p, startRock(), 1);
  advance(3);
  assert.equal(prompts.length, 0, "no confirmation");
  assert.equal(npc.isRegistered(), false, "the old herbiboar is gone");
  assert.ok(sent.messages.includes("Closer inspection reveals tracks leading away from you."));
});

test("no herbiboar caught: a new trail starts without asking", (t) => {
  const { p, sent } = actor(t);
  const prompts = catchPrompt(t);
  click(p, startRock(), 1);
  advance(3);
  assert.equal(prompts.length, 0);
  assert.ok(sent.messages.includes("Closer inspection reveals tracks leading away from you."));
});
