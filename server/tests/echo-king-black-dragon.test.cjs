// Run after `yarn build`: node --test tests/echo-king-black-dragon.test.cjs
// The Echo King Black Dragon's fight (plugins/bosses/kingblackdragon/Echo.KingBlackDragon.js; Wiki: King Black Dragon
// (Echo)): the six breaths, the brood at half health and the shield, the enrage, and the normal one left alone.
const assert = require("node:assert/strict");
const path = require("node:path");
const { test, before } = require("node:test");
process.env.DISABLE_PLAYER_BOTS = "1";

const { Server } = require("../dist/Server");
Server.installProductionPathResolver();
const { CachePipeline } = require("../dist/game/cache/CachePipeline");
const { PluginManager } = require("../dist/plugins/PluginManager");
const { Player } = require("../dist/game/entity/impl/player/Player");

let core;
let Echo;
let BossMethod;
const Pacts = require("../plugins/modes/leaguepacts/Common.LeaguePacts");
const { World } = require("../dist/game/World");
const handlers = { attackSpeed: null, death: null, providers: [] };
const lent = { drained: [], frozen: [], removed: [] };

before(async () => {
  await CachePipeline.initialize(path.resolve(__dirname, ".."));
  core = PluginManager.getCoreApi();
  core.RegionManager.init();
  const api = PluginManager.createApi("EchoKbdTest");
  api.onCustomEvent("league:profile", (query) => { query.league = 6; });
  Pacts.init(api);
  require("../plugins/modes/leaguepacts/Melee.LeaguePacts")(api);
  require("../plugins/bosses/KingBlackDragon.plugin").register({
    ...api,
    onNpcDeath: (handler) => { handlers.death = handler; },
    registerNpcCombatMethodProvider: (ids, method) => {
      if (ids.includes(core.NpcIdentifiers.KING_BLACK_DRAGON)) BossMethod = method;
    },
  });
  Echo = require("../plugins/bosses/kingblackdragon/Echo.KingBlackDragon");
  Echo.init({
    core,
    onAttackSpeed: (handler) => { handlers.attackSpeed = handler; },
    onCustomEvent() {}, // The real plugin above registered it.
    removeNpc: (npc) => { lent.removed.push(npc); api.removeNpc(npc); },
    registerNpcCombatMethodProvider: (ids, method) => handlers.providers.push({ ids, method }),
    spawnNpc: ({ id, x, y }) => { const npc = core.NPC.create(id, new core.Location(x, y, 0)); npc.setRegistered(true); return npc; },
  }, {
    drain: (player, amount) => lent.drained.push(amount),
    freeze: (player, ticks) => lent.frozen.push(ticks),
    envenom: (player) => core.CombatFactory.poisonEntity(player, 6, 2),
    dragonfire: () => 10,
  });
});

const KBD = () => core.NpcIdentifiers.KING_BLACK_DRAGON;

/** A real player on a tile with a hit queue that records what is dealt, and a session around a real dragon. */
function fight(x = 2270, y = 4690) {
  const player = new Player(null);
  player.setLocation(new core.Location(x, y, 0));
  player.setIndex(3);
  player.needsPlacement = false;
  player.getSkillManager().setCurrentLevels(core.Skill.HITPOINTS, 99, false);
  const graphics = [], shots = [];
  const sender = new Proxy({
    sendGraphic: (graphic, tile) => graphics.push([graphic.id, tile.getX(), tile.getY()]),
    sendProjectile: (from, to, _offset, end, id, _height, landing, lock, start) =>
      shots.push({ x: to.getX(), y: to.getY(), id, start, end, lock, landing }),
  }, { get: (obj, name) => obj[name] ?? (() => sender) });
  player.getPacketSender = () => sender;
  player.messages = [];
  player.sendMessage = (text) => player.messages.push(text);
  const dealt = [], splats = [];
  const queue = player.getCombat().getHitQueue();
  queue.addPendingDamage = (damages) => {
    dealt.push(...damages.map((damage) => damage.getDamage()));
    splats.push(...damages.map((damage) => damage.getSplatType(true)));
  };
  const npc = core.NPC.create(KBD(), new core.Location(2269, 4697, 0));
  npc.setRegistered(true);
  npc.setMaxHitpoints(840);
  npc.setHitpoints(840);
  const area = new core.PrivateArea([new core.Boundary(2240, 2303, 4672, 4735, 0)]);
  area.add(player);
  area.add(npc);
  const session = { player, npc, ended: false, area };
  npc.__kbdEchoSession = session;
  Echo.begin(session);
  return { player, npc, session, dealt, splats, graphics, shots };
}

