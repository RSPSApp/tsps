// Run after `yarn build`: node --test tests/malignius-summons.test.cjs
//
// Malignius Mortifer raising the dead west of Port Sarim: rsprox 243/976020 ticks 4124-4152, 233/466 ticks 43-374, 223/1364 ticks 67-572.
const assert = require("node:assert/strict");
const { before, after, test } = require("node:test");
require("./helpers/clean-hook-log.cjs");
const h = require("./quest-capture-harness.cjs");
const { TaskManager } = require("../dist/game/task/TaskManager");
const { NPCOptionPacketListener } = require("../dist/net/packet/impl/NPCOptionPacketListener");
const { createRound, findMalignius, CAST_EVERY, CREATURES } = require("../plugins/npcs/MaligniusSummons.plugin.js")._test;

const HOME = [2991, 3269, 0], FUNGUS = 9530;
const CREATURE_IDS = [1784, 1785, 1786, 1787];
/** The round the server starts with, stopped here so that only the test's own round casts. */
let core, serverRound;

before(async () => {
  const { submit } = TaskManager;
  TaskManager.submit = function (task, ...rest) {
    if (task.constructor.name === "SummoningTask") serverRound = task;
    return submit.call(this, task, ...rest);
  };
  try {
    await h.setup([HOME], { definitions: true });
  } finally {
    TaskManager.submit = submit;
  }
  serverRound?.stop();
  core = h.core;
});
after(h.teardown);

/** His round with `rolls` for its random numbers, by a player who watches; `run` takes world ticks and answers what was seen, by tick from the cast. */
function scene(t, rolls) {
  const f = h.actor(t, { at: [2989, 3265, 0], done: [] });
  f.player.setRegistered(true);
  core.World.refreshActiveRegions();
  const malignius = findMalignius() ?? h.spawn(f, core.NpcIdentifiers.MALIGNIUS_MORTIFER, HOME);
  malignius.getMovementCoordinator().setRadius(0);
  malignius.getMovementQueue().reset();
  malignius.setLocation(new core.Location(...HOME));
  const seen = [];
  let tick = -CAST_EVERY;
  const see = (...what) => seen.push([tick, ...what]);
  const watch = (npc, name) => {
    for (const [method, show] of [["forceChat", (text) => text], ["performAnimation", (animation) => animation.getId()]]) {
      const own = npc[method].bind(npc);
      npc[method] = (value) => { see(name, show(value)); return own(value); };
    }
  };
  watch(malignius, "he");
  const sender = f.player.getPacketSender();
  const { sendAreaSound, sendGraphic, sendProjectile } = sender;
  sender.sendAreaSound = function (id, ...rest) { see("sound", id); return sendAreaSound.call(this, id, ...rest); };
  sender.sendGraphic = function (graphic, tile) { see("graphic", graphic.getId(), tile.getX(), tile.getY()); return sendGraphic.call(this, graphic, tile); };
  sender.sendProjectile = function (from, to, offset, end, id, ...rest) { see("bolt", id, to.getX(), to.getY(), end); return sendProjectile.call(this, from, to, offset, end, id, ...rest); };
  const round = createRound(() => rolls.length ? rolls.shift() : 0);
  const creature = () => core.World.getNpcsNear(new core.Location(...HOME), 12).find((npc) => CREATURE_IDS.includes(npc.getId()));
  let known = null;
  t.after(() => { for (let i = 0; i < 30; i++) round(); });
  return {
    f, malignius, seen, creature,
    fungus: (x, y) => core.ObjectManager.exists(FUNGUS, new core.Location(x, y, 0)),
    run(count) {
      for (let i = 0; i < count; i++) {
        tick++;
        round();
        const npc = creature();
        if (npc && npc !== known) { known = npc; see("comes", npc.getId(), npc.getLocation().getX(), npc.getLocation().getY(), npc.getForcedChat()); }
        else if (!npc && known) { known = null; see("goes"); }
        core.World.process();
      }
    },
  };
}

/** The first of the free tiles round HOME that a roll of 0 takes: three west, three south. */
const TILE = [2988, 3266];

test("the server starts his round, and he casts on every 101st tick of it", (t) => {
  const { malignius } = scene(t, []);
  const casts = [];
  let tick = 0;
  malignius.forceChat = (text) => { if (text.startsWith("Da mihi") || text.startsWith("Veni")) casts.push(tick); };
  for (tick = 1; tick <= 3 * CAST_EVERY + 30; tick++) serverRound.execute();
  assert.deepEqual(casts, [101, 202, 303]);
});

test("a failed summoning: the bolt, the fungus where it lands and his curse, and it is gone 24 ticks later", (t) => {
  const s = scene(t, [0, 0, 0.49, 0]);
  s.run(CAST_EVERY);
  assert.deepEqual(s.seen.splice(0), [[0, "he", "Da mihi potentiam!"], [0, "he", 811], [0, "sound", 229], [0, "bolt", 100, ...TILE, 86]]);
  s.run(3);
  assert.deepEqual(s.seen.splice(0), [[3, "graphic", 78, ...TILE], [3, "sound", 2581], [3, "he", "Curses - more fungi!"]]);
  assert.ok(s.fungus(...TILE));
  s.run(23);
  assert.ok(s.fungus(...TILE), "26 ticks from the cast");
  s.run(1);
  assert.ok(!s.fungus(...TILE), "27 ticks from the cast");
  s.run(3);
  assert.deepEqual(s.seen, []);
});

