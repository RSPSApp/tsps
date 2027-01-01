// Run after `yarn build`: node --test tests/forgotten-four-ornament-real-table.test.cjs
// The Ancient blood ornament kit (28336) through the REAL drop tables: for each Forgotten Four
// boss as the last awakened kill, the table selected for its actual awakened npc id must drop the
// kit, after the fight's own death transition has run — the order production's drop roll can take
// (boss death handlers and NpcDrops' roll share the death event, and the property the handlers
// read, `npc.__<boss>Fight`, is never cleared, so `fightOf(npc)` must still resolve). A normal
// kill and a player already holding the kit must not drop it. Style follows
// forgotten-four-real-tables.test.cjs (real NpcDrops + real dump, real Player).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test, before, beforeEach } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { Location } = require('../dist/game/model/Location');
const CacheDefinitions = require('../dist/game/cache/CacheDefinitions').CacheDefinitions;
const { Music } = require('../dist/game/Music');
const State = require('../plugins/npcs/ForgottenFourRewards.plugin');
const Drops = require('../plugins/npcs/NpcDrops.plugin');
const OrnamentKit = require('../plugins/bosses/ForgottenFour.OrnamentKit');

const VCommon = require('../plugins/bosses/vardorvis/Common.Vardorvis');
const VFight = require('../plugins/bosses/vardorvis/Fight.Vardorvis');
const DCommon = require('../plugins/bosses/dukesucellus/Common.DukeSucellus');
const DFight = require('../plugins/bosses/dukesucellus/Fight.DukeSucellus');
const DModel = require('../plugins/bosses/dukesucellus/Model.DukeSucellus');
const WCommon = require('../plugins/bosses/whisperer/Common.Whisperer');
const WFight = require('../plugins/bosses/whisperer/Fight.Whisperer');
const LCommon = require('../plugins/bosses/leviathan/Common.Leviathan');
const LFight = require('../plugins/bosses/leviathan/Fight.Leviathan');
const LRewards = require('../plugins/bosses/leviathan/Rewards.Leviathan');

const KIT = OrnamentKit.ITEM_ID;
const tile = ([x, y, z]) => new Location(x, y, z);

/** One api for every plugin, so a roll runs every boss's real `npc-drops:quest-item` listener. */
const handlers = new Map();
const npcDeathHandlers = [];
const api = new Proxy({
    core: {
        CacheDefinitions, Location,
        Animation: class { constructor(id) { this.id = id; } },
        Graphic: class { constructor(id) { this.id = id; } static delayed(id) { return { id }; } static atHeight(id) { return { id }; } },
        GameObject: class { constructor(id, location) { this.id = id; this.location = location; } },
        CombatMethod: class {}, CombatType: { MELEE: 1, MAGIC: 2, RANGED: 3 },
        Task: class { stop() { this.stopped = true; } },
        TaskManager: { submit() {} },
        World: { getProcessCycle: () => 0 },
        RegionManager: { canMovestart: () => true },
        Music,
        ObjectManager: { deregister() {}, objectsAt: () => [] },
        MagicSpellbook: { ARCEUUS: 999 },
        ItemIdentifiers: {},
    },
    persistAttribute() {}, getItemOnGroundManager: () => ({}), getPluginConfig: (_key, fallback) => fallback,
    onCustomEvent(name, fn) { if (!handlers.has(name)) handlers.set(name, []); handlers.get(name).push(fn); },
    emitCustomEvent(name, event) { for (const fn of handlers.get(name) || []) fn(event); },
    onNpcDeath(fn) { npcDeathHandlers.push(fn); },
    onPlayerLogin() {},
}, { get: (target, key) => target[key] ?? (() => {}) });

let leviathanDied = null;

