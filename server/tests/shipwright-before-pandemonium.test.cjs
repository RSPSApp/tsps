// Run after `yarn build`: node --test tests/shipwright-before-pandemonium.test.cjs
// Before Pandemonium a shipwright has no boats for the player (Wiki, Transcript:Shipwright Sam): Talk-to plays
// "before-completing-pandemonium" and Buy-boat / Customise-boat / Recover-boat play his refusal. They used to serve the
// standard dialogue and open the boat services. Real engine: every plugin loaded, a real Player, Shipwright Sam on his
// Port Sarim tile, native npc_option and dialogue_continue packets.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

let core;
const shopsOpened = [];
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init(); core.RegionManager.loadMapFiles(SAM.x, SAM.y);
  PM.createApi("ShipwrightBeforePandemoniumTest").onCustomEvent("omnishop:open", ({ player }) => shopsOpened.push(player));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const SAM = { id: 15363, x: 3024, y: 3204 };

function actor(t, name, pandemoniumDone, at = SAM) {
  core.RegionManager.loadMapFiles(at.x, at.y);
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name)); p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  const beside = [[0, -1], [1, 0], [-1, 0], [0, 1]].map(([dx, dy]) => new core.Location(at.x + dx, at.y + dy, 0))
    .find((tile) => !core.RegionManager.blocked(tile, null));
  assert.ok(beside, "a free tile beside the shipwright");
  p.moveTo(beside); p.setNeedsPlacement(false);
  const c = new ClientConnection(channel); c.player = p;
  p.getSession().setPlayer(p); p.getSession().setTurnPacketProcessor(() => c.processTurnPackets());
  const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === "pandemonium");
  if (pandemoniumDone) quest.setStage(p, quest.completionValue);
  const npc = core.NPC.create(at.id, new core.Location(at.x, at.y, 0));
  assert.equal(core.World.getNpcs().add(npc), true);
  t.after(() => {
    p.closeInterruptibleInterfaces(); core.TaskManager.cancelTasks(p); core.TaskManager.cancelTasks(p.getIndex());
    core.World.getNpcs().remove(npc); core.World.getPlayers().remove(p);
  });
  return { p, c, npc };
}

async function option(f, name) {
  const actions = f.npc.getCurrentDefinition(f.p).getActions();
  const index = actions.findIndex((action) => action?.toLowerCase() === name.toLowerCase());
  assert.ok(index >= 0, `${name} in ${JSON.stringify(actions)}`);
  await f.c.dispatch([{ type: "npc_option", index: f.npc.getIndex(), clickType: index + 1 }]);
  for (let i = 0; i < 15 && !f.p.getDialogueManager().getCurrent() && !core.MultiChatboxPrompt.getPending(f.p); i++) core.World.process();
}

const text = (f) => f.p.getDialogueManager().getCurrent()?.getText?.();

async function next(f) {
  const group = f.p.getPacketSender().getChatboxGroupId();
  await f.c.dispatch([{ type: "dialogue_continue", widgetId: (group << 16) | ([231, 217].includes(group) ? 5 : 0), childIndex: -1 }]);
  f.c.processTurnPackets();
}

test("before Pandemonium, Talk-to plays Shipwright Sam's 'no boats for sale yet' conversation", async (t) => {
  const f = actor(t, "sampre", false);
  await option(f, "Talk-to");
  assert.equal(text(f), "Greetings! What can I do for you?");
  await next(f);
  assert.equal(text(f), "Hello there. What do you do around here?", "the pre-quest variant, not the services menu");
});

test("before Pandemonium, Buy-boat is refused and opens no Boat Emporium", async (t) => {
  const f = actor(t, "sambuy", false);
  await option(f, "Buy-boat");
  assert.equal(text(f), "I'm afraid I can't help you with that at the moment. You'll have to come back later.");
  assert.deepEqual(shopsOpened.filter((player) => player === f.p), [], "no Boat Emporium");
});

test("after Pandemonium, Buy-boat opens the Boat Emporium", async (t) => {
  const f = actor(t, "sambuyok", true);
  await option(f, "Buy-boat");
  for (let i = 0; i < 3; i++) core.World.process();
  assert.deepEqual(shopsOpened.filter((player) => player === f.p), [f.p]);
});

