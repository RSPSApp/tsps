const assert = require('node:assert/strict');
const { test } = require('node:test');
const model = () => require('../plugins/bosses/leviathan/Model.Leviathan');

test('Leviathan has the seven documented volley speeds, styles and late flight times', () => {
    const M = model();
    assert.deepEqual(Array.from({ length: 7 }, (_, n) => M.volley(n).interval), [3, 2, 2, 1, 1, 1, 1]);
    assert.deepEqual(M.volley(0).styles, ['magic', 'ranged']);
    assert.deepEqual(M.volley(2).styles, ['magic', 'ranged', 'melee']);
    assert.deepEqual(M.volley(3).styles, ['magic', 'ranged']);
    assert.equal(M.volley(5).flight, 2);
    assert.equal(M.volley(6).flight, 1);
    assert.deepEqual(M.volley(99), M.volley(6));
    assert.equal(M.resetTier(1), 1);
    assert.equal(M.resetTier(2), 2);
    // Capped at the 2x8 volley with melee, however many stuns (rsprox 243 recording: 1967/2057 after three).
    assert.equal(M.resetTier(99), 2);
});

test('the pathfinder aura is 5x5 normally and 7x7 awakened, centered rather than circular', () => {
    const M = model();
    assert.equal(M.inAura([10, 10], [12, 12], false), true);
    assert.equal(M.inAura([10, 10], [13, 10], false), false);
    assert.equal(M.inAura([10, 10], [13, 13], true), true);
    assert.equal(M.inAura([10, 10], [14, 10], true), false);
});

test('the player glow stays 5x5 while the awakened aura is 7x7, and awakened starts at tier 1', () => {
    const M = model();
    assert.equal(M.inGlow([10, 10], [12, 12]), true);
    assert.equal(M.inGlow([10, 10], [13, 10]), false);
    assert.equal(M.inGlow([10, 10], [13, 13]), false);
    assert.equal(M.startTier(false), 0);
    assert.equal(M.startTier(true), 1);
    assert.deepEqual(M.volley(M.startTier(true)), { interval: 2, shots: 8, styles: ['magic', 'ranged'], flight: 5, looped: false, recoveryTicks: 5 });
});

test('the back is the three sectors opposite the stun', () => {
    const M = model();
    for (let stun = 0; stun < 8; stun++)
        assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(round => M.behind(stun, (stun + round) % 8)), [false, false, false, true, true, true, false, false]);
});

test('rubble shelters from the smoke blast exactly where the recorded blasts drew nothing (5,562 of 5,562 tiles)', () => {
    const M = model(), { blasts } = require('./fixtures/leviathan-smoke-blasts.json');
    const wrong = [];
    let tiles = 0, sheltered = 0;
    for (const { recording, tick, player, hit, rubble, reached } of blasts) {
        const blockers = new Set(rubble.map(M.key));
        reached.forEach((row, down) => [...row].forEach((mark, across) => {
            if (mark === '.') return;
            const tile = [across - 9, 9 - down], covered = M.covered([0, 0], tile, blockers);
            tiles++; sheltered += covered;
            if (covered !== (mark === '-')) wrong.push(`${recording} ${tick} ${tile}`);
        }));
        assert.equal(M.covered([0, 0], player, blockers), !hit, `${recording} ${tick}: the player`);
    }
    assert.deepEqual([blasts.length, tiles, sheltered, wrong], [18, 5562, 676, []]);
});

test('the line of sight takes both tiles where it changes row, and is not the same walked back', () => {
    const M = model();
    assert.deepEqual(M.sight([0, 0], [4, 0]), [[1, 0], [2, 0], [3, 0]]);
    assert.deepEqual(M.sight([0, 0], [0, 0]), []);
    assert.equal(M.covered([0, 0], [8, 0], new Set(['9,0'])), false);
    assert.equal(M.covered([0, 0], [8, 0], new Set(['8,0'])), false, 'rubble on the tile itself does not shelter it');
    const sorted = tiles => tiles.map(M.key).sort();
    assert.notDeepEqual(sorted(M.sight([0, 0], [9, 3])), sorted(M.sight([9, 3], [0, 0])));
    // Far from the origin of the map the 65536ths still hold.
    assert.deepEqual(M.sight([2081, 6372], [2090, 6375]), M.sight([0, 0], [9, 3]).map(([x, y]) => [2081 + x, 6372 + y]));
});

