// Run after `yarn build`: node --test tests/dinhs-bulwark-boss-hits.test.cjs
// Dinh's bulwark on Block against the hits a boss deals without an attack roll (docs/dinhs-bulwark.md): a stomp, a blast,
// a burning floor. Real rooms with every plugin loaded, each boss's own code dealing the hit and the world ticking; the
// style is clicked on the combat tab. The dice are left alone: every hit is compared with what it was before it landed.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const unit = (path) => require(`../plugins/${path}`);

const FIELD = [3260, 3260];
const CHASM_OF_FIRE = [1440, 10080];
const FORTIS_LOBBY = [1806, 9506];
const FORTIS_ARENA = [1824, 3106];
const ARCHIVE = [[4127, 5574], [4062, 5536]];
const COMBAT_TAB = 593;
const STYLE = { PUMMEL: 6, BLOCK: 18 };
const HITPOINTS = 99;
let core, api;
/** The hits that came through an ordinary attack: Block cuts those before they land. */
const rolled = new WeakSet();
/** What a hit was before anything reduced it: what a boss gets by is cut as it is dealt, not as it lands. */
const full = new WeakMap();
/** The Combat Achievements players have done what it takes for: { player, task }. */
const finished = [];

before(async () => {
  ({ core, api } = await World.start([FIELD, CHASM_OF_FIRE, FORTIS_LOBBY, FORTIS_ARENA, ...ARCHIVE]));
  api.registerIncomingDamageModifier((target, hit) => { rolled.add(hit); });
  api.onCustomEvent('combat-achievements:complete', (done) => { finished.push(done); });
  const { multiplyDamage } = core.HitDamage.prototype;
  core.HitDamage.prototype.multiplyDamage = function reduce(...args) {
    if (!full.has(this)) full.set(this, this.getUncappedDamage());
    return multiplyDamage.apply(this, args);
  };
});
after(() => World.stop());

const heal = (...players) => { for (const player of players) player.setHitpoints(HITPOINTS); };
/** Ticks with everybody at full health, so that nobody dies between hits. */
const ticks = (count, ...players) => World.tick(count, () => heal(...players));
const stand = (player, [x, y, z = 0]) => player.moveTo(new core.Location(x, y, z));
const until = (done, limit, what, ...players) => assert.ok(World.until(() => { heal(...players); return done(); }, limit), what);

/** Clicks a style on the combat tab. */
async function choose(player, style) {
  await World.click(player, COMBAT_TAB, STYLE[style], -1);
  World.tick();
  assert.equal(player.getFightType(), core.FightType[`BULWARK_${style}`], `${style} is chosen`);
}

/** Puts the bulwark on, on Block, and wears it long enough. `dealt` has each of their direct hits: [all of it, what it takes]. */
async function arm(player) {
  World.wear(player, 'DINHS_BULWARK');
  await choose(player, 'BLOCK');
  ticks(8, player);
  player.dealt = [];
  const land = player.decrementHealth;
  player.decrementHealth = function decrementHealth(hit) {
    const arriving = hit.getUncappedDamage();
    const landed = land.call(this, hit);
    const damage = full.get(hit) ?? arriving;
    if (damage > 0 && !rolled.has(hit)) this.dealt.push([damage, hit.getHealthLost()]);
    return landed;
  };
  return player;
}

const bearer = (t, at = FIELD) => arm(World.player(t, at));

/** Has the boss hit `player` by `strike` until it takes something; every direct hit up to then. */
async function hits(player, strike) {
  player.dealt.length = 0;
  for (let tries = 0; tries < 20 && player.dealt.length === 0; tries++) {
    heal(player);
    await strike();
  }
  assert.notEqual(player.dealt.length, 0, 'a hit landed');
  return player.dealt.slice();
}

const less = ([damage]) => [damage, Math.floor(damage * 0.8)];
const whole = ([damage]) => [damage, damage];

/** `strike` takes a fifth less on Block, and all of it on Pummel. */
async function cut(player, strike) {
  const onBlock = await hits(player, strike);
  assert.deepEqual(onBlock, onBlock.map(less), 'on Block');
  await choose(player, 'PUMMEL');
  const onPummel = await hits(player, strike);
  assert.deepEqual(onPummel, onPummel.map(whole), 'on Pummel');
}

/** `strike` takes all of it on Block too. */
async function uncut(player, strike) {
  const onBlock = await hits(player, strike);
  assert.deepEqual(onBlock, onBlock.map(whole));
}

// ---------------------------------------------------------------- the places

/** A Theatre of Blood raid in `key`, its fight on: the first of the party has the bulwark. Nothing comes but what the test starts. */
async function theatre(t, key, { size = 1 } = {}) {
  const Raid = unit('minigames/tob/RaidState.TheatreOfBlood');
  const Parties = unit('minigames/tob/Parties.TheatreOfBlood');
  const Shared = unit('minigames/tob/Shared.TheatreOfBlood');
  const player = await bearer(t);
  const party = [player, ...Array.from({ length: size - 1 }, () => World.player(t, FIELD))];
  const group = Parties.create(player);
  for (const other of party.slice(1)) { group.apply(other); group.accept(other); }
  const raid = Raid.begin(player);
  t.after(() => raid.dispose());
  raid.buildRoom(key);
  for (const each of party) raid.enter(each);
  ticks(4, ...party);
  for (const each of party) {
    const { x, y } = Shared.tileOf(each);
    raid.room.enterFight(each, { x, y: y + 1, face: 1 });
  }
  raid.room.start();
  raid.room.attack = () => {};
  return { room: raid.room, player, party, Shared };
}

