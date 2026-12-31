// Run after `yarn build`: node --test tests/teleport-tablet-destinations.test.cjs
// Every teleport tablet and scroll in the cache goes somewhere, and the Varrock, Camelot and
// Watchtower tablets' own options follow docs/teleport-tablets.md.
const assert = require('node:assert/strict');
const path = require('node:path');
const { before, test } = require('node:test');

const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { PluginManager } = require('../dist/plugins/PluginManager');
const { CacheDefinitions } = require('../dist/game/cache/CacheDefinitions');
const { TeleportHandler } = require('../dist/game/model/teleportation/TeleportHandler');
const { TeleportType } = require('../dist/game/model/teleportation/TeleportType');
const { ItemIdentifiers: Items } = require('../dist/util/ItemIdentifiers');
const SpellTeleports = require('../plugins/combat/SpellTeleports.plugin');

// Tablets and scrolls that other plugins handle, or that aren't teleports anyone can use yet.
const ELSEWHERE = new Set([
    'teleport to house',        // Construction, through construction:house-tablet
    'teleport to boat',         // Sailing
    'revenant cave teleport',   // Revenant caves
    'target teleport',          // Bounty Hunter target
    'deadman teleport tablet',  // Deadman mode
    'guthixian temple teleport', // not yet: no landing tile from a capture or RuneLite
]);

let useTablet;
let castAlternate;
/** Stand-ins for the Group Ironman plugin and Construction on the house's Group options. */
let groupHouse = null;
let constructionGroupHouse = null;
let diaries;
let unfinished = new Set();
const casts = [];
const teleports = [];
const tabletIds = new Map();

before(async () => {
    const { CachePipeline } = require('../dist/game/cache/CachePipeline');
    await CachePipeline.initialize(path.resolve(__dirname, '..'));
    SpellTeleports.register({
        core: PluginManager.getCoreApi(),
        persistAttribute: () => {},
        onItemAction: (handler) => { useTablet = handler; },
        onPlayerLogin: () => {},
        onSpellCast: (handler) => { castAlternate = handler; },
        onInterfaceActionClick: () => {},
        onCustomEvent: () => {},
        emitCustomEvent: (name, request) => {
            if (name === 'diary:is-complete') request.complete = diaries.has(`${request.diary} ${request.tier}`);
            else if (name === 'teleports:group-house') groupHouse?.(request);
            else if (name === 'construction:group-house') constructionGroupHouse?.(request);
            if (name === 'quest:is-complete') request.complete = !unfinished.has(request.key);
        },
    });
    TeleportHandler.checkReqs = () => true;
    const { SpellTeleports: Spells } = PluginManager.getCoreApi();
    Spells.handleSelf = (player, name, destination) => {
        casts.push({ name, tile: destination && [destination.getX(), destination.getY(), destination.getZ()] });
        return true;
    };
    TeleportHandler.teleport = (player, destination, type) => teleports.push({ destination, type });
    for (let id = 0; id < CacheDefinitions.getCounts().items; id++) {
        const item = CacheDefinitions.getItem(id);
        const name = item?.name?.toLowerCase() ?? '';
        const ops = (item?.inventoryActions ?? []).map((op) => op?.toLowerCase());
        if (!/teleport/.test(name) || item.noteTemplate >= 0 || item.placeholderTemplate >= 0) continue;
        const op = ops.includes('break') ? 'break' : ops.includes('teleport') ? 'teleport' : null;
        if (op && !tabletIds.has(name)) tabletIds.set(name, { id, op });
    }
});

function playerWith(itemId) {
    const messages = [];
    const attributes = new Map();
    const varbits = [];
    const inventory = new Map([[itemId, 1]]);
    return {
        messages, varbits, inventory,
        sendMessage: (message) => messages.push(message),
        getAttribute: (key) => attributes.get(key),
        setAttribute: (key, value) => attributes.set(key, value),
        // Every varbit 1: the Wilderness tablets' warnings off, so they break at once
        // (wilderness-teleport-warnings.test.cjs covers the warnings).
        getPacketSender: () => ({ sendVarbit: (id, value) => varbits.push([id, value]), getVarbit: () => 1 }),
        getInventory: () => ({
            contains: (id) => (inventory.get(id) ?? 0) > 0,
            getAmount: (id) => inventory.get(id) ?? 0,
            // Room enough for one more of anything (the fixture models no full inventory).
            getAddableAmount: (item) => item.getAmount(),
            deleteNumber: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) - amount),
            adds: (id, amount) => inventory.set(id, (inventory.get(id) ?? 0) + amount),
        }),
    };
}

