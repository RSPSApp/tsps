// Run after `yarn build`: node --test tests/thieving-tower-of-life-builders.test.cjs
// Pickpocketing the Tower of Life builders (plugins/skills/data/pickpocketing.json, target "builder").
// Real engine: every plugin loaded, a real Player and NPC, the Pickpocket option through PluginManager's NPC
// interaction dispatch, tick by tick. No client ran.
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
const STAGE = "quest.tower_of_life.stage";
const FLAGS = "quest.tower_of_life.flags";
/** tol_nofingers_asked, kept in the quest's flags. */
const ASKED = 1 << 9;
const SCALE = "quest.tower_of_life.stage-scale";
const TILE = [2649, 3225, 0];

let core;
let next = 9600;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

/** A player beside the builder with an empty inventory; `said` collects every chat line it gets, spam marked `spam:`. */
function actor(t) {
  const channel = {
    kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true,
    close() {}, onData() {}, onError() {}, onClose() {},
  };
  const p = new Player(new PlayerSession(channel));
  p.setIndex(next++);
  p.setUsername("tolqa" + p.getIndex());
  p.setRegistered(true);
  p.setAttribute("bot-skip-persistence", true);
  p.setLocation(new core.Location(TILE[0], TILE[1] + 1, TILE[2]));
  p.needsPlacement = false;
  for (let slot = 0; slot < 28; slot++) p.getInventory().setItem(slot, new core.Item(-1, 0));
  const said = [];
  const sender = p.getPacketSender();
  t.mock.method(sender, "sendMessage", (text) => { said.push(text); return sender; });
  t.mock.method(sender, "sendTypedMessage", (type, text) => { said.push(`${type === core.ChatType.SPAM ? "spam" : type}: ${text}`); return sender; });
  t.after(() => {
    PM.emitPlayerLogout({ player: p, username: p.getUsername() });
    p.setRegistered(false);
    core.TaskManager.cancelTasks(p.getIndex());
    core.TaskManager.cancelTasks(p);
  });
  return { p, said };
}

function tick() {
  core.World.processCycle++;
  core.TaskManager.process();
}

/**
 * Pickpocket (op 3) on the builder with this gameval, Math.random at `random`: 0.5 succeeds at level 1 (181/256) and
 * rolls no Rocky; the boots' flat 1/4 needs less.
 */
function pickpocket(t, f, gameval, random = 0.5) {
  t.mock.method(Math, "random", () => random);
  const npcId = CacheDefinitions.getNpcId(gameval);
  const npc = new NPC(npcId, new core.Location(...TILE));
  npc.setRegistered(true);
  const xp = f.p.getSkillManager().getExperience(core.Skill.THIEVING);
  const handled = PM.emitNpcInteraction({
    player: f.p, npc, npcId, npcIndex: 1, clickType: 3, location: { x: TILE[0], y: TILE[1], z: TILE[2] }, handled: false,
  });
  for (let i = 0; i < 3; i++) tick();
  t.mock.restoreAll();
  return { handled, xp: f.p.getSkillManager().getExperience(core.Skill.THIEVING) - xp };
}

const at = (f, stage) => { f.p.setAttribute(SCALE, 1); f.p.setAttribute(STAGE, stage); };

// Wiki ('Black-eye' 15241813, 'Gummy' 15241811, 'The Guns' 15375917, 'No fingers' 15241814; Triangle sandwich
// 15350481): level 1, 8 xp, 180/240, a triangle sandwich always. Transcript:Tower of Life (15263375) names a builder "the man" in the pickpocket lines.
test("'Black-eye', 'Gummy' and 'The Guns' give a triangle sandwich and 8 Thieving xp, before and after the quest", (t) => {
  for (const stage of [0, 18]) {
    for (const gameval of ["tol_npc_builder01", "tol_npc_builder03", "tol_npc_builder04"]) {
      const f = actor(t);
      at(f, stage);
      const { handled, xp } = pickpocket(t, f, gameval);
      assert.equal(handled, true, gameval);
      assert.deepEqual(f.said, ["You attempt to pick the man's pocket.", "You pick the man's pocket."], `${gameval} at ${stage}`);
      assert.equal(f.p.getInventory().getAmount(SANDWICH), 1, gameval);
      assert.equal(xp, 8, gameval);
    }
  }
});

