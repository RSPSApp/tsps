import assert from "node:assert/strict";

const { WorldEntity } = require("../game/worldview/WorldEntity");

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

console.log("world entity interpolation check passed");
