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
const seederUrl = pathToFileURL(path.join(__dirname, 'seed-parity-ledger.mjs')).href;
const censusUrl = pathToFileURL(path.join(__dirname, 'run-parity-censuses.mjs')).href;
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
  const nineHints = Array.from({ length: 9 }, (_, i) => `npc:${1000 + i}`);
  assert.equal(buildSearchConditions(nineHints).length, 9);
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
  assert.throws(
    () => execFileSync(process.execPath, [path.join(__dirname, 'refresh-parity-ledger.mjs'), '--item', 'Bosses/Does Not Exist'], { stdio: 'pipe' }),
    err => err.status === 2 && /Unknown parity-tracked item/.test(String(err.stderr)),
  );
});

test('validator rejects unparseable searchHints, allows >8 valid hints for chunked refresh, and queryRsprox throws without fetching', async () => {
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
  ];
  for (const hints of badHintLists) {
    const dir = makeFixture(({ parity, generated }) => {
      parity.searchHints = hints;
      generated.items['Bosses/Sample Boss'].publicArchive.query = hints.join(' OR ');
    });
    try {
      assert.throws(() => validateLedger({ repoRoot: dir }), /searchHints: non-empty array of valid typed hints required/, `validator should reject ${JSON.stringify(hints)}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  const nineHints = Array.from({ length: 9 }, (_, i) => `npc:${8060 + i}`);
  const dNine = makeFixture(({ parity, generated }) => {
    parity.searchHints = nineHints;
    generated.items['Bosses/Sample Boss'].publicArchive.query = nineHints.join(' OR ');
  });
  try {
    assert.doesNotThrow(() => validateLedger({ repoRoot: dNine }));
  } finally {
    fs.rmSync(dNine, { recursive: true, force: true });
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
  assert.equal(schema.properties.searchHints.maxItems, undefined);
  assert.equal(schema.properties.searchHints.items.pattern, mod.SEARCH_HINT_RE.source);
});

test('seed-parity-ledger keeps done tasks unverified, infers modes, excludes uncapturable items, and ensures unique IDs', async () => {
  const { inferTargetMode, isLiveCapturableItem, buildMonsterNameIndex, deriveSearchHints, buildSeededParity } = await import(seederUrl);

  assert.equal(inferTargetMode('Leagues', 'Relics'), 'leagues');
  assert.equal(inferTargetMode('Account types & game modes', 'Deadman Mode'), 'deadman');
  assert.equal(inferTargetMode('Account types & game modes', 'PvP worlds'), 'pvp');
  assert.equal(inferTargetMode('Account types & game modes', 'Free-to-play worlds'), 'f2p');
  assert.equal(inferTargetMode('Account types & game modes', 'Spawn mode'), 'other');
  assert.equal(inferTargetMode('Bosses', 'Cerberus'), 'normal');

  assert.equal(isLiveCapturableItem('Leagues', 'Leagues I - Twisted', 'leagues'), false);
  assert.equal(isLiveCapturableItem('Leagues', 'Demonic Pacts', 'leagues'), true);
  assert.equal(isLiveCapturableItem('Core engine', 'Plugin runtime', 'normal'), false);
  assert.equal(isLiveCapturableItem('Core engine', 'Networking & packets', 'normal'), true);
  assert.equal(isLiveCapturableItem('Account types & game modes', 'Spawn mode', 'other'), false);

  const monsterIdx = buildMonsterNameIndex({
    5862: { name: 'Cerberus' },
    5863: { name: 'Cerberus' },
    9425: { name: 'The Nightmare' },
    9426: { name: 'The Nightmare' },
    9427: { name: 'The Nightmare' },
    9428: { name: 'The Nightmare' },
    9429: { name: 'The Nightmare' },
    9430: { name: 'The Nightmare' },
    9431: { name: 'The Nightmare' },
    9432: { name: 'The Nightmare' },
    9433: { name: 'The Nightmare' },
  });
  assert.deepEqual(deriveSearchHints('Bosses', { name: 'Cerberus' }, monsterIdx), ['npc:5862', 'npc:5863']);
  assert.equal(deriveSearchHints('Bosses', { name: 'The Nightmare' }, monsterIdx).length, 9);
  assert.deepEqual(deriveSearchHints('Minigames', { name: "Emir's Arena (Duel Arena)" }, monsterIdx), ["text:Emir's Arena"]);

  const seeded = buildSeededParity(
    'Quests',
    {
      name: 'Test Quest',
      tasks: ['done', 'in-progress', 'todo', 'done'],
      devNotes: ['Fixed cutscene from rsprox recording 1234.'],
      taskDetails: [
        { name: 'Core step' },
        { name: 'Mid step' },
        { name: 'Final step' },
        { name: 'Core step' },
      ],
    },
    { commitSha: SAMPLE_SHA, cacheTarget: 'osrs-243_2026-12-09', monsterIndex: monsterIdx },
  );
  assert.equal(seeded.schemaVersion, 2);
  assert.deepEqual(
    seeded.aspects.map(a => a.state),
    ['unverified', 'unverified', 'unimplemented', 'unverified'],
  );
  assert.ok(seeded.aspects.every(a => a.provenance === 'seeded-from-docs'));
  assert.ok(seeded.aspects.every(a => a.rsprox.length === 0));
  assert.equal(new Set(seeded.aspects.map(a => a.id)).size, 4);
  assert.match(seeded.aspects[0].notes, /devNotes mention capture\/recording references/);
});

test('handles stale implementedIn as warnings for seeded items, hard errors for curated items, and separates text-only leads', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const dStaleSeeded = makeFixture(({ progress, generated }) => {
    const item = progress.categories[0].items[0];
    item.implementedIn.push('server/plugins/bosses/', 'server/plugins/bosses/MissingFile.plugin.js');
    item.parity.searchHints = ['text:Sample Boss'];
    item.parity.aspects = [
      {
        id: 'combat',
        name: 'Combat loop',
        state: 'unverified',
        provenance: 'seeded-from-docs',
        targetMode: 'normal',
        rsprox: [],
        uncovered: ['needs audit'],
      },
    ];
    generated.items['Bosses/Sample Boss'].publicArchive.query = 'text:Sample Boss';
  });
  const dStaleCurated = makeFixture(({ progress }) => {
    progress.categories[0].items[0].implementedIn.push('server/plugins/bosses/MissingCurated.plugin.js');
  });
  const dBadDoc = makeFixture(({ parity }) => {
    parity.docs = ['docs/does-not-exist.md'];
  });
  try {
    const res = validateLedger({ repoRoot: dStaleSeeded });
    assert.equal(res.staleImplementedInWarnings.length, 1);
    assert.equal(res.staleImplementedInWarnings[0].path, 'server/plugins/bosses/MissingFile.plugin.js');
    const report = formatReport(res);
    assert.match(report, /Stale implementedIn paths in osrs-progress\.json \(1\)/);
    assert.match(report, /Capture Ready Queue .*0 items/);
    assert.match(report, /Unverified Text-Mention Leads .*1 items/);
    assert.throws(() => validateLedger({ repoRoot: dStaleCurated }), /referenced file does not exist/);
    assert.throws(() => validateLedger({ repoRoot: dBadDoc }), /referenced file does not exist/);
  } finally {
    fs.rmSync(dStaleSeeded, { recursive: true, force: true });
    fs.rmSync(dStaleCurated, { recursive: true, force: true });
    fs.rmSync(dBadDoc, { recursive: true, force: true });
  }
});

test('validates protocol-and-engine.json schema and enforces anti-false-green evidence/audit rules', async () => {
  const { validateLedger } = await import(checkerUrl);
  const validProto = {
    schemaVersion: 1,
    sourceIssue: 'https://github.com/RSPSApp/tsps/issues/590',
    reconciledDate: '2026-11-07',
    reconciledCommit: SAMPLE_SHA,
    reconciledRevision: 241,
    checkedAgainstCacheTarget: 'osrs-243_2026-12-09',
    scopeNotes: 'Test protocol tracker',
    entries: [
      {
        id: 'proto-cam-skybox',
        group: 'protocol-camera-gap',
        name: 'cam_skybox',
        state: 'unimplemented',
        issueRef: '#590',
        prRefs: [],
        docs: ['docs/sample.md'],
        evidenceRefs: [],
        summary: 'Missing skybox packet.',
        remainingGap: 'Implement skybox packet.',
      },
    ],
  };

  const dOk = makeFixture();
  const dBadGroup = makeFixture();
  const dBadDoc = makeFixture();
  const dPartialNoEvidence = makeFixture();
  const dPartialFreeText = makeFixture();
  const dPartialDocOnly = makeFixture();
  const dPartialRecordingOk = makeFixture();
  const dFullNoAudit = makeFixture();
  try {
    fs.writeFileSync(path.join(dOk, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(validProto, null, 2)}\n`);
    const okRes = validateLedger({ repoRoot: dOk });
    assert.equal(okRes.protocolAndEngine.entries.length, 1);

    const badGroup = structuredClone(validProto);
    badGroup.entries[0].group = 'made-up-group';
    fs.writeFileSync(path.join(dBadGroup, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(badGroup, null, 2)}\n`);
    assert.throws(() => validateLedger({ repoRoot: dBadGroup }), /invalid group/);

    const badDoc = structuredClone(validProto);
    badDoc.entries[0].docs = ['docs/nonexistent.md'];
    fs.writeFileSync(path.join(dBadDoc, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(badDoc, null, 2)}\n`);
    assert.throws(() => validateLedger({ repoRoot: dBadDoc }), /referenced file does not exist/);

    const partialNoEvidence = structuredClone(validProto);
    partialNoEvidence.entries[0].state = 'rsprox-partial';
    fs.writeFileSync(path.join(dPartialNoEvidence, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(partialNoEvidence, null, 2)}\n`);
    assert.throws(() => validateLedger({ repoRoot: dPartialNoEvidence }), /rsprox-partial requires at least one rsprox:<recording-id>/);

    const partialFreeText = structuredClone(validProto);
    partialFreeText.entries[0].state = 'rsprox-partial';
    partialFreeText.entries[0].evidenceRefs = ['x'];
    fs.writeFileSync(path.join(dPartialFreeText, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(partialFreeText, null, 2)}\n`);
    assert.throws(() => validateLedger({ repoRoot: dPartialFreeText }), /expected rsprox:<recording-id> or existing repo doc path/);

    const partialDocOnly = structuredClone(validProto);
    partialDocOnly.entries[0].state = 'rsprox-partial';
    partialDocOnly.entries[0].evidenceRefs = ['docs/sample.md'];
    fs.writeFileSync(path.join(dPartialDocOnly, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(partialDocOnly, null, 2)}\n`);
    assert.throws(() => validateLedger({ repoRoot: dPartialDocOnly }), /rsprox-partial requires at least one rsprox:<recording-id>/);

    const partialRecordingOk = structuredClone(validProto);
    partialRecordingOk.entries[0].state = 'rsprox-partial';
    partialRecordingOk.entries[0].evidenceRefs = ['docs/sample.md', 'rsprox:4288'];
    fs.writeFileSync(path.join(dPartialRecordingOk, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(partialRecordingOk, null, 2)}\n`);
    assert.doesNotThrow(() => validateLedger({ repoRoot: dPartialRecordingOk }));

    const fullNoAudit = structuredClone(validProto);
    fullNoAudit.entries[0].state = 'rsprox-full';
    fullNoAudit.entries[0].evidenceRefs = ['rsprox:4288'];
    fs.writeFileSync(path.join(dFullNoAudit, 'docs', 'parity', 'protocol-and-engine.json'), `${JSON.stringify(fullNoAudit, null, 2)}\n`);
    assert.throws(() => validateLedger({ repoRoot: dFullNoAudit }), /rsprox-full requires an audit object/);
  } finally {
    fs.rmSync(dOk, { recursive: true, force: true });
    fs.rmSync(dBadGroup, { recursive: true, force: true });
    fs.rmSync(dBadDoc, { recursive: true, force: true });
    fs.rmSync(dPartialNoEvidence, { recursive: true, force: true });
    fs.rmSync(dPartialFreeText, { recursive: true, force: true });
    fs.rmSync(dPartialDocOnly, { recursive: true, force: true });
    fs.rmSync(dPartialRecordingOk, { recursive: true, force: true });
    fs.rmSync(dFullNoAudit, { recursive: true, force: true });
  }
});

