const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const { applyCorrections, generate, readTable } = require('../scripts/import-shortest-path.cjs');
const allInput = require('../scripts/shortest-path-corrections.json');
// The Dorgeshuun doors' quest corrections (the Arandar gate's, which clear one, have their own test).
const input = { ...allInput, corrections: allInput.corrections.filter((c) => 'quest' in c && c.id !== 3944) };
const clone = (value) => JSON.parse(JSON.stringify(value));
function rows() {
  return { transports: input.corrections.map((c) => [c.from, c.to, c.menu, c.id, null, null, null, null, null, 1]) };
}

test('tracked city corrections preserve every field except the quest requirement', () => {
  const data = rows();
  const expected = clone(data);
  expected.transports.forEach((row, index) => { row[6] = input.corrections[index].quest; });
  applyCorrections(data, input);
  assert.deepEqual(data, expected);
});

test('missing and ambiguous source rows fail before changing any row', () => {
  for (const change of [
    (data) => data.transports.pop(),
    (data) => data.transports.push(clone(data.transports[1])),
    (data) => { data.transports[1][1][0]++; },
    (data) => { data.transports[1][2] = 'Open Gate'; },
    (data) => { data.transports[1][3] = 6920; },
  ]) {
    const data = clone(rows());
    change(data);
    const before = clone(data);
    assert.throws(() => applyCorrections(data, input), /exactly one match/);
    assert.deepEqual(data, before);
  }
});

test('stale quest requirements and repeated corrections fail without partial application', () => {
  const data = clone(rows());
  data.transports[1][6] = 'Another quest';
  const before = clone(data);
  assert.throws(() => applyCorrections(data, input), /Stale/);
  assert.deepEqual(data, before);
  const duplicate = clone(input);
  duplicate.corrections.push(clone(duplicate.corrections[0]));
  const fresh = rows();
  assert.throws(() => applyCorrections(fresh, duplicate), /Duplicate/);
  assert.deepEqual(fresh, rows());
});

test('malformed schema and selectors are rejected', () => {
  const changes = [
    (i) => { i.version = 2; },
    (i) => { i.extra = true; },
    (i) => { i.corrections = []; },
    (i) => { delete i.corrections[0].expectedQuest; },
    (i) => { i.corrections[0].extra = true; },
    (i) => { i.corrections[0].table = 'unknown'; },
    (i) => { i.corrections[0].from = [3317, 9602]; },
    (i) => { i.corrections[0].to = [2747.5, 5374, 0]; },
    (i) => { i.corrections[0].menu = ''; },
    (i) => { i.corrections[0].id = '6919'; },
    (i) => { i.corrections[0].expectedQuest = false; },
    (i) => { i.corrections[0].quest = null; },
    (i) => { i.corrections[0].quest = ' '; },
    (i) => { i.corrections[0].expectedQuest = i.corrections[0].quest; },
  ];
  for (const change of changes) {
    const bad = clone(input);
    change(bad);
    assert.throws(() => applyCorrections(rows(), bad), /Malformed/);
  }
});

test('immutable source references reject moving branches before reading source', () => {
  for (const ref of ['main', 'HEAD', '65314c0', '--all', '']) {
    assert.throws(() => generate('unused', ref), /full immutable commit SHA/);
  }
});

// The Grand Exchange tunnel's (the Waterfall door's duration is checked with its varp).
const durationInput = { ...allInput, corrections: allInput.corrections.filter((c) => 'ticks' in c && c.id !== 2002) };
function durationRows() {
  return { agility_shortcuts: durationInput.corrections.map((c) =>
    [c.from, c.to, c.menu, c.id, '21 Agility', null, null, null, null, 7]) };
}

test('GE duration corrections change only the two matched costs', () => {
  const data = durationRows();
  const expected = clone(data);
  for (const row of expected.agility_shortcuts) row[9] = 4;
  applyCorrections(data, durationInput);
  assert.deepEqual(data, expected);
});

test('duration corrections reject stale, missing, ambiguous and invalid inputs atomically', () => {
  for (const mutate of [
    (data) => { data.agility_shortcuts[1][9] = 6; },
    (data) => data.agility_shortcuts.pop(),
    (data) => data.agility_shortcuts.push(clone(data.agility_shortcuts[1])),
  ]) {
    const data = durationRows();
    mutate(data);
    const before = clone(data);
    assert.throws(() => applyCorrections(data, durationInput), /Stale|exactly one match/);
    assert.deepEqual(data, before);
  }
  for (const field of ['ticks', 'expectedTicks']) {
    for (const value of [null, 0, -1, 1.5, '4']) {
      const invalid = clone(durationInput);
      invalid.corrections[1][field] = value;
      const data = durationRows();
      assert.throws(() => applyCorrections(data, invalid), /Malformed/);
      assert.deepEqual(data, durationRows());
    }
  }
  for (const mutation of [
    (c) => { c.ticks = c.expectedTicks; },
    (c) => { c.quest = 'A quest'; },
    (c) => { delete c.expectedTicks; },
  ]) {
    const invalid = clone(durationInput);
    mutation(invalid.corrections[1]);
    assert.throws(() => applyCorrections(durationRows(), invalid), /Malformed/);
  }
});

test('travel plans through a closed door that blocks its whole tile (a diagonal door), opening it from the tile before', () => {
  const { planTravel } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const LOC = 0x100, BLOCK_WALK = 0x200000;
  // A one-tile corridor at x=158, y=120..160, with a closed diagonal door on (158, 140).
  const getFlag = (x, y) => (x !== 158 || y < 120 || y > 160 ? BLOCK_WALK : y === 140 ? LOC : 0);
  const door = { type: 'map-door', menu: 'Open Door', id: 1535, object: { x: 158, y: 140, z: 0 } };
  const plan = (doorAt) => planTravel({
    from: { x: 158, y: 152, z: 0 }, to: { x: 158, y: 125, z: 0 }, goalReach: 0,
    getFlag, transportsAt: () => [], doorAt,
  });
  const route = plan((x, y) => (x === 158 && y === 140 ? door : null));
  assert.ok(route, 'a route through the door');
  const crossing = route.steps.find((step) => step.via);
  assert.deepEqual([crossing.x, crossing.y], [158, 140]);
  assert.deepEqual(crossing.via.from, [158, 141, 0]);
  assert.equal(crossing.via.id, 1535);
  // No door there: the blocked tile stays blocked.
  assert.equal(plan(() => null), null);
});

test('the production planner charges four ticks for both generated GE crossings', () => {
  const { planTravel, indexTransports, key, BLOCKED } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const generated = require('../plugins/agent/data/transports.json');
  const byOrigin = indexTransports(generated);
  for (const correction of durationInput.corrections) {
    const [x, y, z] = correction.from;
    const [tx, ty, tz] = correction.to;
    const route = planTravel({
      from: { x, y, z }, to: { x: tx, y: ty, z: tz }, goalReach: 0,
      getFlag: () => BLOCKED,
      transportsAt: (x, y, z) => byOrigin.get(key(x, y, z)) ?? [],
      usable: (transport) => transport.id === correction.id,
    });
    assert.ok(route);
    assert.equal(route.cost, 4);
    assert.equal(route.steps.length, 2);
    assert.equal(route.steps[1].via.id, correction.id);
  }
});

// The gangplanks and ferries; the Falador jump downs, moved rows of another table, have their own test below.
const moveInput = { ...allInput, corrections: allInput.corrections.filter((c) => 'newFrom' in c && c.table !== 'agility_shortcuts') };
const gangplanks = moveInput.corrections.filter((c) => c.table === 'transports');
const ferries = moveInput.corrections.filter((c) => c.table === 'ships');
function moveRows() {
  return {
    transports: gangplanks.map((c) => [c.from, c.to, c.menu, c.id, null, null, null, null, null, 3]),
    ships: ferries.map((c) => [c.from, c.to, c.menu, c.id, null, 'COINS=30', null, null, null, 6, c.menu.split(' ')[0]]),
  };
}
const rowOf = (data, correction) => data[correction.table][(correction.table === 'ships' ? ferries : gangplanks).indexOf(correction)];