/** The Theatre's Entry Mode, which has rooms of its own, in its first room. */
async function entryMode(t) {
  const { _test: Entry } = unit('minigames/tob/Entry.TheatreOfBlood');
  const player = await bearer(t);
  player.setAttribute('tob:entry-party', true);
  Entry.enter({ player, objectId: 32653 });
  const raid = Entry.RAIDS.get(player);
  t.after(() => player.moveTo(new core.Location(...FIELD)));
  ticks(2, player);
  Entry.startRoom(raid);
  return { raid, player, Entry };
}

/** A Tombs of Amascut raid in `key`, its challenge begun, with nothing coming but what the test starts. */
async function tombs(t, key, size = 1) {
  const Raid = unit('minigames/toa/RaidState.TombsOfAmascut');
  const Parties = unit('minigames/toa/Parties.TombsOfAmascut');
  const player = await bearer(t);
  const party = [player, ...Array.from({ length: size - 1 }, () => World.player(t, FIELD))];
  const lobby = Parties.createParty(player);
  for (const other of party.slice(1)) lobby.addPlayer(other);
  const raid = Raid.begin(player);
  t.after(() => raid.dispose());
  for (const room of ['MAIN_HALL', key]) {
    for (const each of party) raid.enterRoom(each, room, { leaderOnly: false });
    ticks(8, ...party);
  }
  const { room } = raid;
  assert.equal(room.key, key);
  room.start();
  room.attack = room.runSpecial = () => {};
  return { room, player, party };
}

/** A Chambers of Xeric raid that has begun, with the room `key` in it. */
async function chambers(t, key) {
  const Layout = unit('minigames/cox/Layout.ChambersOfXeric');
  const { Raid } = unit('minigames/cox/RaidState.ChambersOfXeric');
  const Parties = unit('minigames/cox/Parties.ChambersOfXeric');
  const layout = Array.from({ length: 200 }, () => Layout.normalLayout()).find(({ floors }) => floors.flat().some(({ room }) => room === key));
  assert.ok(layout, `a layout with ${key}`);
  const picked = t.mock.method(Layout, 'forPool', () => layout);
  const player = await bearer(t);
  const party = Parties.create(player, { key: `#${player.getUsername()}` });
  const raid = party.raid = new Raid(party);
  t.after(() => raid.destroy('empty'));
  raid.enter(player);
  until(() => raid.map.contains(player.getLocation()), 20, 'inside', player);
  picked.mock.restore();
  raid.start();
  ticks(1, player);
  return { raid, player, room: raid.rooms.find((room) => room.key === key) };
}

/** The Great Olm risen for his last phase, doing nothing but what the test starts. */
async function olm(t) {
  const { raid, player } = await chambers(t, 'TEKTON');
  const room = raid.olmRoom;
  room.attack = () => {};
  Object.assign(room, { risen: true, phase: room.totalPhases });
  player.moveTo(raid.map.landing(raid.map.olmCentre));
  room.rise();
  until(() => !room.rising && room.head?.isRegistered(), 40, 'the Olm rises', player);
  return { room, player };
}

/** Verzik in `phase`, doing nothing but what the test starts. */
async function verzik(t, phase) {
  const { room, player, Shared } = await theatre(t, 'VERZIK');
  for (let next = 2; next <= phase; next++) {
    room.verzik.setHitpoints(0);
    until(() => room.phase === next && !room.transition, 40, `phase ${next}`, player);
  }
  room.nextAttack = Infinity;
  return { room, player, Shared };
}

/** Zulrah risen in front of the player, whose tail rolls its least: 20. */
async function zulrah(t) {
  const Fight = unit('bosses/zulrah/Fight.Zulrah');
  const player = await bearer(t);
  const fight = Fight.start(player, { rotation: 0 });
  t.after(() => fight.end());
  until(() => fight.zulrah, 20, 'Zulrah rises', player);
  stand(player, [2272, 3074]);
  fight.random = () => 0;
  return { player, zulrah: fight.zulrah, tail() {
    fight.tailTarget = player.getLocation().clone();
    fight.strikeTail();
  } };
}

/** A Fortis Colosseum run in its first wave, with `modifier` chosen before it. */
async function colosseum(t, modifier) {
  const Run = unit('minigames/colosseum/Run.Colosseum');
  const player = await bearer(t, FORTIS_LOBBY);
  const run = Run.start(player);
  t.after(() => run.end('left'));
  ticks(8, player);
  run.modifiers.add(modifier);
  run.stage = 'starting';
  run.startWave();
  ticks(4, player);
  return { run, player };
}

/** Face to face with the Hunllef. No gear of one's own can be taken in there: the bulwark is put in the hands of someone inside. */
async function gauntlet(t) {
  const { startRun } = unit('minigames/gauntlet/RunState.Gauntlet');
  const player = World.player(t, FIELD);
  const run = startRun(player, {});
  t.after(() => run.end('left', { fade: false }));
  for (let i = 0; i < 20 && run.stage !== 'prep'; i++) {
    World.tick();
    await new Promise((resolve) => setImmediate(resolve)); // the save of what they had with them
  }
  assert.equal(run.stage, 'prep');
  ticks(6, player);
  await arm(player);
  run.startBossPhase({ forced: true });
  ticks(2, player);
  return { hunllef: run.hunllef, player };
}

/** The Abyssal Sire awake, doing nothing but what the test starts. */
async function sire(t) {
  const { lairs } = unit('bosses/abyssalsire/Lair.AbyssalSire');
  const { begin } = unit('bosses/abyssalsire/Fight.AbyssalSire');
  const [lair] = lairs;
  const { sireTile } = lair;
  core.RegionManager.loadMapFiles(sireTile.getX(), sireTile.getY() - 15, true);
  const at = [sireTile.getX() + 2, sireTile.getY() - 5];
  const player = await bearer(t, at);
  lair.reset();
  const fight = lair.fight = begin(lair, player);
  t.after(() => lair.reset());
  fight.attack = () => {};
  return { fight, player, at };
}

