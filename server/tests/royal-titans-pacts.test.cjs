// Run after `yarn build`: node --test tests/royal-titans-pacts.test.cjs
// The Royal Titans' damage is their own hits on the player, through the real hit queue and CombatFactory:
// the stomp, the landing and the wall a titan's, the blast tile's its element's titan's. So Demonic Pacts' Thorns
// and shield reflect answer them, back to that NPC. An elemental's explosion is plain damage, a tick after it.
// The stomp's limits: blocked to 0 by Protect from Melee, and with one titan down at most 10 through it
// (Wiki, Royal Titans/Strategies). Real plugins, a real league character and real titan NPCs.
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
let Combat;
let Pacts;
let next = 3100;

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  GameConstants.setWorldProfile("league");
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
  Combat = require("../plugins/bosses/royaltitans/Combat.RoyalTitans");
  Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
});
after(() => PM.emitServerShutdown({}));

/** A Demonic Pacts character holding these pacts (talent varbit -> count), a rune kiteshield on. */
function pactsCharacter(t, pacts) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setIndex(next++);
  player.setUsername(`titanpacts${next}`);
  player.setProfile("league");
  player.setRegistered(true);
  player.setLocation(new core.Location(2910, 9566, 0));
  player.needsPlacement = false;
  new ClientConnection(channel).player = player;
  PM.emitPlayerLogin({ player, username: player.getUsername(), isNewAccount: true, profile: "league" });
  for (let i = 0; i < 3; i++) core.TaskManager.process();
  player.moveTo(new core.Location(2910, 9566, 0));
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

function npcAt(id, hitpoints) {
  const npc = new NPC(id, new core.Location(2906, 9566, 0));
  npc.setRegistered(true);
  npc.setScriptedMovement(true);
  npc.setMaxHitpoints(hitpoints);
  npc.setHitpoints(hitpoints);
  return npc;
}

/** One tick of hits: the player's queue, then each NPC's. */
function land(...mobiles) {
  const cycle = core.World.getProcessCycle();
  for (const mobile of mobiles) mobile.getCombat().getHitQueue().process(cycle);
}

test("the stomp's max: full unprotected, blocked to 0 by Protect from Melee, at most 10 through it with one titan down", () => {
  const { stompMax } = Combat._test;
  assert.equal(stompMax(false, false), 26);
  assert.equal(stompMax(true, false), 0, "blocked (live: a 0 hitsplat)");
  assert.equal(stompMax(true, true), 10, "Wiki: up to 10 prayer-piercing damage");
  assert.equal(stompMax(false, true), 26, "unprotected it is the full stomp");
});

test("Thorns answers a titan's hit, a blocked 0 included: Thorns hits the titan back", (t) => {
  const player = pactsCharacter(t, { talent_thorns_damage: 1 });
  const branda = npcAt(Shared.BRANDA_ID, 600);
  const hit = Shared.hitPlayer(branda, player, 0);
  assert.equal(hit.getAttacker(), branda);
  land(player);
  assert.equal(player.getHitpoints(), 99);
  land(branda);
  assert.ok(branda.getHitpoints() < 600, `Thorns on a blocked stomp too: ${branda.getHitpoints()}`);
});

test("shield reflect sends a titan's hit back whole", (t) => {
  const player = pactsCharacter(t, { talent_shield_reflect: 1 });
  const eldric = npcAt(Shared.ELDRIC_ID, 600);
  const random = Math.random;
  Math.random = () => 0;
  try {
    Shared.hitPlayer(eldric, player, 12);
    land(player);
  } finally {
    Math.random = random;
  }
  assert.equal(player.getHitpoints(), 99, "reflected whole");
  land(eldric);
  assert.equal(eldric.getHitpoints(), 588);
});

