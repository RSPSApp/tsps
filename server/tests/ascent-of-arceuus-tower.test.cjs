// Run after `yarn build`: node --test tests/ascent-of-arceuus-tower.test.cjs
//
// Issue #5158: The Ascent of Arceuus' Tower of Magic as captured (rsprox local 1002701, 1002734, 1002943, rev 242-243;
// docs/quests/the-ascent-of-arceuus), with every plugin loaded, a real Player and the client's own packets.
const assert = require('node:assert/strict');
const { test, before, after, mock } = require('node:test');
const path = require('node:path');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { RegionManager } = require('../dist/game/collision/RegionManager');
const { MapObjects } = require('../dist/game/entity/impl/object/MapObjects');
const { Location } = require('../dist/game/model/Location');

const STAGE_VARBIT = 7856;
const TOWER_MAGE = 7052;
const LEFT_DOOR = 33572; // 1596,3819
const RIGHT_DOOR = 33570; // 1596,3820
const LEFT_OPEN = 33573;
const RIGHT_OPEN = 33571;
const INVISWALL = 38848;
const STAIRS_UP = 33574; // 1584,3818
const SOULS = new Set([8512, 8513]);
const MAGES = new Set([8507, 8508, 8509, 8510, 8511]);
const ENTER_PROMPT = 'Are you sure you want to enter the Tower of Magic?';
// The only shouts in the five public fights (f9557f42, 3191da84, 58d96786, ec0ac4a8, c8df92f4; 364 shouts).
// The transcript's Overhead dialogue also lists "Someone sort out these souls!" and "We need to deal with
// these souls!", which none of them shows.
const MAGE_SHOUTS = ['Clear off!', 'Get out of it!', 'Somebody deal with this!'];

before(async () => {
    await CachePipeline.initialize(path.resolve(__dirname, '..'));
    RegionManager.init();
});

let core;
let actorId = 51580;
const hookErrors = [];
let restoreError;
after(() => {
    if (!core) return;
    try { require('../dist/plugins/PluginManager').PluginManager.emitServerShutdown({}); }
    finally { restoreError(); }
    assert.deepEqual(hookErrors, [], 'no runtime hook errors');
});

function loadCore() {
    if (core) return core;
    process.env.DISABLE_PLAYER_BOTS = '1';
    const { PluginManager } = require('../dist/plugins/PluginManager');
    const error = console.error;
    console.error = (...args) => { hookErrors.push(args.map(String)); error(...args); };
    restoreError = () => { console.error = error; };
    const world = require('../dist/game/definition/WorldDefinition');
    const read = world.readWorldConfig;
    const config = mock.method(world, 'readWorldConfig', (...args) => {
        const value = read(...args);
        return { ...value, plugins: { ...value.plugins, WorldAdmin: false } };
    });
    try {
        PluginManager.loadFromDirectory(path.resolve(__dirname, '../plugins'));
        core = PluginManager.getCoreApi();
        core.ObjectDefinition.init();
        PluginManager.emitServerStartup({});
    } finally { config.mock.restore(); }
    return core;
}

