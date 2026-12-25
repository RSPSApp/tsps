// Run after `yarn build`: node --test tests/pickables.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { Location } = require('../dist/game/model/Location');
const { ObjectManager } = require('../dist/game/entity/impl/object/ObjectManager');
const { Sounds } = require('../dist/game/Sounds');
const { ItemDefinition } = require('../dist/game/definition/ItemDefinition');
const { HitMask } = require('../dist/game/content/combat/hit/HitMask');
const { Equipment } = require('../dist/game/model/container/impl/Equipment');
const Pickable = require('../plugins/objects/Pickable.plugin');

const log = [];
const tasks = [];
const actionsByName = new Map();
let members = true;
Pickable.register({
    core: { WorldDefinition: { isMembersWorld: () => members } },
    getTaskManager: () => ({ submit: (task) => { task.setRunning(true); tasks.push(task); } }),
    onObjectInteraction: (name, actions) => actionsByName.set(name, actions),
    onCustomEvent: () => {},
});
Sounds.sendSound = (_player, sound) => log.push(`sound ${sound.getId?.() ?? sound.id}`);
ObjectManager.deregister = (object) => log.push(`remove ${object.getId()}`);
ObjectManager.register = (object) => log.push(`add ${object.getId()}`);

function plant(id, name, x = 3200) {
    const location = new Location(x, 3200, 0);
    return { getId: () => id, getLocation: () => location, getType: () => 10, getFace: () => 1, getPrivateArea: () => null, getDefinition: () => ({ getName: () => name }) };
}

function player({ gloves = -1, at = null } = {}) {
    let location = at;
    return {
        isRegistered: () => true,
        getLocation: () => location,
        moveTo: (tile) => { location = tile; },
        getMovementQueue: () => ({ walkToTile: (tile) => log.push(`walk ${tile.getX()},${tile.getY()}`) }),
        getInventory: () => ({ getFreeSlots: () => 10, adds: (id, n) => log.push(`item ${id} x${n}`) }),
        getEquipment: () => ({ get: (slot) => (slot === Equipment.HANDS_SLOT && gloves > 0 ? { getId: () => gloves } : null) }),
        setPositionToFace: () => {},
        performAnimation: (animation) => log.push(`anim ${animation.getId()}`),
        sendMessage: (message) => log.push(message),
        // Typed lines are logged as "spam:..." (ChatType.SPAM is 105).
        getPacketSender: () => ({ sendTypedMessage: (type, message) => log.push(type === 105 ? `spam:${message}` : message) }),
        getCombat: () => ({ getHitQueue: () => ({ addPendingDamage: ([hit]) => log.push(`hit ${hit.getDamage()}${hit.getHitmask?.() === HitMask.GREEN ? ' green' : ''}`) }) }),
    };
}

/** One pick through the registered object action: what its first tick logs, then what the next tick logs. */
function pickOnce(object, who = player({ at: object.getLocation() }), random = 0.5) {
    const original = Math.random;
    Math.random = () => random;
    try {
        log.length = 0;
        tasks.length = 0;
        actionsByName.get(object.getDefinition().getName()).Pick({ player: who, object, definition: object.getDefinition() });
        const first = [...log];
        log.length = 0;
        const pickTask = tasks.shift();
        pickTask?.execute();
        return { first, next: [...log], respawn: tasks.find((task) => task.isRunning()) };
    } finally {
        Math.random = original;
    }
}