/** A room of The Fractured Archive, its fight on. */
async function archive(t, key, section) {
  const Raid = unit('minigames/tfa/RaidState.FracturedArchive');
  const Parties = unit('minigames/tfa/Parties.FracturedArchive');
  const player = await bearer(t, ARCHIVE[0]);
  Parties.create(player);
  const raid = Raid.begin(player);
  t.after(() => raid.dispose());
  raid.enter(player);
  ticks(10, player);
  raid.challengeStarted();
  raid.section = section;
  raid.path[1] = 'east';
  raid.moveTo(player, key);
  ticks(8, player);
  const { room } = raid;
  assert.equal(room.key, key);
  room.start();
  room.gen++; // nothing of the room's own turn comes
  return { room, player };
}

/** Yama's fight, on the contract `key` if there is one, with him still on his throne. */
async function yama(t, key) {
  const Domain = unit('bosses/yama/Domain.Yama');
  const Fight = unit('bosses/yama/Fight.Yama');
  const player = await bearer(t, CHASM_OF_FIRE);
  assert.equal(Domain.enter(player), true);
  const session = Domain.sessionOf(player);
  t.after(() => session.end());
  until(() => session.area.getPlayers().includes(player), 20, "in Yama's domain", player);
  ticks(4, player);
  if (key) session.contract = { key, choice: null };
  Fight.challenge(session);
  assert.equal(session.fight.contract?.key, key);
  return { fight: session.fight, player };
}

/** Vardorvis south of the player, doing nothing but what the test starts. */
async function vardorvis(t) {
  const Site = unit('bosses/vardorvis/Site.Vardorvis');
  const player = await bearer(t);
  Site.enter(player, false);
  const session = Site.sessionOf(player);
  t.after(() => session.end());
  until(() => session.fight?.alive(), 20, 'Vardorvis is there', player);
  const { fight } = session;
  fight.fightTick = () => {};
  player.moveTo(fight.boss.getLocation().transform(0, 3));
  ticks(2, player);
  return { fight, player };
}

/** The Maggot King's lair, with him doing nothing but what the test starts. */
async function maggotKing(t) {
  const Instance = unit('bosses/maggotking/Instance.MaggotKing');
  const player = await bearer(t);
  assert.equal(Instance.enter(player), true);
  const session = Instance.sessionOf(player);
  t.after(() => { player.moveTo(new core.Location(...FIELD)); pass(1); });
  until(() => session.fight, 20, 'the King is there', player);
  session.fight.nextAttack = Infinity;
  ticks(2, player);
  return { fight: session.fight, player };
}

const MODIFIER = { REENTRY: 1, BEES: 2 };

const BOSSES = {
  "the Theatre of Blood: the Pestilent Bloat's stomp": async (t) => {
    const { room, player, Shared } = await theatre(t, 'BLOAT');
    return [player, () => {
      room.fallAsleep();
      const at = room.bloat.getLocation();
      const beside = [[-1, 2], [5, 2], [2, -1], [2, 5]].map(([x, y]) => at.transform(x, y))
        .find((tile) => Shared.floorFree(room.area, tile) && Shared.lineOfSight(room.bloat, tile, room.area));
      player.moveTo(beside);
      ticks(31, player);
    }];
  },
  "the Theatre of Blood's Entry Mode: the Maiden's magic": async (t) => {
    const { player } = await entryMode(t);
    return [player, () => ticks(10, player)];
  },
  "the Theatre of Blood: a support of the Nylocas' room, while others stand": async (t) => {
    const { room, player } = await theatre(t, 'NYLOCAS');
    return [player, () => {
      const [support] = room.supports.values();
      assert.ok(room.supports.size > 1);
      support.setHitpoints(0);
      ticks(8, player);
    }];
  },
  "the Theatre of Blood's Entry Mode: a support of the Nylocas' room": async (t) => {
    const { raid, player, Entry } = await entryMode(t);
    Object.assign(raid, { room: 2, started: false, boss: null });
    Entry.startRoom(raid);
    return [player, () => {
      const pillar = raid.pillars.find((each) => each.getHitpoints() > 0);
      pillar.setHitpoints(1);
      const beside = pillar.getLocation().transform(-2, 0);
      Entry.splitNylocas(raid, { getLocation: () => beside }, { big: true, pillarTarget: pillar });
      until(() => pillar.getHitpoints() <= 0, 40, 'it falls', player);
      ticks(1, player);
      assert.deepEqual(player.dealt.map(([damage]) => damage), [30], 'on the one who let it');
    }];
  },
  "the Tombs of Amascut: an orb for the Wardens": async (t) => {
    const { room, player } = await tombs(t, 'WARDENS_P1');
    return [player, () => {
      stand(player, [3805, 5154, 1]); // where they come out
      room.orbTicks = 0;
      ticks(2, player);
    }];
  },
  "the Tombs of Amascut: Akkha's detonation": async (t) => {
    const { room, player, party: [, other] } = await tombs(t, 'HET_BOSS', 2);
    return [player, () => {
      stand(player, [3674, 5408, 1]);
      stand(other, [3676, 5408, 1]);
      room.startDetonation();
      ticks(12, player, other);
    }];
  },
  "the Chambers of Xeric: the Great Olm's life siphon": async (t) => {
    const { room, player } = await olm(t);
    return [player, () => {
      room.lifeSiphon();
      ticks(10, player);
    }];
  },
  "the Fortis Colosseum: molten sand": async (t) => {
    const { run, player } = await colosseum(t, MODIFIER.REENTRY);
    const { javelinLanded } = unit('minigames/colosseum/Hazards.Colosseum');
    return [player, () => {
      const at = player.getLocation();
      javelinLanded(run, { x: at.getX(), y: at.getY() });
      ticks(3, player);
    }];
  },
  "the Gauntlet: the Hunllef's stomp": async (t) => {
    const { hunllef, player } = await gauntlet(t);
    return [player, () => {
      player.moveTo(hunllef.npc.getLocation().transform(2, 2));
      hunllef.stomp(player);
      ticks(3, player);
    }];
  },
  "the Abyssal Sire's miasma": async (t) => {
    const { fight, player, at } = await sire(t);
    return [player, () => {
      stand(player, at);
      fight.miasma.place(player.getLocation().clone());
      ticks(6, player);
    }];
  },
  "The Fractured Archive: the burn Smork leaves": async (t) => {
    const { room, player } = await archive(t, 'BORK', 1);
    return [player, () => {
      room.ignite(player);
      ticks(10, player);
    }];
  },
  "a monster's bleed": async (t) => {
    const player = await bearer(t);
    return [player, () => {
      api.emitCustomEvent('combat:bleed', { target: player, damage: 10 });
      ticks(6, player);
    }];
  },
  "a hydra's poison as it lands": async (t) => {
    const { land, reset } = unit('npcs/Hydras.plugin')._test;
    t.after(reset);
    const hydra = api.spawnNpc({ id: core.NpcIdentifiers.HYDRA, x: FIELD[0] + 6, y: FIELD[1], z: 0, wanderRadius: 0 });
    hydra.setNeverAttacks?.(true);
    t.after(() => api.removeNpc(hydra));
    const player = await bearer(t);
    return [player, () => {
      stand(player, FIELD);
      land(hydra, new core.Location(FIELD[0] + 1, FIELD[1], 0)); // beside them: they never stand in the pool
      ticks(2, player);
    }];
  },
};