test('queryRsprox chunks >8 searchHints and deduplicates submissions across chunks', async () => {
  const { queryRsprox } = await import(refreshUrl);
  const chunksSeen = [];
  const chunkedFetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    chunksSeen.push(body.conditions.length);
    if (body.conditions.length === 8) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          totalResults: 1,
          totalPages: 1,
          results: [{ submission: { id: 100, date: 'April 1, 2025', revision: 229, worldActivity: '-' }, matches: 2 }],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        totalResults: 2,
        totalPages: 1,
        results: [
          { submission: { id: 100, date: 'April 1, 2025', revision: 229, worldActivity: '-' }, matches: 5 },
          { submission: { id: 200, date: 'May 1, 2025', revision: 230, worldActivity: '-' }, matches: 1 },
        ],
      }),
    };
  };
  const hints = Array.from({ length: 9 }, (_, i) => `npc:${9425 + i}`);
  const archive = await queryRsprox(hints, 'normal', { fetchImpl: chunkedFetch, baseDelayMs: 1 });
  assert.deepEqual(chunksSeen, [8, 1]);
  assert.equal(archive.totalHits, 2);
  assert.equal(archive.qualifyingHits, 2);
  assert.equal(archive.newestQualifyingId, '200');
});

test('wikiTitleFromUrl and batchQueryWikiRevisions handle fragments, malformed escapes, redirects, missing, and invalid titles', async () => {
  const { wikiTitleFromUrl, batchQueryWikiRevisions } = await import(refreshUrl);
  assert.equal(wikiTitleFromUrl('https://oldschool.runescape.wiki/w/Weapons/Categories#Flail'), 'Weapons/Categories');
  assert.equal(wikiTitleFromUrl('https://oldschool.runescape.wiki/w/Cook%27s_Assistant?oldid=123'), "Cook's Assistant");
  assert.equal(wikiTitleFromUrl('https://oldschool.runescape.wiki/w/Bad%ZZ_Title'), 'Bad%ZZ Title');

  const mockFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      query: {
        normalized: [{ from: 'vorkath', to: 'Vorkath' }],
        redirects: [{ from: 'Vorkath', to: 'Vorkath (boss)' }],
        pages: {
          1: { title: 'Vorkath (boss)', revisions: [{ revid: 999, timestamp: '2026-12-01T00:00:00Z' }] },
          '-1': { title: 'MissingPage', missing: '' },
          '-2': { title: 'Bad<title', invalid: '' },
        },
      },
    }),
  });
  const res = await batchQueryWikiRevisions(['vorkath', 'MissingPage', 'Bad<title'], { fetchImpl: mockFetch, baseDelayMs: 1 });
  assert.deepEqual(res.get('vorkath'), { resolvedTitle: 'Vorkath (boss)', revid: 999, pageTimestamp: '2026-12-01T00:00:00Z' });
  assert.deepEqual(res.get('MissingPage'), { resolvedTitle: null, revid: null, pageTimestamp: null });
  assert.deepEqual(res.get('Bad<title'), { resolvedTitle: null, revid: null, pageTimestamp: null });
});

