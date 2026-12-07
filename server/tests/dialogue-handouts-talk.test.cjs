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
let core, codec, nextIndex = 9760;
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
  player.setIndex(nextIndex++); player.setUsername(`handouts${nextIndex}`); player.setRegistered(true);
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

async function talk(f, npcId, location) {
  const npc = core.NPC.create(npcId, location);
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  return readLines(f);
}

/** Answers each menu with the first option that matches, reading lines between them. */
async function converse(f, picks) {
  const lines = [];
  for (const pick of picks) {
    lines.push(...(await readLines(f)));
    const option = options(f).find((text) => pick.test(text));
    assert.ok(option, `menu offers ${pick} (got ${JSON.stringify(options(f))})`);
    await choose(f, option);
  }
  lines.push(...(await readLines(f)));
  return lines;
}

test("an Edgeville monk heals a hurt player who asks", async (t) => {
  const f = fixture(t);
  const skills = f.player.getSkillManager();
  skills.setMaxLevel(core.Skill.HITPOINTS, 50, false);
  skills.setCurrentLevel(core.Skill.HITPOINTS, 10, false);
  f.player.setLocation(new core.Location(3052, 3490));
  const lines = await talk(f, 2579, new core.Location(3053, 3490));
  lines.push(...(await converse(f, [/heal/i])));
  // Wiki: 2 + 20% of Hitpoints.
  assert.equal(skills.getCurrentLevel(core.Skill.HITPOINTS), 22, JSON.stringify(lines));
});

test("the Jolly Boar Inn bartender takes 2 coins for a beer, and refuses without them", async (t) => {
  const I = core.ItemIdentifiers;
  for (const coins of [5, 1]) {
    const f = fixture(t), inventory = f.player.getInventory();
    inventory.setItem(0, new core.Item(I.COINS, coins));
    f.player.setLocation(new core.Location(3279, 3488));
    const lines = await talk(f, 1310, new core.Location(3280, 3488));
    lines.push(...(await converse(f, [/beer/i])));
    assert.equal(inventory.getAmount(I.BEER), coins >= 2 ? 1 : 0, `${coins} coins: ${JSON.stringify(lines)}`);
    assert.equal(inventory.getAmount(I.COINS), coins >= 2 ? coins - 2 : coins);
  }
});