const ticks = (count) => { for (let i = 0; i < count; i++) core.TaskManager.process(); };

test("the six breaths, and the shapes of the blast and the shock", () => {
  assert.deepEqual(Echo.ATTACKS, ["standard", "explosive", "shock", "ice", "toxic", "corrupt"]);
  const centre = { x: 10, y: 10 };
  assert.equal(Echo.xTiles(centre, false).length, 5, "an X, 3x3: the centre and its four diagonals");
  assert.equal(Echo.xTiles(centre, true).length, 9, "enraged: an X, 5x5");
  assert.equal(Echo.crossTiles(centre).length, 5, "the shock's cross");
  assert.ok(Echo.xTiles(centre, false).every((tile) => Math.abs(tile.x - 10) === Math.abs(tile.y - 10)));
});

test("explosive dragonfire hurts the player who stays on the tile and misses one who steps away", () => {
  const stayer = fight();
  stayer.session.attack = "explosive";
  Echo.start(stayer.session, stayer.npc, stayer.player);
  ticks(5);
  assert.equal(stayer.dealt.length, 1);
  assert.ok(stayer.dealt[0] >= 12 && stayer.dealt[0] <= 18, "about 15");
  const mover = fight();
  mover.session.attack = "explosive";
  Echo.start(mover.session, mover.npc, mover.player);
  mover.player.setLocation(new core.Location(2273, 4690, 0));
  ticks(5);
  assert.deepEqual(mover.dealt, [], "moved off the X before it landed");
});

test("the enrage reaches breaths already in the air (Wiki: mid-flight)", () => {
  const blast = fight();
  blast.session.attack = "explosive";
  Echo.start(blast.session, blast.npc, blast.player);
  blast.player.setLocation(new core.Location(2272, 4692, 0)); // two tiles diagonal: inside the 5x5 X only
  blast.session.enraged = true;
  ticks(5);
  assert.equal(blast.dealt.length, 1, "the enraged X, not the 3x3 the breath left with");
  const shock = fight();
  lent.drained.length = 0;
  shock.session.attack = "shock";
  Echo.start(shock.session, shock.npc, shock.player);
  shock.session.enraged = true;
  ticks(20);
  assert.equal(lent.drained.length, 12, "the longer shock");
});

test("shocking breath drains 7 from every stat each tick the player stands in it, 3 ticks (12 enraged)", () => {
  const normal = fight();
  lent.drained.length = 0;
  normal.session.attack = "shock";
  Echo.start(normal.session, normal.npc, normal.player);
  ticks(8);
  assert.deepEqual(lent.drained, [7, 7, 7], "three ticks");
  assert.deepEqual(normal.dealt, [7, 7, 7], "Hitpoints drain once per tick through combat");
  const enraged = fight();
  enraged.session.enraged = true;
  lent.drained.length = 0;
  enraged.session.attack = "shock";
  Echo.start(enraged.session, enraged.npc, enraged.player);
  ticks(20);
  assert.equal(lent.drained.length, 12, "twelve ticks once enraged");
  assert.deepEqual(enraged.dealt, Array(12).fill(7));
});