/** A logged-in player whose packets go through ClientConnection, with what the server sends recorded. */
function actor(t, from, stage) {
    const core = loadCore();
    const { Player } = require('../dist/game/entity/impl/player/Player');
    const { PlayerSession } = require('../dist/net/PlayerSession');
    const { ClientConnection } = require('../dist/net/NetworkBuilder');
    const channel = { kind: 'test', remoteAddress: '127.0.0.1', isOpen: () => true,
        send: () => true, close() {}, onData() {}, onError() {}, onClose() {} };
    const session = new PlayerSession(channel);
    const player = new Player(session, new Location(...from));
    player.setUsername('arcq' + actorId++);
    player.setLongUsername(core.Misc.stringToLongBigInt(player.getUsername()));
    player.setAttribute('bot-skip-persistence', true);
    session.setPlayer(player);
    assert.equal(core.World.getPlayers().add(player), true);
    const connection = new ClientConnection(channel);
    connection.player = player;
    session.setTurnPacketProcessor(() => connection.processTurnPackets());
    turns(core, 3);
    assert.equal(player.isNeedsPlacement(), false);
    const quest = require('../plugins/quests/QuestRuntime').getRegisteredQuests().findLast((q) => q.key === 'the_ascent_of_arceuus');
    quest.setStage(player, stage);
    const sent = { messages: [], sounds: [], areaSounds: [] };
    const sender = player.getPacketSender();
    const sendMessage = player.sendMessage.bind(player);
    player.sendMessage = (text, ...rest) => { sent.messages.push(text); return sendMessage(text, ...rest); };
    const areaSound = sender.sendAreaSound.bind(sender);
    sender.sendAreaSound = (id, ...rest) => { sent.areaSounds.push([id, ...rest]); return areaSound(id, ...rest); };
    const sound = sender.sendSoundEffect.bind(sender);
    sender.sendSoundEffect = (id, ...rest) => { sent.sounds.push(id); return sound(id, ...rest); };
    t.after(() => {
        player.closeInterruptibleInterfaces();
        core.TaskManager.cancelTasks(player.getIndex());
        core.TaskManager.cancelTasks(player);
        if (player.isRegistered()) core.World.getPlayers().remove(player);
    });
    return { player, connection, core, quest, sent };
}

function turns(core, count = 1) { for (let i = 0; i < count; i++) core.World.process(); }
function tile(mobile) { const at = mobile.getLocation(); return [at.getX(), at.getY(), at.getZ()]; }
function prompt(f) { return f.core.MultiChatboxPrompt.getPending(f.player) ?? null; }
/** The client's pick, read on the next tick's turn as live reads it (after that tick's tasks). */
async function pick(f, index) {
    await f.connection.dispatch([{ type: 'dialogue_continue', widgetId: f.core.MultiChatboxPrompt.OPTIONS_WIDGET_ID, childIndex: index + 1 }]);
}
function line(f) { return f.player.getDialogueManager().getCurrent()?.getText?.() ?? null; }
function clickDoor(f, id, y) { return f.connection.dispatch([{ type: 'object_option', id, x: 1596, y, clickType: 1 }]); }
function sceneNpcs(f) {
    const area = f.player.getPrivateArea();
    return [...f.core.World.getNpcs()].filter((npc) => npc?.isRegistered?.() && area?.contains?.(npc.getLocation()));
}
function sourceOf(f, location) { return f.player.getPrivateArea().toSource(location); }

/** Walks into the copy: the door click, the prompt's Yes and the tick the doors open. */
async function enterCopy(t) {
    const f = actor(t, [1597, 3819, 0], 4);
    await clickDoor(f, LEFT_DOOR, 3819);
    turns(f.core, 2);
    assert.deepEqual(tile(f.player), [1596, 3819, 0], 'walked onto the doorway tile outside');
    assert.deepEqual(prompt(f) && { title: prompt(f).title, options: [...prompt(f).options] }, { title: ENTER_PROMPT, options: ['Yes.', 'No.'] }, 'the door asks first');
    await pick(f, 0);
    turns(f.core);
    return f;
}

test('stage 3: the Tower Mage lets the player in at "You\'d better go in." and the talk ends there', async t => {
    const f = actor(t, [1598, 3818, 0], 3);
    const { PluginManager } = require('../dist/plugins/PluginManager');
    PluginManager.emitCustomEvent('npc-dialogue:start', { player: f.player, npcId: TOWER_MAGE, variant: 'a-death-entering-the-tower-of-magic' });
    const seen = [];
    for (let step = 0; step < 8 && line(f) != null; step++) {
        seen.push(line(f));
        if (line(f)?.startsWith('A death?')) assert.equal(f.quest.getStage(f.player), 4, 'stage 4 as the line shows');
        else assert.equal(f.quest.getStage(f.player), 3, `still 3 at "${line(f)}"`);
        f.player.getDialogueManager().advance();
        turns(f.core);
    }
    assert.deepEqual(seen, [
        'I need to speak to Lord Arceuus.',
        "We're currently facing an issue in the Tower of Magic. No one may enter until the issue is resolved.",
        "But it's important, there's been a death in Arceuus.",
        "A death? This isn't good. The death you speak of may be connected to the issue we are currently facing. You'd better go in.",
    ].map((text) => seen.find((shown) => shown.replace(/<br>/g, ' ') === text) ?? text));
    assert.equal(prompt(f) == null, true, 'the talk does not ask to enter');
    assert.equal(line(f), null, 'the chatbox closes after the last line');
    assert.equal(f.player.getPrivateArea() == null, true, 'still on the real map');
    assert.deepEqual(tile(f.player), [1598, 3818, 0]);
});