before(async () => {
    await CachePipeline.initialize(path.resolve(__dirname, '..'));
    VCommon.init(api); DCommon.init(api); WCommon.init(api); LCommon.init(api);
    State.register(api);
    Drops.register(api);
    Drops.__internals.loadDrops();
    VFight.attachFight(api);
    DFight.attach(api);
    WFight.attach(api);
    const beforeRewards = npcDeathHandlers.length;
    LRewards.attach(api);
    leviathanDied = npcDeathHandlers.slice(beforeRewards)[0];
    assert.equal(typeof leviathanDied, 'function', 'the Leviathan death listener is registered');
    api.onCustomEvent('combat-achievements:count', (event) => { event.total = 0; });
});

beforeEach((t) => {
    // World scoreboards are neither read nor written by these rolls.
    const write = fs.writeFileSync, rename = fs.renameSync;
    const isScoreboard = (file) => typeof file === 'string' && file.includes('scoreboard');
    t.mock.method(fs, 'writeFileSync', (file, ...args) => (isScoreboard(file) ? undefined : write(file, ...args)));
    t.mock.method(fs, 'renameSync', (from, ...args) => (isScoreboard(from) ? undefined : rename(from, ...args)));
});

/** A real player with the given awakened kill counts; packets go nowhere. */
function looter(counts, { held = false } = {}) {
    const player = new Player(null);
    for (const [boss, attribute] of Object.entries(OrnamentKit.AWAKENED_KILLS))
        if (counts[boss]) player.setAttribute(attribute, counts[boss]);
    const sender = new Proxy({}, { get: (target, key) => target[key] ?? (() => sender) });
    player.getPacketSender = () => sender;
    if (held) player.getInventory().adds(KIT, 1);
    return player;
}

/** An npc the fights can be built on: real id/hitpoints/location, every other method a no-op. */
function bossNpc(id, hitpoints) {
    const base = {
        __hp: hitpoints, getId: () => id,
        getHitpoints() { return this.__hp; }, getMaxHitpoints: () => hitpoints,
        isRegistered: () => true, getLocation: () => new Location(1000, 1000, 0), getSize: () => 2,
        getCurrentDefinition: () => null, getDefinition: () => null, getCombatLevel: () => 1000,
    };
    // Unset `__*Fight` slots must read undefined, as on a real npc: fabricating a truthy
    // function there makes every boss's fightOf(npc) "find" a fight and overwrite verdicts.
    const npc = new Proxy(base, { get: (target, key) =>
        (key in target ? target[key] : typeof key === 'string' && !key.startsWith('__') ? () => npc : undefined) });
    return npc;
}

const BOSSES = {
    vardorvis: {
        table: 'vardorvis',
        awakenedId: () => VCommon.data.npcs.boss,
        build(player, awakened) {
            const npc = bossNpc(VCommon.data.npcs.boss, awakened ? 1400 : 700);
            const session = { player, awakened, quest: false, ended: false, tile, setExit() {},
                area: { getBaseX: () => 1112, getBaseY: () => 3400 } };
            const fight = new VFight.Fight(session, npc);
            session.fight = fight; npc.__vardorvisFight = fight;
            return { npc, die() { npc.__hp = 0; fight.fell(); fight.won(); } };
        },
    },
    duke: {
        table: 'duke_sucellus',
        awakenedId: () => DCommon.data.npcs.awake,
        extraIds: () => [DCommon.data.npcs.dead],
        build(player, awakened) {
            const npc = bossNpc(DCommon.data.npcs.awake, 1697);
            const session = { player, tick: 0, ended: false, fight: null, stats: DModel.statsFor(awakened), tile,
                area: {}, place() {}, passive: [], passiveExpiry: new Map(), removePassive() {}, setExit() {},
                perfectKills: 0, ranSinceKill: false };
            const fight = new DFight.Fight(session, npc);
            session.fight = fight; npc.__dukeSucellusFight = fight;
            fight.active = true; // wake() has happened, as it has by any real kill
            return { npc, die() { npc.__hp = 0; DFight.beforeDeath({ npc }); DFight.death({ npc, killer: player }); } };
        },
    },
    whisperer: {
        table: 'the_whisperer',
        awakenedId: () => WCommon.data.npcs.boss,
        build(player, awakened) {
            const npc = bossNpc(WCommon.data.npcs.boss, awakened ? 2700 : 900);
            const session = { player, awakened, quest: false, ended: false, fight: null, setEntrance() {}, area: { leave() {} } };
            const fight = new WFight.Fight(session, npc);
            session.fight = fight; npc.__whispererFight = fight;
            return { npc, die() {
                npc.__hp = 0; fight.enraged = true; // both deaths come after the enrage heal
                WFight.beforeDeath({ npc }); WFight.onDeathAnimation({ npc }); WFight.onDeath({ npc });
            } };
        },
    },
    leviathan: {
        table: 'the_leviathan',
        awakenedId: () => LCommon.ids.npcs.boss,
        build(player, awakened) {
            const npc = bossNpc(LCommon.ids.npcs.boss, awakened ? 2700 : 900);
            const area = { getChunk: () => null, getBaseX: () => 0, getBaseY: () => 0, tile: (x, y, z) => new Location(x, y, z), remove() {} };
            const session = { player, awakened, quest: false, ended: false, fight: null, tile, area };
            const fight = new LFight.Fight(session);
            session.fight = fight;
            fight.boss = npc; npc.__leviathanFight = fight; // start()'s own assignment
            return { npc, die() { npc.__hp = 0; fight.fell(); leviathanDied({ killer: player, npc, npcId: npc.getId(), damagers: [] }); } };
        },
    },
};