test('the data file names items as the cache does, and sweetcorn empties into its empty versions', async () => {
    const { CachePipeline } = require('../dist/game/cache/CachePipeline');
    const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
    await CachePipeline.initialize(path.resolve(__dirname, '..'));
    for (const entry of Pickable._test.PICKABLES) {
        assert.equal(CacheDefinitions.getItem(entry.item).name, entry.itemName, entry.name);
        if (entry.seed) assert.equal(CacheDefinitions.getItem(entry.seed.item).name, entry.seed.itemName, `${entry.name} seed`);
        for (const [pickId, emptyId] of Object.entries(entry.empty ?? {})) {
            assert.deepEqual((CacheDefinitions.getObject(Number(pickId)).actions ?? []).filter(Boolean), ['Pick']);
            assert.equal(CacheDefinitions.getObject(emptyId).name, entry.name);
            assert.deepEqual((CacheDefinitions.getObject(emptyId).actions ?? []).filter(Boolean), [], 'the empty plant has no Pick');
        }
    }
});

test('as captured (potatoes): the animation first, then a tick later the message, the item, the sound and the plant gone', () => {
    const potato = plant(312, 'Potato');
    const { first, next, respawn } = pickOnce(potato);
    assert.deepEqual(first, ['anim 827']);
    assert.deepEqual(next, ['item 1942 x1', 'spam:You pick a potato.', 'sound 2581', 'remove 312']);
    assert.equal(respawn.getDelay(), 49, 'back 50 ticks after the pick started');
    assert.deepEqual(pickOnce(potato).first, [], 'a picked plant cannot be picked again before it is back');
    log.length = 0;
    respawn.execute();
    assert.deepEqual(log, ['add 312']);
    assert.deepEqual(pickOnce(potato).first, ['anim 827'], 'and can be once it is');
});

test('as captured (wheat): grain, and the wheat is back 20 ticks after the pick started', () => {
    const { next, respawn } = pickOnce(plant(15507, 'Wheat', 3300));
    assert.deepEqual(next, ['item 1947 x1', 'spam:You pick some grain.', 'sound 2581', 'remove 15507']);
    assert.equal(respawn.getDelay(), 19);
});

test('wheat from beside it (rsprox 3181, 1718): the step onto it, the pick a tick later, no grain if the player left', () => {
    for (const stays of [true, false]) {
        const wheat = plant(15507, 'Wheat', 3310 + Number(stays));
        const who = player({ at: new Location(wheat.getLocation().getX() + 1, 3200, 0) });
        log.length = 0;
        tasks.length = 0;
        actionsByName.get('Wheat').Pick({ player: who, object: wheat, definition: wheat.getDefinition() });
        assert.deepEqual(log, [`walk ${wheat.getLocation().getX()},3200`], 'only the step on the op tick');
        if (stays) who.moveTo(wheat.getLocation());
        log.length = 0;
        tasks.shift().execute();
        assert.deepEqual(log, ['anim 827'], 'the pick starts on the step tick');
        log.length = 0;
        tasks.shift().execute();
        assert.deepEqual(log, stays ? ['item 1947 x1', 'spam:You pick some grain.', 'sound 2581', 'remove 15507'] : []);
        assert.equal(Pickable._test.picked.has(`${wheat.getLocation().getX()},3200,0`), stays, 'a dropped pick frees the wheat');
    }
});

test('flax disappears 3 times in 16 (Wiki), and sweetcorn turns into its empty version', () => {
    assert.ok(!pickOnce(plant(14896, 'Flax', 3400), player(), 0.5).next.some((line) => line.startsWith('remove')), 'mostly it stays');
    assert.ok(pickOnce(plant(14896, 'Flax', 3401), player(), 0.1).next.includes('remove 14896'));
    const { next } = pickOnce(plant(51829, 'Sweetcorn', 3500));
    assert.deepEqual(next.slice(-2), ['remove 51829', 'add 51831']);
});

