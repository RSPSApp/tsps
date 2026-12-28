// Run after `yarn build`: node --test tests/tar-monster.test.cjs
// Fossil Island's Tar Monsters come out of their bubbles, as rsprox 231/711, 710 and 3038 show (docs/tar-monster.md). The
// world ticks for real; the bubbles are made here on a recorded tile and kept from wandering off before the player comes.
const assert = require("node:assert/strict");
const { before, test } = require("node:test");
const { boot } = require("./helpers/scenario.cjs");
const { bossVisit } = require("./helpers/boss-visit.cjs");

const BUBBLES = 7801, MONSTER = 7804, PASSIVE = 7805;
const TILE = [3678, 3767];

before(async () => {
  // Before the plugins start, as on the server: they set respawn times on the definitions.
  await require("../dist/game/cache/CachePipeline").CachePipeline.initialize(require("node:path").resolve(__dirname, ".."));
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  await boot();
});

async function swamp(t, at) {
  const v = await bossVisit(t, { at, seed: 711 });
  const { core, player } = v;
  const npc = core.NPC.create(BUBBLES, new core.Location(...TILE, 0));
  core.World.getNpcs().add(npc);
  t.after(() => core.World.getNpcs().remove(npc));
  const log = [];
  const now = () => core.World.getProcessCycle();
  const animate = npc.performAnimation.bind(npc);
  npc.performAnimation = (animation) => {
    log.push([now(), animation.getId()]);
    return animate(animation);
  };
  const sender = player.getPacketSender(), send = sender.sendProjectile.bind(sender);
  const shots = [];
  sender.sendProjectile = (...args) => {
    shots.push(now());
    return send(...args);
  };
  // The scenario places the player with no login or walk into the swamp, and has no client whose view holds the NPC.
  player.getLocalNpcs().push(npc);
  v.PM.emitPlayerMapSquareChange({ player, previous: null, location: player.getLocation() });
  return { v, core, player, npc, log, shots, now };
}

test("bubbles stay down three squares away, rise at two, and come out two ticks later to attack from where they are", async (t) => {
  const { v, core, npc, log, shots, now } = await swamp(t, [3675, 3767]);
  v.ticks(6);
  assert.deepEqual([npc.getId(), log], [BUBBLES, []], "three squares from it");

  v.stand(new core.Location(3676, 3767, 0));
  v.until(() => log.length > 0, 3, "it rises");
  assert.equal(log[0][1], 7675);
  assert.equal(npc.getId(), BUBBLES, "still bubbles while it rises");
  v.until(() => npc.getId() === MONSTER, 3, "it comes out");
  const out = now();
  assert.equal(out - log[0][0], 2);
  assert.equal(npc.getHitpoints(), 200);
  const under = npc.getLocation().clone();

  v.until(() => shots.length >= 4, 20, "it attacks");
  assert.ok(shots[0] - out <= 1, `on that tick or the next: ${shots[0] - out}`);
  assert.deepEqual(shots.slice(1, 4).map((tick, i) => tick - shots[i]), [4, 4, 4]);
  assert.ok(npc.getLocation().equals(under), "it does not move");
});

test("149 ticks after coming out it is bubbles again at its spawn, healed, though it is being fought", async (t) => {
  const { v, core, player, npc, log, now } = await swamp(t, [3676, 3767]);
  npc.moveTo(new core.Location(TILE[0], TILE[1] + 1, 0));
  v.until(() => npc.getId() === MONSTER, 6, "it comes out");
  const out = now();
  v.ticks(140);
  npc.setHitpoints(50);
  npc.getCombat().attack(player);
  v.stand(new core.Location(3670, 3767, 0));
  v.until(() => npc.getId() !== MONSTER, 20, "it goes under");
  assert.deepEqual([now() - out, npc.getId(), log.at(-1)[1]], [149, BUBBLES, -1]);
  assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], TILE);
  assert.equal(npc.getHitpoints(), npc.getMaxHitpoints());
  assert.equal(npc.getMovementQueue().isMovementBlocked(), false);
  assert.ok(!npc.getCombat().getTarget());
});

