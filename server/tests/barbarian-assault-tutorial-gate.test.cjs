// Run after `yarn build`: node --test tests/barbarian-assault-tutorial-gate.test.cjs
// Captured: local rsprox 1001398, ticks 875-907 (Get-rewards and Tutorial refused, then Captain
// Cain's introduction and "Let's skip the training": barbassault_arenanewb 0 -> 11, Get-rewards
// opens the reward shop, interface 491).
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { MultiChatboxPrompt } = require("../dist/game/model/menu/MultiChatboxPrompt");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const Tutorial = require("../plugins/minigames/barbarianassault/Tutorial.BarbarianAssault");
const data = require("../plugins/minigames/barbarianassault/Data.BarbarianAssault");

let core, captain, commander, varbit, index = 3700;
const shopOpens = [];

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  require("../plugins/npcs/NpcDialogues.plugin").register(PM.createApi("NpcDialogues"));
  // Stands in for Shopkeepers' generic any-NPC shop binding (runs after the named hooks).
  PM.createApi("ShopStub").onAnyNpcInteraction({ "Get-rewards": ({ player }) => { shopOpens.push(player); } });
  require("../plugins/minigames/BarbarianAssault.plugin").register(PM.createApi("BarbarianAssault"));
  core = PM.getCoreApi();
  captain = core.CacheDefinitions.getNpcId("barbassault_barbarian_captain");
  commander = core.CacheDefinitions.getNpcId("barbassault_barbarian_commander");
  varbit = core.CacheDefinitions.getVarbitId("barbassault_arenanewb");
});

function fixture(t) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: (p) => { packets.push(p); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++);
  player.setRegistered(true);
  player.setUsername(`batutorial${index}`);
  player.setLocation(new core.Location(2534, 3570, 0));
  const connection = new ClientConnection(channel);
  connection.player = player;
  const varbits = [];
  const sender = player.getPacketSender();
  const sendVarbit = sender.sendVarbit.bind(sender);
  sender.sendVarbit = (id, value) => { varbits.push([id, value]); return sendVarbit(id, value); };
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, varbits };
}

function click(f, npcId, option) {
  const npc = core.NPC.create(npcId, new core.Location(2535, 3571, 0));
  const clickType = npc.getDefinition().getActions().indexOf(option) + 1;
  assert.ok(clickType > 0, `${option} is an option of npc ${npcId}`);
  return PM.emitNpcInteraction({ player: f.player, npc, npcId, definition: npc.getDefinition(), clickType, handled: false });
}

function shown(f) {
  const current = f.player.getDialogueManager().getCurrent();
  return current ? String(current.text ?? current.getText?.() ?? current.lines?.join?.(" ") ?? JSON.stringify(current)) : "";
}

async function resume(f, choice) {
  const pending = MultiChatboxPrompt.getPending(f.player);
  const group = [231, 217, 193, 229].find((g) => f.player.getPacketSender().isChatboxInterface(g));
  const packet = pending ? { widgetId: MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: choice ?? 1 } : { widgetId: (group << 16) | 5, childIndex: -1 };
  await f.connection.dispatch([{ type: "dialogue_continue", ...packet }]);
  f.connection.processTurnPackets();
}

async function untilChoice(f) {
  for (let i = 0; i < 40; i++) {
    if (MultiChatboxPrompt.getPending(f.player)) return;
    await resume(f);
  }
  assert.fail("no choice reached");
}

test("before Captain Cain: Get-rewards and Tutorial answer with the captured messageboxes", (t) => {
  const f = fixture(t);
  assert.equal(click(f, commander, "Get-rewards"), true);
  assert.match(shown(f), /You can't claim any rewards until you have completed the tutorial\.(<br>| )Go and see Captain Cain\./);
  assert.equal(shopOpens.includes(f.player), false);
  f.player.closeInterruptibleInterfaces();
  assert.equal(click(f, captain, "Tutorial"), true);
  assert.match(shown(f), /You'd best introduce yourself first!/);
});

test("skipping the training sets arenanewb 11 and unlocks Get-rewards", async (t) => {
  const f = fixture(t);
  assert.equal(click(f, captain, "Talk-to"), true);
  assert.match(shown(f), /Hello\. What.s this place\?/);
  await untilChoice(f);
  assert.equal(Tutorial.state(f.player), Tutorial.NEW);
  await resume(f, 2);
  for (let i = 0; i < 6 && !/Really\? You don't look like one/.test(shown(f)); i++) await resume(f);
  assert.match(shown(f), /Really\? You don't look like one/);
  assert.equal(Tutorial.state(f.player), Tutorial.SKIPPED);
  assert.deepEqual(f.varbits.filter(([id]) => id === varbit).at(-1), [varbit, 11]);
  f.player.closeInterruptibleInterfaces();
  assert.equal(click(f, captain, "Tutorial"), false, "after the introduction Tutorial is not refused");
  assert.equal(click(f, commander, "Get-rewards"), true);
  assert.equal(f.player.getInterfaceId(), 491, "the reward shop");
  assert.equal(shopOpens.includes(f.player), false, "not the generic shop");
});

test("the state is saved, and a returning Captain Cain talk uses the after-tutorial variant", (t) => {
  const f = fixture(t);
  f.player.setAttribute(Tutorial.ATTRIBUTE, Tutorial.SKIPPED);
  assert.equal(PlayerSave.persistentAttributeKeys.has(Tutorial.ATTRIBUTE), true);
  assert.equal(click(f, captain, "Talk-to"), true);
  assert.match(shown(f), /reporting, sir!/);
});

test("saves from before the gate with Honour Points or levels count as past the tutorial", (t) => {
  const f = fixture(t);
  f.player.setAttribute(data.ATTRIBUTE.POINTS[data.ROLES[0]], 30);
  assert.equal(Tutorial.state(f.player), Tutorial.SKIPPED);
  const g = fixture(t);
  g.player.setAttribute(data.ATTRIBUTE.LEVEL[data.ROLES[1]], 2);
  assert.equal(Tutorial.state(g.player), Tutorial.SKIPPED);
  assert.equal(Tutorial.state(fixture(t).player), Tutorial.NEW);
});

test("Wiki: Talk-to Commander Connad before Captain Cain refuses, so his menu's shop stays shut", async (t) => {
  const f = fixture(t);
  assert.equal(click(f, commander, "Talk-to"), true);
  assert.match(shown(f), /Hello\?/);
  await resume(f);
  assert.match(shown(f), /you don't have permission to speak with me yet\. Go and talk to the Captain\./);
  assert.equal(MultiChatboxPrompt.getPending(f.player), null);
  await resume(f);
  assert.equal(MultiChatboxPrompt.getPending(f.player), null, "no menu after the refusal");
  assert.equal(shopOpens.includes(f.player), false);
  const g = fixture(t);
  g.player.setAttribute(Tutorial.ATTRIBUTE, Tutorial.SKIPPED);
  assert.equal(click(g, commander, "Talk-to"), true);
  assert.doesNotMatch(shown(g), /permission to speak with me/);
});