test('mergePartialRefreshIndex preserves oldest generatedDate and rejects cacheTarget drift or missing unrefreshed keys', async () => {
  const { mergePartialRefreshIndex } = await import(refreshUrl);
  const existingIndex = {
    schemaVersion: 2,
    generatedBy: 'scripts/refresh-parity-ledger.mjs',
    generatedDate: '2026-12-01',
    cacheTarget: 'osrs-243_2026-12-09',
    itemCount: 2,
    items: {
      'Bosses/A': { checkedDate: '2026-12-01', wiki: { url: 'https://oldschool.runescape.wiki/w/A' }, publicArchive: { query: 'npc:1' } },
      'Bosses/B': { checkedDate: '2026-12-05', wiki: { url: 'https://oldschool.runescape.wiki/w/B' }, publicArchive: { query: 'npc:2' } },
    },
  };
  const allTracked = [{ key: 'Bosses/A' }, { key: 'Bosses/B' }];
  const refreshedByKey = new Map([
    ['Bosses/B', { checkedDate: '2026-12-21', wiki: { url: 'https://oldschool.runescape.wiki/w/B' }, publicArchive: { query: 'npc:2 OR npc:3' } }],
  ]);

  const merged = mergePartialRefreshIndex({
    existingIndex,
    allTracked,
    refreshedByKey,
    cacheTarget: 'osrs-243_2026-12-09',
    today: '2026-12-21',
  });
  assert.equal(merged.generatedDate, '2026-12-01', 'oldest unrefreshed checkedDate preserved');
  assert.equal(merged.cacheTarget, 'osrs-243_2026-12-09');
  assert.equal(merged.itemCount, 2);
  assert.equal(merged.items['Bosses/A'].checkedDate, '2026-12-01');
  assert.equal(merged.items['Bosses/B'].checkedDate, '2026-12-21');
  assert.equal(merged.items['Bosses/B'].publicArchive.query, 'npc:2 OR npc:3');

  assert.throws(
    () =>
      mergePartialRefreshIndex({
        existingIndex,
        allTracked,
        refreshedByKey,
        cacheTarget: 'osrs-244_2027-01-01',
        today: '2026-12-21',
      }),
    /cacheTarget change/,
  );

  assert.throws(
    () =>
      mergePartialRefreshIndex({
        existingIndex,
        allTracked: [...allTracked, { key: 'Bosses/C' }],
        refreshedByKey,
        cacheTarget: 'osrs-243_2026-12-09',
        today: '2026-12-21',
      }),
    /unrefreshed item "Bosses\/C" is missing/,
  );
});