test("icy breath freezes a player left on the tile; toxic breath envenoms and splashes droplets; corrupting breath turns prayers off", () => {
  const icy = fight();
  lent.frozen.length = 0;
  icy.session.attack = "ice";
  Echo.start(icy.session, icy.npc, icy.player);
  ticks(4);
  assert.deepEqual(lent.frozen, [10]);
  const moved = fight();
  lent.frozen.length = 0;
  moved.session.attack = "ice";
  Echo.start(moved.session, moved.npc, moved.player);
  moved.player.setLocation(new core.Location(2272, 4690, 0));
  ticks(4);
  assert.deepEqual(lent.frozen, [], "one tile away is enough");
  const venom = fight();
  venom.session.attack = "toxic";
  Echo.start(venom.session, venom.npc, venom.player);
  ticks(5);
  assert.equal(venom.player.isVenomed(), true, "the glob envenoms on contact");
  venom.session.ended = true;
  const prayers = fight();
  let deactivated = 0;
  const original = core.PrayerHandler.deactivatePrayers;
  core.PrayerHandler.deactivatePrayers = () => { deactivated++; };
  try {
    prayers.session.attack = "corrupt";
    Echo.start(prayers.session, prayers.npc, prayers.player);
    prayers.player.setLocation(new core.Location(2272, 4690, 0));
    ticks(2);
    assert.equal(deactivated, 0);
    ticks(1);
  } finally {
    core.PrayerHandler.deactivatePrayers = original;
  }
  assert.equal(deactivated, 1);
  assert.match(prayers.player.messages.at(-1), /prayers have been disabled/);
});

test("at half health four Echo black dragons rise and the dragon takes no damage until they are dead, then it enrages", () => {
  const { session, npc } = fight();
  npc.setLocation(new core.Location(2274, 4693, 0)); // Lured away from spawn.
  npc.setHitpoints(430);
  ticks(1);
  assert.equal(session.risen, false, "just over half: not yet");
  const roll = () => new core.PendingHit(session.player, npc, core.CombatFactory.RANGED_COMBAT, { delay: 0, rollAccuracy: false, damage: 30 });
  const inFlight = roll();
  npc.setHitpoints(420);
  ticks(1);
  assert.equal(session.risen, true);
  assert.equal(session.dragons.length, 4);
  assert.equal(session.shielded, true);
  const [dragon] = session.dragons;
  assert.deepEqual([dragon.getMaxHitpoints(), dragon.getHitpoints()], [190, 190], "the Wiki's 190 hitpoints");
  assert.deepEqual(session.dragons.map((d) => [d.getLocation().getX(), d.getLocation().getY()]),
    [[2283, 4705], [2262, 4704], [2262, 4688], [2284, 4688]]);
  assert.equal(npc.isTakingNoDamage(), true);
  const blocked = new core.PendingHit(session.player, npc, core.CombatFactory.RANGED_COMBAT, { statusDamage: true, damage: 30, delay: 0 });
  blocked.setTotalDamage(40);
  assert.equal(blocked.getTotalDamage(), 0, "a later damage modifier cannot revive a shielded roll");
  npc.decrementHealth(new core.HitDamage(30, core.HitMask.RED));
  npc.decrementHealth(roll().getHits()[0]);
  assert.equal(npc.getHitpoints(), 420, "direct damage (burns, recoil, thralls) and new attacks are blocked");
  npc.decrementHealth(inFlight.getHits()[0]);
  assert.equal(npc.getHitpoints(), 390, "an attack already in the air when the brood rose still lands");
  for (const each of session.dragons.slice(1)) each.setHitpoints(0);
  ticks(1);
  assert.equal(npc.isTakingNoDamage(), true, "the last living dragon still shields the King");
  dragon.setHitpoints(0);
  ticks(1);
  assert.equal(npc.isTakingNoDamage(), false);
  npc.decrementHealth(new core.HitDamage(30, core.HitMask.RED));
  assert.equal(npc.getHitpoints(), 360);
  assert.equal(session.shielded, false);
  assert.equal(session.enraged, true);
  const speed = { attacker: npc, speed: 4 };
  handlers.attackSpeed(speed);
  assert.equal(speed.speed, 3, "attack speed 4 becomes 3");
  const other = { attacker: core.NPC.create(KBD(), new core.Location(2269, 4697, 0)), speed: 4 };
  handlers.attackSpeed(other);
  assert.equal(other.speed, 4, "a normal King Black Dragon keeps its speed");
});

