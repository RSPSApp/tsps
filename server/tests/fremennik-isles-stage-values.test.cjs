// Run after `yarn build`: node --test tests/fremennik-isles-stage-values.test.cjs
// The Fremennik Isles: the client is sent live's own stage values (varbit 3311, fris_quest) and the trolls still to kill
// (3312, fris_task), not the plugin's own stage numbers. Values: rsprox 243/970784 (not public), the whole quest; 100 is Quest Helper's.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const QuestRuntime = require("../plugins/quests/QuestRuntime");

const FRIS_QUEST = 3311;
const FRIS_TASK = 3312;
const SPOT = { x: 2320, y: 3800 };
let core;
let next = 9700;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const quest = () => QuestRuntime.questNamed("The Fremennik Isles");

function actor(t, stage) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("islestage" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(SPOT.x, SPOT.y, 0));
  p.needsPlacement = false;
  const sent = new Map();
  t.mock.method(p.getPacketSender(), "sendMessage", () => p.getPacketSender());
  t.mock.method(p.getPacketSender(), "sendVarbit", (id, value) => { sent.set(id, value); return p.getPacketSender(); });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
  });
  quest().setStage(p, stage);
  return { p, sent };
}

const LIVE = [[0, 0], [1, 5], [2, 10], [3, 30], [4, 50], [5, 55], [6, 60], [7, 90], [8, 110], [9, 140], [10, 160], [11, 200], [12, 210],
  [13, 230], [14, 260], [15, 270], [16, 280], [17, 290], [18, 300], [19, 310], [20, 325], [340, 340]];

test("every stage is sent as live's value, also at login", (t) => {
  for (const [stage, value] of LIVE) {
    const { p, sent } = actor(t, stage);
    assert.equal(sent.get(FRIS_QUEST), value, `stage ${stage}`);
    sent.clear();
    PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
    assert.equal(sent.get(FRIS_QUEST), value, `stage ${stage} at login`);
    assert.equal(quest().getStage(p), stage, "the saved stage stays the plugin's own");
  }
});

test("Slug's second mission: 230 before he is spoken to, 235 once he has given it", (t) => {
  const { p, sent } = actor(t, 13);
  const slug = new NPC(core.NpcIdentifiers.SLUG_HEMLIGSSEN, new core.Location(SPOT.x, SPOT.y, 0));
  slug.setRegistered(true);
  PM.emitNpcInteraction({ player: p, npc: slug, npcId: slug.getId(), clickType: 1, handled: false });
  assert.equal(sent.get(FRIS_QUEST), 235);
});

test("the Troll King's head: 325 while it is carried, 330 once Mawnis has it", (t) => {
  const { p, sent } = actor(t, 20);
  p.getInventory().adds(core.ItemIdentifiers.DECAPITATED_HEAD_3, 1);
  assert.equal(sent.get(FRIS_QUEST), 325);
  PM.emitCustomEvent("npc-dialogue:action", { player: p, npcId: 1878, stepId: "xq4Jp-", kind: "box", text: "", handled: false });
  assert.equal(sent.get(FRIS_QUEST), 330);
});

test("steps kept as attributes keep their value at login: the fight 310, the King dead 320, his head handed over 330", (t) => {
  for (const [stage, attribute, value, expected] of [
    [18, "cave-scene", 1, 310], [18, "troll-kills", 3, 310], [19, "king-slain", 1, 320], [20, "head-given", 1, 330],
  ]) {
    const { p, sent } = actor(t, stage);
    p.setAttribute("quest.the_fremennik_isles." + attribute, value);
    PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
    assert.equal(sent.get(FRIS_QUEST), expected, attribute);
  }
});

const ATTR = "quest.the_fremennik_isles.";
const SLUG = () => core.NpcIdentifiers.SLUG_HEMLIGSSEN;
const login = ({ p, sent }) => {
  sent.clear();
  PM.emitPlayerLogin({ player: p, username: p.getUsername(), isNewAccount: false });
  return sent.get(FRIS_TASK);
};
function talk({ p }) {
  const slug = new NPC(SLUG(), new core.Location(SPOT.x, SPOT.y, 0));
  slug.setRegistered(true);
  PM.emitNpcInteraction({ player: p, npc: slug, npcId: slug.getId(), clickType: 1, handled: false });
}
/** Goes past the lines before the menu and clicks the answer. */
function choose({ p }, text) {
  const dialogues = p.getDialogueManager();
  const pending = () => core.MultiChatboxPrompt.getPending(p);
  for (let i = 0; i < 12 && !pending() && dialogues.isActive(); i++) dialogues.advance();
  assert.ok(pending(), `a menu with ${text}`);
  const index = pending().options.indexOf(text);
  assert.ok(index >= 0, `${text} in ${JSON.stringify(pending().options)}`);
  PM.emitInterfaceActionClick({ player: p, groupId: 219, childId: 1, buttonId: (219 << 16) | 1, slot: index + 1, action: 1, handled: false });
}

test("the ores: 3 for mithril from the request until the first report, and nothing made up for coal or tin", (t) => {
  for (const [mining, value] of [[60, 3], [30, 0], [1, 0]]) {
    const f = actor(t, 2);
    f.p.getSkillManager().setMaxLevels(core.Skill.MINING, mining);
    assert.equal(f.sent.get(FRIS_TASK), 0);
    for (const stage of [3, 4, 5, 6]) {
      quest().setStage(f.p, stage);
      assert.equal(f.sent.get(FRIS_TASK), value, `Mining ${mining}, stage ${stage}`);
      assert.equal(login(f), value, `Mining ${mining}, stage ${stage} at login`);
    }
  }
});

test("the first report to Slug makes it 1, with the answer, until the tax bag", (t) => {
  const f = actor(t, 6);
  f.p.getSkillManager().setMaxLevels(core.Skill.MINING, 60);
  assert.equal(login(f), 3);
  talk(f);
  choose(f, "Yes I have.");
  assert.equal(f.sent.get(FRIS_TASK), 1);
  for (const stage of [7, 8, 9, 10]) {
    quest().setStage(f.p, stage);
    assert.equal(login(f), 1, `stage ${stage}`);
  }
  quest().setStage(f.p, 11);
  assert.equal(login(f), 0, "an empty bag");
});

test("the whole tax, 29, stays until the second report, then 1 until the cave", (t) => {
  const f = actor(t, 13);
  f.p.setAttribute(ATTR + "mission2", 3);
  assert.equal(login(f), 29);
  talk(f);
  choose(f, "Yes, I am.");
  assert.equal(f.sent.get(FRIS_TASK), 29, "the answer alone changes nothing");
  f.p.getDialogueManager().advance();
  assert.equal(f.sent.get(FRIS_TASK), 1, "Slug's warning does");
  for (const stage of [14, 15, 16, 17, 18]) {
    quest().setStage(f.p, stage);
    assert.equal(login(f), 1, `stage ${stage}`);
  }
  f.p.setAttribute(ATTR + "cave-scene", 1);
  assert.equal(login(f), 10, "with the militia");
});

test("the trolls still to kill count down from ten and end at none", (t) => {
  const { p, sent } = actor(t, 18);
  p.setAttribute(ATTR + "cave-scene", 1);
  const troll = new NPC(core.NpcIdentifiers.FRENZIED_ICE_TROLL_RUNT, new core.Location(SPOT.x, SPOT.y, 0));
  for (let left = 9; left >= 0; left--) {
    PM.emitNpcDeath({ killer: p, npc: troll, npcId: troll.getId() });
    assert.equal(sent.get(FRIS_TASK), left);
  }
  assert.equal(sent.get(FRIS_QUEST), 310);
});