test('validateLedger throws if an explicit censusPath does not exist', async () => {
  const { validateLedger } = await import(checkerUrl);
  const dir = makeFixture();
  try {
    assert.throws(
      () => validateLedger({ repoRoot: dir, censusPath: path.join(dir, 'does-not-exist.json') }),
      /Missing census summary file/,
    );
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('supports rsprox.com UUID recording IDs and dual-archive rsproxCom generated-index summaries', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const { queryRsproxCom } = await import(refreshUrl);

  const uuid = 'e6a7fb89742846ab9310683e0a033f3b';
  const mockFetch = async url => {
    if (url.includes('/search?')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          count: 102,
          results: [{ recording: uuid, tick: 1384, kind: 'message', text: 'The gemstone crab burrows away' }],
        }),
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({
        recording: { name: uuid, revision: 243, start_time: '2026-12-01T22:18:36', world_type: 'normal' },
      }),
    };
  };
  const comSummary = await queryRsproxCom('Bosses/Gemstone Crab', 'Gemstone Crab', 'normal', { fetchImpl: mockFetch, baseDelayMs: 1 });
  assert.equal(comSummary.eventHits, 102);
  assert.equal(comSummary.qualifyingRecordings, 1);
  assert.equal(comSummary.newestQualifyingId, `rsprox.com:${uuid}`);
  assert.equal(comSummary.newestQualifyingRevision, 243);
  assert.equal(comSummary.newestQualifyingDate, '2026-12-01');

  const dOk = makeFixture(({ parity, generated }) => {
    parity.aspects[0].rsprox[0].id = `rsprox.com:${uuid}`;
    parity.aspects[0].rsprox[0].revision = 243;
    parity.aspects[0].rsprox[0].captureDate = '2026-12-01';
    parity.aspects[0].rsprox[0].worldActivity = 'normal';
    generated.items['Bosses/Sample Boss'].rsproxCom = comSummary;
  });
  try {
    const res = validateLedger({ repoRoot: dOk });
    assert.equal(res.trackedItems.length, 1);
    const report = formatReport(res);
    assert.match(report, /rsprox\.com/);
  } finally {
    fs.rmSync(dOk, { recursive: true, force: true });
  }
});

