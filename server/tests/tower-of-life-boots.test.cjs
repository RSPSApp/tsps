// Run after `yarn build`: node --test tests/tower-of-life-boots.test.cjs
// Tower of Life: pickpocketing 'No fingers' for the builder's boots (TowerOfLife.Quest.js swaps the boots into the
// Thieving plugin's builder pickpocket). Real engine: every plugin loaded, a real Player and NPC, the Pickpocket option
// through PluginManager's NPC interaction dispatch, tick by tick. No client ran.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { CacheDefinitions } = require("../dist/game/cache/CacheDefinitions");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");
const { PlayerSession } = require("../dist/net/PlayerSession");

const SANDWICH = 6962;
const BOOTS = 10865;
const GLOVES_OF_SILENCE = 10075;
const STAGE = "quest.tower_of_life.stage";
const SCALE = "quest.tower_of_life.stage-scale";
const FLAGS = "quest.tower_of_life.flags";
/** tol_nofingers_asked and the boots' journal flag, kept in the quest's flags. */
const ASKED = 1 << 9;
const BOOTS_FLAG = 1 << 3;
const TILE = [2645, 3224, 0];
const ATTEMPT = "You attempt to pick the man's pocket.";
const BECKON = "Try the beckon emote while wearing an item of builders' clothing!";

let core;
let next = 9800;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/**
 * A player beside 'No fingers' at Tower of Life `stage`, with `flags` set. `log` collects, per tick, the chat lines
 * (spam marked `spam:`), the NPC's line and animation, the player's animations, sounds and hits.
 */
