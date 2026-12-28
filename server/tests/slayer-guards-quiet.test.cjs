// Run after `yarn build`: node --test tests/slayer-guards-quiet.test.cjs
// The Slayer guards in a real fight (world/GuardRefusals.js): real Player and connection, the real plugins, cache and
// map, one World.process() a tick. Each guard answers an Attack click or a swing back, then keeps quiet for a while,
// and never holds back an attack the player's task allows. Swings back: rsprox 911612 t3228 (Slieve), 912018 t5155
// (Buggie), 4099 t4794 (Breive, a Leagues world).
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { QUIET_TICKS } = require("../plugins/world/GuardRefusals");

const SPAWNS = require("../data/definitions/npc-spawns.json");
const GUARDS = [
  { guard: "Weve", npc: 7794, box: [3580, 3656, 10246, 10312, 0] },
  { guard: "Elder Kelmo", npc: 14857, box: [3201, 3263, 8832, 8895, 0] },
  { guard: "Buggie", npc: 956, box: [3267, 3340, 9474, 9542, 0] },
  { guard: "Slieve", npc: 1872, box: [2752, 2880, 9792, 9855, 1] },
  { guard: "Peeve", npc: 11239, box: [3300, 3460, 10040, 10170, 0] },
  { guard: "Breive", npc: 498, box: [2391, 2431, 9408, 9471, 0] },
];
/** The players a test gave a task that covers every monster. */
const tasked = new Set();

before(async () => {
  await h.setup([]);
  require("../plugins/modes/leagueareas/Common.LeagueAreaUnlocks").api.onCustomEvent("slayer:on-task", (request) => {
    if (tasked.has(request.player)) request.onTask = true;
  });
});
after(() => h.teardown());

function setup(t, { npc, box: [minX, maxX, minY, maxY, level] }) {
  const { core } = h;
  const spot = SPAWNS.find((row) => row.id === npc && row.level === level && row.x >= minX && row.x <= maxX && row.y >= minY && row.y <= maxY);
  assert.ok(spot, `a spawn of ${npc}`);
  core.RegionManager.loadMapFiles(spot.x, spot.y);
  const f = h.actor(t, { at: [spot.x - 1, spot.y, level], done: [] });
  t.after(() => tasked.delete(f.player));
  const monster = h.spawn(f, npc, [spot.x, spot.y, level]);
  monster.getMovementQueue().setBlockMovement(true);
  f.player.setAutoRetaliate(false);
  for (let i = 0; i < 10 && f.player.busy(); i++) core.World.process();
  f.messages.length = 0;
  return { f, monster };
}

const turn = (f, count = 1) => {
  for (let i = 0; i < count; i++) {
    f.connection.processTurnPackets();
    f.player.setHitpoints(99);
    h.core.World.process();
  }
};
const refusals = (f, guard) => f.messages.filter((m) => String(m.text) === `${guard} wants you to stick to your Slayer assignments.`).length;

async function click(f, monster) {
  const clickType = monster.getCurrentDefinition(f.player).getActions().indexOf("Attack") + 1;
  await f.connection.dispatch([{ type: "npc_option", index: monster.getIndex(), clickType }]);
  turn(f, 2);
  return f.player.getCombat().getTarget() === monster;
}

for (const entry of GUARDS) {
  const { guard } = entry;
  test(`${guard}: a click is answered once in ${QUIET_TICKS} ticks, refused every time, and allowed as soon as the task is there`, async (t) => {
    const { f, monster } = setup(t, entry);
    const full = monster.getHitpoints();
    assert.equal(await click(f, monster), false);
    assert.equal(refusals(f, guard), 1, "the first click");
    assert.equal(h.shown(f)?.who, guard, "his line over his head");
    for (let i = 0; i < 3; i++) assert.equal(await click(f, monster), false, "still refused");
    assert.equal(refusals(f, guard), 1, "in silence");
    turn(f, QUIET_TICKS);
    assert.equal(await click(f, monster), false);
    assert.equal(refusals(f, guard), 2, "answered again");
    assert.equal(monster.getHitpoints(), full);
    tasked.add(f.player);
    assert.equal(await click(f, monster), true, "on task, in the quiet time");
    assert.equal(refusals(f, guard), 2);
  });

  test(`${guard}: a monster's hit brings one refusal, then quiet, with no swing back`, (t) => {
    const { f, monster } = setup(t, entry);
    const full = monster.getHitpoints();
    f.player.setAutoRetaliate(true);
    monster.getCombat().attack(f.player);
    let attackedAt = null;
    let saidAt = null;
    for (let tick = 0; tick < 40; tick++) {
      turn(f);
      if (attackedAt == null && f.player.getCombat().getAttacker() === monster) attackedAt = tick;
      if (saidAt == null && refusals(f, guard) > 0) saidAt = tick;
    }
    assert.ok(attackedAt != null, "the monster attacked");
    assert.equal(saidAt - attackedAt, 1, "the tick after the attack");
    assert.equal(refusals(f, guard), 1, "once in 40 ticks");
    assert.equal(monster.getHitpoints(), full, "never hit back");
  });
}

test("Slieve and Buggie speak under their own names, with the recorded heads", async (t) => {
  for (const [guard, sequence] of [["Slieve", "chatang3"], ["Buggie", "chatcon1"]]) {
    const { f, monster } = setup(t, GUARDS.find((entry) => entry.guard === guard));
    const animations = [];
    const sender = f.player.getPacketSender();
    const send = sender.sendInterfaceAnimation.bind(sender);
    sender.sendInterfaceAnimation = (uid, id) => { animations.push(id?.getId?.() ?? id); return send(uid, id); };
    await click(f, monster);
    assert.equal(h.shown(f).who, guard);
    assert.ok(animations.includes(h.core.CacheDefinitions.getSeqId(sequence)), `${guard}: ${sequence}, sent ${animations}`);
  }
});