test('validates the real repository parity ledger, generated index, live census, and protocol ledger', async () => {
  const { validateLedger } = await import(checkerUrl);
  const { buildCensusSummary } = await import(censusUrl);
  const repoRoot = path.resolve(__dirname, '..');
  const progress = JSON.parse(fs.readFileSync(path.join(repoRoot, 'docs', 'progress', 'osrs-progress.json'), 'utf8'));
  const totalItems = progress.categories.reduce((sum, c) => sum + c.items.length, 0);
  const res = validateLedger({ repoRoot });
  assert.equal(res.trackedItems.length, totalItems);
  assert.equal(res.untrackedItems.length, 0);
  assert.ok(res.censusSummary !== null);
  assert.ok(res.protocolAndEngine !== null);
  const recomputed = buildCensusSummary(repoRoot);
  assert.deepEqual(res.censusSummary, recomputed);

  // CLI prints deterministic JSON and rejects unknown flags with exit code 2
  const censusCliPath = path.resolve(__dirname, 'run-parity-censuses.mjs');
  const cliOut = execFileSync(process.execPath, [censusCliPath], { encoding: 'utf8' });
  assert.deepEqual(JSON.parse(cliOut), recomputed);
  assert.throws(
    () => execFileSync(process.execPath, [censusCliPath, '--bogus'], { stdio: 'pipe' }),
    err => err.status === 2,
  );
});
