const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const dump = require('../data/definitions/npc-drops.json');
const subtables = require('../data/definitions/npc-drop-subtables.json');
const { REVENANT_IDS } = require('../plugins/npcs/revenants/Data.Revenants');

const ZAROS_SPIRITUAL_TABLES = {
    11290: 'spiritual_warrior_drop_table_zaros',
    11291: 'spiritual_ranger_drop_table_zaros',
    11292: 'spiritual_mage_drop_table_zaros',
};
const ANCIENT_CEREMONIAL_ROBE_IDS = [26221, 26223, 26225, 26227, 26229];

test('the conditional-quantity import preserves upstream table identities and NPC variants', () => {
    // Exclude audited obsolete Wiki titles: five nonattackable cultists and the
    // old manta variant lose stale mappings; current encounters remain intact.
    // RSPSApp/osrsreboxed-db#145 adds 11 ordinary revenants and 22 task variant tables.
    // RSPSApp/osrsreboxed-db#158 adds five canonical tables, including the Ancient Prison variants.
    // RSPSApp/osrsreboxed-db#189 gives Alomone its four ids.
    // A row's own dropversion splits six pages' tables by version (six more tables) and leaves
    // Damis' first form and four of the Scar's lesser demons, with no row of their own, no table.
    // #7295's regenerated export (1be854a5cd) adds the Gorak, goblin-village, Ankou, experiment, ghost,
    // hill-giant and icefiend tables and drops six stale NPC ids: 1150 tables, 3237 NPCs.
    // osrsreboxed-db d28e85e741 (Fractured Archive) adds Bork, The Smorks and Xarth and six NPC ids: 1153, 3243.
    // The Catacombs' magic axes have their own table, and the bloodthirsty nechryarch one for each location: 1155.
    // Each of the two cave goblin guards has one for each version, by the weapon it drops: 1157.
    assert.equal(Object.keys(dump.tables).length, 1157);
    // RSPSApp/osrsreboxed-db#228 (imported by #8770) refreshes the Zombie page, which now lists the
    // unused level 24 zombie 53 as its own version: one more NPC, 3244, on the level 24 table.
    assert.equal(Object.keys(dump.npcs).length, 3244);
    assert.equal(dump.meta.npc_count, Object.keys(dump.npcs).length, 'meta counts every NPC');
    assert.deepEqual(dump.npcs[53].tables, ['zombie_drop_table24'], 'unused level 24 zombie 53 keeps its own version');
    for (const id of [8058, 8060, 13686]) assert.ok(dump.npcs[id], `upstream variant ${id}`);
    for (const id of [8058, 8060, 13686]) assert.deepEqual(dump.npcs[id].tables, [], `quest variant ${id} has no normal boss loot`);
    for (const id of [8059, 8061, 13685]) assert.ok(dump.npcs[id].tables.length > 0, `post-quest variant ${id} retains its table`);
    assert.deepEqual(dump.tables.the_mimic.entries.map(entry => entry.item_id), [8782],
        'canonical NPC table keeps the plank; the existing Mimic handler owns casket rewards');
    assert.deepEqual(dump.tables.bandit_champion.entries.map(entry => entry.item_id), [526, 4600, 1331],
        'canonical conditional rows remain intact; the quest owns the two exclusive rewards');
    for (const [npcId, tableId] of Object.entries(ZAROS_SPIRITUAL_TABLES)) {
        assert.deepEqual(dump.npcs[npcId].tables, [tableId], `${npcId} uses its Ancient Prison table`);
        const robeRows = dump.tables[tableId].entries
            .filter(entry => ANCIENT_CEREMONIAL_ROBE_IDS.includes(entry.item_id))
            .map(({ item_id, weight, out_of }) => [item_id, weight / out_of])
            .sort((a, b) => a[0] - b[0]);
        assert.deepEqual(robeRows, ANCIENT_CEREMONIAL_ROBE_IDS.map(itemId => [itemId, 1 / 640]),
            `${tableId} contains each Ancient ceremonial piece at 1/640`);
    }
    const occult = dump.tables.thermonuclear_smoke_devil.entries.find(e => e.item_id === 12002);
    assert.deepEqual([occult.weight, occult.out_of], [1, 350]);
});