test('before stage 3 the tower door refuses, and at stage 3 it starts the Tower Mage\'s talk', async t => {
    const f = actor(t, [1597, 3819, 0], 2);
    await clickDoor(f, LEFT_DOOR, 3819);
    turns(f.core, 2);
    assert.ok(f.sent.messages.includes('The Tower of Magic is off limits.'));
    assert.deepEqual(tile(f.player).slice(0, 1), [1596]);
    assert.equal(f.player.getPrivateArea() == null, true);
    f.quest.setStage(f.player, 3);
    await clickDoor(f, LEFT_DOOR, 3819);
    turns(f.core, 2);
    assert.equal(line(f), 'I need to speak to Lord Arceuus.');
});

test('stage 4: the door asks first, and "No." leaves the player outside', async t => {
    const f = actor(t, [1597, 3820, 0], 4);
    await clickDoor(f, RIGHT_DOOR, 3820);
    turns(f.core, 2);
    assert.ok(prompt(f), 'the door asks');
    await pick(f, 1);
    turns(f.core, 3);
    assert.equal(f.player.getPrivateArea() == null, true);
    assert.equal(tile(f.player)[0], 1596, 'not through the door');
    assert.equal(f.quest.getStage(f.player), 4);
});

test('stage 4 "Yes.": a copy of the tower with the captured cast, the doors swing as the player walks in', async t => {
    const { NPC } = require('../dist/game/entity/impl/npc/NPC');
    const forceChat = NPC.prototype.forceChat;
    const buildShouts = [];
    let building = true;
    NPC.prototype.forceChat = function (text) { if (building) buildShouts.push(this.getId()); return forceChat.call(this, text); };
    t.after(() => { NPC.prototype.forceChat = forceChat; });
    const f = await enterCopy(t);
    building = false;
    const area = f.player.getPrivateArea();
    assert.ok(area && typeof area.toSource === 'function', 'in an instanced copy');
    assert.deepEqual(tile({ getLocation: () => sourceOf(f, f.player.getLocation()) }), [1596, 3819, 0], 'on the same door tile');
    const cast = sceneNpcs(f).map((npc) => [npc.getId(), ...tile({ getLocation: () => sourceOf(f, npc.getLocation()) }).slice(0, 2)]);
    for (const expected of [[8512, 1588, 3822], [8513, 1588, 3817], [8513, 1582, 3827], [8513, 1576, 3825], [8512, 1574, 3812],
        [8507, 1573, 3815], [8508, 1578, 3808], [8508, 1579, 3834], [8509, 1588, 3815], [8510, 1574, 3825], [8511, 1583, 3827],
        [TOWER_MAGE, 1597, 3818], [TOWER_MAGE, 1597, 3821]]) {
        assert.ok(cast.some((npc) => npc.join() === expected.join()), `spawned ${expected}`);
    }
    // The build tick is the fight's tick 0: the soul at 1582,3827 has already struck its mage (local 1002943 t1014).
    assert.deepEqual(buildShouts, [8511], 'only mage 8511 is struck on the build tick');
    // A tick later: both leaves swing a tile west, inviswall in the doorway, nicedoor_open, and the player walks in.
    turns(f.core);
    const copyTile = (x, y) => f.core.World && area.sourceTile ? area.sourceTile(x, y, 0) : null;
    const at = (id, x, y) => MapObjects.get(id, copyTile(x, y), area);
    assert.ok(at(LEFT_OPEN, 1595, 3819) && at(RIGHT_OPEN, 1595, 3820), 'open leaves one tile west');
    assert.ok(at(INVISWALL, 1596, 3819) && at(INVISWALL, 1596, 3820), 'inviswall in the doorway');
    assert.ok(f.sent.sounds.includes(81), 'nicedoor_open');
    assert.equal(f.player.getDialogueManager().getCurrent() != null, true, 'a Tower Mage calls for help (held without its continue)');
    turns(f.core, 2);
    assert.equal(line(f), 'Somebody deal with these souls!', 'its continue comes two ticks later');
    assert.deepEqual(tile({ getLocation: () => sourceOf(f, f.player.getLocation()) }), [1595, 3819, 0], 'walked in');
    assert.ok(at(LEFT_DOOR, 1596, 3819) && at(RIGHT_DOOR, 1596, 3820), 'the doors shut two ticks later');
    assert.equal(MapObjects.get(LEFT_OPEN, new Location(1595, 3819, 0), null) == null, true, 'the real map is untouched');
});