const SCRIPTED = {
  "the Theatre of Blood: a wrong tile of Sotetseg's maze": async (t) => {
    const { room, player, party } = await theatre(t, 'SOTETSEG', { size: 2 });
    room.sotetseg.setHitpoints(Math.floor(room.sotetseg.getMaxHitpoints() * 0.6));
    until(() => room.maze, 10, 'the maze begins', ...party);
    room.maze.runners = [party[1]];
    until(() => room.maze.begun, 10, 'and moves them', ...party);
    const wrong = [3273, 3274, 3275, 3276, 3277, 3278, 3279].find((x) => !room.maze.realTiles.has(`${x},4310`));
    return [player, () => {
      stand(player, [wrong, 4310, 0]);
      ticks(2, ...party);
    }];
  },
  "the Theatre of Blood: a pool of Xarpus' poison": async (t) => {
    const { room, player, Shared } = await theatre(t, 'XARPUS');
    const at = Shared.tileOf(player);
    return [player, () => {
      room.placePool({ x: at.x, y: at.y });
      ticks(2, player);
    }];
  },
  "the Theatre of Blood: the last support of the Nylocas' room": async (t) => {
    const { room, player } = await theatre(t, 'NYLOCAS');
    return [player, () => {
      const [[last, support]] = room.supports;
      for (const key of [...room.supports.keys()]) if (key !== last) room.supports.delete(key);
      support.setHitpoints(0);
      World.until(() => player.getHitpoints() <= 0, 8);
    }];
  },
  "the Tombs of Amascut: a beam of Het's puzzle": async (t) => {
    const { room, player } = await tombs(t, 'HET_PUZZLE');
    return [player, () => {
      stand(player, [3675, 5280, 0]); // the first tile of the beam
      room.fireBeam();
      ticks(3, player);
    }];
  },
  "the Tombs of Amascut: the pit behind Ba-Ba's boulders": async (t) => {
    const { room, player } = await tombs(t, 'APMEKEN_BOSS');
    return [player, () => {
      room.fallIntoPit(player);
      ticks(2);
    }];
  },
  "the Chambers of Xeric: the orb of the crabs' puzzle": async (t) => {
    const { room, player } = await chambers(t, 'CRAB_PUZZLE');
    return [player, () => {
      until(() => room.focus?.isRegistered(), 40, 'an orb', player);
      player.moveTo(room.focus.getLocation().clone());
      ticks(3, player);
    }];
  },
  "the Chambers of Xeric: a pool of the Great Olm's acid": async (t) => {
    const { room, player } = await olm(t);
    return [player, () => {
      room.addPool(player.getLocation());
      ticks(3, player);
      assert.equal(player.isPoisoned(), true, 'which poisons');
    }];
  },
  "the Fortis Colosseum: a swarm of bees": async (t) => {
    const { run, player } = await colosseum(t, MODIFIER.BEES);
    return [player, () => {
      until(() => run.bees.some(({ npc, down }) => npc?.isRegistered() && !down), 20, 'a swarm', player);
      player.moveTo(run.bees.find(({ npc }) => npc?.isRegistered()).npc.getLocation().clone());
      ticks(2, player);
    }];
  },
  "The Fractured Archive: the quadrant Ocellus strikes": async (t) => {
    const { room, player } = await archive(t, 'OCELLUS', 3);
    return [player, () => {
      stand(player, [4131, 5677, 1]);
      room.openFloorPortal('NE', 0);
      ticks(8);
    }];
  },
  "a contract of Yama's, broken with 1 hitpoint left": async (t) => {
    const { fight, player } = await yama(t, 'forfeit-breath');
    return [player, () => {
      player.setHitpoints(1);
      fight.forfeited = true;
      World.tick(2);
    }];
  },
  "a hydra's pool of poison": async (t) => {
    const { land, reset } = unit('npcs/Hydras.plugin')._test;
    t.after(reset);
    const hydra = api.spawnNpc({ id: core.NpcIdentifiers.HYDRA, x: FIELD[0] + 6, y: FIELD[1], z: 0, wanderRadius: 0 });
    hydra.setNeverAttacks?.(true);
    t.after(() => api.removeNpc(hydra));
    const player = await bearer(t);
    return [player, () => {
      stand(player, [FIELD[0] - 4, FIELD[1]]);
      land(hydra, new core.Location(...FIELD, 0));
      stand(player, FIELD);
      ticks(3, player);
    }];
  },
};

