// Run after `yarn build`: node --test tests/ring-of-life-scenes.test.cjs
// The ring of life takes its wearer out of falls, traps, minigames and fights by the hits their own scripts give:
// what they left ends, nothing takes them back, and they lose nothing but the ring. Every plugin is loaded, and
// World.process() ticks real players. Only the damage is fixed, so that the first hit leaves few Hitpoints.
const assert = require('node:assert/strict');
const { after, before, test } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');

const LUMBRIDGE = '3222,3218,0', LOW = 6;
const RING_LINE = 'Your ring of life saves you and is destroyed in the process.';
const CARRIED = [['SHARK', 5], ['COINS', 1234], ['ABYSSAL_WHIP', 1]];
const plugin = (file) => require(`../plugins/${file}`);
let core, api, ids;
/** Whoever's next hit is made to leave LOW Hitpoints; those that still land on their way out don't kill. */
let next = null, leaving = null;

before(async () => {
  ({ core, api } = await World.start([[3222, 3218], [2572, 9499], [2588, 9573], [1246, 10085], [2400, 5986], [2913, 3451], [2466, 2845], [2152, 4545]]));
  new NpcDefinitionLoader().load();
  ids = core.ItemIdentifiers;
  api.onCustomEvent('combat:damage-apply', ({ target, hit }) => {
    if (!(hit.getDamage() > 0)) return;
    if (target === leaving) hit.setDamage(1);
    if (target !== next) return;
    leaving = next;
    next = null;
    hit.setDamage(target.getHitpoints() - LOW);
  });
});
after(() => World.stop());

const where = (it) => { const at = it.getLocation(); return [at.getX(), at.getY(), at.getZ()].join(); };
const wearsRing = (it) => it.getEquipment().contains(ids.RING_OF_LIFE);
const carried = (it) => CARRIED.map(([name]) => [name, it.getInventory().getAmount(ids[name])]);

function wearer(t, at) {
  const it = World.player(t, at);
  World.wear(it, 'RING_OF_LIFE');
  for (const [name, amount] of CARRIED) it.getInventory().adds(ids[name], amount);
  World.tick();
  it.messages.length = 0;
  next = it;
  leaving = null;
  return it;
}

const questNamed = (name) => plugin('quests/QuestRuntime').questNamed(name);

/** Struck within `limit` ticks, out at Lumbridge with everything but the ring, and left alone there. */
function escapes(it, limit = 100) {
  const from = it.getPrivateArea();
  assert.ok(World.until(() => next === null, limit), 'struck');
  assert.ok(World.until(() => where(it) === LUMBRIDGE, 6), `out: ${where(it)}`);
  assert.deepEqual([wearsRing(it), it.messages.filter((line) => line === RING_LINE).length], [false, 1]);
  it.setPoisonDamage(0); // which it doesn't cure (Wiki)
  const left = it.getHitpoints();
  for (let tick = 0; tick < 30; tick++) {
    World.tick();
    assert.equal(where(it), LUMBRIDGE, `still there ${tick + 1} ticks later`);
    assert.ok(it.getHitpoints() >= left, 'nothing hurts them any more');
  }
  assert.deepEqual(carried(it), CARRIED);
  assert.ok(!it.busy() && !it.isUntargetable() && !it.getMovementQueue().isMovementBlocked(), 'free');
  assert.equal(it.getPrivateArea() ?? null, null);
  if (from) {
    assert.deepEqual(World.npcs((npc) => npc.getPrivateArea?.() === from).map((npc) => npc.getId()), [], 'nobody left behind');
    assert.ok(from.isDestroyed(), 'the instance is gone');
  }
}

test('a fall that moves the player as it hurts them (the Yanille trapdoor)', async (t) => {
  const it = wearer(t, [2572, 9499]);
  await World.send(it, { type: 'object_option', id: 412, x: 2571, y: 9499, clickType: 1 });
  escapes(it);
});

