// Run after `yarn build`: node --test tests/royal-titans-timing.test.cjs
// When the titans appear, open, teleport and blast, on the real engine: every plugin loaded, a real instance,
// World.process for every tick. Ticks from rsprox 235/03398 and 235/03402 and three recordings of our own
// (docs/royal-titans.md, "Spawn" and "Enrage at 35%").
process.env.DISABLE_PLAYER_BOTS = "1";
process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test } = require("node:test");
require("../dist/Server").Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");

const CASTS = [11975, 11976, 11977, 11978];
const ATTACKS = [11973, 11974, ...CASTS];
const TELEPORT = [11983, 11984];
const LAND = [11963, 11966];
const CHARGE = [11979, 11981];

let core, Area, Shared;
before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  core = PM.getCoreApi();
  core.RegionManager.init();
  PM.emitServerStartup({});
  Area = require("../plugins/bosses/royaltitans/Area.RoyalTitans");
  Shared = require("../plugins/bosses/royaltitans/Shared.RoyalTitans");
});
after(() => PM.emitServerShutdown({}));

let next = 0;
/** A player in a new instance, with every animation and tile of both titans by tick. */
function fight(t) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername(`titantime${next++}`);
  player.setAttribute("bot-skip-persistence", true);
  player.setAttribute("ironman:initial-setup-pending", false);
  player.needsPlacement = false;
  core.World.getPlayers().add(player);
  const session = Area._test.createSession(player);
  session.players.push(player);
  Area._test.placeInArena(session, player);
  t.after(() => { session.area.destroy(); core.World.getPlayers().remove(player); core.World.process(); });

  const f = { session, player, seen: { branda: [], eldric: [] }, tiles: { branda: new Map(), eldric: new Map() }, entered: {} };
  const watched = new Set();
  f.now = () => core.World.getProcessCycle();
  f.tick = (count = 1) => {
    for (let i = 0; i < count; i++) {
      player.setHitpoints(99);
      core.World.process();
      for (const who of ["branda", "eldric"]) {
        const npc = session[who];
        if (npc && !watched.has(npc)) {
          watched.add(npc);
          const animate = npc.performAnimation.bind(npc);
          t.mock.method(npc, "performAnimation", (animation, ...rest) => {
            f.seen[who].push([f.now(), animation.getId()]);
            return animate(animation, ...rest);
          });
        }
        if (!npc?.isRegistered()) continue;
        f.entered[who] ??= f.now();
        const at = Shared.authoredTile(session.area, npc.getLocation().getX(), npc.getLocation().getY());
        f.tiles[who].set(f.now(), `${at.x},${at.y}`);
      }
    }
  };
  /** The ticks a titan played one of these. */
  f.at = (who, ids) => f.seen[who].filter(([, id]) => ids.includes(id)).map(([cycle]) => cycle);
  f.until = (done, limit = 80) => { for (let i = 0; i < limit && !done(); i++) f.tick(); assert.ok(done(), "reached in time"); };
  return f;
}

/** Ticks until `who` has attacked and `since` more have passed, then has it at 35%. */
function turnAfterAttack(f, who, since) {
  f.until(() => f.at(who, ATTACKS).length > 0);
  const attackedAt = f.at(who, ATTACKS)[0];
  f.tick(since - (f.now() - attackedAt));
  f.session[who].setHitpoints(Shared.TELEPORT_THRESHOLD);
  return attackedAt;
}

test("Eldric appears 2 ticks after Branda; each steps back on ticks 5 and 6 and casts on 8", (t) => {
  const f = fight(t);
  f.tick(20);
  assert.equal(f.entered.eldric - f.entered.branda, 2);
  for (const [who, stand, step, back] of [["branda", 2906, 2905, 2904], ["eldric", 2914, 2915, 2916]]) {
    const from = f.entered[who];
    const xs = [4, 5, 6, 8].map((ticks) => f.tiles[who].get(from + ticks));
    assert.deepEqual(xs, [`${stand},9566`, `${step},9566`, `${back},9566`, `${back},9566`], who);
    assert.equal(f.at(who, ATTACKS)[0] - from, 8, `${who}'s first attack`);
    assert.equal(f.at(who, CASTS)[0] - from, 8, `${who} never stomps first`);
  }
});