for (const [index, [id, says, sound, fall]] of [[1784, "DUUUHHH", 905, 5587], [1785, "Krrrrsssss", 902, 5527], [1786, "OooOOOooooOOOOooo", 903, 5546], [1787, "Krrrrsssss", 904, 5527]].entries()) {
  test(`a creature raised (${id}): it comes where the bolt lands, walks to him, falls apart and leaves smoke`, (t) => {
    const s = scene(t, [0, 0.5, 0.5, index / CREATURES.length]);
    s.run(CAST_EVERY + 3);
    assert.deepEqual(s.seen.splice(0).slice(4), [[3, "graphic", 78, ...TILE], [3, "sound", sound], [3, "comes", id, ...TILE, says]]);
    const npc = s.creature();
    s.run(2);
    assert.deepEqual([npc.getLocation().getX(), npc.getLocation().getY()], TILE, "it stands still at first");
    s.run(18);
    assert.equal(npc.getLocation().getDistance(s.malignius.getLocation()), 1, "beside him");
    const animations = [];
    const { performAnimation } = npc;
    npc.performAnimation = function (animation) { animations.push(animation.getId()); return performAnimation.call(this, animation); };
    s.run(1);
    assert.deepEqual(animations, [fall]);
    s.malignius.setLocation(s.malignius.getLocation().transform(0, 2)); // he walks on as it falls apart
    s.run(2);
    assert.ok(s.creature() === npc, "26 ticks from the cast");
    assert.equal(npc.getLocation().getDistance(s.malignius.getLocation()), 1, "still walking with him at 25 and 26");
    const at = [npc.getLocation().getX(), npc.getLocation().getY()];
    s.run(1);
    assert.ok(!s.creature() && !npc.isRegistered(), "27 ticks from the cast");
    s.run(3);
    assert.deepEqual(s.seen, [[27, "goes"], [28, "graphic", 188, ...at], [28, "sound", 1930]]);
  });
}

test("no creature can be attacked, and one killed by force leaves nothing behind", async (t) => {
  for (const index of CREATURES.keys()) {
    const s = scene(t, [0, 0.5, 0.5, index / CREATURES.length]), { player } = s.f;
    s.run(CAST_EVERY + 6);
    const npc = s.creature(), before = npc.getHitpoints();
    assert.equal(npc.getId(), CREATURE_IDS[index]);
    player.setLocation(npc.getLocation().transform(1, 0));
    for (let clickType = 1; clickType <= 5; clickType++) {
      await s.f.connection.dispatch([{ type: "npc_option", index: npc.getIndex(), clickType }]);
      s.run(1);
      assert.ok(!player.getCombat().getTarget(), `option ${clickType}`);
    }
    assert.equal(NPCOptionPacketListener.castSpell(player, npc.getIndex(), 1152), false, "Wind Strike");
    assert.equal(npc.getHitpoints(), before);
    const items = core.World.getItems().length;
    npc.setHitpoints(0);
    npc.appendDeath();
    s.run(60);
    assert.ok(!s.creature(), "it doesn't come back");
    assert.equal(core.World.getItems().length, items);
  }
});

const FIRE = 26185;
function fireAt(t, x, y) {
  const fire = new core.GameObject(FIRE, new core.Location(x, y, 0), 10, 0, null);
  core.ObjectManager.register(fire, true);
  t.after(() => core.ObjectManager.deregister(fire, true));
  return () => core.MapObjects.get(FIRE, fire.getLocation(), null) != null;
}

test("a tile with a fire on it is not cast at", (t) => {
  const burning = fireAt(t, ...TILE);
  const s = scene(t, [0, 0, 0.49, 0]);
  s.run(CAST_EVERY);
  assert.notDeepEqual(s.seen.find(([, what]) => what === "bolt").slice(3, 5), TILE);
  s.run(40);
  assert.ok(burning(), "the fire is left");
});

test("a fire lit under the bolt stays, and a creature comes instead of a fungus", (t) => {
  const s = scene(t, [0, 0, 0.49, 0]);
  s.run(CAST_EVERY);
  const burning = fireAt(t, ...TILE);
  s.run(3);
  assert.ok(s.creature(), "a creature");
  assert.ok(core.MapObjects.get(FUNGUS, new core.Location(...TILE, 0), null) == null, "no fungus on it");
  assert.ok(burning(), "the fire is left");
});

test("he casts two or three tiles away, never beside him or on a tile that is taken up", (t) => {
  const s = scene(t, []), landed = new Set();
  const { sendProjectile } = s.f.player.getPacketSender();
  s.f.player.getPacketSender().sendProjectile = function (from, to, offset, end, ...rest) {
    const away = Math.max(Math.abs(to.getX() - from.getX()), Math.abs(to.getY() - from.getY()));
    assert.equal(end, { 2: 76, 3: 86 }[away]);
    assert.ok(!core.RegionManager.blocked(to, null));
    landed.add(`${to.getX()},${to.getY()}`);
    return sendProjectile.call(this, from, to, offset, end, ...rest);
  };
  for (let roll = 0; roll < 40; roll++) {
    let first = true;
    const round = createRound(() => { if (!first) return 0; first = false; return roll / 40; });
    for (let i = 0; i < CAST_EVERY + 30; i++) round();
  }
  assert.ok(landed.size > 20, `${landed.size} tiles`);
});