test('nettles need gloves (Wiki): bare-handed they sting and give nothing; beekeeper\'s gloves do not count', () => {
    ItemDefinition.forId = (id) => ({ getName: () => (id === 1 ? 'Leather gloves' : id === 2 ? "Beekeeper's gloves" : '') });
    const bare = pickOnce(plant(5253, 'Nettles', 3600), player(), 0.5);
    assert.deepEqual(bare.next, ['You have been stung by the nettles!', 'hit 2 green'], 'a green hitsplat (Wiki)');
    assert.deepEqual(pickOnce(plant(5253, 'Nettles', 3601), player({ gloves: 2 }), 0.5).next.slice(0, 1), ['You have been stung by the nettles!']);
    assert.deepEqual(pickOnce(plant(5253, 'Nettles', 3602), player({ gloves: 1 }), 0.5).next, ['item 4241 x1', 'spam:You pick a handful of nettles.', 'sound 2581', 'remove 5253']);
});

test('as captured (nettles, recs 1001702 and 1000376): the sound with the animation, 2 ticks later the nettles, and they are gone until 15 ticks after the pick started', () => {
    ItemDefinition.forId = (id) => ({ getName: () => (id === 1 ? 'Leather gloves' : '') });
    const nettles = plant(1181, 'Nettles', 3603);
    tasks.length = 0;
    const { first, next, respawn } = pickOnce(nettles, player({ gloves: 1 }), 0.5);
    assert.deepEqual(first, ['anim 827', 'sound 2581']);
    assert.deepEqual(next, ['item 4241 x1', 'spam:You pick a handful of nettles.', 'sound 2581', 'remove 1181']);
    assert.equal(respawn.getDelay(), 13, 'removed 2 ticks in, back 13 ticks later');
    log.length = 0;
    tasks.length = 0;
    actionsByName.get('Nettles').Pick({ player: player({ gloves: 1 }), object: plant(1181, 'Nettles', 3604), definition: nettles.getDefinition() });
    assert.equal(tasks[0].getDelay(), 2, 'the nettles come 2 ticks after the animation');
});

test("nettle gloves: gloves, gauntlets, vambraces, bracers and the Wiki list's others; bracelets do not count", () => {
    const names = { 1: "Black d'hide vambraces", 2: 'Combat bracelet(4)', 3: 'Regen bracelet', 4: 'Crab claw', 5: 'Barrows gloves', 6: 'Bracelet of ethereum (uncharged)', 7: 'Dark tuxedo cuffs', 8: 'Bandos bracers' };
    ItemDefinition.forId = (id) => ({ getName: () => names[id] ?? '' });
    const picks = (gloves, x) => pickOnce(plant(5253, 'Nettles', x), player({ gloves }), 0.5).next[0] !== 'You have been stung by the nettles!';
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map((id, i) => picks(id, 3700 + i)), [true, false, true, true, true, false, false, true]);
});

test('cabbage respawns after 40 to 80 ticks (Wiki)', () => {
    const cabbage = Pickable._test.PICKABLES.find((entry) => entry.name === 'Cabbage');
    assert.equal(Pickable._test.respawnTicks(cabbage, () => 0), 40);
    assert.equal(Pickable._test.respawnTicks(cabbage, () => 0.9999), 80);
});

test('crops give their seed at 3/103 in place of the crop on members worlds, and never on free-to-play', () => {
    const crops = [
        [312, 'Potato', 1942, 5318, 'You pick a potato.', 'You pick a potato seed.'],
        [3366, 'Onion', 1957, 5319, 'You pick an onion.', 'You pick an onion seed.'],
        [1161, 'Cabbage', 1965, 5324, 'You pick a cabbage.', 'You pick a cabbage seed.'],
        [51829, 'Sweetcorn', 5986, 5320, 'You pick some sweetcorn.', 'You pick a sweetcorn seed.'],
    ];
    const chance = 3 / 103;
    let x = 3900;
    members = true;
    for (const [id, name, crop, seed, message, seedMessage] of crops) {
        const below = pickOnce(plant(id, name, x++), player(), chance - 1e-9);
        assert.equal(below.next[0], `item ${seed} x1`, `${name}: the seed replaces the crop`);
        assert.ok(!below.next.includes(`item ${crop} x1`), `${name}: not both`);
        assert.ok(below.next.includes(`spam:${seedMessage}`), `${name}: the seed pick line`);
        assert.ok(!below.next.includes(`spam:${message}`), `${name}: not the crop pick line`);
        assert.ok(below.next.includes('sound 2581'), `${name}: still the pick sound`);
        const at = pickOnce(plant(id, name, x++), player(), chance);
        assert.equal(at.next[0], `item ${crop} x1`, `${name}: at the boundary the crop is given`);
        assert.ok(at.next.includes(`spam:${message}`), `${name}: the crop pick line`);
    }
    const draynor = pickOnce(plant(11494, 'Cabbage', x++), player(), 0);
    assert.equal(draynor.next[0], 'item 1965 x1', 'Draynor Manor cabbage never gives a seed');
    try {
        members = false;
        const f2p = pickOnce(plant(312, 'Potato', x++), player(), 0);
        assert.equal(f2p.next[0], 'item 1942 x1', 'no seeds on free-to-play worlds');
    } finally {
        members = true;
    }
});

