// Run after `yarn build`: node --test tests/colosseum-sol-pacts.test.cjs
// Sol Heredit's attacks are his hits on the player, through the real hit queue and CombatFactory, so
// Demonic Pacts' Thorns and shield reflect answer them as live does (rsprox.net 1150, 1156, 1239, 1247,
// 4119, 4143: Thorns' hitsplat 43 on him the tick after, reflects with hitsplat 18 and
// leagues_6_fire_shield after his melee, shield, triple and grapple). Real plugins, a real league
// character and a real Sol NPC.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const { ClientConnection } = require("../dist/net/NetworkBuilder");
const { GameConstants } = require("../dist/game/GameConstants");
const { NPC } = require("../dist/game/entity/impl/npc/NPC");

const SOL = 12821;
let core;
let Sol;
let Pacts;
let next = 2900;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Sol = require("../plugins/minigames/colosseum/SolHeredit.Colosseum");
  Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
});
after(() => PM.emitServerShutdown({}));

/** A Demonic Pacts character holding these pacts (talent varbit -> count), a rune kiteshield on. */
function pactsCharacter(t, pacts) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`solpacts${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(1825, 3103, 0));
  player.needsPlacement = false;
  new ClientConnection(channel).player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.moveTo(new core.Location(1825, 3103, 0));
  player.needsPlacement = false;
  const skills = player.getSkillManager();
  for (const skill of [core.Skill.ATTACK, core.Skill.STRENGTH, core.Skill.DEFENCE, core.Skill.HITPOINTS]) {
    skills.setMaxLevels(skill, 99, false);
    skills.setCurrentLevels(skill, 99, false);
  }
  player.setHitpoints(99);
  const owned = [];
  for (const [effect, count] of Object.entries(pacts)) {
    const indices = Pacts.nodes.filter((node) => node.varbit === effect).map((node) => node.index);
    assert.ok(indices.length >= count, effect);
    owned.push(...indices.slice(0, count));
  }
  Pacts.save(player, owned);
  player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(core.ItemIdentifiers.RUNE_KITESHIELD, 1));
  t.after(() => {
    PM.emitPlayerLogout({ player, username: player.getUsername() });
    player.setRegistered(false);
    core.TaskManager.cancelTasks(player.getIndex());
  });
  return player;
}

/** Sol beside the player, in a fight of the run's shape his hits read. */
function solFight(player) {
  const npc = new NPC(SOL, new core.Location(1823, 3105, 0));
  npc.setRegistered(true);
  npc.setScriptedMovement(true);
  npc.setMaxHitpoints(1500);
  npc.setHitpoints(1500);
  const run = {
    player, stage: "wave", dying: false, waveDamage: 0, doomStacks: 0,
    modifiers: { tierOf: () => 0, has: () => false },
    hurt() { throw new Error("not run.hurt"); },
  };
  run.solFight = { npc, achievements: { perfectFootwork: true } };
  npc.__colosseumRun = run;
  return { run, npc };
}

/** One tick of hits: the player's queue, then Sol's. */
function land(...mobiles) {
  const cycle = core.World.getProcessCycle();
  for (const mobile of mobiles) mobile.getCombat().getHitQueue().process(cycle);
}

test("Thorns answers Sol's attack: his hit lands on the player, and Thorns hits him back", (t) => {
  const player = pactsCharacter(t, { talent_thorns_damage: 1 });
  const { run, npc } = solFight(player);
  const hit = Sol._test.hurtBySolAttack(run, 20);
  assert.equal(hit.getAttacker(), npc, "his own hit");
  land(player);
  assert.equal(player.getHitpoints(), 79, "the spear's 20 lands, no protection prayer involved");
  land(npc);
  assert.ok(npc.getHitpoints() < 1500, `Thorns hit him back: ${npc.getHitpoints()}`);
  assert.equal(run.solFight.achievements.perfectFootwork, false);
  assert.equal(run.waveDamage, 20, "the run counts it as an enemy's blow (Glory, Doom, Blasphemy)");
});

test("shield reflect answers Sol's attack: the player takes 0 and he takes the hit", (t) => {
  const player = pactsCharacter(t, { talent_shield_reflect: 1 });
  const { run, npc } = solFight(player);
  const random = Math.random;
  Math.random = () => 0;
  try {
    Sol._test.hurtBySolAttack(run, 30);
    land(player);
  } finally {
    Math.random = random;
  }
  assert.equal(player.getHitpoints(), 99, "reflected whole");
  land(npc);
  assert.equal(npc.getHitpoints(), 1470, "the 30 is his");
});

test("a triple blow read after the player's turn lands that tick, and Thorns still answers it", (t) => {
  const player = pactsCharacter(t, { talent_thorns_damage: 1 });
  const { run, npc } = solFight(player);
  // The triple reads the prayer after this tick's input, once the player's queue has run: the blow is
  // resolved there and then, its splat on this tick, not left in the queue for the next one.
  land(player);
  assert.equal(player.getCombat().getHitQueue().hasProcessed(core.World.getProcessCycle()), true);
  assert.equal(Sol._test.hurtBySolAttack(run, 25), null, "resolved at once, nothing left queued");
  assert.equal(player.getHitpoints(), 74, "the 25 lands on this tick");
  land(npc);
  assert.ok(npc.getHitpoints() < 1500, `Thorns hit him back: ${npc.getHitpoints()}`);
  assert.equal(run.waveDamage, 25, "the run counts it as an enemy's blow");
});