// The boots pickpocket itself: tests/tower-of-life-boots.test.cjs.
test("'No fingers' gives his boots while they are due, and a sandwich otherwise", (t) => {
  const quest = actor(t);
  at(quest, 4);
  quest.p.setAttribute(FLAGS, ASKED);
  assert.equal(pickpocket(t, quest, "tol_npc_builder02", 0.2).handled, true);
  assert.equal(quest.p.getInventory().getAmount(BOOTS), 1, "the boots while they are due");
  assert.equal(quest.p.getInventory().getAmount(SANDWICH), 0);
  // In the quest with the boots already held: the sandwich.
  assert.equal(pickpocket(t, quest, "tol_npc_builder02").handled, true);
  assert.equal(quest.p.getInventory().getAmount(SANDWICH), 1, "boots held");
  assert.equal(quest.p.getInventory().getAmount(BOOTS), 1, "boots held");
  for (const stage of [0, 4]) {
    const f = actor(t);
    at(f, stage);
    assert.equal(pickpocket(t, f, "tol_npc_builder02", 0.2).handled, true);
    assert.equal(f.p.getInventory().getAmount(SANDWICH), 1, `stage ${stage}, not asked`);
    assert.equal(f.p.getInventory().getAmount(BOOTS), 0, `stage ${stage}, not asked`);
  }
  // After the quest: the boots again while none are owned, the sandwich once they are.
  const done = actor(t);
  at(done, 18);
  assert.equal(pickpocket(t, done, "tol_npc_builder02", 0.2).handled, true);
  assert.equal(done.p.getInventory().getAmount(BOOTS), 1, "after the quest, none owned");
  assert.equal(pickpocket(t, done, "tol_npc_builder02").handled, true);
  assert.equal(done.p.getInventory().getAmount(SANDWICH), 1, "after the quest, boots owned");
});

// Wiki ('Black-eye'): "Rogue equipment does not give double loot when pickpocketing this NPC."
test("the full rogue outfit never doubles a builder's sandwich", (t) => {
  const wear = (f) => {
    const I = core.ItemIdentifiers;
    const E = core.Equipment;
    for (const [slot, id] of [[E.HEAD_SLOT, I.ROGUE_MASK], [E.BODY_SLOT, I.ROGUE_TOP], [E.LEG_SLOT, I.ROGUE_TROUSERS],
      [E.HANDS_SLOT, I.ROGUE_GLOVES], [E.FEET_SLOT, I.ROGUE_BOOTS]]) f.p.getEquipment().setItem(slot, new core.Item(id, 1));
  };
  const builder = actor(t);
  wear(builder);
  pickpocket(t, builder, "tol_npc_builder01");
  assert.equal(builder.p.getInventory().getAmount(SANDWICH), 1);
  // Control: the same outfit doubles a man's loot (a doubled coin pouch adds its 3 coins directly).
  const man = actor(t);
  wear(man);
  pickpocket(t, man, "man");
  assert.equal(man.p.getInventory().getAmount(core.ItemIdentifiers.COINS), 3);
});

