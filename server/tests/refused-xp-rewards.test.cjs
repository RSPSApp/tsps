// Run after `yarn build`: node --test tests/refused-xp-rewards.test.cjs
// Issue 7941: SkillManager.canGainExperience answers what addExperience would do (a plugin gate, ::lockxp, the
// cap), and a Temple Trekking tome is kept, with the lamps' message, when its experience can't land.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { SkillManager } = require("../dist/game/content/skill/SkillManager");
const Common = require("../plugins/minigames/templetrekking/Common.TempleTrekking");
const { attachRewards } = require("../plugins/minigames/templetrekking/Rewards.TempleTrekking");

const GATED = "test:xp-gated";
const FISHING_TOME_1 = 7779;
let core;
const actions = new Map();
let nextIndex = 7941;

before(async () => {
  await CachePipeline.initialize();
  core = PluginManager.getCoreApi();
  Common.init({ core, onServerStartup() {} });
  attachRewards({ onItemAction: (name, handlers) => actions.set(name, handlers), onInterfaceActionClick() {}, onCustomEvent() {} });
  PluginManager.createApi("RefusedXpRewardsTest").onCanGainExperience((event) => {
    if (event.player.getAttribute(GATED) === true) event.allow = false;
  });
});

function player() {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(nextIndex++);
  p.setUsername(`xpreward${p.getIndex()}`);
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const messages = [];
  p.sendMessage = (text) => messages.push(text);
  return { p, messages };
}

test("canGainExperience refuses under a plugin gate, ::lockxp and the cap, as addExperience would", () => {
  const { p } = player();
  const skills = p.getSkillManager();
  const { FISHING } = core.Skill;
  assert.equal(skills.canGainExperience(FISHING, 100), true);
  assert.equal(skills.canGainExperience(FISHING, 0), false, "nothing to add");
  p.setAttribute(GATED, true);
  assert.equal(skills.canGainExperience(FISHING, 100), false, "a plugin's gate");
  p.setAttribute(GATED, false);
  p.setAttribute(SkillManager.XP_LOCKED_ATTRIBUTE, true);
  assert.equal(skills.canGainExperience(FISHING, 100), false, "::lockxp");
  p.setAttribute(SkillManager.XP_LOCKED_ATTRIBUTE, false);
  skills.setExperience(FISHING, SkillManager.MAX_EXPERIENCE);
  assert.equal(skills.canGainExperience(FISHING, 100), false, "the cap");
});

test("a Temple Trekking tome stays when its experience can't land, and is read when it can", () => {
  const read = actions.get("Fishing tome")?.Read;
  assert.equal(typeof read, "function");
  const { p, messages } = player();
  p.getInventory().add(new core.Item(FISHING_TOME_1, 1));
  p.setAttribute(SkillManager.XP_LOCKED_ATTRIBUTE, true);
  assert.equal(read({ player: p, itemId: FISHING_TOME_1, slot: 0 }), true);
  assert.equal(p.getInventory().getAmount(FISHING_TOME_1), 1, "the tome is kept");
  assert.deepEqual(messages, ["You cannot gain experience in that skill right now."]);

  p.setAttribute(SkillManager.XP_LOCKED_ATTRIBUTE, false);
  const before = p.getSkillManager().getExperience(core.Skill.FISHING);
  read({ player: p, itemId: FISHING_TOME_1, slot: 0 });
  assert.equal(p.getInventory().getAmount(FISHING_TOME_1), 0);
  assert.ok(p.getSkillManager().getExperience(core.Skill.FISHING) > before);
});

test("Duradel's notes stay when their Slayer XP can't land, but still unlock at the Slayer cap", () => {
  const NOTES = 29596;
  const READ = "while-guthix-sleeps:duradel-notes-read";
  let readNotes;
  require("../plugins/quests/wgs/Rewards.WhileGuthixSleeps")({
    api: new Proxy({ core, onItemAction: (handler) => { if (typeof handler === "function") readNotes = handler; } },
      { get: (target, key) => (key in target ? target[key] : () => {}) }),
    stage: () => 900, held: (p, id) => p.getInventory().getAmount(id) > 0, give() {},
    val: (p, key) => p.getAttribute(key), play() {}, ATTRIBUTES: [],
  });
  const { p, messages } = player();
  p.getInventory().add(new core.Item(NOTES, 1));
  p.setAttribute(SkillManager.XP_LOCKED_ATTRIBUTE, true);
  readNotes({ player: p, itemId: NOTES, option: "Read" });
  assert.equal(p.getInventory().getAmount(NOTES), 1, "the notes are kept");
  assert.notEqual(p.getAttribute(READ), 1);
  assert.deepEqual(messages, ["You cannot gain experience in that skill right now."]);

  p.getSkillManager().setExperience(core.Skill.SLAYER, SkillManager.MAX_EXPERIENCE);
  readNotes({ player: p, itemId: NOTES, option: "Read" });
  assert.equal(p.getInventory().getAmount(NOTES), 1, "at the cap they are read for the unlock, and kept");
  assert.equal(p.getAttribute(READ), 1);
});