test("the Hallowed Sepulchre: a trap's way back to its checkpoint doesn't keep them there", (t) => {
  const it = wearer(t, [2400, 5986]);
  const run = plugin('minigames/hallowedsepulchre/Run.HallowedSepulchre').start(it, 0);
  assert.ok(World.until(() => run.running, 20), 'on the first floor');
  // The tiles its bolts and swords pass, then on them until one strikes.
  const tiles = new Set();
  World.tick(30, () => { for (const npc of World.npcs((each) => each.getPrivateArea?.() === run.area)) tiles.add(where(npc)); });
  for (const tile of tiles) {
    it.moveTo(new core.Location(...tile.split(',').map(Number)));
    if (World.until(() => next === null, 15)) break;
  }
  escapes(it, 0);
  assert.ok(run.ended);
});

test('the Volcanic Mine', (t) => {
  const it = wearer(t, [2400, 5986]);
  const { Game } = plugin('minigames/volcanicmine/Game.VolcanicMine');
  const Mine = plugin('minigames/volcanicmine/Common.VolcanicMine');
  const game = new Game();
  game.join(it);
  World.tick(3);
  Mine.hurt(it, 10);
  escapes(it, 0);
  assert.equal(game.players.size, 0);
  assert.equal(it.getInventory().contains(Mine.data.items.vessel), false, 'its vessel stays there');
});

test("Hespori's cave", (t) => {
  const it = wearer(t, [1246, 10085]);
  const patch = plugin('skills/farming/Data.Farming').CACHE.patches.find((entry) => entry.type === 'HESPORI');
  const Patches = plugin('skills/farming/Patches.Farming');
  Object.assign(Patches.stateFor(it, patch), { crop: 'HESPORI', status: 'grown', stage: 3, nextAt: Number.MAX_SAFE_INTEGER, hesporiLoot: undefined });
  Patches.farmFor(it).deathbank = [];
  plugin('skills/farming/Hespori.Farming').harvestHespori(it, patch);
  escapes(it);
});

for (const [name, start] of [
  ['the assassins of While Guthix Sleeps', (it) => {
    it.moveTo(new core.Location(2913, 3451, 1));
    World.tick();
    api.emitCustomEvent('npc-dialogue:action', { player: it, npcId: core.NpcIdentifiers.THAERISK, stepId: 'c_eyt5', handled: false });
  }],
  ['the Fragment of Seren (Song of the Elves)', async (it) => {
    questNamed('Song of the Elves').setStage(it, 190);
    for (const done of ['camp-defense-complete', 'camp-battle', 'fragment-fought']) it.setAttribute(`quest.song_of_the_elves.${done}`, true);
    it.setAttribute('quest.song_of_the_elves.late-chapter', 19);
    it.moveTo(new core.Location(2152, 4545, 1));
    World.tick(2);
    await World.send(it, { type: 'object_option', id: 3222, x: 2150, y: 4545, clickType: 1 }); // the scout's cave, back to her
    World.tick(2);
    await World.send(it, { type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 }); // Yes.
    World.tick();
  }],
]) {
  test(`a quest's fight: ${name}`, async (t) => {
    const it = wearer(t, [3222, 3225]);
    await start(it);
    World.tick();
    assert.ok(it.getPrivateArea(), 'the fight began');
    escapes(it);
  });
}

for (const [name, place, start] of [
  ['the Fragment of Seren (memoriam device)', [3222, 3225], (it) => {
    questNamed('Song of the Elves').complete(it, { experience: false, scroll: false, announce: false });
    api.emitCustomEvent('memoriam-device:challenge', { player: it });
  }],
  ['Galvek (Pool of Dreams)', [2466, 2845], (it) => {
    questNamed('Dragon Slayer II').complete(it, { experience: false, scroll: false, announce: false });
    const POOL = 31825;
    plugin('quests/quests/DragonSlayerII.Quest')._test.reminisce({ player: it, objectId: POOL, option: 'Reminisce' });
  }],
]) {
  test(`a replay of a quest's fight, safe to die in: ${name} uses up a Hardcore Group Ironman's ring only (Wiki)`, (t) => {
    let it = wearer(t, place);
    start(it);
    World.tick();
    const area = it.getPrivateArea();
    assert.ok(area, 'the fight began');
    assert.ok(World.until(() => next === null, 100), 'struck');
    World.tick(3);
    assert.deepEqual([wearsRing(it), it.isTeleportingReturn(), it.messages.includes(RING_LINE)], [true, false, false]);
    assert.ok(it.getPrivateArea() === area && it.getHitpoints() > 0, 'still fighting');

    it = wearer(t, place);
    api.emitCustomEvent('ironman:set-mode', { player: it, mode: 'group-hardcore' });
    start(it);
    World.tick();
    escapes(it);
  });
}