test('Nex keeps both existing supply bundles and her 12-slot pool', () => {
    const table = dump.tables.nex;
    assert.equal(table.main_max_roll, 12);
    const pairs = table.entries.flatMap(entry => (entry.bonus_drops || []).map(bonus => [entry.item_id, bonus.item_id]));
    assert.deepEqual(pairs.sort((a, b) => a[0] - b[0]), [[385, 2434], [6685, 3024]]);
    assert.ok(!table.entries.some(entry => entry.item_id === 2434 || entry.item_id === 3024));
});

test('Vardorvis Coal uses source alternatives in the producer\'s conditional pool', () => {
    const coal = dump.tables.vardorvis.entries.find(entry => entry.item_id === 453);
    // The ordered Forgotten Four export re-bases the 100-slot Wiki rates onto the 78-slot pool
    // that is reachable without the perfect-kill rows; the Wiki rate stays in published_rarity.
    assert.deepEqual([coal.weight, coal.out_of, coal.weight_basis, coal.published_rarity], [8, 78, 'conditional_pool', '8/100']);
    assert.deepEqual(coal.quantity, [130, 130]);
    assert.equal(coal.quantity_selection, 'conditional');
    assert.deepEqual(coal.quantity_alternatives.map(alt => alt.quantity), [[130, 130], [195, 195]]);
    assert.equal(coal.quantity_alternatives[1].condition.type, 'perfect_kill');
});

test('the imported alternatives retain explicit conditions and unknown-distribution accounting', () => {
    const rows = Object.values(dump.tables).flatMap(table => [...(table.entries || []), ...(table.tertiary || [])]);
    const counts = {};
    for (const row of rows.filter(entry => entry.quantity_alternatives)) {
        const type = row.quantity_selection === 'unknown' ? 'unknown' : row.quantity_alternatives[1].condition.type;
        counts[type] = (counts[type] || 0) + 1;
        assert.ok(row.quantity_alternatives.every(alt => alt.quantity.every(Number.isInteger)));
        if (row.quantity_selection === 'conditional') {
            assert.ok(row.quantity_alternatives.slice(1).every(alt => alt.condition?.type));
        }
    }
    assert.deepEqual(counts, { perfect_kill: 99, bounty_task: 2, preferred_method: 3, unknown: 12 });
});

const GWD_REMAINDERS = {
    commander_zilyana: [330, '31.2/127', [[163, 3042], [6687, 3024]]],
    general_graardor: [336, '31.7/127', []],
    kril_tsutsaroth: [396, '36.7/127', [[145, 157], [3026, 189]]],
    kreearra: [480, '43.7/127', [[169, 163]]],
};