const ALL = { vardorvis: 1, duke: 1, whisperer: 1, leviathan: 1 };
const hasKit = (rows) => rows.some((row) => row.itemId === KIT);

for (const [key, boss] of Object.entries(BOSSES)) {
    test(`${key}: its awakened npc id resolves to the ${boss.table} table carrying the kit`, () => {
        const ids = [boss.awakenedId(), ...(boss.extraIds?.() ?? [])];
        for (const id of ids) {
            const table = Drops.__internals.tablesByNpc.get(id)?.find((candidate) => candidate.table_id === boss.table);
            assert.ok(table, `npc ${id} resolves to ${boss.table}`);
            assert.ok((table.tertiary || []).some((entry) => entry.item_id === KIT), `npc ${id}'s table carries item ${KIT}`);
        }
        assert.equal(Drops.__internals.tableForNpc(boss.awakenedId(), null, null)?.table_id, boss.table);
    });

    test(`${key}: the awakened kill that completes the four drops the kit from the real table`, (t) => {
        t.mock.method(Math, 'random', () => 0.99); // every chain stage and pet/clue roll misses; the kit is 1/1
        const player = looter({ ...ALL, [key]: 0 });
        const fight = boss.build(player, true);
        fight.die();
        const table = Drops.__internals.tableForNpc(boss.awakenedId(), player, fight.npc);
        assert.equal(table.table_id, boss.table);
        const rows = Drops.__internals.rollTable(table, player, fight.npc);
        assert.ok(hasKit(rows), 'the kit drops on the completing awakened kill');
    });

    test(`${key}: a normal kill does not drop the kit`, (t) => {
        t.mock.method(Math, 'random', () => 0.99);
        const player = looter(ALL);
        const fight = boss.build(player, false);
        fight.die();
        const rows = Drops.__internals.rollTable(Drops.__internals.tableForNpc(boss.awakenedId(), player, fight.npc), player, fight.npc);
        assert.ok(!hasKit(rows), 'no kit on a normal kill, even with all four awakened beaten');
    });

    test(`${key}: an awakened kill while already holding the kit does not drop another`, (t) => {
        t.mock.method(Math, 'random', () => 0.99);
        const player = looter({ ...ALL, [key]: 0 }, { held: true });
        const fight = boss.build(player, true);
        fight.die();
        const rows = Drops.__internals.rollTable(Drops.__internals.tableForNpc(boss.awakenedId(), player, fight.npc), player, fight.npc);
        assert.ok(!hasKit(rows), 'a held kit is not re-awarded');
    });
}
