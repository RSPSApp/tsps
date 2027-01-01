// From server/: yarn build, then node --test tests/deadman-experience.test.cjs
//
// Permanent Deadman experience (Wiki Deadman Mode#Experience; Update:World 45 & PvP Changes): 20x at
// level 1 to 10x at level 50+ in protection, 10x to 5x outside it, 2x in most instances (POH
// Construction/Prayer and Tempoross excepted), Nigel's combat/Hitpoints toggles. The curve between the
// endpoints is linear: not in any source. Runs through the real plugin set and SkillManager.addExperience.
require("./helpers/with-hub-plugins.cjs")("interface/CustomCharacterSummary");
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
const Experience = require("../plugins/modes/deadman/Experience.DeadmanMode");
let House, Cove, core, nextIndex = 9800, rate;

before(async () => {
  PM.pluginConfigCache = { "DeadmanMode:enabled": true };
  // The Character Summary is opt-in per world; the shared combat-XP lock test needs its real button.
  const WorldDefinition = require("../dist/game/definition/WorldDefinition");
  const readConfig = WorldDefinition.readWorldConfig;
  WorldDefinition.readWorldConfig = (...args) => ({ ...readConfig(...args), plugins: { ...readConfig(...args)?.plugins, CustomCharacterSummary: true } });
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.ObjectDefinition.init();
  core.RegionManager.init();
  House = require("../plugins/skills/construction/Instance.Construction");
  Cove = require("../plugins/minigames/tempoross/Cove.Tempoross");
  rate = core.GameConstants.EXPERIENCE_MULTIPLIER;
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

function fixture(t, { protectedPlayer = true } = {}) {
  const packets = [];
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true,
    send: (packet) => { packets.push(packet); return true; }, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setProfile("deadman");
  player.setIndex(nextIndex++); player.setUsername(`dmmxp${nextIndex}`); player.setRegistered(true);
  player.needsPlacement = false;
  player.setLocation(new core.Location(3222, 3218));
  if (!protectedPlayer) player.setAttribute("deadman:protection-end-online", 0);
  const connection = new ClientConnection(channel); connection.player = player;
  t.after(() => { player.closeInterruptibleInterfaces(); player.setRegistered(false); core.TaskManager.cancelTasks(player.getIndex()); });
  return { player, connection };
}

/** What `addExperience(skill, 100)` adds, at a given real level. */
function gained(player, skill, level, base = 100) {
  player.getSkillManager().setCurrentLevel(skill, level, false);
  player.getSkillManager().setMaxLevel?.(skill, level);
  const skills = player.getSkillManager();
  const before = skills.getExperience(skill);
  skills.addExperience(skill, base);
  return Math.round((skills.getExperience(skill) - before) * 10) / 10;
}

function atLevel(player, skill, level) {
  player.getSkillManager().setExperiences(skill, core.SkillManager.getExperienceForLevel(level), false);
}

test("curve endpoints and midpoint (linear between the sourced endpoints)", () => {
  assert.equal(Experience.multiplierFor(1, true), 20);
  assert.equal(Experience.multiplierFor(50, true), 10);
  assert.equal(Experience.multiplierFor(99, true), 10);
  assert.equal(Experience.multiplierFor(1, false), 10);
  assert.equal(Experience.multiplierFor(50, false), 5);
  assert.equal(Experience.multiplierFor(99, false), 5);
  assert.equal(Experience.multiplierFor(25.5, true), 15);
});

test("protected: 20x at level 1, 10x at 50 and 99, through real addExperience", (t) => {
  const { player } = fixture(t);
  const skill = core.Skill.COOKING;
  assert.equal(gained(player, skill, 1), 100 * 20 * rate);
  atLevel(player, skill, 50);
  assert.equal(gained(player, skill, 50), 100 * 10 * rate);
  atLevel(player, skill, 99);
  assert.equal(gained(player, skill, 99), 100 * 10 * rate);
});

test("unprotected: 10x at level 1, 5x at 50+; a mid level is interpolated and keeps tenths", (t) => {
  const { player } = fixture(t, { protectedPlayer: false });
  const skill = core.Skill.MINING;
  assert.equal(gained(player, skill, 1), 100 * 10 * rate);
  atLevel(player, skill, 50);
  assert.equal(gained(player, skill, 50), 100 * 5 * rate);
  atLevel(player, skill, 26);
  // getExperience reports whole points; the tenths live in the stored total.
  assert.equal(gained(player, skill, 26), Math.floor(100 * (10 - (5 * 25) / 49) * rate * 10 + 1e-6) / 10 | 0);
});

test("a quest/lamp style gain (addExperiences, rates on) takes the curve; multipliers=false does not", (t) => {
  const { player } = fixture(t);
  const skills = player.getSkillManager();
  const before = skills.getExperience(core.Skill.MAGIC);
  skills.addExperiences(core.Skill.MAGIC, 500);
  assert.equal(skills.getExperience(core.Skill.MAGIC) - before, 500 * 20 * rate);
  skills.addExperience(core.Skill.FARMING, 7, false);
  assert.equal(skills.getExperience(core.Skill.FARMING), 7);
});

test("an instance caps the multiplier at 2x; the house keeps it for Construction and Prayer only; Tempoross keeps it all", (t) => {
  const { player } = fixture(t);
  const instance = Object.create(core.PrivateArea.prototype);
  instance.countsAsMainWorld = () => false;
  player.getPrivateArea = () => instance;
  assert.equal(gained(player, core.Skill.SLAYER, 1), 100 * 2 * rate, "level-1 20x capped to 2x");

  const house = Object.create(House.PlayerHouseInstance.prototype);
  house.countsAsMainWorld = () => false;
  player.getPrivateArea = () => house;
  assert.equal(gained(player, core.Skill.CONSTRUCTION, 1), 100 * 20 * rate);
  assert.equal(gained(player, core.Skill.PRAYER, 1), 100 * 20 * rate);
  assert.equal(gained(player, core.Skill.COOKING, 1), 100 * 2 * rate, "house cooking is capped");

  const cove = Object.create(Cove.areaClass().prototype);
  cove.countsAsMainWorld = () => false;
  player.getPrivateArea = () => cove;
  assert.equal(gained(player, core.Skill.FISHING, 1), 100 * 20 * rate);

  // A cap never raises a rate already below 2x... and a deck that counts as the main world is no instance.
  const deck = Object.create(core.PrivateArea.prototype);
  deck.countsAsMainWorld = () => true;
  player.getPrivateArea = () => deck;
  assert.equal(gained(player, core.Skill.HERBLORE, 1), 100 * 20 * rate);
});

test("a non-Deadman profile gets no experience (fails closed)", (t) => {
  const { player } = fixture(t);
  player.setProfile("main");
  const before = player.getSkillManager().getExperience(core.Skill.COOKING);
  player.getSkillManager().addExperience(core.Skill.COOKING, 10);
  assert.equal(player.getSkillManager().getExperience(core.Skill.COOKING), before);
});

// ---- Nigel, through the real transcript dialogue ----
async function resume(f, choice) {
  const group = f.player.getPacketSender().getChatboxGroupId();
  const widgetId = choice == null ? (group << 16) | ([231, 217].includes(group) ? 5 : 0) : core.OptionDialogue.OPTIONS_WIDGET_ID;
  await f.connection.dispatch([{ type: "dialogue_continue", widgetId, childIndex: choice ?? -1 }]);
  f.connection.processTurnPackets();
}
const options = (f) => core.MultiChatboxPrompt.getPending(f.player)?.options ?? [];
async function choose(f, text) {
  const index = options(f).indexOf(text);
  assert.ok(index >= 0, `menu offers "${text}" (got ${JSON.stringify(options(f))})`);
  await resume(f, index + 1);
}
async function readLines(f) {
  const lines = [];
  for (let i = 0; i < 15 && f.player.getDialogueManager().getCurrent() && !options(f).length; i++) {
    lines.push(f.player.getDialogueManager().getCurrent().getText?.());
    await resume(f);
  }
  return lines;
}
async function talkToNigel(f) {
  const npcId = 8390;
  const npc = core.NPC.create(npcId, new core.Location(3222, 3218));
  PM.emitNpcInteraction({ player: f.player, npc, npcId, action: "Talk-to", clickType: 1, handled: false });
  await readLines(f);
  await choose(f, "Could you stop me from gaining XP?");
}

test("Nigel disables and re-enables combat experience; Hitpoints separately", async (t) => {
  const f = fixture(t);
  const xp = (skill) => gained(f.player, skill, 1, 10);
  assert.ok(xp(core.Skill.ATTACK) > 0);

  await talkToNigel(f);
  await choose(f, "Combat experience.");
  assert.ok((await readLines(f)).includes("Yes, I can help with that."));
  await choose(f, "Yes.");
  assert.ok((await readLines(f)).includes("You will no longer gain combat experience. Talk to me again if you change your mind."));
  assert.equal(xp(core.Skill.ATTACK), 0);
  // The toggle survives a save: it is a persisted attribute (a relog keeps it).
  const { PlayerSave } = require("../dist/game/entity/impl/player/persistence/PlayerSave");
  assert.equal(Experience.COMBAT_XP_LOCKED_ATTRIBUTE, "skills:combat-xp-locked"); // shared with the Character Summary button
  assert.equal(PlayerSave.fromPlayer(f.player).attributes[Experience.COMBAT_XP_LOCKED_ATTRIBUTE], true);
  assert.equal(xp(core.Skill.HITPOINTS), 0, "Hitpoints is a combat skill");
  assert.ok(xp(core.Skill.COOKING) > 0, "skilling is untouched");

  await talkToNigel(f);
  await choose(f, "Combat experience.");
  assert.ok((await readLines(f)).includes("I've already stopped you from gaining combat experience, do you want to gain it again?"));
  await choose(f, "Yes.");
  await readLines(f);
  assert.ok(xp(core.Skill.ATTACK) > 0);
  assert.ok(xp(core.Skill.HITPOINTS) > 0);

  await talkToNigel(f);
  await choose(f, "Hitpoints experience.");
  await readLines(f);
  await choose(f, "Yes.");
  await readLines(f);
  assert.equal(xp(core.Skill.HITPOINTS), 0);
  assert.ok(xp(core.Skill.ATTACK) > 0, "only Hitpoints is off");

  // "No." changes nothing.
  await talkToNigel(f);
  await choose(f, "Combat experience.");
  await readLines(f);
  await choose(f, "No.");
  await readLines(f);
  assert.ok(xp(core.Skill.ATTACK) > 0);
});

test("a Deadman chest by a bank shows, and its Toggle XP turns combat or Hitpoints experience off and on", async (t) => {
  // Ardougne's south bank: a chair on an ordinary world, the chest with bank_chest_access 1 (rsprox 241/911399 tick 0).
  const CHEST = 27273, TILE = [2653, 3287], ACCESS = 13677;
  const f = fixture(t);
  const said = [], send = f.player.sendMessage.bind(f.player);
  f.player.sendMessage = (text, ...rest) => { said.push(text); return send(text, ...rest); };
  core.RegionManager.loadMapFiles(...TILE);
  const beside = [[0, 1], [0, -1], [1, 0], [-1, 0]].map(([dx, dy]) => new core.Location(TILE[0] + dx, TILE[1] + dy))
    .find((at) => !core.RegionManager.blocked(at, null));
  f.player.setLocation(beside);
  PM.emitPlayerLogin({ player: f.player, username: f.player.getUsername() });
  assert.equal(f.player.getPacketSender().getVarbit(ACCESS), 1);
  const toggle = async (kind, answer) => {
    await f.connection.dispatch([{ type: "object_option", id: CHEST, x: TILE[0], y: TILE[1], clickType: 2 }]);
    for (let i = 0; i < 30 && !options(f).length; i++) {
      core.TaskManager.process();
      f.connection.processTurnPackets();
      f.player.getMovementQueue().process();
      core.TaskManager.processWalkTo(f.player.getIndex());
    }
    await choose(f, kind);
    await choose(f, answer);
  };
  const xp = (skill) => gained(f.player, skill, 1, 10);
  // The left click, "Open" (Wiki, Deadman chest): refused in Deadman, and nothing for any other character.
  const REFUSAL = "You can't open this chest in Deadman.";
  const open = async () => {
    await f.connection.dispatch([{ type: "object_option", id: CHEST, x: TILE[0], y: TILE[1], clickType: 1 }]);
    for (let i = 0; i < 30; i++) {
      core.TaskManager.process();
      f.connection.processTurnPackets();
      f.player.getMovementQueue().process();
      core.TaskManager.processWalkTo(f.player.getIndex());
    }
  };
  await open();
  assert.equal(said.filter((text) => text === REFUSAL).length, 1);
  const profile = t.mock.method(f.player, "getProfile", () => "main");
  await open();
  profile.mock.restore();
  assert.equal(said.filter((text) => text === REFUSAL).length, 1);
  await toggle("Combat experience.", "No.");
  assert.ok(xp(core.Skill.ATTACK) > 0);
  await toggle("Combat experience.", "Yes.");
  assert.equal(said.at(-1), "You will no longer gain combat experience.");
  assert.equal(xp(core.Skill.ATTACK), 0);
  await toggle("Combat experience.", "Yes.");
  assert.equal(said.at(-1), "You will now gain combat experience again.");
  assert.ok(xp(core.Skill.ATTACK) > 0);
  await toggle("Hitpoints experience.", "Yes.");
  assert.equal(xp(core.Skill.HITPOINTS), 0);
  assert.ok(xp(core.Skill.ATTACK) > 0);
});

test("Nigel and the Character Summary's Combat XP button share one lock", async (t) => {
  const Layout = require("../plugins/interface/sidejournaldefaults/Layout.SideJournalDefaults");
  const f = fixture(t);
  const xp = (skill) => gained(f.player, skill, 1, 10);
  const press = () => {
    const buttonId = Layout.uid(Layout.COMPONENT.XP);
    return PM.emitInterfaceActionClick({ player: f.player, buttonId, groupId: Layout.GROUP_ID, childId: Layout.COMPONENT.XP, componentId: Layout.COMPONENT.XP, action: 1, opId: 1, handled: false });
  };
  PM.emitCustomEvent("side-journal:mounted", { player: f.player, groupId: Layout.GROUP_ID });

  // Summary turns it off: gain stops and Nigel offers to enable.
  press();
  assert.equal(f.player.getAttribute(Experience.COMBAT_XP_LOCKED_ATTRIBUTE), true);
  assert.equal(xp(core.Skill.ATTACK), 0);
  await talkToNigel(f);
  await choose(f, "Combat experience.");
  assert.ok((await readLines(f)).includes("I've already stopped you from gaining combat experience, do you want to gain it again?"));
  await choose(f, "Yes.");
  await readLines(f);
  assert.equal(f.player.getAttribute(Experience.COMBAT_XP_LOCKED_ATTRIBUTE), false);
  assert.ok(xp(core.Skill.ATTACK) > 0);

  // Nigel turns it off: one summary press turns it back on.
  await talkToNigel(f);
  await choose(f, "Combat experience.");
  await readLines(f);
  await choose(f, "Yes.");
  await readLines(f);
  assert.equal(xp(core.Skill.ATTACK), 0);
  press();
  assert.equal(f.player.getAttribute(Experience.COMBAT_XP_LOCKED_ATTRIBUTE), false);
  assert.ok(xp(core.Skill.ATTACK) > 0);
});

test("flag off: the Deadman experience plugin registers nothing", () => {
  const calls = [];
  const api = new Proxy({ getPluginConfig: (_key, fallback) => fallback }, {
    get: (target, name) => name in target ? target[name] : (...args) => { calls.push(String(name)); },
  });
  require("../plugins/modes/deadman/Experience.DeadmanMode")(api);
  assert.deepEqual(calls, []);
});