test("the dragon's explosive blast and shock hurt the brood 15-20, and the Echo black dragons have a combat method", () => {
  const { session, npc, player } = fight();
  npc.setHitpoints(400);
  ticks(1);
  const [dragon] = session.dragons;
  const queue = dragon.getCombat().getHitQueue();
  const dealt = [];
  queue.addPendingDamage = (damages) => dealt.push(...damages.map((damage) => damage.getDamage()));
  const at = dragon.getLocation();
  player.setLocation(new core.Location(at.getX() + 1, at.getY() + 1, 0));
  session.attack = "explosive";
  Echo.start(session, npc, player);
  ticks(5);
  assert.ok(dealt.length >= 1 && dealt.every((amount) => amount >= 15 && amount <= 20), JSON.stringify(dealt));
  assert.deepEqual(handlers.providers[0].ids, [14146, 15610]);
});

test("only standard and corrupting fire follow the player, with fixed flight and hit delays in both phases", (t) => {
  const { session, player, npc, shots } = fight();
  t.mock.method(World, "forEachNetworkPlayer", (send) => send(player));
  const method = new BossMethod();
  const ids = { standard: 393, explosive: 393, shock: 396, ice: 395, toxic: 394, corrupt: 1471 };
  for (const enraged of [false, true]) {
    session.enraged = enraged;
    const delay = enraged ? 2 : 3;
    for (const attack of Echo.ATTACKS) {
      session.attack = attack;
      method.start(npc, player);
      const tracking = attack === "standard" || attack === "corrupt";
      assert.deepEqual(shots.at(-1), {
        x: 2270, y: 4690, id: ids[attack], start: 0, end: delay * 30,
        lock: tracking ? -4 : 0, landing: tracking ? 31 : 0,
      }, attack);
      const hits = method.hits(npc, player);
      assert.deepEqual(hits.map((hit) => hit.getDelay()), attack === "standard" ? [delay] : []);
    }
  }
  session.ended = true;
  ticks(3);
});

test("shock starts at impact, ice leaves a block even on a miss and both use the launch tile", () => {
  for (const enraged of [false, true]) {
    const { session, player, npc, graphics } = fight();
    session.enraged = enraged;
    session.attack = "shock";
    lent.drained.length = 0;
    Echo.start(session, npc, player);
    ticks(enraged ? 1 : 2);
    assert.deepEqual(graphics, []);
    assert.deepEqual(lent.drained, []);
    ticks(1);
    assert.deepEqual(lent.drained, [7]);
    assert.deepEqual(graphics, Echo.crossTiles({ x: 2270, y: 4690 }).map(({ x, y }) => [2429, x, y]));
    ticks(12);
    assert.equal(lent.drained.length, enraged ? 12 : 3);
    assert.equal(graphics.length, (enraged ? 12 : 3) * 5);
    session.attack = "ice";
    Echo.start(session, npc, player);
    player.setLocation(new core.Location(2271, 4690, 0));
    ticks(enraged ? 2 : 3);
    assert.deepEqual(graphics.at(-1), [369, 2270, 4690]);
    session.ended = true;
  }
});

test("venom splits on impact, lands two ticks later and each private pool lasts 150 ticks", (t) => {
  const { session, npc, player, graphics, shots } = fight();
  t.mock.method(World, "forEachNetworkPlayer", (send) => send(player));
  session.attack = "toxic";
  Echo.start(session, npc, player);
  ticks(2);
  assert.equal(session.pools.size, 0);
  ticks(1);
  assert.equal(session.pools.size, 1);
  assert.equal(shots.length, 5);
  for (const glob of shots.slice(1)) {
    assert.deepEqual([glob.id, glob.end, glob.lock], [2924, 60, 0]);
    assert.ok(Math.max(Math.abs(glob.x - 2270), Math.abs(glob.y - 4690)) <= 2);
  }
  ticks(1);
  assert.equal(session.pools.size, 1);
  ticks(1);
  assert.equal(session.pools.size, 5);
  assert.deepEqual(graphics, shots.slice(1).map(({ x, y }) => [2923, x, y]));
  assert.equal(session.area.getObjects().length, 5);
  assert.ok(session.area.getObjects().every((o) => o.getId() === 54148));
  ticks(147);
  assert.equal(session.pools.size, 5);
  ticks(1);
  assert.equal(session.pools.size, 4);
  ticks(2);
  assert.equal(session.area.getObjects().length, 0);
  session.area.destroy();
});