function use(name, option, player) {
    const { id } = tabletIds.get(name);
    player ??= playerWith(id);
    teleports.length = 0;
    const event = { player, itemId: id, option, handled: false };
    useTablet(event);
    const [teleport] = teleports;
    return { event, player, teleport, tile: teleport && [teleport.destination.getX(), teleport.destination.getY(), teleport.destination.getZ()] };
}

test('every teleport tablet and scroll in the cache has a destination', () => {
    assert.ok(tabletIds.size > 60, `found ${tabletIds.size} tablets and scrolls`);
    const missing = [];
    for (const [name, { op }] of tabletIds) {
        if (ELSEWHERE.has(name)) continue;
        const { event, teleport } = use(name, op);
        if (!event.handled || !teleport) missing.push(name);
        else assert.equal(teleport.type, op === 'teleport' ? TeleportType.TELE_SCROLL : TeleportType.TELE_TAB, name);
    }
    assert.deepEqual(missing, []);
});

// Wiki (each tablet's page): using it requires the quest. Recorded: rsprox_transcripts/242/900268.txt (Ardougne),
// 242/900261.txt (Civitas illa Fortis), tablet kept; Kourend's line follows the same pattern.
test('the Ardougne, Kourend Castle and Civitas tablets need their quests; Trollheim needs none', (t) => {
    unfinished = new Set(['plague_city', 'client_of_kourend', 'twilights_promise', 'eadgars_ruse']);
    t.after(() => { unfinished = new Set(); });
    for (const [name, quest] of [['ardougne teleport', 'Plague City'], ['kourend castle teleport', 'Client of Kourend'],
        ['civitas illa fortis teleport', "Twilight's Promise"]]) {
        const refused = use(name, 'break');
        assert.equal(refused.teleport, undefined, name);
        assert.deepEqual(refused.player.messages, [`You need to have completed the ${quest} quest to use this spell.`]);
        assert.equal(refused.player.inventory.get(tabletIds.get(name).id), 1, 'the tablet is kept');
    }
    assert.ok(use('trollheim teleport', 'break').teleport, 'Trollheim tablet has no quest requirement (Wiki)');
});

test('Arceuus and Lunar tablets land where their spells do; Ape Atoll is the Arceuus tablet', () => {
    diaries = new Set();
    assertLanding(use('barrows teleport', 'break').tile, [3565, 3315, 0]);
    assertLanding(use('moonclan teleport', 'break').tile, [2113, 3917, 0]);
    assertLanding(use('ape atoll teleport', 'break').tile, [2770, 9100, 0]);
});

// Wiki maps (each a 2-tile square): Key master teleport 1310,1250 (next to the Key Master in Cerberus' Lair),
// Wilderness crabs teleport 3352,3782, Nardah teleport 3419,2917.
test('the Key master, Wilderness crabs and Nardah scrolls land where the Wiki maps them', () => {
    diaries = new Set();
    assertLanding(use('key master teleport', 'teleport').tile, [1310, 1250, 0]);
    assertLanding(use('wilderness crabs teleport', tabletIds.get('wilderness crabs teleport').op).tile, [3352, 3782, 0]);
    assertLanding(use('nardah teleport', 'teleport').tile, [3419, 2917, 0]);
});

// Wiki (Volcanic mine teleport): the tablet lands in the 3x3 area at x 3810-3812, y 3812-3814 (map polygon
// 3810,3812-3813,3815, corners as Spider cave's polygon 3657,3402-3660,3405 against its recorded landings
// x 3657-3659, y 3402-3404), and needs Bone Voyage.
test('the Volcanic mine tablet lands at the Volcanic Mine entrance and needs Bone Voyage', (t) => {
    const landed = use('volcanic mine teleport', 'break');
    assert.equal(landed.teleport?.type, TeleportType.TELE_TAB);
    assert.deepEqual(landed.tile, [3811, 3813, 0]);

    unfinished = new Set(['bone_voyage']);
    t.after(() => { unfinished = new Set(); });
    const refused = use('volcanic mine teleport', 'break');
    assert.equal(refused.event.handled, true);
    assert.equal(refused.teleport, undefined);
    assert.deepEqual(refused.player.messages, ['You need to have completed the Bone Voyage Quest to use this spell.']);
    assert.equal(refused.player.inventory.get(tabletIds.get('volcanic mine teleport').id), 1, 'the tablet is kept');
});

