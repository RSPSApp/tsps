// From server/: node --test tests/mine-npc-combat-sounds.test.cjs
//
// scripts/mine-npc-combat-sounds.mjs builds data/definitions/npc-combat-sounds.json from rsprox captures. A
// dark beast (4005) attacked and died in silence (issue 6915): npc-captured-animations.json has no class for
// its animations, so none of its attack or death ticks were counted, and its attack sound (389) mostly plays
// in the tick the player's hit lands on it, which the specificity test did not credit. These feed the miner
// transcript-format ticks shaped like the dark beast's in rsprox captures (local 1000730, local 1001309).
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { test } = require('node:test');

const script = path.resolve(__dirname, '../scripts/mine-npc-combat-sounds.mjs');

function mine(lines) {
  // The miner imports a .ts file: Node strips its types by default from 22.18, behind a flag before that.
  const flags = process.features.typescript ? ['--no-warnings'] : ['--no-warnings', '--experimental-strip-types'];
  const run = spawnSync(process.execPath, [...flags, script], { input: lines.join('\n') + '\n', encoding: 'utf8' });
  return { status: run.status, stderr: run.stderr, npcs: run.status === 0 ? JSON.parse(run.stdout).npcs : null };
}

const BEAST = '        [walk] npc=(index=26936, id=mourning_dark_beast (4005), coord=(3227, 12394, 0)), newcoord=(3226, 12393, 0), step=south-west';
const SEQ = (name, id) => `            [sequence] id=${name} (${id})`;
const HIT = '            [hit] id=16, value=4, limit=8';

/** One tick: its synths, then the dark beast's update in an NPC info packet. */
function tick(t, sounds, info) {
  return [
    `rec.txt:[${t}]`,
    ...sounds.map((s) => `rec.txt:    [synth_sound] id=${s}`),
    'rec.txt:    [npc_info_small_v5] ',
    `rec.txt:${BEAST}`,
    ...info.map((line) => `rec.txt:${line}`),
    // A player's hitsplat is no NPC's.
    'rec.txt:    [player_info] ',
    'rec.txt:        [run] player=(index=1, name=p, coord=(3213, 12409, 0)), newcoord=(3211, 12409, 0)',
    `rec.txt:${HIT}`,
  ];
}

function fight() {
  const lines = [];
  let t = 1;
  const attack = SEQ('dark_beast_update_attack', 2731);
  for (let i = 0; i < 15; i++) lines.push(...tick(t++, ['dark_beast_attack (389)'], [attack]));
  // The beast attacks in the tick the player's hit lands: both sounds, most of the 389s.
  for (let i = 0; i < 40; i++) lines.push(...tick(t++, ['dark_beast_attack (389)', 'dark_beast_hit (391)'], [attack, HIT]));
  for (let i = 0; i < 20; i++) lines.push(...tick(t++, ['dark_beast_hit (391)'], [SEQ('dark_beast_update_defend', 2732), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...tick(t++, ['390, delay=0'], [SEQ('dark_beast_update_death', 2733), HIT]));
  return lines;
}

test('an NPC with no captured animation classes gets its attack and death sounds from the animation names', () => {
  const { status, stderr, npcs } = mine(fight());
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['4005'], { hit: [[391, 0]], attack: [[389, 0]], death: [[390, 0]] });
});

test('a recorded delay is kept, and ticks with no NPC update count for no NPC', () => {
  const lines = fight().map((line) => line.replace('[synth_sound] id=390, delay=0', '[synth_sound] id=390, delay=20'));
  for (let t = 1000; t < 1003; t++) lines.push(`rec.txt:[${t}]`, 'rec.txt:    [synth_sound] id=dark_beast_hit (391)');
  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['4005'].death, [[390, 20]]);
  assert.deepEqual(npcs['4005'].hit, [[391, 0]]);
});

test("another player's hits and kills count for no NPC: their sounds go to that player", () => {
  const lines = fight();
  let t = 500;
  const OTHER = '            [hit] id=17, value=3, limit=8';
  // Someone else fights a dark beast nearby: their hitsplats (17) with no sound, and kills where the beast's
  // last hitsplat was theirs (the death tick itself has none).
  for (let i = 0; i < 60; i++) lines.push(...tick(t++, [], [SEQ('dark_beast_update_defend', 2732), OTHER]));
  for (let i = 0; i < 20; i++) {
    lines.push(...tick(t++, [], [OTHER]), ...tick(t++, [], [SEQ('dark_beast_update_death', 2733)]));
  }
  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['4005'], { hit: [[391, 0]], attack: [[389, 0]], death: [[390, 0]] });
});