function actor(t, stage, flags = 0) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("bootqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setAttribute(SCALE, 1);
  p.setAttribute(STAGE, stage);
  p.setAttribute(FLAGS, flags);
  p.setLocation(new core.Location(TILE[0], TILE[1] + 1, TILE[2]));
  p.needsPlacement = false;
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const f = { p, log: [], clock: 0 };
  const note = (entry) => f.log.push(`${f.clock} ${entry}`);
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { note(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => { note(`${type === core.ChatType.SPAM ? "spam" : type}: ${text}`); return sender; });
  const animate = p.performAnimation.bind(p);
  t.mock.method(p, "performAnimation", (animation) => { note(`anim ${animation.getId()}`); return animate(animation); });
  t.mock.method(core.Sounds, "sendSound", (player, sound) => {
    if (player === p) note(sound === core.Sound.THIEVING_PICKPOCKET ? "sound 2581" : sound === core.Sound.THIEVING_STUNNED ? "sound 2727" : "sound other");
  });
  t.mock.method(p.getCombat().getHitQueue(), "addPendingDamage", (pending) => note(`hit ${pending.map((hit) => hit.getDamage()).join(",")}`));
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return f;
}

/** Pickpocket on 'No fingers' with Math.random at `random`, then three ticks; returns the Thieving xp gained. */
function pickpocket(t, f, random) {
  const roll = t.mock.method(Math, "random", () => random);
  const npcId = CacheDefinitions.getNpcId("tol_npc_builder02");
  const npc = new NPC(npcId, new core.Location(...TILE));
  npc.setRegistered(true);
  t.mock.method(npc, "forceChat", (text) => f.log.push(`${f.clock} npc: ${text}`));
  t.mock.method(npc, "performAnimation", (animation) => f.log.push(`${f.clock} npc anim ${animation.getId()}`));
  const xp = f.p.getSkillManager().getExperience(core.Skill.THIEVING);
  f.clock = 0;
  PM.emitNpcInteraction({ player: f.p, npc, npcId, npcIndex: 1, clickType: 3, location: { x: TILE[0], y: TILE[1], z: TILE[2] }, handled: false });
  for (f.clock = 1; f.clock <= 3; f.clock++) {
    core.World.processCycle++;
    core.TaskManager.process();
  }
  roll.mock.restore();
  return f.p.getSkillManager().getExperience(core.Skill.THIEVING) - xp;
}

const FAILURE = [
  `0 ${ATTEMPT}`,
  "1 You fail to pick the man's pocket.",
  "1 npc: Oi, mate, easy with them itchy fingers!",
];

// TowerOfLife.bin (revision 242.1) ticks 691-692 (docs/quests/tower-of-life/README.md): the attempt line, a tick later
// "You pick the man's pocket...and find some boots!", seq 881, sound 2581, 8 Thieving xp; Transcript:Tower of Life:
// the boots, then the beckon line. Bandit-HaxUnit's local rsprox recordings 1002189 and 1002285 (revision 242): game
// messages, and script 7192 (the loot tracker) with the boots (1002285 tick 692).
test("a boots success, as captured: the game lines, the boots and the beckon line, 8 xp, a loot tracker entry, no sandwich", (t) => {
  const f = actor(t, 4, ASKED);
  const tracked = [];
  PM.createApi("BootsTrackerTest").onCustomEvent("loot-tracker:add-npc", (request) => { if (request.player === f.p) tracked.push(request); });
  t.after(() => {
    const hooks = PM.customEventHooks.get("loot-tracker:add-npc");
    if (hooks) PM.customEventHooks.set("loot-tracker:add-npc", hooks.filter((hook) => hook.pluginName !== "BootsTrackerTest"));
  });
  const xp = pickpocket(t, f, 0.24);
  assert.deepEqual(f.log, [
    `0 ${ATTEMPT}`,
    "1 anim 881",
    "1 You pick the man's pocket...and find some boots!",
    `1 ${BECKON}`,
    "1 sound 2581",
  ]);
  assert.equal(f.p.getInventory().getAmount(BOOTS), 1);
  assert.equal(f.p.getInventory().getAmount(SANDWICH), 0);
  assert.equal(xp, 8);
  assert.ok((f.p.getAttribute(FLAGS) & BOOTS_FLAG) !== 0, "the journal's boots flag");
  assert.deepEqual(tracked.map(({ npcId, items }) => [npcId, items]), [[CacheDefinitions.getNpcId("tol_npc_builder02"), [[BOOTS, 1]]]], "one loot tracker entry: the boots");
});

// Wiki ('No fingers' 15241814): "a 25% chance to successfully pickpocket him", citing Mod Ash ("a flat 1/4 roll
// regardless of skill or other buffs"). Bandit-HaxUnit's local rsprox recording 1002189 (revision 242), ticks
// 7423-7426: a failure in the boots window plays as the builders' (thieving-tower-of-life-builders.test.cjs).
test("a boots attempt fails 3 times in 4, as the builders' recorded failure, whatever the gear or bonuses", (t) => {
  const plain = actor(t, 4, ASKED);
  assert.equal(pickpocket(t, plain, 0.26), 0, "no xp on a failure");
  assert.deepEqual(plain.log.slice(0, 3), FAILURE, "0.26 fails, where the builders' 181/256 would succeed");
  assert.deepEqual(plain.log.slice(3), [`2 anim ${plain.p.getBlockAnim()}`, "2 sound 2727", "2 spam: You've been stunned!"]);
  assert.equal(plain.p.getInventory().getAmount(BOOTS), 0);
  assert.equal(plain.p.getInventory().getAmount(SANDWICH), 0, "a failure in the boots window gives no sandwich");

  const geared = actor(t, 4, ASKED);
  geared.p.getEquipment().setItem(core.Equipment.HANDS_SLOT, new core.Item(GLOVES_OF_SILENCE, 1));
  const bonus = (request) => { if (request.player === geared.p) request.chanceBonus = 50; };
  PM.createApi("BootsTest").onCustomEvent("thieving:pickpocket-target", bonus);
  t.after(() => {
    const hooks = PM.customEventHooks.get("thieving:pickpocket-target");
    if (hooks) PM.customEventHooks.set("thieving:pickpocket-target", hooks.filter((hook) => hook.pluginName !== "BootsTest"));
  });
  pickpocket(t, geared, 0.26);
  assert.deepEqual(geared.log.slice(0, 3), FAILURE, "gloves of silence and a 50% chance bonus change nothing");
  assert.equal(geared.p.getInventory().getAmount(BOOTS), 0);
});

// Wiki (Builder's boots 15226469): "If you have destroyed or lost your builder's boots, pickpocket 'No fingers' for
// another pair."; ('No fingers' 15241814): "during and after the Tower of Life quest ... Only if not already owned."
// After the quest no talk sets tol_nofingers_asked, so none is needed.
test("after the quest the boots come again while none are owned, with no refusal needed; banked boots count as owned", (t) => {
  const f = actor(t, 18);
  pickpocket(t, f, 0.24);
  assert.equal(f.p.getInventory().getAmount(BOOTS), 1);
  assert.ok(f.log.includes("1 You pick the man's pocket...and find some boots!"), f.log.join(" | "));
  const banked = actor(t, 18);
  banked.p.getBank(0).add(new core.Item(BOOTS, 1));
  pickpocket(t, banked, 0.24);
  assert.equal(banked.p.getInventory().getAmount(BOOTS), 0);
  assert.equal(banked.p.getInventory().getAmount(SANDWICH), 1, "the builders' sandwich");
});

// Wiki (RuneScape:Varbit/3376): a save past the outfit stage without the refusal (boots got before it was needed)
// has it set at login, so lost boots come again.
test("past the outfit stage with no refusal saved, the boots come again after a login", (t) => {
  const f = actor(t, 6);
  PM.emitPlayerLogin({ player: f.p, username: f.p.getUsername(), isNewAccount: false });
  pickpocket(t, f, 0.24);
  assert.equal(f.p.getInventory().getAmount(BOOTS), 1);
  assert.equal(f.p.getInventory().getAmount(SANDWICH), 0);
});