test('God Wars generals preserve exact source fractions in one exclusive pool', () => {
    for (const [id, [weight, published, expectedPairs]] of Object.entries(GWD_REMAINDERS)) {
        const table = dump.tables[id];
        assert.equal(table.main_max_roll, 1524, id);
        assert.deepEqual(table.entries.filter(entry => entry.shared_table)
            .map(entry => [entry.shared_table, entry.weight, entry.out_of]),
            [['gwdRareDrop', 96, 1524], ['gwdGem', 24, 1524]], id);
        const pool = table.entries.filter(entry => !entry.always && !entry.pre_roll && !entry.separate_roll);
        assert.equal(pool.reduce((sum, entry) => sum + entry.weight, 0), 1524, id);
        assert.ok(!table.entries.some(entry => entry.separate_roll || entry.pre_roll), `${id}: one exclusive main outcome`);
        assert.deepEqual(table.entries.filter(entry => entry.weight_basis)
            .map(entry => [entry.item_id, entry.weight, entry.out_of, entry.published_rarity]),
            [[995, weight, 1524, published]], id);
        assert.deepEqual(table.entries.flatMap(entry => (entry.bonus_drops || [])
            .map(bonus => [entry.item_id, bonus.item_id])).sort((a,b) => a[0]-b[0]), expectedPairs, id);
    }
    assert.deepEqual(Object.entries(dump.tables).filter(([id]) => !GWD_REMAINDERS[id])
        .flatMap(([id, table]) => table.entries.filter(entry => entry.weight_basis && !['conditional_group', 'conditional_pool'].includes(entry.weight_basis))
            .map(entry => [id, entry.weight_basis, entry.item_id, entry.weight, entry.published_rarity])),
        [['giant_sea_snake', 'remainder', 995, 59, '41/128']], "besides the generals' coins, only the giant's 44 coins, in the slots its page leaves empty");
    const conditionalTables = Object.entries(dump.tables)
        .filter(([, table]) => table.entries.some(entry => entry.weight_basis === 'conditional_group'))
        .map(([id]) => id).sort();
    assert.deepEqual(conditionalTables, ['corporeal_beast']);
    assert.deepEqual(Object.entries(dump.tables).filter(([, table]) => table.entries.some(entry => entry.weight_basis === 'conditional_pool')).map(([id]) => id).sort(),
        ['duke_sucellus', 'the_leviathan', 'the_whisperer', 'vardorvis', 'yama'], 'conditional pools are the Forgotten Four and Yama (what his ordered uniques leave)');
});

test('the revenant import rolls the unique, secondary and main pools on the same kill', async t => {
    const { Server } = require('../dist/Server');
    Server.installProductionPathResolver();
    const { CachePipeline } = require('../dist/game/cache/CachePipeline');
    await CachePipeline.initialize(path.resolve(__dirname, '..'));
    const { PluginManager } = require('../dist/plugins/PluginManager');
    const NpcDrops = require('../plugins/npcs/NpcDrops.plugin');
    NpcDrops.register(PluginManager.createApi('NpcDrops'));
    const { loadDrops, rollOnce, tablesByNpc } = NpcDrops.__internals;
    loadDrops();
    let random = 0;
    t.mock.method(Math, 'random', () => random);
    for (const id of REVENANT_IDS) {
        for (const table of tablesByNpc.get(id)) {
            const tableId = table.table_id;
            const unique = table.entries.find(row => row.roll_group?.startsWith('unique'));
            const secondary = table.entries.find(row => row.roll_group === 'secondary');
            const main = table.entries.find(row => !row.always && !row.separate_roll && !row.pre_roll);
            random = 0;
            assert.deepEqual(rollOnce(table, table.entries, null).map(drop => drop.itemId),
                [unique.item_id, secondary.item_id, main.item_id], tableId);
            random = 1 - Number.EPSILON;
            assert.deepEqual(rollOnce(table, table.entries, null), [], `${tableId} has empty slots`);
        }
    }
});

