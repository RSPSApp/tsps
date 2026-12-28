// Run after `yarn build`: node --test tests/teleport-tablets.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { Location } = require('../dist/game/model/Location');
const { Sounds } = require('../dist/game/Sounds');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { TeleportHandler } = require('../dist/game/model/teleportation/TeleportHandler');
const { TeleportType } = require('../dist/game/model/teleportation/TeleportType');

/** A player that records, per tick, what the server would send about them. */
function recordingPlayer() {
    const ticks = [[]];
    const log = (entry) => ticks[ticks.length - 1].push(entry);
    const player = {
        getMovementQueue: () => ({
            resetFollow: () => {},
            setBlockMovement: (blocked) => {
                log(blocked ? 'locked' : 'free');
                return { reset: () => {} };
            },
            reset: () => {},
        }),
        getSkillManager: () => ({ stopSkillable: () => {} }),
        getIndex: () => 1,
        interactionCleared: () => {},
        getPacketSender: () => ({
            sendInterfaceRemoval: () => {},
            sendVarbit: (id, value) => log(`varbit ${id}=${value}`),
        }),
        getCombat: () => ({ reset: () => {} }),
        getClickDelay: () => ({ reset: () => {} }),
        performAnimation: (animation) => log(`anim ${animation.getId()}${animation.getDelay() ? ` delay ${animation.getDelay()}` : ''}`),
        performGraphic: (graphic) => graphic && log(`spotanim ${graphic.getId()}`),
        setUntargetable: () => {},
        setTeleporting: () => {},
        moveTo: (location) => log(`teleport ${location.getX()},${location.getY()}`),
    };
    return { player, ticks, log, nextTick: () => ticks.push([]) };
}

test('a teleport tablet plays out as in the OSRS capture, tick by tick', (t) => {
    const sendSound = Sounds.sendSound;
    Sounds.sendSound = (_player, sound) => log(`sound ${sound.getId()} delay ${sound.getDelay()}`);
    t.after(() => { Sounds.sendSound = sendSound; });
    const { player, ticks, log, nextTick } = recordingPlayer();

    // World.process runs the task pass before packets, so the click is handled after tick 0's
    // task pass: its sends go out with tick 0, and the task's next step runs on tick 1.
    TeleportHandler.teleport(player, new Location(3213, 3424, 0), TeleportType.TELE_TAB, false,
        () => log('arrived'), () => log('tablet used'));
    nextTick();
    for (let tick = 0; tick < 7; tick++) {
        TaskManager.process();
        nextTick();
    }

    assert.deepEqual(ticks.slice(0, 6), [
        ['locked', 'anim 4069 delay 16', 'sound 965 delay 15', 'varbit 12393=1'],
        [],
        ['anim 4071', 'spotanim 678', 'tablet used'],
        [],
        ['anim 65535', 'varbit 12393=0', 'teleport 3213,3424', 'free', 'arrived'],
        ['anim 65535'],
    ]);
    assert.deepEqual(ticks.slice(6).flat(), [], 'nothing after');
});

test('the client hears the destination once, on the tick the teleport starts', (t) => {
    const sendSound = Sounds.sendSound;
    Sounds.sendSound = () => {};
    t.after(() => { Sounds.sendSound = sendSound; });
    const { player, ticks, log, nextTick } = recordingPlayer();
    const sender = player.getPacketSender();
    player.getPacketSender = () => ({
        ...sender, sendTeleportDestination: (to) => log(`destination ${to.getX()},${to.getY()},${to.getZ()}`),
    });
    TeleportHandler.teleport(player, new Location(3213, 3424, 1), TeleportType.NORMAL, false);
    nextTick();
    for (let tick = 0; tick < 7; tick++) {
        TaskManager.process();
        nextTick();
    }
    const at = (entry) => ticks.flatMap((sent, tick) => sent.includes(entry) ? [tick] : []);
    assert.deepEqual(at('destination 3213,3424,1'), [0]);
    assert.ok(at('teleport 3213,3424')[0] >= 2, 'the client has the ticks of the animation');
});

test('every teleport frees the player on the tick they land, not two ticks later', (t) => {
    const sendSound = Sounds.sendSound;
    Sounds.sendSound = () => {};
    t.after(() => { Sounds.sendSound = sendSound; });
    const { player, ticks, nextTick } = recordingPlayer();
    TeleportHandler.teleport(player, new Location(3213, 3424, 0), TeleportType.NORMAL, false);
    nextTick();
    for (let tick = 0; tick < 6; tick++) {
        TaskManager.process();
        nextTick();
    }
    const landed = ticks.findIndex((sent) => sent.some((entry) => entry.startsWith('teleport')));
    assert.ok(landed > 0);
    assert.ok(ticks[landed].includes('free'), 'free on the landing tick');
    assert.deepEqual(ticks.slice(landed + 1).flat(), ['anim 65535'], 'only the repeated reset after (captured), nothing holding them');
});

test('a teleport scroll plays out as in the OSRS captures, tick by tick', (t) => {
    const sendSound = Sounds.sendSound;
    Sounds.sendSound = (_player, sound) => log(`sound ${sound.getId()}`);
    t.after(() => { Sounds.sendSound = sendSound; });
    const { player, ticks, log, nextTick } = recordingPlayer();

    TeleportHandler.teleport(player, new Location(3658, 3404, 0), TeleportType.TELE_SCROLL, false, () => log('arrived'));
    nextTick();
    for (let tick = 0; tick < 6; tick++) {
        TaskManager.process();
        nextTick();
    }

    assert.deepEqual(ticks.slice(0, 5), [
        ['locked', 'anim 3864', 'spotanim 1039', 'sound 200', 'varbit 12393=1'],
        [],
        [],
        ['anim 65535', 'varbit 12393=0', 'teleport 3658,3404', 'free', 'arrived'],
        ['anim 65535'],
    ]);
    assert.deepEqual(ticks.slice(5).flat(), [], 'nothing after');
});