test("after Pandemonium, Talk-to offers his services as before", async (t) => {
  const f = actor(t, "sampost", true);
  await option(f, "Talk-to");
  assert.equal(text(f), "Greetings! What can I do for you?");
  await next(f);
  const menu = core.MultiChatboxPrompt.getPending(f.p);
  assert.ok(menu && menu.options.includes("I'd like to buy a new boat."), JSON.stringify(menu?.options));
});

// Scott, Sylvia and Sornik have no talk from before the quest on the Wiki: their Talk-to used to open the services menu.
const { NOT_YET } = require("../plugins/skills/sailing/shipwright/Pandemonium.Shipwright");
const NO_EARLY_TALK = ["Shipwright Scott", "Shipwright Sylvia", "Shipwright Sornik"];
const DOCK_SHIPWRIGHTS = require("../data/definitions/npc-spawns.json")
  .filter((spawn) => spawn.name?.startsWith("Shipwright ") && spawn.name !== "Shipwright Seb");

function messagesTo(p) {
  const sent = [];
  const send = p.sendMessage;
  p.sendMessage = (message, ...rest) => { sent.push(message); return send.call(p, message, ...rest); };
  return sent;
}

test("before Pandemonium no dock's shipwright offers the services through Talk-to; after it every one does", async (t) => {
  assert.equal(DOCK_SHIPWRIGHTS.length, 15, "every dock's but Junior Jim (the quest's)");
  for (const [i, spawn] of DOCK_SHIPWRIGHTS.entries()) {
    const early = actor(t, `early${i}`, false, spawn);
    const sent = messagesTo(early.p);
    await option(early, "Talk-to");
    if (NO_EARLY_TALK.includes(spawn.name)) {
      assert.equal(text(early), undefined, `${spawn.name} says nothing`);
      assert.deepEqual(sent.filter((message) => message === NOT_YET), [NOT_YET], spawn.name);
    } else {
      await next(early);
      assert.equal(core.MultiChatboxPrompt.getPending(early.p) ?? null, null, `${spawn.name} opens no services menu`);
      assert.ok(text(early), `${spawn.name} plays the early talk`);
    }

    const done = actor(t, `done${i}`, true, spawn);
    await option(done, "Talk-to");
    await next(done);
    assert.ok(core.MultiChatboxPrompt.getPending(done.p)?.options.includes("I'd like to buy a new boat."), `${spawn.name} after the quest`);
  }
});

test("Shipwright Sarah sells and recovers boats at Port Khazard, reached from its dock, once Pandemonium is done", async (t) => {
  const sarah = DOCK_SHIPWRIGHTS.find(({ name }) => name === "Shipwright Sarah");
  const { landing } = core.Sailing.getDock("port_khazard");
  const visit = (name, done) => {
    const f = actor(t, name, done, sarah);
    f.p.moveTo(new core.Location(landing.x, landing.y, landing.z ?? 0));
    f.p.setNeedsPlacement(false);
    if (done) core.Sailing.giveBoat(f.p, "raft", "port_sarim").location = { kind: "sunk" };
    return f;
  };
  for (const service of ["Buy-boat", "Recover-boat"]) {
    const early = visit(`sarahpre${service[0]}`, false);
    await option(early, service);
    assert.equal(text(early), "I'm afraid I can't help you with that at the moment. You'll have to come back later.", service);
  }
  const buyer = visit("sarahbuy", true);
  await option(buyer, "Buy-boat");
  assert.deepEqual(shopsOpened.filter((player) => player === buyer.p), [buyer.p]);
  const recovering = visit("sarahrecover", true);
  await option(recovering, "Recover-boat");
  assert.equal(recovering.p.getInterfaceId(), 934, "the boat selection (243/923112 tick 3738)");
});

test("before Pandemonium, Scott, Sylvia and Sornik answer their services as they answer Talk-to", async (t) => {
  for (const spawn of DOCK_SHIPWRIGHTS.filter(({ name }) => NO_EARLY_TALK.includes(name))) {
    for (const service of ["Buy-boat", "Customise-boat", "Recover-boat"]) {
      const f = actor(t, `s${spawn.id}${service[0]}`, false, spawn);
      const sent = messagesTo(f.p);
      await option(f, service);
      assert.deepEqual(sent.filter((message) => message === NOT_YET), [NOT_YET], `${spawn.name} ${service}`);
    }
  }
});