test('a scroll is used up on the click, a tablet as it is absorbed', () => {
    const scroll = use('spider cave teleport', 'teleport');
    assert.equal(scroll.player.inventory.get(tabletIds.get('spider cave teleport').id), 0);
    const tablet = use('varrock teleport', 'break');
    assert.equal(tablet.player.inventory.get(tabletIds.get('varrock teleport').id), 1, 'kept until tick 2');
});

/** Standard teleports land anywhere in the 5x5 square around their destination (rsprox captures). */
function assertLanding(tile, [x, y, z]) {
    assert.ok(tile && Math.abs(tile[0] - x) <= 2 && Math.abs(tile[1] - y) <= 2 && tile[2] === z, `${tile} within 2 of ${[x, y, z]}`);
}

test('the Grand Exchange option needs the medium Varrock Diary', () => {
    diaries = new Set();
    const refused = use('varrock teleport', 'grand exchange');
    assert.equal(refused.event.handled, true);
    assert.equal(refused.teleport, undefined);
    assert.deepEqual(refused.player.messages, ['You must complete the medium, hard or elite tier of the Varrock achievement diary to use this feature.']);

    diaries = new Set(['varrock medium']);
    assertLanding(use('varrock teleport', 'grand exchange').tile, [3163, 3478, 0]);
    assertLanding(use('varrock teleport', 'varrock').tile, [3213, 3424, 0]);
    const landed = new Set();
    for (let i = 0; i < 400; i++) landed.add(String(use('varrock teleport', 'grand exchange').tile));
    assert.equal(landed.size, 25, 'every tile of the square, x 3161-3165 and y 3476-3480 as captured');
});

test('Toggle makes Break go to the alternate, and sets the varbit the spell reads', () => {
    diaries = new Set(['kandarin hard']);
    const { player } = use('camelot teleport', 'toggle');
    assert.deepEqual(player.varbits, [[CacheDefinitions.getVarbitId('seers_camelot_teleport'), 1]]);
    assertLanding(use('camelot teleport', 'break', player).tile, [2726, 3484, 0]);
    assertLanding(use('camelot teleport', 'camelot', player).tile, [2757, 3478, 0]);

    use('camelot teleport', 'toggle', player);
    assert.deepEqual(player.varbits.at(-1), [CacheDefinitions.getVarbitId('seers_camelot_teleport'), 0]);
    assertLanding(use('camelot teleport', 'break', player).tile, [2757, 3478, 0]);
});

test('Revert turns a redirected tablet back into a Teleport to house tablet', () => {
    const { event, player } = use('yanille teleport', 'revert');
    assert.equal(event.handled, true);
    assert.equal(player.inventory.get(tabletIds.get('yanille teleport').id), 0);
    assert.equal(player.inventory.get(Items.TELEPORT_TO_HOUSE), 1);
});

test('the house tablet Group option refuses as live does, and keeps the tablet (rsprox 2919 tick 2179)', () => {
    const { event, player, teleport } = use('teleport to house', 'group');
    assert.equal(event.handled, true);
    assert.equal(teleport, undefined);
    assert.deepEqual(player.messages, ['You are not in an Ironman Group.']);
    assert.equal(player.inventory.get(Items.TELEPORT_TO_HOUSE), 1);
    assert.deepEqual(CacheDefinitions.getItem(Items.TELEPORT_TO_HOUSE).inventoryActions.slice(0, 4), ['Break', 'Inside', 'Outside', 'Group']);
});

