// Run after `yarn build`: node --test tests/farming-tree-felled.test.cjs
// Felling a farmed tree ends the chop as a wild tree's does. rsprox local 1000118 (rev 226) tick 600: the last willow
// log from a tree patch, sound 2734 and the idle sequence on the same tick, the patch turning to its stump, and no
// other line. rsprox 1853 (rev 227, Leagues V) tick 616: chopping a fruit tree down sends sequence -1, sound 2734 and
// "You chop down the fruit tree." on one tick. Real Player, Inventory, cache, Woodcutting and farming plugins; only the
// packets, the plugin API and the map lookup are stubbed.
const assert = require('node:assert/strict');
const { before, test } = require('node:test');
require('../dist/Server').Server.installProductionPathResolver();
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const { Player } = require('../dist/game/entity/impl/player/Player');
const TREE_DOWN = 2734;
let core, Data, Patches, Woodcutting, task, chop;
const farmingEvents = new Map();
before(async () => {
    await CachePipeline.initialize(require('node:path').resolve(__dirname, '..'));
    core = PluginManager.getCoreApi();
    require('../plugins/skills/farming/Core.Farming').init({ core });
    Data = require('../plugins/skills/farming/Data.Farming');
    Patches = require('../plugins/skills/farming/Patches.Farming');
    Data.initializeFarmingData();
    Patches.attach(new Proxy({ onCustomEvent(name, fn) { farmingEvents.set(name, fn); } },
        { get: (api, key) => api[key] ?? (() => {}) }));
    Woodcutting = require('../plugins/skills/Woodcutting.plugin');
    const tasks = [], custom = new Map();
    Woodcutting.register(new Proxy({
        core,
        getTaskManager: () => ({ submit: t => tasks.push(t) }),
        getObjectManager: () => core.ObjectManager,
        getItemOnGroundManager: () => core.ItemOnGroundManager,
        onCustomEvent(name, fn) { custom.set(name, fn); },
        emitCustomEvent(name, event) { farmingEvents.get(name)?.(event); },
    }, { get: (api, key) => api[key] ?? (() => {}) }));
    task = tasks.find(t => t.activeSessions);
    chop = custom.get('woodcutting:chop');
});

/** A player beside a grown, health-checked patch tree of `type`, holding a dragon axe at 99 Woodcutting. */
function fixture(t, type, crop) {
    const patch = Data.CACHE.patches.find(p => p.type === type);
    const tree = new core.GameObject(patch.id, new core.Location(patch.x, patch.y, patch.z), 10, 0, null);
    t.mock.method(core.MapObjects, 'get', (id, loc) => id === tree.getId() && loc.equals(tree.getLocation()) ? tree : null);
    const player = new Player(null), said = [], sounds = [], anims = [];
    const sender = new Proxy({}, { get: (_, name) => name === 'sendTypedMessage' ? (_type, text) => { said.push(text); return sender; }
        : name === 'sendMessage' ? text => { said.push(text); return sender; }
        : name === 'sendSoundEffect' ? id => { sounds.push(id); return sender; }
        : ['getVarbit', 'getVarp'].includes(name) ? () => 0 : () => sender });
    player.getPacketSender = () => sender;
    player.sendMessage = text => said.push(text);
    player.performAnimation = animation => anims.push(animation.getId());
    player.isRegistered = () => true;
    player.getSkillManager().setCurrentLevel(core.Skill.WOODCUTTING, 99, false);
    player.getInventory().add(new core.Item(core.ItemIdentifiers.DRAGON_AXE), false);
    player.moveTo(new core.Location(patch.x - 1, patch.y, patch.z));
    const state = Patches.stateFor(player, patch);
    Object.assign(state, { crop, stage: Data.CROPS.get(crop).stages, status: 'grown', checked: true, weeds: 0,
        lives: 1, nextAt: Number.MAX_SAFE_INTEGER, plantExperiencePending: false });
    return { player, patch, tree, state, said, sounds, anims };
}

/** Starts the chop as the patch's Chop down does and runs ticks until the patch turns to its stump. */
function chopDown(t, f, logId, removeOnly) {
    const request = { player: f.player, object: f.tree, logId, removeOnly, handled: false };
    chop(request);
    assert.equal(request.handled, true);
    // Every log and felling roll succeeds; above a bird nest's 1/256 (a nest replaces that roll's log).
    t.mock.method(Math, 'random', () => 0.01);
    for (let i = 0; i < 150 && !f.state.stump; i++) task.execute();
    assert.equal(f.state.stump, true, 'the patch turned to its stump');
}

test('chopping a fruit tree down says so, plays the tree-down sound and stops on the felling tick', (t) => {
    const f = fixture(t, 'FRUIT_TREE', 'PALM');
    chopDown(t, f, core.ItemIdentifiers.LOGS, true);
    assert.ok(f.said.includes('You chop down the fruit tree.'), f.said.join(' | '));
    assert.deepEqual(f.sounds.filter(id => id === TREE_DOWN), [TREE_DOWN]);
    assert.equal(f.anims.at(-1), 65535, 'the chop animation is reset (sequence -1)');
    assert.equal(Woodcutting.isWoodcuttingActive(f.player), false, 'the chop ends on the tick the tree falls');
    assert.equal(f.player.getInventory().getAmount(core.ItemIdentifiers.LOGS), 0, 'a fruit tree gives no logs');
});

test('felling a farmed willow plays the tree-down sound and stops, with no fruit-tree line', (t) => {
    const f = fixture(t, 'TREE', 'WILLOW');
    chopDown(t, f, core.ItemIdentifiers.WILLOW_LOGS, false);
    assert.equal(f.said.includes('You chop down the fruit tree.'), false);
    assert.deepEqual(f.sounds.filter(id => id === TREE_DOWN), [TREE_DOWN]);
    assert.equal(Woodcutting.isWoodcuttingActive(f.player), false);
    assert.ok(f.player.getInventory().getAmount(core.ItemIdentifiers.WILLOW_LOGS) >= 1);
});
