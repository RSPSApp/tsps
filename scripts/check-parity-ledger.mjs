import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ASPECT_ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const RECORDING_ID_RE = /^(?:(?:\d{3}\/)?[0-9]{1,8}|local [0-9T-]{8,20}|unnumbered-local:[a-z0-9-]+)$/;
const PUBLIC_NUMERIC_ID_RE = /^[0-9]{1,8}$/;
const COMMIT_SHA_RE = /^[0-9a-f]{40}$/;
const CACHE_TARGET_RE = /^osrs-\d+_\d{4}-\d{2}-\d{2}$/;
const WIKI_URL_RE = /^https:\/\/oldschool\.runescape\.wiki\/w\/.+/;
const PUBLIC_URL_RE = /^https?:\/\//i;

const FORBIDDEN_PATTERNS = [
  { label: 'Windows drive path', re: /(?:^|[\s"'`(=:])[A-Za-z]:[\\/]/ },
  { label: 'UNC path', re: /(?:^|[\s"'`(=:])\\\\[^\\\s]+\\[^\\\s]+/ },
  { label: 'file URI', re: /\bfile:\/\/\//i },
  { label: 'local home directory path', re: /(?:^|[\s"'`(=:])(?:~\/|\/(?:Users|home)\/)/ },
  { label: 'raw transcript directory path', re: /rsprox_transcripts\//i },
  { label: 'raw transcript tick line', re: /\[\d+\]\s+(?:npc|player)=\(index=\d+/i },
  {
    label: 'private Discord link',
    re: /https?:\/\/(?:(?:canary|ptb)\.)?(?:discord(?:app)?\.com\/channels\/|cdn\.discordapp\.com\/|media\.discordapp\.net\/)/i,
  },
];

const NORMAL_WORLD_ALLOWLIST = [
  /^-$/,
  /^normal(?:\s+(?:members\s+)?world(?:\s+\d+)?)?$/i,
  /^main(?:\s+game)?(?:\s+world(?:\s+\d+)?)?$/i,
  /^ordinary(?:\s+members'?[\s]+world)?$/i,
  /^members$/i,
  /^free$/i,
  /^trade\s*-\s*(?:free|members)$/i,
  /^forestry$/i,
  /^\d+\s+skill\s+total$/i,
];

const LEAGUES_WORLD_ALLOWLIST = [
  /\bleagues?\b/i,
  /\btrailblazer\b/i,
  /\bshattered\s+relics\b/i,
  /\braging\s+echoes\b/i,
  /\bdemonic\s+pacts\b/i,
  /\btwisted\s+league\b/i,
];

const DEADMAN_WORLD_ALLOWLIST = [/\b(?:deadman|dmm)\b/i];
const PVP_WORLD_ALLOWLIST = [/\bpvp\b/i];
const F2P_WORLD_ALLOWLIST = [/^(?:free|f2p|trade\s*-\s*free)$/i];
const NON_STANDARD_FOR_PVP_F2P_RE = /\b(leagues?|deadman|dmm|grid\s*master|beta|tournament|speedrun)/i;

export const VALID_COVERAGE_MODES = new Set(['pilot', 'complete']);
export const VALID_STATES = new Set([
  'unimplemented',
  'unverified',
  'cache-verified',
  'wiki-verified',
  'rsprox-partial',
  'rsprox-full',
  'known-divergence',
  'stale',
]);
export const VALID_PROVENANCE = new Set(['seeded-from-pr', 'seeded-from-docs', 'audited']);
export const VALID_TARGET_MODES = new Set(['normal', 'leagues', 'deadman', 'pvp', 'f2p', 'other']);
export const VALID_VISIBILITY = new Set(['public', 'local']);

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertExactKeys(obj, allowed, label) {
  assert.ok(isPlainObject(obj), `${label}: must be an object`);
  const allowedSet = new Set(allowed);
  for (const key of Object.keys(obj)) {
    assert.ok(allowedSet.has(key), `${label}: unexpected property "${key}"`);
  }
}

function readJsonStrict(filePath, label) {
  const raw = readFileSync(filePath, 'utf8');
  if (raw.charCodeAt(0) === 0xfeff) {
    assert.fail(`${label}: file starts with a UTF-8 BOM (save as UTF-8 without BOM)`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    assert.fail(`${label}: invalid JSON (${err.message})`);
  }
}

function maxAllowedIsoDate() {
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  return tomorrow.toISOString().slice(0, 10);
}

function assertIsoDate(value, label, { allowFuture = false } = {}) {
  assert.ok(typeof value === 'string' && ISO_DATE_RE.test(value), `${label}: expected YYYY-MM-DD date`);
  const parsed = new Date(`${value}T00:00:00Z`);
  assert.ok(
    !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value),
    `${label}: invalid calendar date "${value}"`,
  );
  if (!allowFuture) {
    const ceiling = maxAllowedIsoDate();
    assert.ok(value <= ceiling, `${label}: date "${value}" is in the future (after ${ceiling})`);
  }
}

function assertSafeStrings(value, label) {
  if (typeof value === 'string') {
    for (const { label: patLabel, re } of FORBIDDEN_PATTERNS) {
      assert.ok(!re.test(value), `${label}: contains forbidden ${patLabel}`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      assertSafeStrings(value[i], `${label}[${i}]`);
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const [k, v] of Object.entries(value)) {
      assertSafeStrings(v, `${label}.${k}`);
    }
  }
}

function assertExactCasePathExists(relPath, repoRoot, label) {
  assert.ok(typeof relPath === 'string' && relPath.length > 0, `${label}: empty path`);
  assert.ok(!relPath.includes('\\'), `${label}: use forward slashes in "${relPath}"`);
  assert.ok(!relPath.startsWith('/') && !path.isAbsolute(relPath), `${label}: path must be repo-relative "${relPath}"`);
  const segments = relPath.split('/');
  assert.ok(!segments.includes('..') && !segments.includes('') && !segments.includes('.'), `${label}: invalid path segment in "${relPath}"`);

  let cur = repoRoot;
  for (const seg of segments) {
    assert.ok(existsSync(cur), `${label}: referenced file does not exist "${relPath}"`);
    const entries = readdirSync(cur);
    assert.ok(entries.includes(seg), `${label}: referenced file does not exist with exact case "${relPath}"`);
    cur = path.join(cur, seg);
  }
  const st = statSync(cur);
  assert.ok(st.isFile(), `${label}: referenced path is not a regular file "${relPath}"`);
}

export function categoryToSlug(category) {
  return category
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function worldQualifiesForMode(worldActivity, targetMode) {
  const trimmed = typeof worldActivity === 'string' ? worldActivity.trim() : '';
  if (!trimmed) return false;
  if (targetMode === 'normal') {
    return NORMAL_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'leagues') {
    return LEAGUES_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'deadman') {
    return DEADMAN_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'pvp') {
    return !NON_STANDARD_FOR_PVP_F2P_RE.test(trimmed) && PVP_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  if (targetMode === 'f2p') {
    return !NON_STANDARD_FOR_PVP_F2P_RE.test(trimmed) && F2P_WORLD_ALLOWLIST.some(re => re.test(trimmed));
  }
  return false;
}

function checkGitAvailable(root) {
  try {
    execFileSync('git', ['--version'], { cwd: root, stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function isShallowRepo(root) {
  try {
    const out = execFileSync('git', ['rev-parse', '--is-shallow-repository'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
    return out === 'true';
  } catch {
    return false;
  }
}

export function validateLedger({ repoRoot, parityDir, progressPath, checkDrift = false } = {}) {
  const root = repoRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const resolvedParityDir = parityDir ?? path.join(root, 'docs', 'parity');
  const featuresDir = path.join(resolvedParityDir, 'features');
  const resolvedProgressPath = progressPath ?? path.join(root, 'docs', 'progress', 'osrs-progress.json');

  assert.ok(existsSync(resolvedProgressPath), `Missing progress inventory: ${resolvedProgressPath}`);
  assert.ok(existsSync(featuresDir), `Missing parity features directory: ${featuresDir}`);

  const progress = readJsonStrict(resolvedProgressPath, 'docs/progress/osrs-progress.json');
  const progressByCategory = new Map();
  for (const cat of progress.categories) {
    progressByCategory.set(cat.name, new Set(cat.items.map(item => item.name)));
  }

  const targetTxtPath = path.join(root, 'server', 'target.txt');
  const currentCacheTarget = existsSync(targetTxtPath) ? readFileSync(targetTxtPath, 'utf8').trim() : null;

  const shardFiles = readdirSync(featuresDir)
    .filter(name => name.endsWith('.json'))
    .sort();
  assert.ok(shardFiles.length > 0, `No feature parity shards found in ${featuresDir}`);

  const gitAvailable = checkDrift ? checkGitAvailable(root) : false;
  const shallow = checkDrift && gitAvailable ? isShallowRepo(root) : false;

  const seenCategories = new Set();
  const shards = [];
  const driftWarnings = [];
  const driftSkipped = [];

  for (const fileName of shardFiles) {
    const shardPath = path.join(featuresDir, fileName);
    const shardLabel = `features/${fileName}`;
    const shard = readJsonStrict(shardPath, shardLabel);

    assertSafeStrings(shard, shardLabel);
    assertExactKeys(shard, ['$schema', 'schemaVersion', 'category', 'coverageMode', 'updated', 'items'], shardLabel);
    if (shard.$schema !== undefined) {
      assert.ok(typeof shard.$schema === 'string' && shard.$schema.trim().length > 0, `${shardLabel}.$schema: non-empty string`);
    }
    assert.equal(shard.schemaVersion, 1, `${shardLabel}: schemaVersion must be 1`);
    assert.ok(typeof shard.category === 'string' && shard.category.trim().length > 0, `${shardLabel}: invalid category`);
    assert.ok(progressByCategory.has(shard.category), `${shardLabel}: unknown category "${shard.category}" not in osrs-progress.json`);
    assert.ok(!seenCategories.has(shard.category), `${shardLabel}: duplicate shard for category "${shard.category}"`);
    seenCategories.add(shard.category);

    const expectedFileName = `${categoryToSlug(shard.category)}.json`;
    assert.equal(fileName, expectedFileName, `${shardLabel}: filename must match category slug "${expectedFileName}"`);

    assert.ok(VALID_COVERAGE_MODES.has(shard.coverageMode), `${shardLabel}: invalid coverageMode "${shard.coverageMode}"`);
    assertIsoDate(shard.updated, `${shardLabel}.updated`);
    assert.ok(Array.isArray(shard.items) && shard.items.length > 0, `${shardLabel}: items must be a non-empty array`);

    const allowedItems = progressByCategory.get(shard.category);
    const seenItems = new Set();

    for (const item of shard.items) {
      const itemLabel = `${shardLabel}/${item?.name ?? '<unnamed>'}`;
      assertExactKeys(
        item,
        ['name', 'targetMode', 'wiki', 'publicArchiveCheck', 'code', 'captureRequest', 'aspects'],
        itemLabel,
      );
      assert.ok(typeof item.name === 'string' && item.name.trim().length > 0, `${itemLabel}: invalid name`);
      assert.ok(allowedItems.has(item.name), `${itemLabel}: item not found in osrs-progress.json category "${shard.category}"`);
      assert.ok(!seenItems.has(item.name), `${itemLabel}: duplicate item`);
      seenItems.add(item.name);
      assert.ok(VALID_TARGET_MODES.has(item.targetMode), `${itemLabel}: invalid targetMode "${item.targetMode}"`);

      // Wiki metadata
      assertExactKeys(item.wiki, ['url', 'revid', 'lastCheckedDate', 'latestChangeDate', 'conflicts'], `${itemLabel}.wiki`);
      assert.ok(typeof item.wiki.url === 'string' && WIKI_URL_RE.test(item.wiki.url), `${itemLabel}.wiki.url: invalid OSRS Wiki URL`);
      if (item.wiki.revid !== undefined && item.wiki.revid !== null) {
        assert.ok(Number.isInteger(item.wiki.revid) && item.wiki.revid >= 1, `${itemLabel}.wiki.revid: must be positive integer or null`);
      }
      assertIsoDate(item.wiki.lastCheckedDate, `${itemLabel}.wiki.lastCheckedDate`);
      if (item.wiki.latestChangeDate !== null) {
        assertIsoDate(item.wiki.latestChangeDate, `${itemLabel}.wiki.latestChangeDate`);
      }
      assert.ok(
        Array.isArray(item.wiki.conflicts) && item.wiki.conflicts.every(v => typeof v === 'string' && v.trim().length > 0),
        `${itemLabel}.wiki.conflicts: must be array of non-empty strings`,
      );

      // Public archive check metadata
      const pac = item.publicArchiveCheck;
      assertExactKeys(
        pac,
        ['checkedDate', 'query', 'totalHits', 'qualifyingHits', 'newestQualifyingId', 'newestQualifyingDate'],
        `${itemLabel}.publicArchiveCheck`,
      );
      assertIsoDate(pac.checkedDate, `${itemLabel}.publicArchiveCheck.checkedDate`);
      assert.ok(typeof pac.query === 'string' && pac.query.trim().length > 0, `${itemLabel}.publicArchiveCheck.query: required`);
      assert.ok(Number.isInteger(pac.totalHits) && pac.totalHits >= 0, `${itemLabel}.publicArchiveCheck.totalHits: non-negative integer`);
      assert.ok(
        Number.isInteger(pac.qualifyingHits) && pac.qualifyingHits >= 0 && pac.qualifyingHits <= pac.totalHits,
        `${itemLabel}.publicArchiveCheck.qualifyingHits: must be in [0, totalHits]`,
      );
      if (pac.qualifyingHits === 0) {
        assert.equal(pac.newestQualifyingId, null, `${itemLabel}.publicArchiveCheck: newestQualifyingId must be null when qualifyingHits is 0`);
        assert.equal(pac.newestQualifyingDate, null, `${itemLabel}.publicArchiveCheck: newestQualifyingDate must be null when qualifyingHits is 0`);
      } else {
        if (pac.newestQualifyingId !== null) {
          assert.ok(typeof pac.newestQualifyingId === 'string' && PUBLIC_NUMERIC_ID_RE.test(pac.newestQualifyingId), `${itemLabel}.publicArchiveCheck.newestQualifyingId: invalid id`);
        }
        if (pac.newestQualifyingDate !== null) {
          assertIsoDate(pac.newestQualifyingDate, `${itemLabel}.publicArchiveCheck.newestQualifyingDate`);
          assert.ok(
            pac.newestQualifyingDate <= pac.checkedDate,
            `${itemLabel}.publicArchiveCheck: newestQualifyingDate (${pac.newestQualifyingDate}) cannot be after checkedDate (${pac.checkedDate})`,
          );
        }
      }

      // Code binding
      const code = item.code;
      assertExactKeys(code, ['files', 'tests', 'docs', 'verifiedCommit', 'verifiedCacheTarget', 'prs'], `${itemLabel}.code`);
      for (const field of ['files', 'tests', 'docs']) {
        assert.ok(Array.isArray(code[field]), `${itemLabel}.code.${field}: must be array`);
        for (let i = 0; i < code[field].length; i += 1) {
          assertExactCasePathExists(code[field][i], root, `${itemLabel}.code.${field}[${i}]`);
        }
      }
      assert.ok(typeof code.verifiedCommit === 'string' && COMMIT_SHA_RE.test(code.verifiedCommit), `${itemLabel}.code.verifiedCommit: expected 40-char lowercase git SHA`);
      assert.ok(
        typeof code.verifiedCacheTarget === 'string' && CACHE_TARGET_RE.test(code.verifiedCacheTarget),
        `${itemLabel}.code.verifiedCacheTarget: expected format osrs-<rev>_YYYY-MM-DD`,
      );
      assert.ok(
        Array.isArray(code.prs) && code.prs.every(n => Number.isInteger(n) && n >= 1),
        `${itemLabel}.code.prs: must be array of positive integer PR numbers`,
      );

      if (checkDrift) {
        if (currentCacheTarget && code.verifiedCacheTarget !== currentCacheTarget) {
          driftWarnings.push(`${itemLabel}: cache target drift (${code.verifiedCacheTarget} != ${currentCacheTarget})`);
        }
        if (!gitAvailable) {
          driftSkipped.push(`${itemLabel}: git unavailable on PATH`);
        } else {
          let commitPresent = false;
          try {
            execFileSync('git', ['cat-file', '-e', `${code.verifiedCommit}^{commit}`], { cwd: root, stdio: 'pipe' });
            commitPresent = true;
          } catch {
            driftSkipped.push(
              `${itemLabel}: verifiedCommit ${code.verifiedCommit.slice(0, 12)} not in local history${shallow ? ' (shallow clone)' : ''}`,
            );
          }
          if (commitPresent) {
            const boundPaths = [...code.files, ...code.tests, ...code.docs];
            if (boundPaths.length > 0) {
              const changed = execFileSync(
                'git',
                ['diff', '--name-only', `${code.verifiedCommit}..HEAD`, '--', ...boundPaths],
                { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
              ).trim();
              if (changed) {
                const count = changed.split(/\r?\n/).length;
                driftWarnings.push(`${itemLabel}: ${count} bound file(s) changed since ${code.verifiedCommit.slice(0, 12)}`);
              }
            }
          }
        }
      }

      // Capture request
      const cr = item.captureRequest;
      assertExactKeys(cr, ['needed', 'targetMode', 'searchHints', 'steps'], `${itemLabel}.captureRequest`);
      assert.equal(typeof cr.needed, 'boolean', `${itemLabel}.captureRequest.needed: boolean required`);
      assert.ok(VALID_TARGET_MODES.has(cr.targetMode), `${itemLabel}.captureRequest.targetMode: invalid`);
      assert.ok(Array.isArray(cr.searchHints) && cr.searchHints.every(s => typeof s === 'string' && s.trim().length > 0), `${itemLabel}.captureRequest.searchHints: invalid`);
      assert.ok(Array.isArray(cr.steps) && cr.steps.every(s => typeof s === 'string' && s.trim().length > 0), `${itemLabel}.captureRequest.steps: invalid`);
      if (cr.needed) {
        assert.ok(cr.searchHints.length > 0, `${itemLabel}.captureRequest: searchHints required when needed=true`);
        assert.ok(cr.steps.length > 0, `${itemLabel}.captureRequest: steps required when needed=true`);
      }

      // Aspects
      assert.ok(Array.isArray(item.aspects) && item.aspects.length > 0, `${itemLabel}.aspects: non-empty array required`);
      const seenAspects = new Set();

      for (const aspect of item.aspects) {
        const aspectLabel = `${itemLabel}#${aspect?.id ?? '<unnamed>'}`;
        assertExactKeys(
          aspect,
          ['id', 'name', 'state', 'provenance', 'targetMode', 'audit', 'wikiChangeReviewed', 'rsprox', 'uncovered', 'notes'],
          aspectLabel,
        );
        assert.ok(typeof aspect.id === 'string' && ASPECT_ID_RE.test(aspect.id), `${aspectLabel}: invalid id`);
        assert.ok(!seenAspects.has(aspect.id), `${aspectLabel}: duplicate aspect id`);
        seenAspects.add(aspect.id);
        assert.ok(typeof aspect.name === 'string' && aspect.name.trim().length > 0, `${aspectLabel}: invalid name`);
        assert.ok(VALID_STATES.has(aspect.state), `${aspectLabel}: invalid state "${aspect.state}"`);
        assert.ok(VALID_PROVENANCE.has(aspect.provenance), `${aspectLabel}: invalid provenance "${aspect.provenance}"`);
        assert.ok(VALID_TARGET_MODES.has(aspect.targetMode), `${aspectLabel}: invalid targetMode "${aspect.targetMode}"`);
        assert.ok(
          aspect.targetMode === item.targetMode || (item.targetMode === 'normal' && aspect.targetMode === 'leagues'),
          `${aspectLabel}: aspect.targetMode "${aspect.targetMode}" must match item.targetMode "${item.targetMode}" (except leagues variants inside a normal item)`,
        );
        assert.ok(Array.isArray(aspect.uncovered) && aspect.uncovered.every(s => typeof s === 'string' && s.trim().length > 0), `${aspectLabel}.uncovered: must be array of non-empty strings`);
        if (aspect.notes !== undefined) {
          assert.equal(typeof aspect.notes, 'string', `${aspectLabel}.notes: must be string`);
        }

        if (aspect.audit !== undefined) {
          assertExactKeys(aspect.audit, ['ref', 'date'], `${aspectLabel}.audit`);
          assert.ok(typeof aspect.audit.ref === 'string' && aspect.audit.ref.trim().length > 0, `${aspectLabel}.audit.ref: required`);
          assertIsoDate(aspect.audit.date, `${aspectLabel}.audit.date`);
        }
        if (aspect.provenance === 'audited') {
          assert.ok(aspect.audit !== undefined, `${aspectLabel}: provenance "audited" requires an audit object {ref, date}`);
        }

        if (aspect.wikiChangeReviewed !== undefined) {
          assertExactKeys(aspect.wikiChangeReviewed, ['reviewedDate', 'latestChangeDate', 'reason'], `${aspectLabel}.wikiChangeReviewed`);
          assertIsoDate(aspect.wikiChangeReviewed.reviewedDate, `${aspectLabel}.wikiChangeReviewed.reviewedDate`);
          assertIsoDate(aspect.wikiChangeReviewed.latestChangeDate, `${aspectLabel}.wikiChangeReviewed.latestChangeDate`);
          assert.ok(
            aspect.wikiChangeReviewed.reviewedDate >= aspect.wikiChangeReviewed.latestChangeDate,
            `${aspectLabel}.wikiChangeReviewed: reviewedDate (${aspect.wikiChangeReviewed.reviewedDate}) cannot predate latestChangeDate (${aspect.wikiChangeReviewed.latestChangeDate})`,
          );
          assert.ok(typeof aspect.wikiChangeReviewed.reason === 'string' && aspect.wikiChangeReviewed.reason.trim().length > 0, `${aspectLabel}.wikiChangeReviewed.reason: required`);
        }

        if (aspect.state === 'known-divergence' || aspect.state === 'stale') {
          assert.ok(
            typeof aspect.notes === 'string' && aspect.notes.trim().length > 0,
            `${aspectLabel}: state "${aspect.state}" requires a non-empty notes explanation`,
          );
        }

        assert.ok(Array.isArray(aspect.rsprox), `${aspectLabel}.rsprox: must be array`);
        const qualifyingCaptures = [];
        const seenCaptureIds = new Set();
        for (let i = 0; i < aspect.rsprox.length; i += 1) {
          const cap = aspect.rsprox[i];
          const capLabel = `${aspectLabel}.rsprox[${i}]`;
          assertExactKeys(
            cap,
            ['id', 'visibility', 'revision', 'captureDate', 'worldActivity', 'qualifiesForTargetMode', 'covered', 'excerptRef'],
            capLabel,
          );
          assert.ok(typeof cap.id === 'string' && RECORDING_ID_RE.test(cap.id), `${capLabel}.id: invalid recording id "${cap.id}"`);
          assert.ok(!seenCaptureIds.has(cap.id), `${capLabel}.id: duplicate capture id "${cap.id}"`);
          seenCaptureIds.add(cap.id);
          assert.ok(VALID_VISIBILITY.has(cap.visibility), `${capLabel}.visibility: invalid`);
          if (cap.revision !== null) {
            assert.ok(
              Number.isInteger(cap.revision) && cap.revision >= 200 && cap.revision <= 400,
              `${capLabel}.revision: expected integer in [200, 400] or null`,
            );
          }
          const revPrefixMatch = cap.id.match(/^(\d{3})\//);
          if (revPrefixMatch) {
            assert.equal(
              cap.revision,
              Number(revPrefixMatch[1]),
              `${capLabel}: id revision prefix (${revPrefixMatch[1]}) must match revision (${cap.revision})`,
            );
          }
          if (cap.captureDate !== null) {
            assertIsoDate(cap.captureDate, `${capLabel}.captureDate`);
          }
          assert.ok(typeof cap.worldActivity === 'string' && cap.worldActivity.trim().length > 0, `${capLabel}.worldActivity: required`);
          assert.equal(typeof cap.qualifiesForTargetMode, 'boolean', `${capLabel}.qualifiesForTargetMode: boolean required`);
          assert.ok(
            Array.isArray(cap.covered) && cap.covered.length > 0 && cap.covered.every(s => typeof s === 'string' && s.trim().length > 0),
            `${capLabel}.covered: non-empty array of observed behaviours required`,
          );
          if (cap.excerptRef !== undefined) {
            assert.ok(typeof cap.excerptRef === 'string' && cap.excerptRef.trim().length > 0, `${capLabel}.excerptRef: non-empty string`);
            if (!PUBLIC_URL_RE.test(cap.excerptRef)) {
              const pathPart = cap.excerptRef.split('#')[0];
              assertExactCasePathExists(pathPart, root, `${capLabel}.excerptRef`);
            }
          }

          if (cap.qualifiesForTargetMode) {
            assert.ok(
              worldQualifiesForMode(cap.worldActivity, aspect.targetMode),
              `${capLabel}: worldActivity "${cap.worldActivity}" does not qualify for targetMode "${aspect.targetMode}"`,
            );
            qualifyingCaptures.push(cap);
          }
        }

        // Anti-false-green invariants
        if (aspect.state === 'unimplemented') {
          assert.equal(
            qualifyingCaptures.length,
            0,
            `${aspectLabel}: unimplemented aspect cannot carry qualifying RSProx captures`,
          );
        }

        if (aspect.state === 'rsprox-partial') {
          assert.ok(
            qualifyingCaptures.length > 0,
            `${aspectLabel}: rsprox-partial requires at least one qualifying RSProx capture (temporary-world corroboration alone does not qualify)`,
          );
        }

        if (aspect.state === 'rsprox-full') {
          assert.equal(
            aspect.provenance,
            'audited',
            `${aspectLabel}: rsprox-full requires provenance "audited" (never "${aspect.provenance}")`,
          );
          assert.ok(qualifyingCaptures.length > 0, `${aspectLabel}: rsprox-full requires at least one qualifying RSProx capture`);
          assert.equal(aspect.uncovered.length, 0, `${aspectLabel}: rsprox-full cannot have open uncovered items`);
          if (item.wiki.latestChangeDate !== null) {
            const newestDate = qualifyingCaptures
              .map(c => c.captureDate)
              .filter(Boolean)
              .sort()
              .at(-1);
            const changeReviewedCoversLatest =
              aspect.wikiChangeReviewed !== undefined &&
              aspect.wikiChangeReviewed.latestChangeDate >= item.wiki.latestChangeDate;
            assert.ok(
              (newestDate && newestDate >= item.wiki.latestChangeDate) || changeReviewedCoversLatest,
              `${aspectLabel}: rsprox-full requires a qualifying captureDate >= wiki.latestChangeDate (${item.wiki.latestChangeDate}) or a matching wikiChangeReviewed entry; newest is ${newestDate ?? 'null'}`,
            );
          }
        }
      }
    }

    if (shard.coverageMode === 'complete') {
      const missing = [...allowedItems].filter(name => !seenItems.has(name));
      assert.equal(
        missing.length,
        0,
        `${shardLabel}: coverageMode is "complete" but missing osrs-progress.json items: ${missing.join(', ')}`,
      );
    }

    shards.push({ fileName, shard });
  }

  return { shards, currentCacheTarget, driftWarnings, driftSkipped, shallow };
}

export function formatReport({ shards, currentCacheTarget, driftWarnings = [], driftSkipped = [], shallow = false }) {
  const aspectCounts = Object.fromEntries([...VALID_STATES].map(s => [s, 0]));
  let totalItems = 0;
  let totalAspects = 0;
  let mainModeAspects = 0;
  let variantModeAspects = 0;
  const captureNeeded = [];
  const captureReady = [];
  const staleAspects = [];
  const wikiStaleAlerts = [];
  const undatedCaptureAlerts = [];

  for (const { shard } of shards) {
    for (const item of shard.items) {
      totalItems += 1;
      let hasNonFullAspect = false;

      for (const aspect of item.aspects) {
        totalAspects += 1;
        const isMainMode = aspect.targetMode === item.targetMode;
        if (isMainMode) {
          mainModeAspects += 1;
          aspectCounts[aspect.state] += 1;
          if (aspect.state !== 'rsprox-full' && aspect.state !== 'known-divergence') {
            hasNonFullAspect = true;
          }
        } else {
          variantModeAspects += 1;
        }
        if (aspect.state === 'stale') {
          staleAspects.push({ category: shard.category, name: item.name, aspect: aspect.id, notes: aspect.notes });
        }
        let aspectNewestDate = null;
        let aspectHasUndated = false;
        for (const cap of aspect.rsprox) {
          if (cap.qualifiesForTargetMode) {
            if (cap.captureDate) {
              if (!aspectNewestDate || cap.captureDate > aspectNewestDate) {
                aspectNewestDate = cap.captureDate;
              }
            } else {
              aspectHasUndated = true;
            }
          }
        }
        if (item.wiki.latestChangeDate) {
          const reviewedLatest =
            aspect.wikiChangeReviewed !== undefined &&
            aspect.wikiChangeReviewed.latestChangeDate >= item.wiki.latestChangeDate;
          if (!reviewedLatest) {
            if (aspectNewestDate && item.wiki.latestChangeDate > aspectNewestDate) {
              wikiStaleAlerts.push({
                category: shard.category,
                name: `${item.name}#${aspect.id}`,
                latestChangeDate: item.wiki.latestChangeDate,
                newestQualifyingDate: aspectNewestDate,
              });
            } else if (aspectHasUndated && !aspectNewestDate) {
              undatedCaptureAlerts.push({
                category: shard.category,
                name: `${item.name}#${aspect.id}`,
                latestChangeDate: item.wiki.latestChangeDate,
              });
            }
          }
        }
      }

      if (item.captureRequest.needed) {
        captureNeeded.push({
          category: shard.category,
          name: item.name,
          targetMode: item.captureRequest.targetMode,
          hints: item.captureRequest.searchHints,
          steps: item.captureRequest.steps,
        });
      }
      if (hasNonFullAspect && item.publicArchiveCheck.qualifyingHits > 0) {
        const predatesWiki =
          Boolean(item.wiki.latestChangeDate) &&
          Boolean(item.publicArchiveCheck.newestQualifyingDate) &&
          item.publicArchiveCheck.newestQualifyingDate < item.wiki.latestChangeDate;
        captureReady.push({
          category: shard.category,
          name: item.name,
          qualifyingHits: item.publicArchiveCheck.qualifyingHits,
          newestId: item.publicArchiveCheck.newestQualifyingId,
          newestDate: item.publicArchiveCheck.newestQualifyingDate,
          predatesWiki,
          wikiChangeDate: item.wiki.latestChangeDate,
        });
      }
    }
  }

  const implemented = mainModeAspects - aspectCounts.unimplemented;
  const wikiOrBetter =
    aspectCounts['wiki-verified'] +
    aspectCounts['cache-verified'] +
    aspectCounts['rsprox-partial'] +
    aspectCounts['rsprox-full'];
  const rsproxPartialOrFull = aspectCounts['rsprox-partial'] + aspectCounts['rsprox-full'];
  const rsproxFull = aspectCounts['rsprox-full'];
  const pct = n => (mainModeAspects === 0 ? '0.0%' : `${((n / mainModeAspects) * 100).toFixed(1)}%`);

  const lines = [
    `TSPS 1:1 Parity Ledger Report (cache target: ${currentCacheTarget ?? 'unknown'})`,
    `Shards: ${shards.length} | Items: ${totalItems} | Aspects: ${totalAspects} (main-mode: ${mainModeAspects}, mode-variants: ${variantModeAspects})`,
    '',
    'Four-Bar Scorecard (main-mode aspects):',
    `  1. Implemented:           ${implemented}/${mainModeAspects} (${pct(implemented)})`,
    `  2. Wiki/Cache Verified+:  ${wikiOrBetter}/${mainModeAspects} (${pct(wikiOrBetter)})`,
    `  3. RSProx Partial+:       ${rsproxPartialOrFull}/${mainModeAspects} (${pct(rsproxPartialOrFull)})`,
    `  4. RSProx Full (Audited): ${rsproxFull}/${mainModeAspects} (${pct(rsproxFull)})`,
    `  (unimplemented=${aspectCounts.unimplemented}, unverified=${aspectCounts.unverified}, known-divergence=${aspectCounts['known-divergence']}, stale=${aspectCounts.stale})`,
    '',
    `Capture Ready Queue (public qualifying captures available, ${captureReady.length} items):`,
    ...(captureReady.length > 0
      ? captureReady.map(
          entry =>
            `  - [${entry.category}] ${entry.name}: ${entry.qualifyingHits} qualifying hit(s) on rsprox.net (newest id=${entry.newestId ?? 'unknown'}, date=${entry.newestDate ?? 'unknown'}${entry.predatesWiki ? `; predates Wiki change ${entry.wikiChangeDate}` : ''})`,
        )
      : ['  (none)']),
    '',
    `Capture Needed Queue (${captureNeeded.length} items):`,
  ];

  for (const entry of captureNeeded) {
    lines.push(`  - [${entry.category}] ${entry.name} (${entry.targetMode}) | hints: ${entry.hints.join(', ')}`);
    for (const step of entry.steps) {
      lines.push(`      * ${step}`);
    }
  }

  lines.push('', 'Stale, Wiki-Update & Drift Status:');
  if (staleAspects.length > 0) {
    lines.push(`  Stale aspects (${staleAspects.length}):`);
    for (const s of staleAspects) {
      lines.push(`    - [${s.category}] ${s.name}#${s.aspect}: ${s.notes}`);
    }
  }
  if (wikiStaleAlerts.length > 0) {
    lines.push(`  Wiki update newer than newest dated qualifying capture (${wikiStaleAlerts.length}):`);
    for (const alert of wikiStaleAlerts) {
      lines.push(
        `    - [${alert.category}] ${alert.name}: Wiki changed ${alert.latestChangeDate} > newest dated capture ${alert.newestQualifyingDate}`,
      );
    }
  }
  if (undatedCaptureAlerts.length > 0) {
    lines.push(`  Stale-suspect (qualifying captures lack recorded captureDate, ${undatedCaptureAlerts.length}):`);
    for (const alert of undatedCaptureAlerts) {
      lines.push(
        `    - [${alert.category}] ${alert.name}: Wiki changed ${alert.latestChangeDate}; qualifying capture date unknown`,
      );
    }
  }
  if (driftWarnings.length > 0) {
    lines.push(`  Code/cache drift warnings (${driftWarnings.length}):`);
    for (const warning of driftWarnings) {
      lines.push(`    - ${warning}`);
    }
  }
  if (driftSkipped.length > 0) {
    lines.push(`  Git drift skipped for ${driftSkipped.length} item(s)${shallow ? ' (shallow clone)' : ''}:`);
    for (const skip of driftSkipped) {
      lines.push(`    - ${skip}`);
    }
  }
  if (
    staleAspects.length === 0 &&
    wikiStaleAlerts.length === 0 &&
    undatedCaptureAlerts.length === 0 &&
    driftWarnings.length === 0 &&
    driftSkipped.length === 0
  ) {
    lines.push('  (none)');
  }

  return lines.join('\n');
}

function main() {
  const knownFlags = new Set(['--report', '--check-drift']);
  const rawArgs = process.argv.slice(2);
  for (const arg of rawArgs) {
    if (!knownFlags.has(arg)) {
      console.error(`Unknown argument: ${arg}\nUsage: node scripts/check-parity-ledger.mjs [--report] [--check-drift]`);
      process.exit(2);
    }
  }
  const args = new Set(rawArgs);
  const checkDrift = args.has('--check-drift');
  const report = args.has('--report');
  const result = validateLedger({ checkDrift });
  const itemCount = result.shards.reduce((sum, s) => sum + s.shard.items.length, 0);
  const aspectCount = result.shards.reduce(
    (sum, s) => sum + s.shard.items.reduce((a, it) => a + it.aspects.length, 0),
    0,
  );

  if (report) {
    console.log(formatReport(result));
  } else {
    console.log(
      `Parity ledger valid: ${result.shards.length} shards, ${itemCount} items, ${aspectCount} aspects.`,
    );
    if (checkDrift) {
      if (result.driftWarnings.length > 0) {
        console.log(`Drift warnings (${result.driftWarnings.length}):`);
        for (const w of result.driftWarnings) console.log(`  - ${w}`);
      }
      if (result.driftSkipped.length > 0) {
        console.log(`Drift skipped (${result.driftSkipped.length}):`);
        for (const s of result.driftSkipped) console.log(`  - ${s}`);
      }
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
