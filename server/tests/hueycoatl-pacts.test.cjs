// Run after `yarn build`: node --test tests/hueycoatl-pacts.test.cjs
// The Hueycoatl's Rain Fire feather is the head's own hit while the tail is down, so Demonic Pacts'
// Thorns and shield reflect answer it, back to the head; with the tail up it is plain damage, as
// are the glowing symbols and the tail slam. The head takes nothing in the body phase. As recorded
// (rsprox Leagues VI 4054, Thorns held): body phase, Thorns on the head for 0 after 26 of 26
// feathers; head phase, Thorns' 3 after 27 of 27; tail phase, nothing after 4 of 4 (4052: 5 of 5).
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

let core;
let Shared;
let Attacks;
let Seer;
let Pacts;
let next = 3300;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Shared = require("../plugins/bosses/hueycoatl/Shared.Hueycoatl");
  Attacks = require("../plugins/bosses/hueycoatl/Attacks.Hueycoatl");
  Seer = require("../plugins/bosses/hueycoatl/Seer.Hueycoatl");
  Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
});
after(() => PM.emitServerShutdown({}));

/** A Demonic Pacts character holding these pacts (talent varbit -> count), a rune kiteshield on. */
function pactsCharacter(t, pacts) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`hueypacts${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(1512, 3284, 0));
  player.needsPlacement = false;
  new ClientConnection(channel).player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.moveTo(new core.Location(1512, 3284, 0));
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

/** A registered head in a fight of `phase`, the tail up or not. */
function fightHead(phase, tailUp = false, id = Shared.NPC.HEAD) {
  const head = new NPC(id, new core.Location(1509, 3290, 0));
  head.setRegistered(true);
  head.setScriptedMovement(true);
  head.setMaxHitpoints(1500);
  head.setHitpoints(1500);
  const session = { fight: { phase, tailUp, head } };
  head.setAttribute(Shared.SESSION_ATTRIBUTE, session);
  return { head, session };
}

/** Attack and Hitpoints XP together: what Thorns pays a melee-style player. */
const thornsXp = (player) => player.getSkillManager().getExperience(core.Skill.ATTACK) + player.getSkillManager().getExperience(core.Skill.HITPOINTS);

/** One tick of hits: each mobile's queue in turn. */
function land(...mobiles) {
  const cycle = core.World.getProcessCycle();
  for (const mobile of mobiles) mobile.getCombat().getHitQueue().process(cycle);
}

test("head and final phases: a feather is the head's hit, and Thorns answers it on the head, a 0 included", (t) => {
  for (const phase of ["head", "final"]) {
    for (const damage of [2, 0]) {
      const player = pactsCharacter(t, { talent_thorns_damage: 1 });
      const { head, session } = fightHead(phase);
      const xp = thornsXp(player);
      Attacks._test.featherHit(session, player, damage);
      land(player);
      assert.equal(player.getHitpoints(), 99 - damage, `${phase}: the feather lands`);
      land(head);
      assert.ok(head.getHitpoints() < 1500, `${phase}, ${damage}: Thorns hits the head (${head.getHitpoints()})`);
      assert.ok(thornsXp(player) > xp, `${phase}: Thorns pays XP (04054: before 27 of 27 head-phase 3s)`);
    }
  }
});

test("body phase: Thorns answers on the head, which takes nothing", (t) => {
  const player = pactsCharacter(t, { talent_thorns_damage: 1 });
  const { head, session } = fightHead("body");
  const xp = thornsXp(player);
  Attacks._test.featherHit(session, player, 2);
  land(player);
  assert.equal(player.getHitpoints(), 97);
  land(head);
  assert.equal(head.getHitpoints(), 1500, "the head is not hurt in the body phase");
  assert.equal(thornsXp(player), xp, "no XP for a Thorns hit the head does not take (04054: 0 of 26)");
});

test("shield reflect sends a feather back to the head whole", (t) => {
  const player = pactsCharacter(t, { talent_shield_reflect: 1 });
  const { head, session } = fightHead("head");
  const random = Math.random;
  Math.random = () => 0;
  try {
    Attacks._test.featherHit(session, player, 12);
    land(player);
  } finally {
    Math.random = random;
  }
  assert.equal(player.getHitpoints(), 99, "reflected whole");
  land(head);
  assert.equal(head.getHitpoints(), 1488);
});

test("a thrall's hits take nothing on the shielded head or the sunken tail, and land elsewhere", (t) => {
  const player = pactsCharacter(t, {});
  const thrallHit = (target, damage) => {
    const hit = new core.HitDamage(damage, core.HitMask.RED).setSource(player).setOrigin("thrall");
    target.getCombat().getHitQueue().addPendingDamage([hit]);
    land(target);
  };
  const shielded = fightHead("tail", true, Shared.NPC.HEAD_SHIELDED);
  thrallHit(shielded.head, 5);
  assert.equal(shielded.head.getHitpoints(), 1500, "the shielded head takes no thrall damage");
  const sunken = fightHead("tail", false, Shared.NPC.TAIL);
  thrallHit(sunken.head, 5);
  assert.equal(sunken.head.getHitpoints(), 1500, "the sunken tail takes no thrall damage");
  const open = fightHead("head");
  thrallHit(open.head, 5);
  assert.equal(open.head.getHitpoints(), 1495, "a thrall still hurts her while she can be hurt");
});

test("at the reset the seer stays in a player's local NPCs on the knockdown tick", (t) => {
  const player = pactsCharacter(t, {});
  player.moveTo(new core.Location(1518, 3286, 0));
  player.needsPlacement = false;
  const seer = new NPC(Shared.NPC.ARENA_SEER, new core.Location(1506, 3288, 0));
  seer.setScriptedMovement(true);
  assert.equal(core.World.getNpcs().add(seer), true, "the seer is in the world");
  seer.setRegistered(true);
  t.after(() => {
    core.World.getNpcs().remove(seer);
    seer.setRegistered(false);
    core.TaskManager.cancelTasks(seer.getIndex());
  });
  const session = {
    fight: { seer },
    tile: (tile) => new core.Location(tile[0], tile[1], 0),
    schedule: () => {},
  };
  core.World.updateLocalNpcs(player, [seer]);
  assert.ok(player.getLocalNpcs().includes(seer), "visible at the pillars before the reset");
  assert.equal(Seer.knockBack(session), true);
  assert.deepEqual([seer.getLocation().getX(), seer.getLocation().getY()], Shared.SEER_TILE, "knocked back to her post");
  core.World.updateLocalNpcs(player, [seer]);
  assert.ok(player.getLocalNpcs().includes(seer), "still local on the reset tick: the telejump keeps her in view for the knockdown and the Oof (a plain moveTo drops her for a tick)");
});

test("tail up: a feather is plain damage, and nothing answers it", (t) => {
  const player = pactsCharacter(t, { talent_thorns_damage: 1 });
  const { head, session } = fightHead("tail", true);
  Attacks._test.featherHit(session, player, 2);
  land(player);
  assert.equal(player.getHitpoints(), 97);
  land(head);
  assert.equal(head.getHitpoints(), 1500, "no Thorns on the head");
});
