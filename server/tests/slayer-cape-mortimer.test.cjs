// Run after `yarn build`: node --test tests/slayer-cape-mortimer.test.cjs
// Mortimer with every plugin registered: Fallen From Grace keeps its two quest
// conversations, and after the quest his cape branch plays before ordinary talk.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { test, before, after } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";
const helperDir = require("./helpers/isolated-plugin-runtime.cjs")("slayer-cape-mortimer");
process.env.TSPS_CLANS_FILE = path.join(helperDir, "clans.json");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { getRegisteredQuests } = require("../plugins/quests/QuestRuntime");
const Choice = require("../plugins/skills/slayer/Choice.Slayer");

const CAPE_LINE = "Your cape attests that you are experienced enough to be taught by me. I will overlook your lack of experience in combat.";
const GREETING = "Well, well, well. You're back again.";
const MORTIMER = 16175;

let core, ffg;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
  ffg = getRegisteredQuests().find(q => q.key === "fallen_from_grace");
  assert.ok(ffg, "Fallen From Grace is registered");
});
after(() => PM.emitServerShutdown({}));

let next = 9970;
async function actor() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername("mortimer" + next);
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3240, 3199, 0));
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  const connection = new ClientConnection(channel);
  connection.player = player;
  player.getSession().setPlayer(player);
  const sender = player.getPacketSender(), manager = player.getDialogueManager(), said = [];
  const send = async (packet) => {
    await connection.dispatch([packet]);
    for (let i = 0; i < 2; i++) { core.TaskManager.process(); connection.processTurnPackets(); }
  };
  async function menu() {
    for (let i = 0; i < 40; i++) {
      const pending = core.MultiChatboxPrompt.getPending(player);
      if (pending) return pending.options;
      if (!manager.isActive()) return null;
      const text = manager.getCurrent()?.getText?.()?.replace(/<br>/g, " ");
      if (text && said.at(-1) !== text) said.push(text);
      const group = sender.getChatboxGroupId();
      const box = group === 193;
      await send({ type: "dialogue_continue", widgetId: (group << 16) | (box ? 0 : group === 229 ? 4 : 5), childIndex: box ? 0 : -1 });
    }
    return assert.fail(`still talking: ${said.slice(-4).join(" | ")}`);
  }
  const npc = PM.spawnNpc({ id: MORTIMER, x: 3239, y: 3199, z: 0, wanderRadius: 0 }, "SlayerCapeMortimerTest");
  return {
    player, npc, said,
    async talk() {
      assert.equal(PM.emitNpcInteraction({ player, npc, npcId: MORTIMER, clickType: 1, handled: false }), true);
      return menu();
    },
    async choose(option) {
      const options = await menu();
      assert.ok(options?.includes(option), `${option} in ${JSON.stringify(options)}`);
      await send({ type: "dialogue_continue", widgetId: core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: options.indexOf(option) + 1 });
      return menu();
    },
    lowCombatCape() {
      for (const skill of core.Skill.values()) {
        const level = skill === core.Skill.SLAYER ? 99 : 1;
        player.getSkillManager().setMaxLevels(skill, level, false);
        player.getSkillManager().setCurrentLevels(skill, level, false);
      }
      const capeId = core.CacheDefinitions.getObjId("skillcape_slayer");
      player.getEquipment().set(core.Equipment.CAPE_SLOT, new core.Item(capeId, 1));
    },
    close() {
      try { manager.reset(); } catch {}
      player.setRegistered(false);
      core.World.getPlayers().remove(player);
      try { core.TaskManager.cancelTasks(player); } catch {}
      try { core.World.getRemoveNPCQueue().push(npc); } catch {}
    },
  };
}

test("post-quest Mortimer: cape branch before ordinary talk, then the task choice", async () => {
  const a = await actor();
  try {
    ffg.setStage(a.player, 20);
    a.lowCombatCape();
    const options = await a.talk();
    assert.equal(a.said[0], CAPE_LINE);
    assert.ok(options?.includes("I need another assignment."), `menu: ${JSON.stringify(options)}`);
    await a.choose("I need another assignment.");
    assert.ok(Choice.pending(a.player), "Mortimer's task choice opens");
  } finally { a.close(); }
});

test("post-quest Mortimer without the cape keeps the ordinary greeting", async () => {
  const a = await actor();
  try {
    ffg.setStage(a.player, 20);
    await a.talk();
    assert.equal(a.said[0], GREETING);
  } finally { a.close(); }
});

test("during Fallen From Grace the troll conversation still wins over the cape branch", async () => {
  const a = await actor();
  try {
    ffg.setStage(a.player, 11); // STAGE_TROLLS, trolls not killed
    a.player.setAttribute("quest.fallen_from_grace.flags", []);
    a.lowCombatCape();
    await a.talk();
    assert.notEqual(a.said[0], CAPE_LINE);
    const dump = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/definitions/npc-dialogues.json"), "utf8"));
    const variant = dump["Fallen From Grace"]?.variants?.["the-way-under-ardeaglais-talking-to-mortimer-before-killing-the-trolls"] ?? [];
    const first = variant.find(s => typeof s.npc === "string")?.npc;
    if (first) assert.equal(a.said[0], first);
  } finally { a.close(); }
});