const CRYSTAL_LINE = 'Your escape crystal saves you and is destroyed in the process.';
const raids = {
  'the Tombs of Amascut': [[3359, 9113], (t, it) => {
    const party = plugin('minigames/toa/Parties.TombsOfAmascut').createParty(it);
    const raid = plugin('minigames/toa/RaidState.TombsOfAmascut').begin(it);
    t.after(() => { raid.dispose(); party.disband?.(); });
    raid.enterRoom(it, 'MAIN_HALL', { leaderOnly: false });
    return raid.area;
  }],
  'the Theatre of Blood': [[3663, 3219], (t, it) => {
    plugin('minigames/tob/Parties.TheatreOfBlood').create(it);
    const raid = plugin('minigames/tob/RaidState.TheatreOfBlood').begin(it);
    t.after(() => raid.dispose());
    raid.enter(it);
    return raid.area;
  }],
  'the Chambers of Xeric': [[1233, 3567], (t, it) => {
    const Parties = plugin('minigames/cox/Parties.ChambersOfXeric');
    const party = Parties.create(it, { key: it.getUsername() });
    const raid = party.raid = new (plugin('minigames/cox/RaidState.ChambersOfXeric').Raid)(party);
    t.after(() => { raid.destroy('empty'); Parties.disband(party); });
    raid.enter(it);
    return raid.map;
  }],
};
for (const [name, [place, enter]] of Object.entries(raids)) {
  test(`${name}: an escape crystal takes its wearer out alone, over a few ticks; the ring, cape or necklace isn't used up too`, (t) => {
    const crystal = plugin('items/escapecrystal/Common.EscapeCrystal').crystalId();
    for (const [worn, setting, hitpoints, hit, held = 0] of [
      ['RING_OF_LIFE', 'afk', 30, 22],
      ['RING_OF_LIFE', 'afk', 9, 0],
      ['DEFENCE_CAPE', 'ring', 30, 22],
      ['DEFENCE_CAPE', 'ring', 30, 22, 5], // held as it fires, and past the way out (Ba-Ba's banana peel)
      ['PHOENIX_NECKLACE', 'afk', 9, 0],
      ['PHOENIX_NECKLACE', 'afk', 9, 3], // this one takes Hitpoints in the first two raids, and heals there as before
    ]) {
      const it = World.player(t, place);
      World.wear(it, worn);
      const area = enter(t, it);
      assert.ok(World.until(() => it.getPrivateArea() === area && !it.isNeedsPlacement(), 20), 'inside');
      World.tick(10);
      it.setAttribute(`tob:crystal-${setting}`, true); // one configuration serves every raid
      it.getInventory().adds(crystal, 1);
      if (setting === 'ring') core.EquipPacketListener.equip(it, crystal, it.getInventory().getSlotForItemId(crystal), core.Inventory.INTERFACE_ID);
      it.lastInputCycle = -1000;
      it.setHitpoints(hitpoints);
      it.messages.length = 0;
      const what = `${worn}, ${hit} at ${hitpoints}, held ${held}`;
      for (let tick = 0; tick < 12; tick++) {
        it.getMovementQueue().setBlockMovement(tick < held);
        // Nothing lands on the way out of the Tombs: a 0 there answers nothing either.
        if (tick === 0 || (tick === 1 && name.includes('Tombs'))) it.getCombat().getHitQueue().addPendingDamage([new core.HitDamage(hit, core.HitMask.RED)]);
        World.tick();
        assert.ok(!it.isTeleportingReturn(), `${what}: no teleport of the ring's`);
      }
      assert.notEqual(it.getPrivateArea() ?? null, area, `${what}: out`);
      const heals = worn === 'PHOENIX_NECKLACE' && hit > 0 && !name.includes('Chambers');
      assert.equal(it.messages.filter((line) => line === CRYSTAL_LINE).length, 1, what);
      assert.equal(it.messages.filter((line) => /saves you|necklace heals/.test(line)).length, heals ? 2 : 1, what);
      assert.equal(it.getEquipment().contains(ids[worn]), !heals, `${what}: still worn`);
    }
  });
}
