// Run after `yarn build`: node --test tests/troubled-tortugans-lair-gryphon.test.cjs
//
// Troubled Tortugans' lair Gryphon (15009) has the ordinary gryphon's knockback (Wiki:
// Troubled_Tortugans, "Tracking the attacker"; docs/gryphons.md) in the real engine: every plugin
// loaded, the real map and NPC definitions, and World.process() ticks. Only the network is stubbed;
// Math.random is pinned. The harness is gryphons.test.cjs's.
const assert = require("node:assert/strict");
const path = require("node:path");
const { before, after, test, mock } = require("node:test");

process.env.DISABLE_PLAYER_BOTS = "1";
require("../dist/Server").Server.installProductionPathResolver();
const { PluginManager: PM } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");
const { PlayerSession } = require("../dist/net/PlayerSession");
const Knockback = require("../plugins/npcs/gryphons/Knockback.Gryphons");

/** The lair Gryphon's tile (Cave.TroubledTortugans GRYPHON_AT) and a player just west of its 2x2 body. */
const GRYPHON = { x: 3178, y: 8873 };
const PLAYER = { x: 3177, y: 8873 };
/** The lair's walkable floor (shellbane-gryphon.json cave.floor: the same cave). */
const FLOOR = { minX: 3168, maxX: 3189, minY: 8866, maxY: 8881 };
const SEQ_ATTACK = 12551;
let core;

before(async () => {
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(path.resolve(__dirname, ".."));
  const config = require("../dist/game/definition/WorldDefinition");
  const readConfig = config.readWorldConfig;
  const noAdmin = mock.method(config, "readWorldConfig", (...args) => {
    const actual = readConfig(...args);
    return { ...actual, plugins: { ...actual.plugins, WorldAdmin: false } };
  });
  PM.loadFromDirectory(path.resolve(__dirname, "../plugins"));
  noAdmin.mock.restore();
  core = PM.getCoreApi();
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  core.RegionManager.init();
  core.RegionManager.loadMapFiles(GRYPHON.x, GRYPHON.y);
  PM.emitServerStartup({});
});
after(() => PM.emitServerShutdown({}));

const tick = (n = 1) => { for (let i = 0; i < n; i++) core.World.process(); };
const tiles = (location) => [location.getX(), location.getY()];

/** The lair Gryphon fighting a light player; `area` puts both in a private area first, `gryphon` and `at` move them. */
function fight(t, { area = null, gryphon = GRYPHON, at = PLAYER } = {}) {
  const channel = { kind: "test", remoteAddress: "127.0.0.1", isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
  const player = new Player(new PlayerSession(channel));
  player.setUsername("lairgryphon");
  player.setAttribute("bot-skip-persistence", true);
  player.setLocation(new core.Location(at.x, at.y, 0));
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setMaxLevels(skill, 99, false).setCurrentLevels(skill, 99, false);
  }
  player.setHitpoints(99);
  player.getCombat().setAutoRetaliate?.(false);
  player.setAutoRetaliate?.(false);
  assert.equal(core.World.getPlayers().add(player), true);
  player.setNeedsPlacement(false);
  if (area) area.enter(player);

  // 0 is the shortest wait between knockbacks (4 ordinary attacks) and the lowest damage.
  t.mock.method(Math, "random", () => 0);
  t.mock.method(core.AccuracyFormulasDpsCalc, "rollAccuracy", () => true);
  const now = () => core.World.getProcessCycle();
  const log = { messages: [], hits: [], attacks: [] };
  const record = (target, name, list, value) => {
    const original = target[name].bind(target);
    t.mock.method(target, name, (...args) => {
      const entry = value(...args);
      if (entry !== undefined) list.push([now(), entry]);
      return original(...args);
    });
  };
  record(player.getPacketSender(), "sendMessage", log.messages, (text) => text);
  record(player, "addTickHit", log.hits, (hit) => hit.getDamage());

  const npc = PM.spawnNpc({ id: core.NpcIdentifiers.GRYPHON_3, x: gryphon.x, y: gryphon.y, z: 0, wanderRadius: 0, owner: player, ownerOnly: true }, "LairGryphonTest");
  npc.setNeedsPlacement?.(false);
  if (area) area.add(npc);
  record(npc, "performAnimation", log.attacks, (animation) => (animation.getId() === SEQ_ATTACK ? SEQ_ATTACK : undefined));

  t.after(() => {
    core.TaskManager.cancelTasks(player.getIndex());
    core.World.getRemoveNPCQueue().push(npc);
    if (player.isRegistered()) core.World.getPlayers().removes(player);
    tick();
  });
  const untilAttack = (n) => {
    for (let i = 0; i < 60 && log.attacks.length < n; i++) tick();
    assert.equal(log.attacks.length, n);
    return log.attacks[n - 1][0];
  };
  npc.getCombat().attack(player);
  return { player, npc, log, untilAttack };
}