test("a monster's hit without an attack roll is cut from the eighth tick after the bulwark is put on, as an ordinary one is", async (t) => {
  const { run, player } = await colosseum(t, MODIFIER.REENTRY);
  const { javelinLanded } = unit('minigames/colosseum/Hazards.Colosseum');
  const at = player.getLocation();
  javelinLanded(run, { x: at.getX(), y: at.getY() });
  /** Whether each of the next `count` ticks' burns was cut. */
  const burns = (count) => Array.from({ length: count }, () => {
    player.dealt.length = 0;
    ticks(1, player);
    assert.equal(player.dealt.length, 1, 'the sand burns every tick');
    const [[damage, taken]] = player.dealt;
    return taken < damage;
  });
  ticks(2, player);
  assert.deepEqual(burns(2), [true, true]);
  World.wear(player, 'IRON_SCIMITAR');
  assert.deepEqual(burns(4), [false, false, false, false], 'without it');
  World.wear(player, 'DINHS_BULWARK');
  assert.equal(player.getFightType(), core.FightType.BULWARK_BLOCK, 'the style is still chosen');
  assert.deepEqual(burns(10), [false, false, false, false, false, false, false, true, true, true]);
});

for (const [name, setup] of Object.entries(BOSSES)) {
  test(`Block takes a fifth off ${name}`, async (t) => cut(...await setup(t)));
}
for (const [name, setup] of Object.entries(SCRIPTED)) {
  test(`Block takes nothing off ${name}`, async (t) => uncut(...await setup(t)));
}

// ---------------------------------------------------------------- a hit for more than they have left

test("Zulrah's tail kills on Block when what is left of it still would, and Vengeance returns three quarters of that", async (t) => {
  const { player, zulrah: snake, tail } = await zulrah(t);
  const { EffectSpells } = require('../dist/game/content/combat/magic/EffectSpells');
  for (const rune of ['ASTRAL_RUNE', 'DEATH_RUNE', 'EARTH_RUNE']) player.getInventory().adds(core.ItemIdentifiers[rune], 10);
  player.setSpellbook(EffectSpells.VENGEANCE.getSpellbook());
  EffectSpells.handleSpell(player, EffectSpells.VENGEANCE.spellId());
  assert.equal(player.hasVengeanceReturn(), true, player.messages.at(-1));
  player.dealt.length = 0;
  player.setHitpoints(15);
  tail();
  World.tick();
  assert.deepEqual([player.dealt, player.getHitpoints()], [[[20, 15]], 0], '16 of the 20 is left');
  const returned = snake.getCombat().getHitQueue().getLastAppliedHit();
  assert.deepEqual([returned.getOrigin(), returned.getDamage()], ['vengeance', 12]);
});

test("Zulrah's tail leaves somebody on Block with 17 hitpoints on 1", async (t) => {
  const { player, tail } = await zulrah(t);
  player.dealt.length = 0;
  player.setHitpoints(17);
  tail();
  World.tick();
  assert.deepEqual([player.dealt, player.getHitpoints()], [[[20, 16]], 1]);
});

/** Dreadnoth's room, its slam landing on the player for 40. */
async function dreadnoth(t) {
  const { room, player } = await archive(t, 'DREADNOTH', 2);
  const Shared = unit('minigames/tfa/Shared.FracturedArchive');
  roll(t, Shared, [20, 40], 40);
  const healed = [];
  room.heal = (amount) => healed.push(amount);
  return { player, healed, slam: () => room.slam(player.getLocation()) };
}

test("Dreadnoth's slam kills somebody on Block with 10 hitpoints, and heals it by those", async (t) => {
  const { player, healed, slam } = await dreadnoth(t);
  player.dealt.length = 0;
  player.setHitpoints(10);
  slam();
  assert.deepEqual([player.dealt, player.getHitpoints(), healed], [[[40, 10]], 0, [10]]);
});

// ---------------------------------------------------------------- what a boss gets by its hit

/** `Shared.random(min, max)`, or what a fight calls it, is `value` for these bounds, and left alone for any other. */
function roll(t, Shared, bounds, value, name = 'random') {
  const random = Shared[name];
  t.mock.method(Shared, name, (...asked) => (String(asked) === String(bounds) ? value : random.apply(Shared, asked)));
}

/**
 * What `strike` returns on Block, then on Pummel, then on Pummel with fewer hitpoints than the hit is for (`few`), where
 * the whole hit still counts.
 */
async function counted(player, strike, few) {
  const results = [];
  const once = async (hitpoints) => {
    heal(player);
    player.setHitpoints(hitpoints);
    results.push(await strike());
  };
  await once(HITPOINTS);
  await choose(player, 'PUMMEL');
  await once(HITPOINTS);
  if (few !== undefined) await once(few);
  return results;
}

/** Ticks without healing anybody. */
const pass = (count) => World.tick(count);

/** What a boss, or its fight's helper for it, is healed from now on. */
function heals(t, owner, name = 'heal') {
  const healed = [];
  t.mock.method(owner, name, (...args) => { healed.push(args.at(-1)); });
  return () => healed.splice(0).filter((amount) => amount > 0);
}

