// Patch actions against rsprox captures of live OSRS (docs/farming.md): lines, channels and ticks.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
let core, Data, Model, Patches, hooks;
before(async () => {
    await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
    core = PluginManager.getCoreApi();
    core.ObjectDefinition.init();
    require('../plugins/skills/farming/Core.Farming').init({ core });
    Data = require('../plugins/skills/farming/Data.Farming');
    Model = require('../plugins/skills/farming/Model.Farming');
    Patches = require('../plugins/skills/farming/Patches.Farming');
    Data.initializeFarmingData();
    hooks = {};
    Patches.attach(new Proxy({}, { get: (_, name) => (...args) => {
        if (['onObjectInteraction', 'onItemOnObject'].includes(name)) hooks[name] = args[0];
        if (name === 'onInterfaceActionClick' && args[0].name === 'farmingOptionClick') hooks[name] = args[0];
    } }));
});
const ticks = (n) => { for (let i = 0; i < n; i++) Patches.tick(); };
/** A player at a patch of `type`; `said` records [channel, text] with 'game' or 'spam', `sounds` the synth ids. */
function fixture(t, type, items = [], native = false) {
    const player = new Player(null), said = [], sounds = [], anims = [], varbits = [];
    const sender = new Proxy({}, { get: (_, name) => name === 'sendTypedMessage' ? (_type, text) => { said.push(['spam', text]); return sender; }
        : name === 'sendSound' ? id => { sounds.push(id); return sender; }
        : name === 'sendVarbit' ? (id, value) => { varbits.push([id, value]); return sender; } : () => sender });
    if (native) t.mock.method(player, 'getSession', () => ({ sendClientPacket() {}, write() {} }));
    else {
        player.getPacketSender = () => sender; player.sendMessage = text => said.push(['game', text]);
        player.performAnimation = animation => anims.push(animation.getId());
    }
    if (!native) { player.busy = () => false; player.getClickDelay().elapsedTime = () => true; }
    player.getSkillManager().setCurrentLevel(core.Skill.FARMING, 99, false);
    if (!native) t.mock.method(core.MapObjects, 'get', () => null);
    const patch = typeof type === 'string' ? Data.CACHE.patches.find(p => p.type === type) : type;
    player.moveTo(new core.Location(patch.x, patch.y, patch.z));
    for (const name of items) player.getInventory().add(new core.Item(Data.itemId(name)), false);
    const state = Patches.stateFor(player, patch);
    state.weeds = 0;
    const event = extra => ({ player, object: { getId: () => patch.id }, location: { x: patch.x, y: patch.y, z: patch.z }, clickType: 1, ...extra });
    const use = item => {
        const id = typeof item === 'number' ? item : Data.itemId(item);
        hooks.onItemOnObject(event({ itemId: id, itemSlot: player.getInventory().getSlotForItemId(id) }));
    };
    const click = option => {
        if (!native) t.mock.method(core.ObjectDefinition, 'forPlayer', () => ({ getInteractions: () => [option] }));
        else {
            player.setNeedsPlacement(false);
            player.getMovementQueue().reset();
            player.getPacketSender().sendVarbit(patch.varbit, Model.patchValue(patch, state));
        }
        if (native) {
            const actions = core.ObjectDefinition.forPlayer(patch.id, player)?.getInteractions();
            assert.ok(actions?.includes(option), `native actions ${JSON.stringify(actions)}`);
            assert.equal(player.busy(), false, 'native player ready');
            hooks.onObjectInteraction(event({ clickType: actions.indexOf(option) + 1 }));
        } else hooks.onObjectInteraction(event());
    };
    return { player, patch, state, said, sounds, anims, varbits, use, click };
}

test('a seed is dibbed with its sound and named with the patch three ticks later', t => {
    const f = fixture(t, 'ALLOTMENT', ['Seed dibber', 'Potato seed', 'Potato seed', 'Potato seed']);
    f.use('Potato seed');
    assert.deepEqual([f.anims, f.sounds], [[2291], [2432]]);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Potato seed')), 0);
    ticks(2);
    assert.equal(f.state.crop, undefined);
    ticks(1);
    assert.equal(f.state.crop, 'POTATO');
    assert.equal(f.state.plantedTick, Model.tickIndex(f.state.plantedAt, Patches.farmFor(f.player).offset));
    assert.deepEqual(f.said, [['spam', 'You plant 3 potato seeds in the allotment.']]);
});

test('planting below the crop level is refused before a seed or patch state changes', t => {
    const f = fixture(t, 'HERB', ['Seed dibber', 'Ranarr seed']);
    f.player.getSkillManager().setCurrentLevel(core.Skill.FARMING, 31, false);
    f.use('Ranarr seed');
    assert.deepEqual(f.said, [['game', 'You need level 32 Farming to plant that.']]);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Ranarr seed')), 1);
    assert.equal(f.state.crop, undefined);
    ticks(3);
    assert.equal(f.state.crop, undefined, 'a refused seed schedules no growth');
});

test('the crop level from the wiki is the planting gate, and boosts count', t => {
    const f = fixture(t, 'HERB', ['Seed dibber', 'Ranarr seed']);
    f.player.getSkillManager().setMaxLevels(core.Skill.FARMING, 30, false).setCurrentLevel(core.Skill.FARMING, 32, false);
    f.use('Ranarr seed');
    ticks(3);
    assert.equal(f.state.crop, 'RANARR');
});

test('a sapling is dug in and named the next tick; hardwood saplings are "the plantpot"', t => {
    for (const [type, sapling, line] of [['TREE', 'Yew sapling', 'You plant the yew sapling in the tree patch.'],
        ['TREE', 'Magic sapling', 'You plant the magic tree sapling in the tree patch.'],
        ['FRUIT_TREE', 'Palm sapling', 'You plant the palm tree sapling in the fruit tree patch.'],
        ['HARDWOOD_TREE', 'Mahogany sapling', 'You plant the plantpot in the hardwood tree patch.'],
        ['SPIRIT_TREE', 'Spirit sapling', 'You plant the Spirit Tree sapling.']]) {
        const f = fixture(t, type, ['Spade', sapling]);
        f.use(sapling);
        assert.deepEqual([f.anims, f.sounds], [[830], [1470]], sapling);
        ticks(1);
        assert.deepEqual(f.said, [['spam', line]], sapling);
        assert.equal(f.player.getInventory().getAmount(Data.itemId('Empty plant pot')), 1, sapling);
    }
});

