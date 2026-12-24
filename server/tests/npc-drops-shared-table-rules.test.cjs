// Run after `yarn build`: node --test tests/npc-drops-shared-table-rules.test.cjs
// What goes with the five shared drop tables of osrsreboxed-db #255 (the import is in npc-drops-shared-seed-tables.test.cjs): a fossil
// from a monster asks Peter's switch, a strung rabbit foot makes the frigatebird's seed nests rarer, and the player SDK's
// drop lookup lists the fossils and both items of a pair. Every plugin is loaded, Peter's included.
const assert = require('node:assert/strict');
const { test, before, after } = require('node:test');
const World = require('./helpers/boss-world.cjs');
const Drops = require('../plugins/npcs/NpcDrops.plugin');
const Peter = require('../plugins/npcs/Peter.plugin');
const dump = require('../data/definitions/npc-drops.json');

const ELSEWHERE = [3200, 3200, 0];
const NUMULITE = 21555, SMALL = 21562, MEDIUM = 21564, LARGE = 21566, RARE = 21568;
const FOSSILS = [SMALL, MEDIUM, LARGE, RARE];
let core;
before(async () => { ({ core } = await World.start([[3700, 3840]])); Drops.__internals.loadDrops(); });
after(World.stop);

const seeded = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const npcIdOf = (table) => Number(Object.keys(dump.npcs).find((id) => dump.npcs[id].tables[0] === table));
const npcAt = (id, [x, y, z]) => new core.NPC(id, new core.Location(x, y, z));

/** What `kills` kills of the NPC roll, as the plugin's own table for it says. */
function roll(t, player, table, kills, at = ELSEWHERE) {
  const id = npcIdOf(table);
  assert.ok(id, `no NPC rolls ${table} first`);
  const npc = npcAt(id, at);
  const rows = Drops.__internals.tablesByNpc.get(id)[0];
  const random = t.mock.method(Math, 'random', seeded(20261223));
  const drops = [];
  for (let i = 0; i < kills; i++) drops.push(...Drops.__internals.rollTable(rows, player, npc));
  random.mock.restore();
  return drops;
}

test('a strung rabbit foot makes the frigatebird\'s seed nests rarer', (t) => {
  const it = World.player(t, ELSEWHERE), SEED_NEST = 22798, SLOTS = 100, FEWER = 95;
  const nests = (outOf) => {
    let slot = 0;
    const random = t.mock.method(Math, 'random', () => (slot + 0.5) / outOf);
    const got = [];
    for (; slot < outOf; slot++) got.push(Drops._test.rollSharedTable('birdNest', it)[0]?.itemId);
    random.mock.restore();
    assert.ok(got.every(Boolean), 'every slot gives a nest');
    return got.filter((id) => id === SEED_NEST).length;
  };
  assert.equal(nests(SLOTS), 65);
  it.getEquipment().setItem(core.Equipment.AMULET_SLOT, new core.Item(core.ItemIdentifiers.STRUNG_RABBIT_FOOT, 1));
  assert.equal(nests(FEWER), 60);
});

test('the player SDK lists who drops a fossil and numulite, and both items of a pair', () => {
  const { dropCatalogue } = require('../plugins/player-sdk/runtime/Queries.PlayerSdk').shared;
  const wyvern = dropCatalogue().get(npcIdOf('longtailed_wyvern'));
  for (const id of [NUMULITE, ...FOSSILS]) assert.ok(wyvern.items.some((item) => item.id === id && item.tertiary && item.rarity > 0), String(id));
  // What comes with another item is listed at that row's chance: the Hydra's water staff and platebody, a bloodveld's bones.
  const chance = (table, id) => dropCatalogue().get(npcIdOf(table)).items.find((item) => item.id === id)?.rarity;
  const near = (value, expected) => assert.ok(Math.abs(value - expected) < 0.0005, `${value}, not ${expected}`);
  near(chance('alchemical_hydra', 1403), 8 / 101);
  near(chance('alchemical_hydra', 1127), 3 / 101);
  near(chance('bloodveld', 526), 10 / 128);
});

test('Peter\'s switch turns off the fossils monsters drop, rare and normal apart, and never the numulite', (t) => {
  const it = World.player(t, ELSEWHERE);
  const kinds = () => new Set(roll(t, it, 'lobstrosity', 30000).map((drop) => drop.itemId).filter((id) => id === NUMULITE || FOSSILS.includes(id)));
  assert.deepEqual([...kinds()].sort(), [NUMULITE, ...FOSSILS]);
  it.setAttribute(Peter._test.RARE_ATTRIBUTE, true);
  assert.deepEqual([...kinds()].sort(), [NUMULITE, SMALL, MEDIUM, LARGE]);
  it.setAttribute(Peter._test.NORMAL_ATTRIBUTE, true);
  assert.deepEqual([...kinds()], [NUMULITE]);
  it.setAttribute(Peter._test.RARE_ATTRIBUTE, false);
  assert.deepEqual([...kinds()].sort(), [NUMULITE, RARE]);
});
