const assert = require('node:assert/strict');
const { test, before } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
let core, Data, Patches, Tithe, Pets, petId;
const events = new Map(), BASE = 7494389;
before(async () => {
    await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
    core = PluginManager.getCoreApi();
    require('../plugins/skills/farming/Core.Farming').init({ core });
    Data = require('../plugins/skills/farming/Data.Farming');
    Patches = require('../plugins/skills/farming/Patches.Farming');
    Tithe = require('../plugins/skills/farming/Tithe.Farming');
    Data.initializeFarmingData();
    Pets = require('../plugins/npcs/Pets.plugin');
    Pets.register(new Proxy({ core,
        getWorld: () => ({ sendMessage() {} }),
        getRegionManager: () => ({ blocked: () => true }),
        getItemOnGroundManager: () => ({ registerNonGlobal() {}, registerLocation() {} }),
        onCustomEvent: (name, handler) => events.set(name, handler),
        emitCustomEvent: (name, request) => events.get(name)?.(request),
    }, { get: (target, name) => target[name] ?? (() => {}) }));
    petId = Pets.__internals.PETS.find(p => p.enumName === 'TANGLEROOT').itemId;
});
function prepare(t, { level = 34, current = level, xp = 0, roll = 0.99 } = {}) {
    const effects = [], petEvents = [], player = new Player(null);
    const sender = new Proxy({}, { get: (_, key) => key === 'sendSound'
        ? (...args) => { effects.push(['sound', ...args]); return sender; } : () => sender });
    player.setUsername('tithe-rules-fixture');
    player.getPacketSender = () => sender; player.sendMessage = () => {}; player.performAnimation = anim => effects.push(['animation', anim.getId(), anim.getDelay()]);
    player.setAttribute('pets:current', { isRegistered: () => true, getId: () => -1 });
    player.setAttribute(Patches.FARM_ATTRIBUTE, { offset: 0, patches: {}, tools: {} });
    const skills = player.getSkillManager();
    skills.setExperiences(core.Skill.FARMING, xp, false).setMaxLevels(core.Skill.FARMING, level, false)
        .setCurrentLevels(core.Skill.FARMING, current, false);
    t.mock.method(skills, 'addExperiences', () => skills);
    t.mock.method(core.MapObjects, 'get', () => null);
    t.mock.method(core.ObjectManager, 'register', () => {});
    t.mock.method(core.ObjectManager, 'deregister', () => {});
    t.mock.method(core.PluginManager, 'emitCustomEvent', (name, request) => {
        if (name === 'farming:success') petEvents.push(request);
        events.get(name)?.(request);
    });
    t.mock.method(Math, 'random', () => roll);
    let now = Date.UTC(2026, 9, 24);
    t.mock.method(Date, 'now', () => now);
    const inventory = player.getInventory(), seed = Data.itemId('Golovanova seed');
    inventory.add(new core.Item(seed), false).add(new core.Item(Data.itemId('Seed dibber')), false)
        .add(new core.Item(Data.itemId('Watering can(8)')), false);
    const can = inventory.forSlot(2);
    player.moveTo(new core.Location(1806, 3501, 0));
    Tithe.titheLogin({ player });
    t.after(() => Tithe.titheLogout({ player }));
    const plot = Data.CACHE.scenery.find(p => p.id === core.ObjectIdentifiers.TITHE_PATCH && p.y >= 3485);
    const location = { x: plot.x, y: plot.y, z: plot.z };
    Tithe.titheItem({ player, itemId: seed, itemSlot: 0, location });
    Patches.tick();
    assert.equal(inventory.getAmount(seed), 0);
    for (let stage = 0; stage < 3; stage++) {
        Tithe.titheItem({ player, itemId: can.getId(), itemSlot: 2, location });
        Patches.tick();
        now += 60_000;
        Tithe.titheProcess({ player });
    }
    const harvest = () => { Tithe.titheObject({ player, object: { getId: () => core.ObjectIdentifiers.TITHE_PATCH }, location }); Patches.tick(); };
    return { player, inventory, petEvents, harvest, effects, fruit: Data.itemId('Golovanova fruit') };
}

test('Golovanova plays the recorded planting, manual watering and harvest effects only once per success', t => {
    events.clear();
    const f = prepare(t);
    f.harvest();
    f.harvest(); // The cleared plot must not replay the dig.
    assert.deepEqual(f.effects, [
        ['animation', 2291, 15], ['sound', 2432, 1, 15],
        ['animation', 2293, 0], ['sound', 2446, 1, 0],
        ['animation', 2293, 0], ['sound', 2446, 1, 0],
        ['animation', 2293, 0], ['sound', 2446, 1, 0],
        ['animation', 830, 0], ['sound', 1470, 1, 0],
    ]);
    assert.equal(f.inventory.getAmount(f.fruit), 1);
});