test('the pot a sapling leaves is the crafted empty plant pot, and it can be filled again at an empty patch', t => {
    assert.equal(Data.itemId('Empty plant pot'), 5350, 'plantpot_empty, as rsprox local 1001562 (rev 241) returns');
    // 5356 "Plant pot" is what planting used to return; pots already in a save still fill.
    for (const pot of ['Empty plant pot', 'Plant pot']) {
        const f = fixture(t, 'TREE', ['Gardening trowel', pot]);
        f.use(pot);
        assert.deepEqual(f.anims, [11121], pot);
        ticks(1);
        assert.equal(f.player.getInventory().getAmount(Data.itemId(pot)), 1, `${pot}: not yet filled`);
        ticks(1);
        assert.equal(f.player.getInventory().getAmount(Data.itemId(pot)), 0, pot);
        assert.equal(f.player.getInventory().getAmount(5354), 1, `${pot}: filled`);
        assert.deepEqual(f.said, [], pot);
    }
});

test('a Varrock tree patch captured by RSProx accepts a yew sapling', t => {
    // Recording 127 (rev 227): OpLocT(id=8391, x=3192, z=3230, selectedObj=5373).
    const patch = Data.CACHE.patches.find(p => p.id === 8391 && p.x === 3192 && p.y === 3230 && p.z === 0);
    assert.ok(patch, 'captured tree patch is present in the Farming patch table');
    const f = fixture(t, patch, ['Rake', 'Spade', 'Yew sapling']);
    f.state.weeds = 3;
    f.click('Rake');
    ticks(14);
    assert.equal(f.state.weeds, 0, 'raking makes the initially weedy tree patch plantable');
    f.use('Yew sapling');
    ticks(1);
    assert.equal(f.state.crop, 'YEW');
    assert.deepEqual(f.said, [['spam', 'You plant the yew sapling in the tree patch.']]);
});

test('planting XP waits until a harvest or check-health event', t => {
    const f = fixture(t, 'FLOWER', ['Seed dibber', 'Marigold seed', 'Spade']);
    const xp = [];
    t.mock.method(f.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push([skill, amount]));
    f.use('Marigold seed');
    ticks(3);
    assert.deepEqual(xp, []);
    Object.assign(f.state, { stage: Data.CROPS.get('MARIGOLD').stages, status: 'grown', lives: 1,
        nextAt: Number.MAX_SAFE_INTEGER, plantExperiencePending: true });
    t.mock.method(core.ObjectDefinition, 'forPlayer', () => ({ getInteractions: () => ['Pick'] }));
    hooks.onObjectInteraction({ player: f.player, object: { getId: () => f.patch.id },
        location: { x: f.patch.x, y: f.patch.y, z: f.patch.z }, clickType: 1 });
    ticks(3);
    assert.deepEqual(xp.map(([, amount]) => amount), [Data.CROPS.get('MARIGOLD').harvest, Data.CROPS.get('MARIGOLD').plant]);
});

test('checking a tree awards pending planting XP with its health-check XP', t => {
    const f = fixture(t, 'TREE');
    const crop = Data.CROPS.get('YEW'), xp = [];
    t.mock.method(f.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push([skill, amount]));
    Object.assign(f.state, { crop: crop.key, stage: crop.stages, status: 'grown', lives: 0,
        checked: false, plantExperiencePending: true, nextAt: Number.MAX_SAFE_INTEGER });
    f.click('Check-health');
    assert.deepEqual(xp.map(([, amount]) => amount), [crop.check, crop.plant]);
    assert.equal(f.state.plantExperiencePending, false);
});

test('a persisted herb without the new XP flag gets its deferred planting XP at harvest', t => {
    const patch = Data.CACHE.patches.find(p => p.type === 'HERB' && (p.x !== 2826 || p.y !== 3694));
    const f = fixture(t, patch);
    const crop = Data.CROPS.get('GUAM'), xp = [];
    Object.assign(f.state, { crop: crop.key, stage: crop.stages, status: 'grown', checked: false,
        lives: 1, nextAt: Number.MAX_SAFE_INTEGER });
    delete f.state.plantExperiencePending;
    t.mock.method(f.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push([skill, amount]));
    t.mock.method(Math, 'random', () => 0.999999);
    const picked = [];
    t.mock.method(core.PluginManager, 'emitCustomEvent', (name, event) => { if (name === 'farming:harvested') picked.push(event); });
    assert.equal(Patches.harvest(f.player, f.patch), false, 'the last herb pick clears the crop');
    // The league tasks for Weiss, the Troll Stronghold and Prifddinas read the patch's map square.
    assert.deepEqual(picked.map((event) => [event.crop, event.region]), [['GUAM', ((f.patch.x >> 6) << 8) | (f.patch.y >> 6)]]);
    assert.deepEqual(xp.map(([, amount]) => amount), [crop.harvest, crop.plant]);
    assert.equal(f.state.plantExperiencePending, false);
});

test('legacy non-herbs and explicit false do not receive planting XP twice', t => {
    const nonHerb = fixture(t, 'ALLOTMENT');
    Object.assign(nonHerb.state, { crop: 'POTATO' });
    delete nonHerb.state.plantExperiencePending;
    const xp = [];
    t.mock.method(nonHerb.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push(amount));
    assert.equal(Patches.awardPendingPlantExperience(nonHerb.player, nonHerb.patch, nonHerb.state), false);
    assert.deepEqual(xp, []);

    const paid = fixture(t, 'HERB');
    Object.assign(paid.state, { crop: 'GUAM', plantExperiencePending: false });
    t.mock.method(paid.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push(amount));
    assert.equal(Patches.awardPendingPlantExperience(paid.player, paid.patch, paid.state), false);
    assert.deepEqual(xp, []);
});

