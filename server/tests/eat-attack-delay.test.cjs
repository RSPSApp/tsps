// Run after `yarn build`: node --test tests/eat-attack-delay.test.cjs
const assert = require('node:assert/strict');
const { test, before } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { World } = require('../dist/game/World');
const { Combat } = require('../dist/game/content/combat/Combat');
const { Player } = require('../dist/game/entity/impl/player/Player');
const { PlayerSession } = require('../dist/net/PlayerSession');
const { Item } = require('../dist/game/model/Item');
const { ItemIds } = require('../dist/util/IdEnums');
const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { PluginManager } = require('../dist/plugins/PluginManager');
const Food = require('../plugins/items/Food.plugin');

function setCycle(cycle) {
    World.processCycle = cycle;
}

let handler = null;
before(async () => {
    await CachePipeline.initialize();
    Food.register({
        core: PluginManager.getCoreApi(),
        persistAttribute: () => {},
        onPlayerLogin: () => {},
        onItemAction: (eat) => { handler = eat; },
        emitCanEat: () => true,
        emitCustomEvent: () => {},
        onCustomEvent: () => {},
    });
});

/** Eats the item in a slot with its Eat option (the first one for these foods). */
function registerFood() {
    return (event) => handler({ ...event, clickType: 1 });
}

/** A real player, so the test follows whatever eating reads from one. */
function buildPlayer() {
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true, send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    const give = (slot, id) => player.getInventory().setItem(slot, new Item(id, 1));
    return { player, combat: player.getCombat(), give };
}

// Recorded too: with a bow that shoots every 3 ticks, a bass between two shots makes it 6 (243/921360 ticks 348-354)
// and a karambwan 5 (ticks 33377-33382).
test('eating adds 3 ticks to the attack timer, a karambwan 2 (Wiki: Food)', () => {
    const eat = registerFood();
    const { player, combat, give } = buildPlayer();
    setCycle(1000);

    combat.setAttackDelay(4);
    give(0, ItemIds.SHARK);
    eat({ player, itemId: ItemIds.SHARK, slot: 0 });
    assert.equal(combat.getAttackDelay(), 7, 'shark right after a 4-tick attack');

    give(1, ItemIds.COOKED_KARAMBWAN);
    eat({ player, itemId: ItemIds.COOKED_KARAMBWAN, slot: 1 });
    assert.equal(combat.getAttackDelay(), 9, 'combo karambwan adds 2 more');
});

test('eating while idle does not delay the next attack', () => {
    const eat = registerFood();
    const { player, combat, give } = buildPlayer();
    setCycle(1000);
    combat.setAttackDelay(4);

    setCycle(1010);
    give(0, ItemIds.SHARK);
    eat({ player, itemId: ItemIds.SHARK, slot: 0 });
    assert.equal(combat.getAttackDelay(), 0, 'timer ran 6 ticks past zero, +3 still ready');

    const late = buildPlayer();
    setCycle(1012);
    late.combat.setAttackDelay(4);
    setCycle(1014);
    late.give(0, ItemIds.SHARK);
    eat({ player: late.player, itemId: ItemIds.SHARK, slot: 0 });
    assert.equal(late.combat.getAttackDelay(), 5, 'two ticks left plus 3');
});

test('the client\'s attack timer gets the ticks to the next attack whenever they change and lie ahead', () => {
    const sent = [];
    const character = {
        isPlayer: () => true, isNpc: () => false,
        getAsPlayer: () => ({ getPacketSender: () => ({ sendAttackTimer: (ticks) => sent.push(ticks) }) }),
    };
    const combat = new Combat(character);
    setCycle(100);
    combat.setAttackDelay(4);
    assert.deepEqual(sent, [4], 'an attack (speed 4)');
    setCycle(102);
    combat.delayAttack(3);
    assert.deepEqual(sent, [4, 5], 'eating 2 ticks in: 2 left + 3');
    combat.extendAttackDelay(1);
    assert.deepEqual(sent, [4, 5], 'no change, nothing sent');
    setCycle(120);
    combat.delayAttack(3);
    assert.deepEqual(sent, [4, 5], 'eating long after: no delay, nothing to show');
    const npc = new Combat({ isPlayer: () => false, isNpc: () => true });
    npc.setAttackDelay(4);
    assert.deepEqual(sent, [4, 5], 'NPCs send nothing');
});
