const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');

const checkerPath = path.join(__dirname, 'check-parity-ledger.mjs');
const checkerUrl = pathToFileURL(checkerPath).href;
const SAMPLE_SHA = '3994a896bf35357013b85b170e0f9c650de71ee7';

function makeFixture(shardOverride, { fileName = 'bosses.json', rawText = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parity-ledger-test-'));
  fs.mkdirSync(path.join(dir, 'docs', 'progress'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'docs', 'parity', 'features'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'server', 'plugins', 'bosses'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'server', 'tests'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'server', 'target.txt'), 'osrs-243_2026-12-09\n');
  fs.writeFileSync(path.join(dir, 'server', 'plugins', 'bosses', 'Sample.plugin.js'), '// sample\n');
  fs.writeFileSync(path.join(dir, 'server', 'tests', 'sample.test.cjs'), '// test\n');
  fs.writeFileSync(path.join(dir, 'docs', 'sample.md'), '# Sample\n');
  fs.writeFileSync(
    path.join(dir, 'docs', 'progress', 'osrs-progress.json'),
    JSON.stringify({
      categories: [
        {
          name: 'Bosses',
          items: [{ name: 'Sample Boss' }, { name: 'Second Boss' }],
        },
      ],
    }),
  );

  const baseShard = {
    schemaVersion: 1,
    category: 'Bosses',
    coverageMode: 'pilot',
    updated: '2026-12-20',
    items: [
      {
        name: 'Sample Boss',
        targetMode: 'normal',
        wiki: {
          url: 'https://oldschool.runescape.wiki/w/Sample_Boss',
          revid: 123456,
          lastCheckedDate: '2026-12-20',
          latestChangeDate: '2025-06-01',
          conflicts: [],
        },
        publicArchiveCheck: {
          checkedDate: '2026-12-20',
          query: 'npc:1234',
          totalHits: 2,
          qualifyingHits: 1,
          newestQualifyingId: '2000',
          newestQualifyingDate: '2026-01-10',
        },
        code: {
          files: ['server/plugins/bosses/Sample.plugin.js'],
          tests: ['server/tests/sample.test.cjs'],
          docs: ['docs/sample.md'],
          verifiedCommit: SAMPLE_SHA,
          verifiedCacheTarget: 'osrs-243_2026-12-09',
          prs: [100],
        },
        captureRequest: {
          needed: false,
          targetMode: 'normal',
          searchHints: ['npc:1234'],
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
    ],
  };

  const outPath = path.join(dir, 'docs', 'parity', 'features', fileName);
  if (rawText !== null) {
    fs.writeFileSync(outPath, rawText);
  } else {
    const shard = shardOverride ? shardOverride(baseShard) : baseShard;
    fs.writeFileSync(outPath, JSON.stringify(shard, null, 2));
  }
  return dir;
}

test('accepts valid audited rsprox-full shard and formats all report sections', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const dir = makeFixture(shard => {
    shard.items[0].captureRequest.needed = true;
    shard.items[0].captureRequest.steps = ['Record logout during fight'];
    shard.items[0].aspects.push({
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
    return shard;
  });
  try {
    const res = validateLedger({ repoRoot: dir });
    assert.equal(res.shards.length, 1);
    const report = formatReport(res);
    assert.match(report, /RSProx Full \(Audited\):\s+1\/2 \(50\.0%\)/);
    assert.match(report, /Capture Ready Queue .*1 items/);
    assert.match(report, /\* Record logout during fight/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects audited provenance without audit record {ref, date}', async () => {
  const { validateLedger } = await import(checkerUrl);
  const dir = makeFixture(shard => {
    delete shard.items[0].aspects[0].audit;
    return shard;
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: dir }), /provenance "audited" requires an audit object/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects seeded-from-pr claiming rsprox-full', async () => {
  const { validateLedger } = await import(checkerUrl);
  const dir = makeFixture(shard => {
    shard.items[0].aspects[0].provenance = 'seeded-from-pr';
    delete shard.items[0].aspects[0].audit;
    return shard;
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: dir }), /rsprox-full requires provenance "audited"/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('enforces strict worldQualifiesForMode allowlist across all modes', async () => {
  const { worldQualifiesForMode } = await import(checkerUrl);
  // Normal allowlist
  for (const ok of ['-', 'normal', 'main world', 'main game', 'normal world 405', 'Trade - Members', 'Forestry', '2000 skill total']) {
    assert.equal(worldQualifiesForMode(ok, 'normal'), true, `expected normal allow: ${ok}`);
  }
  for (const bad of ['Leagues VI', 'Grid Master:Ent Totems', 'Speedrunning World', 'PvP World', 'High Risk World', 'Fresh Start World', 'Trailblazer Reloaded', 'ToA FFA', 'unknown']) {
    assert.equal(worldQualifiesForMode(bad, 'normal'), false, `expected normal reject: ${bad}`);
  }
  // Mode-specific allowlists
  assert.equal(worldQualifiesForMode('Leagues VI', 'leagues'), true);
  assert.equal(worldQualifiesForMode('Leagues VI', 'f2p'), false);
  assert.equal(worldQualifiesForMode('Leagues VI', 'pvp'), false);
  assert.equal(worldQualifiesForMode('PvP World', 'pvp'), true);
  assert.equal(worldQualifiesForMode('Trade - Free', 'f2p'), true);
  assert.equal(worldQualifiesForMode('Deadman', 'deadman'), true);
  assert.equal(worldQualifiesForMode('Leagues VI', 'other'), false);
  assert.equal(worldQualifiesForMode('anything', 'other'), false);
});

test('blocks targetMode bypasses and excludes cross-mode variants from main scorecard', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const badOther = makeFixture(shard => {
    shard.items[0].aspects[0].targetMode = 'other';
    return shard;
  });
  const leaguesVariant = makeFixture(shard => {
    shard.items[0].aspects.push({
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
      uncovered: ['doc cleanup'],
    });
    return shard;
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: badOther }), /must match item\.targetMode/);
    const report = formatReport(validateLedger({ repoRoot: leaguesVariant }));
    assert.match(report, /main-mode: 1, mode-variants: 1/);
    assert.match(report, /RSProx Partial\+:\s+1\/1 \(100\.0%\)/);
  } finally {
    fs.rmSync(badOther, { recursive: true, force: true });
    fs.rmSync(leaguesVariant, { recursive: true, force: true });
  }
});

test('rejects rsprox-partial backed only by non-qualifying capture', async () => {
  const { validateLedger } = await import(checkerUrl);
  const dir = makeFixture(shard => {
    shard.items[0].aspects[0].state = 'rsprox-partial';
    shard.items[0].aspects[0].rsprox[0].worldActivity = 'Grid Master';
    shard.items[0].aspects[0].rsprox[0].qualifiesForTargetMode = false;
    return shard;
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: dir }), /rsprox-partial requires at least one qualifying RSProx capture/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects rsprox-full when Wiki Changes post-dates capture, unless wikiChangeReviewed covers it', async () => {
  const { validateLedger } = await import(checkerUrl);
  const dir1 = makeFixture(shard => {
    shard.items[0].wiki.latestChangeDate = '2026-08-05';
    return shard;
  });
  const dir2 = makeFixture(shard => {
    shard.items[0].wiki.latestChangeDate = '2026-08-05';
    shard.items[0].aspects[0].wikiChangeReviewed = {
      reviewedDate: '2026-12-20',
      latestChangeDate: '2026-08-05',
      reason: 'Change affected drop table only, not combat loop.',
    };
    return shard;
  });
  try {
    assert.throws(() => validateLedger({ repoRoot: dir1 }), /captureDate >= wiki\.latestChangeDate/);
    assert.doesNotThrow(() => validateLedger({ repoRoot: dir2 }));
  } finally {
    fs.rmSync(dir1, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test('flags undated qualifying captures as stale-suspect and tracks Wiki staleness per aspect', async () => {
  const { validateLedger, formatReport } = await import(checkerUrl);
  const dir = makeFixture(shard => {
    shard.items[0].wiki.latestChangeDate = '2025-08-27';
    shard.items[0].aspects[0].state = 'rsprox-partial';
    shard.items[0].aspects[0].provenance = 'seeded-from-docs';
    delete shard.items[0].aspects[0].audit;
    shard.items[0].aspects[0].rsprox[0].captureDate = '2024-10-30';
    shard.items[0].aspects.push(
      {
        id: 'leagues-variant',
        name: 'Leagues variant',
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
      },
      {
        id: 'undated-normal',
        name: 'Undated normal aspect',
        state: 'rsprox-partial',
        provenance: 'seeded-from-docs',
        targetMode: 'normal',
        rsprox: [
          {
            id: '241/911521',
            visibility: 'local',
            revision: 241,
            captureDate: null,
            worldActivity: 'normal world 405',
            qualifiesForTargetMode: true,
            covered: ['regen ticks'],
          },
        ],
        uncovered: ['dive pause'],
      },
    );
    return shard;
  });
  try {
    const report = formatReport(validateLedger({ repoRoot: dir }));
    assert.match(report, /Sample Boss#combat: Wiki changed 2025-08-27 > newest dated capture 2024-10-30/);
    assert.match(report, /Sample Boss#undated-normal: Wiki changed 2025-08-27; qualifying capture date unknown/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('rejects forbidden paths, URIs, raw transcripts, and private Discord links', async () => {
  const { validateLedger } = await import(checkerUrl);
  const samples = [
    ['raw transcript path', 'See rsprox_transcripts/241/911521.txt'],
    ['Windows backslash drive', 'C:\\Users\\alice\\capture.txt'],
    ['Windows forward-slash drive', 'C:/Users/alice/capture.txt'],
    ['UNC path', '\\\\fileserver\\share\\log.txt'],
    ['file URI', 'file:///home/alice/capture.txt'],
    ['home tilde path', '~/captures/run.txt'],
    ['private Discord link', 'https://discord.com/channels/12345/67890/11111'],
    ['legacy discordapp link', 'https://discordapp.com/channels/12345/67890/11111'],
    ['media discordapp link', 'https://media.discordapp.net/attachments/1/2/log.txt'],
    ['equals-prefixed drive path', 'path=C:/Users/alice/capture.txt'],
    ['colon-prefixed home path', 'file:/Users/alice/capture.txt'],
  ];
  for (const [name, bad] of samples) {
    const dir = makeFixture(shard => {
      shard.items[0].aspects[0].notes = bad;
      return shard;
    });
    try {
      assert.throws(() => validateLedger({ repoRoot: dir }), /contains forbidden/, `should reject ${name}`);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('rejects filename mismatch, directory paths, bad SHA, bad calendar date, future date, and BOM', async () => {
  const { validateLedger } = await import(checkerUrl);
  const checks = [
    [makeFixture(null, { fileName: 'raids.json' }), /filename must match category slug/],
    [makeFixture(s => { s.items[0].code.files.push('server/plugins/bosses'); return s; }), /not a regular file/],
    [makeFixture(s => { s.items[0].code.verifiedCommit = '3994a89'; return s; }), /40-char lowercase git SHA/],
    [makeFixture(s => { s.updated = '2026-02-30'; return s; }), /invalid calendar date/],
    [makeFixture(s => { s.updated = '2099-01-01'; return s; }), /in the future/],
    [makeFixture(null, { rawText: '\ufeff{}' }), /UTF-8 BOM/],
    [makeFixture(s => { s.items[0].aspects[0].state = 'known-divergence'; return s; }), /requires a non-empty notes/],
    [makeFixture(s => { s.items[0].aspects[0].state = 'unimplemented'; return s; }), /cannot carry qualifying RSProx captures/],
    [makeFixture(s => { s.coverageMode = 'complete'; return s; }), /missing osrs-progress\.json items: Second Boss/],
    [makeFixture(s => { s.items[0].aspects[0].rsprox[0].id = '243/930108'; s.items[0].aspects[0].rsprox[0].revision = 227; return s; }), /id revision prefix \(243\) must match revision \(227\)/],
    [makeFixture(s => { s.items[0].aspects[0].wikiChangeReviewed = { reviewedDate: '2025-01-01', latestChangeDate: '2025-06-01', reason: 'test' }; return s; }), /reviewedDate .* cannot predate latestChangeDate/],
  ];
  for (const [dir, pattern] of checks) {
    try {
      assert.throws(() => validateLedger({ repoRoot: dir }), pattern);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('detects drift across files, tests, and docs, and reports skipped drift explicitly', async (t) => {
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

    // Update verifiedCommit to real commit, then modify only a test file
    const shardPath = path.join(dir, 'docs', 'parity', 'features', 'bosses.json');
    const shard = JSON.parse(fs.readFileSync(shardPath, 'utf8'));
    shard.items[0].code.verifiedCommit = firstSha;
    fs.writeFileSync(shardPath, JSON.stringify(shard, null, 2));
    fs.appendFileSync(path.join(dir, 'server', 'tests', 'sample.test.cjs'), '// updated\n');
    git(['add', '.']);
    git(['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'touch test']);

    const withDrift = validateLedger({ repoRoot: dir, checkDrift: true });
    assert.equal(withDrift.driftWarnings.length, 1);
    assert.match(withDrift.driftWarnings[0], /1 bound file\(s\) changed/);

    // Unknown SHA should appear in driftSkipped rather than failing silently
    shard.items[0].code.verifiedCommit = '0'.repeat(40);
    fs.writeFileSync(shardPath, JSON.stringify(shard, null, 2));
    const skipped = validateLedger({ repoRoot: dir, checkDrift: true });
    assert.equal(skipped.driftSkipped.length, 1);
    assert.match(skipped.driftSkipped[0], /not in local history/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CLI rejects unknown flags with exit code 2', () => {
  assert.throws(
    () => execFileSync(process.execPath, [checkerPath, '--chek-drift'], { stdio: 'pipe' }),
    err => err.status === 2,
  );
});

test('schema.json stays in sync with validator exported constants', async () => {
  const mod = await import(checkerUrl);
  const schema = JSON.parse(
    fs.readFileSync(path.resolve(__dirname, '..', 'docs', 'parity', 'schema.json'), 'utf8'),
  );
  assert.deepEqual(schema.required, ['schemaVersion', 'category', 'coverageMode', 'updated', 'items']);
  assert.deepEqual(schema.$defs.parityState.enum, [...mod.VALID_STATES]);
  assert.deepEqual(schema.$defs.provenance.enum, [...mod.VALID_PROVENANCE]);
  assert.deepEqual(schema.$defs.targetMode.enum, [...mod.VALID_TARGET_MODES]);
  assert.deepEqual(schema.properties.coverageMode.enum, [...mod.VALID_COVERAGE_MODES]);
});

test('validates the real repository parity shards', async () => {
  const { validateLedger } = await import(checkerUrl);
  const repoRoot = path.resolve(__dirname, '..');
  const res = validateLedger({ repoRoot });
  assert.ok(res.shards.length >= 2);
});
