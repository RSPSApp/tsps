// The revenant knight safespot (#8361): lure the knight from its spawn at 3228,10221 east along
// row 10225, and stand past the rock at 3243,10225 on 3244,10225.
//
// Both OSRS guides start the same way: "QUICKEST Rev Knight Safespot GUIDE"
// (youtube.com/watch?v=SCu8IOK0TTA, 0:06-0:12) and "Perfect Rev Knight Safespot"
// (watch?v=j1WA1Hu9wTI). Their minimaps, matched against this cache's clipping, put the player on
// 3244,10225. The knight follows along the row and stops at 3242,10225 with the rock between
// them, unable to attack. That tile is 16 tiles from the spawn. A revenant's aggression range is
// max range 7 plus its attack range. With the old attack range of 8 that made 15, so the knight
// let go of the player as they reached the tile and walked home. A normal-world recording puts the
// attack range at 12 (Combat.Revenants.js), so the knight now keeps its target out to 19 tiles.
//
// Every plugin is loaded and the map is the cache's. Ticked like tests/safespot-combat.test.cjs.
// Run after `yarn build`: node --test tests/revenant-knight-safespot.test.cjs
const assert = require("node:assert/strict");
const path = require("node:path");
const { after, before, test } = require("node:test");
const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

const KNIGHT = 7939;
/** The knight spawn nearer the hall (npc-spawns.json, the Wiki's location map). */
const SPAWN = { x: 3228, y: 10221 };
/** The knight's attack animations: melee, Ranged and Magic. */
const ATTACKS = new Set([390, 6600, 1978]);

let core;
const oldBots = process.env.DISABLE_PLAYER_BOTS;
before(async () => {
  process.env.DISABLE_PLAYER_BOTS = "1";
  const root = path.resolve(__dirname, "..");
  await CachePipeline.initialize(root);
  PluginManager.loadFromDirectory(path.join(root, "plugins"));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  // A knight's hit landing on the player plays the hit sounds, which their startup sets up.
  for (const hook of PluginManager.serverStartupHooks) if (hook.pluginName === "PlayerHitSounds") hook.handler({});
  for (let x = SPAWN.x - 32; x <= SPAWN.x + 64; x += 32) {
    for (let y = SPAWN.y - 32; y <= SPAWN.y + 32; y += 32) core.RegionManager.loadMapFiles(x, y);
  }
});
after(() => {
  if (oldBots === undefined) delete process.env.DISABLE_PLAYER_BOTS;
  else process.env.DISABLE_PLAYER_BOTS = oldBots;
});

/** A player standing on `at` and the knight on its spawn, with the knight's attacks recorded. */
function scene(t, at) {
  let cycle = 1000;
  t.mock.method(core.World, "getProcessCycle", () => cycle);
  const tasks = [];
  t.mock.method(core.TaskManager, "submit", (task) => { task.setRunning(true); tasks.push(task); });

  const player = new Player(null);
  player.setUsername("rev-safespot");
  const sender = new Proxy({}, { get: () => () => sender });
  player.getPacketSender = () => sender;
  player.getSession = () => ({ sendClientPacket: () => true, processPackets: () => {} });
  t.mock.method(player, "sendMessage", () => {});
  player.setLocation(new core.Location(at.x, at.y, 0));
  player.setRegistered(true);
  player.setNeedsPlacement(false);
  // It only stands there, as the guides' players do while the knight walks up.
  player.setAutoRetaliate(false);
  for (const skill of core.Skill.values()) {
    player.getSkillManager().setCurrentLevel(skill, 99);
    player.getSkillManager().setMaxLevel(skill, 99);
  }

  const knight = core.NPC.create(KNIGHT, new core.Location(SPAWN.x, SPAWN.y, 0));
  knight.isRegistered = () => true;
  knight.setNeedsPlacement(false);
  const attacks = [];
  const perform = knight.performAnimation.bind(knight);
  knight.performAnimation = (animation) => {
    const id = animation?.getId?.() ?? animation?.id;
    if (ATTACKS.has(id)) {
      const from = knight.getLocation();
      attacks.push({ x: from.getX(), y: from.getY() });
    }
    return perform(animation);
  };

  function tick() {
    cycle++;
    for (let i = tasks.length - 1; i >= 0; i--) {
      const task = tasks[i];
      if (!(task.isRunning() && task.execute() !== false)) tasks.splice(i, 1);
    }
    knight.process();
    const combat = player.getCombat(), movement = player.getMovementQueue();
    combat.getHitQueue().process(cycle);
    player.getTimers().process();
    movement.beginCycle();
    if (combat.hasPendingWork()) combat.preMovementProcess();
    if (movement.hasPendingWork()) movement.process();
    if (combat.hasPendingWork()) combat.postMovementProcess();
  }
  t.after(() => {
    core.World.unregisterNpcPosition(knight);
    core.World.unregisterPlayerPosition(player);
  });
  return { player, knight, attacks, ticks: (count) => { for (let i = 0; i < count; i++) tick(); } };
}

const at = (entity) => `${entity.getLocation().getX()},${entity.getLocation().getY()}`;
const chebyshev = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

test("revenants attack from 12 tiles", () => {
  const knight = core.NPC.create(KNIGHT, new core.Location(SPAWN.x, SPAWN.y, 0));
  assert.equal(core.CombatFactory.getMethod(knight).attackDistance(knight), 12);
});

test("the knight follows the player to the rock and can't attack them past it", (t) => {
  const player = { x: 3244, y: 10225 };
  assert.equal(chebyshev(player, SPAWN), 16, "the guides' tile is 16 tiles from the spawn");
  const s = scene(t, player);
  const hitpoints = s.player.getHitpoints();
  s.knight.getCombat().attack(s.player);
  s.ticks(40);
  assert.equal(at(s.knight), "3242,10225", "it stopped where the guides show it, the rock between them");
  assert.equal(s.knight.getCombat().getTarget(), s.player, "the player is inside its aggression range");
  assert.deepEqual(s.attacks, [], "the rock blocks its line of sight");
  assert.equal(s.player.getHitpoints(), hitpoints);
});

test("a tile north of the guides' tile the rock covers nothing: the knight attacks from 12 tiles", (t) => {
  // The issue's screenshot: the player one tile north of the guides' tile, hit from range.
  const player = { x: 3244, y: 10226 };
  const s = scene(t, player);
  s.knight.getCombat().attack(s.player);
  s.ticks(20);
  assert.ok(s.attacks.length > 0, "it attacked");
  assert.equal(chebyshev(s.attacks[0], player), 12, `first attack from ${JSON.stringify(s.attacks[0])}`);
  assert.equal(s.knight.getCombat().getTarget(), s.player);
});

// Max range 7 + attack range 12, measured from the spawn (Wiki: Aggressiveness).
test("the knight keeps a target 19 tiles from its spawn", (t) => {
  const s = scene(t, { x: SPAWN.x + 19, y: 10226 });
  s.knight.getCombat().attack(s.player);
  s.ticks(2);
  assert.equal(s.knight.getCombat().getTarget(), s.player);
});

test("the knight lets go of a target 20 tiles from its spawn", (t) => {
  const s = scene(t, { x: SPAWN.x + 20, y: 10226 });
  s.knight.getCombat().attack(s.player);
  s.ticks(2);
  assert.equal(s.knight.getCombat().getTarget(), null);
});
