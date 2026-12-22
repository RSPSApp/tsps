// Run after `yarn build`: node --test tests/deadman-shortcuts.test.cjs
// Nimbleness lets a Deadman character use a shortcut below its Agility level (Wiki: Nimbleness charm), through the real
// click entry on the real map (the Fremennik Slayer Dungeon strange floor, level 43; Draynor underwall tunnel, 42).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { Location } = require("../dist/game/model/Location");
const { RegionManager } = require("../dist/game/collision/RegionManager");
const { ObjectDefinition } = require("../dist/game/definition/ObjectDefinition");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { ObjectActionPacketListener } = require("../dist/net/packet/impl/ObjectActionPacketListener");

let core;
let index = 13600;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  // Native interaction tests need the plugins, but never an HTTP listener.
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  RegionManager.init();
  for (const [x, y] of [[2774, 10003], [3069, 3257]]) RegionManager.loadMapFiles(x, y);
  ObjectDefinition.init();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, x, y, agility, charms = [], profile = "deadman") {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel), new Location(x, y, 0));
  p.setIndex(index++);
  p.setUsername("clickrefusal" + p.getIndex());
  p.setRegistered(true);
  p.setProfile(profile);
  for (const id of charms) p.getInventory().add(new core.Item(id), false);
  p.setAttribute("bot-skip-persistence", true);
  p.needsPlacement = false;
  p.getSkillManager().setMaxLevels(core.Skill.AGILITY, agility, false).setCurrentLevels(core.Skill.AGILITY, agility, false);
  const messages = [];
  t.mock.method(p.getPacketSender(), "sendMessage", (message) => { messages.push(message); return p.getPacketSender(); });
  const boxes = [];
  const dialogues = p.getDialogueManager();
  t.mock.method(dialogues, "startDialogues", (chain) => { boxes.push(...chain.getDialogues().values()); });
  t.after(() => {
    if (core.World.getPlayers().get(p.getIndex()) === p) core.World.getPlayers().remove(p);
    else p.setRegistered(false);
    TaskManager.cancelTasks(p.getIndex());
  });
  return { p, messages, boxes };
}

const tile = (p) => [p.getLocation().getX(), p.getLocation().getY()];

/** Clicks the loc's first option through the real click entry, then plays owner turns until `done` (or the cap). */
function click(f, id, x, y, done, cap = 12) {
  new ObjectActionPacketListener().executeAction(f.p, id, x, y, 1);
  const trace = [tile(f.p)];
  for (let i = 0; i < cap && !done(); i++) {
    TaskManager.process();
    const mq = f.p.getMovementQueue();
    mq.beginCycle();
    mq.processEntityPursuit();
    if (mq.hasPendingWork()) mq.process();
    TaskManager.processWalkTo(f.p.getIndex());
    trace.push(tile(f.p));
  }
  return trace;
}


const NIMBLENESS = 30676;
const REFUSAL = "You need an agility level of 43 to tackle this obstacle.";
const crosses = (f) => { click(f, 16544, 2774, 10003, () => f.messages.length > 0 || f.p.getAttribute("agility.obstacle") != null, 20); return f.p.getAttribute("agility.obstacle") != null; };

test("a held Nimbleness charm lets a level 1 character onto the level 43 strange floor; without it, or on a main character, the refusal stands", (t) => {
  const f = actor(t, 2780, 10000, 1, [NIMBLENESS]);
  assert.equal(crosses(f), true);
  assert.deepEqual(f.messages, []);
  const bare = actor(t, 2780, 10000, 1);
  assert.equal(crosses(bare), false);
  assert.deepEqual(bare.messages, [REFUSAL]);
  const main = actor(t, 2780, 10000, 1, [NIMBLENESS], "main");
  assert.equal(crosses(main), false);
  assert.deepEqual(main.messages, [REFUSAL]);
});

test("a level-only shortcut (the Draynor underwall tunnel, level 42) is let through", (t) => {
  const f = actor(t, 3074, 3257, 1, [NIMBLENESS]);
  click(f, 19036, 3069, 3257, () => f.messages.length > 0 || f.p.getAttribute("agility.obstacle") != null, 20);
  assert.deepEqual(f.messages, [], "the underwall tunnel (a level-only shortcut) is let through");
});
