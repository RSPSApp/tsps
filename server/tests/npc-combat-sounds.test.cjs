// Run after `yarn build`, from server/: node --test tests/npc-combat-sounds.test.cjs
//
// NPCs make sounds in a fight that live sends as private synths to the player in it: a hit sound when the
// NPC is hit, an attack sound when it starts an attack, a death sound when it dies (rsprox captures,
// data/definitions/npc-combat-sounds.json from scripts/mine-npc-combat-sounds.mjs). The old NPC attack and
// death sounds went out as radius-0 area sounds, which the client drops, so nothing was heard.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { Server } = require('../dist/Server'); Server.installProductionPathResolver();
const { NpcCombatSounds } = require('../dist/game/definition/NpcCombatSounds');

const { CachePipeline } = require('../dist/game/cache/CachePipeline');
const { NpcDefinitionLoader } = require('../dist/game/definition/loader/impl/NpcDefinitionLoader');
const { NpcDefinition } = require('../dist/game/definition/NpcDefinition');
const combatDefs = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/definitions/npc-combat-defs.json'), 'utf8')).npcs;

const data = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../data/definitions/npc-combat-sounds.json'), 'utf8')).npcs;

function player() {
  const sent = [];
  return {
    sent,
    isRegistered: () => true,
    isUnwatchedBot: () => false,
    getUsername: () => 'p',
    getPacketSender: () => ({ sendSoundEffect: (id, loops, delay) => sent.push([id, loops, delay]) }),
  };
}
const npc = (id, deathSound = -1, hitSound = -1) => ({ getCurrentDefinition: () => ({ getId: () => id, getDeathSound: () => deathSound, getHitSound: () => hitSound }) });
const withKind = (kind) => Object.entries(data).find(([, v]) => v[kind]?.length)[0];

test('the data is well formed: [sound, delay] pairs of positive ids', () => {
  assert.ok(Object.keys(data).length > 100);
  for (const [id, kinds] of Object.entries(data)) {
    assert.ok(Number.isInteger(Number(id)));
    for (const [kind, list] of Object.entries(kinds)) {
      assert.ok(['hit', 'attack', 'death'].includes(kind), `${id} ${kind}`);
      for (const [sound, delay] of list) assert.ok(Number.isInteger(sound) && sound > 0 && Number.isInteger(delay) && delay >= 0);
    }
  }
});

test('a hit NPC plays its hit sound to the attacker as a private synth', () => {
  const id = withKind('hit');
  const p = player();
  NpcCombatSounds.hit(npc(Number(id)), p);
  assert.equal(p.sent.length, 1);
  assert.ok(data[id].hit.some(([sound, delay]) => sound === p.sent[0][0] && delay === p.sent[0][2]));
});

test("a definition's own hit sound wins over the captured one", () => {
  const p = player();
  NpcCombatSounds.hit(npc(Number(withKind('hit')), -1, 29), p);
  assert.deepEqual(p.sent, [[29, 0, 0]]);
});

test('an attacking NPC plays its attack sound to its target', () => {
  const id = withKind('attack');
  const p = player();
  NpcCombatSounds.attack(npc(Number(id)), p);
  assert.equal(p.sent.length, 1);
  assert.ok(data[id].attack.some(([sound]) => sound === p.sent[0][0]));
});

test('a dying NPC plays its death sound to everyone who fought it; the definition\'s own wins', () => {
  const id = withKind('death');
  const a = player();
  const b = player();
  NpcCombatSounds.death(npc(Number(id)), [a, b]);
  assert.equal(a.sent.length, 1);
  assert.equal(b.sent.length, 1);
  assert.ok(data[id].death.some(([sound]) => sound === a.sent[0][0]));
  const c = player();
  NpcCombatSounds.death(npc(Number(id), 512), [c]);
  assert.deepEqual(c.sent, [[512, 0, 0]]);
});

test('a dark beast is hit, attacks and dies with its recorded sounds (issue 6915)', () => {
  // rsprox captures local 1000730, local 1001309: 391 with its defend animation, 389 with its attack,
  // 390 with its death, each a private synth with delay 0.
  const p = player();
  NpcCombatSounds.hit(npc(4005), p);
  NpcCombatSounds.attack(npc(4005), p);
  NpcCombatSounds.death(npc(4005), [p]);
  assert.deepEqual(p.sent.map(([id, , delay]) => [id, delay]), [[391, 0], [389, 0], [390, 0]]);
});