test("the Maiden is healed by what her blood takes on Block, and drains half of it", async (t) => {
  const { room, player, Shared } = await theatre(t, 'MAIDEN');
  const healed = heals(t, Shared);
  const skills = player.getSkillManager();
  assert.deepEqual(await counted(player, () => {
    skills.setCurrentLevel(core.Skill.PRAYER, 99, false);
    room.splats.clear();
    room.landSplat(Shared.tileOf(player), { stepped: false, spawned: false });
    pass(1);
    room.splats.clear();
    return [healed(), 99 - skills.getCurrentLevel(core.Skill.PRAYER)];
  }, 5), [[[8], 4], [[10], 5], [[10], 5]]);
});

test("Verzik's blood spell heals her by half of what it takes on Block", async (t) => {
  const { room, player, Shared } = await verzik(t, 2);
  const healed = heals(t, Shared);
  roll(t, Shared, [0, room.damages.blood], 30);
  assert.deepEqual(await counted(player, () => {
    room.bloodSpell();
    pass(8);
    return healed();
  }, 5), [[12], [15], [15]]);
});

test("Verzik's tornado heals her by three times what it takes on Block", async (t) => {
  const { room, player, Shared } = await verzik(t, 3);
  const healed = heals(t, Shared);
  const touched = () => {
    const { x, y } = Shared.tileOf(player);
    const tornado = room.spawn(room.ids.TORNADO, { x, y, z: 0 }, { scale: false, scripted: true });
    tornado.__tornado = { target: player };
    room.minions.add(tornado);
    pass(1);
    return healed();
  };
  // Half of 99, or 5 of somebody's last 3.
  assert.deepEqual(await counted(player, touched, 3), [[3 * 39], [3 * 49], [3 * 5]]);
});

test("the Great Olm's life siphon heals him by five times what it takes on Block", async (t) => {
  const { room, player } = await olm(t);
  const Shared = unit('minigames/cox/Shared.ChambersOfXeric');
  const healed = heals(t, Shared, 'healSplat');
  roll(t, Shared, [15, 25], 20);
  assert.deepEqual(await counted(player, () => {
    room.lifeSiphon();
    pass(9);
    return healed();
  }, 5), [[80], [100], [100]]);
});

test("the Fortis Colosseum counts, and Blasphemy drains prayer by, what a hit takes on Block", async (t) => {
  const BLASPHEMY = 4;
  const { run, player } = await colosseum(t, BLASPHEMY);
  const skills = player.getSkillManager();
  assert.deepEqual(await counted(player, () => {
    skills.setCurrentLevel(core.Skill.PRAYER, 99, false);
    run.waveDamage = 0;
    run.hurt(20, 'RED', true);
    return [run.waveDamage, 99 - skills.getCurrentLevel(core.Skill.PRAYER)];
  }, 5), [[16, 3], [20, 4], [20, 4]]);
});

test("the soul fragment Ocellus takes holds what it takes on Block", async (t) => {
  const { room, player } = await archive(t, 'OCELLUS', 3);
  Object.assign(room, { phase: 4, current: 'NE', voidFloor: 'near' });
  stand(player, [4131, 5677, 1]);
  assert.deepEqual(await counted(player, () => {
    room.soulFragments(true, 18);
    room.gen++; // nothing else of it comes
    return [room.orbs.get(player).amount, HITPOINTS - player.getHitpoints()];
  }), [[39, 39], [49, 49]]);
});

test("the Corporeal Beast's dark core heals it by what it takes on Block, and never by more than there was", async (t) => {
  const DarkCore = unit('bosses/corporealbeast/DarkCore.CorporealBeast');
  const Shared = unit('bosses/corporealbeast/Shared.CorporealBeast');
  const player = await bearer(t);
  const corp = api.spawnNpc({ id: core.NpcIdentifiers.CORPOREAL_BEAST, x: FIELD[0] + 2, y: FIELD[1] + 2, z: 0, wanderRadius: 0 });
  corp.setNeverAttacks?.(true);
  t.after(() => { DarkCore.beastDied(corp); api.removeNpc(corp); });
  t.mock.method(Shared, 'playersNear', () => [player]);
  t.mock.method(Shared, 'randomInclusive', () => 10);
  const healed = heals(t, corp);
  const state = DarkCore.sendOut(corp);
  until(() => state.landed, 10, 'the core lands', player);
  assert.deepEqual(await counted(player, () => {
    healed();
    state.leechIn = 1;
    DarkCore.tickCore(state);
    state.leechIn = Infinity;
    return healed();
  }, 4), [[8], [10], [4]]);
});

test("the spikes Vardorvis darts for heal him by half of what they take on Block", async (t) => {
  const { fight, player } = await vardorvis(t);
  const Dash = unit('bosses/vardorvis/Dash.Vardorvis');
  roll(t, unit('bosses/vardorvis/Common.Vardorvis'), [0, 25], 21, 'randomInt');
  const healed = heals(t, fight.boss);
  assert.deepEqual(await counted(player, () => {
    player.dealt.length = 0;
    Dash.start(fight);
    pass(4);
    return [healed(), player.dealt.slice()];
  }, 5), [[[8], [[21, 16]]], [[10], [[21, 21]]], [[10], [[21, 5]]]]);
});

test("the Maggot King's sticky bile drains a stat by what it takes on Block", async (t) => {
  const { fight, player } = await maggotKing(t);
  const { BILE_STICKY } = unit('bosses/maggotking/Fight.MaggotKing');
  const skills = player.getSkillManager();
  assert.deepEqual(await counted(player, () => {
    skills.setMaxLevels(core.Skill.DEFENCE, 99, false).setCurrentLevels(core.Skill.DEFENCE, 99, false);
    player.dealt.length = 0;
    const dice = t.mock.method(Math, 'random', () => 0.9); // 4, off Defence
    fight.contact(BILE_STICKY);
    dice.mock.restore();
    const drained = 99 - skills.getCurrentLevel(core.Skill.DEFENCE);
    pass(1);
    return [drained, player.dealt.slice()];
  }, 2), [[3, [[4, 3]]], [4, [[4, 4]]], [4, [[4, 2]]]]);
});