test("the house's Group options go to the group mate content picks, at the house Construction names", () => {
    const { Location, MagicSpellbook } = PluginManager.getCoreApi();
    const owner = { name: 'bob' };
    const asked = [];
    groupHouse = (request) => { request.handled = true; asked.push(request.previous); request.pick(owner); };
    constructionGroupHouse = (request) => {
        if (request.owner === owner) request.destination = new Location(2954, 3224, 0);
    };
    try {
        const tablet = use('teleport to house', 'group');
        assert.equal(tablet.event.handled, true);
        assert.deepEqual(tablet.tile, [2954, 3224, 0]);
        assert.equal(tablet.teleport.type, TeleportType.TELE_TAB);

        const player = playerWith(-1);
        player.getSpellbook = () => MagicSpellbook.NORMAL;
        assert.deepEqual(cast('Teleport to House', 4, player).cast, { name: 'teleport to house', tile: [2954, 3224, 0] }, 'Group: Choose');
        cast('Teleport to House', 5, player);
        assert.deepEqual(asked, [false, false, true], 'Group: Previous asks for the last house');
    } finally {
        groupHouse = null;
        constructionGroupHouse = null;
    }
});

/** Clicks an option on a spell, as NetworkBuilder emits it; unhandled means the usual cast. */
function cast(spell, opId, player) {
    player ??= playerWith(-1);
    casts.length = 0;
    const event = { player, spellName: spell, spellWidget: -1, spellItemId: -1, opId, handled: false };
    castAlternate(event);
    return { event, player, cast: casts[0] };
}

test('the spell alternate option needs the diary; Cast still goes to the town', () => {
    diaries = new Set();
    const refused = cast('Varrock Teleport', 2);
    assert.equal(refused.event.handled, true);
    assert.equal(refused.cast, undefined);
    assert.deepEqual(refused.player.messages, ['You must complete the medium, hard or elite tier of the Varrock achievement diary to use this feature.']);
    const town = cast('Varrock Teleport', 1);
    assert.equal(town.event.handled, true, 'Cast goes to the town, on a tile of its square');
    assertLanding(town.cast.tile, [3213, 3424, 0]);

    diaries = new Set(['varrock medium', 'kandarin hard', 'ardougne hard']);
    assertLanding(cast('Varrock Teleport', 2).cast.tile, [3163, 3478, 0]);
    assertLanding(cast('Camelot Teleport', 2).cast.tile, [2726, 3484, 0]);
    assertLanding(cast('Watchtower Teleport', 2).cast.tile, [2584, 3098, 0]);
    assertLanding(cast('Watchtower Teleport', 3).cast.tile, [2933, 4712, 2]);
});

test('Configure asks as in the capture, and the choice is shared with the tablets', async t => {
    diaries = new Set(['varrock medium']);
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const { PlayerSession } = require('../dist/net/PlayerSession');
    const { ClientConnection } = require('../dist/net/NetworkBuilder');
    const { MultiChatboxPrompt, Item } = PluginManager.getCoreApi();
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
        send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const player = new Player(new PlayerSession(channel));
    player.setRegistered(true);
    player.needsPlacement = false;
    t.after(() => player.setRegistered(false));
    const messages = [];
    t.mock.method(player, 'sendMessage', text => messages.push(text));
    const connection = new ClientConnection(channel);
    connection.player = player;
    const reply = () => ({ type: 'dialogue_continue', widgetId: (219 << 16) | 1, childIndex: 1 });
    async function change() {
        await connection.dispatch([reply()]);
        connection.processTurnPackets();
    }
    const chosen = () => player.getPacketSender().getVarbit(CacheDefinitions.getVarbitId('varrock_ge_teleport'));
    cast('Varrock Teleport', 10, player);
    assert.deepEqual(MultiChatboxPrompt.getPending(player), {
        title: 'Spellbook/portal default: Varrock', options: ['Change to the Grand Exchange.', 'Cancel.'],
    });
    await change();
    assert.deepEqual(messages, ['Your default option is now the Grand Exchange teleport.']);
    assert.equal(chosen(), 1);
    player.getInventory().add(new Item(tabletIds.get('varrock teleport').id, 1), false);
    assertLanding(use('varrock teleport', 'break', player).tile, [3163, 3478, 0]);

    cast('Varrock Teleport', 10, player);
    assert.equal(MultiChatboxPrompt.getPending(player).title, 'Spellbook/portal default: Grand Exchange');
    await change();
    assert.equal(messages.at(-1), 'Your default option is now the central Varrock teleport.');
    assert.equal(chosen(), 0);
});