test('a sound the server already sends is left out, a number in a comment or string beside "sound" is not', () => {
  // 4198: plugins/npcs/data/basilisk-knights.json lists it under a "sounds" key.
  // 500: only "1,500 coins" in The Writings on the Wall's dialogue (and 449 in a capture note in
  // Wilderness.Agility.js; its neighbour 451 is a real send, Mage Arena's death sound) sit near the word "sound".
  const lines = fight().map((line) => line.replace('dark_beast_hit (391)', '4198').replace('dark_beast_attack (389)', '500')
    .replace('[synth_sound] id=390, delay=0', '[synth_sound] id=449'));
  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['4005'], { attack: [[500, 0]], death: [[449, 0]] });
});

test('a sound only quest scenes play, or a boss plugin plays for one NPC, stays for the NPCs that make it', () => {
  // 410: the Watchtower cutscene's DRAGON_HIT (plugins/quests). 4020: Araxxor's Mirrorback (13671) hit, in
  // `HIT_SOUND = Object.freeze({ ..., mirrorback: Object.freeze([4020, 9]) })` over several lines.
  const beast = fight().map((line) => line.replace('dark_beast_hit (391)', '4020').replace('dark_beast_attack (389)', '410'));
  const mirrorback = beast.map((line) => line.replace('rec.txt:', 'rec2.txt:').replace('mourning_dark_beast (4005)', 'araxxor_mirrorback (13671)'));
  const { status, stderr, npcs } = mine([...beast, ...mirrorback]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['4005'], { hit: [[4020, 0]], attack: [[410, 0]], death: [[390, 0]] });
  assert.deepEqual(npcs['13671'], { attack: [[410, 0]], death: [[390, 0]] });
});

test("an animation's name wins over a captured block class", () => {
  // npc-captured-animations.json classes a dire wolf's (13812) dog_update_wolf_attack (6559) as a block.
  const wolf = (line) => line.replace('mourning_dark_beast (4005)', 'mag_direwolf (13812)')
    .replace('dark_beast_update_attack (2731)', 'dog_update_wolf_attack (6559)');
  const { status, stderr, npcs } = mine(fight().map(wolf));
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['13812'].attack, [[389, 0]]);
});

test('a name that only says block does not overrule a captured death', () => {
  // The scarab swarm (729) dies with scarab_parry (1946): npc-captured-animations.json has 23 death sightings.
  const scarab = (line) => line.replace('mourning_dark_beast (4005)', 'scarab_swarm (729)')
    .replace('dark_beast_update_death (2733)', 'scarab_parry (1946)');
  const { status, stderr, npcs } = mine(fight().map(scarab));
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['729'].death, [[390, 0]]);
});

test("a Slayer Cave variant no capture shows fighting sounds as the ordinary monster does", () => {
  // 415: the abyssal demon; 11239, the Wilderness Slayer Cave's, was only recorded walking past.
  const demon = fight().map((line) => line.replace('mourning_dark_beast (4005)', 'slayer_abyssal (415)'));
  const { status, stderr, npcs } = mine(demon);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['11239'], npcs['415']);
});

