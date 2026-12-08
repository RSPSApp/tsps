const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
const JsonPersistence = require("../plugins/persistence/JsonPlayerPersistence.plugin.js");
let core, codec, nextIndex = 9780;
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

function fixture(t) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: packet => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(nextIndex++); player.setUsername(`charles${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3170, 3176));
  const connection = new ClientConnection(channel); connection.player = player;
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection, packets };
}

async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}

function options(f) {
  return core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
}

async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
}

/** Continues until the next menu or the end, returning the lines shown. */
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 15 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}

const SPYGLASS = 31803;
const forms = [];
const OBJECT_BOX = 193;

/** Talk-to Charles; continues through the lines, noting each chatbox group, until the menu. */
async function talk(f) {
  const npc = core.NPC.create(15151, new core.Location(3061, 2984));
  // The id a real click sends: the form this player sees (288 unmet, 1554 once varbit 19571 is set).
  const npcId = npc.getContentId(f.player);
  forms.push(npcId);
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  const lines = [], groups = [];
  for (let i = 0; i < 30 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    groups.push(f.player.getPacketSender().getChatboxGroupId());
    await resume(f);
  }
  return { lines, groups };
}

test("Chartin' Charles hands a spyglass over once, in an item box, and greets later talks with his later dialogue", async (t) => {
  const f = fixture(t);
  f.player.setLocation(new core.Location(3060, 2984));
  const first = await talk(f);
  assert.equal(f.player.getInventory().getAmount(SPYGLASS), 1, JSON.stringify(first.lines));
  assert.ok(first.groups.includes(OBJECT_BOX), `the hand-out is an item box: ${JSON.stringify(first.groups)}`);
  assert.equal(f.player.getAttribute("sailing-charting:tutor-met"), true, "met him");
  f.player.closeInterruptibleInterfaces();

  // Banked (or lost) in between: talking again gives no second one.
  f.player.getInventory().deleteNumber(SPYGLASS, 1);
  assert.equal(f.player.getInventory().getAmount(SPYGLASS), 0);
  const later = await talk(f);
  assert.equal(f.player.getInventory().getAmount(SPYGLASS), 0, JSON.stringify(later.lines));
  assert.ok(later.lines.includes("Good day!"), `his later greeting: ${JSON.stringify(later.lines)}`);
  assert.deepEqual(forms, [288, 1554], "clicked as his unmet form, then his met form");
});
