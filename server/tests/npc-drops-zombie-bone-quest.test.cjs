// Source-level (no build): node --test tests/npc-drops-zombie-bone-quest.test.cjs
// The Wiki's Zombie bone is a Rag and Bone Man II drop only. Harmony Island's zombie pirates list it
// as "Always" with no footnote on their page, so the export once carried it as a plain 1/4 row (and
// a server using it dropped the bone for everyone, after the quest too).
const assert = require('node:assert/strict');
const { test } = require('node:test');
const dump = require('../data/definitions/npc-drops.json');

const ZOMBIE_BONE = 7863;
const QUEST = 'Quest requirement: WikiQuestDropRequirement(questKey=quest_ragandboneman2, mode=RequiresDuring)';
const rows = () => Object.entries(dump.tables).flatMap(([id, table]) => ['entries', 'tertiary']
    .flatMap(field => (table[field] ?? []).filter(entry => entry.item_id === ZOMBIE_BONE).map(entry => [id, entry])));

test('every Zombie bone row needs Rag and Bone Man II, Harmony Island pirates included', () => {
    const all = rows();
    assert.ok(all.some(([id]) => id === 'zombie_pirate_harmony_island'), 'the Harmony Island row exists');
    assert.deepEqual(all.filter(([, entry]) => !(entry.notes ?? []).includes(QUEST)).map(([id]) => id), []);
});

test('the Harmony Island row is the guaranteed 1/1 conditional row the quest plugin answers', () => {
    const [, entry] = rows().find(([id]) => id === 'zombie_pirate_harmony_island');
    assert.equal(entry.out_of, 1);
    assert.equal(entry.rarity, 1);
});
