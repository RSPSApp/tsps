// Run after `yarn build`: node --test tests/moons-of-peril-eyatlalli-voice.test.cjs
// Moons of Peril (post-quest boss trio): after a Moon is subdued and the player lands
// at a camp, Eyatlalli's voice lines arrive two ticks later — her echo line, then that
// Moon's "sufficiently distracted" line, or the return-to-me line when all three are
// down (Wiki: Transcript:Eyatlalli). During the quest the
// quest plugin sends its own wording; after it, the boss plugin must send the post-quest one. Real engine: every plugin
// loaded, a real Player in a real arena fight.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NpcDefinitionLoader } = require("../dist/game/definition/loader/impl/NpcDefinitionLoader");
const runtime = require("../plugins/quests/QuestRuntime");

let core, Cycle, Common, Kill, Fight, index = 9100;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  new NpcDefinitionLoader().load();
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  Cycle = require("../plugins/bosses/moonsofperil/Cycle.MoonsOfPeril");
  Common = require("../plugins/bosses/moonsofperil/Common.MoonsOfPeril");
  Kill = require("../plugins/bosses/moonsofperil/Kill.MoonsOfPeril");
  ({ Fight } = require("../plugins/bosses/moonsofperil/Fight.MoonsOfPeril"));
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const VOICE = "Eyatlalli's voice echoes through the surrounding earth...";
const SAYS = {
  blood: "Thank you, iknil. The Blood Moon of Peril is sufficiently distracted. You should now proceed on to the next one.",
  eclipse: "Thank you, iknil. The Eclipse Moon of Peril is sufficiently distracted. You should now proceed on to the next one.",
  done: "Thank you, iknil. The Moons are sufficiently distracted. Return to me for your reward.",
};

function enter(t, moon, alreadyDead = []) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(index++); player.setUsername("voice" + player.getIndex()); player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(Common.tileAt(moon, [0, -2]));
  const quest = runtime.getRegisteredQuests().find((entry) => entry.key === "perilous_moons");
  quest.setStage(player, 36); // complete: the quest plugin no longer sends these lines
  for (const other of alreadyDead) Common.setDead(player, other, true);
  const typed = [];
  const sender = player.getPacketSender();
  const original = sender.sendTypedMessage.bind(sender);
  t.mock.method(sender, "sendTypedMessage", (type, text, ...rest) => { typed.push([type, text, ...rest]); return original(type, text, ...rest); });
  const arena = Cycle.arenaOf(moon);
  t.mock.method(arena, "process", () => {});
  const fight = new Fight(arena, player);
  arena.fights.set(player, fight);
  t.after(() => { fight.stopSpecial(); arena.fights.delete(player); arena.setHidden(false); player.setRegistered(false); });
  return { player, fight, typed };
}

function subdue(fight, typed) {
  Kill.kill(fight);
  for (let i = 0; i < 30; i++) core.TaskManager.process();
  return typed.filter(([, text]) => text === VOICE || String(text).startsWith("Thank you, iknil.")).map(([, text]) => text);
}

test("post-quest, the first Moon down brings Eyatlalli's voice and that Moon's line", (t) => {
  const { fight, typed } = enter(t, "blood");
  assert.deepEqual(subdue(fight, typed), [VOICE, SAYS.blood]);
});

test("post-quest, the last Moon down brings the return-to-me line", (t) => {
  const { fight, typed } = enter(t, "eclipse", ["blood", "blue"]);
  const lines = subdue(fight, typed);
  assert.deepEqual(lines, [VOICE, SAYS.done]);
});

test("post-quest, an Eclipse Moon down midway names The Eclipse Moon", (t) => {
  const { fight, typed } = enter(t, "eclipse", ["blood"]);
  assert.deepEqual(subdue(fight, typed), [VOICE, SAYS.eclipse]);
});