test('single-crop patches reject early clearing; multi-crop patches allow it without XP', t => {
    const unique = fixture(t, 'MUSHROOM', ['Spade']);
    const uniqueCrop = Data.CROPS.get('MUSHROOM');
    Object.assign(unique.state, { crop: uniqueCrop.key, stage: 1, status: 'growing', plantExperiencePending: true });
    unique.use('Spade');
    assert.deepEqual(unique.said, [['game', 'You cannot dig up a healthy crop while it is growing in this patch.']]);
    assert.equal(unique.state.crop, 'MUSHROOM');

    const multi = fixture(t, 'ALLOTMENT', ['Spade']);
    Object.assign(multi.state, { crop: 'POTATO', stage: 1, status: 'growing', plantExperiencePending: true });
    const xp = [];
    t.mock.method(multi.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push([skill, amount]));
    multi.use('Spade');
    assert.ok(multi.player.getDialogueManager().getCurrent() instanceof core.OptionDialogue);
    hooks.onInterfaceActionClick({ player: multi.player, buttonId: core.OptionDialogue.OPTIONS_WIDGET_ID, action: 1 });
    ticks(5);
    assert.equal(Patches.stateFor(multi.player, multi.patch).crop, undefined);
    assert.deepEqual(xp, [], 'clearing a healthy immature crop gives no planting XP');
});

test('a healthy herb can be cleared early at the unlocked Troll Stronghold patch', t => {
    const patch = Data.CACHE.patches.find(p => p.type === 'HERB' && p.x === 2826 && p.y === 3694 && p.z === 0);
    assert.ok(patch, 'the normal Troll Stronghold herb patch is present');
    const f = fixture(t, patch, ['Spade']);
    t.mock.method(core.PluginManager, 'emitCustomEvent', (name, request) => {
        if (name === 'quest:is-complete' && request.key === 'my_arms_big_adventure') request.complete = true;
    });
    Object.assign(f.state, { crop: 'GUAM', stage: 1, status: 'growing', plantExperiencePending: true });
    const xp = [];
    t.mock.method(f.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push(amount));
    f.use('Spade');
    assert.ok(f.player.getDialogueManager().getCurrent() instanceof core.OptionDialogue);
    hooks.onInterfaceActionClick({ player: f.player, buttonId: core.OptionDialogue.OPTIONS_WIDGET_ID, action: 1 });
    ticks(5);
    assert.equal(Patches.stateFor(f.player, patch).crop, undefined);
    assert.deepEqual(xp, [], 'clearing a healthy immature herb gives no planting XP');
});

test('a sapling in the wrong patch names the patch it belongs in', t => {
    const f = fixture(t, 'TREE', ['Spade', 'Palm sapling']);
    f.use('Palm sapling');
    assert.deepEqual(f.said, [['game', 'You can only plant palm tree saplings in a fruit tree patch.']]);
});

test('compost is poured at once and the patch treated and named two ticks later', t => {
    const f = fixture(t, 'TREE', ['Ultracompost']);
    f.use('Ultracompost');
    assert.deepEqual([f.anims, f.sounds], [[2283], [2427]]);
    ticks(1);
    assert.equal(f.state.compost, 0);
    ticks(1);
    assert.equal(f.state.compost, 3);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Bucket')), 1);
    assert.deepEqual(f.said, [['game', 'You treat the tree patch with ultracompost.']]);
});

test('inspect is one paragraph about the patch, with the gardener line when protected', t => {
    const f = fixture(t, 'FRUIT_TREE');
    f.click('Inspect');
    Object.assign(f.state, { crop: 'PALM', stage: 3, status: 'growing', compost: 3, protected: true });
    f.click('Inspect');
    assert.deepEqual(f.said.map(([, text]) => text), [
        'This is a fruit tree patch. The soil has not been treated. The patch is empty and weeded.',
        'This is a fruit tree patch. The soil has been treated with ultracompost. The patch has Palm tree growing in it and is at state 3/6.',
        'A nearby gardener is looking after this patch for you.']);
});

test('raking swings two ticks after the click and pulls a weed every four ticks after that', t => {
    const f = fixture(t, 'HERB', ['Rake']);
    f.state.weeds = 2;
    f.click('Rake');
    ticks(1);
    assert.deepEqual(f.anims, []);
    ticks(1);
    assert.deepEqual([f.anims, f.sounds], [[2273], [2442]]);
    ticks(4);
    assert.equal(f.state.weeds, 1);
    ticks(4);
    assert.equal(f.state.weeds, 0);
    assert.equal(f.anims.length, 2);
});

test('raking with a full inventory clears the patch for XP, silently losing the weeds that do not fit', t => {
    for (const free of [0, 1]) {
        const f = fixture(t, 'ALLOTMENT', ['Rake', ...Array(27 - free).fill('Spade')]);
        const inventory = f.player.getInventory(), skills = f.player.getSkillManager();
        const full = t.mock.method(inventory, 'full');
        const before = skills.getExperience(core.Skill.FARMING);
        f.state.weeds = 3;
        f.click('Rake');
        ticks(2);
        for (const left of [2, 1, 0]) {
            ticks(4);
            assert.equal(f.state.weeds, left);
        }
        assert.equal(f.anims.filter(id => id === 2273).length, 3);
        assert.equal(inventory.getAmount(Data.itemId('Weeds')), free);
        assert.equal(inventory.getAmount(Data.itemId('Spade')), 27 - free);
        assert.ok(skills.getExperience(core.Skill.FARMING) > before);
        assert.equal(full.mock.callCount(), 0);
        assert.deepEqual(f.said, []);
    }
});

