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

test('uppercase sequence-names.json names classify as attack and rescue unnamed Barrows captures', async () => {
  const { animationRoleByName } = await import('../src/main/typescript/elvarg/game/definition/CombatAnimationRoles.ts');
  assert.equal(animationRoleByName('BARROW_DHAROK_CRUSH'), 'attack');
  assert.equal(animationRoleByName('BARROW_GUTHAN_CRUSH'), 'attack');
  assert.equal(animationRoleByName('BARROW_TORAG_CRUSH'), 'attack');
  assert.equal(animationRoleByName('BARROWS_WAR_SPEAR_STAB'), 'attack');

  // npc-captured-animations.json classes Dharok's (1673) 2067 as block-dominant ([41, 842, 166, 20]).
  // Unnamed transcript lines ([sequence] id=2067) must still resolve 2067 as "attack" via sequence-names.json.
  const transcriptLines = [];
  let t = 1;
  for (let i = 0; i < 15; i++) {
    transcriptLines.push(
      `rec.txt:[${t++}]`,
      'rec.txt:    [synth_sound] id=1319, delay=0',
      'rec.txt:    [npc_info_small_v5] ',
      'rec.txt:        [walk] npc=(index=10, id=1673, coord=(3554, 9716, 3)), newcoord=(3554, 9716, 3), step=south',
      'rec.txt:            [sequence] id=2067',
    );
  }
  const transcriptRun = mine(transcriptLines);
  assert.equal(transcriptRun.status, 0, transcriptRun.stderr);
  assert.deepEqual(transcriptRun.npcs['1673'], { attack: [[1319, 0]] });

  // BinaryToString lines carry no gameval name either; sequence-names.json rescues them the same way.
  const binaryLines = [
    'rec.txt:[1] <- NpcInfo(updates={10=LowResolutionToHighResolution(x=3554, y=9716, id=1673, extendedInfo=[])})',
  ];
  for (let tickNo = 2; tickNo < 17; tickNo++) {
    binaryLines.push(
      `rec.txt:[${tickNo}] <- SynthSound(id=1319, loops=1, delay=0)`,
      `rec.txt:[${tickNo}] <- NpcInfo(updates={10=Active(x=3554, y=9716, extendedInfo=[SequenceExtendedInfo(id=2067, delay=0)])})`,
    );
  }
  const binaryRun = mine(binaryLines);
  assert.equal(binaryRun.status, 0, binaryRun.stderr);
  assert.deepEqual(binaryRun.npcs['1673'], { attack: [[1319, 0]] });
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

test('input in neither format is refused', () => {
  const { status, stderr } = mine(['[tick 1] something else', 'SynthSound(id=1)']);
  assert.equal(status, 1);
  assert.match(stderr, /Nothing written/);
});