test("a hit that lands as it goes under does not kill the bubbles, and its poison ends", async (t) => {
  const { v, core, player, npc } = await swamp(t, [3676, 3767]);
  v.until(() => npc.getId() === MONSTER, 6, "it comes out");
  v.ticks(147);
  npc.setPoisonDamage(20);
  const shoot = () => core.CombatFactory.addPendingHit(new core.PendingHit(player, npc, core.CombatFactory.RANGED_COMBAT,
    { damage: 15, delay: 3, rollAccuracy: false, experience: false }));
  shoot();
  v.stand(new core.Location(3670, 3767, 0));
  v.until(() => npc.getId() === BUBBLES, 3, "it goes under");
  v.ticks(8);
  assert.deepEqual([npc.getId(), npc.isRegistered(), npc.getHitpoints()], [BUBBLES, true, npc.getMaxHitpoints()]);
  assert.equal(npc.isPoisoned(), false);

  v.stand(new core.Location(npc.getLocation().getX() - 2, npc.getLocation().getY(), 0));
  v.until(() => npc.getId() === MONSTER, 6, "it comes out again");
  shoot();
  v.ticks(5);
  assert.ok(npc.getHitpoints() <= 185, "and can be hurt");
});

test("about one shot in five splashes as it lands: a graphic, mud on the screen, and the message once in 20 ticks", async (t) => {
  const { v, core, player, shots, now } = await swamp(t, [3676, 3767]);
  const sender = player.getPacketSender(), graphics = [], scripts = [];
  const graphic = sender.sendGlobalGraphic.bind(sender), script = sender.sendClientScript.bind(sender);
  sender.sendGlobalGraphic = (g, at, ...rest) => {
    if (g.getId() === 1405) graphics.push([now(), at.getX(), at.getY()]);
    return graphic(g, at, ...rest);
  };
  sender.sendClientScript = (id, ...args) => {
    if (id === 2003) scripts.push([now(), ...args]);
    return script(id, ...args);
  };
  v.ticks(800);
  assert.ok(shots.length > 100, `${shots.length} shots`);
  const share = graphics.length / shots.length;
  assert.ok(share > 0.1 && share < 0.35, `${graphics.length} of ${shots.length}`);
  assert.deepEqual(graphics, scripts.map(([tick]) => [tick, 3676, 3767]));
  assert.ok(scripts.every(([, value]) => value === 135));
  assert.ok(graphics.every(([tick]) => shots.includes(tick - 1)), "two squares away it lands the tick after");
  const told = v.lines.filter(({ text }) => text === "You feel yourself mired in tar and your movements slowed.").map(({ tick }) => tick);
  const expected = graphics.map(([tick]) => tick).filter((tick, i, all) => {
    if (i === 0 || tick - all.last >= 20) all.last = tick;
    return all.last === tick;
  });
  assert.deepEqual(told, expected);
  assert.ok(told.length < graphics.length, "not with every one");
});

test("Protect from Missiles does not stop its tar, and killed while out it leaves nothing blocked and is back in 50 ticks", async (t) => {
  const { v, core, npc, shots } = await swamp(t, [3676, 3767]);
  v.pray(core.PrayerHandler.PROTECT_FROM_MISSILES, true);
  v.hurt = 0;
  v.until(() => v.hurt > 0, 120, "a hit gets through");
  assert.ok(shots.length > 0);
  v.lethalHit(npc);
  v.until(() => npc.getHitpoints() <= 0, 4, "it dies");
  v.until(() => npc.getId() !== MONSTER, 10, "its death is over");
  assert.equal(npc.getMovementQueue().isMovementBlocked(), false);
  const gone = core.World.getProcessCycle();
  v.stand(new core.Location(3666, 3767, 0));
  let back = null; // a new NPC on its spawn tile
  v.until(() => (back = core.World.getNpcs().search((other) => other !== npc && other?.getId() === BUBBLES)), 60, "it is back");
  t.after(() => core.World.getNpcs().remove(back));
  assert.ok(Math.abs(core.World.getProcessCycle() - gone - 50) <= 1, `50 ticks later: ${core.World.getProcessCycle() - gone}`);
});

test("a hoop snake stuns one that is out: passive for 22 ticks, then bubbles that can come out again (rsprox 231/709 tick 91)", async (t) => {
  const { v, core, npc, log } = await swamp(t, [3676, 3767]);
  v.until(() => npc.getId() === MONSTER, 6, "it comes out");
  // The roll's own packets are in hoop-snake.test.cjs; this is what it does as the snake arrives.
  const snake = require("../plugins/npcs/HoopSnake.plugin");
  log.length = 0;
  snake._test.stunTar(npc);
  v.stand(new core.Location(3666, 3767, 0));
  assert.deepEqual([npc.getId(), log.map(([, id]) => id)], [PASSIVE, [7679]]);
  v.ticks(21);
  assert.deepEqual([npc.getId(), log.at(-1)[1]], [PASSIVE, 7676]);
  v.ticks(1);
  assert.equal(npc.getId(), BUBBLES);
  assert.equal(npc.getMovementQueue().isMovementBlocked(), false);
  v.stand(new core.Location(npc.getLocation().getX() - 2, npc.getLocation().getY(), 0));
  v.until(() => npc.getId() === MONSTER, 6, "it comes out again");
});