// Rev 243, worlds 464 (16953–16972) and 422 (14252–14259).
for (const [cropKey, picks, full] of [['TORSTOL', 7, false], ['SNAPDRAGON', 3, true]]) {
    test(`herb harvest plays one sound per delivered ${cropKey} until ${full ? 'full' : 'empty'}`, t => {
        const patch = Data.CACHE.patches.find(p => p.id === (full ? 8152 : 8150));
        const f = fixture(t, patch, Array(full ? 25 : 1).fill('Spade'));
        const crop = Data.CROPS.get(cropKey);
        Object.assign(f.state, { crop: crop.key, stage: crop.stages, status: 'grown',
            lives: picks + Number(full), nextAt: Number.MAX_SAFE_INTEGER });
        t.mock.method(Math, 'random', () => 0.999999);
        f.click('Harvest');
        for (let i = 0; i < picks; i++) {
            if (i) ticks(2);
            assert.deepEqual(f.anims, Array(i + 1).fill(2282));
            assert.equal(f.sounds.length, i);
            ticks(1);
            assert.equal(f.player.getInventory().getAmount(crop.produce), i + 1);
            assert.deepEqual(f.sounds, Array(i + 1).fill(2581));
        }
        ticks(4);
        assert.equal(f.sounds.length, picks);
        assert.deepEqual(f.said.at(-1), full ? ['spam', 'You have run out of inventory space.']
            : ['game', 'The herb patch is now empty.']);
    });
}

test('no herb sound if the last slot fills between the swing and the pick', t => {
    const f = fixture(t, Data.CACHE.patches.find(p => p.id === 8150), Array(27).fill('Spade'));
    const crop = Data.CROPS.get('TORSTOL');
    Object.assign(f.state, { crop: crop.key, stage: crop.stages, status: 'grown', lives: 1, nextAt: Number.MAX_SAFE_INTEGER });
    f.click('Harvest');
    assert.deepEqual(f.anims, [2282]);
    f.player.getInventory().add(new core.Item(Data.itemId('Spade')), false);
    ticks(4);
    assert.equal(f.player.getInventory().getAmount(crop.produce), 0);
    assert.deepEqual(f.sounds, []);
});

test('an allotment harvest says it begins, digs every three ticks and says when it is empty', t => {
    const f = fixture(t, 'ALLOTMENT', ['Spade']);
    Object.assign(f.state, { crop: 'POTATO', stage: 4, status: 'grown', lives: 1, nextAt: Number.MAX_SAFE_INTEGER });
    t.mock.method(Math, 'random', () => 0.999999);
    f.click('Harvest');
    assert.deepEqual([f.anims, f.sounds], [[830], [1470]]);
    assert.deepEqual(f.said, [['spam', 'You begin to harvest the allotment.']]);
    ticks(1);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Potato')), 1);
    assert.deepEqual(f.said.at(-1), ['game', 'The allotment is now empty.']);
});

test('a fruit tree picks high and names each fruit two ticks after the pick', t => {
    const f = fixture(t, 'FRUIT_TREE');
    Object.assign(f.state, { crop: 'PALM', stage: 6, status: 'grown', checked: true, lives: 6, nextAt: Number.MAX_SAFE_INTEGER });
    f.click('Pick-coconut');
    assert.deepEqual(f.anims, [2280]);
    ticks(1);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Coconut')), 0);
    ticks(1);
    assert.deepEqual([f.sounds, f.said], [[2437], [['spam', 'You pick a coconut.']]]);
    ticks(1);
    assert.deepEqual(f.anims, [2280, 2280]);
});

test('a healthy tree is examined for disease on the spam channel', t => {
    for (const [type, crop, line] of [['TREE', 'YEW', 'You examine the tree for signs of disease and find that it is in perfect health.'],
        ['SPIRIT_TREE', 'SPIRIT_TREE', 'You examine the Spirit Tree for signs of disease and find that it is in perfect health.']]) {
        const f = fixture(t, type);
        t.mock.method(Math, 'random', () => 0.999999);
        Object.assign(f.state, { crop, stage: Data.CROPS.get(crop).stages, status: 'grown', lives: 0, nextAt: Number.MAX_SAFE_INTEGER });
        f.click('Check-health');
        assert.deepEqual(f.said, [['spam', line]], crop);
    }
});

test('digging up a dead crop digs twice and clears the patch five ticks after the click', t => {
    const f = fixture(t, 'HERB', ['Spade']);
    const xp = [];
    t.mock.method(f.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push([skill, amount]));
    Object.assign(f.state, { crop: 'GUAM', stage: 2, status: 'dead', plantExperiencePending: true,
        nextAt: Number.MAX_SAFE_INTEGER });
    f.click('Clear');
    assert.deepEqual(f.said, [['spam', 'You start digging the farming patch...']]);
    ticks(3);
    assert.deepEqual(f.anims, [830, 830]);
    ticks(1);
    assert.equal(Patches.stateFor(f.player, f.patch).crop, 'GUAM');
    ticks(1);
    assert.equal(Patches.stateFor(f.player, f.patch).crop, undefined);
    assert.deepEqual(f.said.at(-1), ['spam', 'You have successfully cleared this patch for new crops.']);
    assert.deepEqual(xp.map(([, amount]) => amount), [Data.CROPS.get('GUAM').plant]);
});

test('a missing rake names the farming patch', t => {
    const f = fixture(t, 'HOPS');
    f.state.weeds = 3;
    f.click('Rake');
    assert.deepEqual(f.said, [['game', 'You need a rake to weed a farming patch.']]);
});

