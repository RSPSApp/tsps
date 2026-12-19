// node --test tests/tool-leprechaun-spawns.test.cjs (data only, no build needed)
// Tool Leprechauns stand still on one tile each in live OSRS. Normal-world RSProx recordings
// (revisions 223-243) add these 24 on the tiles below; the imported rows stood 1-13 tiles off
// (#8163, docs/npc-spawns.md "Tool Leprechauns").
const assert = require('node:assert/strict');
const { test } = require('node:test');
const SPAWNS = require('../data/definitions/npc-spawns.json');

// [id, was, now, example recording]
const MOVED = [
  [12109, [3087, 3352], [3088, 3357], '243/921377'],
  [0, [2941, 3432], [2934, 3442], '243/930088'],
  [0, [2485, 3178], [2487, 3183], '243/923990'],
  [0, [3008, 3370], [3005, 3370], '243/930093'],
  [0, [3182, 3354], [3181, 3353], '243/930077'],
  [0, [3064, 3255], [3060, 3263], '243/930100'],
  [0, [2815, 3467], [2815, 3466], '243/930067'],
  [0, [2596, 3860], [2595, 3859], '243/930081'],
  [0, [3232, 3455], [3229, 3455], '243/930097'],
  [0, [3222, 3316], [3233, 3317], '243/930080'],
  [0, [3454, 3468], [3451, 3477], '243/930054'],
  [0, [2439, 3414], [2438, 3419], '243/930100'],
  [0, [2478, 3444], [2475, 3449], '243/930100'],
  [0, [2663, 3521], [2672, 3521], '243/930100'],
  [0, [2573, 3108], [2571, 3106], '243/930047'],
  [0, [3196, 3228], [3189, 3234], '243/930090'],
  [0, [2939, 3219], [2940, 3225], '243/920588'],
  [0, [3792, 2840], [3797, 2838], '231/03032'],
  [0, [3596, 3524], [3597, 3522], '243/930067'],
  [0, [2863, 3432], [2856, 3435], '243/930080'],
  [0, [2619, 3221], [2613, 3226], '243/930091'],
  [0, [2773, 3211], [2769, 3214], '243/920725'],
  [0, [2797, 3104], [2800, 3103], '243/923864'],
  [0, [2671, 3368], [2672, 3381], '243/930098'],
];

const leprechauns = SPAWNS.filter(row => row.name === 'Tool Leprechaun' && row.level === 0);
const at = ([x, y]) => leprechauns.filter(row => row.x === x && row.y === y);

test('each recorded Tool Leprechaun stands on its recorded tile, once, standing still', () => {
  for (const [id, , now, rec] of MOVED) {
    const rows = at(now);
    assert.equal(rows.length, 1, `one Tool Leprechaun at ${now} (rsprox ${rec})`);
    assert.equal(rows[0].id, id, `the row at ${now} is id ${id}`);
    assert.equal(rows[0].wanderRadius, 0, `the row at ${now} stands still`);
  }
});

test('no Tool Leprechaun is left on the old imported tiles', () => {
  for (const [, was] of MOVED) assert.equal(at(was).length, 0, `nothing left at ${was}`);
});

// Live adds the Varlamore leprechauns as farming_tools_leprechaun_varlamore (12765), not the generic id.
const VARLAMORE = [[1593, 3099, '243/920585'], [1448, 3355, '243/922950'], [1364, 2943, '242/930056'],
  [1683, 2971, '243/923749'], [1369, 3318, '242/900262']];

test('the five Varlamore Tool Leprechauns use their own id 12765', () => {
  for (const [x, y, rec] of VARLAMORE) {
    const rows = at([x, y]);
    assert.equal(rows.length, 1, `one Tool Leprechaun at ${x},${y} (rsprox ${rec})`);
    assert.equal(rows[0].id, 12765, `the row at ${x},${y} is farming_tools_leprechaun_varlamore`);
  }
});
