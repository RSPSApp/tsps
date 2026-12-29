// Run after `yarn build`: node --test tests/family-pest-other-option.test.cjs
// Dimintheis's Family Pest menu has "Other" as its second option. The Wiki transcript
// lists it without steps (the lines live on his own page); the data should carry them
// so the option is not a dead text-only entry.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');

const data = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/definitions/npc-dialogues.json'), 'utf8'));
const VARIANTS = [
  'starting-out-talking-to-dimintheis',
  'starting-out-talking-to-dimintheis-again',
  'returning-to-dimintheis-talking-to-dimintheis',
  'returning-to-dimintheis-talking-to-dimintheis-again-before-handing-out-the-money',
];

test('Family Pest Dimintheis "Other" option carries the Family Crest after-quest talk', () => {
  for (const variant of VARIANTS) {
    const menu = data['Family Pest'].variants[variant][0];
    assert.equal(menu.type, 'choice', variant);
    const other = menu.options.find((option) => option.text === 'Other');
    assert.ok(other, `${variant}: Other option`);
    assert.ok(Array.isArray(other.steps) && other.steps.length > 0, `${variant}: Other has steps`);
    assert.ok(other.steps.some((step) => step.type === 'condition'
      && /If Defender of Varrock has not been completed:/.test(step.text ?? '')), `${variant}: starts the gauntlets talk`);
  }
});
