// node --test tests/wyson.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const Wyson = require('../plugins/npcs/Wyson.plugin');
const dialogues = require('../data/definitions/npc-dialogues.json');

const COINS = 995, WOAD_LEAF = 1793, WYSON = 5422;
const MOLE_CLAW = 7416, MOLE_SKIN = 7418, IMMACULATE_MOLE_SKIN = 33382;
const SEED_NEST = 22800, RING_NEST = 5074, EMPTY_NEST = 5075, NOTED_MOLE_CLAW = 7417;
class Item {
    constructor(id, amount = 1) { this.id = id; this.amount = amount; }
    getId() { return this.id; }
    getAmount() { return this.amount; }
    setMetaValue(key, value) { (this.meta ??= new Map()).set(key, value); return this; }
    getMetaValue(key) { return this.meta?.get(key); }
}
let condition, variant;
let membersWorld = true;
const actions = [];
const bankOps = [];
const action = (event) => { for (const handler of actions) handler(event); };
const traded = [];
Wyson.register({
    emitCustomEvent: (name, payload) => traded.push([name, payload.amount]),
    core: {
        Item,
        WorldDefinition: { isMembersWorld: () => membersWorld },
        NpcIdentifiers: { WYSON_THE_GARDENER: WYSON },
        ItemDefinition: {
            forId: (id) => id === NOTED_MOLE_CLAW
                ? { isNoted: () => true, unNote: () => MOLE_CLAW }
                : { isNoted: () => false, unNote: () => id },
        },
        ItemIdentifiers: { COINS, WOAD_LEAF, MOLE_CLAW, MOLE_SKIN, IMMACULATE_MOLE_SKIN,
            BIRD_NEST_12: SEED_NEST, BIRD_NEST_5: RING_NEST, BIRD_NEST_6: EMPTY_NEST,
            NEST_BOX_SEEDS__4: 23062, NEST_BOX_RING_: 12794, NEST_BOX_EMPTY_: 12792 },
        Bank: { INVENTORY_OP_EVENT: 'bank:inventory-op' },
    },
    onItemAction() {},
    onInterfaceActionButton() {},
    onNpcDialogueVariant: (handler) => { variant = handler; },
    onNpcDialogueCondition: (handler) => { condition = handler; },
    onCustomEvent: (name, handler) => {
        if (name === 'npc-dialogue:action') actions.push(handler);
        else if (name === 'bank:inventory-op') bankOps.push(handler);
        else assert.fail(name);
    },
});

/** A 28-slot inventory, ids by slot (null: empty). */
function slotted(ids) {
    const items = Array.from({ length: 28 }, (_, slot) => (ids[slot] ? new Item(ids[slot]) : null));
    const p = {
        messages: [],
        items,
        refreshed: 0,
        sendMessage(m) { this.messages.push(m); },
        ids: () => items.map((item) => item?.getId() ?? null),
        getInventory: () => ({
            getItems: () => items,
            getFreeSlots: () => items.filter((item) => !item).length,
            getAmount: (id) => items.filter((item) => item?.getId() === id).length,
            deleteAtSlot: (slot) => { items[slot] = null; },
            add: (item) => { const slot = items.findIndex((each) => !each); if (slot >= 0) items[slot] = item; },
            refreshItems: () => { p.refreshed++; },
        }),
    };
    return p;
}

function player(coins, room = true) {
    const items = new Map([[COINS, coins]]);
    return {
        messages: [],
        items,
        sendMessage(m) { this.messages.push(m); },
        getInventory: () => ({
            getAmount: (id) => items.get(id) ?? 0,
            deleteNumber: (id, n) => items.set(id, (items.get(id) ?? 0) - n),
            adds: (id, n) => { if (room || id === COINS) items.set(id, (items.get(id) ?? 0) + n); },
        }),
    };
}
const pages = [{ page: 'Wyson the gardener' }];

test('the plugin answers the transcript\'s own condition texts and action ids', () => {
    const text = JSON.stringify(dialogues['Wyson the gardener']);
    for (const t of ["If the player has at least 15 coins:", "If the player doesn't have 15 coins:",
        "If the player has at least 20 coins:", "If the player doesn't have 20 coins:", '"bywQsQ"', '"F6m-S9"']) {
        assert.ok(text.includes(t), t);
    }
});