test('a rerun keeps every table entry: no entry is a sound the already-played scan would leave out', () => {
  // The audit of #6949 found 132 entries (giants' hit 451 after Kolodion's form named it as a death sound,
  // bloodvelds' 312 after Frank's petting, ...) that a rerun would have dropped for plugins added later.
  const flags = process.features.typescript ? ['--no-warnings'] : ['--no-warnings', '--experimental-strip-types'];
  const run = spawnSync(process.execPath, [...flags, script, '--check-table'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
});

test('RECORDED_SOUNDS restores Dharok (1673) attack 1319 when diluted by silent seasonal attacks, without injecting 1673 into other runs', () => {
  const lines = [];
  let t = 1;
  const dharok = (sounds, info) => [
    `rec.txt:[${t++}]`,
    ...sounds.map((s) => `rec.txt:    [synth_sound] id=${s}`),
    'rec.txt:    [npc_info_small_v5] ',
    'rec.txt:        [walk] npc=(index=10, id=barrows_dharok (1673), coord=(3554, 9716, 3)), newcoord=(3554, 9716, 3), step=south',
    ...info.map((line) => `rec.txt:${line}`),
  ];
  for (let i = 0; i < 15; i++) lines.push(...dharok(['1339, delay=0'], [SEQ('human_unarmedblock', 424), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...dharok(['1338, delay=0'], [SEQ('human_death', 836), HIT]));
  // Normal-world rev-243 attacks play 1319, but silent seasonal/non-normal attacks dilute 1319 below MIN_SHARE (12/52 = 23%).
  for (let i = 0; i < 12; i++) lines.push(...dharok(['1319, delay=0'], [SEQ('barrow_dharok_crush', 2067)]));
  for (let i = 0; i < 40; i++) lines.push(...dharok([], [SEQ('barrow_dharok_crush', 2067)]));

  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['1673'], { hit: [[1339, 0]], attack: [[1319, 0]], death: [[1338, 0]] });
  assert.deepEqual(Object.keys(npcs['1673']), ['hit', 'attack', 'death']);

  // A dark-beast-only run must not emit 1673 from RECORDED_SOUNDS.
  const beastRun = mine(fight());
  assert.equal(beastRun.status, 0, beastRun.stderr);
  assert.equal(beastRun.npcs['1673'], undefined);
});

test("SOUNDS_LIKE fills missing attack and death sounds on Warriors' Guild basement Cyclopes from 2140", () => {
  const lines = [];
  let t = 1;
  const cyclops = (id, index, sounds, info) => [
    `rec.txt:[${t++}]`,
    ...sounds.map((s) => `rec.txt:    [synth_sound] id=${s}`),
    'rec.txt:    [npc_info_small_v5] ',
    `rec.txt:        [walk] npc=(index=${index}, id=${id}, coord=(2912, 9968, 0)), newcoord=(2912, 9968, 0), step=south`,
    ...info.map((line) => `rec.txt:${line}`),
  ];
  // 2140 has hit (451), attack (448), death (450); 2138 is only observed taking hits (451).
  for (let i = 0; i < 15; i++) lines.push(...cyclops(2140, 20, ['451, delay=0'], [SEQ('giant_update_defend', 4651), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...cyclops(2140, 20, ['448, delay=0'], [SEQ('giant_update_attack', 4652)]));
  for (let i = 0; i < 15; i++) lines.push(...cyclops(2140, 20, ['450, delay=0'], [SEQ('giant_update_death', 4653), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...cyclops(2138, 21, ['451, delay=0'], [SEQ('giant_update_defend', 4651), HIT]));
  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['2140'], { hit: [[451, 0]], attack: [[448, 0]], death: [[450, 0]] });
  assert.deepEqual(npcs['2138'], { hit: [[451, 0]], attack: [[448, 0]], death: [[450, 0]] });
});

test('SCOPED_SOUNDS allows 397, 3717 and 696 on Slayer families while excluding Tstanon (3130) and Revenants (7935, 7932)', () => {
  const mk = (file, npcLabel, seqName, seqId, soundId) => {
    const lines = [];
    for (let t = 1; t <= 15; t++) {
      lines.push(
        `${file}:[${t}]`,
        `${file}:    [synth_sound] id=${soundId}, delay=0`,
        `${file}:    [npc_info_small_v5] `,
        `${file}:        [walk] npc=(index=30, id=${npcLabel}, coord=(3000, 3000, 0)), newcoord=(3000, 3000, 0), step=south`,
        `${file}:            [sequence] id=${seqName} (${seqId})`,
      );
    }
    return lines;
  };
  const { status, stderr, npcs } = mine([
    ...mk('gd.txt', 'greater_demon (2027)', 'demon_attack', 64, 397),
    ...mk('ts.txt', 'tstanon_karlak (3130)', 'demon_attack', 64, 397),
    ...mk('hh.txt', 'hellhound (105)', 'dog_update_small_dog_attack', 6562, 3717),
    ...mk('rhh.txt', 'revenant_hellhound (7935)', 'hellhound_attack', 6579, 3717),
    ...mk('pf.txt', 'pyrefiend (436)', 'pyrefiend_attack', 1582, 696),
    ...mk('rpf.txt', 'revenant_pyrefiend (7932)', 'pyrefiend_attack', 1582, 696),
  ]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['2027']?.attack, [[397, 0]]);
  assert.equal(npcs['3130']?.attack, undefined);
  assert.deepEqual(npcs['105']?.attack, [[3717, 0]]);
  assert.equal(npcs['7935']?.attack, undefined);
  assert.deepEqual(npcs['436']?.attack, [[696, 0]]);
  assert.equal(npcs['7932']?.attack, undefined);
});

test('RECORDED_SOUNDS runs before SOUNDS_LIKE for Fire Giants, Turoths, Greater Demons and Hellhounds (absent and partial variants) without leaking into unrelated runs', () => {
  const lines = [];
  let t = 1;
  const emit = (file, id, index, sounds, info) => [
    `${file}:[${t++}]`,
    ...sounds.map((s) => `${file}:    [synth_sound] id=${s}`),
    `${file}:    [npc_info_small_v5] `,
    `${file}:        [walk] npc=(index=${index}, id=${id}, coord=(3000, 3000, 0)), newcoord=(3000, 3000, 0), step=south`,
    ...info.map((line) => `${file}:${line}`),
  ];
  // Fire Giant 2078 mined hit + death (attack 447 via RECORDED_SOUNDS), copied to 2075-2077 via SOUNDS_LIKE.
  for (let i = 0; i < 15; i++) lines.push(...emit('fg.txt', 2078, 1, ['451, delay=0'], [SEQ('giant_defend', 4664), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('fg.txt', 2078, 1, ['450, delay=0'], [SEQ('giant_death', 4668), HIT]));
  // Turoth 429 mined hit only (attack 873 + death 874 via RECORDED_SOUNDS), copied to 427/428/430 via SOUNDS_LIKE.
  for (let i = 0; i < 15; i++) lines.push(...emit('tur.txt', 429, 2, ['875, delay=0'], [SEQ('turoth_defend', 1596), HIT]));
  // Greater Demon 7244 mined hit + death (attack 397 via RECORDED_SOUNDS), 7246 & 7871 hit only, 7872-7873 absent (all via SOUNDS_LIKE).
  for (let i = 0; i < 15; i++) lines.push(...emit('gd.txt', 7244, 3, ['399, delay=0'], [SEQ('demon_defend', 65), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('gd.txt', 7244, 3, ['398, delay=0'], [SEQ('demon_death', 67), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('gd2.txt', 7246, 4, ['399, delay=0'], [SEQ('demon_defend', 65), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('gd3.txt', 7871, 9, ['399, delay=0'], [SEQ('demon_defend', 65), HIT]));
  // Hellhounds 105 & 7256 mined hit + death (attack 3717 via RECORDED_SOUNDS), 104 & 135 hit only, 7877 absent (all via SOUNDS_LIKE).
  for (let i = 0; i < 15; i++) lines.push(...emit('hh.txt', 105, 5, ['3719, delay=0'], [SEQ('hellhound_defend', 6578), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('hh.txt', 105, 5, ['3718, delay=0'], [SEQ('hellhound_death', 6576), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('hh2.txt', 104, 6, ['3719, delay=0'], [SEQ('hellhound_defend', 6578), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('hh3.txt', 135, 7, ['3719, delay=0'], [SEQ('hellhound_defend', 6578), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('hh4.txt', 7256, 8, ['3719, delay=0'], [SEQ('hellhound_defend', 6578), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('hh4.txt', 7256, 8, ['3718, delay=0'], [SEQ('hellhound_death', 6576), HIT]));

  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  for (const id of [2075, 2076, 2077, 2078]) {
    assert.deepEqual(npcs[id], { hit: [[451, 0]], attack: [[447, 0]], death: [[450, 0]] }, `fire giant ${id}`);
  }
  for (const id of [427, 428, 429, 430]) {
    assert.deepEqual(npcs[id], { hit: [[875, 0]], attack: [[873, 0]], death: [[874, 0]] }, `turoth ${id}`);
  }
  // Partial hit-only variant 7871 still receives attack 397 and death 398 from 7244 via SOUNDS_LIKE.
  assert.deepEqual(npcs['7871'], { hit: [[399, 0]], attack: [[397, 0]], death: [[398, 0]] });
  for (const id of [7244, 7246, 7871, 7872, 7873]) {
    assert.deepEqual(npcs[id], { hit: [[399, 0]], attack: [[397, 0]], death: [[398, 0]] }, `greater demon ${id}`);
  }
  for (const id of [104, 105, 135, 7256, 7877]) {
    assert.deepEqual(npcs[id], { hit: [[3719, 0]], attack: [[3717, 0]], death: [[3718, 0]] }, `hellhound ${id}`);
  }

  // Absent families must not leak into an unrelated dark-beast-only run.
  const beastRun = mine(fight());
  assert.equal(beastRun.status, 0, beastRun.stderr);
  for (const id of [104, 105, 135, 427, 428, 429, 430, 2075, 2078, 7244, 7246, 7256, 7871, 7877]) {
    assert.equal(beastRun.npcs[id], undefined, `unrelated run must not include ${id}`);
  }
});

test('SCOPED_SOUNDS allows 272 on Aberrant Spectre (5) and 4085 on Wyrmling (13032) while excluding Thermonuclear Smoke Devil (499) and magic-capable Wyrms (8610, 8611)', () => {
  const mk = (file, npcLabel, seqName, seqId, soundId) => {
    const lines = [];
    for (let t = 1; t <= 15; t++) {
      lines.push(
        `${file}:[${t}]`,
        `${file}:    [synth_sound] id=${soundId}, delay=0`,
        `${file}:    [npc_info_small_v5] `,
        `${file}:        [walk] npc=(index=31, id=${npcLabel}, coord=(3000, 3000, 0)), newcoord=(3000, 3000, 0), step=south`,
        `${file}:            [sequence] id=${seqName} (${seqId})`,
      );
    }
    return lines;
  };
  const { status, stderr, npcs } = mine([
    ...mk('sp.txt', 'slayer_aberrant_spectre (5)', 'aberrant_spectre_attack', 1507, 272),
    ...mk('ts.txt', 'thermonuclear_smoke_devil (499)', 'lore_dust_devil_attack', 3847, 272),
    ...mk('wl.txt', 'wyrmling (13032)', 'wyrm_attack_melee', 8270, 4085),
    ...mk('w1.txt', 'wyrm (8610)', 'wyrm_attack_melee', 8270, 4085),
    ...mk('w2.txt', 'wyrm (8611)', 'wyrm_attack_melee', 8270, 4085),
  ]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs['5']?.attack, [[272, 0]]);
  assert.equal(npcs['499']?.attack, undefined);
  assert.deepEqual(npcs['13032']?.attack, [[4085, 0]]);
  assert.equal(npcs['8610']?.attack, undefined);
  assert.equal(npcs['8611']?.attack, undefined);
});

test('abyssal demons keep attack 276 and Dagannoth Rex 1075; the greater abyssal demon (7410), whose plugin plays 276, does not get it twice', () => {
  const fights = [[415, 'slayer_abyssal', 'abyssal_demon_attack', 1537, 276], [7410, 'superior_abyssal_demon', 'abyssal_demon_attack', 1537, 276],
    [2267, 'dagcave_melee_boss', 'dagannoth_king_attack', 2853, 1075]];
  const { status, stderr, npcs } = mine(fights.flatMap(([id, name, seq, seqId, sound]) => Array.from({ length: 15 }, (_, t) => [
    `${id}.txt:[${t + 1}]`,
    `${id}.txt:    [synth_sound] id=${sound}`,
    `${id}.txt:    [npc_info_small_v5] `,
    `${id}.txt:        [idle] npc=(index=31, id=${name} (${id}), coord=(3000, 3000, 0))`,
    `${id}.txt:            [sequence] id=${seq} (${seqId})`,
  ]).flat()));
  assert.equal(status, 0, stderr);
  assert.deepEqual([415, 11239, 2267].map((id) => npcs[id]?.attack), [[[276, 0]], [[276, 0]], [[1075, 0]]]);
  assert.equal(npcs[7410]?.attack, undefined);
});

test('SOUNDS_LIKE filters scoped sounds via !isKnown for Wyrms (8610, 8611) while populating Spectres, Black Demons, Lesser Demons, Dust Devils and Wyrmlings without leaking into unrelated runs', () => {
  const lines = [];
  let t = 1;
  const emit = (file, id, index, sounds, info) => [
    `${file}:[${t++}]`,
    ...sounds.map((s) => `${file}:    [synth_sound] id=${s}`),
    `${file}:    [npc_info_small_v5] `,
    `${file}:        [walk] npc=(index=${index}, id=${id}, coord=(3000, 3000, 0)), newcoord=(3000, 3000, 0), step=south`,
    ...info.map((line) => `${file}:${line}`),
  ];
  // Aberrant & Abhorrent Spectres: 2, 4, 5 mined hit + death (attack 272 via RECORDED_SOUNDS), 3/6/7/7402 via SOUNDS_LIKE.
  for (const [idx, id] of [[1, 2], [2, 4], [3, 5]]) {
    for (let i = 0; i < 15; i++) lines.push(...emit(`sp${id}.txt`, id, idx, ['275, delay=0'], [SEQ('spectre_defend', 1509), HIT]));
    for (let i = 0; i < 15; i++) lines.push(...emit(`sp${id}.txt`, id, idx, ['274, delay=0'], [SEQ('spectre_death', 1508), HIT]));
  }
  for (let i = 0; i < 15; i++) lines.push(...emit('sp3.txt', 3, 4, ['275, delay=0'], [SEQ('spectre_defend', 1509), HIT]));
  // Black Demon donor 2050 mined hit + attack (death 403 via RECORDED_SOUNDS), 12 variants via SOUNDS_LIKE.
  for (let i = 0; i < 15; i++) lines.push(...emit('bd.txt', 2050, 5, ['404, delay=0'], [SEQ('demon_defend', 65), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('bd.txt', 2050, 5, ['400, delay=0'], [SEQ('demon_attack', 64)]));
  // Lesser Demon donor 2005 mined full hit/attack/death, 5 variants via SOUNDS_LIKE.
  for (let i = 0; i < 15; i++) lines.push(...emit('ld.txt', 2005, 6, ['404, delay=0'], [SEQ('demon_defend', 65), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('ld.txt', 2005, 6, ['400, delay=0'], [SEQ('demon_attack', 64)]));
  for (let i = 0; i < 15; i++) lines.push(...emit('ld.txt', 2005, 6, ['403, delay=0'], [SEQ('demon_death', 67), HIT]));
  // Dust Devil donor 7249 mined full hit/attack/death, 423 & 11238 via SOUNDS_LIKE.
  for (let i = 0; i < 15; i++) lines.push(...emit('dd.txt', 7249, 7, ['416, delay=0'], [SEQ('dust_devil_defend', 1555), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('dd.txt', 7249, 7, ['414, delay=0'], [SEQ('dust_devil_attack', 1557)]));
  for (let i = 0; i < 15; i++) lines.push(...emit('dd.txt', 7249, 7, ['415, delay=0'], [SEQ('dust_devil_death', 1558), HIT]));
  // Wyrmling donor 13032 mined full hit/attack/death; Wyrmlings 13031/16296/16297 get all three, Wyrms 8610/8611 drop attack 4085.
  for (let i = 0; i < 15; i++) lines.push(...emit('wy.txt', 13032, 8, ['4084, delay=0'], [HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('wy.txt', 13032, 8, ['4085, delay=0'], [SEQ('wyrm_attack_melee', 8270)]));
  for (let i = 0; i < 15; i++) lines.push(...emit('wy.txt', 13032, 8, ['4105, delay=0'], [SEQ('wyrm_death', 8272), HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('wy2.txt', 13031, 9, ['4084, delay=0'], [HIT]));

  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  for (const id of [2, 3, 4, 5, 6, 7, 7402]) {
    assert.deepEqual(npcs[id], { hit: [[275, 0]], attack: [[272, 0]], death: [[274, 0]] }, `spectre ${id}`);
  }
  assert.equal(npcs['7279'], undefined, 'Deviant spectre 7279 must not inherit Aberrant Spectre sounds');
  assert.equal(npcs['7403'], undefined, 'Repugnant spectre 7403 must not inherit Aberrant Spectre sounds');
  for (const id of [240, 2048, 2049, 2050, 2051, 2052, 5874, 5875, 5876, 5877, 7242, 7243, 7876]) {
    assert.deepEqual(npcs[id], { hit: [[404, 0]], attack: [[400, 0]], death: [[403, 0]] }, `black demon ${id}`);
  }
  for (const id of [2005, 7247, 7248, 7865, 7866, 7867]) {
    assert.deepEqual(npcs[id], { hit: [[404, 0]], attack: [[400, 0]], death: [[403, 0]] }, `lesser demon ${id}`);
  }
  for (const id of [423, 7249, 11238]) {
    assert.deepEqual(npcs[id], { hit: [[416, 0]], attack: [[414, 0]], death: [[415, 0]] }, `dust devil ${id}`);
  }
  for (const id of [13031, 13032, 16296, 16297]) {
    assert.deepEqual(npcs[id], { hit: [[4084, 0]], attack: [[4085, 0]], death: [[4105, 0]] }, `wyrmling ${id}`);
  }
  for (const id of [8610, 8611, 10398, 10399, 12584, 12585]) {
    assert.deepEqual(npcs[id], { hit: [[4084, 0]], death: [[4105, 0]] }, `wyrm ${id} must inherit hit + death without scoped attack 4085`);
    assert.equal(npcs[id].attack, undefined, `wyrm ${id} attack must be filtered out`);
  }

  // Absent families must not leak into an unrelated dark-beast-only run.
  const beastRun = mine(fight());
  assert.equal(beastRun.status, 0, beastRun.stderr);
  for (const id of [2, 3, 5, 7402, 240, 2050, 5874, 7247, 7865, 423, 11238, 8610, 8611, 10398, 10399, 12584, 12585, 13031, 13032, 16296, 16297]) {
    assert.equal(beastRun.npcs[id], undefined, `unrelated run must not include ${id}`);
  }
});

test('maze key carriers require each recorded sound on its own event (#4745)', () => {
  const at = (id, t, sounds, info) => tick(t, sounds, info)
    .map(line => line.replace('mourning_dark_beast (4005)', `dragonslayer_maze (${id})`));
  const swing = SEQ('skeleton_update_attack_weapon', 5485);
  const result = mine([
    ...at(3975, 19164, ['3757'], [HIT]),
    ...at(3975, 19166, ['3755'], [SEQ('ghost_update_tendrill_attack', 5540)]),
    ...at(3975, 19169, ['3756'], [SEQ('ghost_update_tendrill_death', 5542)]),
    ...at(3972, 19202, ['2548', '2963, delay=20'], [swing]),
    ...at(3972, 19203, ['2549'], [SEQ('skeleton_update_defend', 5489)]),
    ...at(3972, 19204, ['779'], [HIT]),
    ...at(3972, 19233, ['777'], [SEQ('skeleton_update_death', 5491)]),
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(result.npcs[3975], { hit: [[3757, 0]], attack: [[3755, 0]], death: [[3756, 0]] });
  assert.deepEqual(result.npcs[3972], { hit: [[779, 0]], attack: [[2548, 0]], death: [[777, 0]] });
  const partial = mine([
    ...fight(),
    ...at(3972, 19202, ['2549'], [swing]),
    ...at(3972, 19204, ['779', '2548'], [HIT]),
    ...Array.from({ length: 15 }, (_, i) => at(3973, 19206 + i, ['2548'], [swing])).flat(),
  ]);
  assert.equal(partial.status, 0, partial.stderr);
  assert.deepEqual(partial.npcs[3972], { hit: [[779, 0]] });
  assert.equal(partial.npcs[3973], undefined);
  assert.equal(partial.npcs[3975], undefined);
});

test('RECORDED_SOUNDS preserves Wyrmling (13032) attack 4085 when scoped-out Wyrm 4085 ticks drop 13032 below MIN_SPECIFIC, without leaking 13032 into unrelated runs', () => {
  const lines = [];
  let t = 1;
  const emit = (file, id, index, sounds, info) => [
    `${file}:[${t++}]`,
    ...sounds.map((s) => `${file}:    [synth_sound] id=${s}`),
    `${file}:    [npc_info_small_v5] `,
    `${file}:        [walk] npc=(index=${index}, id=${id}, coord=(3000, 3000, 0)), newcoord=(3000, 3000, 0), step=south`,
    ...info.map((line) => `${file}:${line}`),
  ];
  // Wyrm 8611 plays 4085 on 60 attack ticks (scoped out by SCOPED_SOUNDS, but still counted in soundTicks.get(4085)).
  for (let i = 0; i < 60; i++) lines.push(...emit('wyrm.txt', 8611, 1, ['4085, delay=0'], [SEQ('wyrm_attack_melee', 8270)]));
  // Wyrmling 13032 plays 4085 on 15 attack ticks (15 / 75 = 20% < MIN_SPECIFIC 30%), plus hit 4084 and death 4105.
  for (let i = 0; i < 15; i++) lines.push(...emit('wyrmling.txt', 13032, 2, ['4085, delay=0'], [SEQ('wyrm_attack_melee', 8270)]));
  for (let i = 0; i < 15; i++) lines.push(...emit('wyrmling.txt', 13032, 2, ['4084, delay=0'], [HIT]));
  for (let i = 0; i < 15; i++) lines.push(...emit('wyrmling.txt', 13032, 2, ['4105, delay=0'], [SEQ('wyrm_death', 8272), HIT]));

  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  for (const id of [13031, 13032, 16296, 16297]) {
    assert.deepEqual(npcs[id], { hit: [[4084, 0]], attack: [[4085, 0]], death: [[4105, 0]] }, `wyrmling ${id} must retain attack 4085`);
  }
  for (const id of [8610, 8611, 10398, 10399, 12584, 12585]) {
    assert.deepEqual(npcs[id], { hit: [[4084, 0]], death: [[4105, 0]] }, `wyrm ${id} must only receive hit + death`);
    assert.equal(npcs[id].attack, undefined, `wyrm ${id} must not receive attack 4085`);
  }

  // An unrelated dark-beast-only run must not emit Wyrmling 13032 (or its SOUNDS_LIKE targets).
  const beastRun = mine(fight());
  assert.equal(beastRun.status, 0, beastRun.stderr);
  assert.equal(beastRun.npcs['13032'], undefined, 'unrelated run must not inject 13032 from RECORDED_SOUNDS');
});

test('input in neither format is refused', () => {
  const { status, stderr } = mine(['[tick 1] something else', 'SynthSound(id=1)']);
  assert.equal(status, 1);
  assert.match(stderr, /Nothing written/);
});

test('a mined blue dragon 267 keeps its recorded death even with too few death ticks', () => {
  const lines = Array.from({ length: 15 }, (_, i) =>
    tick(i, ['dragon_hit (410)'], [HIT])).flat()
    .map(line => line.replace('mourning_dark_beast (4005)', 'blue_dragon3 (267)'));
  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs[267], { hit: [[410, 0]], death: [[409, 0]] });
  assert.equal(npcs[269], undefined);
});

test('maze lesser demon gains its recorded attack and death alongside its mined hit (#4745)', () => {
  const lines = Array.from({ length: 12 }, (_, i) =>
    tick(i, ['dragonslayer_demon_hit (3748)'], [HIT])).flat()
    .map(line => line.replace('mourning_dark_beast (4005)', 'dragonslayer_demon (3982)'));
  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs[3982], { hit: [[3748, 0]], attack: [[3746, 0]], death: [[3747, 0]] });
});

test('mithril dragon 2919 gains its recorded death only when mined (#4745)', () => {
  const lines = Array.from({ length: 15 }, (_, i) =>
    tick(i, ['dragon_hit (410)'], [HIT])).flat()
    .map(line => line.replace('mourning_dark_beast (4005)', 'brut_mithril_dragon (2919)'));
  const { status, stderr, npcs } = mine(lines);
  assert.equal(status, 0, stderr);
  assert.deepEqual(npcs[2919], { hit: [[410, 0]], death: [[409, 0]] });
  assert.equal(npcs[2918], undefined);
});

test('the maze key zombie needs each recorded sound on its own event even in a short fight (#4745)', () => {
  const zombie = (at, sounds, info, id = 3980) => tick(at, sounds, info)
    .map(line => line.replace('mourning_dark_beast (4005)', id === 3980 ? 'dragonslayer_zombie_1_key (3980)' : 'dragonslayer_zombie_2 (3981)'));
  const lines = [
    ...zombie(19293, ['dragonslayer_zombie_hit (3765)'], [HIT]),
    ...zombie(19295, ['dragonslayer_zombie_attack (3763)', 'granite_shield_2 (2964), delay=20'], [SEQ('zombie_update_attack_weapon', 5571)]),
    ...zombie(19302, ['dragonslayer_zombie_death (3764)'], [SEQ('zombie_update_death_weapon', 5575)]),
  ];
  const full = mine(lines);
  assert.equal(full.status, 0, full.stderr);
  assert.deepEqual(full.npcs[3980], { hit: [[3765, 0]], attack: [[3763, 0]], death: [[3764, 0]] });
  const partial = mine([
    ...fight(),
    ...zombie(20000, ['3765', '3763'], [HIT]),
    ...zombie(20001, ['3764'], [SEQ('zombie_update_death_weapon', 5575)], 3981),
  ]);
  assert.equal(partial.status, 0, partial.stderr);
  assert.deepEqual(partial.npcs[3980], { hit: [[3765, 0]] });
  assert.equal(partial.npcs[3981], undefined);
});

test('rows read off single recordings are in the committed table, and fill only what a run leaves out (#4745)', () => {
  const { rows } = require('../scripts/npc-recorded-sounds.json');
  const { npcs } = require('../data/definitions/npc-combat-sounds.json');
  const run = mine(fight());
  assert.equal(run.status, 0, run.stderr);
  assert.equal(new Set(rows.map((row) => `${row.npc}|${row.kind}|${row.sound}`)).size, rows.length, 'no row twice');
  for (const { npc, kind, sound, delay, ticks, at } of rows) {
    const name = `${npc} ${kind} ${sound}`;
    assert.ok(npcs[npc][kind].some(([id, wait]) => id === sound && wait === delay), `${name} is in the table; run --apply-recorded`);
    assert.deepEqual(run.npcs[npc][kind], npcs[npc][kind], `${name} survives a run whose captures lack the monster`);
    const [heard, seen] = ticks.split('/').map(Number);
    assert.ok(heard >= 2 && heard <= seen && heard / seen >= 0.6, `${name} ${ticks}`);
    assert.ok(at.length > 0 && at.every((where) => /^(?:[0-9a-f]{32}|rsprox\.net:\d+|local:\d+|RSProx:\d{8}T\d{6}-[0-9a-f]+)@\d+$/.test(where)), `${name} names its recording`);
  }
  assert.deepEqual(run.npcs[4005], { hit: [[391, 0]], attack: [[389, 0]], death: [[390, 0]] }, 'a mined monster keeps its own');
});

test('a sound the scan found keeps its place over a row read off a recording (#4745)', () => {
  // 2863 has a row for its attack (710). Here the captures give it another one.
  const run = mine(fight().map((line) => line.replace('mourning_dark_beast (4005)', 'giantrat1_2 (2863)')));
  assert.equal(run.status, 0, run.stderr);
  assert.deepEqual(run.npcs[2863].attack, [[389, 0]]);
});