// Items used on a patch in the wrong state (rsprox.net local 1000104, 1000278, 1000340, 1000454, 819).
test('a seed on a weedy patch says the patch needs weeding first and keeps the seed', t => {
    const f = fixture(t, 'HERB', ['Seed dibber', 'Ranarr seed']);
    f.state.weeds = 3;
    f.use('Ranarr seed');
    assert.deepEqual(f.said, [['game', 'This patch needs weeding first.']]);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Ranarr seed')), 1);
    assert.equal(f.state.crop, undefined);
});
test('plant cure on an empty patch and on a healthy crop names each state and keeps the cure', t => {
    const f = fixture(t, 'ALLOTMENT', ['Plant cure']);
    f.use('Plant cure');
    Object.assign(f.state, { crop: 'POTATO', status: 'growing', stage: 1 });
    f.use('Plant cure');
    assert.deepEqual(f.said, [['game', 'This farming patch is empty.'], ['game', "This patch doesn't need curing."]]);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Plant cure')), 1);
});
test('an unpotted tree seed on its patch says it is planted in a plantpot', t => {
    const calquat = fixture(t, 'CALQUAT', ['Spade', 'Calquat tree seed']);
    calquat.use('Calquat tree seed');
    assert.deepEqual(calquat.said, [['game', 'You can only plant calquat tree seeds in a plantpot.']]);
    const crystal = fixture(t, 'CRYSTAL_TREE', ['Spade', 'Crystal acorn']);
    crystal.use('Crystal acorn');
    assert.deepEqual(crystal.said, [['game', 'You can only plant a crystal acorns in a plantpot.']]);
    assert.equal(crystal.player.getInventory().getAmount(Data.itemId('Crystal acorn')), 1);
    assert.equal(crystal.state.crop, undefined);
    for (const [seed, line] of [['Willow seed', 'willow tree seeds'], ['Magic seed', 'Magic Tree seeds']]) {
        const tree = fixture(t, 'TREE', ['Spade', seed]);
        tree.use(seed);
        assert.deepEqual(tree.said, [['game', `You can only plant ${line} in a plantpot.`]]);
    }
});
test('a rake on a patch without weeds names the patch and does not start raking', t => {
    const f = fixture(t, 'BUSH', ['Rake']);
    Object.assign(f.state, { crop: 'JANGERBERRIES', status: 'growing', stage: 1 });
    f.use('Rake');
    ticks(6);
    assert.deepEqual(f.said, [['game', "This bush patch doesn't need weeding right now."]]);
    assert.deepEqual(f.anims, []);
});
test('compost on the hespori patch is refused and the bucket kept', t => {
    const f = fixture(t, 'HESPORI', ['Ultracompost']);
    f.use('Ultracompost');
    ticks(3);
    assert.deepEqual(f.said, [['game', "This patch won't benefit from that kind of treatment."]]);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Ultracompost')), 1);
    assert.equal(f.state.compost ?? 0, 0);
});

/** A player holding `cans` watering cans next to a water source called `source` (no patch within reach). */
function waterSource(t, source, cans = ['Watering can'], objectId = 879) {
    const player = new Player(null), said = [], sounds = [], anims = [], boxes = [];
    const sender = new Proxy({}, { get: (_, name) => name === 'sendTypedMessage' ? (_type, text) => { said.push(['spam', text]); return sender; }
        : name === 'sendSound' ? id => { sounds.push(id); return sender; } : () => sender });
    player.getPacketSender = () => sender; player.sendMessage = text => said.push(['game', text]);
    player.performAnimation = animation => anims.push(animation.getId());
    player.busy = () => false; player.getClickDelay().elapsedTime = () => true;
    player.getDialogueManager().startDialogues = chain => boxes.push(chain);
    t.mock.method(core.ObjectDefinition, 'forPlayer', () => ({ getName: () => source }));
    player.moveTo(new core.Location(3221, 3225, 0));
    for (const name of cans) player.getInventory().add(new core.Item(Data.itemId(name)), false);
    const object = { getId: () => objectId };
    const use = slot => hooks.onItemOnObject({ player, object, location: { x: 3221, y: 3226, z: 0 },
        itemId: player.getInventory().forSlot(slot).getId(), itemSlot: slot });
    const names = () => cans.map((_, slot) => core.CacheDefinitions.getItem(player.getInventory().forSlot(slot).getId()).name);
    return { player, said, sounds, anims, boxes, use, names };
}
// Issue 6474 item 3. rsprox 1108 (Water pump), 127 and 1855 (Fountain), 3267 (Water barrel), 3275 (cans from one click).
test('a can on a fountain or water barrel fills on the click, then the other empty cans follow every 4 ticks', t => {
    for (const [source, line] of [['fountain', 'You fill the watering can from the fountain.'], ['water barrel', 'You fill the watering can from the water barrel.']]) {
        const f = waterSource(t, source, ['Watering can(3)', 'Watering can', 'Watering can', 'Watering can(8)', 'Watering can']);
        f.use(0);
        assert.deepEqual(f.names(), ['Watering can(8)', 'Watering can', 'Watering can', 'Watering can(8)', 'Watering can'], 'only the clicked can on the click');
        assert.deepEqual([f.anims, f.sounds, f.said], [[832], [2609], [['spam', line]]], source);
        ticks(3);
        assert.equal(f.anims.length, 1, 'nothing before the fourth tick');
        ticks(1);
        assert.deepEqual(f.names(), ['Watering can(8)', 'Watering can(8)', 'Watering can', 'Watering can(8)', 'Watering can'], 'the lowest empty can next');
        assert.deepEqual([f.anims, f.sounds, f.said.length], [[832, 832], [2609, 2609], 2], source);
        ticks(4);
        assert.deepEqual(f.names(), ['Watering can(8)', 'Watering can(8)', 'Watering can(8)', 'Watering can(8)', 'Watering can']);
        ticks(4);
        assert.deepEqual(f.names(), Array(5).fill('Watering can(8)'));
        ticks(8);
        assert.deepEqual([f.anims.length, f.sounds.length, f.said.length], [4, 4, 4], 'the chain ends with the last empty can');
    }
});
test('the chain skips a part-filled can and stops when the player moves or uses another can', t => {
    const f = waterSource(t, 'fountain', ['Watering can', 'Watering can(3)', 'Watering can', 'Watering can']);
    f.use(0);
    ticks(4);
    assert.deepEqual(f.names(), ['Watering can(8)', 'Watering can(3)', 'Watering can(8)', 'Watering can'], 'the part-filled can is not taken');
    f.player.moveTo(new core.Location(3222, 3225, 0));
    ticks(12);
    assert.deepEqual([f.names()[3], f.anims.length], ['Watering can', 2], 'walking away ends it');
    const again = waterSource(t, 'fountain', ['Watering can', 'Watering can', 'Watering can']);
    again.use(0);
    again.use(2);
    assert.deepEqual(again.names(), ['Watering can(8)', 'Watering can', 'Watering can(8)']);
    ticks(8);
    assert.deepEqual(again.names(), ['Watering can(8)', 'Watering can(8)', 'Watering can(8)'], 'a later use restarts the chain from that click');
});
test("a Gricoller's can is never taken by the chain", t => {
    const f = waterSource(t, 'fountain', ['Watering can', "Gricoller's can"]);
    f.use(0);
    ticks(12);
    assert.deepEqual([f.anims.length, f.said.length], [1, 1]);
});
test('the Water pump gives the plain line, and a full can or a damaged pump changes nothing', t => {
    const pump = waterSource(t, 'water pump', ['Watering can'], 52646);
    pump.use(0);
    assert.deepEqual([pump.names(), pump.said], [['Watering can(8)'], [['spam', 'You fill the watering can.']]]);
    const full = waterSource(t, 'fountain', ['Watering can(8)']);
    full.use(0);
    assert.deepEqual([full.anims, full.sounds, full.said], [[], [], []]);
    const damaged = waterSource(t, 'water pump', ['Watering can'], core.ObjectIdentifiers.WATER_PUMP_2);
    damaged.use(0);
    assert.deepEqual([damaged.names(), damaged.said], [['Watering can'], [['game', 'This water pump is damaged.']]]);
});
test('a can dropped on a well is refused with its message box and stays empty', t => {
    const f = waterSource(t, 'well', ['Watering can'], 46805);
    f.use(0);
    assert.equal(f.boxes.length, 1, 'the refusal is a message box');
    assert.deepEqual([f.names(), f.anims, f.sounds, f.said], [['Watering can'], [], [], []]);
});