test('in the copy the souls fight the Tower Mages, and the upstairs stairs wait until all five are dead', async t => {
    const f = await enterCopy(t);
    const souls = sceneNpcs(f).filter((npc) => SOULS.has(npc.getId()));
    const mages = sceneNpcs(f).filter((npc) => MAGES.has(npc.getId()));
    assert.equal(souls.length, 5);
    const shouts = [];
    const splats = [];
    for (const mage of mages) {
        const chat = mage.forceChat.bind(mage);
        mage.forceChat = (text) => { shouts.push(text); return chat(text); };
        const splat = mage.showHitsplat.bind(mage);
        mage.showHitsplat = (damage, type, ...rest) => { splats.push([damage, type]); return splat(damage, type, ...rest); };
    }
    const hp = mages.map((mage) => mage.getHitpoints());
    turns(f.core, 12);
    assert.ok(shouts.length >= 8, `the mages shout as they are struck (${shouts.length})`);
    assert.ok(shouts.every((text) => MAGE_SHOUTS.includes(text)));
    assert.ok(splats.every(([damage, type]) => damage === 0 && type?.others === 13), 'every strike is a blocked 0');
    assert.deepEqual(mages.map((mage) => mage.getHitpoints()), hp, 'the mages lose nothing');
    assert.ok(f.sent.areaSounds.some(([id, , , , , , radius]) => id === 436 && radius === 12), 'ghost_attack, range 12');
    const hunter = souls.find((npc) => npc.getId() === 8512 && sourceOf(f, npc.getLocation()).getY() >= 3815);
    assert.equal(hunter.getCombat().getTarget() === f.player, true, 'one soul comes for the player');

    // Each recorded line can be shouted, and only those: one strike per fixed random roll.
    const random = Math.random;
    t.after(() => { Math.random = random; });
    const picked = [];
    for (const roll of [0.1, 0.5, 0.9]) {
        Math.random = () => roll;
        const before = shouts.length;
        for (let i = 0; i < 6 && shouts.length === before; i++) turns(f.core);
        picked.push(shouts[before]);
    }
    Math.random = random;
    assert.deepEqual(picked, MAGE_SHOUTS, 'the three recorded lines');

    // The stairs refuse while souls are left.
    f.player.getDialogueManager().reset();
    const stairs = f.player.getPrivateArea().resolveObject(STAIRS_UP, f.player.getPrivateArea().sourceTile(1584, 3818, 0));
    assert.ok(stairs, 'the copy has the stairs');
    f.player.moveTo(f.player.getPrivateArea().sourceTile(1587, 3818, 0));
    turns(f.core);
    await f.connection.dispatch([{ type: 'object_option', id: STAIRS_UP, x: stairs.getLocation().getX(), y: stairs.getLocation().getY(), clickType: 1 }]);
    turns(f.core, 3);
    assert.ok(f.sent.messages.includes('You should deal with the tormented souls before going upstairs.'));
    assert.equal(line(f), 'I should probably deal with these souls first.');
    assert.equal(f.player.getLocation().getZ(), 0);

    // All five die: stage 5, and the stairs lead out to the real first floor.
    for (const soul of souls) { soul.getCombat().addDamage(f.player, soul.getMaxHitpoints()); soul.setHitpoints(0); }
    turns(f.core, 12);
    assert.equal(f.quest.getStage(f.player), 5, 'the souls are dealt with');
    assert.equal(f.player.getPacketSender().getVarbit(STAGE_VARBIT), 5);
    f.player.getDialogueManager().reset();
    f.player.moveTo(f.player.getPrivateArea().sourceTile(1587, 3818, 0));
    turns(f.core);
    await f.connection.dispatch([{ type: 'object_option', id: STAIRS_UP, x: stairs.getLocation().getX(), y: stairs.getLocation().getY(), clickType: 1 }]);
    turns(f.core, 6);
    assert.equal(f.player.getPrivateArea() == null, true, 'out of the copy');
    assert.deepEqual(tile(f.player), [1580, 3820, 1], 'every copy exit lands on 1580,3820,1 (local 1002701, 1002734, 1002943)');
    const face = f.player.getPositionToFace?.();
    assert.deepEqual(face && [face.getX(), face.getY()], [1579, 3820], 'facing west');
    assert.equal(sceneNpcs(f).length, 0);
});