test('coin conditions', () => {
    const ask = (text, coins) => condition({ npcId: WYSON, pages, text, player: player(coins) });
    assert.equal(ask("If the player has at least 15 coins:", 15), true);
    assert.equal(ask("If the player doesn't have 15 coins:", 15), false);
    assert.equal(ask("If the player doesn't have 20 coins:", 19), true);
    assert.equal(ask("If the player has at least 20 coins:", 19), false);
    assert.equal(condition({ npcId: 1, pages, text: "If the player has at least 15 coins:", player: player(15) }), null);
});

test('one leaf for 15 coins, two for 20; full inventory refunds', () => {
    const p = player(40);
    action({ npcId: WYSON, pages, action: 'receive', stepId: 'bywQsQ', player: p });
    assert.deepEqual([p.items.get(COINS), p.items.get(WOAD_LEAF)], [25, 1]);
    action({ npcId: WYSON, pages, action: 'receive', stepId: 'F6m-S9', player: p });
    assert.deepEqual([p.items.get(COINS), p.items.get(WOAD_LEAF)], [5, 3]);

    const full = player(20, false);
    const event = { npcId: WYSON, pages, action: 'receive', stepId: 'F6m-S9', player: full };
    action(event);
    assert.equal(full.items.get(COINS), 20);
    assert.equal(event.end, true);
});

const MOLE_PARTS_VARIANT = 'standard-dialogue-talking-to-wyson-with-mole-parts-in-inventory';
const IMMACULATE_VARIANT = 'standard-dialogue-talking-to-wyson-with-immaculate-mole-skin-in-inventory';
const NESTS = new Set([SEED_NEST, RING_NEST, EMPTY_NEST]);

test('the transcript has the mole-part variants and their trade action ids', () => {
    const variants = dialogues['Wyson the gardener'].variants;
    for (const [name, id] of [[MOLE_PARTS_VARIANT, 'T0rsOq'], [IMMACULATE_VARIANT, 'XwNH58']]) {
        assert.ok(JSON.stringify(variants[name]).includes(`"${id}"`), name);
    }
});

test('mole parts in the inventory open with the trade; an immaculate skin with its own line', () => {
    const pick = (ids, npcId = WYSON) => variant({ npcId, player: slotted(ids) });
    assert.deepEqual(pick([MOLE_CLAW]), { page: 'Wyson the gardener', variant: MOLE_PARTS_VARIANT });
    assert.deepEqual(pick([COINS, MOLE_SKIN]), { page: 'Wyson the gardener', variant: MOLE_PARTS_VARIANT });
    assert.deepEqual(pick([MOLE_CLAW, IMMACULATE_MOLE_SKIN]), { page: 'Wyson the gardener', variant: IMMACULATE_VARIANT });
    assert.equal(pick([COINS]), null, 'no parts: his standard dialogue');
    assert.deepEqual(pick([NOTED_MOLE_CLAW]), { page: 'Wyson the gardener', variant: MOLE_PARTS_VARIANT }, 'noted parts are traded');
    assert.equal(pick([MOLE_CLAW], 1), null, 'another NPC');
});

test('the parts come out and the nests fill the first free slots, as live', () => {
    // rsprox capture local 1000323, tick 13641: parts in 17, 18, 20, 24, 25, 26 with 14, 15, 21-23
    // and 27 free; the nests land in 14, 15, 17, 18, 20, 21 and 24-26 are cleared.
    const layout = Array(28).fill(COINS);
    for (const slot of [14, 15, 21, 22, 23, 27]) layout[slot] = null;
    for (const slot of [17, 20, 25]) layout[slot] = MOLE_CLAW;
    for (const slot of [18, 24, 26]) layout[slot] = MOLE_SKIN;
    const p = slotted(layout);
    const event = { npcId: WYSON, pages, stepId: 'T0rsOq', player: p };
    action(event);
    assert.equal(event.handled, true);
    const ids = p.ids();
    const nestSlots = ids.flatMap((id, slot) => (NESTS.has(id) ? [slot] : []));
    assert.deepEqual(nestSlots, [14, 15, 17, 18, 20, 21]);
    assert.deepEqual([ids[24], ids[25], ids[26]], [null, null, null]);
    assert.equal(ids.filter((id) => id === COINS).length, 16, 'nothing else moves');
    assert.equal(p.refreshed, 1);
    assert.deepEqual(p.messages, []);
    assert.deepEqual(traded.at(-1), ['wyson:mole-claws-traded', 3], 'claws only, not the skins');
});

