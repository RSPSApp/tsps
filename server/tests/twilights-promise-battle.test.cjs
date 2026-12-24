// Run after `yarn build`: node --test tests/twilights-promise-battle.test.cjs
//
// The cultist attack on the Teomat as the public recordings in docs/quests/twilights-promise/README.md show it (for
// example rsprox.com 7c529e18 ticks 2558-2700). Real packets, every plugin, the real combat, cache and map; the fighters
// are ticked as World.process ticks them.
const assert = require("node:assert/strict");
const { test, before, after } = require("node:test");
const h = require("./quest-capture-harness.cjs");
require("./helpers/clean-hook-log.cjs");

const METZLI_ROOT = 13377, BESIDE_METZLI = [1449, 3193, 0];
const ITZLA = 12898, GUARDS = [12924, 12925, 12926, 12927], CULTISTS = [12918, 12919, 12920, 12921, 12922, 12923];
const SWINGS = { cultist: 386, guard: 401, itzla: 390 };
let core;

before(async () => {
  h.key = "twilights_promise";
  require("../plugins/skills/shootingstars/Noticeboard.ShootingStars").resetForTests(); // a star lands during a run this long
  await h.setup([[1441, 3179], BESIDE_METZLI], { definitions: true });
  core = h.core;
});
after(() => h.teardown());

const fighting = (npc) => npc.isRegistered() && npc.getHitpoints() > 0;
const targetOf = (npc) => npc.getCombat().getTarget();

function tick(f) {
  h.tick(f);
  for (const npc of f.actors) if (npc.isRegistered()) npc.process();
  f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
}
const ticks = (f, count) => { for (let i = 0; i < count; i++) tick(f); };

/** A player who has just spoken to Metzli about the attack: the screen goes dark. */
async function toTheAttack(t) {
  const f = h.actor(t, { stage: 44, at: BESIDE_METZLI, done: ["children_of_the_sun"] });
  h.PM.emitCustomEvent("player:bootstrap-complete", { player: f.player });
  for (const skill of [core.Skill.HITPOINTS, core.Skill.DEFENCE]) {
    f.player.getSkillManager().setMaxLevels(skill, 99);
    f.player.getSkillManager().setCurrentLevel(skill, 99, false);
  }
  h.ticks(f, 3);
  const metzli = h.spawn(f, METZLI_ROOT, [1449, 3194, 0]);
  await f.connection.dispatch([{ type: "npc_option", index: metzli.getIndex(), clickType: 1 }]);
  for (let i = 0; i < 15 && !f.player.getMovementQueue().isMovementBlocked(); i++) h.tick(f);
  assert.ok(f.player.getPrivateArea() === null);
  return f;
}

/** A player on the tick the attack's copy of the Teomat loads (f.from). */
async function battle(t) {
  const f = await toTheAttack(t);
  for (let i = 0; i < 6 && !f.player.getPrivateArea(); i++) h.tick(f);
  f.from = f.tick;
  const queue = core.World.getAddNPCQueue(); // what World.process does with a queued spawn
  f.actors = [...core.World.getNpcs(), ...queue].filter((npc) => npc?.__questSceneOwner === f.player);
  for (const npc of f.actors) {
    if (queue.includes(npc)) { queue.splice(queue.indexOf(npc), 1); core.World.getNpcs().add(npc); }
    npc.swings = [];
    const animate = npc.performAnimation.bind(npc);
    npc.performAnimation = (animation) => { npc.swings.push([f.tick - f.from, animation.getId()]); return animate(animation); };
  }
  f.npcs.push(...f.actors);
  f.cultists = f.actors.filter((npc) => CULTISTS.includes(npc.getId()));
  f.guards = f.actors.filter((npc) => GUARDS.includes(npc.getId()));
  f.itzla = f.actors.find((npc) => npc.getId() === ITZLA);
  assert.equal(f.cultists.length, 8);
  assert.equal(f.guards.length, 4);
  return f;
}
const first = (npc, id) => npc.swings.find(([, animation]) => animation === id)?.[0];
const defeats = (f) => f.messages.filter(({ text }) => text.startsWith("Enemies Defeated:")).map(({ text }) => text);
const hit = (npc, damage) => npc.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(damage, core.HitMask.RED)]);