test("enraged venom covers ten tiles and death clears them even with another splash in flight", () => {
  const { session, npc, player } = fight();
  session.attack = "toxic";
  session.enraged = true;
  Echo.start(session, npc, player);
  ticks(4);
  assert.equal(session.pools.size, 10);
  Echo.start(session, npc, player);
  ticks(2);
  assert.equal(session.area.getObjects().length, 10, "the centre is refreshed in place");
  npc.setHitpoints(0);
  ticks(3);
  assert.equal(session.pools.size, 0);
  assert.equal(session.area.getObjects().length, 0);
  session.area.destroy();
});

test("venom protection still allows one floor hit per tick, including a pool refresh", () => {
  const { session, npc, player, dealt, splats } = fight();
  player.getCombat().getPoisonClock().protectBriefly(60, true);
  session.attack = "toxic";
  Echo.start(session, npc, player);
  ticks(3);
  assert.equal(dealt.length, 1);
  Echo.start(session, npc, player);
  ticks(3);
  assert.equal(player.isVenomed(), false);
  assert.equal(dealt.length, 4);
  assert.ok(dealt.every((amount) => amount === 4 || amount === 5));
  assert.deepEqual(splats, [5, 5, 5, 5]);
  player.setLocation(new core.Location(2274, 4690, 0));
  ticks(2);
  assert.equal(dealt.length, 4, "leaving the 5x5 area stops damage");
  player.setLocation(new core.Location(2270, 4690, 0));
  ticks(1);
  assert.equal(dealt.length, 5, "returning to a live pool hurts again");
  session.ended = true;
  ticks(1);
  session.area.destroy();
});

test("the brood can breathe from all four corners into the middle without extending the King's reach", () => {
  const { session, npc, player } = fight(2271, 4696);
  npc.setHitpoints(420);
  ticks(1);
  const breath = new handlers.providers[0].method();
  for (const dragon of session.dragons) {
    assert.equal(dragon.getCombat().resolveCanReachForCurrentCycle(breath, player), true);
  }
  assert.equal(new BossMethod().attackDistance(), 8);
  session.ended = true;
});

test("an Echo black dragon melees a player under it or within halberd range, walks up to one it can't reach, and breathes at any other", () => {
  const { session, npc, player } = fight(2271, 4696);
  npc.setHitpoints(420);
  ticks(1);
  const [dragon] = session.dragons;
  const { CombatType } = core;
  const at = dragon.getLocation(), size = dragon.getSize();
  const method = new handlers.providers[0].method();
  dragon.getCombat().setTarget?.(player);
  dragon.getCombat().getTarget = () => player;
  for (const [tiles, type, reach, reaches] of [
    [0, CombatType.MELEE, 1, false], [1, CombatType.MELEE, 1, true], [2, CombatType.MELEE, 1, false],
    [3, CombatType.MAGIC, 13, true], [1, CombatType.MELEE, 1, true], [6, CombatType.MAGIC, 13, true],
  ]) {
    player.setLocation(new core.Location(tiles ? at.getX() - tiles : at.getX() + 1, at.getY() + 1, 0));
    assert.equal(dragon.calculateDistance(player), tiles, `size ${size}`);
    for (let i = 0; i < 20; i++) {
      assert.equal(method.attackDistance(dragon), reach, `${tiles} tiles away`);
      assert.equal(method.type(), type, `${tiles} tiles away`);
    }
    assert.equal(dragon.getCombat().resolveCanReachForCurrentCycle(method, player), reaches, `${tiles} tiles away`);
  }
  session.ended = true;
});

test("the risen dragons melee as hard as an ordinary black dragon", () => {
  const { session, npc } = fight();
  npc.setHitpoints(420);
  ticks(1);
  assert.deepEqual(session.dragons.map((dragon) => dragon.getCurrentMaxHit(core.CombatType.MELEE)), [21, 21, 21, 21]);
  session.ended = true;
});