test("the lair Gryphon throws a light player after its ordinary attacks, onto the lair's floor, and hurts them a tick later", (t) => {
  const f = fight(t);
  f.untilAttack(4);
  assert.deepEqual(tiles(f.player.getLocation()), [PLAYER.x, PLAYER.y], "four ordinary attacks first");
  f.player.getCombat().attack(f.npc);
  const at = f.untilAttack(5);
  const [x, y] = tiles(f.player.getLocation());
  assert.ok(x < PLAYER.x && y === PLAYER.y, `thrown west, away from it: ${x},${y}`);
  assert.ok(x >= FLOOR.minX && x <= FLOOR.maxX && y >= FLOOR.minY && y <= FLOOR.maxY, "still on the lair's floor");
  assert.deepEqual(f.log.messages.at(-1), [at, Knockback.DATA.throw.message]);
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 1, Knockback.DATA.knockback.damage[0]]);
});

test("a throw never leaves the player's private area: its edge stops them", (t) => {
  // Just the player's tile and the Gryphon's body.
  const room = new (class extends core.PrivateArea {})([new core.Boundary(PLAYER.x, GRYPHON.x + 1, GRYPHON.y, GRYPHON.y + 1, 0)]);
  const start = new core.Location(PLAYER.x, PLAYER.y, 0);
  assert.ok(Knockback.landing(core, start, [GRYPHON.x, GRYPHON.y]).to.getX() < PLAYER.x, "the open map would throw them west");
  const f = fight(t, { area: room });
  f.untilAttack(4);
  f.player.getCombat().attack(f.npc);
  const at = f.untilAttack(5);
  assert.deepEqual(f.log.messages.at(-1), [at, Knockback.DATA.throw.message], "the knockback, all the same");
  assert.deepEqual(tiles(f.player.getLocation()), [PLAYER.x, PLAYER.y]);
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 1, Knockback.DATA.knockback.damage[0]]);
});

/** Puts Protect from Melee on. */
function protect(player) {
  const { PrayerHandler } = core;
  PrayerHandler.activatePrayerPrayerId(player, PrayerHandler.PROTECT_FROM_MELEE);
  assert.equal(PrayerHandler.isActivated(player, PrayerHandler.PROTECT_FROM_MELEE), true, "Protect from Melee on");
}

/** A player on the lair's west edge, the Gryphon just east of them: its throw west runs into the wall at once. */
const WALL = { gryphon: { x: FLOOR.minX + 1, y: 8873 }, at: { x: FLOOR.minX, y: 8873 } };

test("against a wall with Protect from Melee on, the lair Gryphon's throw does no damage (Wiki: Troubled Tortugans)", (t) => {
  const start = new core.Location(WALL.at.x, WALL.at.y, 0);
  assert.ok(Knockback.landing(core, start, [WALL.gryphon.x, WALL.gryphon.y]).to.equals(start), "a wall right behind the player");
  const f = fight(t, WALL);
  protect(f.player);
  f.untilAttack(4);
  f.player.getCombat().attack(f.npc);
  const at = f.untilAttack(5);
  assert.deepEqual(f.log.messages.at(-1), [at, Knockback.DATA.throw.message], "the knockback, all the same");
  assert.deepEqual(tiles(f.player.getLocation()), [WALL.at.x, WALL.at.y], "not moved");
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 1, 0], "no damage");
});

test("in the open, Protect from Melee does not stop the lair Gryphon's throw from hurting", (t) => {
  const f = fight(t);
  protect(f.player);
  f.untilAttack(4);
  f.player.getCombat().attack(f.npc);
  const at = f.untilAttack(5);
  assert.ok(f.player.getLocation().getX() < PLAYER.x, "thrown");
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 1, Knockback.DATA.knockback.damage[0]]);
});

test("against a wall without the prayer, the throw still hurts", (t) => {
  const f = fight(t, WALL);
  f.untilAttack(4);
  f.player.getCombat().attack(f.npc);
  const at = f.untilAttack(5);
  tick();
  assert.deepEqual(f.log.hits.at(-1), [at + 1, Knockback.DATA.knockback.damage[0]]);
});
