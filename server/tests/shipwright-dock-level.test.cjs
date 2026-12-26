// Run after `yarn build`: node --test tests/shipwright-dock-level.test.cjs
// Talk-to a shipwright: "If the player's Sailing level is too low:" is answered by the level of their dock (boosts count),
// and at Corsair Cove and Rellekka by the quest their refusal also names.
// Real engine: every plugin loaded, a real Player, native npc_option and dialogue_continue packets.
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
  core.RegionManager.init(); core.RegionManager.loadMapFiles(TILE.x, TILE.y);
  PM.createApi("ShipwrightDockLevelTest").onCustomEvent("omnishop:open", ({ player }) => shopsOpened.push(player));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** Every shipwright stands here for the test (Sophie's tile): the dialogue and its dock go by the NPC, not the tile. */
const TILE = { x: 2805, y: 3428 };
/** The shipwrights whose transcript has the condition, with the level and quest their refusal names. */
const DOCKS = [
  { who: "SALLY", level: 10 },
  { who: "SOPHIE", level: 20 },
  { who: "SPENCER", level: 15 },
  { who: "STEVE", level: 25 },
  { who: "SARAH", level: 30 },
  { who: "SENNIA", level: 38 },
  { who: "SORAYA", level: 40, quest: "the_corsair_curse" },
  { who: "SILAS", level: 46 },
  { who: "SIGRUN", level: 62, quest: "fremennik_trials" },
  { who: "SILRIEN", level: 70 },
];

function actor(t, name, { who = "SOPHIE", level, current = level, quests = [] }) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setUsername(name); p.setLongUsername(core.Misc.stringToLongBigInt(name)); p.setAttribute("bot-skip-persistence", true);
  assert.equal(core.World.getPlayers().add(p), true);
  const beside = [[0, -1], [1, 0], [-1, 0], [0, 1]].map(([dx, dy]) => new core.Location(TILE.x + dx, TILE.y + dy, 0))
    .find((tile) => !core.RegionManager.blocked(tile, null));
  assert.ok(beside, "a free tile beside the shipwright");
  p.moveTo(beside); p.setNeedsPlacement(false);
  const c = new ClientConnection(channel); c.player = p;
  p.getSession().setPlayer(p); p.getSession().setTurnPacketProcessor(() => c.processTurnPackets());
  for (const key of ["pandemonium", ...quests]) {
    const quest = QuestRuntime.getRegisteredQuests().find((entry) => entry.key === key);
    quest.setStage(p, quest.completionValue);
  }
  p.getSkillManager().setMaxLevel(core.Skill.SAILING, level).setCurrentLevel(core.Skill.SAILING, current, false);
  if (!p.getSailing().boats.length) core.Sailing.giveBoat(p, "raft", "port_sarim");
  const npc = core.NPC.create(core.NpcIdentifiers[`SHIPWRIGHT_${who}`], new core.Location(TILE.x, TILE.y, 0));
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

const REFUSED = "I'm afraid I can't help you with that as you don't have permission to use the docks here.";
const SERVICES = { 1: "I'd like to buy a new boat.", 2: "I'd like to customise a boat.", 3: "I'd like to recover a boat." };

/** Every line said from Talk-to on, the services menu answered with `choice`. */
async function talk(f, choice) {
  await option(f, "Talk-to");
  const said = [];
  for (let i = 0; i < 12; i++) {
    const current = f.p.getDialogueManager().getCurrent();
    if (core.MultiChatboxPrompt.getPending(f.p) || current instanceof core.OptionDialogue) {
      await f.c.dispatch([{ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: choice }]);
      f.c.processTurnPackets();
      continue;
    }
    if (!current) break;
    said.push(text(f));
    await next(f);
  }
  for (let i = 0; i < 3; i++) core.World.process();
  return said;
}

async function served(f, choice, expected, note) {
  const said = await talk(f, choice);
  assert.equal(said.includes(REFUSED), !expected, `${note}: ${JSON.stringify(said)}`);
  const opened = choice === 1 ? shopsOpened.includes(f.p) : f.p.getPacketSender().hasInterruptibleInterface();
  assert.equal(opened, expected, `${note}: its screen`);
}

for (const choice of [1, 2, 3]) {
  test(`"${SERVICES[choice]}" at Catherby is refused at Sailing 19 and served at 20`, async (t) => {
    for (const level of [19, 20]) {
      await served(actor(t, `sophie${choice}${level}`, { level }), choice, level >= 20, `level ${level}`);
    }
  });
}

for (const { who, level, quest } of DOCKS) {
  test(`Shipwright ${who} refuses below Sailing ${level}${quest ? ` or without ${quest}` : ""}`, async (t) => {
    const quests = quest ? [quest] : [];
    const name = who.toLowerCase();
    await served(actor(t, `low${name}`, { who, level: level - 1, quests }), 1, false, `level ${level - 1}`);
    await served(actor(t, `ok${name}`, { who, level, quests }), 1, true, `level ${level}`);
    if (quest) await served(actor(t, `noq${name}`, { who, level: 99 }), 1, false, `level 99 without ${quest}`);
  });
}

test("a boost meets a port's level and a drain loses it", async (t) => {
  await served(actor(t, "boosted", { level: 19, current: 20 }), 1, true, "boosted 19 to 20");
  await served(actor(t, "drained", { level: 20, current: 19 }), 1, false, "drained 20 to 19");
});