test('the lightning beam grid: first beam just behind the spin facing, then one 18-degree step toward the nearest', () => {
    const M = model();
    // Eight recorded first beams (rsprox 243, two ordinary-world recordings): index -> bearing 9 + 18k.
    assert.deepEqual([78.7, 201.8, 180, 231.3, 111.8, 270, 213.7].map(M.beamFirstIndex), [3, 10, 8, 11, 5, 13, 10]);
    assert.deepEqual([90, 270, 0, 276.34].map(M.beamNearestIndex), [4, 14, 19, 15], 'ties go to the lower bearing');
    assert.deepEqual([M.turnBeam(3, 4), M.turnBeam(14, 14), M.turnBeam(3, 13), M.turnBeam(0, 10)], [4, 14, 2, 19]);
});

test('a recorded 35-pulse lightning run reproduces every ground and facing direction (rsprox 243, ticks 474-508)', () => {
    const M = model(), centre = [2081, 6372], spin = [2086, 6373];
    // [ground index, facing index, player start-of-tick tile] for each pulse.
    const RUN = [[3,4,[2086,6373]],[4,3,[2086,6375]],[3,2,[2086,6376]],[2,3,[2086,6374]],[3,4,[2086,6372]],
        [4,5,[2086,6370]],[5,6,[2086,6368]],[6,7,[2086,6368]],[7,6,[2086,6370]],[6,5,[2086,6372]],
        [5,4,[2086,6374]],[4,3,[2086,6376]],[3,2,[2086,6376]],[2,3,[2086,6374]],[3,4,[2086,6372]],
        [4,5,[2086,6370]],[5,6,[2086,6368]],[6,7,[2086,6368]],[7,6,[2086,6370]],[6,5,[2086,6372]],
        [5,4,[2086,6374]],[4,3,[2086,6376]],[3,2,[2086,6376]],[2,3,[2086,6374]],[3,4,[2086,6372]],
        [4,5,[2086,6370]],[5,6,[2086,6368]],[6,7,[2084,6367]],[7,8,[2082,6367]],[8,9,[2080,6367]],
        [9,10,[2080,6367]],[10,11,[2078,6367]],[11,12,[2077,6368]],[12,12,[2076,6368]],[12,12,[2076,6368]]];
    const bearing = tile => (Math.atan2(tile[0] - centre[0], tile[1] - centre[1]) * 180 / Math.PI + 360) % 360;
    let previous = null;
    RUN.forEach(([ground, facing, tile], pulse) => {
        assert.equal(ground, pulse === 0 ? M.beamFirstIndex(bearing(spin)) : previous, `ground ${pulse}`);
        assert.equal(facing, M.turnBeam(ground, M.beamNearestIndex(bearing(tile))), `facing ${pulse}`);
        previous = facing;
    });
});

test('spawn facing fits the recorded respawn tiles and the entry arrival', () => {
    const M = model(), origin = [2082, 6372];
    // rsprox 100/550/555/1750/1751/1754/788/3285: 310 of 311 respawns; one exception (234/03285 t17619) was north where this gives north-west.
    assert.equal(M.spawnFacing([2078, 6380], origin).name, 'NORTH_WEST');
    assert.equal(M.spawnFacing([2078, 6381], origin).name, 'NORTH_WEST');
    assert.equal(M.spawnFacing([2079, 6380], origin).name, 'NORTH');
    assert.equal(M.spawnFacing([2076, 6378], origin).name, 'NORTH_WEST');
    assert.equal(M.spawnFacing([2072, 6364], origin).name, 'SOUTH_WEST');
    assert.equal(M.spawnFacing([2071, 6368], origin).name, 'WEST');
});

test('sector follows the line between the straight and the diagonal sectors', () => {
    const M = model(), centre = [2081, 6372];
    assert.equal(M.sector([2080, 6377], centre), 0);
    assert.equal(M.sector([2076, 6378], centre), 7);
    assert.equal(M.sector([2078, 6379], centre), 0); // live: north (boundary 3/7 < 0.45)
    assert.equal(M.sector([2078, 6378], centre), 7);
    assert.equal(M.sector([2086, 6374], centre), 2);
    assert.equal(M.sector([2072, 6368], centre), 6);
    assert.equal(M.sector([2075, 6369], centre), 5);
    assert.equal(M.sector([2072, 6364], centre), 5);
    assert.equal(M.sector([2081, 6372], centre), 0);
    // Four along and eight out is straight on live, on every side recorded; three and six is not.
    assert.deepEqual([[-4, 8], [4, 8], [-4, -8], [-8, 4], [8, 4], [8, -4]].map(([x, y]) => M.sector([2081 + x, 6372 + y], centre)), [0, 0, 4, 6, 2, 2]);
    assert.deepEqual([[-3, 6], [3, 6], [6, -3], [-6, -3]].map(([x, y]) => M.sector([2081 + x, 6372 + y], centre)), [7, 1, 3, 5]);
});