test("the cultists strike as the screen comes back and the allies answer two ticks later, then every four ticks", async (t) => {
  const f = await battle(t);
  ticks(f, 12);
  const adjacent = f.cultists.filter((npc) => [12919, 12923].includes(npc.getId()));
  for (const npc of adjacent) assert.equal(first(npc, SWINGS.cultist), 2);
  for (const npc of f.guards) assert.deepEqual(npc.swings.filter(([, id]) => id === SWINGS.guard).map(([at]) => at).slice(0, 2), [4, 8]);
  assert.equal(first(f.itzla, SWINGS.itzla), 4);
  assert.equal(targetOf(f.guards.find((npc) => npc.getId() === 12925)).getId(), 12923, "the attacker beside him, not the one still running up");
  assert.equal(f.cultists.filter((npc) => targetOf(npc) === f.player).length, 1);
});

test("the fighters' hitpoints and hits: guards 28 and up to 4, Itzla 80 and up to 6", async (t) => {
  const f = await battle(t);
  for (const npc of f.guards) {
    assert.deepEqual([npc.getMaxHitpoints(), npc.getCurrentDefinition().getMaxHit()], [28, 4]);
    assert.deepEqual(npc.getCurrentDefinition().getStats().slice(10, 13), [0, 0, 0], "the cache's melee defence bonuses");
  }
  assert.deepEqual([f.itzla.getMaxHitpoints(), f.itzla.getCurrentDefinition().getMaxHit()], [80, 6]);
});

test("a guard can fall, and his attackers find someone else two ticks later", async (t) => {
  const f = await battle(t);
  ticks(f, 6);
  const guard = f.guards.find((npc) => npc.getId() === 12924);
  const attackers = f.cultists.filter((npc) => targetOf(npc) === guard);
  assert.equal(attackers.length, 2);
  hit(guard, 28);
  for (let i = 0; i < 3 && guard.getHitpoints() > 0; i++) tick(f);
  assert.equal(guard.getHitpoints(), 0);
  ticks(f, 4);
  for (const npc of attackers) assert.ok(targetOf(npc) === f.player || fighting(targetOf(npc)), "on to another");
  assert.ok(guard.swings.some(([, id]) => id === 836), "he falls");
  assert.deepEqual(defeats(f), []);
});

test("an ally whose cultist falls takes on another, and the kill counts", async (t) => {
  const f = await battle(t);
  ticks(f, 6);
  const beaten = targetOf(f.itzla);
  hit(beaten, 25);
  ticks(f, 6);
  assert.deepEqual(defeats(f), ["Enemies Defeated: 1/8"]);
  assert.ok(targetOf(f.itzla) !== beaten);
  assert.ok(fighting(targetOf(f.itzla)));
});

test("a cultist the player hits turns on them", async (t) => {
  const f = await battle(t);
  ticks(f, 6);
  const cultist = f.cultists.find((npc) => npc.getId() === 12923);
  assert.ok(targetOf(cultist) !== f.player);
  core.CombatFactory.addPendingHit(new core.PendingHit(f.player, cultist, core.CombatFactory.MELEE_COMBAT, { delay: 0, damage: 1, rollAccuracy: false }));
  ticks(f, 2);
  assert.ok(targetOf(cultist) === f.player);
});

test("Itzla never falls", async (t) => {
  const f = await battle(t);
  ticks(f, 6);
  hit(f.itzla, 80);
  ticks(f, 5);
  assert.equal(f.itzla.isRegistered(), true);
  assert.ok(f.itzla.getHitpoints() > 70);
  assert.ok(fighting(targetOf(f.itzla)));
});

test("the eight fall one after another, whoever beats them, and the aftermath follows three ticks after the last", async (t) => {
  const f = await battle(t);
  ticks(f, 6);
  for (const npc of f.cultists) {
    hit(npc, 25);
    ticks(f, 1);
  }
  assert.deepEqual(defeats(f), [1, 2, 3, 4, 5, 6, 7, 8].map((count) => `Enemies Defeated: ${count}/8`));
  assert.equal(h.stage(f), 44);
  for (let i = 0; i < 4 && h.stage(f) < 46; i++) tick(f);
  assert.equal(h.stage(f), 46);
});