for (const [since, expected] of [[1, 7], [6, 7], [7, 10], [8, 10], [9, 11]]) {
  test(`35% reached ${since} ticks after a titan's attack: it teleports ${expected} ticks after that attack`, (t) => {
    const f = fight(t);
    const attackedAt = turnAfterAttack(f, "branda", since);
    f.until(() => f.at("branda", CHARGE).length > 0);
    const [teleport] = f.at("branda", TELEPORT);
    assert.equal(teleport - attackedAt, expected);
    assert.equal(f.at("branda", ATTACKS).filter((cycle) => cycle > attackedAt).length, 0, "no attack before the first blast");
    assert.equal(f.at("branda", LAND).find((cycle) => cycle > teleport) - teleport, 2, "lands 2 ticks later");
    assert.equal(f.tiles.branda.get(teleport + 2), "2910,9571");
  });
}

// Recorded before a first attack (3398 ticks 951, 1179, 1238, 1296 and 1360): 2 ticks on, or on the opening cast's turn.
for (const [since, expected] of [[5, 7], [6, 8], [7, 8]]) {
  test(`35% reached ${since} ticks after a titan appears: it teleports on tick ${expected}, before its first attack`, (t) => {
    const f = fight(t);
    f.until(() => f.entered.eldric != null);
    f.tick(since);
    f.session.eldric.setHitpoints(Shared.TELEPORT_THRESHOLD);
    f.until(() => f.at("eldric", TELEPORT).length > 0);
    assert.equal(f.at("eldric", TELEPORT)[0] - f.entered.eldric, expected);
    assert.deepEqual(f.at("eldric", ATTACKS), []);
  });
}

test("the hit that takes a titan to 35% turns the fight, not the next one", (t) => {
  const f = fight(t);
  f.until(() => f.at("branda", ATTACKS).length > 0);
  const [attackedAt] = f.at("branda", ATTACKS);
  const { branda } = f.session;
  branda.setHitpoints(Shared.TELEPORT_THRESHOLD + 4);
  branda.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(20, core.HitMask.RED)]);
  f.tick(2);
  assert.equal(branda.getHitpoints(), Shared.TELEPORT_THRESHOLD - 16);
  f.until(() => f.at("branda", TELEPORT).length > 0);
  assert.equal(f.at("branda", TELEPORT)[0] - attackedAt, 7);
});

test("the titans teleport on their own turns; the first blast is 10 ticks after the last, then 14 without an attack", (t) => {
  const f = fight(t);
  turnAfterAttack(f, "branda", 3);
  f.until(() => f.at("branda", CHARGE).length > 0);
  f.tick(20);
  const [branda] = f.at("branda", TELEPORT);
  const [eldric] = f.at("eldric", TELEPORT);
  // Both attacked 8 ticks after appearing, Eldric 2 ticks behind.
  assert.equal(eldric - branda, 2);
  assert.equal(f.tiles.eldric.get(eldric + 2), "2910,9561");
  for (const who of ["branda", "eldric"]) {
    const [charge] = f.at(who, CHARGE);
    assert.equal(charge - Math.max(branda, eldric), 10, `${who} charges`);
    assert.equal(f.at(who, ATTACKS).find((cycle) => cycle > Math.min(branda, eldric)) - charge, 14, `${who}'s next attack`);
  }
});

test("the titans blast together, 22, 29 or 36 ticks apart", (t) => {
  const f = fight(t);
  turnAfterAttack(f, "branda", 1);
  f.until(() => f.at("branda", CHARGE).length >= 5, 250);
  f.tick();
  const charges = f.at("branda", CHARGE);
  assert.deepEqual(f.at("eldric", CHARGE), charges);
  for (let i = 1; i < charges.length; i++) assert.ok([22, 29, 36].includes(charges[i] - charges[i - 1]), `${charges[i] - charges[i - 1]} ticks`);
});

