// Run after `yarn build`: node --test tests/temple-trekking-boat-poison.test.cjs
// The boat creature's poison spread, through the real hit path: CombatFactory.executeHit
// raises the hit-resolved event before it applies weapon poison, so the first poisoning hit
// must spread on the deferred check a tick later, not instantly and not never.
// Real engine: every plugin loaded, a real Player, PendingHit and NPC parts (ids from
// temple-trekking.json: tentacle arm 5643, head 5644).
process.env.DISABLE_PLAYER_BOTS = "1";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

let core, I, player;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  I = core.ItemIdentifiers;
  core.CombatPoisonData.init(); // GameBuilder does this at startup
  PM.emitServerStartup({});
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  player = new Player(new PlayerSession(channel));
  player.setIndex(9490);
  player.setUsername("boatpoison");
  player.setRegistered(true);
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(3222, 3218, 0));
});
after(() => {
  core.TaskManager.cancelTasks(player.getIndex());
  player.setRegistered(false);
  PM.emitServerShutdown({});
});

function wield(id) {
  player.getEquipment().setItem(core.Equipment.WEAPON_SLOT, new core.Item(id, id > 0 ? 1 : 0));
  core.WeaponInterfaceManager.assign(player);
}

/** A boat creature: head plus two tentacles on a fake trek whose schedule collects the deferred checks. */
function boat() {
  const mk = (id, x) => {
    const npc = PM.spawnNpc({ id, x, y: 3218, z: 0, wanderRadius: 0 });
    assert.ok(npc, `the ${id} spawned`);
    npc.setMaxHitpoints(500);
    npc.setHitpoints(500);
    return npc;
  };
  const head = mk(5644, 3230);
  const tentacles = [mk(5643, 3226), mk(5643, 3228)];
  const scheduled = [];
  const trek = {
    room: { key: "boat", state: { head, tentacles: new Set(tentacles) } },
    ended: false,
    schedule: (ticks, action) => scheduled.push({ ticks, action }),
  };
  for (const part of [head, ...tentacles]) part.__templeTrek = trek;
  return { head, tentacles, scheduled, flush: () => scheduled.splice(0).forEach(({ action }) => action()) };
}

/** One melee hit made with `weapon`, landed through CombatFactory.executeHit as in game. */
function strike(target, weapon) {
  wield(weapon);
  const hit = new core.PendingHit(player, target, core.CombatFactory.MELEE_COMBAT, { delay: 1, rollAccuracy: false, damage: 10 });
  wield(-1);
  hit.setTotalDamage(3);
  core.CombatFactory.executeHit(hit);
}

test("the first hit with a poisoned dagger poisons the tentacle struck, then spreads to every other part a tick later", (t) => {
  t.mock.method(Math, "random", () => 0);
  const { head, tentacles, scheduled, flush } = boat();
  const [struck, otherTentacle] = tentacles;
  strike(struck, I.DRAGON_DAGGER_P_);
  assert.equal(struck.isPoisoned(), true, "the struck tentacle is poisoned by the dagger");
  assert.equal(head.isPoisoned(), false, "the head is not poisoned on the hit tick itself");
  assert.equal(otherTentacle.isPoisoned(), false, "the other tentacle is not poisoned on the hit tick itself");
  assert.deepEqual(scheduled.map(({ ticks }) => ticks), [1], "the spread check is deferred one tick");
  flush();
  assert.equal(head.isPoisoned(), true, "the head takes the poison on the deferred check");
  assert.equal(otherTentacle.isPoisoned(), true, "the other tentacle takes the poison on the deferred check");
});

test("a hit with an unpoisoned dagger spreads nothing", (t) => {
  t.mock.method(Math, "random", () => 0);
  const { head, tentacles, flush } = boat();
  strike(tentacles[0], I.DRAGON_DAGGER);
  flush();
  assert.equal(tentacles[0].isPoisoned(), false);
  assert.equal(head.isPoisoned(), false);
  assert.equal(tentacles[1].isPoisoned(), false);
});