test('move corrections replace only the origin and destination of the matched rows', () => {
  const data = moveRows();
  const expected = clone(data);
  for (const c of moveInput.corrections) {
    rowOf(expected, c)[0] = c.newFrom;
    rowOf(expected, c)[1] = c.newTo;
  }
  applyCorrections(data, moveInput);
  assert.deepEqual(data, expected);
});

test('move corrections reject missing, ambiguous, already moved and invalid inputs atomically', () => {
  for (const mutate of [
    (data) => data.transports.pop(),
    (data) => data.transports.push(clone(data.transports[1])),
    (data) => { data.transports[1][3]++; },
  ]) {
    const data = moveRows();
    mutate(data);
    const before = clone(data);
    assert.throws(() => applyCorrections(data, moveInput), /exactly one match/);
    assert.deepEqual(data, before);
  }
  const caughtUp = moveRows();
  const c = moveInput.corrections[1];
  caughtUp.transports.push([c.newFrom, c.newTo, c.menu, c.id, null, null, null, null, null, 3]);
  const before = clone(caughtUp);
  assert.throws(() => applyCorrections(caughtUp, moveInput), /Stale/);
  assert.deepEqual(caughtUp, before);
  for (const mutation of [
    (c) => { c.newTo = c.to; c.newFrom = c.from; },
    (c) => { c.newFrom = [2683, 3266]; },
    (c) => { c.newTo = null; },
    (c) => { delete c.newTo; },
    (c) => { c.quest = 'A quest'; },
    (c) => { c.table = 'unknown'; },
  ]) {
    const invalid = clone(moveInput);
    mutation(invalid.corrections[1]);
    assert.throws(() => applyCorrections(moveRows(), invalid), /Malformed/);
  }
  const duplicate = clone(moveInput);
  duplicate.corrections.push(clone(duplicate.corrections[0]));
  assert.throws(() => applyCorrections(moveRows(), duplicate), /Duplicate/);
});

test('the Falador jump downs end two tiles out from where the player stands (rsprox 349, 4001)', () => {
  const rows = require('../plugins/agent/data/transports.json').transports.agility_shortcuts.filter((row) => [17051, 17052].includes(row[3]) && row[2] === 'Jump Wall');
  assert.deepEqual(rows.map((row) => [row[0], row[1], row[3]]), [
    [[3033, 3389, 1], [3033, 3391, 0], 17051],
    [[3032, 3389, 1], [3032, 3387, 0], 17052],
  ]);
});

test('the production planner crosses the East Ardougne gangplanks from their map tiles', () => {
  const { planTravel, indexTransports, key, BLOCKED } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const generated = require('../plugins/agent/data/transports.json');
  const byOrigin = indexTransports(generated);
  for (const correction of gangplanks.filter((c) => c.menu === 'Cross Gangplank')) {
    const stays = key(...correction.from) === key(...correction.newFrom); // only where it leads was wrong
    assert.equal((byOrigin.get(key(...correction.from)) ?? []).filter((t) => t.id === correction.id).length, stays ? 1 : 0);
    const [x, y, z] = correction.newFrom;
    const [tx, ty, tz] = correction.newTo;
    const route = planTravel({
      from: { x, y, z }, to: { x: tx, y: ty, z: tz }, goalReach: 0,
      getFlag: () => BLOCKED,
      transportsAt: (x, y, z) => byOrigin.get(key(x, y, z)) ?? [],
      usable: (transport) => transport.id === correction.id,
    });
    assert.ok(route);
    assert.equal(route.steps[1].via.id, correction.id);
  }
});

test('the gangplank at Port Phasmatys leads to the deck, not to the hold under it', () => {
  // rsprox 378: Cross on 11209 at (3710, 3496, 0) teleports from (3709, 3496, 0) to (3712, 3496, 1). In the hold no way leads back to the dock.
  const rows = require('../plugins/agent/data/transports.json').transports.transports.filter((row) => [11209, 11210].includes(row[3]));
  assert.deepEqual(rows.map((row) => row.slice(0, 2)), [[[3709, 3496, 0], [3712, 3496, 1]], [[3712, 3496, 1], [3709, 3496, 0]]]);
});

test('a moved row owns its tiles, takes a quest correction too, and two moves may not share a target', () => {
  const data = moveRows();
  const own = clone(moveInput);
  applyCorrections(data, own);
  data.transports[0][0][1]++;
  assert.deepEqual(own.corrections[0].newFrom, moveInput.corrections[0].newFrom);

  const c = moveInput.corrections[0];
  const both = { ...moveInput, corrections: [clone(c), { table: c.table, from: c.from, to: c.to, menu: c.menu, id: c.id, expectedQuest: null, quest: 'A quest' }] };
  const row = moveRows();
  applyCorrections(row, both);
  assert.deepEqual(row.transports[0].slice(0, 2), [c.newFrom, c.newTo]);
  assert.equal(row.transports[0][6], 'A quest');

  const shared = clone(moveInput);
  shared.corrections[1].newFrom = c.newFrom;
  shared.corrections[1].newTo = c.newTo;
  shared.corrections[1].id = c.id;
  const rows = moveRows();
  rows.transports[1][3] = c.id;
  const before = clone(rows);
  assert.throws(() => applyCorrections(rows, shared), /Duplicate/);
  assert.deepEqual(rows, before);
});

test("Captain Barnaby's East Ardougne rows start and end at the dock end of the ship's gangplank", () => {
  const generated = require('../plugins/agent/data/transports.json');
  const dock = gangplanks.find((c) => c.newFrom[2] === 0).newFrom;
  const ardougne = generated.transports.ships.filter((row) => row[2].endsWith('Captain Barnaby')
    && (row[2].startsWith('Ardougne') || row[3] === 9250));
  assert.equal(ardougne.length, 4);
  for (const row of ardougne) assert.deepEqual(row[2].startsWith('Ardougne') ? row[1] : row[0], dock);
});