// rsprox 3398, 3402: the explode animation plays, the player's hitsplat comes 1 tick later, and the
// elemental leaves the world 1 tick after exploding if ice (13 of 13), 2 if fire (9 of 9).
for (const [kind, id, removedAfter] of [["ice", "ICE_MINION_ID", 1], ["fire", "FIRE_MINION_ID", 2]]) {
  test(`a ${kind} elemental's explosion lands a tick later as plain damage; it stays ${removedAfter} tick(s) to be seen exploding`, (t) => {
    const Minions = require("../plugins/bosses/royaltitans/Minions.RoyalTitans");
    const player = pactsCharacter(t, { talent_shield_reflect: 1, talent_thorns_damage: 1 });
    const at = player.getLocation();
    const minion = new NPC(Shared[id], new core.Location(at.getX() - 1, at.getY(), at.getZ())); // beside the player
    minion.setAttribute(Shared.MINION_ATTRIBUTE, { group: 1 });
    core.World.getAddNPCQueue().push(minion);
    core.World.process();
    assert.ok(minion.isRegistered());
    const random = Math.random;
    Math.random = () => 0.99; // the explosion's top roll; no reflect roll succeeds
    const registered = [];
    try {
      // As in the fight, the explosion runs in a tick's tasks.
      Shared.later(1, () => Minions.explodeTrio({ players: [player], minions: new Set([minion]) }, minion));
      core.World.process();
      land(player);
      registered.push(minion.isRegistered());
      assert.equal(player.getHitpoints(), 99, "nothing on the explosion tick (recorded: +1)");
      assert.equal(minion.getCombat().getTarget?.() ?? null, null, "it fights no more");
      for (let tick = 1; tick <= 3; tick++) {
        core.World.process();
        land(player);
        registered.push(minion.isRegistered());
      }
    } finally {
      Math.random = random;
    }
    assert.equal(player.getHitpoints(), 99 - Shared.EXPLODE_MAX, "the explosion lands, once");
    assert.deepEqual(registered, [0, 1, 2, 3].map((tick) => tick < removedAfter), `in the world on the explosion tick, gone ${removedAfter} after`);
  });
}

// 2283 ticks 1620, 1667 and 1741, 3402 tick 1791 (moved off in the tick between, still hit); 3402 tick 858.
test("an elemental's explosion hits 3-10 whoever was beside it as it went off, wherever they are when it lands", (t) => {
  const Minions = require("../plugins/bosses/royaltitans/Minions.RoyalTitans");
  for (const [from, to, roll, expected] of [[1, 3, 0, 3], [1, 3, 0.99, 10], [2, 1, 0.99, 0]]) {
    const player = pactsCharacter(t, {});
    const at = player.getLocation().clone();
    const minion = new NPC(Shared.ICE_MINION_ID, new core.Location(at.getX() - from, at.getY(), at.getZ()));
    minion.setAttribute(Shared.MINION_ATTRIBUTE, { group: 1 });
    const random = Math.random;
    Math.random = () => roll;
    try {
      Shared.later(1, () => Minions.explodeTrio({ players: [player], minions: new Set([minion]) }, minion));
      core.World.process();
      player.setLocation(new core.Location(minion.getLocation().getX() + to, at.getY(), at.getZ()));
      core.World.process();
      land(player);
    } finally {
      Math.random = random;
    }
    assert.equal(99 - player.getHitpoints(), expected, `${from} off, then ${to}`);
  }
});

test("each pulse of the Elemental Blast hits 15-30, and nothing on the safe tile", (t) => {
  const Specials = require("../plugins/bosses/royaltitans/Specials.RoyalTitans");
  const dealt = [];
  t.mock.method(Shared, "hitPlayer", (titan, player, damage) => dealt.push(damage));
  const player = pactsCharacter(t, {});
  const { minX, minY } = Shared.BLAST_AREA;
  // Outside a fight's instance the lair puts a player out as they enter, so the tile is only read here.
  let where = null;
  t.mock.method(player, "getLocation", () => where);
  const area = { isDestroyed: () => false };
  const session = { blastId: 1, area, blastSafe: { x: minX, y: minY }, players: [player], minions: new Set() };
  const random = Math.random;
  try {
    for (const [x, roll] of [[minX + 1, 0], [minX + 1, 0.999], [minX, 0.999]]) {
      where = new core.Location(x, minY, 0);
      Math.random = () => roll;
      Specials._test.blastPulse(session, 1, new Set([Shared.BRANDA_ID]));
    }
  } finally {
    Math.random = random;
  }
  assert.deepEqual(dealt, [15, 30]);
});

test("with its titan gone, a wall's damage is still taken, as plain damage", (t) => {
  const player = pactsCharacter(t, {});
  const dead = npcAt(Shared.BRANDA_ID, 600);
  dead.setHitpoints(0);
  assert.equal(Shared.hitPlayer(dead, player, 7), null);
  land(player);
  assert.equal(player.getHitpoints(), 92);
});