test("the Teomat's five Neltas walk about the copy without options", async (t) => {
  const f = await battle(t);
  const at = (npc) => { const tile = f.player.getPrivateArea().toSource(npc.getLocation()); return [tile.getX(), tile.getY()]; };
  const neltas = [[13265, 1448, 3178], [13266, 1449, 3185], [13270, 1442, 3190], [13271, 1454, 3180], [13276, 1457, 3191]]
    .map(([id, x, y]) => ({ npc: f.actors.find((npc) => npc.getId() === id), x, y, steps: 0 }));
  for (const { npc, x, y } of neltas) {
    assert.deepEqual(at(npc), [x, y]);
    assert.equal(npc.getEnabledOps(), 0);
  }
  for (let i = 0; i < 60; i++) {
    const before = neltas.map(({ npc }) => at(npc));
    tick(f);
    neltas.forEach((nelta, n) => {
      const [x, y] = at(nelta.npc);
      if (x !== before[n][0] || y !== before[n][1]) nelta.steps++;
      assert.ok(Math.max(Math.abs(x - nelta.x), Math.abs(y - nelta.y)) <= 5, `${nelta.npc.getId()} at ${x},${y}`);
    });
  }
  for (const { npc, steps } of neltas) assert.ok(steps > 0, `${npc.getId()} walks`);
});

test("a player who leaves takes the fighters with them, and nothing goes on fighting", async (t) => {
  for (const leave of [
    (f) => f.player.moveTo(new core.Location(...BESIDE_METZLI)),
    (f) => h.PM.emitPlayerLogout({ player: f.player, username: f.player.getUsername() }),
  ]) {
    const f = await battle(t);
    ticks(f, 6);
    leave(f);
    ticks(f, 6);
    assert.equal(f.actors.filter((npc) => npc.isRegistered()).length, 0);
    assert.equal(h.stage(f), 44);
  }
});

const ELSEWHERE = [3222, 3218, 0], MINIMAP = 6719, FADE = 174;
const LEAVES = {
  death: (f) => f.player.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(99, core.HitMask.RED)]),
  teleport: (f) => core.TeleportHandler.teleport(f.player, new core.Location(...ELSEWHERE), core.TeleportType.NORMAL, false),
  move: (f) => f.player.moveTo(new core.Location(...ELSEWHERE)),
};
const tileOf = (f) => { const tile = f.player.getLocation(); return [tile.getX(), tile.getY(), tile.getZ()]; };
function assertFree(f, when) {
  assert.deepEqual(tileOf(f), ELSEWHERE, `${when}: where they were taken`);
  assert.equal(f.player.getMovementQueue().isMovementBlocked(), false, `${when}: may walk`);
  assert.equal(f.player.isUntargetable(), false, `${when}: may be attacked`);
  assert.equal(f.calls.findLast(({ name, args }) => name === "sendVarbit" && args[0] === MINIMAP)?.args[1] ?? 0, 0, `${when}: has the minimap`);
  assert.equal(f.player.getPacketSender().subInterfaceTargets.has(FADE), false, `${when}: sees`);
}

test("a player who dies, teleports or is moved as the attack fades in is let go, and can come back to it", async (t) => {
  for (const [name, leave] of Object.entries(LEAVES)) {
    const f = await toTheAttack(t);
    f.actors = [];
    leave(f);
    f.player.getCombat().getHitQueue().process(core.World.getProcessCycle());
    for (let i = 0; i < 14; i++) {
      tick(f);
      assert.ok(f.player.getPrivateArea() === null, name);
    }
    assertFree(f, name);
    assert.equal(h.stage(f), 44);
  }
});

test("the line before the attack goes with the fade, and no box is left up in the battle", async (t) => {
  const f = await toTheAttack(t);
  f.actors = [];
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
  ticks(f, 6);
  assert.ok(f.player.getPrivateArea());
  assert.equal(f.player.getPacketSender().getChatboxGroupId(), -1);
});
