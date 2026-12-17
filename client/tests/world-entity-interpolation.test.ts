import assert from "node:assert/strict";

const { WorldEntity } = require("../game/worldview/WorldEntity");
const { WorldViewManager } = require("../game/worldview/WorldViewManager");

// A boat's position arrives once a server tick (30 client cycles). OSRS ends each move 33
// cycles after its step arrived (LinearWorldEntityInterpolator), so a move starts about 3
// cycles after its step and takes 30. Counting the 33 from the move's start instead makes
// each move 34 cycles long: the boat falls behind and periodically covers two steps in one
// move, a visible surge of speed.
const STEP = 192; // fine units a tick
const TURN = 16;
const CYCLE_MS = 20;
const TICK_CYCLES = 30;

for (const frameRate of [60, 144]) {
    const boat = new WorldEntity(1);
    boat.setPosition({ x: 0, y: 0, z: 0, orientation: 0 });
    let tick = 0;
    let lastX = 0;
    let fastest = 0;
    // Positions of the last half tick, to measure the boat's pace over it.
    const window: { cycle: number; x: number; angle: number }[] = [];
    const HALF_TICK = TICK_CYCLES / 2;
    // Half a step, plus a quarter for the late ticks and a move's first cycle.
    const limit = (STEP / 2) * 1.25;
    for (let frame = 0; frame <= 40 * frameRate; frame++) {
        const ms = (frame * 1000) / frameRate;
        // Every other tick arrives 40 ms late.
        while (ms >= (tick + 1) * 600 + (tick % 2 ? 40 : 0)) {
            tick++;
            boat.queuePosition(
                { x: tick * STEP, y: 0, z: 0, orientation: (tick * TURN) & 2047 },
                Math.floor(ms / CYCLE_MS),
            );
        }
        const cycle = ms / CYCLE_MS;
        boat.interpolatePath(Math.floor(cycle), cycle % 1);
        assert.ok(boat.position.x >= lastX, `${frameRate} fps: the boat never moves backwards`);
        window.push({ cycle, x: boat.position.x, angle: boat.position.orientation });
        while (cycle - window[0].cycle > HALF_TICK) window.shift();
        const moved = boat.position.x - window[0].x;
        fastest = Math.max(fastest, moved);
        assert.ok(
            moved <= limit,
            `${frameRate} fps: ${moved} fine units in half a tick at frame ${frame}, a tick's pace is ${STEP / 2}`,
        );
        // A new move starts from the cycle before, so the angle can read a unit lower.
        const turned = (boat.position.orientation - window[0].angle + 1) & 2047;
        assert.ok(turned <= (TURN / 2) * 1.25 + 2, `${frameRate} fps: the turn keeps pace`);
        lastX = boat.position.x;
        // The boat stays within two steps of the newest position it was sent.
        assert.ok(tick * STEP - boat.position.x <= 2 * STEP, `${frameRate} fps: the boat keeps up`);
    }
    assert.ok(fastest > STEP / 4, "the boat moved");
    const end = (40 * 1000) / CYCLE_MS + TICK_CYCLES * 3;
    boat.interpolatePath(end, 0);
    boat.interpolatePath(end + 1, 0);
    assert.equal(boat.position.x, tick * STEP, `${frameRate} fps: the boat ends on its last position`);
    assert.equal(boat.position.orientation, (tick * TURN) & 2047);
    assert.equal(boat.pendingPathStepCount, 0);
}

// A move ends 33 cycles after its step arrived, whenever it began.
{
    const boat = new WorldEntity(2);
    boat.setPosition({ x: 0, y: 0, z: 0, orientation: 0 });
    boat.queuePosition({ x: 330, y: 0, z: 0, orientation: 0 }, 100);
    boat.interpolatePath(110, 0);
    assert.ok(boat.position.x < 330, "the move is still under way");
    boat.interpolatePath(132, 0.5);
    assert.ok(boat.position.x < 330, "not there before cycle 133");
    boat.interpolatePath(133, 0);
    assert.equal(boat.position.x, 330);
}

// With positions arriving on time the boat covers the same distance every frame, whatever part of
// a cycle the server's tick falls on. Taking the cycle from one clock and its fraction from another
// moved it backwards in up to a third of the frames; whole units and a move that ended mid-frame
// made its pace uneven.
for (const frameRate of [60, 144, 240]) {
    for (const tickOffsetMs of [0, 7, 13]) {
        const manager = new WorldViewManager();
        const boat = new WorldEntity(3);
        (manager as any).worldEntities.set(3, boat);
        boat.setPosition({ x: 0, y: 0, z: 0, orientation: 0 });
        const pace = (STEP * 1000) / 600 / frameRate;
        let tick = 0;
        let lastX = 0;
        for (let frame = 1; frame <= 10 * frameRate; frame++) {
            const ms = (frame * 1000) / frameRate;
            while (ms >= (tick + 1) * 600 + tickOffsetMs) {
                tick++;
                // The packet is read when it arrives, not on the frame.
                boat.queuePosition(
                    { x: tick * STEP, y: 0, z: 0, orientation: 0 },
                    Math.floor((tick * 600 + tickOffsetMs) / CYCLE_MS),
                );
            }
            manager.interpolateEntities(ms / CYCLE_MS);
            if (ms > 3000) {
                const moved = boat.position.x - lastX;
                assert.ok(
                    Math.abs(moved - pace) < pace * 0.05,
                    `${frameRate} fps, ${tickOffsetMs} ms: moved ${moved} on frame ${frame}, the pace is ${pace}`,
                );
            }
            lastX = boat.position.x;
        }
    }
}

console.log("world entity interpolation check passed");
