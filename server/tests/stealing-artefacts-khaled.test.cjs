// Run after `yarn build`: node --test tests/stealing-artefacts-khaled.test.cjs
// Captain Khaled's own dialogue data (Transcript:Captain Khaled) through native clicks: who gets a task, the talk while
// one is held, and the hand-in. The rules of the run itself are in stealing-artefacts.test.cjs.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before, after } = require("node:test");
require("./helpers/isolated-plugin-runtime.cjs")("stealing-artefacts");
if (process.platform === "win32") process.env.TSPS_WORLD_ADMIN_SOCKET = "\\\\.\\pipe\\khaled-" + process.pid;
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");

const KHALED = 6971;
/** The form of him that has the Task option. */
const KHALED_WITH_TASK = 6972;
const COINS = 995;
const TASK = "stealing-artefacts:task";
const FIRST_MENU = ["What's your story?", "Looking for any help?", "I'll be on my way."];
let core, next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function actor(t, { base, current = base, id = KHALED }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++); player.setUsername("khaled" + next); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(1846, 3755, 0)); player.needsPlacement = false;
  player.getSkillManager().setMaxLevel(core.Skill.THIEVING, base);
  player.getSkillManager().setCurrentLevel(core.Skill.THIEVING, current);
  const connection = new ClientConnection(channel); connection.player = player;
  const npc = PM.spawnNpc({ id, x: 1847, y: 3755, z: 0, wanderRadius: 0 }, "KhaledTest");
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [], messages = [];
  const sendMessage = sender.sendMessage.bind(sender);
  sender.sendMessage = (message) => { messages.push(message); return sendMessage(message); };
  t.after(() => {
    manager.reset(); player.setRegistered(false); core.TaskManager.cancelTasks(player);
    core.World.getRemoveNPCQueue().push(npc);
  });
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  /** Continues to the next menu (its options), or null once the talk is over. */
  async function menu() {
    for (let i = 0; i < 40; i++) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!manager.isActive()) return null;
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId();
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (group === 229 ? 4 : 5), childIndex: -1 });
    }
    return assert.fail(`still talking: ${said.slice(-4).join(" | ")}`);
  }
  async function talk(clickType = 1) {
    assert.equal(PM.emitNpcInteraction({ player, npc, npcId: id, clickType, handled: false }), true);
    return menu();
  }
  async function choose(option) {
    const options = await menu();
    assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
    await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(option) + 1 });
    return menu();
  }
  return { player, inv: player.getInventory(), said, messages, talk, choose, task: () => player.getAttribute(TASK) };
}

