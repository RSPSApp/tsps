// Run after `yarn build`: node --test tests/task-only-slayer-rooms-fight.test.cjs
//
// The task-only rooms' refusal in a real fight: real Player and connection, every plugin, the cache map, one
// World.process() a tick. A guard speaks at a click on Attack or at the first swing back (rsprox 4066 t1138: no click
// in the 30 ticks before), then stays quiet for a while, to more clicks too (1077, 1084, 3040). No client ran.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
const h = require("./quest-capture-harness.cjs");
const { GUARDS, QUIET_TICKS } = require("../plugins/areas/TaskOnlySlayerRooms.plugin.js")._test;

const ROOMS = [
  ["jelly", "a kurask", 410, [2700, 9965, 0], [2703, 9965, 0]],
  ["steve", "a skeletal wyvern", 465, [3072, 9560, 0], [3075, 9560, 0]],
];

before(async () => { await h.setup(ROOMS.map(([, , , at]) => at.slice(0, 2))); });
after(() => h.teardown());

function setup(t, id, at, monsterAt) {
  const f = h.actor(t, { at, done: [] });
  const monster = h.spawn(f, id, monsterAt);
  for (let i = 0; i < 10 && f.player.busy(); i++) h.core.World.process();
  f.player.setHitpoints(99);
  f.messages.length = 0;
  return { f, monster };
}
const turn = (f) => { f.connection.processTurnPackets(); h.core.World.process(); };

for (const [key, what, id, at, monsterAt] of ROOMS) {
  const refusal = `${GUARDS[key].name} wants you to stick to your Slayer assignments.`;
  const said = (f) => f.messages.filter((m) => String(m.text) === refusal).length;

  test(`hit by ${what} without a task: ${GUARDS[key].name} speaks once, and the player does not hit back`, (t) => {
    const { f, monster } = setup(t, id, at, monsterAt);
    f.player.setAutoRetaliate(true);
    const full = monster.getHitpoints();
    monster.getCombat().attack(f.player);
    let hits = 0;
    let swings = 0;
    for (let tick = 0; tick < 40; tick++) {
      f.player.setHitpoints(99);
      const before = f.player.getCombat().getAttacker();
      turn(f);
      if (f.player.getCombat().getAttacker() === monster && before !== monster) hits++;
      if (f.player.getCombat().getTarget() === monster) swings++;
    }
    assert.ok(hits > 0, "the monster attacked");
    assert.equal(swings, 0, "the target is dropped");
    assert.equal(said(f), 1, "once in 40 ticks");
    assert.equal(monster.getHitpoints(), full, "never hit back");
  });

  test(`${GUARDS[key].name} answers a click on Attack, refuses more in silence, and speaks again later`, async (t) => {
    const { f, monster } = setup(t, id, at, monsterAt);
    f.player.setAutoRetaliate(false);
    const full = monster.getHitpoints();
    const op = monster.getCurrentDefinition(f.player).getActions().indexOf("Attack") + 1;
    const click = async () => {
      await f.connection.dispatch([{ type: "npc_option", index: monster.getIndex(), clickType: op }]);
      turn(f);
      assert.equal(f.player.getCombat().getTarget(), null, "refused");
      turn(f);
    };
    await click();
    assert.equal(said(f), 1);
    for (let i = 0; i < 3; i++) await click();
    assert.equal(said(f), 1, "quiet");
    for (let tick = 0; tick < QUIET_TICKS; tick++) turn(f);
    await click();
    assert.equal(said(f), 2, "and again later");
    assert.equal(monster.getHitpoints(), full, "never hit");
  });
}