test("Yama's shadow spike drains prayer by a third of what it takes on Block", async (t) => {
  const { fight, player } = await yama(t);
  const Attacks = unit('bosses/yama/Attacks.Yama');
  until(() => fight.state === 'fighting', 30, 'he comes down', player);
  fight.fightTick = () => {}; // nothing comes but the spike
  roll(t, unit('bosses/yama/Hits.Yama'), [33, 50], 40, 'randomInt');
  const skills = player.getSkillManager();
  assert.deepEqual(await counted(player, () => {
    skills.setCurrentLevel(core.Skill.PRAYER, 99, false);
    player.dealt.length = 0;
    Object.assign(fight.rotation, { lastSpecial: 'fire', specials: 1, sinceSpecial: Infinity, shadows: 0, flareShadow: 9 });
    assert.equal(Attacks.attack(fight), 'special');
    pass(6);
    return [99 - skills.getCurrentLevel(core.Skill.PRAYER), player.dealt.slice()];
  }, 5), [[10, [[40, 32]]], [13, [[40, 40]]], [13, [[40, 5]]]]);
});

// ---------------------------------------------------------------- tasks that forbid damage

/** Whether what `kill` does finishes `task` for the player, for the first time or again. */
function finishes(player, task, kill) {
  finished.length = 0;
  kill();
  return finished.some((done) => done.player === player && done.task === task);
}

function boss(t, id, dx, dy) {
  const npc = api.spawnNpc({ id, x: FIELD[0] + dx, y: FIELD[1] + dy, z: 0, wanderRadius: 0 });
  npc.setNeverAttacks?.(true);
  t.after(() => api.removeNpc(npc));
  return npc;
}

/** Vorkath's acid phase, nothing else of it coming: `touch` has a pool of it under the player for a tick. */
async function acid(t) {
  const Specials = unit('bosses/vorkath/Specials.Vorkath');
  const Shared = unit('bosses/vorkath/Shared.Vorkath');
  const player = await bearer(t);
  const vorkath = boss(t, Shared.AWAKE_ID, 6, 6);
  t.mock.method(vorkath.getCombat(), 'getTarget', () => player);
  Specials.startAcid(vorkath, player);
  const fight = Specials.fights.get(vorkath);
  t.after(() => Specials.endFight(vorkath));
  Object.assign(fight, { rapidNextCycle: Infinity, acidEndCycle: Infinity });
  const under = Shared.tileKey(...FIELD);
  const Tasks = unit('bosses/vorkath/CombatAchievements.Vorkath');
  return { player, Tasks, touch(value) {
    roll(t, core.Misc, [Shared.POOL_MAX - Shared.POOL_MIN], value - Shared.POOL_MIN, 'getRandom');
    fight.pools.set(under, null);
    pass(1);
    fight.pools.delete(under);
  }, walk() {
    for (let hits = 0; hits < 12; hits++) Tasks.dealt({ player, target: vorkath });
  } };
}

/** A tile of a dream of The Nightmare's or Phosani's, where the berries of one line reach the player. */
async function corpseFlowers(t, phosani, task) {
  const Common = unit('bosses/nightmare/Common.Nightmare');
  const player = await bearer(t);
  const { cross: [x, y], maxHit } = Common.data.flowers;
  return { player, strike(value) {
    roll(t, Common, [1, maxHit], value, 'randomInt');
    const fight = {
      phosani, state: 'fighting', players: () => [player], at: (_ticks, action) => action(), healShield() {},
      dream: { area: null, arenaTile: () => [x + 1, y + 1], tile: () => player.getLocation().clone() },
      flowers: { active: true, arms: { east: [[x + 1, y]] }, safeArms: new Set(['north']) },
    };
    unit('bosses/nightmare/Flowers.Nightmare').processPlayer(fight, player);
    pass(1);
    return finishes(player, task, () => unit('bosses/nightmare/CombatAchievements.Nightmare').judge(fight, player, Infinity));
  } };
}

