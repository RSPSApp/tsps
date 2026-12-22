const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

const checkerPath = path.join(__dirname, 'check-parity-ledger.mjs');
const checkerUrl = pathToFileURL(checkerPath).href;
const refreshUrl = pathToFileURL(path.join(__dirname, 'refresh-parity-ledger.mjs')).href;
const SAMPLE_SHA = 'a5bd2dd13ae1fcee350189ee6eacea90b0199e17';

function makeFixture(mutate, { rawGenerated = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-ledger-test-'));
  fs.mkdirSync(path.join(dir, 'docs', 'progress'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'parity'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'server', 'plugins', 'bosses'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'server', 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'server', 'target.txt'), 'osrs-243_2026-12-09\n');
  fs.writeFileSync(path.join(dir, 'server', 'plugins', 'bosses', 'Sample.plugin.js'), '// sample\n');
  fs.writeFileSync(path.join(dir, 'server', 'tests', 'sample.test.cjs'), '// test\n');
  fs.writeFileSync(path.join(dir, 'docs', 'sample.md'), '# Sample\n');

  const progress = {
    updated: '2026-12-20',
    schema: { item: [] },
    instructions: [],
    categories: [
      {
        name: 'Bosses',
        items: [
          {
            name: 'Sample Boss',
            tasks: ['done', 'done', 'done', 'done'],
            wiki: 'https://oldschool.runescape.wiki/w/Sample_Boss',
            implementedIn: ['server/plugins/bosses/Sample.plugin.js', 'server/tests/sample.test.cjs', 'docs/sample.md'],
            devNotes: [],
            taskDetails: [
              { name: 't1', steps: [], acceptanceCriteria: [] },
              { name: 't2', steps: [], acceptanceCriteria: [] },
              { name: 't3', steps: [], acceptanceCriteria: [] },
              { name: 't4', steps: [], acceptanceCriteria: [] },
            ],
            parity: {
              schemaVersion: 2,
              targetMode: 'normal',
              searchHints: ['npc:1234'],
              verifiedCommit: SAMPLE_SHA,
              verifiedCacheTarget: 'osrs-243_2026-12-09',
              wikiConflicts: [],
              captureRequest: {
                needed: false,
                targetMode: 'normal',
                steps: [],
              },
              aspects: [
                {
                  id: 'combat',
                  name: 'Combat loop',
                  state: 'rsprox-full',
                  provenance: 'audited',
                  targetMode: 'normal',
                  audit: {
                    ref: 'https://github.com/RSPSApp/tsps/pull/100',
                    date: '2026-12-20',
                  },
                  rsprox: [
                    {
                      id: '2000',
                      visibility: 'public',
                      revision: 237,
                      captureDate: '2026-01-10',
                      worldActivity: '-',
                      qualifiesForTargetMode: true,
                      covered: ['attacks and death ticks 100-240'],
                      excerptRef: 'docs/sample.md',
                    },
                  ],
                  uncovered: [],
                },
              ],
            },
          },
          {
            name: 'Untracked Boss',
            tasks: ['done', 'done', 'done', 'done'],
            wiki: 'https://oldschool.runescape.wiki/w/Untracked_Boss',
            implementedIn: [],
            devNotes: [],
            taskDetails: [
              { name: 't1', steps: [], acceptanceCriteria: [] },
              { name: 't2', steps: [], acceptanceCriteria: [] },
              { name: 't3', steps: [], acceptanceCriteria: [] },
              { name: 't4', steps: [], acceptanceCriteria: [] },
            ],
          },
        ],
      },
    ],
  };

  const generated = {
    schemaVersion: 2,
    generatedBy: 'scripts/refresh-parity-ledger.mjs',
    generatedDate: '2026-12-20',
    cacheTarget: 'osrs-243_2026-12-09',
    itemCount: 1,
    items: {
      'Bosses/Sample Boss': {
        checkedDate: '2026-12-20',
        wiki: {
          url: 'https://oldschool.runescape.wiki/w/Sample_Boss',
          revid: 123456,
          pageTimestamp: '2026-12-10T00:00:00Z',
          latestChangeDate: '2025-06-01',
        },
        publicArchive: {
          query: 'npc:1234',
          totalHits: 2,
          qualifyingHits: 1,
          newestQualifyingId: '2000',
          newestQualifyingDate: '2026-01-10',
          newestQualifyingRevision: 237,
          newestQualifyingWorldActivity: '-',
        },
      },
    },
  };

  if (mutate) mutate({ progress, generated, parity: progress.categories[0].items[0].parity });

  fs.writeFileSync(path.join(dir, 'docs', 'progress', 'osrs-progress.json'), `${JSON.stringify(progress, null, 2)}\n`);
  fs.writeFileSync(
    path.join(dir, 'docs', 'parity', 'generated-index.json'),
    rawGenerated !== null ? rawGenerated : `${JSON.stringify(generated, null, 2)}\n`,
  );
  return dir;
}

test('accepts valid audited parity item and formats 3 headline bars + separate audit count', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const dir = makeFixture(({ parity }) => {
    parity.captureRequest.needed = true;
    parity.captureRequest.steps = ['Record logout during fight'];
    parity.aspects.push({
      id: 'extra-phase',
      name: 'Optional phase',
      state: 'rsprox-partial',
      provenance: 'seeded-from-docs',
      targetMode: 'normal',
      rsprox: [
        {
          id: '243/930108',
          visibility: 'local',
          revision: 243,
          captureDate: null,
          worldActivity: 'main game',
          qualifiesForTargetMode: true,
          covered: ['phase transitions ticks 10-80'],
        },
        {
          id: 'local 20261210T011657',
          visibility: 'local',
          revision: 243,
          captureDate: '2026-12-10',
          worldActivity: 'normal world',
          qualifiesForTargetMode: true,
          covered: ['npc walk-through'],
        },
      ],
      uncovered: ['group scaling'],
    });
  });
  try {
    const res = validateLedger({ repoRoot: dir });
    assert.equal(res.trackedItems.length, 1);
    const report = formatReport(res);
    assert.match(report, /RSProx Capture-Backed:\s+2\/2 \(100\.0%\)/);
    assert.match(report, /Audited 1:1 complete \(RSProx Full\):\s+1\/2 \(50\.0%\)/);
    assert.match(report, /Capture Ready Queue .*1 items/);
    assert.match(report, /\* Record logout during fight/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects audited without audit object and seeded-from-pr claiming rsprox-full', async () => {
  const { validateLedger } = await import(checkerUrl);
  const d1 = makeFixture(({ parity }) => {
    delete parity.aspects[0].audit;
  });
  const d2 = makeFixture(({ parity }) => {
    parity.aspects[0].provenance = 'seeded-from-pr';
    delete parity.aspects[0].audit;
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: d1 }), /provenance "audited" requires an audit object/);
    assert.throws(() => validateLedger({ repoRoot: d2 }), /rsprox-full requires provenance "audited"/);
  } finally {
    fs.rmSync(d1, { recursive: true, force: true });
    fs.rmSync(d2, { recursive: true, force: true });
  }
});