test('the Zarosian spiritual mage and ranger roll their robes on the exact main pool (osrsreboxed-db#219)', t => {
    // Wiki: Spiritual mage (Zaros) herbs 3.125/2.5/2.5/8.875 of 128 and "a 1 in 128 chance of hitting the unique
    // drop table" for the five 1/640 robes: 5120 slots. Spiritual ranger: the robes in a 640-slot pool.
    const { Server } = require('../dist/Server');
    Server.installProductionPathResolver();
    const drops = require('../plugins/npcs/NpcDrops.plugin').__internals;
    drops.loadDrops();
    for (const [tableId, pool, robeWeight] of [['spiritual_mage_drop_table_zaros', 5120, 8], ['spiritual_ranger_drop_table_zaros', 640, 1]]) {
        const table = dump.tables[tableId];
        assert.equal(table.main_max_roll, pool, tableId);
        assert.ok(table.entries.every(entry => !entry.separate_roll && !entry.pre_roll), `${tableId}: one main roll, no separate robe rolls`);
        assert.equal(table.entries.reduce((sum, entry) => sum + entry.weight, 0), pool, `${tableId}: the pool has no empty part`);
        const npc = Object.values(dump.npcs).find(entry => entry.tables.includes(tableId));
        const loaded = drops.tablesByNpc.get(npc.npc_id).find(entry => entry.table_id === tableId);
        const mainOnly = { ...loaded, entries: loaded.entries.filter(entry => !entry.always), tertiary: [] };
        // Every slot of the pool, once: each robe lands on exactly its slots and never beside another drop.
        let slot = 0;
        t.mock.method(Math, 'random', () => (slot + 0.5) / pool);
        const robes = new Map();
        for (; slot < pool; slot++) {
            const rolled = drops.rollTable(mainOnly, {}, null);
            assert.ok(rolled.length >= 1, `${tableId} slot ${slot} drops something`);
            const robe = rolled.find(drop => ANCIENT_CEREMONIAL_ROBE_IDS.includes(drop.itemId));
            if (robe) {
                assert.equal(rolled.length, 1, `${tableId} slot ${slot}: a robe piece is the whole roll`);
                robes.set(robe.itemId, (robes.get(robe.itemId) ?? 0) + 1);
            }
        }
        t.mock.restoreAll();
        assert.deepEqual([...robes].sort((a, b) => a[0] - b[0]), ANCIENT_CEREMONIAL_ROBE_IDS.map(id => [id, robeWeight]), tableId);
    }
});

test('God Wars unique outcomes do not also roll the main table independently', t => {
    const { Server } = require('../dist/Server');
    Server.installProductionPathResolver();
    const drops = require('../plugins/npcs/NpcDrops.plugin').__internals;
    drops.loadDrops();
    t.mock.method(Math, 'random', () => 0);
    for (const id of Object.keys(GWD_REMAINDERS)) {
        const npc = Object.values(dump.npcs).find(npc => npc.tables.includes(id));
        const loaded = drops.tablesByNpc.get(npc.npc_id).find(table => table.table_id === id);
        const mainOnly = { ...loaded, entries: loaded.entries.filter(entry => !entry.always), tertiary: [] };
        const rolled = drops.rollTable(mainOnly, {}, null);
        assert.equal(rolled.length, 1, `${id}: one unique, no simultaneous main/other unique`);
        assert.equal(rolled[0].itemId, mainOnly.entries[0].item_id, id);
    }
});

test('every slot of the God Wars variant tables lands identically with a ring of wealth', t => {
    const { Server } = require('../dist/Server');
    Server.installProductionPathResolver();
    const drops = require('../plugins/npcs/NpcDrops.plugin').__internals;
    const { isWearingRingOfWealth } = require('../plugins/items/RingOfWealth.plugin');
    const plain = { getEquipment: () => ({ get: () => null }) };
    const wealthy = { getEquipment: () => ({ get: () => ({ getId: () => 11980 }) }) };
    assert.ok(isWearingRingOfWealth(wealthy));
    drops.loadDrops();
    let value = 0;
    t.mock.method(Math, 'random', () => value);
    for (const key of ['gwdRareDrop', 'gwdGem', 'gwdMegaRare']) {
        assert.ok(subtables[key], key);
        const rows = drops.sharedTables.get(key);
        assert.equal(rows.length, subtables[key].entries.length, `${key}: no rows lost on load`);
        assert.equal(rows.reduce((sum, row) => sum + row.weight, 0), 128, key);
        assert.ok(rows.every(row => row.outOf === 128 && !row.nothing), key);
        for (let slot = 0; slot < 128; slot++) {
            value = (slot + 0.5) / 128;
            const rolled = drops.rollSharedTable(key, plain);
            assert.equal(rolled.length, 1, `${key} slot ${slot}`);
            assert.deepEqual(drops.rollSharedTable(key, wealthy), rolled, `${key} slot ${slot} with wealth`);
        }
    }
});
