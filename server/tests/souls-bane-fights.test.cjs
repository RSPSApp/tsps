// Run after `yarn build`: node --test tests/souls-bane-fights.test.cjs
//
// A Soul's Bane's fights in a ticking world, against rsprox.com 00053d5da5cb4fbdbfb6a77609269945 and
// ef167fcf0e574c6e8a2779b2f3f738b0 (both revision 243, normal worlds): what each creature does on which tick, where the
// next one appears, and how far they roam.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const W = require("./helpers/boss-world.cjs");
require("./helpers/clean-hook-log.cjs");
require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests();
const { MapObjects } = require("../dist/game/entity/impl/object/MapObjects");
const { PluginManager: PM } = require("../dist/plugins/PluginManager");

let core, api, quest;
const log = [];
let visitor = null;

before(async () => {
  ({ core, api } = await W.start([[3310, 3455], [3222, 3218]], { questsDone: false }));
  quest = require("../plugins/quests/QuestRuntime").getRegisteredQuests().find((entry) => entry.key === "a_souls_bane");
  api.onCombatHitResolved(({ attacker, target, hit }) => log.push([core.World.getProcessCycle(), "hit", target.isPlayer?.() ? attacker?.getId?.() : target.getId(), hit.getTotalDamage(), target.isPlayer?.()]));
  const send = core.Projectile.prototype.sendProjectile;
  core.Projectile.prototype.sendProjectile = function sendProjectile(...args) {
    log.push([core.World.getProcessCycle(), "shot", this.projectileId ?? this.getProjectileId?.(), this.speed ?? this.getSpeed?.(), this]);
    return send.apply(this, args);
  };
  const spawn = PM.spawnNpc;
  PM.spawnNpc = function spawnNpc(...args) {
    const npc = spawn.apply(this, args);
    if (visitor && npc?.isOwnerOnly?.()) {
      visitor.beasts.push(npc);
      npc.born = { tick: now(), tile: source(visitor, npc.getLocation()), id: npc.getId() };
      const play = npc.performAnimation.bind(npc);
      npc.performAnimation = (animation) => { log.push([now(), "anim", npc.getId(), animation.getId(), npc]); return play(animation); };
    }
    return npc;
  };
});
after(W.stop);

const now = () => core.World.getProcessCycle();

/** A player in the quest's room for `stage`, their beasts in `beasts` as they appear. */
async function inRoom(t, stage) {
  log.length = 0;
  const p = W.player(t, [3309, 3452, 0]);
  p.setAttribute("account:onboarded", true);
  p.setAttribute("souls-bane:rope-attached", 1);
  quest.setStage(p, stage);
  p.beasts = [];
  visitor = p;
  await W.send(p, { type: "object_option", id: 13968, x: 3310, y: 3452, clickType: 1 });
  W.tick(8);
  assert.ok(p.getPrivateArea(), "in the rift");
  return p;
}

const source = (p, location) => {
  const there = p.getPrivateArea().toSource(location);
  return [there.getX(), there.getY()];
};
const put = (p, [x, y]) => p.moveTo(p.getPrivateArea().sourceTile(x, y, 0));
/** Stands a creature on a tile of the room, which is its place from then on. */
const move = (p, npc, [x, y]) => {
  const tile = p.getPrivateArea().sourceTile(x, y, 0);
  npc.moveTo(tile);
  npc.setSpawnPosition(tile);
  npc.getMovementCoordinator().setRadius(0);
};
const alive = (p, ...ids) => p.beasts.filter((npc) => ids.includes(npc.getCurrentDefinition().getId()) && npc.isRegistered() && npc.getHitpoints() > 0
  && npc.getPrivateArea() === p.getPrivateArea());
const varbit = (p, id) => p.getPacketSender().getVarbit(id);
const shots = (id) => log.filter(([, kind, projectile]) => kind === "shot" && projectile === id);
/** Ticks from the first shot of this projectile to the first hit on the player after it. */
const flight = (id) => {
  const [[from, , , end]] = shots(id);
  return [end, log.find(([tick, kind, , , onPlayer]) => kind === "hit" && onPlayer && tick > from)[0] - from];
};
const gaps = (ticks) => ticks.slice(1).map((tick, index) => tick - ticks[index]);