test('enforces strict worldQualifiesForMode allowlist and targetMode binding', async () => {
  const { worldQualifiesForMode, validateLedger, formatReport } = await import(checkerUrl);
  for (const ok of ['-', 'normal', 'main world', 'main game', 'normal world 405', 'Trade - Members', 'Forestry', '2000 skill total']) {
    assert.equal(worldQualifiesForMode(ok, 'normal'), true, `expected normal allow: ${ok}`);
  }
  for (const bad of ['Leagues VI', 'Grid Master:Ent Totems', 'Speedrunning World', 'PvP World', 'High Risk World', 'Fresh Start World', 'Trailblazer Reloaded', 'ToA FFA', 'unknown']) {
    assert.equal(worldQualifiesForMode(bad, 'normal'), false, `expected normal reject: ${bad}`);
  }
  assert.equal(worldQualifiesForMode('Leagues VI', 'leagues'), true);
  assert.equal(worldQualifiesForMode('Leagues VI', 'f2p'), false);
  assert.equal(worldQualifiesForMode('Leagues VI', 'pvp'), false);
  assert.equal(worldQualifiesForMode('Leagues VI', 'other'), false);

  const badOther = makeFixture(({ parity }) => {
    parity.aspects[0].targetMode = 'other';
  });
  const leaguesVariant = makeFixture(({ parity }) => {
    parity.aspects.push({
      id: 'echo',
      name: 'Echo boss',
      state: 'rsprox-partial',
      provenance: 'seeded-from-docs',
      targetMode: 'leagues',
      rsprox: [
        {
          id: '1140',
          visibility: 'public',
          revision: 237,
          captureDate: '2026-04-19',
          worldActivity: 'Leagues VI',
          qualifiesForTargetMode: true,
          covered: ['echo kills'],
        },
      ],
      uncovered: ['cleanup'],
    });
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: badOther }), /must match parity\.targetMode/);
    const report = formatReport(validateLedger({ repoRoot: leaguesVariant }));
    assert.match(report, /main-mode: 1, mode-variants: 1/);
  } finally {
    fs.rmSync(badOther, { recursive: true, force: true });
    fs.rmSync(leaguesVariant, { recursive: true, force: true });
  }
});