test("Otto's Farming tasks as recorded: the varbits and the line as the seed takes root or the pot is smashed (243/970002)", t => {
    const LEARNED = ['game', 'You feel you have learned more of barbarian ways. Otto might wish to talk to you more.'];
    const train = (f, barbarian) => { Patches.farmFor(f.player).barbarian = barbarian; return barbarian; };
    const sections = f => f.varbits.filter(([id]) => [9609, 9610, 9614].includes(id));
    const pots = f => f.player.getInventory().getAmount(Data.itemId('Empty plant pot'));
    t.mock.method(Math, 'random', () => 0.99); // no crushed seeds

    const bare = fixture(t, 'FLOWER', ['Marigold seed']);
    train(bare, { planting: 1, smashing: 0, autoSmash: false });
    bare.use('Marigold seed');
    ticks(2);
    assert.deepEqual(sections(bare), [], 'not while the seed is dibbed (tick 2455)');
    ticks(1);
    assert.deepEqual(sections(bare), [[9609, 2]], 'three ticks later (tick 2458)');
    assert.deepEqual(bare.said, [LEARNED, ['spam', 'You plant a marigold seed in the flower patch.']]);

    // autoSmash true: a save from when Otto's task itself turned the smashing on.
    for (const autoSmash of [false, true]) {
        const oak = fixture(t, 'TREE', ['Spade', 'Oak sapling']);
        const training = train(oak, { planting: 3, smashing: 1, autoSmash });
        oak.use('Oak sapling');
        assert.deepEqual(sections(oak), [], 'not while it is dug in (tick 3285)');
        ticks(1);
        assert.deepEqual(sections(oak), [[9610, 2], [9614, 1]], 'the next tick (tick 3286)');
        assert.deepEqual(training, { planting: 3, smashing: 2, autoSmash: true });
        assert.deepEqual(oak.said, [LEARNED, ['spam', 'You plant the oak sapling in the tree patch.']]);
        assert.equal(pots(oak), 0);
    }

    // A done task sends and says nothing again; a spirit tree does not count, so its pot stays; the switch keeps its say.
    for (const [type, item, tool, barbarian, left] of [['FLOWER', 'Marigold seed', null, { planting: 2, smashing: 0, autoSmash: false }, 0],
        ['TREE', 'Oak sapling', 'Spade', { planting: 3, smashing: 2, autoSmash: true }, 0],
        ['TREE', 'Oak sapling', 'Spade', { planting: 3, smashing: 3, autoSmash: false }, 1],
        ['SPIRIT_TREE', 'Spirit sapling', 'Spade', { planting: 3, smashing: 1, autoSmash: false }, 1]]) {
        const f = fixture(t, type, [tool, item].filter(Boolean));
        const training = train(f, { ...barbarian });
        f.use(item);
        ticks(3);
        assert.ok(f.state.crop, `${item} is planted`);
        assert.deepEqual([sections(f), training, pots(f)], [[], barbarian, left], item);
        assert.ok(!f.said.some(([, text]) => text === LEARNED[1]), item);
    }
});

// The Hosidius Vinery: rsprox 4223 (rev 238, world 367).
const fertiliser = () => core.ItemIdentifiers.SULPHUROUS_FERTILISER_3;
const VINE_PROTECTED = '<br>These patches are automatically protected.';
test('Dig on an empty vine shows the saltpetre box without a trowel, and with one digs two ticks after the click, the patch treated seven after (t2113, t2462-2469)', t => {
    const f = fixture(t, 'GRAPES', ['Saltpetre']);
    f.click('Dig');
    const box = f.player.getDialogueManager().getCurrent();
    assert.ok(box instanceof core.DoubleItemStatementDialogue);
    assert.deepEqual([box.getItemIds(), box.getText()], [[Data.itemId('Gardening trowel'), Data.itemId('Saltpetre')],
        'You can treat the patch by digging saltpetre into it with<br>a trowel.']);
    assert.deepEqual([f.anims, f.state.compost], [[], 0]);
    f.player.getInventory().add(new core.Item(Data.itemId('Gardening trowel')), false);
    f.click('Dig');
    const saltpetre = () => f.player.getInventory().getAmount(Data.itemId('Saltpetre'));
    assert.deepEqual([f.anims, f.sounds], [[], []], 'nothing on the click (t2462)');
    ticks(1);
    assert.deepEqual([f.anims, f.sounds], [[], []]);
    ticks(1);
    assert.deepEqual([f.anims, f.sounds], [[2272], [2433]], 'the trowel two ticks after the click (t2464)');
    ticks(4);
    assert.deepEqual([f.state.compost, saltpetre()], [0, 1]);
    ticks(1);
    assert.deepEqual([f.state.compost, saltpetre()], [1, 0], 'treated seven ticks after the click (t2469)');
    f.click('Inspect');
    assert.deepEqual(f.said.filter(([channel]) => channel === 'game'),
        [['game', `This is a grapevine patch. The patch has been treated with saltpetre.${VINE_PROTECTED}`]]);
});

