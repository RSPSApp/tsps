// Run after `yarn build`: node --test tests/teleport-normal.test.cjs
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { Server } = require('../dist/Server');
Server.installProductionPathResolver();

const { Location } = require('../dist/game/model/Location');
const { Sounds } = require('../dist/game/Sounds');
const { GraphicHeight } = require('../dist/game/model/GraphicHeight');
const { TaskManager } = require('../dist/game/task/TaskManager');
const { TeleportHandler } = require('../dist/game/model/teleportation/TeleportHandler');
const { TeleportType } = require('../dist/game/model/teleportation/TeleportType');

/** A player that records, per tick, what the server would send about them. */
function recordingPlayer() {
    const ticks = [[]];
    const log = (entry) => ticks[ticks.length - 1].push(entry);
    let movementGeneration = 0;
    const player = {
        getMovementQueue: () => ({
            resetFollow: () => {},
            setBlockMovement: (blocked) => {
                movementGeneration++;
                log(blocked ? 'locked' : 'free');
                return { reset: () => {} };
            },
            getBlockMovementGeneration: () => movementGeneration,
            reset: () => {},
        }),
        getSkillManager: () => ({ stopSkillable: () => {} }),
        getIndex: () => 1,
        interactionCleared: () => {},
        getPacketSender: () => ({
            sendInterfaceRemoval: () => {},
            sendTeleportDestination: to => log(`destination ${to.getX()},${to.getY()}`),
            sendVarbit: (id, value) => log(`varbit ${id}=${value}`),
        }),
        getCombat: () => ({ reset: () => {} }),
        getClickDelay: () => ({ reset: () => {} }),
        performAnimation: (animation) => log(`anim ${animation.getId()}${animation.getDelay() ? ` delay ${animation.getDelay()}` : ''}`),
        performGraphic: (graphic) => graphic && log(`spotanim ${graphic.getId()}`),
        setUntargetable: () => {},
        setTeleporting: () => {},
        moveTo: (location) => log(`teleport ${location.getX()},${location.getY()}`),
        getLocation: () => new Location(3164, 3487, 0),
    };
    return { player, ticks, log, nextTick: () => ticks.push([]) };
}

test('the standard teleport plays out as in the OSRS captures, tick by tick', (t) => {
    const { sendSound, playAreaSound } = Sounds;
    Sounds.sendSound = (_player, sound) => log(`sound ${sound.getId()} delay ${sound.getDelay()}`);
    Sounds.playAreaSound = ({ soundId, x, y, delay, radius }) => log(`area sound ${soundId} at ${x},${y} delay ${delay} range ${radius}`);
    t.after(() => Object.assign(Sounds, { sendSound, playAreaSound }));
    const { player, ticks, log, nextTick } = recordingPlayer();

    // World.process runs the task pass before packets, so the click is handled after tick 0's
    // task pass: its sends go out with tick 0, and the task's next step runs on tick 1.
    TeleportHandler.teleport(player, new Location(3213, 3424, 0), TeleportType.NORMAL, false,
        () => log('arrived'));
    nextTick();
    for (let tick = 0; tick < 6; tick++) {
        TaskManager.process();
        nextTick();
    }

    // Varrock Teleport and necklace of passage captures (docs/teleport-tablets.md); the sound is
    // sound_area 200, range 10, on the caster's tile (Grand Exchange captures).
    assert.deepEqual(ticks.slice(0, 5), [
        ['locked', 'anim 714', 'spotanim 111', 'area sound 200 at 3164,3487 delay 0 range 10', 'varbit 12393=1', 'destination 3213,3424'],
        [],
        [],
        ['anim 65535', 'varbit 12393=0', 'teleport 3213,3424', 'free', 'arrived'],
        ['anim 65535'],
    ]);
    assert.deepEqual(ticks.slice(5).flat(), [], 'nothing after');
});

test('NORMAL casts teleport_casting at height 92 with the arms, and nothing mid-teleport', () => {
    assert.equal(TeleportType.NORMAL.getStartTick(), 3, 'arrival step lands on tick 3');
    const casting = TeleportType.NORMAL.getStartGraphic();
    assert.equal(casting.getId(), 111, 'teleport_casting, whose own sequence leads in before the bubble');
    assert.equal(casting.getDelay(), 0);
    assert.equal(casting.getHeight(), 92);
    assert.equal(TeleportType.NORMAL.getMiddleGraphic(), null, 'no middle graphic');
    assert.equal(TeleportType.NORMAL.getEndGraphic(), null, 'no landing burst');
});

test('a combat-interruptible teleport leaves the caster targetable and can be stopped before arrival', (t) => {
    t.mock.method(Sounds, 'sendSound', () => {});
    const { player, ticks, log, nextTick } = recordingPlayer();
    player.setUntargetable = value => log(`untargetable ${value}`);
    player.setTeleporting = value => log(`teleporting ${value}`);
    const type = new TeleportType(1, TeleportType.NORMAL.getStartAnimation(), null,
        TeleportType.NORMAL.getEndAnimation(), null, null, null, { combatInterruptible: true, busy: true });
    const destination = new Location(3213, 3424, 0);
    const task = TeleportHandler.teleport(player, destination, type, false, () => log('arrived'));
    task.stop();
    nextTick();
    TaskManager.process();
    assert.deepEqual(ticks[0], ['locked', 'anim 714', 'varbit 12393=1', 'free', 'varbit 12393=0']);
    assert.deepEqual(ticks[1], []);

    TeleportHandler.teleport(player, destination, type, false, () => log('arrived'));
    player.getMovementQueue().setBlockMovement(true);
    nextTick();
    TaskManager.process();
    assert.deepEqual(ticks[2], ['varbit 12393=0'], 'a replaced movement lock survives and the interrupted teleport clears only its busy indicator');

    nextTick();
    TeleportHandler.teleport(player, destination, type, false, () => log('arrived'));
    nextTick();
    TaskManager.process();
    assert.deepEqual(ticks[3], ['locked', 'anim 714', 'varbit 12393=1']);
    assert.deepEqual(ticks[4], ['anim 65535', 'varbit 12393=0', 'teleport 3213,3424', 'free', 'arrived']);
});