test('enforces generated wiki latestChangeDate staleness and wikiChangeReviewed', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const d1 = makeFixture(({ generated }) => {
    generated.items['Bosses/Sample Boss'].wiki.latestChangeDate = '2026-08-05';
  });
  const d2 = makeFixture(({ generated, parity }) => {
    generated.items['Bosses/Sample Boss'].wiki.latestChangeDate = '2026-08-05';
    parity.aspects[0].wikiChangeReviewed = {
      reviewedDate: '2026-12-20',
      latestChangeDate: '2026-08-05',
      reason: 'Change affected drop table only.',
    };
  });
  const d3 = makeFixture(({ generated, parity }) => {
    generated.items['Bosses/Sample Boss'].wiki.latestChangeDate = '2025-08-27';
    parity.aspects[0].state = 'rsprox-partial';
    parity.aspects[0].provenance = 'seeded-from-docs';
    delete parity.aspects[0].audit;
    parity.aspects[0].rsprox[0].captureDate = null;
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: d1 }), /captureDate >= wiki\.latestChangeDate/);
    assert.doesNotThrow(() => validateLedger({ repoRoot: d2 }));
    const report = formatReport(validateLedger({ repoRoot: d3 }));
    assert.match(report, /Stale-suspect/);
  } finally {
    fs.rmSync(d1, { recursive: true, force: true });
    fs.rmSync(d2, { recursive: true, force: true });
    fs.rmSync(d3, { recursive: true, force: true });
  }
});