test('an NPC with no captured sounds, and a logged-out listener, stay silent', () => {
  const p = player();
  NpcCombatSounds.hit(npc(999999), p);
  NpcCombatSounds.attack(npc(999999), p);
  NpcCombatSounds.death(npc(999999), [p]);
  const gone = player();
  gone.isRegistered = () => false;
  NpcCombatSounds.hit(npc(Number(withKind('hit'))), gone);
  assert.deepEqual(p.sent, []);
  assert.deepEqual(gone.sent, []);
});

test('Slayer families (Greater Demons, Hellhounds, Pyrefiends/Pyrelords, Fire Giants, Turoths) have recorded rev-243 sounds and scoped plugin NPCs have no attack entry', () => {
  const families = [
    [[2025, 2026, 2027, 2028, 2029, 2030, 2031, 2032, 7244, 7245, 7246, 7871, 7872, 7873], [399, 397, 398]],
    [[104, 105, 135, 7256, 7877], [3719, 3717, 3718]],
    [[433, 434, 435, 436, 3139, 6762, 6795], [698, 696, 697]],
    [[2075, 2076, 2077, 2078, 2079, 2080, 2081, 2082, 2083, 7251, 7252], [451, 447, 450]],
    [[427, 428, 429, 430], [875, 873, 874]],
  ];
  for (const [ids, [hit, attack, death]] of families) {
    for (const id of ids) {
      assert.deepEqual(data[id], { hit: [[hit, 0]], attack: [[attack, 0]], death: [[death, 0]] }, `npc ${id}`);
      assert.deepEqual(Object.keys(data[id]), ['hit', 'attack', 'death'], `key order for npc ${id}`);
    }
  }
  // Tstanon Karlak (3130), Revenant Pyrefiend (7932) and Revenant Hellhound (7935) play their attack sound
  // from their own plugins, so NpcCombatSounds.attack must stay silent for them.
  for (const id of [3130, 7932, 7935]) {
    assert.equal(data[id]?.attack ?? null, null, `npc ${id} must not have an attack entry in npc-combat-sounds.json`);
    const p = player();
    NpcCombatSounds.attack(npc(id), p);
    assert.deepEqual(p.sent, [], `npc ${id} attack lookup must stay silent`);
  }
});

test('Batch 2 Slayer families (Aberrant & Abhorrent Spectres, Black Demons, Lesser Demons, Dust Devils, Wyrms/Wyrmlings) match rev-243 entries and keep 499, Kourend Spectres and Wyrm attack silent in the table', () => {
  const fullFamilies = [
    [[2, 3, 4, 5, 6, 7, 7402], [275, 272, 274]],
    [[240, 2048, 2049, 2050, 2051, 2052, 5874, 5875, 5876, 5877, 7242, 7243, 7876], [404, 400, 403]],
    [[7247, 7248, 7865, 7866, 7867], [404, 400, 403]],
    [[423, 11238], [416, 414, 415]],
    [[13031, 13032, 16296, 16297], [4084, 4085, 4105]],
  ];
  for (const [ids, [hit, attack, death]] of fullFamilies) {
    for (const id of ids) {
      assert.deepEqual(data[id], { hit: [[hit, 0]], attack: [[attack, 0]], death: [[death, 0]] }, `npc ${id}`);
      assert.deepEqual(Object.keys(data[id]), ['hit', 'attack', 'death'], `key order for npc ${id}`);
    }
  }
  for (const id of [8610, 8611, 10398, 10399, 12584, 12585]) {
    assert.deepEqual(data[id], { hit: [[4084, 0]], death: [[4105, 0]] }, `wyrm ${id} has hit + death only`);
    assert.equal(data[id].attack, undefined, `wyrm ${id} must have no attack entry`);
    assert.deepEqual(Object.keys(data[id]), ['hit', 'death'], `key order for wyrm ${id}`);
    const p = player();
    NpcCombatSounds.attack(npc(id), p);
    assert.deepEqual(p.sent, [], `wyrm ${id} NpcCombatSounds.attack must stay silent`);
  }
  assert.equal(data['7279'], undefined, 'Deviant spectre 7279 must not receive Aberrant Spectre sounds');
  assert.equal(data['7403'], undefined, 'Repugnant spectre 7403 must not receive Aberrant Spectre sounds');
  assert.equal(data[499], undefined, 'Thermonuclear smoke devil 499 must remain absent from npc-combat-sounds.json');
  const p = player();
  NpcCombatSounds.attack(npc(499), p);
  assert.deepEqual(p.sent, [], 'Thermonuclear smoke devil 499 NpcCombatSounds.attack must stay silent');
});