// Wild banana trees have their own depletion handler, but use the same pick sound.
const BananaTree = require('../plugins/objects/BananaTree.plugin');
const { Sound } = require('../dist/game/Sound');
const bananaActions = {};
BananaTree.register({
    core: { Sound, Sounds, ChatType: require('../dist/net/protocol/ClientProtocol').ChatType },
    getObjectManager: () => ObjectManager,
    getTaskManager: () => ({ submit: (task) => tasks.push(task) }),
    onObjectInteraction: (name, actions) => Object.assign(bananaActions, actions),
    emitCustomEvent: () => {},
});

test('wild bananas: every successful stage gives one banana and one pick sound (rsprox 4287)', () => {
    for (let id = 2073; id <= 2077; id++) {
        log.length = 0;
        tasks.length = 0;
        bananaActions.Pick({ player: player(), object: plant(id, 'Banana tree', 3700) });
        assert.deepEqual(log.filter(line => line.startsWith('item ')), ['item 1963 x1']);
        assert.deepEqual(log.filter(line => line.startsWith('sound ')), ['sound 2581']);
        assert.ok(log.includes(`add ${id + 1}`));
        assert.ok(log.includes('spam:You pick a banana.'), 'spam (57 recorded, e.g. 239/04287.txt:13598)');
        assert.equal(tasks.length, 1);
    }
});

test('wild bananas: full inventory and searching an empty tree give no reward or pick sound', () => {
    log.length = 0;
    tasks.length = 0;
    const full = player();
    full.getInventory = () => ({ getFreeSlots: () => 0 });
    bananaActions.Pick({ player: full, object: plant(2073, 'Banana tree', 3800) });
    assert.deepEqual(log, ["You don't have enough room in your inventory."]);
    assert.equal(tasks.length, 0);
    log.length = 0;
    bananaActions.Search({ player: player(), object: plant(2078, 'Banana tree', 3800) });
    assert.deepEqual(log, ['spam:There are no bananas left on the tree.']);
});

test('world:picked carries the plant\'s map region (a league\'s "Pick Wheat in Catherby")', () => {
    const picked = [];
    Pickable.register({
        core: { WorldDefinition: { isMembersWorld: () => members } },
        getTaskManager: () => ({ submit: (task) => { task.setRunning(true); tasks.push(task); } }),
        onObjectInteraction: (name, actions) => actionsByName.set(name, actions),
        onCustomEvent: () => {},
        emitCustomEvent: (name, event) => { if (name === 'world:picked') picked.push({ plant: event.plant, region: event.region, itemId: event.itemId }); },
    });
    const wheat = plant(15506, 'Wheat');
    const location = new Location(2820, 3470, 0);
    pickOnce({ ...wheat, getLocation: () => location });
    assert.deepEqual(picked, [{ plant: 'Wheat', region: 11318, itemId: 1947 }]);
});
