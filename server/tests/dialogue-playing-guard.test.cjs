// #8197/#8309: `!event.playing || ...` claims every conversation a plugin plays itself
// (those have no `playing` page). A plugin listening to npc-dialogue:* must check
// `event.playing?.page === PAGE` instead.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

test('no npc-dialogue listener treats a missing playing page as its own', () => {
  const root = path.join(__dirname, '..', 'plugins');
  const bad = [];
  for (const file of fs.readdirSync(root, { recursive: true })) {
    if (!file.endsWith('.js')) continue;
    const source = fs.readFileSync(path.join(root, file), 'utf8');
    if (!source.includes('npc-dialogue:')) continue;
    source.split('\n').forEach((line, i) => {
      if (/!\s*event\??\.playing\s*\|\|/.test(line)) bad.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(bad, []);
});