test("a slain bear leaves a unicorn and a slain unicorn a bear, on the tick after the last hit", async (t) => {
  const p = await inRoom(t, 2);
  const kill = (npc) => {
    npc.setHitpoints(0);
    const from = now();
    W.tick(1);
    const next = p.beasts.at(-1);
    assert.equal(next.born.tick - from, 1);
    return next;
  };
  const [bear] = alive(p, 1060);
  let next = kill(bear);
  assert.deepEqual([next.born.id, next.born.tile], [1061, [3014, 5228]]); // rsprox ef167fcf tick 1879
  next = kill(next);
  assert.deepEqual([next.born.id, next.born.tile], [1060, [3023, 5244]]); // rsprox 00053d5d tick 572
  next = kill(alive(p, 1062)[0]);
  assert.equal(next.born.id, 1065);
  next = kill(next);
  assert.equal(next.born.id, 1062);
});

const radius = (npc) => npc.getMovementCoordinator().getRadius();

test("the angry beasts roam as far as recorded, and no farther", async (t) => {
  const p = await inRoom(t, 2);
  assert.deepEqual([1060, 1061, 1062, 1065].map((id) => radius(alive(p, id)[0])), [11, 4, 8, 3]);
});

test("an illusion goes the tick after its eighth hit", async (t) => {
  const p = await inRoom(t, 6);
  const [illusion] = alive(p, 1068);
  move(p, illusion, [3056, 5197]);
  put(p, [3055, 5197]);
  W.tick(1);
  W.wear(p, "RUNE_SCIMITAR");
  p.getCombat().attack(illusion);
  W.until(() => varbit(p, 2037) === 8, 120);
  assert.equal(illusion.getHitpoints(), 0);
  assert.ok(p.messages.includes("Does this creature really exist?"));
  assert.ok(!p.messages.includes("That monster wasn't even real!"));
  W.tick(1);
  assert.ok(p.messages.includes("That monster wasn't even real!")); // rsprox ef167fcf ticks 2761-2762
  assert.equal(illusion.getHitpoints(), 0);
});

test("a reaper strikes the tick after it appears", async (t) => {
  // rsprox ef167fcf ticks 2366-2368: it appears, strikes, and the hit lands as the light comes back.
  const p = await inRoom(t, 4);
  await W.send(p, { type: "dialogue_continue", widgetId: (217 << 16) | 5, childIndex: -1 });
  W.tick(2);
  const hole = 13891 + varbit(p, 2012), at = p.getLocation();
  for (let x = at.getX() - 40; x <= at.getX() + 40; x++) {
    for (let y = at.getY() - 40; y <= at.getY() + 40; y++) {
      if (MapObjects.getPrivateArea(p, hole, new core.Location(x, y, 0))) await W.send(p, { type: "object_option", id: hole, x, y, clickType: 1 });
    }
  }
  assert.ok(W.until(() => alive(p, 1066).length === 1, 60));
  const [reaper] = alive(p, 1066);
  assert.ok(W.until(() => log.some(([, kind, id]) => kind === "hit" && id === 1066), 10));
  const struck = log.find(([, kind, id, animation]) => kind === "anim" && id === 1066 && animation === 3812)[0];
  // Beside the player at once, or a step or two from where the player looked in (00053d5d ticks 1220-1224).
  const [x, y] = reaper.born.tile, [px, py] = source(p, p.getLocation());
  const beside = Math.max(x - px, px - x - 1, 0) + Math.max(y - py, py - y - 1, 0) === 1;
  assert.ok(beside ? struck - reaper.born.tick === 1 : struck - reaper.born.tick <= 5, `${struck - reaper.born.tick}`);
  assert.equal(log.find(([, kind, id]) => kind === "hit" && id === 1066)[0] - struck, 1);
});
