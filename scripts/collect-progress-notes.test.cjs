const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const SCRIPTS = ['collect-progress-notes.mjs', 'check-content-progress.mjs', 'check-parity-ledger.mjs', 'run-parity-censuses.mjs'];
const NOTE = { item: 'Quests/Sea Slug', note: '2026-12-20: the reward is given once.' };

// The scripts find docs/ from their own location, so each fixture is a small repository with copies of them.
function withFixture(files, run, { eol = '\n' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'progress-notes-test-'));
  try {
    fs.mkdirSync(path.join(dir, 'scripts'));
    for (const script of SCRIPTS) fs.copyFileSync(path.join(__dirname, script), path.join(dir, 'scripts', script));
    const notesDir = path.join(dir, 'docs', 'progress', 'notes');
    fs.mkdirSync(notesDir, { recursive: true });
    const task = { name: 'Task', steps: [], acceptanceCriteria: [] };
    const item = name => ({
      name,
      tasks: ['done', 'done', 'in-progress', 'todo'],
      implementedIn: ['server/a.js'],
      devNotes: ['2026-11-11: imported.'],
      taskDetails: [task, task, task, task],
    });
    const progress = {
      updated: '2026-12-01',
      schema: {},
      instructions: [],
      categories: [{ name: 'Quests', items: [item('Sea Slug'), item('Biohazard')] }],
    };
    const progressPath = path.join(dir, 'docs', 'progress', 'osrs-progress.json');
    fs.writeFileSync(progressPath, `${JSON.stringify(progress, null, 2)}\n`.replaceAll('\n', eol));
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(notesDir, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    const node = (script, ...args) => spawnSync(process.execPath, [path.join(dir, 'scripts', script), ...args], { encoding: 'utf8' });
    run({
      notesDir,
      collect: (...args) => node('collect-progress-notes.mjs', ...args),
      checkContent: () => node('check-content-progress.mjs'),
      raw: () => fs.readFileSync(progressPath, 'utf8'),
      before: progress,
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('collects notes in file-name order, deletes the files and changes nothing else', () => {
  withFixture({
    '2026-12-21-second.json': { ...NOTE, note: '2026-12-21, #2: second.', implementedIn: ['server/a.js', 'server/b.js'] },
    '2026-12-20-first.json': { ...NOTE, note: '2026-12-20: first.' },
    '2026-12-20-other.json': { item: 'Quests/Biohazard', note: '2026-12-20: other.' },
  }, ({ notesDir, collect, checkContent, raw, before }) => {
    const result = collect();
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Collected 3 /);
    const [seaSlug, biohazard] = before.categories[0].items;
    seaSlug.devNotes.push('2026-12-20: first.', '2026-12-21, #2: second.');
    seaSlug.implementedIn.push('server/b.js');
    biohazard.devNotes.push('2026-12-20: other.');
    before.updated = '2026-12-21';
    assert.equal(raw(), `${JSON.stringify(before, null, 2)}\n`);
    assert.deepEqual(fs.readdirSync(notesDir), []);
    assert.equal(checkContent().status, 0);
  });
});

test('a second run, and a rerun after an interruption, add nothing twice', () => {
  withFixture({ '2026-12-20-first.json': NOTE }, ({ notesDir, collect, raw }) => {
    assert.equal(collect().status, 0);
    const once = raw();
    assert.equal(collect().status, 0);
    assert.equal(raw(), once);
    // Interrupted after the write and before the delete: the file is still there.
    fs.writeFileSync(path.join(notesDir, '2026-12-20-first.json'), JSON.stringify(NOTE));
    assert.equal(collect().status, 0);
    assert.equal(raw(), once);
    assert.deepEqual(fs.readdirSync(notesDir), []);
  });
});

test('keeps CRLF line endings of a Windows checkout', () => {
  withFixture({ '2026-12-20-first.json': NOTE }, ({ collect, raw }) => {
    assert.equal(collect().status, 0);
    assert.ok(raw().includes(NOTE.note));
    assert.equal(raw().replaceAll('\r\n', '').includes('\n'), false);
  }, { eol: '\r\n' });
});

test('no notes folder is valid', () => {
  withFixture({}, ({ notesDir, collect, checkContent }) => {
    fs.rmdirSync(notesDir);
    assert.equal(collect('--check').status, 0);
    assert.equal(collect().status, 0);
    assert.equal(checkContent().status, 0);
  });
});

test('--check accepts a valid note and writes nothing', () => {
  withFixture({ '2026-12-20-first.json': NOTE }, ({ notesDir, collect, checkContent, raw }) => {
    const before = raw();
    const result = collect('--check');
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /1 waiting/);
    assert.match(checkContent().stdout, /1 progress note\(s\) waiting/);
    assert.equal(raw(), before);
    assert.deepEqual(fs.readdirSync(notesDir), ['2026-12-20-first.json']);
  });
});

const FAULTS = {
  'invalid JSON': ['{ "item": ', /invalid JSON/],
  'more than one note in a file': [[NOTE, NOTE], /one JSON object/],
  'unknown item': [{ ...NOTE, item: 'Quests/Sea Slugs' }, /no item "Quests\/Sea Slugs"/],
  'item without its category': [{ ...NOTE, item: 'Sea Slug' }, /no item "Sea Slug"/],
  'missing note': [{ item: NOTE.item }, /note must be a string/],
  'undated note': [{ ...NOTE, note: 'The reward is given once.' }, /must start with its date/],
  'impossible date': [{ ...NOTE, note: '2026-02-30: reward.' }, /invalid calendar date/],
  'date without text': [{ ...NOTE, note: '2026-12-20: ' }, /needs text/],
  'misspelt field': [{ ...NOTE, implementedin: [] }, /unexpected field "implementedin"/],
  'Windows path': [{ ...NOTE, note: '2026-12-20: see C:\\work\\log.txt' }, /Windows drive path/],
  'home path': [{ ...NOTE, note: '2026-12-20: see /home/me/log.txt' }, /home directory path/],
  'temporary path': [{ ...NOTE, note: '2026-12-20: see /tmp/log.txt' }, /local path/],
  'absolute implementedIn path': [{ ...NOTE, implementedIn: ['/server/a.js'] }, /repository-relative/],
  'implementedIn path outside the repository': [{ ...NOTE, implementedIn: ['../a.js'] }, /repository-relative/],
};
for (const [name, [content, message]] of Object.entries(FAULTS)) {
  test(`rejects: ${name}`, () => assertRejected({ '2026-12-20-first.json': content }, message));
}

test('rejects: file names that are undated or not lower case', () => {
  assertRejected({ 'sea-slug.json': NOTE }, /name note files/);
  assertRejected({ '2026-12-20-Sea-Slug.json': NOTE }, /name note files/);
});

test('rejects: the same note in two files', () => {
  assertRejected({ '2026-12-20-a.json': NOTE, '2026-12-20-b.json': NOTE }, /2026-12-20-b\.json: same note as 2026-12-20-a\.json/);
});

// Every fault stops --check, the collection itself (nothing written or deleted) and the content checker.
function assertRejected(files, message) {
  withFixture(files, ({ notesDir, collect, checkContent, raw }) => {
    const before = raw();
    for (const result of [collect('--check'), collect(), checkContent()]) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
    }
    assert.equal(raw(), before);
    assert.deepEqual(fs.readdirSync(notesDir).sort(), Object.keys(files).sort());
  });
}