test('teleport rows: destination, needs and Wilderness level read by header; no-destination rows, spell options and a name on two books skipped', () => {
  const { readTeleports, format } = require('../scripts/import-shortest-path.cjs');
  const tsv = [
    '# A comment line',
    '# Destination\tItems\tSkills\tQuests\tDuration\tDisplay info\tWilderness level\tVarbits\tVarPlayers',
    '3213 3424 0\tAIR_RUNE=3&&FIRE_RUNE=1&&LAW_RUNE=1\t25 Magic\t\t4\tVarrock Teleport\t20\t4070=0\t',
    '3165 3479 0\tAIR_RUNE=3&&FIRE_RUNE=1&&LAW_RUNE=1\t25 Magic\t\t4\tVarrock Teleport: Grand Exchange\t20\t4070=0;4480=1\t',
    '1858 7051 0\tAIR_RUNE=1\t40 Magic\t\t4\tTeleport to House (Inside)\t20\t4070=0;4744=1\t',
    '2797 2798 1\tLAW_RUNE=2\t64 Magic\tRecipe for Disaster - King Awowogei\t4\tApe Atoll Teleport\t20\t4070=0\t',
    '2771 9102 0\tLAW_RUNE=2\t90 Magic\tMonkey Madness I\t4\tApe Atoll Teleport\t20\t4070=3\t',
    '3221 3218 0\tLAW_RUNE=1&&SOUL_RUNE=1\t34 Magic\t\t4\tRespawn Teleport: Lumbridge\t20\t4070=3\t',
    '2971 3338 0\tLAW_RUNE=1&&SOUL_RUNE=1\t34 Magic\t\t4\tRespawn Teleport: Falador\t20\t4070=3\t',
    '1 1 0\tLAW_RUNE=1&&SOUL_RUNE=1\t34 Magic\t\t4\tRespawn Teleport: Nowhere yet\t20\t4070=3\t',
    'not a tile\t\t\t\t4\tBroken\t20\t\t',
    '3222 3218 0\t\t\t\t\t\t\t\t',
  ].join('\n');
  const skipped = [];
  const rows = readTeleports(tsv, 'spells', skipped);
  // TELEPORT_COLUMNS order: to, skills, items, quests, varbits, varps, ticks, info, wilderness.
  assert.deepEqual(rows, [
    [[3213, 3424, 0], '25 Magic', 'AIR_RUNE=3&&FIRE_RUNE=1&&LAW_RUNE=1', null, '4070=0', null, 4, 'Varrock Teleport', 20],
    [[2797, 2798, 1], '64 Magic', 'LAW_RUNE=2', 'Recipe for Disaster - King Awowogei', '4070=0', null, 4, 'Ape Atoll Teleport', 20],
    // One spell that lands at the player's respawn point: a row for each, asked for by its varbit.
    [[3221, 3218, 0], '34 Magic', 'LAW_RUNE=1&&SOUL_RUNE=1', null, '4070=3;668=0;3910=0;621=0;10528=0;12310=0;9805=0', null, 4, 'Respawn Teleport', 20],
    [[2971, 3338, 0], '34 Magic', 'LAW_RUNE=1&&SOUL_RUNE=1', null, '4070=3;668=1', null, 4, 'Respawn Teleport', 20],
  ]);
  assert.equal(skipped.length, 6);
  assert.equal(skipped.filter((line) => /spell option/.test(line)).length, 3, 'a respawn point with no known varbit too');
  assert.equal(skipped.filter((line) => /another spellbook/.test(line)).length, 1);
  assert.throws(() => readTeleports('3213 3424 0\tx', 'spells', []), /no "# Destination" header/);
  const text = format({ a: 1, transports: { t: [[1]] }, teleportColumns: ['to'], teleports: { spells: rows } });
  assert.deepEqual(JSON.parse(text).teleports.spells, rows);
  assert.match(text, /\n {6}\[\[3213,3424,0\]/, 'one row a line');
});

const itemInput = { ...allInput, corrections: allInput.corrections.filter((c) => c.items?.startsWith('SHANTAY_PASS')) };
function itemRows() {
  return { transports: itemInput.corrections.map((c) => [c.from, c.to, c.menu, c.id, null, c.expectedItems, null, null, null, 2]) };
}

test('item corrections: every desert-bound Shantay pass gate takes the pass or the elite Desert Diary, as Gate.ShantayPass does', () => {
  assert.equal(itemInput.corrections.length, 6, 'the main gate and both Ruins of Unkah gates, two lanes each');
  const data = itemRows();
  const expected = clone(data);
  for (const row of expected.transports) row[5] = 'SHANTAY_PASS=1|UNLOCK_DESERT_ELITE=1';
  applyCorrections(data, itemInput, { SHANTAY_PASS: [1854] });
  assert.deepEqual(data, expected);
  for (const mutate of [
    (d) => { d.transports[2][5] = 'SHANTAY_PASS=1|UNLOCK_DESERT_ELITE=1'; },
    (d) => d.transports.pop(),
  ]) {
    const stale = itemRows();
    mutate(stale);
    const before = clone(stale);
    assert.throws(() => applyCorrections(stale, itemInput), /Stale|exactly one match/);
    assert.deepEqual(stale, before);
  }
  for (const mutation of [(c) => { c.items = c.expectedItems; }, (c) => { c.items = ''; }, (c) => { delete c.expectedItems; }, (c) => { c.quest = 'A quest'; }]) {
    const invalid = clone(itemInput);
    mutation(invalid.corrections[0]);
    assert.throws(() => applyCorrections(itemRows(), invalid), /Malformed/);
  }
  // With the source's groups, a misspelt group or a missing quantity is refused before any row changes.
  for (const items of ['SHANTAY_PAS=1', 'SHANTAY_PASS', 'SHANTAY_PASS=1|UNLOCK_DESERT_ELITE', 'WORN_SHANTAY_PAS=1', 'WORN_=1', 'WORN_1854']) {
    const invalid = clone(itemInput);
    invalid.corrections[0].items = items;
    const data = itemRows();
    assert.throws(() => applyCorrections(data, invalid, { SHANTAY_PASS: [1854] }), /unknown item requirement/);
    assert.deepEqual(data, itemRows());
  }
  // An item may be asked for worn, by id or by group.
  for (const items of ['WORN_1854=1', 'WORN_SHANTAY_PASS=1']) {
    const worn = clone(itemInput);
    worn.corrections[0].items = items;
    const data = itemRows();
    applyCorrections(data, worn, { SHANTAY_PASS: [1854] });
    assert.ok(data.transports.some((row) => row[5] === items), items);
  }
});

test("varbit corrections: Edgeville Monastery's ladders up are only for members of the order (varbit 4907)", () => {
  const { indexTransports, unmetRequirements, key } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const varbitInput = { ...allInput, corrections: allInput.corrections.filter((c) => c.varbits === '4907=1') };
  const ladders = () => ({ transports: varbitInput.corrections.map((c) => [c.from, c.to, c.menu, c.id, '31 Prayer', null, null, null, null, 2]) });
  assert.equal(varbitInput.corrections.length, 8, 'both ladders, from their four sides');
  const data = ladders();
  applyCorrections(data, varbitInput);
  assert.deepEqual(data.transports, ladders().transports.map((row) => row.with(7, '4907=1')));
  for (const varbits of ['', '4907', 'monastery_enter=1', '4907=1;']) {
    const invalid = clone(varbitInput);
    invalid.corrections[0].varbits = varbits;
    assert.throws(() => applyCorrections(ladders(), invalid), /Malformed/);
  }
  const byOrigin = indexTransports(require('../plugins/agent/data/transports.json'));
  const player = (joined) => ({ level: () => 31, count: () => 0, unlocked: () => false, questComplete: () => true, varbit: (id) => (id === 4907 ? joined : 0), varp: () => 0 });
  for (const c of varbitInput.corrections) {
    const ladder = byOrigin.get(key(...c.from)).find((t) => t.id === c.id);
    assert.deepEqual(unmetRequirements(ladder, {}, player(0)), ['varbit 4907=1 (is 0)']);
    assert.deepEqual(unmetRequirements(ladder, {}, player(1)), []);
  }
});

test('an added row goes in once with its needs; one the source has by now, a repeat or a malformed one changes nothing', () => {
  const addInput = { ...allInput, corrections: allInput.corrections.filter((c) => c.added?.info && c.menu.startsWith('Talk-to ')) };
  const [veos, regulus] = addInput.corrections;
  const data = { ships: [] };
  applyCorrections(data, addInput);
  assert.deepEqual(data, {
    ships: [[veos.from, veos.to, 'Talk-to Veos', 8630, null, null, null, '4897=0;12296<12', null, 6, 'Port Piscarilius']],
    transports: [[regulus.from, regulus.to, 'Talk-to Regulus Cento', 12884, null, null, 'Children of the Sun', '9652>0;9652<3', null, 6, 'Civitas illa Fortis']],
  });
  const before = clone(data);
  assert.throws(() => applyCorrections(data, addInput), /Stale/);
  assert.deepEqual(data, before);
  assert.throws(() => applyCorrections({}, { ...addInput, corrections: [veos, clone(veos)] }), /Duplicate/);
  for (const mutate of [
    (c) => { c.added.varbits = '4897'; },
    (c) => { c.added.skills = '50 Magik'; },
    (c) => { c.added.skills = 'Magic'; },
    (c) => { c.added.level = '50 Magic'; },
    (c) => { delete c.added.ticks; },
    (c) => { c.added = null; },
    (c) => { c.quest = 'A quest'; },
    (c) => { c.table = 'unknown'; },
  ]) {
    const invalid = clone(addInput);
    mutate(invalid.corrections[1]);
    const rows = {};
    assert.throws(() => applyCorrections(rows, invalid), /Malformed/);
    assert.deepEqual(rows, {});
  }
  const jump = { ...clone(veos), added: { skills: '75 Agility', ticks: 2 } };
  const jumped = {};
  applyCorrections(jumped, { ...addInput, corrections: [jump] });
  assert.deepEqual(jumped.ships, [[veos.from, veos.to, 'Talk-to Veos', 8630, '75 Agility', null, null, null, null, 2]]);
  const needsGroup = { ...addInput, corrections: [{ ...clone(veos), added: { items: 'NO_SUCH_GROUP=1', ticks: 1 } }] };
  assert.throws(() => applyCorrections({}, needsGroup, { COINS: [995] }), /unknown item requirement/);
});

test("an added row may ask for a stage of a quest by its varp (the gate on Braindeath Island, varp 600)", () => {
  const gate = (varps) => ({ version: 1, corrections: [{ table: "transports", from: [1, 1, 0], to: [1, 2, 0], menu: "Open Gate", id: 10172, added: { varps, ticks: 4 } }] });
  const data = { transports: [] };
  applyCorrections(data, gate("600>7"));
  assert.equal(data.transports[0].includes("600>7"), true);
  assert.throws(() => applyCorrections({ transports: [] }, gate("600 > seven")), /Malformed/);
});

const removeInput = { version: 1, corrections: [{ table: 'transports', from: [1, 1, 0], to: [2, 2, 0], menu: 'Talk-to Shantay', id: 4642, removed: 'an arrest' }] };
const removeRows = () => ({ transports: [[[1, 1, 0], [2, 2, 0], 'Talk-to Shantay', 4642, null, null, null, null, 4], [[1, 1, 0], [3, 3, 0], 'Open Door', 9]] });

test('a way the source states twice, once for each set of needs, goes whole when the correction says how many rows it has', () => {
  const twice = () => ({ transports: [[[1, 1, 0], [2, 2, 0], 'Open Gate', 7, null, 'KEY=1'], [[1, 1, 0], [2, 2, 0], 'Open Gate', 7, '80 Thieving'], [[3, 3, 0], [4, 4, 0], 'Open Gate', 7]] });
  const row = { table: 'transports', from: [1, 1, 0], to: [2, 2, 0], menu: 'Open Gate', id: 7, removed: 'refused' };
  const transports = twice();
  applyCorrections(transports, { version: 1, corrections: [{ ...row, rows: 2 }] });
  assert.deepEqual(transports, { transports: [[[3, 3, 0], [4, 4, 0], 'Open Gate', 7]] });
  for (const wrong of [row, { ...row, rows: 3 }]) assert.throws(() => applyCorrections(twice(), { version: 1, corrections: [wrong] }), /found 2/);
  for (const rows of [0, 1, '2']) assert.throws(() => applyCorrections(twice(), { version: 1, corrections: [{ ...row, rows }] }), /Malformed/);
});

test('a removed row goes, and only it; one the source has dropped, a repeat or one without a reason changes nothing', () => {
  const data = removeRows();
  applyCorrections(data, removeInput);
  assert.deepEqual(data, { transports: [removeRows().transports[1]] });
  assert.throws(() => applyCorrections(data, removeInput), /exactly one match/);
  const [row] = removeInput.corrections;
  for (const [input, error] of [
    [{ ...removeInput, corrections: [row, row] }, /Duplicate/],
    [{ ...removeInput, corrections: [{ ...row, removed: ' ' }] }, /Malformed/],
    [{ ...removeInput, corrections: [{ ...row, removed: true }] }, /Malformed/],
    [{ ...removeInput, corrections: [{ ...row, ticks: 3 }] }, /Malformed/],
    [{ ...removeInput, corrections: [{ ...row, table: 'nope' }] }, /Malformed/],
  ]) {
    const rows = removeRows();
    assert.throws(() => applyCorrections(rows, input), error);
    assert.deepEqual(rows, removeRows());
  }
});

test("a menu correction names the option the game's object has; a stale, repeated or malformed one changes nothing", () => {
  const rows = () => ({ agility_shortcuts: [[[1, 1, 0], [1, 5, 0], 'Swim-to Tree', 9, '78 Agility'], [[1, 1, 0], [1, 5, 0], 'Grapple Tree', 9, '53 Agility']] });
  const row = { table: 'agility_shortcuts', from: [1, 1, 0], to: [1, 5, 0], menu: 'Swim-to Tree', id: 9, newMenu: 'Grapple Tree' };
  const data = rows();
  applyCorrections(data, { version: 1, corrections: [row] });
  assert.deepEqual(data.agility_shortcuts.map((r) => r.slice(2)), [['Grapple Tree', 9, '78 Agility'], ['Grapple Tree', 9, '53 Agility']]);
  for (const [corrections, error] of [
    [[{ ...row, menu: 'Climb Tree' }], /exactly one match/],
    [[row, row], /Duplicate/],
    [[{ ...row, newMenu: ' ' }], /Malformed/],
    [[{ ...row, newMenu: row.menu }], /Malformed/],
    [[{ ...row, ticks: 3 }], /Malformed/],
  ]) {
    const before = rows();
    assert.throws(() => applyCorrections(before, { version: 1, corrections }), error);
    assert.deepEqual(before, rows());
  }
});

test("Karamja's Strong Tree is crossed by its one option, Grapple, barehanded at 78 Agility too", () => {
  const { transports } = require('../plugins/agent/data/transports.json');
  const tree = transports.agility_shortcuts.filter((row) => row[3] === 17074);
  assert.deepEqual([...new Set(tree.map((row) => row[2]))], ['Grapple Strong Tree']);
  assert.equal(tree.filter((row) => row[4] === '78 Agility').length, 2);
});

test("no trip is planned through Shantay's arrest, which ends in a locked cell in Port Sarim", () => {
  const { transports } = require('../plugins/agent/data/transports.json');
  assert.deepEqual(Object.values(transports).flat().filter((row) => row[2] === 'Talk-to Shantay'), []);
});

test('the generated gates refuse a player with 5 coins and no pass, pass one with a pass or the elite Desert Diary, and are free coming back', () => {
  const { indexTransports, unmetRequirements, key } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const generated = require('../plugins/agent/data/transports.json');
  const byOrigin = indexTransports(generated);
  const pass = generated.itemGroups.SHANTAY_PASS ?? [];
  assert.ok(pass.length, 'the pass item group');
  const player = (held, diaries = []) => ({ level: () => 99, count: (ids) => ids.reduce((sum, id) => sum + (held[id] ?? 0), 0), unlocked: (name) => diaries.includes(name),
    questComplete: () => true, varbit: () => 0, varp: () => 0 });
  for (const correction of itemInput.corrections) {
    const gate = (byOrigin.get(key(...correction.from)) ?? []).find((t) => t.id === correction.id && t.menu === correction.menu);
    assert.ok(gate, 'the corrected row is indexed');
    assert.deepEqual(unmetRequirements(gate, generated.itemGroups, player({ 995: 5 })), ['items SHANTAY_PASS=1|UNLOCK_DESERT_ELITE=1']);
    assert.deepEqual(unmetRequirements(gate, generated.itemGroups, player({ [pass[0]]: 1 })), []);
    assert.deepEqual(unmetRequirements(gate, generated.itemGroups, player({}, ['DESERT_ELITE'])), []);
    // The same gate's way back out of the desert needs nothing.
    const back = (byOrigin.get(key(...correction.to)) ?? []).filter((t) => t.id === correction.id && t.menu === correction.menu);
    assert.ok(back.length, 'a way back from the desert side');
    for (const row of back) assert.deepEqual(unmetRequirements(row, generated.itemGroups, player({})), []);
  }
});

test('sdk planTravel through Shantay Pass: refused with 5 coins, planned with a pass or the elite Desert Diary (its complete varbit)', async (t) => {
  const { scenario } = require('./helpers/scenario.cjs');
  const desert = [3304, 3105, 0], north = [3304, 3123, 0];
  const plan = async (setup) => {
    const bot = await scenario(t, { at: north, ...setup });
    return bot.sdk.client.queries.planTravel(...desert);
  };
  const coins = await plan({ inventory: [['Coins', 5]] });
  assert.equal(coins.result, 'needs-requirements', JSON.stringify(coins));
  assert.ok(coins.needs.some((n) => n.unmet.includes('items SHANTAY_PASS=1|UNLOCK_DESERT_ELITE=1')), JSON.stringify(coins.needs));
  assert.equal((await plan({ inventory: ['Shantay pass'] })).result, 'planned');
  assert.equal((await plan({ varbits: { 4486: 1 } })).result, 'planned', 'the elite Desert Diary lets a player through');
});

test('the holy barrier under Paterdomus, the way into Morytania on foot, asks for Priest in Peril', () => {
  // PriestInPeril.Quest.js handleHolyBarrier turns everyone else back.
  const { transports } = require('../plugins/agent/data/transports.json');
  const barrier = transports.transports.filter((row) => row[3] === 3443);
  assert.deepEqual(barrier.map((row) => [row[0], row[1], row[6]]), [[[3440, 9887, 0], [3423, 3485, 0], 'Priest in Peril']]);
});

test("Meiyerditch's two reward doors open only after Darkness of Hallowvale (varbit 2573)", () => {
  // Ghetto.DarknessOfHallowvale.js: the west door is on the map only, so without a row of its own it was planned through as any door is.
  const { transports } = require('../plugins/agent/data/transports.json');
  const doors = transports.transports.filter((row) => row[3] === 18057);
  assert.deepEqual(doors.map((row) => [row[0], row[1], row[7]]).sort(), [
    [[3594, 3218, 0], [3594, 3219, 0], '2573=320'], [[3594, 3219, 0], [3594, 3218, 0], '2573=320'],
    [[3625, 3223, 0], [3625, 3224, 0], '2573=320'], [[3625, 3224, 0], [3625, 3223, 0], '2573=320'],
  ]);
});

test("the two dead trees before the Kendal's cave (Mountain Daughter) are cut through with an axe, both ways", () => {
  // MountainDaughter.Quest.js chopPassageTree (rsprox 105827, 923175): the last swing steps the player across the stump.
  const { transports } = require('../plugins/agent/data/transports.json');
  const trees = transports.transports.filter((row) => row[3] === 5904);
  assert.deepEqual(trees.map((row) => [row[0], row[1], row[5]]).sort(), [
    [[2801, 3703, 0], [2803, 3703, 0], 'AXE=1'], [[2803, 3703, 0], [2801, 3703, 0], 'AXE=1'],
    [[2806, 3703, 0], [2808, 3703, 0], 'AXE=1'], [[2808, 3703, 0], [2806, 3703, 0], 'AXE=1'],
  ]);
});

test("Neypotzli: every way between its caverns is one the game has, with the stage it asks for (Perilous Moons)", () => {
  // Shortest Path e547a85a has them; the pinned source is older. PerilousMoons.Quest.js ENTRANCES is what a click does.
  const { transports } = require('../plugins/agent/data/transports.json');
  const inside = ([x, y]) => x >= 1344 && x <= 1535 && y >= 9599 - 64 && y <= 9727;
  const rows = transports.transports.filter((r) => inside(r[0]) && inside(r[1]) && /^(?:Pass-through Entrance|Quick-escape Stairs)$/.test(r[2]));
  const quest = fs.readFileSync(path.join(__dirname, '../plugins/quests/quests/PerilousMoons.Quest.js'), 'utf8');
  const lands = new Set([...quest.matchAll(/\{ x: (1[345]\d\d), y: (9[567]\d\d), z: ([01]) \}/g)].map((m) => m.slice(1).join()));
  const entrances = rows.filter((r) => /^Pass/.test(r[2]));
  assert.ok(entrances.length >= 55, String(entrances.length));
  const off = entrances.filter((r) => ![...lands].some((l) => { const [x, y, z] = l.split(',').map(Number); return Math.max(Math.abs(x - r[1][0]), Math.abs(y - r[1][1])) <= 1 && z === r[1][2]; }));
  assert.deepEqual(off, [], 'lands somewhere the quest does not put a player');
  const varbits = transports.transports.find((r) => String(r[0]) === '1439,9599,1' && String(r[1]) === '1440,9615,1');
  assert.ok(varbits && varbits.includes('9819>6'), 'in, once Jessamine lets one through');
  assert.ok(transports.transports.find((r) => String(r[0]) === '1457,9649,1' && String(r[1]) === '1481,9669,0')?.includes('9819>9'));
  assert.ok(transports.transports.find((r) => String(r[0]) === '1481,9669,0' && String(r[1]) === '1457,9649,1'));
  assert.ok(!rows.some((r) => /Statue/.test(r[2])), 'a fight is no way through');
});

test('a gate that opens partway through its quest asks for that stage, not for the whole quest (Cam Torum, Perilous Moons)', () => {
  const input = { ...allInput, corrections: allInput.corrections.filter((c) => 'stage' in c && c.expectedQuest === 'Perilous Moons') };
  assert.equal(input.corrections.length, 4, 'both halves of the gate, in and out');
  const rows = () => ({ transports: input.corrections.map((c) => [c.from, c.to, c.menu, c.id, null, null, c.expectedQuest, null, null, 3]) });
  const data = rows();
  applyCorrections(data, input);
  assert.deepEqual(data.transports, input.corrections.map((c) => [c.from, c.to, c.menu, c.id, null, null, null, '9819>4', null, 3]));
  const [row] = input.corrections;
  for (const [bad, error] of [
    [[{ ...row, expectedQuest: 'Another quest' }], /Stale/],
    [[{ ...row, stage: 'later' }], /Malformed/],
    [[{ ...row, expectedQuest: null }], /Malformed/],
    [[row, row], /Duplicate/],
  ]) {
    const before = rows();
    assert.throws(() => applyCorrections(before, { ...input, corrections: bad }), error);
    assert.deepEqual(before, rows());
  }
  const needed = rows();
  needed.transports[0][7] = '1=1';
  assert.throws(() => applyCorrections(needed, input), /Stale/, 'a varbit the source has by now is not written over');
  // PerilousMoons.Quest.js: the way in opens at STAGE_CITY_OPEN, and the way out asks for nothing.
  const quest = fs.readFileSync(path.join(__dirname, '../plugins/quests/quests/PerilousMoons.Quest.js'), 'utf8');
  assert.match(quest, /const STAGE_CITY_OPEN = 5;/);
  assert.match(quest, /function handleSurfaceEntrance\(player\) \{\s+if \(stageOf\(player\) < STAGE_CITY_OPEN\)/);
  const { transports } = require('../plugins/agent/data/transports.json');
  const gate = transports.transports.filter((r) => r[3] === 51375 && [String(r[0]), String(r[1])].some((at) => /^143[56],3128,0$/.test(at)));
  assert.deepEqual(gate.map((r) => [r[6], r[7]]), Array(4).fill([null, '9819>4']));
});

test("Ivandis's tomb opens with its boards broken, during In Aid of the Myreque, and lets anyone out (12770, 12771)", () => {
  const stages = allInput.corrections.filter((c) => c.expectedQuest === 'In Aid of the Myreque');
  assert.deepEqual(stages.map((c) => [c.id, c.stage]), [[12770, '1983=1'], [12771, '1983=1']]);
  const { transports } = require('../plugins/agent/data/transports.json');
  const ways = transports.transports.filter((r) => [12770, 12771].includes(r[3]) && [r[0], r[1]].some((at) => String(at) === '3491,9876,0'));
  assert.deepEqual(ways.map((r) => [String(r[0]), String(r[1]), r[6], r[7]]).sort(), [
    ['3483,9832,0', '3491,9876,0', null, '1983=1'],
    ['3491,9876,0', '3483,9832,0', null, '1983=1'],
  ]);
  // Rod.InAidOfTheMyreque.js breaks the boards (varbit 1983) on the player's way to the rod; loc-teleports.json asks nothing at the way out.
  const rod = fs.readFileSync(path.join(__dirname, '../plugins/quests/inaid/Rod.InAidOfTheMyreque.js'), 'utf8');
  assert.match(rod, /state\.set\(p, VARBIT\.TOMB_BOARDS, 1\)/);
  const { locs } = require('../plugins/world/data/loc-teleports.json');
  const out = locs.find((r) => r.id === 12771 && r.x === 3491 && r.y === 9877);
  assert.deepEqual([out.to, out.requires], [[3483, 9832, 0], undefined]);
});

test("varp corrections: the plants round the Kharazi Jungle are hacked through from the start of Legends' Quest (varp 139)", () => {
  // Jungle.LegendsQuest.js canNavigate: begun, with Radimus' notes; Wiki (Kharazi Jungle): "you only have to talk to Radimus Erkle and receive Radimus notes".
  const varpInput = { ...allInput, corrections: allInput.corrections.filter((c) => 'varps' in c && 'rows' in c) };
  const [bush, tree] = varpInput.corrections;
  assert.deepEqual([bush.menu, tree.menu, bush.rows, tree.rows], ['Chop-down Jungle Bush', 'Chop-down Jungle tree', 46, 7]);
  const plants = () => ({ transports: [
    ...varpInput.corrections.flatMap((c) => Array.from({ length: c.rows }, (_, n) => [[n, 0, 0], [n, 2, 0], c.menu, 1, null, 'AXE=1&MACHETE=1', null, null, c.expectedVarps, 2])),
    [[1, 1, 0], [2, 1, 0], 'Climb Vine', 26877, null, null, null, null, '139>49', 2],
  ] });
  const data = plants();
  applyCorrections(data, varpInput);
  assert.deepEqual(data.transports, plants().transports.map((row) => (row[2] === 'Climb Vine' ? row : row.with(8, '139>0'))));
  for (const [change, error] of [
    [(d) => d.transports.shift(), /found 45/],
    [(d) => { d.transports[0][8] = '139>0'; }, /Stale/],
  ]) {
    const stale = plants();
    change(stale);
    const before = clone(stale);
    assert.throws(() => applyCorrections(stale, varpInput), error);
    assert.deepEqual(stale, before);
  }
  for (const change of [(c) => { c.varps = '139'; }, (c) => { c.rows = 0; }, (c) => { c.varps = c.expectedVarps; }, (c) => { c.from = [1, 1, 0]; }, (c) => { c.menu = ''; }]) {
    const invalid = clone(varpInput);
    change(invalid.corrections[0]);
    assert.throws(() => applyCorrections(plants(), invalid), /Malformed/);
  }
  assert.throws(() => applyCorrections(plants(), { ...varpInput, corrections: [bush, bush] }), /Duplicate/);
  const { transports } = require('../plugins/agent/data/transports.json');
  const generated = transports.transports.filter((row) => /^Chop-down Jungle (Bush|tree)$/.test(row[2]));
  assert.equal(generated.length, 53);
  assert.ok(generated.every((row) => row[8] === '139>0'));
});

test('the ways the newer source adds are planned both ways: the steps of the Ruins of Ullek, the pyramid of Jaldraocht and the Kharazi Jungle', async (t) => {
  const { scenario } = require('./helpers/scenario.cjs');
  const plan = async (from, to, setup = {}) => {
    const bot = await scenario(t, { at: from, ...setup });
    return (await bot.sdk.client.queries.planTravel(...to)).result;
  };
  const ruins = [3416, 2806, 0], desert = [3419, 2802, 0];
  assert.deepEqual([await plan(ruins, desert), await plan(desert, ruins)], ['planned', 'planned'], 'the ruins');
  const jungle = { inventory: ['Rune axe', 'Machete'], varps: { 139: 1 } };
  for (const x of [2795, 2820, 2864, 2932]) {
    const north = [x, 2944, 0], south = [x, 2932, 0];
    assert.deepEqual([x, await plan(north, south, jungle), await plan(south, north, jungle)], [x, 'planned', 'planned']);
  }
});

test('ways of the newer source that the game refuses are not planned, and the Temple of Ikov is left and entered by its real stairs', async (t) => {
  const { scenario } = require('./helpers/scenario.cjs');
  const walk = async (from, to, setup = {}) => {
    const bot = await scenario(t, { at: from, ...setup });
    const planned = (await bot.sdk.client.queries.planTravel(...to)).result;
    const { result } = await bot.run(async (sdk) => {
      const walked = await sdk.client.actions.walkTo(to[0], to[1], 0, { z: to[2], timeoutTicks: 40 });
      const me = sdk.client.read.getPlayer();
      return { ok: walked.success === true, at: [me.x, me.y, me.z ?? me.plane] };
    }, { maxTicks: 60 });
    return { planned, ...result };
  };
  const top = [2649, 9808, 0], landing = [2649, 9805, 0], bottom = [2641, 9764, 0], unlit = [2641, 9741, 0];
  for (const [name, from, to] of [
    ['Ikov, down without a light', top, unlit],
    ['Ikov, up from the tile nobody lands on', unlit, landing],
    ['the crash site cavern before Monkey Madness II', [2026, 5611, 0], [2128, 5647, 0]],
    ["the Smoky cave past Breive's warning", [2412, 3060, 0], [2404, 9415, 0]],
  ]) assert.notEqual((await walk(from, to)).planned, 'planned', name);
  assert.deepEqual(await walk(top, bottom, { inventory: ['Lit candle'] }), { planned: 'planned', ok: true, at: bottom }, 'down with a light');
  assert.deepEqual(await walk(bottom, landing), { planned: 'planned', ok: true, at: landing }, 'and back up');
});

test('no way the corrections take out is planned, and a way that waits for its quest is planned from the stage that opens it', async (t) => {
  const { scenario } = require('./helpers/scenario.cjs');
  const { corrections } = require('../scripts/shortest-path-corrections.json');
  const { PluginManager } = require('../dist/plugins/PluginManager');
  const planned = async (bot, { from, to, menu, id }) => {
    const { legs = [] } = await bot.sdk.client.queries.planTravel(...to);
    return legs.some((leg) => leg.kind === 'transport' && leg.transport.menu === menu && leg.transport.id === id
      && String(leg.transport.from) === String(from) && String(leg.transport.to) === String(to));
  };
  const crosses = async (row) => planned(await scenario(t, { at: row.from }), row);
  // One of each object: its other rows are the same way from the next tile.
  const refused = [...new Map(corrections.filter((row) => /every quest finished/.test(row.removed)).map((row) => [row.id, row])).values()];
  assert.ok(refused.length > 40);
  const wrong = [];
  for (const row of refused) if (await crosses(row)) wrong.push(`${row.menu} ${row.id}`);
  assert.deepEqual(wrong, []);
  // Each opens partway through its quest, at the first stage the game itself lets through, and stays open after it. Lassar's
  // rope is counted in its chapter's own value (8 once the player has been down, 6 with the rope only tied), which is sent at login.
  const login = (bot, state) => {
    if (state) bot.player.setAttribute('desert-treasure-ii:lassar', state);
    PluginManager.emitPlayerLogin({ player: bot.player, username: bot.player.getUsername() });
  };
  const ropeTied = { rope: true, ropeTied: true };
  for (const { quest, menu, id, from, to, shut, open, before = null, during = null } of [
    { quest: 'Cabin Fever', menu: 'Cross Gangplank', id: 11209, from: [[3709, 3496, 0]], to: [3712, 3496, 1], shut: 0, open: 1 },
    { quest: 'Death on the Isle', menu: 'Enter Cellar entrance', id: 55047, from: [[1450, 2938, 0], [1450, 2939, 0]], to: [1446, 9338, 0], shut: 15, open: 16 },
    { quest: "Olaf's Quest", menu: 'Exit Cave', id: 23158, from: [[2690, 10124, 0]], to: [2726, 3731, 0], shut: 60, open: 70 },
    { quest: 'Desert Treasure II - The Fallen Empire', menu: 'Climb-up Rope', id: 48198, from: [[2587, 6435, 0]], to: [2922, 5826, 0], shut: 7, open: 7,
      before: ropeTied, during: { ...ropeTied, entered: true } },
  ]) for (const at of from) {
    const way = { from: at, to, menu, id };
    const bot = (stage, state) => scenario(t, { at, quests: { [quest]: stage } }).then((made) => { login(made, state); return made; });
    assert.equal(await planned(await bot(shut, before), way), false, `${quest}: not before stage ${open}`);
    const playing = await bot(open, during);
    assert.equal(await planned(playing, way), true, `${quest}: from stage ${open}`);
    const { result } = await playing.run(async (sdk) => {
      const walked = await sdk.client.actions.walkTo(to[0], to[1], 0, { z: to[2], timeoutTicks: 40 });
      const me = sdk.client.read.getPlayer();
      return { ok: walked.success === true, at: [me.x, me.y, me.z ?? me.plane] };
    }, { maxTicks: 60 });
    assert.deepEqual(result, { ok: true, at: to }, `${quest}: and it is walked`);
    assert.equal(await planned(await bot('complete', null), way), true, `${quest}: after it`);
  }
});

const varpInput = { ...allInput, corrections: allInput.corrections.filter((c) => 'varps' in c && c.id === 2002) };
function varpRows() {
  return { transports: varpInput.corrections.map((c) => [c.from, c.to, c.menu, c.id, null, null, null, null, null, 1]) };
}

test('varp corrections set only the matched row\'s varps (the Waterfall door into the raised room)', () => {
  assert.equal(varpInput.corrections.length, 1);
  const data = varpRows();
  const expected = clone(data);
  expected.transports[0][8] = '65>7';
  applyCorrections(data, varpInput);
  assert.deepEqual(data, expected);
  // The crossing fades out, walks through the door and teleports: 5 ticks in the generated table, not the source's 1.
  const { indexTransports, key } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const row = (indexTransports(require('../plugins/agent/data/transports.json')).get(key(2566, 9901, 0)) ?? [])
    .find((t) => t.id === 2002);
  assert.deepEqual([row.to, row.varps, row.ticks], [[2604, 9901, 0], '65>7', 5]);
});

test('the Waterfall dungeon\'s locked door asks for its key from either side, the raised room\'s exit does not', () => {
  // WaterfallQuest openBaxtorianDoor: "The door is locked." without item 298, at any stage.
  const { indexTransports, key } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const rows = indexTransports(require('../plugins/agent/data/transports.json'));
  const items = (x, y) => (rows.get(key(x, y, 0)) ?? []).find((t) => t.id === 2002).items ?? null;
  assert.deepEqual([items(2568, 9893), items(2568, 9894), items(2566, 9901), items(2604, 9901)],
    ['298=1', '298=1', '298=1', null]);
});

test('varp corrections reject stale, malformed and mixed inputs', () => {
  const stale = varpRows();
  stale.transports[0][8] = '65=8';
  assert.throws(() => applyCorrections(stale, varpInput), /Stale/);
  for (const value of [null, '', '65', '65>', 'x>7', '65>7;', 65]) {
    const invalid = clone(varpInput);
    invalid.corrections[0].varps = value;
    assert.throws(() => applyCorrections(varpRows(), invalid), /Malformed/);
  }
  for (const mutation of [
    (c) => { c.varps = c.expectedVarps = '65>7'; },
    (c) => { c.quest = 'Waterfall Quest'; },
    (c) => { delete c.expectedVarps; },
  ]) {
    const invalid = clone(varpInput);
    mutation(invalid.corrections[0]);
    assert.throws(() => applyCorrections(varpRows(), invalid), /Malformed/);
  }
});

test('the production planner climbs Keep Le Faye to its top floor and back down with the added stairs', () => {
  const { planTravel, indexTransports, key } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const generated = require('../plugins/agent/data/transports.json');
  const byOrigin = indexTransports(generated);
  const plan = (from, to) => planTravel({
    from, to, goalReach: 0,
    getFlag: () => 0,
    transportsAt: (x, y, z) => (byOrigin.get(key(x, y, z)) ?? []).filter((t) => t.id === 15645 || t.id === 15648),
    usable: () => true,
  });
  const up = plan({ x: 2778, y: 3401, z: 0 }, { x: 2769, y: 3401, z: 2 });
  assert.ok(up, 'no route up');
  assert.deepEqual(up.steps.filter((s) => s.via).map((s) => [s.via.id, s.via.menu]),
    [[15645, 'Climb-up Staircase'], [15645, 'Climb-up Staircase']]);
  const down = plan({ x: 2769, y: 3401, z: 2 }, { x: 2778, y: 3401, z: 0 });
  assert.ok(down, 'no route down');
  assert.deepEqual(down.steps.filter((s) => s.via).map((s) => s.via.id), [15648, 15648]);
  // Live climbs down from the tile the stairs up land on.
  assert.deepEqual((byOrigin.get(key(2769, 3401, 2)) ?? []).filter((t) => t.id === 15648).map((t) => t.to), [[2769, 3397, 1]]);
});

test('the Underground Pass cells: each gate opens into its own cell, and the ledge is one crossing', () => {
  const { indexTransports, key } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const byOrigin = indexTransports(require('../plugins/agent/data/transports.json'));
  const from = (x, y, id) => (byOrigin.get(key(x, y, 0)) ?? []).filter((t) => t.id === id).map((t) => [t.to[0], t.to[1]]);
  for (const x of [2381, 2384, 2387, 2390, 2393]) {
    assert.deepEqual(from(x, 9655, 3266), [[x, 9654]], `south cell ${x}: the corridor side of its gate`);
    assert.deepEqual(from(x, 9654, 3266), [[x, 9655]]);
    assert.deepEqual(from(x, 9656, 3266), [[x, 9657]], `north cell ${x}: the corridor side of its gate`);
    assert.deepEqual(from(x, 9657, 3266), [[x, 9656]]);
  }
  assert.deepEqual(from(2375, 9644, 3238), [[2374, 9638]]);
  assert.deepEqual(from(2374, 9638, 3238), [[2375, 9644]]);
  assert.deepEqual(from(2373, 9644, 3238), [], 'not from the rat pit');
  assert.deepEqual(from(2373, 9640, 3238), []);
});

// Maze.UndergroundPass.js blocks pipes 35941 and 35942 from any side ("The pipe is blocked and can't be used."), so
// both of the Shortest Path source's maze pipe rows are removed. A failed rope swing drops the player at
// 2485,9649 in the subcavern; its way out (five rockslides 3309, then the Pile of rocks 3265 row from 2444,9651,
// landing at 2482,9715 by the swamp in Upper.UndergroundPass.js and underground-pass-upper.test.cjs) is missing from
// the Shortest Path source, so the corrections add it.
test('the Underground Pass maze pipe has no row, and the rope-swing subcavern has its way out', () => {
  const { indexTransports, key } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const byOrigin = indexTransports(require('../plugins/agent/data/transports.json'));
  const from = (x, y, id) => (byOrigin.get(key(x, y, 0)) ?? []).filter((t) => t.id === id).map((t) => [t.to[0], t.to[1]]);
  assert.deepEqual(from(2419, 9644, 35941), [], 'not from the south end');
  assert.deepEqual(from(2420, 9650, 35941), [], 'not from the north end');
  // East to west, the order the way out takes them; each crossing works both ways.
  for (const [[ex, ey], [wx, wy]] of [
    [[2480, 9629], [2478, 9629]], [[2468, 9646], [2466, 9646]], [[2457, 9633], [2455, 9633]],
    [[2456, 9647], [2454, 9647]], [[2449, 9650], [2447, 9650]],
  ]) {
    assert.deepEqual(from(ex, ey, 3309), [[wx, wy]]);
    assert.deepEqual(from(wx, wy, 3309), [[ex, ey]]);
  }
  const pile = (byOrigin.get(key(2444, 9651, 0)) ?? []).filter((t) => t.id === 3265);
  assert.deepEqual(pile.map((t) => [t.menu, t.to]), [['Climb Pile of rocks', [2482, 9715, 0]]]);
});

// The Arandar pass's Huge Gate (3944) lets the player through from Regicide stage 13 ("The guards recognise Lord
// Iorwerth's seal and let you pass.", Isafdar.Regicide.js passArandarGate), when Lord Iorwerth hands over his sealed
// message (Wiki: Regicide); the Shortest Path source's rows require the whole quest, so travel_to answered
// needs-requirements until stage 15. Two corrections a row: the quest cleared, varp 328 (the quest's) above 12.
const gateInput = { ...allInput, corrections: allInput.corrections.filter((c) => c.id === 3944) };

test('a row takes one correction of each kind: the Arandar gate trades its quest for a stage', () => {
  assert.equal(gateInput.corrections.length, 4);
  const data = { transports: [
    [[2386, 3333, 0], [2386, 3335, 0], 'Enter Huge Gate', 3944, null, null, 'Regicide', null, null, 2],
    [[2386, 3335, 0], [2386, 3333, 0], 'Enter Huge Gate', 3944, null, null, 'Regicide', null, null, 2],
  ] };
  applyCorrections(data, gateInput);
  for (const row of data.transports) {
    assert.equal(row[6], null);
    assert.equal(row[8], '328>12');
  }
  // Still one of each kind per row, and clearing needs a value to clear.
  const twice = clone(gateInput);
  twice.corrections.push(clone(twice.corrections[0]));
  assert.throws(() => applyCorrections({ transports: [
    [[2386, 3333, 0], [2386, 3335, 0], 'Enter Huge Gate', 3944, null, null, 'Regicide', null, null, 2],
    [[2386, 3335, 0], [2386, 3333, 0], 'Enter Huge Gate', 3944, null, null, 'Regicide', null, null, 2],
  ] }, twice), /Duplicate/);
  const nothing = clone(gateInput);
  nothing.corrections = [{ ...nothing.corrections[0], expectedQuest: null }];
  assert.throws(() => applyCorrections({ transports: [
    [[2386, 3333, 0], [2386, 3335, 0], 'Enter Huge Gate', 3944, null, null, null, null, null, 2],
  ] }, nothing), /Malformed/);
  // Only the quest may be cleared (a null varp stays malformed: the varp test above).
});

test('the generated table lets travel_to through the Arandar gate from Regicide stage 13, not before', () => {
  const { indexTransports, key, unmetRequirements } = require('../plugins/agent/mcp/TravelRoutes.AgentMcp');
  const data = require('../plugins/agent/data/transports.json');
  const byOrigin = indexTransports(data);
  const gate = [[2386, 3333], [2386, 3335]].map(([x, y]) => (byOrigin.get(key(x, y, 0)) ?? []).find((t) => t.id === 3944));
  for (const t of gate) {
    assert.ok(t, 'both directions are in the table');
    assert.equal(t.quests ?? null, null);
    assert.equal(t.varps, '328>12');
  }
  const at = (stage) => ({ level: () => 99, count: () => 0, unlocked: () => false, questComplete: () => false,
    varbit: () => 0, varp: (id) => (id === 328 ? stage : 0) });
  for (const t of gate) {
    assert.deepEqual(unmetRequirements(t, data.itemGroups, at(12)), ['varp 328>12 (is 12)']);
    assert.deepEqual(unmetRequirements(t, data.itemGroups, at(13)), []);
    assert.deepEqual(unmetRequirements(t, data.itemGroups, at(15)), []);
  }
});

test('a stage or removal cannot share a row with a correction of a field it writes', () => {
  const selector = { table: 'transports', from: [1, 1, 0], to: [2, 2, 0], menu: 'Open Gate', id: 7 };
  const row = () => ({ transports: [[[1, 1, 0], [2, 2, 0], 'Open Gate', 7, null, null, 'A Quest', null, null, 2]] });
  const stage = { ...selector, expectedQuest: 'A Quest', stage: '123>4' };
  const quests = { ...selector, expectedQuest: 'A Quest', quest: 'Another Quest' };
  const varbits = { ...selector, expectedVarbits: null, varbits: '123=2' };
  const removed = { ...selector, removed: 'refused' };
  const move = { ...selector, newFrom: [1, 1, 1], newTo: [2, 2, 1] };
  for (const corrections of [
    [stage, quests], [quests, stage], [stage, varbits], [varbits, stage],
    [removed, quests], [quests, removed], [removed, stage], [move, removed], [removed, move],
  ]) {
    const data = row();
    assert.throws(() => applyCorrections(data, { version: 1, corrections }), /Duplicate/);
    assert.deepEqual(data, row());
  }
  // A menu-wide varp correction claims the varps of each row it matches too.
  const varpRow = () => ({ transports: [[[1, 1, 0], [2, 2, 0], 'Open Gate', 7, null, null, 'A Quest', null, '123=1', 2]] });
  const menuVarp = { table: 'transports', menu: 'Open Gate', rows: 1, expectedVarps: '123=1', varps: '123>4' };
  const rowVarp = { ...selector, expectedVarps: '123=1', varps: '123>4' };
  for (const corrections of [[menuVarp, rowVarp], [rowVarp, menuVarp]]) {
    const data = varpRow();
    assert.throws(() => applyCorrections(data, { version: 1, corrections }), /Duplicate/);
    assert.deepEqual(data, varpRow());
  }
});

test('a trip stated twice, paid and free, is corrected on the row with the expected varbits', () => {
  const kathy = { version: 1, corrections: allInput.corrections.filter((c) => c.menu === 'Travel Kathy Corkat') };
  assert.equal(kathy.corrections.length, 1);
  const [{ from, to, menu, id }] = kathy.corrections;
  const trips = () => ({ boats: [
    [from, to, menu, id, null, 'COINS=50', null, '2098<200', null, 10],
    [from, to, menu, id, null, null, null, '2098=200', null, 10],
  ] });
  const data = trips(), expected = trips();
  expected.boats[1][7] = '2098>199';
  applyCorrections(data, kathy);
  assert.deepEqual(data, expected);

  for (const [mutate, error] of [
    [(rows) => { rows.pop(); }, /exactly 2 matches; found 1/],
    [(rows) => { rows.push(clone(rows[1])); }, /exactly 2 matches; found 3/],
    [(rows) => { rows[1][7] = '2098>199'; }, /Stale/],
    [(rows) => { rows[0][7] = '2098=200'; }, /Stale/],
  ]) {
    const changed = trips();
    mutate(changed.boats);
    const before = clone(changed);
    assert.throws(() => applyCorrections(changed, kathy), error);
    assert.deepEqual(changed, before);
  }
  for (const rows of [null, 1, 1.5, '2']) {
    const bad = clone(kathy);
    bad.corrections[0].rows = rows;
    assert.throws(() => applyCorrections(trips(), bad), /Malformed/);
  }
});

test("no way leads through a player's own house: what is built in it is its owner's, and no map shows it", () => {
  const header = '# Origin\tDestination\tmenuOption menuTarget objectID\tDuration';
  const skipped = [];
  const table = [header, '2953 3224 0\t1858 7051 0\tHome Portal 15478\t4', '1858 7051 0\t1752 3566 0\tGlade Xeric\'s Talisman 33412\t4', '3097 3107 0\t3098 3107 0\tOpen Door 9398\t1'].join('\n');
  assert.deepEqual(readTable(table, 'teleportation_boxes', skipped).map((row) => row[2]), ['Open Door']);
  assert.equal(skipped.length, 2);
  const generated = require('../plugins/agent/data/transports.json');
  const inHouse = (row) => row.slice(0, 2).some((end) => end[0] === 1858 && end[1] === 7051);
  assert.deepEqual(Object.values(generated.transports).flat().filter(inHouse), []);
});
