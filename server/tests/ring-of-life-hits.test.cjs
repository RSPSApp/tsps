// Run after `yarn build`: node --test tests/ring-of-life-hits.test.cjs
// Which hits set off the ring of life and the Defence cape, and when it is used up: real players, monsters, items and
// fights with every plugin loaded. Rules: the Wiki's Ring of life, Passive effect and Sulphur Nagua pages, and
// rsprox 224/01503 (normal world, t531-534 and t1232-1235) and 234/00832 (Grid Master world, t22-25).
const assert = require('node:assert/strict');
const { after, before, beforeEach, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');

const HERE = [3256, 3270], LUMBRIDGE = [3222, 3218];
const WILDERNESS_30 = [3100, 3759], WILDERNESS_31 = [3100, 3767];
const CAMP = [2063, 6435], YAMAS_DOMAIN = [1440, 10080];
const CATHEDRAL = [2656, 6380], PRISON = [3039, 6440];
const RING_LINE = 'Your ring of life saves you and is destroyed in the process.';
const CAPE_LINE = 'Your cape saves you.';
const plugin = (file) => require(`../plugins/${file}`);
let core, api, ids, it;
/** What a test has decided a hit on `it` does, by the hit's source. */
let dice = null;
/** The player a test has made teleports be refused for, with a line and a box; `asked` counts. */
let kept = null;
/** How a test has set its player's escape crystal. */
let crystalSet = {};

before(async () => {
  ({ core, api } = await World.start([HERE, LUMBRIDGE, WILDERNESS_30, WILDERNESS_31, CAMP, [2077, 6372], YAMAS_DOMAIN,
    CATHEDRAL, [2656, 6360], PRISON]));
  new NpcDefinitionLoader().load(); // the monsters' combat stats
  ids = core.ItemIdentifiers;
  api.onCustomEvent('combat:damage-apply', ({ target, hit }) => {
    if (target === it && dice && hit.getSource() === dice.npc) hit.setDamage(dice.damage);
  });
  api.onCustomEvent('escape-crystal:settings', (request) => {
    if (request.player === crystalSet.player) Object.assign(request, crystalSet.set);
  });
  // As a Hardcore World answers.
  api.onCustomEvent('escape-crystal:anywhere', (query) => { if (query.player === crystalSet.player && crystalSet.anywhere) query.allowed = true; });
  api.onCanTeleport((event) => {
    if (event.player !== kept?.player) return;
    kept.asked++;
    event.player.sendMessage('You cannot leave.');
    event.player.getDialogueManager().startDialogues(new core.DialogueChainBuilder().add(new core.StatementDialogue(0, 'You cannot leave.')));
    event.allow = false;
  });
});
after(() => World.stop());

beforeEach((t) => { it = fresh(t); });

function fresh(t, at = HERE, ...worn) {
  dice = kept = null;
  const player = World.player(t, at);
  World.wear(player, ...(worn.length ? worn : ['RING_OF_LIFE']));
  World.tick();
  player.messages.length = 0;
  return player;
}

const red = (amount) => new core.HitDamage(amount, core.HitMask.RED);
const queue = (...hits) => it.getCombat().getHitQueue().addPendingDamage(hits);
const wearsRing = (player = it) => player.getEquipment().contains(ids.RING_OF_LIFE);
const standsAt = ([x, y], player = it) => player.getLocation().getX() === x && player.getLocation().getY() === y;
const said = (line, player = it) => player.messages.filter((each) => each === line).length;

/** The save, from the tick the hit landed: the ring stays on and nothing is said until the wearer lands, 3 ticks later. */
function saved(player = it, line = RING_LINE) {
  assert.ok(player.isTeleportingReturn(), 'the teleport starts with the hit');
  const worn = wearsRing(player);
  for (let tick = 0; tick < 2; tick++) {
    World.tick();
    assert.deepEqual([wearsRing(player), said(line, player), standsAt(LUMBRIDGE, player)], [worn, 0, false], 'not yet');
  }
  World.tick();
  assert.ok(standsAt(LUMBRIDGE, player), 'at the respawn point');
  assert.deepEqual([said(line, player), wearsRing(player)], [1, false]);
  World.tick(3);
  assert.equal(said(line, player), 1, 'once');
  assert.ok(!player.busy() && !player.getMovementQueue().isMovementBlocked(), 'and free');
}

/** Nothing comes of it: no teleport, no ring used, no line. */
function notSaved(player = it, ticks = 5) {
  const at = [player.getLocation().getX(), player.getLocation().getY()];
  for (let tick = 0; tick < ticks; tick++) {
    assert.ok(!player.isTeleportingReturn(), 'no teleport');
    World.tick();
  }
  assert.ok(standsAt(at, player), 'still there');
  assert.deepEqual([said(RING_LINE, player), said(CAPE_LINE, player)], [0, 0]);
}

function monster(t, name, [x, y] = HERE) {
  const npc = api.spawnNpc({ id: core.NpcIdentifiers[name], x: x + 1, y, z: 0, wanderRadius: 0 });
  assert.ok(npc, name);
  t.after(() => { api.removeNpc(npc); World.tick(); });
  World.tick(2);
  return npc;
}

test('a hit a script queues sets it off, and the ring goes as the wearer lands', () => {
  queue(red(90));
  World.tick();
  assert.equal(it.getHitpoints(), 9);
  saved();
  assert.equal(it.getHitpoints(), 9, 'it heals nothing');
});

test('exactly 10% of the maximum does it, one more does not', () => {
  it.getSkillManager().setMaxLevels(core.Skill.HITPOINTS, 70, false);
  it.setHitpoints(70);
  queue(red(62));
  World.tick();
  notSaved();
  assert.equal(it.getHitpoints(), 8);
  queue(red(1));
  World.tick();
  saved();
});

/** Into the Leviathan's fight, by her own ways in. */
function meetLeviathan() {
  const Site = plugin('bosses/leviathan/Site.Leviathan');
  Site.travel({ player: it, objectId: 49212 });
  World.tick(6);
  Site.climb({ player: it, objectId: plugin('bosses/leviathan/Common.Leviathan').ids.locs.entry });
  assert.ok(World.until(() => Site.sessionOf(it)?.fight?.boss?.isRegistered(), 20), 'she is there');
  return Site.sessionOf(it).fight;
}

test("the Leviathan's own attacks save the wearer out of her fight, which ends", (t) => {
  const Site = plugin('bosses/leviathan/Site.Leviathan');
  it = fresh(t, CAMP);
  const fight = meetLeviathan();
  assert.ok(World.until(() => {
    if (it.getHitpoints() < 99) return true;
    it.setHitpoints(99);
    return false;
  }, 40), 'her first hit');
  it.setHitpoints(9); // the next of hers leaves less, or is blocked and does 0
  assert.ok(World.until(() => {
    if (it.isTeleportingReturn()) return true;
    if (it.getHitpoints() < 40) it.setHitpoints(40);
    dice = { npc: fight.boss, damage: 32 };
    return false;
  }, 40), 'one of hers sets it off');
  dice = null;
  World.tick(3);
  assert.ok(standsAt(LUMBRIDGE));
  assert.deepEqual([said(RING_LINE), wearsRing(), it.getHitpoints() > 0], [1, false, true]);
  World.tick(2);
  assert.equal(Site.sessionOf(it), null, 'the island is closed');
  assert.ok(fight.stopped && !fight.boss.isRegistered(), 'and she is gone');
  const left = it.getHitpoints();
  World.tick(15);
  assert.ok(standsAt(LUMBRIDGE) && it.getHitpoints() >= left, 'nothing of the fight follows them');
});

test("a monster's ordinary attack still does it, once", (t) => {
  const npc = monster(t, 'GUARD');
  dice = { npc, damage: 90 };
  npc.getCombat().attack(it);
  assert.ok(World.until(() => it.getHitpoints() < 99, 10), 'the guard hits');
  assert.equal(it.getHitpoints(), 9);
  saved();
});

test('hits of one tick that only together leave 10% or less do it', () => {
  queue(red(45), red(45));
  World.tick();
  assert.equal(it.getHitpoints(), 9);
  saved();
});

test('the rest of the attack that set it off does not land (Wiki: Sulphur Nagua)', (t) => {
  const npc = monster(t, 'SULPHUR_NAGUA_2');
  it.setHitpoints(14);
  dice = { npc, damage: 6 };
  npc.getCombat().attack(it);
  assert.ok(World.until(() => it.getHitpoints() < 14, 10), 'the nagua hits');
  assert.equal(it.getHitpoints(), 8, 'only the first of its two splats');
  saved();
  assert.equal(it.getHitpoints(), 8);
});

test("a special's splats still on their way go with it; a hit a script queued lands", (t) => {
  const victim = it = fresh(t, WILDERNESS_30);
  const attacker = World.player(t, [WILDERNESS_30[0] + 1, WILDERNESS_30[1]]);
  World.wear(attacker, 'DRAGON_CLAWS');
  World.fixDice(attacker, victim, [80, 11, 3, 2]); // two splats now, two a tick later
  attacker.getCombat().attack(victim);
  World.armSpecial(attacker);
  assert.ok(World.until(() => victim.getHitpoints() < 99, 10), 'the claws hit');
  assert.equal(victim.getHitpoints(), 8);
  queue(red(1));
  World.tick();
  assert.equal(victim.getHitpoints(), 7, 'the claws are done, the other hit is not');
  World.tick(2);
  assert.ok(standsAt(LUMBRIDGE));
  assert.equal(victim.getHitpoints(), 7);
});

test('the rest of an attack that began a tick earlier lands, whether it or the hit that saves comes first', (t) => {
  for (const restFirst of [false, true]) {
    const victim = it = fresh(t, WILDERNESS_30);
    const attacker = World.player(t, [WILDERNESS_30[0] + 1, WILDERNESS_30[1]]);
    World.wear(attacker, 'DRAGON_CLAWS');
    World.fixDice(attacker, victim, [1, 1, 3, 2]);
    attacker.getCombat().attack(victim);
    World.armSpecial(attacker);
    assert.ok(World.until(() => victim.getHitpoints() < 99, 10), 'the claws hit');
    victim.setHitpoints(50);
    const later = () => queue(red(41));
    if (restFirst) core.TaskManager.submit(new core.CountdownTask(victim, 1, later)); // after the claws' own task
    else later();
    const landed = [];
    api.onCustomEvent('combat:hit-landed', ({ target, hit }) => { if (target === victim) landed.push(hit.getDamage()); });
    World.tick();
    assert.deepEqual(landed, restFirst ? [3, 2, 41] : [41, 3, 2]);
    assert.equal(victim.getHitpoints(), 4);
    assert.ok(victim.isTeleportingReturn());
    World.tick(3);
    assert.deepEqual([standsAt(LUMBRIDGE), victim.getHitpoints(), wearsRing(victim)], [true, 4, false]);
  }
});

test('of the attacks due on one tick, those after the one that set it off do not land; what a script queued does', (t) => {
  const { CombatFactory, PendingHit } = core;
  const [first, second] = [monster(t, 'GUARD'), monster(t, 'GUARD', [HERE[0] + 1, HERE[1]])];
  const attack = (npc, damage) => it.getCombat().getHitQueue().addPendingHit(
    new PendingHit(npc, it, CombatFactory.getMethod(npc), { delay: 1, rollAccuracy: false, damage }), core.World.getProcessCycle() + 1);
  it.setHitpoints(50);
  attack(first, 44);
  attack(second, 8);
  World.tick();
  assert.equal(it.getHitpoints(), 6, 'the second is as late as one on the next tick');
  saved();
  assert.equal(it.getHitpoints(), 6);

  it = fresh(t);
  it.setHitpoints(50);
  attack(second, 1); // before it: lands, and is counted
  attack(first, 43);
  api.onCustomEvent('combat:hit-landed', ({ target, hit }) => { if (target === it && hit.getDamage() === 43) queue(red(2)); });
  World.tick();
  assert.equal(it.getHitpoints(), 4);
  saved();
});

test('an open window does not stop it, a hit of its own script has not closed one', (t) => {
  for (const window of [84, 12, 595]) { // worn stats, bank, world map
    it = fresh(t);
    it.getPacketSender().sendInterface(window);
    World.tick();
    assert.ok(it.busy() && it.getInterfaceId() === window);
    queue(red(90));
    World.tick();
    saved();
  }

  it = fresh(t); // where the place refuses the teleport, the window is left alone
  const refused = it;
  api.onCustomEvent('teleport:can-start', (request) => { if (request.player === refused) request.allow = false; });
  it.getPacketSender().sendInterface(84);
  queue(red(90));
  notSaved();
  assert.equal(it.getInterfaceId(), 84);
});

test('a hit for 0 does it for a wearer already that low (Wiki: Passive effect)', (t) => {
  it.setHitpoints(9);
  World.tick(3);
  assert.ok(!it.isTeleportingReturn(), 'being low is not enough');
  const npc = monster(t, 'GUARD');
  dice = { npc, damage: 0 };
  npc.getCombat().attack(it);
  assert.ok(World.until(() => it.isTeleportingReturn(), 10), 'the block sets it off');
  assert.equal(it.getHitpoints(), 9);
  saved();
});

test("a monster's hit that Dinh's bulwark on Block takes to 0 is a hit for 0; one called off, or a bleed's, is not", (t) => {
  const { bossHit } = plugin('minigames/toa/Shared.TombsOfAmascut');
  const onBlock = () => {
    it = fresh(t, HERE, 'RING_OF_LIFE', 'DINHS_BULWARK');
    it.setFightType(core.FightType.BULWARK_BLOCK);
    World.tick(8);
    it.setHitpoints(9);
  };
  const landed = [];
  api.onCustomEvent('combat:hit-landed', ({ target, hit }) => { if (target === it) landed.push(hit.getDamage()); });
  for (const [name, hit, saves] of [
    ['cut as it lands', () => queue(red(1).markMonsterHit()), true],
    ['cut as it is dealt', () => assert.equal(bossHit(it, 1), 0), true],
    ["a monster's attack", () => {
      const npc = monster(t, 'GUARD');
      it.getCombat().getHitQueue().addPendingHit(new core.PendingHit(npc, it, core.CombatFactory.getMethod(npc),
        { delay: 1, rollAccuracy: false, damage: 1 }), core.World.getProcessCycle() + 1);
    }, true],
    ['called off', () => {
      const hit = red(20).markMonsterHit();
      queue(hit);
      hit.cancel();
    }, false],
    ["a boss's bleed", () => assert.equal(bossHit(it, 1, { carried: true }), 0), false],
  ]) {
    onBlock();
    hit();
    landed.length = 0;
    World.tick();
    assert.deepEqual([landed, it.getHitpoints(), it.isTeleportingReturn()], [[0], 9, saves], name);
    if (saves) saved();
    else notSaved();
  }
});

/**
 * The wearer, left on 9 Hitpoints, strikes the boss down on a tick on which one of its own hits waits for them.
 * `twice`: the first time only starts its last phase. `landed`: what its hits did to them from then on.
 */
function killWithOneWaiting(fight, twice) {
  const { boss } = fight, waits = it.getCombat().getHitQueue().pendingDamage, landed = [];
  let killed = false;
  dice = { npc: boss, damage: 1 };
  api.onCustomEvent('combat:hit-landed', ({ target, hit }) => {
    if (killed && target === it && hit.getSource() === boss) landed.push(hit.getDamage());
  });
  // It runs after the fight's own turn, and before the boss's, in which the wearer's hit lands.
  core.TaskManager.submit(new (class extends core.Task {
    execute() {
      if (killed || !boss.isRegistered()) return void this.stop();
      it.setHitpoints(99);
      if (!twice || fight.enraged) {
        fight.hitWearer?.();
        if (!waits.some((hit) => hit.getSource() === boss && hit.getDamage() > 0)) return;
        killed = true;
        dice = null;
        it.setHitpoints(9);
      }
      boss.getCombat().getHitQueue().addPendingDamage([red(boss.getHitpoints()).setSource(it)]);
    }
  })(1, it, false));
  assert.ok(World.until(() => killed, 150), 'one of its hits waits');
  World.until(() => landed.length > 0, 2); // a stalled one arrives once the stall is over
  return { fight, landed };
}

for (const [name, at, meet] of [
  ['the Leviathan', CAMP, () => {
    const fight = meetLeviathan(), { hazards } = fight;
    // A rock of her roar shatters over the wearer.
    fight.at(5, () => hazards.breakOver(hazards.playerTile().join(), 20));
    return fight;
  }],
  ['the Whisperer', CATHEDRAL, () => {
    const Site = plugin('bosses/whisperer/Site.Whisperer');
    Site.enter(it, false);
    assert.ok(World.until(() => Site.sessionOf(it)?.figure?.isRegistered(), 20), 'she is there');
    const session = Site.sessionOf(it), from = session.figure.getLocation();
    it.moveTo(new core.Location(from.getX() + 1, from.getY() - 5));
    World.tick(2);
    session.start();
    session.fight.startedSpecials = 3; // on to her last phase
    // Her own hits land on the tick they are dealt, so the wearer stalls (holdIncomingFor) for one to be waiting.
    const Common = plugin('bosses/whisperer/Common.Whisperer');
    session.fight.hitWearer = () => {
      it.getCombat().getHitQueue().holdIncomingFor(2);
      Common.damage(session.fight, 20);
    };
    return session.fight;
  }],
  ['Duke Sucellus', PRISON, () => {
    const Common = plugin('bosses/dukesucellus/Common.DukeSucellus');
    plugin('bosses/dukesucellus/Site.DukeSucellus').enter(it);
    World.tick(2);
    const session = Common.sessionOf(it);
    it.moveTo(session.tile([3039, 6451])); // by him, where his gas and gaze reach
    World.tick(2);
    session.fight.wake();
    return session.fight;
  }],
]) {
  test(`${name}: a hit still on its way as the boss dies sets off no ring, phoenix necklace or escape crystal; a miss does`, (t) => {
    const crystal = plugin('items/escapecrystal/Common.EscapeCrystal').crystalId();
    for (const worn of [ids.RING_OF_LIFE, ids.PHOENIX_NECKLACE, crystal]) {
      it = fresh(t, at, worn);
      crystalSet = { player: it, set: { ring: true }, anywhere: true };
      if (worn === crystal) it.getEquipment().getItems()[core.Equipment.RING_SLOT].setAmount(1); // it stacks
      const { fight, landed } = killWithOneWaiting(meet(), name === 'the Whisperer');
      assert.ok(fight.over && fight.boss.getHitpoints() <= 0, 'the boss falls on that tick');
      assert.ok(landed.length > 0 && landed.every((damage) => damage === 0), `and its hits do nothing: ${landed}`);
      const wears = () => it.getEquipment().contains(worn);
      for (let tick = 0; tick < 5; tick++) {
        assert.deepEqual([wears(), it.isTeleportingReturn(), it.getHitpoints() < 12], [true, false, true], `item ${worn}`);
        World.tick();
      }
      queue(new core.HitDamage(0, core.HitMask.BLUE));
      World.tick();
      assert.ok(worn === ids.RING_OF_LIFE ? it.isTeleportingReturn() : !wears(), `a miss still sets off item ${worn}`);
      assert.equal(standsAt(LUMBRIDGE), worn === crystal);
    }
  });
}

test('a rock cake does it too, as any damage the wearer does to themselves (Wiki)', async () => {
  it.setHitpoints(10);
  it.getInventory().adds(ids.DWARVEN_ROCK_CAKE_2, 1);
  await World.clickItem(it, ids.DWARVEN_ROCK_CAKE_2, 'Guzzle');
  assert.ok(World.until(() => it.getHitpoints() < 10, 4));
  assert.equal(it.getHitpoints(), 8);
  saved();
});

test('a trap that takes Hitpoints without the hit queue does it', () => {
  it.addTickHit(it.decrementHealth(red(91)));
  assert.equal(it.getHitpoints(), 8);
  saved();
});

test('a hit that kills is not saved, nor is a second one on the same tick: the ring is not used', () => {
  queue(red(99));
  World.tick();
  assert.equal(it.getHitpoints(), 0);
  assert.ok(!it.isTeleportingReturn());
  assert.equal(said(RING_LINE), 0);
});

test('gone from the world on the way out: they stay where they were, and keep the ring', () => {
  it.setHitpoints(9);
  queue(red(3));
  World.tick(2);
  assert.ok(it.isTeleportingReturn());
  core.World.removeNow(it);
  World.tick(5);
  assert.deepEqual([it.isRegistered(), standsAt(HERE), wearsRing(), said(RING_LINE)], [false, true, true, 0]);
});

test('a player whose connection was lost, kept in the world by the fight, is saved too', () => {
  it.setHitpoints(9);
  it.getCombat().markHeldHit(null);
  core.World.getRemovePlayerQueue().push(it);
  World.tick(2);
  assert.ok(it.isRegistered(), 'held by the fight');
  queue(red(3));
  World.tick();
  saved();
});

test('killed on the way out: the wearer dies there, and the ring was not used up', () => {
  queue(red(90), red(9));
  World.tick();
  assert.equal(it.getHitpoints(), 0, 'both hits count');
  const at = [it.getLocation().getX(), it.getLocation().getY()];
  World.tick(3);
  assert.ok(standsAt(at), 'the dead stay where they fell');
  assert.equal(said(RING_LINE), 0);
});

test('a push that hurts does it once the wearer is let go; one held for longer is not saved', () => {
  const { ForceMovement, ForceMovementTask, Location, TaskManager } = core;
  it.setHitpoints(9);
  TaskManager.submit(new ForceMovementTask(it, 2, new ForceMovement(it.getLocation().clone(), new Location(2, 0), 0, 60, 0, -1)));
  queue(red(3));
  World.tick();
  assert.equal(it.getHitpoints(), 6);
  assert.ok(!it.isTeleportingReturn(), 'still being pushed');
  assert.ok(World.until(() => it.isTeleportingReturn(), 4));
  saved();

  const held = (ticks, damage = 1) => {
    World.wear(it, 'RING_OF_LIFE');
    it.messages.length = 0;
    it.getMovementQueue().setBlockMovement(true);
    it.getPacketSender().sendInterface(84);
    queue(red(damage));
    World.tick(ticks);
    assert.deepEqual([it.isTeleportingReturn(), wearsRing(), it.messages, it.getInterfaceId()], [false, true, [], 84], 'nothing yet');
    it.getMovementQueue().setBlockMovement(false);
    World.tick(2);
  };
  held(3); // a wall crusher's hold, and one tick more
  assert.ok(it.isTeleportingReturn());
  World.tick(3);
  assert.deepEqual([standsAt(LUMBRIDGE), wearsRing(), said(RING_LINE)], [true, false, 1]);
  held(8);
  assert.ok(!it.isTeleportingReturn());
  notSaved();
  held(2, 0); // a 0 doesn't wait
  assert.ok(!it.isTeleportingReturn());
  notSaved();
});

test('poison, venom, burns, bleeds and disease do not do it (no source says they do)', () => {
  const { Skill, CombatFactory } = core;
  const QuestBurn = plugin('quests/finaldawn/Burn.TheFinalDawn');
  const skills = it.getSkillManager();
  for (const [name, start, stop] of [
    ['poison', () => CombatFactory.poisonEntity(it, 30), () => it.setPoisonDamage(0)],
    ['venom', () => CombatFactory.poisonEntity(it, 6, true), () => it.setPoisonDamage(0)],
    ['burn', () => api.emitCustomEvent('combat:burn', { attacker: null, target: it, damage: 1, severity: 'normal', applied: false }),
      () => api.emitCustomEvent('combat:clear-burn', { target: it })],
    ['bleed', () => api.emitCustomEvent('combat:bleed', { target: it, damage: 1 }),
      () => api.emitCustomEvent('combat:clear-bleed', { target: it })],
    ["The Final Dawn's burn", () => QuestBurn.setAlight(it, it), () => QuestBurn.clear(it)],
    ['disease', () => {
      // At 1 in every other skill it takes Hitpoints.
      for (const skill of Skill.values()) if (skill !== Skill.HITPOINTS) skills.setMaxLevels(skill, 1, false).setCurrentLevel(skill, 1, false);
      api.emitCustomEvent('disease:inflict', { player: it, value: 20 });
    }, () => api.emitCustomEvent('disease:cure', { player: it })],
  ]) {
    it.setHitpoints(9);
    start();
    assert.ok(World.until(() => it.getHitpoints() < 9, 120), `the ${name} hurts`);
    assert.ok(!it.isTeleportingReturn(), name);
    stop();
    World.tick(3);
    assert.deepEqual([wearsRing(), said(RING_LINE)], [true, 0], name);
  }
  it.setHitpoints(9);
  queue(red(1));
  World.tick();
  saved();
});

test("nor do a boss's own: Yama's burn, Akkha's, Zebak's bleed, Araxxor's venom, a pool with poison's splat", (t) => {
  const { AkkhaRoom } = plugin('minigames/toa/Akkha.TombsOfAmascut')._test;
  const { ZebakRoom } = plugin('minigames/toa/Zebak.TombsOfAmascut')._test;
  const bleeding = { bleeding: new Map(), maxHit: (amount) => amount };
  const burning = Object.assign(Object.create(AkkhaRoom.prototype), { fires: new Map(), isStarted: () => true, later: (_, act) => act(),
    challengePlayers: (who = () => true) => [it].filter(who), damageFactorPastCap: () => 1 });
  for (const [name, start] of [
    ["Akkha's burn", () => {
      const fire = new Set([it]);
      burning.fires.set(it, fire);
      burning.burn(it, fire, 5); // the last of its five flames
    }],
    ["Zebak's bleed", () => {
      bleeding.bleeding.set(it, { until: Infinity, moved: true });
      ZebakRoom.prototype.tickBleeding.call(bleeding, [it]);
    }],
    ["Araxxor's venom", () => queue(plugin('bosses/araxxor/Shared.Araxxor').venomHit(core, 4))],
    ["a pool's poison", () => queue(new core.HitDamage(4, core.HitMask.GREEN))],
  ]) {
    it.setHitpoints(10);
    start();
    World.tick();
    assert.ok(it.getHitpoints() < 10, name);
    notSaved(it, 2);
    assert.ok(wearsRing(), name);
  }

  it = fresh(t, YAMAS_DOMAIN);
  const Domain = plugin('bosses/yama/Domain.Yama');
  Domain.enter(it);
  World.tick(12);
  const session = Domain.sessionOf(it);
  plugin('bosses/yama/Fight.Yama').challenge(session);
  assert.ok(World.until(() => session.fight, 20));
  World.tick(3);
  session.fight.nextAttack = Infinity;
  it.setHitpoints(11);
  plugin('bosses/yama/Hits.Yama').burn(session.fight, 10);
  assert.ok(World.until(() => it.getHitpoints() <= 9, 12), 'the burn hurts');
  assert.ok(!it.isTeleportingReturn() && wearsRing());
  queue(red(1));
  World.tick();
  saved();
});

test("nor do the bleeds of a player's special attack (Bear Down, Phantom Strike)", async (t) => {
  const { CHARGES_META, DEPOSIT_META } = plugin('items/RevenantWeapons.plugin')._test;
  for (const [weapon, blow] of [['URSINE_CHAINMACE', 1], ['MORRIGANS_JAVELIN', 4]]) {
    it = fresh(t, WILDERNESS_30);
    const attacker = World.player(t, [WILDERNESS_30[0] + 1, WILDERNESS_30[1]]);
    World.wear(attacker, weapon);
    const held = attacker.getEquipment().get(core.Equipment.WEAPON_SLOT);
    if (weapon === 'URSINE_CHAINMACE') {
      held.setMetaValue(DEPOSIT_META, true);
      held.setMetaValue(CHARGES_META, 100);
    }
    World.fixDice(attacker, it, [blow]);
    World.tick(2);
    it.setHitpoints(10 + blow); // the blow leaves one more than 10%, the bleed less
    attacker.setSpecialPercentage(100);
    await World.click(attacker, 593, 41, 65535);
    await World.send(attacker, { type: 'player_option', index: it.getIndex(), option: 1 });
    assert.ok(World.until(() => it.getHitpoints() <= 10, 15), `${weapon}: the blow`);
    attacker.getCombat().reset();
    assert.equal(attacker.getSpecialPercentage(), 50, `${weapon}: the special`);
    assert.ok(World.until(() => it.getHitpoints() < 10, 10), `${weapon}: the bleed`);
    notSaved(it, 3);
    assert.ok(wearsRing(), weapon);
  }
});

test('the phoenix necklace goes first, and the ring stays for the next time', () => {
  World.wear(it, 'PHOENIX_NECKLACE');
  queue(red(90));
  World.tick();
  assert.ok(it.getHitpoints() > 9, 'healed');
  notSaved();
  assert.ok(wearsRing());
  it.setHitpoints(50);
  queue(red(45));
  World.tick();
  saved();
});

test('on a hit for 0 too: the necklace is used up, the ring only by a later hit (Wiki: Passive effect)', () => {
  World.wear(it, 'PHOENIX_NECKLACE');
  it.setHitpoints(9);
  queue(red(0));
  World.tick();
  assert.deepEqual([it.getHitpoints(), it.getEquipment().contains(ids.PHOENIX_NECKLACE)], [38, false], 'healed by 30%, once');
  notSaved();
  it.setHitpoints(9);
  queue(red(0));
  World.tick();
  saved();
});

test('Redemption still heals a wearer the ring is saving', () => {
  it.getPrayerActive()[core.PrayerHandler.REDEMPTION] = true;
  queue(red(91));
  World.tick();
  assert.ok(it.getHitpoints() > 8, 'healed');
  saved();
});

test('level 30 Wilderness lets it, level 31 and a Tele Block do not, without a line for every hit', (t) => {
  it = fresh(t, WILDERNESS_30);
  assert.equal(it.getWildernessLevel(), 30);
  queue(red(90));
  World.tick();
  saved();

  it = fresh(t, WILDERNESS_31);
  assert.equal(it.getWildernessLevel(), 31);
  queue(red(90));
  World.tick();
  queue(red(1));
  notSaved();
  assert.deepEqual([it.messages, wearsRing()], [[], true]);

  it = fresh(t, WILDERNESS_30);
  it.getCombat().getTeleblockTimer().start(100);
  queue(red(90));
  World.tick();
  notSaved();
  assert.deepEqual([it.messages, wearsRing()], [[], true]);
});

test('where teleports are refused nothing happens: no line, no box, and what the place holds is kept', (t) => {
  kept = { player: it, asked: 0 };
  const box = t.mock.method(core.StatementDialogue, 'send');
  queue(red(90));
  World.tick();
  notSaved();
  assert.equal(kept.asked, 1, 'the place was asked');
  assert.deepEqual([it.messages, box.mock.callCount(), wearsRing()], [[], 0, true]);
  assert.equal(core.TeleportHandler.checkReqs(it, it.getLocation(), 30), false);
  assert.equal(kept.asked, 2);
  assert.ok(it.messages.includes('You cannot leave.') && box.mock.callCount() === 1, 'a teleport the player chooses is still told');
});

test("the capes' effect: the recorded line, nothing used up, and again the next time", (t) => {
  it = fresh(t, HERE, 'DEFENCE_CAPE');
  for (const hitpoints of [99, 60]) {
    it.moveTo(new core.Location(...HERE, 0));
    it.setHitpoints(hitpoints);
    World.tick();
    it.messages.length = 0;
    queue(red(hitpoints - 9));
    World.tick();
    saved(it, CAPE_LINE);
    assert.ok(it.getEquipment().contains(ids.DEFENCE_CAPE));
  }
});

test('further hits on the way out count, but neither teleport again nor use a second ring', () => {
  it.getInventory().adds(ids.RING_OF_LIFE, 1);
  queue(red(90));
  World.tick();
  queue(red(1));
  World.tick();
  queue(red(1));
  World.tick();
  World.tick();
  assert.ok(standsAt(LUMBRIDGE));
  assert.equal(it.getHitpoints(), 7);
  assert.deepEqual([said(RING_LINE), wearsRing(), it.getInventory().contains(ids.RING_OF_LIFE)], [1, false, true]);
});

test('the ring cannot be taken off, swapped or dropped on the way out', async () => {
  it.getInventory().adds(ids.RING_OF_RECOIL, 1);
  queue(red(90));
  World.tick();
  await World.clickItem(it, ids.RING_OF_RECOIL, 'Wear');
  await World.click(it, 387, 24, -1, { itemId: ids.RING_OF_LIFE });
  World.tick(3);
  assert.ok(standsAt(LUMBRIDGE));
  assert.deepEqual([it.getEquipment().contains(ids.RING_OF_LIFE), it.getInventory().contains(ids.RING_OF_LIFE), said(RING_LINE)], [false, false, 1]);
});

test("the escape crystal's save uses up the crystal alone, not a worn cape's effect, ring or phoenix necklace as well", (t) => {
  const crystal = plugin('items/escapecrystal/Common.EscapeCrystal').crystalId();
  for (const [worn, set] of [['DEFENCE_CAPE', { ring: true }], ['RING_OF_LIFE', { afk: true, delay: 0 }], ['PHOENIX_NECKLACE', { afk: true, delay: 0 }]]) {
    it = fresh(t, WILDERNESS_30, worn);
    crystalSet = { player: it, set };
    it.getInventory().adds(crystal, 1);
    if (set.ring) core.EquipPacketListener.equip(it, crystal, it.getInventory().getSlotForItemId(crystal), core.Inventory.INTERFACE_ID);
    World.tick(2);
    it.setHitpoints(9);
    queue(red(3));
    World.tick();
    assert.ok(standsAt(LUMBRIDGE), 'out at once');
    World.tick(8);
    assert.deepEqual([said(RING_LINE), said(CAPE_LINE), it.getInventory().contains(crystal), it.getEquipment().contains(crystal)], [0, 0, false, false], worn);
    assert.equal(said('Your escape crystal saves you and is destroyed in the process.'), 1);
    assert.ok(it.getEquipment().contains(ids[worn]));
  }
});

test('an escape crystal answers its own hit only: attacks still on their way to its wearer set off the ring, as before', (t) => {
  const crystal = plugin('items/escapecrystal/Common.EscapeCrystal').crystalId();
  const { CombatFactory, PendingHit } = core;
  it = fresh(t, WILDERNESS_30);
  const guard = monster(t, 'GUARD', WILDERNESS_30);
  for (const auto of [false, true]) {
    it = fresh(t, WILDERNESS_30);
    crystalSet = { player: it, set: { afk: auto, delay: 0 } };
    it.getInventory().adds(crystal, 1);
    World.tick();
    it.setHitpoints(20);
    const now = core.World.getProcessCycle();
    const attacks = auto ? [5, 13, 8] : [13, 8]; // the first sets off Auto-afk
    if (!auto) plugin('items/escapecrystal/Activation.EscapeCrystal').teleport({ player: it });
    attacks.forEach((damage, i) => it.getCombat().getHitQueue().addPendingHit(
      new PendingHit(guard, it, CombatFactory.getMethod(guard), { delay: 1, rollAccuracy: false, damage }), now + (auto ? 1 : 2) + i));
    World.tick(attacks.length + 6);
    assert.deepEqual([it.getInventory().contains(crystal), it.getHitpoints(), wearsRing(), said(RING_LINE)], [false, 7, false, 1], `Auto-afk: ${auto}`);
  }
});

test('a hit that still takes Hitpoints on the tick the crystal goes sets off a phoenix necklace, as before', () => {
  World.wear(it, 'PHOENIX_NECKLACE');
  it.moveTo(new core.Location(...WILDERNESS_30));
  World.tick(2);
  crystalSet = { player: it, set: { afk: true, delay: 0 } };
  it.getInventory().adds(plugin('items/escapecrystal/Common.EscapeCrystal').crystalId(), 1);
  it.setHitpoints(9);
  queue(red(3), red(2));
  World.tick();
  assert.deepEqual([standsAt(LUMBRIDGE), it.getHitpoints(), it.getEquipment().contains(ids.PHOENIX_NECKLACE)], [true, 9 - 2 + 29, false]);
});