test('rejects forbidden paths, URIs, raw transcripts, and private Discord links', async () => {
  const { validateLedger } = await import(checkerUrl);
  const samples = [
    'See rsprox_transcripts/241/911521.txt',
    'C:\\Users\\alice\\capture.txt',
    'C:/Users/alice/capture.txt',
    '\\\\fileserver\\share\\log.txt',
    'file:///home/alice/capture.txt',
    '~/captures/run.txt',
    'https://discord.com/channels/12345/67890/11111',
    'https://discordapp.com/channels/12345/67890/11111',
    'https://media.discordapp.net/attachments/1/2/log.txt',
    'path=C:/Users/alice/capture.txt',
    'file:/Users/alice/capture.txt',
  ];
  for (const bad of samples) {
    const dir = makeFixture(({ parity }) => {
      parity.aspects[0].notes = bad;
    });
    try {
      assert.throws(() => validateLedger({ repoRoot: dir }), /contains forbidden/, `should reject ${bad}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('rejects missing generated entry, stale generated entry, bad SHA, bad dates, BOM, and id/rev mismatch', async () => {
  const { validateLedger } = await import(checkerUrl);
  const checks = [
    [makeFixture(({ generated }) => { delete generated.items['Bosses/Sample Boss']; generated.itemCount = 0; }), /missing from docs\/parity\/generated-index\.json/],
    [makeFixture(({ generated }) => { generated.items['Bosses/Extra'] = generated.items['Bosses/Sample Boss']; }), /stale entry/],
    [makeFixture(({ generated }) => { generated.items['Bosses/Sample Boss'].publicArchive.query = 'npc:1'; }), /does not match parity\.searchHints/],
    [makeFixture(({ generated }) => { generated.cacheTarget = 'osrs-242_2026-11-01'; }), /does not match server\/target\.txt/],
    [makeFixture(({ parity }) => { parity.verifiedCommit = '3994a89'; }), /40-char lowercase git SHA/],
    [makeFixture(({ parity }) => { parity.aspects[0].rsprox[0].id = '243/930108'; parity.aspects[0].rsprox[0].revision = 227; }), /id revision prefix \(243\) must match revision \(227\)/],
    [makeFixture(({ parity }) => { parity.aspects[0].wikiChangeReviewed = { reviewedDate: '2025-01-01', latestChangeDate: '2025-06-01', reason: 'test' }; }), /cannot predate latestChangeDate/],
    [makeFixture(({ parity }) => { parity.aspects[0].state = 'unimplemented'; }), /cannot carry qualifying RSProx captures/],
    [makeFixture(({ parity }) => { parity.aspects[0].state = 'known-divergence'; }), /requires a non-empty notes/],
    [makeFixture(null, { rawGenerated: '\ufeff{}' }), /UTF-8 BOM/],
  ];
  for (const [dir, pattern] of checks) {
    try {
      assert.throws(() => validateLedger({ repoRoot: dir }), pattern);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('detects drift across item.implementedIn and parity.docs and reports skipped drift explicitly', async t => {
  const { validateLedger } = await import(checkerUrl);
  try {
    execFileSync('git', ['--version'], { stdio: 'pipe' });
  } catch {
    t.skip('git not available on PATH');
    return;
  }
  const dir = makeFixture();
  try {
    const git = args => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: 'pipe' });
    git(['init', '-q', '-b', 'main']);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'add', '.']);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'init']);
    const firstSha = git(['rev-parse', 'HEAD']).trim();

    const progPath = path.join(dir, 'docs', 'progress', 'osrs-progress.json');
    const prog = JSON.parse(fs.readFileSync(progPath, 'utf8'));
    prog.categories[0].items[0].parity.verifiedCommit = firstSha;
    fs.writeFileSync(progPath, `${JSON.stringify(prog, null, 2)}\n`);
    fs.appendFileSync(path.join(dir, 'server', 'tests', 'sample.test.cjs'), '// updated\n');
    git(['add', '.']);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'touch test']);

    const withDrift = validateLedger({ repoRoot: dir, checkDrift: true });
    assert.equal(withDrift.driftWarnings.length, 1);
    assert.match(withDrift.driftWarnings[0], /1 bound file\(s\) changed/);

    prog.categories[0].items[0].parity.verifiedCommit = '0'.repeat(40);
    fs.writeFileSync(progPath, `${JSON.stringify(prog, null, 2)}\n`);
    const skipped = validateLedger({ repoRoot: dir, checkDrift: true });
    assert.equal(skipped.driftSkipped.length, 1);
    assert.match(skipped.driftSkipped[0], /not in local history/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refresh-parity-ledger helpers parse Wiki Changes dates, build search conditions, and filter special worlds', async () => {
  const { parseHumanDateToIso, extractLatestWikiChangeDate, buildSearchConditions, summarizeArchiveResults } =
    await import(refreshUrl);

  assert.equal(parseHumanDateToIso('30 June 2026'), '2026-06-30');
  assert.equal(parseHumanDateToIso('April 20, 2026'), '2026-04-20');
  assert.equal(
    extractLatestWikiChangeDate('{{Subject changes\n|date = 25 June 2025\n}}\n{{Subject changes\n|date = 30 June 2026\n}}'),
    '2026-06-30',
  );
  assert.deepEqual(buildSearchConditions(['npc:13685', 'varbit:4391', 'text:Fractured Archive', 'message:Your cannon']), [
    { type: 0, query: '13685' },
    { type: 6, query: '4391' },
    { type: 14, query: 'Fractured Archive' },
    { type: 4, query: 'Your cannon' },
  ]);
  const eightHints = Array.from({ length: 8 }, (_, i) => `npc:${1000 + i}`);
  assert.equal(buildSearchConditions(eightHints).length, 8);
  for (const [bad, pattern] of [
    [[], /non-empty array/],
    [['npc:Vorkath'], /requires a non-negative integer id/],
    [['npc:8061,8062'], /requires a non-negative integer id/],
    [['varbit:tfa_miniquest'], /requires a non-negative integer id/],
    [['npc:-5'], /requires a non-negative integer id/],
    [['npc: 8061'], /requires a non-negative integer id/],
    [['NPC:8061'], /Unsupported search hint prefix/],
    [['foo:123'], /Unsupported search hint prefix/],
    [['text:   '], /requires single-line non-empty text/],
    [['message:'], /requires single-line non-empty text/],
    [['message:line1\nline2'], /requires single-line non-empty text/],
    [['no-colon'], /expected "<prefix>:<value>"/],
    [Array.from({ length: 9 }, (_, i) => `npc:${1000 + i}`), /maximum supported per query is 8/],
  ]) {
    assert.throws(() => buildSearchConditions(bad), pattern, `buildSearchConditions should reject ${JSON.stringify(bad)}`);
  }

  const summary = summarizeArchiveResults(
    [
      { submission: { id: 1140, date: 'April 19, 2026', revision: 237, worldActivity: 'Leagues VI' }, matches: 789 },
      { submission: { id: 2187, date: 'January 17, 2025', revision: 228, worldActivity: 'ToA FFA' }, matches: 1 },
      { submission: { id: 1695, date: 'October 30, 2024', revision: 226, worldActivity: '-' }, matches: 15 },
    ],
    3,
    'normal',
  );
  assert.equal(summary.totalHits, 3);
  assert.equal(summary.qualifyingHits, 1);
  assert.equal(summary.newestQualifyingId, '1695');
  assert.equal(summary.newestQualifyingDate, '2024-10-30');
});

test('flags stale generated-index.json older than 14 days in report', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const dir = makeFixture(({ generated }) => {
    generated.generatedDate = '2020-01-01';
    generated.items['Bosses/Sample Boss'].checkedDate = '2026-12-20';
  });
  try {
    const res = validateLedger({ repoRoot: dir });
    assert.ok(res.indexStaleWarning);
    const report = formatReport(res);
    assert.match(report, /Index freshness warning: generated-index\.json is \d+ day\(s\) old/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('refresh-parity-ledger retries 5xx/429, throws on Wiki parse failure, and paginates rsprox results', async () => {
  const { fetchWithRetry, queryWiki, queryRsprox } = await import(refreshUrl);

  // Retry succeeds on transient 503
  let retryCalls = 0;
  const retryFetch = async () => {
    retryCalls += 1;
    if (retryCalls === 1) return { ok: false, status: 503, headers: { get: () => null } };
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const retried = await fetchWithRetry('https://example.invalid/test', {}, { fetchImpl: retryFetch, baseDelayMs: 1 });
  assert.equal(retried.status, 200);
  assert.equal(retryCalls, 2);

  // queryWiki throws instead of silently returning latestChangeDate=null on sections HTTP 500
  const failingSectionsFetch = async url => {
    if (url.includes('prop=revisions')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          query: { pages: { 1: { title: 'Vorkath', revisions: [{ revid: 100, timestamp: '2026-12-17T00:00:00Z' }] } } },
        }),
      };
    }
    return { ok: false, status: 500, headers: { get: () => null } };
  };
  await assert.rejects(
    () => queryWiki('https://oldschool.runescape.wiki/w/Vorkath', { fetchImpl: failingSectionsFetch, baseDelayMs: 1 }),
    /HTTP 500/,
  );

  // queryRsprox paginates across multiple pages so hits beyond the first 100 are counted
  const pagesSeen = [];
  const paginatedFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    pagesSeen.push(body.page);
    if (body.page === 0) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          totalResults: 150,
          totalPages: 2,
          results: [
            { submission: { id: 10, date: 'April 20, 2026', revision: 237, worldActivity: 'Leagues VI' }, matches: 5 },
          ],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        totalResults: 150,
        totalPages: 2,
        results: [
          { submission: { id: 20, date: 'April 1, 2025', revision: 229, worldActivity: '-' }, matches: 3 },
        ],
      }),
    };
  };
  const archive = await queryRsprox(['npc:8061'], 'normal', { fetchImpl: paginatedFetch, baseDelayMs: 1 });
  assert.deepEqual(pagesSeen, [0, 1]);
  assert.equal(archive.totalHits, 150);
  assert.equal(archive.qualifyingHits, 1);
  assert.equal(archive.newestQualifyingId, '20');
  assert.equal(archive.newestQualifyingDate, '2025-04-01');
});

test('CLI rejects unknown flags with exit code 2', () => {
  assert.throws(
    () => execFileSync(process.execPath, [checkerPath, '--chek-drift'], { stdio: 'pipe' }),
    err => err.status === 2,
  );
});

test('validator rejects unparseable searchHints and >8 searchHints, and queryRsprox throws without fetching', async () => {
  const { validateLedger } = await import(checkerUrl);
  const { queryRsprox } = await import(refreshUrl);

  const badHintLists = [
    [],
    ['npc:Vorkath'],
    ['npc:8061,8062'],
    ['varbit:tfa_miniquest'],
    ['npc:-5'],
    ['npc: 8061'],
    ['NPC:8061'],
    ['text:   '],
    ['message:'],
    ['foo:123'],
    Array.from({ length: 9 }, (_, i) => `npc:${8060 + i}`),
  ];
  for (const hints of badHintLists) {
    const dir = makeFixture(({ parity, generated }) => {
      parity.searchHints = hints;
      generated.items['Bosses/Sample Boss'].publicArchive.query = hints.join(' OR ');
    });
    try {
      assert.throws(() => validateLedger({ repoRoot: dir }), /searchHints: 1-8 typed hints required/, `validator should reject ${JSON.stringify(hints)}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  let fetchCalls = 0;
  await assert.rejects(
    () => queryRsprox(['npc:Vorkath'], 'normal', { fetchImpl: async () => { fetchCalls += 1; throw new Error('unexpected fetch'); } }),
    /requires a non-negative integer id/,
  );
  assert.equal(fetchCalls, 0);
});

test('schema.json stays in sync with validator exported constants', async () => {
  const mod = await import(checkerUrl);
  const schema = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '..', 'docs', 'parity', 'schema.json'), 'utf8'),
  );
  assert.deepEqual(schema.$defs.parityState.enum, [...mod.VALID_STATES]);
  assert.deepEqual(schema.$defs.provenance.enum, [...mod.VALID_PROVENANCE]);
  assert.deepEqual(schema.$defs.targetMode.enum, [...mod.VALID_TARGET_MODES]);
  assert.equal(schema.properties.searchHints.maxItems, mod.MAX_SEARCH_HINTS);
  assert.equal(schema.properties.searchHints.items.pattern, mod.SEARCH_HINT_RE.source);
});

test('validates the real repository parity ledger and generated index', async () => {
  const { validateLedger } = await import(checkerUrl);
  const repoRoot = path.resolve(__dirname, '..');
  const res = validateLedger({ repoRoot });
  assert.ok(res.trackedItems.length >= 10);
});