test('saltpetre used on an empty vine digs on the same ticks as Dig (by analogy with t2462-2469)', t => {
    const f = fixture(t, 'GRAPES', ['Saltpetre', 'Gardening trowel']);
    f.use('Saltpetre');
    assert.deepEqual(f.anims, []);
    ticks(2);
    assert.deepEqual([f.anims, f.sounds], [[2272], [2433]]);
    ticks(4);
    assert.equal(f.state.compost, 0);
    ticks(1);
    assert.deepEqual([f.state.compost, f.player.getInventory().getAmount(Data.itemId('Saltpetre'))], [1, 0]);
});

test('a grape seed on another patch is for "a vine patch", as the Wiki quotes live (Grape seed, Changes, 31 October 2019)', t => {
    const f = fixture(t, 'HERB', ['Seed dibber', 'Grape seed']);
    f.use('Grape seed');
    assert.deepEqual(f.said, [['game', 'You can only plant grape seeds in a vine patch.']]);
    assert.equal(f.player.getInventory().getAmount(Data.itemId('Grape seed')), 1);
});

test('a grape seed is planted in "the grapevine patch" (t2212-2215)', t => {
    const f = fixture(t, 'GRAPES', ['Seed dibber', 'Grape seed']);
    f.state.compost = 1;
    f.use('Grape seed');
    ticks(3);
    assert.equal(f.state.crop, 'GRAPE');
    assert.deepEqual(f.said, [['spam', 'You plant a grape seed in the grapevine patch.']]);
});

test('sulphurous fertiliser is poured like compost, named with 22 Farming XP two ticks later and refused a second time (t2225-2230, t2355)', t => {
    const f = fixture(t, 'GRAPES');
    const xp = [];
    t.mock.method(f.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push([skill, amount]));
    for (let i = 0; i < 2; i++) f.player.getInventory().add(new core.Item(fertiliser()), false);
    Object.assign(f.state, { compost: 1, crop: 'GRAPE', stage: 1, status: 'growing' });
    f.use(fertiliser());
    assert.deepEqual([f.anims, f.sounds], [[2283], [2427]]);
    ticks(1);
    assert.deepEqual([f.state.sulphurous, xp], [undefined, []]);
    ticks(1);
    const held = id => f.player.getInventory().getAmount(id);
    assert.deepEqual([f.state.sulphurous, held(fertiliser()), held(Data.itemId('Bucket'))], [true, 1, 1]);
    assert.deepEqual(xp, [[core.Skill.FARMING, 22]], 'update_stat_v2 farming +22 with the line (t2227)');
    f.use(fertiliser());
    ticks(2);
    f.click('Inspect');
    assert.deepEqual(f.said, [['game', 'You treat the grapevine patch with sulphurous fertiliser.'],
        ['game', 'This grapevine patch has already been treated with sulphurous fertiliser.'],
        ['game', `This is a grapevine patch. The patch has something growing in it. The soil has been treated with sulphurous fertiliser.${VINE_PROTECTED}`]]);
    assert.deepEqual([f.anims, held(fertiliser()), xp.length], [[2283], 1, 1]);
});

test('an untreated empty vine takes the fertiliser too, with its 22 XP, and says so with the patch empty (t2478-2487)', t => {
    const f = fixture(t, 'GRAPES');
    const xp = [];
    t.mock.method(f.player.getSkillManager(), 'addExperiences', (skill, amount) => xp.push(amount));
    f.player.getInventory().add(new core.Item(fertiliser()), false);
    f.use(fertiliser());
    ticks(2);
    f.click('Inspect');
    assert.deepEqual([f.state.compost, xp, f.said.at(-1)], [0, [22],
        ['game', `This is a grapevine patch. The patch is empty. The soil has been treated with sulphurous fertiliser.${VINE_PROTECTED}`]]);
});

test('sulphurous fertiliser multiplies only a vine\'s upper chance-to-save value by 1.2, floored after the boosts (Wiki: Grape seed charts)', () => {
    const grape = Data.CROPS.get('GRAPE');
    const fertilised = (level, secateurs = false, attas = false) => Model.saveLifeChance(grape, level, secateurs, false, 0, attas, true);
    // The published upper value 170 becomes 204; secateurs and Attas give 234.
    assert.deepEqual([Model.saveLifeChance(grape, 99), fertilised(99)], [171 / 256, 205 / 256]);
    assert.equal(fertilised(99, true, true), 235 / 256);
    // The lower value -50 is unchanged; level 36 rounds the interpolated value.
    assert.deepEqual([Model.saveLifeChance(grape, 36), fertilised(36)], [30 / 256, 42 / 256]);
    assert.equal(Model.saveLifeChance(Data.CROPS.get('RANARR'), 99, false, false, 0, false, true), 81 / 256, 'only a vine');
});

test('a fertilised vine keeps a pick\'s life on a roll that ends an untreated vine', t => {
    const crop = Data.CROPS.get('GRAPE');
    // Between the untreated 171/256 and the fertilised 205/256 at level 99.
    const roll = 200 / 256;
    for (const sulphurous of [false, true]) {
        const f = fixture(t, 'GRAPES');
        Object.assign(f.state, { compost: 1, crop: crop.key, stage: crop.stages, status: 'grown', checked: true, lives: 1,
            nextAt: Number.MAX_SAFE_INTEGER, sulphurous });
        t.mock.method(Math, 'random', () => roll);
        f.click('Pick');
        ticks(1);
        assert.deepEqual([f.player.getInventory().getAmount(crop.produce), f.state.lives, f.state.status],
            sulphurous ? [1, 1, 'grown'] : [1, 0, 'dead'], `sulphurous ${sulphurous}`);
        Math.random.mock.restore();
        // Walking off ends the picking, so no later test's ticks pick from this vine.
        f.player.moveTo(new core.Location(f.patch.x + 20, f.patch.y, f.patch.z));
        ticks(1);
    }
});