test('an immaculate skin gives five nests; leftovers become a nest box', (t) => {
    t.mock.method(Math, 'random', () => 0);
    const p = slotted([IMMACULATE_MOLE_SKIN, MOLE_CLAW]);
    action({ npcId: WYSON, pages, stepId: 'XwNH58', player: p });
    assert.equal(p.ids().filter((id) => id === SEED_NEST).length, 6);
    assert.equal(p.getInventory().getAmount(IMMACULATE_MOLE_SKIN), 0);

    const full = slotted([IMMACULATE_MOLE_SKIN, MOLE_CLAW, ...Array(23).fill(COINS)]); // 3 free slots, 5 after the parts leave
    action({ npcId: WYSON, pages, stepId: 'XwNH58', player: full });
    assert.equal(full.ids().filter((id) => id === SEED_NEST).length, 4);
    const box = full.items.find((item) => item?.getId() === 23062);
    assert.equal(box.getMetaValue('nest-box-count'), 2);
    assert.deepEqual(full.messages, []);
    t.mock.restoreAll();
});

test('nests roll 72% seeds, 20% ring, 8% empty', (t) => {
    const rolled = (random) => {
        t.mock.method(Math, 'random', () => random);
        const p = slotted([MOLE_CLAW]);
        action({ npcId: WYSON, pages, stepId: 'T0rsOq', player: p });
        t.mock.restoreAll();
        return p.ids()[0];
    };
    assert.equal(rolled(0), SEED_NEST);
    assert.equal(rolled(0.7199), SEED_NEST);
    assert.equal(rolled(0.72), RING_NEST);
    assert.equal(rolled(0.9199), RING_NEST);
    assert.equal(rolled(0.92), EMPTY_NEST);
    assert.equal(rolled(0.9999), EMPTY_NEST);
});

test('other action steps and NPCs are left alone', () => {
    const p = slotted([MOLE_CLAW]);
    const other = { npcId: WYSON, pages, stepId: 'zzzzzz', player: p };
    action(other);
    const notWyson = { npcId: 1, pages, stepId: 'T0rsOq', player: p };
    action(notWyson);
    assert.deepEqual([other.handled, notWyson.handled, p.ids()[0]], [undefined, undefined, MOLE_CLAW]);
});

test('free worlds keep the ordinary dialogue even when carrying mole parts', (t) => {
    membersWorld = false;
    t.after(() => { membersWorld = true; });
    for (const id of [MOLE_CLAW, MOLE_SKIN, IMMACULATE_MOLE_SKIN]) {
        assert.equal(variant({ npcId: WYSON, player: slotted([id]) }), null);
    }
});

test('a mole trade selected on a members world cannot commit or replay after membership changes', (t) => {
    t.after(() => { membersWorld = true; });
    const p = slotted([MOLE_CLAW, MOLE_SKIN, IMMACULATE_MOLE_SKIN, COINS]);
    assert.equal(variant({ npcId: WYSON, player: p }).variant, IMMACULATE_VARIANT);
    const before = p.ids();
    membersWorld = false;
    for (const stepId of ['XwNH58', 'T0rsOq', 'XwNH58']) {
        const event = { npcId: WYSON, pages, stepId, player: p };
        action(event);
        assert.deepEqual(p.ids(), before, 'blocked commit preserves every inventory slot');
        assert.equal(event.handled, true);
        assert.equal(event.end, true, 'stale trade dialogue ends');
    }
    assert.equal(p.refreshed, 0);
});

test('free-world woad sales still exchange twenty coins for two leaves', (t) => {
    membersWorld = false;
    t.after(() => { membersWorld = true; });
    const p = player(20);
    action({ npcId: WYSON, pages, action: 'receive', stepId: 'F6m-S9', player: p });
    assert.deepEqual([p.items.get(COINS), p.items.get(WOAD_LEAF)], [0, 2]);
});

test('Extract on the bank side panel empties a nest box', () => {
    const p = slotted([23062]);
    p.items[0].setMetaValue('nest-box-count', 5);
    p.getInterfaceId = () => 12;
    const event = { player: p, item: p.items[0], slot: 0, op: 9, handled: false };
    for (const handler of bankOps) handler(event);
    assert.equal(event.handled, true);
    assert.equal(p.ids().filter((id) => id === SEED_NEST).length, 5);
    assert.equal(p.ids().includes(23062), false);
});