test("a titan dies first: the other teleports on its own next turn and blasts alone", (t) => {
  const f = fight(t);
  f.until(() => f.at("eldric", ATTACKS).length > 0);
  const attackedAt = f.at("eldric", ATTACKS)[0];
  f.tick(2);
  const { branda } = f.session;
  const at = branda.getLocation();
  PM.emitNpcDeath({ killer: f.player, damagers: [f.player], npc: branda, npcId: branda.getId(), location: { x: at.getX(), y: at.getY(), z: at.getZ() }, remains: null });
  f.until(() => f.at("eldric", CHARGE).length > 0);
  const [teleport] = f.at("eldric", TELEPORT);
  assert.equal(teleport - attackedAt, 7);
  assert.equal(f.at("eldric", CHARGE)[0] - teleport, 10);
  assert.deepEqual([f.at("branda", TELEPORT), f.at("branda", CHARGE)], [[], []]);
  assert.equal(f.session.blastSafe.y, 9570, "the row farthest from Eldric");
});

/** Has `who` at 35% and runs to the tick it teleports. */
function untilTeleport(f, who) {
  turnAfterAttack(f, who, 3);
  f.until(() => f.at(who, TELEPORT).length > 0);
  return f.at(who, TELEPORT)[0];
}

/** A lethal hit of the player's, landing on the next tick through the real hit queue and death. */
function kill(f, who) {
  const npc = f.session[who];
  npc.getCombat().addDamage(f.player, npc.getHitpoints());
  npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(npc.getHitpoints(), core.HitMask.RED)]);
}

const floors = (session) => session.staticLocs.map((object) => object.getId());

// Recorded: 3398 tick 1128 and 3402 ticks 2023 and 2228.
for (const [who, other, corpse, floor, to] of [["branda", "eldric", 14148, 55993, "2910,9571"], ["eldric", "branda", 14149, 55997, "2910,9561"]]) {
  test(`${who} killed the tick after its teleport: only the corpse arrives`, (t) => {
    const f = fight(t);
    const teleport = untilTeleport(f, who);
    const npc = f.session[who];
    const attacks = f.at(who, ATTACKS).length;
    kill(f, who);
    f.tick();
    assert.equal(npc.getHitpoints(), 0);
    assert.notEqual(f.tiles[who].get(teleport + 1), to);
    f.tick();
    assert.equal(f.tiles[who].get(teleport + 2), to);
    f.until(() => f.at(other, CHARGE).length > 0);
    f.tick(20);
    assert.equal(npc.getNpcTransformationId(), corpse);
    assert.equal(f.tiles[who].get(f.now()), to, "it stays there");
    assert.ok(!floors(f.session).includes(floor), "no arrival floor");
    assert.deepEqual(f.at(who, LAND).filter((cycle) => cycle > teleport), [], "no arrival animation");
    assert.equal(f.at(who, ATTACKS).length, attacks);
    assert.deepEqual(f.at(who, CHARGE), []);
  });
}

// Recorded: 3398 ticks 372 and 440, 3402 tick 2951.
test("a titan killed on the tick it lands lands in full, then falls there", (t) => {
  const f = fight(t);
  const teleport = untilTeleport(f, "branda");
  const { branda } = f.session;
  f.tick();
  kill(f, "branda");
  f.tick();
  assert.equal(branda.getHitpoints(), 0);
  assert.equal(f.tiles.branda.get(teleport + 2), "2910,9571");
  assert.ok(floors(f.session).includes(55993));
  f.until(() => branda.getNpcTransformationId() === 14148, 5);
  assert.equal(f.tiles.branda.get(f.now()), "2910,9571");
});

test("both titans killed before they land: the fight is over, and both corpses still arrive", (t) => {
  const f = fight(t);
  untilTeleport(f, "branda");
  // The landings are put off past both deaths: the engine must still run them once the fight is over.
  const { branda, eldric } = f.session;
  f.until(() => f.at("eldric", TELEPORT).length > 0);
  for (const npc of [branda, eldric]) {
    npc.setAttribute(Shared.TELEPORTED_ATTRIBUTE, false);
    npc.setAttribute(Shared.LAND_AT_ATTRIBUTE, f.now() + 6);
  }
  kill(f, "branda");
  kill(f, "eldric");
  f.until(() => f.session.over === true, 6);
  f.tick(4);
  assert.equal(f.tiles.branda.get(f.now()), "2910,9571");
  assert.equal(f.tiles.eldric.get(f.now()), "2910,9561");
});