test("a task needs 49 Thieving, the player's own level: a boost doesn't help and a drain doesn't hurt", async (t) => {
  for (const [base, current] of [[1, 1], [48, 48], [48, 53]]) {
    const f = actor(t, { base, current });
    assert.deepEqual(await f.talk(), FIRST_MENU);
    assert.equal(await f.choose("Looking for any help?"), null, `${base} (${current}): refused`);
    assert.match(f.said.at(-1), /^Sorry, you'll need to improve your Thieving skills/);
    assert.deepEqual(f.messages, ["You need a Thieving level of 49 to assist Captain Khaled."]);
    assert.equal(f.task() ?? null, null);
  }
  for (const [base, current] of [[49, 49], [49, 40], [99, 99]]) {
    const f = actor(t, { base, current });
    await f.talk();
    assert.deepEqual(await f.choose("Looking for any help?"), ["I have what it takes.", "I'm not sure I have the time right now."]);
    assert.equal(await f.choose("I have what it takes."), null, "the task line ends the talk");
    assert.match(f.said.at(-1), /^You need to recover an artefact for me\. It can be found in the [a-z-]+ house\.$/);
    assert.ok(f.task()?.house);
    assert.deepEqual(f.messages, []);
  }
});

test("turning the job down gives no task; his story comes back to the first menu", async (t) => {
  const f = actor(t, { base: 49 });
  await f.talk();
  assert.deepEqual(await f.choose("What's your story?"), FIRST_MENU);
  await f.choose("Looking for any help?");
  assert.equal(await f.choose("I'm not sure I have the time right now."), null);
  assert.equal(f.said.at(-1), "Perhaps some other time.");
  await f.talk();
  assert.equal(await f.choose("I'll be on my way."), null);
  assert.equal(f.task() ?? null, null);
});

test("a whole run: the task, the reminder, the drawer at a drained level, the hand-in, then the next task", async (t) => {
  const I = core.ItemIdentifiers;
  const f = actor(t, { base: 49, current: 40, id: KHALED_WITH_TASK });
  await f.talk(3); // Task
  await f.choose("Looking for any help?");
  await f.choose("I have what it takes.");
  const given = f.said.at(-1), house = f.task().house;

  assert.deepEqual(await f.talk(), ["What am I supposed to be doing?", "I'll get to it right away, boss."]);
  await f.choose("What am I supposed to be doing?");
  assert.equal(f.said.at(-2), given, "the same house");
  assert.equal(f.task().house, house);

  const { HOUSES } = require("../plugins/minigames/StealingArtefacts.plugin")._test;
  f.inv.add(new core.Item(I.LOCKPICK, 1), true);
  const drawer = new core.GameObject(HOUSES.find((entry) => entry.name === house).drawer, new core.Location(1767, 3750, 0), 10, 0, null);
  PM.emitObjectInteraction({ player: f.player, object: drawer, objectId: drawer.getId(), clickType: 1, location: { x: 1767, y: 3750, z: 0 }, handled: false });
  const artefacts = [I.STOLEN_PENDANT, I.STOLEN_GARNET_RING, I.STOLEN_CIRCLET, I.STOLEN_FAMILY_HEIRLOOM, I.STOLEN_JEWELRY_BOX];
  const held = () => artefacts.reduce((sum, id) => sum + f.inv.getAmount(id), 0);
  assert.equal(held(), 1, f.messages.join(" | "));

  assert.equal(await f.talk(), null);
  assert.match(f.said.at(-1), /^This is exactly what our friends overseas were looking for/);
  assert.equal(held(), 0);
  const coins = f.inv.getAmount(COINS);
  assert.ok(coins >= 500 && coins <= 1000, `${coins} coins`);
  assert.equal(f.task() ?? null, null);
  assert.deepEqual(await f.talk(), FIRST_MENU, "ready for another");
  assert.equal(f.inv.getAmount(COINS), coins, "paid once");
});

const activity = require("../plugins/minigames/StealingArtefacts.plugin")._test;
const { TeleportHandler } = require("../dist/game/model/teleportation/TeleportHandler");
const { TeleportType } = require("../dist/game/model/teleportation/TeleportType");

function carrying(t) {
  const f = actor(t, { base: 60 });
  activity.assignTask(f.player, activity.HOUSES[0]);
  f.id = activity.giveArtefact(f.player, core.ItemIdentifiers.STOLEN_PENDANT);
  t.after(() => activity.sessions.delete(f.player));
  return f;
}

test("permission checks and a later veto leave the stolen item alone", t => {
  const f = carrying(t), to = new core.Location(3200, 3200, 0);
  assert.equal(TeleportHandler.destinationAllowed(f.player, to), true);
  assert.equal(f.inv.getAmount(f.id), 1);
  const veto = { plugin: "test", handler(event) { event.allow = false; } };
  PM.canTeleportHooks.push(veto);
  try {
    assert.equal(TeleportHandler.destinationAllowed(f.player, to), false);
    assert.equal(f.inv.getAmount(f.id), 1);
    assert.ok(f.task());
  } finally { PM.canTeleportHooks.pop(); }
});

test("all ten teleport types lose the item without a permission check", t => {
  const types = Object.values(TeleportType).filter(x => x instanceof TeleportType);
  assert.equal(types.length, 10);
  for (const type of types) {
    const f = carrying(t), to = new core.Location(3200, 3200, 0);
    TeleportHandler.teleport(f.player, to, type, false);
    if (type !== TeleportType.NORMAL) {
      PM.emitPlayerProcess({ player: f.player });
      assert.equal(f.inv.getAmount(f.id), 0);
    }
    for (let tick = 0; tick < 12; tick++) core.TaskManager.process();
    assert.ok(f.player.getLocation().equals(to));
    assert.equal(f.inv.getAmount(f.id), 0);
    assert.equal(f.task() ?? null, null);
    assert.equal(f.inv.getAmount(COINS), 0);
    assert.equal(activity.failedOf(f.player), true);
  }
});

test("death before theft keeps the job, death after the drop still fails it", t => {
  const f = actor(t, { base: 60 });
  activity.assignTask(f.player, activity.HOUSES[0]);
  activity.onPlayerDeath(f);
  assert.equal(f.task()?.house, "North");
  const g = carrying(t);
  g.inv.deleteNumber(g.id, 1);
  activity.onPlayerDeath(g);
  assert.equal(activity.failedOf(g.player), true);
  const carried = carrying(t);
  activity.onPlayerDeath(carried);
  assert.equal(carried.inv.getAmount(carried.id), 0);
});

test("logout and disconnect forfeit the item, a called-off stop keeps it playable", async t => {
  for (const logout of [true, false]) {
    const f = carrying(t);
    if (logout) await f.player.onLogout();
    else PM.emitPlayerDisconnect({ player: f.player, username: f.player.getUsername(), source: "removed" });
    assert.equal(f.inv.getAmount(f.id), 0);
    assert.equal(activity.sessions.has(f.player), false);
    assert.equal(activity.failedOf(f.player), true);
  }
  const g = carrying(t);
  PM.emitServerShutdown({ timestamp: Date.now() });
  assert.equal(g.inv.getAmount(g.id), 1);
  await g.talk();
  assert.ok(g.inv.getAmount(COINS) >= 500);
});