test('ordinary grape harvest consumes its last life at the published upper threshold', t => {
    const f = fixture(t, 'GRAPES', [], true);
    const crop = Data.CROPS.get('GRAPE');
    Object.assign(f.state, { crop: crop.key, stage: crop.stages, status: 'grown', checked: true,
        lives: 1, nextAt: Number.MAX_SAFE_INTEGER });
    t.mock.method(Math, 'random', () => 171 / 256);
    f.click('Pick');
    ticks(1);
    assert.equal(f.player.getInventory().getAmount(crop.produce), 1);
    assert.equal(f.state.lives, 0);
    assert.equal(f.state.status, 'dead');
});


test('ordinary grape life-save chances match every published yield chart endpoint', () => {
    const crop = Data.CROPS.get('GRAPE');
    const rows = [
        [false, false, false, -50, 170], [false, true, false, -44, 186],
        [false, false, true, -52, 178], [false, true, true, -46, 195],
        [true, false, false, -50, 204], [true, true, false, -44, 223],
        [true, false, true, -52, 213], [true, true, true, -46, 234],
    ];
    for (const [sulphurous, secateurs, attas, low, high] of rows) {
        for (const level of [36, 70, 99, 120]) {
            const capped = Math.min(99, level);
            const expected = (1 + Math.floor((low * (99 - capped) + high * (capped - 1)) / 98 + 0.5)) / 256;
            assert.equal(Model.saveLifeChance(crop, level, secateurs, false, 0, attas, sulphurous), expected,
                `${sulphurous}/${secateurs}/${attas}/${level}`);
        }
    }
});


test('blessed grape life-save chances match every published yield chart endpoint', () => {
    const crop = Data.CROPS.get('GRAPE');
    const rows = [
        [false, false, false, -70, 151], [false, true, false, -64, 166],
        [false, false, true, -73, 158], [false, true, true, -67, 174],
        [true, false, false, -50, 181], [true, true, false, -44, 199],
        [true, false, true, -52, 189], [true, true, true, -46, 208],
    ];
    for (const [sulphurous, secateurs, attas, low, high] of rows) {
        for (const level of [36, 70, 99, 120]) {
            const capped = Math.min(99, level);
            const expected = (1 + Math.floor((low * (99 - capped) + high * (capped - 1)) / 98 + 0.5)) / 256;
            assert.equal(Model.saveLifeChance(crop, level, secateurs, false, 0, attas, sulphurous, true), expected,
                `${sulphurous}/${secateurs}/${attas}/${level}`);
        }
    }
});

test('blessed grape native harvest uses its chart on both sides of every level-99 threshold', t => {
    const crop = Data.CROPS.get('GRAPE');
    const highs = [[151, 166, 158, 174], [181, 199, 189, 208]];
    for (const sulphurous of [false, true]) for (const secateurs of [false, true]) for (const attas of [false, true]) {
        const numerator = highs[Number(sulphurous)][Number(secateurs) + 2 * Number(attas)] + 1;
        for (const saved of [true, false]) {
            const f = fixture(t, 'GRAPES', ["Bologa's blessing", ...(secateurs ? ['Magic secateurs'] : [])], true);
            Object.assign(f.state, { crop: crop.key, stage: crop.stages, status: 'grown', checked: true,
                lives: 1, nextAt: Number.MAX_SAFE_INTEGER, sulphurous });
            if (attas) {
                const anima = Data.CACHE.patches.find(p => p.type === 'ANIMA');
                Patches.farmFor(f.player).patches[Data.patchKey(anima)] = { crop: 'ATTAS', stage: 0,
                    plantedAt: Date.now() - 1000, nextAt: Date.now() + 60_000, status: 'growing' };
            }
            t.mock.method(Math, 'random', () => (numerator - (saved ? 0.5 : 0)) / 256);
            f.click('Pick'); ticks(1);
            assert.equal(f.player.getInventory().getAmount(Data.itemId("Zamorak's grapes")), 1);
            assert.equal(f.player.getInventory().getAmount(Data.itemId("Bologa's blessing")), 0);
            assert.equal(f.state.lives, saved ? 1 : 0, `${sulphurous}/${secateurs}/${attas}/${saved}`);
            assert.equal(f.state.status, saved ? 'grown' : 'dead');
            f.player.moveTo(new core.Location(f.patch.x + 20, f.patch.y, f.patch.z)); ticks(1);
            Math.random.mock.restore();
        }
    }
});

test('native grape harvest returns to ordinary yield after the last blessing', t => {
    const f = fixture(t, 'GRAPES', ["Bologa's blessing"], true);
    const crop = Data.CROPS.get('GRAPE');
    Object.assign(f.state, { crop: crop.key, stage: crop.stages, status: 'grown', checked: true,
        lives: 2, nextAt: Number.MAX_SAFE_INTEGER });
    t.mock.method(Math, 'random', () => 160 / 256);
    f.click('Pick'); ticks(1);
    assert.equal(f.state.lives, 1, 'the blessed pick consumes a life');
    assert.equal(f.player.getInventory().getAmount(Data.itemId("Bologa's blessing")), 0);
    ticks(3);
    assert.equal(f.player.getInventory().getAmount(Data.itemId("Zamorak's grapes")), 1);
    assert.equal(f.player.getInventory().getAmount(crop.produce), 1);
    assert.equal(f.state.lives, 1, 'the ordinary pick saves its life at the same roll');
    f.player.moveTo(new core.Location(f.patch.x + 20, f.patch.y, f.patch.z)); ticks(1);
});