// Bandit-HaxUnit's local rsprox recording 1002189 (revision 242), 'No fingers' during the quest, ticks 7423-7426: the
// attempt line, then the fail line, both game messages, and "Oi, mate, easy with them itchy fingers!"; a tick later the
// block, the stun graphic, sound 2727 and "You've been stunned!" (spam) together, with no strike and no damage. Ours:
// the other builders, and 'No fingers' outside the quest, fail the same way.
test("a failed builder pickpocket plays as recorded: game lines, the builder's line, then the stun without strike or damage", (t) => {
  for (const [gameval, stage] of [["tol_npc_builder02", 18], ["tol_npc_builder01", 0], ["tol_npc_builder04", 18]]) {
    const f = actor(t);
    at(f, stage);
    const log = [];
    let clock = 0;
    let heard = 0;
    const note = (entry) => log.push(`${clock} ${entry}`);
    const lines = () => { for (; heard < f.said.length; heard++) note(f.said[heard]); };
    t.mock.method(Math, "random", () => 0.999);
    const npcId = CacheDefinitions.getNpcId(gameval);
    const npc = new NPC(npcId, new core.Location(...TILE));
    npc.setRegistered(true);
    t.mock.method(npc, "forceChat", (text) => { lines(); note(`npc: ${text}`); });
    t.mock.method(npc, "performAnimation", (animation) => note(`npc anim ${animation.getId()}`));
    const animate = f.p.performAnimation.bind(f.p);
    t.mock.method(f.p, "performAnimation", (animation) => { lines(); note(`anim ${animation.getId()}`); return animate(animation); });
    t.mock.method(core.Sounds, "sendSound", (player, sound) => { if (player === f.p) note(sound === core.Sound.THIEVING_STUNNED ? "sound 2727" : "sound other"); });
    const hits = f.p.getCombat().getHitQueue();
    t.mock.method(hits, "addPendingDamage", (pending) => note(`hit ${pending.map((hit) => hit.getDamage()).join(",")}`));
    PM.emitNpcInteraction({ player: f.p, npc, npcId, npcIndex: 1, clickType: 3, location: { x: TILE[0], y: TILE[1], z: TILE[2] }, handled: false });
    lines();
    for (clock = 1; clock <= 3; clock++) { tick(); lines(); }
    t.mock.restoreAll();
    assert.deepEqual(log, [
      "0 You attempt to pick the man's pocket.",
      "1 You fail to pick the man's pocket.",
      "1 npc: Oi, mate, easy with them itchy fingers!",
      `2 anim ${f.p.getBlockAnim()}`,
      "2 sound 2727",
      "2 spam: You've been stunned!",
    ], `${gameval} at ${stage}`);
    assert.ok(f.p.getTimers().getTicks(core.TimerKey.STUN) > 0, `${gameval}: stunned`);
  }
});

// Ours: a chance bonus from content (the Ardougne diary, a league fragment) keeps a target's own `painless`.
test("a builder stays painless when content raises the success chance", (t) => {
  const f = actor(t);
  const bonus = (request) => { if (request.player === f.p) request.chanceBonus = 10; };
  PM.createApi("BuildersTest").onCustomEvent("thieving:pickpocket-target", bonus);
  t.after(() => {
    const hooks = PM.customEventHooks.get("thieving:pickpocket-target");
    if (hooks) PM.customEventHooks.set("thieving:pickpocket-target", hooks.filter((hook) => hook.pluginName !== "BuildersTest"));
  });
  t.mock.method(Math, "random", () => 0.999);
  const npcId = CacheDefinitions.getNpcId("tol_npc_builder01");
  const npc = new NPC(npcId, new core.Location(...TILE));
  npc.setRegistered(true);
  const damage = [];
  t.mock.method(f.p.getCombat().getHitQueue(), "addPendingDamage", (pending) => damage.push(...pending.map((hit) => hit.getDamage())));
  PM.emitNpcInteraction({ player: f.p, npc, npcId, npcIndex: 1, clickType: 3, location: { x: TILE[0], y: TILE[1], z: TILE[2] }, handled: false });
  for (let i = 0; i < 3; i++) tick();
  t.mock.restoreAll();
  assert.ok(f.said.includes("spam: You've been stunned!"), f.said.join(" | "));
  assert.deepEqual(damage, []);
});
