const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const SCRIPTS = ['collect-progress-notes.mjs', 'check-content-progress.mjs', 'check-parity-ledger.mjs', 'run-parity-censuses.mjs'];
const NOTE = { item: 'Quests/Sea Slug', note: '2026-12-20: the reward is given once.' };
const WIKI = 'https://oldschool.runescape.wiki/w/Quest';
const GAP = 'On main the reward is given twice.';
const RECORDING = {
  id: 'rsprox.com:82ae8a2e56814a0a9da1d437506f487b',
  visibility: 'public',
  revision: 243,
  captureDate: '2026-12-10',
  worldActivity: 'normal world 505',
  qualifiesForTargetMode: true,
  covered: ['The reward (t915).'],
};

// The scripts find docs/ from their own location, so each fixture is a small repository with copies of them.
function withFixture(files, run, { eol = '\n', aspect = {} } = {}) {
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
      wiki: WIKI,
      parity: {
        schemaVersion: 2,
        targetMode: 'normal',
        searchHints: ['npc:1'],
        verifiedCommit: 'a5bd2dd13ae1fcee350189ee6eacea90b0199e17',
        verifiedCacheTarget: 'osrs-243_2026-12-09',
        wikiConflicts: [],
        captureRequest: { needed: false, targetMode: 'normal', steps: [] },
        aspects: [{ id: 'rewards', name: 'Rewards', state: 'unverified', provenance: 'seeded-from-docs', targetMode: 'normal', rsprox: [], uncovered: [GAP], ...structuredClone(aspect) }],
      },
    });
    const progress = {
      updated: '2026-12-01',
      schema: {},
      instructions: [],
      categories: [{ name: 'Quests', items: [item('Sea Slug'), item('Biohazard')] }],
    };
    const progressPath = path.join(dir, 'docs', 'progress', 'osrs-progress.json');
    fs.writeFileSync(progressPath, `${JSON.stringify(progress, null, 2)}\n`.replaceAll('\n', eol));
    const generated = {
      checkedDate: '2026-12-20',
      wiki: { url: WIKI, revid: 1, pageTimestamp: null, latestChangeDate: '2026-12-01' },
      publicArchive: {
        query: 'npc:1',
        totalHits: 0,
        qualifyingHits: 0,
        newestQualifyingId: null,
        newestQualifyingDate: null,
        newestQualifyingRevision: null,
        newestQualifyingWorldActivity: null,
      },
    };
    fs.mkdirSync(path.join(dir, 'docs', 'parity'));
    fs.writeFileSync(path.join(dir, 'docs', 'parity', 'generated-index.json'), JSON.stringify({
      schemaVersion: 2,
      generatedBy: 'scripts/refresh-parity-ledger.mjs',
      generatedDate: '2026-12-20',
      cacheTarget: null,
      itemCount: 2,
      items: { 'Quests/Sea Slug': generated, 'Quests/Biohazard': generated },
    }));
    fs.mkdirSync(path.join(dir, 'server'));
    fs.writeFileSync(path.join(dir, 'server', 'a.js'), '');
    for (const [name, content] of Object.entries(files)) {
      fs.writeFileSync(path.join(notesDir, name), typeof content === 'string' ? content : JSON.stringify(content));
    }
    const node = (script, ...args) => spawnSync(process.execPath, [path.join(dir, 'scripts', script), ...args], { encoding: 'utf8' });
    run({
      notesDir,
      collect: (...args) => node('collect-progress-notes.mjs', ...args),
      checkContent: () => node('check-content-progress.mjs'),
      checkLedger: () => node('check-parity-ledger.mjs'),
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

const evidence = (aspect, note = NOTE.note) => ({ ...NOTE, note, parity: { aspects: [{ id: 'rewards', ...aspect }] } });

// Collects the notes, checks that the ledger accepts the result, and returns Sea Slug's aspects.
function collectAspects(files, aspect) {
  let aspects;
  withFixture(files, ({ notesDir, collect, checkLedger, raw }) => {
    const result = collect();
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(fs.readdirSync(notesDir), []);
    const ledger = checkLedger();
    assert.equal(ledger.status, 0, ledger.stderr);
    ({ aspects } = JSON.parse(raw()).categories[0].items[0].parity);
  }, { aspect });
  return aspects;
}

const KNOWN = { state: 'rsprox-partial', rsprox: [RECORDING], notes: 'Once.' };
const AUDIT = { ref: 'https://github.com/RSPSApp/tsps/pull/1', date: '2026-12-20' };

test('evidence fills a placeholder aspect', () => {
  const change = { state: 'rsprox-partial', rsprox: [RECORDING], notes: 'Given once.', uncovered: ['A full inventory.'], removeUncovered: [GAP] };
  assert.deepEqual(collectAspects({ '2026-12-20-a.json': evidence(change) }), [{
    id: 'rewards',
    name: 'Rewards',
    state: 'rsprox-partial',
    provenance: 'seeded-from-pr',
    targetMode: 'normal',
    rsprox: [RECORDING],
    uncovered: ['A full inventory.'],
    notes: 'Given once.',
  }]);
});

test('evidence is added after what an aspect already has', () => {
  const second = { ...RECORDING, id: '239/04288', revision: 239 };
  const [aspect] = collectAspects({ '2026-12-20-a.json': evidence({ rsprox: [second], notes: 'Then twice.', uncovered: ['New gap.'] }) }, KNOWN);
  assert.deepEqual(aspect.rsprox, [RECORDING, second]);
  assert.deepEqual(aspect.uncovered, [GAP, 'New gap.']);
  assert.equal(aspect.notes, 'Once. Then twice.');
});

test('a recording already listed is not duplicated, and gains only new covered lines', () => {
  const again = { ...RECORDING, covered: ['The reward (t915).', 'The scroll (t920).'], excerptRef: 'https://rsprox.com/recordings/other' };
  const listed = { ...RECORDING, excerptRef: 'https://rsprox.com/recordings/first' };
  const [aspect] = collectAspects({ '2026-12-20-a.json': evidence({ rsprox: [again], notes: 'Once.', uncovered: [GAP] }) }, { ...KNOWN, rsprox: [listed] });
  assert.deepEqual(aspect.rsprox, [{ ...listed, covered: ['The reward (t915).', 'The scroll (t920).'] }]);
  assert.deepEqual(aspect.uncovered, [GAP]);
  assert.equal(aspect.notes, 'Once.');
});

test('two notes for one item both apply, the second to what the first left', () => {
  const [rewards, journal] = collectAspects({
    '2026-12-20-a.json': { ...NOTE, parity: { aspects: [
      { id: 'rewards', state: 'rsprox-partial', rsprox: [RECORDING], removeUncovered: [GAP], uncovered: ['The scroll.'] },
      { id: 'journal', name: 'Journal' },
    ] } },
    '2026-12-21-b.json': { ...NOTE, note: '2026-12-21: the scroll.', parity: { aspects: [
      { id: 'rewards', rsprox: [{ ...RECORDING, covered: ['The scroll (t920).'] }], removeUncovered: ['The scroll.'] },
      { id: 'journal', uncovered: ['Every stage.'] },
    ] } },
  });
  assert.deepEqual(rewards.rsprox, [{ ...RECORDING, covered: ['The reward (t915).', 'The scroll (t920).'] }]);
  assert.deepEqual(rewards.uncovered, []);
  assert.deepEqual(journal, {
    id: 'journal', name: 'Journal', state: 'unverified', provenance: 'seeded-from-pr', targetMode: 'normal', rsprox: [], uncovered: ['Every stage.'],
  });
});

test('a note never lowers a state', () => {
  const [aspect] = collectAspects({ '2026-12-20-a.json': evidence({ state: 'wiki-verified', uncovered: ['New gap.'] }) }, KNOWN);
  assert.equal(aspect.state, 'rsprox-partial');
});

test('provenance becomes audited only with an audit record, and stays audited', () => {
  const full = { state: 'rsprox-full', rsprox: [RECORDING], removeUncovered: [GAP] };
  const [audited] = collectAspects({ '2026-12-20-a.json': evidence({ ...full, audit: AUDIT }) });
  assert.equal(audited.provenance, 'audited');
  assert.deepEqual(audited.audit, AUDIT);
  const [still] = collectAspects({ '2026-12-20-a.json': evidence({ rsprox: [RECORDING] }) }, { ...KNOWN, provenance: 'audited', audit: AUDIT });
  assert.equal(still.provenance, 'audited');
  assertRejected({ '2026-12-20-a.json': evidence(full) }, /"rsprox-full" needs an audit/);
  // Not on the strength of an earlier audit either.
  assertRejected({ '2026-12-20-a.json': evidence(full) }, /"rsprox-full" needs an audit/, { ...KNOWN, provenance: 'audited', audit: AUDIT });
});

test('evidence is not applied twice by a rerun after an interruption', () => {
  const note = evidence({ state: 'rsprox-partial', rsprox: [RECORDING], notes: 'Given once.', uncovered: ['New gap.'], removeUncovered: [GAP] });
  withFixture({ '2026-12-20-a.json': note }, ({ notesDir, collect, raw }) => {
    assert.equal(collect().status, 0);
    const once = raw();
    fs.writeFileSync(path.join(notesDir, '2026-12-20-a.json'), JSON.stringify(note));
    assert.equal(collect('--check').status, 0);
    const result = collect();
    assert.equal(result.status, 0, result.stderr);
    assert.equal(raw(), once);
    assert.deepEqual(fs.readdirSync(notesDir), []);
  });
});

// Note A opens a gap; note B closes every gap, which rsprox-full requires.
const OPENS = evidence({ uncovered: ['A full inventory.'] });
const CLOSES = evidence({ state: 'rsprox-full', rsprox: [RECORDING], audit: AUDIT, removeUncovered: [GAP, 'A full inventory.'] }, '2026-12-21: every gap is closed.');

test('an interrupted batch can be replayed, although its first note opens a gap that its last one closes', () => {
  const files = { '2026-12-20-a.json': OPENS, '2026-12-21-b.json': CLOSES };
  withFixture(files, ({ notesDir, collect, checkContent, checkLedger, raw }) => {
    const restore = names => {
      for (const name of names) fs.writeFileSync(path.join(notesDir, name), JSON.stringify(files[name]));
    };
    assert.equal(collect().status, 0);
    const once = raw();
    // Stopped before the first delete, then between the two.
    for (const left of [Object.keys(files), ['2026-12-21-b.json']]) {
      restore(left);
      for (const result of [collect('--check'), checkContent(), collect()]) assert.equal(result.status, 0, result.stderr);
      assert.equal(raw(), once);
      assert.deepEqual(fs.readdirSync(notesDir), []);
    }
    assert.equal(checkLedger().status, 0);

    // A note that was not in the batch still applies, and a second interruption changes nothing.
    files['2026-12-20-c.json'] = evidence({ notes: 'Given once.' }, '2026-12-20: later.');
    restore(Object.keys(files));
    const result = collect();
    assert.equal(result.status, 0, result.stderr);
    const twice = raw();
    assert.equal(JSON.parse(twice).categories[0].items[0].parity.aspects[0].notes, 'Given once.');
    restore(Object.keys(files));
    assert.equal(collect().status, 0);
    assert.equal(raw(), twice);
  });
});

test('a partly applied batch: the applied note adds nothing, the other one applies', () => {
  let expected;
  withFixture({ '2026-12-20-a.json': OPENS, '2026-12-21-b.json': CLOSES }, ({ collect, raw }) => {
    assert.equal(collect().status, 0);
    expected = raw();
  });
  withFixture({ '2026-12-20-a.json': OPENS }, ({ notesDir, collect, raw }) => {
    assert.equal(collect().status, 0);
    fs.writeFileSync(path.join(notesDir, '2026-12-20-a.json'), JSON.stringify(OPENS));
    fs.writeFileSync(path.join(notesDir, '2026-12-21-b.json'), JSON.stringify(CLOSES));
    for (const result of [collect('--check'), collect()]) assert.equal(result.status, 0, result.stderr);
    assert.equal(raw(), expected);
    assert.deepEqual(fs.readdirSync(notesDir), []);
  });
});

test('evidence whose note text was put in devNotes by hand is still applied', () => {
  withFixture({ '2026-12-20-a.json': NOTE }, ({ notesDir, collect, raw }) => {
    assert.equal(collect().status, 0);
    fs.writeFileSync(path.join(notesDir, '2026-12-20-a.json'), JSON.stringify(OPENS));
    assert.equal(collect().status, 0);
    assert.deepEqual(JSON.parse(raw()).categories[0].items[0].parity.aspects[0].uncovered, [GAP, 'A full inventory.']);
  });
});

test('--check accepts evidence and writes nothing', () => {
  withFixture({ '2026-12-20-a.json': evidence({ rsprox: [RECORDING] }) }, ({ notesDir, collect, checkContent, raw }) => {
    const before = raw();
    assert.equal(collect('--check').status, 0);
    assert.equal(checkContent().status, 0);
    assert.equal(raw(), before);
    assert.deepEqual(fs.readdirSync(notesDir), ['2026-12-20-a.json']);
  });
});

const EVIDENCE_FAULTS = {
  'a field the ledger has but a note may not set': [{ provenance: 'audited' }, /unexpected property "provenance"/],
  'an aspect with nothing to add': [{}, /says nothing/],
  'an unknown aspect without a name': [{ id: 'reward', uncovered: ['x'] }, /which has rewards; give a name/],
  'another name for an aspect': [{ name: 'Prizes' }, /already named "Rewards"/],
  'a removal that matches no sentence': [{ removeUncovered: [GAP.slice(0, -1)] }, /matches no "uncovered" entry exactly/],
  'a malformed recording id': [{ rsprox: [{ ...RECORDING, id: '82ae8a2e' }] }, /2026-12-20-a\.json: Quests\/Sea Slug#rewards\.rsprox\[0\]\.id: invalid recording id/],
  'a recording without its facts': [{ rsprox: [{ id: '2000', covered: ['x'] }] }, /visibility: invalid/],
  'a special world as a normal one': [{ rsprox: [{ ...RECORDING, worldActivity: 'Leagues' }] }, /does not qualify/],
  'other facts for a listed recording': [{ rsprox: [{ ...RECORDING, revision: 242 }] }, /already listed with revision 243, not 242/, KNOWN],
  'a state without its recording': [{ state: 'rsprox-partial' }, /requires at least one qualifying/],
  'an unknown state': [{ state: 'verified' }, /a note can't set state "verified"/],
  'a state that is a judgement': [{ state: 'stale', notes: 'x' }, /a note can't set state "stale"/],
  'a new aspect that is stale': [{ id: 'new', name: 'New', state: 'stale', notes: 'Explained.' }, /a note can't set state "stale"/],
  'a new aspect that is a known divergence': [{ id: 'new', name: 'New', state: 'known-divergence', notes: 'Explained.' }, /a note can't set state "known-divergence"/],
  'notes as a list': [{ notes: ['x'] }, /notes must be a non-empty string/],
  'uncovered as a string': [{ uncovered: 'x' }, /uncovered must be a list/],
  'a local path': [{ notes: 'see /tmp/log.txt' }, /parity contains a local path/],
};
for (const [name, [change, message, aspect]] of Object.entries(EVIDENCE_FAULTS)) {
  test(`rejects evidence: ${name}`, () => assertRejected({ '2026-12-20-a.json': evidence(change) }, message, aspect));
}

test('rejects evidence: not a list of aspects, or a dead implementedIn path on the item', () => {
  assertRejected({ '2026-12-20-a.json': { ...NOTE, parity: { rsprox: [RECORDING] } } }, /unexpected property "rsprox"/);
  assertRejected({ '2026-12-20-a.json': { ...NOTE, parity: { aspects: [] } } }, /non-empty list/);
  assertRejected({ '2026-12-20-a.json': { ...evidence({ rsprox: [RECORDING] }), implementedIn: ['server/gone.js'] } }, /implementedIn\[1\]: referenced file does not exist/);
  assertRejected({
    '2026-12-20-a.json': evidence({ rsprox: [RECORDING] }),
    '2026-12-21-b.json': { ...NOTE, note: '2026-12-21: later.', implementedIn: ['server/gone.js'] },
  }, /2026-12-21-b\.json: .*referenced file does not exist/);
});

test('rejects a plain note that adds a dead path to an item whose block already has a recording', () => {
  assertRejected({ '2026-12-20-a.json': { ...NOTE, implementedIn: ['server/gone.js'] } }, /2026-12-20-a\.json: .*implementedIn\[1\]: referenced file does not exist/, KNOWN);
});

test('warns, without failing, about a recording cited only in the text', () => {
  const warns = (text, { parity, aspect } = {}) => {
    let warned;
    withFixture({ '2026-12-20-a.json': { ...NOTE, note: `2026-12-20, ${text}`, parity } }, ({ checkContent }) => {
      const result = checkContent();
      assert.equal(result.status, 0, result.stderr);
      warned = /WARNING: 2026-12-20-a\.json cites a recording/.test(result.stderr);
    }, { aspect });
    return warned;
  };
  const cited = 'as recorded (rsprox.com 82ae8a2e56814a0a9da1d437506f487b t915).';
  for (const text of [cited, 'as live does (rsprox 239/04288).', 'as live does (82ae8a2e t915).']) assert.equal(warns(text), true, text);
  assert.equal(warns(cited, { parity: evidence({ rsprox: [RECORDING] }).parity }), false);
  assert.equal(warns(cited, { aspect: KNOWN }), false);
  for (const text of ['branch fix/sea-slug-rsprox-parity: 2 rewards.', 'I found no recording on rsprox.net or rsprox.com.']) {
    assert.equal(warns(text), false, text);
  }
});

test('the notes waiting in this repository are valid', () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'collect-progress-notes.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
});

// Every fault stops --check, the collection itself (nothing written or deleted) and the content checker.
function assertRejected(files, message, aspect) {
  withFixture(files, ({ notesDir, collect, checkContent, raw }) => {
    const before = raw();
    for (const result of [collect('--check'), collect(), checkContent()]) {
      assert.equal(result.status, 1);
      assert.match(result.stderr, message);
    }
    assert.equal(raw(), before);
    assert.deepEqual(fs.readdirSync(notesDir).sort(), Object.keys(files).sort());
  }, { aspect });
}