test("a King killed by an attack in the air takes its living brood with it, so the next fight starts clean", () => {
  const { session, npc } = fight();
  npc.setHitpoints(420);
  ticks(1);
  const brood = [...session.dragons];
  for (const dragon of brood) session.area.add(dragon);
  brood[0].setHitpoints(0); // Dying already: left to its own death.
  handlers.death({ npc: brood[0] });
  assert.equal(session.dragons.length, 4, "a brood death clears nothing");
  npc.setHitpoints(0);
  handlers.death({ npc });
  assert.equal(session.completed, true);
  assert.equal(session.dragons.length, 0);
  assert.deepEqual(brood.map((dragon) => lent.removed.includes(dragon)), [false, true, true, true], "the living three leave the world");
  assert.deepEqual(brood.map((dragon) => dragon.getPrivateArea() === session.area), [true, false, false, false]);
  session.ended = true;
  session.area.destroy();
});

test("the blast, shock and pools never roll the poisonous King's own poison", (t) => {
  new (require("../dist/game/definition/loader/impl/NpcDefinitionLoader").NpcDefinitionLoader)().load();
  t.mock.method(Math, "random", () => 0); // The poison roll always succeeds.
  for (const attack of ["explosive", "shock", "toxic"]) {
    const { session, npc, player, dealt } = fight();
    assert.equal(npc.getCurrentDefinition().isPoisonous(), true);
    session.attack = attack;
    Echo.start(session, npc, player);
    ticks(5);
    assert.ok(dealt.length > 0, attack);
    assert.equal(player.isPoisoned() && !player.isVenomed(), false, attack);
    assert.equal(player.isVenomed(), attack === "toxic", attack);
    assert.ok(!player.messages.some((text) => text === "You have been poisoned!"), attack + ": " + player.messages);
    if (attack === "explosive") {
      // The King's other hits keep the shared roll.
      const { CombatFactory, PendingHit } = core;
      CombatFactory.executeHit(new PendingHit(npc, player, CombatFactory.MAGIC_COMBAT, { delay: 0, rollAccuracy: false, damage: 1, experience: false, handleAfterHitEffects: false }));
      assert.equal(player.isPoisoned(), true);
    }
    session.ended = true;
    ticks(1);
    session.area.destroy();
  }
});

test("the King's blast, shock pulses and occupied pools each trigger Thorns and shield reflect", (t) => {
  t.mock.method(Math, "random", () => 0); // Force shield reflect when owned.
  for (const effect of ["talent_thorns_damage", "talent_shield_reflect"]) {
    const pact = Pacts.nodes.find((node) => node.varbit === effect);
    for (const attack of ["explosive", "shock", "toxic"]) {
      const { session, npc, player, dealt, splats } = fight();
      player.getEquipment().setItem(core.Equipment.SHIELD_SLOT, new core.Item(core.ItemIdentifiers.RUNE_KITESHIELD, 1));
      player.getSkillManager().setCurrentLevels(core.Skill.DEFENCE, 99, false);
      Pacts.save(player, [pact.index]);
      const answers = [];
      npc.getCombat().getHitQueue().addPendingDamage = (hits) => answers.push(...hits);
      session.attack = attack;
      Echo.start(session, npc, player);
      ticks(5);
      const count = attack === "explosive" ? 1 : 3;
      assert.equal(answers.length, count, effect + " " + attack);
      assert.ok(answers.every((hit) => hit.isReflected() && hit.getSource() === player));
      if (effect === "talent_shield_reflect") {
        assert.deepEqual(dealt, Array(count).fill(0));
        assert.deepEqual(splats, Array(count).fill(18));
        const [min, max] = attack === "explosive" ? [12, 18] : attack === "shock" ? [7, 7] : [4, 5];
        assert.ok(answers.every((hit) => hit.getDamage() >= min && hit.getDamage() <= max));
      } else {
        assert.ok(dealt.every((amount) => amount > 0));
        assert.ok(answers.every((hit) => hit.getDamage() === pact.value));
      }
      session.ended = true;
      ticks(1);
      session.area.destroy();
    }
  }
});