const rulesOf = (name, handler) => events.set(name, handler);
test('the Tithe seams: a kept seed, an undying plant and a bigger harvest, and none of it with no listener', t => {
    // No listener: the seed is used, the plant needs its water and one fruit comes.
    events.clear();
    const plain = prepare(t, { level: 34, roll: 0.99 });
    plain.harvest();
    assert.equal(plain.inventory.getAmount(plain.fruit), 1);
    assert.equal(plain.inventory.getAmount(Data.itemId('Golovanova seed')), 0);
});
test('listeners keep the seed, let an unwatered plant grow, waive the level and multiply the harvest', t => {
    events.clear();
    rulesOf('tithe-farm:plant-rules', rules => { rules.keepSeed = true; rules.undying = true; });
    rulesOf('tithe-farm:pick', pick => { pick.amount *= 10; pick.experience *= 10; });
    rulesOf('farming:level-rules', rules => { rules.waived = true; });
    const player = new Player(null), sender = new Proxy({}, { get: () => () => sender });
    player.setUsername('tithe-rules-unwatered');
    player.getPacketSender = () => sender; player.sendMessage = () => {}; player.performAnimation = () => {};
    player.setAttribute('pets:current', { isRegistered: () => true, getId: () => -1 });
    player.setAttribute(Patches.FARM_ATTRIBUTE, { offset: 0, patches: {}, tools: {} });
    const skills = player.getSkillManager(), xp = [];
    skills.setExperiences(core.Skill.FARMING, 0, false).setMaxLevels(core.Skill.FARMING, 1, false).setCurrentLevels(core.Skill.FARMING, 1, false);
    t.mock.method(skills, 'addExperiences', (skill, amount) => { xp.push(amount); return skills; });
    t.mock.method(core.MapObjects, 'get', () => null);
    t.mock.method(core.ObjectManager, 'register', () => {});
    t.mock.method(core.ObjectManager, 'deregister', () => {});
    t.mock.method(core.PluginManager, 'emitCustomEvent', (name, request) => { events.get(name)?.(request); });
    let now = Date.UTC(2026, 9, 24);
    t.mock.method(Date, 'now', () => now);
    const inventory = player.getInventory(), seed = Data.itemId('Golovanova seed');
    inventory.add(new core.Item(seed), false).add(new core.Item(Data.itemId('Seed dibber')), false);
    player.moveTo(new core.Location(1806, 3501, 0));
    Tithe.titheLogin({ player });
    t.after(() => Tithe.titheLogout({ player }));
    const plot = Data.CACHE.scenery.find(p => p.id === core.ObjectIdentifiers.TITHE_PATCH && p.y >= 3485);
    const location = { x: plot.x, y: plot.y, z: plot.z };
    Tithe.titheItem({ player, itemId: seed, itemSlot: 0, location });
    Patches.tick();
    assert.equal(inventory.getAmount(seed), 1, 'the seed was kept, and level 1 planted a level 34 crop');
    for (let stage = 0; stage < 3; stage++) { now += 60_000; Tithe.titheProcess({ player }); }
    Tithe.titheObject({ player, object: { getId: () => core.ObjectIdentifiers.TITHE_PATCH }, location });
    Patches.tick();
    assert.equal(inventory.getAmount(Data.itemId('Golovanova fruit')), 10, 'ten fruit from a plant never watered');
    assert.ok(xp.includes(60), `ten times the harvest XP: ${xp}`);
});
test('the farm door asks 34 Farming unless a listener waives it', t => {
    const enter = waived => {
        events.clear();
        if (waived) rulesOf('farming:level-rules', rules => { rules.waived = true; });
        const player = new Player(null), sender = new Proxy({}, { get: () => () => sender }), said = [];
        player.setUsername('tithe-door-fixture');
        player.getPacketSender = () => sender; player.sendMessage = line => said.push(line);
        player.setAttribute(Patches.FARM_ATTRIBUTE, { offset: 0, patches: {}, tools: {}, tithe: { points: 0, score: 0, expert: true } });
        player.getSkillManager().setExperiences(core.Skill.FARMING, 0, false).setMaxLevels(core.Skill.FARMING, 1, false).setCurrentLevels(core.Skill.FARMING, 1, false);
        t.mock.method(core.PluginManager, 'emitCustomEvent', (name, request) => { events.get(name)?.(request); });
        player.getInventory().add(new core.Item(Data.itemId('Golovanova seed')), false);
        player.moveTo(new core.Location(1804, 3501, 0));
        Tithe.titheObject({ player, object: { getId: () => core.ObjectIdentifiers.FARM_DOOR, getLocation: () => new core.Location(1805, 3501, 0) }, location: { x: 1805, y: 3501, z: 0 } });
        for (let tick = 0; tick < 3; tick++) Patches.tick();
        t.after(() => Tithe.titheLogout({ player }));
        return { player, said };
    };
    const refused = enter(false);
    assert.deepEqual(refused.said, ['You need level 34 Farming to enter.']);
    assert.equal(refused.player.getLocation().getX(), 1804);
    const allowed = enter(true);
    assert.deepEqual(allowed.said, []);
    assert.equal(allowed.player.getLocation().getX(), 1806, 'a waived level enters at Farming 1');
});