test('blue dragon 267 keeps its hit sound and sends one private death synth (#4745)', () => {
  const p = player();
  NpcCombatSounds.hit(npc(267), p);
  NpcCombatSounds.death(npc(267), [p]);
  assert.deepEqual(p.sent, [[410, 0, 0], [409, 0, 0]]);
});

test('mithril dragon 2919 keeps its hit, leaves attacks to the plugin and sends one death sound (#4745)', () => {
  const p = player();
  NpcCombatSounds.hit(npc(2919), p);
  NpcCombatSounds.attack(npc(2919), p);
  NpcCombatSounds.death(npc(2919), [p]);
  assert.deepEqual(p.sent, [[410, 0, 0], [409, 0, 0]]);
});

test('the maze key zombie sends one private sound per combat event (#4745)', () => {
  const p = player(), zombie = npc(3980);
  NpcCombatSounds.hit(zombie, p);
  NpcCombatSounds.attack(zombie, p);
  NpcCombatSounds.death(zombie, [p]);
  assert.deepEqual(p.sent, [[3765, 0, 0], [3763, 0, 0], [3764, 0, 0]]);
});

test("monsters die with their own recorded sound, not the human scream 512 (#4745)", async () => {
  await CachePipeline.initialize(path.resolve(__dirname, '..'));
  new NpcDefinitionLoader().load();
  const died = (id) => {
    const p = player();
    NpcCombatSounds.death({ getCurrentDefinition: () => NpcDefinition.forId(id) }, [p]);
    return p.sent;
  };
  // 512 is a human man's. The women among the guards and farmers share the men's names, so they go by id.
  // The Head Menaphite Guard: 512 as he falls (rsprox 227/00101 t9015).
  const men = ['Man', 'Farmer', 'Guard', 'Melzar the Mad', 'Gadderanks', 'Weaponsmaster', 'Head Menaphite Guard'];
  const women = [11914, 11915, 11916, 11918, 11919, 11920];
  for (const [id, def] of Object.entries(combatDefs)) {
    if (def.sounds?.death === 512) assert.ok(men.includes(def.name), `${id} ${def.name} must not scream`);
  }
  // The recorded sound of each of these death animations. Spiders: 5329 plays 538 in 168 of 168 deaths
  // (rsprox 138260f0d69c4d36bcd69e345fa5be34 tick 6085, NPC 10722); live's 3021, 3018 and 2477 die with 5329.
  const byAnimation = {
    67: 403, 68: 398, 172: 535, 243: 711, 2707: 711, 4935: 711, 5321: 538, 5329: 538, 5389: 356, 6182: 471,
    6190: 471, 6251: 3608, 6256: 3610, 6377: 3835, 6959: 3849, 7028: 3835, 7034: 3850, 7042: 471, 8334: 711,
  };
  // These share an animation but not the sound: the Angry monsters and the unicorns.
  const own = new Set(['1061', '1062', '1065', '2837', '4688', '4689', '4690', '4691', '9029', '9043']);
  const seen = new Set();
  for (const [id, def] of Object.entries(combatDefs)) {
    const sound = byAnimation[def.anims?.death];
    if (!sound || !(def.sounds?.death > 0) || own.has(id)) continue;
    seen.add(def.anims.death);
    assert.deepEqual(died(Number(id)), [[sound, 0, 0]], `${id} ${def.name}`);
    if (data[id]?.death) assert.deepEqual(data[id].death, [[sound, 0]], `${id} ${def.name} as recorded`);
  }
  assert.equal(seen.size, Object.keys(byAnimation).length);

  for (const id of women) assert.deepEqual(died(id), [[505, 0, 0]], `woman ${id}`);
  // rsprox 0ced99abe6c245cab031e622b7e68db4 ticks 357 (1705) and 3332 (1706): 715 on the dying Ravager's tile.
  for (const id of [1705, 1706]) assert.deepEqual(died(id), [[715, 0, 0]], `Ravager ${id}`);
  for (const id of [3106, 3114, 11911, 11912, 11913, 11917, 11921, 823]) assert.deepEqual(died(id), [[512, 0, 0]], `human ${id}`);
});
