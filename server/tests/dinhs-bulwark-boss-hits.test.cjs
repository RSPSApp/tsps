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

before(async () => {
  ({ core, api } = await World.start([FIELD, CHASM_OF_FIRE, FORTIS_LOBBY, FORTIS_ARENA, ...ARCHIVE]));
  api.registerIncomingDamageModifier((target, hit) => { rolled.add(hit); });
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

/** Puts the bulwark on, on Block, and wears it long enough. `dealt` has each of their direct hits: [before it lands, what it takes]. */
async function arm(player) {
  World.wear(player, 'DINHS_BULWARK');
  await choose(player, 'BLOCK');
  ticks(8, player);
  player.dealt = [];
  const land = player.decrementHealth;
  player.decrementHealth = function decrementHealth(hit) {
    const damage = hit.getDamage();
    const landed = land.call(this, hit);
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

/** Yama's fight on the contract `key`, with him still on his throne. */
async function yama(t, key) {
  const Domain = unit('bosses/yama/Domain.Yama');
  const Fight = unit('bosses/yama/Fight.Yama');
  const player = await bearer(t, CHASM_OF_FIRE);
  assert.equal(Domain.enter(player), true);
  const session = Domain.sessionOf(player);
  t.after(() => session.end());
  until(() => session.area.getPlayers().includes(player), 20, "in Yama's domain", player);
  ticks(4, player);
  session.contract = { key, choice: null };
  Fight.challenge(session);
  assert.equal(session.fight.contract.key, key);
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
    const { raid, player } = await chambers(t, 'TEKTON');
    const room = raid.olmRoom;
    room.attack = () => {};
    Object.assign(room, { risen: true, phase: room.totalPhases });
    player.moveTo(raid.map.landing(raid.map.olmCentre));
    room.rise();
    until(() => !room.rising && room.head?.isRegistered(), 40, 'the Olm rises', player);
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