test('after the souls, the real tower door is a pass-through gate both ways', async t => {
    const f = actor(t, [1597, 3820, 0], 6);
    await clickDoor(f, RIGHT_DOOR, 3820);
    turns(f.core, 2);
    assert.equal(prompt(f) == null, true);
    assert.ok(MapObjects.get(RIGHT_OPEN, new Location(1595, 3820, 0), null), 'the leaf swings west');
    assert.ok(MapObjects.get(INVISWALL, new Location(1596, 3819, 0), null), 'both leaves open');
    assert.ok(f.sent.sounds.includes(81));
    turns(f.core, 3);
    assert.deepEqual(tile(f.player), [1595, 3820, 0], 'walked in, not teleported');
    assert.ok(MapObjects.get(RIGHT_DOOR, new Location(1596, 3820, 0), null), 'shut again');
    await clickDoor(f, RIGHT_DOOR, 3820);
    turns(f.core, 5);
    assert.deepEqual(tile(f.player), [1596, 3820, 0], 'and back out');
});

test('a logout inside the copy comes back outside the door', async t => {
    const f = await enterCopy(t);
    turns(f.core, 3);
    assert.deepEqual(f.player.getAttribute('quest.the_ascent_of_arceuus.tower-exit'), [1597, 3819, 0], 'the copy names its exit');
    f.player.onLogout(); // the real logout: the copy's area leaves with logout = true
    assert.equal(f.player.getPrivateArea() == null, true, 'the copy is left');
    assert.deepEqual(tile(f.player), [1597, 3819, 0], 'saved at the exit');
});

test('walking back out through the door leaves the copy for the real tile outside (Ours)', async t => {
    const f = await enterCopy(t);
    turns(f.core, 4);
    const area = f.player.getPrivateArea();
    assert.equal(sourceOf(f, f.player.getLocation()).getX(), 1595, 'inside');
    const door = area.resolveObject(LEFT_DOOR, area.sourceTile(1596, 3819, 0));
    await f.connection.dispatch([{ type: 'object_option', id: LEFT_DOOR, x: door.getLocation().getX(), y: door.getLocation().getY(), clickType: 1 }]);
    turns(f.core, 6);
    assert.equal(f.player.getPrivateArea() == null, true, 'out of the copy');
    assert.deepEqual(tile(f.player), [1596, 3819, 0], 'on the real doorway tile outside');
    assert.equal(sceneNpcs(f).length, 0, 'the cast is gone');
    assert.equal(f.quest.getStage(f.player), 4);
});