/** Tasks that forbid the damage of a special. `strike(value)` has it hit for `value`, and says whether the task can still be done. */
const FORBIDDEN = {
  "Vorkath's acid, for Dodging the Dragon": async (t) => {
    const { player, Tasks, touch } = await acid(t);
    return { player, strike: (value) => finishes(player, 'Dodging the Dragon', () => {
      for (let kills = 0; kills < 5; kills++) {
        Tasks.woke(player);
        if (kills === 0) touch(value);
        Tasks.killed(player);
      }
    }) };
  },
  "Araxxor's cleave, for Perfect Araxxor": async (t) => {
    const Shared = unit('bosses/araxxor/Shared.Araxxor');
    const Tasks = unit('bosses/araxxor/CombatAchievements.Araxxor');
    t.mock.method(unit('bosses/araxxor/Specials.Araxxor'), 'spawnPool', () => {}); // the acid beside it hurts by itself
    const player = await bearer(t);
    const araxxor = boss(t, Shared.BOSS_ID, 8, 0);
    return { player, strike(value) {
      roll(t, core.Misc, [Shared.MELEE_MAX], value, 'getRandom');
      Tasks.spawned(player, araxxor);
      unit('bosses/araxxor/Combat.Araxxor').startCleave(araxxor, player);
      pass(3);
      return finishes(player, 'Perfect Araxxor', () => Tasks.killed(player, 1));
    } };
  },
  "the Hueycoatl's lightning, for Perfect Hueycoatl": async (t) => {
    const Shared = unit('bosses/hueycoatl/Shared.Hueycoatl');
    const Tasks = unit('bosses/hueycoatl/CombatAchievements.Hueycoatl');
    const player = await bearer(t);
    const [tile] = Shared.SYMBOLS.summit.fixed;
    return { player, strike(value) {
      roll(t, Shared, [1, Shared.LIGHTNING_MAX], value, 'randomBetween');
      const strikes = [];
      const session = {
        inBounds: (_player, bounds) => bounds === Shared.SUMMIT_BOUNDS, arenaPlayers: () => [player], authored: () => tile,
        schedule: (_ticks, strike) => strikes.push(strike), viewers: () => [], setLoc() {}, graphic() {}, sound() {},
      };
      unit('bosses/hueycoatl/Attacks.Hueycoatl').symbols(session, [player]);
      for (const strike of strikes) strike();
      pass(1);
      return finishes(player, 'Perfect Hueycoatl', () => {
        for (let kills = 0; kills < 5; kills++) Tasks.killed(player, session, Infinity, 1);
      });
    } };
  },
  'the corpse flowers, for Perfect Nightmare': (t) => corpseFlowers(t, false, 'Perfect Nightmare'),
  "the corpse flowers, for Perfect Phosani's Nightmare": (t) => corpseFlowers(t, true, "Perfect Phosani's Nightmare"),
  "the Stone Guardians' rocks, for Dancing with Statues": async (t) => {
    const { room, player } = await chambers(t, 'GUARDIANS');
    room.attack = () => {};
    const [guardian] = room.guardians;
    const away = (tile) => tile.getDistance(room.blocked[0]);
    const [near] = [[-1, 0], [2, 0], [0, -1], [0, 2]].map(([x, y]) => guardian.getLocation().transform(x, y))
      .sort((a, b) => away(b) - away(a)); // not between them, where they sweep
    return { player, strike(value) {
      roll(t, unit('minigames/cox/Shared.ChambersOfXeric'), [0, unit('minigames/cox/Guardians.ChambersOfXeric').maxHitOf(guardian)], value);
      room.hitByRocks.clear();
      player.moveTo(near.clone());
      room.stomp(guardian, player);
      pass(2);
      return !room.hitByRocks.has(player);
    } };
  },
  "Tekton's stomp, for Blind Spot": async (t) => {
    const { room, player } = await chambers(t, 'TEKTON');
    room.tick = () => {};
    return { player, strike(value) {
      roll(t, unit('minigames/cox/Shared.ChambersOfXeric'), [1, 3], value);
      room.hurt.clear();
      player.moveTo(room.tekton.getLocation().clone());
      room.stomp();
      pass(1);
      return !room.hurt.has(player);
    } };
  },
};
for (const [name, setup] of Object.entries(FORBIDDEN)) {
  test(`${name}: a hit that Block takes to nothing doesn't lose the task`, async (t) => {
    const { player, strike } = await setup(t);
    const struck = (value) => {
      heal(player);
      player.dealt.length = 0;
      const left = strike(value);
      return [player.dealt.slice(), left];
    };
    const onBlock = [struck(1), struck(3)];
    await choose(player, 'PUMMEL');
    assert.deepEqual([...onBlock, struck(1)], [[[[1, 0]], true], [[[3, 2]], false], [[[1, 1]], false]]);
  });
}

test("Vorkath's acid that Block takes to nothing is still a hit, which The Walk forbids", async (t) => {
  const { player, Tasks, touch, walk } = await acid(t);
  touch(1);
  assert.deepEqual([player.dealt, finishes(player, 'The Walk', walk)], [[[1, 0]], false]);
  Tasks.acidStarted(player);
  assert.equal(finishes(player, 'The Walk', walk), true, 'without it');
});

/** What each fight's own damage hands back to what heals, drains or counts by it. */
const DAMAGE = {
  'the Theatre of Blood': () => unit('minigames/tob/Shared.TheatreOfBlood').bossHit,
  'the Tombs of Amascut': () => unit('minigames/toa/Shared.TombsOfAmascut').bossHit,
  'the Chambers of Xeric': () => unit('minigames/cox/Shared.ChambersOfXeric').bossHit,
  'the Abyssal Sire': () => unit('bosses/abyssalsire/Common.AbyssalSire').hurtPlayer,
  'the Alchemical Hydra': () => unit('bosses/alchemicalhydra/Common.AlchemicalHydra').hurtPlayer,
  'the Grotesque Guardians': () => unit('bosses/grotesqueguardians/Common.GrotesqueGuardians').hurtPlayer,
  'the Nightmare': () => unit('bosses/nightmare/Common.Nightmare').damage,
  'the Phantom Muspah': () => unit('bosses/phantommuspah/Hits.PhantomMuspah').damage,
  'Yama': () => unit('bosses/yama/Hits.Yama').damage,
  'the Moons of Peril': () => {
    const { prototype } = unit('bosses/moonsofperil/Fight.MoonsOfPeril').Fight;
    return (player, amount) => prototype.hurt.call({ player }, amount, { spared: true });
  },
};
for (const [name, find] of Object.entries(DAMAGE)) {
  test(`${name}: a hit gives what it takes on Block, and all of it off Block`, async (t) => {
    const player = await bearer(t);
    const damage = find();
    assert.deepEqual(await counted(player, () => {
      player.dealt.length = 0;
      const dealt = damage(player, 20);
      pass(1);
      return [dealt, player.dealt.slice()];
    }, 5), [[16, [[20, 16]]], [20, [[20, 20]]], [20, [[20, 5]]]]);
  });
}
